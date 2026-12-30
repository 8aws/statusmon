// Las actualizaciones por ZIP no tocan la imagen: cada versión se guarda en el
// volumen (DATA_DIR/app) y el server.js de la imagen arranca desde ella. Así
// sobreviven a recrear el contenedor y volver atrás es cambiar un puntero.
// Siempre corre el boot.js de la imagen: una versión rota no puede estropearlo.
const fs = require('fs');
const path = require('path');
const { compare } = require('./updates');

const IMAGE_ROOT = path.join(__dirname, '..');
const IMAGE_VERSION = require('../package.json').version;
const HOME = path.join(process.env.DATA_DIR || '/data', 'app');
const STATE = path.join(HOME, 'state.json');
const MAX_ATTEMPTS = 3;
const CONFIRM_AFTER = 20000;
const GIVE_UP_AFTER = 120000;

const versionDir = version => path.join(HOME, 'versions', version);
const major = version => String(version).split('.')[0];

function read() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) || {}; } catch { return {}; }
}
function write(state) {
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(STATE + '.tmp', JSON.stringify(state));
  fs.renameSync(STATE + '.tmp', STATE);
}

// Sirve si es más nueva que la imagen y de su misma versión mayor: lo demás
// (Node, dependencias) lo pone la imagen
const usable = version => !!version && compare(version, IMAGE_VERSION) > 0 && major(version) === major(IMAGE_VERSION)
  && fs.existsSync(path.join(versionDir(version), 'src', 'server.js'));

// La versión pendiente no ha llegado a funcionar: se vuelve a la anterior
function giveUp() {
  const state = read();
  if (!state.pending) return;
  write({ current: state.previous || null, previous: null, failed: state.current });
}

// Arranca la versión del volumen si la hay. Devuelve true si ya se ha encargado
function start() {
  if (global.__statusmonBoot) return false; // ya estamos dentro de ella
  // Esto es lo que la versión del volumen usa del boot de la imagen: no quitar nada
  const api = global.__statusmonBoot = module.exports;
  let state = read();
  if (state.pending && state.pending.attempts >= MAX_ATTEMPTS) { giveUp(); state = read(); }
  if (state.current && !usable(state.current)) {
    // La imagen ya la alcanza o la supera: se olvida, para que no reaparezca
    // si algún día se vuelve a una imagen anterior
    if (compare(state.current, IMAGE_VERSION) <= 0) try { write({}); } catch {}
    return false;
  }
  if (!state.current) return false;
  if (state.pending) {
    try { write({ ...state, pending: { attempts: state.pending.attempts + 1 } }); }
    catch (e) { console.warn('[update] no se puede escribir en /data:', e.message); return false; }
    setTimeout(() => { if (read().pending) { giveUp(); process.exit(1); } }, GIVE_UP_AFTER).unref();
  }
  api.running = state.current;
  // Las dependencias siguen siendo las de la imagen
  const Module = require('module');
  process.env.NODE_PATH = [path.join(IMAGE_ROOT, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
  try {
    require(path.join(versionDir(state.current), 'src', 'server.js'));
  } catch (e) {
    console.error(`[update] la v${state.current} no arranca:`, e);
    giveUp();
    process.exit(1); // el reinicio arranca limpio con la anterior
  }
  return true;
}

// La llama el servidor cuando lleva un rato escuchando sin caerse
function confirm() {
  setTimeout(() => {
    try {
      const state = read();
      if (!state.pending) return;
      delete state.pending;
      write({ ...state, installed: state.current });
      prune(state);
    } catch (e) { console.warn('[update]', e.message); }
  }, CONFIRM_AFTER).unref();
}

// Se guardan la que corre y la anterior
function prune(state) {
  const dir = path.join(HOME, 'versions');
  let all = [];
  try { all = fs.readdirSync(dir); } catch { return; }
  for (const version of all) {
    if (version !== state.current && version !== state.previous) fs.rmSync(path.join(dir, version), { recursive: true, force: true });
  }
}

module.exports = { start, confirm, read, write, usable, versionDir, major, home: HOME, running: 'image', IMAGE_VERSION, IMAGE_ROOT };
