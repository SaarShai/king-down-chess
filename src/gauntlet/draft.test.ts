import { describe, expect, it, onTestFinished } from 'vitest';
import type { CardName, KingChoice } from '../rules/engine';
import { DEAL_CARDS } from './cards';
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

it('replays tier four on the product ladder with registered draft choices', async () => {
  const { directStart } = await import('../../tools/gauntlet-balance');
  const { buildBattleGame } = await import('./encounters');
  const { digest } = await import('../sim/identity');
  const card = directStart('study-7', 4, 'card-first');
  const piece = directStart('study-7', 4, 'piece-first');
  expect(card.startDigest).not.toBe(piece.startDigest);
  expect(card.policy).toBe('card-first');
  expect(piece.policy).toBe('piece-first');
  expect(piece.choices).toHaveLength(3);
  expect(warbandFault(piece.run.playerBack, piece.run.playerKing, piece.run.playerHand)).toBeNull();
  const fixed = buildBattleGame({ ...piece.run, playerBack: 'RNBGKANR' });
  expect(piece.startDigest).not.toBe(digest([fixed.startFen, fixed.game.rules, piece.encounter]));
  expect(piece.encounter).toEqual(card.encounter);
});

it('rejects a saved piece spoil below the offer threshold', () => {
  const before = w('RNBGKBNR');
  const denied = { id: 'saved', kind: 'piece' as const, title: '', subtitle: '', oldPiece: 'N', newPiece: 'M', replaceIndex: 1 };
  expect(warbandFault('RMBGKBNR', before.king, before.hand)).toBeNull();
  expect(spoilFault(before, denied)).toMatch(/not an upgrade/);
});

it('checks the worst-case game and worker caps before any study job runs', async () => {
  const { gauntletPreflight } = await import('../../tools/gauntlet-balance');
  const plan = { machine: 'local', perTier: 2, tiers: [1, 2, 3, 4, 5], seed: 5, survival: 1, workers: 2,
    maxPlies: 1, nodes: 100, gradeNodes: 100, policy: 'piece-first' as const };
  expect(gauntletPreflight(plan)).toMatchObject({ count: 16 });
  expect(() => gauntletPreflight({ ...plan, survival: 2 })).toThrow(/20 games/);
  expect(() => gauntletPreflight({ ...plan, workers: 3 })).toThrow(/2 workers/);
  expect(() => gauntletPreflight({ ...plan, machine: 'unregistered' })).toThrow(/host/);
});

it('records survival cohort identities and censors a capped battle', async () => {
  const { playSurvival } = await import('../../tools/gauntlet-balance');
  const report = playSurvival('cohort-1', 'piece-first', { maxPlies: 0, nodes: 100, gradeNodes: 100 });
  expect(report).toMatchObject({ id: 'practice-cohort-1', status: 'censored', choices: [], policy: 'piece-first',
    games: [{ tier: 1, result: null, reason: 'plyCap', hearts: 2 }] });
  expect(report.games).toHaveLength(1);
});

it('keeps direct tiers and survival runs separate in the Gauntlet CLI', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kingdown-gauntlet-caps-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const file = `${dir}/out.json`;
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'tools/gauntlet-balance.ts',
    '--games-per-tier', '1', '--survival', '1', '--workers', '2', '--max-plies', '1',
    '--nodes', '100', '--grade-nodes', '1', '--policy', 'piece-first', '--json', file], { encoding: 'utf8', timeout: 8_000 });
  expect(run.status, run.stderr).toBe(3);
  const report = JSON.parse(readFileSync(file, 'utf8'));
  expect(report.controls).toMatchObject({ directStarts: [1, 1, 1, 1, 1], survival: [1, 0, 0, 0, 0],
    draft: 'product', chooser: 'feel/v3-perception', grading: 'independent', nodes: 100 });
  expect(report.direct.map((d: { tier: number }) => d.tier).sort()).toEqual([1, 2, 3, 4, 5]);
  expect(report.direct.map((d: { decisions: unknown[] }) => d.decisions.length)).toEqual([1, 1, 1, 1, 1]);
  expect(report.survivalRuns).toMatchObject([{ id: 'practice-s-1-0', status: 'censored' }]);
}, 20_000);
