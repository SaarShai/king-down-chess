/**
 * The result share card (D2): one spoiler-free line set and one 1200×630 Illuminated Folio picture of a finished
 * game. `buildResultShareText` and `summaryOfGame` are pure. `renderResultShareCard` draws on any 2D context
 * (a browser canvas or a test mock). `shareMatchResult` uses the Web Share API with the picture where the
 * browser can share files, and copies the text where it cannot. No storage.
 */
import { copyText } from '../../clipboard';
import { GameRules } from '../../game-rules';
import { checkersOf } from '../../move-text';
import { SCENES, TRY_PIECES, type TryPiece } from '../finish/scenes';
import { kingDisplayName } from '../../king-label';
import { POWER_NAME } from '../../powers-ui';
import { A, B, G, K, L, LETTERS, M, N, O, P, Q, R, S, colorOf, moveNumber, typeOf, type Color, type KingChoice, type Move, type PieceType, type Position, type Status } from '../../rules/engine';
import type { Level } from './saved';
import type { EndReason } from '../../match/protocol';

export const SHARE_URL = 'https://kingdown.dev/';
export const SHARE_TAGLINE = 'Chess with new pieces. Checkmate wins.';
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

export type ShareOutcome = 'win' | 'loss' | 'draw';
export type ShareEnding = 'checkmate' | 'resign' | 'timeout' | 'stalemate' | 'draw50' | 'drawRepetition' | 'drawMaterial' | 'agreement' | 'other';

export interface ResultShareSummary {
  /** The result for the person who shares. */
  outcome: ShareOutcome;
  ending: ShareEnding;
  /** The move number of the last action, or zero before any action. */
  turns: number;
  /** The back rank of the game, file a to file h. Both sides use it. */
  army: string;
  /** The king and power of the person who shares; null or missing in a game without powers. */
  king?: KingChoice | null;
  /** The new piece that the person who shares used most, or null. */
  signature?: PieceType | null;
  /** The computer level; missing for a game against a person. */
  level?: Level;
  /** 'person' for an online game. Default: the computer. */
  opponent?: 'computer' | 'person';
  /** The piece link that the shared result opens. */
  scene?: TryPiece;
}

/** The new pieces, in the order of the piece sheet. */
const NEW_PIECES: readonly PieceType[] = [A, S, G, M, O, L];
const CLASSIC: readonly PieceType[] = [R, N, B, Q];
export const PIECE_NAME: Readonly<Record<number, string>> = { [P]: 'Pawn', [N]: 'Knight', [B]: 'Bishop', [R]: 'Rook', [Q]: 'Queen', [K]: 'King', [A]: 'Archer', [S]: 'Beast', [G]: 'Guard', [M]: 'Maester', [O]: 'Ogre', [L]: 'Paladin' };
/** Owner vocabulary (texts.ts casual / clever / club). */
export const LEVEL_NAME: Readonly<Record<Level, string>> = { casual: 'Friendly', clever: 'Focused', club: 'Fierce' };

const typeOfLetter = (c: string) => LETTERS.indexOf(c) as PieceType;
const isNew = (t: number) => NEW_PIECES.includes(t as PieceType);

/** The new pieces of an army, each once, in sheet order. */
export const newPiecesOf = (army: string): PieceType[] => NEW_PIECES.filter(t => army.includes(LETTERS[t]));

/** "Spirit · Mercy"; '' with no king. */
export const kingLine = (king: KingChoice | null | undefined): string => king ? `${kingDisplayName(king.king)} · ${POWER_NAME[king.power] ?? king.power}` : '';

/** The army in words: "Archer, Ogre and Paladin, with classic pieces". */
export function armyLine(army: string): string {
  const names = newPiecesOf(army).map(t => PIECE_NAME[t]);
  const classic = [...army].some(c => CLASSIC.includes(typeOfLetter(c)));
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return list ? (classic ? `${list}, with classic pieces` : list) : 'Classic pieces';
}

const turnsWord = (n: number) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
const DRAW_REASON: Readonly<Partial<Record<ShareEnding, string>>> = {
  stalemate: 'by stalemate', draw50: 'with no progress', drawRepetition: 'by repetition', drawMaterial: 'with too few pieces', agreement: 'by agreement',
};

/** The headline word of the card. */
export const headlineOf = (s: Pick<ResultShareSummary, 'outcome'>): string => s.outcome === 'win' ? 'Victory' : s.outcome === 'loss' ? 'Defeat' : 'Draw';

/** One sentence: how the game ended, from the view of the person who shares. No moves, so no spoiler. */
export function resultLine(s: Pick<ResultShareSummary, 'outcome' | 'ending' | 'turns' | 'opponent'>): string {
  const turns = turnsWord(Math.max(1, Math.round(s.turns)));
  const them = s.opponent === 'person' ? 'My opponent' : 'Bot Brain';
  const reason = DRAW_REASON[s.ending];
  if (s.outcome === 'draw') return `Draw ${reason ? reason + ' ' : ''}after ${turns}.`;
  if (s.ending === 'timeout') return `${s.outcome === 'win' ? them + ' ran' : 'I ran'} out of time after ${turns}.`;
  if (s.ending === 'resign') {
    if (s.turns === 0) return `${s.outcome === 'win' ? them : 'I'} resigned before the first move.`;
    // A Bot never resigns: its king gives up his crown.
    return s.outcome === 'win' ? `I won in ${turns}. ${s.opponent === 'person' ? them + ' resigned' : 'The enemy king gave up his crown'}.` : `I resigned after ${turns}.`;
  }
  if (s.ending !== 'checkmate') return `I ${s.outcome === 'win' ? 'won' : 'lost'} in ${turns}.`;
  return s.outcome === 'win' ? `I won by checkmate in ${turns}.` : `I lost by checkmate in ${turns}.`;
}

/** The share text: result, level, king, army, star piece, tagline and link. Plain lines; no moves, no position. */
export function buildResultShareText(s: ResultShareSummary): string {
  const level = s.opponent !== 'person' && s.level ? ` (${LEVEL_NAME[s.level]})` : '';
  const lines = [`King Down · ${resultLine(s).replace(/\.$/, '')}${level}.`];
  const king = kingLine(s.king);
  if (king) lines.push(`My king: ${king}`);
  lines.push(`My army: ${armyLine(s.army)}`);
  if (s.signature && isNew(s.signature)) lines.push(`Star piece: ${PIECE_NAME[s.signature]}`);
  lines.push(SHARE_TAGLINE, SHARE_URL);
  return lines.join('\n');
}

/** The minimum a finished game gives (src/game.ts Game). */
export interface FinishedGame {
  pos: Position;
  status: Status | string;
  backRank: string;
  history: readonly { pos: Position; move: Move }[];
  /** The rules in force (Game.context). Default: the standard rules. */
  context?: GameRules;
}

/** The new piece that `player` moved most; captures break a tie. Null when no new piece moved. */
export function signatureOf(history: FinishedGame['history'], player: Color): PieceType | null {
  const score = new Map<PieceType, number>();
  for (const { pos, move } of history) {
    if (move.drop || move.pass || move.power) continue;
    const code = pos.board[move.from];
    if (!code || colorOf(code) !== player || !isNew(typeOf(code))) continue;
    score.set(typeOf(code), (score.get(typeOf(code)) ?? 0) + 100 + move.captures.length);
  }
  let best: PieceType | null = null, top = 0;
  for (const t of NEW_PIECES) if ((score.get(t) ?? 0) > top) { best = t; top = score.get(t)!; }
  return best;
}

/**
 * The piece link that a shared checkmate opens: a piece with a link that gives the check, else the one whose action
 * opened it (a Maester swap, an Ogre push, a Paladin that left the board), else the Beast.
 */
export function sceneOf({ pos, history, context = new GameRules() }: FinishedGame): TryPiece {
  const types = checkersOf(context, pos).map(check => typeOf(pos.board[check.sq]));
  const last = history.at(-1);
  const moved = last && !last.move.drop && !last.move.pass ? last.pos.board[last.move.from] : 0;
  if (moved && colorOf(moved) === last!.pos.turn) types.push(typeOf(moved));
  return types.map(type => TRY_PIECES.find(piece => SCENES[piece].type === type)).find(Boolean) ?? 'beast';
}

/**
 * The summary of a finished game for the player. `resigned` is the side that resigned (Stored save.resigned).
 * Null for a game that is still in play.
 */
export function summaryOfGame(game: FinishedGame, player: Color, extra: { resigned?: Color | null; level?: Level; king?: KingChoice | null; opponent?: 'computer' | 'person'; timedOut?: boolean; result?: { winner: Color | null; reason: EndReason } } = {}): ResultShareSummary | null {
  const resigned = extra.resigned ?? null;
  const result = extra.result;
  if (result?.reason === 'abort' || result?.reason === 'no_start' || !result && resigned === null && game.status === 'playing') return null;
  const last = game.history[game.history.length - 1]?.pos;
  const army = game.backRank || game.history[0] && backOf(game.history[0].pos) || backOf(game.pos);
  const base = { turns: last ? moveNumber(last) : 0, army, king: extra.king ?? null, signature: signatureOf(game.history, player), level: extra.level, opponent: extra.opponent ?? 'computer' } as const;
  if (result) {
    const ending = result.reason === 'resignation' ? 'resign' : result.reason === 'history' ? 'other' : result.reason;
    return { ...base, outcome: result.winner == null ? 'draw' : result.winner === player ? 'win' : 'loss', ending, scene: ending === 'checkmate' ? sceneOf(game) : 'beast' };
  }
  if (resigned !== null) return { ...base, outcome: resigned === player ? 'loss' : 'win', ending: extra.timedOut && resigned === player ? 'timeout' : 'resign', scene: 'beast' };
  if (game.status === 'checkmate') return { ...base, outcome: game.pos.turn === player ? 'loss' : 'win', ending: 'checkmate', scene: sceneOf(game) };
  const ending = (['stalemate', 'draw50', 'drawRepetition', 'drawMaterial'] as const).find(e => e === game.status) ?? 'stalemate';
  return { ...base, outcome: 'draw', ending, scene: 'beast' };
}

/** Light's first rank as letters; a missing square reads as a pawn-free gap and is skipped. */
function backOf(pos: Position): string {
  let s = '';
  for (let f = 0; f < 8; f++) { const code = pos.board[f]; if (code) s += LETTERS[typeOf(code)]; }
  return s;
}

// ---------------------------------------------------------------- the card picture

/** The context calls the card uses: a browser CanvasRenderingContext2D, or a mock in tests. */
export type CardContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'closePath' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'arc' | 'rect' | 'fill' | 'stroke' | 'fillRect'
  | 'fillText' | 'measureText' | 'translate' | 'rotate' | 'createLinearGradient' | 'createRadialGradient' | 'clip'
  | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'globalAlpha' | 'shadowColor' | 'shadowBlur' | 'shadowOffsetX' | 'shadowOffsetY' | 'lineJoin' | 'lineCap'>;

/** Papercraft Direction A tokens (paper-skin-tokens.css). */
export const CARD_TOKENS = Object.freeze({
  table: '#2a1a12', tableEdge: '#3d281b', page: '#f2e9d6', page2: '#e9dcc1', core: '#fbf6ea', kraft: '#d7c6a1', edge: '#cdb994', anchor: '#736853',
  ink: '#33251a', ink2: '#5c4632', ink3: '#6e5a45', brass: '#c9973f', brassDeep: '#9a6f2c', gilt: '#a37d35', wax: '#9b3324', waxDeep: '#7a2518',
  teal: '#2f6f73', shadow: 'rgba(70,48,28,', charcoal: '#3a332d',
});
export const CARD_FONTS = Object.freeze({ title: "Cinzel, 'Trajan Pro', 'Times New Roman', serif", reading: "'Alegreya Sans', 'Gill Sans', system-ui, sans-serif" });

export interface CardOptions {
  /** The fibre and deckle pattern seed: the same seed draws the same picture. */
  seed?: number;
  fonts?: { title: string; reading: string };
}

/** A small seeded random source (mulberry32), so the deckle and fibres are the same on each draw. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Text with extra space between letters (Cinzel caps), aligned on x by `align`. */
function spaced(ctx: CardContext, text: string, x: number, y: number, spacing: number, align: 'left' | 'center' | 'right' = 'left'): number {
  const widths = [...text].map(ch => ctx.measureText(ch).width);
  const total = widths.reduce((a, w) => a + w, 0) + spacing * Math.max(0, text.length - 1);
  let at = align === 'left' ? x : align === 'center' ? x - total / 2 : x - total;
  const prior = ctx.textAlign;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => { ctx.fillText(ch, at, y); at += widths[i] + spacing; });
  ctx.textAlign = prior;
  return total;
}

/** A torn-paper outline around a rectangle. */
function deckle(ctx: CardContext, x: number, y: number, w: number, h: number, rnd: () => number, amp = 3.2, stepPx = 7): void {
  const pts: [number, number][] = [];
  const side = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(len / stepPx));
    for (let i = 0; i < n; i++) { const t = i / n, d = (rnd() - 0.5) * 2 * amp; pts.push([x0 + (x1 - x0) * t + nx * d, y0 + (y1 - y0) * t + ny * d]); }
  };
  side(x, y, x + w, y, 0, -1); side(x + w, y, x + w, y + h, 1, 0); side(x + w, y + h, x, y + h, 0, 1); side(x, y + h, x, y, -1, 0);
  ctx.beginPath();
  pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
  ctx.closePath();
}

/** A roundel for one back-rank piece: gilt for a new piece, kraft for a classic one, with its name below. */
function pieceToken(ctx: CardContext, t: PieceType, cx: number, cy: number, r: number, fonts: CardOptions['fonts'] & {}, star: boolean): void {
  const T = CARD_TOKENS, fresh = isNew(t), name = PIECE_NAME[t] ?? '';
  ctx.save();
  ctx.shadowColor = `${T.shadow}.35)`; ctx.shadowBlur = 6; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  if (fresh) { g.addColorStop(0, '#e9c779'); g.addColorStop(0.6, T.brass); g.addColorStop(1, T.brassDeep); }
  else { g.addColorStop(0, T.core); g.addColorStop(1, T.page2); }
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.lineWidth = star ? 3 : 1.5; ctx.strokeStyle = star ? T.wax : fresh ? T.brassDeep : T.edge;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = fresh ? 'rgba(251,246,234,.55)' : 'rgba(115,104,83,.35)';
  ctx.beginPath(); ctx.arc(cx, cy, r - 5, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = fresh ? T.ink : T.ink2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(r * 0.88)}px ${fonts.title}`;
  ctx.fillText(LETTERS[t] ?? '', cx, cy + 1);
  ctx.font = `${fresh ? 700 : 500} 17px ${fonts.reading}`;
  ctx.fillStyle = fresh ? T.ink : T.ink3;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name, cx, cy + r + 24);
  ctx.restore();
}

/** The wax seal: an uneven disc, a raised rim and a stamped mark. */
function waxSeal(ctx: CardContext, cx: number, cy: number, r: number, outcome: ShareOutcome, mark: string, rnd: () => number, fonts: CardOptions['fonts'] & {}): void {
  const T = CARD_TOKENS;
  const [hi, mid, lo] = outcome === 'draw' ? ['#d9ad5a', T.brass, T.brassDeep] : outcome === 'win' ? ['#c4523e', T.wax, T.waxDeep] : ['#8a4a3c', '#6e2c22', '#4a1c15'];
  // Gold ribbon tails behind the seal for a victory.
  if (outcome === 'win') for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(dir * 0.32);
    ctx.shadowColor = `${T.shadow}.3)`; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(22, 0); ctx.lineTo(24, r + 70); ctx.lineTo(0, r + 52); ctx.lineTo(-24, r + 70); ctx.closePath();
    const rg = ctx.createLinearGradient(-24, 0, 24, 0); rg.addColorStop(0, T.brassDeep); rg.addColorStop(0.5, '#e2bd6b'); rg.addColorStop(1, T.brassDeep);
    ctx.fillStyle = rg; ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.shadowColor = `${T.shadow}.45)`; ctx.shadowBlur = 14; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 7;
  ctx.beginPath();
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, rr = r * (1 + (rnd() - 0.5) * 0.09);
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r * 1.05);
  g.addColorStop(0, hi); g.addColorStop(0.55, mid); g.addColorStop(1, lo);
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  // Raised rim and the stamped ring.
  ctx.save();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.arc(cx + 1, cy + 2, r * 0.74, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,235,210,.28)';
  ctx.beginPath(); ctx.arc(cx - 1, cy - 1, r * 0.74, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(r * 0.66)}px ${fonts.title}`;
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillText(mark, cx + 2, cy + 14);
  ctx.fillStyle = 'rgba(255,232,205,.82)'; ctx.fillText(mark, cx, cy + 12);
  ctx.font = `700 11px ${fonts.title}`;
  ctx.fillStyle = 'rgba(255,232,205,.7)';
  spaced(ctx, 'KING DOWN', cx, cy - r * 0.36, 2.5, 'center');
  ctx.restore();
}

/**
 * Draw the share card on a 1200×630 context. Pure drawing: the same summary and seed give the same calls.
 * The fonts must already be loaded (document.fonts.load) for the title face to show; the fallbacks are serif.
 */
export function renderResultShareCard(summary: ResultShareSummary, ctx: CardContext, opts: CardOptions = {}): void {
  const T = CARD_TOKENS, fonts = opts.fonts ?? CARD_FONTS, rnd = seeded(opts.seed ?? 7);
  const W = CARD_WIDTH, H = CARD_HEIGHT;
  ctx.save();
  // The table under the sheet: the dark surround with a lamp glow.
  const table = ctx.createRadialGradient(W * 0.38, H * 0.2, 40, W * 0.5, H * 0.5, W * 0.75);
  table.addColorStop(0, '#4a3222'); table.addColorStop(1, T.table);
  ctx.fillStyle = table; ctx.fillRect(0, 0, W, H);

  // The folio sheet: deckled, with a cast shadow to the lower right.
  const sx = 34, sy = 30, sw = W - 68, sh = H - 60;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 26; ctx.shadowOffsetX = 10; ctx.shadowOffsetY = 14;
  deckle(ctx, sx, sy, sw, sh, rnd);
  const page = ctx.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh);
  page.addColorStop(0, T.core); page.addColorStop(0.35, T.page); page.addColorStop(1, T.page2);
  ctx.fillStyle = page; ctx.fill();
  ctx.restore();
  ctx.save();
  deckle(ctx, sx, sy, sw, sh, seeded(opts.seed ?? 7));
  ctx.clip();
  // Paper fibres: short, faint strokes.
  ctx.lineWidth = 1;
  for (let i = 0; i < 900; i++) {
    const x = sx + rnd() * sw, y = sy + rnd() * sh, a = rnd() * Math.PI, l = 3 + rnd() * 9;
    ctx.strokeStyle = rnd() < 0.5 ? 'rgba(115,90,60,.07)' : 'rgba(255,252,240,.18)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  // A soft lamp from the upper left.
  const lamp = ctx.createRadialGradient(sx + 140, sy + 60, 20, sx + 300, sy + 160, 700);
  lamp.addColorStop(0, 'rgba(255,250,236,.45)'); lamp.addColorStop(1, 'rgba(255,250,236,0)');
  ctx.fillStyle = lamp; ctx.fillRect(sx, sy, sw, sh);
  ctx.restore();

  // Illuminated double rule.
  const m = 22;
  ctx.save();
  ctx.strokeStyle = T.gilt; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.rect(sx + m, sy + m, sw - 2 * m, sh - 2 * m); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = T.ink3; ctx.globalAlpha = 0.55;
  ctx.beginPath(); ctx.rect(sx + m + 7, sy + m + 7, sw - 2 * m - 14, sh - 2 * m - 14); ctx.stroke();
  ctx.globalAlpha = 1;
  // Corner lozenges.
  ctx.fillStyle = T.gilt;
  for (const [x, y] of [[sx + m, sy + m], [sx + sw - m, sy + m], [sx + m, sy + sh - m], [sx + sw - m, sy + sh - m]]) {
    ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 9, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 9, y); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  const left = sx + 78, top = sy + 66;
  // Masthead.
  ctx.save();
  ctx.fillStyle = T.ink2; ctx.textBaseline = 'alphabetic'; ctx.font = `700 22px ${fonts.title}`;
  spaced(ctx, 'KING DOWN', left, top + 18, 7);
  ctx.fillStyle = T.gilt; ctx.fillRect(left, top + 32, 64, 2);
  ctx.restore();

  // Headline and the result line.
  const headline = headlineOf(summary);
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 104px ${fonts.title}`;
  ctx.fillStyle = 'rgba(251,246,234,.8)'; spaced(ctx, headline.toUpperCase(), left + 1, top + 150 + 2, 6);
  ctx.fillStyle = summary.outcome === 'win' ? T.wax : summary.outcome === 'loss' ? T.ink : T.brassDeep;
  spaced(ctx, headline.toUpperCase(), left, top + 150, 6);
  ctx.font = `500 32px ${fonts.reading}`;
  ctx.fillStyle = T.ink;
  const level = summary.opponent !== 'person' && summary.level ? ` · ${LEVEL_NAME[summary.level]}` : '';
  const line = level ? `${resultLine(summary).replace(/\.$/, '')}${level}` : resultLine(summary);
  ctx.fillText(line, left + 4, top + 202);
  const king = kingLine(summary.king);
  if (king) {
    ctx.font = `italic 500 24px ${fonts.reading}`; ctx.fillStyle = T.ink3;
    ctx.fillText(`My king: ${king}`, left + 4, top + 238);
  }
  ctx.restore();

  // The army: the eight back-rank pieces, left to right.
  const army = [...summary.army].slice(0, 8).map(typeOfLetter).filter(t => t > 0);
  const star = summary.signature && isNew(summary.signature) ? summary.signature : null;
  ctx.save();
  ctx.font = `700 15px ${fonts.title}`; ctx.fillStyle = T.ink3; ctx.textBaseline = 'alphabetic';
  spaced(ctx, 'MY ARMY', left + 4, top + 300, 4);
  ctx.restore();
  const r = 33, gap = 86;
  army.forEach((t, i) => pieceToken(ctx, t, left + 38 + i * gap, top + 352, r, fonts, t === star));

  // The seal on the right, with the star piece under it.
  const scx = sx + sw - 205, scy = sy + 205;
  const mark = star ? (LETTERS[star] ?? 'K') : 'K';
  waxSeal(ctx, scx, scy, 96, summary.outcome, mark, rnd, fonts);
  if (star) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 15px ${fonts.title}`; ctx.fillStyle = T.ink3;
    spaced(ctx, 'STAR PIECE', scx, scy + 175, 4, 'center');
    ctx.font = `700 34px ${fonts.title}`; ctx.fillStyle = T.ink;
    ctx.fillText(PIECE_NAME[star], scx, scy + 214);
    ctx.restore();
  }

  // Footer: the tagline and the address.
  ctx.save();
  const fy = sy + sh - m - 30;
  ctx.strokeStyle = T.gilt; ctx.globalAlpha = 0.6; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(left, fy - 34); ctx.lineTo(sx + sw - 78, fy - 34); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 500 24px ${fonts.reading}`; ctx.fillStyle = T.ink2; ctx.textAlign = 'left';
  ctx.fillText(SHARE_TAGLINE, left, fy);
  ctx.font = `700 26px ${fonts.title}`; ctx.fillStyle = T.wax;
  spaced(ctx, 'kingdown.dev', sx + sw - 78, fy, 2, 'right');
  ctx.restore();
  ctx.restore();
}

/** Load the two card faces before drawing (the app CSS declares them). Never throws. */
export async function loadCardFonts(fonts: Pick<FontFaceSet, 'load'> | undefined = globalThis.document?.fonts): Promise<void> {
  if (!fonts) return;
  await Promise.all(['700 104px Cinzel', '500 32px "Alegreya Sans"', 'italic 500 24px "Alegreya Sans"', '700 17px "Alegreya Sans"'].map(f => fonts.load(f).catch(() => [])));
}

/** The card as a PNG blob, drawn on a new canvas. Null where no canvas or no PNG encoder exists. */
export async function resultShareBlob(summary: ResultShareSummary, doc: Document | undefined = globalThis.document, opts: CardOptions = {}): Promise<Blob | null> {
  if (!doc) return null;
  await loadCardFonts(doc.fonts);
  const canvas = doc.createElement('canvas');
  canvas.width = CARD_WIDTH; canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  renderResultShareCard(summary, ctx, opts);
  return new Promise(resolve => { try { canvas.toBlob(b => resolve(b), 'image/png'); } catch { resolve(null); } });
}

// ---------------------------------------------------------------- sharing

export type ShareResult = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';
export interface ShareEnv {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  /** Copy text; true only when the copy happened (src/clipboard.ts copyText). */
  copy?: (text: string) => Promise<boolean>;
  download?: (blob: Blob, name: string) => boolean;
  /** The card picture, or a promise of it. Start it when the result card opens, so the share stays in the tap. */
  card?: Blob | null | Promise<Blob | null>;
}

export const resultShareEnvironment = (card?: Blob | null): ShareEnv => {
  const nav = globalThis.navigator;
  return {
    share: typeof nav?.share === 'function' ? data => nav.share(data) : undefined,
    canShare: typeof nav?.canShare === 'function' ? data => nav.canShare(data) : undefined,
    copy: text => copyText(text),
    card,
    download(blob, name) {
      const link = document.createElement('a');
      if (!('download' in link)) return false;
      const href = URL.createObjectURL(blob);
      link.href = href; link.download = name;
      document.body.append(link);
      try { link.click(); return true; }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(href), 10_000); }
    },
  };
};

/**
 * Share the result: the system share sheet with the PNG where files can be shared, else the text alone,
 * else download the picture or copy the text. A closed share sheet is 'cancelled'. Never throws.
 */
export async function shareMatchResult(summary: ResultShareSummary, env: ShareEnv = resultShareEnvironment()): Promise<ShareResult> {
  return sharePayload(summary.outcome, buildResultShareText(summary), env);
}

/** A preview can hand off exactly the words and file the player saw. */
export async function sharePayload(outcome: ShareOutcome, text: string, env: ShareEnv): Promise<ShareResult> {
  const title = 'King Down', name = `king-down-${outcome}.png`;
  let blob: Blob | null | undefined;
  try { blob = await env.card; } catch { /* Share without a picture. */ }
  if (env.share) {
    let data: ShareData = { title, text };
    try {
      if (blob && typeof File === 'function') {
        const file = new File([blob], name, { type: 'image/png' });
        const withFile: ShareData = { title, text, files: [file] };
        if (env.canShare?.(withFile)) data = withFile;
      }
    } catch { /* No picture: share the text. */ }
    try { await env.share(data); return 'shared'; }
    catch (e) { if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelled'; }
  }
  if (blob && env.download) {
    try { if (env.download(blob, name)) return 'downloaded'; } catch { /* Try the clipboard. */ }
  }
  try { return (await (env.copy ?? copyText)(text)) ? 'copied' : 'failed'; }
  catch { return 'failed'; }
}
