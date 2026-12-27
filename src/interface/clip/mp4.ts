/** An MP4 file round finished H.264 frames: one silent video track, with the index before the pictures so that it starts at once. */
export interface Sample { data: Uint8Array; key: boolean; /** when the frame shows, in frames */ at: number }
export interface Track { width: number; height: number; fps: number; /** the decoder's setup from the encoder (avcC) */ setup: Uint8Array; samples: Sample[] }

const SCALE = 600;
const text = (s: string) => [...s].map(c => c.charCodeAt(0));
const u16 = (n: number) => [n >> 8 & 255, n & 255], u32 = (n: number) => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
const zero = (n: number) => new Array<number>(n).fill(0);
type Part = number[] | Uint8Array;

function join(parts: readonly Part[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
const box = (type: string, ...parts: Part[]) => { const body = join(parts); return join([u32(body.length + 8), text(type), body]); };
const full = (type: string, flags: number, ...parts: Part[]) => box(type, u32(flags), ...parts);
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

export function mp4({ width, height, fps, setup, samples }: Track): Uint8Array<ArrayBuffer> {
  const n = samples.length, tick = SCALE / fps, length = n * tick;
  // An encoder may send frames in another order than they show (B-frames). Each frame then says how late it shows.
  const late = samples.map(({ at }, i) => (at - i) * tick), lag = -Math.min(0, ...late), mixed = late.some(Boolean);
  const keys = samples.flatMap(({ key }, i) => key ? [i + 1] : []);
  const avc1 = box('avc1', zero(6), u16(1), zero(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zero(4), u16(1), zero(32), u16(24), [255, 255],
    box('avcC', setup), box('colr', text('nclx'), u16(1), u16(1), u16(1), [0]), box('pasp', u32(1), u32(1)));
  const build = (offset: number) => box('moov',
    full('mvhd', 0, zero(8), u32(SCALE), u32(length), u32(0x10000), u16(0x100), zero(10), MATRIX, zero(24), u32(2)),
    box('trak',
      full('tkhd', 3, zero(8), u32(1), zero(4), u32(length), zero(8), zero(8), MATRIX, u32(width * 65536), u32(height * 65536)),
      ...lag ? [box('edts', full('elst', 0, u32(1), u32(length), u32(lag), u32(0x10000)))] : [],
      box('mdia',
        full('mdhd', 0, zero(8), u32(SCALE), u32(length), u16(0x55c4), zero(2)),
        full('hdlr', 0, zero(4), text('vide'), zero(12), text('King Down'), [0]),
        box('minf',
          full('vmhd', 1, zero(8)),
          box('dinf', full('dref', 0, u32(1), full('url ', 1))),
          box('stbl',
            full('stsd', 0, u32(1), avc1),
            full('stts', 0, u32(1), u32(n), u32(tick)),
            ...mixed ? [full('ctts', 0, u32(n), late.flatMap(ms => [...u32(1), ...u32(ms + lag)]))] : [],
            full('stss', 0, u32(keys.length), keys.flatMap(u32)),
            full('stsc', 0, u32(1), u32(1), u32(n), u32(1)),
            full('stsz', 0, u32(0), u32(n), samples.flatMap(({ data }) => u32(data.length))),
            full('stco', 0, u32(1), u32(offset)))))));
  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41')), size = head.length + build(0).length + 8;
  return join([head, build(size), u32(8 + samples.reduce((sum, { data }) => sum + data.length, 0)), text('mdat'), ...samples.map(({ data }) => data)]);
}
