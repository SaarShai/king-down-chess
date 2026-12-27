export function skyPlace(pen: OffscreenCanvasRenderingContext2D, spec: unknown, read: (file: string) => Promise<ImageData>): Promise<{ draw(ms: number): void }>;
