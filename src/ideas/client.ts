import { apiOrigin } from '../platform';
import type { IdeaKind } from './feature';
import { messageProblem } from './message';

interface Draft { message: string; receipt: string }
const memory = new Map<IdeaKind, Draft>();
const key = (kind: IdeaKind) => 'kingdown.idea.draft.' + kind;
const deviceKey = 'kingdown.idea.device';
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;

/** One unsent draft per kind and tab. Never put the text in account settings,
 * a URL, a background send queue or the persistent device record. */
export function draftFor(kind: IdeaKind): Draft | undefined {
  const current = memory.get(kind);
  if (current) return current;
  try {
    const data = JSON.parse(sessionStorage.getItem(key(kind)) ?? 'null');
    if (typeof data?.message === 'string' && typeof data.receipt === 'string' && uuid.test(data.receipt))
      return { message: data.message, receipt: data.receipt };
  } catch { /* Private browsing can deny storage. */ }
}

export function keepDraft(kind: IdeaKind, message: string) {
  const draft = message ? { message, receipt: crypto.randomUUID() } : undefined;
  if (draft) memory.set(kind, draft);
  else memory.delete(kind);
  try {
    if (draft) sessionStorage.setItem(key(kind), JSON.stringify(draft));
    else sessionStorage.removeItem(key(kind));
  } catch { /* Memory survives a trip to another page in the game. */ }
  return draft;
}

function deviceId() {
  try {
    const saved = localStorage.getItem(deviceKey);
    if (saved && uuid.test(saved)) return saved;
    const device = crypto.randomUUID();
    localStorage.setItem(deviceKey, device);
    return device;
  } catch { return undefined; }
}

export const offlineNote = 'Offline. Your draft is on this device.';

export async function sendIdea(kind: IdeaKind, message: string): Promise<string | undefined> {
  const problem = messageProblem(message);
  if (problem) return problem;
  let draft = draftFor(kind);
  if (draft?.message !== message) draft = keepDraft(kind, message)!;
  if (!navigator.onLine) return offlineNote;
  const device = deviceId();
  if (!device) return 'Allow device storage to send.';
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(apiOrigin + '/api/ideas', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
      referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal,
      body: JSON.stringify({ kind, device, message, receipt: draft.receipt }),
    });
    if (response.status === 204) {
      if (draftFor(kind)?.receipt === draft.receipt) keepDraft(kind, '');
      return;
    }
    if (response.status === 429) return response.headers.has('Retry-After') ? 'Try again in a minute.' : 'Daily limit reached. Try tomorrow.';
    if (response.status === 400) return 'Check your message for links or personal details.';
    if (response.status === 404) return 'Ideas are closed. Your draft is on this device.';
  } catch { /* A lost reply is ambiguous. Reuse the receipt for the same draft. */ }
  finally { clearTimeout(timer); }
  return navigator.onLine ? 'No reply. Draft kept on this device. Try again.' : offlineNote;
}
