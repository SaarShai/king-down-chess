import * as THREE from 'three';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAIN as C, type PlainMarks } from '../plain-marks';
import { DIE_CUT, maskGap, type PickMask } from './AnimatedPaperPiece';
import { PaperMarks } from './PaperMarks';
import { PaperPicker, type PickContext } from './PaperPicker';
import { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';
import { DARK_ROOK_CASES } from './pick-fixtures.mjs';
import { FEEL_PORT } from './feel-mix';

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

  describe('a selected tall piece standing over the square behind it', () => {
    const covers = (camera: THREE.Camera, card: THREE.Object3D, w: THREE.Vector3) =>
      new THREE.Raycaster(camera.position, w.clone().sub(camera.position).normalize()).intersectObject(card).length > 0;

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

  describe('the move dot of the square in front of the selected piece', () => {
    // In the game a card's pick mesh is its whole frame canvas: wider and taller than the painted figure, and leaned
    // back to face the camera. So the selected card stands over the dot of the next square, also where the dot
    // shows beside the figure's head. Frame heights in tiles, chosen so that the frame hides the same part of the
    // next square as in the smoke-01 playtest repro (1280x800): [when the marks are planned, when the tap comes].
    // The Pawn's frame is larger when it is selected: its dot is planned clear of the smaller frame, close to the
    // middle of the square.
    const LEAN = THREE.MathUtils.degToRad(56), WIDE = 0.9;
    const CASES = [['King', 'e1', 'e2', 1.48, 1.48], ['Guard', 'b1', 'b2', 1.24, 1.24], ['Pawn', 'e4', 'e5', 0.76, 1.12]] as const;
    const createCanvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }) as unknown as HTMLCanvasElement;
    const dotRing = (name: string) => ({ square: sq(name), color: C.move, role: 'target' as const, shape: 'dot' as const });
    const setup = (from: string, planned: number, tapped: number, rings: PlainMarks['rings'], isPhone = false) => {
      const s = host(false), card = s.add(sq(from), TILE_SIZE * tapped);
      (s.host as { isPhone: boolean }).isPhone = isPhone;
      const frame = (h: number) => {
        card.cardMesh.geometry = new THREE.PlaneGeometry(TILE_SIZE * WIDE, TILE_SIZE * h).translate(0, TILE_SIZE * h / 2, 0);
        s.host.scene.updateMatrixWorld(true);
      };
      card.hingeGroup.rotation.x = -LEAN;
      frame(planned);
      const marks = new PaperMarks(s.host, { createCanvas });
      marks.setMarks({ rings: [{ square: sq(from), color: C.actor, role: 'actor' }, ...rings], paths: [], steps: [] });
      frame(tapped);
      // the context that PapercraftView gives the picker
      const ctx: PickContext = { selected: sq(from), marked: marks.markedSquares, anchors: marks.anchors, dotRadius: marks.dotRadius, pins: marks.pins };
      const picker = new PaperPicker(s.host);
      const covers = (w3: THREE.Vector3) => new THREE.Raycaster(s.camera.position, w3.clone().sub(s.camera.position).normalize()).intersectObject(card.cardMesh).length > 0;
      /** Pick at a ground point (board x, z): whether the selected card stands over it, the pick, and the pick with no selection. */
      const tapGround = (x: number, z: number) => {
        const [nx, ny] = toNdc(s.camera, x, BOARD_Y, z);
        return { covered: covers(new THREE.Vector3(x, BOARD_Y, z)), hit: picker.pickNdc(nx, ny, ctx), free: picker.pickNdc(nx, ny, { selected: null }) };
      };
      /** Pick at a point of the card face: u across (-0.5..0.5 of the width), v up (0..1 of the height). */
      const tapCard = (u: number, v: number) => {
        const p = card.cardMesh.localToWorld(new THREE.Vector3(u * TILE_SIZE * WIDE, v * TILE_SIZE * tapped, 0)), [nx, ny] = toNdc(s.camera, p.x, p.y, p.z);
        return picker.pickNdc(nx, ny, ctx);
      };
      return { ...s, card, marks, ctx, picker, covers, tapGround, tapCard, plan: marks.currentPlan! };
    };

    for (const [name, from, to, planned, tapped] of CASES) {
      it(`a tap on the drawn dot in front of the selected ${name} makes the move (${from} to ${to})`, () => {
        const { plan, tapGround } = setup(from, planned, tapped, [dotRing(to)]), dot = plan.dots[0];
        expect(dot.nudged).toBe(true);                               // the card hides the middle of the square: the dot sits to the side
        // the dot's centre: the selected card stands over it, and with no selection the same tap selects the piece
        const centre = tapGround(dot.x, dot.z);
        expect(centre).toEqual({ covered: true, hit: { square: sq(to), via: 'mark' }, free: { square: sq(from), via: 'piece' } });
        // points most of the way to the dot's edge
        const k = dot.r * 0.8;
        for (const [dx, dz] of [[k, 0], [-k, 0], [0, k]]) expect(tapGround(dot.x + dx, dot.z + dz).hit, `${dx} ${dz}`).toEqual({ square: sq(to), via: 'mark' });
        expect(tapGround(dot.x - k, dot.z).covered).toBe(true);
      });

      it(`a tap on the body of the selected ${name}, off the dot, still deselects`, () => {
        const { tapCard, tapGround, plan } = setup(from, planned, tapped, [dotRing(to)]), dot = plan.dots[0];
        // up the middle of the figure (feet to head), and the sides of the frame
        for (const [u, v] of [[0, 0.1], [0, 0.3], [0, 0.5], [0, 0.6], [0, 0.7], [0, 0.8], [0, 0.9], [-0.3, 0.7], [-0.3, 0.9], [0.3, 0.2]]) {
          expect(tapCard(u, v), `u ${u} v ${v}`).toEqual({ square: sq(from), via: 'selected' });
        }
        // the middle of the file, level with the dot: the figure's head stands there when the dot sits beside it
        const head = tapGround(squareToWorld(sq(to), false).x, dot.z);
        expect(head.covered).toBe(true);
        expect(head.hit).toEqual({ square: sq(from), via: 'selected' });
      });
    }

    it('on the Pixel board a tap on the dot over the head of the raised King makes the move', () => {
      const s = setup('e1', 1.8, 1.8, []), middle = squareToWorld(sq('e2'), false), tapAt = (dz: number, targets?: number[]) => s.picker.pickNdc(...toNdc(s.camera, middle.x, BOARD_Y, middle.z + dz), { selected: sq('e1'), targets });
      for (const dz of [0, TILE_SIZE * 0.1, TILE_SIZE * 0.2]) expect(tapAt(dz, [sq('e2')]), `${dz}`).toEqual({ square: sq('e2'), via: 'mark' });
      // Lower on the head, or where he cannot go, he is put down as before.
      expect(tapAt(TILE_SIZE * 0.3, [sq('e2')])).toEqual({ square: sq('e1'), via: 'selected' }); expect(tapAt(0, [])).toEqual({ square: sq('e1'), via: 'selected' });
    });

    it('on a phone the dot is drawn larger, and its tap area grows with it', () => {
      const desk = setup('e1', 1.48, 1.48, [dotRing('e2')]), phone = setup('e1', 1.48, 1.48, [dotRing('e2')], true);
      const d = desk.plan.dots[0], p = phone.plan.dots[0], reach = p.r * 1.25;
      expect(p.r).toBeGreaterThan(d.r);
      expect(desk.tapGround(d.x, d.z + reach)).toMatchObject({ covered: true, hit: { square: sq('e1'), via: 'selected' } });
      expect(phone.tapGround(p.x, p.z + reach)).toMatchObject({ covered: true, hit: { square: sq('e2'), via: 'mark' } });
    });

    it('a mark that is not a move dot does not take a tap from the selected body', () => {
      // a plain ring (a last-move or hint mark) and a capture ring on the square in front: the body deselects, as before
      for (const ring of [{ square: sq('e2'), color: C.friend, role: 'landing' as const }, { square: sq('e2'), color: C.enemy, role: 'target' as const, shape: 'capture' as const }]) {
        const { marks, tapGround } = setup('e1', 1.48, 1.48, [ring]), [ax, az] = marks.anchors.get(sq('e2'))!;
        expect(tapGround(ax, az)).toMatchObject({ covered: true, hit: { square: sq('e1'), via: 'selected' } });
      }
    });

    it('the ground of the next square that shows past the selected card takes the tap, near the dot or not', () => {
      const { tapGround, plan } = setup('b1', 1.24, 1.24, [dotRing('b2')]), c = squareToWorld(sq('b2'), false), dot = plan.dots[0];
      const x = c.x - TILE_SIZE * 0.3, z = c.z - TILE_SIZE * 0.45, t = tapGround(x, z);
      expect(Math.hypot(x - dot.x, z - dot.z)).toBeGreaterThan(dot.r * 2);
      expect(t.covered).toBe(false);
      expect(t.hit.square).toBe(sq('b2'));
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

  it('keeps taps and sends a drag to the picked destination, or cancels outside the canvas', () => {
    const { host: h, camera } = host(false, []), picker = new PaperPicker(h);
    const rect = { left: 0, top: 0, width: 700, height: 700 };
    const listeners = new Map<string, EventListener>();
    const el = { addEventListener: (name: string, fn: EventListener) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name), getBoundingClientRect: () => rect } as unknown as HTMLElement;
    const point = (square: string) => {
      const [x, y] = groundNdc(camera, sq(square), false);
      return { clientX: (x + 1) * rect.width / 2, clientY: (1 - y) * rect.height / 2 };
    };
    const fire = (name: string, at: { clientX: number; clientY: number }) =>
      listeners.get(name)!({ ...at, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 } as unknown as Event);
    const hits: (number | null)[] = [], drops: (number | null)[] = [];
    picker.listen(hit => hits.push(hit.square), () => ({ selected: null }), el,
      from => from === sq('e2') ? { start: () => true, move() {}, finish: to => drops.push(to) } : undefined);
    fire('pointerdown', point('e2')); fire('pointerup', point('e2'));
    fire('pointerdown', point('e4')); fire('pointerup', point('e4'));
    expect(hits).toEqual([sq('e2'), sq('e4')]);
    fire('pointerdown', point('e2')); fire('pointermove', point('e4')); fire('pointerup', point('e4'));
    fire('pointerdown', point('e2')); fire('pointerup', { clientX: 701, clientY: 500 });
    expect(drops).toEqual([sq('e4'), null]);
    expect(hits).toHaveLength(2);
    picker.dispose();
  });

  it('a new position between press and release keeps the tap; it still ends a running drag', () => {
    // setPosition calls cancelDrag: the end of the opponent's move can land inside a tap (CI run 51480504542).
    const { host: h, camera } = host(false, []), picker = new PaperPicker(h);
    const rect = { left: 0, top: 0, width: 700, height: 700 };
    const listeners = new Map<string, EventListener>();
    const el = { addEventListener: (name: string, fn: EventListener) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name), getBoundingClientRect: () => rect } as unknown as HTMLElement;
    const point = (square: string) => {
      const [x, y] = groundNdc(camera, sq(square), false);
      return { clientX: (x + 1) * rect.width / 2, clientY: (1 - y) * rect.height / 2 };
    };
    const hits: (number | null)[] = [], drops: (number | null)[] = [], starts: number[] = [];
    for (const pointerType of ['mouse', 'touch']) {
      const fire = (name: string, at: { clientX: number; clientY: number }) =>
        listeners.get(name)!({ ...at, pointerId: 1, pointerType, isPrimary: true, button: 0, buttons: 1 } as unknown as Event);
      hits.length = drops.length = starts.length = 0;
      picker.listen(hit => hits.push(hit.square), () => ({ selected: null }), el,
        from => ({ start: () => { starts.push(from); return true; }, move() {}, finish: to => drops.push(to) }));
      fire('pointerdown', point('e2')); picker.cancelDrag(); fire('pointerup', point('e2'));
      expect(hits).toEqual([sq('e2')]);
      // The drag prepared on the old position does not start after the new one.
      fire('pointerdown', point('e2')); picker.cancelDrag(); fire('pointermove', point('e4')); fire('pointerup', point('e4'));
      expect(starts).toEqual([]);
      fire('pointerdown', point('e2')); fire('pointermove', point('e4')); picker.cancelDrag(); fire('pointerup', point('e4'));
      expect(drops).toEqual([null]);
      expect(hits).toEqual([sq('e2')]);
    }
    picker.dispose();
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

  describe('a card says where its figure is on its frame (figureGap)', () => {
    // A tall card on e1 stands over the foot of the pawn on e2. The test cards are plain planes; figureGap tells the
    // picker that a point of the frame is clear (Infinity), beside the figure (a gap) or on it (0).
    const covers = (camera: THREE.Camera, card: THREE.Object3D, w: THREE.Vector3) =>
      new THREE.Raycaster(camera.position, w.clone().sub(camera.position).normalize()).intersectObject(card).length > 0;
    const setup = () => {
      const s = host(false, [['e1', TILE_SIZE * 2.4], ['e2', TILE_SIZE]]), tall = s.pieces.get(sq('e1'))!, pawn = s.pieces.get(sq('e2'))!;
      const at = new THREE.Vector3(pawn.root.position.x, pawn.height * 0.1, pawn.root.position.z);
      expect(covers(s.camera, tall.cardMesh, at)).toBe(true);
      const gap = (card: PaperPieceHandle, value: number) => { (card as { figureGap?: PaperPieceHandle['figureGap'] }).figureGap = () => value; };
      return { ...s, tall, pawn, gap, point: toNdc(s.camera, at.x, at.y, at.z), picker: new PaperPicker(s.host) };
    };

    it('the clear frame of a tall card in front does not take the press of the pawn behind it', () => {
      const { picker, tall, gap, point: [nx, ny] } = setup();
      expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('e1'), via: 'piece' });      // a card with no figureGap is all figure
      gap(tall, Infinity);
      expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('e2'), via: 'piece' });
      gap(tall, TILE_SIZE * 0.1);                                                       // beside the tall figure, on the pawn
      expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('e2'), via: 'piece' });
    });

    it('with the tall piece selected, a press on the pawn through its clear frame takes the pawn', () => {
      const { picker, tall, gap, point: [nx, ny] } = setup(), ctx: PickContext = { selected: sq('e1') };
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e1'), via: 'selected' });
      gap(tall, Infinity);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e2'), via: 'piece' });
    });

    it('a marked target takes a press on its clear frame only where no other figure is under the pointer', () => {
      const { picker, tall, pawn, gap, point: [nx, ny] } = setup(), ctx: PickContext = { selected: sq('a8'), marked: new Set([sq('e1')]) };
      gap(tall, Infinity);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e2'), via: 'piece' });
      gap(pawn, Infinity);
      expect(picker.pickNdc(nx, ny, ctx)).toEqual({ square: sq('e1'), via: 'target' });
    });

    it('beside figures only, the closest figure takes the press; on clear frames alone, the ground does', () => {
      const { picker, tall, pawn, gap, point: [nx, ny] } = setup();
      gap(tall, TILE_SIZE * 0.2); gap(pawn, TILE_SIZE * 0.1);
      expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('e2'), via: 'piece' });
      gap(pawn, TILE_SIZE * 0.25);
      expect(picker.pickNdc(nx, ny)).toEqual({ square: sq('e1'), via: 'piece' });
      gap(tall, Infinity); gap(pawn, Infinity);
      expect(picker.pickNdc(nx, ny).via).toBe('ground');
    });
  });

  describe('Dark at the bottom, a stone Rook in front of a pawn (pick-fixtures.mjs)', () => {
    // The browser check's forced board. The Rook's card is taller than its figure: the figure ends at FIGURE_TOP of the
    // card, and the pawn behind shows above it. A selected card lifts (setLift, LIFT as the live board): its figure then
    // covers a part of the pawn that showed at rest. A press there is on the selected figure, so it deselects; the part
    // of the pawn that still shows takes the press. So a press point that a check takes at rest is stale once the Rook
    // lifts. The camera is lower than in the other tests (35 degrees), so that the pawn shows above the figure.
    const FIGURE_TOP = 0.8, LIFT = FEEL_PORT.tellLift;
    // The real figure: the alpha of the stone Rook's rest still, read through maskGap as the live figureGap reads it
    // (die-cut rim DIE_CUT of the figure's height, at least 2 texels). Its figure reaches about uv.y 0.986, so the card
    // is lower here: the top of its figure stands where the stub's figure top stands.
    let real: PickMask;
    beforeAll(async () => {
      const { data, info } = await sharp(fileURLToPath(new URL('../../../public/ui/pieces/rook-b.webp', import.meta.url))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const a = new Uint8ClampedArray(info.width * info.height);
      for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3];
      real = { w: info.width, h: info.height, a };
    });
    const stub = (_card: PaperPieceHandle): PaperPieceHandle['figureGap'] => uv => (uv.y <= FIGURE_TOP ? 0 : Infinity);
    const alpha = (card: PaperPieceHandle): PaperPieceHandle['figureGap'] => (uv, reach) => {
      const unit = card.width * card.cardMesh.scale.x / real.w, rim = Math.max(2, DIE_CUT * real.h);
      return maskGap(real, uv.x * real.w, (1 - uv.y) * real.h, reach / unit, rim) * unit;
    };
    for (const [label, rookHeight, gapOf] of [['a stub figure', TILE_SIZE * 1.6, stub], ['the rook-b.webp alpha', TILE_SIZE * 1.3, alpha]] as const)
    for (const { pawn: p, front: f } of DARK_ROOK_CASES) {
      it(`with the Rook on ${'abcdefgh'[f % 8]}8 selected and lifted (${label}), a pawn point that showed at rest is the Rook's; the pawn above it stays the pawn's`, () => {
        const { host: h, camera, add } = host(true), picker = new PaperPicker(h), pitch = THREE.MathUtils.degToRad(35);
        camera.position.set(0, 42 * Math.sin(pitch), 42 * Math.cos(pitch)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
        const rook = add(f, rookHeight), pawn = add(p, TILE_SIZE * 1.3);
        rook.cardMesh.scale.x = 2.2;                                  // the stone Rook's card is wide (3.65 units live)
        (rook as { figureGap?: PaperPieceHandle['figureGap'] }).figureGap = gapOf(rook);
        (pawn as { figureGap?: PaperPieceHandle['figureGap'] }).figureGap = () => 0;
        h.scene.updateMatrixWorld(true);
        // Points on the pawn's middle line, by height: the Rook's figure hides the pawn's foot, and the lowest point
        // that shows at rest is just above the figure.
        const line = (k: number) => toNdc(camera, pawn.root.position.x, pawn.height * k, pawn.root.position.z);
        let k = 0.01;
        while (k < 1 && picker.pickNdc(...line(k)).square !== p) k += 0.01;
        expect(k).toBeGreaterThan(0.05);
        expect(k).toBeLessThan(0.6);
        const low = line(k + 0.01), high = line(k + 0.3), selected: PickContext = { selected: f };
        expect(picker.pickNdc(...low)).toEqual({ square: p, via: 'piece' });
        expect(picker.pickNdc(...low, selected)).toEqual({ square: p, via: 'piece' });
        expect(picker.pickNdc(...high, selected)).toEqual({ square: p, via: 'piece' });
        // The Rook lifts: its figure now stands over the low point, not over the high one.
        rook.root.position.y += LIFT; h.scene.updateMatrixWorld(true);
        expect(picker.pickNdc(...low, selected)).toEqual({ square: f, via: 'selected' });
        expect(picker.pickNdc(...low)).toEqual({ square: f, via: 'piece' });
        expect(picker.pickNdc(...high, selected)).toEqual({ square: p, via: 'piece' });
      });
    }
  });
});
