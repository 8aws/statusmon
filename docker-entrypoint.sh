#!/bin/sh
# Arranca StatusVerse sin privilegios. El contenedor empieza como root solo para
# poner a nombre de ese usuario las carpetas de una instalación anterior. Si no
# puede hacerlo con seguridad, sigue como root y lo dice en el registro.
set -e

PUID=${PUID:-1000}
PGID=${PGID:-1000}
DATA_DIR=${DATA_DIR:-/data}
BACKUPS_DIR=${BACKUPS_DIR:-/backups}

# Ya se ha arrancado con otro usuario (user: en compose), o se pide root
if [ "$(id -u)" != 0 ] || [ "$PUID" = 0 ]; then exec "$@"; fi

keep_root() {
  echo "[usuario] $1: StatusVerse sigue como root" >&2
  shift
  exec "$@"
}

su-exec "$PUID:$PGID" true 2>/dev/null || keep_root "el contenedor no permite cambiar de usuario" "$@"
# Con la red del anfitrión, un puerto bajo solo lo puede abrir root
low=$(cat /proc/sys/net/ipv4/ip_unprivileged_port_start 2>/dev/null || echo 1024)
[ "${PORT:-3000}" -ge "$low" ] || keep_root "el puerto $PORT solo puede abrirlo root" "$@"
mkdir -p "$DATA_DIR" "$BACKUPS_DIR" 2>/dev/null || true

# Cambia solo lo que aún no es suyo, sin seguir enlaces
give() {
  find "$@" \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown -h "$PUID:$PGID" {} + 2>/dev/null || true
}

# Solo carpetas que son claramente de StatusVerse: montar otra por error no debe
# acabar con todos sus archivos cambiados de dueño
if [ -z "$(ls -A "$DATA_DIR")" ] || [ -f "$DATA_DIR/config.json" ] || [ -f "$DATA_DIR/sites.json" ] || [ -f "$DATA_DIR/.secret" ]; then
  give "$DATA_DIR/"
else
  keep_root "$DATA_DIR no parece una carpeta de datos de StatusVerse" "$@"
fi
# De la de copias, solo ella y sus copias
give "$BACKUPS_DIR/" -maxdepth 0
for copy in "$BACKUPS_DIR"/backup-*; do
  if [ -e "$copy" ]; then give "$copy"; fi
done

# Lo que importa: que ese usuario pueda leer y escribir lo que hay
su-exec "$PUID:$PGID" sh -c '
  for dir in "$1" "$2"; do [ -w "$dir" ] || exit 1; done
  for f in "$1"/* "$1"/.[!.]*; do
    case "$f" in */lost+found|*/@eaDir) continue ;; esac
    [ -L "$f" ] || [ ! -e "$f" ] || { [ -r "$f" ] && [ -w "$f" ]; } || exit 1
  done' - "$DATA_DIR" "$BACKUPS_DIR" || keep_root "el usuario $PUID no puede escribir en $DATA_DIR o $BACKUPS_DIR" "$@"

exec su-exec "$PUID:$PGID" "$@"
