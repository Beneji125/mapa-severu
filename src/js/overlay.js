// Other maps laid over the one that's showing. tools/align.js has already
// bent them to fit, so here they are only pictures placed at `box`.

const laid = Object.assign({ on: [] }, JSON.parse(store.get('prekryti') || '{}'));
if (typeof laid.strength !== 'object') laid.strength = {}; // how strongly each map shows, in percent
const strengthOf = id => laid.strength[id] ?? 100;
const overFile = o => (typeof IMAGES !== 'undefined' && IMAGES['o-' + o.map]) || `maps/over/${o.map}.webp`;
const overlaysHere = () => OVERLAYS.filter(o => o.on === view.map.id);

function drawOverlays() {
  const here = overlaysHere(), mine = OVERLAYS.find(o => o.map === view.map.id);
  $('over').hidden = !here.length;
  $('over-list').innerHTML = here.map(o => `<label><input type="checkbox" data-over="${o.map}"${laid.on.includes(o.map) ? ' checked' : ''}> ${esc(mapById[o.map].name)}</label>
    <input type="range" data-strength="${o.map}" min="10" max="100" step="5" value="${strengthOf(o.map)}" aria-label="Krytí: ${esc(mapById[o.map].name)}">`).join('');
  $('lay-over').hidden = !mine;
  if (mine) $('lay-over').textContent = `Položit na mapu ${mapById[mine.on].name}`;
  applyOverlays();
}

function applyOverlays() {
  const shown = overlaysHere().filter(o => laid.on.includes(o.map));
  $('laid').replaceChildren(...shown.map(o => {
    const [x0, y0, x1, y1] = o.box, img = new Image();
    img.alt = ''; img.draggable = false; img.dataset.laid = o.map; img.src = overFile(o);
    img.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    return img;
  }));
  drawNames(shown);
  for (const o of overlaysHere()) { document.querySelector(`[data-strength="${o.map}"]`).hidden = !shown.includes(o); setStrength(o.map, strengthOf(o.map)); }
}

// Names and markers the laid map had printed on it. They're drawn here rather
// than bent along with the picture. Rows: [name, kind, x, y, angle, length];
// an angle means a region, river or road, and none a place with a marker.
const SYMBOLS = {
  city: 'M0-7a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM0-3.200a3.200 3.200 0 1 1 0 6.400a3.200 3.200 0 1 1 0-6.400z', town: 'M0-4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  fort: 'M-5 5V-5h2.500v2h1.500v-2h2v2h1.500v-2H5V5z', ruin: 'M-4-4h8v8h-8z', temple: 'M0-6L6 5H-6z', peak: 'M0-6L6 5H-6z', site: 'M-4-4L4 4M4-4L-4 4',
};
const RANK = ['city', 'mountains', 'forest', 'land', 'fort', 'town', 'temple', 'ruin', 'peak', 'site', 'water', 'road'];
let names = [];

function drawNames(shown) {
  $('g-names').replaceChildren();
  const rows = [], seen = (a, b) => a[0] === b[0] && Math.hypot(a[2] - b[2], a[3] - b[3]) < 25;
  // Two maps may both name a place; once is enough.
  for (const o of shown) for (const n of o.names || []) if (!rows.some(r => seen(r, n))) rows.push([...n.slice(0, 4), n[4], n[5], o.map]);
  names = rows.map(([name, kind, x, y, angle, span, from]) => {
    const g = svgEl('g', { class: `name-${kind}`, 'data-from': from, 'data-at': `${x},${y}` }, $('g-names'));
    if (angle === undefined) {
      const s = svgEl('g', { class: 'symbol' }, g);
      svgEl('circle', { r: 11, fill: 'transparent' }, s);
      svgEl('path', { d: SYMBOLS[kind], class: 'under' }, s); svgEl('path', { d: SYMBOLS[kind], class: 'over' }, s);
      s.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons && !draw.on) showTip(name, e.clientX, e.clientY); });
      s.addEventListener('pointerleave', hideTip);
    }
    const text = svgEl('text', { class: 'printed' }, g);
    text.textContent = name;
    if (angle) text.setAttribute('transform', `rotate(${angle})`);
    return { g, text, x, y, angle, span, w: text.getComputedTextLength(), h: parseFloat(getComputedStyle(text).fontSize), rank: RANK.indexOf(kind) };
  }).sort((a, b) => a.rank - b.rank);
  names.forEach(n => placeAt(n.g));
  fitNames();
}

// Shows each name only where there's room for it, the important ones first,
// so more of them appear as you zoom in. Boxes are in the names' own units.
function fitNames() {
  if (!names.length) return;
  const k = view.k, taken = [];
  const free = boxes => boxes.every(b => taken.every(t => b[0] > t[2] || b[2] < t[0] || b[1] > t[3] || b[3] < t[1]));
  const box = (x, y, w, h) => [x, y, x + w, y + h];
  if (layers.poznamky) for (const e of document.querySelectorAll('#g-labels [data-at],#g-areas [data-at]')) {
    const [x, y] = e.dataset.at.split(','), b = e.boxed ||= e.getBBox();
    taken.push(box(x / k + b.x, y / k + b.y, b.width, b.height));
  }
  // A city's name may cover a lesser marker, so cities go before the markers.
  const cities = names.filter(n => n.rank === 0), dots = list => list.forEach(n => { if (n.angle === undefined) taken.push(box(n.x / k - 4, n.y / k - 4, 8, 8)); });
  dots(cities);
  let dotted = false;
  for (const n of names) {
    if (n.rank > 0 && !dotted) { dots(names.filter(o => o.rank > 0)); dotted = true; }
    const x = n.x / k, y = n.y / k, { w, h } = n;
    let boxes = null;
    if (n.angle === undefined) {
      for (const [dx, dy, anchor, left, top] of [[10, h * .32, 'start', 10, -h / 2], [-10, h * .32, 'end', -10 - w, -h / 2], [0, h + 6, 'middle', -w / 2, 8], [0, -10, 'middle', -w / 2, -h - 8]]) {
        const b = [box(x + left, y + top, w, h)];
        if (!free(b)) continue;
        boxes = b;
        n.text.setAttribute('x', dx); n.text.setAttribute('y', dy); n.text.style.textAnchor = anchor;
        break;
      }
    } else if (w * k < n.span * 1.7) { // not when it would run far past what it names
      // slanted: a row of small boxes along the name, where big ones may slide a little
      const a = n.angle * Math.PI / 180, steps = Math.max(1, Math.round(w / h));
      for (const [along, across] of /mountains|forest/.test(RANK[n.rank]) ? [[0, 0], [0, 1.4], [0, -1.4], [.35, 0], [-.35, 0]] : [[0, 0]]) {
        const b = Array.from({ length: steps }, (_, i) => { const d = ((i + .5) / steps - .5 + along) * w, e = across * h; return box(x + d * Math.cos(a) - e * Math.sin(a) - h / 2, y + d * Math.sin(a) + e * Math.cos(a) - h / 2, h, h); });
        if (!free(b)) continue;
        boxes = b;
        n.text.setAttribute('x', along * w); n.text.setAttribute('y', across * h);
        break;
      }
    }
    n.text.style.display = boxes ? '' : 'none';
    if (boxes) taken.push(...boxes);
  }
}

// A map's names fade with it, but stay readable a little longer.
function setStrength(id, value) {
  laid.strength[id] = +value;
  document.querySelectorAll(`[data-laid="${id}"]`).forEach(e => { e.style.opacity = value / 100; });
  document.querySelectorAll(`[data-from="${id}"]`).forEach(e => { e.style.opacity = Math.min(1, value / 60); });
}
let showBox = null; // what the big map should open at, instead of all of it
const saveOverlays = () => store.set('prekryti', JSON.stringify(laid));

function setOverlay(id, on) {
  laid.on = laid.on.filter(m => m !== id).concat(on ? id : []);
  saveOverlays();
  applyOverlays();
}

// From a closer map: go to the big one with this map already laid on it.
function layOverParent() {
  const o = OVERLAYS.find(o => o.map === view.map.id);
  if (!laid.on.includes(o.map)) laid.on.push(o.map);
  saveOverlays();
  $('over').open = true;
  showBox = o.box;
  go(o.on);
}

function initOverlays() {
  $('over').open = innerWidth > 760;
  $('over-list').addEventListener('input', e => { if (e.target.dataset.strength) setStrength(e.target.dataset.strength, e.target.value); });
  document.addEventListener('change', e => { if (e.target.dataset.over) setOverlay(e.target.dataset.over, e.target.checked); if (e.target.dataset.strength) saveOverlays(); });
}
