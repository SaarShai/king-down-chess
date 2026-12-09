/**
 * Shared TypeSafe/Jev client for the balancing tools (tools/jev-*.ts).
 *
 * The recipe that passed control validation (LESSONS.md 2026-09-16): raw evidence in `state`, one
 * judgment per question, and known-answer controls in the same call. The key is read from
 * `TYPESAFE_API_KEY` or `~/.config/typesafe/key` and never logged.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Pinned model: calibration (LESSONS.md) is only comparable at one version. Override with TYPESAFE_MODEL. */
export const MODEL = process.env.TYPESAFE_MODEL || 'jev-1.13.0';

export interface Answer {
  type: 'noul' | 'choice' | 'score';
  noul?: number;
  choice?: string;
  probabilities?: Record<string, number>;
  score?: number;
  confidence?: number;
}

type Control = { key: string; accepts: (answer: Answer) => boolean };
export interface Controls {
  knownTrue: Control;
  knownFalse: Control;
}

export class InvalidControls extends Error {
  constructor(reason: string) { super(`INSTRUMENT INVALID: ${reason}`); }
}

export const truthControls: Controls = {
  knownTrue: { key: 'control_true', accepts: a => a.type === 'noul' && noul(a) >= 0.7 && noul(a) <= 1 },
  knownFalse: { key: 'control_false', accepts: a => a.type === 'noul' && noul(a) >= 0 && noul(a) <= 0.3 },
};

export function factQuestions(knownTrue: string, knownFalse: string) {
  const question = (statement: string) => ({
    type: 'noul',
    instructions: `Is this statement supported by the state? Statement: "${statement}"`,
    criteria: { true: 'The state supports the statement', false: 'The state contradicts the statement' },
  });
  return { control_true: question(knownTrue), control_false: question(knownFalse) };
}

const apiKey = (): string => {
  if (process.env.TYPESAFE_API_KEY) return process.env.TYPESAFE_API_KEY;
  let fromFile = '';
  try { fromFile = readFileSync(join(homedir(), '.config/typesafe/key'), 'utf8').trim(); } catch { /* file optional */ }
  if (!fromFile) throw new Error('jev: no API key (TYPESAFE_API_KEY or ~/.config/typesafe/key)');
  return fromFile;
};

/** One System One call. Retries 429/529 with backoff, as the SDKs do. */
export async function ask(state: unknown, questions: Record<string, unknown>, controls: Controls, tries = 4): Promise<Record<string, Answer>> {
  const { knownTrue, knownFalse } = controls ?? {};
  const pair = [knownTrue, knownFalse];
  if (!knownTrue || !knownFalse || knownTrue.key === knownFalse.key || pair.some(control =>
    !control?.key || typeof control.accepts !== 'function' || !Object.hasOwn(questions, control.key) ||
    !questions[control.key]) || JSON.stringify(questions[knownTrue.key]) === JSON.stringify(questions[knownFalse.key])) {
    throw new InvalidControls('Supply distinct known-true and known-false questions.');
  }
  for (let i = 0; ; i++) {
    const res = await fetch('https://api.typesafe.ai/v1/systemone', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, model: MODEL, questions }),
    });
    if (res.ok) {
      const payload = await res.json().catch(() => null) as { answers?: Record<string, Answer> } | null;
      const answers = payload?.answers;
      for (const control of [knownTrue, knownFalse]) {
        const answer = answers?.[control.key];
        if (!answer || !control.accepts(answer)) throw new InvalidControls(`Control ${control.key} failed.`);
      }
      return answers!;
    }
    if ((res.status === 429 || res.status === 529) && i < tries - 1) {
      await new Promise(r => setTimeout(r, 1000 * 2 ** i));
      continue;
    }
    throw new Error(`jev: HTTP ${res.status}`);
  }
}

const finite = (value: number | undefined): number => Number.isFinite(value) ? value! : NaN;
export const noul = (a: Answer): number => finite(a.noul);
export const choice = (a: Answer): string => a.choice ?? '';
export const score = (a: Answer): number => finite(a.score);
export const prob = (a: Answer, label: string): number => {
  const value = finite(a.probabilities?.[label]);
  return value >= 0 && value <= 1 ? value : 0;
};
export const conf = (a: Answer): number => a.confidence ?? 0;
