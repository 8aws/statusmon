# Changelog

Todos los cambios relevantes de StatusVerse (antes StatusMon) se documentan aquí.
Formato basado en [Keep a Changelog](https://keepachangelog.com/es/1.0.0/).

---

## [6.0.0] — 2027-01-01

**StatusVerse. Al actualizar:**
- Es una versión mayor: se actualiza **cambiando la imagen del contenedor** (`docker compose pull && docker compose up -d`; si la construyes tú, con `update.sh`). Un panel 5.x rechaza el ZIP de la 6.0.
- StatusMon pasa a llamarse StatusVerse. Tus datos, carpetas y contenedor no cambian. Los correos llegan con el asunto `[StatusVerse]`: si los filtras por `[StatusMon]`, cambia el filtro.
- Quien tenga el navegador en un idioma distinto del español verá la aplicación en inglés. Se cambia con el selector de idioma.
- El contenedor deja de ejecutarse como root: en el primer arranque, las carpetas de datos y copias pasan a ser del usuario 1000. Si algo tuyo lee esas carpetas desde fuera, ten en cuenta el cambio; `PUID`/`PGID` eligen otro usuario y `PUID=0` lo deja como antes.
- El panel ya no se puede incrustar en otra web. La página de estado, el widget, la pantalla y las páginas de cliente sí.

### Added
- **Idiomas**: español e inglés en todas las páginas, los mensajes de error, el RSS y los avisos. Selector en la página pública, el acceso, Red, Acerca de y Ajustes → Apariencia.
- **Idioma de los avisos** en Ajustes → Notificaciones.
- **Idiomas propios**: un archivo en `/data/lang/` añade otro, sin reiniciar.
- **Aviso de versión nueva**: comprobación diaria y un aviso por versión por los canales configurados. Activado de serie; se desactiva en Ajustes → Sistema.
- **Aviso de imagen atrasada**: el panel indica si el contenedor, al recrearse, volvería a una versión anterior.
- **Instalación automática** (desactivada de serie), a la hora elegida: solo versiones firmadas de la misma versión mayor.
- **Volver a la versión anterior** desde el panel; y sola, si la nueva no llega a arrancar.
- **Avisos a mano** en la página pública y en el RSS: información, incidencias y mantenimientos, con novedades, y sin nombres de servicios ocultos.
- **Mantenimientos anunciados**: mientras duran, sus servicios no avisan.
- **Suscripción de los visitantes** con notificaciones del navegador, sin correo ni datos personales (desactivada de serie).
- **Informe mensual** imprimible (o PDF): disponibilidad, incidencias, tiempo caído y tiempo de respuesta. Y un resumen el día 1 por los canales configurados (activado de serie).
- **Páginas por cliente** con su logotipo, color y solo sus servicios, accesibles con un enlace con clave.
- **Confirmar caídas con otros nodos** antes de avisar (desactivado de serie). El aviso nunca se pierde: sale pasado el plazo o si la red no contesta.
- **Informe por correo a cada cliente**: a mano o automático el día 1, con el SMTP o relay ya configurado.
- **Orden de la página pública** a tu gusto: arrastrando en Ajustes → Apariencia, con vista previa. También vale para el widget, y las caídas pueden seguir subiendo arriba. Por nombre de serie.
- **Imagen al compartir**: el enlace de la página de estado sale con tu título y una imagen (compuesta con tus colores, o la tuya) en chats y redes.
- **Mapa en vivo de la red** en `/network`: los nodos sobre un mapamundi, con las señales, altas y bajas según llegan. Sin mapas de terceros ni localizar a nadie por su IP.
- **Claves de API** para que un despliegue abra y cierre su mantenimiento, y para que otra web dé de alta lo que quiere vigilar (y reciba su identificador o URL de ping). Cada clave tiene sus permisos y sus servicios; lo dado de alta nace oculto.
- **Cronología de cada caída** en el panel: qué falló, a quién se avisó, qué avisos no llegaron y cuánto duró.
- **Histórico a largo plazo**: lo de más de 400 días se archiva por años, comprimido y cifrado, sigue saliendo en los informes y se puede descargar.
- **Cosmos Cloud**: sus rutas se añaden como servicios, y avisa si un contenedor se para o deja de estar sano. Con una clave de API de solo lectura.
- **Firma de las versiones** (Ed25519). Al subir o descargar un ZIP, el panel dice si la firma está comprobada.

### Removed
- El **webhook de emergencia** de Ajustes → Red: nunca llegó a enviarse a otros nodos, y hacerlo les habría dado la dirección con su clave. Si tenías una guardada, se descarta. Para que te avisen si StatusVerse se apaga está el vigilante externo (Ajustes → Notificaciones).

### Security
- El contenedor corre sin privilegios.
- Cabeceras de seguridad (política de contenido, anti-incrustado del panel, `nosniff`, referente) y sin `X-Powered-By`.
- Node 24 en lugar de Node 20, ya sin soporte; la imagen ya no incluye npm.
- Dependencias fijadas con `package-lock.json` y actualizadas (entre ellas nodemailer 11): sin avisos conocidos de `npm audit`.

### Changed
- **Nuevo nombre: StatusVerse** en pantallas, avisos, correos, app instalable y documentación; el ZIP de cada versión pasa a ser `statusverse-vX.Y.Z.zip`. No cambian las rutas, las métricas de Prometheus, el nombre con el que se identifica ante las webs vigiladas ni nada de lo guardado.
- La imagen de Docker pasa a llamarse `espiralvex/statusverse`. Se sigue publicando además como `espiralvex/statusmon`, así que las instalaciones existentes no tienen que cambiar nada.
- Los fallos durante un mantenimiento ya no restan disponibilidad ni cuentan como caídas: son paradas, que se guardan y muestran aparte.
- Las direcciones ya no se envían a otros nodos en cada comprobación fallida, sino solo al confirmar una caída (si se activa) o al pulsar el botón; y nunca con usuario, contraseña o parámetros.
- El resumen diario, las incidencias y los avisos terminados siguen a mano 400 días (antes 90) y después pasan al histórico. La página pública sigue enseñando lo mismo.
- La actualización por ZIP ya no escribe sobre la imagen: cada versión se guarda en `/data/app`, así que sobrevive a recrear el contenedor.
- Las versiones mayores se actualizan cambiando la imagen; el ZIP las rechaza.

### Fixed
- Las notificaciones push no se mostraban: su manejador estaba dentro del de las peticiones y no se registraba al despertar la aplicación. Pasaba desde la primera versión.

---

## [5.10.0] — 2026-12-30

**Al actualizar:** tendrás que iniciar sesión una vez, el panel y `/status` pasan al diseño Aurora (el de siempre sigue en Ajustes → Apariencia) y `/status` deja de mostrar las direcciones.

### Added
- **Tema Aurora**: fondo de luces que cambia con el estado, iconos grandes y, en la página pública, anillo de servicios operativos y tarjetas en mosaico.
- **Notas en las incidencias** — desde el detalle del servicio; se publican en `/status` y en el RSS.
- **Modo pantalla** (`/pantalla`) para una tablet o una tele: todos los servicios a la vez, sin desplazar, y aviso claro si se pierde la conexión. Con el enlace de Ajustes → Datos se ven también los ocultos.
- **Avisos del servidor** — disco, memoria y CPU al límite, por los mismos canales que los servicios (Ajustes → Notificaciones).
- **Dependencias entre servicios** — «depende de»: si cae el router o el proxy, avisa solo él, y el panel dice por quién cae cada uno.
- **Recordatorios** mientras algo siga caído, **silenciar** un servicio durante horas o días y botón «Silenciar 1 h» en las notificaciones de ntfy.
- **Resumen semanal** con la disponibilidad, lo que ha fallado y lo que caduca pronto.
- **Vigilante externo** — StatusMon llama cada pocos minutos a una dirección para que otro avise si se apaga.
- **Caducidad del dominio** (por servicio; pregunta a rdap.org).
- **Petición HTTP a medida** — método, cabeceras, cuerpo y códigos correctos.
- **Copias:** el ping admite `size` y `duration`, y puede avisar si la copia pesa mucho menos de lo habitual.
- **Historial de incidencias** en `/status` y canal **RSS** en `/status/rss.xml`.
- **Prometheus** (`/metrics`) y **Home Assistant** (`/api/integration/status`) con un token de solo lectura.
- **Importar de Uptime Kuma** desde su copia en JSON.
- **Verificación en dos pasos** (TOTP) con códigos de recuperación.
- **Sesiones abiertas** — verlas y cerrarlas; «salir» anula la sesión también en el servidor.
- **Historial de 90 días en `/status`** — una barra por día en lugar de las últimas comprobaciones (30 días en el móvil). Se guarda como resumen diario en `daily.json`; al actualizar se rellena con lo que quede en el historial.
- **Botón «Probar»** al dar de alta un servicio, y tipo de servicio elegido con iconos.
- **Lo caído, arriba** — el panel muestra qué servicios fallan nada más entrar y los pone primero en su grupo.
- **Zona horaria configurable** (Ajustes → Servidor) para las ventanas de mantenimiento y las fechas de los correos. Sin elegir ninguna se usa la del servidor, como hasta ahora. El editor indica en qué zona están las horas y permite usar la de tu navegador.
- Las ventanas de mantenimiento pueden cruzar la medianoche (de 23:00 a 01:00).

### Changed
- **Aurora es el diseño de serie** en el panel, `/status`, el acceso, Red y Acerca de. El de siempre se recupera en Ajustes → Apariencia → «Clásico» (uno para el panel y otro para la página pública).
- **La página pública ya no muestra las direcciones** de los servicios. Se recuperan en Ajustes → Apariencia → «Mostrar direcciones», siempre sin usuario, contraseña ni parámetros.
- Las insignias `/badge/…` se piden por nombre, id o equipo completo, no por un trozo cualquiera de la dirección.
- **Gráficas del panel** en línea: un pico aislado se recorta y se marca en vez de aplastar el resto.
- **Móvil:** `/status` muestra estado, tiempo de respuesta y uptime; en el panel los nombres salen completos, cada tarjeta lleva esos datos y las acciones están tras «⋯».
- **Panel más compacto:** las métricas del servidor van en una tira que oculta las que no tienen dato.

### Fixed
- Al caducar la sesión, el panel no abría la ventana de acceso.
- La incidencia activa de `/status` contaba el tiempo desde la última comprobación; ahora, desde que empezó la caída.
- Las insignias `/badge/…` podían quedarse con un estado antiguo en los navegadores que ya habían abierto StatusMon.
- **Las comprobaciones van en paralelo** (hasta 25 a la vez): un servicio lento o caído ya no retrasa a los demás ni sus avisos.
- **Los avisos sobreviven a un reinicio** — no se repite el «caído», el «recuperado» llega aunque el servicio volviera con StatusMon apagado y un aviso sin entregar se reintenta al arrancar.
- El aviso de mantenimiento de `/status` no se mostraba a los visitantes.
- Una ventana de mantenimiento en curso se refleja como tal en `/status` y en la red.
- Reordenar los servicios no se guardaba.
- Correo: el modo «Directo» no entregaba, y el SMTP propio no usaba STARTTLS ni codificaba bien asuntos con acentos.
- Las direcciones IPv6 escritas entre corchetes fallaban en comprobaciones y webhooks.
- Ocultar el uptime o el tiempo de respuesta en `/status` no los ocultaba; ahora tampoco se envían.
- «Borrar todos los backups» fallaba en Docker.
- Telegram rechazaba avisos de servicios con `_` en el nombre o la dirección.
- Un fallo pasajero al leer `sites.json` ya no restaura una copia antigua.

---

## [5.9.2] — 2026-12-30

⚠️ **Actualización de seguridad recomendada.** Después de actualizar tendrás que iniciar sesión una vez.

### Security
- **La clave que firma las sesiones ya no va en los backups** y se renueva al actualizar, así que los backups anteriores dejan de servir para entrar. Si has compartido alguno, cambia además la contraseña: el backup contiene su huella cifrada.
- **Una configuración ilegible ya no deja el panel abierto** — si `config.json` está dañado o no se puede leer, se usa la última versión buena o la de un backup; si no hay ninguna, el panel se cierra hasta que se arregle.
- Las respuestas de error ya no incluyen detalles internos del servidor.

---

## [5.9.1] — 2026-12-30

⚠️ **Actualización de seguridad: instálala cuanto antes**, sobre todo si se puede entrar en tu StatusMon desde internet. Afecta a todas las versiones anteriores. Después de actualizar tendrás que iniciar sesión una vez.

### Security
- **Acceso al panel** — cambiar la contraseña exige tener la sesión abierta y escribir la actual, y al hacerlo se cierran las demás sesiones. Si sospechas que alguien ha podido entrar, cambia la contraseña.
- **Límite de intentos de acceso** más estricto, también detrás de un proxy inverso.
- El panel y las páginas públicas tratan como texto todo lo que llega de las webs vigiladas y de los datos importados.
- Tras iniciar sesión solo se vuelve a páginas del propio StatusMon.
- Descargar y borrar backups se limita a los de la lista.
- La API de configuración y la exportación ya no incluyen datos de la contraseña de acceso, y la importación no puede cambiarla.
- El panel antiguo (`/index.html`) lleva ahora al actual.

### Fixed
- **Avisos que se perdían** — correo, webhook y push se envían por separado: si uno falla, los demás salen igual. Lo que no se entrega se reintenta durante unos 45 minutos, en orden e indicando hace cuánto ocurrió.
- **Uptime exacto** — se guardan todas las comprobaciones. Antes se omitían las parecidas a la anterior y el porcentaje salía más bajo de lo real. El historial ya guardado no se puede corregir: el dato se ajusta según entran registros nuevos.
- «Tiempo caído estimado» usa la duración real de cada caída.
- **Servicios que se quedaban en «OK»** — una redirección mal formada o una respuesta que no terminaba nunca dejaban la comprobación a medias, sin avisar. Ahora cuentan como caída.
- **El diagnóstico congelaba la aplicación** hasta 20 segundos cada vez que caía un servicio.
- **Backup automático** — con intervalos de 25 días o más se disparaba sin parar, y con cualquiera volvía a empezar la cuenta en cada reinicio. Ahora depende de la fecha del último.
- La rotación de backups conserva los más recientes; antes podía borrar el que acababa de hacer.
- La página pública respondía muy despacio si había una contraseña de correo guardada.
- Actualizar desde el panel ya no pierde las últimas comprobaciones, y avisa si la versión nueva necesita actualizar la imagen de Docker.

---

## [5.9.0] — 2026-12-30

A partir de la v6.0, StatusMon se llamará **StatusVerse**. Es el mismo proyecto: el nombre nuevo ya aparece junto al actual, y esta versión sabe actualizarse a los ZIP `statusverse-…`.

### Security
- **La red solo admite nodos que demuestran quiénes son** — ⚠️ si tienes la red activada, actualiza cuanto antes. `/api/peer/heartbeat` aceptaba cualquier dato sin comprobarlo y podía insertar código en `/network` y en el panel. Ahora se exige una firma válida y que la URL responda con esa misma identidad; todo lo recibido se valida y se escapa.
- Eliminado `/api/peer/trace`: era público, no se usaba y podía bloquear el servidor hasta 20 segundos.
- La comprobación de URLs para otros nodos rechaza también nombres que apuntan a direcciones internas.
- **El historial en CSV pide iniciar sesión** — cualquiera podía descargar `/api/history/<id>/csv` sin contraseña. ⚠️ Si lo descargas con un script, añade el token de sesión.
- **Las tareas nuevas nacen ocultas en `/status`** — su nombre revela qué copias o procesos hay. Las que ya existían no cambian; se pueden mostrar desde el editor.
- **Lo oculto deja de asomar en público** — `/badge/…` encontraba también los servicios ocultos, y la lista pública de etiquetas incluía las suyas. ⚠️ Los badges de servicios ocultos pasan a «desconocido».
- `/badge/…` escapa el nombre recibido en la URL, que se insertaba tal cual en la imagen.
- El CSV neutraliza los textos que Excel interpretaría como fórmulas.

### Added
- **Icono y color por tipo de servicio** — web (azul), tarea (magenta) y TCP, SSL o DNS (gris), en el panel y en la página pública. Los colores no coinciden con los de estado.
- **Filtro por tipo** — Webs, Tareas y Otros, con su número en el panel, que recuerda la elección. También en `/status`. Solo aparece si hay más de un tipo.
- **Prioridad de ntfy elegible** — la de las caídas, de 1 a 5, en Ajustes → Notificaciones y por servicio en Avanzado. Los avisos menos graves nunca la superan.
- **Red local** — «Otros puntos de entrada» en Ajustes → Red une varias instalaciones propias sin pasar por el nodo público. La variable `STATUSMON_BOOTSTRAPS` sustituye al nodo público o, vacía, lo desactiva.
- El panel avisa si los demás nodos no pueden abrir tu URL pública.
- **Colores originales** — nuevo preajuste en Apariencia para quitar el tema de la página pública.

### Fixed
- **La red entre instancias no llegaba a conectar** — las firmas se generaban mal y todos los registros se rechazaban, así que cada instalación solo se veía a sí misma. Ahora los nodos se descubren, se ven con su versión, región y número de servicios reales, salen de la lista al caer y vuelven solos. ⚠️ Las versiones anteriores no pueden unirse.
- **Releases y aviso de actualización** — la lista se había quedado en la 5.6.16 y el panel no avisaba de versiones nuevas. Ahora se consulta GitHub, como mucho una vez por hora, y no se ofrecen descargas que ya no existen.
- **Instrucciones de instalación** — la página y el README usan la imagen de Docker Hub, abren el puerto e incluyen la carpeta de backups. El generador creaba un `docker-compose.yml` que no arrancaba sin el código fuente.
- `install-zima.sh` ignoraba `--port` y, sin ser root, guardaba los datos en una carpeta distinta de la que decía.
- Al guardar los ajustes ya no se rellena sola la URL pública con la dirección desde la que abres el panel.
- La red ya no cuenta como «caída» una dirección que no puede comprobar.
- Guardar los ajustes ya no fija los colores claros en la página pública si no los has elegido. Si ya te pasó, usa «Colores originales».
- Con fondo claro, la página pública adapta también bordes, etiquetas y textos secundarios, que quedaban oscuros.
- En móvil, el selector de orden, los botones del detalle y la cabecera de la página pública ya no se salen de la pantalla.
- El CSV respeta el periodo elegido en el detalle.

---

## [5.8.1] — 2026-12-29

### Added
- **Tipo «Tarea (heartbeat)» en el panel** — para vigilar copias de seguridad, cron y scripts: intervalo en minutos, horas o días (hasta 1 año), margen configurable antes de avisar y URL de ping lista para copiar, con ejemplos de `curl`.
- **Fallo explícito** — `?status=fail&msg=…` avisa al momento con el mensaje del script, sin esperar a que venza el plazo.
- **Ping por GET** además de POST.
- **Webhook ntfy nativo** — título, prioridad (5 en caídas y SSL crítico, 4 en aviso SSL, 3 en recuperación) y etiquetas. La configuración actual de tipo «Genérico» sigue enviando exactamente el mismo JSON a la misma URL.

### Changed
- **Ajustes reorganizados** en Servidor, Notificaciones, Datos, Sistema, Red y Apariencia: desaparece «General», Correo se integra en Notificaciones y las copias tienen su pestaña Datos, con «Crear backup ahora».
- **La URL de ping usa un token secreto** en lugar del id del monitor, que es público en `/api/status/public`. ⚠️ Las URLs `/api/heartbeat/<id>/ping` dejan de funcionar: copia la nueva desde el editor. El token se puede regenerar.
- Los heartbeats se evalúan **cada minuto** y avisan en cuanto vence el plazo; antes una tarea diaria fallida podía tardar días en avisar. Su historial guarda una entrada por señal, así que el uptime refleja ejecuciones correctas.

### Fixed
- **Falsa caída de heartbeats al reiniciar** — el último ping se guarda en `heartbeats.json`. Una tarea nueva, reanudada o cuyo plazo venció con StatusMon apagado queda «Pendiente» en vez de caída.
- El aviso de «recuperado» de un heartbeat sale al recibir el ping, también si la caída fue anterior a un reinicio.
- **El webhook global usa su propio tipo en todos los sitios** — en los sitios editados alguna vez desde el panel se enviaba en formato Discord aunque su webhook propio estuviera desactivado.
- El Chat ID de Telegram propio de un sitio ya se aplica.
- Los ajustes guardados en los primeros segundos tras arrancar ya no se pierden al detectar el continente.
- Los webhooks tienen un límite de 10 s y registran las respuestas de error.
- Los mensajes de error se escapan en el panel, y Esc cierra «Nuevo servicio».

---

## [5.8.0] — 2026-06-28

Revisión integral de la interfaz (legibilidad, eficiencia de información y elegancia), validada en preview en vivo.

### Added
- **Ordenación de la lista (admin)** — selector con 6 criterios (manual/arrastre, nombre A-Z, estado con caídos primero, t. respuesta, uptime, nº de caídas), preferencia persistida.
- **Grupos de etiqueta colapsables** — cada etiqueta se pliega/despliega y recuerda su estado, para ocultar de la vista las webs de una etiqueta.
- **Iconografía Tabler unificada** — toda la app pasa de la mezcla de emoji/símbolos a un set de iconos de línea coherente, cargado por webfont y **cacheado en el Service Worker** (junto a Google Fonts) para servir desde caché interna tras la primera carga.

### Changed
- **Color de aviso neón** — el ámbar de degradado/mantenimiento (marrón `#c97a00` en claro / apagado en oscuro) pasa a amarillo-ámbar neón, claramente distinto del rojo.
- **Tipografía más legible** — micro-labels 8→9px, texto de lectura 11→12px.
- **Fila de sitio más ligera** — de 6 a 4 iconos de acción; pausar y mantenimiento general se trasladan al editor.
- **Etiquetas más limpias** — dedupe de tecnologías detectadas (sin `cloudflare`+`Cloudflare`) y distinción visual entre tus etiquetas (acento) y los badges auto-detectados (muted).
- **Barra de relojes adaptativa (admin)** — si las 3 fuentes están sincronizadas (<1s) muestra solo la hora del servidor; si hay desfase, despliega las tres.

---

## [5.7.4] — 2026-06-17

### Added
- **Reloj del servidor en tiempo real** — la página pública muestra la hora del servidor en la cabecera (sincronizada vía nuevo endpoint `/api/time`, con compensación del round-trip), reforzando que la información es en vivo.
- **Barra de sincronización horaria en el admin** — tres relojes lado a lado (servidor / navegador del usuario / referencia online independiente vía Cloudflare) con indicador de desfase en color (verde <1s, ámbar <5s, rojo mayor). Revela de un vistazo si el reloj del servidor se ha desviado de la hora real.

---

## [5.7.3] — 2026-06-17

### Fixed
- **Una URL malformada ya no puede tumbar la app** — introducir solo un hostname (p.ej. `www.uverse.es`) sin esquema dejaba una URL inválida que podía crashear el proceso en bucle al arrancar, obligando a editar los archivos a mano. Ahora:
  - Las URLs se **normalizan y validan al guardar** (POST/PUT): a un hostname suelto se le antepone `https://`; los esquemas especiales (`tcp://`, `ssl://`, `dns://`, `heartbeat:`) se preservan; una URL irrecuperable se rechaza con 400 en vez de guardarse.
  - El **bucle de comprobaciones** envuelve cada sitio en try/catch: un sitio problemático ya no aborta el ciclo del resto.
  - **Red de seguridad de proceso** (`uncaughtException`/`unhandledRejection`): cualquier error aislado se registra y la app sigue en marcha, en lugar de caerse.

### Changed
- **GitHub Actions actualizadas** a sus últimas versiones (checkout v6, docker/* v4–v7, action-gh-release v3), eliminando el aviso de deprecación de Node 20 en el runner.

---

## [5.7.2] — 2026-06-17

### Added
- **Fallback de protocolo http↔https con aviso** — si un check http/https falla, se reintenta automáticamente con el esquema opuesto. Si el otro responde, el sitio se considera operativo y se avisa al usuario (badge ⚠ en la lista y mensaje en el detalle) de que la URL configurada usa el protocolo equivocado, con la corrección sugerida.
- **Mantenimiento general por sitio** — además de las ventanas programadas, cada sitio tiene un interruptor de mantenimiento indefinido (botón 🔧 en la fila y casilla en el editor) que silencia sus alertas hasta desactivarlo (p.ej. un contenedor parado), sin dejar de comprobar el estado. Se refleja en la página pública como mantenimiento, no como caída.

### Changed
- **Check de uptime más ligero** — ya no se descarga el cuerpo de la respuesta cuando no hay comprobación de contenido configurada; basta el código de estado de las cabeceras. Evita transferir MB inútiles y atascos a mitad de stream que provocaban falsos "caído".

### Fixed
- **Timeout por defecto roto en sitios nuevos** — había una clave `defaultTimeout` duplicada en la config (`10000` y `10`) y un uso inconsistente (ms vs segundos×1000). Un sitio creado sin timeout explícito quedaba con 10 ms y daba "caído" siempre. Unificado a milisegundos en toda la base de código.

---

## [5.7.1] — 2026-06-15

### Added
- **Control de “Volcado de seguridad” en la UI** — la opción `safetyFlushHours` (introducida en 5.7.0, solo accesible vía `config.json`) ahora tiene campo en Ajustes → General → Almacenamiento, junto a “Guardar historial”. Permite ajustar cada cuántas horas se fuerza la escritura de historial y métricas a disco sin editar archivos.

### Fixed
- **Etiquetas obsoletas de backups** — la UI mostraba “Backups en /data/backups” y el actualizador mencionaba `/data/backups/`, rutas que cambiaron al separar los backups con `BACKUPS_DIR` (`/backups`). Textos corregidos para no inducir a error.

---

## [5.7.0] — 2026-06-15

### Added
- **Escritura crash-safe (`atomicWriteFileSync`)** — `config.json`, `sites.json`, `history.json` y `metrics.json` se escriben ahora a un archivo temporal + `fsync` + `rename` atómico + `fsync` del directorio. Un corte de luz ya no puede dejar un `.json` a medias o a 0 bytes.
- **Recuperación automática al arranque** — si un archivo de datos aparece vacío o corrupto, se preserva como `.corrupt-<ts>` (nunca se sobrescribe con defaults) y se intenta restaurar desde el backup más reciente válido. Aplica a config, sites, history y metrics.
- **Volcado de seguridad periódico (`safetyFlushHours`, por defecto 24h)** — fuerza la escritura de historial y métricas a disco cada N horas, independientemente de `historyFlushMode`, para acotar la pérdida ante un fallo de energía.
- **`BACKUPS_DIR` configurable** — permite ubicar los backups en un volumen separado de `/data` (por defecto `/backups` en Docker) para que una pérdida del volumen de datos no se lleve también las copias.

### Changed
- **Backup automático activado por defecto** — `autoBackupInterval` pasa de `0` (desactivado) a `7` días (semanal).
- **Dockerfile sin `VOLUME ["/data"]`** — evita que Docker cree volúmenes anónimos huérfanos al recrear el contenedor (causa de pérdida total de datos). La persistencia se controla siempre con bind-mounts explícitos del host.
- **docker-compose** — bind-mount de datos obligatorio + bind-mount separado para backups (`/backups`), documentado para Docker genérico y ZimaOS.

---

## [5.6.16] — 2026-06-09

### Fixed
- **iOS input zoom** — los campos de texto y selects tenían `font-size:12px`; iOS hace zoom automático en cualquier input < 16px. Ahora se fuerza `font-size:16px` en el breakpoint ≤560px, eliminando el salto de viewport al enfocar un campo en iPhone/iPad.
- **Header en iPhone** — a 375–480px el `header-right` podía desbordarse en dos filas (muchos botones). Se oculta `#lastCheckInfo`, se reduce el gap a 5px y se compactan `.btn` y `.btn-icon`, logrando que todo quepa en una sola línea.
- **Settings tabs** — el panel de ajustes tiene 7 pestañas (General, Servidor, Alertas, Correo, Sistema, Red, Estado público) que no caben en 327px. Ahora el contenedor es `overflow-x:auto; flex-wrap:nowrap` con scroll horizontal sin scrollbar visible.
- **Heatmap overflow** — la tabla del heatmap tiene 24 columnas y puede superar el ancho de la pantalla. Se añade `overflow-x:auto` al contenedor `#d-heatmap` y se reduce el padding de `.chart-card` en móvil para maximizar el espacio disponible.
- **Kbd-hint en móvil** — el panel de atajos de teclado (fijo abajo-derecha) es irrelevante en pantallas táctiles y podía tapar contenido. Se oculta con `display:none` en ≤480px.

---

## [5.6.15] — 2026-06-09

### Added
- **Heatmap de disponibilidad** — grid 7 días × 24 horas coloreado por tiempo de respuesta medio. Revela patrones temporales (degradación nocturna, picos por hora). Se muestra en el panel de detalle de cada sitio cuando hay suficiente historial.
- **Anomaly detection** — el servidor calcula z-score sobre las últimas 288 comprobaciones. Si el tiempo actual supera media+2.5σ, el sitio se marca como *Degradado* (dot naranja, texto "Degradado") sin necesidad de configurar umbrales manuales.
- **Redirect chain** — `checkHttp` sigue los saltos HTTP/HTTPS manualmente, capturando URL, código de estado y tiempo de cada redirect. Se visualiza en el panel de detalle con flechas y colores.
- **Verificación de contenido** — nueva opción por sitio en Ajustes → Avanzado: si el texto requerido no aparece en la respuesta, se marca como caído (útil para detectar errores 200 con página de error).
- **Cabeceras CDN ampliadas** — `detectStack` captura y muestra `CF-Ray`, `Age`, `Via`, `X-Cache-Status` en el panel de detalle.

---

## [5.6.14] — 2026-06-09

### Fixed
- **Descarga de backups** — reescrita en Node.js puro (sin binario `zip` externo). Ya no genera `.zip.txt` de 9 bytes en Alpine. Compatible con todas las imágenes sin dependencias adicionales.
- **Updater** — `downloadToFile()` sigue redirecciones 301/302/307/308 (GitHub Releases usa S3 via 302).

---

## [5.6.11] — 2026-06-09

### Added
- **Descarga de backups** — botón ⬇ en cada backup del panel de Sistema.
- **Restaurar desde backup** — sube un ZIP de backup en cualquier instancia para restaurar sitios, histórico y ajustes. Útil para migrar entre máquinas.
- Backup automático del estado actual antes de cada restauración.

> Nota: `.secret` (clave AES del SMTP) no se incluye en backups — la contraseña SMTP debe reintroducirse tras restaurar en una instancia nueva.

---

## [5.6.10] — 2026-06-09

### Changed
- **Badge de actualización** — clic en el badge ↑ vX.Y abre ajustes, rellena la URL y descarga el ZIP automáticamente.
- **Versión del header dinámica** — ya no hardcodeada; siempre muestra la versión real instalada.

### Fixed
- Header mostraba `v5.6.6` independientemente de la versión instalada.

---

## [5.6.9] — 2026-06-09

### Fixed
- **ZimaOS: ruta de datos corregida** — volumen usa `/root/AppData/statusMon` (ruta absoluta) en lugar de `$HOME/AppData/statusMon` que docker-compose no expande en Custom Install.
- **ZimaOS: puerto fijo `3000`** — eliminada la sintaxis `${WEBUI_PORT:-3000}` que el parser de ZimaOS no soporta; se usa `3000` directamente.
- **ZimaOS: `index: /admin`** — el icono de la app abre directamente el panel de administración.
- **Status page: botón "Administrar" sin contraseña** — si no hay contraseña configurada, el botón redirige directamente a `/admin` sin mostrar el modal de login.

---

## [5.6.8] — 2026-06-09

### Added
- **Imagen Docker Hub** — `espiralvex/statusmon:latest` (multi-arch: amd64, arm64, arm/v7). Instalación sin código fuente ni build local.
- **GitHub Actions** — `.github/workflows/docker-publish.yml` construye y publica en Docker Hub automáticamente al hacer push de un tag `v*`. También crea la GitHub Release y adjunta el ZIP.
- **`docker-compose.yml` usa `image:`** en lugar de `build:` — `docker compose up -d` descarga la imagen directamente, sin compilar.
- **ZimaOS App Store funciona al 100%** — `docker-compose.zima.yml` ya no necesita `build:`. Custom Install → pegar YAML → done.
- **`install.sh` e `install-zima.sh` sin `--build`** — arrancan en ~30s (pull de imagen) en lugar de 1-2 min.
- **URLs de releases migradas a GitHub** — `releases.json`, `about.html` y todos los enlaces de changelog apuntan a `github.com/8aws/statusmon/releases`.

---

## [5.6.7] — 2026-06-09

### Fixed
- **Rutas ZimaOS corregidas** — `docker-compose.zima.yml` e `install-zima.sh` ahora usan `~/AppData/statusMon/` (`$HOME/AppData/statusMon`) en lugar de `/DATA/AppData/statusmon`. Coincide con la ruta real que crea ZimaOS 1.6.x para los datos de apps.
- **Instrucciones ZimaOS actualizadas** — `about.html` refleja la ruta correcta y los pasos apuntan a `~/statusmon-v5.6.7/` en lugar de `/DATA/`.
- **`install-zima.sh` expande `$HOME` a ruta absoluta** antes de pasarla a docker-compose para evitar problemas de expansión de variables en distintas versiones del engine.

---

## [5.6.6] — 2026-05-30

### Added
- **Historial de 7 días** — `maxHistory` sube de 500 a 10 080 entradas (7 días a checks de 1 min). Las instalaciones existentes empiezan a acumular historia desde la actualización.
- **Selector de rango temporal** en el detalle de cada sitio — botones 1h / 6h / 24h / 7d / Todo que filtran el gráfico y la tabla por ventana de tiempo en lugar de por conteo de entradas.
- **Rango personalizado** (⊞ Personalizado) — selector desde/hasta con fecha y hora para ver exactamente una ventana de interés, por ejemplo la hora posterior a un despliegue.
- **Resumen del rango** — línea bajo el gráfico que muestra N checks · duración del tramo · % uptime · media · P95 para los datos visibles.
- **Tabla sin paginación fija** — muestra hasta 100 checks del rango activo, con botón "Ver todas (N) ↓" para expandir.
- **CSV filtrado por rango** — el botón ↓ CSV exporta exactamente el tramo seleccionado.
- **`/api/history/:id?since=&until=`** y **`/api/stats/:id?since=&until=`** — filtros de timestamp en los endpoints de historial y estadísticas.

---

## [5.6.5] — 2026-05-26

### Fixed
- **Versión en ejecución siempre aparece como disponible** — `/api/releases` ahora incluye siempre la versión actualmente corriendo y la marca como `available: true` y `current: true`, independientemente de si existe el ZIP en disco. Resuelve el problema de "bootstrap gap" donde la primera versión con el nuevo sistema de almacenamiento no encontraba su propio ZIP.
- **Migración automática de ZIPs antiguos** — al arrancar, si existen ZIPs en la antigua ubicación `public/releases/` se copian automáticamente a `DATA_DIR/releases/` (una sola vez). Facilita la transición desde v5.6.3 o anteriores sin intervención manual.

---

## [5.6.4] — 2026-05-26

### Fixed
- **Releases no persistían tras actualizar** — los ZIPs de release ahora se almacenan en `DATA_DIR/releases/` (carpeta bind-mounted) en lugar de `public/releases/`. Esto evita que las actualizaciones sobrescriban el directorio y los archivos desaparezcan del volumen externo.
- **Versión disponible incorrecta** — el panel de administración ahora escanea `DATA_DIR/releases/` para determinar qué ZIPs están disponibles localmente, por lo que la versión "Disponible para descarga" refleja la realidad del bind mount, no de un directorio interno del contenedor.
- **Guardado automático del ZIP al actualizar** — al aplicar una actualización, el ZIP se copia automáticamente a `DATA_DIR/releases/` con el nombre versionado (`statusmon-vX.Y.Z.zip`) antes de limpiar el directorio temporal, acumulando el historial de versiones en el bind mount.
- **`/releases/latest`** — ahora resuelve dinámicamente el ZIP más reciente desde `DATA_DIR/releases/` en lugar de depender de un `index.json` estático.

---

## [5.6.3] — 2026-05-26

### Added
- **`/api/health`** — endpoint público sin auth que devuelve `{ok,version,uptime}`. Ideal para healthchecks de balanceadores o monitores externos.
- **Salt aleatoria en scrypt** — el cifrado AES-256-GCM para contraseñas SMTP ahora usa salt aleatoria almacenada en `.secret`. Migración automática para instalaciones existentes.
- **Reintento inmediato ante fallo** — antes de sumar un check fallido al contador de alertas, se reintenta una vez tras 2 segundos para descartar microcortes de red.
- **Timeout configurable globalmente** — nuevo campo `defaultTimeout` (segundos) en ajustes General que aplica a todos los sitios sin timeout propio.
- **Toast de confirmación** al guardar ajustes — notificación visual no intrusiva.
- **Indicador "Guardando…"** en el botón de ajustes mientras el PUT está en vuelo.
- **Contador de reinicio visible** — overlay con cuenta atrás de 12 segundos al aplicar una actualización, con recarga automática de página.
- **Botón "Limpiar suscripciones" push** — en pestaña Alertas, resetea todas las suscripciones Web Push sin SSH.
- **Botón "Copiar URL de ping"** en el modal de edición de sitios tipo heartbeat.

### Fixed
- **Push loop**: `_saveSubs` ahora loguea el error si no puede escribir el fichero. Suscripciones expiradas (404/410) ya se eliminan correctamente y no generan el loop de "0/1 delivered".
- Mensajes de log push más descriptivos: distingue entrega OK, expiradas eliminadas y fallos reales.

---

## [5.6.2] — 2026-05-25

### Added
- **Pestaña Correo** — nueva sección en ajustes dedicada exclusivamente al correo de alertas.
- **Presets de proveedor** — selector visual con Gmail, Outlook/Hotmail, Yahoo e iCloud. Solo requiere usuario y contraseña de aplicación; host/puerto/TLS se configuran automáticamente.
- **Modo Directo** — envío sin relay SMTP usando resolución de MX. No requiere ninguna credencial. Incluye aviso de riesgo de spam para uso consciente.
- **SMTP manual en acordeón** — la configuración manual queda oculta bajo un slide-down dentro de la opción "Manual", limpiando la vista por defecto.
- **Botón "Enviar email de prueba"** — endpoint `POST /api/mail/test` para verificar la configuración sin esperar una alerta real.
- **Hints contextuales** — instrucciones para generar contraseña de aplicación en cada proveedor, visibles al seleccionar el preset.

### Changed
- La sección Email (SMTP) se ha eliminado de la pestaña Alertas y movida a la nueva pestaña Correo.

### Fixed
- Heredado de v5.6.1: fix botón ajustes, fetch releases server-side, negative cache favicons.

---

## [5.6.1] — 2026-05-25

### Fixed
- **Botón de ajustes roto**: eliminado bloque de parcheo `openSettings` que causaba recursión infinita por hoisting de funciones declaradas. `setTimeout(initPush, 100)` movido directamente al cuerpo original de `openSettings`.
- **Error SSL en consola**: fetch a `releases.json` remoto movido del navegador al servidor. `/api/releases` ahora consulta `remoteUrl` server-side (sin CORS ni problemas de certificado en el cliente).
- **Cache de SW**: bump de nombre de caché a `statusmon-v5.6.1` para forzar refresco tras actualización.
- **Favicon spam**: añadido negative cache de 24 h — si un sitio no tiene favicon, no se vuelve a intentar hasta el día siguiente en lugar de en cada carga del admin.

---

## [5.6.0] — 2026-05-25

### Añadido — Nuevos tipos de monitor
- **DNS check** — tipo `dns://hostname`, verifica que el dominio resuelve correctamente; opción `expectedIp` para validar la IP concreta.
- **Heartbeat / cron monitor** — tipo `heartbeat://job-name`; endpoint público `POST /api/heartbeat/:id/ping` para señales externas; alerta si no llega ping en el intervalo esperado (×1.5 de gracia).

### Añadido — Dashboard / UX
- **Timeline de incidencias** — botón 📅 en detalle abre línea de tiempo de caídas calculada desde el historial. Rango configurable: 7, 30 o 90 días.
- **Acciones en lote** — activar con tecla `X`; checkboxes en cada fila; barra flotante con Pausar, Reanudar, Comprobar, Pub/Priv y Eliminar sobre todos los seleccionados.
- **Atajos de teclado** — `R` refrescar, `N` nuevo sitio, `/` enfocar búsqueda, `S` ajustes, `Esc` cerrar/volver, `↑↓` navegar lista, `Enter` abrir detalle, `X` modo selección. Indicador flotante ⌨ con referencia rápida.
- **Exportar SLA** — botón 📊 en detalle exporta CSV con uptime, downtime y listado de caídas del mes actual. Endpoint `GET /api/sla/:id?period=monthly&year=&month=&format=csv`.

### Añadido — Notificaciones push (Web Push VAPID)
- Implementación nativa sin dependencias npm: generación de clave P-256, VAPID JWT (ES256), cifrado RFC 8291 (aes128gcm).
- Endpoints: `GET /api/push/vapid-key` (público), `POST /api/push/subscribe` (autenticado), `DELETE /api/push/subscribe`.
- Las alertas de caída/recuperación se envían automáticamente a todos los suscriptores.
- SW.js: handler `push` para mostrar notificación + `notificationclick` para abrir el panel.
- UI de suscripción en Ajustes → Alertas → Push del navegador.

### Añadido — Operaciones
- **Backup automático** — `cfg.autoBackupInterval` en días (0 = desactivado); configurable en Ajustes → Sistema.
- **Informe SLA** — endpoint `GET /api/sla/:id` con periodos `monthly`, `7d`, `30d`; responde JSON o CSV.

### Añadido — status.html
- **Banner de mantenimiento programado** — muestra ventanas próximas (< 48 h) o en curso de cualquier sitio público.

### Técnico
- `src/push.js` — módulo VAPID/WebPush autónomo (~200 líneas, sin npm).
- `scheduleAutoBackup()` — scheduler con intervalo configurable.
- Cache del SW bumpeada a `statusmon-v5.6`.

---

## [5.5.0] — 2026-05-24

### Añadido — Admin dashboard
- **Mejoras visuales en la lista de sitios** — fondo gris para sitios ocultos del estado público, favicon del sitio (cacheado 7 días en `/data/favicons/`), health score 0-100 (combina uptime 24h, tendencia y estado actual), flecha de tendencia con color, barra mini de uptime de las últimas 32 comprobaciones, indicador ▲ en TTFB cuando supera el 50 % de la media histórica, arrastrar y soltar para reordenar.
- **Barra de búsqueda/filtro rápido** por nombre, URL o etiqueta.
- **Modal de edición de sitio** (tres pestañas): General (nombre, URL, tipo, timeout, etiquetas, visibilidad pública), Avanzado (intervalo de check propio, webhook por sitio con soporte Discord/Slack/Telegram/Genérico), Mantenimiento (ventanas programadas por días y horas).
- **Pestaña "Estado público" en ajustes** — colores con selector visual + hex, presets (Claro, Oscuro, Alto contraste, Dracula), selector de fuente (7 opciones), cuatro estilos de tarjeta (Plano, Borde, Acento izq., Pill), título personalizado, toggles para TTFB y uptime.
- **Exportar / Importar configuración** — JSON con todos los sitios y ajustes (sin contraseñas SMTP).

### Añadido — Servidor
- **Intervalo de check por sitio** — `checkInterval` por site; scheduler de 5 s con `_lastCheckedAt`.
- **Webhook por sitio** — `site.webhook.{enabled,type,url,chatId}`, mezclado con el webhook global.
- **Ventanas de mantenimiento por sitio** — `site.maintenanceWindows[]` con `{days,start,end}`; silencia alertas durante el periodo.
- **Endpoint favicon** — `GET /api/sites/:id/favicon`, cachea en `/data/favicons/`, TTL 7 días.
- **Reordenar sitios** — `PUT /api/sites/reorder`.
- **Exportar/Importar** — `GET /api/export` y `POST /api/import`.
- **Endpoint de tema público** — `GET /api/status-theme` (sin auth) expone solo `cfg.statusPage`.

### Añadido — status.html y sw.js
- **Soporte de tema** — `applyStatusTheme()` aplica CSS vars, fuente y `data-card-style` desde `/api/status-theme`.
- **Cuatro estilos de tarjeta** — `default`, `bordered`, `accent-left`, `pill`.
- **Caché de fuentes offline** — sw.js intercepta Google Fonts con cache-first en `statusmon-fonts-v1`. Sin dependencia externa en runtime.

---

## [5.4.2] — 2026-05-24

### Añadido
- **Acordeón de métricas en el dashboard principal** — la sección de métricas se ha trasladado del panel de ajustes a un acordeón deslizable situado entre la barra de datos del servidor (nasBar) y el resumen de monitores. Colapsado muestra el nombre y, cuando hay datos disponibles, un resumen rápido (CPU %, RAM %, Load). Expandido muestra las tarjetas de valores actuales, los detalles de disco/red por dispositivo y la gráfica Canvas con todos sus controles. El estado abierto/cerrado se persiste en `localStorage`.
- **Log de progreso en el gestor de actualizaciones** — sustituye el texto de una sola línea por un panel de pasos con indicadores visuales (·/▶/✓/✗). Cubre todo el ciclo: subida con porcentaje real (usando XHR), validación del ZIP, creación de backup, copia de archivos, detención del proceso y reconexión con contador de intentos (N/30).
- **Peek en la cabecera del acordeón** — mientras los datos están disponibles, la cabecera cerrada muestra "CPU X% · RAM Y% · Load Z" sin necesidad de abrir el panel.

### Cambiado
- Tab "Métricas" eliminado del panel de ajustes; la configuración del intervalo permanece en la pestaña Sistema (ya que afecta también a la barra compacta de datos del servidor).
- `closeSettings()` simplificado: ya no gestiona el temporizador de métricas (ahora lo gestiona el propio acordeón).
- Función `uploadUpdate` usa `XMLHttpRequest` en lugar de `fetch` para obtener progreso real de subida.

---

## [5.4.1+1] — 2026-05-23

### Añadido
- **Monitor de métricas del sistema** (`src/metrics/reader.js`) — lee `/host/proc` (bind mount read-only) sin dependencias npm. Mide CPU global y por núcleo (%), uso y swap de RAM (%), load average 1/5/15m, I/O de disco por dispositivo (lecturas/escrituras en kB/s), y tráfico de red por interfaz (rx/tx en kB/s). Diseñado para el Celeron J4005 con BusyBox `/proc` del QNAP.
- **Historial de métricas en memoria** — configurable con `metricsInterval` (segundos, default 60) y `metricsMaxHistory` (puntos, default 1440 = 24h a 1 muestra/min). Se vuelca a `metrics.json` en `/data` al recibir SIGTERM (mismo patrón que el historial de sites).
- **API REST de métricas** (solo autenticados):
  - `GET /api/metrics/current` — última muestra calculada.
  - `GET /api/metrics/history?limit=N&from=ts&to=ts` — subconjunto del historial filtrado por rango de timestamps.
- **Tab "Métricas" en admin.html** — tarjetas de valores actuales (CPU, RAM, Swap, Load ×3, disco por dispositivo, red por interfaz) y gráfico histórico con lienzo Canvas nativo. Configuración del gráfico: selector de métrica, selector de tipo (Área/Línea/Barras), presets de rango (1h/6h/24h/7d) y entrada libre desde/hasta con datetime-local. Se actualiza cada 30 s mientras el tab está abierto; el temporizador se para al cerrar el panel.
- **Bind mount `/proc:/host/proc:ro`** en `docker-compose.yml` para acceso a las métricas del host desde dentro del contenedor.

### Cambiado
- `PUT /api/config` recalcula el temporizador de métricas si cambia `metricsInterval` sin reiniciar el proceso.
- `SIGTERM` flush ahora guarda también `metrics.json` junto a `sites.json`.

---

## [5.4.0+1] — 2026-05-22

### Añadido
- **Gestor de actualizaciones** en el panel admin (tab Sistema). Permite subir un ZIP o introducir una URL para descargarlo. Antes de aplicar, crea un backup automático de `/data`. Tras copiar `src/` y `public/`, llama a `process.exit(0)` y Docker (con `restart: unless-stopped`) relanza el contenedor. La UI hace polling hasta detectar el servidor de nuevo y recarga la página.
- **Visibilidad pública/privada por site** — nuevo campo `public: true/false` en `sites.json`. Los sites marcados como privados (`🔒`) quedan excluidos de `/api/status/public` y por tanto de la página `/status`, los badges SVG y el widget. Sólo visibles en el panel de admin. El toggle es el icono `👁/🔒` en cada fila de la lista.
- **Endpoints de update** — `GET /api/update/pending`, `POST /api/update/fetch`, `POST /api/update/upload` (raw ZIP, límite 100 MB), `POST /api/update/apply`, `DELETE /api/update/pending`.

### Cambiado
- `docker-compose.yml` — volúmenes `src/` y `public/` cambiados de `:ro` a lectura/escritura para permitir actualizaciones in-container.
- `Dockerfile` — añadido `apk add --no-cache unzip` (necesario para extracción del ZIP de actualización en Alpine).
- `POST /api/sites` y `PUT /api/sites/:id` aceptan el campo `public` (boolean, default `true` para retrocompatibilidad).

---

## [5.3.0+1] — 2026-05-22

### Añadido
- **Checks TCP de puertos** — monitoriza cualquier servicio TCP directamente (bases de datos, SMTP, Redis, SSH…). Formato de URL: `tcp://host:puerto`. Mide latencia de conexión y detecta caídas del socket sin necesidad de HTTP.
- **Monitor SSL independiente** — nuevo tipo de check `ssl://host` que conecta via TLS y reporta días restantes del certificado, sujeto e issuer, sin realizar petición HTTP. Útil para monitorizar certs de servicios que no exponen web.
- **Alertas por caducidad SSL** — umbrales configurables `sslWarnDays` (30 días por defecto) y `sslCriticalDays` (7 días) que disparan webhook y/o email antes de que expire cualquier certificado, tanto en checks HTTP/HTTPS como en el nuevo tipo SSL. Los flags de alerta se reinician automáticamente tras renovación.
- **Selector de tipo en modal "Nuevo servicio"** — el panel de administración permite elegir HTTP/HTTPS, TCP Port o Monitor SSL con placeholders y hints descriptivos para cada tipo.
- **Rate limiting en endpoints de red P2P** — `/api/peer/verify` y `/api/peer/trace` limitan a 20 peticiones/minuto por IP para evitar abuso como proxy.

### Corregido
- **Bug crítico `ipToContinent` no definida** — `ReferenceError` al acceder a `/api/network/map` cuando el servidor tenía IP pública pero sin continente en config; se resuelve usando el continente ya autodetectado en `cfg.network.continent`.
- **SSRF en `/api/peer/verify`** — `checkUrlReachable()` ahora valida que la URL sea `http://` o `https://` y que el host no sea una IP privada/loopback (10.x, 172.16-31.x, 192.168.x, 127.x, ::1). URLs bloqueadas devuelven error sin realizar petición.
- **Posible shell injection en `/api/peer/trace`** — el hostname extraído de la URL del traceroute ahora se valida contra `/^[a-zA-Z0-9.\-]{1,253}$/` antes de pasarlo a `execSync`.
- **Mensajes de alerta inconsistentes** — `sendWebhook` y `sendEmail` ahora formatean correctamente todos los tipos de alerta (down, up, ssl_warn, ssl_critical) con emojis y textos apropiados.

### Cambiado
- Versión de red P2P `APP_VERSION` en `routes.js` actualizada a `5.3.0`.
- `checkSite()` refactorizado en `checkHttp()`, `checkTcp()`, `checkSslSite()` con dispatcher por protocolo URL (`tcp:`, `ssl:`, o HTTP por defecto).
- Todas las respuestas de check incluyen campo `checkType` (`'http'`/`'tcp'`/`'ssl'`).

---

## [4.2.1] — 2025-05-05

### Arreglado
- Versión no se mostraba en ajustes → ahora se carga al abrir el panel y al cambiar al tab Sistema.
- Backups se quedaba en 'Cargando…' → `loadSistemaTab()` se llama al abrir ajustes y al cambiar al tab Sistema.
- Limpieza Docker eliminada — no es accesible desde dentro del contenedor sin montar el socket. Reemplazada por herramientas de limpieza del propio contenedor.

### Cambiado
- Tab Sistema rediseñado con foco en `/data`:
  - **Uso de /data** — barras de uso por archivo (config, sites, history, backups) con total y número de registros de historial.
  - **Compactar historial** — fuerza el recorte al maxHistory configurado, mostrando cuántos registros se eliminaron.
  - **Borrar historial** — por sitio o todos, con backup previo automático.
  - **Gestión de backups** — lista con tamaño y fecha, borrado individual o de todos.
- Eliminados: endpoints `/api/docker/prune` y `/api/docker/stats` (no funcionales desde dentro del contenedor).
- Añadidos: endpoints `GET /api/data/stats`, `POST /api/data/compact`, `DELETE /api/backups`, `DELETE /api/backups/:name`.

---

## [4.2] — 2025-05-05

### Añadido
- **Versión visible** en ajustes → tab Sistema — muestra la versión exacta del servidor en ejecución.
- **Borrar historial** por sitio o global desde ajustes → Sistema, con backup automático completo de `/data` antes de borrar.
- **Backups automáticos** en `/data/backups/` — se conservan los últimos 10. Visibles en ajustes → Sistema.
- **Limpieza Docker** — elimina contenedores parados, imágenes huérfanas (dangling), volúmenes y redes no usados.
  - Botón manual en ajustes → Sistema.
  - Tarea programada configurable (días, 0 = desactivada).
- **Panel Docker en ajustes** — muestra número de imágenes huérfanas, contenedores parados y fecha de última limpieza.
- Endpoint `GET /api/version` — devuelve la versión del servidor.
- Endpoint `GET /api/backups` — lista backups disponibles.
- Endpoint `POST /api/backups` — crea backup manual.
- Endpoint `DELETE /api/history/:id` — borra historial de un sitio (`all` para todos) con backup previo.
- Endpoint `POST /api/docker/prune` — ejecuta limpieza Docker.
- Endpoint `GET /api/docker/stats` — devuelve estado de contenedores e imágenes.

### Cambiado
- Constante `APP_VERSION` en servidor — el número de versión se gestiona en un único lugar.
- Tab de ajustes añadido: **Sistema** (4 tabs en total: General, Servidor, Alertas, Sistema).

---

## [4.1] — 2025-05-05

### Añadido
- **Cifrado AES-256-GCM** para la contraseña SMTP — se guarda cifrada en `config.json`, nunca en texto plano. Clave derivada de `/data/.secret` generado al primer arranque.
- **nodemailer** como cliente SMTP — reemplaza la implementación manual. Soporta STARTTLS, TLS directo y envío de emails en HTML.
- Email de alerta en HTML con tabla de datos (código HTTP, tiempo de respuesta, error) y colores por estado.
- `GET /api/config` enmascara la contraseña con `••••••••` — nunca se expone al frontend.
- `PUT /api/config` detecta el placeholder y preserva la contraseña existente sin sobreescribirla.

### Cambiado
- El cálculo de CPU ya no usa un bucle bloqueante `while()` — ahora usa `setTimeout` asíncrono (500ms) que no bloquea el event loop.
- Las métricas del servidor (RAM, CPU, disco, temp) se calculan en background y se sirven desde caché. Ya no se recalculan en cada petición.
- Intervalo de refresco del servidor configurable desde ajustes UI (por defecto 30s, recomendado ≥30s para NAS con CPU limitada).
- El frontend usa el intervalo de refresco del servidor en vez del hardcodeado de 10s.

### Dependencias
- Añadido: `nodemailer`

---

## [4.0] — 2025-05-04

### Añadido
- **Config dinámica** — intervalo, historial, alertas, SMTP y webhook se guardan en `/data/config.json` y se aplican vía API sin reiniciar el contenedor.
- **Notificaciones webhook** — Discord, Slack, Telegram y genérico. Configurable globalmente con opción de sobreescribir por sitio.
- **Notificaciones SMTP** (sustituido en v4.1 por nodemailer).
- **Umbral de alertas** — notifica solo tras X checks fallidos consecutivos (evita falsos positivos). Notifica también la recuperación.
- **Pausa por sitio** — desactiva la monitorización sin eliminar el sitio ni su historial.
- **Etiquetas (tags)** por sitio con agrupación visual en la lista.
- **Export CSV** del historial por sitio (`/api/history/:id/csv`).
- **Forzar refresco** global desde el botón junto al contador.
- **Contador inteligente** — muestra segundos, minutos u horas según el intervalo configurado.
- **Vista pública** `/status` — página minimalista verde/rojo para compartir con clientes, sin datos sensibles de rendimiento.
- **Modo mantenimiento** — silencia todas las alertas temporalmente. Banner visible en el panel.
- **Panel de ajustes con tabs** — General, Servidor, Alertas.
- **Consejos de seguridad** en el detalle — cada cabecera HTTP faltante incluye snippet de configuración para nginx, Apache y Caddy.
- **Logo SVG inline** clickable que navega al inicio.
- Endpoint `POST /api/check` para forzar comprobación de todos los sitios.
- Endpoint `GET /api/status/public` sin datos sensibles.
- Endpoint `PUT /api/sites/:id` para editar sitios.
- Endpoint `POST /api/sites/:id/pause` para pausar/reanudar.

### Cambiado
- Tema claro como base por defecto (configurable a oscuro desde ajustes).
- `sites.json` separado de `config.json` para mejor organización de datos.
- Config del servidor ya no requiere variables de entorno para intervalo e historial — se gestionan desde la UI.
- Barra NAS con métricas individuales activables/desactivables.

### Arreglado
- `display:''` en `showDetail()` causaba `height:0` — corregido a `display:'block'`.
- Bug en dots del gráfico SVG — `indexOf` sobre array filtrado daba posiciones incorrectas.
- `res.clone()` en Service Worker se llamaba después de consumir el body — corregido.
- Cache del Service Worker actualizada a `statusmon-v4`.

---

## [3.0] — 2025-05-03

### Añadido
- **PWA instalable** — manifest, service worker con cache-first para assets y network-first para API, iconos SVG.
- **Stats del servidor NAS** vía `/proc` — RAM, CPU, disco, load average, temperatura. Sin dependencias externas.
- **TTFB** (tiempo hasta primer byte) medido y mostrado por separado del tiempo total.
- **Detección de stack** desde cabeceras HTTP — nginx, Apache, Caddy, PHP, Node, Python, Java, Ruby, WordPress, Cloudflare, Vercel, AWS, Varnish, Brotli/gzip.
- **SSL** — expiración, días restantes, emisor, CN. Tag visual en la lista.
- **Cabeceras de seguridad** — HSTS, X-Frame-Options, X-Content-Type-Options, CSP, Referrer-Policy con puntuación 0-5.
- **Tamaño de respuesta** por check.
- **Cache-Control** parseado a formato legible.
- Gráfica SVG de detalle con línea de TTFB y media móvil.
- Percentiles p50/p75/p95/p99 para tiempo total y TTFB por separado.
- Panel de ajustes con persistencia en `localStorage` — tema, NAS, timeout, intervalo.
- Barra de instalación PWA automática.
- Banner offline.
- `public/` montado como volumen `:ro` en docker-compose — actualizaciones sin rebuild.

### Cambiado
- Historial máximo por defecto aumentado a 500 checks.
- Backend guarda más datos por check: `ttfb`, `stack`, `ssl`, `bodySize`.
- Endpoint `/api/stats/:id` calcula estadísticas en el servidor.
- NAS se refresca cada 10s independientemente del ciclo de checks.

### Arreglado
- Meta `apple-mobile-web-app-capable` deprecado — añadido `mobile-web-app-capable`.
- Atributo `version` obsoleto eliminado de `docker-compose.yml`.

---

## [2.0] — 2025-05-02

### Añadido
- **Vista de detalle por sitio** — gráfica SVG de historial de tiempos con área rellena, dots coloreados por velocidad y marcadores de caídas.
- **Selector de rango** en la gráfica — 50, 100 o todos los datos.
- **Estadísticas por sitio** — p50/p75/p95/p99, media, desviación estándar, uptime 24h/7d/total, MTBF, mejor/peor tiempo.
- **Tendencia** — compara media de últimos 10 checks vs 10 anteriores.
- **Gestión de incidencias** — racha actual, mayor caída, tiempo total caído, número de caídas, MTBF.
- **Distribución de códigos HTTP** con barras proporcionales.
- **Tabla de historial** — últimas 25 comprobaciones con hora, código, tiempo y error.
- **Endpoint** `GET /api/stats/:id` y `GET /api/history/:id`.

### Cambiado
- Sparkline en cada fila de la lista.
- Columna de uptime 24h en la lista.

---

## [1.0] — 2025-05-01

### Añadido
- Monitor HTTP/HTTPS con comprobación periódica configurable.
- Dashboard con estado en tiempo real — operativo/caído por sitio.
- Código de estado HTTP y tiempo de respuesta.
- Historial de últimas 50 comprobaciones con barras visuales por fila.
- Añadir y eliminar sitios desde la UI.
- Comprobación manual inmediata por sitio.
- Aceptación de certificados autofirmados (apps internas).
- Datos persistidos en JSON — sin base de datos.
- Contenedor Docker único con volumen para datos.
- Compatible con Cosmos Cloud, Traefik y acceso directo por puerto.
- Intervalo configurable via variable de entorno `CHECK_INTERVAL`.

## [4.3.0] — 2025-05-05

### Añadido
- **Login con protección de fuerza bruta** — panel protegido con contraseña opcional.
  - JWT con expiración de 24h.
  - Máximo 5 intentos fallidos, bloqueo 15 minutos con contador regresivo.
  - Contraseña hasheada con bcrypt en `config.json`.
  - Primera vez: página de setup con opción de saltar.
  - Cambiar o eliminar contraseña desde ajustes → Sistema.
  - Botón de cierre de sesión en el header cuando hay contraseña activa.
- **Diagnóstico de caída automático + manual**
  - Banner en vista detalle cuando el sitio está caído.
  - DNS: tiempo de resolución, IPs, nameservers.
  - Ping HTTP HEAD: latencia, código HTTP.
  - Traceroute: hops con IP y latencia coloreada por velocidad.
  - Resultado cacheado, se refresca cada 5 minutos máximo.
- Página `/login.html` con diseño consistente.
- Nuevos endpoints: `/api/auth/*`, `/api/diagnose/:id`.
- Middleware de auth en todas las rutas `/api/*` excepto públicas.

### Dependencias
- Añadido: `bcryptjs`, `jsonwebtoken`


## [5.0.0] — 2025-05-05

### Añadido — Red colaborativa distribuida
- **Identidad de nodo** — keypair ED25519 generado al arrancar en `/data/.nodekey`. Node ID = hash SHA-256 del public key (primeros 16 chars).
- **Gossip protocol** — los nodos intercambian listas de peers entre sí. Descubrimiento automático sin servidor central obligatorio.
- **Bootstrap federado** — cualquier nodo puede activar modo bootstrap. Lista hardcodeada inicial con nodos semilla. Si el bootstrap primario cae, los nodos usan los alternativos descubiertos por gossip.
- **Heartbeat entre nodos** — cada 5 minutos. Detección de nodo offline tras 3 heartbeats perdidos con consenso de mayoría (>50% de peers confirman).
- **Alerta de nodo offline** — webhook de emergencia (ntfy.sh, Discord, Telegram, genérico) cifrado con la clave pública del dueño. Los peers pueden ejecutarlo pero no leerlo.
- **Verificación cruzada de caídas** — al detectar caída, consulta a N peers aleatorios. Consenso ponderado por reputación. Resultado: "caído desde X/Y nodos externos" o "solo local".
- **Reputación de peers** — score 0-1, crece con respuestas correctas, decae con fallos. Solo peers con reputación ≥0.3 votan en el consenso.
- **Modo pasivo** — nodos detrás de NAT participan en la red sin aceptar conexiones entrantes.
- **Tab "Red" en ajustes** — activar/desactivar, configurar URL pública, modo bootstrap, webhook de emergencia, estado de la red y lista de peers con reputación.
- **Verificación externa en diagnóstico** — al ver un sitio caído, muestra resultado de la verificación de la red (consenso + confianza + votos).

### API nueva
- `GET /api/peer/info` — metadata pública del nodo
- `GET /api/peer/peers` — lista de peers para gossip
- `GET /api/peer/verify?url=X` — verificar URL desde este nodo
- `POST /api/peer/trace` — traceroute desde este nodo
- `POST /api/peer/heartbeat` — recibir heartbeat de peer
- `GET /api/network/status` — estado de la red (requiere auth)
- `POST /api/network/verify/:id` — verificación cruzada de un sitio
- `GET /statusmon/peers` — lista pública de peers (solo en modo bootstrap)
- `POST /statusmon/peers/register` — registro de nuevo nodo (solo en modo bootstrap)
- `GET /statusmon/peers/health` — estado del bootstrap

### Dependencias
- Añadido: `tweetnacl`, `tweetnacl-util`

### Arquitectura
- Código de red extraído a módulos separados en `src/network/`:
  `crypto.js`, `peers.js`, `bootstrap.js`, `heartbeat.js`, `verify.js`, `routes.js`


## [5.1.0] — 2025-05-05

### Añadido
- **`/` como página principal** — la vista pública de estado es ahora la entrada principal de StatusMon.
- **Filtrado por tag en la URL** — `status.uverse.es/midnight` muestra solo sitios con tag "midnight". Cualquier tag configurado genera una URL compartible.
- **Login inline** — botón "⚙ Administrar" en la página pública abre un modal de login sin salir de la página. Con sesión activa, va directo a `/admin`.
- **Panel de admin en `/admin`** — el panel de gestión completo vive en su propia ruta.
- **Vista pública nivel intermedio** — estado general (banner verde/rojo), sección de incidencias activas, barra de filtro por tags, resumen de stats (servicios, operativos, caídos, tiempo medio), lista con uptime 24h y tiempo de respuesta medio.
- **Widget embebible** — `<iframe src="https://status.uverse.es/widget">` o `/widget/midnight` para filtrado. Diseñado para 300-400px, tema oscuro, auto-actualización.
- **Protección antifuerza bruta en modal de login** — contador regresivo visible directamente en el modal.
- Endpoint `/api/status/public` ahora acepta `?tag=X` para filtrar por etiqueta y devuelve `allTags` con todos los tags disponibles.

### Cambiado
- `status.html` completamente rediseñado — ahora es la página principal.
- `login.html` ya no es necesario para el flujo principal (se mantiene como fallback).
- `index.html` (panel admin) redirige a `/` en lugar de `/login.html` si no hay sesión.
- Logout redirige a `/` en lugar de `/login.html`.


## [5.1.1] — 2025-05-07

### Añadido
- **Icono PNG para Safari/macOS** — `icon-180.png` y `icon-512.png` generados del SVG. `apple-touch-icon` actualizado en todos los HTML. Safari en macOS ya muestra el icono correcto al añadir al dock.
- **Última comprobación en el header del admin** — línea de info bajo el botón de refresco mostrando "Última comprobación: hace Xmin". Se actualiza cada segundo.

### Cambiado
- `docker-compose.yml` — `src/` ahora montado como volumen `:ro` igual que `public/`. Cualquier cambio en código o frontend aplica con `docker compose restart statusmon`, sin rebuild.
- Manifest actualizado con entradas PNG además de SVG.


## [5.1.2] — 2025-05-07

### Arreglado
- `/` ahora sirve correctamente `status.html` — `express.static` ya no intercepta la ruta raíz con `index.html` (opción `index: false`).
- Panel de admin movido a `admin.html` — evita conflicto con el fichero estático `index.html`.
- Rutas explícitas `/status` y `/status/:tag` añadidas al servidor.
- Tags en la barra de filtros ahora usan `/status/tagname` en vez de `/tagname`.
- "Todos" en la barra de tags ya no redirige al admin.
- `checkAuth` y logout en el admin redirigen a `/status` en vez de `/`.
- Filtro por tag en `/api/status/public` ya no filtra cuando `tag=null` o `tag=all`.


## [5.1.3] — 2025-05-07

### Arreglado
- Export CSV daba 401 Unauthorized — la ruta `/api/history/:id/csv` requería token JWT pero los navegadores no lo mandan en navegación directa. Añadida a rutas públicas.
- `admin.html` reconstruido limpiamente — errores de template literals anidados y referencias a `timeAgo` no definida.
- Tab Red en ajustes mejorado con tabla de peers, reputación y datos de la red.

### Añadido
- Endpoint `GET /api/network/stats` (público) — estadísticas globales de la red: node ID, peers activos/totales, bootstraps, top 20 peers con reputación. Usado por el tab Red y próximamente por `/about`.


## [5.2.0] — 2025-05-07

### Añadido
- **Página `/about`** — presentación completa de StatusMon con features, instalador interactivo y releases.
- **Instalador interactivo** — generador de `docker-compose.yml` personalizado por entorno (Docker, QNAP, Synology, VPS, Cosmos). Descarga directa del archivo generado.
- **Badges SVG dinámicos** — `/badge/:nombre` genera un badge con el estado del sitio en tiempo real. Para README de GitHub o webs.
- **Releases híbridas** — las últimas 3 releases van en el paquete (`releases.json`). Fetch automático a `statusmon.uverse.es` para versiones anteriores.
- **Badge de actualización** en el header del admin — cuando hay una versión más nueva disponible aparece un aviso naranja con enlace a `/about#releases`.
- **Banner de comunidad** en el footer de `/status` — invitación a instalar StatusMon con contador de nodos en la red.
- **Link a `/about`** en el header del admin (icono `?`).
- Endpoints nuevos: `GET /badge/:name`, `GET /api/releases`, `GET /api/about`.

### Arreglado
- **Fondo de `/status` demasiado oscuro** — cambiado de `#07080d` a `#111318` (antracita).
- **Tab Red en ajustes no guardaba** — `openSettings()` ahora hace fetch fresco de config antes de sincronizar los campos, y siempre sincroniza `network` aunque el objeto no exista en `serverCfg`.


## [5.2.0+2] — 2025-05-07

### Arreglado
- **Red no se guardaba** — `network` no estaba incluido en el payload de `saveSettings()`. Corregido.
- **Fondo demasiado oscuro** en `/status` y `/about` — aclarado a `#1a1d27` con mejora de contraste en textos (`--muted` más claro).
- **Carpeta `/releases`** añadida al paquete con el ZIP de la versión actual y endpoint `/releases/latest` que redirige al ZIP más reciente.


## [5.2.0+3] — 2025-05-07

### Arreglado
- **SW interceptaba fetch cross-origin** — el Service Worker ya no intercepta peticiones a dominios externos (statusmon.uverse.es etc). Error "Load failed" en tab Red resuelto.
- **Textos oscuros** en status y about — `--text` subido a `#eef0fa`, `--muted` a `#8b8fb8`.
- **Versión en releases.json** corregida a `5.2.0+2`.
- **Tab Red** — `network` se incluye correctamente en `saveSettings` (fix incompleto en +2).

### Mejorado
- **Releases escaneadas** — `/api/releases` escanea el directorio `public/releases/` en tiempo real. Muestra los ZIPs disponibles con tamaño real.
- **Fallback de releases a la red** — si no hay ZIPs locales, `about.html` los busca en `statusmon.uverse.es`. Las versiones de red se marcan como "desde la red".
- **Tab Sistema** — muestra el espacio ocupado por la carpeta `releases/` además de datos, historial y backups.
- SW actualizado a `statusmon-v5`.


## [5.2.1+2] — 2025-05-07

### Arreglado
- **URL pública autodetectada** en ajustes → Red. Si el campo está vacío al abrir ajustes, se rellena automáticamente usando las cabeceras del proxy (X-Forwarded-Host, X-Scheme). El texto aparece en gris para indicar que es una sugerencia editable.
- Nomenclatura de versiones actualizada al nuevo sistema `MAJOR.MINOR.PATCH+BUILD`.

### Añadido
- Endpoint `GET /api/detect-url` — detecta la URL pública del nodo desde cabeceras del proxy inverso.


## [5.2.1+3] — 2025-05-07

### Arreglado
- `.overall-sub` y `.url` en `/status` — color cambiado a `var(--text)` con opacidad y `#a0a4cc` respectivamente para mejor contraste.
- Link `statusmon.uverse.es` en footer de `/about` — reemplazado por "Estado de esta instalación" apuntando a `/status` local.
- **Comparación de versiones en `checkForUpdates`** — implementado parser semver real que entiende el formato `MAJOR.MINOR.PATCH+BUILD`. Compara cada componente numéricamente en vez de comparar strings.
- El aviso de actualización también consulta las releases locales además de las remotas.


## [5.2.2+1] — 2025-05-07

### Añadido
- **Página `/network`** — landing de la red colaborativa con mapa SVG mundial, contadores globales (nodos, sitios, uptime medio, continentes), barras de distribución por continente y lista de nodos públicos con URL, sitios monitorizados, uptime y versión.
- Endpoint `GET /api/network/map` — datos agregados anónimos de la red para el mapa. Incluye nodos activos, continentes, totales y stats.
- `/api/peer/info` ahora incluye `sitesMonitored` (número de sitios, sin nombres ni URLs).
- Link a `/network` en la nav de `/status` y `/about`.
- Ruta `/network` en el servidor.
- Detección de continente por IP (heurística aproximada, sin API externa).


## [5.2.2+2] — 2025-05-07

### Arreglado
- **Desbordamiento mobile en /status** — nombres largos (ej. "app midnight", "plex") se salían de su celda. Añadido `min-width:0`, `overflow:hidden` y `text-overflow:ellipsis` a `.s-info`. En mobile el layout pasa a 2 columnas con métricas apiladas.
- **Mapa de red eliminado** — reemplazado por gráfica de burbujas SVG proporcionales por continente. Sin coordenadas falsas, sin detección de IP imprecisa.
- **crypto.js** — fix de tipos `Uint8Array` en `sign()` incluido en el standalone.


## [5.2.2+3] — 2025-05-07

### Arreglado
- **Continente incorrecto en /network** — la detección por IP era completamente infiable detrás de NAT/proxy (IPs internas como 172.x daban "América del Sur"). Ahora usa el valor configurado en ajustes.
- **Selector de región** añadido en ajustes → Red — Europa, América del Norte/Sur, Asia, África, Oceanía. Se guarda en `config.json` y se propaga a la red con el heartbeat.


## [5.2.2+4] — 2025-05-07

### Arreglado
- **Detección de continente** — reemplazada la heurística inventada por geolocalización real via `ipwho.is` (gratuito, sin API key). Al arrancar, si no hay continente configurado manualmente, hace una consulta con la IP pública del servidor y guarda el resultado en `config.json`. El valor manual en ajustes → Red siempre tiene prioridad.
- Verificado con IP real 185.196.203.19 → España → Europa → `EU`.


## [5.2.3+1] — 2025-05-07

### Mejorado
- **Escrituras a disco reducidas drásticamente** — `history.json` solo se escribe cuando hay cambio real:
  - Cambio de estado (up↔down) → escritura inmediata
  - Sitio caído → siempre registra
  - Variación de tiempo de respuesta >10% → registra
  - Sin cambios significativos → no escribe
  - Las escrituras se batean en bloques de 5 minutos máximo
  - Flush garantizado en SIGTERM/SIGINT para no perder datos al parar
- **`peers.json`** — escrituras throttleadas a máximo 1 vez por minuto (antes era en cada heartbeat, cada 5 min × todos los peers)
- **Logs Docker** limitados a 10MB × 3 archivos = 30MB máximo en `docker-compose.yml`


## [5.2.3+2] — 2025-05-07

### Añadido
- **Opción de almacenamiento en ajustes → General → Almacenamiento**:
  - *Guardar historial*: Solo al apagar (por defecto) / Cada 5 min / Cada 30 min / En cada check
  - *Peers solo en memoria*: activado por defecto — `peers.json` solo se escribe al apagar, los peers se redescubren solos via bootstrap si hay pérdida de datos
- Flush garantizado de historial y peers en SIGTERM/SIGINT
- `peers.init()` recibe `configLoader` para respetar la configuración en tiempo real

