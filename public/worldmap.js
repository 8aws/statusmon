// Mapa de puntos de la red, sin servicios ni archivos de terceros. De cada nodo
// solo se conoce el continente, así que dentro de él la posición es orientativa.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const W = 900, H = 345, STEP = 3;
  const project = (lon, lat) => [(lon + 170) / 350 * W, (78 - lat) / 134 * H];

  // Contornos muy simplificados, en pares «longitud latitud»
  const LAND = {
    NA: ['-168 66 -156 71 -127 70 -95 69 -82 73 -62 66 -56 52 -66 44 -70 42 -75 35 -81 31 -80 25 -83 29 -90 30 -97 26 -97 22 -94 18 -87 21 -88 16 -83 14 -83 9 -78 9 -81 7 -86 11 -94 16 -105 20 -110 24 -115 29 -117 33 -124 40 -124 48 -132 55 -141 60 -152 59 -164 55 -158 58 -166 62',
      '-45 60 -20 70 -18 80 -33 83 -60 82 -73 78 -55 70'],
    SA: ['-78 9 -72 12 -62 11 -52 5 -35 -5 -39 -15 -41 -22 -48 -25 -53 -34 -58 -35 -62 -40 -65 -45 -68 -50 -69 -55 -75 -52 -73 -42 -71 -30 -70 -18 -76 -14 -81 -6 -80 1 -77 4'],
    EU: ['-10 36 -9 43 -2 43 -5 48 2 51 8 54 8 57 5 59 5 62 14 68 25 71 31 70 44 68 60 69 60 55 50 45 40 43 37 45 30 46 28 41 23 37 20 40 13 46 19 40 16 38 10 44 3 43 0 39 -5 36',
      '-5 50 1 51 2 53 -2 56 -5 58 -6 56 -4 54 -5 52', '-10 52 -6 52 -6 55 -10 54', '-24 63 -14 63 -13 67 -23 67'],
    AF: ['-17 15 -16 21 -9 32 -6 36 10 37 11 33 20 31 25 32 32 31 34 28 43 12 51 12 48 5 40 -3 40 -15 35 -20 33 -26 28 -33 18 -34 12 -18 14 -11 9 -1 9 4 -8 4 -13 9', '43 -25 47 -25 50 -16 49 -12 44 -17'],
    AS: ['60 69 70 73 105 77 140 73 180 69 180 65 170 60 162 55 156 51 155 59 142 54 135 44 129 42 129 35 126 34 125 39 121 39 118 38 122 31 120 25 110 20 108 21 106 18 109 12 105 9 100 13 99 9 103 1 100 6 98 16 94 16 91 22 87 21 80 15 77 8 73 17 72 21 66 25 57 25 50 30 48 30 56 24 60 22 55 17 43 13 35 28 35 36 27 37 27 41 33 42 41 41 40 43 50 45 60 55',
      '130 31 132 34 136 34 141 36 142 40 145 44 141 45 140 41 136 37 130 34', '95 5 98 5 106 -5 103 -6', '105 -6 115 -7 115 -9 105 -8', '109 1 117 7 119 1 116 -4 110 -3', '119 1 125 2 122 -5 119 -4', '120 18 123 18 127 6 122 7 120 14', '79 6 82 6 82 9 79 9'],
    OC: ['113 -22 114 -34 118 -35 129 -32 136 -35 140 -38 147 -39 150 -37 153 -28 146 -19 142 -11 141 -17 136 -15 136 -12 132 -11 129 -15 122 -17', '131 -1 141 -3 150 -10 143 -9 138 -8 133 -4', '166 -46 171 -41 173 -34 179 -38 175 -41 170 -47'],
  };
  const WATER = ['-95 60 -82 64 -78 55 -82 51 -92 57', '12 55 20 55 24 59 30 60 22 60 21 64 24 66 17 62 18 59 14 56', '47 46 53 46 54 37 49 37'];
  // Hacia dónde tienden los nodos de cada continente
  const HEART = { NA: [-98, 42], SA: [-56, -14], EU: [12, 49], AF: [18, 6], AS: [92, 44], OC: [134, -25] };

  const polygon = text => { const n = text.split(' ').map(Number); return n.flatMap((v, i) => (i % 2 ? [] : [[v, n[i + 1]]])); };
  function inside(x, y, points) {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }
  function dots() {
    const land = Object.entries(LAND).map(([c, list]) => [c, list.map(polygon)]);
    const water = WATER.map(polygon);
    const out = Object.fromEntries(Object.keys(LAND).map(c => [c, []]));
    for (let lat = 76; lat > -56; lat -= STEP) {
      for (let lon = -168.5; lon < 180; lon += STEP) {
        const found = land.find(([, list]) => list.some(p => inside(lon, lat, p)));
        if (found && !water.some(p => inside(lon, lat, p))) out[found[0]].push(project(lon, lat));
      }
    }
    return out;
  }

  const el = (name, attrs = {}) => {
    const node = document.createElementNS(SVG, name);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    return node;
  };
  const hash = text => [...String(text)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const health = n => n.uptimePct == null ? 'none' : n.uptimePct >= 100 ? 'ok' : n.uptimePct >= 90 ? 'some' : 'bad';
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  window.WorldMap = (svg, { label, onPick }) => {
    const land = dots();
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    Object.entries(land).forEach(([c, list]) => svg.append(el('path', { class: 'land', 'data-continent': c, d: list.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join('') })));
    const links = el('g'), pulses = el('g'), marks = el('g');
    svg.append(links, pulses, marks);
    let shown = null, selected = null; // shown: nodeId → nodo ya dibujado

    // Siempre el mismo sitio para el mismo nodo, sin montarse unos sobre otros
    function place(nodes, gap) {
      const taken = [], where = new Map();
      [...nodes].sort((a, b) => b.isSelf === true ? 1 : a.isSelf === true ? -1 : a.nodeId.localeCompare(b.nodeId)).forEach(n => {
        const continent = land[n.continent] ? n.continent : 'EU';
        const [hx, hy] = project(...HEART[continent]);
        const near = [...land[continent]].sort((a, b) => Math.hypot(a[0] - hx, a[1] - hy) - Math.hypot(b[0] - hx, b[1] - hy));
        const pool = near.slice(0, Math.max(24, nodes.length * 3));
        const start = hash(n.nodeId) % pool.length;
        const free = p => taken.every(q => Math.hypot(p[0] - q[0], p[1] - q[1]) >= gap);
        const spot = [...pool.slice(start), ...pool.slice(0, start), ...near].find(free) || pool[start];
        taken.push(spot);
        where.set(n.nodeId, spot);
      });
      return where;
    }
    const curve = ([x1, y1], [x2, y2]) => `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * .22} ${x2} ${y2}`;

    // Un destello que sale del nodo y viaja hasta este
    function pulse(from, to, r, delay) {
      if (still.matches) return;
      setTimeout(() => {
        const ring = el('circle', { class: 'ring', cx: from[0], cy: from[1], r });
        const spark = to && el('circle', { class: 'spark', r: r * .6 });
        const path = to && el('path', { d: curve(from, to), fill: 'none' });
        pulses.append(ring, ...(to ? [path, spark] : []));
        const began = performance.now(), length = path?.getTotalLength() || 0;
        const step = now => {
          const t = Math.max(0, Math.min(1, (now - began) / 1400));
          ring.setAttribute('r', r + t * r * 3.5);
          ring.style.opacity = 1 - t;
          if (spark) { const p = path.getPointAtLength(length * t); spark.setAttribute('cx', p.x); spark.setAttribute('cy', p.y); }
          if (t < 1 && ring.isConnected) requestAnimationFrame(step);
          else { ring.remove(); spark?.remove(); path?.remove(); }
        };
        requestAnimationFrame(step);
      }, delay);
    }

    function draw(nodes) {
      // En pantallas estrechas el mapa encoge: los puntos, no tanto
      const scale = (svg.clientWidth || W) / W;
      const r = Math.max(4.5, 4 / scale);
      const where = place(nodes, r * 2.4);
      const self = nodes.find(n => n.isSelf);
      const focused = document.activeElement?.dataset?.node;
      links.replaceChildren(...(self ? nodes.filter(n => !n.isSelf).slice(0, 80) : [])
        .map(n => el('path', { class: 'link', d: curve(where.get(n.nodeId), where.get(self.nodeId)) })));
      marks.replaceChildren(...nodes.map(n => {
        const [x, y] = where.get(n.nodeId);
        const g = el('g', { class: `node ${health(n)}${n.isSelf ? ' self' : ''}${n.nodeId === selected ? ' selected' : ''}`, tabindex: 0, role: 'button', 'aria-label': label(n), 'data-node': n.nodeId });
        g.append(el('circle', { class: 'hit', cx: x, cy: y, r: r * 2 }), el('circle', { class: 'dot', cx: x, cy: y, r }));
        if (n.isSelf) g.append(el('circle', { class: 'halo', cx: x, cy: y, r: r * 1.9 }));
        const title = el('title');
        title.textContent = label(n);
        g.append(title);
        const pick = () => { selected = n.nodeId; marks.querySelectorAll('.node').forEach(m => m.classList.toggle('selected', m === g)); onPick(n); };
        g.addEventListener('click', pick);
        g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
        return g;
      }));
      if (focused) marks.querySelector(`[data-node="${CSS.escape(focused)}"]`)?.focus();
      return { where, self: self && where.get(self.nodeId), r };
    }

    let last = [];
    addEventListener('resize', () => { if (last.length) draw(last); });

    // Dibuja y devuelve lo que ha cambiado desde la vez anterior
    return function update(nodes) {
      last = nodes;
      const { where, self, r } = draw(nodes);
      const events = [];
      if (shown) {
        nodes.filter(n => !n.isSelf).forEach(n => {
          const before = shown.get(n.nodeId);
          const type = !before ? 'joined' : n.lastSeen > before.lastSeen + 1000 ? 'seen' : null;
          if (type) events.push({ type, node: n });
        });
        shown.forEach((n, id) => { if (!nodes.some(x => x.nodeId === id)) events.push({ type: 'left', node: n }); });
        events.filter(e => e.type !== 'left').forEach((e, i) => pulse(where.get(e.node.nodeId), self, r, i * 250));
      }
      shown = new Map(nodes.map(n => [n.nodeId, n]));
      if (selected) { const now = shown.get(selected); if (now) onPick(now); }
      return events;
    };
  };
})();
