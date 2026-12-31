'use strict';
// src/push.js — Web Push (VAPID + RFC 8291 aes128gcm) without npm deps
const crypto = require('crypto');
const https  = require('https');
const http   = require('http');
const fs     = require('fs');
const path   = require('path');

let _dataDir = null;
let _vapidKeys = null;
let _subject  = 'mailto:admin@statusmon.local';

function init(dataDir, subject) {
  _dataDir = dataDir;
  if (subject) _subject = subject;
  _vapidKeys = _loadOrCreateVapidKeys();
}

function getPublicKey() { return _vapidKeys ? _vapidKeys.pub : null; }

// ─── VAPID key management ─────────────────────────────────────────
// P-256 SPKI DER header is 26 bytes; remaining 65 bytes = uncompressed point
function _loadOrCreateVapidKeys() {
  if (!_dataDir) return null;
  const keyFile = path.join(_dataDir, '.vapid.json');
  if (fs.existsSync(keyFile)) {
    try { return JSON.parse(fs.readFileSync(keyFile, 'utf8')); } catch {}
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding:  { type: 'spki',  format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const rawPub = publicKey.slice(26); // 65 bytes: 0x04 || x(32) || y(32)
  const keys = {
    pub:  rawPub.toString('base64url'),   // for browser applicationServerKey
    priv: privateKey.toString('base64'),  // PKCS8 DER, for signing JWTs
  };
  fs.writeFileSync(keyFile, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

// ─── Subscription store ───────────────────────────────────────────
// Dos listas que no se mezclan: la de quien administra y la de los visitantes
const ADMIN = '.push-subs.json', VISITORS = '.public-subs.json';
function _loadSubs(file = ADMIN) { try { return JSON.parse(fs.readFileSync(path.join(_dataDir, file), 'utf8')); } catch { return []; } }
function _saveSubs(a, file = ADMIN) {
  try { fs.writeFileSync(path.join(_dataDir, file), JSON.stringify(a), { mode: 0o600 }); }
  catch(e) { console.warn('Push: no se pudo guardar suscripciones:', e.message); }
}
function clearAllSubscriptions(file) { _saveSubs([], file); }

// Con «max», no entran dispositivos nuevos si la lista está llena (devuelve 0)
function addSubscription(sub, file, max = Infinity) {
  const arr = _loadSubs(file);
  const idx = arr.findIndex(s => s.endpoint === sub.endpoint);
  if (idx >= 0) arr[idx] = sub; else if (arr.length >= max) return 0; else arr.push(sub);
  _saveSubs(arr, file);
  return arr.length;
}
function removeSubscription(endpoint, file) {
  const arr = _loadSubs(file), left = arr.filter(s => s.endpoint !== endpoint);
  if (left.length !== arr.length) _saveSubs(left, file);
}

// Lo que manda un visitante. El servidor hará peticiones a esa dirección, así que
// solo valen los servicios push de los navegadores
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
function visitorSubscription(sub) {
  try {
    const { endpoint, keys } = sub || {};
    if (typeof endpoint !== 'string' || endpoint.length > 1000) return null;
    const u = new URL(endpoint);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || !PUSH_HOSTS.test(u.hostname)) return null;
    const bytes = v => (typeof v === 'string' && v.length < 200 && /^[\w+/=-]+$/.test(v) ? Buffer.from(v, 'base64url') : Buffer.alloc(0));
    const p256dh = bytes(keys?.p256dh), auth = bytes(keys?.auth);
    if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return null;
    return { endpoint: u.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
  } catch { return null; }
}

// A todos los visitantes, de 50 en 50 y sin reintentos
async function notifyVisitors(payload) {
  const subs = _loadSubs(VISITORS);
  for (let i = 0; i < subs.length; i += 50) await notifyAll(payload, subs.slice(i, i + 50));
  return subs.length;
}

// ─── HKDF helpers (RFC 5869) ──────────────────────────────────────
function _hkdfExtract(salt, ikm) {
  return crypto.createHmac('sha256', salt).update(ikm).digest();
}
function _hkdfExpand(prk, info, len) {
  const blocks = Math.ceil(len / 32);
  const out = Buffer.alloc(blocks * 32);
  let t = Buffer.alloc(0);
  for (let i = 1; i <= blocks; i++) {
    const h = crypto.createHmac('sha256', prk);
    h.update(t); h.update(info); h.update(Buffer.from([i]));
    t = h.digest();
    t.copy(out, (i - 1) * 32);
  }
  return out.slice(0, len);
}

// ─── RFC 8291 aes128gcm message encryption ────────────────────────
function _encrypt(subscription, payload) {
  const rcvPub = Buffer.from(subscription.keys.p256dh, 'base64url');
  const auth   = Buffer.from(subscription.keys.auth,   'base64url');
  const plain  = Buffer.isBuffer(payload)
    ? payload
    : Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));

  // Ephemeral sender ECDH key pair
  const sndEcdh = crypto.createECDH('prime256v1');
  sndEcdh.generateKeys();
  const sndPub  = sndEcdh.getPublicKey(); // 65-byte uncompressed point

  // ECDH shared secret
  const ecdhSec = sndEcdh.computeSecret(rcvPub);

  // Combine with auth secret (RFC 8291 §3.3)
  const prk1  = _hkdfExtract(auth, ecdhSec);
  const info1 = Buffer.concat([Buffer.from('WebPush: info\x00'), rcvPub, sndPub]);
  const ikm   = _hkdfExpand(prk1, info1, 32);

  // Derive CEK + nonce from random salt
  const salt  = crypto.randomBytes(16);
  const prk2  = _hkdfExtract(salt, ikm);
  const cek   = _hkdfExpand(prk2, Buffer.from('Content-Encoding: aes128gcm\x00'), 16);
  const nonce = _hkdfExpand(prk2, Buffer.from('Content-Encoding: nonce\x00'), 12);

  // AES-128-GCM encrypt; pad with 0x02 (last-record delimiter per RFC 8188)
  const padded = Buffer.concat([plain, Buffer.from([2])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct     = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

  // Build aes128gcm body: salt(16) | rs(4 BE) | idlen(1) | keyid(65) | ciphertext
  const rs = Buffer.allocUnsafe(4);
  rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([sndPub.length]), sndPub, ct]);
}

// ─── VAPID JWT (ES256) ────────────────────────────────────────────
function _makeJwt(audience) {
  const hdr = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 43200; // 12 h
  const pld = Buffer.from(JSON.stringify({ aud: audience, exp, sub: _subject })).toString('base64url');
  const data = `${hdr}.${pld}`;

  const privKey = crypto.createPrivateKey({
    key:    Buffer.from(_vapidKeys.priv, 'base64'),
    format: 'der',
    type:   'pkcs8',
  });
  // ieee-p1363 = raw r||s (64 bytes) required by JWT ES256
  const sig = crypto.createSign('SHA256').update(data)
    .sign({ key: privKey, dsaEncoding: 'ieee-p1363' });
  return `${data}.${sig.toString('base64url')}`;
}

// ─── Deliver to one endpoint ──────────────────────────────────────
function _deliverOne(sub, body) {
  return new Promise((resolve) => {
    try {
      const u   = new URL(sub.endpoint);
      const jwt = _makeJwt(`${u.protocol}//${u.host}`);
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request({
        hostname: u.hostname,
        port:     u.port || (u.protocol === 'https:' ? 443 : 80),
        path:     u.pathname + u.search,
        method:   'POST',
        headers: {
          'Authorization':   `vapid t=${jwt},k=${_vapidKeys.pub}`,
          'Content-Type':    'application/octet-stream',
          'Content-Encoding':'aes128gcm',
          'TTL':             '86400',
          'Content-Length':  body.length,
        },
      }, (res) => {
        res.resume();
        if (res.statusCode === 410 || res.statusCode === 404) [ADMIN, VISITORS].forEach(f => removeSubscription(sub.endpoint, f));
        resolve({ ok: res.statusCode < 300, status: res.statusCode });
      });
      req.on('error', (e) => resolve({ ok: false, error: e.message }));
      req.setTimeout(10000, () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
      req.write(body);
      req.end();
    } catch(e) { resolve({ ok: false, error: e.message }); }
  });
}

// ─── Public API ───────────────────────────────────────────────────
// Devuelve las suscripciones a las que merece la pena reintentar: las que fallaron
// por la red o por el servidor de envío, no las que rechazaron el mensaje.
async function notifyAll(payload, subs = _loadSubs()) {
  if (!_vapidKeys || !subs.length) return [];
  const results = await Promise.all(subs.map(async sub => {
    try {
      const body = _encrypt(sub, payload);
      return await _deliverOne(sub, body);
    } catch(e) {
      console.warn('Push error:', e.message);
      return { ok: false, error: e.message };
    }
  }));
  const ok      = results.filter(r => r.ok).length;
  const expired = results.filter(r => r.status === 404 || r.status === 410).length;
  const failed  = results.filter(r => !r.ok && r.status !== 404 && r.status !== 410).length;
  if (ok > 0)      console.log(`Push: ${ok}/${subs.length} entregadas`);
  if (expired > 0) console.log(`Push: ${expired} suscripción(es) expirada(s) eliminadas automáticamente`);
  if (failed > 0)  console.warn(`Push: ${failed} fallo(s) de entrega (endpoint accesible pero rechazó)`);
  const left = subs.filter((_, i) => !results[i].ok && (!results[i].status || results[i].status === 429 || results[i].status >= 500));
  left.delivered = ok; // para la cronología: sin pendientes no quiere decir entregado
  return left;
}

function getSubscriptionCount(file) { return _loadSubs(file).length; }
const hasSubscription = (endpoint, file) => _loadSubs(file).some(s => s.endpoint === endpoint);

module.exports = { init, getPublicKey, addSubscription, removeSubscription, notifyAll, getSubscriptionCount, clearAllSubscriptions,
  VISITORS, visitorSubscription, notifyVisitors, hasSubscription };
