import { newPromotionText } from '../../src/promotion-text';
import { createHash } from 'node:crypto';
import { GameRules } from '../../src/game-rules';
import { FAIR_BAND_CARDS, RELEASED_CARDS } from '../../src/content/cards';
import { POWER_NAME, usesAllowed } from '../../src/powers-ui';
import { K, KINGS, LETTERS, NAMES, colorOf, parseSq, sqName, typeOf, type KingName, type PowerName } from '../../src/rules/engine';
import { action, topicRules, visibleCells } from '../../src/interface/play/field-guide/position';
export { guideRules } from '../../src/interface/play/field-guide/position';
import { POOL, toFen, toFenWithImplicitPly } from '../../src/rules/setup';
import { targetOf } from '../../src/interface/play/turn';
import { kingDisplayName } from '../../src/king-label';
import scenes from './scenes.json';
import { examples, nearTouch, type Example } from './examples';

interface Step {
  fen: string; stateKey: string; origin?: string; legalDigest: string; caption: string; trace: string[];
  attempt?: { from: string; aim: string; source: string; role?: string; form?: string; captures?: string[] };
  play?: string; blocked?: string; marker?: { type: string; square: string };
}
interface Scene {
  id: string; contractDigest: string; copyDigest: string; headline: string; facts: { label: string; text: string }[]; watchOut: string;
  demos: { kind: string; origin: string; tap: string; frames: Step[] }[];
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error('Field Guide: ' + message);
}
const kings = Object.entries(KINGS) as [KingName, readonly PowerName[]][];
const pieces = [...new Set(POOL)].filter(letter => !'PNBRQK'.includes(letter));
const subjects = [...pieces.map(id => 'piece/' + id), ...kings.flatMap(([, ids]) => ids.map(id => 'power/' + id)),
  ...FAIR_BAND_CARDS.map(id => 'card/' + id)];

// Match the PF48 approval receipt, independent of object insertion order.
function digest(value: unknown) {
  const canon = JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  return createHash('sha256').update(canon).digest('hex');
}

export function compileGuide(input: Scene[] = scenes) {
  check(input.map(s => s.id).sort().join() === [...subjects].sort().join(), 'live roster changed');
  const entries = input.map(({ id, headline, facts, watchOut, demos, contractDigest, copyDigest }) => {
    check(digest([headline, facts, watchOut]) === copyDigest, id + ' approved wording changed');
    // The reviewed scene belongs to the original two-square rule, even in a later build.
    const entry = compileEntry(id, demos, id === nearTouch.id ? true : undefined);
    check(digest(entry) === contractDigest, id + ' differs from its approved PF48 contract');
    const shown = id === 'power/March' ? facts.map(f => f.label === 'Promote' ? { ...f, text: newPromotionText } : f) : facts;
    return { ...entry, headline, facts: shown, watchOut };
  });
  return { format: 'field-guide/1', boardSize: 8, windowSize: 5, orientation: 'white-at-bottom', cellOrder: 'rank-descending,file-ascending', entries };
}

/** The reviewed catalogue and the extra positions use the same legal move and drawing checks. */
export function compileBook() {
  const guide = compileGuide();
  // Keep the original scene and its legal moves verifiable. The live book distinguishes promotion from Sacrifice.
  const warnings: Record<string, string> = {
    'piece/L': 'A Paladin never gives check and cannot capture a Guard.',
    'power/Mercy': 'A king with Mercy cannot give check. A king without Mercy can.',
    'power/Flight': 'Land in your half. A pawn cannot land on your first row.',
    'power/Sacrifice': 'You need a lost piece. Sacrifice cannot bring back a pawn or Guard.',
    'card/Sacrifice': 'Sacrifice cannot bring back a pawn or Guard.',
  };
  for (const entry of guide.entries) {
    if (warnings[entry.id]) entry.watchOut = warnings[entry.id];
    if (entry.id === 'card/Firewall') for (const demo of entry.demos) for (const frame of demo.frames) {
      if (frame.caption === 'Firewall protects the friendly army.') frame.caption = 'Firewall protects all your pieces.';
    }
  }
  for (const example of examples) {
    if (example.id.startsWith("card/") && !RELEASED_CARDS.some(c => example.id === "card/" + c.id)) continue;
    const { id, headline, facts, watchOut } = example;
    guide.entries.push({ ...compileEntry(id, example), headline, facts, watchOut });
  }
  const expected = [...subjects, ...Array.from('PNBRQK', key => 'piece/' + key),
    ...RELEASED_CARDS.map(c => 'card/' + c.id).filter(id => !subjects.includes(id))];
  check(guide.entries.map(e => e.id).sort().join() === expected.sort().join(), 'missing or duplicate subject');
  const { id, headline, facts, watchOut } = nearTouch;
  const wall = guide.entries.find(e => e.id === id)!;
  // A match or a puzzle of before the first update opens this page. It says so first.
  const long = { ...wall, facts: [{ label: 'Earlier rules', text: 'In a new match your King reaches only the 8 squares around him.' }, ...wall.facts], deathTouchReach: true };
  const near = { ...compileEntry(id, nearTouch, false), headline, facts, watchOut, deathTouchReach: false };
  const reach = topicRules(id).context.rules.deathTouchReach;
  return { ...guide, entries: guide.entries.map(e => e.id === id ? reach ? long : near : e),
    otherTouch: reach ? near : long };
}

function buildDemo(context: GameRules, e: Example): Scene['demos'] {
  const { id, origin, tap, moves, captions } = e;
  function frame(fen: string, caption: string, trace: string[]): Step {
    const pos = context.fromFen(fen);
    const legal = context.legalMoves(pos).map(m => context.toLan(pos, m)).sort();
    const legalDigest = createHash('sha256').update(legal.join('\n')).digest('hex');
    return { fen, legalDigest, stateKey: id + ':' + fen, caption, trace };
  }
  const start = frame(e.start + ' w - - 0 1', 'Select the marked square.', []);
  start.marker = { type: 'tap', square: tap };
  const frames = [start];
  let pos = context.fromFen(start.fen);
  for (const [index, lan] of moves.entries()) {
    const legal = context.legalMoves(pos);
    const move = legal.find(m => context.toLan(pos, m) === lan);
    check(move && captions[index], id + ' cannot play ' + lan + '. Legal: ' + legal.map(m => context.toLan(pos, m)));
    frames[index].play = lan;
    pos = context.makeMove(pos, move);
    const path = move.pass ? [] : [sqName(move.from), sqName(targetOf(move))];
    frames.push(frame(toFen(pos), captions[index], path));
  }
  const blocked = frame(e.blocked + ' w - - 0 1', e.watchOut, []);
  blocked.blocked = moves[0];
  if (id === nearTouch.id) blocked.attempt = { from: tap, aim: e.cross, source: 'ordinary' };
  blocked.marker = { type: 'cross', square: e.cross };
  return [{ kind: 'signature', origin, tap, frames },
    { kind: 'edge', origin, tap: e.cross, frames: [blocked, ...frames] }];
}

// Use the same rules as the board. Mirror needs one real card to copy in its example.
function compileEntry(id: string, input: Scene['demos'] | Example, deathTouchReach?: boolean) {
  const { section, key, power, king, card, context } = topicRules(id, deathTouchReach);
  const demos = Array.isArray(input) ? input : buildDemo(context, input);
  const name = card?.name ?? (king ? POWER_NAME[power] : NAMES[LETTERS.indexOf(key)]);
  const icons: Record<string, { label: string; image: string }> = {};
  check(demos.length === 2 && demos[0].kind === 'signature' && demos[1].kind === 'edge', id + ' needs a signature and an edge');
  const recorded = demos.map(({ kind, origin, tap, frames }) => {
    let previous: ReturnType<typeof action> | null = null;
    return { kind, tap, frames: frames.map((step, index) => {
      const frameOrigin = step.origin ?? origin, corner = parseSq(frameOrigin);
      const window = Array.from({ length: 25 }, (_, i) => corner + (4 - Math.floor(i / 5)) * 8 + i % 5);
      const pos = context.fromFen(step.fen), legal = context.legalMoves(pos);
      const notation = legal.map(move => context.toLan(pos, move));
      const proof = createHash('sha256').update([...notation].sort().join('\n')).digest('hex');
      check(proof === step.legalDigest, id + ' legal actions changed at ' + step.fen);
      if (step.attempt) {
        const attempt = step.attempt;
        const matches = legal.map((m, i) => action(m, notation[i])).some(m => Object.entries(attempt).every(
          ([key, value]) => JSON.stringify(m[key as keyof typeof m]) === JSON.stringify(value)));
        check(!matches, id + ' blocked action became legal');
      }
      const next = frames[index + 1], lastAction = previous;
      previous = null;
      if (step.play) {
        const matches = legal.filter((_move, i) => notation[i] === step.play);
        check(matches.length === 1 && next && [toFen, toFenWithImplicitPly].some(write => write(context.makeMove(pos, matches[0])) === next.fen), id + ' illegal or changed action ' + step.play);
        previous = action(matches[0], step.play);
      } else if (next) {
        check(step.blocked && !notation.includes(step.blocked) && step.blocked === next.play, id + ' invalid blocked action or counterexample');
      }
      const legalTargets: Record<string, string[]> = {}, outsideWindow: Record<string, number> = {};
      const targets = new Map<number, Set<number>>();
      for (const move of legal) {
        if (!window.includes(move.from)) continue;
        const set = targets.get(move.from) ?? new Set<number>();
        set.add(targetOf(move)); targets.set(move.from, set);
      }
      for (const [square, set] of targets) {
        const visible = [...set].filter(s => window.includes(s)).map(sqName).sort();
        legalTargets[sqName(square)] = visible;
        outsideWindow[sqName(square)] = set.size - visible.length;
      }
      const cells = visibleCells(context, pos, window, icons);
      const outsideKings = [...pos.board].flatMap((v, square) => typeOf(v) === K && !window.includes(square)
        ? [{ square: sqName(square), side: colorOf(v) ? 'black' : 'white' }] : []);
      const facts = { ...(pos.free && { free: true }), ...(pos.used && { spent: pos.used }),
        ...(pos.haste !== undefined && { follow: sqName(pos.haste) }), ...(pos.lost && { reserve: Array.from(pos.lost) }) };
      return { phase: kind === 'signature' ? kind : index === 0 ? 'cannot' : index === 1 ? 'counterexample' : 'result',
        stateKey: step.stateKey, fen: step.fen, inCheck: context.inCheck(pos), facts, nextAction: previous, lastAction, caption: step.caption, cells, origin: frameOrigin, legalTargets, outsideWindow, outsideKings,
        marker: step.marker ?? null, ...(step.attempt && { attempt: step.attempt }), trace: step.trace, turn: pos.turn ? 'black' : 'white',
        nextFrame: next ? index + 1 : null, transition: next ? step.play ? 'play' : 'reset' : 'finish' };
    }) };
  });
  const second = context.fromFen(demos[0].frames[1].fen);
  const uses = king ? usesAllowed(power, context.rules) : 1;
  const cost = section === 'piece' ? undefined : { resource: card ? 'hand' : !uses ? 'passive' : 'charges',
    tempo: !uses ? 'continuous' : second.free ? 'free' : second.haste !== undefined ? 'followUp' : 'turn', uses: uses ?? 0 };
  return { id, host: 'GameRules', section, name: name[0].toUpperCase() + name.slice(1), king: king && kingDisplayName(king), cost, icons, demos: recorded };
}
