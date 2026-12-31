// ─── Historial de incidencias ─────────────────────────────────────
// Una incidencia empieza tras varios fallos seguidos (los mismos que hacen falta
// para avisar) y acaba con la primera comprobación que responde. Lo que no
// responde durante un mantenimiento es una parada (planned): se guarda aparte.

const KEEP = 400 * 86400000; // como el resumen diario; después, al histórico
const MAX = 3000;
const fails = new Map(); // id → { n, since }

const isOpen = id => i => i.id === id && i.end === null;

// Cierra la que esté abierta; true si había alguna
function close(list, id, now) {
  fails.delete(id);
  const open = list.find(isOpen(id));
  if (open) open.end = now;
  return !!open;
}

// up: resultado de la comprobación. quiet: en mantenimiento. Devuelve true si cambia algo
function track(list, { id, up, quiet, after = 2, now = Date.now() }) {
  if (up === null) return false;
  if (up) return close(list, id, now);
  const open = list.find(isOpen(id));
  if (quiet) {
    fails.delete(id);
    // Si ya estaba caído antes del mantenimiento, sigue siendo esa caída
    if (open) return false;
    list.push({ id, start: now, end: null, planned: true });
    return true;
  }
  if (open && !open.planned) return false;
  // Acabó el mantenimiento y sigue sin responder: desde ahora cuenta como caída
  if (open) open.end = now;
  const f = fails.get(id) || { n: 0, since: now };
  f.n++;
  fails.set(id, f);
  if (f.n < after) return !!open;
  fails.delete(id);
  list.push({ id, start: f.since, end: null });
  return true;
}

// ── Cronología ──
// Lo que fue pasando en cada caída: qué falló, a quién se avisó y qué se calló.
// Es para quien administra; a la página pública no sale nada de esto.
const MAX_EVENTS = 40;
const MAX_CHANGES = 5;

function log(item, kind, data = {}, ts = Date.now()) {
  if (!item.events) item.events = [];
  // Lleno: se sacrifica uno de en medio, nunca el principio ni lo último
  if (item.events.length >= MAX_EVENTS) item.events.splice(MAX_EVENTS / 2, 1);
  item.events.push({ ts, kind, ...data });
  return true;
}
const logOnce = (item, kind, data, ts) => !item.events?.some(e => e.kind === kind) && log(item, kind, data, ts);

// El primer fallo y, después, cada vez que cambia el motivo (unas pocas)
function cause(item, reason, changes = true) {
  const known = (item.events || []).filter(e => e.kind === 'fail' || e.kind === 'change');
  if (!known.length) {
    item.events = [{ ts: item.start, kind: 'fail', reason }, ...(item.events || [])];
    return true;
  }
  if (!changes || known.length > MAX_CHANGES || known[known.length - 1].reason === reason) return false;
  return log(item, 'change', { reason });
}

// Las que toca pasar al histórico: las cerradas hace mucho y las que sobren
function expired(list, now = Date.now()) {
  const old = list.filter(i => i.end !== null && i.end < now - KEEP);
  const excess = list.length - old.length - MAX;
  return excess > 0 ? old.concat(list.filter(i => i.end !== null && i.end >= now - KEEP).slice(0, excess)) : old;
}

// El aviso que escribe quien administra; vacío lo quita. Devuelve la incidencia
function setNote(list, id, start, text, now = Date.now()) {
  const item = list.find(i => i.id === id && i.start === start);
  if (!item) return null;
  const note = String(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 500);
  if (!note) { delete item.note; delete item.noteAt; }
  else if (note !== item.note) { item.note = note; item.noteAt = now; }
  return item;
}

function remove(list, id) {
  fails.delete(id);
  for (let i = list.length - 1; i >= 0; i--) if (list[i].id === id) list.splice(i, 1);
}

// Las de los servicios dados (id → nombre), de la más reciente a la más antigua.
// No lleva direcciones ni motivos técnicos ni las paradas: es lo que se publica
function visible(list, names, { days = 30, limit = 30, now = Date.now() } = {}) {
  return list
    .filter(i => !i.planned && names.has(i.id) && (i.end === null || i.end >= now - days * 86400000))
    .sort((a, b) => b.start - a.start)
    .slice(0, limit)
    .map(i => ({ key: `${i.id}-${i.start}`, name: names.get(i.id), start: i.start, end: i.end, ...(i.note ? { note: i.note, noteAt: i.noteAt || i.start } : {}) }));
}

const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

const fill = (s, ...args) => s.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? args[i] : m));

function rss(incidents, { title, link, span, t = fill, lang = 'es', extra = [] }) {
  const events = incidents.flatMap(i => [
    { id: `${i.key}-down`, ts: i.start, title: t('🔴 {0}: caído', i.name), text: t('{0} dejó de responder.', i.name) },
    ...(i.note ? [{ id: `${i.key}-note-${i.noteAt}`, ts: i.noteAt, title: t('📝 {0}: aviso', i.name), text: i.note }] : []),
    ...(i.end ? [{ id: `${i.key}-up`, ts: i.end, title: t('🟢 {0}: recuperado', i.name), text: t('{0} vuelve a responder tras {1}.', i.name, span(i.end - i.start)) }] : []),
  ]).concat(extra).sort((a, b) => b.ts - a.ts).slice(0, 50);
  const items = events.map(e => `    <item>
      <title>${xml(e.title)}</title>
      <description>${xml(e.text)}</description>
      <link>${xml(link)}</link>
      <guid isPermaLink="false">${xml(e.id)}</guid>
      <pubDate>${new Date(e.ts).toUTCString()}</pubDate>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${xml(title)}</title>
    <link>${xml(link)}</link>
    <description>${xml(t('Incidencias de los últimos 30 días'))}</description>
    <language>${xml(lang)}</language>
${items}
  </channel>
</rss>
`;
}

module.exports = { track, close, remove, expired, setNote, visible, rss, log, logOnce, cause };
