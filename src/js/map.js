// What's drawn over the current map: notes, places and the
// frames of the closer maps.

const placeById = Object.fromEntries(PLACES.map(p => [p.id, p]));
const layers = Object.assign({ poznamky: true, nacrty: true, cesta: false }, JSON.parse(store.get('vrstvy') || '{}'));

function showTip(text, x, y) {
  const r = $('stage').getBoundingClientRect(), t = $('tip');
  t.textContent = text; t.style.left = x - r.left + 'px'; t.style.top = y - r.top + 'px';
  t.classList.add('show');
}
function hideTip() { $('tip').classList.remove('show'); }

// Makes a drawn thing work as a button: mouse, touch and keyboard.
function clickable(g, name, open) {
  g.classList.add('hit');
  g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', name);
  g.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons && !draw.on) showTip(name, e.clientX, e.clientY); });
  g.addEventListener('pointerleave', hideTip);
  g.addEventListener('focus', () => { if (g.matches(':focus-visible')) { const r = g.getBoundingClientRect(); showTip(name, r.left + r.width / 2, r.top + r.height / 2); } });
  g.addEventListener('blur', hideTip);
  g.addEventListener('click', () => { if (!justPanned && !draw.on) { hideTip(); open(); } });
  g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}

function drawMap() {
  for (const id of ['g-frames', 'g-areas', 'g-names', 'g-places', 'g-labels', 'g-live']) $(id).replaceChildren();
  const here = view.map.id;

  for (const m of MAPS.filter(m => m.parent === here && m.frame)) {
    const [x0, y0, x1, y1] = m.frame;
    svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: 'frame', 'data-frame': m.id }, $('g-frames'));
  }

  const noted = new Set();
  // Big outlines first, so what's inside them can still be clicked.
  const ptsOf = a => a.pts || [placeById[a.place].on[here]]; // a pin without its own spot sits on its place
  const size = a => { const xs = ptsOf(a).map(p => p[0]), ys = ptsOf(a).map(p => p[1]); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
  for (const a of ANNOTATIONS.filter(a => a.map === here).sort((a, b) => size(b) - size(a))) {
    const p = placeById[a.place];
    const g = drawShape({ ...a, pts: ptsOf(a), icon: a.icon || { 'Mohyla předků': 'mound', Orákulum: 'eye' }[p?.kind], name: p ? p.name : a.name, status: p?.status, rune: p && runeAt(p.id)?.name }, $('g-areas'), $('g-labels'));
    noted.add(p.id);
    g.dataset.place = p.id;
    clickable(g, p.name, () => go(currentMapId, p.id));
    if (g.labelEl) { g.labelEl.style.cursor = 'pointer'; g.labelEl.addEventListener('click', () => { if (!justPanned && !draw.on) go(currentMapId, p.id); }); }
  }

  for (const p of PLACES.filter(p => p.on[here] && !noted.has(p.id))) {
    // Places whose own map can be opened get a red dot; the rest only
    // light up, since the map already names them.
    const g = svgEl('g', { class: p.opens || p.kind === 'Fendelin' ? 'town' : 'spot', 'data-place': p.id, 'data-at': p.on[here].join(',') }, $('g-places'));
    svgEl('circle', { r: 17, fill: 'transparent' }, g);
    svgEl('circle', { r: p.kind === 'Jartar' ? 14 : p.opens ? 7.5 : p.kind === 'Fendelin' ? 6 : 10, class: 'dot' }, g);
    clickable(g, p.name, () => go(currentMapId, p.id));
    if (p.kind === 'Fendelin') { // the town map doesn't print these names itself
      const t = svgEl('g', { class: 'c-inkoust', 'data-at': p.on[here].join(',') }, $('g-labels'));
      svgEl('text', { class: 'label', ...({ left: { x: -13, y: 5, style: 'text-anchor:end' }, right: { x: 13, y: 5, style: 'text-anchor:start' } }[p.side] || { y: 23 }) }, t).textContent = p.name;
      t.style.pointerEvents = 'none';
    }
  }
  drawJourney();
  drawOverlays();
  drawSketches();
  applyLayers();
}

function applyLayers() {
  const here = view.map.id;
  $('g-areas').style.display = $('g-labels').style.display = layers.poznamky ? '' : 'none';
  $('g-journey').style.display = $('g-way').style.display = layers.cesta ? '' : 'none';
  $('g-sketch').style.display = layers.nacrty ? '' : 'none';
  $('layer-sketch').hidden = !sketches.some(s => s.map === here);
  document.querySelectorAll('[data-layer]').forEach(i => { i.checked = layers[i.dataset.layer]; });
}

function setLayer(name, on) {
  const changed = layers[name] !== on;
  layers[name] = on;
  store.set('vrstvy', JSON.stringify(layers));
  if (name === 'cesta' && changed) { drawJourney(); document.querySelectorAll('#g-way [data-at]').forEach(placeAt); }
  applyLayers();
  fitNames();
}

function highlightPlace(id) {
  document.querySelectorAll('.hit.on').forEach(e => e.classList.remove('on'));
  document.querySelectorAll('[data-row]').forEach(a => a.dataset.row === id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  if (id) document.querySelectorAll(`[data-place="${id}"]`).forEach(e => e.classList.add('on'));
}

function renderNav(id) {
  const trail = [];
  for (let m = mapById[id]; m; m = mapById[m.parent]) trail.unshift(m);
  $('crumbs').innerHTML = trail.map((m, i) => i === trail.length - 1 ? `<b aria-current="page">${esc(m.name)}</b>` : `<a href="#/${m.id}">${esc(m.name)}</a><i>›</i>`).join('');
  document.title = id === 'sever' ? 'Mapa Severu' : `${mapById[id].name} · Mapa Severu`;
  $('dock').innerHTML = MAPS.filter(m => m.parent === view.map.id && m.id !== id).map(m => `<a href="#/${m.id}" data-shows="${m.id}">${esc(m.name)}</a>`).join('');
  $('dock').querySelectorAll('a').forEach(a => {
    const f = document.querySelector(`[data-frame="${a.dataset.shows}"]`), show = on => f?.classList.toggle('on', on);
    for (const [e, on] of [['mouseenter', 1], ['focus', 1], ['mouseleave', 0], ['blur', 0]]) a.addEventListener(e, () => show(!!on));
  });
}
