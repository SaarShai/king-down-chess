import { readFileSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
vi.mock('./motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { Game } from '../../game';
import { POWERS_BALANCED } from '../../rules/rules';
import { A, O, P, R, parseSq } from '../../rules/engine';
import { DraftTurn } from './turn';
import { previewMarks } from './marks';
import { armedCost, costTag, cardCondition, cardLine, effectLines, kingLabel, kingWords, lostNames, oneName, returnLine, theirWords, opponentLines, rematchLine, resultSheet, resultText, stateDescriptions, routeLine, sentence, text } from './texts';

it('reads the turn cost from the legal actions, including a mixed Mirror hand and whole-turn marks', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['MirrorB', 'Freeze', 'Haste'], []] });
  const draft = new DraftTurn(game);
  draft.arm('mirrorb');
  expect(armedCost(draft.armedMoves, game.rules)).toBe('Uses your move if the copied card does');
  draft.arm('freeze');
  expect(armedCost(draft.armedMoves, game.rules)).toBe('You can still move');
  expect(armedCost(draft.armedMoves, { ...game.rules, markFree: false })).toBe('');
  draft.arm('haste');
  expect(armedCost(draft.armedMoves, game.rules)).toBe('');
});

it('shows how much Mirror costs before a player spends it, using the legal copies', () => {
  for (const [cards, tag] of [
    [['Freeze'], 'free'],
    [['Haste'], 'turn'],
    [['Haste', 'Freeze'], 'copy'],
    // Salvation cannot return a piece at the start. It must not make the price look variable.
    [['IceWall', 'Salvation'], 'free'],
  ] as const) {
    const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['MirrorB', ...cards], []] });
    const draft = new DraftTurn(game);
    const copies = draft.legal.filter(move => move.via === 'mirrorb');
    expect(copies.length, cards.join(', ')).toBeGreaterThan(0);
    expect(costTag(copies, game.rules), cards.join(', ')).toBe(tag);
    expect(costTag(copies, { ...game.rules, markFree: false })).toBe('turn');
    expect(draft.armed).toBeNull();
  }
});

it('identifies the missing reserve, a full back rank, and a card still waiting for its turn', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Salvation', 'Sacrifice', 'Haste'], []], fromMove: { Haste: 5 } });
  const draft = new DraftTurn(game);
  expect(cardCondition(draft, 'Salvation')).toBe('You have not lost a piece yet.');
  expect(cardCondition(draft, 'Sacrifice')).toBe('You have not lost a piece yet.');
  expect(cardCondition(draft, 'Haste')).toBe('You can use it from move 5.');
  const lost = Array(32).fill(0); lost[P] = 1; game.load({ ...game.pos, lost });
  expect(cardCondition(draft, 'Salvation')).toBe('Pawns and Guards cannot return.');
  lost[A] = 1; game.load({ ...game.pos, lost });
  expect(cardCondition(draft, 'Salvation')).toBe('Your first row is full.');
});

it('omits empty result stats and shows elapsed time for short played games', () => {
  const facts = (moves: number, playedMs: number) => resultSheet({ moves, captures: 0, playedMs }, 0, 'Friendly').facts;
  expect(facts(0, 65_000)).toEqual([]);
  for (const ms of [0, 59_999]) expect(facts(1, ms).at(-1)).toEqual(['< 1', 'min']);
  expect(facts(2, 60_000).at(-1)).toEqual(['1', 'Minute']);
});

it('uses the public names for pieces, captures, the bot and difficulty levels', () => {
  expect(text.intro).toMatch(/\bnew pieces\b/i);
  expect([text.take, text.computer, text.casual, text.clever, text.club])
    .toEqual(['Capture', 'Bot', 'Friendly', 'Focused', 'Fierce']);
  expect(Object.values(text).filter(value => typeof value === 'string' && /\b(?:computer|fairy pieces)\b/i.test(value))).toEqual([]);
});

it('names a king Spirit King or Shadow King when Powers are off (owner, 2026-11-29)', () => {
  expect(kingLabel(undefined, 0)).toBe('Spirit King');
  expect(kingLabel(undefined, 1)).toBe('Shadow King');
  expect(kingLabel('Stratus', 0)).toBe('Sky King');
});

it.each([['g', 'Guard'], ['l', 'Paladin']])('does not say that a frozen %s still checks: a %s never gives check', (code, name) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] });
  game.load(game.context.fromFen(`7k/7p/${code}7/8/8/8/7P/K7 w - - 0 1`));
  const draft = new DraftTurn(game); draft.arm('freeze');
  const [freeze] = draft.at(parseSq('a6'), parseSq('a6'));
  expect(sentence(game.pos, freeze)).toBe(`You use Freeze. The ${name} on a6 misses its next turn.`);
});

it('names a power use and its active effect with the turn that ends it', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] });
  game.load(game.context.fromFen('7k/7p/n7/8/8/8/7P/K7 w - - 0 1'));
  const draft = new DraftTurn(game); draft.arm('freeze');
  const [freeze] = draft.at(parseSq('a6'), parseSq('a6')); draft.stage(freeze);
  expect(sentence(game.pos, freeze)).toBe('You use Freeze. The Knight on a6 misses its next turn. It can still give check.');
  expect(sentence(game.pos, freeze, true, true)).toMatch(/^Your opponent plays Freeze\. Your Knight on a6/);
  expect(effectLines(draft.position, game.context)).toEqual(['Frozen: Bot’s Knight on a6 cannot move on Bot’s next turn.']);
  draft.commit();
  expect(effectLines(game.pos, game.context)).toEqual(['Frozen: Bot’s Knight on a6 cannot move on this turn.']);
  // A Paladin and a Guard never give check, frozen or not.
  for (const piece of ['l', 'g']) {
    game.load(game.context.fromFen(`7k/7p/${piece}7/8/8/8/7P/K7 w - - 0 1`));
    const cold = new DraftTurn(game); cold.arm('freeze');
    expect(sentence(game.pos, cold.at(parseSq('a6'), parseSq('a6'))[0])).toMatch(/ on a6 misses its next turn\.$/);
  }
});

it('uses the approved opponent form and correct articles for changed types', () => {
  const game = new Game('RNBQKBNR'); game.load(game.context.fromFen('7k/8/8/8/8/8/8/KANO4 w - - 0 1'));
  for (const [from, name] of [[1, 'Archer'], [2, 'Knight'], [3, 'Ogre']] as const) {
    expect(sentence(game.pos, { from, to: from + 8, captures: [] }, true)).toBe(`The enemy ${name} moves from ${['', 'b1', 'c1', 'd1'][from]} to ${['', 'b2', 'c2', 'd2'][from]}.`);
  }
  expect(sentence(game.pos, { from: 4, to: 4, captures: [], power: 'salvation', drop: A })).toBe('You use Salvation. Your lost Archer returns on e1.');
  expect(sentence(game.pos, { from: 1, to: 9, captures: [], promo: O })).toContain('becomes an Ogre');
  expect(sentence(game.pos, { from: 1, to: 1, captures: [], power: 'morph', promo: O })).toContain('becomes an Ogre');
});

it('names every Holy Light square and the king that protects it in text and square descriptions', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'HolyLight' }, null] });
  game.load(game.context.fromFen('7k/7p/8/8/3P4/2PKP3/3P4/8 w - - 0 1'));
  const descriptions = stateDescriptions(game.context, game.pos);
  for (const square of ['d2', 'c3', 'e3', 'd4']) {
    expect(descriptions).toContainEqual({ squares: [parseSq(square)], line: `Holy Light: your Pawn on ${square} cannot be captured while next to the King on d3.` });
  }
  expect(effectLines(game.pos, game.context)).toEqual(descriptions.map(d => d.line));
  const moved = game.context.legalMoves(game.pos).find(m => m.from === parseSq('d4') && m.to === parseSq('d5'))!;
  expect(effectLines(game.context.makeMove(game.pos, moved), game.context).join(' ')).not.toContain('Pawn on d5');
});

it('never says that Firewall protects a king: a check and a checkmate still work', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Firewall'], []] });
  game.load(game.context.fromFen('7k/7p/8/8/8/8/7P/K7 w - - 0 1'));
  const draft = new DraftTurn(game);
  draft.stage(draft.legal.find(m => m.power === 'firewall')!);
  expect(effectLines(draft.position, game.context)).toEqual(['Firewall: your King on a1 can still be checkmated.', 'Firewall: your Pawn on h2 cannot be captured on Bot’s next turn.']);
});

it('names the check source and king on both squares, then clears the text when safe', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null] });
  game.load(game.context.fromFen('7k/7p/8/8/8/8/r7/K7 w - - 0 1'));
  expect(stateDescriptions(game.context, game.pos)).toEqual([{ squares: [parseSq('a2'), parseSq('a1')], line: 'Check: Bot’s Rook on a2 attacks your King on a1.' }]);
  const move = game.legal.find(m => m.from === parseSq('a1') && m.to === parseSq('b1'))!;
  expect(effectLines(game.context.makeMove(game.pos, move), game.context)).toEqual([]);
});

it('describes both drawn Haste steps, then only the remaining step', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Haste' }, null] });
  game.load(game.context.fromFen('7k/7p/8/8/8/8/7P/KN6 w - - 0 1'));
  const moves = game.legal.filter(m => m.power === 'haste' && m.from === parseSq('b1'));
  expect(routeLine(previewMarks(game.context, game.pos, moves, parseSq('c3')))).toBe('Haste. One way: Move 1: c3. Move 2: d5. The second move is optional.');
  const first = moves.find(m => m.to === parseSq('c3'))!, after = game.context.makeMove(game.pos, first);
  expect(routeLine(previewMarks(game.context, after, game.context.legalMoves(after).filter(m => !m.pass), parseSq('d5')))).toBe('Haste. One way: Move 2: d5. The second move is optional.');
});

it('special actions use the exact result forms for both mover sides', async () => {
  const { diagramFor } = await import('./learning');
  const { L, K, M, O } = await import('../../rules/engine');
  for (const [type, expected] of [
    [A, 'Your Archer stays on c2 and shoots the Pawn on c4.'],
    [O, 'The Pawn moves to c4 and your Ogre ends on c3.'],
    [M, 'Your Maester ends on c3 and your Rook ends on b2.'],
    [L, 'Your Paladin captures the Knight on d4; both leave the board.'],
  ] as const) {
    const frame = diagramFor({ kind: 'piece', type }).frames[0]; expect(sentence(frame.before, frame.move!)).toBe(expected);
    const dark = diagramFor({ kind: 'piece', type }, 1).frames[0];
    expect(sentence(dark.before, dark.move!, true)).toContain(type === O ? 'the enemy Ogre' : 'The enemy');
  }
  // With Control a Paladin can shoot like an Archer. It stays put, so the line must still say that it leaves.
  const shot = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Control'], []] });
  shot.load(shot.context.fromFen('7k/7p/8/8/2n5/8/2L5/KA6 w - - 0 1'));
  const leaves = shot.legal.find(m => m.power === 'control' && m.from === parseSq('c2') && m.to === m.from && m.captures.length)!;
  expect(sentence(shot.pos, leaves, false, true)).toBe('You play Control. Your Paladin shoots the Knight on c4; both leave the board.');
  const death = diagramFor({ kind: 'power', id: 'DeathTouch' }).frames[0];
  expect(sentence(death.before, death.move!)).toBe('Your King stays on c2 and captures the Pawn on c3.');
  expect(death.before.board[death.move!.from]).toBe(K);
});
it('all released card effects name their real result and Mirror names the copied effect', async () => {
  const { diagramFor } = await import('./learning');
  const { RELEASED_CARDS } = await import('../../content/cards');
  const facts: Record<string, string> = {
    Freeze: 'The Knight on c4 misses its next turn', IceWall: 'Your Archer on c3 cannot be captured', Strike: 'Your Guard moves from b2 to d4',
    Haste: 'Your Knight moves from b1 to c3', Flight: 'Your Ogre moves from c5 to b2', Sacrifice: 'Your Pawn on c3 leaves and your lost Rook returns on c3',
    March: 'Your Pawn moves from c3 to c5', Leap: 'Your Rook moves from b1 to b4', Salvation: 'Your lost Bishop returns on c1',
    MirrorB: 'Mirror as Freeze', Firewall: 'Your pieces cannot be captured', EarthQuake: 'The Guard on d3 moves to e3; The Pawn on c4 moves to c5',
    Burn: 'Your Archer captures the Pawn on d4 and ends on d4', FireStarter: 'Your Ogre captures the Rook on b8 and ends on b8',
    Control: 'Your Ogre moves from b2 to b4', Rally: 'Your Pawn moves from b2 to b3', MorphP: 'The Pawn on c3 becomes a Knight and stays on c3',
    Mimic: 'Your Ogre moves from b2 to c4', Vault: 'Your Rook moves from b1 to b4', Curse: 'The enemy Knight moves from c3 to d4', SkyLift: 'Your Archer ends on d4 and your Ogre ends on b2',
  };
  for (const card of RELEASED_CARDS) {
    const frame = diagramFor({ kind: 'card', id: card.id }).frames[0];
    expect(sentence(frame.before, frame.move!, false, true), card.id).toContain(facts[card.id]);
  }
});
it('Beast continuation text follows a legal stop and the last capture', async () => {
  const { biteLine } = await import('./texts');
  const game = new Game('RNBQKBNR');
  expect(biteLine(game.pos, parseSq('c5'), true)).toBe('Your Beast captures on c5; you can capture again.');
  expect(biteLine(game.pos, parseSq('c5'))).toBe('Your Beast captures on c5.');
});
it('effect ends follow the marked piece through movement, capture and held turns', async () => {
  const { effectEndLines } = await import('./texts');
  const { diagramFor } = await import('./learning');
  const demo = diagramFor({ kind: 'power', id: 'Freeze' }), mark = demo.frames[0];
  const first = demo.rules.makeMove(mark.after, demo.rules.legalMoves(mark.after).find(m => !m.pass)!);
  const reply = demo.rules.legalMoves(first).find(m => !m.power && !m.pass)!;
  const after = demo.rules.makeMove(first, reply);
  expect(effectEndLines(demo.rules, first, reply, after)).toEqual(['Freeze ends; the enemy Knight can move again.']);
  const captured = { from: parseSq('c2'), to: parseSq('c4'), captures: [parseSq('c4')] };
  expect(effectEndLines(demo.rules, first, captured, demo.rules.makeMove(first, captured)).join(' ')).toContain("Knight on c4 leaves the board");
  const ward = diagramFor({ kind: 'power', id: 'IceWall' }), wall = ward.frames[0].after;
  const move = ward.rules.legalMoves(wall).find(m => m.from === parseSq('c3') && m.to === parseSq('c2'))!;
  expect(effectEndLines(ward.rules, wall, move, ward.rules.makeMove(wall, move))).toEqual([]);
  const zero = { ...first, marks: [{ sq: parseSq('c4'), left: 0 }, undefined] as const };
  expect(effectEndLines(demo.rules, zero, reply, after)).toEqual([]);
});
it('required, optional and absent Beast continuations use the real draft', async () => {
 const { draftSentences } = await import('./texts');
 const game = new Game('RNBQKBNR');game.load(game.context.fromFen('7k/7p/5p2/4p3/3S4/8/8/K7 w - - 0 1'));
 const draft=new DraftTurn(game);draft.bite(parseSq('d4'),parseSq('e5'));
 expect(draftSentences(draft).at(-1)).toBe('Your Beast captures on e5; you can capture again.');
 draft.bite(parseSq('d4'),parseSq('f6'));expect(draftSentences(draft).at(-1)).toBe('Your Beast captures on f6.');
 const required=new Game('RNBQKBNR');required.load(required.context.fromFen('7k/7p/8/r7/1p6/S7/8/K7 w - - 0 1'));
 const chain=new DraftTurn(required);chain.bite(parseSq('a3'),parseSq('b4'));expect(chain.canFinish).toBe(false);expect(draftSentences(chain).at(-1)).toBe('Your Beast captures on b4.');
});
it('a protected piece keeps its mark through a swap and a push', async () => {
 const {diagramFor}=await import('./learning');const {effectEndLines}=await import('./texts');const {GameRules}=await import('../../game-rules');const {M,O}=await import('../../rules/engine');
 for(const type of [M,O] as const){const demo=diagramFor({kind:'piece',type}),frame=demo.frames[0],rules=new GameRules({...POWERS_BALANCED,kings:[{king:'Frost',power:'IceWall'},null]});
  const sq=frame.move!.shove?.from??frame.move!.to,before={...frame.before,marks:[{sq},undefined] as const};const after=rules.makeMove(before,frame.move!);
  expect(effectEndLines(rules,before,frame.move!,after)).toEqual([]);expect(after.marks![0]!.sq).toBe(frame.move!.shove?.to??frame.move!.from);
 }
});
it('Haste holds an effect until the pass for either viewer side', async () => {
 const {diagramFor}=await import('./learning');const {effectEndLines}=await import('./texts');const {GameRules}=await import('../../game-rules');const {R,piece}=await import('../../rules/engine');
 for(const side of [0,1] as const){const demo=diagramFor({kind:'power',id:'Haste'},side),kings=[...demo.rules.rules.kings] as [typeof demo.rules.rules.kings[0],typeof demo.rules.rules.kings[1]];kings[side^1]={king:'Frost',power:'IceWall'};
  const rules=new GameRules({...demo.rules.rules,kings}),sq=parseSq(side?'c4':'c5'),before=structuredClone(demo.frames[0].before);before.board[sq]=piece(R,(side^1) as 0|1);before.marks=side?[{sq},undefined]:[undefined,{sq}];
  const move=rules.legalMoves(before).find(m=>m.power==='haste'&&m.from===demo.frames[0].move!.from&&m.to===demo.frames[0].move!.to)!;const held=rules.makeMove(before,move);
  expect(effectEndLines(rules,before,move,held,side)).toEqual([]);const pass=rules.legalMoves(held).find(m=>m.pass)!;expect(pass).toBeTruthy();expect(effectEndLines(rules,held,pass,rules.makeMove(held,pass),side)).toEqual([`Ice Wall ends for the enemy Rook on ${side?'c4':'c5'}.`]);
 }
});

it('ownership, check and result text follow a Dark player; the Light default stays', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }] });
  game.load(game.context.fromFen('k7/p7/8/8/8/N7/7P/7K b - - 0 1'));
  const draft = new DraftTurn(game); draft.arm('freeze');
  const [freeze] = draft.at(parseSq('a3'), parseSq('a3')); draft.stage(freeze);
  expect(sentence(game.pos, freeze)).toBe('You use Freeze. The Knight on a3 misses its next turn. It can still give check.');
  expect(effectLines(draft.position, game.context, 1)).toEqual(['Frozen: Bot’s Knight on a3 cannot move on Bot’s next turn.']);
  expect(effectLines(draft.position, game.context)).toEqual(['Frozen: your Knight on a3 cannot move on your next turn.']);
  const check = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null] });
  check.load(check.context.fromFen('k7/R7/8/8/8/8/8/7K b - - 0 1'));
  expect(stateDescriptions(check.context, check.pos, 1)).toEqual([{ squares: [parseSq('a7'), parseSq('a8')], line: 'Check: Bot’s Rook on a7 attacks your King on a8.' }]);
  expect(resultText('checkmate', false, 0, 1).title).toBe('You win');
  expect(resultText('checkmate', false, 1, 1).title).toBe('You lose');
  expect(resultText('playing', true, 0, 0, true)).toEqual({ title: 'You lose', cause: 'Your time ran out.' });
  expect(resultText('playing', 'crown', 1, 0, false, 'Shadow King')).toEqual({ title: 'You win', cause: 'The Shadow King gave up.' });
  expect(resultText('playing', true, 0, 0).cause).toBe('You resigned.');
  expect(text.outOfTime).toBe('Bot wins. Your time ran out.');
  expect(resultText('playing', true, 1, 1)).toEqual({ title: 'You lose', cause: 'You resigned.' });
  expect(resultText('checkmate', false, 1).title).toBe('You win');
});

it('Sacrifice and Salvation name the lost pieces that can come back, and stay general with none or more than 3', () => {
  const lost = Array(32).fill(0), pos = { ...new Game('RNBQKBNR', POWERS_BALANCED).pos, lost };
  expect(lostNames(pos, 0)).toEqual([]);
  expect(returnLine('Salvation', [])).toBe(cardLine('Salvation'));
  lost[P] = 3; lost[R] = 2; lost[16 + A] = 1;
  expect(lostNames(pos, 0)).toEqual(['Rook']); // no pawns, and never the other side
  expect(lostNames(pos, 1)).toEqual(['Archer']);
  expect(returnLine('Sacrifice', ['Rook'])).toBe('Turn your pawn into your lost Rook.');
  expect(returnLine('Salvation', ['Knight', 'Rook'])).toBe('Bring your lost Knight or Rook back to your first row.');
  expect(returnLine('Salvation', ['Paladin', 'Maester', 'Archer'])).toBe('Bring your lost Paladin, Maester or Archer back to your first row.');
  expect(returnLine('Sacrifice', ['Knight', 'Bishop', 'Rook', 'Queen'])).toBe(cardLine('Sacrifice'));
});

it('says after each free mark that you can still move', () => {
  for (const card of ['Freeze', 'IceWall', 'Firewall'] as const) expect(cardLine(card)).toMatch(/ You can still move\.$/);
});

it('says that a king gave up, and never that you won his crown: crowns are won elsewhere', () => {
  for (const king of ['Flame', 'Earth', 'Spirit', 'Sky', 'Frost', 'Shadow'])
    expect(resultText('playing', 'crown', 1, 0, false, `${king} King`).cause).toBe(`The ${king} King gave up.`);
  // The game, its pages, and the list with the words of every recorded voice.
  const files = ['src', 'public'].flatMap(dir => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map(file => `${dir}/${file}`))
    .filter(file => /\.(ts|css|html|json|js|vtt|srt)$/.test(file) && !file.endsWith('.test.ts'));
  expect(files.length).toBeGreaterThan(300);
  const old = /g(ave|ives?) up (his|her|the|their) crown|\bThe crown is yours/i;
  expect([...files, 'index.html', 'docs/RULES.md', 'docs/sounds/LICENSES.md'].filter(file => old.test(readFileSync(file, 'utf8')))).toEqual([]);
});

it('the New game card line names the shown cards in pool order at four', async () => {
  const { cardSummary } = await import('./home');
  const { DEFAULT_OPTIONS } = await import('./new-game');
  expect(cardSummary(DEFAULT_OPTIONS.cardPool)).toBe(`${DEFAULT_OPTIONS.cardPool.length} cards in the deck.`);
  expect(cardSummary(DEFAULT_OPTIONS.cardPool.slice(0, 5))).toBe('5 cards in the deck.');
  expect(cardSummary(['SkyLift', 'EarthQuake', 'Haste', 'IceWall'])).toBe('Both players get Ice Wall, Haste, Earthquake and Lift.');
});

it('introduces both kings and names only the powers in play', async () => {
  const { versusLine } = await import('./texts');
  expect(versusLine('Spirit King', '', 'Shadow King', '')).toBe('Your Spirit King faces the Shadow King.');
  expect(versusLine('Spirit King', 'Mercy', 'Earth King', 'March')).toBe('Your Spirit King with Mercy faces the Earth King with March.');
  expect(versusLine('Shadow King', '', 'Frost King', 'Freeze')).toBe('Your Shadow King faces the Frost King with Freeze.');
});

it('names the next side of a rematch and replies to a decline', () => {
  expect(rematchLine('mine', 0)).toBe('Waiting for a reply. You play Black next.');
  expect(rematchLine('theirs', 0)).toBe('Rematch offered. You play Black next.');
  expect(rematchLine('theirs', 1)).toBe('Rematch offered. You play White next.');
  expect(rematchLine('declined', 0)).toBe('Rematch declined.');
  expect(rematchLine('refused', 0)).toBe('Rematch declined.');
  for (const state of ['none', 'closed', 'accepted'] as const) expect(rematchLine(state, 0)).toBe('');
});

// Lane K clarity guard: a new player reads each MVP short rule in under 3 seconds.
it('keeps each MVP piece, king power and fair-band card line short, plain and in game words', async () => {
  const { pieces, powerLines, cardLine, opponentLines } = await import('./texts');
  const { learningEntry } = await import('./learning');
  const { KINGS, P } = await import('../../rules/engine');
  const { GameRules } = await import('../../game-rules');
  const fairBand = ['Control', 'Firewall', 'Burn', 'Strike', 'SkyLift', 'Flight', 'Vault', 'Sacrifice', 'Mimic', 'Freeze', 'Salvation'] as const;
  const darkPawn = learningEntry({ kind: 'piece', type: P }, new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Shadow', power: 'Darkness' }, null] })).short;
  const lines = [...Object.values(pieces).map(p => p.short), ...Object.values(KINGS).flat().map(id => powerLines[id]!), ...fairBand.map(cardLine), darkPawn];
  for (const line of lines) {
    // A piece has two lines of the reader on a 320 px phone. A power or a card shares them with Close.
    // Mercy has three facts. This line stands in the Guide and in New game only; in a match `mercyOpen` takes its place.
    const own = Object.values(pieces).some(p => p.short === line), mercy = line === powerLines.Mercy;
    expect(line.length, line).toBeLessThanOrEqual(mercy ? 98 : own ? 87 : 70);
    expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(mercy ? 18 : own ? 17 : 14);
    expect(line, line).toMatch(/^[A-Z].*\.$/);
  }
  for (const line of [...lines, ...Object.values(opponentLines)]) {
    expect(line, line).not.toMatch(/\b(Vault|[Cc]omputer|takes?|taken|adjacent|own type)\b/);
  }
});

it('says "their" in a puzzle, where no king has a name', () => {
  expect(theirWords('Check: Bot’s Queen on d3 attacks your King on b3.')).toBe('Check: their Queen on d3 attacks your King on b3.');
  expect(theirWords('Your Pawn moves. Bot’s Rook captures.')).toBe('Your Pawn moves. Their Rook captures.');
  expect(theirWords('It looked safe, but Bot had a card for it.')).toBe('It looked safe, but the opponent had a card for it.');
  for (const line of Object.values(opponentLines)) expect(theirWords(line)).toMatch(/^(The opponent|Their|Your pawns cannot check their King)\b/);
});

it('names the king across the board in every line of a match', () => {
  const one = (line: string) => oneName(kingWords(line, 'Shadow King'), 'The Shadow King');
  expect(one('Their Bishop can capture it here with Hop.')).toBe('The Shadow King’s Bishop can capture it here with Hop.');
  expect(one('The enemy King captures the Rook on d4.')).toBe('The Shadow King captures the Rook on d4.');
  expect(one('The enemy Pawn on e5 captures the Rook on d4.')).toBe('The Shadow King’s Pawn on e5 captures the Rook on d4.');
  expect(one('Your opponent plays Haste. The Knight moves and the enemy’s lost Rook returns on a8.')).toBe('The Shadow King plays Haste. The Knight moves and the Shadow King’s lost Rook returns on a8.');
  expect(one('Moves or captures 1 square. Swaps with their pieces next to it, their King too.')).toBe('Moves or captures 1 square. Swaps with his pieces next to it, his King too.');
  expect(one('An enemy piece misses its next turn. You can still move.')).toBe('An enemy piece misses its next turn. You can still move.'); // the rule of a card names no side
  expect(oneName('Their Knight can capture it here. Opponent’s Rook waits.', 'Anna')).toBe('Anna’s Knight can capture it here. Anna’s Rook waits.');
  const say = (line: string) => kingWords(line, 'Shadow King');
  expect(say('Both sides have a king.')).toBe('Both sides have a king.');
  expect(say('Bot is thinking…')).toBe('The Shadow King is thinking…');
  expect(say('It looked safe, but Bot had a card for it.')).toBe('It looked safe, but the Shadow King had a card for it.');
  expect(say('Your Pawn moves. Bot then had a checkmate that you could not stop.')).toBe('Your Pawn moves. The Shadow King then had a checkmate that you could not stop.');
  expect(say('What if? Move 1: you had a checkmate that Bot could not stop.')).toBe('What if? Move 1: you had a checkmate that the Shadow King could not stop.');
  expect(say('Check: your Rook on a8 attacks Bot’s King on h8.')).toBe('Check: your Rook on a8 attacks the Shadow King on h8.');
  expect(say(opponentLines.Mercy!)).toMatch(/^The Shadow King moves 1 or 2 squares/);
  for (const line of Object.values(opponentLines)) expect(say(line)).not.toMatch(/\bBot\b|’s king|the the/i);
});
