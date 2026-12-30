// Instala un ZIP de versión en el volumen (ver boot.js) y deshace el cambio.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { compare } = require('./updates');

// Mensajes para el usuario: se enseñan tal cual
const refuse = message => Object.assign(new Error(message), { readable: true });

// boot es el de la imagen; current, la versión que está corriendo
module.exports = (boot, current) => {
  // El instalador solo copia archivos: una versión con dependencias nuevas no
  // arrancaría. Devuelve las que faltan o tienen otra versión mayor.
  const missingPackages = pkg => Object.entries(pkg.dependencies || {}).filter(([name, range]) => {
    try {
      const have = JSON.parse(fs.readFileSync(path.join(boot.IMAGE_ROOT, 'node_modules', name, 'package.json'), 'utf8')).version;
      const want = /\d+/.exec(range);
      return !!want && want[0] !== have.split('.')[0];
    } catch { return true; }
  }).map(([name]) => name);

  function inspect(zipPath) {
    let listing, root, pkg;
    try {
      listing = execFileSync('unzip', ['-l', zipPath], { timeout: 10000, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const entry = /\s((?:[\w.+-]+\/)?)src\/server\.js$/m.exec(listing);
      if (!entry) throw new Error('sin src/server.js');
      root = entry[1];
      pkg = JSON.parse(execFileSync('unzip', ['-p', zipPath, `${root}package.json`], { timeout: 5000, encoding: 'utf8' }));
    } catch (e) { throw refuse(`No se pudo leer el ZIP: ${e.message.split('\n')[0]}`); }
    const version = String(pkg.version || '');
    if (!/^\d+(\.\d+)*$/.test(version)) throw refuse('No se pudo leer el ZIP: package.json no dice una versión válida');
    if (boot.major(version) !== boot.major(boot.IMAGE_VERSION)) {
      throw refuse(`La v${version} es una versión mayor: se actualiza cambiando la imagen de Docker, no con el ZIP`);
    }
    if (compare(version, boot.IMAGE_VERSION) <= 0) {
      throw refuse(`La v${version} no es más nueva que la imagen (v${boot.IMAGE_VERSION}). Para volver a una anterior, cambia la imagen`);
    }
    if (compare(version, current) === 0) throw refuse(`La v${version} ya está instalada`);
    const missing = missingPackages(pkg);
    if (missing.length) throw refuse(`La v${version} necesita componentes que esta instalación no tiene (${missing.join(', ')}). Actualiza la imagen de Docker en vez de usar el ZIP`);
    return { version, root, size: fs.statSync(zipPath).size, ts: Date.now() };
  }

  // Deja la versión lista para el siguiente arranque. La que corre no se toca
  function install(zipPath) {
    const { version, root } = inspect(zipPath);
    const tmp = path.join(boot.home, 'tmp');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    try {
      execFileSync('unzip', ['-q', '-o', zipPath, `${root}package.json`, `${root}src/*`, `${root}public/*`, '-d', tmp], { timeout: 60000 });
      const dest = boot.versionDir(version);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(path.join(tmp, root), dest);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    boot.write({ current: version, previous: boot.running === 'image' ? null : boot.running, pending: { attempts: 0 } });
    return version;
  }

  // La versión a la que se volvería, o null si no corre ninguna del volumen
  function previous() {
    if (boot.running === 'image') return null;
    const { previous: version } = boot.read();
    return version && boot.usable(version) ? version : boot.IMAGE_VERSION;
  }

  function rollback() {
    const version = previous();
    if (!version) throw refuse('No hay una versión anterior a la que volver');
    boot.write(boot.usable(version) ? { current: version, previous: null } : {});
    return version;
  }

  return { inspect, install, previous, rollback };
};
