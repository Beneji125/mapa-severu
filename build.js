// Joins src/ into docs/index.html, the page GitHub Pages serves, after
// checking the data for mistakes that would only show up in the browser.
//   node build.js                     the site
//   node build.js --preview out.html  one self-contained file, to look at
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
const read = f => fs.readFileSync(at('src', f), 'utf8');
const JS = ['util', 'view', 'shapes', 'map', 'overlay', 'travel', 'panels', 'runes', 'journey', 'draw', 'main'];
const DATA = { MAPS: 'maps', PLACES: 'places', ANNOTATIONS: 'annotations', NAMES: 'names', RUNES: 'runes', STORY: 'story', JOURNEY: 'journey', OVERLAYS: 'overlays' };
const data = Object.fromEntries(Object.entries(DATA).map(([k, f]) => [k, JSON.parse(read(`data/${f}.json`))]));

const errors = [], bad = m => errors.push(m);
const maps = new Map(data.MAPS.map(m => [m.id, m])), places = new Map(data.PLACES.map(p => [p.id, p]));
const unique = (rows, what) => { const seen = new Set(); rows.forEach(r => { if (seen.has(r.id)) bad(`${what} "${r.id}" je tam dvakrát`); seen.add(r.id); }); };
const inside = (map, [x, y], what) => {
  const m = maps.get(map);
  if (!m || !m.w) return bad(`${what}: neznámá mapa "${map}"`);
  if (!(x >= 0 && y >= 0 && x <= m.w && y <= m.h)) bad(`${what}: bod ${x},${y} je mimo mapu "${map}"`);
};
unique(data.MAPS, 'mapa'); unique(data.PLACES, 'místo'); unique(data.STORY, 'sezení');
for (const m of data.MAPS) {
  if (m.parent && !maps.has(m.parent)) bad(`mapa "${m.id}": neznámá nadřazená mapa "${m.parent}"`);
  if (m.view && !maps.has(m.view)) bad(`mapa "${m.id}": neznámá mapa "${m.view}"`);
  for (const f of [`maps/thumbs/${m.id}.webp`, ...(m.view ? [] : [`maps/${m.id}.webp`])]) if (!fs.existsSync(at('docs', f))) bad(`chybí docs/${f}`);
}
for (const p of data.PLACES) {
  if (!Object.keys(p.on).length) bad(`místo "${p.id}" není na žádné mapě`);
  for (const [m, xy] of Object.entries(p.on)) inside(m, xy, `místo "${p.id}"`);
  if (p.opens && !maps.has(p.opens)) bad(`místo "${p.id}" otevírá neznámou mapu "${p.opens}"`);
  if (p.status && !['hotovo', 'ztraceno', 'hledame'].includes(p.status)) bad(`místo "${p.id}": neznámý stav "${p.status}"`);
}
for (const r of data.RUNES) {
  if (r.place && !places.has(r.place)) bad(`runa ${r.name}: neznámé místo "${r.place}"`);
  if (r.status && !['mame', 'jinde', 'zustala'].includes(r.status)) bad(`runa ${r.name}: neznámý stav "${r.status}"`);
  if (!read('js/runes.js').includes(`\n  ${r.name}: 'M`)) bad(`runa ${r.name}: chybí obrázek v RUNE_ICONS`);
  if (!r.place !== !r.status) bad(`runa ${r.name}: místo a stav patří k sobě`);
}
data.ANNOTATIONS.forEach((a, i) => {
  const what = `poznámka ${i + 1} (${a.place || a.name})`;
  if (a.place && !places.has(a.place)) bad(`${what}: neznámé místo`);
  if (a.icon && !['mound', 'eye', 'tower', 'tree', 'flame', 'tomb', 'house'].includes(a.icon)) bad(`${what}: neznámá značka "${a.icon}"`);
  if (!a.place) bad(`${what}: chybí místo`);
  if (!['area', 'pin', 'route', 'label', 'free'].includes(a.type)) bad(`${what}: neznámý druh "${a.type}"`);
  if (!['rudka', 'modr', 'zelen', 'zlato', 'inkoust'].includes(a.color)) bad(`${what}: neznámá barva "${a.color}"`);
  if (!a.pts && !places.get(a.place)?.on[a.map]) bad(`${what}: místo není na mapě "${a.map}"`);
  (a.pts || []).forEach(p => inside(a.map, p, what));
});
for (const [map, rows] of Object.entries(data.NAMES)) for (const [name, , x, y] of rows) inside(map, [x, y], name);
for (const s of data.STORY) for (const p of s.places) if (!places.has(p)) bad(`sezení "${s.id}": neznámé místo "${p}"`);
if (data.JOURNEY.length > 5) bad('cesta: barev je jen pět, přidejte další ve styles.css');
data.JOURNEY.flatMap(p => p.stops).forEach((s, i) => {
  const what = `zastávka ${i + 1} (${s.place || s.name})`;
  if (s.place && !places.get(s.place)?.on.sever) bad(`${what}: místo není na mapě "sever"`);
  if (!s.place && !(s.name && s.at)) bad(`${what}: chybí místo, nebo název a poloha`);
  if (!['left', 'right', 'top', 'bottom'].includes(s.side)) bad(`${what}: neznámá strana "${s.side}"`);
  for (const p of [...(s.via || []), ...(s.at ? [s.at] : [])]) inside('sever', p, what);
  for (const [kind] of s.events || []) if (!['joined', 'died', 'back', 'left'].includes(kind)) bad(`${what}: neznámá událost "${kind}"`);
});
for (const o of data.OVERLAYS) {
  const what = `překryv "${o.map}"`;
  if (!maps.has(o.map)) bad(`${what}: neznámá mapa`);
  inside(o.on, o.box.slice(0, 2), what); inside(o.on, o.box.slice(2), what);
  if (!fs.existsSync(at('docs/maps/over', `${o.map}.webp`))) bad(`chybí docs/maps/over/${o.map}.webp`);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

// "<" is escaped so no text could ever close the <script>.
const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
let constants = Object.entries(data).map(([k, v]) => `const ${k} = ${json(v)};`).join('\n');
let css = read('styles.css');
const flag = process.argv.indexOf('--preview');
const uri = (f, type) => `data:${type};base64,${fs.readFileSync(f).toString('base64')}`;
if (flag > 0) {
  const dir = process.argv[flag + 2] || at('docs/maps'), images = {};
  for (const m of data.MAPS) { images['t-' + m.id] = uri(at(`docs/maps/thumbs/${m.id}.webp`), 'image/webp'); if (!m.view) images[m.id] = uri(path.join(dir, `${m.id}.webp`), 'image/webp'); }
  for (const o of data.OVERLAYS) images['o-' + o.map] = uri(at(`docs/maps/over/${o.map}.webp`), 'image/webp');
  constants += `\nconst IMAGES = ${json(images)};`;
  css = css.replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(${uri(at('docs', f), 'font/woff2')})`);
}
const html = read('template.html')
  .replace('/*__STYLES__*/', () => css)
  .replace('/*__DATA__*/', () => constants)
  .replace('/*__SCRIPT__*/', () => JS.map(f => read(`js/${f}.js`)).join('\n'));
const out = flag > 0 ? process.argv[flag + 1] : at('docs/index.html');
fs.writeFileSync(out, html);
console.log(`${out}: ${(html.length / 1024).toFixed(0)} kB, ${data.MAPS.length} map, ${data.PLACES.length} míst, ${data.ANNOTATIONS.length} poznámek`);
