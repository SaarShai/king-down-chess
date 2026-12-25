/** The shell can request Play only on the first, unobstructed cover. Pass the
 * press to the normal button so its route, save and sign-in checks still run. */
export function handOffPlay() {
  const opening = document.getElementById('opening');
  if (!opening) return;
  const first = opening.querySelector('button');
  const quick = document.querySelector<HTMLButtonElement>('#app > .play-home[data-table=cover] .home-quick');
  if (opening.hidden || !first || !quick || document.querySelector('#boot-fault, dialog[open]')) {
    opening.remove();
    return;
  }

  const forward = () => {
    if (!quick.isConnected) return;
    quick.append(first.querySelector('.play-loading')!.cloneNode(true));
    quick.click();
  };
  if (first.disabled) forward();
  else first.addEventListener('click', forward, { once: true });

  const release = () => {
    if (document.activeElement === first) quick.focus({ preventScroll: true });
    opening.remove();
  };
  const swap = () => {
    // Keep a held mouse or space key on the original target through the browser's click.
    if (!first.matches(':active')) return release();
    const held = new AbortController();
    const end = () => { held.abort(); setTimeout(release); };
    for (const name of ['pointerup', 'pointercancel', 'keyup', 'blur']) {
      window.addEventListener(name, end, { signal: held.signal });
    }
  };
  const root = document.documentElement;
  if (!root.hasAttribute('data-skin-pending')) return swap();
  const skin = new MutationObserver(() => { skin.disconnect(); swap(); });
  skin.observe(root, { attributes: true, attributeFilter: ['data-skin-pending'] });
}
