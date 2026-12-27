/**
 * The page "Play a friend" (docs/specs/friends/README.md), drawn in the present look of the people sheets. It only draws
 * `friendsModel` (`../friends.ts`) and passes each press to it. A new look replaces this file and keeps the model.
 *
 * Each part has a fixed place: a request, the friends in a box that scrolls inside, the search with one row for its
 * answer, and the link last. No answer moves a part or puts another button under the finger, so a quick second press
 * does nothing by mistake.
 */
import { figureOf } from '../../../account/profile';
import type { Friend } from '../../../match/protocol';
import { button, setButtonState } from '../../ui/kit.js';
import { friendsModel, typedName, type FriendsApi, type FriendsModel, type FriendsView, type Say } from '../friends';
import { friendText, personText } from './copy';
import { sendPersonLink, type PersonHost, type Rules } from './person';
import { playerOptions, type SafetyClient } from './safety';
import { node, picture, type PeopleSheet } from './sheet';
import './friends.css';

export interface FriendsHost {
  api: FriendsApi;
  /** The requests of the last read of Home. */
  requests(): readonly Friend[];
  /** The page answered or made something that Home shows too. */
  changed(): void;
  safety?: Pick<SafetyClient, 'report' | 'block' | 'relate' | 'onAccountChange'>;
}
/** A page that opens with its rows in place does not jump. A slow list stops the page for this long at most. */
export const LIST_WAIT_MS = 1500;
const LOADING_ROWS = 3;

/** Opens the page in the sheet when the list is there. `back` leaves it. */
export async function friendPage(sheet: PeopleSheet, host: PersonHost & { friends: FriendsHost }, rules: Rules, back: () => void): Promise<FriendsModel> {
  const { friends } = host;
  let shown = false;
  const model = friendsModel({
    api: friends.api, me: () => host.me()?.handle ?? null, requests: friends.requests(), online: host.online,
    invite: player => host.invite({ user_id: player.user_id }, rules), changed: () => { if (shown && sheet.isOpen && page.element.isConnected) page.draw(model.view()); },
  });
  const show = () => { if (!shown) model.open(); shown = true; page.draw(model.view()); sheet.show({ title: personText.title, body: [page.element], back }); };
  const page = friendDrawing({
    model, me: () => host.me(),
    async invite(player) { if (await model.invite(player) && sheet.isOpen) { host.toast(personText.inviteSent(player.handle)); sheet.close(); } },
    link: () => void sendPersonLink(sheet, host, rules, show),
    options: friends.safety && ((player, source) => playerOptions(friends.safety!, { user_id: player.user_id }, source, () => { model.blocked(player); friends.changed(); })),
    answered: friends.changed,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([model.load(), new Promise(resolve => { timer = setTimeout(resolve, LIST_WAIT_MS); })]);
  clearTimeout(timer);
  if (!shown) show();
  return model;
}

interface Actions {
  model: FriendsModel;
  me(): { handle: string | null; icon: Parameters<typeof figureOf>[0] } | null;
  invite(player: Friend): Promise<void>;
  link(): void;
  options?(player: Friend, source: HTMLButtonElement): void;
  /** A request has its answer, or a new request went out. */
  answered(): void;
}
const face = (player: Pick<Friend, 'handle' | 'icon'>) => picture(figureOf(player.icon, player.handle));

function friendDrawing({ model, me, invite, link, options, answered }: Actions) {
  const page = node('div', 'friend-page'), live = node('p', 'kd-sr'), slot = node('section', 'friend-asks'), head = node('div', 'friend-head'), box = node('div', 'friend-box');
  /** A control keeps the keyboard's place through a new drawing. */
  const keyed = <T extends HTMLElement>(control: T, key: string): T => { control.dataset.focus = key; return control; };
  /** A part that takes the focus when the pressed control is gone. */
  const place = <T extends HTMLElement>(part: T, key: string): T => { part.tabIndex = -1; return keyed(part, key); };
  live.setAttribute('role', 'status'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', friendText.list); slot.setAttribute('aria-label', friendText.requests);
  place(box, 'box'); place(slot, 'slot');
  const plain = (label: string, key: string, onPress: () => void) => { const control = keyed(button(label, { onPress }), key); control.classList.add('people-plain'); return control; };
  const edit = plain(friendText.edit, 'edit', () => model.edit(!model.view().editing));
  head.append(node('h3', '', friendText.list), edit);

  const form = node('form', 'friend-search'), input = keyed(node('input'), 'name'), field = node('label', 'people-field');
  // 20 letters, an "@" and a space: the model takes these two away.
  input.type = 'text'; input.name = 'handle'; input.autocomplete = 'off'; input.autocapitalize = 'none'; input.spellcheck = false; input.maxLength = 22;
  input.setAttribute('enterkeyhint', 'search'); input.addEventListener('input', () => model.type(input.value));
  field.append(node('span', '', friendText.field), input);
  const search = keyed(button(friendText.search, { onPress: () => form.requestSubmit() }), 'search'); search.classList.add('friend-go');
  form.append(field, search);
  form.addEventListener('submit', event => { event.preventDefault(); if (!typedName(input.value)) { say(friendText.hint); input.focus(); } void model.search(); });
  const answer = place(node('div', 'friend-answer'), 'answer'), toLink = keyed(button(personText.link, { onPress: link }), 'link');
  page.append(live, slot, head, box, form, answer, toLink);

  /** A screen reader hears a line once. The same line again needs an empty line between the two. */
  const say = (text: string) => { live.textContent = live.textContent === text ? `${text}\u00a0` : text; };
  const more = (player: Friend, key: string): HTMLButtonElement[] => {
    if (!options) return [];
    const control: HTMLButtonElement = keyed(button('Report or block', { icon: 'more', iconOnly: true, onPress: () => options(player, control) }), key);
    control.setAttribute('aria-label', `Report or block ${player.handle}`);
    return [control];
  };
  /** The name, and a line under it. A line that says the name itself stands alone. */
  const says = (player: { handle: string }, line?: Say | null) => {
    const copy = node('span', 'people-row-copy');
    if (!line?.named) copy.append(node('strong', '', player.handle));
    if (line) copy.append(node('span', 'friend-line', line.text));
    return copy;
  };
  const asks: Say = { text: friendText.asks, named: false };
  const aloud = (player: { handle: string }, line: Say | null | undefined) => !line ? '' : line.named ? line.text : `${player.handle}: ${line.text}`;
  const then = (press: Promise<void>) => void press.then(answered);

  /** The place of a request: the request with its two answers, or the result of the last answer and the way to the next request.
   * "Next request" stands above the two answers, so that a second press on an answer reaches nothing. */
  function request(view: FriendsView, gold: boolean) {
    slot.hidden = !view.slot;
    if (!view.request) {
      const row = node('div', 'people-row'); row.append(node('p', 'friend-news', view.news));
      if (view.more) row.append(keyed(button(friendText.next, { onPress: () => { model.next(); page.querySelector<HTMLElement>('[data-focus=request]')?.focus({ preventScroll: true }); } }), 'next'));
      slot.replaceChildren(row); return;
    }
    const { player, fault } = view.request, busy = view.busy === player.user_id;
    const row = place(node('div', 'people-row'), 'request'), actions = node('div', 'friend-actions');
    row.append(face(player), says(player, fault ?? asks), ...more(player, 'ask-more'));
    const accept = keyed(button(friendText.accept, { kind: gold ? 'main' : 'quiet', busy, onPress: () => then(model.accept(player)) }), 'accept');
    const notNow = keyed(button(friendText.notNow, { onPress: () => then(model.notNow(player)) }), 'not-now');
    accept.setAttribute('aria-label', `Accept ${player.handle} as a friend`);
    actions.append(accept, notNow); slot.replaceChildren(row, actions);
  }
  function friendRow(view: FriendsView, player: Friend): HTMLElement {
    const note = view.note?.user_id === player.user_id ? view.note : null, busy = view.busy === player.user_id, gone = view.gone.get(player.user_id);
    if (view.editing) {
      const row = node('div', 'people-row friend-row'); row.dataset.player = player.user_id;
      if (gone) { place(row, `remove-${player.user_id}`).append(face(player), says(player), node('span', 'friend-done', gone)); return row; }
      const remove = keyed(button(friendText.remove, { busy, onPress: () => then(model.remove(player)) }), `remove-${player.user_id}`);
      remove.setAttribute('aria-label', `${friendText.remove} ${player.handle}`);
      row.append(face(player), says(player, note), remove, ...more(player, `more-${player.user_id}`));
      return row;
    }
    // The whole row is the button.
    const row = keyed(button(personText.invite, { busy, onPress: () => void invite(player) }), `friend-${player.user_id}`); row.dataset.player = player.user_id;
    row.classList.add('people-row', 'friend-row'); row.setAttribute('aria-label', `${personText.invite} to ${player.handle}`);
    row.prepend(face(player), says(player, note));
    return row;
  }
  function list(view: FriendsView): HTMLElement[] {
    const failed = view.list === 'failed' ? [node('p', '', friendText.failed), keyed(button(friendText.again, { onPress: () => void model.load() }), 'again')] : [];
    if (view.any) return [...failed, ...view.friends.length ? view.friends.map(player => friendRow(view, player)) : []];
    if (failed.length) return failed;
    if (view.list === 'loading') return Array.from({ length: LOADING_ROWS }, () => node('div', 'people-row friend-row friend-loading'));
    const mine = me();
    return mine?.handle ? [picture(figureOf(mine.icon, mine.handle), 'large'), node('p', '', friendText.myName(mine.handle))] : [];
  }
  /** One tab stop for the list: the arrow keys go from friend to friend, so the search is one Tab away from the first of 200. */
  let stop: string | undefined;
  const rows = () => [...box.querySelectorAll<HTMLElement>('.friend-row[data-player]')];
  const controls = (row: HTMLElement): HTMLElement[] => row.matches('button') ? [row] : [...row.querySelectorAll('button')];
  function tabStop() {
    const all = rows(), open = all.filter(row => controls(row).length), at = open.find(row => row.dataset.player === stop) ?? open[0];
    for (const row of open) for (const control of controls(row)) control.tabIndex = row === at ? 0 : -1;
  }
  box.addEventListener('focusin', event => { const player = (event.target as HTMLElement).closest<HTMLElement>('[data-player]')?.dataset.player; if (player) { stop = player; tabStop(); } });
  box.addEventListener('keydown', event => {
    const open = rows().filter(row => controls(row).length || row.contains(document.activeElement)), at = open.findIndex(row => row.contains(document.activeElement));
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: open.length - 1 }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    const next = open[Math.min(Math.max(to, 0), open.length - 1)], column = controls(open[at]).indexOf(document.activeElement as HTMLElement), choice = controls(next);
    (choice[Math.min(Math.max(column, 0), choice.length - 1)] ?? next).focus();
  });
  function found({ answer, busy }: FriendsView): HTMLElement[] {
    if (answer.kind === 'none') return [node('p', 'friend-line', friendText.hint)];
    if (answer.kind === 'line') return [node('p', answer.good ? 'friend-news' : 'people-status', answer.text)];
    const { player } = answer, row = node('div', 'people-row');
    if ('say' in answer) { row.append(face(player), says(player, answer.say)); return [row]; }
    const accept = answer.action === 'accept';
    const add = keyed(button(accept ? friendText.accept : friendText.add, { kind: 'main', busy: busy === player.user_id, onPress: () => then(model.add()) }), 'add');
    add.setAttribute('aria-label', accept ? `Accept ${player.handle} as a friend` : `Add ${player.handle} as a friend`);
    // The gold button leaves no room for the name and a fault: the name still stands in the field above.
    row.append(face(player), says(player, answer.fault ? { ...answer.fault, named: true } : accept ? asks : null), add);
    return [row];
  }
  /** The answer in one line for a screen reader. */
  function spoken({ answer }: FriendsView): string {
    if (answer.kind === 'none') return '';
    if (answer.kind === 'line') return answer.text;
    const { player } = answer;
    return 'say' in answer ? aloud(player, answer.say) : answer.fault ? aloud(player, answer.fault) : answer.action === 'accept' ? `${player.handle} ${friendText.asks}` : player.handle;
  }
  /** What the page said at the last drawing: only a new line is spoken. */
  let before: string[] = [];
  function speak(view: FriendsView) {
    const name = (id?: string) => view.friends.find(friend => friend.user_id === id)?.handle ?? '', left = [...view.gone].at(-1);
    const lines = [view.note ? aloud({ handle: name(view.note.user_id) }, view.note) : '', view.request ? aloud(view.request.player, view.request.fault) : '', view.news, left ? `${name(left[0])}: ${left[1]}` : '', spoken(view)];
    const news = lines.find((line, at) => line && line !== before[at]); before = lines;
    if (news) say(news);
  }
  /** Where the focus goes when its control is gone. An answer leads to "Next request", never to a button that answers. */
  const AFTER: Record<string, string[]> = { accept: ['next', 'slot'], 'not-now': ['next', 'slot'], 'ask-more': ['next', 'slot'], next: ['slot'], add: ['answer'], again: ['box'], edit: ['box'] };
  function draw(view: FriendsView) {
    const active = document.activeElement as HTMLElement | null, key = active && page.contains(active) ? active.dataset.focus : undefined, top = box.scrollTop;
    const { answer: result } = view, answers = result.kind === 'player' && 'action' in result, empty = view.list === 'ready' && !view.any;
    // One gold button at a time: the next step.
    request(view, !answers); toLink.dataset.kind = !view.request && (empty && result.kind === 'none' || result.kind === 'line' && result.text === friendText.none) ? 'main' : 'quiet';
    head.toggleAttribute('data-empty', empty); edit.toggleAttribute('data-away', !view.friends.length && !view.editing); setButtonState(edit, { label: view.editing ? friendText.done : friendText.edit });
    box.dataset.state = view.any ? view.friends.length ? 'friends' : 'none' : view.list === 'ready' ? 'none' : view.list; box.setAttribute('aria-busy', String(view.list === 'loading'));
    box.replaceChildren(...list(view)); box.scrollTop = top; tabStop();
    if (typedName(input.value) !== typedName(view.typed)) input.value = view.typed;
    setButtonState(search, { busy: view.searching, label: view.searching ? friendText.searching : friendText.search });
    answer.replaceChildren(...found(view)); speak(view);
    if (!key || page.contains(document.activeElement)) return;
    for (const next of [key, ...AFTER[key] ?? [], 'box']) {
      const control = page.querySelector<HTMLElement>(`[data-focus="${next}"]:not([hidden])`);
      if (control) { control.focus({ preventScroll: true }); return; }
    }
  }
  return { element: page, draw };
}
