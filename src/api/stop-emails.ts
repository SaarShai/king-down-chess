/**
 * The link in a "your turn" email that stops these emails, with no sign-in (STOP_PATH). GET shows one button and changes
 * nothing, because mail programs open links by themselves. POST stops the emails: from the button, or from the mail
 * program's own unsubscribe button (RFC 8058), which comes from another site, with no cookie and no JSON. So this route
 * has none of the API's session, origin and account-switch checks: the signed token is the only permission, and it can
 * only turn the emails about a player's matches off.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AccountService } from '../online/accounts';
import { readStopToken } from '../online/turn-messages';
import { pluginOrigin } from '../plugin/auth';
import { diagnostic } from '../plugin/diagnostics';

const TITLE = 'Emails about your matches', BUTTON = 'Stop these emails';
const BROKEN = ['This link does not work', 'Open the link in the email again. If it still fails, write to <a href="mailto:hello@kingdown.dev">hello@kingdown.dev</a> and we stop the emails.'] as const;
const page = (title: string, text: string, button = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} · King Down</title>
<style>
body { margin: 0; background: #f7f5ed; color: #1d1915; font: 18px/1.5 system-ui, sans-serif; }
main { max-width: 480px; margin: 12vh auto 0; padding: 0 24px; }
h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; }
p { margin: 0 0 24px; }
a { color: #8a3b2b; }
button { min-height: 48px; padding: 0 24px; border: 0; border-radius: 8px; background: #8a3b2b; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
button:focus-visible { outline: 3px solid #1d1915; outline-offset: 3px; }
</style></head><body><main><h1>${title}</h1><p>${text}</p>${button && `<form method="post"><button>${button}</button></form>`}</main></body></html>
`;

export function createStopEmails({ accounts, secret, publicOrigin }: { accounts: Pick<AccountService, 'setNotificationPrefs'>; secret?: string; publicOrigin: string }): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
 const origin = pluginOrigin(publicOrigin);
 return async (req, res) => {
  req.resume(); // the address has all that this route needs
  const answer = (status: number, html: string) => {
   res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
   res.end(req.method === 'HEAD' ? undefined : html);
  };
  if (!['GET', 'HEAD', 'POST'].includes(req.method ?? '')) { res.setHeader('Allow', 'GET, HEAD, POST'); answer(405, page(...BROKEN)); return; }
  const url = req.headers.host?.toLowerCase() === new URL(origin).host && URL.canParse(req.url ?? '', origin) ? new URL(req.url!, origin) : undefined;
  const player = readStopToken(secret, url?.searchParams.get('t') ?? null);
  if (!player) { answer(404, page(...BROKEN)); return; }
  if (req.method !== 'POST') { answer(200, page(TITLE, 'Do you want to stop them?', BUTTON)); return; }
  try { await accounts.setNotificationPrefs(player, { turn: { email: false }, reminder: { email: false } }); }
  catch (error) {
   // 23503: the account is gone, so no email can go out.
   if ((error as { code?: string }).code !== '23503') {
    console.error('King Down stop link failed', { requestId: randomUUID(), ...diagnostic(error) });
    res.setHeader('Retry-After', '5');
    answer(503, page('That did not work', 'Try again.', BUTTON)); return;
   }
  }
  answer(200, page('The emails are off', 'We will not email you about your matches.'));
 };
}
