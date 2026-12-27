/** Match and guide use the same crouch, ascent, pause above the board and short fall. */
export const CRASH_HIT = 1010;
export const CRASH_END = CRASH_HIT + 630;
export function crashPose(ms: number) {
  const landed = ms >= CRASH_HIT, overGap = ms >= 530;
  const lift = ms < 270 || landed ? 0 : ms < 530
    ? 820 * ((ms - 270) / 260) ** 1.25
    : ms < 860 ? 820 : 360 * (1 - (ms - 860) / 150);
  return {
    overGap, lift: Math.round(lift), front: ms >= 270 && !landed,
    crouch: (ms > 65 && ms < 270) || (landed && ms < CRASH_HIT + 200),
    flash: landed && ms < CRASH_HIT + 55,
    mark: ms >= 330 && ms < CRASH_END - 60,
  };
}

/** The impact reaches each successive ring 25 ms later. It never changes a square. */
export function crashRecoil(ms: number, distance: number): number {
  if (distance < 1 || distance > 3) return 0;
  const u = (ms - CRASH_HIT - 25 * distance) / (distance === 1 ? 230 : 170);
  return u <= 0 || u >= 1 ? 0 : Math.round([0, 11, 5, 2][distance] * Math.sin(Math.PI * u));
}
