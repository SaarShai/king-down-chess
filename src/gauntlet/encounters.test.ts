import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, ALL_CARDS, LETTERS, setRules } from '../rules/engine';
import { RULES } from '../rules/rules';
import { RELEASED_CARDS } from '../content/cards';
import { ALWAYS_ON, DEAL_CARDS, cardLabel, kingLabelText } from './cards';
import { ENCOUNTERS, STARTER_ARMIES, TIERS, armyFault, battleRules, buildBattleGame, generateLadder, generateStarters, warbandFault } from './encounters';
import { createPracticeRun, pickStarter } from './run';
import type { GauntletRunState } from './types';

describe('gauntlet cards', () => {
  it('deals the eleven fair-band cards in the frozen order, with Hop and Sky Lift', () => {
    expect(DEAL_CARDS).toEqual(['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift']);
    for (const c of DEAL_CARDS) {
      expect(ALL_CARDS).toContain(c);
      expect(cardLabel(c)).toBe(RELEASED_CARDS.find(r => r.id === c)?.name);
    }
    expect(cardLabel('Vault')).toBe('Hop');
    expect(cardLabel('SkyLift')).toBe('Sky Lift');
  });

  it('gives the player only the five always-on kings', () => {
    expect(ALWAYS_ON.map(k => `${k.king}:${k.power}`)).toEqual(['Spirit:HolyLight', 'Spirit:Mercy', 'Shadow:DeathTouch', 'Shadow:Darkness', 'Mud:March']);
    expect(kingLabelText({ king: 'Stratus', power: 'Flight' })).toBe('Sky King · Flight');
  });
});

describe('gauntlet encounters', () => {
  it('holds the frozen ten-archetype table', () => {
    const row = (id: string) => ENCOUNTERS.find(e => e.archetype === id)!;
    const table = ENCOUNTERS.map(e => [e.archetype, e.tier, e.title, e.bossBack, e.bossKings.map(k => (k ? `${k.king}:${k.power}` : null)), [...e.bossHand]]);
    expect(table).toEqual([
      ['border-patrol', 0, 'Border Patrol', 'RNBAKBNR', [null], []],
      ['iron-vanguard', 0, 'Iron Vanguard', 'RNBGKBNR', [null], []],
      ['archer-volley', 1, 'Archer Volley', 'RNBAKANR', [null], ['Flight']],
      ['ogre-phalanx', 1, 'Ogre Phalanx', 'RNBOKBNR', [null], ['Control']],
      ['frost-warden', 2, 'Frost Warden', 'RNBGKBNR', ['Frost:Freeze'], []],
      ['flame-champion', 2, 'Flame Champion', 'RNBOKLNR', ['Flame:Strike'], []],
      ['sky-raider', 2, 'Sky Raider', 'RNBAKSNR', ['Stratus:Flight'], []],
      ['spirit-bastion', 3, 'Spirit Bastion', 'RNBGKMLR', ['Spirit:HolyLight'], ['Firewall', 'Salvation']],
      ['mud-juggernaut', 3, 'Mud Juggernaut', 'ROBMKGLR', ['Mud:March'], ['Burn', 'Vault']],
      ['shadow-sovereign', 4, 'Shadow Sovereign', 'RNBGKSLR', ['Shadow:DeathTouch', 'Shadow:Darkness'], ['Freeze', 'Strike', 'Sacrifice']],
    ]);
    expect(TIERS).toEqual([
      { tierLabel: 'Outpost', skill: 'beginner' }, { tierLabel: 'Vanguard', skill: 'casual' }, { tierLabel: 'Champion', skill: 'casual' },
      { tierLabel: 'Warden', skill: 'club' }, { tierLabel: 'Sovereign', skill: 'strong' },
    ]);
    // The letters are the engine's: A archer, G guard, O ogre, L paladin, S beast, M maester.
    expect([...'AGOLSM'].map(l => LETTERS.indexOf(l))).toEqual([7, 9, 12, 8, 11, 10]);
    expect(row('iron-vanguard').bossBack.indexOf('G')).toBe(3);
  });

  it('checks every back rank: 8 squares, one king, a guard next to it, one beast, bishops on two colours', () => {
    for (const e of ENCOUNTERS) expect(armyFault(e.bossBack), e.archetype).toBeNull();
    for (const a of STARTER_ARMIES) expect(armyFault(a.back), a.title).toBeNull();
    expect(armyFault('RNBQKBN')).toMatch(/8 squares/);
    expect(armyFault('RNBQQBNR')).toMatch(/one king/);
    expect(armyFault('RNBQKBNX')).toMatch(/letter/);
    expect(armyFault('GNBQKBNR')).toMatch(/next to the king/);
    expect(armyFault('RNBGKGNR')).toMatch(/more than one guard/);
    expect(armyFault('RSBQKBSR')).toMatch(/beast/);
    expect(armyFault('RNBQKNBR')).toMatch(/one colour/);
    expect(armyFault('BBBQKNNR')).toMatch(/one colour|more than two/);
  });

  it('builds the same ladder from the same seed: one archetype of each tier', () => {
    const a = generateLadder('practice', 'seed-1');
    expect(generateLadder('practice', 'seed-1')).toEqual(a);
    expect(a.map(b => b.index)).toEqual([0, 1, 2, 3, 4]);
    a.forEach((b, i) => {
      expect(ENCOUNTERS.find(e => e.archetype === b.archetype)?.tier).toBe(i);
      expect(b.tierLabel).toBe(TIERS[i].tierLabel);
      expect(b.skill).toBe(TIERS[i].skill);
    });
    // Over many seeds, every archetype and both Sovereign powers come up.
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) for (const b of generateLadder('practice', `s${i}`)) seen.add(`${b.archetype}:${b.bossKing?.power ?? ''}`);
    expect([...seen].filter(s => s.startsWith('shadow-sovereign')).sort()).toEqual(['shadow-sovereign:Darkness', 'shadow-sovereign:DeathTouch']);
    expect(new Set([...seen].map(s => s.split(':')[0])).size).toBe(10);
  });

  it('offers 1 fixed Daily warband and 3 different Practice warbands', () => {
    expect(generateStarters('daily', 'daily-2026-11-29')).toHaveLength(1);
    expect(generateStarters('daily', 'daily-2026-11-29')).toEqual(generateStarters('daily', 'daily-2026-11-29'));
    for (let i = 0; i < 200; i++) {
      const s = generateStarters('practice', `p${i}`);
      expect(s).toHaveLength(3);
      expect(new Set(s.map(w => w.back)).size).toBe(3);
      expect(new Set(s.map(w => `${w.king.king}:${w.king.power}`)).size).toBe(3);
      expect(new Set(s.map(w => w.hand[0])).size).toBe(3);
      for (const w of s) expect(warbandFault(w.back, w.king, w.hand)).toBeNull();
    }
  });

  it('builds each battle as an asymmetric game under the balanced powers, for every player king', () => {
    const before = JSON.stringify(RULES);
    const base = pickStarter(createPracticeRun('build'), 0);
    for (const e of ENCOUNTERS) for (const bossKing of e.bossKings) for (const king of ALWAYS_ON) for (const n of [0, 1, 4]) {
      const battle = { ...base.battles[e.tier], archetype: e.archetype, bossBack: e.bossBack, bossKing, bossHand: [...e.bossHand] };
      const battles = base.battles.map((b, i) => (i === e.tier ? battle : b));
      const state: GauntletRunState = { ...base, battles, battleIndex: e.tier, playerKing: king, playerHand: DEAL_CARDS.slice(0, n) as GauntletRunState['playerHand'] };
      const { game, startFen } = buildBattleGame(state);
      expect(startFen).toBe(`${e.bossBack.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${state.playerBack} w - - 0 1`);
      expect(game.rules.kings[0]).toEqual(king);
      expect(game.rules.kings[1]).toEqual(bossKing);
      expect(game.rules.hands[0]).toEqual(state.playerHand);
      expect(game.rules.hands[1]).toEqual(e.bossHand);
      expect(game.rules.markFree).toBe(true);
      expect(game.status).toBe('playing');
      expect(game.history).toEqual([]);
      expect(game.legal.length).toBeGreaterThan(0);
    }
    // The battle game keeps its rules to itself.
    expect(JSON.stringify(RULES)).toBe(before);
  });

  it('needs the balanced powers: an Earth King with a hand is refused under the default rules', () => {
    const state = { playerKing: { king: 'Mud', power: 'March' } as const, playerHand: ['Burn' as const] };
    const battle = generateLadder('practice', 'x')[0];
    const { marchUses: _drop, ...noBalance } = battleRules(state, battle);
    const prior = { ...RULES };
    try {
      expect(() => setRules({ ...DEFAULT_RULES, ...noBalance, marchUses: DEFAULT_RULES.marchUses })).toThrow(/card mode/);
      expect(() => setRules(battleRules(state, battle))).not.toThrow();
    } finally { Object.assign(RULES, prior); }
  });
});
