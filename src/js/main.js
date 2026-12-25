// Addresses and page-wide listeners.
//   #/sever                  a map
//   #/sever/les-tvari        a map with a place's page open
//   #/sever/@1040,287        a map centred on a point (from the search)
//   #/pribeh/3               the story, at one session
// Every one can be bookmarked or sent to someone, and Back works.

let currentMapId = 'sever';

function go(map, place) {
  const target = `#/${map}${place ? '/' + place : ''}`;
  if (location.hash === target) route(); else location.hash = target;
}

function route() {
  let parts = [];
  try { parts = decodeURIComponent(location.hash).replace(/^#\/?/, '').split('/'); } catch { /* a mangled link: the big map */ }
  const [first, second] = parts;
  if (first === 'pribeh' && STORY.length) {
    if (!view.map) showMap('sever');
    storyPanel(second);
    return;
  }
  const id = mapById[first] ? first : 'sever', place = placeById[second];
  const point = /^@(\d+),(\d+)$/.exec(second || '');
  const changed = !view.map || currentMapId !== id, from = snapshot(), left = from && changed ? leaving() : null;
  if (changed) showMap(id);
  if (place && place.on[view.map.id]) {
    placePanel(place);
    const [x, y] = place.on[view.map.id], { W, H } = stageSize();
    const sx = x * view.scale + view.tx, sy = y * view.scale + view.ty;
    if (sx < 40 || sy < 40 || sx > W - 40 || sy > H - 40) flyTo([x, y]);
  } else if (point) {
    if (innerWidth <= 760) hidePanel();
    flyTo([+point[1], +point[2]], true);
  } else hidePanel();
  if (journeyWaiting) { journeyWaiting = false; showJourney(); }
  if (showBox) { zoomTo(showBox); showBox = null; }
  if (changed || point) travel(from, left); // once the panel has settled how much room there is
}

function showMap(id) {
  drawCancel();
  currentMapId = id;
  setMap(id);
  renderNav(id);
  drawRunebar(); // its links stay on this map where they can
}

// Closes the panel, and takes the place or session out of the address.
function closePanel() {
  hidePanel();
  if (location.hash.split('/').length > 2 || location.hash.startsWith('#/pribeh')) history.pushState(null, '', `#/${currentMapId}`);
}

const toggle = (kind, open) => () => panelKind === kind ? closePanel() : (setDrawing(false), open());
const ACTIONS = {
  atlas: toggle('atlas', atlasPanel),
  story: toggle('story', () => storyPanel()),
  journey: toggle('journey', openJourney),
  runes: () => setRunebar($('runebar').hidden, true),
  search: toggle('search', searchPanel),
  draw: () => setDrawing(!draw.on),
  close: closePanel,
  'zoom-in': () => zoomStep(1.5),
  'zoom-out': () => zoomStep(1 / 1.5),
  'zoom-home': () => goHome(),
  undo: undoSketch,
  'lay-over': layOverParent,
  'copy-sketch': btn => sketches.length ? copyText(btn, sketchText(), 'Zkopírováno') : ($('draw-hint').textContent = 'Zatím tu není žádný náčrt.'),
  'copy-link': btn => copyText(btn, location.href, 'Zkopírováno'),
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.action) ACTIONS[b.dataset.action](b);
  if (b.dataset.choose) choosePart(+b.dataset.choose);
  if (b.dataset.stop) showStop(+b.dataset.stop);
  if (b.dataset.tool) { draw.tool = b.dataset.tool; renderDrawbar(); }
  if (b.dataset.color) { draw.color = b.dataset.color; renderDrawbar(); }
});
document.addEventListener('change', e => { if (e.target.dataset.layer) setLayer(e.target.dataset.layer, e.target.checked); });
document.addEventListener('keydown', e => {
  if ($('note').open) return;
  if (e.key === 'Escape') { if (draw.pts) drawCancel(); else if (draw.on) setDrawing(false); else closePanel(); }
  if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); setDrawing(false); searchPanel(); }
});
// A link to where we already are changes no address, so nothing would happen.
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#/"]'); if (a && a.getAttribute('href') === location.hash) route(); });
addEventListener('hashchange', route);

// No story published yet: nothing to open.
document.querySelector('#tools [data-action=story]').hidden = !STORY.length;
document.querySelector('#tools [data-action=journey]').hidden = !JOURNEY.length;
initView();
initRunebar();
initOverlays();
route();
// Lettering is measured to place the ticks, so measure again in the real font.
document.fonts?.ready.then(() => { drawMap(); applyView(); });
