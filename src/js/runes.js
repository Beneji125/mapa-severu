// The bar on the left: the nine runes, where each was found and what became
// of it, then the other mounds. On a narrow screen it lies over the map instead of
// beside it, starts closed, and closes again once something in it is picked.

const RUNE_STATUS = { mame: 'Máme', zustala: 'Zůstala na místě' };
const runeState = r => esc(r.text || RUNE_STATUS[r.status]);
const beside = () => innerWidth > 1100;

function drawRunebar() {
  const link = p => `href="#/${homeMapOf(p)}/${p.id}"`;
  const found = RUNES.filter(r => r.place), missing = RUNES.filter(r => !r.place);
  $('runebar-body').innerHTML = `<h2>Runy obrů</h2><p class="kind">Našli jsme ${found.length} z ${RUNES.length}</p>
    <ul class="found-runes">${found.map(r => `<li class="${r.status}"><a ${link(placeById[r.place])}><b>Runa ${esc(r.name)}</b><span>${esc(placeById[r.place].name)}</span><small>${runeState(r)}</small></a></li>`).join('')}</ul>
    <h3>Ještě hledáme</h3><p>${missing.map(r => `runa&nbsp;${esc(r.name)}`).join(', ')}</p>
    <h3>Další mohyly</h3><ul class="mounds">${PLACES.filter(p => p.status && !runeAt(p.id)).map(p => `<li class="${p.status}"><a ${link(p)}><span>${esc(p.name)}</span><small>${STATUS[p.status]}</small></a></li>`).join('')}</ul>`;
}

function setRunebar(open, remember) {
  $('runebar').hidden = !open;
  document.body.classList.toggle('runes-open', open);
  document.querySelector('#tools [data-action=runes]').setAttribute('aria-expanded', open);
  if (remember && beside()) store.set('runy', open ? '1' : '0');
  if (view.map) view.atHome ? goHome() : applyView();
}

function initRunebar() {
  setRunebar(beside() && store.get('runy') !== '0');
  $('runebar').addEventListener('click', e => { if (e.target.closest('a') && !beside()) setRunebar(false); });
}
