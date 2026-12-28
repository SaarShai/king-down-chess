// Draws the hall that moves away from the page, so that no key waits for it. The page says which hall, when it runs, and what it has drawn over the painting.
export type HallName = 'flame' | 'frost' | 'earth' | 'sky' | 'shadow' | 'spirit';
/** What the page asks. `page`: its dots in the room, when it has drawn something: what differs from the painting stays on top. */
export interface Ask { hall?: { name: HallName; phone: boolean; sheet: OffscreenCanvas }; page?: ArrayBuffer; run?: boolean }
/** What it hears: the first drawing stands there, or none will come (`slow`: this device needs too long for this hall). */
export interface Tell { ready?: true; failed?: true; slow?: true; took?: number }

// The work lies in a file of its own. The halls import from it, and Safari would run this first file a second time if they imported from here.
const stage = import('./stage');
self.onmessage = ({ data }: MessageEvent<Ask>) => void stage.then(s => s.hear(data), () => (self as unknown as { postMessage(what: Tell): void }).postMessage({ failed: true }));
