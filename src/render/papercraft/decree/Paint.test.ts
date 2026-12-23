import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, type Texture } from 'three';
import { GameRules } from '../../../game-rules';
import { POWERS_BALANCED, type CardName } from '../../../rules/rules';
import type { PaperBoardScene } from '../PaperBoardScene';
import { Stage } from './Stage';

// One board serves every rematch. The pictures of a match must leave with it, or a long session fills the graphics memory.
class Art {
  static made: Art[] = [];
  src = ''; decoding = '';
  decoded = false; private ready!: () => void;
  constructor() { Art.made.push(this); }
  decode() { return new Promise<void>(done => { this.ready = () => { this.decoded = true; done(); }; if (!Art.hold) this.ready(); }); }
  finish() { this.ready(); }
  static hold = false;
}
const live = new Set<Texture>();
const names = () => [...live].map(t => (t.image as unknown as Art).src).sort();
const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
const stages: Stage[] = [];
function table() {
  const scene = { boardGroup: new Group(), camera: new PerspectiveCamera(), registerTick: () => () => {}, requestRender() {}, getPiece: () => undefined, getTileLift: () => 0, flipped: false,
    renderer: { initTexture: (t: Texture) => { live.add(t); t.addEventListener('dispose', () => live.delete(t)); } } } as unknown as PaperBoardScene;
  const stage = new Stage(scene); stages.push(stage); return stage;
}
const match = (...hand: CardName[]) => new GameRules({ ...POWERS_BALANCED, kings: [null, null], hands: [hand, hand] });
const open = async (stage: Stage, context: GameRules) => { stage.position(context, context.fromFen('4k3/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 2')); stage.states([]); await flush(); };

beforeEach(() => { Art.made = []; Art.hold = false; live.clear(); vi.stubGlobal('Image', Art); });
afterEach(() => { for (const stage of stages.splice(0)) stage.dispose(); vi.unstubAllGlobals(); });

it('keeps only the pictures of the current match over a long session on one board', async () => {
  const deals = [match('Freeze', 'Strike'), match('Curse', 'Leap'), match('Mimic', 'Rally'), match('Sacrifice', 'Firewall'), match('EarthQuake', 'Darkness'), match('Freeze', 'Strike')];
  const alone: string[][] = [];
  for (const deal of deals) { const stage = table(); await open(stage, deal); alone.push(names()); stage.dispose(); }
  expect(live.size).toBe(0);
  const stage = table();
  for (const [i, deal] of deals.entries()) { await open(stage, deal); expect(names(), `match ${i + 1}`).toEqual(alone[i]); }
});

it('keeps the pictures that the next match uses too: no second download, decode or upload', async () => {
  const stage = table();
  await open(stage, match('Freeze', 'Strike'));
  const before = [...live], made = Art.made.length;
  await open(stage, match('Freeze', 'Strike'));
  expect([...live]).toEqual(before); expect(Art.made).toHaveLength(made);
  // A new card brings its own pictures only.
  await open(stage, match('Freeze', 'Curse'));
  expect(Art.made.slice(made).map(a => a.src).sort()).toEqual(['/ui/cards/curse.webp', '/ui/decree/snare.webp']);
});

it('uploads one picture when a match asks again for art that was still on its way', async () => {
  const stage = table(); Art.hold = true;
  await open(stage, match('Freeze')); await open(stage, match('Curse')); await open(stage, match('Freeze'));
  for (const image of Art.made) image.finish();
  await flush();
  expect(names()).toEqual(['/ui/cards/freeze.webp', '/ui/decree/rime.webp']);
  stage.dispose(); expect(live.size).toBe(0);
});
