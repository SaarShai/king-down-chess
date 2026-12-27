import { resultShareEnvironment, type ShareEnv, type ShareOutcome, type ShareResult } from '../play/result-share';

/** A single file for a single press. Prepare and test the exact payload before
 * showing the control, so even a slow device can share within the tap. The words and
 * the link go with the picture, and also alone where the browser cannot share files. */
export function readyPicture(outcome: ShareOutcome, picture: Blob, { text, url }: { text: string; url: string }, env: ShareEnv = resultShareEnvironment()) {
  const name = 'king-down-' + outcome + '.jpg', title = 'King Down';
  let payload: ShareData | undefined;
  if (env.share && env.canShare && typeof File === 'function') {
    try {
      const file = new File([picture], name, { type: 'image/jpeg' });
      const data = { title, files: [file], text, url };
      if (env.canShare(data)) payload = data;
      else {
        const plain = { title, files: data.files, text: text + '\n' + url };
        if (env.canShare(plain)) payload = plain;
      }
    } catch { /* The words and the link can still go. */ }
  }
  return {
    native: !!payload,
    async send(): Promise<ShareResult> {
      if (env.share) {
        try { await env.share(payload ?? { title, text, url }); return 'shared'; }
        catch (err) {
          if ((err as { name?: string } | null)?.name === 'AbortError') return 'cancelled';
          if (payload) return 'failed';
        }
      }
      // No sheet: copy the words and the link, then save the picture beside them. Never the picture alone.
      try { if (!await env.copy?.(text + ' ' + url)) return 'failed'; }
      catch { return 'failed'; }
      try { env.download?.(picture, name); } catch { /* The link is copied. */ }
      return 'copied';
    },
  };
}

export const phonePicture = (width: number, height: number, coarse: boolean) =>
  width < 600 || (height < 600 && coarse);
