// ─── Resumen por día ──────────────────────────────────────────────
// { sitio: { 'AAAA-MM-DD': [correctas, total] } }. El historial completo solo
// guarda unos días; esto permite enseñar 90 sin que pese.

const DAYS = 90;
const DAY = 86400000;

// Fecha de hace `back` días respecto a la fecha dada
const shift = (key, back) => new Date(Date.parse(`${key}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);

function bucket(store, id, day) {
  const site = store[id] || (store[id] = {});
  if (!site[day]) {
    const oldest = shift(day, DAYS - 1);
    Object.keys(site).filter(k => k < oldest).forEach(k => delete site[k]);
    site[day] = [0, 0];
  }
  return site[day];
}

function record(store, id, day, up) {
  if (up !== true && up !== false) return; // aún sin resultado
  const b = bucket(store, id, day);
  if (up) b[0]++;
  b[1]++;
}

// Una tarea caída no deja registros nuevos cada día: así el día no queda en blanco
function markDown(store, id, day) {
  const b = bucket(store, id, day);
  if (b[0] === b[1]) b[1]++;
}

// Porcentaje de cada uno de los últimos 90 días (null = sin datos), del más antiguo a hoy
function lastDays(store, id, today) {
  const site = store[id] || {};
  return Array.from({ length: DAYS }, (_, i) => {
    const b = site[shift(today, DAYS - 1 - i)];
    if (!b || !b[1]) return null;
    // Hacia abajo: con un solo fallo nunca se enseña 100
    return Math.floor(b[0] / b[1] * 10000) / 100;
  });
}

module.exports = { DAYS, record, markDown, lastDays };
