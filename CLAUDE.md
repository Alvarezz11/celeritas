# Celeritas: contexto del proyecto

*Celeritas* ("velocidad" en latín) es una IA que aprende sola a derrapar en un
circuito 2D. Funciona en una **Raspberry Pi 5**, y se ve en directo desde el
navegador del PC o el móvil.

## Para quién es y qué busca

- El autor quiere **aprender cómo funcionan las redes neuronales** viendo una
  sola cosa que aprende y mejora delante de él, en tiempo real.
- Quiere ver **un solo coche que aprende delante de él**: nada de coches ocultos
  entrenando aparte. Cada intento (hasta que choca o cruza la meta) es una generación.
- Le gusta lo **minimalista y visual**: pantalla completa, pocos botones, **tono oscuro**
  (desde la ronda 3), coche a **escala real** (4,5 × 1,9 m) en una carretera mucho más ancha.
- Quiere que sea **muy difícil**: que la IA tarde **meses** en dominar los mapas, y que cada
  mapa se sienta como un gran reto nuevo. **No quiere que se simule antes** para prever cuánto
  tardará: tiene que verlo aprender desde cero. Así que **no hacer pruebas de aprendizaje**
  para estimar tiempos (sí se puede comprobar que el código no falla).
- Prefiere lo **visual y en directo** a los paneles de datos, y las ideas
  **poco típicas**. Descartó proyectos que mezclaban demasiadas cosas (una
  economía con muchos agentes, bots de bolsa): **mantener el proyecto sencillo y centrado**.
- Idioma: **español** (trato informal de tú). El código, los comentarios y la
  interfaz también están en español.
- Explicar las cosas con claridad y sin jerga innecesaria. Cuando algo no se
  ha probado en la Pi real, decirlo.

## Reglas del proyecto

- **Solo NumPy** como dependencia. Nada de PyTorch ni TensorFlow: la red y el
  aprendizaje están escritos a mano para poder leer cada línea.
- Servidor web con la **librería estándar** (`http.server`); la web es HTML +
  JavaScript + canvas, sin librerías externas ni internet.
- **Cuidar la microSD**: guardar el cerebro como mucho cada 10 minutos y al salir;
  el historial vive en memoria RAM.
- Python usa **un solo núcleo**, y conviene que siga así (la Pi va holgada).
  `OPENBLAS_NUM_THREADS=1`, porque con redes pequeñas un hilo es más rápido.
- Nombres de variables y funciones en español, comentarios que expliquen el *porqué*.
- Antes de cambiar la física o la recompensa, comprobar que el código funciona, pero **sin
  simular el aprendizaje para predecir tiempos** (lo pidió el autor en la ronda 3).

## Archivos

| Archivo | Qué hace |
|---|---|
| `fisica.py` | Circuitos (`Circuito`) y coches vectorizados (`Coches`): física del derrape, sensores, puntos y fin del intento |
| `cerebro.py` | Red neuronal y aprendizaje PPO en NumPy (`Cerebro`) |
| `servidor.py` | Clase `Escuela`: hilo de entrenamiento, hilo de exhibición en tiempo real, diario de logros, fantasmas y API web |
| `web/index.html`, `web/estilo.css`, `web/app.js` | Interfaz: circuito en canvas 2D, gráficas, red neuronal y controles |
| `web/tres.js` | Vista 3D con WebGL escrito a mano |
| `Dockerfile`, `docker-compose.yml` | Cómo corre en la Pi (volumen `./datos`, 1 CPU) |
| `datos/cerebro.npz` | Cerebro guardado (se crea solo) |

Para arrancar: `python3 servidor.py [puerto]` (por defecto 8000) y abrir `http://IP-DE-LA-PI:8000`.

## La física (`fisica.py`)

Es un modelo de derrape tipo arcade, con `DT = 1/30` s:

- El coche tiene posición, orientación `th`, velocidad `(vx, vy)`, giro `w` y `volante`.
- En cada paso, la velocidad se separa en **frontal** (`vf`) y **lateral** (`vl`)
  respecto al morro del coche.
- **Agarre**: la velocidad lateral se amortigua con `exp(-agarre·DT)`.
  `AGARRE = 10` normalmente y `AGARRE_DERRAPE = 1.7` cuando desliza.
- **Pierde agarre** si `|vl| > UMBRAL_DESLIZ` (3,5 m/s), con el freno de mano, o
  si ya deslizaba y sigue acelerando con `|vl| > 1.5`.
- **Volante progresivo**: gira como mucho 4 unidades/s, de tope a tope en medio segundo.
  Se añadió para evitar volantazos constantes.
- **Giro objetivo**: `w = volante · eficacia(vel) · (3.0 si desliza, 2.2 si no)`.
  `w` lo sigue con un factor de 8/s.
- **Motor y velocidad**: `ACEL = 13` m/s² y `VMAX = 42` m/s. Ir de lado frena un poco.
- **De dónde sale el ángulo de derrape**: la velocidad se reconstruye respecto al morro
  *anterior* y luego el coche gira, así que el ángulo aparece solo.
- **Mapas** (ronda 3, más difíciles): 10 en `CIRCUITOS` (`MAPAS` da el orden), cada uno `(puntos, ancho)`. Son curvas
  polares (radio que sube y baja con unos armónicos al dar la vuelta), así **nunca se cruzan**,
  suavizadas con Catmull-Rom y remuestreadas cada ~1 m. Van de más fácil a más difícil:
  Pradera (óvalo, 12 m de ancho, ~720 m) hasta Tormenta (6,6 m de ancho, ~1,8 km, curvas de
  radio ~6 m). El coche mide 4,5 × 1,9 m. Se generaron con un script aparte buscando semillas que cumplieran radio mínimo
  y separación entre tramos; aquí solo quedan los puntos. La salida está en el tramo más recto.
- **Mapa de asfalto**: `Circuito._pintar_mapa` hace una rejilla de 0,5 m con True donde hay
  pista; `asfalto(x, y)` la consulta. Lo usan los rayos de los ojos.

### Retos de cada mapa (`RETOS`, `SUELOS`)

Cada mapa (menos Pradera) trae **obstáculos** y **suelos especiales**, colocados con una
semilla fija (`numero·97`), nunca en los primeros 60 m ni en los últimos 30 m:

- **Obstáculos** (conos, rocas o troncos según el mapa, radio 0,7-1,3 m, separados ≥30 m):
  se recortan del mapa de asfalto, así que **los ojos los ven** como si fueran césped. Tocarlos
  (distancia < r + 1 m) cuenta como salirse.
- **Suelos** (tramos de 25-55 m, todo el ancho): `hielo` (agarre ×0,3), `barro` (motor ×0,4,
  mucho roce) y `charco` (agarre ×0,45). **Los ojos no los ven**: tiene que aprender dónde están
  a base de pasar por ellos. `tipo_suelo(x, y)` los consulta y `paso()` multiplica agarre,
  motor y roce.
- De Laguna (2 obstáculos, 3 charcos) a Tormenta (16 obstáculos, charcos, hielo y barro).
- Tiempo máximo del intento: 6000 pasos (200 s), porque los mapas son más largos.

### Acciones (9)

Son combinaciones de `giro ∈ {-1, 0, 1}` × {gas, soltar, freno de mano}.
Un giro negativo es **a la derecha** (los ángulos van en sentido antihorario).
Los nombres para la web están en `NOMBRES_ACCIONES`.

### Entradas de la red (15)

Velocidad frontal/30, deslizamiento lateral/15, giro/3, ángulo de derrape/(π/2), volante,
tiempo derrapando/4 (máx. 1), y **9 ojos**: rayos a −90, −55, −30, −12, 0, 12, 30, 55 y 90°
respecto al morro que miden a cuántos metros empieza el césped (pasos de 1,5 m, hasta
`ALCANCE` = 100 m, divididos entre 100).

**A propósito, el coche no sabe nada de la carretera**: ni su posición en la pista, ni
hacia dónde va la curva, ni que tiene que seguirla. Solo ve asfalto/no asfalto. Que
salirse le mata lo aprende estrellándose (antes recibía posición, orientación y curva
por delante, y aprendía demasiado rápido).

### Puntos, recompensa y fin del intento

- **`v_pista`**: la velocidad proyectada sobre la dirección de la pista (lo que le acerca a la meta).
  Desde la ronda 5 **todos los puntos usan `v_pista`, no la velocidad total**, para que zigzaguear no compense.
- **Cuándo derrapa**: `v_pista` > 8 m/s y ángulo entre 10° y 75°.
- **Combo**: `1 + min(tiempo_derrapando, 4)/2`, de ×1 a ×3.
- **Puntos por paso**: `0.4 · (v_pista/20)² · clip(ángulo/30°, 0, 1.5) · combo`. Por metro de pista
  eso es proporcional a `v_pista`: el doble de rápido, el doble de puntos en la misma vuelta.
  En pantalla se muestran ×10.
- **Meta**: el intento es **una vuelta**. Sale parado desde la línea (siempre la misma
  salida, también en práctica) y al cruzarla otra vez gana `META_PREMIO` = 100, más
  `META_DERRAPANDO` = 100 si la cruza derrapando (en pantalla ×10). Ahí termina el intento.
- **Velocidad**: además, `PUNTOS_VELOCIDAD · (v_pista/20)²` por paso si avanza (0,05: poco).
- **Rapidez** (ronda 9): al cruzar la meta, `META_RAPIDEZ · clip(v_media/20, 0, 2,5)` con `v_media` =
  metros de la vuelta / segundos. 300 a 20 m/s de media: ~15 % de una vuelta buena derrapando.
  El objetivo: cruzar la meta con la máxima puntuación, y cuanto menos tarde, mejor.
- **Recompensa**: `COEF_AVANCE · avance + puntos + premio_meta − 10 · choque`, con
  `COEF_AVANCE = 0`: no se premia avanzar, solo derrapar, ir rápido y cruzar la meta.
- **El intento termina** si cruza la meta, se sale de la pista, hace un trompo (más de 110°), va
  marcha atrás (cruzar la meta al revés: 4 m detrás de la salida), se queda atascado (2 s por debajo de 2,5 m/s, con 1,5 s de margen
  al arrancar) o se acaba el tiempo (6000 pasos, 200 s).
- `motivo`: 1 guardarraíl, 2 trompo, 3 meta al revés, 4 tiempo, 5 meta, 6 parado, 7 obstáculo, 8 sin avanzar.

### Historia de la recompensa (importante para no repetir errores)

1. **El avance se medía en saltos de 1 m** (el índice de la pista), así que muchos pasos
   contaban como "sin avance" y el combo se reiniciaba. Se cambió por el avance
   continuo (la velocidad proyectada sobre la tangente de la pista).
2. **Trampa de las eses**: la IA zigzagueaba por las rectas a unos 50 km/h para sumar
   ángulo. Se arregló con el combo, la velocidad al cuadrado y más peso al avance.
3. **Fase de solo correr**: con el volante progresivo primero aprende a ir rápido
   (unos 96 km/h, derrapando el 15% del tiempo). Con unas 1000 generaciones pasa
   a derrapar el ~73% del tiempo, a unos 77 km/h, con derrapes de hasta 8-9 s.
4. **Desde cero de verdad** (diciembre 2026): ojos en vez de datos de la pista, salida fija
   parado, una vuelta por intento y `COEF_AVANCE = 0`. Probado sin web (con 16 coches, en un PC
   de la nube, ~27.000 pasos/s): en los tres circuitos la prueba sin azar cruza la meta por
   primera vez hacia la gen 200-250, y hacia la gen 2500-3000 la práctica cruza la meta en
   ~30-60% de los intentos, derrapando ~70% del tiempo a 65-80 km/h. Con `COEF_AVANCE`
   0,05 o 0,15 aprende parecido, así que no hace falta.
5. **Un solo coche en tiempo real** (diciembre 2026): sin coches ocultos. Aprende después de
   cada intento con los últimos 2048 pasos (lr 1e-3, 4 épocas, minilotes de 256). Se añadió
   `PUNTOS_VELOCIDAD`. Simulado sin web (contando pasos como tiempo real a 30/s): Pradera
   1.ª meta a los 24 min y 100 metas en ~2,1 h; Laguna 2,2 h, Dunas 1,9 h, Colinas 1,4 h,
   Bahía 3,3 h, Volcán 2,5 h, Cañón 2,9 h, Glaciar 2,9 h, Selva 3,7 h, Tormenta 3,0 h: unas 26 h
   en total. En los siguientes la 1.ª meta llega en 1-5 min porque arrastra lo aprendido.
6. **Ronda 3, que tarde meses** (diciembre 2026): al autor le parecía demasiado rápido. Se
   bajó el lr a 2e-4, los mapas son más estrechos, largos y cerrados, se añadieron obstáculos
   y suelos, y para pasar de mapa ya no valen 100 metas: hacen falta **1000 metas seguidas sin
   batir el récord**. Por petición del autor **no se ha simulado**: no se sabe cuánto tardará.
7. **Contra el zigzag, de verdad** (ronda 5): con la velocidad total, ir haciendo eses por una recta
   daba más puntos por metro de pista (la parte lateral de la velocidad también sumaba, ~1/cos del
   ángulo con la pista). Ahora los puntos usan `v_pista`. Lo que quiere el autor: llegar a la meta con
   la máxima puntuación, y que derrapar rápido sea lo que más suma, sin eses lentas en las rectas.

## El cerebro (`cerebro.py`)

- Red de **15 → 64 → 64 → 9 acciones + 1 valor**, con tanh, y retropropagación
  escrita a mano.
- **PPO**: GAE con γ = 0,99 y λ = 0,95, recorte de 0,2, entropía de 0,01, Adam con
  lr = 2e-4 (lo fija `Escuela.LR`), recorte del gradiente a 0,5, 4 épocas y minilotes de 1024.
- `aprender(lote, v_final)` recibe tuplas `(obs, acción, logp, valor, recompensa, fin)`
  por paso, y tiene en cuenta cuándo termina cada intento.
- La "curiosidad" que se ve en la web es la entropía media de la política.
- `p0` guarda los pesos de nacimiento (W1, W2, Wp) y se guardan en el `.npz` como `n_*`.
  `/api/red` manda `W − W0`: la web dibuja solo lo aprendido.

## El servidor (`servidor.py`)

Clase `Escuela` con **un solo hilo de conducción** (`bucle`) y el servidor HTTP:

- **Un coche, en tiempo real** (30 pasos/s, sin velocidades ×2 ni ×4). Siempre conduce
  sorteando acciones (como entrena): no hay modo "lo mejor que sabe".
- **Una generación = un intento**: dura hasta que choca, se queda atascado, cruza la meta o
  se acaba el tiempo. Al acabar, bajo el `lock`, llama a `cerebro.aprender` con los últimos
  `MEMORIA` = 2048 pasos (de este intento y anteriores), pausa ~0,6 s para que se vea el
  choque (`pensando` en la web) y sale otra vez.
- **Mapas**: `progreso[i]` guarda metas, intentos, mejor marca y su generación, `sin_mejorar`
  y en qué generación se superó. Cada meta que no bate el récord suma 1 a `sin_mejorar`; batirlo
  lo pone a 0, y **cualquier intento que no llega a la meta también** (ronda 10: tienen que ser 1000
  seguidas). Al cargar un `progreso.json` sin `"version": 10` se pone a 0 en los mapas no superados. Con `VUELTAS_SIN_MEJORAR` = 1000 se da el mapa por dominado y pasa al siguiente,
  con el mismo cerebro. En el último se queda.
- **Repeticiones**: cada vez que bate el récord de un mapa guarda esa vuelta entera
  (`[x, y, th, desliza, puntos, vel]` por fotograma) en `datos/repeticiones.json`. La web la
  puede reproducir ("▶ Ver récord" en Mapas), también de mapas ya superados.
- **Top 25 y fantasmas** (ronda 10, ampliado a 25 en la ronda 12): `P["top"]` guarda los `N_TOP` = 25 mejores intentos de cada mapa
  (gen, puntos, meta, tiempo, metros, vel, derrape). Orden `_orden`: primero los que cruzan la meta, por
  puntos; después, por metros. Esos 10 son los fantasmas (`self.fantasmas`, del mejor al peor, 1 de cada 2
  fotogramas), guardados en `datos/fantasmas.json` solo cuando cambian. Al actualizar desde una versión sin
  ranking, `_sembrar_top` mete el récord que ya había (con su repetición).
- **Choques**: posición de cada error del mapa actual, para las cruces.
- **Guardar** (ronda 10, guardado seguro): `datos/cerebro.npz` + `datos/progreso.json` (mapa, progreso,
  errores, diario) + `datos/historial.json` (últimos 4000 intentos, para que la gráfica sobreviva a un
  reinicio) + `datos/repeticiones.json` (solo si hay récord nuevo), cada 10 min y al salir. SIGTERM
  (`docker stop`) también guarda. Todo pasa por `escribir_seguro`: escribe `ruta.tmp`, `fsync` y
  `os.replace` (atómico), así un corte de luz nunca deja un archivo a medias.
- **Copia del día**: en el primer guardado de cada día copia esos archivos a `datos/copias/AAAA-MM-DD/`
  y deja solo las `DIAS_DE_COPIAS` = 7 últimas. Para volver atrás: parar, copiar los archivos de una
  copia a `datos/` y arrancar.
- **Récord**: además de puntos y generación guarda `tiempo_mejor` (segundos de la vuelta) y `desglose`
  `[derrape, velocidad, meta, rapidez]` en puntos de pantalla (lo acumula `Coches.desglose` en `fisica.py`).
- No hay botones: `POST /api/control` solo acepta `guardar` y `reiniciar` (para usarlo a mano).

### API

| Ruta | Qué devuelve |
|---|---|
| `GET /api/frames?desde=N` | Fotogramas nuevos (`gen`, `ia`, y `fin` con el motivo en el último del intento) |
| `GET /api/estado` | Generación, mapa, metas, `sin_mejorar`/`objetivo`, mejor marca, su gen, `tiempo_mejor` y `desglose`, errores, horas, `pensando`, diario, activaciones de la red y sistema |
| `GET /api/historial` | Un punto por intento del mapa actual (pts, % de vuelta, meta, vel, % derrapando) |
| `GET /api/pista?mapa=N` | Geometría de un mapa (centro, bordes, salida, `numero`, obstáculos y zonas) |
| `GET /api/mapas` | Los 10 mapas: forma, retos, progreso y si hay repetición |
| `GET /api/repeticion?mapa=N` | La vuelta récord de ese mapa |
| `GET /api/choques?desde=N` | Errores nuevos `[seq, x, y, gen]` |
| `GET /api/fantasmas` | Los 25 mejores intentos del mapa (recorrido), del mejor al peor |
| `GET /api/red` | Los pesos reales W1, W2 y Wp (la web dibuja las conexiones y la señal que pasa) |

## La web (`web/app.js`)

Oscura y minimalista, a pantalla completa. **Solo un botón: la cámara.**

- **Escala real y fija** (ronda 4): `ESCALA` = 9 px por metro en pantalla, igual en las dos cámaras
  (el autor no quiere que cambie el zoom). El coche mide 4,5 × 1,9 m (~40 px) y la carretera 6,6-12 m.
  Cámaras: **sigue al coche** (por defecto) o **libre** (se arrastra con el ratón o el dedo). El
  **minimapa** (abajo a la izquierda) enseña siempre el circuito entero con el trozo que se ve;
  pinchar en él lleva la cámara ahí. Las capas del circuito van a `S` = 8 px/m.
- Las cruces de error no son una capa: se guardan en `errores` y se dibujan solo las que se ven.
- `dibujar()` envuelve cada fotograma en try/catch: un error de dibujo no puede congelar la
  animación (pasó con el minimapa oculto y un radio negativo al pulsar la cámara varias veces).
- **Pista**: fondo oscuro por mapa (`SUELOS`), asfalto gris oscuro, zonas de hielo/barro/charco
  pintadas y obstáculos dibujados (conos, rocas, troncos).
- **Arriba a la izquierda**: puntos (grande), km/h, % de la vuelta, derrape y el suelo que pisa.
- **Arriba al centro**: generación, metas, récord, "sin mejorar X/1000" con barrita, mapa N/10 con
  su largo, temperatura y CPU. El **récord** antes de la 1.ª meta son los metros más lejos que ha
  llegado (`lejos` en el progreso); después, los puntos de su mejor vuelta.
- **Abajo al centro**: "Tiempo activo" en días, horas, minutos y segundos. Es tiempo real del
  servidor (`t_vivo`, incluidas las pausas para aprender), y la web lo cuenta segundo a segundo.
- **Desplegables** pequeños (190 px) cerrados y grandes al abrirlos (Evolución 460 px, Mapas 420 px,
  Red neuronal hasta 720 px de ancho y 560 de alto): al autor no le importa que tapen el circuito.
  Se redibujan al abrirse y cuando cambia el tamaño del panel (antes se pintaban con el tamaño viejo y salían cortados).
- El **récord** siempre va con la generación que lo hizo (`gen_lejos` para los metros, `gen_mejor` para los puntos).
- **Derecha, desplegables**: Evolución (anillo sin mejorar/1000, errores, récord con su gen,
  tiempo activa, un punto por intento, logros), Mapas (los 10 con miniatura, récord, metas y
  "▶ Ver récord") y Red neuronal (`W − W0`).
- **Coche de drift** (ronda 6, menos "indie"): inspirado en un S15 tuneado, sin marcas. La carrocería
  (rojo caramelo con degradados de volumen, capó de carbono con toma de aire, techo negro, lunas con
  reflejo, alerón GT) se pinta una vez en `spriteCoche` a 48 px/m y luego solo se gira. Cada fotograma:
  sombra desenfocada desplazada (sol arriba a la izquierda), haces de los faros sobre el asfalto,
  ruedas con llanta cromada que asoman y giran, suspensión suavizada (`pose`: balanceo al derrapar,
  cabeceo al frenar/acelerar), brillo que se mueve con el balanceo, luces de freno y petardeo del escape.
- **Pista**: suelo y asfalto con grano (`texturaRuido`), pianos rojos y blancos en curvas cerradas
  (`pianos`), rodadura más oscura por el centro, meta a cuadros blanco y negro.
- **Red neuronal**: `/api/red` manda los pesos reales. Se dibujan las conexiones más fuertes en gris
  tenue y, encima, la señal de cada una en ese instante (peso × activación de origen).
- **Fantasmas**: los 10 últimos intentos como siluetas de colores con brillo.
- **Repetición**: al ver un récord se oculta el coche en directo y se reproduce la vuelta
  guardada; un cartel arriba permite salir.
- **Interpolación** entre fotogramas (30/s) para ir a los fps de la pantalla.

### Vista 3D (`web/tres.js`, ronda 7)

WebGL 1 escrito a mano, sin librerías. Cámaras (botón): **plano 2D (por defecto, lo pidió el autor)** →
**detrás del coche (3D)** → **desde arriba (3D)** (y "2D libre" al arrastrar). El render lo hace el navegador del
que mira, no la Pi.

- El circuito es **geometría** (`construirPiso`, ronda 8): asfalto, líneas blancas, arcén de tierra,
  pianos donde la curvatura > 1/32, discontinua, zonas y meta, con un grano de detalle (`texturaGrano`,
  ruido que se repite a dos escalas). Se dibuja sin profundidad y en orden (todo está en z = 0).
- **Paisaje** por mapa (`PAISAJES`, `construirPaisaje`, semilla fija): árboles (redondos, pinos, nevados),
  rocas, anillo de montañas lejanas con cumbres, grada con público junto a la meta y arco de meta.
  Todo se junta en pocas mallas grandes (`poner`) para que sean pocos dibujos.
- Cielo: cúpula con degradado del color de la niebla a azul noche. La pintura refleja el cielo.
- Coche 3D hecho con piezas (`Malla`: hexaedros, lofts del contorno 2D, cilindros): carrocería roja
  brillante, capó de carbono, lunas, techo, alerón GT, faros, pilotos que se encienden al frenar,
  ruedas con llanta de 6 radios que giran y ruedan. Balanceo y cabeceo con `pose` (compartida con 2D).
- Sombra difusa, haces de faros en el suelo, marcas de neumático en 3D (`nuevaMarca`), humo y
  chispas como puntos, rayos de los ojos como líneas, obstáculos 3D (conos, rocas, troncos).
- Cámara de persecución: sigue el rumbo del MOVIMIENTO (al derrapar se ve el coche de lado),
  se aleja, sube y abre el ángulo con la velocidad para que se note.
- Fantasmas: solo la carrocería, transparente, y se desvanecen si están encima del coche.
- Iluminación por las dos caras en el shader (no hace falta cuidar el orden de los vértices).
- Si no hay WebGL, vuelve sola al plano 2D.

**Reproducción fluida**: `avanzarCola` va a 30 fotogramas/s constantes con ~6 de colchón y una
corrección de como mucho ±8 %. Antes la velocidad cambiaba con lo que hubiera en la cola y daba tirones.

## Seguridad y publicación (ronda 9)

Se publica en `celeritas.bivik.es` con un **túnel de Cloudflare** (servicio `tunel` del compose, perfil
`publico`, token en `.env`, nunca en el zip). Pasos en `PUBLICAR.md`. Reglas:

- **Prioridad: no comprometer la Pi.** Nada de abrir puertos del router.
- Web **solo lectura**: `POST /api/control` solo desde 127.0.0.1 dentro del contenedor y sin
  `Cf-Connecting-Ip`. Otros métodos dan 501.
- `Limitador` (cubo de fichas por IP, 40/s, ráfaga 80; IP real de `Cf-Connecting-Ip`), `Servidor` con
  máximo 48 peticiones a la vez, `timeout` 15 s, rutas de más de 300 caracteres → 414, parámetros
  malos → 400, cabeceras de seguridad con CSP estricta (`CABECERAS_SEGURIDAD`), solo se sirven
  .html/.js/.css de `web/` (con `realpath`).
- Contenedor: usuario 1000, `read_only`, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges`,
  512 MB, 1 CPU, 64 procesos, registros limitados, NumPy con versión fija, `HEALTHCHECK`.
- Si se cambia la web y se añade algo de fuera (fuentes, imágenes externas), hay que tocar la CSP.
- `cloudflared` con versión fija (`2026.12.0`), nunca `latest`. Regla de límite de visitas en Cloudflare
  (500 peticiones / 10 s por IP) explicada en `PUBLICAR.md`.

## Ronda 10 (versión final)

- Guardado seguro, copia diaria (7 días), historial guardado, `cloudflared` fijo, regla de Cloudflare.
- Récord con tiempo de vuelta ("5.678 pts · 48,2 s · gen 1.234") y panel "De dónde salen los puntos del
  récord" en Evolución (barras de derrape, velocidad, meta y rapidez).
- Botón "Calidad 3D: alta/baja" (solo en vistas 3D; baja = 0,7 de resolución y sin árboles ni grada;
  se recuerda en `localStorage`).
- `META_RAPIDEZ` se deja en 300 a propósito: el desglose sirve para ajustarlo con datos reales de la Pi.
  Si la rapidez pasa de ~25 % del récord, bajarlo; si no llega al 10 %, subirlo.
- Fantasmas = los 25 mejores del mapa y panel "Top 25" (el autor primero eligió 10 y luego pidió 25).
- Las 1000 vueltas sin mejorar tienen que ser seguidas: un fallo pone la cuenta a 0.
- Final de cada intento con su motivo: ¡CRASH! (1, se sale o choca), ¡TROMPO! (2), ¡MARCHA ATRÁS! (3),
  ¡PARADO! (6, antes era 3) y ¡TIEMPO! (4). Antes todo lo que no era meta decía ¡CRASH!.
- Circuito con detalle (`trazado()` en `app.js`, usado en 2D y 3D): pianos y línea blanca DENTRO del asfalto
  (antes estaban por fuera y el coche "chocaba" pisándolos), grava por fuera de las curvas muy cerradas,
  guardarraíl a `VALLA` = 4 m del borde (se quita donde chocaría con otro tramo o por dentro de curvas muy
  cerradas), muros de neumáticos por fuera de las curvas muy cerradas y cajones de salida. Todo es decoración:
  la física no cambia (el intento acaba cuando el CENTRO del coche sale del asfalto) y el progreso se conserva.
- Motivo 7 = choca con un obstáculo (¡CRASH!); motivo 1 = llega al guardarraíl (¡CONTRA LA VALLA!).
- **Fuera del asfalto ya no muere** (ronda 11, a petición del autor): puede pisar la escapatoria hasta el
  guardarraíl (`VALLA` = 4 m más allá del borde, igual en `fisica.py` y `app.js`). Mientras está fuera no
  puntúa nada (ni derrape ni velocidad), resta `CASTIGO_FUERA` = 0,1 por paso en la recompensa (no en los
  puntos de pantalla), no puede cruzar la meta y la búsqueda de su posición se limita a ±3 m para que no
  pueda atajar por la hierba. Sus ojos fuera del asfalto ven 0 en todos los rayos.
- **Contador de derrape con respiro**: si el derrape sale un instante del rango (ángulo 10-75°, más de 8 m/s
  hacia la meta) el tiempo se mantiene hasta `PAUSA_DERRAPE` = 0,3 s (sin sumar puntos); cambiar de lado
  lo reinicia siempre (así el zigzag sigue sin dar combo). Antes se cortaba en cuanto salía del rango.
- Ojos con más alcance: `ALCANCE` = 100 m (antes 60). Cambia lo que significa cada rayo (se divide entre
  ALCANCE), así que un cerebro entrenado con 60 m no vale: se cambió al empezar de cero (ronda 11).
- Semilla de azar aleatoria en cada arranque (`os.urandom`), escrita en el registro (`docker logs celeritas`).
  Antes era siempre 0 y cada arranque desde cero repetía exactamente los mismos intentos.
- Limpieza: fuera la copia de pesos iniciales (`p0`) de `cerebro.py`; los `cerebro.npz` viejos cargan igual.

## Cómo comprobar que aprende (sin la web)

> Desde la ronda 3 el autor **no quiere** que se use esto para prever tiempos. Queda como
> referencia por si algún cambio rompe el aprendizaje del todo.

Hay que escribir un script que haga lo mismo que `Escuela.bucle` sin dormir: un coche,
`cer.actuar → coche.paso`, y al acabar cada intento `cer.aprender(memoria[-2048:], 0, epocas=4,
minilote=256)`. Contar los pasos y dividir entre 30 da el tiempo real equivalente. Mirar:

- generaciones y minutos reales hasta la 1.ª meta y hasta 100 metas en cada mapa,
- % de la vuelta medio de los últimos 100 intentos,
- % del tiempo derrapando y velocidad media,
- por qué terminan los intentos.

**Referencia**: en un PC de la nube un coche simula ~3.000 pasos/s (100 veces el tiempo real).

## Ideas pendientes

- Probar cómo cambia el estilo de conducción al tocar `AGARRE_DERRAPE` o `UMBRAL_DESLIZ`.
- Circuitos propios, o una pista nueva en cada intento para que generalice.
- Dibujar la pista con el ratón mientras conduce.
- Apuntar aquí lo que tarde de verdad en la Pi en superar cada mapa.

## Ronda 12
- **Recarga sola**: `/api/frames` devuelve `arranque` (`ARRANQUE`, la hora de arranque del servidor). Si cambia, la página
  se recarga sola (antes, tras reiniciar el contenedor, se quedaba congelada porque su `ultimoSeq` era viejo).
- **Panel**: el `#panel` lleva padding para que las sombras de las tarjetas no se recorten en un recuadro oscuro.
- **Parrilla**: las casillas de salida siguen la línea central (no se salen en curva).
- **Marcas de neumático permanentes** (lo pidió el autor): en 2D ya no se desvanecen; en 3D van en un anillo fijo
  de `MAX_MARCAS` = 40000 tramos en la tarjeta gráfica (solo se sube lo nuevo con `bufferSubData`). Se borran al
  cambiar de mapa o recargar la página (son del navegador, no se guardan en el servidor).
- **Top 25**: `N_TOP` = `N_FANTASMAS` = 25.
- **Marcas suaves** (el autor las quería "más leves y gris flojo"): en 2D se pintan opacas en `capaMarcas` y la capa
  se dibuja con `globalAlpha` 0.28; en 3D, gris 0.09 con alfa 0.28 y stencil para que cada píxel se pinte una vez.
  Así, pasar muchas veces por el mismo sitio no lo oscurece más.
- **Marcas guardadas en el navegador**: `app.js` apunta cada tramo en `tramos` (anillo de `MAX_TRAMOS` = 40000) y lo
  guarda en `localStorage` (`celeritas-marcas-<mapa>`, Float32 en base64) cada 20 s, al ocultar la página y al cambiar
  de mapa. Al cargar el mapa se recuperan (2D y 3D). Son de cada navegador: el servidor no escribe nada (microSD a salvo).
- **Marcha atrás**: solo muere si cruza la meta al revés (`ATRAS_SALIDA` = 4 m por detrás de la salida). El autor
  probó a matarlo también al retroceder 8 m a mitad de vuelta y lo quitó: a veces saltaba con solo girar 90°. Dar la
  vuelta no puntúa (v_pista ≥ 0), así que ya es castigo. Motivo 3, igual que antes.
- **Idioma ES/EN**: `web/idioma.js` (se carga antes que `tres.js` y `app.js`). El código sigue en español; `tx("texto")`
  traduce un texto fijo con el diccionario `INGLES`, `ei(es, en)` elige entre dos plantillas y `nombreMapa()` traduce
  el nombre del mapa solo al enseñarlo (`pista.nombre` sigue en español: se usa como clave). Los textos fijos del HTML
  llevan `data-i18n` / `data-i18n-title`. Los logros los escribe el servidor en español y `traducirHito()` los pasa al
  inglés con expresiones regulares: si se añade un logro nuevo en `servidor.py`, hay que añadir su regla ahí.
  El botón está junto al de cámara (en el móvil, arriba a la derecha); se recuerda en `localStorage` y la primera vez
  sale en inglés si el navegador no está en español.
- **Marcas y partida nueva**: `progreso.json` guarda `partida` (un id al azar que solo cambia al empezar de cero o
  con la orden `reiniciar`) y `/api/estado` lo envía. Si la web ve una partida distinta de la que tenía guardada,
  borra todas sus marcas (`comprobarPartida`). Las actualizaciones normales del zip las conservan.
- **Sin avanzar (motivo 8)**: tras quitar la muerte por retroceder a mitad de vuelta, los intentos que se daban la
  vuelta o daban vueltas por la hierba duraban hasta el límite de 200 s (10 h = solo 364 generaciones). Ahora, si en
  `SIN_AVANZAR` = 6 s no llega más lejos que su máximo del intento (`max_progreso`), se acaba con −10 y cuenta como
  error. Rótulo «¡SIN AVANZAR!» / «NO PROGRESS!». No cambia las entradas: el cerebro sigue valiendo.
- **Más velocidad (ronda 13)**: `VMAX` 42 → 80 y `ROCE_AIRE` (rozamiento con gas) 0.05 → 0.025: punta ~250 km/h
  (antes ~130), 0-100 en ~2,7 s. `ALCANCE` 100 → 150 m. La entrada de velocidad se divide entre 70 (antes 30),
  así que el cerebro anterior no vale: hay que empezar de cero. Los obstáculos se comprueban contra el tramo
  recorrido en el paso (a 250 km/h avanza 2,3 m por paso y podía atravesar un cono).
- **Top 50**: `N_TOP` = `N_FANTASMAS` = 50 (el autor lo pidió tras probar 10 y 25).
- **Top 100**: `N_TOP` = `N_FANTASMAS` = 100 (pedido por el autor; el progreso se conserva, el ranking crece solo).
