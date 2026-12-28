/** Where the room of a hall lies on its page, in dots: the wide picture and that of a phone. */
export interface Box { x: number; y: number; w: number; h: number }
export const WIDE_ROOM: Box = { x: 0, y: 72, w: 718, h: 585 }, PHONE_ROOM: Box = { x: 0, y: 76, w: 585, h: 674 };
