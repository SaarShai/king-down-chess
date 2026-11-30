import { describe, expect, it } from 'vitest';
import { DraftTurn } from './turn';
import { Game } from '../../game';
import { A, G, K, M, N, O, P, colorOf, sqName, typeOf } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { DEFAULT_OPTIONS } from './new-game';
import { TRY_PIECES, createTryPieceDraft, parseTryPiece, signatureDone, spotlightOf, tryDraftFromSearch, tryGame, trySignature, type TryPiece } from './try-piece';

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
      expect(game.status).toBe('playing');
      expect(signatureDone(spotlight, game.pos)).toBe(true);
      expect(signatureDone(spotlight, game.history[0].pos)).toBe(false);
    });
  }

  it('each signature move shows its mechanic', () => {
    const at = (g: Game, square: string) => g.pos.board.findIndex((_, i) => sqName(i) === square);
    // Archer: a shot over its own pawn, and it stays on its square.
    { const { g, m } = signature('archer'); expect(m.to).toBe(m.from); expect(m.captures.map(sqName)).toEqual(['d5']);
      expect(typeOf(g.pos.board[at(g, 'd4')])).toBe(P); expect(colorOf(g.pos.board[at(g, 'd4')])).toBe(0); }
    // Beast: three captures in one turn, and the board turn (DraftTurn) offers each next bite.
    { const { g, m } = signature('beast'); expect(m.captures).toHaveLength(3);
      const draft = new DraftTurn(g), from = spotlightOf('beast').square;
      draft.bite(from, m.captures[0]); expect(draft.chain).toBe(true);
      draft.bite(from, m.captures[1]); draft.bite(from, m.captures[2]);
      expect(signatureDone(spotlightOf('beast'), draft.position)).toBe(true); }
    // Ogre: a shove, no capture; the open file checks the enemy King.
    { const { g, m } = signature('ogre'); expect(m.shove).toBeDefined(); expect(m.captures).toEqual([]);
      expect(typeOf(g.pos.board[m.shove!.from])).toBe(G); g.play(m); expect(g.inCheck).toBe(true); }
    // Paladin: it jumps its own pawn, takes the Queen and leaves the board.
    { const { g, m } = signature('paladin'); expect(m.selfRemove).toBe(true); expect(sqName(m.to)).toBe('d4');
      expect(typeOf(g.pos.board[at(g, 'd2')])).toBe(P); g.play(m); expect(g.pos.board.some(c => c && typeOf(c) === spotlightOf('paladin').type && colorOf(c) === 0)).toBe(false); }
    // Knight: a fork, check and an attack on the Queen.
    { const { g, m } = signature('knight'); g.play(m); expect(g.inCheck).toBe(true); expect(typeOf(g.history[0].pos.board[at(g, 'c8')])).toBe(5); expect(typeOf(g.pos.board[m.to])).toBe(N); }
    // Maester: in check, a swap with the King ends the check.
    { const { g, m } = signature('maester'); expect(g.inCheck).toBe(true); expect(m.swap).toBe(true); expect(typeOf(g.pos.board[m.to])).toBe(K); g.play(m); expect(g.context.inCheck({ ...g.pos, turn: 0 })).toBe(false); expect(typeOf(g.pos.board[m.from])).toBe(K); expect(typeOf(g.pos.board[m.to])).toBe(M); }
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
