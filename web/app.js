// Celeritas - la parte visual (claro y minimalista)
"use strict";
const $ = (id) => document.getElementById(id);
const S = 8;                       // píxeles por metro en la capa del circuito
const ESCALA = 9;                  // píxeles por metro en pantalla: FIJO, en las dos cámaras (el coche mide 4,5 m = 40 px)
const COL = { coral: "#ff6b6b", menta: "#2ec4b6", ambar: "#ffb703", lila: "#8e7dff", texto: "#eef0f6", suave: "#a8adc0",
  tenue: "#6f7590", linea: "#2c3040" };
const RAYOS = [-90, -55, -30, -12, 0, 12, 30, 55, 90];
// un color de suelo suave para cada uno de los 10 mapas
const SUELOS = ["#1e3a2d", "#1a3343", "#3b3122", "#2a3a21", "#16393d", "#3b2422", "#3e2b1d", "#253349", "#15352a", "#29273f"];
const COCHE = "#e0285a";          // rojo caramelo del coche (para el minimapa)
const COL_FANTASMAS = ["#ffd166", "#7cf8ff", "#b18cff", "#7dff9b", "#ff9f6b", "#ff7eb6", "#9ad0ff", "#c3f584", "#ffb3a7", "#d7c4ff"];
const colorFantasma = (k) => COL_FANTASMAS[k % COL_FANTASMAS.length];     // el n.º 1, dorado

let pista = null, limites = null, capaPista = null, capaMarcas = null, ctxMarcas = null, errores = [];
let suelo = SUELOS[0];
let estado = null, historial = [], red = null, aristas = null, mapas = null;
let trazo = null;              // detalles del circuito (pianos, grava, vallas) del mapa cargado
let fantasmas = [], versionFantasmas = -1, versionPista = -1, seqChoques = 0;
let cola = [], ultimoSeq = 0, genActual = -1, framesEp = 0, acumulado = 0, fraccion = 0;
let ia = null, iaPrev = null;
let vista = "seguir", cam = { x: 0, y: 0, iniciada: false };   // seguir al coche o cámara libre (se arrastra)
let ruedasPrev = null, humo = [], chispas = [], textos = [], sacudida = 0, recorridoRuedas = 0;
let pxP = 1;                        // cuánto mide un píxel de pantalla en la capa (para tamaños fijos)
let ultimoTiempo = performance.now(), ultimoMini = 0;
const tam = new Map();

const fmt = (x, d = 0) => (x === null || x === undefined || !isFinite(x)) ? "-" :
  Number(x).toLocaleString(idioma === "en" ? "en-US" : "es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
async function pedir(url) { const r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); }
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function mezcla(a, b, t) {
  t = Math.max(0, Math.min(1, t));
  const pa = hex(a), pb = hex(b);
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",")})`;
}
const lerp = (a, b, t) => a + (b - a) * t;
const lerpAng = (a, b, t) => a + (((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * t;
const texto = (el, t) => { if (el.textContent !== t) el.textContent = t; };

const observador = new ResizeObserver((es) => es.forEach((e) => tam.set(e.target, e.contentRect)));
function lienzo(canvas) {
  if (!tam.has(canvas)) { observador.observe(canvas); tam.set(canvas, canvas.getBoundingClientRect()); }
  const r = tam.get(canvas), dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

// ------------------------------------------------------------- el circuito
const W2L = (x, y) => [(x - limites.x0) * S, (limites.y1 - y) * S];   // mundo -> capa (y hacia arriba)

// un cuadradito de ruido para dar grano al suelo y al asfalto (se repite como baldosa)
function texturaRuido(color, fuerza) {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128;
  const g = cv.getContext("2d"), im = g.createImageData(128, 128), [r, gg, b] = hex(color);
  for (let i = 0; i < im.data.length; i += 4) {
    const n = (Math.random() - 0.5) * fuerza;
    im.data[i] = r + n; im.data[i + 1] = gg + n; im.data[i + 2] = b + n; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); return cv;
}
// ---------------------------------------------------------------- el circuito, con detalle
// Lo que rodea al asfalto, calculado una vez por mapa y usado igual en 2D y en 3D:
//  - pianos (bordillos rojos y blancos) DENTRO del asfalto en las curvas cerradas: se puede pisar,
//  - grava por fuera de las curvas cerradas y vallas alrededor. Fuera del asfalto no puntúa y resta;
//    el intento acaba al llegar a la valla (VALLA m más allá del borde).
const VALLA = 4.0;                       // metros desde el borde del asfalto hasta la valla (igual que VALLA en fisica.py)
function trazado(p) {
  const P = p.centro, I = p.izq, n = P.length, hw = p.ancho / 2;
  const ang = (i) => { const a = P[(i + 1) % n], b = P[(i - 1 + n) % n]; return Math.atan2(a[1] - b[1], a[0] - b[0]); };
  const nrm = P.map((q, i) => [(I[i][0] - q[0]) / hw, (I[i][1] - q[1]) / hw]);       // hacia la izquierda
  // giro con signo en ~12 m (+ = curva a la izquierda)
  const giro = P.map((_, i) => ((ang((i + 3) % n) - ang((i - 3 + n) % n) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  const cerrada = giro.map((g) => Math.abs(g) > 0.22);                                // radio < ~50 m
  const muyCerrada = giro.map((g) => Math.abs(g) > 0.34);                             // radio < ~35 m
  // vallas: un punto por cada punto del centro, a cada lado; se quita donde chocaría con otra parte
  // del circuito o por dentro de una curva tan cerrada que la valla se cruzaría consigo misma
  const D = hw + VALLA, rejilla = new Map(), celda = 12;
  const clave = (x, y) => `${Math.floor(x / celda)},${Math.floor(y / celda)}`;
  P.forEach((q, i) => { const k = clave(q[0], q[1]); if (!rejilla.has(k)) rejilla.set(k, []); rejilla.get(k).push(i); });
  const libre = (x, y) => {
    const cx = Math.floor(x / celda), cy = Math.floor(y / celda), r = Math.ceil(D / celda);
    for (let a = cx - r; a <= cx + r; a++) for (let b = cy - r; b <= cy + r; b++)
      for (const j of rejilla.get(`${a},${b}`) || []) if (Math.hypot(P[j][0] - x, P[j][1] - y) < D - 0.3) return false;
    return true;
  };
  const vallas = [1, -1].map((lado) => P.map((q, i) => {
    const x = q[0] + nrm[i][0] * D * lado, y = q[1] + nrm[i][1] * D * lado;
    // por fuera de una curva muy cerrada: muro de neumáticos en vez de valla
    const fuera = muyCerrada[i] && Math.sign(giro[i]) === -lado;
    return libre(x, y) ? { x, y, neumaticos: fuera } : null;
  }));
  return { P, n, hw, nrm, giro, cerrada, muyCerrada, vallas, lado: (i, d, s) => [P[i][0] + nrm[i][0] * d * s, P[i][1] + nrm[i][1] * d * s] };
}

function pianos(c, T) {                  // por dentro del borde, en las curvas cerradas, por los dos lados
  for (let i = 0; i < T.n; i++) {
    if (!T.cerrada[i]) continue;
    const j = (i + 1) % T.n;
    for (const s of [1, -1]) {
      c.strokeStyle = Math.floor(i / 1) % 2 ? "#e8eaf0" : "#d6283f"; c.lineWidth = 0.9 * S; c.lineCap = "butt";
      c.beginPath(); c.moveTo(...W2L(...T.lado(i, T.hw - 0.45, s))); c.lineTo(...W2L(...T.lado(j, T.hw - 0.45, s))); c.stroke();
    }
  }
  c.lineCap = "round";
}

function lineaBorde(c, T) {             // línea blanca continua justo por dentro del borde (donde no hay piano)
  c.strokeStyle = "rgba(232,234,240,0.9)"; c.lineWidth = 0.3 * S; c.lineCap = "butt";
  for (const s of [1, -1]) {
    c.beginPath();
    for (let i = 0; i <= T.n; i++) {
      const k = i % T.n, [x, y] = W2L(...T.lado(k, T.hw - 0.2, s));
      if (T.cerrada[k]) { c.moveTo(x, y); continue; }
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  }
  c.lineCap = "round";
}

function grava(c, T) {                   // escapatorias de grava por fuera de las curvas muy cerradas
  c.fillStyle = c.createPattern(texturaRuido("#b39a72", 22), "repeat");
  for (let i = 0; i < T.n; i++) {
    if (!T.muyCerrada[i]) continue;
    const j = (i + 1) % T.n, s = -Math.sign(T.giro[i]);
    const a = W2L(...T.lado(i, T.hw - 0.1, s)), b = W2L(...T.lado(j, T.hw - 0.1, s)), d = W2L(...T.lado(j, T.hw + VALLA - 0.4, s)), e = W2L(...T.lado(i, T.hw + VALLA - 0.4, s));
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(...d); c.lineTo(...e); c.closePath(); c.fill();
  }
}

function vallas2d(c, T) {
  for (const linea of T.vallas) {
    for (let i = 0; i < T.n; i++) {
      const a = linea[i], b = linea[(i + 1) % T.n];
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 6) continue;
      const pa = W2L(a.x, a.y), pb = W2L(b.x, b.y);
      if (a.neumaticos) {              // muro de neumáticos: negro con una banda roja y blanca
        c.strokeStyle = "#16171c"; c.lineWidth = 1.1 * S; c.lineCap = "round";
        c.beginPath(); c.moveTo(...pa); c.lineTo(...pb); c.stroke();
        c.strokeStyle = i % 2 ? "#e8eaf0" : "#d6283f"; c.lineWidth = 0.35 * S; c.lineCap = "butt";
        c.beginPath(); c.moveTo(...pa); c.lineTo(...pb); c.stroke();
      } else {                          // valla metálica (guardarraíl) con sus postes
        c.strokeStyle = "rgba(0,0,0,0.35)"; c.lineWidth = 0.55 * S; c.lineCap = "round";
        c.beginPath(); c.moveTo(pa[0] + 0.15 * S, pa[1] + 0.2 * S); c.lineTo(pb[0] + 0.15 * S, pb[1] + 0.2 * S); c.stroke();
        c.strokeStyle = "#b9bfca"; c.lineWidth = 0.32 * S;
        c.beginPath(); c.moveTo(...pa); c.lineTo(...pb); c.stroke();
        if (i % 2 === 0) { c.fillStyle = "#6c7280"; c.fillRect(pa[0] - 0.2 * S, pa[1] - 0.2 * S, 0.4 * S, 0.4 * S); }
      }
    }
  }
  c.lineCap = "round";
}

function parrilla(c, T) {                // cajones de salida pintados detrás de la meta, siguiendo la curva de la pista
  c.strokeStyle = "rgba(240,240,245,0.75)"; c.lineWidth = 0.25 * S; c.lineCap = "butt";
  const paso = Math.hypot(T.P[1][0] - T.P[0][0], T.P[1][1] - T.P[0][1]) || 2;     // metros entre puntos del centro
  for (let k = 0; k < 6; k++) {
    const i = ((T.n - Math.round((6 + k * 8) / paso)) % T.n + T.n) % T.n, j = (i + 1) % T.n;
    const fx0 = T.P[j][0] - T.P[i][0], fy0 = T.P[j][1] - T.P[i][1], l = Math.hypot(fx0, fy0) || 1, fx = fx0 / l, fy = fy0 / l;
    const [nx, ny] = T.nrm[i], t = (k % 2 ? -1 : 1) * T.hw * 0.45, w = Math.min(2.4, T.hw * 0.7);
    const o = T.P[i];
    const p = (dt, dl) => W2L(o[0] + nx * (t + dt) + fx * dl, o[1] + ny * (t + dt) + fy * dl);
    c.beginPath(); c.moveTo(...p(-w / 2, -2.5)); c.lineTo(...p(-w / 2, 0)); c.lineTo(...p(w / 2, 0)); c.lineTo(...p(w / 2, -2.5)); c.stroke();
  }
  c.lineCap = "round";
}

async function cargarPista(mapa = null) {
  if (pista) guardarMarcas();                       // las del mapa que se deja, antes de cambiar
  pista = await pedir(mapa === null ? "/api/pista" : `/api/pista?mapa=${mapa}`);
  suelo = SUELOS[(pista.numero - 1) % SUELOS.length];
  const xs = pista.izq.concat(pista.der).map((p) => p[0]), ys = pista.izq.concat(pista.der).map((p) => p[1]);
  const m = 40;
  limites = { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(...ys) - m, y1: Math.max(...ys) + m };
  const ancho = Math.ceil((limites.x1 - limites.x0) * S), alto = Math.ceil((limites.y1 - limites.y0) * S);
  const nueva = () => { const c = document.createElement("canvas"); c.width = ancho; c.height = alto; return c; };
  capaPista = nueva(); capaMarcas = nueva();
  ctxMarcas = capaMarcas.getContext("2d");
  recuperarMarcas();                                // las marcas que había la última vez en este mapa
  ruedasPrev = null; humo = []; chispas = []; seqChoques = 0; errores = []; cam.iniciada = false;
  const c = capaPista.getContext("2d");
  const camino = (pts) => { c.beginPath(); pts.forEach((p, i) => { const [x, y] = W2L(p[0], p[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); };
  c.lineJoin = "round"; c.lineCap = "round";
  // suelo con grano (hierba/tierra), para que no sea un color plano
  c.fillStyle = suelo; c.fillRect(0, 0, ancho, alto);
  c.fillStyle = c.createPattern(texturaRuido(suelo, 26), "repeat"); c.fillRect(0, 0, ancho, alto);
  // grava en las curvas muy cerradas, sombra bajo la pista, asfalto con grano, borde blanco y pianos
  // (todo lo que se ve como pista es pista: el borde blanco y los pianos están DENTRO del asfalto)
  trazo = trazado(pista);
  grava(c, trazo);
  camino(pista.centro);
  c.save(); c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = 8 * S;
  c.strokeStyle = "#24262e"; c.lineWidth = (pista.ancho + 0.25) * S; c.stroke(); c.restore();
  camino(pista.centro);
  c.strokeStyle = "#2f323c"; c.lineWidth = pista.ancho * S; c.stroke();                        // asfalto
  c.strokeStyle = c.createPattern(texturaRuido("#2f323c", 16), "repeat"); c.stroke();
  // rodadura más oscura por el centro (donde pasan los coches)
  c.strokeStyle = "rgba(0,0,0,0.12)"; c.lineWidth = pista.ancho * 0.45 * S; c.stroke();
  c.setLineDash([3 * S, 6 * S]); c.strokeStyle = "rgba(255,255,255,0.22)"; c.lineWidth = 0.3 * S; c.stroke(); c.setLineDash([]);
  lineaBorde(c, trazo);
  pianos(c, trazo);
  parrilla(c, trazo);
  vallas2d(c, trazo);
  // retos: zonas de suelo (los ojos no las ven) y obstáculos (sí los ven)
  const COL_ZONA = { hielo: "rgba(175,230,255,0.42)", barro: "rgba(122,82,44,0.75)", charco: "rgba(70,140,220,0.5)" };
  for (const z of pista.zonas || []) {
    c.beginPath(); z.centro.forEach((p, i) => { const [x, y] = W2L(p[0], p[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.lineCap = "round"; c.strokeStyle = COL_ZONA[z.tipo]; c.lineWidth = (pista.ancho - 0.6) * S; c.stroke();
  }
  const estilo = ["Volcán", "Cañón", "Colinas"].includes(pista.nombre) ? "roca" : ["Selva", "Bahía"].includes(pista.nombre) ? "tronco" : "cono";
  for (const [ox, oy, r] of pista.obstaculos || []) {
    const [x, y] = W2L(ox, oy), R = r * S;
    c.save(); c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = 0.8 * S; c.shadowOffsetY = 0.3 * S;
    if (estilo === "cono") {
      c.fillStyle = "#ff7a1a"; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill(); c.restore();
      c.strokeStyle = "#ffffff"; c.lineWidth = 0.25 * S; c.beginPath(); c.arc(x, y, R * 0.6, 0, 7); c.stroke();
      c.fillStyle = "#ffb27a"; c.beginPath(); c.arc(x, y, R * 0.25, 0, 7); c.fill();
    } else if (estilo === "roca") {
      c.fillStyle = "#6b6670"; c.beginPath();
      for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283, rr = R * (0.8 + 0.2 * Math.sin(k * 2.7 + ox)); c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      c.closePath(); c.fill(); c.restore();
      c.fillStyle = "rgba(255,255,255,0.15)"; c.beginPath(); c.arc(x - R * 0.25, y - R * 0.25, R * 0.35, 0, 7); c.fill();
    } else {
      c.translate(x, y); c.rotate(ox); c.fillStyle = "#7a4a26"; c.beginPath(); c.roundRect(-R * 1.4, -R * 0.55, R * 2.8, R * 1.1, R * 0.5); c.fill(); c.restore();
      c.strokeStyle = "rgba(0,0,0,0.25)"; c.lineWidth = 0.15 * S; c.beginPath(); c.arc(x, y, R * 0.3, 0, 7); c.stroke();
    }
  }
  // meta a cuadros
  const [sx, sy, sa] = pista.salida;
  const nx = -Math.sin(sa), ny = Math.cos(sa), hw = pista.ancho / 2, n = 8;
  for (let k = 0; k < n; k++) for (let f = 0; f < 2; f++) {
    const t0 = -hw + k * pista.ancho / n;
    const p = W2L(sx + nx * t0 + Math.cos(sa) * f * 1.4, sy + ny * t0 + Math.sin(sa) * f * 1.4);
    c.fillStyle = (k + f) % 2 ? "#f4f5f8" : "#15161b";
    c.save(); c.translate(...p); c.rotate(-sa); c.fillRect(0, -(pista.ancho / n) * S, 1.4 * S, (pista.ancho / n) * S); c.restore();
  }
}

// --------------------------------------------------------------- el coche
// Coche de drift inspirado en un S15 tuneado (rojo caramelo, capó de carbono, techo negro, alerón GT).
// La carrocería se pinta UNA vez en alta resolución (con degradados que le dan volumen) y luego
// solo se gira y se mueve. Lo que cambia en cada fotograma va aparte: sombra, ruedas,
// suspensión (balanceo y cabeceo), faros sobre el asfalto, luces de freno y petardeo del escape.
const LARGO = 4.5, ANCHO = 1.9, RS = 48;            // RS: píxeles por metro del dibujo del coche
function contornoCoche(g) {                          // planta de la carrocería, en metros (morro hacia +x)
  g.beginPath();
  g.moveTo(2.18, -0.6); g.quadraticCurveTo(2.3, 0, 2.18, 0.6);           // paragolpes delantero
  g.quadraticCurveTo(2.1, 0.86, 1.85, 0.92);
  g.quadraticCurveTo(1.35, 1.0, 0.95, 0.94);                               // aleta delantera ancha
  g.lineTo(-0.95, 0.92);                                                    // puerta
  g.quadraticCurveTo(-1.4, 1.0, -1.85, 0.95);                              // aleta trasera
  g.quadraticCurveTo(-2.2, 0.88, -2.24, 0.55);
  g.lineTo(-2.24, -0.55);
  g.quadraticCurveTo(-2.2, -0.88, -1.85, -0.95);
  g.quadraticCurveTo(-1.4, -1.0, -0.95, -0.92);
  g.lineTo(0.95, -0.94);
  g.quadraticCurveTo(1.35, -1.0, 1.85, -0.92);
  g.quadraticCurveTo(2.1, -0.86, 2.18, -0.6);
  g.closePath();
}
function trapecio(g, x0, x1, a0, a1, r = 0) {        // de x0 a x1, ancho a0 en x0 y a1 en x1
  g.beginPath(); g.moveTo(x0, -a0 / 2); g.lineTo(x1, -a1 / 2); g.lineTo(x1, a1 / 2); g.lineTo(x0, a0 / 2); g.closePath();
}
const spriteCoche = (() => {
  const W = 5.4, H = 2.6, cv = document.createElement("canvas");
  cv.width = W * RS; cv.height = H * RS;
  const g = cv.getContext("2d");
  g.translate(cv.width / 2, cv.height / 2); g.scale(RS, RS); g.lineJoin = "round";
  // faldones y labio delantero (negro, asoman un poco)
  g.save(); g.scale(1.012, 1.03); contornoCoche(g); g.fillStyle = "#0b0b0f"; g.fill(); g.restore();
  // carrocería: rojo caramelo con volumen (oscuro en los lados, brillante arriba)
  contornoCoche(g);
  let gr = g.createLinearGradient(0, -1, 0, 1);
  gr.addColorStop(0, "#3d0310"); gr.addColorStop(0.12, "#7d0a22"); gr.addColorStop(0.32, "#c4163f"); gr.addColorStop(0.5, "#e0285a");
  gr.addColorStop(0.68, "#c4163f"); gr.addColorStop(0.88, "#7d0a22"); gr.addColorStop(1, "#3d0310");
  g.fillStyle = gr; g.fill();
  // reflejo metálico a lo largo
  gr = g.createLinearGradient(-2.2, 0, 2.2, 0);
  gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.55, "rgba(255,200,215,0.18)"); gr.addColorStop(0.7, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fill();
  // abultado de las aletas (sombra suave)
  for (const [x, y] of [[1.38, 0.86], [1.38, -0.86], [-1.4, 0.87], [-1.4, -0.87]]) {
    const r = g.createRadialGradient(x, y, 0, x, y, 0.5);
    r.addColorStop(0, "rgba(255,120,150,0.25)"); r.addColorStop(1, "rgba(255,120,150,0)");
    g.fillStyle = r; g.beginPath(); g.ellipse(x, y, 0.55, 0.16, 0, 0, 7); g.fill();
  }
  // vinilo lateral (un trazo morado oscuro, sin marcas)
  g.strokeStyle = "rgba(25,0,12,0.35)"; g.lineWidth = 0.05;
  for (const s of [1, -1]) { g.beginPath(); g.moveTo(1.6, 0.83 * s); g.bezierCurveTo(0.6, 0.7 * s, -0.4, 0.9 * s, -1.7, 0.78 * s); g.stroke(); }
  // capó de carbono con salida de aire
  trapecio(g, 0.78, 2.08, 1.5, 1.2); 
  gr = g.createLinearGradient(0, -0.75, 0, 0.75);
  gr.addColorStop(0, "#08080b"); gr.addColorStop(0.5, "#24252c"); gr.addColorStop(1, "#08080b");
  g.fillStyle = gr; g.fill();
  g.save(); g.clip(); g.strokeStyle = "rgba(255,255,255,0.035)"; g.lineWidth = 0.03;
  for (let k = -3; k < 4; k += 0.08) { g.beginPath(); g.moveTo(k, -1); g.lineTo(k + 1, 1); g.stroke(); }   // trama del carbono
  g.restore();
  g.fillStyle = "#050507"; g.beginPath(); g.roundRect(1.25, -0.28, 0.42, 0.56, 0.06); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.12)"; g.lineWidth = 0.02;
  for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(1.3 + k * 0.08, -0.24); g.lineTo(1.3 + k * 0.08, 0.24); g.stroke(); }
  // luna delantera con reflejo
  trapecio(g, 0.78, 0.18, 1.42, 1.28);
  gr = g.createLinearGradient(0.78, -0.7, 0.18, 0.7);
  gr.addColorStop(0, "#1c2a3e"); gr.addColorStop(0.45, "#0b111b"); gr.addColorStop(1, "#060a10");
  g.fillStyle = gr; g.fill();
  g.fillStyle = "rgba(200,225,255,0.18)"; g.beginPath(); g.moveTo(0.7, -0.6); g.lineTo(0.55, -0.6); g.lineTo(0.3, 0.55); g.lineTo(0.45, 0.55); g.closePath(); g.fill();
  // techo negro brillante
  g.beginPath(); g.roundRect(-0.82, -0.64, 1.0, 1.28, 0.12);
  gr = g.createLinearGradient(0, -0.64, 0, 0.64);
  gr.addColorStop(0, "#050506"); gr.addColorStop(0.35, "#1d1e24"); gr.addColorStop(0.5, "#2c2d35"); gr.addColorStop(0.65, "#1d1e24"); gr.addColorStop(1, "#050506");
  g.fillStyle = gr; g.fill();
  g.fillStyle = "rgba(255,255,255,0.08)"; g.beginPath(); g.ellipse(-0.25, -0.18, 0.4, 0.1, 0, 0, 7); g.fill();
  // ventanillas laterales
  g.fillStyle = "#0a0f18";
  for (const s of [1, -1]) { g.beginPath(); g.moveTo(0.6, 0.71 * s); g.lineTo(-0.85, 0.66 * s); g.lineTo(-0.85, 0.62 * s); g.lineTo(0.5, 0.65 * s); g.closePath(); g.fill(); }
  // luna trasera
  trapecio(g, -0.82, -1.3, 1.24, 1.1);
  gr = g.createLinearGradient(-0.8, 0, -1.3, 0); gr.addColorStop(0, "#0b111b"); gr.addColorStop(1, "#1a2433");
  g.fillStyle = gr; g.fill();
  // retrovisores
  g.fillStyle = "#0b0b0f";
  for (const s of [1, -1]) { g.beginPath(); g.ellipse(0.62, 0.99 * s, 0.1, 0.07, 0, 0, 7); g.fill(); }
  // faros afilados (estilo S15) y pilotos alargados
  for (const s of [1, -1]) {
    g.fillStyle = "#cfd8e6"; g.beginPath(); g.moveTo(2.2, 0.42 * s); g.lineTo(1.98, 0.82 * s); g.lineTo(1.86, 0.84 * s); g.lineTo(2.06, 0.44 * s); g.closePath(); g.fill();
    g.fillStyle = "#5a0b1c"; g.beginPath(); g.moveTo(-2.2, 0.32 * s); g.lineTo(-2.13, 0.84 * s); g.lineTo(-2.04, 0.84 * s); g.lineTo(-2.1, 0.32 * s); g.closePath(); g.fill();
  }
  // alerón GT: soportes, plano y placas laterales
  g.fillStyle = "#121217"; g.fillRect(-2.0, -0.5, 0.25, 0.07); g.fillRect(-2.0, 0.43, 0.25, 0.07);
  gr = g.createLinearGradient(-2.55, 0, -2.15, 0); gr.addColorStop(0, "#050507"); gr.addColorStop(0.6, "#2a2b33"); gr.addColorStop(1, "#0b0b0f");
  g.fillStyle = gr; g.beginPath(); g.roundRect(-2.6, -1.0, 0.45, 2.0, 0.06); g.fill();
  g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(-2.32, -0.98, 0.04, 1.96);
  g.fillStyle = "#050507"; g.fillRect(-2.66, -1.06, 0.58, 0.08); g.fillRect(-2.66, 0.98, 0.58, 0.08);
  // borde fino para que se recorte bien contra el asfalto
  contornoCoche(g); g.strokeStyle = "rgba(0,0,0,0.6)"; g.lineWidth = 0.03; g.stroke();
  return { cv, W, H };
})();
const spriteSombra = (() => {
  const cv = document.createElement("canvas"), m = 0.6;
  cv.width = (LARGO + 2 * m) * RS / 2; cv.height = (ANCHO + 2 * m) * RS / 2;
  const g = cv.getContext("2d"); g.filter = `blur(${0.18 * RS / 2}px)`;
  g.translate(cv.width / 2, cv.height / 2); g.scale(RS / 2, RS / 2);
  contornoCoche(g); g.fillStyle = "rgba(0,0,0,0.75)"; g.fill();
  return { cv, W: LARGO + 2 * m, H: ANCHO + 2 * m };
})();

let pose = { lado: 0, cabeceo: 0 };                  // suspensión, suavizada entre fotogramas
let ultimaPose = performance.now();
function actualizarPose(c) {      // se inclina hacia fuera al derrapar y se agacha al frenar o acelerar
  const ahora = performance.now(), dt = Math.min(0.1, (ahora - ultimaPose) / 1000); ultimaPose = ahora;
  const k = 1 - Math.exp(-dt * 7);
  pose.lado += (Math.max(-1, Math.min(1, (c.angulo || 0) / 35)) - pose.lado) * k;
  pose.cabeceo += ((c.freno ? 1 : c.gas ? -0.6 : 0.4) * Math.min(1, (c.vel || 0) / 40) - pose.cabeceo) * k;
}
function dibujarCoche(ctx, c, alfa = 1, color = null, brillo = true) {
  const [lx, ly] = W2L(c.x, c.y);
  if (color) {             // fantasma: silueta del mismo coche, de color y con brillo
    ctx.save(); ctx.globalAlpha = alfa; ctx.translate(lx, ly); ctx.rotate(-c.th); ctx.scale(S, S);
    ctx.shadowColor = color; ctx.shadowBlur = brillo ? 10 : 0; contornoCoche(ctx); ctx.fillStyle = color; ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = "rgba(10,12,18,0.5)"; ctx.beginPath(); ctx.roundRect(-0.85, -0.62, 1.6, 1.24, 0.15); ctx.fill();
    ctx.restore(); return;
  }
  actualizarPose(c);
  const sx = pose.cabeceo * 0.06, sy = -pose.lado * 0.07;              // cuánto se mueve la carrocería sobre las ruedas
  ctx.save(); ctx.globalAlpha = alfa;
  // sombra en el suelo (el sol viene de arriba a la izquierda) y luz de los faros sobre el asfalto
  ctx.save(); ctx.translate(lx + 0.35 * S, ly + 0.45 * S); ctx.rotate(-c.th);
  ctx.globalAlpha = alfa * 0.8; ctx.drawImage(spriteSombra.cv, -spriteSombra.W / 2 * S, -spriteSombra.H / 2 * S, spriteSombra.W * S, spriteSombra.H * S);
  ctx.restore();
  ctx.translate(lx, ly); ctx.rotate(-c.th); ctx.scale(S, S);
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (const s of [1, -1]) {
    const gr = ctx.createRadialGradient(2.2, 0.55 * s, 0, 2.2, 0.55 * s, 16);
    gr.addColorStop(0, "rgba(255,244,214,0.16)"); gr.addColorStop(1, "rgba(255,244,214,0)");
    ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(2.2, 0.55 * s); ctx.lineTo(17, (0.55 + 4.2) * s); ctx.lineTo(17, (0.55 - 3.4) * s); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // ruedas: neumático ancho y llanta cromada que asoma; las de delante giran con el volante
  for (const [x, y, del] of [[-1.4, -0.9, 0], [-1.4, 0.9, 0], [1.38, -0.88, 1], [1.38, 0.88, 1]]) {
    ctx.save(); ctx.translate(x, y); if (del) ctx.rotate((c.volante || 0) * 0.55);
    ctx.fillStyle = "#0c0c0f"; ctx.beginPath(); ctx.roundRect(-0.34, -0.15, 0.68, 0.3, 0.08); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 0.04;
    const des = (recorridoRuedas * 2.5) % 0.17;
    for (let r = -0.34 + des; r < 0.34; r += 0.17) { ctx.beginPath(); ctx.moveTo(r, -0.13); ctx.lineTo(r, 0.13); ctx.stroke(); }
    const gr = ctx.createLinearGradient(-0.3, 0, 0.3, 0); gr.addColorStop(0, "#6d717c"); gr.addColorStop(0.5, "#f1f3f7"); gr.addColorStop(1, "#6d717c");
    ctx.fillStyle = gr; ctx.fillRect(-0.28, y > 0 ? 0.1 : -0.13, 0.56, 0.03);        // labio de la llanta
    ctx.restore();
  }
  // carrocería, desplazada por la suspensión
  ctx.translate(sx, sy);
  ctx.drawImage(spriteCoche.cv, -spriteCoche.W / 2, -spriteCoche.H / 2, spriteCoche.W, spriteCoche.H);
  // el brillo del sol se mueve un poco con el balanceo: da sensación de volumen
  ctx.save(); contornoCoche(ctx); ctx.clip();
  const br = ctx.createLinearGradient(0, -1 + pose.lado * 0.3, 0, 1 + pose.lado * 0.3);
  br.addColorStop(0, "rgba(255,255,255,0)"); br.addColorStop(0.42, "rgba(255,255,255,0.07)"); br.addColorStop(0.5, "rgba(255,255,255,0)");
  ctx.fillStyle = br; ctx.fillRect(-2.4, -1.1, 4.8, 2.2); ctx.restore();
  // luces de freno
  const frena = c.freno || c.gas === 0;
  if (frena) {
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (const s of [1, -1]) {
      const gr = ctx.createRadialGradient(-2.2, 0.6 * s, 0, -2.2, 0.6 * s, 0.9);
      gr.addColorStop(0, "rgba(255,40,70,0.45)"); gr.addColorStop(1, "rgba(255,40,70,0)");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(-2.2, 0.6 * s, 0.9, 0, 7); ctx.fill();
      ctx.fillStyle = "#ff5a73"; ctx.beginPath(); ctx.moveTo(-2.2, 0.32 * s); ctx.lineTo(-2.13, 0.84 * s); ctx.lineTo(-2.04, 0.84 * s); ctx.lineTo(-2.1, 0.32 * s); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // petardeo del escape al soltar el gas a velocidad
  if (c.gas === 0 && (c.vel || 0) > 60 && Math.random() < 0.35) {
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const largo = 0.4 + Math.random() * 0.6, gr = ctx.createRadialGradient(-2.3, -0.55, 0, -2.3, -0.55, largo);
    gr.addColorStop(0, "rgba(255,255,220,0.95)"); gr.addColorStop(0.4, "rgba(255,150,40,0.8)"); gr.addColorStop(1, "rgba(255,60,0,0)");
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(-2.3 - largo * 0.6, -0.55, largo, largo * 0.45, 0, 0, 7); ctx.fill(); ctx.restore();
  }
  ctx.restore();
}

// Los ojos: líneas finas hasta donde empieza el césped
function dibujarOjos(ctx, c) {
  if (!c.rayos) return;
  const [x0, y0] = W2L(c.x, c.y), k = Math.max(1, 1.2 * pxP / (0.18 * S));
  ctx.lineWidth = 0.18 * S * k;
  c.rayos.forEach((d, i) => {
    const a = c.th + RAYOS[i] * Math.PI / 180;
    const [x, y] = W2L(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d);
    const col = mezcla(COL.coral, COL.menta, d / 40);
    ctx.globalAlpha = 0.45; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x, y); ctx.stroke();
    ctx.globalAlpha = 0.9; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 0.55 * S * k, 0, 7); ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function ruedasTraseras(c) {
  const fx = Math.cos(c.th), fy = Math.sin(c.th), rx = -fy, ry = fx;
  const bx = c.x - fx * 1.35, by = c.y - fy * 1.35;
  return [[bx + rx * 1.08, by + ry * 1.08], [bx - rx * 1.08, by - ry * 1.08]];
}

// ---------------------------------------------------------------- marcas de neumático guardadas
// Cada tramo de marca se apunta aquí (x0, y0, x1, y1) y se guarda en este navegador (localStorage), uno por
// mapa, para que sigan ahí al recargar la página. Como mucho MAX_TRAMOS (después se reutilizan los más viejos).
const MAX_TRAMOS = 40000;
const tramos = new Float32Array(MAX_TRAMOS * 4);
let nTramos = 0, posTramo = 0, tramosCambiados = false, ultimoGuardadoMarcas = 0;
const claveMarcas = () => pista ? "celeritas-marcas-" + pista.nombre : null;
function apuntarTramo(a, b) {
  tramos.set([a[0], a[1], b[0], b[1]], posTramo * 4);
  posTramo = (posTramo + 1) % MAX_TRAMOS; nTramos = Math.min(MAX_TRAMOS, nTramos + 1); tramosCambiados = true;
}
function guardarMarcas() {
  const clave = claveMarcas();
  if (!clave || !tramosCambiados) return;
  tramosCambiados = false;
  // en orden, del más viejo al más nuevo
  const orden = new Float32Array(nTramos * 4), ini = nTramos < MAX_TRAMOS ? 0 : posTramo;
  for (let k = 0; k < nTramos; k++) orden.set(tramos.subarray(((ini + k) % MAX_TRAMOS) * 4, ((ini + k) % MAX_TRAMOS) * 4 + 4), k * 4);
  const bytes = new Uint8Array(orden.buffer); let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  const texto64 = btoa(bin);
  try { localStorage.setItem(clave, texto64); }
  catch (e) {                    // sin sitio: se borran las marcas de los otros mapas y se prueba otra vez
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("celeritas-marcas-") && k !== clave).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(clave, texto64);
    } catch (e2) { /* no cabe: se quedan solo hasta recargar */ }
  }
}
function recuperarMarcas() {
  nTramos = 0; posTramo = 0; tramosCambiados = false; Tres.borrarMarcas();
  let texto64 = null;
  try { texto64 = localStorage.getItem(claveMarcas()); } catch (e) { return; }
  if (!texto64) return;
  const bin = atob(texto64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const t = new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 16) * 4);
  ctxMarcas.strokeStyle = "rgb(22,22,26)"; ctxMarcas.lineWidth = 0.4 * S; ctxMarcas.lineCap = "round";
  ctxMarcas.beginPath();
  for (let k = 0; k < t.length; k += 4) {
    const a = [t[k], t[k + 1]], b = [t[k + 2], t[k + 3]];
    ctxMarcas.moveTo(...W2L(...a)); ctxMarcas.lineTo(...W2L(...b));
    apuntarTramo(a, b); Tres.nuevaMarca(a, b);
  }
  ctxMarcas.stroke();
  tramosCambiados = false;
}
// Si el servidor ha empezado una partida nueva (de cero), las marcas guardadas son de la anterior: se borran
function comprobarPartida(partida) {
  if (!partida) return;
  let antes = null;
  try { antes = localStorage.getItem("celeritas-partida"); } catch (e) { return; }
  if (antes === partida) return;
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("celeritas-marcas-")).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem("celeritas-partida", partida);
  } catch (e) { /* nada */ }
  nTramos = 0; posTramo = 0; tramosCambiados = false; Tres.borrarMarcas();
  if (ctxMarcas) ctxMarcas.clearRect(0, 0, capaMarcas.width, capaMarcas.height);
}
window.addEventListener("pagehide", guardarMarcas);
document.addEventListener("visibilitychange", () => { if (document.hidden) guardarMarcas(); });

function marcasYHumo(c) {
  if (c.gas && Math.random() < 0.25) {        // escape
    const fx = Math.cos(c.th), fy = Math.sin(c.th);
    humo.push({ x: c.x - fx * 2.5 + fy * 0.5, y: c.y - fy * 2.5 - fx * 0.5, vx: -fx * 2, vy: -fy * 2, vida: 0, max: 0.5, r: 0.4 });
  }
  if (!c.desliza || !ctxMarcas) { ruedasPrev = null; return; }
  const ruedas = ruedasTraseras(c);
  if (ruedasPrev) {
    ctxMarcas.strokeStyle = "rgb(22,22,26)"; ctxMarcas.lineWidth = 0.4 * S; ctxMarcas.lineCap = "round";
    ruedas.forEach((r, k) => { ctxMarcas.beginPath(); ctxMarcas.moveTo(...W2L(...ruedasPrev[k])); ctxMarcas.lineTo(...W2L(...r)); ctxMarcas.stroke(); Tres.nuevaMarca(ruedasPrev[k], r); apuntarTramo(ruedasPrev[k], r); });
  }
  ruedasPrev = ruedas;
  const fuerza = Math.min(1, Math.abs(c.angulo) / 40);
  for (const r of ruedas) if (Math.random() < 0.7 * fuerza && humo.length < 250)
    humo.push({ x: r[0], y: r[1], vx: (Math.random() - 0.5) * 2.5, vy: (Math.random() - 0.5) * 2.5, vida: 0, max: 0.7 + Math.random() * 0.8, r: 0.8 });
}

const bolaHumo = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(0.6, "rgba(240,240,246,0.5)"); gr.addColorStop(1, "rgba(240,240,246,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
})();

// Lo que se ve al acabar cada intento, según el motivo que manda el servidor
const FINALES = { 1: "¡CONTRA LA VALLA!", 7: "¡CRASH!", 2: "¡TROMPO!", 3: "¡MARCHA ATRÁS!", 6: "¡PARADO!", 8: "¡SIN AVANZAR!", 4: "¡TIEMPO!" };
function finIntento(c, motivo) {
  if (motivo === 5) return explosion(c, true);                           // meta: confeti
  if (motivo === 1 || motivo === 7) return explosion(c, false, FINALES[motivo]);   // fuera o choque: chispas
  const t = tx(FINALES[motivo] || "¡FIN!");
  textos.push({ x: c.x, y: c.y, t, col: COL.ambar, vida: 0, max: 1.4 });
  if (motivo !== 4) marcarError(c.x, c.y);                              // un error más (el tiempo no cuenta)
}

function explosion(c, meta, rotulo = "¡CRASH!") {
  const cols = meta ? [COL.menta, COL.ambar, COL.lila, COL.coral] : [COL.ambar, COL.coral, "#ffffff"];
  for (let k = 0; k < (meta ? 80 : 40); k++) {
    const a = Math.random() * 6.283, v = 4 + Math.random() * (meta ? 16 : 11);
    chispas.push({ x: c.x, y: c.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 0, max: 0.6 + Math.random() * 0.7, col: cols[k % cols.length], cuadrado: meta });
  }
  textos.push({ x: c.x, y: c.y, t: tx(meta ? "¡META!" : rotulo), col: meta ? COL.menta : COL.coral, vida: 0, max: 1.2 });
  if (!meta) { sacudida = 0.3; marcarError(c.x, c.y); }
}

function marcarError(x, y) {          // una crucecita donde se estrelló (se dibujan solo las que se ven)
  errores.push(W2L(x, y));
  if (errores.length > 4000) errores.splice(0, errores.length - 4000);
}
function dibujarErrores(ctx, vx0, vy0, vx1, vy1) {
  const r = 1.1 * S;
  ctx.lineCap = "round"; ctx.strokeStyle = "rgba(255,107,107,0.75)"; ctx.lineWidth = 0.45 * S; ctx.beginPath();
  for (const [lx, ly] of errores) {
    if (lx < vx0 || lx > vx1 || ly < vy0 || ly > vy1) continue;
    ctx.moveTo(lx - r, ly - r); ctx.lineTo(lx + r, ly + r); ctx.moveTo(lx + r, ly - r); ctx.lineTo(lx - r, ly + r);
  }
  ctx.stroke();
}

function aplicarFrame(f) {
  if (repe) return;                    // viendo una repetición: el directo sigue, pero no se dibuja
  if (f.gen !== genActual) { genActual = f.gen; framesEp = 0; ruedasPrev = null; texto($("b-gen"), fmt(genActual)); }
  framesEp++;
  iaPrev = framesEp === 1 || !ia ? f.ia : ia;
  ia = f.ia;
  marcasYHumo(ia);
  if (f.fin) finIntento(ia, f.fin);
}

function avanzarCola(dt) {
  // A ritmo constante (30 fotogramas/s) con un colchón de ~6 fotogramas. Antes la velocidad de
  // reproducción subía y bajaba con lo que hubiera en la cola, y el coche daba tirones.
  const objetivo = 6;
  if (cola.length > 45) { while (cola.length > objetivo) aplicarFrame(cola.shift()); }   // muy atrasado: se pone al día de golpe
  acumulado += 30 * dt * (1 + Math.max(-0.08, Math.min(0.08, (cola.length - objetivo) / 60)));
  while (acumulado >= 1 && cola.length) { aplicarFrame(cola.shift()); acumulado -= 1; }
  if (!cola.length) acumulado = Math.min(acumulado, 1);
  fraccion = Math.min(1, acumulado);
}

function interpolar(prev, act) {
  if (!act || !prev) return act;
  const t = fraccion;
  return { ...act, x: lerp(prev.x, act.x, t), y: lerp(prev.y, act.y, t), th: lerpAng(prev.th, act.th, t),
    volante: lerp(prev.volante ?? 0, act.volante ?? 0, t),
    rayos: act.rayos && prev.rayos ? act.rayos.map((d, k) => lerp(prev.rayos[k], d, t)) : act.rayos };
}

// -------------------------------------------------------------- dibujar
function camara(w, h, c, dt) {
  const z = ESCALA / S;                                 // siempre la misma escala
  if (vista === "seguir" && c) {
    const [x, y] = W2L(c.x, c.y);
    if (!cam.iniciada) { cam.x = x; cam.y = y; cam.iniciada = true; }
    const k = 1 - Math.exp(-dt * 6);
    cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k;
  } else if (!cam.iniciada) {                           // cámara libre: empieza en la salida
    const [x, y] = c ? W2L(c.x, c.y) : [capaPista.width / 2, capaPista.height / 2];
    cam.x = x; cam.y = y; cam.iniciada = true;
  }
  return { z, ox: w / 2 - cam.x * z, oy: h / 2 - cam.y * z };
}

async function nuevosChoques() {
  if (!estado || !capaPista) return;
  if (estado.seq_choques < seqChoques) seqChoques = 0;
  if (estado.seq_choques <= seqChoques) return;
  const nuevos = await pedir(`/api/choques?desde=${seqChoques}`);
  for (const [s, x, y] of nuevos) { if (seqChoques === 0 || s > seqChoques) marcarError(x, y); seqChoques = Math.max(seqChoques, s); }
}

function fantasmaEn(g, pos) {
  const i = Math.floor(pos), a = g.frames[i], b = g.frames[i + 1] || a;
  if (!a) return null;
  const t = pos - i;
  return { x: lerp(a[0], b[0], t), y: lerp(a[1], b[1], t), th: lerpAng(a[2], b[2], t) };
}

function dibujar() {
  try { dibujarFrame(); } catch (e) { console.error(e); }   // pase lo que pase, la animación sigue
  requestAnimationFrame(dibujar);
}

function dibujarFrame() {
  const ahora = performance.now();
  const dt = Math.min(0.1, (ahora - ultimoTiempo) / 1000);
  ultimoTiempo = ahora;
  avanzarCola(dt);
  const { ctx, w, h } = lienzo($("pista"));
  if (!capaPista) return;
  if (es3d() && dibujar3d(ctx, w, h, dt, ahora)) return;
  $("pista3d").hidden = true;
  ctx.fillStyle = suelo; ctx.fillRect(0, 0, w, h);
  // las marcas de neumático ya no se borran; se guardan en el navegador cada 20 s (si hay nuevas)
  if (ahora - ultimoGuardadoMarcas > 20000) { ultimoGuardadoMarcas = ahora; guardarMarcas(); }
  const v = repe ? cocheRepeticion(dt) : interpolar(iaPrev, ia);
  if (v && iaPrev && ia) recorridoRuedas += Math.hypot(ia.x - iaPrev.x, ia.y - iaPrev.y) * dt * 30;
  const cm = camara(w, h, v, dt);
  pxP = 1 / cm.z;                                       // el coche va a escala real; textos y chispas, a tamaño de pantalla
  ctx.save();
  if (sacudida > 0) { sacudida = Math.max(0, sacudida - dt); const s = sacudida * 12; ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s); }
  ctx.translate(cm.ox, cm.oy); ctx.scale(cm.z, cm.z);
  ctx.drawImage(capaPista, 0, 0);
  // las marcas se pintan opacas en su capa y la capa entera se pone suave: así, pasar 100 veces
  // por el mismo sitio no lo deja más oscuro (gris flojo, como pidió el autor)
  ctx.globalAlpha = 0.28; ctx.drawImage(capaMarcas, 0, 0); ctx.globalAlpha = 1;
  if (!repe) dibujarErrores(ctx, -cm.ox / cm.z - 20, -cm.oy / cm.z - 20, (w - cm.ox) / cm.z + 20, (h - cm.oy) / cm.z + 20);
  vistaActual = { x0: -cm.ox / cm.z, y0: -cm.oy / cm.z, x1: (w - cm.ox) / cm.z, y1: (h - cm.oy) / cm.z };
  // fantasmas: los 100 mejores intentos del mapa, a la vez que el actual
  const pos = (framesEp + fraccion) / 2;
  const nf = fantasmas.length;
  if (!repe) for (let k = nf - 1; k >= 0; k--) {   // el n.º 1, encima de todos y el más visible
    const f = fantasmaEn(fantasmas[k], pos);
    if (f) dibujarCoche(ctx, f, 0.3 + 0.4 * (nf - k) / nf, colorFantasma(k), k < 10);   // con brillo solo los 10 primeros (el brillo es caro)
  }
  if (v && !repe) dibujarOjos(ctx, v);
  humo = humo.filter((p) => (p.vida += dt) < p.max);
  for (const p of humo) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    const t = p.vida / p.max, r = (p.r + t * 3) * S;
    const [x, y] = W2L(p.x, p.y);
    ctx.globalAlpha = 0.55 * (1 - t); ctx.drawImage(bolaHumo, x - r, y - r, 2 * r, 2 * r);
  }
  ctx.globalAlpha = 1;
  if (v) dibujarCoche(ctx, v);
  chispas = chispas.filter((p) => (p.vida += dt) < p.max);
  for (const p of chispas) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 2.5 * dt; p.vy *= 1 - 2.5 * dt;
    const [x, y] = W2L(p.x, p.y), r = Math.max((p.cuadrado ? 0.6 : 0.4) * S, (p.cuadrado ? 3 : 2.2) * pxP);
    ctx.globalAlpha = 1 - p.vida / p.max; ctx.fillStyle = p.col;
    if (p.cuadrado) ctx.fillRect(x - r, y - r, 2 * r, 2 * r); else { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  }
  textos = textos.filter((q) => (q.vida += dt) < q.max);
  for (const q of textos) {
    const [x, y] = W2L(q.x, q.y), t = q.vida / q.max;
    const f = Math.max(2.6 * S, 20 * pxP), sube = (1.2 + t * 1.5) * f;
    ctx.globalAlpha = 1 - t * t; ctx.font = `900 ${f}px Nunito, "Segoe UI", system-ui`; ctx.textAlign = "center";
    ctx.lineWidth = f * 0.22; ctx.strokeStyle = "#0d0e12"; ctx.strokeText(q.t, x, y - sube);
    ctx.fillStyle = q.col; ctx.fillText(q.t, x, y - sube);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (v) marcador(v);
  if (ahora - ultimoMini > 100) { ultimoMini = ahora; minimapa(v); }
  relojActivo();
}

// --- vista 3D: el mundo lo pinta Tres (WebGL); aquí encima solo los textos flotantes
const es3d = () => vista === "detras" || vista === "arriba";
function dibujar3d(ctx, w, h, dt, ahora) {
  const v = repe ? cocheRepeticion(dt) : interpolar(iaPrev, ia);
  if (v && iaPrev && ia) recorridoRuedas += Math.hypot(ia.x - iaPrev.x, ia.y - iaPrev.y) * dt * 30;
  if (v) actualizarPose(v);
  if (sacudida > 0) sacudida = Math.max(0, sacudida - dt);
  $("pista3d").hidden = false;
  if (!Tres.dibujar(v, dt, vista)) { $("pista3d").hidden = true; ponerVista("seguir"); return false; }
  ctx.clearRect(0, 0, w, h);
  textos = textos.filter((q) => (q.vida += dt) < q.max);
  for (const q of textos) {
    const p = Tres.aPantalla(q.x, q.y, 2.5, w, h); if (!p) continue;
    const t = q.vida / q.max, f = 34, sube = (1 + t * 1.5) * f;
    ctx.globalAlpha = 1 - t * t; ctx.font = `900 ${f}px Nunito, "Segoe UI", system-ui`; ctx.textAlign = "center";
    ctx.lineWidth = f * 0.22; ctx.strokeStyle = "#0d0e12"; ctx.strokeText(q.t, p[0], p[1] - sube);
    ctx.fillStyle = q.col; ctx.fillText(q.t, p[0], p[1] - sube);
  }
  ctx.globalAlpha = 1;
  vistaActual = null;
  if (v) marcador(v);
  if (ahora - ultimoMini > 100) { ultimoMini = ahora; minimapa(v); }
  relojActivo();
  return true;
}

function marcador(c) {
  texto($("m-pts"), fmt(c.puntos));
  texto($("m-vel"), `${fmt(c.vel)} km/h`);
  texto($("m-rec"), `${fmt(Math.max(0, c.recorrido) * 100)}%`);
  const suelo = tx({ hielo: "pisando hielo", barro: "pisando barro", charco: "en un charco" }[c.suelo] || "");
  texto($("m-derrape"), [c.fuera ? tx("fuera de pista: sin puntos") : "", c.derrape_seg > 0.3 ? `${ei("derrape", "drift")} ${fmt(c.derrape_seg, 1)} s · ×${fmt(c.combo, 1)}` : "", suelo].filter(Boolean).join(" · "));
  $("m-derrape").classList.toggle("aviso", !!c.fuera);
}

let vistaActual = null, miniZ = null;
function minimapa(c) {                // el circuito entero, siempre a la vista, con el trozo que enseña la cámara
  const { ctx, w, h } = lienzo($("minimapa"));
  if (!capaPista || w < 20 || h < 20) return;
  ctx.clearRect(0, 0, w, h);
  const z = Math.min((w - 16) / capaPista.width, (h - 16) / capaPista.height);
  const ox = (w - capaPista.width * z) / 2, oy = (h - capaPista.height * z) / 2;
  miniZ = { z, ox, oy };
  ctx.save(); ctx.translate(ox, oy); ctx.scale(z, z);
  ctx.drawImage(capaPista, 0, 0);
  if (vistaActual) {
    const v = vistaActual; ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 1.2 / z;
    ctx.strokeRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
  }
  if (c) { const [x, y] = W2L(c.x, c.y); ctx.fillStyle = COCHE; ctx.beginPath(); ctx.arc(x, y, 4.5 / z, 0, 7); ctx.fill(); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = "#fff"; ctx.stroke(); }
  ctx.restore();
}

// reloj de "tiempo activo": el servidor da los segundos y aquí se cuentan entre medias
let segundosBase = 0, segundosCuando = 0;
function relojActivo() {
  if (!estado) return;
  const t = Math.floor(segundosBase + Math.min(3, (performance.now() - segundosCuando) / 1000));   // si se corta la conexión, se para
  const d = Math.floor(t / 86400), hh = Math.floor(t / 3600) % 24, mm = Math.floor(t / 60) % 60, ss = t % 60;
  const dos = (n) => String(n).padStart(2, "0");
  texto($("t-activo"), `${d}d ${dos(hh)}h ${dos(mm)}m ${dos(ss)}s`);
}

// ------------------------------------------------------------- repeticiones
// La mejor vuelta de un mapa, fotograma a fotograma: [x, y, th, desliza, puntos, km/h]
let repe = null;
async function verRepeticion(i) {
  const r = await pedir(`/api/repeticion?mapa=${i}`);
  repe = { ...r, t: 0 };
  await cargarPista(i);
  const p = pista;
  texto($("repe-titulo"), ei(`Récord en ${p.nombre}: ${fmt(r.puntos)} puntos · ${fmt(r.frames.length / 30, 1)} s · generación ${fmt(r.gen)}`,
    `Record on ${nombreMapa(p.nombre)}: ${fmt(r.puntos)} points · ${fmt(r.frames.length / 30, 1)} s · generation ${fmt(r.gen)}`));
  $("repeticion").hidden = false; $("marcador").classList.add("en-repe");
}
async function salirRepeticion() {
  repe = null; $("repeticion").hidden = true; $("marcador").classList.remove("en-repe");
  await cargarPista();
}
function cocheRepeticion(dt) {
  const n = repe.frames.length;
  repe.t = (repe.t + dt * 30) % (n + 45);             // al acabar, una pausa y vuelve a empezar
  const i = Math.min(n - 1, Math.floor(repe.t)), a = repe.frames[i], b = repe.frames[Math.min(n - 1, i + 1)], t = repe.t - i;
  const c = { x: lerp(a[0], b[0], t), y: lerp(a[1], b[1], t), th: lerpAng(a[2], b[2], t), desliza: !!a[3], puntos: a[4], vel: a[5],
    gas: 1, angulo: a[3] ? 25 : 0, recorrido: i / n, derrape_seg: 0 };
  if (i !== repe.ultimo) { repe.ultimo = i; marcasYHumo(c); }
  return c;
}

// ------------------------------------------------------------- paneles
function pintarBarra() {
  const e = estado, s = e.sistema || {};
  // la generación del intento que se está viendo (la misma que saldrá en el récord y en el Top 100 si lo bate);
  // e.gen son los intentos ya terminados, uno menos
  texto($("b-gen"), fmt(genActual > 0 ? genActual : e.gen + 1));
  texto($("b-metas"), fmt(e.metas));
  texto($("b-record"), marca(e));
  texto($("b-sin"), `${fmt(e.sin_mejorar)}/${fmt(e.objetivo)}`);
  $("b-sin-barra").style.width = `${Math.min(100, e.sin_mejorar / e.objetivo * 100)}%`;
  texto($("b-mapa-n"), `${e.mapa + 1}/${e.n_mapas}`);
  texto($("b-mapa"), `${nombreMapa(e.nombre_mapa)} · ${metros(e.longitud)}`);
  texto($("b-temp"), `${s.temp ?? "--"}°C`); texto($("b-cpu"), `${s.cpu ?? "--"}%`);
  $("b-temp").style.color = s.temp > 80 ? COL.coral : s.temp > 70 ? COL.ambar : "";
  $("pensando").hidden = !e.pensando;
  texto($("s-mapas"), `${e.mapa + 1}/${e.n_mapas}`);
}

const metros = (m) => m >= 1000 ? `${fmt(m / 1000, 2)} km` : `${fmt(m)} m`;
// La marca: antes de cruzar la meta, lo más lejos que ha llegado (en metros); después, los puntos de su mejor vuelta
const segundos = (t) => t == null ? "" : `${fmt(t, 1)} s · `;
function marca(e) {
  if (e.gen_mejor) return `${fmt(e.mejor)} pts · ${segundos(e.tiempo_mejor)}gen ${fmt(e.gen_mejor)}`;
  return e.lejos ? `${fmt(e.lejos)} m ${ei("de", "of")} ${fmt(e.longitud)} m · gen ${fmt(e.gen_lejos)}` : "—";
}

// El récord, por partes: cuánto vino de derrapar, de ir rápido, de cruzar la meta y de acabar pronto
const PARTES = [["Derrape", "derrape"], ["Velocidad", "velocidad"], ["Meta", "meta"], ["Rapidez", "rapidez"]];
let desglosePintado = "";
function pintarDesglose(e) {
  const d = e.desglose, caja = $("desglose");
  caja.hidden = !(e.gen_mejor && d);
  if (caja.hidden || desglosePintado === d.join()) return;
  desglosePintado = d.join();
  const total = Math.max(1, d.reduce((a, b) => a + b, 0)), filas = $("desglose-filas");
  filas.replaceChildren(...PARTES.map(([nombre, clase], i) => {
    const fila = document.createElement("div"); fila.className = "parte";
    const n = document.createElement("i"); n.textContent = tx(nombre);
    const barra = document.createElement("span"); barra.className = "barra";
    const lleno = document.createElement("span"); lleno.className = clase; lleno.style.width = `${d[i] / total * 100}%`;
    barra.append(lleno);
    const v = document.createElement("b"); v.textContent = `${fmt(d[i])} · ${fmt(d[i] / total * 100)}%`;
    fila.append(n, barra, v); return fila;
  }));
}

// Top 100: los 100 mejores intentos del mapa (los mismos que corren como fantasmas)
let topPintado = "";
function pintarTop() {
  const top = (estado && estado.top) || [], clave = JSON.stringify(top) + (estado && estado.longitud);
  if (clave === topPintado) return;
  topPintado = clave;
  const celda = (txt, clase) => { const td = document.createElement("td"); td.textContent = txt; if (clase) td.className = clase; return td; };
  const filas = top.map((t, k) => {
    const tr = document.createElement("tr");
    const n = celda(""); const bola = document.createElement("span"); bola.className = "bola";
    bola.style.background = colorFantasma(k);                                     // todos los del ranking son fantasmas
    n.append(bola, document.createTextNode(String(k + 1)));
    tr.append(n, celda(fmt(t.gen)), celda(fmt(t.puntos), "num"), celda(`${fmt(t.tiempo, 1)} s`, "num"),
      celda(t.meta ? tx("meta ✓") : `${fmt(t.metros)} m · ${fmt(t.metros / Math.max(1, estado.longitud) * 100)}%`, t.meta ? "ok" : ""),
      celda(`${fmt(t.vel)} km/h`, "num"), celda(`${fmt(t.derrape)}%`, "num"));
    return tr;
  });
  if (!filas.length) { const tr = document.createElement("tr"); const td = celda(tx("Todavía no hay intentos en este mapa.")); td.colSpan = 7; tr.append(td); filas.push(tr); }
  $("tabla-top").tBodies[0].replaceChildren(...filas);
}

function pintarEvolucion() {
  const e = estado;
  texto($("e-errores"), fmt(e.errores));
  texto($("e-mejor"), e.gen_mejor ? `${fmt(e.mejor)} pts` : `${fmt(e.lejos)} m`);
  pintarDesglose(e);
  texto($("e-mejor-gen"), e.gen_mejor ? `${segundos(e.tiempo_mejor)}gen ${fmt(e.gen_mejor)}` : e.gen_lejos ? `${ei("de", "of")} ${fmt(e.longitud)} m · gen ${fmt(e.gen_lejos)}` : "");
  texto($("e-largo"), metros(e.longitud));
  // anillo: vueltas seguidas sin batir el récord, sobre 1000
  const { ctx, w, h } = lienzo($("anillo"));
  const r = Math.min(w, h) / 2 - 8, cx = w / 2, cy = h / 2, p = Math.min(1, e.sin_mejorar / e.objetivo);
  if (r <= 0) return;
  ctx.clearRect(0, 0, w, h); ctx.lineCap = "round"; ctx.lineWidth = 10;
  ctx.strokeStyle = COL.linea; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
  if (p > 0) { ctx.strokeStyle = COL.menta; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI); ctx.stroke(); }
  ctx.fillStyle = COL.texto; ctx.textAlign = "center"; ctx.font = "800 24px ui-monospace, Consolas, monospace"; ctx.fillText(fmt(e.sin_mejorar), cx, cy - 2);
  ctx.fillStyle = COL.tenue; ctx.font = "700 11px Nunito, system-ui"; ctx.fillText(`${ei("de", "of")} ${fmt(e.objetivo)}`, cx, cy + 15); ctx.fillText(tx("sin mejorar"), cx, cy + 28);
  // logros
  const H = $("hitos"), clave = JSON.stringify(e.hitos) + idioma;
  if (H.dataset.clave !== clave) {
    H.dataset.clave = clave; H.innerHTML = "";
    for (const x of e.hitos.slice(0, 4)) {
      const li = document.createElement("li"), g = document.createElement("span");
      g.className = "gen"; g.textContent = `gen ${fmt(x.gen)}`; li.append(g, traducirHito(x.texto)); H.append(li);
    }
  }
}

// cada intento es un punto: altura = hasta dónde llegó; verde si cruzó la meta
function graficaIntentos() {
  const { ctx, w, h } = lienzo($("g-intentos"));
  ctx.clearRect(0, 0, w, h);
  const n = historial.length;
  ctx.font = "600 10.5px ui-monospace, Consolas, monospace"; ctx.fillStyle = COL.tenue;
  if (n < 2) { ctx.textAlign = "center"; ctx.fillText(tx("Aún no hay intentos"), w / 2, h / 2); return; }
  const L = 28, R = 4, T = 6, B = 14;
  const X = (i) => L + i / (n - 1) * (w - L - R), Y = (v) => T + (1 - v / 100) * (h - T - B);
  ctx.strokeStyle = COL.linea; ctx.lineWidth = 1;
  for (const v of [0, 50, 100]) { ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(w - R, Y(v)); ctx.stroke(); ctx.textAlign = "right"; ctx.fillText(`${v}%`, L - 4, Y(v) + 3.5); }
  ctx.textAlign = "left"; ctx.fillText(`gen ${historial[0].gen}`, L, h - 2); ctx.textAlign = "right"; ctx.fillText(`gen ${historial[n - 1].gen}`, w - R, h - 2);
  historial.forEach((x, i) => { ctx.fillStyle = x.meta ? COL.menta : "rgba(255,107,107,0.55)"; ctx.beginPath(); ctx.arc(X(i), Y(x.rec), x.meta ? 2.6 : 2, 0, 7); ctx.fill(); });
  // media móvil: la tendencia
  ctx.strokeStyle = COL.lila; ctx.lineWidth = 2.2; ctx.lineJoin = "round"; ctx.beginPath();
  const ventana = Math.max(5, Math.round(n / 15));
  let suma = 0;
  historial.forEach((x, i) => { suma += x.rec; if (i >= ventana) suma -= historial[i - ventana].rec; const m = suma / Math.min(i + 1, ventana); i ? ctx.lineTo(X(i), Y(m)) : ctx.moveTo(X(i), Y(m)); });
  ctx.stroke();
}

function pintarMapas() {
  if (!mapas || !estado) return;
  const ol = $("lista-mapas"); ol.innerHTML = "";
  mapas.forEach((m, i) => {
    const li = document.createElement("li");
    li.className = i === estado.mapa ? "actual" : m.gen_superado !== null ? "superado" : i > estado.mapa ? "bloqueado" : "";
    if (m.gen_superado !== null) li.classList.add("superado");
    const cv = document.createElement("canvas"); li.append(cv);
    const info = document.createElement("div"); info.className = "info";
    const sin = i === estado.mapa ? estado.sin_mejorar : m.sin_mejorar;
    const avance = m.gen_superado !== null ? 100 : Math.min(100, sin / estado.objetivo * 100);
    const estadoTxt = m.gen_superado !== null ? `${ei("superado", "cleared")} (gen ${fmt(m.gen_superado)})` : i === estado.mapa ? `${fmt(sin)}/${fmt(estado.objetivo)}` : i > estado.mapa ? `${m.retos} ${ei("retos", "challenges")}` : "";
    info.innerHTML = `<div class="nombre"><span></span><small></small></div><div class="barrita"><span style="width:${avance}%"></span></div><div class="marca"></div>`;
    info.querySelector(".nombre span").textContent = `${i + 1}. ${nombreMapa(m.nombre)}`;
    info.querySelector(".nombre small").textContent = estadoTxt;
    info.querySelector(".marca").textContent = m.gen_mejor !== null ? `${ei("récord", "record")} ${fmt(m.mejor)} pts · ${segundos(m.tiempo_mejor)}gen ${fmt(m.gen_mejor)} · ${fmt(m.metas)} ${ei("metas", "finishes")}` : i > estado.mapa ? `${ei("bloqueado", "locked")} · ${metros(m.longitud)}` : `${ei("más lejos", "furthest")}: ${fmt(m.lejos || 0)} m ${ei("de", "of")} ${fmt(m.longitud)} m` + (m.gen_lejos ? ` · gen ${fmt(m.gen_lejos)}` : "");
    if (m.repeticion) {
      const b = document.createElement("button"); b.className = "ver"; b.textContent = tx("▶ Ver récord");
      b.onclick = () => verRepeticion(i); info.append(b);
    }
    li.append(info); ol.append(li);
    // miniatura con la forma del circuito
    requestAnimationFrame(() => {
      const { ctx, w, h } = lienzo(cv);
      const xs = m.forma.map((p) => p[0]), ys = m.forma.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const z = Math.min((w - 8) / (x1 - x0), (h - 8) / (y1 - y0));
      ctx.fillStyle = SUELOS[i]; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 10); ctx.fill();
      ctx.strokeStyle = i === estado.mapa ? COL.coral : "#c9ccd6"; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.beginPath();
      m.forma.forEach((p, k) => { const x = (w - (x1 - x0) * z) / 2 + (p[0] - x0) * z, y = (h + (y1 - y0) * z) / 2 - (p[1] - y0) * z; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath(); ctx.stroke();
    });
  });
}

// ------------------------------------------------------------- la red
const CORTOS_IN = { "Velocidad": "Velocidad", "Deslizamiento lateral": "Deslizar", "Giro del coche": "Giro", "Ángulo de derrape": "Ángulo",
  "Volante": "Volante", "Tiempo derrapando": "Derrape" };
const CORTOS_ACC = ["Dcha+gas", "Gas", "Izq+gas", "Dcha", "Soltar", "Izq", "Dcha+freno", "Freno", "Izq+freno"];
function prepararAristas() {
  const top = (M, k) => {
    const l = [];
    M.forEach((f, i) => f.forEach((v, j) => l.push([i, j, v])));
    l.sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]));
    return l.slice(0, k);
  };
  aristas = { W1: top(red.W1, 500), W2: top(red.W2, 700), Wp: top(red.Wp, 576) };
}

function dibujarRed() {                // ocupa todo el ancho del desplegable: 4 columnas de neuronas
  if (!$("d-red").open || !red || !aristas) return;
  const { ctx, w, h } = lienzo($("red"));
  if (w < 100) return;
  ctx.clearRect(0, 0, w, h);
  const T = 34, B = 12;
  const xs = [w * 0.2, w * 0.43, w * 0.63, w * 0.8];
  const ys = (n) => Array.from({ length: n }, (_, i) => T + i * ((h - T - B) / (n - 1)));
  const yIn = ys(red.entradas.length), yH = ys(64), yOut = ys(red.acciones.length);
  // títulos de cada columna
  ctx.font = "800 12px Nunito, system-ui"; ctx.textAlign = "center"; ctx.fillStyle = COL.suave;
  [["Lo que siente (15)", xs[0]], ["Capa 1 (64)", xs[1]], ["Capa 2 (64)", xs[2]], ["Qué hace (9)", xs[3]]].forEach(([t, x]) => ctx.fillText(tx(t), x, 14));
  // Conexiones: todas las importantes, tenues; y encima, la señal que pasa AHORA por cada una
  // (peso × lo activa que está la neurona de origen). Verde empuja hacia arriba, rojo hacia abajo.
  const r0 = estado?.red;
  const origen = { W1: r0 ? r0.entradas : null, W2: r0 ? r0.h1 : null, Wp: r0 ? r0.h2 : null };
  for (const [k, ya, yb, xa, xb] of [["W1", yIn, yH, xs[0], xs[1]], ["W2", yH, yH, xs[1], xs[2]], ["Wp", yH, yOut, xs[2], xs[3]]]) {
    const señal = aristas[k].map(([i, j, v]) => (origen[k] ? v * Math.max(-1, Math.min(1, origen[k][i])) : 0));
    const maxS = Math.max(1e-6, ...señal.map(Math.abs));
    ctx.lineWidth = 0.6; ctx.strokeStyle = "#8a90a8"; ctx.globalAlpha = 0.07; ctx.beginPath();
    for (const [i, j] of aristas[k]) { ctx.moveTo(xa, ya[i]); ctx.bezierCurveTo((xa + xb) / 2, ya[i], (xa + xb) / 2, yb[j], xb, yb[j]); }
    ctx.stroke();
    aristas[k].forEach(([i, j], n) => {
      const t = Math.abs(señal[n]) / maxS;
      if (t < 0.12) return;
      ctx.strokeStyle = señal[n] > 0 ? COL.menta : COL.coral; ctx.globalAlpha = 0.1 + t * 0.7; ctx.lineWidth = 0.5 + t * 2.4;
      ctx.beginPath(); ctx.moveTo(xa, ya[i]); ctx.bezierCurveTo((xa + xb) / 2, ya[i], (xa + xb) / 2, yb[j], xb, yb[j]); ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
  const r = estado?.red;
  const act = (v) => (v >= 0 ? mezcla("#3a3f52", COL.menta, v) : mezcla("#3a3f52", COL.coral, -v));
  ctx.font = "700 12px Nunito, system-ui"; ctx.textAlign = "right";
  red.entradas.forEach((n, i) => {
    ctx.fillStyle = COL.suave; ctx.fillText(tx(CORTOS_IN[n] || n), xs[0] - 12, yIn[i] + 4);
    ctx.beginPath(); ctx.arc(xs[0], yIn[i], 6.5, 0, 7); ctx.fillStyle = act(Math.max(-1, Math.min(1, r ? r.entradas[i] : 0))); ctx.fill();
  });
  [[xs[1], "h1"], [xs[2], "h2"]].forEach(([x, k]) => yH.forEach((y, i) => { ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fillStyle = r ? act(r[k][i]) : "#3a3f52"; ctx.fill(); }));
  ctx.textAlign = "left";
  red.acciones.forEach((n, i) => {
    const p = r ? r.probs[i] : 0, elegida = r && r.accion === i;
    ctx.beginPath(); ctx.arc(xs[3], yOut[i], 8, 0, 7); ctx.fillStyle = mezcla("#3a3f52", COL.lila, p * 1.5); ctx.fill();
    if (elegida) { ctx.lineWidth = 2.5; ctx.strokeStyle = COL.lila; ctx.stroke(); }
    ctx.fillStyle = elegida ? COL.texto : COL.suave; ctx.font = (elegida ? "800 " : "600 ") + "13px Nunito, system-ui";
    ctx.fillText(`${tx(CORTOS_ACC[i])}  ${fmt(p * 100)}%`, xs[3] + 14, yOut[i] + 4.5);
  });
}

// ------------------------------------------------------------------ bucles
let arranque = null;
async function bucleFrames() {
  try {
    const d = await pedir(`/api/frames?desde=${ultimoSeq}`);
    // Si el servidor se ha reiniciado (actualización, corte de luz…), su contador vuelve a empezar y esta
    // página se quedaría esperando fotogramas que no llegan: se recarga sola.
    if (arranque && d.arranque && d.arranque !== arranque) { location.reload(); return; }
    arranque = d.arranque || arranque;
    if (d.frames.length) {
      if (d.frames[0].s > ultimoSeq + 200 || ultimoSeq === 0) cola = [];
      cola.push(...d.frames); ultimoSeq = d.frames[d.frames.length - 1].s;
      if (cola.length > 120) cola = cola.slice(-30);
    }
  } catch (e) { /* reintenta */ }
  setTimeout(bucleFrames, 80);
}
async function bucleEstado() {
  try {
    estado = await pedir("/api/estado");
    comprobarPartida(estado.partida);
    segundosBase = estado.segundos || 0; segundosCuando = performance.now();
    pintarBarra();
    if ($("d-evolucion").open) pintarEvolucion();
    if ($("d-top").open) pintarTop();
    texto($("s-top"), estado.top && estado.top.length ? `${fmt(estado.top[0].puntos)} pts` : "");
    dibujarRed();
    if (estado.version_pista !== versionPista) {
      versionPista = estado.version_pista; if (!repe) await cargarPista();
      if ($("d-mapas").open) { mapas = await pedir("/api/mapas"); pintarMapas(); }
    }
    if (estado.version_fantasmas !== versionFantasmas) { versionFantasmas = estado.version_fantasmas; fantasmas = await pedir("/api/fantasmas"); }
    await nuevosChoques();
  } catch (e) { texto($("b-mapa"), tx("sin conexión…")); }
  setTimeout(bucleEstado, 400);
}
async function bucleLento() {
  try {
    if ($("d-evolucion").open) { historial = await pedir("/api/historial"); graficaIntentos(); }
    if ($("d-red").open) { red = await pedir("/api/red"); prepararAristas(); }
    if ($("d-mapas").open) { mapas = await pedir("/api/mapas"); pintarMapas(); }
  } catch (e) { /* nada */ }
  setTimeout(bucleLento, 4000);
}

// --------------------------------------------------------------- controles
$("btn-salir-repe").onclick = salirRepeticion;
const NOMBRES_VISTA = { detras: "Cámara: detrás del coche (3D)", arriba: "Cámara: desde arriba (3D)",
  seguir: "Cámara: plano 2D", libre: "Cámara: plano 2D libre (arrastra)" };
function ponerVista(v) {
  vista = v;                                  // en "libre" la cámara se queda donde estaba
  if (es3d()) Tres.reiniciarCamara(); else cam.iniciada = vista === "libre" && cam.iniciada;
  $("btn-camara").textContent = tx(NOMBRES_VISTA[vista]);
  $("btn-calidad").hidden = !es3d();
}
function pintarCalidad() { const q = Tres.calidad(); $("btn-calidad").textContent = ei(`Calidad 3D: ${q}`, `3D quality: ${q === "alta" ? "high" : "low"}`); }
// Idioma: cambia todos los textos en el momento (sin recargar)
$("btn-idioma").onclick = () => {
  idioma = idioma === "en" ? "es" : "en";
  try { localStorage.setItem("celeritas-idioma", idioma); } catch (e) { /* sin almacenamiento */ }
  traducirPagina();
  $("btn-camara").textContent = tx(NOMBRES_VISTA[vista]); pintarCalidad();
  topPintado = ""; desglosePintado = "";
  if (estado) {
    pintarBarra();
    if ($("d-evolucion").open) { pintarEvolucion(); graficaIntentos(); }
    if ($("d-top").open) pintarTop();
    if ($("d-mapas").open) pintarMapas();
  }
};
traducirPagina(); $("btn-camara").textContent = tx(NOMBRES_VISTA[vista]);
$("btn-calidad").onclick = () => { Tres.ponerCalidad(Tres.calidad() === "alta" ? "baja" : "alta"); pintarCalidad(); };
pintarCalidad();
$("btn-camara").onclick = () => ponerVista({ seguir: "detras", detras: "arriba", arriba: "seguir", libre: "seguir" }[vista]);
// arrastrar el circuito con el ratón o el dedo mueve la cámara (y la deja en libre)
let arrastre = null;
$("pista").addEventListener("pointerdown", (ev) => { arrastre = { x: ev.clientX, y: ev.clientY }; $("pista").setPointerCapture(ev.pointerId); });
$("pista").addEventListener("pointermove", (ev) => {
  if (!arrastre) return;
  if (vista !== "libre") { if (es3d()) return; ponerVista("libre"); }
  const z = ESCALA / S;
  cam.x -= (ev.clientX - arrastre.x) / z; cam.y -= (ev.clientY - arrastre.y) / z;
  arrastre = { x: ev.clientX, y: ev.clientY };
});
$("pista").addEventListener("pointerup", () => { arrastre = null; });
// pinchar en el minimapa lleva la cámara a ese sitio
$("minimapa").addEventListener("pointerdown", (ev) => {
  if (!miniZ) return;
  const r = $("minimapa").getBoundingClientRect();
  cam.x = (ev.clientX - r.left - miniZ.ox) / miniZ.z; cam.y = (ev.clientY - r.top - miniZ.oy) / miniZ.z; cam.iniciada = true;
  ponerVista("libre");
});
function redibujarPaneles() {
  if ($("d-evolucion").open && estado) { pintarEvolucion(); graficaIntentos(); }
  if ($("d-mapas").open) pintarMapas();
  dibujarRed();
}
for (const id of ["d-evolucion", "d-top", "d-mapas", "d-red"])
  $(id).addEventListener("toggle", () => { requestAnimationFrame(() => requestAnimationFrame(redibujarPaneles)); setTimeout(redibujarPaneles, 250); });
new ResizeObserver(() => requestAnimationFrame(redibujarPaneles)).observe($("panel"));
$("d-evolucion").addEventListener("toggle", () => { if ($("d-evolucion").open && estado) { pintarEvolucion(); pedir("/api/historial").then((x) => { historial = x; graficaIntentos(); }); } });
$("d-top").addEventListener("toggle", () => { if ($("d-top").open && estado) { topPintado = ""; pintarTop(); } });
$("d-mapas").addEventListener("toggle", () => { if ($("d-mapas").open) pedir("/api/mapas").then((x) => { mapas = x; pintarMapas(); }); });
$("d-red").addEventListener("toggle", () => { if ($("d-red").open) pedir("/api/red").then((x) => { red = x; prepararAristas(); dibujarRed(); }); });
window.addEventListener("resize", () => { if ($("d-evolucion").open) graficaIntentos(); dibujarRed(); });

bucleEstado(); bucleFrames(); bucleLento();
requestAnimationFrame(dibujar);
