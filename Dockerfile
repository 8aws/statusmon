# Node 24 sale de los paquetes de Alpine: la imagen oficial de Node ya no se
# publica para ARM de 32 bits (Raspberry Pi), y esta imagen sí.

FROM alpine:3.23 AS deps
RUN apk add --no-cache nodejs npm
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM alpine:3.23
# icu-data-full: fechas y números en cualquier idioma. Sin npm en la imagen.
RUN apk add --no-cache nodejs icu-data-full unzip zip su-exec iputils-tracepath \
  && addgroup -S -g 1000 statusmon && adduser -S -u 1000 -G statusmon statusmon

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json .
COPY src/ ./src/
COPY public/ ./public/
COPY docker-entrypoint.sh /usr/local/bin/

# NO declaramos VOLUME ["/data"] a propósito:
# un VOLUME sin bind-mount explícito hace que Docker cree un volumen ANÓNIMO
# nuevo en cada `docker run`/recreate, que queda huérfano y se pierde (era la
# causa del borrado total al recrear el contenedor). La persistencia se controla
# SIEMPRE con bind-mounts del host en docker-compose.yml:
#   - /opt/statusmon/data:/data
#   - /opt/statusmon/backups:/backups   (BACKUPS_DIR, fuera del volumen de datos)

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
ENV BACKUPS_DIR=/backups

EXPOSE 3000

# El proceso corre sin privilegios (usuario 1000, o PUID/PGID)
ENTRYPOINT ["sh", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
