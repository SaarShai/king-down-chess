export function wildPlace(pen: OffscreenCanvasRenderingContext2D, score: unknown, read: (file: string) => Promise<ImageData>): Promise<{ draw(ms: number): void; gust(ms: number): void }>;
