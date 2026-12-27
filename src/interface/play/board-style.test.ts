import { describe, expect, it, vi } from 'vitest';
import type { BoardStyle } from './saved';
import { boardPicker, nextMatchOnly } from './board-style';

function setup(initial: BoardStyle, mounted = true) {
  let current = initial;
  const setFigures = vi.fn(async (_style: 'paper' | 'pixel') => true);
  const table = mounted ? { setFigures } : undefined;
  const apply = vi.fn((value: BoardStyle) => { current = value; });
  const remember = vi.fn();
  const picker = boardPicker(() => current, () => table, apply, remember);
  return { picker, setFigures, apply, remember };
}

describe('Board style', () => {
  it('changes all three styles at Home and delays only a change to or from Painted in a game', async () => {
    const choices = ['classic', 'paper', 'pixel'] as const;
    for (const from of choices) for (const to of choices) {
      const home = setup(from, false);
      expect(await home.picker.choose(to)).toBe(true);
      expect(home.apply).toHaveBeenCalledExactlyOnceWith(to);
      expect(home.picker.next()).toBe(false);
      const { picker, apply, remember, setFigures } = setup(from);
      expect(await picker.choose(to)).toBe(true);
      expect(picker.choice).toBe(to);
      const later = from !== to && [from, to].includes('classic');
      expect(nextMatchOnly(from, to)).toBe(later);
      expect(apply).toHaveBeenCalledTimes(later ? 0 : 1);
      if (later) expect(remember).toHaveBeenCalledExactlyOnceWith(to);
      if (from !== 'classic') expect(setFigures).toHaveBeenCalledExactlyOnceWith(later ? from : to);
      expect(picker.next()).toBe(later);
      expect(apply).toHaveBeenCalledExactlyOnceWith(to);
      expect(picker.next()).toBe(false);
    }
  });

  it('discards a late load, cancels a pending Painted choice, and keeps the last good style on failure', async () => {
    const { picker, apply, setFigures } = setup('paper');
    let finish!: (ok: boolean) => void;
    setFigures.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const slow = picker.choose('pixel');
    await picker.choose('classic');
    finish(true);
    expect(await slow).toBe(false);
    expect(picker.choice).toBe('classic');
    await picker.choose('paper');
    expect(picker.next()).toBe(false);
    setFigures.mockRejectedValueOnce(new Error('offline'));
    expect(await picker.choose('pixel')).toBe(false);
    expect(picker.choice).toBe('paper');
    expect(apply).toHaveBeenCalledExactlyOnceWith('paper');
  });

  it('waits for the interface of the new look before the board changes, and a newer choice wins', async () => {
    let current: BoardStyle = 'paper', loaded!: () => void;
    const steps: string[] = [], setFigures = vi.fn(async (style: string) => { steps.push('board ' + style); return true; }), table = { setFigures };
    const picker = boardPicker(() => current, () => table, value => { current = value; steps.push('page ' + value); }, () => {},
      style => style === 'pixel' ? new Promise<void>(resolve => { loaded = resolve; }) : undefined);
    const first = picker.choose('pixel');
    expect(steps).toEqual([]);
    loaded();
    expect(await first).toBe(true);
    expect(steps).toEqual(['board pixel', 'page pixel']);
    expect(await picker.choose('paper')).toBe(true);
    const late = picker.choose('pixel');
    expect(await picker.choose('paper')).toBe(true);
    loaded();
    expect(await late).toBe(false);
    expect(current).toBe('paper');
  });

  it('keeps a choice that is still loading when the next match keeps the board, and drops it with the board', async () => {
    for (const kept of [true, false]) {
      let current: BoardStyle = 'paper', finish!: (ok: boolean) => void;
      const first = { setFigures: () => new Promise<boolean>(resolve => { finish = resolve; }) };
      let table = first;
      const picker = boardPicker(() => current, () => table, value => { current = value; }, () => {});
      const slow = picker.choose('pixel');
      expect(picker.next()).toBe(false); // Skip, a rematch or Home
      if (!kept) table = { ...first };
      finish(true); // the first board shows the Pixel figures now
      expect(await slow).toBe(kept);
      expect([current, picker.choice]).toEqual(kept ? ['pixel', 'pixel'] : ['paper', 'paper']);
    }
  });
});
