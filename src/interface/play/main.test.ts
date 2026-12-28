import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { describe, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { clipsOf } from '../clips/lesson';
import { LETTERS, PLAIN_KINGS, S, colorOf, parseRule, parseSq, sqName, typeOf } from '../../rules/engine';
import { DEFAULT_RULES, POWERS_BALANCED, isLineup } from '../../rules/rules';
import { promotionChoices } from './help/promotion';
import { PRESETS, designCode, fromPreset } from '../../workshop/model';
import * as reasons from './help/reasons';
import { armKey, DraftTurn, isDirect } from './turn';
import { said } from './scroll';
import { cardUsed } from './rival/hand';
import { foot, say } from './say';
import { hitTwice } from '../../render/tap';
import { Greetings } from '../../render/voices';
import { calmTurn } from './speech';
import { lessonWords } from '../lesson-words';
import { readTask } from './task';
import { hasPowerReply, replyCheck, replyEffect, rivalTurn } from './reply-effect';
import { mercyCheck, mercyLimit } from './power-refusal';
import { armedCost, armedStep, chainCount, checkLines, cardCondition, cardLine, pieces, readingText, text } from './texts';
import { whereLine } from './spoken';
import { newsLine, rivalNews } from './rival/draft';
import { BATTLES, FIRST_BATTLE, KINGS_LIGHT, battleGame, type Battle } from './first/battle';
import { ObsoleteAction } from '../people/server';

import { personTurn } from '../people/host/games';
const file = new URL('./main.ts', import.meta.url);
const source = readFileSync(file, 'utf8');
const declarations = parseSync(file.pathname, source).program.body;

it.each(['retry', 'signed-in'])('uses the Settings sheet with a visible account note only for a failed return (%s)', status => {
  const openSettings = vi.fn(), announce = vi.fn(), sourceButton = {};
  const branch = source.slice(source.indexOf("if (returned.status !== 'none' && returned.route?.screen === 'you')"),
    source.indexOf("} else if (returned.status === 'signed-in')")) + '}';
  const message = 'Sign-in did not finish. Try again.';
  runInNewContext(branch, { returned: { status, route: { screen: 'you' } }, accountNote: '', signInRetry: message,
    shell: { go: vi.fn() }, homeSettingsButton: () => sourceButton, openSettings, announce });
  const [button, plainly = false] = openSettings.mock.calls[0];
  expect(button).toBe(sourceButton);
  expect(plainly).toBe(status === 'retry');
  if (status === 'retry') expect(announce).toHaveBeenCalledWith(message);
  else expect(announce).not.toHaveBeenCalled();
});

it.each([
  { state: 'Your turn', news: undefined, title: 'Checkmate wins.' },
  { state: 'Your turn.', news: undefined, title: 'Checkmate wins.' },
  { state: 'Your turn', news: 'powers', title: 'New: your King has Mercy.' },
  { state: 'Your turn', news: 'cards', title: 'New: you both have these cards.' },
  { state: 'Protect your King', news: undefined, title: '' },
])('opens a match with its first words with %j', ({ state, news, title }) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'Mercy' }, null] });
  const scope = {
    scroll: { looking: false }, game, draft: new DraftTurn(game), player: 0, form: 'tall', shown: null, thinking: false, onlineActive: false,
    ended: false, arrangement: null, writer: { warning: '' }, quietLine: () => undefined, notice: '', boardNotice: '',
    selected: null, inspected: null, gauntletActive: false, gauntletRun: null, gauntletPrompt: null, puzzleCardRule: '',
    trySpotlight: null, choice: [], playingAction: null, spotlightIdle: () => false, screen: { dataset: { layout: 'portrait' } },
    armedResource: () => null, saveBlocked: () => false, turnState: () => state, rivalName: () => 'Shadow King',
    controls: { help: { textContent: '' } }, line: (_kind: string, words: string) => words, gameWords: (s: string) => s,
    checkLines, hasPowerReply, fresh: () => true, battleAt: () => undefined, matchIsNew: news, newsLine, armyNews: false, FIRST_DEAL: '', text,
    onTable: () => true, calmTurn, say, danger: null, foeHigh: () => true, retried: false,
  };
  bind(['readerModel', 'battleGoal'], scope);
  const model = (scope as typeof scope & { readerModel(): { state: string; title: string; secondary: string[] } }).readerModel();
  expect(model.title).toBe(title);
  // The foot says "Your turn", so your scroll says it no second time. A check stays.
  expect(model.state).toBe(state === 'Protect your King' ? state : '');
  if (title === text.openingGoal) expect(model.secondary).toEqual(['Tap a piece to see its moves.']);
});

it.each([
  { high: true, online: false, battle: undefined, words: 'My pawns capture straight ahead.' },
  { high: false, online: false, battle: undefined, words: 'My pawns capture straight ahead.' }, // one line fits a low scroll: an iPhone with the bars of its browser has one
  { high: true, online: false, battle: FIRST_BATTLE, words: FIRST_BATTLE.line },
  { high: false, online: false, battle: FIRST_BATTLE, words: undefined }, // two lines: your scroll has them, with his name
  { high: true, online: false, battle: KINGS_LIGHT, words: KINGS_LIGHT.line },
  { high: false, online: false, battle: KINGS_LIGHT, words: 'My pawns capture straight ahead.' }, // yours says what is new, so his keeps the warning
  { high: true, online: true, battle: undefined, words: undefined }, // no warning against a person
  // The first whole army after the second battle: nothing is new, and his pawns are still a danger. Later he says nothing, and a puzzle has its own words.
  { high: true, online: false, battle: undefined, news: null, first: true, words: 'My pawns capture straight ahead.' },
  { high: true, online: false, battle: undefined, news: null, first: false, words: undefined },
  { high: true, online: false, battle: undefined, news: null, first: true, puzzle: true, words: undefined },
])('opens his scroll with his own words, with %j', ({ high, online, battle, words, news = 'powers', first = false, puzzle = false }: { high: boolean; online: boolean; battle?: Battle; words?: string; news?: string | null; first?: boolean; puzzle?: boolean }) => {
  const rules = { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }] };
  const scope = { foeHigh: () => high, onlineActive: online, battleAt: () => battle, matchIsNew: news ?? undefined, firstMatch: () => first, gauntletActive: puzzle, trySpotlight: null, game: { rules }, cpu: () => 1, rivalNews };
  bind(['openingLine'], scope);
  expect((scope as typeof scope & { openingLine(): string | undefined }).openingLine()).toBe(words);
});

it('says what is new in the second battle', () => {
  const page = (battle: Battle, fresh: boolean) => {
    const game = battleGame(battle), news = battle.kings ? 'powers' as const : undefined;
    const scope = {
      scroll: { looking: false }, game, draft: new DraftTurn(game), player: 0, form: 'tall', shown: null, thinking: false, onlineActive: false,
      ended: false, arrangement: null, writer: { warning: '' }, quietLine: () => undefined, notice: '', boardNotice: '',
      selected: null, inspected: null, gauntletActive: false, gauntletRun: null, gauntletPrompt: null, puzzleCardRule: '',
      trySpotlight: null, choice: [], playingAction: null, spotlightIdle: () => false, screen: { dataset: { layout: 'portrait' } },
      armedResource: () => null, saveBlocked: () => false, turnState: () => 'Your turn', rivalName: () => 'Shadow King',
      controls: { help: { textContent: '' } }, line: (_kind: string, words: string) => words, gameWords: (s: string) => s,
      checkLines, hasPowerReply, fresh: () => fresh, battleAt: () => battle, matchIsNew: news, newsLine, armyNews: false, FIRST_DEAL: '', text,
      onTable: () => true, calmTurn, say, danger: null, foeHigh: () => true, retried: false, FIRST_BATTLE,
    };
    bind(['readerModel', 'battleGoal'], scope);
    return (scope as typeof scope & { readerModel(): { title: string; secondary: string[] } }).readerModel();
  };
  expect(page(KINGS_LIGHT, true)).toMatchObject({ title: 'New: your King has Holy Light.', secondary: ['His light puts a ring on a piece, so nobody can capture it. In 1 move he can save 2 pieces.'] });
  expect(page(FIRST_BATTLE, true).title).toBe(text.openingGoal);
});

it('names the capture of three on a second try of the first battle, on the scroll and aloud', () => {
  const goal = (retried: boolean, battle: Battle | undefined) => {
    const scope = { retried, game: {}, battleAt: () => battle, FIRST_BATTLE, text, detail: { querySelector: () => ({ textContent: 'Tap a piece to see its moves.' }) } };
    bind(['battleGoal', 'turnWords'], scope);
    const page = scope as typeof scope & { battleGoal(): string; turnWords(state: string): string };
    expect(page.turnWords('Your turn')).toBe(`${page.battleGoal()} Tap a piece to see its moves.`);
    return page.battleGoal();
  };
  expect(goal(true, FIRST_BATTLE)).toBe('Your Beast can capture 3 pieces.');
  expect(goal(false, FIRST_BATTLE)).toBe(text.openingGoal);
  expect(goal(true, BATTLES[1])).toBe(text.openingGoal);
  expect(goal(true, undefined)).toBe(text.openingGoal); // a full match after it
});

it('wires Home actions to Bot setup, Learn and the saved Gauntlet', () => {
  expect(source).toMatch(/onNewGame: source => openNewGame\(source, \{ opponent: 'computer' \}\)/);
  expect(source).toContain("onLearn: afterWarmup => shell.go({ place: 'play', practice: 'learn', afterWarmup })");
  expect(source).toContain('afterWarmup: route.afterWarmup');
  expect(source).toContain("onDaily: () => shell.go({ place: 'play', practice: 'daily' })");
  expect(source).toContain('resumeGauntlet: resumableGauntletRun');
  expect(source).toContain("onResumeGauntlet: () => location.assign('?gauntlet=1')");
});

// Exercise the play screen's handlers with their live state, without mounting a renderer.
function bind(names: string[], scope: object) {
  if (!('onTable' in scope)) Object.assign(scope, { onTable: () => false }); // most cases read the words beside a board without the two scrolls
  const code = declarations.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? ''))
    .map(node => source.slice(node.start, node.end)).join('\n');
  runInNewContext(transformSync(file.pathname, code).code, scope);
}

it('keeps the same Ogre question through a poll and rejects obsolete answers', () => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('4k2r/1m4pp/2O5/8/8/8/1PP3PP/4K2R w - - 0 9'));
  const draft = new DraftTurn(game), target = parseSq('b7'), options = draft.at(parseSq('c6'), target);
  let press: (action: string) => void, mounted: unknown;
  const scope = {
    game, draft, player: 0, ended: false, thinking: false, onlineState: { view: { game_id: 'match', revision: 3 } },
    choice: [], choiceSquare: -1, choiceCancel: undefined, choiceCurrent: undefined, askBox: undefined,
    choiceBox: { append() {}, replaceChildren() {}, isConnected: true }, byKeys: false, screen: { dataset: { sword: '' } },
    targetChoice: (_square: string, pick: typeof press) => { press = pick; }, closeX: () => ({ classList: { add() {} } }),
    reading: 'normal', form: 'compact', notice: '', boardNotice: '', scroll: null, saveBlocked: () => false,
    detail: { firstElementChild: { getAttribute: () => 'compact' }, contains: (node: unknown) => node === mounted, querySelector: () => null },
    cells: { [target]: { focus() {} } }, sqName, text, choicePrompt: () => 'Capture or push?', requireNewPress() {}, update() {}, announce() {}, stage: vi.fn(),
  };
  bind(['showChoice', 'clearChoice', 'keepChoiceReader'], scope);
  const page = scope as typeof scope & { showChoice(square: number, moves: typeof options): void; keepChoiceReader(): boolean };
  const open = () => {
    page.showChoice(target, [...options]);
    expect(page.keepChoiceReader()).toBe(false);
    mounted = page.choiceCancel;
    return press;
  };
  const first = open();
  page.onlineState = { view: { ...page.onlineState.view } };
  expect(page.keepChoiceReader()).toBe(true);
  const second = open();
  first('Capture'); second('Push'); second('Capture');
  expect(page.stage).toHaveBeenCalledExactlyOnceWith(options.find(m => m.shove));
  const otherSeat = open(); page.player = 1; otherSeat('Push');
  const otherMatch = open(); page.onlineState = { view: { game_id: 'other', revision: 3 } }; otherMatch('Push');
  const newTurn = open(); page.draft = new DraftTurn(game); newTurn('Capture');
  const newSquare = open(); page.choiceSquare++; newSquare('Capture');
  const newRevision = open(); page.onlineState = { view: { game_id: 'other', revision: 4 } }; newRevision('Capture');
  expect(page.stage).toHaveBeenCalledTimes(1);
});

it('the painted picker keeps first occurrences in lineup order and selects the corresponding move', () => {
  const game = new Game('BARKLBRO', { promotionSet: 'lineup:BARKLBRO:BARKLBRO' });
  game.load(game.context.fromFen('7k/4P2p/8/8/8/8/1P6/K7 w - - 0 1'));
  const draft = new DraftTurn(game), choices = promotionChoices(draft.at(parseSq('e7'), parseSq('e8')));
  const newPiece = vi.fn(), pick = vi.fn();
  const scope: any = { game, draft, isLineup, structuredClone, afterPages: { newPiece }, drawMarks() {},
    board: { setPosition() {}, play: async () => {} }, PAINTED_ROW: [...'QRBNALMGSO'].map(letter => LETTERS.indexOf(letter)),
    screen: {}, player: 0, readingText, text, rises: null, inspected: null, selected: null };
  bind(['choosePainted'], scope);
  scope.choosePainted(choices, {}, 2, pick, vi.fn());
  const picker = newPiece.mock.calls[0][0];
  expect(picker.names).toEqual(['Bishop', 'Archer', 'Rook', 'Paladin', 'Ogre']);
  expect(picker.first).toBe(2);
  picker.onPick(1);
  expect(pick).toHaveBeenCalledWith(1);
});

it('clears Gauntlet eligibility and invalidates a pending check when its save disappears', () => {
  const getItem = vi.fn(() => null);
  const scope = { localStorage: { getItem }, resumableGauntletRaw: 'saved', resumableGauntletRun: true, resumableGauntletCheck: 1 };
  bind(['refreshResumableGauntlet'], scope);
  const page = scope as typeof scope & { refreshResumableGauntlet(): void };
  page.refreshResumableGauntlet();
  expect(getItem).toHaveBeenCalledWith('kingdown.gauntlet.run.v1');
  expect(page).toMatchObject({ resumableGauntletRaw: null, resumableGauntletRun: false, resumableGauntletCheck: 2 });
  page.refreshResumableGauntlet();
  expect(page.resumableGauntletCheck).toBe(2);
});

it.each([['acceptInvite', /onAcceptInvite: (id => .*),\n/], ['declineInvite', /onDeclineInvite: (id => .*),\n/]] as const)('%s shows no note after the account changes, and one after a fault', async (call, handler) => {
  for (const [error, notes] of [[new ObsoleteAction(), 0], [new Error('offline'), 1]] as const) {
    const announce = vi.fn(), home = vi.fn(), refresh = vi.fn();
    const people = { incomingInvites: [{ invite_id: 'a' }], refresh, [call]: vi.fn(async () => { throw error; }) };
    const code = transformSync(file.pathname, `(${source.match(handler)![1]})('a')`).code;
    runInNewContext(code, { people, announce, home, ObsoleteAction, onlineNote: '', state: { view: { game_id: 'a' } } });
    await new Promise(done => setTimeout(done, 0));
    expect(people[call]).toHaveBeenCalledOnce(); expect(announce).toHaveBeenCalledTimes(notes);
    expect(home).toHaveBeenCalledTimes(notes); expect(refresh).toHaveBeenCalledTimes(notes);
  }
});

it('keeps Control and its cancel action visible while reading Mercy, including a partially selected target', () => {
  const noop = () => {};
  const control = () => ({ dataset: {}, focus: vi.fn() });
  const card = { name: 'Control', key: 'control', side: 0, card: 0, subject: { kind: 'card', id: 'Control' }, control: control() };
  const passive = { name: 'Mercy', key: null, side: 0, card: null, subject: { kind: 'power', id: 'Mercy' }, control: control(), short: 'King moves 1 or 2 squares.' };
  const draft = { armed: 'control' as string | null, arm() { this.armed = null; }, position: { board: [] } };
  const scope = {
    scroll: undefined, draft, colorOf, isDirect, armedResource: () => draft.armed ? card : null, player: 0, cpu: () => 1, shown: card,
    selected: 12, inspected: 12, reading: 'normal', notice: '', gameHelp: null, arrangement: null, thinking: false,
    ended: false, saveBlocked: () => false, quietLine: () => undefined, onlineActive: false, gauntletActive: false, trySpotlight: null, rivalName: () => 'Shadow King', form: 'compact', choice: [], playingAction: null,
    checkLines: () => ({ mine: false, lines: [] }), game: { context: {}, rules: {} }, controls: { help: { textContent: '' }, setSlip: vi.fn() },
    armedCost: () => '', armedStep: () => 'Tap a marked square.', whereLine: () => '', fault: null, mercyOpen: 'Mercy, open',
    skipBoard: noop, clearChoice: noop, update: noop, cue: noop, announce: vi.fn(), readingText, text, turnState: () => '',
    line: (_kind: string, words: string) => words, refusalReason: () => null, lockedLine: () => null, stagedLine: () => undefined, writer: { warning: '' },
    cancelLine: () => 'The card is back in your hand.', focusOrBoard: (target: { focus(): void }) => target.focus(),
    button: (label: string, { onPress }: { onPress(): void }) => ({ label, onPress, setAttribute: vi.fn(), classList: { add: noop } }),
    subjectModel: (model: { headTools: unknown[] }, _subject: unknown, _side: number, action: unknown) => {
      model.headTools = [action]; return { short: { textContent: passive.short } };
    },
  };
  bind(['pressResource', 'keepChosen', 'readerModel', 'cancelArmed', 'updateTurnSlip'], scope);
  const page = scope as typeof scope & {
    pressResource(res: typeof passive): void;
    readerModel(): { title: string; primary: string[] };
    updateTurnSlip(): void;
  };
  page.pressResource(passive);
  expect(page.announce).toHaveBeenLastCalledWith(expect.stringContaining('Control is still chosen.'));
  expect([page.selected, page.inspected, draft.armed]).toEqual([12, 12, 'control']);
  const { title, primary } = page.readerModel();
  expect(title).toBe('Control chosen');
  expect(primary).toContain('Mercy: King moves 1 or 2 squares.');
  page.updateTurnSlip();
  const [entry, detail, cancel] = page.controls.setSlip.mock.lastCall!;
  expect([entry, detail]).toEqual(['Control', 'Tap a marked square.']);
  expect(cancel.label).toBe('Cancel');
  expect(cancel.setAttribute).toHaveBeenCalledWith('aria-label', 'Cancel Control');
  cancel.onPress();
  expect(draft.armed).toBeNull();
  expect(card.control.focus).toHaveBeenCalled();
});

it('explains a locked card above the hand, its condition once below, and keeps it locked during the reply', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Burn'], []] });
  const draft = new DraftTurn(game), short = cardLine('Burn');
  const shown = { name: 'Burn', key: 'burn', card: 0, side: 0, subject: { kind: 'card', id: 'Burn' } };
  const scope = {
    scroll: undefined, draft, game, player: 0, shown, thinking: false, onlineActive: false, ended: false, fault: null, arrangement: null,
    writer: { warning: '' }, quietLine: () => undefined,
    selected: null, inspected: null, gauntletActive: false, trySpotlight: null, choice: [], playingAction: null, notice: cardCondition(draft, 'Burn'), boardNotice: '',
    armedResource: () => null, saveBlocked: () => false, turnState: () => '', rivalName: () => 'Shadow King',
    checkLines: () => ({ mine: false, lines: [] }), controls: { help: { textContent: '' }, setSlip: vi.fn() },
    line: (_kind: string, words: string) => words, closeX: vi.fn(), subjectModel: () => ({ short }), gameWords: (s: string) => s,
    // The reader path, as on a short landscape screen where the card does not open across the hand.
    lockedPage: () => false,
  };
  bind(['readerModel', 'updateTurnSlip', 'resourceLocked'], scope);
  const page = scope as typeof scope & {
    readerModel(): { primary: string[]; secondary: string[] };
    updateTurnSlip(): void;
    resourceLocked(res: typeof shown, spent: boolean): boolean;
  };
  const { primary, secondary } = page.readerModel();
  expect(primary[0] ?? secondary[0]).toBe(short);
  page.updateTurnSlip();
  // The reader names the card; the slip gives only the reason.
  expect(scope.controls.setSlip).toHaveBeenCalledWith('No enemy stands on d4, e4, d5 or e5.', '', undefined);
  expect(page.resourceLocked(shown, false)).toBe(true);
  page.thinking = true;
  expect(page.resourceLocked(shown, false)).toBe(true);
  page.onlineActive = true;
  expect(page.resourceLocked(shown, false)).toBe(true);
  expect(page.resourceLocked(shown, true)).toBe(false);
  page.thinking = false;
  game.load(game.context.fromFen('7k/6pp/8/8/3p4/8/5PPP/3R2K1 w - - 0 9'));
  expect(page.resourceLocked(shown, false)).toBe(true);
  expect(cardCondition(draft, 'Burn')).toBe('Nothing to capture with it now.');
  game.load(game.context.fromFen('7k/6pp/8/8/3p4/8/5PPP/R5K1 w - - 0 9'));
  expect(page.resourceLocked(shown, false)).toBe(false);
});

it('closes the opposing hand and still opens the correct Guide page', () => {
  const hand = ['Freeze', 'Vault', 'Flight', 'SkyLift'];
  const node = () => ({ dataset: {} as Record<string, string>, classList: { add: vi.fn() }, prepend: vi.fn(), append: vi.fn() });
  const button = vi.fn((name: string, { onPress }: { onPress(): void }) => ({ ...node(), name, onPress }));
  const openGameGuide = vi.fn(), list = node();
  const scope = {
    cpu: () => 1, thinking: false, draft: { position: { used: [1, 4] } }, game: { context: { rules: { hands: [[], hand] } } },
    button, closeX: vi.fn(), el: (tag: string) => tag === 'div' ? list : node(), cardName: (name: string) => name, cardUsed, openGameGuide,
    cardArt: (side: number, index: number) => `${side}/${hand[index]}`, decorativeImage: (_image: unknown, src: string) => src,
  };
  bind(['rivalCardsModel', 'theirCards'], scope);
  (scope as typeof scope & { rivalCardsModel(m: object, res: object): void }).rivalCardsModel({}, { name: 'Bot’s cards' });
  const rows = button.mock.results.map(result => result.value as ReturnType<typeof button>);
  expect(rows.map(row => row.prepend.mock.calls[0]?.[0])).toEqual(['1/Freeze', '1/Vault', '1/SkyLift']);
  expect(list.append.mock.calls[0].map(row => row.name)).toEqual(['Freeze', 'Vault', 'SkyLift']);
  expect((scope as typeof scope & { theirCards(): string }).theirCards()).toBe('Freeze, Vault, SkyLift.');
  rows[2].onPress();
  expect(openGameGuide).toHaveBeenCalledWith(rows[2], { kind: 'card', id: 'SkyLift' });
});

it('keeps the chosen piece when a card or a power opens, and drops it only when it cannot use the armed one', () => {
  const noop = () => {};
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Leap', 'Firewall'], []] }); game.load(game.context.fromFen('4k2r/8/8/8/8/8/P7/R3K3 w - - 0 1'));
  const draft = new DraftTurn(game), rook = parseSq('a1');
  const keys = [...new Set(game.legal.map(armKey).filter((key): key is string => !!key))];
  const uses = (key: string) => game.legal.some(m => armKey(m) === key && m.from === rook && !isDirect(m));
  const useful = keys.find(uses)!, useless = keys.find(key => !uses(key))!;
  expect([!!useful, !!useless], 'the position gives the rook one usable and one useless action').toEqual([true, true]);
  const res = (key: string | null, side = 0) => ({ name: key ?? 'Mercy', key, side, card: null, subject: { kind: 'card', id: 'x' }, control: { dataset: {} }, short: '' });
  const scope = {
    draft, player: 0, cpu: () => 1, selected: rook as number | null, inspected: rook as number | null, shown: null, reading: 'normal', notice: '', gameHelp: null, arrangement: null, ended: false,
    thinking: false, fault: null, resources: [], game, colorOf, isDirect, text, readingText, opponentLines: {}, saveBlocked: () => false, armedResource: () => null, refusalReason: () => null,
    lockedLine: noop, stagedLine: noop, readHints: () => new Set(['x']), subjectKey: () => 'x', paperSkin: { playFlap: noop }, armedCost: () => '', armedStep: () => '', whereLine: () => '', cancelLine: () => '',
    skipBoard: noop, clearChoice: noop, update: noop, announce: noop, cue: noop, pulse: noop, later: noop, shake: noop, stepLine: noop, markHintSeen: noop,
  };
  bind(['pressResource', 'keepChosen'], scope);
  const press = (scope as typeof scope & { pressResource(r: ReturnType<typeof res>): void }).pressResource;
  const chosen = () => [scope.selected, scope.inspected, draft.armed];
  press(res(null, 1)); expect(chosen(), 'read the opponent power').toEqual([rook, rook, null]);
  press(res('no-such-card')); expect(chosen(), 'a card that is not usable now').toEqual([rook, rook, null]);
  press(res(useful)); expect(chosen(), 'arm a card that the rook can use').toEqual([rook, rook, useful]);
  press(res(useful)); expect(chosen(), 'cancel it').toEqual([rook, rook, null]);
  press(res(useless)); expect(chosen(), 'arm a card that the rook cannot use').toEqual([null, null, useless]);
  scope.selected = scope.inspected = parseSq('h8');
  press(res(useless)); expect(chosen(), 'cancel after an enemy target').toEqual([null, null, null]);
});

it('shows the quiet count of a match only while the player reads nothing else', () => {
  const scope = {
    screen: { dataset: {} as Record<string, string> }, ended: false, thinking: false, arrangement: null, choice: [] as number[], shown: null as object | null,
    selected: null as number | null, inspected: null as number | null, game: { context: { rules: { fiftyMove: true }, status: () => scope.end } }, end: 'playing', draft: { armed: null, length: 0, position: { halfmove: 94 } },
    again: '', repeatLine: () => scope.again, gauntletPrompt: null,
    quietCount: (pos: { halfmove: number }) => pos.halfmove >= 90 ? `${pos.halfmove}` : '',
    el: (_tag: string, className: string, words = '') => ({ className, words }),
  };
  bind(['quietLine'], scope);
  const quietLine = () => (scope as typeof scope & { quietLine(): { words: string } | undefined }).quietLine();
  expect(quietLine()!.words).toBe('94');
  for (const busy of [{ selected: 0 }, { inspected: 0 }, { shown: {} }, { choice: [1] }, { thinking: true }, { ended: true }, { draft: { armed: null, length: 0, position: { halfmove: 89 } } }]) {
    const before = { ...scope };
    Object.assign(scope, busy);
    expect(quietLine(), JSON.stringify(busy)).toBeUndefined();
    Object.assign(scope, before);
  }
  scope.again = 'twice'; expect(quietLine()!.words, 'a repeated position is nearer to a draw').toBe('twice');
  scope.draft.length = 1; expect(quietLine()!.words, 'the staged move leaves that position').toBe('94');
  scope.end = 'checkmate'; expect(quietLine(), 'no count to a draw beside a checkmate').toBeUndefined();
});

it('says the goal of a puzzle on its paper: your side or a hint below it, then the reply of the rival, then the solution', () => {
  const task = (over: object) => {
    const scope = {
      lessonWords, gauntletRun: null, gauntletBoss: { portrait: 'archer-b' }, gauntletPrompt: 'Mate in 2. The Archer shoots over a piece.', puzzleCardRule: '', puzzleCheer: '', puzzleRetry: false, ended: false,
      game: { status: 'active' }, player: 1, readTask, scrollTurns: () => [] as object[], rivalName: () => 'Spirit King', screen: { hasAttribute: () => false }, youPlay: () => 'You play Black', paperCount: () => '', ...over,
    };
    bind(['puzzleTask'], scope);
    return (scope as typeof scope & { puzzleTask(): object }).puzzleTask();
  };
  const picture = 'archer-b';
  expect(task({})).toEqual({ goal: 'Checkmate in 2', line: 'The Archer shoots over a piece.', more: '', picture });
  expect(task({ gauntletPrompt: 'Mate in 1.' })).toEqual({ goal: 'Checkmate in 1', line: 'You play Black', more: '', picture });
  expect(task({ screen: { hasAttribute: () => true } }), 'a thin paper gives the hint to the place of the words').toEqual({ goal: 'Checkmate in 2', line: 'You play Black', more: 'The Archer shoots over a piece.', picture });
  for (const thin of [false, true]) {
    expect(task({ puzzleRetry: true, screen: { hasAttribute: () => thin } })).toEqual({ goal: 'Checkmate in 2', line: 'You play Black', more: '', picture });
  }
  expect(task({ scrollTurns: () => [{ own: false, words: 'Ogre to f7' }] })).toMatchObject({ line: 'Spirit King: Ogre to f7.' });
  expect(task({ scrollTurns: () => [{ own: false, words: 'Ogre to f7' }], paperCount: () => '1 of 3. Capture again?' }), 'a Beast captures: the goal stays').toEqual({ goal: 'Checkmate in 2', line: '1 of 3. Capture again?', more: '', picture });
  expect(task({ gauntletPrompt: 'Mate in 1.', game: { inCheck: true }, scrollTurns: () => [{ own: false, words: 'Rook to h8' }] })).toMatchObject({ line: 'Answer the check with checkmate.', replay: true });
  expect(task({ puzzleCardRule: 'Strike: a second move.' }), 'the rule of the card has the place of the words').toMatchObject({ line: 'You play Black', more: '' });
  expect(task({ ended: true, game: { status: 'checkmate' }, puzzleCheer: 'The Archer checks h1.' })).toEqual({ goal: 'Checkmate', line: 'The Archer checks h1.', picture });
  expect(task({ gauntletRun: { task: () => ({ goal: 'Capture the Queen', ask: 'Tap the Archer to shoot.' }) } })).toEqual({ goal: 'Capture the Queen', ask: 'Tap the Archer to shoot.' });
});

it('puts the count of a Beast on the paper of a puzzle, and only where the paper has room and nothing else speaks', () => {
  const game = new Game(), a6 = parseSq('a6'); game.load(game.context.fromFen('7k/pppp4/S7/8/8/8/8/7K w - - 0 1'));
  const draft = new DraftTurn(game);
  const count = (over: object = {}) => {
    const scope = { draft, gauntletPrompt: 'Capture as many pieces as you can in one turn.', gauntletRun: null, notice: '', shown: null, inspected: draft.previewMove?.to ?? null, screen: { hasAttribute: () => false }, chainCount, ...over };
    bind(['paperCount'], scope);
    return (scope as typeof scope & { paperCount(): string }).paperCount();
  };
  expect(count()).toBe('');
  draft.bite(a6, parseSq('a7')); expect(count()).toBe('1 of 3. Capture again?');
  for (const over of [{ gauntletPrompt: null }, { notice: 'No' }, { shown: {} }, { inspected: parseSq('h8') }, { gauntletRun: { task: () => ({ goal: 'Exercise' }) } }, { screen: { hasAttribute: () => true } }]) expect(count(over), JSON.stringify(over)).toBe('');
  draft.bite(a6, parseSq('b7')); draft.bite(a6, parseSq('c7')); expect(count()).toBe('3 of 3. No more captures.');
});

it('focuses the newest history turn and preserves scroll when that turn redraws', () => {
  const turn = { tabIndex: 0, focus: vi.fn() }, scope = {};
  const history = { querySelector: (selector: string) => selector === 'h4' ? turn : null };
  bind(['focusLastTurn'], scope);
  const focus = (scope as { focusLastTurn(body: unknown, preventScroll?: boolean): void }).focusLastTurn;
  focus(history); focus(history, true);
  expect(turn.tabIndex).toBe(-1);
  expect(turn.focus.mock.calls).toEqual([[{ preventScroll: false }], [{ preventScroll: true }]]);
});

it('limits letter shortcuts to the board, hand and turn controls and leaves editors and modal dialogs alone', () => {
  class Target {
    constructor(private readonly ancestors: string[]) {}
    closest(query: string) { return query.split(', ').some(selector => this.ancestors.includes(selector)) ? this : null; }
  }
  let dialog = false;
  const undoOrReplay = vi.fn(), setSound = vi.fn(), scope = {
    Element: Target, HTMLElement: Target, document: { body: { dataset: { page: 'game' } }, querySelector: () => dialog },
    settings: () => ({ setSound }), showGameMessage: vi.fn(), sound: true, undoOrReplay,
  };
  bind(['gameKey'], scope);
  const press = (key: string, ...ancestors: string[]) => {
    const event = { key, target: new Target(ancestors), preventDefault: vi.fn() };
    (scope as typeof scope & { gameKey(e: typeof event): void }).gameKey(event);
    return event.preventDefault;
  };
  for (const target of ['.play-grid', '.play-own', '.play-turn']) {
    expect(press('Z', target)).toHaveBeenCalled();
    expect(press('m', target)).toHaveBeenCalled();
  }
  for (const key of ['z', 'M']) {
    expect(press(key, 'header')).not.toHaveBeenCalled();
    expect(press(key, '.game-menu')).not.toHaveBeenCalled();
    expect(press(key, 'input', '.play-turn')).not.toHaveBeenCalled();
  }
  dialog = true;
  expect(press('m', '.play-grid')).not.toHaveBeenCalled();
  expect(undoOrReplay).toHaveBeenCalledTimes(3);
  expect(setSound).toHaveBeenCalledTimes(3);
});

it('stores Sound off from an exercise, Learn or the Daily at the player\'s own level; a Gauntlet battle keeps it for the visit', () => {
  const store = vi.fn(), scope = {
    performance,
    gauntletActive: true, gauntletPrompt: 'Checkmate in 1' as string | null, gauntletKeep: { level: 'casual' }, onlineActive: false,
    level: 'club', SKILLS: { casual: 'casual', club: 'club' }, readSave: () => ({ save: null }), prefs: () => ({ sound: false, skill: 'club' }),
    shell: { route: { place: 'game' } }, writer: { settings: store }, styles: { choice: 'pixel' }, arena: {}, soundBound: true,
    paperSkin: { setSound: vi.fn() }, pieceView: 'figures', coords: true, sound: true, vibration: true, motion: 'normal', thinkPause: true, sfx: undefined, dangerMarks: () => true,
  };
  bind(['settings'], scope);
  const page = scope as typeof scope & { settings(): { setSound(on: boolean): void } };
  page.settings().setSound(false);
  expect(store).toHaveBeenCalledExactlyOnceWith({ sound: false, skill: 'casual' }, expect.any(Function));
  scope.gauntletPrompt = null;
  page.settings().setSound(false);
  expect(store).toHaveBeenCalledOnce();
});

it('commits from the grid once on Shift+Enter only when the staged turn is ready', () => {
  const click = vi.fn(), scope = { controls: { finish: { dataset: { turnState: 'ready' }, click } }, arrangement: null, draft: { length: 0 } };
  bind(['key'], scope);
  const page = scope as typeof scope & { key(event: object): void };
  const event = { key: 'Enter', shiftKey: true, preventDefault: vi.fn() };
  page.key(event);
  scope.draft.length = 1;
  page.key({ ...event, shiftKey: false });
  page.key({ ...event, repeat: true });
  page.key(event);
  scope.controls.finish.dataset.turnState = 'disabled';
  page.key(event);
  expect(click).toHaveBeenCalledOnce();
  expect(event.preventDefault).toHaveBeenCalledTimes(4);
});

it('keeps the dusk theme with each board style and a renderer fallback', () => {
  const meta = { content: '' }, root = { dataset: {} as Record<string, string> }, figure = { style: { visibility: 'hidden' }, src: '/ui/pixel/king-frost-w.webp', getAttribute: () => '/ui/pixel/king-frost-w.webp' };
  const scope = {
    document: { documentElement: root, querySelector: (selector: string) => selector === 'meta[name="theme-color"]' ? meta : null, querySelectorAll: () => [figure] },
    storeBoardStyle: vi.fn(), boardOverride: () => null, hasWebGL2: () => true,
    shownBoardStyle: (_query: string, choice: string) => choice, setPixelArt: vi.fn(), warmStyle: vi.fn(), codeLoad: undefined, paperLoad: 0, boardStyle: 'paper',
    paperSkinHandle: {}, paperSkin: { dispose: vi.fn() }, skinReady: vi.fn(), wearPixel: vi.fn(), PAPER_FAILED_KEY: 'paper-failed',
    sessionStorage: { setItem: vi.fn(), removeItem: vi.fn() },
  };
  bind(['setPageSkin', 'applyBoardStyle', 'rememberBoardStyle', 'setBoardStyle', 'boardEngineFailed'], scope);
  const page = scope as typeof scope & { setBoardStyle(style: string): void; applyBoardStyle(): void; boardEngineFailed(failed: string): void };
  page.setBoardStyle('classic');
  expect([root.dataset.skin, meta.content]).toEqual([undefined, '#071c22']);
  page.setBoardStyle('paper');
  expect([root.dataset.skin, meta.content]).toEqual(['paper', '#071c22']);
  expect(root.dataset.boardStyle).toBe('paper');
  page.boardEngineFailed('paper');
  expect(root.dataset.boardStyle).toBe('classic');
  expect([root.dataset.skin, meta.content]).toEqual([undefined, '#071c22']);
  expect(page.storeBoardStyle.mock.calls).toEqual([['classic'], ['paper']]);
  expect(page.warmStyle).toHaveBeenCalledTimes(2); // each choice asks the worker for the files of its style
  expect(page.wearPixel).toHaveBeenCalledTimes(3); // each change also puts the pixel interface on or takes it off
  expect(page.sessionStorage.setItem).toHaveBeenCalledWith('paper-failed', '1');
  // Pixel keeps the paper page. A failed pixel board draws Painted on this page only: the next load tries Pixel again.
  page.sessionStorage.setItem.mockClear();
  page.boardStyle = 'pixel'; page.applyBoardStyle();
  expect(root.dataset.boardStyle).toBe('pixel');
  expect([root.dataset.skin, meta.content, page.setPixelArt.mock.lastCall]).toEqual(['paper', '#071c22', [true]]);
  page.boardEngineFailed('paper'); // an old paper board fails after the change to Pixel: the page stays
  expect(page.boardStyle).toBe('pixel');
  page.sessionStorage.setItem.mockClear();
  page.boardEngineFailed('pixel');
  expect([root.dataset.skin, meta.content, page.setPixelArt.mock.lastCall, page.boardStyle, figure.src, figure.style.visibility]).toEqual([undefined, '#071c22', [false], 'classic', '/ui/pieces/king-frost-w.webp', '']);
  expect(page.sessionStorage.setItem).not.toHaveBeenCalled();
  expect(page.storeBoardStyle).toHaveBeenCalledTimes(2);
});

it('asks the offline worker for the files of the shown style after home shows, after a choice, and for a new worker', () => {
  const source = readFileSync('src/interface/play/main.ts', 'utf8');
  const body = source.slice(source.indexOf('function warmStyle() {'), source.indexOf('function warmStyleCode('));
  expect(body).toContain('controller?.postMessage({ type: `kingdown-keep-${boardStyle}` })');
  expect(source).toMatch(/idle\(\(\) => \{[^\n]*warmStyle\(\); \}\);/);
  expect(source).toContain("navigator.serviceWorker?.addEventListener('controllerchange', warmStyle)");
});

it('asks the offline worker for the Daily after the board, for a new worker too, and only for a player who has opened it', async () => {
  const source = readFileSync('src/interface/play/main.ts', 'utf8');
  const body = source.slice(source.indexOf('async function warmDaily() {'), source.indexOf('/** The board code of the shown style beyond'));
  const ask = async (opened: boolean, registration: object | undefined) => {
    const steps: string[] = [], workers = { controller: { postMessage: (m: { type: string }) => steps.push(m.type) }, getRegistration: async () => registration };
    const board = async () => { steps.push('board'); };
    await new Function('dailyOpened', 'navigator', 'boardCodeIn', 'boardAsked', 'orLater', 'firstBoard', `${body} return warmDaily();`)(() => opened, { serviceWorker: workers }, async () => { steps.push('code'); }, true, board, undefined);
    return steps;
  };
  expect(await ask(false, {})).toEqual([]);
  expect(await ask(true, {})).toEqual(['code', 'board', 'kingdown-keep-daily']);
  expect(await ask(true, { installing: {} })).toEqual(['code', 'board']);
  expect(await ask(true, undefined)).toEqual(['code', 'board']);
  expect(source).toMatch(/idle\(\(\) => \{[^\n]*warmDaily\(\)/);
  expect(source).toMatch(/addEventListener\('controllerchange', \(\) => void warmDaily\(\)/);
});

it('loads the Pixel figures and the papercraft board with the board code, and their picture sheet after it', () => {
  const source = readFileSync('src/interface/play/main.ts', 'utf8');
  const body = source.slice(source.indexOf('function warmStyleCode('), source.indexOf('function warmPixelSheet()'));
  for (const part of ["import('../../render/papercraft/PixelFigures')", "import('../../render/pixel/PixelBoard')", "import('../../render/papercraft/PapercraftView')"]) expect(body).toContain(part);
  expect(body).not.toContain('loadPixelArt'); // the sheet would share a slow line with the code
  expect(source).toContain("Promise.all([import('../board-api'), import('../../render/sfx'), warmStyleCode()])");
  expect(source).toContain('code.then(() => { warmPixelSheet(); return boardAsked ? firstBoard : undefined; })');
});

it('a game that opens from its invite takes the place of the invite, and a game from Home gets its own entry', () => {
  const handler = source.match(/open: (\(id, line\) => \{[\s\S]*?\n {6}\}),\n {6}playBot,/)![1];
  for (const [place, replace] of [['join', true], ['play', false]] as const) {
    const shell = { route: { place }, go: vi.fn() };
    runInNewContext(transformSync(file.pathname, `(${handler})('a')`).code, { shell, onlineGameNotice: undefined });
    expect(shell.go).toHaveBeenCalledExactlyOnceWith({ place: 'online', entry: 'a' }, true, replace);
  }
});

it('the waiting page keeps an open question on a poll, and draws again when its link changes', () => {
  const node = () => ({ append: vi.fn(), focus: vi.fn(), querySelector: () => ({ focus: vi.fn() }) });
  let link: string | undefined;
  const root = { replaceChildren: vi.fn(), querySelector: () => ({}) };
  const scope = {
    friendsOn: () => false,
    onlineActive: true, onlineState: undefined, onlineReconnecting: false, board: undefined, arrangement: undefined, arrangementGame: '', shownRevision: 0,
    arrival: undefined, people: { linkFor: () => link }, waitingAddress: undefined, waitingMessage: undefined, root, el: node, text: { home: 'Home' }, button: node, shell: {},
    takeOnlineNotice: () => '', onlineActions: node, safetyShown: () => false, automaticReady: vi.fn(), afterPages: undefined, personText: { offline: '' },
  };
  bind(['leaveArrival', 'receiveOnline'], scope);
  const receive = () => (scope as unknown as { receiveOnline(state: object): void }).receiveOnline(
    { phase: 'waiting', connection: 'online', view: { game_id: 'a', invite_id: 'new', status: 'waiting' } });
  receive(); receive();
  expect(root.replaceChildren).toHaveBeenCalledTimes(1);
  link = 'https://kingdown.test/#join=new';
  receive(); receive();
  expect(root.replaceChildren).toHaveBeenCalledTimes(2);
});

it('a second cancel asks about the saved one, and says when there is still no answer', async () => {
  let phase = 'waiting', offered!: { cancel(): Promise<boolean | 'pending'> };
  const controller = { state: () => ({ phase }), abort: vi.fn(async () => { phase = 'checking'; return false; }), check: vi.fn(async () => false) };
  const host = { controller, linkFor: () => undefined, replaceLink: vi.fn(), refresh: vi.fn(async () => {}) };
  const scope = { people: host, waitingMessage: undefined, el: () => ({ append: vi.fn() }), waitingActions: (_block: object, options: typeof offered) => { offered = options; } };
  bind(['onlineActions'], scope);
  (scope as unknown as { onlineActions(state: object): void }).onlineActions({ phase: 'waiting', connection: 'online', view: { game_id: 'a' } });
  expect(await offered.cancel()).toBe('pending');
  expect(await offered.cancel()).toBe('pending');
  expect(controller.abort).toHaveBeenCalledOnce(); expect(controller.check).toHaveBeenCalledOnce();
  controller.check.mockImplementation(async () => { phase = 'over'; return true; });
  expect(await offered.cancel()).toBe(true);
  expect(controller.abort).toHaveBeenCalledOnce(); expect(host.refresh).toHaveBeenCalledOnce();
});

it('gives the focus back to the Home button that opened the New game panel', () => {
  const list = source.match(/const controls = (\[[^\]]*\]);\n\s*const opener/)![1];
  for (const name of ['home-quick', 'home-friend']) expect(list).toContain(`'${name}'`);
});

it.each([
  { king: null, form: 'wide', gauntletActive: false },
  { king: { king: 'Spirit', power: 'Mercy' }, form: 'wide', gauntletActive: false },
  { king: null, form: 'compact', gauntletActive: true },
] as const)('names both checks opened by Flight with %j', ({ king, form, gauntletActive }) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [king, null], hands: [[], ['Flight']] });
  game.load(game.context.fromFen('4r1k1/5ppp/4b3/8/4K3/8/8/8 b - - 0 1'));
  expect(game.playLan(['Be6~d5'])).toBe(1);
  const scope = {
    scroll: undefined, game, draft: new DraftTurn(game), player: 0, form, shown: null, thinking: false, onlineActive: false,
    ended: false, arrangement: null, writer: { warning: '' }, quietLine: () => undefined, notice: '',
    selected: null, inspected: null, gauntletActive, gauntletRun: null, gauntletPrompt: null, puzzleCardRule: '',
    trySpotlight: null, choice: [], playingAction: null, spotlightIdle: () => false, screen: { dataset: {} },
    armedResource: () => null, saveBlocked: () => false, turnState: () => '', rivalName: () => 'Shadow King',
    controls: { help: { textContent: '' } }, line: (_kind: string, words: string) => words, gameWords: (s: string) => s,
    checkLines, hasPowerReply, replyCheck, replyEffect, rivalTurn, mercyCheck, mercyLimit, fresh: () => false, text,
  };
  bind(['readerModel'], scope);
  const { title, primary } = (scope as typeof scope & { readerModel(): { title: string; primary: string[] } }).readerModel();
  const words = [title, ...primary].join(' ');
  expect(words).toContain('Bishop on d5');
  expect(words).toContain('Rook on e8');
  if (king) expect(words).toContain('Mercy');
  if (gauntletActive) expect(title).toContain('Double check');
});

it.each([
  { form: 'tall', layout: 'portrait', online: false, state: 'Your turn.', said: true },
  { form: 'wide', layout: 'wide', online: false, state: 'Your turn.', said: true },
  { form: 'compact', layout: 'portrait', online: false, state: '', said: true },
  { form: 'compact', layout: 'wide', online: false, state: 'Your turn.', said: false },
  { form: 'tall', layout: 'portrait', online: true, state: 'Your turn.', said: false },
])('says what the card of the rival did under "Your turn." with %j', ({ form, layout, online, state, said }) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null], hands: [[], ['IceWall']] });
  game.load(game.context.fromFen('2b3k1/3r1ppp/8/3p1n2/4Q3/8/6PP/R4B1K b - - 0 1'));
  expect(game.playLan(['!W:d5', 'd5-d4'])).toBe(2);
  const scope = {
    scroll: undefined, game, draft: new DraftTurn(game), player: 0, form, shown: null, thinking: false, onlineActive: online,
    ended: false, arrangement: null, writer: { warning: '' }, quietLine: () => undefined, notice: '',
    selected: null, inspected: null, gauntletActive: false, gauntletRun: null, gauntletPrompt: null, puzzleCardRule: '',
    trySpotlight: null, choice: [], playingAction: null, spotlightIdle: () => false, screen: { dataset: { layout } },
    armedResource: () => null, saveBlocked: () => false, turnState: () => 'Your turn.', rivalName: () => 'Shadow King',
    controls: { help: { textContent: '' } }, line: (_kind: string, words: string) => words, gameWords: (s: string) => s,
    checkLines, hasPowerReply, replyCheck, replyEffect, rivalTurn, mercyCheck, mercyLimit, fresh: () => false, text,
  };
  bind(['readerModel'], scope);
  const model = (scope as typeof scope & { readerModel(): { state: string; secondary: string[] } }).readerModel();
  expect(model.state).toBe(state);
  expect(model.secondary).toEqual(said ? ['Ice Wall: you cannot capture the Pawn on d4 now.'] : []);
});

it('only a key press on End turn holds back the next hit on the board: a finger may touch the piece at once', () => {
  expect(source).toContain("const key = turnFocus.matches(':focus-visible');\n    focusBoard(); if (key) hitAgain(cursor);");
  expect(source).toContain('const hitAgain = (square: number) => hits(square + 64 * game.history.length) && !(draft.open && draft.length > 0 && selected == null);');
});
it('names a designed piece that gives check by its own name', () => {
  const design = parseRule('design=' + designCode({ ...fromPreset(PRESETS.find(p => p.key === 'rook')!), name: 'Old Ward', letter: 'Y' })).design;
  const game = new Game('RNBQKBNR', { ...DEFAULT_RULES, kings: [null, null], design });
  game.load(game.context.fromFen('4t2k/8/8/8/8/8/5b2/4K3 w - - 0 1'));
  expect(replyCheck(game.context, game.pos)).toBe('Double check from the Bishop on f2 and the Old Ward on e8.');
});

describe('a tap on an enemy with a piece selected', () => {
  function tapOn(fen: string, rules: object, selected: number, square: number, armed?: string) {
    const game = new Game('RNBQKBNR', { ...DEFAULT_RULES, hands: [[], []], ...rules });
    game.load(game.context.fromFen(fen));
    const scope = {
      game, draft: new DraftTurn(game), player: 0, selected, inspected: null, thinking: false, ended: false, playingAction: null,
      gauntletPrompt: null, fault: null, saveBlocked: () => false, coach: null, skipBoard() {}, endSeal() {},
      cells: Array.from({ length: 64 }, () => ({ classList: { toggle() {} } })), arrangement: null, lastActions: [], notice: '',
      onlineGameNotice: undefined, shown: null, armedResource: () => null, gameHelp: { close() {}, showRefusal() {} }, reading: 'normal',
      choice: [], clearChoice() {}, arena: { target() {}, tap: () => false }, text, ...reasons, lockedLine: () => undefined, stagedLine: () => undefined,
      refuse: vi.fn(), sideText: {}, learningEntry: () => ({ short: 'Its rule.' }), typeOf, colorOf, S, isDirect, sqName, PLAIN_KINGS,
      afterStage: vi.fn(), showChoice: vi.fn(), stage: vi.fn(), refusalForTap: () => 'Not there.', trySpotlight: null, gauntletRun: null,
      cue() {}, freezeArmed: () => false, swapInRow: () => false, update() {}, helpAvoid: () => [], enemyRule: (_c: unknown, _p: unknown, _s: number, short: string) => short,
      onlineActive: false, announce: vi.fn(), nameOf: () => 'Enemy', hitAgain: () => false, whereLine: () => '',
    };
    if (armed) scope.draft.arm(armed);
    bind(['tap'], scope);
    (scope as typeof scope & { tap(square: number): void }).tap(square);
    return scope;
  }
  const ogre = { ...POWERS_BALANCED, hands: [[], []], kings: [{ king: 'Shadow', power: 'Darkness' }, { king: 'Spirit', power: 'Mercy' }] };
  const pinned = '4r3/8/3k4/3n4/4O3/8/8/4K3 w - - 0 2', e4 = parseSq('e4');

  it('says why a pinned Ogre cannot push the sheltered Knight', () => {
    const page = tapOn(pinned, ogre, e4, parseSq('d5'));
    expect(page.refuse).toHaveBeenCalledWith('Choose a move that keeps your King safe.', parseSq('d5'), expect.objectContaining({ code: 'in-check' }));
    expect(page.announce).not.toHaveBeenCalled();
  });

  it.each([
    ['not a target of the pinned Ogre', pinned, ogre, e4, 'e8'],
    ['not a target while the king is in check', '4r2k/n7/8/7n/8/8/R7/4K3 w - - 0 1', {}, parseSq('a2'), 'h5'],
  ] as const)('still inspects an enemy that is %s', (_label, fen, rules, from, at) => {
    const page = tapOn(fen, rules, from, parseSq(at));
    expect(page.refuse).not.toHaveBeenCalled();
    expect(page.inspected).toBe(parseSq(at));
    expect(page.announce).toHaveBeenCalledWith(expect.stringMatching(/^Enemy /));
  });

  it('says why a piece cannot capture an enemy while that leaves its king in check', () => {
    const page = tapOn('4r2k/n7/8/7n/8/8/R7/4K3 w - - 0 1', {}, parseSq('a2'), parseSq('a7'));
    expect(page.refuse).toHaveBeenCalledWith('Choose a move that keeps your King safe.', parseSq('a7'), expect.objectContaining({ code: 'in-check' }));
  });

  it('keeps the chosen piece on a second press while a card is up, and drops it without a card', () => {
    const hands = { ...POWERS_BALANCED, hands: [['Flight'], []] }, a1 = parseSq('a1'), fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
    expect(tapOn(fen, hands, a1, a1, 'flight').selected).toBe(a1);
    expect(tapOn(fen, hands, a1, a1).selected).toBeNull();
  });
});

describe('five presses on your own piece', () => {
  /** The real press code with the real rule for a second hit and the real count of the jokes, on a clock of its own. */
  function board(fen: string, { selected = null as number | null, thinking = false } = {}) {
    const game = new Game('RNBQKBNR', { ...DEFAULT_RULES, hands: [[], []] });
    game.load(game.context.fromFen(fen));
    const draft = new DraftTurn(game), book = new Greetings(), said: string[] = [], start = game.pos;
    let now = 0;
    const hits = hitTwice(() => now);
    const scope = {
      game, draft, player: 0, selected, inspected: selected, thinking, ended: false, playingAction: null,
      gauntletPrompt: null, fault: null, saveBlocked: () => false, coach: null, skipBoard() {}, endSeal() {},
      cells: Array.from({ length: 64 }, () => ({ classList: { toggle() {} } })), arrangement: null, lastActions: [], notice: '',
      onlineGameNotice: undefined, shown: null, armedResource: () => null, gameHelp: { close() {}, showRefusal() {} }, reading: 'normal',
      choice: [], clearChoice() {}, text, ...reasons, lockedLine: () => undefined, stagedLine: () => undefined,
      arena: { target: (square: number) => book.change(square), tap: (square: number) => book.tap(square, 'rook', now, line => { said.push(line.slice(5)); return true; }) },
      refuse: vi.fn(), sideText: {}, learningEntry: () => ({ short: 'Its rule.' }), typeOf, colorOf, S, isDirect, sqName, PLAIN_KINGS,
      afterStage: vi.fn(), showChoice: vi.fn(), stage: vi.fn((move: Parameters<typeof draft.stage>[0]) => draft.stage(move)), refusalForTap: () => 'Not there.', trySpotlight: null, gauntletRun: null,
      cue() {}, freezeArmed: () => false, swapInRow: () => false, update() {}, helpAvoid: () => [], enemyRule: (_c: unknown, _p: unknown, _s: number, short: string) => short,
      onlineActive: false, announce: vi.fn(), nameOf: () => 'Piece', whereLine: () => '', hitAgain: (square: number) => hits(square + 64 * game.history.length),
    };
    bind(['tap'], scope);
    const press = (at: string, gap: number, times = 5, deliberate = true) => {
      for (let i = 0; i < times; i++) { now += gap; (scope as typeof scope & { tap(square: number, deliberate?: boolean): void }).tap(parseSq(at), deliberate); }
    };
    const still = () => { expect(draft.length).toBe(0); expect(draft.position).toEqual(start); expect(game.history).toHaveLength(0); for (const act of [scope.stage, scope.showChoice, scope.afterStage]) expect(act).not.toHaveBeenCalled(); };
    return { scope, draft, said, press, still };
  }
  const quiet = '4k3/8/8/8/8/8/PPP5/RN2K3 w - - 0 1';

  it.each([60, 120, 300, 400])('brings the joke and never a move with %i ms between the presses', gap => {
    const page = board(quiet);
    page.press('a1', gap);
    expect(page.said).toEqual(['tap-1', 'poke-1']);
    page.still();
  });

  it('keeps the piece chosen through quick presses', () => {
    const page = board(quiet);
    page.press('b1', 100);
    expect(page.scope.selected).toBe(parseSq('b1'));
    page.still();
  });

  it('makes no move when another piece of yours was chosen first', () => {
    const page = board(quiet, { selected: parseSq('a1') });
    page.press('b1', 100);
    expect(page.scope.selected).toBe(parseSq('b1'));
    page.still();
  });

  it('adds nothing to a move that the first press made', () => {
    const page = board(quiet, { selected: parseSq('a2') });
    page.press('a3', 100);
    expect(page.scope.stage).toHaveBeenCalledOnce();
    expect(page.draft.length).toBe(1);
    expect(page.said).toEqual([]);
  });

  it.each([
    ['an enemy', 'e8', {}, true],
    ['an empty square', 'd5', {}, true],
    ['your piece while the other side thinks', 'a1', { thinking: true }, true],
    ['the end of a drag', 'a1', {}, false],
  ] as const)('says nothing for five quick hits on %s', (_label, at, state, deliberate) => {
    const page = board(quiet, state);
    page.press(at, 100, 5, deliberate);
    expect(page.said).toEqual([]);
    page.still();
  });
});

it('puts the raised card down when another card is pressed, also a locked one', () => {
  const noop = () => {}, game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Flight', 'Salvation'], []] });
  const draft = new DraftTurn(game);
  const res = (key: string, card: number) => ({ name: key, key, side: 0, card, subject: { kind: 'card', id: key }, control: { dataset: {} }, short: '' });
  const flight = res('flight', 0), salvation = res('salvation', 1);
  const scope = {
    playCardLift: vi.fn(() => true),
    draft, player: 0, cpu: () => 1, selected: null, inspected: null, shown: null as unknown, reading: 'normal', notice: '', gameHelp: null, arrangement: null, ended: false, onlineActive: false,
    thinking: false, fault: null, resources: [], game, colorOf, isDirect, text, readingText, opponentLines: {}, saveBlocked: () => false, armedResource: () => draft.armed ? flight : null, refusalReason: reasons.refusalReason, cardCondition: () => 'You have not lost a piece yet.',
    lockedLine: () => undefined, readHints: () => new Set(['x']), subjectKey: () => 'x', paperSkin: { playFlap: noop }, armedCost: () => '', armedStep: () => '', cancelLine: () => '',
    skipBoard: noop, clearChoice: noop, update: noop, announce: vi.fn(), cue: noop, pulse: noop, later: noop, shake: noop, stepLine: noop, markHintSeen: noop, whereLine: () => '',
  };
  bind(['pressResource', 'keepChosen', 'joinSentences'], scope);
  const press = (scope as typeof scope & { pressResource(r: typeof flight): void }).pressResource;
  press(flight); expect(draft.armed).toBe('flight');
  press(salvation);
  expect(scope.playCardLift).toHaveBeenCalledOnce();
  expect([draft.armed, scope.shown, scope.notice]).toEqual([null, salvation, 'You have not lost a piece yet.']);
  expect(scope.announce).toHaveBeenLastCalledWith(expect.not.stringContaining('still armed'));
});

it.each([
  ['Freeze', 'freeze', 'You can still move. Choose an enemy piece. Choose '],
  ['Control', 'control', 'Choose one of your pieces. Choose the piece on '],
] as const)('says the chosen card %s in whole sentences, and what it costs one time only', (id, key, words) => {
  const noop = () => {}, game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [[id], []] }), draft = new DraftTurn(game), announce = vi.fn();
  const card = { name: id, key, side: 0, card: 0, subject: { kind: 'card', id }, control: { dataset: {} }, short: cardLine(id), hint: undefined };
  const scope = {
    draft, player: 0, cpu: () => 1, selected: null, inspected: null, shown: null, reading: 'normal', notice: '', gameHelp: null, arrangement: null, ended: false, onlineActive: false,
    thinking: false, fault: null, resources: [], game, colorOf, isDirect, text, readingText, opponentLines: {}, saveBlocked: () => false, armedResource: () => draft.armed ? card : null, refusalReason: () => null, cardCondition,
    lockedLine: () => undefined, stagedLine: () => undefined, readHints: () => new Set(['x']), subjectKey: () => 'x', paperSkin: { playFlap: noop }, armedCost, armedStep, whereLine, cancelLine: () => '',
    skipBoard: noop, clearChoice: noop, update: noop, announce, playCardLift: noop, cue: noop, pulse: noop, later: noop, shake: noop, stepLine: noop, markHintSeen: noop, freezeArmed: () => false,
  };
  bind(['pressResource', 'keepChosen', 'joinSentences'], scope);
  (scope as typeof scope & { pressResource(r: typeof card): void }).pressResource(card);
  expect(draft.armed).toBe(key);
  const said = announce.mock.lastCall![0] as string;
  expect(said).toContain(words);
  expect(said).not.toMatch(/\.\.|Free \+|(You can still move).*\1/);
});

it('takes "No move now" away after two seconds, counted from the last press, and leaves a newer line alone', () => {
  vi.useFakeTimers();
  try {
    for (const [reduced, ms] of [[false, 2000], [true, 4000]] as const) {
      const scope = { notice: '', boardNotice: '', noMoveTimer: undefined, REDUCED_MESSAGE_MS: 4000, setTimeout, clearTimeout, reducedMotion: () => reduced, freezeArmed: () => true, cue() {}, cells: [], update() {}, gameHelp: { showRefusal: () => false, close() {} }, announce() {} };
      bind(['refuse'], scope);
      const refuse = (scope as typeof scope & { refuse(message: string): void }).refuse;
      refuse('No move now'); vi.advanceTimersByTime(ms - 500); expect(scope.notice).toBe('No move now');
      // A second press gives its line the whole time again.
      refuse('No move now'); vi.advanceTimersByTime(ms - 1); expect(scope.notice).toBe('No move now');
      vi.advanceTimersByTime(1); expect(scope.notice).toBe('');
      refuse('No move now'); refuse(text.staged); vi.advanceTimersByTime(9000); expect(scope.notice).toBe(text.staged);
    }
  } finally { vi.useRealTimers(); }
});

it('names the button of the match in the line for a waiting move', () => {
  const made = declarations.find(node => node.type === 'VariableDeclaration' && (node.declarations[0].id as { name?: string }).name === 'stagedLine')!;
  const line = (onlineActive: boolean) => { const scope = { onlineActive, text, out: undefined as unknown }; runInNewContext(transformSync(file.pathname, source.slice(made.start, made.end).replace('const stagedLine =', 'out =')).code, scope); return (scope.out as () => string)(); };
  expect([line(false), line(true)]).toEqual(['Your move is ready. Tap End turn, or Undo to change it.', 'Your move is ready. Tap Send turn, or Undo to change it.']);
});

it('names the squares of the old moment that the board shows, and says its move', () => {
  const spoken: string[] = [];
  const cell = () => { const a = new Map([['aria-description', 'Possible result.']]); return { a, getAttribute: (k: string) => a.get(k) ?? null, setAttribute: (k: string, v: string) => { a.set(k, v); }, removeAttribute: (k: string) => { a.delete(k); } }; };
  const cells = [cell(), cell()], scope = {
    cells, screen: {}, showHands: vi.fn(), matchScroll: (_screen: unknown, host: object) => host, said, scrollTurns: () => [{ step: 7, who: 'You', words: 'Pawn to e4', check: 'check' }], announce: (line: string) => { spoken.push(line); }, lookReady: null, recording: () => ({ frame: (step: number) => ({ position: { board: [step, 0], used: [2, 5] } }) }),
    game: {}, gameHelp: null, pointNote: null, pulse() {}, board: { select() {}, setPosition() {}, mark() {} }, mergeMarks() {}, stateMarks() {}, resultMarks() {}, holes() {}, squareLabel: (pos: { board: number[] }, square: number) => `${square}: ${pos.board[square]}`,
  };
  bind(['makeScroll', 'nameSquares'], scope);
  (scope as unknown as { makeScroll(): { show(step: number): void } }).makeScroll().show(7);
  expect(scope.showHands).toHaveBeenCalledWith({ board: [7, 0], used: [2, 5] });
  expect(cells.map(({ a }) => [a.get('aria-label'), a.has('aria-description')])).toEqual([['0: 7', false], ['1: 0', false]]);
  expect(spoken).toEqual(['You: Pawn to e4, check. You are looking back.']);
  // The match names its own squares again only when the board shows it.
  expect(source).toMatch(/scroll\?\.update\(\);\n  if \(!scroll\?\.looking\) nameSquares\(pos\);/);
});

it('takes both scrolls back with the board while "Look back" goes through a match that ended', () => {
  const steps = [6, 4, 2].map(step => ({ step })), scope = { matchScroll: (_screen: unknown, host: object) => host, screen: {}, scrollTurns: () => steps, lookReady: null, reviewing: undefined as number | undefined };
  bind(['makeScroll'], scope);
  const { turns } = (scope as unknown as { makeScroll(): { turns(): { step: number }[] } }).makeScroll(), at = (step?: number) => { scope.reviewing = step; return turns().map(turn => turn.step); };
  expect([at(), at(5), at(4), at(0)]).toEqual([[6, 4, 2], [4, 2], [4, 2], []]);
  // The review tells each stop, and its end brings the match back.
  const review = readFileSync('src/interface/play/match-replay.ts', 'utf8');
  expect(review).toContain('index = current.step; o.step?.(index);'); expect(review).toContain('closed = true; revision++; o.step?.(length);');
});

it('says "First turn free" only while the match goes on', () => {
  const cap = { textContent: '' }, time = { textContent: '' };
  const clock = { leftAt: () => 30000, eachTurn: false, lowMs: 5000, started: false, running: false, first: () => clock };
  const scope = { clock, clockNode: { dataset: {} as Record<string, string>, querySelector: (s: string) => s.endsWith('cap') ? cap : time }, clockFace: () => '30', gameHelp: null, ended: false, text, performance };
  bind(['paintClock'], scope);
  const paint = (scope as typeof scope & { paintClock(): void }).paintClock;
  paint(); expect([scope.clockNode.dataset.free, cap.textContent]).toEqual(['true', text.clockFree]);
  scope.ended = true; paint(); expect([scope.clockNode.dataset.free, cap.textContent === text.clockFree]).toEqual(['false', false]);
});

it('draws the letter when the picture of a figure cannot load', () => {
  const made = declarations.find(node => node.type === 'VariableDeclaration' && (node.declarations[0].id as { name?: string }).name === 'image')!;
  const img = { src: '', alt: 'x', fail: undefined as (() => void) | undefined, addEventListener(_type: string, run: () => void) { this.fail = run; } };
  const scope = { el: () => img, pieceArt: (id: string) => `/ui/pixel/${id}.webp`, nameOf: () => 'Pawn', kingFile: () => 'king', symbol: () => 'data:letter', typeOf, colorOf, K: 6, out: undefined as unknown };
  runInNewContext(transformSync(file.pathname, source.slice(made.start, made.end).replace('const image =', 'out =')).code, scope);
  (scope.out as (code: number, figure: boolean) => unknown)(1, true);
  expect(img.src).toMatch(/^\/ui\/pixel\/pawn-/); img.fail!(); expect(img.src).toBe('data:letter');
});

it('says in the clip of Mercy whose pieces are safe beside the King', () => {
  expect(clipsOf({ id: 'power/Mercy', name: 'Mercy' })[0][2]).toBe('Only pawns can capture your pieces next to him.');
  // "Your" pieces only: any of your pieces can capture an enemy piece that stands beside your King.
  const captures = (fen: string) => { const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [[], []], mercyAura: true, mercyAuraPawnsTake: true, kings: [{ king: 'Spirit', power: 'Mercy' }, null] }); game.load(game.context.fromFen(fen)); return game.legal.flatMap(move => move.captures.map(at => `${sqName(move.from)}x${sqName(at)}`)); };
  expect(captures('4k3/8/8/8/8/8/3n4/1N2K2Q w - - 0 5')).toContain('b1xd2');
  expect(captures('4k3/8/8/8/8/1n6/2pN4/4K3 b - - 0 5').filter(line => line.endsWith('d2'))).toEqual([]);
  expect(captures('4k3/8/8/8/8/2p5/3N4/4K3 b - - 0 5')).toContain('c3xd2');
});

it('lets a moved piece be carried on, but no card, no power and no open turn', () => {
  const waiting = (move: object, over: object = {}) => {
    const scope = { draft: { length: 1, canFinish: true, open: false, chain: false, armed: null, steps: [{ move }], ...over }, armKey };
    bind(['waitingMove'], scope); return (scope as typeof scope & { waitingMove(square: number): object | undefined }).waitingMove(20);
  };
  const plain = { from: 12, to: 20, captures: [] };
  expect(waiting(plain)).toBe(plain);
  expect(waiting({ ...plain, to: 28 })).toBeUndefined(); // another piece
  expect(waiting({ ...plain, via: 'freeze' })).toBeUndefined(); // a card made this move
  for (const over of [{ length: 2 }, { canFinish: false }, { open: true }, { chain: true }, { armed: 'freeze' }]) expect(waiting(plain, over)).toBeUndefined();
});

const CALM = { phase: 'their-move', connection: 'online', draw: 'none', opponent: { handle: 'Dana' } }, MINE = { ...CALM, phase: 'your-move' };
/** The two places of a turn's words: your scroll (says) and the foot (foot). `words`: what the reader holds; `buttons`: the buttons of a notice. */
interface Place { net?: object; words?: string; buttons?: number; staged?: boolean; ends?: boolean; armed?: boolean; past?: boolean; ended?: boolean; blocked?: boolean; thinking?: boolean; danger?: boolean; next?: boolean; list?: boolean; theirs?: boolean; low?: boolean; lost?: boolean }
function placed(at: Place) {
  const screen = { dataset: {} as Record<string, string>, loss: false, retry: false, style: { getPropertyValue: () => at.low ? '30px' : '48px' }, toggleAttribute(name: string, on: boolean) { if (name === 'data-loss') screen.loss = on; if (name === 'data-retry') screen.retry = on; }, hasAttribute: (name: string) => name === 'data-next' && !!at.next }, footLine = { textContent: '', hidden: false };
  const block = at.buttons === undefined ? null : { querySelectorAll: () => ({ length: at.buttons }) };
  const card = { name: 'Freeze', subject: { kind: 'card', id: 'Freeze' } }, retry = { hidden: true };
  const scope = { retry, game: {}, battleLost: () => !!at.lost, scroll: { looking: !!at.past, open: !!at.list }, gauntletPrompt: null, onTable: () => true, screen, footLine, reader: {}, fitWords() {}, shown: at.theirs ? { side: 1 } : null, foot, danger: at.danger ? {} : null,
    detail: { textContent: at.words ?? '', querySelector: () => block }, ended: !!at.ended, choice: [], arrangement: undefined, fault: null, saveBlocked: () => !!at.blocked, thinking: at.thinking ?? (at.net as { phase?: string } | undefined)?.phase === 'their-move',
    draft: { length: at.staged ? 1 : 0, canFinish: at.ends ?? true, armed: at.armed ? 'freeze' : null, armedMoves: [], now: {} }, selected: null, player: 0, armedResource: () => at.armed ? card : null, targetCue: () => 'Freeze which piece?', armedStep: () => 'Choose an enemy piece.', turnClock: { hidden: true },
    onlineActive: !!at.net, onlineState: at.net, people: undefined, rivalName: () => 'Shadow King' };
  bind(['placeWords', 'placeTableWords', 'footWords', 'foeHigh'], scope);
  (scope as unknown as { placeWords(): void }).placeWords();
  return { says: screen.dataset.says, words: screen.dataset.words, notice: screen.dataset.notice, foot: footLine.hidden ? '' : footLine.textContent, loss: screen.loss, retry: !retry.hidden && screen.retry };
}
it.each<[string, Place, object]>([
  ['at rest your scroll keeps your last move', {}, { says: 'scroll', foot: 'Your turn', retry: false }],
  ['a lost battle has Try again beside your turn', { lost: true }, { says: 'scroll', foot: 'Your turn', retry: true }],
  ['a lost battle while your move waits: End turn has that place', { lost: true, words: 'Pawn to e4', staged: true }, { foot: '', retry: false }],
  ['a lost battle while he thinks', { lost: true, thinking: true }, { foot: 'Shadow King’s turn', retry: false }],
  ['a lost battle with the list of moves open', { lost: true, list: true }, { foot: 'Tap a move', retry: false }],
  ['the end of a lost battle', { lost: true, ended: true, words: 'You lose' }, { foot: '', retry: false }],
  ['the rival thinks', { thinking: true }, { says: 'scroll', foot: 'Shadow King’s turn' }],
  ['a chosen piece', { words: 'Archer Shoots 2 squares away.' }, { says: 'words', foot: 'Your turn' }],
  ['his cards or his power', { words: 'Their cards Freeze, Burn.', theirs: true }, { says: 'theirs', foot: 'Your turn' }],
  ['his cards in a very low window', { words: 'Their cards Freeze, Burn.', theirs: true, low: true }, { says: 'words', foot: 'Your turn' }],
  ['a chosen card', { words: 'Freeze Stops a piece.', armed: true }, { says: 'words', words: 'end', foot: 'Choose an enemy piece.' }],
  ['a move that waits', { words: 'Pawn to e4', staged: true }, { says: 'words', words: 'none', foot: '' }],
  ['a move that loses a piece', { words: 'Knight to e5 Their Bishop can capture it here.', staged: true, danger: true }, { says: 'words', foot: '', loss: true }],
  ['a Beast that must go on', { words: 'Beast', staged: true, ends: false }, { says: 'words', words: 'end', foot: '' }],
  ['a look at the past', { past: true, words: 'Freeze' }, { says: 'scroll', foot: '' }],
  ['a save that another tab changed', { blocked: true, words: 'Another tab' }, { words: 'whole', foot: '' }],
  ['the end', { ended: true, words: 'You win' }, { words: 'wait', foot: '' }],
  ['a friend thinks', { net: CALM }, { says: 'scroll', foot: 'Dana’s turn' }],
  ['a friend thinks, and another game waits', { net: CALM, next: true }, { says: 'scroll', foot: '' }],
  ['the list of moves is open', { list: true, words: 'Archer' }, { says: 'scroll', foot: 'Tap a move' }],
  ['a friend offers a draw, and you open the list first', { net: MINE, list: true, buttons: 2, words: 'Dana offers a draw.' }, { says: 'scroll', foot: 'Tap a move' }],
  ['a friend without a name', { net: { ...CALM, opponent: undefined } }, { foot: 'Your opponent’s turn' }],
  ['a friend thinks, and you are offline', { net: { ...CALM, connection: 'offline' }, words: 'You are offline.' }, { says: 'words', foot: 'Dana’s turn' }],
  ['your turn against a friend', { net: MINE }, { says: 'scroll', foot: 'Your turn' }],
  ['a draw offer', { net: { ...MINE, draw: 'theirs' }, words: 'Your opponent offers a draw.', buttons: 2 }, { says: 'words', foot: '', notice: '2' }],
  ['a draw offer under a move that waits', { net: { ...MINE, phase: 'staged', draw: 'theirs' }, words: 'Pawn to e4 They offer a draw. Undo your move to accept.', staged: true }, { says: 'words', foot: '', notice: '0' }],
  ['his time is over', { net: { ...CALM, claim: 'win' }, words: 'Their time is up. Claim your win.', buttons: 1 }, { says: 'words', foot: '', notice: '1' }],
  ['your turn goes out', { net: { ...CALM, phase: 'sending' }, words: 'Sending your turn…', buttons: 0, thinking: true }, { says: 'words', foot: '', notice: '0' }],
  ['your turn is not confirmed', { net: { ...CALM, phase: 'checking' }, words: 'Checking your turn… Turn saved on this device.', buttons: 2, thinking: true }, { says: 'words', foot: '', notice: '2' }],
  ['you are signed out', { net: { ...MINE, connection: 'auth' }, words: 'Sign in to send your turn.', buttons: 1 }, { says: 'words', foot: '', notice: '1' }],
])('one place speaks at a time: %s', (_, at, place) => { expect(placed(at)).toMatchObject(place); });

it('says in a match with a person whose turn it is, that you are offline and that your draw offer went out', () => {
  const says = (state?: object) => {
    const scope = { onlineActive: !!state, onlineState: state, people: undefined, personTurn, scroll: {}, ended: false, thinking: !state, rivalName: () => 'Shadow King', choice: [], draft: [], gauntletPrompt: null, hand: () => false, declinedByMove: () => false };
    bind(['turnState'], scope);
    return (scope as unknown as { turnState(mine: boolean, code: number): string }).turnState(false, 0);
  };
  expect(says(CALM)).toBe('Your opponent’s turn.'); // the foot says it with the name
  expect(says({ ...CALM, phase: 'your-move' })).toBe('Your turn');
  expect(says({ ...CALM, phase: 'your-move', connection: 'offline' })).toBe('You are offline.');
  expect(says({ ...CALM, phase: 'staged', connection: 'offline' })).toBe('You are offline. This turn is not sent yet.');
  expect(says({ ...CALM, phase: 'your-move', draw: 'mine' })).toBe('Draw offer sent. You can still move.');
  expect(says()).toBe('Shadow King’s turn');
});

it('shows Ready while you arrange your first row, with the words over it', () => {
  const nothing = () => {}, screen = { dataset: {} as Record<string, string>, querySelector: () => ({ setAttribute: nothing }), querySelectorAll: () => [] };
  const scope = { arrangement: { faults: [], canReady: true, position: nothing }, arrangementWaiting: () => false, arrangementLocked: () => false, thinking: true, arrangeText: {}, text: {}, notice: '', fault: null, reading: 'normal', saveBlocked: () => false,
    controls: { finish: { querySelector: () => ({}) }, update: nothing, element: {} }, screen, cells: [], game: {}, board: undefined, rewindAction: nothing, renderReader: nothing, renderHistory: nothing, placeFloating: nothing, drawMarks: nothing };
  bind(['updateArrangement'], scope);
  (scope as unknown as { updateArrangement(): void }).updateArrangement();
  expect(screen.dataset).toMatchObject({ state: 'arrange', tray: 'seal', words: 'note' });
  // Home and Undo share one place: without it Home filled the whole height of the window.
  expect(readFileSync(new URL('./oak/bottom.css', import.meta.url), 'utf8')).toMatch(/&:is\(\.play-step-back, \.play-wait-home\) \{ inset: auto; left: var\(--t-undo-x\)/);
});

it('lets you look back while the other player thinks, not while a Bot thinks', () => {
  const ready = source.match(/const lookReady = \(\) => ([^\n]*);/)![1];
  const scope = { board: {}, thinking: true, screen: { hasAttribute: () => true }, playingAction: null, choice: [], fault: null, arrangement: undefined, draft: {}, boardReplay: {}, saveBlocked: () => false, gameDialog: undefined, ended: false };
  expect(runInNewContext(ready, scope)).toBe(true);
  expect(runInNewContext(ready, { ...scope, screen: { hasAttribute: () => false } })).toBe(false);
  expect(runInNewContext(ready, { ...scope, playingAction: {} })).toBe(false);
});

it('requests just the figures on the playable board, once each, after the board settles', async () => {
  const board = readFileSync(new URL('../../render/papercraft/PixelFigures.ts', import.meta.url), 'utf8');
  const start = board.indexOf('  private enliven()'), end = board.indexOf('\n  }', start);
  const body = board.slice(start, end + 4).replace('private enliven', 'function enliven').replace("import('./PixelCast')", 'load()');
  const warm = async (order: string, reducedMotion = false, gone = false) => {
    const asked: string[] = [], game = new Game(order);
    const figures = [...game.pos.board].filter(Boolean).map(code => ({ castName: pieces[typeOf(code)].name.toLowerCase() }));
    const load = async () => ({ paintEarly: (name: string) => asked.push(name), PixelCast: class { add() {} } });
    runInNewContext(transformSync(file.pathname, body + '\nenliven.call(view);').code,
      { living: true, load, view: { gone, figures, scene: { reducedMotion } } });
    await new Promise(resolve => setTimeout(resolve));
    return asked;
  };
  expect(source).not.toContain('paintEarly(');
  expect(board).toContain('this.settled.then(() => this.enliven())');
  const saved = await warm('RNBQKBNR');
  expect(saved).toContain('queen');
  expect(saved).toContain('pawn');
  expect(new Set(saved).size).toBe(saved.length);
  expect(await warm('RNBAKBNR')).not.toContain('queen');
  expect(await warm('RNBQKBNR', true)).toEqual([]);
  expect(await warm('RNBQKBNR', false, true)).toEqual([]);
});

it('leaves the handover to the sheath without a pass or return chime', () => {
  const cue = vi.fn(), handOver = vi.fn(), node = { isConnected: true, dataset: {} };
  const scope = {
    cue, drama: { handOver }, game: {}, onlineActive: false, gauntletActive: false, trySpotlight: null,
    scroll: { foe: node }, controls: { finish: node }, seatRings: [node, node], endSeal() {}, pulse() {},
    seal() {}, sealing: [], SEAL_MS: 60, tween() {}, edgeLight() {}, at() {}, onFrame() {}, Spring: class {},
    later: (_ms: number, run: () => void) => run(),
    streak: (from: unknown, to: unknown, options: { onArrive(): void }) => { void from; void to; options.onArrive(); },
  };
  bind(['passTurn'], scope);
  const { passTurn } = scope as typeof scope & { passTurn(out: boolean, sealed?: boolean): void };
  passTurn(true, true);
  passTurn(false);
  passTurn(true);
  expect(handOver.mock.calls.map(([out]) => out)).toEqual([true, false, true]);
  expect(cue).not.toHaveBeenCalled();
});

it('separates a friend who must reopen the match from a lost connection or our own pending confirmation', () => {
  const ctx = {} as { setupHeadline: (state: object, ms: number) => string };
  bind(['setupHeadline'], ctx);
  const name = (seat: number, ready: boolean[], connection = 'online', age = 30_000) =>
    ctx.setupHeadline({ view: { seat, ready }, connection }, age);
  expect(name(0, [true, false], 'online', 5000)).toBe('Getting the match ready');
  expect(name(0, [true, false])).toBe('Waiting for your friend');
  expect(name(1, [false, false])).toBe('Waiting for your friend');
  expect(name(0, [false, false])).toBe('Getting the match ready');
  expect(name(1, [true, false])).toBe('Getting the match ready');
  expect(name(1, [true, true])).toBe('Getting the match ready');
  expect(name(0, [true, false], 'offline')).toBe('You’re offline');
  expect(name(0, [true, false], 'down')).toBe('Can’t reach the match');
  expect(name(1, [true, false], 'auth')).toBe('Sign in to continue');
});
