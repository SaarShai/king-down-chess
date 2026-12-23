import { PLAIN_KINGS, type Color, type KingName } from '../../rules/engine';
import { kingLabel } from '../play/texts';
import './court.css';

// Centre the bare helmet and the hands in the kneeling half of the
// 1280px paintings. A seated Shadow has his own frontal view at the table.
const shoulders: Record<KingName, [centre: number, top: number, size: number, light: string]> = {
  Shadow: [945, 265, 390, '#c773ff'],
  Flame: [971, 275, 366, '#ff7932'],
  Frost: [959, 284, 396, '#62c9ff'],
  Spirit: [993, 232, 388, '#ffcb72'],
  Mud: [986, 253, 423, '#ff9961'],
  Stratus: [973, 259, 408, '#5caaff'],
};

export function opponentPose(choice: KingName | undefined, side: Color, bowed: boolean) {
  const king = choice ?? PLAIN_KINGS[side];
  const [centre, top, size, light] = shoulders[king];
  const front = bowed && side === 1 && king === 'Shadow';
  const file = front ? 'at-rest' : (bowed ? 'bow-' : '') + king.toLowerCase() + (side ? '-b' : '-w');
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
  if (!game || !row || !name || !rank || !card.isConnected) return;
  const pose = opponentPose(choice, side, bowed);
  const painting = new Image();
  painting.alt = ''; painting.draggable = false;
  painting.src = '/ui/crown/' + pose.file + '.webp';
  Object.assign(painting.style, pose.crop);
  await painting.decode();
  if (!card.isConnected || !row.isConnected || game.hasAttribute('data-rival') || row.hasAttribute('data-court')) return;
  const bust = document.createElement('div');
  bust.className = 'crown-bust';
  bust.setAttribute('aria-hidden', 'true');
  bust.style.setProperty('--glow', pose.light);
  bust.append(painting);
  name.textContent = kingLabel(choice, side);
  rank.textContent += ' Bot';
  row.dataset.court = pose.view;
  row.append(bust);
}
