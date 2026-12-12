import { createHash } from 'node:crypto';
import { stampedReplay, unstampedReplay } from '../../tools/fixtures/stamped-replay';
import { isDeepStrictEqual } from 'node:util';
import { Game } from '../game';
import * as engine from '../rules/engine';
import * as z from '../rules/position-key';
import { expectedHalfmove } from '../../tools/rules-matrix/oracles';
import { DEAL_CARDS } from '../content/cards';
import { repetitionIdentity } from '../rules/repetition';
import { decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript } from '../rules/transcript';
import { mulberry32 } from '../sim/rng';
import { designCode, fromPreset, presetOf, specOf } from '../workshop/model';
import { propertySeed } from '../../tools/lib/property-witness';
import { afterEach, expect, it } from 'vitest';
import { ALL_CARDS, KINGS, L, P, R, status, typeOf, legalMoves, makeMove, materialDraw, parseSq, type Color, type KingName, type Move, type Position, type Rules } from '../rules/engine';
import { fromFen, toFen, toLan, wireFen } from '../rules/setup';
import { setRules, type CardName } from '../rules/rules';
import { positionKey, markLeftIndex, Z_LEFT_LO, Z_LEFT_HI, Z_LEFTB_LO, Z_LEFTB_HI } from '../rules/position-key';
import { probeLine } from '../ai/search';
import { parseLan } from '../sim/replay';
import { turnOf } from '../turn';

afterEach(() => { setRules(); });

const bare = '7k/8/8/8/8/8/8/K7 w - - 0 1';
const dead = (p: Position) => materialDraw(p.board, p.used, p.lost, p.waiting, p.drawn, p.last);

it('distinguishes both castles with each of the four held-turn cards', () => {
  setRules({ classicChess: true, hands: [['Haste', 'Rage', 'RageB', 'Rally'], []] });
  const p = fromFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  const castles = legalMoves(p).filter(m => m.castle);
  const names = castles.map(m => toLan(p, m));
  expect(names.sort()).toEqual(['O-O', 'O-O-O'].flatMap(base => ['', '!H', '!A', '!B', '!J'].map(s => base + s)).sort());
  for (const m of castles) expect(parseLan(p, toLan(p, m))).toEqual(m);
});

it.each(['Growth', 'GrowthB'] as const)('keeps a copied %s with a Spawn in the pile alive', growth => {
  setRules({ hands: [['Mirror'], [growth]], piles: [['Spawn'], ['Freeze']] });
  const p: Position = { ...fromFen(bare), last: [undefined, growth], used: [0, 1] };
  expect(legalMoves(p).some(m => m.via === 'mirror' && m.power === growth.toLowerCase())).toBe(true);
  expect(dead(p)).toBe(false);
});

it.each(['Morph','MorphB'] as CardName[])('keeps a waiting Guard alive for %s', card => {
  setRules({ hands: [[card], []], guardReserve: 'any', guardCaptures: 'none' });
  expect(dead({ ...fromFen(bare), waiting: [1, 0] })).toBe(false);
});

it.each(['Freeze', 'GrowthB', 'Haste', 'Rage', 'RageB', 'Rally'] as const)('finishes two Black opening actions after %s', card => {
  setRules({ hands: [[], [card]], piles: [[], ['Spawn']], markFree: true, secondPlayerDoubleFirstTurn: true });
  const p = fromFen('4k2r/8/8/8/8/8/P7/K7 b - - 0 1');
  const a = legalMoves(p).find(m => m.power === card.toLowerCase())!;
  const mid = makeMove(p, a);
  expect(mid.doubled).toBeUndefined();
  const b = legalMoves(mid).find(m => m.pass) ?? legalMoves(mid)[0];
  const second = makeMove(mid, b);
  expect([second.turn, second.doubled, second.move]).toEqual([1, true, 1]);
  const turn = turnOf({ pos: second, history: [{ pos: p }, { pos: mid }], legal: legalMoves(second), inCheck: false, status: 'playing' }, 0);
  expect([turn.midWay, turn.waits, turn.ready]).toEqual([true, false, false]);
  const c = legalMoves(second).find(m => !m.power)!;
  const end = makeMove(second, c);
  expect([end.turn, end.doubled, end.move]).toEqual([0, undefined, 2]);
  expect(probeLine(p, [a,b,c]).down.map(s => [s.turn, s.doubled, s.key]))
    .toEqual([mid, second, end].map(q => [q.turn, !!q.doubled, positionKey(q)]));
});

it('keeps en passant available after Black opens with a still, paid Freeze', () => {
  setRules({ classicChess: true, secondPlayerDoubleFirstTurn: true, markFree: false, hands: [[], ['Freeze']] });
  const p = fromFen('4k3/8/8/8/3pP3/8/N7/4K3 b - e3 0 1');
  const mark = legalMoves(p).find(m => m.power === 'freeze' && m.to === parseSq('a2'))!;
  const q = makeMove(p, mark);
  expect(q.ep).toBe(parseSq('e3'));
  expect(legalMoves(q).some(m => m.to === q.ep && m.captures.includes(parseSq('e4')))).toBe(true);
  expect(probeLine(p, [mark]).down[0].ep).toBe(q.ep);
});

it('refuses to swap an enemy pawn onto either back rank in the Workshop', () => {
  setRules({ design: { squares: [], lines: ['n'], rules: [{ when: { on: 'always' }, does: { a: 'swap', with: 'enemy' } }], like: null } });
  for (const fen of ['7k/8/8/8/8/8/1p6/KT6 w - - 0 1', 'kt6/1P6/8/8/8/8/8/7K b - - 0 1']) {
    expect(legalMoves(fromFen(fen)).filter(m => m.swap), fen).toEqual([]);
  }
});

it.each([0, 1] as const)('hashes a Rescue that extends side %i’s mark to four', by => {
  setRules({ hands: [['Rescue'], ['Rescue']], markFree: true });
  const p = fromFen(by ? '4k3/r7/8/8/8/8/R7/4K3 b - - 0 2 ma2b3' : '4k3/r7/8/8/8/8/R7/4K3 w - - 0 2 ma7w3');
  const m = legalMoves(p).find(m => m.power === 'rescue')!;
  const q = makeMove(p, m);
  expect(q.marks![by]!.left).toBe(4);
  const one = structuredClone(q);
  one.marks![by]!.left = 1;
  expect(positionKey(q)).not.toBe(positionKey(one));
  expect(probeLine(p, [m]).down[0].key).toBe(positionKey(q));
});

it('can draw a Mirror and then copy the last Spawn', () => {
  setRules({hands:[['GrowthB'],['Spawn']], piles:[['Mirror'],[]]});
  const p: Position = {...fromFen(bare), used:[0,1], last:[undefined,'Spawn']};
  const draw = legalMoves(p).find(m => m.power === 'growthb')!;
  const free = makeMove(p,draw);
  const pass = legalMoves(free).find(m => m.pass)!;
  const reply = makeMove(free,pass);
  const own = makeMove(reply,legalMoves(reply)[0]);
  expect(legalMoves(own).some(m => m.via === 'mirror' && m.drop)).toBe(true);
  expect(dead(p)).toBe(false);
});

it('does not claim a 50-move draw during a free GrowthB while its closing pass advances the clock', () => {
  setRules({hands:[['GrowthB'],[]],piles:[['Freeze'],[]]});
  const p = fromFen('7k/8/8/8/8/8/P7/K7 w - - 99 5');
  const q = makeMove(p, legalMoves(p).find(m => m.power === 'growthb')!);
  const end = makeMove(q, legalMoves(q).find(m => m.pass)!);
  expect([q.halfmove, status(q), end.halfmove, status(end)]).toEqual([99, 'playing', 100, 'draw50']);
});

it('preserves both mark slots and follows a warded piece across the board', () => {
  for (const side of [0,1] as const) {
    setRules({ hands:[['IceWall'],['IceWall']], markFree:true, markTurns:2 });
    const start = fromFen('4k3/7r/8/8/8/8/R7/4K3 w - - 0 5');
    const p = { ...start, turn:side };
    const q = makeMove(p,legalMoves(p).find(m => m.power === 'ward' && typeOf(p.board[m.to]) === R)!);
    const move = legalMoves(q).find(m => m.from === q.marks![side]!.sq && m.to !== m.from && !m.power)!;
    const next = makeMove(q,move);
    const ward = legalMoves(next).find(m => m.power === 'ward' && typeOf(next.board[m.to]) === R)!;
    const both = makeMove(next,ward);
    expect(both.marks![side]).toEqual({sq:move.to,left:2,ward:true});
    expect(both.marks![(side ^ 1) as Color]).toEqual({sq:ward.to,left:2,ward:true});
  }
});

it('applies the Paladin capture rule to every card capture the engine offers', () => {
  const observed = new Set<string>();
  for (const card of ALL_CARDS) {
    for (const mode of ['always','nonPawn','never'] as const) for (const paladinReturn of [false,true]) {
      setRules({ hands:[[card],[]], paladinKamikaze:mode, paladinReturn, strikeMode:'capture', strikeCaptures:true });
      for (const fen of ['7k/8/2pnr3/3L4/4N3/8/8/K7', '7k/8/3p4/1n1L1r2/3B4/8/8/K7',
        '7k/8/8/2nrn3/3Lp3/2B1N3/8/K7','7k/8/8/8/3L4/2Nn4/2np4/K7','3r3k/8/8/4n3/3L4/8/8/K7']) {
        const p = fromFen(fen + ' w - - 0 6');
        for (const m of legalMoves(p)) if (m.power && typeOf(p.board[m.from]) === L && m.captures.length) {
          observed.add(m.power);
          const dies = !paladinReturn && (mode === 'always' || (mode === 'nonPawn' && m.captures.some(s => typeOf(p.board[s]) !== P)));
          expect(!!m.selfRemove, card + ' ' + toLan(p,m)).toBe(dies);
          if (dies) expect(makeMove(p,m).board[m.to]).toBe(0);
        }
      }
    }
  }
  for (const tag of ['strike','control','burn','firestarter']) expect(observed.has(tag),tag).toBe(true);
});

function checkKeyIndices(p: Position): void {
  const check = (lo: Int32Array, hi: Int32Array, i: number) => {
    if (!Number.isInteger(lo[i]) || !Number.isInteger(hi[i])) throw new Error('Zobrist index ' + i + ' in ' + toFen(p));
  };
  p.board.forEach((v,s) => { if (v) check(z.Z_LO,z.Z_HI,z.zIndex(v,s)); });
  for (const c of [0,1] as const) {
    const used = p.used?.[c] ?? 0, mark = p.marks?.[c], last = p.last?.[c];
    check(z.Z_USED_LO,z.Z_USED_HI,z.usedIndex(c,used));
    check(z.Z_WAIT_LO,z.Z_WAIT_HI,z.waitIndex(c,p.waiting?.[c] ?? 0));
    check(z.Z_DRAWN_LO,z.Z_DRAWN_HI,z.drawnIndex(c,p.drawn?.[c] ?? 0));
    if (last) check(z.Z_LAST_LO,z.Z_LAST_HI,z.lastIndex(c,ALL_CARDS.indexOf(last)));
    if (mark) {
      check(z.Z_MARK_LO,z.Z_MARK_HI,64*c+mark.sq);
      check(c ? z.Z_LEFTB_LO : z.Z_LEFT_LO,c ? z.Z_LEFTB_HI : z.Z_LEFT_HI,z.markLeftIndex(mark.left ?? 1));
    }
  }
  p.lost?.forEach((count,i) => { if (count) check(z.Z_LOST_LO,z.Z_LOST_HI,z.lostIndex(i,count)); });
  if (p.haste !== undefined) check(z.Z_HASTE_LO,z.Z_HASTE_HI,p.haste);
  if (p.rage) check(z.Z_RAGE_LO,z.Z_RAGE_HI,p.rage-1);
  if (p.ep !== undefined) check(z.Z_EP_LO,z.Z_EP_HI,p.ep & 7);
}

it('replays 216 seeded games across every king power, dealt card and Workshop rules', () => {
  const rng = mulberry32(propertySeed);
  const powers = (Object.keys(KINGS) as KingName[]).flatMap(king => KINGS[king].map(power => ({king,power})));
  const workshop = {...fromPreset(presetOf('maester')),name:'Test Ward',letter:'W'};
  const powerCoverage = new Set<string>(), cardCoverage = new Set<string>();
  let actions = 0, kdgn = 0;
  for (let i = 0; i < 216; i++) {
    const j = Math.floor(i / 6), mode = i % 6, card = DEAL_CARDS[j % DEAL_CARDS.length];
    const patch: Partial<Rules> = { secondPlayerDoubleFirstTurn:i % 4 < 2, markFree:i % 7 !== 0, markTurns:(1+i%2) as 1|2 };
    let army = 'RNBQKBNR';
    if (mode === 0) {
      patch.kings = [powers[j % powers.length], powers[(j+5) % powers.length]];
      for (const k of patch.kings) if (k) powerCoverage.add(k.power);
    } else if (mode === 1 || mode === 2) {
      patch.hands = [card === 'GrowthB' ? [card] : [card, 'GrowthB'], [DEAL_CARDS[(j+5)%DEAL_CARDS.length]]];
      for (const h of patch.hands) for (const c of h) cardCoverage.add(c);
      patch.piles = [['Spawn'], ['MorphB']];
      if (mode === 2) patch.fromMove = { Strike:2, Freeze:3 };
    } else if (mode === 3) patch.classicChess = true;
    else if (mode === 4) { patch.guardReserve = 'any'; patch.guardNoSecondRank = true; patch.guardNoCapital = true; army = 'RNBGKBNR'; }
    else { patch.design = {...specOf(workshop), code:designCode(workshop)}; army = 'RNBTKBNR'; }
    const rules = setRules(patch);
    const game = new Game(army,rules);
    const states = [game.pos], moves: Move[] = [];
    for (let n=0; n < 4 && game.status === 'playing'; n++) {
      const p = game.pos, frozen = structuredClone(p), names = game.legal.map(m => toLan(p,m));
      const where = () => JSON.stringify({seed:propertySeed, game:i, fen:toFen(p), line:game.history.map(h => h.lan)});
      if (new Set(names).size !== names.length) throw new Error('duplicate LAN ' + where());
      const special = game.legal.filter(m => m.power || m.drop || m.swap || m.castle);
      const candidates = special.length && rng() < .7 ? special : game.legal;
      const m = candidates[Math.floor(rng()*candidates.length)];
      if (!isDeepStrictEqual(parseLan(p,toLan(p,m)),m)) throw new Error('LAN round trip ' + where());
      const q = makeMove(p,m), fen = toFen(q), wire = wireFen(fen);
      if (!isDeepStrictEqual(frozen,p) || toFen(fromFen(fen)) !== fen || repetitionIdentity(fromFen(fen)) !== repetitionIdentity(q))
        throw new Error('immutable move or FEN round trip ' + where());
      if (wire.split(' ').slice(0,6).join(' ') !== fen.split(' ').slice(0,6).join(' ') ||
          wire.split(' ')[6]?.split('/').some(s => /^p\d+$/.test(s)) || wireFen(toFen(fromFen(wire))) !== wire)
        throw new Error('legacy wire FEN ' + where());
      if (q.halfmove !== expectedHalfmove(engine,p,m)) throw new Error('50-move clock ' + where());
      for (let s=0; s<64; s++) {
        const v = q.board[s], r = s>>3;
        if (typeOf(v) === P && (r === 0 || r === 7)) throw new Error('edge pawn ' + where());
        if (typeOf(v) === engine.G && v !== p.board[s] &&
            ((rules.guardNoSecondRank && r === (engine.colorOf(v) ? 6 : 1)) ||
             (rules.guardNoCapital && [27,28,35,36].includes(s)))) throw new Error('Guard landing ' + where());
      }
      game.play(m);
      states.push(q); moves.push(m); actions++;
    }
    const probe = probeLine(states[0],moves);
    for (const [n,frame] of [probe.root,...probe.down].entries()) {
      const p = states[n];
      checkKeyIndices(p);
      if (frame.key !== positionKey(p) || frame.id !== repetitionIdentity(p) ||
          (n && !isDeepStrictEqual(probe.up[n-1],n === 1 ? probe.root : probe.down[n-2])))
        throw new Error(JSON.stringify({seed:propertySeed,game:i,fen:toFen(states[0]),line:game.history.slice(0,n).map(h=>h.lan),frame:n}));
    }
    if (j % 6 === 0) {
      expect(toFen(replayTranscript(parseTranscript(formatTranscript(game))).pos)).toBe(toFen(game.pos));
      kdgn++;
    }
  }
  expect(actions).toBeGreaterThanOrEqual(216*2);
  expect([powerCoverage.size,kdgn]).toEqual([12,36]);
  expect(cardCoverage).toEqual(new Set([...DEAL_CARDS, 'GrowthB']));
  console.info('seeded games',{seed:propertySeed,games:216,actions,powers:powerCoverage.size,cards:cardCoverage.size,kdgn});
});

it('can wait for the opposite side to play Growth and then copy it', () => {
  setRules({hands:[['Mirror'],['Growth']],piles:[['Spawn'],['Freeze']]});
  let p = {...fromFen(bare),turn:1 as Color};
  expect(dead(p)).toBe(false);
  for (const tag of ['growth','growth',undefined,'spawn']) {
    const m = legalMoves(p).find(m => m.power === tag)!;
    p = makeMove(p,m);
  }
  expect(p.board.some(v=>typeOf(v)===P)).toBe(true);
});

it('can use MirrorB to reach a second pile card while one natural Growth reaches only the first', () => {
  for (const copy of [false,true]) {
    setRules({hands:[copy ? ['GrowthB','MirrorB'] : ['GrowthB'],[]], piles:[['Freeze','Spawn'],[]]});
    const p = fromFen(bare);
    expect(dead(p)).toBe(!copy);
    if (copy) {
      const m = legalMoves(p).find(m=>m.via === 'mirrorb' && m.power === 'growthb')!;
      expect(makeMove(p,m).used).toEqual([2,0]);
    }
  }
});

it('indexes every mark-duration key in bounds on both sides, including long imported durations', () => {
  const tables = [Z_LEFT_LO,Z_LEFT_HI,Z_LEFTB_LO,Z_LEFTB_HI];
  for (const left of [0,1,2,3,4,5,6,7,8,9,10,11,12,255,256,2**32,Number.MAX_SAFE_INTEGER]) {
    const i = markLeftIndex(left);
    for (const table of tables) expect(i >= 0 && i < table.length && Number.isInteger(table[i])).toBe(true);
  }
  expect(new Set(Array.from({length:11},(_,n)=>markLeftIndex(n))).size).toBe(11);
});

it('reads numbered castles in old KDGN and keeps their version-one replay codes byte-identical', () => {
  const game = new Game('RNBQKBNR',{classicChess:true,hands:[['Haste','Rally'],[]],beastChainMax:0});
  game.load(game.context.fromFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 6'));
  // SHA-256 of the public replay codes emitted by the base version for ordinary, Haste and Rally.
  const hashes = ['d8d292bc012b68798822b3c551799cd7af036b68062de28c5825cfeb442ea564',
    'c4eefc9187773b621d233e2573a1c0122bab5e4c422f7143443a6c0ba3835964',
    'd5a8384053ebcde2cd47cc27412af23a5e5460e6bee1e9cda19f95226755e4d1'];
  for (const [i,m] of game.legal.filter(m=>m.castle?.from===7).entries()) {
    game.play(m);
    const data = parseTranscript(formatTranscript(game)), old = {...data,moves:['O-O#'+(i+1)]};
    const stamped = encodeReplayCode(old), code = unstampedReplay(stamped, game);
    expect(createHash('sha256').update(code).digest('hex')).toBe(hashes[i]);
    expect(stamped).toBe(stampedReplay(code, game));
    expect(decodeReplayCode(stamped).moves).toEqual(data.moves);
    expect(decodeReplayCode(code).moves).toEqual(data.moves);
    expect(toFen(replayTranscript(old).pos)).toBe(toFen(game.pos));
    game.undo();
  }
});

it('clears only the affected classic castling rights and preserves them on a still action', () => {
  for (const c of [0,1] as const) {
    setRules({classicChess:true,hands:[['Freeze'],['Freeze']],markFree:true});
    const p = {...fromFen('r3k2r/7p/8/8/8/8/P7/R3K2R w KQkq - 0 5'),turn:c};
    for (const move of legalMoves(p)) {
      const q = makeMove(p,move);
      const rights = [[7,4],[0,4],[63,60],[56,60]].reduce((mask,[rook,king],bit) => {
        if (move.power === 'freeze' || (move.from !== king && move.from !== rook && !move.captures.includes(rook))) return mask | 1<<bit;
        return mask;
      },0);
      expect(q.castle ?? 0,toLan(p,move)).toBe(rights);
    }
  }
});

it('allows a held power before each of Black’s two opening actions', () => {
  setRules({secondPlayerDoubleFirstTurn:true,markFree:true,hands:[[],['Freeze','GrowthB']],piles:[[],['Spawn']]});
  let p = fromFen('4k2r/8/8/8/8/8/P7/K7 b - - 0 1');
  for (const [i,tag] of ['freeze','pass','growthb','pass'].entries()) {
    const m = legalMoves(p).find(m=>tag === 'pass' ? m.pass : m.power === tag)!;
    p = makeMove(p,m);
    expect([p.turn,!!p.doubled,p.move]).toEqual(i===3 ? [0,false,2] : [1,i>0,1]);
  }
});
