import { existsSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { guideEntries, guideSections } from './guide';
import { homeText } from './home';
import { guideFollowUp, learningEntry } from './learning';
import { kingChoices, rulesFor } from './new-game';
import { pieces, powerLines, resultText } from './texts';
import { DEFAULT_RULES, POWERS_BALANCED } from '../../rules/rules';
import { RELEASED_CARDS } from '../../content/cards';
import { KINGS, P, K, type PowerName } from '../../rules/engine';
import { GameRules } from '../../game-rules';
import { cardText, powerText } from '../../powers-ui';
import { pieceGuide } from '../../read';
import type { PieceType } from '../../rules/engine';

afterEach(() => vi.unstubAllGlobals());
it('has four guide sections and all released entries', () => {
  expect(guideSections).toEqual(['Pieces', 'Kings and powers', 'Cards', 'How a turn works']);
  expect(guideEntries('Pieces').map(item => item.name)).toEqual(['Archer', 'Beast', 'Guard', 'Maester', 'Ogre', 'Paladin', 'Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King']);
  expect(guideEntries('Kings and powers')).toHaveLength(Object.values(KINGS).flat().length);
  expect(guideEntries('Cards').map(item => item.id)).toEqual(RELEASED_CARDS.map(card => card.id));
  expect(guideEntries('How a turn works')).toHaveLength(5);
  expect(guideEntries('unknown')).toEqual([]);
});
it('uses the in-game piece rule without inactive chess actions', () => {
  expect(DEFAULT_RULES.classicChess).toBe(false);
  for (const entry of guideEntries('Pieces')) expect(entry.full).toBe(pieces[+entry.id].full);
  expect(pieces[P].full).toContain('No en passant in this game.');
  expect(pieces[K].full).toContain('No castling in this game.');
});
it.each(guideEntries('Pieces'))('reads $name facts from pieceGuide', entry => {
  const context = new GameRules();
  const type = +entry.id as PieceType, source = pieceGuide(context, type);
  const facts = [source.moves, source.captures, source.special].filter(Boolean).join(' ').replace(/\bTakes\b/g, 'Captures').replace(/\btakes\b/g, 'captures').replace(/\btaken\b/g, 'captured').replace(/\btake\b/g, 'capture').replace('Select "Stop here" to end the chain.', 'Select End turn to end the chain.');
  const extra = type === P ? ' The path must be clear. Choose a new piece on the last rank. No en passant in this game.' : type === K ? ' Stay out of attack. No castling in this game.' : '';
  expect(pieces[type].full, entry.name).toBe(facts + extra);
  expect(entry.full, entry.name).toBe(facts + extra);
});
it('reads current power and card content with balanced rules and capture words', () => {
  const rules = new GameRules(POWERS_BALANCED).rules;
  const capture = (line: string) => line.replace(/\bTakes\b/g, 'Captures').replace(/\btakes\b/g, 'captures').replace(/\btaken\b/g, 'captured').replace(/\btake\b/g, 'capture');
  for (const entry of guideEntries('Kings and powers')) {
    if (entry.id === 'Freeze' || entry.id === 'IceWall') continue;
    expect(entry.full.toLowerCase()).toBe(`${capture(powerText(entry.id as PowerName, rules)).toLowerCase()}.`);
  }
  for (const card of RELEASED_CARDS) {
    if (['Freeze', 'IceWall', 'Firewall'].includes(card.id)) continue;
    const entry = guideEntries('Cards').find(entry => entry.id === card.id)!;
    if (card.id === 'March') expect(entry.full).toBe(entry.short);
    else expect(entry.full.toLowerCase()).toBe(`${capture(cardText(card.id, rules)).toLowerCase()}.`);
  }
});
it('describes the four game types that New game can deal', () => {
  const cases = [
    ['pieces', false, 0, 'Kings have no powers. Players have no cards.'],
    ['powers', true, 0, 'Each king has one power. Players have no cards.'],
    ['cards', false, 4, 'Both players get the same four cards. Kings have no powers.'],
    ['both', true, 4, 'Each king has an always-on power. Both players get the same four cards.'],
  ] as const;
  for (const [type, powers, cardCount, note] of cases) {
    const { kings, hands } = new GameRules(rulesFor(type, () => 0.5)).rules;
    expect(kings.map(Boolean)).toEqual([powers, powers]);
    expect(hands[0]).toHaveLength(cardCount);
    expect(hands[1]).toEqual(hands[0]);
    expect(homeText.types[type]).toBe(note);
  }
  expect(kingChoices('powers').some(king => king.power === 'Freeze')).toBe(true);
  expect(kingChoices('both').map(king => king.power)).not.toContain('Freeze');
  const steps = guideEntries('How a turn works');
  expect(steps.find(entry => entry.id === 'power')?.full).toContain('It can be active or always on.');
  expect(steps.find(entry => entry.id === 'card')?.full).toContain('With cards only, kings have no powers. With powers and cards, each king has an always-on power.');
});
it('gives the same optional move and safe end after a free action', () => {
  const context = new GameRules(POWERS_BALANCED);
  const followUp = 'After a free action, you can move a piece. If your king is safe, you can select End turn.';
  const steps = guideEntries('How a turn works');
  // The Guide pages (turn steps, and the Kings and Cards pages through learningPanel) name both finish buttons.
  expect(guideFollowUp).toBe('After a free action, you can move a piece. If your king is safe, you can select End turn or Send turn.');
  for (const id of ['power', 'card']) expect(steps.find(entry => entry.id === id)?.full).toContain(guideFollowUp);
  expect(steps.find(entry => entry.id === 'finish')?.full).toContain('a free action that leaves your king safe');
  for (const [section, ids] of [['Kings and powers', ['Freeze', 'IceWall']], ['Cards', ['Freeze', 'IceWall', 'Firewall']]] as const) {
    for (const id of ids) {
      const entry = guideEntries(section).find(item => item.id === id)!;
      const rule = learningEntry(entry.subject!, context);
      expect(entry.full).toBe(rule.full);
      expect(rule.full).not.toContain('then make your move');
      expect(rule.limits).toContain(followUp);
    }
  }
});
it('uses short lines from the copy table', () => {
  // A piece has two lines of the reader on a 320 px phone. A power or a card shares them with Close.
  for (const section of guideSections.slice(0, 3)) for (const entry of guideEntries(section)) { expect(entry.short.length).toBeLessThanOrEqual(section === 'Pieces' ? 87 : 70); expect(entry.short).toMatch(/\.$/); }
  expect(powerLines.Flight).toBe('Move any piece but the king to an empty square in your half.');
  expect(powerLines.MirrorB).toBe('Copy another card in your hand; that card stays.');
  expect(Object.fromEntries(guideEntries('Pieces').map(entry => [entry.name, entry.short]))).toEqual({
    Pawn: 'Move forward. Capture diagonally. Promote on the last rank.', Knight: 'Move two squares, then one across. Can jump over pieces.',
    Bishop: 'Move diagonally. Pieces block the path.', Rook: 'Move straight. Pieces block the path.',
    Queen: 'Move straight or diagonally. Pieces block it.', King: 'Move one safe square. Only a king can capture a Guard.',
    Archer: 'Step one square. Or stay and shoot over pieces: 2 straight, or 2 diagonally ahead.', Beast: 'Step one square, or capture next to it up to 3 times.',
    Guard: 'Step one square, never capture. Only a king can capture it.', Maester: 'Step, capture or swap one square.',
    Ogre: 'Step, capture, or push a neighbour (not a king) one square into empty space and follow.', Paladin: 'Moves like a Queen, even over allies. Never checks. Leaves after a non-pawn capture.',
  });
  const approved = {
    Freeze: 'Stop an enemy except the king. It still attacks.', IceWall: 'Protect a piece, not the king; a push still works.',
    Strike: 'Move any piece but a pawn or king like a queen; no capture.', Haste: 'Move one piece up to twice; neither move captures.',
    Flight: 'Move any piece but the king to an empty square in your half.', Sacrifice: 'Turn one of your pawns into a piece you lost (not a Guard).',
    March: 'Pawns can move 2 squares from any rank; both must be empty.', Leap: 'Your Rook, Bishop and Queen can jump over your own pawns.',
    HolyLight: 'Pieces next to your king (not diagonal) cannot be captured.', Mercy: 'King moves 1–2 squares; only pawns capture its neighbours.',
    DeathTouch: 'King captures without moving: 1 away, or 2 ahead or back.', Darkness: 'King moves 1–2 squares. Pawns step diagonally ahead, capture straight.',
    Salvation: 'Return a lost piece (not a pawn or Guard) to your back rank.', MirrorB: 'Copy another card in your hand; that card stays.',
    Firewall: 'Protect your pieces for the next enemy turn; a push works.', EarthQuake: 'Push pieces away; kings and blocked or edge pieces stay.',
    Burn: 'Capture like a queen on d4, e4, d5 or e5; no pawn or king.', FireStarter: 'Capture on the enemy back rank; no pawn or king can act.',
    Control: 'Move and capture like your piece beside it; no pawn or king.', Rally: 'Move up to two different pieces; neither move captures.',
    MorphP: 'Change your pawn into a Knight or Bishop; it stays here.', Mimic: 'Move like another type you own; no capture, no pawn or king.',
    Vault: 'Hop a Rook, Bishop or Queen over exactly one piece.', Curse: 'Move an enemy to an empty square; no king or last-rank pawn.',
    SkyLift: 'Swap two of your pieces of different types; no pawn or king.',
  };
  expect(powerLines).toEqual(approved);
  for (const section of ['Kings and powers', 'Cards']) for (const entry of guideEntries(section)) {
    const line = section === 'Cards' && entry.id === 'March' ? 'A pawn off its start rank can move two empty squares ahead.' : approved[entry.id as keyof typeof approved];
    expect(entry.short, entry.name).toBe(line);
  }
});

it('names End turn in the Beast rule for both Guide and Full rule', () => {
  const guide = guideEntries('Pieces').find(entry => entry.name === 'Beast')!;
  for (const rule of [guide.full, pieces[+guide.id].full]) {
    expect(rule).toContain('Select End turn to end the chain.'); expect(rule).not.toContain('Stop here');
  }
});
it.each([
  ['checkmate', false, 1, 'You win', 'Checkmate.'],
  ['checkmate', false, 0, 'Bot Brain wins', 'Checkmate.'],
  ['playing', true, 0, 'Bot Brain wins', 'You resigned.'],
  ['stalemate', false, 1, 'Draw', 'No legal action and no check.'],
  ['draw50', false, 1, 'Draw', 'No progress for 100 actions.'],
  ['drawRepetition', false, 1, 'Draw', 'The same position occurs three times.'],
  ['drawMaterial', false, 1, 'Draw', 'Neither side can checkmate.'],
] as const)('separates result %s from its cause', (status, resigned, side, title, cause) => {
  expect(resultText(status, resigned, side)).toEqual({ title, cause });
});
it('halves Fast times, restores Normal and uses reduced motion for Off and the system', async () => {
  const values = new Map([['--motion-strength', '2'], ['--dur-tab-in', '520ms']]);
  const root = { dataset: {} as Record<string, string>, style: { setProperty: (key: string, value: string) => values.set(key, value) } };
  vi.stubGlobal('document', { documentElement: root, addEventListener() {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => values.get(name) ?? '200ms' }));
  const { setInterfaceMotion, ms, time, calm } = await import('./motion');
  setInterfaceMotion('fast', false); expect(ms('--dur-tab-in')).toBe(260); expect(time(420)).toBe(210); expect(calm()).toBe(false);
  setInterfaceMotion('normal', false); expect(ms('--dur-tab-in')).toBe(520); expect(time(420)).toBe(420);
  setInterfaceMotion('off', false); expect(calm()).toBe(true);
  setInterfaceMotion('normal', true); expect(calm()).toBe(true);
});

it('has local figure and painting files for every guide entry', () => {
  for (const section of guideSections) for (const entry of guideEntries(section)) if (entry.art) expect(existsSync(`public${entry.art}`), entry.art).toBe(true);
});
it('hash routes name the place to open; any other hash opens Play', async () => {
  vi.stubGlobal('document', { documentElement: { dataset: {}, style: { setProperty() {} } }, addEventListener() {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '200ms' }));
  const { placeOf } = await import('./shell');
  expect(['#guide', '#you', '#play', 'guide', '', '#game', '#Guide', '#you/x'].map(placeOf)).toEqual(['guide', 'you', 'play', 'guide', 'play', 'play', 'play', 'play']);
});

async function historyShell() {
  const events = new EventTarget();
  const address = new URL('https://game.example.test/next.html');
  const entries: { state: unknown; url: string }[] = [{ state: null, url: address.href }];
  let index = 0;
  const replaceState = vi.fn((state: unknown, _title: string, url: string) => {
    entries[index] = { state, url: new URL(url, address).href };
    address.href = entries[index].url;
  });
  const history = {
    get state() { return entries[index].state; },
    replaceState,
    pushState(state: unknown, _title: string, url: string) {
      entries.splice(++index, Infinity, { state, url: new URL(url, address).href });
      address.href = entries[index].url;
    },
    go: vi.fn(), back: vi.fn(),
  };
  const visit = (entry: number) => {
    index = entry;
    address.href = entries[index].url;
    events.dispatchEvent(Object.assign(new Event('popstate'), { state: history.state }));
  };
  vi.stubGlobal('window', Object.assign(events, { scrollTo: vi.fn() }));
  vi.stubGlobal('document', {
    documentElement: { dataset: {}, style: { setProperty() {} } },
    body: { prepend() {} }, createElement: () => new EventTarget(),
    addEventListener() {}, querySelector: () => null,
  });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '200ms' }));
  vi.stubGlobal('history', history);
  vi.stubGlobal('location', address);
  const { mountShell } = await import('./shell');
  const shell = mountShell({ querySelector: () => null } as unknown as HTMLElement, vi.fn());
  return { shell, history, visit };
}

it('replaces the open view when a route arrives before Back', async () => {
  const { shell, history, visit } = await historyShell();
  const close = vi.fn(), more = vi.fn(), pool = vi.fn();
  shell.openLayer(close);
  shell.openLayerView(more);
  shell.openLayerView(pool);
  history.back();
  shell.go({ place: 'online', entry: 'game' }, false);
  expect(close).toHaveBeenCalledOnce();
  expect(history.go).not.toHaveBeenCalled();
  expect(history.back).toHaveBeenCalledOnce();
  expect(history.state).toMatchObject({ shell: { place: 'online' } });
  visit(2);
  expect(shell.route.place).toBe('play');
  expect(history.state).not.toHaveProperty('layer');
  expect(more).toHaveBeenCalledOnce();
  expect(pool).toHaveBeenCalledOnce();
});

it('releases actions only when Back reaches the base entry', async () => {
  const { shell, history, visit } = await historyShell();
  shell.openLayer(vi.fn());
  shell.openLayerView(vi.fn());
  shell.openLayerView(vi.fn());
  const done = shell.closeLayer(), later = vi.fn();
  shell.settled(later);
  expect(history.go).toHaveBeenCalledWith(-3);
  visit(2);
  expect(later).not.toHaveBeenCalled();
  visit(0);
  await done;
  expect(later).toHaveBeenCalledOnce();
});

it('releases the queue when the browser cancels Back', async () => {
  vi.useFakeTimers();
  try {
    const { shell, history } = await historyShell();
    shell.openLayer(vi.fn());
    shell.openLayerView(vi.fn());
    const done = shell.closeLayer(), later = vi.fn();
    shell.settled(later);
    shell.go({ place: 'guide' }, false);
    expect(history.go).toHaveBeenCalledWith(-2);
    expect(later).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000); // no popstate: the browser cancelled the Back
    await done;
    expect(later).toHaveBeenCalledOnce();
    expect(shell.route.place).toBe('guide');
    expect(history.state).not.toHaveProperty('layer');
  } finally { vi.useRealTimers(); }
});

it('an address edit releases a pending Back', async () => {
  const { shell, history, visit } = await historyShell();
  shell.openLayer(vi.fn());
  const done = shell.closeLayer(), later = vi.fn();
  shell.settled(later);
  history.pushState(null, '', '#guide'); // the browser makes an entry with no state
  visit(2);
  await done;
  expect(later).toHaveBeenCalledOnce();
  expect(shell.route.place).toBe('guide');
});

it('opens Learn and Daily in the same document and restores each address', async () => {
  const { addressRoute, routeHash } = await import('./shell');
  for (const practice of ['daily', 'learn'] as const) {
    const route = { place: 'play', practice } as const;
    expect(routeHash(route)).toBe('#' + practice);
    expect(addressRoute(routeHash(route))).toEqual(route);
    // Reloading a practice board must lead to the same map, never an unrelated game.
    expect(addressRoute(routeHash({ place: 'game', practice }))).toEqual(route);
  }
});

it('goes back from a puzzle to the Learn map that opened it, then Home, with no copy of either', async () => {
  const { shell, history, visit } = await historyShell();
  shell.go({ place: 'play', practice: 'learn' });
  shell.go({ place: 'game', practice: 'learn' }, false);
  shell.go({ place: 'game', practice: 'learn' }, false, true); // the board opens on the same entry, also for the next puzzle
  expect(shell.backToMap()).toBe(true);
  expect(shell.backToMap(), 'a second press waits for the first').toBe(true);
  expect(history.back).toHaveBeenCalledOnce();
  visit(1);
  expect(shell.route).toEqual({ place: 'play', practice: 'learn' });
  expect(shell.backToMap(), 'the map itself has no map behind it').toBe(false);
  shell.closeReading();
  expect(history.back).toHaveBeenCalledTimes(2);
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
});

it('leaves Learn for Home from a puzzle entry past its map', async () => {
  const { shell, history, visit } = await historyShell();
  shell.go({ place: 'play', practice: 'learn' });
  shell.go({ place: 'game', practice: 'learn' }, false);
  shell.closeReading();
  expect(history.go).toHaveBeenCalledWith(-2);
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
});

it('steps back from a scene to Home, so no entry behind Home opens a match', async () => {
  const { shell, history, visit } = await historyShell();
  shell.go({ place: 'game' }, false);
  shell.closeReading();
  expect(history.back).toHaveBeenCalledOnce();
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
});

it('gives the entry of a scene that went back to Home to the next place, with no Back that does nothing', async () => {
  const { shell, history, visit } = await historyShell();
  shell.go({ place: 'game' }, false);
  shell.go({ place: 'play' }, false, true); // a tap on Home while the scene waits for its pictures
  const pushed = vi.spyOn(history, 'pushState');
  shell.go({ place: 'game' }, false);
  expect(pushed).not.toHaveBeenCalled();
  expect(shell.route).toEqual({ place: 'game' });
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
  shell.go({ place: 'game' }, false);
  expect(pushed, 'the first Home keeps its entry').toHaveBeenCalledOnce();
});

it('does not send a puzzle without a map behind it to the map', async () => {
  const { shell, history } = await historyShell();
  shell.go({ place: 'play', practice: 'learn' });
  shell.go({ place: 'game', practice: 'learn' }, false, true);
  expect(shell.backToMap()).toBe(false);
  expect(history.back).not.toHaveBeenCalled();
});

it.each([false, true])('leaves a local game for Learn with Home one Back away (direct entry %s)', async direct => {
  const { shell, visit } = await historyShell();
  shell.go({ place: 'game' }, false, direct);
  shell.go({ place: 'play', practice: 'learn' });
  shell.go({ place: 'game', practice: 'learn' }, false, true);
  expect(location.hash).toBe('#learn');
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
  visit(1);
  expect(shell.route).toEqual({ place: 'game', practice: 'learn' });
  expect(location.hash).toBe('#learn');
  shell.closeReading();
  visit(0);
  expect(shell.route).toEqual({ place: 'play' });
});
