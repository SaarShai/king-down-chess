/** One row of blocks of a mark, in CSS pixels from the lower left corner of the canvas. `ink`: its own colour, the dark line round it, the thin colour over a whole square, or with the sword the bright line on it. */
export interface FloorRow { x: number; y: number; w: number; h: number; ink: 'own' | 'edge' | 'wash' | 'light' }
/** The boards that draw the arrow of a move and the frame where it ends themselves, on the floor (PixelRoute.ts). As a part of the page they lie over the faces of the figures.
 * `view`: the size of the canvas at rest. No row: they are gone. */
export const guideFloor = new WeakMap<Element, (rows: readonly FloorRow[], view: { width: number; height: number }) => void>();
