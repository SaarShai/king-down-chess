import { bring, type Key, type View } from '../page/frame';
import { widthOf, write } from '../page/letters';
import { figure, fill, lit, oval } from './draw';
import { moveRow, rowLayout, type RowKind } from './row-motion';
import { PAPER } from './guide-tabs';

export interface Choice extends Pick<Key, 'id' | 'text' | 'press'> {
  current: boolean;
  figure?: string;
  art?: string;
}

/** The optional final item supplies its own artwork, measured in the same Guide dots as its key. */
export interface LastPlace { key: Key; paint(pen: CanvasRenderingContext2D, pressed: string): void }
interface Previous { name: string; selected: number; stop(): number }

export function guideRow(phone: boolean, name: string, kind: RowKind, choices: Choice[], previous?: Previous, last?: LastPlace) {
  const items = [...choices];
  if (last) items.push({ ...last.key, current: last.key.marks?.['aria-current'] === 'true' });
  const selected = items.findIndex(item => item.current);
  const layout = rowLayout(phone, kind, items.length);
  const { left, top, width, height, pitch, stops, reveal } = layout;
  const prior = previous?.name === name ? previous.stop() : 0;
  const start = previous?.name === name && previous.selected === selected ? prior : reveal(selected, prior);
  let offset = stops[start], motion: ReturnType<typeof moveRow> | undefined;
  let list: HTMLElement, redraw: (() => void) | undefined;
  const keys = items.map(({ id, text, current, press }, i): Key => ({
    id, text, press, at: [i * pitch, 0, pitch, height],
    marks: { 'data-guide-item': '', tabindex: current ? '0' : '-1', ...current ? { 'aria-current': 'true' } : {} },
  }));
  const lay = (ground: HTMLElement) => {
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'absolute', left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px', overflow: 'clip', touchAction: 'pan-y pinch-zoom' });
    list = document.createElement('div');
    list.role = 'list'; list.ariaLabel = name;
    Object.assign(list.style, { position: 'absolute', height: '100%', width: items.length * pitch + 'px', transform: `translateX(${-offset}px)` });
    box.append(list);
    const buttons = ground.querySelectorAll<HTMLButtonElement>('[data-guide-item]');
    buttons[0].before(box);
    buttons.forEach((button, i) => {
      const item = document.createElement('div');
      item.role = 'listitem'; item.append(button); list.append(item);
      button.style.outlineOffset = '-4px';
      button.addEventListener('focus', () => motion?.show(i));
    });
    if (stops.length > 1) motion = moveRow(box, layout, start, x => {
      offset = x;
      list.style.transform = `translateX(${-x}px)`;
      redraw?.();
    });
  };
  const asked = new Set<string>();
  const paint = (pen: CanvasRenderingContext2D, pressed: string, picture: Parameters<NonNullable<View['paint']>>[2], sheet: HTMLImageElement) => {
    const draw = () => {
      pen.save();
      pen.beginPath(); pen.rect(left, top, width, height); pen.clip();
      // Preserve the point of the tab and the rolled edges while only the menu moves.
      const y = phone ? 266 : 159;
      fill(pen, PAPER, left, y - 42, width, phone ? 89 : 85);
      fill(pen, '#ebd9b4', left, y + (phone ? 47 : 43), width, phone ? 1 : 3);
      if (!phone) fill(pen, '#b69d80', left, y + 46, width, 2);
      for (const [i, item] of items.entries()) {
        const x = left + pitch * i + pitch / 2 - offset, dip = pressed === item.id ? 2 : 0;
        // Only the visible pictures and one neighbour on each side. A slow image never holds up a swipe.
        if (x < left - pitch * 1.5 || x > left + width + pitch * 1.5) continue;
        if (item.art && !asked.has(item.art)) {
          asked.add(item.art);
          void bring({ scene: item.art }).then(() => { if (list?.isConnected && !item.figure) redraw?.(); }).catch(() => {});
        }
        if (x < left - pitch / 2 || x > left + width + pitch / 2) continue;
        if (last && i === choices.length) {
          const [l, t, w, h] = last.key.at;
          pen.save(); pen.translate(x - l - w / 2, y - t - h / 2); last.paint(pen, pressed); pen.restore();
        } else if (item.figure) {
          const foot = y + 32;
          if (item.current) {
            oval(pen, '#aa6825', x, foot + 1, 38, 5); oval(pen, '#ffeb9d', x, foot - 1, 36, 4);
            oval(pen, '#604328', x, foot - 2, 32, 3); lit(pen, sheet, item.figure, x, foot);
          } else {
            oval(pen, '#afa38d', x, foot, 30, 3); figure(pen, sheet, item.figure, x, foot + dip);
          }
        } else if (item.art) {
          const image = picture(item.art);
          if (image.complete && image.naturalWidth) pen.drawImage(image, x - 60, y - 42 + dip);
          else fill(pen, '#dfcda9', x - 60, y - 42, 120, 84);
          if (item.current) fill(pen, '#ffc452', x - 60, y + 45, 120, 3);
        } else {
          const size = last ? 24 : 28, half = widthOf(item.text, size) >> 1;
          write(pen, item.text, { size, x, y: y + dip, tone: item.current ? '#803624' : '#2b1825', edge: false });
          if (item.current) fill(pen, '#b07420', x - half, y + 23, 2 * half, 3);
        }
      }
      // Shade just the cut edge under each roller.
      for (const [i, opacity] of [.52, .32, .18, .08].entries()) {
        pen.globalAlpha = opacity;
        if (offset > stops[0]) fill(pen, PAPER, left + i * 2, y - 43, 2, 90);
        if (offset < stops.at(-1)!) fill(pen, PAPER, left + width - 2 * (i + 1), y - 43, 2, 90);
      }
      pen.restore();
    };
    redraw = draw;
    draw();
  };
  return { name, keys, selected, lay, paint, stop: () => motion?.stop() ?? start, adjacent: (step: number) => items[selected + step] };
}
