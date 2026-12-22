/** The cover uses the same painting as the table. Its light stays in the painting's coordinates. */
export function valley(home: HTMLElement) {
  const scene = document.createElement('div');
  scene.className = 'title-valley';
  scene.setAttribute('aria-hidden', 'true');
  const dawn = document.createElement('div');
  dawn.className = 'valley-dawn';
  scene.append(dawn);
  for (const [i, x] of [4, 85, 14, 71, 23, 94, 8, 82, 31, 68, 90, 19].entries()) {
    const fleck = document.createElement('i');
    fleck.className = 'valley-cinder';
    fleck.style.left = x + '%';
    fleck.style.animationDelay = -i * 1.63 + 's';
    scene.append(fleck);
  }
  home.prepend(scene);
  const visibility = () => home.toggleAttribute('data-still', document.hidden);
  document.addEventListener('visibilitychange', visibility);
  visibility();
  // The whole cover and its actions are visible before motion starts.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => home.setAttribute('data-lit', ''));
  });
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    cancelAnimationFrame(frame);
    home.removeAttribute('data-lit');
  };
}
