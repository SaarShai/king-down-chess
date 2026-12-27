import { button } from '../ui/kit.js';
import { copyText } from '../../clipboard';
import { buildResultShareText, resultShareBlob, resultShareEnvironment, shareMatchResult, type ResultShareSummary, type ShareResult } from './result-share';

const feedback = {
  shared: ['Shared', 'Result shared.'],
  downloaded: ['Downloading', 'Result image download started.'],
  copied: ['Copied', 'Result copied.'],
  failed: ['Copy result text', 'Sharing failed. Copy the selected result text.'],
};

/** Prepare the optional picture early so a tap can call the system share sheet at once. */
export function resultShareControl(summary: ResultShareSummary, announce: (line: string) => void, prepare = resultShareBlob, share = shareMatchResult): HTMLButtonElement {
  let picture: Blob | null = null;
  void prepare(summary).then(blob => { picture = blob; }, () => {});
  const control = shareAction('Share result', () => share(summary, resultShareEnvironment(picture)), buildResultShareText(summary), announce);
  control.classList.add('play-result-share');
  return control;
}

/** Keep the share call in the user's press. Cancellation leaves the preview open. */
export function shareAction(label: string, send: () => Promise<ShareResult>, caption: string, announce: (line: string) => void) {
  let busy = false, fallback: HTMLTextAreaElement | undefined;
  const control = button(label, { onPress: async () => {
    if (busy) return;
    busy = true;
    control.setAttribute('aria-busy', 'true');
    try {
      let outcome: ShareResult;
      try {
        if (fallback) outcome = await copyText(fallback.value) ? 'copied' : 'failed';
        else outcome = await send();
      } catch { outcome = 'failed'; }
      if (outcome === 'cancelled' || !control.isConnected) return;
      if (outcome === 'failed') {
        if (!fallback) {
          fallback = document.createElement('textarea');
          fallback.className = 'play-result-copy'; fallback.readOnly = true;
          fallback.setAttribute('aria-label', 'Result text');
          fallback.value = caption;
          const body = control.closest('.play-result')?.querySelector('.play-result-body');
          if (body) body.append(fallback); else control.before(fallback);
        }
        fallback.focus(); fallback.select(); fallback.scrollTop = 0;
      } else {
        fallback?.remove(); fallback = undefined;
      }
      const [label, line] = feedback[outcome];
      control.querySelector('[data-button-label]')!.textContent = label;
      control.setAttribute('aria-label', label);
      control.toggleAttribute('data-shared', outcome !== 'failed');
      announce(line);
    } finally { busy = false; control.removeAttribute('aria-busy'); }
  } });
  return control;
}
