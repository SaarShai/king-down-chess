import type { KingName } from '../../rules/engine';

/** One pair of uncrowned paintings per king. Positions use the original 1536 by 1024 sheets. */
type Sheet = [split: number, brow: number, toe: number, edge: number, floor: number];
const pairs: Record<KingName, [Sheet, Sheet]> = {
  Shadow: [[718,387,997,1422,992], [722,385,997,1423,989]],
  Spirit: [[729,392,1002,1441,989], [725,392,1003,1449,994]],
  Flame: [[697,432,998,1478,973], [690,421,1000,1487,981]],
  Frost: [[658,410,1000,1408,984], [653,403,1000,1419,984]],
  Mud: [[711,413,1003,1415,981], [713,413,1003,1425,984]],
  Stratus: [[714,395,1010,1410,993], [715,405,1008,1394,995]],
};

export function keyPose(king: KingName, dark: boolean, kneeling: boolean) {
  const [split, brow, toe, edge, floor] = pairs[king][Number(dark)];
  // Register the upright head to the departing crown, and the tip of the sword to its landing.
  const x = kneeling ? (king === 'Shadow' || king === 'Frost' ? .826 : .79) - edge / 1024 : .48 - brow / 1024;
  const y = 1 - (kneeling ? floor : toe) / 1024;
  return { x, y, split: split / 1536 };
}

export function posePicture(sheet: HTMLImageElement, king: KingName, dark: boolean, kneeling: boolean) {
  const { x, y, split } = keyPose(king, dark, kneeling);
  const picture = sheet.cloneNode() as HTMLImageElement;
  picture.className = kneeling ? 'crown-kneeling' : 'crown-upright';
  picture.style.left = x * 100 + '%';
  picture.style.top = y * 100 + '%';
  picture.style.clipPath = kneeling ? `inset(0 0 0 ${split * 100}%)` : `inset(0 ${100 - split * 100}% 0 0)`;
  return picture;
}
