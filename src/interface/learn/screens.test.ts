// The Learn screens in Node: the view models of the map, the strip, the solved card and the end screen, and their
// words. The browser proof of the screens on the page is tools/verify-learn.mjs.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMPAIGN } from '../../puzzles/campaign';
import { firstState, recordHint, recordSolve, type LearnState } from '../../puzzles/campaign-store';
import { TOTAL, cheerView, completeView, isOpen, mapTarget, mapView, renderCheer, renderMap, solvedCount, stripView } from './screens';

const day = new Date(Date.UTC(2026, 11, 1, 12));
const solve = (s: LearnState, ...indexes: number[]) => indexes.reduce((at, i) => recordSolve(at, CAMPAIGN[i].puzzle.id, day), s);
const all = () => solve(firstState(), ...CAMPAIGN.map((_, i) => i));
const statuses = (s: LearnState) => mapView(s).acts.flatMap(act => act.seals.map(seal => seal.status));

let activeElement: ScreenNode | null;
class ScreenNode extends EventTarget {
  className = ''; textContent = ''; dataset: Record<string, string> = {};
  hidden = false;
  children: ScreenNode[] = [];
  attributes = new Map<string, string>();
  classList = { add: (name: string) => { this.className += ` ${name}`; } };
  append(...children: ScreenNode[]) { this.children.push(...children); }
  replaceChildren(...children: ScreenNode[]) { this.children = children; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  querySelector(selector: string): ScreenNode | null {
    for (const child of this.children) {
      if (child.className.split(' ').includes(selector.slice(1))) return child;
      const match = child.querySelector(selector);
      if (match) return match;
    }
    return null;
  }
  open = false;
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() { activeElement = this; this.dispatchEvent(new Event('focus')); }
}

const screenDom = () => {
  activeElement = null;
  const dom = { body: new ScreenNode(), createElement: () => new ScreenNode(), querySelector: () => null, get activeElement() { return activeElement; } };
  vi.stubGlobal('document', dom);
  return dom;
};

afterEach(() => vi.unstubAllGlobals());

describe('the map', () => {
  it('shows 3 acts and 20 seals: the first is next, the others are locked', () => {
    const view = mapView(firstState());
    expect(TOTAL).toBe(20);
    expect(view.acts.map(act => [act.name, act.title, act.seals.length])).toEqual([
      ['Act I', 'The new pieces', 6], ['Act II', 'The six Kings', 6], ['Act III', 'The cards', 8],
    ]);
    expect(statuses(firstState())).toEqual(['current', ...Array(19).fill('locked')]);
    expect(view.acts.flatMap(a => a.seals.filter(s => s.open)).map(s => s.index)).toEqual([0]);
    expect([view.heading, view.tag, view.action]).toEqual(['Learn', '0/20', 'Start']);
    expect(mapTarget(firstState())).toBe(0);
  });

  it('marks solved seals gold, opens the next one, and Continue goes there', () => {
    const s = solve(firstState(), 0, 1, 2);
    expect(statuses(s).slice(0, 5)).toEqual(['won-clean', 'won-clean', 'won-clean', 'current', 'locked']);
    expect(mapView(s).tag).toBe('3/20');
    expect(mapView(s).action).toBe('Continue');
    expect(mapTarget(s)).toBe(3);
    for (const [index, open] of [[0, true], [2, true], [3, true], [4, false], [19, false], [-1, false], [20, false]] as const) expect(isOpen(s, index), String(index)).toBe(open);
    const seal = mapView(s).acts[0].seals[3];
    expect(seal.label).toBe(`Puzzle 4, ${CAMPAIGN[3].puzzle.title}: next`);
  });

  it('a puzzle solved out of order (a direct link) stays open to play again', () => {
    const s = solve(firstState(), 9);
    expect(isOpen(s, 9)).toBe(true);
    expect(isOpen(s, 5)).toBe(false);
    expect(mapView(s).acts[1].seals[3].status).toBe('won-clean');
    expect(solvedCount(s)).toBe(1);
  });

  it('puts Start and the Archer preview first, then opens act rows as lessons become playable', () => {
    const dom = screenDom(), onPlay = vi.fn();
    const view = renderMap(firstState(), { onPlay, onBack() {} });
    const folio = dom.body.querySelector('.kd-learn-map')!;
    const [, preview, acts] = folio.children;
    expect(preview.className).toBe('kd-learn-preview');
    const [title, rule, start] = preview.children;
    expect([title.textContent, rule.textContent, start.children[0].textContent]).toEqual([
      'Arrow Over the Wall', 'The Archer stays on its square when it shoots.', 'Start',
    ]);
    view.focus();
    expect(dom.activeElement).toBe(start);
    expect(dom.body.children[0].open).toBe(true);
    start.dispatchEvent(new Event('click'));
    expect(onPlay).toHaveBeenCalledWith(0);
    const visibleActs = (rows: ScreenNode) => rows.children.map(row => !row.children[1].hidden);
    expect(visibleActs(acts)).toEqual([true, false, false]);

    view.update(solve(firstState(), 0, 1, 2, 3, 4, 5));
    const currentActs = folio.children[2];
    expect(visibleActs(currentActs)).toEqual([false, true, false]);
    currentActs.children[0].querySelector('.kd-learn-fold')!.dispatchEvent(new Event('click'));
    expect(visibleActs(currentActs)).toEqual([true, true, false]);
    currentActs.children[0].children[1].children[2].children[0].dispatchEvent(new Event('click'));
    expect(onPlay).toHaveBeenLastCalledWith(2);

    view.update(solve(firstState(), 13));
    expect(visibleActs(folio.children[2])).toEqual([true, false, true]);
  });

  it('previews the current lesson and updates the title and rule when an unlocked seal gets focus or is selected', () => {
    const dom = screenDom(), onPlay = vi.fn();
    renderMap(solve(firstState(), 0), { onPlay, onBack() {} });
    const title = dom.body.querySelector('.kd-learn-preview-title')!;
    const rule = dom.body.querySelector('.kd-learn-preview-rule')!;
    expect(title.textContent).toBe('Three in a Row');
    expect(rule.textContent).toBe('The Beast can capture up to 3 pieces.');
    const seals = dom.body.querySelector('.kd-learn-seals')!.children.map(item => item.children[0]);
    seals[0].focus();
    expect(title.textContent).toBe('Arrow Over the Wall');
    expect(rule.textContent).toBe('The Archer stays on its square when it shoots.');
    expect(onPlay).not.toHaveBeenCalled();
    seals[0].dispatchEvent(new Event('blur'));
    expect(title.textContent).toBe('Three in a Row');
    seals[1].dispatchEvent(new Event('click'));
    expect(title.textContent).toBe('Three in a Row');
    expect(onPlay).toHaveBeenCalledWith(1);
  });

  it('after the last solve: all gold, Replay puzzle opens puzzle 1', () => {
    const s = all();
    expect(statuses(s)).toEqual(Array(20).fill('won-clean'));
    expect(mapView(s).action).toBe('Replay puzzle');
    expect(mapTarget(s)).toBe(0);
    expect(mapView(s).acts.flatMap(a => a.seals).every(seal => seal.open)).toBe(true);
  });
});

describe('the strip', () => {
  it('shows LEARN, the step and the act name; its label reads the whole place', () => {
    expect(stripView(0)).toEqual({ tag: 'Learn', step: 'Act I', act: 'The new pieces', label: 'Learn. Puzzle 1 of 20. Act I: The new pieces.' });
    expect(stripView(6).act).toBe('The six Kings');
    expect(stripView(19)).toMatchObject({ step: 'Act III', act: 'The cards' });
  });
});

describe('the solved card and the end screen', () => {
  it('the solved card gives the cheer line and Next puzzle, or See the result at the end', () => {
    expect(cheerView(0, false)).toEqual({ tag: 'Puzzle solved', line: CAMPAIGN[0].cheer, action: 'Next puzzle' });
    expect(cheerView(19, true).action).toBe('See the result');
    for (const [i] of CAMPAIGN.entries()) expect(cheerView(i, false).line.split(/\s+/).length, CAMPAIGN[i].cheer).toBeLessThanOrEqual(10);
  });

  it('focuses Next puzzle and leaves Tab and Shift+Tab to the browser', () => {
    const dom = screenDom();
    const view = renderCheer(cheerView(0, false), { onNext() {}, onMap() {} });
    view.focus();
    const card = dom.body.children[0];
    const [next, map] = card.querySelector('.kd-gauntlet-actions')!.children;
    expect(dom.activeElement).toBe(next);
    expect(card.attributes.get('aria-modal')).toBe('false');
    for (const [control, shiftKey] of [[next, true], [map, false]] as const) {
      control.focus();
      const tab = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Tab', shiftKey });
      expect(card.dispatchEvent(tab)).toBe(true);
      expect(dom.activeElement).toBe(control);
    }
  });

  it('the end screen shows the three acts done and the hint count', () => {
    const view = completeView(all());
    expect(view.heading).toBe('All 20 solved!');
    expect(view.acts.map(a => a.title)).toEqual(['The new pieces', 'The six Kings', 'The cards']);
    expect(view.hints).toBe('No hints');
    const one = recordHint(all(), CAMPAIGN[0].puzzle.id);
    expect(completeView(one).hints).toBe('1 hint');
    expect(completeView(recordHint(one, CAMPAIGN[4].puzzle.id)).hints).toBe('2 hints');
    expect(completeView(one, false).hints).toBe('');
  });
});

describe('the Learn source', () => {
  const files = ['controller.ts', 'screens.ts', 'learn.css'].map(name => [name, readFileSync(`src/interface/learn/${name}`, 'utf8')] as const);
  it('uses the player words and no parked import', () => {
    for (const [name, text] of files) {
      expect(text, name).not.toMatch(/\bComputer\b|\bfairy\b|Friendly|Focused|Fierce/);
      expect(text, name).not.toMatch(/from '[^']*(lessons|lesson-store|tricks)'/);
    }
  });
  it('the screen words say "capture", never "take"', () => {
    const words = [...CAMPAIGN.map(step => cheerView(CAMPAIGN.indexOf(step), false).line), ...Array.from({ length: 20 }, (_, i) => stripView(i).label)];
    for (const line of words) expect(line, line).not.toMatch(/\btak(e|es|en|ing)\b/i);
  });
});
