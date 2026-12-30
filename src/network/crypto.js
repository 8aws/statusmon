/**
 * network/crypto.js
 * Identidad del nodo (par de claves ED25519) y mensajes firmados
 * Uses tweetnacl — pure JS, no native compilation needed
 */

const nacl = require('tweetnacl');
// Ojo: en tweetnacl-util, decodeUTF8 es texto → bytes (y encodeUTF8, al revés)
const { encodeBase64, decodeBase64, decodeUTF8 } = require('tweetnacl-util');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ─── Node identity ────────────────────────────────────────────────
let _keypair = null;

function loadOrCreateKeypair(dataDir) {
  const keyFile = path.join(dataDir, '.nodekey');
  if (fs.existsSync(keyFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
      _keypair = {
        publicKey: decodeBase64(raw.publicKey),
        secretKey: decodeBase64(raw.secretKey),
      };
      return _keypair;
    } catch {}
  }
  // Generate new signing keypair (ED25519)
  _keypair = nacl.sign.keyPair();
  fs.writeFileSync(keyFile, JSON.stringify({
    publicKey: encodeBase64(_keypair.publicKey),
    secretKey: encodeBase64(_keypair.secretKey),
  }), { mode: 0o600 });
  return _keypair;
}

function getKeypair() { return _keypair; }

function getNodeId() {
  return _keypair ? hashKey(_keypair.publicKey) : null;
}

const hashKey = key => crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);

// El ID sale de la clave pública: así nadie puede usar el de otro nodo
function nodeIdOf(publicKeyB64) {
  try { return hashKey(decodeBase64(publicKeyB64)); } catch { return null; }
}

function getPublicKeyB64() {
  if (!_keypair) return null;
  return encodeBase64(_keypair.publicKey);
}

// ─── Signing ──────────────────────────────────────────────────────
function sign(message) {
  if (!_keypair) throw new Error('Keypair not loaded');
  return encodeBase64(nacl.sign.detached(decodeUTF8(message), _keypair.secretKey));
}

function verify(message, signatureB64, publicKeyB64) {
  try {
    return nacl.sign.detached.verify(decodeUTF8(message), decodeBase64(signatureB64), decodeBase64(publicKeyB64));
  } catch { return false; }
}

// ─── Signed peer message ──────────────────────────────────────────
function signedMessage(payload) {
  const msg = { ...payload, ts: Date.now(), nodeId: getNodeId() };
  msg.sig = sign(JSON.stringify({ ...msg, sig: undefined }));
  return msg;
}

const MAX_CLOCK_SKEW = 5 * 60 * 1000; // margen para relojes desajustados

function verifyMessage(msg, senderPublicKeyB64) {
  const { sig, ...rest } = msg;
  if (typeof sig !== 'string' || !(Math.abs(Date.now() - msg.ts) <= MAX_CLOCK_SKEW)) return false;
  return verify(JSON.stringify(rest), sig, senderPublicKeyB64);
}

// Mensaje firmado por el dueño del nodeId que declara
function verifyIdentity(msg) {
  return !!msg && typeof msg === 'object' && typeof msg.publicKey === 'string'
    && nodeIdOf(msg.publicKey) === msg.nodeId && verifyMessage(msg, msg.publicKey);
}

module.exports = {
  loadOrCreateKeypair, getKeypair, getNodeId, getPublicKeyB64,
  nodeIdOf, sign, verify, signedMessage, verifyMessage, verifyIdentity,
};
