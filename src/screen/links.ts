import { isLineup } from '../rules/rules';
import { copyText } from '../clipboard';
import { moveNumbers } from '../move-text';
import type { Game } from '../game';
import { kingsParam } from '../powers-ui';
import { DEFAULT_RULES, RULES_2017, RULES_2021, type Rules } from '../rules/engine';
import { POWER_READINGS, readingOf, TODAYS_READING } from '../rules/readings';
import { toFen } from '../rules/setup';

/** The `?rules=` presets: each sets every rule but the game's kings and design. `october` and the other older names of POWER_READINGS: for a match that began under those powers. */
export const RULE_PRESETS: Readonly<Record<string, Readonly<Rules>>> = { 2017: RULES_2017, 2021: RULES_2021,
  ...Object.fromEntries(Object.entries(POWER_READINGS).filter(([name]) => name !== TODAYS_READING).map(([name, powers]) => [name, Object.freeze({ ...DEFAULT_RULES, ...powers })])) };

/** The `?rules=` name of the preset that these rules play, or null for the current rules. */
export function rulesName(rules: Rules): string | null {
  const same = (preset: Rules): boolean => (Object.keys(preset) as (keyof Rules)[])
    .every(k => k === 'kings' || k === 'design' || JSON.stringify(preset[k]) === JSON.stringify(rules[k]));
  const name = Object.keys(RULE_PRESETS).find(name => same(RULE_PRESETS[name])) ?? readingOf(rules); // cards or a longer Beast chain do not hide older powers
  return name && name !== TODAYS_READING ? name : null;
}

/**
 * A link that holds a whole game, for a friend to open and answer on their device (no server): this
 * page, its `?rules=` preset, the kings, the design's share code (ticket 17), the start (the army, else the position) and the moves.
 */
export function gameUrl(page: { origin: string; pathname: string }, rules: string | null, kings: Rules['kings'],
  start: { army: string } | { fen: string }, lans: readonly string[], design?: string, promotion?: Rules['promotionSet']): string {
  const url = new URL(page.pathname, page.origin);
  if (rules) url.searchParams.set('rules', rules);
  if (promotion && isLineup(promotion)) url.searchParams.set('promotion', 'lineup');
  const k = kingsParam(kings);
  if (k) url.searchParams.set('kings', k);
  if (design) url.searchParams.set('design', design);
  if ('army' in start) url.searchParams.set('army', start.army);
  else url.searchParams.set('fen', start.fen);
  url.searchParams.set('moves', lans.join('_')); // '_' needs no escaping in a URL
  return url.href;
}

/** This page's URL without a game link's parameters. */
export function gameLinkless(): string {
  const url = new URL(location.href);
  for (const k of ['army', 'fen', 'moves', 'design', 'promotion']) url.searchParams.delete(k);
  return url.href;
}

/** Copies `text`, then says on `button` (its label) for 2.5 s what happened: `done` only after the copy succeeds. */
export async function copyAndSay(button: HTMLElement, text: string, done: string): Promise<void> {
  const label = button.querySelector<HTMLElement>('.label') ?? button, idle = label.dataset.idle ??= label.textContent ?? '';
  label.textContent = await copyText(text) ? done : 'Could not copy';
  setTimeout(() => { label.textContent = idle; }, 2500);
}

/**
 * The move list as numbered LAN ("1. e2-e4 e7-e5 2. d2-d4"). Its Copy moves button (Menu, This game) is parked
 * (docs/PARKED.md); the text stays for later.
 */
export function movesText(history: Game['history']): string {
  const numbers = moveNumbers(history.map(h => h.pos.turn));
  return history.map((h, i) => (i === 0 || numbers[i] !== numbers[i - 1] ? `${numbers[i]}${h.pos.turn ? '…' : '.'} ${h.lan}` : h.lan)).join(' ');
}

/**
 * `gameLink`: the link of the game on the board, which names the preset of the live game's rules. The Share
 * button (Send the game link) and the link turn are parked (docs/PARKED.md). `blocked` stays for Share's return.
 */
export function connectLinks(c: { game(): Game; turnStart(): number; blocked(): boolean }) {
  /** A link that holds this whole game, for a friend to open and answer on their device (no server). */
  function gameLink(lans = c.game().history.slice(0, c.turnStart()).map(h => h.lan)): string {
    const game = c.game();
    return gameUrl(location, rulesName(game.rules), game.rules.kings,
      game.backRank ? { army: game.backRank } : { fen: toFen(game.history[0]?.pos ?? game.pos) }, lans, game.rules.design?.code, game.rules.promotionSet);
  }

  return { gameLink };
}
