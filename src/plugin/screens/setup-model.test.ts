import { afterEach, expect, it, vi } from 'vitest';
import { gameSetup, readSetup, quickSetup, withToggle, createArguments, pieceLocked, withPiece, withCard, withMode, cleanKing, availablePowers, shownKing, soloChoice } from './setup-model';
import { DEFAULT_OPTIONS, RANKED_OPTIONS } from '../../match/setup';
import type { View } from '../../match/protocol';

afterEach(() => { vi.unstubAllEnvs(); });

it('reads the aborted game draft from its view, without saved settings', () => {
  const options = { ...DEFAULT_OPTIONS, cards: true, kingPowers: true };
  const king = { king: 'Shadow', power: 'Darkness' } as const;
  const view = { kind: 'solo', seat: 1, level: 'strong', options, choices: [null, { king }] } as View;
  const draft = gameSetup(view);
  expect(draft).toEqual({ mode: 'casual', kind: 'solo', colour: 'black', level: 'strong', options, king });
  expect(draft.options).not.toBe(options);
  expect(gameSetup({ ...view, choices: undefined, kings: [null, king] }).king).toEqual(king);
});

it('keeps the single-copy list from a game, saved setup and Play now', () => {
  const options = { ...DEFAULT_OPTIONS, pool: ['Q','R','B','N','A','G','M'], single: ['N'] };
  const view = { kind: 'friend', seat: 0, level: 'club', options, choices: [null, null] } as unknown as View;
  const draft = gameSetup(view);
  expect(draft.options).toEqual(options);
  expect(createArguments(draft).options).toEqual(options);
  expect(readSetup({ kind: 'friend', options }).options).toEqual(options);
  expect(quickSetup({ options }).options).toEqual({ ...options, arrangement: false });
  expect(readSetup({ options: { ...options, single: ['Q'] } }).options).not.toHaveProperty('single');
  expect(readSetup({ options: { ...options, single: 'N' } }).options).not.toHaveProperty('single');
  expect(createArguments(withToggle(draft, 'fairy', false)).options).not.toHaveProperty('single');
  expect(withToggle(withToggle(draft, 'fairy', false), 'fairy', true).options).toEqual(options);
});

it('edits both copies and locks removal at seven pieces', () => {
  const draft = readSetup({ options: { ...DEFAULT_OPTIONS, pool: ['N','A','M','S'] } });
  expect(pieceLocked(draft.options, 'N', true)).toBe(true);
  const eight = withPiece(draft, 'Q', true);
  expect(withPiece(eight, 'N', false)).toBe(eight);
  const seven = withPiece(eight, 'N', false, true);
  expect(seven.options.single).toEqual(['N']);
  expect(withPiece(seven, 'N', false)).toBe(seven);
  expect(withPiece(seven, 'N', true, true).options).toEqual(eight.options);
  const removed = withPiece(withPiece(seven, 'B', true), 'N', false);
  expect(removed.options).toMatchObject({ pool: ['A','M','S','Q','B'], single: ['B'] });
  expect(withPiece(removed, 'N', true, true).options).toMatchObject({ pool: ['A','M','S','Q','B','N'], single: ['B'] });
});

it('starts a new account with the approved defaults and no king pick', () => {
  expect(readSetup(null)).toEqual({
    mode: 'casual', kind: 'solo', colour: 'white', level: 'club', king: null,
    options: { fairy: true, pool: ['Q','O','L','R','B','N','A','G','M','S'], arrangement: true, classic: false, cards: false,
      cardPool: ['Freeze','Strike','Flight','Sacrifice','Salvation','Firewall','Burn','Control','Mimic','Vault','SkyLift'], kingPowers: false },
  });
});

it('starts Play now at Beginner with an automatic army when no setup is saved', () => {
  expect(quickSetup(undefined)).toEqual({
    ...readSetup(null), level: 'beginner', options: { ...DEFAULT_OPTIONS, arrangement: false },
  });
});

it.each(['friend', 'random'] as const)('uses Beginner and an automatic army for a saved %s setup without changing it', kind => {
  const saved = { ...readSetup(null), kind, level: 'strong' as const, colour: 'black' as const,
    options: { ...DEFAULT_OPTIONS, kingPowers: true }, king: { king: 'Shadow', power: 'Darkness' } as const };
  const before = structuredClone(saved);
  expect(quickSetup(saved)).toEqual({ ...saved, kind: 'solo', level: 'beginner', options: { ...saved.options, arrangement: false } });
  expect(createArguments(quickSetup(saved))).toMatchObject({ level: 'beginner', options: { arrangement: false } });
  expect(saved).toEqual(before);
  expect(readSetup(saved)).toEqual(before);
});

it('keeps hidden toggles, sends only visible choices and locks the last pool entries', () => {
  let state = withToggle(readSetup(null), 'fairy', false);
  state = withToggle(state, 'classic', true);
  expect(createArguments(state).options).toMatchObject({ fairy: false, arrangement: false, classic: true });
  state = withToggle(state, 'fairy', true);
  expect(createArguments(state).options).toMatchObject({ fairy: true, arrangement: true, classic: false });
  expect(createArguments(withToggle(state, 'fairy', false)).options).toMatchObject({ classic: true });
  state = { ...state, kind: 'friend', options: { ...state.options, pool: ['N','A','M','S'], cards: true, cardPool: ['Freeze','IceWall','Strike','Haste'] } };
  expect(pieceLocked(state.options, 'A')).toBe(true);
  expect(pieceLocked(state.options, 'S')).toBe(true);
  expect(withPiece(state, 'S', false).options.pool).toEqual(['N','A','M','S']);
  state = withPiece(state, 'Q', true);
  expect(pieceLocked(state.options, 'Q')).toBe(false);
  expect(pieceLocked(state.options, 'A')).toBe(true);
  expect(withCard(state, 'Freeze', false).options.cardPool).toEqual(['Freeze','IceWall','Strike','Haste']);
  expect(withCard(state, 'Leap', true).options.cardPool).toEqual(['Freeze','IceWall','Strike','Haste','Leap']);
  expect(createArguments(state)).not.toHaveProperty('level');
  expect(createArguments(state)).not.toHaveProperty('king');
});

it('opens the full card pool on enable and keeps at least four in catalog order', () => {
  const four = { ...readSetup(null), options: { ...DEFAULT_OPTIONS, cards: true, cardPool: ['Flight','Haste','Strike','IceWall'] as const } };
  expect(withCard(four, 'Haste', false).options.cardPool).toEqual(four.options.cardPool);
  expect(withCard(four, 'Freeze', true).options.cardPool).toEqual(['Freeze','IceWall','Strike','Haste','Flight']);
  expect(withToggle(withToggle(four, 'cards', false), 'cards', true).options.cardPool).toEqual(DEFAULT_OPTIONS.cardPool);
});

it('restores saved choices and removes old lab pieces and Rescue from the pools', () => {
  const saved = { kind: 'friend', colour: 'black', level: 'strong', king: { king: 'Shadow', power: 'Darkness' },
    options: { ...DEFAULT_OPTIONS, pool: ['C', ...DEFAULT_OPTIONS.pool], cardPool: [...DEFAULT_OPTIONS.cardPool, 'Rescue'] } };
  expect(readSetup(saved)).toEqual({ ...saved, mode: 'casual', options: DEFAULT_OPTIONS });
});

it('cleans card-incompatible picks and uses the actual solo seat default when there is no pick', () => {
  const cards = { ...DEFAULT_OPTIONS, cards: true, kingPowers: true };
  expect(availablePowers(cards, 'Frost')).toEqual([]);
  expect(availablePowers(cards, 'Mud')).toEqual(['March']);
  expect(cleanKing(cards, { king: 'Mud', power: 'Leap' })).toEqual({ king: 'Mud', power: 'March' });
  expect(cleanKing(cards, { king: 'Frost', power: 'Freeze' }, 'black')).toEqual({ king: 'Shadow', power: 'Darkness' });
  expect(cleanKing(cards, null)).toBeNull();
  const remembered = readSetup({ kind: 'random', colour: 'black', level: 'club', options: cards, king: { king: 'Mud', power: 'Leap' } });
  expect(remembered.king).toEqual({ king: 'Mud', power: 'Leap' });
  expect(shownKing(remembered)).toEqual({ king: 'Mud', power: 'March' });
  expect(withToggle({ ...remembered, options: { ...cards, cards: false }, king: { king: 'Mud', power: 'Leap' } }, 'cards', true).king).toEqual({ king: 'Mud', power: 'Leap' });
  expect(shownKing({ ...remembered, colour: 'random', king: null })).toEqual({ king: 'Spirit', power: 'Mercy' });
  const view = { kind: 'solo', status: 'setup', game_id: 'game', revision: 4, seat: 1, options: { ...cards, arrangement: false }, draw: 'RNBQKBNR', choices: [null, { king: { king: 'Shadow', power: 'Darkness' }, order: 'RNBQKBNR' }] } as View;
  expect(soloChoice(view, null)).toEqual({ game_id: 'game', expected_revision: 4, king: { king: 'Shadow', power: 'Darkness' }, order: 'RNBQKBNR', ready: true });
  expect(soloChoice({ ...view, options: { ...cards, arrangement: true } }, null)).toBeNull();
  expect(soloChoice({ ...view, options: { ...cards, arrangement: true } }, { king: 'Mud', power: 'March' })).toMatchObject({ king: { king: 'Mud', power: 'March' }, ready: false });
  expect(soloChoice({ ...view, options: { ...cards, kingPowers: false } }, { king: 'Mud', power: 'March' })).toBeNull();
  expect(soloChoice({ ...view, kind: 'friend', status: 'waiting' }, remembered.king)).toBeNull();
  expect(readSetup({ ...remembered, options: { ...cards, pool: ['C'] }, king: { king: 'Spirit', power: 'Freeze' } })).toMatchObject({ options: DEFAULT_OPTIONS, king: null });
});

it('fixes Ranked options before saving and sending, and limits it to random players', () => {
  vi.stubEnv('VITE_KINGDOWN_STAGE', 'staging');
  const custom = { ...readSetup({ options: { ...DEFAULT_OPTIONS, single: ['N'] } }), kind: 'random' as const, colour: 'black' as const, king: { king: 'Mud', power: 'Leap' } as const };
  const ranked = withMode(custom, 'ranked');
  expect(ranked).toMatchObject({ mode: 'ranked', colour: 'random', options: RANKED_OPTIONS, king: { king: 'Mud', power: 'March' } });
  expect(readSetup({ ...custom, mode: 'ranked' })).toEqual(ranked);
  expect(createArguments({ ...custom, mode: 'ranked' })).toEqual({ mode: 'ranked', colour: 'random', options: RANKED_OPTIONS });
  for (const kind of ['solo', 'friend'] as const) expect(withMode({ ...ranked, kind }, 'ranked').mode).toBe('casual');
  expect(quickSetup(ranked)).toMatchObject({ kind: 'solo', mode: 'casual', level: 'beginner' });
  expect(gameSetup({ kind: 'random', rating_policy: 'ranked-v1', options: RANKED_OPTIONS, seat: 0 } as View).mode).toBe('casual');
  expect(custom.options).not.toEqual(RANKED_OPTIONS);
});

it('offers Ranked only in the staging build and keeps every production draft Casual (ticket 67)', () => {
  const custom = { ...readSetup(null), kind: 'random' as const, colour: 'black' as const };
  for (const stage of [undefined, '', 'production', 'Staging', ' staging', 'staging ', 'STAGING']) {
    vi.stubEnv('VITE_KINGDOWN_STAGE', stage);
    expect(withMode(custom, 'ranked')).toMatchObject({ mode: 'casual', colour: 'black', options: custom.options });
    expect(readSetup({ ...custom, mode: 'ranked' }).mode).toBe('casual');
    expect(createArguments({ ...custom, mode: 'ranked' }).mode).toBe('casual');
  }
  vi.stubEnv('VITE_KINGDOWN_STAGE', 'staging');
  expect(withMode(custom, 'ranked').mode).toBe('ranked');
});

it('stores an optional setup mode without rejecting old saved settings', async () => {
  vi.stubEnv('VITE_KINGDOWN_STAGE', 'staging');
  const { lastSetupSchema } = await import('../settings');
  const saved = readSetup(null);
  const { mode: _, ...old } = saved;
  expect(lastSetupSchema.safeParse(old).success).toBe(true);
  expect(lastSetupSchema.safeParse(withMode({ ...saved, kind: 'random' }, 'ranked')).success).toBe(true);
  expect(lastSetupSchema.safeParse({ ...saved, mode: 'legacy' }).success).toBe(false);
});

it.each(['solo','friend','random'] as const)('loads a saved Random colour as White for %s', kind => {
  const setup = readSetup({ ...readSetup(null), kind, colour: 'random', level: 'strong' });
  expect(setup.colour).toBe('white'); expect(setup.level).toBe('strong');
  expect(createArguments(setup).colour).toBe('white');
});

it('keeps Random and all old level values in the server and settings schemas', async () => {
  const { createSchema } = await import('../../match/protocol');
  const { lastSetupSchema } = await import('../settings');
  for (const level of ['beginner','casual','club','strong'] as const) {
    for (const kind of ['solo','friend','random'] as const) {
      const saved = { ...readSetup(null), kind, level, colour: 'random' as const };
      expect(lastSetupSchema.parse(saved)).toMatchObject({ level, colour: 'random' });
      expect(createSchema.parse({ kind, options: saved.options, level, colour: 'random' })).toMatchObject({ level, colour: 'random' });
    }
  }
});

it('opens the same eleven-card deal for new, ranked and toggled games', () => {
  const fair = ['Freeze','Strike','Flight','Sacrifice','Salvation','Firewall','Burn','Control','Mimic','Vault','SkyLift'];
  const fresh = readSetup(null);
  expect(fresh.options.cardPool).toEqual(fair);
  expect(createArguments(withToggle(fresh, 'cards', true)).options.cardPool).toEqual(fair);
  expect(RANKED_OPTIONS.cardPool).toEqual(fair);
});
