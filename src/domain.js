// ─── Caducidad del dominio ────────────────────────────────────────
// Se pregunta por RDAP (rdap.org redirige al registro de cada terminación).
// No todas lo ofrecen: .es, por ejemplo, no publica la fecha.
const http = require('http');
const https = require('https');
const net = require('net');

const SECOND_LEVEL = ['co', 'com', 'org', 'net', 'gob', 'gov', 'edu', 'ac'];
const LOCAL = ['local', 'lan', 'home', 'internal', 'localhost', 'arpa', 'test'];

// El dominio que se registra: ejemplo.com, ejemplo.co.uk… o null si no aplica
function registrable(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase().replace(/\.$/, ''); } catch { return null; }
  if (!host || host.startsWith('[') || net.isIP(host)) return null;
  const labels = host.split('.');
  if (labels.length < 2 || LOCAL.includes(labels.at(-1))) return null;
  const three = labels.length > 2 && labels.at(-1).length === 2 && SECOND_LEVEL.includes(labels.at(-2));
  return labels.slice(three ? -3 : -2).join('.');
}

function getJson(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { timeout: 10000, headers: { Accept: 'application/rdap+json', 'User-Agent': 'StatusMon' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects) {
        res.resume();
        const next = new URL(res.headers.location, url).href;
        // De https no se baja a http
        if (url.startsWith('https:') && !next.startsWith('https:')) return reject(new Error('redirección insegura'));
        return resolve(getJson(next, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(res.statusCode === 404 ? 'sin datos para este dominio' : `HTTP ${res.statusCode}`)); }
      const chunks = [];
      let size = 0;
      res.on('data', c => { size += c.length; if (size > 500000) req.destroy(new Error('respuesta demasiado grande')); else chunks.push(c); });
      res.on('error', reject);
      res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', reject);
  });
}

async function lookup(domain, base = process.env.RDAP_BASE || 'https://rdap.org/') {
  try {
    const data = await getJson(`${base}domain/${encodeURIComponent(domain)}`);
    const event = (data.events || []).find(e => e.eventAction === 'expiration');
    const expiry = Date.parse(event?.eventDate);
    return Number.isFinite(expiry) ? { expiry } : { error: 'el registro no publica la fecha' };
  } catch (e) { return { error: e.message }; }
}

module.exports = { registrable, lookup };
