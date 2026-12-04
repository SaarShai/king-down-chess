import { afterEach, describe, expect, it } from 'vitest';
import { RULES, setRules, type Rules } from './rules';
import { legalMoves, makeMove, pseudoMoves, status, type Position } from './engine';
import { fromFen, startPosition, toLan } from './setup';
import { RuleContext, activeContext, registerContextScope, ruleSignature, withRules } from './rule-context';
import { evalParams, evaluate } from '../ai/eval';
import { resetSearchState, search } from '../ai/search';

// e5 is (+2,+2) and e4 is (+2,+1) from the archer: `classic` shoots neither, `ring2` both.
const FEN = '7k/8/8/4p3/4p3/2A5/8/K7 w - - 0 1';
const moves = () => { const pos = fromFen(FEN); return pseudoMoves(pos).map(m => toLan(pos, m)).sort(); };
const badHand: Partial<Rules> = { hands: [['Haste'], []], kings: [{ king: 'Flame', power: 'Haste' }, null] };
const removals: (() => void)[] = [];
const scope = (name: string, enter: Parameters<typeof registerContextScope>[1]) => { removals.push(registerContextScope(name, enter)); };

afterEach(() => { while (removals.length) removals.pop()!(); setRules(); });

describe('withRules', () => {
  it('restores the prior rules after a run, a throw in fn, a throw in setRules and a refused thenable', () => {
    setRules({ ogreMode: 'repel' }); // a prior that is not the defaults
    const before = structuredClone(RULES);
    expect(withRules({ archerShots: 'ring2' }, r => { expect(r.ogreMode).toBe('push'); return r.archerShots; })).toBe('ring2');
    expect(RULES).toEqual(before);
    expect(() => withRules({ archerShots: 'ring2' }, () => { throw new Error('body'); })).toThrow('body');
    expect(RULES).toEqual(before);
    expect(() => withRules(badHand, () => 1)).toThrow('hand');
    expect(RULES).toEqual(before);
    let ran = false;
    expect(() => withRules({ archerShots: 'ring2' }, () => { ran = true; return Promise.resolve(1); })).toThrow(TypeError);
    expect(ran).toBe(true);
    expect(RULES).toEqual(before);
  });

  it('refuses a key that is not a rule before it writes anything', () => {
    setRules({ ogreMode: 'repel' });
    const before = structuredClone(RULES), keys = Object.keys(RULES);
    let ran = false;
    expect(() => withRules({ ogreStep: true } as never, () => { ran = true; })).toThrow('ogreStep');
    expect(ran).toBe(false);
    expect(RULES).toEqual(before);
    expect(Object.keys(RULES)).toEqual(keys);
  });

  it('nests and restores level by level', () => {
    withRules({ archerShots: 'ring2' }, () => {
      withRules({ archerShots: 'classic', ogreMode: 'repel' }, inner => {
        expect([inner.archerShots, inner.ogreMode]).toEqual(['classic', 'repel']);
      });
      expect([RULES.archerShots, RULES.ogreMode]).toEqual(['ring2', 'push']);
    });
    expect(RULES.archerShots).toBe('far2');
  });

  it('runs two variants in turn and leaves the default moves outside', () => {
    const outside = moves();
    const classic = withRules({ archerShots: 'classic' }, moves), ring = withRules({ archerShots: 'ring2' }, moves);
    expect(classic.filter(s => s.includes('*'))).toEqual([]);
    expect(ring.filter(s => s.includes('*'))).toEqual(['Ac3*e4', 'Ac3*e5']);
    expect(withRules({ archerShots: 'classic' }, moves)).toEqual(classic);
    expect(moves()).toEqual(outside);
  });
});

describe('RuleContext', () => {
  it('holds frozen, complete, validated rules and restores after run', () => {
    const before = structuredClone(RULES);
    const ctx = new RuleContext({ archerShots: 'ring2', hands: [['Freeze'], []] });
    expect(RULES).toEqual(before); // validation leaves no trace
    expect(Object.keys(ctx.rules).sort()).toEqual(Object.keys(RULES).sort());
    expect(Object.isFrozen(ctx.rules) && Object.isFrozen(ctx.rules.hands) && Object.isFrozen(ctx.rules.hands[0])).toBe(true);
    expect(Object.isFrozen(ctx) && Object.isFrozen(ctx.options)).toBe(true);
    expect(() => new RuleContext(badHand)).toThrow('hand');
    expect(RULES).toEqual(before);
    expect(() => new RuleContext({ notARule: 1 } as never)).toThrow('notARule');
    expect(Object.keys(RULES)).toEqual(Object.keys(before));
    expect(ctx.run(c => { expect(c).toBe(ctx); expect(activeContext()).toBe(ctx); return RULES.archerShots; })).toBe('ring2');
    expect(RULES).toEqual(before);
    expect(() => ctx.run(() => { throw new Error('body'); })).toThrow('body');
    expect(() => ctx.run(() => ({ then() {} }))).toThrow(TypeError);
    expect(RULES).toEqual(before);
    expect(activeContext()).toBeNull();
  });

  it('runs two contexts in turn and nests them', () => {
    const outside = moves();
    const classic = new RuleContext({ archerShots: 'classic' }), ring = new RuleContext({ archerShots: 'ring2' });
    const a = classic.run(moves), b = ring.run(moves);
    expect(a).not.toEqual(b);
    expect(b.filter(s => s.includes('*'))).toEqual(['Ac3*e4', 'Ac3*e5']);
    classic.run(() => {
      expect(ring.run(() => { expect(activeContext()).toBe(ring); return moves(); })).toEqual(b);
      expect(activeContext()).toBe(classic);
      expect(moves()).toEqual(a);
    });
    expect(moves()).toEqual(outside);
  });

  it('gives equal ids to equal content and different ids to different content', () => {
    const id = (over?: Partial<Rules>, options?: ConstructorParameters<typeof RuleContext>[1]) => new RuleContext(over, options).id;
    expect(id()).toBe(id({}));
    expect(id({ archerShots: 'far2' })).toBe(id()); // a default spelled out is no difference
    expect(id({ ogreMode: 'repel', archerShots: 'ring2' })).toBe(id({ archerShots: 'ring2', ogreMode: 'repel' }));
    expect(id(undefined, { values: { N: 300, B: 320 } })).toBe(id(undefined, { values: { B: 320, N: 300 } }));
    expect(id()).toMatch(/^[0-9a-f]{16}$/);
    const ids = [id(), id({ ogreMode: 'repel' }), id({ archerShots: 'ring2' }), id(undefined, { label: 'x' }), id(undefined, { values: { N: 300 } }), id(undefined, { values: { N: 301 } }), id(undefined, { evaluator: 'nnue' })];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('context scopes', () => {
  it('enter in order after the rules, leave in reverse, also on a throw', () => {
    const log: string[] = [];
    for (const name of ['a', 'b', 'c']) scope(name, ctx => { log.push(`in ${name} ${RULES.archerShots} ${ctx.options.label}`); return () => log.push(`out ${name} ${RULES.archerShots}`); });
    const ctx = new RuleContext({ archerShots: 'ring2' }, { label: 'L' });
    ctx.run(() => log.push('body'));
    expect(log).toEqual(['in a ring2 L', 'in b ring2 L', 'in c ring2 L', 'body', 'out c ring2', 'out b ring2', 'out a ring2']);
    log.length = 0;
    expect(() => ctx.run(() => { throw new Error('body'); })).toThrow('body');
    expect(log.filter(s => s.startsWith('out'))).toEqual(['out c ring2', 'out b ring2', 'out a ring2']);
    expect(RULES.archerShots).toBe('far2');
  });

  it('leaves the entered scopes when a later scope throws on entry', () => {
    const log: string[] = [];
    scope('a', () => () => log.push('out a'));
    scope('b', () => { throw new Error('enter b'); });
    scope('c', () => () => log.push('out c'));
    const before = structuredClone(RULES);
    expect(() => new RuleContext({ archerShots: 'ring2' }).run(() => log.push('body'))).toThrow('enter b');
    expect(log).toEqual(['out a']);
    expect(RULES).toEqual(before);
    expect(activeContext()).toBeNull();
  });

  it('runs a replaced scope once and an unregistered scope never', () => {
    const log: string[] = [];
    const removeOld = registerContextScope('twice', () => { log.push('old'); });
    scope('twice', () => { log.push('new'); });
    const removeGone = registerContextScope('gone', () => { log.push('gone'); });
    removeGone();
    removeOld(); // the old remover does not remove the replacement
    new RuleContext().run(() => log.push('body'));
    expect(log).toEqual(['new', 'body']);
  });
});

describe('ruleSignature', () => {
  it('changes only when a named field changes', () => {
    const keys = ['ogreMode', 'kings'] as const;
    const base = ruleSignature(new RuleContext().rules, keys);
    expect(ruleSignature(new RuleContext({ archerShots: 'ring2' }).rules, keys)).toBe(base);
    expect(ruleSignature(new RuleContext({ ogreMode: 'repel' }).rules, keys)).not.toBe(base);
    expect(ruleSignature(new RuleContext({ kings: [{ king: 'Flame', power: 'Haste' }, null] }).rules, keys)).not.toBe(base);
    expect(ruleSignature(RULES, keys)).toBe(base);
    expect(ruleSignature(RULES, ['kings', 'ogreMode'])).not.toBe(base); // key order is part of the key
  });
});

/*
 * Why the solo runs below start each search cold: `search` keeps its tables warm only while the table
 * context (`tableContext` in src/ai/search.ts) matches, and that context holds JSON of `RULES` and
 * `evalParams()`. Interleaved, each search follows a search of the other variant, so no context ever
 * matches and every search starts from zeroed tables (`prepareTables` with no seed). A solo run with one
 * reset keeps its tables between plies by design, so its moves may differ. The equality that holds by
 * construction is thus: interleaved (one reset at the start) equals solo with a reset before each search.
 * That proves the point: nothing of variant B reaches a search of variant A, or the lists would part.
 */
describe('two rule variants share a thread', () => {
  const PLIES = 12, OGRE_BOARD = '4k3/8/8/8/3O4/8/8/4K3 w - - 0 1';
  const variants = [
    // One start for both: their position keys collide, so only the context keeps the two tables apart.
    { context: new RuleContext({ ogreStep2: false }), back: 'RNBQKONR' },
    { context: new RuleContext({ ogreStep2: true }), back: 'RNBQKONR' },
  ];
  /** One Bot ply inside the variant's own context: a legal move at depth 2, no clock. */
  const ply = (context: RuleContext, pos: Position, out: string[], cold: boolean): Position => context.run(() => {
    if (status(pos) !== 'playing') return pos;
    if (cold) resetSearchState();
    const m = search(pos, { maxDepth: 2 }).move;
    expect(m, `${context.id} ply ${out.length}`).not.toBeNull();
    expect(legalMoves(pos)).toContainEqual(m);
    out.push(toLan(pos, m!));
    return makeMove(pos, m!);
  });
  const start = (i: number): Position => variants[i].context.run(() => startPosition(variants[i].back));

  it('play the same moves interleaved as each plays alone, and leave the rules and the evaluation as before', () => {
    setRules();
    const rulesBefore = structuredClone(RULES), paramsBefore = evalParams();

    resetSearchState();
    const pos = [start(0), start(1)], mixed: string[][] = [[], []];
    for (let n = 0; n < PLIES; n++) for (let i = 0; i < 2; i++) pos[i] = ply(variants[i].context, pos[i], mixed[i], false);
    // The control: the rule difference changes play, so a leak from one variant to the other would show.
    expect(mixed[0]).not.toEqual(mixed[1]);

    const solo = (i: number, cold: boolean): string[] => {
      resetSearchState();
      let p = start(i);
      const out: string[] = [];
      for (let n = 0; n < PLIES; n++) p = ply(variants[i].context, p, out, cold);
      return out;
    };
    for (let i = 0; i < 2; i++) {
      expect(mixed[i].length, `variant ${i}`).toBe(PLIES);
      expect(mixed[i], `variant ${i}`).toEqual(solo(i, true));
      // Warm tables may change a move by design (see above); at depth 2 on these boards they do not, so
      // the plain solo run is equal too. If a search change breaks only this line, the cold line still holds.
      expect(mixed[i], `variant ${i}, warm solo`).toEqual(solo(i, false));
    }
    // The two variants change the Ogre's Day-0 table, so one board with an Ogre scores differently.
    const scores = variants.map(v => v.context.run(() => evaluate(fromFen(OGRE_BOARD))));
    expect(scores[0]).not.toBe(scores[1]);
    expect(RULES).toEqual(rulesBefore);
    expect(evalParams()).toEqual(paramsBefore);
  }, 30_000);
});
