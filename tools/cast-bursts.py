"""cast-bursts.py <pixel-attacks folder>   The approved effects of the blows -> tools/cast-bursts.png and .json.

A living figure (cast-sheets.mjs) brings his own body. What his blow does to the other one (thorns, fire, ice, the beam of the
Maester) is in the approved attacks (moves.py), as layers under and over the body. This takes those layers from the hit on,
without the speed lines at the attacker, and counts them from the foot of the one who is hit. cast-sheets.mjs puts them in the
sheet of the figure. It needs numpy and Pillow. Knight, Pawn: the star of the game. Beast, Paladin, Archer: in their own drawings.
"""
import json, os, sys
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.abspath(sys.argv[1]))
os.chdir(os.path.join(os.path.abspath(sys.argv[1]), '../../..'))
import numpy as np
from PIL import Image
from moves import ATTACK, C0, G0

SQUARE, ALL = 66, -999
# name: the first frame (0 is the hit), how far to the attacker's side of the other one's foot it may reach, and the longest time of a frame before the hit
TAKE = {'maester': (0, -60), 'ogre': (0, -30), 'bishop': (0, -30), 'rook': (0, -30), 'queen': (-1, -45), 'king-flame': (0, -45), 'king-frost': (-1, ALL),
        'king-mud': (0, -45), 'king-shadow': (-1, -56, 20), 'king-spirit': (-1, -45), 'king-stratus': (-1, -30)}
# The living Maester stands a little farther away: his beam gets this many more columns, a copy of one of its own.
LONGER, COLUMN = 12, 47

cells, made = [], {}
for name, (first, side, *lead) in TAKE.items():
    seq = ATTACK[name](); frames = []; before = 0
    for i, (_body, under, over, ms) in enumerate(seq.f):
        at = i - seq.hit
        if at < first: continue
        if at < 0: ms = min([ms, *lead]); before += ms
        a = under.copy(); on = over[..., 3] > 0; a[on] = over[on]
        if name == 'maester' and at < 3:
            c = C0 + COLUMN; a = np.concatenate([a[:, LONGER:c], np.repeat(a[:, c:c + 1], LONGER, 1), a[:, c:]], 1)
        a[:, :max(0, C0 + SQUARE + side)] = 0
        if not a[..., 3].any():
            if not frames: raise SystemExit(f'{name}: nothing in frame {at}')
            break
        ys, xs = np.where(a[..., 3] > 0); y, x = int(ys.min()), int(xs.min()); cut = a[y:ys.max() + 1, x:xs.max() + 1]
        frames.append([len(cells), ms]); cells.append((cut, C0 + SQUARE - x, int(ys.max()) - G0))
    made[name] = {'from': -before, 'frames': frames}

wide = 512; place, X, Y, tall = [], 0, 0, 0
for cut, _p, _b in cells:
    h, w = cut.shape[:2]
    if X + w > wide: X, Y, tall = 0, Y + tall, 0
    place.append((X, Y)); X += w; tall = max(tall, h)
art = np.zeros((Y + tall, wide, 4), np.uint8)
for (cut, _p, _b), (x, y) in zip(cells, place): art[y:y + cut.shape[0], x:x + cut.shape[1]] = cut
art[art[..., 3] == 0] = 0
Image.fromarray(art).save(os.path.join(HERE, 'cast-bursts.png'), optimize=True)
with open(os.path.join(HERE, 'cast-bursts.json'), 'w') as f:
    json.dump({'cells': [[x, y, c.shape[1], c.shape[0], p, b] for (c, p, b), (x, y) in zip(cells, place)], 'bursts': made}, f, separators=(',', ':')); f.write('\n')
for name, m in made.items(): print(name, m['from'], [(ms, *cells[c][0].shape[1::-1], cells[c][1], cells[c][2]) for c, ms in m['frames']])
