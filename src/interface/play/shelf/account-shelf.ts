/**
 * The past matches of an account: those that the server keeps (match/archive.ts) and those of this device, each one once.
 * This code comes only for a player whose matches are kept.
 */
import type { SessionRecorder } from '../../../account/recording';
import { Game } from '../../../game';
import { moveNames, type ArchiveKey, type ArchiveReplay, type ArchiveSource, type ArchiveSummary } from '../../../match/archive-format';
import type { archiveClient } from '../../../online/client';
import { PLAIN_KINGS, type Color, type Rules } from '../../../rules/engine';
import { recordedRules } from '../../../rules/recorded';
import { toFen } from '../../../rules/setup';
import type { Save } from '../../../screen/save';
import { hideMatch, keptMatches, type PastMatch } from './matches';

/** A match on the shelf. Without a save it is still only in the account. */
export interface ShelfMatch extends Omit<PastMatch, 'save'> { save?: Save; key?: ArchiveKey }
/** A match of the account with its moves. Its game was checked against each board that the server kept. */
export type OpenedMatch = PastMatch & { game: Game };
export type AccountSession = Pick<SessionRecorder, 'owner' | 'owns' | 'sent'> & { client: Pick<ReturnType<typeof archiveClient>, 'archive' | 'replay' | 'hideReplay'> };

/** The board and the side to move. The other fields of a position can differ between two versions of the game. */
const board = (fen: string) => fen.split(' ', 2).join(' ');
/** The move with this name. An older version of the game had other names for some: then only the whole position decides. */
function moveOf(game: Game, name: string, frame: string) {
  const names = moveNames(game), same = game.legal.filter((_, k) => names[k] === name || names[k].replace(/#\d+$/, '') === name);
  if (same.length === 1) return same[0];
  const leads = (part: (fen: string) => string) => (same.length ? same : game.legal).find(move => part(toFen(game.context.makeMove(game.pos, move))) === part(frame));
  return leads(fen => fen) ?? (same.length ? leads(board) : undefined);
}
export function replayedGame({ rules, frames, moves }: Pick<ArchiveReplay, 'rules' | 'frames' | 'moves'>): Game | undefined {
  try {
    const own = recordedRules(rules as Rules), row = frames[0].split(' ')[0].split('/')[7];
    let game = new Game(/^[A-Z]{8}$/.test(row) ? row : undefined, own);
    if (toFen(game.pos) !== frames[0]) { game = new Game(undefined, own); game.load(game.context.fromFen(frames[0])); }
    for (const [i, name] of moves.entries()) {
      const move = moveOf(game, name, frames[i + 1]);
      if (move) game.play(move); else if (!game.playLan([name], 'recorded')) return undefined;
      if (board(toFen(game.pos)) !== board(frames[i + 1])) return undefined;
    }
    return game;
  } catch { return undefined; }
}
/** The saved form of a match of the account, for the page that opens a match of this device. */
export function openedMatch(replay: ArchiveReplay): OpenedMatch | undefined {
  const game = replayedGame(replay); if (!game) return undefined;
  const { seat, result, level, playedMs } = replay, at = Date.parse(replay.finished), side = (color: Color) => color === seat ? 'human' as const : 'ai' as const;
  const resigned = game.status !== 'playing' || result === 'drawn' ? null : (result === 'lost' ? seat : seat ^ 1) as Color;
  return { at, end: result, king: replay.rival ?? PLAIN_KINGS[seat ^ 1], game, save: {
    back: game.backRank, fen: replay.frames[0], moves: game.history.map(({ lan }) => lan), white: side(0), black: side(1), coords: true, resigned, rules: { ...game.rules }, gameAt: at,
    ...((level === 'beginner' || level === 'casual' || level === 'club') && { skill: level }), ...(playedMs != null && { summary: { moves: 0, captures: 0, playedMs } }),
  } };
}

export function accountShelf(session: AccountSession, kept = () => keptMatches().matches) {
  const { client, owner } = session, had = new Set(session.sent()), replays = new Map<string, Promise<OpenedMatch | undefined>>(), out = new Set<string>();
  const lists = (['device', 'online'] as const).map(source => ({ source, games: [] as ArchiveSummary[], next: undefined as string | null | undefined, failed: false, reading: undefined as Promise<void> | undefined }));
  const last = (list: typeof lists[number]) => list.next ? Date.parse(list.games.at(-1)!.finished) : -Infinity;
  /** Another account played it on this device. That player can have hidden it elsewhere, so it is not for this shelf. */
  const foreign = ({ save: { archive } }: PastMatch) => !!archive && !session.owns(archive);
  const keyOf = (match: PastMatch): ArchiveKey | undefined => match.save.archive?.finish && session.owns(match.save.archive) ? { source: 'device', id: match.save.archive.id } : undefined;
  let now: ShelfMatch[] = [];
  function merge(): void {
    const [device] = lists, known = new Set(device.games.map(game => game.id)), here = new Set<string>();
    const own = kept().filter(match => !match.hidden && !foreign(match)).flatMap((match): ShelfMatch[] => {
      const key = keyOf(match); if (!key) return [match];
      // The account had this match and does not list it any more: the player hid it on another device.
      if (!known.has(key.id) && had.has(key.id) && device.next !== undefined && !device.failed && match.save.archive!.finish!.finishedMs > last(device)) return [];
      here.add(key.id); return [{ ...match, key }];
    });
    const theirs = lists.flatMap(({ source, games }) => games.filter(({ id }) => !(source === 'device' && here.has(id))).map((game): ShelfMatch => ({ at: Date.parse(game.finished), end: game.result, king: game.rival ?? PLAIN_KINGS[game.seat ^ 1], key: { source, id: game.id } })));
    // Below this moment a list still has matches that did not come yet.
    const edge = Math.max(...lists.map(list => list.failed ? -Infinity : last(list)));
    now = [...own, ...theirs].filter(({ at, key }) => at >= edge && !(key && out.has(key.source + key.id))).sort((a, b) => b.at - a.at);
  }
  /** One page of a list at a time: a second press while it loads waits for the same page. */
  const read = (list: typeof lists[number]): Promise<void> => list.reading ??= (async () => {
    try {
      const page = await client.archive(list.source as ArchiveSource, list.next ?? undefined);
      list.games.push(...page.games); list.next = page.games.length ? page.next : null;
    } catch { list.failed = true; }
    list.reading = undefined;
  })();
  merge();
  return {
    matches: (): readonly ShelfMatch[] => now,
    /** Reads on until the shelf knows this many matches, or all of them. A list that does not come leaves what is here. */
    async ready(count: number): Promise<void> {
      for (;;) {
        const open = lists.filter(({ next, failed }) => next !== null && !failed), first = open.filter(({ next }) => next === undefined);
        if (!open.length || !first.length && now.length >= count) return;
        await Promise.all((first.length ? first : [open.reduce((a, b) => last(a) >= last(b) ? a : b)]).map(read)); merge();
      }
    },
    /** A match with its moves, or undefined when this version cannot play them. A failed request can go again. */
    async open(match: ShelfMatch): Promise<PastMatch | undefined> {
      if (match.save) return match as PastMatch;
      const key = match.key!, id = key.source + key.id; let reply = replays.get(id);
      if (!reply) { reply = client.replay(key).then(openedMatch); replays.set(id, reply); reply.catch(() => { replays.delete(id); }); }
      return reply;
    },
    /** Only this player's shelf loses the match. Its result, the badges and the other player's shelf stay. */
    async hide(match: ShelfMatch): Promise<void> {
      if (match.key) { await client.hideReplay(owner, match.key); out.add(match.key.source + match.key.id); }
      if (match.save) hideMatch(match.at);
      merge();
    },
  };
}
export type AccountShelf = ReturnType<typeof accountShelf>;
