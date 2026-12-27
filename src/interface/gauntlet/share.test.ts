import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- the matcher has no .d.mts beside it, and this change owns only these two files.
import { findModelNames as findNames } from '../../../tools/lib/model-names.mjs';

const findModelNames = findNames as (text: string) => { word: string; line: number }[];
import type { CardContext } from '../play/result-share';
import {
  GAUNTLET_CARD_HEIGHT, GAUNTLET_CARD_WIDTH, drawGauntletShareCard, formatGauntletShareText, gauntletGrid, gauntletHeadline, gauntletShareFilename,
  gauntletShareUrl, handWord, letterOf, pieceWord, renderGauntletShareCard, shareGauntletResult, type GauntletCanvas, type GauntletShareCard,
  type GauntletShareSummary,
} from './share';

const victory: GauntletShareSummary = {
  mode: 'daily', dateKey: '2026-11-29', dailyNumber: 1, seed: 'daily-2026-11-29', status: 'won', battlesCleared: 5, totalBattles: 5,
  heartsLeft: 2, maxHearts: 3, totalTurns: 74, outcomes: ['won-clean', 'won-clean', 'won-retry', 'won-clean', 'won-clean'],
  playerBack: 'RNBOKGLR', playerKing: { king: 'Spirit' }, playerHand: ['Freeze', 'Vault'], starPiece: 'O', streak: 3,
};
const defeat: GauntletShareSummary = {
  ...victory, mode: 'practice', dateKey: null, dailyNumber: null, seed: 'abc123', status: 'lost', battlesCleared: 2, heartsLeft: 0,
  totalTurns: 41, outcomes: ['won-clean', 'won-retry', 'lost', 'locked', 'locked'], playerKing: { king: 'Stratus', power: 'IceWall' },
  playerHand: ['Vault', 'SkyLift', 'Haste'], starPiece: 'Paladin', streak: 0,
};

/** The words the share must never hold: opponent spoilers, internal skill names, and the old vocabulary. */
const BANNED = /fairy|\btakes?\b|beginner|casual|clever|\bclub\b|\bstrong\b|stratus|vault|opponent|\bbot\b|\b[a-h][1-8]\b/i;

describe('formatGauntletShareText', () => {
  it('a daily victory: title, grid, count, hearts, turns, king, streak and the daily link', () => {
    expect(formatGauntletShareText(victory)).toBe([
      'King Down · Daily #1 (2026-11-29)',
      '⚔️⚔️🛡️⚔️👑 · 5/5 · ❤️❤️ · 74 turns',
      'Spirit King · 🔥 Streak: 3',
      'https://kingdown.dev/?daily=2026-11-29',
    ].join('\n'));
  });
  it('a practice defeat: the skull at the fall, empty cells after it, the seed link and no streak', () => {
    expect(formatGauntletShareText(defeat)).toBe([
      'King Down · Solo Gauntlet',
      '⚔️🛡️💀⬜⬜ · 2/5 · 💔 · 41 turns',
      'Sky King · Ice Wall',
      'https://kingdown.dev/?gauntlet=seed:abc123',
    ].join('\n'));
  });
  it('a retry on the last battle still shows the crown; a current battle is not reached; one turn is singular', () => {
    expect(gauntletGrid({ ...victory, outcomes: ['won-retry', 'won-retry', 'won-retry', 'won-retry', 'won-retry'] })).toBe('🛡️🛡️🛡️🛡️👑');
    expect(gauntletGrid({ ...victory, outcomes: ['won-clean', 'current'] })).toBe('⚔️⬜⬜⬜⬜');
    expect(formatGauntletShareText({ ...victory, totalTurns: 1 })).toContain('· 1 turn\n');
  });
  it('no king and no streak: no third line', () => {
    expect(formatGauntletShareText({ ...victory, playerKing: null, streak: 0 }).split('\n')).toHaveLength(3);
  });
  it('the links and the file names', () => {
    expect(gauntletShareUrl(victory)).toBe('https://kingdown.dev/?daily=2026-11-29');
    expect(gauntletShareUrl({ ...defeat, seed: 'a b/c' })).toBe('https://kingdown.dev/?gauntlet=seed:a%20b%2Fc');
    expect(gauntletShareFilename(victory)).toBe('king-down-daily-2026-11-29.png');
    expect(gauntletShareFilename({ ...defeat, seed: 'x/y z' })).toBe('king-down-gauntlet-x-y-z.png');
    // A daily without a date reads as a seed run.
    expect(gauntletShareUrl({ ...victory, dateKey: null })).toBe('https://kingdown.dev/?gauntlet=seed:daily-2026-11-29');
  });
  it('is spoiler-free, uses the owner vocabulary, and holds no model name', () => {
    for (const s of [victory, defeat]) {
      const text = formatGauntletShareText(s);
      expect(text).not.toMatch(BANNED);
      expect(findModelNames(text)).toEqual([]);
    }
  });
});

describe('words', () => {
  it('maps the Stratus king to Sky and the Vault card to Hop', () => {
    expect(formatGauntletShareText(defeat)).toContain('Sky King');
    expect(handWord('Vault')).toBe('Hop');
    expect(handWord('SkyLift')).toBe('Lift');
    expect(pieceWord('O')).toBe('Ogre');
    expect(pieceWord('Paladin')).toBe('Paladin');
    expect(letterOf('Paladin')).toBe('L');
    expect(letterOf('s')).toBe('S');
    expect(letterOf(null)).toBe('');
  });
  it('the headline', () => {
    expect(gauntletHeadline(victory)).toBe('5 / 5 CLEARED');
    expect(gauntletHeadline(defeat)).toBe('FALLEN AT BATTLE 3');
    expect(gauntletHeadline({ ...defeat, outcomes: [] })).toBe('FALLEN AT BATTLE 3'); // from the cleared count
  });
});

/** A mock 2D context: records each call, each text and each style that a draw sets. */
function mockContext() {
  const calls: string[] = [], texts: string[] = [], fills = new Set<string>(), shadows: string[] = [];
  const gradient = { addColorStop: (_: number, c: string) => { fills.add(c); } };
  const state: Record<string, unknown> = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px serif', textAlign: 'start', textBaseline: 'alphabetic', globalAlpha: 1, shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, lineJoin: 'miter', lineCap: 'butt' };
  const stack: Record<string, unknown>[] = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push(name); if (name === 'fillText') texts.push(String(args[0])); };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_, key: string) {
      if (key in state) return state[key];
      if (key === 'save') return () => { calls.push('save'); stack.push({ ...state }); };
      if (key === 'restore') return () => { calls.push('restore'); Object.assign(state, stack.pop()); };
      if (key === 'measureText') return (t: string) => ({ width: t.length * 10 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      return record(key);
    },
    set(_, key: string, value) {
      state[key] = value;
      if (key === 'fillStyle' && typeof value === 'string') fills.add(value);
      if (key === 'shadowColor') shadows.push(String(value));
      return true;
    },
  }) as unknown as CardContext;
  /** The texts joined, so spaced (letter by letter) words read whole. */
  const joined = () => texts.join('');
  return { ctx, calls, texts, fills, shadows, joined, depth: () => stack.length };
}

describe('drawGauntletShareCard', () => {
  it('a 1200×630 folio: parchment, ink frame, header, seals, headline, stats, warband, hand and the address', () => {
    expect([GAUNTLET_CARD_WIDTH, GAUNTLET_CARD_HEIGHT]).toEqual([1200, 630]);
    const m = mockContext();
    drawGauntletShareCard(victory, m.ctx);
    expect(m.depth()).toBe(0);
    expect(m.calls.filter(c => c === 'save').length).toBe(m.calls.filter(c => c === 'restore').length);
    expect(m.calls).toContain('fillRect');
    expect(m.fills.has('#f2e9d6')).toBe(true); // parchment
    expect(m.fills.has('#9b3324')).toBe(true); // crimson wax
    expect(m.fills.has('#c9973f')).toBe(true); // gold wax (the crown seal)
    const all = m.joined();
    for (const word of ['KING DOWN', 'DAILY GAUNTLET #001', '2026-11-29', '5 / 5 CLEARED', 'CLEAN', 'RETRY', 'CROWN', 'DAY STREAK', 'MY WARBAND', 'MY HAND', 'HOP', 'FREEZE', 'kingdown.dev/?daily=2026-11-29'])
      expect(all).toContain(word);
    expect(m.texts).toContain('Spirit King');
    expect(m.texts).toContain('74 turns');
    expect(m.texts).toContain('2 / 3 hearts left');
    expect(m.texts).toContain('Star piece: Ogre');
    for (const letter of 'RNBOKGLR') expect(m.texts).toContain(letter);
    expect(all).not.toContain('FALLEN');
  });
  it('a practice defeat: the seed pill, the broken seal, Sky and Hop, and no streak seal', () => {
    const m = mockContext();
    drawGauntletShareCard(defeat, m.ctx);
    const all = m.joined();
    for (const word of ['SOLO GAUNTLET', 'SEED ABC123', 'FALLEN AT BATTLE 3', 'FALLEN', 'HOP', 'LIFT', 'HASTE', 'kingdown.dev/?gauntlet=seed:abc123']) expect(all).toContain(word);
    expect(all).not.toMatch(/SKY\s*LIFT/);
    expect(m.texts).toContain('Sky King');
    expect(m.texts).toContain('Ice Wall');
    expect(m.texts).toContain('Star piece: Paladin');
    expect(all).not.toContain('CLEARED');
    expect(all).not.toContain('CROWN');
    expect(all).not.toContain('STREAK');
    expect(m.texts).toContain('IV'); // a locked battle shows its number in an ink ring
  });
  it('holds no banned word, no model name and no white glow', () => {
    for (const s of [victory, defeat]) {
      const m = mockContext();
      drawGauntletShareCard(s, m.ctx);
      expect(m.texts.join(' ')).not.toMatch(/fairy|\btakes?\b|beginner|casual|clever|\bclub\b|stratus|vault|opponent/i);
      expect(findModelNames(m.texts.join(' '))).toEqual([]);
      expect(findModelNames(m.joined())).toEqual([]);
      // Each shadow is dark: black or the brown shadow token, never white.
      for (const c of m.shadows) expect(c).toMatch(/^rgba\((0,0,0|70,48,28),/);
    }
  });
  it('the same summary and seed draw the same calls', () => {
    const a = mockContext(), b = mockContext();
    drawGauntletShareCard(defeat, a.ctx, { seed: 3 });
    drawGauntletShareCard(defeat, b.ctx, { seed: 3 });
    expect(a.calls).toEqual(b.calls);
    expect(a.texts).toEqual(b.texts);
  });
});

describe('renderGauntletShareCard', () => {
  const factory = (m = mockContext(), blob: Blob | null = new Blob(['png'], { type: 'image/png' })) => {
    const made: GauntletCanvas[] = [];
    const createCanvas = (width: number, height: number): GauntletCanvas => {
      const c: GauntletCanvas = { width, height, getContext: () => m.ctx, toBlob: cb => cb(blob) };
      made.push(c);
      return c;
    };
    return { m, made, createCanvas };
  };
  it('draws on an injected 1200×630 canvas and gives the canvas, the PNG, the text and the file name', async () => {
    const f = factory();
    const card = await renderGauntletShareCard(victory, { createCanvas: f.createCanvas });
    expect(card.canvas).toBe(f.made[0]);
    expect([card.canvas!.width, card.canvas!.height]).toEqual([1200, 630]);
    expect(card.blob?.type).toBe('image/png');
    expect(card.text).toBe(formatGauntletShareText(victory));
    expect(card.filename).toBe('king-down-daily-2026-11-29.png');
    expect(f.m.joined()).toContain('5 / 5 CLEARED');
  });
  it('never throws: no canvas, no context or no PNG encoder give nulls and keep the text', async () => {
    const none = await renderGauntletShareCard(victory, { createCanvas: () => null });
    expect(none).toEqual({ canvas: null, blob: null, text: formatGauntletShareText(victory), filename: 'king-down-daily-2026-11-29.png' });
    const noCtx = await renderGauntletShareCard(victory, { createCanvas: (width, height) => ({ width, height, getContext: () => null }) });
    expect(noCtx.canvas).not.toBeNull();
    expect(noCtx.blob).toBeNull();
    const noBlob = await renderGauntletShareCard(victory, { createCanvas: (width, height) => ({ width, height, getContext: () => mockContext().ctx }) });
    expect(noBlob.blob).toBeNull();
    const throws = await renderGauntletShareCard(victory, { createCanvas: () => { throw new Error('no canvas'); } });
    expect(throws.canvas).toBeNull();
  });
  it('loads the fonts it is given before it draws', async () => {
    const load = vi.fn(async () => []);
    await renderGauntletShareCard(victory, { createCanvas: factory().createCanvas, fontSet: { load } });
    expect(load).toHaveBeenCalled();
  });
});

describe('shareGauntletResult', () => {
  const blob = new Blob(['png'], { type: 'image/png' });
  const card = (b: Blob | null = blob, s = victory): GauntletShareCard => ({ canvas: null, blob: b, text: formatGauntletShareText(s), filename: gauntletShareFilename(s) });

  it('shares the PNG and the text where files can be shared', async () => {
    const share = vi.fn(async (_: ShareData) => {}), copy = vi.fn(async () => true), download = vi.fn(() => true);
    expect(await shareGauntletResult(victory, { share, canShare: d => !!d.files, copy, download, card: Promise.resolve(card()) })).toBe('shared');
    const data = share.mock.calls[0][0];
    expect(data.text).toBe(formatGauntletShareText(victory));
    expect(data.files?.[0].name).toBe('king-down-daily-2026-11-29.png');
    expect(data.files?.[0].type).toBe('image/png');
    expect(copy).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });
  it('shares the text alone where files cannot be shared', async () => {
    const share = vi.fn(async (_: ShareData) => {});
    expect(await shareGauntletResult(victory, { share, canShare: () => false, card: card() })).toBe('shared');
    expect(share.mock.calls[0][0].files).toBeUndefined();
  });
  it('a closed share sheet is cancelled: no download and no copy', async () => {
    const copy = vi.fn(async () => true), download = vi.fn(() => true);
    const share = async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); };
    expect(await shareGauntletResult(victory, { share, copy, download, card: card() })).toBe('cancelled');
    expect(copy).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });
  it('without the share sheet, or when it fails: downloads the PNG and copies the text', async () => {
    const copy = vi.fn(async (_: string) => true), download = vi.fn((_: Blob, __: string) => true);
    expect(await shareGauntletResult(defeat, { copy, download, card: card(blob, defeat) })).toBe('downloaded');
    expect(download).toHaveBeenCalledWith(blob, 'king-down-gauntlet-abc123.png');
    expect(copy).toHaveBeenCalledWith(formatGauntletShareText(defeat));
    const share = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
    expect(await shareGauntletResult(defeat, { share, copy, download, card: card(blob, defeat) })).toBe('downloaded');
  });
  it('with no PNG: copies the text only', async () => {
    const copy = vi.fn(async (_: string) => true), download = vi.fn(() => true);
    expect(await shareGauntletResult(victory, { copy, download, card: card(null) })).toBe('copied');
    expect(download).not.toHaveBeenCalled();
    expect(await shareGauntletResult(victory, { copy, download, card: Promise.reject(new Error('no canvas')) })).toBe('copied');
  });
  it('draws the card itself when none is given', async () => {
    const download = vi.fn((_: Blob, __: string) => true);
    const createCanvas = (width: number, height: number): GauntletCanvas => ({ width, height, getContext: () => mockContext().ctx, toBlob: cb => cb(blob) });
    expect(await shareGauntletResult(victory, { copy: async () => true, download, render: { createCanvas } })).toBe('downloaded');
    expect(download.mock.calls[0][1]).toBe('king-down-daily-2026-11-29.png');
  });
  it('reports failed and never throws when nothing works', async () => {
    expect(await shareGauntletResult(victory, { copy: async () => false, card: card(null) })).toBe('failed');
    expect(await shareGauntletResult(victory, { copy: async () => { throw new Error('refused'); }, download: () => { throw new Error('blocked'); }, card: card() })).toBe('failed');
  });
});
