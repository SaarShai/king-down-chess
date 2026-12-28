/** docs/RULES.md against the engine: the strangest combinations. Each line is one sentence of the page, or one meeting of two rules, as a position. */
import { describe, expect, it } from 'vitest';
import { faults, type Case } from './cases';

const CASES: readonly Case[] = [
  { name: 'Haste: a pawn promotes with its first move and the new queen moves again', fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1', kings: 'Flame:Haste,none', play: 'a7-a8=Q!H', legal: 'Qa8-e4 --', turn: 'w' },
  { name: 'Haste: a home pawn makes two double steps only where both are on its home rank, so the second step is one square', fen: '7k/8/8/8/8/8/4P3/K7 w - - 0 1', kings: 'Flame:Haste,none', play: 'e2-e4!H', only: { e4: 'e4-e5 --' } },
  { name: 'Haste: the Maester swaps with its King and then the same Maester moves', fen: '7k/8/8/8/8/8/8/M3K3 w - - 0 1', kings: 'Flame:Haste,none', play: 'Ma1<>e1!H', legal: 'Me1-e2 --', illegal: 'Ka1-a2' },
  { name: 'Rally: the piece that moved first cannot be swapped back by the second', fen: '7k/8/8/8/8/8/8/M1R1K3 w - - 0 1', hand: 'Rally,Burn,Hop,Curse', play: 'Rc1-b1!J', legal: 'Ma1-a2 Ke1-e2 --', illegal: 'Ma1<>b1 Rb1-b2' },
  { name: 'Curse pulls the only shield away from the enemy king: checkmate', fen: '6rk/6pp/8/8/8/8/8/K6R w - - 0 1 u0.1', hand: 'Curse,Burn,Hop,Mimic', play: '!C:h7-g6', status: 'checkmate' },
  { name: 'Curse cannot bring an enemy piece to where it checks you', fen: '7k/8/8/8/8/3r4/8/2K5 w - - 0 1', hand: 'Curse,Burn,Hop,Mimic', legal: '!C:d3-e3', illegal: '!C:d3-c3 !C:d3-c4 !C:d3-c2' },
  { name: 'Earth Quake pushes your own shield away and opens a check on you: not legal', fen: '4r2k/8/8/8/8/3n4/4R3/4K3 w - - 0 1', hand: 'Earth Quake,Burn,Hop,Mimic', illegal: '!Q:d2 !Q:d1' },
  { name: 'Earth Quake never pushes a pawn onto a back rank', fen: '7k/8/8/8/8/3r4/3p4/K7 w - - 0 1', hand: 'Earth Quake,Burn,Hop,Mimic', illegal: '!Q:d3' },
  { name: 'Hop: a rook passes its own checked king and captures the rook that checks him', fen: '7k/8/8/8/8/8/8/R1K4r w - - 0 1', hand: 'Hop,Burn,Flight,Mimic', legal: 'Ra1xh1!V Ra1-e1!V', illegal: 'Ra1xh1', check: true },
  { name: 'Mimic: a Guard moves like a queen, but not onto an enemy', fen: '7k/8/8/8/3n4/8/8/G2QK3 w - - 0 1', hand: 'Mimic,Burn,Flight,Curse', legal: 'Ga1-a8!X Ga1-c3!X', illegal: 'Ga1xd4!X Ga1-e5!X' },
  { name: 'Control: a Paladin that captures a chain with the pattern of a Beast leaves the board when a piece falls', fen: '7k/8/8/3n4/2p5/1L6/1S6/7K w - - 0 1', hand: 'Control,Burn,Flight,Curse', play: 'Lb3xc4xd5!O', board: '7k/8/8/8/8/8/1S6/7K' },
  { name: 'Control: the borrowed pattern gives no check', fen: '4k3/8/8/8/8/8/4N3/3QK3 b - - 0 1', hand: 'Control,Burn,Flight,Curse', check: false },
  { name: 'Two kings, one with Death Touch: two squares apart on a file is check', fen: '8/8/8/4k3/8/4K3/8/R7 b - - 0 1', kings: 'Shadow:Death Touch,Spirit:Mercy', check: true, earlier: true },
  { name: 'Two kings, one with Death Touch: two squares apart on a rank is no check', fen: '8/8/8/8/8/2k1K3/8/7R b - - 0 1', kings: 'Shadow:Death Touch,Spirit:Mercy', check: false, earlier: true },
  { name: 'Death Touch: a piece between the kings stops the two-square check', fen: '8/8/8/4k3/4p3/4K3/8/R7 b - - 0 1', kings: 'Shadow:Death Touch,none', check: false, earlier: true },
  { name: 'Two kings, one with Death Touch: two squares apart on a file is no check since the first update', fen: '8/8/8/4k3/8/4K3/8/R7 b - - 0 1', kings: 'Shadow:Death Touch,Spirit:Mercy', check: false },
  { name: 'Death Touch captures a protected queen without moving', fen: '4r2k/8/8/8/4q3/3K4/8/8 w - - 0 1', kings: 'Shadow:Death Touch,none', play: 'Kd3*e4', status: 'playing', board: '4r2k/8/8/8/8/3K4/8/8' },
  { name: 'Checkmate on the hundredth action wins', fen: '7k/8/6K1/8/8/8/8/R7 w - - 99 80', play: 'Ra1-a8', status: 'checkmate' },
  { name: 'A quiet hundredth action draws', fen: '7k/8/8/6K1/8/8/8/R7 w - - 99 80', play: 'Kg5-g6', status: 'draw50' },
  { name: 'A playable Firewall is an action, so there is no stalemate', fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1', hand: 'Burn,Hop,Curse,Mimic/Firewall,Hop,Mimic,Fire Starter', legal: '!P', status: 'playing', check: false },
  { name: 'With the Firewall already played it is stalemate', fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1 u0.1', hand: 'Burn,Hop,Curse,Mimic/Firewall,Hop,Mimic,Fire Starter', status: 'stalemate' },
  { name: 'A king and a knight against a Guard play on; against a bare king it is a draw', fen: '7k/7g/8/8/8/5N2/8/K7 w - - 0 1', status: 'playing' },
  { name: 'Paladins and Guards alone cannot mate: draw', fen: '7k/7g/8/8/8/5L2/8/K7 w - - 0 1', status: 'drawMaterial' },
  { name: 'En passant is refused while the pawn stands behind a Firewall', fen: '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', hand: 'Firewall,Burn,Hop,Curse', classic: true, play: '!P d7-d5', illegal: 'e5xd6' },
  { name: 'A free mark keeps en passant open for the move after it', fen: '4k3/3p4/7n/4P3/8/8/8/4K3 b - - 0 1', kings: 'Frost:Freeze,none', classic: true, play: 'd7-d5 !F:h6', legal: 'e5xd6' },
  { name: 'A Beast circles back through its captures but never over an empty square', fen: '7k/8/8/8/8/1nn5/S7/6K1 w - - 0 1', only: { a2: 'Sa2-a1 Sa2-b1 Sa2-b2 Sa2-a3 Sa2xb3 Sa2xb3xc3' } },
  { name: 'Sacrifice of the pawn that shields the king: the new piece shields him too', fen: '4r2k/8/8/8/8/8/4P3/4K3 w - - 0 1 lN', kings: 'Sky:Sacrifice,none', legal: '!S:e2=N' },
  { name: 'Morph on the seventh rank: the new knight gives check at once', fen: '6k1/4P3/8/8/8/8/8/K7 w - - 0 1', hand: 'Morph,Burn,Hop,Curse', play: '!IP:e7=N', check: true },
  { name: 'An Ice Wall follows the piece that an Ogre pushes', fen: '7k/8/8/3N4/2o5/8/8/K7 w - - 0 1', kings: 'Frost:Ice Wall,none', play: '!W:d5 Ka1-a2 Oc4>d5-e6', board: '7k/8/4N3/3o4/8/8/K7/8' },
  { name: 'Lift puts a rook on the open file: checkmate on the back rank', fen: '2B3k1/5ppp/8/8/8/2R5/8/6K1 w - - 0 1 u0.1', hand: 'Lift,Burn,Hop,Morph', play: '!K:c3<>c8', status: 'checkmate' },
  { name: 'A queen hops over a pawn beside the king and mates', fen: '6rk/6pp/8/8/8/8/7R/K6Q w - - 0 1', hand: 'Hop,Burn,Flight,Mimic', play: 'Qh1xh7!V', status: 'checkmate' },
];

describe('the strangest combinations', () => {
  it.each(CASES)('$name', c => expect(faults(c)).toEqual([]));
});
