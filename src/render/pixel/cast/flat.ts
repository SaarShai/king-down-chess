// The living figures for the flat Pixel board (PixelBoard.ts), which draws whole pictures on a 2D canvas. It comes only when they are on.
import { CastPlayer } from './clips';
export { IdleCast, idleMatch, slowDevice } from './idle';
import { loadCast, type CastArt } from './load';

/** One drawing in one army: a canvas with one pixel for each art pixel, and its cell as in atlas.json. */
export interface CastCut { image: HTMLCanvasElement; frame: [x: number, y: number, w: number, h: number, pivot: number, below: number] }

export class FlatCast {
  private readonly arts = new Map<string, CastArt>();
  private readonly asked = new Set<string>();
  /** The sheets of the characters in this position, each one time: a lost one is asked for again by the next match. */
  ask(names: Iterable<string>): void {
    for (const name of names) if (!this.asked.has(name)) {
      this.asked.add(name);
      void loadCast(name).then(art => {
        if (art) this.arts.set(name, art);
        void art?.quiet?.then(extra => { if (extra) this.arts.set(`idle/${name}`, extra); });
      });
    }
  }
  /** A late sheet can supply a quiet act without replacing the pieces in a move. */
  idleName(name: string): string { return this.arts.has(`idle/${name}`) ? `idle/${name}` : name; }
  /** A figure for one movement. Undefined: his sheet is not here, and he moves as before. */
  player(name: string): CastPlayer | undefined { const art = this.arts.get(name); return art && new CastPlayer(art.sheet, false); }
  /** This player moves this character. A figure can become another one in the middle of a movement (a promotion, a card). */
  fits(name: string, player?: CastPlayer): boolean { return !!player && this.arts.get(name)?.sheet === player.sheet; }
  /** `cast:<name>:<army>:<cell>` as a picture. The board keeps it at its own size. */
  cut(key: string): CastCut {
    const [, name, army, index] = key.split(':'), { sheet, numbers, width } = this.arts.get(name)!, [x, y, w, h, pivot, below = 0] = sheet.cells[Number(index)];
    const image = document.createElement('canvas'); image.width = w; image.height = h;
    const g = image.getContext('2d')!, out = g.createImageData(w, h), table = sheet.colours[army as 'white' | 'black'].map(c => [1, 3, 5].map(at => parseInt(c.slice(at, at + 2), 16)));
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = numbers[(y + j) * width + x + i]; if (n) out.data.set([...table[n], 255], (j * w + i) * 4); }
    g.putImageData(out, 0, 0);
    return { image, frame: [0, 0, w, h, pivot, below] };
  }
}
