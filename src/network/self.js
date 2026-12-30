/**
 * network/self.js
 * Tarjeta de presentación firmada de este nodo
 */

const { getNodeId, getPublicKeyB64, signedMessage } = require('./crypto');
const { cleanUrl } = require('./address');

let _config = () => ({});
let _stats = () => ({});
let _version = '';

function init({ config, stats, version }) {
  _config = config;
  _stats = stats;
  _version = version;
}

const network = () => _config().network || {};
const selfUrl = () => cleanUrl(network().nodeUrl);

// hideUrl: presentarse como nodo pasivo, sin revelar una dirección interna
function selfInfo({ hideUrl = false } = {}) {
  const cfg = network();
  const { sitesMonitored = 0, uptimePct = null } = _stats();
  return signedMessage({
    nodeId: getNodeId(),
    url: hideUrl ? '' : selfUrl(),
    publicKey: getPublicKeyB64(),
    version: _version,
    isBootstrap: cfg.isBootstrap === true,
    continent: cfg.continent || null,
    sitesMonitored,
    uptimePct,
  });
}

module.exports = { init, network, selfUrl, selfInfo, version: () => _version };
