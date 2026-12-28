import type { KingName } from '../../../rules/engine';
import { offerWords } from '../../crown/words';
import { fileOf, GOLD, MATCH } from '../before/kings';
import { inHall, phoneHall } from '../hall/asked';
import { bring, openPage, type Layers, type View } from '../page/frame';

/** A press meant for End turn can still be on its way when the page comes: the sword lies at the same place. */
const HOLD = 700;
/** The result never waits longer than this for a picture. */
const PATIENCE = 2500;

/** The phone sees the middle of the same picture, larger. Its wall goes on above and below the words, without the cut wheels. */
function phoneScene(pen: CanvasRenderingContext2D, scene: HTMLImageElement): void {
  pen.drawImage(scene, 120, 0, 478, 642, 0, 0, 585, 786);
  pen.drawImage(scene, 66, 642, 585, 60, 0, 786, 585, 60);
  const course = (y: number, turned: boolean, high = 53) => {
    pen.save();
    if (turned) { pen.translate(585, 0); pen.scale(-1, 1); }
    pen.drawImage(scene, 146, 698, 426, 53, 0, y, 585, high);
    pen.restore();
  };
  course(846, false, 50); course(896, true, 50); course(946, false, 51);
  pen.drawImage(scene, 66, 721, 585, 216, 0, 997, 585, 216);
  pen.drawImage(scene, 164, 700, 24, 51, 0, 1042, 34, 171);
  pen.drawImage(scene, 522, 700, 24, 51, 551, 1042, 34, 171);
  course(1213, true);
}

/** A beaten King holds out his crown, between his last turn and the result. The match is saved and won already, so there is one answer:
 * the sword, Escape and Back all lead to the result. Resolves when the page is gone, or at once where it cannot stand or its picture does not come. */
export async function crownGiven({ king, name, winsCrown, under, layers, current }: { king: KingName; name: string; winsCrown: boolean; under: HTMLElement; layers?: Layers; current(): boolean }): Promise<void> {
  const phone = phoneHall();
  if (!phone && !inHall()) return;
  const dx = phone ? -66 : 0, dy = phone ? 276 : 0, scene = `${MATCH}offer-${fileOf(king)}.webp`;
  let came = Infinity, close = () => {};
  const view: View = {
    scene, phone, words: [{ text: winsCrown ? offerWords.crown : offerWords.win, as: 'h1', word: { size: 28, room: 400, x: 359 + dx, y: 785 + dy, tone: 'ink' } }],
    keys: [{ id: 'yes', at: [214 + dx, 838 + dy, 390, 76], text: offerWords.yes, word: { size: 30, x: 402 + dx, y: 876 + dy, tone: GOLD }, press: () => { if (performance.now() - came > HOLD) close(); } }],
    ...phone && { paint: (pen: CanvasRenderingContext2D, _: string, picture: (src: string) => HTMLImageElement) => phoneScene(pen, picture(scene)) },
  };
  let late: ReturnType<typeof setTimeout> | undefined;
  const there = await Promise.race([bring(view).then(() => true, () => false), new Promise<boolean>(done => { late = setTimeout(done, PATIENCE, false); })]);
  clearTimeout(late);
  if (!there || !under.isConnected || !current()) return;
  await new Promise<void>(done => {
    void openPage(view, { name: `The ${name} gives up.`, under, layers, closed: done }).then(page => { if (!page) done(); else if (!current()) page.close(); else { came = performance.now(); close = page.close; } }, () => done());
  });
}
