import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENTLE_PROFILE } from '../../../ai/feel';
import { FIRST_DEAL } from '../../../first-deal';
import { Game } from '../../../game';
import { mulberry32 } from '../../../gauntlet/rng';
import type { KingName } from '../../../rules/engine';
import { gameBotOptions } from '../tempers-on';
import { beginBot, botOf, keepBot, MATCH_NOW } from '../bot-switch';
import { noteSecondTry } from '../progress';
import { rulesOf } from '../saved';
import { easeOf, easeOfMatch, easeOn, easeWords, easeWordsOf, noteLoss } from './ease';
import { CROWNS_KEY, endRival, lossesTo, ROAD } from './road';

const storage = () => { const items = new Map<string, string>(); return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => void items.delete(k) }; };
let store: ReturnType<typeof storage>;
beforeEach(() => { store = storage(); vi.stubGlobal('localStorage', store); vi.stubGlobal('sessionStorage', storage()); vi.stubGlobal('location', { search: '?ease=1' }); });
afterEach(() => vi.unstubAllGlobals());
const kings = (king: KingName) => [{ king: 'Spirit', power: 'HolyLight' }, ROAD.find(k => k.king === king)!] as const;
const match = (king: KingName = 'Mud', back: string | undefined = FIRST_DEAL, hands: string[][] = [[], []]) => new Game(back, rulesOf(hands[0].length ? 'both' : 'powers', [...kings(king)] as never, hands as never));
const lose = (n: number, king: KingName = 'Mud', from = 0) => { for (let i = 0; i < n; i++) noteLoss(match(king), 1, 'casual', from + i + 1); };

describe('when he plays easier', () => {
  it('after two losses in a row to him, more after three, and the page says it', () => {
    lose(1); expect(easeOf('Mud', 'casual')).toBeUndefined(); expect(easeWords('Mud', 'casual')).toBe('');
    lose(1, 'Mud', 1); expect(easeOf('Mud', 'casual')).toBe('ease2'); expect(easeWords('Mud', 'casual')).toBe('The Earth King plays easier now.');
    lose(1, 'Mud', 2); expect(easeOf('Mud', 'casual')).toBe('ease3'); lose(4, 'Mud', 3); expect(easeOf('Mud', 'casual')).toBe('ease3');
    expect(easeOf('Frost', 'casual')).toBeUndefined(); // each king has his own count
  });
  it('ends when you win his crown, for good', () => {
    lose(3); endRival(ROAD[0], true, 9);
    expect(easeOf('Mud', 'casual')).toBeUndefined(); expect(easeWords('Mud', 'casual')).toBe('');
    lose(3, 'Mud', 10); expect(lossesTo('Mud')).toBe(0);
  });
  it('counts one match once, and a lost match against a king who keeps his crown does not end it', () => {
    noteLoss(match(), 1, 'casual', 5); noteLoss(match(), 1, 'casual', 5); expect(lossesTo('Mud')).toBe(1);
    noteLoss(match(), 1, 'casual', 6); endRival(ROAD[0], false, 6); expect(lossesTo('Mud')).toBe(2);
  });
  it('is only for Friendly with powers: not for a stronger level, cards, a short battle, or a match after Retry move', () => {
    const cards = match('Mud', FIRST_DEAL, [['Firewall'], ['Freeze']]); expect(cards.rules.hands).toEqual([['Firewall'], ['Freeze']]);
    noteLoss(match(), 1, 'clever', 1); noteLoss(cards, 1, 'casual', 2); const battle = match(); battle.backRank = ''; noteLoss(battle, 1, 'casual', 3);
    const again = match(); for (let i = 0; i < 2; i++) again.play(again.legal[0]);
    noteSecondTry(again.history.slice(0, 1).map(h => h.lan)); noteLoss(again, 1, 'casual', 4);
    expect(lossesTo('Mud')).toBe(0);
    lose(2); expect(easeOf('Mud', 'clever')).toBeUndefined(); expect(easeOf('Mud', 'club')).toBeUndefined();
    expect(easeOfMatch(match(), 1, 'casual')).toBe('ease2'); expect(easeOfMatch(cards, 1, 'casual')).toBeUndefined();
    expect(easeWordsOf(match('Frost'), 1, 'casual')).toBe('');
  });
  it('is off without its switch, and then nothing is counted', () => {
    for (const search of ['', '?ease=0', '?ease=1&crowns=0']) { vi.stubGlobal('sessionStorage', storage()); vi.stubGlobal('location', { search }); expect(easeOn()).toBe(false); lose(3); }
    expect(store.items.get(CROWNS_KEY)).toBeUndefined();
  });
  it('a damaged save counts nothing', () => {
    for (const lost of [7, { Mud: 3 }, { Mud: { times: -1, at: 1 } }, { Mud: { times: 'x', at: 1 } }, { Nobody: { times: 3, at: 1 } }]) { store.setItem(CROWNS_KEY, JSON.stringify({ won: [], lost })); expect(lossesTo('Mud')).toBe(0); }
  });
});

describe('how he plays then', () => {
  /** Any play will do: a fixed roll picks each move. */
  const walk = (each: (game: Game) => void, game = match()) => { const random = mulberry32(3); while (game.status === 'playing' && game.history.length < 80) { if (game.pos.turn === 1) each(game); game.play(game.legal[Math.floor(random() * game.legal.length)]); } };
  it('looks away on some turns after two losses and on every turn after three; never sees more than Friendly does', () => {
    const away = { ease2: 0, ease3: 0 }; let turns = 0;
    walk(game => {
      beginBot(game, false); const usual = gameBotOptions(game, 'beginner'); if (!usual.candidates) return; turns++;
      for (const ease of ['ease2', 'ease3'] as const) {
        beginBot(game, false, ease); const plan = gameBotOptions(game, 'beginner'), seen = usual.rootMoves ?? game.legal;
        expect(plan).toEqual(gameBotOptions(game, 'beginner')); // the same after a reload
        expect((plan.rootMoves ?? game.legal).every(m => seen.includes(m))).toBe(true); expect((plan.rootMoves ?? game.legal).length).toBeGreaterThan(0);
        expect(plan.candidates!.margin).toBeGreaterThanOrEqual(usual.candidates.margin ?? 0);
        // He looks away on this turn: he sees fewer moves, or he may slip where Friendly is careful.
        if (JSON.stringify([plan.rootMoves, plan.candidates]) !== JSON.stringify([usual.rootMoves, usual.candidates])) away[ease]++;
        expect(plan.candidates).toEqual(ease === 'ease3' ? { ...usual.candidates, gentle: true, margin: Math.max(usual.candidates.margin ?? 0, GENTLE_PROFILE.slipMax) } : expect.anything());
      }
    });
    expect(turns).toBeGreaterThan(20); expect(away.ease2).toBeGreaterThan(0); expect(away.ease3).toBeGreaterThan(away.ease2); // on some turns three looks see all that one saw
  });
  it('a match keeps its step through a save, and Focused and Fierce never change', () => {
    const game = match(); beginBot(game, false, 'ease2'); const saved = JSON.parse(JSON.stringify(botOf(game))); expect(saved).toEqual([...MATCH_NOW, 'ease2']);
    const back = match(); keepBot(back, saved); expect(gameBotOptions(back, 'beginner')).toEqual(gameBotOptions(game, 'beginner'));
    const usual = match(); beginBot(usual, false);
    for (const skill of ['casual', 'club'] as const) expect(gameBotOptions(game, skill)).toEqual(gameBotOptions(usual, skill));
  });
});
