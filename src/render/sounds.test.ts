import { expect, it, vi } from 'vitest';
import { fixtures } from '../../docs/specs/effects-animation/preview/signals/fixtures';
import { boardSounds } from './sounds';
import { signature, snd } from './sfx';

it('reserves one distinct cue for each weapon until the victim is hit', () => {
  const board = boardSounds();
  const cues = ['pawn','bishop','maester','king','queen','rook','ogre','knight'].map(piece => board.meleeHit(piece));
  expect(cues).toEqual([signature.jab,signature.glass,signature.chime,signature.decree,signature.cutSteel,signature.ram,
    signature.ogreShove,signature.plunge]);
  expect(new Set(cues).size).toBe(8);
  expect(board.meleeHit('paladin')).toBeUndefined();
  expect(board.meleeHit('archer')).toBeUndefined();
  expect(board.meleeHit('beast')).toBeUndefined();
});

it('swings once on the Paladin’s approach and leaves the sacrifice chord for the kneel', () => {
  const hammer = vi.spyOn(signature,'swingHammer').mockImplementation(() => {});
  const chord = vi.spyOn(signature,'paladinSacrifice').mockImplementation(() => {});
  try {
    const sounds = boardSounds();
    sounds.windUp('paladin-lance',0);
    expect(hammer).toHaveBeenCalledOnce();
    expect(chord).not.toHaveBeenCalled();
    sounds.paladinSacrifice();
    expect(chord).toHaveBeenCalledOnce();
  } finally { hammer.mockRestore(); chord.mockRestore(); }
});

it('plays one snarl on the wind-up per bite, including the first and last bite', () => {
  const snarl = vi.spyOn(signature, 'beastSnarl').mockImplementation(() => {});
  try {
    const board = boardSounds();
    for (let i = 0; i < 4; i++) {
      board.windUp('beast-maul', i);
      expect(snarl).toHaveBeenLastCalledWith(Math.min(2, i));
      board.beastChain(i);
    }
    expect(snarl).toHaveBeenCalledTimes(4);
  } finally { snarl.mockRestore(); }
});

it('silences Freeze when the web board requests it', () => {
  const { rules, before } = fixtures.freeze, action = rules.legalMoves(before).find(move => move.power === 'freeze')!;
  const cue = vi.spyOn(snd, 'move').mockImplementation(() => {});
  try {
    const sound = boardSounds();
    const run = (silent?: boolean) => {
      const { start, contact, finish } = sound.move(before, action, rules, true, () => true, true, silent);
      start(); contact(); finish();
    };
    run(true);
    expect(cue).not.toHaveBeenCalled();
    run();
    expect(cue).toHaveBeenCalledOnce();
  } finally { cue.mockRestore(); }
});

it('keeps the contact hit silent when the scene plays its own sound', () => {
  const { rules, before } = fixtures.beast, action = fixtures.beast.move!;
  const capture = vi.spyOn(snd, 'capture').mockImplementation(() => {}), chain = vi.spyOn(snd, 'chain').mockImplementation(() => {});
  try {
    const sound = boardSounds();
    sound.move(before, action, rules, true, () => true, true).contact(true);
    expect([capture, chain].some(spy => spy.mock.calls.length)).toBe(false);
    sound.move(before, action, rules, true, () => true, true).contact(false, { kind: 'capture' });
    expect(capture).toHaveBeenCalledOnce();
  } finally { capture.mockRestore(); chain.mockRestore(); }
});

it('gives the scene the signature beats and never throws without Web Audio', () => {
  const sound = boardSounds();
  expect(() => {
    sound.archerDraw(); sound.archerRelease(); sound.archerHit(); sound.ogreShove(); sound.beastChain(0); sound.beastChain(2);
    sound.paladinSacrifice(); sound.landThump(); sound.swapWhoosh(); sound.kingElement('Flame'); sound.kingElement('nobody');
  }).not.toThrow();
});

it('leaves the launch of a shot or a swap to the scene when it plays that beat itself', () => {
  const shot = vi.spyOn(snd, 'shot').mockImplementation(() => {}), swap = vi.spyOn(snd, 'swap').mockImplementation(() => {});
  try {
    const sound = boardSounds();
    for (const f of [fixtures.archer, fixtures.swap]) sound.move(f.before, f.move!, f.rules, true, () => true, true, false, true);
    expect([shot.mock.calls.length, swap.mock.calls.length]).toEqual([0, 0]);
    for (const f of [fixtures.archer, fixtures.swap]) sound.move(f.before, f.move!, f.rules, true, () => true, true);
    expect([shot.mock.calls.length, swap.mock.calls.length]).toEqual([1, 1]);
  } finally { shot.mockRestore(); swap.mockRestore(); }
});
