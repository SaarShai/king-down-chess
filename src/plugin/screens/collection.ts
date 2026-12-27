import { onlinePromotionText } from '../../promotion-text';
import { kingDisplayName } from '../../king-label';
import { pieceGuide } from '../../read';
import { GameRules } from '../../game-rules';
import { client } from '../../account-game/runtime';
import { art } from '../../account-game/art';
import { POOL_KINDS } from '../../match/setup';
import { RELEASED_CARDS } from '../../content/cards';
import { LETTERS, NAMES, type PieceType } from '../../rules/engine';

import { cardPreview, powerOptions, ruleLine } from '../../powers-ui';
import { cardArt } from '../card-face';
import { kingRules } from './setup';
import './collection.css';
const image = (path: string, cls = '') => `<img class="${cls}" src="${art(path)}" alt="">`;
const unlocked = '<span class="unlocked"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>Unlocked</span>';
function guideCard(name: string, picture: string, symbol: string, rows: readonly (readonly [string, string])[]) {
  const card = document.createElement('article'); card.className = 'piece-card';
  card.innerHTML = `<div class="pc-art">${picture}</div><div class="pc-body"><h3>${symbol} ${name}</h3><dl>${rows.map(([label, text]) => `<dt>${label}</dt><dd>${text}</dd>`).join('')}<dt>Status</dt><dd>${unlocked}</dd></dl></div>`;
  return card;
}
/** Show per-item status only when the entries do not all have the same unlocked state. */
export function syncCollectionStatus(target: HTMLElement) {
  target.classList.toggle('all-unlocked', target.children.length > 0 && target.querySelectorAll('.unlocked').length === target.children.length);
}
export function collectionScreen() {
  const tabs = ['Pieces', 'Kings', 'Powers', 'Cards'], saved = client.state.sheet?.startsWith('collection:') ? client.state.sheet.slice(11) : '';
  const tab = tabs.includes(saved) ? saved : 'Pieces';
  const inputs = document.querySelectorAll<HTMLInputElement>('#collection-tabs input');
  inputs.forEach(input => { input.checked = input.value === tab; input.onchange = () => { client.state.sheet = `collection:${input.value}`; client.save(); draw(input.value); }; });
  draw(tab);
}
function draw(tab: string) {
  const target = document.getElementById('collection-items')!; target.replaceChildren(); target.className = tab === 'Cards' ? 'card-grid' : 'piece-cards';
  const groups = powerOptions(kingRules);
  if (tab === 'Pieces') for (const letter of ['P', ...POOL_KINDS].sort((a, b) => 'PALGMSORBNQ'.indexOf(a) - 'PALGMSORBNQ'.indexOf(b))) {
    const type = LETTERS.indexOf(letter) as PieceType, name = NAMES[type], guide = pieceGuide(new GameRules(), type);
    const special = letter === 'P' ? onlinePromotionText : guide.special;
    const rows: [string, string][] = [['Moves', guide.moves], ['Captures', guide.captures]];
    if (special) rows.push(['Special', special]);
    const card = guideCard(name[0].toUpperCase() + name.slice(1), image(`ui/pieces/${name}-w.webp`), image(`ui/icons/${name}.svg`, 'pi'), rows); card.dataset.piece = name; target.append(card);
  }
  else if (tab === 'Kings') for (const group of groups) {
    const card = guideCard(`${kingDisplayName(group.king)} King`, image(`ui/kings/${group.king.toLowerCase()}.webp`), image('ui/icons/king.svg', 'pi'), [['Powers', group.options.map(option => `${option.label}: ${ruleLine(option.title)}`).join('<br>')]]); card.dataset.king = group.king; target.append(card);
  }
  else if (tab === 'Powers') for (const group of groups) for (const option of group.options) {
    const card = guideCard(option.label, `<span class="coin">${image(`ui/emblems/${group.king.toLowerCase()}.webp`)}</span>`, '', [['Rule', ruleLine(option.title)]]); card.dataset.power = option.value.split(':')[1]; target.append(card);
  }
  else if (tab === 'Cards') for (const card of RELEASED_CARDS) {
    const face = document.createElement('label'); face.className = 'card-face'; face.dataset.card = card.id;
    face.innerHTML = `<span class="cf-art">${cardArt(card.id)}</span><span class="cf-text"><b>${card.name}</b><small>${cardPreview(card.id).line}</small>${unlocked}</span>`; target.append(face);
  }
  syncCollectionStatus(target);
  document.querySelector<HTMLElement>('#collection-sheet .new-game-body')!.scrollTop = 0;
}
