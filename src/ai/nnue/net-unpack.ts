/**
 * Undo the packing of a net blob in the web build (tools/lib/net-pack.ts). The source files and every Node tool keep the
 * plain blob; the web build stores each one smaller, and this gives the same base64 text back, letter for letter.
 *
 * Each integer is the difference from the same integer of `base`, which starts at integer `at` (0 where there is none),
 * folded to a positive number. A block of 32 has one parameter of 4 bits, n. A number is its bits above n as so many ones
 * and a zero, then its n low bits. LONG ones start a plain 16-bit number.
 */
export const BLOCK = 32, LONG = 20;
export function unpackNet(packed: string, count: number, base = '', at = 0): string {
  const bits = Uint8Array.from(atob(packed), c => c.charCodeAt(0)), older = atob(base), out = new Uint8Array(count * 2);
  let place = 0, low = 0;
  // The next 25 bits or more, from the top of a 32-bit number.
  const next = () => { const i = place >> 3; return (bits[i] << 24 | bits[i + 1] << 16 | bits[i + 2] << 8 | bits[i + 3]) << (place & 7); };
  const number = (size: number) => { const n = size && next() >>> 32 - size; place += size; return n; };
  for (let i = 0; i < count; i++) {
    if (i % BLOCK === 0) low = number(4);
    const ones = Math.min(LONG, Math.clz32(~next())); place += ones < LONG ? ones + 1 : LONG;
    const folded = ones === LONG ? number(16) : ones << low | number(low), from = (i - at) * 2;
    const before = from >= 0 && from < older.length ? older.charCodeAt(from) | older.charCodeAt(from + 1) << 8 : 0;
    const value = before + (folded & 1 ? -(folded + 1 >> 1) : folded >> 1);
    out[i * 2] = value; out[i * 2 + 1] = value >> 8;
  }
  let text = '';
  for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return btoa(text);
}
