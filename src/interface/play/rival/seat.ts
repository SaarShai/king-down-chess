import { onDrama, type DramaEvents, type DramaMove } from '../drama';
import { kingLabel } from '../texts';
import { gaze } from './gaze';
import { command } from './order';
import './seat.css';

type Match = DramaEvents['matchStart'];
type Seat = ReturnType<typeof portrait>;
let seat: Seat | undefined;

function part(parent: HTMLElement, name: string) {
  const el = document.createElement('span');
  el.className = 'rival-' + name;
  parent.append(el);
  return el;
}
function paint(parent: HTMLElement, file: string) {
  const image = new Image();
  image.alt = ''; image.draggable = false; image.src = '/ui/rival/' + file + '.webp';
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
  const light = part(root, 'aura'), smoke = part(root, 'smoke');
  part(smoke, 'mist'); part(smoke, 'mist');
  const stance = part(root, 'stance'), breath = part(stance, 'breath');
  const armour = part(breath, 'armour'), torso = paint(armour, 'guard');
  const hands = part(armour, 'grip');
  paint(hands, 'guard');
  const neck = part(breath, 'neck'), head = part(neck, 'face'), helm = paint(head, 'helm');
  const eyes = part(head, 'eyes');
  part(eyes, 'eye'); part(eyes, 'eye');
  const flare = part(head, 'flare');
  function pace() {
    const style = document.documentElement.dataset;
    if (document.hidden || table.hasAttribute('data-symbols') || style.boardStyle === 'pixel' || style.motion === 'reduce') return 0;
    return style.motion === 'fast' ? .5 : 1;
  }
  const orders = command(table, root, stance, pace);

  void Promise.all([helm.decode(), torso.decode()]).then(() => {
    if (!root.isConnected) return;
    title.textContent = kingLabel(match.kings[1 - match.you], match.you ? 0 : 1);
    level.textContent = difficulty + ' Bot';
    table.dataset.rival = 'shadow';
  }).catch(() => root.remove());

  const animations = new Map<HTMLElement, Animation>();
  const hidden = () => {
    root.toggleAttribute('data-hidden', document.hidden);
    if (document.hidden) {
      orders.clear();
      for (const anim of animations.values()) anim.cancel();
    }
  };
  hidden();
  document.addEventListener('visibilitychange', hidden);
  function gesture(node: HTMLElement, frames: Keyframe[], ms: number) {
    const rate = pace();
    if (!rate) return;
    animations.get(node)?.cancel();
    const anim = node.animate(frames, { duration: ms * rate, easing: 'ease-out' });
    animations.set(node, anim);
  }
  function danger(check: Match['check']) {
    root.dataset.check = check == null ? '' : check === match.you ? 'player' : 'rival';
  }
  function turn(yours: boolean) {
    if (yours) orders.clear();
    root.toggleAttribute('data-active', !yours);
  }
  function watch(move: DramaMove) {
    const { across, down } = gaze(move, match.you === 1);
    neck.style.setProperty('--look', String(across));
    neck.style.setProperty('--dip', String(down));
    danger(move.check);
  }
  function answer(move: DramaMove) {
    watch(move);
    turn(false);
    const attack = move.captured.length > 0;
    if (attack && !move.cast && orders.order(move.from)) return;
    gesture(stance, [
      { transform: 'none' }, { transform: 'translateY(4%) scale(.94)', offset: .17 },
      { transform: attack ? 'translate(-1%, 13%) rotate(-4deg) scale(1.16)' : 'translate(-1%, 6%) scale(1.07)', offset: .62 },
      { transform: 'none' },
    ], attack ? 760 : 530);
    gesture(head, [{ transform: 'none' }, { transform: 'translateY(11%) scale(1.12)', offset: .5 }, { transform: 'none' }], attack ? 780 : 480);
    gesture(flare, [{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: .75, offset: .6 }, { opacity: 0 }], attack ? 860 : 490);
  }
  function blow({ yours, captured }: DramaEvents['contact']) {
    const heavy = captured.piece !== 'pawn';
    if (yours) {
      gesture(stance, [{ transform: 'none' }, { transform: heavy ? 'translate(6%, -4%) rotate(8deg) scale(.88)' : 'translate(3%, -2%) rotate(4deg) scale(.95)', offset: .14 },
        { transform: 'translateY(3%) rotate(-1deg)', offset: .52 }, { transform: 'none' }], heavy ? 890 : 510);
      gesture(head, [{ transform: 'none' }, { transform: 'translate(7%, -3%) rotate(10deg)', offset: .21 }, { transform: 'none' }], 610);
      gesture(hands, [{ transform: 'none' }, { transform: 'translateY(-2%) rotate(-2deg) scale(1.04)', offset: .26 }, { transform: 'none' }], 650);
    }
    gesture(smoke, [{ transform: 'none' }, { transform: 'translateY(-9%) scaleX(1.34)', opacity: 1, offset: .24 }, { transform: 'none' }], 780);
    gesture(light, [{ opacity: 1, transform: 'scale(1.27)' }, { opacity: 0 }], 530);
  }
  function leave() {
    document.removeEventListener('visibilitychange', hidden);
    for (const anim of animations.values()) anim.cancel();
    orders.leave();
    root.remove(); delete table.dataset.rival;
    title.textContent = was; level.textContent = difficulty;
  }
  danger(match.check);
  turn(match.turn === match.you);
  return { leave, turn, danger, watch, answer, blow };
}

function leave() { seat?.leave(); seat = undefined; }
export function sit(table: HTMLElement, match: Match) {
  leave();
  seat = portrait(table, match);
}

onDrama('matchLeft', leave);
onDrama('matchEnd', leave);
onDrama('moveStaged', move => seat?.watch(move));
onDrama('undo', move => seat?.watch({ ...move, to: move.from, captured: [] }));
onDrama('handOver', ({ yours, check }) => { seat?.turn(yours); seat?.danger(check); });
onDrama('botThinking', () => seat?.turn(false));
onDrama('replyMove', move => move.mate ? leave() : seat?.answer(move));
onDrama('moveCommitted', move => { if (move.mate) leave(); });
onDrama('contact', event => seat?.blow(event));
