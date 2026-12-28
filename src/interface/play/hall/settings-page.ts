import { feedbackTitle, ideasEnabled } from '../../../ideas/feature';
import type { Setting, Settings } from '../menus';
import { aboutLinks, supportsVibration } from '../menus';
import type { Page, View, Words } from '../page/frame';
import { fit, sizeOf, textScale, widthOf, type Tone } from '../page/letters';
import { chevron, diamond, fill } from '../field-guide/draw';
import { text } from '../texts';
import { openLineupList } from '../lineup-list';
import { phoneHall } from './asked';

/** SETTINGS IN THE HALL: the ledge under the great clockwork, as Saar approved it on 26 December (settings-cogs). He took the choice of the motion speed away, so the game follows the device there.
 * Each row is one switch, and the wheels turn while the page stands: still for a player who asks the device for less motion. All places are dots of the 718 x 937 picture, and on a phone (`onPhone`) of its own picture. */
const FOLDER = '/ui/lands/rooms/', CONTROLS = `${FOLDER}controls.webp`, LEFT = 104;
const SNOW = '#f6fbff' as const, SILVER = '#d8e6f8' as const, DIM = '#7890b0' as const, EDGE = '#080c14' as const, GOLD = '#ffeea8' as const, RULE = '#364968' as const, THIN = '#141d30' as const;
/** The account at the top: what stands on the clasp, and what a press on it does. */
export interface Account { name: string; word: string; press(): void; /** The player's own page of this device, without an account. Its key is the name. */ own?(): void }
type Row = { id: Setting; text: string; on: boolean; set(on: boolean): void };
/** The clockwork: 15 pictures a second, ten seconds long, and its last picture is its first. Each picture of the film is set on true dots. Below it stands the painted one, so nothing is missing when the film does not play. */
function clockwork(phone: boolean): HTMLElement[] {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
  const film = document.createElement('video'), shown = document.createElement('canvas'), pen = shown.getContext('2d')!; const [left, top, wide, high] = phone ? [45, 36, 477, 291] : [80, 52, 544, 336]; /* On a phone the film begins one dot further left: its canvas lies on whole pixels of the page. */ Object.assign(film, { src: `${FOLDER}${phone ? 'phone/' : ''}wheels.webm`, muted: true, loop: true, playsInline: true });
  shown.width = wide; shown.height = high; shown.ariaHidden = 'true'; shown.className = 'look-film'; Object.assign(shown.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${wide}px`, height: `${high}px`, imageRendering: 'pixelated', pointerEvents: 'none' }); pen.imageSmoothingEnabled = false;
  let last = -1; const turn = () => {
    if (!shown.isConnected) { film.pause(); film.removeAttribute('src'); return; } const at = Math.floor(film.currentTime * 15);
    if (at !== last && film.readyState > 1) { last = at; if (phone) { pen.drawImage(film, -1, 0, 480, 292); pen.clearRect(0, 0, 139, 106); } else pen.drawImage(film, 0, 0, wide, high); } requestAnimationFrame(turn);
  };
  film.addEventListener('playing', () => requestAnimationFrame(turn), { once: true }); void film.play().catch(() => {}); return [shown];
}
/** `read`: the settings as they are now. `account` answers undefined over a match: his own pages and the shelf of the past matches wait at Home. */
export function settingsPage(read: () => Settings, account: () => Account | undefined, words: (href: string) => void): { first(): View; open(page: Page): void; refresh(): void } {
  const lineups = () => {
    const { lineup, lineupChanged } = read();
    if (lineupChanged) openLineupList(lineup, lineupChanged);
  };
  let page: Page | undefined; const phone = phoneHall(), film = clockwork(phone), /** The door of Sign in may stand on this page as its next step. */
    show = () => { if (page?.element.querySelector('[data-key=figures]')) void page.swap(view()); };
  const view = (): View => {
    const now = read(), own = account(), rows: Row[] = [
      { id: 'sound', text: text.sound, on: now.sound, set: now.setSound }, { id: 'music', text: 'Music', on: now.music, set: now.setMusic },
      ...now.crowd === undefined ? [] : [{ id: 'crowd', text: 'Crowd', on: now.crowd, set: now.setCrowd } satisfies Row],
      { id: 'voices', text: 'Voices', on: now.voices, set: now.setVoices }, ...supportsVibration() ? [{ id: 'vibration', text: 'Vibration', on: now.vibration, set: now.setVibration } satisfies Row] : [],
      { id: 'pause', text: text.thinkPause, on: now.thinkPause, set: now.setThinkPause },
    ];
    const look: Row[] = [{ id: 'coords', text: text.coordinates, on: now.coords, set: now.setCoords }, ...now.danger === undefined ? [] : [{ id: 'danger', text: 'Danger marks', on: now.danger, set: now.setDanger } satisfies Row]];
    // The door to the form about the whole game stands at Home only, as the account does. Its row takes the place of a heading.
    const ideas = ideasEnabled && own ? () => { void import('../ideas/scroll').then(({ feedbackView }) => page?.go(feedbackView(phone, () => page?.back())), () => { /* A later press asks again. */ }); } : undefined;
    if (phone) return onPhone(ideas, now, own, look, rows, film, words, () => page?.back(), lineups, show, view => { if (read().pieceView === view) return; now.setPieceView(view); show(); });
    // Five rows are the approved measure. One more makes all of them a little closer.
    const audio = ideas ? 662 : 695, step = Math.min(44, Math.floor((871 - audio) / (rows.length - (ideas ? 0 : 1)))), places: (Row & { y: number; h: number; size: 18 | 20 })[] = [
      ...look.map((row, i) => ({ ...row, y: 574 + 44 * i, h: 44, size: 20 as const })),
      ...rows.map((row, i) => ({ ...row, y: audio + i * step, h: step, size: 18 as const })),
    ];
    const views = [['figures', text.figures, 452], ['symbols', text.symbols, 560]] as const, links = aboutLinks(), spots = [174, 296, 420, 544];
    return {
      scene: `${FOLDER}settings.webp`, pictures: [CONTROLS], parts: film,
      words: [
        { text: text.settings, as: 'h1', word: { size: 34, x: 42, y: 45, anchor: 0, tone: SNOW, edge: EDGE } }, ...own ? [{ text: own.name, as: 'h2' as const, word: { size: 20 as const, x: LEFT, y: 421, anchor: 0 as const, tone: SNOW, edge: EDGE } }] : [],
        ...now.lineupChanged ? [] : [{ text: 'Appearance', as: 'h2' as const, word: { size: 16 as const, x: LEFT, y: 481, anchor: 0 as const, tone: DIM } }],
        { text: text.pieceView, word: { size: 20, x: LEFT, y: 531, anchor: 0, tone: SILVER, edge: EDGE } }, ...ideas ? [] : [{ text: 'Sound & Motion', as: 'h2' as const, word: { size: 16 as const, air: 1, x: LEFT, y: 661, anchor: 0 as const, tone: DIM, edge: EDGE } }],
      ],
      keys: [
        { id: 'close', at: [642, 16, 60, 60], text: 'Close settings', press: () => page?.back() },
        ...own ? [{ id: 'account', at: [441, 397, 177, 50] as const, text: own.word, word: { size: 18, x: 528, y: 419, tone: ['#ffeea8', '#f0c25c'] as const, edge: EDGE }, press: () => own.press() }] : [],
        ...own?.own ? [{ id: 'own', at: [96, 397, 330, 50] as const, text: own.name, press: own.own }] : [],
        ...now.lineupChanged ? [{ id: 'lineups', at: [96, 447, 526, 66] as const, text: 'Lineups', word: { x: LEFT, y: 481, size: 20 as const, anchor: 0 as const, tone: SILVER, edge: EDGE }, press: lineups }] : [],
        ...views.map(([value, word, x]) => ({ id: value, at: [x - 54, 513, 108, 40] as const, text: word, name: `${text.pieceView}: ${word}`, marks: { 'aria-pressed': String(now.pieceView === value) }, word: now.pieceView === value ? { size: 16, air: 1, x: x + 5, y: 527, tone: GOLD, edge: EDGE } : { size: 16, face: 'regular' as const, x, y: 530, tone: '#a6bad6' as const, edge: EDGE }, press: () => { if (read().pieceView === value) return; now.setPieceView(value); show(); } })),
        ...places.map(({ id, text: word, on, set, y, h, size }) => ({ id, at: [96, y - Math.floor(h / 2), 526, h] as const, text: word, marks: { role: 'switch', 'aria-checked': String(on) }, word: { size, x: LEFT, y, anchor: 0 as const, tone: SILVER, edge: EDGE }, press: () => { set(!on); show(); } })),
        ...ideas ? [{ id: 'ideas', at: [96, audio + rows.length * step - Math.floor(step / 2), 526, step] as const, text: feedbackTitle, word: { x: LEFT, y: audio + rows.length * step, size: 18 as const, anchor: 0 as const, tone: SILVER, edge: EDGE }, press: ideas }] : [],
        ...links.map(({ name, href }, i) => ({ id: name, at: [spots[i] - 56, 886, 112, 44] as const, text: name, marks: { role: 'link' }, word: { size: 16, face: 'regular' as const, x: spots[i], y: 909, tone: DIM, edge: EDGE }, press: () => words(href) })),
      ],
      paint(pen, pressed, picture) {
        const controls = picture(CONTROLS), line = (y: number, tone: string, spot = false) => { fill(pen, tone, LEFT, y, 511, 1); fill(pen, EDGE, LEFT, y + 1, 511, 1); if (spot) { diamond(pen, EDGE, 359, y, 4); diamond(pen, '#f0c25c', 359, y, 3); fill(pen, GOLD, 359, y - 2, 1, 2); } };
        line(451, THIN); line(508, RULE, true); line(553, THIN); line(597, THIN); line(641, RULE, true);
        if (now.lineupChanged) chevron(pen, 600, 481, 1, 7, SILVER, EDGE);
        rows.forEach((_, i) => { if (i) line(audio + i * step - Math.floor(step / 2), THIN); }); line(891, '#212e48');
        if (ideas) { const y = audio + rows.length * step; line(y - Math.floor(step / 2), THIN); chevron(pen, 600, y, 1, 7, SILVER, EDGE); }
        if (own) pen.drawImage(controls, 0, 0, 176, 46, 441, 400 + (pressed === 'account' ? 2 : 0), 176, 46);
        if (own?.own) chevron(pen, Math.round(LEFT + widthOf(own.name, 20)) + 16 + (pressed === 'own' ? 2 : 0), 421, 1, 5, '#f0c25c', EDGE, 2);
        fill(pen, EDGE, 397, 512, 219, 37); fill(pen, RULE, 398, 513, 217, 35); fill(pen, '#0c111c', 399, 514, 215, 33);
        for (const [value, word, x] of views) if (now.pieceView === value) { const l = x - 53, half = Math.ceil((widthOf(word, 16) + word.length * .75) / 2); fill(pen, '#b8822c', l, 514, 107, 33); fill(pen, '#212e48', l + 2, 516, 103, 29); fill(pen, '#f0c25c', l + 2, 516, 103, 1); fill(pen, '#f0c25c', x + 5 - half, 540, 2 * half, 1); diamond(pen, EDGE, x - half - 3, 530, 4); diamond(pen, '#f0c25c', x - half - 3, 530, 3); fill(pen, GOLD, x - half - 3, 528, 1, 2); }
        for (const { id, on, y } of places) pen.drawImage(controls, on ? 180 : 250, 0, 67, 31, 549, y - 15 + (pressed === id ? 1 : 0), 67, 31);
      },
    };
  };
  return { first: view, open(opened) { page = opened; }, refresh: show };
}


const SIGNS = '/ui/lands/sword/cloth/phone/signs.webp';
function onPhone(ideas: (() => void) | undefined, now: Settings, own: Account | undefined, look: readonly Row[], rows: readonly Row[], film: readonly HTMLElement[], words: (href: string) => void, back: () => void, lineups: () => void, show: () => void, choose: (view: Settings['pieceView']) => void): View {
  // From the ledge under the gears to the last visible row on a short phone. At 375 × 667
  // each of the eleven rows has 78 dots (44.3 CSS px). Leave space above the links:
  // touch correction can otherwise send a tap at the foot of Pause to Credits.
  // With the row of ideas one more has to fit, so all come closer: 72 dots, or 66 on a phone that can vibrate.
  const step = ideas ? 2 * Math.floor(837 / (4.5 + look.length + rows.length) / 2) : rows.length > 5 ? 70 : 78, half = step / 2, low = 1228 - half;
  const player = 373, lineup = player + step, first = lineup + step, names: Tone = 'cream';
  const second = first + look.length * step + (ideas ? half + 4 : 30), sound = second + (ideas ? half + 4 : 68), idea = sound + rows.length * step;
  const size = sizeOf(24 * textScale()), choice = Math.min(size, 28), small = size > 24 ? 'bold' as const : 'regular' as const;
  // A long switch label can use two lines within its original row. Leave the whole stud clear.
  const label = (word: string): Words => ({
    x: 73, anchor: 0, tone: names,
    ...widthOf(word, size) <= 360 ? { size } : { size: Math.min(size, 32), room: 270, most: 2, step: 34 },
  });
  const places = [...look.map((row, i) => ({ ...row, y: first + step * (i + 1) })), ...rows.map((row, i) => ({ ...row, y: sound + step * i }))], line = (text: string, x: number, y: number, size: number, tone: Tone, face: 'bold' | 'regular' = 'bold') => ({ text, word: { size, face, tone, edge: '#0d0918', x, y, anchor: 0 as const } });
  const views = [['figures', text.figures, 318, [255, 126]], ['symbols', text.symbols, 451, [386, 130]]] as const, account = fit(own?.name ?? '', 24, 230);
  return {
    phone: true, scene: `${FOLDER}phone/settings.webp`, pictures: [SIGNS], parts: film,
    words: [{ ...line(text.settings, 28, 112, 36, names), as: 'h1' }, ...own ? [{ ...line(own.name, 73, player, account.size, names), as: 'h2' as const }] : [], ...now.lineupChanged ? [] : [line('Appearance', 73, lineup, size, 'mist', small)], line(text.pieceView, 73, first, size, names), ...ideas ? [] : [{ ...line('Sound & Motion', 73, second + (size > 24 ? 21 : 18), choice, 'mist', small), as: 'h2' as const }]],
    keys: [
      { id: 'close', at: [500, 73, 78, 78], text: 'Close settings', press: back },
      ...own?.own ? [{ id: 'own', at: [66, player - half, 268, step] as const, text: own.name, press: own.own }] : [],
      ...own ? [{ id: 'account', at: own.own ? [340, player - half, 179, step] as const : [66, player - half, 453, step] as const, text: own.word, name: own.own || own.name === 'Account' ? own.word : `${own.name}, ${own.word}`, word: { size: 28, x: 431, y: player, tone: 'sun' as const }, press: () => own.press() }] : [],
      ...now.lineupChanged ? [{ id: 'lineups', at: [66, lineup - half, 453, step] as const, text: 'Lineups', word: { x: 73, y: lineup, size, anchor: 0 as const, tone: names }, press: lineups }] : [],
      ...views.map(([value, word, x, [left, wide]]) => { const on = now.pieceView === value; return { id: value, at: [left, first - half, wide, step] as const, text: word, name: `${text.pieceView}: ${word}`, marks: { 'aria-pressed': String(on) }, word: { size: choice, face: on ? 'bold' as const : small, x, y: first, tone: on ? 'sun' as const : 'mist' as const }, press: () => choose(value) }; }),
      ...places.map(({ id, text: word, on, set, y }) => ({ id, at: [66, y - half, 453, step] as const, text: word, word: label(word), marks: { role: 'switch', 'aria-checked': String(on) }, press: () => { set(!on); show(); } })),
      ...ideas ? [{ id: 'ideas', at: [66, idea - half, 453, step] as const, text: feedbackTitle, word: { x: 73, y: idea, size, anchor: 0 as const, tone: names }, press: ideas }] : [],
      ...aboutLinks().map(({ name, href }, i) => ({ id: name, at: [46 + 124 * i, low - half, 120, step] as const, text: name, marks: { role: 'link' }, word: { size: Math.min(size, 26), face: small, x: 106 + 124 * i, y: low, tone: 'mist' as const }, press: () => words(href) })),
    ],
    paint(pen, pressed, picture) {
      const signs = picture(SIGNS);
      if (now.lineupChanged) chevron(pen, 503, lineup, 1, 10, SILVER, EDGE, 4);
      if (ideas) chevron(pen, 503, idea, 1, 10, SILVER, EDGE, 4);
      for (const y of [first - half, second]) { fill(pen, '#827260', 75, y, 435, 1); diamond(pen, '#ffcc63', 292, y, 4); }
      if (own) pen.drawImage(signs, 134, 0, 24, 28, 493, player - 12 + (pressed === 'account' ? 2 : 0), 24, 28);
      if (own?.own) chevron(pen, 73 + widthOf(own.name, account.size) + 16 + (pressed === 'own' ? 2 : 0), player, 1, 6, '#ffcc63', '#0d0918', 2);
      for (const [value, word, x] of views) if (now.pieceView === value) { const wide = widthOf(word, choice); fill(pen, '#fbc656', x - (wide >> 1), first + 19, wide + 1, 2); }
      for (const { id, on, y } of places) pen.drawImage(signs, on ? 0 : 67, 0, 67, 31, 446, y - 15 + (pressed === id ? 2 : 0), 67, 31);
    },
  };
}
