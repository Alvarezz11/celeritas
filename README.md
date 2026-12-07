<div align="center">

# Celeritas

**English** · [Español](README.es.md)

**A car that learns to drift on its own, from zero, live on a Raspberry Pi.**

![Celeritas, 3D view](docs/3d.png)

![Python](https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white)
![NumPy](https://img.shields.io/badge/NumPy-only-013243?logo=numpy&logoColor=white)
![WebGL](https://img.shields.io/badge/WebGL-hand--written-990000?logo=webgl&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)
![MIT License](https://img.shields.io/badge/license-MIT-c6ff3d)

**[celeritas.bivik.es](https://celeritas.bivik.es)** · live demo

</div>

Celeritas is a reinforcement learning experiment you can watch. A single car starts without knowing how to accelerate or that there is a road, and learns to drive and drift by crashing, attempt after attempt. It trains 24/7 on a Raspberry Pi 5 and the browser shows everything as it happens: the car, its best attempts as ghosts and its neural network firing. The network and the learning algorithm (PPO) are written by hand with **NumPy only**.

## Features

- **Learns in real time:** one car, no hidden copies and no pre-training. Each attempt is a generation, and it learns from it as soon as it ends.
- **Senses:** speed, slip, yaw rate, drift angle, steering and drift time, plus 9 rays from −90° to +90° that see up to 150 m of asphalt. It cannot see ice, mud or puddles: it finds them by driving over them.
- **Rewards:** points for drifting fast towards the finish (speed² × angle × combo), bonuses for crossing the line, crossing it sideways and doing it quickly. Leaving the asphalt scores nothing, and crashing, spinning out, crossing the line backwards, stopping or getting lost ends the attempt.
- **10 maps:** each longer and narrower than the last (721 m → 1.8 km, 12 m → 6.6 m wide), with obstacles and slippery zones. It moves on after **1000 finishes in a row** without beating its record.
- **Top 100 and ghosts:** the 100 best attempts on each map are ranked and race again as coloured ghosts.
- **2D and 3D views:** 2D plan, 3D chase camera and 3D top view, with kerbs, gravel, guardrails and tyre walls, and skid marks that stay on the track.
- **Live neural network:** inputs, both hidden layers and the action probabilities, with the signal drawn as it flows.
- **Progress panel:** attempts chart, where the record's points come from, milestones and record replays.
- **Bilingual:** English and Spanish, following the browser language or chosen with a button.

<p align="center">
  <img src="docs/red.png" alt="Neural network panel" width="860">
</p>

## How it learns

```
 9 eyes + 6 car readings ──▶ 15 → 64 → 64 → 9 actions + value ──▶ steering · throttle · handbrake
            ▲                                                                   │
            └──────────── after each attempt: PPO on the last 2048 steps ◀──────┘
```

| | |
|---|---|
| Network | 15 → 64 → 64 → 9 + 1, tanh, written with NumPy |
| Algorithm | PPO with GAE (γ 0.99, λ 0.95), clip 0.2, entropy bonus 0.01 |
| Training | 4 epochs over the last 2048 steps in batches of 256, learning rate 0.0002 |
| Physics | 30 steps per second, top speed ≈ 250 km/h, grip and slip model |

## Stack

| Layer | Technology |
|---|---|
| AI | Python + NumPy (`cerebro.py`), physics and maps (`fisica.py`) |
| Server | Python standard library only (`servidor.py`) |
| Frontend | HTML, JavaScript, canvas and WebGL written by hand, no libraries |
| Deployment | Docker (arm64/amd64) + Cloudflare Tunnel on a Raspberry Pi 5 |

## Architecture

```
Browser ──HTTPS──▶ Cloudflare ──tunnel──▶ cloudflared ──▶ celeritas (training + web + API) ──▶ datos/
                                          └────────────── Raspberry Pi · Docker ──────────────┘
```

No router ports are opened. The API is read-only and rate limited per IP, and the container runs as a non-root user with a read-only filesystem, no capabilities and CPU, memory and process limits.

## Installation

Requirements: Docker with Compose. Only needs a Cloudflare domain to publish it.

```bash
git clone https://github.com/Alvarezz11/celeritas.git
cd celeritas
docker compose up -d --build        # without Docker: pip install numpy && python3 servidor.py
```

Open `http://<machine-ip>:8000`. Progress (brain, records, ranking, ghosts) is saved in `datos/` every 10 minutes and on shutdown, with atomic writes and a daily copy of the last 7 days. To start from zero, stop it and empty `datos/`.

<details>
<summary><b>Publish it with a Cloudflare Tunnel</b></summary>

1. Create a tunnel in *Zero Trust → Networks → Tunnels*, copy the token and add a public route to `http://celeritas:8000`.
2. `cp .env.ejemplo .env`, paste the token in `TUNNEL_TOKEN` and `chmod 600 .env`.
3. `docker compose --profile publico up -d --build`.

[`PUBLICAR.md`](PUBLICAR.md) (Spanish) has the full guide, including a WAF rate limiting rule.
</details>

## Project structure

```
├── fisica.py     Car physics, the 10 maps, obstacles, surfaces, eyes and rewards
├── cerebro.py    Neural network and PPO, by hand with NumPy
├── servidor.py   Real-time loop, learning after each attempt, saving, ranking and web API
├── web/
│   ├── app.js    2D view, panels and live network
│   ├── tres.js   3D view in hand-written WebGL
│   └── idioma.js Translations (English / Spanish)
└── CLAUDE.md     Technical notes and design decisions
```

The code and comments are in Spanish.

## How it was built

Idea, design and deployment are my own, with [Claude](https://claude.ai) as an AI assistant during development: physics, neural network and PPO code, the 2D/3D web, security review and Docker/Cloudflare configuration. Building it this way was part of the goal: understanding how an AI learns while it trains.

## License

[MIT](LICENSE) © Alvarezz11
