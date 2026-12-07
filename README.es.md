<div align="center">

# Celeritas

[English](README.md) · **Español**

**Un coche que aprende solo a derrapar, desde cero, en directo en una Raspberry Pi.**

![Celeritas, vista 3D](docs/3d.png)

![Python](https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white)
![NumPy](https://img.shields.io/badge/NumPy-solo-013243?logo=numpy&logoColor=white)
![WebGL](https://img.shields.io/badge/WebGL-a%20mano-990000?logo=webgl&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)
![MIT License](https://img.shields.io/badge/license-MIT-c6ff3d)

**[celeritas.bivik.es](https://celeritas.bivik.es)** · demo en directo

</div>

Celeritas es un experimento de aprendizaje por refuerzo que se puede mirar. Un solo coche empieza sin saber acelerar ni que existe una carretera, y aprende a conducir y a derrapar a base de estrellarse, intento a intento. Entrena las 24 horas en una Raspberry Pi 5 y el navegador lo enseña todo en el momento: el coche, sus mejores intentos como fantasmas y su red neuronal funcionando. La red y el algoritmo de aprendizaje (PPO) están escritos a mano **solo con NumPy**.

## Funcionalidades

- **Aprende en tiempo real:** un solo coche, sin copias ocultas ni entrenamiento previo. Cada intento es una generación, y aprende de él en cuanto termina.
- **Sentidos:** velocidad, deslizamiento, giro, ángulo de derrape, volante y tiempo derrapando, más 9 rayos de −90° a +90° que ven hasta 150 m de asfalto. No ve el hielo, el barro ni los charcos: los descubre al pisarlos.
- **Recompensas:** puntos por derrapar rápido hacia la meta (velocidad² × ángulo × combo) y premios por cruzar la línea, por cruzarla de lado y por hacerlo rápido. Fuera del asfalto no puntúa, y chocar, hacer un trompo, cruzar la meta al revés, quedarse parado o perderse acaba el intento.
- **10 mapas:** cada uno más largo y estrecho que el anterior (721 m → 1,8 km, de 12 m a 6,6 m de ancho), con obstáculos y zonas resbaladizas. Pasa al siguiente con **1000 metas seguidas** sin batir su récord.
- **Top 100 y fantasmas:** los 100 mejores intentos de cada mapa forman un ranking y vuelven a correr como fantasmas de colores.
- **Vistas 2D y 3D:** plano 2D, cámara 3D detrás del coche y 3D desde arriba, con pianos, grava, guardarraíles y muros de neumáticos, y marcas de derrape que se quedan en la pista.
- **Red neuronal en directo:** entradas, las dos capas ocultas y la probabilidad de cada acción, con la señal dibujada mientras pasa.
- **Panel de evolución:** gráfica de intentos, de dónde salen los puntos del récord, logros y repeticiones de los récords.
- **Bilingüe:** español e inglés, según el idioma del navegador o con un botón.

<p align="center">
  <img src="docs/red.png" alt="Panel de la red neuronal" width="860">
</p>

## Cómo aprende

```
 9 ojos + 6 datos del coche ──▶ 15 → 64 → 64 → 9 acciones + valor ──▶ volante · gas · freno de mano
            ▲                                                                       │
            └───────────── tras cada intento: PPO con los últimos 2048 pasos ◀──────┘
```

| | |
|---|---|
| Red | 15 → 64 → 64 → 9 + 1, tanh, escrita con NumPy |
| Algoritmo | PPO con GAE (γ 0,99, λ 0,95), recorte 0,2, bonus de entropía 0,01 |
| Entrenamiento | 4 pasadas por los últimos 2048 pasos en lotes de 256, ritmo de aprendizaje 0,0002 |
| Física | 30 pasos por segundo, velocidad punta ≈ 250 km/h, modelo de agarre y derrape |

## Stack

| Capa | Tecnología |
|---|---|
| IA | Python + NumPy (`cerebro.py`), física y mapas (`fisica.py`) |
| Servidor | Solo la biblioteca estándar de Python (`servidor.py`) |
| Frontend | HTML, JavaScript, canvas y WebGL escritos a mano, sin librerías |
| Despliegue | Docker (arm64/amd64) + Cloudflare Tunnel en una Raspberry Pi 5 |

## Arquitectura

```
Navegador ──HTTPS──▶ Cloudflare ──túnel──▶ cloudflared ──▶ celeritas (entreno + web + API) ──▶ datos/
                                           └────────────── Raspberry Pi · Docker ─────────────┘
```

No se abre ningún puerto del router. La API es de solo lectura y con límite de peticiones por IP, y el contenedor corre sin root, con el sistema de archivos de solo lectura, sin permisos especiales y con límites de CPU, memoria y procesos.

## Instalación

Requisitos: Docker con Compose. Para publicarlo, un dominio en Cloudflare.

```bash
git clone https://github.com/Alvarezz11/celeritas.git
cd celeritas
docker compose up -d --build        # sin Docker: pip install numpy && python3 servidor.py
```

Abre `http://<ip-de-la-máquina>:8000`. El progreso (cerebro, récords, ranking y fantasmas) se guarda en `datos/` cada 10 minutos y al apagar, con escrituras atómicas y una copia diaria de los últimos 7 días. Para empezar de cero, páralo y vacía `datos/`.

<details>
<summary><b>Publicarlo con un túnel de Cloudflare</b></summary>

1. Crea un túnel en *Zero Trust → Networks → Tunnels*, copia el token y añade una ruta pública a `http://celeritas:8000`.
2. `cp .env.ejemplo .env`, pega el token en `TUNNEL_TOKEN` y `chmod 600 .env`.
3. `docker compose --profile publico up -d --build`.

[`PUBLICAR.md`](PUBLICAR.md) tiene la guía completa, con la regla de límite de peticiones del WAF.
</details>

## Estructura

```
├── fisica.py     Física del coche, los 10 mapas, obstáculos, suelos, ojos y recompensas
├── cerebro.py    Red neuronal y PPO, a mano con NumPy
├── servidor.py   Bucle en tiempo real, aprendizaje tras cada intento, guardado, ranking y API web
├── web/
│   ├── app.js    Vista 2D, paneles y red en directo
│   ├── tres.js   Vista 3D en WebGL escrito a mano
│   └── idioma.js Traducciones (español / inglés)
└── CLAUDE.md     Notas técnicas y decisiones de diseño
```

## Cómo se ha hecho

Idea, diseño y despliegue propios, con [Claude](https://claude.ai) como asistente de IA durante el desarrollo: código de la física, la red neuronal y el PPO, la web 2D/3D, revisión de seguridad y configuración de Docker y Cloudflare. Hacerlo así formaba parte del objetivo: entender cómo aprende una IA mientras se entrena.

## Licencia

[MIT](LICENSE) © Alvarezz11
