/**
 * network/bootstrap.js
 * Puntos de entrada a la red. Cualquier nodo puede serlo activando el modo
 * bootstrap; a partir de uno se descubren los demás.
 */

const { network, selfUrl } = require('./self');
const { cleanUrl } = require('./address');

// STATUSMON_BOOTSTRAPS (lista separada por comas) sustituye al nodo público;
// vacía, crea una red privada.
const DEFAULT_BOOTSTRAPS = process.env.STATUSMON_BOOTSTRAPS !== undefined
  ? process.env.STATUSMON_BOOTSTRAPS.split(',')
  : ['https://status.uverse.es'];

function seedUrls() {
  const own = selfUrl();
  const extra = Array.isArray(network().extraBootstraps) ? network().extraBootstraps : [];
  return [...new Set([...DEFAULT_BOOTSTRAPS, ...extra].map(cleanUrl))].filter(u => u && u !== own);
}

module.exports = { seedUrls };
