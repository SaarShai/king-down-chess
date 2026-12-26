/** docs/RULES.md against the engine: the combinations that a match meets most. Each line is one sentence of the page, or one meeting of two rules, as a position. */
import { describe, expect, it } from 'vitest';
import { faults, type Case } from './cases';

const CASES: readonly Case[] = [
  { name: 'An Archer checks over a pawn, and the king may step next to the Archer', fen: '8/8/4k3/4p3/4A3/8/8/K7 b - - 0 1', only: { e6: 'Ke6-d5 Ke6-f5 Ke6-d6 Ke6-f6 Ke6-d7 Ke6-e7 Ke6-f7', e5: '' }, check: true },
  { name: 'A black Archer shoots diagonally down the board, never diagonally back', fen: '7k/2R3R1/8/4a3/8/2R3R1/8/K7 b - - 0 1', legal: 'Ae5*c3 Ae5*g3', illegal: 'Ae5*c7 Ae5*g7' },
  { name: 'A Paladin beside the king is no check', fen: '7k/8/8/4l3/4K3/8/8/R7 w - - 0 1', legal: 'Ke4xe5 Ke4-d4', check: false },
  { name: 'A Paladin that captures a knight leaves the board and opens its line: the rook behind it gives check', fen: '4k3/8/8/4n3/8/8/4L3/4RK2 w - - 0 1', play: 'Le2xe5', check: true, board: '4k3/8/8/8/8/8/8/4RK2' },
  { name: 'A Paladin that captures a pawn stays', fen: '4k3/8/8/4p3/8/8/4L3/4RK2 w - - 0 1', play: 'Le2xe5', check: false, board: '4k3/8/8/4L3/8/8/8/4RK2' },
  { name: 'A Guard steps between a rook and its king, and the rook cannot capture it', fen: '4r2k/8/8/8/8/8/3G4/4K3 w - - 0 1', play: 'Gd2-e2', only: { e8: 'Re8-e7 Re8-e6 Re8-e5 Re8-e4 Re8-e3 Re8-a8 Re8-b8 Re8-c8 Re8-d8 Re8-f8 Re8-g8' } },
  { name: 'A plain king captures an unprotected Guard', fen: '7k/7p/8/8/3g4/4K3/8/8 w - - 0 1', legal: 'Ke3xd4' },
  { name: 'A plain king cannot capture a Guard that a rook protects', fen: '3r3k/7p/8/8/3g4/4K3/8/8 w - - 0 1', illegal: 'Ke3xd4' },
  { name: 'A Beast captures three and stops there', fen: '7k/8/8/8/3n4/2n1n3/1n3n2/S5K1 w - - 0 1', legal: 'Sa1xb2xc3xd4', illegal: 'Sa1xb2xc3xd4xe3' },
  { name: 'A Beast that shields its king may capture only along the line', fen: '4r2k/8/8/3n4/4S3/8/8/4K3 w - - 0 1', only: { e4: 'Se4-e3 Se4-e5' } },
  { name: 'A Beast next to the king gives check; one that could reach it by a chain does not', fen: '8/8/8/3p4/2S1k3/8/8/K7 w - - 0 1', legal: 'Sc4xd5', illegal: 'Sc4xd5xe4' },
  { name: 'The Maester swaps with its checked king along the home rank', fen: '4r2k/8/8/8/8/8/8/M3K3 w - - 0 1', legal: 'Ma1<>e1', check: true },
  { name: 'The Maester cannot swap its king onto an attacked square', fen: 'r6k/8/8/8/8/8/8/M3K3 w - - 0 1', illegal: 'Ma1<>e1' },
  { name: 'An Ogre pushes a Guard and steps after it', fen: '7k/8/8/4g3/3O4/8/8/K7 w - - 0 1', play: 'Od4>e5-f6', board: '7k/8/5g2/4O3/8/8/8/K7' },
  { name: 'An Ogre pushes the checking rook out of its line', fen: '7k/8/8/8/8/3Or3/8/4K3 w - - 0 1', legal: 'Od3>e3-f3', check: true },
  { name: 'An Ogre cannot push a pawn onto a back rank', fen: '7k/8/8/8/8/4O3/4p3/K7 w - - 0 1', legal: 'Oe3xe2', illegal: 'Oe3>e2-e1' },
  { name: 'A queen beside a Mercy King, with nothing behind her, is checkmate', fen: '7k/8/8/8/8/8/6q1/7K w - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', status: 'checkmate' },
  { name: 'Friends beside a Mercy King fall to a pawn only', fen: '7k/8/8/8/8/3p4/3N4/3KR2r b - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', legal: 'd3xd2', only: { h1: 'Rh1-g1 Rh1-f1 Rh1-h2 Rh1-h3 Rh1-h4 Rh1-h5 Rh1-h6 Rh1-h7' } },
  { name: 'A Mercy King jumps a friend by two squares', fen: '7k/8/8/8/8/8/3PP3/3K4 w - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', legal: 'Kd1-d3 Kd1-f3 Kd1-b3' },
  { name: 'A Darkness pawn checks straight ahead only', fen: '7k/8/8/8/4p3/4K3/8/8 w - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', check: true },
  { name: 'A Darkness pawn does not check diagonally', fen: '7k/8/8/8/4p3/3K4/8/8 w - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', check: false },
  { name: 'A Darkness King crosses an attacked square', fen: '4k3/8/8/8/8/8/8/3R3K b - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', legal: 'Ke8-c8 Ke8-c6', illegal: 'Ke8-d8 Ke8-d7' },
  { name: 'A Darkness pawn promotes with a diagonal step', fen: '7k/8/8/8/8/8/4p3/7K b - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', legal: 'e2-d1=Q e2-e1=Q e2-f1=N' },
  { name: 'Freeze cannot answer a check, not even on the piece that checks', fen: '7k/8/8/r3q3/8/8/8/K3R3 w - - 0 1', kings: 'Frost:Freeze,none', illegal: '!F:e5 !F:a5', check: true },
  { name: 'After a Freeze an ordinary capture still follows', fen: '7k/8/3r4/4q3/8/8/8/1K2R3 w - - 0 1', kings: 'Frost:Freeze,none', play: '!F:d6 Re1xe5', only: { d6: '' }, turn: 'b' },
  { name: 'Firewall stops every enemy capture for one turn', fen: '3rk3/8/8/8/8/8/3Q4/3RK3 w - - 0 1', hand: 'Firewall,Flight,Sacrifice,Freeze/Firewall,Sacrifice,Mirror,Salvation', play: '!P Ke1-e2', only: { d8: 'Rd8-a8 Rd8-b8 Rd8-c8 Rd8-d7 Rd8-d6 Rd8-d5 Rd8-d4 Rd8-d3' } },
  { name: 'Haste moves one piece twice and captures nothing', fen: '7k/8/8/n7/8/8/7P/R6K w - - 0 1', kings: 'Flame:Haste,none', play: 'Ra1-a4!H', only: { a4: 'Ra4-a1 Ra4-a2 Ra4-a3 Ra4-b4 Ra4-c4 Ra4-d4 Ra4-e4 Ra4-f4 Ra4-g4 Ra4-h4 --' } },
  { name: 'Flight blocks a check', fen: '4r2k/8/8/8/8/8/8/N3K3 w - - 0 1', hand: 'Flight,Burn,Hop,Curse', legal: 'Na1~e2 Na1~e3 Na1~e4', illegal: 'Na1~e5 Na1~d4', check: true },
  { name: 'Salvation brings a lost rook back to the home rank', fen: '7k/8/8/8/8/8/8/K6r w - - 0 1 lR', hand: 'Salvation,Burn,Hop,Curse', legal: 'R@b1!R R@g1!R', illegal: 'R@b2!R', check: true },
  { name: 'Burn lets a rook capture a queen diagonally in the centre', fen: '1k6/8/8/3q4/8/8/8/K6R w - - 0 1', hand: 'Burn,Flight,Curse,Mimic', legal: 'Rh1xd5!N' },
  { name: 'Hop: a rook captures behind a pawn', fen: 'q6k/p7/8/8/8/8/P7/R5K1 w - - 0 1', hand: 'Hop,Flight,Curse,Mimic', legal: 'Ra1xa7!V Ra1-a5!V', illegal: 'Ra1xa7 Ra1xa8!V' },
  { name: 'Sky Lift trades a rook and a knight anywhere', fen: '7k/8/8/8/N7/8/8/R6K w - - 0 1', hand: 'Sky Lift,Flight,Curse,Mimic', play: '!K:a1<>a4', board: '7k/8/8/8/R7/8/8/N6K' },
];

describe('the combinations that a match meets most', () => {
  it.each(CASES)('$name', c => expect(faults(c)).toEqual([]));
});
