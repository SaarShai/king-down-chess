/** Settles when the board code has come (or failed to come). On a slow line the first minute's connection belongs to the
 *  board: Home's light and the account code wait for it. No imports, so Home can load it at once. */
let settle!: () => void;
const settled = new Promise<void>(done => { settle = done; });
// A page that never asks for the board (a test page) still gets its light after this long.
const LONGEST_MS = 10_000;
setTimeout(() => settle(), LONGEST_MS);
export const boardCodeIn = (): Promise<void> => settled;
export const boardCodeSettled = (): void => settle();
/** The wait, or LONGEST_MS if it never ends (a board that fails to stand). */
export const orLater = (wait: Promise<void>): Promise<void> => Promise.race([wait, new Promise<void>(done => setTimeout(done, LONGEST_MS))]);
