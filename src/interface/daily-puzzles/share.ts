/**
 * The Daily Puzzles share: the spoiler-free text of src/puzzles/daily.ts and one 1200×630 Illuminated Folio
 * picture with the three wax seals I, II and III. No board, no move, no square. No storage.
 */
import { CARD_FONTS, CARD_TOKENS, loadCardFonts, type CardContext } from '../play/result-share';
import {
  GAUNTLET_CARD_HEIGHT, GAUNTLET_CARD_WIDTH, crownPath, drawFolioSheet, pill, pillWidth, seeded, sharePicture, spaced, waxDisc,
  type GauntletCanvas, type GauntletShareCard, type GauntletShareEnv, type GauntletShareResult,
} from '../gauntlet/share';
import { DAILY_PUZZLES_SITE, SEAL_NUMERALS, SEAL_TITLES, dailyShareText, setDateLabel, type DailyPuzzleState } from '../../puzzles/daily';

export const dailyShareFilename = (s: DailyPuzzleState): string => `king-down-daily-${s.activeSetNumber}.png`;

const TEAL_INK = '#244952';
type Fonts = { title: string; reading: string };

/** The width of `text` drawn by `spaced` with the current font. */
const spacedWidth = (ctx: CardContext, text: string, spacing: number): number =>
  [...text].reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + spacing * Math.max(0, [...text].length - 1);
/** The link under the card, in its true case: a typed `?DAILY=1` does not open the puzzles. */
export const cardLink = (): string => DAILY_PUZZLES_SITE.replace(/^https:\/\//, '');

/** One big seal: gold wax with a crown on Seal III, gold wax for a clean solve, teal wax for a retry. */
function seal(ctx: CardContext, result: 'clean' | 'retry' | undefined, i: number, cx: number, cy: number, r: number, rnd: () => number, fonts: Fonts): void {
  const T = CARD_TOKENS;
  if (!result) {
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = T.edge;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = T.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.round(r * 0.5)}px ${fonts.title}`;
    ctx.fillText(SEAL_NUMERALS[i], cx, cy + 2);
    ctx.restore();
    return;
  }
  const [hi, mid, lo] = result === 'clean' ? ['#ffe9aa', '#d69b4b', '#835721'] : ['#90b7b4', '#3f7e7c', TEAL_INK];
  ctx.save();
  ctx.shadowColor = `${T.shadow}.4)`; ctx.shadowBlur = 12; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 6;
  waxDisc(ctx, cx, cy, r, rnd);
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r * 1.05);
  g.addColorStop(0, hi); g.addColorStop(0.55, mid); g.addColorStop(1, lo);
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.74, 0, Math.PI * 2); ctx.stroke();
  const ink = result === 'clean' ? '#442810' : '#fff6df';
  if (i === 2) { ctx.fillStyle = ink; crownPath(ctx, cx, cy - r * 0.2, r * 0.3); ctx.fill(); }
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.round(r * (i === 2 ? 0.36 : 0.5))}px ${fonts.title}`;
  ctx.fillText(SEAL_NUMERALS[i], cx, i === 2 ? cy + r * 0.3 : cy + 2);
  ctx.restore();
}

/** Draw the card on a 1200×630 context. Pure drawing: the same state and seed give the same calls. */
export function drawDailyShareCard(s: DailyPuzzleState, ctx: CardContext, opts: { seed?: number; fonts?: Fonts } = {}): void {
  const T = CARD_TOKENS, fonts = opts.fonts ?? CARD_FONTS, rnd = seeded(opts.seed ?? 7);
  const W = GAUNTLET_CARD_WIDTH;
  ctx.save();
  const { sx, sy, sw, sh, m } = drawFolioSheet(ctx, rnd);
  const left = sx + 64, right = sx + sw - 64, mid = W / 2;

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = T.ink; ctx.font = `700 30px ${fonts.title}`;
  spaced(ctx, 'KING DOWN', left, sy + 82, 8);
  ctx.fillStyle = TEAL_INK; ctx.font = `700 18px ${fonts.title}`;
  spaced(ctx, `DAILY PUZZLES #${s.activeSetNumber}`, left, sy + 112, 4);
  ctx.restore();
  const tag = setDateLabel(s.activeSetNumber).toUpperCase();
  pill(ctx, tag, right - pillWidth(ctx, tag, fonts) / 2, sy + 82, fonts, 'kraft');

  const headline = `${s.results.length} / 3 SEALED`;
  ctx.save();
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 58px ${fonts.title}`;
  ctx.fillStyle = 'rgba(251,246,234,.85)'; spaced(ctx, headline, mid + 1, sy + 186 + 2, 4, 'center');
  ctx.fillStyle = TEAL_INK; spaced(ctx, headline, mid, sy + 186, 4, 'center');
  ctx.restore();

  // The three seals on a gilt thread, with the seal titles and the results under them.
  const r = 64, gap = 270, y0 = sy + 300, x0 = mid - gap;
  ctx.save();
  ctx.strokeStyle = T.gilt; ctx.lineWidth = 2; ctx.globalAlpha = 0.7;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 2 * gap, y0); ctx.stroke();
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    const cx = x0 + i * gap, result = s.results[i];
    seal(ctx, result, i, cx, y0, r, rnd, fonts);
    ctx.save();
    // 20 px and 16 px: the words stay legible when a chat shows the card at a third of its size.
    ctx.textBaseline = 'alphabetic'; ctx.font = `700 20px ${fonts.title}`; ctx.fillStyle = T.ink2;
    spaced(ctx, SEAL_TITLES[i].toUpperCase(), cx, y0 + r + 38, 3, 'center');
    ctx.font = `700 16px ${fonts.title}`; ctx.fillStyle = result === 'retry' ? TEAL_INK : T.ink2;
    spaced(ctx, result === 'clean' ? 'FIRST TRY' : result === 'retry' ? 'SOLVED' : '', cx, y0 + r + 64, 3, 'center');
    ctx.restore();
  }

  // The streak seal and its words, centred as one group.
  if (s.streak > 0) {
    const label = 'DAY STREAK', ry = sy + 486;
    ctx.save(); ctx.font = `700 18px ${fonts.title}`;
    const group = 48 + 14 + spacedWidth(ctx, label, 3);
    ctx.restore();
    const scx = mid - group / 2 + 24;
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
    ctx.font = `700 18px ${fonts.title}`; ctx.fillStyle = T.ink2;
    spaced(ctx, label, scx + 24 + 14, ry + 1, 3, 'left');
    ctx.restore();
  }

  ctx.save();
  const fy = sy + sh - m - 18;
  ctx.textBaseline = 'alphabetic'; ctx.font = `700 26px ${fonts.reading}`; ctx.fillStyle = TEAL_INK;
  spaced(ctx, cardLink(), mid, fy, 0.5, 'center');
  ctx.restore();
  ctx.restore();
}

/** Draw the card on a new 1200×630 canvas and make the PNG. Never throws: a missing part is null. */
export async function renderDailyShareCard(s: DailyPuzzleState, createCanvas?: (w: number, h: number) => GauntletCanvas | null): Promise<GauntletShareCard> {
  const text = dailyShareText(s), filename = dailyShareFilename(s);
  let canvas: GauntletCanvas | null = null;
  try {
    canvas = createCanvas ? createCanvas(GAUNTLET_CARD_WIDTH, GAUNTLET_CARD_HEIGHT) : globalThis.document ? Object.assign(document.createElement('canvas'), { width: GAUNTLET_CARD_WIDTH, height: GAUNTLET_CARD_HEIGHT }) : null;
  } catch { canvas = null; }
  if (!canvas) return { canvas: null, blob: null, text, filename };
  await loadCardFonts(createCanvas ? undefined : globalThis.document?.fonts);
  const ctx = canvas.getContext('2d') as CardContext | null;
  if (!ctx) return { canvas, blob: null, text, filename };
  try { drawDailyShareCard(s, ctx); } catch { return { canvas, blob: null, text, filename }; }
  const c = canvas;
  const blob = await new Promise<Blob | null>(resolve => {
    if (typeof c.toBlob !== 'function') { resolve(null); return; }
    try { c.toBlob(b => resolve(b), 'image/png'); } catch { resolve(null); }
  });
  return { canvas, blob, text, filename };
}

/** Share the result: the share sheet with the picture, or a PNG download and a copy of the text. */
export const shareDailyResult = (s: DailyPuzzleState, card: Promise<GauntletShareCard>, env?: Omit<GauntletShareEnv, 'card' | 'render'>): Promise<GauntletShareResult> =>
  sharePicture(dailyShareText(s), dailyShareFilename(s), card, env);
