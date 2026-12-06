"""
cerebro.py - La red neuronal del piloto, escrita a mano con NumPy.

Estructura:  15 entradas -> 64 neuronas -> 64 neuronas -> 9 acciones (+ 1 "valor")

Aprende con PPO (aprendizaje por refuerzo):
  1. Un solo coche conduce un intento entero con el cerebro actual (probando cosas al azar a veces).
  2. Se apunta qué vio, qué hizo y qué puntos ganó en cada paso.
  3. Al acabar, repasa los últimos pasos: las acciones que salieron MEJOR de lo esperado
     se vuelven más probables, y las que salieron peor, menos. Y vuelta a salir.
"""
import numpy as np


class Cerebro:
    def __init__(self, n_in, n_act, oculta=64, lr=3e-4, gamma=0.99, lam=0.95, clip=0.2,
                 entropia=0.01, semilla=0):
        self.n_in, self.n_act = n_in, n_act
        self.lr, self.gamma, self.lam, self.clip, self.c_ent = lr, gamma, lam, clip, entropia
        self.rng = np.random.default_rng(semilla)
        r = self.rng
        w = lambda a, b, e=1.0: (r.normal(0, np.sqrt(1 / a), (a, b)) * e).astype(np.float32)
        self.p = {"W1": w(n_in, oculta), "b1": np.zeros(oculta, np.float32),
                  "W2": w(oculta, oculta), "b2": np.zeros(oculta, np.float32),
                  "Wp": w(oculta, n_act, 0.01), "bp": np.zeros(n_act, np.float32),
                  "Wv": w(oculta, 1, 0.1), "bv": np.zeros(1, np.float32)}
        self.m = {k: np.zeros_like(v) for k, v in self.p.items()}
        self.v = {k: np.zeros_like(v) for k, v in self.p.items()}
        self.t = 0
        self.generacion = 0
        self.experiencias = 0
        self.perdidas = {"actor": 0.0, "critico": 0.0, "curiosidad": 0.0}

    def adelante(self, x):
        p = self.p
        h1 = np.tanh(x @ p["W1"] + p["b1"])
        h2 = np.tanh(h1 @ p["W2"] + p["b2"])
        lg = h2 @ p["Wp"] + p["bp"]
        lg = lg - lg.max(1, keepdims=True)
        pr = np.exp(lg)
        pr /= pr.sum(1, keepdims=True)
        return h1, h2, pr, (h2 @ p["Wv"] + p["bv"])[:, 0]

    def actuar(self, x, explorar=True):
        h1, h2, pr, v = self.adelante(x)
        if explorar:
            a = (self.rng.random((len(x), 1)) > pr.cumsum(1)).sum(1).clip(0, self.n_act - 1)
        else:
            a = pr.argmax(1)
        return a, np.log(pr[np.arange(len(x)), a] + 1e-8), v, pr, h1, h2

    def aprender(self, lote, v_final, epocas=4, minilote=1024):
        obs = np.stack([b[0] for b in lote]); acc = np.stack([b[1] for b in lote])
        lp0 = np.stack([b[2] for b in lote]); val = np.stack([b[3] for b in lote])
        rec = np.stack([b[4] for b in lote]); fin = np.stack([b[5] for b in lote]).astype(np.float32)
        T, N = rec.shape
        # Ventaja: ¿salió mejor o peor de lo esperado? (GAE)
        ven = np.zeros_like(rec)
        acum = np.zeros(N, np.float32)
        sig = v_final
        for t in reversed(range(T)):
            sigue = 1 - fin[t]
            delta = rec[t] + self.gamma * sig * sigue - val[t]
            acum = delta + self.gamma * self.lam * sigue * acum
            ven[t] = acum
            sig = val[t]
        ret = ven + val
        X = obs.reshape(T * N, -1); A = acc.reshape(-1); LP = lp0.reshape(-1); R = ret.reshape(-1)
        ADV = ven.reshape(-1); ADV = (ADV - ADV.mean()) / (ADV.std() + 1e-8)
        idx = np.arange(T * N)
        for _ in range(epocas):
            self.rng.shuffle(idx)
            for k in range(0, len(idx), minilote):
                s = idx[k:k + minilote]
                self._paso(X[s], A[s], LP[s], ADV[s], R[s])
        self.generacion += 1
        self.experiencias += T * N

    def _paso(self, x, a, lp0, adv, ret):
        p = self.p
        n = len(x)
        h1, h2, pr, v = self.adelante(x)
        f = np.arange(n)
        lp = np.log(pr[f, a] + 1e-8)
        ratio = np.exp(lp - lp0)
        recortado = ((adv >= 0) & (ratio > 1 + self.clip)) | ((adv < 0) & (ratio < 1 - self.clip))
        g_lp = np.where(recortado, 0.0, -adv * ratio) / n
        oh = np.zeros_like(pr); oh[f, a] = 1
        dlg = g_lp[:, None] * (oh - pr)
        lpa = np.log(pr + 1e-8)
        H = -(pr * lpa).sum(1)
        dlg += self.c_ent * pr * (lpa + H[:, None]) / n
        dv = 0.5 * (v - ret) / n
        g = {"Wp": h2.T @ dlg, "bp": dlg.sum(0), "Wv": h2.T @ dv[:, None], "bv": dv.sum(keepdims=True)}
        d2 = (dlg @ p["Wp"].T + dv[:, None] @ p["Wv"].T) * (1 - h2 ** 2)
        g["W2"], g["b2"] = h1.T @ d2, d2.sum(0)
        d1 = (d2 @ p["W2"].T) * (1 - h1 ** 2)
        g["W1"], g["b1"] = x.T @ d1, d1.sum(0)
        norma = np.sqrt(sum(float((q ** 2).sum()) for q in g.values()))
        if norma > 0.5:
            g = {k: q * 0.5 / norma for k, q in g.items()}
        self.t += 1
        for k in p:
            self.m[k] = 0.9 * self.m[k] + 0.1 * g[k]
            self.v[k] = 0.999 * self.v[k] + 0.001 * g[k] ** 2
            p[k] -= (self.lr * (self.m[k] / (1 - 0.9 ** self.t))
                     / (np.sqrt(self.v[k] / (1 - 0.999 ** self.t)) + 1e-8)).astype(np.float32)
        self.perdidas = {"actor": float(-(adv * ratio).mean()), "critico": float(((v - ret) ** 2).mean()),
                         "curiosidad": float(H.mean())}

    def guardar(self, ruta):
        """ruta puede ser un nombre de archivo o un archivo ya abierto (así lo usa el guardado seguro)."""
        np.savez(ruta, t=self.t, gen=self.generacion, exp=self.experiencias,
                 **{f"p_{k}": v for k, v in self.p.items()}, **{f"m_{k}": v for k, v in self.m.items()},
                 **{f"v_{k}": v for k, v in self.v.items()})

    def cargar(self, ruta):
        d = np.load(ruta)
        if d["p_W1"].shape != self.p["W1"].shape:
            raise ValueError("cerebro de otro tamaño")
        for k in self.p:
            self.p[k], self.m[k], self.v[k] = d[f"p_{k}"], d[f"m_{k}"], d[f"v_{k}"]
        self.t, self.generacion, self.experiencias = int(d["t"]), int(d["gen"]), int(d["exp"])
