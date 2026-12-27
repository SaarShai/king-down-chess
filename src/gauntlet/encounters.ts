/** The boss table, the five-battle ladder, the starting warbands and the battle game. */
import { Game } from '../game';
import { LETTERS, NAMES, type CardName, type KingChoice, type PieceType, type Rules } from '../rules/engine';
import { matchPromotions, POWER_READINGS, TODAYS_READING } from '../rules/readings';
import type { SkillName } from '../ai/skill';
import { ALWAYS_ON, DEAL_CARDS, cardLabel, kingLabelText } from './cards';
import { pickIndex, rngFor } from './rng';
import type { BattleSpec, BossArchetypeId, GauntletMode, GauntletRunState, StarterWarband } from './types';

/** The pieces an army may field beside its one king (the draw pool's types, `POOL` in src/rules/setup.ts). */
export const ARMY_PIECES = 'QRBNALGMSO';

/**
 * Why a back rank is not a legal Gauntlet army, or null: 8 letters of `ARMY_PIECES` plus one `K`, at
 * most one guard and it stands next to the king, at most one beast, at most two bishops and two
 * bishops on opposite colours.
 */
export function armyFault(back: string): string | null {
  if (back.length !== 8) return `${back}: not 8 squares`;
  let k = -1, g = -1, kings = 0, guards = 0, beasts = 0, b0 = -1, bishops = 0;
  for (let i = 0; i < 8; i++) {
    const ch = back[i];
    if (ch === 'K') { kings++; k = i; } else if (!ARMY_PIECES.includes(ch)) return `${back}: bad piece letter ${ch}`;
    else if (ch === 'G') { guards++; g = i; } else if (ch === 'S') beasts++;
    else if (ch === 'B' && ++bishops === 1) b0 = i;
    else if (ch === 'B' && bishops === 2 && (b0 + i) % 2 === 0) return `${back}: the bishops stand on one colour`;
  }
  if (kings !== 1) return `${back}: not exactly one king`;
  if (guards > 1) return `${back}: more than one guard`;
  if (g >= 0 && Math.abs(g - k) !== 1) return `${back}: the guard is not next to the king`;
  if (beasts > 1) return `${back}: more than one beast`;
  if (bishops > 2) return `${back}: more than two bishops`;
  return null;
}

/** Hop (`Vault`) needs a rook, bishop or queen to play. */
export const vaultLive = (back: string): boolean => /[RBQ]/.test(back);

/** The most cards a player hand holds. */
export const HAND_CAP = 4;

/** Why a player warband is not legal, or null: a legal army, an always-on king, 0 to 4 different fair-band cards, no dead Hop. */
export function warbandFault(back: string, king: KingChoice | null, hand: readonly CardName[]): string | null {
  const army = armyFault(back);
  if (army) return army;
  if (!king || !ALWAYS_ON.some(k => k.king === king.king && k.power === king.power)) return `king ${king ? `${king.king}:${king.power}` : 'none'} is not always on`;
  if (hand.length > HAND_CAP) return `more than ${HAND_CAP} cards`;
  if (new Set(hand).size !== hand.length) return 'a card is in the hand twice';
  for (const c of hand) if (!DEAL_CARDS.includes(c)) return `${c} is not a fair-band card`;
  if (hand.includes('Vault') && !vaultLive(back)) return 'Hop with no rook, bishop or queen';
  return null;
}

/** The piece name with a capital, e.g. "Archer". */
export const pieceName = (letter: string): string => {
  const t = LETTERS.indexOf(letter) as PieceType;
  const n = NAMES[t] ?? letter;
  return n.charAt(0).toUpperCase() + n.slice(1);
};

export interface Encounter {
  archetype: BossArchetypeId;
  tier: 0 | 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  bossBack: string;
  /** The boss king, or the kings that the ladder seed picks from (the Sovereign). */
  bossKings: readonly (KingChoice | null)[];
  bossHand: readonly CardName[];
}

export interface Tier { tierLabel: string; skill: SkillName }

/** The five tiers: battle 1 to battle 5. */
export const TIERS: readonly Tier[] = Object.freeze([
  { tierLabel: 'Outpost', skill: 'beginner' },
  { tierLabel: 'Vanguard', skill: 'casual' },
  { tierLabel: 'Champion', skill: 'casual' },
  { tierLabel: 'Warden', skill: 'club' },
  { tierLabel: 'Sovereign', skill: 'strong' },
] as Tier[]);

/** The ten boss archetypes (the frozen table of the Gauntlet plan). */
export const ENCOUNTERS: readonly Encounter[] = Object.freeze([
  { archetype: 'border-patrol', tier: 0, title: 'Border Patrol', subtitle: 'A small watch holds the border road.', bossBack: 'RNBAKBNR', bossKings: [null], bossHand: [] },
  { archetype: 'iron-vanguard', tier: 0, title: 'Iron Vanguard', subtitle: 'A guard stands beside their king.', bossBack: 'RNBGKBNR', bossKings: [null], bossHand: [] },
  { archetype: 'archer-volley', tier: 1, title: 'Archer Volley', subtitle: 'Two archers watch every line.', bossBack: 'RNBAKANR', bossKings: [null], bossHand: ['Flight'] },
  { archetype: 'ogre-phalanx', tier: 1, title: 'Ogre Phalanx', subtitle: 'An ogre pushes the front line.', bossBack: 'RNBOKBNR', bossKings: [null], bossHand: ['Control'] },
  { archetype: 'frost-warden', tier: 2, title: 'Frost Warden', subtitle: 'The Frost King can freeze one of your pieces.', bossBack: 'RNBGKBNR', bossKings: [{ king: 'Frost', power: 'Freeze' }], bossHand: [] },
  { archetype: 'flame-champion', tier: 2, title: 'Flame Champion', subtitle: 'The Flame King can strike once.', bossBack: 'RNBOKLNR', bossKings: [{ king: 'Flame', power: 'Strike' }], bossHand: [] },
  { archetype: 'sky-raider', tier: 2, title: 'Sky Raider', subtitle: 'The Sky King can fly a piece once.', bossBack: 'RNBAKSNR', bossKings: [{ king: 'Stratus', power: 'Flight' }], bossHand: [] },
  { archetype: 'spirit-bastion', tier: 3, title: 'Spirit Bastion', subtitle: 'Holy Light keeps the pieces near their king safe.', bossBack: 'RNBGKMLR', bossKings: [{ king: 'Spirit', power: 'HolyLight' }], bossHand: ['Firewall', 'Salvation'] },
  { archetype: 'mud-juggernaut', tier: 3, title: 'Mud Juggernaut', subtitle: 'The Earth King marches without rest.', bossBack: 'ROBMKGLR', bossKings: [{ king: 'Mud', power: 'March' }], bossHand: ['Burn', 'Vault'] },
  { archetype: 'shadow-sovereign', tier: 4, title: 'Shadow Sovereign', subtitle: 'The last throne. The Shadow King waits.', bossBack: 'RNBGKSLR', bossKings: [{ king: 'Shadow', power: 'DeathTouch' }, { king: 'Shadow', power: 'Darkness' }], bossHand: ['Freeze', 'Strike', 'Sacrifice'] },
] as Encounter[]);

// The table is checked when the module loads: a bad back rank never reaches a game.
for (const e of ENCOUNTERS) {
  const fault = armyFault(e.bossBack);
  if (fault) throw new Error(`gauntlet encounter ${e.archetype}: ${fault}`);
  for (const c of e.bossHand) if (!DEAL_CARDS.includes(c)) throw new Error(`gauntlet encounter ${e.archetype}: ${c} is not a fair-band card`);
}

/** The archetypes of one tier, in table order. */
export const encountersOf = (tier: number): readonly Encounter[] => ENCOUNTERS.filter(e => e.tier === tier);

/** The 32-bit stream of a run: the same mode, seed and purpose give the same numbers. */
export const runRng = (mode: GauntletMode, seed: string, ...purpose: readonly (string | number)[]): (() => number) => rngFor('gauntlet', mode, seed, ...purpose);

/** The battle of tier `tier` for an encounter and a boss king. */
export function battleOf(e: Encounter, bossKing: KingChoice | null): BattleSpec {
  const t = TIERS[e.tier];
  return { index: e.tier, tierLabel: t.tierLabel, title: e.title, subtitle: e.subtitle, archetype: e.archetype, skill: t.skill, bossBack: e.bossBack, bossKing, bossHand: [...e.bossHand] };
}

/** The five battles of a run: one archetype of each tier, and the Sovereign's power, from the seed. */
export function generateLadder(mode: GauntletMode, seed: string): BattleSpec[] {
  const rng = runRng(mode, seed, 'ladder');
  return TIERS.map((_, tier) => {
    const pool = encountersOf(tier), e = pool[pickIndex(rng, pool.length)];
    return battleOf(e, e.bossKings[pickIndex(rng, e.bossKings.length)]);
  });
}

/** The starting armies: a queen and a rook in each, so Hop always has a piece to play. */
export const STARTER_ARMIES: readonly { back: string; title: string }[] = Object.freeze([
  { back: 'RNBQKBNR', title: 'Royal Host' },
  { back: 'RNBQKANR', title: 'Archer Host' },
  { back: 'RNMQKBNR', title: 'Maester Host' },
  { back: 'ROBQKBNR', title: 'Ogre Host' },
  { back: 'RNBQKLNR', title: 'Paladin Host' },
  { back: 'RNBQKBSR', title: 'Beast Host' },
  { back: 'RNBGKBNR', title: 'Guard Host' },
]);

for (const a of STARTER_ARMIES) if (armyFault(a.back)) throw new Error(`gauntlet starter ${a.title}: ${armyFault(a.back)}`);

/** Take `n` different items of `items`, in a seeded order. */
function draw<T>(items: readonly T[], n: number, rng: () => number): T[] {
  const left = [...items], out: T[] = [];
  while (out.length < n && left.length) out.push(left.splice(pickIndex(rng, left.length), 1)[0]);
  return out;
}

/** "Spirit King · Holy Light · Card: Freeze". */
export const warbandLine = (king: KingChoice, hand: readonly CardName[]): string =>
  `${kingLabelText(king)} · ${hand.length === 1 ? 'Card' : 'Cards'}: ${hand.length ? hand.map(cardLabel).join(', ') : 'none'}`;

/** The starting warbands: 1 fixed warband for a Daily run, 3 different ones for Practice. */
export function generateStarters(mode: GauntletMode, seed: string): StarterWarband[] {
  const rng = runRng(mode, seed, 'starters'), n = mode === 'daily' ? 1 : 3;
  const armies = draw(STARTER_ARMIES, n, rng), kings = draw(ALWAYS_ON, n, rng), cards = draw(DEAL_CARDS, n, rng);
  return armies.map((a, i) => {
    const hand = [cards[i]];
    return { id: `starter-${i}`, title: a.title, subtitle: warbandLine(kings[i], hand), back: a.back, king: { ...kings[i] }, hand };
  });
}

/** The starting position of a battle: the player is White on rank 1, the boss is Black on rank 8. */
export const battleStartFen = (playerBack: string, bossBack: string): string =>
  `${bossBack.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${playerBack} w - - 0 1`;

/** The rules of a battle: the balanced powers that the run began with, then each side's king and hand (White = the player). */
export function battleRules(state: Pick<GauntletRunState, 'playerKing' | 'playerHand'> & Partial<Pick<GauntletRunState, 'readings' | 'promotion' | 'playerBack'>>, battle: BattleSpec): Partial<Rules> {
  return {
    ...POWER_READINGS[state.readings ?? TODAYS_READING],
    ...state.playerBack && matchPromotions({ fen: battleStartFen(state.playerBack, battle.bossBack) }, state.promotion ?? 'standard'),
    kings: [{ ...state.playerKing }, battle.bossKing ? { ...battle.bossKing } : null],
    hands: [[...state.playerHand], [...battle.bossHand]],
  };
}

/** A game at `fen` under the rules of battle `battleIndex`. */
export function battleGameAt(state: GauntletRunState, battleIndex: number, fen: string): Game {
  const battle = state.battles[battleIndex];
  if (!battle) throw new Error(`no battle ${battleIndex}`);
  const game = new Game(state.playerBack, { ...battleRules(state, battle), beastChainMax: state.beastChainMax });
  game.load(game.context.fromFen(fen));
  return game;
}

/** The game of battle `battleIndex` from its start, with the start FEN. */
export function buildBattleGame(state: GauntletRunState, battleIndex: number = state.battleIndex): { game: Game; startFen: string } {
  const battle = state.battles[battleIndex];
  if (!battle) throw new Error(`no battle ${battleIndex}`);
  const startFen = battleStartFen(state.playerBack, battle.bossBack);
  return { game: battleGameAt(state, battleIndex, startFen), startFen };
}
