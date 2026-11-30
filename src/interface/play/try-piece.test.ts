import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { G, K, colorOf, sqName, typeOf, type Color } from '../../rules/engine';
import { POOL } from '../../rules/setup';
import { readPanel, startOf } from './new-game';
import { TRY_PIECES, createTryPieceDraft, parseTryPiece, spotlightOf, tryBackRank, tryDraftFromSearch, type TryPiece } from './try-piece';
import { SAVE_KEY } from '../../screen/save';
import { gameKeyOf, readStored, rulesOf, snapshot } from './saved';
import { text } from './texts';
import { DraftTurn } from './turn';

const movesFrom = (game: Game, square: number) => game.legal.filter(m => m.from === square);
const letterCount = (s: string, c: string) => s.split(c).length - 1;

describe('parseTryPiece', () => {
  it('reads each of the six new pieces, in any case', () => {
    for (const piece of TRY_PIECES) {
      expect(parseTryPiece(`?try=${piece}`)).toBe(piece);
      expect(parseTryPiece(`?try=${piece.toUpperCase()}`)).toBe(piece);
      expect(parseTryPiece(`try=${piece[0].toUpperCase()}${piece.slice(1)}&board=paper`)).toBe(piece);
    }
    expect(parseTryPiece('?board=paper&try=%20Ogre%20')).toBe('ogre');
  });
  it('gives null for a missing, empty or unknown piece', () => {
    for (const search of ['', '?', '?try', '?try=', '?try=%20', '?try=queen', '?try=king', '?try=archers', '?try=fairy', '?board=paper', '?try=<script>'])
      expect(parseTryPiece(search)).toBeNull();
  });
  it('reads the first try value only', () => {
    expect(parseTryPiece('?try=ogre&try=queen')).toBe('ogre');
    expect(parseTryPiece('?try=queen&try=ogre')).toBeNull();
  });
});

describe('spotlight armies', () => {
  it('each back rank is a legal army of the pool: 8 letters, one king, the Guard next to the king, one Bishop at most', () => {
    for (const piece of TRY_PIECES) {
      const back = tryBackRank(piece);
      expect(back).toMatch(/^[A-Z]{8}$/);
      expect(letterCount(back, 'K')).toBe(1);
      for (const c of new Set(back.replace('K', ''))) expect(letterCount(back, c)).toBeLessThanOrEqual(letterCount(POOL, c));
      const k = back.indexOf('K'), g = back.indexOf('G');
      if (g >= 0) expect(Math.abs(g - k)).toBe(1);
      expect(letterCount(back, 'B')).toBeLessThanOrEqual(1);
      // The panel memory accepts it as a deal, so a sign-in return keeps it.
      expect(readPanel({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: {}, opponent: 'computer', section: null, deal: { back, player: 0, rules: { kings: [null, null], hands: [[], []] } } })?.deal?.back).toBe(back);
    }
  });
  it('the spotlight piece stands on the d-file, next to the king', () => {
    for (const piece of TRY_PIECES) {
      const back = tryBackRank(piece), spot = spotlightOf(piece);
      expect(sqName(spot.square)).toBe('d1');
      expect(back[3]).not.toBe('K');
      expect(Math.abs(back.indexOf('K') - 3)).toBe(1);
      expect(sqName(spotlightOf(piece, 1).square)).toBe('d8');
    }
  });
});

describe('createTryPieceDraft', () => {
  for (const piece of TRY_PIECES) for (const player of [0, 1] as Color[]) {
    it(`${piece}, ${player ? 'Dark' : 'Light'}: a legal start with the piece on its square and a legal action for it`, () => {
      const draft = createTryPieceDraft(piece, { sideChoice: player ? 'dark' : 'light' });
      expect(draft.player).toBe(player);
      expect(draft.setup).toBe('pieces');
      expect(draft.level).toBe('casual');
      expect(draft.back).toBe(tryBackRank(piece));
      expect(draft.rules.kings).toEqual([null, null]);
      const { spotlight } = draft;
      expect(spotlight.piece).toBe(piece);
      const code = draft.game.pos.board[spotlight.square];
      expect(typeOf(code)).toBe(spotlight.type);
      expect(colorOf(code)).toBe(player);

      // The live game is the previewed game: a legal start that is not over.
      const game = startOf(draft);
      expect(game.status).toBe('playing');
      expect(game.inCheck).toBe(false);
      expect(game.legal.length).toBeGreaterThan(0);

      // The computer (Light) moves first when the player is Dark.
      if (player === 1) game.play(game.legal[0]);
      if (spotlight.unlock === null) {
        expect(movesFrom(game, spotlight.square).length).toBeGreaterThan(0);
      } else {
        expect(movesFrom(game, spotlight.square)).toEqual([]);
        expect(game.playLan([spotlight.unlock])).toBe(1);
        // After the opening pawn move, every computer reply leaves the piece a legal action.
        for (const reply of game.legal) {
          game.play(reply);
          expect(movesFrom(game, spotlight.square).length, `${piece} after ${spotlight.unlock} ${reply.from}-${reply.to}`).toBeGreaterThan(0);
          game.undo();
        }
      }
    });
  }

  it('the opening action of each piece matches its hint', () => {
    const at = (piece: TryPiece) => { const d = createTryPieceDraft(piece); const g = startOf(d); if (d.spotlight.unlock) { g.playLan([d.spotlight.unlock]); g.play(g.legal.find(m => sqName(m.from) === 'a7')!); } return { g, moves: movesFrom(g, d.spotlight.square) }; };
    expect(at('ogre').moves.every(m => m.shove && m.to === m.shove.from)).toBe(true);
    expect(at('maester').moves.some(m => m.swap && typeOf(startOf(createTryPieceDraft('maester')).pos.board[m.to]) === K)).toBe(true);
    const paladin = at('paladin');
    expect(paladin.moves.some(m => sqName(m.to) === 'd3')).toBe(true); // over its own d2 pawn
    const guard = at('guard');
    expect(guard.moves.every(m => m.captures.length === 0)).toBe(true);
    expect(typeOf(guard.g.pos.board[spotlightOf('guard').square])).toBe(G);
    expect(at('archer').moves.some(m => sqName(m.to) === 'e2')).toBe(true);
    expect(at('beast').moves.some(m => sqName(m.to) === 'e2')).toBe(true);
  });

  it('every hint is one plain line with the owner vocabulary', () => {
    for (const piece of TRY_PIECES) {
      const { hint, name } = spotlightOf(piece);
      expect(hint).toContain(name);
      expect(hint).not.toMatch(/\n|fairy|casual|clever|club|free forever|rating|rank(ed)?\b|workshop/i);
      expect(hint.length).toBeLessThanOrEqual(110);
    }
  });

  it('keeps other base choices and reads a link', () => {
    const draft = createTryPieceDraft('paladin', { level: 'club' });
    expect(draft.level).toBe('club');
    expect(tryDraftFromSearch('?try=Maester')?.spotlight.piece).toBe('maester');
    expect(tryDraftFromSearch('?try=queen')).toBeNull();
    expect(tryDraftFromSearch('')).toBeNull();
  });
});

describe('a try link and the saved game (main.ts boot)', () => {
  // The real code of main.ts: the `if (tried)` statement of the boot block and the function that it calls.
  const filename = new URL('./main.ts', import.meta.url), source = readFileSync(filename, 'utf8');
  const body = parseSync(filename.pathname, source).program.body;
  const cut = (node?: { start: number; end: number }) => node ? source.slice(node.start, node.end) : '';
  const page = transformSync(filename.pathname, [
    cut(body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === 'openTry')),
    cut(body.find(n => n.type === 'IfStatement' && n.test.type === 'Identifier' && n.test.name === 'tried')),
  ].join('\n')).code;
  afterEach(() => vi.unstubAllGlobals());

  /** Opens `/?try=ogre` on the stored data `save`, with the real stored-game guard, a recording `start` and a recording dialog. */
  function boot(save: object | null) {
    const store = new Map<string, string>();
    if (save) store.set(SAVE_KEY, JSON.stringify(save));
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => store.delete(k) });
    const start = vi.fn(async () => {}), home = vi.fn(), open = vi.fn(), replaceState = vi.fn();
    const asked: { title: string; consequence: string; action: string; cancel?: string; onConfirm(): void }[] = [];
    const tried = createTryPieceDraft('ogre');
    runInNewContext(page, {
      tried, start, home, text, announce: () => {}, shell: { route: { place: 'play' } },
      URL, location: { href: 'https://kingdown.test/?try=ogre' }, history: { state: null, replaceState },
      replacement: () => gameKeyOf(readStored()),
      confirmDialog: (options: typeof asked[number]) => { asked.push(options); return { element: { addEventListener: () => {}, remove: () => {} }, open }; },
      root: { querySelector: () => null }, document: { body: { append: () => {} } },
    });
    expect(String(replaceState.mock.calls[0][2])).toBe('https://kingdown.test/');
    return { store, start, home, open, asked, tried };
  }
  /** A solo game of this page with one handed-over move: Continue opens it. */
  function savedSolo(): object {
    const game = new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []])), draft = new DraftTurn(game);
    draft.stage(draft.legal.find(m => game.context.toLan(draft.now, m) === 'e2-e4')!); draft.commit();
    return { ...snapshot(new DraftTurn(game)), skill: 'club', coords: true, sound: true, pace: 'normal', gameAt: 500 };
  }

  it('asks before it replaces a game that can continue, and writes nothing until the answer', () => {
    const { store, start, open, asked, tried } = boot(savedSolo()), bytes = store.get(SAVE_KEY);
    expect(readStored().kind).toBe('resume');
    expect(start).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ title: text.newTitle, consequence: text.newCause, action: text.newGame, cancel: text.keepGame });
    expect(store.get(SAVE_KEY)).toBe(bytes); // Keep my game: the dialog closes and the stored game stays
    asked[0].onConfirm();
    expect(start).toHaveBeenCalledExactlyOnceWith(undefined, undefined, tried);
    // Another tab changed the game while the question was open: Home shows the new data and no game starts.
    const other = boot(savedSolo());
    other.store.set(SAVE_KEY, JSON.stringify({ ...savedSolo(), resigned: 0 }));
    other.asked[0].onConfirm();
    expect(other.start).not.toHaveBeenCalled();
    expect(other.home).toHaveBeenCalledOnce();
  });

  it('starts at once when no game can continue', () => {
    for (const save of [null, { ...savedSolo(), resigned: 0 }]) {
      const { start, open, asked, tried } = boot(save);
      expect(asked).toHaveLength(0);
      expect(open).not.toHaveBeenCalled();
      expect(start).toHaveBeenCalledExactlyOnceWith(undefined, undefined, tried);
    }
  });
});
