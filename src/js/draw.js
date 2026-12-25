// Drawing mode. Sketches stay in this browser; "Zkopírovat náčrty" turns
// them into text to paste to Claude, who tidies them up and adds them to
// data/annotations.json for everyone.

const TOOLS = {
  area: ['Oblast', 'Obkreslete oblast tahem. Uzavře se sama.'],
  route: ['Trasa', 'Táhněte po cestě od začátku do cíle.'],
  pin: ['Bod', 'Klepněte na místo.'],
  label: ['Popisek', 'Klepněte tam, kde má být nápis.'],
  free: ['Tužka', 'Kreslete, co chcete.'],
  edit: ['Upravit', 'Klepněte na svůj náčrt a změňte popis, nebo ho smažte.'],
};
const COLORS = { rudka: 'Červená', modr: 'Modrá', zelen: 'Zelená', zlato: 'Zlatá', inkoust: 'Černá' };
const draw = { on: false, tool: 'area', color: 'rudka', pts: null, live: null };
let sketches = (() => { try { return JSON.parse(store.get('nacrty') || '[]'); } catch { return []; } })();

function saveSketches() {
  if (!store.set('nacrty', JSON.stringify(sketches))) $('draw-hint').textContent = 'Prohlížeč neukládá data. Náčrty si před zavřením stránky zkopírujte.';
  drawSketches(); applyLayers();
}

function drawSketches() {
  $('g-sketch').replaceChildren();
  if (!view.map) return;
  sketches.filter(s => s.map === view.map.id).forEach(s => {
    const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
    const mid = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const label = s.type === 'label' ? s.pts[0] : s.type === 'pin' ? [s.pts[0][0], s.pts[0][1] + 26 * view.k] : mid;
    const g = drawShape({ ...s, label }, $('g-sketch'), $('g-sketch'));
    const open = () => editSketch(s);
    clickable(g, s.name || TOOLS[s.type][0], open);
    for (const el of [g, g.labelEl]) el?.addEventListener('click', () => { if (draw.on && draw.tool === 'edit') open(); });
  });
  document.querySelectorAll('#g-sketch [data-at]').forEach(placeAt);
}

function setDrawing(on) {
  draw.on = on;
  if (on) { closePanel(); setLayer('nacrty', true); }
  $('drawbar').hidden = !on;
  $('stage').classList.toggle('drawing', on);
  document.body.classList.toggle('is-drawing', on);
  document.querySelector('#tools [data-action=draw]').setAttribute('aria-pressed', on);
  renderDrawbar();
}

function renderDrawbar() {
  $('draw-tools').innerHTML = Object.entries(TOOLS).map(([k, [name]]) => `<button data-tool="${k}" aria-pressed="${k === draw.tool}">${name}</button>`).join('');
  $('draw-colors').innerHTML = Object.entries(COLORS).map(([k, name]) => `<button class="c-${k}" data-color="${k}" aria-label="${name}" title="${name}" aria-pressed="${k === draw.color}"></button>`).join('');
  $('draw-hint').textContent = `${TOOLS[draw.tool][1]} Mapu posunete dvěma prsty nebo prostředním tlačítkem myši.`;
}

function drawStart(e) {
  if (!draw.on || draw.tool === 'edit') return false;
  draw.pts = [toMap(e)];
  return true;
}
function drawMove(e) {
  if (!draw.pts) return false;
  if (draw.tool === 'pin' || draw.tool === 'label') return true;
  draw.pts.push(toMap(e));
  draw.live?.remove();
  draw.live = drawShape({ type: draw.tool === 'area' ? 'area' : 'free', open: true, color: draw.color, pts: draw.pts }, $('g-live'));
  return true;
}
function drawCancel() { draw.pts = null; draw.live?.remove(); draw.live = null; }

function drawEnd() {
  if (!draw.pts) return;
  let pts = draw.pts;
  drawCancel();
  const dot = draw.tool === 'pin' || draw.tool === 'label';
  if (dot) pts = pts.slice(0, 1);
  else {
    // A tap isn't a line.
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 12 / view.scale) return;
    // Pencil keeps its detail; outlines and routes get properly smoothed.
    pts = simplify(pts, (draw.tool === 'free' ? 1 : 3.5) / view.scale);
  }
  const s = { id: Date.now().toString(36), map: view.map.id, type: draw.tool, color: draw.color, name: '', note: '', pts: pts.map(p => p.map(v => Math.round(v))) };
  sketches.push(s);
  saveSketches();
  if (s.type !== 'free') editSketch(s, true);
}

function editSketch(s, isNew) {
  const d = $('note'), f = d.querySelector('form');
  f.elements.name.value = s.name; f.elements.note.value = s.note;
  d.returnValue = 'cancel';
  d.onclose = () => {
    const gone = d.returnValue === 'delete' || (isNew && d.returnValue !== 'ok' && s.type === 'label');
    if (d.returnValue === 'ok') { s.name = f.elements.name.value.trim(); s.note = f.elements.note.value.trim(); }
    // A label without words would be an invisible one.
    if (gone || (s.type === 'label' && !s.name)) sketches = sketches.filter(x => x !== s);
    saveSketches();
  };
  d.showModal();
}

function undoSketch() {
  const i = sketches.findLastIndex(s => s.map === view.map.id);
  if (i < 0) return;
  sketches.splice(i, 1);
  saveSketches();
}

function sketchText() {
  return `Náčrty z Mapy Severu (${sketches.length}). Uprav je a přidej do src/data/annotations.json.\n` +
    '```json\n[\n' + sketches.map(({ id, ...s }) => JSON.stringify(s)).join(',\n') + '\n]\n```';
}
