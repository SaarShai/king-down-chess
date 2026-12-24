import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { A, G, K, M, N, O, P, R, colorOf, sqName, typeOf } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { SAVE_KEY } from '../../screen/save';
import { DEFAULT_OPTIONS } from './new-game';
import { readStored, rulesOf, snapshot } from './saved';
import { TRY_PIECES, createTryPieceDraft, isTryScene, parseTryPiece, signatureDone, spotlightOf, tryDraftFromSearch, tryGame, trySignature, type TryPiece } from './try-piece';
import { DraftTurn } from './turn';

const scene = (piece: TryPiece): Game => tryGame(createTryPieceDraft(piece));
const signature = (piece: TryPiece) => { const g = scene(piece); return { g, m: g.legal.find(m => g.context.toLan(g.pos, m) === trySignature(piece))! }; };
const words = (line: string) => line.split(/\s+/).filter(Boolean).length;

describe('parseTryPiece', () => {
  it('reads each spotlight piece, in any case', () => {
    for (const piece of TRY_PIECES) {
      expect(parseTryPiece(`?try=${piece}`)).toBe(piece);
      expect(parseTryPiece(`?try=${piece.toUpperCase()}`)).toBe(piece);
      expect(parseTryPiece(`try=${piece[0].toUpperCase()}${piece.slice(1)}&board=paper`)).toBe(piece);
    }
    expect(parseTryPiece('?board=paper&try=%20Ogre%20')).toBe('ogre');
  });
  it('gives null for a missing, empty or unknown piece', () => {
    for (const search of ['', '?', '?try', '?try=', '?try=%20', '?try=queen', '?try=king', '?try=archers', '?try=fairy', '?try=garbage', '?board=paper', '?try=<script>'])
      expect(parseTryPiece(search)).toBeNull();
  });
  it('reads the first try value only', () => {
    expect(parseTryPiece('?try=ogre&try=queen')).toBe('ogre');
    expect(parseTryPiece('?try=queen&try=ogre')).toBeNull();
  });
  it('keeps every link that was shared before the scenes', () => {
    for (const piece of ['archer', 'beast', 'ogre', 'maester', 'paladin', 'guard']) expect(parseTryPiece(`?try=${piece}`)).toBe(piece);
  });
});

describe('try scenes', () => {
  for (const piece of TRY_PIECES) {
    it(`${piece}: a legal scene, the piece selected, and the signature move plays at once`, () => {
      const draft = createTryPieceDraft(piece), { spotlight } = draft, game = tryGame(draft);
      expect(draft).toMatchObject({ setup: 'pieces', level: 'casual', sideChoice: 'light', player: 0 });
      expect(draft.rules.kings).toEqual([null, null]);
      expect(toFen(game.pos)).toBe(draft.fen);
      expect(isTryScene(snapshot(new DraftTurn(game)).fen)).toBe(true);
      // The preview is the scene, so the first frame preloads the right art.
      expect(toFen(draft.game.pos)).toBe(draft.fen);
      expect(game.status).toBe('playing');
      expect(game.pos.turn).toBe(0);
      // A move number above 1: the board stands at once (the start pop-up is for a new game only).
      expect(game.pos.ply).toBeGreaterThan(0);
      for (const side of [0, 1] as const) expect(game.pos.board.filter(c => c && typeOf(c) === K && colorOf(c) === side)).toHaveLength(1);
      const code = game.pos.board[spotlight.square];
      expect(typeOf(code)).toBe(spotlight.type);
      expect(colorOf(code)).toBe(0);
      expect(game.legal.filter(m => m.from === spotlight.square).length).toBeGreaterThan(0);
      expect(game.playLan([trySignature(piece)])).toBe(1);
      expect(game.history[0].move.from).toBe(spotlight.square);
      expect(game.status).toBe('checkmate');
      expect(signatureDone(spotlight, game.pos)).toBe(true);
      expect(signatureDone(spotlight, game.history[0].pos)).toBe(false);
    });
  }

  it('each signature move shows its mechanic', () => {
    const at = (g: Game, square: string) => g.pos.board.findIndex((_, i) => sqName(i) === square);
    // The stationary shot removes Black's shield and leaves White's Rook in place.
    { const { g, m } = signature('archer'); expect(m.to).toBe(m.from); expect(m.captures.map(sqName)).toEqual(['f8']);
      expect(typeOf(g.pos.board[at(g, 'f8')])).toBe(R); expect(colorOf(g.pos.board[at(g, 'f8')])).toBe(1);
      g.play(m); expect(g.pos.board[at(g, 'f8')]).toBe(0); expect(typeOf(g.pos.board[m.from])).toBe(A);
      expect(typeOf(g.pos.board[at(g, 'a8')])).toBe(R); }
    // Beast: three captures in one turn, and the board turn (DraftTurn) offers each next bite.
    { const { g, m } = signature('beast'); expect(m.captures).toHaveLength(3);
      const draft = new DraftTurn(g), from = spotlightOf('beast').square;
      draft.bite(from, m.captures[0]); expect(draft.chain).toBe(true);
      draft.bite(from, m.captures[1]); draft.bite(from, m.captures[2]);
      expect(signatureDone(spotlightOf('beast'), draft.position)).toBe(true); }
    // Ogre: a shove, no capture; the open file checks the enemy King.
    { const { g, m } = signature('ogre'); expect(m.shove).toBeDefined(); expect(m.captures).toEqual([]);
      expect(typeOf(g.pos.board[m.shove!.from])).toBe(G); g.play(m); expect(g.inCheck).toBe(true); }
    // Paladin and Knight both fall. The Rook behind them can see the King.
    { const { g, m } = signature('paladin'); expect(m.selfRemove).toBe(true); expect(sqName(m.to)).toBe('e7');
      expect(typeOf(g.pos.board[m.to])).toBe(N); g.play(m); expect(g.pos.board[m.to]).toBe(0);
      expect(g.pos.board.some(c => c && typeOf(c) === spotlightOf('paladin').type && colorOf(c) === 0)).toBe(false); }
    // A Knight lands outside the pawn wall and attacks the King behind it.
    { const { g, m } = signature('knight'); g.play(m); expect(g.inCheck).toBe(true); expect(sqName(m.to)).toBe('f7');
      expect(typeOf(g.pos.board[at(g, 'g7')])).toBe(P); expect(typeOf(g.pos.board[m.to])).toBe(N); }
    // The Maester exchanges places with the friendly Rook.
    { const { g, m } = signature('maester'); expect(m.swap).toBe(true); expect(typeOf(g.pos.board[m.to])).toBe(R);
      g.play(m); expect(g.context.inCheck({ ...g.pos, turn: 0 })).toBe(false);
      expect(typeOf(g.pos.board[m.from])).toBe(R); expect(typeOf(g.pos.board[m.to])).toBe(M); }
    // Guard: in check, a block that the Rook cannot capture.
    { const { g, m } = signature('guard'); expect(g.inCheck).toBe(true); expect(m.captures).toEqual([]); g.play(m);
      expect(g.legal.some(r => r.captures.includes(m.to))).toBe(false); expect(typeOf(g.pos.board[m.to])).toBe(G); }
    expect(spotlightOf('archer').type).toBe(A);
    expect(spotlightOf('ogre').type).toBe(O);
  });

  it('each prompt is one plain line of 10 words at most; each cheer is one phone line (48 characters)', () => {
    for (const piece of TRY_PIECES) {
      const { hint, cheer } = spotlightOf(piece);
      for (const line of [hint, cheer]) expect(line).not.toMatch(/\n|fairy|casual|clever|club|free forever|rating|rank(ed)?\b|workshop|\btak(e|es|en|ing)\b/i);
      expect(words(hint), hint).toBeLessThanOrEqual(10);
      expect(cheer.length, cheer).toBeLessThanOrEqual(48);
    }
  });

  it('Try another piece goes through every piece and comes back', () => {
    let piece: TryPiece = TRY_PIECES[0];
    const seen = new Set<TryPiece>();
    for (let i = 0; i < TRY_PIECES.length; i++) { seen.add(piece); piece = spotlightOf(piece).next; }
    expect(seen.size).toBe(TRY_PIECES.length);
    expect(piece).toBe(TRY_PIECES[0]);
  });

  it('stored choices do not change the scene: the level, the side and a manual arrangement', () => {
    const draft = createTryPieceDraft('paladin', { level: 'club', sideChoice: 'dark', setup: 'both', options: { ...DEFAULT_OPTIONS, arrangement: 'manual' } });
    expect(draft).toMatchObject({ level: 'casual', player: 0, setup: 'pieces' });
    expect(draft.options.arrangement).toBe('random');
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

  it('marks the checked King without striking the lesson portrait of the player’s Queen', () => {
    const cue = cut(body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === 'finalCheckCue'));
    const code = transformSync(filename.pathname, cue).code;
    const drawCheckIn = vi.fn(), renderReader = vi.fn(), update = vi.fn(), shake = vi.fn();
    const gauntletRun = { fromResult: true }, pos = { turn: 1 };
    const check = runInNewContext(code + '\nfinalCheckCue', {
      gauntletRun, player: 0, screen: { dataset: {} }, seatRings: [{}, { dataset: {} }],
      checkShown: false, drawCheckIn, renderReader, update, shake, cue() {}, pulse() {}, riseNarrator() {}, at() {}, burst() {},
    });
    check(pos);
    expect(drawCheckIn).toHaveBeenCalledExactlyOnceWith(pos);
    expect(renderReader).toHaveBeenCalledOnce();
    expect(shake).not.toHaveBeenCalled();
    gauntletRun.fromResult = false;
    check(pos);
    expect(shake).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledOnce();
  });

  it('skips a slow card lesson once and protects a game started in another tab', async () => {
    const offer = cut(body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === 'tryAll'));
    const code = transformSync(filename.pathname, offer.replace("import('./first/hop')", 'download')).code;
    for (const changed of [false, true]) {
      let finish!: () => void;
      const mountHop = vi.fn(), start = vi.fn(), go = vi.fn(), startOver = vi.fn((source: unknown, run: () => void) => { expect(source).toBe(card); if (!changed) run(); }), deal = {}, powersIntro = vi.fn(() => deal);
      const download = new Promise(resolve => { finish = () => resolve({ mountHop }); });
      const button = (_: string, { onPress }: { onPress(): void }) =>
        ({ onPress, classList: { add() {} }, setAttribute() {}, isConnected: true });
      const card = runInNewContext(code + '\ntryAll()', {
        button, download, powersIntro, start, shell: { go, route: {} }, startOver,
        panelText: {}, markTried() {}, setButtonState() {}, next: {}, gauntletRun: null,
        firstActOpen: true, starting: 0, onlineActive: false,
      });
      card.onPress();
      expect(start).not.toHaveBeenCalled();
      card.onPress(); // Skip to game before the module arrives.
      finish(); await download; await Promise.resolve();
      expect(powersIntro).toHaveBeenCalledTimes(1);
      expect(mountHop).not.toHaveBeenCalled();
      // startOver asks first when another tab has a match (tabs.test.ts).
      expect(startOver).toHaveBeenCalledOnce();
      if (changed) expect(start).not.toHaveBeenCalled();
      else {
        expect(start).toHaveBeenCalledTimes(1);
        expect(start.mock.calls[0][2]).toBe(deal);
      }
    }
  });

  it('keeps a board for a puzzle transition or a first offer on a result', () => {
    const keep = cut(body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === 'retainedBoard'));
    const code = transformSync(filename.pathname, keep).code;
    const screen = { dataset: {} as Record<string, string> }, board = {};
    const choose = runInNewContext(code + '\nretainedBoard', { gauntletActive: true, screen, board });
    const retain = (home: boolean, fresh: boolean, first: boolean) => choose(home, fresh, first).keep;
    expect(retain(false, false, false)).toBeUndefined(); // normal Gauntlet battle
    expect(retain(false, true, true)).toBeUndefined();
    screen.dataset.state = 'result';
    expect(retain(false, false, true)).toBe(board); // card offer
    expect(retain(false, false, false)).toBeUndefined();
    expect(retain(true, false, true)).toBeUndefined();
    delete screen.dataset.state;
    screen.dataset.trap = 'opening';
    expect(retain(false, false, false)).toBeUndefined(); // never carry a normal battle
    screen.dataset.puzzle = 'daily';
    expect(choose(false, false, false)).toEqual({ trap: true, keep: board });
    expect(retain(false, true, true)).toBeUndefined();
    expect(retain(true, false, false)).toBeUndefined();
    screen.dataset.trap = 'retry';
    expect(retain(false, false, false)).toBe(board); // a wrong move: the pieces go back on the same board
    delete screen.dataset.trap;
    expect(retain(false, false, false)).toBe(board);
    screen.dataset.puzzle = 'learn';
    screen.dataset.seal = 'trap';
    screen.dataset.trap = 'opening';
    expect(choose(false, false, false)).toEqual({ trap: true, keep: board });
    delete screen.dataset.trap;
    expect(choose(false, false, false)).toEqual({ trap: false, keep: board });
    screen.dataset.seal = 'finish';
    expect(retain(false, false, false)).toBe(board); // another face
    delete screen.dataset.seal; // leaving the exercise clears its marks
    expect(retain(false, true, true)).toBe(board); // first Bot game
    expect(retain(false, true, false)).toBeUndefined();
    expect(retain(true, true, true)).toBeUndefined();
  });

  async function boot(save: object | null, navigate = false) {
    const store = new Map<string, string>();
    const bytes = save ? JSON.stringify(save) : undefined;
    if (bytes) store.set(SAVE_KEY, bytes);
    const setItem = vi.fn(), removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem, removeItem });
    const playPuzzle = vi.fn(), start = vi.fn(), confirmDialog = vi.fn(), replaceState = vi.fn();
    const tried = createTryPieceDraft('ogre'), shell = { route: { place: 'play' } };
    const mountFinish = vi.fn((draft: typeof tried, host: { play: typeof playPuzzle }) => ({
      open: () => host.play(draft.game),
    }));
    const opening = runInNewContext(page, {
      tried, sceneReload: false, start, confirmDialog, shell, loadFinish: async () => ({ mountFinish }), playPuzzle,
      starting: 0, gauntletRun: null, openingPractice: undefined, onlineActive: false, endGauntletAtHome: vi.fn(), announce: vi.fn(), practiceBot: vi.fn(),
      URL, location: { href: 'https://kingdown.test/?try=ogre&board=classic#here' }, history: { state: null, replaceState },
    });
    if (navigate) shell.route = { place: 'game' };
    await opening;
    expect(replaceState).not.toHaveBeenCalled(); // The address keeps ?try, so a reload opens the scene again.
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(store.get(SAVE_KEY)).toBe(bytes);
    return { playPuzzle, tried, mountFinish };
  }
  /** A solo game of this page with one handed-over move: Continue opens it. */
  function savedSolo(): object {
    const game = new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []])), draft = new DraftTurn(game);
    draft.stage(draft.legal.find(m => game.context.toLan(draft.now, m) === 'e2-e4')!); draft.commit();
    return { ...snapshot(new DraftTurn(game)), skill: 'club', coords: true, sound: true, pace: 'normal', gameAt: 500 };
  }

  it('excludes every old link after Continue, but counts a normal Bot game', () => {
    const resume = (save: object) => {
      vi.stubGlobal('localStorage', { getItem: (key: string) => key === SAVE_KEY ? JSON.stringify(save) : null });
      const stored = readStored();
      expect(stored.kind).toBe('resume');
      return stored.resume!.draft;
    };
    expect(isTryScene(snapshot(resume(savedSolo())).fen)).toBe(false);
    for (const [fen, move] of [
      ['6k1/5ppp/8/3q4/3P4/2PAP3/5PPP/6K1 w - - 0 12', 'Ad3*d5'],
      ['6k1/r4ppp/1b6/2n5/3S4/8/5PPP/6K1 w - - 0 12', 'Sd4xc5xb6xa7'],
      ['4k3/3p1ppp/8/8/3gO3/8/5PPP/4R1K1 w - - 0 12', 'Oe4>d4-c4'],
      ['6k1/5ppp/8/8/3q4/8/2PPPPPP/3L2K1 w - - 0 12', 'Ld1xd4'],
      ['2q3k1/5ppp/3pp3/3N4/8/8/5PPP/6K1 w - - 0 12', 'Nd5-e7'],
      ['4r1k1/5ppp/8/8/8/8/3M1PPP/4K3 w - - 0 12', 'Md2<>e1'],
      ['4r1k1/5ppp/8/8/8/8/3G1PPP/4K3 w - - 0 12', 'Gd2-e2'],
    ]) {
      const game = tryGame({ fen, rules: rulesOf('pieces', [null, null], [[], []]) });
      expect(game.playLan([move])).toBe(1);
      const restored = resume({ ...savedSolo(), ...snapshot(new DraftTurn(game)) });
      expect(toFen(restored.game.pos)).not.toBe(fen);
      expect(isTryScene(snapshot(restored).fen)).toBe(true);
    }
  });

  it('opens only a puzzle and never asks to discard a saved match', async () => {
    const { playPuzzle, tried } = await boot(savedSolo());
    expect(readStored().kind).toBe('resume');
    expect(playPuzzle).toHaveBeenCalledExactlyOnceWith(tried.game, false);
  });

  it('starts the puzzle at once when no match can continue', async () => {
    for (const save of [null, { ...savedSolo(), resigned: 0 }]) {
      const { playPuzzle, tried } = await boot(save);
      expect(playPuzzle).toHaveBeenCalledExactlyOnceWith(tried.game, false);
    }
  });

  it('never opens a stale link after the player has gone elsewhere', async () => {
    const { mountFinish } = await boot(savedSolo(), true);
    expect(mountFinish).not.toHaveBeenCalled();
  });
});
