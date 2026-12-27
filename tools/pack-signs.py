"""Packs the drawings of the lasting signs (Frozen, Ice Wall, Firewall, Holy Light, Mercy, targets) into one sheet for the board.
python3 tools/pack-signs.py <folder with the layers> : writes public/ui/signs/board.webp and src/render/papercraft/sign-cells.json.
A cell is [x, y, width, height, pivot, rows below the foot], as in the sheet of the figures. The floors of light and fire are thin colour, so they fit every stone."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
LAYERS = Path(sys.argv[1]); ROOT = Path(__file__).resolve().parents[1]; info = json.loads((LAYERS / 'layers.json').read_text())['layers']
rgb = lambda c: np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float)
art = {}
for name, about in info.items():
    if 'foot' not in about or 'cell' in about or name in ('press', 'bolt', 'check-from') or name.startswith('dome-low'): continue
    a = Image.open(LAYERS / (name + '.png')).convert('RGBA')
    if name.startswith('mercy-pawn'):  # its soft shadow comes with it
        under = Image.new('RGBA', a.size); fx, fy = about['foot']; ImageDraw.Draw(under).ellipse((fx + 12, fy + 6, fx + 29, fy + 11), (12, 9, 20, 120)); under.alpha_composite(a); a = under
    art[name] = (a, about['foot'])
def floor(w, h, fx, fy, steps):
    """`steps`: (where, colour, strength), one over the other."""
    y, x = np.mgrid[0:h, 0:w].astype(float); x -= fx; y -= fy; o = np.zeros((h, w, 4)); 
    for where, colour, k in steps:
        z = where(x, y); was = o[z, 3:4]; now = k + was * (1 - k); o[z, :3] = (rgb(colour) * k + o[z, :3] * was * (1 - k)) / now; o[z, 3:4] = now
    o[..., 3] *= 255; return Image.fromarray(o.round().astype('uint8'))
ring = lambda lim: lambda x, y: np.hypot(x / 31, (y + 3) / 11.5) <= lim
art['holy-light-floor'] = (floor(72, 32, 36, 18, [(ring(.94), '#ffeda6', .26), (ring(.74), '#ffeda6', .44), (ring(.5), '#ffeda6', .66)]), [36, 18])
near = lambda lim, top: lambda x, y: (np.hypot(x / 35, (y - 7) / 8.5) + .015 * np.sin(x * .9 + y) < lim) & (y > top) & (abs(x) < 33) & (y < 13)
for name, k in (('firewall-floor', .26), ('firewall-floor-flame', .08)): art[name] = (floor(72, 30, 36, 12, [(near(1.22, -6), '#d6521c', k), (near(1, -1), '#1c0d12', .44)]), [36, 12])
cells, rows, WIDE = {}, [], 512; x = y = high = 0
trimmed = {n: (a.crop(a.getbbox()), f[0] - a.getbbox()[0], a.getbbox()[3] - f[1]) for n, (a, f) in art.items()}
sheet = Image.new('RGBA', (WIDE, 2048))
for name in sorted(trimmed, key=lambda n: (-trimmed[n][0].height, n)):
    a, pivot, below = trimmed[name]
    if x + a.width > WIDE: x, y, high = 0, y + high + 1, 0
    sheet.paste(a, (x, y)); cells[name] = [x, y, a.width, a.height, pivot, below]; x += a.width + 1; high = max(high, a.height)
sheet = sheet.crop((0, 0, WIDE, y + high)); out = ROOT / 'public/ui/signs/board.webp'; out.parent.mkdir(parents=True, exist_ok=True)
sheet.save(out, lossless=True, quality=100, method=6, exact=False)
(ROOT / 'src/render/papercraft/sign-cells.json').write_text('{\n' + ',\n'.join(f'  "{n}": {json.dumps(c)}' for n, c in sorted(cells.items())) + '\n}\n')
print(sheet.size, out.stat().st_size, 'bytes', len(cells), 'cells')
