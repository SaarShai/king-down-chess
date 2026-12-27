/**
 * KDGN text and the replay code: random full games of every game type round-trip exactly (final FEN, every
 * position on the way, the legal moves, the status, the rules), and hostile text or codes give a typed error only.
 */
import { describe, expect, it } from 'vitest';
import { stampedReplay } from '../../tools/fixtures/stamped-replay';
import { Game } from '../game';
import { RELEASED_CARDS } from '../content/cards';
import haste from '../match/fixtures/legacy-haste.json';
import { mulberry32 } from '../sim/rng';
import { ALL_CARDS, KINGS, POWERS_BALANCED, RULES_2017, type CardName, type KingChoice, type KingName, type PowerName, type Rules } from './rules';
import { toFen } from './setup';
import {
  TranscriptError, decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript, type TranscriptData,
} from './transcript';

const URL_SAFE = /^[A-Za-z0-9_-]+$/;

// `haste.code` hashes the FEN without `p<N>` (archived engine `1dce4e85`); the second code hashes the full FEN.
it.each([haste.code, 'AQEIUk5CUUtCTlIAAAEDAQMCBQBIFTs'])('reads the Haste v1 code %s', code => {
  const data = decodeReplayCode(code);
  expect(data.moves).toEqual(haste.actions);
  const game = replayTranscript(data);
  expect(game.pos.ply).toBe(2);
  expect(toFen(game.pos)).toBe(haste.fens[1].replace('u1.0', 'p2/u1.0'));
  expect(game.rules.beastChainMax).toBe(0);
  expect(encodeReplayCode(game)).toBe(stampedReplay(haste.code, game));
});
const POWERS: KingChoice[] = (Object.keys(KINGS) as KingName[]).flatMap(king => KINGS[king].map(power => ({ king, power })));
/** The always-on powers under the balanced rules: the only kings that card mode allows. */
const ALWAYS_ON: PowerName[] = ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March'];

type Rng = () => number;
const pick = <T>(r: Rng, list: readonly T[]): T => list[Math.floor(r() * list.length)];
const deal = (r: Rng, n: number): CardName[] => {
  // Preserve the seeded November corpus when new trial cards are appended.
  // The directed pass below still visits every card, including both trials.
  const pool = ALL_CARDS.slice(0, ALL_CARDS.indexOf('MorphS') + 1), out: CardName[] = [];
  while (out.length < n) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
};
const legalLans = (g: Game): string[] => g.legal.map(m => g.context.toLan(g.pos, m)).sort();

/** Play until the game ends or `plies` plies; captures, power moves and cards are preferred, so games end and cards are used. */
function playOut(game: Game, r: Rng, plies: number, played?: Set<string>): Game {
  while (game.status === 'playing' && game.history.length < plies) {
    const legal = game.legal;
    let pool = legal;
    const powers = legal.filter(m => m.power), captures = legal.filter(m => m.captures.length);
    if (powers.length && r() < 0.35) pool = powers;
    else if (captures.length && r() < 0.6) pool = captures;
    const m = pick(r, pool);
    if (m.power && played) played.add(m.via ? `via:${m.via}` : m.power);
    game.play(m);
  }
  return game;
}

/** A Daily Gauntlet start: each side fields a different army (an asymmetric FEN). */
function gauntletFen(r: Rng, rules: Partial<Rules>): string {
  const probe = new Game('RNBQKBNR', rules), back = () => probe.context.randomBackRank(r);
  const white = toFen(probe.context.startPosition(back())).split(' '), black = toFen(probe.context.startPosition(back())).split(' ');
  const rows = [...black[0].split('/').slice(0, 4), ...white[0].split('/').slice(4)];
  return [rows.join('/'), ...white.slice(1)].join(' ');
}

interface Case { name: string; rules: Partial<Rules>; fen?: string; back?: string; plies: number }

function cases(): Case[] {
  const r = mulberry32(20261129), out: Case[] = [];
  const pieces = { kings: [null, null], hands: [[], []] } as Partial<Rules>;
  for (let i = 0; i < 14; i++) out.push({ name: `pieces ${i}`, rules: pieces, plies: 60 + (i % 4) * 40 });
  for (let i = 0; i < 14; i++) out.push({ name: `powers ${i}`, rules: { ...POWERS_BALANCED, kings: [pick(r, POWERS), pick(r, POWERS)] }, plies: 80 + (i % 3) * 40 });
  for (let i = 0; i < 14; i++) {
    const hands: Rules['hands'] = [deal(r, 3 + (i % 4)), deal(r, 3 + ((i + 1) % 4))];
    const piles: Rules['piles'] = i % 3 === 0 ? [['Haste', 'Freeze'], ['Strike']] : [[], []];
    out.push({ name: `cards ${i}`, rules: { ...POWERS_BALANCED, hands, piles }, plies: 80 + (i % 3) * 30 });
  }
  for (let i = 0; i < 6; i++) {
    const king = (): KingChoice => { const power = pick(r, ALWAYS_ON); return { king: (Object.keys(KINGS) as KingName[]).find(k => KINGS[k].includes(power))!, power }; };
    out.push({ name: `powers and cards ${i}`, rules: { ...POWERS_BALANCED, kings: [king(), king()], hands: [deal(r, 4), deal(r, 4)] }, plies: 100 });
  }
  for (let i = 0; i < 8; i++) {
    const rules: Partial<Rules> = i % 2 ? { ...POWERS_BALANCED, kings: [pick(r, POWERS), pick(r, POWERS)] } : { ...POWERS_BALANCED, hands: [deal(r, 4), deal(r, 4)] };
    out.push({ name: `gauntlet ${i}`, rules, fen: gauntletFen(r, rules), plies: 90 });
  }
  // Lab rule sets: each needs a `Rules` tag, so the text and the code must carry rules outside the product.
  out.push({ name: 'lab 2017 rules', rules: RULES_2017, plies: 80 });
  out.push({ name: 'lab double first turn', rules: { secondPlayerDoubleFirstTurn: true, kings: [pick(r, POWERS), null] }, plies: 80 });
  out.push({ name: 'lab guard reserve', rules: { guardReserve: 'rank1' }, plies: 80 });
  out.push({ name: 'lab classic chess', rules: { classicChess: true }, back: 'RNBQKBNR', plies: 120 });
  out.push({ name: 'lab cards from move 3', rules: { ...POWERS_BALANCED, hands: [['Haste', 'Rage', 'Mirror'], ['Rally', 'Freeze', 'MirrorB']], fromMove: { Haste: 3 }, markTurns: 2 }, plies: 80 });
  out.push({ name: 'lab Ogre push', rules: { ogreMode: 'push', ogreHop: true }, back: 'ROSLKGAO', plies: 80 });
  out.push({ name: 'endgame FEN', rules: { ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'Leap' }, { king: 'Frost', power: 'Freeze' }] }, fen: '7k/8/8/2p5/2Pp4/2A5/8/K7 w - - 0 1', plies: 80 });
  out.push({ name: 'lab Leap king beside a hand', rules: { ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'Leap' }, null], hands: [['Haste', 'Leap', 'Flight'], ['Freeze']], leapUses: 0 }, plies: 60 });
  return out;
}

function build(c: Case, seed: number, played?: Set<string>): Game {
  const r = mulberry32(seed);
  const game = new Game(c.back ?? new Game('RNBQKBNR', c.rules).context.randomBackRank(r), c.rules);
  if (c.fen) game.load(game.context.fromFen(c.fen));
  return playOut(game, r, c.plies, played);
}

function expectSame(a: Game, b: Game): void {
  expect(b.history.length).toBe(a.history.length);
  a.history.forEach((h, i) => expect(toFen(b.history[i].pos), `ply ${i + 1}`).toBe(toFen(h.pos)));
  expect(b.history.map(h => h.lan)).toEqual(a.history.map(h => h.lan));
  expect(toFen(b.pos)).toBe(toFen(a.pos));
  expect(b.status).toBe(a.status);
  expect(legalLans(b)).toEqual(legalLans(a));
  expect(b.backRank).toBe(a.backRank);
  expect(b.rules).toEqual(a.rules);
}

/** Only a `TranscriptError` may leave the module. */
function clean(fn: () => unknown): 'ok' | TranscriptError {
  try { fn(); return 'ok'; } catch (e) {
    if (e instanceof TranscriptError) return e;
    throw new Error(`not a TranscriptError: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  }
}

const ALL = cases();
const played = new Set<string>();
const games = ALL.map((c, i) => ({ c, game: build(c, 1000 + i, played) }));

describe('KDGN round trip', () => {
  it('has 50+ games of every type, and many of them finish', () => {
    expect(games.length).toBeGreaterThanOrEqual(50);
    const ended = games.filter(g => g.game.status !== 'playing').length;
    expect(ended).toBeGreaterThanOrEqual(3);
  });

  it.each(games.map(g => [g.c.name, g] as const))('%s: text and code rebuild the exact game', (_name, { game }) => {
    expect(() => formatTranscript(game), 'the encoder writes the game').not.toThrow();
    const text = formatTranscript(game);
    const data = parseTranscript(text);
    expectSame(game, replayTranscript(data));
    expect(formatTranscript(data)).toBe(text);

    const code = encodeReplayCode(game);
    expect(code).toMatch(URL_SAFE);
    const back = decodeReplayCode(code);
    expect(back.moves).toEqual(data.moves);
    expect(back.startFen).toBe(data.startFen);
    expect(back.result).toBe(data.result);
    expectSame(game, replayTranscript(back));
    expect(encodeReplayCode(back)).toBe(code);
  });

  it('plays the power moves and cards of the engine, every released card included', () => {
    const tags = new Set(played);
    // Directed games: each card in both hands, card moves preferred, so a card that is rare at random is played too.
    ALL_CARDS.forEach((card, i) => {
      const hands: Rules['hands'] = [[card, 'Freeze', 'Haste'], [card, 'Strike', 'Mirror']];
      const c: Case = { name: card, rules: { ...POWERS_BALANCED, hands, piles: [['Flight'], ['Leap']] }, plies: 24 };
      const r = mulberry32(5000 + i), game = new Game(new Game('RNBQKBNR', c.rules).context.randomBackRank(r), c.rules);
      while (game.status === 'playing' && game.history.length < c.plies) {
        const own = game.legal.filter(m => m.power), m = own.length && r() < 0.8 ? pick(r, own) : pick(r, game.legal);
        if (m.power) tags.add(m.via ? `via:${m.via}` : m.power);
        game.play(m);
      }
      expectSame(game, replayTranscript(parseTranscript(formatTranscript(game))));
      expectSame(game, replayTranscript(decodeReplayCode(encodeReplayCode(game))));
    });
    const released = ['freeze', 'ward', 'strike', 'haste', 'flight', 'sacrifice', 'march', 'leap', 'salvation', 'firewall', 'quake', 'burn', 'firestarter', 'control', 'rally', 'morphp', 'mimic', 'vault', 'curse', 'skylift', 'via:mirrorb'];
    expect(RELEASED_CARDS.length).toBe(21);
    expect(released.filter(t => !tags.has(t))).toEqual([]);
    expect(tags.size).toBeGreaterThanOrEqual(30);
  }, 120_000);

  it('keeps a typical 40-move game code short', () => {
    const long = games.filter(g => g.game.history.length >= 80 && !g.c.name.startsWith('lab'));
    expect(long.length).toBeGreaterThan(10);
    // One game of each kind: pieces, powers, cards, powers and cards, a Gauntlet start.
    const kinds = ['pieces', 'powers', 'cards', 'powers and cards', 'gauntlet'].flatMap(k => long.filter(g => g.c.name.startsWith(k + ' ')).slice(0, 1));
    expect(kinds.length).toBeGreaterThanOrEqual(4);
    for (const { game } of kinds) {
      const g = new Game(game.backRank || 'RNBQKBNR', game.rules);
      if (!game.backRank) g.load(game.history[0].pos);
      for (const h of game.history.slice(0, 80)) g.play(h.move);
      expect(encodeReplayCode(g).length).toBeLessThanOrEqual(300);
    }
  }, 60_000);

  it('writes the tags, the owner names and the turn lines', () => {
    const rules: Partial<Rules> = { ...POWERS_BALANCED, kings: [{ king: 'Stratus', power: 'Flight' }, null] };
    const game = new Game('RNBQKBNR', rules);
    game.load(game.context.fromFen('4k3/p7/8/3n4/8/8/P7/4K3 w - - 0 1'));
    const text = formatTranscript({ game, tags: { Event: 'Club night', White: 'Ana "the rook"', Date: '2026.11.29' } });
    expect(text).toContain('[Format "KDGN 1"]');
    expect(text).toContain('[Event "Club night"]');
    expect(text).toContain('[White "Ana \\"the rook\\""]');
    expect(text).toContain('[WhiteKing "Sky:Flight"]');
    expect(text).toContain('[BlackKing "none"]');
    expect(text).toContain('[Mode "powers"]');
    expect(text).toContain('[StartFEN "4k3/p7/8/3n4/8/8/P7/4K3 w - - 0 1"]');
    expect(text).toContain('[Result "*"]');
    expect(parseTranscript(text).tags).toEqual({ Event: 'Club night', White: 'Ana "the rook"', Date: '2026.11.29' });

    const cards = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Freeze', 'Vault'], ['Haste']] });
    cards.load(cards.context.fromFen('4k3/p7/8/3n4/8/8/P7/4K3 w - - 0 1'));
    cards.playLan(['!F:d5', 'Ke1-d1']);
    const out = formatTranscript(cards);
    expect(out).toContain('[WhiteHand "Freeze Hop"]');
    expect(out).toMatch(/\n1\. !F:d5&Ke1-d1 \{Freeze\} \*\n$/);
    expect(parseTranscript(out).rules.hands).toEqual([['Freeze', 'Vault'], ['Haste']]);
  });

  // Codes written by b780f50dc, before the material rule changed.
  it.each([
    ['AQIeN2svOC84LzgvOC8zcjQvOC9LQTYgdyAtIC0gMCAxAAAAAA9iZWFzdENoYWluTWF4PTMCAAEnuW8', ['Ab1*d3', 'Kh8-g8']],
    ['AQIeN2svOC84LzgvOC84LzgvSzcgdyAtIC0gMCAxIGxOAAABDAAPYmVhc3RDaGFpbk1heD0zAQFvk8Y', ['Ka1-b1']],
  ] as const)('opens an old Archer or Salvation recording %s', (code, moves) => {
    const data = decodeReplayCode(code);
    expect(data.moves).toEqual(moves);
    expect(data.result).toBe('1/2-1/2');
    expect(replayTranscript(data).status).toBe('drawMaterial');
    expect(encodeReplayCode(data)).toBe(code);
  });

  it('reads and rewrites older records past the Archer draw without allowing a live continuation', () => {
    const old = parseTranscript('[StartFEN "7k/8/8/8/8/3r4/8/KA6 w - - 0 1"]\n\n1. Ab1*d3 Kh8-g8 *\n');
    const game = replayTranscript(old);
    expect(game.history.map(h => h.lan)).toEqual(old.moves);
    expect(game.status).toBe('drawMaterial');
    expect(game.playLan(['Ab1-c1'])).toBe(0);
    for (const input of [old, game]) {
      const text = parseTranscript(formatTranscript(input)), code = decodeReplayCode(encodeReplayCode(input));
      for (const data of [text, code]) {
        expect(data).toMatchObject({ moves: old.moves, result: '1/2-1/2', resigned: null });
        expect(replayTranscript(data).pos).toEqual(game.pos);
      }
    }
    expect(old.result).toBe('*');
    expect(() => replayTranscript({ ...old, moves: ['Ab1*d3', 'Kh8-a1'] })).toThrow(/ply 2/);
    expect(() => replayTranscript({ ...old, result: '1-0' })).toThrow(/result/);
    const resignation = { ...old, resigned: 1 as const, result: '1-0' as const };
    expect(decodeReplayCode(encodeReplayCode(resignation))).toMatchObject({ resigned: 1, result: '1-0' });
    const bare = { ...old, startFen: '7k/8/8/8/8/8/8/K7 w - - 0 1', moves: ['Ka1-b1'] };
    expect(() => replayTranscript(bare)).toThrow(/after the end/);
  });

  it('records a resignation and checks the result against the moves', () => {
    const game = new Game('RNBQKBNR', {});
    game.playLan(['e2-e4']);
    const text = formatTranscript({ game, resigned: 1 });
    expect(text).toContain('[Termination "resign"]');
    expect(text).toContain('[Result "1-0"]');
    expect(parseTranscript(text).resigned).toBe(1);
    expect(decodeReplayCode(encodeReplayCode({ game, resigned: 1 }))).toMatchObject({ resigned: 1, result: '1-0' });
    const lie = text.replace('[Termination "resign"]\n', '');
    const err = clean(() => replayTranscript(parseTranscript(lie)));
    expect(err).toBeInstanceOf(TranscriptError);
    expect((err as TranscriptError).code).toBe('result');
  });

  it('reads a hand-written transcript: no tags but the start, numbers glued to moves, comments', () => {
    const data = parseTranscript('[StartFEN "4k3/p7/8/3n4/8/8/P7/4K3 w - - 0 1"]\n\n1.a2-a3 {a quiet start} a7-a6 ; line comment\n2. Ke1-d1 *\n');
    expect(data.moves).toEqual(['a2-a3', 'a7-a6', 'Ke1-d1']);
    expect(toFen(replayTranscript(data).pos)).toContain('4k3/8/p7/3n4');
  });
});

describe('KDGN hostile input', () => {
  // A short card game keeps each fuzz decode cheap: every case replays it.
  const sample = build({ name: 'fuzz', rules: { ...POWERS_BALANCED, hands: [['Freeze', 'Vault', 'Haste'], ['Curse', 'Rally']] }, plies: 30 }, 4242);
  const text = formatTranscript(sample), code = encodeReplayCode(sample);

  it('names the fault: code, line or ply', () => {
    const at = (t: string) => clean(() => replayTranscript(parseTranscript(t))) as TranscriptError;
    expect(at('').code).toBe('header');
    expect(at('[StartFEN "x"]').code).toBe('fen');
    expect(at('[StartFEN "8/8/8/8/8/8/8/K7 w - - 0 1"]').code).toBe('fen');
    expect(at(text.replace('[Format "KDGN 1"]', '[Format "KDGN 9"]')).code).toBe('version');
    expect(at(text.replace(/\[Mode "[a-z]+"\]/, '[Mode "pieces"]')).code).toBe('header');
    for (const bad of ['__proto__=1', 'constructor=x', 'archerShots=everywhere', 'beastChainMax=64']) {
      expect(at(text.replace('[Rules "', `[Rules "${bad} `)).code).toBe('rules');
    }
    expect(at(text.replace(/\[WhiteHand "[^"]*"\]/, '[WhiteHand "Joker"]')).code).toBe('header');
    expect(at(text.replace('[Event', '[Event "a"]\n[Event')).code).toBe('header');
    const illegal = at(text.replace(/\[PlyCount "\d+"\]\n/, '').replace(/\n1\. \S+/, '\n1. a1-h8'));
    expect(illegal.code).toBe('illegal');
    expect(illegal.ply).toBe(1);
    expect(at(text.replace(/\n1\. /, '\n1. {open ')).code).toBe('move');
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('gives only typed errors on truncated, changed and random text', () => {
    const r = mulberry32(77), chars = '[]{}"\\ \n.-x!&#:=@<>~*0123456789abcdefghKQRBNP';
    let faults = 0;
    for (let i = 0; i < 150; i++) {
      let t = text;
      if (i % 3 === 0) t = t.slice(0, Math.floor(r() * t.length));
      else for (let k = 0; k < 1 + (i % 5); k++) { const at = Math.floor(r() * t.length); t = t.slice(0, at) + pick(r, [...chars]) + t.slice(at + 1); }
      const result = clean(() => replayTranscript(parseTranscript(t)));
      if (result !== 'ok') faults++;
    }
    expect(faults).toBeGreaterThan(40);
    for (let i = 0; i < 100; i++) clean(() => parseTranscript(Array.from({ length: Math.floor(r() * 300) }, () => pick(r, [...chars])).join('')));
    for (const bad of [null, undefined, 42, {}, [], 'x'.repeat(2_000_000)]) expect(clean(() => parseTranscript(bad as unknown as string))).toBeInstanceOf(TranscriptError);
    for (const bad of [null, {}, { moves: 'e2-e4' }, { moves: [], startFen: 7, rules: {} }, { moves: [1], startFen: 'x', rules: null }]) {
      expect(clean(() => replayTranscript(bad as unknown as TranscriptData))).toBeInstanceOf(TranscriptError);
    }
  }, 60_000);

  it('gives only typed errors on truncated, changed and random codes', () => {
    const r = mulberry32(99), b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let accepted = 0;
    for (let i = 1; i < code.length; i += 3) if (clean(() => decodeReplayCode(code.slice(0, i))) === 'ok') accepted++;
    expect(accepted).toBe(0);
    let changed = 0;
    for (let i = 0; i < 120; i++) {
      const at = Math.floor(r() * code.length), ch = pick(r, [...b64]);
      if (ch === code[at]) continue;
      const result = clean(() => replayTranscript(decodeReplayCode(code.slice(0, at) + ch + code.slice(at + 1))));
      if (result === 'ok') changed++;
    }
    // A code check of 24 bits and strict last characters: a changed character never decodes to a game here.
    expect(changed).toBe(0);
    for (let i = 0; i < 300; i++) clean(() => decodeReplayCode(Array.from({ length: 1 + Math.floor(r() * 120) }, () => pick(r, [...b64])).join('')));
    for (const bad of ['', '   ', 'abc$', 'a', 'AQ', '+/+/', null, 7, 'A'.repeat(70_000)]) expect(clean(() => decodeReplayCode(bad as unknown as string))).toBeInstanceOf(TranscriptError);
    expect((clean(() => decodeReplayCode('Ag' + code.slice(2))) as TranscriptError).code).toBe('version');
  }, 60_000);
});

describe('v1 replay codes inside the double opening turn', () => {
  const plain = { secondPlayerDoubleFirstTurn: true };
  const haste = { secondPlayerDoubleFirstTurn: true, kings: [null, { king: 'Flame', power: 'Haste' }] as [null, KingChoice] };
  // Codes written by origin/main 6c1e6d65c, before the `s` and `p<N>` tokens: each game stops with Black's second opening move still to come.
  const MAIN = [
    { rules: plain, lans: ['Ng1-f3', 'Ng8-f6'], fen: 'rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R b - - 2 1 p2/s',
      code: 'AQMIUk5CUUtCTlIAAAAAIHNlY29uZFBsYXllckRvdWJsZUZpcnN0VHVybj10cnVlAgICqD4d' },
    { rules: plain, lans: ['e2-e4', 'e7-e5'], fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1 p2/s',
      code: 'AQMIUk5CUUtCTlIAAAAAIHNlY29uZFBsYXllckRvdWJsZUZpcnN0VHVybj10cnVlAg0M95Sc' },
    { rules: haste, lans: ['Ng1-f3', 'Ng8-f6!H'], fen: 'rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R b - - 2 1 p2/u0.1/hf6',
      code: 'AQMIUk5CUUtCTlIABAAAigNzZWNvbmRQbGF5ZXJEb3VibGVGaXJzdFR1cm49dHJ1ZSBzdHJpa2VDYXB0dXJlcz10cnVlIGZyZWV6ZVVzZXM9MiBoYXN0ZUNhcHR1cmVzPXRydWUgbWFya0ZyZWU9ZmFsc2UgbWVyY3lBdXJhPWZhbHNlIHN0cmlrZVBhd25zPXRydWUgaG9seUxpZ2h0VGFrZXNQYXducz1mYWxzZSBob2x5TGlnaHRTaGVsdGVyPWZhbHNlIGhvbHlMaWdodFNoZWx0ZXJPcnRobz1mYWxzZSBtZXJjeUF1cmFQYXduc1Rha2U9ZmFsc2UgbWVyY3lUYWtlc1Bhd25zPWZhbHNlIGRhcmtuZXNzTW92ZXM9ZmFsc2UgZGFya25lc3NLaW5nU3RlcDI9ZmFsc2UgZGVhdGhUb3VjaFJlYWNoPWZhbHNlIGRlYXRoVG91Y2hSZWFjaE9ydGhvPWZhbHNlIGRlYXRoVG91Y2hSZWFjaEZvcndhcmRCYWNrPWZhbHNlIG1hcmNoVXNlcz0zAgIFbO-m' },
  ];

  it('writes the same code as main and reads main\'s code', () => {
    for (const c of MAIN) {
      const game = new Game('RNBQKBNR', { ...c.rules, beastChainMax: 0 });
      expect(game.playLan(c.lans)).toBe(c.lans.length);
      expect(toFen(game.pos)).toBe(c.fen);
      expect(encodeReplayCode(game)).toBe(stampedReplay(c.code, game));
      const back = replayTranscript(decodeReplayCode(c.code));
      expect(back.rules).toEqual(game.rules);
      expect(toFen(back.pos)).toBe(c.fen);
      expect(legalLans(back)).toEqual(legalLans(game));
    }
  });

  it('still reads a code whose check covers the FEN with `s`, with or without `p<N>`', () => {
    // Unreleased builds hashed the FEN with the `s` token and no `p<N>`: here the last three bytes of `JUSc` hold that checksum.
    const withS = MAIN[0].code.slice(0, -4) + 'JUSc';
    expect(toFen(replayTranscript(decodeReplayCode(withS)).pos)).toBe(MAIN[0].fen);
    // A checksum over the full FEN (`p2/s`) also reads.
    const bytes = [...Buffer.from(MAIN[0].code, 'base64url')], body = bytes.slice(0, -3);
    let h = 0x811c9dc5;
    for (const b of body) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    for (const ch of MAIN[0].fen) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    const full = Buffer.from([...body, (h >>> 16) & 255, (h >>> 8) & 255, h & 255]).toString('base64url');
    expect(full).not.toBe(MAIN[0].code);
    expect(toFen(replayTranscript(decodeReplayCode(full)).pos)).toBe(MAIN[0].fen);
  });
});
