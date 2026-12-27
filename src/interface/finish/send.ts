import { copyText } from '../../clipboard';
import { sceneURL } from './route';
import { SCENES, type TryPiece } from './scenes';

export async function sendScene(piece: TryPiece, share = navigator.share?.bind(navigator), copy = copyText) {
  const text = SCENES[piece].title + ' Your turn.', url = sceneURL(piece);
  if (share) {
    try { await share({ text, url }); return 'shared'; }
    catch (error) { if ((error as Error)?.name === 'AbortError') return 'cancelled'; }
  }
  return await copy(text + ' ' + url) ? 'copied' : 'manual';
}
