// Celeritas - vista 3D con WebGL, escrita a mano (sin librerías).
// Usa los mismos datos que la vista 2D: el circuito (capaPista se usa como textura del suelo),
// el coche interpolado, los fantasmas, el humo y las chispas.
"use strict";

const Tres = (() => {
  let gl = null, cv = null, listo = false, fallo = false;
  let progLuz, progTex, progPunto, progColor;
  let mallas = null, texSombra = null, texFaro = null, versionTex = -1;
  let obstaculos3d = [];
  // Marcas de neumático en 3D: se quedan para siempre (hasta cambiar de mapa). Van en un anillo fijo en la
  // tarjeta gráfica: cada tramo nuevo se sube una vez y no se recalcula nada por fotograma. Si se llena
  // (MAX_MARCAS tramos), las más antiguas se reutilizan.
  const MAX_MARCAS = 40000, FLOTANTES_MARCA = 6 * 7;
  const datosMarcas = new Float32Array(MAX_MARCAS * FLOTANTES_MARCA);
  let bufMarcas = null, nMarcas = 0, posMarca = 0, marcaSucia0 = -1, marcaSucia1 = -1;
  const camS = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, rumbo: 0, iniciada: false, fov: 60 };
  let VP = null, ultimoCoche = null;

  // ------------------------------------------------------------ matrices (columna mayor, como WebGL)
  const M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    tras: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    rotZ: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    rotY: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    rotX: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    persp(fov, asp, n, f) {
      const t = 1 / Math.tan(fov / 2), d = 1 / (n - f);
      return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * d, -1, 0, 0, 2 * f * n * d, 0];
    },
    mirar(o, p, arriba) {                         // cámara en o mirando a p (z hacia arriba)
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
      const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const f = norm(sub(p, o)), s = norm(cruz(f, arriba)), u = cruz(s, f);
      return [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, o), -dot(u, o), dot(f, o), 1];
    },
  };

  // ------------------------------------------------------------ shaders
  const NIEBLA = `
    uniform vec3 uCam; uniform vec3 uNiebla; uniform vec2 uRango;
    vec3 niebla(vec3 c, vec3 p) { float f = clamp((distance(p, uCam) - uRango.x) / (uRango.y - uRango.x), 0.0, 1.0); return mix(c, uNiebla, f * f); }`;
  const VS_LUZ = `
    attribute vec3 aPos; attribute vec3 aNor; uniform mat4 uVP; uniform mat4 uM; varying vec3 vN; varying vec3 vP;
    void main() { vec4 p = uM * vec4(aPos, 1.0); vP = p.xyz; vN = mat3(uM) * aNor; gl_Position = uVP * p; }`;
  const FS_LUZ = `precision mediump float;
    varying vec3 vN; varying vec3 vP; uniform vec4 uColor; uniform float uBrillo; uniform float uEmis; uniform vec3 uSol;` + NIEBLA + `
    void main() {
      vec3 n = normalize(vN); vec3 v = normalize(uCam - vP);
      if (dot(n, v) < 0.0) n = -n;   /* iluminación por las dos caras */ vec3 h = normalize(uSol + v);
      float dif = max(dot(n, uSol), 0.0);
      float cielo = 0.5 + 0.5 * n.z;                                  // luz ambiente que viene del cielo
      float esp = pow(max(dot(n, h), 0.0), 48.0) * uBrillo;
      float borde = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.35 * uBrillo;   // reflejo en los bordes (pintura)
      vec3 c = uColor.rgb * (0.28 + 0.22 * cielo + 0.75 * dif) + vec3(esp + borde);
      vec3 r = reflect(-v, n);                                         // reflejo del cielo (pintura brillante)
      vec3 env = mix(uNiebla * 1.6, vec3(0.05, 0.07, 0.14), clamp(r.z * 1.4, 0.0, 1.0));
      c += (r.z > 0.0 ? env : uNiebla * 0.4) * uBrillo * (0.25 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 2.0));
      c = mix(c, uColor.rgb, uEmis);
      gl_FragColor = vec4(niebla(c, vP), uColor.a);
    }`;
  const VS_TEX = `
    attribute vec3 aPos; attribute vec2 aUV; uniform mat4 uVP; uniform mat4 uM; varying vec2 vUV; varying vec3 vP;
    void main() { vec4 p = uM * vec4(aPos, 1.0); vP = p.xyz; vUV = aUV; gl_Position = uVP * p; }`;
  const FS_TEX = `precision mediump float;
    varying vec2 vUV; varying vec3 vP; uniform sampler2D uTex; uniform vec4 uTinte; uniform float uSinNiebla;` + NIEBLA + `
    void main() { vec4 t = texture2D(uTex, vUV) * uTinte; gl_FragColor = vec4(mix(niebla(t.rgb, vP), t.rgb, uSinNiebla), t.a); }`;
  const VS_COLOR = `
    attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; varying vec4 vC; varying vec3 vP;
    void main() { vP = aPos; vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const FS_COLOR = `precision mediump float; varying vec4 vC; varying vec3 vP;` + NIEBLA + `
    void main() { gl_FragColor = vec4(niebla(vC.rgb, vP), vC.a); }`;
  const VS_PUNTO = `
    attribute vec3 aPos; attribute vec4 aCol; attribute float aTam; uniform mat4 uVP; uniform float uAlto; varying vec4 vC;
    void main() { vec4 p = uVP * vec4(aPos, 1.0); gl_Position = p; gl_PointSize = aTam * uAlto / max(p.w, 0.5); vC = aCol; }`;
  const FS_PUNTO = `precision mediump float; varying vec4 vC;
    void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - d * d)); }`;

  function programa(vs, fs) {
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, a = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); }
    return { p, u, a };
  }

  // ------------------------------------------------------------ geometría
  // Una malla es una lista de triángulos con normal plana: [x,y,z, nx,ny,nz] por vértice.
  function Malla() { this.v = []; }
  Malla.prototype.tri = function (a, b, c) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
    for (const p of [a, b, c]) this.v.push(p[0], p[1], p[2], n[0], n[1], n[2]);
  };
  Malla.prototype.quad = function (a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); };
  // hexaedro a partir de 4 esquinas abajo y 4 arriba (en sentido antihorario visto desde arriba)
  Malla.prototype.hexa = function (b, t) {
    this.quad(t[0], t[1], t[2], t[3]); this.quad(b[3], b[2], b[1], b[0]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(b[i], b[j], t[j], t[i]); }
  };
  Malla.prototype.caja = function (x0, x1, y0, y1, z0, z1) {
    this.hexa([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
  };
  // tronco de pirámide: rectángulo abajo (bx0..bx1, ±ba) y arriba (tx0..tx1, ±ta)
  Malla.prototype.tronco = function (bx0, bx1, ba, z0, tx0, tx1, ta, z1) {
    this.hexa([[bx0, -ba, z0], [bx1, -ba, z0], [bx1, ba, z0], [bx0, ba, z0]], [[tx0, -ta, z1], [tx1, -ta, z1], [tx1, ta, z1], [tx0, ta, z1]]);
  };
  // une dos contornos con el mismo número de puntos (lados), y tapa el de arriba
  Malla.prototype.loft = function (abajo, z0, arriba, z1, tapa = true) {
    const n = abajo.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad([abajo[i][0], abajo[i][1], z0], [abajo[j][0], abajo[j][1], z0], [arriba[j][0], arriba[j][1], z1], [arriba[i][0], arriba[i][1], z1]);
    }
    if (tapa) { const c = [0, 0, z1]; for (let i = 0; i < n; i++) this.tri(c, [arriba[i][0], arriba[i][1], z1], [arriba[(i + 1) % n][0], arriba[(i + 1) % n][1], z1]); }
  };
  // cilindro a lo largo del eje y (ruedas), centrado en el origen
  Malla.prototype.cilindroY = function (r, ancho, lados, y0 = -ancho / 2) {
    for (let i = 0; i < lados; i++) {
      const a0 = i / lados * 6.2832, a1 = (i + 1) / lados * 6.2832;
      const p = (a, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      this.quad(p(a0, y0), p(a1, y0), p(a1, y0 + ancho), p(a0, y0 + ancho));
      this.tri([0, y0 + ancho, 0], p(a0, y0 + ancho), p(a1, y0 + ancho));
      this.tri([0, y0, 0], p(a1, y0), p(a0, y0));
    }
  };
  // cono vertical (los conos del circuito)
  Malla.prototype.cono = function (r0, r1, z0, z1, lados) {
    for (let i = 0; i < lados; i++) {
      const a0 = i / lados * 6.2832, a1 = (i + 1) / lados * 6.2832;
      const p = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
      this.quad(p(a0, r0, z0), p(a1, r0, z0), p(a1, r1, z1), p(a0, r1, z1));
      if (r1 > 0) this.tri([0, 0, z1], p(a0, r1, z1), p(a1, r1, z1));
    }
  };
  function subir(malla) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(malla.v), gl.STATIC_DRAW);
    return { b, n: malla.v.length / 6 };
  }

  // El coche: un S15 de drift hecho con piezas sencillas (unos 1.500 triángulos)
  function contorno(escala = 1, n = 40) {
    const g = { pts: [], beginPath() {}, closePath() {},
      moveTo(x, y) { this.pts.push([x, y]); }, lineTo(x, y) { this.pts.push([x, y]); },
      quadraticCurveTo(cx, cy, x, y) { const [x0, y0] = this.pts[this.pts.length - 1];
        for (let t = 0.25; t <= 1; t += 0.25) this.pts.push([(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y]); } };
    contornoCoche(g);
    let p = g.pts;
    if (Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-3) p = p.slice(0, -1);
    // el contorno de la vista 2D va en sentido horario con y hacia abajo; aquí y va hacia arriba
    p = p.map(([x, y]) => [x * escala, -y * escala]);
    let area = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) p.reverse();
    return p;
  }
  function crearCoche() {
    const pint = new Malla(), negro = new Malla(), cristal = new Malla(), cromo = new Malla(), goma = new Malla();
    const faro = new Malla(), piloto = new Malla(), carbono = new Malla();
    const c0 = contorno(1.0), c1 = contorno(0.985), c2 = contorno(0.93);
    negro.loft(contorno(1.015), 0.14, contorno(1.015), 0.24, false);                    // faldones y labio
    pint.loft(c0, 0.24, c1, 0.6, false);                                                  // laterales
    pint.loft(c1, 0.6, c2, 0.74, true);                                                   // hombros y tapa
    carbono.tronco(0.8, 2.02, 0.7, 0.741, 0.85, 1.95, 0.6, 0.79);                        // capó de carbono
    negro.caja(1.25, 1.65, -0.26, 0.26, 0.79, 0.8);                                       // toma de aire
    cristal.tronco(-1.3, 0.85, 0.74, 0.74, -0.78, 0.2, 0.62, 1.22);                      // habitáculo (lunas)
    negro.tronco(-0.78, 0.2, 0.62, 1.22, -0.72, 0.15, 0.58, 1.26);                       // techo negro
    for (const s of [1, -1]) negro.caja(0.5, 0.68, s > 0 ? 0.9 : -1.04, s > 0 ? 1.04 : -0.9, 0.85, 0.95);   // retrovisores
    // alerón GT: soportes, plano y placas
    for (const s of [-0.5, 0.5]) negro.caja(-2.12, -1.98, s - 0.04, s + 0.04, 0.74, 1.12);
    negro.caja(-2.6, -2.12, -1.0, 1.0, 1.12, 1.18);
    for (const s of [1, -1]) negro.caja(-2.66, -2.08, s > 0 ? 0.98 : -1.04, s > 0 ? 1.04 : -0.98, 0.98, 1.26);
    negro.caja(2.12, 2.32, -0.7, 0.7, 0.14, 0.2);                                         // splitter delantero
    for (const s of [1, -1]) {
      faro.caja(1.96, 2.22, s > 0 ? 0.44 : -0.84, s > 0 ? 0.84 : -0.44, 0.5, 0.6);
      piloto.caja(-2.27, -2.2, s > 0 ? 0.32 : -0.84, s > 0 ? 0.84 : -0.32, 0.5, 0.6);
    }
    cromo.caja(-2.3, -2.2, -0.62, -0.48, 0.24, 0.32);                                     // escape
    // rueda (se dibuja 4 veces): neumático, llanta cromada con 6 radios
    const rueda = new Malla(), llanta = new Malla();
    rueda.cilindroY(0.33, 0.27, 18);
    llanta.cilindroY(0.24, 0.02, 18, 0.135);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * 6.2832, ca = Math.cos(a), sa = Math.sin(a), b = 0.035;
      const p = (r, d) => [ca * r - sa * d, 0.158, sa * r + ca * d];
      const q = (r, d) => [ca * r - sa * d, 0.17, sa * r + ca * d];
      llanta.hexa([p(0.04, -b), p(0.23, -b), p(0.23, b), p(0.04, b)], [q(0.04, -b), q(0.23, -b), q(0.23, b), q(0.04, b)]);
    }
    return { pint: subir(pint), negro: subir(negro), cristal: subir(cristal), cromo: subir(cromo), carbono: subir(carbono),
      faro: subir(faro), piloto: subir(piloto), rueda: subir(rueda), llanta: subir(llanta) };
  }
  function crearObstaculos() {
    const cono = new Malla(), banda = new Malla(), roca = new Malla(), tronco = new Malla(), base = new Malla();
    base.caja(-0.42, 0.42, -0.42, 0.42, 0, 0.05);
    cono.cono(0.32, 0.03, 0.05, 0.75, 16);
    banda.cono(0.25, 0.17, 0.3, 0.45, 16);
    // roca: una esfera deformada siempre igual
    const lados = 9, capas = 5, R = (i, j) => 1 + 0.18 * Math.sin(i * 2.3 + j * 1.7);
    const P = (i, j) => { const a = i / lados * 6.2832, b = j / capas * Math.PI / 2; const r = R(i, j); return [Math.cos(a) * Math.cos(b) * r, Math.sin(a) * Math.cos(b) * r, Math.sin(b) * r * 0.8]; };
    for (let i = 0; i < lados; i++) for (let j = 0; j < capas; j++) roca.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1));
    tronco.cilindroY(0.5, 2.6, 12);
    return { cono: subir(cono), banda: subir(banda), roca: subir(roca), tronco: subir(tronco), base: subir(base) };
  }

  // ------------------------------------------------------------ circuito y paisaje en 3D
  // El circuito se construye con geometría de verdad (nítido a cualquier distancia): asfalto,
  // líneas blancas, pianos en las curvas cerradas, línea discontinua, zonas de hielo/barro/charco
  // y la meta. Todo lleva un grano de detalle que se repite (textura de ruido) para que no sea plano.
  const VS_PISO = `
    attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; varying vec4 vC; varying vec3 vP;
    void main() { vP = aPos; vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const FS_PISO = `precision mediump float; varying vec4 vC; varying vec3 vP; uniform sampler2D uTex;` + NIEBLA + `
    void main() {
      float fino = texture2D(uTex, vP.xy / 3.7).r, grueso = texture2D(uTex, vP.xy / 61.0).g;
      vec3 c = vC.rgb * (0.74 + 0.52 * fino) * (0.84 + 0.32 * grueso);
      gl_FragColor = vec4(niebla(c, vP), vC.a);
    }`;
  let progPiso = null, texGrano = null, bufPiso = null, nPiso = 0, bufCielo = null, nCielo = 0, paisaje = null;
  const PAISAJES = {   // árboles, cuántos, rocas, color de las hojas, de las rocas y de las montañas
    Pradera: { arbol: "redondo", n: 260, rocas: 15, hoja: "#2f6b2a", roca: "#77757c", monte: "#22362a" },
    Laguna: { arbol: "redondo", n: 180, rocas: 25, hoja: "#2a6a4a", roca: "#6f7a80", monte: "#1d3340" },
    Dunas: { arbol: null, n: 0, rocas: 90, hoja: "#000000", roca: "#a8874f", monte: "#5a4224" },
    Colinas: { arbol: "mixto", n: 300, rocas: 30, hoja: "#3b6b26", roca: "#7b766c", monte: "#2c3a20" },
    Bahía: { arbol: "redondo", n: 150, rocas: 40, hoja: "#2e7a55", roca: "#8a8478", monte: "#1d3a3e" },
    Volcán: { arbol: null, n: 0, rocas: 170, hoja: "#000000", roca: "#3d3436", monte: "#3a1a14" },
    Cañón: { arbol: null, n: 0, rocas: 150, hoja: "#000000", roca: "#9a5a32", monte: "#5a2e18" },
    Glaciar: { arbol: "pino", n: 260, rocas: 40, hoja: "#2a4a3a", roca: "#b9c4cf", monte: "#9fb0c4", nieve: true },
    Selva: { arbol: "redondo", n: 480, rocas: 20, hoja: "#1f5a24", roca: "#5f6a58", monte: "#163020" },
    Tormenta: { arbol: "pino", n: 320, rocas: 40, hoja: "#1e3528", roca: "#4f5560", monte: "#1b2030" },
  };
  function azar(semilla) { let s = semilla >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  function construirPiso() {
    const d = [], P = pista.centro, I = pista.izq, D = pista.der, n = P.length, hw = pista.ancho / 2;
    const k = pista.curvatura || [];
    const quad = (a, b, c, e, z, col) => { for (const p of [a, b, c, a, c, e]) d.push(p[0], p[1], z, ...col); };
    const fuera = (i, dist, lado) => {                       // punto a "dist" metros del centro hacia un lado
      const p = P[i], q = lado > 0 ? I[i] : D[i], nx = (q[0] - p[0]) / hw, ny = (q[1] - p[1]) / hw;
      return [p[0] + nx * dist, p[1] + ny * dist];
    };
    const ASF = rgb("#3a3d46"), BLANCO = [0.86, 0.87, 0.9, 1], ROJO = [0.78, 0.1, 0.14, 1], GRAVA = rgb("#a8916c");
    const T = trazo || trazado(pista);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad(I[i], I[j], D[j], D[i], 0, ASF);                                      // asfalto
      // grava por fuera de las curvas muy cerradas (no se puede pisar: es decoración)
      if (T.muyCerrada[i]) { const s = -Math.sign(T.giro[i]); quad(fuera(i, hw, s), fuera(j, hw, s), fuera(j, hw + 3.6, s), fuera(i, hw + 3.6, s), -0.01, GRAVA); }
      for (const s of [1, -1]) {
        if (T.cerrada[i])                                                       // pianos DENTRO del asfalto (se pueden pisar)
          quad(fuera(i, hw - 0.9, s), fuera(j, hw - 0.9, s), fuera(j, hw, s), fuera(i, hw, s), 0, i % 2 ? BLANCO : ROJO);
        else
          quad(fuera(i, hw - 0.35, s), fuera(j, hw - 0.35, s), fuera(j, hw - 0.05, s), fuera(i, hw - 0.05, s), 0, BLANCO);   // línea del borde
      }
      if (i % 5 < 2) quad(fuera(i, 0.12, 1), fuera(j, 0.12, 1), fuera(j, 0.12, -1), fuera(i, 0.12, -1), 0, [0.85, 0.86, 0.88, 0.55]);   // discontinua
    }
    // zonas de suelo (se ven, aunque la IA no las ve)
    const COLZ = { hielo: [0.72, 0.88, 1, 0.6], barro: [0.33, 0.21, 0.1, 0.92], charco: [0.16, 0.32, 0.55, 0.75] };
    for (const z of pista.zonas || []) {
      const c = z.centro, w = hw - 0.4;
      for (let i = 0; i + 1 < c.length; i++) {
        const a = c[i], b = c[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w, ny = dx / l * w;
        quad([a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], 0, COLZ[z.tipo]);
      }
    }
    // meta a cuadros
    const [sx, sy, sa] = pista.salida, fx = Math.cos(sa), fy = Math.sin(sa), nx = -fy, ny = fx, cu = pista.ancho / 8;
    for (let a = 0; a < 8; a++) for (let f = 0; f < 2; f++) {
      const t0 = -hw + a * cu, t1 = t0 + cu, l0 = f * 1.4, l1 = l0 + 1.4, p = (t, l) => [sx + nx * t + fx * l, sy + ny * t + fy * l];
      quad(p(t0, l0), p(t0, l1), p(t1, l1), p(t1, l0), 0, (a + f) % 2 ? [0.95, 0.95, 0.97, 1] : [0.06, 0.06, 0.07, 1]);
    }
    // hierba/tierra alrededor: un plano enorme
    const S0 = rgb(suelo), G = 6000;
    const piso = [[-G, -G], [G, -G], [G, G], [-G, G]];
    const dsuelo = []; for (const i of [0, 1, 2, 0, 2, 3]) dsuelo.push(piso[i][0], piso[i][1], 0, ...S0);
    const todo = new Float32Array(dsuelo.concat(d));
    if (!bufPiso) bufPiso = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufPiso); gl.bufferData(gl.ARRAY_BUFFER, todo, gl.STATIC_DRAW);
    nPiso = todo.length / 7;
  }

  // copia una plantilla en una malla grande, movida, girada y escalada (para no hacer cientos de dibujos)
  function poner(dest, plant, x, y, s, rot = 0, sz = s) {
    const c = Math.cos(rot), si = Math.sin(rot), v = plant.v;
    for (let i = 0; i < v.length; i += 6) {
      const px = v[i] * s, py = v[i + 1] * s;
      dest.v.push(x + px * c - py * si, y + px * si + py * c, v[i + 2] * sz, v[i + 3] * c - v[i + 4] * si, v[i + 3] * si + v[i + 4] * c, v[i + 5]);
    }
  }
  function esfera(m, r, cx, cy, cz, lados = 7, capas = 5, aplastar = 1) {
    const P = (i, j) => { const a = i / lados * 6.2832, b = -Math.PI / 2 + j / capas * Math.PI;
      return [cx + Math.cos(a) * Math.cos(b) * r, cy + Math.sin(a) * Math.cos(b) * r, cz + Math.sin(b) * r * aplastar]; };
    for (let i = 0; i < lados; i++) for (let j = 0; j < capas; j++) m.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1));
  }
  function construirPaisaje() {
    const T = PAISAJES[pista.nombre] || PAISAJES.Pradera, rnd = azar(pista.numero * 7919);
    const tronco = new Malla(), hoja = new Malla(), nieve = new Malla(), roca = new Malla(), monte = new Malla(), cumbre = new Malla();
    const grada = new Malla(), asiento = new Malla(), gente = [new Malla(), new Malla(), new Malla(), new Malla()], arco = new Malla(), banda = new Malla();
    // plantillas
    const pTronco = new Malla(); pTronco.cono(0.18, 0.12, 0, 1.6, 6);
    const pPino = new Malla(); pPino.cono(1.5, 0, 1.0, 3.6, 8); pPino.cono(1.15, 0, 2.6, 5.4, 8); pPino.cono(0.8, 0, 4.1, 6.8, 8);
    const pNieve = new Malla(); pNieve.cono(0.55, 0, 5.4, 6.85, 8);
    const pRedondo = new Malla(); esfera(pRedondo, 1.6, 0, 0, 3.0, 7, 5, 0.85); esfera(pRedondo, 1.1, 0.8, 0.4, 3.9, 6, 4, 0.9);
    const pRoca = new Malla();
    { const l = 7, c = 4, R = (i, j) => 1 + 0.25 * Math.sin(i * 2.1 + j * 1.3);
      const P = (i, j) => { const a = i / l * 6.2832, b = j / c * Math.PI / 2, r = R(i % l, j); return [Math.cos(a) * Math.cos(b) * r, Math.sin(a) * Math.cos(b) * r, Math.sin(b) * r * 0.7]; };
      for (let i = 0; i < l; i++) for (let j = 0; j < c; j++) pRoca.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)); }
    // ¿está lejos de la carretera?
    const C = pista.centro.filter((_, i) => i % 3 === 0), hw = pista.ancho / 2;
    const libre = (x, y, m) => { for (const p of C) { const dx = p[0] - x, dy = p[1] - y; if (dx * dx + dy * dy < (hw + m) ** 2) return false; } return true; };
    const { x0, x1, y0, y1 } = limites, mx = 120;
    const sitio = (m) => { for (let t = 0; t < 30; t++) { const x = x0 - mx + rnd() * (x1 - x0 + 2 * mx), y = y0 - mx + rnd() * (y1 - y0 + 2 * mx); if (libre(x, y, m)) return [x, y]; } return null; };
    for (let k = 0; k < T.n; k++) {
      const p = sitio(7); if (!p) continue;
      const s = 0.8 + rnd() * 0.7, r = rnd() * 6.28, pino = T.arbol === "pino" || (T.arbol === "mixto" && rnd() < 0.4);
      poner(tronco, pTronco, p[0], p[1], s, r);
      poner(hoja, pino ? pPino : pRedondo, p[0], p[1], s, r);
      if (pino && T.nieve) poner(nieve, pNieve, p[0], p[1], s, r);
    }
    for (let k = 0; k < T.rocas; k++) { const p = sitio(5); if (p) { const s = 0.6 + rnd() * rnd() * 3.5; poner(roca, pRoca, p[0], p[1], s, rnd() * 6.28, s * (0.6 + rnd() * 0.6)); } }
    // montañas en un anillo lejano (se funden con la niebla)
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R0 = Math.max(x1 - x0, y1 - y0) / 2 + 380;
    for (let k = 0; k < 34; k++) {
      const a = k / 34 * 6.2832 + rnd() * 0.15, d = R0 + rnd() * 450, h = 70 + rnd() * 190, r = 140 + rnd() * 200;
      const m = new Malla(); m.cono(r, r * 0.12, 0, h, 14);
      poner(monte, m, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1, rnd() * 6);
      const t = new Malla(); t.cono(r * 0.4, r * 0.12, h * 0.6, h + 0.5, 14);      // cumbres nevadas o más claras
      poner(cumbre, t, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1, 0);
    }
    // grada junto a la meta, por fuera de la curva, con gente; y arco de meta
    const [sx, sy, sa] = pista.salida, fx = Math.cos(sa), fy = Math.sin(sa);
    let nx = -fy, ny = fx;
    if ((cx - sx) * nx + (cy - sy) * ny > 0) { nx = -nx; ny = -ny; }             // hacia fuera del circuito
    const base = [sx + nx * (hw + 9), sy + ny * (hw + 9)], rot = Math.atan2(ny, nx);
    const local = (m, plant) => poner(m, plant, base[0], base[1], 1, rot);
    for (let e = 0; e < 6; e++) {
      const g = new Malla(); g.caja(e * 1.3, e * 1.3 + 1.3, -16, 16, 0, 0.8 + e * 0.8); local(grada, g);
      const a = new Malla(); a.caja(e * 1.3 + 0.1, e * 1.3 + 0.5, -15.6, 15.6, 0.8 + e * 0.8, 1.15 + e * 0.8); local(asiento, a);
      for (let q = 0; q < 34; q++) if (rnd() < 0.75) {
        const p = new Malla(), y = -15 + q * 0.9 + rnd() * 0.3, x = e * 1.3 + 0.6;
        p.caja(x - 0.2, x + 0.2, y - 0.2, y + 0.2, 0.8 + e * 0.8, 1.55 + e * 0.8); local(gente[Math.floor(rnd() * 4)], p);
      }
    }
    { const t = new Malla(); for (const y of [-16, 16]) t.caja(7.6, 7.9, y - 0.15, y + 0.15, 0, 7.4); t.caja(-0.5, 8.4, -16.5, 16.5, 7.4, 7.7); local(grada, t); }
    for (const s of [1, -1]) arco.caja(sx + nx * s * (hw + 1.6) - 0.3, sx + nx * s * (hw + 1.6) + 0.3, sy + ny * s * (hw + 1.6) - 0.3, sy + ny * s * (hw + 1.6) + 0.3, 0, 6.5);
    { const b = new Malla(); b.caja(-0.4, 0.4, -(hw + 1.9), hw + 1.9, 5.4, 6.6); poner(banda, b, sx, sy, 1, sa); }
    // vallas: guardarraíl con postes y, por fuera de las curvas muy cerradas, muros de neumáticos
    const rail = new Malla(), postes = new Malla(), neuRojo = new Malla(), neuBlanco = new Malla();
    const pPoste = new Malla(); pPoste.caja(-0.07, 0.07, -0.07, 0.07, 0, 0.85);
    for (const linea of (trazo || trazado(pista)).vallas) {
      for (let i = 0; i < linea.length; i++) {
        const a = linea[i], b = linea[(i + 1) % linea.length];
        if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 6) continue;
        if (a.neumaticos) {
          const m = i % 2 ? neuBlanco : neuRojo;
          m.quad([a.x, a.y, 0], [b.x, b.y, 0], [b.x, b.y, 0.95], [a.x, a.y, 0.95]);
          m.quad([a.x, a.y, 0.95], [b.x, b.y, 0.95], [b.x + 0.01, b.y + 0.01, 0.96], [a.x + 0.01, a.y + 0.01, 0.96]);
        } else {
          for (const [z0, z1] of [[0.42, 0.62], [0.66, 0.8]]) rail.quad([a.x, a.y, z0], [b.x, b.y, z0], [b.x, b.y, z1], [a.x, a.y, z1]);
          if (i % 2 === 0) poner(postes, pPoste, a.x, a.y, 1, 0);
        }
      }
    }
    const col = (c) => rgb(c);
    paisaje = [
      [subir(rail), col("#c3c8d2"), 0.7, 0.05], [subir(postes), col("#5d6270"), 0.3],
      [subir(neuRojo), col("#b81f33"), 0.15], [subir(neuBlanco), col("#e6e8ee"), 0.15],
      [subir(tronco), col("#4a3324"), 0.05], [subir(hoja), col(T.hoja), 0.1], [subir(nieve), [0.92, 0.95, 1, 1], 0.3],
      [subir(roca), col(T.roca), 0.1], [subir(grada), col("#4a4e5a"), 0.2], [subir(asiento), col("#2d6fd6"), 0.4],
      [subir(gente[0]), col("#e8e2d0"), 0.1], [subir(gente[1]), col("#d6283f"), 0.1], [subir(gente[2]), col("#f2b533"), 0.1], [subir(gente[3]), col("#2a2c36"), 0.1],
      [subir(arco), col("#1a1b22"), 0.5], [subir(banda), col("#e0285a"), 0.6, 0.3],
    ];
    paisaje.montes = [[subir(monte), col(T.monte)], [subir(cumbre), T.nieve || ["Volcán", "Cañón", "Dunas"].includes(pista.nombre) ? col(mezcla(T.monte, "#ffffff", T.nieve ? 0.5 : 0.2)) : col(mezcla(T.monte, "#ffffff", 0.12))]];
  }
  // cúpula de cielo: del color de la niebla en el horizonte a azul noche arriba
  function construirCielo() {
    const hor = colorNiebla(), arriba = [0.02, 0.025, 0.06], d = [], R = 3500, cx = (limites.x0 + limites.x1) / 2, cy = (limites.y0 + limites.y1) / 2;
    const L = 32, C = 8, P = (i, j) => { const a = i / L * 6.2832, b = (j / C) * Math.PI / 2; return [cx + Math.cos(a) * Math.cos(b) * R, cy + Math.sin(a) * Math.cos(b) * R, Math.sin(b) * R - 200]; };
    const colj = (j) => { const t = Math.pow(j / C, 0.6); return [0, 1, 2].map((k) => hor[k] + (arriba[k] - hor[k]) * t).concat(1); };
    for (let i = 0; i < L; i++) for (let j = 0; j < C; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), e = P(i, j + 1);
      for (const [p, jj] of [[a, j], [b, j], [c, j + 1], [a, j], [c, j + 1], [e, j + 1]]) d.push(...p, ...colj(jj));
    }
    if (!bufCielo) bufCielo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufCielo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    nCielo = d.length / 7;
  }
  function texturaGrano() {          // ruido suave que se repite (R: fino, G: manchas grandes)
    const n = 256, c = document.createElement("canvas"); c.width = c.height = n;
    const g = c.getContext("2d"), im = g.createImageData(n, n), rnd = azar(42);
    const capa = (paso) => { const m = n / paso, v = Array.from({ length: m * m }, () => rnd());
      return (x, y) => { const fx = x / paso, fy = y / paso, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
        const q = (a, b) => v[((b % m + m) % m) * m + ((a % m + m) % m)], s = (t) => t * t * (3 - 2 * t);
        return q(ix, iy) * (1 - s(tx)) * (1 - s(ty)) + q(ix + 1, iy) * s(tx) * (1 - s(ty)) + q(ix, iy + 1) * (1 - s(tx)) * s(ty) + q(ix + 1, iy + 1) * s(tx) * s(ty); }; };
    const a = capa(2), b = capa(8), e = capa(32), f = capa(64);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      im.data[i] = 255 * (0.45 * rnd() + 0.35 * a(x, y) + 0.2 * b(x, y));
      im.data[i + 1] = 255 * (0.6 * e(x, y) + 0.4 * f(x, y)); im.data[i + 2] = 128; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const an = gl.getExtension("EXT_texture_filter_anisotropic"); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  function dibujarFondo() {
    // cielo (sin niebla), montañas (niebla suave), suelo y circuito (en orden, sin profundidad: están todos en z = 0)
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(progColor.p); comunes(progColor); gl.uniform2f(progColor.u.uRango, 1e6, 2e6);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufCielo); colorAttrs(); gl.drawArrays(gl.TRIANGLES, 0, nCielo);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    comunes(progLuz); gl.uniform2f(progLuz.u.uRango, 150, 1400);
    for (const [m, c] of paisaje.montes) dibujarMalla(m, M.id(), c, 0.05);
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    const pr = progPiso; gl.useProgram(pr.p); comunes(pr); limpiar();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texGrano); gl.uniform1i(pr.u.uTex, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufPiso);
    gl.enableVertexAttribArray(pr.a.aPos); gl.vertexAttribPointer(pr.a.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(pr.a.aCol); gl.vertexAttribPointer(pr.a.aCol, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.TRIANGLES, 0, nPiso);
    gl.enable(gl.DEPTH_TEST);
  }
  function dibujarPaisaje(hasta = Infinity) {          // las 4 primeras mallas son las vallas: siempre se ven
    comunes(progLuz);
    paisaje.forEach(([m, c, b, e], k) => { if (k < hasta && m.n) dibujarMalla(m, M.id(), c, b, e || 0); });
  }

  // ------------------------------------------------------------ texturas
  function texturaDe(canvas, mip = true) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mip) {
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const an = gl.getExtension("EXT_texture_filter_anisotropic");
      if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return t;
  }
  function degradado(dibuja, n = 128) { const c = document.createElement("canvas"); c.width = c.height = n; dibuja(c.getContext("2d"), n); return c; }
  // El circuito ya pintado en 2D (asfalto, pianos, zonas, meta) se usa como textura del suelo.
  // Se pasa a un lienzo cuadrado potencia de 2 para poder usar mipmaps (se ve nítido de lejos).
  function prepararPista() {
    if (!capaPista || !limites || !pista) return;
    construirPiso(); construirPaisaje(); construirCielo();
    // obstáculos: posición, radio y tipo según el mapa (igual que en 2D)
    const estilo = ["Volcán", "Cañón", "Colinas"].includes(pista.nombre) ? "roca" : ["Selva", "Bahía"].includes(pista.nombre) ? "tronco" : "cono";
    obstaculos3d = (pista.obstaculos || []).map(([x, y, r]) => ({ x, y, r, estilo, giro: x * 1.7 }));
    if (!bufMarcas) bufMarcas = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufMarcas); gl.bufferData(gl.ARRAY_BUFFER, datosMarcas.byteLength, gl.DYNAMIC_DRAW);
    if (nMarcas) { marcaSucia0 = 0; marcaSucia1 = nMarcas - 1; }      // las marcas recuperadas se suben enteras
  }
  function borrarMarcas() { nMarcas = 0; posMarca = 0; marcaSucia0 = marcaSucia1 = -1; }   // al cargar otro mapa
  function cuadTex(v) {                         // 4 vértices [x, y, z, u, v]
    const d = [v[0], v[1], v[2], v[0], v[2], v[3]].flat();
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    return b;
  }

  function iniciar() {
    cv = $("pista3d");
    gl = cv.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false, stencil: true });
    if (!gl) { fallo = true; return false; }
    try {
      progLuz = programa(VS_LUZ, FS_LUZ); progTex = programa(VS_TEX, FS_TEX);
      progColor = programa(VS_COLOR, FS_COLOR); progPunto = programa(VS_PUNTO, FS_PUNTO); progPiso = programa(VS_PISO, FS_PISO);
    } catch (e) { console.error(e); fallo = true; return false; }
    mallas = { coche: crearCoche(), obs: crearObstaculos() };
    texGrano = texturaGrano();
    texSombra = texturaDe(degradado((g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      r.addColorStop(0, "rgba(0,0,0,0.85)"); r.addColorStop(0.6, "rgba(0,0,0,0.5)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, n, n); }));
    texFaro = texturaDe(degradado((g, n) => { const r = g.createRadialGradient(0, n / 2, 0, 0, n / 2, n);
      r.addColorStop(0, "rgba(255,240,205,0.55)"); r.addColorStop(1, "rgba(255,240,205,0)"); g.fillStyle = r;
      g.beginPath(); g.moveTo(0, n / 2); g.lineTo(n, 0); g.lineTo(n, n); g.closePath(); g.fill(); }));
    listo = true; return true;
  }
  const disponible = () => (listo || (!fallo && iniciar())) && !fallo;

  // ------------------------------------------------------------ dibujo
  const rgb = (c, a = 1) => {           // acepta "#rrggbb" y "rgb(r,g,b)"
    const v = c[0] === "#" ? hex(c) : c.match(/\d+/g).map(Number);
    return [v[0] / 255, v[1] / 255, v[2] / 255, a];
  };
  let buf = null;
  function dinamico(datos) { if (!buf) buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, datos, gl.DYNAMIC_DRAW); }
  function comunes(pr) {
    gl.useProgram(pr.p);
    gl.uniformMatrix4fv(pr.u.uVP, false, VP);
    if (pr.u.uCam) gl.uniform3f(pr.u.uCam, camS.x, camS.y, camS.z);
    if (pr.u.uNiebla) gl.uniform3fv(pr.u.uNiebla, colorNiebla());
    if (pr.u.uRango) gl.uniform2f(pr.u.uRango, 90, 520);
  }
  const limpiar = () => { for (let i = 0; i < 6; i++) gl.disableVertexAttribArray(i); };   // que no queden atributos de otro dibujo
  function dibujarMalla(m, modelo, color, brillo = 0.3, emis = 0) {
    const pr = progLuz; limpiar();
    gl.uniformMatrix4fv(pr.u.uM, false, modelo); gl.uniform4fv(pr.u.uColor, color);
    gl.uniform1f(pr.u.uBrillo, brillo); gl.uniform1f(pr.u.uEmis, emis);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
    gl.enableVertexAttribArray(pr.a.aPos); gl.vertexAttribPointer(pr.a.aPos, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(pr.a.aNor); gl.vertexAttribPointer(pr.a.aNor, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
    gl.disableVertexAttribArray(pr.a.aNor);
  }
  function dibujarTex(b, tex, modelo, tinte = [1, 1, 1, 1], sinNiebla = 0) {
    const pr = progTex; limpiar();
    gl.uniformMatrix4fv(pr.u.uM, false, modelo); gl.uniform4fv(pr.u.uTinte, tinte); gl.uniform1f(pr.u.uSinNiebla, sinNiebla);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(pr.u.uTex, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(pr.a.aPos); gl.vertexAttribPointer(pr.a.aPos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(pr.a.aUV); gl.vertexAttribPointer(pr.a.aUV, 2, gl.FLOAT, false, 20, 12);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(pr.a.aUV);
  }
  // cuadrado unidad en el suelo, centrado (para sombras y luz de faros)
  let cuadUnidad = null, cuadFaro = null;

  function modeloCoche(c, roll, pitch) {
    return M.mul(M.mul(M.tras(c.x, c.y, 0), M.rotZ(c.th)), M.mul(M.tras(0, 0, 0.02 + Math.abs(roll) * 0.02), M.mul(M.rotX(roll), M.rotY(pitch))));
  }
  function dibujarCoche3d(c, fantasma = null, alfa = 0.33) {
    const C = mallas.coche;
    if (fantasma) {
      const m = modeloCoche(c, 0, 0), col = rgb(fantasma, alfa);
      dibujarMalla(C.pint, m, col, 0.2, 0.6);         // solo la carrocería: varios fantasmas juntos no se emborronan
      return;
    }
    const roll = -pose.lado * 0.07, pitch = pose.cabeceo * 0.035;
    const m = modeloCoche(c, roll, pitch);
    dibujarMalla(C.pint, m, [0.74, 0.05, 0.17, 1], 1.0);
    dibujarMalla(C.carbono, m, [0.07, 0.07, 0.08, 1], 0.7);
    dibujarMalla(C.negro, m, [0.035, 0.035, 0.045, 1], 0.5);
    dibujarMalla(C.cristal, m, [0.04, 0.06, 0.1, 1], 0.45);
    dibujarMalla(C.cromo, m, [0.75, 0.76, 0.8, 1], 1.0);
    dibujarMalla(C.faro, m, [0.95, 0.97, 1, 1], 1.0, 0.85);
    const frena = c.freno || c.gas === 0;
    dibujarMalla(C.piloto, m, frena ? [1, 0.15, 0.25, 1] : [0.35, 0.03, 0.08, 1], 0.6, frena ? 1 : 0.2);
    // ruedas: giran con el volante (las de delante) y ruedan según lo recorrido
    const giroRueda = recorridoRuedas / 0.33;
    const base = M.mul(M.tras(c.x, c.y, 0), M.rotZ(c.th));
    for (const [x, y, del] of [[-1.4, 0.86, 0], [-1.4, -0.86, 0], [1.38, 0.84, 1], [1.38, -0.84, 1]]) {
      let mr = M.mul(base, M.tras(x, y, 0.33));
      if (del) mr = M.mul(mr, M.rotZ(-(c.volante || 0) * 0.55));
      if (y < 0) mr = M.mul(mr, M.rotZ(Math.PI));
      mr = M.mul(mr, M.rotY(y < 0 ? giroRueda : -giroRueda));
      dibujarMalla(C.rueda, mr, [0.04, 0.04, 0.045, 1], 0.15);
      dibujarMalla(C.llanta, mr, [0.82, 0.83, 0.87, 1], 1.0);
    }
  }

  function camara3d(c, dt, w, h, modo) {
    const vel = (c.vel || 0) / 3.6;                 // m/s
    // rumbo de la cámara: hacia donde se MUEVE el coche (así al derrapar se ve de lado)
    let rumbo = c.th;
    if (ultimoCoche && vel > 4) {
      const dx = c.x - ultimoCoche.x, dy = c.y - ultimoCoche.y, r = Math.atan2(dy, dx);
      // solo si va más o menos hacia delante (marcha atrás o trompo: detrás del morro)
      if (Math.hypot(dx, dy) > 0.01 && Math.abs(lerpAng(0, r - c.th, 1)) < 1.6) rumbo = lerpAng(c.th, r, 0.6);
    }
    ultimoCoche = { x: c.x, y: c.y };
    if (!camS.iniciada) camS.rumbo = rumbo;
    camS.rumbo = lerpAng(camS.rumbo, rumbo, 1 - Math.exp(-dt * 3));
    const fx = Math.cos(camS.rumbo), fy = Math.sin(camS.rumbo);
    let dist, alto, fov, delante;
    if (modo === "arriba") { dist = 22; alto = 42; fov = 50; delante = 12; }
    else { dist = 9 + Math.min(6, vel * 0.13); alto = 3.4 + Math.min(1.6, vel * 0.04); fov = 55 + Math.min(22, vel * 0.55); delante = 6 + vel * 0.15; }
    const objetivo = [c.x - fx * dist, c.y - fy * dist, alto], mira = [c.x + fx * delante, c.y + fy * delante, modo === "arriba" ? 0 : 0.9];
    const k = camS.iniciada ? 1 - Math.exp(-dt * 8) : 1;
    camS.x += (objetivo[0] - camS.x) * k; camS.y += (objetivo[1] - camS.y) * k; camS.z += (objetivo[2] - camS.z) * k;
    camS.tx += (mira[0] - camS.tx) * k; camS.ty += (mira[1] - camS.ty) * k; camS.tz += (mira[2] - camS.tz) * k;
    camS.fov += (fov - camS.fov) * (camS.iniciada ? 1 - Math.exp(-dt * 2) : 1);
    camS.iniciada = true;
    let ox = 0, oy = 0;
    if (sacudida > 0) { const s = sacudida * 0.8; ox = (Math.random() - 0.5) * s; oy = (Math.random() - 0.5) * s; }
    const V = M.mirar([camS.x + ox, camS.y + oy, camS.z], [camS.tx, camS.ty, camS.tz], [0, 0, 1]);
    VP = M.mul(M.persp(camS.fov * Math.PI / 180, w / h, 0.3, 5000), V);
  }

  // de un punto del mundo a la pantalla (para los textos ¡CRASH! / ¡META!)
  function aPantalla(x, y, z, w, h) {
    const p = [0, 1, 2, 3].map((r) => VP[r] * x + VP[4 + r] * y + VP[8 + r] * z + VP[12 + r]);
    if (p[3] <= 0.1) return null;
    return [(p[0] / p[3] * 0.5 + 0.5) * w, (1 - (p[1] / p[3] * 0.5 + 0.5)) * h];
  }

  function nuevaMarca(a, b) {                       // la llama marcasYHumo con cada tramo de rueda
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * 0.16, ny = dx / l * 0.16, z = 0.012;
    const p = [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]];
    let k = posMarca * FLOTANTES_MARCA;
    for (const i of [0, 1, 2, 0, 2, 3]) { datosMarcas.set([p[i][0], p[i][1], z, 0.09, 0.09, 0.1, 0.28], k); k += 7; }
    if (marcaSucia0 < 0 || posMarca < marcaSucia0) marcaSucia0 = posMarca;
    marcaSucia1 = Math.max(marcaSucia1, posMarca);
    posMarca = (posMarca + 1) % MAX_MARCAS; nMarcas = Math.min(MAX_MARCAS, nMarcas + 1);
  }

  // Calidad: "alta" = resolución completa y todo el paisaje; "baja" = menos píxeles y sin árboles ni grada,
  // por si algún ordenador va justo. Se recuerda en este navegador.
  let calidad = "alta";
  try { if (localStorage.getItem("celeritas-calidad") === "baja") calidad = "baja"; } catch (e) { /* sin almacenamiento */ }
  function ponerCalidad(q) { calidad = q; try { localStorage.setItem("celeritas-calidad", q); } catch (e) { /* nada */ } }

  function dibujar(c, dt, modo) {
    const dpr = calidad === "baja" ? 0.7 : Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    gl.viewport(0, 0, cv.width, cv.height);
    if (versionTex !== capaPista) { versionTex = capaPista; prepararPista(); }
    if (!cuadUnidad) {
      cuadUnidad = cuadTex([[-0.5, 0.5, 0, 0, 0], [0.5, 0.5, 0, 1, 0], [0.5, -0.5, 0, 1, 1], [-0.5, -0.5, 0, 0, 1]]);
      cuadFaro = cuadTex([[0, 0.5, 0, 0, 0], [1, 0.5, 0, 1, 0], [1, -0.5, 0, 1, 1], [0, -0.5, 0, 0, 1]]);
    }
    if (!c) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    camara3d(c, dt, w, h, modo);
    const fondo = [...colorNiebla(), 1];                                // el horizonte se funde con la niebla
    gl.clearColor(...fondo); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // cielo, montañas, suelo y circuito; después el paisaje
    if (!paisaje) return;
    dibujarFondo();
    dibujarPaisaje(calidad === "alta" ? Infinity : 4);     // en calidad baja, solo las vallas
    // marcas de neumático (permanentes): solo se sube a la tarjeta lo que ha cambiado
    gl.depthMask(false);
    if (nMarcas && bufMarcas) {
      gl.useProgram(progColor.p); comunes(progColor);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufMarcas);
      if (marcaSucia0 >= 0) {
        gl.bufferSubData(gl.ARRAY_BUFFER, marcaSucia0 * FLOTANTES_MARCA * 4,
          datosMarcas.subarray(marcaSucia0 * FLOTANTES_MARCA, (marcaSucia1 + 1) * FLOTANTES_MARCA));
        marcaSucia0 = marcaSucia1 = -1;
      }
      // cada píxel se pinta una sola vez (stencil): las marcas que se cruzan no se oscurecen más
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      colorAttrs(); gl.drawArrays(gl.TRIANGLES, 0, nMarcas * 6);
      gl.disable(gl.STENCIL_TEST);
    }
    // sombras suaves bajo el coche y los fantasmas, y la luz de los faros en el asfalto
    comunes(progTex);
    const sombra = (x, y, th, a) => dibujarTex(cuadUnidad, texSombra, M.mul(M.mul(M.tras(x + 0.25, y - 0.25, 0.015), M.rotZ(th)), escala(5.6, 2.7)), [1, 1, 1, a]);
    sombra(c.x, c.y, c.th, 0.9);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    for (const s of [1, -1]) {
      const m = M.mul(M.mul(M.tras(c.x, c.y, 0.02), M.rotZ(c.th)), M.mul(M.tras(2.1, 0.55 * s, 0), M.mul(M.rotZ(-0.05 * s), escala(18, 9))));
      dibujarTex(cuadFaro, texFaro, m, [1, 1, 1, 0.35], 1);
    }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(true);

    // obstáculos
    comunes(progLuz);
    const O = mallas.obs;
    for (const o of obstaculos3d) {
      const base = M.tras(o.x, o.y, 0);
      if (o.estilo === "cono") {
        const m = M.mul(base, escala(o.r / 0.42, o.r / 0.42, o.r / 0.42 * 1.2));
        dibujarMalla(O.base, m, [0.9, 0.35, 0.05, 1], 0.3); dibujarMalla(O.cono, m, [1, 0.42, 0.06, 1], 0.6);
        dibujarMalla(O.banda, m, [0.95, 0.95, 0.95, 1], 0.6);
      } else if (o.estilo === "roca") dibujarMalla(O.roca, M.mul(M.mul(base, M.rotZ(o.giro)), escala(o.r, o.r, o.r)), [0.42, 0.4, 0.44, 1], 0.1);
      else dibujarMalla(O.tronco, M.mul(M.mul(M.tras(o.x, o.y, o.r * 0.55), M.rotZ(o.giro)), escala(o.r * 1.1, 2.8 * o.r / 2.6, o.r * 1.1)), [0.45, 0.28, 0.15, 1], 0.1);
    }
    // el coche
    dibujarCoche3d(c);
    // fantasmas (transparentes, sin escribir profundidad)
    if (!repe && fantasmas.length) {
      gl.depthMask(false);
      const pos = (framesEp + fraccion) / 2, nf = fantasmas.length;
      fantasmas.forEach((g, k) => {
        const f = fantasmaEn(g, pos); if (!f) return;
        const d = Math.hypot(f.x - c.x, f.y - c.y);              // si está encima del coche, casi invisible
        const a = 0.26 * Math.min(1, Math.max(0, (d - 2) / 6));
        if (a > 0.01) dibujarCoche3d(f, colorFantasma(k), k === 0 ? a * 1.4 : a);
      });
      gl.depthMask(true);
    }
    // los ojos: rayos desde el coche hasta donde empieza el césped
    if (c.rayos && !repe) {
      const d = [];
      c.rayos.forEach((dist, i) => {
        const a = c.th + RAYOS[i] * Math.PI / 180, [r, g, b] = rgb(mezcla(COL.coral, COL.menta, dist / 40));
        d.push(c.x, c.y, 0.9, r, g, b, 0.0, c.x + Math.cos(a) * dist, c.y + Math.sin(a) * dist, 0.15, r, g, b, 0.85);
      });
      gl.useProgram(progColor.p); comunes(progColor); dinamico(new Float32Array(d)); colorAttrs(); gl.drawArrays(gl.LINES, 0, d.length / 7);
    }
    // humo y chispas (puntos que se agrandan y se desvanecen)
    gl.depthMask(false);
    const pts = [];
    humo = humo.filter((p) => (p.vida += dt) < p.max);
    for (const p of humo) {
      p.x += p.vx * dt; p.y += p.vy * dt; const t = p.vida / p.max;
      pts.push(p.x, p.y, 0.4 + t * 1.2, 0.86, 0.87, 0.9, 0.45 * (1 - t), (p.r + t * 3) * 2);
    }
    chispas = chispas.filter((p) => (p.vida += dt) < p.max);
    for (const p of chispas) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 2.5 * dt; p.vy *= 1 - 2.5 * dt;
      const [r, g, b] = rgb(p.col); pts.push(p.x, p.y, 0.3 + (1 - p.vida / p.max) * 1.5, r, g, b, 1 - p.vida / p.max, 0.35);
    }
    if (pts.length) {
      const pr = progPunto; gl.useProgram(pr.p); gl.uniformMatrix4fv(pr.u.uVP, false, VP); gl.uniform1f(pr.u.uAlto, cv.height / (2 * Math.tan(camS.fov * Math.PI / 360)));
      dinamico(new Float32Array(pts)); limpiar();
      gl.enableVertexAttribArray(pr.a.aPos); gl.vertexAttribPointer(pr.a.aPos, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(pr.a.aCol); gl.vertexAttribPointer(pr.a.aCol, 4, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(pr.a.aTam); gl.vertexAttribPointer(pr.a.aTam, 1, gl.FLOAT, false, 32, 28);
      gl.drawArrays(gl.POINTS, 0, pts.length / 8);
      gl.disableVertexAttribArray(pr.a.aCol); gl.disableVertexAttribArray(pr.a.aTam);
    }
    gl.depthMask(true);
  }
  function colorAttrs() {
    const pr = progColor; limpiar();
    gl.enableVertexAttribArray(pr.a.aPos); gl.vertexAttribPointer(pr.a.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(pr.a.aCol); gl.vertexAttribPointer(pr.a.aCol, 4, gl.FLOAT, false, 28, 12);
  }
  // niebla y cielo: un azul noche mezclado con el color del suelo de cada mapa
  function colorNiebla() { const s = rgb(suelo); return [0, 1, 2].map((i) => s[i] * 0.3 + [0.06, 0.075, 0.12][i] * 0.7); }
  function escala(x, y, z = 1) { return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; }
  function sol() { gl.useProgram(progLuz.p); const s = [-0.45, 0.35, 0.82], l = Math.hypot(...s); gl.uniform3f(progLuz.u.uSol, s[0] / l, s[1] / l, s[2] / l); }

  return {
    disponible, nuevaMarca, borrarMarcas, aPantalla,
    dibujar(c, dt, modo) { if (!disponible()) return false; sol(); dibujar(c, dt, modo); return true; },
    reiniciarCamara() { camS.iniciada = false; ultimoCoche = null; },
    lienzo: () => cv,
    calidad: () => calidad,
    ponerCalidad,
  };
})();
