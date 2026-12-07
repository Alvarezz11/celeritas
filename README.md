<div align="center">

# Celeritas

**English** · [Español](README.es.md)

### A car that teaches itself to drift. From zero. Live.

![Celeritas](docs/3d.png)

![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)

**[Watch it learn live](https://celeritas.bivik.es)**

</div>

It starts without knowing how to accelerate or that there is a road. It crashes, learns from it and tries again, day and night, on a Raspberry Pi. You can watch every attempt in your browser.

## How it works

| It looks | It decides | It drives | It learns |
|:---:|:---:|:---:|:---:|
| 9 eyes see the track ahead | A neural network picks what to do | Steer, throttle, handbrake | Each crash makes it a bit better |

The more it drifts, the faster it goes and the sooner it crosses the finish line, the more points it gets.

<table>
<tr>
<td><img src="docs/red.png" alt="Its neural network, live"></td>
<td><img src="docs/top.png" alt="Its best attempts"></td>
</tr>
<tr>
<td align="center">Its brain, live</td>
<td align="center">Its best attempts race as ghosts</td>
</tr>
<tr>
<td><img src="docs/2d-tormenta.png" alt="2D view"></td>
<td><img src="docs/evolucion.png" alt="Progress"></td>
</tr>
<tr>
<td align="center">10 maps, each one harder</td>
<td align="center">Its progress, attempt by attempt</td>
</tr>
</table>

## The challenge

**10 maps.** To unlock the next one it has to finish **1000 laps in a row** without a single mistake. Nobody knows how long that will take: it cannot even be calculated or measured in advance.

## Run it

```bash
git clone https://github.com/Alvarezz11/celeritas.git && cd celeritas
docker compose up -d --build
```

Open `http://localhost:8000` and watch it start from zero.

## How it was built

Idea, design and deployment are my own, with [Claude](https://claude.ai) as an AI assistant during development. The neural network and its learning are written by hand, so every step can be read and understood: that was the goal.

## License

[MIT](LICENSE) © Alvarezz11
