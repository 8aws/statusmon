// Aviso de versión nueva: qué hay publicado respecto a lo que está corriendo.
const DAY = 24 * 60 * 60 * 1000;
const compare = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

// La publicada más reciente que supere a la actual y ya se pueda descargar
function newest(releases, current) {
  return releases
    .filter(r => r.available && /^\d+(\.\d+)*$/.test(r.version) && compare(r.version, current) > 0)
    .sort((a, b) => compare(b.version, a.version))[0] || null;
}

// Una vez al día; el margen evita que la hora se vaya corriendo entre pasadas
const due = (last, now = Date.now()) => !last || now - last >= DAY - 5 * 60 * 1000 || last > now;

module.exports = { newest, due, compare };
