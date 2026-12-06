"""
servidor.py - El piloto aprende en directo y tú lo ves en el navegador.

Uso:   python3 servidor.py          (puerto 8000)
       python3 servidor.py 8080     (otro puerto)
Abre:  http://IP-DE-TU-PI:8000

Hay UN solo coche, y es el que aprende. Conduce en tiempo real (30 pasos por
segundo) y cada intento es una generación: dura hasta que se estrella o cruza
la meta. Entonces "piensa" un momento (aprende de lo que acaba de vivir) y vuelve
a salir. Cuando lleva 1000 vueltas completas sin mejorar su récord en un mapa (ya no
sabe hacerlo mejor), pasa al siguiente, más difícil. La mejor vuelta de cada mapa se
guarda para poder verla repetida.
"""
import json
import os
import shutil
import signal
import sys
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np  # noqa: E402

from cerebro import Cerebro  # noqa: E402
from fisica import ACCIONES, DT, ENTRADAS, MAPAS, NOMBRES_ACCIONES, Circuito, Coches  # noqa: E402

CARPETA = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(CARPETA, "web")
DATOS = os.path.join(CARPETA, "datos")
RUTA_CEREBRO = os.path.join(DATOS, "cerebro.npz")
RUTA_PROGRESO = os.path.join(DATOS, "progreso.json")
RUTA_REPETICIONES = os.path.join(DATOS, "repeticiones.json")
RUTA_HISTORIAL = os.path.join(DATOS, "historial.json")
RUTA_FANTASMAS = os.path.join(DATOS, "fantasmas.json")   # el recorrido de los 100 mejores del mapa actual
COPIAS = os.path.join(DATOS, "copias")     # una copia de seguridad al día
DIAS_DE_COPIAS = 7                         # se guardan las 7 últimas
os.makedirs(DATOS, exist_ok=True)
GUARDAR_CADA = 600          # segundos: cuidar la microSD
VUELTAS_SIN_MEJORAR = 1000  # vueltas completas SEGUIDAS (sin ningún fallo entre medias) sin batir el récord para pasar de mapa
LR = 2e-4                   # ritmo de aprendizaje: bajo a propósito, para que cueste (y se vea) aprender
MEMORIA = 2048              # pasos recientes con los que aprende después de cada intento
N_TOP = 100                 # el ranking guarda los 100 mejores intentos de cada mapa (todos corren como fantasmas)
N_FANTASMAS = 100           # los 100 del ranking corren como fantasmas


def escribir_seguro(ruta, escribir):
    """Escribe en ruta.tmp, lo fuerza al disco y lo cambia por ruta de golpe (os.replace es atómico)."""
    temporal = ruta + ".tmp"
    with open(temporal, "wb") as f:
        escribir(f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(temporal, ruta)


def escribir_json(ruta, datos):
    escribir_seguro(ruta, lambda f: f.write(json.dumps(datos, ensure_ascii=False).encode("utf-8")))


class Escuela:
    def __init__(self):
        # Semilla de azar distinta en cada arranque: cada vida empieza con otros pesos y prueba cosas distintas.
        # Se apunta en el registro por si algún día hay que repetir un arranque exacto para buscar un fallo.
        semilla = int.from_bytes(os.urandom(4), "little")
        print(f"Semilla de azar de este arranque: {semilla}")
        self.cerebro = Cerebro(len(ENTRADAS), len(ACCIONES), lr=LR, semilla=semilla)
        self.lock = threading.Lock()
        self.mapa = 0
        self.progreso = [self._progreso_vacio() for _ in MAPAS]
        self.repeticiones = {}          # mapa -> la vuelta del récord, fotograma a fotograma
        self.repeticiones_cambiadas = False
        self._circuitos = {}
        self.historial = []
        self.fantasmas = []              # los 100 mejores intentos del mapa actual, del mejor al peor, con su recorrido
        self.fantasmas_cambiados = False
        self.hitos = deque(maxlen=30)
        self.hechos = set()
        # Identificador de la partida: cambia solo al empezar de cero. La web lo usa para borrar las marcas
        # de neumático que tenía guardadas de una partida anterior.
        self.partida = os.urandom(4).hex()
        self.errores = 0
        self.t_vivo = 0.0               # segundos que lleva activa (reloj real, incluidas las pausas para aprender)
        self._tick = time.time()
        self.cargar()
        self.pista = Circuito(MAPAS[self.mapa])
        self._sembrar_top()
        self.version_pista = 0
        self.reset = False
        # lo que ve la web
        self.frames = deque(maxlen=600)
        self.seq = 0
        self.pensando = False
        self.ultima_red = None
        self.version_fantasmas = 0
        self.choques = deque(maxlen=400)       # [seq, x, y, gen] de este mapa
        self.seq_choques = 0
        self.ultimo_guardado = time.time()
        if not self.hitos:
            self.hito("Primer día: no sabe acelerar, ni que existe una carretera.", "inicio")

    @staticmethod
    def _progreso_vacio():
        return {"metas": 0, "intentos": 0, "mejor": 0, "gen_mejor": None, "sin_mejorar": 0, "gen_superado": None,
                "lejos": 0, "gen_lejos": None,
                "tiempo_mejor": None,                       # segundos que tardó la vuelta del récord
                "desglose": None,                           # [derrape, velocidad, meta, rapidez] del récord
                "top": []}                                  # los 100 mejores intentos (sin recorrido): el ranking             # lejos: los metros más lejos que ha llegado (antes de la 1.ª meta es su marca)

    # ------------------------------------------------------------------ diario
    def hito(self, texto, clave=None):
        if clave:
            if clave in self.hechos:
                return
            self.hechos.add(clave)
        self.hitos.appendleft({"gen": self.cerebro.generacion, "texto": texto})

    # ------------------------------------------------------------- conducir
    def bucle(self):
        """Un solo coche en tiempo real. Al acabar cada intento, aprende y vuelve a salir."""
        version = -1
        siguiente = time.time()
        while True:
            if version != self.version_pista or self.reset:
                version, self.reset = self.version_pista, False
                coche = Coches(self.pista, n=1)
                memoria, intento, grabacion = [], [], []
                vel, derrape = [], 0
            obs = coche.observar()
            a, lp, v, pr, h1, h2 = self.cerebro.actuar(obs)       # siempre con su forma de probar cosas
            r, fin, motivo = coche.paso(a)
            intento.append((obs, a, lp, v, r, fin))
            f = coche.foto()
            grabacion.append([f["x"], f["y"], f["th"], int(f["desliza"]), f["puntos"], f["vel"]])
            vel.append(f["vel"])
            derrape += coche.tiempo_derrape[0] > 0
            self.seq += 1
            fr = {"s": self.seq, "gen": self.cerebro.generacion + 1, "ia": f}
            if fin[0]:
                fr["fin"] = int(motivo[0])
            self.frames.append(fr)
            self.ultima_red = {"entradas": [round(float(x), 3) for x in obs[0]],
                               "h1": [round(float(x), 2) for x in h1[0]], "h2": [round(float(x), 2) for x in h2[0]],
                               "probs": [round(float(x), 3) for x in pr[0]], "accion": int(a[0])}
            if fin[0]:
                memoria = (memoria + intento)[-MEMORIA:]
                self.pensando = True
                t0 = time.time()
                with self.lock:
                    if len(memoria) >= 256:
                        self.cerebro.aprender(memoria, np.zeros(1, np.float32), epocas=4, minilote=256)
                    else:
                        self.cerebro.generacion += 1     # intento muy corto: lo cuenta, aprende en el siguiente
                    self._fin_intento(coche, int(motivo[0]), grabacion, vel, derrape / len(intento))
                self.pensando = False
                coche.reiniciar(np.ones(1, bool))
                intento, grabacion, vel, derrape = [], [], [], 0
                siguiente = time.time() + 0.6 - (time.time() - t0)    # una pausa corta para ver el choque
            ahora = time.time()             # tiempo real; si el ordenador se suspende, no cuenta el hueco
            self.t_vivo += min(1.0, max(0.0, ahora - self._tick))
            self._tick = ahora
            if time.time() - self.ultimo_guardado > GUARDAR_CADA:
                self.guardar()
            siguiente += DT
            espera = siguiente - time.time()
            if espera > 0:
                time.sleep(espera)
            else:
                siguiente = time.time()

    def _fin_intento(self, coche, motivo, grabacion, vel, pct_derrape):
        gen = self.cerebro.generacion
        P = self.progreso[self.mapa]
        pts = float(coche.puntos[0])
        rec = float(np.clip(coche.progreso[0] / self.pista.longitud, 0, 1))
        meta = motivo == 5
        P["intentos"] += 1
        lejos = round(float(np.clip(coche.progreso[0], 0, self.pista.longitud)))
        if lejos > P.get("lejos", 0):
            P["lejos"], P["gen_lejos"] = lejos, gen
        if meta:
            P["metas"] += 1
        if motivo in (1, 2, 3, 6, 7, 8):
            self.errores += 1
            self.seq_choques += 1
            self.choques.append([self.seq_choques, round(float(coche.x[0]), 1), round(float(coche.y[0]), 1), gen])
        # El récord solo cuenta vueltas completas. Si lleva VUELTAS_SIN_MEJORAR sin batirlo, pasa de mapa
        if meta:
            if pts > P["mejor"]:
                P["mejor"], P["gen_mejor"], P["sin_mejorar"] = round(pts), gen, 0
                P["tiempo_mejor"] = round(float(coche.pasos[0]) * DT, 1)
                P["desglose"] = [round(float(x)) for x in coche.desglose[0]]
                self.repeticiones[str(self.mapa)] = {"mapa": self.mapa, "gen": gen, "puntos": round(pts), "frames": grabacion}
                self.repeticiones_cambiadas = True
                if P["gen_mejor"] and P["metas"] > 1:
                    self.hito(f"{MAPAS[self.mapa]}: ¡nuevo récord, {round(pts)} puntos!")
            else:
                P["sin_mejorar"] += 1
        else:
            # Tienen que ser SEGUIDAS: si no llega a la meta, la cuenta vuelve a 0
            P["sin_mejorar"] = 0
        self.historial.append({"gen": gen, "mapa": self.mapa, "pts": round(pts), "rec": round(rec * 100, 1),
                               "meta": int(meta), "vel": round(float(np.mean(vel)), 1),
                               "derrape": round(pct_derrape * 100), "curiosidad": round(self.cerebro.perdidas["curiosidad"], 3)})
        if len(self.historial) > 6000:
            self.historial = self.historial[-4000:]
        self._top(P, {"gen": gen, "puntos": round(pts), "meta": int(meta), "tiempo": round(float(coche.pasos[0]) * DT, 1),
                      "metros": lejos, "vel": round(float(np.mean(vel))), "derrape": round(pct_derrape * 100)}, grabacion)
        # diario
        nombre = MAPAS[self.mapa]
        for p in (25, 50, 75):
            if rec * 100 >= p:
                self.hito(f"{nombre}: llega al {p}% de la vuelta.", f"{self.mapa}r{p}")
        if meta:
            self.hito(f"{nombre}: ¡cruza la meta por primera vez!", f"{self.mapa}meta")
            if coche.tiempo_derrape[0] > 0:
                self.hito(f"{nombre}: ¡cruza la meta derrapando!", f"{self.mapa}metad")
        for s in (1, 3, 5):
            if coche.mejor_derrape[0] >= s:
                self.hito(f"Primer derrape de {s} segundo{'s' if s > 1 else ''} seguido{'s' if s > 1 else ''}.", f"d{s}")
        for n in (100, 1000, 10000):
            if self.errores >= n:
                self.hito(f"{n:,} errores".replace(",", ".") + ": cada uno le ha enseñado algo.", f"e{n}")
        # ¿mapa superado?
        if P["sin_mejorar"] >= VUELTAS_SIN_MEJORAR and P["gen_superado"] is None:
            P["gen_superado"] = gen
            if self.mapa + 1 < len(MAPAS):
                self.hito(f"¡{nombre} superado con {P['mejor']} puntos! Ahora {MAPAS[self.mapa + 1]}: ruta y retos nuevos.")
                self.cambiar_mapa(self.mapa + 1)
            else:
                self.hito("¡Los 10 mapas superados! Sigue practicando en el último.", "fin")

    @staticmethod
    def _orden(t):
        """Cómo se ordena el ranking: primero los que cruzan la meta, por puntos; después, los que no, por metros."""
        return (t["meta"], t["puntos"] if t["meta"] else t["metros"], t["puntos"])

    def _top(self, P, fila, grabacion):
        """Mete el intento en el ranking del mapa si es de los N_TOP mejores. Los N_FANTASMAS primeros son los fantasmas."""
        top = P.setdefault("top", [])
        if len(top) >= N_TOP and self._orden(fila) <= self._orden(top[-1]):
            return
        top.append(fila)
        top.sort(key=self._orden, reverse=True)
        del top[N_TOP:]
        primeros = {t["gen"] for t in top[:N_FANTASMAS]}
        if fila["gen"] not in primeros:
            return                                       # entra en el ranking, pero no entre los fantasmas
        recorrido = [[round(g[0], 1), round(g[1], 1), round(g[2], 2)] for g in grabacion[::2]]
        self.fantasmas = [g for g in self.fantasmas if g["gen"] in primeros]
        self.fantasmas.append({"gen": fila["gen"], "puntos": fila["puntos"], "frames": recorrido})
        orden = {t["gen"]: k for k, t in enumerate(top)}
        self.fantasmas.sort(key=lambda g: orden.get(g["gen"], 99))
        self.fantasmas_cambiados = True
        self.version_fantasmas += 1

    def _sembrar_top(self):
        """Al pasar de una versión sin ranking: el récord que ya había (con su repetición) entra el primero."""
        P, r = self.progreso[self.mapa], self.repeticiones.get(str(self.mapa))
        if P.get("top") or not r or not P.get("gen_mejor"):
            return
        fr = r["frames"]
        P["top"] = [{"gen": P["gen_mejor"], "puntos": P["mejor"], "meta": 1,
                     "tiempo": P.get("tiempo_mejor") or round(len(fr) * DT, 1), "metros": round(self.pista.longitud),
                     "vel": round(float(np.mean([f[5] for f in fr]))), "derrape": round(100 * float(np.mean([f[3] for f in fr])))}]
        self.fantasmas = [{"gen": P["gen_mejor"], "puntos": P["mejor"],
                           "frames": [[round(f[0], 1), round(f[1], 1), round(f[2], 2)] for f in fr[::2]]}]
        self.fantasmas_cambiados = True

    def cambiar_mapa(self, i):
        self.mapa = i
        self.pista = Circuito(MAPAS[i])
        self.fantasmas = []
        self.fantasmas_cambiados = True
        self.choques.clear()
        self.version_fantasmas += 1
        self.version_pista += 1

    # ------------------------------------------------------------- guardar
    def guardar(self):
        """Guarda sin riesgo: escribe en un archivo temporal y lo cambia por el bueno de golpe.
        Si se va la luz a mitad, el archivo anterior sigue entero."""
        escribir_seguro(RUTA_CEREBRO, self.cerebro.guardar)
        escribir_json(RUTA_PROGRESO, {"version": 10, "mapa": self.mapa, "progreso": self.progreso, "errores": self.errores,
                                      "t_vivo": self.t_vivo, "hitos": list(self.hitos), "hechos": sorted(self.hechos),
                                      "partida": self.partida})
        escribir_json(RUTA_HISTORIAL, self.historial[-4000:])
        if self.repeticiones_cambiadas:
            escribir_json(RUTA_REPETICIONES, self.repeticiones)
            self.repeticiones_cambiadas = False
        if self.fantasmas_cambiados:          # solo cuando entra alguien nuevo entre los fantasmas
            escribir_json(RUTA_FANTASMAS, {"mapa": self.mapa, "lista": self.fantasmas})
            self.fantasmas_cambiados = False
        self.ultimo_guardado = time.time()
        self.copia_del_dia()
        print(time.strftime("%H:%M:%S"), f"Guardado (generación {self.cerebro.generacion}, mapa {MAPAS[self.mapa]})")

    def copia_del_dia(self):
        """Una vez al día copia el cerebro y el progreso a datos/copias/AAAA-MM-DD/ y deja solo las 7 últimas.
        Así, si algo sale mal, se puede volver al día anterior (son unos cientos de KB)."""
        hoy = time.strftime("%Y-%m-%d")
        destino = os.path.join(COPIAS, hoy)
        if os.path.isdir(destino):
            return
        try:
            os.makedirs(COPIAS, exist_ok=True)
            temporal = destino + ".tmp"
            shutil.rmtree(temporal, ignore_errors=True)
            os.makedirs(temporal)
            for ruta in (RUTA_CEREBRO, RUTA_PROGRESO, RUTA_HISTORIAL, RUTA_REPETICIONES, RUTA_FANTASMAS):
                if os.path.exists(ruta):
                    shutil.copy2(ruta, temporal)
            os.replace(temporal, destino)
            dias = sorted(d for d in os.listdir(COPIAS) if not d.endswith(".tmp"))
            for viejo in dias[:-DIAS_DE_COPIAS]:
                shutil.rmtree(os.path.join(COPIAS, viejo), ignore_errors=True)
            print(time.strftime("%H:%M:%S"), f"Copia de seguridad del día: copias/{hoy}")
        except OSError as e:
            print("No se pudo hacer la copia del día:", e)

    def cargar(self):
        if not os.path.exists(RUTA_CEREBRO):
            return
        try:
            self.cerebro.cargar(RUTA_CEREBRO)
            print(f"Cerebro cargado: generación {self.cerebro.generacion}")
        except Exception as e:      # noqa: BLE001
            print("No se pudo cargar el cerebro (empieza de cero):", e)
            return
        try:
            d = json.load(open(RUTA_PROGRESO, encoding="utf-8"))
            self.mapa, self.errores, self.t_vivo = d["mapa"], d["errores"], d["t_vivo"]
            for i, p in enumerate(d["progreso"][:len(MAPAS)]):
                self.progreso[i].update(p)
            self.hitos.extend(d["hitos"])
            self.hechos = set(d["hechos"])
            self.partida = d.get("partida") or self.partida
            if d.get("version", 0) < 10:
                # Desde la versión 10 las 1000 vueltas tienen que ser seguidas: la cuenta antigua no vale
                for p in self.progreso:
                    if p["gen_superado"] is None:
                        p["sin_mejorar"] = 0
        except (OSError, ValueError, KeyError):
            pass
        try:
            self.repeticiones = json.load(open(RUTA_REPETICIONES, encoding="utf-8"))
        except (OSError, ValueError):
            pass
        try:
            self.historial = list(json.load(open(RUTA_HISTORIAL, encoding="utf-8")))[-4000:]
        except (OSError, ValueError):
            pass
        try:
            d = json.load(open(RUTA_FANTASMAS, encoding="utf-8"))
            if d["mapa"] == self.mapa:
                self.fantasmas = d["lista"][:N_FANTASMAS]
        except (OSError, ValueError, KeyError, TypeError):
            pass

    # ------------------------------------------------------------------ datos
    def estado(self):
        P = self.progreso[self.mapa]
        return {
            "gen": self.cerebro.generacion, "partida": self.partida, "mapa": self.mapa, "nombre_mapa": MAPAS[self.mapa], "n_mapas": len(MAPAS),
            "metas": P["metas"], "sin_mejorar": P["sin_mejorar"], "objetivo": VUELTAS_SIN_MEJORAR,
            "mejor": P["mejor"], "gen_mejor": P["gen_mejor"], "tiempo_mejor": P.get("tiempo_mejor"),
            "desglose": P.get("desglose"), "top": P.get("top", []), "lejos": P.get("lejos", 0), "gen_lejos": P.get("gen_lejos"),
            "longitud": round(self.pista.longitud),
            "errores": self.errores, "horas": round(self.t_vivo / 3600, 2), "segundos": round(self.t_vivo),
            "pensando": self.pensando,
            "curiosidad": round(self.cerebro.perdidas["curiosidad"], 2),
            "version_pista": self.version_pista, "version_fantasmas": self.version_fantasmas,
            "seq_choques": self.seq_choques, "hitos": list(self.hitos)[:6],
            "red": self.ultima_red, "sistema": sistema(),
        }

    def circuito(self, i):
        """Los mapas que no se están usando se construyen una vez y se guardan (cuesta un poco)."""
        if i == self.mapa:
            return self.pista
        if i not in self._circuitos:
            self._circuitos[i] = Circuito(MAPAS[i])
        return self._circuitos[i]

    def mapas(self):
        out = []
        for i, nombre in enumerate(MAPAS):
            c = self.circuito(i)
            out.append({"nombre": nombre, "ancho": c.ancho, "forma": np.round(c.puntos[::8], 1).tolist(),
                        "repeticion": str(i) in self.repeticiones, "retos": len(c.obstaculos) + len(c.zonas),
                        "longitud": round(c.longitud),
                        **self.progreso[i]})
        return out


_cpu = [None]


def sistema():
    s = {"temp": None, "cpu": None}
    try:
        s["temp"] = round(int(open("/sys/class/thermal/thermal_zone0/temp").read()) / 1000, 1)
    except (OSError, ValueError):
        pass
    try:
        v = [int(x) for x in open("/proc/stat").readline().split()[1:]]
        tot, libre = sum(v), v[3] + v[4]
        if _cpu[0] and tot > _cpu[0][0]:
            s["cpu"] = round(100 * (1 - (libre - _cpu[0][1]) / (tot - _cpu[0][0])))
        _cpu[0] = (tot, libre)
    except OSError:
        pass
    return s


ESCUELA = Escuela()
ARRANQUE = int(time.time())     # cambia cada vez que el servidor arranca: la web lo usa para recargarse sola
TIPOS = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8"}


# ---------------------------------------------------------------- seguridad
# La web se puede publicar en internet. Por eso:
#  - solo se puede LEER (GET). POST /api/control solo se acepta desde dentro del propio contenedor;
#  - cada IP tiene un límite de peticiones por segundo, y hay un máximo de peticiones a la vez;
#  - rutas y peticiones cortas, tiempo de espera corto, y cabeceras que impiden incrustar la web
#    en otras páginas o cargar código de fuera.
CABECERAS_SEGURIDAD = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                               "img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; "
                               "frame-ancestors 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}
PETICIONES_POR_SEGUNDO = 40     # una persona mirando hace unas 16/s
RAFAGA = 80
MAX_A_LA_VEZ = 48


class Limitador:
    """Cubo de fichas por IP: se rellena a PETICIONES_POR_SEGUNDO y caben RAFAGA."""

    def __init__(self):
        self.cubos, self.lock = {}, threading.Lock()

    def permitir(self, ip):
        ahora = time.monotonic()
        with self.lock:
            fichas, antes = self.cubos.get(ip, (RAFAGA, ahora))
            fichas = min(RAFAGA, fichas + (ahora - antes) * PETICIONES_POR_SEGUNDO)
            ok = fichas >= 1
            self.cubos[ip] = (fichas - 1 if ok else fichas, ahora)
            if len(self.cubos) > 5000:          # que no crezca sin fin
                self.cubos = {k: v for k, v in self.cubos.items() if ahora - v[1] < 60}
            return ok


LIMITADOR = Limitador()


class Servidor(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.huecos = threading.BoundedSemaphore(MAX_A_LA_VEZ)

    def process_request(self, request, client_address):
        if not self.huecos.acquire(blocking=False):     # demasiadas a la vez: se corta sin más
            self.shutdown_request(request)
            return
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.huecos.release()


class Manejador(BaseHTTPRequestHandler):
    server_version = "Celeritas"
    sys_version = ""
    timeout = 15                      # una conexión que no dice nada se cierra a los 15 s

    def log_message(self, *a):
        pass

    def _ip(self):
        # detrás del túnel de Cloudflare la IP real viene en esta cabecera
        return self.headers.get("Cf-Connecting-Ip") or self.client_address[0]

    def _enviar(self, datos, tipo="application/json; charset=utf-8", codigo=200):
        cuerpo = datos if isinstance(datos, bytes) else json.dumps(datos, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(cuerpo)))
        for k, v in CABECERAS_SEGURIDAD.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_GET(self):
        if len(self.path) > 300:
            return self._enviar({"error": "ruta demasiado larga"}, codigo=414)
        if not LIMITADOR.permitir(self._ip()):
            return self._enviar({"error": "demasiadas peticiones"}, codigo=429)
        try:
            return self._get()
        except (ValueError, KeyError):
            return self._enviar({"error": "petición no válida"}, codigo=400)

    def _get(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        E = ESCUELA
        desde = int(q.get("desde", ["0"])[0] or 0)
        if url.path == "/api/frames":
            fr = [f for f in list(E.frames) if f["s"] > desde]
            return self._enviar({"frames": fr[-3:] if desde == 0 else fr[-120:], "arranque": ARRANQUE})
        if url.path == "/api/estado":
            return self._enviar(E.estado())
        if url.path == "/api/historial":       # solo el mapa actual, como mucho 400 puntos
            h = [x for x in E.historial if x["mapa"] == E.mapa]
            return self._enviar(h[::max(1, len(h) // 400)])
        if url.path == "/api/pista":          # ?mapa=N para ver otro mapa (en las repeticiones)
            m = int(q.get("mapa", [str(E.mapa)])[0])
            if not 0 <= m < len(MAPAS):
                return self._enviar({"error": "no existe"}, codigo=404)
            return self._enviar(E.circuito(m).geometria())
        if url.path == "/api/repeticion":
            r = E.repeticiones.get(q.get("mapa", [""])[0])
            return self._enviar(r) if r else self._enviar({"error": "sin repetición"}, codigo=404)
        if url.path == "/api/mapas":
            return self._enviar(E.mapas())
        if url.path == "/api/choques":
            return self._enviar([c for c in list(E.choques) if c[0] > desde])
        if url.path == "/api/fantasmas":
            return self._enviar(list(E.fantasmas))
        if url.path == "/api/red":
            # Los pesos de verdad: la web dibuja las conexiones y la señal que pasa por ellas
            p = E.cerebro.p
            return self._enviar({"entradas": ENTRADAS, "acciones": NOMBRES_ACCIONES,
                                 **{k: np.round(p[k], 3).tolist() for k in ("W1", "W2", "Wp")}})
        ruta = "/index.html" if url.path == "/" else url.path
        archivo = os.path.realpath(os.path.join(WEB, ruta.lstrip("/")))
        if archivo.startswith(os.path.realpath(WEB) + os.sep) and os.path.isfile(archivo) and os.path.splitext(archivo)[1] in TIPOS:
            return self._enviar(open(archivo, "rb").read(), TIPOS.get(os.path.splitext(archivo)[1], "text/plain"))
        self._enviar({"error": "no encontrado"}, codigo=404)

    def do_POST(self):
        # No hay botones en la web: solo queda esto para usarlo a mano DESDE DENTRO del contenedor:
        #   docker exec celeritas python3 -c "import urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8000/api/control', b'{\"cmd\":\"guardar\"}'))"
        # Desde fuera (casa o internet) siempre se rechaza.
        if self.client_address[0] != "127.0.0.1" or self.headers.get("Cf-Connecting-Ip"):
            return self._enviar({"error": "prohibido"}, codigo=403)
        if self.path != "/api/control":
            return self._enviar({"error": "no encontrado"}, codigo=404)
        try:
            largo = int(self.headers.get("Content-Length", 0))
            if not 0 <= largo <= 1024:
                return self._enviar({"error": "demasiado grande"}, codigo=413)
            o = json.loads(self.rfile.read(largo) or b"{}")
        except ValueError:
            return self._enviar({"error": "orden no válida"}, codigo=400)
        E, cmd = ESCUELA, o.get("cmd")
        if cmd == "guardar":
            E.guardar()
        elif cmd == "reiniciar":
            with E.lock:
                E.cerebro.__init__(len(ENTRADAS), len(ACCIONES), lr=LR)
                E.repeticiones, E.repeticiones_cambiadas = {}, True
                E.progreso = [E._progreso_vacio() for _ in MAPAS]
                E.historial, E.errores, E.t_vivo = [], 0, 0.0
                E.hitos.clear(); E.hechos.clear()
                E.partida = os.urandom(4).hex()
                E.cambiar_mapa(0)
                E.hito("Cerebro nuevo: lo ha olvidado todo. Vuelta a empezar.", "inicio")
        self._enviar({"ok": True})


def main():
    puerto = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8000)
    threading.Thread(target=ESCUELA.bucle, daemon=True).start()
    srv = Servidor(("0.0.0.0", puerto), Manejador)
    # "docker stop" manda SIGTERM: se trata como Ctrl+C para guardar antes de salir
    signal.signal(signal.SIGTERM, lambda *a: (_ for _ in ()).throw(KeyboardInterrupt))
    print(f"Celeritas en marcha:  http://localhost:{puerto}  (o http://IP-DE-LA-PI:{puerto})")
    print("Ctrl+C para parar (se guarda al salir).")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        with ESCUELA.lock:
            ESCUELA.guardar()


if __name__ == "__main__":
    main()
