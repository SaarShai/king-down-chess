import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { describe, expect, it } from 'vitest';
import { LETTERS, S, colorOf, sqName, typeOf, type Move } from '../../rules/engine';
import { RELEASED_CARDS } from '../../content/cards';
import { Game } from '../../game';
import { blockedReason, refusalReason, unsafeTarget } from '../play/help/reasons';
import { DraftTurn, isDirect } from '../play/turn';
import { YIELD_BEHIND } from '../play/yield';
import { materialLead } from '../../ai/bot-sight';
import { CLIPS } from './clips';
import { FONT } from './draw';
import { cardCrop } from './draw-cards';
import { compile, tagOf, type Clip } from './script';

const byId = (id: string) => CLIPS.find(c => c.id === id)!;

// The match's own tap, card press and staging, so that a clip shows only taps that work there.
const file = new URL('../play/main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const names = ['tap', 'bite', 'keepChosen', 'pressResource', 'stage', 'afterStage'];
const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
const noop = () => {};
function match(clip: Clip) {
  const script = compile(clip), game = new Game('RNBQKBNR', script.rules.rules); game.load(script.start);
  const scope: any = {
    playCardLift: () => false,
    game, draft: new DraftTurn(game), isDirect, S, colorOf, typeOf, sqName, blockedReason, refusalReason, unsafeTarget, player: 0, cpu: () => 1, selected: null, inspected: null, shown: null, ended: false, thinking: false,
    refuse: noop, asked: [], showChoice: (_square: number, options: unknown[]) => { if (!clip.beats.some(b => b[1][0] === '=')) throw new Error('the match asks which move'); scope.offered = scope.asked = options; }, cardCondition: noop, onlineActive: false, enemyRule: noop, PLAIN_KINGS: [], nameOf: noop, reading: 'normal', notice: '', gameHelp: null, arrangement: null, fault: null,
    resources: [], text: {}, sideText: {}, gameWords: (s: string) => s, readingText: {}, opponentLines: {}, saveBlocked: () => false, armedResource: () => null, lockedLine: noop, stagedLine: noop, readHints: () => new Set(['x']), subjectKey: () => 'x', paperSkin: { playFlap: noop },
    hitAgain: () => false, whereLine: () => '', armedCost: noop, armedStep: noop, cancelLine: noop, skipBoard: noop, clearChoice: noop, update: noop, announce: noop, cue: noop, pulse: noop, later: noop, shake: noop, stepLine: noop, markHintSeen: noop, playingAction: null, gauntletPrompt: false,
    coach: null, endSeal: noop, cells: [], choice: [], arena: { tap: noop, target: noop }, trySpotlight: null, gauntletRun: null, freezeArmed: () => false, swapInRow: () => false, dropping: false, pixel: () => false, learningEntry: () => ({ short: '' }), drama: { staged: noop }, showSavedEdit: noop, refusalForTap: () => '',
  };
  runInNewContext(code, scope); return { script, game, scope };
}

describe.each(CLIPS.map(c => [c.id, c] as const))('lesson clip %s', (_id, clip) => {
  it('takes 5 to 10 seconds, and its data is small', () => {
    expect(clip.ms).toBeGreaterThanOrEqual(5000);
    expect(clip.ms).toBeLessThanOrEqual(10_000);
    expect(JSON.stringify(clip).length).toBeLessThan(6 * 1024);
  });

  it('plays in the match with the same taps', () => {
    const { script, game, scope } = match(clip); let shown = 0;
    const board = () => String(scope.draft.position.board);
    for (const beat of clip.beats) {
      if (beat[1] === 'foe') { game.play(game.legal.find(m => game.context.toLan(game.pos, m) === beat[2])!); scope.draft = new DraftTurn(game); expect(game.status).toBe(script.same.length && beat === clip.beats.at(-1) ? 'drawRepetition' : 'playing'); }
      else if (beat[1] === 'end') {
        expect(scope.draft.canFinish).toBe(true); scope.draft.commit(); scope.selected = scope.inspected = null;
        if (clip.yields) expect(materialLead(game.pos, 0)).toBeGreaterThanOrEqual(YIELD_BEHIND);
        const over = script.ends.find(e => e.at === beat[0] + 250); expect(game.status).toBe(over ? over.mate ? 'checkmate' : 'stalemate' : 'playing');
      }
      else if (beat[1] === 'undo') { expect(scope.draft.length).toBe(1); scope.draft.undo(); scope.selected = scope.inspected = null; }
      else if (beat[1][0] === '=') scope.stage(scope.asked.find((m: { promo: number }) => LETTERS[m.promo] === beat[1][1]));
      else if (beat[1] === 'again') { game.load(script.start); scope.draft = new DraftTurn(game); }
      else {
        const tap = script.taps.find(t => t.at === beat[0])!, chosen = scope.selected, before = board();
        if (tap.square !== undefined) scope.tap(tap.square);
        else scope.pressResource({ key: tagOf(tap.spot === 'power' ? clip.kings![0]!.power : tap.spot as never), side: 0, card: clip.hand ? 0 : null, subject: { kind: clip.hand ? 'card' : 'power', id: tap.spot }, control: { dataset: {} }, short: '' });
        if (tap.rests) { // the figure cannot move now, or the card stays in the hand
          expect(board()).toBe(before); expect(scope.draft.armed).toBe(null); if (tap.square !== undefined) expect(scope.draft.options(tap.square)).toEqual([]); continue;
        }
        if (tap.no !== undefined) { // a figure that cannot help in check is chosen, but has no marks; an enemy that is no target lets my figure go
          expect(board()).toBe(before); expect(scope.selected, `chosen after the refusal on ${tap.spot}`).toBe(tap.no === tap.square ? tap.square : tap.frees ? null : chosen); if (tap.no === tap.square) expect(scope.draft.options(tap.square)).toEqual([]); continue;
        }
        if (script.picks.some(p => p.at === beat[0])) { expect(board(), 'the pawn waits for the choice').toBe(before); expect(scope.offered.map((m: Move) => m.promo)).toEqual(script.picks[0].types); continue; }
        const mark = script.marks.find(m => m.from === beat[0]);
        if (mark?.asks) { expect(scope.asked.map((m: { promo: number }) => m.promo)).toEqual(mark.asks); continue; }
        if (mark) { expect(scope.selected ?? undefined, `chosen after ${tap.spot}`).toBe(mark.selected); continue; }
      }
      // After each move the match has the same board as the clip.
      const play = script.plays.filter(p => p.at <= beat[0] + 90).at(-1);
      if (play) { expect(board(), `the board after ${beat[1]}`).toBe(String(play.after.board)); shown = script.plays.indexOf(play) + 1; }
    }
    expect(shown).toBe(script.plays.length);
  });
});

describe('each released card has a clip that starts at the card, or at the medal of the same power', () => {
  const has = (id: string) => CLIPS.some(c => c.beats.some(b => b[1] === id || b[1] === 'power' && c.kings?.[0]?.power === id));
  // Made on another branch tonight. When its clip is here, the test of the card runs by itself.
  const LATER = ['Haste', 'Flight', 'Sacrifice', 'March', 'Leap'];
  for (const { id, name } of RELEASED_CARDS) if (has(id) || !LATER.includes(id)) it(name, () => { expect(has(id), `${name} has no clip`).toBe(true); }); else it.todo(`${name} has no clip yet`);
});

describe('a clip cannot teach a false move', () => {
  const broken = (id: string, change: Partial<Clip>) => () => compile({ ...byId(id), ...change });
  it('stops at a card or a figure that can be used, and at a choice that the game does not offer', () => {
    expect(broken('rest', { beats: [[700, 'Freeze', 'no']] })).toThrow('can be used');
    expect(broken('rally', { beats: [[800, 'Rally'], [1700, 'b1'], [2600, 'b3'], [4300, 'd2', 'no']] })).toThrow('can be used');
    expect(broken('morph', { beats: [[800, 'MorphP'], [1700, 'c2'], [3000, '=Q']] })).toThrow('does not ask');
  });
  it('stops at a capture that the rules do not allow', () => {
    expect(broken('archer', { beats: [[1000, 'd3'], [2300, 'd4']] })).toThrow('does nothing');
  });
  it('stops at a tap that lets the chosen figure go', () => {
    expect(broken('strike', { beats: [[800, 'c2'], [1900, 'Strike'], [2800, 'c2'], [4600, 'f2']] })).toThrow('lets it go');
  });
  it('stops when the shield is not what saves the figure', () => {
    expect(broken('icewall', { beats: [[1200, 'power'], [2200, 'e3'], [3500, 'end'], [4300, 'foe', 'Qb3-b2', 'f2']] })).toThrow('without the shield either');
    expect(broken('icewall', { beats: [[1200, 'f2'], [2200, 'f4'], [3500, 'end'], [4300, 'foe', 'Qb3-b2', 'e3']] })).toThrow('nothing stops it');
  });
  it('stops at a refusal that the rules do not give', () => {
    expect(broken('strike', { beats: [[800, 'c2'], [1900, 'Strike'], [3900, 'c4', 'no']] })).toThrow('is legal');
    expect(broken('darkness', { beats: [[900, 'c2'], [2000, 'e4', 'no']] })).toThrow('not legal in chess either');
  });
  it('stops at a square where the game asks: capture or push', () => {
    expect(broken('ogre', { fen: '7k/8/8/8/8/2P5/2Or4/7K w - - 0 1' })).toThrow('the game asks which');
  });
  it('stops at a false threat and at an End turn without a move', () => {
    expect(broken('icewall', { threat: ['b3', 'f2'] })).toThrow('cannot capture');
    expect(broken('archer', { beats: [[500, 'end']] })).toThrow('no move to end');
  });
  it('stops at an Undo of a good move or after End turn, and at a new start before the game ends', () => {
    expect(broken('turn', { beats: [[900, 'b1'], [1800, 'c2'], [3600, 'undo']] })).toThrow('was good');
    expect(broken('turn', { beats: [[900, 'b1'], [1800, 'b4'], [3000, 'end'], [3600, 'undo']] })).toThrow('cannot be undone');
    expect(broken('draw', { beats: [[700, 'd7'], [1400, 'd6'], [2300, 'end'], [4900, 'again']] })).toThrow('has not ended');
  });
  it('stops at a tap on a figure that check does not stop', () => {
    expect(broken('check', { beats: [[1700, 'd1', 'no'], [3400, 'c2']] })).toThrow('not check that stops it');
    expect(sqName(compile(byId('check')).checks[0].from)).toBe('d4');
    expect(compile(byId('king')).taps.find(t => t.no !== undefined)!.by!.map(sqName)).toEqual(['e4']);
  });
  it('stops at a clock that has run out, at a move after the third time, and at a resignation', () => {
    expect(broken('clock', { clock: 1000 })).toThrow('the clock has run out');
    expect(compile(byId('clock')).out).toBeLessThan(byId('clock').ms);
    expect(broken('repeat', { beats: [...byId('repeat').beats, [8200, 'd1']] })).toThrow('third time');
    expect(broken('crown', { beats: [] })).toThrow('after a turn');
    const crown = compile(byId('crown'));
    expect(crown.taps.at(-1)?.spot).toBe('end');
    expect(crown.offer!.until).toBeLessThan(byId('crown').ms);
  });
  it('has a letter in its font for each letter that it draws', () => {
    for (const clip of CLIPS) for (const line of clip.say ?? []) expect([...line].filter(letter => !FONT[letter]), `${clip.id}: ${line}`).toEqual([]);
  });
  it('offers lineup pieces without requiring a queen and keeps the older four choices', () => {
    const row = byId('promotion');
    expect(compile(row).picks[0].types.map(type => LETTERS[type]).join('')).toBe('RBAG');
    expect(compile({ ...row, promotionSet: 'standard' }).picks[0].types.map(type => LETTERS[type]).join('')).toBe('QRBN');
  });
  it('has the words of the match', () => {
    const words = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8'), drawn = words('./draw-pieces.ts');
    expect(drawn).not.toContain('Play on');
    expect(drawn).not.toContain('Win now');
    for (const [word, path] of [['You win', '../play/texts.ts'], ['Time ran out', '../play/texts.ts']]) { expect(words(path).toLowerCase()).toContain(word.toLowerCase()); expect(drawn).toContain(word); }
  });
  it('draws the line from the friend that lends the move', () => {
    const script = compile({ ...byId('mimic'), fen: '7k/8/8/8/1N6/8/3R4/1B5K w - - 0 1', beats: [[1000, 'Mimic'], [2000, 'd2'], [3300, 'e3']] });
    expect(sqName(script.marks.at(-1)!.lender!)).toBe('b1');
  });
});

it('frames the horse from the wide Gift Ring picture in a 44 by 58 lesson card', () => {
  const [x, y, w, h] = cardCrop('GiftRing');
  expect(w * 58).toBe(h * 44);
  expect(x).toBeLessThanOrEqual(128);
  expect(x + w).toBeGreaterThanOrEqual(290);
  expect(y).toBeLessThanOrEqual(6);
  expect(y + h).toBeGreaterThanOrEqual(218);
  expect(cardCrop('SkyLift')).toEqual([58, 6, 44, 58]);
});
