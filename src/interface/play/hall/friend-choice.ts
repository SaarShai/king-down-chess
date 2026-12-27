import type { Friend } from '../../../match/protocol';
import { friendsModel, typedName } from '../../people/friends';
import { friendText, personText } from '../../people/screens/copy';
import type { FriendsHost } from '../../people/screens/friends';
import type { PersonHost, Rules } from '../../people/screens/person';
import { playerOptions } from '../../people/screens/safety';
import { widthOf } from '../page/letters';
import { cream, gold, ground, soft, terrace } from './friend-terrace';

interface Actions {
  close(): void;
  link(): void;
  signIn(): void;
  sent(message: string): void;
  change(name: 'powers' | 'cards', on: boolean): Rules;
}
/** Real friends in the place of the portraits on Play a friend. The centre is selected.
 * A second press on that portrait edits it. Only the sword can send an invitation. */
export async function chooseFriend(table: HTMLElement, host: PersonHost & { friends: FriendsHost }, rules: Rules, actions: Actions) {
  const room = terrace(personText.title, actions.close), { pen, key, say, face, tell } = room;
  // When a search or request changes the sword, a second tap must not do the new action.
  const sword = (word: string, press: () => void, name?: string, busy?: boolean) => room.sword(word, () => {
    if (performance.now() - lastMain < 350) return;
    lastMain = performance.now(); press();
  }, name, busy);
  const { friends } = host, me = host.me(), named = !!me?.handle;
  const input = document.createElement('input');
  input.type = 'text'; input.name = 'handle'; input.autocomplete = 'off'; input.autocapitalize = 'none';
  input.maxLength = 22; input.spellcheck = false; input.enterKeyHint = 'search';
  input.setAttribute('aria-label', 'Player name');
  let browsing = false, lastMain = -Infinity, selected = '', timer = 0, closed = false;
  const redraw = () => room.paint();
  const model = friendsModel({
    api: friends.api, requests: friends.requests(), me: () => me?.handle ?? null, online: host.online,
    invite: player => host.invite({ user_id: player.user_id }, rules), changed: redraw,
  });
  const active = () => !closed && table.isConnected && host.me()?.handle === me?.handle;
  function leave() { closed = true; clearTimeout(timer); room.dispose(); }
  const choose = (player: Friend) => { selected = player.user_id; redraw(); };
  function move(step: number) {
    const { friends: list, busy } = model.view();
    if (busy || list.length < 2) return;
    const index = list.findIndex(p => p.user_id === selected);
    choose(list[(index + step + list.length) % list.length]);
    room.button('face-0')?.focus({ preventScroll: true });
  }
  function search() {
    if (!typedName(input.value)) { input.focus(); tell(friendText.hint); return; }
    input.blur();
    selected = model.view().friends.find(player => player.handle === typedName(input.value))?.user_id ?? '';
    void model.search().then(watch);
  }
  input.addEventListener('input', () => { selected = ''; model.type(input.value); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); search(); } });
  input.onfocus = input.onblur = redraw;
  room.page.addEventListener('keydown', e => {
    if (!(e.target as HTMLElement).dataset.key?.startsWith('face-')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1); }
  });
  let down = 0, swipe = false;
  room.page.addEventListener('pointerdown', e => {
    down = (e.target as HTMLElement).dataset.key?.startsWith('face-') ? e.clientX : NaN; swipe = false;
  });
  room.page.addEventListener('pointerup', e => {
    if (Math.abs(down - e.clientX) > 25) { swipe = true; move(down > e.clientX ? 1 : -1); }
  });
  // Check the list, never a name. A private refusal and an unanswered request stay identical.
  function watch() {
    clearTimeout(timer);
    const { answer } = model.view();
    if (!active() || answer.kind !== 'player' || answer.player.state !== 'asked') return;
    timer = window.setTimeout(async () => {
      if (!active()) return;
      if (!document.hidden && !room.element.inert) {
        try { await model.checkAsked(); } catch { /* Keep Asked through a lost connection. */ }
      }
      watch();
    }, 5000);
  }
  const answer = async (action: Promise<void>) => {
    await action;
    if (!active()) return;
    friends.changed(); watch();
  };
  const send = async (player: Friend) => {
    if (active() && await model.invite(player) && active()) actions.sent(personText.inviteSent(player.handle));
  };
  const manage = (player: Friend, source: HTMLButtonElement) => {
    if (friends.safety) playerOptions(friends.safety, { user_id: player.user_id }, source, () => { model.blocked(player); friends.changed(); });
  };
  // The immediate reading can finish before the pictures. Only the first read may reserve a request.
  function focusSearch() {
    const view = model.view();
    if (named && !closed && view.list === 'ready' && !view.any && !view.request && input.isConnected && matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
  }
  if (named) void model.load().then(() => {
    if (closed) return;
    model.open(); redraw(); focusSearch();
  });
  await room.open(table, ({ w, h, phone, wide, trim, cx, zoom, target }) => {
    const v = model.view(), { answer: result, request, busy, editing } = v;
    const tap = Math.max(target, phone ? 82 : 52), muted = !!busy, short = wide && tap > 60;
    const cy = (phone ? 696 : short ? 480 : wide ? 546 : 556) - trim;
    const base = (phone ? 780 : short ? 552 : wide ? 622 : 632) - trim;
    const field = (phone ? 878 : short ? 710 : wide ? 684 : 699) - trim;
    const link = short ? field : Math.max(field + tap, (phone ? 968 : wide ? 744 : 764) - trim);
    // Keep the two switches together above the portraits. A short landscape screen has room beside the sword.
    const row = short ? h - Math.max(102, tap) / 2 : cy - 64 - tap / 2;
    if (!short) { pen.fillStyle = ground; pen.fillRect(0, Math.floor(row - 24), w, 58); }
    const controls = room.picture('/ui/lands/rooms/controls.webp');
    for (const feature of ['powers', 'cards'] as const) {
      const on = rules === feature || rules === 'both', label = feature === 'powers' ? 'Powers' : 'Cards';
      const x = cx + (feature === 'powers' ? -1 : 1) * (short ? 485 : 112);
      say(label, x - 42, row + 7, 22);
      if (controls) pen.drawImage(controls, on ? 180 : 250, 0, 67, 31, x + 21, row - 15, 67, 31);
      else say(on ? 'On' : 'Off', x + 54, row + 7, 20, gold);
      const button = key(feature, { name: label, at: [x - 101, row - tap / 2, 202, tap], busy: muted,
        press: () => { rules = actions.change(feature, !on); redraw(); } });
      button.setAttribute('role', 'switch'); button.setAttribute('aria-checked', String(on));
    }
    function word(id: string, text: string, x: number, y: number, press: (source: HTMLButtonElement) => void, label = text, colour: typeof cream | typeof gold = cream) {
      const width = Math.max(tap, widthOf(text, 20) + 20);
      say(text, x, y, 20, colour);
      key(id, { name: label, at: [x - width / 2, y - 7 - tap / 2, width, tap], press, busy: muted });
    }
    const help = 'Friend has no account?', a = widthOf(help, 20), b = widthOf(personText.link, 20), x = cx - Math.floor((a + 14 + b) / 2) + (short ? 300 : 0);
    const rule = (left: number, y: number, length: number) => { pen.fillStyle = '#5b638d'; pen.fillRect(left, y + 8, length, 1); };
    if (!named) {
      say(me ? 'Choose a player name' : 'Sign in to play a friend', cx, base, 28);
      sword(me ? 'Choose a name' : 'Sign in', actions.signIn);
    } else {
      const list = v.friends, found = result.kind === 'player' ? result.player : undefined;
      // A typed whole name wins over the most recent prefix, even outside the visible portraits.
      const middle = Math.max(0, list.findIndex(p => selected ? p.user_id === selected : p.handle === typedName(v.typed)));
      const person = list[middle], removed = person && v.gone.get(person.user_id);
      const showRequest = !browsing && request && result.kind === 'none' && !v.typed && !editing;
      const searchMain = !showRequest && !found && !editing && (!person || !!v.typed && !selected && typedName(v.typed) !== person.handle);
      let words = v.note?.user_id === person?.user_id ? v.note?.text ?? '' : '';
      if (showRequest) {
        const { player, fault } = request;
        face(player.handle, player.icon, cx, cy - 14, 72);
        words = fault?.text ?? `${player.handle} ${friendText.asks}`;
        say(words, cx, base - 33, 22, cream, w - 40, .5, 2);
        word('accept', friendText.accept, cx - (short ? 190 : 151), base + 11, () => void answer(model.accept(player)), `Accept ${player.handle} as a friend`, gold);
        word('later', friendText.notNow, cx - 30, base + 11, () => void answer(model.notNow(player)));
        word('safety', 'Report or block', cx + (short ? 150 : 125), base + 11, from => manage(player, from));
        // Search and link stay at their usual heights. The sword opens the list without answering.
        sword(friendText.list, () => { browsing = true; redraw(); });
      } else if (found) {
        if (found.user_id) face(found.handle, found.icon, cx, cy, phone ? 104 : 92);
        const action = result.kind === 'player' && 'action' in result ? result : undefined;
        words = action?.fault?.text ?? (result.kind === 'player' && 'say' in result ? result.say.text : found.handle);
        say(words, cx, base, 24, cream, w - 42, .5, 2);
        if (action) sword(action.action === 'add' ? friendText.add : friendText.accept, () => { selected = action.player.user_id; void answer(model.add()); }, undefined, muted);
        else sword('Your friends', clear);
      } else if (v.list === 'failed' && !v.any) {
        say(friendText.failed, cx, base, 24); sword(friendText.again, () => void model.load());
      } else if (person) {
        if (!searchMain) selected = person.user_id;
        const gaps = phone ? [0, 120, 208, 292] : wide ? [0, 150, 272, 394] : [0, 136, 246, 357];
        const before = Math.min(3, Math.floor((list.length - 1) / 2)), after = Math.min(3, list.length - 1 - before);
        for (let i = -before; i <= after; i++) {
          const p = list[(middle + i + list.length) % list.length], n = Math.abs(i), px = cx + Math.sign(i) * gaps[n];
          const side = i ? phone ? 66 : 68 : phone ? 104 : 92;
          face(p.handle, p.icon, px, cy, side);
          if (px - 30 > 0 && px + 30 < w) say(p.handle, px, base, 24, i ? cream : gold, i ? phone ? 82 : 105 : phone ? 130 : 140);
          const width = Math.max(target, i ? phone ? 84 : 108 : phone ? 126 : 136);
          key('face-' + i, { name: i ? p.handle : `${editing ? friendText.done : friendText.edit} ${p.handle}`, selected: !i,
            at: [px - width / 2, cy - 56, width, base - cy + 64], busy: muted,
            press: () => { if (!swipe) { if (i) choose(p); else model.edit(!editing); } },
          });
        }
        if (editing) {
          if (removed) say(removed, cx, field, 22);
          else {
            word('remove', 'Remove friend', cx - 106, field, () => void answer(model.remove(person)));
            word('safety', 'Report or block', cx + 110, field, from => manage(person, from));
          }
          sword(friendText.done, () => model.edit(false), undefined, muted);
        } else if (searchMain) sword(friendText.search, search, undefined, muted || v.searching);
        else sword(personText.invite, () => void send(person), `Send invite to ${person.handle}`, muted || v.searching);
      } else {
        if (v.list === 'loading') say('Loading…', cx, base, 24, soft);
        else if (!v.any) { face(me!.handle!, me!.icon, cx, cy, phone ? 104 : 92); say(friendText.myName(me!.handle!), cx, base, 24); }
        if (result.kind === 'line' && result.text === friendText.none) sword(personText.link, actions.link, undefined, muted);
        else sword(friendText.search, search, undefined, muted || v.searching);
      }
      if (result.kind === 'line') {
        words = result.text;
        if (searchMain && !person && v.any) say(words, cx, base, 22);
      }
      if (v.news && !words && !v.more && !v.typed) words = v.news;
      if (words && !found && !showRequest && !editing && !(result.kind === 'line' && searchMain && !person && v.any)) say(words, cx, link + (phone ? 64 : short ? 46 : wide ? 29 : 35), 18, soft, w - 36);
      tell(words);
      if ((browsing && request || v.more) && !editing && !found && !v.typed && !words) {
        word('next', request ? friendText.requests : friendText.next, cx, short ? link : link + (phone ? 72 : 36), () => { browsing = false; if (request) redraw(); else model.next(); });
      }
      input.hidden = editing;
      if (!editing) {
        const left = x - (short ? 600 : 0), sw = widthOf(friendText.search, 20), right = left + a + 14 + b;
        const span = right - left - (!v.any && searchMain ? 0 : Math.max(tap, sw + 38));
        if (input.value !== v.typed) input.value = v.typed;
        if (!input.isConnected) room.page.append(input);
        input.style.fontSize = Math.max(25, Math.ceil(16 / zoom)) + 'px';
        room.place(input, [left, field - 7 - tap / 2, span, tap]);
        if (document.activeElement !== input) say(input.value || 'Player name', left, field, 20, input.value ? cream : soft, span, 0);
        rule(left, field, span);
        if (v.any || !searchMain) word('search', v.searching ? friendText.searching : friendText.search, right - Math.floor(sw / 2), field, search, friendText.search, gold);
      }
    }
    if (named && !v.friends.length && result.kind === 'line' && result.text === friendText.none) return;
    say(help, x, link, 20, soft, a, 0); say(personText.link, x + a + 14, link, 20, cream, b, 0);
    rule(x + a + 14, link, b);
    key('link', { name: personText.link, at: [x, link - 7 - tap / 2, a + b + 14, tap], press: actions.link, busy: muted });
  });
  focusSearch();
  function clear() { selected = ''; model.clear(); }
  return { leave, element: room.element };
}
