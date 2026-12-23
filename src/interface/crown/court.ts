import { PLAIN_KINGS, type Color, type KingName } from '../../rules/engine';
import { kingLabel } from '../play/texts';
import './court.css';

// If a new portrait is unavailable, crop the kneeling half of the 1280px
// sheet already used in the fall. The bare helmet and hands stay in view.
const shoulders: Record<KingName, [centre: number, top: number, size: number, light: string]> = {
  Shadow: [945, 265, 390, '#c773ff'],
  Flame: [971, 275, 366, '#ff7932'],
  Frost: [959, 284, 396, '#62c9ff'],
  Spirit: [993, 232, 388, '#ffcb72'],
  Mud: [986, 253, 423, '#ff9961'],
  Stratus: [973, 259, 408, '#5caaff'],
};

export function opponentPose(choice: KingName | undefined, side: Color, bowed: boolean, fallback = false) {
  const king = choice ?? PLAIN_KINGS[side];
  const [centre, top, size, light] = shoulders[king];
  const suit = king.toLowerCase() + (side ? '-b' : '-w');
  const front = bowed && !fallback;
  const file = front ? suit === 'shadow-b' ? 'at-rest' : 'at-rest-' + suit : (bowed ? 'bow-' : '') + suit;
  const crop = bowed && !front ? {
    width: 1280 / size * 100 + '%', left: (0.5 - centre / size) * 100 + '%', top: -top / size * 100 + '%',
  } : {};
  return { file, light, crop, view: front ? 'guard' : bowed ? 'bow' : 'crowned' };
}

/** The result owns this still. Keep the old opponent row until the painting
 * decodes, and leave an active rival or the next match alone. */
export async function atTable(card: HTMLElement, choice: KingName | undefined, side: Color, bowed: boolean) {
  const game = card.closest<HTMLElement>('.play-game');
  const row = game?.querySelector<HTMLElement>('.play-opp');
  const name = row?.querySelector('.play-opponent-name');
  const rank = row?.querySelector('.opponent-clock');
  if (!game || !row || !name || !rank || !card.isConnected || row.hasAttribute('data-court')) return;
  // A victorious rival keeps his actual armour and face. A restored game
  // has no live portrait, so use the king from its existing rules.
  const seated = row.querySelector('.rival-seat[data-finished]');
  if (seated && !bowed) {
    row.dataset.court = 'seated';
    return;
  }
  let pose = opponentPose(choice, side, bowed);
  const painting = new Image();
  painting.alt = ''; painting.draggable = false;
  painting.src = '/ui/crown/' + pose.file + '.webp';
  try { await painting.decode(); }
  catch {
    if (pose.view !== 'guard' || !card.isConnected || !row.isConnected) return;
    pose = opponentPose(choice, side, bowed, true);
    painting.src = '/ui/crown/' + pose.file + '.webp';
    await painting.decode();
  }
  Object.assign(painting.style, pose.crop);
  if (!card.isConnected || !row.isConnected || row.hasAttribute('data-court')) return;
  if (game.hasAttribute('data-rival') && !seated?.isConnected) return;
  const bust = document.createElement('div');
  bust.className = 'crown-bust';
  if (pose.view === 'guard') {
    const king = choice ?? PLAIN_KINGS[side];
    if (king !== 'Shadow' && king !== 'Spirit') bust.classList.add('crown-braced');
    if (king === 'Stratus' || king === 'Flame') painting.className = 'crown-cloak';
    if (king === 'Spirit') painting.className = 'crown-mantle';
    if (king === 'Shadow' && side === 0) painting.className = 'crown-hilt';
    if (king === 'Frost') painting.className = 'crown-blade';
  }
  bust.setAttribute('aria-hidden', 'true');
  bust.style.setProperty('--glow', pose.light);
  bust.append(painting);
  if (seated) {
    seated.remove();
    delete game.dataset.rival;
  } else {
    name.textContent = kingLabel(choice, side);
    rank.textContent += ' Bot';
  }
  row.dataset.court = pose.view;
  row.append(bust);
}
