import { afterEach, expect, it, vi } from 'vitest';
import { createTurnMessages, readStopToken, stopToken, turnMail, type TurnMessage } from './turn-messages';

const secret = 'local-test-server-secret-of-32-characters', player = '0f8fad5b-d9cb-469f-a165-70867728950e';
const message: TurnMessage = { player, message: 'turn', game: '7c9e6679-7425-40de-944b-e07fc1f90ae7', turn: 4, address: 'p@example.com', opponent: 'nora', deadline: new Date('2026-12-28T14:05:59Z'), first_turn: false };
afterEach(() => { vi.restoreAllMocks(); });

it('says whose turn it is, until when, and how to stop, in plain text', () => {
 const mail = turnMail(message, 'https://kingdown.dev', secret), stop = `https://kingdown.dev/api/email/stop?t=${stopToken(secret, player)}`;
 expect(mail).toEqual({ to: 'p@example.com', key: `kingdown-turn-${player}-${message.game}-4`, subject: 'Your turn against nora', text: `It is your turn against nora in King Down.

Move before Monday 28 December, 14:05 UTC, or you lose the match.

Open the match: https://kingdown.dev/next.html#online=7c9e6679-7425-40de-944b-e07fc1f90ae7

You get this email because emails about your matches are on.
Stop these emails: ${stop}
`, headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
 expect(turnMail({ ...message, first_turn: true, opponent: null }, 'https://kingdown.dev', secret)).toMatchObject({ subject: 'Your turn against your opponent', text: expect.stringContaining('or the match is cancelled.') });
});

it('gives the reminder its own subject and key, and the same stop link', () => {
 const mail = turnMail({ ...message, message: 'reminder' }, 'https://kingdown.dev', secret);
 expect(mail.subject).toBe('Less than 24 hours to move against nora');
 expect(mail.key).toBe(`kingdown-reminder-${player}-${message.game}-4`);
 expect(readStopToken(secret, new URL(mail.headers!['List-Unsubscribe'].slice(1, -1)).searchParams.get('t'))).toBe(player);
});

it('signs the player into the stop link, and reads nothing that it did not sign', () => {
 const token = stopToken(secret, player);
 expect(readStopToken(secret, token)).toBe(player);
 expect(token).not.toMatch(/@|example/);
 const [body, signature] = token.split('.');
 for (const bad of [null, '', body, `${body}.`, `${body}t.${signature}`, `1${body.slice(1)}.${signature}`, `${token}x`, ` ${token}`, stopToken('another-server-secret-of-32-characters', player)]) expect(readStopToken(secret, bad), String(bad)).toBeUndefined();
 // No secret, no link: nothing can be read either.
 for (const none of [undefined, '', 'short']) expect(readStopToken(none, stopToken(none ?? '', player))).toBeUndefined();
});

it.each([['no sender', { secret }], ['no secret', { send: vi.fn() }], ['a short secret', { send: vi.fn(), secret: 'short' }]])('does nothing with %s, and says so once', async (_name, options) => {
 const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), pool = vi.fn();
 const run = createTurnMessages({ pool, publicOrigin: 'https://kingdown.dev', ...options });
 for (let i = 0; i < 3; i++) expect(await run(Date.now() + 25_000)).toEqual({ sent: 0, failed: 0 });
 expect(pool).not.toHaveBeenCalled();
 expect('send' in options && options.send.mock.calls.length || 0).toBe(0);
 expect(warn).toHaveBeenCalledTimes(1);
});
