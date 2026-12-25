# Takes the printed names and markers off a map picture, so the site can draw
# them itself (they stay straight when the map is bent over the big one).
#   python3 tools/erase.py stribrne-pomezi
# Needs: pip install opencv-python-headless. Reads docs/maps/ and
# tools/clean/<map>.json, writes tools/clean/<map>.webp.
#
# In the .json: "names" [name, kind, height, line through it], "places"
# [name, kind, marker, box round the name], "extra" more to clear (boxes, or
# [height, line]), and "lines": roads (s solid, d dotted) and rivers (r, R wide)
# that ran under the names, drawn again across the gaps. "pen" is how thick the
# map's lines are, "river" its outline and water (blue, green, red) and how
# wide each is. "from" says where to copy the ground for a name from, when what's
# round it isn't enough to tell, and "never" are boxes to leave alone.
import json, os, sys
import cv2
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MAP = sys.argv[1]
data = json.load(open(f'{ROOT}/tools/clean/{MAP}.json', encoding='utf-8'))
PEN = data['pen']
im = cv2.imread(f'{ROOT}/docs/maps/{MAP}.webp')
H, W = im.shape[:2]
px = lambda v: max(1, int(round(v * PEN)))

# ── what to clear ──
hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
pale = ((hsv[..., 2] > 205) & (hsv[..., 1] < 75)).astype(np.uint8) * 255
hole = np.zeros((H, W), np.uint8)
def stroke(h, line):
    m = np.zeros((H, W), np.uint8)
    cv2.polylines(m, [np.array(line, np.int32)], False, 255, h + 8)
    return m
for _, kind, h, line in data['names']:
    m = stroke(h, line)
    if MAP == 'stribrne-pomezi' and h >= 28 and kind != 'forest':
        # Only the pale edge, closed over its letters: keeps more of the ground.
        k = max(9, int(h * .3)) | 1
        p = cv2.morphologyEx(pale & m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
        p = cv2.morphologyEx(p, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        m = cv2.dilate(p, np.ones((5, 5), np.uint8)) & cv2.dilate(m, np.ones((5, 5), np.uint8))
    hole |= m
for _, kind, spot, (x0, y0, x1, y1) in data['places']:
    cv2.rectangle(hole, (x0 - 2, y0 - 2), (x1 + 2, y1 + 2), 255, -1)
    cv2.circle(hole, tuple(spot), px(13 if kind == 'city' else 10), 255, -1)
for e in data['extra']:
    if len(e) == 4: cv2.rectangle(hole, tuple(e[:2]), tuple(e[2:]), 255, -1)
    else: hole |= stroke(*e)

# Never copied into a gap: roads and rivers, which are mended afterwards, and
# the frame with whatever is outside it.
h, s, v = cv2.split(hsv)
net = (((h < 8) | (h > 170)) & (s > 110) & (v < 190)).astype(np.uint8) * 255
if MAP == 'stribrne-pomezi': net |= ((h > 88) & (h < 125) & (s > 35)).astype(np.uint8) * 255
net = cv2.dilate(cv2.morphologyEx(net, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)), np.ones((px(5) | 1,) * 2, np.uint8))
if MAP == 'sever':  # its other names are still there: keep clear of their letters
    black = cv2.morphologyEx((v < 75).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) & (cv2.blur(((s < 45) & (v > 175)).astype(np.float32), (13, 13)) > .22) & (cv2.erode(v, np.ones((3, 3), np.uint8)) < 35)
    letters = (black.astype(np.uint8) | (((h < 10) | (h > 168)) & (s > 40)).astype(np.uint8) | ((h > 104) & (h < 122) & (s > 95) & (v > 90) & (v < 215)).astype(np.uint8)) * 255
    net |= cv2.dilate(letters, np.ones((9, 9), np.uint8))
if MAP == 'dessarinske-udoli': net |= ((h > 95) & (h < 116) & (s > 40) & (v > 160)).astype(np.uint8) * 255
for _, line in data['lines']: cv2.polylines(net, [np.array(line, np.int32)], False, 255, px(8))
fit = next((a for a in json.load(open(f'{ROOT}/tools/alignment.json', encoding='utf-8')) if a['map'] == MAP), {})
crop = fit.get('crop', [0, 0, W, H])
frame = np.full((H, W), 255, np.uint8)
frame[crop[1]:crop[3], crop[0]:crop[2]] = 0
for x0, y0, x1, y1 in data.get('never', []): frame[y0:y1, x0:x1] = 255
hole &= ~frame
banned = ((hole | net | frame) > 0).astype(np.float32)

# ── filling it: each piece is copied whole from the nearby spot whose
# surroundings match best, so trees stay trees and hills hills ──
out = im.astype(np.float32)
def ground(a):  # what's compared: blurred, and by colour more than by shade
    lab = cv2.cvtColor(np.clip(a, 0, 255).astype(np.float32) / 255, cv2.COLOR_BGR2LAB) * np.float32([1.6, 4, 4])
    return cv2.GaussianBlur(lab, (0, 0), 1.2 * PEN)
soft = ground(im)
light = cv2.GaussianBlur(im, (0, 0), 1.2 * PEN).astype(np.float32)
sources = [(stroke(h, line) > 0, data['from'][name]) for name, _, h, line in data['names'] if name in data.get('from', {})]
known = (hole == 0) & (frame == 0)
left = hole > 0
T, RING, REACH = px(46), px(16), px(260)
tiles = {(x // T, y // T) for y, x in zip(*np.nonzero(left))}
def window(t):
    ys, xs = np.nonzero(left[t[1] * T:(t[1] + 1) * T, t[0] * T:(t[0] + 1) * T])
    x, y = xs + t[0] * T, ys + t[1] * T
    return max(0, x.min() - RING), max(0, y.min() - RING), min(W, x.max() + RING + 1), min(H, y.max() + RING + 1)
while tiles:
    # The piece with most around it already there goes next.
    best = max(tiles, key=lambda t: (lambda w: known[w[1]:w[3], w[0]:w[2]].mean())(window(t)))
    x0, y0, x1, y1 = window(best); tiles.remove(best)
    tile = np.zeros((H, W), bool); tile[best[1] * T:(best[1] + 1) * T, best[0] * T:(best[0] + 1) * T] = True
    gap = (left & tile)[y0:y1, x0:x1]
    ring = known[y0:y1, x0:x1].astype(np.float32)
    ring *= np.where((net[y0:y1, x0:x1] > 0), .1, 1)
    sx0, sy0, sx1, sy1 = max(0, x0 - REACH), max(0, y0 - REACH), min(W, x1 + REACH), min(H, y1 + REACH)
    diff = cv2.matchTemplate(soft[sy0:sy1, sx0:sx1], soft[y0:y1, x0:x1] * ring[..., None], cv2.TM_SQDIFF, mask=np.dstack([ring] * 3).astype(np.float32))
    bad = cv2.matchTemplate(banned[sy0:sy1, sx0:sx1], gap.astype(np.float32), cv2.TM_CCORR)
    home = next((box for m, box in sources if (m[y0:y1, x0:x1] & gap).sum() > gap.sum() / 2), None)
    if home:
        sx0, sy0, sx1, sy1 = max(0, home[0] - RING), max(0, home[1] - RING), min(W, home[2] + RING), min(H, home[3] + RING)
        sx1, sy1 = max(sx1, sx0 + x1 - x0), max(sy1, sy0 + y1 - y0)
        diff = cv2.matchTemplate(soft[sy0:sy1, sx0:sx1], soft[y0:y1, x0:x1] * ring[..., None], cv2.TM_SQDIFF, mask=np.dstack([ring] * 3).astype(np.float32))
        bad = cv2.matchTemplate(banned[sy0:sy1, sx0:sx1], gap.astype(np.float32), cv2.TM_CCORR)
    yy, xx = np.mgrid[sy0:sy0 + diff.shape[0], sx0:sx0 + diff.shape[1]]
    cost = diff / max(ring.sum(), 1) + (0 if home else np.hypot(xx - x0, yy - y0) / PEN * .6) + bad / gap.sum() * (300000 if MAP == 'sever' else 60000)
    j, i = np.unravel_index(np.argmin(cost), cost.shape); j += sy0; i += sx0
    n, m = y1 - y0, x1 - x0
    piece = im[j:j + n, i:i + m].astype(np.float32)
    w = ring[..., None]
    shift = ((light[y0:y1, x0:x1] - light[j:j + n, i:i + m]) * w).sum((0, 1)) / max(w.sum(), 1)
    piece = piece + np.clip(shift, -18, 18)
    # Feathered a little way into what's already there.
    a = cv2.GaussianBlur(cv2.dilate(gap.astype(np.float32), np.ones((px(3) | 1,) * 2)), (0, 0), 1.3 * PEN)
    a = np.where(gap, np.maximum(a, np.where(known[y0:y1, x0:x1], 0, 1)), a * known[y0:y1, x0:x1] * (hole[y0:y1, x0:x1] > 0))[..., None]
    out[y0:y1, x0:x1] = out[y0:y1, x0:x1] * (1 - a) + piece * a
    known[y0:y1, x0:x1] |= gap; left[y0:y1, x0:x1] &= ~gap
    pad = px(4); b = (slice(max(0, y0 - pad), y1 + pad), slice(max(0, x0 - pad), x1 + pad))
    new = ((hole > 0) & known)[b][..., None]
    soft[b] = np.where(new, ground(out[b]), soft[b])
    light[b] = np.where(new, cv2.GaussianBlur(out[b], (0, 0), 1.2 * PEN), light[b])

# ── roads and rivers across the gaps ──
Z = 3
big = cv2.resize(np.clip(out, 0, 255).astype(np.uint8), None, fx=Z, fy=Z, interpolation=cv2.INTER_CUBIC)
def curve(p, step):
    P, pts = [p[0]] + p + [p[-1]], []
    for a, b, c, d in zip(P, P[1:], P[2:], P[3:]):
        a, b, c, d = (np.array(q, float) for q in (a, b, c, d))
        pts += [.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for t in np.linspace(0, 1, 40, endpoint=False)]
    pts = np.array(pts + [p[-1]], float)
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    q = np.arange(0, along[-1], step)
    return np.c_[np.interp(q, along, pts[:, 0]), np.interp(q, along, pts[:, 1])]
def ink(line, colour, width):
    cv2.polylines(big, [np.round(curve(line, 1) * Z * 16).astype(np.int32)], False, colour, max(1, int(width * PEN * Z)), cv2.LINE_AA, 4)
edge, water, outer, inner = data['river']
for kind, line in data['lines']:
    if kind in 'rR':
        k = 1 if kind == 'R' else .5
        ink(line, edge, outer * k); ink(line, water, inner * k * (1 if kind == 'R' else .7))
for kind, line in data['lines']:
    if kind == 's': ink(line, (190, 215, 225), 3.6); ink(line, *(((78, 62, 148), 2.6) if MAP == 'sever' else ((38, 36, 118), 1.9)))
    if kind == 'd':
        for r, c in ((2.2, (190, 215, 225)), (1.45, (38, 36, 118))):
            for x, y in curve(line, 5.2 * PEN): cv2.circle(big, (int(x * Z), int(y * Z)), int(r * PEN * Z), c, -1, cv2.LINE_AA)
mended = cv2.resize(big, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32)
done = np.where((hole > 0)[..., None], mended, im)
cv2.imwrite(f'{ROOT}/tools/clean/{MAP}.webp', np.clip(done, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 88])
print(MAP, 'left empty:', int(left.sum()))
