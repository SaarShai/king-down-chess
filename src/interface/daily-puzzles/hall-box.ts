import { SEAL_TITLES, setDateLabel, type DailyPuzzleState } from '../../puzzles/daily';
import { ownerWords } from '../gauntlet/view-types';
import { phoneHall } from '../play/hall/asked';
import type { Painted } from '../play/hall/painted';
import type { Key, Line, Page, View, Words } from '../play/page/frame';
import { fit, sizeOf, textScale, widthOf, write, type Tone } from '../play/page/letters';
import { text } from '../play/texts';
import { SHARE_FAILED, puzzleChronicleView, puzzleStartView, sealNodes, shareStatus, type PuzzleStartModel, type ShareReport } from './screens';

/** DAILY IN THE HALL: the stone box with three coins under the moon, as Saar approved it on 26 December. A gold coin is the puzzle in play, a silver one is solved, and a dark one comes later. When all three are solved, all are gold.
 * The words and the steps are those of the plain sheets (screens.ts). All places are dots of the 718 x 937 picture, and on a phone (`phoneStart`, `phoneDone`) of its own picture of 585 x 1266. */
const FOLDER = '/ui/lands/daily/', SIGNS = `${FOLDER}signs.webp`;
const INK = '#060911' as const, WHITE = '#f6faff' as const, PALE = '#deeaf8' as const, MIST = '#a6bad6' as const, DIM = '#5c749a' as const, GOLD = '#ffeea8' as const, RIM = '#764c16' as const;
/** The middle of each coin's name. */
const COINS = [222, 359, 496] as const;
/** In signs.webp: three rows (gold, silver, dark) of three coins of 120 x 96, and the small signs below. */
const COIN = [120, 96] as const, TICK = [0, 288, 20, 18] as const, POINT = [24, 288, 14, 14] as const, CROSS = [44, 288, 30, 30] as const, STAR = [78, 288, 14, 14] as const, SMALL = [96, 288, 16, 14] as const;
const TILE = [[178, 492], [299, 492], [422, 492]] as const;
type Sign = readonly [x: number, y: number, w: number, h: number];
const stamp = (pen: CanvasRenderingContext2D, signs: HTMLImageElement, [x, y, w, h]: Sign, left: number, top: number) => pen.drawImage(signs, x, y, w, h, left, top, w, h);
const head = (title: string, day: string, done = false): Line[] => [{ text: title, as: 'h1', word: { size: 34, x: done ? 44 : 41, y: done ? 44 : 42, anchor: 0, tone: done ? WHITE : PALE, edge: INK } }, { text: day, word: { size: done ? 18 : 20, face: 'regular', x: done ? 627 : 614, y: 46, anchor: 1, tone: PALE, edge: INK } }];
/** Gold letters lie on their own shadow. */
const gilt = { tone: GOLD, edge: RIM } as const, shade = (pen: CanvasRenderingContext2D, said: string, word: Words & { x: number; y: number }) => write(pen, said, { ...word, tone: INK, edge: INK, y: word.y + 1 });
const small = (id: string, said: string, y: number, press: () => void, size = 20, tone: Tone = MIST): Key => ({ id, at: [259, y - 26, 200, 52], text: said, word: { size, face: 'regular', y, x: 359, tone, edge: INK }, press });
const underline = (pen: CanvasRenderingContext2D, said: string, y: number, size = 20, tone = DIM) => { const w = widthOf(said, size, 'regular'); pen.fillStyle = tone; pen.fillRect(359 - Math.floor(w / 2), y + 14, w, 1); };
/** The gold stone in the middle of a line. */
const gem = (pen: CanvasRenderingContext2D, y: number, r = 3) => { pen.fillStyle = '#f0c25c'; for (let n = -r; n <= r; n++) pen.fillRect(359 - r + Math.abs(n), y + n, 2 * (r - Math.abs(n)) + 1, 1); };

// The third phone tile must always cover the symbol in the background painting.
const PHONE = '/ui/lands/rooms/phone/', OWN = `${PHONE}signs-box.webp`, PLACE = [162, 293, 426] as const, BED = [[112, 644], [233, 644], [356, 644]] as const, PAINTED = ['won-clean', 'current', undefined] as const;
/** In signs-box.webp: two ticks and a star. */
const DONE = [120, 0, 22, 20] as const, CLEAN = [122, 23, 24, 22] as const, SOLVED = [120, 50, 20, 18] as const;
function phoneHead(title: string, day: string, scale = 1): Line[] {
  const size = sizeOf(24 * scale), face = size > 24 ? 'bold' : 'regular';
  return [
    { text: title, as: 'h1', word: { size: 36, x: 28, y: 112, anchor: 0, tone: 'cream' } },
    { text: day, word: { size: fit(day, size, 440 - widthOf(title, 36), 1, face, 16).size, face, x: 489, y: 113, anchor: 1, tone: 'cream' } },
  ];
}
const phoneClose = (page: () => Page | undefined): Key => ({ id: 'close', at: [507, 77, 72, 70], text: text.close, press: () => page()?.back() });
const phoneFoot = (said: string, y: number, high: number, press: () => void, size = 28): Key => ({ id: 'earlier', at: [141, y - (high >> 1), 303, high], text: said, word: { size, x: 292, y, tone: 'cream' }, press });

/** The lid has a divider at 530. Long goals use both halves, with the title above the moon. */
function phoneGoal(title: string, goal: string, scale: number): Line[] {
  const size = sizeOf(24 * scale);
  if (size > 24) {
    const short = fit(goal, Math.min(size, 32), 306, 2, 'bold', 26), full = short.lines.length > 2;
    const made = full ? fit(goal, Math.min(size, 28), 306, 4) : short;
    return [
      { text: title, as: 'h2', word: { size: sizeOf(28 * scale), x: 292, y: full ? 204 : 487, room: full ? 500 : 330, tone: 'cream' } },
      { text: made.lines.join('\n'), word: { size: made.size, x: 292, y: full ? 465 : made.lines.length > 1 ? 550 : 566, step: full ? 41 : 34, tone: 'cream' } },
    ];
  }
  const two = [240, 280, 320].map(room => fit(goal, 24, room, 2, 'regular', room < 320 ? 24 : 20)).find(({ lines }, i) => lines.length < 3 || i > 1)!, lines = two.lines.length > 2 ? fit(goal, 20, 330, 3, 'regular', 16) : two;
  return [
    { text: title, as: 'h2', word: { size: 28, x: 292, y: 492, room: 330, tone: 'cream' } },
    { text: lines.lines.join('\n'), word: { size: lines.size, face: 'regular', x: 292, y: lines.lines.length > 2 ? 552 : lines.lines.length > 1 ? 554 : 566, step: lines.lines.length > 2 ? 24 : 28, tone: 'cream' } },
  ];
}

export interface StartActions { onBegin(): void; onEarlier?(): void; earlier?: boolean; onPick?(index: 0 | 1 | 2): void }
export function startBox(first: PuzzleStartModel, actions: StartActions): Painted<PuzzleStartModel> {
  let model = first, page: Page | undefined; const phone = phoneHall();
  const phoneStart = (): View => {
    const { state, puzzles } = model, start = puzzleStartView(model), nodes = sealNodes(state), here = puzzles[state.puzzleIndex] ?? puzzles[2], scale = textScale(), action = start.action.split(' · ')[0];
    return {
      phone: true, scene: `${PHONE}box.webp`, pictures: [SIGNS, OWN],
      words: [
        ...phoneHead(actions.earlier ? `Daily #${state.activeSetNumber}` : start.heading, actions.earlier ? setDateLabel(state.activeSetNumber) : start.day, scale),
        ...phoneGoal(here.title, ownerWords(here.prompt), scale),
        ...actions.onPick ? [] : start.stops.map((stop, i): Line => ({ text: `${nodes[i].label}, ${stop.name}`, word: { size: 20, tone: '#0000', x: 0, y: 40 } })),
      ],
      keys: [
        { id: 'start', at: [46, 900, 491, 124], text: action, name: start.action, word: { size: sizeOf(34 * scale), x: 304, y: 962, tone: 'sun' }, press: () => actions.onBegin() },
        ...actions.onPick ? puzzles.map((puzzle, i): Key => ({ id: `coin-${i}`, at: [PLACE[i] - 64, 642, 128, 189], text: `${start.stops[i].seal}: ${puzzle.title}`, press: () => actions.onPick!(i as 0 | 1 | 2) })) : [],
        ...actions.onEarlier ? [phoneFoot('Earlier sets', 1150, 86, () => actions.onEarlier!(), sizeOf(28 * scale))] : [], phoneClose(() => page),
      ],
      paint(pen, _pressed, picture) {
        const signs = picture(SIGNS), own = picture(OWN);
        nodes.forEach(({ status }, i) => {
          const wide = widthOf(SEAL_TITLES[i], 24), left = PLACE[i] - (wide >> 1);
          if (status !== PAINTED[i]) {
            const row = status === 'current' ? 0 : status === 'locked' ? 2 : 1;
            stamp(pen, signs, [COIN[0] * i, row * COIN[1], ...COIN], BED[i][0], BED[i][1]);
          }
          write(pen, SEAL_TITLES[i], { size: 24, x: PLACE[i], y: 797, tone: status === 'current' ? 'sun' : status === 'locked' ? 'mist' : 'cream' });
          if (status === 'current') { pen.fillStyle = '#e9b449'; pen.fillRect(left - 6, 816, wide + 12, 3); } else if (status !== 'locked') stamp(pen, own, DONE, left - 24, 787);
        });
      },
    };
  };
  const view = (): View => {
    if (phone) return phoneStart();
    const { state, puzzles } = model, start = puzzleStartView(model), nodes = sealNodes(state), here = puzzles[state.puzzleIndex] ?? puzzles[2], goal = ownerWords(here.prompt), lines = fit(goal, 20, 336, 2, 'regular', 16);
    const name = (i: number) => { const now = nodes[i].status === 'current', size = now ? 24 : 20, left = COINS[i] + (nodes[i].status === 'locked' ? 0 : 7) - Math.floor(widthOf(SEAL_TITLES[i], size) / 2); return { size, x: left, y: now ? 633 : nodes[i].status === 'locked' ? 632 : 630, anchor: 0, ...now ? gilt : { tone: nodes[i].status === 'locked' ? DIM : PALE, edge: INK } } as const; };
    const action: Words & { x: number; y: number } = { size: 30, x: 371, y: 769, ...gilt };
    return {
      scene: `${FOLDER}box.webp`, pictures: [SIGNS],
      words: [
        ...head(actions.earlier ? `Daily #${state.activeSetNumber}` : start.heading, actions.earlier ? setDateLabel(state.activeSetNumber) : start.day),
        { text: here.title, as: 'h2', word: { size: 28, x: 359, y: 368, room: 330, tone: WHITE, edge: INK } },
        { text: lines.lines.join('\n'), word: { size: lines.size, face: 'regular', x: 359, y: 424, step: 22, tone: PALE, edge: INK } },
        ...actions.onPick ? [] : start.stops.map((stop, i): Line => ({ text: `${nodes[i].label}, ${stop.name}`, word: { size: 20, tone: '#0000', x: 0, y: 40 } })),
      ],
      keys: [
        { id: 'start', at: [104, 706, 512, 124], text: start.action.split(' · ')[0], name: start.action, word: action, press: () => actions.onBegin() },
        ...actions.onPick ? puzzles.map((puzzle, i): Key => ({ id: `coin-${i}`, at: [TILE[i][0], 492, 120, 164], text: `${start.stops[i].seal}: ${puzzle.title}`, press: () => actions.onPick!(i as 0 | 1 | 2) })) : [],
        ...actions.onEarlier ? [small('earlier', 'Earlier sets', 889, () => actions.onEarlier!())] : [],
        { id: 'close', at: [642, 16, 60, 60], text: text.close, press: () => page?.back() },
      ],
      paint(pen, pressed, picture) {
        const signs = picture(SIGNS);
        nodes.forEach(({ status }, i) => {
          stamp(pen, signs, [COIN[0] * i, COIN[1] * (status === 'current' ? 0 : status === 'won-clean' ? 1 : 2), ...COIN], TILE[i][0], TILE[i][1]);
          const word = name(i), wide = widthOf(SEAL_TITLES[i], word.size); if (status === 'current') { shade(pen, SEAL_TITLES[i], word); pen.fillStyle = '#f0c25c'; pen.fillRect(word.x, 647, wide, 1); pen.fillStyle = RIM; pen.fillRect(word.x, 648, wide, 1); stamp(pen, signs, POINT, word.x - 20, 626); }
          write(pen, SEAL_TITLES[i], word); if (status === 'won-clean') stamp(pen, signs, TICK, word.x - 25, 624);
        });
        pen.fillStyle = '#36486a'; pen.fillRect(313, 399, 93, 1); gem(pen, 399, 2);
        shade(pen, start.action.split(' · ')[0], { ...action, y: action.y + (pressed === 'start' ? 2 : 0) }); if (actions.onEarlier) underline(pen, 'Earlier sets', 888);
        stamp(pen, signs, CROSS, 657, 30 + (pressed === 'close' ? 2 : 0));
      },
    };
  };
  return { name: 'Daily', stone: 'daily', first: view, open(opened) { page = opened; }, update(next) { model = next; void page?.swap(view()); } };
}

export interface DoneActions { openClip?(source: HTMLElement): boolean; onShare(): Promise<ShareReport | void>; onEarlier?(): void; earlier?: boolean; next?: { label: string; open(): void }; unsaved?: boolean }
export function solvedBox(first: DailyPuzzleState, actions: DoneActions, cheer?: string): Painted<DailyPuzzleState> {
  let state = first, page: Page | undefined, said = '', sharing = false;
  // What a share did is told in the place of the line below the box, so nothing moves.
  const status = document.createElement('p'); status.setAttribute('role', 'status');
  const tell = async (line: string) => { said = line; await page?.swap(view()); status.textContent = line; };
  const button = () => page?.element.querySelector<HTMLElement>('[data-key=share]');
  const share = async () => {
    if (sharing) return;
    const source = button();
    // The clip dialog gives focus back to this button. A swap would replace it.
    let opened = false;
    sharing = true;
    try {
      opened = !!(source && actions.openClip?.(source));
      if (!opened) await tell(shareStatus(await actions.onShare() ?? null));
    } catch { await tell(SHARE_FAILED); }
    finally { sharing = false; if (!opened) button()?.focus({ preventScroll: true }); }
  };
  const phone = phoneHall(), phoneDone = (): View => {
    const done = puzzleChronicleView(state, actions.unsaved), below = !actions.next || actions.unsaved ? done.next : '', middle = !actions.earlier && done.streak || cheer || '', line = (told: string) => ({ size: fit(told, 24, 520, 1, 'regular', 16).size, face: 'regular', x: 292, y: 945, tone: 'cream' } as const), prize = fit(middle, 26, 320, 2, 'bold', 18);
    return {
      phone: true, scene: `${PHONE}solved.webp`, pictures: [OWN], parts: [status],
      words: [
        ...phoneHead('Daily Puzzles', done.tag), { text: done.heading, as: 'h2', word: { size: 28, x: 292, y: 494, room: 330, tone: 'cream' } },
        ...middle ? [{ text: prize.lines.join('\n'), word: { size: prize.size, x: 292, y: prize.lines.length > 1 ? 558 : 565, step: prize.lines.length > 3 ? 19 : 28, tone: 'sun' } } satisfies Line] : [],
        ...done.seals.map((seal): Line => ({ text: `Seal ${seal.numeral}, ${seal.title}: ${seal.result}`, word: { size: 20, tone: '#0000', x: 0, y: 40 } })),
        ...below ? [{ text: below, word: said ? { ...line(below), tone: '#0000', edge: false } : line(below) } satisfies Line] : [],
      ],
      keys: [
        { id: 'share', at: [46, 1007, 493, 119], text: 'Share result', word: { size: 28, x: 304, y: 1067, tone: 'sun' }, press: () => void share() },
        ...actions.next ? [{ id: 'next', at: [122, 905, 340, 80], text: actions.next.label, word: { size: 26, x: 292, y: 945, tone: said ? '#0000' : 'cream', ...said ? { edge: false } : {} }, press: () => actions.next!.open() } satisfies Key] : [],
        ...actions.onEarlier ? [phoneFoot('Earlier sets', 1176, 74, () => actions.onEarlier!())] : [], phoneClose(() => page),
      ],
      paint(pen, _pressed, picture) {
        const own = picture(OWN);
        done.seals.forEach(({ title, result }, i) => {
          write(pen, title, { size: 24, x: PLACE[i], y: 797, tone: 'cream' });
          const star = result === 'First try', size = fit(result, 24, 104, 1, 'regular', 16).size, left = PLACE[i] + 7 - (widthOf(result, size, 'regular') >> 1);
          write(pen, result, { size, face: 'regular', x: left, y: 829, anchor: 0, tone: star ? 'sun' : 'cream' }); if (star) stamp(pen, own, CLEAN, left - 23, 818); else stamp(pen, own, SOLVED, left - 24, 818);
        });
        if (said) write(pen, said, line(said));
      },
    };
  };
  const view = (): View => {
    if (phone) return phoneDone(); const done = puzzleChronicleView(state, actions.unsaved), below = !actions.next || actions.unsaved ? done.next : '', middle = !actions.earlier && done.streak || (cheer && widthOf(cheer, 20) <= 330 ? cheer : ''), action: Words & { x: number; y: number } = { size: 24, x: 371, y: 813, ...gilt };
    return {
      scene: `${FOLDER}solved.webp`, pictures: [SIGNS], parts: [status],
      words: [
        ...head('Daily Puzzles', done.tag, true), { text: done.heading, as: 'h2', word: { size: 28, x: 359, y: 376, room: 330, tone: [WHITE, PALE], edge: INK } },
        ...middle ? [{ text: middle, word: { size: 20, x: 359, y: 433, tone: GOLD, edge: INK } } satisfies Line] : [],
        ...done.seals.map((seal): Line => ({ text: `Seal ${seal.numeral}, ${seal.title}: ${seal.result}`, word: { size: 20, tone: '#0000', x: 0, y: 40 } })),
        ...below ? [{ text: below, word: { size: 18, face: 'regular', x: 359, y: 736, tone: said ? '#0000' : PALE, edge: said ? false : INK } } satisfies Line] : [],
      ],
      keys: [
        { id: 'share', at: [104, 752, 512, 120], text: 'Share result', word: action, press: () => void share() },
        ...actions.next ? [small('next', actions.next.label, 736, () => actions.next!.open())] : [],
        ...actions.onEarlier ? [small('earlier', 'Earlier sets', 893, () => actions.onEarlier!(), 18, PALE)] : [],
        { id: 'close', at: [642, 16, 60, 60], text: text.close, press: () => page?.back() },
      ],
      paint(pen, pressed, picture) {
        const signs = picture(SIGNS);
        done.seals.forEach(({ title, result }, i) => {
          const middle = [218, 359, 500][i], star = result === 'First try', look = star ? { size: 14, face: 'bold' } as const : { size: 16, face: 'regular' } as const, wide = widthOf(result, look.size, look.face), left = middle + 10 - Math.floor(wide / 2);
          write(pen, title, { size: 18, x: middle, y: 638, tone: WHITE, edge: INK }); write(pen, result, { ...look, x: left, y: 660, anchor: 0, tone: star ? GOLD : MIST, edge: INK }); stamp(pen, signs, star ? STAR : SMALL, left - 18, 654);
        });
        if (said) write(pen, said, { size: 18, face: 'regular', x: 359, y: 736, tone: PALE, edge: INK });
        pen.fillStyle = '#36486a'; pen.fillRect(224, 408, 271, 1); gem(pen, 408); shade(pen, 'Share result', { ...action, y: action.y + (pressed === 'share' ? 2 : 0) });
        if (actions.next && !said) underline(pen, actions.next.label, 736); if (actions.onEarlier) underline(pen, 'Earlier sets', 890, 18); stamp(pen, signs, CROSS, 657, 31 + (pressed === 'close' ? 2 : 0));
      },
    };
  };
  return { name: 'Daily', stone: 'daily', first: view, open(opened) { page = opened; }, update(next) { state = next; void page?.swap(view()); } };
}
