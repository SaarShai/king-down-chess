/**
 * The player's turn after a clip, one short entry for each clip. The page gets its turn by the id of its clip, so a new piece needs no code.
 * The position has the same idea as the clip in a new place. The engine decides every tap (turn.ts), and turns.test.ts proves that one move alone does what is wished.
 */
export interface Turn {
  /** What to do, below "Your turn.": three words at most. */
  say: string;
  fen: string;
  /** The lower-left square of the cut-out, if the clip has another one. */
  crop?: string;
  /** The opponent moves first. */
  foe?: string;
  /** The taps that do it: squares, `power` or a card. */
  taps: readonly string[];
  /** What the test looks for: `x3` three captures, `xe5` this piece is captured, `mate`, `only` the one legal move. */
  goal: string;
  /** The page that builds on this one. */
  next: string;
}

/** A power and the card with its name share one board. The power starts at the medal of the king. */
const asPower = (turn: Turn, next: string): Turn => ({ ...turn, taps: ['power', ...turn.taps.slice(1)], next });
const FREEZE: Turn = { say: 'Freeze the Queen.', fen: '8/7k/8/8/3q4/2p1p3/1R3R2/7K w - - 0 1', taps: ['Freeze', 'd4'], goal: 'stop d4', next: 'card/Firewall' };
const SHIELD: Turn = { say: 'Shield your Queen.', fen: '7k/8/8/8/2n5/4Q3/1P1P1P2/7K w - - 0 1', taps: ['IceWall', 'e3'], goal: 'safe e3', next: 'card/Firewall' };
const STRIKE: Turn = { say: 'Strike for checkmate.', crop: 'b5', fen: '2k5/1ppp4/3R4/8/8/8/8/K7 w - - 0 1', taps: ['Strike', 'd6', 'f8'], goal: 'mate', next: 'card/Burn' };
const HASTE: Turn = { say: 'Move twice: checkmate.', crop: 'd5', fen: '6k1/3p1ppp/8/3P3R/8/8/8/K7 w - - 0 1', taps: ['Haste', 'h5', 'e5', 'e8'], goal: 'mate', next: 'card/Mimic' };
const FLIGHT: Turn = { say: 'Fly and fork.', fen: '8/8/4k3/1q6/8/8/5N2/7K w - - 0 1', taps: ['Flight', 'f2', 'd4'], goal: 'fork b5', next: 'card/Sacrifice' };
const SACRIFICE: Turn = { say: 'Sacrifice: checkmate.', crop: 'b5', foe: 'Rf8xf5', fen: '3k1r2/3P4/4P3/5Q2/8/8/8/K7 b - - 0 1', taps: ['Sacrifice', 'd7'], goal: 'mate', next: 'match' };
const LEAP: Turn = { say: 'Capture the Queen.', crop: 'a1', fen: '7k/8/8/4q3/8/2P5/1P6/B6K w - - 0 1', taps: ['Leap', 'a1', 'e5'], goal: 'xe5', next: 'card/Vault' };

export const TURNS: Readonly<Record<string, Turn>> = {
  // The six new pieces.
  archer: { say: 'Shoot the Queen.', fen: '7k/8/8/3p4/2b1q3/3n4/2A5/K7 w - - 0 1', taps: ['c2', 'e4'], goal: 'xe4', next: 'piece/S' },
  beast: { say: 'Capture three.', fen: '7k/8/8/8/2n5/3p1r2/1b2p3/3S3K w - - 0 1', taps: ['d1', 'e2', 'd3', 'c4'], goal: 'x3', next: 'piece/O' },
  ogre: { say: 'Push the Guard.', crop: 'b5', fen: '3k4/3g4/2O5/3R4/8/8/8/7K w - - 0 1', taps: ['c6', 'd7'], goal: 'mate', next: 'piece/G' },
  guard: { say: 'Stop the check.', fen: '7k/8/8/8/2r5/8/1P1P4/1RKG4 w - - 0 1', taps: ['d1', 'c2'], goal: 'only', next: 'piece/M' },
  maester: { say: 'Swap for checkmate.', crop: 'd5', fen: '3M2k1/3R1ppp/8/8/8/8/8/K7 w - - 0 1', taps: ['d8', 'd7'], goal: 'mate', next: 'piece/L' },
  kingswap: { say: 'Save your King.', fen: '7k/8/8/8/5b2/8/1PP5/1RKB1M2 w - - 0 1', taps: ['f1', 'c1'], goal: 'only', next: 'piece/L' },
  paladin: { say: 'Capture the Queen.', fen: '7k/8/8/8/4q3/1p6/1PP5/1LB3K1 w - - 0 1', taps: ['b1', 'e4'], goal: 'xe4', next: 'power/Leap' },

  // The powers of the kings.
  leap: asPower(LEAP, 'card/Vault'),
  march: { say: 'Fork the Rooks.', crop: 'b2', fen: '7k/8/1r1r4/8/8/2P1P3/8/7K w - - 0 1', taps: ['c3', 'c5'], goal: 'hits b6 d6', next: 'power/Darkness' },
  darkness: { say: 'Capture a Rook.', fen: '7k/8/8/8/8/3r1r2/2P2P2/7K w - - 0 1', taps: ['f2', 'f3'], goal: 'x1', next: 'power/DeathTouch' },
  dusk: { say: 'Capture safely.', fen: '7k/8/8/8/2p5/2n5/3p4/2R1n2K w - - 0 1', taps: ['c1', 'e1'], goal: 'free', next: 'power/DeathTouch' },
  nightking: { say: 'Save your King.', crop: 'd1', fen: '7k/8/8/8/4p3/8/4r3/3r3K w - - 0 1', taps: ['h1', 'h3'], goal: 'only', next: 'power/DeathTouch' },
  deathtouch: { say: 'Capture the Queen.', fen: '7k/8/8/3p4/2q5/8/2K5/8 w - - 0 1', taps: ['c2', 'c4'], goal: 'xc4', next: 'power/HolyLight' },
  holylight: { say: 'Shield both Knights.', crop: 'b2', fen: '7k/8/8/2q5/8/2N1N3/3K4/8 w - - 0 1', taps: ['d2', 'd3'], goal: 'safe c3 e3', next: 'power/Mercy' },
  shelter: { say: 'Shield both pieces.', fen: '7k/8/8/8/1r1N4/8/1B6/2K5 w - - 0 1', taps: ['c1', 'c3'], goal: 'safe b2 d4', next: 'power/IceWall' },
  mercy: { say: 'Save your King.', crop: 'a1', fen: '7k/8/8/8/8/8/PPn5/KRB5 w - - 0 1', taps: ['a1', 'c3'], goal: 'only', next: 'power/IceWall' },
  icewall: asPower(SHIELD, 'power/Freeze'), freeze: asPower(FREEZE, 'power/Strike'),
  'strike-power': asPower(STRIKE, 'power/Haste'), haste: asPower(HASTE, 'power/Flight'),
  flight: asPower(FLIGHT, 'power/Sacrifice'), sacrifice: asPower(SACRIFICE, 'card/Salvation'),

  // The cards.
  'freeze-card': FREEZE, 'icewall-card': SHIELD, strike: STRIKE, 'haste-card': HASTE, 'flight-card': FLIGHT, 'sacrifice-card': SACRIFICE, 'leap-card': LEAP,
  hop: { say: 'Hop to checkmate.', crop: 'd5', fen: '6k1/3p1ppp/8/3R4/8/8/8/K7 w - - 0 1', taps: ['Vault', 'd5', 'd8'], goal: 'mate', next: 'power/March' },
  salvation: { say: 'Stop the check.', crop: 'c1', foe: 'Rd4xd1', fen: '7k/8/8/8/3r4/8/4PPP1/3R1K2 b - - 0 1', taps: ['Salvation', 'e1'], goal: 'only', next: 'card/Strike' },
  firewall: { say: 'Shield every piece.', fen: '7k/8/8/8/1r3r2/3n4/1B3R2/3KB3 w - - 0 1', taps: ['Firewall', 'd1'], goal: 'safe b2 f2 e1', next: 'card/Flight' },
  burn: { say: 'Capture the Queen.', crop: 'b3', fen: '7k/8/2r2p2/4q3/8/2N5/8/7K w - - 0 1', taps: ['Burn', 'c3', 'e5'], goal: 'xe5', next: 'card/Control' },
  control: { say: 'Capture the Queen.', fen: '7k/8/8/8/3q4/8/8/3NR2K w - - 0 1', taps: ['Control', 'd1', 'd4'], goal: 'xd4', next: 'card/Mimic' },
  mimic: { say: 'Mimic for checkmate.', crop: 'd5', fen: '6k1/4pppp/4R3/3N4/8/8/8/K7 w - - 0 1', taps: ['Mimic', 'e6', 'd8'], goal: 'mate', next: 'card/SkyLift' },
  skylift: { say: 'Swap for checkmate.', crop: 'd5', fen: '6rk/5Rpp/8/3N4/8/8/8/K7 w - - 0 1', taps: ['SkyLift', 'd5', 'f7'], goal: 'mate', next: 'card/Freeze' },
};
