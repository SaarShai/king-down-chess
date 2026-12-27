import type { LandName } from './pick';

/** Draws one block, in pixels of the land from the spot that the painting names. */
type Block = (x: number, y: number, w: number, h: number, colour: string) => void;

/** One letter for each pixel; a dot is empty. `from` and `to` choose the rows. */
function sprite(block: Block, x: number, y: number, rows: readonly string[], inks: Record<string, string>, to = rows.length): void {
  for (let j = 0; j < to; j++) for (let i = 0; i < rows[j].length;) {
    let n = 1;
    while (rows[j][i + n] === rows[j][i]) n++;
    if (rows[j][i] !== '.') block(x + i, y + j, n, 1, inks[rows[j][i]]);
    i += n;
  }
}

const BALLOON = ['...gwwwg...', '..ggwwwgg..', '.gggwwwggg.', '.gggwwwggg.', '.dggwwwggd.', '..dgwwwgd..', '...dwwwd...', '....dwd....', '....k.k....', '....k.k....', '....bbb....', '....bbb....'],
  BALLOON_INK = { g: '#e5cb6d', w: '#f6fbff', d: '#b79f5b', k: '#57645c', b: '#9c7b49' };

/** One small event for each land, for a player who looks up: a light, a fire, a balloon. Never a person or an animal: the only characters are on the board. `t` is in seconds; it returns false when it is over. The drawings of the Pixel look are larger and hold more, so there the ways are longer. */
export const details: Record<LandName, (t: number, block: Block, wide: boolean, pixel?: boolean) => boolean> = {
  // One lamp goes along the deck of the ship to the bow, stops, and comes back.
  frost(t, block, wide, pixel) {
    const walk = pixel ? 104 : wide ? 19 : 34, step = t < 3 ? t / 3 : t < 4.6 ? 1 : Math.max(0, 1 - (t - 4.6) / 3), x = -Math.round(step * walk), lift = Math.round(t * 6) % 2 + Math.round(step * (pixel ? 5 : wide ? 4 : 15));
    block(x - 1, -lift, 3, 1, '#fcac1d'); block(x, -lift, 1, 1, '#fff3b0');
    return t < 7.6;
  },
  // Windows of the dead city light up, one after the other, and go out again.
  shadow(t, block, wide, pixel) {
    const old = [[-3, 2], [6, -6], [-13, 7], [12, 6], [1, -13], [-22, 12], [21, 10]], here = wide ? [[-21, -4], [-2, -84], [-49, -1], [34, 57], [-35, -2], [-120, 28], [47, 57]] : [[-12, 22], [24, -42], [5, 30], [-68, 14], [13, 30], [-24, 42], [-4, 22]];
    (pixel ? here : old).forEach(([x, y], i) => {
      if (t < .3 + i * .45 || t > 4.6 + i * .16) return;
      const k = wide && !pixel ? .7 : 1;
      block(x * k, y * k, pixel ? 2 : 1, pixel ? 5 : wide ? 1 : 2, Math.floor(t * 5 + i) % 7 ? '#f7f1f6' : '#c993c9');
    });
    return t < 5.8;
  },
  // Sparks fly from the great anvil, blow after blow.
  flame(t, block, wide, pixel) {
    const beat = t % .9;
    if (beat >= .06 && beat < .5) for (let i = 0; i < 7; i++) {
      const angle = i * .75 + Math.floor(t / .9), far = (beat - .02) * (pixel ? 60 : wide ? 11 : 26) * (.6 + i % 3 * .25);
      block(-1 - Math.abs(Math.cos(angle)) * far * (i % 4 ? 1 : -.6), -1 - Math.abs(Math.sin(angle)) * far * .8 + beat * beat * 30, 1, 1, beat < .2 ? '#ffffff' : beat < .34 ? '#fed441' : '#fa8c06');
    }
    return t < 5.3;
  },
  // A balloon comes up out of the clouds and sinks back.
  sky(t, block) {
    const up = Math.round(Math.sin(Math.min(1, t / 7) * Math.PI) * (BALLOON.length + 5)), x = 6 - Math.round(t * 2.2);
    if (up > 0) sprite(block, x, -up, BALLOON, BALLOON_INK, Math.min(BALLOON.length, up));
    return t < 7;
  },
  // One lantern leaves the water.
  spirit(t, block) {
    const y = -Math.round(t * 7), x = Math.round(Math.sin(t * 1.3) * 3);
    block(x - 1, y, 4, 5, '#efb972'); block(x, y + 1, 2, 3, '#fceed7'); block(x, y - 1, 2, 1, '#b37a58'); block(x, y + 5, 2, 1, '#b37a58');
    return t < 7;
  },
  // A beacon burns on the gate of rock.
  earth(t, block, wide, pixel) {
    const tall = Math.min(pixel ? 7 : wide ? 3 : 5, Math.floor(t * 4), Math.floor((6.4 - t) * 5)), flick = Math.floor(t * 8);
    for (let j = 0; j < tall; j++) {
      const half = j < tall * .4 ? 1 : 0, lean = j > 1 ? (flick + j) % 3 - 1 : 0;
      block(lean - half, -j, half * 2 + 1, 1, j === 0 ? '#e6441b' : j < tall - 1 ? '#f3b21d' : '#fddb43');
    }
    if (tall > 1) block(0, 0, 1, 1, '#fddb43');
    return t < 6.4;
  },
};
