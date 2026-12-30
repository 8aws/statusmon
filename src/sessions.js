// ─── Sesiones abiertas ────────────────────────────────────────────
// Cada acceso queda anotado para poder verlo y cerrarlo. Un token cuya sesión
// no está aquí no vale.
const crypto = require('crypto');

const MAX = 50;
const SEEN_EVERY = 5 * 60000;

function create({ load, save }) {
  let list = [];
  try { const data = load(); if (Array.isArray(data)) list = data.filter(s => s && typeof s.id === 'string'); } catch {}
  const persist = () => { try { save(list); } catch (e) { console.warn('[sesiones] no se pudieron guardar:', e.message); } };
  const prune = now => { list = list.filter(s => !(s.expires <= now)).slice(-MAX); };

  return {
    open({ ip, agent, ttl }, now = Date.now()) {
      const session = { id: crypto.randomBytes(12).toString('hex'), created: now, seen: now, expires: now + ttl, ip, agent: String(agent || '').slice(0, 300) };
      prune(now);
      list.push(session);
      prune(now);
      persist();
      return session.id;
    },
    // true si sigue abierta; anota de paso que se ha usado
    touch(id, ip, now = Date.now()) {
      const s = list.find(x => x.id === id);
      if (!s || s.expires <= now) return false;
      if (now - s.seen > SEEN_EVERY || s.ip !== ip) { s.seen = now; s.ip = ip; persist(); }
      return true;
    },
    close(id) {
      const before = list.length;
      list = list.filter(s => s.id !== id);
      if (list.length !== before) persist();
      return list.length !== before;
    },
    closeAll(except) {
      list = list.filter(s => s.id === except);
      persist();
    },
    list(now = Date.now()) {
      prune(now);
      return [...list].sort((a, b) => b.seen - a.seen);
    },
  };
}

module.exports = { create };
