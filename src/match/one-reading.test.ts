// One rule reading (decision 188): a game with a hand or a powered king plays under POWERS_BALANCED in each builder.
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { createMatch, loadMatch, LocalMatch } from './index';
import { buildSetup, DEFAULT_OPTIONS, defaultChoice, draw } from './setup';
import type { View } from './protocol';
import { DEFAULT_OPTIONS as LOCAL, rulesFor } from '../interface/play/new-game';
import { soloSave } from '../online/launch';
import { DEFAULT_RULES, POWERS_BALANCED, setRules, type Rules } from '../rules/rules';
import type { Color } from '../rules/engine';

vi.mock('../platform', () => ({ inApp: false, apiOrigin: '' }));
const flags = (rules: Partial<Rules>) => Object.fromEntries(Object.keys(POWERS_BALANCED).map(key => [key, rules[key as keyof Rules]]));
const BALANCED = flags({ ...DEFAULT_RULES, ...POWERS_BALANCED }), PRINTED = flags(DEFAULT_RULES);
const rng = () => 0.51;
afterEach(() => setRules());

it('gives a new cards-only match the balanced flags', async () => {
  const match = await createMatch({ hand: ['Freeze', 'IceWall', 'Strike', 'Haste'] });
  try { expect(flags((await match.snapshot()).rules)).toEqual(BALANCED); }
  finally { await match.close(); }
});

it.each([['pieces', false, false], ['powers', true, false], ['cards', false, true], ['both', true, true]] as const)(
  'builds the same flags for a %s game on the solo page, the match worker and the solo hand-over', async (type, kingPowers, cards) => {
    const options = { ...DEFAULT_OPTIONS, kingPowers, cards, arrangement: false }, dealt = draw(options, rng);
    const choices = [0, 1].map(seat => defaultChoice(options, dealt, seat as Color, rng, seat === 1));
    const match = await createMatch(buildSetup(options, dealt, [choices[0], choices[1]]));
    try {
      const server = (await match.snapshot()).rules;
      const handOver = soloSave({ kind: 'solo', status: 'setup', seat: 0, level: 'casual', options, draw: dealt.army, deal: dealt.hand, choices } as unknown as View).rules!;
      const solo = { ...DEFAULT_RULES, ...rulesFor(type, rng, LOCAL) };
      expect(server.hands.some(hand => hand.length)).toBe(cards);
      expect(server.kings.some(Boolean)).toBe(kingPowers);
      expect(handOver.hands).toEqual(server.hands);
      // The match dealer and the solo dealer deal the same hand size.
      expect(solo.hands?.map(hand => hand.length)).toEqual(server.hands.map(hand => hand.length));
      expect(flags(server)).toEqual(type === 'pieces' ? PRINTED : BALANCED);
      expect(flags(handOver)).toEqual(flags(server));
      expect(flags(solo)).toEqual(flags(server));
    } finally { await match.close(); }
  }, 20_000);

it('finishes a friend match that began before 25 December 2026 under its own rules: two Ice Walls, and a pawn captures beside a Mercy king', async () => {
  // Made with engines/e5b4924a….mjs, the engine before the change: White has used one wall.
  const save = readFileSync(new URL('./fixtures/two-walls-e5b4924a.save.json', import.meta.url), 'utf8').trimEnd(), saved = JSON.parse(save);
  const old = await loadMatch(save), fresh = await createMatch(saved.setup);
  try {
    const state = await old.snapshot(), walls = (legal: string[]) => legal.filter(lan => lan.startsWith('!W'));
    expect([state.rules.iceWallUses, walls(state.legal)]).toEqual([2, ['!W:a1', '!W:d1', '!W:c6']]);
    expect(state.legal).toContain('c6xd7');
    expect(state.legal).not.toContain('Qd1xd7');
    const apply = async (lan: string, id: string) => old.apply({ id, expectedRevision: (await old.snapshot()).revision, lan });
    await apply('!W:d1', 'second-wall'); expect(walls((await apply('c6xd7', 'capture')).legal)).toEqual([]);
    expect(JSON.parse(await old.exportSave()).engine).toBe(saved.engine);
    // The same setup today: the wall is there once.
    for (const [i, lan] of saved.commands.map((c: { lan: string }) => c.lan).entries()) await fresh.apply({ id: `new-${i}`, expectedRevision: i, lan });
    const now = await fresh.snapshot();
    expect([now.rules.iceWallUses, walls(now.legal)]).toEqual([1, []]);
  } finally { await Promise.all([old.close(), fresh.close()]); }
}, 20_000);

it('loads and replays a cards-only match saved under engine e58d7d37 with its printed flags', async () => {
  // Made with engines/e58d7d37….mjs: Freeze ends the turn, then a pawn's Strike captures (the printed readings).
  const save = readFileSync(new URL('./fixtures/cards-only-e58d7d37.save.json', import.meta.url), 'utf8').trimEnd(), saved = JSON.parse(save);
  expect(saved.commands.map((c: { lan: string }) => c.lan)).toEqual(['!F:d5', 'Ke8-f8', 'c6xd5!']);
  const old = await loadMatch(save), fresh = await createMatch(saved.setup), current = new LocalMatch();
  try {
    const state = await old.snapshot();
    expect(flags(state.rules)).toEqual(PRINTED);
    expect(state.history).toEqual(['!F:d5', 'Ke8-f8', 'c6xd5!']);
    expect(state.fen).toBe(saved.commands.at(-1).fen);
    expect(await old.exportSave()).toBe(save);
    const next = await old.apply({ id: 'after-release', expectedRevision: state.revision, lan: state.legal[0] });
    expect(next.revision).toBe(4);
    expect(JSON.parse(await old.exportSave()).engine).toBe(saved.engine);
    // A new game with the same setup gets the balanced flags; the current worker refuses the old save.
    expect(flags((await fresh.snapshot()).rules)).toEqual(BALANCED);
    await expect(current.initialize(save, true)).rejects.toMatchObject({ code: 'MATCH_INCOMPATIBLE' });
  } finally { await Promise.all([old.close(), fresh.close(), current.close()]); }
}, 20_000);

it('rebuilds the starting orders on the server, on reload and in the plugin’s solo handover', async () => {
  const { ONLINE_PROMOTION } = await import('../rules/readings');
  const options = { ...DEFAULT_OPTIONS }, draw = { army: 'ALOGKMSR', hand: [] };
  const choices = [{ order: draw.army, king: null }, { order: 'RSMGKOLA', king: null }] as const;
  const setup = buildSetup(options, draw, choices);
  const match = await createMatch(setup);
  try {
    const expected = ONLINE_PROMOTION as string === 'lineup' ? 'lineup:ALOGKMSR:RSMGKOLA' : 'standard';
    expect((await match.snapshot()).rules.promotionSet).toBe(expected);
    const solo = soloSave({ kind: 'solo', status: 'setup', seat: 0, options, draw: draw.army, deal: [], choices } as unknown as View);
    expect(solo.rules!.promotionSet).toBe('standard'); // Unversioned solo handoffs predate the switch.
    const path = ['a2-a4', 'b7-b5', 'a4xb5', 'a7-a6', 'b5xa6', 'c7-c6', 'a6-a7', 'd7-d6'];
    for (const [revision, lan] of path.entries()) await match.apply({ id: 'step' + revision, expectedRevision: revision, lan });
    const snapshot = await match.snapshot();
    const targets = expected === 'standard' ? 'QRBN' : 'ALOGMSR';
    expect(snapshot.legal.filter(lan => lan.startsWith('a7xb8='))).toEqual([...targets].map(t => 'a7xb8=' + t));
    const { applyLan } = await import('../plugin/screens/board-model');
    const { GameRules } = await import('../game-rules');
    const pos = new GameRules(snapshot.rules).fromFen(snapshot.fen);
    for (const t of targets) expect(applyLan(pos, 'a7xb8=' + t, snapshot.rules, snapshot.legal)).toBeDefined();
    const illegal = expected === 'standard' ? 'a7xb8=O' : 'a7xb8=Q';
    expect(applyLan(pos, illegal, snapshot.rules)).toBeUndefined();
    await expect(match.apply({ id: 'bad', expectedRevision: path.length, lan: illegal })).rejects.toThrow();
    await match.apply({ id: 'good', expectedRevision: path.length, lan: expected === 'standard' ? 'a7xb8=Q' : 'a7xb8=O' });
    const again = await loadMatch(await match.exportSave());
    try { expect(await again.snapshot()).toEqual(await match.snapshot()); }
    finally { await again.close(); }
  } finally { await match.close(); }
}, 20_000);

it('records the server’s implicit starting rank, without assuming a lineup for a position', async () => {
  const { ONLINE_PROMOTION } = await import('../rules/readings');
  const implicit = await createMatch();
  try {
    expect((await implicit.snapshot()).rules.promotionSet).toBe(ONLINE_PROMOTION as string === 'lineup' ? 'lineup:RNBQKBNR:RNBQKBNR' : 'standard');
  } finally { await implicit.close(); }
  const position = await createMatch({ fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1' });
  try { expect((await position.snapshot()).rules.promotionSet).toBe('standard'); }
  finally { await position.close(); }
}, 20_000);
