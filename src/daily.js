// ─── Resumen por día ──────────────────────────────────────────────
// { sitio: { 'AAAA-MM-DD': [correctas, total, suma de ms, respuestas con tiempo, paradas] } }.
// Los fallos durante un mantenimiento son paradas: se apuntan aparte y no restan.
// El historial completo solo guarda unos días; esto permite enseñar 90 y sacar
// informes de meses pasados sin que pese.

const DAYS = 90;  // los que enseña la página
const KEEP = 400; // los que siguen a mano; lo anterior pasa al histórico (archive.js)
const DAY = 86400000;

// Fecha de hace `back` días respecto a la fecha dada
const shift = (key, back) => new Date(Date.parse(`${key}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);

function bucket(store, id, day) {
  const site = store[id] || (store[id] = {});
  return site[day] || (site[day] = [0, 0]);
}

// Las paradas van en la quinta casilla: las anteriores no pueden quedar vacías
function stop(b, count) {
  b[2] ||= 0;
  b[3] ||= 0;
  b[4] = count;
}

// ms: tiempo de respuesta, si lo hay; solo cuenta el de las correctas
function record(store, id, day, up, ms, planned) {
  if (up !== true && up !== false) return; // aún sin resultado
  const b = bucket(store, id, day);
  if (!up && planned) return stop(b, (b[4] || 0) + 1);
  if (up) b[0]++;
  b[1]++;
  if (up && Number.isFinite(ms)) { b[2] = (b[2] || 0) + Math.round(ms); b[3] = (b[3] || 0) + 1; }
}

// Una tarea caída no deja registros nuevos cada día: así el día no queda en blanco
function markDown(store, id, day, planned) {
  const b = bucket(store, id, day);
  if (planned) stop(b, b[4] || 1);
  else if (b[0] === b[1]) b[1]++;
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

// Lo anterior a `day`, sin quitarlo; y quitarlo, cuando ya esté a salvo
function older(store, day) {
  const out = {};
  for (const [id, site] of Object.entries(store)) {
    for (const [key, bucketed] of Object.entries(site)) if (key < day) (out[id] ||= {})[key] = bucketed;
  }
  return out;
}
function drop(store, day) {
  for (const site of Object.values(store)) Object.keys(site).filter(k => k < day).forEach(k => delete site[k]);
}

module.exports = { DAYS, KEEP, shift, older, drop, record, markDown, lastDays };
