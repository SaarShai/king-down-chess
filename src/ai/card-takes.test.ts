// The card takes of the search (`SearchOptions.cardTakes`): one switch, two trees. Off is the tree of
// before the card takes; on lists sound card takes past the power gate and at the search horizon.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { POWERS_BALANCED, legalMoves, setRules } from '../rules/engine';
import { fromFen, toLan } from '../rules/setup';
import { setEvaluator } from './eval';
import { HOLD_DEFAULT, horizonScore, powerHoldState, probeRootScore, quiesceScore, resetSearchState, search, setPowerHold } from './search';

const MID = '1sakg1l1/1p1pppq1/3b4/r1p3p1/p1PPB1Pp/4P2P/PP1GQP2/RSAKL3 w - - 0 13';
// After Ad6-e5 White wins material with a Burn three plies on (search-quickwins.test.ts).
const BURN = '1kb2b1s/ppnp1app/2papo2/6p1/4A3/1N1BP1O1/1PPPA1PP/1KB4S b - - 1 13 u0.3/mb8ba/f/lPP';
const cards = (hand: string[]) => ({ ...POWERS_BALANCED, kings: [null, null], hands: [hand, [...hand]] }) as Parameters<typeof setRules>[0];

afterEach(() => {
  setPowerHold();
  setRules();
  resetSearchState();
});

describe('the card-takes switch', () => {
  it('keeps the same tree in a pieces position', () => {
    setRules();
    setEvaluator('residual');
    const pos = fromFen(MID);
    resetSearchState();
    const off = search(pos, { maxDepth: 4 });
    resetSearchState();
    const on = search(pos, { maxDepth: 4, cardTakes: true });
    expect([toLan(pos, on.move!), on.score, on.nodes, on.charged]).toEqual([toLan(pos, off.move!), off.score, off.nodes, off.charged]);
  });

  it('keeps the same tree in a powers position with a King power that takes', () => {
    for (const king of [{ king: 'Mud', power: 'Leap' }, { king: 'Flame', power: 'Strike' }] as const) {
      setRules({ ...POWERS_BALANCED, kings: [king, king], hands: [[], []] } as Parameters<typeof setRules>[0]);
      setEvaluator('residual');
      const pos = fromFen(MID);
      resetSearchState();
      const off = search(pos, { maxDepth: 4 });
      resetSearchState();
      const on = search(pos, { maxDepth: 4, cardTakes: true });
      expect([king.power, toLan(pos, on.move!), on.score, on.nodes, on.charged]).toEqual([king.power, toLan(pos, off.move!), off.score, off.nodes, off.charged]);
    }
  });

  it('sees a card take past ply 2 only when it is on', () => {
    setRules(cards(['Firewall', 'Salvation', 'Strike', 'Burn']));
    setEvaluator('residual');
    const pos = fromFen(BURN);
    const move = legalMoves(pos).find(m => toLan(pos, m) === 'Ad6-e5')!;
    resetSearchState();
    const open = probeRootScore(pos, move, 4, { powerPlies: 99 });
    resetSearchState();
    const off = probeRootScore(pos, move, 4);
    resetSearchState();
    const on = probeRootScore(pos, move, 4, { cardTakes: true });
    // The open gate sees the Burn. On sees it too; off does not.
    expect(Math.abs(on - open)).toBeLessThanOrEqual(30);
    expect(off - open).toBeGreaterThan(60);
    // The whole tree differs too.
    resetSearchState();
    const treeOff = search(pos, { maxDepth: 4 });
    resetSearchState();
    const treeOn = search(pos, { maxDepth: 4, cardTakes: true });
    expect(treeOn.nodes).not.toBe(treeOff.nodes);
  });

  it('the capture search takes with a card only when it is on', () => {
    setRules(cards(['Burn', 'Mimic', 'Strike', 'Vault']));
    const pos = fromFen('rqm1kbm1/1p1pppp1/pp4np/3o4/8/PPM2PNP/2PPOPP1/R2QKBM1 w - - 1 11');
    expect(horizonScore(pos) - quiesceScore(pos)).toBeGreaterThan(200);
  });

  it('keeps the tables of the two settings apart', () => {
    setRules(cards(['Burn']));
    setEvaluator('residual');
    // Seeing Burn past the power gate changes Black's choice on this four-piece board.
    const pos = fromFen('7k/8/3a4/8/8/3B4/8/K7 b - - 0 13');
    const on = () => search(pos, { maxDepth: 4, cardTakes: true });
    const off = () => search(pos, { maxDepth: 4 });
    resetSearchState();
    const coldOn = on();
    resetSearchState();
    const coldOff = off();
    expect([coldOn.move, coldOn.score]).not.toEqual([coldOff.move, coldOff.score]);
    const result = ({ move, score, nodes }: ReturnType<typeof search>) => [move, score, nodes];
    expect(result(on())).toEqual(result(coldOn));
    expect(on().nodes).toBeLessThan(coldOn.nodes);
    resetSearchState();
    on();
    expect(result(off())).toEqual(result(coldOff));
    expect(off().nodes).toBeLessThan(coldOff.nodes);
  });

  // A source check: the match worker answers with a move only, so a test cannot read its switch.
  it('stays off on the match surface, whose evaluator the gate did not measure', () => {
    for (const file of ['src/match/search-worker.ts', 'src/sim/study-decision.ts']) expect(readFileSync(file, 'utf8'), file).toMatch(/matchSearchOptions\(plan\)/);
  });

  it('echoes the switch in the budget of the result', () => {
    setRules(cards(['Firewall', 'Salvation', 'Strike', 'Burn']));
    const pos = fromFen(BURN);
    for (const cardTakes of [undefined, false, true]) {
      resetSearchState();
      const res = search(pos, { maxDepth: 1, multiPv: 2, cardTakes });
      expect(res.alternatives!.every(a => a.budget.cardTakes === !!cardTakes)).toBe(true);
      expect(res.cardTakes).toBe(cardTakes || undefined);
      // A search with candidates (each Fierce action) names the switch too.
      resetSearchState();
      const picked = search(pos, { maxDepth: 2, cardTakes, candidates: { k: 6, margin: 75, skill: 'club', seed: 7 } });
      expect(picked.cardTakes).toBe(cardTakes || undefined);
    }
  });
});

describe('powerHoldState', () => {
  it('shows a setPowerHold override and keeps it across setRules and resetSearchState', () => {
    expect(powerHoldState()[0].values.Burn).toBe(HOLD_DEFAULT.Burn);
    setPowerHold({ Burn: 45, salvationShare: 0.25 }, [{ SkyLift: 70 }, undefined]);
    const read = () => powerHoldState().map(h => [h.values.Burn, h.values.SkyLift, h.sacrificeShare, h.salvationShare]);
    const want = [[45, 70, 0.5, 0.25], [45, HOLD_DEFAULT.SkyLift, 0.5, 0.25]];
    expect(read()).toEqual(want);
    setRules(cards(['Burn', 'SkyLift', 'Control', 'Firewall']));
    resetSearchState();
    expect(read()).toEqual(want);
    // A search does not change it, and the copy is read-only.
    search(fromFen(BURN), { maxDepth: 1 });
    expect(read()).toEqual(want);
    expect(Object.isFrozen(powerHoldState()[0].values)).toBe(true);
    setPowerHold();
    expect(read()).toEqual([[HOLD_DEFAULT.Burn, HOLD_DEFAULT.SkyLift, 0.5, 0.5], [HOLD_DEFAULT.Burn, HOLD_DEFAULT.SkyLift, 0.5, 0.5]]);
  });
});
