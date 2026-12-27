import type { guidePage as Page } from './guide';
import { button } from '../ui/kit.js';
import { pieces, text } from './texts';
import { loadPage } from './page-wait';
import { A, B, G, K, KINGS, L, LETTERS, M, N, O, P, Q, R, S } from '../../rules/engine';
import { DEAL_CARDS, FAIR_BAND_CARDS } from '../../content/cards';
import { GameRules } from '../../game-rules';
import { kingDisplayName } from '../../king-label';
import { gameConfig } from '../../rules/game-config';
import { learningEntry, type LearnSubject } from './learning';
import { learningNotes } from './learning-content';
import { sideWords } from './side-words';
import type { GuideOptions } from './guide';

let guide: typeof import('./field-guide/page') | undefined;
export const closeGuidePanel = () => guide?.closeGuidePanel();

/** The rule in the words of a match and of the Guide. A King also gets the castling line of his full rule. */
export function plainRule(item: ReturnType<typeof learningEntry>) {
  if (item.subject.kind === 'piece' && item.subject.type === P) return item.full.replace(/\b(king|queen|rook|bishop|knight)\b/g, name => name[0].toUpperCase() + name.slice(1));
  const king = item.subject.kind === 'piece' && item.subject.type === K;
  return king ? `${item.short} ${learningNotes.King[0]} ${/[^.]*castling[^.]*\.$/i.exec(item.full)?.[0].trim() ?? ''}`.trim() : `${item.short} ${item.limits}`;
}

/** Keep the rules readable on the first offline visit. The demonstrations download on first use. */
function pocketGuide(id: string | undefined, { match, custom }: GuideOptions = {}) {
  const base = new GameRules(gameConfig('play').rules('both', [null, null], [[], []]));
  const topics: LearnSubject[][] = [
    ([A, S, G, M, O, L, P, N, B, R, Q, K] as const).map(type => ({ kind: 'piece', type })),
    Object.values(KINGS).flat().map(id => ({ kind: 'power', id })),
    DEAL_CARDS.filter(key => custom || FAIR_BAND_CARDS.some(card => key === card)
      || match?.cards.includes('card/' + key) || id === 'card/' + key).map(id => ({ kind: 'card', id })),
  ];
  const section = document.createElement('article'), picker = document.createElement('select');
  const kind = document.createElement('strong'), line = document.createElement('p');
  section.className = 'guide-rule-copy';
  picker.setAttribute('aria-label', 'Guide topic');
  line.setAttribute('aria-live', 'polite');
  const entries = new Map<string, ReturnType<typeof learningEntry>>();
  topics.forEach((group, i) => {
    const list = document.createElement('optgroup');
    list.label = ['Pieces', 'Kings', 'Cards'][i];
    for (const topic of group) {
      const key = topic.kind + '/' + (topic.kind === 'piece' ? LETTERS[topic.type] : topic.id);
      // A match describes its own pieces, powers and cards. The other topics follow the rules of a new game.
      const own = match && (topic.kind === 'piece' || match.powers.includes(key) || match.cards.includes(key));
      const entry = own && match.describe?.(topic) || learningEntry(topic, base);
      if (!own && key === 'piece/P') entry.full = pieces[P].full;
      entries.set(key, entry);
      const option = document.createElement('option');
      option.textContent = entry.name;
      option.value = key;
      list.append(option);
    }
    picker.append(list);
  });
  function show() {
    const key = picker.value, item = entries.get(key)!;
    kind.textContent = [item.king ? kingDisplayName(item.king) + ' King' : item.kind.replace(' · ', ', '), match?.status(key) || item.uses].filter(Boolean).join(', ');
    const rival = match?.rival?.(key);
    const rule = plainRule(item);
    line.textContent = rival ? sideWords(rule, rival) : rule;
  }
  picker.value = id && entries.has(id) ? id : 'piece/A';
  picker.addEventListener('change', show);
  show();
  section.append(picker, kind, line);
  return section;
}

/** A held piece opens the Guide when the finger leaves: load it now, so that no empty page comes first. */
export const warmGuide = () => { if (!guide) void loadPage('guide', () => import('./field-guide/page'), () => false).then(module => { guide = module; }).catch(() => {}); };
/** Keep the shell and its Back action usable while the book loads. */
export const guidePage: typeof Page = (...args) => {
  if (guide) return guide.fieldGuide(...args);
  const [, , go, , options] = args;
  const target = options?.backLabel ?? text.homeLabel;
  const back = button(target, { icon: 'back', onPress: options?.onBack ?? (() => go()) });
  back.className = 'guide-back';
  back.setAttribute('aria-label', text.backTo(target));
  const title = document.createElement('h1');
  title.textContent = text.guide;
  title.tabIndex = -1;
  const top = document.createElement('div');
  top.className = 'guide-top';
  top.append(back, title);
  const head = document.createElement('header');
  head.className = 'guide-head';
  head.append(top);
  const page = document.createElement('section');
  page.className = 'shell-page guide-page guide-opening';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  // The Guide over a match or a puzzle never loads the page again: it gives the rules without the demos, and no second try.
  const over = () => !!page.closest('dialog');
  const load = () => {
    status.textContent = 'Opening Guide…';
    page.replaceChildren(head, status);
    void loadPage('guide', () => import('./field-guide/page'), () => page.isConnected && !over()).then(module => {
      guide = module;
      if (!page.isConnected) return;
      const focus = document.activeElement && page.contains(document.activeElement);
      const book = module.fieldGuide(...args);
      page.replaceWith(book);
      if (focus) book.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }).catch(() => {
      if (!page.isConnected) return;
      const offline = navigator.onLine === false;
      status.textContent = offline ? 'Connect to see the demos.' : 'The Guide could not open.';
      page.replaceChildren(head, ...(offline || over() ? [pocketGuide(args[1], options)] : []), status, ...(over() ? [] : [button('Try again', { onPress: load })]));
    });
  };
  load();
  return page;
};
