// Load signup after the image, with a time limit for a stalled connection.
const entry = document.querySelector('[data-entry]')?.dataset.entry;
if (entry) {
  const image = document.querySelector('.cinema img');
  const timeout = new Promise(resolve => setTimeout(resolve, 2500));
  Promise.race([image.decode().catch(() => {}), timeout]).then(() => import(entry)).catch(() => {
    document.querySelector('#notice').textContent = 'Sign-up could not load. Reload the page to try again.';
  });
}

// The poster owns the space, even if the trailer is slow or cannot play.
(() => {
  const frame = document.querySelector('.cinema');
  if (!frame?.dataset.film) return;
  const film = frame.querySelector('video');
  const controls = frame.querySelector('.controls');
  const play = controls.querySelector('.playback');
  const sound = controls.querySelector('.sound');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const quiet = () => {
    sound.setAttribute('aria-pressed', String(!film.muted));
    sound.textContent = film.muted ? 'Sound off' : 'Sound on';
    sound.setAttribute('aria-label', film.muted ? 'Sound off. Turn sound on' : 'Sound on. Mute trailer');
  };
  const refresh = () => {
    play.classList.toggle('playing', !film.paused);
    play.setAttribute('aria-label', film.paused ? 'Play trailer' : 'Pause trailer');
  };
  const still = () => {
    film.pause();
    film.muted = true;
    film.hidden = true;
    refresh();
  };
  const start = () => {
    if (!film.hasAttribute('src')) film.src = frame.dataset.film;
    film.play().catch(still);
  };
  play.onclick = () => film.paused ? start() : film.pause();
  sound.onclick = () => {
    film.muted = !film.muted;
    if (!film.muted && film.paused) start();
  };
  film.onvolumechange = quiet;
  film.onplaying = () => { film.hidden = false; refresh(); };
  film.onpause = refresh;
  film.onended = still;
  film.onerror = () => { still(); controls.hidden = true; };
  motion.addEventListener('change', () => { if (motion.matches) still(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) film.pause(); });
  controls.hidden = false;
  film.muted = true;
  quiet();
  frame.querySelector('img').decode().catch(() => {}).then(() => {
    if (!motion.matches && !navigator.connection?.saveData && !film.hasAttribute('src') && !document.hidden) start();
  });
})();

// Each button plays a single action. In reduced motion, show its contact pose.
const cast = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const img = entry.target;
    img.src = img.dataset.src;
    cast.unobserve(img);
  }
});
const poses = Array.from({ length: 40 }, (_, i) => ({
  transform: 'translate(' + -(i % 8) * 12.5 + '%, ' + -Math.floor(i / 8) * 20 + '%)',
  easing: 'steps(1, end)',
}));
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
for (const button of document.querySelectorAll('.cast button')) {
  const img = button.querySelector('img');
  cast.observe(img);
  let action;
  button.onclick = () => {
    action?.cancel();
    const hit = poses[Number(button.dataset.pose)];
    action = img.animate(reduce.matches ? [hit, hit] : poses, Number(button.dataset.duration));
  };
  reduce.addEventListener('change', () => action?.cancel());
}
