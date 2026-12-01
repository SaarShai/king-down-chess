import { describe, expect, it } from 'vitest';
import type { CardName, KingChoice } from '../rules/engine';
import { DEAL_CARDS } from './cards';
import { FAIR_BAND_CARDS } from '../match/setup';
import { warbandFault } from './encounters';
import { applyOption, arrangeOptions, cardOptions, generateDraft, kingOptions, pieceOptions, spoilFault, type Warband } from './draft';
import { mulberry32 } from './rng';

const SPIRIT: KingChoice = { king: 'Spirit', power: 'HolyLight' };
const w = (back: string, hand: CardName[] = [], king: KingChoice = SPIRIT): Warband => ({ back, king, hand });

describe('gauntlet spoils draft', () => {
  it('offers three different legal spoils of different kinds', () => {
    const start = w('RNBQKBNR', ['Freeze']);
    for (let i = 0; i < 500; i++) {
      const d = generateDraft(start, mulberry32(i));
      expect(d).toHaveLength(3);
      expect(new Set(d.map(o => o.id)).size).toBe(3);
      expect(d[0].kind).toBe('card');
      expect(d[1].kind).toBe('piece');
      expect(['king', 'arrange']).toContain(d[2].kind);
      for (const o of d) expect(spoilFault(start, o), o.id).toBeNull();
    }
    expect(generateDraft(start, mulberry32(9))).toEqual(generateDraft(start, mulberry32(9)));
  });

  it('never offers a card already in the hand, and swaps a card at a full hand of 4', () => {
    const full = w('RNBQKBNR', ['Freeze', 'Strike', 'Burn', 'Vault']);
    const cards = cardOptions(full);
    expect(cards.length).toBe(4 * (DEAL_CARDS.length - 4));
    for (const o of cards) {
      expect(full.hand).not.toContain(o.card);
      expect(o.replaceIndex).toBeGreaterThanOrEqual(0);
      const after = applyOption(full, o);
      expect(after.hand).toHaveLength(4);
      expect(new Set(after.hand).size).toBe(4);
    }
    expect(cardOptions(w('RNBQKBNR', ['Freeze'])).map(o => o.card)).not.toContain('Freeze');
  });

  it('never offers Hop to an army with no rook, bishop or queen, and keeps a held Hop playable', () => {
    const noLine = w('NAMGKONA');
    expect(warbandFault(noLine.back, noLine.king, noLine.hand)).toBeNull();
    expect(cardOptions(noLine).map(o => o.card)).not.toContain('Vault');
    expect(cardOptions(w('RNBQKBNR')).map(o => o.card)).toContain('Vault');
    // One rook is the only line piece: no spoil may take it away while Hop is in the hand.
    const oneRook = w('RNAMKGNA', ['Vault']);
    expect(warbandFault(oneRook.back, oneRook.king, oneRook.hand)).toBeNull();
    for (const o of [...pieceOptions(oneRook), ...arrangeOptions(oneRook)]) expect(applyOption(oneRook, o).back).toMatch(/[RBQ]/);
  });

  it('upgrades pieces only: never a queen down, never a second guard or beast, bishops on two colours', () => {
    for (const back of ['RNBQKBNR', 'RNBGKBNR', 'RNBQKBSR', 'GKNBQNBR', 'NAMGKONA', 'RNMQKANR']) {
      const before = w(back, ['Mimic']);
      const opts = pieceOptions(before);
      for (const o of opts) {
        expect(o.oldPiece).not.toBe('Q');
        expect(o.oldPiece).not.toBe('K');
        expect(spoilFault(before, o), `${back} ${o.id}`).toBeNull();
      }
      for (const o of arrangeOptions(before)) expect(spoilFault(before, o), `${back} ${o.id}`).toBeNull();
    }
    const guarded = pieceOptions(w('RNBGKBNR'));
    expect(guarded.some(o => o.newPiece === 'G')).toBe(false);
    expect(pieceOptions(w('RNBQKBSR')).some(o => o.newPiece === 'S')).toBe(false);
    expect(pieceOptions(w('RNBQKBNR')).some(o => o.newPiece === 'Q')).toBe(false);
  });

  it('offers the other four always-on kings', () => {
    const opts = kingOptions(w('RNBQKBNR'));
    expect(opts.map(o => `${o.king!.king}:${o.king!.power}`)).toEqual(['Spirit:Mercy', 'Shadow:DeathTouch', 'Shadow:Darkness', 'Mud:March']);
    expect(opts.find(o => o.king!.king === 'Mud')!.title).toBe('Earth King');
  });

  it('refuses a spoil that does not fit the warband', () => {
    const start = w('RNBQKBNR', ['Freeze']);
    expect(() => applyOption(start, { id: 'x', kind: 'piece', title: '', subtitle: '', replaceIndex: 3, oldPiece: 'Q', newPiece: 'N' })).toThrow();
    expect(() => applyOption(start, { id: 'x', kind: 'card', title: '', subtitle: '', card: 'Freeze' })).toThrow(/twice/);
    expect(() => applyOption(start, { id: 'x', kind: 'arrange', title: '', subtitle: '', newBack: 'RNBQKBNN' })).toThrow();
    expect(() => applyOption(start, { id: 'x', kind: 'king', title: '', subtitle: '', king: { king: 'Frost', power: 'Freeze' } })).toThrow(/always on/);
  });
});

it('offers the same 11 fair-band cards as the default deal of the web game and the plugin', () => {
  expect(DEAL_CARDS).toEqual(FAIR_BAND_CARDS);
});
