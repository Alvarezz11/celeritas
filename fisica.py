"""
fisica.py - El circuito y el coche (física de derrape tipo arcade).

El truco del derrape: el coche apunta hacia un lado (su "morro") pero se mueve
hacia otro (su velocidad). Si las ruedas agarran bien, la velocidad se alinea
enseguida con el morro. Si pierden agarre (freno de mano, giro brusco a mucha
velocidad o acelerar mientras ya desliza), el coche va de lado: eso es derrapar.

Todo está vectorizado con NumPy para mover muchos coches a la vez.
"""
import math

import numpy as np

DT = 1 / 30                 # 30 pasos por segundo
ACEL = 13.0                 # m/s² con el acelerador a fondo
VMAX = 80.0                 # tope del motor (m/s); con el rozamiento se queda en unos 250 km/h (antes 130)
ROCE_AIRE = 0.025           # rozamiento con gas (antes 0.05): menos, para que pueda correr más
AGARRE = 10.0               # agarre normal (lo rápido que se corrige el deslizamiento)
AGARRE_DERRAPE = 1.7        # agarre mientras desliza
UMBRAL_DESLIZ = 3.5         # m/s de velocidad lateral a partir de la cual pierde agarre

# Acciones: (giro, acelerador, freno de mano)
ACCIONES = [(-1, 1, 0), (0, 1, 0), (1, 1, 0),
            (-1, 0, 0), (0, 0, 0), (1, 0, 0),
            (-1, 0, 1), (0, 0, 1), (1, 0, 1)]
# (giro negativo = a la derecha, porque los ángulos van en sentido antihorario)
NOMBRES_ACCIONES = ["Derecha + gas", "Recto + gas", "Izquierda + gas",
                    "Derecha", "Soltar", "Izquierda",
                    "Derecha + freno de mano", "Freno de mano", "Izquierda + freno de mano"]
# Los "ojos" del coche: rayos que miden a cuántos metros empieza el césped.
# El coche NO sabe que tiene que seguir la carretera: solo ve dónde hay asfalto y dónde no.
# Que salirse le mata lo descubre él, a base de estrellarse.
RAYOS = [-90, -55, -30, -12, 0, 12, 30, 55, 90]     # grados respecto al morro (+ = izquierda)
ALCANCE = 150.0                                    # metros que alcanza a ver cada rayo (antes 60 y 100): a 250 km/h, 2 s
ENTRADAS = ["Velocidad", "Deslizamiento lateral", "Giro del coche", "Ángulo de derrape",
            "Volante", "Tiempo derrapando"] + [f"Ojo {a:+d}°".replace("+0°", "0°") for a in RAYOS]

# Los 10 mapas, de más fácil a más difícil: (puntos por los que pasa, ancho en metros).
# Son curvas "polares" (un radio que sube y baja al dar la vuelta), así nunca se cruzan.
# Cuanto más avanzado el mapa, más largo, más estrecho (12 m → 6,6 m) y con curvas más cerradas.
# La salida y la meta están en el primer punto (el tramo más recto).
CIRCUITOS = {
    "Pradera": ([(68, 76), (52, 90), (34, 104), (12, 114), (-12, 117), (-36, 111), (-56, 96), (-70, 77), (-79, 57), (-87, 39), (-96, 20), (-106, 0), (-114, -24), (-115, -51), (-106, -77), (-87, -96), (-61, -106), (-34, -105), (-10, -98), (9, -90), (27, -84), (47, -81), (69, -76), (92, -67), (111, -50), (123, -26), (124, 0), (115, 24), (100, 45), (84, 61)], 12.0),
    "Laguna": ([(10, -111), (-10, -109), (-31, -108), (-53, -106), (-74, -98), (-90, -82), (-99, -62), (-103, -40), (-105, -20), (-111, 0), (-119, 22), (-126, 49), (-125, 77), (-111, 101), (-86, 114), (-57, 114), (-30, 106), (-9, 97), (9, 93), (28, 97), (51, 102), (76, 101), (99, 90), (112, 70), (117, 45), (115, 21), (112, 0), (112, -21), (114, -44), (112, -69), (101, -92), (82, -109), (57, -115), (33, -115)], 11.4),
    "Dunas": ([(78, 119), (57, 130), (35, 136), (11, 135), (-10, 125), (-28, 109), (-41, 94), (-56, 86), (-77, 83), (-103, 80), (-128, 69), (-145, 50), (-147, 25), (-138, 0), (-127, -21), (-119, -41), (-117, -63), (-115, -89), (-104, -113), (-83, -127), (-56, -127), (-30, -117), (-9, -105), (8, -102), (28, -109), (52, -118), (79, -121), (101, -110), (114, -88), (116, -63), (114, -39), (115, -19), (121, 0), (129, 22), (133, 46), (129, 70), (115, 90), (98, 106)], 10.8),
    "Colinas": ([(52, -134), (33, -145), (12, -157), (-12, -162), (-35, -153), (-52, -132), (-63, -110), (-75, -94), (-92, -85), (-113, -77), (-131, -63), (-138, -43), (-132, -20), (-122, 0), (-118, 18), (-125, 38), (-136, 66), (-141, 96), (-131, 121), (-106, 134), (-76, 132), (-49, 125), (-28, 121), (-9, 126), (10, 136), (33, 143), (56, 143), (78, 136), (97, 122), (113, 105), (123, 84), (125, 60), (119, 37), (111, 17), (108, 0), (114, -17), (128, -39), (139, -67), (139, -94), (123, -115), (99, -124), (74, -128)], 10.2),
    "Bahía": ([(-88, -124), (-74, -143), (-57, -162), (-37, -177), (-12, -182), (12, -175), (34, -162), (53, -149), (73, -140), (93, -132), (109, -117), (115, -93), (109, -66), (101, -44), (104, -29), (124, -17), (151, 0), (168, 23), (166, 46), (146, 64), (125, 76), (112, 91), (108, 115), (102, 144), (86, 166), (60, 170), (33, 160), (10, 150), (-10, 149), (-33, 157), (-58, 162), (-78, 151), (-87, 124), (-86, 92), (-86, 70), (-99, 60), (-126, 55), (-157, 44), (-176, 24), (-176, 0), (-160, -22), (-141, -39), (-126, -55), (-117, -71), (-109, -89), (-100, -107)], 9.6),
    "Volcán": ([(-153, -19), (-131, 0), (-117, 15), (-116, 30), (-127, 50), (-139, 76), (-140, 101), (-126, 118), (-104, 125), (-83, 130), (-66, 140), (-50, 153), (-31, 163), (-10, 163), (10, 157), (29, 153), (51, 158), (77, 164), (102, 161), (119, 143), (124, 116), (126, 92), (138, 76), (162, 64), (188, 48), (198, 25), (187, 0), (162, -21), (142, -36), (135, -53), (136, -75), (132, -96), (116, -109), (92, -111), (70, -111), (57, -121), (46, -143), (32, -166), (11, -176), (-10, -166), (-28, -147), (-44, -135), (-64, -137), (-94, -147), (-128, -154), (-158, -149), (-179, -130), (-187, -103), (-185, -73), (-173, -44)], 9.0),
    "Cañón": ([(-178, -89), (-140, -92), (-111, -93), (-97, -102), (-92, -124), (-88, -152), (-74, -173), (-53, -176), (-29, -163), (-9, -149), (9, -150), (29, -164), (54, -179), (76, -177), (90, -156), (94, -126), (98, -104), (111, -93), (135, -89), (160, -80), (176, -64), (182, -43), (184, -22), (187, 0), (188, 22), (181, 43), (167, 61), (155, 78), (151, 99), (153, 129), (150, 159), (131, 176), (100, 172), (67, 155), (42, 142), (26, 146), (10, 164), (-10, 179), (-31, 176), (-47, 156), (-58, 134), (-70, 121), (-89, 119), (-110, 117), (-126, 106), (-133, 87), (-135, 68), (-143, 52), (-165, 39), (-197, 23), (-227, 0), (-243, -28), (-238, -56), (-214, -78)], 8.4),
    "Glaciar": ([(-10, 185), (8, 151), (22, 132), (36, 131), (57, 143), (80, 150), (96, 142), (103, 122), (108, 103), (123, 93), (151, 91), (185, 86), (209, 70), (217, 48), (215, 23), (214, 0), (215, -23), (208, -46), (188, -63), (161, -74), (141, -85), (135, -102), (136, -129), (132, -155), (114, -168), (89, -169), (67, -168), (49, -177), (31, -191), (11, -197), (-10, -187), (-28, -170), (-45, -160), (-66, -165), (-91, -172), (-112, -165), (-119, -140), (-116, -110), (-117, -89), (-135, -81), (-163, -75), (-182, -61), (-181, -40), (-168, -18), (-167, 0), (-188, 20), (-220, 49), (-237, 80), (-222, 103), (-180, 108), (-136, 103), (-109, 103), (-103, 121), (-106, 156), (-104, 196), (-90, 225), (-65, 233), (-36, 217)], 7.8),
    "Selva": ([(61, 166), (53, 206), (36, 238), (13, 252), (-12, 244), (-33, 216), (-48, 184), (-60, 162), (-78, 160), (-105, 168), (-131, 169), (-147, 154), (-150, 128), (-154, 107), (-176, 98), (-216, 93), (-252, 79), (-261, 54), (-240, 24), (-209, 0), (-190, -19), (-187, -38), (-185, -58), (-170, -73), (-145, -81), (-124, -87), (-115, -98), (-109, -115), (-98, -126), (-78, -125), (-60, -122), (-49, -133), (-43, -166), (-32, -206), (-12, -232), (12, -236), (35, -231), (60, -230), (86, -233), (111, -226), (124, -200), (125, -162), (126, -132), (140, -120), (169, -118), (196, -109), (205, -88), (196, -61), (187, -38), (191, -19), (204, 0), (210, 21), (198, 41), (178, 56), (162, 70), (157, 87), (153, 107), (140, 120), (115, 121), (88, 114), (71, 114), (65, 132)], 7.2),
    "Tormenta": ([(155, -148), (108, -124), (78, -110), (67, -115), (63, -137), (55, -159), (40, -167), (23, -163), (8, -162), (-8, -175), (-28, -192), (-48, -197), (-65, -187), (-80, -175), (-103, -178), (-137, -192), (-172, -198), (-187, -179), (-179, -141), (-166, -106), (-175, -90), (-211, -85), (-247, -73), (-250, -48), (-217, -21), (-179, 0), (-169, 16), (-191, 37), (-217, 64), (-222, 89), (-204, 105), (-185, 119), (-176, 138), (-173, 165), (-160, 185), (-134, 189), (-104, 179), (-78, 171), (-60, 172), (-43, 177), (-25, 177), (-8, 172), (8, 172), (26, 180), (46, 188), (64, 184), (77, 169), (90, 156), (110, 155), (139, 161), (165, 158), (176, 138), (171, 110), (168, 87), (183, 73), (213, 63), (239, 46), (244, 23), (229, 0), (214, -20), (216, -42), (236, -69), (260, -104), (268, -138), (250, -161), (208, -164)], 6.6),
}
MAPAS = list(CIRCUITOS)
# ---------------------------------------------------------------- retos
# Cada mapa trae sus propios retos, para que cada uno sea un desafío nuevo:
#  - obstáculos (conos, rocas, troncos): los ojos SÍ los ven (son "no asfalto"); chocar mata.
#  - zonas de suelo distinto: los ojos NO las ven. Solo las nota al pisarlas (el coche desliza
#    o pierde fuerza), así que tiene que aprender dónde están a base de equivocarse.
SUELOS = {                     # multiplicadores sobre el agarre, el motor y el rozamiento
    "hielo":  {"agarre": 0.3, "motor": 0.8, "roce": 0.6},
    "barro":  {"agarre": 0.75, "motor": 0.4, "roce": 4.0},
    "charco": {"agarre": 0.45, "motor": 0.85, "roce": 1.8},
}
TIPOS_SUELO = ["normal"] + list(SUELOS)
RETOS = {   # mapa: (número de obstáculos, zonas de cada tipo)
    "Pradera": (0, {}),
    "Laguna": (2, {"charco": 3}),
    "Dunas": (4, {"barro": 4}),
    "Colinas": (6, {"barro": 2, "charco": 2}),
    "Bahía": (8, {"charco": 5}),
    "Volcán": (10, {"barro": 4}),
    "Cañón": (12, {"barro": 3, "charco": 2}),
    "Glaciar": (12, {"hielo": 6}),
    "Selva": (14, {"barro": 4, "charco": 4}),
    "Tormenta": (16, {"charco": 4, "hielo": 3, "barro": 2}),
}

META_PREMIO = 100.0          # recompensa por cruzar la meta...
META_DERRAPANDO = 100.0      # ...y otro tanto si la cruza derrapando
# Premio por rapidez al cruzar la meta: cuanto menos tarde, más. Va con la velocidad MEDIA de la vuelta
# (metros de pista / segundos): a 20 m/s de media son 300 (3.000 en pantalla); a 10 m/s, 150.
# Es más o menos un 15 % de lo que da una vuelta entera derrapando rápido: importa, pero derrapar
# sigue siendo lo que más suma. Solo se cobra si llega a la meta (salirse lo pierde todo).
META_RAPIDEZ = 300.0
PUNTOS_VELOCIDAD = 0.05     # puntos por paso a 20 m/s yendo hacia delante (sube con vel²)
SIN_AVANZAR = 6.0           # segundos sin llegar más lejos que nunca en este intento: se acaba (no da vueltas 200 s)
ATRAS_SALIDA = 4.0          # muere si cruza la meta al revés: 4 m por detrás de la línea de salida
VALLA = 4.0                 # metros de escapatoria entre el borde del asfalto y el guardarraíl (igual que en la web)
CASTIGO_FUERA = 0.1         # por cada paso fuera del asfalto (unos -3 por segundo): no puntúa y además resta
PAUSA_DERRAPE = 0.3         # segundos que puede "respirar" un derrape (ángulo o velocidad un instante fuera de rango) sin cortarse
COEF_AVANCE = 0.0            # recompensa por metro avanzado (0 = no se le dice que avance)


class Circuito:
    def __init__(self, nombre="Pradera"):
        self.nombre = nombre
        puntos, self.ancho = CIRCUITOS[nombre]
        self.numero = MAPAS.index(nombre) + 1
        ctrl = np.array(puntos, float)
        self.puntos = self._spline_cerrada(ctrl)
        d = np.roll(self.puntos, -1, axis=0) - self.puntos
        self.ds = float(np.linalg.norm(d, axis=1).mean())
        self.tangente = d / np.linalg.norm(d, axis=1, keepdims=True)
        self.angulo = np.arctan2(self.tangente[:, 1], self.tangente[:, 0])
        self.normal = np.stack([-self.tangente[:, 1], self.tangente[:, 0]], 1)
        self.M = len(self.puntos)
        self.longitud = self.M * self.ds
        self._pintar_mapa()
        self._poner_retos()

    def _poner_retos(self):
        """Coloca obstáculos y zonas siempre igual para cada mapa (semilla fija = su número)."""
        rng = np.random.default_rng(self.numero * 97)
        n_obst, zonas = RETOS.get(self.nombre, (0, {}))
        hw = self.ancho / 2
        self.obstaculos = np.zeros((0, 3))
        self.zonas = []
        self.suelo = np.zeros(self.mapa.shape, np.int8)
        # nada en los primeros 60 m (la salida) ni en los últimos 30 (la meta)
        libres = np.arange(int(60 / self.ds), self.M - int(30 / self.ds))
        # zonas: tramos de 25 a 55 m de ancho completo
        for tipo, cuantas in zonas.items():
            for _ in range(cuantas):
                i0 = int(rng.choice(libres))
                largo = int(rng.uniform(25, 55) / self.ds)
                idx = np.arange(i0, i0 + largo) % self.M
                self.zonas.append({"tipo": tipo, "idx": idx})
                cod = TIPOS_SUELO.index(tipo)
                for t in np.linspace(-hw, hw, int(self.ancho / self.res * 2) + 1):
                    q = ((self.puntos[idx] + self.normal[idx] * t - self.origen) / self.res).astype(int)
                    self.suelo[q[:, 0], q[:, 1]] = cod
        # obstáculos: separados al menos 30 m, a un lado de la pista, dejando siempre hueco para pasar
        usados = []
        for _ in range(500):
            if len(usados) >= n_obst:
                break
            i = int(rng.choice(libres))
            if any(min(abs(i - u), self.M - abs(i - u)) * self.ds < 30 for u in usados):
                continue
            r = rng.uniform(0.7, 1.3)
            lado = rng.choice([-1, 1]) * rng.uniform(r, hw - 0.4)
            p = self.puntos[i] + self.normal[i] * lado
            usados.append(i)
            self.obstaculos = np.vstack([self.obstaculos, [p[0], p[1], r]])
            # se borra del mapa de asfalto: los ojos lo ven como un borde más
            g = np.arange(-int(r / self.res) - 1, int(r / self.res) + 2)
            gx, gy = np.meshgrid(g, g)
            dentro = (gx * self.res) ** 2 + (gy * self.res) ** 2 <= r * r
            c0 = ((p - self.origen) / self.res).astype(int)
            self.mapa[c0[0] + gx[dentro], c0[1] + gy[dentro]] = False

    def tipo_suelo(self, x, y):
        i = ((x - self.origen[0]) / self.res).astype(int).clip(0, self.suelo.shape[0] - 1)
        j = ((y - self.origen[1]) / self.res).astype(int).clip(0, self.suelo.shape[1] - 1)
        return self.suelo[i, j]

    def _pintar_mapa(self, res=0.5):
        """Mapa de casillas de 0,5 m: True donde hay asfalto. Lo usan los rayos de los ojos."""
        hw = self.ancho / 2
        self.res = res
        self.origen = self.puntos.min(0) - hw - ALCANCE - 2
        tam = np.ceil((self.puntos.max(0) + hw + ALCANCE + 2 - self.origen) / res).astype(int) + 1
        self.mapa = np.zeros((tam[0], tam[1]), bool)
        # se "pinta" la pista a base de franjas perpendiculares muy juntas
        for s in np.linspace(0, 1, 4, endpoint=False):
            centro = self.puntos + self.tangente * self.ds * s
            for t in np.linspace(-hw, hw, int(self.ancho / res * 2) + 1):
                q = ((centro + self.normal * t - self.origen) / res).astype(int)
                self.mapa[q[:, 0], q[:, 1]] = True

    def asfalto(self, x, y):
        """True si el punto (x, y) cae sobre la pista (vectorizado)."""
        i = ((x - self.origen[0]) / self.res).astype(int).clip(0, self.mapa.shape[0] - 1)
        j = ((y - self.origen[1]) / self.res).astype(int).clip(0, self.mapa.shape[1] - 1)
        return self.mapa[i, j]

    @staticmethod
    def _spline_cerrada(ctrl, paso=1.0):
        """Curva suave (Catmull-Rom) que pasa por los puntos de control, remuestreada cada ~1 m."""
        n = len(ctrl)
        fino = []
        for i in range(n):
            p0, p1, p2, p3 = ctrl[(i - 1) % n], ctrl[i], ctrl[(i + 1) % n], ctrl[(i + 2) % n]
            for t in np.linspace(0, 1, 60, endpoint=False):
                t2, t3 = t * t, t * t * t
                fino.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                                   + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
        fino = np.array(fino)
        seg = np.linalg.norm(np.roll(fino, -1, 0) - fino, axis=1)
        acum = np.concatenate([[0], np.cumsum(seg)])
        total = acum[-1]
        s = np.arange(0, total, paso)
        cerr = np.vstack([fino, fino[:1]])
        return np.stack([np.interp(s, acum, cerr[:, 0]), np.interp(s, acum, cerr[:, 1])], 1)

    def geometria(self):
        hw = self.ancho / 2
        cada = 2
        p = self.puntos[::cada]
        n = self.normal[::cada]
        return {"nombre": self.nombre, "numero": self.numero, "ancho": self.ancho,
                "centro": np.round(p, 2).tolist(),
                "izq": np.round(p + n * hw, 2).tolist(), "der": np.round(p - n * hw, 2).tolist(),
                "salida": [round(float(v), 2) for v in (*self.puntos[0], self.angulo[0])],
                "longitud": round(self.longitud, 1),
                "obstaculos": np.round(self.obstaculos, 2).tolist(),
                "zonas": [{"tipo": z["tipo"], "centro": np.round(self.puntos[z["idx"]], 1).tolist()} for z in self.zonas],
                "curvatura": np.round(self._curvatura()[::cada], 3).tolist()}

    def _curvatura(self):
        da = np.diff(np.unwrap(np.concatenate([self.angulo, self.angulo[:1]])))
        return np.abs(da) / self.ds


def _envolver(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


class Coches:
    """N coches a la vez en el mismo circuito (no chocan entre ellos)."""

    def __init__(self, circuito, n=1, salida_aleatoria=False, max_pasos=6000, semilla=None):
        self.c = circuito
        self.n = n
        self.aleatoria = salida_aleatoria
        self.max_pasos = max_pasos
        self.rng = np.random.default_rng(semilla)
        z = lambda: np.zeros(n)
        self.x, self.y, self.th, self.vx, self.vy, self.w = z(), z(), z(), z(), z(), z()
        self.volante = z()
        self.idx = np.zeros(n, int)
        self.pasos = np.zeros(n, int)
        self.puntos, self.progreso = z(), z()
        self.max_progreso = z()          # lo más lejos que ha llegado en este intento
        self.sin_avanzar = np.zeros(n, int)   # pasos seguidos sin superar ese máximo
        # De dónde salen los puntos (en puntos de pantalla): derrape, velocidad, meta, rapidez
        self.desglose = np.zeros((n, 4))
        self.desliza = np.zeros(n, bool)
        self.tiempo_derrape, self.mejor_derrape, self.combo = z(), z(), z() + 1
        self.pausa_derrape, self.lado_derrape = z() + 99, z()      # tiempo sin derrapar y hacia qué lado iba
        self.fuera_pista = np.zeros(n, bool)
        self.parado = np.zeros(n, int)
        self.ultima_accion = np.full(n, 4)
        self.suelo_actual = np.zeros(n, int)
        self.reiniciar(np.ones(n, bool))

    def reiniciar(self, mascara):
        i = np.flatnonzero(mascara)
        if len(i) == 0:
            return
        c = self.c
        k = self.rng.integers(0, c.M, len(i)) if self.aleatoria else np.zeros(len(i), int)
        self.idx[i] = k
        self.x[i], self.y[i] = c.puntos[k, 0], c.puntos[k, 1]
        self.th[i] = c.angulo[k]
        v0 = 0.0                 # sale parado desde la línea, como en una carrera
        self.vx[i], self.vy[i] = np.cos(self.th[i]) * v0, np.sin(self.th[i]) * v0
        self.w[i] = 0
        self.volante[i] = 0
        for a in (self.pasos, self.parado, self.sin_avanzar):
            a[i] = 0
        for a in (self.puntos, self.progreso, self.max_progreso, self.tiempo_derrape, self.mejor_derrape, self.lado_derrape):
            a[i] = 0.0
        self.pausa_derrape[i] = 99.0
        self.fuera_pista[i] = False
        self.desglose[i] = 0.0
        self.desliza[i] = False

    # ---------------------------------------------------------------- medidas
    def _medidas(self):
        c = self.c
        f = np.stack([np.cos(self.th), np.sin(self.th)], 1)
        r = np.stack([-np.sin(self.th), np.cos(self.th)], 1)
        v = np.stack([self.vx, self.vy], 1)
        vf, vl = (v * f).sum(1), (v * r).sum(1)
        vel = np.hypot(self.vx, self.vy)
        beta = np.where(vel > 2, np.arctan2(vl, np.maximum(vf, -50) + 1e-6), 0.0)
        beta = np.where(vf < 0, np.sign(vl) * np.pi / 2 + beta / 10, beta)   # yendo marcha atrás
        lat = ((np.stack([self.x, self.y], 1) - c.puntos[self.idx]) * c.normal[self.idx]).sum(1)
        orient = _envolver(self.th - c.angulo[self.idx])
        return vf, vl, vel, beta, lat, orient

    def rayos(self):
        """Distancia (m) hasta el césped en cada dirección de RAYOS. Marcha a pasos de 1,5 m."""
        c = self.c
        ang = self.th[:, None] + np.radians(RAYOS)[None]                  # (n, rayos)
        d = np.arange(1.5, ALCANCE + 0.01, 1.5)                            # (pasos,)
        px = self.x[:, None, None] + np.cos(ang)[..., None] * d
        py = self.y[:, None, None] + np.sin(ang)[..., None] * d
        fuera = ~c.asfalto(px, py)                                         # (n, rayos, pasos)
        primero = np.where(fuera.any(2), fuera.argmax(2), len(d))
        return np.concatenate([[0.0], d])[primero]

    def observar(self):
        vf, vl, vel, beta, lat, orient = self._medidas()
        self.ultimos_rayos = self.rayos()
        return np.concatenate([np.stack([vf / 70, vl / 15, self.w / 3, beta / (np.pi / 2), self.volante,
                                         np.minimum(self.tiempo_derrape, 4) / 4], 1),
                               self.ultimos_rayos / ALCANCE], 1).astype(np.float32)

    # ----------------------------------------------------------------- un paso
    def paso(self, acciones):
        c = self.c
        self.ultima_accion = np.asarray(acciones)
        a = np.array(ACCIONES)[acciones]
        giro, gas, freno = a[:, 0].astype(float), a[:, 1].astype(float), a[:, 2].astype(bool)
        th0 = self.th
        f = np.stack([np.cos(th0), np.sin(th0)], 1)
        r = np.stack([-np.sin(th0), np.cos(th0)], 1)
        v = np.stack([self.vx, self.vy], 1)
        vf, vl = (v * f).sum(1), (v * r).sum(1)
        vel = np.hypot(vf, vl)

        # el suelo que pisa (normal, hielo, barro o charco) cambia agarre, motor y rozamiento
        tipo = c.tipo_suelo(self.x, self.y)
        m_agarre, m_motor, m_roce = (np.array([1.0] + [SUELOS[t][k] for t in SUELOS])[tipo]
                                     for k in ("agarre", "motor", "roce"))
        self.suelo_actual = tipo
        # motor, rozamiento y freno de mano
        vf = vf + gas * ACEL * m_motor * (1 - np.clip(vf / VMAX, 0, 1)) * DT
        vf = vf * (1 - np.where(gas > 0, ROCE_AIRE, 0.35) * m_roce * DT)
        vf = np.where(freno, vf * (1 - 1.1 * DT), vf)
        # ¿pierde agarre?
        self.desliza = (np.abs(vl) > UMBRAL_DESLIZ) | freno | (self.desliza & (gas > 0) & (np.abs(vl) > 1.5))
        agarre = np.where(self.desliza, AGARRE_DERRAPE, AGARRE) * m_agarre
        vl = vl * np.exp(-agarre * DT)
        # ir de lado frena un poco
        lado = np.abs(vl) / (vel + 1e-6)
        vf = vf * (1 - 0.35 * lado * DT)
        # volante: gira más rápido cuando desliza
        eficacia = np.clip(vel / 6, 0, 1)
        # el volante no salta: gira de tope a tope en medio segundo
        self.volante = self.volante + np.clip(giro - self.volante, -4 * DT, 4 * DT)
        w_obj = self.volante * eficacia * np.where(self.desliza, 3.0, 2.2)
        self.w = self.w + (w_obj - self.w) * min(1.0, 8 * DT)
        self.th = th0 + self.w * DT
        # la velocidad sigue expresada respecto al morro de antes: así nace el ángulo de derrape
        v = vf[:, None] * f + vl[:, None] * r
        self.vx, self.vy = v[:, 0], v[:, 1]
        x_antes, y_antes = self.x.copy(), self.y.copy()      # para los choques a mucha velocidad
        self.x = self.x + self.vx * DT
        self.y = self.y + self.vy * DT

        # dónde está en el circuito (busca cerca de donde estaba)
        # Fuera del asfalto solo se busca muy cerca: así no puede "atajar" por la hierba y ganar metros
        ventana = np.arange(-6, 41)
        ventana = np.where(self.fuera_pista[:, None], np.clip(ventana[None], -3, 3), ventana[None])
        cand = (self.idx[:, None] + ventana) % c.M
        d2 = (c.puntos[cand, 0] - self.x[:, None]) ** 2 + (c.puntos[cand, 1] - self.y[:, None]) ** 2
        nuevo = cand[np.arange(self.n), d2.argmin(1)]
        salto = ((nuevo - self.idx + c.M // 2) % c.M - c.M // 2) * c.ds
        self.idx = nuevo
        self.progreso += salto
        avanza = self.progreso > self.max_progreso + 0.01
        self.max_progreso = np.maximum(self.max_progreso, self.progreso)
        self.sin_avanzar = np.where(avanza, 0, self.sin_avanzar + 1)
        self.pasos += 1

        vf, vl, vel, beta, lat, orient = self._medidas()
        grados = np.degrees(np.abs(beta))
        # avance real a lo largo de la pista en este paso (continuo, en metros)
        avance = (self.vx * c.tangente[self.idx, 0] + self.vy * c.tangente[self.idx, 1]) * DT
        # Velocidad A LO LARGO DE LA PISTA (no la total): solo cuenta lo que le acerca a la meta.
        # Así zigzaguear por una recta no da más puntos: la parte de la velocidad que va de lado
        # a lado de la carretera no puntúa, y con ella cada metro de pista vale lo mismo o menos.
        v_pista = np.maximum(avance / DT, 0.0)
        # Puntos de derrape: ir de lado (10-75°), rápido y avanzando por la pista
        # Fuera del asfalto no puntúa nada (ni derrape ni velocidad) y además resta (CASTIGO_FUERA)
        en_asfalto = np.abs(lat) <= c.ancho / 2
        self.fuera_pista = ~en_asfalto
        derrapa = (v_pista > 8) & (grados > 10) & (grados < 75) & en_asfalto
        # Tiempo seguido derrapando. Un derrape real a veces sale un instante del rango (el ángulo baja al
        # contravolantear o la velocidad cae un poco): hasta PAUSA_DERRAPE s se mantiene el contador (sin sumar).
        # Cambiar de lado (zigzag) lo reinicia siempre.
        lado = np.sign(beta)
        cambia = derrapa & (self.tiempo_derrape > 0) & (lado != self.lado_derrape)
        self.pausa_derrape = np.where(derrapa, 0.0, self.pausa_derrape + DT)
        self.tiempo_derrape = np.where(derrapa, np.where(cambia, DT, self.tiempo_derrape + DT),
                                       np.where(self.pausa_derrape <= PAUSA_DERRAPE, self.tiempo_derrape, 0.0))
        self.lado_derrape = np.where(derrapa, lado, self.lado_derrape)
        # Combo: cuanto más tiempo seguido derrapando, más vale cada instante (x1 a x3).
        self.combo = 1 + np.minimum(self.tiempo_derrape, 4.0) / 2
        # Puntos = velocidad² × ángulo × combo: derrapar despacio apenas puntúa
        pts_derrape = np.where(derrapa, 0.4 * (v_pista / 20) ** 2 * np.clip(grados / 30, 0, 1.5) * self.combo, 0.0)
        # La velocidad también puntúa (poco): ir rápido hacia la meta suma aunque no derrape
        pts_velocidad = np.where((avance > 0.12) & en_asfalto, PUNTOS_VELOCIDAD * (v_pista / 20) ** 2, 0.0)
        pts = pts_derrape + pts_velocidad
        self.desglose[:, 0] += pts_derrape * 10
        self.desglose[:, 1] += pts_velocidad * 10
        self.mejor_derrape = np.maximum(self.mejor_derrape, self.tiempo_derrape)
        self.puntos += pts * 10
        self.parado = np.where(vel < 2.5, self.parado + 1, 0)

        # Muere al llegar al guardarraíl (VALLA m más allá del borde), no al pisar la hierba
        fuera = np.abs(lat) > c.ancho / 2 + VALLA
        golpe = np.zeros(self.n, bool)
        if len(c.obstaculos):     # chocar con un obstáculo: el centro a menos de su radio + 1 m (la carrocería lo toca)
            o = c.obstaculos
            # distancia al TRAMO recorrido en este paso (a 250 km/h avanza 2,3 m por paso: así no lo atraviesa)
            sx, sy = (self.x - x_antes)[:, None], (self.y - y_antes)[:, None]
            px, py = o[None, :, 0] - x_antes[:, None], o[None, :, 1] - y_antes[:, None]
            k = np.clip((px * sx + py * sy) / np.maximum(sx * sx + sy * sy, 1e-9), 0, 1)
            d2 = (px - k * sx) ** 2 + (py - k * sy) ** 2
            golpe = (d2 < (o[None, :, 2] + 1.0) ** 2).any(1)
        sale = fuera | golpe
        trompo = grados > 110
        # Marcha atrás: solo muere si cruza la meta al revés (ATRAS_SALIDA m por detrás de la salida).
        # Dar la vuelta a mitad de circuito no mata: ir hacia atrás no puntúa, así que ya es castigo
        # (y si vuelve hasta la meta al revés, muere ahí).
        atras = self.progreso < -ATRAS_SALIDA
        # Sin avanzar: si en SIN_AVANZAR s no llega más lejos que antes (se ha dado la vuelta, da vueltas en la
        # hierba o va de lado sin rumbo), el intento se acaba. No mata por girar un momento: tiene 6 s para retomar.
        perdido = self.sin_avanzar > SIN_AVANZAR / DT
        atascado = (self.parado > 60) & (self.pasos > 45)      # en la salida se le da 1,5 s para arrancar
        fin_tiempo = self.pasos >= self.max_pasos
        meta = (self.progreso >= c.longitud) & ~sale & en_asfalto     # la meta se cruza por el asfalto
        choque = (sale | trompo | atras | atascado | perdido) & ~meta
        # Lo único que se le premia: derrapar (pts) y cruzar la meta (más si va derrapando).
        # Morir no da puntos y corta el intento: así aprende que por ahí no es.
        v_media = self.progreso / np.maximum(self.pasos * DT, DT)
        premio_rapidez = meta * META_RAPIDEZ * np.clip(v_media / 20, 0, 2.5)
        premio_meta = meta * (META_PREMIO + META_DERRAPANDO * derrapa) + premio_rapidez
        self.puntos += premio_meta * 10
        self.desglose[:, 2] += (premio_meta - premio_rapidez) * 10
        self.desglose[:, 3] += premio_rapidez * 10
        recompensa = COEF_AVANCE * avance + pts + premio_meta - 10.0 * choque - CASTIGO_FUERA * self.fuera_pista
        # Por qué acaba: 1 llega al guardarraíl, 7 choca con un obstáculo, 2 trompo, 3 marcha atrás (meta al revés),
        # 6 parado, 8 sin avanzar, 4 se acaba el tiempo, 5 meta
        motivo = np.where(meta, 5, np.where(golpe, 7, np.where(fuera, 1, np.where(trompo, 2, np.where(atras, 3, np.where(atascado, 6,
                          np.where(perdido, 8, np.where(fin_tiempo, 4, 0))))))))
        return recompensa.astype(np.float32), choque | fin_tiempo | meta, motivo

    def foto(self, i=0):
        vf, vl, vel, beta, lat, orient = self._medidas()
        return {"x": round(float(self.x[i]), 2), "y": round(float(self.y[i]), 2), "th": round(float(self.th[i]), 3),
                "vel": round(float(vel[i]) * 3.6, 0), "angulo": round(float(math.degrees(beta[i])), 0),
                "desliza": bool(self.desliza[i]), "puntos": round(float(self.puntos[i]), 0),
                "recorrido": round(float(self.progreso[i] / self.c.longitud), 3),
                "suelo": TIPOS_SUELO[int(self.suelo_actual[i])],
                "rayos": [round(float(v), 1) for v in self.rayos()[i]],
                "derrape_seg": round(float(self.tiempo_derrape[i]), 1), "fuera": bool(self.fuera_pista[i]), "combo": round(float(self.combo[i]), 1),
                "volante": round(float(self.volante[i]), 2),
                "gas": ACCIONES[int(self.ultima_accion[i])][1], "freno": ACCIONES[int(self.ultima_accion[i])][2]}
