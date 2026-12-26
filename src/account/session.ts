/** The website session uses the same storage key in each entry. */
export const AUTH_KEY = 'kingdown.auth';
/** The guest seat of this browser (interface/people/guest-seat.ts). Its place is here, so that Home can look for it without the account code. */
export const SEAT_STORE = 'kingdown.guest-seat.v1';
/** A provider sign-in on its way back keeps its record in the tab under this key (online/sign-in.ts). */
export const SIGN_IN_FLOW_KEY = 'kingdown.account-signin';
/** The address fields of a provider's return. */
export const CALLBACK_FIELDS = ['code', 'sb_flow_id', 'error', 'error_code', 'error_description', 'state', 'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'type'];
/** True when the address carries a provider's return, in the query or the fragment. */
export function hasSignInCallback(href: string): boolean {
  const url = new URL(href), fragment = new URLSearchParams(url.hash.slice(1));
  return CALLBACK_FIELDS.some(key => url.searchParams.has(key) || fragment.has(key));
}

export type AccountSession = { userId: string; accessToken: string };

// A token refresh keeps the session ID. Opaque test tokens compare by their bytes.
export function sessionKey(value: AccountSession): string {
  try {
    const key = JSON.parse(atob(value.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id;
    if (typeof key === 'string' && key) return key;
  } catch { /* Opaque tokens compare by their exact bytes. */ }
  return value.accessToken;
}
