// Turning points into inked lines. The notes in data/annotations.json and
// what visitors sketch themselves go through the same code, so a rough
// sketch already looks like the rest of the map.

// Drops the points a line doesn't need (Ramer–Douglas–Peucker).
function simplify(pts, tolerance) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], len = Math.hypot(bx - ax, by - ay);
  let far = 0, index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const d = len ? Math.abs((by - ay) * x - (bx - ax) * y + bx * ay - by * ax) / len : Math.hypot(x - ax, y - ay);
    if (d > far) { far = d; index = i; }
  }
  if (far <= tolerance) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(pts.slice(index), tolerance)];
}

// A smooth curve through the points (Catmull–Rom, as Béziers).
function smoothPath(pts, closed) {
  const n = pts.length;
  if (n < 2) return '';
  const at = i => closed ? pts[(i + n) % n] : pts[clampNum(i, 0, n - 1)];
  const r = v => Math.round(v * 10) / 10;
  let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${r(b[0] + (c[0] - a[0]) / 6)} ${r(b[1] + (c[1] - a[1]) / 6)} ${r(c[0] - (e[0] - b[0]) / 6)} ${r(c[1] - (e[1] - b[1]) / 6)} ${r(c[0])} ${r(c[1])}`;
  }
  return closed ? d + 'Z' : d;
}

// A mound's marker: its dome, as on the printed maps, on a disc that says by
// colour and corner sign how we did there. A note can ask for another with `icon`.
const ICONS = {
  mound: 'M-6.500 4.500a6.500 7 0 0 1 13 0z',
  tower: 'M-5.500-7h2.500v2h1.800v-2h2.400v2h1.800v-2h2.500v5l-1.500 1.500V7h-8V-.500L-5.500-2z',
  tree: 'M-1.200 7.500V3.500H-6.500L-3.500-.500H-5.500L0-8 5.500-.500H3.500L6.500 3.500H1.200V7.500z',
  flame: 'M.500-8C1-4.500 5-3 5 1.500A5 5 0 0 1-5 1.500C-5-.500-4-2-2.800-3.200C-2.700-2-2-1.300-1.300-1.200C-1.500-4-1-6.500.500-8zM.300 1C-.800 2.200-1.700 2.800-1.700 4A1.700 1.700 0 0 0 1.700 4C1.700 2.800.800 2.200.300 1z',
  tomb: 'M-5 7V-2A5 5 0 0 1 5-2V7zM-2 7V0A2 2 0 0 1 2 0V7z',
  house: 'M0-7.500L8 0H5.500V6.500H1.700V2H-1.700V6.500H-5.500V0H-8z',
  eye: 'M-7.500 0Q0-7.500 7.500 0Q0 7.500-7.500 0zM0-2.300a2.300 2.300 0 1 0 0 4.600a2.300 2.300 0 1 0 0-4.600z',
};
const MARKS = {
  hotovo: 'M-9 0l6 7L9-9l-2-1.5L-3 2.500l-4-4z',
  ztraceno: 'M-8-6l6 6-6 6 2 2 6-6 6 6 2-2-6-6 6-6-2-2-6 6-6-6z',
};

// Draws one shape and returns its <g>. `labels` is where its lettering
// goes (over every line on the map).
function drawShape(s, parent, labels) {
  const closed = s.type === 'area' && !s.open;
  const status = { hotovo: ' is-done', ztraceno: ' is-lost' }[s.status] || '';
  const g = svgEl('g', { class: `${s.type} c-${s.color}${status}` }, parent);
  if (s.type === 'pin') {
    const [x, y] = s.pts[0], at = svgEl('g', { 'data-at': `${x},${y}` }, g);
    svgEl('circle', { r: 16, fill: 'transparent' }, at);
    if (s.icon) {
      svgEl('circle', { r: 11, class: 'disc' }, at);
      svgEl('path', { d: ICONS[s.icon], class: 'glyph' }, at);
      if (MARKS[s.status]) svgEl('path', { d: MARKS[s.status], class: 'mark', transform: 'translate(10 -9) scale(.72)' }, svgEl('g', { class: s.status === 'hotovo' ? 'c-zelen' : 'c-inkoust' }, at));
    } else svgEl('path', { d: 'M0-9L6 0 0 9-6 0z', class: 'mark' }, at);
  } else if (s.type !== 'label') {
    const d = smoothPath(s.pts, closed);
    if (s.type === 'area') svgEl('path', { d, class: 'wash' }, g);
    svgEl('path', { d, class: 'halo' }, g);
    svgEl('path', { d, class: 'line' }, g);
    if (s.type === 'route' && s.pts.length > 1) {
      const [a, b] = s.pts.slice(-2);
      const turn = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      const at = svgEl('g', { 'data-at': `${b[0]},${b[1]}` }, g);
      svgEl('path', { d: 'M8 0L-7 7-3 0-7-7z', class: 'head', transform: `rotate(${turn})` }, at);
    }
  }
  if ((s.label || s.side) && s.name) {
    // `label` is a spot on the map; `side` keeps the name right by its pin.
    const t = svgEl('g', { class: `c-${s.color}`, 'data-at': (s.label || s.pts[0]).join(',') }, labels);
    const [x, y, anchor] = { right: [16, s.rune ? -1 : 5, 'start'], left: [-16, s.rune ? -1 : 5, 'end'], top: [0, -17, 'middle'], bottom: [0, 27, 'middle'] }[s.side] || [0, 0, 'middle'];
    const text = svgEl('text', { class: 'label' + status, x, y, style: `text-anchor:${anchor}` }, t);
    svgEl('tspan', { class: 'name' }, text).textContent = s.name;
    if (s.rune) svgEl('tspan', { class: 'rune', x, dy: 16 }, text).textContent = `runa ${s.rune}`;
    if (MARKS[s.status] && !s.icon) {
      const half = (text.firstChild.getComputedTextLength() || s.name.length * 9) / 2 + 13;
      svgEl('g', { transform: `translate(${-half} -5)`, class: s.status === 'hotovo' ? 'c-zelen' : 'c-rudka' }, t)
        .append(svgEl('path', { d: MARKS[s.status], class: 'mark' }));
    }
    g.labelEl = t;
  }
  return g;
}
