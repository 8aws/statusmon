// Firma de los ZIP de cada versión (Ed25519). Se firma la versión junto al
// contenido: así un ZIP antiguo y bien firmado no puede hacerse pasar por nuevo.
const crypto = require('crypto');

const message = (version, zip) =>
  Buffer.from(`statusmon-release\n${version}\n${crypto.createHash('sha256').update(zip).digest('hex')}\n`);

const sign = (version, zip, privateKey) => crypto.sign(null, message(version, zip), privateKey).toString('base64');

function verify(version, zip, signature, publicKey) {
  try {
    return crypto.verify(null, message(version, zip), publicKey, Buffer.from(String(signature).trim(), 'base64'));
  } catch { return false; }
}

module.exports = { sign, verify };
