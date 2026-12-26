import { followCheck, layer, type Animate } from '../../crown/camera';
import { shower } from '../../crown/beats';
import { fallenArtOf } from '../../../render/papercraft/PaperDefeat';
import { crownFlight } from '../../../render/papercraft/PaperKingFall';
import { pulse, sound } from '../fx';
import type { showMate } from '../../crown/ending';

/** The connection is cold. Cut from the match camera to the board's own fallen
 * figure against the sunset already on the device. Never wait for a download. */
export function shortFall(
  { screen, board, cells, square, threats = [], fast, skip, dark, king }: Parameters<typeof showMate>[0],
  ready: (url: string) => HTMLImageElement | undefined,
) {
  const root = layer(screen, 'ending'), pace = fast ? .66 : 1;
  root.setAttribute('aria-hidden', 'true');
  root.dataset.outcome = 'win';
  root.dataset.short = '';
  screen.dataset.finale = 'play';
  const running: Animation[] = [];
  const animate: Animate = (node, keys, delay, duration, easing = 'linear') => {
    const a = node.animate(keys, { delay: delay * pace, duration: duration * pace, easing, fill: 'both' });
    running.push(a);
    return a;
  };
  followCheck(screen, root, board, cells, square, threats, animate);
  const banner = document.createElement('div');
  banner.className = 'first-sunset';
  root.append(banner);
  animate(banner, [{ opacity: 0 }, { opacity: 1 }], 760, 85);
  const body = document.createElement('div');
  body.className = 'first-fallen';
  const figure = ready(fallenArtOf(king) ?? '');
  if (screen.dataset.pieceLink && dark && king === 'Shadow') banner.dataset.link = '';
  else if (figure && ready('/ui/crown/coronet.webp')) {
    if (dark) figure.style.translate = '0 -50%';
    body.append(figure);
  } else banner.dataset.board = '';
  banner.append(body);
  const crown = document.createElement('div');
  crown.className = 'first-coronet';
  banner.append(crown);
  const flight = Array.from({ length: 20 }, (_, i) => {
    const t = i / 19, { x, y, angle } = crownFlight(t);
    return { transform: 'translate(' + x*500 + '%, ' + (y-.105)*500 + '%) rotate(' + (angle + 114*t) + 'deg)', offset: t*.72 };
  });
  animate(crown, [...flight,
    { transform: 'translate(169%,110%) rotate(125deg)', offset: .85 },
    { transform: 'translate(170%,128%) rotate(131deg)', offset: 1 },
  ], 760, 755);
  const light = layer(root, 'flare');
  animate(light, [{ opacity: 0 }, { opacity: .94, offset: .18 }, { opacity: 0 }], 732, 390);
  const mark = document.createElement('div');
  mark.className = 'first-wordmark';
  banner.append(mark);
  shower(body, animate, 1140, 16, true);
  animate(mark, [
    { transform: 'scale(1.48)', opacity: 0 },
    { transform: 'scale(.94)', opacity: 1, offset: .55 },
    { transform: 'none', opacity: 1 },
  ], 1010, 320, 'ease-out');
  const hit = window.setTimeout(() => { sound('kingDown'); pulse('success'); }, 1090 * pace);
  const controller = new AbortController(), { signal } = controller;
  const dismiss = (event: Event) => {
    if (event instanceof KeyboardEvent && !['Enter', 'Escape', ' ', 'Tab'].includes(event.key)) return;
    if (event.type === 'click' || event.type === 'keydown') {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
    skip();
  };
  for (const event of ['click', 'keydown']) screen.addEventListener(event, dismiss, { signal, capture: true });
  for (const event of ['pagehide', 'popstate', 'resize']) window.addEventListener(event, dismiss, { signal });
  document.addEventListener('visibilitychange', dismiss, { signal });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', dismiss, { signal });
  return () => {
    clearTimeout(hit);
    controller.abort();
    for (const a of running) a.cancel();
    root.remove();
    delete screen.dataset.finale;
  };
}
