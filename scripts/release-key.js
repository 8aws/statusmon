#!/usr/bin/env node
// Crea la clave con la que se firman las versiones. Se hace una sola vez.
//   node scripts/release-key.js
// La privada queda cifrada en este equipo (~/.statusmon/release-key.pem) y la
// pública en src/release-key.pub, que va en el repositorio.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ask = require('./passphrase');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const keyFile = arg('--key', path.join(os.homedir(), '.statusmon', 'release-key.pem'));
const pubFile = arg('--pub', path.join(__dirname, '..', 'src', 'release-key.pub'));

(async () => {
  if (fs.existsSync(keyFile)) {
    throw new Error(`Ya hay una clave en ${keyFile}. No se sobrescribe: las instalaciones que confían en ella dejarían de actualizarse.`);
  }
  const passphrase = await ask('Contraseña para la clave (mínimo 12 caracteres): ');
  if (passphrase.length < 12) throw new Error('La contraseña es demasiado corta');
  if (passphrase !== await ask('Repítela: ')) throw new Error('No coinciden');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase },
  });
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile, privateKey, { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(pubFile, publicKey);
  console.log(`\nClave privada: ${keyFile}\nClave pública: ${pubFile}`);
  console.log('\nGuarda una copia de la clave privada y de su contraseña (por ejemplo, en tu gestor de contraseñas).');
  console.log('Si se pierden, las instalaciones ya desplegadas no aceptarán más actualizaciones firmadas hasta cambiar su imagen.');
  console.log('La clave pública hay que confirmarla en el repositorio antes de publicar la versión.');
})().catch(e => { console.error(e.message); process.exit(1); });
