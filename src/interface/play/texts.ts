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
import type { CardName, KingName } from '../../rules/rules';
import { POWER_NAME, cardName, usesAllowed } from '../../powers-ui';
import type { PowerName } from '../../rules/engine';
import type { ReleasedCardId } from '../../content/cards';

// The copy table supplies short lines. The shared current content supplies full rules.
const pieceContext = new GameRules();
const piece = (type: PieceType, name: string, short: string) => {
  const guide = pieceGuide(pieceContext, type);
  const full = [guide.moves, guide.captures, guide.special].filter(Boolean).join(' ').replace(/\bTakes\b/g, 'Captures').replace(/\btakes\b/g, 'captures').replace(/\btaken\b/g, 'captured').replace(/\btake\b/g, 'capture').replace('Select "Stop here" to end the chain.', 'Select End turn to end the chain.');
  const extra = type === P ? ' The path must be clear. No en passant in this game.' : type === K ? ' Stay out of attack. No castling in this game.' : '';
  return { name, short, full: full + extra };
};
export const pieces: Record<number, { name: string; short: string; full: string }> = {
  [P]: piece(P, 'Pawn', 'Move forward. Capture diagonally. Promote on the last row.'),
  [N]: piece(N, 'Knight', 'Move two squares, then one across. Can jump over pieces.'),
  [B]: piece(B, 'Bishop', 'Move diagonally. Pieces block the path.'),
  [R]: piece(R, 'Rook', 'Move straight. Pieces block the path.'),
  [Q]: piece(Q, 'Queen', 'Move straight or diagonally. Pieces block it.'),
  [K]: piece(K, 'King', 'Move one safe square. Only a king can capture a Guard.'),
  [A]: piece(A, 'Archer', 'Step one square. Or stay and shoot over pieces: 2 straight, or 2 diagonally ahead.'),
  [S]: piece(S, 'Beast', 'Step one square, or capture next to it up to 3 times.'),
  [G]: piece(G, 'Guard', 'Step one square, never capture. Only a king can capture it.'),
  [M]: piece(M, 'Maester', 'Step, capture or swap with a friend.'),
  [O]: piece(O, 'Ogre', 'Step or capture one square. Or push a piece (no king) into empty space and follow.'),
  [L]: piece(L, 'Paladin', 'Moves like a Queen and jumps its own pieces. No check. Dies if it captures a non-pawn.'),
};
/** Short lines of the powers and cards, by engine ID. The Vault card shows as "Hop" (cardName). */
export const powerLines: Partial<Record<CardName, string>> = {
  Freeze: 'Stop an enemy (no king) for one turn. It still gives check.', IceWall: 'Protect a piece, not the king; a push still works.',
  Strike: 'Move like a queen, no capture. Not with a pawn or king.', Haste: 'Move one piece once or twice, without captures.',
  Flight: 'Move any piece but the king to an empty square in your half.', Sacrifice: 'Turn one of your pawns into a piece you lost (not a Guard).',
  March: 'Pawns can always move 2 squares ahead, if both are empty.', Leap: 'Jump a Rook, Bishop or Queen over your own pawns.',
  HolyLight: 'Pawns cannot check your king. No enemy can capture on its 4 sides.', Mercy: 'King moves 1–2. Captures: pawn, Guard. Only pawns capture beside him.',
  DeathTouch: 'King captures without moving: 1 away, or 2 ahead or back if clear.', Darkness: 'King moves 1–2. Pawns go ahead or diagonally, capture only ahead.',
  Salvation: 'Return a lost piece (not a pawn or Guard) to your first row.', MirrorB: 'Copy another card in your hand; that card stays.',
  Firewall: 'Enemies cannot capture next turn, but can push or checkmate.', EarthQuake: 'Tap a square: pieces around it move away. Kings stay.',
  Burn: 'Capture as a queen on d4 e4 d5 e5. Not with pawn, Guard, king.', FireStarter: 'Capture on the enemy’s first row. Not with a pawn, Guard or king.',
  Control: 'Move or capture like your piece next to it. No pawn or king.', Rally: 'Move one or two different pieces, without captures.',
  MorphP: 'Change your pawn into a Knight or Bishop; it stays here.', Mimic: 'Move like another of your pieces. No capture, pawn or king.',
  Vault: 'Hop a Rook, Bishop or Queen over exactly one piece.', Curse: 'Move an enemy one square. No king. No pawn to an end row.',
  SkyLift: 'Swap two of your pieces of different types; no pawn or king.',
} satisfies Record<PowerName | ReleasedCardId, string>;
export const cardLine = (card: CardName): string => card === 'March'
  ? 'A pawn off its start row can move two empty squares ahead.' : powerLines[card] ?? '';
/** The result line of an online rematch. A rematch swaps the sides (src/match/service.ts); seat 0 plays White. */
export function rematchLine(rematch: Rematch, seat: Color): string {
  const side = `You play ${seat ? 'White' : 'Black'} next.`;
  return rematch === 'mine' ? `Waiting for a reply. ${side}` : rematch === 'theirs' ? `Rematch offered. ${side}` : rematch === 'declined' ? 'Rematch declined.' : '';
}
export const text = {
  guide: 'Guide', signIn: 'Sign in', settings: 'Settings', settingsLabel: 'Settings',
  openingGoal: 'Checkmate their king to win.', goalHelp: 'Attack their king so no move can save it.',
  newArmy: 'Same lineup for both sides. Tap a piece to see its moves.',
  homeLabel: 'Home', backTo: (place: string) => `Back to ${place}`, kings: 'Kings', cards: 'Cards', rules: 'Rules',
  yourCards: 'Your cards', cardsLeft: (n: number) => `${n} ${n === 1 ? 'card' : 'cards'} left`, unlimited: 'Unlimited', yourGames: 'Your games', showAllGames: 'Show all games',
  rematchHint: 'Select Rematch to play at the same level.', casual: 'Friendly', clever: 'Focused', club: 'Fierce', computerFailed: 'Bot cannot play. Open Menu and select Home.', title: 'King Down', intro: 'Chess with new pieces. Checkmate wins.', army: 'This game’s lineup', level: 'Bot level', playBot: 'Play against the Bot', pieces: 'Pieces', computer: 'Bot', you: 'You', menu: 'Menu', undo: 'Undo', replay: 'Replay', finish: 'End turn', send: 'Send turn', close: 'Close',
  setup: 'Game', withPowers: 'With powers', withCards: 'With cards', withBoth: 'With powers and cards',
  noPowers: 'Kings have no powers. Players have no cards.', powersNote: 'Each king has one power. Players have no cards.', cardsNote: 'Both players get the same four cards. Kings have no powers.', bothNote: 'Each king has an always-on power. Both players get the same four cards.',
  ready: 'Your turn.', first: 'Your turn. You move first.', firstMinute: 'Tap a piece to see how it moves.', draft: '', notFinal: '', check: 'Check. Your king is attacked.', thinking: 'Bot is thinking…', choose: 'Choose a piece, then a marked square.', staged: 'Your move is ready. Tap End turn, or Undo to change it.', continue: 'Capture again, or select End turn.', endChain: 'No more captures.', mustContinue: 'Capture again to keep your king safe.', noStep: 'No step to undo.', needMove: 'Complete a legal move first.', choiceFirst: 'Choose an action, or cancel.', wait: 'Bot is choosing its action.', sent: 'This turn is final. Bot now plays.', invalid: 'Select one of your pieces first.', final: 'The game is over.', cancel: 'Cancel', take: 'Capture', push: 'Push', promote: 'Promote to', coordinates: 'Coordinates', sound: 'Sound', on: 'On', motion: 'Motion speed', thinkPause: 'Pause before bot moves', normal: 'Normal', fast: 'Fast', off: 'Off', home: 'Back to home', resign: 'Resign', resignTitle: 'Resign this game?', resignCause: 'Bot wins.', resignStaged: 'Bot wins. Your unfinished move will be discarded.', keepPlaying: 'Keep playing', rematch: 'Play again', newGame: 'New game', result: 'Game result', win: 'You win. Checkmate.', loss: 'Bot wins. Checkmate.', resigned: 'Bot wins. You resign.', outOfTime: 'Bot wins. Out of time.', timePlayed: 'Time! Your turn ended.', clockLabel: 'Your clock', clockFree: 'Not started', clockPaused: 'Paused', stalemate: 'Draw. No move left, and no check.', draw50: 'Draw. Too long without a capture.', drawRepetition: 'Draw. The same position, three times.', drawMaterial: 'Draw. Neither side can checkmate.', noMoves: 'This piece has no legal action.', blocked: 'Blocked for now', kingSwap: 'Step, capture or swap one square. Or swap with your King along your first row.', undone: 'Last step removed.', loading: 'Loading the board.', loadFailed: 'The board cannot load. Reload the page.', last: 'Last action', steps: 'Turn steps', shortcuts: 'On the board, arrows move and Enter selects. Shift+Enter commits a staged turn. On the board and turn controls, Z undoes or replays and M toggles sound. Escape clears.', commitHint: 'Shift+Enter to end your turn.', sendHint: 'Shift+Enter to send your turn.', openBoard: 'Open board', small: 'This view is too small for the board.',
  pieceView: 'Pieces', figures: 'Figures', symbols: 'Symbols',
  boardStyle: 'Board style', papercraft: 'Paper', painted: 'Painted', pixel: 'Pixel',
  hand: 'Hand', ribbon: 'Ribbon', power: 'power', card: 'card', alwaysOnShort: 'Always on',
  versus: 'VS', king: 'King',
  resume: 'Continue', newTitle: 'Start a new game?', newCause: 'Your saved game ends.', keepGame: 'Keep my game',
  kept: 'A game from the earlier version cannot open here yet. It is kept.', cannotSave: 'This device cannot save the game.',
  otherTab: 'Your saved game changed in another tab. Load the newer game to continue.',
  keptFull: 'This game cannot open here. Another kept game uses the copy space. Both games stay saved.',
  armed: 'Choose a target.', spent: 'You have already used this.', alwaysOn: 'Always on. It needs no tap.', left: 'left', noTarget: 'No legal target now.', notYet: 'You cannot use it at this step.', again: 'Move it again, or select End turn.', noneLeft: 'No second move. Select End turn.', another: 'Move another piece, or select End turn.', after: 'Now make your move.', effects: 'Effects', history: 'Move history', noHistory: 'No action yet.', stagedTurn: 'This turn', 
};

export const guideTabLabels = [text.pieces, text.kings, text.cards, text.rules] as const;

const article = (name: string) => /^[aeiou]/i.test(name) ? 'an' : 'a';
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

export function chainPrompt(draft: DraftTurn): string {
  const max = draft.game.rules.beastChainMax;
  const count = max ? `${draft.beastCaptures} of ${max}. ` : '';
  return count + (!draft.canFinish ? text.mustContinue : draft.targets(draft.previewMove!.from).length ? text.continue : text.endChain);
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
      detail = `Move ${actor}${draft.canFinish ? ', or finish here' : ''}.`;
    } else if (canMove) detail = draft.canFinish ? 'Move a piece, or finish here.' : 'Move a piece to keep your king safe.';
  }
  return { title: detail ? title : `${title}. ${steps.length > 1 ? 'Ready' : 'Staged'}`, detail };
}

/** The hand and the selected card must always agree, including a Mirror with only one legal price. */
export function costTag(moves: readonly Move[], rules: GameRules['rules']): 'free' | 'turn' | 'copy' {
  const free = (move: Move) => move.power === 'growthb' || rules.markFree && isMarkTag(move.power);
  if (!moves.some(free)) return 'turn';
  return moves.every(free) ? 'free' : 'copy';
}

/** The words for a cost, or nothing for a card that uses the turn. */
export function armedCost(moves: readonly Move[], rules: GameRules['rules']): string {
  const cost = costTag(moves, rules);
  return cost === 'free' ? 'Free + move' : cost === 'turn' ? '' : 'Costs what the copied card costs';
}

/** Position-specific reasons supplement the board's check, spent-card and wrong-turn messages. */
export function cardCondition(draft: DraftTurn, id: CardName, online = false): string {
  const { rules } = draft.game, pos = draft.now, side = pos.turn;
  const first = rules.fromMove[id];
  if (first && moveNumber(pos) < first) return `Available from move ${first}.`;
  if (id === 'Burn' && !online) {
    const occupied = CAPITAL.some(sq => pos.board[sq] && colorOf(pos.board[sq]) !== side);
    return occupied ? 'Nothing to capture with it now.' : 'No enemy stands on d4, e4, d5 or e5.';
  }
  if (id === 'Sacrifice' || id === 'Salvation') {
    const reserve = pos.lost?.slice(side * 16, side * 16 + 16);
    if (!reserve?.some(count => count > 0)) return 'Needs a lost piece.';
    if (!reserve.some((count, type) => count > 0 && returnable(type))) return 'Pawns and Guards cannot return.';
    if (id === 'Salvation') return 'Needs an empty square on your first row.';
    if (!pos.board.some(code => code && colorOf(code) === side && typeOf(code) === P)) return 'Needs one of your pawns.';
    if (rules.sacrificeBehind) return 'You must have fewer pieces, counting neither pawns nor kings.';
  }
  const conditions: Partial<Record<CardName, string>> = {
    Freeze: 'Needs an enemy other than the king.', IceWall: 'Needs a piece other than your king.',
    March: 'Needs a pawn off its start row with two clear squares ahead.', Leap: 'Needs a legal target beyond your pawn.',
    Burn: 'Needs a new capture on d4, e4, d5 or e5.', FireStarter: 'Needs a new capture on the enemy’s first row.',
    Vault: 'Needs a legal target beyond one piece.', MirrorB: 'Needs another playable card in your hand.',
    SkyLift: 'Needs two types of piece free to swap. No pawns, no kings.', MorphP: 'No pawn can change now.',
    Flight: 'No piece can fly now.', Strike: 'No piece can use Strike now.',
    Control: 'No piece can copy a move from its neighbour.', Mimic: 'No piece has a new move to copy.',
    EarthQuake: 'Needs a piece with room to be pushed.', Curse: 'No enemy can be moved now.',
    Haste: 'Needs a legal first move for Haste.', Rally: 'Needs a legal move without a capture.',
  };
  return conditions[id] ?? 'No legal target for this card.';
}
/** One sentence for one engine action, after the copy table. `card`: the side spends cards, not a king power. */
export function sentence(before: Position, move: Move, computer = false, card = false, compact = false, rival = 'The rival'): string {
  if (move.pass) return '';
  const piece = nameOf(before.board[move.from]);
  const at = (square: number) => `${nameOf(before.board[square])} on ${sqName(square)}`;
  const actor = computer ? `The rival's ${piece}` : `Your ${piece}`;
  const own = computer ? "the rival's" : 'your';
  if (move.power) {
    const who = computer ? `${rival} ${card ? 'plays' : 'uses'} ${spentName(move)}` : `You ${card ? 'play' : 'use'} ${spentName(move)}`;
    switch (move.power) {
      // A Paladin and a Guard never give check, so the line does not say that a frozen one can.
      case 'freeze': return `${who}. ${computer ? 'Your' : 'The'} ${at(move.from)} cannot act on ${computer ? 'your' : 'its'} next turn${[L, G].includes(typeOf(before.board[move.from])) ? '' : '; it still checks'}.`;
      case 'ward': return `${who}. ${computer ? `You cannot capture the ${at(move.from)} next turn` : `Your ${at(move.from)} cannot be captured on the rival’s next turn`}.`;
      case 'firewall': return `${who}. ${computer ? 'You cannot capture any piece next turn' : 'Your pieces cannot be captured on the rival’s next turn'}.`;
      case 'quake': case 'quakeb': return `${who} on ${sqName(move.from)}. ${(move.pushes ?? []).map(p => `The ${at(p.from)} moves to ${sqName(p.to)}`).join('; ')}.`;
      case 'sacrifice': return `${who}. ${computer ? "The rival's" : 'Your'} Pawn on ${sqName(move.from)} leaves and ${own} lost ${pieces[move.promo!].name} returns on ${sqName(move.to)}.`;
      case 'salvation': return `${who}. ${computer ? "The rival's" : 'Your'} lost ${pieces[move.drop!].name} returns on ${sqName(move.to)}.`;
      case 'morphp': case 'morph': case 'morphb': return `${who}. The ${at(move.from)} becomes ${article(pieces[move.promo!].name)} ${pieces[move.promo!].name} and stays on ${sqName(move.to)}.`;
      case 'curse': return `${who}. ${computer ? 'Your' : "The rival's"} ${piece} moves from ${sqName(move.from)} to ${sqName(move.to)}.`;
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
    const whose = colorOf(state.code) === viewer ? 'your' : "the rival's", key = `${state.kind}:${state.owner}`;
    const group = groups.get(key) ?? { effect, whose, lines: [] }; groups.set(key, group);
    if (sq < 0 || !after.board[sq]) group.lines.push(`${effect} ends; ${whose} ${nameOf(state.code)} on ${sqName(state.sq)} leaves the board.`);
    else if (state.kind === 'freeze') group.lines.push(`${effect} ends; ${whose} ${nameOf(after.board[sq])} can move again.`);
    else group.lines.push(`${effect} ends for ${whose} ${nameOf(after.board[sq])} on ${sqName(sq)}.`);
  }
  return [...groups.values()].map(g => g.lines.length === 1 ? g.lines[0] : `${g.effect} ends for ${g.lines.length} of ${g.whose} pieces.`);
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
    else line = `${state.kind === 'holy-light' ? 'Holy Light' : 'Mercy'}: ${at(state.sq)} cannot be captured${state.exception === 'pawn' ? ', except by a pawn,' : ''} while beside the King on ${sqName(state.source!)}.`;
    return { squares: [state.sq], line };
  });
  if (rules.inCheck(pos)) for (const check of checkersOf(rules, pos)) out.push({ squares: [check.sq, check.king], line: `Check: ${at(check.sq)} attacks ${at(check.king)}.` });
  return out;
}
/** Each active mark and when it ends. `player`: the person's side. */
export const effectLines = (pos: Position, rules: GameRules, player: Color = 0): string[] => stateDescriptions(rules, pos, player).map(state => state.line);
/** Step text reads the drawn candidate, including its optional later destination. */
export function routeLine(marks: PlainMarks): string {
  return marks.steps.length ? `Candidate Haste route. ${marks.steps.map(step => `Step ${step.number}: ${sqName(step.square)}.`).join(' ')} The second move is optional.` : '';
}
/** The Versus card for a screen reader: each king and its power. */
export const versusLine = (you: string, youPower: string, rival: string, rivalPower: string) =>
  `Your ${you}${youPower ? ` with ${youPower}` : ''} faces the ${rival}${rivalPower ? ` with ${rivalPower}` : ''}.`;

export const kingLabel = (name: KingName | undefined, side: Color) =>
  name ? `${kingDisplayName(name)} King` : side ? 'Shadow King' : 'Spirit King';

/** A match line with the name of the king across the board. */
export const kingWords = (line: string, king: string) => line.replace(/\bBot’s king\b/gi, 'Bot')
  .replace(/([.!?] |)\bBot\b/g, (_, stop: string, at: number) => `${stop}${stop || !at ? 'The' : 'the'} ${king}`);
/** The same line where no king has a name: a puzzle, a link scene and the Gauntlet. */
export const theirWords = (line: string) => line.replace(/([.!?] |)\bBot\b(’s|)/g, (_, stop: string, own: string, at: number) =>
  stop + (stop || !at ? own ? 'Their' : 'The rival' : own ? 'their' : 'the rival'));
/** The Bot king ended a lost match (yield.ts). */
export const crownLine = (rival: string) => `The ${rival} gave up his crown.`;
/** The result card separates the outcome from its cause. `crown`: the Bot king gave up his crown, so the player wins. */
export function resultText(status: string, resigned: boolean | 'crown', losingSide: number, player: Color = 0, timedOut = false, rival: string = text.computer) {
  if (resigned === 'crown') return { title: 'You win', cause: crownLine(rival) };
  const title = resigned || status === 'checkmate' && losingSide === player ? 'You lose' : status === 'checkmate' ? 'You win' : 'Draw';
  const cause = resigned ? timedOut ? 'Out of time.' : 'You resigned.' : status === 'checkmate' ? 'Checkmate.' : ({ stalemate: 'No move left, and no check.', draw50: 'Too long without a capture.', drawRepetition: 'The same position, three times.', drawMaterial: 'Neither side can checkmate.' } as Record<string, string>)[status] ?? '';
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
  pickKing: 'Tap your king.', pickOwn: 'Choose one of your pieces.', pickEnemy: 'Choose an enemy piece.', pickAny: 'Choose a marked piece.',
  cancelCard: 'You cancel the card.', cancelPower: 'You cancel the power.', possible: 'Possible result:',
  yourPower: 'Your power', computerPower: 'Bot’s power', capturePush: 'Capture or push?', returns: 'Choose the piece that returns.', newPiece: 'Choose the new piece.', mirror: 'Choose the card that Mirror copies.', way: 'Choose one.',
  mustMove: 'Move a piece to keep your king safe.',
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
  Mercy: { types: [K], line: 'this King steps up to two squares.' },
  DeathTouch: { types: [K], line: 'this King captures without leaving its square.' },
  Darkness: { types: [P], line: 'this Pawn steps diagonally too, but captures only straight ahead.' },
  March: { types: [P], line: 'this Pawn can move two squares if both are empty.' },
  Leap: { types: [R, B, Q], line: 'this piece can jump over its own pawns.' },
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
export const mercyOpen = 'Moves 1–2. Captures only pawns and Guards. Only pawns can capture the pieces beside your King.';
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
  Strike: 'Pick a piece to move like a Queen. No capture.',
  Mimic: 'Move a piece like another of yours. No capture.',
  Haste: 'Pick a piece to move twice. No captures.',
  Flight: 'Pick a piece to fly to your half.',
  Sacrifice: 'Pick a pawn to trade for a lost piece.',
  March: 'Choose a pawn to move two squares.',
  Leap: 'Choose a Rook, Bishop or Queen to jump.',
  Salvation: 'Choose where a lost piece returns.',
  MirrorB: 'Copy a card. Keep the original.',
  Firewall: 'Tap your King.',
  EarthQuake: 'Push pieces away from the target.',
  Burn: 'Tap your piece that will capture.',
  FireStarter: 'Choose a piece to attack the enemy’s first row.',
  Control: 'Pick a piece to move like the one beside it.',
  Rally: 'Pick the first of two pieces. No captures.',
  MorphP: 'Change a pawn into a Knight or Bishop.',
  Vault: 'Choose a Rook, Bishop or Queen to jump.',
  Curse: 'Choose an enemy piece to move.',
  SkyLift: 'Choose two different pieces to swap.',
};
/** The piece that acts is chosen, by the player or because only one can: what it can do now. */
const targetStep: Partial<Record<CardName, string | ((piece: string) => string)>> = {
  SkyLift: piece => `Swap the ${piece} with which piece?`,
  Flight: piece => `Where does the ${piece} land?`,
  Leap: piece => `Where does the ${piece} land?`,
  Vault: piece => `Where does the ${piece} land?`,
  Burn: 'Tap an enemy on d4, e4, d5 or e5.',
  Mimic: 'Move it like another type you own. No capture.',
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
export function freeLine(action: string, canFinish: boolean, canMove: boolean): string {
  if (!canFinish) return readingText.mustMove;
  return canMove ? `Move a piece, or end with ${action}.` : `Select End turn to end with ${action}.`;
}
/** The computer's power, in the third person. The copy table's lines speak to the owner. */
export const opponentLines: Partial<Record<PowerName, string>> = {
  Freeze: 'Bot can stop an enemy (no king) for one turn. It still gives check.', IceWall: 'Bot can protect a piece, not the king; a push still works.',
  Strike: 'Bot can move like a queen, no capture. Not with a pawn or king.', Haste: 'Bot can move one piece once or twice, without captures.',
  Flight: 'Bot can move any piece but the king to an empty square in its half.', Sacrifice: 'Bot can turn one of its pawns into a piece it lost (not a Guard).',
  March: 'Bot’s pawns can always move 2 squares ahead, if both are empty.', Leap: 'Bot can jump a Rook, Bishop or Queen over its own pawns.',
  HolyLight: 'No pawn checks Bot’s king. No enemy can capture on its 4 sides.', Mercy: 'Bot’s king moves 1–2. Captures: pawn, Guard. Only pawns capture beside him.',
  DeathTouch: 'Bot’s king captures without moving: 1 away, or 2 ahead or back if clear.', Darkness: 'Bot’s king moves 1–2. Its pawns go ahead or diagonally, capture only ahead.',
} satisfies Record<PowerName, string>;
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
  more: 'More options', speed: 'Speed Play', speedOff: 'No clock.', eachTurn: 'Quick turns', wholeMatch: 'Whole match', tryPowers: 'Try king powers', tryAll: 'Try cards', inviteLink: 'Get invite link',
  opponent: 'Opponent', player: 'Player', options: 'Game options', pieces: 'Pieces', powers: 'With powers', cards: 'With cards',
  allPieces: 'All pieces', pool: 'Piece pool', poolLock: 'Keep at least 7 pieces in the pool.',
  arrangement: 'Lineup order', random: 'Random', manual: 'Manual',
  randomLine: 'The pieces on your first row start in a random order.',
  manualLine: 'Arrange your lineup on the board before the first move.',
  yourKing: 'Your king', power: 'King power', unavailable: "With cards, this king's powers come as cards.",
  changedKing: (from: string, to: string, own: boolean) => `The ${from} cannot use cards. You ${own ? 'play as' : 'face'} the ${to}.`,
  changedKings: (own: string, bot: string) => `Neither king can use cards. You are the ${own} and face the ${bot}.`,
  changedPower: (from: string, king: string, to: string) => `${from} cannot be used with cards. The ${king} has ${to}.`,
  cardLine: (names: readonly string[]) => names.length === 4 ? `Your 4 cards: ${names.slice(0, 3).join(', ')} and ${names[3]}.` : 'Randomized 4 cards hand.',
  needFour: 'You must select at least 4 cards',
  opponentKing: 'Opponent king', randomKing: 'Random king', locked: 'Locked',
  botKing: 'Enemy king', cardsOn: 'Play with cards',
  // The one line at the top of each popup (docs/RULES.md §4 and §5). The New game screen itself has no such line.
  cardsIntro: 'You both get the same four cards. Use each once, one per turn.',
  cardPoolLine: (names: readonly string[]) => names.length === 4
    ? `Both players get ${names.slice(0, 3).join(', ')} and ${names[3]}.`
    : `${names.length} cards in the deck.`,
  cardPoolLock: 'Add a card before you remove a locked card.',
  send: 'Send link', byName: 'Invite by name', back: 'Back', loading: 'Opening online play…', onlineFailed: 'Online play cannot load. Check your connection and try again.', siteData: 'Online play needs this browser to allow site data.',
} as const;
/** The same board step for a solo game and each online seat (owner playtest 90). */
export const arrangeText = {
  title: 'Arrange your lineup', instruction: 'Tap two pieces to swap.',
  keys: 'Arrows move along your lineup. Enter or Space picks and swaps.',
  ready: 'Ready', confirming: 'Confirming your choice…', legal: 'Select Ready to start.', wait: 'Ready. Wait for the other player.',
  choose: 'Choose a piece in your lineup.', selected: 'Choose a second piece.',
};
