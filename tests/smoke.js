// Opens the built page in a real browser and does what a visitor would.
//   node tests/smoke.js
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
// Served, not opened as a file: from file:// Chromium sometimes forgets
// localStorage on a reload, which the real site never does.
const DOCS = path.join(__dirname, '../docs');
const TYPES = { '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = require('http').createServer((req, res) => {
  const file = path.join(DOCS, path.normalize(req.url.split('?')[0]));
  fs.readFile(file, (err, body) => { res.writeHead(err ? 404 : 200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' }); res.end(body); });
});
let URL;
const data = f => require(`../src/data/${f}.json`);
const MAPS = data('maps'), PLACES = data('places'), STORY = data('story'), JOURNEY = data('journey'), NAMES = data('names'), OVERLAYS = data('overlays'), RUNES = data('runes');

(async () => {
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  URL = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch();
  const problems = [];
  const open = async (hash = '', options = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    const page = await ctx.newPage();
    page.on('pageerror', e => problems.push(`${hash}: ${e.message}`));
    page.on('requestfailed', r => { if (!/aborted/i.test(r.failure().errorText)) problems.push(`${hash}: ${r.url()}`); });
    await page.goto(URL + hash);
    await page.evaluate(() => document.fonts.ready);
    return page;
  };
  // Following a link takes effect a moment after the click, so wait for the words.
  const says = (page, selector, text) => page.waitForFunction(([q, t]) => document.querySelector(q)?.textContent === t, [selector, text], { timeout: 5000 });
  // A dialog reports that it closed a moment later, so wait for the result.
  const count = (page, selector, n) => page.waitForFunction(([q, n]) => document.querySelectorAll(q).length === n, [selector, n], { timeout: 5000 });
  const tests = {
    async 'every map opens, sharp image and all'() {
      const page = await open();
      for (const m of MAPS) {
        await page.goto(`${URL}#/${m.id}`);
        await page.waitForFunction(() => { const i = document.getElementById('map-img'); return i.complete && i.naturalWidth > 0; });
        await says(page, '#crumbs b', m.name);
        const size = await page.$eval('#map-img', i => [i.naturalWidth, i.naturalHeight]);
        const real = m.view ? MAPS.find(x => x.id === m.view) : m;
        assert.deepEqual(size, [real.w, real.h], `${m.id}: size in maps.json`);
      }
    },
    async 'every place opens on every map it is on'() {
      const page = await open();
      for (const p of PLACES) for (const m of Object.keys(p.on)) {
        await page.goto(`${URL}#/${m}/${p.id}`);
        await page.waitForFunction(n => document.querySelector('#panel h1')?.textContent === n, p.name);
        assert(await page.$(`[data-place="${p.id}"].on`), `${m}/${p.id} is not lit up`);
      }
    },
    async 'clicking a note opens it, Back closes it'() {
      const page = await open('#/sever');
      await page.click('#g-labels text:has-text("Pazourek")');
      await says(page, '#panel h1', 'Pazourek');
      await page.goBack();
      await page.waitForSelector('#panel', { state: 'hidden' });
    },
    async 'a town leads to its own map and back up'() {
      const page = await open('#/sever');
      await page.click('[data-place=jartar]');
      await page.click('#panel .btn');
      await says(page, '#crumbs b', 'Jartar');
      await page.click('#crumbs a >> nth=0');
      await says(page, '#crumbs b', 'Sever');
    },
    async 'Letohrad opens first, Letopád is picked from it'() {
      const page = await open('#/okoli-fendelinu');
      await page.click('[data-place=letohrad]');
      await page.click('#panel .btn');
      await says(page, '#crumbs b', 'Letohrad');
      await page.click('#dock a:has-text("Letopád")');
      await says(page, '#crumbs b', 'Letopád');
      await page.click('#crumbs a:has-text("Letohrad")');
      await says(page, '#crumbs b', 'Letohrad');
    },
    async 'dragging moves the map without opening anything; wheel zooms'() {
      const page = await open('#/sever');
      const transform = () => page.$eval('#zoom', z => z.style.transform);
      const before = await transform();
      await page.mouse.move(640, 400); await page.mouse.wheel(0, -500);
      await page.waitForFunction(b => document.getElementById('zoom').style.transform !== b, before);
      const zoomed = await transform();
      await page.hover('[data-place=trojkanec] .dot').catch(() => {});
      await page.mouse.down(); await page.mouse.move(500, 300, { steps: 5 }); await page.mouse.up();
      assert.notEqual(await transform(), zoomed);
      assert(await page.isHidden('#panel'));
    },
    async 'search works without accents'() {
      const page = await open();
      await page.keyboard.press('/');
      await page.fill('#q', 'stribroluni');
      assert.match(await page.textContent('#results'), /Stříbroluní/);
      await page.fill('#q', 'anauroch'); await page.keyboard.press('Enter');
      await page.waitForSelector('.found');
    },
    async 'story'() {
      const page = await open('#/pribeh');
      assert.equal(await page.locator('.session').count(), STORY.length);
      assert.equal(await page.isVisible('#tools [data-action=story]'), STORY.length > 0);
    },
    async 'the runes bar: beside the map, leads to places, stays closed'() {
      const page = await open('#/sever');
      assert.equal(await page.locator('.found-runes li').count(), RUNES.filter(r => r.place).length);
      const left = () => page.$eval('#stage', s => s.getBoundingClientRect().left);
      assert(await left() > 200, 'the map makes room');
      for (const r of RUNES.filter(r => r.place)) {
        await page.click(`.found-runes a:has-text("Runa ${r.name}")`);
        await says(page, '#panel h1', PLACES.find(p => p.id === r.place).name);
        await says(page, '.rune-here b', `Runa ${r.name}`);
        assert.equal(await page.getAttribute('#runebar a[aria-current]', 'data-row'), r.place);
      }
      await page.click('#runebar-close');
      assert.equal(await left(), 0);
      await page.reload();
      assert(await page.isHidden('#runebar'));
      const phone = await open('#/sever', { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
      assert(await phone.isHidden('#runebar'));
      await phone.tap('#tools [data-action=runes]');
      await phone.tap('.found-runes a >> nth=0');
      await phone.waitForSelector('#runebar', { state: 'hidden' });
      await phone.waitForSelector('#panel', { state: 'visible' });
    },
    async 'our way: opens from any map, and its stops can be found'() {
      const page = await open('#/luskan');
      assert.equal(await page.isVisible('#tools [data-action=journey]'), JOURNEY.length > 0);
      if (!JOURNEY.length) return;
      await page.click('#tools [data-action=journey]');
      await says(page, '#panel h1', 'Naše cesta');
      await says(page, '#crumbs b', 'Sever');
      assert.equal(await page.locator('.stops li').count(), JOURNEY.flatMap(p => p.stops).length);
      await count(page, '#g-way .line', JOURNEY.length);
      await page.click('[data-choose="2"]');
      await count(page, '#g-way .faded', JOURNEY.length - 1);
      await page.click('[data-choose="0"]');
      await count(page, '#g-way .faded', 0);
      await page.click('[data-stop="2"]');
      await page.waitForSelector('.found', { state: 'attached' });
      await page.uncheck('[data-layer=cesta]');
      assert(await page.isHidden('#g-journey'));
    },
    async 'layers switch off and are remembered'() {
      const page = await open('#/sever');
      await page.uncheck('[data-layer=poznamky]');
      assert(await page.isHidden('#g-labels'));
      await page.reload();
      assert(await page.isHidden('#g-labels'));
    },
    async 'the big map has its names, each once whatever is laid over it'() {
      const page = await open('#/sever');
      const drawn = () => page.$$eval('#g-names > g', all => all.map(g => [g.textContent, g.classList[0], ...g.dataset.at.split(',').map(Number), g.lastChild.style.display !== 'none']));
      const alone = await drawn();
      assert.equal(new Set(alone.map(n => n[0])).size, new Set(NAMES.sever.map(n => n[0])).size);
      assert(alone.filter(n => n[4]).length > 60);
      for (const o of OVERLAYS) await page.check(`[data-over=${o.map}]`);
      const all = await drawn();
      for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert(a[0] !== b[0] || Math.hypot(a[2] - b[2], a[3] - b[3]) > 100, `${a[0]} is there twice`);
    },
    async 'maps can be laid over the big one, and stay on'() {
      const page = await open('#/harshnag');
      await page.click('#lay-over');
      await says(page, '#crumbs b', 'Sever');
      const loaded = () => page.waitForFunction(() => { const i = document.querySelectorAll('#laid img'); return i.length === 1 && i[0].naturalWidth > 0; });
      await loaded();
      await page.fill('[data-strength=harshnag]', '40');
      assert.equal(await page.$eval('[data-laid=harshnag]', e => e.style.opacity), '0.4');
      await page.reload(); await loaded();
      assert.equal(await page.$eval('[data-laid=harshnag]', e => e.style.opacity), '0.4');
      await page.check('[data-over=stribrne-pomezi]');
      await page.fill('[data-strength=stribrne-pomezi]', '80');
      assert.deepEqual(await page.$$eval('#laid img', all => all.map(i => i.style.opacity)), ['0.8', '0.4'], 'each its own');
      await page.uncheck('[data-over=stribrne-pomezi]');
      await page.uncheck('[data-over=harshnag]');
      await count(page, '#laid img', 0);
      for (const o of OVERLAYS) await page.check(`[data-over=${o.map}]`);
      await count(page, '#laid img', OVERLAYS.length);
      const shown = () => page.$$eval('#g-names text', all => all.filter(t => t.style.display !== 'none').length);
      const few = await shown();
      assert(few > 0 && few < OVERLAYS.flatMap(o => o.names || []).length, 'only the names there is room for');
      for (let i = 0; i < 3; i++) await page.click('[data-action=zoom-in]');
      assert(await shown() > few, 'more names when closer');
    },
    async 'travelling between maps ends cleanly, or when interrupted'() {
      const page = await open('#/sever');
      // The sheet is up for a second. On a busy machine a look now and then can
      // miss that, so the page itself keeps count of how often it came up.
      await page.evaluate(() => {
        window.trips = 0;
        const sheet = document.getElementById('travel');
        new MutationObserver(() => { if (!sheet.hidden) window.trips++; }).observe(sheet, { attributes: true, attributeFilter: ['hidden'] });
      });
      let trips = 0;
      const came = async () => { trips = await page.waitForFunction(n => window.trips > n && window.trips, trips).then(h => h.jsonValue()); };
      const gone = () => page.waitForSelector('#travel', { state: 'hidden' });
      for (const id of ['okoli-fendelinu', 'fendelin', 'sever', 'vysoky-hvozd', 'jartar', 'luskan', 'mirabar', 'sever', 'mornbrynuv-stit', 'harshnag', 'sever']) {
        await page.evaluate(id => { location.hash = `#/${id}`; }, id);
        await came();
        await gone();
        await says(page, '#crumbs b', MAPS.find(m => m.id === id).name);
      }
      await page.evaluate(() => { location.hash = '#/fendelin'; });
      await came();
      await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.up();
      assert(await page.isHidden('#travel'));
    },
    async 'sketching: draw, name, keep, copy, undo'() {
      const page = await open('#/sever', { permissions: ['clipboard-read', 'clipboard-write'] });
      await page.evaluate(() => { navigator.clipboard.writeText = async t => { window.copied = t; }; });
      await page.click('#tools [data-action=draw]');
      const loop = async () => {
        await page.mouse.move(1050, 600); await page.mouse.down();
        for (let i = 1; i <= 30; i++) await page.mouse.move(950 + 100 * Math.cos(i / 5), 600 + 60 * Math.sin(i / 5));
        await page.mouse.up();
      };
      await loop();
      await page.fill('#note [name=name]', 'Tábor orků'); await page.fill('#note [name=note]', 'Sezení 11');
      await page.click('#note [value=ok]');
      await page.click('[data-tool=pin]'); await page.mouse.click(900, 300);
      await page.fill('#note [name=name]', 'Most'); await page.keyboard.press('Enter');
      await count(page, '#g-sketch text', 2);
      await count(page, '#g-sketch .area', 1);
      await page.click('[data-action=copy-sketch]');
      const text = await page.evaluate(() => window.copied);
      const rows = JSON.parse(/```json\n([\s\S]*)\n```/.exec(text)[1]);
      assert.deepEqual(rows.map(r => [r.map, r.type, r.name]), [['sever', 'area', 'Tábor orků'], ['sever', 'pin', 'Most']]);
      assert(rows[0].pts.length < 25, 'the outline was simplified');
      await page.reload();
      await count(page, '#g-sketch text', 2);
      await page.click('#tools [data-action=draw]'); await page.click('[data-action=undo]');
      await count(page, '#g-sketch text', 1);
      await page.click('[data-tool=edit]'); await page.click('#g-sketch text:has-text("Tábor orků")', { force: true });
      await page.click('#note-delete');
      await count(page, '#g-sketch text', 0);
    },
    async 'phone: nothing wider than the screen, taps open places'() {
      const page = await open('#/sever', { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      await page.tap('[data-place=trojkanec]');
      await says(page, '#panel h1', 'Trojkanec');
    },
  };
  let failed = 0;
  await Promise.all(Object.entries(tests).map(async ([name, run]) => {
    try { await run(); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  }));
  await browser.close();
  server.close();
  problems.forEach(p => console.log('error ' + p));
  process.exit(failed || problems.length ? 1 : 0);
})();
