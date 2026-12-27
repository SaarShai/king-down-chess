import { expect, it } from 'vitest';
import { Game } from '../../game';
import { GameRules } from '../../game-rules';
import { cardName, offered } from '../../powers-ui';
import { cardPlayback } from '../../render/effects/card';
import { CRASH_END, CRASH_HIT, crashPose, crashRecoil } from '../../render/pixel/crash-landing';
import { parseSq } from '../../rules/engine';
import { decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript } from '../../rules/transcript';
import { face } from './rival/card-play';
import { cardPicture } from './card-picture';
import { diagramFor, learningEntry } from './learning';
import { previewMarks } from './marks';
import { cardArt, setPixelArt } from './piece-art';
import { cardLine, freeCard } from './texts';

it('teaches a paid landing between two marked enemies for either player', () => {
  const subject = { kind: 'card', id: 'CrashLanding' } as const;
  expect(cardName(subject.id)).toBe('Crash Landing');
  const limited = new GameRules({ guardNoCapital: true, guardNoSecondRank: true });
  expect(learningEntry(subject, limited).limits).toMatch(/centre squares.*second row/);
  expect(cardLine(subject.id)).toMatch(/^Fly [^.]+\.$/);
  for (const side of [0, 1] as const) {
    const { rules, frames } = diagramFor(subject, side);
    const { move, before, after } = frames[0];
    expect(move?.power).toBe('crashlanding');
    expect(offered(move!, null)).toBe(false);
    expect(offered(move!, 'crashlanding')).toBe(true);
    expect(freeCard(move!.power, rules.rules)).toBe(false);
    expect(learningEntry(subject, rules).limits).toContain('Diagonals');
    const marks = previewMarks(rules, before, [move!], move!.to);
    expect(marks.rings.filter(r => r.role === 'landing')).toHaveLength(2);
    expect(after.turn).not.toBe(side);
    const effect = cardPlayback(rules, before, move!)!;
    expect(effect.duration).toBeGreaterThan(0);
    expect(effect.position(1).board).toEqual(after.board);
  }
});

it('uses the painting at both sizes, winds up, leaves the board, then lands once', () => {
  expect(face({ via: null, name: 'CrashLanding' })).toMatchObject({ art: 'ui/cards/crashlanding.webp', title: 'Crash Landing' });
  expect(face({ via: null, name: 'GiftRing' })).toMatchObject({ art: 'ui/cards/giftring.webp', title: 'Gift Ring' });
  setPixelArt(true);
  try {
    expect(cardPicture('ui/cards/crashlanding.webp')).toBe('/ui/pixel-art/card-crashlanding-small.webp');
    expect(cardArt('/ui/cards/crashlanding.webp')).toBe('/ui/pixel-art/card-crashlanding.webp');
  } finally { setPixelArt(false); }
  expect(crashPose(210).crouch).toBe(true);
  expect(crashPose(500).overGap).toBe(false);
  expect(crashPose(530).lift).toBeGreaterThan(8 * 69);
  expect(crashPose(860)).toMatchObject({ mark: true, lift: 360 });
  expect(crashPose(935).lift).toBe(180);
  expect([1, 2, 3, 4].map(d => crashRecoil(CRASH_HIT + 140, d))).toEqual([11, 5, 2, 0]);
  expect(crashRecoil(CRASH_END, 1)).toBe(0);
  expect(crashPose(CRASH_HIT)).toMatchObject({ overGap: true, flash: true, lift: 0 });
  expect(crashPose(CRASH_END)).toMatchObject({ mark: false, front: false, crouch: false, lift: 0 });
});

it('reads the landing back from text and a replay code and restores it on undo', () => {
  const game = new Game('RNBQKBNR', { hands: [['CrashLanding'], []] });
  expect(game.playLan(['e2-e4', 'c7-c6', 'Nb1-c7!CL'])).toBe(3);
  for (const data of [parseTranscript(formatTranscript(game)), decodeReplayCode(encodeReplayCode(game))]) {
    const back = replayTranscript(data);
    expect(back.pos.board).toEqual(game.pos.board);
    expect(back.pos.used).toEqual(game.pos.used);
    back.undo();
    expect(back.legal.some(m => m.from === parseSq('b1') && m.to === parseSq('c7') && m.power === 'crashlanding')).toBe(true);
  }
});
