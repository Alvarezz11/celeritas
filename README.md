# 🏎️ Celeritas

**English** · [Español](README.es.md)

> A car that **teaches itself to drift** from zero, by crashing, live, on a Raspberry Pi 5.

**Live demo → [celeritas.bivik.es](https://celeritas.bivik.es)**

![3D chase camera](docs/3d.png)

## 💡 About

**The idea is mine.** I wanted to *see* how an AI learns while it is training, instead of just
reading about it. So I built one I can watch 24/7: a single car, no pre-training, that starts
knowing nothing and gets better attempt after attempt.

**It was built with [Claude](https://claude.ai)** (Anthropic), and that's the point: I designed what I
wanted to see and understand, and Claude helped me write every piece, round by round.
[`CLAUDE.md`](CLAUDE.md) keeps the design decisions.

## ⚙️ How it works

```mermaid
flowchart LR
    A["👀 Senses<br/>6 car readings<br/>+ 9 eyes (150 m)"] --> B["🧠 Neural network<br/>15 → 64 → 64 → 9"]
    B --> C["🎮 Action<br/>steer · throttle · handbrake"]
    C --> D["🏁 Track<br/>points · crash · finish"]
    D -- "after every attempt: PPO" --> B
```

1. **It senses** its speed, slip and drift angle, plus 9 rays that measure how far the asphalt goes.
2. **It decides** one of 9 actions (left/straight/right × gas/coast/handbrake).
3. **It gets points** for drifting fast towards the finish and for crossing it quickly, and a
   penalty for crashing, leaving the track or getting lost.
4. **It learns** after each attempt with **PPO**: what went better than expected becomes more likely.

The neural network and PPO are **written by hand with NumPy only**: no PyTorch, no TensorFlow.

## 🗺️ The challenge

| | |
|---|---|
| **10 maps** | Each one longer and narrower (721 m → 1.8 km) with obstacles, ice, mud and puddles |
| **Moving on** | 1000 laps **in a row** without beating its record: proof it has mastered the map |
| **Top speed** | ~250 km/h |
| **No shortcuts** | Nobody simulated it beforehand: you watch it learn for the first time |

| Neural network, live | Top 100 (they also race as ghosts) |
|---|---|
| ![Network](docs/red.png) | ![Top 100](docs/top.png) |

| 2D view | Where the record's points come from |
|---|---|
| ![2D view](docs/2d-tormenta.png) | ![Progress](docs/evolucion.png) |

## 🧰 Stack

- **AI:** Python + NumPy (`cerebro.py`), physics and maps (`fisica.py`)
- **Server:** Python standard library only (`servidor.py`)
- **Web:** hand-written HTML, JS, canvas and **WebGL 3D**, no libraries, English/Spanish button
- **Hosting:** Raspberry Pi 5, Docker, Cloudflare Tunnel (no open ports, see [`PUBLICAR.md`](PUBLICAR.md))

## ▶️ Run it

```bash
docker compose up -d --build      # or: pip install numpy && python3 servidor.py
```

Open `http://localhost:8000`. Progress is saved in `datos/`.

---

Idea and project by [@Alvarezz11](https://github.com/Alvarezz11) · Built with Claude · [MIT](LICENSE)
