/**
 * network/peers.js
 * Tabla de nodos conocidos, reputación y peticiones entre nodos
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { getNodeId, nodeIdOf } = require('./crypto');
const { cleanUrl, isPrivateUrl } = require('./address');
const { network, selfUrl } = require('./self');

const PEERS_FILE_NAME = 'peers.json';
const MAX_PEERS = 200;
const PEER_TIMEOUT = 8000;
const MAX_RESPONSE = 512 * 1024;
const MISSES_TO_OFFLINE = 3;
const FORGET_AFTER = 7 * 24 * 60 * 60 * 1000;
const REPUTATION_DECAY = 0.95; // per check cycle
const MIN_REPUTATION_TO_VOTE = 0.3;

let _dataDir = null;
let _peersFile = null;
let peers = {}; // { nodeId: PeerEntry }

/*
PeerEntry {
  nodeId, url, publicKey, isBootstrap, version, continent, sitesMonitored, uptimePct,
  reputation: number,       // 0-1; crece al responder
  totalChecks, successfulChecks: number,
  lastSeen: number,         // última vez que respondió o saludó
  verifiedAt: number,       // última vez que se comprobó que la URL es suya
  missed: number,           // ciclos seguidos sin responder
  offline: boolean,
}
*/

let _configLoader = null;
function init(dataDir, configLoader) {
  _dataDir = dataDir;
  _peersFile = path.join(dataDir, PEERS_FILE_NAME);
  _configLoader = configLoader || null;
  loadPeers();
}

function loadPeers() {
  peers = {};
  if (!_peersFile || !fs.existsSync(_peersFile)) return;
  try {
    // Versiones anteriores guardaban entradas sin comprobar: se filtran aquí
    Object.values(JSON.parse(fs.readFileSync(_peersFile, 'utf8')) || {}).forEach(p => {
      const clean = cleanPeer(p);
      if (clean && clean.nodeId !== getNodeId()) peers[clean.nodeId] = { ...p, ...clean };
    });
  } catch { peers = {}; }
}

let _saveTimer = null;
function savePeers() {
  if (!_peersFile) return;
  fs.writeFileSync(_peersFile, JSON.stringify(peers, null, 2));
}
function savePeersThrottled() {
  if (_saveTimer || _configLoader?.().peersMemoryOnly !== false) return;
  _saveTimer = setTimeout(() => {
    _saveTimer = null;
    try { savePeers(); } catch (e) { console.warn('[network] no se pudo guardar peers.json:', e.message); }
  }, 60 * 1000); // como mucho una vez por minuto
}

// ─── Validación: nada de lo que manda otro nodo se guarda tal cual ─
const CONTINENTS = ['EU', 'NA', 'SA', 'AS', 'AF', 'OC'];
function cleanPeer(p) {
  if (!p || typeof p !== 'object' || typeof p.publicKey !== 'string' || nodeIdOf(p.publicKey) !== p.nodeId) return null;
  const url = cleanUrl(p.url);
  if (!url) return null;
  const inRange = (v, max) => (Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null);
  return {
    nodeId: p.nodeId, url, publicKey: p.publicKey,
    isBootstrap: p.isBootstrap === true,
    version: typeof p.version === 'string' && /^[\w.+-]{1,20}$/.test(p.version) ? p.version : null,
    continent: CONTINENTS.includes(p.continent) ? p.continent : null,
    sitesMonitored: inRange(p.sitesMonitored, 100000) || 0,
    uptimePct: inRange(p.uptimePct, 100),
  };
}

// Una dirección interna solo tiene sentido entre nodos de una red local
function isAcceptableUrl(url) {
  if (!isPrivateUrl(url)) return true;
  const extra = Array.isArray(network().extraBootstraps) ? network().extraBootstraps : [];
  return [selfUrl(), ...extra.map(cleanUrl)].some(u => u && isPrivateUrl(u));
}

function getAllPeers() { return Object.values(peers); }
function getActivePeers() {
  const cutoff = Date.now() - 30 * 60 * 1000; // seen in last 30 min
  return Object.values(peers).filter(p => p.lastSeen > cutoff && !p.offline);
}
function getPeer(nodeId) { return peers[nodeId] || null; }

// Guarda un nodo cuya firma y URL ya se han comprobado
function saveVerified(peer, verifiedAt = Date.now()) {
  if (peer.nodeId === getNodeId()) return;
  // La misma URL con otra identidad es el mismo nodo reinstalado
  Object.values(peers).forEach(p => { if (p.url === peer.url && p.nodeId !== peer.nodeId) delete peers[p.nodeId]; });
  peers[peer.nodeId] = {
    reputation: 0.1, // los nuevos empiezan abajo
    totalChecks: 0,
    successfulChecks: 0,
    ...peers[peer.nodeId],
    ...peer,
    verifiedAt, lastSeen: Date.now(), missed: 0, offline: false,
  };
  const all = Object.values(peers);
  if (all.length > MAX_PEERS) {
    all.sort((a, b) => a.offline - b.offline || b.reputation - a.reputation || b.lastSeen - a.lastSeen)
      .slice(MAX_PEERS).forEach(p => delete peers[p.nodeId]);
  }
  savePeersThrottled();
}

function recordPeerSuccess(nodeId) {
  if (!peers[nodeId]) return;
  peers[nodeId].totalChecks = (peers[nodeId].totalChecks || 0) + 1;
  peers[nodeId].successfulChecks = (peers[nodeId].successfulChecks || 0) + 1;
  peers[nodeId].lastSeen = Date.now();
  // Reputation grows toward 1 with successful checks (capped)
  const p = peers[nodeId];
  p.reputation = Math.min(1, (p.reputation || 0) + (1 - (p.reputation || 0)) * 0.05);
  savePeersThrottled();
}

function recordPeerFailure(nodeId) {
  if (!peers[nodeId]) return;
  peers[nodeId].totalChecks = (peers[nodeId].totalChecks || 0) + 1;
  const p = peers[nodeId];
  p.reputation = Math.max(0, (p.reputation || 0) * REPUTATION_DECAY);
  savePeersThrottled();
}

function recordPeerMiss(nodeId) {
  if (!peers[nodeId]) return;
  recordPeerFailure(nodeId);
  peers[nodeId].missed = (peers[nodeId].missed || 0) + 1;
  if (peers[nodeId].missed >= MISSES_TO_OFFLINE && !peers[nodeId].offline) {
    peers[nodeId].offline = true;
    console.log(`[network] nodo sin respuesta: ${peers[nodeId].url}`);
  }
}

function pruneOld() {
  const cutoff = Date.now() - FORGET_AFTER;
  Object.values(peers).forEach(p => { if (p.lastSeen < cutoff) delete peers[p.nodeId]; });
}

// Lista que se comparte con otros nodos
function getPublicPeerList() {
  return getActivePeers().map(({ nodeId, url, publicKey, isBootstrap, version, continent, sitesMonitored, uptimePct, reputation }) => ({
    nodeId, url, publicKey, isBootstrap, version, continent, sitesMonitored, uptimePct,
    reputation: Math.round((reputation || 0) * 100) / 100,
  }));
}

function getVotingPeers() {
  return getActivePeers().filter(p => p.reputation >= MIN_REPUTATION_TO_VOTE);
}

// ─── HTTP request to a peer ───────────────────────────────────────
function peerRequest(peerUrl, endpoint, opts = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, peerUrl.endsWith('/') ? peerUrl : peerUrl + '/');
    const lib = url.protocol === 'https:' ? https : http;
    const body = opts.body ? JSON.stringify(opts.body) : null;
    const req = lib.request({
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: opts.method || 'GET',
      timeout: opts.timeout || PEER_TIMEOUT,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'StatusMon-Network/5.9',
        ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
      },
      rejectUnauthorized: false,
    }, res => {
      let data = '';
      res.on('data', c => { data += c; if (data.length > MAX_RESPONSE) req.destroy(new Error('Response too large')); });
      res.on('error', reject);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    // Límite total: 'timeout' solo cuenta la inactividad
    const limit = setTimeout(() => req.destroy(new Error('Timeout')), (opts.timeout || PEER_TIMEOUT) * 1.5);
    req.on('close', () => clearTimeout(limit));
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    if (body) req.write(body);
    req.end();
  });
}

module.exports = {
  init, cleanPeer, isAcceptableUrl, saveVerified, getAllPeers, getActivePeers, getPeer,
  recordPeerSuccess, recordPeerFailure, recordPeerMiss, pruneOld,
  getVotingPeers, getPublicPeerList, peerRequest, savePeers,
};
