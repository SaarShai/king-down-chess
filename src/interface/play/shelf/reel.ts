import { mp4, type Sample } from '../../clip/mp4';
import { Gif, paletteOf } from '../../clip/gif';

/** THE FILM OF A CLIP: a square cut out of the running match, in whole dots, and the file that the player's own device makes of it. Nothing leaves the device before the player sends it. */
export const FPS = 25, WIDE = 1080;
export interface Box { left: number; top: number; right: number; bottom: number }
export interface Cut { x: number; y: number; side: number }
/** The sides of the square, in dots. One dot becomes 4, 3 or 2 pixels of the clip, so every dot stays a square. */
const SIDES = [270, 360, 540] as const, HEAD = 46, ROOM = 10;
/** The smallest square that holds these squares of the board, with the heads of the figures. When the whole board is not enough, it holds the last turn. `floor`: the lower edge of the board; below it stand the letters of the files, and half a letter looks broken. `wide`: the dots from side to side of the screen. */
export function cutOf(squares: readonly Box[], last: readonly Box[], floor: number, wide = 718): Cut {
  const left = Math.min(...squares.map(box => box.left)) - ROOM, right = Math.max(...squares.map(box => box.right)) + ROOM, top = Math.min(...squares.map(box => box.top)) - HEAD, bottom = Math.max(...squares.map(box => box.bottom)) + ROOM;
  const need = Math.max(right - left, bottom - top), side = SIDES.find(side => side >= need) ?? SIDES[2]; if (need > side && last !== squares) return { side, ...corner(last, side, floor, wide) };
  return { side, ...corner(squares, side, floor, wide) };
}
/** A Daily needs all eight ranks, even when the board is larger than a match highlight. */
export function dailyCut(squares: readonly Box[], floor: number, wide: number): Cut {
  const span = Math.max(...squares.map(box => box.right)) - Math.min(...squares.map(box => box.left));
  const height = floor - Math.min(...squares.map(box => box.top));
  const side = Math.min(wide, Math.floor(floor), Math.ceil(Math.max(span + 2 * ROOM, height + HEAD)));
  return { side, x: corner(squares, side, floor, wide).x, y: Math.round(floor) - side };
}
function corner(squares: readonly Box[], side: number, floor: number, wide: number): { x: number; y: number } {
  const middle = (a: number, b: number, most: number) => Math.max(0, Math.min(most - side, Math.round((a + b - side) / 2)));
  return { x: middle(Math.min(...squares.map(box => box.left)), Math.max(...squares.map(box => box.right)), wide), y: middle(Math.min(...squares.map(box => box.top)) - HEAD + ROOM, Math.max(...squares.map(box => box.bottom)) + ROOM, Math.round(floor)) };
}

/** The pictures of the film, one for each 1/25 second. A colour is a number in `inks`, so a picture that changes little costs little. */
export class Reel {
  readonly pictures: Uint16Array[] = []; readonly inks: number[] = [];
  private readonly places = new Map<number, number>(); private before?: Uint32Array;
  constructor(readonly side: number) {}
  add(dots: Uint32Array): void {
    const last = this.pictures.at(-1), { before } = this; let now: Uint16Array | undefined;
    for (let i = 0; i < dots.length; i++) if (!before || dots[i] !== before[i]) (now ??= last ? last.slice() : new Uint16Array(dots.length))[i] = this.place(dots[i]);
    this.pictures.push(now ?? last ?? new Uint16Array(dots.length)); this.before = dots.slice();
  }
  /** A film has far fewer colours than this. A later one takes the last place. */
  private place(ink: number): number { let at = this.places.get(ink); if (at === undefined) { at = Math.min(65535, this.inks.length); if (at === this.inks.length) this.inks.push(ink); this.places.set(ink, at); } return at; }
  lay(picture: number, dots: Uint32Array): void { const from = this.pictures[picture], { inks } = this; for (let i = 0; i < from.length; i++) dots[i] = inks[from[i]]; }
}

export interface Clip { file: Blob; kind: 'mp4' | 'gif' }
/** Chats on Android take the Main profile and the baseline one. */
const CODECS = ['avc1.4d0028', 'avc1.42e028', 'avc1.640028'], RATE = 2.2e6, KEY = 50;
async function config(): Promise<VideoEncoderConfig | undefined> {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return;
  for (const codec of CODECS) { const asked: VideoEncoderConfig = { codec, width: WIDE, height: WIDE, bitrate: RATE, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } }; try { if ((await VideoEncoder.isConfigSupported(asked)).supported) return asked; } catch { /* the next one */ } }
}
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
/** One picture of the reel on a small canvas, and the pen that enlarges it. */
function enlarger(reel: Reel, wide: number): (picture: number) => CanvasRenderingContext2D {
  const small = document.createElement('canvas'), big = document.createElement('canvas'); small.width = small.height = reel.side; big.width = big.height = wide;
  const from = small.getContext('2d')!, to = big.getContext('2d', { alpha: false, willReadFrequently: wide !== WIDE })!, image = from.createImageData(reel.side, reel.side), dots = new Uint32Array(image.data.buffer); to.imageSmoothingEnabled = false;
  return picture => { reel.lay(picture, dots); from.putImageData(image, 0, 0); to.drawImage(small, 0, 0, wide, wide); return to; };
}
/** Makes the file while the film still runs: `ended` says when the last picture is in. An MP4 where the browser can write one, otherwise a GIF; undefined when the player left. */
export async function develop(reel: Reel, ended: () => boolean, signal: AbortSignal): Promise<Clip | undefined> {
  const asked = await config(), video = asked && await film(reel, asked, ended, signal).catch(() => undefined); if (video || signal.aborted) return video;
  while (!ended()) { if (signal.aborted) return; await pause(40); }
  return gif(reel, signal);
}
async function film(reel: Reel, asked: VideoEncoderConfig, ended: () => boolean, signal: AbortSignal): Promise<Clip | undefined> {
  const samples: Sample[] = [], draw = enlarger(reel, WIDE); let setup: Uint8Array | undefined, fault: unknown;
  const encoder = new VideoEncoder({
    output(chunk, about) {
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); samples.push({ data, key: chunk.type === 'key', at: Math.round(chunk.timestamp * FPS / 1e6) });
      const own = about?.decoderConfig?.description; if (own) setup = ArrayBuffer.isView(own) ? new Uint8Array(own.buffer, own.byteOffset, own.byteLength).slice() : new Uint8Array(own).slice();
    },
    error(error) { fault = error; },
  });
  try {
    encoder.configure(asked);
    for (let i = 0; ; i++) {
      while (i >= reel.pictures.length && !ended() || encoder.encodeQueueSize > 6) { if (signal.aborted || fault) return; await pause(8); }
      if (signal.aborted || fault) return; if (i >= reel.pictures.length) break;
      const frame = new VideoFrame(draw(i).canvas as HTMLCanvasElement, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); encoder.encode(frame, { keyFrame: i % KEY === 0 }); frame.close();
    }
    await encoder.flush(); if (fault || !setup || !samples.length || samples.length !== reel.pictures.length) return;
    return { kind: 'mp4', file: new Blob([mp4({ width: WIDE, height: WIDE, fps: FPS, setup, samples })], { type: 'video/mp4' }) };
  } finally { if (encoder.state !== 'closed') encoder.close(); }
}
async function gif(reel: Reel, signal: AbortSignal): Promise<Clip | undefined> {
  const wide = reel.side < 540 ? reel.side * 2 : reel.side, draw = enlarger(reel, wide), all = reel.pictures.length, dots = (i: number) => draw(i).getImageData(0, 0, wide, wide).data; if (!all) return;
  const made = new Gif(wide, wide, paletteOf(Array.from({ length: 7 }, (_, k) => dots(Math.floor(k * (all - 1) / 6)))));
  for (let i = 0; i < all; i += 2) { if (signal.aborted) return; made.add(dots(i), 200 / FPS); if (i % 8 === 0) await pause(0); }
  return { kind: 'gif', file: made.finish() };
}

/** The share sheet with the clip alone: no words and no link go with it. Without such a sheet the file is saved. */
const fileOf = ({ file, kind }: Clip, name: string) => new File([file], `${name}.${kind}`, { type: file.type });
export const canSend = (clip: Clip, name: string): boolean => { try { return !!navigator.share && !!navigator.canShare?.({ files: [fileOf(clip, name)] }); } catch { return false; } };
export async function send(clip: Clip, name: string): Promise<'sent' | 'saved' | 'kept'> {
  if (canSend(clip, name)) try { await navigator.share({ files: [fileOf(clip, name)] }); return 'sent'; } catch (fault) { if ((fault as Error)?.name === 'AbortError') return 'kept'; }
  const link = document.createElement('a'), url = URL.createObjectURL(clip.file); link.href = url; link.download = `${name}.${clip.kind}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); return 'saved';
}
