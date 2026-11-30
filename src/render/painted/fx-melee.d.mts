export interface MeleePoint { x: number; y: number }
export interface MeleePose { foot: MeleePoint; ground?: MeleePoint; rotation: number; facing: number; sx?: number; sy?: number; shadow?: number; [key: string]: unknown }
export interface MeleeDeath { pose: MeleePose & { sx?: number; sy?: number }; opacity: number }
export function strikeReach(bank: unknown, scale: number): MeleePoint | null;
export function crushPose(pose: MeleePose, since: number, life: number, dir?: MeleePoint | null): MeleeDeath;
export function impalePose(pose: MeleePose, since: number, life: number, dir: MeleePoint): MeleeDeath;
export function thrownPose(pose: MeleePose, since: number, life: number, dir: MeleePoint, bounds?: { minX?: number; maxX?: number }): MeleeDeath;
export function bitePose(pose: MeleePose, since: number, life: number, mouth: MeleePoint, hit: MeleePoint): MeleeDeath;
export function slashLine(dir: MeleePoint): MeleePoint;
