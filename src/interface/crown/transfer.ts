import { SHARE_URL, resultShareEnvironment, type ShareEnv, type ShareOutcome, type ShareResult } from '../play/result-share';

/** A single file for a single press. Prepare and test the exact payload before
 * showing the control, so even a slow device can share within the tap. */
export function readyPicture(outcome: ShareOutcome, png: Blob, text?: string, env: ShareEnv = resultShareEnvironment()) {
  const name = 'king-down-' + outcome + '.png';
  let payload: ShareData | undefined;
  if (env.share && env.canShare && typeof File === 'function') {
    try {
      const file = new File([png], name, { type: 'image/png' });
      const data = { title: 'King Down', files: [file], url: SHARE_URL, ...(text ? { text } : {}) };
      if (env.canShare(data)) payload = data;
      else {
        const plain = { title: data.title, files: data.files, text: text ? text + '\n' + SHARE_URL : SHARE_URL };
        if (env.canShare(plain)) payload = plain;
      }
    } catch { /* The browser can still save the image locally. */ }
  }
  return {
    native: !!payload,
    async send(): Promise<ShareResult> {
      if (payload && env.share) {
        try { await env.share(payload); return 'shared'; }
        catch (err) {
          if ((err as { name?: string } | null)?.name === 'AbortError') return 'cancelled';
          return 'failed';
        }
      }
      try { return env.download?.(png, name) ? 'downloaded' : 'failed'; }
      catch { return 'failed'; }
    },
  };
}

export const phonePicture = (width: number, height: number, coarse: boolean) =>
  width < 600 || (height < 600 && coarse);
