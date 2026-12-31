// ─── Petición HTTP a medida ───────────────────────────────────────
// site.request = { method, headers: 'Nombre: valor' por línea, body, codes: '200-299,401' }

const METHODS = ['GET', 'HEAD', 'POST'];
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const RESERVED = ['content-length', 'transfer-encoding', 'connection'];

function parseHeaders(text) {
  const headers = {};
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length > 20) throw new Error('Demasiadas cabeceras');
  for (const line of lines) {
    const at = line.indexOf(':');
    const name = line.slice(0, at).trim(), value = line.slice(at + 1).trim();
    if (at < 1 || !TOKEN.test(name) || !/^[\t\x20-\x7e\x80-\xff]*$/.test(value)) throw new Error(`Cabecera no válida: ${line.slice(0, 40)}`);
    if (RESERVED.includes(name.toLowerCase())) throw new Error(`La cabecera ${name} la pone StatusVerse`);
    headers[name] = value;
  }
  return headers;
}

function parseCodes(text) {
  const parts = String(text || '').split(',').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const ranges = parts.map(p => {
    const m = /^(\d{3})(?:\s*-\s*(\d{3}))?$/.exec(p);
    if (!m) throw new Error(`Código no válido: ${p.slice(0, 20)}`);
    return [Number(m[1]), Number(m[2] || m[1])];
  });
  return code => ranges.some(([from, to]) => code >= from && code <= to);
}

// Deja solo lo que cambia algo; null si es la petición de siempre. Lanza si no vale.
function normalize(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  const method = String(input.method || 'GET').toUpperCase();
  if (!METHODS.includes(method)) throw new Error('Método no admitido');
  if (method !== 'GET') out.method = method;
  const headers = String(input.headers || '').trim();
  if (headers.length > 4000) throw new Error('Cabeceras demasiado largas');
  if (headers) { parseHeaders(headers); out.headers = headers; }
  const body = String(input.body || '');
  if (body.length > 10000) throw new Error('El cuerpo es demasiado largo');
  if (body && method === 'POST') out.body = body;
  const codes = String(input.codes || '').trim();
  if (codes) { parseCodes(codes); out.codes = codes; }
  return Object.keys(out).length ? out : null;
}

// Las cabeceras propias (claves, cookies) solo van al mismo equipo, y nunca de
// https a http
function sameTarget(first, next) {
  if (next.hostname !== first.hostname) return false;
  if (next.protocol === first.protocol) return next.port === first.port;
  return first.protocol === 'http:' && next.protocol === 'https:';
}

module.exports = { normalize, parseHeaders, parseCodes, sameTarget };
