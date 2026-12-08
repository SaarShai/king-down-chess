import { createHash } from 'node:crypto';
import { GameRules } from '../../src/game-rules';
import { FAIR_BAND_CARDS, RELEASED_CARDS } from '../../src/content/cards';
import { POWER_NAME, usesAllowed } from '../../src/powers-ui';
import { K, KINGS, LETTERS, TAG_POWER, type Move, NAMES, PLAIN_KINGS, colorOf, parseSq, sqName, typeOf, type CardName, type KingName, type PowerName } from '../../src/rules/engine';
import { POWERS_BALANCED } from '../../src/rules/rules';
import { POOL, toFen, toFenWithImplicitPly } from '../../src/rules/setup';
import { targetOf } from '../../src/interface/play/turn';
import { kingDisplayName } from '../../src/king-label';
import scenes from './scenes.json';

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

function action(move: Move, lan: string) {
  const role = move.pass ? 'pass' : move.shove ? 'shove' : move.swap ? 'swap' : move.drop ? 'drop'
    : move.promo ? 'restore' : move.captures.length > 1 ? 'chain' : move.captures.length
    ? move.from === move.to ? 'shoot' : 'capture' : move.from === move.to ? 'mark' : 'move';
  return { from: sqName(move.from), aim: sqName(targetOf(move)), to: sqName(move.to), role,
    source: move.power ? TAG_POWER[move.power] : 'ordinary', captures: move.captures.map(sqName),
    ...(move.selfRemove && { selfRemove: true }), ...(move.shove && { pushTo: sqName(move.shove.to) }),
    ...(move.drop || move.promo ? { form: LETTERS[(move.drop ?? move.promo)!] } : {}), lan };
}

export function compileGuide(input: Scene[] = scenes) {
  check(input.map(s => s.id).sort().join() === [...subjects].sort().join(), 'live roster changed');
  const entries = input.map(({ id, headline, facts, watchOut, demos, contractDigest, copyDigest }) => {
    check(digest([headline, facts, watchOut]) === copyDigest, id + ' approved wording changed');
    const [section, key] = id.split('/');
    const power = key as PowerName, king = section === 'power' ? kings.find(([, powers]) => powers.includes(power))![0] : undefined;
    const card = section === 'card' ? RELEASED_CARDS.find(c => c.id === key) : undefined;
    const context = new GameRules(section === 'piece' ? {} : { ...POWERS_BALANCED,
      kings: [king ? { king, power } : null, null], hands: [card ? [key as CardName] : [], []] });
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
        const cells = window.map(square => {
          const value = pos.board[square], side = colorOf(value), type = typeOf(value);
          const army = side ? 'black' : 'white', icon = value ? army + '/' + LETTERS[type] : undefined;
          if (icon && !icons[icon]) {
            const art = type === K ? 'king-' + (context.rules.kings[side]?.king ?? PLAIN_KINGS[side]).toLowerCase() : NAMES[type];
            icons[icon] = { label: (side ? 'Black ' : 'White ') + NAMES[type][0].toUpperCase() + NAMES[type].slice(1), image: '/ui/pieces/' + art + (side ? '-b.webp' : '-w.webp') };
          }
          const marks: string[] = [];
          pos.marks?.forEach((mark, by) => {
            if (!mark || (mark.left ?? 1) <= 0 || !value) return;
            if (mark.all && side === by) marks.push('firewall');
            else if (mark.sq === square) marks.push(context.markKind((by ^ 1) as 0 | 1, by as 0 | 1, mark.ward) === 'warded' ? 'ward' : 'freeze');
          });
          return { square: sqName(square), piece: value ? { type: LETTERS[type], side: army } : null, icon, tile: null, marks };
        });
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
    const entry = { id, host: 'GameRules', section, name: name[0].toUpperCase() + name.slice(1), king: king && kingDisplayName(king), cost, icons, demos: recorded };
    check(digest(entry) === contractDigest, id + ' differs from its approved PF48 contract');
    return { ...entry, headline, facts, watchOut };
  });
  return { format: 'field-guide/1', boardSize: 8, windowSize: 5, orientation: 'white-at-bottom', cellOrder: 'rank-descending,file-ascending', entries };
}
