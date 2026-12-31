# StatusVerse

> **Antes StatusMon.** Desde la v6.0 se llama StatusVerse: es el mismo proyecto.

Monitor de uptime, rendimiento y copias de seguridad para tu propio servidor. Un contenedor, sin base de datos, sin registro y sin telemetría.

[![Versión](https://img.shields.io/github/v/release/8aws/statusmon?label=versi%C3%B3n)](https://github.com/8aws/statusmon/releases) [![Docker Pulls](https://img.shields.io/docker/pulls/espiralvex/statusmon)](https://hub.docker.com/r/espiralvex/statusmon) ![PWA](https://img.shields.io/badge/PWA-instalable-5A0FC8) ![License](https://img.shields.io/badge/licencia-MIT-green)

[Instalar](#instalación-rápida) · [Actualizar](#actualizar) · [Tareas](#vigilar-tareas-heartbeats) · [Avisos](#avisos) · [Red StatusVerse](#red-statusverse) · [API](#api-rest) · [Cambios](CHANGELOG.md)

---

## Qué hace

**Vigila**
- Webs HTTP/HTTPS, puertos TCP, DNS y certificados SSL, con intervalo configurable
- Copias, cron y scripts: es la tarea la que avisa, y si no lo hace a tiempo salta la alerta. También si la copia pesa mucho menos de lo habitual
- Peticiones HTTP a medida (método, cabeceras, cuerpo y códigos correctos) y caducidad de dominios
- El propio servidor: RAM, CPU, disco, carga y temperatura, leídos de `/proc`, con aviso al llegar al límite

**Mide**
- Tiempo de respuesta, TTFB y tamaño, con historial de 7 días y rango a elegir
- P50/P75/P95/P99, uptime 24h/7d/total, MTBF y tendencia por sitio
- Tecnología detectada (nginx, Apache, PHP, Node, Cloudflare…)

**Avisa**
- ntfy, Discord, Slack, Telegram, webhook genérico, correo y notificaciones push
- Con prioridad de ntfy a elegir, en general o por servicio, y ventanas de mantenimiento
- Dependencias entre servicios, recordatorios, silencio temporal y resumen semanal
- Un vigilante externo puede avisar si es StatusVerse el que se apaga

**Muestra**
- Panel con icono y color por tipo de servicio, filtro por webs y tareas, etiquetas y varios órdenes
- Diseño Aurora, o el clásico si lo prefieres
- Página de estado pública, con colores propios, 90 días de historial, incidencias con notas y RSS, y servicios que puedes ocultar
- [Informe mensual y páginas por cliente](#informe-mensual-y-páginas-por-cliente), con su logotipo y su color
- [Modo pantalla](#modo-pantalla) para una tablet o una tele
- Badges para tu web (`/badge/<nombre>`) y widget para incrustar (`/widget`)
- PWA instalable en móvil y escritorio

**Se conecta**
- Métricas para Prometheus y resumen para Home Assistant, con un token de solo lectura
- Importa los servicios desde la copia en JSON de Uptime Kuma

**Cuida los datos**
- Verificación en dos pasos y sesiones que se pueden ver y cerrar
- Todo en ficheros JSON, con escritura a prueba de cortes de luz y backups automáticos
- Actualización desde el panel, sin SSH

---

## Requisitos

- Docker y Docker Compose v2+ (`docker compose version` debe funcionar)
- Linux: NAS QNAP/Synology, Raspberry Pi, VPS, servidor casero
- Proxy inverso recomendado para HTTPS: Nginx Proxy Manager, Traefik, Caddy, Cosmos Cloud

---

## Instalación rápida

### 1. Arranca el contenedor

```bash
docker run -d --name statusmon \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /opt/statusmon/data:/data \
  -v /opt/statusmon/backups:/backups \
  -v /proc:/host/proc:ro \
  espiralvex/statusverse:latest
```

O con Docker Compose, en un `docker-compose.yml`:

```yaml
services:
  statusmon:
    image: espiralvex/statusverse:latest
    container_name: statusmon
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - /opt/statusmon/data:/data
      - /opt/statusmon/backups:/backups
      - /proc:/host/proc:ro
```

```bash
docker compose up -d
```

Los datos (configuración, historial, credenciales) viven en esas carpetas del host y sobreviven a las actualizaciones. Sin ellas se perderían al recrear el contenedor.

StatusVerse **no se ejecuta como root**: al arrancar pone esas carpetas a nombre del usuario 1000 y corre como él. Con `PUID` y `PGID` eliges otro (por ejemplo, el de tu usuario del NAS). Si no puede hacerlo con seguridad (la carpeta no parece de StatusVerse, el sistema de archivos no lo permite o usas la red del anfitrión con un puerto por debajo de 1024), sigue como root y lo dice en `docker logs`.

La imagen se publica como `espiralvex/statusverse` y, con el mismo contenido, como `espiralvex/statusmon`: si ya usas ese nombre no tienes que cambiar nada.

La página `/about` de cualquier instalación tiene las instrucciones para QNAP, Synology, ZimaOS, VPS y Cosmos, y un generador de `docker-compose.yml`. Con el ZIP del código, `sh install.sh --port 8080 --data /ruta/datos` hace lo mismo.

### 2. Proxy inverso (opcional)

**Con Nginx Proxy Manager / Traefik / Caddy:** quita `ports` y apunta tu proxy al contenedor en el puerto 3000. Los dos deben estar en la misma red Docker.

**Con Cosmos Cloud:**
```yaml
labels:
  cosmos-name: statusmon
  cosmos-port: "3000"
  cosmos-host: status.tudominio.com
  cosmos-ssl: "true"
```

### 3. Primera configuración

Abre `http://IP-DEL-SERVIDOR:3000/admin` (o tu dominio con proxy).

- La **primera visita** te pedirá crear una contraseña de administrador.
- Desde el panel añade tus sitios a monitorizar.
- Configura los avisos en **Ajustes → Notificaciones**.

---

## Variables de entorno

Solo se necesitan para cambiar valores de arranque. El resto de la configuración vive en el panel de admin y se guarda en `/data/config.json`.

| Variable | Default | Descripción |
|---|---|---|
| `PORT` | `3000` | Puerto interno del contenedor |
| `DATA_DIR` | `/data` | Directorio donde se guardan todos los datos |
| `BACKUPS_DIR` | `/backups` | Directorio de los backups |
| `PUID` / `PGID` | `1000` | Usuario y grupo con los que corre el contenedor. `PUID=0`: como root |
| `AUTO_RESTART` | — | Fuera de Docker: indica que algo vuelve a arrancar la app, para poder actualizarse sola |
| `STATUSMON_BOOTSTRAPS` | nodo público | Puntos de entrada a la red, separados por comas. Vacía: red privada |

Los parámetros de monitorización (intervalo, timeout, historial máximo, etc.) se configuran desde **Ajustes → Servidor** en el panel de admin, no mediante variables de entorno.

---

## Estructura de datos en `/data`

```
/data/
├── config.json          # Configuración de la app (intervalo, alertas, etc.)
├── sites.json           # Lista de sitios monitorizados
├── history.json         # Historial de checks (hasta 10 080 entradas por sitio)
├── heartbeats.json      # Último ping de cada tarea (heartbeat)
├── metrics.json         # Métricas del servidor (RAM, CPU, disco)
├── daily.json           # Resumen por día (un año largo, para los informes)
├── incidents.json       # Incidencias y sus notas
├── announcements.json   # Avisos y mantenimientos publicados a mano
├── clients.json         # Páginas por cliente (con la clave de sus enlaces)
├── apikeys.json         # Claves de API (solo su huella)
├── share.jpg            # Imagen al compartir el enlace
├── historico-AAAA.smz   # Histórico de más de un año, comprimido y cifrado
├── .archivekey          # Clave del histórico (generada automáticamente)
├── alerts.json          # Avisos enviados y pendientes
├── state.json           # Lo que StatusVerse recuerda entre reinicios
├── sessions.json        # Sesiones abiertas (no va en los backups)
├── .secret              # Clave de cifrado AES-256 (generada automáticamente)
├── .sessionkey          # Clave que firma las sesiones (generada automáticamente)
├── .vapid.json          # Claves VAPID para Web Push (generadas automáticamente)
├── .push-subs.json      # Suscripciones Web Push activas
├── .public-subs.json    # Las de los visitantes de la página pública
├── peers.json           # Nodos conocidos de la red
├── .nodekey             # Identidad de este nodo en la red (generada automáticamente)
├── favicons/            # Caché de favicons de los sitios
├── app/                 # Versiones instaladas por ZIP (la que corre y la anterior)
├── lang/                # Idiomas añadidos por ti (opcional, no van en los backups)
└── releases/            # ZIPs de versiones aplicadas (para descarga desde el panel)
```

Los backups van aparte, en `/backups` (`BACKUPS_DIR`). No incluyen `.secret` ni `.sessionkey`, pero sí la configuración y las claves de la red y de Web Push: guárdalos como datos privados.

Si `config.json` se daña y no hay ningún backup, el panel queda cerrado: arregla el archivo, o bórralo para empezar de cero (el panel pedirá una contraseña nueva).

> **Nunca borres `.secret`** — se usa para descifrar las contraseñas SMTP guardadas. Si se pierde tendrás que reconfigurar el correo.

---

## Actualizar

StatusVerse mira una vez al día si hay una versión nueva en GitHub y avisa **una vez por versión** por tus canales (webhook, correo y navegador). El panel lo muestra en **Ajustes → Sistema**, donde también se puede comprobar al momento o desactivar.

| Qué versión | Cómo se actualiza |
|---|---|
| Misma versión mayor (6.0 → 6.1) | Desde el panel con el ZIP, sola, o cambiando la imagen |
| Versión mayor (6.x → 7.0) | Cambiando la imagen del contenedor |

Una actualización por ZIP **no toca la imagen**: la versión nueva se guarda en `/data/app` y se arranca desde ahí, así que se mantiene aunque recrees el contenedor. Antes se copia `/data`; si la nueva no llega a arrancar, vuelve sola la anterior, y con **Volver a la anterior** lo haces tú. Cuando la imagen alcanza esa versión o la supera, manda la imagen.

### Desde el panel

1. En **Admin → Ajustes → Sistema**: indica la URL del ZIP o súbelo, y pulsa **Aplicar**.
2. El servidor se reinicia (necesita `restart: unless-stopped`) y la página se recarga.

### Sola

En **Ajustes → Sistema → Instalarlas solas**, a la hora que elijas. Viene desactivado. Solo instala versiones **firmadas** por quien publica StatusVerse y de la misma versión mayor. Fuera de Docker hace falta que algo vuelva a arrancar la app (pm2, systemd…) y definir `AUTO_RESTART=1`.

### Cambiando la imagen

```bash
docker compose pull && docker compose up -d
```

### Compilando desde el código

```bash
sh statusverse-vNUEVA/update.sh /ruta/a/statusmon
```

> Los datos en `/data` nunca se borran al actualizar.

### Publicar una versión firmada (mantenimiento)

```bash
node scripts/release-key.js          # una sola vez: crea la clave
node scripts/sign-release.js v6.0.0  # tras subir la etiqueta y crearse el release
```

La clave privada se queda cifrada en el equipo de quien publica (`~/.statusmon/`) y la pública va en `src/release-key.pub`. El segundo comando crea el ZIP a partir de la etiqueta local, lo firma y lo sube con su firma. Una versión sin firmar no se instala sola.

---

## Backup y restauración

```bash
# Backup del directorio de datos
tar czf statusmon-backup-$(date +%Y%m%d).tar.gz -C /opt/statusmon/data .

# Restaurar en una instalación nueva
tar xzf statusmon-backup-20240101.tar.gz -C /opt/statusmon/data
```

Si usas volumen Docker nombrado en vez de bind mount:

```bash
# Backup
docker run --rm -v statusmon_data:/data -v $(pwd):/backup alpine \
  tar czf /backup/statusmon-backup.tar.gz -C /data .

# Restaurar
docker run --rm -v statusmon_data:/data -v $(pwd):/backup alpine \
  tar xzf /backup/statusmon-backup.tar.gz -C /data
```

---

## Avisos

En **Ajustes → Notificaciones** se elige el canal general; cada servicio puede tener el suyo en **Editar → Avanzado**.

**Cronología de cada caída:** en la ficha del servicio, cada incidencia despliega qué falló y si cambió el error, por qué canales se avisó (y cuáles fallaron, con el motivo), lo que se calló y por qué (silenciado, dependiente, esperando a la red), cuándo volvió y cuánto duró. Solo se ve en el panel: a la página pública no sale nada de esto. Las caídas anteriores a la 6.0 solo tienen principio y fin.

**Confirmar antes de avisar** (Ajustes → Red, desactivado de serie): cuando un servicio va a darse por caído, StatusVerse pregunta a otros nodos. Si ellos sí llegan, el aviso espera: puede ser cosa de tu conexión. Si sigue fallando desde aquí pasados 15 minutos (configurable), avisa igualmente; y si la red no contesta, avisa como siempre.

- Solo se pregunta por fallos de conexión y errores 5xx, que es lo que otro nodo puede comprobar.
- Los nodos son de otras personas y reciben la dirección del servicio. Nunca la de los ocultos en la página pública, ni las privadas, ni las que lleven usuario, contraseña o parámetros.

Con **ntfy**, escribe la URL de tu canal (`https://ntfy.sh/mi-canal` o la de tu servidor). El título y las etiquetas se ponen solos. La prioridad elegida, de 1 a 5, es la de las caídas: los avisos menos graves nunca la superan.

### Avisos en la página pública

El botón del altavoz del panel publica lo que quieras contar en `/status` (y en su RSS): información, una incidencia o un **mantenimiento** con principio y fin. Mientras dura un mantenimiento, los servicios marcados no avisan ni cuentan como incidencia. Cada aviso admite novedades. Si solo afecta a servicios ocultos, no se publica.

Con **Permitir suscribirse**, los visitantes reciben esos avisos (y, si quieres, las caídas) como notificación del navegador, sin dejar correo ni ningún dato. Necesita `https`; en iPhone y iPad, además, hay que añadir la página a la pantalla de inicio.

### Orden de los servicios

De serie salen por nombre, con las caídas y los mantenimientos arriba. En **Ajustes → Apariencia → Orden de los servicios → A mi manera** se ordenan arrastrando (o con las flechas del teclado), con vista previa, y el orden vale también para el widget. **Las caídas suben arriba** se puede quitar para que nada cambie de sitio; las incidencias activas se siguen viendo en la cabecera. Lo nuevo entra al final. El panel, la pantalla y las páginas de cliente no cambian.

### Imagen al compartir el enlace

Al pegar el enlace de `/status` en WhatsApp, Telegram, Slack o una red social sale una tarjeta con tu título y una imagen. En **Ajustes → Apariencia → Imagen al compartir** se elige entre la que se compone con tu título y colores o una tuya (se recorta a 1200 × 630); se publica al guardar. Los enlaces de la tarjeta salen de la **Dirección de este panel** (Ajustes → Notificaciones, con ntfy) si está puesta, y entonces la imagen muestra también el dominio; si no, de la dirección que pida quien lee el enlace. Las páginas de cliente no llevan tarjeta. Los chats guardan las vistas previas un tiempo: un cambio puede tardar en verse.

---

## Informe mensual y páginas por cliente

**Ajustes → Informes** abre el informe de cada mes (`/informe`): disponibilidad, incidencias, tiempo caído y tiempo de respuesta medio por servicio. «Imprimir o guardar en PDF» lo deja listo para enviar. Además, el día 1 llega por tus canales el resumen del mes anterior (se apaga en **Ajustes → Notificaciones → Resúmenes**).

Ahí mismo se crean las **páginas por cliente** (`/cliente/<nombre>`): su logotipo, su color, un texto de bienvenida y solo sus servicios (elegidos uno a uno o por etiqueta), con su propio informe.

- Salen todos los servicios asignados al cliente, también los ocultos en la página general. Ninguno lleva direcciones ni motivos técnicos.
- De serie, solo se entra con su enlace, que lleva una clave. «Enlace nuevo» anula el anterior. Trátalo como una contraseña de solo lectura.
- Un cliente nunca ve nombres de servicios de otro. Un aviso general (sin servicios marcados) solo sale en las páginas de cliente si marcas «Mostrarlo también», y el formulario dice antes de publicar quién lo verá.
- Lo que no responde durante un mantenimiento es una **parada**: no resta disponibilidad y el informe la cuenta aparte.

Los informes salen del resumen diario. De antes de la 6.0 solo hay lo que ya estuviera guardado (hasta 90 días), y sin tiempos de respuesta.

**Informe por correo:** con el correo de cada cliente puesto, se le puede enviar desde su ficha y, si se activa, sale solo el día 1 con el del mes anterior (si falla, se reintenta cada hora hasta el día 3, y la ficha dice por qué). Usa el correo configurado en **Ajustes → Notificaciones** (SMTP, relay o envío directo), aunque los avisos por correo estén apagados. Con dirección pública configurada incluye el enlace a su informe; sin ella va solo el resumen en texto.

**Histórico a largo plazo:** pasados 400 días, el resumen diario, las incidencias, las paradas y los avisos salen de los datos vivos a un archivo por año (`/data/historico-AAAA.smz`), comprimido y cifrado. Los informes de esos meses siguen disponibles, y cada año se puede descargar en JSON desde Ajustes → Informes. La clave (`/data/.archivekey`) va en los backups junto a los archivos: sin ella no se pueden abrir, y con un backup entero sí. No son los datos de cada comprobación, que siempre han rotado.

---

## Idiomas

La aplicación está en **español** e **inglés**. Cada navegador ve el suyo (un navegador en otro idioma ve inglés) y se puede cambiar con el selector de la página pública, el acceso, o **Ajustes → Apariencia**. El idioma de los avisos (correo, ntfy, Telegram, resumen semanal) es aparte: **Ajustes → Notificaciones → Idioma de los avisos**, español de serie.

Para añadir otro, copia el diccionario inglés de tu instalación y tradúcelo:

```bash
curl -o fr.json http://localhost:3000/lang/en.json
```

En cada línea, la parte izquierda es la frase en español (no la cambies) y la derecha tu traducción. Ajusta `@name` (el nombre en el selector) y `@locale` (formato de fechas), deja los huecos `{0}`, `{1}` donde correspondan y guarda el archivo como `/data/lang/fr.json`. Aparece sin reiniciar. Lo que no traduzcas se ve en español, y el HTML y las comillas rectas se eliminan por seguridad (usa ’ “ ”).

---

## Modo pantalla

`/pantalla` muestra todos los servicios a la vez, con los caídos primero, y avisa si pierde la conexión. Para dejarlo en una tablet o una tele sin iniciar sesión, crea un token en **Ajustes → Datos** y pulsa **Copiar enlace de pantalla**. Quien tenga ese enlace ve los nombres y estados de todos los servicios, también los ocultos. Sin el enlace ni sesión, solo salen los públicos.

---

## Seguridad del acceso

En **Ajustes** se activa la verificación en dos pasos (TOTP) y se ven las sesiones abiertas. Guarda los códigos de recuperación: sin ellos y sin la aplicación de códigos no se puede entrar.

La página pública no muestra las direcciones de los servicios salvo que actives **Ajustes → Apariencia → Mostrar direcciones**.

Las páginas solo cargan código de la propia instalación (las tipografías e iconos vienen de Google Fonts y jsDelivr). El panel no se puede incrustar en otra web; la página de estado, el widget, la pantalla y las páginas de cliente sí. HTTPS y HSTS son cosa de tu proxy.

---

## Integraciones

Con un token creado en **Ajustes → Datos** (solo lectura, por la cabecera `Authorization: Bearer <token>`):

- `/metrics` — formato Prometheus
- `/api/integration/status` — resumen en JSON, para Home Assistant

El propio apartado da los fragmentos de configuración listos para copiar.

### Claves de API: desplegar sin falsas caídas y dar de alta solo

En **Ajustes → Datos → Claves de API** se crea una clave por cada herramienta, solo con lo que necesite: abrir mantenimientos (de los servicios que marques, o de todos) y dar de alta servicios. La clave se ve una vez; se envía por la cabecera `Authorization: Bearer smk_…`, y se quita desde el mismo sitio.

```bash
# Antes de desplegar: el fallo cuenta como parada y no se avisa. Acaba solo a los 15 minutos
curl -X POST https://status.example.com/api/v1/maintenance -H "Authorization: Bearer $CLAVE" \
  -H "Content-Type: application/json" -d '{"minutes":15}'

# Al terminar
curl -X DELETE https://status.example.com/api/v1/maintenance -H "Authorization: Bearer $CLAVE"
```

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/v1/services` | Los servicios al alcance de la clave: `id`, `name`, `kind`, `state` |
| POST | `/api/v1/maintenance` | `{"services":["nombre o id"],"minutes":15,"reason":"…","announce":true}`. Repetirlo alarga el mismo |
| DELETE | `/api/v1/maintenance[/:id]` | Termina los que abrió esa clave, o uno |
| POST | `/api/v1/services` | `{"name":"…","url":"…"}`, o `{"name":"…","type":"task","interval":86400,"grace":3600}` |

- `services` se puede omitir si la clave tiene sus servicios marcados (vale para todos ellos); con «todos los servicios» hay que decir cuáles. `minutes` va de 1 a 1440 y `announce` lo publica además en la página de estado.
- El alta devuelve el `id` y, en las tareas, la `pingUrl`. Repetirla devuelve el que ya existe, sin duplicarlo ni cambiarlo (la web se reconoce por su dirección y la tarea por su nombre).
- Lo que se da de alta nace **oculto** y sin etiquetas: desde el panel se decide si se enseña y a qué cliente. La clave puede abrir mantenimientos sobre lo que ella misma dio de alta.
- Quien tenga una clave con altas puede hacer que StatusVerse compruebe cualquier dirección que alcance, también de la red local, y ver si responde. Dásela solo a lo que sea tuyo.

### Cosmos Cloud

En **Ajustes → Datos → Cosmos**, con la dirección de tu Cosmos y una clave de API **de solo lectura**:

- **Rutas como servicios:** eliges cuáles añadir. Entran ocultas en la página pública. En las que exigen acceso, la comprobación web solo llega hasta el login.
- **Contenedores:** avisa si uno que estaba en marcha se para o deja de estar sano (tras 3 o 4 minutos, para no avisar mientras se actualiza) y cuando vuelve. Puedes excluir los que se paran a propósito. Si su servicio ya está caído, llega un solo aviso que dice además qué le pasa al contenedor.
- Si StatusVerse deja de poder leer Cosmos (clave caducada, sin conexión), también lo avisa.

La clave se guarda cifrada y no sale en las exportaciones. Hace falta un Cosmos con claves de API (0.24) y usar su **nombre de dominio**, no la IP. Si StatusVerse corre en el mismo servidor, evita que la consulta salga a internet:

```yaml
extra_hosts:
  - "cosmos.tudominio.com:host-gateway"
```

Una ruta se enlaza con su contenedor si apunta a él por nombre, o si es el único que publica el puerto de destino.

---

## Red StatusVerse

Varias instalaciones pueden unirse para comprobar, unas desde otras, si un servicio está caído de verdad. Se activa en **Ajustes → Red**.

- **Con URL pública**: apareces en `/network` y los demás te encuentran. Se publican tu URL, la región, la versión y cuántos servicios vigilas, no cuáles.
- **Sin URL**: usas la red sin aparecer en ella.
- **En una red local**: activa el modo bootstrap en una instalación y escribe su dirección en «Otros puntos de entrada» de las demás. Con `STATUSMON_BOOTSTRAPS=""` no se contacta con el nodo público.

La página `/network` tiene un **mapa en vivo**: cada nodo aparece en su continente (es lo único que declara; dentro de él la posición es orientativa), con un color según cuántos de sus servicios están operativos. Se actualiza cada 15 segundos y enseña las señales, altas y bajas que llegan mientras lo miras.

Cada nodo firma lo que dice y solo se le admite si su URL responde con esa misma identidad. La verificación cruzada necesita al menos dos nodos con unos 25 minutos de antigüedad y no llega a direcciones internas. Las versiones anteriores a la 5.9.0 no pueden unirse.

---

## API REST

Todos los endpoints con `*` requieren token JWT (header `Authorization: Bearer <token>`).
El token se obtiene con `POST /api/auth/login`.

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/api/auth/login` | — | `{"password":"…","code":"…"}` → devuelve `token` (`code` solo con verificación en dos pasos) |
| GET | `/api/status` | * | Estado actual de todos los sitios |
| GET | `/api/status/public` | — | Estado público (sin datos sensibles) |
| GET | `/api/sites` | * | Lista de sitios |
| POST | `/api/sites` | * | Añadir sitio |
| PUT | `/api/sites/:id` | * | Editar sitio |
| DELETE | `/api/sites/:id` | * | Eliminar sitio |
| GET | `/api/history/:id` | * | Historial de checks. Params: `?since=<ms>&until=<ms>` |
| GET | `/api/history/:id/csv` | * | Exportar historial como CSV. Params: `?since=<ms>&until=<ms>` |
| GET | `/api/stats/:id` | * | Estadísticas calculadas. Params: `?since=<ms>&until=<ms>` |
| GET/POST | `/api/heartbeat/<token>/ping` | — | Ping de una tarea. Params: `?status=ok\|fail&msg=<texto>&size=<bytes>&duration=<segundos>` |
| POST | `/api/sites/:id/ping-token` | * | Generar un token de ping nuevo (anula el anterior) |
| POST | `/api/check/:id` | * | Forzar comprobación inmediata |
| GET | `/api/health` | — | `{"ok":true,"version":"…","uptime":…}` — healthcheck público |
| GET | `/badge/:nombre` | — | Badge SVG con el estado de un servicio público (por nombre, id o equipo) |
| GET | `/status/rss.xml` | — | Incidencias de la página pública. Params: `?tag=<etiqueta>` |
| GET | `/api/incidents/:id` | * | Incidencias de un servicio |
| PUT | `/api/incidents/:id/:inicio` | * | Nota de una incidencia: `{"note":"…"}` (vacía la quita) |
| GET/POST | `/api/announcements` | * | Avisos publicados a mano: `{"kind":"info\|incident\|maintenance","title":"…","text":"…","services":["id"],"start":<ms>,"end":<ms>,"notify":true}` |
| PUT/DELETE | `/api/announcements/:id` | * | Editar o borrar un aviso |
| POST | `/api/announcements/:id/updates` | * | Novedad: `{"text":"…","resolve":true,"notify":true}` |
| GET | `/api/report/monthly` | * | Informe de un mes: `?month=2027-01&client=<id>` |
| GET/POST | `/api/clients` | * | Páginas por cliente |
| PUT/DELETE | `/api/clients/:id` | * | Editar o borrar un cliente |
| POST | `/api/clients/:id/key` | * | Enlace nuevo (anula el anterior) |
| GET | `/api/client/:nombre` | clave | Estado de sus servicios: `?k=<clave>` |
| GET | `/api/client/:nombre/report` | clave | Su informe: `?k=<clave>&month=2027-01` |
| GET/POST | `/api/keys` | * | Claves de API: `{"name":"…","scopes":["maintenance","create"],"services":["id"],"all":false}` |
| DELETE | `/api/keys/:id` | * | Quitar una clave |
| GET/POST/DELETE | `/api/v1/…` | clave | Mantenimientos y altas desde fuera (ver [Integraciones](#integraciones)) |
| GET | `/metrics` | token | Métricas para Prometheus |
| GET | `/api/integration/status` | token | Resumen para Home Assistant |
| GET | `/api/network/map` | — | Nodos visibles de la red |
| GET | `/api/nas` | * | Stats del servidor (RAM, CPU, disco, temperatura) |
| GET | `/api/releases` | — | Lista de versiones disponibles |
| POST | `/api/update/upload` | * | Subir ZIP de actualización |
| POST | `/api/update/apply` | * | Aplicar actualización pendiente |

Ejemplo de uso:

```bash
# Login y guardar token
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"password":"tu-contraseña"}' | jq -r .token)

# Ver estado de todos los sitios
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/status | jq

# Historial de las últimas 6 horas de un sitio
SINCE=$(date -d '6 hours ago' +%s%3N 2>/dev/null || date -v-6H +%s%3N)
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3000/api/history/SITE_ID?since=$SINCE" | jq
```

---

## Vigilar tareas (heartbeats)

Para copias de seguridad, cron y scripts: es la tarea la que avisa a StatusVerse, y si no avisa a tiempo salta la alerta.

1. En el panel, **Añadir → Tarea (heartbeat)**: indica cada cuánto se ejecuta y el margen antes de avisar.
2. Copia la **URL de ping** del editor. Es secreta: quien la tenga puede dar la tarea por hecha.
3. Llámala al final del script:

```bash
PING="http://localhost:3000/api/heartbeat/<token>/ping"
if ./copia.sh; then
  curl -fsS --retry 5 "$PING"
else
  curl -fsS --retry 5 -G "$PING" -d status=fail --data-urlencode "msg=la copia ha fallado"
fi
```

Las tareas nuevas nacen ocultas en `/status`; se pueden mostrar desde el editor.

Una tarea queda **Pendiente**, sin avisar, hasta su primer ping, al reanudarla, o si el plazo venció con StatusVerse apagado.

---

## Stats del servidor — notas

Las métricas se leen directamente de `/proc` del host (montado como `/host/proc:ro` en el contenedor). Sin agentes, sin instalar nada extra.

- **RAM**: `/proc/meminfo` — usa `MemAvailable` para el cálculo real de libre
- **CPU**: dos lecturas de `/proc/stat` separadas 200ms
- **Disco**: `df -B1 /` — volumen raíz del contenedor
- **Temperatura**: `/sys/class/thermal/thermal_zone*` con fallback a `/sys/class/hwmon`

Para exponer temperatura en Docker añade al `docker-compose.yml`:

```yaml
volumes:
  - /sys/class/thermal:/sys/class/thermal:ro
  - /sys/class/hwmon:/sys/class/hwmon:ro
```

---

## Conexiones salientes

Además de tus servicios y avisos, StatusVerse contacta con:

- `api.github.com`, para saber si hay una versión nueva (como mucho una vez por hora)
- `www.cloudflare.com`, para comparar la hora del servidor (cada 5 minutos)
- `ipwho.is`, al arrancar y solo si no has elegido región
- `rdap.org`, solo para los servicios en los que actives la caducidad del dominio
- La dirección del vigilante externo, si la configuras
- Tu Cosmos, si lo conectas
- Los servicios push de los navegadores (Google, Mozilla, Apple, Microsoft), si alguien activa las notificaciones
- Otros nodos, solo si activas la red

El navegador carga las tipografías y los iconos de `fonts.googleapis.com` y `cdn.jsdelivr.net`.

---

## Estructura del proyecto

```
statusmon/
├── src/
│   ├── server.js          # Backend Node.js + Express
│   ├── headers.js         # Cabeceras de seguridad
│   ├── boot.js            # Arranca la versión de /data y vuelve atrás si falla
│   ├── installer.js       # Instala el ZIP de una versión
│   ├── signature.js       # Firma de las versiones
│   ├── heartbeats.js      # Estado de las tareas (heartbeats)
│   ├── incidents.js       # Historial de incidencias y RSS
│   ├── announcements.js   # Avisos a mano y mantenimientos anunciados
│   ├── monthly.js         # Informe mensual
│   ├── clients.js         # Páginas por cliente
│   ├── apikeys.js         # Claves de API
│   ├── share.js           # Imagen y etiquetas al compartir el enlace
│   ├── archive.js         # Histórico a largo plazo
│   ├── confirm.js         # Confirmar caídas con otros nodos
│   ├── security.js        # Verificación en dos pasos (TOTP)
│   ├── sessions.js        # Sesiones abiertas
│   ├── integrations.js    # Prometheus y Home Assistant
│   ├── kuma.js            # Importación desde Uptime Kuma
│   ├── cosmos.js          # Rutas y contenedores de Cosmos (solo lectura)
│   ├── domain.js          # Caducidad de dominios (RDAP)
│   ├── push.js            # Web Push VAPID (RFC 8291, sin npm extra)
│   ├── metrics/           # Lectura de métricas del host
│   └── network/           # Red StatusVerse: identidad, descubrimiento y verificación
├── public/
│   ├── admin.html         # Panel de administración completo
│   ├── status.html        # Página de estado pública
│   ├── client.html        # Página de estado de un cliente
│   ├── report.html        # Informe mensual imprimible
│   ├── wall.html          # Modo pantalla
│   ├── aurora.css         # Diseño Aurora
│   ├── network.html       # Mapa y nodos de la red
│   ├── worldmap.js        # El mapamundi de esa página
│   ├── about.html         # Instalación, releases y badges
│   ├── widget.html        # Widget para incrustar
│   ├── manifest.json      # PWA manifest
│   ├── sw.js              # Service worker (cache + push handler)
│   └── *.svg / *.png      # Iconos
├── scripts/               # Clave y firma de las versiones
├── Dockerfile
├── docker-entrypoint.sh  # Arranque sin privilegios
├── docker-compose.yml
├── install.sh
└── README.md
```

---

## Licencia

MIT — úsalo, modifícalo y distribúyelo libremente.
