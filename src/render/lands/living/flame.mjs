/* The living Flame place. One canvas of 718 x 937 dots under squares, letters, king, pieces and controls. draw(ms) shows a moment, draw(0) is the still picture.
   The fire, its smoke and the sky are drawn by volcano.mjs once for each step of the loop and then kept, so that only the first 12 seconds cost work.
   Each strip is kept as a list of its dots and one byte of colour for each drawing: with the kept volcano about 12 MB for the whole place, not 100 MB of pictures. */
import { volcano } from './volcano.mjs';
export async function livingPlace(pen, doc, read) {
  const [W, H] = doc.size;
  const dots = async (file) => new Uint32Array((await read(file)).data.buffer);
  // `whole`: the piece has the same dots in every drawing. A chain has not: its empty dots get colour 0 and are skipped.
  const strip = async (p) => {
    const from = await dots(p.sheet), [w, h] = p.size, n = p.drawings, at = [], cells = [], names = new Map([[0, 0]]), colours = [0];
    for (let r = 0; r < h; r++) for (let x = 0; x < w; x++) for (let i = 0; i < n; i++) if (from[(r * n + i) * w + x] >>> 24) { at.push((p.at[1] + r) * W + p.at[0] + x); cells.push(r * n * w + x); break; }
    const ink = new Uint8Array(at.length * n);
    for (let i = 0, o = 0; i < n; i++) for (const c of cells) { const v = from[c + i * w]; let k = v >>> 24 ? names.get(v) : 0; if (k === undefined) { k = colours.length; names.set(v, k); colours.push(v); } ink[o++] = k; }
    return { ...p, places: Int32Array.from(at), ink, colours: Uint32Array.from(colours), was: -1 };
  };
  const out = await dots(doc.ground), strips = [], chains = [];                          // one after the other: little memory while loading
  for (const p of doc.strips) strips.push(await strip(p)); for (const p of doc.chains) chains.push(await strip(p));
  const v = doc.volcano, sky = await dots(v.sky), grey = await dots(v.shape), fire = volcano(v, sky, Uint8Array.from(grey, (c) => c & 255)), kept = [], places = [], names = new Map(), inks = [];
  for (let i = 0; i < W * v.rows; i++) if (sky[i] >>> 24) places.push(i);
  const burn = (clock) => {
    const k = Math.floor(clock / v.ms); if (k === burn.was) return; burn.was = k;
    if (kept[k]) { const a = kept[k]; for (let i = 0; i < a.length; i++) out[places[i]] = inks[a[i]]; return; }
    fire(k * v.ms, out); const a = new Uint16Array(places.length);
    for (let i = 0; i < a.length; i++) { const c = out[places[i]]; let n = names.get(c); if (n === undefined) { n = inks.length; if (n > 65535) return; names.set(c, n); inks.push(c); } a[i] = n; }
    kept[k] = a;
  };
  const { ms: beat, ticks, colours, far, near } = doc.sparks, tint = colours.map((c) => (0xff000000 | parseInt(c.slice(5, 7), 16) << 16 | parseInt(c.slice(3, 5), 16) << 8 | parseInt(c.slice(1, 3), 16)) >>> 0);
  const open = (list) => list.map(([first, places, looks]) => { const at = [[places[0], places[1]]]; for (let i = 2; i < places.length; i += 2) at.push([at[at.length - 1][0] + places[i], at[at.length - 1][1] + places[i + 1]]); return { first, at, looks }; });
  const flying = [open(far), open(near)], picture = new ImageData(W, H), view = new Uint32Array(picture.data.buffer);
  const show = (p, clock, to) => { const k = Math.floor(clock / p.ms), i = p.order ? p.order[k % p.order.length] : k % p.drawings, n = p.places.length; if (to === out && i === p.was) return; p.was = i; for (let j = 0, o = i * n; j < n; j++, o++) if (p.ink[o]) to[p.places[j]] = p.colours[p.ink[o]]; };
  const spark = (list, clock) => { const now = Math.floor(clock / beat) % ticks; for (const s of list) { const i = (now - s.first + ticks) % ticks; if (i >= s.at.length) continue; let look = s.looks[0]; for (const l of s.looks) if (l[0] <= i) look = l; const [x, y] = s.at[i]; for (let v = y; v < y + look[3]; v++) for (let u = x; u < x + look[2]; u++) view[v * W + u] = tint[look[1]]; } };
  let last = -1;
  return { draw(ms) {
    const clock = ((ms % doc.loop) + doc.loop) % doc.loop, step = Math.floor(clock / 40); if (step === last) return false; last = step;
    burn(clock); for (const p of strips) show(p, clock, out); view.set(out); spark(flying[0], clock); for (const p of chains) show(p, clock, view); spark(flying[1], clock); pen.putImageData(picture, 0, 0); return true;
  } };
}
