import { inApp } from '../../platform';
import { reducedMotion } from './fx';

type RevealVariant = 'portrait' | 'square' | 'wide';

export function revealVariant(width: number, height: number): RevealVariant {
  const aspect = width / height;
  if (aspect <= 0.78) return 'portrait';
  return aspect <= 1.25 ? 'square' : 'wide';
}

/** The wide Home layout of menus.css: the painting fills a desktop window. */
export const WIDE_HOME = '(min-width: 1200px) and (min-aspect-ratio: 3/2) and (hover: hover) and (pointer: fine)';

/**
 * The square film paints the name of each piece along its top edge: the ink starts at this part of the frame height.
 * The last name is gone at `NAMES_GONE` s, and the painting has the whole frame at `FRAME_FULL` s.
 */
const NAME_TOP = 39 / 1080, NAMES_GONE = 21, FRAME_FULL = 21.45;

// All three edits cut every 45 frames at 30 fps. The first three frames are the
// entrance blur. The Kings fade in one by one, then fade out from frame 620.
const SHOT_SECONDS = 1.5, POSE_READY = .1, KINGS_READY = 16.8, KINGS_FADE = 620 / 30;
// The second column locates the lettering baked into the wide film.
const shots = [
  ['Pawn', 'left'], ['Knight', 'right'], ['Bishop', 'right'], ['Rook', 'left'],
  ['Archer', 'right'], ['Beast', 'left'], ['Maester', 'right'], ['Ogre', 'left'],
  ['Guard', 'right'], ['Paladin', 'left'], ['Queens', 'right'], ['Kings', 'top'],
] as const;

/**
 * The size of the film while it shows the names (1: the whole art box). A phone with a game in progress has a square
 * art box, and its top buttons lie over the top edge of the film, where the names are. There the film sits smaller on
 * the foot of the art box, so that the top of a name is `clear` px below the top of the box. `clear` 0: no button.
 */
export function nameFit(variant: RevealVariant, width: number, height: number, clear: number) {
  if (variant !== 'square' || !(height > 0)) return 1;
  const top = NAME_TOP * Math.max(width, height); // `object-fit: cover` from the top edge
  return clear <= top ? 1 : Math.max(.5, (height - clear) / (height - top));
}

/** The size of the film at `time` s: `small` while a name shows, then it grows to 1 with the painting. No jump at the still. */
export function filmFit(small: number, time: number) {
  const part = Math.min(1, Math.max(0, (time - NAMES_GONE) / (FRAME_FULL - NAMES_GONE)));
  return small + (1 - small) * part * part * (3 - 2 * part);
}

export const revealVideo = (variant: RevealVariant, codec: 'av1' | 'hevc' | 'h264' = 'h264') => `/interface/reveal/${variant}${codec === 'h264' ? '' : `-${codec}`}.mp4`;
export const revealPoster = (variant: RevealVariant) => `/interface/reveal/hero-${variant}.webp`;

// AV1 is smallest. HEVC is next. H.264 plays on the remaining browsers.
const av1 = 'video/mp4; codecs="av01.0.08M.08"';
const hevc = 'video/mp4; codecs="hvc1.1.6.L120.90"';
const codecs = ['av1', 'hevc', 'h264'] as const;
// The film plays once in each page session: later Home views show the still. A reload starts a new session.
let played = false;

/** QA: `?logo=play` skips the film and plays the Home title entrance at once. */
const logoQa = () => { try { return new URLSearchParams(location.search ?? '').get('logo') === 'play'; } catch { return false; } };

/**
 * `art.dataset.frame`: the shape that the picture and the film are framed for. `framed`: a resize changed it.
 * `ended`: the film ended and gave way to the still (`home-art-settled`), once; the title enters then.
 * `nameClear`: how far below the top of the art a piece name must start (see `nameFit`); the still never moves.
 */
export function homeReveal(art: HTMLElement, framed: () => void, ended?: () => void, nameClear?: () => number) {
  const replay = played, skipFilm = !replay && logoQa();
  let still = document.createElement('img');
  still.className = 'home-reveal-still';
  still.alt = '';
  still.decoding = 'async';

  const video = document.createElement('video');
  video.className = 'home-reveal-video';
  video.muted = video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.loop = false;
  video.preload = 'auto';
  video.disableRemotePlayback = true;
  video.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('span');
  caption.className = 'home-piece-name';
  art.append(still, video, caption);

  const events = new AbortController(), { signal } = events;
  const wide = matchMedia(WIDE_HOME);
  let variant: RevealVariant | undefined, loading: { shape: RevealVariant } | undefined;
  let source = -1;
  let wasWide = false; // The window left the wide layout, with its picture.
  let visible = false, pageHidden = false, failed = false, settled = false;
  const hasOverlay = () => [...document.querySelectorAll('dialog[open], [aria-modal="true"], .kd-gauntlet-scrim, .shell-dialog-scrim')]
    .some(node => !node.closest('[hidden], dialog:not([open]), [aria-hidden="true"]:not(.shell-dialog-scrim)'));
  let covered = hasOverlay();
  const mayPlay = () => visible && !covered && !pageHidden && !document.hidden;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let small = 1, drawn = 1, frame = 0; // The film size for the names, the size on the screen, and the pending frame.

  /** Each frame while the film is small: the size follows the film time, also when a seek or a stall moves it. */
  function fit() {
    frame = 0;
    const size = small < 1 && video.hasAttribute('src') && !signal.aborted ? filmFit(small, video.currentTime) : 1;
    if (size !== drawn) video.style.scale = (drawn = size) < 1 ? String(size) : '';
    if (size < 1 && !video.paused && mayPlay()) frame = requestAnimationFrame(fit);
  }
  function measure() {
    small = nameClear && variant && !art.classList.contains('home-art-whole') ? nameFit(variant, art.clientWidth, art.clientHeight, nameClear()) : 1;
    if (!frame) fit();
  }

  function release() {
    clearTimeout(releaseTimer);
    delete video.dataset.ready;
    if (!video.hasAttribute('src')) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (!frame) fit();
  }

  /** The film gives way to the still: a picture of another shape takes the one of this shape. */
  const owed = () => { if (art.classList.contains('home-art-whole')) void reframe(); };

  function fallback() {
    failed = true;
    art.classList.add('home-art-still');
    release();
    owed();
  }

  /** After a turn, the last film frame stays until the still for the new shape is ready, cannot come, or takes more than 1.5 s. */
  const held = () => settled && !art.classList.contains('home-art-settled');
  function settle() {
    if (!held()) return;
    clearTimeout(releaseTimer);
    art.classList.add('home-art-settled');
    if (!art.classList.contains('home-art-still')) ended?.();
    // A hidden page or a disabled transition may send no transitionend event.
    releaseTimer = setTimeout(release, 400);
  }

  function play() {
    if (!mayPlay()) return;
    const attempt = source;
    void video.play().catch((error: DOMException) => {
      if (attempt === source && error.name !== 'AbortError') nextFilm(error.name);
    });
  }

  function nextFilm(playErrorName?: string) {
    if (failed || settled || signal.aborted || !video.hasAttribute('src')) return;
    if (playErrorName === 'NotAllowedError' || reducedMotion() || ++source === codecs.length) { fallback(); return; }
    delete video.dataset.ready;
    video.src = revealVideo(variant!, codecs[source]);
    play();
  }

  const stillOnly = () => replay || failed || reducedMotion() || !navigator.onLine;
  const layoutShape = () => wide.matches ? 'wide' : revealVariant(art.clientWidth || window.innerWidth, art.clientHeight || window.innerHeight);

  // A film or a picture framed for another shape would crop the kings: show the still of the layout, once it is ready.
  // Until then home.ts keeps the split layout, and a narrow layout shows the old picture whole. Only a window resize
  // starts this: a redraw of the controls keeps the framing. A window that never enters the wide layout (a tablet that
  // turns) plays its film on, whole, and takes its still after the film.
  async function reframe() {
    if (signal.aborted || !variant) return;
    const shape = layoutShape(), due = () => wide.matches || wasWide || settled || stillOnly();
    art.classList.toggle('home-art-whole', shape !== variant);
    measure();
    if (shape === variant || !due()) { loading = undefined; settle(); return; }
    if (shape === loading?.shape) return;
    const own = loading = { shape }, picture = still.cloneNode() as HTMLImageElement;
    picture.src = revealPoster(shape);
    const ready = await picture.decode().then(() => true, () => false);
    if (loading !== own || signal.aborted) return;
    loading = undefined;
    if (!ready) { settle(); return; } // The next resize or sync (the connection returns) tries again.
    if (layoutShape() !== shape || !due()) { void reframe(); return; }
    still.replaceWith(picture); still = picture;
    variant = art.dataset.frame = shape; art.classList.remove('home-art-whole'); fallback(); framed();
  }

  function sync() {
    if (!art.isConnected || signal.aborted) return;
    // Keep the same framing for both layers when the Home controls redraw.
    if (!variant) {
      variant = art.dataset.frame = layoutShape();
      if (stillOnly() || skipFilm) still.fetchPriority = 'high';
      const initial = variant;
      still.src = revealPoster(initial);
      void still.decode().catch(() => {
        if (initial !== 'wide' || variant !== initial || navigator.onLine || signal.aborted) return;
        variant = art.dataset.frame = 'square';
        art.classList.add('home-art-whole');
        still.src = revealPoster(variant);
        framed();
      });
    }
    if (skipFilm && !settled && !stillOnly()) {
      played = settled = true;
      void still.decode().catch(() => {}).then(settle);
    }
    const useStill = stillOnly();
    if (useStill) settle(); // The hold ends when the connection or the motion goes.
    if (!held()) art.classList.toggle('home-art-still', useStill);
    owed();
    if (settled) return;
    if (useStill) { video.pause(); return; }
    if (!video.hasAttribute('src')) {
      source = inApp ? 2 : video.canPlayType(av1) === 'probably' ? 0 : video.canPlayType(hevc) === 'probably' ? 1 : 2;
      video.src = revealVideo(variant, codecs[source]);
      played = true;
    }
    measure();
    if (!mayPlay()) { video.pause(); return; }
    if (video.paused) play();
  }

  // Native media cues follow pauses and seeks without polling the playback clock.
  video.addEventListener('loadedmetadata', () => {
    const track = video.addTextTrack('metadata');
    track.mode = 'hidden';
    const labelShot = () => {
      const cue = track.activeCues?.[0] as VTTCue | undefined;
      caption.textContent = cue?.text ?? '';
      if (cue) art.dataset.lettering = variant === 'wide' ? cue.id : 'top';
      else delete art.dataset.lettering;
    };
    const addCue = (start: number, end: number, name: string, side: string) => {
      const cue = new VTTCue(start, end, name);
      cue.id = side; track.addCue(cue);
    };
    shots.forEach(([name, side], i) => {
      const cut = i * SHOT_SECONDS, last = i === shots.length - 1;
      const ready = last ? KINGS_READY : cut + POSE_READY;
      // Blank cues keep the baked lettering masked while the new pose comes in.
      addCue(cut, ready, '', side);
      addCue(ready, last ? KINGS_FADE : cut + SHOT_SECONDS, name, side);
      if (last) addCue(KINGS_FADE, NAMES_GONE, '', side);
    });
    track.addEventListener('cuechange', labelShot, { signal });
    labelShot();
  }, { once: true, signal });
  video.addEventListener('playing', () => { video.dataset.ready = ''; if (!frame) fit(); }, { signal });
  video.addEventListener('seeked', () => { if (!frame) fit(); }, { signal });
  // The art box follows the height of the Home card.
  const sized = nameClear && new ResizeObserver(measure);
  if (sized) sized.observe(art);
  video.addEventListener('error', () => nextFilm(), { signal });
  video.addEventListener('ended', () => {
    settled = true;
    if (!art.classList.contains('home-art-whole')) { settle(); return; }
    releaseTimer = setTimeout(settle, 1500);
    sync();
  }, { signal });
  video.addEventListener('transitionend', event => {
    if (settled && !held() && event.propertyName === 'opacity') release();
  }, { signal });
  wide.addEventListener('change', () => { wasWide ||= !wide.matches && variant === 'wide'; void reframe(); }, { signal });
  window.addEventListener('resize', reframe, { signal });
  document.addEventListener('visibilitychange', sync, { signal });
  window.addEventListener('online', sync, { signal });
  window.addEventListener('offline', sync, { signal });
  window.addEventListener('pagehide', () => { pageHidden = true; sync(); }, { signal });
  window.addEventListener('pageshow', () => { pageHidden = false; sync(); }, { signal });
  const intersection = new IntersectionObserver(entries => {
    visible = (entries.at(-1)?.intersectionRatio ?? 0) >= 0.1;
    sync();
  }, { threshold: 0.1 });
  intersection.observe(art);
  const overlays = new MutationObserver(() => {
    const open = hasOverlay();
    if (covered !== open) { covered = open; sync(); }
  });
  overlays.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-hidden', 'aria-modal'] });

  return {
    sync,
    dispose() {
      events.abort();
      intersection.disconnect();
      overlays.disconnect();
      if (sized) sized.disconnect();
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      art.classList.add('home-art-still');
      release();
    },
  };
}
