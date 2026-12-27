import type { Client } from '../account/client';
import type { AccountSession } from '../account/session';
import { accountPath, parseAccountRoute, type AccountEntryRoute } from './routes';
import type { Provider } from '../account/providers';
import { appleSignInEnabled } from '../account/apple';

const FLOW_KEY = 'kingdown.account-signin';
const MAX_AGE_MS = 600_000;
const FLOW = /^[A-Za-z0-9_-]{8,64}$/;
const CALLBACK_FIELDS = ['code', 'sb_flow_id', 'error', 'error_code', 'error_description', 'state', 'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'type'];
export const YOU_SIGN_IN = '/next.html#you';
export const EARLY_SIGN_IN = '/early';
type PageReturn = { screen: 'you' } | { screen: 'early' };
type SignInRoute = AccountEntryRoute | PageReturn;

export type SignInHost = {
  /** The new interface opts in. The old account entry keeps its route and provider set. */
  entryPath?: '/next.html';
  location: Pick<Location, 'href' | 'assign'>;
  history: Pick<History, 'state' | 'replaceState'>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now: () => number;
  client: () => Promise<Pick<Client, 'startAccountSignIn' | 'finishAccountSignIn'>>;
};

function targetRoute(target: unknown, origin: string, entryPath?: SignInHost['entryPath']): SignInRoute | undefined {
  if (target === EARLY_SIGN_IN) return entryPath ? { screen: 'early' } : undefined;
  if (target === YOU_SIGN_IN) return entryPath ? { screen: 'you' } : undefined;
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.length > 400 || /[\\\s]/.test(target)) return;
  const path = target.split(/[?#]/)[0];
  // Check the raw path before URL removes dot segments.
  if (/%/.test(path) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) return;
  const url = new URL(target, origin);
  if (url.origin !== origin || url.username || url.password) return;
  return parseAccountRoute(url);
}

export function signInPath(route: SignInRoute, entryPath?: '/next.html'): string {
  if (route.screen === 'early') return EARLY_SIGN_IN;
  if (route.screen === 'you') return YOU_SIGN_IN;
  if (!entryPath) return accountPath(route);
  if (route.screen === 'game') return `${entryPath}#online=${route.gameId}`;
  if (route.screen === 'join') return `${entryPath}#join=${route.key ?? ''}`;
  return entryPath + (route.screen === 'new-friend' ? '#person' : '#play');
}
// A slower provider startup cannot replace the sign-in that superseded it.
const starting = new WeakMap<SignInHost, symbol>();
export function cancelAccountSignIn(host: SignInHost) {
  starting.delete(host);
  host.storage.removeItem(FLOW_KEY);
}
export async function beginAccountSignIn(provider: Provider, target: string, host: SignInHost, claimSeatId?: string): Promise<void> {
  cancelAccountSignIn(host);
  const route = targetRoute(target, new URL(host.location.href).origin, host.entryPath);
  if (!route || (provider !== 'google' && provider !== 'github' && !(provider === 'facebook' && host.entryPath) && !(provider === 'apple' && host.entryPath && appleSignInEnabled(import.meta.env)))) throw new TypeError('Invalid sign-in target');
  const attempt = Symbol();
  starting.set(host, attempt);
  const { url, flowId } = await (await host.client()).startAccountSignIn(provider, ...(host.entryPath ? [{ entryPath: host.entryPath }] : []));
  const created = host.now();
  if (starting.get(host) !== attempt || !FLOW.test(flowId) || !Number.isFinite(created)) throw new TypeError('Sign-in did not start');
  host.storage.setItem(FLOW_KEY, JSON.stringify({ flow: flowId, target: signInPath(route), created, claimSeatId }));
  try { host.location.assign(url); } catch (error) { cancelAccountSignIn(host); throw error; }
}

export type SignInReturn =
  | { status: 'none' }
  | { status: 'retry'; reason?: 'expired'; route?: PageReturn }
  | { status: 'signed-in'; session: AccountSession; route: SignInRoute; claimSeatId?: string };

export async function consumeSignInReturn(host: SignInHost): Promise<SignInReturn> {
  const url = new URL(host.location.href), query = url.searchParams, fragment = new URLSearchParams(url.hash.slice(1));
  if (!CALLBACK_FIELDS.some(key => query.has(key) || fragment.has(key))) return { status: 'none' };
  let retry: Extract<SignInReturn, { status: 'retry' }> = { status: 'retry' };
  let stored: string | null = null, cleared = true;
  // Clear the address and consume the tab record before the SDK starts.
  try { host.history.replaceState(host.history.state, '', host.entryPath ?? '/play/'); }
  catch { cleared = false; }
  try { stored = host.storage.getItem(FLOW_KEY); } catch { cleared = false; }
  try { host.storage.removeItem(FLOW_KEY); } catch { cleared = false; }
  if (!cleared || !stored || url.pathname !== (host.entryPath ?? '/play/') || url.username || url.password) return retry;
  try {
    const record = JSON.parse(stored);
    if (!record || typeof record !== 'object' || Array.isArray(record) || Object.keys(record).some(key => !['flow', 'created', 'target', 'claimSeatId'].includes(key))
      || typeof record.flow !== 'string' || !FLOW.test(record.flow) || typeof record.created !== 'number') return retry;
    const age = host.now() - record.created, route = targetRoute(record.target, url.origin, host.entryPath);
    if (!Number.isFinite(age) || age < 0 || !route) return retry;
    if ('claimSeatId' in record && (!host.entryPath || !['game', 'new-friend'].includes(route.screen)
      || typeof record.claimSeatId !== 'string' || !/^guest-[0-9a-f-]{36}$/.test(record.claimSeatId))) return retry;
    if (route.screen === 'you' || route.screen === 'early') retry = { ...retry, route };
    if (query.getAll('code').length !== 1 || !query.get('code') || query.getAll('sb_flow_id').length !== 1
      || query.get('sb_flow_id') !== record.flow || CALLBACK_FIELDS.some(key => fragment.has(key))
      || CALLBACK_FIELDS.some(key => key !== 'code' && key !== 'sb_flow_id' && query.has(key))) return retry;
    if (age > MAX_AGE_MS) return { ...retry, reason: 'expired' };
    const session = await (await host.client()).finishAccountSignIn(query.get('code')!, record.flow);
    // The early page needs a real navigation. Its host replaces the cleared callback.
    if (route.screen !== 'early') host.history.replaceState(host.history.state, '', signInPath(route, host.entryPath));
    return { status: 'signed-in', session, route, ...(record.claimSeatId && { claimSeatId: record.claimSeatId }) };
  } catch { return retry; }
}
