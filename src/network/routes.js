/**
 * network/routes.js
 * Express routes for peer-to-peer network API
 * All /api/peer/* and /statusmon/* endpoints
 */

const { getNodeId, getPublicKeyB64 } = require('./crypto');
const { getAllPeers, getActivePeers, getPublicPeerList } = require('./peers');
const { receiveHello, getReach } = require('./heartbeat');
const { checkUrlReachable, verifyWithNetwork } = require('./verify');
const { selfInfo, selfUrl, version } = require('./self');

// ─── Simple in-memory rate limiter for peer endpoints ────────────
// Keyed by IP: { count, resetAt }
const PEER_RATE_WINDOW = 60 * 1000; // 1 min

function rateLimit(max) {
  const hits = {};
  return (req, res, next) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    if (!hits[ip] || hits[ip].resetAt < now) {
      Object.keys(hits).forEach(k => { if (hits[k].resetAt < now) delete hits[k]; });
      hits[ip] = { count: 0, resetAt: now + PEER_RATE_WINDOW };
    }
    if (++hits[ip].count > max) return res.status(429).json({ error: 'Too many requests' });
    next();
  };
}
const verifyLimit = rateLimit(20);
const helloLimit = rateLimit(60);

module.exports = function registerNetworkRoutes(app, configLoader) {
  const enabled = (req, res, next) => (configLoader().network?.enabled ? next() : res.status(503).json({ error: 'Network not enabled' }));

  // ─── Tarjeta firmada de este nodo ──────────────────────────────
  app.get('/api/peer/info', enabled, (req, res) => res.json(selfInfo()));

  // ─── Nodos que conocemos ───────────────────────────────────────
  app.get('/api/peer/peers', enabled, (req, res) => res.json(getPublicPeerList()));

  // ─── Verify URL ────────────────────────────────────────────────
  app.get('/api/peer/verify', enabled, verifyLimit, async (req, res) => {
    const { url } = req.query;
    if (typeof url !== 'string' || !url) return res.status(400).json({ error: 'url required' });
    // checkUrlReachable has its own SSRF guard (isSafeVerifyUrl)
    const result = await checkUrlReachable(url);
    res.json(result);
  });

  // ─── Saludo de otro nodo ───────────────────────────────────────
  app.post('/api/peer/heartbeat', enabled, helloLimit, async (req, res) => {
    const result = await receiveHello(req.body);
    res.status(result.ok ? 200 : 400).json({ ...result, nodeId: getNodeId(), info: selfInfo() });
  });

  // ─── Network-level verification (used by dashboard) ───────────
  app.post('/api/network/verify/:siteId', async (req, res) => {
    const cfg = configLoader();
    if (!cfg.network?.enabled) return res.status(503).json({ error: 'Network not enabled' });
    const url = req.body.url;
    if (!url) return res.status(400).json({ error: 'url required' });
    const result = await verifyWithNetwork(url);
    res.json(result);
  });

  // ─── Network status (for settings panel) ──────────────────────
  app.get('/api/network/status', (req, res) => {
    const cfg = configLoader();
    const active = getActivePeers();
    res.json({
      enabled: cfg.network?.enabled || false,
      isBootstrap: cfg.network?.isBootstrap || false,
      nodeId: getNodeId(),
      publicKey: getPublicKeyB64(),
      nodeUrl: selfUrl() || null,
      reach: getReach(),
      activePeers: active.length,
      totalPeers: getAllPeers().length,
      peers: active.slice(0, 10).map(p => ({
        nodeId: p.nodeId,
        url: p.url,
        reputation: Math.round((p.reputation || 0) * 100),
        lastSeen: p.lastSeen,
        version: p.version,
        isBootstrap: p.isBootstrap || false,
      })),
    });
  });

  // ─── Modo bootstrap (público, sin contraseña) ─────────────────
  // /statusverse/… es el nombre que usará la v6; se atienden los dos
  const bootstrap = (req, res, next) => {
    const net = configLoader().network;
    return net?.enabled && net.isBootstrap ? next() : res.status(404).json({ error: 'Not a bootstrap server' });
  };
  for (const base of ['/statusmon', '/statusverse']) {
    app.get(`${base}/peers`, bootstrap, (req, res) => res.json(getPublicPeerList()));
    app.post(`${base}/peers/register`, bootstrap, helloLimit, async (req, res) => {
      const result = await receiveHello(req.body);
      res.status(result.listed ? 200 : 400).json(result);
    });
    app.get(`${base}/peers/health`, bootstrap, (req, res) => res.json({
      status: 'ok',
      nodeId: getNodeId(),
      activePeers: getActivePeers().length,
      uptime: process.uptime(),
      version: version(),
    }));
  }
};
