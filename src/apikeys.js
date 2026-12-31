// ─── Claves de API ────────────────────────────────────────────────
// Para que un despliegue u otra web pidan cosas sin iniciar sesión. Cada clave
// lleva solo los permisos que se le den y, si se quiere, solo unos servicios.
// Se guarda su huella: la clave se ve una vez, al crearla.

const crypto = require('crypto');

const SCOPES = ['maintenance', 'create'];
const MAX_KEYS = 30;
const MAX_CREATED = 100; // altas por clave: un bucle en un script no llena el panel
const PREFIX = 'smk_';

const fingerprint = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const text = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, limit);

// file: dónde se guardan. write(ruta, texto): escritura segura
module.exports = (file, fs, write) => {
  let keys;
  function load() {
    if (keys) return keys;
    try { keys = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) {
      // Ilegible no es lo mismo que vacío: no se pisa
      if (e.code !== 'ENOENT') throw new Error('No se pueden leer las claves de API');
      keys = [];
    }
    return keys;
  }
  const save = () => write(file, JSON.stringify(keys, null, 2));

  // Lo que se enseña: sin la huella
  const view = ({ hash, created, ...key }) => ({ ...key, created: created.length });
  const list = () => load().map(view);

  // input: { name, scopes, services }. ids: los servicios que existen
  function add(input, ids, now = Date.now()) {
    const name = text(input?.name, 60);
    if (!name) return { error: 'Ponle un nombre a la clave' };
    const scopes = SCOPES.filter(s => Array.isArray(input.scopes) && input.scopes.includes(s));
    if (!scopes.length) return { error: 'Elige al menos un permiso' };
    const services = [...new Set(Array.isArray(input.services) ? input.services : [])].filter(id => ids.includes(id));
    const all = input.all === true;
    if (scopes.includes('maintenance') && !all && !services.length && !scopes.includes('create')) {
      return { error: 'Elige sobre qué servicios puede actuar' };
    }
    if (load().length >= MAX_KEYS) return { error: 'Hay demasiadas claves: quita alguna' };
    const secret = PREFIX + crypto.randomBytes(32).toString('base64url');
    const key = {
      id: crypto.randomBytes(6).toString('hex'), name, scopes, all, services: all ? [] : services,
      hint: secret.slice(-4), hash: fingerprint(secret), createdAt: now, lastUsed: null, created: [],
    };
    keys.push(key);
    save();
    return { key: view(key), secret };
  }

  function remove(id) {
    const before = load().length;
    keys = keys.filter(k => k.id !== id);
    if (keys.length === before) return false;
    save();
    return true;
  }

  // La clave que corresponde, o null. La hora de uso se guarda como mucho una vez por minuto
  function find(secret, now = Date.now()) {
    if (!String(secret || '').startsWith(PREFIX)) return null;
    const given = Buffer.from(fingerprint(secret), 'hex');
    const key = load().find(k => crypto.timingSafeEqual(given, Buffer.from(k.hash, 'hex')));
    if (!key) return null;
    if (!key.lastUsed || now - key.lastUsed > 60000) { key.lastUsed = now; save(); }
    return key;
  }

  // Sobre qué puede actuar: lo que se le dio y lo que ella misma dio de alta
  const reaches = (key, id) => key.all || key.services.includes(id) || key.created.includes(id);

  const full = key => key.created.length >= MAX_CREATED;
  function remember(key, id) {
    key.created.push(id);
    save();
  }
  // Un servicio borrado deja de contar para el tope
  function forget(id) {
    if (!load().some(k => k.created.includes(id) || k.services.includes(id))) return;
    keys.forEach(k => {
      k.created = k.created.filter(x => x !== id);
      k.services = k.services.filter(x => x !== id);
    });
    save();
  }

  return { SCOPES, list, add, remove, find, reaches, full, remember, forget };
};
