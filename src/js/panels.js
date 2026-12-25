// The sheet at the side: a place, the atlas, the story, the runes, search.

const STATUS = { hotovo: 'Prozkoumáno', ztraceno: 'Předběhli nás', hledame: 'Ještě jsme tam nebyli' };
let panelKind = null, panelFrom = null;

function openPanel(kind, html) {
  const wasOpen = !$('panel').hidden;
  if (!wasOpen) panelFrom = document.activeElement;
  panelKind = kind;
  $('panel-body').innerHTML = html;
  $('panel').hidden = false;
  $('panel').scrollTop = 0;
  document.body.classList.add('panel-open');
  document.querySelectorAll('#tools [aria-expanded]').forEach(b => b.setAttribute('aria-expanded', b.dataset.action === kind));
  if (!wasOpen && view.map) view.atHome ? goHome() : applyView();
}

function hidePanel() {
  if ($('panel').hidden) return;
  $('panel').hidden = true; panelKind = null;
  document.body.classList.remove('panel-open');
  document.querySelectorAll('#tools [aria-expanded]').forEach(b => b.setAttribute('aria-expanded', false));
  highlightPlace(null);
  if (view.map) view.atHome ? goHome() : applyView();
  if (panelFrom?.isConnected) panelFrom.focus({ preventScroll: true });
}

const sessionsAt = id => STORY.filter(s => s.places.includes(id));

function placePanel(p) {
  const maps = Object.keys(p.on).filter(m => m !== view.map.id);
  const told = sessionsAt(p.id);
  openPanel('place', `<h1>${esc(p.name)}</h1><p class="kind">${esc(p.num ? `Jartar, číslo ${p.num}` : p.kind)}</p>
    ${p.status ? `<p class="status ${p.status}">${STATUS[p.status]}${p.rune ? `, našli jsme runu ${esc(p.rune)}` : ''}</p>` : ''}
    ${p.text && p.text.replace('.', '') !== STATUS[p.status] ? `<p>${esc(p.text)}</p>` : ''}
    ${p.opens && p.opens !== view.map.id ? `<p><a class="btn" href="#/${p.opens}">Otevřít mapu</a></p>` : ''}
    ${told.length ? `<h2>V příběhu</h2><ul class="list">${told.map(s => `<li><a href="#/pribeh/${s.id}"><span>${esc(s.title)}</span><small>${esc(s.label)}</small></a></li>`).join('')}</ul>` : ''}
    ${maps.length ? `<h2>Na dalších mapách</h2><ul class="list">${maps.map(m => `<li><a href="#/${m}/${p.id}">${esc(mapById[m].name)}</a></li>`).join('')}</ul>` : ''}
    <p><button class="quiet" data-action="copy-link">Zkopírovat odkaz</button></p>`);
  highlightPlace(p.id);
}

function atlasPanel() {
  const groups = [...new Set(MAPS.map(m => m.group))];
  openPanel('atlas', '<h1>Mapy</h1>' + groups.map(g => `<h2>${esc(g)}</h2><div class="cards">${MAPS.filter(m => m.group === g).map(m =>
    `<a href="#/${m.id}"${m.id === currentMapId ? ' aria-current="page"' : ''}><img src="${thumbFile(m)}" alt="" loading="lazy">${esc(m.name)}</a>`).join('')}</div>`).join(''));
}

function storyPanel(id) {
  openPanel('story', '<h1>Příběh</h1>' + (STORY.length ? STORY.map(s => `<section class="session" id="s-${s.id}"><h2>${esc(s.title)}</h2><p class="kind">${esc(s.label)}</p>
    ${s.text.map(t => `<p>${esc(t)}</p>`).join('')}
    ${s.places.length ? `<div class="chips">${s.places.map(p => `<a href="#/${homeMapOf(placeById[p])}/${p}">${esc(placeById[p].name)}</a>`).join('')}</div>` : ''}</section>`).join('') : '<p>Zatím tu nic není.</p>'));
  if (id) $(`s-${id}`)?.scrollIntoView();
}
// Where a link from the story leads: the map already open if it has the
// place, else the first map that does.
const homeMapOf = p => p.on[view.map?.id] ? view.map.id : Object.keys(p.on)[0];

function runesPanel() {
  const got = new Set(PLACES.map(p => p.rune).filter(Boolean));
  const sites = PLACES.filter(p => p.status);
  const map = view.map.id;
  openPanel('runes', `<h1>Runy obrů</h1><p class="kind">Našli jsme ${got.size} z ${RUNES.length}</p>
    <div class="runes">${RUNES.map(r => `<span class="${got.has(r) ? 'got' : ''}">${esc(r)}</span>`).join('')}</div>
    <h2>Mohyly</h2><ul class="list">${sites.map(p => `<li><a href="#/${p.on[map] ? map : 'sever'}/${p.id}"><span>${esc(p.name)}</span><small>${STATUS[p.status]}</small></a></li>`).join('')}</ul>`);
}

function searchPanel() {
  openPanel('search', `<h1>Hledat</h1><input type="search" id="q" placeholder="Místo, mapa, událost" aria-label="Hledat"><ul class="list" id="results"></ul>`);
  const q = $('q');
  q.addEventListener('input', () => { $('results').innerHTML = searchResults(q.value); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') $('results').querySelector('a,button')?.click(); });
  q.focus();
}

// The big map's names, without those the site has a place for or repeats along a river.
const printedOnce = NAMES.sever.filter((n, i, all) => all.findIndex(m => m[0] === n[0]) === i && !PLACES.some(p => p.name === n[0] && p.on.sever) && !MAPS.some(m => m.name === n[0]));

function searchResults(query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const hit = s => { const t = plain(s); return words.every(w => t.includes(w)); };
  const rows = [
    ...PLACES.filter(p => hit(p.name)).map(p => [p.name, p.kind, `href="#/${homeMapOf(p)}/${p.id}"`]),
    ...MAPS.filter(m => hit(m.name)).map(m => [m.name, 'Mapa', `href="#/${m.id}"`]),
    ...printedOnce.filter(n => hit(n[0])).map(n => [n[0], 'Na mapě Severu', `href="#/sever/@${n[2]},${n[3]}"`]),
    ...STORY.filter(s => hit(`${s.title} ${s.text.join(' ')}`)).map(s => [s.title, s.label, `href="#/pribeh/${s.id}"`]),
  ].slice(0, 40);
  return rows.length ? rows.map(([a, b, link]) => `<li><a ${link}><span>${esc(a)}</span><small>${esc(b)}</small></a></li>`).join('') : '<li><p>Nic takového tu není.</p></li>';
}
