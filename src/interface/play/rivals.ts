/** Finished Bot games on this device. The score uses the same names as the opposing seat. */
import type { Game } from '../../game';
import { KINGS, type Color, type KingName } from '../../rules/engine';
import { kingLabel } from './texts';

export const RIVALS_KEY = 'kingdown.rivals';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = () => { try { return globalThis.localStorage; } catch { return undefined; } };
const names = (Object.keys(KINGS) as KingName[]).map(id => kingLabel(id, 0));
const endings = ['win', 'mate', 'resign', 'time', 'draw'] as const;
type Ending = typeof endings[number];
interface Score { you: number; king: number; draws: number }
interface Rivals {
  scores: Record<string, Score>;
  last?: { at: number; name: string; end: Ending };
}

/** Only committed moves enter history. A staged move or the Bot's opening turn cannot qualify a resignation. */
export function rivalEnding(game: Pick<Game, 'history' | 'pos' | 'status'>, player: Color, resigned: Color | null, timedOut: boolean): Ending | undefined {
  if (timedOut) return 'time';
  // The Bot king gave up his crown (yield.ts).
  if (resigned !== null && resigned !== player) return 'win';
  if (resigned !== null) return game.history.some(h => h.pos.turn === player) ? 'resign' : undefined;
  if (game.status === 'checkmate') return game.pos.turn === player ? 'mate' : 'win';
  if (game.status !== 'playing') return 'draw';
}

const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
function read(store?: Store): Rivals | undefined {
  try {
    if (!store) return;
    const raw = store.getItem(RIVALS_KEY);
    if (raw === null) return { scores: {} };
    const data = JSON.parse(raw) as Rivals;
    if (!data?.scores || typeof data.scores !== 'object' || Array.isArray(data.scores)) return;
    const scores: Rivals['scores'] = {};
    for (const name of names) {
      const s = data.scores[name];
      if (s) scores[name] = { you: count(s.you), king: count(s.king), draws: count(s.draws) };
    }
    const last = data.last;
    if (!last || !names.includes(last.name) || !endings.includes(last.end) || !Number.isSafeInteger(last.at) || last.at < 0) return { scores };
    const score = scores[last.name];
    return score && (score.you || score.king || score.draws) ? { scores, last } : { scores };
  } catch { return; }
}

/** The solo writer gives every new match a new time, even when it repeats the same moves. */
export function countRival(at: number, name: string, end: Ending, store: Store | undefined = local()) {
  const data = read(store);
  if (!data || !store || !names.includes(name)) return;
  if (data.last?.at === at) return data.last.name === name ? data.scores[name] : undefined;
  const score = data.scores[name] ??= { you: 0, king: 0, draws: 0 };
  score[end === 'win' ? 'you' : end === 'draw' ? 'draws' : 'king']++;
  data.last = { at, name, end };
  try { store.setItem(RIVALS_KEY, JSON.stringify(data)); return score; } catch { return; }
}

/** All finished games against one king: the gallery of New game shows them. */
export const rivalRecord = (name: string, store: Store | undefined = local()) => read(store)?.scores[name];

export function rivalScore(at: number, name: string, store: Store | undefined = local()) {
  const data = read(store);
  if (data?.last?.at === at && data.last.name === name) return data.scores[name];
}

export function lastRivalLine(store: Store | undefined = local()) {
  const last = read(store)?.last;
  if (!last) return;
  const name = last.name;
  switch (last.end) {
    case 'win': return `The ${name} wants his crown back.`;
    case 'mate': return `Your king fell to the ${name} last time.`;
    case 'resign': return `The ${name} is ready for a rematch.`;
    case 'time': return `The clock ran out last time. The ${name} is ready.`;
    case 'draw': return `You and the ${name} have not settled it yet.`;
  }
}
