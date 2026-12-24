/** The living figures (clips.ts) on the Pixel board. Off: the page does not ask for one byte of them.
 * To give them to every player, set LIVING_ON to true. Until then `?living=1` shows them. */
export const LIVING_ON: boolean = false;
export const living = LIVING_ON || new URLSearchParams(globalThis.location?.search ?? '').get('living') === '1';
