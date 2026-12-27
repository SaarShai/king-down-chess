/* The living Earth and Frost places. One dot of the painting is one dot here; no blur, no half dots, no light on the squares.
   Everything is a function of the time and of the gusts, so a film, a test and a match show the same picture. */
const LOOP = 12000, TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const ease = v => (v = clamp(v, 0, 1)) * v * (3 - 2 * v);
const pack = h => (0xff000000 | parseInt(h.slice(5, 7), 16) << 16 | parseInt(h.slice(3, 5), 16) << 8 | parseInt(h.slice(1, 3), 16)) >>> 0;
const roll = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const mix = (c, d, k) => { const m = s => Math.round((c >> s & 255) * (1 - k) + (d >> s & 255) * k); return (0xff000000 | m(16) << 16 | m(8) << 8 | m(0)) >>> 0; };
const lum = c => .3 * (c & 255) + .59 * (c >> 8 & 255) + .11 * (c >> 16 & 255);

/* Soft lumps that repeat: nx x ny cells of cx x cy dots, three octaves. */
function lumps(cx, cy, nx, ny, seed) {
  const w = cx * nx, h = cy * ny, a = new Float32Array(w * h); let lo = 9, hi = -9;
  for (const [f, part] of [[1, .6], [2, .28], [4, .12]]) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x * f / cx, v = y * f / cy, i = Math.floor(u), j = Math.floor(v), s = q => q * q * (3 - 2 * q), p = s(u - i), q = s(v - j);
    const at = (m, n) => roll((m % (nx * f)) + seed * 131 + f * 977, (n % (ny * f)) + seed * 17);
    a[y * w + x] += part * ((at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q);
  }
  for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo);
  return { w, h, a };
}

/* One wind. A gust comes from the far left; every thing feels it at its own time and follows by its own weight. */
class Wind {
  constructor() { this.gusts = []; this.past = 0; this.tables = {}; const n = 460; this.push = new Float32Array(n); this.sum = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i * 20; this.push[i] = ease(t / 520) * (1 - ease((t - 1150) / 2500)); this.sum[i] = (i ? this.sum[i - 1] : 0) + this.push[i] * .02; } }
  delay(x, near) { return near * 600 + x / 718 * 650; }
  static breath(s) { return .2 + .06 * Math.sin(TAU * 2 * s / 12) + .04 * Math.sin(TAU * 5 * s / 12 + 1); }
  read(table, ms, x, near, end) { let v = 0; for (const g of this.gusts) { const t = (ms - g.at - this.delay(x, near)) / 20; if (t > 0) v += g.power * (t >= table.length - 1 ? end : table[t | 0] + (table[(t | 0) + 1] - table[t | 0]) * (t % 1)); } return v; }
  at(ms, x, near) { return Wind.breath((ms - this.delay(x, near)) / 1000) + this.read(this.push, ms, x, near, 0); }
  /* how far the air has come, in "wind seconds" */
  run(ms, x, near) { const s = (ms - this.delay(x, near)) / 1000, c = q => .2 * q - .06 * 12 / (TAU * 2) * Math.cos(TAU * 2 * q / 12) - .04 * 12 / (TAU * 5) * Math.cos(TAU * 5 * q / 12 + 1); return this.past + c(s) + this.read(this.sum, ms, x, near, this.sum[this.sum.length - 1]); }
  /* the same gust, felt by a thing with weight: it comes late and swings past */
  felt(ms, x, near, tight, damp) {
    const key = tight + '/' + damp; let t = this.tables[key];
    if (!t) { t = this.tables[key] = new Float32Array(460); let v = 0, s = 0; for (let i = 0; i < 460; i++) { for (let k = 0; k < 5; k++) { s += ((this.push[i] - v) * tight * tight - 2 * damp * tight * s) * .004; v += s * .004; } t[i] = v; } for (let i = 400; i < 460; i++) t[i] *= (459 - i) / 60; }
    return this.read(t, ms, x, near, 0);
  }
}

const paste = (land, sheet, cx, cy, w, h, x, y) => land.stamp(sheet, [cx, cy, w, h], x, y);

const parts = {
  /* Clouds and mist drift, but only as their own painted dots: every dot of the mask has a place on the colour row of its material; the
     streaks (what is lighter or darker than the row around it) slide along the row, the glow stays. Two sets of streaks take turns, so at
     0 s the picture is the painting itself. A dot whose tone does not change keeps its painted colour. */
  drift(land, o) {
    const { W, base, out } = land, m = land.mask(o.mask), shade = o.shade && land.mask(o.shade), [x0, y0, x1, y1] = o.box, w = x1 - x0, h = y1 - y0, ink = [12, 16, 36], row = o.ramp.map(pack), L = row.length, at = [], lv = new Float32Array(w * h).fill(-1), k = i => shade ? shade[i] / 255 : 1;
    const table = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (m[i] < 128) continue; let best = 1e9, b = 0; for (let j = 0; j < L; j++) { let d = 0; for (let q = 0; q < 3; q++) { const c = row[j] >> 8 * q & 255, v = c * k(i) + ink[q] * (1 - k(i)) - (base[i] >> 8 * q & 255); d += v * v; } if (d < best) { best = d; b = j; } } lv[(y - y0) * w + x - x0] = b; at.push(i); for (let j = 0; j < L; j++) { const f = q => Math.round((row[j] >> 8 * q & 255) * k(i) + ink[q] * (1 - k(i))); table.push((0xff000000 | f(2) << 16 | f(1) << 8 | f(0)) >>> 0); } }
    const glow = new Float32Array(w * h), det = new Float32Array(w * h), R = o.wide || 16; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (lv[y * w + x] < 0) continue; let s = 0, n = 0; for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) { const q = lv[v * w + u]; if (q >= 0) { s += q; n++; } } glow[y * w + x] = s / n; det[y * w + x] = lv[y * w + x] - s / n; }
    const spots = Int32Array.from(at), tab = Uint32Array.from(table), turns = o.turns || 1, D = o.speed * LOOP / 1000 / turns, gain = o.gain || 1.15;
    return ms => { const p = ms / LOOP * turns, a = ((p + .5) % 1 + 1) % 1, b = (p % 1 + 1) % 1, wa = Math.abs(Math.sin(Math.PI * a)), wb = Math.abs(Math.sin(Math.PI * b)), da = Math.round(D * (a - .5)), db = Math.round(D * (b - .5)), g = 1 + (gain - 1) * 4 * wa * wa * wb * wb;
      for (let j = 0; j < spots.length; j++) { const i = spots[j], y = (i / W | 0) - y0, x = i % W - x0, r = y * w, q = r + x, ua = ((x - da) % w + w) % w, ub = ((x - db) % w + w) % w, v = Math.round(glow[q] + g * (wa * det[r + ua] + wb * det[r + ub])), c = clamp(v, Math.max(0, lv[q] - 1), Math.min(L - 1, lv[q] + 1)); if (c !== lv[q]) out[i] = tab[j * L + c]; } };
  },
  /* A plume of smoke, opaque, in the flat tones of the painted one: a thread at the chimney, uneven lumps that climb, broken off at the top. */
  plume(land, o) {
    const { W, H, out } = land;
    const list = o.items.map(p => ({ ...p, n: lumps(p.cell || 6, p.cell || 6, 7, p.tall || 8, p.seed), c: (p.tones || o.tones).map(pack) })), keep = new Int8Array(200 * 90), stack = [];
    return ms => { for (const p of list) { const { n, c } = p, up = p.laps * n.h * ms / LOOP, rise = p.laps * n.h / LOOP, ay = p.at[1], mid = new Float32Array(p.high + 1), half = new Float32Array(p.high + 1), now = land.wind.run(ms, p.at[0], p.near);
      // where the air has carried what left the chimney h / rise milliseconds ago
      const drift = new Float32Array(p.high + 1), bend = p.bend || 1;
      for (let h = 0; h <= p.high; h++) drift[h] = p.far * Math.tanh(p.blow * (now - land.wind.run(ms - h / rise, p.at[0], p.near)) / p.far);
      for (let h = p.high; h > 0; h--) drift[h] -= drift[h - 1]; // per row; a gust bends the smoke, more and more the higher it is, and never lays it flat
      for (let h = 0, q = drift[0]; h <= p.high; h++) { const a = h / p.high, most = bend * (.35 + .75 * a), s = h ? clamp(drift[h], -most, most) : 0; q += s; mid[h] = p.at[0] + q + (.3 + p.curl * a) * Math.sin(TAU * (h / p.wave - p.turns * ms / LOOP + p.seed * .37)); half[h] = (1.2 + (p.wide - 1.2) * Math.pow(a, .8)) * Math.hypot(1, s) * (1 + .25 * Math.abs(s)); }
      const X0 = Math.max(0, Math.floor(Math.min(...mid) - p.wide - 3)), bw = Math.min(200, Math.min(W, Math.ceil(Math.max(...mid) + p.wide + 4)) - X0), bh = p.high + 1; keep.fill(-1, 0, bw * bh);
      for (let h = 0; h <= p.high; h++) { const a = h / p.high, y = ay - h; if (y < 0) break; for (let x = 0; x < bw; x++) { const u = (X0 + x + .5 - mid[h]) / half[h]; if (u < -1.6 || u > 1.6) continue;
        const sx = ((Math.round(X0 + x - mid[h]) % n.w) + n.w) % n.w, sy = ((Math.round(up - h) % n.h) + n.h) % n.h, e = n.a[sy * n.w + sx], f = n.a[(sy * 2 + 7) % n.h * n.w + (sx * 2 + 3) % n.w], solid = 1 - Math.abs(u) + (e - .5) * (.35 + 1.9 * a) - .1 - a * a * p.fray; if (solid < .16) continue;
        const lit = u * p.sun * .6 + (e - .5) * .9 + (f - .5) * 1.1 - a * .7 + .3; keep[h * bw + x] = lit > .42 ? 0 : lit > -.3 ? 1 : 2; } }
      // crumbs of one to three dots look like noise: out with them
      for (let q = 0; q < bw * bh; q++) { if (keep[q] < 0 || keep[q] > 9) continue; stack.length = 0; stack.push(q); keep[q] += 10; for (let s = 0; s < stack.length; s++) { const t = stack[s], x = t % bw; for (const v of [x ? t - 1 : -1, x < bw - 1 ? t + 1 : -1, t - bw, t + bw]) if (v >= 0 && v < bw * bh && keep[v] >= 0 && keep[v] < 10) { keep[v] += 10; stack.push(v); } } if (stack.length < 4) for (const t of stack) keep[t] = -1; }
      for (let q = 0; q < bw * bh; q++) if (keep[q] >= 10) { const y = ay - (q / bw | 0); if (y >= 0) out[y * W + X0 + q % bw] = c[keep[q] - 10]; } } };
  },
  /* Falling water: the painted fall stays, its ledges too; light and dark strands, two dots wide and 9 to 17 long, run down inside it. */
  fall(land, o) {
    const { W, base, out } = land, m = land.mask(o.mask), ramp = o.ramp.map(pack), Lm = ramp.map(lum), at = [], lv = [], T = o.period;
    for (let i = 0; i < m.length; i++) if (m[i] > 200) { const q = lum(base[i]); let b = 0; for (let k = 1; k < Lm.length; k++) if (Math.abs(Lm[k] - q) < Math.abs(Lm[b] - q)) b = k; at.push(i); lv.push(b); }
    const own = g => ({ off: roll(g, 5) * T, laps: o.laps + (roll(g, 6) * 3 | 0), a: 9 + (roll(g, 7) * 9 | 0), b: 4 + (roll(g, 8) * 6 | 0), c: 9 + (roll(g, 9) * 6 | 0) }), G = Array.from({ length: (W >> 1) + 1 }, (_, g) => own(g + (o.seed || 1) * 400));
    return ms => { for (let j = 0; j < at.length; j++) { const i = at[j], g = G[i % W >> 1], q = (((i / W | 0) + g.off - g.laps * T * ms / LOOP) % T + T) % T, d = q < g.a ? 1 : q < g.a + g.b ? 0 : q < g.a + g.b + g.c ? -1 : 0; if (d) out[i] = ramp[clamp(lv[j] + d, 0, ramp.length - 1)]; } };
  },
  /* Rows of still water move against each other. Only dots of the mask move, and only onto dots of the mask. */
  water(land, o) {
    const { W, base } = land, m = land.mask(o.mask), [x0, y0, x1, y1] = o.box;
    return ms => { for (let y = y0; y < y1; y++) { const r = y >> 1, turns = 2 + (roll(r, 3) * 3 | 0), s = Math.round((o.sway + o.grow * (y - y0) / (y1 - y0)) * Math.sin(TAU * (turns * ms / LOOP + roll(r, 8)))); if (!s) continue;
      for (let x = x0; x < x1; x++) { const i = y * W + x; if (m[i] > 128 && x - s >= x0 && x - s < x1 && m[i - s] > 128) land.out[i] = base[i - s]; } } };
  },
  /* Cut-out pieces of the painting that ride on the water. */
  floats(land, o) {
    return ms => { for (const f of o.items) { const g = land.wind.felt(ms, f.at[0], .7, 1.6, .8); land.stamp(o.sheet, f.cut, f.at[0] + Math.round(f.sway * Math.sin(TAU * (ms / LOOP + f.phase)) + g * f.push), f.at[1] + (f.bob ? Math.round(.6 * Math.sin(TAU * (3 * ms / LOOP + f.phase))) : 0)); } };
  },
  /* Trees: the crown leans, the boughs nod, heavy ones slower. `kind` bough = held at the side, net = held above. */
  trees(land, o) {
    const s = land.picture(o.sheet), SW = land.width(o.sheet), { W, H } = land;
    return ms => { for (const t of o.items) {
      const [cx, cy, w, h] = t.cut, [ax, ay] = t.at, near = t.near, mid = t.pivot[0], slow = t.slow || 2;
      const lean = t.lean * (land.wind.felt(ms, mid, near, t.tight || 5, t.damp || .28) + .22 * Math.sin(TAU * (slow * ms / LOOP + t.phase)) + .08);
      const nod = t.nod * (land.wind.felt(ms, mid, near, (t.tight || 5) * 1.25, .2) * .9 + .45 * Math.sin(TAU * ((slow + 1) * ms / LOOP + t.phase * 1.7))), load = land.loads ? land.loads(t.name, ms) : 0;
      const col = t.col || (t.col = Float32Array.from({ length: w + 16 }, (_, x) => { const X = ax + x - 8; return t.kind === 'bough' ? Math.pow(clamp(Math.abs(X - mid) / t.span, 0, 1.2), 1.25) : Math.min(1.2, Math.abs(X - mid) / t.half); }));
      for (let y = -6; y < h + 6; y++) { const Y = ay + y; if (Y < 0 || Y >= H) continue; let dx = 0, l = 0, r = 0;
        if (t.kind === 'net') dx = Math.round(lean * clamp((Y - t.pivot[1]) / t.span, 0, 1.2));
        else if (t.kind === 'bough') l = r = lean + nod * .6 - load * 2.2;
        else { const k = clamp((t.pivot[1] - Y) / t.span, 0, 1.1), own = nod * .5 - load * (Y > t.pivot[1] - t.span * .5 ? 2 : 1); dx = Math.round(lean * Math.pow(k, 1.35)); l = own + nod * .5 * Math.sin(TAU * k * 1.4); r = own + nod * .5 * Math.sin(TAU * k * 1.4 + .9); }
        for (let x = Math.max(-8, -ax); x < Math.min(w + 8, W - ax); x++) { const X = ax + x, c8 = col[x + 8], u = x - (t.kind === 'bough' ? Math.round(lean * .3 * c8) : dx), v = y - Math.round((X < mid ? l : r) * c8); if (u < 0 || v < 0 || u >= w || v >= h) continue; const c = s[(cy + v) * SW + cx + u]; if (c >>> 24) land.out[Y * W + X] = c; } } } };
  },
  /* Snow (or leaves, seeds): one field of flakes for each depth. In the film the field closes on itself. */
  snow(land, o) {
    const { W, H } = land, D = .2 * LOOP / 1000 + land.wind.sum[459];
    const layers = o.depths.map((d, z) => { const V = d.fall * LOOP / 1000 / d.laps, list = []; for (let i = 0; i < d.count; i++) { const j = i + 1 + z * 1000, own = d.uneven ? 1 + d.uneven * (roll(j * 7, 3) * 2 - 1) : 1; list.push([(j * .754877666 % 1) * W, (j * .569840291 + roll(j, 11) * .06) % 1 * V * own, roll(j, 31), roll(j, 41) * d.art.length | 0, own, .8 + .4 * roll(j, 51)]); } return { d, V, list, art: d.art.map(a => a.map(r => [...r])), tones: land.shades(d.tones) }; });
    const stop = o.stop ? land.mask(o.stop) : null;
    return ms => { for (const { d, V, list, art, tones } of layers) {
      const drift = d.drift * land.wind.run(ms, 359, d.near), lap = d.drift * D / d.laps; // where a flake is after one lap
      for (const [hx, hy, dice, a, own, far] of list) { const Vo = V * own, x = hx + drift * far + d.sway * Math.sin(TAU * (d.turns * ms / LOOP + dice)), y = hy + d.fall * own * ms / 1000, from = Math.floor((y - o.box[3]) / Vo), to = Math.ceil((y - o.box[1]) / Vo);
        for (let k = from; k <= to; k++) { const py = Math.round(y - k * Vo), px = ((Math.round(x - k * lap * far) % W) + W) % W; if (py < o.box[1] || py >= o.box[3]) continue;
          art[d.tumble ? (((a + Math.floor((ms / LOOP + dice) * d.tumble)) % art.length) + art.length) % art.length : a].forEach((r, j) => r.forEach((c, i) => { if (c === '.') return; const X = px + i, Y = py + j; if (X >= W || Y >= H || Y < 0 || stop && stop[Y * W + X] < 128) return; const at = Y * W + X; land.out[at] = d.cover < 1 ? mix(land.out[at], tones[+c][land.dim[at]], d.cover) : tones[+c][land.dim[at]]; })); } } } };
  },
  /* A strip of drawings that runs round and round (the mill). */
  reel(land, o) { const s = land.art[o.sheet], { W, out } = land, [w, h] = o.size, [ax, ay] = o.at; return ms => { const k = (Math.floor(ms / o.every) % o.count + o.count) % o.count, cx = k % o.columns * w, cy = (k / o.columns | 0) * h; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = s.a[(cy + y) * s.w + cx + x]; if (c >>> 24) out[(ay + y) * W + ax + x] = c; } }; },
  /* Leaves, ferns, ivy: the painted dots of a crown move over the ground behind it; the wind runs through them as one wave.
     mask = how far a dot may go (255 = o.far dots); under = the same land without the leaves. */
  leaves(land, o) {
    const { W, H, base, out } = land, m = land.mask(o.mask), under = land.picture(o.under), n = lumps(...o.cells, o.seed || 1), S = Float32Array.from({ length: 256 }, (_, i) => Math.sin(TAU * i / 256)), at = [], reach = 5;
    for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) { let near = 0; for (let k = -reach; k <= reach && !near; k++) if (x + k >= 0 && x + k < W && m[y * W + x + k]) near = 1; if (near) at.push(y * W + x); }
    const spots = Int32Array.from(at), w = Float32Array.from(at, i => { if (m[i]) return m[i] / 255 * o.far; const x = i % W; for (let k = 1; k <= reach; k++) { if (x >= k && m[i - k]) return m[i - k] / 255 * o.far; if (x + k < W && m[i + k]) return m[i + k] / 255 * o.far; } return 0; });
    const ph = Uint8Array.from(at, i => { const x = i % W, y = i / W | 0; return ((n.a[y % n.h * n.w + x % n.w] * 210 - x * 2.1 - y * .7) % 256 + 512) % 256; }), lean = new Float32Array(W), osc = new Float32Array(W), slow = o.slow || 4, rest = Float32Array.from(at, (i, j) => w[j] * ((i / W | 0) > (o.calm || [H])[0] ? o.calm[1] : 1)), col = Uint16Array.from(at, i => i % W), N = spots.length, size = base.length;
    return ms => { for (let x = 0; x < W; x++) { lean[x] = land.wind.felt(ms, x, o.near, 4.2, .3) * .75; osc[x] = .30 + .42 * land.wind.at(ms, x, o.near); }
      const a = Math.round(ms / LOOP * slow * 256) & 255, b = Math.round(ms / LOOP * (slow + 3) * 256) & 255;
      for (let j = 0; j < N; j++) { const i = spots[j], x = col[j], f = osc[x] * rest[j], p = ph[j], dx = (lean[x] * w[j] + f * S[(a + p) & 255] + 64.5 | 0) - 64, dy = (f * .55 * S[(b + p + p) & 255] + 64.5 | 0) - 64; if (!dx && !dy) continue; const u = x - dx, s = i - (u < 0 ? x + u : u >= W ? x + u - 2 * W + 2 : dx) - dy * W; if (s < 0 || s >= size) continue; if (m[s]) out[i] = base[s]; else if (m[i]) out[i] = under[i]; } };
  },
  /* Running water: strands of light and dark pass along the stream; every dot keeps its own painted tone, one or two steps up or down. */
  stream(land, o) {
    const { W, base, out } = land, m = land.mask(o.mask), [x0, y0, x1, y1] = o.box, n = lumps(...o.cells, o.seed || 1), ramp = o.ramp.map(pack), L = ramp.map(lum), at = [], lv = []; const [tx, ty] = o.laps, slope = o.slope || 0, most = o.most || 2;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (m[i] < 128) continue; const q = lum(base[i]); let b = 0; for (let k = 1; k < L.length; k++) if (Math.abs(L[k] - q) < Math.abs(L[b] - q)) b = k; at.push(i); lv.push(b); }
    return ms => { const ox = Math.round(tx * n.w * ms / LOOP), oy = Math.round(ty * n.h * ms / LOOP); for (let j = 0; j < at.length; j++) { const i = at[j], y = i / W | 0, x = i - y * W, sx = ((Math.round((o.mid ? Math.abs(x - o.mid) : x) - slope * y) - ox) % n.w + n.w) % n.w, sy = ((y - oy) % n.h + n.h) % n.h, v = n.a[sy * n.w + sx], d = v > .70 ? most : v > .58 ? 1 : v < .30 ? -most : v < .42 ? -1 : 0; if (d) out[i] = ramp[clamp(lv[j] + d, 0, ramp.length - 1)]; } };
  },
  /* Lamps in the windows: every house has its own evening. Slow, never a blink. */
  lamps(land, o) {
    const id = land.mask(o.mask), { base, out } = land, list = []; for (let i = 0; i < id.length; i++) if (id[i]) list.push(i);
    const sh = [.74, .82, .9, 1, 1.08];
    return ms => { for (const i of list) { const h = id[i], v = .5 + .5 * Math.sin(TAU * (ms / LOOP * (1 + h % 2) + roll(h, 4))), q = roll(h, 9) < .45 ? 3 + Math.round(v) : Math.round(v * 4), k = sh[q], c = base[i], f = s => clamp(Math.round((c >> s & 255) * k), 0, 255); out[i] = (0xff000000 | f(16) << 16 | f(8) << 8 | f(0)) >>> 0; } };
  },

  /* The new edge of the board and the few things on it that answer the wind. */
  /* the still edge; where a thing moves, the true ground behind it is painted here */
  rim(land, o) { const a = land.picture(o.sheet), out = land.out, at = []; for (let i = 0; i < a.length; i++) if (a[i] >>> 24) at.push(i); const s = Int32Array.from(at); return () => { for (let j = 0; j < s.length; j++) out[s[j]] = a[s[j]]; }; },
  /* A strip of drawings from "leans back" to "leans far with the gust". Which one is shown follows the same rule as the approved boughs.
     Drawing `zero` is the approved still. */
  poses(land, o) {
    const [w, h] = o.size;
    const which = ms => { const n = land.wind, v = o.lean * (n.felt(ms, o.x, o.near, o.tight, o.damp) + .22 * Math.sin(TAU * (o.slow * ms / LOOP + o.phase)) + .04) + .6 * o.nod * (n.felt(ms, o.x, o.near, o.tight * 1.25, .2) * .9 + .45 * Math.sin(TAU * ((o.slow + 1) * ms / LOOP + o.phase * 1.7))); return Math.max(0, Math.min(o.count - 1, o.zero + Math.round(v / o.step))); };
    const tick = ms => { const k = which(ms); paste(land, o.sheet, k % o.columns * w, (k / o.columns | 0) * h, w, h, ...o.at); }; tick.which = which; return tick;
  },
  /* The lamp: a quiet round of drawings; when the gust arrives the flame ducks, stays low, and its light comes back step by step.
     A second gust that comes early never throws the light up: of two gusts the one that holds the flame lower is shown. */
  lamp(land, o) {
    const [w, h] = o.size;
    const which = ms => { let best = -1, deep = -1; for (const g of land.wind.gusts) { const q = Math.floor((ms - g.at - land.wind.delay(o.x, o.near)) / o.every), d = q <= o.low ? q / o.low : (o.gust - q) / (o.gust - o.low); if (q >= 0 && q < o.gust && d > deep) { deep = d; best = q; } } if (best >= 0) return o.rest + best; return (Math.floor(ms / o.every) % o.rest + o.rest) % o.rest; };
    const tick = ms => { const k = which(ms); paste(land, o.sheet, k % o.columns * w, (k / o.columns | 0) * h, w, h, ...o.at); }; tick.which = which; return tick;
  },
  /* Icicles: a drop swells at the tip, lets go and falls; by the clock, and once more for each gust, from left to right. */
  drip(land, o) {
    const [w, h] = o.size, swell = o.swell, s = swell.length * o.every;
    const show = (x, y, room, age) => { if (age < -s || age > 1500) return; if (age < 0) return paste(land, o.sheet, Math.floor((age + s) / o.every) * w, 0, w, h, x - 1, y); const d = Math.floor(o.pull * age * age / 2e6); if (d < room) paste(land, o.sheet, (swell.length + (d < 3 ? 0 : d < 12 ? 1 : 2)) * w, 0, w, Math.min(h, room - d), x - 1, y + d); };
    return ms => { for (const p of o.items) { for (const t of p.times) for (const k of [-LOOP, 0, LOOP]) { const m = land.film || o.clock ? ((ms % LOOP) + LOOP) % LOOP : ms; show(...p.at, p.fall, m - t - k); } for (const g of land.wind.gusts) show(...p.at, p.fall, ms - g.at - land.wind.delay(p.at[0], o.near) - p.late); } };
  },
};


class Land {
  constructor(score) { this.score = score; this.wind = new Wind(); [this.W, this.H] = score.size; this.art = {}; this.film = false; }
  async load(read) {
    for (const n of this.score.pictures) { const d = await read(n + '.webp'); this.art[n] = { w: d.width, h: d.height, a: new Uint32Array(d.data.buffer, d.data.byteOffset, d.data.byteLength >> 2) }; }
    this.base = this.art.land.a; this.image = new ImageData(this.W, this.H); this.out = new Uint32Array(this.image.data.buffer); this.masks = {};
    this.dim = new Uint8Array(this.W * this.H).fill(15); if (this.score.dark) { const m = this.mask(this.score.dark); for (let i = 0; i < m.length; i++) this.dim[i] = m[i] >> 4; }
    this.parts = this.score.parts.map(p => ({ name: p.name, tick: parts[p.kind](this, p) })); return this;
  }
  picture(n) { return this.art[n].a; } width(n) { return this.art[n].w; }
  /* 'masks:1' is the second colour channel of masks.png as one byte for each dot */
  mask(ref) { if (this.masks[ref]) return this.masks[ref]; const [n, c] = ref.split(':'), a = this.art[n].a, m = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) m[i] = a[i] >>> 8 * +c & 255; return this.masks[ref] = m; }
  /* a painting has darker corners; what moves there is as dark as the place. 16 steps, from the picture score.dark ('name:channel') */
  shades(hexes) { return hexes.map(h => Uint32Array.from({ length: 16 }, (_, i) => mix(pack('#0c1024'), pack(h), .25 + .75 * i / 15))); }
  stamp(sheet, [cx, cy, w, h], x, y) { const s = this.art[sheet], { out, W, H } = this; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = s.a[(cy + j) * s.w + cx + i], X = x + i, Y = y + j; if (c >>> 24 && X >= 0 && Y >= 0 && X < W && Y < H) out[Y * W + X] = c; } }
  gust(ms, power = 1) { this.wind.gusts.push({ at: ms, power }); if (this.wind.gusts.length > 6) this.wind.past += this.wind.gusts.splice(0, 1)[0].power * this.wind.sum[459]; }
  /* the whole land at one moment, 718 x 937, one Uint32 for each dot */
  paint(ms, only) { this.out.set(this.base); for (const p of this.parts) if (!only || only.includes(p.name)) p.tick(ms); return this.out; }
  draw(pen, ms) { this.paint(ms); pen.putImageData(this.image, 0, 0); }
}
/** score = earth.json or frost.json; read = a picture as ImageData. gust(ms) when a turn begins: always the whole gust of the approved film; draw(ms) shows the place at that moment. */
export async function wildPlace(pen, score, read) {
  const land = await new Land(score).load(read);
  return { draw: ms => land.draw(pen, ms), gust: ms => land.gust(ms, 1) };
}
