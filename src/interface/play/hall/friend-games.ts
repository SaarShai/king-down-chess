import { landOf } from '../../../render/lands/pick';
import { deadlineLine, type HomeInvite, type PersonGame } from '../../people/host/games';
import type { Art, PlayData } from '../home';
import { fitHandle } from '../fit-handle';
import { widthOf } from '../page/letters';
import { lastSquares } from '../mini-board';
import { squareAt } from '../sides';
import { cream, gold, navigation, soft, terrace, type Terrace, type Size } from './friend-terrace';

// The two cuts of each board come from the same 64 stones as the full board, laid flat.
const places = ['earth', 'flame', 'frost', 'shadow', 'sky', 'spirit'];
function board(room: Terrace, game: PersonGame, art: Art, cx: number, top: number, n: number) {
  const { pen, picture } = room, { preview, mine } = game, x = cx - n / 2, tile = n / 8;
  if (!preview) { room.face(game.name, game.icon, cx, top + n / 2, 116); return; }
  const frames = picture('/ui/friends/frames.webp'), stones = picture('/ui/friends/boards.webp');
  if (frames) pen.drawImage(frames, mine ? 0 : 220, n === 192 ? 0 : 220, n + 28, n + 28, x - 14, top - 14, n + 28, n + 28);
  const land = landOf(preview.kings?.[1 - preview.player]?.king.toLowerCase()) ?? 'frost';
  if (stones) pen.drawImage(stones, places.indexOf(land) * 192, n === 192 ? 0 : 192, n, n, x, top, n, n);
  const last = preview.last?.move, marked = last && lastSquares(last);
  pen.imageSmoothingEnabled = true;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const square = squareAt(r, c, preview.player), code = preview.position.board[square];
    const left = x + tile * c, y = top + tile * r;
    if (marked?.includes(square)) {
      pen.fillStyle = square === last?.to ? '#ffa31cba' : '#ffa31c6f';
      pen.fillRect(left, y, tile, tile);
      if (square === last?.to) { pen.strokeStyle = '#fff4ac'; pen.strokeRect(left + .5, y + .5, tile - 1, tile - 1); }
    }
    const piece = code && picture(art.symbol(code));
    if (piece) pen.drawImage(piece, left, y, tile, tile);
  }
  pen.imageSmoothingEnabled = false;
}

export function boardPlace({ phone, wide, trim }: Size, count: number, index: number) {
  const many = count > 3, list = phone && !many, n = many || list ? 144 : 192;
  if (list) return { cx: 106, top: 592 + 182 * index - trim, n, list };
  const columns = many ? phone ? 3 : wide ? 8 : 4 : 3, row = Math.floor(index / columns);
  const across = Math.min(columns, count - row * columns);
  const gap = many ? phone ? 190 : wide ? 175 : 174 : wide ? 270 : 227;
  const cx = Math.round((wide ? 720 : phone ? 292 : 359) + (index % columns - (across - 1) / 2) * gap);
  const top = (many ? (phone ? 457 : wide ? 522 : 385) + row * 223 : wide ? 502 : 512) - trim;
  return { cx, top, n, list };
}
/** Keep a rival's name at least as large as the status below it. The key reads the full name. */
export const gameHandle = (name: string, width: number) => fitHandle(name, word => widthOf(word, 20) <= width);
function boards(room: Terrace, size: Size, d: PlayData, art: Art, games: PersonGame[]) {
  const { say, key, face, pen } = room, { wide, phone } = size, many = games.length > 3;
  games.forEach((game, i) => {
    const { cx, top, n, list } = boardPlace(size, games.length, i);
    const { name, mine, status } = game, left = game.state === 'playing' && deadlineLine(game.deadline);
    const hint = [name, status, left && left + ' left'].filter(Boolean).join(', ');
    board(room, game, art, cx, top, n);
    const tone = mine ? gold : soft;
    const lines = (x: number, y: number, dy: number, width: number) => {
      say(gameHandle(name, width), x, y, 24, cream, width, 0);
      say(status, x, y + dy, 20, tone, width, 0);
    };
    if (list) {
      face(name, game.icon, 248, top + 72, 76);
      const y = top + (mine ? 58 : 70);
      lines(304, y, 30, 213);
      if (mine && left) say(left + ' left', 304, y + 58, 18, soft, 213, 0);
      pen.fillStyle = tone;
      for (let j = -4; j <= 4; j++) pen.fillRect(539 - 2 * Math.abs(j), top + 71 + 2 * j, 5, 2);
    } else if (many) {
      face(name, game.icon, cx - 57, top + (wide ? 186 : 184), 44);
      lines(cx - 27, top + (wide ? 182 : 181), wide ? 25 : 24, 110);
    } else {
      face(name, game.icon, cx - 60, top + (wide ? 242 : 243), 60);
      lines(cx - 17, top + (wide ? 235 : 236), 31, 124);
    }
    key('game-' + i, { name: hint, at: list ? [14, top - 14, 557, 172] : [cx - n / 2 - 13, top - 14, n + 26, many ? 222 : 296], press: () => d.onPersonGame(game.id) });
  });
  room.sword('Play a friend', d.onFriend, undefined, false, size.blade + (many && !phone && !wide ? 10 : 0));
}
function person(room: Terrace, { phone, wide, trim, cx }: Size, name: string, icon: string | null, title: string, below: string) {
  const y = (phone ? 714 : wide ? 558 : 570) - trim, base = (phone ? 836 : wide ? 652 : 669) - trim;
  room.face(name, icon, cx, y, 116);
  room.say(title, cx, base, 30);
  room.say(below, cx, base + 36, 20, soft);
  room.tell(title + '. ' + below);
  return y;
}
interface GamesPage { index: number; invite?: string; busy?: boolean; until?: number; paint?: () => void }
/** Home can replace the entire painting before the next tap. Keep this guard with the visit. */
export async function answerOnce(page: GamesPage, press: () => void | Promise<void>) {
  if (page.busy || performance.now() < (page.until ?? 0)) return;
  page.busy = true; page.paint?.();
  try { await press(); }
  finally { page.busy = false; page.until = performance.now() + 350; page.paint?.(); }
}
function invitation(room: Terrace, size: Size, d: PlayData, entry: HomeInvite, page: GamesPage) {
  const { name, icon, id, kind, line } = entry, { cx, phone, wide, trim } = size;
  if (kind !== 'incoming') {
    person(room, size, name, icon, name, line);
    room.sword('Dismiss', () => void answerOnce(page, () => d.onDismissInvite?.(id)), 'Dismiss', page.busy);
    return;
  }
  const y = person(room, size, name, icon, name + ' invites you to a game', entry.rules ?? line);
  const side = Math.max(120, size.target), height = Math.max(76, size.target);
  if (d.onInvitePlayer) room.key('safety', { name: 'Report or block ' + name, at: [cx - side / 2, y - side / 2, side, side], press: source => d.onInvitePlayer?.(id, source) });
  const bottom = Math.min(size.blade, size.h - size.target);
  const top = Math.min((phone ? 954 : wide ? 700 : 724) - trim, bottom - height);
  room.say('Decline', cx, top + height / 2 + 8, 20);
  room.key('decline', { name: 'Decline', at: [cx - 80, top, 160, height], busy: page.busy, press: () => void answerOnce(page, () => d.onDeclineInvite?.(id)) });
  room.sword('Accept', () => void answerOnce(page, () => d.onAcceptInvite?.(id)), 'Accept ' + name + '’s invite. ' + line, page.busy);
}

/** The second stone opens the first invite. Each further invite and group of eight matches stays reachable. */
export function gamesPage(parent: HTMLElement, d: PlayData, art: Art, games: PersonGame[], close: () => void, page: GamesPage) {
  const invites = (d.invites ?? []).filter(i => i.kind !== 'friend'), pages = invites.length + Math.ceil(games.length / 8);
  let current: Terrace | undefined;
  function show(index: number) {
    current?.dispose();
    page.index = index;
    const invite = invites[index], offset = (index - invites.length) * 8, group = invite ? [] : games.slice(offset, offset + 8);
    const room = current = terrace('Your games', close);
    page.invite = invite?.id; page.paint = room.paint;
    void room.open(parent, size => {
      if (invite) invitation(room, size, d, invite, page);
      else boards(room, size, d, art, group);
      if (pages < 2) return;
      for (const step of [-1, 1]) {
        const at = navigation(size, step < 0 ? 2 : 1);
        room.say(step < 0 ? '<' : '>', at[0] + at[2] / 2, at[1] + at[3] / 2 + 9, 28, gold);
        room.key('turn' + step, { name: step < 0 ? 'Previous page' : 'Next page', at, press: () => show((index + step + pages) % pages) });
      }
    }, invite ? '' : 'boards', group.length > 3).catch(() => room.dispose());
  }
  const kept = invites.findIndex(row => row.id === page.invite);
  if (pages) show(kept < 0 ? Math.min(page.index, pages - 1) : kept);
  return () => { page.paint = undefined; current?.dispose(); };
}
export function arrivalPage(parent: HTMLElement, name: string, icon: string | null, first: boolean, start: () => void, close: () => void) {
  const room = terrace('Play a friend', close);
  room.element.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  void room.open(parent, size => {
    person(room, size, name, icon, name + ' is here', first ? 'You move first' : name + ' moves first');
    room.sword('Start game', start);
  }).catch(start);
  return room.dispose;
}
