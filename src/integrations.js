// ─── Para otras herramientas ──────────────────────────────────────
// Métricas para Prometheus y un resumen en JSON (Home Assistant y similares).

// rows: [{ id, name, kind, state, responseTime, uptime24h, sslDays, domainDays, lastCheck }]
function summary(rows, version) {
  const count = state => rows.filter(r => r.state === state).length;
  return { version, total: rows.length, up: count('up'), down: count('down'), paused: count('paused'), maintenance: count('maintenance'), services: rows };
}

const label = s => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

const METRICS = [
  ['statusmon_up', 'Si responde (1) o no (0)', r => (r.state === 'up' || r.state === 'down' ? (r.state === 'up' ? 1 : 0) : null)],
  ['statusmon_paused', 'Pausado', r => (r.state === 'paused' ? 1 : 0)],
  ['statusmon_maintenance', 'En mantenimiento', r => (r.state === 'maintenance' ? 1 : 0)],
  ['statusmon_response_time_seconds', 'Lo que tardó la última comprobación', r => (typeof r.responseTime === 'number' ? r.responseTime / 1000 : null)],
  ['statusmon_uptime_24h_ratio', 'Disponibilidad de las últimas 24 horas (0 a 1)', r => (typeof r.uptime24h === 'number' ? r.uptime24h / 100 : null)],
  ['statusmon_ssl_days_left', 'Días hasta que caduca el certificado', r => r.sslDays],
  ['statusmon_domain_days_left', 'Días hasta que caduca el dominio', r => r.domainDays],
  ['statusmon_last_check_timestamp_seconds', 'Momento de la última comprobación', r => (r.lastCheck ? Math.floor(r.lastCheck / 1000) : null)],
];

function prometheus(rows, version) {
  const out = [
    '# HELP statusmon_info Versión de StatusVerse', '# TYPE statusmon_info gauge',
    `statusmon_info{version="${label(version)}"} 1`,
  ];
  for (const [name, help, value] of METRICS) {
    const lines = rows.flatMap(r => {
      const v = value(r);
      return typeof v === 'number' && Number.isFinite(v) ? [`${name}{id="${label(r.id)}",name="${label(r.name)}",kind="${label(r.kind)}"} ${v}`] : [];
    });
    if (lines.length) out.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, ...lines);
  }
  return `${out.join('\n')}\n`;
}

module.exports = { summary, prometheus };
