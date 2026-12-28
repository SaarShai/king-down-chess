import { fitting, matchFit } from './fit';
import { windowSize } from '../../interface/play/window-size';
import { lookOf } from './look';
import './lands.css';
import { swordAsked } from './bar-asked';

/** Which land stands behind the board. This file is small and loads with the board; the land itself comes later (Land.ts). */
const LAND_OF = { frost: 'frost', shadow: 'shadow', flame: 'flame', stratus: 'sky', spirit: 'spirit', mud: 'earth' } as const;
export type LandName = typeof LAND_OF[keyof typeof LAND_OF];

/** The website requests a land by default. `?land=on` gives each rival his own land, and `?land=frost` puts every match in one land. */
export const LANDS_ON = false;

export function landAsked(search: string = globalThis.location?.search ?? ''): LandName | 'rival' | undefined {
  const asked = lookOf(search).get('land');
  if (asked === 'off') return;
  const one = Object.values(LAND_OF).find(name => name === asked);
  return one ?? (LANDS_ON || asked === 'on' ? 'rival' : undefined);
}

/** The winner's element takes the board after a win. `&win=off` leaves it out. */
export const winAsked = (search: string = globalThis.location?.search ?? ''): boolean => new URLSearchParams(search).get('win') !== 'off';

/** `rival` is the name on the table (`data-rival`): the king who sits opposite. */
export const landOf = (rival: string | undefined): LandName | undefined => LAND_OF[rival as keyof typeof LAND_OF];

/** The Daily is at home by the frozen lake and a lesson in the land of the Shadow King, whoever sits opposite, on the screens that were drawn for them (daily.ts, task-phone.ts). */
export const ownLand = (game: HTMLElement): LandName | undefined => {
  const { puzzle } = game.dataset; if (!puzzle || !swordAsked()) return undefined;
  if (fitting() ? !matchFit(...windowSize(), devicePixelRatio) : !['390x844', '718x937'].includes(windowSize().join('x'))) return undefined;
  return puzzle === 'daily' ? 'frost' : 'shadow';
};

// The sunset must not load, or show for a moment, before a different land (Landscape.css reads this mark).
if (landAsked()) globalThis.document?.documentElement?.setAttribute('data-lands', '');
// With painted boards the code and the pictures come while the first page still stands. Landscape.ts is the one door to all this: an install for offline play stops there.
export let landscape: Promise<typeof import('../papercraft/Landscape')> | undefined;
if (landAsked() && lookOf().has('boards')) {
  landscape = import('../papercraft/Landscape');
  void landscape.then(m => m.readyLand()).catch(() => { landscape = undefined; });
}
