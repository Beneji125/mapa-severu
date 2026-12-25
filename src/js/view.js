// Which map is showing, and zooming and panning it. One CSS transform moves
// the image and the drawing over it together, so they always line up.

const view = { map: null, scale: 1, tx: 0, ty: 0, atHome: true };
let justPanned = false; // so that letting go of a drag isn't a click

const mapById = Object.fromEntries(MAPS.map(m => [m.id, m]));
// "Vysoký hvozd" is a close-up of another map rather than a picture itself.
const canvasOf = id => mapById[mapById[id].view || id];
const mapFile = m => (typeof IMAGES !== 'undefined' && IMAGES[m.id]) || `maps/${m.id}.webp`;
const thumbFile = m => (typeof IMAGES !== 'undefined' && IMAGES['t-' + m.id]) || `maps/thumbs/${m.id}.webp`;

function stageSize() {
  const s = $('stage');
  // The panel covers the right side of a wide screen, the bottom of a phone.
  const open = !$('panel').hidden, phone = innerWidth <= 760;
  const p = open ? $('panel').getBoundingClientRect() : null;
  return { W: s.clientWidth - (open && !phone ? p.width : 0), H: s.clientHeight - (open && phone ? p.height : 0) };
}

function fitScale() {
  const { W, H } = stageSize();
  return Math.min(W / view.map.w, H / view.map.h);
}
const maxScale = () => Math.max(fitScale() * 4, 2.5);

function applyView() {
  const { W, H } = stageSize(), m = view.map;
  view.scale = clampNum(view.scale, fitScale(), maxScale());
  const w = m.w * view.scale, h = m.h * view.scale;
  view.tx = w <= W ? (W - w) / 2 : clampNum(view.tx, W - w, 0);
  view.ty = h <= H ? (H - h) / 2 : clampNum(view.ty, H - h, 0);
  $('zoom').style.transform = `translate(${view.tx}px,${view.ty}px) scale(${view.scale})`;
  // Lettering and pins grow with the map, but far more slowly than it does.
  view.k = Math.pow(clampNum(view.scale / fitScale(), 1, 8), 0.3) * clampNum(W / 1100, 0.72, 1) / view.scale;
  $('overlay').style.setProperty('--k', view.k);
  document.querySelectorAll('#overlay [data-at]').forEach(placeAt);
  fitNames();
}

function placeAt(el) {
  const [x, y] = el.dataset.at.split(',');
  el.setAttribute('transform', `translate(${x} ${y}) scale(${view.k})`);
}

function goHome() {
  const { W, H } = stageSize(), m = view.map, fit = fitScale();
  // A whole landscape map would be a thin strip on an upright phone.
  const cover = Math.max(W / m.w, H / m.h);
  view.scale = H > W && innerWidth <= 760 && cover > fit * 1.25 ? Math.min(cover, fit * 2.2) : fit;
  view.tx = (W - m.w * view.scale) / 2; view.ty = (H - m.h * view.scale) / 2;
  view.atHome = true;
  applyView();
}

function zoomTo([x0, y0, x1, y1]) {
  const { W, H } = stageSize();
  view.scale = clampNum(Math.min(W / (x1 - x0), H / (y1 - y0)), fitScale(), maxScale());
  view.tx = W / 2 - (x0 + x1) / 2 * view.scale; view.ty = H / 2 - (y0 + y1) / 2 * view.scale;
  view.atHome = false;
  applyView();
}

// Brings a point into the middle, close enough to read what's round it.
function flyTo([x, y], mark) {
  const { W, H } = stageSize();
  view.scale = clampNum(Math.max(view.scale, fitScale() * 2), fitScale(), maxScale());
  view.tx = W / 2 - x * view.scale; view.ty = H / 2 - y * view.scale;
  view.atHome = false;
  if (mark) {
    document.querySelectorAll('.found').forEach(e => e.parentNode.remove());
    const g = svgEl('g', { 'data-at': `${x},${y}` }, $('g-live'));
    svgEl('circle', { r: 20, class: 'found' }, g);
    setTimeout(() => g.remove(), 3100);
  }
  applyView();
}

function zoomAt(factor, px, py) {
  const next = clampNum(view.scale * factor, fitScale(), maxScale()), f = next / view.scale;
  view.tx = px - (px - view.tx) * f; view.ty = py - (py - view.ty) * f;
  view.scale = next; view.atHome = false;
  applyView();
}
function zoomStep(factor) { const { W, H } = stageSize(); zoomAt(factor, W / 2, H / 2); }

function toMap(e) {
  const r = $('stage').getBoundingClientRect();
  return [(e.clientX - r.left - view.tx) / view.scale, (e.clientY - r.top - view.ty) / view.scale];
}

function setMap(id) {
  const m = canvasOf(id);
  if (view.map !== m) {
    view.map = m;
    const z = $('zoom'), img = $('map-img');
    z.style.width = m.w + 'px'; z.style.height = m.h + 'px';
    img.removeAttribute('src');
    img.style.backgroundImage = `url("${thumbFile(m)}")`; // shown until the sharp one arrives
    img.src = mapFile(m);
    img.alt = `Mapa: ${m.name}`;
    $('overlay').setAttribute('viewBox', `0 0 ${m.w} ${m.h}`);
    drawMap();
  }
  if (mapById[id].view) zoomTo(mapById[id].frame); else goHome();
}

// How much one wheel event zooms, by how far it scrolled: a mouse wheel
// sends one big step a notch, a trackpad dozens of tiny ones a swipe, and a
// trackpad pinch even smaller ones with ctrlKey set.
function wheelFactor(e) {
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1;
  const notches = e.deltaY * unit / 100;
  return Math.pow(1.15, -(e.ctrlKey ? clampNum(notches * 7, -1, 1) : clampNum(notches, -3, 3)));
}

function initView() {
  const stage = $('stage'), pointers = new Map();
  let last = null, start = null, pinch = null;
  const ui = e => e.target.closest('#layers,#zoomer,#dock,#drawbar');
  const metrics = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  stage.addEventListener('wheel', e => {
    if (ui(e)) return;
    endTravel();
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.deltaY) zoomAt(wheelFactor(e), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  stage.addEventListener('pointerdown', e => {
    endTravel();
    if (ui(e) || (e.pointerType === 'mouse' && e.button > 1)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    justPanned = false;
    if (pointers.size === 2) { drawCancel(); pinch = metrics(); last = null; return; }
    // While drawing, one finger draws; two fingers or the middle button move.
    if (e.button === 0 && drawStart(e)) { stage.setPointerCapture(e.pointerId); return; }
    last = start = { x: e.clientX, y: e.clientY };
  });

  stage.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch) {
      const now = metrics(), r = stage.getBoundingClientRect();
      view.tx += now.x - pinch.x; view.ty += now.y - pinch.y;
      zoomAt(pinch.d ? now.d / pinch.d : 1, now.x - r.left, now.y - r.top);
      pinch = now; justPanned = true;
      return;
    }
    if (drawMove(e) || !last) return;
    if (!justPanned && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
      justPanned = true;
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('panning');
      hideTip();
    }
    if (!justPanned) return;
    view.tx += e.clientX - last.x; view.ty += e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    view.atHome = false;
    applyView();
  });

  const end = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup') drawEnd(e); else drawCancel();
    if (pointers.size < 2) pinch = null;
    last = null;
    stage.classList.remove('panning');
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  addEventListener('resize', () => { if (view.map) view.atHome ? goHome() : applyView(); });
}
