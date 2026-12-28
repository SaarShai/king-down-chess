// The picture of a phone has the same room, dot for dot, with fewer columns and rows between the pillars (o-join/phone/bake_rival.py), and a larger king.
import { curve, ir } from './sheet';
import { PHONE_ROOM } from './place';
/** The bake rounds a half to the even number. */
const even = (v: number): number => { const low = Math.floor(v); return v - low === .5 ? low + low % 2 : ir(v); };
/** The column and the row of the room for each column and row of the phone. */
export const columns = Int32Array.from({ length: PHONE_ROOM.w }, (_, x) => even(curve(x, [0, 0, 43, 68, 69, 100, 292, 359, 515, 618, 541, 650, 584, 717])));
export const rows = Int32Array.from({ length: PHONE_ROOM.h }, (_, y) => even(curve(y + PHONE_ROOM.y, [76, 0, 138, 62, 290, 208, 640, 585, 749, 661])));
