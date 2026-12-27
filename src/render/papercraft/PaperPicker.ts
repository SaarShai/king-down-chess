// Pointer to square on the papercraft board: one ray against the ground plane and the standee cards.
// A card's pick mesh is its whole frame, wider and taller than the figure. The card says where its figure is
// (figureGap), so the clear part of a tall card does not take the press of the piece that shows through it.
import * as THREE from 'three';
import { listenBoardPointer, pastTap, type PreparePieceDrag } from '../tap';
import { BOARD_Y, TILE_SIZE, squareToWorld, worldToSquare, type PaperPieceHandle, type PaperSceneHost } from './types';

type Press = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType'>;
type Pt = readonly [number, number];

/** What the board shows now; the rules below read it to choose between overlapping hits. */
export interface PickContext {
  /** The selected piece's square, or null. */
  selected: number | null;
  /** Squares with a move or capture mark. */
  marked?: ReadonlySet<number>;
  /** Where each mark sits (board x, z); a ground tap within `near` of it wins for that square. */
  anchors?: ReadonlyMap<number, Pt>;
  /** The drawn radius of each move dot (board units), by square: a tap on a dot wins over the selected piece's own card. */
  dotRadius?: ReadonlyMap<number, number>;
  /** The targets of the selected piece on the Pixel board, which draws its dots itself: each lies in the middle of its square. */
  targets?: readonly number[];
  /** Target pins on cards (userData.square). */
  pins?: readonly THREE.Object3D[];
}

export interface PickHit {
  square: number | null;
  /** What decided the square. */
  via: 'selected' | 'pin' | 'mark' | 'target' | 'piece' | 'ground' | 'none';
}

/** A ground tap this close to a mark (world units) counts as the mark. */
export const NEAR_MARK = TILE_SIZE * 0.45;
/** Under the selected piece's own card, a tap this close to the edge of a drawn move dot (world units) counts as the dot. */
export const DOT_MARGIN = TILE_SIZE * 0.06;
/** The Pixel board's dot with its margin (world units): a tap here counts as the target, also under the head of the selected piece. */
export const PIXEL_DOT = TILE_SIZE * 0.21;
/** A press this close beside a drawn figure (world units) still takes its piece: a fingertip beside a small head. */
export const NEAR_FIGURE = TILE_SIZE * 0.3;

export class PaperPicker {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_Y);
  private pointer?: ReturnType<typeof listenBoardPointer>;
  private offHover: (() => void) | null = null;

  constructor(private readonly host: PaperSceneHost & { pickBase?(ray: THREE.Raycaster): number | undefined }) {}

  private canvasRect(el: HTMLElement): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> {
    const canvas = this.host.renderer?.domElement;
    return typeof canvas?.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : el.getBoundingClientRect();
  }

  /** Pick at normalised device coords (-1..1, y up). */
  pickNdc(nx: number, ny: number, ctx: PickContext = { selected: null }): PickHit {
    const { camera, boardGroup, flipped } = this.host;
    camera.updateMatrixWorld();
    this.host.scene.updateMatrixWorld();
    this.ndc.set(nx, ny);
    this.ray.setFromCamera(this.ndc, camera);

    // ground: the board plane mesh, then the mathematical plane (both in board space)
    let groundPt: THREE.Vector3 | null = this.ray.intersectObject(this.host.boardPlane, true)[0]?.point.clone() ?? null;
    groundPt ??= this.ray.ray.intersectPlane(this.ground.clone().applyMatrix4(boardGroup.matrixWorld), new THREE.Vector3());
    const local = groundPt ? boardGroup.worldToLocal(groundPt.clone()) : null;
    const groundSq = local ? worldToSquare(local.x, local.z, flipped) : null;

    // cards: frontmost visible first (the raycaster sorts by distance); ignore dying/off-board cards
    // a card that lies flat (the start-of-game pop-up) covers the square next to its own: the ground decides there
    const pieces = [...this.host.allPieces()].filter(p => p.square >= 0 && p.square < 64 && visible(p.cardMesh) && (p.hingeP ?? 1) >= 0.5);
    const byMesh = new Map<THREE.Object3D, PaperPieceHandle>();
    for (const p of pieces) p.cardMesh.traverse(o => byMesh.set(o, p));
    const cardHits = this.ray.intersectObjects(pieces.map(p => p.cardMesh), true);
    // `cards`: each frame under the ray. `solid`: those with the figure under it. `near`: the figure closest beside it.
    const cards: PaperPieceHandle[] = [], solid: PaperPieceHandle[] = [];
    let near: PaperPieceHandle | null = null, nearGap = Infinity;
    for (const h of cardHits) {
      const p = byMesh.get(h.object);
      if (!p || cards.includes(p)) continue;
      cards.push(p);
      const gap = h.uv && p.figureGap ? p.figureGap(h.uv, NEAR_FIGURE) : 0;
      if (gap === 0) solid.push(p);
      else if (gap < nearGap) { near = p; nearGap = gap; }
    }

    const sel = ctx.selected, marked = ctx.marked ?? new Set<number>();
    const onSelected = sel != null && cards.some(p => p.square === sel);
    if (sel != null) {
      // 1. a target pin, then a ground mark near where it sits. Under the selected card only a tap on a drawn move
      //    dot counts as the mark.
      const pins = (ctx.pins ?? []).filter(visible);
      const pin = pins.length ? this.ray.intersectObjects([...pins], true)[0] : undefined;
      if (pin) { const sq = squareOf(pin.object); if (sq != null) return { square: sq, via: 'pin' }; }
      if (groundSq != null && marked.has(groundSq) && local) {
        const a = ctx.anchors?.get(groundSq), far = a ? Math.hypot(local.x - a[0], local.z - a[1]) : 0;
        const dot = ctx.dotRadius?.get(groundSq);
        if (onSelected ? a != null && dot != null && far <= dot + DOT_MARGIN : far <= NEAR_MARK) return { square: groundSq, via: 'mark' };
      }
    }
    if (onSelected && groundSq != null && local && ctx.targets?.includes(groundSq)) {
      const middle = squareToWorld(groundSq, flipped);
      if (Math.hypot(local.x - middle.x, local.z - middle.z) <= PIXEL_DOT) return { square: groundSq, via: 'mark' };
    }
    const base = this.host.pickBase?.(this.ray);
    if (base != null) return { square: base, via: base === sel ? 'selected' : marked.has(base) ? 'target' : 'piece' };
    if (sel != null) {
      // 2. the selected piece's body: its own square (the caller deselects). Another figure that shows through the
      //    clear part of the selected card is not that body: rules 3 and 4 take it.
      if (onSelected && (!solid.length || solid.some(p => p.square === sel))) return { square: sel, via: 'selected' };
      // 3. a marked target's card body: its figure, or its frame where no other figure is under the pointer
      const target = cards.find(p => marked.has(p.square) && (!solid.length || solid.includes(p)));
      if (target) return { square: target.square, via: 'target' };
    }
    // 4. a piece's figure selects it, even where its head stands over the square behind: the nearest figure under
    //    the pointer, else the figure closest beside it. The clear part of a frame alone takes nothing.
    const piece = solid[0] ?? near;
    if (piece) return { square: piece.square, via: 'piece' };
    // 5. the ground
    return groundSq != null ? { square: groundSq, via: 'ground' } : { square: null, via: 'none' };
  }

  /** Pick at client (CSS px) coords; rect defaults to the renderer's canvas. */
  pickClient(clientX: number, clientY: number, ctx?: PickContext, rect?: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): PickHit {
    const r = rect ?? this.host.renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height || clientX < r.left || clientX >= r.left + r.width || clientY < r.top || clientY >= r.top + r.height) return { square: null, via: 'none' };
    return this.pickNdc(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1, ctx);
  }

  /** A press and its release: the pick, or null when the pointer moved far enough to be a drag. */
  tap(down: Press, up: Press, ctx?: PickContext, rect?: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): PickHit | null {
    return pastTap(down, up) ? null : this.pickClient(up.clientX, up.clientY, ctx, rect);
  }

  /** Listen for taps and optional piece drags on the overlay or canvas. */
  listen(onPick: (hit: PickHit, up?: PointerEvent, down?: PointerEvent) => void, context: () => PickContext, el: HTMLElement = this.host.renderer.domElement, prepare?: PreparePieceDrag): void {
    this.pointer?.dispose();
    const pick = (event: PointerEvent) => this.pickClient(event.clientX, event.clientY, context(), this.canvasRect(el));
    this.pointer = listenBoardPointer(el, {
      prepare, pick: event => pick(event).square,
      pickStart(event) {
        const hit = pick(event);
        return hit.via === 'pin' || hit.via === 'mark' || hit.via === 'target' ? null : hit.square;
      },
      tap: (up, down) => onPick(pick(up), up, down),
    });
  }
  /** setPosition calls this: the end of a move can land inside a tap, and that tap must still act. */
  cancelDrag(): void { this.pointer?.endDrag(); }

  /** Listen for desktop pointer hover on an element (touch and phone viewports are ignored). dispose() removes the listeners. */
  listenHover(onHover: (hit: PickHit) => void, context: () => PickContext, el: HTMLElement = this.host.renderer.domElement): void {
    this.offHover?.();
    const leave = () => onHover({ square: null, via: 'none' });
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || this.host.isPhone || this.pointer?.pressed()) return;
      onHover(this.pickClient(e.clientX, e.clientY, context(), this.canvasRect(el)));
    };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerleave', leave); el.addEventListener('pointercancel', leave);
    this.offHover = () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', leave); el.removeEventListener('pointercancel', leave); };
  }

  dispose(): void { this.pointer?.dispose(); this.pointer = undefined; this.offHover?.(); this.offHover = null; }
}

function visible(o: THREE.Object3D): boolean {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
  return true;
}
function squareOf(o: THREE.Object3D): number | null {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (typeof n.userData.square === 'number') return n.userData.square;
  return null;
}
