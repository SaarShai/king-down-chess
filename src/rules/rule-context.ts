/**
 * The rule-context seam: one thread runs several rule variants in turn, without a global collision.
 *
 * ## Contract for hot paths
 *
 * - `canCapture`, `isAttacked`, `genPiece` and the evaluation still read the one module-level
 *   `RULES` object. A context writes the *fields* of that object and puts them back; its identity
 *   and its shape never change, so each property load stays monomorphic and costs nothing per node.
 * - A context (or `withRules`) is the only way two variants share a thread. Code that writes
 *   `RULES` by hand must restore it in `finally`, as `GameRules` and the search owners do.
 * - Everything inside a scope is synchronous. An `await` gives the thread to other code, which then
 *   runs under the wrong rules; so a body that returns a thenable is refused, after the restore.
 * - `setRules` is not the only writer of `RULES` (the owners above use a raw `Object.assign`). A
 *   cache that depends on rules keys itself by `ruleSignature`, never by a counter that `setRules` bumps.
 *
 * A module with its own module-level state (the evaluation's values and tables) joins a context
 * through `registerContextScope`. This file gives the options no meaning and imports nothing from
 * `src/ai` or `src/sim`; the owner of the state reads them in its scope. `engine.ts` and
 * `rules.ts` must not import this file.
 */
import { GameRules } from '../game-rules';
import { DEFAULT_RULES, RULES, ruleDiff, setRules, type Rules } from './rules';

/** Plain JSON data that scopes read. Open: a scope may read a field that it adds by declaration merging. */
export interface RuleContextOptions {
  label?: string;
  /** Material values by piece letter, for the evaluation scope. */
  values?: Readonly<Record<string, number>>;
  evaluator?: 'linear' | 'nnue' | 'residual';
  /** An evaluation parameter set; opaque here. */
  evalParams?: unknown;
}

/** Enters a context's own state and gives back the function that restores it. */
export type ContextScope = (context: RuleContext) => (() => void) | void;

const scopes = new Map<string, ContextScope>();
const stack: RuleContext[] = [];

function isThenable(value: unknown): boolean {
  return (typeof value === 'object' || typeof value === 'function') && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

function refuseAsync(): never {
  throw new TypeError('a rule scope is synchronous: the body returned a thenable, and an awaited body would run under the wrong rules');
}

// A typed array cannot be frozen, so a deep freeze stops at a buffer view.
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Sorted keys, so that equal content gives equal text whatever the order of construction.
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return `[${Array.from(value as ArrayLike<unknown>, canonical).join(',')}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

// Two FNV-1a passes with different offsets give 64 bits: enough to key a cache or a result file.
// The page may load this file, so it uses no node:crypto.
function digest(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

// A restore writes back only known fields, so an unknown key would stay in RULES: refuse it first.
function refuseUnknown(over: Partial<Rules> | undefined): void {
  for (const k of Object.keys(over ?? {})) if (!Object.hasOwn(DEFAULT_RULES, k)) throw new Error(`unknown rule "${k}": it is not a key of DEFAULT_RULES`);
}

/** A browser-safe digest of nested rule and cache data, independent of object key order. */
export function contentKey(value: unknown): string { return digest(canonical(value)); }

/**
 * Runs `fn` under the defaults plus `over` (what `setRules` means) and puts the prior rules back,
 * also when `setRules` refuses `over` half-way through its writes. Calls nest.
 */
export function withRules<T>(over: Partial<Rules> | undefined, fn: (rules: Readonly<Rules>) => T): T {
  refuseUnknown(over);
  const saved = { ...RULES };
  let out: T;
  try { setRules(over); out = fn(RULES); }
  finally { Object.assign(RULES, saved); }
  if (isThenable(out)) refuseAsync();
  return out;
}

/** An immutable owner of one rule variant and of the options that its scopes read. */
export class RuleContext {
  /** Complete and deeply frozen; validated once, here. */
  readonly rules: Readonly<Rules>;
  readonly options: Readonly<RuleContextOptions>;
  /** A digest of the rule difference and the options: equal content gives an equal id. */
  readonly id: string;

  constructor(over?: Partial<Rules>, options: RuleContextOptions = {}) {
    refuseUnknown(over);
    this.rules = new GameRules(over).rules;
    this.options = freeze(structuredClone(options));
    this.id = contentKey({ rules: ruleDiff(this.rules), options: this.options });
    Object.freeze(this);
  }

  /**
   * Enters the rules, then each registered scope in registration order; runs `fn`; leaves in reverse
   * order, also on a throw. The rules were validated by the constructor, so no second `setRules`.
   */
  run<T>(fn: (context: RuleContext) => T): T {
    const saved = { ...RULES }, entered: (() => void)[] = [];
    let out!: T, failed = false, failure: unknown;
    Object.assign(RULES, this.rules);
    stack.push(this);
    try {
      // A snapshot, so a scope that registers another scope does not change this entry.
      for (const enter of [...scopes.values()]) {
        const leave = enter(this);
        if (leave) entered.push(leave);
      }
      out = fn(this);
    } catch (error) { failed = true; failure = error; }
    // Every scope leaves even when one of them throws; the first error wins.
    for (let i = entered.length - 1; i >= 0; i--) {
      try { entered[i](); } catch (error) { if (!failed) { failed = true; failure = error; } }
    }
    stack.pop();
    Object.assign(RULES, saved);
    if (failed) throw failure;
    if (isThenable(out)) refuseAsync();
    return out;
  }
}

/** The innermost running context, or null. `withRules` does not change it. */
export function activeContext(): RuleContext | null {
  return stack.at(-1) ?? null;
}

/**
 * Lets a module with its own state join every context. A used name replaces the old scope and
 * moves to the end of the order (a test may load a module twice). The returned function removes
 * the scope, but not a later scope of the same name.
 */
export function registerContextScope(name: string, enter: ContextScope): () => void {
  scopes.delete(name);
  scopes.set(name, enter);
  return () => { if (scopes.get(name) === enter) scopes.delete(name); };
}

/** A stable text key of the named rule fields, in key order, for a cache that depends on them. */
export function ruleSignature(rules: Readonly<Rules>, keys: readonly (keyof Rules)[]): string {
  return canonical(keys.map(k => rules[k]));
}
