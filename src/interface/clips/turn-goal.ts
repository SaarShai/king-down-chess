/** For the tests of the player's turns: every turn that the game allows, and which of them do what is wished. The game itself does not load this. */
import type { GameRules } from '../../game-rules';
import { parseSq, sqName, type Move, type Position } from '../../rules/engine';
import { ME } from './script';

interface Line { name: string; moves: Move[]; after: Position }
const FREE = ['freeze', 'ward', 'firewall'];
/** Every turn from here. Haste and Rally take two moves; after a free mark the wish is done or not. */
function turnsFrom(rules: GameRules, start: Position): Line[] {
  const out: Line[] = [];
  const walk = (pos: Position, moves: Move[]) => {
    for (const m of rules.legalMoves(pos)) {
      if (m.pass) continue;
      const after = rules.makeMove(pos, m), all = [...moves, m];
      out.push({ name: all.map(x => `${x.power ?? ''} ${sqName(x.from)}${x.captures.length ? 'x' + x.captures.map(sqName).join('x') : ''}-${sqName(x.to)}${x.promo ?? ''}`.trim()).join(', '), moves: all, after });
      if (after.turn === ME && all.length < 2 && rules.status(after) === 'playing' && !FREE.includes(m.power ?? '')) walk(after, all);
    }
  };
  walk(start, []); return out;
}

/**
 * The goals: `x3` three captures; `xe5` the piece on e5 is captured; `only` the one legal turn; `mate`; `check`;
 * `safe c3 e3` the opponent cannot capture these pieces, wherever they stand then; `stays e3` nor this piece, which has not moved; `stop d4` the piece on d4 cannot move;
 * `hits b6 d6` the piece that moved attacks both, and nothing can capture it; `fork b5` it attacks b5 and the king;
 * `free` a capture that costs nothing.
 */
export function linesThatDo(rules: GameRules, goal: string, start: Position): Line[] {
  const [word, ...at] = goal.split(' '), squares = at.map(parseSq);
  return turnsFrom(rules, start).filter(({ moves, after }) => {
    const taken = moves.flatMap(m => m.captures).map(sqName), foe: Position = { ...after, turn: ME ? 0 : 1 }, replies = () => rules.legalMoves(foe);
    if (/^x\d$/.test(word)) return taken.length >= Number(word[1]);
    if (/^x[a-h]\d$/.test(word)) return taken.includes(word.slice(1));
    switch (word) {
      case 'only': return true;
      case 'mate': return rules.status(after) === 'checkmate';
      case 'check': return rules.inCheck(foe);
      case 'safe': { const now = squares.map(q => moves.reduce((s, m) => m.from === s ? m.to : s, q)); return !replies().some(m => now.some(q => m.captures.includes(q))); }
      case 'stays': return squares.every(q => after.board[q] === start.board[q]) && !replies().some(m => squares.some(q => m.captures.includes(q)));
      case 'stop': return after.board[squares[0]] === start.board[squares[0]] && !replies().some(m => m.from === squares[0]);
      case 'free': return taken.length > 0 && !replies().some(m => m.captures.includes(moves.at(-1)!.to));
      case 'fork': case 'hits': { if (word === 'fork' && !rules.inCheck(foe)) return false; const mine = rules.pseudoMoves({ ...after, turn: ME, haste: undefined }); return squares.every(q => mine.some(m => !m.power && !m.via && m.captures[0] === q)) && !replies().some(m => m.captures.includes(moves.at(-1)!.to)); }
      default: throw new Error(`Unknown goal: ${goal}`);
    }
  });
}
