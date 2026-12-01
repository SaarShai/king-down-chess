import { describe, expect, it } from 'vitest';
import { CAMPAIGN, CAMPAIGN_ACTS, CAMPAIGN_IDS, actOf, campaignIndexOf, hintFor, type PuzzleHint } from './campaign';
import { sqName } from '../rules/engine';
import { DraftTurn } from '../interface/play/turn';
import { puzzleGame } from './play';
import { TEACHING_PACK } from './teaching-pack';

/** The hint before each action of the written line, checked by hand against the notation; null: the Bot moves. */
const HINTS: Readonly<Record<string, readonly (PuzzleHint | null)[]>> = {
  'tc-a1-archer-arrow-over-the-wall': [{ squares: ['f4', 'h6'] }],
  'tc-a2-beast-three-in-a-row': [{ squares: ['d4', 'g7'] }],
  'tc-a3-ogre-the-push': [{ squares: ['f7', 'g7'] }],
  'tc-a4-paladin-the-last-ride': [{ squares: ['a8', 'e8'] }],
  'tc-a5-guard-the-shield-that-stays': [{ squares: ['e7', 'f6'] }],
  'tc-a6-maester-trade-places': [{ squares: ['a1', 'b1'] }],
  'tc-k1-spirit-safe-by-the-king': [{ squares: ['a4', 'e8'] }],
  'tc-k2-shadow-the-king-hunts': [{ squares: ['e5', 'e6'] }],
  'tc-k3-flame-two-jumps': [{ squares: ['e4', 'g5'], power: true }, { squares: ['g5', 'f7'] }],
  'tc-k4-frost-wall-of-ice': [{ squares: ['h5'], power: true }, { squares: ['h5', 'f7'] }],
  'tc-k5-earth-the-long-march': [{ squares: ['e6', 'e8'] }],
  'tc-k6-sky-from-the-sky': [{ squares: ['h7', 'a4'], power: true }],
  'tc-c1-burn-fire-in-the-centre': [{ squares: ['d1', 'd5'], card: 'Burn' }],
  'tc-c2-sky-lift-trade-in-the-air': [{ squares: ['e1', 'h5'], card: 'SkyLift' }],
  'tc-c3-hop-one-hop': [{ squares: ['h1', 'h8'], card: 'Vault' }],
  'tc-c4-control-borrowed-move': [{ squares: ['d3', 'h7'], card: 'Control' }],
  'tc-c5-mimic-the-archer-flies': [{ squares: ['c1', 'h6'], card: 'Mimic' }],
  'tc-c6-salvation-sacrifice-return-and-rise': [{ squares: ['g1'], card: 'Salvation' }, null, { squares: ['f6'], card: 'Sacrifice' }],
  'tc-c7-strike-freeze-strike-then-freeze': [{ squares: ['b4', 'e7'], card: 'Strike' }, null, { squares: ['b7'], card: 'Freeze' }, { squares: ['a1', 'h1'] }],
  'tc-c8-firewall-flight-wall-of-fire': [{ squares: ['b1', 'h4'], card: 'Flight' }, null, { squares: [], card: 'Firewall' }, { squares: ['f1', 'f8'] }],
};

describe('Learn campaign: the data', () => {
  it('holds the 20 teaching puzzles in pack order, in 3 acts of 6, 6 and 8', () => {
    expect(CAMPAIGN.map(s => s.puzzle)).toEqual(TEACHING_PACK);
    expect(CAMPAIGN_IDS).toEqual(TEACHING_PACK.map(p => p.id));
    expect(CAMPAIGN_ACTS.map(a => [a.n, a.title, a.last - a.first + 1])).toEqual([[1, 'The new pieces', 6], [2, 'The six Kings', 6], [3, 'The cards', 8]]);
    expect(CAMPAIGN.map(s => s.act)).toEqual([...Array(6).fill(1), ...Array(6).fill(2), ...Array(8).fill(3)]);
    expect(CAMPAIGN.slice(0, 6).every(s => s.puzzle.category !== 'king' && s.puzzle.category !== 'card')).toBe(true);
    expect(CAMPAIGN.slice(6, 12).every(s => s.puzzle.category === 'king')).toBe(true);
    expect(CAMPAIGN.slice(12).every(s => s.puzzle.category === 'card')).toBe(true);
  });

  it('gives each puzzle a goal of 12 words at most, a cheer of 48 characters at most, and a trap', () => {
    for (const s of CAMPAIGN) {
      // The goal is the prompt, or a shorter form that keeps the prompt's first sentence ("Mate in 2.").
      if (s.goal !== s.puzzle.prompt) {
        expect(s.goal.length, s.goal).toBeLessThan(s.puzzle.prompt.length);
        expect(s.goal.split('. ')[0], s.goal).toBe(s.puzzle.prompt.split('. ')[0]);
      }
      expect(s.goal.trim().split(/\s+/).length, s.goal).toBeLessThanOrEqual(12);
      // One line in the narrator of a 375 px phone (tools/verify-learn.mjs measures it).
      expect(s.goal.length, s.goal).toBeLessThanOrEqual(55);
      expect(s.cheer).toBe(s.puzzle.explanation);
      expect(s.cheer.length, s.cheer).toBeLessThanOrEqual(48);
      expect(s.trap?.lan, s.puzzle.id).toBeTruthy();
      expect(s.trap.why, s.puzzle.id).not.toMatch(/\b(take|takes|taken|taking|took|fairy|computer)\b/i);
    }
  });

  it('finds the index and the act of a puzzle', () => {
    expect(campaignIndexOf('tc-a1-archer-arrow-over-the-wall')).toBe(0);
    expect(campaignIndexOf('tc-c8-firewall-flight-wall-of-fire')).toBe(19);
    expect(campaignIndexOf('nope')).toBe(-1);
    expect([0, 5, 6, 11, 12, 19].map(i => actOf(i)?.n)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(actOf(20)).toBeUndefined();
    expect(actOf(-1)).toBeUndefined();
  });
});

describe('Learn campaign: the hint', () => {
  it('has a hint table for each puzzle, one entry for each action of the line', () => {
    expect(Object.keys(HINTS)).toEqual(CAMPAIGN_IDS);
    for (const p of TEACHING_PACK) expect(HINTS[p.id], p.id).toHaveLength(p.solutionLans.length);
  });

  it.each(TEACHING_PACK.map(p => [p.id, p] as const))('%s: the hint at each step of the line', (_, p) => {
    const game = puzzleGame(p);
    p.solutionLans.forEach((lan, i) => {
      const hint = hintFor(p, game);
      expect(hint, `before ${lan}`).toEqual(HINTS[p.id][i]);
      if (hint) {
        // The hint points at the solution's action: its first square is where the action starts or lands.
        const move = game.legal.find(m => game.context.toLan(game.pos, m) === lan)!;
        expect(move, lan).toBeDefined();
        if (hint.squares.length) expect([sqName(move.from), sqName(move.to)], lan).toContain(hint.squares[0]);
        expect(!!hint.card || !!hint.power, `${lan} plays a card or a power`).toBe(!!move.power);
      }
      expect(game.playLan([lan]), lan).toBe(1);
    });
    expect(hintFor(p, game), 'after the last action').toBeNull();
  });

  it.each(TEACHING_PACK.map(p => [p.id, p] as const))('%s: the hint at each step when the open turn stays in a draft, as on the board', (_, p) => {
    const game = puzzleGame(p), solver = game.pos.turn;
    let draft = new DraftTurn(game);
    p.solutionLans.forEach((lan, i) => {
      expect(hintFor(p, game, draft), `before ${lan}`).toEqual(HINTS[p.id][i]);
      if (draft.now.turn === solver) {
        const move = draft.legal.find(m => game.context.toLan(draft.now, m) === lan)!;
        expect(move, lan).toBeDefined();
        draft.stage(move);
        // A held turn (a Haste first move, a free mark) stays in the draft; the game gets it at the end of the turn.
        if (draft.now.turn === solver) return;
        draft.commit();
      } else expect(game.playLan([lan]), lan).toBe(1);
      draft = new DraftTurn(game);
    });
    expect(hintFor(p, game, draft), 'after the last action').toBeNull();
  });

  it('gives no hint after a wrong action', () => {
    for (const s of CAMPAIGN) {
      const game = puzzleGame(s.puzzle);
      expect(game.playLan([s.trap.lan]), s.trap.lan).toBe(1);
      expect(hintFor(s.puzzle, game), s.puzzle.id).toBeNull();
    }
  });

  it('gives the hint again after an undo of a wrong action', () => {
    const s = CAMPAIGN[0], game = puzzleGame(s.puzzle);
    game.playLan([s.trap.lan]);
    game.undo();
    expect(hintFor(s.puzzle, game)).toEqual(HINTS[s.puzzle.id][0]);
  });
});
