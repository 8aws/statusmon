// ─── Confirmar una caída con otros nodos antes de avisar ──────────
// Si los demás sí llegan, puede ser cosa de esta conexión: el aviso espera. No
// se pierde nunca: pasado el plazo sale igual, y sin respuesta de la red, también.

const { isPrivateHost } = require('./network/address');

// Fallos de conexión: los únicos que otro nodo puede repetir y entender igual
const CONNECTION = /Timeout|ECONN|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|socket hang up/i;
const RETRY = 2 * 60000; // cada cuánto se vuelve a preguntar mientras se espera
const LIMIT = 12000;     // lo que se espera la respuesta de la red

// ¿Se puede enseñar esta dirección a nodos de otras personas?
function shareable(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.search && !isPrivateHost(u.hostname);
  } catch { return false; }
}

// Otro nodo solo mira si la dirección responde: con peticiones a medida,
// redirecciones, texto o códigos esperados comprobaría otra cosa
function eligible(site, result) {
  if (site.public === false || site.request || !shareable(site.url) || result.redirects) return false;
  if (result.statusCode) return result.statusCode >= 500;
  return !result.error || CONNECTION.test(result.error);
}

function settings(cfg) {
  const n = cfg.network || {};
  return { on: !!(n.enabled && n.confirmDown), minutes: Math.min(1440, Math.max(1, Math.round(Number(n.confirmMinutes)) || 15)) };
}

// state: lo que se recuerda del servicio (downSince, held, lastVerify).
// Devuelve { hold } para esperar, o por qué se avisa ya
async function decide({ state, url, minutes, verify, now = Date.now(), limit = LIMIT }) {
  const late = now - (state.downSince || now) >= minutes * 60000;
  if (state.held && !late && now - state.lastVerify < RETRY) return { hold: true };
  let timer;
  const answer = await Promise.race([
    Promise.resolve().then(() => verify(url)).catch(() => null),
    new Promise(done => { timer = setTimeout(done, limit, null); }),
  ]);
  clearTimeout(timer);
  state.lastVerify = now;
  state.held = answer?.consensus === 'up' && !late;
  if (state.held) return { hold: true };
  if (answer?.consensus === 'down') return { hold: false, kind: 'confirmed', down: answer.downVotes, total: answer.totalPeersResponded };
  return { hold: false, ...(answer?.consensus === 'up' ? { kind: 'seen_up' } : {}) };
}

module.exports = { shareable, eligible, settings, decide };
