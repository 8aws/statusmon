// ─── Resumen semanal ──────────────────────────────────────────────
// Texto breve con cómo ha ido la semana, a partir del resumen diario.

const DAY = 86400000;
const MAX_LINES = 8;

const shift = (key, back) => new Date(Date.parse(`${key}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);
const fill = (s, ...args) => s.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? args[i] : m));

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

function build({ sites, daily, status, today, warnDays = 30, t = fill, locale = 'es' }) {
  const pct = v => `${(Math.floor(v * 100) / 100).toLocaleString(locale, { maximumFractionDigits: 2 })} %`;
  const shortDate = key => new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const plural = (n, one, many) => `${n} ${t(n === 1 ? one : many)}`;
  const active = sites.filter(s => !s.paused);
  const rows = active.map(s => ({ name: s.name, id: s.id, week: week(daily[s.id], today) })).filter(r => r.week);
  const lines = [t('Semana del {0} al {1}', shortDate(shift(today, 6)), shortDate(today))];
  if (rows.length) {
    const mean = rows.reduce((a, r) => a + r.week.pct, 0) / rows.length;
    lines.push(`${plural(active.length, 'servicio', 'servicios')} · ${t('disponibilidad media {0}', pct(mean))}`);
  } else lines.push(t('Todavía no hay datos de la semana.'));

  const failed = rows.filter(r => r.week.bad).sort((a, b) => a.week.pct - b.week.pct);
  if (failed.length) {
    lines.push('', t('Con incidencias:'));
    failed.slice(0, MAX_LINES).forEach(r => lines.push(`• ${r.name}: ${pct(r.week.pct)} (${t('{0} con fallos', plural(r.week.bad, 'día', 'días'))})`));
    if (failed.length > MAX_LINES) lines.push(`• ${t('…y {0} más', failed.length - MAX_LINES)}`);
  } else if (rows.length) lines.push('', t('Ninguna incidencia.'));

  const down = active.filter(s => status[s.id]?.up === false);
  if (down.length) lines.push('', t('Ahora mismo caído: {0}', down.map(s => s.name).join(', ')));

  const expiring = active.flatMap(s => {
    const out = [];
    const ssl = status[s.id]?.ssl?.daysLeft, domain = status[s.id]?.domain?.daysLeft;
    if (typeof ssl === 'number' && ssl <= warnDays) out.push(`• ${t('Certificado de {0}: {1}', s.name, plural(ssl, 'día', 'días'))}`);
    if (typeof domain === 'number' && domain <= warnDays) out.push(`• ${t('Dominio de {0}: {1}', s.name, plural(domain, 'día', 'días'))}`);
    return out;
  });
  if (expiring.length) lines.push('', t('Caducan pronto:'), ...expiring.slice(0, MAX_LINES));
  return lines.join('\n').slice(0, 1800); // Discord admite 2000
}

const span = ms => {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)} h`;
};

// El mensual, a partir del informe ya calculado (monthly.js)
function monthText(report, { t = fill, locale = 'es', link = null } = {}) {
  const pct = v => `${v.toLocaleString(locale, { maximumFractionDigits: 2 })} %`;
  const plural = (n, one, many) => `${n} ${t(n === 1 ? one : many)}`;
  const name = new Date(`${report.month}-15T00:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const lines = [t('Informe de {0}', name)];
  const { uptime, incidents, downMs } = report.overall;
  lines.push(`${plural(report.services.length, 'servicio', 'servicios')}${uptime === null ? '' : ` · ${t('disponibilidad media {0}', pct(uptime))}`}`);
  lines.push(incidents ? `${plural(incidents, 'incidencia', 'incidencias')} · ${t('tiempo caído: {0}', span(downMs))}` : t('Ninguna incidencia.'));
  const { stops, stopMs } = report.overall;
  if (stops) lines.push(`${plural(stops, 'parada por mantenimiento', 'paradas por mantenimiento')} · ${span(stopMs)}`);
  const failed = report.services.filter(s => s.uptime !== null && s.uptime < 100).sort((a, b) => a.uptime - b.uptime);
  if (failed.length) {
    lines.push('');
    failed.slice(0, MAX_LINES).forEach(s => lines.push(`• ${s.name}: ${pct(s.uptime)}`));
    if (failed.length > MAX_LINES) lines.push(`• ${t('…y {0} más', failed.length - MAX_LINES)}`);
  }
  const body = lines.join('\n').slice(0, 1600);
  return link ? `${body}\n\n${t('Informe completo: {0}', link)}` : body;
}

module.exports = { build, week, monthText };
