// Bends the closer maps and Harshnag's map so that they lie on the big map,
// and writes the pictures the "Položit přes mapu" switches show.
//   node tools/align.js
// Needs Playwright, like the smoke test. Run it after changing
// tools/alignment.json, then run build.js.
//
// alignment.json lists the same spot on both maps, [name, x, y, X, Y]: first
// the closer map, then the one under it. "towns" are printed dots and have to
// meet; "land" (tips of forests, forks in roads) is matched more loosely.
// "lines" are roads, rivers and coasts, [name, points here, points there]: both
// run between the same two spots, and are matched evenly along their length.
// "also" are towns to mark at their dot on the map under it without bending to
// meet it. "edge" is the outline, on the map under it, that the laid map fades
// out at. "names" says tools/clean/ has the map without its printed names, and what
// they were; the site then draws them itself. "stamps" are boxes round the runes, which are set down without bending.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, '..', ...p);
const load = f => JSON.parse(fs.readFileSync(at(f), 'utf8'));
const SCALE = 3, LOOSE = 0.003 /* "loose" in alignment.json overrides it */, LAND_WEIGHT = 0.15;

// Thin-plate spline: the smoothest bend that takes `from` to `to`.
function spline(from, to, weights, loose = LOOSE) {
  const n = from.length, unit = 1000;
  const q = from.map(p => p.map(v => v / unit));
  const u = (a, b) => { const r = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; return r ? r * Math.log(r) : 0; };
  const rows = q.map((a, i) => [...q.map((b, j) => u(a, b) + (i === j ? loose / weights[i] : 0)), 1, ...a, ...to[i]]);
  rows.push([...q.map(() => 1), 0, 0, 0, 0, 0], [...q.map(p => p[0]), 0, 0, 0, 0, 0], [...q.map(p => p[1]), 0, 0, 0, 0, 0]);
  const size = n + 3;
  for (let c = 0; c < size; c++) {
    let best = c;
    for (let r = c + 1; r < size; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r;
    [rows[c], rows[best]] = [rows[best], rows[c]];
    for (let r = 0; r < size; r++) {
      if (r === c) continue;
      const f = rows[r][c] / rows[c][c];
      if (f) for (let k = c; k < size + 2; k++) rows[r][k] -= f * rows[c][k];
    }
  }
  const w = rows.map((r, i) => [r[size] / r[i], r[size + 1] / r[i]]);
  return (x, y) => {
    const p = [x / unit, y / unit];
    return [0, 1].map(k => q.reduce((sum, a, i) => sum + w[i][k] * u(p, a), w[n][k] + w[n + 1][k] * p[0] + w[n + 2][k] * p[1]));
  };
}

// Points evenly along a line.
function along(line, n) {
  const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return Array.from({ length: n }, (_, k) => {
    const d = at.at(-1) * k / (n - 1), i = Math.max(1, at.findIndex(v => v >= d - 1e-9)), f = (d - at[i - 1]) / (at[i] - at[i - 1]);
    return [0, 1].map(c => line[i - 1][c] + (line[i][c] - line[i - 1][c]) * f);
  });
}
const lengthOf = line => line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

// Where each corner of a coarse grid over the result comes from. The browser
// fills in between them, which is far quicker and looks the same.
const STEP = 4;

async function paint({ src, crop, stamps, feather, edge, under, clean, labels, ink, box, grid, cols, scale, step }) {
  const img = new Image(); img.src = src; await img.decode();
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const from = canvas(img.naturalWidth, img.naturalHeight), fc = from.getContext('2d', { willReadFrequently: true });
  fc.drawImage(img, 0, 0);
  const S = fc.getImageData(0, 0, from.width, from.height), W = from.width, H = from.height;
  if (ink) { // keep only what's drawn: whatever is darker than the parchment round it
    const soft = canvas(W, H), sc = soft.getContext('2d', { willReadFrequently: true });
    sc.filter = 'blur(28px)'; sc.drawImage(from, 0, 0);
    const B = sc.getImageData(0, 0, W, H).data, d = S.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = Math.max(0, Math.min(1, (B[i] - d[i] - 26) / 42));
      d[i + 3] = 255 * a;
    }
    // The runes aren't bent with the rest: cut out here, set down straight below.
    // They're darker than the lines, so a line running past stays where it is.
    for (const s of stamps) {
      const [x0, y0, x1, y1] = s.box, w = x1 - x0, h = y1 - y0, I = new ImageData(w, h);
      const dark = (x, y) => { const i = (y * W + x) * 4; return d[i + 3] > 60 && Math.max(d[i], d[i + 1], d[i + 2]) < 80; };
      const near = new Uint8Array(w * h);
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) if (dark(x0 + x, y0 + y)) for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) near[(y + v) * w + x + u] = 1;
      for (let k = 0; k < w * h; k++) if (near[k]) { const i = ((y0 + (k / w | 0)) * W + x0 + k % w) * 4; I.data.set([92, 10, 48, d[i + 3]], k * 4); }
      for (let k = 0; k < w * h; k++) if (near[k]) d[((y0 + (k / w | 0)) * W + x0 + k % w) * 4 + 3] = 0;
      s.canvas = canvas(w, h); s.canvas.getContext('2d').putImageData(I, 0, 0);
    }
    for (let i = 0; i < d.length; i += 4) { d[i] = 92; d[i + 1] = 10; d[i + 2] = 48; }
  }
  // Fades the bent map out along `edge`, takes on the colours of the map under
  // it towards there, and puts whole ground where the edge would cut a name.
  async function blend() {
    const load = async s => { const i = new Image(); i.src = s; await i.decode(); return i; };
    const below = await load(under), bare = await load(clean);
    const layer = paint => { const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); paint(x); return c; };
    const place = i => x => x.drawImage(i, -x0 * scale, -y0 * scale, i.naturalWidth * scale, i.naturalHeight * scale);
    const path = (x, pts) => { x.beginPath(); pts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo']((p[0] - x0) * scale, (p[1] - y0) * scale)); };
    const shape = r => layer(x => { x.filter = `blur(${r * scale}px)`; path(x, edge); x.closePath(); x.fill(); });
    const bits = c => c.getContext('2d').getImageData(0, 0, w, h).data;
    const near = bits(shape(7)), far = bits(shape(30));
    const soft = c => bits(layer(x => { x.filter = `blur(${11 * scale}px)`; x.drawImage(c, 0, 0); }));
    const mine = soft(out), theirs = soft(layer(place(bare)));
    for (let i = 0; i < o.length; i += 4) {
      const m = near[i + 3] / 255, inside = Math.max(0, Math.min(1, (far[i + 3] / 255 - .5) * 2));
      const pull = .25 + .7 * (1 - inside);
      for (let k = 0; k < 3; k++) o[i + k] += (theirs[i + k] - mine[i + k]) * pull;
      o[i + 3] *= Math.max(0, Math.min(1, (m - .15) / .7));
    }
    oc.putImageData(O, 0, 0);
    // A name the edge runs through goes altogether; one it misses stays.
    const cut = [], patch = canvas(w, h), pc = patch.getContext('2d');
    for (const l of labels) {
      const area = layer(x => { x.filter = `blur(${1.2 * scale}px)`; x.lineWidth = (l.h + 9) * scale; x.lineCap = 'round'; for (const s of l.strokes) { path(x, s); x.stroke(); } for (const b of l.boxes) x.fillRect((b[0] - 4 - x0) * scale, (b[1] - 4 - y0) * scale, (b[2] - b[0] + 8) * scale, (b[3] - b[1] + 8) * scale); });
      const a = bits(area); let n = 0, over = 0;
      for (let i = 3; i < a.length; i += 4 * 7) if (a[i] > 200) { n++; if (o[i] > 60) over++; }
      if (!n || over / n < .02) continue;
      if (over / n < .98) cut.push(l.name);
      const c = layer(x => { x.drawImage(area, 0, 0); x.globalCompositeOperation = 'source-in'; place(bare)(x); });
      pc.drawImage(c, 0, 0);
    }
    pc.drawImage(out, 0, 0);
    return { url: patch.toDataURL('image/webp', 0.8), cut };
  }

  const [x0, y0, x1, y1] = box, w = Math.round((x1 - x0) * scale), h = Math.round((y1 - y0) * scale);
  const out = canvas(w, h), oc = out.getContext('2d'), O = oc.createImageData(w, h), d = S.data, o = O.data;
  const [cx0, cy0, cx1, cy1] = crop, fade = (cx1 - cx0) * feather;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = x / scale / step, gy = y / scale / step, i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
    const at = k => {
      const a = grid[j * cols + i][k], b = grid[j * cols + i + 1][k], c = grid[(j + 1) * cols + i][k], e = grid[(j + 1) * cols + i + 1][k];
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
    };
    const sx = at(0), sy = at(1), edge = Math.min(sx - cx0, cx1 - sx, sy - cy0, cy1 - sy);
    if (edge <= 0) continue;
    const px = Math.min(W - 2, Math.floor(sx)), py = Math.min(H - 2, Math.floor(sy)), u = sx - px, v = sy - py;
    const s = (py * W + px) * 4, t = (y * w + x) * 4;
    for (let k = 0; k < 4; k++) o[t + k] = (d[s + k] * (1 - u) + d[s + 4 + k] * u) * (1 - v) + (d[s + W * 4 + k] * (1 - u) + d[s + W * 4 + 4 + k] * u) * v;
    o[t + 3] *= Math.min(1, edge / fade);
  }
  oc.putImageData(O, 0, 0);
  if (ink) for (const s of stamps) {
    const [w, h] = [s.canvas.width, s.canvas.height].map(v => v * s.scale * scale);
    oc.drawImage(s.canvas, (s.at[0] - x0) * scale - w / 2, (s.at[1] - y0) * scale - h / 2, w, h);
  }
  if (!ink) return blend();
  // A pale edge, so the lines read over forests and mountains alike.
  const lined = canvas(w, h), lc = lined.getContext('2d');
  lc.shadowColor = '#fff6dc'; lc.shadowBlur = 14;
  for (let i = 0; i < 4; i++) lc.drawImage(out, 0, 0);
  lc.shadowColor = 'transparent'; lc.drawImage(out, 0, 0);
  return lined.toDataURL('image/webp', 0.85);
}

(async () => {
  const maps = Object.fromEntries(load('src/data/maps.json').map(m => [m.id, m]));
  const browser = await chromium.launch(), page = await browser.newPage(), done = [];
  const pictureOf = f => `data:image/webp;base64,${fs.readFileSync(at(f)).toString('base64')}`;
  // Names on the big map that an edge may run through.
  const big = load('tools/clean/sever.json');
  const labels = [...big.names.map(([name, , h, line], i) => ({ name, h, strokes: [line], boxes: [] })), ...big.places.map(([name, , , box]) => ({ name, h: 0, strokes: [], boxes: [box] }))];
  // Second lines of two-line names, in "extra", go with the name they are nearest.
  for (const [, line] of big.extra) labels.filter(l => l.strokes.length).sort((p, q) => Math.min(...p.strokes[0].map(v => Math.hypot(v[0] - line[0][0], v[1] - line[0][1]))) - Math.min(...q.strokes[0].map(v => Math.hypot(v[0] - line[0][0], v[1] - line[0][1]))))[0].strokes.push(line);
  const within = ([x, y], poly) => poly.reduce((c, [xi, yi], i) => { const [xj, yj] = poly.at(i - 1); return (yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi ? !c : c; }, false);
  const region = (name, kind, p, q, mid) => [name, kind, ...mid.map(Math.round), Math.round(Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI), Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]))];
  fs.mkdirSync(at('docs/maps/over'), { recursive: true });
  for (const a of load('tools/alignment.json')) {
    const under = maps[a.on], road = (a.lines || []).flatMap(([name, here, there]) => { const n = Math.max(2, Math.ceil(lengthOf(there) / 22)); const p = along(here, n), q = along(there, n); return p.map((v, i) => [name, ...v, ...q[i]]); });
    const rows = [...a.towns, ...a.land, ...road];
    const near = rows.map(r => [r[1], r[2]]), far = rows.map(r => [r[3], r[4]]);
    const weights = [...a.towns.map(() => 1), ...a.land.map(() => LAND_WEIGHT), ...road.map(() => LAND_WEIGHT)];
    const there = spline(near, far, weights, a.loose), back = spline(far, near, weights, a.loose);
    // The outline of the cropped map, once it's bent.
    const [cx0, cy0, cx1, cy1] = a.crop, rim = [];
    for (let i = 0; i <= 40; i++) { if (a.edge) { rim.push(a.edge[i % a.edge.length]); continue; } const x = cx0 + (cx1 - cx0) * i / 40, y = cy0 + (cy1 - cy0) * i / 40; rim.push(there(x, cy0), there(x, cy1), there(cx0, y), there(cx1, y)); }
    if (a.edge) { // and room to clear the names it may cut
      const [l, t, r, b] = [Math.min(...rim.map(p => p[0])), Math.min(...rim.map(p => p[1])), Math.max(...rim.map(p => p[0])), Math.max(...rim.map(p => p[1]))];
      for (const n of labels) {
        const all = [...n.strokes.flat(), ...n.boxes.flatMap(b => [[b[0], b[1]], [b[2], b[3]]])], X = all.map(p => p[0]), Y = all.map(p => p[1]), m = n.h / 2 + 4;
        if (Math.max(...X) > l && Math.min(...X) < r && Math.max(...Y) > t && Math.min(...Y) < b) rim.push([Math.min(...X) - m, Math.min(...Y) - m], [Math.max(...X) + m, Math.max(...Y) + m]);
      }
    }
    const pad = 12, xs = rim.map(p => p[0]), ys = rim.map(p => p[1]);
    const box = [Math.max(0, Math.floor(Math.min(...xs) - pad)), Math.max(0, Math.floor(Math.min(...ys) - pad)), Math.min(under.w, Math.ceil(Math.max(...xs) + pad)), Math.min(under.h, Math.ceil(Math.max(...ys) + pad))];
    const cols = Math.ceil((box[2] - box[0]) / STEP) + 2, lines = Math.ceil((box[3] - box[1]) / STEP) + 2, grid = [];
    for (let j = 0; j < lines; j++) for (let i = 0; i < cols; i++) grid.push(back(box[0] + i * STEP, box[1] + j * STEP));
    // A bend sharp enough to fold the map over itself would show it twice.
    let folds = 0;
    for (let j = 0; j < lines - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const p = grid[j * cols + i], r = grid[j * cols + i + 1], d = grid[(j + 1) * cols + i];
      const inside = p[0] > cx0 && p[0] < cx1 && p[1] > cy0 && p[1] < cy1 && (!a.edge || within([box[0] + i * STEP, box[1] + j * STEP], a.edge));
      if (inside && (r[0] - p[0]) * (d[1] - p[1]) - (r[1] - p[1]) * (d[0] - p[0]) <= 0) folds++;
    }
    const stamps = (a.stamps || []).map(box => {
      const [x0, y0, x1, y1] = box, mid = [(x0 + x1) / 2, (y0 + y1) / 2];
      const size = Math.abs((far[0][0] - far.at(-1)[0]) / (near[0][0] - near.at(-1)[0]));
      return { box, at: there(...mid), scale: size };
    });
    const src = `data:image/webp;base64,${fs.readFileSync(at(a.names ? `tools/clean/${a.map}.webp` : `docs/maps/${a.map}.webp`)).toString('base64')}`;
    const got = await page.evaluate(paint, { src, crop: a.crop, edge: a.edge, under: a.edge && pictureOf(`docs/maps/${a.on}.webp`), clean: a.edge && pictureOf(`tools/clean/${a.on}.webp`), labels, stamps, feather: a.names ? 0.045 : 0.02, ink: a.ink, box, grid, cols, scale: SCALE, step: STEP });
    const url = got.url || got, cut = got.cut || [];
    if (!url.startsWith('data:image/webp')) throw new Error(`${a.map}: the browser could not write WebP`);
    const file = at(`docs/maps/over/${a.map}.webp`);
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    const row = { map: a.map, on: a.on, box };
    done.push(row);
    const names = cut => {
      if (!a.names) return;
      const own = load(`tools/clean/${a.map}.json`);
      row.names = own.names.flatMap(([name, kind, , line]) => {
        const [p, q] = [line[0], line.at(-1)].map(p => there(...p)), mid = line.length % 2 ? there(...line[(line.length - 1) / 2]) : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        return within(mid, a.edge) ? [region(name, kind, p, q, mid)] : [];
      });
      // Mounds have the site's own pins. A town both maps print goes on its dot.
      for (const [name, kind, spot] of own.places) if (kind !== 'mound') {
        const town = a.towns.find(t => Math.hypot(t[1] - spot[0], t[2] - spot[1]) < 6), other = a.also?.find(t => t[0] === name);
        const both = other ? [, , , other[1], other[2]] : town;
        if (both && !within(both.slice(3), a.edge)) continue; // the big map still says it there
        row.names.push([name, kind, ...(both ? [both[3], both[4]] : there(...spot).map(Math.round))]);
      }
      // Names of the big map's own that the edge would have cut in two.
      const has = n => row.names.some(r => r[0].toLowerCase() === n.toLowerCase());
      for (const [name, kind, , line] of big.names) if (cut.includes(name) && !has(name)) { const [p, q] = [line[0], line.at(-1)]; row.names.push(region(name, kind, p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])); }
      for (const [name, kind, spot] of big.places) if (cut.includes(name) && !has(name)) row.names.push([name, kind, ...spot]);
    };    names(cut);

    const miss = a.towns.map(r => { const p = there(r[1], r[2]); return Math.hypot(p[0] - r[3], p[1] - r[4]); });
    // How far the closer map's edges reach on the one under it, unbent: "frame" in maps.json.
    const line = (v, w) => { const n = v.length, mv = v.reduce((s, q) => s + q) / n, mw = w.reduce((s, q) => s + q) / n, k = v.reduce((s, q, i) => s + (q - mv) * (w[i] - mw), 0) / v.reduce((s, q) => s + (q - mv) ** 2, 0); return x => Math.round(mw + k * (x - mv)); };
    const fx = line(near.map(p => p[0]), far.map(p => p[0])), fy = line(near.map(p => p[1]), far.map(p => p[1])), m = maps[a.map];
    console.log(`${a.map}: ${(fs.statSync(file).size / 1024).toFixed(0)} kB, towns off by at most ${Math.max(...miss).toFixed(1)}, folds ${folds}, lines off by ${(road.reduce((s, r) => { const p = there(r[1], r[2]); return s + Math.hypot(p[0] - r[3], p[1] - r[4]); }, 0) / road.length || 0).toFixed(1)} on average${cut.length ? `, names cut: ${cut.join(', ')}` : ''}, frame [${fx(0)}, ${fy(0)}, ${fx(m.w)}, ${fy(m.h)}]`);
  }
  await browser.close();
  fs.writeFileSync(at('src/data/overlays.json'), '[\n' + done.map(d => '  ' + JSON.stringify(d)).join(',\n') + '\n]\n');
})();
