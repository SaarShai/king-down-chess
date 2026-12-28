import { mulberry32 } from '../../sim/rng';
import { expect, it } from 'vitest';
import { armyTypes, randomKing, rollBotKing, cardLocked, selectCard, selectPiece, onlinePanelOptions, singleKinds, DOUBLE_KINDS, changeDraft, createDraft, dealArmy, kingChoices, mvpOptions, mvpPanel, poolLetters, poolLocked, levelKey, readPanel, restorePanel, shownKing, readOptions, rulesFor, startOf, DEFAULT_OPTIONS, FAIR_BAND_CARDS, gauntletEnabled, customSetupEnabled, firstArmy, quickDraft, type Choices } from './new-game';
import { FIRST_DEAL, firstDeal, isFirstDeal, noteFilm } from '../../first-deal';
import { gameType } from './saved';
import { DEAL_CARDS } from '../../match/setup';
import { A, G, K, M, N, O, P, R, colorOf } from '../../rules/engine';
import type { CardName } from '../../rules/rules';

const seq = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };
const choices = (over: Partial<Choices> = {}): Choices => ({ setup: 'both', level: 'casual', sideChoice: 'light', ...over });
const sameStart = (a: { pos: { board: ArrayLike<number> } }, b: { pos: { board: ArrayLike<number> } }) => expect(Array.from(a.pos.board)).toEqual(Array.from(b.pos.board));

it('launch decision 26: the previewed deal is the started deal', () => {
  for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) for (const sideChoice of ['light', 'dark', 'random'] as const) {
    const draft = createDraft(choices({ setup, sideChoice }));
    const live = startOf(draft);
    expect(live).not.toBe(draft.game);
    sameStart(live, draft.game);
    expect(live.backRank).toBe(draft.back);
    expect(live.rules.kings).toEqual(draft.game.rules.kings);
    expect(live.rules.hands).toEqual(draft.game.rules.hands);
    expect(gameType(live.rules)).toBe(setup);
    expect(live.history).toHaveLength(0);
  }
  // Decision 124: a stored Random now reads as Light.
  expect(createDraft(choices({ sideChoice: 'random' }), seq(.1)).player).toBe(0);
  expect(createDraft(choices({ sideChoice: 'random' }), seq(.9)).player).toBe(0);
  const random = createDraft(choices({ sideChoice: 'random' }), seq(.9));
  expect(startOf(random).backRank).toBe(random.back);
  expect(random.player).toBe(0);
});
it('launch decision 26: a level or an unchanged value changes nothing; the side keeps the deal; the type keeps the army', () => {
  const draft = createDraft(choices({ setup: 'powers' }));
  const level = changeDraft(draft, { level: 'club' });
  expect(level.game).toBe(draft.game); expect(level.rules).toBe(draft.rules); expect(level.level).toBe('club');
  expect(changeDraft(draft, { setup: 'powers', sideChoice: 'light' }).game).toBe(draft.game);
  const dark = changeDraft(draft, { sideChoice: 'dark' });
  expect(dark.game.rules.kings[1]).toEqual(DEFAULT_OPTIONS.king); expect(dark.player).toBe(1); expect(dark.back).toBe(draft.back);
  const cards = changeDraft(dark, { setup: 'both' });
  expect(cards.back).toBe(draft.back); expect(gameType(cards.game.rules)).toBe('both'); expect(cards.game.rules.hands[0]).toHaveLength(4);
  expect(cards.player).toBe(1);
  // The candidate does not change in place: Close keeps the first one.
  expect(draft.level).toBe('casual'); expect(draft.sideChoice).toBe('light'); expect(gameType(draft.game.rules)).toBe('powers');
});
it('deals the kings and the four shared cards of each of the four games', () => {
  expect(rulesFor('pieces')).toEqual({ kings: [null, null], hands: [[], []] });
  const both = rulesFor('both', seq(.3, .6, .1));
  expect(both.kings!.every(king => king && ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March'].includes(king.power))).toBe(true);
  expect(both.hands![0]).toEqual(both.hands![1]); expect(both.hands![0]).toHaveLength(4);
  expect(rulesFor('powers', seq(0)).hands).toEqual([[], []]);
  // Cards with no king powers (owner playtest section 2): no king, the same four cards for both sides.
  const cards = rulesFor('cards', seq(.3, .6, .1));
  expect(cards.kings).toEqual([null, null]); expect(cards.hands![0]).toHaveLength(4); expect(cards.hands![0]).toEqual(cards.hands![1]);
  expect(gameType(cards as never)).toBe('cards');
});
it('owner playtest section 2: your king, the card pool and the piece kinds', () => {
  // Your king goes to your seat; with cards, a king that is not always on deals at random.
  const mercy = { king: 'Spirit', power: 'Mercy' } as const, freeze = { king: 'Frost', power: 'Freeze' } as const;
  expect(rulesFor('powers', seq(.9), { ...DEFAULT_OPTIONS, king: freeze }, 1).kings![1]).toEqual(freeze);
  expect(rulesFor('both', seq(.9), { ...DEFAULT_OPTIONS, king: mercy }, 0).kings![0]).toEqual(mercy);
  expect(rulesFor('both', seq(.0), { ...DEFAULT_OPTIONS, king: freeze }, 0).kings![0]).not.toEqual(freeze);
  expect(kingChoices('both').map(k => k.power).sort()).toEqual(['Darkness', 'DeathTouch', 'HolyLight', 'March', 'Mercy']);
  expect(kingChoices('cards')).toEqual([]); expect(kingChoices('powers')).toHaveLength(12);
  // Pick four: the hand is the four picked cards.
  const four = ['Freeze', 'Haste', 'Flight', 'Mirror'] as never[];
  expect([...rulesFor('cards', Math.random, { ...DEFAULT_OPTIONS, cardPool: four }).hands![0]].sort()).toEqual([...four].sort());
  // The piece kinds: the army uses only them; the pool keeps 7 pieces or more.
  const kinds = ['Q', 'R', 'B', 'N', 'A'];
  for (let i = 0; i < 20; i++) expect(dealArmy(kinds).split('').every(letter => letter === 'K' || kinds.includes(letter))).toBe(true);
  expect(poolLetters(kinds)).toBe('QRRBBNNAA');
  expect(readOptions({ pool: ['Q', 'R', 'B'] }).pool).toEqual(DEFAULT_OPTIONS.pool);
  expect(readOptions({ cardPool: ['Freeze'] }).cardPool).toEqual(DEFAULT_OPTIONS.cardPool);
  expect(readOptions({ cardPool: DEFAULT_OPTIONS.cardPool.slice(0, 5) }).cardPool).toEqual(DEFAULT_OPTIONS.cardPool.slice(0, 5));
  expect(readOptions({ king: { king: 'Nobody', power: 'Mercy' }, arrangement: 'manual' })).toMatchObject({ king: null, arrangement: 'manual' });
  expect(readOptions(null)).toEqual(DEFAULT_OPTIONS);
  // A changed king deals again; a changed piece pool deals a new army.
  const draft = createDraft(choices({ setup: 'powers' }));
  expect(changeDraft(draft, { options: { ...draft.options, king: freeze } }).game.rules.kings[0]).toEqual(freeze);
  const small = changeDraft(draft, { options: { ...draft.options, pool: kinds } });
  expect(small.back.split('').every(letter => letter === 'K' || kinds.includes(letter))).toBe(true);
});
it('starts with both king choices or deals a random opponent on either side', () => {
  const king = { king: 'Flame', power: 'Haste' } as const;
  const opponentKing = { king: 'Frost', power: 'IceWall' } as const;
  const options = readOptions({ ...DEFAULT_OPTIONS, king, opponentKing });
  expect(options.opponentKing).toEqual(opponentKing);
  expect(readOptions({ ...options, opponentKing: { king: 'Frost', power: 'Haste' } }).opponentKing).toBeUndefined();
  expect(onlinePanelOptions(options)).not.toHaveProperty('opponentKing');
  for (const sideChoice of ['light', 'dark'] as const) {
    const draft = createDraft(choices({ setup: 'powers', sideChoice }));
    const chosen = changeDraft(draft, { options }, seq(.9));
    const rival = draft.player ^ 1;
    expect(startOf(chosen).rules.kings[draft.player]).toEqual(king);
    expect(startOf(chosen).rules.kings[rival]).toEqual(opponentKing);
    const both = changeDraft(chosen, { setup: 'both' });
    expect(startOf(both).rules.kings[rival]).toEqual(DEFAULT_OPTIONS.king);
    expect(startOf(changeDraft(both, { setup: 'powers' })).rules.kings[rival]).toEqual(opponentKing);
    const random = changeDraft(chosen, { options: { ...options, opponentKing: undefined } }, seq(.9));
    expect(random.options.opponentKing).toBeUndefined();
    expect(startOf(random).rules.kings[rival]).toEqual(kingChoices('powers')[11]);
    expect(startOf(random).rules.kings[draft.player]).toEqual(king);
    expect(startOf(changeDraft(chosen, { setup: 'cards' })).rules.kings).toEqual([null, null]);
  }
});
it('the army row: each type of the side one time, the king first, the pawn last', () => {
  const draft = createDraft(choices({ setup: 'pieces' }));
  for (const side of [0, 1] as const) {
    const row = armyTypes(draft.game, side);
    expect(row[0]).toEqual({ type: K, count: 1 }); expect(row.at(-1)).toEqual({ type: P, count: 8 });
    expect(new Set(row.map(item => item.type)).size).toBe(row.length);
    expect(row.reduce((sum, item) => sum + item.count, 0)).toBe(draft.game.pos.board.filter(code => code && colorOf(code) === side).length);
  }
  // A known army: the king, the new pieces in the Guide's order, the chess pieces by type, the pawns last.
  const known = createDraft(choices({ setup: 'pieces' }), Math.random, 'ROGAKMNR');
  expect(armyTypes(known.game, 0)).toEqual([[K, 1], [A, 1], [G, 1], [M, 1], [O, 1], [N, 1], [R, 2], [P, 8]].map(([type, count]) => ({ type, count })));
});

it('first use has playable options and Spirit with Mercy', () => {
  expect(readOptions(null)).toEqual(DEFAULT_OPTIONS);
  expect(DEFAULT_OPTIONS.king).toEqual({ king: 'Spirit', power: 'Mercy' });
  expect(DEFAULT_OPTIONS.arrangement).toBe('random');
  expect(DEFAULT_OPTIONS.cardPool).toEqual(FAIR_BAND_CARDS);
  expect(DEFAULT_OPTIONS.cardPool).toHaveLength(11);
  const draft = createDraft(choices({ setup: 'pieces' }));
  expect(draft.game.rules.hands).toEqual([[], []]); expect(draft.game.rules.kings).toEqual([null, null]);
});
it('pool locks use piece counts and free a box when another kind joins', () => {
  const pool = ['R', 'B', 'N', 'G']; // Seven pieces from four kinds.
  expect(poolLetters(pool)).toHaveLength(7);
  expect(poolLocked(pool, 'G')).toBe(true); expect(poolLocked(pool, 'R')).toBe(true);
  expect(poolLocked([...pool, 'A'], 'G')).toBe(false);
  expect(poolLocked(pool, 'A')).toBe(false);
});
it('cards use a legal king and keep the preferred power for cards off', () => {
  const freeze = { king: 'Frost', power: 'Freeze' } as const, leap = { king: 'Mud', power: 'Leap' } as const;
  expect(shownKing('both', freeze)).toEqual(DEFAULT_OPTIONS.king);
  expect(shownKing('both', leap)).toEqual({ king: 'Mud', power: 'March' });
  let draft = createDraft(choices({ setup: 'powers', options: { ...DEFAULT_OPTIONS, king: freeze } }));
  draft = changeDraft(draft, { setup: 'both' }); expect(draft.options.king).toEqual(freeze); expect(draft.game.rules.kings[0]).toEqual(DEFAULT_OPTIONS.king);
  draft = changeDraft(draft, { setup: 'powers' }); expect(draft.game.rules.kings[0]).toEqual(freeze);
});
it('cards keep at least four and allow more than four', () => {
  const four = DEFAULT_OPTIONS.cardPool.slice(0, 4);
  expect(cardLocked(four, DEFAULT_OPTIONS.cardPool[4])).toBe(false);
  expect(cardLocked(four, four[0])).toBe(true);
  expect(cardLocked(four.slice(0, 2), DEFAULT_OPTIONS.cardPool[4])).toBe(false);
  expect(selectCard(four, four[0], false)).toBe(four);
  const five = selectCard(four, DEFAULT_OPTIONS.cardPool[4], true);
  expect(five).toHaveLength(5);
  expect(selectCard(five, four[0], false)).toHaveLength(4);
});
it('slider keys reach all three stops and stay at the ends', () => {
  expect(levelKey('casual', 'ArrowLeft')).toBe('casual'); expect(levelKey('casual', 'ArrowRight')).toBe('clever');
  expect(levelKey('clever', 'ArrowUp')).toBe('club'); expect(levelKey('club', 'ArrowDown')).toBe('clever');
  expect(levelKey('club', 'End')).toBe('club'); expect(levelKey('club', 'Home')).toBe('casual'); expect(levelKey('casual', 'Tab')).toBe('casual');
});
it('sign-in return migrates an incomplete old card choice to all cards', () => {
  const memory = { ...choices({ setup: 'both', level: 'club', sideChoice: 'dark' }), options: { ...DEFAULT_OPTIONS, arrangement: 'manual' }, opponent: 'person', section: 'cards', cardMode: 'four', picked: ['Freeze', 'Haste'] };
  expect(readPanel(JSON.parse(JSON.stringify(memory)))).toEqual({ ...choices({ setup: 'both', level: 'club', sideChoice: 'dark' }), options: { ...DEFAULT_OPTIONS, arrangement: 'manual' }, opponent: 'person', section: 'cards' });
  expect(readPanel(null)).toBeNull(); expect(readPanel({ ...memory, setup: 'other' })).toBeNull();
});

it('sign-in return keeps only valid invite actions', () => {
  const memory = { ...choices(), opponent: 'person', section: null };
  for (const action of ['link', 'name']) {
    expect(readPanel(JSON.parse(JSON.stringify({ ...memory, action })))?.action).toBe(action);
  }
  for (const action of ['retry', '', 1, {}, null, undefined]) {
    expect(readPanel({ ...memory, action })).toMatchObject({ opponent: 'person', action: undefined });
  }
});

it('a sign-in reload keeps the exact dealt army, seats, kings and shared cards', () => {
  const draft = createDraft(choices());
  const memory = readPanel(JSON.parse(JSON.stringify({ ...choices(), options: draft.options, opponent: 'person', section: null, cardMode: 'all', picked: [], deal: { back: draft.back, rules: draft.rules, player: draft.player } })))!;
  const restored = restorePanel(memory);
  expect(restored.player).toBe(draft.player); expect(restored.back).toBe(draft.back); expect(restored.rules).toEqual(draft.rules); sameStart(restored.game, draft.game);
  expect(readPanel({ ...memory, deal: { ...memory.deal, back: '<bad>' } })!.deal).toBeUndefined();
});

it('the second copy selects the first, and clearing the first clears the second', () => {
  for (const kind of DOUBLE_KINDS) {
    let options = selectPiece({ ...DEFAULT_OPTIONS }, kind, 1, false);
    expect(options.pool).not.toContain(kind); expect(options.seconds).not.toContain(kind);
    options = selectPiece(options, kind, 2, true);
    expect(options.pool).toContain(kind); expect(options.seconds).toContain(kind);
    options = selectPiece(options, kind, 2, false);
    expect(options.pool).toContain(kind); expect(options.seconds).not.toContain(kind);
  }
});
it('the seven-piece rule counts single copies', () => {
  const pool = ['Q', 'R', 'B', 'N', 'A', 'G', 'M'];
  expect(poolLetters(pool, [])).toHaveLength(7);
  for (const kind of pool) expect(poolLocked(pool, kind, [])).toBe(true);
  expect(poolLocked(pool, 'N', ['N'], 2)).toBe(false);
  expect(poolLocked(pool, 'N', ['N'], 1)).toBe(true);
  expect(readOptions({ pool, seconds: [] }).seconds).toEqual([]);
  expect(readOptions({ ...DEFAULT_OPTIONS, seconds: [] }).seconds).toEqual([]);
  expect(readOptions(JSON.parse(JSON.stringify({ ...DEFAULT_OPTIONS, seconds: [] })))).toEqual({ ...DEFAULT_OPTIONS, seconds: [] });
  expect(readOptions({ pool: pool.slice(1), seconds: [] }).pool).toEqual(DEFAULT_OPTIONS.pool);
});
it('a bot game deals exactly one knight when only its first copy is selected', () => {
  const options = { ...DEFAULT_OPTIONS, pool: ['Q', 'R', 'B', 'N', 'A', 'G', 'M'], seconds: [] };
  for (let i = 0; i < 20; i++) {
    const draft = createDraft(choices({ setup: 'pieces', options }));
    expect(draft.back.split('N')).toHaveLength(2);
    expect(startOf(draft).backRank).toBe(draft.back);
  }
  expect(dealArmy(options.pool, Math.random, []).split('N')).toHaveLength(2);
  expect(onlinePanelOptions(options)).toEqual({ pool: options.pool, seconds: [], arrangement: 'random', cardPool: DEFAULT_OPTIONS.cardPool, king: DEFAULT_OPTIONS.king });
  expect(singleKinds(options)).toEqual(['R', 'B', 'N', 'A', 'M']);
  expect(singleKinds({ ...options, seconds: ['R', 'B', 'A', 'M'] })).toEqual(['N']);
  expect(singleKinds(DEFAULT_OPTIONS)).toEqual([]);
  expect(singleKinds({ pool: options.pool })).toEqual([]);
});
it('build 6 options migrate the old piece pool, Random and both card modes', () => {
  const { seconds, ...oldOptions } = DEFAULT_OPTIONS;
  const old = { ...choices({ sideChoice: 'random' }), options: { ...oldOptions, pool: ['Q', 'R', 'B', 'N'] }, opponent: 'person', section: 'cards', cardMode: 'all', picked: DEFAULT_OPTIONS.cardPool.slice(0, 4) };
  const all = readPanel(JSON.parse(JSON.stringify(old)))!;
  expect(all.sideChoice).toBe('light'); expect(all.options.seconds).toEqual(['R', 'B', 'N']);
  expect(poolLetters(all.options.pool, all.options.seconds)).toHaveLength(7);
  // The old 'all' mode reads as all released cards; without ?custom=1, mvpOptions then gives the default pool.
  expect(all.options.cardPool).toEqual(DEAL_CARDS);
  const four = readPanel({ ...old, cardMode: 'four' })!;
  expect(four.options.cardPool).toEqual(old.picked);
  expect(readPanel(JSON.parse(JSON.stringify(all)))).toEqual(all);
  expect(readOptions({ ...oldOptions, pool: ['Q', 'R', 'B', 'N'] }).seconds).toEqual(['R', 'B', 'N']);
});

it('default MVP resets gated power-user options and custom panel deals without ?custom=1', () => {
  const king = { king: 'Flame', power: 'Haste' } as const;
  const custom = {
    pool: ['Q', 'R', 'B', 'N', 'A', 'G'],
    seconds: ['R'],
    arrangement: 'manual' as const,
    cardPool: DEFAULT_OPTIONS.cardPool.slice(0, 4),
    king,
    opponentKing: { king: 'Frost', power: 'IceWall' } as const,
  };
  // Home names both kings and keeps the last choice of each.
  expect(mvpOptions(custom, false)).toEqual({ ...DEFAULT_OPTIONS, king, opponentKing: custom.opponentKing });
  expect(mvpOptions(custom, true)).toEqual(custom);

  const draft = createDraft(choices({ setup: 'both', options: custom }));
  const deal = { back: draft.back, rules: draft.rules, player: draft.player };
  const panel = readPanel({ ...choices({ setup: 'both' }), options: custom, opponent: 'person', section: 'pieces', action: 'link', deal })!;
  const normalized = mvpPanel(panel, false)!;
  // The Bot's king is a New Game choice: it stays with the panel memory.
  expect(normalized.options).toEqual({ ...DEFAULT_OPTIONS, king, opponentKing: custom.opponentKing });
  expect(normalized.section).toBeNull();
  expect(normalized.deal).toBeUndefined();
  expect(normalized.action).toBe('link');
  expect(mvpPanel(panel, true)).toEqual(panel);

  const mvpDraft = createDraft(choices({ setup: 'both', options: { ...DEFAULT_OPTIONS, king } }));
  const mvpDeal = { back: mvpDraft.back, rules: mvpDraft.rules, player: mvpDraft.player };
  const plainPanel = readPanel({ ...choices({ setup: 'both' }), options: { ...DEFAULT_OPTIONS, king }, opponent: 'person', section: null, deal: mvpDeal })!;
  expect(mvpPanel(plainPanel, false)?.deal).toEqual(mvpDeal);
  expect(mvpPanel(null, false)).toBeNull();
  const botPanel = readPanel({ ...choices({ setup: 'powers' }), options: { ...DEFAULT_OPTIONS, king, opponentKing: custom.opponentKing }, opponent: 'computer', section: null, deal: mvpDeal })!;
  expect(mvpPanel(botPanel, false)?.options.opponentKing).toEqual(custom.opponentKing);
});
it('New Game entry: the Bot gets a random king, each king with the same chance; with cards, only the kings that cards allow', () => {
  const kings = (setup: 'powers' | 'both') => new Set(Array.from({ length: 60 }, (_, i) => randomKing(setup, seq(i / 60, .5)).king));
  expect([...kings('powers')].sort()).toEqual(['Frost', 'Flame', 'Mud', 'Shadow', 'Spirit', 'Stratus'].sort());
  expect([...kings('both')].sort()).toEqual(['Mud', 'Shadow', 'Spirit']);
  expect(randomKing('powers', seq(0, 0))).toEqual({ king: 'Frost', power: 'Freeze' });
  expect(randomKing('powers', seq(.99, .99))).toEqual({ king: 'Shadow', power: 'Darkness' });
  // Mud has one power with cards (March); Spirit and Shadow keep two.
  expect(randomKing('both', seq(0, .99))).toEqual({ king: 'Mud', power: 'March' });
  for (let i = 0; i < 40; i++) {
    const rolled = rollBotKing(createDraft(choices({ setup: i % 2 ? 'powers' : 'both', sideChoice: i % 4 < 2 ? 'light' : 'dark' })));
    const bot = rolled.player ^ 1;
    // The seat shows the dealt king, and Start game plays the same king.
    expect(rolled.game.context.rules.kings[bot]).toEqual(rolled.options.opponentKing);
    expect(startOf(rolled).rules.kings[bot]).toEqual(rolled.options.opponentKing);
    expect(kingChoices(rolled.setup)).toContainEqual(rolled.options.opponentKing);
  }
});
it('New Game: a manual Bot king overrides the random one and stays through other changes', () => {
  const frost = { king: 'Frost', power: 'IceWall' } as const, flame = { king: 'Flame', power: 'Haste' } as const;
  const rolled = rollBotKing(createDraft(choices({ setup: 'powers' })), seq(.99, .99));
  expect(rolled.options.opponentKing).toEqual({ king: 'Shadow', power: 'Darkness' });
  const picked = changeDraft(rolled, { options: { ...rolled.options, opponentKing: frost } });
  expect(startOf(picked).rules.kings[1]).toEqual(frost);
  const mine = changeDraft(picked, { options: { ...picked.options, king: flame } });
  expect(startOf(mine).rules.kings).toEqual([flame, frost]);
  const dark = changeDraft(mine, { sideChoice: 'dark' });
  expect(startOf(dark).rules.kings).toEqual([frost, flame]);
  expect(changeDraft(dark, { level: 'club' }).game).toBe(dark.game);
});

/** A seeded random source, so each seed gives the same deal again. */
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const FAIR = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Mimic', 'Freeze', 'Salvation'];
const OTHERS = DEAL_CARDS.filter(card => !FAIR.includes(card));

it('owner decision 2026-11-29: the default deal pool is the 11 fair-band cards of cards-d1, in the DEAL_CARDS order', () => {
  expect([...FAIR_BAND_CARDS].sort()).toEqual([...FAIR].sort());
  expect(FAIR_BAND_CARDS).toEqual(DEAL_CARDS.filter(card => FAIR.includes(card)));
  expect(DEFAULT_OPTIONS.cardPool).toBe(FAIR_BAND_CARDS);
  // All 21 released cards stay in the engine deal list.
  expect(DEAL_CARDS).toHaveLength(21);
  expect(OTHERS).toEqual(['IceWall', 'Haste', 'March', 'Leap', 'MirrorB', 'EarthQuake', 'FireStarter', 'Rally', 'MorphP', 'Curse']);
});

it('owner decision 2026-11-29: a default Cards game deals only fair-band cards (60 seeds, both card types, a stale 21-card store)', () => {
  const stale = mvpOptions(readOptions({ ...DEFAULT_OPTIONS, cardPool: DEAL_CARDS }), false);
  expect(stale.cardPool).toEqual(FAIR_BAND_CARDS);
  const dealt = new Set<CardName>();
  for (let seed = 1; seed <= 60; seed++) for (const setup of ['cards', 'both'] as const) {
    const draft = createDraft(choices({ setup, options: stale }), seeded(seed));
    const [mine, theirs] = draft.rules.hands!;
    expect(mine).toHaveLength(4); expect(theirs).toEqual(mine);
    for (const card of mine) { expect(FAIR_BAND_CARDS).toContain(card); dealt.add(card); }
  }
  // The deal uses the whole pool, not only a part of it.
  expect([...dealt].sort()).toEqual([...FAIR_BAND_CARDS].sort());
  // Cards off and on again in the panel deal again from the same pool.
  const pieces = createDraft(choices({ setup: 'pieces', options: stale }), seeded(3));
  const on = changeDraft(pieces, { setup: 'cards', options: { ...stale, cardPool: FAIR_BAND_CARDS } }, seeded(4));
  for (const card of on.rules.hands![0]) expect(FAIR_BAND_CARDS).toContain(card);
});

it('owner decision 2026-11-29: ?custom=1 keeps every released card selectable and dealable', () => {
  let pool: readonly CardName[] = FAIR_BAND_CARDS;
  for (const card of OTHERS) pool = selectCard(pool, card, true);
  expect(pool).toEqual(DEAL_CARDS);
  const kept = mvpOptions(readOptions({ ...DEFAULT_OPTIONS, cardPool: DEAL_CARDS }), true);
  expect(kept.cardPool).toEqual(DEAL_CARDS);
  // A pool of only non-default cards deals them.
  const odd = OTHERS.slice(0, 4) as CardName[];
  const custom = mvpOptions(readOptions({ ...DEFAULT_OPTIONS, cardPool: odd }), true);
  for (let seed = 1; seed <= 20; seed++) expect([...rulesFor('cards', seeded(seed), custom).hands![0]].sort()).toEqual([...odd].sort());
  // The same store without ?custom=1 returns to the default pool.
  expect(mvpOptions(custom, false).cardPool).toEqual(FAIR_BAND_CARDS);
});

it('owner decision 2026-11-29: a stale panel memory with the old pool or old cards in its deal loses the deal without ?custom=1', () => {
  const legacy = readPanel({ ...choices({ setup: 'cards' }), options: DEFAULT_OPTIONS, opponent: 'computer', section: 'cards', cardMode: 'all' })!;
  expect(legacy.options.cardPool).toEqual(DEAL_CARDS);
  expect(mvpPanel(legacy, false)!.options.cardPool).toEqual(FAIR_BAND_CARDS);
  // A deal with Rally under a pool that reads as the default pool: the deal goes, the choices stay.
  const odd = createDraft(choices({ setup: 'cards', options: { ...DEFAULT_OPTIONS, cardPool: ['Rally', 'Curse', 'March', 'IceWall'] } }), seeded(9));
  const deal = { back: odd.back, rules: odd.rules, player: odd.player };
  const memory = readPanel({ ...choices({ setup: 'cards' }), options: DEFAULT_OPTIONS, opponent: 'computer', section: null, deal })!;
  expect(memory.deal?.rules.hands![0]).toContain('Rally');
  const normal = mvpPanel(memory, false)!;
  expect(normal.deal).toBeUndefined(); expect(normal.setup).toBe('cards');
  expect(mvpPanel(memory, true)!.deal).toEqual(memory.deal);
  for (const card of restorePanel(normal).rules.hands![0]) expect(FAIR_BAND_CARDS).toContain(card);
});

it('the king that the player chose for the Bot plays, and a Bot without a chosen king gets a random one', () => {
  const frost = { king: 'Frost', power: 'IceWall' } as const;
  const chosen = mvpOptions(readOptions({ ...DEFAULT_OPTIONS, opponentKing: frost }), false);
  for (const sideChoice of ['light', 'dark'] as const) for (let seed = 1; seed <= 10; seed++) {
    const draft = createDraft(choices({ setup: 'powers', sideChoice, options: chosen }), seeded(seed));
    expect(draft.rules.kings![draft.player ^ 1]).toEqual(frost);
  }
  const stale = mvpOptions(readOptions(DEFAULT_OPTIONS), false);
  expect(stale.opponentKing).toBeUndefined();
  for (const setup of ['powers', 'both'] as const) for (const sideChoice of ['light', 'dark'] as const) {
    const legal = kingChoices(setup), bots = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const draft = createDraft(choices({ setup, sideChoice, options: stale }), seeded(seed));
      const kings = draft.rules.kings!, bot = kings[draft.player ^ 1]!;
      expect(kings[draft.player]).toEqual(shownKing(setup, stale.king));
      expect(legal).toContainEqual(bot);
      bots.add(`${bot.king}:${bot.power}`);
    }
    // Spirit with Mercy is fixed for the player; the bot meets many kings and powers.
    expect(bots.size).toBeGreaterThanOrEqual(Math.min(4, legal.length));
    expect(new Set([...bots].map(b => b.split(':')[0])).size).toBeGreaterThan(1);
  }
});

it('keeps the reviewed ordered web hands and omits a redundant March', () => {
  for (const [seed, hand] of [[7, ['Burn','Salvation','Strike','Vault']], [20261201, ['Strike','Control','Firewall','Vault']]] as const) {
    const draft = createDraft({ setup: 'cards', level: 'casual', sideChoice: 'light' }, mulberry32(seed));
    expect(draft.rules.hands).toEqual([hand, hand]);
  }
  const options = { cardPool: ['March','Freeze','Burn','Control','Strike'], king: { king: 'Mud', power: 'March' } } as const;
  expect(rulesFor('both', () => 0.999999, options).hands?.[0]).toEqual(options.cardPool.slice(1));
  expect(rulesFor('cards', () => 0.999999, options).hands?.[0]).toEqual(options.cardPool.slice(0, 4));
});

it('Gauntlet is hidden on Home unless the link says ?gauntlet=1, like ?custom=1', () => {
  expect(gauntletEnabled('')).toBe(false);
  expect(gauntletEnabled('?gauntlet=0')).toBe(false);
  expect(gauntletEnabled('?gauntlet=true')).toBe(false);
  expect(gauntletEnabled('?daily=1')).toBe(false);
  expect(gauntletEnabled('?gauntlet=1')).toBe(true);
  expect(gauntletEnabled('?custom=1&gauntlet=1')).toBe(true);
  expect(customSetupEnabled('?gauntlet=1')).toBe(false);
});

it('Speed Play: the preset is a stored option; Off is the default and is not stored', () => {
  expect(readOptions({}).speed).toBeUndefined();
  expect(readOptions({ speed: 'off' }).speed).toBeUndefined();
  expect(readOptions({ speed: 'daily' }).speed).toBeUndefined();
  for (const speed of ['turn30', 'turn15', 'fast', 'standard', 'long'] as const) expect(readOptions(JSON.parse(JSON.stringify({ ...DEFAULT_OPTIONS, speed }))).speed).toBe(speed);
  expect('speed' in DEFAULT_OPTIONS).toBe(false);
});

it('Speed Play: a choice that this version does not know reads as Off, as an older version reads quick turns', () => {
  for (const speed of ['turn10', 'turn', 'TURN30', 15, null, {}]) expect('speed' in readOptions({ ...DEFAULT_OPTIONS, speed }), String(speed)).toBe(false);
  expect(mvpPanel(readPanel({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, speed: 'turn10' }, opponent: 'computer', section: null }))!.options.speed).toBeUndefined();
});

it('Speed Play: the New Game memory (mvpOptions, mvpPanel, readPanel) keeps the preset, and the deal does not change', () => {
  expect(mvpOptions({ ...DEFAULT_OPTIONS, speed: 'long' }, false).speed).toBe('long');
  expect('speed' in mvpOptions({ ...DEFAULT_OPTIONS }, false)).toBe(false);
  const draft = createDraft(choices({ options: { ...DEFAULT_OPTIONS, speed: 'fast' } }), mulberry32(7));
  const changed = changeDraft(draft, { options: { ...draft.options, speed: 'standard' } }, mulberry32(8));
  expect(changed.back).toBe(draft.back);
  expect(changed.rules).toEqual(draft.rules);
  expect(changed.game).toBe(draft.game);
  const memory = readPanel(JSON.parse(JSON.stringify({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, speed: 'standard' }, opponent: 'computer', section: null })));
  expect(memory!.options.speed).toBe('standard');
  expect(mvpPanel(memory)!.options.speed).toBe('standard');
});

it('who comes from the film of a piece finds it in the first full match, and only there', () => {
  const kept = new Map<string, string>(), store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  expect(firstDeal(store)).toBe(FIRST_DEAL);
  const draft = createDraft({ setup: 'powers', level: 'casual', sideChoice: 'light' }, mulberry32(4));
  for (const [piece, letter] of [['guard', 'G'], ['paladin', 'L'], ['ogre', 'O'], ['maester', 'M'], ['archer', 'A'], ['beast', 'S'], ['knight', 'N']]) {
    noteFilm(piece, store); const back = firstDeal(store), first = firstArmy(draft, true, undefined, back);
    expect(first.back, piece).toContain(letter); expect(isFirstDeal(first.back), piece).toBe(true); expect(startOf(first).backRank, piece).toBe(back);
    // The next match draws, as after the usual first lineup.
    expect(firstArmy(first, false, mulberry32(9)).back, piece).toBe(firstArmy(firstArmy(draft, true, undefined, FIRST_DEAL), false, mulberry32(9)).back);
  }
  noteFilm('constructor', store); expect(firstDeal(store)).toBe(FIRST_DEAL);
  expect(firstDeal({ getItem: () => { throw Error('blocked'); }, setItem: () => {} })).toBe(FIRST_DEAL);
});
it('Speed Play: an online invite never carries the solo clock', () => {
  expect('speed' in onlinePanelOptions({ ...DEFAULT_OPTIONS, speed: 'fast' })).toBe(false);
});

it('a new player starts with the army that Home teaches; every other game draws', () => {
  const draft = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }, mulberry32(4));
  const first = firstArmy(draft, true);
  expect(first.back).toBe(FIRST_DEAL);
  expect(startOf(first).backRank).toBe(FIRST_DEAL);
  // The taught army is a legal draw: its letters are in the pool, with two new types.
  const pool = [...poolLetters(DEFAULT_OPTIONS.pool)];
  for (const letter of FIRST_DEAL.replace('K', '')) { const at = pool.indexOf(letter); expect(at).toBeGreaterThanOrEqual(0); pool.splice(at, 1); }
  expect(new Set(FIRST_DEAL.match(/[AGMOPS]/g)).size).toBe(2);
  // Not new: the draw stays, and a preview of the taught army gives way to a draw.
  expect(firstArmy(draft, false)).toBe(draft);
  const later = firstArmy(first, false, mulberry32(9));
  expect(later.back).not.toBe(FIRST_DEAL);
  expect(startOf(later).backRank).toBe(later.back);
  // A pool that the player changed draws from that pool.
  const own = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...draft.options, pool: draft.options.pool.filter(kind => kind !== 'S') } }, mulberry32(4));
  expect(firstArmy(own, true).back).toBe(own.back);
});

it('Home, New game and changes to the pool keep ordinary draws with and without a Queen', () => {
  const random = mulberry32(26), own = DEFAULT_OPTIONS.pool.filter(kind => kind !== 'S');
  const seen = [new Set<boolean>(), new Set<boolean>(), new Set<boolean>()];
  for (let i = 0; i < 80; i++) {
    const setup = (['pieces', 'powers', 'cards', 'both'] as const)[i % 4];
    const draft = createDraft(choices({ setup }), random);
    expect(startOf(quickDraft(draft)).backRank).toBe(draft.back);
    const later = firstArmy(firstArmy(draft, true), false, random);
    const changed = changeDraft(draft, { options: { ...draft.options, pool: own } }, random);
    [draft, later, changed].forEach(({ back }, j) => seen[j].add(back.includes('Q')));
  }
  for (const draws of seen) expect(draws.size).toBe(2);
}, 60_000);

it('a random lineup without a Queen keeps its first draw and survives a preview reload', () => {
  const pick = choices({ setup: 'pieces' });
  const back = dealArmy(undefined, mulberry32(1));
  expect(back).not.toContain('Q');
  const draft = createDraft(pick, mulberry32(1));
  expect(draft.back).toBe(back);
  const memory = readPanel({ ...pick, options: draft.options, opponent: 'computer', section: null,
    deal: { back, rules: draft.rules, player: draft.player } });
  expect(memory?.deal?.back).toBe(back);
  expect(restorePanel(memory!).back).toBe(back);
});

it('a pool without a Queen draws without her', () => {
  const options = { ...DEFAULT_OPTIONS, pool: DEFAULT_OPTIONS.pool.filter(kind => kind !== 'Q') };
  for (let seed = 0; seed < 50; seed++) {
    const draft = createDraft(choices({ setup: 'pieces', options }), mulberry32(seed));
    expect(draft.back).not.toContain('Q');
    expect(draft.back).toBe(dealArmy(options.pool, mulberry32(seed), options.seconds));
  }
});

it('binds a fresh deal to its final lineup and leaves a retry on its original rule', async () => {
  const { TODAYS_PROMOTION } = await import('../../rules/readings');
  const draft = createDraft(choices({ setup: 'pieces' }), mulberry32(11), 'KNOBAANS');
  for (const deal of [draft, firstArmy(draft, true), changeDraft(draft, { setup: 'powers' })]) {
    const expected = TODAYS_PROMOTION === 'lineup' ? `lineup:${deal.back}:${deal.back}` : 'standard';
    expect(startOf(deal).rules.promotionSet).toBe(expected);
    expect(deal.game.rules.promotionSet).toBe(expected);
    for (const promotionSet of ['standard', `lineup:${deal.back}:${deal.back}`] as const) {
      const retry = startOf({ ...deal, rules: { ...deal.rules, promotionSet }, moves: ['e2-e4'] });
      expect(retry.rules.promotionSet).toBe(promotionSet);
      expect(retry.history).toHaveLength(1);
    }
  }
});
