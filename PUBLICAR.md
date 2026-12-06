# Publicar Celeritas en celeritas.bivik.es (de forma segura)

La forma elegida es un **túnel de Cloudflare**:

- **No se abre ningún puerto del router.** La Pi se conecta hacia fuera, a Cloudflare, y Cloudflare
  manda a la Pi solo las visitas a `celeritas.bivik.es`.
- Desde internet **solo se llega a la web de Celeritas**: no al SSH, ni a otros programas, ni a la red de casa.
- Cloudflare pone el HTTPS (candado) y frena ataques de muchas peticiones antes de que lleguen a la Pi.

Además, Celeritas está preparado para estar en internet:

- La web es **de solo lectura**: nadie de fuera puede reiniciar el cerebro ni cambiar nada
  (`POST /api/control` solo funciona desde dentro del contenedor).
- **Límite de peticiones** por persona (40/s) y como mucho 48 peticiones a la vez.
- Cabeceras de seguridad (no se puede incrustar en otras webs ni cargar código de fuera).
- El contenedor corre **sin root**, con el sistema de archivos **de solo lectura** (solo puede escribir
  en `datos/`), **sin permisos especiales** de Linux, y con límites de memoria (512 MB), CPU (1 núcleo)
  y procesos. Si alguien encontrara un fallo en el programa, no podría tocar la Pi.

## Pasos

### 1. Que bivik.es use Cloudflare

Hace falta que el DNS de `bivik.es` esté en Cloudflare (el plan gratis vale).
- Si ya lo está, pasa al paso 2.
- Si no: en cloudflare.com → *Add a site* → `bivik.es` → plan Free. Cloudflare copia los registros
  DNS que ya tengas; **revisa que estén todos** (si bivik.es ya tiene una web o correo, que no se pierdan).
  Después cambia los *nameservers* en la web donde compraste el dominio por los dos que te da Cloudflare.
  Puede tardar unas horas.

### 2. Crear el túnel

En Cloudflare: **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
- Nombre: `celeritas`.
- En la pantalla de instalación elige **Docker** y copia el **token** (el texto largo que va después de `--token`).
  No hace falta ejecutar el comando que te enseña.
- **Public hostname**: subdominio `celeritas`, dominio `bivik.es`, tipo `HTTP`, URL `celeritas:8000`.

### 3. En la Pi

```
cd ~/Genesis/Celeritas
cp .env.ejemplo .env
nano .env                  # pega el token después de TUNNEL_TOKEN=, guarda con Ctrl+O y sal con Ctrl+X
chmod 600 .env             # que solo tú puedas leerlo
docker compose --profile publico up -d --build
docker logs celeritas-tunel --tail 20     # debe decir "Registered tunnel connection"
```

Abre **https://celeritas.bivik.es**.

### 4. Límite de visitas en Cloudflare (gratis, 2 minutos)

Frena a quien haga demasiadas peticiones **antes** de que lleguen a la Pi. Cloudflare deja una regla gratis.

1. En Cloudflare entra en `bivik.es` → **Security → WAF → Rate limiting rules** (en el panel nuevo:
   **Security → Security rules → Create rule → Rate limiting rule**).
2. Nombre: `celeritas`.
3. **If incoming requests match**: campo `Hostname`, operador `equals`, valor `celeritas.bivik.es`.
4. **With the same characteristics**: `IP` (viene puesto).
5. **When rate exceeds**: `500` peticiones cada `10 seconds`. Una persona mirando hace unas 16 por segundo,
   así que deja sitio de sobra para varias pestañas de la misma casa.
6. **Then take action**: `Block`, durante `10 seconds` (lo que deja el plan gratis).
7. **Deploy**.

Y en **SSL/TLS → Edge Certificates**, activa **Always Use HTTPS**.

## Para quitarlo de internet

```
cd ~/Genesis/Celeritas
docker compose --profile publico stop tunel
```
Celeritas sigue funcionando en casa (`http://IP-DE-LA-PI:8000`). Para cortar del todo, borra el túnel
en Cloudflare: el token deja de valer.

## Notas

- El token del túnel es como una llave: no lo compartas ni lo subas a ningún sitio. Está en `.env`,
  que no va en el zip ni entra en la imagen de Docker.
- El contenedor corre como el usuario 1000 (normalmente el primer usuario de la Pi). Compruébalo con
  `id -u`: si no sale 1000, cambia `user: "1000:1000"` en `docker-compose.yml` por tu número.
- Mantén la Pi al día de vez en cuando: `sudo apt update && sudo apt upgrade`.
- La versión del túnel está fija en `docker-compose.yml` (`cloudflare/cloudflared:2026.12.0`) para que no cambie
  sola. Para actualizarla, mira la última en https://github.com/cloudflare/cloudflared/releases, cambia el número
  y haz `docker compose --profile publico up -d`.
