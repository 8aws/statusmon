/**
 * network/heartbeat.js
 * Ciclo de la red: saludar a los nodos conocidos, descubrir otros nuevos y
 * detectar los que dejan de responder.
 *
 * Un saludo lleva la tarjeta firmada de quien lo envía y recibe la del otro. A un
 * nodo solo se le admite si la firma es válida y su URL responde con esa misma
 * identidad: nadie puede apuntar direcciones ajenas ni inventadas.
 */

const peers = require('./peers');
const { verifyIdentity, getNodeId } = require('./crypto');
const { selfInfo, selfUrl, network } = require('./self');
const { seedUrls } = require('./bootstrap');
const { cleanUrl, isPrivateUrl } = require('./address');

const CYCLE_INTERVAL = 5 * 60 * 1000;
const FIRST_RETRY = 30 * 1000;            // por si los demás aún estaban arrancando
const REVERIFY_AFTER = 24 * 60 * 60 * 1000;
const BATCH = 10;
const MAX_NEW_PER_CYCLE = 20;
const MAX_CALLBACKS = 20;                 // comprobaciones de URL simultáneas

let timer = null, retryTimer = null, running = false, callbacks = 0;
let reach = null; // qué responden los demás sobre nuestra URL: { listed, reason }

async function inBatches(items, fn) {
  for (let i = 0; i < items.length; i += BATCH) {
    await Promise.all(items.slice(i, i + BATCH).map(x => fn(x).catch(() => null)));
  }
}

// ─── Saludar ──────────────────────────────────────────────────────
// true si el nodo respondió con una identidad válida
async function hello(url, followed = false) {
  const target = cleanUrl(url);
  if (!target || target === selfUrl() || !peers.isAcceptableUrl(target)) return false;
  const hideUrl = isPrivateUrl(selfUrl()) && !isPrivateUrl(target);
  const res = await peers.peerRequest(target, 'api/peer/heartbeat', { method: 'POST', body: selfInfo({ hideUrl }) });
  const info = res.status === 200 ? res.body?.info : null;
  if (!info || !verifyIdentity(info) || info.nodeId === getNodeId()) return false;
  if (selfUrl() && !hideUrl && (!reach || !reach.listed)) reach = { listed: res.body.listed === true, reason: res.body.reason || null };
  const peer = peers.cleanPeer(info);
  if (!peer) return true; // nodo pasivo: responde, pero no tiene URL que apuntar
  // Entramos por otra dirección (p. ej. la IP local): se le apunta por la suya
  if (peer.url !== target) return followed ? false : hello(peer.url, true);
  peers.saveVerified(peer);
  return true;
}

// ─── Recibir un saludo ────────────────────────────────────────────
async function receiveHello(payload) {
  if (!verifyIdentity(payload)) return { ok: false, listed: false, reason: 'bad_signature' };
  if (payload.nodeId === getNodeId()) return { ok: true, listed: false, reason: 'self' };
  if (!payload.url) return { ok: true, listed: false, reason: 'passive' };
  const peer = peers.cleanPeer(payload);
  if (!peer) return { ok: true, listed: false, reason: 'bad_url' };
  if (!peers.isAcceptableUrl(peer.url)) return { ok: true, listed: false, reason: 'private_url' };

  const known = peers.getPeer(peer.nodeId);
  const trusted = known && known.url === peer.url && !known.offline && Date.now() - (known.verifiedAt || 0) < REVERIFY_AFTER;
  if (trusted) {
    peers.saveVerified(peer, known.verifiedAt);
    return { ok: true, listed: true };
  }
  if (callbacks >= MAX_CALLBACKS) return { ok: true, listed: false, reason: 'busy' };
  callbacks++;
  try {
    const res = await peers.peerRequest(peer.url, 'api/peer/info', { timeout: 5000 });
    const info = res.status === 200 ? res.body : null;
    if (!info || !verifyIdentity(info) || info.nodeId !== peer.nodeId || cleanUrl(info.url) !== peer.url) {
      return { ok: true, listed: false, reason: 'unreachable' };
    }
    peers.saveVerified(peer);
    return { ok: true, listed: true };
  } catch {
    return { ok: true, listed: false, reason: 'unreachable' };
  } finally { callbacks--; }
}

// ─── Descubrir nodos preguntando a los que ya conocemos ───────────
async function discover() {
  const active = peers.getActivePeers();
  const sources = [
    ...active.filter(p => p.isBootstrap).slice(0, 3),
    ...active.filter(p => !p.isBootstrap).sort(() => Math.random() - 0.5).slice(0, 3),
  ];
  const known = new Set([selfUrl(), ...peers.getAllPeers().map(p => p.url)]);
  const found = new Set();
  await inBatches(sources, async source => {
    const res = await peers.peerRequest(source.url, 'api/peer/peers');
    if (res.status !== 200 || !Array.isArray(res.body)) return;
    res.body.slice(0, 500).forEach(p => {
      const url = cleanUrl(p?.url);
      if (url && !known.has(url)) found.add(url);
    });
  });
  await inBatches([...found].slice(0, MAX_NEW_PER_CYCLE), url => hello(url));
}

async function cycle() {
  if (running || !network().enabled) return;
  running = true;
  reach = null;
  try {
    const known = peers.getAllPeers();
    const knownUrls = new Set(known.map(p => p.url));
    await inBatches(known, async peer => {
      const ok = await hello(peer.url).catch(() => false);
      if (ok) peers.recordPeerSuccess(peer.nodeId); else peers.recordPeerMiss(peer.nodeId);
    });
    await inBatches(seedUrls().filter(u => !knownUrls.has(u)), url => hello(url));
    await discover();
    peers.pruneOld();
  } finally { running = false; }
}

// ─── Programación ─────────────────────────────────────────────────
function start() {
  stop();
  timer = setInterval(cycle, CYCLE_INTERVAL);
  retryTimer = setTimeout(cycle, FIRST_RETRY);
  cycle();
}

function stop() {
  clearInterval(timer); clearTimeout(retryTimer);
  timer = retryTimer = null;
}

module.exports = { start, stop, receiveHello, getReach: () => reach };
