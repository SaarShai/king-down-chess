/** What the large King opposite does: `breath` when his turn begins, `capture` and `hurt` when a strong piece falls, `alarm` in check, `lose` and `win` at the end. */
export type Act = 'breath' | 'capture' | 'hurt' | 'alarm' | 'lose' | 'win';
/** One line for each film: the King, what he does, and whether the match shows it. A film with a name has a file of its own (public/ui/lands/kings/waiting); the others lie together in the file of their King.
 * The two Shadow defeats share one place. Only the chosen file is fetched. */
export const FILMS: readonly (readonly [king: string, act: Act, on: boolean, file?: string])[] = [
  ['flame', 'breath', true],
  ['flame', 'alarm', true],
  ['flame', 'lose', true],
  ['shadow', 'breath', true],
  ['shadow', 'capture', true],
  ['shadow', 'hurt', true],
  ['shadow', 'alarm', true],
  ['frost', 'breath', true],
  ['frost', 'capture', true],
  ['frost', 'hurt', true],
  ['frost', 'alarm', true],
  // The newer drawings replace the older cuts below. Preview links can still name the earlier files.
  ['flame', 'capture', true, 'flame-captures-30'],
  ['flame', 'hurt', true, 'flame-hurt-30'],
  ['flame', 'win', true, 'flame-win-30'],
  ['mud', 'lose', true, 'earth-lose-29'],
  ['mud', 'win', true, 'earth-win-blades'],
  ['mud', 'alarm', true, 'earth-alarm-30'],
  ['mud', 'capture', true, 'earth-captures-30'],
  ['mud', 'hurt', true, 'earth-hurt-30'],
  ['frost', 'lose', true, 'frost-lose-30'],
  ['stratus', 'lose', true, 'sky-lose-30'],
  ['stratus', 'capture', true, 'sky-captures-31'],
  ['spirit', 'breath', true],
  ['spirit', 'capture', true, 'spirit-captures-31'],
  ['spirit', 'hurt', true, 'spirit-hurt-31'],
  ['spirit', 'alarm', true, 'spirit-alarm-31'],
  ['stratus', 'hurt', true, 'sky-hurt-30'],
  ['stratus', 'alarm', true, 'sky-alarm-30'],
  ['flame', 'capture', false, 'flame-capture'],
  ['flame', 'hurt', false, 'flame-hurt'],
  // Endings chosen on 27 December. The first Shadow defeat in loom.pack stays out.
  ['shadow', 'lose', true, 'shadow-lose'],
  ['shadow', 'lose', true, 'shadow-lose-b'],
  ['frost', 'lose', false, 'frost-lose'],
  ['stratus', 'lose', false, 'sky-lose-2'],
  ['mud', 'lose', false, 'earth-lose'],
  ['spirit', 'lose', true, 'spirit-lose'],
  ['flame', 'win', false, 'flame-win'],
  ['frost', 'win', true, 'frost-win-2'],
  ['shadow', 'win', true, 'shadow-win-2'],
  ['stratus', 'win', true, 'sky-win-3'],
  ['mud', 'win', false, 'earth-win-29'],
  ['mud', 'win', false, 'earth-win-4'],
  ['spirit', 'win', true, 'spirit-win-3'],
];

/** The films that this King shows, each with its file. `also`: names of waiting films for a look at them (`&films=frost-lose,sky-win-3`). */
export function filmsOf(king: string, also: readonly string[] = [], chance = Math.random): Map<Act, string> {
  const wanted = new Map<Act, string>(), fixed = new Set<Act>();
  for (const [who, act, on, file] of FILMS) {
    if (king !== who) continue;
    const specified = file && also.includes(file);
    if (!on && !specified) continue;
    if (wanted.has(act) && !specified && (fixed.has(act) || chance() < .5)) continue;
    if (specified) fixed.add(act);
    wanted.set(act, file ? `waiting/${file}` : `${king}/loom`);
  }
  return wanted;
}

/** One film: the part of his 200 x 210 dots that its drawings fill, how many lie side by side on the sheet, and the drawings in their order, each with its time. After `end` come the drawings that lead back to rest. An ending may gather from rest on a separate, silent clock. */
export interface Film { cell: readonly [x: number, y: number, wide: number, tall: number]; across: number; frames: readonly (readonly [cell: number, ms: number])[]; end: number; whole?: boolean; loop?: number; gather?: readonly (readonly [cell: number, ms: number])[]; sheet: Blob }
/** A file of films: the length of the list (4 bytes, low byte first), the list, then one sheet for each film. */
export function readFilms(file: ArrayBuffer): Map<Act, Film> {
  const long = new DataView(file).getUint32(0, true); let at = 4 + long;
  const list = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as Record<Act, Omit<Film, 'sheet'> & { bytes: number }>;
  return new Map(Object.entries(list).map(([act, { bytes, ...film }]) => { const sheet = new Blob([file.slice(at, at += bytes)], { type: 'image/webp' }); return [act as Act, { ...film, sheet }]; }));
}
/** The place in the film after so many ms, from drawing `from`; undefined when it is over before drawing `to`. */
export function drawingAt({ frames }: Pick<Film, 'frames'>, from: number, to: number, ms: number): number | undefined {
  for (let i = from; i < to; i++) if ((ms -= frames[i][1]) < 0) return i;
  return undefined;
}

/** A long wake leads into a silent cycle. Only the first part has a sound.
 * Read the clock again after a missed paint, including across the loop seam. */
export function wakeFrame(film: Film, elapsed: number, wakeMs: number): number {
  if (elapsed < wakeMs) return drawingAt(film, 0, film.end, elapsed) ?? film.end - 1;
  if (!film.loop) return film.end - 1;
  return drawingAt(film, film.end, film.frames.length, (elapsed - wakeMs) % film.loop) ?? film.end;
}

/** The three short breaths have the same lead-in and crest. The light lives in
 * drawings 9 through 42. Hold the crest, then retrace the lift on handover. */
export const breathFrame = (light: number) => light === 0 ? 0 : 9 + Math.round(33 * light);
