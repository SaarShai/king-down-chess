import { afterEach, expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';
import { pieceGuide } from '../../read';
import { A, B, G, K, KINGS, L, M, N, O, P, Q, R, S, type PieceType } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { RELEASED_CARDS } from '../../content/cards';
import { diagramFor, learningEntry, type LearnSubject } from './learning';
import { effectEndLines, opponentLines, pieces, resultSheet, resultText } from './texts';
import { Game } from '../../game';
import { DraftTurn } from './turn';
import { refusalForTap } from './refusals';
import { parseSq } from '../../rules/engine';
import { markHintSeen, readHints, resetHints } from './hints';

const context = new GameRules(POWERS_BALANCED);
// The short line says what it does; the full rule, one tap away, keeps every exception.
const pieceLimit: Record<number, RegExp> = {
  [P]: /last row/, [N]: /Jumps over pieces/, [B]: /block its path/, [R]: /block its path/, [Q]: /block it/,
  [K]: /safe.*Only Kings capture Guards/, [A]: /Moves 1 square.*Only shots capture, exactly 2 straight or diagonally ahead over pieces/,
  [S]: /captures next to it and moves there, up to 3 times/, [G]: /Never captures.*Only a King/, [M]: /Moves or captures 1 square.*Swaps with friendly pieces.*your King too/,
  [O]: /Pushes friend or foe 1 square and follows.*Never a King/, [L]: /over your pieces.*No check.*Leaves after capturing a non-pawn/,
};
const resourceLimit: Record<string, RegExp> = {
  Freeze: /miss(es)? its next turn/, IceWall: /cannot be captured next turn|protect a piece from capture for 1 turn/,
  Strike: /like a Queen, without a capture/, Haste: /without captures/, Flight: /any empty square in (your|its own) half/,
  Sacrifice: /pawn into a (piece you lost|lost piece)/, March: /pawns can move 2 empty squares ahead/, Leap: /Rook, Bishop or Queen (jumps|can jump) over (friendly|Bot’s) pawns/,
  HolyLight: /awns cannot check (your|Bot’s) King\. .*ieces on his 4 sides are safe/, Mercy: /captures only pawns and Guards\. Only pawns capture your pieces next to him|moves 1 or 2 squares\. Only your pawns can capture pieces next to him/,
  DeathTouch: /captures pieces next to him without moving/, Darkness: /1 or 2( squares)?\. .*also move diagonally,( but)? capture only ahead/,
  Salvation: /lost piece.*first row/, MirrorB: /without losing it/, Firewall: /Nobody can capture your pieces next turn/, EarthQuake: /push the pieces around it/,
  Burn: /like a Queen.*4 centre squares/, FireStarter: /like a Queen.*enemy’s first row/, Control: /like your piece next to it/, Rally: /different pieces, without captures/,
  MorphP: /Knight or a Bishop/, Mimic: /like another of your pieces, without a capture/, Vault: /Rook, Bishop or Queen jumps over 1 piece/,
  Curse: /enemy piece 1 square/, SkyLift: /2 of your pieces of different kinds/,
};
const exceptions: Record<string, RegExp[]> = {
  [P]: [/path must be (clear|empty)/], [N]: [/cannot capture a Guard/], [B]: [/cannot capture a Guard/], [R]: [/cannot capture a Guard/], [Q]: [/cannot capture a Guard/],
  [K]: [/never ends in check/], [A]: [/never a Guard/], [L]: [/Enemy pieces block/, /never gives check/, /leaves the board/], [G]: [/Ogre can push it/],
  [M]: [/first or last row/, /cannot capture a Guard/], [S]: [/when your King is safe/], [O]: [/cannot push a King/, /must be empty/],
  Freeze: [/not the king/, /can still give check/], IceWall: [/not the king/, /can still push/], Strike: [/except a pawn or the king/], Haste: [/optional/], Flight: [/not the king/, /not to your first row/],
  Sacrifice: [/not a pawn or guard/], March: [/capture diagonally/], Leap: [/still block the path/], HolyLight: [/not diagonally/], Mercy: [/captures only a pawn or guard/, /except by pawns/],
  DeathTouch: [/all 8 squares/], Darkness: [/capture only straight ahead/, /must be empty/], Salvation: [/not a pawn or guard/], MirrorB: [/never Mirror/], Firewall: [/Pushes and checkmate still work/],
  EarthQuake: [/Kings stay/, /frozen piece/], Burn: [/No pawn, guard or king/], FireStarter: [/No pawn, guard or king/], Control: [/No pawns, kings/],
  Rally: [/optional/], MorphP: [/frozen pawn cannot/], Mimic: [/No pawns or kings/], Vault: [/1 piece only/], Curse: [/King/, /pawn/], SkyLift: [/pawn/i, /king/i],
};
const subjects: LearnSubject[] = [
  ...Object.keys(pieces).map(type => ({ kind: 'piece' as const, type: +type as PieceType })),
  ...Object.values(KINGS).flat().map(id => ({ kind: 'power' as const, id })),
  ...RELEASED_CARDS.map(card => ({ kind: 'card' as const, id: card.id })),
];
it.each(subjects)('V1: the short rule states the main exception: $kind $id $type', subject => {
  const entry = learningEntry(subject, context);
  const limit = subject.kind === 'card' && subject.id === 'March' ? /2 empty squares ahead\. Not from its start row/ : subject.kind === 'piece' ? pieceLimit[subject.type] : resourceLimit[subject.id];
  expect(entry.short).toMatch(limit);
  if (subject.kind !== 'piece' && subject.id === 'Haste') expect(entry.short).toContain('A push counts as a move.');
  expect(entry.full.length).toBeGreaterThan(20);
  for (const rule of exceptions[subject.kind === 'piece' ? subject.type : subject.id]) expect(`${entry.full} ${entry.limits}`).toMatch(rule);
});
it.each([0, 1] as const)('V5: the Pawn words and legal example follow Darkness on side %s', side => {
  const kings = [...context.rules.kings] as [typeof context.rules.kings[0], typeof context.rules.kings[1]];
  kings[side] = { king: 'Shadow', power: 'Darkness' };
  const rules = new GameRules({ ...POWERS_BALANCED, kings });
  const subject: LearnSubject = { kind: 'piece', type: P };
  const entry = learningEntry(subject, rules, undefined, side);
  expect(pieceGuide(rules, P, side).captures).toBe('Captures only straight ahead.');
  expect(pieceGuide(rules, P, side ? 0 : 1).captures).toContain('diagonally');
  expect(entry.short).toContain('captures only straight ahead');
  expect(entry.full).toContain('Captures only straight ahead.');
  expect(entry.full).not.toMatch(/Capture[s]? .*diagonal/i);
  const demo = diagramFor(subject, side, rules), frame = demo.frames[0];
  expect(demo.text).toContain('captures straight ahead');
  expect(frame.move!.captures).toEqual([frame.move!.to]);
  expect(frame.move!.from % 8).toBe(frame.move!.to % 8);
  expect(demo.rules.legalMoves(frame.before)).toContainEqual(frame.move);
});
it('V3: an expired Firewall gives one count for each source', () => {
  const demo = diagramFor({ kind: 'card', id: 'Firewall' }), before = demo.frames[0].after;
  const after = { ...before, marks: undefined }, move = { from: 0, to: 0, captures: [], pass: true as const };
  expect(effectEndLines(demo.rules, before, move, after)).toEqual(['Firewall ends for 3 of your pieces.']);
  expect(effectEndLines(demo.rules, before, move, after, 1)).toEqual(['Firewall ends for 3 enemy pieces.']);
});
afterEach(() => vi.unstubAllGlobals());
it('T3: the Symbols hint uses the existing once-only store and Reset hints', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  resetHints(); markHintSeen('view:symbols');
  expect(readHints().has('view:symbols')).toBe(true);
  resetHints(); expect(readHints().has('view:symbols')).toBe(false);
});

it('V5: a refused Pawn tap also uses the active Darkness capture rule', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Shadow', power: 'Darkness' }, null] });
  game.load(game.context.fromFen('7k/7p/8/8/8/8/P7/7K w - - 0 1'));
  expect(refusalForTap(new DraftTurn(game), parseSq('a2'), parseSq('h3'))).toContain('capture straight ahead');
});

it.each(Object.values(KINGS).flat())('the bot preview keeps the limit of %s', power => {
  expect(opponentLines[power]).toMatch(resourceLimit[power]);
  // "Your" is the player who reads it, never the owner of the power.
  expect(opponentLines[power]).toMatch(/Bot/);
});
it.each([0, 1] as const)('King help and its legal example use the power on side %s', side => {
  for (const power of ['Mercy', 'Darkness', 'DeathTouch'] as const) {
    const kings = [...context.rules.kings] as [typeof context.rules.kings[0], typeof context.rules.kings[1]];
    kings[side] = { king: power === 'Mercy' ? 'Spirit' : 'Shadow', power };
    const rules = new GameRules({ ...POWERS_BALANCED, kings }), subject: LearnSubject = { kind: 'piece', type: K };
    const entry = learningEntry(subject, rules, undefined, side), demo = diagramFor(subject, side, rules), frame = demo.frames[0], move = frame.move!;
    expect(entry.short).not.toBe(pieces[K].short);
    const guide = pieceGuide(rules, K, side);
    expect(guide.captures).toMatch(power === 'Mercy' ? /pawns and Guards/ : power === 'Darkness' ? /1 square/ : /in place/);
    expect(pieceGuide(rules, K, side ? 0 : 1).moves).toBe('Moves 1 square in any direction.');
    expect(entry.full).toMatch(power === 'Mercy' ? /1–2 squares/ : power === 'Darkness' ? /2 squares/ : /stays on its square/);
    expect(entry.limits).toContain(power === 'Mercy' ? 'except by pawns' : power === 'Darkness' ? 'empty' : 'stays on its square');
    expect(demo.rules.rules.kings[side]?.power).toBe(power);
    expect(demo.rules.legalMoves(frame.before)).toContainEqual(move);
    if (power === 'DeathTouch') { expect(move.from).toBe(move.to); expect(move.captures).toHaveLength(1); }
    else expect(Math.max(Math.abs(move.from % 8 - move.to % 8), Math.abs((move.from >> 3) - (move.to >> 3)))).toBe(2);
  }
});

it('reads the winning side and the result cause from the final game state', () => {
  expect(resultText('checkmate', false, 1)).toEqual({ title: 'You win', cause: 'Checkmate.' });
  expect(resultText('checkmate', false, 1, 1)).toEqual({ title: 'You lose', cause: 'Checkmate.' });
  expect(resultText('playing', true, 0)).toEqual({ title: 'You lose', cause: 'You resigned.' });
  for (const side of [0, 1] as const) {
    expect(resultText('drawMaterial', false, 0, side)).toEqual({ title: 'Draw', cause: 'Neither side can checkmate.' });
  }
});

it('the result sheet names both players, the next side and three numbers from the saved facts', () => {
  expect(resultSheet({ moves: 7, captures: 1, playedMs: 179_999 }, 0, 'Friendly')).toEqual({
    players: 'You · White / Friendly Bot', next: 'Play Black',
    facts: [['7', 'Moves'], ['1', 'Capture'], ['2', 'Minutes']],
  });
  expect(resultSheet({ moves: 1, captures: 0, playedMs: 5_000 }, 0, 'Friendly').facts).toEqual([['1', 'Move'], ['0', 'Captures'], ['< 1', 'min']]);
  expect(resultSheet({ moves: 0, captures: 0, playedMs: 0 }, 1, 'Fierce')).toMatchObject({ players: 'You · Black / Fierce Bot', next: 'Play White' });
});

it('shows the match cost and limits before a player chooses cards without powers', async () => {
  const { gameConfig } = await import('../../rules/game-config');
  const { cardPreview, cardText, powerText, powersRules, ruleLine } = await import('../../powers-ui');
  const preview = powersRules();
  const hand = ['Freeze', 'IceWall', 'Strike', 'Firewall'] as const;
  const match = new GameRules(gameConfig('match').baseRules(undefined, [...hand])).rules;
  for (const card of hand) {
    expect(cardPreview(card).cost).toBe(card === 'Strike' ? '' : 'Free');
    expect(cardPreview(card).line).toBe(ruleLine(cardText(card, match)));
  }
  for (const id of Object.values(KINGS).flat()) {
    expect(ruleLine(powerText(id, preview))).not.toMatch(/\b(takes?|taken|own|Computer)\b/i);
  }
  for (const { id } of RELEASED_CARDS) {
    expect(ruleLine(cardText(id, preview))).not.toMatch(/\b(takes?|taken|own|Computer)\b/i);
  }
});

it('explains a refused enemy target after the player has selected a piece', async () => {
  const { refusalReason } = await import('./help/reasons');
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('7k/8/8/8/8/2p5/2A5/7K w - - 0 1'));
  const draft = new DraftTurn(game);
  expect(refusalReason({ draft, player: 0 }, { kind: 'board', source: parseSq('c2'), square: parseSq('c3') })?.line).toMatch(/2 squares|two squares/);
});

it.each(['ward', 'firewall'] as const)('a free %s does not spend the other card', async power => {
  const { refusalReason } = await import('./help/reasons');
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [[power === 'ward' ? 'IceWall' : 'Firewall', 'Freeze'], []] });
  const draft = new DraftTurn(game);
  draft.stage(draft.legal.find(m => m.power === power)!);
  expect(refusalReason({ draft, player: 0 }, { kind: 'card', index: 1, key: 'freeze' })?.line).toBe('One card per turn.');
});

it('matches the pawn clip to the double step after a Flight home', async () => {
  const { CLIPS } = await import('../clips/clips');
  const rules = new GameRules({ ...POWERS_BALANCED, hands: [['Flight'], []] });
  const pos = rules.fromFen('7k/8/8/2P5/8/8/8/7K w - - 0 1');
  const after = rules.makeMove(pos, rules.legalMoves(pos).find(m => m.power === 'flight' && m.to === parseSq('c2'))!);
  const reply = rules.legalMoves(after).find(m => m.from === parseSq('h8'))!;
  expect(rules.legalMoves(rules.makeMove(after, reply))).toContainEqual(expect.objectContaining({ from: parseSq('c2'), to: parseSq('c4') }));
  expect(CLIPS.find(c => c.id === 'pawn')?.say?.join(' ')).toMatch(/start row/i);
});

it('keeps the web turn button out of the shared Beast rule', () => {
  expect(pieceGuide(context, S).special).toContain('You can stop early if your king is safe.');
  expect(learningEntry({ kind: 'piece', type: S }, context).full).toContain('If your king is safe, tap End turn to stop.');
});

it('gives one second at zero and no increment for the opening turn', async () => {
  const { newClock, SoloClock, speedSentence, speedAtZero } = await import('./solo-clock');
  const clock = new SoloClock(newClock('fast')!);
  expect(clock.turnEnd(0).gainedMs).toBe(0);
  clock.start();
  clock.setRunning(true, 0);
  expect(clock.expired(180000)).toBe(false);
  expect(clock.expired(181000)).toBe(true);
  expect(speedSentence('fast')).toContain('plus 3 seconds after each turn except your first');
  expect(speedAtZero('turn30')).toBe('No move? You lose 1s after zero.');
});

it('a lesson miss gives no answer and makes no change to the position', async () => {
  const { SealRound } = await import('./seals');
  const { judgeSeal } = await import('./first/sequence');
  const round = new SealRound(2), start = round.game.pos;
  expect(round.game.playLan(['Sc8xb7'])).toBe(1);
  expect(judgeSeal(round)).toEqual({ kind: 'miss' });
  expect(round.game.pos).toBe(start);
});

it('calls the card Lift and keeps the same saved action and spoken inputs', async () => {
  const { cardName } = await import('../../powers-ui');
  const { cardLabel } = await import('../../gauntlet/cards');
  const { cardOf } = await import('../../rules/registry');
  const { CLIPS } = await import('../clips/clips');
  const { matchMove } = await import('../../muse/match-words');
  const { moveWords } = await import('../../muse/board-words');
  const clip = CLIPS.find(c => c.id === 'skylift')!;
  expect(clip.hand?.[0]).toBe('SkyLift');
  expect([clip.name, cardOf('SkyLift')?.name, cardLabel('SkyLift'), cardName('SkyLift')]).toEqual(['Lift', 'Lift', 'Lift', 'Lift']);
  const ctx = new GameRules({ ...POWERS_BALANCED, hands: [['SkyLift'], []] });
  const p = ctx.fromFen(clip.fen), legal = ctx.legalMoves(p).map(m => ctx.toLan(p, m));
  for (const label of ['Lift', 'Use Lift', 'Sky Lift', 'SkyLift']) {
    expect(matchMove(ctx.rules, clip.fen, legal, label + ' b1 f3')).toMatchObject({ kind: 'one', move: { id: '!K:b1<>f3' } });
  }
  expect(moveWords(ctx.rules, clip.fen, '!K:b1<>f3')).toBe('White uses Lift to swap the rook on b1 and the knight on f3.');
});

it('fits all 22 lesson prompts in their original space and uses the current names', async () => {
  const { CAMPAIGN } = await import('../../puzzles/campaign');
  const { SealRound } = await import('./seals');
  const goals = [new SealRound(0).instruction, new SealRound(2).instruction, ...CAMPAIGN.map(step => step.goal)];
  const limits = [24, 44, 45, 48, 37, 46, 46, 52, 55, 44, 48, 42, 50, 53, 49, 51, 46, 40, 37, 45, 31, 33];
  expect(goals).toHaveLength(limits.length);
  for (const [i, goal] of goals.entries()) {
    expect(goal.length, goal).toBeLessThanOrEqual(limits[i]);
    expect(goal.split(/\s+/).length, goal).toBeLessThanOrEqual(12);
    expect(goal).not.toMatch(/\b(?:take|takes|taking|took|taken|own|computer|vault|sky\s*lift)\b/i);
  }
  expect(goals[0]).toBe('Tap Archer, then Queen.');
  expect(goals[15]).toBe('Mate in 1. Lift swaps 2 of your pieces.');
});

it('keeps the reviewed lessons and their exceptions together, with a separate narrow prompt', async () => {
  const { CAMPAIGN } = await import('../../puzzles/campaign');
  const { lessonLine, lessonText } = await import('../lesson-words');
  const { default: catalogue } = await import('../lesson-words.json');
  const { SealRound } = await import('./seals');
  expect(Object.keys(catalogue)).toHaveLength(116);
  expect(Object.values(catalogue).filter(text => 'second' in text)).toHaveLength(43);
  for (const { puzzle, goal } of CAMPAIGN) {
    const wide = lessonLine(puzzle.id, goal, false);
    expect(wide).toBe(lessonText(puzzle.id)?.line);
    expect(wide).toMatch(/^Mate in [12]\. /);
    expect(wide.split(/\s+/).length).toBeLessThanOrEqual(14);
    expect(wide.length).toBeLessThanOrEqual(71);
    expect(lessonLine(puzzle.id, goal, true)).toBe(goal);
  }
  expect(new SealRound(1).seal.goal).toBe('Checkmate in 1');
  expect(lessonText('tc-a2-beast-three-in-a-row')?.line).toBe('Mate in 1. Your Beast can capture up to three times.');
  expect(lessonText('card/SkyLift')?.second).toBe('No pawns or kings.');
  expect(lessonText('state/wrong')?.line).toBe('Not this move.');
});
