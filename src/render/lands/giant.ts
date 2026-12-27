import { LAPTOP, wideSeat } from './wide';
import { swordAsked } from './bar-asked';
import { live, readyEarth, stopLife } from './giant-life';
import type { Painting } from './painted';

/** The large King opposite, drawn for the painted boards. Saar chose the Flame King "Burning" on 26 December; the others follow in the same way. He leans over the frame: his body stands behind it, and his hand lies over its corner.
 * `at`: where the corner of his picture lies on each window, in dots of the painting. A window of 718 x 937 has room for him where its board stands 42 rows lower. */
const GIANTS: Partial<Record<string, { wide: number; tall: number; at: Partial<Record<string, readonly [number, number]>> }>> = {
  flame: { wide: 196, tall: 208, at: { '585x1266': [-26, 137], '540x960': [-31, -4], '718x937-42': [-7, 0] } },
};
/** With the sword he looms, after Saar's own drawing of 2014. He chose all six on 26 December: two whole pictures for each, at rest and awake, and his colours are the same in both armies. All of him lies over the frame, his hand holds it, and only the pieces stand before him.
 * Every drawing has the same 200 x 210 dots, also those of his films. In that part of the window the frame stays with the place behind him. */
export const LOOMING: ReadonlySet<string> = new Set(['flame', 'shadow', 'frost', 'stratus', 'mud', 'spirit']), WIDE = 200, TALL = 210;
/** On a phone he leans over the same corner of its frame. */
const ON_PHONE = [-29, 140] as const;
const looms = (king: string | undefined, art: Painting): { wide: number; tall: number; at: readonly [number, number] } | undefined => {
  if (!king || !LOOMING.has(king) || !swordAsked()) return undefined;
  const at = art.panorama ? wideSeat(art.name) : art.cols === 718 && art.rows === 937 && art.drop === 42 ? [0, 0] as const : art.cols === 585 && art.rows === 1266 ? ON_PHONE : undefined; return at && { wide: WIDE, tall: TALL, at };
};

const placeOf = (king: string | undefined, art: Painting) => GIANTS[king ?? '']?.at[`${art.cols}x${art.rows}${art.drop ? `-${art.drop}` : ''}`];
/** The frame that the board shows before him. Its dots above the far edge, in his columns, stay with the place behind him. */
export function standBefore(art: Painting, king: string | undefined): void {
  const loom = looms(king, art);
  if (loom) {
    // The number 8 beside his hand needs the frame below it.
    const { width, height, data } = art.rim, near = data.slice(), { letters, turned } = art;
    for (let y = 0; y < loom.at[1] + TALL; y++) for (let x = 0; x < loom.at[0] + WIDE; x++) { const at = (y * width + x) * 4; if (!letters.data[at + 3] && !turned.data[at + 3]) near.fill(0, at, at + 4); }
    art.near = { width, height, data: near }; return;
  }
  const place = placeOf(king, art); if (!place) return;
  const { width, height, data } = art.rim, near = data.slice(), wide = Math.min(width, place[0] + GIANTS[king!]!.wide);
  for (let y = 0; y < art.edge; y++) near.fill(0, y * width * 4, (y * width + wide) * 4);
  art.near = { width, height, data: near };
}
/** All three lie there from the start, and the style sheet shows one: a change never waits for a picture. */
const POSES = ['rest', 'awake', 'check'] as const;

/** Puts him behind and before the board, or takes him away. The small King of today stays hidden while he is there. */
export function seatGiant(game: HTMLElement, art: Painting | undefined, origin: { x: number; y: number }): void {
  const [, king, army] = /king-(\w+)-([bw])\b/.exec((game.querySelector<HTMLImageElement>('.play-opp .rival-seat img[src*="king-"]') ?? game.querySelector<HTMLImageElement>('.play-opp img[src*="king-"]'))?.getAttribute('src') ?? '') ?? [], loom = art && looms(king, art), giant = loom ?? (king ? GIANTS[king] : undefined);
  const place = loom?.at ?? (art && placeOf(king, art)), key = place && art ? `${loom ? 'loom-' : ''}${king}-${army}-${place}-${art.dot}-${origin.x}-${origin.y}` : '';
  if (key ? game.dataset.giant === key && game.querySelector(':scope > .kd-giant') : game.dataset.giant === undefined) return;
  for (const old of game.querySelectorAll(':scope > .kd-giant')) old.remove(); stopLife(game);
  if (!place || !giant || !art) { delete game.dataset.giant; return; }
  const opposite = game.querySelector(':scope > .play-opp'), board = game.querySelector(':scope > .play-board'); if (!opposite || !board) return;
  // On short phones and near-square tablets keep his hand on the same rail and scale the
  // whole pose, including its film, until the crown clears the safe edge.
  const rise = loom && art.fit ? Math.max(0, (art.fit.cols === 585 ? 182 : 175) - art.fit.horizon) : 0;
  const scale = 1 - rise / 178;
  const put = (picture: HTMLElement, part: string, pose: string): void => {
    picture.className = 'kd-giant'; picture.ariaHidden = 'true'; picture.dataset.part = part; picture.dataset.pose = pose;
    Object.assign(picture.style, { left: `${place[0] * scale * art.dot - origin.x}px`, top: `${(place[1] + rise) * art.dot - origin.y}px`, width: `${giant.wide * scale * art.dot}px`, height: `${giant.tall * scale * art.dot}px` });
  };
  if (loom) {
    const stills = (['rest', 'awake'] as const).map(pose => { const image = new Image(WIDE, TALL); image.alt = ''; image.draggable = false; image.src = `/ui/lands/kings/${king}/loom-${pose}.webp`; put(image, 'loom', pose); return image; });
    const film = document.createElement('canvas'); film.width = WIDE; film.height = TALL; put(film, 'loom', 'film'); film.style.opacity = '0';
    if (art.panorama) {
      const mantle = art.panorama.mantle.cloneNode() as HTMLImageElement;
      put(mantle, 'loom', 'mantle'); mantle.alt = '';
      Object.assign(mantle.style, { left: `${(place[0] - art.panorama.mantle.naturalWidth) * art.dot - origin.x}px`,
        top: `${(-LAPTOP.top - LAPTOP.lift) * art.dot - origin.y}px`, width: `${art.panorama.mantle.naturalWidth * art.dot}px` });
      opposite.before(mantle);
    }
    opposite.before(...stills, film); game.dataset.giant = key; live(game, king!, stills, film); return;
  }
  for (const pose of POSES) for (const part of ['back', 'front'] as const) {
    const image = new Image(giant.wide, giant.tall); image.alt = ''; image.draggable = false; put(image, part, pose);
    image.src = `/ui/lands/kings/${king}/${army === 'b' ? 'black' : 'white'}-${pose}-${part}.webp`;
    if (part === 'front') board.after(image); else opposite.before(image);
  }
  game.dataset.giant = key;
}
const early = new Map<string, HTMLImageElement[]>();
/** Asks for the two pictures of a looming King before his match shows him. */
export function readyGiant(king: string): void {
  if (!LOOMING.has(king) || early.has(king)) return;
  early.set(king, ['rest', 'awake'].map(pose => Object.assign(new Image(), { src: `/ui/lands/kings/${king}/loom-${pose}.webp` })));
  if (king === 'mud') readyEarth();
}

/** A missing pose must not leave the rival's seat empty. */
export async function loadGiant(king: string): Promise<void> {
  readyGiant(king);
  const poses = early.get(king);
  if (!poses) return;
  try { await Promise.all(poses.map(image => image.decode())); }
  catch (error) { if (early.get(king) === poses) early.delete(king); throw error; }
}
