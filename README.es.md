<div align="center">

# Celeritas

[English](README.md) · **Español**

### Un coche que aprende solo a derrapar. Desde cero. En directo.

![Celeritas](docs/3d.png)

![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ED?logo=docker&logoColor=white)

**[Míralo aprender en directo](https://celeritas.bivik.es)**

</div>

Empieza sin saber acelerar ni que existe una carretera. Se estrella, aprende y lo vuelve a intentar, día y noche, en una Raspberry Pi. Puedes ver cada intento desde el navegador.

## Cómo funciona

| Mira | Decide | Conduce | Aprende |
|:---:|:---:|:---:|:---:|
| 9 ojos ven la pista que tiene delante | Una red neuronal elige qué hacer | Volante, gas y freno de mano | Cada choque le hace un poco mejor |

Cuanto más derrapa, más rápido va y antes cruza la meta, más puntos gana.

<table>
<tr>
<td><img src="docs/red.png" alt="Su red neuronal en directo"></td>
<td><img src="docs/top.png" alt="Sus mejores intentos"></td>
</tr>
<tr>
<td align="center">Su cerebro, en directo</td>
<td align="center">Sus mejores intentos corren como fantasmas</td>
</tr>
<tr>
<td><img src="docs/2d-tormenta.png" alt="Vista 2D"></td>
<td><img src="docs/evolucion.png" alt="Evolución"></td>
</tr>
<tr>
<td align="center">10 mapas, cada uno más difícil</td>
<td align="center">Su evolución, intento a intento</td>
</tr>
</table>

## El reto

**10 mapas.** Para desbloquear el siguiente tiene que dar **1000 vueltas seguidas** sin un solo fallo. Nadie sabe cuánto tardará: ni siquiera se puede calcular ni medir de antemano.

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
