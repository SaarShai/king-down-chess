export type Point2D = [number, number];

export interface BBox2D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
}

export interface PaperSheetOptions {
  size?: number;
  color?: string;
  seed?: number;
  fibres?: number;
  mottle?: number;
  grain?: number;
  tooth?: number;
  inclusions?: number;
  direction?: number;
}

export interface RoughenOptions {
  amp?: number | null;
  step?: number | null;
  period?: number;
  tear?: number;
  keepBase?: boolean;
}

export interface PrintLayerOptions {
  shadow?: number;
  lip?: number;
  shade?: number;
  rim?: number;
  felt?: number;
  depth?: number;
  alpha?: number;
  light?: [number, number];
  shadowColor?: string | null;
  lipColor?: string | null;
  shadeColor?: string | null;
  rimColor?: string | null;
}

export interface PaperPrinter {
  g: CanvasRenderingContext2D;
  r: () => number;
  box: BBox2D;
  px: number;
  pts: readonly Point2D[];
  U: number;
  glowCanvas?: HTMLCanvasElement;
  clip(): void;
  unclip(): void;
  fill(color: string): void;
  gradient(c0: string, c1: string, angle?: number): void;
  innerShade(color: string, opts?: { dx?: number; dy?: number; blurPx?: number; alpha?: number }): void;
  marks(kind: string, opts?: Record<string, any>): void;
  draw(fn: (g: CanvasRenderingContext2D, P: PaperPrinter) => void): void;
  layer(shape: Path2D | readonly Point2D[] | ((g: CanvasRenderingContext2D, P: PaperPrinter) => void), color?: string, opts?: PrintLayerOptions): void;
  parts(fn: (g: CanvasRenderingContext2D, ink: (color: string, how?: 'layer' | 'print') => string) => void, opts?: PrintLayerOptions): void;
  felt(amount?: number): void;
  glow(fn: (g: CanvasRenderingContext2D, P: PaperPrinter) => void): void;
  rim(opts?: {
    width?: number;
    color?: string;
    dark?: string;
    darkWidth?: number | null;
    light?: [number, number];
    wobble?: number;
    alpha?: number;
    skip?: ((x0: number, y0: number, x1: number, y1: number) => boolean) | null;
  }): void;
  outline(color: string, opts?: { widthPx?: number; misregPx?: [number, number]; alpha?: number }): void;
  paper(sh?: HTMLCanvasElement | OffscreenCanvas | null, strength?: number): void;
}

export interface PrintCardOptions {
  pxPerUnit?: number;
  scale?: number;
  sheet?: HTMLCanvasElement | OffscreenCanvas | null;
  seed?: number;
  paint?: ((P: PaperPrinter) => void) | null;
  maxPx?: number;
  bleed?: string | null;
  tooth?: number;
  effects?: number;
  holes?: readonly Point2D[][] | null;
}

export function rng(seed?: number): () => number;
export function toRGB(hex: string): [number, number, number];
export function toHex(rgb: number | readonly number[], g?: number, b?: number): string;
export function mix(a: string, b: string, t: number): string;
export function shade(c: string, k: number): string;
export function rgba(c: string, a: number): string;
export function tileNoise(size: number, cells: number, r: () => number): Float32Array;
export function paperSheet(opts?: PaperSheetOptions): HTMLCanvasElement;
export function normalMap(sheet: HTMLCanvasElement | OffscreenCanvas, strength?: number): HTMLCanvasElement;
export function bbox(pts: readonly Point2D[]): BBox2D;

export function fromDrawing(
  draw: (g: CanvasRenderingContext2D) => void,
  opts?: { w?: number; h?: number; res?: number; simplify?: number; name?: string },
): Point2D[];

export const shape: {
  fromDrawing: typeof fromDrawing;
  rect(w: number, h: number): Point2D[];
  mound(r: () => number, opts?: { w?: number; h?: number; lobes?: number; depth?: number; n?: number }): Point2D[];
  radial(
    r: () => number,
    opts?: {
      cx?: number;
      cy?: number;
      rx?: number;
      ry?: number;
      lobes?: number;
      depth?: number;
      spiky?: boolean;
      wobble?: number;
      n?: number;
      stalk?: { w: number; base: number } | null;
    },
  ): Point2D[];
  hill(r: () => number, opts?: { w?: number; h?: number; bumps?: number; n?: number }): Point2D[];
  waves(r: () => number, opts?: { w?: number; h?: number; crests?: number; n?: number }): Point2D[];
  ngon(n?: number, r?: number, opts?: { phase?: number }): Point2D[];
  roundedRect(w: number, h: number, r?: number, segs?: number): Point2D[];
  cloud(rOrOpts?: (() => number) | number | { w?: number; h?: number; puffs?: number; n?: number }, opts?: { w?: number; h?: number; puffs?: number; n?: number }): Point2D[];
};

export function validateOutline(pts: readonly Point2D[]): {
  ok: boolean;
  area: number;
  selfIntersections: number;
  issues: string[];
};

export function roughen(pts: readonly Point2D[], r: () => number, opts?: RoughenOptions): Point2D[];
export function tracePath(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, pts: readonly Point2D[]): void;
export function neutralTooth(size?: number, seed?: number): HTMLCanvasElement;
export function onPrint(fn: ((ms: number, widthPx: number, heightPx: number) => void) | null): void;
export function printCard(pts: readonly Point2D[], opts?: PrintCardOptions): {
  canvas: HTMLCanvasElement;
  box: BBox2D;
  pxPerUnit: number;
  mean: string;
  glow: HTMLCanvasElement | null;
};

export function fillLeaf(g: CanvasRenderingContext2D, x: number, y: number, L: number, a: number, wf?: number): void;
export function fillLimb(g: CanvasRenderingContext2D, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w0: number, w1: number, n?: number): void;
export function limbPoint(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, t: number): Point2D;
export function spanAt(pts: readonly Point2D[], y: number): [number, number] | null;
export function accentsFor(base: string): [string, string];
export function tierTips(pts: readonly Point2D[], box: BBox2D, n?: number): [number, number][];

export const motif: {
  sprig(g: CanvasRenderingContext2D, x: number, y: number, len: number, ang: number, color: string, r: () => number): void;
  berries(g: CanvasRenderingContext2D, x: number, y: number, rad: number, color: string, r: () => number): void;
  flower(g: CanvasRenderingContext2D, x: number, y: number, rad: number, petal: string, centre: string): void;
};

export function scallopTiles(P: PaperPrinter, region: BBox2D, opts?: { color?: string; rows?: number }): void;
export function drawnPiece(
  draw: (g: CanvasRenderingContext2D, ink: (color: string, how?: 'layer' | 'print') => string) => void,
  opts?: { w?: number; h?: number; res?: number; simplify?: number; finish?: boolean; layered?: boolean; layer?: PrintLayerOptions; name?: string },
): [Point2D[], (P: PaperPrinter) => void];
export function pathLine(ctrl: readonly Point2D[], opts?: { step?: number }): { pts: Point2D[]; dist: (x: number, z: number) => number };

export const draw2: {
  ell(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot?: number): void;
  rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rr?: number): void;
  poly(g: CanvasRenderingContext2D, pts: readonly Point2D[]): void;
};

export function drawDeck2D(g: CanvasRenderingContext2D, proj: (x: number, y: number, z: number) => Point2D, opts?: Record<string, any>): void;
export function drawSurface2D(g: CanvasRenderingContext2D, proj: (x: number, y: number, z: number) => Point2D, opts?: Record<string, any>): void;
export function deckShadow2D(g: CanvasRenderingContext2D, proj: (x: number, y: number, z: number) => Point2D, opts?: Record<string, any>): void;
