import { A, K, S, colorOf, typeOf, type Color, type Position } from '../../../rules/engine';

export interface March {
  square: number;
  code: number;
  own: boolean;
  start: number;
  end: number;
  from?: number;
  leaving?: boolean;
}

const file = (s: number) => s & 7;
const rank = (s: number) => s >> 3;
const distance = (a: number, b: number) => Math.hypot(file(a) - file(b), rank(a) - rank(b));

/** Keep same-square survivors first, then pair the nearest of each kind.
 * Extra survivors (e.g. promotions) return through the near edge. */
export function plan(to: Position, player: Color, from?: Position, fromPlayer = player) {
  const ranks = [new Set<number>(), new Set<number>()];
  const list: March[] = [];
  to.board.forEach((code, square) => {
    if (!code) return;
    const side = colorOf(code);
    ranks[side].add(rank(square));
    list.push({ square, code, own: side === player, start: 0, end: 0 });
  });
  if (from) {
    const old = new Map<number, number>();
    from.board.forEach((code, square) => {
      if (code && colorOf(code) === fromPlayer) old.set(fromPlayer === player ? square : 63 - square, code);
    });
    const pairs = list.filter(m => m.own).flatMap(m => [...old]
      .filter(([, code]) => typeOf(code) === typeOf(m.code))
      .map(([s]) => ({ m, s, d: distance(s, m.square) })));
    for (const { m, s } of pairs.sort((a,b) => a.d - b.d)) {
      if (m.from === undefined && old.delete(s)) m.from = s;
    }
    for (const [s, code] of old)
      list.push({ square: s, code, own: true, start: 460, end: 1260, from: s, leaving: true });
  }
  for (const m of list) {
    if (m.leaving) continue;
    const { square, code, own } = m, type = typeOf(code);
    const flank = Math.abs(file(square) - 3.5) - .5;
    const rows = [...ranks[colorOf(code)]].sort((a,b) => colorOf(code) ? a - b : b - a);
    const row = rows.indexOf(rank(square)) / Math.max(1, rows.length - 1);
    // March the front rank in first so that the files never overtake one another.
    if (!from) {
      m.start = own ? type === S ? 2020 : type === A ? 1690 : 1210 + 160*row + 42*flank
        : type === K ? 675 : 95 + 110*row + 39*flank;
      m.end = m.start + (own && (type === S || type === A) ? 555 : 435);
    } else if (m.from !== undefined) {
      m.start = 465 + 48*flank;
      m.end = m.start + 710;
    } else {
      m.start = (own ? 1360 : 2980) + 590*row + 85*flank + (type === K ? 150 : 0);
      m.end = m.start + 580;
    }
  }
  return list;
}
