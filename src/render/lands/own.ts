/** Your King at the end of the bar. Whose turn it is shows on him: awake he stands up and shines, at rest he sinks into his collar, and in check he ducks. Three still pictures for each king and army, all on the page from the start; bar.css shows one.
 * A new drawing for a king needs no code: `public/ui/lands/seats/<king>-<w|b>-<pose>.webp`, 192 x 134 dots, his ledge on row 118. Only the Spirit King's light is Saar's choice so far; the others are plain until each has his own. */
const WIDE = 192, TALL = 134, POSES = ['rest', 'awake', 'check'] as const;
/** The names of the pictures, and what the match calls these Kings. */
const NAMES: Record<string, string> = { spirit: 'Spirit King', flame: 'Flame King', frost: 'Frost King', stratus: 'Sky King', mud: 'Earth King', shadow: 'Shadow King' };

export function seatOwn(game: HTMLElement, at?: { x: number; y: number; dot: number }): void {
  const [, king, army] = /king-(\w+)-([bw])\b/.exec(game.querySelector<HTMLImageElement>('.play-own > .own-bust')?.getAttribute('src') ?? '') ?? [], key = at && king && NAMES[king] ? `${king}-${army}-${at.x}-${at.y}-${at.dot}` : '';
  if (key ? game.dataset.own === key && game.querySelector(':scope > .kd-seat') : game.dataset.own === undefined) return;
  for (const old of game.querySelectorAll(':scope > :is(.kd-seat, .kd-seat-name)')) old.remove();
  const own = game.querySelector(':scope > .play-own'); if (!key || !at || !own) { delete game.dataset.own; return; }
  for (const pose of POSES) {
    const image = new Image(WIDE, TALL); image.className = 'kd-seat'; image.alt = ''; image.draggable = false; image.ariaHidden = 'true'; image.dataset.pose = pose; image.src = `/ui/lands/seats/${king}-${army}-${pose}.webp`;
    Object.assign(image.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${WIDE * at.dot}px`, height: `${TALL * at.dot}px` }); own.before(image);
  }
  const name = document.createElement('span'); name.className = 'kd-seat-name'; name.ariaHidden = 'true'; name.append(Object.assign(document.createElement('span'), { textContent: NAMES[king!] })); own.before(name);
  game.dataset.own = key;
}
