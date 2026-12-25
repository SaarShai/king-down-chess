// The few canvas calls of src/interface/clips/draw.ts in plain JavaScript, so that a clip can be drawn and measured without a browser.
// Whole pixels only: solid or see-through rectangles, pictures at a whole zoom, a mirrored picture and a rectangle to clip to.
const colours = new Map();
const parse = c => { let v = colours.get(c); if (v) return v; if (c[0] === '#') { const n = parseInt(c.slice(1), 16); v = [n >> 16, n >> 8 & 255, n & 255, 1]; } else { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); v = [r, g, b, a]; } colours.set(c, v); return v; };
class Pen2D {
  constructor(canvas) { this.canvas = canvas; this.fillStyle = '#000000'; this.flip = 0; this.box = null; this.saved = []; }
  save() { this.saved.push(this.box); } restore() { this.box = this.saved.pop() ?? null; }
  beginPath() {} rect(x, y, w, h) { this.path = [x, y, x + w, y + h]; } clip() { this.box = this.path; }
  setTransform() { this.flip = 0; } translate(x) { this.flip = x; } scale() {}
  #bounds(x, y, w, h) { const { width, height } = this.canvas, [l, t, r, b] = this.box ?? [0, 0, width, height]; return [Math.max(0, l, x), Math.max(0, t, y), Math.min(width, r, x + w), Math.min(height, b, y + h)]; }
  fillRect(x, y, w, h) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(w) || !Number.isInteger(h)) throw new Error(`a rectangle off the pixel grid: ${x} ${y} ${w} ${h}`);
    const { data, width } = this.canvas, [r, g, b, a] = parse(this.fillStyle), [x0, y0, x1, y1] = this.#bounds(x, y, w, h);
    for (let j = y0; j < y1; j++) for (let i = (j * width + x0) * 4, e = (j * width + x1) * 4; i < e; i += 4) { data[i] += (r - data[i]) * a; data[i + 1] += (g - data[i + 1]) * a; data[i + 2] += (b - data[i + 2]) * a; data[i + 3] = 255; }
  }
  drawImage(image, ...n) {
    const [sx, sy, sw, sh, dx, dy, dw, dh] = n.length === 2 ? [0, 0, image.width, image.height, ...n, image.width, image.height] : n.length === 4 ? [0, 0, image.width, image.height, ...n] : n;
    if (!dw || !dh) return;
    if (!Number.isInteger(dx) || !Number.isInteger(dy) || !Number.isInteger(dw / sw) || !Number.isInteger(dh / sh)) throw new Error(`a picture off the pixel grid: ${n}`);
    const { data, width } = this.canvas, from = image.data, zoom = dw / sw, [x0, y0, x1, y1] = this.#bounds(dx, dy, dw, dh);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const across = this.flip ? dw - 1 - (x - dx) : x - dx, i = ((Math.floor((y - dy) / zoom) + sy) * image.width + Math.floor(across / zoom) + sx) * 4, o = (y * width + x) * 4;
      if (from[i + 3] < 128) continue;
      data[o] = from[i]; data[o + 1] = from[i + 1]; data[o + 2] = from[i + 2]; data[o + 3] = 255;
    }
  }
  /** The live pixels: a change needs no put back. */
  getImageData(_x, _y, w, h) { return { data: this.canvas.data, width: w, height: h }; }
  putImageData() {}
}
export class SoftCanvas {
  #w = 1; #h = 1; #pen;
  constructor() { this.data = new Uint8ClampedArray(4); }
  get width() { return this.#w; } set width(v) { this.#w = v; this.data = new Uint8ClampedArray(v * this.#h * 4); }
  get height() { return this.#h; } set height(v) { this.#h = v; this.data = new Uint8ClampedArray(this.#w * v * 4); }
  getContext() { return this.#pen ??= new Pen2D(this); }
}
export const softDocument = { createElement: () => new SoftCanvas() };
