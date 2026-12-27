import { captureWords } from '../capture-words';
import { judge as assess, bandOf } from './judge';
import * as copy from './text';
import { limit } from './model';
import { BLOCKS as rules, whenWords as when, type Block, type Part } from './vocab';
export { BODY, EVENT_WHENS, GROUPS, LIKE, MORE_WHENS, TOP_WHENS, choiceText, validDoes, whenChoices, whenOk, type Group, type Part } from './vocab';

// The enforcement worker also bundles the Workshop rule table. Keep its keys and archive intact.
export const limitWords: typeof limit = d => {
  const message = limit(d);
  return message && captureWords(message);
};
export const whenWords: typeof when = w => captureWords(when(w));
const partWords = (part: Part): Part => typeof part === 'string' ? captureWords(part) : { ...part, text: captureWords(part.text) };
const label = { cannotTake: 'No capture…', cannotBeTaken: 'Protected' };
export const BLOCKS: readonly Block[] = rules.map(b => ({
  ...b,
  title: captureWords(b.title),
  label: b.a === 'cannotTake' || b.a === 'cannotBeTaken' ? label[b.a] : captureWords(b.label),
  example: b.a === 'chain' ? 'After moving to capture, it can capture again from there.' : captureWords(b.example),
  needs: b.needs && (d => {
    const message = b.needs!(d);
    if (!message) return null;
    if (b.a === 'chain') return 'It needs a square where it can move to capture.';
    return message === 'It takes nothing already.' ? 'It already cannot capture.' : captureWords(message);
  }),
  head: b.head && (r => b.head!(r).map(partWords)),
  say: r => b.say(r).map(partWords),
  short: r => captureWords(b.short(r)),
}));
export const blockOf = (a: Block['a']): Block => BLOCKS.find(b => b.a === a)!;

// The Bot's evaluator imports the judge and rule sentences as well. Translate only generated phrases.
export const judge: typeof assess = d => {
  const v = assess(d);
  return {
    ...v, note: v.note.replace('computer games', 'Bot games'), blocked: captureWords(v.blocked), line: captureWords(v.line),
    flags: v.flags.map(f => ({ ...f, line: captureWords(f.line), evidence: captureWords(f.evidence).replace('A guard in an army', 'A Guard in a lineup') })),
  };
};
export const ruleParts: typeof copy.ruleParts = (r, editor) => copy.ruleParts(r, editor).map(partWords);
export const ruleText: typeof copy.ruleText = r => copy.partsText(ruleParts(r));
export const lineParts: typeof copy.lineParts = r => {
  const { after, line, say } = copy.lineParts(r);
  return { after, line: line.map(partWords), say: say.map(partWords) };
};
export const whenLabel: typeof copy.whenLabel = (w, like) => captureWords(copy.whenLabel(w, like));
export const lawsOf: typeof copy.lawsOf = rules => copy.lawsOf(rules).map(([name, line, on]) =>
  [name, name === '50-move draw' ? 'Draw after 100 actions without a capture or pawn move.' : line, on]);
export const describe: typeof copy.describe = d => {
  const { moves, takes: old, special } = copy.describe(d);
  const takes = captureWords(old).replace(/^the same squares/, 'on the same squares'), rules = special.map(captureWords);
  return { moves, takes, special: rules, summary: [`Moves ${moves}`, takes.startsWith('Shoots') ? takes : `Captures ${takes}`, ...rules].join(' ') };
};
export const designText: typeof copy.designText = (d, v, link) => {
  const t = describe(d), band = bandOf(v);
  const parts = [`squares: moves ${t.moves.replace(/\.$/, '')}; captures ${t.takes.replace(/\.$/, '')}`,
    ...d.rules.map(r => `${captureWords(blockOf(r.does.a).matrix)}: ${ruleText(r).replace(/\.$/, '')}`)];
  return [d.name, `Moves: ${t.moves}`, `Captures: ${t.takes}`, ...t.special.map(s => `Special: ${s}`), `About ${copy.pawns(v.worth.point)}. ${band}.`, '',
    `| ${d.name} | piece | ${parts.join(' · ')} | ${v.worth.point.toFixed(2)} | ${band.toLowerCase()} |`, '', link].join('\n');
};
