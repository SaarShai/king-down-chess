/* The living Sky place: 120 pictures of 100 ms, made from small pieces that the painter cut. A cloud that rises or sinks stays behind its own wavy foot line.
   The marble edge and the ground are whole pictures, so they are kept as they are; only the dots of clouds, falls, birds, banners and vines are set again for each picture. */
const long = (v, n) => {                                    // places of a cloud: one number, or runs [first picture, place, one figure for each step (step + 4)]
  const o = new Int16Array(n).fill(typeof v === 'number' ? v : 32767); if (typeof v === 'number') return o;
  for (let [f, q, steps] of v) { o[f] = q; for (const c of steps) o[++f] = q += c - 4; }
  return o;
};
/** j = sky.json; read = a picture as ImageData. draw(ms) shows the place at that moment. */
export async function skyPlace(pen, j, read) {
  const [W, H] = j.size, picture = new ImageData(W, H), out = new Uint32Array(picture.data.buffer), img = {}, { rects, wave } = j.clouds;
  const words = async file => { const { width, data } = await read(file); return { width, d: new Uint32Array(data.buffer) }; };
  await Promise.all([...new Set([j.base, j.clouds.file, ...j.parts.filter(p => p.file).map(p => p.file)])].map(async file => { img[file] = await words(file); }));
  const base = img[j.base].d, mask = Uint8Array.from((await words(j.masks.file)).d, c => c & 255), sheet = img[j.clouds.file], tone = j.clouds.tone.map(t => Int32Array.from(t));
  const parts = j.parts.map(p => {
    if (p.kind === 'still') {
      const { d, width } = img[p.file], at = [], ink = [];
      for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
        const c = d[y * width + x]; if (!(c >>> 24)) continue;
        const i = (p.y + y) * W + p.x + x;
        // Outside the frame, let the still view show through the black backing of the marble.
        base[i] = 0;
        at.push(i); ink.push(c);
      }
      return { at: Int32Array.from(at), ink: Uint32Array.from(ink) };
    }
    if (p.kind === 'strip') return { ...p, from: img[p.file] };
    const [sx, sy, w, h] = rects[p.cloud], foot = Int16Array.from({ length: W }, (_, c) => p.foot - 2 - wave[(c + p.shift) % W]);
    return { ...p, sx, sy, w, h, foot, x: long(p.x, j.pictures), y: long(p.y, j.pictures) };
  });
  const strip = (p, f) => {
    const { d, width } = p.from, sy = p.show[f % p.show.length] * p.h, x = p.x + (p.dx ? p.dx[f] : 0), y = p.y + (p.dy ? p.dy[f] : 0), clip = p.clip || 0, x0 = Math.max(0, x), x1 = Math.min(W, x + p.w), y0 = Math.max(0, y), y1 = Math.min(H, y + p.h);
    for (let r = y0; r < y1; r++) for (let c = x0, i = r * W + x0, a = (r - y + sy) * width + x0 - x; c < x1; c++, i++, a++) if (d[a] >>> 24 && (!clip || mask[i] & clip)) out[i] = d[a];
  };
  const cloud = (p, f) => {
    const x = p.x[f], y = p.y[f]; if (x === 32767) return;
    const { d, width } = sheet, { clip, foot } = p, low = y !== p.rest, x0 = Math.max(0, x), x1 = Math.min(W, x + p.w), y0 = Math.max(0, y), y1 = Math.min(H, y + p.h), [red, green, blue] = tone;
    for (let r = y0; r < y1; r++) for (let c = x0, i = r * W + x0, a = (r - y + p.sy) * width + x0 - x + p.sx; c < x1; c++, i++, a++) {
      const v = d[a]; if (!(v >>> 24) || !(mask[i] & clip) || low && r >= foot[c]) continue;
      out[i] = p.tone ? (0xff000000 | (v >>> 16 & 255) * blue[c] >> 6 << 16 | (v >>> 8 & 255) * green[c] >> 6 << 8 | (v & 255) * red[c] >> 6) >>> 0 : v;
    }
  };
  return { draw(ms) {
    const f = Math.floor(ms / j.ms) % j.pictures; out.set(base);
    for (const p of parts) if (p.at) { pen.extend?.(picture); const { at, ink } = p; for (let k = 0; k < at.length; k++) out[at[k]] = ink[k]; } else if (p.from) strip(p, f); else cloud(p, f);
    pen.putImageData(picture, 0, 0);
  } };
}
