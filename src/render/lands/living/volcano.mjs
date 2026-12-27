/* The fire of the volcano, its smoke and the sky behind it, drawn dot by dot by the rule of the approved film. Same places, same times.
   volcano(o, sky, shape): o = the numbers in parts.json, sky = the painted sky without fire (RGBA dots, 718 wide), shape = where the painted fire was hot (grey, every second dot).
   Returns draw(ms, out): writes the rows 0 to o.rows of the 718 wide picture `out` (Uint32, little-endian RGBA); only sky dots are touched. */
const W = 718, LOOP = 12, CX = 431, CY = 74, TOP = 76;
const hash = (a, b, c) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const mod = (a, n) => ((a % n) + n) % n, soft = (x) => x * x * (3 - 2 * x), ease = (x) => soft(x < 0 ? 0 : x > 1 ? 1 : x);
const noise = (u, v, pu, seed) => { const i = Math.floor(u), j = Math.floor(v), a = soft(u - i), b = soft(v - j), i0 = pu ? mod(i, pu) : i, i1 = pu ? mod(i + 1, pu) : i + 1; return (hash(i0, j, seed) * (1 - a) + hash(i1, j, seed) * a) * (1 - b) + (hash(i0, j + 1, seed) * (1 - a) + hash(i1, j + 1, seed) * a) * b; };
const rint = (x) => { const r = Math.round(x); return r - x === .5 && r % 2 ? r - 1 : r; };
const colour = (c) => (0xff000000 | parseInt(c.slice(5, 7), 16) << 16 | parseInt(c.slice(3, 5), 16) << 8 | parseInt(c.slice(1, 3), 16)) >>> 0;
const light = (v) => (v & 255) * .3 + (v >>> 8 & 255) * .59 + (v >>> 16 & 255) * .11;
const FLOOR = [[300, 84], [331, 79], [352, 73], [372, 69], [382, 67], [400, 68], [431, 72], [460, 68], [480, 63], [497, 66], [520, 74], [560, 84]];
const floor = (x) => { if (x <= 300) return 84; for (let i = 1; i < FLOOR.length; i++) if (x <= FLOOR[i][0]) { const [a, p] = FLOOR[i - 1], [b, q] = FLOOR[i]; return p + (q - p) * (x - a) / (b - a); } return 84; };
export function volcano(o, sky, shape) {
  const H = o.rows, N = W * H, lava = o.lava.map(colour), ash = o.ash.map(colour), bright = lava.map(light), stone = new Set(o.stone);
  const open = new Uint8Array(N), inner = new Uint8Array(N), hot = new Uint8Array(N), tone = new Float32Array(N), late = new Float32Array(W * 176);
  for (let i = 0; i < N; i++) { open[i] = sky[i] >>> 24 ? 1 : 0; hot[i] = open[i] && i < W * 72 && !stone.has(i) ? 1 : 0; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; inner[i] = open[i] && (y < 1 || open[i - W]) && (y > H - 2 || open[i + W]) && (x < 1 || open[i - 1]) && (x > W - 2 || open[i + 1]) ? 1 : 0; }
  const [tw, tq, tv] = o.tone, th = tv.length / tw, coarse = (a, w, h, q, x, y) => { const u = x / q, v = y / q, i = Math.min(u | 0, w - 2), j = Math.min(v | 0, h - 2), s = u - i, t = v - j, k = j * w + i; return (a[k] * (1 - s) + a[k + 1] * s) * (1 - t) + (a[k + w] * (1 - s) + a[k + w + 1] * s) * t; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tone[y * W + x] = Math.max(1, coarse(tv, tw, th, tq, x, y));
  // every streak of sky has its own moment to be handed over to its next copy: soft lumps, spread evenly over the loop
  { const n = new Float64Array(W * 176), order = new Uint32Array(W * 176); for (let y = 0, i = 0; y < 176; y++) for (let x = 0; x < W; x++, i++) { n[i] = noise(x / 46, y / 5, 0, 3) * .6 + noise(x / 19, y / 3, 0, 4) * .4; order[i] = i; } order.sort((a, b) => n[a] - n[b]); for (let i = 0; i < order.length; i++) late[order[i]] = i / order.length; }
  const sw = 360, heat = new Float32Array(W * TOP), far = new Float32Array(W * 72), turn = new Float32Array(W * 72), away = new Float32Array(W * 72), when = new Float32Array(W * 72);
  for (let y = 0; y < TOP; y++) for (let x = 0; x < W; x++) heat[y * W + x] = coarse(shape, sw, shape.length / sw, 2, x, y) / 20;
  for (let y = 0; y < 72; y++) for (let x = 0; x < W; x++) { const i = y * W + x, dx = (x - CX) * .82, dy = CY - y, r = Math.hypot(dx, dy) + 1e-6; far[i] = r; turn[i] = Math.atan2(dx, Math.max(dy, .01)); when[i] = -118 / 52 * Math.log(Math.min(1, Math.max(.05, 1 - r / 118))); away[i] = Math.min(1, Math.max(.25, r / 26)); }
  const back = new Uint32Array(N); let drawn = -1;
  const drift = (t) => {
    const u = t / LOOP;
    for (let y = 0; y < H; y++) {
      const speed = y >= 90 ? 4 : 9 - 5 * y / 90, da = rint(speed * t), db = rint(speed * (t - LOOP));
      for (let x = 0, i = y * W; x < W; x++, i++) if (open[i]) {
        const xa = Math.min(W - 1, Math.max(0, x - da)), xb = Math.min(W - 1, Math.max(0, x - db)), a = inner[y * W + xa], b = inner[y * W + xb];
        if (!a && !b) { back[i] = sky[i]; continue; }
        const k = y * W + ((b && !a) || (b && late[y * W + mod(x - da, W)] < u) ? xb : xa), g = rint(Math.min(1.7, Math.max(.5, tone[i] / tone[k])) * 12) / 12, v = sky[k];
        back[i] = (0xff000000 | Math.min(255, (v >>> 16 & 255) * g) << 16 | Math.min(255, (v >>> 8 & 255) * g) << 8 | Math.min(255, (v & 255) * g)) >>> 0;
      }
    }
  };
  const smoke = (t, out) => {
    const live = o.puffs.map((p) => [mod(t - p[0], LOOP), p]).filter(([u, p]) => u < p[8]).sort((a, b) => b[0] - a[0]);
    for (const [u, [, px, py, vx, ax, vy, pr, grow, life, wave]] of live) {
      const x = px + vx * u + ax * u * u / 2, y = py - vy * u + vy * .055 * u * u, r = (pr * (.45 + .55 * ease(u / 1.1)) + grow * u) * (1 - ease((u - (life - 3.2)) / 3.2)); if (r < 1.5) continue;
      const x0 = Math.trunc(Math.max(0, x - r * 1.25 - 1)), x1 = Math.trunc(Math.min(W, x + r * 1.25 + 2)), y0 = Math.trunc(Math.max(0, y - r * 1.25 - 1)), y1 = Math.trunc(Math.min(72, y + r * 1.25 + 2)), mx = rint(x), my = rint(y);
      const n = Math.hypot(CX - x, 82 - y), lx = (CX - x) / n, ly = (82 - y) / n, glow = Math.min(1, Math.max(.12, 1.25 - n / 82));
      for (let v = y0; v < y1; v++) for (let h = x0, i = v * W + x0; h < x1; h++, i++) if (hot[i]) {
        const dx = (h - mx) / r, dy = (v - my) / r, d = Math.sqrt(dx * dx + dy * dy); if (d >= 1.17) continue;
        const a = Math.atan2(dy, dx), edge = .9 + .2 * Math.abs(Math.sin(a * 3.5 + wave)) + .07 * Math.abs(Math.sin(a * 6.5 - wave * 2)); if (d >= edge) continue;
        const lit = dx * lx + dy * ly, k = 1.5 + lit * 2.7 * (glow + .15) + Math.max(-dy * .55 - dx * .25, 0) * 2 + (noise(dx * 2.2 + wave * 7, dy * 2.2 + 3, 0, 17) - .5) * 2 + glow * 1.6 - (d > edge - .13 && lit < .2 ? 1.4 : 0);
        out[i] = ash[Math.min(ash.length - 1, Math.max(0, rint(k)))];
      }
    }
  };
  const fire = (t, out) => {
    for (let y = 0; y < 72; y++) for (let x = 0, i = y * W; x < W; x++, i++) if (hot[i]) {
      let h = 0; const w = when[i]; for (const [at, p] of o.heaves) { const u = mod(t - w - at, LOOP); h += p * ease(u / .5) * (1 - ease((u - .7) / 1.7)); }
      const k = 1 / (1 + .34 * h), base = heat[Math.min(175, Math.max(0, rint(CY - (CY - y) * k))) * W + Math.min(W - 1, Math.max(0, rint(CX + (x - CX) * k)))]; if (!(base > .9)) continue;
      const reach = away[i], most = base + 6.5 * reach + h * .8 - .5; if (most <= 3.2) continue;
      const u = w - t, bend = turn[i] + .1 * Math.sin(2 * Math.PI * t / LOOP * 2 - w * 2.2) * Math.min(1, far[i] / 70), q = noise(u / .86, bend * 3.4 + 30, 14, 71) * .42 + noise(u / .75, bend * 13 + 30, 16, 72) * .38 + noise(u / .5, bend * 27 + 30, 24, 73) * .2;
      const v = base + (q - .5) * 13 * reach + h * .8 - .5; if (v > 3.2) out[i] = lava[Math.min(11, Math.max(0, rint(v)))];
    }
  };
  // thrown lava: a head of two or three dots with a tail that thins out, along a true arc
  const throws = (t, out) => { for (const [at, vx, vy, size, life] of o.throws) {
    const u = mod(t - at, LOOP); if (u >= life + .35) continue;
    for (let k = Math.trunc(7 + size * 3) - 1; k >= 0; k--) {
      const w = u - k * .03; if (w < 0 || w > life) continue; const x = CX + vx * w + vx * .05 * w * w, y = 70 - vy * w + 17 * w * w; if (y > floor(x) || y < 0) continue;
      const j = Math.min(12, Math.max(6, rint(12 - 4.2 * (w / life) - k * .3))), wide = Math.max(1, Math.trunc(k < 4 ? size : k < 8 ? size - 1 : 1)), half = wide >> 1, y0 = Math.max(0, rint(y) - half), y1 = Math.max(0, rint(y) - half + wide), x0 = Math.max(0, rint(x) - half);
      for (let v = y0; v < y1; v++) for (let h = x0; h < Math.min(W, x0 + wide); h++) { const i = v * W + h; if (i < N && open[i] && light(out[i]) < bright[j]) out[i] = lava[j]; }
    }
  } };
  return (ms, out) => { const t = mod(ms / 1000, LOOP); if (drawn !== t) { drawn = t; drift(t); } for (let i = 0; i < N; i++) if (open[i]) out[i] = back[i]; smoke(t, out); fire(t, out); throws(t, out); };
}
