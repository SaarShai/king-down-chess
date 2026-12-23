import { expect, it } from 'vitest';
import { dressLanding, steadyOnPress, stir } from './Landscape';

// CSS supplies all movement. Transition events tell us when a tap can cut it short.
class Layer extends EventTarget {
  ownerDocument = { createElement: () => new Layer() };
  children: Layer[] = [];
  get childElementCount() { return this.children.length; }
  className = '';
  ariaHidden = '';
  append(child: Layer) { this.children.push(child); }
  querySelector() { return this.children.find(c => c.className === 'kd-cliff'); }
}

it('attaches a single set of decorative layers to the current landing only', () => {
  const host = new Layer(), cliff = new Layer(), canvas = { parentElement: host } as unknown as HTMLCanvasElement;
  dressLanding(canvas);
  expect(host.childElementCount).toBe(0);
  cliff.className = 'kd-cliff';
  host.append(cliff);
  dressLanding(canvas);
  dressLanding(canvas);
  expect(host.children.slice(1).map(c => c.className)).toEqual([
    'kd-river west', 'kd-water west', 'kd-river east', 'kd-water east', 'kd-cloud', 'kd-standard',
  ]);
  expect(cliff.children.map(c => c.className)).toEqual(['kd-coals west', 'kd-coals east', 'kd-tread', 'kd-mist']);
  expect([...cliff.children, ...host.children.slice(1)].every(c => c.ariaHidden === 'true')).toBe(true);
  expect(() => dressLanding({ parentElement: null } as HTMLCanvasElement)).not.toThrow();
});

it('settles the view for the aiming finger and releases on lift, cancellation or a hidden page', () => {
  const doc = Object.assign(new EventTarget(), { defaultView: new EventTarget() });
  let held = false;
  const board = {
    ownerDocument: doc, querySelector: () => ({}), closest: () => ({}),
    setAttribute: () => { held = true; }, removeAttribute: () => { held = false; },
  };
  const down = { isPrimary: true, pointerId: 4, target: { closest: () => board } } as unknown as PointerEvent;
  for (const type of ['pointerup', 'pointercancel', 'visibilitychange', 'blur']) {
    steadyOnPress(down);
    doc.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 5 }));
    expect(held).toBe(true);
    (type === 'blur' ? doc.defaultView : doc).dispatchEvent(Object.assign(new Event(type), { pointerId: 4 }));
    expect(held).toBe(false);
  }
});

it('leaves layout untouched on normal taps and cuts the returning view short only during travel', () => {
  const host = new Layer(), cliff = new Layer();
  cliff.className = 'kd-cliff';
  host.append(cliff);
  dressLanding({ parentElement: host } as unknown as HTMLCanvasElement);
  const doc = new EventTarget();
  let writes = 0;
  const board = {
    ownerDocument: doc, querySelector: () => cliff, closest: () => null,
    setAttribute: () => writes++, removeAttribute: () => writes++,
  };
  const tap = () => {
    steadyOnPress({ isPrimary: true, target: { closest: () => board } } as unknown as PointerEvent);
    doc.dispatchEvent(new Event('pointerup'));
  };
  const shift = (type: string) => cliff.dispatchEvent(Object.assign(new Event(type), { propertyName: 'translate' }));
  tap();
  expect(writes).toBe(0);
  shift('transitionrun');
  tap();
  expect(writes).toBe(2);
  shift('transitioncancel');
  tap();
  shift('transitionrun');
  shift('transitionend');
  tap();
  expect(writes).toBe(2);
});

it('starts a fresh breeze without restarting moving cloth or replaying other effects', () => {
  const played: string[] = [];
  const effect = (animationName: string, playState = 'finished') =>
    ({ animationName, playState, play: () => played.push(animationName) }) as unknown as Animation;
  stir([effect('kd-pennant'), effect('kd-wave', 'running'), effect('kd-coal'), effect('kd-shot')]);
  expect(played).toEqual(['kd-pennant', 'kd-coal']);
});
