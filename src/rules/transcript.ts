/**
 * King Down Game Notation (KDGN) and the replay code: a game as text a person can read and paste, and the same
 * game as one short URL-safe code. Both are lossless: the start position (FEN), the rules and each ply's move
 * (`toLan`, the autosave's notation) rebuild the exact game through `Game`, so every move type the engine plays
 * (shots, beast chains, shoves, paladin moves, swaps, king powers, every card, multi-step turns) travels as it is.
 *
 * Text (PGN-like):
 *
 *   [Format "KDGN 1"]
 *   [Event "King Down game"]
 *   [Mode "both"]
 *   [WhiteKing "Spirit:Mercy"]
 *   [WhiteHand "Freeze Hop"]
 *   [StartFEN "..."]
 *   [Result "*"]
 *
 *   1. e2-e4 e7-e5
 *   2. !F:d5&Nb1-c3 {Freeze} ...
 *
 * One turn is one token; the plies of a multi-step turn are joined by `&`. Move numbers and `{...}` comments are
 * for people: the parser checks their form and ignores them. Two legal moves with one notation get `#k` (the k-th
 * of them in the engine's order), so a token always names one move.
 *
 * The replay code is base64url of a byte payload: version, flags, start, kings, hands, rules, then each ply as its
 * index in the legal moves sorted by token, and a check of the final position. A changed move generator therefore
 * gives a `checksum` error, never a silently different game. The code holds no free-text tags (Event, players).
 */
import { Game } from '../game';
import { GameRules } from '../game-rules';
import { recordedRules } from './recorded';
import { ALL_CARDS, DEFAULT_RULES, KINGS, POWERS_OCTOBER, parseKing, parseRule, ruleDiff, type CardName, type KingChoice, type KingName, type Rules } from './rules';
import { BLACK, K, colorOf, moveNumber, resetsHalfmove, typeOf, type Color, type Move, type Position, type PowerTag, type Status } from './engine';
import { toFen, toFenWithImplicitPly, toLegacyReplayFen } from './setup';

export type TranscriptResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type TranscriptMode = 'pieces' | 'powers' | 'cards' | 'both';
export type TranscriptErrorCode = 'input' | 'header' | 'fen' | 'rules' | 'move' | 'illegal' | 'result' | 'code' | 'version' | 'checksum';

/** Every failure of this module: a code for the caller, and the line or ply where known. */
export class TranscriptError extends Error {
  readonly code: TranscriptErrorCode;
  readonly line?: number;
  readonly ply?: number;
  constructor(code: TranscriptErrorCode, message: string, where: { line?: number; ply?: number } = {}) {
    super(message);
    this.name = 'TranscriptError';
    this.code = code;
    if (where.line !== undefined) this.line = where.line;
    if (where.ply !== undefined) this.ply = where.ply;
  }
}

/** A game as data: the parser's output and the input of `replayTranscript`. */
export interface TranscriptData {
  /** Free-text tags (Event, Site, Date, White, Black and any unknown tag), in their order. */
  tags: Record<string, string>;
  /** Differences from `DEFAULT_RULES`, plus the chain limit even when it matches today's default. */
  rules: Partial<Rules>;
  startFen: string;
  /** The drawn back rank of a game that started from one (`Game.backRank`), else ''. */
  backRank: string;
  /** One token per ply: the move's notation, with `#k` when two legal moves share it. */
  moves: string[];
  /** The side that resigned, or null. */
  resigned: Color | null;
  result: TranscriptResult;
}

/** A game and the facts that `Game` does not hold. */
export interface TranscriptSource {
  game: Game;
  tags?: Record<string, string>;
  resigned?: Color | null;
}
export type TranscriptInput = Game | TranscriptSource | TranscriptData;

const FORMAT = 'KDGN 1';
const VERSION = 1;
const MAX_TEXT = 1 << 20;
const MAX_CODE = 1 << 16;
const MAX_PLIES = 20000;
/** The tags that this module writes from the game; every other tag is free text. */
const STRUCTURAL = new Set(['Format', 'Mode', 'WhiteKing', 'BlackKing', 'WhiteHand', 'BlackHand', 'WhitePile', 'BlackPile', 'Rules', 'BackRank', 'StartFEN', 'Termination', 'Result', 'PlyCount']);
const SET_RULES = new Set(['kings', 'hands', 'piles']);
const BACK_RANK = /^[PNBRQKALGMSOCVT]{8}$/;
const TAG_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
// A Beast chain can list up to 63 other squares. Control can lend it to another piece.
// Allow the power, Mirror and #k suffixes. Replay still matches the whole token against legal moves.
const PLY = /^(?:[A-Za-z0-9@,!:~<>=*+\-#]{1,40}|[A-Z][a-h][1-8](?:x[a-h][1-8]){2,63}(?:![A-Z]){0,2}(?:#[1-9]\d{0,9})?)$/;
const RESULTS: readonly TranscriptResult[] = ['1-0', '0-1', '1/2-1/2', '*'];
const SIDES = ['White', 'Black'] as const;

// Display names in the text: the owner's words for kings and cards. A parser reads the display name and the ID.
const KING_DISPLAY: Record<KingName, string> = { Frost: 'Frost', Flame: 'Flame', Stratus: 'Sky', Mud: 'Earth', Spirit: 'Spirit', Shadow: 'Shadow' };
/** A hand token: the card's ID, but Hop for Vault (no ID is Hop, so the token names one card). */
const cardToken = (c: CardName): string => c === 'Vault' ? 'Hop' : c;
/** The name of a power or card move in a `{...}` comment. */
const TAG_NAME_OF: Record<PowerTag, string> = {
  freeze: 'Freeze', ward: 'Ice Wall', strike: 'Strike', haste: 'Haste', flight: 'Flight', sacrifice: 'Sacrifice', march: 'March', leap: 'Leap',
  mimic: 'Mimic', vault: 'Hop', curse: 'Curse', skylift: 'Lift', salvation: 'Salvation', rage: 'Rage', rageb: 'Rage B',
  firewall: 'Firewall', firewallb: 'Firewall B', quake: 'Earth Quake', quakeb: 'Earth Quake B', burn: 'Burn', firestarter: 'Fire Starter',
  control: 'Control', rescue: 'Rescue', growth: 'Growth', growthb: 'Growth B', rally: 'Rally', morph: 'Morph (lab)', morphb: 'Morph B (lab)',
  spawn: 'Spawn', spawnk: 'Spawn K', spawn2: 'Spawn 2', spawnk2: 'Spawn K 2', morphp: 'Morph', morphs: 'Morph S', giftring: 'Gift Ring', crashlanding: 'Crash Landing',
};
/** The twelve powers in `KINGS` order: a king in the code is 1 + its index here (0: no power). */
const POWERS: readonly KingChoice[] = (Object.keys(KINGS) as KingName[]).flatMap(king => KINGS[king].map(power => ({ king, power })));

const isGame = (x: unknown): x is Game => x instanceof Game;
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const wrap = <T>(code: TranscriptErrorCode, what: string, fn: () => T, where?: { line?: number; ply?: number }): T => {
  try { return fn(); } catch (e) {
    if (e instanceof TranscriptError) throw e;
    throw new TranscriptError(code, `${what}: ${e instanceof Error ? e.message : String(e)}`, where);
  }
};

// ---------------------------------------------------------------------------------------------------------------
// Rules: mode, kings, hands and piles have their own tags; the rest is `parseRule` text against the mode's base.

export const modeOf = (rules: Pick<Rules, 'kings' | 'hands'>): TranscriptMode => {
  const powers = !!(rules.kings[0] || rules.kings[1]), cards = rules.hands.some(h => h.length > 0);
  return powers ? cards ? 'both' : 'powers' : cards ? 'cards' : 'pieces';
};
/**
 * The rules that a text leaves out. A stored text names only the rules that differ from this base, so the base never
 * changes: a newer reading is written out in the text.
 */
const baseOf = (mode: TranscriptMode): Partial<Rules> => mode === 'pieces' ? {} : { ...POWERS_OCTOBER };

function ruleText(key: string, value: unknown): string {
  if (key === 'fromMove') return `fromMove=${Object.entries(value as Record<string, number>).map(([c, n]) => `${c}:${n}`).join('+')}`;
  if (key === 'design') {
    if (value === null) return 'design=';
    const code = (value as { code?: unknown }).code;
    if (typeof code !== 'string' || !code) throw new TranscriptError('rules', 'the design has no share code, so the transcript cannot hold it');
    return `design=${code}`;
  }
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return `${key}=${value}`;
  throw new TranscriptError('rules', `the rule "${key}" has no text form`);
}

interface RuleSet { kings: Rules['kings']; hands: Rules['hands']; piles: Rules['piles']; extras: string[] }

/** The full rules of a rule set; throws a `rules` error when they do not hold together. */
function rulesFrom(set: RuleSet, line?: number): Rules {
  return wrap('rules', 'the rules are not valid', () => {
    const extra = recordedRules();
    for (const token of set.extras) {
      const key = token.split('=')[0];
      if (!Object.hasOwn(DEFAULT_RULES, key) || SET_RULES.has(key)) throw new TranscriptError('rules', `unknown rule "${key}"`, { line });
      Object.assign(extra, parseRule(token));
    }
    const mode = modeOf(set);
    return new GameRules({ ...baseOf(mode), kings: set.kings, hands: set.hands, piles: set.piles, ...extra }).rules;
  }, { line });
}

/** The rule set of full rules, checked to rebuild the same rules. */
function setOf(rules: Rules): RuleSet {
  const mode = modeOf(rules);
  const base: Record<string, unknown> = { ...DEFAULT_RULES, ...baseOf(mode), kings: rules.kings, hands: rules.hands, piles: rules.piles };
  const extras = [ruleText('beastChainMax', rules.beastChainMax)];
  for (const [key, value] of Object.entries(rules)) {
    if (key === 'beastChainMax' || SET_RULES.has(key) || canon(value) === canon(base[key])) continue;
    extras.push(ruleText(key, value));
  }
  const set: RuleSet = { kings: rules.kings, hands: rules.hands, piles: rules.piles, extras };
  if (canon(rulesFrom(set)) !== canon(rules)) throw new TranscriptError('rules', 'these rules have no exact text form');
  return set;
}

const fullRules = (rules: Partial<Rules>): Rules => wrap('rules', 'the rules are not valid', () => {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new TranscriptError('rules', 'the rules are not an object');
  for (const key of Object.keys(rules)) if (!Object.hasOwn(DEFAULT_RULES, key)) throw new TranscriptError('rules', `unknown rule "${key}"`);
  return new GameRules(recordedRules(rules)).rules;
});

const transcriptRules = (rules: Rules): Partial<Rules> => ({ ...ruleDiff(rules), beastChainMax: rules.beastChainMax });

// ---------------------------------------------------------------------------------------------------------------
// Moves: one token per ply.

/** The token of each legal move, in the engine's order: its notation, with `#k` when two moves share it. */
function tokens(context: GameRules, pos: Position, legal: readonly Move[], legacyCastles = false): string[] {
  const lans = legal.map(m => {
    const lan = context.toLan(pos, m);
    return legacyCastles && m.castle ? lan.replace(/![HABJ](?=!|$)/, '') : lan;
  });
  const seen = new Map<string, number>(), count = new Map<string, number>();
  for (const l of lans) count.set(l, (count.get(l) ?? 0) + 1);
  return lans.map(l => {
    if (count.get(l)! === 1) return l;
    const k = (seen.get(l) ?? 0) + 1;
    seen.set(l, k);
    return `${l}#${k}`;
  });
}

// Before powered castles carried suffixes, KDGN used their ordinal in the legal list.
function legacyCastle(game: Game, token: string): Move | undefined {
  if (!/^O-O(?:-O)?(?:![YZ])?(?:#[1-9]\d*)?$/.test(token)) return undefined;
  return game.legal[tokens(game.context, game.pos, game.legal, true).indexOf(token)];
}

/** The token of a played move. */
function tokenOf(context: GameRules, pos: Position, move: Move): string {
  const legal = context.legalMoves(pos), names = tokens(context, pos, legal), lan = context.toLan(pos, move);
  if (names.includes(lan)) return lan;
  const want = canon(move), same = legal.map((m, i) => [m, i] as const).filter(([m]) => context.toLan(pos, m) === lan);
  const hit = same.find(([m]) => canon(m) === want) ?? same.find(([m]) => toFen(context.makeMove(pos, m)) === toFen(context.makeMove(pos, move)));
  if (!hit) throw new TranscriptError('illegal', `the move ${lan} is not legal in its position`);
  return names[hit[1]];
}

function startGame(data: TranscriptData): Game {
  const rules = fullRules(data.rules);
  if (typeof data.startFen !== 'string' || !data.startFen || data.startFen.length > 512) throw new TranscriptError('fen', 'the start FEN is missing or too long');
  if (typeof data.backRank !== 'string' || (data.backRank && !BACK_RANK.test(data.backRank))) throw new TranscriptError('fen', 'the back rank is not valid');
  if (data.startFen.split(' ')[0].split('/').length !== 8) throw new TranscriptError('fen', 'the start FEN does not have 8 ranks');
  const context = new GameRules(rules);
  const pos = wrap('fen', 'the start FEN is not valid', () => context.fromFen(data.startFen));
  // Each side has a king: a position with no king is over before it starts (`status` reads it as mate).
  for (const c of [0, 1] as const) if (!pos.board.some(code => code && typeOf(code) === K && colorOf(code) === c)) throw new TranscriptError('fen', `the start FEN has no ${SIDES[c]} king`);
  if (data.backRank) {
    const game = wrap('fen', 'the back rank is not valid', () => new Game(data.backRank, rules));
    if (toFen(game.pos) === data.startFen) return game;
    throw new TranscriptError('fen', 'the back rank does not give the start FEN');
  }
  return wrap('fen', 'the start position cannot be played', () => {
    const game = new Game('RNBQKBNR', rules);
    game.load(pos);
    return game;
  });
}

function resultOf(status: Status, turn: Color, resigned: Color | null): TranscriptResult {
  if (resigned !== null) return resigned === 0 ? '0-1' : '1-0';
  if (status === 'checkmate') return turn === 0 ? '0-1' : '1-0';
  return status === 'playing' ? '*' : '1/2-1/2';
}

/** Rebuild the game: the start, then each ply. Throws a typed error at the first ply that is not legal. */
export function replayTranscript(data: TranscriptData): Game {
  if (!data || typeof data !== 'object' || !Array.isArray(data.moves)) throw new TranscriptError('input', 'not transcript data');
  if (data.moves.length > MAX_PLIES) throw new TranscriptError('input', `more than ${MAX_PLIES} plies`);
  const resigned = data.resigned ?? null;
  if (resigned !== null && resigned !== 0 && resigned !== 1) throw new TranscriptError('input', 'resigned is not a side');
  const game = startGame(data);
  data.moves.forEach((token, i) => {
    const ply = i + 1;
    if (typeof token !== 'string' || !PLY.test(token)) throw new TranscriptError('move', `ply ${ply}: "${String(token).slice(0, 40)}" is not a move`, { ply });
    if (!game.canReplayMove()) throw new TranscriptError('illegal', `ply ${ply}: ${token} comes after the end of the game (${game.status})`, { ply });
    wrap('illegal', `ply ${ply}: the position cannot be played`, () => {
      const legal = game.legal;
      const move = legal[tokens(game.context, game.pos, legal).indexOf(token)] ?? legacyCastle(game, token);
      if (!move) throw new TranscriptError('illegal', `ply ${ply}: ${token} is not a legal move`, { ply });
      game.play(move);
    }, { ply });
  });
  if (resigned !== null && !game.canReplayMove()) throw new TranscriptError('result', `a side resigned after the end of the game (${game.status})`);
  const result = resultOf(game.status, game.pos.turn, resigned);
  // Older text can say "in progress" at a newly recognised draw. Do not forgive a false winner.
  const wasOpen = data.result === '*' && resigned === null && game.status === 'drawMaterial' && game.canReplayMove();
  if (data.result !== undefined && data.result !== result && !wasOpen) throw new TranscriptError('result', `the result is ${data.result}, but the moves give ${result}`);
  return game;
}

// ---------------------------------------------------------------------------------------------------------------
// From a game to data, and data to text.

function dataOfGame(game: Game, tags: Record<string, string>, resigned: Color | null): TranscriptData {
  const start = game.history[0]?.pos ?? game.pos, startFen = toFen(start);
  const backRank = game.backRank && toFen(game.context.startPosition(game.backRank)) === startFen ? game.backRank : '';
  if (resigned !== null && !game.canReplayMove()) throw new TranscriptError('result', 'a finished game has no resignation');
  return {
    tags: { ...tags }, rules: transcriptRules(game.rules), startFen, backRank,
    moves: game.history.map(h => tokenOf(game.context, h.pos, h.move)),
    resigned, result: resultOf(game.status, game.pos.turn, resigned),
  };
}

function toData(input: TranscriptInput): { data: TranscriptData; game: Game } {
  if (isGame(input)) return { data: dataOfGame(input, {}, null), game: input };
  if (input && typeof input === 'object' && 'game' in input && isGame(input.game)) {
    const data = dataOfGame(input.game, input.tags ?? {}, input.resigned ?? null);
    return { data, game: input.game };
  }
  if (!input || typeof input !== 'object') throw new TranscriptError('input', 'not a game or transcript data');
  const data = { ...(input as TranscriptData), resigned: (input as TranscriptData).resigned ?? null };
  const game = replayTranscript(data);
  data.result = resultOf(game.status, game.pos.turn, data.resigned);
  return { data, game };
}

const quote = (v: string): string => `"${v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const kingText = (k: KingChoice | null): string => k ? `${KING_DISPLAY[k.king]}:${k.power}` : 'none';
const termOf = (status: Status, resigned: Color | null): string => resigned !== null ? 'resign' : status;

/** The game as KDGN text: tags, then one line per move number. */
export function formatTranscript(input: TranscriptInput): string {
  const { data, game } = toData(input);
  const rules = game.rules, set = setOf(rules), mode = modeOf(rules);
  const head: [string, string][] = [['Format', FORMAT]];
  const tags = { Event: 'King Down game', ...data.tags };
  for (const [k, v] of Object.entries(tags)) {
    if (!TAG_NAME.test(k)) throw new TranscriptError('header', `"${k.slice(0, 40)}" is not a tag name`);
    if (STRUCTURAL.has(k)) throw new TranscriptError('header', `the tag ${k} comes from the game`);
    if (typeof v !== 'string') throw new TranscriptError('header', `the tag ${k} is not text`);
    head.push([k, v]);
  }
  head.push(['Mode', mode], ['WhiteKing', kingText(rules.kings[0])], ['BlackKing', kingText(rules.kings[1])]);
  if (mode === 'cards' || mode === 'both') SIDES.forEach((s, c) => head.push([`${s}Hand`, rules.hands[c].map(cardToken).join(' ')]));
  SIDES.forEach((s, c) => { if (rules.piles[c].length) head.push([`${s}Pile`, rules.piles[c].map(cardToken).join(' ')]); });
  if (set.extras.length) head.push(['Rules', set.extras.join(' ')]);
  if (data.backRank) head.push(['BackRank', data.backRank]);
  head.push(['StartFEN', data.startFen], ['PlyCount', String(data.moves.length)], ['Termination', termOf(game.status, data.resigned)], ['Result', data.result]);

  const lines: string[] = [];
  let line = '';
  const h = game.history;
  for (let i = 0; i < h.length;) {
    let j = i + 1;
    while (j < h.length && h[j].pos.turn === h[i].pos.turn) j++;
    const pos = h[i].pos, n = moveNumber(pos);
    const turn = data.moves.slice(i, j).join('&');
    const names = h.slice(i, j).flatMap(x => x.move.power ? [x.move.via ? `Mirror: ${TAG_NAME_OF[x.move.power]}` : TAG_NAME_OF[x.move.power]] : []);
    const note = names.length ? ` {${names.join(', ')}}` : '';
    if (pos.turn === 0) { if (line) lines.push(line); line = `${n}. ${turn}${note}`; }
    else line = line ? `${line} ${turn}${note}` : `${n}... ${turn}${note}`;
    i = j;
  }
  line = line ? `${line} ${data.result}` : data.result;
  lines.push(line);
  return `${head.map(([k, v]) => `[${k} ${quote(v)}]`).join('\n')}\n\n${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------------------------
// Text to data.

const HEADER = /^\[([A-Za-z][A-Za-z0-9_]*)\s+"((?:[^"\\]|\\.)*)"\]$/;
const NUMBER = /^\d{1,5}\.(?:\.\.)?/;

function parseKingTag(text: string, line: number): KingChoice | null {
  return wrap('header', `line ${line}: not a king`, () => {
    const [k = '', p = ''] = text.split(':');
    const id = (Object.keys(KING_DISPLAY) as KingName[]).find(n => KING_DISPLAY[n].toLowerCase() === k.toLowerCase()) ?? k;
    return parseKing(text.trim() === 'none' ? 'none' : `${id}:${p}`);
  }, { line });
}
function parseCards(text: string, line: number): CardName[] {
  return text.split(/\s+/).filter(Boolean).map(t => {
    const id = t.toLowerCase() === 'hop' ? 'Vault' : t.toLowerCase() === 'lift' ? 'SkyLift' : t;
    const card = ALL_CARDS.find(c => c.toLowerCase() === id.toLowerCase());
    if (!card) throw new TranscriptError('header', `line ${line}: "${t.slice(0, 40)}" is not a card`, { line });
    return card;
  });
}

/** Read KDGN text. Throws a `TranscriptError` (never another error) on text that is not a transcript. */
export function parseTranscript(text: string): TranscriptData {
  if (typeof text !== 'string') throw new TranscriptError('input', 'the transcript is not text');
  if (text.length > MAX_TEXT) throw new TranscriptError('input', 'the transcript is too long');
  const rows = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const head = new Map<string, { value: string; line: number }>(), tags: Record<string, string> = {};
  let i = 0;
  for (; i < rows.length; i++) {
    const row = rows[i].trim();
    if (!row) continue;
    if (!row.startsWith('[')) break;
    const m = HEADER.exec(row);
    if (!m) throw new TranscriptError('header', `line ${i + 1}: not a tag`, { line: i + 1 });
    const [, key, raw] = m, value = raw.replace(/\\(.)/g, '$1');
    if (head.has(key)) throw new TranscriptError('header', `line ${i + 1}: the tag ${key} is there two times`, { line: i + 1 });
    head.set(key, { value, line: i + 1 });
    if (!STRUCTURAL.has(key)) tags[key] = value;
  }
  const tag = (k: string) => head.get(k);
  const format = tag('Format');
  if (format && format.value !== FORMAT) throw new TranscriptError('version', `line ${format.line}: the format ${format.value.slice(0, 20)} is not ${FORMAT}`, { line: format.line });
  const fen = tag('StartFEN');
  if (!fen) throw new TranscriptError('header', 'the StartFEN tag is missing');

  const kings: [KingChoice | null, KingChoice | null] = [null, null];
  const hands: [CardName[], CardName[]] = [[], []], piles: [CardName[], CardName[]] = [[], []];
  SIDES.forEach((s, c) => {
    const k = tag(`${s}King`), hd = tag(`${s}Hand`), pl = tag(`${s}Pile`);
    if (k) kings[c] = parseKingTag(k.value, k.line);
    if (hd) hands[c] = parseCards(hd.value, hd.line);
    if (pl) piles[c] = parseCards(pl.value, pl.line);
  });
  const ruleTag = tag('Rules');
  const extras = ruleTag ? ruleTag.value.split(/\s+/).filter(Boolean) : [];
  const rules = rulesFrom({ kings, hands, piles, extras }, ruleTag?.line);
  const mode = tag('Mode');
  if (mode && mode.value !== modeOf(rules)) throw new TranscriptError('header', `line ${mode.line}: the mode ${mode.value.slice(0, 20)} does not match the kings and hands (${modeOf(rules)})`, { line: mode.line });

  const resultTag = tag('Result')?.value ?? '*';
  if (!RESULTS.includes(resultTag as TranscriptResult)) throw new TranscriptError('header', `the result "${resultTag.slice(0, 20)}" is not 1-0, 0-1, 1/2-1/2 or *`);
  const result = resultTag as TranscriptResult;
  const term = tag('Termination');
  let resigned: Color | null = null;
  if (term?.value === 'resign') {
    if (result === '*' || result === '1/2-1/2') throw new TranscriptError('header', `line ${term.line}: a resignation needs a win for one side`, { line: term.line });
    resigned = result === '1-0' ? 1 : 0;
  }

  // The moves: drop comments, then read the tokens.
  const moves: string[] = [];
  let seenResult: string | null = null;
  for (let n = i; n < rows.length; n++) {
    let row = rows[n];
    const where = { line: n + 1 };
    if (row.trim().startsWith('[')) throw new TranscriptError('header', `line ${n + 1}: a tag after the moves`, where);
    row = row.replace(/\{[^{}]*\}/g, ' ');
    if (/[{}]/.test(row)) throw new TranscriptError('move', `line ${n + 1}: a comment has no end or holds a brace`, where);
    const semi = row.indexOf(';');
    if (semi >= 0) row = row.slice(0, semi);
    for (let token of row.split(/\s+/).filter(Boolean)) {
      if (seenResult !== null) throw new TranscriptError('move', `line ${n + 1}: a move after the result`, where);
      if (RESULTS.includes(token as TranscriptResult)) { seenResult = token; continue; }
      const num = NUMBER.exec(token);
      if (num) { token = token.slice(num[0].length); if (!token) continue; }
      for (const ply of token.split('&')) {
        if (!PLY.test(ply)) throw new TranscriptError('move', `line ${n + 1}: "${ply.slice(0, 40)}" is not a move`, { line: n + 1, ply: moves.length + 1 });
        if (moves.length >= MAX_PLIES) throw new TranscriptError('input', `more than ${MAX_PLIES} plies`, where);
        moves.push(ply);
      }
    }
  }
  if (seenResult !== null && seenResult !== result) throw new TranscriptError('result', `the moves end with ${seenResult}, but the Result tag is ${result}`);
  const plyCount = tag('PlyCount');
  if (plyCount && plyCount.value !== String(moves.length)) throw new TranscriptError('header', `line ${plyCount.line}: PlyCount is ${plyCount.value.slice(0, 10)}, but there are ${moves.length} plies`, { line: plyCount.line });
  const backRank = tag('BackRank')?.value ?? '';
  const data: TranscriptData = { tags, rules: transcriptRules(rules), startFen: fen.value, backRank, moves, resigned, result };
  // The start position must be readable now; the moves are checked by `replayTranscript`.
  wrap('fen', `line ${fen.line}: the start FEN is not valid`, () => startGame(data), { line: fen.line });
  return data;
}

// ---------------------------------------------------------------------------------------------------------------
// The replay code.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toBase64url(bytes: readonly number[]): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0), left = bytes.length - i;
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (left > 1 ? B64[(n >> 6) & 63] : '') + (left > 2 ? B64[n & 63] : '');
  }
  return s;
}
function fromBase64url(code: string): number[] {
  if (code.length % 4 === 1) throw new TranscriptError('code', 'the code has a wrong length');
  const out: number[] = [];
  for (let i = 0; i < code.length; i += 4) {
    const chunk = code.slice(i, i + 4), v = [...chunk].map(ch => B64.indexOf(ch));
    if (v.some(x => x < 0)) throw new TranscriptError('code', 'the code holds a character that is not A-Z, a-z, 0-9, - or _');
    // Strict: the unused low bits of the last character are 0, so one game has one code.
    if ((chunk.length === 2 && v[1] & 15) || (chunk.length === 3 && v[2] & 3)) throw new TranscriptError('code', 'the code has a wrong last character');
    const n = (v[0] << 18) | (v[1] << 12) | ((v[2] ?? 0) << 6) | (v[3] ?? 0);
    out.push((n >> 16) & 255);
    if (chunk.length > 2) out.push((n >> 8) & 255);
    if (chunk.length > 3) out.push(n & 255);
  }
  return out;
}
const ascii = (s: string): number[] => [...s].map(ch => {
  const c = ch.charCodeAt(0);
  if (c > 126 || c < 32) throw new TranscriptError('code', 'a code field is not plain ASCII');
  return c;
});
function fnv(bytes: readonly number[], text: string): number {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

class Writer {
  bytes: number[] = [];
  u8(n: number) { this.bytes.push(n & 255); }
  varint(n: number) { do { const b = n & 127; n = Math.floor(n / 128); this.u8(n ? b | 128 : b); } while (n); }
  text(s: string) { const b = ascii(s); this.varint(b.length); this.bytes.push(...b); }
  index(i: number, count: number) { for (let w = widthOf(count) - 1; w >= 0; w--) this.u8(i >> (8 * w)); }
}
class Reader {
  at = 0;
  constructor(readonly bytes: readonly number[]) {}
  get left() { return this.bytes.length - this.at; }
  u8(): number { if (this.at >= this.bytes.length) throw new TranscriptError('code', 'the code ends too soon'); return this.bytes[this.at++]; }
  varint(max: number): number {
    let n = 0, scale = 1;
    for (let i = 0; i < 5; i++) {
      const b = this.u8();
      n += (b & 127) * scale; scale *= 128;
      if (!(b & 128)) { if (n > max) throw new TranscriptError('code', 'a code number is too large'); return n; }
    }
    throw new TranscriptError('code', 'a code number is too long');
  }
  text(max: number): string {
    const n = this.varint(max);
    if (n > this.left) throw new TranscriptError('code', 'the code ends too soon');
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  index(count: number): number { let i = 0; for (let w = widthOf(count); w > 0; w--) i = i * 256 + this.u8(); return i; }
}
const widthOf = (count: number): number => count <= 256 ? 1 : count <= 65536 ? 2 : 3;

/** The legal moves of a position as sorted tokens: a ply's code is its index here. */
function sortedTokens(game: Game): { names: string[]; moves: Move[] } {
  const names = tokens(game.context, game.pos, game.legal);
  // Version 1 encodes an index in the original notation order, including numbered castles.
  const wire = game.legal.some(m => m.castle && m.power) ? tokens(game.context, game.pos, game.legal, true) : names;
  const order = wire.map((_, i) => i).sort((a, b) => wire[a] < wire[b] ? -1 : wire[a] > wire[b] ? 1 : 0);
  return { names: order.map(i => names[i]), moves: order.map(i => game.legal[i]) };
}

/** Version one counted free draws in its checksum and spent Black's opening action on a held move. */
function v1CheckPosition(game: Game): Position {
  let halfmove = game.pos.halfmove;
  for (let i = game.history.length - 1; i >= 0; i--) {
    const { pos, move } = game.history[i];
    if (resetsHalfmove(pos.board, move)) break;
    if (move.power === 'growthb') halfmove++;
  }
  const last = game.history.at(-1);
  const oldOpening = game.rules.secondPlayerDoubleFirstTurn && game.pos.turn === BLACK && moveNumber(game.pos) === 1 &&
    last?.pos.turn === BLACK;
  return { ...game.pos, halfmove, doubled: game.pos.doubled || oldOpening || undefined };
}

/** The game as a short URL-safe code (base64url): the start, the rules and each ply. Free-text tags stay out. */
export function encodeReplayCode(input: TranscriptInput): string {
  const { data } = toData(input);
  const game = startGame(data), set = setOf(game.rules), w = new Writer();
  const piles = set.piles.some(p => p.length > 0);
  w.u8(VERSION);
  w.u8((data.backRank ? 1 : 0) | (set.extras.length ? 2 : 0) | (piles ? 4 : 0) | ((data.resigned === null ? 0 : data.resigned + 1) << 3));
  w.text(data.backRank || data.startFen);
  for (const k of set.kings) w.u8(k ? 1 + POWERS.findIndex(p => p.king === k.king && p.power === k.power) : 0);
  const cards = (list: readonly CardName[]) => { w.varint(list.length); for (const c of list) w.u8(ALL_CARDS.indexOf(c)); };
  set.hands.forEach(cards);
  if (piles) set.piles.forEach(cards);
  if (set.extras.length) w.text(set.extras.join(' '));
  w.varint(data.moves.length);
  data.moves.forEach((token, i) => {
    if (!game.canReplayMove()) throw new TranscriptError('illegal', `ply ${i + 1}: ${token} comes after the end of the game`, { ply: i + 1 });
    const { names, moves } = sortedTokens(game);
    let at = names.indexOf(token);
    if (at < 0) { const old = legacyCastle(game, token); if (old) at = moves.indexOf(old); }
    if (at < 0) throw new TranscriptError('illegal', `ply ${i + 1}: ${token} is not a legal move`, { ply: i + 1 });
    w.index(at, names.length);
    game.play(moves[at]);
  });
  const h = fnv(w.bytes, toLegacyReplayFen(v1CheckPosition(game)));
  w.u8(h >>> 16); w.u8(h >>> 8); w.u8(h);
  return toBase64url(w.bytes);
}

/** Read a replay code. Throws a `TranscriptError` (never another error) on a code that is not one. */
export function decodeReplayCode(code: string): TranscriptData {
  if (typeof code !== 'string') throw new TranscriptError('input', 'the code is not text');
  const text = code.trim();
  if (!text) throw new TranscriptError('code', 'the code is empty');
  if (text.length > MAX_CODE) throw new TranscriptError('code', 'the code is too long');
  const bytes = fromBase64url(text), r = new Reader(bytes);
  if (bytes.length < 4) throw new TranscriptError('code', 'the code is too short');
  const version = r.u8();
  if (version !== VERSION) throw new TranscriptError('version', `the code version ${version} is not ${VERSION}`);
  const flags = r.u8();
  if (flags & ~31 || flags >> 3 === 3) throw new TranscriptError('code', 'the code flags are not valid');
  const start = r.text(512);
  const kings = [0, 1].map(() => {
    const k = r.u8();
    if (k > POWERS.length) throw new TranscriptError('code', 'the code names no king power');
    return k ? POWERS[k - 1] : null;
  }) as [KingChoice | null, KingChoice | null];
  const cards = (): CardName[] => {
    const n = r.varint(8);
    return Array.from({ length: n }, () => {
      const c = ALL_CARDS[r.u8()];
      if (!c) throw new TranscriptError('code', 'the code names no card');
      return c;
    });
  };
  const hands: [CardName[], CardName[]] = [cards(), cards()];
  const piles: [CardName[], CardName[]] = flags & 4 ? [cards(), cards()] : [[], []];
  const extras = flags & 2 ? r.text(MAX_CODE).split(' ').filter(Boolean) : [];
  const rules = rulesFrom({ kings, hands, piles, extras });
  const resigned = flags >> 3 ? (flags >> 3) - 1 as Color : null;
  let startFen = start, backRank = '';
  if (flags & 1) {
    backRank = start;
    startFen = wrap('fen', 'the back rank is not valid', () => toFen(new GameRules(rules).startPosition(start)));
  }
  const data: TranscriptData = { tags: {}, rules: transcriptRules(rules), startFen, backRank, moves: [], resigned, result: '*' };
  const game = startGame(data);
  const plies = r.varint(MAX_PLIES);
  if (plies > r.left) throw new TranscriptError('code', 'the code ends too soon');
  for (let i = 0; i < plies; i++) {
    if (!game.canReplayMove()) throw new TranscriptError('code', `ply ${i + 1} comes after the end of the game`, { ply: i + 1 });
    wrap('code', `ply ${i + 1}: the position cannot be played`, () => {
      const { names, moves } = sortedTokens(game), at = r.index(names.length);
      if (at >= names.length) throw new TranscriptError('code', `ply ${i + 1} names no legal move`, { ply: i + 1 });
      data.moves.push(names[at]);
      game.play(moves[at]);
    }, { ply: i + 1 });
  }
  // A code hashes the legacy FEN (no `s`, no `p<N>` token). Also accept the full FEN and, inside Black's
  // double opening turn, the FEN with `s` but no `p<N>`: unreleased builds hashed those.
  const body = bytes.slice(0, r.at), sum = r.left === 3 ? (r.u8() << 16) | (r.u8() << 8) | r.u8() : -1;
  const checkPos = v1CheckPosition(game);
  if (sum !== (fnv(body, toLegacyReplayFen(checkPos)) & 0xffffff) &&
      !(checkPos.doubled && sum === (fnv(body, toFenWithImplicitPly(checkPos)) & 0xffffff)) &&
      sum !== (fnv(body, toFen(checkPos)) & 0xffffff)) {
    throw new TranscriptError('checksum', 'the code check fails: the code is damaged, or it comes from another version of the game');
  }
  if (resigned !== null && !game.canReplayMove()) throw new TranscriptError('code', 'a side resigned after the end of the game');
  data.result = resultOf(game.status, game.pos.turn, resigned);
  return data;
}
