/**
 * "Your turn" emails: one when a turn waits, and one reminder on the last day. Only for a player who said yes.
 * A move does nothing for them and waits for nothing: the job (/internal/messages) reads the games as they are, a few
 * minutes later. kingdown_jobs.claim_turn_message (migration 0030) holds every rule about who gets a message and when.
 * It writes the try down before it gives the address, so a crash or a second run cannot send a message twice.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { diagnostic } from '../plugin/diagnostics';
import { Budget, STEP_MS } from './budget';
import type { Mail, Sender } from './mail';

/** The owner's decision. While it is false there is no job, no stop link and no note of a visit, and the alert choices load
 *  and save as before migration 0030. */
export const TURN_EMAILS: boolean = false;
/** What a player gets who has not chosen: no "your turn" email and no reminder before a yes. Only this line decides it. A
 *  choice that the player made always wins. */
export const EMAIL_DEFAULT = false;
/** How long a turn waits before its email: a player who answers sooner gets none. */
export const PAUSE_MINUTES = 10;
/** The bound of one send, in case the sender has none. */
export const SEND_MS = 10_000;

export type MessageKind = 'turn' | 'reminder';
/** One claimed message: a row of kingdown_jobs.claim_turn_message. */
export interface TurnMessage { player: string; message: MessageKind; game: string; turn: number; address: string; opponent: string | null; deadline: Date; first_turn: boolean }

export const STOP_PATH = '/api/email/stop';
/** The server secret also signs other things, so this text keeps the signatures apart. */
const sign = (secret: string, body: string) => createHmac('sha256', secret).update(`kingdown:stop-email:${body}`).digest();
const usable = (secret: string | undefined): secret is string => !!secret && secret.length >= 32;

/** Stops both emails about the matches of one player, and can do nothing else. It holds no address. It stays valid until
 *  the server secret changes. */
export function stopToken(secret: string, player: string): string {
 const body = player.replaceAll('-', '').toLowerCase();
 return `${body}.${sign(secret, body).toString('base64url')}`;
}
/** The player of a token that this server signed, else undefined. */
export function readStopToken(secret: string | undefined, token: string | null): string | undefined {
 const [, body, signature] = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(token ?? '') ?? [];
 if (!usable(secret) || !body || !timingSafeEqual(Buffer.from(signature, 'base64url'), sign(secret, body))) return;
 return body.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** The email. Each try of one message has the same words and the same key, so the mail service can drop a second copy. */
export function turnMail(m: TurnMessage, publicOrigin: string, secret: string): Mail {
 const name = m.opponent ?? 'your opponent', stop = `${publicOrigin}${STOP_PATH}?t=${stopToken(secret, m.player)}`;
 const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(m.deadline);
 const reminder = m.message === 'reminder';
 return {
  to: m.address, key: `kingdown-${m.message}-${m.player}-${m.game}-${m.turn}`,
  subject: reminder ? `Less than 24 hours to move against ${name}` : `Your turn against ${name}`,
  text: `It is your turn against ${name} in King Down.

Move before ${day}, ${m.deadline.toISOString().slice(11, 16)} UTC, or ${m.first_turn ? 'the match is cancelled' : 'you lose the match'}.

Open the match: ${publicOrigin}/next.html#online=${m.game}

You get this email because emails about your matches are on.
Stop these emails: ${stop}
`,
  headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
 };
}

export interface TurnMessageOptions { pool: () => Pool; publicOrigin: string; secret?: string; send?: Sender }
/** The job. `deadline` is the end of the request's budget: a message starts only when all its steps still fit. */
export function createTurnMessages({ pool, publicOrigin, secret, send }: TurnMessageOptions): (deadline: number) => Promise<{ sent: number; failed: number }> {
 let warned = false;
 const off = (reason: string) => { if (!warned) console.warn(`King Down turn emails are off: ${reason}`); warned = true; return { sent: 0, failed: 0 }; };
 return async deadline => {
  if (!send || !usable(secret)) return off('no mail settings or no server secret');
  const budget = new Budget(deadline), db = budget.pool(pool());
  let sent = 0, failed = 0;
  while (budget.fits(2 * STEP_MS + SEND_MS)) {
   let due: TurnMessage | undefined;
   try {
    due = (await db.query('select * from kingdown_jobs.claim_turn_message(make_interval(mins => $1),$2,$3)',
     [PAUSE_MINUTES, EMAIL_DEFAULT, EMAIL_DEFAULT])).rows[0];
   } catch (error) {
    // 42883: no such function, so migration 0030 is not there.
    if ((error as { code?: string }).code === '42883') return off('migration 0030 is missing');
    throw error;
   }
   if (!due) break;
   try {
    // No database connection is held while the mail service answers.
    const stop = AbortSignal.timeout(SEND_MS);
    await Promise.race([send(turnMail(due, publicOrigin, secret), stop),
     new Promise((_, reject) => stop.addEventListener('abort', () => reject(new Error('The mail service did not answer in time')), { once: true }))]);
    sent++;
    // If this is lost, the next try has the same key, and the mail service drops it.
    await db.query('select kingdown_jobs.close_turn_message($1,$2,$3,$4)', [due.player, due.message, due.game, due.turn]);
   } catch (error) { failed++; console.error('King Down turn email failed', diagnostic(error)); }
  }
  return { sent, failed };
 };
}
