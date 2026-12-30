// Tema de las páginas sueltas (acceso, Red, Acerca de): el de la página de estado.
// Aurora salvo que en Ajustes se haya elegido el clásico
(() => {
  const root = document.documentElement;
  const set = skin => {
    if (skin === 'classic') { delete root.dataset.skin; delete root.dataset.theme; }
    else { root.dataset.skin = 'aurora'; root.dataset.theme = 'dark'; }
  };
  let cached = '';
  try { cached = localStorage.getItem('sm_public_skin') || ''; } catch {}
  set(cached);
  fetch('/api/status-theme').then(r => r.ok ? r.json() : null).then(t => {
    if (!t) return;
    try { localStorage.setItem('sm_public_skin', t.skin || ''); } catch {}
    set(t.skin);
  }).catch(() => {});
})();
