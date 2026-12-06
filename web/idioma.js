// Idioma de la página: español o inglés. Se elige con el botón de abajo a la derecha y se recuerda en este
// navegador. La primera vez, si el navegador no está en español, sale en inglés.
// Todo se escribe en español en el código; aquí está su traducción al inglés.
"use strict";

let idioma = (() => {
  try { const g = localStorage.getItem("celeritas-idioma"); if (g === "es" || g === "en") return g; } catch (e) { /* nada */ }
  return (navigator.language || "es").toLowerCase().startsWith("es") ? "es" : "en";
})();

const INGLES = {
  // marcador, barra y botones
  "de la vuelta": "of the lap",
  "Metas": "Finishes",
  "Récord": "Record",
  "Sin mejorar": "No new record",
  "Tiempo activo": "Active time",
  "Volver al directo": "Back to live",
  "aprendiendo del intento…": "learning from the attempt…",
  "sin conexión…": "no connection…",
  "La generación del intento que está corriendo ahora": "The generation of the attempt running right now",
  "Antes de cruzar la meta: lo más lejos que ha llegado. Después: los puntos de su mejor vuelta":
    "Before it crosses the finish line: the furthest it has got. After that: the points of its best lap",
  "Vueltas completas seguidas sin batir el récord: un fallo vuelve a 0. Al llegar a 1000, pasa al siguiente mapa":
    "Full laps in a row without beating the record: any mistake resets it to 0. At 1000 it moves to the next map",
  "Si el 3D va lento en este ordenador, pon calidad baja": "If 3D is slow on this computer, switch to low quality",
  "Pincha para mover la cámara ahí": "Click to move the camera there",
  "Cámara: detrás del coche (3D)": "Camera: behind the car (3D)",
  "Cámara: desde arriba (3D)": "Camera: from above (3D)",
  "Cámara: plano 2D": "Camera: 2D map",
  "Cámara: plano 2D libre (arrastra)": "Camera: free 2D (drag)",
  "pisando hielo": "on ice",
  "pisando barro": "on mud",
  "en un charco": "in a puddle",
  "fuera de pista: sin puntos": "off track: no points",
  // finales de cada intento
  "¡CONTRA LA VALLA!": "INTO THE BARRIER!",
  "¡CRASH!": "CRASH!",
  "¡TROMPO!": "SPIN!",
  "¡MARCHA ATRÁS!": "WRONG WAY!",
  "¡PARADO!": "STOPPED!",
  "¡SIN AVANZAR!": "NO PROGRESS!",
  "¡TIEMPO!": "TIME!",
  "¡FIN!": "END!",
  "¡META!": "FINISH!",
  // paneles
  "Evolución": "Progress",
  "Mapas": "Maps",
  "Red neuronal": "Neural network",
  "Errores": "Mistakes",
  "Mejor marca": "Best result",
  "Largo del mapa": "Track length",
  "De dónde salen los puntos del récord": "Where the record's points come from",
  "Cada intento": "Each attempt",
  "meta": "finish",
  "choque": "crash",
  "Cada punto es una generación: hasta dónde llegó en la vuelta antes de chocar. Al principio todo está abajo; poco a poco sube.":
    "Each dot is a generation: how far round the lap it got before crashing. At first everything is at the bottom; little by little it climbs.",
  "Últimos logros": "Latest milestones",
  "Gen": "Gen",
  "Puntos": "Points",
  "Tiempo": "Time",
  "Recorrido": "Distance",
  "Vel. media": "Avg. speed",
  "Derrape": "Drift",
  "Los 100 mejores intentos de este mapa. Son también los fantasmas que corren con él, cada uno del color de su bolita. Primero van los que cruzan la meta, por puntos; después, los que llegaron más lejos.":
    "The 100 best attempts on this map. They are also the ghosts that race with it, each in the colour of its dot. Attempts that cross the finish line come first, by points; then the ones that got furthest.",
  "Izquierda: lo que siente y lo que ven sus 9 ojos. Centro: 128 neuronas. Derecha: qué decide hacer. Las líneas grises son las conexiones más fuertes; las de color, la señal que pasa por ellas en este instante (verde empuja, rojo frena; más gruesa, más fuerte).":
    "Left: what it senses and what its 9 eyes see. Middle: 128 neurons. Right: what it decides to do. Grey lines are the strongest connections; coloured ones are the signal flowing through them right now (green pushes, red holds back; thicker means stronger).",
  "Velocidad": "Speed",
  "Meta": "Finish",
  "Rapidez": "Pace",
  "meta ✓": "finish ✓",
  "Todavía no hay intentos en este mapa.": "No attempts on this map yet.",
  "Aún no hay intentos": "No attempts yet",
  "sin mejorar": "no new record",
  "▶ Ver récord": "▶ Watch record",
  // la red
  "Lo que siente (15)": "What it senses (15)",
  "Capa 1 (64)": "Layer 1 (64)",
  "Capa 2 (64)": "Layer 2 (64)",
  "Qué hace (9)": "What it does (9)",
  "Deslizar": "Slide",
  "Giro": "Yaw",
  "Ángulo": "Angle",
  "Volante": "Steering",
  "Dcha+gas": "R+gas", "Gas": "Gas", "Izq+gas": "L+gas", "Dcha": "Right", "Soltar": "Coast", "Izq": "Left",
  "Dcha+freno": "R+brake", "Freno": "Brake", "Izq+freno": "L+brake",
};

const MAPAS_EN = { "Pradera": "Meadow", "Laguna": "Lagoon", "Dunas": "Dunes", "Colinas": "Hills", "Bahía": "Bay",
  "Volcán": "Volcano", "Cañón": "Canyon", "Glaciar": "Glacier", "Selva": "Jungle", "Tormenta": "Storm" };

const tx = (s) => idioma === "en" ? (INGLES[s] ?? s.replace(/^Ojo /, "Eye ")) : s;      // un texto fijo
const ei = (es, en) => idioma === "en" ? en : es;                                       // un texto con datos dentro
const nombreMapa = (n) => idioma === "en" ? (MAPAS_EN[n] || n) : n;

// Los logros los escribe el servidor en español; en inglés se traducen aquí, frase a frase
function traducirHito(s) {
  if (idioma !== "en") return s;
  const M = (n) => nombreMapa(n);
  const reglas = [
    [/^Primer día: no sabe acelerar, ni que existe una carretera\.$/, () => "Day one: it can't accelerate and doesn't know there's a road."],
    [/^(.+): ¡nuevo récord, (\d+) puntos!$/, (m) => `${M(m[1])}: new record, ${m[2]} points!`],
    [/^(.+): llega al (\d+)% de la vuelta\.$/, (m) => `${M(m[1])}: reaches ${m[2]}% of the lap.`],
    [/^(.+): ¡cruza la meta por primera vez!$/, (m) => `${M(m[1])}: crosses the finish line for the first time!`],
    [/^(.+): ¡cruza la meta derrapando!$/, (m) => `${M(m[1])}: crosses the finish line drifting!`],
    [/^Primer derrape de (\d+) segundos? seguidos?\.$/, (m) => `First drift of ${m[1]} second${m[1] === "1" ? "" : "s"} in a row.`],
    [/^([\d.]+) errores: cada uno le ha enseñado algo\.$/, (m) => `${m[1].replace(/\./g, ",")} mistakes: each one taught it something.`],
    [/^¡(.+) superado con (\d+) puntos! Ahora (.+): ruta y retos nuevos\.$/, (m) => `${M(m[1])} cleared with ${m[2]} points! Now ${M(m[3])}: new route and challenges.`],
    [/^¡Los 10 mapas superados! Sigue practicando en el último\.$/, () => "All 10 maps cleared! It keeps practising on the last one."],
    [/^Cerebro nuevo: lo ha olvidado todo\. Vuelta a empezar\.$/, () => "New brain: it has forgotten everything. Starting over."],
  ];
  for (const [re, f] of reglas) { const m = s.match(re); if (m) return f(m); }
  return s;
}

// Los textos fijos de la página llevan data-i18n (su texto) o data-i18n-title (su título).
// El español original se guarda la primera vez, para poder volver a él.
function traducirPagina() {
  document.documentElement.lang = idioma;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    if (el.dataset.es === undefined) el.dataset.es = el.textContent.trim();
    el.textContent = tx(el.dataset.es);
  }
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    if (el.dataset.esTitulo === undefined) el.dataset.esTitulo = el.title;
    el.title = tx(el.dataset.esTitulo);
  }
  const b = document.getElementById("btn-idioma");
  if (b) { b.textContent = idioma === "en" ? "Español" : "English"; b.title = idioma === "en" ? "Cambiar a español" : "Switch to English"; }
}
