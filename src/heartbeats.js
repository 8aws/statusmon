// ─── Heartbeats (tareas programadas) ──────────────────────────────
// Un heartbeat es un monitor pasivo: la tarea vigilada (backup, cron…) avisa
// con un ping cuando termina. Aquí vive su estado, que se guarda en disco en
// cada cambio para que un reinicio no lo olvide.
//
// Registro por monitor:
//   lastOk      último ping correcto (ms)
//   lastPing    última señal recibida, correcta o de fallo (ms)
//   message     texto opcional enviado con la última señal
//   fail        { ts, message } si la tarea informó de un fallo y aún no se ha recuperado
//   downSince   desde cuándo se considera caída por falta de señal
//   graceUntil  hasta cuándo está «pendiente» (alta, reinicio o reanudación)
//   notified    ya se avisó de esta caída (evita repetir el aviso tras reiniciar)
const crypto = require('crypto');

const MIN_INTERVAL = 60;               // 1 minuto
const MAX_INTERVAL = 366 * 86400;      // 1 año
const DEFAULT_INTERVAL = 86400;        // 1 día
const DEFAULT_GRACE_RATIO = 0.5;       // margen por defecto: 50 % del intervalo
const MAX_MESSAGE = 300;

let records = {};
let persist = () => {};
let bootTs = Date.now();

function init({ data, save, now = Date.now() }) {
  records = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  persist = () => save(records);
  bootTs = now;
}

function isHeartbeat(site) {
  return !!site && (site.type === 'heartbeat' || /^heartbeat:/i.test(site.url || ''));
}

const newToken = () => crypto.randomBytes(16).toString('hex');

function rec(id) {
  if (!Object.prototype.hasOwnProperty.call(records, id)) records[id] = {};
  return records[id];
}
const get = id => (Object.prototype.hasOwnProperty.call(records, id) ? records[id] : {});

const intervalSec = site => site.checkInterval || DEFAULT_INTERVAL;
const graceSec = site => (Number.isFinite(site.graceSeconds) && site.graceSeconds >= 0
  ? site.graceSeconds
  : Math.round(intervalSec(site) * DEFAULT_GRACE_RATIO));
const windowMs = site => (intervalSec(site) + graceSec(site)) * 1000;

function fmtSpan(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = ms / 3600000;
  if (h < 48) return `${+h.toFixed(1)} h`;
  return `${+(ms / 86400000).toFixed(1)} d`;
}

// El texto lo envía un script externo y acaba en el panel y en las alertas:
// una sola línea, longitud limitada y sin caracteres que puedan formar HTML.
function cleanMessage(raw) {
  const s = Array.isArray(raw) ? raw[0] : raw;
  if (typeof s !== 'string') return null;
  const out = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(/</g, '‹').replace(/>/g, '›').trim();
  return Array.from(out).slice(0, MAX_MESSAGE).join('') || null;
}

// Devuelve el estado actual: up = true | false | null (pendiente).
function evaluate(site, now = Date.now()) {
  const r = get(site.id);
  const win = windowMs(site);
  const base = {
    responseTime: null, ttfb: null, statusCode: null, bodySize: null, stack: null, ssl: null,
    checkType: 'heartbeat', lastPing: r.lastPing || null, message: r.message || null,
    size: r.size ?? null, duration: r.duration ?? null,
    pending: false, error: null,
  };

  if (r.fail) {
    return { ...base, up: false, error: r.fail.message ? `La tarea informó de un fallo: ${r.fail.message}` : 'La tarea informó de un fallo' };
  }
  if (r.lastOk && now - r.lastOk <= win) return { ...base, up: true };

  const error = r.lastOk
    ? `Sin señal desde hace ${fmtSpan(now - r.lastOk)} (se esperaba cada ${fmtSpan(intervalSec(site) * 1000)})`
    : `No ha llegado ningún ping (se esperaba cada ${fmtSpan(intervalSec(site) * 1000)})`;
  if (r.downSince) return { ...base, up: false, error };

  // Si el plazo venció con StatusVerse apagado, el ping pudo perderse: se concede
  // un plazo nuevo desde el arranque. Una sola vez (graceUntil se guarda), para
  // que los reinicios frecuentes no escondan una tarea que ya no se ejecuta.
  if (!r.graceUntil) {
    const deadline = (r.lastOk || site.createdAt || 0) + win;
    if (deadline < bootTs) { rec(site.id).graceUntil = bootTs + win; persist(); }
    else if (now <= deadline) return { ...base, up: null, pending: true };
  }
  if (now <= (get(site.id).graceUntil || 0)) return { ...base, up: null, pending: true };

  rec(site.id).downSince = now;
  persist();
  return { ...base, up: false, error };
}

function ping(id, { ok, message, size = null, duration = null }, now = Date.now()) {
  const r = rec(id);
  r.lastPing = now;
  r.message = message || null;
  r.size = size;
  r.duration = duration;
  if (ok) {
    r.lastOk = now;
    delete r.fail; delete r.downSince; delete r.graceUntil;
  } else {
    r.fail = { ts: now, message: message || null };
  }
  persist();
}

// Plazo nuevo al reanudar un monitor pausado o al cambiar su intervalo.
function rearm(site, now = Date.now()) {
  const r = rec(site.id);
  delete r.downSince;
  r.graceUntil = now + windowMs(site);
  persist();
}

const wasNotified = id => !!get(id).notified;
function setNotified(id, value) {
  if (wasNotified(id) === !!value) return;
  if (value) rec(id).notified = true; else delete rec(id).notified;
  persist();
}

function remove(id) {
  if (!Object.prototype.hasOwnProperty.call(records, id)) return;
  delete records[id];
  persist();
}

// Ajusta los campos propios de un heartbeat antes de guardarlo.
function normalizeSite(site) {
  const interval = parseInt(site.checkInterval, 10);
  site.type = 'heartbeat';
  site.checkInterval = Number.isFinite(interval) && interval > 0
    ? Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, interval)) : DEFAULT_INTERVAL;
  const grace = parseInt(site.graceSeconds, 10);
  site.graceSeconds = Number.isFinite(grace) && grace >= 0 ? Math.min(MAX_INTERVAL, grace) : null;
  if (!site.pingToken) site.pingToken = newToken();
  if (!site.createdAt) site.createdAt = Date.now();
  return site;
}

function defaultUrl(name) {
  const slug = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `heartbeat://${slug || 'tarea'}`;
}

module.exports = {
  init, isHeartbeat, newToken, evaluate, ping, rearm, remove, cleanMessage,
  wasNotified, setNotified, fmtSpan, normalizeSite, defaultUrl, intervalSec, graceSec, windowMs,
};
