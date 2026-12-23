import { onDrama, type DramaEvents, type DramaMove } from '../drama';
import { kingLabel } from '../texts';
import { costume, gaze, recoil } from './gaze';
import { command } from './order';
import { caster } from './element';
import './seat.css';
import './element.css';

type Match = DramaEvents['matchStart'];
type Seat = ReturnType<typeof portrait>;
let seat: Seat | undefined;

function part(parent: HTMLElement, name: string) {
  const el = document.createElement('span');
  el.className = 'rival-' + name;
  parent.append(el);
  return el;
}
function paint(parent: HTMLElement, file: string, folder = 'rival') {
  const image = new Image();
  image.alt = ''; image.draggable = false; image.src = '/ui/' + folder + '/' + file + '.webp';
  parent.append(image);
  return image;
}

function portrait(table: HTMLElement, match: Match) {
  const row = table.querySelector<HTMLElement>('.play-opp')!;
  const title = row.querySelector<HTMLElement>('.play-opponent-name')!;
  const level = row.querySelector<HTMLElement>('.opponent-clock')!;
  const was = title.textContent, difficulty = level.textContent;
  const root = part(row, 'seat');
  root.setAttribute('aria-hidden', 'true');
  const suit = costume(match);
  root.dataset.pose = suit.pose;
  if (suit.deal) root.dataset.deal = suit.deal;
  const shade = part(table, 'shade');
  shade.setAttribute('aria-hidden', 'true');
  const light = part(root, 'aura'), smoke = part(root, 'smoke');
  part(smoke, 'mist'); part(smoke, 'mist');
  const stance = part(root, 'stance'), breath = part(stance, 'breath');
  const images: HTMLImageElement[] = [];
  let hands: HTMLElement | undefined;
  const armour = suit.body ? part(breath, 'armour') : null;
  if (suit.body && armour) {
    images.push(paint(armour, suit.body));
    hands = part(armour, 'grip');
    paint(hands, suit.body);
  }
  const neck = part(breath, 'neck'), head = part(neck, 'face');
  images.push(paint(head, suit.head, suit.body ? 'rival' : 'crown'));
  const eyes = part(head, 'eyes');
  if (suit.body) { part(eyes, 'eye'); part(eyes, 'eye'); }
  const flare = part(head, 'flare');
  function pace() {
    const style = document.documentElement.dataset;
    if (document.hidden || table.hasAttribute('data-symbols') || style.boardStyle === 'pixel' || style.motion === 'reduce') return 0;
    return style.motion === 'fast' ? .5 : 1;
  }
  const orders = suit.pose === 'ivory' || suit.pose === 'shadow'
    ? command(table, root, stance, eyes, pace, suit.pose === 'ivory') : null;
  const magic = suit.release && armour ? caster(table, root, armour, suit, pace) : null;

  void Promise.all(images.map(image => image.decode())).then(() => {
    if (!root.isConnected) return;
    title.textContent = kingLabel(suit.king, suit.side);
    level.textContent = difficulty + ' Bot';
    table.dataset.rival = suit.king.toLowerCase();
  }).catch(() => { if (root.isConnected) leave(); });

  const animations = new Map<HTMLElement, Animation>();
  let dim: number | undefined, sawCapture = false;
  function settle() {
    clearTimeout(dim); sawCapture = false;
    orders?.clear();
    magic?.clear();
    for (const anim of animations.values()) anim.cancel();
    animations.clear();
  }
  const hidden = () => {
    root.toggleAttribute('data-hidden', document.hidden);
    if (document.hidden) settle();
  };
  hidden();
  document.addEventListener('visibilitychange', hidden);
  table.addEventListener('pointerdown', settle, true);
  table.addEventListener('keydown', settle, true);
  function gesture(node: HTMLElement, frames: Keyframe[], ms: number, delay = 0) {
    const rate = pace();
    if (!rate) return;
    animations.get(node)?.cancel();
    const anim = node.animate(frames, { duration: ms * rate, delay: delay * rate, easing: node === shade ? 'linear' : 'ease-out' });
    animations.set(node, anim);
  }
  function danger(check: Match['check']) {
    root.dataset.check = check == null ? '' : check === match.you ? 'player' : 'rival';
  }
  function turn(yours: boolean) {
    const nod = yours && sawCapture && !root.dataset.check;
    settle();
    root.toggleAttribute('data-active', !yours);
    if (!nod) return;
    // He looks down at the capture for a beat, then meets the player's eyes again.
    gesture(head, [{ transform: 'translateY(-4%)' }, { transform: 'translateY(13%) rotate(-5deg)', offset: .31 },
      { transform: 'translateY(10%) rotate(-4deg)', offset: .64 }, { transform: 'none' }], 830);
    gesture(eyes, [{ transform: 'none' }, { transform: 'scaleY(.28)', opacity: .38, offset: .28 },
      { transform: 'scaleY(.4)', opacity: .6, offset: .64 }, { transform: 'none' }], 830);
  }
  function watch(move: DramaMove) {
    settle();
    const { across, down } = gaze(move, match.you === 1, table.dataset.form === 'wide');
    function follow() {
      neck.style.setProperty('--look', String(across));
      neck.style.setProperty('--dip', String(down));
    }
    // His order stays warm until the checking move has finished on the board.
    danger(move.yours ? move.check : null);
    const rate = pace();
    const brace = magic?.brace(move);
    if (brace) {
      gesture(stance, [{ transform: 'none' }, { transform: 'translateY(5%) scale(.94) rotate(3deg)', offset: .23 },
        { transform: 'translateY(4%) scale(.95)', offset: .58 }, { transform: 'none' }], brace, 100);
      gesture(head, [{ transform: 'none' }, { transform: 'translate(5%,10%) rotate(-7deg)', offset: .2 },
        { transform: 'translateY(7%) rotate(-4deg)', offset: .6 }, { transform: 'none' }], brace, 100);
      gesture(eyes, [{ transform: 'none' }, { transform: 'scaleY(.21)', offset: .2 },
        { transform: 'scaleY(.42)', offset: .57 }, { transform: 'none' }], brace, 100);
    }
    if (!rate || !move.yours || !move.captured.some(victim => victim.side !== match.you)) { follow(); return; }
    // Let the board paint the first frame before we move the helmet or composite the shade.
    dim = window.setTimeout(() => {
      follow();
      gesture(shade, [{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .52 }, { opacity: 0 }], move.piece === 'paladin' ? 1400 : 870);
    }, 70 * rate);
  }
  function answer(move: DramaMove) {
    watch(move);
    root.setAttribute('data-active', '');
    const attack = move.captured.length > 0;
    gesture(light, [{ opacity: 0 }, { opacity: .35, offset: .45 }, { opacity: 0 }], 210);
    if (attack && !move.cast && orders?.order(move.from, move.captured[0].square, move.to)) return;
    if (magic?.order(move)) {
      const drive = attack || move.cast;
      gesture(head, [{ transform: 'translateY(7%)' }, { transform: 'translateY(-3%) rotate(-4deg)', offset: .24 },
        { transform: 'translateY(4%) rotate(-2deg)', offset: .78 }, { transform: 'none' }], drive ? 730 : 370);
      gesture(eyes, [{ transform: 'scaleY(.4)' }, { transform: 'scaleY(1.55)', offset: .2 }, { transform: 'none' }], 310);
      return;
    }
    gesture(stance, [
      { transform: 'none' }, { transform: 'translateY(4%) scale(.94)', offset: .17 },
      { transform: attack ? 'translate(-1%, 13%) rotate(-4deg) scale(1.16)' : 'translate(-1%, 6%) scale(1.07)', offset: .62 },
      { transform: 'none' },
    ], attack ? 760 : 530);
    gesture(head, [{ transform: 'none' }, { transform: 'translateY(11%) scale(1.12)', offset: .5 }, { transform: 'none' }], attack ? 780 : 480);
    gesture(flare, [{ opacity: 0 }, { opacity: .8, offset: .38 }, { opacity: 0 }], attack ? 205 : 400);
  }
  function blow(hit: DramaEvents['contact']) {
    orders?.extinguish();
    magic?.extinguish();
    animations.get(light)?.cancel();
    animations.get(flare)?.cancel();
    if (!hit.animated) { settle(); return; }
    if (!hit.yours && hit.captured.side === match.you) sawCapture = true;
    const loss = recoil(hit);
    if (!loss) return;
    const { delay, heavy } = loss;
    gesture(stance, [{ transform: 'none' }, { transform: heavy ? 'translate(2%, -2%) rotate(4deg) scale(.93)' : 'rotate(2deg) scale(.97)', offset: .21 },
      { transform: 'translateY(2%) rotate(-1deg)', offset: .58 }, { transform: 'none' }], heavy ? 780 : 510, delay);
    gesture(head, [{ transform: 'none' }, { transform: 'translate(4%, -2%) rotate(6deg)', offset: .21 },
      { transform: 'translateY(8%) rotate(-4deg)', offset: .62 }, { transform: 'none' }], 760, delay);
    gesture(eyes, [{ transform: 'none' }, { transform: 'scaleY(.23)', opacity: .14, offset: .19 },
      { transform: 'scaleY(.55)', opacity: .38, offset: .67 }, { transform: 'none' }], 850, delay);
    if (hands) gesture(hands, [{ transform: 'none' }, { transform: 'translateY(-2%) rotate(-2deg) scale(1.04)', offset: .26 }, { transform: 'none' }], 650, delay);
    gesture(smoke, [{ transform: 'none' }, { transform: 'translateY(5%) scaleX(.55)', opacity: .05, offset: .28 }, { transform: 'none' }], 930, delay);
  }
  function leave(keepPortrait = false) {
    document.removeEventListener('visibilitychange', hidden);
    table.removeEventListener('pointerdown', settle, true);
    table.removeEventListener('keydown', settle, true);
    settle();
    const release = () => { if (keepPortrait) danger(null); orders?.leave(); magic?.leave(); shade.remove(); };
    // Settle immediately. Let the camera read the table before removing
    // hidden props, so its first frame only needs one layout.
    if (keepPortrait && table.isConnected && !document.hidden) queueMicrotask(() => requestAnimationFrame(release));
    else release();
    if (keepPortrait && table.dataset.rival && !table.hasAttribute('data-symbols') && document.documentElement.dataset.boardStyle !== 'pixel') {
      // Leave only the still portrait for the result, with no listeners or moving parts.
      root.dataset.hidden = ''; root.dataset.finished = '';
      root.removeAttribute('data-active'); neck.removeAttribute('style');
      return;
    }
    root.remove(); delete table.dataset.rival;
    title.textContent = was; level.textContent = difficulty;
  }
  danger(match.check);
  turn(match.turn === match.you);
  return { leave, turn, danger, watch, answer, blow };
}

function leave() { seat?.leave(); seat = undefined; }
function finish() { seat?.leave(true); seat = undefined; }
export function sit(table: HTMLElement, match: Match) {
  leave();
  seat = portrait(table, match);
}

onDrama('matchLeft', leave);
onDrama('matchEnd', () => finish());
onDrama('moveStaged', move => seat?.watch(move));
onDrama('undo', move => seat?.watch({ ...move, to: move.from, cast: null, captured: [] }));
onDrama('handOver', ({ yours, check }) => { seat?.danger(check); seat?.turn(yours); });
onDrama('botThinking', () => seat?.turn(false));
onDrama('replyMove', move => move.mate ? finish() : seat?.answer(move));
onDrama('moveCommitted', move => { if (move.mate) finish(); });
onDrama('contact', event => seat?.blow(event));
