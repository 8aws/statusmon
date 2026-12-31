// ─── Avisos escritos a mano y mantenimientos anunciados ───────────
// Lo que publica quien administra, aparte de las incidencias automáticas. Un
// mantenimiento tiene principio y fin, y mientras dura sus servicios no avisan.

const crypto = require('crypto');

const KINDS = ['info', 'incident', 'maintenance'];
const DAY = 86400000;
const KEEP = 400 * DAY;  // lo que sigue a mano; después, al histórico
const SHOWN = 30 * DAY;  // lo que se enseña fuera
const MAX = 200;
const MAX_UPDATES = 30;
// Los que abre un despliegue y no se publican: solo interesan unos días
const AUTO_KEEP = 7 * DAY;
const AUTO_MAX = 100;

const text = (value, limit) => String(value ?? '').replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const instant = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : null);

// Los datos del panel, comprobados. ids: los servicios que existen
function clean(input, ids, previous = null, now = Date.now()) {
  const data = input || {};
  const kind = KINDS.includes(data.kind) ? data.kind : 'info';
  const title = text(data.title, 120).replace(/\n/g, ' ');
  if (!title) return { error: 'El aviso necesita un título' };
  const known = new Set([...ids, ...(previous?.services || [])]);
  const services = [...new Set(Array.isArray(data.services) ? data.services : [])].filter(id => known.has(id));
  const start = instant(data.start) || previous?.start || now;
  const end = instant(data.end);
  if (kind === 'maintenance' && !end) return { error: 'Un mantenimiento necesita hora de fin' };
  if (end && end <= start) return { error: 'El fin tiene que ser posterior al inicio' };
  if (end && end - start > 31 * DAY && kind === 'maintenance') return { error: 'Un mantenimiento no puede durar más de 31 días' };
  return { item: {
    id: previous?.id || crypto.randomBytes(6).toString('hex'),
    kind, title, text: text(data.text, 2000), services, start, end,
    clients: !services.length && data.clients === true, // solo cuenta en los generales
    createdAt: previous?.createdAt || now,
    updates: previous?.updates || [],
  } };
}

const state = (item, now = Date.now()) =>
  item.end && item.end <= now ? 'ended' : item.start > now ? 'scheduled' : 'active';

// Novedad sobre un aviso; con «resolve» además lo da por terminado
function addUpdate(item, value, resolve, now = Date.now()) {
  const message = text(value, 1000);
  if (!message && !resolve) return false;
  if (message) item.updates = [...item.updates, { ts: now, text: message }].slice(-MAX_UPDATES);
  if (resolve && state(item, now) !== 'ended') {
    if (item.start > now) item.start = now - 1; // se anula antes de empezar
    item.end = now;
  }
  return true;
}

// ¿Está este servicio en un mantenimiento anunciado?
const covers = (list, siteId, now = Date.now()) =>
  list.some(a => a.kind === 'maintenance' && state(a, now) === 'active' && a.services.includes(siteId));

// Los que toca pasar al histórico: terminados hace mucho y los que sobren
function expired(all, now = Date.now()) {
  const list = all.filter(a => !a.hidden);
  const old = list.filter(a => a.end && a.end < now - KEEP);
  const excess = list.length - old.length - MAX;
  return excess > 0 ? old.concat(list.filter(a => a.end && a.end < now && a.end >= now - KEEP).slice(0, excess)) : old;
}

// La lista sin los automáticos que ya no interesan
function tidy(list, now = Date.now()) {
  const ended = list.filter(a => a.hidden && a.end <= now).sort((a, b) => b.end - a.end);
  const gone = new Set(ended.filter((a, i) => i >= AUTO_MAX || a.end < now - AUTO_KEEP));
  return list.filter(a => !gone.has(a));
}

// Lo que se publica. names: servicios visibles (id → nombre). Un aviso sobre
// servicios que no se ven no sale; los nombres ocultos no salen nunca. only: ids
// de la etiqueta que se está mirando. from/to: el periodo de un informe
function visible(list, names, { only = null, now = Date.now(), from = now - SHOWN, to = Infinity } = {}) {
  return list
    .filter(a => !a.hidden && (!a.end || a.end >= from) && a.start < to)
    .filter(a => !a.services.length || a.services.some(id => names.has(id) && (!only || only.has(id))))
    .sort((a, b) => b.start - a.start)
    .map(a => ({
      id: a.id, kind: a.kind, title: a.title, text: a.text, start: a.start, end: a.end,
      createdAt: a.createdAt, state: state(a, now), updates: a.updates,
      services: a.services.filter(id => names.has(id)).map(id => names.get(id)),
    }));
}

module.exports = { KINDS, clean, state, addUpdate, covers, expired, tidy, visible };
