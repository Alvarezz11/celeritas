<div align="center">

# Celeritas

**English** · [Español](README.es.md)

### A car that teaches itself to drift. From zero. Live.

![Celeritas](docs/3d.png)

![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)

**[Watch it learn live](https://celeritas.bivik.es)**

</div>

It starts without knowing how to accelerate or that there is a road. It crashes, learns from it and tries again, day and night, on a Raspberry Pi. You can watch every attempt in your browser.

## An AI that trains in front of you

Most AIs are trained out of sight and only shown once they are finished. Celeritas is the opposite: what you see **is** the training.

Nobody shows it how to drive. There are no examples and no rules about steering. It only gets **points** when something goes well (drifting, speed, crossing the finish line) and loses them when something goes wrong (crashing, leaving the track). From there, by trial and error, it works out on its own what to do. This is called **reinforcement learning**.

There is **one single car**, in real time. Every attempt is a **generation**: when it ends, the car reviews what it just did, adjusts its brain a little and sets off again. No hidden copies, no speed-ups and nothing simulated in advance.

## Its brain: the neural network

```mermaid
flowchart LR
    A["<b>What it senses</b><br/>6 car readings<br/>9 eyes, -90° to +90°"] --> B["<b>64 neurons</b>"]
    B --> C["<b>64 neurons</b>"]
    C --> D["<b>What it does</b><br/>steer, throttle,<br/>handbrake (9 actions)"]
    C --> E["<b>What it expects</b><br/>points from here on"]
```

- **Inputs:** six readings about the car and **9 eyes**, rays that measure how far the asphalt goes in each direction. It cannot see ice, mud or puddles: it finds them by driving over them.
- **Two layers of 64 neurons** combine those readings. At first their connections are random, so it drives at random.
- **Outputs:** the probability of each of its 9 actions, and a guess of how many points it will get from that moment on.

In the web view the network is drawn live: you can see which neurons fire and which connections carry the signal at every moment.

<p align="center"><img src="docs/red.png" alt="The neural network, live" width="860"></p>

## How it learns

1. It drives a whole attempt with its current brain, sometimes trying things it is not sure about.
2. When the attempt ends, it looks back at everything it did.
3. Whatever went **better than it expected** becomes more likely; whatever went worse, less likely.
4. It changes only a little each time, so it does not forget what already worked.

The algorithm is **PPO**, the same family used to train robots and game agents. Here it is built from scratch with NumPy, together with the network, without AI libraries like PyTorch or TensorFlow, so every step can be read.

## The challenge

**10 maps,** each longer and narrower than the last, with obstacles and slippery zones. To unlock the next one it has to finish **1000 laps in a row** without a single mistake. Nobody knows how long that will take: it cannot even be calculated or measured in advance.

<table>
<tr>
<td><img src="docs/top.png" alt="Its best attempts"></td>
<td><img src="docs/evolucion.png" alt="Progress"></td>
</tr>
<tr>
<td align="center">Its best attempts race again as ghosts</td>
<td align="center">Its progress, attempt by attempt</td>
</tr>
<tr>
<td><img src="docs/2d-tormenta.png" alt="2D view"></td>
<td><img src="docs/arriba.png" alt="3D from above"></td>
</tr>
<tr>
<td align="center">2D view of the hardest map</td>
<td align="center">3D view from above</td>
</tr>
</table>

## Project structure

```
celeritas/
├── fisica.py      The world: car physics, the 10 maps, obstacles, the eyes and the points
├── cerebro.py     The brain: the neural network and how it learns
├── servidor.py    The loop that drives, learns after every attempt, saves progress and feeds the web
├── web/           What you see: 2D and 3D views, ghosts, panels and the live network
└── datos/         Its memory: brain, records and ranking, saved as it goes
```

Python and NumPy for the AI, plain JavaScript and WebGL for the web, and Docker to run it on a Raspberry Pi or any computer.

## Run it

```bash
git clone https://github.com/Alvarezz11/celeritas.git && cd celeritas
docker compose up -d --build
```

Open `http://localhost:8000` and watch it start from zero.

## How it was built

Idea, design and deployment are my own. The code was written with [Claude](https://claude.ai) as an AI assistant. The neural network and its learning are built from scratch, without AI libraries, so every step can be read and understood: that was the goal.

## License

[MIT](LICENSE) © Alvarezz11
