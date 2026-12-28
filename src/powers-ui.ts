import { isLineup } from './rules/rules';
import { kingDisplayName } from './king-label';
/**
 * The kings' powers in the HUD (docs/RULES.md §4): names and one-line rules, uses left, and which
 * power moves the player must arm first. The engine decides what is legal; this module only says
 * how a person reaches it.
 */
import { B, CardName, Color, KINGS, KingChoice, KingName, Move, moveNumber, N, PowerName, POWERS_BALANCED, PowerTag, Position, Q, R, DEFAULT_RULES, type Rules, USES_RULE } from './rules/engine';
import { CARD_CATALOG } from './content/cards';

export const POWER_NAME: Record<PowerName, string> = {
  Freeze: 'Freeze', IceWall: 'Ice Wall', Strike: 'Strike', Haste: 'Haste', Flight: 'Flight', Sacrifice: 'Sacrifice',
  March: 'March', Leap: 'Leap', HolyLight: 'Holy Light', Mercy: 'Mercy', DeathTouch: 'Death Touch', Darkness: 'Darkness',
};

export const cardName = (card: CardName): string => CARD_CATALOG.find(entry => entry.id === card)?.name ?? card.replace(/([a-z])([A-Z])/g, '$1 $2');

/** A free card and a copy name their cost. A card that uses the turn says nothing. */
export const cardCost = (card: CardName, r: Rules = DEFAULT_RULES): string =>
  card === 'MirrorB' || card === 'Mirror' ? 'Same cost as the copied card'
  : r.markFree && ['Freeze', 'IceWall', 'Firewall', 'Rescue'].includes(card) || card === 'GiftRing' || card === 'GrowthB' ? 'Free' : '';

/**
 * One line per power, as a player reads it, under the rules in force (the balance-lab readings of
 * docs/research/kings-powers-balance-2026-10-02.md change several). Use counts come from the rules.
 */
/** Keep the display wording consistent for the current rules and older matches. */
export const webWords = (words: string): string => words
  .replace(' (the second move is optional)', ' (second move optional)')
  .replace('on the next turn', 'next turn')
  .replace('freeze an enemy piece (not the king); the frozen piece cannot move on its next turn', 'freeze an enemy for 1 turn. No king. It still checks')
  .replace('protect one of your pieces (not the king); the piece cannot be captured next turn', 'block captures and Curse on 1 non-king next turn')
  .replace('your king steps 1–2 squares', 'your king steps 1–2')
  .replace('enemy pawns cannot capture your king', 'pawns cannot check your king')
  .replace('your pawns may also step diagonally, and capture only straight ahead', 'pawns also step diagonally forward and capture only ahead')
  .replace(' — it can only capture this way', '. No other captures');
/** A card or power line as the plugin shows it on every page: the web's words, a capital and a full stop. */
export const ruleLine = (words: string): string => { const line = webWords(words); return `${line[0].toUpperCase()}${line.slice(1)}.`; };

export function powerText(power: PowerName, r: Rules = DEFAULT_RULES, web = false): string {
  if (web) return webWords(powerText(power, r));
  const turns = r.markTurns > 1 ? `its next ${r.markTurns} turns` : 'its next turn';
  switch (power) {
    case 'Freeze': return r.markFree
      ? `freeze an enemy piece (not the king); the frozen piece cannot move on ${turns}; you can still move${r.freezeQuiet ? ', but not capture' : ''}`
      : `as your move, freeze an enemy piece (not the king): it cannot move on ${turns}`;
    case 'IceWall': return r.markFree
      ? `protect one of your pieces (not the king); the piece cannot be captured on the next ${r.markTurns > 1 ? `${r.markTurns} turns` : 'turn'}; you can still move`
      : `as your move, protect one of your pieces (not the king): it cannot be captured on the next ${r.markTurns > 1 ? `${r.markTurns} turns` : 'turn'}`;
    case 'Strike': {
      const who = r.strikePawns ? 'any of your pieces except the king' : 'any of your pieces except a pawn or the king';
      if (r.strikeMode === 'capture') return `${who} captures an enemy a queen\u2019s move away without moving`;
      return `move ${who} as if it were a queen${r.strikeCaptures ? '' : ', to an empty square'}${r.strikePawns ? '; a pawn cannot end on the first or last rank' : ''}`;
    }
    case 'Haste': return `move one piece twice in one turn (the second move is optional)${!r.hasteCaptures ? '; neither move captures' : r.hasteSecond === 'quiet' ? '; the second move cannot capture' : ''}`
      + `${r.hasteNoCheck ? '; neither move may give check' : ''}${r.hasteApart ? '; the second move may not end next to an enemy piece' : ''}`
      + `${r.hasteNoThreat ? '; the second move may not end where the piece could capture' : ''}${r.hasteNoForward ? '; the second move may not go forward' : ''}`;
    case 'Flight': return 'fly your piece (not the king) to an empty square in your half. No pawn on your first row';
    case 'Sacrifice': return `turn one of your pawns into a piece you lost (not a pawn or guard)${r.sacrificeBehind ? ', while you have fewer pieces than your opponent' : ''}`;
    case 'March': return r.marchUses === 0 ? 'your pawns may step 2 empty squares ahead from any row' : 'a pawn may step 2 empty squares ahead from any row';
    case 'Leap': return 'a rook, bishop or queen jumps friendly pawns';
    case 'HolyLight': return `enemy pawns${r.holyLightKnights ? ' and knights' : ''} cannot capture your king${r.holyLightAura ? ' or the pieces next to it' : ''}${r.holyLightTakesPawns ? '' : ', and it cannot capture pawns'}${r.holyLightShelter ? `; your pieces ${r.holyLightShelterOrtho ? 'beside, in front of or behind it' : 'next to it'} cannot be captured` : ''}`;
    case 'Mercy': return `your king steps 1\u20132 squares${r.mercyNoJump ? '' : ' and jumps your pieces'}${r.mercyCaptures ? ' (it captures only next to itself)' : r.mercyTakesPawns ? ', but captures only a pawn or guard next to it' : ', but captures only a guard next to it'}${r.mercyAura ? `; your pieces ${r.mercyAuraOrtho ? 'beside, in front of or behind it' : 'next to it'} cannot be captured${r.mercyAuraPawns ? ' by pawns' : r.mercyAuraPawnsTake ? ' except by pawns' : ''}` : ''}`;
    case 'DeathTouch': {
      if (!r.deathTouchReach && !r.deathTouchMoves) return 'your king captures only an enemy next to it and stays on its square';
      // The balance-lab trims narrow only the two-square touch: its lines, and pawns (`Pieces`).
      const lines = r.deathTouchReachForwardBack ? (r.deathTouchReachNoBack ? 'straight forward' : 'straight forward or back')
        : r.deathTouchReachOrtho ? (r.deathTouchReachNoBack ? 'straight forward or sideways' : 'straight forward, back or sideways')
        : r.deathTouchReachNoBack ? 'in a straight line but not backward' : 'in a straight line';
      const reach = r.deathTouchReach ? `an enemy next to it, or ${r.deathTouchReachPieces ? 'a piece (not a pawn) ' : ''}two squares away ${lines} over an empty square,` : 'an adjacent enemy';
      return r.deathTouchMoves
        ? `your king captures ${reach} without moving, or by moving onto it`
        : `your king captures ${reach} without moving \u2014 it can only capture this way`;
    }
    case 'Darkness': return (r.darknessTakeAhead ? 'your pawns may also capture straight ahead'
      : r.darknessStepDiag ? 'your pawns may also step diagonally forward'
      : r.darknessKeep
      ? 'your pawns may also step diagonally and capture straight ahead'
      : r.darknessMoves ? 'your pawns may also step diagonally, and capture only straight ahead'
      : 'your pawns step diagonally and capture straight ahead, with no double step')
      + (r.darknessShelter ? `; your pieces diagonally next to your king cannot be captured${r.darknessShelterPawnsTake ? ' except by pawns' : ''}`
        : r.darknessAuraPawns ? '; enemy pawns cannot capture your pieces next to your king' : '')
      + (r.darknessPawnArmor ? '; enemy pawns cannot capture your pawns' : '')
      + (!r.darknessKingStep2 ? ''
        : r.darknessKingStepTakes ? '; your king may also move two squares in a straight line over an empty square, and may capture there'
        : r.darknessKingStepSafe ? '; your king may also step two empty squares in any direction, over a square that no enemy attacks'
        : '; your king may also step two empty squares in any direction');
  }
}

/**
 * One sentence per card (card mode, lab), as a player reads it under the rules in force: a one-use
 * power's line (`powerText`), or a card no king has. Freeze, Ice Wall, Firewall and Rescue are free
 * actions under `markFree`, as the marks are.
 */
export function cardText(card: CardName, r: Rules = DEFAULT_RULES): string {
  if (card === 'March') return 'choose a pawn that is off its start rank. Move it two squares forward. Both squares must be empty';
  if (card in USES_RULE) return powerText(card as PowerName, r);
  const then = (t: string): string => (r.markFree ? `${t}; you can still move` : `as your move, ${t}`);
  switch (card) {
    case 'Mimic': return 'copy a different friendly type to move to an empty square. No pawns or kings';
    case 'Vault': return 'a rook, bishop or queen passes over one piece on its line';
    case 'CrashLanding': return 'fly any piece except a King or pawn into a one-square gap between two enemy non-kings';
    case 'GiftRing': return 'give one of your pieces to your opponent where it stands. It and their pieces beside it freeze for their next turn. Kings never freeze. You can still move';
    case 'Curse': return 'move an enemy 1 square to open ground. No king. No pawn on row 1 or 8';
    case 'SkyLift': return 'swap two friendly pieces of different types. No pawns or kings';
    case 'Salvation': return 'return a lost piece (not a pawn or guard) to an empty square of your first row';
    case 'Rage': return 'one of your pieces moves twice this turn and may capture on either move (the second move is optional)';
    case 'RageB': return 'one of your pieces moves twice this turn; its second move, if it makes one, must capture';
    case 'Mirror': return 'play the card your opponent played last, as if it were in your hand';
    case 'MirrorB': return 'play another card from your hand; it stays in your hand';
    case 'Firewall': return then('block captures and Curse next turn. Pushes and checkmate still work');
    case 'FirewallB': return 'swap one of your pieces (not the king) with an enemy piece (not the king) next to it';
    case 'EarthQuake': return 'push each neighbour 1 square out if it can land there. Kings stay. Pawns cannot land on row 1 or 8';
    case 'EarthQuakeB': return 'choose a square next to one of your pieces: each piece next to it, except a king, is pushed one square straight away from it if that square is empty';
    case 'Burn': return 'capture like a queen on d4, e4, d5 or e5. No pawn, guard or king. Use a normal capture if possible';
    case 'FireStarter': return 'capture like a queen on the enemy’s first row. No pawn, guard or king. Use a normal capture if possible';
    case 'Control': return 'move or capture like a friendly neighbour of another type. No pawns, kings, pushes or swaps';
    case 'Rescue': return then('your Freeze, Ice Wall or Firewall from your previous turn lasts one more turn');
    case 'Growth': return 'as your move, draw the next card';
    case 'GrowthB': return 'draw the next card, then make your move';
    case 'Rally': return 'move one of your pieces, then a different one (the second move is optional); neither move captures';
    case 'Morph': return 'one of your pieces (not a pawn or the king) becomes another kind of piece where it stands (not a pawn or a king, and never a second beast)';
    case 'MorphB': return 'one of your pieces (not a pawn or the king) becomes another kind of piece where it stands (not a pawn, a king or a queen, and never a second beast)';
    case 'Spawn': return 'as your move, a new pawn of yours appears on an empty square of your pawns\u2019 start rank';
    case 'SpawnK': return 'as your move, a new pawn of yours appears on an empty square next to your king (not on the first or last rank)';
    case 'Spawn2': return 'as your move, two new pawns of yours appear on two empty squares of your pawns\u2019 start rank';
    case 'SpawnK2': return 'as your move, two new pawns of yours appear on two empty squares next to your king (not on the first or last rank)';
    case 'MorphP': return 'one of your pawns becomes a knight or a bishop where it stands';
    case 'MorphS': return 'two of your pieces (not pawns or the king, not of one kind) swap places';
  }
  // Only a king power gets here (`powerText` above). A card with no case fails the type check.
  return card satisfies PowerName;
}

/** The move tag each spendable power leaves (`Move.power`). */
export const POWER_TAG: Partial<Record<PowerName, PowerTag>> = {
  Freeze: 'freeze', IceWall: 'ward', Strike: 'strike', Haste: 'haste', Flight: 'flight', Sacrifice: 'sacrifice',
  March: 'march', Leap: 'leap',
};

/**
 * Power moves a player must arm first, because they share squares with ordinary moves or name a
 * target instead of a destination. March and Leap reach squares no ordinary move reaches, so they
 * simply appear among a piece's moves.
 */
const ARMED: ReadonlySet<PowerTag> = new Set(['crashlanding', 'giftring', 'freeze', 'ward', 'strike', 'haste', 'flight', 'sacrifice']);
export const needsArming = (m: Move): boolean => m.pass === true || (m.power !== undefined && ARMED.has(m.power));
/** Whether a click can reach `m`: while a power is armed only its moves, otherwise none that need arming. */
export const offered = (m: Move, armedTag: string | null): boolean => (armedTag ? m.power === armedTag : !needsArming(m));
// The Queen preference applies to a pawn reaching the last row. Keep the older preset pickers unchanged.
export function autoQueen(moves: readonly Move[], set: Rules['promotionSet'] = 'standard'): Move | undefined {
  const eligible = isLineup(set) ? moves.every(m => m.promo && m.from !== m.to)
    : moves.every(m => m.promo === Q || m.promo === R || m.promo === B || m.promo === N);
  return eligible ? moves.find(m => m.promo === Q) : undefined;
}
/**
 * The moves Hint may suggest: the moves a click can reach now (`offered`), the pass that End turn
 * plays, and, in a lesson, only its goal moves. With `queen` (Always promote to queen) a promotion
 * that `autoQueen` replaces is out. The board uses the same rules, so it never refuses a hint.
 */
export function hintMoves(legal: readonly Move[], armedTag: string | null, goal?: (m: Move) => boolean, queen = false): Move[] {
  const reach = legal.filter(m => offered(m, armedTag) || m.pass);
  // A Sacrifice asks in its own picker, which never promotes to a queen without asking.
  const played = (m: Move): boolean => {
    if (!queen || !m.promo || m.power === 'sacrifice') return true;
    const q = autoQueen(reach.filter(o => o.from === m.from && o.to === m.to));
    return !q || q === m;
  };
  return reach.filter(m => played(m) && (!goal || goal(m)));
}

/** Uses allowed by the rules (0 = unlimited), or null for an always-on power. */
export function usesAllowed(power: PowerName, r: Rules = DEFAULT_RULES): number | null {
  const key = USES_RULE[power];
  return key ? (r[key] as number) : null;
}

export interface PowerCoin {
  king: KingName;
  power: PowerName;
  state: 'ready' | 'armed' | 'used' | 'always' | 'waiting' | 'no-target';
  total: number | null;
  spent: number;
  left: number | null;
  fromMove: number;
  usedOn: number | null;
}

/** Read the shown position and its history. No power means no coin. */
export function coinState(
  pos: Position, side: Color, rules: Rules,
  history: readonly { pos: Position; move: Move }[], armed: boolean,
  legal?: readonly Move[], activeSide: Color | null = pos.turn,
): PowerCoin | null {
  const choice = rules.kings[side];
  if (!choice) return null;
  const total = usesAllowed(choice.power, rules);
  const always = total === null || (total === 0 && (choice.power === 'March' || choice.power === 'Leap'));
  const spent = always ? 0 : pos.used?.[side] ?? 0;
  const left = total === null || total === 0 ? null : Math.max(0, total - spent);
  const fromMove = rules.fromMove[choice.power] ?? 1;
  const last = always ? undefined : history.filter(h => h.pos.ply < pos.ply && h.pos.turn === side && h.move.power === POWER_TAG[choice.power]).at(-1);
  return {
    ...choice, state: always ? 'always' : left === 0 ? 'used'
      : moveNumber(pos) < fromMove || pos.turn !== side || activeSide !== side || pos.free || pos.haste !== undefined ? 'waiting'
      : legal && !legal.some(m => m.power === POWER_TAG[choice.power]) ? 'no-target'
      : armed ? 'armed' : 'ready',
    total: always ? null : total, spent, left,
    fromMove, usedOn: last ? moveNumber(last.pos) : null,
  };
}

/** The coin has no visible name. Its read line names the power. */
export function coinWords(coin: PowerCoin, pos: Position): string {
  const state = coin.state === 'always' ? 'Always on'
    : coin.state === 'used' ? (coin.usedOn === null ? 'Used' : `Used on move ${coin.usedOn}`)
    : moveNumber(pos) < coin.fromMove ? `From move ${coin.fromMove}`
    : coin.left === null ? 'Unlimited' : `${coin.left} left`;
  return `${POWER_NAME[coin.power]} · ${state}`;
}

/** "Freeze (2 per game)" / "Holy Light (always on)". */
export function powerTitle(power: PowerName, r: Rules = DEFAULT_RULES): string {
  const n = usesAllowed(power, r);
  const count = n === null || n === 0 ? 'always on' : `${n} per game`;
  return `${POWER_NAME[power]} (${count})`;
}

/**
 * The rules a game with powers is played under: the official readings, which an older `?rules=`
 * preset overrides (as `newGame` in screen/play.ts sets them). The picker and the Guide both read them.
 */
export const powersRules = (preset?: Partial<Rules>): Rules => ({ ...DEFAULT_RULES, ...POWERS_BALANCED, ...preset });
/** A new deal uses the same card rules with or without king powers. Saved hands use their own rules. */
export function cardPreview(id: CardName) {
  const rules = powersRules();
  return { line: ruleLine(cardText(id, rules)), cost: cardCost(id, rules) };
}

/**
 * Each king's two powers for the New game picker, with their counts and one-line rules. They describe
 * the rules a game with powers is played under (`powersRules`), not the game in progress.
 */
export function powerOptions(preset?: Partial<Rules>): { king: KingName; group: string; options: { value: string; label: string; title: string }[] }[] {
  const r = powersRules(preset);
  return (Object.entries(KINGS) as [KingName, readonly PowerName[]][]).map(([king, powers]) => ({
    king,
    group: `${kingDisplayName(king)} king`,
    options: powers.map(p => ({ value: `${king}:${p}`, label: powerTitle(p, r), title: powerText(p, r) })),
  }));
}

/** `?kings=` text for a game link: "frost:freeze,mud:march", "none" for a plain king. */
export function kingsParam(kings: readonly [KingChoice | null, KingChoice | null]): string | null {
  if (!kings[0] && !kings[1]) return null;
  const one = (k: KingChoice | null): string => (k ? `${k.king}:${k.power}`.toLowerCase() : 'none');
  return `${one(kings[0])},${one(kings[1])}`;
}
