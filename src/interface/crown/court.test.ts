import { afterEach, describe, expect, it, vi } from 'vitest';
import { atTable, opponentPose } from './court';
import { keyPose } from './pose';
import { kingLabel, resultSheet, resultText } from '../play/texts';

describe('the final seat of the Bot king', () => {
  afterEach(() => vi.unstubAllGlobals());

  function table() {
    const seated = { remove: vi.fn(), isConnected: true };
    const rank = { textContent: 'Fierce Bot' };
    const row = { isConnected: true, dataset: {} as DOMStringMap, hasAttribute: () => false, append: vi.fn(),
      querySelector: (s: string) => s.startsWith('.rival-seat') ? seated : s === '.opponent-clock' ? rank : {} };
    const game = { dataset: { rival: 'shadow' }, hasAttribute: () => true, querySelector: () => row };
    const card = { isConnected: true, closest: () => game } as unknown as HTMLElement;
    return { card, row, seated, rank, game };
  }

  it('keeps the actual winning portrait without fetching a second one', async () => {
    const { card, row, seated } = table();
    await atTable(card, 'Shadow', 1, false);
    expect(row.dataset.court).toBe('seated');
    expect(seated.remove).not.toHaveBeenCalled();
    expect(row.append).not.toHaveBeenCalled();
  });

  it('names the seated king in the crest and the spoken score after a loss', () => {
    const white = kingLabel(undefined, 0), black = kingLabel('Mud', 1);
    expect(resultText('checkmate', false, 1, 1, false, white).title).toBe('Spirit King wins');
    expect(resultText('playing', true, 0, 0, false, black)).toEqual({ title: 'Earth King wins', cause: 'You resigned.' });
    expect(resultText('playing', true, 1, 1, true, white)).toEqual({ title: 'Spirit King wins', cause: 'Out of time.' });
    expect(resultSheet({ moves: 5, captures: 1, playedMs: 12 }, 1, 'Friendly', white).players).toBe('You · Black / Spirit King · Friendly');
    expect(resultText('stalemate', false, 0, 0, false, black).title).toBe('Draw');
    expect(resultText('checkmate', false, 1, 0, false, black).title).toBe('You win');
  });

  it.each([true, false])('hands the sword to the bowed rival only if his card is still on screen (%s)', async here => {
    const { card, row, seated, rank, game } = table();
    let decoded!: () => void;
    vi.stubGlobal('Image', class { style = {}; decode() { return new Promise<void>(resolve => decoded = resolve); } });
    vi.stubGlobal('document', { createElement: () => ({ setAttribute() {}, style: { setProperty() {} }, append() {} }) });
    const bow = atTable(card, 'Shadow', 1, true);
    expect(seated.remove).not.toHaveBeenCalled();
    if (!here) Object.assign(card, { isConnected: false });
    decoded(); await bow;
    expect(seated.remove).toHaveBeenCalledTimes(here ? 1 : 0);
    expect(row.append).toHaveBeenCalledTimes(here ? 1 : 0);
    expect(game.dataset.rival).toBe(here ? undefined : 'shadow');
    expect(rank.textContent).toBe('Fierce Bot');
  });

  it('shows the losing Shadow bareheaded and restores the correct colour on either side', () => {
    expect(opponentPose(undefined, 1, true)).toMatchObject({ view: 'guard', file: 'at-rest' });
    expect(opponentPose('Shadow', 0, true).file).toBe('bow-shadow-w');
    expect(opponentPose(undefined, 0, true).file).toBe('bow-spirit-w');
  });

  it('uses only the unbroken portrait for a win, and only the kneeling part of a bow for a loss', () => {
    for (const king of ['Shadow', 'Spirit', 'Mud', 'Stratus', 'Flame', 'Frost'] as const) {
      for (const side of [0, 1] as const) {
        const standing = opponentPose(king, side, false);
        const suit = king.toLowerCase() + (side ? '-b' : '-w');
        expect(standing.view).toBe('crowned');
        expect(standing.file).toBe(suit);
        const down = opponentPose(king, side, true);
        if (down.view === 'guard') continue;
        expect(down.file).toBe('bow-' + suit);
        const w = parseFloat(down.crop.width!), x = parseFloat(down.crop.left!);
        expect(-x / w).toBeGreaterThan(keyPose(king, !!side, true).split);
        expect((100 - x) / w).toBeLessThan(1);
      }
    }
  });
});
