/** The size of the window in CSS pixels. To read `innerWidth` makes the browser work out the styles of the whole page first. A key that is asked for after each change of the page takes it from here: it is read once, and again after a resize. */
let size: readonly [wide: number, high: number] | undefined, listens = false;
export function windowSize(): readonly [wide: number, high: number] {
  if (!listens && typeof globalThis.addEventListener === 'function') { listens = true; globalThis.addEventListener('resize', () => { size = undefined; }, true); }
  return listens ? size ??= [innerWidth, innerHeight] : [innerWidth, innerHeight];
}
