import { lessonWords } from '../lesson-words';
import { newPromotionText } from '../../promotion-text';
import { kingDisplayName } from '../../king-label';
import { adjacent, mercyCheck } from './power-refusal';
import { checkersOf } from '../../move-text';
import { boardStates } from '../../render/effects/states';
import type { PlainMarks } from '../../render/plain-marks';
import { GameRules } from '../../game-rules';
import { pieceGuide } from '../../read';
import type { PieceType } from '../../rules/engine';
import type { Move, Position } from '../board-api';
import { sqName, typeOf, colorOf, isMarkTag, moveNumber, returnable, TAG_POWER, followSq, type Color, A, B, CAPITAL, G, K, L, M, N, O, P, Q, R, S } from '../../rules/engine';
import type { DraftTurn } from './turn';
import type { Rematch } from '../people/controller';
import type { CardName, KingName, Rules } from '../../rules/rules';
import { POWER_NAME, cardName, usesAllowed } from '../../powers-ui';
import type { PowerName } from '../../rules/engine';
import type { ReleasedCardId } from '../../content/cards';

// The copy table supplies short lines. The shared current content supplies full rules.
const pieceContext = new GameRules();
export const pieceRule = (guide: ReturnType<typeof pieceGuide>) =>
  [guide.moves, guide.captures, guide.special].filter(Boolean).join(' ')
    .replace('You can stop early if your king is safe.', 'If your king is safe, tap End turn to stop.');
const piece = (type: PieceType, name: string, short: string) => {
  const guide = pieceGuide(pieceContext, type);
  const full = pieceRule(type === P ? { ...guide, special: newPromotionText } : guide);
  const extra = type === P ? ' The path must be clear. There is no en passant.' : type === K ? ' Never leave him in check. There is no castling.' : '';
  return { name, short, full: full + extra };
};
export const pieces: Record<number, { name: string; short: string; full: string }> = {
  [P]: piece(P, 'Pawn', 'Moves forward, captures diagonally. New piece on the last row.'),
  [N]: piece(N, 'Knight', 'Moves 2 squares, then 1 to the side. Jumps over pieces.'),
  [B]: piece(B, 'Bishop', 'Moves diagonally. Pieces block its path.'),
  [R]: piece(R, 'Rook', 'Moves straight. Pieces block its path.'),
  [Q]: piece(Q, 'Queen', 'Moves straight or diagonally. Pieces block it.'),
  [K]: piece(K, 'King', 'Moves 1 safe square. Only Kings capture Guards.'),
  [A]: piece(A, 'Archer', 'Moves 1 square. Only shots capture, exactly 2 straight or diagonally ahead over pieces.'),
  [S]: piece(S, 'Beast', 'Moves 1 square. Or captures next to it and moves there, up to 3 times.'),
  [G]: piece(G, 'Guard', 'Moves 1 square. Never captures. Only a King can capture it.'),
  [M]: piece(M, 'Maester', 'Moves or captures 1 square. Swaps with friendly pieces next to it, your King too.'),
  [O]: piece(O, 'Ogre', 'Moves or captures 1 square. Pushes friend or foe 1 square and follows. Never a King.'),
  [L]: piece(L, 'Paladin', 'Moves like a Queen over your pieces. No check. Leaves after capturing a non-pawn.'),
};
/** Short lines of the powers and cards, by engine ID. The Vault card shows as "Hop" (cardName). */
export const powerLines: Partial<Record<CardName, string>> = {
  CrashLanding: 'Fly any piece except a King or pawn into a one-square gap between two enemy non-kings.',
  GiftRing: 'Give your rival a piece and freeze it and adjacent enemies for one turn, except kings.',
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
} satisfies Record<PowerName | ReleasedCardId, string>;
/** The pieces that Sacrifice and Salvation can bring back to a side, by name. */
export const lostNames = (pos: Position, side: Color): string[] => Array.from(pos.lost?.slice(side * 16, side * 16 + 16) ?? [])
  .flatMap((count, type) => count > 0 && returnable(type) && pieces[type] ? [pieces[type].name] : []);
/** Sacrifice or Salvation with the names of up to 3 lost pieces. With more, or none, the general line stays. */
export function returnLine(card: 'Sacrifice' | 'Salvation', names: readonly string[]): string {
  if (!names.length || names.length > 3) return powerLines[card]!;
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
  return card === 'Sacrifice' ? `Turn your pawn into your lost ${list}.` : `Bring your lost ${list} back to your first row.`;
}
export const cardLine = (card: CardName): string => card === 'March'
  ? 'Move a pawn 2 empty squares ahead. Not from its start row.' : powerLines[card] ?? '';
/** The result line of an online rematch. A rematch swaps the sides (src/match/service.ts); seat 0 plays White. */
export function rematchLine(rematch: Rematch, seat: Color): string {
  const side = `You play ${seat ? 'White' : 'Black'} next.`;
  return rematch === 'mine' ? `Waiting for a reply. ${side}` : rematch === 'theirs' ? `Rematch offered. ${side}` : rematch === 'declined' || rematch === 'refused' ? 'Rematch declined.' : '';
}
export const text = {
  guide: 'Guide', signIn: 'Sign in', settings: 'Settings', settingsLabel: 'Settings',
  openingGoal: 'Checkmate wins.', secondTry: 'Your Beast can capture 3 pieces.', goalHelp: 'Attack their King so that no move can save him.',
  earlierRules: 'Earlier rules.',
  newArmy: 'Same lineup for both sides. Tap a piece to see its moves.',
  homeLabel: 'Home', backTo: (place: string) => `Back to ${place}`, kings: 'Kings', cards: 'Cards', rules: 'Rules',
  yourCards: 'Your cards', cardsLeft: (n: number) => `${n} ${n === 1 ? 'card' : 'cards'} left`, unlimited: 'Unlimited', yourGames: 'Your matches', showAllGames: 'Show all matches',
  rematchHint: 'Tap Play again for the same level.', casual: 'Friendly', clever: 'Focused', club: 'Fierce', computerFailed: 'Bot cannot play now. Open the Menu and tap Home.', title: 'King Down', intro: 'Chess with new pieces.', army: 'This match’s lineup', level: 'Bot level', playBot: 'Play against the Bot', pieces: 'Pieces', computer: 'Bot', you: 'You', menu: 'Menu', undo: 'Undo', replay: lessonWords.answer, finish: 'End turn', send: 'Send turn', close: 'Close',
  setup: 'Game', withPowers: 'With powers', withCards: 'With cards', withBoth: 'With powers and cards',
  noPowers: 'Kings have no powers. Players have no cards.', powersNote: 'Each king has 1 power. Players have no cards.', cardsNote: 'Both players get the same 4 cards. Kings have no powers.', bothNote: 'Each king has an always-on power. Both players get the same 4 cards.',
  clockTurn: 'Your turn', clockMatch: 'Match', clockUp: 'Time is up', ready: 'Your turn.', first: 'Your turn. You move first.', firstMinute: 'Tap a piece to see how it moves.', draft: '', notFinal: '', check: 'Check. Your King is attacked.', thinking: 'Bot is thinking…', choose: 'Choose a piece, then a marked square.', staged: 'Your move is ready. Tap End turn, or Undo to change it.', continue: 'Capture again, or tap End turn.', endChain: 'No more captures.', mustContinue: 'Capture again to keep your King safe.', noStep: 'Nothing to undo.', needMove: 'Make a move first.', choiceFirst: 'Choose one, or cancel.', wait: 'Not your turn yet. Bot is thinking.', sent: 'Turn ended. Bot plays now.', invalid: 'Choose one of your pieces first.', final: 'The match is over.', cancel: 'Cancel', take: 'Capture', push: 'Push', promote: 'Promote to', coordinates: 'Coordinates', sound: 'Sound', on: 'On', motion: 'Motion speed', thinkPause: 'Pause before Bot moves', normal: 'Normal', fast: 'Fast', off: 'Off', home: 'Back to home', resign: 'Resign', resignTitle: 'Resign this match?', resignCause: 'Bot wins.', resignStaged: 'Bot wins. Your unfinished move does not count.', keepPlaying: 'Keep playing', rematch: 'Play again', newGame: 'New match', result: 'Match result', win: 'You win. Checkmate.', loss: 'Bot wins. Checkmate.', resigned: 'Bot wins. You resigned.', outOfTime: 'Bot wins. Your time ran out.', timePlayed: 'Time! Your turn ended.', clockLabel: 'Your clock', clockFree: 'Not started', clockPaused: 'Paused', stalemate: 'Draw. One side cannot move, and is not in check.', draw50: 'Draw. 100 actions without a capture or pawn move.', drawRepetition: 'Draw. The same position came 3 times.', drawMaterial: 'Draw. Neither side can checkmate.', noMoves: 'This piece cannot move now.', blocked: 'Blocked for now', kingSwap: 'Moves, captures or swaps 1 square. Swaps with your King from afar on your first row.', undone: 'Last move undone.', loading: 'Loading the board.', loadFailed: 'The board cannot load. Reload the page.', matchFailed: 'This match cannot open now. Try again.', last: 'Last move', steps: 'Turn steps', shortcuts: 'On the board, use the arrow keys to move and Enter to choose. Shift+Enter ends your turn. Z undoes or replays. M turns the sound on or off. Escape clears your choice.', commitHint: 'Shift+Enter to end your turn.', sendHint: 'Shift+Enter to send your turn.', openBoard: 'Open board', small: 'This view is too small for the board.',
  pieceView: 'Pieces', figures: 'Figures', symbols: 'Symbols',
  hand: 'Hand', ribbon: 'Ribbon', power: 'power', card: 'card', alwaysOnShort: 'Always on',
  versus: 'VS', king: 'King',
  resume: 'Continue', newTitle: 'Start a new match?', newCause: 'Your saved match ends.', keepGame: 'Keep my match',
  kept: 'A match from an older version cannot open here yet. It is safe.', cannotSave: 'This device cannot save your match.',
  otherTab: 'You played on in another tab. Load the newer match to go on.',
  keptFull: 'This match cannot open here, because an older one is still saved. Both are safe.',
  armed: 'Tap a square.', spent: 'You have already used this.', alwaysOn: 'Always on. It needs no tap.', left: 'left', noTarget: 'Nothing to use it on now.', notYet: 'You cannot use it after your move.', again: 'Move it again, or tap End turn.', noneLeft: 'No second move. Tap End turn.', another: 'Move another piece, or tap End turn.', after: 'Move a piece, or tap End turn.', effects: 'Effects', history: 'Move history', noHistory: 'No moves yet.', stagedTurn: 'This turn', 
};

export const guideTabLabels = [text.pieces, text.kings, text.cards, text.rules] as const;

export const article = (name: string) => /^[aeiou]/i.test(name) ? 'an' : 'a';
const nameOf = (code: number) => pieces[typeOf(code)]?.name ?? '';
/** The name of the power or card that a move spends, with "card" when it comes from a hand. */
export function spentName(move: Move): string {
  const card = TAG_POWER[move.power!];
  const name = card in POWER_NAME ? POWER_NAME[card as keyof typeof POWER_NAME] : cardName(card);
  return move.via ? `Mirror as ${name}` : name;
}

/** The slip records the player's taps in order, including a stationary shot and each landing of a Beast. */
export function slipMove(before: Position, move: Move): string {
  const actor = move.power ? spentName(move) : move.drop ? pieces[move.drop].name : nameOf(before.board[move.from]);
  const from = sqName(move.from), to = sqName(move.to);
  if (typeOf(before.board[move.from]) === P && move.captures.length && move.to !== move.from && move.to !== move.captures[0]) {
    return `${actor} ${from}×${to} (captures ${sqName(move.captures[0])})`;
  }
  const path = move.captures.length ? [from, ...move.captures.map(sqName)].join('×')
    : move.from === move.to ? to : `${from} ${move.swap ? '↔' : '→'} ${to}`;
  const change = move.promo || move.power && move.drop;
  return `${actor} ${path}${change ? ` · ${pieces[change].name}` : ''}${move.shove ? ` · Push to ${sqName(move.shove.to)}` : ''}`;
}

const beastOf = (draft: DraftTurn) => { const max = draft.game.rules.beastChainMax; return max ? `${draft.beastCaptures} of ${max}. ` : ''; };
/** The short form for the paper of a puzzle: one line on a phone. */
export const chainCount = (draft: DraftTurn): string => beastOf(draft) + (draft.targets(draft.previewMove!.from).length ? 'Capture again?' : text.endChain);
export function chainPrompt(draft: DraftTurn): string {
  return beastOf(draft) + (!draft.canFinish ? text.mustContinue : draft.targets(draft.previewMove!.from).length ? text.continue : text.endChain);
}

export function stagedSlip(draft: DraftTurn): { title: string; detail: string } {
  const steps = draft.steps.map(({ before, move }) => slipMove(before, move));
  const chain = draft.previewMove;
  if (chain) steps.push(slipMove(draft.now, chain));
  if (!steps.length) return { title: '', detail: '' };
  const title = steps.length === 1 ? steps[0] : steps.map((step, i) => `${i + 1}. ${step}`).join(', ');
  let detail = '';
  if (chain && !draft.canFinish) detail = 'Beast must capture again.';
  else if (chain && draft.targets(chain.from).length) detail = 'Undo removes the last capture.';
  else if (draft.open) {
    const pos = draft.now, canMove = draft.legal.some(move => !move.pass);
    if (canMove && pos.haste !== undefined) {
      const actor = pos.rage === 3 ? 'a different piece' : `the ${nameOf(pos.board[pos.haste])} again`;
      detail = `Move ${actor}${draft.canFinish ? ', or end your turn' : ''}.`;
    } else if (canMove) detail = draft.canFinish ? 'Move a piece, or end your turn.' : 'Move a piece to keep your King safe.';
  }
  return { title: detail ? title : `${title}. Ready`, detail };
}

export const freeCard = (tag: Move['power'], rules: GameRules['rules']) =>
  tag === 'giftring' || tag === 'growthb' || rules.markFree && isMarkTag(tag);

/** The hand and the selected card must always agree, including a Mirror with only one legal price. */
export function costTag(moves: readonly Move[], rules: GameRules['rules']): 'free' | 'turn' | 'copy' {
  const free = (move: Move) => freeCard(move.power, rules);
  if (!moves.some(free)) return 'turn';
  return moves.every(free) ? 'free' : 'copy';
}

/** The words for a cost, or nothing for a card that uses the turn. */
export function armedCost(moves: readonly Move[], rules: GameRules['rules']): string {
  const cost = costTag(moves, rules);
  return cost === 'free' ? 'You can still move' : cost === 'turn' ? '' : 'Uses your move if the copied card does';
}

/** Position-specific reasons supplement the board's check, spent-card and wrong-turn messages. */
export function cardCondition(draft: DraftTurn, id: CardName, online = false): string {
  const { rules } = draft.game, pos = draft.now, side = pos.turn;
  const first = rules.fromMove[id];
  if (first && moveNumber(pos) < first) return `You can use it from move ${first}.`;
  if (id === 'Burn' && !online) {
    const occupied = CAPITAL.some(sq => pos.board[sq] && colorOf(pos.board[sq]) !== side);
    return occupied ? 'Nothing to capture with it now.' : 'No enemy stands on d4, e4, d5 or e5.';
  }
  if (id === 'Sacrifice' || id === 'Salvation') {
    const reserve = pos.lost?.slice(side * 16, side * 16 + 16);
    if (!reserve?.some(count => count > 0)) return 'You have not lost a piece yet.';
    if (!reserve.some((count, type) => count > 0 && returnable(type))) return 'Pawns and Guards cannot return.';
    if (id === 'Salvation') return 'Your first row is full.';
    if (!pos.board.some(code => code && colorOf(code) === side && typeOf(code) === P)) return 'You have no pawn left.';
    if (rules.sacrificeBehind) return 'Only when you have fewer pieces than the enemy. Pawns do not count.';
  }
  const conditions: Partial<Record<CardName, string>> = {
    CrashLanding: 'No legal landing between two enemies. Kings do not count.',
    GiftRing: 'Choose a piece you can give without putting your king in check.',
    Freeze: 'No enemy piece to freeze now.', IceWall: 'No piece to protect. Your King cannot have it.',
    March: 'Only for a pawn that left its start row, with 2 empty squares ahead.', Leap: 'No piece can jump over a pawn now.',
    Burn: 'Nothing to capture with it now.', FireStarter: 'Nothing to capture with it now.',
    Vault: 'No piece can jump over another now.', MirrorB: 'No other card in your hand to copy now.',
    SkyLift: 'No pieces can swap now. Lift excludes pawns and the King.', MorphP: 'No pawn can change now.',
    Flight: 'No piece can fly now.', Strike: 'No piece can use Strike now.',
    Control: 'No piece can copy the piece next to it now.', Mimic: 'No piece can copy a move now.',
    EarthQuake: 'No piece has room to be pushed now.', Curse: 'No enemy can be moved now.',
    Haste: 'No piece can move without a capture now.', Rally: 'No piece can move without a capture now.',
  };
  return conditions[id] ?? 'Nothing to use this card on now.';
}
/** One sentence for one engine action, after the copy table. `card`: the side spends cards, not a king power. */
export function sentence(before: Position, move: Move, computer = false, card = false, compact = false, rival = 'Your opponent'): string {
  if (move.pass) return '';
  const piece = nameOf(before.board[move.from]);
  const at = (square: number) => `${nameOf(before.board[square])} on ${sqName(square)}`;
  const actor = computer ? `The enemy ${piece}` : `Your ${piece}`;
  const own = computer ? 'the enemy' : 'your';
  if (move.power) {
    const who = computer ? `${rival} ${card ? 'plays' : 'uses'} ${spentName(move)}` : `You ${card ? 'play' : 'use'} ${spentName(move)}`;
    switch (move.power) {
      // A Paladin and a Guard never give check, so the line does not say that a frozen one can.
      case 'giftring': return `${who}. The ${at(move.from)} changes sides.`;
      case 'freeze': return `${who}. ${computer ? 'Your' : 'The'} ${at(move.from)} misses its next turn${[L, G].includes(typeOf(before.board[move.from])) ? '' : '. It can still give check'}.`;
      case 'ward': return `${who}. ${computer ? `You cannot capture the ${at(move.from)} next turn` : `Your ${at(move.from)} cannot be captured next turn`}.`;
      case 'firewall': return `${who}. ${computer ? 'You cannot capture any piece next turn' : 'Your pieces cannot be captured next turn'}.`;
      case 'quake': case 'quakeb': return `${who} on ${sqName(move.from)}. ${(move.pushes ?? []).map(p => `The ${at(p.from)} moves to ${sqName(p.to)}`).join('; ')}.`;
      case 'sacrifice': return `${who}. ${computer ? 'The enemy' : 'Your'} Pawn on ${sqName(move.from)} leaves and ${computer ? 'the enemy’s' : 'your'} lost ${pieces[move.promo!].name} returns on ${sqName(move.to)}.`;
      case 'salvation': return `${who}. ${computer ? 'The enemy’s' : 'Your'} lost ${pieces[move.drop!].name} returns on ${sqName(move.to)}.`;
      case 'morphp': case 'morph': case 'morphb': return `${who}. The ${at(move.from)} becomes ${article(pieces[move.promo!].name)} ${pieces[move.promo!].name} and stays on ${sqName(move.to)}.`;
      case 'curse': return `${who}. ${computer ? 'Your' : 'The enemy'} ${piece} moves from ${sqName(move.from)} to ${sqName(move.to)}.`;
    }
    return `${who}. ${sentence(before, { ...move, power: undefined, via: undefined }, computer, false, compact)}`;
  }
  if (move.shove) return `The ${nameOf(before.board[move.shove.from])} moves to ${sqName(move.shove.to)} and ${own} Ogre ends on ${sqName(move.to)}.`;
  if (move.swap) return `${actor} ends on ${sqName(move.to)} and ${own} ${nameOf(before.board[move.to])} ends on ${sqName(move.from)}.`;
  if (move.castle) return `${actor} ends on ${sqName(move.to)} and ${own} Rook ends on ${sqName(move.castle.to)}.`;
  if (move.from === move.to && move.captures.length) {
    const hit = `${typeOf(before.board[move.from]) === K ? 'captures' : 'shoots'} the ${at(move.captures[0])}`;
    // A Paladin that shoots with Control leaves the board as after its own captures.
    return move.selfRemove ? `${actor} ${hit}; both leave the board.` : `${actor} stays on ${sqName(move.from)} and ${hit}.`;
  }
  const promo = move.promo ? ` and becomes ${article(pieces[move.promo].name)} ${pieces[move.promo].name}` : '';
  if (move.captures.length) {
    const victims = move.captures.map(at).join(', then the ');
    if (move.selfRemove) return `${actor} captures the ${victims}; both leave the board.`;
    if (compact && computer && move.captures.at(-1) === move.to) return `${piece} captures the ${victims}${promo}.`;
    return `${actor} captures the ${victims} and ends on ${sqName(move.to)}${promo}.`;
  }
  return `${compact && computer ? piece : actor} moves from ${sqName(move.from)} to ${sqName(move.to)}${promo}.`;
}
export const biteLine = (_before: Position, square: number, optional = false) => `Your Beast captures on ${sqName(square)}${optional ? '; you can capture again' : ''}.`;
/** The latest capture offers a continuation only when both the stop and the next capture are legal. */
export function draftSentences(draft: DraftTurn, card = false): string[] {
  return [...draft.steps.map(step => sentence(step.before, step.move, false, card)), ...draft.captures.map((square, i) => biteLine(draft.now, square, i === draft.captures.length - 1 && draft.canFinish && draft.targets(draft.previewMove!.from).length > 0))];
}
/** Follow each marked piece. A changed square alone is not an expired effect. */
export function effectEndLines(rules: GameRules, before: Position, move: Move, after: Position, viewer: Color = 0): string[] {
  const next = boardStates(rules, after), groups = new Map<string, { effect: string; whose: string; lines: string[] }>();
  for (const state of boardStates(rules, before)) {
    const sq = followSq(move, state.sq);
    if (next.some(n => n.kind === state.kind && n.owner === state.owner && n.sq === sq)) continue;
    const effect = ({ freeze: 'Freeze', ward: 'Ice Wall', firewall: 'Firewall', 'holy-light': 'Holy Light', mercy: 'Mercy' })[state.kind];
    const whose = colorOf(state.code) === viewer ? 'your' : 'the enemy', key = `${state.kind}:${state.owner}`;
    const group = groups.get(key) ?? { effect, whose, lines: [] }; groups.set(key, group);
    if (sq < 0 || !after.board[sq]) group.lines.push(`${effect} ends; ${whose} ${nameOf(state.code)} on ${sqName(state.sq)} leaves the board.`);
    else if (state.kind === 'freeze') group.lines.push(`${effect} ends; ${whose} ${nameOf(after.board[sq])} can move again.`);
    else group.lines.push(`${effect} ends for ${whose} ${nameOf(after.board[sq])} on ${sqName(sq)}.`);
  }
  return [...groups.values()].map(g => g.lines.length === 1 ? g.lines[0] : `${g.effect} ends for ${g.lines.length} ${g.whose === 'your' ? 'of your' : 'enemy'} pieces.`);
}
export const squareLabel = (pos: Position, square: number) => `${sqName(square)}${pos.board[square] ? ` ${colorOf(pos.board[square]) ? 'Black' : 'White'} ${pieces[typeOf(pos.board[square])].name}` : ' empty'}`;
/** The player side names the owner. The turn side keeps the duration of a staged effect. */
export function stateDescriptions(rules: GameRules, pos: Position, player: Color = 0, turn: Color = pos.turn): { squares: number[]; line: string }[] {
  const at = (sq: number) => `${colorOf(pos.board[sq]) !== player ? 'Bot’s' : 'your'} ${nameOf(pos.board[sq])} on ${sqName(sq)}`;
  const out = boardStates(rules, pos).map(state => {
    const when = turn !== state.owner ? 'this turn' : `${state.owner !== player ? 'your' : 'Bot’s'} next turn`;
    let line: string;
    if (state.kind === 'freeze') line = `Frozen: ${at(state.sq)} cannot move on ${when}.`;
    // No power protects a king from check.
    else if (typeOf(state.code) === K) line = `Firewall: ${at(state.sq)} can still be checkmated.`;
    else if (state.kind === 'ward' || state.kind === 'firewall') line = `${state.kind === 'ward' ? 'Ice Wall' : 'Firewall'}: ${at(state.sq)} cannot be captured on ${when}.`;
    else line = `${state.kind === 'holy-light' ? 'Holy Light' : 'Mercy'}: ${at(state.sq)} cannot be captured${state.exception === 'pawn' ? ', except by a pawn,' : ''} while next to the King on ${sqName(state.source!)}.`;
    return { squares: [state.sq], line };
  });
  if (rules.inCheck(pos)) for (const check of checkersOf(rules, pos)) out.push({ squares: [check.sq, check.king], line: `Check: ${at(check.sq)} attacks ${at(check.king)}.` });
  return out;
}
/** Each active mark and when it ends. `player`: the person's side. */
export const effectLines = (pos: Position, rules: GameRules, player: Color = 0): string[] => stateDescriptions(rules, pos, player).map(state => state.line);
/** Step text reads the drawn candidate, including its optional later destination. */
export function routeLine(marks: PlainMarks): string {
  return marks.steps.length ? `Haste. One way: ${marks.steps.map(step => `Move ${step.number}: ${sqName(step.square)}.`).join(' ')} The second move is optional.` : '';
}
/** The Versus card for a screen reader: each king and its power. */
export const versusLine = (you: string, youPower: string, rival: string, rivalPower: string) =>
  `Your ${you}${youPower ? ` with ${youPower}` : ''} faces the ${rival}${rivalPower ? ` with ${rivalPower}` : ''}.`;

export const kingLabel = (name: KingName | undefined, side: Color) =>
  name ? `${kingDisplayName(name)} King` : side ? 'Shadow King' : 'Spirit King';

/** A match line with the name of the king across the board. */
export const kingWords = (line: string, king: string) => line.replace(/\bBot’s king\b/gi, 'Bot')
  .replace(/([.!?] |)\bBot\b/g, (_, stop: string, at: number) => `${stop}${stop || !at ? 'The' : 'the'} ${king}`);
/** The other side has one name on the match page: the one that stands beside his picture (27 December). `who` begins a sentence: "The Shadow King", or the name of a person. Rules about any enemy piece stay as they are. */
export const oneName = (line: string, who: string) => {
  const name = (start: boolean) => start ? who : who.replace(/^The /, 'the ');
  const king = who.startsWith('The '), him = king ? line.replace(/\b(?:(T)he|the) enemy King\b/g, (_, t?: string) => name(!!t)).replace(/\bTheir King\b/g, () => who) : line; // not "the Shadow King’s King"
  const said = him.replace(/\b(T|t)he enemy’s\b/g, (_, t: string) => `${name(t === 'T')}’s`).replace(/\b(T|t)he enemy (?=[A-Z])/g, (_, t: string) => `${name(t === 'T')}’s `)
    .replace(/\b(?:(Y)our opponent|(y)our opponent|(T)he opponent|(t)he opponent|(O)pponent)\b/g, (_, a?: string, _b?: string, c?: string, _d?: string, e?: string) => name(!!(a ?? c ?? e)))
    .replace(/\bTheir (?=[A-Z]|power|cards)/g, () => `${name(true)}’s `);
  return king ? said.replace(/\btheir (?=pieces|King)/g, 'his ') : said;
};
/** The same line where no king has a name: a puzzle, a link scene and the Gauntlet. */
export const theirWords = (line: string) => line.replace(/([.!?] |)\bBot\b(’s|)/g, (_, stop: string, own: string, at: number) =>
  stop + (stop || !at ? own ? 'Their' : 'The opponent' : own ? 'their' : 'the opponent'));
/** The Bot king ended a lost match (yield.ts). */
export const crownLine = (rival: string) => `The ${rival} gave up.`;
/** After a first crown: the next match, against another King. */
/** Look back with the one slider (after/look.ts). */
/** The answer of a Daily puzzle (after/answer.ts). */
export const answerWords = { title: lessonWords.answer, back: 'Earlier', on: 'Later', again: 'Try again', start: 'The start of the puzzle.' };
export const lookWords = { title: 'Look back', play: 'Play from here', hide: 'Hide match', sure: 'Hide for good?', again: 'Try again', moves: 'Moves', close: 'Back to the match', start: 'Before the first move.' };
/** The hanging cloth that asks before a match is left (after/cloth.ts). */
export const leaveWords = { title: 'Leave the match?', stay: 'Stay', go: 'Leave' };
/** The page with the clip of a match (shelf/clip-page.ts). */
export const clipWords = { title: 'The last two turns', share: 'Share', save: 'Save', saved: 'Saved', ready: 'The clip is ready.', daily: 'Daily puzzle', close: 'Back', mate: 'Checkmate' };
export const playKing = (king: string) => `Play the ${king}`;
/** The result card separates the outcome from its cause. `crown`: the Bot king gave up, so the player wins. */
export function resultText(status: string, resigned: boolean | 'crown', losingSide: number, player: Color = 0, timedOut = false, rival: string = text.computer) {
  if (resigned === 'crown') return { title: 'You win', cause: crownLine(rival) };
  const title = resigned || status === 'checkmate' && losingSide === player ? 'You lose' : status === 'checkmate' ? 'You win' : 'Draw';
  // A king speaks when a match ends; the Bot without a king, and everything about you, stays plain.
  const speaks = rival !== text.computer;
  const cause = resigned ? timedOut ? speaks ? '“Your time ran out. The match is mine.”' : 'Your time ran out.' : 'You resigned.' : status === 'checkmate' ? 'Checkmate.' : ({
    stalemate: losingSide === player ? 'You cannot move, and you are not in check.' : speaks ? '“My side cannot move, and I am not in check.”' : 'Bot cannot move, and is not in check.',
    draw50: speaks ? '“100 turns, no capture, no pawn move. I fell asleep.”' : '100 actions without a capture or pawn move.', drawRepetition: 'The same position came 3 times.', drawMaterial: 'Neither side can checkmate.' } as Record<string, string>)[status] ?? '';
  return { title, cause };
}
/** The solo result sheet: both players, the side of the rematch (the sides swap) and the numbers of the game. */
export const resultSheet = (facts: { moves: number; captures: number; playedMs: number }, player: Color, level: string, rival?: string) => ({
  players: `You · ${player ? 'Black' : 'White'} / ${rival ? `${rival} · ${level}` : `${level} Bot`}`, next: `Play ${player ? 'White' : 'Black'}`,
  facts: facts.moves ? [[String(facts.moves), facts.moves === 1 ? 'Move' : 'Moves'], [String(facts.captures), facts.captures === 1 ? 'Capture' : 'Captures'],
    facts.playedMs < 60_000 ? ['< 1', 'min'] : [String(Math.floor(facts.playedMs / 60_000)), facts.playedMs < 120_000 ? 'Minute' : 'Minutes']] : [],
});

// Stage "reading": the reading area of the game screen (launch decisions 17 to 22). The viewer is the player's side.
export const readingText = {
  pickKing: 'Tap your King.', pickOwn: 'Choose one of your pieces.', pickEnemy: 'Choose an enemy piece.', pickAny: 'Choose a marked piece.',
  cancelCard: 'The card is back in your hand.', cancelPower: 'You did not use the power.', possible: 'Possible result:',
  yourPower: 'Your power', computerPower: 'Bot’s power', capturePush: 'Capture or push?', returns: 'Choose the piece that returns.', newPiece: 'Choose the new piece.', mirror: 'Choose the card that Mirror copies.', way: 'Choose one.',
  mustMove: 'Move a piece to keep your King safe.',
};
const EFFECT_NAME = { freeze: 'Freeze', ward: 'Ice Wall', firewall: 'Firewall', 'holy-light': 'Holy Light', mercy: 'Mercy' } as const;
export interface EffectGroup { key: string; summary: string; details: { squares: number[]; line: string }[] }
/** One group for each source: the effect and its owner, or the Guards. Each detail keeps its exact square line. */
export function effectGroups(rules: GameRules, pos: Position, turn: Color = pos.turn, viewer: Color = 0): EffectGroup[] {
  const lines = stateDescriptions(rules, pos, viewer, turn), groups = new Map<string, EffectGroup & { owner: number; kind: keyof typeof EFFECT_NAME }>();
  boardStates(rules, pos).forEach((state, i) => {
    const key = `${state.kind}:${state.owner}`;
    if (!groups.has(key)) groups.set(key, { key, owner: state.owner, kind: state.kind, summary: '', details: [] });
    groups.get(key)!.details.push(lines[i]);
  });
  const out: EffectGroup[] = [...groups.values()].map(({ key, owner, kind, details }) => {
    const n = new Set(details.flatMap(d => d.squares)).size;
    return { key, summary: `${owner === viewer ? 'You' : 'Bot'}: ${EFFECT_NAME[kind]} ${kind === 'freeze' ? 'stops' : 'protects'} ${n} ${n === 1 ? 'piece' : 'pieces'}.`, details };
  });
  return out;
}
/** Each check in the position, for either king, with its attacker and king squares. `mine`: the viewer's king is attacked. */
export function checkLines(rules: GameRules, pos: Position, viewer: Color = 0, rival?: string): { mine: boolean; lines: string[] } {
  const at = (sq: number) => {
    const piece = nameOf(pos.board[sq]);
    const theirs = rival && piece === 'King' ? rival : `${rival ?? 'Bot'}’s ${piece}`;
    return `${colorOf(pos.board[sq]) === viewer ? 'your ' + piece : theirs} on ${sqName(sq)}`;
  };
  const lines = ([viewer, viewer ^ 1] as Color[]).flatMap(side => {
    const checked = { ...pos, turn: side };
    if (!rules.inCheck(checked)) return [];
    const attackers = checkersOf(rules, checked), power = rules.rules.kings[side ^ 1]?.power;
    const mercy = side === viewer && rules.rules.kings[side]?.power === 'Mercy' && !rules.rules.mercyCaptures
      && attackers.find(({ sq, king }) => adjacent(sq, king) && ![P, G].includes(typeOf(pos.board[sq])));
    const lines = attackers.map(({ sq, king }) => {
      const type = typeOf(pos.board[sq]);
      if (side === viewer && power === 'DeathTouch' && type === K) return `Check: Death Touch from ${sqName(sq)} reaches your King on ${sqName(king)}.`;
      if (side === viewer && power === 'Darkness' && type === P && rules.rules.darknessMoves) return `Check: the pawn on ${sqName(sq)} attacks straight ahead with Darkness.`;
      return `Check: ${at(sq)} attacks ${at(king)}.`;
    });
    if (mercy) {
      const index = attackers.indexOf(mercy);
      lines.splice(index, 1);
      lines.unshift(`Check from the ${nameOf(pos.board[mercy.sq])} on ${sqName(mercy.sq)}.`, mercyCheck);
    }
    return lines;
  });
  return { mine: rules.inCheck({ ...pos, turn: viewer }), lines };
}
const passive: Partial<Record<string, { types: number[]; line: string }>> = {
  Mercy: { types: [K], line: 'this King moves up to 2 squares.' },
  DeathTouch: { types: [K], line: 'this King captures without leaving its square.' },
  Darkness: { types: [P], line: 'this pawn moves diagonally too, but captures only straight ahead.' },
  March: { types: [P], line: 'this pawn can move 2 squares if both are empty.' },
  Leap: { types: [R, B, Q], line: 'this piece can jump over friendly pawns.' },
};
/** The lines for one selected or inspected piece: each effect on its square, and an always-on power that changes how it moves. */
export function selectionLines(rules: GameRules, pos: Position, square: number, turn: Color = pos.turn, viewer: Color = 0): string[] {
  const code = pos.board[square];
  if (!code) return [];
  const lines = boardStates(rules, pos).flatMap((state, i) => state.sq === square ? [stateDescriptions(rules, pos, viewer, turn)[i].line] : []);
  const side = colorOf(code) as Color, power = rules.rules.kings[side]?.power, rule = power && passive[power];
  if (power && rule && rule.types.includes(typeOf(code)) && !usesAllowed(power, rules.rules)) lines.push(`${side === viewer ? 'Your' : 'Bot’s'} ${POWER_NAME[power]}: ${rule.line}`);
  return lines;
}
/** Mercy, opened: the rings on the board belong to the last sentence. The short line has no room for it. */
export const mercyOpen = '1 or 2 squares. Captures only pawns and Guards. Only pawns capture your pieces next to him.';
/** The next step of an armed power or card, from its legal moves: an actor first, or one target square. */
export function armedStep(moves: readonly Move[], pos: Position, actor: number | null, viewer: Color = 0): string {
  const direct = (m: Move) => m.from === m.to && !m.captures.length && !m.pass;
  if (!moves.length) return text.armed;
  if (moves.every(direct)) { // a card that lands on one square: whose piece stands there?
    if (moves.every(m => typeOf(pos.board[m.from]) === K && colorOf(pos.board[m.from]) === viewer)) return readingText.pickKing;
    const on = new Set(moves.map(m => pos.board[m.from] ? colorOf(pos.board[m.from]) : null));
    return on.size > 1 || on.has(null) ? text.armed : on.has(viewer) ? readingText.pickOwn : readingText.pickEnemy;
  }
  if (actor != null) {
    const its = moves.filter(m => m.from === actor), name = pieces[typeOf(pos.board[actor])]?.name;
    return !name || !its.length || its.every(direct) ? text.armed : its.every(m => m.captures.length) ? `The ${name} captures which piece?` : `Where does the ${name} go?`;
  }
  const sides = new Set(moves.filter(m => !direct(m)).map(m => colorOf(pos.board[m.from])));
  return sides.size > 1 ? readingText.pickAny : sides.has(viewer) ? readingText.pickOwn : readingText.pickEnemy;
}
export const cancelLine = (kind: 'piece' | 'power' | 'card') => kind === 'card' ? readingText.cancelCard : readingText.cancelPower;
/** The board marks legal targets. Give the reason for picking one, then the next action. */
const actionCue: Partial<Record<CardName, string>> = {
  Freeze: 'Freeze an enemy. It can still give check.',
  IceWall: 'Choose one of your pieces to protect.',
  Strike: 'Choose a piece to move like a Queen. No capture.',
  Mimic: 'Move a piece like another of yours. No capture.',
  Haste: 'Choose a piece to move twice. No captures.',
  Flight: 'Choose a piece to fly to your half.',
  Sacrifice: 'Choose a pawn to replace with a lost piece.',
  March: 'Choose a pawn to move 2 squares.',
  Leap: 'Choose a Rook, Bishop or Queen to jump.',
  Salvation: 'Choose where a lost piece returns.',
  MirrorB: 'Copy a card. You keep that card.',
  Firewall: 'Tap your King.',
  EarthQuake: 'Tap a square to push the pieces around it.',
  Burn: 'Choose the piece that captures.',
  FireStarter: 'Choose the piece that captures on the enemy’s first row.',
  Control: 'Choose a piece. It moves like your piece next to it.',
  Rally: 'Choose the first of 2 pieces. No captures.',
  MorphP: 'Choose a pawn. It becomes a Knight or a Bishop.',
  Vault: 'Choose a Rook, Bishop or Queen to jump.',
  Curse: 'Choose an enemy piece to move.',
  CrashLanding: 'Choose a piece to fly. No King or pawn.',
  GiftRing: 'Choose a piece to give.',
  SkyLift: 'Choose 2 pieces of different kinds to swap.',
};
/** The piece that acts is chosen, by the player or because only one can: what it can do now. */
const targetStep: Partial<Record<CardName, string | ((piece: string) => string)>> = {
  CrashLanding: () => 'Tap a marked gap between two enemies.',
  SkyLift: piece => `Swap the ${piece} with which piece?`,
  Flight: piece => piece === 'Pawn' ? 'Choose an empty square in your half, past your first row.' : 'Choose an empty square in your half.',
  Leap: piece => `Where does the ${piece} land?`,
  Vault: piece => `Where does the ${piece} land?`,
  Burn: 'Tap an enemy on a centre square.',
  Mimic: 'Move it like another of your pieces. No capture.',
  Control: 'Move it like your piece next to it.',
  Strike: 'Move it like a Queen. No capture.',
};
export function targetCue(id: CardName, moves: readonly Move[], pos: Position, actor: number | null, viewer: Color) {
  // A piece that this card cannot move is no actor: the first step stands.
  if (moves.length && actionCue[id] && !moves.some(move => move.from === actor)) return actionCue[id]!;
  const step = targetStep[id];
  if (actor != null && moves.length && step) return typeof step === 'string' ? step : step(pieces[typeOf(pos.board[actor])]?.name ?? 'piece');
  return armedStep(moves, pos, actor, viewer);
}

/** After a free action (a mark that does not end the turn): what is possible next. */
export function freeLine(action: string, canFinish: boolean, canMove: boolean, checks = false): string {
  const still = checks && /Freeze$/.test(action) ? 'It can still give check. ' : /Firewall$/.test(action) ? 'Your King can still be checkmated. ' : '';
  if (!canFinish) return still + readingText.mustMove;
  return `${still}${canMove ? 'Move a piece, or end your turn.' : 'No move left. End your turn.'}`;
}
/** The computer's power, in the third person. The copy table's lines speak to the owner. */
export const opponentLines: Partial<Record<PowerName, string>> = {
  Freeze: 'Bot can make your piece miss its next turn.', IceWall: 'Bot can protect a piece from capture for 1 turn.',
  Strike: 'Bot can move a piece like a Queen, without a capture.', Haste: 'Bot can move 1 piece once or twice, without captures.',
  Flight: 'Bot can fly a piece to any empty square in its own half.', Sacrifice: 'Bot can turn a pawn into a lost piece.',
  March: 'Bot’s pawns can move 2 empty squares ahead.', Leap: 'Bot’s Rook, Bishop or Queen can jump over friendly pawns.',
  HolyLight: 'Your pawns cannot check Bot’s King. His pieces on his 4 sides are safe.', Mercy: 'Bot’s King moves 1 or 2 squares. Only your pawns can capture pieces next to him.',
  DeathTouch: 'Bot’s King captures pieces next to him without moving.', Darkness: 'Bot’s King moves 1 or 2. His pawns also move diagonally, capture only ahead.',
} satisfies Record<PowerName, string>;
/** The rule of a power in one match. A match that began before the first update keeps the long reach of Death Touch (rules/readings.ts, `wall`). */
export const powerLine = (power: PowerName, rules: Pick<Rules, 'deathTouchReach'>, opponent = false): string => power === 'DeathTouch' && rules.deathTouchReach
  ? `${opponent ? 'Bot’s ' : ''}King captures in place, next to him or 2 ahead or back if clear.` : (opponent ? opponentLines : powerLines)[power]!;
/** The longer rules of the Bot's power while a match is set up. His scroll in a match has one line on a wide phone or a small window. */
const setupLines: Partial<Record<PowerName, string>> = {
  Mercy: 'Bot’s King moves 1 or 2 squares, captures only pawns and Guards. Only your pawns capture pieces next to him.',
  Darkness: 'Bot’s King moves 1 or 2 squares. His pawns also move diagonally, capture only ahead.',
};
/** The rule of a power while a match is set up. */
export const setupLine = (power: PowerName, own: boolean): string => own ? powerLines[power]! : setupLines[power] ?? opponentLines[power]!;
/** A short label for one choice of several actions at one square. */
export function choiceLabel(before: Position, move: Move, card = false): string {
  if (move.promo) return pieces[move.promo].name;
  if (move.drop) return pieces[move.drop].name;
  if (move.via) return spentName(move);
  if (move.captures.length) return `${move.from === move.to ? 'Shoot' : 'Capture'} ${move.captures.map(sqName).join(', then ')}`;
  return sentence(before, move, false, card);
}
/** The prompt above a choice of several actions at one square. */
export function choicePrompt(moves: readonly Move[]): string {
  if (moves.some(m => m.shove) && moves.some(m => !m.shove)) return readingText.capturePush;
  if (moves.every(m => m.drop)) return readingText.returns;
  if (moves.every(m => m.promo)) return readingText.newPiece;
  if (moves.every(m => m.via)) return readingText.mirror;
  if (moves.every(m => m.captures.length)) return readingText.way;
  return text.choiceFirst;
}

// Stage "readingb": the new labels of the B reading area (runs/review/reading-lab/design.md, marked "new" there).
export const readingBText = { rivalCards: 'Bot’s cards', used: 'Used', notNow: 'Not now', computerTurn: 'Bot’s turn' };

/** The shared New game panel (owner playtest decisions 88 to 93). */
export const panelText = {
  more: 'More options', speed: 'Speed Play', speedOff: 'No clock.', eachTurn: 'Each turn', wholeMatch: 'Whole match', tryPowers: 'Try king powers', tryAll: 'Try cards', inviteLink: 'Get invite link',
  opponent: 'Opponent', player: 'Player', options: 'Match options', pieces: 'Pieces', powers: 'With powers', cards: 'With cards',
  allPieces: 'All pieces', pool: 'Choose pieces', poolLock: 'Keep at least 7 pieces.',
  arrangement: 'Lineup order', random: 'Random', manual: 'Manual',
  randomLine: 'The pieces on your first row start in a random order.',
  manualLine: 'Arrange your lineup on the board before the first move.',
  yourKing: 'Your king', power: 'King power', unavailable: 'With cards, the powers of this king come as cards.',
  changedKing: (from: string, to: string, own: boolean) => `The ${from} cannot use cards. You ${own ? 'play as' : 'face'} the ${to}.`,
  changedKings: (own: string, bot: string) => `Neither king can use cards. You are the ${own} and face the ${bot}.`,
  changedPower: (from: string, king: string, to: string) => `${from} cannot be used with cards. The ${king} has ${to}.`,
  cardLine: (names: readonly string[]) => names.length === 4 ? `Your 4 cards: ${names.slice(0, 3).join(', ')} and ${names[3]}.` : '4 random cards.',
  needFour: 'Choose at least 4 cards.',
  opponentKing: 'Opponent king', randomKing: 'Random king', locked: 'Locked',
  botKing: 'Enemy king', cardsOn: 'Play with cards',
  // The one line at the top of each popup (docs/RULES.md §4 and §5). The New game screen itself has no such line.
  cardsIntro: 'You both get the same 4 cards. Use each once, 1 per turn.',
  cardPoolLine: (names: readonly string[]) => names.length === 4
    ? `Both players get ${names.slice(0, 3).join(', ')} and ${names[3]}.`
    : `${names.length} cards in the deck.`,
  cardPoolLock: 'You need 4 cards. Add one before you remove one.',
  send: 'Send link', byName: 'Invite by name', back: 'Back', loading: 'Opening online play…', onlineFailed: 'Online play cannot load. Check your connection and try again.', siteData: 'To play online, let this browser save data for King Down.',
} as const;
/** The same board step for a solo game and each online seat (owner playtest 90). */
export const arrangeText = {
  title: 'Arrange your lineup', instruction: 'Tap 2 pieces to swap.',
  keys: 'Arrows move along your lineup. Enter or Space picks and swaps.',
  ready: 'Ready', confirming: 'Confirming your choice…', legal: 'Tap Ready to start.', wait: 'Ready. Waiting for the other player.',
  choose: 'Choose a piece in your lineup.', selected: 'Choose a second piece.',
};
