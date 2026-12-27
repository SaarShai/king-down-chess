/** The living figures (clips.ts) and their meetings (meet.ts) on the Pixel board. They are on for every player.
 * `?living=0` shows the still figures of before: then the page does not ask for one byte of them. */
export const LIVING_ON: boolean = true;
const asked = new URLSearchParams(globalThis.location?.search ?? '');
export const living = LIVING_ON ? asked.get('living') !== '0' : asked.get('living') === '1';
/** `?meet=0` shows the living figures without their meetings. */
export const meets = living && asked.get('meet') !== '0';
/** The larger end of a captured Queen: the board goes dark, she goes as petals, and her army bows. `?queen=small` shows the end of before. */
export const queen = { big: asked.get('queen') !== 'small' };
