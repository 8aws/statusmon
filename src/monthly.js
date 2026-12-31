// ─── Informe mensual ──────────────────────────────────────────────
// Cómo ha ido un mes, a partir del resumen diario, las incidencias y los avisos.
// No lleva direcciones ni motivos técnicos: se puede enseñar a un cliente.

const maintenance = require('./maintenance');

const valid = month => /^20\d\d-(0[1-9]|1[0-2])$/.test(month || '');

// 'AAAA-MM' de tantos meses antes (o después, en negativo)
function shift(month, back) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 7);
}

// Los días del mes, como claves 'AAAA-MM-DD'
function dayKeys(month) {
  const [y, m] = month.split('-').map(Number);
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

// Instantes en que empieza y acaba el mes en la zona dada
function bounds(month, zone) {
  const [y, m] = month.split('-').map(Number);
  return { from: maintenance.toEpoch(Date.UTC(y, m - 1, 1), zone), to: maintenance.toEpoch(Date.UTC(y, m, 1), zone) };
}

// Hacia abajo: con un solo fallo nunca se enseña 100
const floor = pct => Math.floor(pct * 100) / 100;

// Meses con datos de alguno de estos servicios, el más reciente primero
function months(daily, ids, current) {
  const found = new Set([current]);
  for (const id of ids) for (const day of Object.keys(daily[id] || {})) found.add(day.slice(0, 7));
  return [...found].sort().reverse().slice(0, 13);
}

// sites: [{ id, name, kind }]
function build({ month, zone, sites, daily, incidents, now = Date.now() }) {
  const keys = dayKeys(month);
  const { from, to } = bounds(month, zone);
  const until = Math.min(to, now);
  const names = new Map(sites.map(s => [s.id, s.name]));

  const list = incidents
    .filter(i => names.has(i.id) && i.start < until && (i.end ?? now) > from)
    .sort((a, b) => a.start - b.start)
    .map(i => ({
      id: i.id, name: names.get(i.id), start: i.start, end: i.end,
      // Solo lo que cae dentro del mes
      ms: Math.max(0, Math.min(i.end ?? now, until) - Math.max(i.start, from)),
      ...(i.note ? { note: i.note } : {}),
    }));

  let first = null;
  const services = sites.map(site => {
    let ok = 0, total = 0, sum = 0, timed = 0, badDays = 0;
    const days = keys.map(key => {
      const b = daily[site.id]?.[key];
      if (!b || !b[1]) return null;
      if (!first || key < first) first = key;
      ok += b[0]; total += b[1]; sum += b[2] || 0; timed += b[3] || 0;
      if (b[0] < b[1]) badDays++;
      return floor(b[0] / b[1] * 100);
    });
    const mine = list.filter(i => i.id === site.id);
    return {
      name: site.name, kind: site.kind, days, badDays,
      uptime: total ? floor(ok / total * 100) : null,
      responseTime: timed ? Math.round(sum / timed) : null,
      incidents: mine.length, downMs: mine.reduce((a, i) => a + i.ms, 0),
    };
  });

  // Los que no existían o estaban parados ese mes no salen
  const shown = services.filter(s => s.incidents || s.days.some(d => d !== null));
  const measured = shown.filter(s => s.uptime !== null);
  return {
    month, from, to, partial: now < to,
    // Si los datos empiezan con el mes ya avanzado, hay que decirlo
    since: first && first > keys[0] ? first : null,
    overall: {
      uptime: measured.length ? floor(measured.reduce((a, s) => a + s.uptime, 0) / measured.length) : null,
      incidents: list.length,
      downMs: list.reduce((a, i) => a + i.ms, 0),
    },
    services: shown,
    incidents: list.map(({ id, ms, ...i }) => i),
  };
}

module.exports = { valid, shift, dayKeys, bounds, months, build };
