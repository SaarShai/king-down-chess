import { still } from '../../motion/play';
import type { View } from '../page/frame';
import { write } from '../page/letters';
import { chevron } from '../field-guide/draw';
import { dotX } from '../hall/asked';
import { clockWords, SPEED_TIMES, type ClockPair } from '../solo-clock';
import { panelText, text } from '../texts';
import { EDGE, LANDS, type Picture } from './kings';
import { HANDS, REACH, sweep } from './hands';

/** YOUR CLOCK: two Pawns, one for each turn and one for the whole match. Each has its own stops, and both may stand on a time at once (solo-clock.ts). The hands of the two clocks sweep, and rest with reduced motion. */
const FOLDER = `${LANDS}clock/`, HALL = `${FOLDER}hall.webp`, PAWN = `${FOLDER}pawn.webp`;
const ROWS = {
  turn: { name: 'Each turn', values: ['off', 'turn15', 'turn30'], first: 301, y: 736, sheet: `${FOLDER}turn.webp`, top: 600, high: 110, box: [246, 600, 380, 151], pawn: 1 },
  match: { name: panelText.wholeMatch, values: ['off', 'fast', 'standard', 'long'], first: 236, y: 850, sheet: `${FOLDER}match.webp`, top: 711, high: 122, box: [176, 752, 512, 118], pawn: 2 },
} as const;
type Which = keyof typeof ROWS;

const SMALL = `${FOLDER}phone.webp`, FROM = [70, 30] as const, SMALL_ROWS = { turn: { first: 162, name: 581, y: 748, top: 603, box: [72, 602, 440, 172] }, match: { first: 97, name: 798, y: 966, top: 820, box: [27, 819, 530, 174] } } as const;
const STEP = 130;
export const valueOf = (value: ClockPair['turn'] | ClockPair['match']): string => value === 'off' ? text.off : SPEED_TIMES[value].label;
const spoken = (value: ClockPair['turn'] | ClockPair['match']) => value === 'off' ? text.off : clockWords(SPEED_TIMES[value].initialMs);
/** The stop for a place on the row, and the place of the Pawn while a finger holds it. */
export const stopAt = (x: number, which: Which, first: number = ROWS[which].first): number => Math.max(0, Math.min(ROWS[which].values.length - 1, Math.round((x - first) / STEP)));
export const heldAt = (x: number, which: Which, first: number = ROWS[which].first): number => Math.round(Math.max(first, Math.min(first + (ROWS[which].values.length - 1) * STEP, x)));

export const PHONE_CLOCK_KEY = [160, 1119, 265, 82] as const;
export function clockView({ pair, change, done, draw, phone = false }: { phone?: boolean; pair(): ClockPair; change(next: ClockPair): void; done(): void; draw(): void }): View {
  let audio: import('../../../render/pixel/gesture-sound').ClockSounds | undefined;
  void import('../../../render/pixel/gesture-sound').then(({ ClockSounds }) => {
    audio = new ClockSounds();
    audio.warm();
  }).catch(() => {});
  const held: Partial<Record<Which, number>> = {}, at = (which: Which) => Math.max(0, (ROWS[which].values as readonly string[]).indexOf(pair()[which]));
  const sliders = (Object.keys(ROWS) as Which[]).map(which => {
    const { name, values } = ROWS[which], { box: [x, y, w, h], first } = phone ? SMALL_ROWS[which] : ROWS[which], node = document.createElement('div'); node.className = 'before-slider'; node.tabIndex = 0; node.setAttribute('role', 'slider'); node.ariaLabel = name; node.ariaValueMin = '0'; node.ariaValueMax = String(values.length - 1);
    Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const say = () => { node.ariaValueNow = String(at(which)); node.ariaValueText = spoken(values[at(which)]); };
    const set = (stop: number) => {
      const to = Math.max(0, Math.min(values.length - 1, stop)), changed = to !== at(which);
      if (changed) { change({ ...pair(), [which]: values[to] } as ClockPair); say(); }
      audio?.release(changed);
      draw();
    };
    const place = (event: PointerEvent) => { if (!phone) return dotX(event.clientX); const { left, width } = node.getBoundingClientRect(); return x + (event.clientX - left) * w / width; };
    node.addEventListener('pointerdown', event => { if (event.button) return; node.setPointerCapture(event.pointerId); held[which] = heldAt(place(event), which, first); draw(); });
    node.addEventListener('pointermove', event => {
      if (held[which] === undefined) return;
      const position = heldAt(place(event), which, first);
      held[which] = position;
      audio?.slide(Math.abs((position - first) / STEP - at(which)));
      draw();
    });
    node.addEventListener('pointerup', event => { if (held[which] === undefined) return; delete held[which]; set(stopAt(place(event), which, first)); });
    node.addEventListener('pointercancel', () => { delete held[which]; audio?.release(false); draw(); });
    node.addEventListener('keydown', event => {
      const to = { ArrowRight: at(which) + 1, ArrowUp: at(which) + 1, ArrowLeft: at(which) - 1, ArrowDown: at(which) - 1, Home: 0, End: values.length - 1 }[event.key]; if (to === undefined) return; event.preventDefault(); set(to);
    });
    say(); return node;
  });
  let frame = 0, timer = 0;
  const start = () => { if (timer || still()) return; timer = window.setInterval(() => { if (!sliders[0].isConnected) { clearInterval(timer); timer = 0; return; } if (document.hidden) return; frame++; draw(); }, 1000 / 30); };
  const hands = (pen: CanvasRenderingContext2D, picture: Picture, hall: string, from: readonly [number, number]) => HANDS.forEach(({ x, y }, k) => { const dots = sweep(k, frame, picture(hall), from); if (dots) pen.putImageData(dots, x - from[0] - REACH, y - from[1] - REACH); pen.drawImage(picture(PAWN), 213, 0, 27, 31, x - from[0] - 13, y - from[1] - 13, 27, 31); });
  if (phone) return {
    phone, scene: SMALL, pictures: [PAWN], words: [{ text: 'Your clock', as: 'h1', word: { size: 34, tone: 'cream', x: 292, y: 538 } }],
    keys: [{ id: 'clock', at: PHONE_CLOCK_KEY, text: 'Done', word: { size: 36, tone: 'sun', x: 292, y: 1159 }, press: done }], parts: sliders,
    paint(pen, _pressed, picture: Picture) {
      start(); hands(pen, picture, SMALL, FROM);
      for (const which of Object.keys(ROWS) as Which[]) {
        const { name, values } = ROWS[which], { first, name: high, y, top } = SMALL_ROWS[which], x = held[which] ?? first + at(which) * STEP, stop = stopAt(x, which, first), on = stop > 0, quiet = ['#c3d2e9', '#a5b8d6'] as const;
        write(pen, name, { size: 28, tone: on ? 'cream' : quiet, edge: EDGE, x: 292, y: high }); pen.drawImage(picture(PAWN), on ? 71 : 0, 0, 71, 105, x - 35, top, 71, 105);
        if (held[which] === undefined) for (const way of [-1, 1] as const) if (values[stop + way]) chevron(pen, x + way * 45, top + 84, way, 6, on ? '#edf4ff' : '#879bbb', EDGE, 2);
        values.forEach((value, i) => write(pen, valueOf(value), { size: i === stop && on ? 28 : 24, tone: i === stop && on ? 'sun' : i === stop ? 'cream' : quiet, edge: EDGE, x: first + i * STEP, y }));
      }
    },
  };
  return {
    scene: HALL, pictures: [PAWN, ROWS.turn.sheet, ROWS.match.sheet],
    words: [{ text: 'Your clock', as: 'h1', word: { size: 30, tone: 'mist', x: 56, y: 617, anchor: 0 } }],
    // The same name as the key that opened the page: the focus goes back to it.
    keys: [{ id: 'clock', at: [286, 872, 146, 60], text: 'Done', word: { size: 36, tone: 'sun', x: 359, y: 900 }, press: done }],
    parts: sliders,
    paint(pen, _pressed, picture: Picture) {
      start();
      hands(pen, picture, HALL, [0, 0]);
      for (const which of Object.keys(ROWS) as Which[]) {
        const { first, sheet, top, high, pawn } = ROWS[which], x = held[which], stop = x === undefined ? at(which) : stopAt(x, which), on = stop > 0;
        if (x === undefined) pen.drawImage(picture(sheet), 0, stop * high, 718, high, 0, top, 718, high);
        else pen.drawImage(picture(PAWN), (on || pawn === 1 && x > first + 20 ? pawn : 0) * 71, 0, 71, 105, x - 35, top, 71, 105);
      }
      // The words come last: the row of the match reaches up behind those of the turn.
      for (const which of Object.keys(ROWS) as Which[]) {
        const { name, values, first, y } = ROWS[which], x = held[which], stop = x === undefined ? at(which) : stopAt(x, which), on = stop > 0;
        write(pen, name, { size: 20, tone: on ? 'cream' : ['#c3d2e9', '#a5b8d6'], edge: EDGE, x: 54, y, anchor: 0 });
        values.forEach((value, i) => write(pen, valueOf(value), { size: i === stop && on ? 28 : 22, tone: i === stop && on ? 'sun' : i === stop ? 'cream' : ['#c3d2e9', '#a5b8d6'], edge: EDGE, x: first + i * STEP, y }));
      }
    },
  };
}
