import { afterEach, describe, expect, it } from 'vitest';
import { setRules } from '../rules/engine';
import { fromFen, toLan } from '../rules/setup';
import { pickOrder, quiesceScore, resetSearchState, search, setPickHeap } from './search';

afterEach(() => setPickHeap());

/** A beast next to eight pieces, and a beast in a block of twelve: a list of some hundred chains, and one of some thousand. */
const CLUSTER = 'k7/8/8/2ppp3/2pSp3/2ppp3/8/6K1 w - - 0 1', BLOCK = 'k7/8/2pppp2/2ppp3/2pSp3/2ppp3/8/6K1 w - - 0 1';

describe('pick on a long list', () => {
  it('gives the order of the scan for each list of scores', () => {
    let seed = 20261129;
    const draw = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let round = 0; round < 600; round++) {
      const n = draw(round < 400 ? 48 : 900), spread = [1, 2, 5, 1 << 20][draw(4)];
      const scores = Array.from({ length: n }, () => draw(spread));
      setPickHeap(Infinity); const scan = pickOrder(scores);
      setPickHeap(0); expect(pickOrder(scores), `heap for each list, round ${round}`).toEqual(scan);
      setPickHeap(); expect(pickOrder(scores), `default limit, round ${round}`).toEqual(scan);
    }
  });

  it('searches the same tree: the move, the score, the depth and the node count', { timeout: 120_000 }, () => {
    setRules();
    const cases = [
      ['1sakg1l1/1p1pppq1/3b4/r1p3p1/p1PPB1Pp/4P2P/PP1GQP2/RSAKL3 w - - 0 13', 4],
      ['k7/8/5p2/3pp3/2nS4/8/8/6K1 w - - 0 1', 4],
      ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', 4],
      [CLUSTER, 2],
      [CLUSTER.replace(' w ', ' b '), 3],
      [BLOCK, 1],
      [BLOCK.replace(' w ', ' b '), 2],
    ] as const;
    for (const [fen, depth] of cases) {
      const run = (min: number) => {
        setPickHeap(min); resetSearchState();
        const pos = fromFen(fen), result = search(pos, { maxDepth: depth });
        return [toLan(pos, result.move!), result.score, result.depth, result.nodes, quiesceScore(pos)];
      };
      const scan = run(Infinity);
      expect(run(0), fen).toEqual(scan);
      expect(run(128), fen).toEqual(scan);
    }
  });
});
