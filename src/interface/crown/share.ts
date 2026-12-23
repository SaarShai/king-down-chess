import { PLAIN_KINGS, type Color, type KingName, type Rules } from '../../rules/engine';
import { button, setButtonState } from '../ui/kit.js';
import { headlineOf, type ResultShareSummary } from '../play/result-share';

type Score = Pick<ResultShareSummary, 'outcome' | 'ending' | 'turns'>;
export interface Picture extends Score {
  king: KingName;
  dark: boolean;
  plain: boolean;
  peer?: KingName;
}

/** Only the public result and the figures cross this boundary. No position, player names or saved data. */
export function pictureOf({ outcome, ending, turns }: Score, player: Color, kings: Rules['kings']): Picture {
  const opponent = player === 0 ? 1 : 0;
  const side: Color = outcome === 'draw' ? 0 : outcome === 'win' ? opponent : player;
  return {
    outcome, ending, turns, king: kings[side]?.king ?? PLAIN_KINGS[side], dark: !!side, plain: !kings[side],
    ...(outcome === 'draw' ? { peer: kings[1]?.king ?? PLAIN_KINGS[1] } : {}),
  };
}

export const turnLabel = (count: number) => `${count} ${count === 1 ? 'turn' : 'turns'}`;
export const captionOf = (score: Score) => score.ending === 'checkmate'
  ? `King Down · I ${score.outcome === 'win' ? 'won' : 'lost'} by checkmate in ${turnLabel(score.turns)}.`
  : `King Down · ${headlineOf(score)} · ${turnLabel(score.turns)}.`;

/** The result shows a ready-to-share print. Menu still offers the full preview. */
export function pictureButton(score: Score, player: Color, kings: Rules['kings'], announce: (s: string) => void, body: HTMLElement) {
  const card = pictureOf(score, player, kings);
  if (score.outcome !== 'draw') {
    void import('./preview').then(({ thumbnail }) => thumbnail(body, card, announce)).catch(() => {});
  }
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
      text.readOnly = true; text.className = 'play-result-copy'; text.value = captionOf(card);
      text.setAttribute('aria-label', 'Result text');
      open.parentElement?.querySelector('.play-result-copy')?.remove();
      open.before(text); text.focus(); text.select();
      announce('The picture is unavailable. Copy the selected result text.');
    } finally { setButtonState(open, { label: 'Share result' }); }
  } });
  open.classList.add('play-result-share');
  return open;
}
