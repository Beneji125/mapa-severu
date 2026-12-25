# Takes the printed names and dots off the big map, so the site can draw them.
#   python3 tools/lift.py
# Needs: pip install opencv-python-headless. Reads tools/original/sever.webp and
# tools/clean/sever.json, writes docs/maps/sever.webp and src/data/names.json.
#
# Every name on this map has a see-through white edge round it. Taking the white
# back out brings up the ground that's really there, so only what is right under
# the letters has to be filled in. (The closer maps' names cover the ground
# altogether, so tools/erase.py makes up new ground for those.)
#
# In the .json: "names" [name, kind, height, a line through each row of it],
# "places" [name, kind, dot, a line through each row of its name], "ground" boxes
# of dark ground that touches a name and isn't part of it, "plain" boxes where no
# road runs under the name, and "roads" to draw over the gaps.
import json, os
import cv2
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
data = json.load(open(f'{ROOT}/tools/clean/sever.json', encoding='utf-8'))
im = cv2.imread(f'{ROOT}/tools/original/sever.webp')
H, W = im.shape[:2]
WHITE, SHARE = 253., .67  # the edge: its colour, and how much of it
disc = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
low = im.min(2)
low[:62] = 255  # the frame
for x0, y0, x1, y1 in data['ground']: low[y0:y1, x0:x1] = 255

# ── the letters: dark bits in the row with nothing but pale edge round them ──
letters = np.zeros((H, W), np.uint8)
def strip(row, thick, past):  # a row of the name, with square ends
    m = np.zeros((H, W), np.uint8); r = np.array(row, float)
    for k, n in ((0, 1), (-1, -2)): r[k] += (r[k] - r[n]) / np.hypot(*(r[k] - r[n])) * past
    for p, q in zip(r, r[1:]):
        d = (q - p) / np.hypot(*(q - p)); n = np.array([-d[1], d[0]]) * thick / 2
        cv2.fillPoly(m, [np.round([p + n, q + n, q - n, p - n]).astype(np.int32)], 1)
    for p in r[1:-1]: cv2.circle(m, tuple(np.round(p).astype(int)), int(thick / 2), 1, -1)
    return m
for rows, h in [(n[3:], n[2]) for n in data['names']] + [(p[3:], 26 if p[1] == 'city' else 21) for p in data['places']]:
    for row in rows:
        x0, y0 = np.maximum(np.min(row, 0) - h - 12, 0); x1, y1 = np.max(row, 0) + h + 12
        s = np.s_[y0:y1, x0:x1]
        band, core = strip(row, h + 10, 6)[s], strip(row, h * .3, 1)[s]
        dark = ((low[s] < 165) & (band > 0)).astype(np.uint8)
        n, lab, stat, _ = cv2.connectedComponentsWithStats(dark, connectivity=8)
        pale = lambda one, others: (lambda ring: (low[s][ring] > 165).mean() if ring.any() else 0)((cv2.dilate(one, disc(4)) > 0) & (cv2.dilate(one | others, disc(1)) == 0))
        main = np.zeros_like(dark)
        for i in range(1, n):
            one = (lab == i).astype(np.uint8)
            if (one & core).sum() > 1 and stat[i, 4] > 5 and pale(one, dark) > .8: main |= one
        # Marks over the letters: what's dark inside the edge can only be ink of
        # theirs, and what reaches out of it has to have an edge of its own.
        def ink(one):
            px = im[s][one > 0]; b, g, r = px[px.sum(1).argsort()[:max(1, len(px) // 3)]].mean(0)
            return 'red' if r - g > 25 else 'blue' if b - r > 25 else 'black' if max(b, g, r) < 135 else ''
        off = cv2.distanceTransform(1 - main, cv2.DIST_L2, 5)
        for i in range(1, n):
            one = (lab == i).astype(np.uint8)
            if stat[i, 4] < 2 or (main & one).any(): continue
            if (off[one > 0] < 4.2).mean() > .8: letters[s] |= one; continue
            d = cv2.distanceTransform(1 - one, cv2.DIST_L2, 5); new = (d > 1.5) & (d < 4.4) & (off > 5.6)
            if ink(one) == ink(main) and off[one > 0].min() < 6 and new.any() and (low[s][new] > 170).mean() > .9: letters[s] |= one
        letters[s] |= main
dots = np.zeros((H, W), np.uint8)
for p in data['places']: cv2.circle(dots, tuple(p[2]), 7, 1, -1)

# ── the white edge, taken back out ──
far = cv2.distanceTransform(1 - letters, cv2.DIST_L2, 5)
edge = np.interp(far, [4, 4.5, 5, 5.5, 6, 6.5], [1, .94, .72, .18, .05, 0]).astype(np.float32)
frame = np.ones((H, W), bool); frame[63:1364, 88:2122] = False
edge[frame] = 0
a = (edge * SHARE)[..., None]
seen = (im - a * WHITE) / (1 - a)

gap = cv2.dilate(letters, np.ones((3, 3), np.uint8)) | dots
# Whatever comes out darker than black wasn't under the white: fill it as well.
lost = (edge > .4) & ((seen.max(2) < 0) | (seen.min(2) < -55))
gap |= cv2.dilate(lost.astype(np.uint8), disc(1)) & (edge > 0)
# Taking the white out makes the picture's own speckle stronger, most of all in
# the colours, so those are evened out with what's round them.
solid = np.where((gap > 0) | (far < 2.3), 0, 1 - .7 * edge).astype(np.float32)[..., None]
lab = cv2.cvtColor(np.clip(seen, 0, 255).astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
smooth = cv2.GaussianBlur(lab * solid, (0, 0), 1.6) / np.maximum(cv2.GaussianBlur(solid, (0, 0), 1.6), 1e-3)[..., None]
lab[..., 1:] += (smooth[..., 1:] - lab[..., 1:]) * np.where(far < 2.3, edge, edge * .85)[..., None]

# ── what's right under the letters and dots: copied, a small piece at a time,
# from the nearby spot that best matches everything round the piece ──
SCALES = np.float32([1, 2.5, 2.5])  # colour counts for more than shade
out = np.where(gap[..., None] > 0, 0, lab * SCALES).astype(np.float32)
sure = np.where(gap > 0, 0, 1 - .4 * edge).astype(np.float32)
taken = (gap | cv2.dilate(dots, disc(3))).astype(np.float32)
taken[frame] = 1
# Bits of road are only copied to where a road already runs.
b, g, r = cv2.split(im.astype(int))
road = ((r - g > 20) & (b - g > -22) & (r < 215) & (letters == 0)).astype(np.uint8)
road = cv2.morphologyEx(road, cv2.MORPH_CLOSE, disc(1))
road = cv2.dilate(road, disc(2)).astype(np.float32)
plain = np.zeros((H, W), bool)
for x0, y0, x1, y1 in data['plain']: plain[y0:y1, x0:x1] = True
T, RING, FAR = 8, 8, 90
left = gap > 0
tiles = {(x // T, y // T) for y, x in zip(*np.nonzero(left))}
where = lambda t: (max(0, t[0] * T - RING), max(0, t[1] * T - RING), min(W, (t[0] + 1) * T + RING), min(H, (t[1] + 1) * T + RING))
known = lambda t: (lambda w: sure[w[1]:w[3], w[0]:w[2]].mean())(where(t))
share = {t: known(t) for t in tiles}
while tiles:
    t = max(tiles, key=share.get); tiles.remove(t)
    x0, y0, x1, y1 = where(t); w = sure[y0:y1, x0:x1]
    mine = np.zeros_like(w, bool); mine[t[1] * T - y0:(t[1] + 1) * T - y0, t[0] * T - x0:(t[0] + 1) * T - x0] = True
    mine &= left[y0:y1, x0:x1]
    # What's closest to the gap counts most.
    w = w * np.clip(1.25 - cv2.distanceTransform((~mine).astype(np.uint8), cv2.DIST_L2, 5) / 10, .15, 1).astype(np.float32)
    a0, b0, a1, b1 = max(0, x0 - FAR), max(0, y0 - FAR), min(W, x1 + FAR), min(H, y1 + FAR)
    area = out[b0:b1, a0:a1]
    diff = cv2.matchTemplate(area, out[y0:y1, x0:x1], cv2.TM_SQDIFF, mask=np.dstack([w] * 3)) / (w ** 2).sum()
    bad = cv2.matchTemplate(taken[b0:b1, a0:a1], mine.astype(np.float32), cv2.TM_CCORR) / mine.sum()
    if (plain[y0:y1, x0:x1] & mine).any() or road[y0:y1, x0:x1][cv2.dilate(mine.astype(np.uint8), disc(4)) > 0].sum() < 8: bad += cv2.matchTemplate(road[b0:b1, a0:a1], mine.astype(np.float32), cv2.TM_CCORR) / mine.sum()
    soft = cv2.matchTemplate(edge[b0:b1, a0:a1], mine.astype(np.float32), cv2.TM_CCORR) / mine.sum()
    yy, xx = np.mgrid[:diff.shape[0], :diff.shape[1]]
    cost = diff + (bad > .01) * 1e6 + soft * 60 + np.hypot(xx - (x0 - a0), yy - (y0 - b0)) * .8
    j, i = np.unravel_index(np.argmin(cost), cost.shape)
    piece = area[j:j + y1 - y0, i:i + x1 - x0]
    k = (w ** 2)[..., None]
    piece = piece + np.clip(((out[y0:y1, x0:x1] - piece) * k).sum((0, 1)) / k.sum(), -10, 10)
    out[y0:y1, x0:x1][mine] = piece[mine]
    sure[y0:y1, x0:x1][mine] = .4; left[y0:y1, x0:x1] &= ~mine
    for n in [(t[0] + i, t[1] + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]:
        if n in tiles: share[n] = known(n)
out = cv2.cvtColor(out / SCALES, cv2.COLOR_LAB2BGR) * 255

# On open water the least trace of an edge shows: even out its colour and take
# down the light specks.
lab = cv2.cvtColor(np.clip(out, 0, 255).astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
calm = cv2.GaussianBlur(lab, (0, 0), 3)
sea = (calm[..., 2] < -8) & (cv2.dilate((edge > 0).astype(np.uint8), disc(1)) > 0) & ~frame
lab[..., 1:] = np.where(sea[..., None], calm[..., 1:], lab[..., 1:])
lab[..., 0] = np.where(sea, np.minimum(lab[..., 0], calm[..., 0] + 3), lab[..., 0])
out = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR) * 255

# ── roads across the gaps ──
Z = 4
big = cv2.resize(np.clip(out, 0, 255).astype(np.uint8), None, fx=Z, fy=Z, interpolation=cv2.INTER_CUBIC)
for colour, width in (((190, 215, 225), 4), ((78, 62, 148), 2)):
    for line in data['roads']: cv2.polylines(big, [np.round((np.array(line) + .5) * Z * 16).astype(np.int32)], False, colour, round(width * Z), cv2.LINE_AA, 4)
drawn = np.zeros((H, W), np.uint8)
for line in data['roads']: cv2.polylines(drawn, [np.array(line, np.int32)], False, 1, 7)
out = np.where(drawn[..., None] > 0, cv2.resize(big, (W, H), interpolation=cv2.INTER_AREA), out)

done = np.clip(np.where(~frame[..., None] & (sea[..., None] | (edge[..., None] > 0) | (gap[..., None] > 0)), out, im), 0, 255).astype(np.uint8)
cv2.imwrite(f'{ROOT}/docs/maps/sever.webp', done, [cv2.IMWRITE_WEBP_QUALITY, 88])

# ── what the site draws instead ──
def region(name, kind, h, *rows):
    ends = [(np.array(r[0], float), np.array(r[-1], float)) for r in rows]
    long = [np.hypot(*(q - p)) for p, q in ends]
    mid = np.mean([np.array(r[len(r) // 2] if len(r) % 2 else np.add(r[0], r[-1]) / 2, float) for r in rows], 0)
    d = ends[int(np.argmax(long))]; d = d[1] - d[0]
    return [name, kind, *np.round(mid).astype(int).tolist(), round(float(np.degrees(np.arctan2(d[1], d[0])))), round(sum(long)), *([1] if h >= 32 else [])]
names = [region(*n) for n in data['names']] + [[name, kind, *spot] for name, kind, spot, *_ in data['places']]
with open(f'{ROOT}/src/data/names.json', 'w', encoding='utf-8') as f:
    f.write('{"sever": [\n' + ',\n'.join('  ' + json.dumps(n, ensure_ascii=False) for n in names) + '\n]}\n')
print('cleared', len(data['names']) + len(data['places']), 'names')
