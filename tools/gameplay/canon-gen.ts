import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { GameRules } from '../../src/game-rules';
import { DEFAULT_DEAL, DEAL_CARDS } from '../../src/content/cards';
import { LETTERS, NAMES, parseSq } from '../../src/rules/engine';
import { CANON, gameConfig } from '../../src/rules/game-config';
import { CARDS_LIST, KINGS_LIST, PIECES, POWERS_LIST } from '../../src/rules/registry';
import { ALL_CARDS, BUILT, DEFAULT_RULES, KINGS, POWERS_BALANCED, type CardName, type Rules } from '../../src/rules/rules';
import { POOL } from '../../src/rules/setup';
import { HOOKS, matrixCards } from '../rules-matrix/factors';
import { HOOK_FIXTURES, mirrorFixture } from '../rules-matrix/fixtures-hooks';
import { ITEM_STEPS, LAYERS, STATUS_STEPS, itemLayers, statusLayers, verifyAnchors } from '../rules-matrix/layers';
import { TREE_CONTRACT_FILE, canonicalJson, contractText, modeContract } from '../rules-matrix/mode-contract';
import { ROOT, readOptional, sourceStamp } from './source';

function inspect(fen: string, rules: Partial<Rules> = {}) {
  const game = new GameRules(rules);
  const pos = game.fromFen(fen);
  const moves = game.legalMoves(pos);
  const find = (lan: string) => moves.find(move => game.toLan(pos, move) === lan);
  return { game, pos, moves, find };
}

const balancedHand = (...cards: CardName[]) => gameConfig('play').rules('cards', [null, null], [cards, []]);

function observations() {
  const checks: { id: string; pass: boolean }[] = [];
  const check = (id: string, actual: unknown, expected: unknown) =>
    checks.push({ id, pass: isDeepStrictEqual(actual, expected) });
  check('catalog/piece-slots', PIECES.map(p => [p.letter, p.name, p.type]), [...LETTERS.slice(1)].map((letter, i) => [letter, NAMES[i + 1], i + 1]));
  check('catalog/pool-counts', PIECES.map(p => p.canon.poolCount), PIECES.map(p => [...POOL].filter(letter => letter === p.letter).length));
  check('catalog/king-powers', KINGS_LIST.map(k => [k.id, k.powers]), Object.entries(KINGS));
  check('catalog/power-order', POWERS_LIST.map(p => p.id), BUILT);
  check('catalog/card-slots', CARDS_LIST.map(c => [c.id, c.hashSlot]), ALL_CARDS.map((id, slot) => [id, slot]));
  check('catalog/released-deal', CANON.releasedDeal, DEAL_CARDS);
  check('catalog/default-deal', CANON.fairBand, DEFAULT_DEAL);
  check('matrix/mode-contract', readOptional(TREE_CONTRACT_FILE) === contractText(), true);
  const expectedItems = [...HOOKS.map(id => `hook:${id}`), ...BUILT.map(id => `power:${id}`), ...matrixCards({ CARDS_LIST }).map(({ id }) => `card:${id}`)];
  check('matrix/item-coverage', [...Object.keys(ITEM_STEPS)].sort(), expectedItems.sort());
  const anchors = verifyAnchors(file => readFileSync(join(ROOT, file), 'utf8'));
  check('matrix/anchors', anchors.map(({ step, count }) => ({ id: step.id, count })), []);

  for (const id of ['shove', 'swap', 'selfRemove']) {
    const base = HOOK_FIXTURES.find(f => f.id === id);
    if (!base) { check(`matrix/fixture/${id}`, false, true); continue; }
    for (const fx of [base, mirrorFixture(base)]) {
      const probe = inspect(fx.fen, gameConfig('play').rules(fx.mode, fx.kings ?? [null, null], fx.hands ?? [[], []]));
      const move = probe.find(fx.lan[0]);
      const after = move && probe.game.makeMove(probe.pos, move).board;
      const applied = after && (move.shove ? after[move.shove.to] === probe.pos.board[move.shove.from]
        : move.swap ? after[move.from] === probe.pos.board[move.to]
          : id === 'selfRemove' && after[move.to] === 0);
      check(`engine/${fx.id}`, applied, true);
    }
  }
  check('engine/no-pawn-shove-to-edge', !!inspect('k7/4P3/4O3/8/8/8/8/K7 w - - 0 1').find('Oe6>e7-e8'), false);
  check('engine/no-pawn-swap-to-edge', !!inspect('k7/8/8/8/8/8/3P4/3MK3 w - - 0 1').find('Md1<>d2'), false);
  const control = inspect('4k3/8/8/8/8/2n5/8/NL2K3 w - - 0 1', balancedHand('Control'));
  const capture = control.find('Lb1xc3!O');
  check('engine/paladin-removal-with-control', capture && control.game.makeMove(control.pos, capture).board[parseSq('c3')], 0);
  const checked = inspect('4r2k/8/8/8/8/8/8/R3K3 w - - 0 1', balancedHand('Freeze', 'IceWall'));
  check('engine/no-marks-in-check', [checked.game.inCheck(checked.pos), checked.moves.some(m => m.power === 'freeze' || m.power === 'ward')], [true, false]);
  const freeze = inspect('4k3/8/8/4a3/8/8/4K3/8 w - - 99 60', balancedHand('Freeze'));
  const mark = freeze.find('!F:e5');
  const marked = mark && freeze.game.makeMove(freeze.pos, mark);
  check('engine/free-freeze', marked && [marked.turn, marked.halfmove, marked.used?.[0]], [freeze.pos.turn, 99, 1]);
  check('engine/frozen-archer-still-attacks', marked && freeze.game.legalMoves(marked)
    .some(m => freeze.game.toLan(marked, m) === 'Ke2-e3'), false);
  const hold = inspect('1n2k3/8/8/8/8/8/8/R3K3 w - - 0 1', balancedHand('Freeze'));
  const holdMark = hold.find('!F:b8');
  const held = holdMark && hold.game.makeMove(hold.pos, holdMark);
  const pass = held && hold.game.legalMoves(held).find(m => m.pass);
  const reply = held && pass && hold.game.makeMove(held, pass);
  const replies = reply ? hold.game.legalMoves(reply) : [];
  const kingStep = reply && replies.find(m => hold.game.toLan(reply, m) === 'Ke8-d8');
  check('engine/freeze-lasts-through-reply', reply && kingStep && [
    replies.some(m => m.from === parseSq('b8')), !!hold.game.makeMove(reply, kingStep).marks?.[0],
  ], [false, false]);
  const strike = inspect('4k3/8/8/8/8/8/QN6/4K3 w - - 0 1', balancedHand('Strike'));
  check('engine/strike-adds-only-new-destinations', ['Qa2-a3', 'Qa2-a3!', 'Nb2-b3', 'Nb2-b3!'].map(lan => !!strike.find(lan)),
    [true, false, false, true]);
  const march = inspect('4k3/8/8/8/8/3P4/2P5/4K3 w - - 0 1', balancedHand('March'));
  check('engine/march-card-off-start-rank', march.moves.filter(m => m.power === 'march').map(m => march.game.toLan(march.pos, m)), ['d3-d5!M']);
  const pool: CardName[] = ['March', 'Freeze', 'Burn', 'Control', 'Strike'];
  const play = gameConfig('play');
  const marchKing: Rules['kings'] = [{ king: 'Mud', power: 'March' }, null];
  check('setup/march-deal', [play.dealPool(pool, { kings: marchKing }), play.dealPool(pool.slice(0, 4), { kings: marchKing })],
    [pool.slice(1), pool.slice(0, 4)]);
  return checks;
}

export function buildCanon() {
  const source = sourceStamp();
  const contract = modeContract();
  const spec = {
    schema: 'king-down/gameplay-canon/1',
    source,
    catalog: {
      pieces: PIECES.map(({ id, letter, type, status, ui, hooks, atomsCover, ruleKeys, canon }) => (
        { id, letter, type, status, label: ui.label, hooks, atomsCover, ruleKeys, ...canon })),
      kings: KINGS_LIST.map(({ id, label, powers, plainSide }) => ({ id, label, powers, plainSide })),
      powers: POWERS_LIST.map(p => ({
        ...p, defaultUses: p.usesRule ? DEFAULT_RULES[p.usesRule] : null,
        balancedUses: p.usesRule ? POWERS_BALANCED[p.usesRule] ?? DEFAULT_RULES[p.usesRule] : null,
      })),
      cards: CARDS_LIST.map(({ art: _art, fixtureId: _fixture, ...card }) => card),
    },
    setup: { pool: POOL, handSize: CANON.handSize, defaultDeal: CANON.fairBand, releasedDeal: CANON.releasedDeal },
    modes: { digest: contract.digest, ...contract.digests, labOverrides: contract.lab.declared,
      slots: Object.fromEntries(Object.entries(contract.modes).map(([mode, { kings, hands }]) => [mode, { kings, hands }])) },
    matrix: {
      evidence: 'stated',
      layers: LAYERS,
      items: Object.fromEntries(Object.keys(ITEM_STEPS).map(key => [key, itemLayers(key)])),
      statuses: Object.fromEntries(Object.keys(STATUS_STEPS).map(key => [key, statusLayers(key)])),
    },
    checks: observations(),
  };
  const text = JSON.stringify(JSON.parse(canonicalJson(spec)), null, 2) + '\n';
  return { spec, text, failed: spec.checks.filter(check => !check.pass).map(check => check.id) };
}

export function checkCanon(run: ReturnType<typeof buildCanon>, file: string) {
  if (run.failed.length) return { code: 1, status: 'DRIFT', reason: 'fact_checks_failed', failed: run.failed } as const;
  const stored = readOptional(file);
  if (stored === undefined) return { code: 1, status: 'MISSING', reason: 'canon_missing' } as const;
  if (stored !== run.text) return { code: 1, status: 'DRIFT', reason: 'canon_differs' } as const;
  return { code: 0, status: 'CURRENT', reason: 'canon_matches' } as const;
}

export function runCanon(args: string[]) {
  const [command, file] = args;
  if (args.length !== 2 || !file || file.startsWith('--') || (command !== '--out' && command !== '--check')) {
    return { code: 2, status: 'INVALID_INPUT', reason: 'use --out FILE or --check FILE' };
  }
  const run = buildCanon();
  const source = run.spec.source;
  if (command === '--check') return { ...checkCanon(run, file), source };
  if (run.failed.length) return { code: 1, status: 'DRIFT', reason: 'fact_checks_failed', failed: run.failed, source };
  writeFileSync(file, run.text);
  return { code: 0, status: 'GENERATED', source };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  let result;
  try { result = runCanon(process.argv.slice(2)); }
  catch { result = { code: 2, status: 'INVALID_INPUT', reason: 'source_or_file_unavailable' }; }
  console.log(JSON.stringify(result));
  process.exitCode = result.code;
}
