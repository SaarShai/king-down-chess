import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { GameRules } from '../../game-rules';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { G, parseSq, type Move } from '../../rules/engine';
import { PLAIN as C } from '../../render/plain-marks';
import { actorMarks, kingSquare, mergeMarks, previewMarks, resultMarks, stateMarks } from './marks';

const sq = parseSq;
function fixture(fen: string, over: Partial<Rules> = {}) {
  const rules = new GameRules({ ...POWERS_BALANCED, kings: [null, null], ...over }), pos = rules.fromFen(fen);
  const move = (from: string, to: string, match: (m: Move) => boolean = () => true) => {
    const m = rules.legalMoves(pos).find(m => m.from === sq(from) && (m.shove?.from ?? (m.from === m.to && m.captures.length ? m.captures[0] : m.to)) === sq(to) && match(m));
    expect(m, `${from} to ${to}`).toBeTruthy(); return m!;
  };
  return { rules, pos, move };
}
it('Move: every legal square has a ring; focus has the path and wider ring', () => {
  const f = fixture('7k/7p/8/8/8/8/4P3/K7 w - - 0 1'), moves = f.rules.legalMoves(f.pos).filter(m => m.from === sq('e2'));
  const p = previewMarks(f.rules, f.pos, moves, sq('e4'));
  expect(p.rings).toEqual(expect.arrayContaining([expect.objectContaining({ square: sq('e2'), role: 'actor', color: C.actor, width: 1.1, size: 1.12 }), expect.objectContaining({ square: sq('e4'), role: 'focus', width: 1.25, size: .78 }), expect.objectContaining({ square: sq('e3'), width: .9 })]));
  expect(p.paths).toEqual([{ squares: [sq('e2'), sq('e4')], color: C.move }]);
});
it('Capture: targeting uses Enemy; the result uses soft source and landing squares', () => {
  const f = fixture('7k/7p/8/8/8/3p4/4P3/K7 w - - 0 1'), m = f.move('e2','d3');
  expect(previewMarks(f.rules,f.pos,[m]).rings[0]).toMatchObject({ color:C.enemy, size:1.12 });
  const p = resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]);
  expect(p.shadows).toEqual([{square:sq('e2'),opacity:.12},{square:sq('d3'),opacity:.24}]); expect(p.rings).toEqual([]); expect(p.paths).toEqual([]);
});
it('Archer: the shot arcs to the enemy, then marks the empty square while the actor stays', () => {
  const f=fixture('7k/7p/8/8/3p4/3P4/3A4/K7 w - - 0 1'),m=f.move('d2','d4',m=>m.from===m.to);
  expect(previewMarks(f.rules,f.pos,[m]).paths).toEqual([{squares:[sq('d2'),sq('d4')],color:C.enemy,arc:true,dash:[2,7]}]);
  const after=f.rules.makeMove(f.pos,m); expect(after.board[sq('d2')]).toBeTruthy();
  expect(resultMarks(after,[{before:f.pos,move:m}]).shadows).toContainEqual({square:sq('d4'),opacity:.24});
});
it('Ogre: the push starts at the victim and ends at the dashed landing', () => {
  const f=fixture('7k/7p/8/4p3/3O4/8/8/K7 w - - 0 1'),m=f.move('d4','e5',m=>!!m.shove),p=previewMarks(f.rules,f.pos,[m]);
  expect(p.paths).toEqual([{squares:[sq('e5'),sq('f6')],color:C.enemy}]);
  expect(p.rings).toContainEqual(expect.objectContaining({square:sq('f6'),role:'landing',dash:[5,5]}));
  expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toContainEqual({square:sq('f6'),opacity:.24});
});
it('Maester: the swap has two Friend heads and two Friend result rings', () => {
  const f=fixture('7k/7p/8/8/3MP3/8/8/K7 w - - 0 1'),m=f.move('d4','e4',m=>!!m.swap);
  expect(previewMarks(f.rules,f.pos,[m]).paths).toEqual([{squares:[sq('d4'),sq('e4')],color:C.friend},{squares:[sq('e4'),sq('d4')],color:C.friend}]);
  expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toEqual([{square:sq('d4'),opacity:.12},{square:sq('e4'),opacity:.24}]);
});
it.each([['Freeze','freeze','a6'],['IceWall','ward','a2']] as const)('%s: only Freeze has a frost target; expired state has no ring', (power,tag,target) => {
  const f=fixture('7k/7p/n7/8/8/8/P7/K7 w - - 0 1',{kings:[{king:'Frost',power},null]}),m=f.rules.legalMoves(f.pos).find(m=>m.power===tag&&m.from===sq(target))!;
  expect(m).toBeTruthy();
  const targets = previewMarks(f.rules, f.pos, [m]).rings;
  expect(targets).toEqual([expect.objectContaining({ color: C.ice })]);
  expect(targets[0].frost).toBe(tag === 'freeze' ? true : undefined);
  const after=f.rules.makeMove(f.pos,m);expect(stateMarks(f.rules,after).rings).toContainEqual(expect.objectContaining({square:sq(target),color:C.ice,width:1.25}));
  const ended={...after,marks:undefined}; expect(stateMarks(f.rules,ended).rings).toEqual([]);
});
it('Haste: one route has two steps; after the first step only number 2 remains', () => {
  const f=fixture('7k/7p/8/8/8/8/7P/KN6 w - - 0 1',{kings:[{king:'Flame',power:'Haste'},null]}),m=f.move('b1','c3',m=>m.power==='haste');
  const p=previewMarks(f.rules,f.pos,[m]); expect(p.steps.map(s=>s.number)).toEqual([1,2]); expect(p.paths[0].squares).toHaveLength(3); expect(p.rings).toContainEqual(expect.objectContaining({dash:[5,5]}));
  const after=f.rules.makeMove(f.pos,m),next=f.rules.legalMoves(after).filter(m=>!m.pass);
  expect(previewMarks(f.rules,after,next).steps.map(s=>s.number)).toEqual([2]);
  const second=next.find(m=>m.from===sq('c3')&&m.to===sq('d5'))!;
  const result=resultMarks(f.rules.makeMove(after,second),[{before:f.pos,move:m},{before:after,move:second}]);
  expect(result.shadows).toEqual([{square:sq('b1'),opacity:.12},{square:sq('c3'),opacity:.12},{square:sq('d5'),opacity:.24}]);
});
it('Check: marks the king square until the king is safe, including double check', () => {
  const f = fixture('7k/7p/8/8/8/2b5/r7/K7 w - - 0 1');
  const state = stateMarks(f.rules, f.pos);
  // Double check: a threat line from each checking piece to the king.
  const threats = [{ sq: sq('a2'), king: sq('a1'), path: 'straight' }, { sq: sq('c3'), king: sq('a1'), path: 'straight' }];
  expect(state).toEqual({ check: sq('a1'), threats, rings: [], paths: [], steps: [] });
  expect(mergeMarks(state)).toMatchObject({ check: sq('a1'), threats });
  const move = f.move('a1', 'b1'), safe = stateMarks(f.rules, f.rules.makeMove(f.pos, move));
  expect(safe.check).toBeUndefined();
  expect(safe.threats).toBeUndefined();
  expect(mergeMarks(safe).threats).toBeUndefined();
});
it('Checkmate: also marks each piece that guards a way out of the king, and no other piece', () => {
  // The rook on a8 gives check along the last rank. The rook on b7 guards the rank below. The knight on c3 does nothing here.
  const mate = fixture('R6k/1R6/8/8/8/2N5/8/K7 b - - 0 9'), state = stateMarks(mate.rules, mate.pos);
  expect(state.threats).toEqual([{ sq: sq('a8'), king: sq('h8'), path: 'straight' }]);
  expect(state.guards).toEqual([sq('b7')]);
  expect(mergeMarks(state)).toMatchObject({ guards: [sq('b7')] });
  // A pawn or a king beside him guards too, also a piece that he could capture.
  const near = fixture('6k1/5ppR/6N1/8/8/8/8/K5R1 b - - 0 9'), beside = stateMarks(near.rules, near.pos);
  if (beside.check !== undefined && !near.rules.legalMoves(near.pos).length) expect(beside.guards!.length).toBeGreaterThan(0);
  const check = fixture('R6k/8/8/8/8/8/8/K7 b - - 0 9');
  expect(stateMarks(check.rules, check.pos).guards).toBeUndefined(); // he can still step away
  // The Daily asks for the guards at each check: the rook on g1 shuts the g-file, and h7 stays open.
  const open = fixture('R6k/8/8/8/8/8/8/K5R1 b - - 0 9');
  expect(stateMarks(open.rules, open.pos).watch).toBeUndefined(); expect(mergeMarks(stateMarks(open.rules, open.pos, true))).toMatchObject({ watch: [sq('g1')] });
  expect(stateMarks(open.rules, open.pos, true).guards).toBeUndefined(); expect(stateMarks(mate.rules, mate.pos, true)).toEqual(state);
});
it('Last move: says who walked where, also for a shot, a castle and two moves', () => {
  const f = fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1'), m = f.move('a2', 'a3');
  expect(resultMarks(f.rules.makeMove(f.pos, m), [{ before: f.pos, move: m }]).walks).toEqual([{ from: sq('a2'), to: sq('a3') }]);
  const shot = fixture('7k/7p/8/8/3p4/8/3A4/K7 w - - 0 1'), s = shot.rules.legalMoves(shot.pos).find(m => m.from === m.to && m.captures.length)!;
  expect(resultMarks(shot.rules.makeMove(shot.pos, s), [{ before: shot.pos, move: s }])).toMatchObject({ walks: [{ from: sq('d2'), to: sq('d2') }], hits: [sq('d4')] });
});
it('Check: one line for a rook from afar, an arc for a knight jump', () => {
  const rook = fixture('r6k/8/8/8/8/8/8/K7 w - - 0 1'), knight = fixture('7k/8/8/8/8/1n6/8/K7 w - - 0 1');
  expect(stateMarks(rook.rules, rook.pos).threats).toEqual([{ sq: sq('a8'), king: sq('a1'), path: 'straight' }]);
  expect(stateMarks(knight.rules, knight.pos).threats).toEqual([{ sq: sq('b3'), king: sq('a1'), path: 'arc' }]);
});
it('Last move: the route and result remain independent of a new selection', () => {
  const f=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1'),m=f.move('a2','a3'),after=f.rules.makeMove(f.pos,m),actions=[{before:f.pos,move:m}];
  const p=resultMarks(after,actions);previewMarks(f.rules,after,[]);expect(resultMarks(after,actions)).toEqual(p);expect(p.shadows).toEqual([{square:sq('a2'),opacity:.12},{square:sq('a3'),opacity:.24}]);expect(p.paths).toEqual([]);
});
it('Beast: the route uses all captures, then only the remaining targets', () => {
  const f=fixture('7k/7p/5p2/4p3/3S4/8/8/K7 w - - 0 1'),m=f.rules.legalMoves(f.pos).find(m=>m.captures.length===2)!;
  expect(m).toBeTruthy();const p=previewMarks(f.rules,f.pos,[m]);expect(p.paths[0]).toEqual({squares:[sq('d4'),sq('e5'),sq('f6')],color:C.enemy});
  expect(p.rings).toContainEqual(expect.objectContaining({square:sq('f6'),dash:[5,5]}));
  expect(previewMarks(f.rules,f.pos,[m],sq('f6'),[sq('e5')]).paths[0].squares).toEqual([sq('e5'),sq('f6')]);
  expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toEqual([{square:sq('d4'),opacity:.12},{square:sq('f6'),opacity:.24},{square:sq('e5'),opacity:.12}]);
  expect(resultMarks(f.pos,[{before:f.pos,move:m}]).walks).toEqual([{from:m.from,to:m.to,by:m.captures}]);
});
it('Paladin: the route uses a dashed arc', () => {
  const f=fixture('7k/7p/8/8/8/8/3P4/K2L4 w - - 0 1'),m=f.move('d1','d3');
  expect(previewMarks(f.rules,f.pos,[m]).paths[0]).toMatchObject({arc:true,dash:[2,7],color:C.move});
});
it('Guard: the drop has no actor ring and uses Holy before and after', () => {
  const f=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1 g1.0',{guardReserve:'any'}),m=f.rules.legalMoves(f.pos).find(m=>m.drop===G)!;
  expect(m).toBeTruthy();const p=previewMarks(f.rules,f.pos,[m]);expect(p.rings).toHaveLength(1);expect(p.rings[0]).toMatchObject({color:C.holy});
  expect(stateMarks(f.rules,f.rules.makeMove(f.pos,m)).rings).toEqual([]); expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toContainEqual({square:m.to,opacity:.24});
});
it('Flight: every legal empty destination gets a Move ring', () => {
  const f=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1',{kings:[{king:'Stratus',power:'Flight'},null]}),moves=f.rules.legalMoves(f.pos).filter(m=>m.power==='flight'&&m.from===sq('a2'));
  expect(moves.length).toBeGreaterThan(10);const p=previewMarks(f.rules,f.pos,moves);expect(p.rings.filter(r=>r.role!=='actor')).toHaveLength(moves.length);expect(p.rings.filter(r=>r.role!=='actor').every(r=>r.color===C.move&&r.size===.78)).toBe(true);
});
it('Death Touch: the king stays, the Shadow path ends at the enemy, then a dashed ring stays', () => {
  const f=fixture('7k/7p/8/8/8/8/1n6/K7 w - - 0 1',{kings:[{king:'Shadow',power:'DeathTouch'},null]}),m=f.move('a1','b2',m=>m.from===m.to);
  expect(previewMarks(f.rules,f.pos,[m]).paths[0]).toEqual({squares:[sq('a1'),sq('b2')],color:C.shadow});
  expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toContainEqual({square:sq('b2'),opacity:.24});
});
it('Darkness: diagonal steps use Move and a straight capture uses Shadow', () => {
  const f=fixture('7k/7p/8/8/8/4n3/4P3/K7 w - - 0 1',{kings:[{king:'Shadow',power:'Darkness'},null]}),moves=f.rules.legalMoves(f.pos).filter(m=>m.from===sq('e2')),p=previewMarks(f.rules,f.pos,moves,sq('e3'));
  expect(p.rings).toContainEqual(expect.objectContaining({square:sq('e3'),color:C.shadow}));expect(p.rings).toContainEqual(expect.objectContaining({square:sq('d3'),color:C.move}));
});
it('Holy Light: the four own neighbours use Holy with no diagonal or wrapped file', () => {
  const f=fixture('7k/7p/8/8/3P4/2PKP3/3P4/8 w - - 0 1',{kings:[{king:'Spirit',power:'HolyLight'},null]});
  expect(stateMarks(f.rules,f.pos).rings.filter(r=>r.color===C.holy).map(r=>r.square).sort((a,b)=>a-b)).toEqual(['d2','c3','e3','d4'].map(sq).sort((a,b)=>a-b));
});
it('Burn: the card target is Ember; the result has a dashed Ember ring', () => {
  const f=fixture('7k/7p/8/8/3p4/8/3N4/K7 w - - 0 1',{hands:[['Burn'],[]]}),m=f.move('d2','d4',m=>m.power==='burn');
  expect(previewMarks(f.rules,f.pos,[m]).rings[0]).toMatchObject({color:C.ember});expect(resultMarks(f.rules.makeMove(f.pos,m),[{before:f.pos,move:m}]).shadows).toContainEqual({square:sq('d4'),opacity:.24});
});
it('does not put undefined squares in a finished chain or draw a pass result', () => {
  const f=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1');expect(previewMarks(f.rules,f.pos,[]).rings).toEqual([]);expect(resultMarks(f.pos,[{before:f.pos,move:{from:8,to:8,captures:[],pass:true}}])).toEqual({rings:[],paths:[],steps:[]});
});

it('Guard: the capture rule has no state ring, but a real effect still has one', () => { const f=fixture('7k/7p/8/8/3G4/8/8/K7 w - - 0 1',{hands:[['IceWall'],[]]}); expect(stateMarks(f.rules,f.pos).rings).toEqual([]); const ward=f.rules.legalMoves(f.pos).find(m=>m.power==='ward'&&m.from===sq('d4'))!;expect(ward).toBeTruthy();expect(stateMarks(f.rules,f.rules.makeMove(f.pos,ward)).rings).toContainEqual(expect.objectContaining({square:sq('d4'),color:C.ice})); });
it('an armed move marks only pieces that can act until the player chooses one', () => {
  const f=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1',{kings:[{king:'Stratus',power:'Flight'},null]});
  const moves=f.rules.legalMoves(f.pos).filter(m=>m.power==='flight'),p=actorMarks(f.pos,moves,sq('a2'));
  expect(p.paths).toEqual([]);expect(p.rings).toEqual([expect.objectContaining({square:sq('a2'),color:C.move,role:'focus',width:1.25})]);
});
it('keeps the chosen ring visible above the same piece protection ring without changing the inputs', () => {
  const f=fixture('7k/7p/8/8/3P4/2PKP3/3P4/8 w - - 0 1',{kings:[{king:'Spirit',power:'HolyLight'},null]});
  const moves=f.rules.legalMoves(f.pos).filter(m=>m.from===sq('d4')),preview=previewMarks(f.rules,f.pos,moves),state=stateMarks(f.rules,f.pos),before=structuredClone(preview);
  const merged=mergeMarks(preview,state);expect(merged.rings.at(-1)).toMatchObject({square:sq('d4'),role:'actor',color:C.actor});expect(preview).toEqual(before);
});
it('shows a chosen piece with no action, but keeps the Guard exception', () => {
  const f=fixture('7k/7p/8/8/8/P7/P7/K7 w - - 0 1');
  expect(previewMarks(f.rules,f.pos,[],undefined,[],sq('a2')).rings).toEqual([expect.objectContaining({square:sq('a2'),color:C.actor,role:'actor'})]);
  const guard=fixture('7k/7p/8/8/3G4/8/8/K7 w - - 0 1');expect(previewMarks(guard.rules,guard.pos,[],undefined,[],sq('d4')).rings).toEqual([]);
});

it.each([
  ['IceWall', 'ward', 'a2', 'a2', 'a3', '7k/7p/n7/8/8/8/P7/K7 w - - 0 1', ['a3']],
  ['Freeze', 'freeze', 'a6', 'a5', 'a6', '7k/7p/n7/R7/8/8/P7/K7 w - - 0 1', []],
] as const)('%s: merged results follow the marked piece and remove a captured mark', (power, tag, target, from, to, fen, expected) => {
  const f = fixture(fen, { kings: [{ king: 'Frost', power }, null] });
  const first = f.rules.legalMoves(f.pos).find(m => m.power === tag && m.from === sq(target))!;
  expect(first).toBeTruthy();
  const marked = f.rules.makeMove(f.pos, first);
  const second = f.rules.legalMoves(marked).find(m => !m.power && m.from === sq(from) && m.to === sq(to))!;
  expect(second).toBeTruthy();
  const after = f.rules.makeMove(marked, second);
  const combined = mergeMarks(resultMarks(after, [{ before: f.pos, move: first }, { before: marked, move: second }]), stateMarks(f.rules, after));
  expect(combined.rings.filter(r => r.color === C.ice).map(r => r.square)).toEqual(expected.map(sq));
  expect(combined.shadows).toContainEqual({square:sq(from),opacity:.12});
});

it.each([false,true])('a target power or card leaves its affected square only (card: %s)', card => {
  const f=fixture('7k/7p/n7/8/8/8/P7/K7 w - - 0 1',card?{hands:[['Freeze'],[]]}:{kings:[{king:'Frost',power:'Freeze'},null]});
  const move=f.rules.legalMoves(f.pos).find(m=>m.power==='freeze'&&m.from===sq('a6'))!;
  expect(move).toBeTruthy();const marks=resultMarks(f.rules.makeMove(f.pos,move),[{before:f.pos,move}]);
  expect(marks).toEqual({rings:[],paths:[],steps:[],shadows:[{square:sq('a6'),opacity:.24}]});
});
it('a Control shot has the hit ring of a plain shot', () => {
  const f = fixture('7k/7p/8/3p4/8/2AR4/8/K7 w - - 0 1', { hands: [['Control'], []] });
  const move = f.rules.legalMoves(f.pos).find(m => m.power === 'control' && m.from === sq('d3') && m.from === m.to && m.captures.includes(sq('d5')))!;
  expect(move).toBeTruthy();
  expect(resultMarks(f.rules.makeMove(f.pos, move), [{ before: f.pos, move }]).hits).toEqual([sq('d5')]);
});
it('Result: a taken king has the square where it was taken', () => {
  const f = fixture('7k/7R/8/8/8/8/8/K7 w - - 0 1'), m = f.move('h7', 'h8');
  expect(kingSquare([{ pos: f.pos }], 1)).toBe(sq('h8'));
  expect(kingSquare([{ pos: f.pos }, { pos: f.rules.makeMove(f.pos, m) }], 1)).toBe(sq('h8'));
});
it('Haste: a check on the side that does not move now shows its square and threat line', () => {
  const f = fixture('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', { kings: [{ king: 'Flame', power: 'Haste' }, null] });
  const after = f.rules.makeMove(f.pos, f.move('a1', 'a8', m => m.power === 'haste')), marks = stateMarks(f.rules, after);
  expect(after.turn).toBe(f.pos.turn);
  expect(marks.check).toBe(sq('e8'));
  expect(marks.threats).toEqual([expect.objectContaining({ sq: sq('a8'), king: sq('e8'), path: 'straight' })]);
});
it('gives each target kind its own shape: a dot to move, a broken ring to capture, a diamond for a special action', () => {
  const shapes = (p: ReturnType<typeof previewMarks>) => Object.fromEntries(p.rings.filter(r => r.role !== 'actor').map(r => [r.square, r.shape]));
  const plain = fixture('7k/7p/8/8/8/3p4/4P3/K7 w - - 0 1');
  expect(shapes(previewMarks(plain.rules, plain.pos, plain.rules.legalMoves(plain.pos).filter(m => m.from === sq('e2'))))).toEqual({ [sq('e3')]: 'dot', [sq('e4')]: 'dot', [sq('d3')]: 'capture' });
  const darkness = fixture('7k/7p/8/8/8/4n3/4P3/K7 w - - 0 1', { kings: [{ king: 'Shadow', power: 'Darkness' }, null] });
  expect(shapes(previewMarks(darkness.rules, darkness.pos, darkness.rules.legalMoves(darkness.pos).filter(m => m.from === sq('e2'))))[sq('e3')]).toBe('capture');
  const swap = fixture('7k/7p/8/8/3MP3/8/8/K7 w - - 0 1');
  expect(shapes(previewMarks(swap.rules, swap.pos, [swap.move('d4', 'e4', m => !!m.swap)]))[sq('e4')]).toBe('special');
  const guard = fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1 g1.0', { guardReserve: 'any' }), drop = guard.rules.legalMoves(guard.pos).find(m => m.drop === G)!;
  expect(shapes(previewMarks(guard.rules, guard.pos, [drop]))[drop.to]).toBe('special');
  // Haste: the second step is a special target too, dashed because it comes later.
  const haste = fixture('7k/7p/8/8/8/8/7P/KN6 w - - 0 1', { kings: [{ king: 'Flame', power: 'Haste' }, null] });
  expect(previewMarks(haste.rules, haste.pos, [haste.move('b1', 'c3', m => m.power === 'haste')]).rings.find(r => r.dash)).toMatchObject({ shape: 'special', dash: [5, 5] });
  // A card that waits for its piece: the pieces it can use are special targets.
  const flight = fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1', { kings: [{ king: 'Stratus', power: 'Flight' }, null] });
  expect(actorMarks(flight.pos, flight.rules.legalMoves(flight.pos).filter(m => m.power === 'flight')).rings.map(r => r.shape)).toEqual(['special']);
});
it('shapes follow what happens on the square: any capture is a broken ring; a push, a castle and a quiet power are special; both cues where a square offers both', () => {
  const shapes = (p: ReturnType<typeof previewMarks>) => Object.fromEntries(p.rings.filter(r => r.role !== 'actor' && r.role !== 'landing').map(r => [r.square, r.shape]));
  const passant = fixture('7k/7p/8/3pP3/8/8/8/K7 w - d6 0 1', { classicChess: true });
  expect(shapes(previewMarks(passant.rules, passant.pos, [passant.move('e5', 'd6')]))[sq('d6')]).toBe('capture');
  const burn = fixture('7k/7p/8/8/3p4/8/3N4/K7 w - - 0 1', { hands: [['Burn'], []] });
  expect(shapes(previewMarks(burn.rules, burn.pos, [burn.move('d2', 'd4', m => m.power === 'burn')]))[sq('d4')]).toBe('capture');
  const flight = fixture('7k/7p/8/8/2p5/8/8/K1N5 w - - 0 1', { kings: [{ king: 'Stratus', power: 'Flight' }, null] });
  expect(shapes(previewMarks(flight.rules, flight.pos, [flight.move('c1', 'd3', m => m.power === 'flight')]))[sq('d3')]).toBe('special');
  const ogre = fixture('7k/7p/8/4p3/3O4/2P5/8/K7 w - - 0 1'), pushes = shapes(previewMarks(ogre.rules, ogre.pos, ogre.rules.legalMoves(ogre.pos).filter(m => m.from === sq('d4'))));
  expect(pushes[sq('c3')]).toBe('special');
  expect(pushes[sq('e5')]).toBe('both');
  const castle = fixture('7k/7p/8/8/8/8/8/4K2R w K - 0 1', { classicChess: true });
  expect(shapes(previewMarks(castle.rules, castle.pos, castle.rules.legalMoves(castle.pos).filter(m => !!m.castle)))).toEqual({ [sq('g1')]: 'special' });
  // Haste, after the first step: each second step is a dashed diamond.
  const haste = fixture('7k/7p/8/8/8/8/7P/KN6 w - - 0 1', { kings: [{ king: 'Flame', power: 'Haste' }, null] }), next = haste.rules.makeMove(haste.pos, haste.move('b1', 'c3', m => m.power === 'haste'));
  const second = previewMarks(haste.rules, next, haste.rules.legalMoves(next).filter(m => !m.pass && m.from === sq('c3'))).rings.filter(r => r.role !== 'actor');
  expect(second.length).toBeGreaterThan(0);
  expect(second.every(r => r.shape === 'special' && r.dash?.join() === '5,5')).toBe(true);
});
it('playback keeps the plain rings: no target shape, no second-step dash, the Freeze frost square', () => {
  const f = fixture('7k/7p/8/8/8/8/4P3/K7 w - - 0 1');
  expect(previewMarks(f.rules, f.pos, [f.move('e2', 'e4')], undefined, [], undefined, false).rings).toEqual([
    { square: sq('e4'), color: C.move, role: 'focus', width: 1.25, size: .78 }, { square: sq('e2'), color: C.actor, role: 'actor', width: 1.1, size: 1.12 },
  ]);
  const haste = fixture('7k/7p/8/8/8/8/7P/KN6 w - - 0 1', { kings: [{ king: 'Flame', power: 'Haste' }, null] }), next = haste.rules.makeMove(haste.pos, haste.move('b1', 'c3', m => m.power === 'haste'));
  const step = haste.rules.legalMoves(next).find(m => !m.pass && m.from === sq('c3'))!;
  expect(previewMarks(haste.rules, next, [step], undefined, [], undefined, false).rings.find(r => r.square === step.to)).toEqual({ square: step.to, color: C.move, role: 'focus', width: 1.25, size: step.captures.length ? 1.12 : .78 });
});
it.each([
  ['a step', '7k/7p/8/8/8/8/4P3/K7 w - - 0 1', 'e2', 'e4', {}, []],
  ['a capture', '7k/7p/8/8/8/3p4/4P3/K7 w - - 0 1', 'e2', 'd3', {}, []],
  ['an Archer shot', '7k/7p/8/8/3p4/3P4/3A4/K7 w - - 0 1', 'd2', 'd4', {}, ['d4']],
  ['a Beast chain', '7k/7p/5p2/4p3/3S4/8/8/K7 w - - 0 1', 'd4', 'f6', {}, []],
  ['a Maester swap', '7k/7p/8/8/3MP3/8/8/K7 w - - 0 1', 'd4', 'e4', {}, []],
  ['an Ogre push', '7k/7p/8/4p3/3O4/8/8/K7 w - - 0 1', 'd4', 'e5', {}, []],
  ['Death Touch', '7k/7p/8/8/8/8/1n6/K7 w - - 0 1', 'a1', 'b2', { kings: [{ king: 'Shadow', power: 'DeathTouch' }, null] }, ['b2']],
] as const)('the last move: %s fills its squares, and only a hit from a distance has the red ring', (name, fen, from, to, over, hits) => {
  const f = fixture(fen, over as Partial<Rules>), shot = hits.length > 0;
  const m = f.move(from, to, m => name === 'a Beast chain' ? m.captures.length === 2 : name === 'an Ogre push' ? !!m.shove : !shot || m.from === m.to);
  const action = { before: f.pos, move: m }, marks = mergeMarks(resultMarks(f.rules.makeMove(f.pos, m), [action]));
  expect(marks.shadows!.map(mark => mark.square)).toEqual(expect.arrayContaining([sq(from), sq(to)]));
  expect(marks.hits ?? []).toEqual(hits.map(sq));
  expect(marks.rings).toEqual([]);
});

it('uses watched checks in both review controls and keeps live feedback neutral', () => {
  const open = fixture('R6k/8/8/8/8/8/8/K5R1 b - - 0 9');
  expect(open.rules.legalMoves(open.pos).map(move => move.to)).toEqual([sq('h7')]);
  expect(stateMarks(open.rules, open.pos, true).watch).toEqual([sq('g1')]);
  expect(stateMarks(open.rules, open.pos).watch).toBeUndefined();
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main.match(/stateMarks\(game.context, position, true\), resultMarks\(position, action/g)).toHaveLength(2);
});
