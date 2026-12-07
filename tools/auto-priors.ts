// Day-0 priors as a Markdown table: the default rules, then (with --rule flags) a changed rule set.
// `node_modules/.bin/tsx tools/auto-priors.ts [--rule ogreStep2=true] [--rule design=<share code>] [--tables]`
// --tables prints the probed tables of O, C and V, rank 8 first, for the written-out copy in src/ai/auto-priors.ts.
// --calibrate refines the Day-0 values from a small self-play sample and prints before and after:
// `tsx tools/auto-priors.ts --calibrate [--games 8] [--depth 2] [--fit OT] [--back RNBTKBNR] [--seed 1] [--rule …]`
// A design (--rule design=…) plays only when --back puts T on the board.
// A king power or a hand (--rule kings=…, --rule hands=…) goes on the Play rules of its mode; --ruleBase defaults keeps
// DEFAULT_RULES under it (src/sim/rule-base.ts).
import { parseRule, ruleDiff, type Rules } from '../src/rules/rules';
import { PIECES } from '../src/rules/registry';
import { SHIPPED_VALUES } from '../src/ai/piece-values';
import { autoPriorTable, fitPriorWeights, probedPst, type AutoPrior } from '../src/ai/auto-priors';
import { withRules } from '../src/rules/rule-context';
import { MAX_GAMES, refinePriors } from '../src/ai/auto-priors-calibrate';
import { playsKingOrHand, resolvedPatch, RULE_BASES, type RuleBase } from '../src/sim/rule-base';

const args = process.argv.slice(2);
let changed: Partial<Rules> = {}, tables = false, calibrating = false, ruleBase: RuleBase = 'product';
const cal: { games: number; depth: number; seed: number; fit?: string; backRank?: string } = { games: 8, depth: 2, seed: 1 };
const int = (flag: string, text: string | undefined, max: number): number => {
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1 || n > max) { console.error(`${flag} wants an integer from 1 to ${max}`); process.exit(2); }
  return n;
};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--rule' && args[i + 1]) changed = { ...changed, ...parseRule(args[++i]) };
  else if (args[i] === '--tables') tables = true;
  else if (args[i].startsWith('--rule=')) changed = { ...changed, ...parseRule(args[i].slice(7)) };
  else if (args[i] === '--calibrate') calibrating = true;
  else if (args[i] === '--games') cal.games = int('--games', args[++i], MAX_GAMES);
  else if (args[i] === '--depth') cal.depth = int('--depth', args[++i], 6);
  else if (args[i] === '--seed') cal.seed = int('--seed', args[++i], 2 ** 31);
  else if (args[i] === '--fit' && args[i + 1]) cal.fit = args[++i];
  else if (args[i] === '--back' && args[i + 1]) cal.backRank = args[++i];
  else if (args[i] === '--ruleBase' && RULE_BASES.includes(args[i + 1] as RuleBase)) ruleBase = args[++i] as RuleBase;
  else { console.error(`unknown argument "${args[i]}"; use --rule key=value, --ruleBase product|defaults, --tables or --calibrate`); process.exit(2); }
}
// Only a king power or a hand has a base to choose: the pieces row of the Play rules is DEFAULT_RULES.
if (playsKingOrHand(changed)) changed = resolvedPatch(changed, ruleBase);

if (calibrating) {
  const r = refinePriors({ ...cal, rules: changed });
  const rp = r.report;
  console.log(`\n### Calibrated Day-0 values\n`);
  console.log(`${rp.games} games at depth ${cal.depth} (seed ${cal.seed}), ${rp.plies} plies; White ${rp.results.white}, draw ${rp.results.draw} (${rp.cut} cut at the ply cap), Black ${rp.results.black}.`);
  if (rp.cut * 2 > rp.games) console.log('More than half the games were cut at the ply cap: each counts as a draw, which pulls every value down. Trust the change less.');
  console.log(`${r.n} quiet positions kept of ${rp.seen} (in check ${rp.inCheck}, not quiet ${rp.noisy}); ${r.steps} Newton steps; loss ${r.loss0.toFixed(4)} -> ${r.loss1.toFixed(4)}; ${r.seconds.toFixed(1)} s.\n`);
  console.log('| letter | Day-0 | calibrated | change |');
  console.log('|---|---|---|---|');
  for (const [l, m] of Object.entries(r.moved)) console.log(`| ${l} | ${m.prior} | ${m.value} | ${m.delta >= 0 ? '+' : ''}${m.delta} |`);
  if (!Object.keys(r.moved).length) console.log('| - | - | - | no letter to fit: name one with --fit, or put O, C, V or T on the board with --back |');
} else printPriors();

function printPriors(): void {

const fit = fitPriorWeights();
const shipped = (p: AutoPrior): string => {
  const d = PIECES.find(x => x.letter === p.letter && x.id === p.id);
  return d?.type ? String(SHIPPED_VALUES[d.type]) : '-';
};
const kind = (p: AutoPrior): string => (p.letter in fit.target ? 'fitted' : p.letter === 'P' ? 'anchor' : 'seeded');
const f2 = (x: number): string => x.toFixed(2);

function print(title: string, rows: AutoPrior[], base?: AutoPrior[]): void {
  console.log(`\n### ${title}\n`);
  console.log(`| letter | name | shipped | kind | Day-0 |${base ? ' change |' : ' leave-one-out |'} captures | quiet (empty) | table min | table max |`);
  console.log(`|---|---|---|---|---|---|---|---|---|---|`);
  for (const p of rows) {
    const other = base ? (() => { const b = base.find(x => x.id === p.id); return b ? `${p.value - b.value >= 0 ? '+' : ''}${p.value - b.value}` : 'new'; })()
      : p.letter in fit.loo ? String(Math.round(fit.loo[p.letter])) : '-';
    console.log(`| ${p.letter} | ${p.name} | ${shipped(p)} | ${kind(p)} | ${p.value} | ${other} | ${f2(p.features.take + p.features.shot)} | ${f2(p.features.quiet0)} | ${Math.min(...p.pst)} | ${Math.max(...p.pst)} |`);
  }
}

console.log(`Weights (pawns): intercept ${f2(fit.weights[0])}, captures ${f2(fit.weights[1])}, quiet ${fit.weights[2].toFixed(3)}.`);
const base = autoPriorTable({});
print('Default rules', base);
if (Object.keys(changed).length) {
  const diff = ruleDiff({ ...changed });
  const label = Object.entries(diff).map(([k, v]) => `${k}=${k === 'design' ? 'design' : JSON.stringify(v)}`).join(', ');
  print(`Changed rules: ${label}`, autoPriorTable(changed), base);
}
if (tables) withRules({}, () => {
  for (const p of PIECES.filter(x => x.eval.table === 'auto')) {
    const t = probedPst(p.type!), rows: string[] = [];
    for (let r = 7; r >= 0; r--) rows.push(Array.from(t.slice(r * 8, r * 8 + 8), x => String(x).padStart(3)).join(','));
    console.log(`\n${p.letter}:\n${rows.join(',\n')},`);
  }
});
}
