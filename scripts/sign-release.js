#!/usr/bin/env node
// Firma una versión ya publicada:
//   node scripts/sign-release.js v6.0.0
// El ZIP se hace aquí, a partir de la etiqueta de este repositorio (no se firma
// nada descargado), y sustituye en el release al que dejó GitHub Actions.
// Con --dry-run solo lo crea y lo firma, sin subir nada.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ask = require('./passphrase');
const signature = require('../src/signature');

const REPO = '8aws/statusmon';
const root = path.join(__dirname, '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const keyFile = arg('--key', path.join(os.homedir(), '.statusmon', 'release-key.pem'));
const dryRun = process.argv.includes('--dry-run');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });

(async () => {
  const tag = process.argv[2] || '';
  if (!/^v\d+(\.\d+)*$/.test(tag)) throw new Error('Uso: node scripts/sign-release.js v6.0.0');
  const version = tag.slice(1);
  const ref = `refs/tags/${tag}`;
  const show = file => git('show', `${ref}:${file}`);

  if (JSON.parse(show('package.json')).version !== version) throw new Error(`package.json de ${tag} no dice ${version}`);
  if (!show('src/server.js').includes(`const APP_VERSION = '${version}';`)) throw new Error(`server.js de ${tag} no dice ${version}`);
  if (!fs.existsSync(keyFile)) throw new Error(`No hay clave en ${keyFile}: créala con node scripts/release-key.js`);
  if (!dryRun) execFileSync('gh', ['release', 'view', tag, '--repo', REPO], { stdio: 'ignore' });

  const passphrase = await ask('Contraseña de la clave: ');
  let privateKey;
  try { privateKey = crypto.createPrivateKey({ key: fs.readFileSync(keyFile), passphrase }); }
  catch { throw new Error('Contraseña incorrecta'); }
  // La app comprueba con la pública que lleva dentro: si no es la pareja, no sirve
  const published = crypto.createPublicKey(show('src/release-key.pub')).export({ type: 'spki', format: 'der' });
  if (!published.equals(crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }))) {
    throw new Error(`La clave no corresponde a src/release-key.pub de ${tag}`);
  }

  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'statusmon-release-'));
  const zipFile = path.join(out, `statusverse-v${version}.zip`);
  git('archive', '--format=zip', `--prefix=statusverse-v${version}/`, '-o', zipFile, ref, '--', '.', ':(exclude).github');
  fs.writeFileSync(`${zipFile}.sig`, signature.sign(version, fs.readFileSync(zipFile), privateKey) + '\n');

  if (dryRun) return console.log(`Sin subir nada:\n${zipFile}\n${zipFile}.sig`);
  execFileSync('gh', ['release', 'upload', tag, zipFile, `${zipFile}.sig`, '--clobber', '--repo', REPO], { stdio: 'inherit' });
  fs.rmSync(out, { recursive: true, force: true });
  console.log(`${tag} firmada: el ZIP y su firma están en el release.`);
})().catch(e => { console.error(e.message); process.exit(1); });
