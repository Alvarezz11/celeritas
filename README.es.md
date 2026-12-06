# 🏎️ Celeritas

[English](README.md) · **Español**

> Un coche que **aprende solo a derrapar** desde cero, a base de estrellarse, en directo, en una Raspberry Pi 5.

**Demo en directo → [celeritas.bivik.es](https://celeritas.bivik.es)**

![Cámara 3D detrás del coche](docs/3d.png)

## 💡 Sobre el proyecto

**La idea es mía.** Quería *ver* cómo aprende una IA mientras se entrena, no solo leerlo. Así que
hice una que se puede mirar las 24 horas: un solo coche, sin entrenamiento previo, que empieza sin
saber nada y mejora intento a intento.

**Está hecho con [Claude](https://claude.ai)** (Anthropic), y esa es la gracia: yo diseñé lo que quería
ver y entender, y Claude me ayudó a escribir cada pieza, ronda a ronda.
[`CLAUDE.md`](CLAUDE.md) guarda las decisiones de diseño.

## ⚙️ Cómo funciona

```mermaid
flowchart LR
    A["👀 Sentidos<br/>6 datos del coche<br/>+ 9 ojos (150 m)"] --> B["🧠 Red neuronal<br/>15 → 64 → 64 → 9"]
    B --> C["🎮 Acción<br/>volante · gas · freno de mano"]
    C --> D["🏁 Circuito<br/>puntos · choque · meta"]
    D -- "tras cada intento: PPO" --> B
```

1. **Siente** su velocidad, su deslizamiento y su ángulo de derrape, y 9 rayos que miden hasta dónde llega el asfalto.
2. **Decide** una de 9 acciones (izquierda/recto/derecha × gas/soltar/freno de mano).
3. **Gana puntos** por derrapar rápido hacia la meta y por cruzarla pronto, y pierde por chocar,
   salirse de la pista o perderse.
4. **Aprende** después de cada intento con **PPO**: lo que salió mejor de lo esperado se vuelve más probable.

La red neuronal y el PPO están **escritos a mano solo con NumPy**: sin PyTorch ni TensorFlow.

## 🗺️ El reto

| | |
|---|---|
| **10 mapas** | Cada uno más largo y estrecho (721 m → 1,8 km), con obstáculos, hielo, barro y charcos |
| **Pasar de mapa** | 1000 vueltas **seguidas** sin batir su récord: prueba de que lo domina |
| **Velocidad punta** | ~250 km/h |
| **Sin trampas** | Nadie lo ha simulado antes: lo ves aprender por primera vez |

| Red neuronal en directo | Top 100 (corren también como fantasmas) |
|---|---|
| ![Red](docs/red.png) | ![Top 100](docs/top.png) |

| Vista 2D | De dónde salen los puntos del récord |
|---|---|
| ![Vista 2D](docs/2d-tormenta.png) | ![Evolución](docs/evolucion.png) |

## 🧰 Tecnología

- **IA:** Python + NumPy (`cerebro.py`), física y mapas (`fisica.py`)
- **Servidor:** solo la biblioteca estándar de Python (`servidor.py`)
- **Web:** HTML, JS, canvas y **WebGL 3D** escritos a mano, sin librerías, con botón inglés/español
- **Despliegue:** Raspberry Pi 5, Docker, Cloudflare Tunnel (sin abrir puertos, ver [`PUBLICAR.md`](PUBLICAR.md))

## ▶️ Probarlo

```bash
docker compose up -d --build      # o: pip install numpy && python3 servidor.py
```

Abre `http://localhost:8000`. El progreso se guarda en `datos/`.

---

Idea y proyecto de [@Alvarezz11](https://github.com/Alvarezz11) · Hecho con Claude · [MIT](LICENSE)
