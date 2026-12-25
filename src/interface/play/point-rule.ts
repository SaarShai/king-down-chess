/** A short rule in the reading area while the pointer rests. Never call the move or card handlers. */
export interface PointRule {
  name: string;
  tag: string;
  words: string;
  picture: HTMLImageElement;
}
type Target = number | HTMLButtonElement;

export function pointRule(host: HTMLElement, grid: HTMLElement, describe: (target: Target) => PointRule | null) {
  const note = document.createElement('aside');
  note.className = 'play-tip';
  note.hidden = true;
  // The button and grid labels remain the accessible names. Do not announce each pointer movement.
  note.setAttribute('aria-hidden', 'true');
  host.append(note);
  let target: Target | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => {
    const open = !note.hidden;
    clearTimeout(timer);
    note.hidden = true;
    return open;
  };
  const clear = () => { target = undefined; hide(); };

  const point = (next: Target | null) => {
    if (next === null) { clear(); return; }
    if (next === target) return;
    const direct = !note.hidden;
    clearTimeout(timer);
    target = next;
    const show = () => {
      if (host.dataset.form !== 'wide' || !host.isConnected) { clear(); return; }
      const rule = describe(next);
      if (!rule) { hide(); return; }
      const name = document.createElement('strong'), tag = document.createElement('small'), words = document.createElement('p');
      name.textContent = rule.name;
      tag.textContent = rule.tag;
      words.textContent = rule.words;
      rule.picture.alt = '';
      note.replaceChildren(rule.picture, name, tag, words);
      note.hidden = false;
      // At large text sizes keep the existing reading panel if even the short rule will not fit.
      if (note.scrollHeight > note.clientHeight + 1 || note.scrollWidth > note.clientWidth + 1) hide();
    };
    if (direct) show();
    else timer = setTimeout(show, 145);
  };
  const control = (el: EventTarget | null) => el instanceof Element
    ? el.closest<HTMLButtonElement>('.play-card, .play-power, .piece-finder button') : null;
  host.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || event.buttons || host.dataset.form !== 'wide') return;
    if (event.target instanceof SVGPolygonElement && event.target.dataset.nameSquare) {
      point(Number(event.target.dataset.nameSquare)); return;
    }
    const button = control(event.target);
    if (button) point(button);
    else if (!grid.contains(event.target as Node)) clear();
  });
  host.addEventListener('pointerleave', clear);
  host.addEventListener('pointerdown', clear, true);
  // Only a key of the player opens the note. The page itself also moves the focus: as a match opens and after End turn.
  // The note then hid the first words of the match, or what the Bot did.
  let moved = -Infinity;
  host.addEventListener('keydown', event => { if (/^(?:Arrow|Tab)/.test(event.key)) moved = event.timeStamp; }, true);
  host.addEventListener('focusin', event => {
    if (event.timeStamp - moved > 100) return;
    if (!(event.target instanceof HTMLElement) || !document.documentElement.hasAttribute('data-keys') || !event.target.matches(':focus-visible')) return;
    const cell = event.target.closest<HTMLElement>('.play-square');
    point(cell ? Number(cell.dataset.square) : control(event.target));
  });
  host.addEventListener('focusout', clear);
  return { point, clear, dismiss: hide };
}
