import type { RuntimeBank } from '../../painted/character-runtime.mjs';

type Point = [number, number];

// Canvas coordinates for the poses before and after the authored contact.
// Use the nearer arm behind the Queen and the outstretched one in profile.
// On a file either hand can lead, depending on the room for the fall.
const palms: Record<string, Point[]> = {
  N:  [[413,207],[435,177],[434,167],[435,159],[434,196]],
  S:  [[409,224],[421,209],[421,206],[415,207],[440,211]],
  NE: [[437,245],[464,195],[477,175],[481,159],[464,179]],
  NW: [[331,206],[307,171],[306,175],[303,178],[325,206]],
  SE: [[444,212],[465,192],[479,165],[479,157],[438,193]],
  SW: [[292,227],[297,154],[293,154],[288,159],[306,169]],
  E:  [[476,207],[516,183],[540,176],[557,171],[487,196]],
  W:  [[343,181],[306,166],[295,166],[295,162],[333,195]],
};
const left: Record<string, Point[]> = {
  N: [[334,198],[334,178],[337,168],[336,159],[334,199]],
  S: [[354,221],[355,207],[353,206],[355,207],[365,225]],
};
const dagger: Record<string, Point[]> = {
  NE: [[328,270],[324,163],[355,147],[472,161]],
  NW: [[318,292],[336,161],[287,154],[291,163]],
  SE: [[435,204],[484,240],[470,280],[470,298]],
  SW: [[436,238],[343,193],[345,268],[318,299]],
};

/** Register each pose once, before selection. Prefer the artist's socket on the
 * same frame. On a mirrored painting the two palm names can trade places. */
export function gripOf(bank: RuntimeBank, i: number, time: number, other = false): Point | undefined {
  if (bank.character === 'maester') {
    const eye = bank.effectAnchors?.find(a=>a.id==='ocular')?.point;
    if (!eye) return;
    const wind = [1,.45,.16,0,0][i];
    return [eye[0]+(bank.pivot[0]-eye[0])*.33*wind, eye[1]-(eye[1]-90)*.66*wind];
  }
  if (bank.character === 'bishop') {
    const a = bank.effectAnchors?.find(a=>a.id==='contact')?.point;
    return i>=3 && a ? a : dagger[bank.facing]?.[Math.min(3,i)];
  }
  if (bank.character !== 'queen') return;
  const point = (other ? left : palms)[bank.facing]?.[i];
  if (!point) return;
  let best = point, dist = 40;
  for (const a of bank.effectAnchors ?? []) {
    if (a.timeMs !== time || !a.id.endsWith('-palm')) continue;
    const d = Math.hypot(a.point[0]-point[0],a.point[1]-point[1]);
    if (d < dist) { best = a.point; dist = d; }
  }
  return best;
}
