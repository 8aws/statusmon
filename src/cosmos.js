// Cosmos Cloud, solo lectura: sus rutas y sus contenedores, con una clave de API.
// De lo que responde se toman solo los campos necesarios: la configuración de una
// ruta puede llevar secretos (cabeceras, credenciales en el destino).
const http = require('http');
const https = require('https');

const MAX_BYTES = 8 * 1024 * 1024;
const MISSING_AFTER = 5; // consultas sin aparecer para olvidar un contenedor
const BAD_AFTER = 4;     // consultas seguidas mal antes de avisar: al actualizarse tardan unos minutos

const fail = message => new Error(message);

// La API cuelga de la raíz: sobra cualquier ruta que se haya pegado detrás
function origin(address) {
  const url = new URL(/^[a-z][\w+.-]*:\/\//i.test(address) ? address : `https://${address}`);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw fail('Dirección de Cosmos no válida');
  return url.origin;
}

// Sin seguir redirecciones: la clave no se manda a otra dirección
function get(base, token, path) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(path, origin(base)); } catch { return reject(fail('Dirección de Cosmos no válida')); }
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.get(url, { timeout: 10000, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'StatusMon' } }, res => {
      const code = res.statusCode;
      if (code !== 200) {
        res.resume();
        return reject(Object.assign(fail(code === 401 ? 'La clave de Cosmos no vale o ha caducado'
          : code === 403 ? 'Cosmos no permite esa consulta con esta clave'
            : code === 404 ? 'Esa dirección no tiene la API de Cosmos: usa su nombre de dominio, no la IP'
              : code >= 300 && code < 400 ? 'Cosmos redirige a otra dirección: pon la definitiva'
                : `Cosmos respondió HTTP ${code}`), { status: code }));
      }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) return req.destroy(fail('Respuesta inesperada de Cosmos'));
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const { data } = JSON.parse(Buffer.concat(chunks).toString());
          if (data !== null && !Array.isArray(data)) throw fail('sin lista');
          resolve(data || []);
        } catch { reject(fail('Respuesta inesperada de Cosmos')); }
      });
    });
    req.on('timeout', () => req.destroy(fail('Cosmos no responde')));
    req.on('error', reject);
  });
}

// La dirección pública de una ruta, o null si no la tiene
function routeUrl(route, base) {
  const { protocol, hostname, host: baseHost } = new URL(origin(base));
  const prefix = route.UsePathPrefix && route.PathPrefix ? '/' + String(route.PathPrefix).replace(/^\/+/, '') : '';
  let host = route.UseHost ? String(route.Host || '') : prefix ? baseHost : '';
  if (host.startsWith(':')) host = hostname + host;
  if (!host || /[*\s/@]/.test(host)) return null;
  try { return new URL(`${protocol}//${host}${prefix}`).href.replace(/\/$/, ''); } catch { return null; }
}

// Las rutas que apuntan a un contenedor dicen cuál en el destino
function routeContainer(route) {
  if (route.Mode !== 'SERVAPP' || !route.Target) return null;
  const match = /^(?:[a-z][\w+.-]*:\/\/)?(?:[^/@]*@)?([\w.-]+)/i.exec(String(route.Target));
  return match ? match[1] : null;
}

// Dirección y puerto de un destino de la red local (http://192.168.1.10:8080), o null
function routeTarget(route) {
  if (route.Mode !== 'PROXY' || !route.Target) return null;
  const match = /^[a-z][\w+.-]*:\/\/(?:[^/@]*@)?(10(?:\.\d+){3}|127(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|localhost|host\.docker\.internal):(\d+)/i.exec(String(route.Target));
  return match ? { host: match[1].toLowerCase(), port: Number(match[2]) } : null;
}
// Direcciones que siempre son este servidor: él mismo y sus redes de Docker
const LOCAL = /^(127\.|172\.(1[6-9]|2\d|3[01])\.|localhost$|host\.docker\.internal$)/;

// Una ruta que no nombra su contenedor se enlaza con el único que publica ese
// puerto. Pero puede apuntar a otra máquina: la de Cosmos es la dirección en la
// que más puertos coinciden con los publicados
function link(list, boxes) {
  const owner = port => {
    const owners = boxes.filter(c => c.ports.includes(port));
    return owners.length === 1 ? owners[0].name : null;
  };
  const matches = {};
  for (const { target } of list) if (target && !LOCAL.test(target.host) && owner(target.port)) matches[target.host] = (matches[target.host] || 0) + 1;
  const server = Object.keys(matches).sort((a, b) => matches[b] - matches[a])[0];
  return list.map(({ target, ...route }) => {
    const here = !route.container && target && (target.host === server || LOCAL.test(target.host));
    const name = here ? owner(target.port) : null;
    return name ? { ...route, container: name } : route;
  });
}

async function routes(base, token) {
  const list = await get(base, token, '/cosmos/api/routes');
  return list.filter(r => r && r.Name).map(r => ({
    name: String(r.Name).slice(0, 80),
    url: routeUrl(r, base),
    container: routeContainer(r),
    target: routeTarget(r),
    disabled: !!r.Disabled,
    login: !!r.AuthEnabled, // una comprobación de la web solo llega hasta el acceso
  }));
}

async function containers(base, token) {
  const list = await get(base, token, '/cosmos/api/servapps');
  return list.map(c => ({
    name: String((c && c.Names && c.Names[0]) || '').replace(/^\//, ''),
    state: String((c && c.State) || ''),
    status: String((c && c.Status) || '').slice(0, 120),
    ports: [...new Set(((c && c.Ports) || []).map(p => p && p.PublicPort).filter(Boolean))],
  })).filter(c => c.name);
}

const healthy = c => c.state === 'running' && !/\(unhealthy\)/i.test(c.status);

// Qué avisos tocan. Solo se vigila lo que alguna vez se ha visto en marcha.
// `memory` es lo recordado de la consulta anterior; devuelve lo nuevo y los avisos.
function evaluate(list, memory = {}, ignore = []) {
  const next = {}, events = [], skip = new Set(ignore);
  for (const c of list) {
    if (skip.has(c.name)) continue;
    const before = memory[c.name];
    if (healthy(c)) {
      if (before?.alerted) events.push({ type: 'container_up', name: c.name, status: c.status, quiet: !!before.quiet });
      next[c.name] = {};
    } else if (before || c.state === 'running') {
      const bad = (before?.bad || 0) + 1;
      const alerted = !!before?.alerted || bad >= BAD_AFTER;
      if (alerted && !before?.alerted) events.push({ type: 'container_down', name: c.name, status: c.status || c.state });
      next[c.name] = { bad, alerted, ...(before?.quiet ? { quiet: true } : {}) };
    }
  }
  // Uno que deja de aparecer se ha quitado a propósito: se olvida sin avisar
  for (const [name, before] of Object.entries(memory)) {
    if (next[name] || skip.has(name) || list.some(c => c.name === name)) continue;
    const missing = (before.missing || 0) + 1;
    if (missing < MISSING_AFTER) next[name] = { ...before, missing };
  }
  return { memory: next, events };
}

module.exports = { origin, routes, containers, evaluate, healthy, link, routeUrl, routeContainer, routeTarget };
