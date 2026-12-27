/** Only the website sets this marker, before its first paint. The bundled app and embedded boards keep their own defaults. */
const site = () => globalThis.document?.documentElement?.hasAttribute?.('data-kingdown-site') === true;
const SITE_LOOK = { land: 'on', pixels: 'one', boards: 'lower', bar: 'sword' } as const;
export function lookOf(search: string = globalThis.location?.search ?? '', website = site()): URLSearchParams {
  const asked = new URLSearchParams(search);
  if (website && asked.get('look') !== 'before') for (const [word, value] of Object.entries(SITE_LOOK)) if (!asked.has(word)) asked.set(word, value);
  return asked;
}
