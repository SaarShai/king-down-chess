import { describe, expect, it } from 'vitest';
import { RULES, setRules } from '../rules/rules';
import { fromFen, toFen } from '../rules/setup';
import { DEAL_CARDS } from './cards';
import { applyOption, pieceValue } from './draft';
import { battleRules, buildBattleGame } from './encounters';
import { DAILY_EPOCH, addDays, fnv1a, mulberry32 } from './rng';
import { applyDraft, createDailyRun, pickStarter, resolveBattle } from './run';
import type { CardName, DraftOption, GauntletRunState } from './types';

const DAYS = 10_000;

/** The army and hand rules, written again here apart from the code under test. */
function warbandBreak(back: string, hand: readonly CardName[]): string | null {
  if (!/^[QRBNALGMSOK]{8}$/.test(back)) return 'letters';
  const at = (ch: string): number[] => [...back].flatMap((c, i) => (c === ch ? [i] : []));
  const k = at('K'), g = at('G'), b = at('B');
  if (k.length !== 1) return 'king';
  if (g.length > 1) return 'guard count';
  if (g.length === 1 && Math.abs(g[0] - k[0]) !== 1) return 'guard not next to the king';
  if (at('S').length > 1) return 'beast count';
  if (b.length > 2 || (b.length === 2 && (b[0] + b[1]) % 2 === 0)) return 'bishops';
  if (hand.length > 4) return 'hand size';
  if (new Set(hand).size !== hand.length) return 'duplicate card';
  if (hand.some(c => !DEAL_CARDS.includes(c))) return 'not fair band';
  if (hand.includes('Vault') && !/[RBQ]/.test(back)) return 'dead Hop';
  return null;
}

function optionBreak(s: GauntletRunState, o: DraftOption): string | null {
  const before = { back: s.playerBack, king: s.playerKing, hand: s.playerHand };
  let after;
  try { after = applyOption(before, o); } catch (e) { return `throws ${(e as Error).message}`; }
  const queens = (x: string): number => x.split('Q').length - 1;
  if (queens(after.back) < queens(before.back)) return 'queen downgrade';
  if (o.kind === 'piece' && pieceValue(o.newPiece!) <= pieceValue(o.oldPiece!)) return 'piece downgrade';
  if (o.kind === 'card' && s.playerHand.includes(o.card!)) return 'duplicate card offered';
  if (o.card === 'Vault' && !/[RBQ]/.test(after.back)) return 'dead Hop offered';
  return warbandBreak(after.back, after.hand);
}

interface Tally { battles: number; tries: number; badFens: number; setRulesThrows: number; breaks: string[]; fingerprint: number; ruleSets: number; fens: number }

/** Play every Daily run of `days` days: every battle won, about 1 in 8 after a lost or drawn try. */
function fuzz(days: number, stride = 1): Tally {
  const fens = new Map<string, boolean>(), rules = new Map<string, boolean>();
  const t: Tally = { battles: 0, tries: 0, badFens: 0, setRulesThrows: 0, breaks: [], fingerprint: 0, ruleSets: 0, fens: 0 };
  const prior = { ...RULES };
  let print = '';
  try {
    for (let d = 0; d < days; d += stride) {
      const rng = mulberry32(d);
      let s = pickStarter(createDailyRun(addDays(DAILY_EPOCH, d)), 0);
      const fault = warbandBreak(s.playerBack, s.playerHand);
      if (fault) t.breaks.push(`day ${d} starter: ${fault}`);
      while (s.status === 'playing') {
        t.tries++;
        const battle = s.battles[s.battleIndex], fen = s.activeStartFen!;
        // The FEN reads and writes back the same; the same text always gives the same answer.
        if (!fens.has(fen)) {
          let ok = false;
          try { ok = toFen(fromFen(fen)) === fen && fen.split(' ')[0].split('/').length === 8; } catch { ok = false; }
          fens.set(fen, ok);
        }
        if (!fens.get(fen)) t.badFens++;
        // setRules takes the battle rules; its answer depends only on the rules, so one check per set.
        const r = battleRules(s, battle), key = JSON.stringify([r.kings, r.hands]);
        if (!rules.has(key)) {
          let ok = true;
          try { setRules(r); } catch { ok = false; }
          rules.set(key, ok);
        }
        if (!rules.get(key)) t.setRulesThrows++;
        const retry = s.hearts === s.maxHearts && rng() < 0.125;
        s = resolveBattle(s, retry ? (rng() < 0.5 ? 'loss' : 'draw') : 'win', 20 + (d % 40), d % 7);
        if (retry) { if (s.status !== 'playing' || s.hearts !== 1) t.breaks.push(`day ${d}: a retry did not keep the battle`); continue; }
        t.battles++;
        if (s.status === 'drafting') {
          const draft = s.pendingDraft!;
          if (draft.length !== 3 || new Set(draft.map(o => o.id)).size !== 3) t.breaks.push(`day ${d}: draft of ${draft.length}`);
          for (const o of draft) { const b = optionBreak(s, o); if (b) t.breaks.push(`day ${d} ${o.id}: ${b}`); }
          s = applyDraft(s, draft[Math.floor(rng() * draft.length)].id);
          const after = warbandBreak(s.playerBack, s.playerHand);
          if (after) t.breaks.push(`day ${d} after draft: ${after}`);
        }
      }
      if (s.status !== 'won') t.breaks.push(`day ${d}: ended ${s.status}`);
      print = `${print.length > 4096 ? fnv1a(print) : print}|${s.playerBack}${s.playerKing.power}${s.playerHand.join('')}${s.outcomes.join('')}${s.battles.map(b => b.archetype + (b.bossKing?.power ?? '')).join('')}`;
    }
  } finally { Object.assign(RULES, prior); }
  t.fingerprint = fnv1a(print);
  t.ruleSets = rules.size;
  t.fens = fens.size;
  return t;
}

describe('gauntlet fuzz', () => {
  it('plays 10,000 Daily days (50,000 battles) with no fault, inside the time budget', () => {
    const t0 = performance.now();
    const t = fuzz(DAYS);
    const ms = performance.now() - t0;
    expect(t.battles).toBe(DAYS * 5);
    expect(t.tries).toBeGreaterThan(DAYS * 5);
    expect(t.badFens).toBe(0);
    expect(t.setRulesThrows).toBe(0);
    expect(t.breaks.slice(0, 10)).toEqual([]);
    expect(t.ruleSets).toBeGreaterThan(100);
    expect(ms).toBeLessThan(20000);
  }, 25_000);

  it('gives the same runs from the same days: 100% seed determinism', () => {
    const a = fuzz(DAYS, 7), b = fuzz(DAYS, 7);
    expect(b.fingerprint).toBe(a.fingerprint);
    for (let d = 0; d < DAYS; d += 97) {
      const key = addDays(DAILY_EPOCH, d);
      expect(createDailyRun(key)).toEqual(createDailyRun(key));
      let x = pickStarter(createDailyRun(key), 0), y = pickStarter(createDailyRun(key), 0);
      while (x.status === 'drafting' || x.status === 'playing') {
        x = x.status === 'playing' ? resolveBattle(x, 'win', 9) : applyDraft(x, x.pendingDraft![2].id);
        y = y.status === 'playing' ? resolveBattle(y, 'win', 9) : applyDraft(y, y.pendingDraft![2].id);
        expect(y).toEqual(x);
      }
    }
  });

  it('builds a real game for a spread of fuzzed battles: legal moves, playing, rules kept apart', () => {
    const before = JSON.stringify(RULES);
    for (let d = 0; d < DAYS; d += 211) {
      let s = pickStarter(createDailyRun(addDays(DAILY_EPOCH, d)), 0);
      while (s.status === 'playing') {
        const { game, startFen } = buildBattleGame(s);
        expect(startFen).toBe(s.activeStartFen);
        expect(game.status).toBe('playing');
        expect(game.legal.length).toBeGreaterThan(0);
        s = resolveBattle(s, 'win', 1);
        if (s.status === 'drafting') s = applyDraft(s, s.pendingDraft![d % 3].id);
      }
    }
    expect(JSON.stringify(RULES)).toBe(before);
  });
});
