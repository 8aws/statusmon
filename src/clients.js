// ─── Páginas por cliente ──────────────────────────────────────────
// Cada cliente tiene su página de estado y su informe, con su logotipo y su
// color, y solo con sus servicios. De serie, solo se entra con su enlace.

const crypto = require('crypto');

const MAX = 100;
const LOGO_BYTES = 256 * 1024;

const line = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limit);
const block = (value, limit) => String(value ?? '').replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const slugify = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');
const newKey = () => crypto.randomBytes(18).toString('base64url');

// Solo una imagen incrustada: nada que la página tenga que ir a buscar fuera
function logoOk(value) {
  const m = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  return !!m && m[1].length * 3 / 4 <= LOGO_BYTES;
}

function website(value) {
  const raw = line(value, 200);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
    return u.href;
  } catch { return null; }
}

// Hasta cinco direcciones, separadas por comas; null si alguna no lo es
function emails(value) {
  const list = String(value ?? '').split(/[,;\s]+/).filter(Boolean);
  const ok = a => a.length <= 254 && /^[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[^\s@<>()"',;:\\]+$/.test(a);
  return list.length <= 5 && list.every(ok) ? list.join(', ') : null;
}

// Los datos del panel, comprobados. ids: los servicios que existen
function clean(input, ids, list, previous = null) {
  const data = input || {};
  const name = line(data.name, 80);
  if (!name) return { error: 'El cliente necesita un nombre' };
  const slug = slugify(data.slug || name);
  if (!slug) return { error: 'El cliente necesita una dirección con letras o números' };
  if (list.some(c => c.slug === slug && c.id !== previous?.id)) return { error: 'Ya hay otro cliente con esa dirección' };
  if (!previous && list.length >= MAX) return { error: 'No caben más clientes' };
  const logo = String(data.logo || '');
  if (logo && !logoOk(logo)) return { error: 'El logotipo tiene que ser una imagen de menos de 256 KB' };
  const site = website(data.website);
  if (site === null) return { error: 'La web del cliente tiene que empezar por http:// o https://' };
  const email = emails(data.email);
  if (email === null) return { error: 'Alguna dirección de correo no es válida' };
  const known = new Set(ids);
  const unique = value => [...new Set(Array.isArray(value) ? value : [])];
  return { item: {
    id: previous?.id || crypto.randomBytes(6).toString('hex'),
    name, slug,
    services: unique(data.services).filter(id => known.has(id)),
    tags: unique(unique(data.tags).map(t => line(t, 40)).filter(Boolean)).slice(0, 30),
    logo, website: site,
    accent: /^#[0-9a-f]{6}$/i.test(data.accent || '') ? data.accent : '',
    theme: data.theme === 'light' ? 'light' : 'dark',
    intro: block(data.intro, 500),
    private: data.private !== false,
    credit: data.credit !== false,
    key: previous?.key || newKey(),
    email, autoSend: !!email && data.autoSend === true,
    // Lo último enviado no lo cambia el formulario
    ...(previous?.sent ? { sent: previous.sent } : {}),
  } };
}

// Los suyos: los marcados uno a uno y los que lleven alguna de sus etiquetas
function sitesOf(client, sites) {
  const tags = new Set(client.tags.map(t => t.toLowerCase()));
  return sites.filter(s => client.services.includes(s.id) || (s.tags || []).some(t => tags.has(String(t).toLowerCase())));
}

// ¿Puede verla quien trae esta clave?
function allows(client, given) {
  if (!client.private) return true;
  const hash = v => crypto.createHash('sha256').update(v).digest();
  return typeof given === 'string' && !!client.key && crypto.timingSafeEqual(hash(given), hash(client.key));
}

module.exports = { clean, slugify, newKey, sitesOf, allows };
