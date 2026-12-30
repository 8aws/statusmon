/**
 * i18n.js — idiomas
 * El español es el texto original: cada idioma es un JSON que asocia la frase
 * en español con su traducción, así que lo que falte se ve en español.
 * Los de serie están en public/lang/; para añadir otro (o retocar uno) basta
 * dejar <código>.json en la carpeta lang/ de los datos.
 */
const fs = require('fs');
const path = require('path');

const BUILTIN = path.join(__dirname, '../public/lang');
const CODE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const SOURCE = { code: 'es', name: 'Español', locale: 'es-ES' };
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const fill = (s, args) => (args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? args[i] : m)) : s);

// Un fichero de idioma traído de fuera se muestra dentro del panel: solo puede
// llevar las etiquetas que ya tiene la frase original y ninguna comilla recta
function harmless(key, value) {
  const tags = key.match(/<[^>]*>/g) || [];
  const used = value.match(/<[^>]*>/g) || [];
  if (used.some(t => !tags.includes(t))) return null;
  return value.split(/(<[^>]*>)/).map((part, i) =>
    (i % 2 ? part : part.replace(/</g, '‹').replace(/"/g, '”').replace(/'/g, '’').replace(/`/g, '’'))).join('');
}

module.exports = dataDir => {
  const extraDir = path.join(dataDir, 'lang');
  const cache = new Map();

  const stamp = file => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
  function read(file) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`[i18n] ${path.basename(file)} no se puede leer: ${e.message}`);
      return {};
    }
  }

  function load(code) {
    if (!CODE.test(code || '')) return { dict: {}, patterns: [] };
    const builtin = path.join(BUILTIN, `${code}.json`);
    const extra = path.join(extraDir, `${code}.json`);
    const key = `${stamp(builtin)}:${stamp(extra)}`;
    const hit = cache.get(code);
    if (hit && hit.key === key) return hit;
    const dict = Object.create(null);
    for (const [k, v] of Object.entries(read(builtin))) if (typeof v === 'string' && v) dict[norm(k)] = v;
    for (const [k, v] of Object.entries(read(extra))) {
      if (typeof v !== 'string' || !v) continue;
      const clean = k.startsWith('@') ? v.replace(/[<>"'`]/g, '') : harmless(k, v);
      if (clean !== null) dict[norm(k)] = clean;
    }
    // Las frases con huecos sirven para traducir mensajes ya compuestos
    const patterns = Object.keys(dict)
      .filter(k => /\{\d+\}/.test(k) && k.replace(/\{\d+\}/g, '').replace(/\W/g, '').length >= 4)
      .sort((a, b) => b.length - a.length)
      .map(k => {
        const order = [];
        const re = k.split(/\{(\d+)\}/).map((part, i) => {
          if (i % 2) { order.push(Number(part)); return '([\\s\\S]*?)'; }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }).join('');
        return { re: new RegExp(`^${re}$`), order, value: dict[k] };
      });
    const loaded = { key, dict, patterns };
    cache.set(code, loaded);
    return loaded;
  }

  function codes() {
    const found = new Set(['es']);
    for (const dir of [BUILTIN, extraDir]) {
      try {
        for (const f of fs.readdirSync(dir)) {
          const code = f.replace(/\.json$/, '');
          if (f.endsWith('.json') && CODE.test(code)) found.add(code);
        }
      } catch { /* sin carpeta */ }
    }
    return [...found];
  }
  const info = code => {
    const { dict } = load(code);
    const base = code === 'es' ? SOURCE : { code, name: code, locale: code };
    return { code, name: dict['@name'] || base.name, locale: dict['@locale'] || base.locale };
  };
  const list = () => codes().map(info);

  // Lo elegido en el navegador y, si no, lo que pide el navegador
  function pick(req) {
    const available = codes();
    const cookie = /(?:^|;\s*)sm_lang=([A-Za-z-]+)/.exec(req.headers.cookie || '');
    if (cookie && available.includes(cookie[1])) return cookie[1];
    const wanted = String(req.headers['accept-language'] || '').split(',')
      .map(part => { const [tag, q] = part.trim().split(';q='); return { tag, q: q === undefined ? 1 : Number(q) || 0 }; })
      .filter(x => x.tag && x.tag !== '*' && x.q > 0)
      .sort((a, b) => b.q - a.q);
    for (const { tag } of wanted) {
      const found = available.find(c => c.toLowerCase() === tag.toLowerCase())
        || available.find(c => c.split('-')[0] === tag.split('-')[0].toLowerCase());
      if (found) return found;
    }
    // Un navegador en un idioma que no tenemos entenderá mejor el inglés
    return wanted.length && available.includes('en') ? 'en' : 'es';
  }

  function t(lang, key, ...args) {
    const value = load(lang).dict[norm(key)];
    return fill(value === undefined ? key : value, args);
  }

  // Para mensajes que ya vienen compuestos en español (errores, avisos guardados)
  function message(lang, text) {
    if (lang === 'es' || typeof text !== 'string' || !text) return text;
    const { dict, patterns } = load(lang);
    const exact = dict[norm(text)];
    if (exact !== undefined) return exact;
    for (const p of patterns) {
      const m = p.re.exec(text);
      if (!m) continue;
      const args = [];
      p.order.forEach((n, i) => { args[n] = message(lang, m[i + 1]); });
      return p.value.replace(/\{(\d+)\}/g, (whole, n) => args[n] ?? '');
    }
    return text;
  }

  const clientData = req => {
    const lang = pick(req);
    const { locale } = info(lang);
    return { lang, locale, dict: { ...load(lang).dict }, langs: list().map(({ code, name }) => ({ code, name })) };
  };

  return { pick, t, message, list, info, clientData, CODE };
};
