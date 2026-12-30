// ─── Resumen semanal ──────────────────────────────────────────────
// Texto breve con cómo ha ido la semana, a partir del resumen diario.

const DAY = 86400000;
const MAX_LINES = 8;

const shift = (key, back) => new Date(Date.parse(`${key}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);
const pct = v => `${(Math.floor(v * 100) / 100).toLocaleString('es', { maximumFractionDigits: 2 })} %`;
const shortDate = key => new Date(`${key}T00:00:00Z`).toLocaleDateString('es', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Disponibilidad y días con fallos de los 7 días que acaban en `today`
function week(days = {}, today) {
  let ok = 0, total = 0, bad = 0;
  for (let i = 0; i < 7; i++) {
    const b = days[shift(today, i)];
    if (!b) continue;
    ok += b[0]; total += b[1];
    if (b[0] < b[1]) bad++;
  }
  return total ? { pct: ok / total * 100, bad } : null;
}

function build({ sites, daily, status, today, warnDays = 30 }) {
  const active = sites.filter(s => !s.paused);
  const rows = active.map(s => ({ name: s.name, id: s.id, week: week(daily[s.id], today) })).filter(r => r.week);
  const lines = [`Semana del ${shortDate(shift(today, 6))} al ${shortDate(today)}`];
  if (rows.length) {
    const mean = rows.reduce((a, r) => a + r.week.pct, 0) / rows.length;
    lines.push(`${plural(active.length, 'servicio', 'servicios')} · disponibilidad media ${pct(mean)}`);
  } else lines.push('Todavía no hay datos de la semana.');

  const failed = rows.filter(r => r.week.bad).sort((a, b) => a.week.pct - b.week.pct);
  if (failed.length) {
    lines.push('', 'Con incidencias:');
    failed.slice(0, MAX_LINES).forEach(r => lines.push(`• ${r.name}: ${pct(r.week.pct)} (${plural(r.week.bad, 'día', 'días')} con fallos)`));
    if (failed.length > MAX_LINES) lines.push(`• …y ${failed.length - MAX_LINES} más`);
  } else if (rows.length) lines.push('', 'Ninguna incidencia.');

  const down = active.filter(s => status[s.id]?.up === false);
  if (down.length) lines.push('', `Ahora mismo caído: ${down.map(s => s.name).join(', ')}`);

  const expiring = active.flatMap(s => {
    const out = [];
    const ssl = status[s.id]?.ssl?.daysLeft, domain = status[s.id]?.domain?.daysLeft;
    if (typeof ssl === 'number' && ssl <= warnDays) out.push(`• Certificado de ${s.name}: ${plural(ssl, 'día', 'días')}`);
    if (typeof domain === 'number' && domain <= warnDays) out.push(`• Dominio de ${s.name}: ${plural(domain, 'día', 'días')}`);
    return out;
  });
  if (expiring.length) lines.push('', 'Caducan pronto:', ...expiring.slice(0, MAX_LINES));
  return lines.join('\n').slice(0, 1800); // Discord admite 2000
}

module.exports = { build, week };
