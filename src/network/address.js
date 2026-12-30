/**
 * network/address.js
 * Qué direcciones son públicas y cómo se normaliza la URL de un nodo
 */

const dns = require('dns');
const net = require('net');

const PRIVATE_V4 = /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

function isPrivateIp(ip) {
  const addr = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(addr)) return PRIVATE_V4.test(addr);
  // ::, ::1, IPv4 incrustada, fc00::/7 y fe80::/10
  return addr.startsWith('::') || /^(f[cd]|fe[89ab])/.test(addr);
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (net.isIP(h)) return isPrivateIp(h);
  return !h.includes('.') || /\.(localhost|local|lan|home|internal|intranet)$/.test(h);
}

// Devuelve la URL base sin barra final, o '' si no sirve como dirección de un nodo
function cleanUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 200) return '';
  try {
    const u = new URL(value.trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
    if (!/^[a-z0-9.\-[\]:]+$/i.test(u.host)) return '';
    const p = u.pathname.replace(/\/+$/, '');
    if (!/^[\w./~-]*$/.test(p)) return '';
    return `${u.protocol}//${u.host}${p}`;
  } catch { return ''; }
}

const isPrivateUrl = url => { try { return isPrivateHost(new URL(url).hostname); } catch { return true; } };

// Para http.request({ lookup }): no conecta si el nombre apunta a una IP privada
function publicLookup(host, opts, cb) {
  dns.lookup(host, opts, (err, address, family) => {
    if (err) return cb(err);
    const list = Array.isArray(address) ? address.map(a => a.address) : [address];
    if (list.some(isPrivateIp)) return cb(Object.assign(new Error('Private address'), { code: 'EPRIVATE' }));
    cb(null, address, family);
  });
}

// IP de quien conecta. X-Forwarded-For lo puede escribir cualquiera: solo se mira
// si la conexión llega de un proxy (dirección privada), y solo su última entrada,
// que es la que añade ese proxy.
const socketIp = req => String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/i, '');
function clientIp(req) {
  const peer = socketIp(req);
  if (!isPrivateIp(peer)) return peer;
  const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return net.isIP(last) ? last : peer;
}

module.exports = { clientIp, socketIp, isPrivateHost, isPrivateUrl, cleanUrl, publicLookup };
