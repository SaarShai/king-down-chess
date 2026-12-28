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
import { newPromotionText } from '../../promotion-text';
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
  expect(pieces[P].full).toContain('There is no en passant.');
  expect(pieces[K].full).toContain('There is no castling.');
});
it.each(guideEntries('Pieces'))('reads $name facts from pieceGuide', entry => {
  const context = new GameRules();
  const type = +entry.id as PieceType, source = pieceGuide(context, type);
  const facts = [source.moves, source.captures, type === P ? newPromotionText : source.special].filter(Boolean).join(' ').replace('You can stop early if your king is safe.', 'If your king is safe, tap End turn to stop.');
  const extra = type === P ? ' The path must be clear. There is no en passant.' : type === K ? ' Never leave him in check. There is no castling.' : '';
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
    ['powers', true, 0, 'Each king has 1 power. Players have no cards.'],
    ['cards', false, 4, 'Both players get the same 4 cards. Kings have no powers.'],
    ['both', true, 4, 'Each king has an always-on power. Both players get the same 4 cards.'],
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
  expect(steps.find(entry => entry.id === 'power')?.full).toContain('Some powers are always on.');
  expect(steps.find(entry => entry.id === 'card')?.full).toContain('With cards only, kings have no powers. With powers and cards, each king has an always-on power.');
});
it('gives the same optional move and safe end after a free action', () => {
  const context = new GameRules(POWERS_BALANCED);
  const followUp = 'After this you can still move a piece. If your King is safe, you can also tap End turn.';
  const steps = guideEntries('How a turn works');
  // The Guide pages (turn steps, and the Kings and Cards pages through learningPanel) name both finish buttons.
  expect(guideFollowUp).toBe('After this you can still move a piece. If your King is safe, you can also tap End turn or Send turn.');
  for (const id of ['power', 'card']) expect(steps.find(entry => entry.id === id)?.full).toContain(guideFollowUp);
  expect(steps.find(entry => entry.id === 'finish')?.full).toContain('after a free power or card, if your King is safe');
  for (const [section, ids] of [['Kings and powers', ['Freeze', 'IceWall']], ['Cards', ['Freeze', 'IceWall', 'Firewall']]] as const) {
    for (const id of ids) {
      const entry = guideEntries(section).find(item => item.id === id)!;
      const rule = learningEntry(entry.subject!, context);
      expect(entry.full).toBe(rule.full);
      expect(rule.full).not.toMatch(/then make your move|; you can still move/);
      expect(rule.limits).toContain(followUp);
    }
  }
});
it('uses short lines from the copy table', () => {
  // A piece has two lines of the reader on a 320 px phone. A power or a card shares them with Close.
  for (const section of guideSections.slice(0, 3)) for (const entry of guideEntries(section)) { expect(entry.short.length).toBeLessThanOrEqual(section === 'Pieces' ? 87 : entry.id === 'Mercy' ? 98 : 70); /* Mercy has three facts, and stands here only: a match shows mercyOpen */ expect(entry.short).toMatch(/\.$/); }
  expect(powerLines.Flight).toBe('Fly a piece to any empty square in your half.');
  expect(powerLines.MirrorB).toBe('Use another card in your hand without losing it.');
  expect(Object.fromEntries(guideEntries('Pieces').map(entry => [entry.name, entry.short]))).toEqual({
    Pawn: 'Moves forward, captures diagonally. New piece on the last row.', Knight: 'Moves 2 squares, then 1 to the side. Jumps over pieces.',
    Bishop: 'Moves diagonally. Pieces block its path.', Rook: 'Moves straight. Pieces block its path.',
    Queen: 'Moves straight or diagonally. Pieces block it.', King: 'Moves 1 safe square. Only Kings capture Guards.',
    Archer: 'Moves 1 square. Only shots capture, exactly 2 straight or diagonally ahead over pieces.', Beast: 'Moves 1 square. Or captures next to it and moves there, up to 3 times.',
    Guard: 'Moves 1 square. Never captures. Only a King can capture it.', Maester: 'Moves or captures 1 square. Swaps with friendly pieces next to it, your King too.',
    Ogre: 'Moves or captures 1 square. Pushes friend or foe 1 square and follows. Never a King.', Paladin: 'Moves like a Queen over your pieces. No check. Leaves after capturing a non-pawn.',
  });
  const approved = {
    Freeze: 'An enemy piece misses its next turn. You can still move.', IceWall: 'Your piece cannot be captured next turn. You can still move.',
    Strike: 'Move a piece like a Queen, without a capture.', Haste: 'Move 1 piece once or twice without captures. A push counts as a move.',
    Flight: 'Fly a piece to any empty square in your half.', Sacrifice: 'Turn your pawn into a piece you lost.',
    March: 'Your pawns can move 2 empty squares ahead.', Leap: 'A Rook, Bishop or Queen jumps over friendly pawns.',
    HolyLight: 'Pawns cannot check your King. Your pieces on his 4 sides are safe.', Mercy: 'King: 1 or 2 squares, captures only pawns and Guards. Only pawns capture your pieces next to him.',
    DeathTouch: 'King captures pieces next to him without moving.', Darkness: 'King: 1 or 2 squares. Pawns also move diagonally, capture only ahead.',
    Salvation: 'Bring a lost piece back to your first row.', MirrorB: 'Use another card in your hand without losing it.',
    Firewall: 'Nobody can capture your pieces next turn. You can still move.', EarthQuake: 'Tap a square to push the pieces around it.',
    Burn: 'Capture like a Queen, but only on the 4 centre squares.', FireStarter: 'Capture like a Queen, but only on the enemy’s first row.',
    Control: 'One of your pieces moves and captures like your piece next to it.', Rally: 'Move 1 or 2 different pieces, without captures.',
    MorphP: 'Your pawn becomes a Knight or a Bishop.', Mimic: 'Move a piece like another of your pieces, without a capture.',
    Vault: 'Your Rook, Bishop or Queen jumps over 1 piece.', Curse: 'Move an enemy piece 1 square, to an empty square.',
    SkyLift: 'Swap 2 of your pieces of different kinds. No pawns or kings.',
    GiftRing: 'Give your rival a piece and freeze it and adjacent enemies for one turn, except kings.',
    CrashLanding: 'Fly any piece except a King or pawn into a one-square gap between two enemy non-kings.',
  };
  expect(powerLines).toEqual(approved);
  for (const section of ['Kings and powers', 'Cards']) for (const entry of guideEntries(section)) {
    const line = section === 'Cards' && entry.id === 'March' ? 'Move a pawn 2 empty squares ahead. Not from its start row.' : approved[entry.id as keyof typeof approved];
    expect(entry.short, entry.name).toBe(line);
  }
});

it('names End turn in the Beast rule for both Guide and Full rule', () => {
  const guide = guideEntries('Pieces').find(entry => entry.name === 'Beast')!;
  for (const rule of [guide.full, pieces[+guide.id].full]) {
    expect(rule).toContain('If your king is safe, tap End turn to stop.'); expect(rule).not.toContain('Stop here');
  }
});
it.each([
  ['checkmate', false, 1, 'You win', 'Checkmate.'],
  ['checkmate', false, 0, 'You lose', 'Checkmate.'],
  ['playing', true, 0, 'You lose', 'You resigned.'],
  ['stalemate', false, 1, 'Draw', 'Bot cannot move, and is not in check.'],
  ['draw50', false, 1, 'Draw', '100 actions without a capture or pawn move.'],
  ['drawRepetition', false, 1, 'Draw', 'The same position came 3 times.'],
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
