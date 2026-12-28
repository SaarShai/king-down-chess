// A first fit and its resize share the optional styles. Without a network
// the interface stays as it is and the next match can try again.
let pending: Promise<typeof import('./wear') | undefined> | undefined;
export function gridStyle() {
  return pending ??= import('./wear').catch(() => { pending = undefined; return undefined; });
}
