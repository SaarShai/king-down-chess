import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameRules } from '../../game-rules';
import { parseKings, POWERS_BALANCED } from '../../rules/rules';
import { colorOf, type Move, type Position } from '../../rules/engine';
import { boardStates } from '../effects/states';
import { cells } from './PixelGrid';
import { PixelLayers, PixelPowers, type Body, type Ground } from './PixelPowers';
import { SCENES } from './PixelScenes';
import { FOOT_OFFSET_Z } from './AnimatedPaperPiece';
import { squareToWorld, TILE_SIZE } from './types';

const plain = 'none,none', mud = 'Mud:March,Mud:March';
/** name: [hand, kings, position, the move]. The same positions as the films of the effects. */
const CASES: Record<string, [string, string, string, (m: Move, r: GameRules, p: Position) => boolean]> = {
  Freeze: ['', 'Frost:Freeze,Mud:March', '4k3/8/8/3n4/8/8/8/3K4 w - - 0 9', m => m.power === 'freeze'],
  IceWall: ['', 'Frost:IceWall,Mud:March', '4k3/8/8/8/3N4/8/8/3K4 w - - 0 9', m => m.power === 'ward'],
  Strike: ['Strike', plain, '4k3/8/8/1p5p/8/8/3P4/1N2K3 w - - 0 1', m => m.power === 'strike'],
  Haste: ['', 'Flame:Haste,Mud:March', '7k/8/8/r3r3/8/8/8/R5K1 w - - 0 1', m => m.power === 'haste' && m.to === 24],
  Flight: ['Flight', plain, '4k3/8/8/8/8/2p5/1PP5/RN2K3 w - - 0 1', m => m.power === 'flight'],
  Sacrifice: ['', 'Stratus:Sacrifice,Mud:March', '4k3/8/8/8/3P4/8/8/4K3 w - - 0 1 lQG', m => m.power === 'sacrifice'],
  March: ['', mud, '7k/8/8/8/8/4P3/8/K7 w - - 0 1', m => m.to === 36],
  Leap: ['', 'Mud:Leap,Mud:March', '7k/8/8/p7/8/8/P7/R6K w - - 0 1', m => m.power === 'leap'],
  Mercy: ['', 'Spirit:Mercy,none', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', m => m.to === 20],
  MercyHop: ['', 'Spirit:Mercy,none', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', m => m.to === 20],
  DeathTouch: ['', 'Shadow:DeathTouch,Mud:March', '4k3/8/8/8/8/8/4q3/4K3 w - - 0 1', m => m.captures.length === 1 && m.from === m.to],
  DarkSink: ['', 'Shadow:Darkness,none', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', m => m.from === 20 && (m.to & 7) !== 4],
  Salvation: ['Salvation', plain, '4k3/8/8/8/8/8/8/2N1K1P1 w - - 3 9 lPRQG', m => m.power === 'salvation'],
  Firewall: ['Firewall', mud, '4k3/8/8/3r4/8/1n6/R1P5/N3K3 w - - 0 1', m => m.power === 'firewall'],
  Burn: ['Burn', plain, '4k3/8/8/4n3/8/2S5/8/4K3 w - - 0 9', m => m.power === 'burn'],
  Control: ['Control', plain, '4k3/1p6/8/8/8/8/8/RN2K3 w - - 0 1', m => m.power === 'control' && !!m.captures.length],
  Mimic: ['Mimic', plain, '4k3/8/8/1n6/8/8/8/RN2K3 w - - 0 1', m => m.power === 'mimic'],
  Vault: ['Vault', plain, '4k3/8/r7/8/8/n7/8/R3K3 w - - 0 1', m => m.power === 'vault'],
  SkyLift: ['SkyLift', plain, '4k3/8/8/8/2N5/8/P7/R3K3 w - - 0 1', m => m.power === 'skylift'],
};

function stage(low = false) {
  const pieces = new Map<number, Body>(), ticks = new Set<(dt: number) => boolean>(), group = new THREE.Group();
  const scene = {
    canvas: { width: 1396, height: 1366 }, boardGroup: group, flipped: false, isPhone: low, profile: { tier: low ? 'low' : 'desktop' },
    getPiece: (sq: number) => pieces.get(sq),
    registerTick(fn: (dt: number) => boolean) { ticks.add(fn); return () => { ticks.delete(fn); }; },
    requestRender() {}, pulseTileDip: vi.fn(), kickCamera: vi.fn(),
  };
  const ground: Ground = {
    scene: scene as unknown as Ground['scene'], texture: new THREE.Texture(), transform: new THREE.Matrix4().makeScale(.09, .09, .09), scratch: new THREE.Vector3(),
    zoom: 2, beat: 0, project() {}, shift: () => 0, swing: vi.fn(),
  };
  const stand = (board: Uint8Array) => {
    pieces.clear();
    board.forEach((code, sq) => {
      if (!code) return;
      const { x, z } = squareToWorld(sq, false), root = new THREE.Group();
      root.position.set(x, 0, z + FOOT_OFFSET_Z);
      group.add(root);
      pieces.set(sq, { square: sq, pieceCode: code, root, cardMesh: new THREE.Mesh(), foot: new THREE.Vector4(x * 80 + 698, 683 - z * 80, 2, 1), frame: 'knight-white-0', settle: 0 } as unknown as Body);
    });
  };
  const powers = new PixelPowers(ground);
  const count = () => { let n = 0; group.traverse(o => { const m = o as THREE.Mesh<THREE.InstancedBufferGeometry>; if (m.name === 'kd-pixel-ink' && m.visible) n += m.geometry.instanceCount; }); return n; };
  const most = () => { let n = 0; group.traverse(o => { const m = o as THREE.Mesh<THREE.InstancedBufferGeometry>; if (m.name === 'kd-pixel-ink') n = Math.max(n, m.geometry.instanceCount || 0); }); return n; };
  return { powers, pieces, ticks, scene, ground, stand, count, most, tick(ms: number) { for (const t of [...ticks]) t(ms / 1000); powers.paint(); } };
}
function open(name: string, low = false) {
  const [hand, kings, fen, wanted] = CASES[name], cards = hand ? [hand] : [];
  const rules = new GameRules({ ...POWERS_BALANCED, ...(kings === plain ? {} : { kings: parseKings(kings) }), hands: [cards, cards] } as ConstructorParameters<typeof GameRules>[0]);
  const before = rules.fromFen(fen), move = rules.legalMoves(before).find(m => wanted(m, rules, before) && !m.via);
  if (!move) throw new Error(name + ' has no such move');
  const s = stage(low);
  s.stand(before.board);
  s.powers.position(rules);
  return { ...s, rules, before, move, after: rules.makeMove(before, move) };
}
afterEach(() => { vi.useRealTimers(); });

describe('PixelPowers', () => {
  it('knows the power of each approved card and king', () => {
    for (const name of Object.keys(CASES)) {
      const o = open(name);
      expect(o.powers.begin(o.before, o.move, 1), name).toBeDefined();
    }
    const { powers, rules } = open('Freeze'), before = rules.fromFen('4k3/8/8/8/8/8/3P4/3K4 w - - 0 9');
    expect(powers.begin(before, rules.legalMoves(before).find(m => m.from === 11 && !m.power)!, 1)).toBeUndefined();
  });

  it('draws real cells from the start to a clean end', () => {
    for (const low of [false, true]) for (const name of Object.keys(CASES)) {
      const o = open(name, low), cast = o.powers.begin(o.before, o.move, 1)!, covers = ['Freeze', 'IceWall', 'Firewall'].includes(name);
      let seen = 0, struck = false;
      for (let t = 0; t < 1900; t += 1000 / 60) {
        // The board moves the figure and gives the contact.
        const me = o.pieces.get(o.move.from), way = squareToWorld(o.move.to, false), from = squareToWorld(o.move.from, false), u = Math.min(1, t / 400);
        if (me) me.root.position.set(from.x + (way.x - from.x) * u, cast.lift ? TILE_SIZE * 4 * u * (1 - u) : 0, from.z + (way.z - from.z) * u + FOOT_OFFSET_Z);
        if (t >= 400 && !struck) { struck = true; cast.hit(o.move.to); }
        o.tick(1000 / 60);
        seen = Math.max(seen, o.count());
        expect(o.most(), name).toBeLessThan(512); // a full ink loses its last pixels without a word
      }
      expect(seen, name).toBeGreaterThan(0);
      if (covers) o.powers.states([], false);
      o.tick(16);
      expect(o.count(), name + ' leaves pixels').toBe(0);
      expect(o.ticks.size, name + ' keeps its clock').toBe(0);
      for (const p of o.pieces.values()) expect(p.cardMesh.visible, name).toBe(true);
    }
  });

  it('keeps the contact idempotent and starts its end there', () => {
    const { powers, before, move, scene } = open('Strike'), cast = powers.begin(before, move, 1)!;
    cast.hit(move.to); cast.hit(move.to);
    expect(scene.kickCamera).toHaveBeenCalledOnce();
  });

  it('gives everything back on a tap, also in the middle of a sink', () => {
    const o = open('DarkSink');
    o.powers.begin(o.before, o.move, 1);
    for (let t = 0; t < 200; t += 20) o.tick(20);
    expect(o.pieces.get(o.move.from)!.cardMesh.visible).toBe(false);
    o.powers.skip();
    o.tick(16);
    expect(o.count()).toBe(0);
    expect(o.pieces.get(o.move.from)!.cardMesh.visible).toBe(true);
    expect(o.ticks.size).toBe(0);
  });

  it('holds the ice after the cast, through a tap, and melts it when the mark ends', () => {
    const o = open('Freeze'), marks = boardStates(o.rules, o.after);
    o.powers.begin(o.before, o.move, 1);
    for (let t = 0; t < 660; t += 20) o.tick(20);
    expect(marks.map(s => s.kind)).toEqual(['freeze']);
    expect(o.powers.states(marks)).toEqual([]);
    o.powers.skip(); o.tick(16);
    const standing = o.count();
    expect(standing).toBeGreaterThan(0);
    expect(o.pieces.get(o.move.to)!.stepping).toBe(0);
    o.powers.states([]);
    o.tick(100);
    expect(o.count()).toBeGreaterThan(0);
    for (let t = 0; t < 400; t += 20) o.tick(20);
    expect(o.count()).toBe(0);
    expect(o.pieces.get(o.move.to)!.stepping).toBeUndefined();
    expect(o.ticks.size).toBe(0);
  });

  it('takes the ice away with a frozen piece that is captured in the same turn', () => {
    const o = open('Freeze'), marks = boardStates(o.rules, o.after);
    o.powers.begin(o.before, o.move, 1);
    for (let t = 0; t < 660; t += 20) o.tick(20);
    o.powers.states(marks); o.powers.skip(); o.tick(16);
    expect(o.count()).toBeGreaterThan(0);
    o.pieces.get(o.move.to)!.square = -1; // the board marks a dying figure in this way
    o.powers.paint();
    expect(o.count()).toBe(0);
  });

  it('drops the promise of a cast whose mark never came', () => {
    const o = open('IceWall');
    o.powers.begin(o.before, o.move, 1);
    o.tick(300);
    o.powers.states([], false);
    o.powers.skip(); o.tick(16);
    expect(o.count()).toBe(0);
  });

  it('shows a loaded mark at once, whole, and gives back what it cannot draw', () => {
    const o = open('Freeze'), marks = boardStates(o.rules, o.after);
    expect(o.powers.states(marks, false)).toEqual([]);
    o.powers.paint();
    const whole = o.count();
    expect(o.ticks.size).toBe(0);
    expect(whole).toBeGreaterThan(1);
    o.pieces.clear(); // a symbol is not a drawn figure
    expect(o.powers.states(marks, false)).toEqual(marks);
  });

  it('puts fire round every piece of the army and round no other', () => {
    const o = open('Firewall'), marks = boardStates(o.rules, o.after), mine = [...o.before.board].filter(v => v && colorOf(v) === 0).length;
    expect(marks.filter(s => s.kind === 'firewall')).toHaveLength(mine);
    expect(o.powers.states(marks, false)).toEqual([]);
    o.powers.paint();
    expect(o.count()).toBe(mine);
  });

  it('shows one still picture without a clock, and takes it away', () => {
    vi.useFakeTimers();
    for (const name of Object.keys(CASES)) {
      const o = open(name);
      o.powers.still(o.before, o.move);
      o.stand(o.after.board); // the board sets new figures at once
      o.powers.paint();
      if (!['Freeze', 'IceWall', 'Firewall'].includes(name)) expect(o.count(), name).toBeGreaterThan(0);
      expect(o.ticks.size, name).toBe(0);
      vi.advanceTimersByTime(1000);
      o.powers.paint();
      expect(o.count(), name).toBe(0);
    }
  });

  it('hides no piece in the still picture of a borrowed walk', () => {
    vi.useFakeTimers();
    for (const name of ['Control', 'Mimic']) {
      const o = open(name), air = vi.spyOn(o.powers.layers, 'air');
      o.powers.still(o.before, o.move);
      o.stand(o.after.board);
      o.powers.paint();
      expect(o.count(), name).toBeGreaterThan(0);
      expect(air, name).not.toHaveBeenCalled(); // the spirit flies above every figure, so it must not stand still there
    }
  });

  it('gives each capture of a chain its own contact', () => {
    const rules = new GameRules({ ...POWERS_BALANCED, hands: [['Control'], ['Control']] } as ConstructorParameters<typeof GameRules>[0]);
    const before = rules.fromFen('4k3/6b1/5n2/4p3/2SN4/8/8/4K3 w - - 0 9'), move = rules.legalMoves(before).find(m => rules.toLan(before, m) === 'Nd4xe5xf6xg7!O')!;
    const s = stage(false), kick = s.scene.pulseTileDip;
    s.stand(before.board);
    s.powers.position(rules);
    const cast = s.powers.begin(before, move, 1)!;
    for (const [i, square] of move.captures.entries()) {
      for (let t = 0; t < 640; t += 16) s.tick(16);
      cast.hit(square);
      s.tick(16);
      expect(s.count(), 'capture ' + i).toBeGreaterThan(0);
      cast.hit(square); // the board can report the same contact twice
    }
    cast.hit(move.to); // and it reports the end of the move
    for (let t = 0; t < 900; t += 16) s.tick(16);
    expect(s.count()).toBe(0);
    expect(s.ticks.size).toBe(0);
    expect(kick.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('keeps before before and behind behind, also when the card of a captured figure goes up', () => {
    const { ground, scene } = stage(), layers = new PixelLayers(ground), at = { x: 0, y: 0, at: { x: 0, y: 0, z: 1 } }, figure = .01, rank = 1.2;
    layers.start();
    const high = (step: number) => { layers.near(at, step); return Math.max(...scene.boardGroup.children.map(m => m.position.z === 1 ? m.position.y : -9)); };
    expect(high(-1)).toBeLessThan(figure);
    expect(high(-1)).toBeGreaterThan(figure - rank);
    expect(high(3)).toBeGreaterThan(figure);
    expect(high(3)).toBeLessThan(figure + rank);
    layers.rises.push({ x: 0, z: 1, high: 1.4 });
    expect(high(1)).toBeGreaterThan(1.4);
    layers.dispose();
  });

  it('gives a promotion and the end of a Paladin their own moment', () => {
    for (const kind of ['Promotion', 'Paladin'] as const) {
      const o = open('Strike'), sq = o.move.from, me = o.pieces.get(sq)!, hit = o.powers.moment(kind, sq, 1)!;
      for (let t = 0; t < 200; t += 20) o.tick(20);
      hit(); hit();
      let seen = 0;
      for (let t = 0; t < 700; t += 20) { o.tick(20); seen = Math.max(seen, o.count()); }
      expect(seen, kind).toBeGreaterThan(0);
      if (kind === 'Paladin') {
        // He is gone from the picture before the board takes his card away.
        expect(me.root.visible).toBe(false);
        me.root.removeFromParent();
      }
      for (let t = 0; t < 900; t += 20) o.tick(20);
      expect(o.count(), kind).toBe(0);
      expect(o.ticks.size, kind).toBe(0);
      expect(me.root.visible, kind).toBe(true);
      expect(o.powers.moment(kind, 40, 1), 'no figure stands there').toBeUndefined();
    }
  });

  it('lights the square of the prey when a borrowed shot stays where it is', () => {
    const rules = new GameRules({ ...POWERS_BALANCED, hands: [['Control'], ['Control']] } as ConstructorParameters<typeof GameRules>[0]);
    const before = rules.fromFen('4k3/8/8/8/8/1p6/8/AN2K3 w - - 0 9'), move = rules.legalMoves(before).find(m => m.power === 'control' && m.from === m.to && m.captures.length === 1)!;
    const s = stage(), floor = vi.spyOn(s.powers.layers, 'floor');
    s.stand(before.board);
    s.powers.position(rules);
    s.powers.begin(before, move, 1)!.hit(move.captures[0]);
    floor.mockClear();
    s.tick(16);
    const prey = s.powers.square(move.captures[0]), shooter = s.powers.square(move.from);
    expect(floor.mock.calls.some(([at]) => at.x === prey.x && at.y === prey.y)).toBe(true);
    expect(floor.mock.calls.some(([at]) => at.x === shooter.x && at.y === shooter.y && s.powers.layers.rises.length === 0)).toBe(false);
  });

  it('starts no second step of a March after a tap', async () => {
    const o = open('March'), cast = o.powers.begin(o.before, o.move, 1)!, glides: number[] = [];
    await cast.lift!.carry((_p, from) => { glides.push(from); o.powers.skip(); return Promise.resolve(); }, o.pieces.get(o.move.from)! as never);
    expect(glides).toEqual([o.move.from]);
  });

  it('shows that Mercy does not hold a pawn off', () => {
    const count = (exception?: 'pawn') => {
      const o = open('Freeze'), sq = o.move.to;
      o.powers.states([{ key: 'm', kind: 'mercy', sq, owner: 1, code: o.before.board[sq], turns: 0, exception }], false);
      o.powers.paint();
      return o.count();
    };
    expect(count('pawn')).toBeGreaterThan(count());
  });

  it('leaves the light of a king behind when a sheltered piece walks away', () => {
    const o = open('Freeze'), walk = o.rules.legalMoves(o.before).find(m => !m.power && m.from !== m.to)!, shot = { ...walk, to: walk.from };
    const mark = { key: 'm', kind: 'mercy' as const, sq: walk.from, owner: 0, code: o.before.board[walk.from], turns: 0 };
    o.powers.states([mark], false); o.powers.paint();
    const lit = o.count();
    expect(lit).toBeGreaterThan(0);
    o.powers.begin(o.before, shot, 1); // who shoots does not leave
    for (let t = 0; t < 600; t += 20) o.tick(20);
    expect(o.count()).toBe(lit);
    expect(o.powers.begin(o.before, walk, 1)).toBeUndefined();
    for (let t = 0; t < 600; t += 20) o.tick(20);
    expect(o.count()).toBe(0);
    expect(o.powers.states([{ ...mark }], false)).toEqual([]);
    o.powers.paint();
    expect(o.count()).toBe(lit);
  });

  it('names only cells that the atlas has', () => {
    expect(Object.keys(SCENES).length).toBeGreaterThan(18);
    for (const name of ['light-pool', 'dark-pool', 'teal-pool', 'freeze-ring']) for (let i = 0; i < 6; i++) expect(cells).toHaveProperty(`fx-${name}-${i}`);
  });
});

describe('A Queen is lost', () => {
  const fallen = (alive: boolean, low = false) => { const s = stage(low), board = new Uint8Array(64); board[59] = 5; s.stand(board); s.powers.queenLost(s.pieces.get(59)!, 1, 'queen-black-0', alive); return s; };
  it('goes dark, keeps her crown until the end, and leaves nothing behind', () => {
    for (const alive of [false, true]) {
      const s = fallen(alive); s.tick(300); const night = s.count(); s.tick(700);
      expect(night).toBeGreaterThan(2); expect(s.count()).toBeGreaterThan(10);
      s.tick(600); s.tick(16); expect([s.count(), s.ticks.size]).toEqual([0, 0]);
    }
  });
  it('waits with the crown while a living Queen still throws her own', () => {
    const dead = fallen(false), living = fallen(true); dead.tick(300); living.tick(300);
    expect(living.count()).toBeLessThan(dead.count());
  });
  it('ends at once with a touch, and a slow device shows no night', () => {
    const s = fallen(true); s.tick(300); s.powers.skip(); s.tick(1); expect(s.count()).toBe(0);
    const slow = fallen(true, true), quick = fallen(true); slow.tick(300); quick.tick(300); expect(slow.count()).toBeLessThan(quick.count());
  });
});

describe('The approved film of the Earthquake', () => {
  const shake = (film = true) => {
    const rules = new GameRules({ ...POWERS_BALANCED, hands: [['EarthQuake'], ['EarthQuake']] } as ConstructorParameters<typeof GameRules>[0]), before = rules.fromFen('4k3/8/8/8/2P1B3/8/8/4K3 w - - 0 9');
    const move = rules.legalMoves(before).find(m => m.pushes?.length && m.to === 27)!, s = stage(), stone: (number | undefined)[] = []; s.stand(before.board); s.powers.position(rules);
    const clip = { end: 700, *shows(t: number) { if (t < 650) yield { cell: 0, order: 1, on: 'centre', x: 0, y: 0, left: false }; } };
    s.ground.breaks = (broken, ms) => { stone.push(broken && ms); };
    s.ground.quake = vi.fn(() => film ? { film: clip, broken: {}, blocks: () => [[0, 0, 2, 2, '#ffffff']], feet: () => [{ x: 9, y: 9, at: new THREE.Vector3() }], way: (sq: number) => ({ delay: 0, hop: sq, ms: 600 }) } as unknown as ReturnType<NonNullable<Ground['quake']>> : undefined);
    return { ...s, stone, rules, before, move, cast: s.powers.begin(before, move, 1) };
  };
  it('breaks the stone on the clock of its sound, throws each piece its own way, and gives the stone back', () => {
    const { cast, tick, stone, count, ticks } = shake(); expect(cast).toMatchObject({ lead: 0, filmed: true }); expect(cast!.quake!.launch(26)).toEqual({ delay: 0, hop: 26, ms: 600 });
    tick(100); expect(stone.at(-1)).toBeCloseTo(100); expect(count()).toBeGreaterThan(0); tick(500); expect(stone.at(-1)).toBeCloseTo(600);
    for (let t = 0; t < 700; t += 100) tick(100); expect(stone.at(-1)).toBeUndefined(); expect([count(), ticks.size]).toEqual([0, 0]);
  });
  it('gives the stone back at once with a touch', () => { const { powers, tick, stone, count } = shake(); tick(300); expect(stone.at(-1)).toBeCloseTo(300); powers.skip(); tick(1); expect([stone.at(-1), count()]).toEqual([undefined, 0]); });
  it('leaves the effect of today to the board when the film is not here, and asks for no other push', () => {
    expect(shake(false).cast).toBeUndefined(); const o = open('Freeze'); o.ground.quake = vi.fn(); o.powers.begin(o.before, o.move, 1); expect(o.ground.quake).not.toHaveBeenCalled();
  });
});
