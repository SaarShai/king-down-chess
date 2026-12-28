/**
 * The setup of a match on Home. The two kings stand on the page; under them are the plates "You" and "Bot", the switches
 * Powers and Cards, and the clock. What stands here is the match that Play starts. The rules are in setup-rules.ts.
 * A plate or the clock opens its choices in the wood, at the place of the tiles, and Done stands where Play stood.
 * Names that home.css uses, in Oak and in Pixel: .home-duel holds .home-king (data-seat=own|other) and .home-deal, the four
 * cards; .home-setup holds .home-tile (data-tile=powers|cards|clock, data-on) and .home-plate (data-seat=own|other);
 * .home-choice is the page of a plate or of the clock, with .home-done.
 */
import './oak/home.css';
import { button, choiceGroup, icon, switchRow } from '../ui/kit.js';
import { KINGS, type Color, type KingName, type PowerName } from '../../rules/engine';
import { RELEASED_CARDS } from '../../content/cards';
import { POWER_NAME, usesAllowed } from '../../powers-ui';
import { off, pixel, poses, still } from '../motion/play';
import { drawn, turnsRound } from '../motion/screens';
import { STEP } from '../motion/times';
import { pulse, sound } from './fx';
import { kingPortrait } from './king-portrait';
import { levelPill } from './level-pill';
import { changeDraft, customSetupEnabled, kingChoices, previewRules } from './new-game';
import { powerMark } from './power-mark';
import { hasCards, hasPowers, SKILLS, type Level } from './saved';
import { nextStyle } from './tempers-on';
import { chooseRival, rivalWords } from './crowns/road';
import { easeWords } from './crowns/ease';
import { canPlay, cardless, changeSeats, pickKing, seatKing, setFeatures, standIn, type Feature, type Seats } from './setup-rules';
import { clockWords, isSpeedPreset, speedAtZero, speedSentence, SPEED_PRESETS, SPEED_TIMES } from './solo-clock';
import { cardLine, kingLabel, panelText, setupLine, text } from './texts';
import { kingDisplayName } from '../../king-label';

export type HomeChoice = 'own' | 'other' | 'clock';
export interface HomeSetupHost {
  seats(): Seats;
  /** Keep the new choice. */
  change(next: Seats): void;
  /** The match that waits, while Home shows it: its kings stand on the page, and there is nothing to choose. */
  waiting(): { own: KingName; other: KingName; side: Color } | null;
  /** The first visit: the kings and Play, no choices yet. */
  first(): boolean;
  /** A choice opened (null: it closed). */
  opened(choice: HomeChoice | null): void;
  /** Behind the hall a choice is the whole page of the next match: the other choices stand at its foot. Its gold button says Done, or Play when a match waits that a new one ends. Null: the plain Home. */
  page(): 'done' | 'play' | null;
  start(source: HTMLButtonElement): void;
  card(index: number): HTMLImageElement;
  levelLine(level: Level): string;
}
export interface HomeSetup {
  /** The plates, the tiles and the open choice: they stand in the wood. */
  element: HTMLElement;
  /** The kings and the four cards: they stand over the wood. */
  duel: HTMLElement;
  update(): void;
  /** Open the choices of a plate, or of the clock. */
  open(next: HomeChoice): void;
  /** Close the open choice. False: none was open. */
  close(): boolean;
}

const words = {
  you: 'You', bot: 'Bot', white: 'White', clock: 'Clock', done: 'Done', play: 'Play', deal: 'The 4 cards', forCards: 'with cards',
  notWithCards: 'not with cards', once: 'Once per match.', uses: (n: number) => `${n} uses.`,
  kingAlone: (king: string) => `Cards are off now. The ${king} cannot use them.`, kingsAlone: (kings: string[]) => `Choosing ${kings.slice(0, -1).join(', ')} or ${kings.at(-1)} turns Cards off.`, powerAlone: (power: string) => `Cards are off now. ${power} does not work with them.`,
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
const nameOf = (king: KingName) => kingLabel(king, 0);
const picture = (src: string, className = '') => { const img = el('img', className); img.src = src; img.alt = ''; return img; };
export function homeSetup(host: HomeSetupHost): HomeSetup {
  const element = el('section', 'home-setup'), duel = el('div', 'home-duel');
  element.setAttribute('aria-label', 'Your next match');
  // The pictures here have their own sizes (pixel/home.css): the skin does not fit them again.
  duel.dataset.pxi = 'no';
  const draft = () => host.seats().draft;
  const status = el('p', 'home-setup-status kd-sr'); status.setAttribute('role', 'status');

  /* The kings. A press on a king is the same as a press on his plate; the plate is the control for keys and readers. */
  const figure = (seat: 'own' | 'other') => {
    const box = el('div', 'home-king'); box.dataset.seat = seat; box.setAttribute('aria-hidden', 'true');
    box.addEventListener('click', () => { if (plates[seat].isConnected && !plates[seat].hidden && plates[seat] instanceof HTMLButtonElement) plates[seat].click(); });
    return box;
  };
  const plates: Record<'own' | 'other', HTMLElement> = { own: el('div'), other: el('div') };
  const figures = { own: figure('own'), other: figure('other') };
  const prize = el('p', 'home-prize'), deal = el('div', 'home-deal'), who = el('p', 'home-who'), rule = el('p', 'home-deal-rule');
  deal.setAttribute('role', 'group'); deal.setAttribute('aria-label', words.deal);
  who.setAttribute('aria-hidden', 'true'); rule.setAttribute('role', 'status'); rule.hidden = true;
  // The size of the kings follows this inner box: it has the height that the wood leaves (home.css).
  const arena = el('div', 'home-arena'); arena.append(figures.own, figures.other);
  duel.append(arena, prize, deal, rule, who);

  function stand(seat: 'own' | 'other', king: KingName, side: Color) {
    const box = figures[seat], name = `${king}-${side}`;
    if (box.dataset.king === name) return;
    const [old, ...older] = [...box.children].reverse() as HTMLElement[];
    for (const gone of older) gone.remove();
    const now = kingPortrait(king, side); box.dataset.king = name; box.append(now);
    if (!old || !box.isConnected || still() || off()) { old?.remove(); return; }
    // He stays until the picture of the next one is here, so the place is never empty.
    now.style.visibility = 'hidden';
    void drawn(now).then(() => {
      now.style.removeProperty('visibility');
      if (!now.isConnected || !old.isConnected) { old.remove(); return; }
      if (pixel()) turnsRound(old, now, 0); else old.remove();
    });
  }

  /* The plates, the switches and the clock. */
  const row = el('div', 'home-plates'), tiles = el('div', 'home-tiles'), choiceBox = el('div', 'home-choice');
  choiceBox.setAttribute('role', 'group'); choiceBox.hidden = true;
  const switches = {} as Record<Feature, HTMLButtonElement>;
  const makeSwitch = (name: Feature) => {
    const node = switchRow(name === 'powers' ? 'Powers' : text.cards, '', name === 'powers' ? hasPowers(draft().setup) : hasCards(draft().setup));
    node.classList.add('home-tile'); node.dataset.tile = name;
    node.addEventListener('kd-change', event => flip(name, (event as CustomEvent<{ checked: boolean }>).detail.checked));
    return switches[name] = node;
  };
  const clock = button(words.clock, { onPress: () => open(choice === 'clock' ? 'other' : 'clock') }), clockValue = el('span', 'home-tile-value');
  clock.classList.add('home-tile'); clock.dataset.tile = 'clock'; clock.append(clockValue);
  tiles.append(makeSwitch('powers'), makeSwitch('cards'), clock);
  const done = button(words.done, { kind: 'main', onPress: () => { if (host.page() === 'play') host.start(done); else close(); } });
  done.classList.add('home-done', 'table-primary'); done.prepend(el('span', 'play-gold')); done.hidden = true;
  element.append(row, tiles, choiceBox, done, status);

  function flip(name: Feature, on: boolean) {
    const next = setFeatures(host.seats(), [name], on, customSetupEnabled());
    host.change(next.seats); update();
    // At the foot of an open choice a switch also changes what stands above it. Without powers your King is the plain one: there is nobody to choose.
    if (choice === 'own' && !hasPowers(draft().setup)) open('other'); else if (choice) { told = ''; spare = roomForLine(); redraw(); }
    sound(on ? 'ting' : 'tick', { volume: on ? .5 : .4 }); pulse('light');
    if (on && name === 'powers') for (const medal of row.querySelectorAll('img.home-medal')) poses(medal, [{ y: -4 }, { y: -2 }, { y: 1 }], { rest: true });
    if (next.deal) [...deal.children].forEach((card, i) => {
      poses(card, [{ y: 20 }, { y: 8 }, { y: -2 }], { delay: i * STEP, rest: true });
      if (!off()) setTimeout(() => sound('pass', { volume: .5 }), i * STEP);
    });
  }

  function plate(own: boolean) {
    const seat = own ? 'own' : 'other', now = draft(), powers = hasPowers(now.setup), swap = standIn(now, own);
    const king = now.game.rules.kings[own ? now.player : now.player ^ 1], name = nameOf(seatKing(now, own)), level = text[now.level];
    // With Powers off your king is the plain one of White: there is nobody to choose.
    const node = own && !powers ? el('div') : button(own ? words.you : words.bot, { onPress: () => open(seat) });
    node.className = 'home-plate'; node.dataset.seat = seat;
    const copy = el('span', 'home-plate-copy');
    const second = swap ? swap.from.king === swap.to.king ? POWER_NAME[swap.to.power] : name : own ? powers ? name : words.white : level;
    copy.append(el('strong', '', own ? words.you : words.bot), ' ', el('span', '', second));
    // "Spirit King, for cards": on a narrow plate the reason stands beside You (home.css), so no line ends with the comma.
    if (swap) { const why = el('span', 'home-for'); why.append(el('i', '', ', '), words.forCards); copy.append(why); node.dataset.swap = ''; }
    if (node instanceof HTMLButtonElement) {
      copy.dataset.buttonLabel = ''; node.setAttribute('aria-haspopup', 'true');
      node.setAttribute('aria-label', [own ? words.you : words.bot, powers ? `${name}, ${POWER_NAME[king!.power]}` : '', swap ? words.forCards : '', own ? '' : level].filter(Boolean).join(', '));
    }
    // The medal and the arrow keep their places while they are not there, so a switch moves no word.
    node.replaceChildren(powers && king ? picture(powerMark(king.power, true), 'home-medal') : el('span', 'home-medal'), copy, node instanceof HTMLButtonElement ? icon('down') : el('span', 'home-plate-end'));
    node.dataset.sig = JSON.stringify([powers, king, level, swap]);
    return node;
  }

  function drawDeal() {
    const now = draft(), hand = !host.waiting() && !host.first() && hasCards(now.setup) ? now.game.context.rules.hands[now.player] : [], sig = hand.join();
    if (deal.dataset.sig === sig) return;
    deal.dataset.sig = sig; rule.hidden = true;
    deal.replaceChildren(...hand.map(card => {
      const at = RELEASED_CARDS.findIndex(entry => entry.id === card);
      const node = button(RELEASED_CARDS[at]?.name ?? card, { onPress: () => {
        const line = cardLine(card), same = !rule.hidden && rule.dataset.card === card;
        for (const other of deal.children) other.setAttribute('aria-expanded', 'false');
        rule.hidden = same; rule.dataset.card = card; rule.textContent = same ? '' : line; node.setAttribute('aria-expanded', String(!same));
        sound('tick', { volume: .4 });
      } });
      node.classList.add('home-deal-card'); node.setAttribute('aria-expanded', 'false'); node.prepend(host.card(at));
      return node;
    }));
  }

  /* The page of a plate, and of the clock. */
  let choice: HomeChoice | null = null, told = '', spare = false, alone = '';
  const roomForLine = () => choice !== 'clock' && hasPowers(draft().setup) && hasCards(draft().setup);
  function open(next: HomeChoice) {
    if (choice === next) return;
    choice = next; told = ''; spare = roomForLine(); rule.hidden = true;
    // With Cards on the page says from the start who turns them off. The line stays while the page is open, so nothing moves.
    alone = spare ? words.kingsAlone(cardless(draft()).map(kingDisplayName)) : '';
    host.opened(choice); update(); drawChoice();
    sound('tick', { volume: .4 }); pulse('light');
    (choiceBox.querySelector<HTMLElement>('[aria-pressed=true], [aria-checked=true]') ?? done).focus({ preventScroll: true });
    poses(choiceBox, [{ y: 6 }, { y: 2 }]);
  }
  function close() {
    if (!choice) return false;
    const back = choice; choice = null;
    host.opened(null); update(); choiceBox.replaceChildren();
    (back === 'clock' ? clock : plates[back]).focus({ preventScroll: true });
    sound('tick', { volume: .35 });
    return true;
  }
  /** Draw the choices again and keep the focus on the same one. */
  function redraw() {
    const kept = (document.activeElement as HTMLElement | null)?.dataset.focus;
    drawChoice();
    if (kept) choiceBox.querySelector<HTMLElement>(`[data-focus="${kept}"]`)?.focus({ preventScroll: true });
  }
  function drawChoice() {
    if (!choice) return;
    choiceBox.setAttribute('aria-label', choice === 'clock' ? words.clock : choice === 'own' ? panelText.yourKing : panelText.botKing);
    choiceBox.replaceChildren(...choice === 'clock' ? times() : [...hasPowers(draft().setup) ? kings(choice === 'own') : [], ...choice === 'other' ? [levels()] : []]);
  }

  function times() {
    const speed = draft().options.speed ?? 'off';
    const group = choiceGroup(panelText.speed, SPEED_PRESETS.map(value => ({ value, label: value === 'off' ? text.off : SPEED_TIMES[value].label })), speed);
    group.classList.add('home-times'); group.querySelector('legend')!.classList.add('kd-sr');
    group.querySelectorAll<HTMLElement>('[role=radio]').forEach((radio, i) => {
      const preset = SPEED_PRESETS[i];
      if (preset === 'off') return;
      radio.title = speedSentence(preset);
      radio.setAttribute('aria-label', `${SPEED_TIMES[preset].eachTurn ? panelText.eachTurn : panelText.wholeMatch}, ${clockWords(SPEED_TIMES[preset].initialMs)}`);
    });
    const heading = el('p', 'home-choice-name', words.clock); heading.setAttribute('aria-hidden', 'true');
    const names = el('div', 'home-times-names'); names.setAttribute('aria-hidden', 'true');
    names.append(el('span', '', panelText.eachTurn), el('span', '', panelText.wholeMatch));
    group.querySelector('.kd-segments')!.before(names);
    const line = el('p', 'home-line', speedAtZero(speed)); line.setAttribute('role', 'status');
    group.addEventListener('kd-change', event => {
      const { value } = (event as CustomEvent<{ value: unknown }>).detail;
      if (!isSpeedPreset(value)) return;
      const { speed: _, ...rest } = draft().options;
      host.change(changeSeats(host.seats(), { options: value === 'off' ? rest : { ...rest, speed: value } }));
      line.textContent = speedAtZero(value); update(); sound('clink', { volume: .34 }); pulse('tick');
    });
    return [heading, group, line];
  }

  function levels() {
    const now = draft(), bot = (now.player ^ 1) as Color;
    const describe = (level: Level) => (pixel() ? nextStyle(now.game, SKILLS[level], bot) : undefined) ?? host.levelLine(level);
    return levelPill(now.level, describe, level => { host.change({ ...host.seats(), draft: changeDraft(draft(), { level }) }); update(); });
  }

  function kings(own: boolean) {
    const now = draft(), cards = hasCards(now.setup), side = (own ? now.player : now.player ^ 1) as Color, here = now.game.rules.kings[side]!;
    const rules = previewRules(now.game.context.rules), legal = kingChoices(cards ? 'both' : 'powers');
    // The newest wish wins: a king or a power that cannot join cards is chosen all the same, and Cards goes off. The page said so of the kings before; of a power one line says it.
    const choose = (king: KingName, power?: PowerName, why = '') => {
      if (king === here.king && (!power || power === here.power)) { if (told) { told = ''; redraw(); } return; }
      const next = pickKing(why ? setFeatures(host.seats(), ['cards'], false).seats : host.seats(), own, king, power);
      if (!next) return;
      told = power ? why : ''; if (!own) chooseRival(next.draft.options.opponentKing!); host.change(next); update(); redraw(); status.textContent = why;
      sound('impact', { king, volume: .45 }); pulse('light');
    };
    const heads = el('div', 'home-heads'); heads.setAttribute('role', 'group'); heads.setAttribute('aria-label', own ? panelText.yourKing : panelText.botKing);
    for (const king of Object.keys(KINGS) as KingName[]) {
      const can = canPlay(now, king), name = nameOf(king);
      const head = button(name, { onPress: () => choose(king, undefined, can ? '' : words.kingAlone(name)) });
      head.classList.add('home-head'); head.dataset.king = king; head.dataset.focus = `king-${king}`;
      head.setAttribute('aria-pressed', String(king === here.king));
      const label = head.querySelector('[data-button-label]')!; label.classList.add('kd-sr');
      if (!can) label.append(`, ${words.notWithCards}`);
      head.prepend(kingPortrait(king, side)); heads.append(head);
    }
    const powers = el('div', 'home-powers'); powers.setAttribute('role', 'group'); powers.setAttribute('aria-label', panelText.power);
    for (const power of KINGS[here.king]) {
      const can = legal.some(option => option.king === here.king && option.power === power);
      const node = button(POWER_NAME[power], { onPress: () => choose(here.king, power, can ? '' : words.powerAlone(POWER_NAME[power])) });
      node.classList.add('home-power'); node.dataset.power = power; node.dataset.focus = `power-${power}`;
      node.setAttribute('aria-pressed', String(power === here.power));
      if (!can) node.append(el('span', 'kd-sr', `, ${words.notWithCards}`));
      node.prepend(picture(powerMark(power, true))); powers.append(node);
    }
    // One place for the rule. The longest rule keeps its room, so a choice moves nothing.
    // The same short words as in the match.
    const says = (power: PowerName) => { const uses = usesAllowed(power, rules), line = setupLine(power, own); return uses ? `${uses === 1 ? words.once : words.uses(uses)} ${line}` : line; };
    const room = el('div', 'home-rule'), line = el('p', 'home-line', says(here.power)); line.setAttribute('role', 'status');
    room.dataset.longest = Object.values(KINGS).flat().map(says).reduce((a, b) => b.length > a.length ? b : a); room.append(line);
    return [heads, ...spare ? [el('p', 'home-line home-told', told || alone)] : [], powers, room];
  }

  function update() {
    const wait = host.waiting(), first = host.first(), now = draft(), closed = wait || first;
    if (closed && choice) { choice = null; host.opened(null); choiceBox.replaceChildren(); }
    if (wait) { stand('own', wait.own, wait.side); stand('other', wait.other, (wait.side ^ 1) as Color); }
    else { stand('own', seatKing(now, true), now.player); stand('other', seatKing(now, false), (now.player ^ 1) as Color); }
    element.hidden = !!closed;
    drawDeal();
    const king = seatKing(now, false);
    prize.textContent = closed || choice || now.setup !== 'powers' ? '' : easeWords(king, now.level) || rivalWords(king);
    for (const seat of ['own', 'other'] as const) {
      const next = plate(seat === 'own'), old = plates[seat];
      if (old.dataset.sig === next.dataset.sig && old.isConnected) continue;
      const focused = old === document.activeElement;
      if (old.isConnected) old.replaceWith(next); else row.append(next);
      plates[seat] = next; if (focused) next.focus({ preventScroll: true });
      if ('swap' in next.dataset && !('swap' in old.dataset)) status.textContent = next.getAttribute('aria-label') ?? next.textContent;
    }
    for (const name of ['powers', 'cards'] as const) {
      const on = name === 'powers' ? hasPowers(now.setup) : hasCards(now.setup);
      // The switch keeps its own state: a state that another page changed needs a new one.
      if (switches[name].getAttribute('aria-checked') !== String(on)) { const old = switches[name]; old.replaceWith(makeSwitch(name)); }
      switches[name].dataset.on = String(on);
    }
    const speed = now.options.speed ?? 'off';
    clockValue.textContent = speed === 'off' ? text.off : SPEED_TIMES[speed].eachTurn ? `${SPEED_TIMES[speed].label} a turn` : SPEED_TIMES[speed].label;
    clock.dataset.on = String(speed !== 'off');
    clock.setAttribute('aria-label', `${words.clock}, ${speed === 'off' ? text.off : `${SPEED_TIMES[speed].eachTurn ? panelText.eachTurn : panelText.wholeMatch}, ${clockWords(SPEED_TIMES[speed].initialMs)}`}`);
    if (choice) element.dataset.choice = choice; else delete element.dataset.choice;
    const page = choice && host.page(), foot = !!page;
    row.hidden = tiles.hidden = !!choice && !foot; choiceBox.hidden = done.hidden = !choice;
    // The page reads from the top: the choice, the gold button, and then what else there is to choose.
    if (foot !== element.hasAttribute('data-foot')) { element.toggleAttribute('data-foot', foot); element.append(...foot ? [choiceBox, done, row, tiles, status] : [row, tiles, choiceBox, done, status]); }
    plates.own.hidden = foot && choice === 'own'; plates.other.hidden = foot && choice !== 'own';
    if (foot) clock.setAttribute('aria-expanded', String(choice === 'clock')); else clock.removeAttribute('aria-expanded');
    done.querySelector('[data-button-label]')!.textContent = page === 'play' ? words.play : words.done;
    who.replaceChildren(...choice === 'own' || choice === 'other' ? [el('strong', '', nameOf(seatKing(now, choice === 'own'))), el('span', '', choice === 'own' ? words.you : words.bot)] : []);
  }
  return { element, duel, update, open, close };
}
