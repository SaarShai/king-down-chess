// The privacy policy must say what the code does (approval items D9 a, D12 a, D14 a): each cleanup period of the
// daily job, the Settings control by its exact name, OpenAI as a recipient, each kind of stored alert, and what a
// deletion keeps. A changed period, label or alert kind fails here.
// Both pages are checked: the build publishes tools/solo-launch/privacy.html (vite.config.ts). public/privacy.html
// holds Muse text that no build publishes; the owner decides the text (ticket 07 of docs/specs/platform-seam).
// Each page keeps its own words where the two differ.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { DECLINE_DAYS, REQUEST_DAYS } from '../src/match/store';

const pages: { file: string; counters: string; deletion: string; friends?: string }[] = [
 { file: 'public/privacy.html', counters: 'how many new games, new boards, Bot turns and reports you asked for on the website or in the ChatGPT app', deletion: 'badges, alerts and games against the Bot' },
 { file: 'tools/solo-launch/privacy.html', counters: 'how many new games, new boards, Bot turns, draft previews and reports you asked for on the website or through a connector', deletion: 'old progress data, alerts and games against the Bot',
  friends: 'Where kingdown.dev offers friends, two players who both agreed follow each other, so friends get each other\'s time. If you have no friends, Friends only shows your time to nobody.' },
];
describe.each(pages)('$file', ({ file, counters, deletion, friends }) => {
const policy = readFileSync(file, 'utf8'), text = policy.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

test('the policy describes ordinary GitHub access and the unavailable Facebook option', () => {
 expect(text).toContain('sign in with Google, GitHub or an email code');
 expect(text).toContain('Facebook sign-in is unavailable.');
 expect(text).not.toMatch(/\?(?:github|facebook)=1/);
});

test('the policy gives each cleanup period of the daily job', () => {
 const job = readFileSync('src/online/jobs.ts', 'utf8').match(/export async function cleanup[\s\S]*?\n}/)![0];
 const periods = [...new Set([...job.matchAll(/interval '(\d+ (?:days|months))'/g)].map(match => match[1]))].sort();
 expect(periods).toEqual(['12 months', '30 days', '7 days']);
 for (const period of periods) expect(text, period).toContain(`${period}`);
 // Friends: the job takes its two periods from the rules of the requests.
 expect(job).toContain('${REQUEST_DAYS} days'); expect(job).toContain('${DECLINE_DAYS} days');
 expect(text).toContain(`a request to be friends after ${REQUEST_DAYS} days without a yes, and a "Not now" to such a request after ${DECLINE_DAYS} days`);
});

test('the policy names the online control as Settings shows it, says the default applies, and names OpenAI', () => {
 const label = readFileSync('src/plugin/index.html', 'utf8').match(/<legend>(Who sees when you are online)<\/legend>/)![1];
 const html = readFileSync('src/plugin/index.html', 'utf8') + readFileSync('src/account-game/hall.ts', 'utf8');
 expect(html.match(new RegExp(`Symbols only, Show threats, ${label}\\.`, 'g'))).toHaveLength(1);
 expect(text).toContain(`${label} has three choices: Everyone, Friends only and Nobody`);
 expect(text).toContain('Friends only is the default: only a player who follows you and whom you follow gets your time');
 expect(text).toContain('Nobody hides it from all opponents');
 const limit = 'King Down has no way to follow a player yet, so Friends only shows your time to nobody for now.';
 // The older pages keep this sentence until friends are on (docs/specs/friends/README.md, "Before the switch goes on").
 for (const source of [html, readFileSync('docs/submission/review-notes.md', 'utf8')]) expect(source).toContain(limit);
 expect(text).toContain(friends ?? limit);
 expect(text).not.toContain('off by default');
 expect(text).toContain('the default applies, and no setting stops it');
 expect(text).toContain('OpenAI receives what the app sends to ChatGPT');
});

test('the policy names each try counter that the server keeps for an account', () => {
 const migrations = readdirSync('supabase/migrations').map(file => readFileSync(`supabase/migrations/${file}`, 'utf8')).join('\n');
 // A new counter fails here: add it to the list in both privacy pages, then here.
 expect([...migrations.matchAll(/create table if not exists public\.(\w+_tries)/g)].map(match => match[1]).sort()).toEqual(['friend_tries', 'invite_code_tries', 'plugin_tool_tries']);
 expect(text).toContain('how many invitation codes you tried in the last hour');
 expect(text).toContain('how many players you asked to be friends, and how many whole player names you looked up, in the last day');
 // The website API uses the same counter (src/api/http.ts toolTry).
 expect(text).toContain(counters);
});

test('the policy has no placeholder left from the draft', () => {
 expect(policy).not.toMatch(/<[A-Z][A-Z ,."_-]{3,}>/);
 expect(text).not.toContain('can stay after deletion');
});

test('the policy names the alerts and notices that the server stores for an account', () => {
 const code = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map(file => readFileSync(`src/${file}`, 'utf8')).join('\n');
 const kinds = [...code.matchAll(/insert into public\.notifications\(user_id,kind,payload\) values\(\$1,'(\w+)'|notify\.push\(\{ user_id: [^,]+, kind: '(\w+)'/g)].map(match => match[1] ?? match[2]);
 // A new kind fails here: add it to the list item in both privacy pages, then here.
 expect([...new Set(kinds)].sort()).toEqual(['appeal', 'moderation']);
 // The policy also covers turn alerts already stored before the writer was removed.
 expect(text).toContain('alerts about your games against other players (that it is your move), and notices about an action on a report or about an appeal');
 // A deletion deletes them with the account (on delete cascade).
 expect(readFileSync('supabase/migrations/0006_games.sql', 'utf8')).toMatch(/table if not exists public\.notifications \([^;]*user_id uuid not null references auth\.users \(id\) on delete cascade/);
 expect(text).toContain(deletion);
});

test('the policy says that a deletion keeps the handle in stored games and in records of action', () => {
 expect(readFileSync('supabase/migrations/0006_games.sql', 'utf8')).toContain('handle_at_start text');
 expect(readFileSync('supabase/migrations/0008_accounts_safety.sql', 'utf8')).toContain('alter table public.mod_actions add column if not exists handle text');
 expect(text).toContain('The stored game keeps the handle that you had in that game, but not your account number or your email address');
 expect(text).toContain('After a deletion, it keeps the removed handle, if there is one, but not your account number');
 expect(text).not.toContain('no link to your account');
});

test('the policy names stored relations, the block control, its effects and the undo path', () => {
 expect(text).toContain('the players you follow and block');
 expect(text).toContain('open Menu and select Block player');
 expect(text).toContain('Confirm to end follows both ways, stop matches through Find and joins to open games, and hide their messages');
 expect(text).toContain('Your current game continues');
 expect(text).toContain('A block also stops new rematch offers and accepts');
 expect(text).toContain('The end card has Block player after a game ends');
 expect(text).toContain('The same Menu has Unblock player');
 expect(text).toContain('Unblock does not restore follows');
 expect(text).toContain('Profile also lists blocked players, with Unblock for each player');
});


test('the policy keeps the first-party fault disclosure and its 30-day period', () => {
 const paragraph = policy.match(/<p id="fault-reports">([\s\S]*?)<\/p>/)?.[1];
 expect(paragraph).toBeDefined();
 expect(readFileSync('docs/submission/privacy-additions.md', 'utf8')).toContain(`<p id="fault-reports">${paragraph}</p>`);
 for (const words of ['To find and fix faults', 'fault type and name', 'private values removed', '300 characters', 'No code location is sent or stored', 'without code file locations or browser details', 'route path with IDs removed', 'build commit', 'browser family and major version', 'phone or desktop', 'fault group code', 'first and last times', 'Supabase for 30 days', 'not linked to your account', 'no account number, IP address, full browser string, moves, player messages or game IDs', 'no URL query or fragment']) expect(paragraph).toContain(words);
 expect(policy.indexOf('id="fault-reports"')).toBeGreaterThan(policy.indexOf('Vercel keeps them for 1 day'));
 expect(readFileSync('src/diagnostics/server.ts', 'utf8')).toContain("interval '30 days'");
 expect(readFileSync('src/online/jobs.ts', 'utf8')).toContain("client_errors where last_seen<now()-interval '30 days'");
});
});

// The Muse connector (docs/specs/muse-connector, ticket 16 step 4): only the website page names it. The words are
// conditional ("If you connect"), so the page is true before the connector serves and before Meta's review passes.
test('the website policy names Meta as a recipient of the Muse connector, and Muse only there, in the stored link and in the surface', () => {
 const policy = readFileSync('public/privacy.html', 'utf8');
 const paragraph = policy.match(/<p id="muse-connector">([\s\S]*?)<\/p>/)?.[1];
 expect(paragraph).toBeDefined();
 for (const words of ['If you connect King Down to Muse, the AI agent of Meta', 'approve the link (OAuth through Supabase)', 'start and play games against the Bot in Muse',
  'King Down sends Muse the result of each action: the board as text, the moves, the game status and links to your games on kingdown.dev', 'These results hold no handle, picture or email address',
  'King Down uses the words of a move only to find that move, and does not store them', 'Muse sends King Down only the tool calls, not your Muse conversation',
  'Meta and Wanderland London Ltd are independent controllers of this data under Meta\'s Data Protection Requirements', 'Meta can use your requests, the tool calls and their results under its own terms and privacy policy',
  'Settings → Account → Disconnect Muse', 'We then end the link and delete the games that you started in Muse at once', 'Muse does not tell us when you disconnect in Muse',
  'we also delete those games when Muse has not used the link for 30 days, also when you are still connected', 'Games that you started on kingdown.dev stay in your account',
  'When you delete your account, we also delete the games that you started in Muse.']) expect(paragraph).toContain(words);
 // The results hold no handle, picture or email address: the Muse tools (src/muse/tools.ts) never name one.
 expect(readFileSync('src/muse/tools.ts', 'utf8')).not.toMatch(/\bhandles?\b|avatar|picture|email/i);
 expect(policy).toContain('whether your last game action came from the website, from ChatGPT or from Muse;');
 expect(policy).toContain('<li id="muse-link">the OAuth link that lets your Muse connection use your King Down account, if you connect Muse.</li>');
 const outside = policy.replace(/<p id="muse-connector">[\s\S]*?<\/p>/, '').replace(/<li id="muse-link">[\s\S]*?<\/li>/, '').replace('from the website, from ChatGPT or from Muse;', '');
 expect(outside).not.toMatch(/Muse/);
});

// The published page (tools/solo-launch/privacy.html) names what the new page shows (main.ts, safety.ts,
// src/account/profile.ts figureOf). The new path comes first; the old /play path stays second.
test('the published policy says what other players see on kingdown.dev, and that no page shows the sign-in picture', () => {
 const policy = readFileSync('tools/solo-launch/privacy.html', 'utf8'), text = policy.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
 expect(policy).toContain('Last updated: 27 December 2026');
 expect(text).toContain('On kingdown.dev, other players see your game name, your picture and the games you play with them. Your picture is always a figure from the game. When you are signed in, you can choose another figure in Settings.');
 // src/account/profile.test.ts holds the code to this: no page and no answer reads the photo.
 for (const page of [policy, readFileSync('public/privacy.html', 'utf8')]) {
  expect(page).toContain('The game never shows the picture from your sign-in service, not to other players and not to you.');
  expect(page).not.toContain('The picture loads from');
 }
 expect(text).toContain('The game does not copy the provider name or photo to a new profile.');
 expect(text.indexOf('In a game against a person on kingdown.dev or at /play, open Menu and select Block player')).toBeGreaterThan(-1);
 expect(text.indexOf('On kingdown.dev, Settings has Blocked players under Account, with Unblock for each player')).toBeLessThan(text.indexOf('At /play, Profile also lists blocked players'));
 expect(text.indexOf('To play a person, sign in on kingdown.dev')).toBeLessThan(text.indexOf('The older online game at /play'));
});

test('the published policy covers the guest credential, seat expiry and daily invite counts', () => {
 const policy = readFileSync('tools/solo-launch/privacy.html', 'utf8');
 const guest = policy.match(/<p id="guest-seats">([^]*?)<\/p>/)?.[1];
 for (const words of ['X-Kingdown-Seat', 'stores its hash', 'one-minute windows', '30 days without use', 'including finished games']) {
  expect(guest).toContain(words);
 }
 const counts = policy.match(/<p id="invite-counts">([^]*?)<\/p>/)?.[1];
 for (const words of ['/api/f', 'kingdown.funnel.v1', 'anonymous daily totals', 'at most once a day', 'That list stays on your device.']) {
  expect(counts).toContain(words);
 }
 // The landing sends its beacon only when the status reply says counting is on (main.ts, route 'join': guest.counts()).
 expect(counts).toContain('While counting is on and you open a friend link on the website, the browser sends a short message');
 expect(counts).not.toContain('while counting is off');
});
