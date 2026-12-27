import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it } from 'vitest';
import { colorOf } from '../../rules/engine';
import { createTryPieceDraft } from '../play/try-piece';
import { TRY_PIECES } from './scenes';

// A link scene starts with its piece selected. A first tap on that piece must not put it down again.
// The page's real tap() runs here, on the real scene. Any other name takes any call.
const file = new URL('../play/main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const tapSource = parseSync(file.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && node.id?.name === 'tap').map(node => source.slice(node.start, node.end))[0];
const code = transformSync(file.pathname, tapSource).code;
const soft: any = new Proxy(function () {}, {
  get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [][Symbol.iterator]() : soft,
  set: () => true, apply: () => soft, construct: () => soft,
});

function scene(piece: typeof TRY_PIECES[number]) {
  const { game, spotlight } = createTryPieceDraft(piece), given = spotlight.square;
  const own = Array.from(game.pos.board).findIndex((code, square) => !!code && colorOf(code) === 0 && square !== given);
  const at: any = {
    thinking: false, ended: false, playingAction: null, gauntletPrompt: spotlight.hint, gauntletRun: { lead: given }, trySpotlight: null,
    fault: null, onlineActive: false, arrangement: undefined, player: 0, game, cells: [], selected: given, inspected: null, notice: '', choice: [],
    draft: { length: 0, chain: false, open: true, armed: null, position: game.pos, now: game.pos, previewMove: null, at: () => [], options: () => [{}] },
    colorOf,
    saveBlocked: () => false, armedResource: () => null, refusalReason: () => null, isDirect: () => false, freezeArmed: () => false, swapInRow: () => false, hitAgain: () => false,
  };
  const scope = new Proxy(at, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
    set: (own, key, value) => { own[key as string] = value; return true; },
  });
  const tap = new Function('page', `with (page) { ${code}; return tap; }`)(scope) as (square: number) => void;
  return { at, tap, given, own };
}

it.each(TRY_PIECES)('%s: a tap on the given piece keeps it selected', piece => {
  const { at, tap, given } = scene(piece);
  tap(given);
  expect(at.selected).toBe(given);
  tap(given);
  expect(at.selected).toBe(given);
});

it('another own piece still selects and puts down as before', () => {
  const { at, tap, own } = scene('beast');
  tap(own);
  expect(at.selected).toBe(own);
  tap(own);
  expect(at.selected).toBeNull();
});
