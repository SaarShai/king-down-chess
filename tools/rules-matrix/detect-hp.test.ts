/**
 * The gate of the hook and power detectors: every fixture fires its own detector on its stated ply
 * and passes the invariant registry; no look-alike fires; each power's off switch changes the legal
 * set of its fixture; every block builds a position where its move is legal and fires; and on
 * random walks no detector fires for an item that is absent.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameMode } from '../../src/rules/game-config';
import type { CardName, KingChoice, PowerName, Rules } from '../../src/rules/rules';
import { loadEngine } from './bundle';
import { HOOK_DETECTORS, SETUP_ONLY_HOOKS, setupHookHolds } from './detect-hooks';
import { POWER_DETECTORS, POWER_NAMES } from './detect-powers';
import { HOOKS, powers } from './factors';
import { HOOK_BLOCKS, HOOK_FIXTURES, HOOK_LOOKALIKES, blockFen, fixtureScenario, hookBlock, mirrorFixture, type Block, type Fixture } from './fixtures-hooks';
import { POWER_FIXTURES, POWER_LOOKALIKES, POWER_STATE_FIXTURES, powerBlock } from './fixtures-powers';
import { runInvariants } from './invariants';
import { canon, findLegal, scenarioStart, type Api, type Detector, type Move, type Ply, type Position, type SideContext } from './types';

let api: Api;
beforeAll(async () => { api = (await loadEngine()).api; }, 30_000);

const both = (list: readonly Fixture[]): Fixture[] => list.flatMap(f => [f, mirrorFixture(f)]);
const ctxOf = (pos: Position, patch: Partial<Rules>): SideContext => ({ mover: pos.turn, rules: api.RULES, patch });
const detectorOf = (f: Fixture): Detector => (f.item.factor === 'hook' ? HOOK_DETECTORS[f.item.id as keyof typeof HOOK_DETECTORS] : POWER_DETECTORS[f.item.id as PowerName]);

/** Replay a fixture: every ply with its invariant failures. The fixture's rules stay in force. */
function replay(f: Fixture): { plies: Ply[]; patch: Partial<Rules>; failures: string[] } {
  const s = fixtureScenario(api, f);
  let pos = scenarioStart(api, s);
  const plies: Ply[] = [], failures: string[] = [];
  s.moves.forEach((mj, index) => {
    const legalBefore = api.legalMoves(pos);
    const move = findLegal(legalBefore, mj)!;
    const after = api.makeMove(pos, move);
    const ply: Ply = { index, before: pos, move, after, legalBefore };
    for (const x of runInvariants(api, ply, { patch: s.rules, legalAfter: api.legalMoves(after) }, { level: 'full' })) failures.push(`${f.id} ply ${index}: ${x.id} ${x.message}`);
    plies.push(ply);
    pos = after;
  });
  return { plies, patch: s.rules, failures };
}

const legalKeys = (moves: readonly Move[]): string[] => moves.map(m => canon(m)).sort();

describe('hook and power detectors', () => {
  it('has one detector per hook and per power', () => {
    expect(Object.keys(HOOK_DETECTORS).sort()).toEqual([...HOOKS].sort());
    expect([...POWER_NAMES]).toEqual(powers(api));
    expect(Object.keys(POWER_DETECTORS).sort()).toEqual([...POWER_NAMES].sort());
    for (const h of HOOKS) if (!SETUP_ONLY_HOOKS.includes(h)) expect(HOOK_FIXTURES.some(f => f.item.id === h)).toBe(true);
    for (const p of POWER_NAMES) expect(POWER_FIXTURES.some(f => f.item.id === p)).toBe(true);
  });

  it('fires every hook fixture on its stated ply, both colours, with no invariant failure', () => {
    const bad: string[] = [];
    for (const f of both(HOOK_FIXTURES)) {
      const { plies, patch, failures } = replay(f);
      bad.push(...failures);
      const ply = plies[f.ply], d = detectorOf(f);
      if (ply.before.turn !== f.colour) bad.push(`${f.id}: the stated ply is not the fixture colour's`);
      if (!d.direct(api, ply, ctxOf(ply.before, patch))) bad.push(`${f.id}: direct is false`);
      if (d.hookMove!(api, ply.before, ply.move) !== !f.positional) bad.push(`${f.id}: hookMove is ${!f.positional ? 'false' : 'true'}`);
    }
    api.setRules();
    expect(bad).toEqual([]);
  }, 30_000);

  it('fires every power fixture on its stated ply, both colours, and its off switch changes the legal set', () => {
    const bad: string[] = [];
    for (const f of both(POWER_FIXTURES)) {
      const { plies, patch, failures } = replay(f);
      bad.push(...failures);
      const ply = plies[f.ply], d = detectorOf(f);
      if (!d.direct(api, ply, ctxOf(ply.before, patch))) bad.push(`${f.id}: direct is false`);
      const off = d.off!(api, patch, ply.before);
      if (!off) { bad.push(`${f.id}: off is null`); continue; }
      if (off.rules.kings?.some(k => k?.power === f.item.id)) bad.push(`${f.id}: off keeps the power`);
      api.setRules(JSON.parse(JSON.stringify(off.rules)) as Partial<Rules>);
      if (canon(legalKeys(api.legalMoves(off.pos))) === canon(legalKeys(ply.legalBefore))) bad.push(`${f.id}: off leaves the legal set unchanged`);
    }
    api.setRules();
    expect(bad).toEqual([]);
  }, 30_000);

  it("finds a tagged power's position state by its off switch alone, with the counts of the scout map, both colours", () => {
    const bad: string[] = [];
    for (const x of POWER_STATE_FIXTURES) for (const f of [x.fixture, mirrorFixture(x.fixture)]) {
      const { plies, patch, failures } = replay(f);
      bad.push(...failures);
      const ply = plies[f.ply], d = detectorOf(f);
      if (ply.before.turn !== f.colour) bad.push(`${f.id}: the stated ply is not the fixture colour's`);
      if (d.direct(api, ply, ctxOf(ply.before, patch))) bad.push(`${f.id}: direct fires on a move that is not the power's own`);
      const off = d.off!(api, patch, ply.before)!;
      api.setRules(JSON.parse(JSON.stringify(off.rules)) as Partial<Rules>);
      const on = new Set(legalKeys(ply.legalBefore)), without = legalKeys(api.legalMoves(off.pos));
      const added = without.filter(k => !on.has(k)).length, removed = [...on].filter(k => !without.includes(k)).length;
      if (added !== x.added || removed !== x.removed) bad.push(`${f.id}: off adds ${added} and removes ${removed}, want ${x.added} and ${x.removed}`);
    }
    api.setRules();
    expect(bad).toEqual([]);
  }, 30_000);

  it('fires no hook and no power on a look-alike, both colours', () => {
    const bad: string[] = [];
    const cases = [
      ...HOOK_LOOKALIKES.flatMap(x => [x, { ...x, fixture: mirrorFixture(x.fixture) }]).map(x => ({ f: x.fixture, quiet: x.quiet.map(h => HOOK_DETECTORS[h]) })),
      ...POWER_LOOKALIKES.flatMap(x => [x, { ...x, fixture: mirrorFixture(x.fixture) }]).map(x => ({ f: x.fixture, quiet: x.quiet.map(p => POWER_DETECTORS[p]) })),
    ];
    for (const { f, quiet } of cases) {
      const { plies, patch, failures } = replay(f);
      bad.push(...failures);
      const ply = plies[f.ply];
      for (const d of quiet) {
        if (d.direct(api, ply, ctxOf(ply.before, patch))) bad.push(`${f.id}: ${d.item.id} fires`);
        if (d.hookMove?.(api, ply.before, ply.move)) bad.push(`${f.id}: ${d.item.id} hookMove fires`);
      }
    }
    api.setRules();
    expect(bad).toEqual([]);
  }, 30_000);

  it('builds every block in both colours: the move is legal and fires its item', () => {
    const bad: string[] = [];
    const blocks: Block[] = [];
    for (const colour of [0, 1] as const) {
      for (const h of Object.keys(HOOK_BLOCKS) as (keyof typeof HOOK_BLOCKS)[]) {
        const b = hookBlock(h, colour, { file: 3, rank: 2 });
        if (b) blocks.push(b); else bad.push(`hook ${h}: no block`);
      }
      for (const p of POWER_NAMES) for (const reading of ['product', 'lab'] as const) {
        const b = powerBlock(p, colour, { file: 3, rank: 2 }, reading);
        if (b) blocks.push(b); else if (reading === 'product' || p === 'March' || p === 'Leap') bad.push(`power ${p} ${reading}: no block`);
      }
    }
    for (const b of blocks) {
      const c = b.colour, pieces = [...b.pieces];
      if (!b.holdsKing.own) pieces.push({ sq: c === 0 ? 7 : 63, letter: c === 0 ? 'K' : 'k' });
      if (!b.holdsKing.enemy) pieces.push({ sq: c === 0 ? 62 : 6, letter: c === 0 ? 'k' : 'K' });
      const kings: [KingChoice | null, KingChoice | null] = [null, null];
      if (b.king) kings[c] = b.king;
      const hands: [CardName[], CardName[]] = [[], []];
      if (b.hand) hands[c] = b.hand;
      const mode: GameMode = b.king ? (b.hand ? 'both' : 'powers') : b.hand ? 'cards' : 'pieces';
      const patch = { ...api.gameConfig('play').rules(mode, kings, hands), ...b.lab };
      api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>);
      const fen = blockFen(pieces, c, b.field7);
      const before = api.fromFen(fen), legalBefore = api.legalMoves(before), move = findLegal(legalBefore, b.move);
      const name = `${b.item.factor} ${b.item.id} colour ${c}${b.lab ? ' lab' : ''} (${fen})`;
      if (!move) { bad.push(`${name}: the move is not legal`); continue; }
      const ply: Ply = { index: 0, before, move, after: api.makeMove(before, move), legalBefore };
      const d = b.item.factor === 'hook' ? HOOK_DETECTORS[b.item.id as keyof typeof HOOK_DETECTORS] : POWER_DETECTORS[b.item.id as PowerName];
      if (!d.direct(api, ply, ctxOf(before, patch))) bad.push(`${name}: direct is false`);
      for (const x of runInvariants(api, ply, { patch, legalAfter: api.legalMoves(ply.after) }, { level: 'full' })) bad.push(`${name}: ${x.id} ${x.message}`);
    }
    api.setRules();
    expect(bad).toEqual([]);
  }, 30_000);

  it('checks the set-up hooks on 500 drawn armies', () => {
    const rng = api.mulberry32(20261206);
    for (let i = 0; i < 500; i++) {
      const army = api.randomBackRank(rng);
      expect(setupHookHolds('onePerArmy', army)).toBe(true);
      expect(setupHookHolds('nextToKing', army)).toBe(true);
    }
    expect(setupHookHolds('nextToKing', 'GRRKNNBB')).toBe(false);
    expect(setupHookHolds('onePerArmy', 'SRSKNNBB')).toBe(false);
  });

  /** A seeded walk over `modes`; `onPly` sees each executed ply with the patch in force. */
  function randomWalk(seed: number, plies: number, modes: readonly GameMode[], onPly: (ply: Ply, patch: Partial<Rules>) => void): number {
    const rng = api.mulberry32(seed), cfg = api.gameConfig('play');
    const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rng() * xs.length)];
    let done = 0, game = 0;
    while (done < plies) {
      const mode = modes[game++ % modes.length];
      const kings = cfg.hasPowers(mode) ? [0, 1].map(() => ({ ...pick(cfg.kingChoices(mode)) })) as [KingChoice, KingChoice] : [null, null] as [null, null];
      const hand = cfg.hasCards(mode) ? cfg.dealHand(rng() < 0.5 ? cfg.canon.fairBand : cfg.canon.releasedDeal, { kings }, rng) : [];
      const patch = JSON.parse(JSON.stringify(cfg.rules(mode, kings, [hand, [...hand]]))) as Partial<Rules>;
      try { api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>); } catch { continue; }
      let pos = api.startPosition(cfg.drawArmy(rng)), legal = api.legalMoves(pos);
      for (let n = 0; n < 80 && done < plies && legal.length && api.status(pos, () => legal) === 'playing'; n++) {
        const marked = legal.filter(m => m.power || m.captures.length || m.swap || m.shove || m.promo || m.pass || m.drop);
        const move = marked.length && rng() < 0.6 ? pick(marked) : pick(legal);
        const after = api.makeMove(pos, move);
        onPly({ index: done, before: pos, move, after, legalBefore: legal }, patch);
        pos = after;
        legal = api.legalMoves(pos);
        done++;
      }
    }
    api.setRules();
    return done;
  }

  it('fires no detector of an absent item on a 3,000-ply pieces-mode walk', () => {
    // A hook needs its piece on the board before the ply: the mover's for a move hook, either side's
    // for a restriction. No hand holds a Morph, so onePerArmy never fires; nextToKing never acts in
    // play; no king holds a power.
    const need: Partial<Record<(typeof HOOKS)[number], { type: 'A' | 'M' | 'S' | 'O' | 'L' | 'G' | 'C' | 'V' | 'T'; mover: boolean }>> = {
      shot: { type: 'A', mover: true }, swap: { type: 'M', mover: true }, kingSwap: { type: 'M', mover: true }, chain: { type: 'S', mover: true },
      shove: { type: 'O', mover: true }, jumpsFriends: { type: 'L', mover: true }, selfRemove: { type: 'L', mover: true }, noKingCapture: { type: 'L', mover: false },
      immune: { type: 'G', mover: false }, noCapture: { type: 'G', mover: false }, lob: { type: 'C', mover: true }, afterCaptureStep: { type: 'V', mover: true },
      zoneMode: { type: 'T', mover: true },
    };
    const never = new Set<string>(['onePerArmy', 'nextToKing', ...POWER_NAMES]);
    const bad: Record<string, number> = {}, present: Record<string, number> = {};
    const n = randomWalk(20261206, 3000, ['pieces'], (ply, patch) => {
      const holds = (t: string, mover: boolean) => ply.before.board.some(p => p !== 0 && api.typeOf(p) === api.LETTERS.indexOf(t) && (!mover || api.colorOf(p) === ply.before.turn));
      const detectors: Detector[] = [...HOOKS.map(h => HOOK_DETECTORS[h]), ...POWER_NAMES.map(p => POWER_DETECTORS[p])];
      for (const d of detectors) {
        if (!d.direct(api, ply, ctxOf(ply.before, patch))) continue;
        present[d.item.id] = (present[d.item.id] ?? 0) + 1;
        const req = need[d.item.id as keyof typeof need];
        if (never.has(d.item.id) || (req && !holds(req.type, req.mover))) bad[d.item.id] = (bad[d.item.id] ?? 0) + 1;
      }
    });
    expect(n).toBe(3000);
    expect(bad).toEqual({});
    // The walk reaches the army's own hooks: the detectors are not dead.
    for (const h of ['royal', 'shot', 'swap', 'shove', 'noCapture', 'immune'] as const) expect(present[h] ?? 0).toBeGreaterThan(0);
  }, 60_000);

  it('fires a power detector only for a power that a king holds, and a tagged one only without a hand, on a 1,200-ply product walk', () => {
    const bad: string[] = [];
    randomWalk(20261207, 1200, ['powers', 'cards', 'both'], (ply, patch) => {
      for (const p of POWER_NAMES) {
        if (!POWER_DETECTORS[p].direct(api, ply, ctxOf(ply.before, patch))) continue;
        const holders = [0, 1].filter(c => patch.kings?.[c]?.power === p);
        if (!holders.length) bad.push(`${p} fires with no holder at ply ${ply.index}`);
        if (ply.move.power && ['freeze', 'ward', 'strike', 'haste', 'flight', 'sacrifice'].includes(ply.move.power) && api.handOf(ply.before.turn).length && api.TAG_POWER[ply.move.power] === p)
          bad.push(`${p} fires on a card move at ply ${ply.index}`);
      }
    });
    expect(bad).toEqual([]);
  }, 60_000);
});
