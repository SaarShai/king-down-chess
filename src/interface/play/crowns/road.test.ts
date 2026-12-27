import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearDeletedAccount } from '../../../account/local';
import { Game } from '../../../game';
import { KINGS, type KingName } from '../../../rules/engine';
import { createDraft, DEFAULT_OPTIONS, kingChoices, quickDraft } from '../new-game';
import { homeSeats, pickKing, seatKing, setFeatures, standIn } from '../setup-rules';
import { noteSecondTry } from '../progress';
import { nextStep } from '../rival/draft';
import { crownEarned, crownWaits, crownWords, firstKing, nextMatch } from './result';
import { chooseRival, crownAt, crownWins, CROWNS_KEY, crownsOn, crownsUnsaved, crownsWon, endRival, nextKing, ownKing, ownPicked, rivalWords, ROAD, waitingRival } from './road';

const storage = () => { const items = new Map<string, string>(); return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); } }; };
let store: ReturnType<typeof storage>;
beforeEach(() => { store = storage(); vi.stubGlobal('localStorage', store); vi.stubGlobal('location', { search: '?crowns=1' }); });
afterEach(() => vi.unstubAllGlobals());
const win = (...kings: KingName[]) => kings.forEach(king => endRival(ROAD.find(k => k.king === king)!, true, 1000 + ROAD.findIndex(k => k.king === king)));
const [earth, sky, spirit, frost, , shadow] = ROAD;

it('the crowns are on without any address, and ?crowns=0 shows the game without them and saves nothing', () => {
  vi.stubGlobal('location', { search: '' }); expect(crownsOn()).toBe(true);
  vi.stubGlobal('location', { search: '?crowns=0' });
  expect(endRival(ROAD[0], true, 1)).toBeUndefined(); chooseRival(ROAD[3]);
  expect(store.items.size).toBe(0); expect(crownsWon()).toEqual([]); expect(waitingRival('powers')).toBeUndefined(); expect(rivalWords('Mud')).toBe('');
  expect(seatKing(home('powers', { opponentKing: shadow }).draft, false)).toBe('Shadow');
});
it('the gold button after a first win names the king who then sits opposite', () => {
  expect(firstKing()).toBe('Beat the Earth King');
  const { draft } = home('pieces'); expect(nextStep('powers', draft, draft.game).game.rules.kings[1]).toEqual(earth);
  chooseRival(frost); expect(firstKing()).toBe('Beat the Frost King');
  vi.stubGlobal('location', { search: '?crowns=0' }); expect(firstKing()).toBeUndefined();
});
it('six kings wait in one order, each with a power of his own', () => {
  expect(ROAD.map(k => k.king)).toEqual(['Mud', 'Stratus', 'Spirit', 'Frost', 'Flame', 'Shadow']);
  for (const { king, power } of ROAD) expect(KINGS[king]).toContain(power);
  for (const { king } of ROAD) { expect(nextKing(false)?.king).toBe(king); win(king); }
  expect(nextKing(false)).toBeUndefined(); expect(waitingRival('powers')).toBeUndefined();
});
it('a win gives one crown, once; a loss and a draw give none', () => {
  expect(endRival(earth, false, 5)).toBeUndefined(); expect(crownsWon()).toEqual([]);
  expect(endRival(earth, true, 6)).toEqual({ king: earth.king, ghost: false });
  // A reload restores exactly the award earned by that match.
  expect(endRival(earth, true, 6)).toEqual({ king: earth.king, ghost: false }); expect(crownAt(6)).toEqual({ king: earth.king, ghost: false });
  expect(endRival({ king: 'Mud', power: 'Leap' }, true, 7)).toEqual({ king: earth.king, ghost: true });
  expect(endRival(earth, true, 7)).toEqual(crownAt(7));
  expect(crownWins()).toEqual({ Mud: 2 });
  endRival(earth, true, 8); endRival(earth, true, 7);
  expect(crownWins()).toEqual({ Mud: 3 });
  expect(crownAt(8)).toEqual({ king: 'Mud', ghost: true });
  expect(nextKing(false)).toEqual(sky);
  expect(crownsWon()).toEqual([{ ...earth, at: 6 }]);
});
it('a king that you choose gives his crown too, and stays until a match against him ends', () => {
  const haste = { king: 'Flame', power: 'Haste' } as const;
  chooseRival(haste); expect(waitingRival('powers')).toEqual(haste);
  endRival(earth, true, 1); expect(waitingRival('powers')).toEqual(haste); expect(crownsWon()).toHaveLength(1);
  endRival(haste, false, 2); expect(waitingRival('powers')).toEqual(sky);
  chooseRival(haste); expect(endRival(haste, true, 3)).toEqual({ king: 'Flame', ghost: false }); expect(waitingRival('powers')).toEqual(sky);
});
it('with cards on, the kings who can play with cards come first', () => {
  for (const { king } of [earth, spirit, shadow]) {
    expect(waitingRival('both')!.king).toBe(king); expect(kingChoices('both')).toContainEqual(waitingRival('both')); win(king);
  }
  // Nobody is left who can: the next king sits there, and Home says who stands in for him.
  expect(nextKing(true)).toBeUndefined(); expect(waitingRival('both')).toEqual(sky);
});
it('two tabs keep both crowns', () => {
  win('Mud'); const other = store.items.get(CROWNS_KEY)!;
  win('Stratus'); expect(JSON.parse(store.items.get(CROWNS_KEY)!).won).toHaveLength(2);
  store.items.set(CROWNS_KEY, other.replace('Mud', 'Shadow').replace('March', 'Darkness'));
  endRival(frost, true, 9); expect(crownsWon().map(w => w.king)).toEqual(['Shadow', 'Frost']);
});
it('reads a broken store as no crowns, and keeps only what is a crown', () => {
  for (const raw of ['', '{', '7', '{"won":3}', '{"won":[null,{"king":"Mud"},{"king":"Mud","power":"Flight","at":1},{"king":"toString","power":"at","at":1}],"rival":{"king":"No"}}']) {
    store.items.set(CROWNS_KEY, raw); expect(crownsWon()).toEqual([]); expect(waitingRival('powers')).toEqual(earth);
  }
});
it('keeps a crown on the page when the device cannot save it, and saves it when it can', () => {
  const save = store.setItem; store.setItem = () => { throw new Error('QuotaExceededError'); };
  win('Mud'); expect(crownsUnsaved()).toBe(true); expect(crownsWon()).toHaveLength(1);
  store.setItem = save; win('Stratus'); expect(crownsUnsaved()).toBe(false); expect(JSON.parse(store.items.get(CROWNS_KEY)!).won).toHaveLength(2);
});
it('Home says whose crown there is to win, and is silent when you have it', () => {
  expect(rivalWords('Mud')).toBe('Beat the Earth King. Win his crown.');
  win('Mud');
  expect(rivalWords('Mud')).toBe(''); expect(rivalWords('Stratus')).toBe('The Sky King is next.'); expect(rivalWords('Frost')).toBe('Beat the Frost King. Win his crown.');
});

const home = (setup: 'pieces' | 'powers' | 'both', options = {}) => homeSeats(createDraft({ setup, level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, ...options } }), false, waitingRival(setup));
it('Home seats the king who waits, also over the Shadow King of an older visit, and also when he is your own king', () => {
  // Home saved the Shadow King by itself before there were crowns: that was no choice of the player.
  expect(seatKing(home('powers', { opponentKing: shadow }).draft, false)).toBe('Mud');
  win('Mud', 'Stratus');
  const seats = home('powers', { opponentKing: shadow });
  expect(seats.draft.game.rules.kings).toEqual([{ king: 'Spirit', power: 'Mercy' }, { king: 'Spirit', power: 'HolyLight' }]);
  // Play starts this match, and a second look at Home draws nothing new.
  expect(quickDraft(seats.draft).rules.kings).toEqual(seats.draft.rules.kings);
  expect(homeSeats(seats.draft, false, waitingRival('powers')).draft.game).toBe(seats.draft.game);
});
it('Cards goes on and off, and each time a king with a crown sits there', () => {
  win('Mud');
  const off = home('powers'), on = setFeatures(off, ['cards'], true).seats;
  expect(seatKing(off.draft, false)).toBe('Stratus');
  expect(seatKing(homeSeats(on.draft, false, waitingRival('both')).draft, false)).toBe('Spirit');
  win('Spirit', 'Shadow');
  const none = homeSeats(on.draft, false, waitingRival('both')).draft;
  expect(standIn(none, false)?.from).toEqual(sky);
});
it('your own choice of the Bot king wins over the order', () => {
  const next = pickKing(home('powers'), false, 'Frost', 'Freeze')!; chooseRival(next.draft.options.opponentKing!);
  expect(homeSeats(next.draft, false, waitingRival('powers')).draft.game.rules.kings[1]).toEqual({ king: 'Frost', power: 'Freeze' });
});
it('"Try king powers" seats the king who waits', () => {
  const plain = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, opponentKing: shadow } });
  expect(nextStep('powers', plain, plain.game).game.rules.kings[1]).toEqual(earth);
  win('Mud'); expect(nextStep('both', plain, plain.game).game.rules.kings[1]).toEqual(spirit);
});
it('who never played powers has Holy Light at Home and on the gold button; a king of your own choice and an old player keep theirs', () => {
  const mercy = DEFAULT_OPTIONS.king!, holy = { king: 'Spirit', power: 'HolyLight' } as const;
  const played = (marks: object) => store.setItem('kingdown.progress', JSON.stringify({ games: 9, hasPlayedPowersOrCards: true, ...marks }));
  expect(ownKing(mercy)).toEqual(holy); expect(ownKing(null)).toEqual(holy); expect(ownKing(frost)).toEqual(frost);
  const options = { king: ownKing(mercy) }, plain = home('pieces', options).draft;
  expect(home('powers', options).draft.game.rules.kings).toEqual([holy, earth]);
  expect(setFeatures(home('pieces', options), ['powers'], true).seats.draft.game.rules.kings[0]).toEqual(holy);
  expect(nextStep('powers', plain, plain.game).game.rules.kings).toEqual([holy, earth]);
  // An older version kept only one mark for powers and cards. Cards alone are no king powers.
  store.items.clear(); played({}); expect(ownKing(mercy)).toEqual(mercy); played({ powers: true }); expect(ownKing(mercy)).toEqual(mercy);
  expect(store.items.has(CROWNS_KEY)).toBe(false);
  played({ cards: true }); expect(ownKing(mercy)).toEqual(holy);
});
it('Holy Light stays after the first match with powers, until you pick a king or a power', () => {
  const mercy = DEFAULT_OPTIONS.king!, holy = { king: 'Spirit', power: 'HolyLight' };
  ownKing(mercy); store.setItem('kingdown.progress', JSON.stringify({ games: 1, powers: true, hasPlayedPowersOrCards: true }));
  expect(ownKing(mercy)).toEqual(holy); win('Mud'); expect(ownKing(mercy)).toEqual(holy);
  ownPicked(); expect(ownKing(mercy)).toEqual(mercy); expect(crownsWon()).toHaveLength(1);
  store.items.clear(); ownPicked(); expect(ownKing(mercy)).toEqual(mercy);
  store.items.clear(); vi.stubGlobal('location', { search: '?crowns=0' });
  expect(ownKing(mercy)).toEqual(mercy); ownPicked(); expect(store.items.size).toBe(0);
});
it('only a whole army with king powers wins a crown, with either colour', () => {
  const history: never[] = [];
  const kings = (white: typeof earth, black: typeof earth | null) => ({ kings: [white, black] }) as unknown as Parameters<typeof crownEarned>[0]['rules'];
  expect(crownEarned({ history, rules: kings(spirit, null), backRank: 'KQRRBBNN' }, 0, true, 1)).toBeUndefined();
  expect(crownEarned({ history, rules: kings(spirit, earth), backRank: '' }, 0, true, 2)).toBeUndefined();
  expect(crownEarned({ history, rules: kings(spirit, earth), backRank: 'KQRRBBNN' }, 0, false, 3)).toBeUndefined();
  expect(crownEarned({ history, rules: kings(spirit, earth), backRank: 'KQRRBBNN' }, 0, true, 4)?.king).toBe('Mud');
  // You played Black: the king you beat is White.
  expect(crownEarned({ history, rules: kings(sky, spirit), backRank: 'KQRRBBNN' }, 1, true, 5)?.king).toBe('Stratus');
});
it('a beaten king offers his crown exactly in the matches that can win it', () => {
  const history = ['e4', 'e5', 'Nf3'].map(lan => ({ lan })), rules = (black: typeof earth | null) => ({ kings: [spirit, black] });
  const waits = (more = {}) => crownWaits({ rules: rules(earth), backRank: 'KQRRBBNN', history, ...more } as unknown as Parameters<typeof crownWaits>[0], 1);
  const all = () => [waits(), waits({ rules: rules(null) }), waits({ backRank: '' }), waits({ rules: rules(sky) })];
  expect(all()).toEqual([true, false, false, true]);
  // After Retry move the win counts for nothing.
  noteSecondTry(['e4', 'e5']); expect(waits()).toBe(false); store.items.clear();
  // His crown is yours already: he does not give it twice. The next king still does.
  win('Mud'); expect(all()).toEqual([false, false, false, true]);
  // With crowns off he offers only the win.
  vi.stubGlobal('location', { search: '?crowns=0' }); expect(all()).toEqual([false, false, false, false]);
});
it('the gold button starts the match against the next king, with the other colour, the same level and the same switches', () => {
  win('Mud');
  const last = createDraft({ setup: 'powers', level: 'clever', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, opponentKing: earth, speed: 'blitz' as never } });
  const up = nextMatch(last, last.game, 0, 'clever')!;
  expect(up.label).toBe('Play the Sky King');
  expect(up.draft).toMatchObject({ player: 1, setup: 'powers', level: 'clever', sideChoice: 'light' });
  expect(up.draft!.game.rules.kings).toEqual([sky, { king: 'Spirit', power: 'Mercy' }]);
  expect(nextMatch(last, up.draft!.game, 1, 'clever')!.draft!.player).toBe(0);
  const cards = createDraft({ setup: 'both', level: 'casual', sideChoice: 'light', options: DEFAULT_OPTIONS });
  expect(nextMatch(cards, cards.game, 0, 'casual')!.label).toBe('Play the Spirit King');
  win('Spirit', 'Shadow'); expect(nextMatch(cards, cards.game, 0, 'casual')).toBeUndefined();
});
it('with cards on, a chosen king who cannot play with cards gives his place to the next king, and is back without cards', () => {
  chooseRival(frost);
  expect(waitingRival('both')).toEqual(earth); expect(waitingRival('powers')).toEqual(frost);
  // The Earth King with another power can play with cards, so your choice stands.
  chooseRival({ king: 'Mud', power: 'Leap' }); expect(waitingRival('both')).toEqual({ king: 'Mud', power: 'Leap' });
  // Nobody who still has his crown can play with cards: your choice stands again.
  win('Mud', 'Spirit', 'Shadow'); chooseRival(frost); expect(waitingRival('both')).toEqual(frost);
});
it('the tab remembers that the crowns are off on an address without the switch, until the switch says yes', () => {
  const tab = storage(); vi.stubGlobal('sessionStorage', tab);
  vi.stubGlobal('location', { search: '?crowns=0' }); expect(crownsOn()).toBe(false);
  vi.stubGlobal('location', { search: '?gauntlet=1' }); expect(crownsOn()).toBe(false);
  vi.stubGlobal('location', { search: '?crowns=1' }); expect(crownsOn()).toBe(true);
  vi.stubGlobal('location', { search: '' }); expect(crownsOn()).toBe(true);
  // A browser that keeps nothing still has the crowns.
  vi.stubGlobal('sessionStorage', { getItem() { throw new Error(); }, setItem() { throw new Error(); } }); expect(crownsOn()).toBe(true);
});

it('keeps six real crowns after completion and accepts old records without ghosts', () => {
  store.setItem(CROWNS_KEY, JSON.stringify({ won: ROAD.map((c, i) => ({ ...c, at: i })) }));
  expect(crownWins().Shadow).toBe(1);
  expect(crownWords(crownAt(5)!)).toBe('All six crowns are yours.');
  const last = home('powers').draft;
  expect(nextMatch(last, last.game, 0, 'casual')).toBeUndefined();
  expect(endRival(shadow, true, 8)?.ghost).toBe(true);
  expect(crownsWon()).toHaveLength(6);
  expect(crownWins().Shadow).toBe(2);
  expect(crownWords(crownAt(8)!)).toBe('The Shadow King’s ghost crown is yours.');
  expect(waitingRival('powers')).toBeUndefined();
  expect(nextKing(false)).toBeUndefined();
});
it('ignores orphan and invalid ghost counts', () => {
  store.setItem(CROWNS_KEY, JSON.stringify({ won: [{ ...earth, at: 1 }], ghosts: { Mud: { times: -1, at: 2 }, Frost: { times: 10, at: 3 } } }));
  expect(crownWins()).toEqual({ Mud: 1 });
  expect(crownAt(3)).toBeUndefined();
});

it('recognises a restored manual match by the two original rows, never by a short position or a retry', () => {
  const game = new Game(undefined, { kings: [spirit, earth] });
  game.load(game.context.fromFen('rnbakanr/pppppppp/8/8/8/8/PPPPPPPP/BBNAKQRR w - - 0 1'));
  game.play(game.legal[0]);
  expect(crownWaits(game, 1)).toBe(true);
  expect(crownEarned(game, 0, true, 61)).toEqual({ king: earth.king, ghost: false });
  store.items.clear();
  noteSecondTry(game.history.map(step => step.lan));
  expect(crownEarned(game, 0, true, 62)).toBeUndefined();
  store.items.clear();
  game.load(game.context.fromFen('7k/8/8/8/8/8/8/KR6 w - - 0 1'));
  expect(crownEarned(game, 0, true, 63)).toBeUndefined();
});

it('replays a failed award over a second tab’s wins without doubling the same result', () => {
  const write = store.setItem;
  store.setItem = () => { throw new Error('quota'); };
  endRival(earth, true, 41);
  store.setItem = write;
  write(CROWNS_KEY, JSON.stringify({ won: [{ ...sky, at: 42 }, { ...earth, at: 41 }] }));
  chooseRival(frost);
  expect(crownWins()).toEqual({ Mud: 1, Stratus: 1 });
  expect(JSON.parse(store.getItem(CROWNS_KEY)!).won).toHaveLength(2);
  expect(crownsUnsaved()).toBe(false);
});

it('never overwrites an unreadable record and merges the pending win after recovery', () => {
  endRival(sky, true, 42);
  const read = store.getItem;
  store.getItem = () => { throw new Error('blocked'); };
  endRival(earth, true, 43);
  store.getItem = read;
  expect(JSON.parse(read(CROWNS_KEY)!).won).toEqual([{ ...sky, at: 42 }]);
  chooseRival(frost);
  expect(crownWins()).toEqual({ Mud: 1, Stratus: 1 });
  expect(crownsUnsaved()).toBe(false);
});

it('discards an unsaved crown on account deletion, even without reloading Home', () => {
  const local = Object.assign(store, {
    removeItem: (key: string) => store.items.delete(key),
    key: (index: number) => [...store.items.keys()][index] ?? null,
    length: 0,
  });
  local.setItem('kingdown.sync-owner', JSON.stringify({ userId: 'first' }));
  win('Mud');
  const write = local.setItem;
  local.setItem = () => { throw new Error('quota'); };
  win('Stratus');
  expect(crownsUnsaved()).toBe(true);
  local.setItem = write;
  clearDeletedAccount(local, 'first');
  chooseRival(frost);
  expect(crownWins()).toEqual({});
  expect(crownsUnsaved()).toBe(false);
});

it('never applies pending changes across two stores or a changed owner', () => {
  const write = store.setItem;
  store.setItem = () => { throw new Error('quota'); };
  win('Mud');
  store.setItem = write;
  expect(crownWins(storage())).toEqual({});
  store.setItem('kingdown.sync-owner', JSON.stringify({ userId: 'first' }));
  store.setItem = () => { throw new Error('quota'); };
  win('Stratus');
  store.setItem = write;
  store.setItem('kingdown.sync-owner', JSON.stringify({ userId: 'second' }));
  chooseRival(frost);
  expect(crownWins()).toEqual({});
});
