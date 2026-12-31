if (require('./boot').start()) return; // hay en /data una versión más nueva: arranca esa
const boot = global.__statusmonBoot;

const express = require('express');
const https = require('https');
const http = require('http');
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const { execSync, execFile } = require('child_process');
const crypto = require('crypto');
const zlib = require('zlib');

// ─── Pure-Node ZIP writer (no external `zip` binary needed) ───────
const _CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c;
  }
  return t;
})();
function _crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = _CRC32_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function buildZipBuffer(entries) {
  // entries: [{name: string, data: Buffer}]
  const local = [];
  const cd = [];
  let offset = 0;
  const now = new Date();
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  for (const { name, data } of entries) {
    const nb = Buffer.from(name, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 6 });
    const crc  = _crc32(data);
    // Local file header
    const lh = Buffer.alloc(30 + nb.length);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8); lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28); nb.copy(lh, 30);
    // Central directory entry
    const ce = Buffer.alloc(46 + nb.length);
    ce.writeUInt32LE(0x02014b50, 0); ce.writeUInt16LE(20, 4); ce.writeUInt16LE(20, 6);
    ce.writeUInt16LE(0, 8); ce.writeUInt16LE(8, 10); ce.writeUInt16LE(dosTime, 12);
    ce.writeUInt16LE(dosDate, 14); ce.writeUInt32LE(crc, 16); ce.writeUInt32LE(comp.length, 20);
    ce.writeUInt32LE(data.length, 24); ce.writeUInt16LE(nb.length, 28); ce.writeUInt16LE(0, 30);
    ce.writeUInt16LE(0, 32); ce.writeUInt16LE(0, 34); ce.writeUInt16LE(0, 36);
    ce.writeUInt32LE(0, 38); ce.writeUInt32LE(offset, 42); nb.copy(ce, 46);
    local.push(lh, comp);
    cd.push(ce);
    offset += lh.length + comp.length;
  }
  const cdBuf = Buffer.concat(cd);
  const eocd  = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...local, cdBuf, eocd]);
}
// ──────────────────────────────────────────────────────────────────
const nodemailer = require('nodemailer');

const APP_VERSION = '5.10.0';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const netCrypto = require('./network/crypto');
const netPeers = require('./network/peers');
const netSelf = require('./network/self');
const netHeartbeat = require('./network/heartbeat');
const hb = require('./heartbeats');
const maintenance = require('./maintenance');
const daily = require('./daily');
const hostAlerts = require('./hostalerts');
const weekly = require('./report');
const updates = require('./updates');
const signature = require('./signature');
const httpOpts = require('./httpopts');
const domains = require('./domain');
const incidentLog = require('./incidents');
const integrations = require('./integrations');
const kuma = require('./kuma');
const cosmos = require('./cosmos');
const security = require('./security');
const sessionStore = require('./sessions');
const netVerify = require('./network/verify');
const { clientIp, socketIp, isPrivateHost } = require('./network/address');
const registerNetworkRoutes = require('./network/routes');
let push = null;
try { push = require('./push'); } catch(e) { console.warn('Push module unavailable:', e.message); }
const app = express();
const headers = require('./headers');
app.disable('x-powered-by');
app.use(headers.protect);
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || '/data';
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SITES_FILE = path.join(DATA_DIR, 'sites.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const METRICS_FILE = path.join(DATA_DIR, 'metrics.json');
const HEARTBEATS_FILE = path.join(DATA_DIR, 'heartbeats.json');
const DAILY_FILE = path.join(DATA_DIR, 'daily.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json'); // lo que StatusVerse recuerda de sí mismo
const INCIDENTS_FILE = path.join(DATA_DIR, 'incidents.json');
const announcements = require('./announcements');
const monthly = require('./monthly');
const clientPages = require('./clients');
const confirmation = require('./confirm');
const NOTICES_FILE = path.join(DATA_DIR, 'announcements.json');
let notices = [];
try { notices = JSON.parse(fs.readFileSync(NOTICES_FILE, 'utf8')).filter(a => a && typeof a.id === 'string' && Array.isArray(a.services)); } catch {}
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');
// BACKUPS_DIR defaults INSIDE /data for backwards compat, but should point to a
// SEPARATE host volume so a loss/corruption of /data doesn't take backups with it.
// Override with BACKUPS_DIR env (e.g. a second bind-mount like /opt/statusmon/backups).
const BACKUPS_DIR   = process.env.BACKUPS_DIR || path.join(DATA_DIR, 'backups');
const FAVICONS_DIR  = path.join(DATA_DIR, 'favicons');
const RELEASES_DIR  = path.join(DATA_DIR, 'releases');
// ZIPs de versiones. Desde la v6 se llamarán statusverse-…: se aceptan los dos
// nombres para que esta versión sepa actualizarse a ella.
const isReleaseZip = f => /^status(mon|verse)-.+\.zip$/i.test(f);
const releaseName = v => `${parseInt(v, 10) >= 6 ? 'StatusVerse' : 'StatusMon'} v${v}`;
const releaseZipVersion = f => f.replace(/^status(mon|verse)-v?/i, '').replace(/\.zip$/i, '');
const byVersionDesc = (a, b) => b.localeCompare(a, undefined, { numeric: true });

// ─── Crash-safe writes ────────────────────────────────────────────
// fs.writeFileSync truncates-in-place with no fsync: on a power loss the
// journaling FS commonly leaves the target at 0 bytes. Write to a temp file,
// fsync it, then atomically rename over the target so a crash never leaves a
// half-written or empty file in place.
function atomicWriteFileSync(file, data) {
  const tmp = `${file}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);          // flush file contents to disk
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);    // atomic on the same filesystem
  // fsync the directory so the rename itself is durable
  try {
    const dfd = fs.openSync(path.dirname(file), 'r');
    try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
  } catch { /* some platforms disallow dir fsync; rename is still atomic */ }
}

// Try to recover a data file (by basename, e.g. 'sites.json') from the most
// recent backup that contains a valid, non-empty copy. Returns the parsed
// object or null. Used when the live file is found corrupt/empty after a crash.
function recoverFromBackup(basename) {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return null;
    for (const d of backupDirs()) {
      const f = path.join(BACKUPS_DIR, d, basename);
      try {
        const raw = fs.readFileSync(f, 'utf8');
        if (!raw.trim()) continue;
        return { data: JSON.parse(raw), from: d };
      } catch { continue; }
    }
  } catch { /* fall through */ }
  return null;
}

// Move a corrupt file aside (once) so it's preserved for inspection and never
// silently overwritten with defaults.
function preserveCorrupt(file) {
  try {
    if (fs.existsSync(file)) {
      const aside = `${file}.corrupt-${Date.now()}`;
      fs.copyFileSync(file, aside);
      console.error(`[data] preserved corrupt file → ${aside}`);
    }
  } catch { /* best effort */ }
}

// Las importaciones pueden pasar de los 100 KB de serie
app.use('/api/import', express.json({ limit: '2mb' }));
app.use('/api/clients', express.json({ limit: '600kb' })); // el logotipo va dentro
app.use('/api/share-image', express.json({ limit: '600kb' }));
app.use(express.json());

// Idiomas: el diccionario del navegador y la traducción de los errores de la API
const i18n = require('./i18n')(DATA_DIR);
app.get('/lang.js', (req, res) => {
  res.set('Cache-Control', 'no-store').vary('Cookie').vary('Accept-Language');
  res.type('application/javascript').send(`window.I18N_DATA=${JSON.stringify(i18n.clientData(req)).replace(/</g, '\\u003c')};`);
});
app.use((req, res, next) => {
  const send = res.json.bind(res);
  res.json = body => {
    if (body && typeof body === 'object' && !Array.isArray(body)
        && (typeof body.error === 'string' || typeof body.message === 'string')) {
      const lang = i18n.pick(req);
      if (lang !== 'es') {
        body = { ...body };
        for (const f of ['error', 'message']) if (typeof body[f] === 'string') body[f] = i18n.message(lang, body[f]);
      }
    }
    return send(body);
  };
  next();
});

app.use(express.static(path.join(__dirname, '../public'), { index: false }));

// Auth middleware for all /api/* except public endpoints
app.use('/api', (req, res, next) => {
  const PUBLIC = ['/api/auth/login', '/api/auth/status', '/api/auth/password', '/api/version', '/api/health', '/api/time', '/api/detect-url', '/api/status/public', '/api/peer/', '/statusmon/', '/badge/', '/api/releases', '/api/about', '/api/network/stats', '/api/network/map', '/api/status-theme', '/api/push/vapid-key', '/api/heartbeat/', '/api/mute-link/', '/api/integration/', '/api/visitor/', '/api/client/', '/api/v1/'];
  const isFavicon = /^\/sites\/[^/]+\/favicon$/.test(req.path);
  if (PUBLIC.some(p => req.path.startsWith(p.replace('/api',''))) || isFavicon) return next();
  return requireAuth(req, res, next);
});

// ─── Ensure data dir ──────────────────────────────────────────────
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(RELEASES_DIR, { recursive: true });

// ─── Migrate ZIPs from old public/releases/ → RELEASES_DIR (one-time) ──────
(function migrateOldReleases() {
  const oldDir = path.join(__dirname, '../public/releases');
  if (!fs.existsSync(oldDir)) return;
  try {
    fs.readdirSync(oldDir)
      .filter(isReleaseZip)
      .forEach(f => {
        const dest = path.join(RELEASES_DIR, f);
        if (!fs.existsSync(dest)) {
          fs.copyFileSync(path.join(oldDir, f), dest);
          console.log(`[releases] Migrado desde public/releases/: ${f}`);
        }
      });
  } catch(e) { console.warn('[releases] Migración old releases fallida:', e.message); }
})();



// ─── Continent detection via ipwho.is (free, no key needed) ─────
const CONTINENT_CODES = {
  'Europe':'EU','Asia':'AS','North America':'NA',
  'South America':'SA','Africa':'AF','Oceania':'OC',
};

async function detectContinentFromIP(ip) {
  if (!ip || ip === '127.0.0.1' || ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.')) return null;
  try {
    const https = require('https');
    const data = await new Promise((resolve, reject) => {
      const req = https.get(`https://ipwho.is/${ip}`, { timeout: 5000 }, res => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('parse')); } });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    });
    if (data.success && data.continent) {
      return CONTINENT_CODES[data.continent] || 'EU';
    }
  } catch {}
  return null;
}

// Auto-detect continent at startup and save to config if not set
async function autoDetectContinent() {
  const cfg = loadConfig();
  if (cfg.network?.continent) return; // already configured manually
  // Get our own public IP from proxy headers — not available at startup, try external
  try {
    const https = require('https');
    const ipData = await new Promise((resolve, reject) => {
      const req = https.get('https://ipwho.is/', { timeout: 5000 }, res => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(); } });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(); });
    });
    if (ipData.success && ipData.continent) {
      const continent = CONTINENT_CODES[ipData.continent] || 'EU';
      // Releer: la consulta tarda, y guardar la copia del arranque borraría los
      // ajustes que se hubieran guardado mientras tanto.
      const fresh = loadConfig();
      if (fresh.network?.continent) return;
      const updated = { ...fresh, network: { ...(fresh.network||{}), continent } };
      saveConfig(updated);
      console.log(`Continent auto-detected: ${ipData.continent} (${continent}) from ${ipData.ip}`);
    }
  } catch {
    console.log('Continent auto-detection failed — defaulting to EU');
  }
}

// ─── Network init (runs after DATA_DIR is ready) ──────────────────
// Lo que este nodo cuenta de sí mismo a la red: solo números
function networkSelfStats() {
  const sites = loadSites().sites || [];
  const checked = sites.filter(s => !s.paused && status[s.id] && !status[s.id].pending);
  return {
    sitesMonitored: sites.length,
    uptimePct: checked.length ? Math.round(checked.filter(s => status[s.id].up).length / checked.length * 100) : null,
  };
}

function initNetwork() {
  if (!loadConfig().network?.enabled) return;
  netSelf.init({ config: loadConfig, stats: networkSelfStats, version: APP_VERSION });
  netCrypto.loadOrCreateKeypair(DATA_DIR);
  netPeers.init(DATA_DIR, loadConfig);
  netHeartbeat.start();
  console.log(`Network node ID: ${netCrypto.getNodeId()}`);
}

// ─── Encryption (AES-256-GCM) ─────────────────────────────────────
const SECRET_FILE = path.join(DATA_DIR, '.secret');

let _encKey = null; // scrypt es lento a propósito y la clave no cambia: se deriva una vez
function getEncryptionKey() {
  if (!fs.existsSync(SECRET_FILE)) {
    // Nuevo formato: "secret:salt" — ambos aleatorios
    const secret = crypto.randomBytes(32).toString('hex');
    const salt   = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(SECRET_FILE, `${secret}:${salt}`, { mode: 0o600 });
  }
  const raw = fs.readFileSync(SECRET_FILE, 'utf8').trim();
  const [secret, salt] = raw.includes(':') ? raw.split(':') : [raw, 'statusmon-salt'];
  if (_encKey?.raw !== raw) _encKey = { raw, key: crypto.scryptSync(secret, salt, 32) };
  return _encKey.key;
}

function encrypt(text) {
  if (!text) return '';
  try {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString('base64');
  } catch { return ''; }
}

function decrypt(enc) {
  if (!enc) return '';
  try {
    const key = getEncryptionKey();
    const buf = Buffer.from(enc, 'base64');
    const iv = buf.slice(0, 16);
    const tag = buf.slice(16, 32);
    const encrypted = buf.slice(32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return decipher.update(encrypted) + decipher.final('utf8');
  } catch { return ''; }
}

const PASS_PLACEHOLDER = '••••••••';

// ─── Auth system ──────────────────────────────────────────────────
// La clave que firma las sesiones no va en los backups: con ella y el hash de la
// contraseña se podrían fabricar sesiones.
const SESSION_KEY_FILE = path.join(DATA_DIR, '.sessionkey');
const NOT_IN_BACKUPS = new Set(['.secret', '.sessionkey', '.jwtsecret', 'sessions.json']);
// La clave anterior sí iba en los backups: se retira y todas sus sesiones caducan
try { fs.rmSync(path.join(DATA_DIR, '.jwtsecret'), { force: true }); }
catch (e) { console.warn('[auth] no se pudo borrar la clave antigua:', e.message); }
function getSessionKey() {
  let key = '';
  try { key = fs.readFileSync(SESSION_KEY_FILE, 'utf8').trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (key.length < 32) {
    key = crypto.randomBytes(64).toString('hex');
    fs.writeFileSync(SESSION_KEY_FILE, key, { mode: 0o600 });
  }
  return key;
}

// Límite de intentos de acceso: por cliente y, detrás de un proxy, también por
// conexión, para que cambiar de IP aparente no dé intentos ilimitados.
const loginAttempts = new Map(); // clave → { count, until }
const MAX_ATTEMPTS = 5;
const MAX_ATTEMPTS_PROXY = 50;
const LOCK_DURATION = 15 * 60 * 1000; // 15 min

function loginBuckets(req) {
  const ip = clientIp(req), peer = socketIp(req);
  return [{ key: ip, max: MAX_ATTEMPTS }, ...(peer === ip ? [] : [{ key: `proxy ${peer}`, max: MAX_ATTEMPTS_PROXY }])];
}
// Segundos que faltan para poder intentarlo, o 0
function loginLockedFor(buckets) {
  const now = Date.now();
  loginAttempts.forEach((a, k) => { if (a.until < now) loginAttempts.delete(k); });
  return Math.max(0, ...buckets.map(b => {
    const a = loginAttempts.get(b.key);
    return a && a.count >= b.max ? Math.ceil((a.until - now) / 1000) : 0;
  }));
}
// Se cuenta antes de comprobar la contraseña: así no cuelan peticiones en paralelo
function countLogin(buckets) {
  buckets.forEach(b => {
    const count = (loginAttempts.get(b.key)?.count || 0) + 1;
    loginAttempts.set(b.key, { count, until: Date.now() + LOCK_DURATION });
  });
}
// Un intento que no era un fallo (faltaba el código): se descuenta solo ese
function uncountLogin(buckets) {
  buckets.forEach(b => { const a = loginAttempts.get(b.key); if (a) a.count--; });
}
function forgiveLogin([client, proxy]) {
  loginAttempts.delete(client.key);
  if (proxy) loginAttempts.get(proxy.key).count--;
}

// Auth middleware — skips if auth not configured
function requireAuth(req, res, next) {
  const cfg = loadConfig();
  if (configUnreadable) return res.status(503).json({ error: CONFIG_ERROR });
  if (!cfg.auth?.enabled || !cfg.auth?.passwordHash) return next();
  if (!validSession(req, cfg)) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// La sesión va ligada a la contraseña con la que se abrió: al cambiarla, las
// demás dejan de valer.
const passwordMark = cfg => crypto.createHash('sha256').update(cfg.auth?.passwordHash || '').digest('hex').slice(0, 16);
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
let _sessions = null;
const sessions = () => _sessions || (_sessions = sessionStore.create({
  load: () => JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8')),
  save: list => atomicWriteFileSync(SESSIONS_FILE, JSON.stringify(list)),
}));
function newSession(cfg, req) {
  const expiresIn = cfg.auth?.jwtExpiry || '24h';
  // jsonwebtoken entiende «24h», «7d»…: la caducidad se lee del propio token
  const probe = jwt.decode(jwt.sign({}, 'x', { expiresIn }));
  const sid = sessions().open({ ip: clientIp(req), agent: req.headers['user-agent'], ttl: (probe.exp - probe.iat) * 1000 });
  return jwt.sign({ admin: true, pw: passwordMark(cfg), sid }, getSessionKey(), { expiresIn });
}
// El identificador de la sesión de esta petición, o null si no vale
function sessionId(req, cfg) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies?.token;
  if (!token) return null;
  try {
    const data = jwt.verify(token, getSessionKey());
    return data.pw === passwordMark(cfg) && sessions().touch(data.sid, clientIp(req)) ? data.sid : null;
  } catch { return null; }
}
const validSession = (req, cfg) => !!sessionId(req, cfg);

// Simple cookie parser (no dep)
app.use((req, res, next) => {
  req.cookies = {};
  const c = req.headers.cookie;
  if (c) c.split(';').forEach(p => {
    const [k, v] = p.trim().split('=');
    try { req.cookies[k] = decodeURIComponent(v || ''); } catch { req.cookies[k] = v; }
  });
  next();
});

// ─── Config (dynamic, no restart needed) ─────────────────────────
const DEFAULT_CONFIG = {
  checkInterval: 60,       // seconds
  maxHistory: 10080,  // 7 días a 1 check/min
  defaultTimeout: 10000,   // ms — timeout por defecto de cada check
  maintenanceMode: false,  // silences all alerts globally
  alertAfterChecks: 2,     // notify after X consecutive failed checks
  alertReminderHours: 0,   // repetir el «caído» cada N horas (0 = nunca)
  publicUrl: '',           // dirección de este panel, para los enlaces de los avisos
  language: 'es',          // idioma de los avisos (correo, ntfy, Telegram…)
  updateCheck: true,       // mirar cada día si hay versión nueva y avisar una vez
  autoUpdate: false,       // instalar sola las versiones firmadas (no las mayores)
  autoUpdateHour: 4,       // a qué hora (en la zona de los avisos)
  cosmos: { url: '', token: '', watch: false, ignore: [] }, // token: cifrado en disco
  nasRefreshInterval: 30,  // seconds between NAS stats cache refresh
  historyFlushMode: 'shutdown', // 'shutdown' | '5min' | '30min' | 'everycheck'
  peersMemoryOnly: true,        // peers.json only written on shutdown
  auth: {
    enabled: false,
    passwordHash: '',
    jwtExpiry: '24h',
  },
  network: {
    enabled: false,          // opt-in
    nodeUrl: '',             // public URL of this node (e.g. https://status.tudominio.com)
    isBootstrap: false,      // serve as bootstrap server
    confirmDown: false,      // preguntar a otros nodos antes de avisar de una caída
    confirmMinutes: 15,      // si ellos sí llegan, avisar igualmente pasado esto
    extraBootstraps: [],     // additional bootstrap servers
    maintenanceMode: false,  // announce to peers that we're in maintenance
  },
  sslWarnDays: 30,      // alert when SSL cert expires in ≤ N days
  sslCriticalDays: 7,  // critical alert when ≤ N days
  // Avisos del propio servidor (0 = no avisar de esa medida)
  hostAlerts: { enabled: false, disk: 90, ram: 90, cpu: 95, minutes: 5 },
  report: { enabled: false, day: 1, hour: 9, monthly: true },   // resumen semanal (lunes a las 9) y, el día 1, el del mes anterior
  watchdog: { url: '', minutes: 5 },             // latido hacia un vigilante externo
  metricsInterval: 60,      // seconds between host metrics samples
  metricsMaxHistory: 1440,  // max entries in memory (1440 × 60s = 24h)
  dockerCleanupInterval: 0, // days between auto Docker cleanup (0 = disabled)
  lastDockerCleanup: null,
  autoBackupInterval: 7,   // days between automatic backups (0 = disabled) — semanal
  safetyFlushHours: 24,    // force-write history+metrics to disk every N hours (0 = disabled)
  smtp: {
    enabled: false,
    method: 'smtp',          // smtp | direct | gmail | outlook | yahoo | icloud
    host: '', port: 587, secure: false,
    user: '', pass: '',
    from: '', to: ''
  },
  webhook: {
    enabled: false,
    url: '',               // global webhook URL
    type: 'discord',       // discord | slack | telegram | ntfy | generic
    telegramChatId: '',
    ntfyPriority: 5        // prioridad de las caídas en ntfy (1-5)
  }
};

// Si config.json no se puede leer no vale seguir con los valores por defecto:
// dejarían el panel sin contraseña.
let _lastGoodConfig = null;    // texto del último config.json leído bien
let configUnreadable = false;  // no se puede leer y no hay copia: panel cerrado
let _configFailing = false;    // para avisar una sola vez por avería
const CONFIG_ERROR = 'No se puede leer config.json. El panel queda cerrado hasta que se arregle el archivo: mira el registro del contenedor.';

function parseConfig(txt) {
  const data = JSON.parse(txt);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new SyntaxError('no es un objeto JSON');
  return data;
}

// Contenido de config.json; si falla, la última copia buena o la de un backup
function readConfig() {
  try {
    const txt = fs.readFileSync(CONFIG_FILE, 'utf8');
    const data = parseConfig(txt);
    _lastGoodConfig = txt;
    _configFailing = false;
    return data;
  } catch (e) {
    const first = !_configFailing;
    _configFailing = true;
    if (first) console.error(`[data] config.json ilegible (${e.message})`);
    // Con código es un fallo del sistema (permisos, demasiados ficheros abiertos),
    // no un archivo dañado: no se toca nada
    const damaged = !e.code;
    if (damaged && first) preserveCorrupt(CONFIG_FILE);
    if (_lastGoodConfig) return parseConfig(_lastGoodConfig);
    const rec = damaged ? recoverFromBackup('config.json') : null;
    if (rec) {
      try {
        const txt = JSON.stringify(rec.data, null, 2);
        const data = parseConfig(txt);
        atomicWriteFileSync(CONFIG_FILE, txt);
        _lastGoodConfig = txt;
        console.error(`[data] config.json recuperado del backup ${rec.from}`);
        return data;
      } catch (err) { console.error('[data] no se pudo recuperar config.json:', err.message); }
    }
    if (first) console.error('[data] sin copia de config.json: panel cerrado. Arregla el archivo, o bórralo para empezar de cero.');
    return null;
  }
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    atomicWriteFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2));
    configUnreadable = false;
    return { ...DEFAULT_CONFIG };
  }
  const source = readConfig();
  configUnreadable = !source;
  if (!source) return { ...DEFAULT_CONFIG };
  const raw = { ...DEFAULT_CONFIG, ...source };
  delete raw.network?.emergencyWebhook; // retirado en la 6.0: nunca se usó y podía llevar una clave
  // Decrypt password in memory — never expose encrypted blob outside server
  if (raw.smtp && raw.smtp.pass && raw.smtp.pass !== '') {
    try { raw.smtp.pass = decrypt(raw.smtp.pass); } catch {}
  }
  if (raw.cosmos?.token) raw.cosmos = { ...raw.cosmos, token: decrypt(raw.cosmos.token) };
  return raw;
}
function saveConfig(c) {
  // Guardar ahora pisaría el archivo dañado con los valores por defecto
  if (configUnreadable) throw new Error(CONFIG_ERROR);
  const toSave = { ...c };
  if (toSave.smtp && toSave.smtp.pass) {
    toSave.smtp = { ...toSave.smtp, pass: encrypt(toSave.smtp.pass) };
  }
  if (toSave.cosmos?.token) toSave.cosmos = { ...toSave.cosmos, token: encrypt(toSave.cosmos.token) };
  atomicWriteFileSync(CONFIG_FILE, JSON.stringify(toSave, null, 2));
}

// ─── Sites ────────────────────────────────────────────────────────
let _lastGoodSites = null;       // last successfully parsed sites (in-memory safety net)
let _sitesRecoveryDone = false;
function loadSites() {
  if (!fs.existsSync(SITES_FILE)) {
    const defaults = { sites: [{ id: '1', name: 'Example', url: 'https://example.com', timeout: 10000, tags: [], paused: false }] };
    atomicWriteFileSync(SITES_FILE, JSON.stringify(defaults, null, 2));
    _lastGoodSites = defaults;
    return defaults;
  }
  try {
    const txt = fs.readFileSync(SITES_FILE, 'utf8');
    if (!txt.trim()) throw new Error('sites.json is empty');
    const parsed = JSON.parse(txt);
    if (!parsed || !Array.isArray(parsed.sites)) throw new Error('sites.json malformed');
    _lastGoodSites = parsed;
    return parsed;
  } catch (e) {
    // Fallo pasajero (permisos, demasiados archivos abiertos): ni se restaura una
    // copia antigua ni se toca el archivo
    if (e.code && _lastGoodSites) return _lastGoodSites;
    // Corrupt/empty after a crash. Recover from backup if possible; otherwise
    // fall back to last-good (or empty) WITHOUT overwriting the corrupt file,
    // so manual recovery stays possible. Only run recovery once to avoid spam.
    if (!_sitesRecoveryDone) {
      _sitesRecoveryDone = true;
      console.error(`[data] sites.json unreadable (${e.message}); attempting recovery`);
      preserveCorrupt(SITES_FILE);
      const rec = recoverFromBackup('sites.json');
      if (rec && rec.data && Array.isArray(rec.data.sites)) {
        console.error(`[data] recovered sites.json from backup ${rec.from} (${rec.data.sites.length} sites)`);
        try { atomicWriteFileSync(SITES_FILE, JSON.stringify(rec.data, null, 2)); } catch {}
        _lastGoodSites = rec.data;
        return rec.data;
      }
      console.error('[data] no backup for sites.json; serving empty list (NOT overwriting corrupt file)');
    }
    return _lastGoodSites || { sites: [] };
  }
}
function saveSites(s) { atomicWriteFileSync(SITES_FILE, JSON.stringify(s, null, 2)); }
const apiKeys = require('./apikeys')(path.join(DATA_DIR, 'apikeys.json'), fs, atomicWriteFileSync);

// Normaliza la URL introducida por el usuario antes de guardarla, para que un
// hostname suelto (p.ej. "www.uverse.es") no quede como URL inválida y pueda
// llegar a tumbar la app al arrancar. Añade esquema si falta y valida.
// Devuelve la URL normalizada, o null si es irrecuperablemente inválida.
function normalizeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const u = raw.trim();
  if (!u) return null;
  // Esquemas especiales de la app (tcp/ssl/dns/heartbeat): preservar tal cual,
  // cada uno se valida en su propio tipo de check.
  if (/^(tcp|ssl|dns|heartbeat):/i.test(u)) return u;
  // http/https explícito: validar que tenga host.
  if (/^https?:\/\//i.test(u)) {
    try { return new URL(u).hostname ? u : null; } catch { return null; }
  }
  // Sin esquema reconocido → asumir https:// (cubre "www.uverse.es",
  // "localhost:3000", "1.2.3.4:8080", etc.).
  try { return new URL('https://' + u).hostname ? 'https://' + u : null; } catch { return null; }
}

// ─── History ──────────────────────────────────────────────────────
function loadHistory() {
  if (!fs.existsSync(HISTORY_FILE)) return {};
  try {
    const txt = fs.readFileSync(HISTORY_FILE, 'utf8');
    if (!txt.trim()) throw new Error('history.json is empty');
    return JSON.parse(txt);
  } catch (e) {
    console.error(`[data] history.json unreadable (${e.message}); attempting recovery`);
    preserveCorrupt(HISTORY_FILE);
    const rec = recoverFromBackup('history.json');
    if (rec && rec.data && typeof rec.data === 'object') {
      console.error(`[data] recovered history.json from backup ${rec.from}`);
      return rec.data;
    }
    return {};
  }
}
// ─── Smart history writes ─────────────────────────────────────────
let _historyDirty = false;
let _historyFlushTimer = null;

// Se guarda cada comprobación: omitir las parecidas a la anterior falseaba el uptime.
// Las cabeceras, el certificado y las redirecciones ocupan mucho y solo se usa lo
// último, así que se quitan de los registros anteriores.
function recordEntry(siteId, entry) {
  const h = history[siteId] || (history[siteId] = []);
  const drop = (field, has) => {
    for (let i = h.length - 1; i >= 0; i--) if (has(h[i])) { delete h[i][field]; return; }
  };
  if (entry.up && entry.stack) drop('stack', e => e.up && e.stack);
  if (entry.ssl) drop('ssl', e => e.ssl);
  if (entry.redirects) drop('redirects', e => e.redirects);
  h.push(entry);
  daily.record(dailyStats, siteId, dayOf(entry.ts), entry.up, entry.responseTime, entry.planned);
  const maxH = loadConfig().maxHistory || 500;
  if (h.length > maxH) history[siteId] = h.slice(-maxH);
}

function saveHistory(h) {
  atomicWriteFileSync(HISTORY_FILE, JSON.stringify(h));
  atomicWriteFileSync(DAILY_FILE, JSON.stringify(dailyStats));
}

// ─── Resumen diario ───────────────────────────────────────────────
let dailyStats = {};
const dayOf = ts => maintenance.dayKey(ts, maintenanceZone(loadConfig()));
function loadDaily(current) {
  let store = {};
  try { store = JSON.parse(fs.readFileSync(DAILY_FILE, 'utf8')) || {}; }
  catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`[data] daily.json unreadable (${e.message}); recovering`);
      preserveCorrupt(DAILY_FILE);
      store = recoverFromBackup('daily.json')?.data || {};
    }
  }
  // Al estrenarlo, lo que aún esté en el historial
  const zone = maintenanceZone(loadConfig()); // una vez, no por registro
  Object.entries(current).forEach(([id, entries]) => {
    if (!store[id]) entries.forEach(e => daily.record(store, id, maintenance.dayKey(e.ts, zone), e.up, e.responseTime, e.planned));
  });
  return store;
}

function markHistoryDirty() {
  _historyDirty = true;
  const mode = loadConfig().historyFlushMode || 'shutdown';
  if (mode === 'everycheck') {
    flushHistoryNow();
    return;
  }
  if (mode === 'shutdown') return; // only flush on exit
  const ms = mode === '5min' ? 5 * 60 * 1000 : 30 * 60 * 1000;
  if (!_historyFlushTimer) {
    _historyFlushTimer = setTimeout(() => {
      if (_historyDirty) { saveHistory(history); _historyDirty = false; }
      _historyFlushTimer = null;
    }, ms);
  }
}

function flushHistoryNow() {
  if (_historyFlushTimer) { clearTimeout(_historyFlushTimer); _historyFlushTimer = null; }
  saveHistory(history); _historyDirty = false;
}

// ─── SSL ──────────────────────────────────────────────────────────
function getSSLExpiry(hostname, port) {
  return new Promise((resolve) => {
    try {
      const socket = tls.connect({ host: hostname, port: port || 443, servername: sniName(hostname), rejectUnauthorized: false, timeout: 5000 }, () => {
        try {
          const cert = socket.getPeerCertificate();
          socket.destroy();
          if (!cert || !cert.valid_to) return resolve(null);
          const expiry = new Date(cert.valid_to).getTime();
          resolve({ expiry, daysLeft: Math.round((expiry - Date.now()) / 86400000), subject: cert.subject?.CN || null, issuer: cert.issuer?.O || null });
        } catch { resolve(null); }
      });
      socket.on('error', () => resolve(null));
      socket.setTimeout(5000, () => { socket.destroy(); resolve(null); });
    } catch { resolve(null); }
  });
}

// ─── Stack detection ──────────────────────────────────────────────
function detectStack(headers) {
  const h = Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
  const server = h['server'] || '', powered = h['x-powered-by'] || '', via = h['via'] || '';
  const clues = [];
  if (/nginx/i.test(server)) clues.push('nginx');
  else if (/apache/i.test(server)) clues.push('Apache');
  else if (/caddy/i.test(server)) clues.push('Caddy');
  else if (/iis/i.test(server)) clues.push('IIS');
  else if (/lighttpd/i.test(server)) clues.push('lighttpd');
  else if (/openresty/i.test(server)) clues.push('OpenResty');
  else if (server) clues.push(server.split('/')[0]);
  if (/php/i.test(powered)) clues.push(`PHP${powered.match(/php\/([\d.]+)/i)?.[1]?' '+powered.match(/php\/([\d.]+)/i)[1]:''}`);
  if (/express/i.test(powered)) clues.push('Express');
  if (/next\.js/i.test(powered)) clues.push('Next.js');
  if (/asp\.net/i.test(powered)) clues.push('ASP.NET');
  if (/java/i.test(powered)||/tomcat/i.test(server)||/jetty/i.test(server)) clues.push('Java');
  if (/python/i.test(powered)||/gunicorn/i.test(server)||/uvicorn/i.test(server)) clues.push('Python');
  if (/ruby/i.test(powered)||/passenger/i.test(server)) clues.push('Ruby');
  if (h['x-pingback']||h['x-wp-total']) clues.push('WordPress');
  if (h['cf-ray']) clues.push('Cloudflare');
  if (h['x-vercel-id']) clues.push('Vercel');
  if (h['x-amz-cf-id']||h['x-amz-request-id']) clues.push('AWS');
  if (/varnish/i.test(h['x-cache']||'')||/varnish/i.test(via)) clues.push('Varnish');
  const enc = h['content-encoding']||'';
  if (/br/.test(enc)) clues.push('Brotli');
  else if (/gzip/.test(enc)) clues.push('gzip');
  const cc = h['cache-control']||'';
  const cacheInfo = [];
  if (/no-store/.test(cc)) cacheInfo.push('no-store');
  else if (/no-cache/.test(cc)) cacheInfo.push('no-cache');
  else if (/max-age=(\d+)/.test(cc)) {
    const s = parseInt(cc.match(/max-age=(\d+)/)[1]);
    cacheInfo.push(`max-age ${s>=86400?Math.round(s/86400)+'d':s>=3600?Math.round(s/3600)+'h':s+'s'}`);
  }
  return {
    clues: [...new Set(clues)], server: server||null, poweredBy: powered||null,
    contentType: (h['content-type']||'').split(';')[0].trim()||null,
    encoding: enc||null, cacheControl: cc||null, cacheInfo,
    contentLength: headers['content-length']?parseInt(headers['content-length']):null,
    xCache: h['x-cache']||null,
    xCacheStatus: h['x-cache-status']||null,
    cfRay: h['cf-ray']||null,
    age: h['age']!=null?parseInt(h['age']):null,
    via: h['via']||null,
    strictTransport: !!h['strict-transport-security'],
    xFrameOptions: h['x-frame-options']||null,
    xContentTypeOptions: h['x-content-type-options']||null,
    contentSecurityPolicy: !!h['content-security-policy'],
    referrerPolicy: !!h['referrer-policy'],
    securityScore: [!!h['strict-transport-security'],!!h['x-frame-options'],!!h['x-content-type-options'],!!h['content-security-policy'],!!h['referrer-policy']].filter(Boolean).length,
  };
}

// En una URL, IPv6 va entre corchetes; los sockets la quieren sin ellos
const bareHost = host => host.replace(/^\[|\]$/g, '');
// El nombre para SNI no puede ser una dirección
const sniName = host => (net.isIP(host) ? undefined : host);

// ─── TCP check ────────────────────────────────────────────────────
function checkTcp(site) {
  return new Promise((resolve) => {
    const url = new URL(site.url); // tcp://hostname:port
    const host = bareHost(url.hostname);
    const port = parseInt(url.port) || 80;
    const timeout = site.timeout || loadConfig().defaultTimeout || 10000;
    const start = Date.now();
    const socket = new net.Socket();
    socket.setTimeout(timeout);
    socket.connect(port, host, () => {
      const responseTime = Date.now() - start;
      socket.destroy();
      resolve({ up: true, responseTime, ttfb: responseTime, statusCode: null, error: null, bodySize: null, stack: null, ssl: null, checkType: 'tcp' });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ up: false, responseTime: timeout, ttfb: null, statusCode: null, error: 'Timeout', bodySize: null, stack: null, ssl: null, checkType: 'tcp' });
    });
    socket.on('error', (e) => {
      resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl: null, checkType: 'tcp' });
    });
  });
}

// ─── SSL independent check ────────────────────────────────────────
function checkSslSite(site) {
  return new Promise((resolve) => {
    const url = new URL(site.url); // ssl://hostname or ssl://hostname:port
    const host = bareHost(url.hostname);
    const port = parseInt(url.port) || 443;
    const timeout = site.timeout || loadConfig().defaultTimeout || 10000;
    const start = Date.now();
    try {
      const socket = tls.connect({ host, port, servername: sniName(host), rejectUnauthorized: false, timeout }, () => {
        try {
          const cert = socket.getPeerCertificate();
          const responseTime = Date.now() - start;
          socket.destroy();
          if (!cert || !cert.valid_to) {
            return resolve({ up: false, responseTime, ttfb: null, statusCode: null, error: 'No certificate returned', bodySize: null, stack: null, ssl: null, checkType: 'ssl' });
          }
          const expiry = new Date(cert.valid_to).getTime();
          const daysLeft = Math.round((expiry - Date.now()) / 86400000);
          const ssl = { expiry, daysLeft, subject: cert.subject?.CN || null, issuer: cert.issuer?.O || null };
          const up = daysLeft > 0;
          resolve({ up, responseTime, ttfb: responseTime, statusCode: null, error: up ? null : 'Certificate expired', bodySize: null, stack: null, ssl, checkType: 'ssl' });
        } catch(e) {
          socket.destroy();
          resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl: null, checkType: 'ssl' });
        }
      });
      socket.on('error', (e) => {
        resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl: null, checkType: 'ssl' });
      });
      socket.setTimeout(timeout, () => {
        socket.destroy();
        resolve({ up: false, responseTime: timeout, ttfb: null, statusCode: null, error: 'Timeout', bodySize: null, stack: null, ssl: null, checkType: 'ssl' });
      });
    } catch(e) {
      resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl: null, checkType: 'ssl' });
    }
  });
}

// ─── DNS check ────────────────────────────────────────────────────
function checkDns(site) {
  return new Promise(async (resolve) => {
    const start = Date.now();
    let hostname;
    try { hostname = new URL(site.url).hostname; } catch { hostname = site.url.replace(/^dns:\/\//, ''); }
    try {
      const addrs = await dns.resolve(hostname, 'A');
      const responseTime = Date.now() - start;
      const expectedIp = site.expectedIp || null;
      let up = addrs.length > 0;
      let error = null;
      if (expectedIp && up) {
        up = addrs.includes(expectedIp);
        if (!up) error = `Resolved ${addrs[0]} (expected ${expectedIp})`;
      }
      resolve({ up, responseTime, ttfb: responseTime, statusCode: null, error, addresses: addrs, bodySize: null, stack: null, ssl: null, checkType: 'dns' });
    } catch(e) {
      resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, addresses: [], bodySize: null, stack: null, ssl: null, checkType: 'dns' });
    }
  });
}

// ─── Heartbeats (tareas programadas) ──────────────────────────────
// La lógica y el estado viven en ./heartbeats.js; aquí solo la carga del disco.
function loadHeartbeats() {
  if (!fs.existsSync(HEARTBEATS_FILE)) return {};
  try { return JSON.parse(fs.readFileSync(HEARTBEATS_FILE, 'utf8')); }
  catch (e) {
    // Sin recuperar de backup: un último ping antiguo daría una falsa caída.
    // Empezar de cero deja las tareas en «pendiente», que es lo prudente.
    console.error(`[data] heartbeats.json unreadable (${e.message}); starting empty`);
    preserveCorrupt(HEARTBEATS_FILE);
    return {};
  }
}
hb.init({ data: loadHeartbeats(), save: r => {
  // Un fallo de escritura no debe perder el ping: sigue en memoria.
  try { atomicWriteFileSync(HEARTBEATS_FILE, JSON.stringify(r)); }
  catch (e) { console.error('[heartbeats] no se pudo guardar:', e.message); }
} });

// Completa los heartbeats que no tengan token, intervalo o fecha de alta
// (creados antes de la 5.8.1 o importados).
function loadSitesReady() {
  const data = loadSites();
  const pending = data.sites.filter(s => hb.isHeartbeat(s) && !(s.pingToken && s.checkInterval && s.createdAt && s.type === 'heartbeat'));
  if (pending.length) { pending.forEach(s => hb.normalizeSite(s)); saveSites(data); }
  return data;
}

// ─── HTTP/HTTPS check ─────────────────────────────────────────────
function checkHttp(site) {
  return new Promise(async (resolve) => {
    const start = Date.now();
    const timeout = site.timeout || loadConfig().defaultTimeout || 10000;
    let firstUrl;
    try { firstUrl = new URL(site.url); } catch(e) { return resolve({ up: false, responseTime: 0, ttfb: null, statusCode: null, error: 'URL inválida', bodySize: null, stack: null, ssl: null, checkType: 'http', redirects: null }); }
    const sslPromise = firstUrl.protocol === 'https:' ? getSSLExpiry(bareHost(firstUrl.hostname), firstUrl.port || 443) : Promise.resolve(null);

    // Follow redirects manually to capture chain
    const redirectChain = [];
    let ttfb = null;
    const needsBody = !!(site.contentCheck?.enabled && site.contentCheck?.text);
    const custom = site.request || {};
    let customHeaders = {}, expected = null;
    try { customHeaders = httpOpts.parseHeaders(custom.headers); expected = httpOpts.parseCodes(custom.codes); }
    catch (e) { return resolve({ up: false, responseTime: 0, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl: null, checkType: 'http', redirects: null }); }

    const doHop = (url, depth, method = custom.method || 'GET') => new Promise((ok, fail) => {
      if (depth > 10) return fail(new Error('Demasiadas redirecciones'));
      let u;
      try { u = new URL(url); } catch(e) { return fail(new Error('URL inválida: ' + url)); }
      const isHttps = u.protocol === 'https:';
      const lib2 = isHttps ? https : http;
      const hopStart = Date.now();
      const own = httpOpts.sameTarget(firstUrl, u);
      const body = own && method === 'POST' && custom.body ? Buffer.from(custom.body) : null;
      const headers = { 'User-Agent': 'StatusMon/1.0', 'Accept': '*/*', 'Accept-Encoding': 'identity' };
      if (method === 'POST') headers['Content-Length'] = body ? body.length : 0;
      if (body && /^\s*[[{]/.test(custom.body)) headers['Content-Type'] = 'application/json';
      else if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      if (own) Object.entries(customHeaders).forEach(([name, value]) => {
        Object.keys(headers).filter(k => k.toLowerCase() === name.toLowerCase()).forEach(k => delete headers[k]);
        headers[name] = value;
      });
      const req = lib2.request({
        hostname: bareHost(u.hostname), port: u.port || (isHttps ? 443 : 80),
        path: u.pathname + u.search || '/', method, timeout,
        headers,
        rejectUnauthorized: false,
      }, (res) => {
        if (depth === 0) ttfb = Date.now() - start;
        // Si la redirección es la respuesta esperada, no se sigue
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && !expected?.(res.statusCode)) {
          redirectChain.push({ url, status: res.statusCode, ms: Date.now() - hopStart });
          res.resume();
          let next;
          try { next = new URL(res.headers.location, url); } catch { return fail(new Error('Redirección inválida')); }
          if (!/^https?:$/.test(next.protocol)) return fail(new Error(`Redirección a ${next.protocol} no admitida`));
          // Como los navegadores: tras 301-303 un POST sigue como GET
          const then = method === 'POST' && res.statusCode < 307 ? 'GET' : method;
          doHop(next.href, depth + 1, then).then(ok).catch(fail);
        } else {
          ok({ res, url, hopStart });
        }
      });
      req.on('timeout', () => { req.destroy(); fail(new Error('Timeout')); });
      req.on('error', fail);
      if (body) req.write(body);
      req.end();
    });

    try {
      const { res, url: finalUrl, hopStart } = await doHop(site.url, 0);
      let bodyLen = 0, bodyText = '', complete = true;
      if (needsBody) {
        complete = await new Promise(done => {
          // Un cuerpo que no termina nunca no puede dejar la comprobación a medias
          const limit = setTimeout(() => { done(false); res.destroy(); }, timeout);
          res.on('close', () => { clearTimeout(limit); done(false); });
          res.on('data', chunk => {
            bodyLen += chunk.length;
            if (bodyText.length < 200000) bodyText += chunk.toString('utf8', 0, Math.min(chunk.length, 200000 - bodyText.length));
          });
          res.on('end', () => done(true));
          res.on('error', () => done(false));
        });
      } else {
        // Uptime check: el status code de las cabeceras basta — no descargamos
        // el cuerpo (evita transferir MB inútiles y atascos a mitad de stream).
        res.destroy();
      }
      const totalTime = Date.now() - start;
      const httpOk = expected ? expected(res.statusCode) : res.statusCode < 400;
      let up = httpOk, error = null;
      if (expected && !httpOk) error = `HTTP ${res.statusCode}, se esperaba ${custom.codes}`;
      if (up && needsBody) {
        const found = bodyText.includes(site.contentCheck.text);
        if (!found) { up = false; error = complete ? `Contenido no encontrado: "${site.contentCheck.text.slice(0, 60)}"` : 'La respuesta no llegó completa'; }
      }
      if (redirectChain.length > 0) redirectChain.push({ url: finalUrl, status: res.statusCode, ms: Date.now() - hopStart });
      const stack = detectStack(res.headers);
      const ssl = await sslPromise;
      resolve({
        up, responseTime: totalTime, ttfb, statusCode: res.statusCode, error,
        bodySize: stack.contentLength || bodyLen, stack, ssl, checkType: 'http',
        redirects: redirectChain.length > 0 ? redirectChain : null,
        contentCheck: needsBody ? { ok: !error } : null,
      });
    } catch(e) {
      const ssl = await sslPromise.catch(() => null);
      resolve({ up: false, responseTime: Date.now() - start, ttfb: null, statusCode: null, error: e.message, bodySize: null, stack: null, ssl, checkType: 'http', redirects: redirectChain.length > 0 ? redirectChain : null });
    }
  });
}

// ─── Dispatcher ───────────────────────────────────────────────────
function checkSite(site) {
  if (hb.isHeartbeat(site)) return Promise.resolve(hb.evaluate(site));
  // Límite de seguridad: pase lo que pase, una comprobación acaba. Si no, el
  // servicio se quedaría para siempre con su último estado.
  const limit = (site.timeout || loadConfig().defaultTimeout || 10000) * 3 + 15000;
  let timer;
  const giveUp = new Promise(ok => {
    timer = setTimeout(() => ok({ up: false, responseTime: limit, ttfb: null, statusCode: null, error: 'Timeout', bodySize: null, stack: null, ssl: null, checkType: siteKind(site).replace('web', 'http') }), limit);
  });
  return Promise.race([runCheck(site), giveUp]).finally(() => clearTimeout(timer));
}
function runCheck(site) {
  try {
    const proto = new URL(site.url).protocol;
    if (proto === 'tcp:')       return checkTcp(site);
    if (proto === 'ssl:')       return checkSslSite(site);
    if (proto === 'dns:')       return checkDns(site);
  } catch {}
  return checkHttp(site);
}

// Check + reintento ante microcorte + fallback de protocolo (http<->https).
// Compartido por el scheduler y la comprobación manual para un veredicto único.
async function checkSiteResilient(site) {
  let result = await checkSite(site);
  if (hb.isHeartbeat(site)) return result; // pasivo: no hay nada que reintentar
  // Reintento inmediato ante fallo para descartar microcortes
  if (!result.up) {
    await new Promise(r => setTimeout(r, 2000));
    result = await checkSite(site);
  }
  // Fallback de protocolo: si sigue caído en una URL http/https, prueba el
  // esquema opuesto. Si el otro responde, lo consideramos "arriba" pero
  // avisamos de que la URL configurada usa el protocolo erróneo.
  if (!result.up && !site.request && (site.type === 'http' || !site.type)) {
    const m = /^(https?):\/\/(.*)$/i.exec(site.url || '');
    if (m) {
      const curScheme = m[1].toLowerCase();
      const altScheme = curScheme === 'https' ? 'http' : 'https';
      const alt = await checkHttp({ ...site, url: `${altScheme}://${m[2]}` });
      if (alt.up) {
        result = { ...alt, protocolWarning: `Responde en ${altScheme.toUpperCase()} pero no en ${curScheme.toUpperCase()} (${result.statusCode ? 'HTTP '+result.statusCode : result.error || 'sin respuesta'}). Cambia la URL a ${altScheme}://` };
      }
    }
  }
  return result;
}

// ─── Notifications ────────────────────────────────────────────────
// Clase de servicio, para iconos y filtros: web | task | tcp | ssl | dns
function siteKind(site) {
  if (hb.isHeartbeat(site)) return 'task';
  const m = /^(tcp|ssl|dns):/i.exec(site.url || '');
  return m ? m[1].toLowerCase() : 'web';
}

// Textos de los avisos, en el idioma elegido en Ajustes
const notifyLang = () => loadConfig().language || 'es';
const tn = (key, ...args) => i18n.t(notifyLang(), key, ...args);
const tnm = text => i18n.message(notifyLang(), text); // mensajes ya compuestos

function alertDetail(result) {
  const late = result.delayedMin ? ` (${tn('ocurrió hace {0} min', result.delayedMin)})` : '';
  return alertText(result) + late;
}
function alertText(result) {
  if (result.detail) return result.detail; // avisos que no vienen de una comprobación
  if (result.error) return tn('Error: {0}', tnm(result.error));
  if (result.checkType === 'heartbeat') return result.message ? tn('Ping recibido: {0}', result.message) : tn('Ping recibido');
  return result.statusCode ? `HTTP ${result.statusCode} · ${result.responseTime}ms` : `${result.responseTime}ms`;
}

// El webhook propio de un sitio solo cuenta si está activado y tiene URL. El
// editor guarda siempre el bloque (vacío y de tipo «discord»), y antes ese tipo
// se imponía al del webhook global.
function resolveWebhook(cfg, site) {
  const own = site.webhook;
  if (own?.enabled && own.url) return { url: own.url, type: own.type || 'discord', chatId: own.telegramChatId || own.chatId || cfg.webhook?.telegramChatId };
  if (cfg.webhook?.enabled && cfg.webhook.url) return { url: cfg.webhook.url, type: cfg.webhook.type, chatId: cfg.webhook.telegramChatId };
  return null;
}

// Emoji y nombre de cada clase de aviso
const ALERT_LABELS = {
  down: ['🔴', 'CAÍDO'], up: ['🟢', 'RECUPERADO'],
  ssl_warn: ['🟡', 'AVISO SSL'], ssl_critical: ['🔴', 'SSL CRÍTICO'],
  host_warn: ['🟠', 'SERVIDOR AL LÍMITE'], host_ok: ['🟢', 'SERVIDOR NORMAL'],
  reminder: ['🔴', 'SIGUE CAÍDO'],
  domain_warn: ['🟡', 'EL DOMINIO CADUCA'], domain_critical: ['🔴', 'EL DOMINIO CADUCA YA'],
  size_warn: ['🟠', 'COPIA MUY PEQUEÑA'],
  report: ['📊', 'RESUMEN SEMANAL'],
  report_month: ['📊', 'RESUMEN MENSUAL'],
  update: ['⬆️', 'VERSIÓN NUEVA'],
  updated: ['✅', 'ACTUALIZADO'],
  update_fail: ['⚠️', 'SIN ACTUALIZAR'],
  container_down: ['🔴', 'CONTENEDOR PARADO'], container_up: ['🟢', 'CONTENEDOR EN MARCHA'],
  cosmos_lost: ['🟠', 'SIN VIGILAR'], cosmos_back: ['🟢', 'VIGILANDO'],
};
const NTFY_STYLE = {
  down:         { max: 5, tags: 'rotating_light' },
  up:           { max: 3, tags: 'white_check_mark' },
  ssl_warn:     { max: 4, tags: 'warning' },
  ssl_critical: { max: 5, tags: 'rotating_light' },
  host_warn:    { max: 4, tags: 'warning' },
  host_ok:      { max: 3, tags: 'white_check_mark' },
  reminder:     { max: 5, tags: 'rotating_light' },
  domain_warn:  { max: 4, tags: 'warning' },
  domain_critical: { max: 5, tags: 'rotating_light' },
  size_warn:    { max: 4, tags: 'warning' },
  report:       { max: 3, tags: 'bar_chart' },
  report_month: { max: 3, tags: 'bar_chart' },
  update:       { max: 3, tags: 'arrow_up' },
  updated:      { max: 3, tags: 'white_check_mark' },
  update_fail:  { max: 4, tags: 'warning' },
  container_down: { max: 5, tags: 'rotating_light' },
  container_up: { max: 3, tags: 'white_check_mark' },
  cosmos_lost:  { max: 4, tags: 'warning' },
  cosmos_back:  { max: 3, tags: 'white_check_mark' },
};
// Prioridad elegida para las caídas (1-5): la del sitio, la general o 5. Los
// avisos menos graves nunca la superan.
const validPriority = v => ([1, 2, 3, 4, 5].includes(Number(v)) ? Number(v) : null);
const alertPriority = (cfg, site) => validPriority(site.ntfyPriority) ?? validPriority(cfg.webhook?.ntfyPriority) ?? 5;
// Las cabeceras HTTP solo admiten ASCII; ntfy descodifica RFC 2047.
const headerText = t => (/^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${Buffer.from(t, 'utf8').toString('base64')}?=`);

function buildWebhookRequest(wh, site, result, type, priority = 5, actions = '') {
  const [emoji, label] = ALERT_LABELS[type] || ['⚪', type.toUpperCase()];
  const status = tn(label);
  const detail = alertDetail(result);
  const msg = `${emoji} **${site.name}** ${status}\n${site.url}\n${detail}`;

  if (wh.type === 'ntfy') {
    // Se conserva la query (?auth=…) y se quitan solo los parámetros que
    // cambiarían el cuerpo, por si la URL venía preparada para el tipo genérico.
    const u = new URL(wh.url);
    ['template', 'tpl', 'x-template', 'message', 'm', 'x-message'].forEach(k => u.searchParams.delete(k));
    const style = NTFY_STYLE[type] || { max: 3, tags: 'bell' };
    return {
      url: u.href,
      body: hb.isHeartbeat(site) ? detail : `${detail}\n${site.url}`,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Title': headerText(`${site.name} — ${status}`.replace(/[\r\n]+/g, ' ')),
        'X-Priority': String(Math.min(style.max, priority)),
        'X-Tags': style.tags,
        ...(actions ? { 'X-Actions': actions } : {}),
      },
    };
  }
  let payload;
  if (wh.type === 'discord')       payload = { content: msg };
  else if (wh.type === 'slack')    payload = { text: msg };
  else if (wh.type === 'telegram') {
    // HTML escapado: con Markdown, un «_» en el nombre o la URL hacía rechazar el aviso
    const t = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    payload = { chat_id: wh.chatId, text: `${emoji} <b>${t(site.name)}</b> ${status}\n${t(site.url)}\n${t(detail)}`, parse_mode: 'HTML' };
  }
  else                             payload = { site: site.name, url: site.url, status: type, result };
  return {
    url: wh.type === 'telegram' ? `https://api.telegram.org/bot${wh.url}/sendMessage` : wh.url,
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json' },
  };
}

async function sendWebhook(cfg, site, result, type) {
  const wh = resolveWebhook(cfg, site);
  if (!wh) return false;
  const { url, body, headers } = buildWebhookRequest(wh, site, result, type, alertPriority(cfg, site), ntfyActions(cfg, site, type));
  const u = new URL(url);
  const lib = u.protocol === 'https:' ? https : http;
  await new Promise((res, rej) => {
    const req = lib.request({ hostname: bareHost(u.hostname), port: u.port||(u.protocol==='https:'?443:80), path: u.pathname+u.search, method: 'POST', timeout: 10000, headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, r => {
      r.resume();
      if (r.statusCode >= 400) rej(new Error(`HTTP ${r.statusCode}`)); else res();
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
    req.write(body); req.end();
  });
}

// ─── Silenciar ────────────────────────────────────────────────────
const MAX_MUTE_HOURS = 24 * 30;
const isMuted = site => site.mutedUntil > Date.now();
function muteSite(id, hours) {
  const data = loadSites();
  const site = data.sites.find(s => s.id === id);
  if (!site) return null;
  if (hours > 0) site.mutedUntil = Date.now() + Math.min(hours, MAX_MUTE_HOURS) * 3600000;
  else delete site.mutedUntil;
  saveSites(data);
  return site;
}

// Enlace del botón «Silenciar»: vale 24 h, solo para ese servicio y solo para eso
const muteSignature = text => crypto.createHmac('sha256', getSessionKey()).update(`mute:${text}`).digest('base64url');
function muteToken(siteId, expires = Date.now() + 24 * 3600000) {
  const text = Buffer.from(`${siteId}|${expires}`).toString('base64url');
  return `${text}.${muteSignature(text)}`;
}
function readMuteToken(token) {
  const [text, signature = ''] = String(token).split('.');
  const expected = Buffer.from(muteSignature(text || '')), given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  const [id, expires] = Buffer.from(text, 'base64url').toString().split('|');
  return Number(expires) > Date.now() ? id : null;
}

// Dirección del panel sin barra final; vacía si no es válida
function publicBase(value) {
  try {
    const u = new URL(value);
    if (!/^https?:$/.test(u.protocol) || /[,;]/.test(u.href)) return '';
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { return ''; }
}

// Botones de la notificación de ntfy (la cabecera separa con «,» y «;»)
function ntfyActions(cfg, site, type) {
  const base = publicBase(cfg.publicUrl);
  if (!base || !cfg.webhook?.ntfyActions || (type !== 'down' && type !== 'reminder')) return '';
  // Va en una cabecera: sin tildes ni los separadores «,» y «;»
  const button = key => tn(key).normalize('NFD').replace(/[^\x20-\x7e]|[,;]/g, '');
  return `http, ${button('Silenciar 1 h')}, ${base}/api/mute-link/${muteToken(site.id)}, method=POST, clear=true; view, ${button('Abrir panel')}, ${base}/admin`;
}

// Presets SMTP para proveedores conocidos
const MAIL_PRESETS = {
  gmail:   { host: 'smtp.gmail.com',           port: 587, secure: false },
  outlook: { host: 'smtp-mail.outlook.com',    port: 587, secure: false },
  yahoo:   { host: 'smtp.mail.yahoo.com',      port: 587, secure: false },
  icloud:  { host: 'smtp.mail.me.com',         port: 587, secure: false },
};

const MAIL_TIMEOUTS = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };

// Entrega sin intermediario: al servidor MX de cada dominio destinatario
async function sendDirect(smtp, subject, text, sender = 'StatusVerse') {
  const name = require('os').hostname();
  const from = smtp.from || `statusmon@${name}`;
  const byDomain = new Map();
  String(smtp.to).split(',').map(a => a.trim()).filter(Boolean).forEach(address => {
    const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
    byDomain.set(domain, [...(byDomain.get(domain) || []), address]);
  });
  for (const [domain, to] of byDomain) {
    const records = await dns.resolveMx(domain).catch(() => []);
    // Sin registros MX, el correo va a la dirección del propio dominio
    const hosts = records.length ? records.sort((a, b) => a.priority - b.priority).map(r => r.exchange) : [domain];
    let failure;
    for (const host of hosts.slice(0, 3)) {
      try {
        const transporter = nodemailer.createTransport({ host, port: 25, secure: false, name, tls: { rejectUnauthorized: false }, ...MAIL_TIMEOUTS });
        await transporter.sendMail({ from: { name: sender, address: from }, to, subject, text });
        failure = null;
        break;
      } catch (e) { failure = e; }
    }
    if (failure) throw failure;
  }
}

async function sendEmail(cfg, site, result, type) {
  const smtp = cfg.smtp;
  if (!smtp.enabled || !smtp.to) return false; // no había a quién

  const status = tn(ALERT_LABELS[type]?.[1] || type.toUpperCase());

  const subject = `[StatusVerse] ${site.name} — ${status}`;
  const detail  = alertDetail(result);
  const date    = new Date().toLocaleString(i18n.info(notifyLang()).locale, { timeZone: maintenanceZone(cfg) });
  const body    = `${site.name} (${site.url}) — ${status}.\n\n${detail}\n\n${tn('Fecha: {0}', date)}\n-- StatusVerse`;

  return sendMail(smtp, subject, body);
}

// ¿Hay con qué enviar? El envío directo no necesita nada más
function mailReady(smtp = {}) {
  const method = smtp.method || 'smtp';
  if (method === 'direct') return true;
  return MAIL_PRESETS[method] ? !!(smtp.user && smtp.pass) : !!smtp.host;
}

async function sendMail(smtp, subject, text, { to = smtp.to, name = 'StatusVerse' } = {}) {
  const method = smtp.method || 'smtp';
  try {
    if (method === 'direct') {
      await sendDirect({ ...smtp, to }, subject, text, name);
    } else {
      const preset = MAIL_PRESETS[method];
      const host = preset ? preset.host : smtp.host;
      if (!host) return false;
      const secure = preset ? preset.secure : !!smtp.secure;
      const transporter = nodemailer.createTransport({
        host, secure, port: preset ? preset.port : smtp.port || (secure ? 465 : 587),
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
        // STARTTLS en cuanto el servidor lo ofrece. Un servidor de la red local
        // suele tener un certificado propio: ahí no se exige que sea válido.
        tls: { rejectUnauthorized: !isPrivateHost(host) },
        ...MAIL_TIMEOUTS,
      });
      await transporter.sendMail({ from: { name, address: smtp.from || smtp.user }, to, subject, text });
    }
  } catch(e) { throw new Error(`[${method}] ${e.message}`); }
}

// ─── Alert state ──────────────────────────────────────────────────
const alertState = {}; // { siteId: { consecutive: 0, notified: false, wasDown: false } }
// Lo ya avisado se guarda en disco: tras reiniciar no se repite el «caído» y el
// «recuperado» llega aunque el servicio volviera con StatusVerse apagado.
const ALERT_FLAGS = ['notified', 'wasDown', 'sslWarnSent', 'sslCriticalSent', 'domainWarnSent', 'domainCriticalSent'];
const ALERT_TIMES = ['downSince', 'lastNotified'];
const newAlertState = () => ({ consecutive: 0, notified: false, wasDown: false, sslWarnSent: false, sslCriticalSent: false, downSince: 0, lastNotified: 0 });
let _savedAlerts = null; // lo último escrito; null = aún nada en este arranque
function loadAlertState() {
  try {
    const data = JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf8'));
    Object.entries(data).forEach(([id, flags]) => {
      alertState[id] = newAlertState();
      ALERT_FLAGS.forEach(k => { alertState[id][k] = flags?.[k] === true; });
      ALERT_TIMES.forEach(k => { alertState[id][k] = Number(flags?.[k]) || 0; });
    });
  } catch (e) { if (e.code !== 'ENOENT') console.warn('[avisos] no se pudo leer alerts.json:', e.message); }
}
function saveAlertState(skip = new Set()) {
  const data = {};
  Object.entries(alertState).forEach(([id, a]) => {
    const flags = ALERT_FLAGS.filter(k => a[k] && !(skip.has(id) && (k === 'notified' || k === 'wasDown')));
    const times = ALERT_TIMES.filter(k => a[k]).map(k => [k, a[k]]);
    if (flags.length || times.length) data[id] = Object.fromEntries([...flags.map(k => [k, true]), ...times]);
  });
  const json = JSON.stringify(data);
  if (json === _savedAlerts) return;
  try { atomicWriteFileSync(ALERTS_FILE, json); _savedAlerts = json; }
  catch (e) { console.warn('[avisos] no se pudo guardar alerts.json:', e.message); }
}
loadAlertState();

// Cada canal entrega por su cuenta: si uno falla, los demás salen igual. Lo que no
// se entrega se reintenta, y en orden, para que «recuperado» no adelante a «caído».
const RETRY_DELAYS = [30, 120, 600, 1800].map(s => s * 1000);
const MAX_ALERT_AGE = 2 * 3600 * 1000;
const deliveries = new Map(); // canal y sitio → última entrega en cola
// done(error, minutos de retraso, queda reintento): cómo va, para la cronología
function deliver(channel, site, send, done) {
  const key = `${channel} ${site.id}`, born = Date.now();
  const attempt = async (n = 0) => {
    const age = Date.now() - born;
    try {
      if (age > MAX_ALERT_AGE) throw new Error('demasiado antiguo');
      const late = age >= 60000 ? Math.round(age / 60000) : 0;
      if (await send(late) !== false) done?.(null, late);
    } catch (e) {
      const wait = age > MAX_ALERT_AGE ? undefined : RETRY_DELAYS[n];
      console.warn(`[avisos] ${channel} de "${site.name}": ${e.message}. ${wait ? `Se reintenta en ${wait / 1000} s` : 'No se reintenta más'}`);
      if (!wait) return done?.(e);
      if (n === 0) done?.(e, 0, true); // el primer fallo se ve ya, no al rendirse
      await new Promise(r => setTimeout(r, wait));
      return attempt(n + 1);
    }
  };
  const job = (deliveries.get(key) || Promise.resolve()).then(() => attempt());
  deliveries.set(key, job);
  job.then(() => { if (deliveries.get(key) === job) deliveries.delete(key); });
}
const CHANNEL_NAMES = { discord: 'Discord', slack: 'Slack', telegram: 'Telegram', ntfy: 'ntfy' };
// Los errores de un canal pueden traer su dirección, que lleva la clave
const safeError = e => String(e?.message || e).replace(/\bhttps?:\/\/\S+/gi, '…').replace(/bot\d+:[\w-]+/g, '…').slice(0, 160);

// outage: la caída a la que pertenece el aviso, para apuntar en ella qué pasó
function notify(site, result, type, pushMessage, outage = null) {
  const withDelay = delayedMin => (delayedMin ? { ...result, delayedMin } : result);
  const record = channel => outage && ((error, late, retrying) => {
    incidentLog.log(outage, !error ? 'sent' : retrying ? 'retry' : 'lost', { channel, type, ...(late ? { late } : {}), ...(error ? { error: safeError(error) } : {}) });
    saveIncidents();
  });
  // La configuración se lee al enviar: un reintento usa ya la corregida
  const cfg = loadConfig();
  const wh = resolveWebhook(cfg, site);
  const mail = cfg.smtp.enabled && !!cfg.smtp.to;
  const devices = push && pushMessage ? push.getSubscriptionCount() : 0;
  if (outage && !wh && !mail && !devices) { incidentLog.logOnce(outage, 'nobody'); saveIncidents(); }
  if (wh) deliver('webhook', site, late => sendWebhook(loadConfig(), site, withDelay(late), type), record(CHANNEL_NAMES[wh.type] || 'webhook'));
  if (cfg.smtp.enabled) deliver('correo', site, late => sendEmail(loadConfig(), site, withDelay(late), type), record('correo'));
  if (push && pushMessage) {
    let pending, reached = 0; // solo se repite a los dispositivos que faltan
    deliver('push', site, async late => {
      const body = late ? `${pushMessage.body} (${tn('hace {0} min', late)})` : pushMessage.body;
      pending = await push.notifyAll({ ...pushMessage, body, url: '/admin' }, pending);
      reached += pending.delivered || 0;
      if (pending.length) throw new Error(`${pending.length} dispositivo(s) sin entregar`);
      if (!devices) return false;
      if (!reached) { if (outage && incidentLog.logOnce(outage, 'refused')) saveIncidents(); return false; }
    }, record('push'));
  }
}

// ─── Incidencias ──────────────────────────────────────────────────
let incidents = [];
try { incidents = JSON.parse(fs.readFileSync(INCIDENTS_FILE, 'utf8')).filter(i => i && typeof i.id === 'string' && Number(i.start)); } catch {}
function saveIncidents() {
  try { atomicWriteFileSync(INCIDENTS_FILE, JSON.stringify(incidents)); }
  catch (e) { console.warn('[incidencias] no se pudieron guardar:', e.message); }
}
// ¿En mantenimiento, de la clase que sea? Lo que falle entonces es una parada
const underMaintenance = site => !!(loadConfig().maintenanceMode || site.maintenance || inMaintenanceWindow(site));
const plannedMark = (site, result) => (result.up === false && underMaintenance(site) ? { planned: true } : {});

// ¿Se preguntará a la red antes de avisar de este fallo?
const confirms = (site, result, cfg) => confirmation.settings(cfg).on && !isMuted(site) && confirmation.eligible(site, result);

// A quien se haya suscrito, si se ha pedido que también se entere de las caídas.
// Recuerda en la incidencia que se contó, para contar también que acabó
function tellOutage(site, down, item) {
  const cfg = loadConfig();
  if (!cfg.statusPage?.subscribeOutages || cfg.statusPage.showIncidents === false || site.public === false) return;
  item.told = down;
  if (push && cfg.statusPage.subscribe === true) incidentLog.log(item, 'visitors', { down });
  saveIncidents();
  tellVisitors(tn(down ? '🔴 {0}: caído' : '🟢 {0}: recuperado', site.name), tn(down ? '{0} dejó de responder.' : '{0} vuelve a responder.', site.name), `outage-${site.id}`);
}
// La que aún no se ha contado porque se esperaba a la red
function tellPendingOutage(site) {
  const open = openOutage(site);
  if (open && !open.told) tellOutage(site, true, open);
}

const reasonOf = result => result.error || (result.statusCode ? `HTTP ${result.statusCode}` : '');
const openOutage = site => incidents.find(i => i.id === site.id && i.end === null && !i.planned);
const lastOutage = site => incidents.filter(i => i.id === site.id && !i.planned).pop();
// Lo que se calla también queda apuntado, una vez
function logOutage(site, kind, data) {
  const open = openOutage(site);
  if (open && incidentLog.logOnce(open, kind, data)) saveIncidents();
}

// Silenciado o dependiente también cuenta: el historial dice lo que pasó
function trackIncident(site, result) {
  const cfg = loadConfig();
  const quiet = underMaintenance(site);
  const after = hb.isHeartbeat(site) ? 1 : (cfg.alertAfterChecks || 2);
  const changed = incidentLog.track(incidents, { id: site.id, up: result.up, quiet, after });
  const open = result.up === false && !quiet && openOutage(site);
  // Un heartbeat repite el motivo con las horas que lleva: solo vale el primero
  if ((open && incidentLog.cause(open, reasonOf(result), !hb.isHeartbeat(site))) || changed) saveIncidents();
  if (!changed) return;
  const item = lastOutage(site);
  if (!item) return;
  if (item.end !== null) { if (item.told) tellOutage(site, false, item); }
  else if (!item.planned && !confirms(site, result, cfg)) tellOutage(site, true, item);
}

// Aviso push a los visitantes suscritos, si la suscripción está abierta
function tellVisitors(title, body, tag) {
  if (!push || loadConfig().statusPage?.subscribe !== true) return;
  push.notifyVisitors({ title, body: body.slice(0, 300), url: '/status', tag: `statusmon-${tag}` })
    .catch(e => console.warn('[visitantes] no se pudo avisar:', e.message));
}
// Solo servicios visibles en la página pública
function publicIncidents(sites, tag) {
  const names = new Map(sites.filter(s => s.public !== false && (!tag || tag === 'all' || (s.tags || []).some(t => t.toLowerCase() === tag.toLowerCase()))).map(s => [s.id, s.name]));
  return incidentLog.visible(incidents, names);
}

// Ver las de un servicio y escribirles un aviso (con sesión)
app.get('/api/incidents/:id', (req, res) => {
  res.json(incidents.filter(i => i.id === req.params.id).sort((a, b) => b.start - a.start).slice(0, 20));
});
app.put('/api/incidents/:id/:start', (req, res) => {
  if (typeof req.body?.note !== 'string') return res.status(400).json({ error: 'Falta el texto' });
  const item = incidentLog.setNote(incidents, req.params.id, Number(req.params.start), req.body.note);
  if (!item) return res.status(404).json({ error: 'Not found' });
  saveIncidents();
  res.json(item);
});

// Antes del aviso de caída: { hold: true } para esperar, o lo que añadirle
async function confirmBeforeAlert(site, result, cfg, a) {
  if (!confirms(site, result, cfg)) return { hold: false };
  const seen = a.consecutive;
  const check = await confirmation.decide({ state: a, url: site.url, minutes: confirmation.settings(cfg).minutes, verify: netVerify.verifyWithNetwork });
  // Mientras se preguntaba, otra comprobación pudo avisar o verlo recuperado
  if (a.notified || a.consecutive < seen) return { hold: true };
  if (check.hold) logOutage(site, 'held');
  if (check.kind === 'confirmed') check.note = tn('Confirmado desde la red ({0} de {1} nodos)', check.down, check.total);
  if (check.kind === 'seen_up') check.note = tn('Otros nodos sí llegan: puede ser cosa de esta conexión');
  return check;
}

async function handleAlerts(site, result) {
  trackIncident(site, result);
  if (result.up === null) return;        // heartbeat pendiente: ni caído ni recuperado
  const cfg = loadConfig();
  if (cfg.maintenanceMode) return;
  if (site.maintenance) return;          // mantenimiento general del sitio (indefinido)
  if (inMaintenanceWindow(site)) return; // per-site maintenance window
  // Silenciado: nada sale. Si se recupera entretanto, se olvida la caída
  if (isMuted(site)) {
    if (result.up === false) logOutage(site, 'muted');
    if (result.up && alertState[site.id]) {
      Object.assign(alertState[site.id], { consecutive: 0, notified: false, wasDown: false, downSince: 0, lastNotified: 0 });
      if (hb.isHeartbeat(site)) hb.setNotified(site.id, false);
      saveAlertState();
    }
    return;
  }
  if (!alertState[site.id]) alertState[site.id] = newAlertState();
  const a = alertState[site.id];
  const isHb = hb.isHeartbeat(site);
  // El aviso de un heartbeat se recuerda en disco: tras reiniciar no se repite
  // y el «recuperado» llega aunque la caída fuera anterior al arranque.
  if (isHb && hb.wasNotified(site.id)) { a.notified = true; a.wasDown = true; }
  const alertAfter = isHb ? 1 : (cfg.alertAfterChecks || 2); // el margen ya filtra retrasos

  if (!result.up) {
    a.consecutive++;
    if (!a.downSince) a.downSince = Date.now();
    const remindMs = Number(cfg.alertReminderHours) * 3600000;
    if (a.notified && remindMs > 0 && a.lastNotified && Date.now() - a.lastNotified >= remindMs) {
      a.lastNotified = Date.now();
      const still = tn('Sigue caído desde hace {0}', hb.fmtSpan(Date.now() - a.downSince));
      const reason = tnm(result.error) || `HTTP ${result.statusCode}`;
      notify(site, { ...result, error: null, detail: `${reason} · ${still}` }, 'reminder', { title: tn('🔴 {0} sigue caído', site.name), body: `${reason} · ${still}` }, openOutage(site));
    }
    // Avisado antes de guardar fechas (o desde otra versión): se cuenta desde ahora
    if (a.notified && !a.lastNotified) a.lastNotified = Date.now();
    const parent = a.consecutive >= alertAfter && !a.notified && await blockingParent(site);
    if (parent) {
      // Cae porque cae aquello de lo que depende: ya se avisa de eso. Si al
      // volver sigue mal, se cuenta de nuevo.
      a.consecutive = 0;
      logOutage(site, 'parent', { name: parent.name });
      tellPendingOutage(site);
    } else if (a.consecutive >= alertAfter && !a.notified) {
      const check = await confirmBeforeAlert(site, result, cfg, a);
      if (check.kind === 'confirmed') logOutage(site, 'confirmed', { down: check.down, total: check.total });
      if (check.kind === 'seen_up') logOutage(site, 'seen_up');
      if (!check.hold) {
        a.notified = true; a.wasDown = true; a.lastNotified = Date.now();
        if (isHb) hb.setNotified(site.id, true);
        const note = [containerNote(site), check.note].filter(Boolean).join(' · ');
        notify(site, note ? { ...result, error: null, detail: `${alertText(result)} · ${note}` } : result, 'down',
          { title: tn('🔴 {0} caído', site.name), body: [tnm(result.error) || `HTTP ${result.statusCode}`, note].filter(Boolean).join(' · ') }, openOutage(site));
        tellPendingOutage(site);
      }
    }
  } else {
    a.held = false;
    const recovered = a.wasDown && a.notified;
    a.consecutive = 0; a.notified = false; a.wasDown = false; a.downSince = 0; a.lastNotified = 0;
    if (isHb) hb.setNotified(site.id, false);
    if (recovered) {
      notify(site, result, 'up', { title: tn('🟢 {0} recuperado', site.name), body: isHb ? alertDetail(result) : tn('Respuesta: {0}ms', result.responseTime) }, lastOutage(site));
    }
  }

  // ─── SSL expiry alerts (for http/https and ssl check types) ──────
  const ssl = result.ssl;
  if (ssl && typeof ssl.daysLeft === 'number') {
    const warnDays = cfg.sslWarnDays ?? 30;
    const critDays = cfg.sslCriticalDays ?? 7;
    if (ssl.daysLeft <= critDays && !a.sslCriticalSent) {
      a.sslCriticalSent = true; a.sslWarnSent = true;
      const sslResult = { ...result, error: tn('SSL expira en {0} día(s) — CRÍTICO', ssl.daysLeft) };
      notify(site, sslResult, 'ssl_critical');
    } else if (ssl.daysLeft <= warnDays && !a.sslWarnSent) {
      a.sslWarnSent = true;
      const sslResult = { ...result, error: tn('SSL expira en {0} días', ssl.daysLeft) };
      notify(site, sslResult, 'ssl_warn');
    } else if (ssl.daysLeft > warnDays) {
      // Reset alert flags when cert is renewed
      a.sslWarnSent = false; a.sslCriticalSent = false;
    }
  }
  saveAlertState();
}

// ─── Stats ────────────────────────────────────────────────────────
// Las paradas (fallos en mantenimiento) no restan disponibilidad
const counted = list => list.filter(e => e.up || !e.planned);
function computeStats(all) {
  const entries = counted(all || []);
  if (!entries.length) return null;
  const upE = entries.filter(e=>e.up), downE = entries.filter(e=>!e.up);
  const times = upE.map(e=>e.responseTime).filter(t=>t!=null).sort((a,b)=>a-b); // los heartbeats no tienen tiempo de respuesta
  const ttfbs = upE.filter(e=>e.ttfb).map(e=>e.ttfb).sort((a,b)=>a-b);
  function pct(arr,p){if(!arr.length)return null;return arr[Math.max(0,Math.ceil(p/100*arr.length)-1)];}
  const mean = times.length?times.reduce((a,b)=>a+b,0)/times.length:null;
  const stddev = times.length>1?Math.sqrt(times.map(t=>(t-mean)**2).reduce((a,b)=>a+b,0)/times.length):0;
  const meanTtfb = ttfbs.length?Math.round(ttfbs.reduce((a,b)=>a+b,0)/ttfbs.length):null;
  const recentT = entries.slice(-10).filter(e=>e.up&&e.responseTime!=null).map(e=>e.responseTime);
  const prevT = entries.slice(-20,-10).filter(e=>e.up&&e.responseTime!=null).map(e=>e.responseTime);
  const recentAvg = recentT.length?recentT.reduce((a,b)=>a+b,0)/recentT.length:null;
  const prevAvg = prevT.length?prevT.reduce((a,b)=>a+b,0)/prevT.length:null;
  let trend='stable';
  if(recentAvg&&prevAvg){const d=recentAvg-prevAvg;if(d>prevAvg*.1)trend='degrading';else if(d<-prevAvg*.1)trend='improving';}
  let outageCount=0,longestOutage=0,tempStreak=0,currentStreak=0;
  for(const e of entries){if(!e.up){tempStreak++;if(tempStreak>longestOutage)longestOutage=tempStreak;}else{if(tempStreak>0)outageCount++;tempStreak=0;}}
  if(tempStreak>0)outageCount++;
  for(let i=entries.length-1;i>=0;i--){if(!entries[i].up)currentStreak++;else break;}
  let downMs=0; // cada caída dura hasta el registro siguiente, sea el que sea
  for(let i=0;i<all.length-1;i++)if(!all[i].up&&!all[i].planned)downMs+=all[i+1].ts-all[i].ts;
  const spanMs=entries.length>1?entries[entries.length-1].ts-entries[0].ts:0;
  const mtbf=outageCount>0?Math.round(spanMs/outageCount/60000):null;
  const now=Date.now();
  const last24h=entries.filter(e=>e.ts>now-86400000);
  const last7d=entries.filter(e=>e.ts>now-7*86400000);
  const codeDist={};entries.forEach(e=>{const c=String(e.statusCode||'ERR');codeDist[c]=(codeDist[c]||0)+1;});
  const errorTypes={};downE.forEach(e=>{const k=e.error||`HTTP ${e.statusCode}`;errorTypes[k]=(errorTypes[k]||0)+1;});
  const sizes=upE.filter(e=>e.bodySize).map(e=>e.bodySize);
  const avgSize=sizes.length?Math.round(sizes.reduce((a,b)=>a+b,0)/sizes.length):null;
  const lastGood=[...entries].reverse().find(e=>e.up&&e.stack);
  const lastSsl=[...entries].reverse().find(e=>e.ssl)?.ssl||null;
  return {
    total:entries.length,upCount:upE.length,downCount:downE.length,
    uptimePct:+(upE.length/entries.length*100).toFixed(3),
    uptime24h:last24h.length?+(last24h.filter(e=>e.up).length/last24h.length*100).toFixed(3):null,
    uptime7d:last7d.length?+(last7d.filter(e=>e.up).length/last7d.length*100).toFixed(3):null,
    mean:mean!==null?Math.round(mean):null,stddev:Math.round(stddev),meanTtfb,
    p50:pct(times,50),p75:pct(times,75),p95:pct(times,95),p99:pct(times,99),
    p50ttfb:pct(ttfbs,50),p95ttfb:pct(ttfbs,95),
    fastest:times[0]||null,slowest:times[times.length-1]||null,
    trend,recentAvg:recentAvg?Math.round(recentAvg):null,prevAvg:prevAvg?Math.round(prevAvg):null,
    currentOutageStreak:currentStreak,longestOutageStreak:longestOutage,
    outageCount,mtbf,totalDowntime:Math.round(downMs/60000),
    codeDist,errorTypes,avgSize,
    lastStack:lastGood?.stack||null,lastSsl,
    firstCheck:entries[0].ts,lastCheck:entries[entries.length-1].ts,
  };
}

// Para la página pública: recalcular 7 días de cada servicio en cada visita es caro
const _statsCache = new WeakMap(); // historial → { len, at, stats }
function publicStats(id) {
  const h = history[id];
  if (!h) return null;
  const c = _statsCache.get(h);
  if (c && c.len === h.length && Date.now() - c.at < 30000) return c.stats;
  const stats = computeStats(h);
  _statsCache.set(h, { len: h.length, at: Date.now(), stats });
  return stats;
}

// ─── NAS stats ────────────────────────────────────────────────────

// ─── NAS stats — async with cache ────────────────────────────────
let nasCache = { data: {}, ts: 0 };
let nasRefreshTimer = null;

// ─── Dependencias entre servicios ─────────────────────────────────
// Devuelve aquello de lo que depende el sitio si también está caído
async function blockingParent(site) {
  if (!site.dependsOn) return null;
  const parent = loadSites().sites.find(s => s.id === site.dependsOn);
  if (!parent || parent.paused) return null;
  if (status[parent.id]?.up === false) return parent;
  if (hb.isHeartbeat(parent)) return null;
  // Puede que aún no le haya tocado comprobarse: se mira ahora
  return (await checkSiteResilient(parent)).up ? null : parent;
}

// Que el elegido exista y no se cierre un círculo
function validParent(sites, id, parentId) {
  const seen = new Set([id]);
  for (let next = parentId; next; next = sites.find(s => s.id === next)?.dependsOn) {
    if (seen.has(next) || !sites.some(s => s.id === next)) return false;
    seen.add(next);
  }
  return true;
}

// ─── Disco, memoria y CPU del servidor ────────────────────────────
async function checkHost() {
  const cfg = loadConfig();
  const ha = cfg.hostAlerts || {};
  if (!ha.enabled) { hostAlerts.reset(); return; }
  if (cfg.maintenanceMode) return;
  const values = hostAlerts.readings(await refreshNasStats(), ['/', DATA_DIR]);
  for (const ev of hostAlerts.evaluate(ha, values, id => !!alertState[id]?.notified)) {
    const a = alertState[ev.id] || (alertState[ev.id] = newAlertState());
    a.notified = a.wasDown = ev.type === 'host_warn';
    if (ev.silent) continue; // se dejó de vigilar esa medida
    const site = { id: ev.id, name: tn('Servidor'), url: cfg.publicUrl || require('os').hostname() };
    const text = tnm(ev.text);
    notify(site, { up: ev.type === 'host_ok', detail: text }, ev.type, { title: `${ALERT_LABELS[ev.type][0]} ${site.name}`, body: text });
  }
  saveAlertState();
}

// ─── Lo que StatusVerse recuerda de sí mismo ────────────────────────
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {}; } catch { return {}; }
}
function saveState(patch) {
  try { atomicWriteFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...patch })); }
  catch (e) { console.warn('[estado] no se pudo guardar:', e.message); }
}

// ─── Resumen semanal ──────────────────────────────────────────────
function sendReport(cfg = loadConfig()) {
  const { sites } = loadSites();
  const merged = Object.fromEntries(sites.map(s => [s.id, { ...status[s.id], domain: domainInfo(s) }]));
  const text = weekly.build({ sites, daily: dailyStats, status: merged, today: dayOf(Date.now()), warnDays: cfg.sslWarnDays ?? 30, t: tn, locale: i18n.info(notifyLang()).locale });
  const site = { id: 'report', name: tn('Tu semana'), url: cfg.publicUrl || require('os').hostname() };
  notify(site, { up: true, detail: text }, 'report', { title: tn('📊 Resumen semanal'), body: text.split('\n').slice(1, 3).join(' · ') });
  return text;
}
// El del mes pasado; null si no hay datos de él
function sendMonthlyReport(cfg = loadConfig()) {
  const month = monthly.shift(dayOf(Date.now()).slice(0, 7), 1);
  const report = monthlyReport(loadSites().sites, month, { everything: true });
  if (report.month !== month || !report.services.length) return null;
  const base = publicBase(cfg.publicUrl);
  const text = weekly.monthText(report, { t: tn, locale: i18n.info(notifyLang()).locale, link: base ? `${base}/informe?month=${month}` : null });
  const site = { id: 'report', name: tn('Tu mes'), url: cfg.publicUrl || require('os').hostname() };
  notify(site, { up: true, detail: text }, 'report_month', { title: tn('📊 Resumen mensual'), body: text.split('\n').slice(1, 3).join(' · ') });
  return text;
}
// Si a la hora elegida estaba apagado, sale en cuanto arranque ese mismo día
function checkReport() {
  const cfg = loadConfig();
  const r = cfg.report || {};
  const now = Date.now(), today = dayOf(now);
  const clock = maintenance.wallClock(now, maintenanceZone(cfg));
  // El mensual sale el día 1; si estaba apagado, el 2 o el 3
  const month = today.slice(0, 7);
  const due = Number(today.slice(8)) <= 3 && clock.hour >= Number(r.hour ?? 9);
  if (due && r.monthly !== false && loadState().lastMonthly !== month) {
    saveState({ lastMonthly: month });
    sendMonthlyReport(cfg);
  }
  if (due) autoSendClients(monthly.shift(month, 1)).catch(e => console.warn('[informes]', e.message));
  if (!r.enabled) return;
  if (clock.weekday !== Number(r.day) || clock.hour < Number(r.hour) || loadState().lastReport === today) return;
  saveState({ lastReport: today });
  sendReport(cfg);
}

// ─── Versión nueva ────────────────────────────────────────────────
const inContainer = () => fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv');
// Instalar sola exige poder comprobar la firma y que algo la vuelva a arrancar
const RELEASE_KEY = (() => { try { return fs.readFileSync(path.join(__dirname, 'release-key.pub'), 'utf8'); } catch { return null; } })();
const autoBlocker = () => (!RELEASE_KEY ? 'Esta versión no lleva la clave para comprobar la firma'
  : !inContainer() && !process.env.AUTO_RESTART ? 'Solo en Docker: al terminar hace falta que algo vuelva a arrancar la app'
    : null);
const autoHour = cfg => Math.min(23, Math.max(0, Math.trunc(Number(cfg.autoUpdateHour ?? 4)) || 0));
const isMajor = version => boot.major(version) !== boot.major(boot.IMAGE_VERSION);

function notifyUpdate(type, title, text) {
  const cfg = loadConfig();
  const site = { id: 'update', name: 'StatusVerse', url: cfg.publicUrl || require('os').hostname() };
  notify(site, { up: type !== 'update_fail', detail: text }, type, { title, body: text.split('\n')[0] });
}

async function checkVersion({ force = false } = {}) {
  const cfg = loadConfig();
  if (!force && (cfg.updateCheck === false || !updates.due(loadState().versionCheckedAt))) return;
  if (force) publishedCheckedAt = 0;
  const releases = await getPublishedReleases();
  if (publishedFailed || !releases.length) return false; // sin conexión: se vuelve a intentar
  const latest = updates.newest(releases, APP_VERSION);
  const { versionNotified } = loadState();
  saveState({ versionCheckedAt: Date.now(), latestVersion: latest && { version: latest.version, date: latest.date, title: latest.title, changelog: latest.changelog, downloadUrl: latest.downloadUrl, signed: !!latest.sigUrl } });
  if (!latest || latest.version === versionNotified || cfg.updateCheck === false) return true;
  const devices = push ? push.getSubscriptionCount() : 0;
  if (!resolveWebhook(cfg, {}) && !cfg.smtp?.enabled && !devices) return true; // saldrá cuando haya un canal
  saveState({ versionNotified: latest.version });
  const text = [
    tn('Hay una versión nueva: v{0} (tienes la v{1}).', latest.version, APP_VERSION),
    latest.changelog ? tn('Novedades: {0}', latest.changelog) : '',
    isMajor(latest.version) ? tn('Es una versión mayor: se actualiza cambiando la imagen del contenedor.')
      : cfg.autoUpdate && !autoBlocker() ? tn('Se instalará sola a las {0}:00, cuando esté firmada.', autoHour(cfg))
        : tn('Se actualiza desde Ajustes → Sistema o cambiando la imagen del contenedor.'),
  ].filter(Boolean).join('\n');
  notifyUpdate('update', tn('⬆️ StatusVerse v{0} disponible', latest.version), text);
  return true;
}

app.get('/api/update/status', requireAuth, (req, res) => {
  const state = loadState();
  // Tras actualizar, lo guardado puede ser ya lo que está corriendo
  const latest = state.latestVersion && updates.compare(state.latestVersion.version, APP_VERSION) > 0 ? state.latestVersion : null;
  res.json({
    current: APP_VERSION,
    latest: latest && { ...latest, major: isMajor(latest.version) },
    checkedAt: state.versionCheckedAt || null,
    image: inContainer() ? boot.IMAGE_VERSION : null,
    fromVolume: boot.running !== 'image',
    previous: installer.previous(),
    autoBlocker: autoBlocker(),
    // Solo en instalaciones actualizadas con un ZIP antes de que se guardaran en /data
    imageBehind: inContainer() && boot.running === 'image' && updates.compare(boot.IMAGE_VERSION, APP_VERSION) < 0 ? boot.IMAGE_VERSION : null,
  });
});
app.post('/api/update/check', requireAuth, async (req, res) => {
  if (!await checkVersion({ force: true })) return res.status(502).json({ error: 'No se pudo consultar GitHub' });
  res.json({ ok: true });
});

// ─── Vigilante externo ────────────────────────────────────────────
// StatusVerse no puede avisar de su propia caída: llama cada pocos minutos a otro
// sitio, y es ese el que avisa si dejan de llegar las llamadas
let _lastTick = Date.now();
let watchdogLast = null;
let _watchdogAt = 0;
function callUrl(url) {
  return new Promise(done => {
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return done({ ok: false, error: 'Solo http o https' });
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.get({ hostname: bareHost(u.hostname), port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, timeout: 10000, headers: { 'User-Agent': 'StatusMon' }, ...(u.username ? { auth: `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}` } : {}) }, res => {
        res.resume();
        done(res.statusCode < 400 ? { ok: true } : { ok: false, error: `HTTP ${res.statusCode}` });
      });
      req.on('timeout', () => req.destroy(new Error('Timeout')));
      req.on('error', e => done({ ok: false, error: e.message }));
    } catch { done({ ok: false, error: 'Dirección no válida' }); }
  });
}
async function beatWatchdog(force = false) {
  const { url, minutes } = loadConfig().watchdog || {};
  if (!url) { watchdogLast = null; return null; }
  if (!force && Date.now() - _watchdogAt < Math.max(1, Number(minutes) || 5) * 60000 - 5000) return watchdogLast;
  // Si las comprobaciones se han parado, mejor que el vigilante lo note
  if (Date.now() - _lastTick > 60000) return watchdogLast;
  _watchdogAt = Date.now();
  watchdogLast = { ...await callUrl(url), ts: Date.now() };
  if (!watchdogLast.ok) console.warn('[vigilante] no se pudo llamar:', watchdogLast.error);
  return watchdogLast;
}

// ─── Caducidad de dominios ────────────────────────────────────────
let domainCache = null;
const domainStore = () => domainCache || (domainCache = loadState().domains || {});
function domainInfo(site) {
  const name = site.checkDomain && !hb.isHeartbeat(site) ? domains.registrable(site.url) : null;
  if (!name) return null;
  const c = domainStore()[name];
  if (!c) return { name };
  return c.expiry ? { name, expiry: c.expiry, daysLeft: Math.floor((c.expiry - Date.now()) / 86400000) } : { name, error: c.error };
}
let _domainRun = null;
function checkDomains() {
  _domainRun = _domainRun || (async () => {
    const { sites } = loadSites();
    for (const site of sites.filter(s => !s.paused)) {
      const info = domainInfo(site);
      if (!info) continue;
      // El dato cambia poco: una consulta al día por dominio
      if (!(Date.now() - (domainStore()[info.name]?.checkedAt || 0) < 86400000)) {
        const found = await domains.lookup(info.name);
        const prev = domainStore()[info.name];
        // Un fallo pasajero no borra la fecha que ya se sabía
        domainStore()[info.name] = { ...(found.expiry ? found : prev?.expiry ? { expiry: prev.expiry } : found), checkedAt: Date.now() };
        saveState({ domains: domainStore() });
      }
      alertDomain(site);
    }
  })().finally(() => { _domainRun = null; });
  return _domainRun;
}
function alertDomain(site) {
  const cfg = loadConfig(), info = domainInfo(site);
  if (typeof info?.daysLeft !== 'number') return;
  if (cfg.maintenanceMode || site.maintenance || isMuted(site) || inMaintenanceWindow(site)) return;
  const a = alertState[site.id] || (alertState[site.id] = newAlertState());
  const warnDays = cfg.sslWarnDays ?? 30, critDays = cfg.sslCriticalDays ?? 7;
  const text = tn('El dominio {0} caduca en {1} día(s)', info.name, info.daysLeft);
  const send = type => notify(site, { up: true, detail: text }, type, { title: `${ALERT_LABELS[type][0]} ${site.name}`, body: text });
  if (info.daysLeft <= critDays && !a.domainCriticalSent) {
    a.domainCriticalSent = true; a.domainWarnSent = true;
    send('domain_critical');
  } else if (info.daysLeft <= warnDays && !a.domainWarnSent) {
    a.domainWarnSent = true;
    send('domain_warn');
  } else if (info.daysLeft > warnDays) {
    a.domainWarnSent = false; a.domainCriticalSent = false; // renovado
  }
  saveAlertState();
}

function readCpuTick() {
  try {
    const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0];
    const parts = line.split(/\s+/).slice(1).map(Number);
    return { idle: parts[3] + (parts[4] || 0), total: parts.reduce((a,b) => a+b, 0) };
  } catch { return null; }
}

async function refreshNasStats() {
  const stats = {};
  // RAM
  try {
    const mem = fs.readFileSync('/proc/meminfo', 'utf8');
    const get = k => { const m = mem.match(new RegExp(k + ':\\s+(\\d+)')); return m ? parseInt(m[1]) * 1024 : 0; };
    const total = get('MemTotal'), available = get('MemAvailable') || get('MemFree'), used = total - available;
    stats.ram = { total, used, free: available, usedPct: +(used / total * 100).toFixed(1) };
  } catch {}
  // CPU — async two-sample, no blocking loop
  try {
    const c1 = readCpuTick();
    if (c1) {
      await new Promise(r => setTimeout(r, 500)); // async wait, doesn't block event loop
      const c2 = readCpuTick();
      if (c2) {
        const dT = c2.total - c1.total, dI = c2.idle - c1.idle;
        stats.cpu = { usedPct: dT > 0 ? +((1 - dI / dT) * 100).toFixed(1) : 0 };
      }
    }
  } catch {}
  // Load avg + cores
  try {
    const la = fs.readFileSync('/proc/loadavg', 'utf8').split(' ');
    const cpuinfo = fs.readFileSync('/proc/cpuinfo', 'utf8');
    stats.load = { avg1: parseFloat(la[0]), avg5: parseFloat(la[1]), avg15: parseFloat(la[2]), cores: (cpuinfo.match(/^processor/gm) || []).length };
  } catch {}
  // Disk
  try {
    const df = execSync('df -B1 / 2>/dev/null || df -k /', { timeout: 2000 }).toString();
    stats.disks = df.trim().split('\n').slice(1).map(l => {
      const p = l.trim().split(/\s+/);
      if (p.length < 6) return null;
      const f = p[1] < 1e9 ? 1024 : 1;
      return { mount: p[5], total: p[1]*f, used: p[2]*f, free: p[3]*f, usedPct: +(p[2]/(p[1]||1)*100).toFixed(1) };
    }).filter(Boolean);
  } catch {}
  // Temperature
  try {
    const base = '/sys/class/thermal'; const temps = [];
    if (fs.existsSync(base)) {
      for (const z of fs.readdirSync(base).filter(d => d.startsWith('thermal_zone')).slice(0, 4)) {
        try {
          const t = parseInt(fs.readFileSync(`${base}/${z}/temp`, 'utf8').trim());
          const type = fs.readFileSync(`${base}/${z}/type`, 'utf8').trim();
          if (t > 0) temps.push({ label: type, celsius: +(t / 1000).toFixed(1) });
        } catch {}
      }
    }
    if (temps.length) stats.temps = temps;
  } catch {}
  stats.ts = Date.now();
  nasCache = { data: stats, ts: Date.now() };
  return stats;
}

function getNasStats() {
  return nasCache.data;
}

function scheduleNasRefresh() {
  if (nasRefreshTimer) clearInterval(nasRefreshTimer);
  const cfg = loadConfig();
  const sec = cfg.nasRefreshInterval || 30;
  if (sec <= 0) return;
  refreshNasStats(); // immediate first refresh
  nasRefreshTimer = setInterval(refreshNasStats, sec * 1000);
  console.log(`NAS refresh interval: ${sec}s`);
}


// ─── Host Metrics ─────────────────────────────────────────────────
let metricsReader = null;
try { metricsReader = require('./metrics/reader'); } catch {}

function loadMetricsHistory() {
  if (!fs.existsSync(METRICS_FILE)) return [];
  try {
    const txt = fs.readFileSync(METRICS_FILE, 'utf8');
    if (!txt.trim()) throw new Error('metrics.json is empty');
    return JSON.parse(txt);
  } catch (e) {
    console.error(`[data] metrics.json unreadable (${e.message}); attempting recovery`);
    preserveCorrupt(METRICS_FILE);
    const rec = recoverFromBackup('metrics.json');
    if (rec && Array.isArray(rec.data)) {
      console.error(`[data] recovered metrics.json from backup ${rec.from}`);
      return rec.data;
    }
    return [];
  }
}

let metricsHistory = loadMetricsHistory();
let metricsCurrent = metricsHistory.length ? metricsHistory[metricsHistory.length - 1] : null;
let _prevMetricsSnapshot = null;
let _metricsTimer = null;

async function collectMetrics() {
  if (!metricsReader) return;
  try {
    const snap = metricsReader.takeSnapshot();
    if (_prevMetricsSnapshot) {
      const m = metricsReader.computeMetrics(_prevMetricsSnapshot, snap);
      if (m) {
        metricsCurrent = m;
        metricsHistory.push(m);
        const maxM = loadConfig().metricsMaxHistory || 1440;
        if (metricsHistory.length > maxM) metricsHistory = metricsHistory.slice(-maxM);
      }
    }
    _prevMetricsSnapshot = snap;
  } catch { /* /host/proc not mounted — silent fail */ }
}

function scheduleMetrics() {
  if (_metricsTimer) clearInterval(_metricsTimer);
  if (!metricsReader) return;
  const cfg = loadConfig();
  const sec = cfg.metricsInterval || 60;
  if (sec <= 0) return;
  collectMetrics(); // prime the snapshot; no rates on first call
  _metricsTimer = setInterval(collectMetrics, sec * 1000);
  console.log(`Metrics interval: ${sec}s`);
}

// ─── Auto backup scheduler ────────────────────────────────────────
let _autoBackupTimer = null;
function scheduleAutoBackup() {
  if (_autoBackupTimer) { clearInterval(_autoBackupTimer); _autoBackupTimer = null; }
  const cfg = loadConfig();
  const days = cfg.autoBackupInterval || 0;
  if (days <= 0) return;
  // Se mira cada hora si toca, según la fecha del último: un temporizador de varias
  // semanas desborda setInterval, y además volvía a empezar en cada reinicio.
  _autoBackupTimer = setInterval(() => {
    try {
      const last = Math.max(0, ...backupDirs().filter(d => d.startsWith('backup-auto-')).map(backupTime));
      if (Date.now() - last < days * 86400 * 1000) return;
      const b = createBackup('auto');
      console.log(`Auto backup: ${b.name} (${b.files} files)`);
    } catch(e) { console.warn('Auto backup failed:', e.message); }
  }, 60 * 60 * 1000);
  console.log(`Auto backup interval: ${days}d`);
}

// ─── Safety flush scheduler ───────────────────────────────────────
// History/metrics live in memory and (depending on historyFlushMode) may only
// be persisted on graceful shutdown. A power loss never reaches that path, so
// this periodically force-writes them to disk to bound how much can be lost.
let _safetyFlushTimer = null;
function scheduleSafetyFlush() {
  if (_safetyFlushTimer) { clearInterval(_safetyFlushTimer); _safetyFlushTimer = null; }
  const cfg = loadConfig();
  const hours = cfg.safetyFlushHours || 0;
  if (hours <= 0) return;
  const ms = hours * 3600 * 1000;
  _safetyFlushTimer = setInterval(() => {
    try {
      flushHistoryNow();
      if (metricsHistory.length > 0) atomicWriteFileSync(METRICS_FILE, JSON.stringify(metricsHistory));
      console.log(`Safety flush: history + ${metricsHistory.length} metrics written to disk`);
    } catch(e) { console.warn('Safety flush failed:', e.message); }
  }, ms);
  console.log(`Safety flush interval: ${hours}h`);
}

// ─── State ────────────────────────────────────────────────────────
let status = {};
let history = loadHistory();
dailyStats = loadDaily(history);
let checkTimer = null;

function scheduleChecks() {
  if (checkTimer) clearInterval(checkTimer);
  // Tick every 5 s; per-site intervals decide when each site is actually checked
  checkTimer = setInterval(runChecks, 5000);
  console.log(`Check scheduler active (5 s tick, global interval ${loadConfig().checkInterval}s)`);
}

// Per-site last-checked timestamps (in-memory)
const _lastCheckedAt = {};

// ─── Anomaly detection ────────────────────────────────────────────
function detectAnomaly(hist) {
  // Need at least 30 successful checks to establish baseline
  const recent = (hist || []).slice(-288).filter(e => e.up && e.responseTime > 0);
  if (recent.length < 30) return null;
  const times = recent.map(e => e.responseTime);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const variance = times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length;
  const stddev = Math.sqrt(variance);
  // Only flag if stddev is meaningful (not all identical values)
  if (stddev < 10) return null;
  const latest = times[times.length - 1];
  const zScore = (latest - mean) / stddev;
  if (zScore > 2.5) {
    return { mean: Math.round(mean), stddev: Math.round(stddev), current: latest, zScore: zScore.toFixed(1) };
  }
  return null;
}

// ─── Maintenance windows helper ────────────────────────────────────
// Declaración (no const): el resumen diario la usa al arrancar, antes de esta línea
function maintenanceZone(cfg) { return maintenance.zoneOr(cfg.timezone); }
function inMaintenanceWindow(site) {
  return maintenance.isActive(site.maintenanceWindows, maintenanceZone(loadConfig()))
    || announcements.covers(notices, site.id);
}

// ─── Heartbeats: estado, historial y avisos ───────────────────────
// El historial guarda un registro por señal recibida y uno al dar la tarea por
// caída, no uno por comprobación: así el uptime es «ejecuciones correctas».
const HEARTBEAT_EVAL_MS = 60000;

function setHeartbeatStatus(site, result, ts) {
  status[site.id] = { ...result, lastCheck: ts, name: site.name, url: site.url, id: site.id, paused: !!site.paused, maintenance: !!site.maintenance };
}
const fmtBytesEs = n => { const units = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; } return `${n.toLocaleString('es', { maximumFractionDigits: 1 })} ${units[i]}`; };
// Una copia de menos de la mitad de lo habitual suele ser una copia rota
function tooSmall(site, size) {
  if (!site.sizeAlert) return null;
  const sizes = (history[site.id] || []).filter(e => e.up && typeof e.size === 'number').slice(-10).map(e => e.size).sort((a, b) => a - b);
  if (sizes.length < 3) return null;
  const usual = sizes[Math.floor(sizes.length / 2)];
  return size < usual / 2 ? `La copia pesa ${fmtBytesEs(size)}; lo habitual es ${fmtBytesEs(usual)}` : null;
}

function recordHeartbeat(site, result, ts, extra = {}) {
  if (!history[site.id]) history[site.id] = [];
  const mark = plannedMark(site, result);
  daily.record(dailyStats, site.id, dayOf(ts), result.up, null, mark.planned);
  history[site.id].push({ ...mark, ts, up: result.up, responseTime: null, ttfb: null, statusCode: null, error: result.error, bodySize: null, stack: null, ssl: null, redirects: null,
    ...(typeof extra.size === 'number' ? { size: extra.size } : {}), ...(typeof extra.duration === 'number' ? { duration: extra.duration } : {}) });
  const maxH = loadConfig().maxHistory || 500;
  if (history[site.id].length > maxH) history[site.id] = history[site.id].slice(-maxH);
  markHistoryDirty();
}
async function runHeartbeat(site) {
  const ts = Date.now();
  const result = hb.evaluate(site, ts);
  const last = (history[site.id] || []).slice(-1)[0];
  if (result.up === false && (!last || last.up)) recordHeartbeat(site, result, ts);
  if (result.up === false) daily.markDown(dailyStats, site.id, dayOf(ts), underMaintenance(site));
  setHeartbeatStatus(site, result, ts);
  await handleAlerts(site, result);
}

// Varias comprobaciones a la vez: un servicio lento no retrasa a los demás
const MAX_PARALLEL_CHECKS = 25;
const _checking = new Set();   // sitios con una comprobación en marcha
let _activeChecks = 0;
const _checkQueue = [];
async function withCheckSlot(fn) {
  if (_activeChecks >= MAX_PARALLEL_CHECKS) await new Promise(r => _checkQueue.push(r));
  else _activeChecks++;
  try { return await fn(); }
  finally { const next = _checkQueue.shift(); if (next) next(); else _activeChecks--; }
}

// force: «comprobar todo», sin esperar a que a cada sitio le toque
function runChecks({ force = false } = {}) {
  const cfg = loadConfig();
  const { sites } = loadSites();
  const now = Date.now();
  _lastTick = now;
  const jobs = [];
  for (const site of sites) {
    if (site.paused || _checking.has(site.id)) continue;
    const isHb = hb.isHeartbeat(site);
    // En un heartbeat, checkInterval es cada cuánto se espera el ping, no cada
    // cuánto se mira: se evalúa cada minuto para avisar en cuanto vence el plazo.
    const siteMs = isHb ? HEARTBEAT_EVAL_MS : (site.checkInterval || cfg.checkInterval || 60) * 1000;
    if (!force && now - (_lastCheckedAt[site.id] || 0) < siteMs) continue;
    _lastCheckedAt[site.id] = now;
    _checking.add(site.id);
    const job = isHb ? runHeartbeat(site) : withCheckSlot(() => runSiteCheck(site));
    jobs.push(job
      // Un sitio problemático nunca debe abortar el resto del ciclo de checks
      .catch(e => console.error(`[runChecks] error en "${site.name || site.id}" (${site.url}):`, (e && e.message) || e))
      .finally(() => _checking.delete(site.id)));
  }
  return Promise.all(jobs);
}

async function runSiteCheck(site) {
  const result = await checkSiteResilient(site);
  // Mientras se comprobaba pudieron borrarlo o pausarlo
  const current = loadSites().sites.find(s => s.id === site.id);
  if (!current || current.paused) return;
  const ts = Date.now();
  recordEntry(site.id, { ts, up: result.up, responseTime: result.responseTime, ttfb: result.ttfb, statusCode: result.statusCode, error: result.error, bodySize: result.bodySize, stack: result.stack, ssl: result.ssl, redirects: result.redirects || null, ...plannedMark(current, result) });
  markHistoryDirty();
  const anomaly = detectAnomaly(history[site.id]);
  status[site.id] = { ...result, lastCheck: ts, name: current.name, url: current.url, id: site.id, paused: false, maintenance: !!current.maintenance || inMaintenanceWindow(current), degraded: !!anomaly, anomaly };
  await handleAlerts(current, result);
  // Auto-diagnose on first down detection
  if (!result.up && (!diagCache[site.id] || diagCache[site.id].ts < Date.now() - 300000)) {
    if (!diagRunning.has(site.id)) {
      diagRunning.add(site.id);
      runDiagnostic(current.url).then(d => { diagCache[site.id] = d; }).catch(() => {}).finally(() => diagRunning.delete(site.id));
    }
  }
  // History saved lazily via markHistoryDirty — only when changed
}

// ─── API ──────────────────────────────────────────────────────────

// Config
app.get('/api/config', (req, res) => {
  res.json(configForPanel(loadConfig()));
});
// Lo que ve el panel: sin la contraseña del correo ni el hash de acceso
function configForPanel(cfg) {
  const { passwordHash, totp, ...auth } = cfg.auth || {};
  return {
    ...cfg, auth, smtp: { ...cfg.smtp, pass: cfg.smtp?.pass ? PASS_PLACEHOLDER : '' },
    cosmos: { ...cfg.cosmos, token: cfg.cosmos?.token ? PASS_PLACEHOLDER : '' },
    serverTimezone: maintenance.serverZone(),
  };
}
app.put('/api/config', (req, res) => {
  const current = loadConfig();
  // La contraseña de acceso solo se cambia en /api/auth/password
  const updated = { ...current, ...req.body, auth: current.auth };
  delete updated.serverTimezone; // solo informativo
  updated.apiToken = current.apiToken; // se crea y se quita en su propia ruta
  if (updated.timezone && !maintenance.isZone(updated.timezone)) return res.status(400).json({ error: 'Zona horaria no válida' });
  if (updated.language && !i18n.list().some(l => l.code === updated.language)) return res.status(400).json({ error: 'Idioma no disponible' });
  // Preserve existing password if frontend sends placeholder
  if (updated.smtp?.pass === PASS_PLACEHOLDER) {
    updated.smtp.pass = current.smtp?.pass || '';
  }
  let cosmosChanged = false;
  if (req.body.cosmos !== undefined) {
    const next = req.body.cosmos || {}, prev = current.cosmos || {};
    let url = '';
    try { if (next.url) url = cosmos.origin(String(next.url).trim()); }
    catch { return res.status(400).json({ error: 'Dirección de Cosmos no válida' }); }
    const kept = next.token === PASS_PLACEHOLDER;
    // La clave guardada es de esa dirección: no se manda a otra
    if (kept && prev.token && url !== prev.url) return res.status(400).json({ error: 'Si cambias la dirección de Cosmos, vuelve a pegar la clave' });
    const token = kept ? prev.token || '' : String(next.token || '').trim();
    if (token && !/^cosmos_[\x21-\x7e]+$/.test(token)) return res.status(400).json({ error: 'La clave de Cosmos empieza por cosmos_' });
    const ignore = (Array.isArray(next.ignore) ? next.ignore : []).map(n => String(n).trim()).filter(Boolean).slice(0, 200);
    updated.cosmos = { url, token, watch: !!next.watch, ignore };
    cosmosChanged = url !== prev.url || token !== prev.token || !!next.watch !== !!prev.watch;
  }
  saveConfig(updated);
  if (cosmosChanged) {
    resetCosmos(req.body.cosmos.url !== current.cosmos?.url);
    checkCosmos().catch(e => console.warn('[cosmos]', e.message));
  }
  // Reschedule if interval changed
  if (req.body.checkInterval && req.body.checkInterval !== current.checkInterval) scheduleChecks();
  if (req.body.nasRefreshInterval !== undefined && req.body.nasRefreshInterval !== current.nasRefreshInterval) scheduleNasRefresh();
  if (req.body.metricsInterval !== undefined && req.body.metricsInterval !== current.metricsInterval) scheduleMetrics();
  if (req.body.autoBackupInterval !== undefined && req.body.autoBackupInterval !== current.autoBackupInterval) scheduleAutoBackup();
  if (req.body.safetyFlushHours !== undefined && req.body.safetyFlushHours !== current.safetyFlushHours) scheduleSafetyFlush();
  if (req.body.watchdog !== undefined && updated.watchdog?.url !== current.watchdog?.url) beatWatchdog(true).catch(() => {});
  if (req.body.hostAlerts !== undefined) { hostAlerts.reset(); checkHost().catch(() => {}); }
  // Re-init network if network config changed
  if (req.body.network !== undefined) {
    const wasEnabled = current.network?.enabled;
    const nowEnabled = updated.network?.enabled;
    const { nodeUrl, isBootstrap, extraBootstraps } = updated.network || {};
    const changed = JSON.stringify([nodeUrl, isBootstrap, extraBootstraps])
      !== JSON.stringify([current.network?.nodeUrl, current.network?.isBootstrap, current.network?.extraBootstraps]);
    if (nowEnabled && !wasEnabled) initNetwork();
    else if (!nowEnabled && wasEnabled) netHeartbeat.stop();
    else if (nowEnabled && changed) netHeartbeat.start(); // darse a conocer con los datos nuevos
  }
  res.json({ ok: true, config: configForPanel(updated) });
});

// Status
app.get('/api/status', (req, res) => {
  const cfg = loadConfig();
  const { sites } = loadSites();
  const out = { ...status };
  sites.forEach(s => {
    const domain = domainInfo(s);
    if (domain && out[s.id]) out[s.id] = { ...out[s.id], domain };
    if (s.dependsOn && out[s.id]?.up === false && out[s.dependsOn]?.up === false) {
      out[s.id] = { ...out[s.id], blockedBy: sites.find(p => p.id === s.dependsOn)?.name };
    }
  });
  res.json({ status: out, checkedAt: Date.now(), interval: cfg.checkInterval * 1000, maintenanceMode: cfg.maintenanceMode });
});

// Public status (no sensitive data)
// Lo que se publica de una dirección: nada, salvo que se pida; y aun entonces,
// sin usuario, contraseña ni parámetros
function publicAddress(site, show) {
  if (!show || hb.isHeartbeat(site)) return null;
  try {
    const u = new URL(site.url);
    u.username = ''; u.password = ''; u.search = ''; u.hash = '';
    return u.href.replace(/\/$/, '');
  } catch { return null; }
}

function upcomingMaintenance(sites, zone, now = Date.now()) {
  return sites.flatMap(s =>
    // Solo la próxima de cada servicio: una ventana diaria no repite la línea
    maintenance.occurrences(s.maintenanceWindows, zone, now).slice(0, 1).map(o => ({ site: s.name, ...o }))
  ).sort((a, b) => a.start - b.start).slice(0, 20);
}

app.get('/api/status/public', (req, res) => {
  const tag = req.query.tag || null;
  const { sites } = loadSites();
  const pub = {};
  const today = dayOf(Date.now());
  const showUrl = loadConfig().statusPage?.showUrl === true;
  Object.entries(status).forEach(([id, s]) => {
    const site = sites.find(si => si.id === id);
    if (!site) return;
    if (site.public === false) return; // private site: never shown publicly
    if (tag && tag !== 'all' && !(site.tags || []).some(t => t.toLowerCase() === tag.toLowerCase())) return;
    const st = publicStats(id);
    pub[id] = {
      kind: siteKind(site), up: s.up, pending: !!s.pending, name: s.name, url: publicAddress(site, showUrl), lastCheck: s.lastCheck,
      ...(hb.isHeartbeat(site) ? { type: 'heartbeat', lastPing: s.lastPing || null } : {}),
      statusCode: s.statusCode, tags: site.tags || [],
      maintenance: !!site.maintenance || inMaintenanceWindow(site),
      uptimePct: st?.uptime24h ?? st?.uptimePct ?? null,
      meanResponseTime: st?.mean ?? null,
      lastOutage: st?.currentOutageStreak > 0 ? s.lastCheck : null,
      days: daily.lastDays(dailyStats, id, today),
      // Last 40 checks for sparkline (up/down only, no sensitive data)
      recentChecks: (history[id] || []).slice(-40).map(e => ({ up: e.up, ts: e.ts })),
    };
  });
  const cfg = loadConfig();
  // Ocultar en la página pública también quita el dato de la respuesta
  const { showUptime, showTtfb, showIncidents } = cfg.statusPage || {};
  if (showIncidents !== false) Object.entries(pub).forEach(([id, s]) => {
    const open = s.up === false && incidents.find(i => i.id === id && i.end === null && !i.planned);
    if (open) s.incident = { since: open.start, note: open.note || null };
  });
  Object.values(pub).forEach(s => {
    if (showUptime === false) {
      s.uptimePct = null;
      // Sin porcentajes: solo sin incidencias, con ellas o caído
      s.days = s.days.map(d => d == null ? null : d === 100 ? 100 : d >= 95 ? 99 : 0);
    }
    if (showTtfb === false) s.meanResponseTime = null;
  });
  // Mantenimientos en curso o en las próximas 48 h, como instantes: cada
  // visitante los ve en su hora
  const maintenances = upcomingMaintenance(sites.filter(s => s.public !== false && !s.paused), maintenanceZone(cfg));
  // Available tags for filter UI (sin las de sitios ocultos)
  const allTags = [...new Set(sites.filter(s => s.public !== false).flatMap(s => s.tags || []))];
  // Orden elegido a mano: solo con los identificadores de lo que se publica
  const { sort, order, downFirst } = cfg.statusPage || {};
  const manual = sort === 'manual' && Array.isArray(order)
    ? { order: order.filter(id => Object.hasOwn(pub, id)), downFirst: downFirst !== false } : null;
  res.json({ status: pub, checkedAt: Date.now(), maintenanceMode: cfg.maintenanceMode, allTags, maintenances, today, sort: manual,
    announcements: publicNotices(sites, tag), subscribe: !!push && cfg.statusPage?.subscribe === true,
    incidents: showIncidents === false ? null : publicIncidents(sites, tag) });
});

// ─── Avisos y mantenimientos anunciados ───────────────────────────
function saveNotices() {
  atomicWriteFileSync(NOTICES_FILE, JSON.stringify(notices));
}
// Los que se publican: sin nombres de servicios ocultos
function publicNotices(sites, tag) {
  const shown = sites.filter(s => s.public !== false);
  const names = new Map(shown.map(s => [s.id, s.name]));
  const only = !tag || tag === 'all' ? null
    : new Set(shown.filter(s => (s.tags || []).some(t => t.toLowerCase() === tag.toLowerCase())).map(s => s.id));
  return announcements.visible(notices, names, { only });
}
// Avisa a los suscritos de algo publicado; nada si es sobre servicios ocultos
function tellAbout(item, heading, body) {
  if (!publicNotices(loadSites().sites).some(a => a.id === item.id)) return;
  tellVisitors(heading, body, `notice-${item.id}`);
}
const noticeView = a => ({ ...a, state: announcements.state(a) });
const findNotice = (req, res) => {
  const item = notices.find(a => a.id === req.params.id);
  if (!item) res.status(404).json({ error: 'Ese aviso ya no existe' });
  return item;
};

app.get('/api/announcements', (req, res) => {
  res.json({
    list: [...notices].sort((a, b) => b.start - a.start).map(noticeView),
    subscribers: push ? push.getSubscriptionCount(push.VISITORS) : 0,
  });
});
function putNotice(req, res, previous) {
  const { item, error } = announcements.clean(req.body, loadSites().sites.map(s => s.id), previous);
  if (error) return res.status(400).json({ error });
  if (previous) Object.assign(previous, item); else notices.push(item);
  saveNotices();
  if (req.body.notify) tellAbout(item, item.title, item.text || tn('Hay un aviso nuevo en la página de estado.'));
  res.json({ ok: true, item: noticeView(item) });
}
app.post('/api/announcements', (req, res) => putNotice(req, res, null));
app.put('/api/announcements/:id', (req, res) => {
  const previous = findNotice(req, res);
  if (previous) putNotice(req, res, previous);
});
app.post('/api/announcements/:id/updates', (req, res) => {
  const item = findNotice(req, res);
  if (!item) return;
  const resolve = req.body.resolve === true;
  if (!announcements.addUpdate(item, req.body.text, resolve)) return res.status(400).json({ error: 'Escribe la novedad' });
  saveNotices();
  if (req.body.notify) {
    const last = item.updates[item.updates.length - 1];
    tellAbout(item, item.title, String(req.body.text || '').trim() ? last.text : tn('Terminado.'));
  }
  res.json({ ok: true, item: noticeView(item) });
});
app.delete('/api/announcements/:id', (req, res) => {
  if (!findNotice(req, res)) return;
  notices = notices.filter(a => a.id !== req.params.id);
  saveNotices();
  res.json({ ok: true });
});
app.delete('/api/announcements-subscribers', (req, res) => {
  if (push) push.clearAllSubscriptions(push.VISITORS);
  res.json({ ok: true });
});

// Suscripción de los visitantes: sin cuenta ni datos personales, y apagada de serie
const visitorCalls = new Map(); // dirección → { count, until }
function visitorGate(req, res) {
  if (!push || loadConfig().statusPage?.subscribe !== true) { res.status(404).json({ error: 'No encontrado' }); return false; }
  const now = Date.now(), key = clientIp(req);
  visitorCalls.forEach((v, k) => { if (v.until < now) visitorCalls.delete(k); });
  const entry = visitorCalls.get(key) || { count: 0, until: now + 3600000 };
  if (++entry.count > 30 || visitorCalls.size > 10000) { res.status(429).json({ error: 'Demasiados intentos; prueba más tarde' }); return false; }
  visitorCalls.set(key, entry);
  return true;
}
app.get('/api/visitor/key', (req, res) => {
  if (visitorGate(req, res)) res.json({ publicKey: push.getPublicKey() });
});
app.post('/api/visitor/subscription', (req, res) => {
  if (!visitorGate(req, res)) return;
  const sub = push.visitorSubscription(req.body);
  if (!sub) return res.status(400).json({ error: 'Suscripción no válida' });
  if (!push.addSubscription(sub, push.VISITORS, 2000)) return res.status(503).json({ error: 'No caben más suscripciones' });
  res.json({ ok: true });
});
app.delete('/api/visitor/subscription', (req, res) => {
  if (!visitorGate(req, res)) return;
  if (typeof req.body?.endpoint === 'string') push.removeSubscription(req.body.endpoint, push.VISITORS);
  res.json({ ok: true });
});

// Probar un servicio antes de darlo de alta: comprueba y no guarda nada
app.post('/api/test-check', async (req, res) => {
  const url = normalizeUrl(req.body?.url);
  if (!url || /^heartbeat:/i.test(url)) return res.status(400).json({ error: 'Escribe una dirección válida' });
  const timeout = Math.min(30000, Math.max(1000, parseInt(req.body.timeout) || loadConfig().defaultTimeout || 10000));
  try {
    const r = await checkSite({ id: 'test', name: 'test', url, timeout });
    res.json({ up: r.up, responseTime: r.responseTime, statusCode: r.statusCode, error: r.error, sslDaysLeft: r.ssl?.daysLeft ?? null, url });
  } catch (e) { res.status(400).json({ error: 'No se pudo probar esa dirección' }); }
});

// Sites
app.get('/api/sites', (req, res) => res.json(loadSitesReady()));
// El servicio tal como se guarda, o null si faltan datos. Lo usan el panel y la API
function newSite(body, taken) {
  const { name, timeout, tags, webhook } = body;
  const isHb = hb.isHeartbeat(body);
  const url = normalizeUrl(body.url || (isHb ? hb.defaultUrl(name) : ''));
  if (!name || !url) return null;
  let n = Date.now();
  while (taken.some(s => s.id === String(n))) n++; // dos altas en el mismo milisegundo
  // Una tarea nace oculta: su nombre revela qué copias o procesos hay
  const isPublic = isHb ? body.public === true : body.public !== false;
  const site = { id: String(n), name, url, timeout: timeout || loadConfig().defaultTimeout || 10000, tags: tags || [], paused: false, public: isPublic, webhook: webhook || null };
  if (body.type) site.type = String(body.type);
  const interval = parseInt(body.checkInterval, 10);
  if (interval > 0) site.checkInterval = interval;
  if (isHb) hb.normalizeSite(Object.assign(site, { graceSeconds: body.graceSeconds }));
  return site;
}
function addSite(data, site) {
  data.sites.push(site);
  saveSites(data);
  if (hb.isHeartbeat(site)) setHeartbeatStatus(site, hb.evaluate(site), Date.now());
}
app.post('/api/sites', (req, res) => {
  const data = loadSites();
  const site = newSite(req.body, data.sites);
  if (!site) return res.status(400).json({ error: 'Nombre y URL válida obligatorios' });
  addSite(data, site);
  res.json({ ok: true, id: site.id, ...(hb.isHeartbeat(site) ? { pingToken: site.pingToken } : {}) });
});
// ─── Sites reorder ────────────────────────────────────────────────
app.put('/api/sites/reorder', (req, res) => {
  const { order } = req.body; // array of ids in new order
  if (!Array.isArray(order)) return res.status(400).json({ error: 'order must be array' });
  const data = loadSites();
  const map = Object.fromEntries(data.sites.map(s => [s.id, s]));
  const reordered = order.map(id => map[id]).filter(Boolean);
  // Append any sites not in order array at end (safety)
  const missing = data.sites.filter(s => !order.includes(s.id));
  data.sites = [...reordered, ...missing];
  saveSites(data);
  res.json({ ok: true });
});

app.put('/api/sites/:id', (req, res) => {
  const data = loadSites();
  const idx = data.sites.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  // El token solo se cambia desde su propio endpoint
  delete req.body.pingToken; delete req.body.id; delete req.body.createdAt;
  const prev = data.sites[idx];
  const willBeHb = hb.isHeartbeat({ type: prev.type, url: prev.url, ...req.body });
  if (willBeHb && req.body.url !== undefined && !/^heartbeat:/i.test(req.body.url || '')) req.body.url = hb.defaultUrl(req.body.name || prev.name);
  if (req.body.url !== undefined) {
    const nu = normalizeUrl(req.body.url);
    if (!nu) return res.status(400).json({ error: 'URL inválida' });
    req.body.url = nu;
  }
  if (req.body.dependsOn && !validParent(data.sites, prev.id, req.body.dependsOn)) {
    return res.status(400).json({ error: 'Esa dependencia no existe o formaría un círculo' });
  }
  if (req.body.request !== undefined) {
    try { req.body.request = httpOpts.normalize(req.body.request); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  const next = data.sites[idx] = { ...prev, ...req.body };
  if (!next.dependsOn) delete next.dependsOn;
  if (!next.request) delete next.request;
  if (next.checkDomain && (!prev.checkDomain || next.url !== prev.url)) setImmediate(() => checkDomains().catch(() => {}));
  if (willBeHb) hb.normalizeSite(next);
  saveSites(data);
  if (willBeHb) {
    const resumed = prev.paused && !next.paused;
    const replanned = hb.windowMs(prev) !== hb.windowMs(next) || !hb.isHeartbeat(prev);
    if (resumed || replanned) hb.rearm(next);
    setHeartbeatStatus(next, hb.evaluate(next), Date.now());
  } else if (hb.isHeartbeat(prev)) hb.remove(next.id);
  res.json({ ok: true });
});
// Nuevo token de ping: la URL anterior deja de funcionar al momento
app.post('/api/sites/:id/ping-token', (req, res) => {
  const data = loadSites();
  const site = data.sites.find(s => s.id === req.params.id);
  if (!site || !hb.isHeartbeat(site)) return res.status(404).json({ error: 'Not found' });
  site.pingToken = hb.newToken();
  saveSites(data);
  res.json({ ok: true, pingToken: site.pingToken });
});
app.delete('/api/sites/:id', (req, res) => {
  const data = loadSites();
  data.sites = data.sites.filter(s => s.id !== req.params.id);
  data.sites.forEach(s => { if (s.dependsOn === req.params.id) delete s.dependsOn; });
  saveSites(data);
  delete status[req.params.id]; delete history[req.params.id]; delete dailyStats[req.params.id]; delete alertState[req.params.id];
  incidentLog.remove(incidents, req.params.id);
  saveIncidents();
  saveAlertState();
  hb.remove(req.params.id);
  apiKeys.forget(req.params.id);
  saveHistory(history);
  res.json({ ok: true });
});

// Silenciar los avisos de un servicio durante unas horas (0 = quitar)
app.post('/api/sites/:id/mute', (req, res) => {
  const hours = Number(req.body?.hours);
  if (!Number.isFinite(hours) || hours < 0) return res.status(400).json({ error: 'Indica las horas' });
  const site = muteSite(req.params.id, hours);
  if (!site) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, mutedUntil: site.mutedUntil || null });
});
// El botón de la notificación: sin sesión, con su firma. Solo POST, para que
// una vista previa del enlace no silencie nada
app.post('/api/mute-link/:token', (req, res) => {
  const id = readMuteToken(req.params.token);
  const site = id && muteSite(id, 1);
  if (!site) return res.status(404).json({ error: 'Enlace caducado o no válido' });
  res.json({ ok: true, name: site.name, mutedUntil: site.mutedUntil });
});

app.post('/api/report/send', (req, res) => {
  const cfg = loadConfig();
  const devices = push ? push.getSubscriptionCount() : 0;
  if (!resolveWebhook(cfg, {}) && !cfg.smtp?.enabled && !devices) return res.status(400).json({ error: 'Activa primero un webhook, el correo o las notificaciones del navegador' });
  if (req.body?.monthly !== true) return res.json({ ok: true, text: sendReport(cfg) });
  const text = sendMonthlyReport(cfg);
  if (!text) return res.status(400).json({ error: 'Todavía no hay datos del mes pasado' });
  res.json({ ok: true, text });
});
app.get('/api/watchdog', (req, res) => res.json({ last: watchdogLast }));
app.post('/api/watchdog/test', async (req, res) => {
  const url = String(req.body?.url || '');
  if (!url) return res.status(400).json({ error: 'Escribe la dirección' });
  res.json(await callUrl(url));
});

// Pause/resume
app.post('/api/sites/:id/pause', (req, res) => {
  const data = loadSites();
  const site = data.sites.find(s => s.id === req.params.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  site.paused = !site.paused;
  saveSites(data);
  if (!site.paused && hb.isHeartbeat(site)) { hb.rearm(site); setHeartbeatStatus(site, hb.evaluate(site), Date.now()); }
  if (status[site.id]) status[site.id].paused = site.paused;
  // Pausado ya no se sabe cómo está: la incidencia no puede quedar abierta
  if (site.paused && incidentLog.close(incidents, site.id, Date.now())) saveIncidents();
  res.json({ ok: true, paused: site.paused });
});

// Mantenimiento general del sitio (silencia alertas indefinidamente, p.ej. un
// contenedor parado) sin dejar de comprobar el estado. Se desactiva manualmente.
app.post('/api/sites/:id/maintenance', (req, res) => {
  const data = loadSites();
  const site = data.sites.find(s => s.id === req.params.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  site.maintenance = !site.maintenance;
  saveSites(data);
  if (status[site.id]) status[site.id].maintenance = site.maintenance;
  // Al activar mantenimiento, resetea el estado de alerta para no disparar
  // "recuperado" al desactivarlo más tarde.
  if (site.maintenance && alertState[site.id]) {
    alertState[site.id].consecutive = 0;
    alertState[site.id].notified = false;
    alertState[site.id].wasDown = false;
    saveAlertState();
  }
  if (site.maintenance && hb.isHeartbeat(site)) hb.setNotified(site.id, false);
  res.json({ ok: true, maintenance: site.maintenance });
});

// History
app.get('/api/history/:id', (req, res) => {
  let h = history[req.params.id] || [];
  const since = req.query.since ? parseInt(req.query.since) : null;
  const until = req.query.until ? parseInt(req.query.until) : null;
  if (since) h = h.filter(e => e.ts >= since);
  if (until) h = h.filter(e => e.ts <= until);
  if (!since && !until) h = h.slice(-(parseInt(req.query.limit) || h.length));
  res.json(h);
});

// CSV export (requiere sesión, como el resto del historial)
const csvCell = v => {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // que Excel no lo ejecute como fórmula
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
app.get('/api/history/:id/csv', (req, res) => {
  const { sites } = loadSites();
  const site = sites.find(s => s.id === req.params.id);
  let h = history[req.params.id] || [];
  const since = parseInt(req.query.since, 10), until = parseInt(req.query.until, 10);
  if (since) h = h.filter(e => e.ts >= since);
  if (until) h = h.filter(e => e.ts <= until);
  const name = site?.name || req.params.id;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="statusverse-${name.replace(/[^a-z0-9]/gi,'_')}.csv"`);
  const rows = ['timestamp,datetime,up,responseTime_ms,ttfb_ms,statusCode,bodySize_bytes,error'];
  h.forEach(e => {
    rows.push([e.ts, new Date(e.ts).toISOString(), e.up?1:0, e.responseTime||'', e.ttfb||'', e.statusCode||'', e.bodySize||'', csvCell(e.error)].join(','));
  });
  res.send(rows.join('\n'));
});

// Stats — supports ?since=&until= for range-based stats
app.get('/api/stats/:id', (req, res) => {
  let h = history[req.params.id] || [];
  const since = req.query.since ? parseInt(req.query.since) : null;
  const until = req.query.until ? parseInt(req.query.until) : null;
  if (since) h = h.filter(e => e.ts >= since);
  if (until) h = h.filter(e => e.ts <= until);
  res.json(computeStats(h));
});

// Manual check
app.post('/api/check/:id', async (req, res) => {
  const { sites } = loadSites();
  const site = sites.find(s => s.id === req.params.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  if (hb.isHeartbeat(site)) {
    if (!site.paused) await runHeartbeat(site);
    return res.json({ ...status[site.id], stats: computeStats(history[site.id]) });
  }
  const result = await checkSiteResilient(site);
  const ts = Date.now();
  status[site.id] = { ...result, lastCheck: ts, name: site.name, url: site.url, id: site.id, maintenance: !!site.maintenance };
  recordEntry(site.id, { ts, up: result.up, responseTime: result.responseTime, ttfb: result.ttfb, statusCode: result.statusCode, error: result.error, bodySize: result.bodySize, stack: result.stack, ssl: result.ssl, ...plannedMark(site, result) });
  flushHistoryNow();
  res.json({ ...status[site.id], stats: computeStats(history[site.id]) });
});

// Force check all
app.post('/api/check', (req, res) => {
  runChecks({ force: true });
  res.json({ ok: true });
});

// NAS
app.get('/api/nas', async (req, res) => {
  const cfg = loadConfig();
  const maxAge = (cfg.nasRefreshInterval || 30) * 1000;
  if (!nasCache.ts || Date.now() - nasCache.ts > maxAge * 2) await refreshNasStats();
  res.json(getNasStats());
});

// ─── Host Metrics API ─────────────────────────────────────────────
// GET /api/metrics/current
app.get('/api/metrics/current', requireAuth, (req, res) => {
  res.json(metricsCurrent || null);
});

// GET /api/metrics/history?limit=N&from=ts&to=ts
app.get('/api/metrics/history', requireAuth, (req, res) => {
  let h = metricsHistory;
  const from = req.query.from ? parseInt(req.query.from) : 0;
  const to   = req.query.to   ? parseInt(req.query.to)   : Date.now();
  if (from) h = h.filter(m => m.ts >= from);
  if (req.query.to) h = h.filter(m => m.ts <= to);
  const limit = req.query.limit ? parseInt(req.query.limit) : h.length;
  res.json(h.slice(-limit));
});


// ─── Backup ───────────────────────────────────────────────────────
// Fecha que lleva el nombre de un backup (UTC), o 0 si no es uno de los nuestros
function backupTime(name) {
  const m = /^backup-.*(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)$/.exec(name);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) || 0 : 0;
}
// Carpetas de backup, de la más reciente a la más antigua
function backupDirs() {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  return fs.readdirSync(BACKUPS_DIR)
    .filter(d => { try { return /^[^.<>"'&`\\][^<>"'&`\\]*$/.test(d) && fs.statSync(path.join(BACKUPS_DIR, d)).isDirectory(); } catch { return false; } })
    .sort((a, b) => backupTime(b) - backupTime(a) || b.localeCompare(a));
}
// Ruta de un backup de la lista, o null: el nombre llega en la URL
const backupPath = name => (backupDirs().includes(name) ? path.join(BACKUPS_DIR, name) : null);

function createBackup(label) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `backup-${String(label).replace(/[^\w-]+/g, '_').slice(0, 60)}-${ts}`;
  const backupDir = path.join(BACKUPS_DIR, name);
  fs.mkdirSync(backupDir, { recursive: true });
  // Copy all files in DATA_DIR (not subdirs, not the secret keys)
  const files = fs.readdirSync(DATA_DIR).filter(f => {
    const full = path.join(DATA_DIR, f);
    return fs.statSync(full).isFile() && !NOT_IN_BACKUPS.has(f);
  });
  files.forEach(f => fs.copyFileSync(path.join(DATA_DIR, f), path.join(backupDir, f)));
  // Keep only last 10 backups
  backupDirs().filter(backupTime).slice(10)
    .forEach(d => fs.rmSync(path.join(BACKUPS_DIR, d), { recursive: true, force: true }));
  return { name, files: files.length, path: backupDir };
}

function listBackups() {
  return backupDirs().map(d => {
      const dir = path.join(BACKUPS_DIR, d);
      const files = fs.readdirSync(dir);
      const size = files.reduce((a, f) => {
        try { return a + fs.statSync(path.join(dir, f)).size; } catch { return a; }
      }, 0);
      return { name: d, files: files.length, size, ts: fs.statSync(dir).mtime.getTime() };
    });
}

// ─── Docker cleanup ───────────────────────────────────────────────
// dockerPrune removed — not accessible from inside container without socket mount

// scheduleDockerCleanup removed — use data/compact and backup cleanup instead

// ─── Update Manager ───────────────────────────────────────────────
const UPDATE_DIR = path.join(DATA_DIR, 'updates');
const UPDATE_ZIP = path.join(UPDATE_DIR, 'pending.zip');
const UPDATE_META = path.join(UPDATE_DIR, 'meta.json');

function downloadToFile(url, dest, _redirects) {
  if ((_redirects || 0) > 5) return Promise.reject(new Error('Demasiadas redirecciones'));
  return new Promise((resolve, reject) => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('Solo HTTP/HTTPS'));
      const lib = u.protocol === 'https:' ? https : http;
      const file = fs.createWriteStream(dest);
      lib.get(url, { timeout: 60000, headers: { 'User-Agent': 'StatusMon-Updater/1.0' } }, (res) => {
        // Seguir redirecciones (GitHub Releases usa 302 → S3/CDN)
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          file.close(); try { fs.unlinkSync(dest); } catch {}
          return downloadToFile(res.headers.location, dest, (_redirects||0)+1).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) {
          file.close(); try { fs.unlinkSync(dest); } catch {}
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        res.pipe(file);
        file.on('finish', () => { file.close(); resolve(); });
        file.on('error', (e) => { file.close(); reject(e); });
      }).on('error', (e) => { file.close(); try { fs.unlinkSync(dest); } catch {}; reject(e); });
    } catch(e) { reject(e); }
  });
}

const installer = require('./installer')(boot, APP_VERSION);
let installing = false;

const restartSoon = () => setTimeout(() => process.exit(0), 600);

// Copia de /data (con lo que aún está en memoria, que al reiniciar se perdería)
function backupBeforeChange(label) {
  flushHistoryNow();
  if (metricsHistory.length) atomicWriteFileSync(METRICS_FILE, JSON.stringify(metricsHistory));
  return createBackup(label);
}

function applyZip(zipFile) {
  const info = installer.inspect(zipFile);
  const backup = backupBeforeChange('pre-update');
  installer.install(zipFile);
  try { fs.copyFileSync(zipFile, path.join(RELEASES_DIR, `statusverse-v${info.version}.zip`)); }
  catch (e) { console.warn(`[update] No se pudo guardar ZIP en releases: ${e.message}`); }
  return { version: info.version, backup: backup.name };
}

// Instala sola la última firmada de la misma versión mayor, a la hora elegida
async function autoUpdate(now = Date.now()) {
  const cfg = loadConfig();
  if (!cfg.autoUpdate || installing || autoBlocker()) return;
  if (maintenance.wallClock(now, maintenanceZone(cfg)).hour !== autoHour(cfg)) return;
  publishedCheckedAt = 0; // se firma después de publicar: hay que volver a mirar
  const releases = await getPublishedReleases();
  if (publishedFailed) return;
  const next = updates.newest(releases.filter(r => !isMajor(r.version)), APP_VERSION);
  if (!next || !next.sigUrl || next.version === loadState().autoSkip) return;
  installing = true;
  const dir = path.join(UPDATE_DIR, 'auto');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const zip = path.join(dir, 'release.zip');
    await downloadToFile(next.downloadUrl, zip);
    await downloadToFile(next.sigUrl, zip + '.sig');
    if (!signature.verify(next.version, fs.readFileSync(zip), fs.readFileSync(zip + '.sig', 'utf8'), RELEASE_KEY)) {
      throw Object.assign(new Error('La firma del ZIP no es válida: no se instala'), { readable: true });
    }
    if (installer.inspect(zip).version !== next.version) throw Object.assign(new Error('El ZIP no trae la versión anunciada'), { readable: true });
    applyZip(zip);
    saveState({ updateNotice: { from: APP_VERSION, to: next.version } });
    fs.rmSync(dir, { recursive: true, force: true });
    restartSoon();
  } catch (e) {
    console.warn('[update]', e.message);
    fs.rmSync(dir, { recursive: true, force: true });
    installing = false;
    if (!e.readable) return; // fallo de red o de disco: mañana se reintenta
    saveState({ autoSkip: next.version });
    notifyUpdate('update_fail', tn('⚠️ StatusVerse no se ha actualizado'), tn('La v{0} no se ha instalado: {1}', next.version, tnm(e.message)));
  }
}

// Al arrancar: contar cómo acabó la última actualización
function reportUpdate() {
  const app = boot.read();
  if (app.failed) {
    const { failed, ...rest } = app;
    boot.write(rest);
    saveState({ autoSkip: failed, updateNotice: null });
    return notifyUpdate('update_fail', tn('⚠️ StatusVerse no se ha actualizado'), tn('La v{0} no llegó a arrancar: se ha vuelto a la v{1}.', failed, APP_VERSION));
  }
  const { updateNotice } = loadState();
  if (!updateNotice || updateNotice.to !== APP_VERSION) return;
  saveState({ updateNotice: null });
  notifyUpdate('updated', tn('✅ StatusVerse actualizado a la v{0}', APP_VERSION), tn('StatusVerse se ha actualizado solo de la v{0} a la v{1}.', updateNotice.from, APP_VERSION));
}

// ¿Trae el ZIP de esa dirección su firma al lado? Si la trae y no cuadra, fuera
async function signedDownload(url, zipFile, version) {
  if (!RELEASE_KEY) return false;
  const sigFile = zipFile + '.sig';
  let text = '';
  try { await downloadToFile(url + '.sig', sigFile); text = fs.readFileSync(sigFile, 'utf8').trim(); } catch {}
  if (!/^[A-Za-z0-9+/]{86}==$/.test(text)) return false;
  if (!signature.verify(version, fs.readFileSync(zipFile), text, RELEASE_KEY)) {
    throw new Error('La firma del ZIP no es válida: no se instala');
  }
  return true;
}

// GET /api/update/pending
app.get('/api/update/pending', requireAuth, (req, res) => {
  if (!fs.existsSync(UPDATE_META)) return res.json({ pending: false });
  try {
    const meta = JSON.parse(fs.readFileSync(UPDATE_META, 'utf8'));
    res.json({ pending: true, ...meta });
  } catch { res.json({ pending: false }); }
});

// POST /api/update/fetch — descarga ZIP desde URL
app.post('/api/update/fetch', requireAuth, async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'url requerida' });
  try {
    fs.mkdirSync(UPDATE_DIR, { recursive: true });
    await downloadToFile(url, UPDATE_ZIP);
    const info = installer.inspect(UPDATE_ZIP);
    const meta = { ...info, source: url, signed: await signedDownload(url, UPDATE_ZIP, info.version) };
    fs.writeFileSync(UPDATE_META, JSON.stringify(meta));
    res.json({ ok: true, ...meta });
  } catch(e) {
    try { fs.rmSync(UPDATE_DIR, { recursive: true, force: true }); } catch {}
    res.status(500).json({ error: e.message });
  }
});

// POST /api/update/upload — sube ZIP desde el navegador
app.post('/api/update/upload', requireAuth,
  express.raw({ type: ['application/zip', 'application/octet-stream', 'application/x-zip-compressed'], limit: '100mb' }),
  async (req, res) => {
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'Sin archivo' });
    try {
      fs.mkdirSync(UPDATE_DIR, { recursive: true });
      fs.writeFileSync(UPDATE_ZIP, req.body);
      const meta = { ...installer.inspect(UPDATE_ZIP), source: 'upload', signed: false };
      fs.writeFileSync(UPDATE_META, JSON.stringify(meta));
      res.json({ ok: true, ...meta });
    } catch(e) {
      try { fs.rmSync(UPDATE_DIR, { recursive: true, force: true }); } catch {}
      res.status(500).json({ error: e.message });
    }
  }
);

// POST /api/update/apply — aplica actualización pendiente y reinicia
app.post('/api/update/apply', requireAuth, (req, res) => {
  if (!fs.existsSync(UPDATE_ZIP)) return res.status(404).json({ error: 'Sin actualización pendiente' });
  if (installing) return res.status(409).json({ error: 'Ya hay una actualización en marcha' });
  try {
    const { version, backup } = applyZip(UPDATE_ZIP);
    installing = true;
    saveState({ autoSkip: null }); // se ha pedido a mano
    fs.rmSync(UPDATE_DIR, { recursive: true, force: true });
    // Responder y salir — Docker (restart: unless-stopped) relanza automáticamente
    res.json({ ok: true, backup, version, message: 'Reiniciando…' });
    restartSoon();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/update/rollback — vuelve a la versión anterior y reinicia
app.post('/api/update/rollback', requireAuth, (req, res) => {
  if (!installer.previous()) return res.status(400).json({ error: 'No hay una versión anterior a la que volver' });
  if (installing) return res.status(409).json({ error: 'Ya hay una actualización en marcha' });
  try {
    backupBeforeChange('pre-rollback');
    const version = installer.rollback();
    installing = true;
    saveState({ autoSkip: APP_VERSION }); // que no la reinstale sola esta noche
    res.json({ ok: true, version });
    restartSoon();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/update/pending — descarta actualización en espera
app.delete('/api/update/pending', requireAuth, (req, res) => {
  try {
    fs.rmSync(UPDATE_DIR, { recursive: true, force: true });
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});




// ─── Network map data ─────────────────────────────────────────────
app.get('/api/network/map', (req, res) => {
  const cfg = loadConfig();
  const { getAllPeers, getActivePeers } = require('./network/peers');
  const { getNodeId } = require('./network/crypto');

  const enabled = cfg.network?.enabled || false;
  const activePeers = enabled ? getActivePeers() : [];
  const allPeers = enabled ? getAllPeers() : [];

  // Build node list — only public info
  const nodes = activePeers
    .filter(p => p.url) // only nodes with public URL
    .map(p => ({
      nodeId: p.nodeId ? p.nodeId.slice(0, 8) : '?',
      url: p.url,
      version: p.version || '?',
      continent: p.continent || 'EU',
      sitesMonitored: p.sitesMonitored || 0,
      uptimePct: p.uptimePct ?? null,
      isBootstrap: p.isBootstrap || false,
      reputation: Math.round((p.reputation || 0) * 100),
      lastSeen: p.lastSeen,
    }));

  // Add self
  const selfStats = networkSelfStats();
  nodes.unshift({
    nodeId: (getNodeId() || '').slice(0, 8),
    url: cfg.network?.nodeUrl || null,
    version: APP_VERSION,
    continent: cfg.network?.continent || 'EU',
    ...selfStats,
    isBootstrap: cfg.network?.isBootstrap || false,
    reputation: 100,
    lastSeen: Date.now(),
    isSelf: true,
  });

  // Continent counts
  const continents = {};
  nodes.forEach(n => {
    continents[n.continent] = (continents[n.continent] || 0) + 1;
  });

  // Global stats
  const totalSites = nodes.reduce((a, n) => a + (n.sitesMonitored || 0), 0);
  const uptimes = nodes.map(n => n.uptimePct).filter(v => v !== null);
  const avgUptime = uptimes.length ? Math.round(uptimes.reduce((a,b)=>a+b,0)/uptimes.length) : null;

  res.json({
    enabled,
    nodes,
    totalNodes: nodes.length,
    totalPeers: allPeers.length,
    continents,
    totalSites,
    avgUptime,
    lastUpdate: Date.now(),
  });
});

// ─── Network stats (public summary for /about page) ──────────────
app.get('/api/network/stats', (req, res) => {
  const { getAllPeers, getActivePeers } = require('./network/peers');
  const { getNodeId } = require('./network/crypto');
  const cfg = loadConfig();
  const active = getActivePeers();
  const all = getAllPeers();
  const bootstraps = all.filter(p => p.isBootstrap);
  res.json({
    nodeId: getNodeId(),
    networkEnabled: cfg.network?.enabled || false,
    isBootstrap: cfg.network?.isBootstrap || false,
    nodeUrl: cfg.network?.nodeUrl || null,
    activePeers: active.length,
    totalPeers: all.length,
    bootstrapNodes: bootstraps.length,
    topPeers: active
      .sort((a,b) => (b.reputation||0)-(a.reputation||0))
      .slice(0, 20)
      .map(p => ({
        nodeId: p.nodeId,
        url: p.url,
        reputation: Math.round((p.reputation||0)*100),
        lastSeen: p.lastSeen,
        version: p.version,
        isBootstrap: p.isBootstrap||false,
        region: p.region||null,
      })),
  });
});

// ─── Favicon cache ────────────────────────────────────────────────
app.get('/api/sites/:id/favicon', async (req, res) => {
  const site = loadSites().sites.find(s => s.id === req.params.id);
  if (!site || hb.isHeartbeat(site)) return res.status(404).end();
  fs.mkdirSync(FAVICONS_DIR, { recursive: true });
  const cacheFile = path.join(FAVICONS_DIR, req.params.id + '.ico');
  const missFile  = path.join(FAVICONS_DIR, req.params.id + '.miss');
  const ICON_TTL  = 7 * 24 * 3600 * 1000;  // 7 días para hits
  const MISS_TTL  = 24 * 3600 * 1000;       // 24 h para misses (negative cache)

  // Serve from positive cache
  if (fs.existsSync(cacheFile) && Date.now() - fs.statSync(cacheFile).mtimeMs < ICON_TTL) {
    return res.sendFile(cacheFile);
  }
  // Negative cache — no volver a intentar hasta que expire
  if (fs.existsSync(missFile) && Date.now() - fs.statSync(missFile).mtimeMs < MISS_TTL) {
    return res.status(404).end();
  }

  try {
    let origin = site.url;
    try { origin = new URL(site.url.replace(/^tcp:\/\/|^ssl:\/\//, 'https://')).origin; } catch {}
    const faviconUrl = origin + '/favicon.ico';
    const resp = await new Promise((resolve, reject) => {
      const mod = faviconUrl.startsWith('https') ? https : http;
      mod.get(faviconUrl, { timeout: 4000 }, r => {
        if (r.statusCode !== 200) return reject(new Error('not found'));
        const chunks = [];
        r.on('data', c => chunks.push(c));
        r.on('end', () => resolve(Buffer.concat(chunks)));
      }).on('error', reject).on('timeout', function(){ this.destroy(); reject(new Error('timeout')); });
    });
    // Éxito: guardar icono y borrar miss si existía
    fs.writeFileSync(cacheFile, resp);
    try { fs.rmSync(missFile); } catch {}
    res.set('Content-Type', 'image/x-icon');
    res.send(resp);
  } catch {
    // Fallo: guardar negative cache para no reintentar en 24 h
    try { fs.writeFileSync(missFile, ''); } catch {}
    res.status(404).end();
  }
});


// ─── Cosmos Cloud ─────────────────────────────────────────────────
// Sus rutas se pueden añadir como servicios, y sus contenedores se vigilan
let cosmosSeen = [];   // contenedores de la última consulta
let cosmosError = null, cosmosFails = 0, cosmosCheckedAt = 0, cosmosBusy = false, cosmosRetryAt = 0;
const cosmosReady = c => !!(c?.url && c?.token);

function resetCosmos(forget) {
  cosmosSeen = []; cosmosError = null; cosmosFails = 0; cosmosCheckedAt = 0; cosmosRetryAt = 0;
  if (forget) saveState({ cosmosWatch: {}, cosmosLost: false });
}

function notifyCosmos(type, name, title, text, cfg) {
  const site = { id: `cosmos:${name}`, name, url: cfg.cosmos.url };
  notify(site, { up: type === 'container_up' || type === 'cosmos_back', detail: text }, type, { title, body: text });
}

// Su servicio ya lo cuenta, o está en pausa, silenciado o en mantenimiento
const coveredContainer = (sites, name) => sites.some(s => s.cosmos?.container === name
  && (s.paused || isMuted(s) || s.maintenance || inMaintenanceWindow(s) || status[s.id]?.up === false));

async function checkCosmos() {
  const cfg = loadConfig();
  const c = cfg.cosmos;
  if (!cosmosReady(c) || !c.watch || cosmosBusy || Date.now() < cosmosRetryAt) return;
  cosmosBusy = true;
  try {
    let list;
    try { list = await cosmos.containers(c.url, c.token); }
    catch (e) {
      cosmosSeen = []; cosmosError = e.message; cosmosFails++;
      // Insistir con una clave rechazada o tras un límite acaba en bloqueo: se espera
      const rejected = e.status === 401 || e.status === 403;
      const wait = rejected || e.status === 429 ? 30 : cosmosFails >= 5 ? 5 : 0;
      if (wait) cosmosRetryAt = Date.now() + wait * 60000 - 5000;
      // Dejar de vigilar sin decirlo sería lo peor: se avisa una vez
      if ((rejected || cosmosFails >= 5) && !loadState().cosmosLost) {
        saveState({ cosmosLost: true });
        notifyCosmos('cosmos_lost', 'Cosmos', tn('🟠 No se puede leer Cosmos'), tn('Los contenedores no se están vigilando: {0}', tnm(e.message)), cfg);
      }
      return;
    }
    cosmosSeen = list; cosmosError = null; cosmosFails = 0; cosmosCheckedAt = Date.now();
    const state = loadState();
    if (state.cosmosLost) notifyCosmos('cosmos_back', 'Cosmos', tn('🟢 Cosmos vuelve a responder'), tn('Los contenedores se vigilan otra vez'), cfg);
    const { memory, events } = cosmos.evaluate(list, state.cosmosWatch, c.ignore);
    const { sites } = loadSites();
    for (const ev of events) {
      if (ev.type === 'container_down') {
        if (coveredContainer(sites, ev.name)) { memory[ev.name].quiet = true; continue; }
        notifyCosmos(ev.type, ev.name, tn('🔴 Contenedor {0} parado', ev.name), tn('Estado: {0}', ev.status), cfg);
      } else if (!ev.quiet) notifyCosmos(ev.type, ev.name, tn('🟢 Contenedor {0} en marcha', ev.name), tn('Estado: {0}', ev.status), cfg);
    }
    if (state.cosmosLost || JSON.stringify(memory) !== JSON.stringify(state.cosmosWatch || {})) saveState({ cosmosWatch: memory, cosmosLost: false });
  } finally { cosmosBusy = false; }
}

// Para el aviso de un servicio caído: qué le pasa a su contenedor
function containerNote(site) {
  const found = site.cosmos?.container && cosmosSeen.find(c => c.name === site.cosmos.container);
  return found && !cosmos.healthy(found) ? tn('Contenedor {0}: {1}', found.name, found.status || found.state) : null;
}

const urlKey = url => String(url || '').replace(/\/+$/, '').toLowerCase();

// Rutas y contenedores de ahora. Sin permiso para los contenedores, solo las rutas
async function readCosmos(c) {
  const list = await cosmos.routes(c.url, c.token);
  let containers = [], warning = null;
  try { containers = await cosmos.containers(c.url, c.token); }
  catch (e) { warning = e.message; }
  // El propio Cosmos también merece vigilancia
  const self = { name: 'Cosmos', url: c.url, container: null, disabled: false, login: false };
  return { routes: [self, ...cosmos.link(list, containers)], containers, warning };
}

app.get('/api/cosmos', requireAuth, (req, res) => {
  const c = loadConfig().cosmos;
  const memory = loadState().cosmosWatch || {};
  res.json({
    configured: cosmosReady(c), watch: !!c?.watch, error: cosmosError, checkedAt: cosmosCheckedAt || null,
    containers: cosmosSeen.length, down: Object.keys(memory).filter(name => memory[name].alerted),
  });
});

app.post('/api/cosmos/discover', requireAuth, async (req, res) => {
  const c = loadConfig().cosmos;
  if (!cosmosReady(c)) return res.status(400).json({ error: 'Primero indica la dirección y la clave de Cosmos' });
  let found;
  try { found = await readCosmos(c); }
  catch (e) { return res.status(502).json({ error: e.message }); }
  const { routes, containers, warning } = found;
  const have = new Set(loadSites().sites.map(s => urlKey(s.url)));
  res.json({
    routes: routes.map(r => ({ ...r, state: containers.find(x => x.name === r.container)?.state || null, added: !!r.url && have.has(urlKey(r.url)) })),
    containers: containers.length, warning: warning && i18n.message(i18n.pick(req), warning),
  });
});

app.post('/api/cosmos/import', requireAuth, async (req, res) => {
  const c = loadConfig().cosmos;
  if (!cosmosReady(c)) return res.status(400).json({ error: 'Primero indica la dirección y la clave de Cosmos' });
  const wanted = new Set((Array.isArray(req.body?.urls) ? req.body.urls : []).map(urlKey));
  let routes;
  try { ({ routes } = await readCosmos(c)); } // las direcciones salen de Cosmos, no de la petición
  catch (e) { return res.status(502).json({ error: e.message }); }
  const data = loadSites();
  const base = Date.now();
  let imported = 0, linked = 0;
  for (const r of routes) {
    const url = r.url && normalizeUrl(r.url);
    if (!url) continue;
    const same = data.sites.find(s => urlKey(s.url) === urlKey(url));
    if (same) {
      if (r.container && !same.cosmos?.container) { same.cosmos = { container: r.container }; linked++; }
      continue;
    }
    if (!wanted.has(urlKey(r.url))) continue;
    // Ocultos en la página pública: entre las rutas suele haber paneles privados
    data.sites.push({
      id: `${base}${imported}`, name: r.name, url, timeout: loadConfig().defaultTimeout || 10000, tags: ['cosmos'], paused: false, public: false, webhook: null,
      ...(r.container ? { cosmos: { container: r.container } } : {}),
    });
    imported++;
  }
  if (imported || linked) saveSites(data);
  res.json({ ok: true, imported, linked });
});

// ─── Export / Import ──────────────────────────────────────────────
app.get('/api/export', (req, res) => {
  const cfg  = loadConfig();
  const { auth, apiToken, ...safe } = cfg; // sin el hash de acceso ni el token
  if (safe.smtp?.pass) safe.smtp = { ...safe.smtp, pass: '' }; // strip password
  if (safe.cosmos?.token) safe.cosmos = { ...safe.cosmos, token: '' };
  const payload = { version: APP_VERSION, exportedAt: new Date().toISOString(), sites: loadSites(), config: safe };
  res.setHeader('Content-Disposition', `attachment; filename="statusverse-backup-${Date.now()}.json"`);
  res.json(payload);
});
app.post('/api/import', (req, res) => {
  try {
    const { sites: incomingSites, config } = req.body;
    let sitesImported = 0;
    if (incomingSites?.sites) {
      const cur = loadSites();
      const existingIds = new Set(cur.sites.map(s => s.id));
      const toAdd = incomingSites.sites.filter(s => s && !existingIds.has(s.id));
      // El id acaba en rutas y en el HTML del panel: uno extraño se sustituye
      toAdd.forEach((s, i) => { if (!/^[\w-]{1,64}$/.test(s.id)) s.id = `${Date.now()}${i}`; });
      cur.sites = [...cur.sites, ...toAdd];
      saveSites(cur);
      sitesImported = toAdd.length;
    }
    if (config) {
      const cur = loadConfig();
      const merged = { ...cur, ...config, auth: cur.auth }; // no cambia la contraseña de acceso
      merged.apiToken = cur.apiToken;
      // Una importación no cambia a dónde se manda la clave de Cosmos
      merged.cosmos = cur.cosmos?.token ? cur.cosmos : { ...(config.cosmos || cur.cosmos), token: '' };
      // Preserve SMTP password if not present in import
      if (!config.smtp?.pass) merged.smtp = { ...(merged.smtp||{}), pass: cur.smtp?.pass || '' };
      saveConfig(merged);
    }
    res.json({ ok: true, sitesImported });
  } catch(e) { res.status(400).json({ error: e.message }); }
});

// Uptime Kuma: se añaden los monitores que aún no estén
app.post('/api/import/kuma', (req, res) => {
  let found;
  try { found = kuma.parse(req.body); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  const data = loadSites();
  const key = s => (hb.isHeartbeat(s) ? `hb:${s.name.toLowerCase()}` : `${s.url}`.replace(/\/+$/, '').toLowerCase());
  const have = new Set(data.sites.map(key));
  const out = { imported: 0, skipped: [], notes: [] };
  const base = Date.now();
  for (const item of found) {
    const skip = reason => out.skipped.push({ name: item.name, reason });
    if (item.skip) { skip(item.skip); continue; }
    const { site, notes } = item;
    const isHb = site.type === 'heartbeat';
    site.url = isHb ? hb.defaultUrl(site.name) : normalizeUrl(site.url);
    if (!site.url) { skip('dirección no válida'); continue; }
    if (site.request) {
      try { site.request = httpOpts.normalize(site.request); }
      catch (e) { notes.push(e.message); site.request = null; }
      if (!site.request) delete site.request;
    }
    if (have.has(key(site))) { skip('ya estaba'); continue; }
    site.id = `${base}${out.imported}`;
    site.timeout = site.timeout || loadConfig().defaultTimeout || 10000;
    if (isHb) hb.normalizeSite(site);
    have.add(key(site));
    data.sites.push(site);
    out.imported++;
    notes.forEach(n => out.notes.push({ name: item.name, note: n }));
    if (isHb) setHeartbeatStatus(site, hb.evaluate(site), Date.now());
  }
  if (out.imported) saveSites(data);
  res.json({ ok: true, ...out });
});

// ─── Prometheus, Home Assistant y similares ───────────────────────
app.post('/api/integration-token', (req, res) => {
  const cfg = loadConfig();
  cfg.apiToken = crypto.randomBytes(24).toString('base64url');
  saveConfig(cfg);
  res.json({ ok: true, token: cfg.apiToken });
});
app.delete('/api/integration-token', (req, res) => {
  const cfg = loadConfig();
  delete cfg.apiToken;
  saveConfig(cfg);
  res.json({ ok: true });
});
// Sin token creado no hay nada; con él, solo por la cabecera (no en la URL,
// que acaba en los registros)
const bearerOf = req => /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1] || '';
function tokenMatches(given, token) {
  const hash = v => crypto.createHash('sha256').update(String(v)).digest();
  return !!token && crypto.timingSafeEqual(hash(given), hash(token));
}
function withToken(handler) {
  return (req, res) => {
    const token = loadConfig().apiToken;
    if (!token) return res.status(404).json({ error: 'Not found' });
    if (!tokenMatches(bearerOf(req), token)) return res.status(401).json({ error: 'Token no válido' });
    res.setHeader('Cache-Control', 'no-store');
    handler(req, res);
  };
}
function integrationRows() {
  return loadSites().sites.map(site => {
    const s = status[site.id] || {};
    const maintenance_ = site.maintenance || loadConfig().maintenanceMode || inMaintenanceWindow(site);
    const state = site.paused ? 'paused' : maintenance_ ? 'maintenance' : s.up === true ? 'up' : s.up === false ? 'down' : 'pending';
    const domain = domainInfo(site);
    return {
      id: site.id, name: site.name, kind: siteKind(site), state,
      responseTime: s.responseTime ?? null, uptime24h: publicStats(site.id)?.uptime24h ?? null,
      sslDays: s.ssl?.daysLeft ?? null, domainDays: domain?.daysLeft ?? null, lastCheck: s.lastCheck ?? null,
    };
  });
}
app.get('/api/integration/status', withToken((req, res) => res.json(integrations.summary(integrationRows(), APP_VERSION))));
app.get('/metrics', withToken((req, res) => res.type('text/plain; version=0.0.4; charset=utf-8').send(integrations.prometheus(integrationRows(), APP_VERSION))));

// ─── Claves de API: mantenimientos y altas desde fuera ────────────
app.get('/api/keys', (req, res) => res.json({ list: apiKeys.list() }));
app.post('/api/keys', (req, res) => {
  const out = apiKeys.add(req.body, loadSites().sites.map(s => s.id));
  if (out.error) return res.status(400).json({ error: out.error });
  res.json({ ok: true, ...out });
});
app.delete('/api/keys/:id', (req, res) => {
  if (!apiKeys.remove(req.params.id)) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

// Solo por la cabecera, como el token de lectura. scope: el permiso que hace falta
function withKey(scope, handler) {
  return (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (configUnreadable) return res.status(503).json({ error: CONFIG_ERROR });
    let key;
    try { key = apiKeys.find(bearerOf(req)); }
    catch (e) { return res.status(503).json({ error: e.message }); }
    if (!key) return res.status(401).json({ error: 'Clave no válida' });
    if (scope && !key.scopes.includes(scope)) return res.status(403).json({ error: 'Esta clave no tiene ese permiso' });
    // Datos que no llegan como JSON se perderían sin avisar
    if (Number(req.headers['content-length']) > 0 && !req.is('application/json')) return res.status(400).json({ error: 'Envía los datos como JSON (Content-Type: application/json)' });
    handler(req, res, key);
  };
}
const reachable = key => loadSites().sites.filter(s => apiKeys.reaches(key, s.id));
function refreshMaintenance(ids) {
  loadSites().sites.filter(s => ids.includes(s.id) && status[s.id])
    .forEach(s => { status[s.id].maintenance = !!s.maintenance || inMaintenanceWindow(s); });
}

app.get('/api/v1/services', withKey(null, (req, res, key) => {
  const rows = integrationRows().filter(r => apiKeys.reaches(key, r.id));
  res.json({ services: rows.map(({ id, name, kind, state }) => ({ id, name, kind, state })) });
}));

// Antes de desplegar: el fallo cuenta como parada y no se avisa. Acaba solo
app.post('/api/v1/maintenance', withKey('maintenance', (req, res, key) => {
  const body = req.body || {};
  const minutes = body.minutes === undefined ? 15 : Number(body.minutes);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) return res.status(400).json({ error: 'Los minutos van de 1 a 1440' });
  const mine = reachable(key);
  const wanted = [body.services ?? body.service ?? []].flat().map(String);
  if (!wanted.length && key.all) return res.status(400).json({ error: 'Di qué servicios, por su nombre o su id' });
  const targets = [];
  for (const ref of wanted) {
    const byId = mine.filter(s => s.id === ref);
    const found = byId.length ? byId : mine.filter(s => s.name.toLowerCase() === ref.trim().toLowerCase());
    if (!found.length) return res.status(404).json({ error: `No hay ningún servicio «${ref.slice(0, 80)}» al alcance de esta clave` });
    if (found.length > 1) return res.status(400).json({ error: 'Hay varios servicios con ese nombre: usa su id' });
    targets.push(found[0]);
  }
  const chosen = wanted.length ? [...new Set(targets)] : mine;
  if (!chosen.length) return res.status(400).json({ error: 'Esta clave no tiene ningún servicio sobre el que actuar' });
  const now = Date.now();
  const ids = chosen.map(s => s.id);
  const end = now + Math.round(minutes * 60000);
  const same = a => a.api === key.id && announcements.state(a, now) === 'active'
    && a.services.length === ids.length && ids.every(id => a.services.includes(id));
  const title = hb.cleanMessage(body.reason)?.slice(0, 120) || tn('Mantenimiento: {0}', chosen.map(s => s.name).join(', ').slice(0, 90));
  let item = notices.find(same);
  // Repetir la petición alarga el mismo, no abre otro
  if (item) item.end = end;
  else {
    item = { id: crypto.randomBytes(6).toString('hex'), kind: 'maintenance', title, text: '', services: ids, start: now, end, clients: false, createdAt: now, updates: [], api: key.id };
    notices = announcements.tidy(notices, now).concat(item);
  }
  item.by = key.name;
  item.hidden = body.announce !== true;
  saveNotices();
  refreshMaintenance(ids);
  res.json({ ok: true, id: item.id, end, services: chosen.map(({ id, name }) => ({ id, name })) });
}));

// Terminar antes de la hora: uno, o todos los que abrió esta clave
function endMaintenance(req, res, key) {
  const now = Date.now();
  const own = notices.filter(a => a.api === key.id && (!req.params.id || a.id === req.params.id));
  if (req.params.id && !own.length) return res.status(404).json({ error: 'Ese mantenimiento no existe o no es de esta clave' });
  const open = own.filter(a => announcements.state(a, now) !== 'ended');
  open.forEach(a => announcements.addUpdate(a, '', true, now));
  if (open.length) saveNotices();
  refreshMaintenance(open.flatMap(a => a.services));
  res.json({ ok: true, ended: open.length });
}
app.delete('/api/v1/maintenance', withKey('maintenance', endMaintenance));
app.delete('/api/v1/maintenance/:id', withKey('maintenance', endMaintenance));

// Alta de un servicio. Repetirla devuelve el que ya hay, sin duplicarlo
const sameUrl = url => String(url).replace(/\/+$/, '').toLowerCase();
app.post('/api/v1/services', withKey('create', (req, res, key) => {
  const body = req.body || {};
  const isTask = body.type === 'task' || body.type === 'heartbeat';
  const name = hb.cleanMessage(body.name)?.slice(0, 80);
  if (!name) return res.status(400).json({ error: 'Falta el nombre' });
  const raw = typeof body.url === 'string' ? body.url.trim() : '';
  if (!isTask && (!raw || raw.length > 500 || /[\s"'<>`\\]/.test(raw) || /^heartbeat:/i.test(raw) || !normalizeUrl(raw))) {
    return res.status(400).json({ error: 'Dirección no válida' });
  }
  const data = loadSites();
  const existing = data.sites.find(s => isTask
    ? hb.isHeartbeat(s) && s.name.toLowerCase() === name.toLowerCase()
    : !hb.isHeartbeat(s) && sameUrl(s.url) === sameUrl(normalizeUrl(raw)));
  // La URL de ping lleva un secreto: solo la de sus propias tareas
  const answer = (site, created) => {
    const ping = hb.isHeartbeat(site) && (key.created.includes(site.id) || key.services.includes(site.id));
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol;
    const base = publicBase(loadConfig().publicUrl) || `${proto}://${req.get('host')}`;
    res.status(created ? 201 : 200).json({ ok: true, id: site.id, name: site.name, created, ...(ping ? { pingUrl: `${base}/api/heartbeat/${site.pingToken}/ping` } : {}) });
  };
  if (existing) {
    if (!apiKeys.reaches(key, existing.id)) return res.status(409).json({ error: 'Ya existe un servicio igual y esta clave no puede usarlo' });
    return answer(existing, false);
  }
  if (apiKeys.full(key)) return res.status(429).json({ error: 'Esta clave ya ha dado de alta todos los servicios que puede' });
  const seconds = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : undefined);
  const interval = seconds(body.interval);
  // Nace oculto y sin etiquetas: lo que se enseña, y a qué cliente, se decide en el panel
  const site = newSite(isTask
    ? { name, type: 'heartbeat', public: false, checkInterval: interval, graceSeconds: seconds(body.grace) }
    : { name, url: raw, public: false, checkInterval: interval && Math.min(86400, Math.max(30, interval)) }, data.sites);
  site.addedBy = key.name;
  addSite(data, site);
  apiKeys.remember(key, site.id);
  console.log(`[api] «${key.name}» ha dado de alta «${site.name}»`);
  answer(site, true);
}));

// ─── Modo pantalla ────────────────────────────────────────────────
// Para una tablet o una tele: con sesión o con el token del enlace se ve todo;
// sin ellos, lo mismo que en la página pública. Nunca lleva direcciones
app.get('/api/integration/wall', (req, res) => {
  const cfg = loadConfig();
  if (configUnreadable) return res.status(503).json({ error: CONFIG_ERROR });
  const given = bearerOf(req);
  const open = !cfg.auth?.enabled || !cfg.auth?.passwordHash;
  const all = open || tokenMatches(given, cfg.apiToken) || validSession(req, cfg);
  if (given && !all) return res.status(401).json({ error: 'No válido' });
  const page = cfg.statusPage || {};
  const tag = typeof req.query.tag === 'string' ? req.query.tag.toLowerCase() : '';
  const sites = new Map(loadSites().sites
    .filter(s => !s.paused && (all || s.public !== false) && (!tag || (s.tags || []).some(t => t.toLowerCase() === tag)))
    .map(s => [s.id, s]));
  const today = dayOf(Date.now());
  const services = integrationRows().filter(r => sites.has(r.id)).map(r => {
    let days = daily.lastDays(dailyStats, r.id, today).slice(-30);
    let { uptime24h, responseTime } = r;
    // Lo que la página pública oculta, aquí tampoco sale sin permiso
    if (!all && page.showUptime === false) {
      uptime24h = null;
      days = days.map(d => d == null ? null : d === 100 ? 100 : d >= 95 ? 99 : 0);
    }
    if (!all && page.showTtfb === false) responseTime = null;
    const since = r.state === 'down' && (all || page.showIncidents !== false)
      ? incidents.find(i => i.id === r.id && i.end === null && !i.planned)?.start ?? null : null;
    return { id: r.id, name: r.name, kind: r.kind, state: r.state, responseTime, uptime24h, days, since };
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ scope: all ? 'all' : 'public', title: page.title || i18n.t(i18n.pick(req), 'Estado de los servicios'), maintenanceMode: !!cfg.maintenanceMode, services });
});

// ─── Public status-page theme (no auth needed) ────────────────────
app.get('/api/status-theme', (req, res) => {
  // Sin el orden: incluye servicios ocultos y ya va, filtrado, en los datos
  const { order, ...theme } = loadConfig().statusPage || {};
  res.json(theme);
});

// ─── Version ──────────────────────────────────────────────────────
app.get('/api/version', (req, res) => res.json({ version: APP_VERSION }));
app.get('/api/health',  (req, res) => res.json({ ok: true, version: APP_VERSION, uptime: Math.floor(process.uptime()) }));

// ─── Hora del servidor + referencia externa neutral ───────────────
// _extTimeOffset = (hora externa real) − (Date.now() local). Permite mostrar
// si el reloj del servidor se ha desviado de una fuente NTP independiente.
let _extTimeOffset = null;
function refreshExternalTime() {
  const t0 = Date.now();
  try {
    const req = https.get('https://www.cloudflare.com/cdn-cgi/trace', { timeout: 5000 }, res => {
      let body = '';
      res.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      res.on('end', () => {
        const t1 = Date.now();
        const m = /(?:^|\n)ts=([0-9.]+)/.exec(body);
        if (m) {
          const extMs = Math.round(parseFloat(m[1]) * 1000);
          const localMid = t0 + (t1 - t0) / 2; // compensa el round-trip
          if (extMs > 1e12) _extTimeOffset = extMs - localMid;
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => {});
  } catch { /* la referencia externa es opcional */ }
}
app.get('/api/time', (req, res) => {
  res.json({
    server: Date.now(),
    external: _extTimeOffset != null ? Date.now() + _extTimeOffset : null,
    tz: maintenanceZone(loadConfig()),
  });
});

// Detect public URL from request headers (works behind Cosmos/Traefik/NPM)
app.get('/api/detect-url', (req, res) => {
  const proto = req.headers['x-forwarded-proto'] || req.headers['x-scheme'] || (req.socket?.encrypted ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers['host'] || '';
  const detectedUrl = host ? proto + '://' + host.split(',')[0].trim() : '';
  const configured = loadConfig().network?.nodeUrl || '';
  res.json({ detectedUrl, configured });
});

// ─── Backup endpoints ─────────────────────────────────────────────
app.get('/api/backups', (req, res) => res.json(listBackups()));

app.post('/api/backups', (req, res) => {
  try {
    const result = createBackup(req.body.label || 'manual');
    res.json({ ok: true, ...result });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/history/:id', (req, res) => {
  const id = req.params.id;
  if (id === 'all') {
    // Backup first, then clear all
    const backup = createBackup('pre-clear-all');
    history = {};
    dailyStats = {};
    incidents = [];
    saveIncidents();
    saveHistory(history);
    res.json({ ok: true, backup: backup.name });
  } else {
    if (!history[id]) return res.status(404).json({ error: 'Not found' });
    const backup = createBackup(`pre-clear-${id}`);
    history[id] = [];
    delete dailyStats[id];
    incidentLog.remove(incidents, id);
    saveIncidents();
    saveHistory(history);
    res.json({ ok: true, backup: backup.name });
  }
});

// ─── Data cleanup endpoints ───────────────────────────────────────
// Get data dir stats
app.get('/api/data/stats', (req, res) => {
  try {
    const stats = {};
    const files = [CONFIG_FILE, SITES_FILE, HISTORY_FILE];
    const labels = ['config.json', 'sites.json', 'history.json'];
    files.forEach((f, i) => {
      try {
        const s = fs.statSync(f);
        stats[labels[i]] = { size: s.size, mtime: s.mtime.getTime() };
      } catch { stats[labels[i]] = { size: 0 }; }
    });
    // Backup dir size
    let backupSize = 0;
    let backupCount = 0;
    if (fs.existsSync(BACKUPS_DIR)) {
      const walk = (dir) => {
        fs.readdirSync(dir).forEach(f => {
          const full = path.join(dir, f);
          if (fs.statSync(full).isDirectory()) { walk(full); backupCount++; }
          else backupSize += fs.statSync(full).size;
        });
      };
      walk(BACKUPS_DIR);
    }
    stats['backups/'] = { size: backupSize, count: backupCount };
    // Releases folder (bind-mounted DATA_DIR/releases/)
    let relSize = 0, relCount = 0;
    if (fs.existsSync(RELEASES_DIR)) {
      fs.readdirSync(RELEASES_DIR).forEach(f => {
        try { const s = fs.statSync(path.join(RELEASES_DIR, f)); relSize += s.size; relCount++; } catch {}
      });
    }
    stats['releases/'] = { size: relSize, count: relCount };
    // Total
    const total = Object.values(stats).reduce((a, b) => a + (b.size || 0), 0);
    res.json({ files: stats, total, historyEntries: Object.values(history).reduce((a, b) => a + b.length, 0) });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Delete old backups
// GET /api/backups/:name/download — descarga backup como ZIP (pure Node.js, sin binario zip)
app.get('/api/backups/:name/download', requireAuth, (req, res) => {
  const name = req.params.name;
  const backupDir = backupPath(name);
  if (!backupDir) return res.status(404).json({ error: 'Backup no encontrado' });
  try {
    const entries = fs.readdirSync(backupDir)
      // Los backups antiguos aún llevan la clave de sesión: no se descarga
      .filter(f => !NOT_IN_BACKUPS.has(f) && fs.statSync(path.join(backupDir, f)).isFile())
      .map(f => ({ name: `${name}/${f}`, data: fs.readFileSync(path.join(backupDir, f)) }));
    if (entries.length === 0) return res.status(404).json({ error: 'Backup vacío' });
    const zipBuf = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.zip"`);
    res.setHeader('Content-Length', zipBuf.length);
    res.end(zipBuf);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/backups/restore — sube ZIP de backup y restaura (reinicia)
app.post('/api/backups/restore', requireAuth,
  express.raw({ type: ['application/zip','application/octet-stream','application/x-zip-compressed'], limit: '100mb' }),
  async (req, res) => {
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'Sin archivo' });
    const restoreDir = path.join(DATA_DIR, '_restore_tmp');
    const tmpZip    = path.join(DATA_DIR, '_restore.zip');
    try {
      fs.writeFileSync(tmpZip, req.body);
      // Backup del estado actual antes de restaurar
      const backup = createBackup('pre-restore');
      // Extraer ZIP
      fs.rmSync(restoreDir, { recursive: true, force: true });
      fs.mkdirSync(restoreDir, { recursive: true });
      execSync(`unzip -o "${tmpZip}" -d "${restoreDir}"`, { timeout: 30000 });
      // Encontrar la carpeta raíz dentro del ZIP (backup-xxx-xxx/)
      const entries = fs.readdirSync(restoreDir).filter(e =>
        !e.startsWith('.') && e !== '__MACOSX' &&
        fs.statSync(path.join(restoreDir, e)).isDirectory()
      );
      const srcDir = entries.length === 1 ? path.join(restoreDir, entries[0]) : restoreDir;
      // Copiar ficheros a DATA_DIR (nunca las claves: cada instancia tiene las suyas)
      const files = fs.readdirSync(srcDir).filter(f =>
        fs.statSync(path.join(srcDir, f)).isFile() && !NOT_IN_BACKUPS.has(f)
      );
      files.forEach(f => fs.copyFileSync(path.join(srcDir, f), path.join(DATA_DIR, f)));
      // Limpiar temporales
      fs.rmSync(restoreDir, { recursive: true, force: true });
      fs.unlinkSync(tmpZip);
      res.json({ ok: true, files: files.length, backup: backup.name, message: 'Reiniciando…' });
      setTimeout(() => process.exit(0), 600);
    } catch(e) {
      try { fs.rmSync(restoreDir, { recursive: true, force: true }); } catch {}
      try { fs.unlinkSync(tmpZip); } catch {}
      res.status(500).json({ error: e.message });
    }
  }
);

app.delete('/api/backups/:name', (req, res) => {
  try {
    const target = backupPath(req.params.name);
    if (!target) return res.status(404).json({ error: 'Not found' });
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Delete ALL backups
app.delete('/api/backups', (req, res) => {
  try {
    // La carpeta suele ser un volumen montado: se vacía, no se borra
    backupDirs().forEach(d => fs.rmSync(path.join(BACKUPS_DIR, d), { recursive: true, force: true }));
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Compact history — trim each site to current maxHistory
app.post('/api/data/compact', (req, res) => {
  const cfg = loadConfig();
  const maxH = cfg.maxHistory || 500;
  let removed = 0;
  Object.keys(history).forEach(id => {
    const before = history[id].length;
    history[id] = history[id].slice(-maxH);
    removed += before - history[id].length;
  });
  saveHistory(history);
  res.json({ ok: true, removed });
});


// ─── Auth endpoints ───────────────────────────────────────────────
app.get('/api/auth/status', (req, res) => {
  const cfg = loadConfig();
  if (configUnreadable) return res.json({ authEnabled: true, authenticated: false, error: CONFIG_ERROR });
  const hasPassword = !!(cfg.auth?.passwordHash);
  // Check if currently authenticated
  let authenticated = false;
  if (hasPassword) {
    authenticated = validSession(req, cfg);
  }
  res.json({ authEnabled: hasPassword, authenticated: hasPassword ? authenticated : true, twoFactor: !!cfg.auth?.totp });
});

app.post('/api/auth/login', async (req, res) => {
  const buckets = loginBuckets(req);
  const remaining = loginLockedFor(buckets);
  if (remaining) return res.status(429).json({ error: `Demasiados intentos. Espera ${remaining}s.`, remaining });

  const cfg = loadConfig();
  if (configUnreadable) return res.status(503).json({ error: CONFIG_ERROR });
  if (!cfg.auth?.passwordHash) return res.status(400).json({ error: 'No password configured' });

  const { password } = req.body;
  if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'Password required' });

  countLogin(buckets);
  if (!await bcrypt.compare(password, cfg.auth.passwordHash)) {
    const used = loginAttempts.get(buckets[0].key)?.count || 0;
    return res.status(401).json({ error: 'Contraseña incorrecta', attemptsLeft: Math.max(0, MAX_ATTEMPTS - used) });
  }
  if (cfg.auth.totp) {
    const { code } = req.body;
    if (typeof code !== 'string' || !code.trim()) {
      uncountLogin(buckets);
      return res.status(401).json({ needCode: true, error: 'Escribe el código de tu aplicación' });
    }
    const failure = useSecondFactor(code);
    if (failure) {
      const used = loginAttempts.get(buckets[0].key)?.count || 0;
      return res.status(401).json({ needCode: true, error: failure, attemptsLeft: Math.max(0, MAX_ATTEMPTS - used) });
    }
  }
  forgiveLogin(buckets);
  res.json({ ok: true, token: newSession(loadConfig(), req) });
});

// Comprueba un código de la aplicación o uno de recuperación y lo gasta.
// Devuelve el motivo si no vale.
let _lastStep = 0;
function useSecondFactor(code) {
  const cfg = loadConfig(), totp = cfg.auth.totp;
  const secret = decrypt(totp.secret);
  const step = security.verifyCode(secret, code, _lastStep);
  if (step) { _lastStep = step; return null; }
  const hash = security.fingerprint(code);
  if ((totp.recovery || []).includes(hash)) {
    totp.recovery = totp.recovery.filter(h => h !== hash);
    saveConfig(cfg);
    return null;
  }
  // Restaurado en otra máquina: el secreto no se puede descifrar
  return secret ? 'Código incorrecto' : 'Tras restaurar la copia en otro equipo solo valen los códigos de recuperación';
}

app.post('/api/auth/logout', (req, res) => {
  const sid = sessionId(req, loadConfig());
  if (sid) sessions().close(sid);
  res.json({ ok: true });
});

// ─── Sesiones abiertas ────────────────────────────────────────────
app.get('/api/auth/sessions', (req, res) => {
  const current = sessionId(req, loadConfig());
  res.json({ sessions: sessions().list().map(({ id, created, seen, ip, agent }) => ({ id, created, seen, ip, agent, current: id === current })) });
});
app.delete('/api/auth/sessions', (req, res) => {
  sessions().closeAll(sessionId(req, loadConfig())); // todas menos esta
  res.json({ ok: true });
});
app.delete('/api/auth/sessions/:id', (req, res) => {
  if (!sessions().close(req.params.id)) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

// ─── Verificación en dos pasos ────────────────────────────────────
// Activarla o quitarla pide la contraseña, con el mismo límite de intentos
async function confirmPassword(req, res) {
  const cfg = loadConfig();
  if (!cfg.auth?.passwordHash) { res.status(400).json({ error: 'Primero pon una contraseña' }); return false; }
  const buckets = loginBuckets(req);
  const remaining = loginLockedFor(buckets);
  if (remaining) { res.status(429).json({ error: `Demasiados intentos. Espera ${remaining}s.`, remaining }); return false; }
  countLogin(buckets);
  if (typeof req.body?.password !== 'string' || !await bcrypt.compare(req.body.password, cfg.auth.passwordHash)) {
    res.status(403).json({ error: 'La contraseña no es correcta' });
    return false;
  }
  forgiveLogin(buckets);
  return true;
}
let _pendingTotp = null; // secreto a la espera del primer código
app.post('/api/auth/2fa/setup', async (req, res) => {
  if (!await confirmPassword(req, res)) return;
  _pendingTotp = { secret: security.newSecret(), until: Date.now() + 10 * 60000 };
  res.json({ secret: _pendingTotp.secret, uri: security.otpauth(_pendingTotp.secret, req.hostname || 'panel') });
});
app.post('/api/auth/2fa/enable', (req, res) => {
  if (!_pendingTotp || _pendingTotp.until < Date.now()) return res.status(400).json({ error: 'Ha pasado demasiado tiempo. Empieza de nuevo.' });
  const step = security.verifyCode(_pendingTotp.secret, req.body?.code || '');
  if (!step) return res.status(400).json({ error: 'Ese código no coincide. Comprueba la hora del móvil y del servidor.' });
  const cfg = loadConfig();
  const { codes, hashes } = security.newRecoveryCodes();
  const secret = encrypt(_pendingTotp.secret);
  if (!secret) return res.status(500).json({ error: 'No se pudo guardar el secreto' });
  cfg.auth = { ...cfg.auth, totp: { secret, recovery: hashes } };
  saveConfig(cfg);
  _pendingTotp = null;
  _lastStep = step;
  sessions().closeAll(sessionId(req, cfg)); // las demás entraron sin código
  res.json({ ok: true, recoveryCodes: codes });
});
app.delete('/api/auth/2fa', async (req, res) => {
  if (!await confirmPassword(req, res)) return;
  const cfg = loadConfig();
  delete cfg.auth.totp;
  saveConfig(cfg);
  res.json({ ok: true });
});

// Pública solo para crear la primera contraseña. Cambiarla exige sesión y la actual.
app.post('/api/auth/password', async (req, res) => {
  const { password, currentPassword } = req.body;
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'Mínimo 6 caracteres' });
  const before = loadConfig();
  if (configUnreadable) return res.status(503).json({ error: CONFIG_ERROR });
  if (before.auth?.enabled && before.auth.passwordHash) {
    if (!validSession(req, before)) return res.status(401).json({ error: 'Unauthorized' });
    if (typeof currentPassword !== 'string' || !await bcrypt.compare(currentPassword, before.auth.passwordHash)) {
      return res.status(403).json({ error: 'La contraseña actual no es correcta' });
    }
  }
  const hash = await bcrypt.hash(password, 12);
  const cfg = loadConfig();
  if (cfg.auth?.passwordHash !== before.auth?.passwordHash) return res.status(409).json({ error: 'La contraseña acaba de cambiar. Vuelve a entrar.' });
  cfg.auth = { ...cfg.auth, enabled: true, passwordHash: hash };
  saveConfig(cfg);
  sessions().closeAll();
  res.json({ ok: true, token: newSession(cfg, req) });
});

app.delete('/api/auth/password', requireAuth, (req, res) => {
  const cfg = loadConfig();
  cfg.auth = { enabled: false, passwordHash: '', jwtExpiry: '24h' };
  saveConfig(cfg);
  sessions().closeAll();
  res.json({ ok: true });
});

// ─── Diagnostics ──────────────────────────────────────────────────
const dns = require('dns').promises;

async function runDiagnostic(url) {
  const result = { url, ts: Date.now(), dns: null, ping: null, trace: null };
  let hostname;
  try { hostname = new URL(url).hostname; } catch { return { ...result, error: 'Invalid URL' }; }

  // DNS lookup
  try {
    const dnsStart = Date.now();
    const addrs = await dns.lookup(hostname, { all: true });
    result.dns = {
      hostname,
      addresses: addrs.map(a => a.address),
      resolveMs: Date.now() - dnsStart,
    };
    // Also get nameservers
    try {
      const ns = await dns.resolveNs(hostname).catch(() => []);
      result.dns.nameservers = ns;
    } catch {}
  } catch(e) {
    result.dns = { hostname, error: e.message, addresses: [] };
  }

  // Ping (HTTP HEAD)
  try {
    const pingStart = Date.now();
    await new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === 'https:' ? require('https') : require('http');
      const req = lib.request({
        hostname: bareHost(u.hostname), port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname || '/', method: 'HEAD', timeout: 8000,
        rejectUnauthorized: false,
      }, res => { resolve(res.statusCode); res.resume(); });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
      req.end();
    }).then(code => {
      result.ping = { latencyMs: Date.now() - pingStart, statusCode: code, reachable: code < 500 };
    });
  } catch(e) {
    result.ping = { latencyMs: Date.now() - result.ts, reachable: false, error: e.message };
  }

  // Traceroute (tracepath or traceroute, whichever available)
  try {
    // Sin bloquear: puede tardar 20 s, y mientras tanto hay que seguir atendiendo
    const host = hostname.replace(/^\[|\]$/g, '');
    if (!/^[a-z0-9_][\w.:-]*$/i.test(host)) throw new Error('Nombre de host no válido');
    const run = (cmd, args) => new Promise((ok, fail) => execFile(cmd, args, { timeout: 20000 }, (e, stdout) => (e && !stdout ? fail(e) : ok(stdout))));
    const out = await run('tracepath', ['-n', '-m', '15', host])
      .catch(e => { if (e.code !== 'ENOENT') throw e; return run('traceroute', ['-n', '-m', '15', '-w', '2', host]); })
      .catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (out !== null) {
      const hops = out.split('\n').slice(1).filter(Boolean).map(line => {
        const m = line.match(/^\s*(\d+).*?([\d.]+)\s+([\d.]+)\s*ms/);
        if (!m) return null;
        return { hop: parseInt(m[1]), ip: m[2], ms: parseFloat(m[3]) };
      }).filter(Boolean);
      result.trace = { hops, raw: out.split('\n').slice(0, 20).join('\n') };
    } else {
      result.trace = { error: 'tracepath/traceroute not available' };
    }
  } catch(e) {
    result.trace = { error: e.message.slice(0, 200) };
  }

  return result;
}

// Cache last diagnostic per site
const diagCache = {};
const diagRunning = new Set();

app.post('/api/diagnose/:id', async (req, res) => {
  const { sites } = loadSites();
  const site = sites.find(s => s.id === req.params.id);
  if (!site || hb.isHeartbeat(site)) return res.status(404).json({ error: 'Not found' });
  const result = await runDiagnostic(site.url);
  diagCache[site.id] = result;
  res.json(result);
});

app.get('/api/diagnose/:id', (req, res) => {
  res.json(diagCache[req.params.id] || null);
});

// Network routes (peer API + bootstrap endpoints)
registerNetworkRoutes(app, loadConfig);


// ─── Badges SVG ───────────────────────────────────────────────────
app.get('/badge/:name', (req, res) => {
  const name = req.params.name;
  // Find site by name (case-insensitive) or id
  const { sites } = loadSites();
  // Los sitios ocultos no existen para el público
  // Por nombre, id o equipo completo: buscar trozos de la dirección permitiría
  // adivinarla letra a letra
  const hostOf = url => { try { return new URL(url).hostname.toLowerCase(); } catch { return null; } };
  const wanted = name.toLowerCase();
  const site = sites.filter(s => s.public !== false).find(s =>
    s.name.toLowerCase() === wanted || s.id === name || [wanted, `www.${wanted}`].includes(hostOf(s.url))
  );
  const s = site ? status[site.id] : null;
  const up = s ? s.up : null;
  const color = up === true ? '#2affa0' : up === false ? '#ff3d6b' : '#4a4d6e';
  const label = up === true ? 'operativo' : up === false ? 'caído' : 'desconocido';
  const dot = up === true ? '●' : up === false ? '●' : '○';
  const siteName = site ? site.name : name.slice(0, 60);
  const safeName = siteName.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const textWidth = siteName.length * 6.5 + 20;
  const totalWidth = textWidth + 80;

  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'no-cache, max-age=60');
  res.send(`<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20">
    <rect width="${totalWidth}" height="20" rx="4" fill="#1a1c2e"/>
    <rect x="0" y="0" width="${textWidth}" height="20" rx="4" fill="#12141f"/>
    <rect x="${textWidth-4}" y="0" width="4" height="20" fill="#12141f"/>
    <text x="10" y="14" font-family="monospace" font-size="11" fill="#dde0f5">${safeName}</text>
    <text x="${textWidth + 8}" y="14" font-family="monospace" font-size="11" fill="${color}">${dot} ${label}</text>
  </svg>`);
});

// ─── Releases ─────────────────────────────────────────────────────
// Versiones publicadas en GitHub, consultadas como mucho una vez por hora. Así la
// lista y el aviso de actualización no dependen de mantener releases.json al día.
const RELEASES_API = 'https://api.github.com/repos/8aws/statusmon/releases?per_page=100';
let publishedReleases = [], publishedCheckedAt = 0, publishedRequest = null, publishedFailed = false;

function fetchJson(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const r = https.get(url, { timeout: 5000, headers: { 'User-Agent': 'StatusMon', Accept: 'application/vnd.github+json' } }, res => {
      // GitHub redirige si el repositorio cambia de nombre
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects) {
        res.resume();
        return resolve(fetchJson(new URL(res.headers.location, url).href, redirects - 1));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { reject(e); }
      });
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('Timeout')));
  });
}

function getPublishedReleases() {
  if (Date.now() < publishedCheckedAt) return Promise.resolve(publishedReleases);
  publishedRequest = publishedRequest || fetchJson(RELEASES_API).then(list => {
    publishedReleases = list.filter(r => !r.draft && !r.prerelease && /^v\d/.test(r.tag_name || '')).map(r => {
      const zip = (r.assets || []).find(a => isReleaseZip(a.name));
      const sig = zip && (r.assets || []).find(a => a.name === `${zip.name}.sig`);
      return {
        version: r.tag_name.slice(1),
        date: (r.published_at || '').slice(0, 10),
        title: r.name || r.tag_name,
        changelog: r.html_url,
        ...(zip ? { downloadUrl: zip.browser_download_url, size: zip.size } : {}),
        ...(sig ? { sigUrl: sig.browser_download_url } : {}),
        available: !!zip,
      };
    });
    publishedCheckedAt = Date.now() + 60 * 60 * 1000;
    publishedFailed = false;
  }).catch(e => {
    publishedCheckedAt = Date.now() + 5 * 60 * 1000; // sin conexión: se queda lo último que se supo
    publishedFailed = true;
    console.warn('[releases] GitHub no disponible:', e.message);
  }).then(() => { publishedRequest = null; return publishedReleases; });
  return publishedRequest;
}

app.get('/api/releases', async (req, res) => {
  // RELEASES_DIR = DATA_DIR/releases/ — bind-mounted, persists across updates
  const releasesJson = path.join(__dirname, '../public/releases.json');

  // Scan actual ZIP files in RELEASES_DIR (bind-mounted, persists across updates)
  let scannedFiles = [];
  if (fs.existsSync(RELEASES_DIR)) {
    scannedFiles = fs.readdirSync(RELEASES_DIR)
      .filter(isReleaseZip)
      .map(f => {
        const version = releaseZipVersion(f);
        const stat = fs.statSync(path.join(RELEASES_DIR, f));
        return {
          version,
          filename: f,
          size: stat.size,
          downloadUrl: '/releases/' + f,
          date: stat.mtime.toISOString().slice(0,10),
        };
      })
      .sort((a, b) => b.version.localeCompare(a.version, undefined, {numeric:true}));
  }

  // Merge with releases.json metadata (descriptions etc)
  let metadata = { releases: [] };
  if (fs.existsSync(releasesJson)) {
    try { metadata = JSON.parse(fs.readFileSync(releasesJson, 'utf8')); } catch {}
  }

  // Lo publicado manda en fecha y descarga; releases.json aporta título y descripción
  const published = await getPublishedReleases();
  const allMeta = (metadata.releases || []).map(m => {
    const p = published.find(r => r.version === m.version);
    // Una versión que aún no está publicada no tiene descarga que ofrecer
    if (!p) return published.length ? { ...m, downloadUrl: undefined, changelog: undefined, available: false } : { ...m };
    return { ...p, ...m, date: p.date, downloadUrl: p.downloadUrl || m.downloadUrl, size: p.size || m.size, available: p.available };
  });
  published.forEach(r => { if (!allMeta.find(m => m.version === r.version)) allMeta.push({ ...r }); });

  // Ensure the currently running version is always present in the list
  if (!allMeta.find(m => m.version === APP_VERSION)) {
    allMeta.push({
      version: APP_VERSION,
      title: releaseName(APP_VERSION),
      date: new Date().toISOString().slice(0, 10),
    });
  }

  const merged = allMeta.map(r => {
    const scanned = scannedFiles.find(s => s.version === r.version);
    const isCurrent = r.version === APP_VERSION;
    return {
      ...r,
      ...(scanned ? { downloadUrl: scanned.downloadUrl, size: scanned.size } : {}),
      // Running version is always "available" — it's what's running right now
      available: scanned ? true : (isCurrent ? true : (r.available || false)),
      current: isCurrent,
    };
  });

  // Add scanned files not in metadata
  scannedFiles.forEach(s => {
    if (!merged.find(r => r.version === s.version)) {
      merged.push({ version: s.version, title: releaseName(s.version), date: s.date, downloadUrl: s.downloadUrl, size: s.size, available: true, current: s.version === APP_VERSION });
    }
  });

  merged.sort((a, b) => b.version.localeCompare(a.version, undefined, {numeric:true}));

  res.json({
    releases: merged,
    currentVersion: APP_VERSION,
    scannedFiles: scannedFiles.length,
    scannedSize: scannedFiles.reduce((a, f) => a + f.size, 0),
    source: published.length ? 'merged' : 'local',
  });
});

// ─── About / community stats ──────────────────────────────────────
app.get('/api/about', (req, res) => {
  const cfg = loadConfig();
  const { getAllPeers, getActivePeers } = require('./network/peers');
  let networkStats = { activePeers: 0, totalPeers: 0 };
  try {
    if (cfg.network?.enabled) {
      const active = getActivePeers().length;
      networkStats = { nodes: active + 1, activePeers: active, totalPeers: getAllPeers().length }; // +1: este nodo
    }
  } catch {}
  res.json({
    version: APP_VERSION,
    networkEnabled: cfg.network?.enabled || false,
    networkStats,
  });
});

// ─── Heartbeat ping (público — lo llaman cron y scripts) ─────────
// GET|POST /api/heartbeat/<token>/ping[?status=ok|fail][&msg=texto]
// Se identifica por el token secreto, nunca por el id: los ids son públicos
// (/api/status/public) y cualquiera podría tapar un fallo con un ping falso.
function heartbeatPing(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const token = req.params.token;
  const site = loadSites().sites.find(s => hb.isHeartbeat(s) && s.pingToken && s.pingToken === token);
  if (!site) return res.status(404).json({ error: 'Not found' });
  const st = req.query.status === undefined ? 'ok' : String(req.query.status).toLowerCase();
  if (st !== 'ok' && st !== 'fail') return res.status(400).json({ error: 'status debe ser "ok" o "fail"' });

  const ts = Date.now();
  const number = (v, max) => (/^\d+(\.\d+)?$/.test(String(v ?? '')) && Number(v) <= max ? Number(v) : null);
  const size = number(req.query.size, 1e15), duration = number(req.query.duration, 1e7);
  hb.ping(site.id, { ok: st === 'ok', message: hb.cleanMessage(req.query.msg), size, duration }, ts);
  const result = hb.evaluate(site, ts);
  setHeartbeatStatus(site, result, ts);
  res.json({ ok: true, status: st, ts });
  if (site.paused) return; // se guarda la señal, pero no cuenta ni avisa
  // Antes de anotar la de ahora: se compara con las anteriores
  const small = st === 'ok' && size !== null ? tooSmall(site, size) : null;
  recordHeartbeat(site, result, ts, { size, duration });
  if (small && !isMuted(site) && !site.maintenance && !inMaintenanceWindow(site) && !loadConfig().maintenanceMode) {
    notify(site, { up: true, detail: small }, 'size_warn', { title: `🟠 ${site.name}`, body: small });
  }
  // Después de responder: un webhook lento no debe retener al script
  handleAlerts(site, result).catch(e => console.warn('[heartbeat] aviso fallido:', e.message));
}
app.get('/api/heartbeat/:token/ping', heartbeatPing);
app.post('/api/heartbeat/:token/ping', heartbeatPing);

// ─── SLA report ───────────────────────────────────────────────────
app.get('/api/sla/:id', (req, res) => {
  const { sites } = loadSites();
  const site = sites.find(s => s.id === req.params.id);
  if (!site) return res.status(404).json({ error: 'Not found' });
  const h = history[req.params.id] || [];
  const { period = 'monthly', year, month } = req.query;

  let from, to, label;
  const now = Date.now();
  if (period === 'monthly' && year && month) {
    from  = new Date(parseInt(year), parseInt(month) - 1, 1).getTime();
    to    = new Date(parseInt(year), parseInt(month), 1).getTime();
    label = `${year}-${String(month).padStart(2, '0')}`;
  } else if (period === '7d') {
    from = now - 7 * 86400000; to = now; label = 'last-7d';
  } else {
    from = now - 30 * 86400000; to = now; label = 'last-30d';
  }

  const filtered  = h.filter(e => e.ts >= from && e.ts < to);
  const checks    = counted(filtered);
  const upCount   = checks.filter(e => e.up).length;
  const downCount = checks.length - upCount;
  const uptimePct = checks.length ? +(upCount / checks.length * 100).toFixed(4) : null;

  // Periodos sin responder: las caídas y, aparte, las paradas por mantenimiento
  const periods = wanted => {
    const out = [];
    let start = null;
    for (const e of filtered) {
      const inside = !e.up && !!e.planned === wanted;
      if (inside && start === null) start = e.ts;
      if (!inside && start !== null) { out.push({ from: start, to: e.ts, durationMs: e.ts - start }); start = null; }
    }
    if (start !== null) out.push({ from: start, to: now, durationMs: now - start });
    return out;
  };
  const outages = periods(false), stops = periods(true);
  const totalDowntimeMs  = outages.reduce((a, o) => a + o.durationMs, 0);
  const totalStopMs      = stops.reduce((a, o) => a + o.durationMs, 0);

  if (req.query.format === 'csv') {
    const name = site.name.replace(/[^a-z0-9]/gi, '_');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="sla-${name}-${label}.csv"`);
    const rows = ['period,site,total_checks,up_checks,down_checks,uptime_pct,downtime_min,outages,maintenance_stop_min,maintenance_stops'];
    rows.push([label, site.name, checks.length, upCount, downCount, uptimePct ?? '', Math.round(totalDowntimeMs / 60000), outages.length, Math.round(totalStopMs / 60000), stops.length].join(','));
    // Outage detail rows
    if (outages.length) {
      rows.push('');
      rows.push('outage_from,outage_to,duration_min');
      outages.forEach(o => rows.push([new Date(o.from).toISOString(), new Date(o.to).toISOString(), Math.round(o.durationMs / 60000)].join(',')));
    }
    return res.send(rows.join('\n'));
  }

  res.json({ site: site.name, period: label, from, to, total: checks.length, upCount, downCount, uptimePct, totalDowntimeMs, totalDowntimeMin: Math.round(totalDowntimeMs / 60000), outages, stops, totalStopMs });
});

// ─── Push notification endpoints ──────────────────────────────────
app.get('/api/push/vapid-key', (req, res) => {
  if (!push) return res.status(503).json({ error: 'Push not available' });
  const key = push.getPublicKey();
  if (!key) return res.status(503).json({ error: 'Push not initialized' });
  res.json({ publicKey: key });
});

app.post('/api/push/subscribe', requireAuth, (req, res) => {
  if (!push) return res.status(503).json({ error: 'Push not available' });
  const sub = req.body;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth)
    return res.status(400).json({ error: 'Invalid subscription object' });
  const count = push.addSubscription(sub);
  res.json({ ok: true, total: count });
});

// El navegador puede tener suscripción solo como visitante: el panel lo pregunta
app.post('/api/push/check', requireAuth, (req, res) => {
  res.json({ registered: !!push && push.hasSubscription(String(req.body?.endpoint || '')) });
});

app.delete('/api/push/subscribe', requireAuth, (req, res) => {
  if (!push) return res.status(503).json({ error: 'Push not available' });
  const { endpoint } = req.body;
  if (!endpoint) return res.status(400).json({ error: 'endpoint required' });
  push.removeSubscription(endpoint);
  res.json({ ok: true });
});

app.get('/api/push/status', requireAuth, (req, res) => {
  if (!push) return res.json({ available: false });
  res.json({ available: true, subscriptions: push.getSubscriptionCount() });
});

app.delete('/api/push/subscriptions', requireAuth, (req, res) => {
  if (!push) return res.status(404).json({ error: 'Push no disponible' });
  push.clearAllSubscriptions();
  res.json({ ok: true });
});

// POST /api/mail/test — envía email de prueba con la config actual
app.post('/api/mail/test', requireAuth, async (req, res) => {
  const cfg = loadConfig();
  const smtp = cfg.smtp;
  if (!smtp.enabled || !smtp.to) return res.status(400).json({ error: 'Email no activado o sin destinatario' });
  try {
    await sendEmail(cfg, { name: 'Test StatusVerse', url: 'https://statusverse' }, { up: true, responseTime: 0 }, 'test');
    res.json({ ok: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Informes mensuales y páginas por cliente ─────────────────────
const CLIENTS_FILE = path.join(DATA_DIR, 'clients.json');
const validClient = c => c && typeof c.id === 'string' && typeof c.slug === 'string' && Array.isArray(c.services) && Array.isArray(c.tags);
let clients = [];
try { clients = JSON.parse(fs.readFileSync(CLIENTS_FILE, 'utf8')).filter(validClient); }
catch (e) {
  if (e.code !== 'ENOENT') {
    console.error(`[data] clients.json unreadable (${e.message}); recovering`);
    preserveCorrupt(CLIENTS_FILE);
    clients = (recoverFromBackup('clients.json')?.data || []).filter(validClient);
  }
}
const saveClients = () => atomicWriteFileSync(CLIENTS_FILE, JSON.stringify(clients));

// ─── Histórico a largo plazo ──────────────────────────────────────
const history_ = require('./archive')(DATA_DIR, atomicWriteFileSync);

// Primero se escribe el histórico; si falla, todo sigue donde estaba
function archiveOld(now = Date.now()) {
  const cutoff = dayOf(now - daily.KEEP * 86400000);
  const days = daily.older(dailyStats, cutoff);
  const gone = incidentLog.expired(incidents, now);
  const said = announcements.expired(notices, now);
  if (!Object.keys(days).length && !gone.length && !said.length) return;
  try {
    history_.add({ daily: days, incidents: gone, notices: said, names: Object.fromEntries(loadSites().sites.map(s => [s.id, s.name])) });
  } catch (e) { return console.error('[histórico] no se ha podido guardar:', e.message); }
  daily.drop(dailyStats, cutoff);
  const out = new Set([...gone, ...said]);
  incidents = incidents.filter(i => !out.has(i));
  notices = notices.filter(a => !out.has(a));
  flushHistoryNow();
  saveIncidents();
  saveNotices();
}

// Lo archivado que puede tocar un mes: su año y el anterior (una caída larga)
function archivedFor(month) {
  const out = { daily: {}, incidents: [], notices: [], names: {} };
  const year = Number(month.slice(0, 4));
  for (const y of [year - 1, year]) {
    try {
      const data = history_.load(String(y));
      if (!data) continue;
      for (const [id, days] of Object.entries(data.daily)) out.daily[id] = { ...out.daily[id], ...days };
      out.incidents.push(...data.incidents);
      out.notices.push(...data.notices);
      Object.assign(out.names, data.names);
    } catch (e) { console.error(`[histórico] no se puede leer ${y}:`, e.message); }
  }
  return out;
}
function archivedMonths(ids) {
  const found = [];
  for (const year of history_.years()) {
    try {
      const { daily: days } = history_.load(year);
      found.push(...monthly.months(days, ids || Object.keys(days), null).filter(Boolean));
    }
    catch (e) { console.error(`[histórico] no se puede leer ${year}:`, e.message); }
  }
  return found;
}

// Sin mes pedido (o sin datos de él), el último cerrado; si no lo hay, el actual.
// everything: el informe de todo, que incluye lo que ya no existe pero se archivó
function monthlyReport(sites, month, { shown = notices, everything = false } = {}) {
  const now = Date.now();
  const current = dayOf(now).slice(0, 7);
  const ids = everything ? [...new Set([...sites.map(s => s.id), ...Object.keys(dailyStats)])] : sites.map(s => s.id);
  const available = [...new Set([...monthly.months(dailyStats, ids, current), ...archivedMonths(everything ? null : ids)])].sort().reverse();
  const chosen = available.includes(month) ? month : available.find(m => m < current) || current;
  const old = archivedFor(chosen);
  const known = new Map(sites.map(s => [s.id, { id: s.id, name: s.name, kind: siteKind(s) }]));
  if (everything) for (const id of Object.keys(old.daily)) if (!known.has(id) && old.names[id]) known.set(id, { id, name: old.names[id], kind: 'web' });
  const days = {};
  for (const id of known.keys()) days[id] = { ...old.daily[id], ...dailyStats[id] };
  const report = monthly.build({
    month: chosen, zone: maintenanceZone(loadConfig()), daily: days, incidents: old.incidents.concat(incidents), now,
    sites: [...known.values()],
  });
  const names = new Map([...known.values()].map(s => [s.id, s.name]));
  const published = old.notices.filter(a => everything || a.services.length || a.clients).concat(shown);
  report.notices = announcements.visible(published, names, { now, from: report.from, to: report.to }).reverse()
    .map(a => ({ kind: a.kind, title: a.title, start: a.start, end: a.end, services: a.services }));
  report.months = available;
  return report;
}

// Un aviso general no llega a las páginas de cliente si no se marca
const clientNotices = () => notices.filter(a => a.services.length || a.clients);

// Lo que se enseña de la marca; nunca la clave ni qué servicios tiene dentro
const brandOf = c => ({ name: c.name, logo: c.logo, accent: c.accent, theme: c.theme, intro: c.intro, website: c.website, credit: c.credit });
const ownBrand = () => ({ name: loadConfig().statusPage?.title || '', logo: '', accent: '', theme: 'light', intro: '', website: '', credit: true });

// La misma respuesta si no existe o si la clave no vale: no se sabe qué clientes hay
function clientFor(req, res) {
  const client = clients.find(c => c.slug === req.params.slug);
  res.setHeader('Cache-Control', 'no-store');
  if (client && clientPages.allows(client, req.query.k)) return client;
  res.status(404).json({ error: 'No encontrado' });
  return null;
}

app.get('/api/client/:slug', (req, res) => {
  const client = clientFor(req, res);
  if (!client) return;
  const sites = clientPages.sitesOf(client, loadSites().sites).filter(s => !s.paused);
  const rows = new Map(integrationRows().map(r => [r.id, r]));
  const names = new Map(sites.map(s => [s.id, s.name]));
  const today = dayOf(Date.now());
  res.json({
    brand: brandOf(client), today, checkedAt: Date.now(),
    services: sites.map(s => {
      const r = rows.get(s.id);
      return {
        name: s.name, kind: r.kind, state: r.state, uptime24h: r.uptime24h,
        responseTime: r.kind === 'task' ? null : publicStats(s.id)?.mean ?? null,
        days: daily.lastDays(dailyStats, s.id, today),
      };
    }),
    incidents: incidentLog.visible(incidents, names),
    announcements: announcements.visible(clientNotices(), names),
    maintenances: upcomingMaintenance(sites, maintenanceZone(loadConfig())),
  });
});
app.get('/api/client/:slug/report', (req, res) => {
  const client = clientFor(req, res);
  if (!client) return;
  res.json({ brand: brandOf(client), report: monthlyReport(clientPages.sitesOf(client, loadSites().sites), req.query.month, { shown: clientNotices() }) });
});

app.get('/api/report/monthly', (req, res) => {
  const client = req.query.client ? clients.find(c => c.id === req.query.client) : null;
  if (req.query.client && !client) return res.status(404).json({ error: 'Ese cliente ya no existe' });
  const all = loadSites().sites;
  res.json({
    brand: client ? brandOf(client) : ownBrand(),
    report: monthlyReport(client ? clientPages.sitesOf(client, all) : all, req.query.month, client ? { shown: clientNotices() } : { everything: true }),
  });
});

// Los años archivados y su contenido, para guardarlo fuera o consultarlo
app.get('/api/archive', (req, res) => res.json({ years: history_.years() }));
app.get('/api/archive/:year', (req, res) => {
  let data = null;
  try { if (/^\d{4}$/.test(req.params.year)) data = history_.load(req.params.year); }
  catch (e) { console.error('[histórico]', e.message); return res.status(500).json({ error: 'No se puede abrir ese histórico' }); }
  if (!data) return res.status(404).json({ error: 'No encontrado' });
  res.setHeader('Content-Disposition', `attachment; filename="historico-${req.params.year}.json"`);
  res.json(data);
});

// El informe de un cliente por correo: texto y, si hay dirección pública, su enlace
async function sendClientReport(client, month) {
  const cfg = loadConfig();
  if (!client.email) throw new Error(tn('Ese cliente no tiene correo'));
  if (!mailReady(cfg.smtp)) throw new Error(tn('Falta configurar el correo en Ajustes → Notificaciones'));
  const report = monthlyReport(clientPages.sitesOf(client, loadSites().sites), month, { shown: clientNotices() });
  if ((month && report.month !== month) || !report.services.length) return null;
  const locale = i18n.info(notifyLang()).locale;
  const base = publicBase(cfg.publicUrl);
  const link = base ? `${base}/cliente/${client.slug}/informe?${new URLSearchParams({ ...(client.private ? { k: client.key } : {}), month: report.month })}` : null;
  const when = new Date(`${report.month}-15T00:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sender = cfg.statusPage?.title || 'StatusVerse';
  const text = [
    weekly.monthText(report, { t: tn, locale, link }),
    report.partial ? tn('Mes en curso: datos hasta hoy.') : '',
    `-- \n${sender}`,
  ].filter(Boolean).join('\n\n');
  await sendMail(cfg.smtp, `${client.name} — ${tn('Informe de {0}', when)}`, text, { to: client.email, name: sender });
  return report;
}

// Envía y deja apuntado cómo fue. El cliente puede haber cambiado mientras tanto
async function deliverClientReport(id, month) {
  const client = () => clients.find(c => c.id === id);
  if (!client()) return null;
  const note = sent => { const c = client(); if (c) { c.sent = { ...c.sent, ...sent, ts: Date.now() }; saveClients(); } };
  try {
    const report = await sendClientReport(client(), month);
    // Un mes a medias no cuenta como enviado: el completo saldrá el día 1
    if (report) note({ error: '', ...(report.partial ? {} : { month: report.month }) });
    return report;
  } catch (e) {
    note({ error: e.message.slice(0, 200) });
    throw e;
  }
}

const clientAttempts = new Map(); // cliente → último intento
let sendingClients = false;
// Días 1 a 3, a quien lo tenga activado; si falla, se reintenta cada hora
async function autoSendClients(previous) {
  if (sendingClients) return;
  sendingClients = true;
  try {
    for (const { id } of clients.filter(c => c.autoSend && c.email && c.sent?.month !== previous)) {
      if (Date.now() - (clientAttempts.get(id) || 0) < 3600000) continue;
      clientAttempts.set(id, Date.now());
      try { await deliverClientReport(id, previous); }
      catch (e) { console.warn('[informes] no se ha podido enviar a un cliente:', e.message); }
    }
  } finally { sendingClients = false; }
}

const findClient = (req, res) => {
  const item = clients.find(c => c.id === req.params.id);
  if (!item) res.status(404).json({ error: 'Ese cliente ya no existe' });
  return item;
};
function storeClient(req, res, previous) {
  const { item, error } = clientPages.clean(req.body, loadSites().sites.map(s => s.id), clients, previous);
  if (error) return res.status(400).json({ error });
  if (previous) clients[clients.indexOf(previous)] = item; else clients.push(item);
  saveClients();
  res.json(item);
}
app.get('/api/clients', (req, res) => {
  const cfg = loadConfig();
  res.json({ list: clients, base: publicBase(cfg.publicUrl), mail: mailReady(cfg.smtp) });
});
// Envío a mano: el último mes cerrado o, si aún no hay, lo que va del actual
app.post('/api/clients/:id/send', async (req, res) => {
  const item = findClient(req, res);
  if (!item) return;
  try {
    const report = await deliverClientReport(item.id);
    if (!report) return res.status(400).json({ error: 'Todavía no hay datos que enviar' });
    res.json({ ok: true, month: report.month });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/clients', (req, res) => storeClient(req, res, null));
app.put('/api/clients/:id', (req, res) => {
  const item = findClient(req, res);
  if (item) storeClient(req, res, item);
});
// Enlace nuevo: el anterior deja de funcionar
app.post('/api/clients/:id/key', (req, res) => {
  const item = findClient(req, res);
  if (!item) return;
  item.key = clientPages.newKey();
  saveClients();
  res.json(item);
});
app.delete('/api/clients/:id', (req, res) => {
  const item = findClient(req, res);
  if (!item) return;
  clients.splice(clients.indexOf(item), 1);
  saveClients();
  res.json({ ok: true });
});

// El enlace lleva la clave: que no viaje como referente a otros sitios ni se indexe
const privatePage = file => (req, res) => {
  headers.embeddable(res);
  res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' });
  res.sendFile(path.join(__dirname, '../public', file));
};
app.get('/cliente/:slug', privatePage('client.html'));
app.get('/cliente/:slug/informe', privatePage('report.html'));
app.get('/informe', privatePage('report.html'));

// ─── Imagen y etiquetas al compartir el enlace ────────────────────
const share = require('./share')(DATA_DIR, fs, atomicWriteFileSync);
app.get('/share.jpg', (req, res) => {
  const image = share.file();
  res.sendFile(path.basename(image), { root: path.dirname(image), maxAge: 3600 * 1000 });
});
app.put('/api/share-image', (req, res) => {
  if (!share.save(req.body?.image)) return res.status(400).json({ error: 'La imagen no es válida o pesa demasiado' });
  res.json({ ok: true });
});
// La página de estado, con sus etiquetas ya puestas: quien las lee para la
// vista previa no ejecuta JavaScript
function sendStatusPage(req, res, tag) {
  const cfg = loadConfig();
  const t = key => i18n.t(cfg.language || 'es', key);
  const host = /^[\w.\-]+(:\d+)?$|^\[[0-9a-f:]+\](:\d+)?$/i.test(req.get('host') || '') ? req.get('host') : 'localhost';
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol;
  const base = publicBase(cfg.publicUrl) || `${proto}://${host}`;
  // La etiqueta sale de la dirección: solo se repite si es de algo publicado
  const known = tag && loadSites().sites.some(s => s.public !== false && (s.tags || []).some(x => x.toLowerCase() === tag.toLowerCase()));
  headers.embeddable(res);
  res.type('html').send(share.page(fs.readFileSync(path.join(__dirname, '../public/status.html'), 'utf8'), {
    title: `${known ? `${tag} · ` : ''}${cfg.statusPage?.title || t('Estado de los servicios')}`,
    description: t('Disponibilidad de los servicios en tiempo real'),
    url: `${base}/status${known ? `/${encodeURIComponent(tag)}` : ''}`,
    image: `${base}/share.jpg?v=${share.version()}`,
  }));
}

// ─── Page routes ──────────────────────────────────────────────────

// ─── Page routes ──────────────────────────────────────────────────
// Root → public status page
app.get('/', (req, res) => sendStatusPage(req, res));
app.get('/status/rss.xml', (req, res) => {
  const cfg = loadConfig();
  const hidden = cfg.statusPage?.showIncidents === false;
  // La dirección configurada; si no, la pedida, siempre que sea un nombre normal
  const host = /^[\w.\-]+(:\d+)?$|^\[[0-9a-f:]+\](:\d+)?$/i.test(req.get('host') || '') ? req.get('host') : 'localhost';
  const base = publicBase(cfg.publicUrl) || `${req.protocol}://${host}`;
  const tag = typeof req.query.tag === 'string' ? req.query.tag : null;
  const lang = i18n.pick(req);
  const t = (key, ...args) => i18n.t(lang, key, ...args);
  const { sites } = loadSites();
  // Ocultar las incidencias no oculta lo que se publica a mano
  const icons = { info: '📣', incident: '⚠️', maintenance: '🛠' };
  const extra = publicNotices(sites, tag).flatMap(a => [
    { id: `notice-${a.id}`, ts: a.createdAt, title: `${icons[a.kind]} ${a.title}`, text: [a.text, a.services.join(', ')].filter(Boolean).join('\n') || a.title },
    ...a.updates.map(u => ({ id: `notice-${a.id}-${u.ts}`, ts: u.ts, title: `${icons[a.kind]} ${a.title}`, text: u.text })),
  ]);
  if (hidden && !extra.length) return res.status(404).send('Not found');
  res.vary('Cookie').vary('Accept-Language').type('application/rss+xml').send(incidentLog.rss(hidden ? [] : publicIncidents(sites, tag), {
    title: cfg.statusPage?.title || t('Estado de los servicios'), link: `${base}/status`, span: hb.fmtSpan, t, lang, extra,
  }));
});

app.get('/status', (req, res) => sendStatusPage(req, res));
app.get('/status/:tag', (req, res) => sendStatusPage(req, res, req.params.tag));

// Admin panel (requires auth handled client-side)
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, '../public/admin.html')));
app.get('/about', (req, res) => res.sendFile(path.join(__dirname, '../public/about.html')));
app.get('/network', (req, res) => res.sendFile(path.join(__dirname, '../public/network.html')));

// Serve releases from DATA_DIR/releases/ (bind-mounted, persists across updates)
app.use('/releases', require('express').static(RELEASES_DIR));

// /releases/latest → redirect to latest zip
app.get('/releases/latest', (req, res) => {
  try {
    const files = fs.readdirSync(RELEASES_DIR)
      .filter(isReleaseZip)
      .sort((a, b) => byVersionDesc(releaseZipVersion(a), releaseZipVersion(b)));
    if (!files.length) return res.status(404).json({ error: 'No releases found' });
    res.redirect('/releases/' + files[0]);
  } catch {
    res.status(404).json({ error: 'No releases found' });
  }
});

// Widget (embeddable iframe)
const embedded = file => (req, res) => { headers.embeddable(res); res.sendFile(path.join(__dirname, '../public', file)); };
app.get('/pantalla', embedded('wall.html'));
app.get('/widget', embedded('widget.html'));
app.get('/widget/:tag', embedded('widget.html'));

// Tag filter routes — must be after all /api/* routes
app.get('/:tag', (req, res, next) => {
  const reserved = ['admin','widget','login','manifest.json','sw.js','icon-192.svg','icon-512.svg'];
  if (reserved.includes(req.params.tag) || req.params.tag.includes('.')) return next();
  sendStatusPage(req, res, req.params.tag);
});

// Errores no previstos: al cliente, un mensaje; el detalle, solo al registro
app.use((err, req, res, next) => {
  const code = err.status || err.statusCode;
  const status = code >= 400 && code < 600 ? code : 500;
  // La ruta declarada y no la pedida: la de los pings lleva un token
  if (status >= 500) console.error(`[error] ${req.method} ${req.route?.path || req.path}:`, err.stack || err);
  if (res.headersSent) return next(err);
  res.status(status).json({ error: status === 413 ? 'Envío demasiado grande' : status < 500 ? 'Petición no válida' : 'Error interno' });
});

// Flush history on graceful shutdown
function shutdownFlush() {
  flushHistoryNow();
  // Un «caído» que seguía sin entregarse no cuenta como avisado
  saveAlertState(new Set([...deliveries.keys()].map(k => k.slice(k.indexOf(' ') + 1))));
  // Flush metrics history to disk
  if (metricsHistory.length > 0) {
    try { atomicWriteFileSync(METRICS_FILE, JSON.stringify(metricsHistory)); } catch {}
  }
  // Always save peers on shutdown regardless of peersMemoryOnly
  try { netPeers.savePeers(); } catch {}
  process.exit(0);
}
process.on('SIGTERM', shutdownFlush);
process.on('SIGINT', shutdownFlush);

// Red de seguridad: un error aislado (p.ej. una URL malformada en un check, un
// webhook roto) NUNCA debe tumbar el monitor entero ni provocar un bucle de
// reinicios. Lo registramos y seguimos vivos.
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException] error no capturado — la app sigue en marcha:', (err && err.stack) || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection] promesa rechazada sin manejar — la app sigue en marcha:', (reason && reason.stack) || reason);
});

app.listen(PORT, () => {
  console.log(`StatusVerse v${APP_VERSION} :${PORT}`);
  if (push) {
    const cfg = loadConfig();
    push.init(DATA_DIR, cfg.smtp?.from ? `mailto:${cfg.smtp.from}` : undefined);
    console.log(`Push VAPID ready (public key: ${push.getPublicKey()?.slice(0, 12)}…)`);
  }
  initNetwork();
  autoDetectContinent();
  loadSitesReady();
  runChecks();
  scheduleChecks();
  scheduleNasRefresh();
  scheduleMetrics();
  scheduleAutoBackup();
  scheduleSafetyFlush();
  const tidy = () => { try { archiveOld(); } catch (e) { console.error('[histórico]', e.message); } };
  setTimeout(tidy, 20000);
  setInterval(tidy, 6 * 3600000);
  setTimeout(() => checkHost().catch(() => {}), 5000);
  setInterval(() => checkHost().catch(e => console.warn('[servidor]', e.message)), 60000);
  setTimeout(() => { beatWatchdog(true).catch(() => {}); checkReport(); }, 10000);
  setInterval(() => beatWatchdog().catch(() => {}), 30000);
  setInterval(checkReport, 60000);
  boot.confirm(); // la versión recién instalada ha arrancado
  setTimeout(() => { try { reportUpdate(); } catch (e) { console.warn('[update]', e.message); } }, 25000);
  const cosmosTick = () => checkCosmos().catch(e => console.warn('[cosmos]', e.message));
  setTimeout(cosmosTick, 15000);
  setInterval(cosmosTick, 60000);
  const versionTick = () => checkVersion().then(() => autoUpdate()).catch(e => console.warn('[version]', e.message));
  setTimeout(versionTick, 30000);
  setInterval(versionTick, 3600000);
  setTimeout(() => checkDomains().catch(() => {}), 8000);
  setInterval(() => checkDomains().catch(e => console.warn('[dominios]', e.message)), 3600000);
  refreshExternalTime();
  setInterval(refreshExternalTime, 5 * 60 * 1000); // refresca el offset NTP cada 5 min
});
