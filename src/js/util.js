// Small shared helpers. build.js joins src/js/*.js, in its listed order,
// into the page's one <script>, after the data constants.

// localStorage can throw (private mode, blocked site data): fall back to
// memory, so everything still works for this visit.
const store = (() => {
  const memory = {};
  return {
    get(key) { try { return localStorage.getItem(key); } catch { return memory[key] ?? null; } },
    set(key, value) { try { localStorage.setItem(key, value); return true; } catch { memory[key] = String(value); return false; } },
  };
})();

const $ = id => document.getElementById(id);
const clampNum = (v, min, max) => Math.max(min, Math.min(max, v));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Lower case without accents, so "stribroluni" finds Stříbroluní.
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const runeAt = id => RUNES.find(r => r.place === id);

function svgEl(tag, attrs = {}, parent) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.append(el);
  return el;
}

// Copies text; says so on the button, or offers it to copy by hand.
async function copyText(btn, text, done) {
  try { await navigator.clipboard.writeText(text); }
  catch { window.prompt('Zkopírujte ručně:', text); return; }
  const before = btn.dataset.label || (btn.dataset.label = btn.textContent);
  btn.textContent = done;
  setTimeout(() => { btn.textContent = before; }, 1800);
}
