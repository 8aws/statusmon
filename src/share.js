// Lo que se ve al pegar el enlace de la página de estado en un chat o una red:
// la imagen (la dibuja el panel) y las etiquetas que la anuncian
const path = require('path');

const MAX_BYTES = 400 * 1024;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

module.exports = (dataDir, fs, write) => {
  const own = path.join(dataDir, 'share.jpg');
  const file = () => fs.existsSync(own) ? own : path.join(__dirname, '../public/share-default.jpg');

  // Solo un JPEG pequeño; false si no lo es
  function save(dataUrl) {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
    const image = match && Buffer.from(match[1], 'base64');
    if (!image || image.length > MAX_BYTES || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) return false;
    write(own, image);
    return true;
  }

  // Cambia con la imagen, para que no se quede la antigua guardada en el chat
  const version = () => { try { return Math.round(fs.statSync(file()).mtimeMs).toString(36); } catch { return '0'; } };

  function page(html, { title, description, url, image }) {
    const tags = [
      ['name', 'description', description],
      ['property', 'og:type', 'website'],
      ['property', 'og:title', title],
      ['property', 'og:description', description],
      ['property', 'og:url', url],
      ['property', 'og:image', image],
      ['property', 'og:image:width', 1200],
      ['property', 'og:image:height', 630],
      ['name', 'twitter:card', 'summary_large_image'],
    ].map(([attr, key, value]) => `<meta ${attr}="${key}" content="${esc(value)}">\n`).join('');
    return html.replace('</head>', () => `${tags}</head>`);
  }

  return { file, save, version, page };
};
