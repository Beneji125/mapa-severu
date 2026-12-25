// The bar on the left: the nine runes, where each was found and what became
// of it, then the other mounds. On a narrow screen it lies over the map instead of
// beside it, starts closed, and closes again once something in it is picked.

const RUNE_STATUS = { mame: 'Máme', jinde: 'Má ji někdo jiný', zustala: 'Zůstala na místě' };
const runeState = r => esc(r.text || RUNE_STATUS[r.status]);
const beside = () => innerWidth > 1100;

// A picture of what each rune stands for, drawn in lines on a 24 × 24 field.
const RUNE_ICONS = {
  ohně: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2.500-5 .3 2 1 3 2 3.500C10 9 10.500 6 12 3z',
  ledu: 'M12 3v18M4.200 7.500l15.600 9M4.200 16.500l15.600-9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500',
  krve: 'M12 3c3.500 5 6 8 6 11.500a6 6 0 0 1-12 0C6 11 8.500 8 12 3zM9 14.500a3 3 0 0 0 3 3',
  hor: 'M2.500 19.500L9.500 6l4 7.500 2.500-4 5.500 10zM7.300 10.200l2.200 1.800 1.900-2.300',
  oblaků: 'M7 18.500a4 4 0 0 1-.5-8 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 18.500z',
  kamene: 'M4 18.500l-1-5 4-6.500 6-2 6 4 2 6-3 3.500zM7 7l3 5.500 9-3.500M10 12.500l-1.500 6',
  bouře: 'M13.500 2.500L5 13.500h6l-1.500 8L19 10h-6.500z',
  vznešenosti: 'M4 18.500L2.500 7.500l5.500 4L12 5l4 6.500 5.500-4-1.500 11zM4.500 15.500h15',
  smrti: 'M8 20.500v-3.200A7.500 7.500 0 1 1 16 17.300v3.200zM12 17.500v3M8.600 11.500h.8M14.600 11.500h.8',
};
const runeStone = name => `<svg class="stone" viewBox="0 0 24 24" aria-hidden="true"><path d="${RUNE_ICONS[name]}"/></svg>`;

function drawRunebar() {
  const link = p => `href="#/${homeMapOf(p)}/${p.id}" data-row="${p.id}"`;
  const found = RUNES.filter(r => r.place), missing = RUNES.filter(r => !r.place);
  // The mounds carry the markers they have on the map.
  const mark = p => { const eye = p.kind === 'Orákulum'; return `<svg class="marker c-${eye ? 'modr' : 'rudka'} ${p.status === 'ztraceno' ? 'is-lost' : ''}" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="11" class="disc"/><path d="${ICONS[eye ? 'eye' : 'mound']}" class="glyph"/></svg>`; };
  const mounds = status => {
    const rows = PLACES.filter(p => p.status === status && !runeAt(p.id));
    return rows.length ? `<h3>${status === 'hledame' ? 'Kde jsme ještě nebyli' : STATUS[status]}</h3><ul class="mounds">${rows.map(p => `<li><a ${link(p)}>${mark(p)}<span>${esc(p.name)}</span></a></li>`).join('')}</ul>` : '';
  };
  $('runebar-body').innerHTML = `<h2>Runy obrů</h2><p class="tally">Našli jsme <b>${found.length}</b> z ${RUNES.length}</p>
    <ul class="found-runes">${found.map(r => `<li class="${r.status}"><a ${link(placeById[r.place])}>${runeStone(r.name)}<span><b>Runa ${esc(r.name)}</b><span>${esc(placeById[r.place].name)}</span><small>${runeState(r)}</small></span></a></li>`).join('')}</ul>
    ${missing.length ? `<h3>Tyto runy hledáme</h3><ul class="missing-runes">${missing.map(r => `<li>${runeStone(r.name)}<span>${esc(r.name)}</span></li>`).join('')}</ul>` : ''}
    ${mounds('hledame')}${mounds('ztraceno')}${mounds('hotovo')}`;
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
