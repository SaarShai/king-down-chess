// The living Spirit and Shadow places. All places are dots of the 718 x 937 match. Whole dots only, colours of the painting only.
// Everything repeats after spec.loop (12 s), except a gust, which comes when the game sends it.

const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = v => (v = clamp(v, 0, 1)) * v * (3 - 2 * v);
/** The same number for the same place, 0 to 1. */
const roll = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/** One wind. A gust enters far away on the left; `near` 0 = far hills, 1 = the player. */
class Wind {
  gusts = [];
  constructor(loop, { near = 700, across = 900, rise = 420, hold = 700, fall = 2600 } = {}) { Object.assign(this, { loop, near, across, rise, hold, fall }); }
  blow(at, power) { this.gusts = this.gusts.filter(g => at - g.at < 9000); this.gusts.push({ at, power }); }
  at(ms, x, near) {
    const a = ms / this.loop * TAU;
    // the quiet breath: three slow waves that fit the loop
    let sum = .2 + .11 * Math.sin(a * 2 - x * 2.2 - near) + .07 * Math.sin(a * 3 - x * 4 + 1) + .04 * Math.sin(a * 7 - x * 7);
    for (const g of this.gusts) { const t = ms - g.at - near * this.near - x * this.across; if (t > 0) sum += g.power * smooth(t / this.rise) * (1 - smooth((t - this.rise - this.hold) / this.fall)); }
    return Math.min(1.1, sum);
  }
}
/** A thing with weight follows late and swings past. */
class Spring {
  value = 0; speed = 0;
  constructor(tight, damp) { this.tight = tight; this.damp = damp; }
  follow(goal, ms) { for (let left = ms; left > 0; left -= 8) { const dt = Math.min(8, left) / 1000; this.speed += ((goal - this.value) * this.tight ** 2 - 2 * this.damp * this.tight * this.speed) * dt; this.value += this.speed * dt; } return this.value; }
}
/** Remembers the last second of a value, so that a tip can follow later than its root. */
class Past { list = new Float32Array(64); n = 0; add(v) { this.list[this.n = this.n + 1 & 63] = v; } ago(ticks) { return this.list[this.n - Math.round(ticks) & 63]; } fill(v) { this.list.fill(v); } }

const opaque = c => c >>> 24 > 127;

const TICK = 40;
function makeLand(spec, pic) {
  const W = spec.size[0], H = spec.size[1], sheet = new ImageData(W, H), out = new Uint32Array(sheet.data.buffer), plate = pic[spec.plate].d, rim = pic[spec.rim].d, edge = [], wind = new Wind(spec.loop, spec.wind);
  for (let i = 0; i < rim.length; i++) if (rim[i] >>> 24) edge.push(i);
  const env = { W, H, plate, pic, wind, loop: spec.loop, out }, make = (p, i) => KINDS[p.kind]({ ...p, seed: p.seed ?? i }, env), parts = spec.parts.map(make), front = (spec.front ?? []).map(make), all = [...parts, ...front];
  let clock; // the time that the springs have reached
  return {
    gust: (ms, power) => wind.blow(ms, power),
    /** The land at this moment: what lives behind the edge, the still edge, and what hangs or turns on it. Time may only go on; a jump of more than two seconds starts afresh. */
    draw(ms) {
      if (clock === undefined || ms < clock || ms - clock > 2000) clock = ms - 6000;
      while (clock + TICK <= ms) { clock += TICK; for (const p of all) p.step?.(clock); }
      out.set(plate); for (const p of parts) p.draw(ms); for (const i of edge) out[i] = rim[i]; for (const p of front) p.draw(ms);
      return sheet;
    },
  };
}

/** Puts a cut-out on the picture. */
function stamp(e, s, x, y, clip) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(e.W, x + s.w), y1 = Math.min(e.H, y + s.h);
  for (let v = y0; v < y1; v++) for (let u = x0, i = v * e.W + x0, j = (v - y) * s.w + x0 - x; u < x1; u++, i++, j++) { const c = s.d[j]; if (opaque(c) && (!clip || clip[i])) e.out[i] = c; }
}

const KINDS = {
  /** A still cut-out over what moves behind it. */
  still(p, e) { const s = e.pic[p.picture]; return { draw(ms) { stamp(e, s, p.at[0] + (p.slow ? Math.round(p.slow[0] * Math.sin(ms / e.loop * TAU * p.slow[1])) : 0), p.at[1]); } }; },

  /** The glow round the moon: rings (red of the picture, 1 to 4) that tint what passes behind them, cloud or sky, each with one step of colour. */
  halo(p, e) {
    const s = e.pic[p.picture], tones = [...e.pic[p.tones].d], known = new Map(), list = []; s.d.forEach((c, j) => { if (opaque(c)) list.push([(p.at[1] + Math.floor(j / s.w)) * e.W + p.at[0] + j % s.w, c & 255]); });
    const tint = (c, r) => { const a = p.rings[r - 1], v = [0, 1, 2].map(k => (c >> 8 * k & 255) * (1 - a) + p.tint[k] * a); let best = 0, far = 1e9; for (const t of tones) { const d = .6 * ((t & 255) - v[0]) ** 2 + ((t >> 8 & 255) - v[1]) ** 2 + .5 * ((t >> 16 & 255) - v[2]) ** 2; if (d < far) { far = d; best = t; } } return best; };
    return { draw() { for (const [i, r] of list) { const key = (e.out[i] & 0xffffff) * 8 + r; let t = known.get(key); if (t === undefined) known.set(key, t = tint(e.out[i], r)); e.out[i] = t; } } };
  },

  /** Candlelight behind the windows of the edge and on the stone beside them. Green of `room` = which light, blue = how far a dot lies from it:
   *  when a light sinks, the far dots darken first. The wind presses all of them down for a moment. Five painted steps, none between. */
  candles(p, e) {
    const levels = p.levels.map(n => e.pic[n].d), room = e.pic[p.room].d, list = []; for (let i = 0; i < room.length; i++) if (room[i] & 255) list.push(i, room[i] >> 8 & 255, (room[i] >> 16 & 255) / 200);
    const x = i => i < 5 ? .05 : .95;
    return { draw(ms) {
      const a = ms / e.loop * TAU, now = []; for (let n = 1; n < 16; n++) { const q = n * 2.4 + p.seed, w = e.wind.at(ms, x(n), p.near); now[n] = 1.15 * Math.sin(a * (3 + n % 3) + q) + .5 * Math.sin(a * (8 + n % 4) + q * 2) + .18 * Math.sin(a * 21 + q * 3) - 2.2 * clamp(w - .55, 0, .6); }
      for (let t = 0; t < list.length; t += 3) { const f = now[list[t + 1]], r = list[t + 2], v = f > 0 ? f * (1.15 - .5 * r) : f * (.55 + .8 * r), k = v < -1.55 ? 0 : v < -.95 ? 1 : v < -.4 ? 2 : v > 1.25 ? 4 : v > .6 ? 3 : -1; if (k >= 0) e.out[list[t]] = levels[k][list[t]]; }
    } };
  },

  /** A weight on its cord: it goes up and down with the pulley and swings a little. */
  weight(p, e) {
    const s = e.pic[p.picture], c = e.pic[p.cord], spring = new Spring(p.tight, p.damp); let v = 0;
    return {
      step(ms) { const a = ms / e.loop * TAU; v = spring.follow((e.wind.at(ms, p.at[0] / e.W, p.near) - .2) * p.lean + p.idle * Math.sin(a * p.swing + p.seed), TICK); },
      draw(ms) {
        const dy = Math.round(p.travel * Math.sin(ms / e.loop * TAU * p.beat)), end = p.at[1] + dy, long = end - p.top[1];
        for (let y = 0; y < long; y++) { const dx = Math.round(p.reach * v * y / long); for (let u = 0; u < c.w; u++) { const q = c.d[(((y - dy) % c.h) + c.h) % c.h * c.w + u]; if (opaque(q)) e.out[(p.top[1] + y) * e.W + p.top[0] + u + dx] = q; } }
        stamp(e, s, p.at[0] + Math.round(p.reach * v), end);
      },
    };
  },

  /** Mist or cloud: the same place painted several times, from clear to thick. A slow field of large lumps drifts over it
   *  and says which painting shows. So the hills themselves come and go; no colour is mixed. */
  veil(p, e) {
    const [x0, y0, x1, y1] = p.box, levels = p.levels.map(n => e.pic[n].d), room = e.pic[p.room].d, bw = x1 - x0, top = levels.length - 1;
    // two layers of lumps that repeat after p.repeat dots, so that a whole number of repeats passes in one loop
    const lump = (cellW, cellH, wide, seed) => { const g = (a, b) => roll((a % (wide / cellW)) + seed * 57, b + seed * 131), f = new Float32Array(wide * (y1 - y0)); for (let y = 0; y < y1 - y0; y++) for (let x = 0; x < wide; x++) { const i = Math.floor(x / cellW), j = Math.floor(y / cellH), u = smooth(x / cellW - i), v = smooth(y / cellH - j); f[y * wide + x] = (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; } return f; };
    const L = p.layers.map((l, k) => ({ ...l, big: lump(l.cell[0], l.cell[1], l.wide, p.seed * 7 + k), fine: lump(l.cell[0] / 4, l.cell[1] / 2.5, l.wide, p.seed * 7 + k + 31) }));
    let push = 0; const spring = new Spring(1.6, 1);
    return {
      step(ms) { push = spring.follow(Math.max(0, e.wind.at(ms, .4, 0) - .42), TICK); },
      draw(ms) {
        const t = ms / e.loop;
        for (const l of L) l.off = ((Math.round(t * l.turns * l.wide + push * p.push) % l.wide) + l.wide) % l.wide;
        for (let y = y0; y < y1; y++) {
          const breath = p.breath * Math.sin(t * TAU + y * .03);
          for (let x = x0, i = y * e.W + x0; x < x1; x++, i++) {
            const m = room[i] & 255; if (!m) continue;
            let v = breath; for (const l of L) { const j = (y - y0) * l.wide + (x - l.off % l.wide + l.wide * 8) % l.wide; v += l.part * (l.big[j] * .74 + l.fine[j] * .26); }
            // room 255 = mist may be thick here, less = it stays thinner
            const k = clamp(Math.floor((v - p.from) / (p.to - p.from) * (top + 1) - (255 - m) / 255 * p.hold), 0, top);
            if (!k) continue; const c = levels[k][i]; if (c >>> 24) e.out[i] = c;
          }
        }
      },
    };
  },

  /** Falling water: the painted fall slides down its own bed in threads. `bed` holds the painted fall, twice as light at most. */
  fall(p, e) {
    const [x0, y0, x1, y1] = p.box, bed = e.pic[p.bed].d, tones = p.tones.map(h => (0xff000000 | parseInt(h.slice(4, 6), 16) << 16 | parseInt(h.slice(2, 4), 16) << 8 | parseInt(h.slice(0, 2), 16)) >>> 0), list = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * e.W + x, v = bed[i]; if (v >>> 24) list.push({ i, x, y, own: (v & 255) * tones.length >> 8 }); }
    return { draw(ms) {
      for (const q of list) {
        const thread = Math.floor(q.x / 2), long = p.long[0] + Math.floor(roll(thread, 9 + p.seed) * p.long[1]), turns = Math.round(e.loop / 1000 * p.speed * (.8 + .5 * roll(thread, 5)) / (long * 6)) * long * 6; // whole number of strands per loop
        const s = q.y - Math.round(ms / e.loop * turns) + Math.floor(roll(thread, 2) * 90) + 1e5 * long * 6, k = Math.floor(s / long) % 6, part = s / long - Math.floor(s / long), dice = roll(k, thread + 40);
        const up = dice > .5 ? part > .66 ? 2 : part > .25 ? 1 : 0 : dice < .3 ? part > .5 ? -2 : -1 : 0;
        e.out[q.i] = tones[clamp(q.own + up, 0, tones.length - 1)];
      }
    } };
  },

  /** A bough, a bush, a cloth: a cut-out that bends from its root. The picture `bend` says how far each dot goes with the wind
   *  (red 0 to 255) and how late it follows (green, in ticks); blue is the number of its leaf cluster, which trembles by itself. */
  bough(p, e) {
    const s = e.pic[p.picture], b = e.pic[p.bend], [ox, oy] = p.at, spring = new Spring(p.tight, p.damp), past = new Past(), far = Math.ceil(p.reach[0] + p.shiver + 2), fay = Math.ceil(Math.abs(p.reach[1]) + p.shiver + 2);
    const px = p.root[0] / e.W;
    return {
      step(ms) {
        const a = ms / e.loop * TAU, w = e.wind.at(ms, px, p.near);
        past.add(Math.max(p.least ?? -9, spring.follow(w + p.idle * (Math.sin(a * p.beat[0] + p.seed) + .5 * Math.sin(a * p.beat[1] + p.seed * 2.3)), TICK))); // least: it leans on a wall and cannot go behind it
      },
      draw(ms) {
        const a = ms / e.loop * TAU, w = e.wind.at(ms, px, p.near), shiver = p.shiver * clamp(.25 + w * 1.2, 0, 1.2);
        for (let y = -fay; y < s.h + fay; y++) { const Y = y + oy; if (Y < 0 || Y >= e.H) continue; for (let x = -far; x < s.w + far; x++) {
          const X = x + ox; if (X < 0 || X >= e.W) continue;
          // which dot lies here now? The bend changes slowly, so the bend of this place is close enough
          const j = clamp(y, 0, s.h - 1) * s.w + clamp(x, 0, s.w - 1), q = b.d[j], far_ = (q & 255) / 255; if (!far_) { const c = x >= 0 && y >= 0 && x < s.w && y < s.h ? s.d[y * s.w + x] : 0; if (opaque(c)) e.out[Y * e.W + X] = c; continue; }
          const v = past.ago(q >> 8 & 255), n = q >> 16 & 255, r = shiver * far_ * Math.sin(a * (17 + n % 5) + n * 1.7), dx = Math.round(far_ * p.reach[0] * v + r), dy = Math.round(far_ * p.reach[1] * v + r * .6);
          const u = x - dx, z = y - dy; if (u < 0 || z < 0 || u >= s.w || z >= s.h) continue;
          const c = s.d[z * s.w + u]; if (opaque(c)) e.out[Y * e.W + X] = c;
        } }
      },
    };
  },

  /** A thing on a string, painted in some positions from left to right (one strip). `flame` holds the strips dim, middle and bright. */
  swing(p, e) {
    const sheets = p.sheets.map(n => e.pic[n]), n = p.poses, w = sheets[0].w / n, h = sheets[0].h, spring = new Spring(p.tight, p.damp), x = p.pin[0] / e.W; let v = 0, shown = 0;
    // A lantern at the edge of the stage has less room to swing.
    // Map the full spring to its painted arc so it never hits a hard stop.
    const [first, last] = p.arc ?? [0, n - 1];
    return {
      now: () => shown,
      step(ms) { const a = ms / e.loop * TAU; v = spring.follow(e.wind.at(ms, x, p.near) * p.lean + p.idle * Math.sin(a * p.beat + p.seed * 1.9), TICK); },
      draw(ms) {
        const k = first + Math.round(clamp(v * .5 + .5, 0, 1) * (last - first)), a = ms / e.loop * TAU, f = Math.sin(a * 4 + p.seed) + .6 * Math.sin(a * 9 + p.seed * 3) + .3 * Math.sin(a * 23), s = sheets[sheets.length < 3 ? 0 : f < -.55 ? 0 : f > .75 ? 2 : 1]; shown = k;
        const X = p.pin[0] - p.hold[0], Y = p.pin[1] - p.hold[1];
        for (let y = 0; y < h; y++) { const V = Y + y; if (V < 0 || V >= e.H) continue; for (let u = 0; u < w; u++) { const U = X + u; if (U < 0 || U >= e.W) continue; const c = s.d[y * s.w + k * w + u]; if (opaque(c)) e.out[V * e.W + U] = c; } }
      },
    };
  },

  /** A rope between two nails with what hangs from it: every row goes aside by its depth, and the parts hang on to it late. */
  rope(p, e) {
    const s = e.pic[p.picture], spring = new Spring(p.tight, p.damp), past = new Past(), x = (p.at[0] + s.w / 2) / e.W;
    return {
      step(ms) { const a = ms / e.loop * TAU; past.add(spring.follow(e.wind.at(ms, x, p.near) * p.lean + p.idle * Math.sin(a * p.beat + p.seed), TICK)); },
      draw() {
        for (let y = 0; y < s.h; y++) {
          const deep = y / s.h, dx = Math.round(p.reach * deep ** p.curve * past.ago(deep * p.late)), up = Math.round(p.lift * deep * Math.max(0, past.ago(deep * p.late))), Y = p.at[1] + y - up;
          for (let u = 0; u < s.w; u++) { const c = s.d[y * s.w + u]; if (opaque(c)) { const X = p.at[0] + u + dx; e.out[Y * e.W + X] = c; } }
        }
      },
    };
  },

  /** A rope that hangs from fixed nails (`nodes`, in pairs: left and right end of each sag). A wave of wind runs along it; what hangs
   *  from it swings by its own weight, and what hangs from a sag goes up and down with it. */
  garland(p, e) {
    const s = e.pic[p.picture], N = p.nodes, sag = [], count = N.length >> 1; for (let k = 0; k < count; k++) sag.push({ a: N[k * 2], b: N[k * 2 + 1], x: (N[k * 2] + N[k * 2 + 1]) / 2 / e.W, spring: new Spring(p.tight, p.damp), v: 0 });
    const hung = p.hang.map((h, k) => ({ ...h, s: e.pic[h.picture], spring: new Spring(p.tight * (1.05 + .16 * roll(k, 3)), p.damp * .8), past: new Past(), k }));
    const want = (ms, x, k) => e.wind.at(ms, x, p.near) * p.lean + p.idle * Math.sin(ms / e.loop * TAU * p.beat - x * 9 + k * .4);
    const lift = X => { for (const g of sag) if (X > g.a && X < g.b) { const u = (X - g.a) / (g.b - g.a); return p.lift * g.v * Math.sin(u * Math.PI) - p.lift * .55 * g.v * Math.sin(u * TAU); } return 0; };
    return {
      now: () => hung.map(h => [Math.round(h.reach * h.past.ago(5)), h.follow ? Math.round(lift(h.pin)) : 0]),
      step(ms) { sag.forEach((g, k) => { g.v = g.spring.follow(want(ms, g.x, k), TICK); }); for (const h of hung) h.past.add(h.spring.follow(want(ms, h.pin / e.W, h.k), TICK)); },
      draw() {
        const [ox, oy] = p.at;
        for (let u = 0; u < s.w; u++) { const up = Math.round(lift(ox + u)); for (let y = 0; y < s.h; y++) { const c = s.d[y * s.w + u]; if (opaque(c)) { const Y = oy + y - up; if (Y >= 0 && Y < e.H) e.out[Y * e.W + ox + u] = c; } } }
        for (const h of hung) { const up = h.follow ? Math.round(lift(h.pin)) : 0; for (let y = 0; y < h.s.h; y++) { const deep = (y + 1) / h.s.h, dx = Math.round(h.reach * deep * h.past.ago(deep * 5)), Y = h.at[1] + y - up; for (let u = 0; u < h.s.w; u++) { const c = h.s.d[y * h.s.w + u], X = h.at[0] + u + dx; if (opaque(c) && X >= 0 && X < e.W && Y < e.H) e.out[Y * e.W + X] = c; } } }
      },
    };
  },

  /** Leaves and blossom that stay in the painting: their dots slip aside inside the painting itself. `map` says how far (red),
   *  how late (green, ticks) and which bunch (blue); it fades to nothing at its edge, so no hole opens. */
  sway(p, e) {
    const [x0, y0, x1, y1] = p.box, m = e.pic[p.map].d, list = [], fields = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * e.W + x, q = m[i]; if (q & 255) list.push(i, x, y, (q & 255) / 255, q >> 8 & 255, q >> 16 & 255); }
    const cells = 6, high = (y1 - y0) / cells; for (let k = 0; k < cells; k++) fields.push({ spring: new Spring(p.tight * (.92 + .16 * roll(k, p.seed)), p.damp), past: new Past(), x: (x0 + x1) / 2 / e.W, near: p.near + (p.deep ?? 0) * k / cells });
    return {
      step(ms) { const a = ms / e.loop * TAU; fields.forEach((f, k) => f.past.add(f.spring.follow(e.wind.at(ms, f.x, f.near) + p.idle * (Math.sin(a * p.beat[0] + k * .5 + p.seed) + .5 * Math.sin(a * p.beat[1] + k + p.seed * 2)), TICK))); },
      draw(ms) {
        const a = ms / e.loop * TAU, src = e.plate, n = list.length;
        for (let t = 0; t < n; t += 6) {
          const x = list[t + 1], y = list[t + 2], far = list[t + 3], late = list[t + 4], c = list[t + 5], pos = clamp((y - y0) / high - .5, 0, cells - 1.001), k = Math.floor(pos), u = pos - k;
          const v = fields[k].past.ago(late) * (1 - u) + fields[k + 1].past.ago(late) * u, r = p.shiver * Math.sin(a * (13 + c % 5) + c * 1.7) * clamp(.3 + v, 0, 1.2);
          const dx = Math.round(far * (p.reach[0] * v + r)), dy = Math.round(far * (p.reach[1] * v + r * .7)); if (!dx && !dy) continue;
          let X = Math.abs(x - dx), Y = Math.abs(y - dy); if (X >= e.W) X = 2 * e.W - 2 - X; if (Y >= e.H) Y = 2 * e.H - 2 - Y; e.out[list[t]] = src[Y * e.W + X];
        }
      },
    };
  },

  /** A wheel or a clock hand, painted in the positions of one turn (or of one spoke). `turns` = how many times the strip passes in
   *  one loop, minus = the other way. `clip` = first row that may show; `ticks` = it moves in beats, as a heavy clock does. */
  wheel(p, e) {
    const s = e.pic[p.sheet], n = p.poses, w = s.w / n, X = p.at[0] - (w >> 1), Y = p.at[1] - (s.h >> 1), clip = p.clip ?? 0; let shown = 0;
    return { now: () => shown, draw(ms) {
      let t = ms / e.loop * p.turns; if (p.ticks) { const q = t * p.ticks, k = Math.floor(q), f = Math.min(1, (q - k) / .34); t = (k + smooth(f)) / p.ticks; }
      const k = shown = ((Math.floor(t * n) % n) + n) % n;
      for (let y = 0; y < s.h; y++) { const V = Y + y; if (V < clip || V < 0 || V >= e.H) continue; for (let u = 0; u < w; u++) { const U = X + u; if (U < 0 || U >= e.W) continue; const c = s.d[y * s.w + k * w + u]; if (opaque(c)) e.out[V * e.W + U] = c; } }
    } };
  },

  /** Drawings in one strip, all of the same size, put in one place; the first is the drawing of the still picture. `drive` says which one shows:
   *  turn = a wheel (turns of the strip in one loop, minus = backwards), sway = a weight that the wind pushes (the middle drawing hangs straight),
   *  flame = a flame behind paper that flickers, leans with the wind and nearly dies in a gust, look = one short story (`story`: drawing, ms) when a gust arrives. */
  strip(p, e) {
    const s = e.pic[p.picture], n = p.poses, w = s.w / n, x = (p.at[0] + w / 2) / e.W, spring = p.tight && new Spring(p.tight, p.damp), past = new Past(); let k = 0, since = 1e9, calm = true;
    return {
      now: () => k,
      step(ms) {
        const a = ms / e.loop * TAU, wind = e.wind.at(ms, x, p.near ?? .9);
        if (p.drive === 'sway') past.add(spring.follow(wind * p.lean + p.idle * Math.sin(a * p.beat + p.seed) - p.rest, TICK));
        if (p.drive === 'flame') { const v = spring.follow(wind, TICK), f = Math.sin(a * 4 + p.seed) + .6 * Math.sin(a * 9 + p.seed * 3) + .3 * Math.sin(a * 23), beat = Math.sin(a * 31) + .7 * Math.sin(a * 47 + 1); k = v > .95 ? beat > .2 ? 5 : 4 : v > .62 ? beat > .5 ? 1 : beat < -.6 ? 4 : 3 : f < -.75 ? 1 : f > .8 ? 2 : 0; }
        if (p.drive === 'look') { since += TICK; if (wind > p.over && calm) { since = 0; calm = false; } if (wind < p.over - .15) calm = true; k = 0; let t = since - TICK; for (const [d, long] of p.story) { if (t < long) { k = d; break; } t -= long; } }
      },
      draw(ms) {
        if (p.drive === 'turn') k = ((Math.floor(ms / e.loop * p.turns * n + 1e-6) % n) + n) % n;
        if (p.drive === 'rock') k = Math.round((.5 - .5 * Math.sin(ms / e.loop * TAU * p.beat)) * (n - 1));
        if (p.drive === 'sway') k = clamp(Math.round((past.ago(p.late ?? 0) * .5 + .5) * (n - 1)), 0, n - 1);
        for (let y = 0; y < s.h; y++) for (let u = 0; u < w; u++) { const c = s.d[y * s.w + k * w + u]; if (opaque(c)) e.out[(p.at[1] + y) * e.W + p.at[0] + u] = c; }
      },
    };
  },

  /** Clouds: one long painted strip that closes on itself passes behind everything that is not sky. */
  clouds(p, e) {
    const s = e.pic[p.picture], room = e.pic[p.room].d, y0 = p.y;
    return { draw(ms) {
      const off = Math.round(ms / e.loop * p.turns * s.w);
      for (let y = 0; y < s.h; y++) { const Y = y0 + y; if (Y < 0 || Y >= e.H) continue; for (let x = 0, i = Y * e.W; x < e.W; x++, i++) if (room[i] & 255) { const c = s.d[y * s.w + (((x - off) % s.w) + s.w) % s.w]; if (opaque(c)) e.out[i] = c; } }
    } };
  },

  /** Windows of a town at night: somebody lights a lamp, somebody goes to bed. Each window changes in two steps, once or twice in a loop. */
  lamps(p, e) {
    const dim = e.pic[p.dim].d, dark = e.pic[p.dark].d, room = e.pic[p.room].d, list = []; for (let i = 0; i < room.length; i++) if (room[i] & 255) list.push([i, room[i] >> 8 & 255]);
    return { draw(ms) { const a = ms / e.loop * TAU, now = new Int8Array(256); for (let n = 0; n < 256; n++) { const f = Math.sin(a * (1 + n % 2) + roll(n, 77) * TAU); now[n] = f < p.out - .14 ? 2 : f < p.out ? 1 : 0; } for (const [i, n] of list) if (now[n]) e.out[i] = now[n] > 1 ? dark[i] : dim[i]; } };
  },

  /** Light that breathes: the same place painted dim, as it is, and bright. Each window has its own time (green of `room`). */
  glow(p, e) {
    const dim = e.pic[p.dim].d, lit = e.pic[p.lit].d, room = e.pic[p.room].d, list = []; for (let i = 0; i < room.length; i++) if (room[i] & 255) list.push([i, room[i] >> 8 & 255]);
    return { draw(ms) { const a = ms / e.loop * TAU, now = new Int8Array(256).fill(9); for (const [i, n] of list) { let k = now[n]; if (k === 9) { const f = Math.sin(a * (3 + n % 3) + n * 2.1) + .5 * Math.sin(a * (8 + n % 5) + n); k = now[n] = f > p.up ? 1 : f < p.down ? -1 : 0; } if (k) e.out[i] = k > 0 ? lit[i] : dim[i]; } } };
  },

  /** Still water: rows of the painted reflection slip aside by a dot or two in a slow wave. */
  ripple(p, e) {
    const [x0, y0, x1, y1] = p.box, room = e.pic[p.room].d;
    return { draw(ms) { const a = ms / e.loop * TAU; for (let y = y0; y < y1; y++) for (let x = x0, i = y * e.W + x0; x < x1; x++, i++) { if (!(room[i] & 255)) continue; const dx = Math.round(p.reach * (.35 + .65 * (y - y0) / (y1 - y0)) * Math.sin(y * p.wave - a * p.beat + x * .012)); const j = i + dx; if (x + dx >= x0 && x + dx < x1 && room[j] & 255) e.out[i] = e.plate[j]; } } };
  },

  /** Petals or leaves that the wind carries. Each has its own birth in the loop. `room` says where one may be seen. */
  drift(p, e) {
    const s = e.pic[p.sheet], n = p.poses, w = s.w / n, h = s.h / p.sizes, room = p.room ? e.pic[p.room].d : null, all = [];
    const born = Array.from({ length: p.count }, (_, k) => ({ k, when: Math.floor(roll(k, 3 + p.seed) * e.loop / TICK) * TICK }));
    return {
      step(ms) {
        const now = ((ms % e.loop) + e.loop) % e.loop;
        for (const b of born) if (b.when === Math.round(now) && (b.k % 2 === 0 || e.wind.at(ms, .1, p.near) > .5)) { // every second one waits for a gust
          const at = p.from[Math.floor(roll(b.k, 11 + p.seed) * p.from.length)]; all.push({ k: b.k, x: at[0] + roll(b.k, 5) * at[2], y: at[1] + roll(b.k, 7) * at[3], vx: 0, age: 0, size: (p.least ?? 0) + Math.floor(roll(b.k, 13) * (p.sizes - (p.least ?? 0))) }); }
        for (const q of all) {
          const near = p.near + .12 * q.size, wnd = e.wind.at(ms, q.x / e.W, near), dt = TICK / 1000; q.age += dt;
          q.vx += (wnd * p.carry * (1 + .25 * q.size) - q.vx) * .09; q.x += q.vx * dt + Math.sin(q.age * 2.1 + q.k) * .35; q.y += (p.sink * (1 + .3 * q.size) * (1 - .55 * Math.min(1, wnd)) + Math.sin(q.age * 2.9 + q.k * 2) * 9) * dt;
        }
        for (let i = all.length; i--;) if (all[i].x > e.W + 9 || all[i].y > p.end || all[i].age > p.life) all.splice(i, 1);
      },
      draw() {
        for (const q of all) {
          const pose = Math.floor(q.age * p.turn * (1 + .2 * (q.k % 4)) + q.k) % n, X = Math.round(q.x), Y = Math.round(q.y);
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = s.d[(q.size * h + y) * s.w + pose * w + x], u = X + x, v = Y + y; if (opaque(c) && u >= 0 && v >= 0 && u < e.W && v < e.H && (!room || room[v * e.W + u] & 255)) e.out[v * e.W + u] = c; }
        }
      },
    };
  },
};

/** spec = spirit.json or shadow.json; read = a picture as ImageData. gust(ms, power) when a turn begins; draw(ms) shows the place at that moment. */
export async function nightPlace(pen, spec, read) {
  const pic = {};
  await Promise.all([...Object.entries(spec.pictures), [spec.rim, {}]].map(async ([name, { of, at }]) => {
    const { width: w, height: h, data } = await read(name + '.webp'), d = new Uint32Array(data.buffer); if (!of) { pic[name] = { w, h, d }; return; }
    const whole = new Uint32Array(of[0] * of[1]); for (let y = 0; y < h; y++) whole.set(d.subarray(y * w, y * w + w), (y + at[1]) * of[0] + at[0]); // a small piece at its place on the whole land
    pic[name] = { w: of[0], h: of[1], d: whole };
  }));
  const land = makeLand(spec, pic);
  return { draw: ms => pen.putImageData(land.draw(ms), 0, 0), gust: land.gust };
}
