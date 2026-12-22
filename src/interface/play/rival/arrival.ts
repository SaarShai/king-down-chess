/** The kings meet over the four empty ranks. Keep the pawns visible on both tilted and flat boards. */
export function meeting(top: number, bottom: number, width: number) {
  const height = Math.min(bottom - top, width * .45);
  return { height, y: (top + bottom - height) / 2 };
}

/** The finder orders the new pieces as they stand on the player's back rank. */
export function muster(index: number, count: number) {
  const step = Math.min(19, 79 / count);
  return { x: 50 + step * (index - (count - 1) / 2), width: step * .93, delay: index * 54 };
}
