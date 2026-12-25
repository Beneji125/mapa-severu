// Opens the built page in a real browser and does what a visitor would.
//   node tests/smoke.js
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const URL = 'file://' + path.join(__dirname, '../docs/index.html');
const data = f => require(`../src/data/${f}.json`);
const MAPS = data('maps'), PLACES = data('places'), STORY = data('story'), NOTES = data('annotations');

(async () => {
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
    async 'story and runes'() {
      const page = await open('#/pribeh');
      assert.equal(await page.locator('.session').count(), STORY.length);
      assert.equal(await page.isVisible('#tools [data-action=story]'), STORY.length > 0);
      await page.click('#tools [data-action=runes]');
      assert.equal(await page.locator('.runes .got').count(), PLACES.filter(p => p.rune).length);
    },
    async 'layers switch off and are remembered'() {
      const page = await open('#/sever');
      await page.uncheck('[data-layer=poznamky]'); await page.check('[data-layer=trasy]');
      assert(await page.isHidden('#g-labels'));
      await page.reload();
      assert(await page.isHidden('#g-labels'));
      assert.equal(await page.locator('#g-routes .route').count(), NOTES.filter(a => a.map === 'sever' && a.type === 'route').length);
    },
    async 'sketching: draw, name, keep, copy, undo'() {
      const page = await open('#/sever', { permissions: ['clipboard-read', 'clipboard-write'] });
      await page.evaluate(() => { navigator.clipboard.writeText = async t => { window.copied = t; }; });
      await page.click('#tools [data-action=draw]');
      const loop = async () => {
        await page.mouse.move(800, 600); await page.mouse.down();
        for (let i = 1; i <= 30; i++) await page.mouse.move(700 + 100 * Math.cos(i / 5), 600 + 60 * Math.sin(i / 5));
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
  problems.forEach(p => console.log('error ' + p));
  process.exit(failed || problems.length ? 1 : 0);
})();
