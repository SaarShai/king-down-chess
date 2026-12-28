import { ideasEnabled } from '../../../ideas/feature';
import type { GuideKind } from '../ideas/place';
import { newPromotionText, promotionText } from '../../../promotion-text';
import { lessonText } from '../../lesson-words';
import guide from 'virtual:field-guide';
import { cardPicture } from '../card-picture';
import kingCopy from './kings.json';
import { closeGuidePanel, guidePage, guideSections, type GuideOptions } from '../guide';
import { icon } from '../../ui/kit.js';
import { leaf, under } from '../../motion/screens';
import { mark } from '../insignia';
import { FAIR_BAND_CARDS } from '../../../content/cards';
import { G, M, S, parseSq } from '../../../rules/engine';
import { pieces as pieceText } from '../texts';
import { learningNotes } from '../learning-content';
import { sideWords } from '../side-words';
import { stoneTile } from '../stone-tiles';
import { missingChessRule } from './chess-rule';
import { LAST_ROW } from './spot';
import { demonstrate } from './movement';
import { repeatDemo, stillDemo } from './playback';
import { practiceOn, type Trial } from './practice';
import { cardArt, pieceArt, pixelArt } from '../piece-art';
import { lesson, matchPage } from '../../clips/lesson';
import './page.css';

export { closeGuidePanel };
type Entry = typeof guide.entries[number];
// Owner, 2026-12-04: no Start tab — Guide opens straight to Pieces, Kings, and Cards.
const tabs = ['New pieces', 'The six Kings', 'Live cards', 'The match'];
const short = lessonText('rule/guide')!.line.split(', ');
const pieces = guide.entries.filter(e => e.section === 'piece');
const catalog = guide.entries.filter(e => e.section === 'card');
const kings = kingCopy.map(k => ({ ...k, powers: guide.entries.filter(e => e.king === k.id) }));
const entryById = new Map(guide.entries.map(e => [e.id, e]));

// Keep the cost, legal target and main exception together on the board. The examples retain the full text.
const sharedRules: Record<string, string> = {
  Freeze: 'Freeze an enemy piece: it misses its next turn. You can still move.',
  Strike: 'One of your pieces moves like a Queen, to an empty square. Not a pawn or the King.',
  Burn: 'One of your pieces captures like a Queen, on d4, e4, d5 or e5. Your pawns, Guard and King cannot use it.',
  Firewall: 'Nobody can capture your pieces next turn. You can still move.',
  Flight: 'Any piece but your King flies to an empty square in your half. A pawn cannot land on your first row.',
  Sacrifice: 'One of your pawns becomes a piece you lost. Not a pawn or a Guard.',
};
// A passive power that also changes the King itself: the line for a player who asks about the King.
const kingRules: Record<string, string> = {
  Darkness: 'Your King can also move 2 squares, if both are empty. He must land on a safe square.',
  HolyLight: 'Enemy pawns cannot give your King check.',
};
/** The entry as the selected King reads it: its own rule leads, and the notes do not repeat it. */
export function kingFirst(entry: Entry): Entry {
  const headline = kingRules[entry.id.split('/')[1]];
  return headline ? { ...entry, headline, facts: entry.facts.filter(fact => fact.label !== 'King') } : entry;
}
export const shortRule = (entry: Entry) => sharedRules[entry.id.split('/')[1]] ?? entry.headline;
const quick: Record<string, [string, string]> = {
  CrashLanding: ['Fly any piece except a King or pawn into a one-square gap between two enemy non-kings.', learningNotes.CrashLanding[0]],
  GiftRing: ['Give your rival a piece and freeze it and adjacent enemies for one turn, except kings.', learningNotes.GiftRing[0]],
  SkyLift: ['2 of your pieces swap places, near or far. They must be of different kinds.', learningNotes.SkyLift[0]],
  Freeze: [sharedRules.Freeze, 'It still gives check, and you can capture it. You cannot freeze a King, or use Freeze in check.'],
  IceWall: ['One of your pieces cannot be captured next turn. You can still move.', 'Your King cannot have a wall. An Ogre can still push the piece. You cannot use Ice Wall in check.'],
  Firewall: [sharedRules.Firewall, 'The enemy can still push, and checkmate you. You cannot use Firewall in check.'],
};
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const n = document.createElement(tag); n.className = cls; n.textContent = text; return n;
};
function button(label: string, fn: () => void, cls = '') {
  const b = node('button', cls, label); b.type = 'button'; b.onclick = fn; return b;
}
function image(src: string, alt = '') {
  const img = node('img'); img.src = src; img.alt = alt; img.draggable = false; return img;
}
function art(e: Entry, dark = false) {
  const key = e.id.split('/')[1];
  if (e.section === 'card') return cardArt('/ui/cards/' + key.toLowerCase() + '.webp');
  if (e.section === 'power') return '/ui/powers/' + key.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase() + '.webp';
  return pieceArt((e.id === 'piece/K' ? 'king-spirit' : e.name.toLowerCase()) + (dark ? '-b' : '-w'));
}
function badge(e: Entry, match?: GuideOptions['match']) {
  const cost = e.cost;
  if (!cost) return document.createDocumentFragment();
  const label = e.id === 'card/MirrorB' ? 'Varies'
    : cost.resource === 'hand' ? cost.tempo === 'free' ? 'Free' : ''
    : cost.resource === 'passive' ? 'Always on' : cost.uses + (cost.uses === 1 ? ' use' : ' uses');
  const uses = match?.status(e.id) ?? label;
  if (!uses) return document.createDocumentFragment();
  // The card page line reads "unless it says Free", so a free card in the hand says it too.
  return node('span', 'fg-cost', cost.tempo === 'free' && uses !== 'Free' && uses !== 'Used' && e.id !== 'card/MirrorB' ? 'Free · ' + uses : uses);
}
type Tell = (line: string) => string;
function notes(e: Entry, tell: Tell, catalogue: boolean) {
  const box = node('div', 'fg-notes'), facts = node('dl');
  if (catalogue) {
    const add = (label: string, id: string, detail = false) => {
      const text = lessonText(id);
      const copy = detail ? text?.second : text?.line;
      if (copy) facts.append(node('dt', '', label), node('dd', '', tell(copy)));
    };
    if (e.king) {
      add(e.king + ' King', 'king/' + e.king);
      add('Limit', 'king/' + e.king, true);
    }
    if (e.id !== 'piece/P' && e.id !== 'piece/K') add('Limit', e.id, true);
    const pieceNotes: Record<string, string> = {
      A: 'archer', S: 'beast', G: 'guard-capture', M: 'maester', O: 'ogre', L: 'paladin',
    };
    const topic = e.section === 'piece' && pieceNotes[e.id.split('/')[1]];
    if (topic && e.id !== 'piece/G' && e.id !== 'piece/L') add('Play', 'rule/' + topic);
  }
  for (const fact of e.facts) {
    if (fact.text === e.headline) continue;
    facts.append(node('dt', '', fact.label), node('dd', '', tell(fact.text)));
  }
  const watch = node('aside', 'fg-watch');
  watch.append(node('strong', '', 'Watch out'), node('p', '', tell(e.id === 'card/SkyLift' ? learningNotes.SkyLift[0] : e.watchOut)));
  box.append(facts, watch);
  if (e.section === 'card') box.append(node('p', 'fg-one', e.id === 'card/MirrorB' ? '1 card per turn. It costs what the copied card costs.' : '1 card per turn. It is your move, unless it says Free.'));
  return box;
}

// The thumbnail and the full example use the same position and legal targets.
// The whole diagram opens practice. Its tiny cells never accept separate taps.
function diagram(e: Entry) {
  const frame = e.demos[0].frames[0];
  const from = frame.marker?.type === 'tap' ? frame.marker.square : '';
  const targets = from ? practiceOn(e, frame)(from).destinations : [];
  const grid = node('span', 'fg-diagram');
  grid.setAttribute('aria-hidden', 'true');
  for (const cell of frame.cells) {
    const at = node('span');
    if (cell.icon) at.append(image(e.icons[cell.icon].image));
    if (cell.square === from) at.className = 'fg-origin';
    else if (targets.includes(cell.square)) at.className = cell.icon ? 'fg-take' : 'fg-dot';
    grid.append(at);
  }
  return grid;
}

function demoBook(e: Entry) {
  const box = node('section', 'fg-demo'), choices = node('div', 'fg-demo-choices'), body = node('div', 'fg-demo-body');
  const board = node('div', 'fg-board'), note = node('div', 'fg-note'), info = node('p', 'fg-caption');
  const width = 5, squares: HTMLButtonElement[] = [];
  board.setAttribute('role', 'grid');
  board.setAttribute('aria-label', e.name + ' board');
  info.setAttribute('aria-live', 'polite');
  const turn = node('strong', 'fg-turn'), meta = node('small', 'fg-meta');
  let mode = 0, at = 0, selected = '', tabStop = 0, cancel: (() => void) | undefined;
  const demo = () => e.demos[mode], frame = () => demo().frames[at];
  const stop = () => { cancel?.(); cancel = undefined; info.setAttribute('aria-live', 'polite'); };
  let attempt: Trial | undefined;
  const positions = new Map<ReturnType<typeof frame>, ReturnType<typeof practiceOn>>();
  function setTabStop(index: number) {
    squares[tabStop].tabIndex = -1;
    squares[index].tabIndex = 0;
    tabStop = index;
  }
  function show(index: number) {
    const before = frame();
    at = index; selected = ''; draw();
    if (index) demonstrate(board, before, frame(), e.icons, true);
  }
  function reset() { stop(); if (box.isConnected) show(0); }
  const play = button('Watch', () => {
    if (attempt) { attempt = undefined; draw(); return; }
    if (cancel) { reset(); return; }
    if (stillDemo() || (at && frame().nextFrame != null)) {
      // Without travel the reader can step through each caption at their own pace.
      show(frame().nextFrame ?? 0);
    } else {
      // Warm the match effect during the opening hold.
      if (e.id === 'card/Burn' || e.id === 'card/FireStarter') image('/ui/decree/embers.webp');
      cancel = repeatDemo(board, demo().frames.length, index => {
        // Announce each caption on the first pass only.
        if (!index) info.setAttribute('aria-live', 'off');
        show(index);
      }, reset);
      show(0);
    }
    // Keep the controls and the action together if the page scrolls on a short phone.
    box.scrollIntoView?.({ block: 'nearest' });
  }, 'fg-play');
  function draw() {
    const f = frame();
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === mode)));
    const source = selected || (f.marker?.type === 'tap' ? f.marker.square : '');
    const practice = positions.get(f) ?? practiceOn(e, f);
    positions.set(f, practice);
    const choices = !attempt && source ? practice(source) : undefined;
    const targets = choices?.destinations ?? [];
    board.toggleAttribute('data-trying', !!attempt);
    const view = attempt ?? f;
    board.dataset.frame = String(at);
    view.cells.forEach((cell, i) => {
      const sq = cell.square, mark = !attempt && !selected && f.marker?.square === sq ? f.marker.type : '';
      const piece = cell.icon && (attempt?.icons ?? e.icons)[cell.icon];
      const b = squares[i];
      b.replaceChildren();
      stoneTile(b, parseSq(sq));
      b.dataset.square = sq; b.dataset.selected = String(!attempt && source === sq); b.dataset.legal = String(targets.includes(sq));
      b.dataset.trace = String((!!attempt || at > 0) && view.trace.includes(sq));
      const name = [sq, piece ? piece.label : 'empty', ...cell.marks, mark === 'cross' ? 'blocked' : mark, targets.includes(sq) ? 'marked square' : ''].filter(Boolean).join(', ');
      b.setAttribute('aria-label', name);
      if (piece) b.append(image(pieceArt(piece.image.slice('/ui/pieces/'.length, -'.webp'.length))));
      if (mark && !(cancel && mark === 'tap')) b.append(node('span', 'fg-marker ' + mark, mark === 'tap' ? (window.matchMedia('(hover: hover) and (pointer: fine)').matches ? 'Click' : 'Tap') : '×'));
      if (cell.marks.length) b.append(node('span', 'fg-seal', ({ ward: 'Ward', freeze: 'Ice', firewall: 'Wall' })[cell.marks[0]]));
      const firstColumn = i % width === 0, lastRow = i >= width * (width - 1);
      if (firstColumn) b.append(node('small', 'fg-coord fg-rank', sq[1]));
      if (lastRow) b.append(node('small', 'fg-coord fg-file', sq[0]));
      b.onclick = () => {
        setTabStop(i);
        stop();
        if (attempt) { attempt = undefined; draw(); return; }
        if (f.nextFrame != null && (mark || !selected && sq === demo().tap && at === 0)) { show(f.nextFrame); return; }
        const preview = choices?.play(sq);
        if (preview) {
          attempt = preview;
          draw();
          demonstrate(board, { ...f, transition: 'play' }, preview, preview.icons);
          return;
        }
        selected = piece && selected !== sq && practice(sq).destinations.length ? sq : '';
        draw();
      };
    });
    const outside = choices?.outside ?? 0;
    turn.textContent = (f.turn === 'white' ? 'White' : 'Black') + ' to move';
    note.toggleAttribute('data-playing', !!cancel);
    const caption = cancel ? (f.caption === 'Tap the marked square.' ? demo().frames[at + 1].caption : f.caption)
      : attempt?.caption ?? (selected ? selected + ' · ' + targets.length + (targets.length === 1 ? ' marked square.' : ' marked squares.')
      : !at && f.marker?.type === 'tap' && targets.length ? e.id === 'piece/A' && mode === 0 ? 'Shoot over the pawn.' : 'Tap a marked square.' : f.caption);
    if (info.textContent !== caption) info.textContent = caption;
    info.hidden = !attempt && !selected && info.textContent === 'Tap the marked square.';
    meta.textContent = outside ? outside + (outside === 1 ? ' more square' : ' more squares') + ' off this small board.' : '';
    play.toggleAttribute('data-undo', !!attempt);
    play.toggleAttribute('data-playing', !!cancel);
    play.textContent = attempt ? 'Undo' : cancel ? 'Stop' : f.nextFrame == null ? 'Replay' : at ? 'Next step' : 'Watch';
  }
  for (let row = 0; row < width; row++) {
    const line = node('div', 'fg-board-row');
    line.setAttribute('role', 'row');
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const cell = node('div'), square = node('button');
      cell.setAttribute('role', 'gridcell');
      square.type = 'button';
      square.tabIndex = -1;
      square.onfocus = () => setTabStop(i);
      square.onkeydown = event => {
        let next = i;
        switch (event.key) {
          case 'ArrowLeft': if (col > 0) next -= 1; break;
          case 'ArrowRight': if (col < width - 1) next += 1; break;
          case 'ArrowUp': if (row > 0) next -= width; break;
          case 'ArrowDown': if (row < width - 1) next += width; break;
          case 'Home': next = event.ctrlKey ? 0 : i - col; break;
          case 'End': next = event.ctrlKey ? squares.length - 1 : i - col + width - 1; break;
          default: return;
        }
        event.preventDefault();
        squares[next].focus();
      };
      squares.push(square);
      cell.append(square);
      line.append(cell);
    }
    board.append(line);
  }
  const focusableStart = () => Math.max(0, frame().cells.findIndex(cell => cell.square === frame().marker?.square));
  const modeButtons = ['It works', 'It does not'].map((label, i) => button(label, () => {
    stop(); attempt = undefined; mode = i; at = 0; selected = '';
    setTabStop(focusableStart()); draw();
  }));
  setTabStop(focusableStart());
  choices.append(...modeButtons, play);
  note.append(turn, meta, info);
  body.append(board, note); box.append(choices, body); draw(); return box;
}

function identity(e: Entry, tell: Tell, match?: GuideOptions['match']) {
  const header = node('header', 'fg-identity'), name = node('div'), plate = node('div', 'fg-plate');
  plate.append(image(art(e))); if (e.section === 'piece') plate.append(image(art(e, true)));
  name.append(node('h2', '', e.name), badge(e, match));
  const rule = match?.rule(e.id);
  header.append(plate, name, node('p', 'fg-headline', tell(rule || (!match && lessonText(e.id)?.line) || shortRule(e))));
  const missing = missingChessRule(e.id, match?.classic);
  if (missing) header.append(node('p', 'fg-missing', missing));
  return header;
}

type Go = (section?: string, entry?: string) => void;

/** Tab between groups of controls. Arrow keys compare adjacent entries. */
function browse(group: HTMLElement) {
  if (group.dataset.section !== 'card') {
    group.setAttribute('role', 'toolbar');
    for (const b of Array.from(group.querySelectorAll('button'))) {
      b.tabIndex = b.matches('[aria-current],[aria-pressed="true"]') ? 0 : -1;
    }
  }
  group.onkeydown = event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const buttons = Array.from(group.querySelectorAll('button'));
    const i = buttons.indexOf(event.target as HTMLButtonElement);
    if (i < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? Math.max(i - 1, 0)
      : ['ArrowRight', 'ArrowDown'].includes(event.key) ? Math.min(i + 1, buttons.length - 1) : -1;
    if (next < 0) return;
    event.preventDefault();
    if (next === i) return;
    // A phone shows the full list of cards. Let the reader choose one with Enter.
    if (group.dataset.section === 'card' && matchMedia('(max-width: 46em)').matches) buttons[next].focus();
    else buttons[next].click();
  };
}

export function fieldGuide(section: string | undefined, id: string | undefined, go: Go, announce: (s: string) => void = () => {}, options: GuideOptions = {}) {
  if (guideSections.some(s => s === section)) {
    return guidePage(section, id, go, announce, { backLabel: 'Guide', onBack: () => go() });
  }
  closeGuidePanel();
  const index = Math.max(0, tabs.indexOf(section ?? ''));
  const { match } = options;
  const order = (items: Entry[], current: string[] = []) => {
    const priority = (e: Entry) => current.includes(e.id) ? current.indexOf(e.id) : current.length;
    return [...items].sort((a, b) => priority(a) - priority(b));
  };
  const cards = order(catalog.filter(e => options.custom || FAIR_BAND_CARDS.some(key => e.id === 'card/' + key)
    || match?.cards.includes(e.id) || e.id === id), match?.cards);
  const book = node('section', 'field-guide'), head = node('header', 'fg-top'), title = node('h1', '', 'Guide');
  title.tabIndex = -1;
  // Both the game dialog and the Home page replace the book when the subject changes.
  const here = catalog.findIndex(e => e.id === id);
  function turn(section: string, id: string | undefined, selector: string) {
    const parent = book.parentElement, place = tabs.indexOf(section), entry = catalog.findIndex(e => e.id === id);
    const old = book.querySelector<HTMLElement>('.fg-folio'), was = old?.getBoundingClientRect();
    go(section, id);
    const next = parent?.querySelector<HTMLElement>('.field-guide:not(.shell-departing)');
    // The page steps in; the wood round it and the tabs stand.
    if (next && next !== book) leaf(next.querySelector<HTMLElement>('.fg-folio') ?? next, (place === index ? entry < here : place < index) ? -1 : 1, under(next, old, was));
    const target = next?.querySelector<HTMLElement>(selector);
    if (target?.getClientRects().length && !target.matches(':disabled')) target.focus({ preventScroll: true });
    else next?.querySelector<HTMLElement>('.fg-folio')?.focus({ preventScroll: true });
    if (target?.getClientRects().length && target.closest('.fg-rail')) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const back = button(options.backLabel ?? 'Home', options.onBack ?? (() => go()), 'fg-back');
  back.prepend(icon('back'));
  const focused = options.focused && !!id && entryById.has(id);
  const nav = node('nav', 'fg-tabs'); nav.setAttribute('aria-label', 'Guide sections');
  if (!focused) tabs.forEach((t, i) => {
    const b = button(short[i], () => turn(t, undefined, '.fg-tabs [aria-current]'));
    if (index === i) b.setAttribute('aria-current', 'page');
    nav.append(b);
  });
  head.append(back, title);
  if (focused) {
    book.dataset.topic = '';
    head.append(button('All topics', () => turn(tabs[index], index === 2 ? undefined : id, '.fg-tabs [aria-current]'), 'fg-all'));
  } else {
    if (options.onIntro) {
      const intro = button('Intro', options.onIntro, 'fg-intro');
      intro.setAttribute('aria-label', 'Watch the intro'); intro.prepend(mark('film')); head.append(intro);
    }
    browse(nav); head.append(nav);
  }
  book.append(head);
  const spread = node('div', 'fg-spread'), rail = node('nav', 'fg-rail'), page = node('article', 'fg-folio');
  /** The player's own place comes last, also when its code comes a moment later. */
  const idea = (kind: GuideKind, into: HTMLElement) => {
    if (ideasEnabled && options.ideas && !match && !focused) void import('../ideas/plain').then(({ ideaButton }) => { into.append(ideaButton(kind, spread)); }, () => {});
  };
  if (index === 3) {
    const rules = matchPage(guide.entries, pixelArt(), stillDemo, match?.promotionSet, id === LAST_ROW ? 'promotion' : undefined);
    idea('rule', rules);
    spread.append(rules); book.append(spread); return book;
  }
  page.tabIndex = 0;
  rail.setAttribute('aria-label', short[index]); book.append(spread);
  const isCard = index === 2;
  const items = index === 0 ? order(pieces, match?.pieces) : isCard ? cards
    : order(kings.map(k => k.powers.find(p => match?.powers.includes(p.id)) ?? k.powers[0]), match?.powers);
  const forMatch = (item?: Entry) => item?.id === guide.otherTouch.id && match?.deathTouchReach === guide.otherTouch.deathTouchReach ? guide.otherTouch : item;
  const current = forMatch(entryById.get(id ?? ''));
  const found = current?.section === items[0].section ? current : forMatch(items[0])!, e = options.king && focused ? kingFirst(found) : found;
  page.setAttribute('aria-label', e.name);
  // A page about the rival's piece or power never says "your". Browsing the pieces speaks to the player again.
  const rival = focused || e.section === 'power' ? match?.rival?.(e.id) : undefined;
  const tell: Tell = line => {
    const words = match?.promotionSet ? line.replace(newPromotionText, promotionText(match.promotionSet)) : line;
    return rival ? sideWords(words, rival) : words;
  };
  const king = kings.find(k => k.id === e.king);
  rail.dataset.section = e.section;
  if (!focused) for (const item of items) {
    const family = kings.find(k => k.id === item.king);
    const label = family ? family.id + ' King' : item.name;
    const b = button('', () => turn(tabs[index], item.id, index === 0 && matchMedia('(max-width: 46em)').matches ? '.fg-choose' : '.fg-rail [aria-current]')); b.setAttribute('aria-label', label);
    if ((!isCard || id) && (item === e || family && item.king === e.king)) b.setAttribute('aria-current', 'true');
    if (match && [...match.pieces, ...match.powers, ...match.cards].includes(item.id)) b.dataset.present = '';
    const picture = family ? '/ui/emblems/' + family.art + '.webp' : art(item);
    b.append(image(item.section === 'card' ? cardPicture(picture.slice(1)) : picture), node('strong', '', family?.id ?? label));
    if (isCard) b.append(badge(item, match), node('span', 'fg-preview', shortRule(item)), icon('next'));
    rail.append(b);
  }
  if (!focused) {
    browse(rail); idea(isCard ? 'card' : index === 0 ? 'piece' : 'king', rail); spread.append(rail);
    spread.dataset.card = isCard ? id ? 'detail' : 'list' : '';
  }
  if (isCard && !focused) {
    const bar = node('div', 'fg-pager'), n = cards.indexOf(e);
    bar.append(node('strong', 'fg-count', (n + 1) + ' of ' + cards.length));
    for (const [delta, label, glyph] of [[-1, 'Previous card', 'back'], [1, 'Next card', 'next']] as const) {
      const b = button('', () => turn(tabs[index], cards[n + delta].id, '.fg-pager [aria-label="' + label + '"]')); b.setAttribute('aria-label', label); b.append(icon(glyph)); b.disabled = !cards[n + delta]; bar.append(b);
    }
    bar.append(button('All cards', () => turn(tabs[index], undefined, '.fg-rail button:nth-child(' + (n + 1) + ')'), 'fg-close'));
    const header = node('div', 'fg-card-head'); header.append(bar, identity(e, tell, match)); page.append(header);
  }
  if (king && !focused) {
    const crown = node('header', 'fg-king'); const copy = node('div');
    copy.append(node('h2', '', king.id + ' King'), node('small', '', '1 power per match'));
    crown.append(image(pixelArt() ? pieceArt('king-' + king.art + '-w') : '/ui/kings/' + king.art + '.webp'), copy);
    const powers = node('nav', 'fg-power-tabs');
    for (const power of king.powers) {
      const b = button(power.name, () => turn(tabs[index], power.id, '.fg-power-tabs [aria-pressed=true]')); b.prepend(image(art(power))); b.setAttribute('aria-pressed', String(power.id === e.id)); powers.append(b);
    }
    powers.setAttribute('aria-label', king.id + ' King powers');
    browse(powers); page.append(crown, powers);
  }
  const body = node('div', 'fg-detail-body'), copy = node('section', 'fg-copy');
  if (!isCard || focused) copy.append(identity(e, tell, match));
  // A power can change both the legal move and the forbidden one. Swap notes and both examples together.
  const example = forMatch(entryById.get(match?.example(e.id) ?? '')) ?? e;
  // A clip shows the figures of the Pixel board and the rules of a normal match. Otherwise the page keeps its small board alone.
  const clip = pixelArt() && example === e && !match?.rule(e.id);
  // "Next" on the board of a clip opens the page that builds on this one, or "The match" after the last one.
  const onward = (to?: string) => turn(tabs[!to ? 3 : ['piece', 'power', 'card'].indexOf(to.split('/')[0])], to, '.clip-try');
  copy.append(notes(example, tell, !match));
  body.append(copy); page.append(body); spread.append(page);
  if (focused) {
    // Keep the board in sight until the player asks for a separate practice position.
    book.dataset.brief = '';
    const summary = e.section !== 'piece' && quick[e.id.split('/')[1]];
    const headline = copy.querySelector<HTMLElement>('.fg-headline')!;
    const warning = copy.querySelector<HTMLElement>('.fg-watch p')!;
    const full = [headline.textContent, warning.textContent];
    if (summary) [headline.textContent, warning.textContent] = summary.map(tell);
    // The catalogue introduces the special action. The brief must also say how to step.
    if (e.id === 'piece/M') headline.textContent = tell(pieceText[M].short + ' On your first row it swaps with him from any distance.');
    if (e.id === 'piece/G') headline.textContent = pieceText[G].short;
    if (e.id === 'piece/S' && !match?.rule(e.id)) headline.textContent = pieceText[S].short;
    const expand = button('Practice', () => {
      delete book.dataset.brief;
      expand.remove();
      [headline.textContent, warning.textContent] = full;
      const demo = demoBook(example);
      body.append(demo);
      page.scrollTop = 0;
      if (clip) lesson(e, page, stillDemo, !!rival, onward, guide.entries);
      page.querySelector<HTMLButtonElement>('[data-clip] .clip-try, .fg-folio:not([data-clip]) .fg-play')?.focus({ preventScroll: true });
    }, 'fg-expand');
    expand.prepend(diagram(example));
    expand.setAttribute('aria-description', 'Try it on a small board. Your match stays as it is.');
    copy.querySelector('.fg-identity')!.insertBefore(expand, headline);
    return book;
  }
  body.append(demoBook(example));
  if (e.section === 'piece') {
    // The piece directory replaces the practice page on narrow screens.
    const chooser = button('All pieces', () => {
      spread.setAttribute('data-browse', '');
      rail.querySelector<HTMLButtonElement>('[aria-current]')?.focus();
    }, 'fg-choose');
    const close = () => { spread.removeAttribute('data-browse'); chooser.focus(); };
    chooser.append(icon('next'));
    copy.querySelector('.fg-identity > div:not(.fg-plate)')!.after(chooser);
    rail.addEventListener('keydown', event => {
      if (event.key === 'Escape' && spread.hasAttribute('data-browse')) {
        event.stopPropagation(); close();
      }
    });
    const back = button('Back to ' + e.name, close, 'fg-return');
    back.prepend(icon('back'));
    spread.append(back);
    const extras = node('details', 'fg-more');
    extras.append(node('summary', '', 'Full rules'), copy.querySelector('.fg-notes')!);
    body.append(extras);
    extras.addEventListener('toggle', () => { if (extras.open) extras.lastElementChild!.scrollIntoView({ block: 'nearest' }); }); // the rules open below the edge of the page
    if (e.id === 'piece/A' && match && !match.rule(e.id)) {
      copy.querySelector('.fg-headline')!.textContent = 'Moves 1 square. Captures only by shooting: 2 squares straight, or 2 diagonally ahead.';
    }
  }
  if (clip) lesson(e, page, stillDemo, !!rival, onward, guide.entries);
  // Each page has a new rail. When the page is in the document, the row of the open entry comes into view in the rail.
  queueMicrotask(() => {
    const row = rail.querySelector('[aria-current="true"]')?.getBoundingClientRect(), box = rail.getBoundingClientRect();
    if (row && box.width && (row.left < box.left || row.right > box.right)) rail.scrollLeft += row.left - box.left - (box.width - row.width) / 2;
    if (row && box.height && (row.top < box.top || row.bottom > box.bottom)) rail.scrollTop += row.top - box.top - (box.height - row.height) / 2;
  });
  return book;
}
