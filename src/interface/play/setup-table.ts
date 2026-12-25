import { mark } from './insignia';
import { button, choiceGroup, closeX, icon, switchRow } from '../ui/kit.js';
import { KINGS, LETTERS, type Color, type KingName, type PowerName } from '../../rules/engine';
import { kingDisplayName } from '../../king-label';
import { DEAL_CARDS, POOL_KINDS } from '../../match/setup';
import { RELEASED_CARDS } from '../../content/cards';
import { cardCost, cardText, powerText, POWER_NAME, usesAllowed } from '../../powers-ui';
import { PLAIN_KINGS, type CardName, type KingChoice } from '../../rules/rules';
import { nameSearch, sendPersonLink, type PersonHost } from '../people/screens/person';
import { nameSheet, signInSheet } from '../people/screens/sign-in';
import type { PeopleSheet } from '../people/screens/sheet';
import { ObsoleteAction } from '../people/server';
import { cardSummary, homeText, type Art } from './home';
import { levelPill } from './level-pill';
import './oak/rivals.css';
import { ms } from './motion';
import { off, pixel } from '../motion/play';
import { chosenKing, drawn, faceOff, rise, turnKings } from '../motion/screens';
import { kingsArrive } from '../motion/meet';
import { at, burst, ease, later, onFrame, pulse, reducedMotion, sound, Spring, tween, type Effect } from './fx';
import { previewRules, cardLocked, changeDraft, customSetupEnabled, DOUBLE_KINDS, FAIR_BAND_CARDS, kingChoices, rollBotKing, mvpOptions, mvpPanel, onlinePanelOptions, poolLetters, poolLocked, restorePanel, selectCard, selectPiece, shownKing, type GameOptions, type NewGameDraft, type PanelMemory } from './new-game';
import { hasCards, hasPowers, onlineFailedLine, typeOfFlags, type GameType } from './saved';
import { FIRST_DEAL } from '../../first-deal';
import { powerMark } from './power-mark';
import { kingPortrait } from './king-portrait';
import { keepSeats, plainSeat } from './rival/setup';
import { battleDraft } from './first/battle';
import { SPEED_TIMES, SPEED_PRESETS, clockWords, isSpeedPreset, speedAtZero, speedSentence, type SpeedPreset } from './solo-clock';
import { folded, loadProgress } from './progress';
import { cardLine, kingLabel, panelText, pieces, text } from './texts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
const keyed = <T extends HTMLElement>(node: T, name: string) => { node.dataset.focus = name; return node; };
const emblem = (power: PowerName) => {
  const img = el('img'); img.src = powerMark(power, true); img.alt = ''; return img;
};
/** The owner's words: a rule line says capture, not take. */
const sentence = (rule: string) => {
  const words = rule.replace(/\btakes\b/g, 'captures').replace(/\btaken\b/g, 'captured').replace(/\btake\b/g, 'capture');
  return `${words[0].toUpperCase()}${words.slice(1)}.`;
};
// One distinguishing effect per seat, for a screen reader. The picker gives the full rule and its exceptions.
const seatEffect: Record<PowerName, string> = {
  Mercy: 'King steps 1–2 squares. It captures only pawns and Guards.',
  Darkness: 'King steps 1–2 squares. Pawns step ahead or diagonally, capture only ahead.',
  March: 'Any pawn steps two.', Leap: 'Jump over own pawns.',
  HolyLight: 'Shield four neighbours.', DeathTouch: 'It captures but stays.',
  Freeze: 'Freeze an enemy piece.', IceWall: 'Shield a friendly piece.',
  Strike: 'Borrow a queen’s move.', Haste: 'Move one piece twice.',
  Flight: 'Fly a piece to your half.', Sacrifice: 'A pawn revives a piece.',
};

type CreatedInvite = { id: string; message: string };
export interface PanelData {
  next: NewGameDraft;
  memory?: PanelMemory | null;
  opponent?: PanelMemory['opponent'];
  backLabel?: string;
  /** Set only after a successful sign-in return. */
  resumeInviteAction?: boolean;
  people(): Promise<PersonHost>;
  remember(value: PanelMemory | null): void;
  replacement(): string;
  /** The king of that saved game, with "the". */
  rival(): string;
  onStart(draft: NewGameDraft, replacement: string): Promise<void>;
  onInvite(draft: NewGameDraft): void;
  onClose(invite?: CreatedInvite): void;
  openView(show: () => void): void;
  backView(all?: boolean): boolean;
}
type Choice = 'king' | 'opponent' | 'cards' | 'more' | 'confirm' | 'people';

export function newGamePanel(d: PanelData, art: Art): { element: HTMLDialogElement; open(source: HTMLElement): void; close(): void; back(): boolean } {
  const custom = customSetupEnabled();
  const dialog = el('dialog', 'kd-dialog new-game-panel'), table = el('div', 'setup-table');
  const heading = el('h2', '', text.newGame), summary = el('p', 'setup-summary');
  heading.id = 'new-game-title'; heading.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', heading.id);
  const head = el('header', 'setup-head'), body = el('div', 'setup-body'), foot = el('footer', 'setup-foot');
  const mode = el('div', 'setup-mode'), desk = el('div', 'setup-match'), controls = el('div', 'setup-controls');
  const match = el('div', 'setup-figures'), features = el('div', 'setup-features'), links = el('div', 'setup-links');
  const swap = el('p', 'king-change'), swapRoom = el('div', 'king-change-room'); swap.setAttribute('role', 'status');
  // The line about a changed king has its room from the start: the longest one stands there unseen (rivals.css).
  const longest = el('p'); longest.setAttribute('aria-hidden', 'true');
  /** A narrow page breaks the line between its two sentences. */
  const say = (node: HTMLElement, line: string) => node.replaceChildren(...line.split(/(?<=\.) /).flatMap((part, i) => i ? [' ', el('span', '', part)] : part ? [el('span', '', part)] : []));
  say(longest, panelText.changedKings('Shadow King', 'Shadow King')); swapRoom.append(longest, swap);
  const start = button(homeText.startGame, { kind: 'main', onPress: () => ask(start, false) });
  // The battle of the first visit stays in reach here. It leaves the choices of this panel as they are.
  // The short battle is always against the Shadow King, whoever the chosen rival is: the button says so.
  const short = keyed(button('Short battle vs Shadow King', { onPress: () => ask(short, true) }), 'battle');
  let battle = false;
  const low = typeof matchMedia === 'function' ? matchMedia('(min-aspect-ratio: 5/4) and (max-height: 500px)') : undefined;
  // Two columns: Start game stands under the choices, as wide as they are.
  const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 930px) and (min-height: 560px)') : undefined;
  const turned = () => draw();
  low?.addEventListener('change', turned); wide?.addEventListener('change', turned);
  function ask(source: HTMLElement, chosen: boolean) {
    if (choice || closing) return;
    battle = chosen;
    const next = d.replacement();
    if (!next) void begin(next);
    else { replacement = next; openChoice('confirm', source); }
  }
  const saved = mvpPanel(d.memory, custom);
  let draft = saved ? restorePanel(saved) : custom ? d.next : changeDraft(d.next, { options: mvpOptions(d.next.options, false) });
  // New Game has no side choice: the player plays Light. A rematch still changes sides.
  if (draft.player || draft.sideChoice !== 'light') draft = changeDraft(draft, { sideChoice: 'light' });
  let opponent = d.opponent ?? saved?.opponent ?? 'computer';
  // When powers are off the two portraits already tell the player which kings to expect.
  let plain = !saved && plainSeat(draft);
  // A sign-in return keeps its exact preview: the Bot keeps the king of that deal.
  let botRandom = !draft.options.opponentKing;
  const dealtBot = draft.rules.kings?.[draft.player ^ 1];
  if (botRandom && hasPowers(draft.setup)) draft = saved?.deal && dealtBot ? { ...draft, options: { ...draft.options, opponentKing: dealtBot } } : rollBotKing(draft);
  const pair = (next: NewGameDraft) => keepSeats(next, opponent === 'person', plain, botRandom);
  if (!saved?.deal) draft = pair(draft);
  let resumeAction = d.resumeInviteAction && saved?.opponent === 'person' ? saved.action : undefined;
  let choice: Choice | null = null, replacement = '', signingIn = false;
  let opener: HTMLElement | null = null, choiceSource = '', starting = false, busy = false, actionId = 0;
  let sheetEffect: Effect | undefined, sheetOffset = 0, closing = false;
  // A drag on the sheet head. `y` is the pointer Y at offset 0; `h` is the sheet height, read once on pointerdown.
  let pull: { id: number; y: number; start: number; h: number; samples: { t: number; y: number }[] } | undefined;
  // True while a close runs that browser history started, or while a swipe Back waits for popstate.
  let closeFromHistory = false, pendingBack = false;
  let poolSelected = custom && saved?.section === 'pieces', poolOpen = false, cardOpen: CardName | null = null;
  // Once expanded, the disclosure stays open for this panel.
  let unfolded = false;
  // A rival with a power turns Powers on for both sides: say so once, in one short line (lead, 24 December).
  // A king that needs Powers turns them on for both sides: say so in one line; going back to the king before turns them off.
  let poweredBy: { own: boolean; king: KingName; choice: KingChoice | null | undefined } | null = null;
  /** With Cards on, a king without an always-on power cannot play: it stays greyed, with this reason, and is not chosen. */
  const noCards = (king: KingName) => hasCards(draft.setup) && !kingChoices('both').some(k => k.king === king) ? 'Not with cards. Turn Cards off to face this king.' : '';
  const setOptions = (change: Partial<GameOptions>) => edit({ options: { ...draft.options, ...change } });
  const edit = (change: Parameters<typeof changeDraft>[1]) => {
    cancelPerson();
    draft = pair(changeDraft(draft, change));
  };
  const friendFoot = el('div', 'setup-friend-foot'), status = el('p', 'panel-status');
  status.setAttribute('role', 'status');
  const send = keyed(button(panelText.inviteLink, { kind: 'main', onPress: () => void person('link') }), 'invite-link');
  const byName = keyed(button(panelText.byName, { kind: 'quiet', onPress: () => void person('name') }), 'invite-name');
  friendFoot.append(status, send, byName);

  const modes = choiceGroup(panelText.opponent, [{ value: 'computer', label: text.computer }, { value: 'person', label: 'Friend' }], opponent);
  modes.querySelector('legend')!.classList.add('kd-sr');
  modes.querySelectorAll('button').forEach((btn, i) => btn.prepend(mark(i ? 'duel' : 'bot')));
  modes.addEventListener('kd-change', event => {
    const { value } = (event as CustomEvent<{ value: typeof opponent }>).detail;
    if (value === opponent) return;
    cancelPerson(); opponent = value; draft = pair(draft); draw();
  });
  mode.append(modes);

  head.append(button(d.backLabel ?? 'Back to Home', { icon: 'back', iconOnly: true, onPress: () => close() }), heading, summary);
  desk.append(match, swapRoom); controls.append(features, links); body.append(mode, desk, controls);
  foot.append(start); table.append(head, body, foot);
  foot.append(friendFoot);

  const overlay = el('div', 'setup-overlay'), scrim = el('div', 'setup-scrim'), panel = el('section', 'setup-sheet');
  scrim.setAttribute('aria-hidden', 'true');
  const panelHead = el('header', 'panel-head'), panelTitle = el('h2'), panelBody = el('div', 'panel-body');
  panelTitle.id = 'setup-choice-title'; panelTitle.tabIndex = -1;
  panel.setAttribute('aria-labelledby', panelTitle.id);
  const back = button(panelText.back, { icon: 'back', iconOnly: true });
  const dismiss = closeX(text.close, closeChoice);
  panelHead.append(back, panelTitle, dismiss); panel.append(panelHead, panelBody); overlay.append(scrim, panel);
  overlay.hidden = true; table.append(overlay); dialog.append(table);
  const level = levelPill(draft.level, value => homeText.levels[value], value => { edit({ level: value }); draw(); });
  // Speed Play: the player's clock in a game against Bot Brain. Off is the default; a Friend game has no clock.
  // The buttons show the time and its group. The short rule stands under them; the whole sentence is spoken, and a mouse finds it on the button.
  const speedRule = el('p', 'speed-rule'); speedRule.setAttribute('aria-hidden', 'true');
  const speedLine = el('p', 'speed-line kd-sr'); speedLine.setAttribute('aria-live', 'polite');
  const speedWords = (value: SpeedPreset) => value === 'off' ? panelText.speedOff : speedSentence(value);
  const speedChoices = choiceGroup(panelText.speed, SPEED_PRESETS.map(value => ({ value, label: value === 'off' ? text.off : SPEED_TIMES[value].label })), draft.options.speed ?? 'off');
  speedChoices.classList.add('speed-choices');
  speedChoices.querySelector('legend')!.classList.add('kd-sr');
  speedChoices.addEventListener('kd-change', event => {
    const value = (event as CustomEvent<{ value: unknown }>).detail.value;
    if (!isSpeedPreset(value)) return;
    setOptions({ speed: value === 'off' ? undefined : value });
    speedLine.textContent = speedWords(value);
  });
  speedChoices.querySelectorAll<HTMLElement>('[role="radio"]').forEach((radio, i) => {
    const preset = SPEED_PRESETS[i];
    keyed(radio, `speed-${preset}`);
    if (preset === 'off') return;
    radio.title = speedSentence(preset);
    // Each choice stands under the name of its group; a screen reader hears the name with the time.
    radio.setAttribute('aria-label', `${SPEED_TIMES[preset].eachTurn ? panelText.eachTurn : panelText.wholeMatch}, ${clockWords(SPEED_TIMES[preset].initialMs)}`);
  });
  const speedGroups = el('div', 'speed-groups'); speedGroups.setAttribute('aria-hidden', 'true');
  speedGroups.append(el('span', '', panelText.eachTurn), el('span', '', panelText.wholeMatch));
  speedChoices.querySelector('.kd-segments')!.before(speedGroups);
  speedLine.textContent = speedWords(draft.options.speed ?? 'off');
  const speed = el('details', 'setup-speed'), speedTitle = el('summary', 'speed-label');
  const speedValue = el('span');
  const syncSpeed = () => {
    const preset = draft.options.speed;
    speedValue.textContent = !preset || preset === 'off' ? 'Off' : SPEED_TIMES[preset].words;
    speedRule.textContent = speedAtZero(preset) || '\u00a0'; // the line of Off is as high as the others
  };
  speedTitle.append(el('span', '', 'Your clock'), speedValue, icon('down'));
  speedChoices.addEventListener('kd-change', () => { syncSpeed(); draw(); });
  speed.append(speedTitle, speedChoices, speedRule, speedLine);
  speed.open = true; // the fold around it is closed: one press shows the choices, not two
  speed.addEventListener('toggle', () => {
    if (speed.open) speed.scrollIntoView({ block: 'nearest' });
  });
  syncSpeed();
  // Three choices that most games do not need share one fold: the clock, the powers and the cards.
  const options = el('details', 'setup-options'), optionsTitle = el('summary'), optionsValue = el('span');
  optionsTitle.append(el('span', '', 'Clock, powers and cards'), optionsValue, icon('down'));
  options.append(optionsTitle);
  // In large text the page scrolls: go right to its end, or the first press on a choice pulls it the last few pixels.
  options.addEventListener('toggle', () => { if (options.open) { options.scrollIntoView({ block: 'end' }); body.scrollTop = body.scrollHeight; } });
  controls.prepend(level, speed);

  const seatKing = (own: boolean) => draft.game.rules.kings[own ? draft.player : draft.player ^ 1]?.king ?? PLAIN_KINGS[own ? 0 : 1];
  /** One rule for both seats. No switch changes alone: with Cards on, a king that cannot play with cards is refused. */
  function pickKing(own: boolean, king: KingName, power?: PowerName): boolean {
    if (noCards(king)) return false;
    const cards = hasCards(draft.setup), key = own ? 'king' : 'opponentKing';
    if (own) plain = false; else botRandom = false;
    if (poweredBy && poweredBy.own === own && king === poweredBy.king && !power) {
      const { choice } = poweredBy;
      poweredBy = null;
      edit({ setup: typeOfFlags(false, cards), options: { ...draft.options, [key]: choice } });
      draw();
      return true;
    }
    const legal = kingChoices(cards ? 'both' : 'powers').filter(k => k.king === king);
    if (!legal.length) return false;
    if (!hasPowers(draft.setup)) poweredBy = { own, king: seatKing(own), choice: draft.options[key] };
    edit({ setup: typeOfFlags(true, cards), options: { ...draft.options, [key]: legal.find(k => k.power === power) ?? legal[0] } });
    draw();
    return true;
  }
  const ORDER: KingName[] = ['Flame', 'Frost', 'Shadow', 'Mud', 'Stratus', 'Spirit'];
  let swipe = 0;
  /** A swipe on a king steps to the next king that can play now, greyed kings left out. */
  function stepKing(own: boolean, step: 1 | -1) {
    const from = ORDER.indexOf(seatKing(own));
    swipe = step;
    for (let i = 1; i < ORDER.length; i++) if (pickKing(own, ORDER[(from + step * i + ORDER.length * i) % ORDER.length])) { pulse('light'); break; }
    swipe = 0;
  }

  function openControl(label: string, name: Choice, className = '') {
    const node = keyed(button(label, { onPress: () => openChoice(name, node) }), name);
    node.classList.add(className || 'setup-link');
    node.setAttribute('aria-haspopup', 'dialog');
    return node;
  }

  function seat(side: Color, own: boolean) {
    const friend = !own && opponent === 'person';
    const staticSeat = friend;
    const king = own || opponent === 'computer' ? draft.game.context.rules.kings[own ? draft.player : draft.player ^ 1] : null;
    const name = own ? panelText.yourKing : panelText.botKing;
    const node = staticSeat ? el('div', 'setup-seat setup-seat-static') : openControl(name, own ? 'king' : 'opponent', 'setup-seat');
    // The host plays Black. A friend always gets White on a name or link invitation.
    // A known king gets its house tint only with Powers on. The tint sits on the lasting row, so a change can fade.
    match.dataset[own ? 'own' : 'opponent'] = king && hasPowers(draft.setup) ? king.king.toLowerCase() : '';
    // One portrait family for every seat: with Powers off, the plain king of the side (the board shows the same king).
    // "Their choice" is an illustration. Avoid showing a second Spirit if the host has one.
    const guest = friend && draft.game.rules.kings[draft.player]?.king === 'Spirit' ? 'Shadow' : undefined;
    const figure = kingPortrait(king?.king ?? guest, side);
    const stage = el('span', 'setup-figure'); stage.append(figure);
    const copy = el('span', 'setup-seat-copy'), power = el('span', 'setup-seat-power');
    if (king) {
      // The icon and the name; the picker shows the rule. A screen reader hears the rule here too.
      // "Your" is the player: the Bot jumps its own pawns and flies to its half.
      const line = own ? seatEffect[king.power] : seatEffect[king.power].replace('your', 'its');
      power.append(emblem(king.power), POWER_NAME[king.power], el('span', 'setup-seat-effect kd-sr', '. ' + line));
    } else {
      // With Powers off the row keeps its room, so a switch moves no king and no name.
      power.append(emblem('Mercy'), POWER_NAME.Mercy); power.dataset.off = ''; power.setAttribute('aria-hidden', 'true');
    }
    const colour = side ? ' (Black)' : ' (White)';
    const seatName = (own ? 'You' : friend ? 'Friend' : 'Opponent') + colour;
    const title = friend && hasPowers(draft.setup) ? 'Their choice' : kingLabel(king?.king, side);
    const kingName = el('strong', '', title);
    kingName.id = own ? 'setup-own-king' : 'setup-opponent-king';
    power.id = own ? 'setup-own-power' : 'setup-opponent-power';
    copy.append(el('span', 'setup-seat-who', seatName), kingName, power);
    node.append(stage, copy);
    if (!staticSeat && opponent === 'computer') {
      // Swipe a king to change it; a press still opens the list. The redraw waits for the click, which the swipe eats.
      let down: { x: number; y: number } | undefined, swiped = false;
      node.addEventListener('pointerdown', (event: Event) => {
        if (!(event instanceof PointerEvent)) return;
        down = { x: event.clientX, y: event.clientY }; swiped = false;
        // A finger stays with the king where it went down; a mouse does only with this, so its swipe can end anywhere.
        node.setPointerCapture?.(event.pointerId);
      });
      node.addEventListener('pointerup', (event: Event) => {
        if (!down || !(event instanceof PointerEvent)) return;
        const dx = event.clientX - down.x, dy = event.clientY - down.y;
        down = undefined;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; setTimeout(() => stepKing(own, dx < 0 ? 1 : -1)); }
      });
      // A mouse would drag the king's picture away and cancel the swipe.
      node.addEventListener('dragstart', event => event.preventDefault());
      node.addEventListener('click', event => { if (swiped) { swiped = false; event.stopImmediatePropagation(); event.preventDefault(); } }, true);
    }
    if (!staticSeat) {
      const caption = el('span', 'setup-seat-edit');
      caption.append(el('span', '', 'Change king'), icon('next')); copy.append(caption);
      node.querySelector('[data-button-label]')!.classList.add('kd-sr');
      node.setAttribute('aria-label', `${own ? seatName : title + colour}. Change king`);
      node.setAttribute('aria-describedby', king ? `${kingName.id} ${power.id}` : kingName.id);
    }
    return node;
  }
  function choiceValues(label: string, values: { value: string; label: string }[], value: string, change: (value: string) => void) {
    const group = choiceGroup(label, values, value);
    group.addEventListener('kd-change', event => {
      // The change can redraw the group. Keep the focus on the selected radio through the redraw.
      if (group.contains(document.activeElement)) group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
      change((event as CustomEvent).detail.value);
    });
    group.querySelectorAll<HTMLElement>('[role="radio"]').forEach((radio, i) => keyed(radio, label + values[i].value));
    return group;
  }
  /** A switch changed a king: he fades out and the new one fades in on the same place. He did not walk in: nobody chose him. */
  function fadeKings(): () => void {
    const before = [...match.querySelectorAll('.setup-figure')].map(stage => stage.querySelector<HTMLImageElement>('.king-portrait:last-of-type'));
    return () => {
      if (reducedMotion() || off() || typeof Image === 'undefined') return;
      match.querySelectorAll('.setup-figure').forEach((stage, i) => {
        const king = stage.querySelector<HTMLImageElement>('.king-portrait'), old = before[i];
        if (!king || !old || king.src === old.src) return;
        for (const running of old.getAnimations()) running.cancel();
        old.style.removeProperty('visibility'); stage.prepend(old); king.style.opacity = '0';
        void drawn(king).then(() => {
          king.style.removeProperty('opacity');
          if (!old.isConnected) return;
          king.animate([{ opacity: 0 }, { opacity: 1 }], 250);
          old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished.then(() => old.remove(), () => old.remove());
        });
      });
    };
  }
  let switched = false;
  function setFeatures(names: readonly ('powers' | 'cards')[], on: boolean) {
    const powers = names.includes('powers'), cards = names.includes('cards'), before = shownKing(draft.setup, draft.options.king);
    if (powers) poweredBy = null;
    const options = cards && on ? { ...draft.options, cardPool: custom ? DEAL_CARDS : FAIR_BAND_CARDS } : draft.options;
    edit({ options, setup: typeOfFlags(powers ? on : hasPowers(draft.setup), cards ? on : hasCards(draft.setup)) });
    switched = true; draw(); switched = false;
    if (!on) return;
    const after = draft.game.rules.kings[draft.player] ?? shownKing(draft.setup, draft.options.king);
    if (powers || hasPowers(draft.setup) && (before.king !== after.king || before.power !== after.power)) stampKing(after.king);
    if (cards) dealCards();
  }
  function feature(name: 'powers' | 'cards', on: boolean) {
    const powers = name === 'powers', label = powers ? 'Powers' : text.cards, box = el('section', 'setup-feature');
    const picture = el('span', powers ? 'setup-emblem' : 'setup-deck'); picture.setAttribute('aria-hidden', 'true');
    const king = draft.game.rules.kings[draft.player] ?? shownKing(draft.setup, draft.options.king);
    if (powers) picture.append(emblem(king.power));
    else {
      const cards = draft.game.context.rules.hands[draft.player];
      picture.append(...(cards.length ? cards.slice(0, 2).map(card => RELEASED_CARDS.findIndex(c => c.id === card)) : [0, 1]).map(art.card));
    }
    const toggle = keyed(switchRow(label, '', on), `${name}-switch`);
    toggle.addEventListener('kd-change', event => setFeatures([name], (event as CustomEvent<{ checked: boolean }>).detail.checked));
    if (powers) toggle.prepend(picture);
    else {
      // The switch has the name for a screen reader.
      const title = el('span', 'setup-cards-name', label); title.setAttribute('aria-hidden', 'true'); title.prepend(picture);
      const view = openControl(custom ? 'Edit' : 'View', 'cards', 'setup-feature-edit');
      view.setAttribute('aria-label', custom ? 'Edit cards' : 'View cards');
      view.append(icon('next'));
      toggle.querySelector('.kd-switch-copy')!.classList.add('kd-sr');
      box.append(title, view);
      // The four cards of the deal lie open in the fold; a tap opens the same list as View.
      const hand = draft.game.context.rules.hands[draft.player];
      if (on && !custom && hand.length) {
        const strip = keyed(button('View cards', { kind: 'quiet', onPress: () => view.click() }), 'cards-strip');
        strip.classList.add('setup-card-strip'); strip.setAttribute('aria-label', 'View cards');
        strip.replaceChildren(...hand.slice(0, 4).map(card => {
          const tile = el('span', 'setup-card-tile'), at = RELEASED_CARDS.findIndex(c => c.id === card);
          tile.append(art.card(at), el('span', '', RELEASED_CARDS[at]?.name ?? ''));
          return tile;
        }));
        box.append(toggle, strip); box.dataset.strip = '';
        return box;
      }
    }
    box.append(toggle);
    return box;
  }
  function moreToggle(inside: readonly ('powers' | 'cards')[]) {
    const label = inside.length === 2 ? 'Add powers & cards' : inside[0] === 'powers' ? 'Add powers' : 'Add cards';
    const toggle = keyed(button(label, { icon: 'down', onPress: () => {
      unfolded = true; setFeatures(inside, true);
      table.querySelector<HTMLElement>(`[data-focus="${inside[0]}-switch"]`)?.focus({ preventScroll: true });
      features.scrollIntoView({ block: 'nearest' });
    } }), 'fold');
    toggle.classList.add('setup-more');
    toggle.setAttribute('aria-expanded', 'false');
    return toggle;
  }
  function draw() {
    const focus = (document.activeElement as HTMLElement | null)?.dataset.focus, scrolled = body.scrollTop;
    const friend = opponent === 'person', mine = friend ? 1 : draft.player;
    table.dataset.opponent = opponent;
    table.dataset.setup = draft.setup;
    // The first Bot game deals a chosen row (first-deal.ts), so its line does not say random. A friend game always draws.
    const manual = draft.options.arrangement === 'manual', random = friend || draft.back !== FIRST_DEAL ? 'random ' : '';
    const row = manual ? 'Same pieces for both' : `Same ${random}first row`;
    if (friend) summary.replaceChildren('Friend starts. 3 days per move.', el('br'), row);
    else summary.textContent = draft.setup !== 'pieces' ? row : manual ? 'Arrange your first row' : `Both sides get the same ${random}first row`;
    heading.textContent = text.newGame;
    // Two kings face to face: yours on the left, the rival on the right; press or swipe a king to change it (lead, 24 December).
    const meet = choice ? undefined : switched ? turnKings(match) ?? fadeKings() : faceOff(match);
    match.replaceChildren(seat(mine, true), el('span', 'setup-vs', 'VS'), seat((mine ^ 1) as Color, false));
    meet?.(swipe);
    // Cards can rule out a king that the player chose, for either side. The choice returns when cards go off.
    const swapped = (chosen: KingChoice | null | undefined, side: number) => {
      const now = draft.game.rules.kings[side === mine ? draft.player : draft.player ^ 1] ?? shownKing(draft.setup, chosen ?? null);
      return chosen && draft.setup === 'both' && (chosen.king !== now.king || chosen.power !== now.power) ? { from: chosen, to: now } : undefined;
    };
    const ownSwap = swapped(draft.options.king, mine), botSwap = friend ? undefined : swapped(draft.options.opponentKing, mine ^ 1);
    const title = (king: KingChoice, own: boolean) => kingLabel(king.king, (own ? mine : mine ^ 1) as Color);
    const oneSwap = (change: { from: KingChoice; to: KingChoice }, own: boolean) => change.from.king === change.to.king
      ? panelText.changedPower(POWER_NAME[change.from.power], title(change.to, own), POWER_NAME[change.to.power])
      : panelText.changedKing(title(change.from, own), title(change.to, own), own);
    const needs = poweredBy && !friend && hasPowers(draft.setup) ? draft.game.rules.kings[poweredBy.own ? draft.player : draft.player ^ 1] : null;
    const line = ownSwap && botSwap ? panelText.changedKings(title(ownSwap.to, true), title(botSwap.to, false))
      : ownSwap ? oneSwap(ownSwap, true) : botSwap ? oneSwap(botSwap, false)
        : needs ? panelText.needsPowers(title(needs, poweredBy!.own)) : '';
    if (swap.textContent !== line) say(swap, line);
    swap.id = 'setup-king-change';
    if (friend && ownSwap) match.firstElementChild!.setAttribute('aria-describedby', `setup-own-king setup-own-power ${swap.id}`);
    if (friend && botSwap) match.lastElementChild!.setAttribute('aria-describedby', `setup-opponent-king setup-opponent-power ${swap.id}`);
    level.hidden = start.hidden = speed.hidden = friend;
    friendFoot.hidden = !friend;
    const inMore = custom || unfolded || !friend ? [] : folded(loadProgress(), draft.setup);
    features.replaceChildren(...(['powers', 'cards'] as const).filter(name => !inMore.includes(name)).map(name => feature(name, name === 'powers' ? hasPowers(draft.setup) : hasCards(draft.setup))));
    if (inMore.length) features.append(moreToggle(inMore));
    if (custom) links.replaceChildren(openControl(panelText.more, 'more'));
    // It has no powers, no cards and no clock: with one of them on, it would forget what the player has just chosen.
    else links.replaceChildren(...friend || draft.setup !== 'pieces' || (draft.options.speed ?? 'off') !== 'off' ? [] : [short]);
    // The row of the short battle keeps its place: the four cards take the same room, so nothing moves under the finger.
    const strip = hasCards(draft.setup) && !!draft.game.context.rules.hands[draft.player].length, keep = !custom && !friend && !strip;
    links.toggleAttribute('data-keep', keep);
    links.hidden = !links.childElementCount && !keep;
    // A short wide screen has no row left in the controls: the link stands beside Start.
    if (low?.matches && !custom) foot.append(links); else controls.append(links);
    options.hidden = friend;
    if (wide?.matches && !friend) { if (foot.parentElement !== body) body.append(foot); } else if (foot.parentElement !== table) overlay.before(foot);
    if (friend) controls.append(speed, features, links);
    else {
      options.append(speed, features, ...low?.matches && !custom ? [] : [links]); controls.append(options);
      const on = [draft.options.speed && draft.options.speed !== 'off' ? SPEED_TIMES[draft.options.speed].label : '', hasPowers(draft.setup) ? 'Powers' : '', hasCards(draft.setup) ? 'Cards' : ''].filter(Boolean);
      optionsValue.textContent = on.length ? on.join(', ') : 'Off';
    }
    if (focus) table.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    // New rows in the place of the old ones can pull the page up. The row that you pressed stays under the finger.
    if (body.scrollTop !== scrolled) body.scrollTop = scrolled;
  }

  const choiceTitles = { king: panelText.yourKing, opponent: panelText.botKing, cards: text.cards, more: panelText.more, confirm: text.newTitle };
  function openChoice(next: Choice, source: HTMLElement) {
    const key = source.dataset.focus ?? '';
    if (next === 'confirm') showSetupChoice(next, key);
    else d.openView(() => showSetupChoice(next, key));
  }
  /** The kings as they stood when a list opened: a new one walks up when the list goes. */
  let meeting: ReturnType<typeof faceOff> | undefined;
  function showSetupChoice(next: Choice, source: string, showPool = false) {
    if (!choice) meeting = faceOff(match);
    const focusPool = next === 'more' && (showPool || poolOpen);
    if (closing) sheetEffect?.finish();
    if (choice === 'people') d.remember(null);
    cancelPerson();
    poolOpen = showPool; cardOpen = null;
    choiceSource = source;
    showChoice(next); redrawChoice(false);
    const control = focusPool ? panelBody.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') : panelTitle;
    control?.focus({ preventScroll: true });
  }
  function showChoice(next: Choice) {
    if (closing) sheetEffect?.finish();
    const opening = choice !== next;
    choice = next; overlay.hidden = false; head.inert = body.inert = foot.inert = true;
    panel.dataset.choice = next; dialog.setAttribute('aria-labelledby', panelTitle.id);
    if (!opening) return;
    sheetEffect?.cancel(); clearSheet();
    sound('pass'); pulse('light');
    if (reducedMotion() || rise(panel)) return;
    // The sheet fades in at its place, with no travel: each control takes a press at its final place from the first
    // frame. The pull and the close keep their slide (sheetFrame).
    const fade = (shown: number) => { panel.style.opacity = String(shown); scrim.style.opacity = String(shown); };
    fade(0);
    sheetEffect = tween(ms('--dur-reduced-in'), fade, { curve: ease.lin, done: clearSheet });
  }
  const wideChoice = () => matchMedia('(min-width: 900px)').matches;
  function sheetFrame(at: number) {
    sheetOffset = at;
    // Pixel: the finger moves it freely; alone it stands in three places on its way out, and the dark behind it never fades.
    const steps = pixel() && !off(), offset = steps && !pull ? [1, .4, .08].find(step => at >= step) ?? 0 : at;
    panel.style.transform = `translate${wideChoice() && choice !== 'confirm' ? 'X' : 'Y'}(${offset * 100}%)`;
    // Opacity on the scrim only: the compositor fades it, and no descendant of the overlay restyles.
    scrim.style.opacity = steps ? '' : String(Math.min(1, Math.max(0, 1 - offset)));
  }
  function clearSheet() {
    sheetOffset = 0; panel.style.removeProperty('transform'); panel.style.removeProperty('opacity'); scrim.style.removeProperty('opacity');
  }
  function closeChoice() {
    if (pendingBack) { pendingBack = false; hideChoice(); return; }
    if (!d.backView(true)) hideChoice();
  }
  /** Close with a spring seeded by `velocity` (sheet heights per second). The close ends when the sheet leaves. */
  function hideChoice(velocity = 0) {
    if (!choice) return;
    if (closing) { sheetEffect?.finish(); return; }
    sheetEffect?.cancel(); panel.style.removeProperty('opacity'); pull = undefined;
    if (choice === 'people') d.remember(null);
    cancelPerson(); closing = true; sound('tick');
    meeting?.(0, 150); meeting = undefined;
    const done = () => {
      clearSheet(); closing = poolOpen = false; choice = null; overlay.hidden = true; head.inert = body.inert = foot.inert = false;
      closeFromHistory = pendingBack = false;
      dialog.setAttribute('aria-labelledby', heading.id);
      (table.querySelector<HTMLElement>(`[data-focus="${choiceSource}"]`) ?? start).focus({ preventScroll: true });
    };
    if (reducedMotion()) { done(); return; }
    // The target sits past the edge, so the sheet leaves at speed and does not crawl the last pixels.
    const spring = new Spring(sheetOffset, 520, 34); spring.to = 1.12; spring.v = Math.max(0, velocity);
    sheetEffect = onFrame(dt => {
      const x = spring.step(dt);
      sheetFrame(Math.min(1, x));
      if (x >= 1) return false;
    }, done);
  }
  /** Return the sheet to rest with a critically damped spring seeded by `velocity`. */
  function settleSheet(velocity = 0) {
    if (!sheetOffset || reducedMotion()) { clearSheet(); return; }
    const spring = new Spring(sheetOffset, 520, 46); spring.to = 0; spring.v = Math.max(-2, Math.min(3, velocity));
    sheetEffect = onFrame(dt => {
      sheetFrame(spring.step(dt));
      if (spring.still) return false;
    }, clearSheet);
  }
  /** Rubber band above the top stop: the sheet moves a small part of the pull, never more than ~0.15 heights. */
  const band = (px: number, h: number) => (px * h * .15) / (h + px * .15);
  panelHead.addEventListener('pointerdown', event => {
    if (pull || !choice || wideChoice() || event.button !== 0 || (event.target as Element).closest('button')) return;
    // Catch the sheet mid-open or mid-close: stop the effect where it is; the finger takes over from that offset.
    sheetEffect?.cancel(); panel.style.removeProperty('opacity');
    if (!closing) scrim.style.removeProperty('opacity');
    if (closing) {
      closing = false;
      if (closeFromHistory && choice !== 'confirm' && choice !== 'people') {
        const caught = choice, source = choiceSource, showPool = poolOpen;
        d.openView(() => { if (choice !== caught) showSetupChoice(caught, source, showPool); });
      }
      closeFromHistory = false;
    }
    const h = panel.clientHeight || 1;
    pull = { id: event.pointerId, y: event.clientY - sheetOffset * h, start: event.clientY, h, samples: [{ t: event.timeStamp, y: event.clientY }] };
    panelHead.setPointerCapture(event.pointerId);
  });
  panelHead.addEventListener('pointermove', event => {
    if (pull?.id !== event.pointerId) return;
    const samples = pull.samples; samples.push({ t: event.timeStamp, y: event.clientY });
    while (samples.length > 2 && event.timeStamp - samples[0].t > 100) samples.shift();
    if (reducedMotion()) return;
    const dy = event.clientY - pull.y;
    sheetFrame((dy < 0 ? -band(-dy, pull.h) : dy) / pull.h);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) panelHead.addEventListener(type, event => {
    const { pointerId, clientY, timeStamp } = event as PointerEvent;
    if (pull?.id !== pointerId) return;
    const { y, start, h, samples } = pull; pull = undefined;
    const first = samples[0], last = samples[samples.length - 1];
    // Velocity in px/s over the last 100 ms. A pause before release (a stale last sample) means no fling.
    const span = last.t - first.t, fresh = timeStamp - last.t < 80;
    const pxPerSecond = span > 0 && fresh ? (last.y - first.y) / span * 1000 : 0;
    // `distance`: where the sheet is (from the open stop); `moved`: what the finger did. A grab and release without a
    // downward move never closes, even when the sheet was caught low on its way in.
    const distance = clientY - y, moved = clientY - start;
    // Dismiss on distance or velocity: project the release 200 ms ahead, or take a clear downward flick.
    const projected = distance + pxPerSecond * .2;
    const flick = pxPerSecond > 650 && moved > 12;
    if (type === 'pointerup' && moved > 8 && pxPerSecond > -150 && (projected > h * .45 || flick)) {
      const velocity = Math.max(0, pxPerSecond) / h;
      hideChoice(velocity);
      if (closing) {
        const backed = d.backView(true);
        if (!closeFromHistory) pendingBack = backed;
      } else void d.backView(true);
      return;
    }
    settleSheet(type === 'pointerup' ? pxPerSecond / h : 0);
  });
  function redrawChoice(restore = true) {
    if (!choice || choice === 'people') return;
    const focus = (document.activeElement as HTMLElement | null)?.dataset.focus, scroll = panelBody.scrollTop;
    panelTitle.textContent = choiceTitles[choice]; back.hidden = true; back.onclick = null;
    const content = choice === 'king' ? kings() : choice === 'opponent' ? kings(false) : choice === 'cards' ? cards() : choice === 'more' ? more() : confirmation();
    panelBody.replaceChildren(content);
    panelBody.scrollTop = restore ? scroll : 0;
    if (restore && focus) panelBody.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  const update = () => { draw(); redrawChoice(); };

  function kings(own = true) {
    const box = el('div', 'panel-section king-roster'), grid = el('div', 'king-houses'), unavailable = el('div', 'king-grid');
    const preferred = own ? draft.options.king : draft.options.opponentKing;
    const chosen = draft.game.rules.kings[own ? draft.player : draft.player ^ 1] ?? (own || preferred ? shownKing(draft.setup, preferred ?? null) : null);
    const side: Color = opponent === 'person' ? 1 : own ? draft.player : (draft.player ^ 1) as Color;
    const legal = kingChoices(hasCards(draft.setup) ? 'both' : 'powers');
    const on = hasPowers(draft.setup);
    // With Powers off he is the king that stands in New game now.
    const present = on ? chosen?.king : own || opponent === 'computer' ? seatKing(own) : undefined;
    const pick = (king: KingChoice) => {
      if (own) plain = false; else botRandom = false;
      if (!hasPowers(draft.setup)) poweredBy = { own, king: seatKing(own), choice: draft.options[own ? 'king' : 'opponentKing'] };
      edit({ setup: typeOfFlags(true, hasCards(draft.setup)), options: { ...draft.options, [own ? 'king' : 'opponentKing']: king } });
      update(); stampKing(king.king, own);
    };
    if (!own) {
      const random = keyed(button(panelText.randomKing, { onPress: () => {
        cancelPerson(); botRandom = true; draft = pair(rollBotKing(draft)); update();
        if (draft.options.opponentKing && hasPowers(draft.setup)) stampKing(draft.options.opponentKing.king, false);
      } }), 'random-king');
      random.setAttribute('aria-pressed', String(botRandom));
      box.append(random);
    }
    const note = el('p', 'panel-note power-rule');
    const rules = previewRules(draft.game.context.rules);
    const explain = (option: KingChoice | null) => {
      if (!option) {
        note.textContent = 'Choose a king and one power.';
        return;
      }
      const count = usesAllowed(option.power, rules);
      // No Always on tag and no dot: a power with uses names them in brackets (lead, 24 December).
      const lead = el('strong', '', POWER_NAME[option.power] + (!count ? '' : count === 1 ? ' (once per game)' : ` (${count} uses)`));
      note.replaceChildren(lead, sentence(powerText(option.power, rules)));
    };
    const restore = () => explain(on ? chosen : null);
    note.setAttribute('role', 'status');
    restore();
    box.append(note);
    grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', panelText.power);
    for (const king of Object.keys(KINGS) as KingName[]) {
      const choices = legal.filter(k => k.king === king);
      const name = kingDisplayName(king), picked = king === present;
      const control = keyed(button(name, {
        disabledReason: choices.length ? '' : 'No cards',
        onPress: () => { if (choices.length) pick(picked && on ? chosen! : choices[0]); },
      }), king);
      control.setAttribute('aria-pressed', String(picked));
      control.classList.add('king-choice'); control.dataset.king = king;
      const stage = el('span', 'king-figure'); stage.append(kingPortrait(king, side));
      control.prepend(stage);
      if (!choices.length) { unavailable.append(control); continue; }
      const row = el('div', 'king-house');
      row.setAttribute('role', 'group'); row.setAttribute('aria-label', name);
      row.append(control);
      for (const option of choices) {
        const power = option.power;
        const choose = keyed(button(POWER_NAME[power], { onPress: () => pick(option) }), 'power-' + power);
        choose.classList.add('king-pick');
        choose.setAttribute('aria-label', name + ' · ' + POWER_NAME[power]);
        choose.setAttribute('aria-pressed', String(on && picked && chosen!.power === power));
        choose.prepend(emblem(power));
        choose.setAttribute('aria-description', sentence(powerText(power, rules)));
        choose.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') explain(option); });
        choose.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') restore(); });
        choose.addEventListener('focus', () => explain(option));
        choose.addEventListener('blur', restore);
        row.append(choose);
      }
      grid.append(row);
    }
    box.append(grid);
    if (unavailable.childElementCount) {
      const group = el('section', 'setup-unavailable-kings');
      const heading = el('h3', '', 'Turn cards off to use these');
      heading.id = 'setup-unavailable-kings';
      group.setAttribute('aria-labelledby', heading.id);
      group.append(heading, unavailable); box.append(group);
    }
    return box;
  }

  function stampKing(king: KingName, own = true) {
    const portrait = panelBody.querySelector<HTMLImageElement>(`[data-king="${king}"] .king-figure img`);
    const seal = match.querySelector<HTMLImageElement>(`[data-focus="${own ? 'king' : 'opponent'}"] .setup-seat-power > img`);
    const strike = () => { sound('clink'); pulse('light'); if (seal && (!choice || wideChoice())) burst('dust', at(seal), { count: 4, ms: 200 }); };
    if (reducedMotion()) { strike(); return; }
    if (chosenKing(portrait, seal, strike)) return;
    if (portrait) tween(220, (_, t) => {
      const lift = Math.sin(t * Math.PI);
      portrait.style.transform = `translateY(${-8 * lift}px) scale(${1 + .14 * lift})`;
    }, { done: () => portrait.style.removeProperty('transform') });
    if (seal) {
      seal.style.transform = 'translateY(-8px) scale(1.6)';
      tween(140, k => { seal.style.transform = `translateY(${-8 * (1 - k)}px) scale(${1.6 - .6 * k})`; },
        { curve: ease.in2, done: () => { seal.style.removeProperty('transform'); strike(); } });
    }
  }

  function dealCards() {
    const cards = features.querySelectorAll<HTMLImageElement>('.setup-deck img');
    if (reducedMotion()) { sound('pass'); return; }
    cards.forEach((card, i) => {
      card.style.opacity = '0'; card.style.translate = '20px -12px';
      later(i * 70, () => {
        if (!card.isConnected || reducedMotion()) { card.style.removeProperty('opacity'); card.style.removeProperty('translate'); return; }
        sound('pass', { volume: .85 }); pulse('tick');
        tween(180, k => {
          card.style.opacity = String(k); card.style.translate = `${20 * (1 - k)}px ${-12 * (1 - k)}px`;
        }, { done: () => { card.style.removeProperty('opacity'); card.style.removeProperty('translate'); } });
      });
    });
  }

  function cards() {
    const box = el('div', 'panel-section'), on = hasCards(draft.setup);
    const toggle = keyed(switchRow(panelText.cardsOn, '', on), 'cards-sheet-switch');
    toggle.addEventListener('kd-change', event => { setFeatures(['cards'], (event as CustomEvent<{ checked: boolean }>).detail.checked); redrawChoice(); });
    box.append(el('p', 'panel-note setup-intro', on ? panelText.cardsIntro : custom ? 'Cards are off. Edit the deck for later.' : 'Cards are off. Tap a card to see what it does.'), toggle);
    box.append(custom ? cardPool() : cardGallery());
    return box;
  }
  /** The cards of the deal pool (the 11 fair-band cards by default): a press on a card shows its rule under its picture; a second press hides it. */
  function cardGallery() {
    const grid = el('div', 'panel-card-grid card-gallery');
    const rules = previewRules(draft.game.context.rules);
    for (const [i, card] of RELEASED_CARDS.entries()) {
      if (!draft.options.cardPool.includes(card.id)) continue;
      const open = cardOpen === card.id;
      const tile = keyed(button(card.name, { onPress: () => {
        cardOpen = open ? null : card.id; redrawChoice();
        if (cardOpen) panelBody.querySelector(`[data-focus="${card.id}"]`)?.scrollIntoView({ block: 'nearest' });
      } }), card.id);
      tile.classList.add('panel-card', 'gallery-card');
      tile.setAttribute('aria-expanded', String(open));
      tile.prepend(art.card(i));
      if (open) {
        const rule = el('span', 'gallery-card-rule');
        rule.id = `card-rule-${card.id}`;
        const cost = cardCost(card.id, rules);
        rule.append(...(cost ? [el('span', 'gallery-card-cost', cost)] : []), el('span', '', sentence(cardText(card.id, rules))));
        tile.setAttribute('aria-describedby', rule.id);
        tile.append(rule);
      }
      grid.append(tile);
    }
    return grid;
  }
  /** The card pool editor (?custom=1): a press puts a card in or out of the deal. */
  function cardPool() {
    const box = el('div', 'panel-section'), grid = el('div', 'panel-card-grid');
    box.append(el('p', 'panel-note card-count', cardSummary(draft.options.cardPool)));
    if (draft.options.cardPool.length === 4) box.append(el('p', 'panel-note', panelText.cardPoolLock));
    for (const [i, card] of RELEASED_CARDS.entries()) {
      const selected = draft.options.cardPool.includes(card.id);
      const tile = keyed(button(card.name, {
        disabledReason: cardLocked(draft.options.cardPool, card.id) ? panelText.locked : '',
        onPress: () => {
          setOptions({ cardPool: selectCard(draft.options.cardPool, card.id, !selected) }); update();
          if (!selected && !reducedMotion()) panelBody.querySelector(`[data-focus="${card.id}"]`)?.classList.add('card-lift');
        },
      }), card.id);
      tile.classList.add('panel-card');
      tile.setAttribute('aria-pressed', String(selected));
      tile.setAttribute('aria-label', card.name);
      const rule = el('span', 'panel-card-rule', cardLine(card.id));
      rule.id = `card-rule-${card.id}`;
      const described = [tile.getAttribute('aria-describedby'), rule.id].filter(Boolean).join(' ');
      tile.setAttribute('aria-describedby', described);
      tile.prepend(art.card(i));
      tile.append(rule);
      grid.append(tile);
    }
    box.append(grid); return box;
  }

  function more() {
    const box = el('div', 'panel-section setup-more'), list = el('div', 'pool-list');
    if (opponent === 'person') box.append(el('p', 'panel-note', 'You play Black. Your friend moves first.'));
    if (custom) {
      const full = poolLetters(draft.options.pool, draft.options.seconds) === poolLetters(POOL_KINDS);
      box.append(choiceValues(panelText.pieces, [{ value: 'all', label: panelText.allPieces }, { value: 'pool', label: panelText.pool }], full && !poolSelected && !poolOpen ? 'all' : 'pool', value => {
        poolSelected = value === 'pool';
        if (poolSelected) {
          if (!poolOpen) d.openView(() => showSetupChoice('more', 'more', true));
        } else {
          setOptions({ pool: POOL_KINDS, seconds: DOUBLE_KINDS }); draw();
          if (!poolOpen) redrawChoice(); else d.backView();
        }
      }));
      if (poolOpen) {
        const lock = el('p', 'panel-note', panelText.poolLock); lock.id = 'pool-lock';
        for (const letter of POOL_KINDS) for (const copy of (DOUBLE_KINDS.includes(letter) ? [1, 2] : [1]) as (1 | 2)[]) {
          const type = LETTERS.indexOf(letter), name = pieces[type].name + (DOUBLE_KINDS.includes(letter) ? copy === 1 ? ' 1' : ' 2' : '');
          const row = el('label', 'pool-row'), chosen = (copy === 1 ? draft.options.pool : draft.options.seconds ?? DOUBLE_KINDS).includes(letter);
          const locked = poolLocked(draft.options.pool, letter, draft.options.seconds, copy);
          row.dataset.letter = letter;
          const figure = art.figure(type, opponent === 'person' ? 1 : draft.player, draft.game.context.rules);
          const toggle = keyed(el('input', 'kd-sr'), `${letter}-${copy}`);
          toggle.type = 'checkbox'; toggle.checked = chosen; toggle.disabled = locked;
          toggle.setAttribute('aria-label', name);
          if (locked) toggle.setAttribute('aria-describedby', lock.id);
          const check = el('span', 'pool-check'), mark = icon('check');
          mark.querySelector('path')!.setAttribute('pathLength', '24');
          check.append(mark);
          toggle.addEventListener('change', () => {
            const on = toggle.checked;
            const copies = copy === 2 && !draft.options.pool.includes(letter) ? [1, 2] : [copy];
            edit({ options: selectPiece(draft.options, letter, copy, on) }); update();
            if (on && !reducedMotion()) for (const n of copies) {
              panelBody.querySelector(`[data-focus="${letter}-${n}"] + .pool-check`)?.classList.add('draw-check');
            }
          });
          row.append(figure, el('span', 'pool-name', name));
          if (locked) row.append(el('span', 'pool-lock', panelText.locked));
          row.append(toggle, check); list.append(row);
        }
        box.append(lock, list);
      }
      box.append(choiceValues(panelText.arrangement, [{ value: 'random', label: panelText.random }, { value: 'manual', label: panelText.manual }], draft.options.arrangement, value => {
        setOptions({ arrangement: value === 'manual' ? 'manual' : 'random' }); update();
      }), el('p', 'panel-note', draft.options.arrangement === 'manual' ? panelText.manualLine : panelText.randomLine));
    }
    return box;
  }

  function confirmation() {
    const box = el('div', 'panel-section setup-confirm');
    box.append(el('p', '', `Your saved game against ${d.rival()} ends.`), button('Start a new game', { kind: 'main', onPress: () => {
      const current = d.replacement();
      if (!current || current === replacement) void begin(current);
      else { replacement = current; panelTitle.focus(); }
    } }), button(text.keepGame, { onPress: closeChoice }));
    return box;
  }

  const memory = (): PanelMemory => ({ setup: draft.setup, level: draft.level, sideChoice: draft.sideChoice, options: draft.options, opponent,
    section: poolSelected ? 'pieces' : null, deal: { back: draft.back, player: draft.player, rules: draft.rules } });
  function cancelPerson() {
    actionId++; busy = signingIn = false; status.textContent = '';
  }
  async function person(action: 'name' | 'link') {
    if (busy || choice || closing) return;
    const submitted = draft, pending = memory(), own = ++actionId, current = () => dialog.open && own === actionId;
    choiceSource = (action === 'name' ? byName : send).dataset.focus!;
    let createdId: string | undefined, delivered: CreatedInvite | undefined;
    const created = (id: string) => { if (current()) createdId = id; };
    const sheet: PeopleSheet = { element: dialog, get isOpen() { return current(); },
      show(view) {
        if (!current()) return;
        status.textContent = '';
        showChoice('people');
        panelTitle.textContent = view.title; panelBody.replaceChildren(...view.body);
        back.hidden = false; back.onclick = view.back ?? closeChoice; panelBody.scrollTop = 0; panelTitle.focus();
      },
      close() {
        if (!current()) return;
        if (signingIn) closeChoice(); else close(true, delivered);
      } };
    busy = true; status.textContent = panelText.loading;
    try {
      const host = await d.people(); if (!current()) return;
      const invited = () => { if (!current()) throw new ObsoleteAction(); d.onInvite(submitted); };
      const scoped = { ...host, toast: (message: string) => {
          if (!current()) return;
          if (createdId) delivered = { id: createdId, message }; else host.toast(message);
        },
        createLink: async (rules: GameType) => { const link = await host.createLink(rules, onlinePanelOptions(submitted.options), created); invited(); return link; },
        invite: async (handle: string, rules: GameType) => { await host.invite(handle, rules, onlinePanelOptions(submitted.options), created); invited(); } };
      const proceed = () => {
        if (!current()) return;
        if (action === 'name') nameSearch(sheet, scoped, submitted.setup, closeChoice);
        else void sendPersonLink(sheet, scoped, submitted.setup, closeChoice);
      };
      const named = () => {
        if (!current()) return;
        const me = host.me();
        if (!me) return;
        d.remember(pending);
        signingIn = false;
        if (me.handle) proceed(); else nameSheet(sheet, host, proceed);
      };
      if (host.me()) named();
      else {
        d.remember({ ...pending, opponent: 'person', action });
        signingIn = true;
        // "Play the computer" in the sign-in recovery view: the Computer side of the switch, with Start game.
        signInSheet(sheet, { ...host, playComputer: () => modes.querySelector<HTMLElement>('[role="radio"]')?.click() }, { kind: 'person' }, named);
      }
    } catch { if (current()) status.textContent = onlineFailedLine(); }
    finally { if (current()) busy = false; }
  }

  function shut() {
    if (!dialog.open) return;
    low?.removeEventListener('change', turned); wide?.removeEventListener('change', turned);
    sheetEffect?.cancel(); clearSheet(); closing = poolOpen = closeFromHistory = pendingBack = false; choice = null; overlay.hidden = true; head.inert = body.inert = foot.inert = false; actionId++; d.remember(null); dialog.dispatchEvent(new CustomEvent('kd-before-close', { bubbles: true })); dialog.close();
    if (opener?.isConnected) opener.focus();
  }
  function close(history = true, invite?: CreatedInvite) { if (!dialog.open || starting) return; shut(); if (history) d.onClose(invite); }
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && choice) { event.preventDefault(); closeChoice(); }
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (choice) closeChoice(); else close(); });
  overlay.addEventListener('click', event => { if (event.target === overlay) closeChoice(); });
  async function begin(accepted: string) {
    if (starting || closing || !dialog.open) return;
    starting = true;
    const swallow = (event: Event) => {
      if ((event.target as Element).closest('.play-game, dialog[open]')) return;
      event.preventDefault(); event.stopPropagation();
    };
    const page = document;
    page.addEventListener('click', swallow, true); setTimeout(() => page.removeEventListener('click', swallow, true), ms('--dur-sheet-in') + 300);
    if (!battle) dialog.dataset.starts = '';
    try { shut(); await d.onStart(battle ? battleDraft(draft) : draft, accepted); } finally { starting = false; }
  }
  return {
    element: dialog,
    open(source) {
      opener = source; draw(); dialog.showModal(); heading.focus(); kingsArrive(table);
      if (resumeAction === 'link' || resumeAction === 'name') {
        const action = resumeAction;
        resumeAction = undefined;
        d.remember(memory());
        void person(action);
      }
    },
    close: () => close(false),
    back() {
      if (!choice) return false;
      if (closing) { pendingBack = false; closeFromHistory = true; return true; }
      if (pendingBack) {
        pendingBack = false;
        if (choice !== 'confirm' && choice !== 'people') {
          const caught = choice, source = choiceSource, showPool = poolOpen;
          d.openView(() => { if (choice !== caught) showSetupChoice(caught, source, showPool); });
        }
        return true;
      }
      closeFromHistory = true;
      hideChoice();
      return true;
    },
  };
}
