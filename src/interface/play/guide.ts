import { kingDisplayName } from '../../king-label';
import { GameRules } from '../../game-rules';
import type { PromotionSet } from '../../rules/rules';
import { A, B, G, K, KINGS, L, M, N, O, P, Q, R, S, type PieceType, type PowerName } from '../../rules/engine';
import { RELEASED_CARDS } from '../../content/cards';
import { POWER_NAME, usesAllowed } from '../../powers-ui';
import { rulesOf } from './saved';
import { powerMark } from './power-mark';
import { cardLine, guideTabLabels as tabLabels, pieces, powerLine, text } from './texts';
import { learningPanel } from './learning-panel';
import { effectRule, guideFollowUp, newPieces, type LearnSubject } from './learning';
import { button, icon } from '../ui/kit.js';
import { reducedMotion, tween } from './fx';
import { pieceArt } from './piece-art';

export const guideSections = ['Pieces', 'Kings and powers', 'Cards', 'How a turn works'] as const;
export interface GuideEntry { id: string; name: string; short: string; full: string; art?: string; kind: string; subject?: LearnSubject }
const context = new GameRules(rulesOf('powers', [null, null], [[], []]));
export function guideEntries(section: string): GuideEntry[] {
  if (section === 'Pieces') return ([A, S, G, M, O, L, P, N, B, R, Q, K] as PieceType[]).map(type => {
    return { id: String(type), name: pieces[type].name, short: pieces[type].short, full: pieces[type].full, art: pieceArt(`${type === K ? 'king-spirit' : pieces[type].name.toLowerCase()}-w`), kind: 'Piece', subject: { kind: 'piece', type } };
  });
  if (section === 'Kings and powers') return Object.entries(KINGS).flatMap(([king, powers]) => powers.map(power => {
    const uses = usesAllowed(power, context.rules);
    const subject = { kind: 'power' as const, id: power };
    return { id: power, name: POWER_NAME[power], short: powerLine(power, context.rules), full: effectRule(subject, context), art: pieceArt(`king-${king.toLowerCase()}-w`), subject, kind: `${kingDisplayName(king)} King · ${uses == null || uses === 0 ? 'Always on' : `${uses} ${uses === 1 ? 'use' : 'uses'} per match`}` };
  }));
  if (section === 'Cards') return RELEASED_CARDS.map(card => {
    const subject = { kind: 'card' as const, id: card.id };
    return { id: card.id, name: card.name, short: cardLine(card.id), full: effectRule(subject, context), art: `/${card.art}`, kind: 'Card · 1 use', subject };
  });
  // One Guide serves solo and online play, so it names the finish button of each.
  const finish = `${text.finish} or ${text.send}`;
  if (section === 'How a turn works') return [
    ['move', 'Make your move', `Move 1 piece, then tap ${finish}.`, 'Tap one of your pieces, then a marked square. Your King must be safe after each move. Checkmate wins.'],
    ['power', 'Use a power', 'An always-on power needs no tap.', `With powers only, each king has 1 power. Some powers are always on. Tap the others to see the rule and where you can use them. Freeze and Ice Wall are free. ${guideFollowUp} The others are your move.`],
    ['card', 'Play a card', 'Each card has 1 use. Play 1 per turn.', `Both players start with the same 4 cards. With cards only, kings have no powers. With powers and cards, each king has an always-on power. Tap a card, then a marked square. Freeze, Ice Wall and Firewall are free. ${guideFollowUp} The others are your move. Mirror is free when it copies a free card.`],
    ['undo', 'Change your turn', `${text.undo} changes a turn before ${finish}.`, `Moves are final at ${text.finish} or ${text.send}, and at 0 with a clock for each turn. ${text.undo} removes the last move. A Beast can capture up to 3 times in 1 turn.`],
    ['finish', 'End your turn', `${finish} makes your moves final.`, `Tap ${finish} when your move is ready. You can also end your turn after a free power or card, if your King is safe. Then you cannot undo it, and your opponent plays. Checkmate, resigning or running out of time ends the match. It is a draw when a side has nothing left to play and is not in check, when the same position comes 3 times, when neither side can checkmate, or after 100 moves in a row, both sides counted, with no capture and no pawn move.`],
  ].map(([id, name, short, full]) => ({ id, name, short, full, kind: 'Turn rule' }));
  return [];
}
let disposeGuide: (() => void) | undefined;
export function closeGuidePanel() { disposeGuide?.(); disposeGuide = undefined; }

/** The display groups of the picture Guide (launch decision 29). The flat entries of guideEntries() stay the content API. */
export const pieceGroups = (): { name: string; entries: GuideEntry[] }[] => {
  const all = guideEntries('Pieces');
  return [{ name: 'New pieces', entries: all.filter(item => newPieces.has(+item.id)) }, { name: 'Chess pieces', entries: all.filter(item => !newPieces.has(+item.id)) }];
};
/** Six king blocks: each king one time, with its two powers (the engine's KINGS relation, not the names). */
export const kingBlocks = (): { king: string; art: string; powers: GuideEntry[] }[] => {
  const powers = guideEntries('Kings and powers');
  return Object.entries(KINGS).map(([king, ids]) => ({ king, art: pieceArt(`king-${king.toLowerCase()}-w`), powers: ids.map(id => powers.find(item => item.id === id)!) }));
};
/** The section counts, from the content. */
export const guideCounts = (): Record<typeof guideSections[number], string> => ({
  'Pieces': `${guideEntries('Pieces').length} pieces`,
  'Kings and powers': `${Object.keys(KINGS).length} kings · ${guideEntries('Kings and powers').length} powers`,
  'Cards': `${guideEntries('Cards').length} cards`,
  'How a turn works': `${guideEntries('How a turn works').length} steps`,
});
/** Previous and Next in the section's flat order. No wrap at the ends. */
export const neighbours = (section: string, id: string): { previous?: GuideEntry; next?: GuideEntry } => {
  const all = guideEntries(section), at = all.findIndex(item => item.id === id);
  return at < 0 ? {} : { previous: all[at - 1], next: all[at + 1] };
};
/** The use count of a power, as the king block shows it. */
const usesLine = (item: GuideEntry) => item.kind.split(' · ')[1]?.replace(' per match', '') ?? '';
/** The row that the person left for an entry: Back to its list returns there (launch decision 29). */
let left: { section: string; entry: string } | null = null;
/** The section and the entry on display: the title rule draws only when another entry opens. */
let shownPage: string | undefined;
/** The entry that the wide layout shows before the player opens one. */
let previewed: string | undefined;
let focusActiveTab = false;
let guideId = 0;

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const n = document.createElement(tag); n.className = className; n.textContent = text; return n; };
const picture = (src: string, className = '') => { const img = node('img', className); img.src = src; img.alt = ''; img.loading = 'lazy'; return img; };
/** A back link that names its target. */
const backLink = (target: string, onPress: () => void) => { const link = button(target, { icon: 'back', onPress }); link.className = 'guide-back'; link.setAttribute('aria-label', text.backTo(target)); return link; };
function entryRow(item: GuideEntry, open: () => void): HTMLButtonElement {
  const row = node('button', 'list-row guide-row'); row.type = 'button'; row.dataset.entry = item.id; row.addEventListener('click', open);
  const copy = node('span', 'list-row-copy'), name = node('strong', '', item.name);
  copy.append(name, node('small', '', item.short));
  const next = icon('next'); next.classList.add('list-row-next');
  row.append(...(item.art ? [picture(item.art, 'row-art')] : []), copy, next);
  return row;
}
function cardTile(item: GuideEntry, open: () => void): HTMLButtonElement {
  const tile = node('button', 'guide-card'); tile.type = 'button'; tile.dataset.entry = item.id; tile.addEventListener('click', open);
  const copy = node('span'); copy.append(node('strong', '', item.name), node('small', '', item.short));
  tile.append(picture(item.art!), copy); return tile;
}
function sectionList(section: string, go: (section?: string, entry?: string) => void): HTMLElement {
  const list = node('nav', 'guide-list-pane'); list.setAttribute('aria-label', section);
  const open = (id: string) => () => go(section, id);
  if (section === 'Pieces') for (const group of pieceGroups()) {
    const box = node('section', 'guide-group'), head = node('h2', 'group-title', group.name); box.append(head, ...group.entries.map(item => entryRow(item, open(item.id)))); list.append(box);
  } else if (section === 'Kings and powers') for (const block of kingBlocks()) {
    const box = node('section', 'king-block'), title = node('div', 'king-title'), name = node('h2', '', `${kingDisplayName(block.king)} King`);
    title.append(picture(block.art), name); box.setAttribute('aria-label', `${kingDisplayName(block.king)} King`);
    const powers = node('div', 'king-powers');
    powers.append(...block.powers.map(item => { const row = entryRow({ ...item, art: undefined }, open(item.id)); row.querySelector('strong')!.after(node('span', 'uses', usesLine(item))); row.querySelector('strong')!.prepend(picture(powerMark(item.id as PowerName))); return row; }));
    box.append(title, powers); list.append(box);
  } else if (section === 'Cards') { const grid = node('div', 'card-grid'); grid.append(...guideEntries('Cards').map(item => cardTile(item, open(item.id)))); list.append(grid); }
  return list;
}
/** How a turn works: the five steps on one page. */
function turnSteps(focus?: string): HTMLElement {
  const list = node('ol', 'turn-steps');
  for (const item of guideEntries('How a turn works')) {
    const step = node('li'); step.dataset.entry = item.id;
    const name = node('h2', '', item.name); if (item.id === focus) name.tabIndex = -1;
    step.append(name, node('p', 'step-short', item.short), node('p', '', item.full)); list.append(step);
  }
  return list;
}
/** After the page is in place: focus a node and bring it into view. The shell then keeps this focus and scroll. */
function restore(page: HTMLElement, target: HTMLElement | null, block: ScrollLogicalPosition = 'center', scrollTarget = target) {
  if (!target) return;
  page.dataset.restore = 'true';
  requestAnimationFrame(() => {
    if (!target.isConnected) return;
    const animations = page.getAnimations();
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (!target.isConnected) return;
      target.focus({ preventScroll: true }); scrollTarget?.scrollIntoView({ block });
    });
  });
}
export interface GuideOptions {
  ideas?: boolean;
  focused?: boolean;
  /** The player asked about a King on the board: its power leads with the King's own rule. */
  king?: boolean;
  custom?: boolean;
  match?: {
    /** The normal chess game, with castling and en passant. */
    classic?: boolean;
    promotionSet?: PromotionSet;
    deathTouchReach?: boolean;
    pieces: string[]; cards: string[]; powers: string[];
    rule(id: string): string | undefined;
    example(id: string): string | undefined;
    status(id: string): string | undefined;
    /** The colour of the rival, when this page is about its piece or power. */
    rival?(id: string): 'White' | 'Black' | undefined;
    describe?(topic: LearnSubject): ReturnType<typeof import('./learning').learningEntry>;
  };
  backLabel?: string;
  onBack?: () => void;
  /** Play the intro film. The Guide of a match has no film. */
  onIntro?: () => void;
}

export function guidePage(
  section: string | undefined,
  entry: string | undefined,
  go: (section?: string, entry?: string) => void,
  announce: (line: string) => void = () => {},
  options: GuideOptions = {},
): HTMLElement {
  closeGuidePanel();
  const page = node('section', 'shell-page guide-page');
  const activeSection = guideSections.find(sec => sec === section) ?? 'Pieces';
  const activeIndex = guideSections.indexOf(activeSection);
  const before = shownPage, preview = previewed; shownPage = `${activeSection}/`; previewed = undefined;
  const head = node('header', 'guide-head'), top = node('div', 'guide-top'), title = node('h1', '', text.guide);
  title.tabIndex = -1;
  if (options.onBack) top.append(backLink(options.backLabel ?? text.homeLabel, options.onBack));
  top.append(title);

  const tabs = node('div', 'guide-tabs'), panel = node('div', 'guide-panel');
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Guide sections');
  panel.id = `guide-panel-${++guideId}`; panel.setAttribute('role', 'tabpanel');
  function activate(next: number) {
    if (next === activeIndex) tabButtons[next].focus({ preventScroll: true });
    focusActiveTab = true;
    go(guideSections[next]);
    queueMicrotask(() => { focusActiveTab = false; });
  }
  const tabButtons = guideSections.map((sec, index) => {
    const tab = node('button', 'guide-tab', tabLabels[index]);
    tab.type = 'button'; tab.id = `${panel.id}-tab-${index}`; tab.dataset.section = sec;
    tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', panel.id);
    tab.setAttribute('aria-selected', String(index === activeIndex)); tab.tabIndex = index === activeIndex ? 0 : -1;
    tab.addEventListener('click', () => activate(index));
    tab.addEventListener('keydown', event => {
      const last = guideSections.length - 1;
      let next: number;
      switch (event.key) {
        case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
        case 'ArrowRight': next = index === last ? 0 : index + 1; break;
        case 'Home': next = 0; break;
        case 'End': next = last; break;
        default: return;
      }
      event.preventDefault(); activate(next);
    });
    return tab;
  });
  tabs.append(...tabButtons); head.append(top, tabs);
  panel.setAttribute('aria-labelledby', tabButtons[activeIndex].id);
  page.append(head, panel);
  page.dataset.section = activeSection;
  const focusTab = focusActiveTab;
  focusActiveTab = false;

  if (activeSection === 'How a turn works') {
    page.dataset.view = 'section'; panel.tabIndex = 0; panel.append(turnSteps(entry));
    if (focusTab) restore(page, tabButtons[activeIndex], 'nearest');
    else if (entry) restore(page, panel.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry)}"] h2`));
    left = null;
    return page;
  }

  const entries = guideEntries(activeSection), selected = entries.find(item => item.id === entry);
  const list = sectionList(activeSection, go), body = node('article', 'guide-entry-pane');
  const rowFor = (id: string) => list.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);
  page.dataset.view = selected ? 'entry' : 'section'; panel.classList.add('guide-split'); panel.append(list, body);
  const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 900px)') : undefined;
  const isWide = () => wide?.matches ?? false;
  if (focusTab && (!selected || isWide())) restore(page, tabButtons[activeIndex], 'nearest');
  let disposeDetail: (() => void) | undefined, figure: HTMLImageElement | undefined;

  function mountDetail(item: GuideEntry) {
    shownPage = `${activeSection}/${item.id}`;
    const current = rowFor(item.id); current?.setAttribute('aria-current', 'true');
    const back = backLink(tabLabels[activeIndex], () => go(activeSection)); back.classList.add('guide-entry-back');
    const heading = node('h2', 'guide-entry-title', item.name); heading.tabIndex = -1;
    body.append(back);
    if (item.art) {
      const card = item.kind.startsWith('Card'), art = node('div', card ? 'entry-art card-art' : 'entry-art figure-art'), image = picture(item.art);
      if (!card) figure = image;
      art.append(image); body.append(art);
    }
    if (item.kind === 'Piece' && newPieces.has(+item.id)) heading.append(node('span', 'new-tag', 'New'));
    body.append(node('p', 'guide-kind', item.kind), heading, node('p', 'guide-short', item.short));
    if (item.subject) { const demo = learningPanel(item.subject, context, { announce }); body.append(demo.element); disposeDetail = demo.dispose; }
    else body.append(node('p', 'guide-rule', item.full));
    const { previous, next } = neighbours(activeSection, item.id), pager = node('nav', 'entry-pager'); pager.setAttribute('aria-label', `${activeSection}: Previous and Next`);
    const step = (label: 'Previous' | 'Next', to?: GuideEntry) => {
      const control = button(label, { icon: label === 'Previous' ? 'back' : 'next', ...(to ? { onPress: () => go(activeSection, to.id) } : { disabledReason: label === 'Previous' ? 'This is the first entry.' : 'This is the last entry.' }) });
      if (to) { control.setAttribute('aria-label', `${label}: ${to.name}`); control.append(node('small', 'pager-name', to.name)); }
      control.classList.add(label === 'Previous' ? 'pager-previous' : 'pager-next'); return control;
    };
    pager.append(step('Previous', previous), step('Next', next)); body.append(pager);
    return heading;
  }

  /** The figure of the entry that the player opened plays one idle clip. The clip code and the figure package load here. */
  function playFigure(image: HTMLImageElement) {
    const disposePanel = disposeDetail;
    let stop: (() => void) | undefined, closed = false;
    void import('./portrait-idle').then(clip => { if (!closed) stop = clip.portraitIdle(image, reducedMotion, 400); }).catch(() => {});
    disposeDetail = () => { closed = true; stop?.(); disposePanel?.(); };
  }

  function unmountDetail() {
    disposeDetail?.(); disposeDetail = figure = undefined;
    body.replaceChildren(); list.querySelector('[aria-current]')?.removeAttribute('aria-current');
  }

  let detailFocused = false;
  page.addEventListener('focusin', event => { detailFocused = body.contains(event.target as Node); });
  const updateDefaultDetail = () => {
    if (isWide() && entries[0]) { mountDetail(entries[0]); previewed = shownPage; }
    else {
      const hadFocus = detailFocused || body.contains(document.activeElement);
      const currentId = list.querySelector<HTMLElement>('[aria-current]')?.dataset.entry;
      unmountDetail(); shownPage = `${activeSection}/`;
      detailFocused = false;
      if (hadFocus && (!document.activeElement || document.activeElement === document.body || body.contains(document.activeElement))) {
        (currentId ? rowFor(currentId) : tabButtons[activeIndex])?.focus({ preventScroll: true });
      }
    }
  };
  if (selected) {
    left = { section: activeSection, entry: selected.id };
    const heading = mountDetail(selected);
    const opened = before !== undefined && before !== shownPage;
    if (opened) {
      heading.style.setProperty('--rule', '0');
      tween(180, t => heading.style.setProperty('--rule', String(t)), { done: () => heading.style.removeProperty('--rule') });
    }
    if ((opened || preview === shownPage) && figure && !reducedMotion()) playFigure(figure);
    if (!isWide()) restore(page, heading, 'start', page);
    else if (!focusTab && options.onBack) restore(page, heading, 'nearest');
    queueMicrotask(() => {
      const current = rowFor(selected.id);
      if (isWide() && current?.isConnected) list.scrollTop = current.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - current.offsetHeight) / 2;
    });
  } else {
    updateDefaultDetail(); wide?.addEventListener('change', updateDefaultDetail);
    if (!focusTab && !isWide() && left?.section === activeSection) restore(page, rowFor(left.entry));
    left = null;
  }
  disposeGuide = () => {
    if (!selected) wide?.removeEventListener('change', updateDefaultDetail);
    unmountDetail();
  };
  return page;
}
