// The Solo Gauntlet screens in Node: view models, owner words, a small stub DOM for the render,
// callback and ARIA checks, and the CSS contract. No browser DOM library.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The matcher is plain JavaScript; the src type check has no declaration file for it.
// @ts-expect-error -- tools/lib/model-names.mjs has JSDoc types only
import { findModelNames as findNames } from '../../../tools/lib/model-names.mjs';
import { hudView, renderHud, type HudModel } from './hud';
import { renderStartSheet, startSheetView, type StartSheetModel } from './start-sheet';
import { bossIntroView, renderBossIntro } from './boss-intro';
import { benefitLine, draftArt, draftSheetView, renderDraftSheet, type DraftSheetModel } from './draft-sheet';
import { chronicleView, renderChronicle, SHARE_DONE, type ChronicleModel } from './chronicle';
import {
  battleNodes, bossPortrait, cardArt, cardLabel, dailyLine, emblemArt, handLine, heartsLabel, heartsText, kingLine, modeSeal,
  ownerWords, pieceArt, pieceName, TIER_LABELS,
  type BattleSpec, type DraftOption, type GauntletShareSummary, type StarterView,
} from './view-types';
import { O } from '../../rules/engine';

const findModelNames = findNames as (text: string) => { word: string; line: number }[];

// ---- Stub DOM ----
type Listener = { fn: (event: StubEvent) => void; capture: boolean };
interface StubEvent { type: string; key?: string; shiftKey?: boolean; target?: StubNode; defaultPrevented: boolean; stopped: boolean; preventDefault(): void; stopPropagation(): void; stopImmediatePropagation(): void }
class StubNode {
  children: StubNode[] = []; parent: StubNode | null = null; attributes = new Map<string, string>(); dataset: Record<string, string> = {};
  listeners = new Map<string, Listener[]>(); className = ''; id = ''; type = ''; src = ''; alt = ''; title = ''; decoding = ''; draggable = true; tabIndex = 0;
  private text = '';
  constructor(public tagName: string) {}
  get classList() {
    const names = () => new Set(this.className.split(/\s+/).filter(Boolean));
    return {
      add: (...add: string[]) => { this.className = [...new Set([...names(), ...add])].join(' '); },
      remove: (...drop: string[]) => { this.className = [...names()].filter(n => !drop.includes(n)).join(' '); },
      contains: (name: string) => names().has(name),
    };
  }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(''); }
  set textContent(value: string) { this.text = value; this.children = []; }
  get isConnected() { return true; }
  append(...nodes: StubNode[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  prepend(...nodes: StubNode[]) { for (const node of nodes) node.parent = this; this.children.unshift(...nodes); }
  replaceChildren(...nodes: StubNode[]) { this.children = []; this.text = ''; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, fn: (event: StubEvent) => void, capture = false) { this.listeners.set(type, [...this.listeners.get(type) ?? [], { fn, capture: Boolean(capture) }]); }
  focus() { (globalThis.document as unknown as { activeElement: StubNode }).activeElement = this; }
  /** Fires an event at this node and bubbles it up; capture listeners on the target run first. */
  emit(type: string, init: Partial<StubEvent> = {}): StubEvent {
    const event: StubEvent = {
      type, defaultPrevented: false, stopped: false, ...init, target: this,
      preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, stopImmediatePropagation() { event.stopped = true; },
    };
    const path: StubNode[] = [];
    for (let at: StubNode | null = this; at; at = at.parent) path.push(at);
    for (const { fn } of (this.listeners.get(type) ?? []).filter(l => l.capture)) { fn(event); if (event.stopped) return event; }
    for (const node of path) {
      for (const { fn } of (node.listeners.get(type) ?? []).filter(l => !l.capture || node !== this)) { fn(event); if (event.stopped) return event; }
    }
    return event;
  }
  click() { return this.emit('click'); }
  matches(selector: string): boolean {
    const cls = selector.match(/^\.([\w-]+)$/);
    if (cls) return this.classList.contains(cls[1]);
    const attr = selector.match(/^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/);
    if (!attr) throw new Error(`stub selector: ${selector}`);
    const [, name, value] = attr;
    const got = name.startsWith('data-') ? this.dataset[name.slice(5).replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())] ?? this.getAttribute(name)
      : this.getAttribute(name) ?? ((name === 'type' || name === 'id') && this[name] ? this[name] : null);
    return got != null && (value === undefined || got === value);
  }
  querySelectorAll(selector: string): StubNode[] { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector: string): StubNode | null { return this.querySelectorAll(selector)[0] ?? null; }
}
const stubDocument = () => ({ activeElement: null as StubNode | null, createElement: (tag: string) => new StubNode(tag), createElementNS: (_ns: string, tag: string) => new StubNode(tag) });
beforeEach(() => { vi.stubGlobal('document', stubDocument()); });
afterEach(() => { vi.unstubAllGlobals(); });

const asNode = (element: unknown) => element as StubNode;
const one = (root: StubNode, selector: string) => { const found = root.querySelector(selector); expect(found, selector).not.toBeNull(); return found!; };
const buttonsOf = (root: StubNode) => root.querySelectorAll('[type="button"]');
const byLabel = (root: StubNode, label: string) => buttonsOf(root).find(b => b.querySelector('[data-button-label]')?.textContent === label);
/** All words a person sees or hears: text, aria labels and titles. */
const spoken = (root: StubNode): string => [root.textContent, ...[root, ...root.querySelectorAll('[aria-label]')].map(n => n.getAttribute('aria-label') ?? ''), root.title].join(' \n ');

// ---- Fixtures (the frozen encounter table shapes) ----
const battle = (index: 0 | 1 | 2 | 3 | 4, over: Partial<BattleSpec> = {}): BattleSpec => ({
  index, tierLabel: TIER_LABELS[index], title: 'Border Patrol', subtitle: 'A plain army on watch.', archetype: 'border-patrol',
  skill: 'beginner', bossBack: 'RNBAKBNR', bossKing: null, bossHand: [], ...over,
});
const BATTLES: BattleSpec[] = [
  battle(0),
  battle(1, { title: 'Ogre Phalanx', archetype: 'ogre-phalanx', skill: 'casual', bossBack: 'RNBOKBNR', bossHand: ['Control'] }),
  battle(2, { title: 'Sky Raider', subtitle: 'A Stratus king leads the raid.', archetype: 'sky-raider', skill: 'casual', bossBack: 'RNBAKSNR', bossKing: { king: 'Stratus', power: 'Flight' } }),
  battle(3, { title: 'Mud Juggernaut', archetype: 'mud-juggernaut', skill: 'club', bossBack: 'ROBMKGLR', bossKing: { king: 'Mud', power: 'March' }, bossHand: ['Burn', 'Vault'] }),
  battle(4, { title: 'Shadow Sovereign', archetype: 'shadow-sovereign', skill: 'strong', bossBack: 'RNBGKSLR', bossKing: { king: 'Shadow', power: 'DeathTouch' }, bossHand: ['Freeze', 'Strike', 'Sacrifice'] }),
];
const STARTERS: StarterView[] = [
  { id: 'a', title: 'Archer Line', subtitle: 'Archers hold the flanks.', back: 'RNBAKANR', king: { king: 'Spirit', power: 'HolyLight' }, hand: ['Freeze'] },
  { id: 'b', title: 'Ogre Wall', subtitle: 'Ogres push forward.', back: 'RNBOKBNR', king: { king: 'Mud', power: 'March' }, hand: ['Vault'] },
  { id: 'c', title: 'Night Guard', subtitle: 'A guard beside the king.', back: 'RNBGKBNR', king: { king: 'Shadow', power: 'Darkness' }, hand: ['SkyLift', 'Burn'] },
];
const OPTIONS: DraftOption[] = [
  { id: 'card-vault', kind: 'card', title: 'Vault', subtitle: 'A piece can vault over one piece to take.', card: 'Vault' },
  { id: 'piece-2', kind: 'piece', title: 'Knight to Paladin', subtitle: '', replaceIndex: 1, oldPiece: 'N', newPiece: 'L' },
  { id: 'king-sky', kind: 'king', title: 'Stratus King', subtitle: '', king: { king: 'Stratus', power: 'Flight' } },
];
const hud = (over: Partial<HudModel> = {}): HudModel => ({
  mode: 'daily', dailyNumber: 12, battleIndex: 2, hearts: 1, maxHearts: 2,
  outcomes: ['won-clean', 'won-retry', 'locked', 'locked', 'locked'], battles: BATTLES, status: 'playing', ...over,
});
const summary = (over: Partial<GauntletShareSummary> = {}): GauntletShareSummary => ({
  mode: 'daily', dateKey: '2026-12-10', dailyNumber: 12, seed: 'd-2026-12-10', status: 'won', battlesCleared: 5, totalBattles: 5,
  heartsLeft: 1, maxHearts: 2, totalTurns: 74, outcomes: ['won-clean', 'won-retry', 'won-clean', 'won-clean', 'won-clean'],
  playerBack: 'RNBOKGLR', playerKing: { king: 'Stratus', power: 'Flight' }, playerHand: ['Vault', 'SkyLift'], starPiece: O, streak: 3, ...over,
});

// ---- View models ----
describe('view helpers', () => {
  it('words the mode, the hearts, the cards and the kings in the owner vocabulary', () => {
    expect(modeSeal('daily', 1)).toBe('Daily #1');
    expect(modeSeal('practice', null)).toBe('Gauntlet');
    expect(dailyLine(1, '2026-11-29')).toBe('Daily #1 · 2026-11-29');
    expect(heartsText(2, 2)).toBe('2/2');
    expect(heartsText(-1, 2)).toBe('0/2');
    expect(heartsLabel(1, 2)).toBe('1 of 2 hearts left');
    expect(cardLabel('Vault')).toBe('Hop');
    expect(cardLabel('SkyLift')).toBe('Sky Lift');
    expect(handLine([])).toBe('No cards');
    expect(handLine(['Freeze', 'Vault'])).toBe('Freeze, Hop');
    expect(kingLine({ king: 'Stratus', power: 'Flight' })).toBe('Sky King · Flight');
    expect(kingLine({ king: 'Spirit', power: 'HolyLight' })).toBe('Spirit King · Holy Light');
    expect(kingLine({ king: 'Mud', power: 'March' })).toBe('Earth King · March');
    expect(kingLine(null)).toBe('No king power');
    expect(pieceName('A')).toBe('Archer');
    expect(pieceName('o')).toBe('Ogre');
    expect(ownerWords('Stratus and Vault; SkyLift; it takes, taken, take; Take')).toBe('Sky and Hop; Sky Lift; it captures, captured, capture; Capture');
  });
  it('builds five seals: a missing outcome is locked; the live battle is current', () => {
    expect(battleNodes(['won-clean'], 1).map(n => n.status)).toEqual(['won-clean', 'current', 'locked', 'locked', 'locked']);
    expect(battleNodes(['won-clean', 'lost'], -1).map(n => n.status)).toEqual(['won-clean', 'lost', 'locked', 'locked', 'locked']);
    expect(battleNodes([], 0)[0].label).toBe('Battle 1 of 5: now');
    expect(battleNodes(['won-retry'], -1)[0].label).toBe('Battle 1 of 5: won after a retry');
  });
  it('uses existing art files only', () => {
    expect(pieceArt('A')).toBe('/ui/pieces/archer-w.webp');
    expect(pieceArt('K', 'b', 'Stratus')).toBe('/ui/pieces/king-stratus-b.webp');
    expect(pieceArt('C')).toBeNull();
    expect(cardArt('Vault')).toBe('/ui/cards/vault.webp');
    expect(cardArt('Rage')).toBe('/ui/cards/back.webp');
    expect(emblemArt('Mud')).toBe('/ui/emblems/mud.webp');
    expect([0, 1, 2, 3, 4].map(bossPortrait)).toEqual([1, 1, 2, 2, 3].map(n => `/interface/computer-king-${n}-96.webp`));
    const paths = [...'PNBRQKALGMSO'].map(l => pieceArt(l)!).concat(OPTIONS.map(o => draftArt(o, STARTERS[0].king)), BATTLES.map(b => bossPortrait(b.index)));
    for (const path of paths) expect(readFileSync(`public${path}`).length, path).toBeGreaterThan(0);
  });
});

describe('HUD', () => {
  it('shows the mode seal, five seals, hearts, the boss and Leave', () => {
    const view = hudView(hud());
    expect(view.seal).toBe('Daily #12');
    expect(view.nodes.map(n => n.status)).toEqual(['won-clean', 'won-retry', 'current', 'locked', 'locked']);
    expect(view.hearts).toEqual({ left: 1, max: 2, text: '1/2', label: '1 of 2 hearts left' });
    expect(view.boss).toEqual({ tier: 'Champion', title: 'Sky Raider', text: 'Champion · Sky Raider' });
    expect(hudView(hud({ mode: 'practice', dailyNumber: null })).seal).toBe('Gauntlet');
    expect(hudView(hud({ status: 'lost', outcomes: ['won-clean', 'lost'] , battleIndex: 1 })).nodes.map(n => n.status)).toEqual(['won-clean', 'lost', 'locked', 'locked', 'locked']);
  });
  it('renders with ARIA labels, calls Leave and redraws on update', () => {
    const onLeave = vi.fn();
    const view = renderHud(hud(), { onLeave });
    const root = asNode(view.element);
    expect(root.getAttribute('role')).toBe('region');
    expect(root.getAttribute('aria-label')).toBe('Gauntlet progress');
    const seals = root.querySelectorAll('.kd-gauntlet-seal');
    expect(seals.map(s => s.dataset.status)).toEqual(['won-clean', 'won-retry', 'current', 'locked', 'locked']);
    expect(seals[2].getAttribute('aria-current')).toBe('step');
    expect(one(root, '.kd-gauntlet-hearts').getAttribute('aria-label')).toBe('1 of 2 hearts left');
    expect(root.querySelectorAll('.kd-gauntlet-heart').map(h => h.dataset.full)).toEqual(['true', 'false']);
    const leave = one(root, '.kd-gauntlet-leave');
    expect(leave.getAttribute('aria-label')).toBe('Leave the gauntlet');
    leave.click();
    expect(onLeave).toHaveBeenCalledTimes(1);
    view.update(hud({ hearts: 2, battleIndex: 3, outcomes: ['won-clean', 'won-retry', 'won-clean'] }));
    expect(one(root, '.kd-gauntlet-hud-tier').textContent).toBe('Warden');
    expect(root.querySelectorAll('.kd-gauntlet-seal').map(s => s.dataset.status)).toEqual(['won-clean', 'won-retry', 'won-clean', 'current', 'locked']);
    view.focus();
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(one(root, '.kd-gauntlet-leave'));
  });
});

describe('Start folio', () => {
  const daily: StartSheetModel = { mode: 'daily', dateKey: '2026-11-29', dailyNumber: 1, seed: 'd-2026-11-29', battles: BATTLES, starters: STARTERS.slice(0, 1) };
  const practice: StartSheetModel = { mode: 'practice', dateKey: null, dailyNumber: null, seed: 'k7q2', battles: BATTLES, starters: STARTERS };
  it('Daily: date line, fixed warband, five-battle trail, Begin Daily or Resume Run, Back to Home', () => {
    const view = startSheetView(daily);
    expect(view.subline).toBe('Daily #1 · 2026-11-29');
    expect(view.begin).toBe('Begin Daily');
    expect(view.resume).toBeNull();
    expect(view.trail.map(t => t.tier)).toEqual([...TIER_LABELS]);
    expect(view.starters[0]).toMatchObject({ king: 'Spirit King · Holy Light', cards: '1 card: Freeze' });
    const onBegin = vi.fn(), onBack = vi.fn(), onResume = vi.fn();
    const sheet = renderStartSheet(daily, { onBegin, onBack, onResume });
    const root = asNode(sheet.element);
    expect(one(root, '.kd-gauntlet-badge').textContent).toBe('Daily #1 · 2026-11-29');
    expect(root.querySelectorAll('.kd-gauntlet-piece').map(p => p.src)).toContain('/ui/pieces/archer-w.webp');
    expect(root.querySelectorAll('.kd-gauntlet-trail-stop')).toHaveLength(5);
    byLabel(root, 'Begin Daily')!.click();
    byLabel(root, 'Back to Home')!.click();
    expect(onBegin).toHaveBeenCalledWith(0);
    expect(onBack).toHaveBeenCalledTimes(1);
    sheet.update({ ...daily, resumable: true });
    expect(byLabel(root, 'Resume Run')).toBeTruthy();
    expect(byLabel(root, 'Resume Run')!.dataset.kind).toBe('main');
    byLabel(root, 'Resume Run')!.click();
    expect(onResume).toHaveBeenCalledTimes(1);
    // With no onResume, a resumable folio shows Begin Daily only.
    const plain = asNode(renderStartSheet({ ...daily, resumable: true }, { onBegin, onBack }).element);
    expect(byLabel(plain, 'Resume Run')).toBeUndefined();
    expect(byLabel(plain, 'Begin Daily')!.dataset.kind).toBe('main');
  });
  it('Practice: three warband choices with aria-pressed, arrow keys, a seed badge and Begin Gauntlet', () => {
    const onBegin = vi.fn(), onSelect = vi.fn();
    const sheet = renderStartSheet(practice, { onBegin, onBack: vi.fn(), onSelect });
    const root = asNode(sheet.element);
    expect(one(root, '.kd-gauntlet-seed').textContent).toBe('Seed k7q2');
    const group = one(root, '[role="group"]');
    expect(group.getAttribute('aria-label')).toBe('Choose a starting warband');
    const choices = root.querySelectorAll('.kd-gauntlet-choice');
    expect(choices.map(c => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(choices.map(c => c.tabIndex)).toEqual([0, -1, -1]);
    choices[2].click();
    expect(choices.map(c => c.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    choices[2].emit('keydown', { key: 'ArrowRight' });
    expect(choices[0].getAttribute('aria-pressed')).toBe('true');
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(choices[0]);
    choices[0].emit('keydown', { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith(2);
    byLabel(root, 'Begin Gauntlet')!.click();
    expect(onBegin).toHaveBeenCalledWith(2);
    expect(choices[1].getAttribute('aria-label')).toBe('Ogre Wall. Ogres push forward. Earth King · March. 1 card: Hop.');
  });
});

describe('Boss dossier', () => {
  it('names the battle, tier and title, boss power and card count, never the cards', () => {
    const view = bossIntroView({ battle: BATTLES[3], hearts: 2, maxHearts: 2 });
    expect(view).toMatchObject({ step: 'Battle 4 of 5', heading: 'Warden — Earth Juggernaut', king: 'Earth King · March', cards: '2 cards', fight: 'Fight' });
    expect(bossIntroView({ battle: BATTLES[0], hearts: 1, maxHearts: 2, retry: true })).toMatchObject({ step: 'Battle 1 of 5 · Retry', king: 'No king power', cards: 'No cards' });
    expect(bossIntroView({ battle: BATTLES[2], hearts: 2, maxHearts: 2 }).heading).toBe('Champion — Sky Raider');
  });
  it('is a modal dialog; Fight, Enter, Escape and a tap start the battle one time', () => {
    for (const how of ['fight', 'enter', 'escape', 'tap'] as const) {
      const onFight = vi.fn();
      const intro = renderBossIntro({ battle: BATTLES[3], hearts: 2, maxHearts: 2 }, { onFight });
      const root = asNode(intro.element), dialog = one(root, '[role="dialog"]');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(one(root, '.kd-gauntlet-intro-title').id).toBe(dialog.getAttribute('aria-labelledby'));
      expect(root.textContent).not.toMatch(/Burn|Hop/);
      intro.focus();
      const fight = byLabel(root, 'Fight')!;
      expect((document as unknown as { activeElement: unknown }).activeElement).toBe(fight);
      if (how === 'fight') fight.click();
      if (how === 'enter') expect(fight.emit('keydown', { key: 'Enter' }).defaultPrevented).toBe(true);
      if (how === 'escape') fight.emit('keydown', { key: 'Escape' });
      if (how === 'tap') root.click();
      fight.click();
      expect(onFight, how).toHaveBeenCalledTimes(1);
    }
  });
});

describe('Spoils draft', () => {
  const model: DraftSheetModel = { battleIndex: 1, options: OPTIONS, playerBack: 'RNBAKANR', playerKing: { king: 'Spirit', power: 'Mercy' }, playerHand: ['Freeze'] };
  it('words the heading and one benefit line for each spoil', () => {
    const view = draftSheetView(model);
    expect(view.heading).toBe('Battle 2 Cleared — Choose 1 Spoil');
    expect(view.cards.map(c => [c.tag, c.title, c.benefit, c.art])).toEqual([
      ['Card', 'Hop', 'A piece can hop over one piece to capture.', '/ui/cards/vault.webp'],
      ['Piece', 'Knight to Paladin', 'Knight becomes Paladin.', '/ui/pieces/paladin-w.webp'],
      ['King', 'Sky King', 'Your king becomes the Sky King · Flight.', '/ui/emblems/stratus.webp'],
    ]);
    expect(benefitLine({ id: 'x', kind: 'arrange', title: 'New order', subtitle: '' })).toBe('A new order for your back rank.');
  });
  it('is a modal dialog with the warband at the top; 1, 2, 3 mark and Enter or Claim Spoil claims', () => {
    const onChoose = vi.fn();
    const sheet = renderDraftSheet(model, { onChoose });
    const root = asNode(sheet.element), dialog = one(root, '[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.children[1].classList.contains('kd-gauntlet-warband')).toBe(true);
    const cards = root.querySelectorAll('.kd-gauntlet-spoil');
    expect(cards.map(c => c.getAttribute('aria-keyshortcuts'))).toEqual(['1', '2', '3']);
    expect(cards.map(c => c.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
    const claim = byLabel(root, 'Claim Spoil')!;
    expect(claim.getAttribute('aria-disabled')).toBe('true');
    claim.click();
    root.emit('keydown', { key: 'Enter' });
    root.emit('keydown', { key: 'Escape' });
    expect(onChoose).not.toHaveBeenCalled();
    cards[0].emit('keydown', { key: '3' });
    expect(cards.map(c => c.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(cards[2]);
    expect(claim.getAttribute('aria-disabled')).toBe('false');
    cards[2].emit('keydown', { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('king-sky');
    claim.click();
    expect(onChoose).toHaveBeenCalledTimes(1);
    const second = renderDraftSheet(model, { onChoose });
    const secondRoot = asNode(second.element);
    secondRoot.querySelectorAll('.kd-gauntlet-spoil')[1].click();
    byLabel(secondRoot, 'Claim Spoil')!.click();
    expect(onChoose).toHaveBeenLastCalledWith('piece-2');
  });
  it('keeps Tab inside the sheet', () => {
    const sheet = renderDraftSheet(model, { onChoose: vi.fn() });
    const root = asNode(sheet.element), cards = root.querySelectorAll('.kd-gauntlet-spoil'), claim = byLabel(root, 'Claim Spoil')!;
    claim.focus();
    expect(claim.emit('keydown', { key: 'Tab' }).defaultPrevented).toBe(true);
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(cards[0]);
    cards[0].emit('keydown', { key: 'Tab', shiftKey: true });
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(claim);
  });
});

describe('Chronicle', () => {
  it('words a won run and a lost run', () => {
    const won = chronicleView({ summary: summary() });
    expect(won).toMatchObject({ heading: 'Gauntlet Cleared!', seal: 'Daily #12 · 2026-12-10', hearts: '1/2', turns: '74 turns', cleared: '5/5 battles', streak: 'Daily streak: 3', star: 'Star piece: Ogre' });
    expect(won.nodes.map(n => n.status)).toEqual(['won-clean', 'won-retry', 'won-clean', 'won-clean', 'won-clean']);
    const lost = chronicleView({ summary: summary({ status: 'lost', battlesCleared: 2, heartsLeft: 0, outcomes: ['won-clean', 'won-clean', 'lost'], mode: 'practice', seed: 'k7q2', streak: 0, starPiece: null }) });
    expect(lost).toMatchObject({ heading: 'Run Ended at Battle 3', seal: 'Gauntlet · Seed k7q2', hearts: '0/2', streak: null, star: null });
    expect(lost.nodes.map(n => n.status)).toEqual(['won-clean', 'won-clean', 'lost', 'locked', 'locked']);
  });
  it('is a modal dialog: Share Result shows what it did; Retry only when allowed; Back to Home and Escape go home', async () => {
    const onShare = vi.fn(async () => 'copied' as const), onHome = vi.fn(), onRetry = vi.fn(), onPractice = vi.fn();
    const model: ChronicleModel = { summary: summary({ status: 'lost', battlesCleared: 3, heartsLeft: 0, outcomes: ['won-clean', 'won-clean', 'won-retry', 'lost'] }) };
    const view = renderChronicle(model, { onShare, onHome, onRetry, onPractice });
    const root = asNode(view.element), dialog = one(root, '[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(one(root, '.kd-gauntlet-chronicle-title').textContent).toBe('Run Ended at Battle 4');
    expect(root.querySelectorAll('.kd-gauntlet-seal').map(s => s.dataset.status)).toEqual(['won-clean', 'won-clean', 'won-retry', 'lost', 'locked']);
    expect(byLabel(root, 'Retry')).toBeUndefined();
    expect(byLabel(root, 'Play Practice')).toBeTruthy();
    expect(root.textContent).toContain('Sky King · Flight');
    expect(root.textContent).toContain('Hop');
    const share = byLabel(root, 'Share Result')!;
    view.focus();
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(share);
    share.click();
    expect(share.getAttribute('aria-busy')).toBe('true');
    share.click();
    await vi.waitFor(() => expect(share.querySelector('[data-button-label]')!.textContent).toBe(SHARE_DONE.copied));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(one(root, '[role="status"]').textContent).toBe('The result is on your clipboard.');
    byLabel(root, 'Play Practice')!.click();
    expect(onPractice).toHaveBeenCalledTimes(1);
    byLabel(root, 'Back to Home')!.click();
    root.emit('keydown', { key: 'Escape' });
    expect(onHome).toHaveBeenCalledTimes(2);
    view.update({ ...model, summary: summary({ mode: 'practice', status: 'lost', battlesCleared: 1, heartsLeft: 1, outcomes: ['won-clean', 'lost'] }), canRetry: true });
    byLabel(root, 'Retry')!.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('a failed share says so and lets the player try again', async () => {
    const onShare = vi.fn(async () => { throw new Error('no share'); });
    const root = asNode(renderChronicle({ summary: summary() }, { onShare, onHome: vi.fn() }).element);
    const share = byLabel(root, 'Share Result')!;
    share.click();
    await vi.waitFor(() => expect(one(root, '[role="status"]').textContent).toBe('Share did not work. Try again.'));
    expect(share.getAttribute('aria-disabled')).toBe('false');
  });
});

describe('owner vocabulary', () => {
  it('no screen shows an internal ID, an old word, a skill name or a model name', () => {
    const actions = { onLeave() {}, onBegin() {}, onBack() {}, onResume() {}, onFight() {}, onChoose() {}, onShare() {}, onHome() {}, onRetry() {}, onPractice() {} };
    const roots = [
      ...BATTLES.map((_, i) => renderHud(hud({ battleIndex: i }), actions).element),
      renderStartSheet({ mode: 'daily', dateKey: '2026-11-29', dailyNumber: 1, seed: 's', battles: BATTLES, starters: STARTERS.slice(2), resumable: true }, actions).element,
      renderStartSheet({ mode: 'practice', dateKey: null, dailyNumber: null, seed: 's', battles: BATTLES, starters: STARTERS }, actions).element,
      ...BATTLES.map(spec => renderBossIntro({ battle: spec, hearts: 1, maxHearts: 2 }, actions).element),
      renderDraftSheet({ battleIndex: 0, options: OPTIONS, playerBack: 'RNBOKGLR', playerKing: { king: 'Stratus', power: 'Flight' }, playerHand: ['Vault', 'SkyLift'] }, actions).element,
      renderChronicle({ summary: summary(), canRetry: true }, actions).element,
      renderChronicle({ summary: summary({ status: 'lost', battlesCleared: 0, outcomes: ['lost'] }) }, actions).element,
    ];
    for (const root of roots) {
      const words = spoken(asNode(root));
      expect(words.length).toBeGreaterThan(20);
      expect(words).not.toMatch(/\b(Stratus|Vault|SkyLift|HolyLight|DeathTouch|fairy|take|takes|taken|taking)\b/i);
      expect(words).not.toMatch(/\b(beginner|casual|clever|club|strong)\b/i);
      expect(words).not.toMatch(/undefined|null|NaN|\[object/);
      expect(findModelNames(words)).toEqual([]);
    }
  });
  it('the screen sources hold no model name and no internal skill name in a string', () => {
    for (const file of ['view-types', 'hud', 'start-sheet', 'draft-sheet', 'boss-intro', 'chronicle']) {
      // The HTML tag name <strong> is not a skill word.
      const source = readFileSync(`src/interface/gauntlet/${file}.ts`, 'utf8').replace(/el\('strong'/g, "el('b'");
      expect(findModelNames(source), file).toEqual([]);
      expect(source.match(/'[^'\n]*\b(beginner|casual|clever|club|strong|fairy)\b[^'\n]*'/gi), file).toBeNull();
    }
  });
});

describe('CSS contract', () => {
  const css = readFileSync('src/interface/gauntlet/gauntlet.css', 'utf8');
  const block = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.[\]()*+?^$|\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  it('the strip is 32 px tall, the bar token is 34 px, and the game screen moves down by it', () => {
    expect(block('.kd-gauntlet-hud')).toMatch(/\bheight: 32px;/);
    expect(block('.kd-gauntlet-hud')).toMatch(/max-height: 32px;/);
    expect(block('.kd-gauntlet-hud')).toMatch(/top: var\(--safe-top, 0px\)/);
    expect(css).toMatch(/:root \{[^}]*--gauntlet-bar: 34px;/);
    expect(block(":root[data-gauntlet='on'] .play-game")).toContain('top: calc(var(--safe-top, 0px) + var(--gauntlet-bar));');
    // 1280 × 800 keeps its box and puts the strip over the wordmark slot.
    expect(css).toMatch(/@media \(min-aspect-ratio: 5\/4\) and \(min-height: 640px\) \{\s*(?:\/\*[^*]*\*\/\s*)?\.kd-gauntlet-hud \{[^}]*top: calc\(var\(--safe-top, 0px\) \+ 8px\)/);
    expect(block(":root[data-gauntlet='on'] .play-wordmark")).toContain('display: none;');
  });
  it('every choice and main button has a 44 px tap height; Leave grows its hit area to 44 px', () => {
    expect(block('.kd-gauntlet-choice')).toContain('min-height: 44px;');
    expect(block('.kd-gauntlet-spoil')).toContain('min-height: 44px;');
    expect(css).toMatch(/\.kd-gauntlet-actions > \.kd-button,\s*\.kd-gauntlet-primary \{[^}]*min-height: 44px;/);
    const leave = block('.kd-gauntlet-hud .kd-button.kd-gauntlet-leave'), hit = block('.kd-gauntlet-hud .kd-button.kd-gauntlet-leave::before');
    const height = Number(leave.match(/\bheight: (\d+)px/)?.[1]), grow = Number(hit.match(/inset: -(\d+)px/)?.[1]);
    expect(height + 2 * grow).toBeGreaterThanOrEqual(44);
    expect(height).toBeLessThanOrEqual(32);
    // A clip on the strip would cut the grown hit area back to 32 px.
    expect(block('.kd-gauntlet-hud')).not.toMatch(/overflow: (hidden|clip)/);
  });
  it('has focus rings, the three screen sizes, reduced motion and forced colours', () => {
    expect(css).toMatch(/:focus-visible \{\s*outline: 2px dashed/);
    expect(css).toContain('@media (max-width: 380px), (max-height: 700px) and (max-aspect-ratio: 5/4)');
    expect(css).toContain('@media (min-width: 381px) and (max-width: 500px) and (min-height: 701px)');
    expect(css).toContain('@media (min-width: 900px) and (min-aspect-ratio: 5/4)');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/animation: none;\s*transition: none;\s*transform: none;/);
    expect(css).toMatch(/:root\[data-motion='reduce'\] :is\(\.kd-gauntlet-choice[^{]*\{\s*animation: none;/);
    // Every entrance motion sits inside the no-preference block.
    const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'), css.indexOf('@keyframes kd-gauntlet-unfold'));
    expect(css.match(/animation: kd-gauntlet-(unfold|rise|stamp)/g)).toHaveLength(motion.match(/animation: kd-gauntlet-(unfold|rise|stamp)/g)!.length);
    expect(css).toContain('@media (forced-colors: active)');
  });
  it('uses the skin tokens and adds no picture file', () => {
    for (const token of ['--kd-page', '--kd-kraft', '--kd-wax', '--kd-brass', '--kd-ink', '--font-title', '--kd-ease-versus-unfold', '--radius-surface']) expect(css).toContain(`var(${token}`);
    expect(css).not.toMatch(/url\(['"]?(?!data:)/);
    expect(css).not.toMatch(/#fff\b|#ffffff\b|(?<![\w-])white(?![\w-])/i);
  });
});
