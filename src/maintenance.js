// ─── Ventanas de mantenimiento ────────────────────────────────────
// Las horas se entienden en una zona horaria (la configurada en el panel), no en
// la del contenedor, que suele ser UTC. Una ventana cuyo fin es anterior a su
// inicio cruza la medianoche; los días marcados son los de inicio.

const DAY = 86400000;
const formatters = new Map();

function formatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }));
  }
  return formatters.get(timeZone);
}

const serverZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function isZone(value) {
  if (typeof value !== 'string' || !value) return false;
  try { formatter(value); return true; } catch { return false; }
}

const zoneOr = value => (isZone(value) ? value : serverZone());

// Fecha y hora de pared de un instante en esa zona
function parts(ts, timeZone) {
  const p = {};
  formatter(timeZone).formatToParts(ts).forEach(({ type, value }) => { p[type] = Number(value); });
  return p;
}

const offset = (ts, timeZone) => {
  const p = parts(ts, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
};

// Instante de una fecha y hora de pared (dos pasadas: resuelve el cambio de hora)
function toEpoch(wall, timeZone) {
  return wall - offset(wall - offset(wall, timeZone), timeZone);
}

function minutes(text) {
  const m = /^(\d{1,2}):(\d{2})/.exec(text || '00:00');
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

// 'AAAA-MM-DD' del instante en esa zona
function dayKey(ts, timeZone) {
  const p = parts(ts, timeZone);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).toISOString().slice(0, 10);
}

// Día de la semana (0 = domingo) y hora de pared en esa zona
function wallClock(ts, timeZone) {
  const p = parts(ts, timeZone);
  return { weekday: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(), hour: p.hour };
}

// Intervalos [start, end) que no han terminado y empiezan antes de now + horizon
function occurrences(windows, timeZone, now = Date.now(), horizon = 2 * DAY) {
  if (!Array.isArray(windows) || !windows.length) return [];
  const today = parts(now, timeZone);
  const midnight = Date.UTC(today.year, today.month - 1, today.day);
  const out = [];
  for (let d = -1; d <= Math.ceil(horizon / DAY) + 1; d++) {
    const date = midnight + d * DAY;
    const weekday = new Date(date).getUTCDay();
    for (const w of windows) {
      if (!Array.isArray(w?.days) || !w.days.includes(weekday)) continue;
      const from = minutes(w.start), to = minutes(w.end);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
      const start = toEpoch(date + from * 60000, timeZone);
      const end = toEpoch(date + (to > from ? 0 : DAY) + to * 60000, timeZone);
      if (end > now && start < now + horizon) out.push({ start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

const isActive = (windows, timeZone, now = Date.now()) =>
  occurrences(windows, timeZone, now, 1).some(o => o.start <= now);

module.exports = { toEpoch, wallClock, dayKey, occurrences, isActive, isZone, zoneOr, serverZone };
