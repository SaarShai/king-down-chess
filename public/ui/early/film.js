// Load signup after the image, with a time limit for a stalled connection.
const entry = document.querySelector('[data-entry]')?.dataset.entry;
if (entry) {
  const image = document.querySelector('.cinema img');
  const timeout = new Promise(resolve => setTimeout(resolve, 2500));
  Promise.race([image.decode().catch(() => {}), timeout]).then(() => import(entry)).catch(() => {
    document.querySelector('#ways').hidden = true;
    document.querySelector('#notice').textContent = 'Sign-up could not load. Reload the page to try again.';
  });
}

// The poster owns the space. The two video files are silent and the audio has no URL until a press.
(() => {
  const frame = document.querySelector('.cinema');
  if (!frame?.dataset.film || !frame.dataset.phoneFilm) return;
  const video = frame.querySelector('video');
  const poster = frame.querySelector('img');
  const controls = frame.querySelector('.controls');
  const play = controls.querySelector('.playback');
  const sound = controls.querySelector('.sound');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const phone = matchMedia('(max-aspect-ratio: 1/1)');
  const track = new Audio();
  track.preload = 'none';
  let audible = false;
  let started = false;
  const refresh = () => {
    play.classList.toggle('playing', !video.paused);
    play.setAttribute('aria-label', video.paused ? 'Play trailer' : 'Pause trailer');
    sound.setAttribute('aria-pressed', String(audible));
    sound.textContent = audible ? 'Sound on' : 'Sound off';
    sound.setAttribute('aria-label', audible ? 'Sound on. Mute trailer' : 'Sound off. Turn sound on');
  };
  const mute = () => { audible = false; track.pause(); refresh(); };
  const still = () => {
    video.pause();
    video.hidden = true;
    mute();
  };
  const align = () => {
    if (audible && track.readyState && Math.abs(track.currentTime - video.currentTime) > 0.16) {
      track.currentTime = video.currentTime;
    }
  };
  const listen = () => {
    if (!audible) return;
    align();
    track.play().catch(error => { if (error.name !== 'AbortError') mute(); });
  };
  const start = () => {
    started = true;
    if (!video.hasAttribute('src')) {
      video.poster = poster.currentSrc || poster.src;
      video.src = phone.matches ? frame.dataset.phoneFilm : frame.dataset.film;
    }
    video.muted = true;
    // Low power mode can reject autoplay. Keep the still and the explicit Play button.
    video.play().catch(error => { if (error.name !== 'AbortError') still(); });
  };
  play.onclick = () => video.paused ? start() : video.pause();
  sound.hidden = !frame.dataset.sound;
  sound.onclick = () => {
    if (audible) { mute(); return; }
    if (!track.hasAttribute('src')) track.src = frame.dataset.sound;
    audible = true;
    if (video.paused) start();
    listen();
    refresh();
  };
  track.onloadedmetadata = align;
  track.onerror = () => { mute(); sound.hidden = true; };
  video.onplaying = () => { video.hidden = false; listen(); refresh(); };
  video.onpause = () => { track.pause(); refresh(); };
  video.onwaiting = () => track.pause();
  video.ontimeupdate = align;
  video.onended = still;
  video.onerror = () => { still(); controls.hidden = true; };
  motion.addEventListener('change', () => { if (motion.matches) still(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
  controls.hidden = false;
  video.muted = true;
  refresh();
  poster.decode().catch(() => {}).then(() => {
    if (!motion.matches && !navigator.connection?.saveData && !started && !document.hidden) start();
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
