import type { LineupEditor } from './lineup-editor';
import { covers, fit, widthOf, write } from './page/letters';

/** The ribbon has a separate target from the name and both arrows. */
export function setSaveButton(button: HTMLButtonElement, editor: LineupEditor) {
  button.hidden = !editor.candidate;
  button.ariaLabel = 'Save lineup';
  button.ariaPressed = String(editor.saved);
  button.title = editor.saved ? 'Remove from saved lineups' : 'Save lineup';
}

export function drawLineupName(pen: CanvasRenderingContext2D, name: string, x: number, y: number, room: number,
  size: number, paper: boolean, saved?: boolean, reach = 0) {
  const small = room < 145, edge = paper ? undefined : '#120c1e', inkText = paper ? '#2b1825' : '#fff6e4';
  const gap = saved === undefined ? 0 : reach;
  const space = room - gap, caret = small ? 8 : 14, width = space - caret - 4;
  const scaled = space < 76;
  let label = scaled ? name.replace(/^Your lineup( \d)?$/, (_, n) => n ? '#' + n.trim() : 'Yours') : name;
  const font = fit(label, size, width).size;
  const centre = x + Math.floor((gap - caret) / 2);
  if (!covers(label)) {
    pen.save(); pen.font = `bold ${font}px Georgia, serif`; pen.textAlign = 'center'; pen.textBaseline = 'middle';
    pen.fillStyle = inkText; pen.fillText(label, centre, y, width); pen.restore();
  } else {
    if (widthOf(label, font) > width) {
      while (label.length && widthOf(label + '..', font) > width) label = label.slice(0, -1);
      label += '..';
    }
    write(pen, label, { size: font, x: centre, y, tone: paper ? inkText : ['#fff6e4', '#dfc4bb'], edge });
  }
  pen.fillStyle = paper ? '#524451' : '#a8b3c9';
  const point = x + Math.floor(room / 2) - caret / 2;
  for (let i = 0; i < 4; i++) pen.fillRect(point - 4 + i, y - 1 + i, 8 - 2 * i, 1);
  if (saved === undefined) return;
  const scale = small ? 1 : 2, left = x - Math.floor((room - gap) / 2) - 6 * scale;
  // A folded edge, an open ribbon and a check cut into the gold of a kept one.
  const ink = paper ? '#2b1825' : '#100d21', metal = paper ? '#33405a' : '#bbbcd3', light = paper ? '#697593' : '#fff6e4';
  const dot = (i: number, j: number, w: number, h: number, colour: string) => {
    pen.fillStyle = colour;
    pen.fillRect(left + i * scale, y + (j - 8) * scale, w * scale, h * scale);
  };
  for (let i = 0; i < 12; i++) {
    const cut = Math.min(i, 11 - i), foot = 16 - cut;
    dot(i, 1, 1, foot, ink);
    dot(i, 0, 1, foot - 1, saved ? '#f6af36' : metal);
    if (cut >= 2) dot(i, 2, 1, foot - 5, saved ? '#ffdb62' : ink);
  }
  dot(1, 0, 10, 1, saved ? '#fff5b5' : light);
  dot(0, 1, 1, 10, saved ? '#ffec87' : light);
  if (saved) for (let i = 0; i < 7; i++) dot(2 + i, 7 - Math.abs(2 - i), 2, 2, ink);
}
