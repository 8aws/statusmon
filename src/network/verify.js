/**
 * network/verify.js
 * Cross-verification of URLs using peer network
 * Weighted consensus based on peer reputation
 */

const { getVotingPeers, peerRequest, recordPeerSuccess, recordPeerFailure } = require('./peers');
const { getNodeId } = require('./crypto');
const { isPrivateHost, publicLookup } = require('./address');
const { shareable } = require('../confirm');
const https = require('https');
const http = require('http');

const VERIFY_TIMEOUT = 8000;
const MAX_PEERS_TO_ASK = 4;
const MIN_PEERS_FOR_CONSENSUS = 2;

// ─── SSRF guard ───────────────────────────────────────────────────
// Solo http/https hacia direcciones públicas
function isSafeVerifyUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return /^https?:$/.test(u.protocol) && !isPrivateHost(u.hostname);
  } catch { return false; }
}

// ─── Ask peers to verify a URL ────────────────────────────────────
async function verifyWithNetwork(url) {
  // Sin usuario, contraseña ni parámetros: los nodos son de otras personas
  if (!shareable(url)) return { consensus: null, reason: 'private_url', peers: [], votes: {} };
  const peers = getVotingPeers();
  if (peers.length < MIN_PEERS_FOR_CONSENSUS) {
    return { consensus: null, reason: 'insufficient_peers', peers: [], votes: {} };
  }

  // Pick random sample of voting peers
  const sample = peers
    .sort(() => Math.random() - 0.5)
    .slice(0, MAX_PEERS_TO_ASK);

  const votes = [], failed = [];
  await Promise.allSettled(sample.map(async peer => {
    try {
      const res = await peerRequest(peer.url, `api/peer/verify?url=${encodeURIComponent(url)}`);
      if (res.status === 200 && typeof res.body.reachable === 'boolean') {
        votes.push({ nodeId: peer.nodeId, reachable: res.body.reachable, latency: res.body.latencyMs, reputation: peer.reputation });
        recordPeerSuccess(peer.nodeId);
      }
    } catch { failed.push(peer.nodeId); }
  }));
  // Si no contesta ninguno, lo más probable es que el problema sea nuestro
  if (votes.length) failed.forEach(recordPeerFailure);

  if (votes.length < MIN_PEERS_FOR_CONSENSUS) {
    return { consensus: null, reason: 'not_enough_responses', peers: votes, votes: {} };
  }

  // Weighted consensus
  let upWeight = 0, downWeight = 0;
  votes.forEach(v => {
    if (v.reachable) upWeight += v.reputation;
    else downWeight += v.reputation;
  });

  const totalWeight = upWeight + downWeight;
  const consensus = upWeight / totalWeight >= 0.5 ? 'up' : 'down';
  const confidence = Math.abs(upWeight - downWeight) / totalWeight;

  return {
    consensus,
    confidence: Math.round(confidence * 100),
    upVotes: votes.filter(v => v.reachable).length,
    downVotes: votes.filter(v => !v.reachable).length,
    totalPeersAsked: sample.length,
    totalPeersResponded: votes.length,
    peers: votes.map(v => ({
      nodeId: v.nodeId.slice(0, 8) + '…', // anonymize
      reachable: v.reachable,
      latency: v.latency,
    })),
    ts: Date.now(),
  };
}

// ─── Verify a URL from THIS node (called by peers) ────────────────
async function checkUrlReachable(url) {
  if (!isSafeVerifyUrl(url)) {
    // null, no false: no poder comprobarla no es un voto de «caído»
    return { reachable: null, error: 'URL not allowed', latencyMs: 0, nodeId: getNodeId() };
  }
  return new Promise(resolve => {
    const start = Date.now();
    try {
      const u = new URL(url);
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request({
        hostname: u.hostname.replace(/^\[|\]$/g, ''),
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: 'HEAD',
        timeout: VERIFY_TIMEOUT,
        headers: { 'User-Agent': 'StatusMon-Network/5.9' },
        lookup: publicLookup,
        rejectUnauthorized: false,
      }, res => {
        res.resume();
        resolve({
          reachable: res.statusCode < 500,
          statusCode: res.statusCode,
          latencyMs: Date.now() - start,
          nodeId: getNodeId(),
        });
      });
      req.on('timeout', () => { req.destroy(); resolve({ reachable: false, error: 'Timeout', latencyMs: VERIFY_TIMEOUT, nodeId: getNodeId() }); });
      req.on('error', e => resolve({ reachable: e.code === 'EPRIVATE' ? null : false, error: e.message, latencyMs: Date.now() - start, nodeId: getNodeId() }));
      req.end();
    } catch(e) {
      resolve({ reachable: false, error: e.message, latencyMs: 0, nodeId: getNodeId() });
    }
  });
}

module.exports = { verifyWithNetwork, checkUrlReachable };
