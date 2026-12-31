// Cabeceras de seguridad. Las páginas llevan scripts y estilos en línea, así que
// la política no los prohíbe: impide cargar código de otros sitios, enviarles
// datos y meter el panel dentro de una web ajena.
const FONTS = 'https://fonts.googleapis.com https://fonts.gstatic.com https://cdn.jsdelivr.net';
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  `style-src 'self' 'unsafe-inline' ${FONTS}`,
  `font-src 'self' data: ${FONTS}`,
  "img-src 'self' data: blob:",
  `connect-src 'self' ${FONTS}`, // las fuentes también: las guarda el service worker
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function protect(req, res, next) {
  res.set({
    'Content-Security-Policy': `${POLICY}; frame-ancestors 'self'`,
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
}

// Las páginas pensadas para ponerse dentro de otra web
function embeddable(res) {
  res.set('Content-Security-Policy', POLICY);
  res.removeHeader('X-Frame-Options');
}

module.exports = { protect, embeddable };
