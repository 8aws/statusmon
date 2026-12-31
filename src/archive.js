// ─── Histórico a largo plazo ──────────────────────────────────────
// Lo que pasa de un año largo sale de los datos vivos y se guarda por años,
// comprimido y cifrado: historico-2027.smz. La clave (.archivekey) va en los
// backups junto a ellos: el cifrado protege un archivo que se copie suelto.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const MAGIC = Buffer.from('SMH1');
const FILE = /^historico-(\d{4})\.smz$/;
const empty = () => ({ daily: {}, incidents: [], notices: [], names: {} });

module.exports = function archive(dir, write) {
  const keyFile = path.join(dir, '.archivekey');
  const cache = new Map(); // año → { mtime, data }
  const fileOf = year => path.join(dir, `historico-${year}.smz`);

  function key() {
    try {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('la clave del histórico no es válida');
      return Buffer.from(hex, 'hex');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      const fresh = crypto.randomBytes(32);
      fs.writeFileSync(keyFile, fresh.toString('hex'), { mode: 0o600, flag: 'wx' });
      return fresh;
    }
  }

  function years() {
    return fs.readdirSync(dir).map(f => FILE.exec(f)?.[1]).filter(Boolean).sort();
  }

  // null si no hay; lanza si no se puede abrir, para no escribir encima
  function load(year) {
    const file = fileOf(year);
    let mtime;
    try { mtime = fs.statSync(file).mtimeMs; } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    const known = cache.get(year);
    if (known?.mtime === mtime) return known.data;
    const raw = fs.readFileSync(file);
    if (!raw.subarray(0, 4).equals(MAGIC)) throw new Error(`${path.basename(file)} no es un histórico`);
    const open = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(4, 16));
    open.setAAD(MAGIC);
    open.setAuthTag(raw.subarray(16, 32));
    const data = { ...empty(), ...JSON.parse(zlib.gunzipSync(Buffer.concat([open.update(raw.subarray(32)), open.final()]))) };
    cache.set(year, { mtime, data });
    return data;
  }

  function save(year, data) {
    const iv = crypto.randomBytes(12);
    const seal = crypto.createCipheriv('aes-256-gcm', key(), iv);
    seal.setAAD(MAGIC);
    const body = Buffer.concat([seal.update(zlib.gzipSync(JSON.stringify(data), { level: 9 })), seal.final()]);
    write(fileOf(year), Buffer.concat([MAGIC, iv, seal.getAuthTag(), body]));
    cache.delete(year);
  }

  // Junta lo nuevo con lo que ya había de cada año. Repetirlo no duplica
  function add({ daily = {}, incidents = [], notices = [], names = {} }) {
    const byYear = new Map();
    const of = year => byYear.get(year) || byYear.set(year, empty()).get(year);
    for (const [id, days] of Object.entries(daily)) {
      for (const [day, bucket] of Object.entries(days)) (of(day.slice(0, 4)).daily[id] ||= {})[day] = bucket;
    }
    const yearOf = ts => String(new Date(ts).getUTCFullYear());
    for (const i of incidents) of(yearOf(i.start)).incidents.push(i);
    for (const a of notices) of(yearOf(a.start)).notices.push(a);
    for (const [year, fresh] of byYear) {
      const data = load(year) || empty();
      const merged = { daily: { ...data.daily }, names: { ...data.names, ...names } };
      for (const [id, days] of Object.entries(fresh.daily)) merged.daily[id] = { ...merged.daily[id], ...days };
      const unique = (list, keyOf) => [...new Map(list.map(x => [keyOf(x), x])).values()].sort((a, b) => a.start - b.start);
      merged.incidents = unique([...data.incidents, ...fresh.incidents], i => `${i.id} ${i.start}`);
      merged.notices = unique([...data.notices, ...fresh.notices], a => a.id);
      save(year, merged);
    }
  }

  return { years, load, add };
};
