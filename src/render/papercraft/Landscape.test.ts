import { expect, it } from 'vitest';
import { dressLanding } from './Landscape';

// CSS supplies all movement. Loading the scenery installs only decorative layers.
class Layer {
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
  expect(cliff.children.map(c => c.className)).toEqual(['kd-coals west', 'kd-coals east']);
  expect([...cliff.children, ...host.children.slice(1)].every(c => c.ariaHidden === 'true')).toBe(true);
  expect(() => dressLanding({ parentElement: null } as HTMLCanvasElement)).not.toThrow();
});
