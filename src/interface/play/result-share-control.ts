import { button } from '../ui/kit.js';
import { resultShareBlob, resultShareEnvironment, shareMatchResult, type ResultShareSummary } from './result-share';

const feedback = {
  shared: ['Shared', 'Result shared.'],
  downloaded: ['Downloading', 'Result image download started.'],
  copied: ['Copied', 'Result copied.'],
  failed: ['Try again', 'Could not share the result. Try again.'],
};

/** Prepare the optional picture early so a tap can call the system share sheet at once. */
export function resultShareControl(summary: ResultShareSummary, announce: (line: string) => void, prepare = resultShareBlob, share = shareMatchResult): HTMLButtonElement {
  let picture: Blob | null = null, busy = false;
  void prepare(summary).then(blob => { picture = blob; }, () => {});
  const control = button('Share result', { onPress: async () => {
    if (busy) return;
    busy = true;
    control.setAttribute('aria-busy', 'true');
    try {
      const outcome = await share(summary, resultShareEnvironment(picture));
      if (outcome !== 'cancelled' && control.isConnected) {
        const [label, line] = feedback[outcome];
        control.querySelector('[data-button-label]')!.textContent = label;
        control.setAttribute('aria-label', 'Share result');
        control.toggleAttribute('data-shared', outcome !== 'failed');
        announce(line);
      }
    } finally { busy = false; control.removeAttribute('aria-busy'); }
  } });
  control.classList.add('play-result-share');
  return control;
}
