import { requireNewPress } from './press';
import type { Color, Move } from '../../../rules/engine';
import { button, sheet } from '../../ui/kit.js';
import { figure } from './diagram';
import { hintLines, startHints, type Hint } from './hints';
import { kindest } from '../time-up';
import { pieces } from '../texts';
import { promotionChoices } from './promotion';
import type { Refusal } from './reasons';
import './help.css';

type Anchor = HTMLElement | DOMRectReadOnly;
interface HelpPanel { element: HTMLElement; close(): void; timeChanged?(): void }
interface HelpEffects {
  /** The painted choice of the new piece, where the match has it (after/new-piece.ts). Undefined: the sheet comes. */
  promotion?(choices: ReturnType<typeof promotionChoices>, source: HTMLElement, first: number, pick: (n: number) => void, cancel: () => void): HelpPanel | undefined;
  onSheetOpen?: (sheet: HTMLElement) => void;
  onSheetClose?: (sheet: HTMLElement, bounds: DOMRectReadOnly) => void;
  onRefusedTap?: (refusal: Refusal, bounds: DOMRectReadOnly) => void;
  /** A resize or scroll took the refusal off the board before the next press: the caller may say it elsewhere. */
  onRefusalMoved?: () => void;
}

const box = (anchor: Anchor): DOMRectReadOnly => anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
const overlaps = (a: DOMRectReadOnly, b: DOMRectReadOnly) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function placeBubble(element: HTMLElement, anchor: Anchor, avoid: readonly DOMRectReadOnly[]): boolean {
  const { left, right, top, bottom, width, height } = box(anchor);
  const w = element.offsetWidth, h = element.offsetHeight, n = 8;
  if (!width || !height) return false;
  const clamp = (at: number, end: number) => Math.max(n, Math.min(at, end - n));
  const x = clamp(left + (width - w) / 2, innerWidth - w), y = clamp(top + (height - h) / 2, innerHeight - h);
  const above = [x, top - h - n], below = [x, bottom + n], before = [left - w - n, y], after = [right + n, y];
  const candidates = element.dataset.hint === 'piece' || element.dataset.hint === 'ring'
    ? [before, after, above, below] : [above, below, before, after];
  for (const [l, t] of candidates) {
    const rect = new DOMRect(l, t, w, h);
    if (l < n || t < n || rect.right > innerWidth - n || rect.bottom > innerHeight - n || avoid.some(b => overlaps(rect, b))) continue;
    element.style.left = `${l}px`;
    element.style.top = `${t}px`;
    return true;
  }
  return false;
}

/** One help instance per game screen. The caller owns the narrator and turn events. */
export function createGameHelp({ board, effects }: { board: HTMLElement; player?: Color; finish?: string; effects?: HelpEffects }) {
  let active: HelpPanel | undefined;
  let hints = startHints(false);
  let hint: HTMLElement | undefined;
  let notice: HTMLElement | undefined;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let noticeEnd: (() => void) | undefined;
  function clearHint() { hint?.remove(); hint = undefined; }
  function clearNotice() { clearTimeout(noticeTimer); noticeEnd?.(); noticeEnd = undefined; notice?.remove(); notice = undefined; }
  /** A refusal stays until the next press or key (lead, 24 December); a resize or scroll would leave it beside the wrong square. */
  function keepUntilNextPress() {
    const leave = () => clearNotice(), shift = () => { clearNotice(); effects?.onRefusalMoved?.(); };
    const on = ['pointerdown', 'keydown'] as const, moved = ['resize', 'scroll'] as const;
    noticeTimer = setTimeout(() => {
      for (const type of on) document.addEventListener(type, leave, true);
      for (const type of moved) window.addEventListener(type, shift, true);
    });
    noticeEnd = () => {
      for (const type of on) document.removeEventListener(type, leave, true);
      for (const type of moved) window.removeEventListener(type, shift, true);
    };
  }
  function close() { active?.close(); clearNotice(); clearHint(); }
  /** The time left beside the title of the promotion sheet: on a phone the sheet lies over the clock. The clock itself speaks to a screen reader. */
  function showTime(face: string, low: boolean) {
    const title = active?.element.querySelector('h2');
    if (!title) return;
    let time = title.querySelector<HTMLElement>('.daylight-help-time');
    if (!time) { time = document.createElement('span'); time.className = 'daylight-help-time'; time.setAttribute('aria-hidden', 'true'); title.append(time); }
    if (time.textContent !== face) { time.textContent = face; active?.timeChanged?.(); }
    time.dataset.low = String(low);
  }

  function openSheet(title: string, body: HTMLElement, source: HTMLElement, badge: string, onClose?: () => void) {
    close();
    const panel = sheet(title, body, board), { element } = panel;
    element.classList.add('daylight-help-sheet');
    const promotion = body.classList.contains('daylight-help-promotions');
    element.dataset.helpSheet = promotion ? 'promotion' : 'rule';
    if (badge) {
      const label = document.createElement('span');
      label.className = 'daylight-help-badge';
      label.textContent = badge;
      element.querySelector('h2')!.append(label);
    }
    const shade = document.createElement('div');
    shade.className = 'daylight-help-shade';
    shade.dataset.kind = element.dataset.helpSheet;
    if (promotion) { requireNewPress(shade); requireNewPress(element); }
    shade.setAttribute('aria-hidden', 'true');
    let bounds = new DOMRect();
    function fit() {
      const b = board.getBoundingClientRect(), edge = 12;
      const right = innerWidth - b.right, left = b.left;
      const wide = innerWidth >= innerHeight * 1.25;
      const side = wide && Math.max(right, left) >= 220;
      const useRight = right >= left;
      const room = useRight ? right : left;
      // Use the available band without shifting the board. On short screens use one row of figures.
      const table = wide ? null : board.closest<HTMLElement>('[data-log]'), wood = table && innerHeight - table.getBoundingClientRect().y - parseFloat(table.style.getPropertyValue('--t-top'));
      // The phone painting has a transparent margin below the frame. Return choices can use that space.
      const margin = body.hasAttribute('data-returns') && board.closest('[data-tasked][data-fit=phone]') ? b.width * .045 : 0;
      const bottomRoom = promotion ? innerHeight - b.bottom + margin : wood || innerHeight - b.bottom - 10;
      element.toggleAttribute('data-compact', promotion && !side && bottomRoom < 205);
      const contracted = !side && bottomRoom < 80 && b.top - edge > bottomRoom;
      const sideWidth = promotion ? Math.min(420, room - 40) : Math.min(380, room - edge * 2);
      const width = side ? sideWidth : Math.min(table ? 900 : 680, innerWidth);
      const height = side ? innerHeight - edge * 2
        : contracted ? Math.max(0, b.top - edge) : bottomRoom;
      const sideInset = promotion ? (useRight ? room - width - edge : edge) : (room - width) / 2;
      const x = side ? (useRight ? b.right : 0) + sideInset : (innerWidth - width) / 2;
      element.dataset.placement = side ? 'side' : contracted ? 'above' : 'bottom';
      element.style.width = `${width}px`;
      element.style.maxHeight = `${height}px`;
      element.style.setProperty('--daylight-help-room', `${height}px`);
      element.style.left = `${x}px`;
      element.style.top = side ? `${edge}px` : contracted ? '0' : 'auto';
      element.style.bottom = side ? `${edge}px` : contracted ? 'auto' : '0';
      if (!element.hidden) bounds = element.getBoundingClientRect();
    }
    const observer = new ResizeObserver(fit);
    active = panel;
    document.body.append(shade, element);
    fit();
    observer.observe(board);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit, true);
    element.addEventListener('kd-close', () => {
      active = undefined;
      observer.disconnect();
      window.removeEventListener('resize', fit);
      window.removeEventListener('scroll', fit, true);
      source.removeAttribute('aria-controls');
      try { effects?.onSheetClose?.(element, bounds); } finally { element.remove(); shade.remove(); }
      onClose?.();
    }, { once: true });
    panel.open(source);
    bounds = element.getBoundingClientRect();
    effects?.onSheetOpen?.(element);
    return { close: panel.close };
  }

  function openPromotion(
    moves: readonly Move[], source: HTMLElement, side: Color, onChoose: (move: Move) => void, onCancel?: () => void,
  ) {
    const choices = promotionChoices(moves);
    if (!choices.length) return null;
    // A lost piece may never have appeared on this board. Show every rule before the choice.
    const returning = moves[0].power === 'sacrifice' && !!board.closest('[data-puzzle]');
    const painted = !returning && effects?.promotion?.(choices, source, Math.max(0, choices.findIndex(choice => choice.move === kindest(moves))), n => { active = undefined; onChoose(choices[n].move); }, () => { active = undefined; onCancel?.(); });
    if (painted) { clearNotice(); clearHint(); return active = painted; }
    const body = document.createElement('div');
    body.className = 'daylight-help-promotions';
    if (returning) body.dataset.returns = '';
    const preferred = returning ? undefined : kindest(moves);
    let picked = false;
    const buttons: HTMLButtonElement[] = [];
    for (const { move, type, name } of choices) {
      const choice = button(name, { onPress: () => { picked = true; panel.close(); onChoose(move); } });
      if (returning) {
        const rule = document.createElement('span');
        rule.textContent = pieces[type].short;
        choice.append(rule);
      } else choice.setAttribute('aria-label', name);
      if (move === preferred) choice.dataset.preferred = '';
      buttons.push(choice);
      choice.prepend(figure(type, side));
      body.append(choice);
    }
    body.setAttribute('role', 'group');
    body.setAttribute('aria-label', 'Choose a new piece');
    body.addEventListener('keydown', event => {
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index < 0) return;
      const columns = getComputedStyle(body).gridTemplateColumns.split(' ').length;
      const next: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1,
        ArrowUp: index - columns, ArrowDown: index + columns, Home: 0, End: buttons.length - 1 };
      if (!Object.hasOwn(next, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      buttons[(next[event.key] + buttons.length) % buttons.length].focus();
    });
    const panel = openSheet('Choose a new piece', body, source, '', () => { if (!picked) onCancel?.(); });
    buttons[returning ? 0 : choices.findIndex(choice => choice.move === preferred)]?.focus({ preventScroll: true });
    return panel;
  }

  function showRefusal(refusal: Refusal, anchor: Anchor, avoid: readonly DOMRectReadOnly[] = []): boolean {
    clearNotice();
    clearHint();
    if (active) return false;
    effects?.onRefusedTap?.(refusal, box(anchor));
    const element = document.createElement('div');
    element.className = 'daylight-help-bubble daylight-help-refusal';
    element.dataset.reason = refusal.code;
    element.setAttribute('role', 'status');
    element.textContent = refusal.line;
    document.body.append(element);
    if (!placeBubble(element, anchor, avoid)) { element.remove(); return false; }
    notice = element;
    keepUntilNextPress();
    return true;
  }

  function updateHint(name: Hint | null, anchor?: Anchor, avoid: readonly DOMRectReadOnly[] = []): void {
    if (!name || !anchor || active || notice) { clearHint(); return; }
    if (hint?.dataset.hint === name) {
      if (!placeBubble(hint, anchor, avoid)) clearHint();
      return;
    }
    clearHint();
    const element = document.createElement('div');
    element.className = 'daylight-help-bubble';
    element.dataset.hint = name;
    element.setAttribute('role', 'status');
    element.textContent = hintLines[name];
    element.style.visibility = 'hidden';
    document.body.append(element);
    if (!placeBubble(element, anchor, avoid) || !hints.take(name)) { element.remove(); return; }
    element.style.visibility = '';
    hint = element;
  }

  return {
    openPromotion, showTime, showRefusal, updateHint, close,
    startHints(newGame: boolean) { clearHint(); hints = startHints(newGame); },
  };
}
