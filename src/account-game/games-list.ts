import { LEVEL_NAMES } from '../level-ui';
import type { InboxEntry, View } from '../match/protocol';
import { figureOf, ICONS } from '../account/profile';
import { art } from './art';
import { policyLabel } from './rating-policy';
import { features, icon } from './features';

// Every date in the English UI: the device locale when it is English, else en-US.
export const DATE_LOCALE = /^en(-|$)/i.test(navigator.language) ? navigator.language : 'en-US';
/** A date in DATE_LOCALE; a non-breaking space keeps AM or PM with its time. */
export const formatDate = (at: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(DATE_LOCALE, options).format(new Date(at)).replace(/\s(?=[ap]\.?m\b)/i, '\u00a0');
export const waitingLine = (entry: Pick<InboxEntry, 'kind'>) => entry.kind === 'friend' ? 'Waiting for a friend' : 'Waiting for an opponent';

export function gameDetail(entry: InboxEntry): string {
  return `${policyLabel(entry.rating_policy, entry.kind)} ·\u00a0${entry.seat === 0 ? 'White' : 'Black'} ·\u00a0${formatDate(entry.created_at, {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}`;
}

export const gameTitle = (entry: Pick<View, 'opponent' | 'level'>) => entry.opponent?.computer ? entry.level ? `${LEVEL_NAMES[entry.level]} Bot` : 'Bot' : entry.opponent?.deleted ? 'Deleted player' : entry.opponent?.handle ?? 'Player';
export function gamesList(target: HTMLElement, entries: InboxEntry[], openGame: (gameId: string) => void, now = Date.now()): Map<string, HTMLButtonElement> {
  const rows = new Map<string, HTMLButtonElement>();
  target.replaceChildren(...entries.map(entry => {
    const waiting = entry.status === 'waiting', yours = !waiting && entry.action === 'ready';
    const button = document.createElement('button'); button.type = 'button'; button.className = `menu-row has-lead${yours ? ' game-row' : ''}`; button.dataset.gameId = entry.game_id;
    const lead = document.createElement('span'); lead.className = waiting ? 'row-ico' : 'portrait';
    if (waiting) lead.innerHTML = icon('clock');
    else { const image = document.createElement('img'); image.alt = ''; image.src = art(ICONS[entry.opponent?.computer ? 'spirit' : figureOf(entry.opponent?.icon, entry.opponent?.handle)]); lead.append(image); }
    const title = document.createElement('span'); title.className = 'row-title';
    title.textContent = waiting ? waitingLine(entry) : gameTitle(entry);
    const line = document.createElement('span'); line.className = 'line';
    const hours = Math.max(0, Math.floor((now - Date.parse(entry.created_at)) / 3600000));
    line.textContent = waiting ? hours === 0 ? 'Just opened' : `Open for ${hours} ${hours === 1 ? 'hour' : 'hours'}` : entry.status === 'setup' ? yours ? 'Choose your side' : 'Waiting for the other player' : yours ? `Move ${entry.move}` : `Their turn ·\u00a0move ${entry.move}`;
    const feats = features(entry.options);
    const detail = document.createElement('span');
    detail.textContent = gameDetail(entry);
    const dot = document.createElement('span'); dot.textContent = '·';
    const info = document.createElement('span'); info.className = 'game-detail'; info.append(dot, ' ', detail);
    line.append(' ', info, feats); button.append(lead, title, line);
    if (yours) { const mark = document.createElement('b'); mark.className = 'turn-mark'; mark.textContent = 'Your turn'; button.append(mark); }
    else { const end = document.createElement('i'); end.setAttribute('aria-hidden', 'true'); end.textContent = '›'; button.append(end); }
    button.onclick = () => openGame(entry.game_id);
    rows.set(entry.game_id, button);
    return button;
  }));
  return rows;
}
