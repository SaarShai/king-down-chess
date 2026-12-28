"""Packs the fire of Firewall below the lasting signs, in one sheet for the look with the sword.
python3.14 tools/pack-fire.py <folder with firewall-light.png and firewall-light.json> : reads public/ui/signs/board.webp (tools/pack-signs.py, run that first) and writes public/ui/signs/board-fire.webp and src/render/papercraft/fire-cells.json.
The places of the signs stay the same. A cell is [x, y, width, height, pivot, rows below the foot].
The arches are those of the approved film. A light is a drawn pool: each dot has one of a few steps, and its edge breaks up in short level strokes, as in the paintings of the boards."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
FROM = Path(sys.argv[1]); ROOT = Path(__file__).resolve().parents[1]; about = json.loads((FROM / 'firewall-light.json').read_text())
grey = np.array(Image.open(FROM / 'firewall-light.png').convert('RGBA')); step = np.where(grey[..., 3] > 0, np.select([grey[..., 0] < 50, grey[..., 0] < 104, grey[..., 0] < 165, grey[..., 0] < 226], [1, 2, 3, 4], 5), 0)
rgb = lambda c: [int(c[i:i + 2], 16) for i in (1, 3, 5)]
INKS = ['#241226', '#e9420d', '#ff831b', '#fed703', '#fff6d6']
# The colour and the strength of a step of light. No pure yellow: on dark stone it would turn green.
LIGHT = [('#ff7220', .17), ('#ff7e26', .3), ('#ff9a3a', .42), ('#ffb95a', .54)]
art = {}
def cut(n):
    x, y, w, h, left, top = about['cells'][n]; return step[y:y + h, x:x + w], [-left, h - top]
def paint(levels, table):
    out = np.zeros((*levels.shape, 4), 'uint8')
    for i, (ink, k) in enumerate(table): out[levels == i + 1] = [*rgb(ink), round(255 * k)]
    return Image.fromarray(out)
for name, first, count in (('up', 0, 6), ('arch', 6, 6), ('down', 12, 7), ('run', 25, 4), ('sole', 33, 4)):
    for i in range(count): levels, foot = cut(first + i); art[f'fire-{name}-{i}'] = (paint(levels, [(ink, 1) for ink in INKS]), foot)
for name, n, less in (('high-0', 50, 0), ('high-1', 51, 0), ('high-2', 52, 0), ('mid', 51, 1), ('low', 50, 2)):
    levels, foot = cut(n); art[f'fire-light-{name}'] = (paint(np.clip(levels - less, 0, 4), LIGHT), foot)
# The three low flames in the trailer. Copy the game dots, including the three rows below the foot.
atlas = ROOT / 'src/render/pixel'
picture = Image.open(atlas / 'atlas.webp').convert('RGBA')
frames = json.loads((atlas / 'atlas.json').read_text())['frames']
for i in (2, 3, 4):
    x, y, w, h, pivot, below = frames[f'fx-firewall-{i}']
    art[f'fire-keep-{i}'] = (picture.crop((x, y, x + w, y + h)), [pivot, below])
# The corners sit inside the move marks, on the ground behind the piece.
corner = np.zeros((56, 64, 4), 'uint8')
corner[:2, :11] = corner[:11, :2] = [*rgb('#ffdf76'), 255]
corner |= corner[::-1]
corner |= corner[:, ::-1]
art['fire-corners'] = (Image.fromarray(corner), [32, 4])
def pool(seed, steps, lean, tall):
    """The light of the three low flames, 23 dots apart. `steps`: (half its width, half its height) of the light of one flame, one for each step. `tall`: how strong each flame burns in this drawing; `lean`: the way that they bend."""
    rng = np.random.default_rng(seed); W, H, FOOT = 124, 72, 36; levels = np.zeros((H, W), int)
    for level, (wide, high) in enumerate(steps, 1):
        rough = [0, 0]
        for y in range(H):
            spans = []
            for at, k in zip((-23, 0, 23), tall):
                t = (y - FOOT - 3) / (high * k)
                if abs(t) < 1: half = wide * k ** .5 * (1 - abs(t) ** 2.2) ** .5; spans.append((at + lean * level - half, at + lean * level + half))
            if not spans: continue
            for side in (0, 1): rough[side] = int(rng.integers(-2, 3)) if rng.random() < .6 else rough[side]
            for a, b in spans: levels[y, max(0, round(W / 2 + a + rough[0])):min(W, round(W / 2 + b + rough[1]))] = level
            a, b = (round(W / 2 + f(s[i] for s in spans)) for i, f in ((0, min), (1, max)))
            for edge, way in ((a, -1), (b, 1)):  # a stroke that stands alone, as at the edge of the painted lights
                if rng.random() < .35: from_ = edge + way * int(rng.integers(3, 6)); to = from_ + way * int(rng.integers(3, 7)); levels[y, max(0, min(from_, to)):max(0, min(W, max(from_, to)))] = level
    return levels, [W // 2, H - FOOT]
STEPS = [(24, 25), (17, 18), (11, 11)]
for i, (lean, tall) in enumerate([(-1, (1, .86, 1.08)), (0, (.9, 1.12, .92)), (1, (1.1, .92, .84))]): levels, foot = pool(11 + i, STEPS, lean, tall); art[f'fire-light-{i}'] = (paint(levels, LIGHT), foot)
levels, foot = pool(12, [(17, 14)], 0, (.9, 1, .9)); art['fire-light-last'] = (paint(levels, LIGHT), foot)
board = Image.open(ROOT / 'public/ui/signs/board.webp').convert('RGBA'); WIDE = board.width; cells = {}; x, y, high = 0, board.height + 1, 0
trimmed = {n: (a.crop(a.getbbox()), f[0] - a.getbbox()[0], f[1] - (a.height - a.getbbox()[3])) for n, (a, f) in art.items()}
sheet = Image.new('RGBA', (WIDE, 2048)); sheet.paste(board, (0, 0))
for name in sorted(trimmed, key=lambda n: (-trimmed[n][0].height, n)):
    a, pivot, below = trimmed[name]
    if x + a.width > WIDE: x, y, high = 0, y + high + 1, 0
    sheet.paste(a, (x, y)); cells[name] = [x, y, a.width, a.height, pivot, below]; x += a.width + 1; high = max(high, a.height)
sheet = sheet.crop((0, 0, WIDE, y + high)); out = ROOT / 'public/ui/signs/board-fire.webp'
sheet.save(out, lossless=True, quality=100, method=6, exact=False)
(ROOT / 'src/render/papercraft/fire-cells.json').write_text('{\n' + ',\n'.join(f'  "{n}": {json.dumps(c)}' for n, c in sorted(cells.items())) + '\n}\n')
print(sheet.size, out.stat().st_size, 'bytes', len(cells), 'cells')
