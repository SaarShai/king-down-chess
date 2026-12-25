/**
 * The one table of times for the whole interface. Nothing is timed in another place.
 *
 * Two characters. Pixel: drawn poses, each stands POSE ms (12 a second), on whole art pixels. Paper: smooth, heavy, wood
 * and iron. `kind` sets the limit: a reaction answers a touch in 200 ms, a way between two screens takes 350 ms at most,
 * and a moment may be longer but any touch ends it. Zero for Paper: the motion that the owner approved stays (play/motion.ts).
 */
export const POSE = 84;
/** Half a pose: a long way across the screen (a rod, a flying face, a plate) shows two places in the time of one pose. */
export const STEP = POSE / 2;
export const LIMIT = { reaction: 200, way: 350, moment: 1600 } as const;
export type Kind = keyof typeof LIMIT;

/** Paper's curves. The springs of play/motion.ts stay where the owner approved them. */
export const CURVE = {
  /** Leaves fast and lands softly: for what the player calls. */
  land: 'cubic-bezier(.16, 1, .3, 1)',
  /** Heavy: a slow start, a firm arrival. */
  heavy: 'cubic-bezier(.5, .08, .2, 1)',
  /** Goes away faster than it came. */
  leave: 'cubic-bezier(.5, 0, .9, .5)',
  /** One small step past the end and back. */
  knock: 'cubic-bezier(.3, 1.5, .5, 1)',
} as const;

const t = (kind: Kind, poses: number, paper: number, curve: keyof typeof CURVE = 'land') => ({ kind, pixel: poses * POSE, paper, curve });
export const TIMES = {
  // The match
  release: t('reaction', 1, 0),
  choose: t('reaction', 2, 0),
  drop: t('reaction', 2, 160),
  refuse: t('reaction', 2, 0),
  card: t('reaction', 2, 0),
  cardPlay: t('way', 4, 0),
  locked: t('reaction', 2, 0),
  tray: t('way', 3, 0),
  page: t('reaction', 2, 200, 'heavy'),
  turn: t('reaction', 2, 0),
  beam: t('reaction', 2, 0),
  check: t('reaction', 2, 0),
  power: t('reaction', 2, 200, 'knock'),
  // The match screen with two sides: scrolls, the past, the kings, the cards and the turn
  unroll: t('way', 3, 240),
  rollUp: t('reaction', 2, 200, 'leave'),
  write: t('way', 4, 0),
  past: t('way', 4, 320),
  spoils: t('moment', 8, 0),
  wince: t('way', 4, 0),
  alarm: t('way', 4, 0),
  deal: t('moment', 6, 0),
  spend: t('moment', 7, 0),
  lock: t('way', 4, 0),
  yours: t('moment', 8, 0),
  // The ways between screens
  enter: t('way', 4, 320, 'heavy'),
  leave: t('way', 3, 260, 'heavy'),
  rival: t('reaction', 2, 200, 'heavy'),
  slide: t('reaction', 2, 0),
  road: t('way', 4, 340),
  leaf: t('reaction', 2, 180),
  sheet: t('reaction', 2, 0),
  heart: t('reaction', 2, 200, 'leave'),
  // The three moments
  rivet: t('moment', 9, 720),
  crown: t('moment', 15, 1260),
  look: t('moment', 7, 588),
} as const;
export type Motion = keyof typeof TIMES;
