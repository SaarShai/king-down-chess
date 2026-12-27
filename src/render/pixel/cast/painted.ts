import { lookOf } from '../../lands/look';
/** The painted movements (sheets/painted, tools/cast-sheets.mjs --painted): 28 to 40 drawings for one act, each with its own time.
 * A trial with `&painted=1`; `&bar=sword` has it too, and `&painted=0` takes it away there. Without it nothing here is asked for. */
export const paintedAsked = (search: string = globalThis.location?.search ?? ''): boolean => {
  const asked = lookOf(search), own = asked.get('painted');
  return own === null ? asked.get('bar') === 'sword' : own !== '0';
};
/** A figure waits this long for his painted sheet. Then he takes the one of today, and the painted one is for the next match. */
export const PAINTED_MS = 3000;
