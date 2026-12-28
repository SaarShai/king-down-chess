export function livingPlace(pen: Pick<OffscreenCanvasRenderingContext2D, 'putImageData'>, doc: unknown, read: (file: string) => Promise<ImageData>): Promise<{ draw(ms: number): boolean }>;
