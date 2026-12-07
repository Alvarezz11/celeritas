<div align="center">

# Celeritas

[English](README.md) · **Español**

### Un coche que aprende solo a derrapar. Desde cero. En directo.

![Celeritas](docs/3d.png)

![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)

**[Míralo aprender en directo](https://celeritas.bivik.es)**

</div>

Empieza sin saber acelerar ni que existe una carretera. Se estrella, aprende y lo vuelve a intentar, día y noche, en una Raspberry Pi. Puedes ver cada intento desde el navegador.

## Una IA que entrena delante de ti

Casi todas las IA se entrenan a escondidas y solo se enseñan cuando ya están terminadas. Celeritas es lo contrario: lo que ves **es** el entrenamiento.

Nadie le enseña a conducir. No hay ejemplos ni reglas sobre cómo girar. Solo recibe **puntos** cuando algo sale bien (derrapar, ir rápido, cruzar la meta) y los pierde cuando algo sale mal (chocar, salirse de la pista). A partir de ahí, a base de prueba y error, descubre sola qué tiene que hacer. Esto se llama **aprendizaje por refuerzo**.

Hay **un solo coche**, en tiempo real. Cada intento es una **generación**: cuando termina, el coche repasa lo que acaba de hacer, ajusta un poco su cerebro y vuelve a salir. Sin copias ocultas, sin acelerar el tiempo y sin nada simulado de antemano.

## Su cerebro: la red neuronal

```
   LO QUE SIENTE (15)            PIENSA (64 + 64)                LO QUE HACE (9)
 ┌──────────────────────┐                                    ┌─────────────────────┐
 │ velocidad, derrape,  │      ┌────────┐   ┌────────┐       │ izquierda / recto / │
 │ giro, ángulo, volante│ ───▶ │   64   │──▶│   64   │ ───▶  │ derecha, con gas,   │
 │ 9 ojos: -90° a +90°  │      │neuronas│   │neuronas│       │ soltar o freno mano │
 └──────────────────────┘      └────────┘   └────────┘       └─────────────────────┘
                                                  └──────────▶  + cuántos puntos
                                                                  espera conseguir
```

- **Entradas:** seis datos del propio coche y **9 ojos**, rayos que miden hasta dónde llega el asfalto en cada dirección. No ve el hielo, el barro ni los charcos: los descubre al pisarlos.
- **Dos capas de 64 neuronas** combinan esos datos. Al principio sus conexiones son al azar, así que conduce al azar.
- **Salidas:** la probabilidad de cada una de sus 9 acciones, y una estimación de cuántos puntos conseguirá desde ese momento.

En la web la red se dibuja en directo: se ve qué neuronas se activan y por qué conexiones pasa la señal en cada instante.

<p align="center"><img src="docs/red.png" alt="La red neuronal en directo" width="860"></p>

## Cómo aprende

1. Conduce un intento entero con el cerebro que tiene, probando a veces cosas de las que no está seguro.
2. Cuando el intento termina, repasa todo lo que hizo.
3. Lo que salió **mejor de lo que esperaba** se vuelve más probable; lo que salió peor, menos.
4. Cambia solo un poco cada vez, para no olvidar lo que ya le funcionaba.

El algoritmo es **PPO**, de la misma familia que se usa para entrenar robots y agentes de videojuegos. Aquí está escrito a mano, igual que la red, para poder leer cada paso.

## El reto

**10 mapas,** cada uno más largo y estrecho que el anterior, con obstáculos y zonas resbaladizas. Para desbloquear el siguiente tiene que dar **1000 vueltas seguidas** sin un solo fallo. Nadie sabe cuánto tardará: ni siquiera se puede calcular ni medir de antemano.

<table>
<tr>
<td><img src="docs/top.png" alt="Sus mejores intentos"></td>
<td><img src="docs/evolucion.png" alt="Evolución"></td>
</tr>
<tr>
<td align="center">Sus mejores intentos vuelven a correr como fantasmas</td>
<td align="center">Su evolución, intento a intento</td>
</tr>
<tr>
<td><img src="docs/2d-tormenta.png" alt="Vista 2D"></td>
<td><img src="docs/arriba.png" alt="3D desde arriba"></td>
</tr>
<tr>
<td align="center">Vista 2D del mapa más difícil</td>
<td align="center">Vista 3D desde arriba</td>
</tr>
</table>

## Estructura del proyecto

```
celeritas/
├── fisica.py      El mundo: física del coche, los 10 mapas, obstáculos, los ojos y los puntos
├── cerebro.py     El cerebro: la red neuronal y cómo aprende
├── servidor.py    El bucle que conduce, aprende tras cada intento, guarda el progreso y alimenta la web
├── web/           Lo que ves: vistas 2D y 3D, fantasmas, paneles y la red en directo
└── datos/         Su memoria: cerebro, récords y ranking, guardados sobre la marcha
```

Python y NumPy para la IA, JavaScript y WebGL a pelo para la web, y Docker para que corra en una Raspberry Pi o en cualquier ordenador.

## Probarlo

```bash
git clone https://github.com/Alvarezz11/celeritas.git && cd celeritas
docker compose up -d --build
```

Abre `http://localhost:8000` y míralo empezar desde cero.

## Cómo se ha hecho

Idea, diseño y despliegue propios, con [Claude](https://claude.ai) como asistente de IA durante el desarrollo. La red neuronal y su aprendizaje están escritos a mano, para poder leer y entender cada paso: ese era el objetivo.

## Licencia

[MIT](LICENSE) © Alvarezz11
