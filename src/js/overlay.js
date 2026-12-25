// Other maps laid over the one that's showing. tools/align.js has already
// bent them to fit, so here they are only pictures placed at `box`.

const laid = Object.assign({ on: [], strength: 70 }, JSON.parse(store.get('prekryti') || '{}'));
const overFile = o => (typeof IMAGES !== 'undefined' && IMAGES['o-' + o.map]) || `maps/over/${o.map}.webp`;
const overlaysHere = () => OVERLAYS.filter(o => o.on === view.map.id);

function drawOverlays() {
  const here = overlaysHere(), mine = OVERLAYS.find(o => o.map === view.map.id);
  $('over').hidden = !here.length;
  $('over-list').innerHTML = here.map(o => `<label><input type="checkbox" data-over="${o.map}"${laid.on.includes(o.map) ? ' checked' : ''}> ${esc(mapById[o.map].name)}</label>`).join('');
  $('lay-over').hidden = !mine;
  if (mine) $('lay-over').textContent = `Položit na mapu ${mapById[mine.on].name}`;
  applyOverlays();
}

function applyOverlays() {
  const shown = overlaysHere().filter(o => laid.on.includes(o.map));
  $('laid').replaceChildren(...shown.map(o => {
    const [x0, y0, x1, y1] = o.box, img = new Image();
    img.alt = ''; img.draggable = false; img.src = overFile(o);
    img.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    return img;
  }));
  // Where the laid map itself puts a place, next to where we drew it.
  $('g-marks').replaceChildren();
  for (const o of shown) for (const [id, xy] of Object.entries(o.marks)) {
    const p = placeById[id], g = svgEl('g', { class: 'spot at-mark', 'data-at': xy.join(',') }, $('g-marks'));
    svgEl('circle', { r: 15, fill: 'transparent' }, g);
    svgEl('path', { d: 'M-6-6L6 6M6-6L-6 6', class: 'cross-halo' }, g);
    svgEl('path', { d: 'M-6-6L6 6M6-6L-6 6', class: 'cross' }, g);
    clickable(g, `${p.name} (${mapById[o.map].name})`, () => go(currentMapId, id));
  }
  document.querySelectorAll('#g-marks [data-at]').forEach(placeAt);
  $('over-strength').hidden = !shown.length;
  setStrength(laid.strength);
}

function setStrength(value) {
  laid.strength = +value;
  $('laid').style.opacity = value / 100;
  $('strength').value = value;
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
  $('strength').addEventListener('input', e => setStrength(e.target.value));
  $('strength').addEventListener('change', saveOverlays);
  document.addEventListener('change', e => { if (e.target.dataset.over) setOverlay(e.target.dataset.over, e.target.checked); });
}
