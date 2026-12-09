import assert from 'node:assert/strict';
import test from 'node:test';
import {createScene} from './scene.mjs';

const pieces = { P:1, N:2, B:3, R:4, Q:5, K:6, A:7, L:8, G:9, M:10, S:11, O:12,
  LETTERS:' PNBRQKALGMSO', typeOf:v => v & 15, colorOf:v => (v >> 4) & 1, sqName:String };

// Exercise the real frame clock and draw loop. Progressive art draws named pieces before images arrive.
async function frame(t, position, draw, frozen, elapsed = 0) {
  const calls = [], raf = [];
  const context = () => new Proxy({
    fillText: name => calls.push(name),
    fillRect() { if (this.globalCompositeOperation === 'source-atop') calls.push('tint'); },
    createRadialGradient: () => ({addColorStop() {}}),
  }, {
    get: (ctx, key) => key in ctx ? ctx[key] : key === 'filter' ? undefined : () => {},
    set(ctx, key, value) { if (key === 'filter') calls.push('filter'); ctx[key] = value; return true; },
  });
  const canvas = () => { const ctx = context(); return {getContext: () => ctx, width:960, height:960}; };
  const globals = {performance:{now:() => 1000}, document:{createElement:canvas}, Image:class { async decode() {} },
    requestAnimationFrame:fn => raf.push(fn), cancelAnimationFrame:() => {}};
  for (const [key, value] of Object.entries(globals)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable:true});
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key]);
  }
  const scene = createScene({canvas:canvas(), pieces, progressiveArt:true, daylight:{}});
  try {
    scene.setFlipped(true);
    scene.setCoords(false);
    scene.setPosition({board:Uint8Array.from({length:64}, (_,i) => position[i] ?? 0)}, frozen);
    scene.setDecorate((_ctx,_scene,layer,row) => { if (layer === 'over') calls.push(row); });
    await scene.load();
    draw?.(scene);
    raf[0](performance.now() + elapsed);
    return calls;
  } finally { scene.dispose(); }
}

test('on the Dark board the d1 Paladin hammer passes behind the c1 Rook', async t => {
  const calls = await frame(t, {2:4, 3:8, 11:17}, scene => {
    void scene.play({from:3,to:11,captures:[11]});
  });
  assert.deepEqual(calls, ['L','R',0,'P',1,2,3,4,5,6,7]);
});

test('a lifted figure keeps its ground row and its left-to-right order', async t => {
  const calls = await frame(t, {2:4,3:8,11:17}, scene => {
    scene.arrive(new Map([[3,0]]),10000,180);
  }, undefined, 300);
  assert.deepEqual(calls, ['L','R',0,'P',1,2,3,4,5,6,7]);
});

test('a Guard dropping onto an empty square leaves the other figures in order', async t => {
  const calls = await frame(t, {3:8,11:17}, scene => {
    void scene.play({from:19,to:19,drop:9,captures:[]});
  });
  assert.deepEqual(calls, ['L',0,'P',1,2,3,4,5,6,7]);
});

test('a frozen figure gets a composite tint on a canvas without filter support', async t => {
  const calls = await frame(t, {2:4}, undefined, new Set([2]));
  assert.ok(calls.includes('tint'));
  assert.ok(!calls.includes('filter'));
});
