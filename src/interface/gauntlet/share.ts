/**
 * The Solo Gauntlet share (G3): one spoiler-free emoji grid and one 1200×630 Illuminated Folio picture of a
 * finished run. `formatGauntletShareText` and `drawGauntletShareCard` are pure. `renderGauntletShareCard`
 * draws on a new canvas (a browser canvas, or a factory that a test gives) and makes the PNG.
 * `shareGauntletResult` uses the Web Share API with the picture where the browser can share files; else it
 * downloads the PNG and copies the text. No opponent names, no opponent cards, no moves. No storage.
 */
import { copyText } from '../../clipboard';
import { kingDisplayName } from '../../king-label';
import { POWER_NAME, cardName } from '../../powers-ui';
import { LETTERS, type CardName, type PowerName } from '../../rules/engine';
import { CARD_FONTS, CARD_HEIGHT, CARD_TOKENS, CARD_WIDTH, PIECE_NAME, loadCardFonts, type CardContext } from '../play/result-share';

export const GAUNTLET_SITE = 'https://kingdown.dev/';
export const GAUNTLET_CARD_WIDTH = CARD_WIDTH;
export const GAUNTLET_CARD_HEIGHT = CARD_HEIGHT;

export type GauntletBattleOutcome = 'locked' | 'current' | 'won-clean' | 'won-retry' | 'lost';

/** The frozen summary of one run (G1 gives it; G5 passes it here as it is). */
export interface GauntletShareSummary {
  mode: 'daily' | 'practice';
  /** 'YYYY-MM-DD' for a daily run; null for practice. */
  dateKey: string | null;
  dailyNumber: number | null;
  seed: string;
  status: 'won' | 'lost';
  battlesCleared: number;
  totalBattles: 5;
  heartsLeft: number;
  maxHearts: number;
  totalTurns: number;
  /** One entry per battle, battle 1 first. */
  outcomes: readonly GauntletBattleOutcome[];
  /** The player's back rank as piece letters, file a to file h. */
  playerBack: string;
  playerKing: { king: string; power?: string } | null;
  /** The player's drafted cards, by engine ID. */
  playerHand: readonly string[];
  /** The player's star piece: a piece letter or a piece name. */
  starPiece: string | null;
  streak: number;
}

// ---------------------------------------------------------------- words

const typeOfLetter = (c: string): number => c.length === 1 ? LETTERS.indexOf(c.toUpperCase()) : -1;

/** A piece in words: "Ogre" for 'O' or 'Ogre'; '' for nothing. */
export function pieceWord(piece: string | null | undefined): string {
  if (!piece) return '';
  const t = typeOfLetter(piece);
  return t > 0 ? PIECE_NAME[t] ?? piece : piece;
}

/** A piece as its letter: 'O' for 'O' or 'Ogre'; '' for nothing or an unknown name. */
export function letterOf(piece: string | null | undefined): string {
  if (!piece) return '';
  if (piece.length === 1) return piece.toUpperCase();
  const t = Object.keys(PIECE_NAME).find(k => PIECE_NAME[Number(k)] === piece);
  return t ? LETTERS[Number(t)] : '';
}

/** A drafted card in owner words ("Vault" shows as "Hop"). */
export const handWord = (card: string): string => cardName(card as CardName);

/** "Sky King" for 'Stratus'; '' with no king. */
export const gauntletKingWord = (king: GauntletShareSummary['playerKing']): string => king ? `${kingDisplayName(king.king)} King` : '';

/** The power in owner words ("Ice Wall" for 'IceWall'); '' with none. */
const powerWord = (king: GauntletShareSummary['playerKing']): string => king?.power ? POWER_NAME[king.power as PowerName] ?? king.power : '';

const turnsWord = (n: number) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
const isDaily = (s: GauntletShareSummary) => s.mode === 'daily' && !!s.dateKey;

/** The replay address: the daily by date, or the practice run by seed. */
export function gauntletShareUrl(s: GauntletShareSummary): string {
  return isDaily(s) ? `${GAUNTLET_SITE}?daily=${s.dateKey}` : `${GAUNTLET_SITE}?gauntlet=seed:${encodeURIComponent(s.seed)}`;
}

/** The five battles, always five cells: a missing entry is a locked battle. */
const battlesOf = (s: GauntletShareSummary): GauntletBattleOutcome[] => Array.from({ length: s.totalBattles }, (_, i) => s.outcomes[i] ?? 'locked');

/** One emoji per battle: ⚔️ clean clear, 🛡️ clear after a retry, 👑 the last battle cleared, 💀 the fall, ⬜ not reached. */
export function gauntletGrid(s: GauntletShareSummary): string {
  const last = s.totalBattles - 1;
  return battlesOf(s).map((o, i) => o === 'lost' ? '💀' : o === 'won-clean' || o === 'won-retry' ? i === last ? '👑' : o === 'won-clean' ? '⚔️' : '🛡️' : '⬜').join('');
}

/** The hearts left as ❤️; 💔 when none is left. */
export const heartsGrid = (s: GauntletShareSummary): string => s.heartsLeft > 0 ? '❤️'.repeat(Math.round(s.heartsLeft)) : '💔';

/** The battle where the run fell (from 1). */
const fallenAt = (s: GauntletShareSummary): number => {
  const i = s.outcomes.indexOf('lost');
  return i >= 0 ? i + 1 : Math.min(s.totalBattles, s.battlesCleared + 1);
};

/** The card headline: "5 / 5 CLEARED" or "FALLEN AT BATTLE 3". */
export const gauntletHeadline = (s: GauntletShareSummary): string => s.status === 'won' ? `${s.battlesCleared} / ${s.totalBattles} CLEARED` : `FALLEN AT BATTLE ${fallenAt(s)}`;

/** The title line: "Daily #1 (2026-11-29)" or "Solo Gauntlet". */
const titleOf = (s: GauntletShareSummary): string => isDaily(s) ? `Daily${s.dailyNumber ? ` #${s.dailyNumber}` : ''} (${s.dateKey})` : 'Solo Gauntlet';

/**
 * The share text, Wordle style: title, the battle grid, the cleared count, hearts, turns, king and streak, and
 * the replay link. Spoiler-free: no opponent, no opponent card, no move, no square.
 */
export function formatGauntletShareText(s: GauntletShareSummary): string {
  const lines = [`King Down · ${titleOf(s)}`];
  lines.push(`${gauntletGrid(s)} · ${s.battlesCleared}/${s.totalBattles} · ${heartsGrid(s)} · ${turnsWord(Math.max(0, Math.round(s.totalTurns)))}`);
  const extra = [gauntletKingWord(s.playerKing), powerWord(s.playerKing), s.streak > 0 ? `🔥 Streak: ${s.streak}` : ''].filter(Boolean);
  if (extra.length) lines.push(extra.join(' · '));
  lines.push(gauntletShareUrl(s));
  return lines.join('\n');
}

/** The PNG name: "king-down-daily-2026-11-29.png" or "king-down-gauntlet-<seed>.png". */
export function gauntletShareFilename(s: GauntletShareSummary): string {
  const tag = isDaily(s) ? `daily-${s.dateKey}` : `gauntlet-${s.seed.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'run'}`;
  return `king-down-${tag}.png`;
}

// ---------------------------------------------------------------- the card picture

export interface GauntletCardOptions {
  /** The fibre pattern seed: the same seed draws the same picture. */
  seed?: number;
  fonts?: { title: string; reading: string };
}

/** A small seeded random source (mulberry32), so the fibres are the same on each draw. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Text with extra space between letters (Cinzel caps), aligned on x by `align`. Gives the width. */
export function spaced(ctx: CardContext, text: string, x: number, y: number, spacing: number, align: 'left' | 'center' | 'right' = 'left'): number {
  const widths = [...text].map(ch => ctx.measureText(ch).width);
  const total = widths.reduce((a, w) => a + w, 0) + spacing * Math.max(0, widths.length - 1);
  let at = align === 'left' ? x : align === 'center' ? x - total / 2 : x - total;
  const prior = ctx.textAlign;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => { ctx.fillText(ch, at, y); at += widths[i] + spacing; });
  ctx.textAlign = prior;
  return total;
}

/** A rounded rectangle path. */
function roundRect(ctx: CardContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** The width of a pill with this label. */
export function pillWidth(ctx: CardContext, label: string, fonts: Required<GauntletCardOptions>['fonts']): number {
  ctx.save();
  ctx.font = `700 16px ${fonts.title}`;
  const w = [...label].reduce((a, ch) => a + ctx.measureText(ch).width + 2, 0) + 32;
  ctx.restore();
  return w;
}

/** A pill with a caps label, centred on cx. Gives the width. */
export function pill(ctx: CardContext, label: string, cx: number, cy: number, fonts: Required<GauntletCardOptions>['fonts'], tone: 'gilt' | 'wax' | 'kraft' = 'gilt'): number {
  const T = CARD_TOKENS, w = pillWidth(ctx, label, fonts), h = 34;
  ctx.save();
  ctx.font = `700 16px ${fonts.title}`;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = tone === 'wax' ? T.wax : tone === 'kraft' ? T.core : 'rgba(201,151,63,.16)'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = tone === 'wax' ? T.waxDeep : tone === 'kraft' ? T.edge : T.gilt; ctx.stroke();
  ctx.fillStyle = tone === 'wax' ? T.core : T.ink2; ctx.textBaseline = 'middle';
  spaced(ctx, label, cx, cy + 1, 2, 'center');
  ctx.restore();
  return w;
}

/** A small crown, drawn as one path, centred on (cx, cy). */
export function crownPath(ctx: CardContext, cx: number, cy: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(cx - s, cy + s * 0.55); ctx.lineTo(cx - s, cy - s * 0.35); ctx.lineTo(cx - s * 0.5, cy + s * 0.05);
  ctx.lineTo(cx, cy - s * 0.7); ctx.lineTo(cx + s * 0.5, cy + s * 0.05); ctx.lineTo(cx + s, cy - s * 0.35);
  ctx.lineTo(cx + s, cy + s * 0.55); ctx.closePath();
}

/** A heart path centred on (cx, cy). */
function heartPath(ctx: CardContext, cx: number, cy: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.85);
  ctx.bezierCurveTo(cx - s * 1.25, cy, cx - s * 0.75, cy - s * 0.95, cx, cy - s * 0.35);
  ctx.bezierCurveTo(cx + s * 0.75, cy - s * 0.95, cx + s * 1.25, cy, cx, cy + s * 0.85);
  ctx.closePath();
}

/** An uneven wax disc path. */
export function waxDisc(ctx: CardContext, cx: number, cy: number, r: number, rnd: () => number): void {
  ctx.beginPath();
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, rr = r * (1 + (rnd() - 0.5) * 0.1);
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

/** The last battle cleared: the gold seal with the crown. */
const isCrown = (o: GauntletBattleOutcome, last: boolean) => last && (o === 'won-clean' || o === 'won-retry');

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
/** The caption under each seal. */
const SEAL_CAPTION: Readonly<Record<GauntletBattleOutcome, string>> = { 'won-clean': 'CLEAN', 'won-retry': 'RETRY', lost: 'FALLEN', current: 'NEXT', locked: '' };

/**
 * One battle seal: crimson wax for a clean clear, crimson with a gilt ring for a retry clear, gold wax with a
 * crown for the last battle, a cracked dark seal for the fall, an ink ring for a battle not reached.
 */
function battleSeal(ctx: CardContext, o: GauntletBattleOutcome, i: number, last: boolean, cx: number, cy: number, r: number, rnd: () => number, fonts: Required<GauntletCardOptions>['fonts']): void {
  const T = CARD_TOKENS, won = o === 'won-clean' || o === 'won-retry';
  if (!won && o !== 'lost') {
    ctx.save();
    ctx.lineWidth = o === 'current' ? 3 : 2; ctx.strokeStyle = o === 'current' ? T.brass : T.edge; ctx.globalAlpha = o === 'current' ? 1 : 0.85;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = T.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.round(r * 0.55)}px ${fonts.title}`;
    ctx.fillText(ROMAN[i] ?? String(i + 1), cx, cy + 2);
    ctx.restore();
  } else {
    const [hi, mid, lo] = isCrown(o, last) ? ['#e9c779', T.brass, T.brassDeep] : o === 'lost' ? ['#8a4a3c', '#6e2c22', '#4a1c15'] : ['#c4523e', T.wax, T.waxDeep];
    ctx.save();
    ctx.shadowColor = `${T.shadow}.4)`; ctx.shadowBlur = 10; ctx.shadowOffsetX = 3; ctx.shadowOffsetY = 5;
    waxDisc(ctx, cx, cy, r, rnd);
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r * 1.05);
    g.addColorStop(0, hi); g.addColorStop(0.55, mid); g.addColorStop(1, lo);
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    ctx.save();
    // The stamped ring: gilt for a retry clear, so the two clears read apart.
    ctx.lineWidth = o === 'won-retry' ? 3 : 2.5; ctx.strokeStyle = o === 'won-retry' ? T.brass : 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    if (isCrown(o, last)) {
      ctx.fillStyle = T.waxDeep; crownPath(ctx, cx, cy - 2, r * 0.42); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,232,205,.85)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.round(r * 0.55)}px ${fonts.title}`;
      ctx.fillText(ROMAN[i] ?? String(i + 1), cx, cy + 2);
    }
    if (o === 'lost') {
      // The crack: a jagged line across the seal, in paper colour.
      ctx.strokeStyle = T.page; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.2, cy - r * 1.02); ctx.lineTo(cx + r * 0.12, cy - r * 0.35); ctx.lineTo(cx - r * 0.14, cy + r * 0.15); ctx.lineTo(cx + r * 0.18, cy + r * 1.02); ctx.stroke();
    }
    ctx.restore();
  }
  const caption = isCrown(o, last) ? 'CROWN' : SEAL_CAPTION[o];
  if (caption) {
    ctx.save();
    ctx.font = `700 13px ${fonts.title}`; ctx.fillStyle = o === 'lost' ? T.waxDeep : T.ink3; ctx.textBaseline = 'alphabetic';
    spaced(ctx, caption, cx, cy + r + 28, 3, 'center');
    ctx.restore();
  }
}

/** One back-rank disc: gilt for a new piece, kraft for a classic one; a wax ring marks the star piece. */
function pieceDisc(ctx: CardContext, letter: string, cx: number, cy: number, r: number, star: boolean, fonts: Required<GauntletCardOptions>['fonts']): void {
  const T = CARD_TOKENS, t = typeOfLetter(letter), fresh = t >= 7;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  if (fresh) { g.addColorStop(0, '#e9c779'); g.addColorStop(0.6, T.brass); g.addColorStop(1, T.brassDeep); }
  else { g.addColorStop(0, T.core); g.addColorStop(1, T.page2); }
  ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = star ? 3 : 1.5; ctx.strokeStyle = star ? T.wax : fresh ? T.brassDeep : T.edge; ctx.stroke();
  ctx.fillStyle = fresh ? T.ink : T.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(r * 0.9)}px ${fonts.title}`;
  ctx.fillText(letter.toUpperCase(), cx, cy + 1);
  ctx.restore();
}

/** The folio sheet on its table: paper, fibres, and the double frame. Gives the sheet box and the frame margin. */
export function drawFolioSheet(ctx: CardContext, rnd: () => number): { sx: number; sy: number; sw: number; sh: number; m: number } {
  const T = CARD_TOKENS, W = GAUNTLET_CARD_WIDTH, H = GAUNTLET_CARD_HEIGHT;
  // The table under the folio.
  ctx.fillStyle = T.table; ctx.fillRect(0, 0, W, H);

  // The folio sheet, with a small dark cast shadow.
  const sx = 28, sy = 24, sw = W - 56, sh = H - 48;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetX = 6; ctx.shadowOffsetY = 10;
  const page = ctx.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh);
  page.addColorStop(0, T.core); page.addColorStop(0.35, T.page); page.addColorStop(1, T.page2);
  ctx.fillStyle = page; ctx.fillRect(sx, sy, sw, sh);
  ctx.restore();
  // Paper fibres: short, faint strokes, clipped to the sheet.
  ctx.save();
  ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
  ctx.lineWidth = 1;
  for (let i = 0; i < 700; i++) {
    const x = sx + rnd() * sw, y = sy + rnd() * sh, a = rnd() * Math.PI, l = 3 + rnd() * 9;
    ctx.strokeStyle = rnd() < 0.5 ? 'rgba(115,90,60,.07)' : 'rgba(255,252,240,.16)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();

  // The double ink frame with gilt corner lozenges.
  const m = 18;
  ctx.save();
  ctx.strokeStyle = T.ink2; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.rect(sx + m, sy + m, sw - 2 * m, sh - 2 * m); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = T.gilt;
  ctx.beginPath(); ctx.rect(sx + m + 7, sy + m + 7, sw - 2 * m - 14, sh - 2 * m - 14); ctx.stroke();
  ctx.fillStyle = T.gilt;
  for (const [x, y] of [[sx + m, sy + m], [sx + sw - m, sy + m], [sx + m, sy + sh - m], [sx + sw - m, sy + sh - m]]) {
    ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 8, y); ctx.lineTo(x, y + 8); ctx.lineTo(x - 8, y); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  return { sx, sy, sw, sh, m };
}

/**
 * Draw the Gauntlet card on a 1200×630 context. Pure drawing: the same summary and seed give the same calls.
 * The fonts must already be loaded for the title face to show; the fallbacks are serif. No glow: shadows are
 * dark and small.
 */
export function drawGauntletShareCard(s: GauntletShareSummary, ctx: CardContext, opts: GauntletCardOptions = {}): void {
  const T = CARD_TOKENS, fonts = opts.fonts ?? CARD_FONTS, rnd = seeded(opts.seed ?? 11);
  const W = GAUNTLET_CARD_WIDTH;
  ctx.save();
  const { sx, sy, sw, sh, m } = drawFolioSheet(ctx, rnd);

  const left = sx + 64, right = sx + sw - 64, mid = W / 2;
  // Header: the masthead, the run name and the date or seed pill.
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = T.ink; ctx.font = `700 30px ${fonts.title}`;
  spaced(ctx, 'KING DOWN', left, sy + 82, 8);
  ctx.fillStyle = T.wax; ctx.font = `700 18px ${fonts.title}`;
  const daily = isDaily(s);
  const runName = daily ? `DAILY GAUNTLET${s.dailyNumber ? ` #${String(s.dailyNumber).padStart(3, '0')}` : ''}` : 'SOLO GAUNTLET';
  spaced(ctx, runName, left, sy + 112, 4);
  ctx.restore();
  const pillText = daily ? String(s.dateKey) : `SEED ${s.seed.slice(0, 18).toUpperCase()}`;
  const pw = pillWidth(ctx, pillText, fonts);
  pill(ctx, pillText, right - pw / 2, sy + 82, fonts, 'kraft');

  // Headline, with a faint paper offset under the ink.
  const headline = gauntletHeadline(s);
  ctx.save();
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 58px ${fonts.title}`;
  ctx.fillStyle = 'rgba(251,246,234,.85)'; spaced(ctx, headline, mid + 1, sy + 186 + 2, 4, 'center');
  ctx.fillStyle = s.status === 'won' ? T.wax : T.ink; spaced(ctx, headline, mid, sy + 186, 4, 'center');
  ctx.restore();

  // Centerpiece: the five battle seals on a gilt thread.
  const battles = battlesOf(s), n = battles.length, r = 42, gap = 150, y0 = sy + 272;
  const x0 = mid - ((n - 1) * gap) / 2;
  ctx.save();
  ctx.strokeStyle = T.gilt; ctx.lineWidth = 2; ctx.globalAlpha = 0.7;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + (n - 1) * gap, y0); ctx.stroke();
  ctx.restore();
  battles.forEach((o, i) => battleSeal(ctx, o, i, i === n - 1, x0 + i * gap, y0, r, rnd, fonts));

  // Stats row: hearts, turns and the streak seal.
  const ry = sy + 384;
  ctx.save();
  const hs = 13, maxH = Math.max(s.maxHearts, s.heartsLeft, 1);
  const hx0 = left + 14;
  for (let i = 0; i < maxH; i++) {
    heartPath(ctx, hx0 + i * 36, ry, hs);
    if (i < s.heartsLeft) { ctx.fillStyle = T.wax; ctx.fill(); }
    else { ctx.lineWidth = 2; ctx.strokeStyle = T.edge; ctx.stroke(); }
  }
  ctx.textBaseline = 'middle'; ctx.font = `600 24px ${fonts.reading}`; ctx.fillStyle = T.ink2; ctx.textAlign = 'left';
  ctx.fillText(`${s.heartsLeft} / ${s.maxHearts} hearts left`, hx0 + maxH * 36 + 4, ry + 1);
  ctx.textAlign = 'center';
  ctx.fillText(turnsWord(Math.max(0, Math.round(s.totalTurns))), mid, ry + 1);
  ctx.restore();
  if (s.streak > 0) {
    const scx = right - 160;
    ctx.save();
    ctx.shadowColor = `${T.shadow}.35)`; ctx.shadowBlur = 6; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
    waxDisc(ctx, scx, ry, 24, rnd);
    const g = ctx.createRadialGradient(scx - 8, ry - 9, 2, scx, ry, 25);
    g.addColorStop(0, '#e9c779'); g.addColorStop(0.6, T.brass); g.addColorStop(1, T.brassDeep);
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.fillStyle = T.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 22px ${fonts.title}`;
    ctx.fillText(String(s.streak), scx, ry + 1);
    ctx.font = `700 15px ${fonts.title}`; ctx.fillStyle = T.ink3; ctx.textBaseline = 'middle';
    spaced(ctx, 'DAY STREAK', scx + 36, ry + 1, 3, 'left');
    ctx.restore();
  }

  // Warband and hand strip: the king, the back rank discs and the drafted cards.
  // The strip sits 6 px higher and the footer 4 px lower than the first draft, so about 10 px of paper
  // parts the Star piece line from the address.
  const wy = sy + 452;
  ctx.save();
  ctx.strokeStyle = T.gilt; ctx.globalAlpha = 0.6; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(left, wy - 34); ctx.lineTo(right, wy - 34); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 14px ${fonts.title}`; ctx.fillStyle = T.ink3;
  spaced(ctx, 'MY WARBAND', left, wy - 12, 3);
  const king = gauntletKingWord(s.playerKing), power = powerWord(s.playerKing);
  ctx.font = `700 24px ${fonts.title}`; ctx.fillStyle = T.ink; ctx.textAlign = 'left';
  ctx.fillText(king || 'Classic King', left, wy + 22);
  if (power) { ctx.font = `italic 500 19px ${fonts.reading}`; ctx.fillStyle = T.ink3; ctx.fillText(power, left, wy + 46); }
  ctx.restore();
  const back = [...s.playerBack].slice(0, 8);
  const star = letterOf(s.starPiece);
  const bx0 = left + 270, br = 19;
  back.forEach((c, i) => pieceDisc(ctx, c, bx0 + i * 44, wy + 22, br, !!star && c.toUpperCase() === star, fonts));
  if (s.starPiece) {
    ctx.save();
    ctx.textBaseline = 'alphabetic'; ctx.font = `italic 500 17px ${fonts.reading}`; ctx.fillStyle = T.ink3; ctx.textAlign = 'left';
    ctx.fillText(`Star piece: ${pieceWord(s.starPiece)}`, bx0 - br, wy + 64);
    ctx.restore();
  }
  // The hand: one card pill each, right side. Three pills fit; a hand of four shows two and "+2".
  const hand = s.playerHand.length > 3 ? [...s.playerHand.slice(0, 2).map(handWord), `+${s.playerHand.length - 2}`] : s.playerHand.map(handWord);
  ctx.save();
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 14px ${fonts.title}`; ctx.fillStyle = T.ink3;
  spaced(ctx, 'MY HAND', right, wy - 12, 3, 'right');
  ctx.restore();
  let hx = right;
  for (const card of [...hand].reverse()) {
    const w = pillWidth(ctx, card.toUpperCase(), fonts);
    pill(ctx, card.toUpperCase(), hx - w / 2, wy + 22, fonts, 'gilt');
    hx -= w + 10;
  }
  if (!hand.length) {
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.font = `italic 500 18px ${fonts.reading}`; ctx.fillStyle = T.ink3;
    ctx.fillText('No cards', right, wy + 22);
    ctx.restore();
  }

  // Footer: the replay address.
  ctx.save();
  const fy = sy + sh - m - 18;
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 22px ${fonts.title}`; ctx.fillStyle = T.wax;
  spaced(ctx, gauntletShareUrl(s).replace(/^https:\/\//, ''), mid, fy, 1, 'center');
  ctx.restore();
  ctx.restore();
}

/** The canvas the card needs: a browser canvas, or a test stand-in. */
export interface GauntletCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): unknown;
  toBlob?(cb: (blob: Blob | null) => void, type?: string): void;
}

export interface GauntletRenderOptions extends GauntletCardOptions {
  /** Makes the canvas. Default: a new <canvas> in the document. */
  createCanvas?: (width: number, height: number) => GauntletCanvas | null;
  /** The fonts to load first. Default: document.fonts. */
  fontSet?: Pick<FontFaceSet, 'load'>;
}

export interface GauntletShareCard {
  /** Null where no canvas exists (no document and no factory). */
  canvas: GauntletCanvas | null;
  /** Null where the canvas cannot make a PNG. */
  blob: Blob | null;
  text: string;
  filename: string;
}

const defaultCanvas = (w: number, h: number): GauntletCanvas | null => {
  const doc = globalThis.document;
  if (!doc) return null;
  const c = doc.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};

/** Draw the card on a new 1200×630 canvas and make the PNG. Never throws: a missing part is null. */
export async function renderGauntletShareCard(s: GauntletShareSummary, opts: GauntletRenderOptions = {}): Promise<GauntletShareCard> {
  const text = formatGauntletShareText(s), filename = gauntletShareFilename(s);
  let canvas: GauntletCanvas | null = null;
  try { canvas = (opts.createCanvas ?? defaultCanvas)(GAUNTLET_CARD_WIDTH, GAUNTLET_CARD_HEIGHT); } catch { canvas = null; }
  if (!canvas) return { canvas: null, blob: null, text, filename };
  canvas.width = GAUNTLET_CARD_WIDTH; canvas.height = GAUNTLET_CARD_HEIGHT;
  await loadCardFonts(opts.fontSet ?? (opts.createCanvas ? undefined : globalThis.document?.fonts));
  const ctx = canvas.getContext('2d') as CardContext | null;
  if (!ctx) return { canvas, blob: null, text, filename };
  try { drawGauntletShareCard(s, ctx, opts); } catch { return { canvas, blob: null, text, filename }; }
  const c = canvas;
  const blob = await new Promise<Blob | null>(resolve => {
    if (typeof c.toBlob !== 'function') { resolve(null); return; }
    try { c.toBlob(b => resolve(b), 'image/png'); } catch { resolve(null); }
  });
  return { canvas, blob, text, filename };
}

// ---------------------------------------------------------------- sharing

/**
 * 'shared': the share sheet took it. 'downloaded': the PNG downloaded (and the text copied where the clipboard
 * lets it). 'copied': the text
 * copied (no picture). 'cancelled': the person closed the share sheet; nothing else happens. 'failed': no
 * share, no download and no copy.
 */
export type GauntletShareResult = 'shared' | 'copied' | 'downloaded' | 'cancelled' | 'failed';

export interface GauntletShareEnv {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  /** Copy text; true only when the copy happened. */
  copy?: (text: string) => Promise<boolean>;
  /** Save the PNG; true when the download started. */
  download?: (blob: Blob, filename: string) => boolean | Promise<boolean>;
  /**
   * The card, or a promise of it. Start it when the result screen opens, so the share stays in the tap
   * (a slow draw inside the tap can lose the user activation). Default: drawn now.
   */
  card?: GauntletShareCard | Promise<GauntletShareCard>;
  render?: GauntletRenderOptions;
}

/** Download a blob through an <a download> link. False where no document exists. */
export function downloadBlob(blob: Blob, filename: string): boolean {
  const doc = globalThis.document;
  if (!doc || typeof URL?.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  doc.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

const defaultEnv = (): GauntletShareEnv => {
  const nav = globalThis.navigator;
  return {
    share: typeof nav?.share === 'function' ? data => nav.share(data) : undefined,
    canShare: typeof nav?.canShare === 'function' ? data => nav.canShare(data) : undefined,
    copy: text => copyText(text),
    download: downloadBlob,
  };
};

/**
 * Share the run: the system share sheet with the PNG and the text where files can be shared, else the text
 * alone. Without the share sheet (or when it fails), download the PNG and copy the text. Never throws.
 */
export async function shareGauntletResult(s: GauntletShareSummary, env: GauntletShareEnv = defaultEnv()): Promise<GauntletShareResult> {
  return sharePicture(formatGauntletShareText(s), gauntletShareFilename(s), env.card ?? (() => renderGauntletShareCard(s, env.render)), env);
}

/** No picture: the text with its link goes alone. The drawn sheet has the look of Paper, and the game has only Pixel (owner, 26 December). A Pixel picture follows. */
export const WORDS_ONLY: GauntletShareCard = { canvas: null, blob: null, text: '', filename: '' };

/** Share a text and its picture (see `shareGauntletResult`): `card` gives the picture. Never throws. */
export async function sharePicture(text: string, filename: string, card: GauntletShareCard | Promise<GauntletShareCard> | (() => Promise<GauntletShareCard>), env: Omit<GauntletShareEnv, 'card' | 'render'> = defaultEnv()): Promise<GauntletShareResult> {
  const title = 'King Down';
  let picture: GauntletShareCard = { canvas: null, blob: null, text, filename };
  try { picture = await (typeof card === 'function' ? card() : card); } catch { /* No picture: the text only. */ }
  if (env.share) {
    let data: ShareData = { title, text };
    try {
      if (picture.blob && typeof File === 'function') {
        const withFile: ShareData = { title, text, files: [new File([picture.blob], picture.filename, { type: 'image/png' })] };
        if (env.canShare?.(withFile)) data = withFile;
      }
    } catch { /* No file: share the text. */ }
    try { await env.share(data); return 'shared'; }
    catch (e) { if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelled'; }
  }
  let downloaded = false, copied = false;
  if (picture.blob) { try { downloaded = !!(await (env.download ?? downloadBlob)(picture.blob, picture.filename)); } catch { downloaded = false; } }
  try { copied = !!(await (env.copy ?? copyText)(text)); } catch { copied = false; }
  return downloaded ? 'downloaded' : copied ? 'copied' : 'failed';
}
