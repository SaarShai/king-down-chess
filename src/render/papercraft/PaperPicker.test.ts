import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PaperPicker, type PickContext } from './PaperPicker';
import { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';

const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const PITCH = THREE.MathUtils.degToRad(56);

function piece(square: number, height: number, flipped: boolean): PaperPieceHandle {
  const root = new THREE.Group(), hingeGroup = new THREE.Group(), width = TILE_SIZE * 0.62;
  const cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0), new THREE.MeshBasicMaterial());
  hingeGroup.add(cardMesh); root.add(hingeGroup);
  const { x, z } = squareToWorld(square, flipped);
  root.position.set(x, BOARD_Y, z + 0.1);
  const noop = () => {};
  return { square, pieceCode: 1, root, hingeGroup, cardMesh, height, width,
    setFlash: noop, setTint: noop, setLift: noop, setLean: noop, setWorldPos: noop, triggerTremble: noop,
    triggerHitFallFoldSlide: async () => {}, dispose: noop };
}

function host(flipped = false, layout: [string, number][] = []) {
  const scene = new THREE.Scene(), boardGroup = new THREE.Group();
  scene.add(boardGroup);
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
  boardGroup.add(boardPlane);
  const camera = new THREE.PerspectiveCamera(35, 960 / 1020, 0.5, 200), d = 42;
  camera.position.set(0, d * Math.sin(PITCH), d * Math.cos(PITCH)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const pieces = new Map<number, PaperPieceHandle>();
  const add = (s: number, h: number) => { const p = piece(s, h, flipped); pieces.set(s, p); boardGroup.add(p.root); return p; };
  for (const [name, h] of layout) add(sq(name), h);
  const h: PaperSceneHost = {
    scene, camera, boardGroup, boardPlane, flipped, reducedMotion: false, isPhone: false,
    renderer: {} as THREE.WebGLRenderer, paper: {} as PaperSceneHost['paper'], profile: {} as PaperSceneHost['profile'],
    setTileLift() {}, setBoardRecoil() {}, requestRender() {},
    getPiece: s => pieces.get(s), allPieces: () => pieces.values(),
  };
  scene.updateMatrixWorld(true);
  return { host: h, pieces, add, camera };
}

const toNdc = (camera: THREE.Camera, x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(camera); return [v.x, v.y] as const; };
const groundNdc = (camera: THREE.Camera, s: number, flipped: boolean, lz = 0) => { const { x, z } = squareToWorld(s, flipped); return toNdc(camera, x, BOARD_Y, z + lz); };
const cardNdc = (camera: THREE.Camera, p: PaperPieceHandle, k: number) => toNdc(camera, p.root.position.x, p.height * k, p.root.position.z);

describe('PaperPicker', () => {
  it('a card that lies flat (the start-of-game pop-up) does not take the tap of the square it covers', () => {
    const { host: h, camera, add } = host(false), picker = new PaperPicker(h);
    const pawn = add(sq('e2'), TILE_SIZE * 1.4);
    add(sq('e1'), TILE_SIZE * 1.4);
    pawn.hingeGroup.rotation.x = Math.PI / 2 - 0.01;            // face-down toward the camera, over e1
    (pawn as { hingeP?: number }).hingeP = 0;
    h.scene.updateMatrixWorld(true);
    const [nx, ny] = groundNdc(camera, sq('e1'), false, TILE_SIZE * 0.3);
    expect(picker.pickNdc(nx, ny).square).toBe(sq('e1'));
    (pawn as { hingeP?: number }).hingeP = 1;
    pawn.hingeGroup.rotation.x = 0;
    h.scene.updateMatrixWorld(true);
    const [px, py] = cardNdc(camera, pawn, 0.5);
    expect(picker.pickNdc(px, py)).toEqual({ square: sq('e2'), via: 'piece' });
  });

  for (const flipped of [false, true]) {
    it(`maps all 64 empty squares (flip=${+flipped})`, () => {
      const { host: h, camera } = host(flipped), picker = new PaperPicker(h);
      for (let s = 0; s < 64; s++) {
        const [nx, ny] = groundNdc(camera, s, flipped);
        expect(Math.abs(nx) < 1 && Math.abs(ny) < 1).toBe(true);
        expect(picker.pickNdc(nx, ny)).toEqual({ square: s, via: 'ground' });
      }
    });

    it(`picks every standee by its card on a full board (flip=${+flipped})`, () => {
      const { host: h, camera, add } = host(flipped), picker = new PaperPicker(h);
      const all = Array.from({ length: 64 }, (_, s) => add(s, TILE_SIZE));
      h.scene.updateMatrixWorld(true);
      for (const p of all) {
        const [nx, ny] = cardNdc(camera, p, 0.9);
        expect(picker.pickNdc(nx, ny)).toEqual({ square: p.square, via: 'piece' });
      }
    });
  }

  it('a tall head over the rear square selects the tall piece; the ground under it is the rear square', () => {
    const { host: h, camera, pieces } = host(false, [['f6', TILE_SIZE * 1.7]]), picker = new PaperPicker(h);
    const knight = pieces.get(sq('f6'))!, [nx, ny] = cardNdc(camera, knight, 0.95);
    expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('f6'), via: 'piece' });
    knight.root.visible = false;
    expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('f7'), via: 'ground' });
  });

  it('the selected piece body returns its own square', () => {
    const { host: h, camera, pieces } = host(false, [['e2', TILE_SIZE], ['e3', TILE_SIZE * 1.7]]), picker = new PaperPicker(h);
    const [nx, ny] = cardNdc(camera, pieces.get(sq('e2'))!, 0.5);
    expect(picker.pickNdc(nx, ny, { selected: sq('e2'), marked: new Set([sq('e3')]) })).toEqual({ square: sq('e2'), via: 'selected' });
  });

  describe('a selected tall piece standing over its own move dot (King e1, Guard g1)', () => {
    const covers = (camera: THREE.Camera, card: THREE.Object3D, w: THREE.Vector3) =>
      new THREE.Raycaster(camera.position, w.clone().sub(camera.position).normalize()).intersectObject(card).length > 0;

    for (const [from, to] of [['e1', 'e2'], ['g1', 'g2']] as const) {
      it(`tapping the ${to} dot under the selected ${from} card moves, it does not deselect`, () => {
        const { camera, pieces, host: h } = host(false, [[from, TILE_SIZE * 1.7]]), picker = new PaperPicker(h);
        // the near half of the dot: the selected card stands over it in this camera
        const { x, z } = squareToWorld(sq(to), false), dot = new THREE.Vector3(x, BOARD_Y, z + 0.9);
        const ctx: PickContext = { selected: sq(from), marked: new Set([sq(to)]), anchors: new Map([[sq(to), [x, z]]]) };
        expect(covers(camera, pieces.get(sq(from))!.cardMesh, dot)).toBe(true);
        const [nx, ny] = toNdc(camera, dot.x, dot.y, dot.z);
        expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq(to), via: 'mark' });
        // with no selection, the same tap selects the tall piece
        expect(picker.pickNdc(nx, ny, { selected: null })).toEqual({ square: sq(from), via: 'piece' });
      });
    }

    it('tapping the selected body over its own square still deselects', () => {
      const { camera, pieces, host: h } = host(false, [['e1', TILE_SIZE * 1.7]]), picker = new PaperPicker(h);
      const { x, z } = squareToWorld(sq('e2'), false);
      const ctx: PickContext = { selected: sq('e1'), marked: new Set([sq('e2')]), anchors: new Map([[sq('e2'), [x, z]]]) };
      const [nx, ny] = cardNdc(camera, pieces.get(sq('e1'))!, 0.15);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e1'), via: 'selected' });
    });

    it('tapping a target pin behind the selected card captures', () => {
      const { camera, pieces, host: h } = host(false, [['e7', TILE_SIZE * 1.7], ['e8', TILE_SIZE * 0.4]]), picker = new PaperPicker(h);
      const e8 = pieces.get(sq('e8'))!, pin = new THREE.Mesh(new THREE.CircleGeometry(0.4, 12), new THREE.MeshBasicMaterial());
      pin.position.set(0, e8.height + 0.45, 0.08); pin.userData.square = sq('e8'); e8.hingeGroup.add(pin);
      h.scene.updateMatrixWorld(true);
      const w = pin.getWorldPosition(new THREE.Vector3());
      expect(covers(camera, pieces.get(sq('e7'))!.cardMesh, w)).toBe(true);
      const { x, z } = squareToWorld(sq('e8'), false);
      const ctx: PickContext = { selected: sq('e7'), marked: new Set([sq('e8')]), anchors: new Map([[sq('e8'), [x, z]]]), pins: [pin] };
      const [nx, ny] = toNdc(camera, w.x, w.y, w.z);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e8'), via: 'pin' });
    });
  });

  describe('capture behind a tall piece (Pawn f7 behind Knight f6)', () => {
    const setup = () => {
      const s = host(false, [['d5', TILE_SIZE], ['f6', TILE_SIZE * 1.7], ['f7', TILE_SIZE]]);
      const f7 = s.pieces.get(sq('f7'))!, pin = new THREE.Mesh(new THREE.CircleGeometry(0.4, 12), new THREE.MeshBasicMaterial());
      pin.position.set(0, f7.height + 0.5, 0.08); pin.userData.square = sq('f7'); f7.hingeGroup.add(pin);
      s.host.scene.updateMatrixWorld(true);
      const { x, z } = squareToWorld(sq('f7'), false);
      const ctx: PickContext = { selected: sq('d5'), marked: new Set([sq('f7'), sq('f6')]), anchors: new Map([[sq('f7'), [x, z - 0.5]], [sq('f6'), [squareToWorld(sq('f6'), false).x, squareToWorld(sq('f6'), false).z]]]), pins: [pin] };
      return { ...s, picker: new PaperPicker(s.host), pin, ctx, f7x: x, f7z: z };
    };

    it('tapping the target pin captures f7', () => {
      const { camera, picker, pin, ctx } = setup(), w = pin.getWorldPosition(new THREE.Vector3());
      const [nx, ny] = toNdc(camera, w.x, w.y, w.z);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('f7'), via: 'pin' });
    });

    it('a ground tap near the f7 mark wins over the Knight head in front of it', () => {
      const { camera, picker, ctx, f7x, f7z, pieces } = setup(), [nx, ny] = toNdc(camera, f7x, BOARD_Y, f7z - 0.5);
      // the Knight's card covers this screen point
      const knight = pieces.get(sq('f6'))!;
      expect(new THREE.Raycaster(camera.position, new THREE.Vector3(f7x, BOARD_Y, f7z - 0.5).sub(camera.position).normalize()).intersectObject(knight.cardMesh).length).toBeGreaterThan(0);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('f7'), via: 'mark' });
      // with no selection, the same tap selects the Knight
      expect(picker.pickNdc(nx, ny, { selected: null })).toEqual({ square: sq('f6'), via: 'piece' });
    });

    it("tapping a marked enemy's card body captures it", () => {
      const { camera, picker, ctx, pieces } = setup(), [nx, ny] = cardNdc(camera, pieces.get(sq('f6'))!, 0.9);
      expect(picker.pickNdc(nx, ny, { ...ctx, marked: new Set([sq('f6')]) })).toEqual({ square: sq('f6'), via: 'target' });
    });
  });

  it('returns null outside the board', () => {
    const { host: h, camera } = host(), picker = new PaperPicker(h);
    for (const [nx, ny] of [[-0.99, 0.99], [0.99, 0.99], [-0.99, -0.99], [0.99, -0.99]]) expect(picker.pickNdc(nx, ny).square).toBeNull();
    const [nx, ny] = toNdc(camera, BOARD_SIZE / 2 + 0.5, BOARD_Y, 0);
    expect(picker.pickNdc(nx, ny)).toEqual({ square: null, via: 'none' });
    expect(picker.pickNdc(0, 1.5).square).toBeNull();
  });

  it('client coords, drag rejection and listener disposal', () => {
    const { host: h, camera } = host(), picker = new PaperPicker(h), rect = { left: 10, top: 20, width: 960, height: 1020 };
    const [nx, ny] = groundNdc(camera, sq('e4'), false), cx = rect.left + (nx + 1) / 2 * rect.width, cy = rect.top + (1 - ny) / 2 * rect.height;
    expect(picker.pickClient(cx, cy, undefined, rect).square).toBe(sq('e4'));
    expect(picker.tap({ clientX: cx, clientY: cy, pointerType: 'mouse' }, { clientX: cx + 3, clientY: cy, pointerType: 'mouse' }, undefined, rect)?.square).toBe(sq('e4'));
    expect(picker.tap({ clientX: cx, clientY: cy, pointerType: 'touch' }, { clientX: cx + 20, clientY: cy, pointerType: 'touch' }, undefined, rect)).toBeNull();

    const listeners = new Map<string, EventListener>();
    const el = { addEventListener: (t: string, f: EventListener) => listeners.set(t, f), removeEventListener: (t: string) => listeners.delete(t), getBoundingClientRect: () => rect } as unknown as HTMLElement;
    const hits: (number | null)[] = [];
    picker.listen(hit => hits.push(hit.square), () => ({ selected: null }), el);
    const ev = (x: number) => ({ clientX: x, clientY: cy, pointerType: 'mouse', isPrimary: true }) as unknown as Event;
    listeners.get('pointerdown')!(ev(cx)); listeners.get('pointerup')!(ev(cx + 1));
    listeners.get('pointerdown')!(ev(cx)); listeners.get('pointerup')!(ev(cx + 40));
    expect(hits).toEqual([sq('e4')]);
    picker.dispose();
    expect(listeners.size).toBe(0);
  });

  it('tracks desktop hover, ignores touch and phone viewports, and skips dying pieces', () => {
    const { host: h, camera, pieces } = host(false, [['e2', TILE_SIZE], ['e4', TILE_SIZE]]), picker = new PaperPicker(h);
    const e4 = pieces.get(sq('e4'))!;
    e4.square = -1;   // dying/falling card must not be picked
    const [ex, ey] = cardNdc(camera, e4, 0.5);
    expect(picker.pickNdc(ex, ey).square).not.toBe(-1);

    const rect = { left: 0, top: 0, width: 960, height: 1020 };
    const listeners = new Map<string, EventListener>();
    const el = { addEventListener: (t: string, f: EventListener) => listeners.set(t, f), removeEventListener: (t: string) => listeners.delete(t), getBoundingClientRect: () => rect } as unknown as HTMLElement;
    const hovered: (number | null)[] = [];
    picker.listenHover(hit => hovered.push(hit.square), () => ({ selected: null }), el);
    const [nx, ny] = cardNdc(camera, pieces.get(sq('e2'))!, 0.5);
    const cx = (nx + 1) / 2 * rect.width, cy = (1 - ny) / 2 * rect.height;
    listeners.get('pointermove')!({ clientX: cx, clientY: cy, pointerType: 'touch' } as unknown as Event);
    expect(hovered).toEqual([]);
    listeners.get('pointermove')!({ clientX: cx, clientY: cy, pointerType: 'mouse' } as unknown as Event);
    expect(hovered).toEqual([sq('e2')]);
    listeners.get('pointerleave')!({} as Event);
    expect(hovered).toEqual([sq('e2'), null]);
    (h as { isPhone: boolean }).isPhone = true;
    listeners.get('pointermove')!({ clientX: cx, clientY: cy, pointerType: 'mouse' } as unknown as Event);
    expect(hovered).toEqual([sq('e2'), null]);
    picker.dispose();
    expect(listeners.size).toBe(0);
  });

  it('uses renderer canvas rect when attached to a differently positioned container', () => {
    const { host: h, camera } = host();
    const canvasRect = { left: 10, top: 20, width: 960, height: 1020 };
    (h as { renderer: unknown }).renderer = { domElement: { getBoundingClientRect: () => canvasRect } };
    const picker = new PaperPicker(h);
    const [nx, ny] = groundNdc(camera, sq('e4'), false);
    const cx = canvasRect.left + (nx + 1) / 2 * canvasRect.width, cy = canvasRect.top + (1 - ny) / 2 * canvasRect.height;
    const listeners = new Map<string, EventListener>();
    const container = {
      addEventListener: (t: string, f: EventListener) => listeners.set(t, f),
      removeEventListener: (t: string) => listeners.delete(t),
      getBoundingClientRect: () => ({ left: 10, top: 88, width: 960, height: 960 }),
    } as unknown as HTMLElement;
    const picks: { sq: number | null; sameUp: boolean }[] = [];
    picker.listen((hit, up) => picks.push({ sq: hit.square, sameUp: up?.clientX === cx }), () => ({ selected: null }), container);
    const ev = { clientX: cx, clientY: cy, pointerType: 'mouse', isPrimary: true } as unknown as Event;
    listeners.get('pointerdown')!(ev); listeners.get('pointerup')!(ev);
    expect(picks).toEqual([{ sq: sq('e4'), sameUp: true }]);
    picker.dispose();
  });

  it('picks marked partner card and pin on touch tap while ignoring dragged touch', () => {
    const { host: h, camera, pieces } = host(false, [['b1', TILE_SIZE * 1.4], ['c1', TILE_SIZE * 1.4]]), picker = new PaperPicker(h);
    const c1 = pieces.get(sq('c1'))!;
    const pin = new THREE.Mesh(new THREE.CircleGeometry(0.4, 12), new THREE.MeshBasicMaterial());
    pin.position.set(0, c1.height + 0.45, 0.08); pin.userData.square = sq('c1'); c1.hingeGroup.add(pin);
    h.scene.updateMatrixWorld(true);
    const rect = { left: 0, top: 0, width: 390, height: 420 };
    const toClient = (nx: number, ny: number) => [rect.left + (nx + 1) / 2 * rect.width, rect.top + (1 - ny) / 2 * rect.height] as const;
    const [bx, by] = toClient(...cardNdc(camera, pieces.get(sq('b1'))!, 0.9));
    const [tx, ty] = toClient(...cardNdc(camera, c1, 0.9));
    const w = pin.getWorldPosition(new THREE.Vector3());
    const [px, py] = toClient(...toNdc(camera, w.x, w.y, w.z));
    const ctx: PickContext = { selected: null, marked: new Set([sq('b1'), sq('c1')]), pins: [pin] };
    expect(picker.tap({ clientX: bx, clientY: by, pointerType: 'touch' }, { clientX: bx + 2, clientY: by - 1, pointerType: 'touch' }, ctx, rect)?.square).toBe(sq('b1'));
    expect(picker.tap({ clientX: tx, clientY: ty, pointerType: 'touch' }, { clientX: tx, clientY: ty, pointerType: 'touch' }, { ...ctx, selected: sq('b1') }, rect)).toEqual({ square: sq('c1'), via: 'target' });
    expect(picker.tap({ clientX: px, clientY: py, pointerType: 'touch' }, { clientX: px, clientY: py, pointerType: 'touch' }, { ...ctx, selected: sq('b1') }, rect)).toEqual({ square: sq('c1'), via: 'pin' });
    expect(picker.tap({ clientX: tx, clientY: ty, pointerType: 'touch' }, { clientX: tx + 24, clientY: ty, pointerType: 'touch' }, { ...ctx, selected: sq('b1') }, rect)).toBeNull();
  });
});
