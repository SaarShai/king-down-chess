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

// The picture is silent. A browser that refuses the audio can still start the film.
(() => {
  const frame = document.querySelector('.cinema');
  const video = frame.querySelector('video');
  const poster = frame.querySelector('img');
  const controls = frame.querySelector('.controls');
  const play = controls.querySelector('.playback');
  const sound = controls.querySelector('.sound');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = matchMedia('(max-width: 600px) and (orientation: portrait)'); // Same condition as page.css and early.html.
  const track = new Audio();
  track.preload = 'none';
  const preference = 'kingdown.trailer-muted';
  let muted = false;
  try { muted = sessionStorage.getItem(preference) === 'yes'; } catch { /* Private browsing. */ }
  let needsGesture = false;
  let started = false;
  let buffering = false;
  let attempt = 0;

  function refresh() {
    const audible = !muted && !track.paused && !needsGesture && !video.paused;
    play.classList.toggle('playing', !video.paused);
    play.setAttribute('aria-label', video.paused ? 'Play trailer' : 'Pause trailer');
    sound.setAttribute('aria-pressed', String(audible));
    sound.title = audible ? 'Mute trailer' : 'Turn sound on';
  }
  function silence() {
    ++attempt;
    track.pause();
    refresh();
  }
  function align() {
    if (track.readyState && Math.abs(track.currentTime - video.currentTime) > 0.10) {
      track.currentTime = video.currentTime;
    }
  }
  function listen() {
    if (muted || needsGesture || video.paused || buffering || sound.hidden) return;
    const request = ++attempt;
    if (!track.hasAttribute('src')) track.src = frame.dataset.sound;
    align();
    track.play().then(() => {
      if (request !== attempt) return;
      align();
      refresh();
    }).catch(() => {
      if (request !== attempt) return;
      needsGesture = true;
      refresh();
    });
  }
  function still() {
    video.pause();
    video.hidden = true;
    silence();
  }
  function start() {
    started = true;
    if (!video.hasAttribute('src')) {
      video.poster = poster.currentSrc || poster.src;
      video.src = portrait.matches ? frame.dataset.portrait : frame.dataset.film;
    }
    video.muted = true;
    // Low-power mode may block even muted video. Leave the poster and manual controls.
    video.play().catch(error => { if (error.name !== 'AbortError') still(); });
  }
  function resume() {
    needsGesture = false;
    start();
    listen();
  }
  play.onclick = () => video.paused ? resume() : video.pause();
  sound.onclick = () => {
    muted = sound.getAttribute('aria-pressed') === 'true';
    try {
      if (muted) sessionStorage.setItem(preference, 'yes');
      else sessionStorage.removeItem(preference);
    } catch { /* The in-page preference still works. */ }
    if (muted) silence();
    else resume();
  };
  function unlock(event) {
    if (!needsGesture || muted || video.paused || event.target.closest('.controls, #ways, dialog')) return;
    needsGesture = false;
    listen();
  }
  for (const type of ['click', 'touchend', 'keydown']) document.addEventListener(type, unlock, { passive: true });
  track.onloadedmetadata = align;
  track.onerror = () => { silence(); sound.hidden = true; };
  track.onended = refresh;
  video.onplaying = () => {
    video.hidden = false;
    buffering = false;
    listen();
    refresh();
  };
  video.onpause = silence;
  video.onwaiting = () => { buffering = true; silence(); };
  video.ontimeupdate = () => { if (!track.paused) align(); };
  video.onended = () => { still(); video.currentTime = 0; };
  video.onerror = () => { still(); controls.hidden = true; };
  // Both films have the same length, so a turned phone goes on at the same moment.
  portrait.addEventListener('change', () => {
    if (!video.hasAttribute('src')) return;
    const time = video.currentTime, playing = !video.paused;
    video.hidden = true; // The poster of the new shape shows until the film plays.
    video.removeAttribute('poster');
    video.src = portrait.matches ? frame.dataset.portrait : frame.dataset.film;
    video.currentTime = time;
    if (playing) start();
  });
  motion.addEventListener('change', () => { if (motion.matches) still(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
  controls.hidden = false;
  refresh();
  const rim = new Image();
  rim.src = new URL('frame.webp', document.currentScript.src).href;
  Promise.all([rim.decode(), poster.decode(), document.fonts.ready]).then(() => {
    if (!motion.matches && !navigator.connection?.saveData && !started && !document.hidden) start();
  }).catch(() => { /* Leave manual playback available if the frame or poster failed. */ });
})();
