/** The Guide and the match use the same sign for moving along a row. */
export function chevron(pen: CanvasRenderingContext2D, x: number, y: number, way: 1 | -1, r: number, tone: string, under = '#0d101e', thick = 3): void {
  for (const [by, own] of [[2, under], [0, tone]] as const) {
    pen.fillStyle = own;
    for (let n = -r; n <= r; n++) pen.fillRect(x + way * (Math.floor(r / 2) - Math.abs(n)) - 1, y + n + by, thick, 2);
  }
}
