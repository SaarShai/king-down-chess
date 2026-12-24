import { PLAIN_KINGS, type Color, type KingName, type Rules } from '../../rules/engine';
import { button, setButtonState } from '../ui/kit.js';
import { movesWord } from '../play/move-count';
import type { ResultShareSummary } from '../play/result-share';
import { kingDisplayName } from '../../king-label';
import { sceneURL } from '../finish/route';

type Score = Pick<ResultShareSummary, 'outcome' | 'ending' | 'turns' | 'scene'>;
export interface Picture extends Score {
  king: KingName;
  dark: boolean;
  plain: boolean;
  peer?: KingName;
}

/** Only the public result and the figures cross this boundary. No position, player names or saved data. */
export function pictureOf({ outcome, ending, turns, scene }: Score, player: Color, kings: Rules['kings']): Picture {
  const opponent = player === 0 ? 1 : 0;
  const side: Color = outcome === 'draw' ? 0 : outcome === 'win' ? opponent : player;
  return {
    outcome, ending, turns, ...(scene ? { scene } : {}), king: kings[side]?.king ?? PLAIN_KINGS[side], dark: !!side, plain: !kings[side],
    ...(outcome === 'draw' ? { peer: kings[1]?.king ?? PLAIN_KINGS[1] } : {}),
  };
}

/** The picture and the words go to people who do not know the game: both say what it is. */
export const GAME_LINE = 'Chess with monsters.';

/** The words sent with the picture: what happened, a dare that the linked scene answers, and what the game is. */
export const captionOf = (card: Picture) => storyOf(card) + ' ' + GAME_LINE;
function storyOf({ outcome, ending, turns, king }: Picture) {
  const after = turns ? `after ${movesWord(turns)}` : 'before the first move';
  if (outcome === 'draw') return `${turns ? movesWord(turns) : 'No moves'} and both Kings still stand. Can you end a King in one move?`;
  const name = kingDisplayName(king);
  if (outcome === 'win') {
    const how = ending === 'checkmate' ? `I brought down the ${name} King in ${movesWord(turns)}.`
      : ending === 'timeout' ? `The ${name} King ran out of time ${after}.` : `The ${name} King gave up ${after}.`;
    return how + ' Can you end him in one?';
  }
  const how = ending === 'checkmate' ? `My King lasted ${movesWord(turns)}. He had such big plans.`
    : ending === 'timeout' ? 'My clock ran out before my ideas did.' : `I gave up my King ${after}. He is not speaking to me.`;
  return how + ' Can you end a King in one move?';
}

/** The link that goes with the picture: a playable scene, never the bare Home. */
export const linkOf = ({ scene }: Picture) => sceneURL(scene ?? 'beast');

/** The film covers the card, and the card is not fitted under it. Fit it again as soon as the film lets go. */
function afterFilm(body: HTMLElement, placed: () => void) {
  const screen = body.closest<HTMLElement>('[data-finale=play]');
  if (!screen) { placed(); return; }
  const film = new MutationObserver(() => {
    if (screen.dataset.finale === 'play') return;
    film.disconnect();
    if (body.isConnected) placed();
  });
  film.observe(screen, { attributes: true, attributeFilter: ['data-finale'] });
}

/** The result shows a ready-to-share print. Menu still offers the full preview. `placed`: the print takes room on the card. */
export function pictureButton(score: Score, player: Color, kings: Rules['kings'], announce: (s: string) => void, body: HTMLElement, placed: () => void, word = 'Share') {
  const card = pictureOf(score, player, kings);
  // Every result offers its picture, a draw too: both kings still stand, and the line asks a friend to end one.
  // The card keeps the picture's room from the start, so its first fit is also right when the picture lands.
  body.dataset.print = '';
  void import('./preview').then(({ thumbnail }) => thumbnail(body, card, announce, word)).catch(() => {}).then(() => {
    if (!body.querySelector('.crown-print')) delete body.dataset.print;
    afterFilm(body, placed);
  });
  return () => menuButton(card, announce);
}

function menuButton(card: Picture, announce: (s: string) => void) {
  const open = button('Share result', { onPress: async () => {
    setButtonState(open, { busy: true, label: 'Preparing picture' });
    try {
      const { preview } = await import('./preview');
      if (open.isConnected) preview(open, card, announce);
    } catch {
      // A first offline visit may have no preview code. Keep the private text selectable.
      if (!open.isConnected) return;
      const text = document.createElement('textarea');
      text.readOnly = true; text.className = 'play-result-copy'; text.value = captionOf(card) + ' ' + linkOf(card);
      text.setAttribute('aria-label', 'Result text');
      open.parentElement?.querySelector('.play-result-copy')?.remove();
      open.before(text); text.focus(); text.select();
      announce('The picture is unavailable. Copy the selected result text.');
    } finally { setButtonState(open, { label: 'Share result' }); }
  } });
  open.classList.add('play-result-share');
  return open;
}
