/**
 * A lesson clip as data: a start position, taps with their times, and the opponent's moves. `compile` plays the taps
 * through the engine, so a clip can only show what the game allows. It throws when a tap or a move is not legal.
 */
import { GameRules } from '../../game-rules';
import { gameConfig, type GameMode } from '../../rules/game-config';
import { K, LETTERS, S, colorOf, parseSq, sqName, typeOf, type CardName, type Move, type Position, type PowerName } from '../../rules/engine';
import type { KingChoice } from '../../rules/rules';
import { cardLender } from '../../render/effects/card-action';
import { playLength } from './motion';

/**
 * `[ms, spot]` is a tap of the player: a square, `power`, a card's ID or `end` (End turn). With `no`, the player tries a
 * square that the chosen figure cannot use: the engine must refuse it, and where a power changes a chess move, chess must allow it.
 * A `no` without a chosen figure is a tap on a figure that cannot move now, or on a card without a target. `=N` and `=B` choose the knight or the bishop.
 * `[ms, 'foe', lan, square?, by?]` is a move of the opponent. With a square, that figure (or the one on `by`) attacks it first and the shield holds,
 * or the opponent's own frozen figure on it cannot move: the engine must refuse it now and allow it without the shield.
 * `[ms, 'undo']` takes back a move that would lose the figure. `[ms, 'again']` puts the start back, for a second try in the same clip.
 */
export type Beat = readonly [ms: number, spot: string, no?: 'no'] | readonly [ms: number, who: 'foe', lan: string, refused?: string, by?: string];
export interface Clip {
  id: string; name: string; fen: string;
  /** The lower-left square of the cut-out, five files wide and four ranks high. */
  crop: string;
  /** Ranks of the cut-out, when four are not enough. */
  ranks?: number;
  mode?: GameMode; kings?: readonly [KingChoice | null, KingChoice | null]; hand?: readonly CardName[];
  /** The figure that the clip is about: its square at the start. */
  hero: string;
  /** Who could capture whom: a red line shows it until the first move. */
  threat?: readonly [from: string, to: string];
  ms: number;
  beats: readonly Beat[];
  /** At most six words, in one to three lines beside End turn: only for what no picture can say. */
  say?: readonly string[];
  /** Other lines from a time on. All of them together: at most six words. */
  says?: readonly (readonly [from: number, ...lines: string[]])[];
  /** Show the opponent's hand of cards too. His power always shows. */
  rival?: boolean;
  /** The three moments that show without motion. By default: the start, the last choice and the end. */
  stills?: readonly [number, number, number];
}

export interface Mark { from: number; to: number; selected?: number; /** who lends its move to the selected figure */ lender?: number; armed?: boolean; moves: number[]; captures: number[]; sources: number[]; /** the capture that comes next costs the selected figure too */ pays?: boolean }
export interface Play { at: number; ms: number; mine: boolean; move: Move; before: Position; after: Position; /** the square of a strike that the shield stops, or of a frozen figure */ refused?: number; /** who strikes there, if it is not the figure that moves */ striker?: number; /** the time at its end in which a shield breaks */ melts?: number; /** friends beside the king that his power protects from now on */ shelters?: number[]; /** the last capture of an open chain */ bite?: { from: number; to: number }; /** Undo: the figure goes back */ back?: boolean; /** the start comes back */ fresh?: boolean; /** no shield stops the strike: his own power forbids it */ shy?: boolean }
export interface Tap { at: number; spot: string; square?: number; /** the figure that cannot go there */ no?: number }
export interface Script { clip: Clip; rules: GameRules; start: Position; plays: Play[]; marks: Mark[]; taps: Tap[]; /** a capture that the opponent could make now, until Undo */ dangers: { from: number; to: number; at: number; until: number }[]; /** an End turn that ends the game */ ends: { at: number; until: number; mate: boolean; king: number; by: number }[]; end: Position; tray: 'none' | 'power' | 'cards' | 'turn'; origin: number; ranks: number }

export const FILES = 5, RANKS = 4;
/** The player has White. */
export const ME = 0;
const armKey = (m: Move) => m.via ?? m.power ?? null;
const targetOf = (pos: Position, m: Move) => m.shove?.from ?? (m.captures.length && (m.from === m.to || typeOf(pos.board[m.from]) === S) ? m.captures[0] : m.to);
const isDirect = (m: Move) => m.from === m.to && !m.captures.length && !m.pass;
const TAG: Partial<Record<PowerName | CardName, string>> = { IceWall: 'ward', Vault: 'vault', EarthQuake: 'quake', FireStarter: 'firestarter', MorphP: 'morphp', SkyLift: 'skylift', MirrorB: 'mirrorb' };
export const tagOf = (id: PowerName | CardName) => TAG[id] ?? id.toLowerCase();

export function rulesOf(clip: Clip): GameRules {
  const mode = clip.mode ?? 'pieces', kings = clip.kings ?? [null, null];
  return new GameRules(gameConfig('play').rules(mode, [...kings] as [KingChoice | null, KingChoice | null], [[...clip.hand ?? []], [...clip.hand ?? []]]));
}

export function compile(clip: Clip): Script {
  const rules = rulesOf(clip), start = rules.fromFen(clip.fen);
  const wrong = (at: number, why: string): never => { throw new Error(`Clip ${clip.id}, ${at} ms: ${why}`); };
  const plays: Play[] = [], marks: Mark[] = [], taps: Tap[] = [], dangers: Script['dangers'] = [], ends: Script['ends'] = [];
  const locks: Script['locks'] = []; let asks: Move[] = [];
  let pos = start, armed: string | null = null, selected: number | null = null, chain: { base: Position; from: number; bites: number[] } | null = null;
  const close = (at: number) => { const last = marks.at(-1); if (last && last.to === Infinity) last.to = at; };
  const pool = () => rules.legalMoves(pos).flatMap(m => m.power === 'skylift' ? [m, { ...m, from: m.to, to: m.from }] : [m]).filter( /* as in the match, this swap starts at either piece */ m => !m.pass && armKey(m) === armed);
  const stage = (at: number, move: Move, more: Partial<Play> = {}) => {
    const after = more.back ? pos : rules.makeMove(pos, move), play: Play = { at, ms: 0, mine: pos.turn === ME, move, before: pos, after, ...more };
    const saved = clip.beats.flatMap(b => b[3] ? [parseSq(b[3])] : []); // the clip strikes there later
    if (isKing(pos.board[move.from]) && saved.length && !move.power) play.shelters = saved.filter(sq => Math.max(Math.abs((sq & 7) - (move.to & 7)), Math.abs((sq >> 3) - (move.to >> 3))) === 1);
    Object.assign(play, playLength(play, rules)); const busy = plays.at(-1);
    if (busy && busy.at + busy.ms > at) wrong(at, `the move before still plays until ${busy.at + busy.ms}`);
    plays.push(play); pos = after; armed = null; selected = null;
  };
  if (clip.threat) { // the red line must be a capture that the opponent could make now
    const [by, on] = clip.threat.map(parseSq); if (!rules.legalMoves({ ...pos, turn: pos.turn ? 0 : 1 }).some(m => m.from === by && m.captures.includes(on))) wrong(0, `${clip.threat[0]} cannot capture ${clip.threat[1]}`);
  }
  for (const beat of clip.beats) {
    const [at, spot] = beat;
    if (spot === 'foe') {
      const [, , lan, refused, by] = beat as readonly [number, 'foe', string, string?, string?];
      if (pos.turn === ME) { const pass = rules.legalMoves(pos).find(m => m.pass); if (!pass) wrong(at, 'the turn has not ended'); pos = rules.makeMove(pos, pass!); }
      const move = rules.legalMoves(pos).find(m => rules.toLan(pos, m) === lan) ?? wrong(at, `the opponent cannot play ${lan}`);
      const wall = refused === undefined ? undefined : parseSq(refused), striker = by === undefined ? move.from : parseSq(by);
      if (wall !== undefined) {
        const own = colorOf(pos.board[wall]) === pos.turn; // his own figure: it is frozen and cannot move at all
        const can = (by: GameRules, at: Position) => by.legalMoves(at).some(m => own ? m.from === wall : m.from === striker && m.captures.includes(wall));
        if (can(rules, pos)) wrong(at, `the move on ${refused} is legal, so nothing stops it`);
        if (!can(rulesOf({ ...clip, kings: undefined }), { ...pos, marks: undefined })) wrong(at, `the move on ${refused} is not legal without the shield either`);
      }
      close(at); stage(at, move, wall === undefined ? {} : { refused: wall, striker, shy: !clip.hand && !clip.kings?.[0] });
      continue;
    }
    if (spot === 'again') { // not a tap: the clip shows the start once more
      if (!ends.length) wrong(at, 'the game has not ended'); close(at); ends.at(-1)!.until = at; plays.push({ at, ms: 0, mine: false, move: plays.at(-1)!.move, before: pos, after: start, fresh: true }); pos = start; continue;
    }
    const square = /^[a-h][1-8]$/.test(spot) ? parseSq(spot) : undefined;
    if (beat[2] === 'no' && selected === null) { // a figure that cannot move now, or a card without a target
      if (square !== undefined ? !pos.board[square] || colorOf(pos.board[square]) !== ME || pos.turn === ME && pool().some(m => m.from === square) : !clip.hand?.includes(spot as CardName) || rules.legalMoves(pos).some(m => armKey(m) === tagOf(spot as CardName))) wrong(at, `${spot} can be used`);
      taps.push({ at, spot, square, rests: true }); if (square === undefined) locks.push({ card: spot, until: Infinity }); continue;
    }
    if (beat[2] === 'no') {
      const from = selected ?? wrong(at, 'no figure is chosen'), goes = (list: Move[]) => list.some(m => m.from === from && targetOf(pos, m) === square);
      if (square === undefined || goes(pool())) wrong(at, `the move to ${spot} is legal`);
      if (!armed && clip.kings && !goes(rulesOf({ ...clip, kings: undefined }).legalMoves(pos))) wrong(at, `the move to ${spot} is not legal in chess either`);
      taps.push({ at, spot, square, no: from }); continue;
    }
    taps.push({ at, spot, square }); close(at);
    if (spot === 'end') {
      if (!plays.at(-1)?.mine || plays.at(-1)!.back) wrong(at, 'there is no move to end'); chain = null; const over = rules.status(pos);
      if (over !== 'playing') { const king = pos.board.findIndex(c => isKing(c) && colorOf(c) === pos.turn); if (over !== 'checkmate' && over !== 'stalemate') wrong(at, `the game ends with ${over}`); const by = plays.at(-1)!.move.to, bare = pos.board.slice(); bare[by] = 0;
        if (over === 'checkmate' && rules.inCheck({ ...pos, board: bare })) wrong(at, 'another figure gives this check'); ends.push({ at: at + 250, until: Infinity, mate: over === 'checkmate', king, by }); }
      continue;
    }
    if (spot === 'undo') {
      const last = plays.at(-1) ?? wrong(at, 'there is no move to undo'); if (!last.mine || last.back || last.bite || taps.some(t => t.spot === 'end' && t.at > last.at)) wrong(at, 'this move cannot be undone');
      const foe = rules.legalMoves(pos).find(m => m.captures.includes(last.move.to)) ?? wrong(at, 'the move that comes back was good'); dangers.push({ from: foe.from, to: last.move.to, at: last.at + last.ms, until: at + 90 });
      stage(at + 90, last.move, { back: true, before: pos, mine: true }); plays.at(-1)!.after = pos = last.before; continue;
    }
    if (spot[0] === '=') { stage(at + 90, asks.find(m => m.promo === LETTERS.indexOf(spot[1])) ?? wrong(at, 'the game does not ask this')); asks = []; continue; }
    for (const l of locks) if (l.card === spot && l.until === Infinity) l.until = plays.at(-1)!.at + plays.at(-1)!.ms; // the move before gave it a target
    if (square === undefined) { // a power or a card
      const id = spot === 'power' ? clip.kings?.[ME]?.power ?? wrong(at, 'the king has no power') : spot as CardName;
      if (spot !== 'power' && !clip.hand?.includes(spot as CardName)) wrong(at, `${spot} is not in the hand`);
      armed = tagOf(id); const moves = pool(); if (!moves.length) wrong(at, `${id} has no legal target`);
      const kept = selected; selected = null; if (kept !== null && moves.some(m => m.from === kept && !isDirect(m))) { choose(at, kept, moves); continue; } // as in the match, the chosen figure stays chosen
      marks.push({ from: at, to: Infinity, armed: true, moves: [], captures: [], sources: [...new Set(moves.map(m => m.from))] }); continue;
    }
    if (chain) {
      const bites: number[] = [...chain.bites, square], move = rules.legalMoves(chain.base).find(m => m.from === chain!.from && m.captures.length === bites.length && bites.every((b, i) => m.captures[i] === b)) ?? wrong(at, `the chain cannot capture ${spot}`);
      const before = pos, from = chain.bites.at(-1)!; const base: Position = chain.base; pos = base; chain = { base, from: chain.from, bites };
      stage(at + 90, move, { before, bite: { from, to: square } }); chainMarks(at, base); continue;
    }
    const moves = pool(), direct = moves.find(m => m.from === square && isDirect(m));
    asks = direct?.promo ? moves.filter(m => m.from === square) : [];
    if (asks.length > 1) { marks.push({ from: at, to: Infinity, armed: true, moves: [], captures: [], sources: [square], asks: asks.map(m => m.promo!) }); continue; }
    if (direct) { stage(at + 90, direct); continue; }
    const own = selected, move = own === null ? undefined : moves.find(m => m.from === own && targetOf(pos, m) === square && m.captures.length < 2);
    if (move && moves.some(m => m.from === own && targetOf(pos, m) === square && !m.captures.length !== !move.captures.length)) wrong(at, `${spot} can be captured or pushed, and the game asks which`);
    if (move) {
      const base = pos; if (move.selfRemove) marks.at(-1)!.pays = true; stage(at + 90, move);
      if (typeOf(base.board[move.from]) === S && move.captures.length) { chain = { base, from: move.from, bites: [square] }; plays.at(-1)!.bite = { from: move.from, to: square }; chainMarks(at, base); }
      continue;
    }
    if (own === square) wrong(at, `a second tap on ${spot} lets it go`);
    choose(at, square, moves);
  }
  /** Show what the figure on `square` can do. The next good tap of the clip says whose move it borrows. */
  function choose(at: number, square: number, moves: readonly Move[]): void {
    const mine = moves.filter(m => m.from === square); if (!mine.length) wrong(at, `a tap on ${sqName(square)} does nothing`);
    selected = square; const to = (take: boolean) => [...new Set(mine.filter(m => m.captures.length > 0 === take).map(m => targetOf(pos, m)))];
    const next = clip.beats.find(b => b[0] > at && b[2] !== 'no'), goal = mine.find(m => next && sqName(targetOf(pos, m)) === next[1]);
    marks.push({ from: at, to: Infinity, selected: square, lender: goal && (armed === 'mimic' || armed === 'control') ? cardLender(rules, pos, goal) : undefined, armed: !!armed, moves: to(false), captures: to(true), sources: [] });
  }
  /** The next captures of an open Beast chain, after the landing. */
  function chainMarks(at: number, base: Position): void {
    const { from, bites } = chain!, play = plays.at(-1)!, next = [...new Set(rules.legalMoves(base).filter(m => m.from === from && m.captures.length > bites.length && bites.every((b, i) => m.captures[i] === b)).map(m => m.captures[bites.length]))];
    marks.push({ from: play.at + play.ms, to: Infinity, selected: bites.at(-1)!, moves: [], captures: next, sources: [] }); void at;
  }
  close(clip.ms); if ([...clip.say ?? [], ...(clip.says ?? []).flatMap(l => l.slice(1))].join(' ').split(' ').length > 6) wrong(0, 'more than six words');
  const last = plays.at(-1); if (last && last.at + last.ms > clip.ms - WIPE) wrong(clip.ms, `the last move ends at ${last.at + last.ms}`);
  return { locks, clip, rules, start, plays, marks, taps, dangers, ends, end: pos, tray: clip.hand ? 'cards' : clip.kings?.[0] ? 'power' : taps.some(t => t.spot === 'end') ? 'turn' : 'none', origin: parseSq(clip.crop), ranks: clip.ranks ?? RANKS };
}
/** The end of a clip melts into its start in this time. */
export const WIPE = 420;
export const isKing = (code: number) => typeOf(code) === K;
export { colorOf };

// What the clips of cards add.
export interface Mark { /** the pawn on the only source can become one of these: the game asks which */ asks?: number[] }
export interface Tap { /** this figure cannot move now, or this card has no target now */ rests?: boolean }
export interface Script { /** a card without a target is dark until then */ locks: { card: string; until: number }[] }
