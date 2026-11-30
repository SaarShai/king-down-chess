// The painted moments' packs as card banks: every key the board asks for is in painted.json with its sheet, and a
// pack's bank keeps the card's height and foot.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bankScale } from '../painted/character-runtime.mjs';
import { kings, pieces } from '../../interface/moments/painted';
import {
  BOW_KINGS, BOW_KNEEL, COLLAPSE_FLOOR, COLLAPSE_PIECES, MOMENT_KEYS, boardHeightOf, bowKey, cellUv, collapseKey, createMomentIndex, isMomentBank, momentBank,
  type FramePack,
} from './MomentSheets';

const root = join(__dirname, '../../../public/moments');
const index = JSON.parse(readFileSync(join(root, 'painted.json'), 'utf8')) as Record<string, FramePack>;
/** A WebP's size from its VP8X, VP8L or VP8 header. */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file), chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (chunk === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

describe('painted moment packs', () => {
  it('lists the 22 collapses and 12 bows of the painted board, and painted.json has each with its sheet', () => {
    expect([...COLLAPSE_PIECES]).toEqual([...pieces]);
    expect([...BOW_KINGS]).toEqual([...kings]);
    expect(MOMENT_KEYS).toHaveLength(34);
    expect(new Set(MOMENT_KEYS).size).toBe(34);
    expect(MOMENT_KEYS).toContain(collapseKey('knight', 'white'));
    expect(MOMENT_KEYS).toContain(bowKey('Mud', 'black'));
    for (const key of MOMENT_KEYS) {
      const pack = index[key];
      expect(pack, key).toBeDefined();
      expect([pack.size, pack.columns], key).toEqual([384, 4]);
      expect(pack.ms, key).toBe(key.startsWith('bow/') ? 1400 : 1100);
      expect(pack.frames.length, key).toBeGreaterThanOrEqual(17);
      const [w, h] = webpSize(join(root, pack.image));
      expect(w, key).toBe(pack.size * pack.columns);
      // every cell the frame table names is on the sheet, in time order, and the last one ends the moment
      for (let i = 0; i < pack.frames.length; i++) {
        const [t, cell] = pack.frames[i];
        expect(Math.floor(cell / pack.columns) * pack.size + pack.size, key).toBeLessThanOrEqual(h);
        if (i) expect(t, key).toBeGreaterThan(pack.frames[i - 1][0]);
      }
      expect(pack.frames.at(-1)![1], key).toBe(Math.max(...pack.frames.map(f => f[1])));
      expect(pack.pivot[1], key).toBeLessThan(pack.size);
      expect(pack.body, key).toBeGreaterThan(200);
    }
  });

  it('a pack bank stands as tall as the card it replaces, on the same foot, with one sheet url and a cell for each frame', () => {
    const pack = index['collapse/knight/white'], heightPx = 129;
    const bank = momentBank('collapse/knight/white', pack, heightPx, '/moments/');
    expect(isMomentBank(bank)).toBe(true);
    expect(bank.registrationHeightPx * bankScale(bank)).toBeCloseTo(heightPx, 9);
    expect(boardHeightOf(bank)).toBeCloseTo(heightPx, 9);
    expect(bank.pivot).toEqual([192, 350]);
    expect(bank.canvasSize).toEqual([384, 384]);
    expect(bank.durationMs).toBe(1100);
    expect(new Set(bank.frames.map(f => f.url))).toEqual(new Set(['/moments/painted/collapse-knight-white.webp']));
    expect(bank.frames.map(f => [f.timeMs, f.cell])).toEqual(pack.frames);
    expect(bank.army).toBe('white');
    expect(momentBank('bow/mud/black', index['bow/mud/black'], 130, '/m/').character).toBe('king-mud');
  });

  it('a cell is a sub-rect of the sheet in flipped uv: column across, row down from the top', () => {
    const sheet = { size: 384, columns: 4 };
    expect(cellUv(sheet, 0, 1536, 2688)).toEqual([0, 1 - 384 / 2688, 0.25, 384 / 2688]);
    const [u, v, du, dv] = cellUv(sheet, 27, 1536, 2688);                 // the Knight's last cell: column 3, row 6
    expect([u, du]).toEqual([0.75, 0.25]);
    expect(v).toBeCloseTo(0, 12);
    expect(dv).toBeCloseTo(1 / 7, 12);
    expect(cellUv(sheet, 5, 1536, 1920)).toEqual([0.25, 1 - 2 * 384 / 1920, 0.25, 384 / 1920]);
  });

  it('the beats sit inside the moment: the King kneels near the middle of his bow, a collapse meets the floor after its middle', () => {
    const spirit = index['bow/spirit/white'];
    const kneel = spirit.ms * BOW_KNEEL;
    expect(spirit.frames.filter(([t]) => t <= kneel).at(-1)![1]).toBeGreaterThanOrEqual(8);
    expect(COLLAPSE_FLOOR).toBeGreaterThan(0.5);
    expect(COLLAPSE_FLOOR).toBeLessThan(1);
  });

  it('the index loads once, gives undefined for an unknown key and retries after a failed load', async () => {
    let calls = 0, fail = true;
    const moments = createMomentIndex({ base: '/x/', fetchIndex: async () => { calls++; if (fail) throw new Error('offline'); return index; } });
    await moments.load();
    expect(moments.pack('collapse/pawn/white')).toBeUndefined();
    fail = false;
    await moments.load(); await moments.load();
    expect(calls).toBe(2);
    expect(moments.pack('collapse/pawn/white')).toBe(index['collapse/pawn/white']);
    expect(moments.pack('collapse/king/white')).toBeUndefined();
    expect(moments.base).toBe('/x/');
  });
});
