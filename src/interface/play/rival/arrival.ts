/** The kings meet over the four empty ranks. Keep the pawns visible on both tilted and flat boards. */
export function meeting(top: number, bottom: number, width: number) {
  const height = Math.min(bottom - top, width * .45);
  return { height, y: (top + bottom - height) / 2 };
}

/** The finder orders the new pieces as they stand on the player's back rank. */
export function muster(index: number, count: number) {
  const step = Math.min(25, 79 / count);
  return { x: 50 + step * (index - (count - 1) / 2), width: step * .93, delay: index * Math.min(54, 170 / count) };
}

interface Box { left: number; top: number; width: number; height: number }
/** Positions use percentages of the empty ranks. Compute the flight before attaching any art to the table. */
export function landing(ranks: Box, slot: Box, square: Box) {
  const width = slot.width * ranks.width / 100, height = slot.height * ranks.height / 100;
  const x = square.left + square.width / 2 - (ranks.left + slot.left * ranks.width / 100 + width / 2);
  const y = square.top + square.height / 2 - (ranks.top + slot.top * ranks.height / 100 + height / 2);
  const scale = .9 * Math.min(square.width / width, square.height / height);
  return { x, y, scale };
}
