#!/usr/bin/env node
/**
 * Claim verification with Jev (TypeSafe), controls gated in code.
 *
 * Recipe that passed validation (LESSONS.md 2026-09-16): put **raw numbers only** in the state, put
 * each claim **in its own question**, and include one known-true and one known-false control in the
 * same call. If the controls do not separate, the run carries no information and the tool exits 2.
 *
 *   node tools/verify-claims.mjs spec.json [more.json ...]   (e.g. docs/research/claims/*.json)
 *
 * Rule (LESSONS.md 2026-09-21): a verdict is not quoted or committed after INSTRUMENT INVALID until a
 * repaired spec passes. Model pinned (TYPESAFE_MODEL overrides) and printed with every result.
 *
 * Spec shape:
 *   {
 *     "report": "docs/research/…md",
 *     "state": { …raw numbers… },
 *     "control_true": "a statement the numbers clearly support",
 *     "control_false": "a statement the numbers clearly contradict",
 *     "claims": { "id": "a sentence from the report's prose" }
 *   }
 *
 * Exit codes: 0 = all claims supported (≥0.7); 1 = one or more claims flagged (<0.7); 2 = controls
 * failed (instrument invalid — fix the state/questions before trusting anything).
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MODEL = process.env.TYPESAFE_MODEL ?? 'jev-1.13.0';
const RUNS = Number(process.env.VERIFY_RUNS ?? 3); // median of 3: single runs drift 0.05-0.15 near the gates (2026-09-21)
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const controlKeys = ['control_true', 'control_false'];
const reserved = new Set([...controlKeys, '__proto__', 'constructor', 'prototype']);

// A section may supply a note for all the numbers below it. Existing specs use a shared note.
function numericEvidence(value, note = '') {
  if (Number.isFinite(value)) return nonempty(note);
  if (Array.isArray(value)) return value.length > 0 && value.every(entry => numericEvidence(entry, note));
  if (!record(value)) return false;
  const entries = Object.entries(value).filter(([key]) => key !== 'note');
  return (!Object.hasOwn(value, 'note') || nonempty(value.note)) && entries.length > 0 &&
    entries.every(([, entry]) => numericEvidence(entry, value.note ?? note));
}

function validateSpec(spec) {
  if (!record(spec) || !nonempty(spec.report) || !record(spec.state) || !numericEvidence(spec.state)) {
    throw new Error('Supply a report and numeric evidence with notes that explain units and signs.');
  }
  if (!controlKeys.every(key => nonempty(spec[key])) || spec.control_true.trim() === spec.control_false.trim()) {
    throw new Error('Supply distinct known-true and known-false statements.');
  }
  if (!record(spec.claims) || !Object.keys(spec.claims).length ||
      Object.entries(spec.claims).some(([id, claim]) => reserved.has(id) || !nonempty(id) || !nonempty(claim))) {
    throw new Error('Supply one statement per claim id. Control ids are reserved.');
  }
}

const question = statement => ({
  type: 'noul',
  instructions: `Is this statement consistent with the numbers in the state? Judge only from the numbers. Statement: "${statement}"`,
  criteria: {
    true: 'The numbers support the statement (stated or arithmetically implied)',
    false: 'The numbers contradict the statement',
  },
});

function noul(answers, key) {
  const value = answers?.[key]?.noul;
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : NaN;
}

async function verify(specPath) {
  let spec;
  try {
    spec = JSON.parse(readFileSync(specPath, 'utf8'));
  } catch {
    throw new Error('Read a valid claim spec JSON file.');
  }
  validateSpec(spec);
  const key = process.env.TYPESAFE_API_KEY ?? readFileSync(join(homedir(), '.config/typesafe/key'), 'utf8').trim();
  if (!key) throw new Error('Supply an API key.');
  const all = { control_true: spec.control_true, control_false: spec.control_false, ...spec.claims };
  const questions = Object.fromEntries(Object.entries(all).map(([id, claim]) => [id, question(claim)]));
  const body = JSON.stringify({ state: spec.state, model: MODEL, questions });
  const runs = [];
  console.log(`report: ${spec.report} (model ${MODEL}, ${RUNS} runs, median; spec ${specPath})`);
  for (let r = 0; r < RUNS; r++) {
    const res = await fetch('https://api.typesafe.ai/v1/systemone', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json().catch(() => null);
    const answers = payload?.answers;
    const ct = noul(answers, 'control_true'), cf = noul(answers, 'control_false');
    if (!(ct >= 0.7 && cf <= 0.3)) {
      throw new Error(`Run ${r + 1} controls: true=${ct.toFixed(2)} false=${cf.toFixed(2)}.`);
    }
    runs.push(answers);
  }
  const p = id => {
    const values = runs.map(answers => noul(answers, id));
    return values.every(Number.isFinite) ? median(values) : NaN;
  };
  console.log(`controls: true=${p('control_true').toFixed(2)} false=${p('control_false').toFixed(2)} (valid)`);
  let flagged = 0;
  for (const id of Object.keys(spec.claims)) {
    const value = p(id);
    const bad = !(value >= 0.7);
    if (bad) flagged++;
    console.log(`${bad ? 'FLAG' : 'ok  '} ${id}: supported=${value.toFixed(2)}`);
  }
  console.log(flagged ? `verify-claims: ${flagged} claim(s) need a wording fix before they are quoted` : 'verify-claims: all claims supported by the numbers');
  return flagged ? 1 : 0;
}

const specPaths = process.argv.slice(2);
if (!specPaths.length || !Number.isSafeInteger(RUNS) || RUNS < 1) {
  console.error('usage: node tools/verify-claims.mjs spec.json [more.json ...] (VERIFY_RUNS must be a positive integer)');
  process.exit(2);
}
let worst = 0;
for (const specPath of specPaths) {
  try {
    worst = Math.max(worst, await verify(specPath));
  } catch (error) {
    console.error(`INSTRUMENT INVALID: ${specPath}: ${error.message}`);
    worst = 2;
  }
}
process.exitCode = worst;
