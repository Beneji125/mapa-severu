// The way the party has come, in parts of different colours with arrows along
// them, and who joined, died, came back or left at each stop. Off until the
// visitor asks for it.

const EVENTS = { // name in the legend, colour, sign
  joined: ['Přidal se', 'zelen', 'M0-4.500V4.500M-4.500 0H4.500'],
  died: ['Zemřel', 'rudka', 'M0-5.500V5.500M-3.500-2H3.500'],
  back: ['Zemřel a vrátil se', 'zlato', 'M4-2.500A4.500 4.500 0 1 0 4.500 1M4.800-5.500V-2H1.300'],
  left: ['Odešel nebo zmizel', 'modr', 'M-4.500 0H4.500M1-3.500L4.500 0 1 3.500'],
};
const MAP_UNITS_PER_MILE = 1.866; // measured on the scale printed on the Sever map
const ARROW_EVERY = innerWidth <= 760 ? 100 : 48; // map units
const stops = JOURNEY.flatMap((part, i) => part.stops.map(s => ({ ...s, part: i + 1, events: s.events || [], name: s.name || placeById[s.place].name, at: s.at || placeById[s.place].on.sever })));
// Each stop with the points that lead to it from the one before.
stops.forEach((s, i) => { s.n = i + 1; s.leg = i ? [stops[i - 1].at, ...(s.via || []), s.at] : null; });
const legsOf = part => stops.filter(s => s.leg && (!part || s.part === part)).map(s => s.leg);
const milesOf = part => Math.round(legsOf(part).reduce((sum, leg) => sum + leg.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - leg[i][0], p[1] - leg[i][1]), 0), 0) / MAP_UNITS_PER_MILE / 50) * 50;

const eventSign = kind => `<svg class="event c-${EVENTS[kind][1]}" viewBox="-9 -9 18 18" aria-hidden="true"><circle r="9"/><path d="${EVENTS[kind][2]}"/></svg>`;
const journeyHere = () => stops.length > 0 && view.map.id === 'sever';
let journeyPart = 0; // the part that stands out; 0 is all of them

function drawJourney() {
  const way = $('g-way'); // the line runs under the names, the badges lie over them
  way.replaceChildren(); $('g-journey').replaceChildren();
  $('layer-journey').hidden = !journeyHere();
  if (!journeyHere() || !layers.cesta) return; // nothing to draw until it's asked for
  JOURNEY.forEach((part, i) => {
    const g = svgEl('g', { class: `part-${i + 1}`, 'data-part': i + 1 }, way), legs = legsOf(i + 1).map(leg => smoothPath(leg));
    const d = legs.join('');
    svgEl('path', { d, class: 'halo' }, g);
    svgEl('path', { d, class: 'line' }, g);
    legs.forEach(leg => drawArrows(leg, g));
    svgEl('path', { d, class: 'grip' }, g);
    clickable(g, part.title, () => { journeyPanel(); choosePart(i + 1); });
  });
  markPart();
}

// The badges of the chosen part and of where it set out from, or all of them.
function drawBadges() {
  const parent = $('g-journey'), shown = stops.filter((s, i) => !journeyPart || s.part === journeyPart || stops[i + 1]?.part === journeyPart);
  parent.replaceChildren();
  // One badge for a place, however many times the party has been there. Each
  // number has the colour of its part, and is followed by what happened then.
  for (const at of new Set(shown.map(s => s.at.join()))) {
    const visits = shown.filter(s => s.at.join() === at), g = svgEl('g', { 'data-at': at }, parent), badge = svgEl('g', {}, g);
    let x = 0;
    for (const s of visits) {
      const v = svgEl('g', { class: `part-${s.part}`, transform: `translate(${x} 0)` }, badge);
      const text = svgEl('text', { y: 5 }, v);
      text.textContent = s.n;
      const w = Math.max(21, text.getComputedTextLength() + 11);
      text.setAttribute('x', w / 2);
      v.prepend(svgEl('rect', { y: -10.5, width: w, height: 21, rx: 10.5 }));
      s.events.forEach(([kind], i) => {
        const sign = svgEl('g', { class: `event c-${EVENTS[kind][1]}`, transform: `translate(${w + 10 + i * 19} 0)` }, v);
        svgEl('circle', { r: 9 }, sign);
        svgEl('path', { d: EVENTS[kind][2] }, sign);
      });
      x += w + s.events.length * 19 + 3;
    }
    const all = x - 3, [dx, dy] = { right: [15, 0], left: [-15 - all, 0], top: [-all / 2, -24], bottom: [-all / 2, 24] }[visits[0].side];
    badge.setAttribute('transform', `translate(${dx} ${dy})`);
    clickable(badge, `Naše cesta: ${visits[0].name}`, () => journeyPanel((visits.find(s => s.part === journeyPart) || visits[0]).n));
    placeAt(g);
  }
}

// Arrows evenly along a leg, at least one, clear of the badges at its ends.
function drawArrows(d, parent) {
  const path = svgEl('path', { d }), length = path.getTotalLength(), count = Math.max(1, Math.round(length / ARROW_EVERY));
  for (let i = 0; i < count; i++) {
    const at = (i + .5) / count * length, a = path.getPointAtLength(at - 2), b = path.getPointAtLength(at + 2);
    const turn = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    svgEl('path', { d: 'M8.500 0L-6 7-3 0-6-7z', class: 'arrow', transform: `rotate(${turn})` }, svgEl('g', { 'data-at': `${(a.x + b.x) / 2},${(a.y + b.y) / 2}` }, parent));
  }
}

function markPart() {
  if (!journeyHere() || !layers.cesta) return;
  drawBadges();
  fitNames();
  document.querySelectorAll('#overlay [data-part]').forEach(e => e.classList.toggle('faded', journeyPart > 0 && +e.dataset.part !== journeyPart));
  document.querySelectorAll('#panel [data-choose]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.choose === journeyPart));
}

// Zooms to one part and fades the others; 0, or the same part again, is all of it.
function choosePart(part) {
  journeyPart = part === journeyPart ? 0 : part;
  setLayer('cesta', true);
  markPart();
  if (!journeyHere()) return;
  const all = legsOf(journeyPart).flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  zoomTo([Math.min(...xs) - 120, Math.min(...ys) - 60, Math.max(...xs) + 90, Math.max(...ys) + 110]); // clear of the boxes in the corners
}

let journeyWaiting = false; // to open once the big map is showing
function openJourney() {
  if (journeyHere()) return showJourney();
  journeyWaiting = true;
  go('sever');
}
function showJourney() {
  journeyPart = 0;
  journeyPanel();
  choosePart(0);
}

function journeyPanel(n) {
  openPanel('journey', `<h1>Naše cesta</h1><p class="kind">Zatím asi ${milesOf()} mil</p>
    <ul class="legend">${Object.entries(EVENTS).map(([kind, [name]]) => `<li>${eventSign(kind)}${name}</li>`).join('')}</ul>
    <p><button class="quiet" data-choose="0">Ukázat celou cestu</button></p>
    ${JOURNEY.map((part, i) => `<section class="part-${i + 1}">
      <button class="part" data-choose="${i + 1}"><b>${esc(part.title)}</b><small>${esc(part.chapters)}, asi ${milesOf(i + 1)} mil</small></button>
      <ol class="stops">${stops.filter(s => s.part === i + 1).map(s => `<li id="stop-${s.n}"><button data-stop="${s.n}"><b>${s.n}</b><span>${esc(s.name)}</span></button>
        ${s.text ? `<p>${esc(s.text)}</p>` : ''}${s.events.map(([kind, text]) => `<p>${eventSign(kind)}<span>${esc(text)}</span></p>`).join('')}</li>`).join('')}</ol></section>`).join('')}`);
  markPart();
  if (n) $(`stop-${n}`).scrollIntoView({ block: 'center' });
}

// From the list: show where the stop is.
function showStop(n) {
  if (!journeyHere()) return;
  const s = stops[n - 1];
  if (journeyPart && journeyPart !== s.part) { journeyPart = 0; markPart(); }
  setLayer('cesta', true);
  flyTo(s.at, true);
}
