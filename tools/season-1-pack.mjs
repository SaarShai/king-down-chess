// Writes src/puzzles/season-1.json, the runtime data of the Season 1 Daily Puzzles, from the certified pack
// (gameplay/puzzles/season-1/season-1-250-puzzles.json in the project folder, outside the game repository).
// The runtime data keeps the fields that the judge and the screens read. It removes the FEN strings of the tree
// nodes, the end FEN and the editorial fields (features, props, thresholds, defence turns). A tree node keeps its key
// only where the judge reads it: a node where the Bot is to move (after a turn of the solver) and an end node.
// A difficulty (1, 2 or 3) comes from the seal of the puzzle in its set; the reserve has its own seal.
// src/puzzles/season-1.test.ts proves the data with the engine.
//
// Usage: node tools/season-1-pack.mjs <season-1-250-puzzles.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.argv[2];
if (!source) { console.error('usage: node tools/season-1-pack.mjs <season-1-250-puzzles.json>'); process.exit(2); }
const pack = JSON.parse(readFileSync(source, 'utf8'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'puzzles', 'season-1.json');

/** @type {Map<string, number>} */
const seal = new Map();
for (const set of pack.sets) set.forEach((/** @type {string} */ id, /** @type {number} */ i) => seal.set(id, i + 1));
seal.set(pack.reserve.id, pack.reserve.seal);

/** @param {string} fen */
const side = fen => fen.split(' ')[1];
/** @param {{ key: number, fen: string, moves: Record<string, any> }} node @param {string} solver @returns {{ key?: number, moves: Record<string, any> }} */
const tree = (node, solver) => ({
  ...(side(node.fen) !== solver || !Object.keys(node.moves).length ? { key: node.key } : {}),
  moves: Object.fromEntries(Object.entries(node.moves).map(([lan, child]) => [lan, tree(child, solver)])),
});

/** @param {string} line */
const display = line => line.replace(/\bSky\s+Lift\b/g, 'Lift');
const puzzles = pack.puzzles.map((/** @type {any} */ p) => ({
  id: p.id, title: p.title, category: p.category, difficulty: seal.get(p.id), prompt: p.prompt, fen: p.fen, rules: p.rules,
  base: p.base, turns: p.turns, solutionLans: p.solutionLans, goal: p.goal, explanation: display(p.explanation),
  trap: p.trap.reply ? { lan: p.trap.lan, reply: p.trap.reply, why: display(p.trap.why) } : { lan: p.trap.lan, why: display(p.trap.why) },
  endKey: p.endKey, tree: tree(p.tree, side(p.fen)),
}));
for (const p of puzzles) if (!p.difficulty) throw new Error(`${p.id} is in no set`);
writeFileSync(out, `${JSON.stringify({ version: pack.version, sets: pack.sets, reserve: pack.reserve, puzzles })}\n`);
console.log(`wrote ${out}: ${puzzles.length} puzzles, ${pack.sets.length} sets`);
