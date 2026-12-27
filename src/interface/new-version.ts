// The three pictures of a new version, one after the other (owner, 26 December): "actually use all. transition every few seconds."
// The painter's film: the light of the next picture starts at its sun or candle and crosses the page.
import './new-version.css';

export const PICTURES = ['gate', 'forge', 'harbour'] as const;
/** Each picture has four seconds, the change included, as in the film. */
export const PICTURE_MS = 4000;

/** A layer behind the words of the message. With "reduce motion" it is the first picture, and nothing else loads. */
export function newVersionPictures(): HTMLElement {
  const box = document.createElement('div'); box.className = 'new-version-pictures'; box.setAttribute('aria-hidden', 'true');
  const still = matchMedia('(prefers-reduced-motion: reduce)'), shown: HTMLImageElement[] = [];
  const add = (name: string) => {
    const picture = document.createElement('img'); picture.alt = ''; picture.dataset.picture = name; picture.src = `/ui/new-version/${name}.webp`;
    box.append(picture); shown.push(picture); return picture;
  };
  const first = add(PICTURES[0]); first.dataset.on = 'first';
  // No picture came: the message stands on its scroll, as before.
  first.addEventListener('error', () => box.remove(), { once: true });
  if (still.matches) return box;
  // The other two wait for the first: it has the line alone.
  first.addEventListener('load', () => { for (const name of PICTURES.slice(1)) add(name); }, { once: true });
  let at = 0, light: HTMLElement | undefined;
  const timer = setInterval(() => {
    if (!box.isConnected) { clearInterval(timer); return; }
    const next = shown[(at + 1) % shown.length];
    if (still.matches || next === shown[at] || !next.complete || !next.naturalWidth) return; // a picture that did not come: this one stays
    for (const picture of shown) delete picture.dataset.on;
    shown[at].dataset.on = 'under'; next.dataset.on = 'light'; box.dataset.light = next.dataset.picture;
    light?.remove(); light = document.createElement('i'); box.append(light); // the edge of the light, a new one for each change
    at = (at + 1) % shown.length;
  }, PICTURE_MS);
  return box;
}
