// ─── Traer los monitores de Uptime Kuma ───────────────────────────
// Lee la copia de seguridad en JSON (Ajustes → Copia de seguridad → Exportar)
// y la traduce. Lo que no tiene equivalente se cuenta, no se inventa.

const HTTP_TYPES = ['http', 'keyword', 'json-query'];

const on = v => v === true || v === 1 || v === '1';
const seconds = v => (Number(v) > 0 ? Math.min(86400, Math.max(5, Math.round(Number(v)))) : null);

function headerLines(monitor) {
  const lines = [];
  if (monitor.headers) {
    try {
      Object.entries(JSON.parse(monitor.headers)).forEach(([k, v]) => lines.push(`${k}: ${v}`));
    } catch { return null; }
  }
  if (monitor.authMethod === 'basic' && monitor.basic_auth_user) {
    lines.push(`Authorization: Basic ${Buffer.from(`${monitor.basic_auth_user}:${monitor.basic_auth_pass || ''}`).toString('base64')}`);
  }
  return lines.join('\n');
}

// Un monitor → { site, notes } o { skip: motivo }
function convert(monitor) {
  const name = String(monitor.name || '').trim().slice(0, 120);
  if (!name) return { skip: 'sin nombre' };
  const notes = [];
  // Nace oculto: en Kuma nada es público si no se pone en una página de estado
  const site = { name, public: false, paused: !on(monitor.active ?? true), tags: [], webhook: null };
  const interval = seconds(monitor.interval);
  if (interval) site.checkInterval = interval;
  if (Number(monitor.timeout) > 0) site.timeout = Math.min(120000, Math.round(Number(monitor.timeout) * 1000));

  if (HTTP_TYPES.includes(monitor.type)) {
    site.type = 'http';
    site.url = String(monitor.url || '');
    const request = {};
    const method = String(monitor.method || 'GET').toUpperCase();
    if (['GET', 'HEAD', 'POST'].includes(method)) request.method = method;
    else notes.push(`el método ${method} no está; queda como GET`);
    const headers = headerLines(monitor);
    if (headers === null) notes.push('las cabeceras no se han podido leer');
    else request.headers = headers;
    if (method === 'POST' && monitor.body) request.body = String(monitor.body);
    const codes = Array.isArray(monitor.accepted_statuscodes) ? monitor.accepted_statuscodes.join(',') : '';
    if (codes && codes !== '200-299') request.codes = codes;
    site.request = request;
    if (monitor.authMethod && !['basic', ''].includes(monitor.authMethod)) notes.push(`la autenticación «${monitor.authMethod}» no se copia`);
    if (monitor.type === 'keyword') {
      if (on(monitor.invertKeyword)) notes.push('buscar que un texto NO aparezca no está disponible');
      else if (monitor.keyword) site.contentCheck = { enabled: true, text: String(monitor.keyword) };
    }
    if (monitor.type === 'json-query') notes.push('la consulta JSON no se copia; solo se comprueba que responda');
  } else if (monitor.type === 'port') {
    if (!monitor.hostname || !Number(monitor.port)) return { skip: 'sin equipo o puerto' };
    const host = String(monitor.hostname);
    Object.assign(site, { type: 'tcp', url: `tcp://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${Number(monitor.port)}` });
  } else if (monitor.type === 'dns') {
    if (!monitor.hostname) return { skip: 'sin nombre que resolver' };
    Object.assign(site, { type: 'dns', url: `dns://${monitor.hostname}` });
    if (monitor.dns_resolve_type && monitor.dns_resolve_type !== 'A') notes.push('solo se comprueban registros A');
  } else if (monitor.type === 'push') {
    Object.assign(site, { type: 'heartbeat', url: '', checkInterval: interval || 86400, graceSeconds: null });
    delete site.timeout;
    notes.push('la URL de ping es nueva: hay que cambiarla en el script');
  } else {
    return { skip: `el tipo «${String(monitor.type).slice(0, 30)}» no existe en StatusVerse` };
  }
  return { site, notes };
}

function parse(backup) {
  const list = Array.isArray(backup?.monitorList) ? backup.monitorList : Object.values(backup?.monitorList || {});
  if (!list.length) throw new Error('No parece una copia de Uptime Kuma (falta monitorList)');
  if (list.length > 500) throw new Error('Demasiados monitores (máximo 500)');
  const groups = new Map(list.filter(m => m?.type === 'group').map(m => [m.id, String(m.name || '')]));
  return list.filter(m => m && m.type !== 'group').map(monitor => {
    const result = convert(monitor);
    if (result.site) {
      const tags = (monitor.tags || []).map(t => [t?.name, t?.value].filter(Boolean).join(': '));
      if (groups.has(monitor.parent)) tags.unshift(groups.get(monitor.parent));
      result.site.tags = [...new Set(tags.filter(Boolean).map(t => String(t).slice(0, 40)))].slice(0, 10);
    }
    return { name: String(monitor.name || 'sin nombre').slice(0, 120), ...result };
  });
}

module.exports = { parse };
