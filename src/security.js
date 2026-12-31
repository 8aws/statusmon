// ─── Verificación en dos pasos ────────────────────────────────────
// Códigos TOTP (RFC 6238), los de Google Authenticator, Aegis, 1Password…
const crypto = require('crypto');

const STEP = 30000;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toBase32(buffer) {
  let bits = 0, value = 0, out = '';
  for (const byte of buffer) {
    value = (value << 8 | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[value >>> (bits - 5) & 31]; bits -= 5; }
  }
  return bits ? out + ALPHABET[value << (5 - bits) & 31] : out;
}

function fromBase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const char of String(text).toUpperCase()) {
    const at = ALPHABET.indexOf(char);
    if (at < 0) continue;
    value = (value << 5 | at) & 0xfff;
    bits += 5;
    if (bits >= 8) { out.push(value >>> (bits - 8) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newSecret = () => toBase32(crypto.randomBytes(20));

function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, '0');
}

// El paso al que corresponde el código, o null. Admite el anterior y el
// siguiente (relojes algo desfasados); uno ya usado no vale otra vez
function verifyCode(secret, code, lastStep = 0, now = Date.now()) {
  const given = String(code).replace(/\s/g, '');
  if (!secret || !/^\d{6}$/.test(given)) return null;
  const current = Math.floor(now / STEP);
  for (const step of [current, current - 1, current + 1]) {
    if (step > lastStep && crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(given))) return step;
  }
  return null;
}

const otpauth = (secret, account) => `otpauth://totp/StatusVerse:${encodeURIComponent(account)}?secret=${secret}&issuer=StatusVerse`;

// Códigos de un solo uso para cuando no se tiene el móvil. Se guarda su huella
const fingerprint = code => crypto.createHash('sha256').update(String(code).toLowerCase().replace(/[^0-9a-f]/g, '')).digest('hex');
function newRecoveryCodes(n = 8) {
  const codes = Array.from({ length: n }, () => crypto.randomBytes(5).toString('hex').replace(/^(.{5})/, '$1-'));
  return { codes, hashes: codes.map(fingerprint) };
}

module.exports = { toBase32, fromBase32, newSecret, codeAt, verifyCode, otpauth, fingerprint, newRecoveryCodes };
