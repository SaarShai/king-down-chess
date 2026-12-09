import { evalBoard, evalBoardAcc, evalBoardCtx, evaluateBoard, setEvalParams, shippedEvalParams } from '../ai/eval';
import { HIDDEN, nnueRefresh } from '../ai/nnue/net';
import { net2CtxOf, nnue2Refresh } from '../ai/nnue/net-v2';
import { newNet3Out, nnue3Out } from '../ai/nnue/net-v3';
import { NET_B64 } from '../ai/nnue/weights';
import { NET3_B64 } from '../ai/nnue/weights-v3';
import { mulberry32 } from '../sim/rng';
import { propertySeed } from '../../tools/lib/property-witness';
import { afterEach, expect, it } from 'vitest';
import { Game } from '../game';
import { doubleFirstPending, hasLegalMove, inCheck, legalMoves, makeMove, pseudoMoves, status, type Position, type Rules, type Move } from '../rules/engine';
import { positionKey } from '../rules/position-key';
import { repetitionIdentity } from '../rules/repetition';
import { DEFAULT_RULES, setRules } from '../rules/rules';
import { fromFen, toLan } from '../rules/setup';
import { MATE, matchPreviousCapture, probeImmediateMate, probeLine, probeQuiet, resetSearchState, search } from '../ai/search';
import { WhatIfCoach, coachCacheKey, confirmPlyGrade, extractGamePlies, gradePly, makePlyInput, terminalEval } from '../ai/what-if-coach';

afterEach(() => { setRules(); setEvalParams(); resetSearchState(); });

it('separates grade and hint keys across rules and exact histories', () => {
  const p = fromFen('7k/8/8/8/4P3/8/8/K7 w - - 0 5');
  const a = structuredClone(DEFAULT_RULES), b = { ...a, classicChess: !a.classicChess };
  const id = repetitionIdentity(p);
  const coach = new WhatIfCoach({ scheduler: () => () => {} });
  try {
    expect.soft(coachCacheKey(a,p,[],'e4-e5',2)).not.toBe(coachCacheKey(b,p,[],'e4-e5',2));
    expect.soft(coach['hintKey'](a,p,[id])).not.toBe(coach['hintKey'](b,p,[id]));
    expect.soft(coach['hintKey'](a,p,[])).not.toBe(coach['hintKey'](a,p,[id]));
  } finally { coach.dispose(); }
});

it('separates transposition entries until all reachable fromMove gates have opened', () => {
  setRules({ hands: [['Strike','Haste'],[]], fromMove: { Strike:5, Haste:8 } });
  const p = fromFen('7k/8/8/8/4P3/8/8/K7 w - - 0 1');
  const keys = Array.from({length:9}, (_,i) => probeLine({ ...p, move:i+1 }, []).root.tableKey);
  expect(new Set(keys.slice(0,8)).size).toBe(8);
  expect(keys[7]).toBe(keys[8]);
});

it('retains the underpromotion of a previously generated capture', () => {
  const p = fromFen('2r4k/1P6/8/8/8/8/8/K7 w - - 0 5');
  const candidates = legalMoves(p).filter(m => m.captures.length && m.promo);
  expect(candidates.length).toBeGreaterThan(1);
  for (const prior of candidates) expect(matchPreviousCapture(candidates, structuredClone(prior))).toEqual(prior);
});

it('scores a materially bare checkmate before a material draw', () => {
  setRules({hands:[['Freeze'],[]]});
  const p = fromFen('7k/5N2/8/8/8/8/8/K7 b - - 0 5 mh8w');
  expect(status(p)).toBe('checkmate');
  expect(search(p, {maxDepth:1}).score).toBe(-MATE);
});

it('evaluates each waiting Guard after an Archer shoots the last drop', () => {
  setRules({guardReserve:'any', guardCaptures:'none', guardImmune:false});
  const p = {...fromFen('7k/8/8/8/4a3/8/8/K7 w - - 0 5'), waiting:[4,0] as [number,number]};
  let line: Move[] = [];
  for (const drop of legalMoves(p).filter(m => m.drop)) {
    const q = makeMove(p,drop);
    const shot = legalMoves(q).find(m => m.to === m.from && m.captures.includes(drop.to));
    if (shot) { line = [drop,shot]; break; }
  }
  expect(line.length).toBe(2);
  const end = line.reduce(makeMove,p as ReturnType<typeof fromFen>);
  expect(end.board).toEqual(p.board);
  const fresh = probeLine(end,[]).root.eval;
  expect(probeLine(p,line).down[1].eval).toBe(fresh);
});

it('uses exact game history for both the coach and the immediate mate proof', () => {
  const rules = setRules({hands:[['Haste'],[]], fromMove:{Haste:5}});
  const p = fromFen('5r1k/6pp/8/8/2N5/8/8/K7 b - - 0 4');
  const move = legalMoves(p).find(m => toLan(p,m) === 'Rf8-g8')!;
  const after = makeMove(p,move);
  const old = [3,4].map(move => ({...after, move}));
  const keys = old.map(q => positionKey(q)), ids = old.map(repetitionIdentity);
  expect(keys).toEqual([positionKey(after),positionKey(after)]);
  expect(new Set([...ids,repetitionIdentity(after)]).size).toBe(3);
  expect.soft(terminalEval(after,p.turn,rules,ids)).toBeNull();
  expect.soft(probeImmediateMate(p,move,ids)).toBe('mate');
  const repeated = [repetitionIdentity(after),repetitionIdentity(after)];
  expect.soft(probeImmediateMate(p,move,repeated)).toBe('safe');
  const game = new Game('RNBQKBNR',rules);
  game.load(p); game.play(move); game.play(game.legal[0]);
  expect.soft(extractGamePlies(game)[1].historyIds).toEqual([repetitionIdentity(p)]);
});

it('proves an allowed mate on the last searched ply of a held turn', () => {
  const rules = setRules({hands:[['Freeze'],[]],markFree:true});
  const p = fromFen('4k3/r7/8/8/8/8/P7/4K3 w - - 0 5');
  const move = legalMoves(p).find(m => m.power === 'freeze')!;
  const step = makePlyInput(p,move,rules);
  expect(step.after.turn).toBe(p.turn);
  const grade = gradePly(step,{depth:3, best:{score:400,move:null,nodes:1,depth:3,incomplete:false},
    runner:{search:() => ({score:-MATE+3, move:null,nodes:1,depth:3,incomplete:false})}});
  expect(grade.confidence).toBe('Proven');
});

it('restores large imported Guard counts and mark durations on undo', () => {
  setRules({guardReserve:'any', hands:[['Freeze'],[]]});
  for (const n of [255,256,257,1024]) {
    const p = fromFen('7k/8/8/8/8/p7/P7/K7 w - - 0 5');
    p.waiting = [n,0]; p.marks = [{sq:16,left:n},undefined]; p.move = 2**31 + n;
    const m = legalMoves(p).find(m => !m.power && !m.drop)!;
    const trace = probeLine(p,[m]);
    expect(trace.up[0]).toEqual(trace.root);
  }
});

it('rebuilds both neural nets after every action and restores every search frame', () => {
  const rng = mulberry32(propertySeed);
  for (const [version,b64] of [[1,NET_B64],[3,NET3_B64]] as const) {
    setEvalParams({...shippedEvalParams(), evaluator:'residual', net:{b64,kind:'residual'}});
    setRules({hands:[['Freeze','Haste'],['Strike','MorphB']],markFree:true});
    for (let game=0; game<10; game++) {
      const root = fromFen('4k2r/pp4pp/8/2n5/3N4/8/PP4PP/R3K3 w - - 0 6');
      const states = [root], moves: Move[] = [];
      for (let i=0; i<5; i++) {
        const p = states[i], legal = legalMoves(p);
        if (!legal.length) break;
        const quiet = legal.filter(m=>!m.captures.length && !m.power && !m.drop && !m.pass && !m.swap && !m.shove && !m.promo);
        if (quiet.length) {
          const m = quiet[Math.floor(rng()*quiet.length)], actual = probeQuiet(p,m);
          expect(actual.after).toEqual(makeMove(p,m).board);
          expect(actual.back).toEqual(p.board);
        }
        const powers = legal.filter(m=>m.power), choices = i%2 === 0 && powers.length ? powers : legal;
        const m = choices[Math.floor(rng()*choices.length)];
        moves.push(m); states.push(makeMove(p,m));
      }
      const trace = probeLine(root,moves);
      for (const [i,snap] of [trace.root,...trace.down].entries()) {
        const p = states[i], acc = new Int32Array(2*HIDDEN);
        if (version === 1) nnueRefresh(p.board,acc);
        else {
          const ctx = net2CtxOf(p), out = newNet3Out();
          nnue2Refresh(p.board,acc,ctx); nnue3Out(ctx,out);
          expect(snap.out).toEqual(out);
        }
        expect(snap.acc).toEqual(acc);
        if (i) expect(trace.up[i-1]).toEqual(i === 1 ? trace.root : trace.down[i-2]);
      }
    }
  }
});

it('matches full move objects and uncached static scores at every make and unmake', () => {
  const starts = [
    { fen: 'r3k2r/1P3ppp/8/2PpP3/8/8/1p3PPP/R3K2R w KQkq d6 0 12', rules: {classicChess: true} },
    { fen: '4k2m/2pp2rp/1o1s4/2Nn4/2SL4/1G1A1M2/PPP1p1PP/OR2K2Q w - - 0 9',
      rules: {hands: [['EarthQuake', 'MorphB', 'Spawn2'], ['Haste', 'Salvation', 'Rage']]} },
    { fen: '4k3/1q4pp/8/2n5/2TN4/8/PP1C2PP/4K2R b - - 0 1',
      rules: {markFree: true, secondPlayerDoubleFirstTurn: true, hands: [['Strike', 'Morph'], ['Freeze', 'GrowthB']]} },
  ] satisfies { fen: string; rules: Partial<Rules> }[];
  for (const evaluator of ['linear', 'residual'] as const) {
    setEvalParams({...shippedEvalParams(), evaluator, net: {b64: NET3_B64, kind: 'residual'}});
    const rng = mulberry32(propertySeed);
    for (const {fen, rules} of starts) {
      setRules(rules);
      const states = [fromFen(fen)], moves: Move[] = [];
      for (let ply = 0; ply < 18; ply++) {
        const p = states[ply], before = p.board.slice();
        const legal = pseudoMoves(p).filter(m => {
          const after = makeMove(p, m);
          return !inCheck(after, p.turn) && (!doubleFirstPending(p) || !inCheck(after, p.turn === 0 ? 1 : 0));
        });
        expect(legalMoves(p)).toEqual(legal);
        expect(hasLegalMove(p)).toBe(legal.length > 0);
        expect(p.board).toEqual(before);
        if (!legal.length) break;
        const special = legal.filter(m => m.power || m.castle || m.promo || m.captures.length);
        const pool = special.length && ply % 3 !== 2 ? special : legal;
        const m = pool[Math.floor(rng() * pool.length)];
        moves.push(m); states.push(makeMove(p, m));
      }
      const trace = probeLine(states[0], moves);
      for (const [i, snap] of [trace.root, ...trace.down].entries()) {
        const p = states[i], ctx = net2CtxOf(p);
        const expected = evalBoardCtx(p.board, p.turn, ctx);
        expect(snap.staticEval).toBe(expected);
        if (i < moves.length) expect(trace.up[i].staticEval).toBe(expected);
        if (evaluator === 'linear') {
          expect(expected).toBe(evaluateBoard(p.board, p.turn));
          expect(expected).toBe(evalBoard(p.board, p.turn));
        } else {
          expect(snap.staticEval).toBe(evalBoardAcc(p.board, p.turn, ctx.power[0], ctx.power[1], snap.acc!, snap.out!));
        }
      }
    }
  }
});

it('returns deterministic legal scores, finds mates and avoids an immediate losing reply', () => {
  const rng = mulberry32(propertySeed);
  let p = fromFen('4k3/7p/8/8/3N4/8/P7/4K3 w - - 0 5');
  for (let i=0; i<12; i++) {
    const legal = legalMoves(p);
    resetSearchState();
    const a = search(p,{maxDepth:2,nodeBudget:5000});
    resetSearchState();
    const b = search(p,{maxDepth:2,nodeBudget:5000});
    expect(Number.isFinite(a.score) && legal.some(m=>toLan(p,m)===toLan(p,a.move!))).toBe(true);
    expect([a.score,a.move]).toEqual([b.score,b.move]);
    p = makeMove(p,legal[Math.floor(rng()*legal.length)]);
  }
  for (const [fen,win] of [
    ['7k/8/6K1/8/8/8/8/1Q6 w - - 0 5',true],
    ['r5k1/5ppp/8/1N6/8/8/5PPP/6K1 w - - 0 5',false],
  ] as const) {
    const root = fromFen(fen), legal = legalMoves(root);
    const mates = (q: Position) => status(q) === 'checkmate';
    const loses = (m: Move) => { const q=makeMove(root,m); return legalMoves(q).some(r=>mates(makeMove(q,r))); };
    const winning = legal.filter(m=>mates(makeMove(root,m)));
    const chosen = search(root,{maxDepth:2}).move!;
    if (win) { expect(winning.length).toBeGreaterThan(0); expect(winning).toContainEqual(chosen); }
    else { expect(legal.some(loses) && legal.some(m=>!loses(m))).toBe(true); expect(loses(chosen)).toBe(false); }
  }
});

it('agrees with Game on terminal outcomes and keeps completed grades after every cut confirmation', () => {
  for (const [fen,code] of [
    ['7k/6Q1/5K2/8/8/8/8/8 b - - 100 51','checkmate'],
    ['7k/5Q2/6K1/8/8/8/8/8 b - - 100 51','stalemate'],
    ['7k/8/8/8/8/8/P7/K7 w - - 100 51','draw50'],
    ['7k/8/8/8/8/8/8/K7 w - - 0 5','drawMaterial'],
  ] as const) {
    const p = fromFen(fen), game = new Game('RNBQKBNR');
    game.load(p);
    expect(game.status).toBe(code);
    expect(search(p,{maxDepth:1}).score).toBe(code === 'checkmate' ? -MATE : 0);
  }
  const rules = setRules(), p = fromFen('4k3/r7/8/8/8/8/P7/4K3 w - - 0 5');
  const step = makePlyInput(p,legalMoves(p)[0],rules);
  for (const depth of [2,3,4]) for (const swing of [100,400,MATE-2]) {
    const result = (score:number,incomplete:boolean) => ({score, move:null,nodes:1,depth,incomplete});
    const base = gradePly(step,{depth,best:result(swing,false),runner:{search:()=>result(swing,false)}});
    expect(confirmPlyGrade(step,base,depth+2,{best:result(swing,false),runner:{search:()=>result(-swing,true)}})).toBe(base);
  }
});

it('hashes every rule field and ignores object insertion order in coach keys', () => {
  const p = fromFen('7k/8/8/8/8/8/P7/K7 w - - 0 5');
  const rules = structuredClone(DEFAULT_RULES), id = repetitionIdentity(p);
  const coach = new WhatIfCoach({scheduler:()=>()=>{}});
  const keys = (r: Rules) => [coachCacheKey(r,p,[id],'a2-a3',2),coach['hintKey'](r,p,[id])];
  try {
    const base = keys(rules);
    expect(keys(Object.assign({}, ...Object.entries(rules).reverse().map(([k,v])=>({[k]:v}))))).toEqual(base);
    for (const [field,value] of Object.entries(rules)) {
      // Probe canonical content, including fields this position does not exercise.
      const changed = typeof value === 'boolean' ? !value : typeof value === 'number' ? value+1 :
        Array.isArray(value) ? [...value,0] : value && typeof value === 'object' ? {...value,Strike:12} : String(value)+'*';
      const next = keys({...rules,[field]:changed});
      expect(next[0],field).not.toBe(base[0]); expect(next[1],field).not.toBe(base[1]);
    }
  } finally { coach.dispose(); }
});
