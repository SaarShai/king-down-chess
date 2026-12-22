import guide from 'virtual:field-guide';
import kingCopy from './kings.json';
import { closeGuidePanel, guidePage, guideSections, type GuideOptions } from '../guide';
import { icon } from '../../ui/kit.js';
import { pieceArt, pixelArt } from '../piece-art';
import './page.css';

export { closeGuidePanel };
type Entry = typeof guide.entries[number];
// Owner, 2026-12-04: no Start tab — Field Guide opens straight to Pieces, Kings, and Cards.
const tabs = ['New pieces', 'The six Kings', 'Live cards'];
const short = ['Pieces', 'Kings', 'Cards'];
const pieces = guide.entries.filter(e => e.section === 'piece');
const cards = guide.entries.filter(e => e.section === 'card');
const kings = kingCopy.map(k => ({ ...k, powers: guide.entries.filter(e => e.king === k.id) }));
const entryById = new Map(guide.entries.map(e => [e.id, e]));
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
  if (e.section === 'card') return '/ui/cards/' + key.toLowerCase() + '.webp';
  if (e.section === 'power') return '/ui/powers/' + key.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase() + '.webp';
  return pieceArt(e.name.toLowerCase() + (dark ? '-b' : '-w'));
}
function badge(e: Entry) {
  const cost = e.cost;
  if (!cost) return node('span', 'fg-stamp', 'New');
  const label = cost.resource === 'hand' ? cost.tempo === 'free' ? 'Free action' : 'Uses your move'
    : cost.resource === 'passive' ? 'Always on' : cost.uses + (cost.uses === 1 ? ' use' : ' uses');
  return node('span', 'fg-cost', label);
}
function notes(e: Entry) {
  const box = node('div', 'fg-notes'), facts = node('dl');
  for (const fact of e.facts) facts.append(node('dt', '', fact.label), node('dd', '', fact.text));
  const watch = node('aside', 'fg-watch');
  watch.append(node('strong', '', 'Watch out'), node('p', '', e.watchOut));
  box.append(facts, watch); return box;
}

function demoBook(e: Entry) {
  const box = node('section', 'fg-demo'), choices = node('div', 'fg-demo-choices'), body = node('div', 'fg-demo-body');
  const board = node('div', 'fg-board'), note = node('div', 'fg-note'), info = node('p', 'fg-caption');
  const width = 5, squares: HTMLButtonElement[] = [];
  board.setAttribute('role', 'grid');
  board.setAttribute('aria-label', e.name + ' board');
  info.setAttribute('aria-live', 'polite');
  const turn = node('strong', 'fg-turn'), hint = node('p', 'fg-hint'), meta = node('small', 'fg-meta');
  let mode = 0, at = 0, selected = '', tabStop = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const demo = () => e.demos[mode], frame = () => demo().frames[at];
  const stop = () => clearTimeout(timer);
  function setTabStop(index: number) {
    squares[tabStop].tabIndex = -1;
    squares[index].tabIndex = 0;
    tabStop = index;
  }
  const play = button('Play', () => {
    stop();
    if (frame().nextFrame == null) at = 0;
    const advance = () => {
      if (!box.isConnected) return;
      const next = frame().nextFrame;
      if (next == null) return;
      at = next; selected = ''; draw();
      if (frame().nextFrame != null) timer = setTimeout(advance, 1250);
    };
    advance();
  }, 'fg-play');
  function draw() {
    const f = frame();
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === mode)));
    const source = selected || (f.marker?.type === 'tap' ? f.marker.square : '');
    const targets = f.legalTargets[source] ?? [];
    board.dataset.frame = String(at);
    f.cells.forEach((cell, i) => {
      const sq = cell.square, mark = f.marker?.square === sq ? f.marker.type : '';
      const piece = cell.icon && e.icons[cell.icon];
      const b = squares[i];
      b.replaceChildren();
      b.dataset.square = sq; b.dataset.selected = String(source === sq); b.dataset.legal = String(targets.includes(sq));
      b.dataset.trace = String(at > 0 && f.trace.includes(sq));
      const name = [sq, piece ? piece.label : 'empty', ...cell.marks, mark === 'cross' ? 'blocked' : mark, targets.includes(sq) ? 'legal square' : ''].filter(Boolean).join(', ');
      b.setAttribute('aria-label', name);
      if (piece) b.append(image(pieceArt(piece.image.slice('/ui/pieces/'.length, -'.webp'.length))));
      if (mark) b.append(node('span', 'fg-marker ' + mark, mark === 'tap' ? 'Tap' : '×'));
      if (cell.marks.length) b.append(node('span', 'fg-seal', ({ ward: 'Ward', freeze: 'Ice', firewall: 'Wall' })[cell.marks[0]]));
      const firstColumn = i % width === 0, lastRow = i >= width * (width - 1);
      if (firstColumn) b.append(node('small', 'fg-coord fg-rank', sq[1]));
      if (lastRow) b.append(node('small', 'fg-coord fg-file', sq[0]));
      b.onclick = () => {
        setTabStop(i);
        stop();
        if (f.nextFrame != null && (mark || sq === demo().tap && at === 0)) { play.click(); return; }
        selected = sq; draw();
      };
    });
    const outside = f.outsideWindow[source] ?? 0;
    turn.textContent = (f.turn === 'white' ? 'Light' : 'Dark') + ' to move';
    info.textContent = selected ? selected + ' · ' + (targets.length + outside) + ' legal squares.' : f.caption;
    hint.textContent = f.nextFrame == null ? 'Select a piece to see its legal squares.' : f.marker?.type === 'cross' ? 'Play the comparison to see what changes.' : 'Select the marked square or press Play.';
    meta.textContent = outside ? outside + ' more legal ' + (outside === 1 ? 'square lies' : 'squares lie') + ' outside this view.'
      : 'Part of the board' + (f.outsideKings.length ? ' · King ' + f.outsideKings.map(king => king.square).join(', ') : '');
    play.textContent = f.nextFrame == null ? 'Replay' : 'Play';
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
  const modeButtons = ['Signature move', 'Watch the limit'].map((label, i) => button(label, () => {
    stop(); mode = i; at = 0; selected = '';
    setTabStop(focusableStart()); draw();
  }));
  setTabStop(focusableStart());
  choices.append(...modeButtons, play);
  note.append(turn, info, hint, meta);
  body.append(board, note); box.append(choices, body); draw(); return box;
}

function identity(e: Entry) {
  const header = node('header', 'fg-identity'), name = node('div'), plate = node('div', 'fg-plate');
  plate.append(image(art(e))); if (e.section === 'piece') plate.append(image(art(e, true)));
  name.append(node('h2', '', e.name), badge(e));
  header.append(plate, name, node('p', 'fg-headline', e.headline)); return header;
}

type Go = (section?: string, entry?: string) => void;

export function fieldGuide(section: string | undefined, id: string | undefined, go: Go, announce: (s: string) => void = () => {}, options: GuideOptions = {}) {
  if (guideSections.some(s => s === section)) {
    return guidePage(section, id, go, announce, { backLabel: 'Field Guide', onBack: () => go() });
  }
  closeGuidePanel();
  const index = Math.max(0, tabs.indexOf(section ?? ''));
  const book = node('section', 'field-guide'), head = node('header', 'fg-top'), title = node('h1', '', 'Field Guide');
  title.tabIndex = -1;
  const back = button(options.backLabel ?? 'Home', options.onBack ?? (() => go()), 'fg-back');
  back.prepend(icon('back'));
  const nav = node('nav', 'fg-tabs'); nav.setAttribute('aria-label', 'Field Guide sections');
  tabs.forEach((t, i) => {
    const b = button('', () => go(t)); b.append(node('span', 'fg-long', t), node('span', 'fg-short', short[i]));
    b.append(node('small', '', String([pieces.length, kings.length, cards.length][i])));
    b.setAttribute('aria-label', t); if (index === i) b.setAttribute('aria-current', 'page'); nav.append(b);
  });
  head.append(back, title, nav); book.append(head);
  const spread = node('div', 'fg-spread'), rail = node('nav', 'fg-rail'), page = node('article', 'fg-folio');
  rail.setAttribute('aria-label', tabs[index]); book.append(spread);
  const isCard = index === 2;
  const items = index === 0 ? pieces : isCard ? cards : kings.map(k => k.powers[0]);
  const current = entryById.get(id ?? '');
  const e = current?.section === items[0].section ? current : items[0];
  const king = kings.find(k => k.id === e.king);
  rail.dataset.section = e.section;
  for (const item of items) {
    const family = kings.find(k => k.id === item.king);
    const label = family ? family.id + ' King' : item.name;
    const b = button('', () => go(tabs[index], item.id)); b.setAttribute('aria-label', label);
    if (item === e || family && item.king === e.king) b.setAttribute('aria-current', 'true');
    b.append(image(family ? '/ui/emblems/' + family.art + '.webp' : art(item)), node('strong', '', label));
    if (isCard) b.append(badge(item), node('span', 'fg-preview', item.headline));
    rail.append(b);
  }
  spread.append(rail); spread.dataset.card = isCard ? id ? 'detail' : 'list' : '';
  if (isCard) {
    const bar = node('div', 'fg-pager'), n = cards.indexOf(e);
    bar.append(node('strong', 'fg-count', (n + 1) + ' of ' + cards.length));
    for (const [delta, label, glyph] of [[-1, 'Previous card', 'back'], [1, 'Next card', 'next']] as const) {
      const b = button('', () => go(tabs[index], cards[n + delta].id)); b.setAttribute('aria-label', label); b.append(icon(glyph)); b.disabled = !cards[n + delta]; bar.append(b);
    }
    bar.append(button('All cards', () => go(tabs[index]), 'fg-close'));
    const header = node('div', 'fg-card-head'); header.append(bar, identity(e)); page.append(header);
  }
  if (king) {
    const crown = node('header', 'fg-king'); const copy = node('div');
    copy.append(node('h2', '', king.id + ' King'), node('p', 'fg-summary', king.summary), node('small', '', 'A game uses one of these two powers.'));
    crown.append(image(pixelArt() ? pieceArt('king-' + king.art + '-w') : '/ui/kings/' + king.art + '.webp'), copy);
    const powers = node('nav', 'fg-power-tabs');
    for (const power of king.powers) {
      const b = button(power.name, () => go(tabs[index], power.id)); b.prepend(image(art(power))); b.setAttribute('aria-pressed', String(power === e)); powers.append(b);
    }
    page.append(crown, powers);
  }
  const body = node('div', 'fg-detail-body'), copy = node('section', 'fg-copy');
  if (!isCard) copy.append(identity(e));
  copy.append(notes(e));
  body.append(copy, demoBook(e)); page.append(body); spread.append(page);
  // Each page has a new rail. When the page is in the document, the row of the open entry comes into view in the rail.
  queueMicrotask(() => {
    const row = rail.querySelector('[aria-current="true"]')?.getBoundingClientRect(), box = rail.getBoundingClientRect();
    if (row && box.height && (row.top < box.top || row.bottom > box.bottom)) rail.scrollTop += row.top - box.top - (box.height - row.height) / 2;
  });
  return book;
}
