// Idiomas en el navegador. El español es el texto original; /lang.js trae la
// traducción al idioma elegido y aquí se aplica.
// _t('frase', a, b) traduce y rellena {0}, {1}. _tm(mensaje) traduce un mensaje
// que llega ya compuesto del servidor.
(function () {
  const data = window.I18N_DATA || { lang: 'es', locale: 'es-ES', dict: {}, langs: [] };
  const D = data.dict;
  const has = k => Object.prototype.hasOwnProperty.call(D, k);
  const norm = s => String(s).replace(/\s+/g, ' ').trim();
  const fill = (s, args) => (args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? args[i] : m)) : s);

  function _t(key, ...args) {
    key = String(key);
    const k = norm(key);
    if (!has(k)) return fill(key, args);
    // Se conservan los espacios de los extremos: hay frases que se concatenan
    return key.match(/^\s*/)[0] + fill(D[k], args) + (k ? key.match(/\s*$/)[0] : '');
  }

  let patterns;
  function _tm(text) {
    if (data.lang === 'es' || typeof text !== 'string' || !text) return text;
    if (has(norm(text))) return D[norm(text)];
    patterns = patterns || Object.keys(D)
      .filter(k => /\{\d+\}/.test(k) && k.replace(/\{\d+\}/g, '').replace(/\W/g, '').length >= 4)
      .sort((a, b) => b.length - a.length)
      .map(k => {
        const order = [];
        const re = k.split(/\{(\d+)\}/).map((part, i) => {
          if (i % 2) { order.push(Number(part)); return '([\\s\\S]*?)'; }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }).join('');
        return { re: new RegExp('^' + re + '$'), order, value: D[k] };
      });
    for (const p of patterns) {
      const m = p.re.exec(text);
      if (!m) continue;
      const args = [];
      p.order.forEach((n, i) => { args[n] = _tm(m[i + 1]); });
      return p.value.replace(/\{(\d+)\}/g, (whole, n) => args[n] ?? '');
    }
    return text;
  }

  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-label'];
  // Traduce el HTML de la página. Se llama una vez, antes de pintar datos: así
  // no toca nombres de servicios ni notas escritas por el usuario.
  function apply(root) {
    if (data.lang === 'es' || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (node.parentElement?.closest('script, style, textarea, [data-no-i18n]')) continue;
      const k = norm(node.nodeValue);
      if (k && has(k)) node.nodeValue = _t(node.nodeValue);
    }
    for (const el of root.querySelectorAll(ATTRS.map(a => '[' + a + ']').join(','))) {
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (v && has(norm(v))) el.setAttribute(a, _t(v));
      }
    }
  }

  function setLang(code) {
    document.cookie = 'sm_lang=' + encodeURIComponent(code) + '; path=/; max-age=31536000; SameSite=Lax';
    location.reload();
  }
  // Pone un desplegable de idioma donde haya un <span data-lang-picker>
  function picker() {
    if (data.langs.length < 2) return;
    const style = document.createElement('style');
    style.textContent = 'select.lang-picker{font:inherit;font-size:11px;padding:5px 6px;border-radius:7px;border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit;cursor:pointer}select.lang-picker option{color:#111;background:#fff}';
    document.head.append(style);
    for (const slot of document.querySelectorAll('[data-lang-picker]')) {
      const select = document.createElement('select');
      select.className = slot.dataset.langPicker || 'lang-picker';
      select.setAttribute('aria-label', _t('Idioma'));
      for (const l of data.langs) select.add(new Option(l.name, l.code, false, l.code === data.lang));
      select.addEventListener('change', () => setLang(select.value));
      slot.replaceChildren(select);
    }
  }

  window.I18N = { lang: data.lang, locale: data.locale, langs: data.langs, apply, picker, setLang };
  window._t = _t;
  window._tm = _tm;

  document.documentElement.lang = data.lang;
  document.title = _t(document.title);
  apply(document.body);
  picker();
})();
