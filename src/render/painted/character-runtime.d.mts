export const FACINGS: string[];
export const DECODED_BUDGET: number;
export function connected(): boolean;
export interface RuntimeFrame { url: string; sourceSha256?: string; timeMs: number; visibleIntervalMs?: [number, number]; endMs?: number }
export interface RuntimeBank { id: string; character: string; army: string; kind: string; from: string; to: string; facing: string; durationMs: number; strideSquares?: number; nearest?: boolean; frames: RuntimeFrame[]; pivot: [number, number]; canvasSize: [number, number]; bodyHeightPx: number; registrationHeightPx: number; boardScale?: number; contactMs?: number; contactCorrection?: [number, number, number]; effectAnchors?: { id: string; timeMs: number; point: [number, number] }[] }
export function figureHeight(character: string): number;
export function bankScale(bank: { character: string; boardScale?: number | null; registrationHeightPx: number }): number;
export function restBankOf(banks: RuntimeBank[]): RuntimeBank | null;
export function measuredScale(character: string): number;
export function walkStride(bank: { character: string; strideSquares?: number }): number;
export function facingOf(dx: number, dy: number): string;
export function frameAt(bank: RuntimeBank, time: number): RuntimeFrame;
export function thinTurn(bank: RuntimeBank): RuntimeBank;
export function turnRoute(banks: RuntimeBank[], from: string, to: string): { bank: RuntimeBank; reverse: boolean }[] | null;
export function prefetchCharacterIndex(fetcher?: typeof fetch): void;
export function createCharacterRuntime(options?: { url?: string; wake?: () => void; fetcher?: typeof fetch; image?: () => HTMLImageElement; drawnEffects?: string[]; lateEffects?: string[] }): {
 ready(): Promise<void>;
 readonly stats: { bytes: number; peakBytes: number; framesLoaded: number; active: number; queued: number; manifestReady: boolean; manifestLoading: boolean; manifestPending: boolean };
 has(character: string, army: string): boolean;
 /** The loaded package has no body for this figure (not while its part is in transfer). */
 lacks(character: string, army: string): boolean;
 /** The loaded banks of one figure (empty until its part loads: warm). */
 banks(character: string, army: string): RuntimeBank[];
 smoke(): { tick(dt: number, anchor: number[], scale?: number): void; draw(ctx: CanvasRenderingContext2D): void } | null;
 warm(character: string, army: string, full?: boolean): Promise<void>;
 prefetchMoves(character: string, army: string, directions: string[], captures?: string[]): Promise<void>;
 releaseMovePrefetch(): void;
 reserveIdle(character: string, army: string): Promise<boolean>;
 releaseIdle(): void;
 idleExit(character: string, army: string, body: { bank: string; url: string }): ((fraction: number) => { url: string } | null) | null;
 idleDuration(character: string, army: string): number;
 rest(character: string, army: string, time?: number, active?: boolean): unknown;
 prepare(character: string, army: string, direction: string, capture: boolean, oneSquare?: boolean, signal?: AbortSignal, bites?: string[] | null): Promise<unknown>;
 action(prepared: unknown, time: number, duration: number, contact: number, boundary?: 'start' | 'end' | 'turn-end'): unknown;
 dispose(): void;
};

export function bankPointToWorld(body: { scale: number; pivot: number[] }, foot: { x: number; y: number }, point: number[], scale?: number): { x: number; y: number };
export function anchorAt(bank: RuntimeBank, id: string, time: number): number[] | null;

export function reverseRoute(route: { bank: RuntimeBank; reverse: boolean }[]): { bank: RuntimeBank; reverse: boolean }[];

export function idleBankAt(clips: RuntimeBank[], turns: RuntimeBank[], restFacing: string, time: number): { bank: RuntimeBank; time: number; reverse: boolean } | null;
