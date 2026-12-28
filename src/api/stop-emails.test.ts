import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STOP_PATH, stopToken } from '../online/turn-messages';
import { createStopEmails } from './stop-emails';

const secret = 'local-test-server-secret-of-32-characters', player = '0f8fad5b-d9cb-469f-a165-70867728950e';
let server: Server, link: string, address: string;
const setNotificationPrefs = vi.fn();
beforeEach(async () => {
 setNotificationPrefs.mockReset();
 server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
 address = `http://127.0.0.1:${(server.address() as { port: number }).port}${STOP_PATH}`;
 link = `${address}?t=${stopToken(secret, player)}`;
 const stop = createStopEmails({ accounts: { setNotificationPrefs }, secret, publicOrigin: new URL(address).origin });
 server.on('request', (req, res) => { void stop(req, res); });
});
afterEach(async () => { vi.restoreAllMocks(); server.closeAllConnections(); await new Promise(done => server.close(done)); });

it('shows one button on GET and changes nothing', async () => {
 const reply = await fetch(link), html = await reply.text();
 expect(reply.status).toBe(200);
 expect(html.match(/<button>/g)).toHaveLength(1);
 expect(html).toContain('<form method="post"><button>Stop these emails</button></form>');
 // The page keeps the token out of caches, out of its text and out of other sites.
 expect(html).not.toContain(link.split('t=')[1]);
 expect(html).not.toMatch(/<script|<img|https?:/);
 expect(Object.fromEntries(reply.headers)).toMatchObject({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': expect.stringContaining("default-src 'none'") });
 expect((await fetch(link, { method: 'HEAD' })).status).toBe(200);
 expect(setNotificationPrefs).not.toHaveBeenCalled();
});

it('stops the emails about matches on POST', async () => {
 const reply = await fetch(link, { method: 'POST' });
 expect([reply.status, (await reply.text()).includes('The emails are off')]).toEqual([200, true]);
 expect(setNotificationPrefs.mock.calls).toEqual([[player, { turn: { email: false }, reminder: { email: false } }]]);
});

it('refuses a link that the server did not sign, and another method, without a database call', async () => {
 for (const bad of [address, `${address}?t=x`, `${link}x`, link.replace(/t=./, 't=g')]) for (const method of ['GET', 'POST']) expect((await fetch(bad, { method })).status, `${method} ${bad}`).toBe(404);
 expect((await fetch(link, { method: 'DELETE' })).status).toBe(405);
 expect(setNotificationPrefs).not.toHaveBeenCalled();
});

it('says so when the change fails, and offers the button again', async () => {
 const error = vi.spyOn(console, 'error').mockImplementation(() => {});
 setNotificationPrefs.mockRejectedValueOnce(new Error('no database'));
 const reply = await fetch(link, { method: 'POST' }), html = await reply.text();
 expect(reply.status).toBe(503);
 expect(html).toContain('That did not work');
 expect(html).toContain('<button>Stop these emails</button>');
 expect(JSON.stringify(error.mock.calls)).not.toContain(player);
});
