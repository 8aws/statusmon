// ─── Avisos del propio servidor ───────────────────────────────────
// Disco, memoria y CPU por encima de su límite durante unos minutos seguidos.
// Para darlo por resuelto hay que bajar unos puntos: así no parpadea.
const fs = require('fs');

const MARGIN = 5;
const since = new Map(); // desde cuándo está cada medida por encima

const limit = v => (Number(v) > 0 && Number(v) <= 100 ? Number(v) : 0);

// Ocupación de los discos donde viven el sistema y los datos (sin repetir)
function disks(paths, statfs = fs.statfsSync) {
  const seen = new Set(), out = [];
  for (const dir of paths) {
    try {
      const s = statfs(dir);
      const used = s.blocks - s.bfree, usable = used + s.bavail;
      const key = `${s.blocks} ${s.bfree}`;
      if (!usable || seen.has(key)) continue;
      seen.add(key);
      out.push({ key: `disk:${dir}`, type: 'disk', label: dir === '/' ? 'Disco /' : `Disco de ${dir}`, pct: Math.round(used / usable * 100) });
    } catch {}
  }
  return out;
}

function readings(stats, paths) {
  const out = disks(paths);
  if (stats?.ram) out.push({ key: 'ram', type: 'ram', label: 'Memoria', pct: Math.round(stats.ram.usedPct) });
  if (stats?.cpu) out.push({ key: 'cpu', type: 'cpu', label: 'CPU', pct: Math.round(stats.cpu.usedPct) });
  return out;
}

// Avisos que toca enviar ahora. `notified(id)` dice si ya se avisó de esa medida.
function evaluate(config, values, notified, now = Date.now()) {
  const events = [];
  const wait = Math.max(0, Number(config.minutes ?? 5)) * 60000;
  for (const v of values) {
    const id = `host:${v.key}`, max = limit(config[v.type]);
    if (max && v.pct >= max) {
      if (!since.has(id)) since.set(id, now);
      if (now - since.get(id) >= wait && !notified(id)) {
        events.push({ id, type: 'host_warn', text: `${v.label} al ${v.pct} % (límite ${max} %)` });
      }
    } else {
      since.delete(id);
      if (notified(id) && (!max || v.pct < max - MARGIN)) {
        events.push({ id, type: 'host_ok', text: `${v.label} al ${v.pct} %`, silent: !max });
      }
    }
  }
  return events;
}

const reset = () => since.clear();

module.exports = { disks, readings, evaluate, reset };
