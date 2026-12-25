// Moving from one map to another as one zoom: into the spot the closer map
// covers while it fades in, or back out of it. It's drawn on a sheet over the
// real map, which is already in place, so anything the visitor does can cut
// it short. (Scaling the map element itself this far leaves it blank.)

const TRAVEL_MS = 900;
let endTravel = () => {};

// The part of map `id` that map `child` covers: its frame, or a small patch
// round the town that opens it.
function patchOf(child, id) {
  const m = mapById[child];
  if (m.frame) return m.frame;
  const town = PLACES.find(p => p.opens === child && p.on[id]);
  if (!town) return null;
  const [x, y] = town.on[id], w = mapById[id].w / 20, h = w * m.h / m.w;
  return [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
}

// The same through every map in between, or null if `child` isn't inside.
function patchIn(child, ancestor) {
  const up = mapById[child].parent;
  if (!up) return null;
  const canvas = canvasOf(up).id, r = patchOf(child, canvas);
  if (!r || canvas === ancestor) return r;
  const outer = patchIn(canvas, ancestor);
  if (!outer) return null;
  const m = mapById[canvas], kx = (outer[2] - outer[0]) / m.w, ky = (outer[3] - outer[1]) / m.h;
  return [outer[0] + r[0] * kx, outer[1] + r[1] * ky, outer[0] + r[2] * kx, outer[1] + r[3] * ky];
}

const snapshot = () => view.map && { map: view.map, scale: view.scale, tx: view.tx, ty: view.ty };

// The camera from one view to another, zooming at an even pace. Between two
// different scales some point stays still on screen; the zoom is round it.
const cameraAt = (a, b) => t => {
  const e = t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
  const scale = a.scale * Math.pow(b.scale / a.scale, e);
  const f = Math.abs(b.scale / a.scale - 1) < .01 ? e : (scale - a.scale) / (b.scale - a.scale);
  return { scale, tx: a.tx + (b.tx - a.tx) * f, ty: a.ty + (b.ty - a.ty) * f };
};

// The view of the outer map that puts patch `r` where the inner map is.
function around(inner, r) {
  const { w, h } = inner.map;
  const scale = inner.scale * Math.sqrt(w * h / ((r[2] - r[0]) * (r[3] - r[1])));
  return { scale, tx: inner.tx + w * inner.scale / 2 - (r[0] + r[2]) / 2 * scale, ty: inner.ty + h * inner.scale / 2 - (r[1] + r[3]) / 2 * scale };
}

// Pictures ready to draw: the sharp one once it has loaded, until then the small one.
const pictures = {};
function picture(m) {
  const p = pictures[m.id] ||= [mapFile(m), thumbFile(m)].map(src => {
    const img = new Image(), one = { img, ready: false };
    img.src = src;
    img.decode().then(() => { one.ready = true; }, () => {});
    return one;
  });
  return p.find(one => one.ready)?.img;
}

function travel(from) {
  endTravel();
  if (!from || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const to = snapshot(), sheet = $('travel'), ctx = sheet.getContext('2d');
  const same = from.map === to.map;
  if (same && Math.abs(from.scale - to.scale) < 1e-6 && Math.hypot(from.tx - to.tx, from.ty - to.ty) < 1) return;
  picture(from.map); picture(to.map);
  const into = same ? null : patchIn(to.map.id, from.map.id), out = same || into ? null : patchIn(from.map.id, to.map.id);
  // Going out is going in, played backwards.
  const inner = into ? to : from, outer = into ? from : to, patch = into || out;
  const path = same ? cameraAt(from, to) : patch && cameraAt(outer, around(inner, patch));
  const W = $('stage').clientWidth, H = $('stage').clientHeight, dpr = Math.min(devicePixelRatio || 1, 1.5);
  sheet.width = W * dpr; sheet.height = H * dpr;
  sheet.style.opacity = 1; sheet.hidden = false;

  const lay = (m, x, y, w, h, alpha) => {
    const img = picture(m);
    if (!img || alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(img, x, y, w, h);
  };
  const layAt = (c, m, alpha = 1) => lay(m, c.tx, c.ty, m.w * c.scale, m.h * c.scale, alpha);
  const draw = t => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = 1; ctx.fillStyle = '#16211f'; ctx.fillRect(0, 0, W, H);
    if (same) return layAt(path(t), to.map);
    if (!patch) { layAt(from, from.map); return layAt(to, to.map, t * 1.5); }
    const u = into ? t : 1 - t, c = path(u), m = inner.map;
    layAt(c, outer.map);
    // The patch's shape rarely matches the closer map's exactly, so the
    // closer map eases from the one to the other.
    const k = Math.max(0, (u - .5) * 2) ** 2, mix = (a, b) => a + (b - a) * k;
    lay(m, mix(c.tx + patch[0] * c.scale, inner.tx), mix(c.ty + patch[1] * c.scale, inner.ty),
      mix((patch[2] - patch[0]) * c.scale, m.w * inner.scale), mix((patch[3] - patch[1]) * c.scale, m.h * inner.scale), (u - .3) / .4);
  };

  let start = null;
  const stop = () => { if (endTravel === stop) { endTravel = () => {}; sheet.hidden = true; } };
  const frame = now => {
    if (endTravel !== stop) return;
    start ??= now;
    const t = (now - start) / TRAVEL_MS;
    if (t >= 1.2) return stop();
    draw(Math.min(1, t));
    // At the end the sheet fades off the real map, notes and all.
    sheet.style.opacity = t < 1 ? 1 : (1.2 - t) / .2;
    requestAnimationFrame(frame);
  };
  endTravel = stop;
  draw(0);
  requestAnimationFrame(frame);
}
