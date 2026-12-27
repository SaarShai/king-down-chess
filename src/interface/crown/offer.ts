import { PLAIN_KINGS, type Color, type KingName } from '../../rules/engine';
import type { Pace } from '../board-api';
import { asks } from '../motion/play';
import { button } from '../ui/kit.js';
import { sound } from '../play/fx';
import { offerPortrait } from './offer-portrait';
import { offerWords } from './words';
import { pixelOffer } from '../../render/pixel/offer';
import './offer.css';

type Phase = 'lift' | 'hold' | 'accept' | 'return' | 'clear';
export interface CrownOfferOptions {
  board: HTMLElement;
  king?: KingName;
  side: Color;
  name: string;
  mode: 'paper' | 'classic' | 'pixel' | 'symbols';
  motion: Pace;
  sound: boolean;
  /** A crown for the collection stands on this match, so accepting the offer wins it. */
  winsCrown?: boolean;
  onAccept(line: string): void;
  onDecline(): void;
  pixelPose?(phase: Phase): void;
}
export interface CrownOffer {
  close(): void;
  restore(): void;
}

/** The caller owns the pending decision, the turn and the save. No result is
 * committed by an interrupted scene. A restored offer starts with both palms up. */
export function openCrownOffer(options: CrownOfferOptions): CrownOffer {
  const { board, king, side, mode, motion, name } = options;
  const doc = board.ownerDocument;
  const previous = doc.activeElement;
  const dialog = doc.createElement('dialog');
  dialog.className = 'crown-offer';
  dialog.setAttribute('aria-label', 'The ' + name + (options.winsCrown ? ' offers you his crown.' : ' offers to give up.'));
  dialog.setAttribute('aria-describedby', 'offer-words');
  const panel = doc.createElement('section');
  panel.className = 'offer-panel';
  const title = doc.createElement('h2'), words = doc.createElement('p');
  title.textContent = name;
  words.id = 'offer-words';
  words.textContent = options.winsCrown ? offerWords.crown : offerWords.win;
  const yes = button(offerWords.yes, { kind: 'main', onPress: () => decide(true) });
  const no = button(offerWords.no, { onPress: () => decide(false) });
  panel.append(title, words, yes, no);
  const stage = doc.createElement('div');
  stage.className = 'offer-stage';
  stage.setAttribute('aria-hidden', 'true');
  dialog.append(stage, panel);
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const still = motion === 'off' || media.matches || mode === 'symbols';
  const speed = motion === 'fast' ? .65 : 1;
  const pose = mode === 'pixel' ? options.pixelPose : undefined;
  let phase: Phase, timer: number, frame: number;
  const picture = mode === 'symbols' ? null : mode === 'pixel' ? pixelOffer(stage, king ?? PLAIN_KINGS[side], side)
    : offerPortrait(stage, king ?? PLAIN_KINGS[side], side, !still);
  if (!picture) dialog.dataset.plain = '';
  const cue = options.sound ? sound : undefined;
  let lifted = 0;
  let tapsAfter = 0, pressedAt: number | undefined;

  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  }
  function change(next: Phase) {
    stop();
    if (next === 'lift' || next === 'hold') tapsAfter = performance.now() + 400;
    if (next !== 'clear' && (next === 'hold') !== (phase === 'hold')) asks(panel, next === 'hold');
    phase = next;
    dialog.dataset.phase = next;
    // The choice shows when a press on it counts, never before.
    delete dialog.dataset.ready;
    if (next === 'hold') timer = window.setTimeout(() => { dialog.dataset.ready = ''; }, 400);
    pose?.(next);
  }
  function close() {
    if (phase === 'clear') return;
    change('clear');
    media.removeEventListener('change', skip);
    picture?.dispose();
    dialog.close();
    dialog.remove();
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  }
  function restore() {
    if (phase !== 'lift') return;
    change('hold');
    lifted = 1;
    yes.focus({ preventScroll: true });
    picture?.draw(1, 0);
  }
  function finish() {
    if (phase !== 'accept' && phase !== 'return') return;
    const accepted = phase === 'accept';
    close();
    if (accepted) options.onAccept('The ' + name + ' gave up.');
    else options.onDecline();
  }
  function skip() {
    if (phase === 'lift') restore();
    else finish();
  }
  // A wall-clock deadline also finishes on a hidden tab or a stalled frame.
  function play(duration: number, paint: (t: number) => void) {
    const start = performance.now();
    timer = window.setTimeout(skip, duration * speed);
    const tick = () => {
      const t = (performance.now() - start) / (duration * speed);
      if (t >= 1) return skip();
      paint(t);
      frame = requestAnimationFrame(tick);
    };
    tick();
  }
  function decide(accept: boolean) {
    if (phase !== 'hold' && phase !== 'lift') return;
    change(accept ? 'accept' : 'return');
    if (still || media.matches || !picture?.ready() || (!accept && !lifted)) return finish();
    if (accept) cue?.('spirit', { volume: .58 });
    let sounded = false;
    play(accept ? 1780 : 740 * lifted, t => {
      if (t > (accept ? .55 : .75) && !sounded) {
        sounded = true;
        if (accept) cue?.('streakClear', { volume: .45 });
        else cue?.('swordDraw', { volume: .44 });
      }
      picture.draw(accept ? 1 : lifted * Math.max(0, 1 - t * 1.08), accept ? t : 0);
    });
  }

  // A press intended for End turn can start before the buttons appear
  // and end on one of them. Keyboard and assistive clicks have no tap count.
  dialog.addEventListener('pointerdown', () => { pressedAt = performance.now(); }, true);
  dialog.addEventListener('click', event => {
    const start = pressedAt ?? performance.now();
    pressedAt = undefined;
    if (event.detail > 0 && start < tapsAfter) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  dialog.addEventListener('cancel', event => { event.preventDefault(); decide(false); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      decide(false);
    } else if (phase === 'lift') restore();
  });
  dialog.addEventListener('click', event => {
    if (!panel.contains(event.target as Node)) skip();
  });
  dialog.addEventListener('close', close);
  media.addEventListener('change', skip);
  doc.body.append(dialog);
  dialog.showModal();
  yes.focus({ preventScroll: true });
  if (still || !picture) {
    change('hold');
    lifted = 1;
    picture?.draw(1, 0);
  } else {
    change('lift');
    let lowered = false;
    play(2080, t => {
      if (t > .12 && !lowered) { lowered = true; cue?.('swordDraw', { volume: .44 }); }
      lifted = t;
      picture.draw(t, 0);
    });
  }
  return { close, restore };
}
