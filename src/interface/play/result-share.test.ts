import { describe, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { A, G, L, O } from '../../rules/engine';
import { CLASSIC_CHESS } from '../../rules/setup';
import {
  CARD_HEIGHT, CARD_WIDTH, SHARE_TAGLINE, SHARE_URL, armyLine, buildResultShareText, headlineOf, kingLine, newPiecesOf, renderResultShareCard, resultLine,
  shareMatchResult, signatureOf, summaryOfGame, type CardContext, type ResultShareSummary,
} from './result-share';
import { resultShareControl } from './result-share-control';

const win: ResultShareSummary = { outcome: 'win', ending: 'checkmate', turns: 24, army: 'RNBOKGLR', king: { king: 'Spirit', power: 'Mercy' }, signature: O, level: 'clever' };
const loss: ResultShareSummary = { outcome: 'loss', ending: 'checkmate', turns: 31, army: 'RNAQKGSR', signature: A, level: 'club' };

describe('buildResultShareText', () => {
  it('gives the result, level, king, army, star piece, tagline and link', () => {
    expect(buildResultShareText(win)).toBe([
      'King Down · I won by checkmate in 24 turns (Focused).',
      'My king: Spirit · Mercy',
      'My army: Guard, Ogre and Paladin, with classic pieces',
      'Star piece: Ogre',
      SHARE_TAGLINE,
      SHARE_URL,
    ].join('\n'));
  });
  it('a loss without powers has no king line', () => {
    const text = buildResultShareText(loss);
    expect(text.split('\n')[0]).toBe('King Down · I lost by checkmate in 31 turns (Fierce).');
    expect(text).not.toContain('My king');
    expect(text).toContain('My army: Archer, Beast and Guard, with classic pieces');
  });
  it('resignations, draws and online games', () => {
    expect(resultLine({ outcome: 'win', ending: 'resign', turns: 12 })).toBe('I won in 12 turns. The enemy king gave up his crown.');
    expect(resultLine({ outcome: 'win', ending: 'resign', turns: 1, opponent: 'person' })).toBe('I won in 1 turn. My opponent resigned.');
    expect(resultLine({ outcome: 'draw', ending: 'stalemate', turns: 40 })).toBe('Draw by stalemate after 40 turns.');
    expect(resultLine({ outcome: 'draw', ending: 'drawRepetition', turns: 9 })).toBe('Draw by repetition after 9 turns.');
    expect(buildResultShareText({ ...win, opponent: 'person', level: 'casual' }).split('\n')[0]).toBe('King Down · I won by checkmate in 24 turns.');
    expect(headlineOf(win)).toBe('Victory');
    expect(headlineOf(loss)).toBe('Defeat');
    expect(headlineOf({ outcome: 'draw' })).toBe('Draw');
  });
  it('is spoiler-free and uses the owner vocabulary only', () => {
    for (const s of [win, loss, { ...win, outcome: 'draw', ending: 'draw50' } as ResultShareSummary]) {
      const text = buildResultShareText(s);
      expect(text).not.toMatch(/fairy|casual|clever|club|free forever|rating|ranked|workshop/i);
      expect(text).not.toMatch(/[a-h][1-8]/); // no squares, no moves
      expect(text.endsWith(SHARE_URL)).toBe(true);
    }
    expect(buildResultShareText({ ...win, signature: null })).not.toContain('Star piece');
  });
  it('words the army and the king', () => {
    expect(newPiecesOf('RNBOKGLR')).toEqual([G, O, L]); // sheet order
    expect(armyLine('RNBQKBNR')).toBe('Classic pieces');
    expect(armyLine('RNBAKGNR')).toBe('Archer and Guard, with classic pieces');
    expect(armyLine('AASGKMMO')).toBe('Archer, Beast, Guard, Maester and Ogre');
    expect(kingLine({ king: 'Stratus', power: 'Haste' })).toBe('Sky · Haste');
    expect(kingLine(null)).toBe('');
  });
});

describe('summaryOfGame', () => {
  it('a checkmate: the side to move lost; the star piece is the new piece the player moved most', () => {
    const game = new Game('RNBOKGLR', { kings: [null, null], hands: [[], []] });
    // A short real game, read as finished: the summary trusts the status of the Game.
    expect(game.playLan(['Od1>d2-d3'])).toBe(1);
    expect(game.history.length).toBe(1);
    const done = { ...game, pos: game.pos, history: game.history, backRank: game.backRank, status: 'checkmate' as const };
    const s = summaryOfGame(done, 0, { level: 'clever' })!;
    expect(s.outcome).toBe('win'); // Dark is to move and is mated
    expect(s.ending).toBe('checkmate');
    expect(s.signature).toBe(O);
    expect(s.army).toBe('RNBOKGLR');
    expect(s.turns).toBe(1);
    expect(summaryOfGame(done, 1)!.outcome).toBe('loss');
  });
  it('a resignation, a draw, and a game in play', () => {
    const game = new Game('RNBSKGNR', { kings: [null, null], hands: [[], []] });
    expect(summaryOfGame(game, 0)).toBeNull();
    expect(summaryOfGame(game, 0, { resigned: 0 })).toMatchObject({ outcome: 'loss', ending: 'resign', turns: 0, signature: null });
    expect(summaryOfGame(game, 1, { resigned: 0, opponent: 'person' })).toMatchObject({ outcome: 'win', ending: 'resign', opponent: 'person' });
    expect(summaryOfGame({ ...game, pos: game.pos, history: game.history, backRank: game.backRank, status: 'drawMaterial' }, 0)).toMatchObject({ outcome: 'draw', ending: 'drawMaterial' });
  });
  it('signatureOf ignores the other side and classic pieces', () => {
    const game = new Game('RNBSKGLR', { kings: [null, null], hands: [[], []] });
    expect(game.playLan(['Nb1-c3', 'Nb8-c6'])).toBe(2);
    expect(signatureOf(game.history, 0)).toBeNull();
    expect(signatureOf(game.history, 1)).toBeNull();
    const paladin = game.legal.find(m => m.from === 6 && !m.captures.length)!; // g1 Paladin over its own pawn
    game.play(paladin);
    expect(signatureOf(game.history, 0)).toBe(L);
  });
});

/** A mock 2D context: records each call and each style that a draw sets. */
function mockContext() {
  const calls: string[] = [], texts: string[] = [], fills = new Set<string>();
  const gradient = { addColorStop: (_: number, c: string) => { fills.add(c); } };
  const state: Record<string, unknown> = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px serif', textAlign: 'start', textBaseline: 'alphabetic', globalAlpha: 1, shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, lineJoin: 'miter', lineCap: 'butt' };
  const stack: Record<string, unknown>[] = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push(name); if (name === 'fillText') texts.push(String(args[0])); };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_, key: string) {
      if (key in state) return state[key];
      if (key === 'save') return () => { calls.push('save'); stack.push({ ...state }); };
      if (key === 'restore') return () => { calls.push('restore'); Object.assign(state, stack.pop()); };
      if (key === 'measureText') return (t: string) => ({ width: t.length * 10 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      return record(key);
    },
    set(_, key: string, value) { state[key] = value; if (key === 'fillStyle' && typeof value === 'string') fills.add(value); return true; },
  }) as unknown as CardContext;
  return { ctx, calls, texts, fills, depth: () => stack.length };
}

describe('finished game share text and PNG card', () => {
  function expectShare(summary: ResultShareSummary | null, turns: number, line: string) {
    expect(summary?.turns).toBe(turns);
    expect(buildResultShareText(summary!).split('\n')[0]).toBe(`King Down · ${line}`);
    const { ctx, texts } = mockContext();
    renderResultShareCard(summary!, ctx);
    expect(texts).toContain(line);
  }

  it('zero moves: the player or their opponent resigns before the first move', () => {
    const game = new Game(CLASSIC_CHESS);
    expectShare(summaryOfGame(game, 0, { resigned: 0 }), 0, 'I resigned before the first move.');
    const result = { winner: 0, reason: 'resignation' } as const;
    expectShare(summaryOfGame(game, 0, { opponent: 'person', result }), 0, 'My opponent resigned before the first move.');
    expectShare(summaryOfGame(game, 0, { result }), 0, 'Bot Brain resigned before the first move.');
  });

  it('one move: resignation is in turn one', () => {
    const game = new Game(CLASSIC_CHESS);
    expect(game.playLan(['e2-e4'])).toBe(1);
    expectShare(summaryOfGame(game, 0, { resigned: 0 }), 1, 'I resigned after 1 turn.');
  });

  it('a completed multi-action turn uses the number of its last action', () => {
    const game = new Game(CLASSIC_CHESS, { secondPlayerDoubleFirstTurn: true });
    expect(game.playLan(['e2-e4', 'e7-e5', 'd7-d6'])).toBe(3);
    expectShare(summaryOfGame(game, 0, { resigned: 0 }), 1, 'I resigned after 1 turn.');
    expect(game.playLan(['Ng1-f3'])).toBe(1);
    expectShare(summaryOfGame(game, 0, { resigned: 0 }), 2, 'I resigned after 2 turns.');
  });

  it('checkmate counts the completed turn without counting the next one', () => {
    const game = new Game(CLASSIC_CHESS);
    expect(game.playLan(['f2-f3', 'e7-e5', 'g2-g4', 'Qd8-h4'])).toBe(4);
    expectShare(summaryOfGame(game, 1), 2, 'I won by checkmate in 2 turns.');
  });

  it('a repetition draw gives its reason and turn count', () => {
    const game = new Game(CLASSIC_CHESS);
    const cycle = ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8'];
    expect(game.playLan([...cycle, ...cycle])).toBe(8);
    expectShare(summaryOfGame(game, 0), 4, 'Draw by repetition after 4 turns.');
  });
});

describe('renderResultShareCard', () => {
  it('draws a 1200×630 folio: parchment, wax, headline, army, star piece and address, with balanced save and restore', () => {
    expect([CARD_WIDTH, CARD_HEIGHT]).toEqual([1200, 630]);
    const m = mockContext();
    renderResultShareCard(win, m.ctx);
    expect(m.depth()).toBe(0);
    expect(m.calls.filter(c => c === 'save').length).toBe(m.calls.filter(c => c === 'restore').length);
    expect(m.fills.has('#f2e9d6')).toBe(true); // parchment
    expect(m.fills.has('#9b3324')).toBe(true); // wax
    const joined = m.texts.join('');
    expect(joined).toContain('VICTORY');
    expect(joined).toContain('kingdown.dev');
    expect(m.texts).toContain('I won by checkmate in 24 turns · Focused');
    expect(m.texts).toContain('My king: Spirit · Mercy');
    expect(m.texts).toContain(SHARE_TAGLINE);
    for (const name of ['Rook', 'Knight', 'Bishop', 'Ogre', 'King', 'Guard', 'Paladin']) expect(m.texts).toContain(name);
    expect(m.texts[m.texts.indexOf('Paladin') - 1]).toBe('L'); // Paladin uses canonical King Down letter L, never P
    expect(m.texts.filter(t => t === 'Ogre').length).toBe(2); // the army badge and the star piece
  });
  it('the same summary and seed draw the same calls; a defeat has no ribbons and no victory word', () => {
    const a = mockContext(), b = mockContext();
    renderResultShareCard(loss, a.ctx, { seed: 3 });
    renderResultShareCard(loss, b.ctx, { seed: 3 });
    expect(a.calls).toEqual(b.calls);
    expect(a.texts.join('')).toContain('DEFEAT');
    expect(a.texts.join('')).not.toContain('VICTORY');
    expect(a.texts[a.texts.indexOf('Beast') - 1]).toBe('S'); // Beast uses canonical King Down letter S, never B
    const w = mockContext();
    renderResultShareCard({ ...loss, outcome: 'win' }, w.ctx, { seed: 3 });
    expect(w.calls.length).toBeGreaterThan(a.calls.length); // the two gold ribbon tails
  });
});

describe('shareMatchResult', () => {
  const blob = new Blob(['png'], { type: 'image/png' });
  it('shares the picture and the text where files can be shared', async () => {
    const share = vi.fn(async (_: ShareData) => {}), copy = vi.fn(async () => true);
    expect(await shareMatchResult(win, { share, canShare: d => !!d.files, copy, card: Promise.resolve(blob) })).toBe('shared');
    const data = share.mock.calls[0][0];
    expect(data.text).toBe(buildResultShareText(win));
    expect(data.files?.[0].type).toBe('image/png');
    expect(data.files?.[0].name).toBe('king-down-win.png');
    expect(copy).not.toHaveBeenCalled();
  });
  it('shares the text alone where files cannot be shared, or where the picture fails', async () => {
    const share = vi.fn(async (_: ShareData) => {});
    expect(await shareMatchResult(win, { share, canShare: () => false, card: blob })).toBe('shared');
    expect(share.mock.calls[0][0].files).toBeUndefined();
    expect(await shareMatchResult(win, { share, canShare: () => true, card: Promise.reject(new Error('no canvas')) })).toBe('shared');
    expect(share.mock.calls[1][0].files).toBeUndefined();
  });
  it('a closed share sheet is cancelled and copies nothing', async () => {
    const copy = vi.fn(async () => true);
    const share = async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); };
    expect(await shareMatchResult(win, { share, copy })).toBe('cancelled');
    expect(copy).not.toHaveBeenCalled();
  });
  it('copies the text without the Web Share API, or when the share fails', async () => {
    const copy = vi.fn(async (_: string) => true);
    expect(await shareMatchResult(loss, { copy })).toBe('copied');
    expect(copy).toHaveBeenCalledWith(buildResultShareText(loss));
    const share = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
    expect(await shareMatchResult(loss, { share, copy })).toBe('copied');
  });
  it('reports failed and never throws when the copy is refused', async () => {
    expect(await shareMatchResult(loss, { copy: async () => false })).toBe('failed');
    expect(await shareMatchResult(loss, { copy: async () => { throw new Error('refused'); } })).toBe('failed');
  });
});

describe('a loss on the clock', () => {
  it('reads as a timeout, not a resignation', () => {
    const game = new Game('RNBQKBNR');
    const s = summaryOfGame(game, 0, { resigned: 0, timedOut: true })!;
    expect(s).toMatchObject({ outcome: 'loss', ending: 'timeout' });
    expect(resultLine(s)).toBe('I ran out of time after 1 turn.');
    expect(summaryOfGame(game, 0, { resigned: 0 })!.ending).toBe('resign');
  });
});

it('offers the image download before falling back to the clipboard', async () => {
  const blob = new Blob(['card'], { type: 'image/png' });
  const download = vi.fn(() => true), copy = vi.fn(async () => true);
  expect(await shareMatchResult(win, { card: blob, download, copy })).toBe('downloaded');
  expect(download).toHaveBeenCalledWith(blob, 'king-down-win.png');
  expect(copy).not.toHaveBeenCalled();
  download.mockReturnValue(false);
  expect(await shareMatchResult(win, { card: blob, download, copy })).toBe('copied');
});

it.each(['solo', 'online'] as const)('renders and activates the share control for a finished %s game', async kind => {
  class Node extends EventTarget {
    type = '';
    textContent = '';
    dataset: Record<string, string> = {};
    isConnected = true;
    classList = { add() {} };
    child?: Node;
    setAttribute() {}
    getAttribute() { return null; }
    removeAttribute() {}
    toggleAttribute() {}
    append(child: Node) { this.child = child; }
    querySelector(selector: string) { return selector === '[data-button-label]' ? this.child : null; }
  }
  vi.stubGlobal('document', { createElement: () => new Node() });
  try {
    const game = new Game('RNBQKBNR');
    const summary = summaryOfGame(game, 0, kind === 'solo' ? { resigned: 0 }
      : { opponent: 'person', result: { winner: 0, reason: 'timeout' } })!;
    expect(summary.outcome).toBe(kind === 'solo' ? 'loss' : 'win');
    if (kind === 'online') expect(resultLine(summary)).toBe('My opponent ran out of time after 1 turn.');
    const share = vi.fn(async () => 'copied' as const), announce = vi.fn();
    const control = resultShareControl(summary, announce, async () => null, share);
    expect(control.querySelector('[data-button-label]')?.textContent).toBe('Share result');
    control.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(announce).toHaveBeenCalledWith('Result copied.'));
    expect(share).toHaveBeenCalledOnce();
    expect(control.querySelector('[data-button-label]')?.textContent).toBe('Copied');
  } finally { vi.unstubAllGlobals(); }
});
