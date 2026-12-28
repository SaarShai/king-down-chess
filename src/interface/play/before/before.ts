import './before.css';
import { inTime } from '../../../render/decoration';
import type { HomeChoice } from '../home-setup';
import type { KingName, PowerName } from '../../../rules/engine';
import { POWER_NAME } from '../../../powers-ui';
import { kingDisplayName } from '../../../king-label';
import { pulse, sound } from '../fx';
import { changeDraft, customSetupEnabled, kingChoices } from '../new-game';
import { phoneHall } from '../hall/asked';
import { bring, openPage, type Key, type Layers, type Line, type Page, type View, type Way } from '../page/frame';
import { fit, widthOf, write } from '../page/letters';
import { hasCards, hasPowers, type Level } from '../saved';
import { chooseRival } from '../crowns/road';
import { canPlay, changeSeats, pickKing, seatKing, setFeatures, standIn, type Seats } from '../setup-rules';
import { choiceOf, clockWords, pairOf, SPEED_TIMES, type ClockPair } from '../solo-clock';
import { kingLabel, panelText, powerLines, text } from '../texts';
import { clockView, valueOf } from './clock';
import { strike } from './first-light';
import { hallLife } from './halls/alive';
import type { HallName } from './halls/halls.worker';
import { closeKey, drawClose, EDGE, evenLines, fileOf, GOLD, heading, LANDS, MATCH, PAIR, part, PARTS, powerKey, ROW, RULE_ROOM, ruleLines, ruleSize, ruleWords, sign, SIGNS, sink, WHITE } from './kings';

/** THE PAGES BEFORE A MATCH, behind the switch of the new Home (hall/asked.ts), in the pictures that Saar approved on 26 December.
 * "Before Play": you and your power left, the Bot and his power right, Cards, Powers, the clock and Play. From there one step leads to your king, to the king of the Bot, or to the clock.
 * What stands here is the match that Play starts, by the same rules as on the page of today (setup-rules.ts). Each view reads the seats anew whenever it is drawn, so a step back always shows the last choice. */
export interface BeforeHost {
  seats(): Seats; change(next: Seats): void;
  /** What must be asked before the match begins, over this page: a saved match ends. Without it, or with nothing to ask, `go` comes at once. */
  ask?(go: () => void): void;
  /** The player pressed Play: the hall stays dark until the match is there. */
  leaves(): void;
  /** The page is away, and the match can start. */
  start(): void;
  /** The page is away without a match. */
  closed(): void;
  plain?(choice: HomeChoice): void;
  from?: HTMLElement | null; layers?: Layers;
  /** Only the page of your own king, over the page of a match with a friend. */
  king?: { over: HTMLDialogElement; under: HTMLElement | null; /** The list of the kings below has gone. */ signal: AbortSignal };
}
const LEVELS: readonly Level[] = ['casual', 'clever', 'club'];
const words = { play: 'Play', done: 'Done', powers: 'Powers', last: 'Previous king', next: 'Next king' };

const PHONE = `${MATCH}phone/`, SMALL = { cards: { x: 62, at: [9, 1030, 112, 118] }, powers: { x: 181, at: [125, 1030, 112, 118] } } as const;
// At the narrowest hall zoom (.54), a finger needs 82 dots. The last visible row ends at 1230.
export const PHONE_KEYS = {
  clock: [260, 1024, 316, 124], play: [160, 1148, 265, 82],
  last: [70, 70, 82, 82], next: [432, 70, 82, 82],
} as const;
const FEATURES = { cards: { x: 69, at: [22, 780, 94, 84] }, powers: { x: 193, at: [146, 780, 94, 84] } } as const;

/** The seats with another king or power: the newest wish wins, so Powers comes on, and Cards goes off for a king who has no place in a match with cards.
 * `cards`: the player wants cards. They come back with the first king who can have them. The other king stays the one that is seen, unless both would be the same. */
export function choose(seats: Seats, own: boolean, king: KingName, power?: PowerName, cards = false): Seats {
  const pool = customSetupEnabled(), on = hasPowers(seats.draft.setup) ? seats : setFeatures(seats, ['powers'], true, pool).seats;
  const kept = canPlay(on.draft, king) ? pickKing(on, own, king, power) : null, side = own ? on.draft.player : on.draft.player ^ 1;
  let next = kept && (!power || kept.draft.game.rules.kings[side]?.power === power) ? kept : pickKing(setFeatures(on, ['cards'], false).seats, own, king, power) ?? on;
  if (cards && !hasCards(next.draft.setup)) { const dealt = setFeatures(next, ['cards'], true, pool).seats; if (!standIn(dealt.draft, true) && !standIn(dealt.draft, false)) next = dealt; }
  const other = seats.draft.game.rules.kings[side ^ 1], now = next.draft.game.rules.kings;
  if (other && now[side ^ 1]?.king !== other.king && now[side]?.king !== other.king) next = pickKing(next, !own, other.king, other.power) ?? next;
  return next;
}
const powerOf = (seats: Seats, own: boolean): PowerName => {
  const { draft } = seats, side = own ? draft.player : draft.player ^ 1, king = seatKing(draft, own); return draft.game.rules.kings[side]?.power ?? PAIR[king][0];
};

/** Name only the choice that conflicts with Cards. Earth can play with March, so name Leap instead. */
export function cardReason(draft: Seats['draft'], wantsCards: boolean): string {
  if (!wantsCards || !hasPowers(draft.setup)) return '';
  const on = hasCards(draft.setup), legal = kingChoices('both');
  const choices = on ? [standIn(draft, true)?.from, standIn(draft, false)?.from] : draft.game.rules.kings;
  const names = new Set<string>();
  for (const choice of choices) {
    if (!choice || legal.some(c => c.power === choice.power)) continue;
    names.add(legal.some(c => c.king === choice.king) ? POWER_NAME[choice.power] : kingDisplayName(choice.king));
  }
  if (!names.size) return '';
  return on ? `Turn Cards off to use ${[...names].join(' and ')}.` : `Choosing ${[...names].join(' or ')} turns Cards off.`;
}

/** Opens "Before Play" over the hall. False: it does not stand here, and the page of today opens. */
export async function openBefore(host: BeforeHost): Promise<boolean> {
  let page: Page | undefined, play = false, mine: HTMLImageElement | undefined, cards = hasCards(host.seats().draft.setup);
  let missing: HomeChoice | undefined;
  const fallback = (choice: HomeChoice) => {
    if (!host.plain || !page?.element.open || page.element.inert || play || missing) return;
    missing = choice;
    page.close();
  };
  const phone = phoneHall(), folder = phone ? PHONE : MATCH;
  const draft = () => host.seats().draft, name = (own: boolean) => kingLabel(seatKing(draft(), own), 0);
  const keep = (next: Seats, king?: KingName) => { host.change(next); if (king) sound('impact', { king, volume: .45 }); else sound('tick', { volume: .4 }); pulse('light'); };
  const pair = () => pairOf(draft().options);
  const cardLine = (): Line[] => {
    const text = cardReason(draft(), cards);
    return text ? [{ text, word: { x: phone ? 292 : 359, y: phone ? 846 : 617, size: 26, room: phone ? 540 : 640, tone: 'cream' } }] : [];
  };

  const said = (value: ClockPair['turn'] | ClockPair['match']) => value === 'off' ? text.off : clockWords(SPEED_TIMES[value].initialMs);
  const levelRow = (size: 20 | 24, middle: number) => { const level = text[draft().level], bot = widthOf(text.computer, size), wide = bot + 31 + widthOf(level, size), left = middle - Math.round(wide / 2); return { level, left, second: left + bot + 31, right: left + wide }; };
  const begin = () => { const go = () => { if (play) return; play = true; const on = () => { host.leaves(); page!.close(); }; if (!strike(on, seatKing(draft(), true), page!.element.querySelector<HTMLCanvasElement>('.look-art'), mine)) on(); }; if (host.ask) host.ask(go); else go(); };
  const hub: View = phone ? {
    phone: true,
    get scene() { return `${PHONE}vs-${fileOf(seatKing(draft(), false))}.webp`; },
    get pictures() { const own = fileOf(seatKing(draft(), true)); return [`${PHONE}you-${own}.webp`, `${PHONE}you-${own}-box.webp`, SIGNS, PARTS, ...hasPowers(draft().setup) ? [] : [`${PHONE}arch.webp`]]; },
    get words(): Line[] { const { level, left, second } = levelRow(24, 388), at = { size: 24, edge: EDGE, y: 114 } as const; return [{ text: panelText.yourKing, word: { ...at, tone: WHITE, x: 131 } }, { text: text.computer, word: { ...at, tone: WHITE, x: left, anchor: 0 } }, { text: level, word: { ...at, tone: GOLD, x: second, anchor: 0 } }, ...cardLine()]; },
    get keys(): Key[] {
      const powers = hasPowers(draft().setup), own = powerOf(host.seats(), true), rival = powerOf(host.seats(), false), { turn, match } = pair();
      return [
        { id: 'own', at: [9, 57, 276, 616], text: name(true), name: `${panelText.yourKing}, ${name(true)}`, word: { size: 28, tone: 'sand', x: 131, y: 80 }, ...powers ? {} : { marks: { 'aria-disabled': 'true' } }, press: () => { if (hasPowers(draft().setup)) toOwn(); } },
        { id: 'rival', at: [292, 57, 284, 616], text: name(false), name: `${text.computer}, ${name(false)}, ${text[draft().level]}`, word: { size: 28, tone: 'sand', x: 388, y: 80 }, press: toRival },
        closeHere(),
        ...powers ? [{ ...powerKey(own, [9, 902, 281, 119], undefined, toOwn), id: 'own-power' }, { ...powerKey(rival, [294, 902, 282, 119], undefined, toRival), id: 'rival-power' }] : [],
        ...(['cards', 'powers'] as const).map((feature): Key => { const on = feature === 'cards' ? hasCards(draft().setup) : powers; return { id: feature, at: SMALL[feature].at, text: feature === 'cards' ? text.cards : words.powers, marks: { role: 'switch', 'aria-checked': String(on) }, press: () => flip(feature, !on) }; }),
        { id: 'clock', at: PHONE_KEYS.clock, text: 'Your clock', name: `Your clock. ${eachTurn}, ${said(turn)}. ${panelText.wholeMatch}, ${said(match)}`, press: toClock },
        { id: 'play', at: PHONE_KEYS.play, text: words.play, word: { size: 32, tone: 'ember', x: 292, y: 1198 }, press: begin },
      ];
    },
    paint(pen, pressed, picture) {
      const { setup } = draft(), powers = hasPowers(setup), own = fileOf(seatKing(draft(), true)), { turn, match } = pair(), dip = (id: string) => pressed === id ? 2 : 0;
      pen.drawImage(picture(`${PHONE}you-${own}.webp`), 0, 0); pen.drawImage(picture(`${PHONE}${powers ? `you-${own}-box` : 'arch'}.webp`), 0, 902);
      // The frame holds the name of the power alone: his rule has no room in letters that a phone can show, and stands one press further.
      if (powers) { const size = Math.min(...[true, false].map(mine => fit(POWER_NAME[powerOf(host.seats(), mine)], 26, 152).size)); for (const mine of [true, false]) {
        const king = seatKing(draft(), mine), power = powerOf(host.seats(), mine), wide = widthOf(POWER_NAME[power], size), left = (mine ? 162 : 422) - Math.round((wide + 56) / 2), y = 961 + dip(mine ? 'own-power' : 'rival-power');
        sign(pen, picture, king, power, true, left + 14, y); write(pen, POWER_NAME[power], { size, tone: GOLD, x: left + 36, y, anchor: 0 }); part(pen, picture, 'next', left + wide + 32, y - 18);
      } }
      const arrow = (word: string, x: number, id: string) => part(pen, picture, 'next', x + Math.round(widthOf(word, 28) / 2) - 1, 61 + dip(id));
      if (powers) { arrow(name(true), 131, 'own'); arrow(name(false), 388, 'rival'); } else part(pen, picture, 'next', levelRow(24, 388).right - 1, 95 + dip('rival'));
      for (const [feature, on, label] of [['cards', hasCards(setup), text.cards], ['powers', powers, words.powers]] as const) { const { x } = SMALL[feature]; write(pen, label, { size: 24, tone: WHITE, edge: EDGE, x, y: 1074 }); part(pen, picture, on ? 'on' : 'off', x - 33, 1099); }
      for (const [label, value, dial, x] of [[eachTurn, turn, turn === 'off' ? 'turn-off' : 'turn', 321], [panelText.wholeMatch, match, match === 'off' ? 'match-off' : 'match', 478]] as const) {
        part(pen, picture, dial, x - 34, 1051 + dip('clock')); write(pen, label, { size: 24, tone: WHITE, edge: EDGE, x, y: 1041 + dip('clock') }); write(pen, valueOf(value), { size: 24, tone: value === 'off' ? ['#c3d2e9', '#a5b8d6'] : GOLD, edge: EDGE, x, y: 1142 + dip('clock') });
      }
      part(pen, picture, 'next', 540, 1075 + dip('clock')); drawCross(pen, picture, pressed);
    },
  } : {
    get scene() { return `${MATCH}vs-${fileOf(seatKing(draft(), false))}.webp`; },
    get pictures() { const own = fileOf(seatKing(draft(), true)); return [`${MATCH}you-${own}.webp`, `${MATCH}you-${own}-box.webp`, SIGNS, PARTS, ...hasPowers(draft().setup) ? [] : [`${MATCH}arch.webp`]]; },
    get words(): Line[] {
      const level = text[draft().level], bot = widthOf(text.computer, 20), wide = widthOf(level, 20), left = 503 - Math.round((bot + 31 + wide) / 2);
      return [{ text: panelText.yourKing, word: { size: 20, tone: WHITE, edge: EDGE, x: 184, y: 64 } }, { text: text.computer, word: { size: 20, tone: WHITE, edge: EDGE, x: left, y: 64, anchor: 0 } }, { text: level, word: { size: 20, tone: GOLD, edge: EDGE, x: left + bot + 31, y: 64, anchor: 0 } }, ...cardLine()];
    },
    get keys(): Key[] {
      const powers = hasPowers(draft().setup), own = powerOf(host.seats(), true), rival = powerOf(host.seats(), false), { turn, match } = pair();
      return [
        // Without powers your king is the plain one of White: there is nobody to choose.
        { id: 'own', at: [60, 12, 250, 470], text: name(true), name: `${panelText.yourKing}, ${name(true)}`, word: { size: 28, tone: 'sand', x: 184, y: 32 }, ...powers ? {} : { marks: { 'aria-disabled': 'true' } }, press: () => { if (hasPowers(draft().setup)) toOwn(); } },
        { id: 'rival', at: [380, 12, 254, 470], text: name(false), name: `${text.computer}, ${name(false)}, ${text[draft().level]}`, word: { size: 28, tone: 'sand', x: 503, y: 32 }, press: toRival },
        closeKey(() => page!.back()),
        ...powers ? [{ ...powerKey(own, [44, 672, 306, 100], undefined, toOwn), id: 'own-power' }, { ...powerKey(rival, [368, 672, 306, 100], undefined, toRival), id: 'rival-power' }] : [],
        ...(['cards', 'powers'] as const).map((feature): Key => {
          const on = feature === 'cards' ? hasCards(draft().setup) : powers;
          return { id: feature, at: FEATURES[feature].at, text: feature === 'cards' ? text.cards : words.powers, marks: { role: 'switch', 'aria-checked': String(on) }, press: () => flip(feature, !on) };
        }),
        { id: 'clock', at: [266, 780, 446, 84], text: 'Your clock', name: `Your clock. ${eachTurn}, ${said(turn)}. ${panelText.wholeMatch}, ${said(match)}`, press: toClock },
        { id: 'play', at: [234, 872, 250, 61], text: words.play, word: { size: 30, tone: 'ember', x: 359, y: 901 }, press: begin },
      ];
    },
    paint(pen, pressed, picture) {
      const { setup } = draft(), powers = hasPowers(setup), own = fileOf(seatKing(draft(), true)), { turn, match } = pair();
      mine = picture(`${MATCH}you-${own}.webp`); pen.drawImage(mine, 0, 0);
      if (!powers) pen.drawImage(picture(`${MATCH}arch.webp`), 0, 667);
      else {
        pen.drawImage(picture(`${MATCH}you-${own}-box.webp`), 0, 667);
        // Both rules in the same letters: the longer one decides.
        const size = Math.min(...[true, false].map(mine => ruleSize(powerOf(host.seats(), mine), RULE_ROOM, 2))) as 16 | 18, texts = [true, false].map(mine => ruleLines(powerOf(host.seats(), mine), RULE_ROOM, size)), tall = Math.max(...texts.map(lines => lines.length)) > 2, step = tall ? 17 : 20, up = tall ? 4 : 0;
        for (const mine of [true, false]) {
          const king = seatKing(draft(), mine), power = powerOf(host.seats(), mine), label = POWER_NAME[power], wide = widthOf(label, 24), x = mine ? 200 : 518, left = x - Math.round((wide + 34) / 2), dip = pressed === (mine ? 'own-power' : 'rival-power') ? 2 : 0;
          sign(pen, picture, king, power, true, left + 12, 698 - up + dip); write(pen, label, { size: 24, tone: GOLD, x: left + 34, y: 698 - up + dip, anchor: 0 }); part(pen, picture, 'next', left + wide + 32, 680 - up + dip);
          const lines = texts[mine ? 0 : 1]; write(pen, lines, { ...ruleWords, size, x, y: 733 + dip - Math.round((lines.length - 1) * step / 2), step });
        }
      }
      const arrow = (word: string, x: number, id: string) => part(pen, picture, 'next', x + Math.round(widthOf(word, 28) / 2) - 1, 13 + (pressed === id ? 2 : 0));
      if (powers) { arrow(name(true), 184, 'own'); arrow(name(false), 503, 'rival'); }
      // Without powers the Bot is always the plain king: his level is what there is to choose.
      else { const level = widthOf(text[draft().level], 20), all = widthOf(text.computer, 20) + 31 + level; part(pen, picture, 'next', 503 - Math.round(all / 2) + all - 1, 45 + (pressed === 'rival' ? 2 : 0)); }
      for (const [feature, on, label] of [['cards', hasCards(setup), text.cards], ['powers', powers, words.powers]] as const) { const { x } = FEATURES[feature]; write(pen, label, { size: 20, tone: WHITE, edge: EDGE, x, y: 806 }); part(pen, picture, on ? 'on' : 'off', x - 33, 824); }
      const dip = pressed === 'clock' ? 2 : 0;
      for (const [label, value, dial, x] of [[eachTurn, turn, turn === 'off' ? 'turn-off' : 'turn', 311], [panelText.wholeMatch, match, match === 'off' ? 'match-off' : 'match', 503]] as const) {
        part(pen, picture, dial, x - 34, 783 + dip); const middle = x === 311 ? 405 : 611;
        write(pen, label, { size: 20, tone: WHITE, edge: EDGE, x: middle, y: 809 + dip }); write(pen, valueOf(value), { size: 24, tone: value === 'off' ? ['#c3d2e9', '#a5b8d6'] : GOLD, edge: EDGE, x: middle, y: 836 + dip });
      }
      part(pen, picture, 'next', 674, 804 + dip); drawClose(pen, picture, pressed);
    },
  };
  /** A choice counts after its pictures. The player may have taken a step by then: the view that stands now shows the choice, and no other view takes its place. */
  const shown = (way?: Way) => void page?.swap(page.view, way);
  /** The other pictures come first: the page never shows a king who is not there yet. */
  const turn = async (next: Seats, king?: KingName, rival = false) => {
    const before = host.seats(); const { draft: now } = next, own = fileOf(seatKing(now, true));
    try { await inTime(bring({ scene: `${folder}vs-${fileOf(seatKing(now, false))}.webp`, pictures: [`${folder}you-${own}.webp`, `${folder}you-${own}-box.webp`, `${folder}arch.webp`] })); } catch { if (before.draft === draft()) fallback(rival ? 'other' : 'own'); return false; }
    if (host.seats().draft !== before.draft) return false;
    if (rival) chooseRival(next.draft.options.opponentKing!);
    keep(next, king); return true;
  };
  async function flip(feature: 'cards' | 'powers', on: boolean) {
    const { seats } = setFeatures(host.seats(), [feature], on, customSetupEnabled()), kings = () => `${seatKing(draft(), true)} ${seatKing(draft(), false)}`, before = kings();
    if (!await turn(seats)) return; if (feature === 'cards') cards = on;
    // Cards can bring another king onto a seat: then the hall goes dark, and he stands in the new light.
    shown(kings() === before ? 'cut' : 'light');
  }

  /** On a phone the powers of a king stand one above the other: the sign, the name, and the rule in letters of 24. */
  const plate = (pen: CanvasRenderingContext2D, picture: (src: string) => HTMLImageElement, king: KingName, power: PowerName, lit: boolean, top: number, high: number, pressed: string) => {
    const lines = evenLines(powerLines[power] ?? '', 24, 452), full = lines.length > 2 ? 3 : 0, wide = widthOf(POWER_NAME[power], 26), left = 292 - Math.round((wide + 34) / 2), y = top + Math.round((high - 27 - lines.length * 24 + full) / 2) + 11 + (pressed === `power-${power}` ? 2 : 0);
    sign(pen, picture, king, power, lit, left + 12, y); write(pen, POWER_NAME[power], { size: 26, tone: lit ? GOLD : WHITE, x: left + 34, y, anchor: 0 }); write(pen, lines, { ...ruleWords, size: 24, x: 292, y: y + 30 - full, step: 24 });
  };
  const closeHere = (): Key => ({ id: 'close', at: [510, 57, 66, 70], text: 'Close', press: () => page!.back() }), drawCross = (pen: CanvasRenderingContext2D, picture: (src: string) => HTMLImageElement, pressed: string) => part(pen, picture, 'close', 529, 73 + (pressed === 'close' ? 2 : 0));

  /* YOUR KING: six on the board, the two powers of the one who stands there. He is yours at once; a power takes the step back too. */
  function toOwn() { void steps('own', ownKing(), ...ROW.map(ownScene)); }
  function ownScene(who: KingName) { return { scene: `${folder}pick-${fileOf(who)}.webp`, pictures: [`${folder}pick-${fileOf(who)}-second.webp`, SIGNS, PARTS] }; }
  function ownKing(): View {
    let king = seatKing(draft(), true), wish = 0; const of = ownScene;
    const chosen = () => king === seatKing(draft(), true) ? powerOf(host.seats(), true) : undefined;
    const look = async (who: KingName) => { const mine = ++wish; if (who === king) return; try { await inTime(bring(of(who))); } catch { if (mine === wish) fallback('own'); return; } if (mine !== wish || !await turn(choose(host.seats(), true, who, undefined, cards), who) || mine !== wish) return; king = who; shown(); };
    const take = async (power: PowerName) => { if (power === chosen() || await turn(choose(host.seats(), true, king, power, cards), king)) { if (page?.view === view) page.back(); else shown(); } };
    const view: View = {
      phone, get scene() { return of(king).scene; }, get pictures() { return of(king).pictures; }, get words() { return [phone ? heading(kingLabel(king, 0), 292, 92) : heading(kingLabel(king, 0), 359, 34)]; },
      get keys(): Key[] {
        if (phone) return [closeHere(), ...ROW.map((who, i): Key => ({ id: `king-${who}`, at: [Math.round(292 + (i - 2.5) * 91) - 45, 796, 90, 126], text: kingLabel(who, 0), marks: { 'aria-pressed': String(who === king) }, press: () => void look(who) })),
          ...PAIR[king].map((power, i) => powerKey(power, [9, 926 + i * 152, 567, 152], chosen() === power, () => void take(power)))];
        return [closeKey(() => page!.back()), ...ROW.map((who, i): Key => ({ id: `king-${who}`, at: [Math.round(359 + (i - 2.5) * 84) - 42, 640, 84, 104], text: kingLabel(who, 0), marks: { 'aria-pressed': String(who === king) }, press: () => void look(who) })),
          ...PAIR[king].map((power, i) => powerKey(power, i ? [368, 752, 306, 154] : [44, 752, 306, 154], chosen() === power, () => void take(power)))];
      },
      paint(pen, pressed, picture) {
        // The picture has one of the two alight: the one that he has now, and the first one for another king.
        const lit = chosen() ?? PAIR[king][0]; if (lit === PAIR[king][1]) pen.drawImage(picture(of(king).pictures[0]), 0, phone ? 926 : 740);
        if (phone) { PAIR[king].forEach((power, i) => plate(pen, picture, king, power, power === lit, 926 + i * 152, 152, pressed)); drawCross(pen, picture, pressed); return; }
        PAIR[king].forEach((power, i) => {
          const label = POWER_NAME[power], wide = widthOf(label, 24), x = i ? 515 : 200, left = x - Math.round((wide + 34) / 2), dip = pressed === `power-${power}` ? 2 : 0, on = power === lit, size = ruleSize(power, RULE_ROOM, 3), lines = ruleLines(power, RULE_ROOM, size), top = (lines.length > 2 ? 795 : 801) + dip;
          sign(pen, picture, king, power, on, left + 12, top); write(pen, label, { size: 24, tone: on ? GOLD : WHITE, x: left + 34, y: top, anchor: 0 }); write(pen, lines, { ...ruleWords, size, x, y: lines.length > 2 ? 826 + dip : 847 + dip - Math.round((lines.length - 1) * 11.5), step: lines.length > 2 ? 22 : 23 });
        });
        drawClose(pen, picture, pressed);
      },
    };
    return view;
  }

  /* THE KING OF THE BOT, each in his own hall: the arrows walk from hall to hall, and the bowls are the three levels. Every choice counts at once. */
  function toRival() {
    const hall = (who: KingName) => phone ? { scene: `${PHONE}rival-${fileOf(who)}.webp`, pictures: [`${PHONE}rival-${fileOf(who)}-more.webp`, SIGNS] } : { scene: `${LANDS}halls/${fileOf(who)}.webp`, pictures: [`${LANDS}halls/${fileOf(who)}-more.webp`] }; let wish = 0;
    const now = () => seatKing(draft(), false);
    const walk = async (by: number) => {
      const mine = ++wish, who = ROW[(ROW.indexOf(now()) + by + ROW.length) % ROW.length]; try { await inTime(bring(hall(who))); } catch { if (mine === wish) fallback('other'); return; } if (mine !== wish) return;
      if (await turn(choose(host.seats(), false, who, undefined, cards), who, true)) shown('light'); for (const n of [1, -1]) void bring(hall(ROW[(ROW.indexOf(who) + n + ROW.length) % ROW.length])).catch(() => {});
    };
    const level = (next: Level) => { if (next === draft().level) return; keep({ ...host.seats(), draft: changeDraft(draft(), { level: next }) }); void page?.swap(view); };
    const take = async (power: PowerName) => { if (power === powerOf(host.seats(), false) && hasPowers(draft().setup)) return; if (await turn(choose(host.seats(), false, now(), power, cards), undefined, true)) shown(); };
    const PLACES: Record<Level, Key['at']> = { casual: [136, 790, 112, 84], clever: [300, 786, 118, 88], club: [474, 786, 114, 88] }, MIDDLE: Record<Level, number> = { casual: 192, clever: 359, club: 531 };
    const BOWLS: Record<Level, number> = { casual: 125, clever: 292, club: 464 };
    const view: View = {
      phone, life: art => hallLife(fileOf(now()) as HallName, phone, art), get scene() { return hall(now()).scene; }, get pictures() { return hall(now()).pictures; }, get words() { return [phone ? heading(kingLabel(now(), 0), 292, 110) : heading(kingLabel(now(), 0), 359, 34)]; },
      get keys(): Key[] {
        const power = powerOf(host.seats(), false);
        if (phone) return [{ id: 'last', at: PHONE_KEYS.last, text: words.last, press: () => void walk(-1) }, { id: 'next', at: PHONE_KEYS.next, text: words.next, press: () => void walk(1) },
          ...PAIR[now()].map((each, i) => powerKey(each, [9, 750 + i * 134, 567, 134], each === power, () => void take(each))),
          ...LEVELS.map((each): Key => ({ id: each, at: [BOWLS[each] - 80, 1030, 160, 118], text: text[each], marks: { 'aria-pressed': String(each === draft().level) }, press: () => level(each) })),
          { id: 'rival', at: PHONE_KEYS.play, text: words.done, word: { size: 30, tone: 'ember', x: 292, y: 1194 }, press: () => page!.back() }];
        return [{ id: 'last', at: [124, 12, 48, 48], text: words.last, press: () => void walk(-1) }, { id: 'next', at: [547, 11, 48, 48], text: words.next, press: () => void walk(1) },
          ...PAIR[now()].map((each, i) => powerKey(each, i ? [372, 668, 278, 116] : [70, 668, 278, 116], each === power, () => void take(each))),
          ...LEVELS.map((each): Key => ({ id: each, at: PLACES[each], text: text[each], marks: { 'aria-pressed': String(each === draft().level) }, press: () => level(each) })),
          { id: 'rival', at: [232, 876, 254, 56], text: words.done, word: { size: 28, tone: 'ember', x: 359, y: 901 }, press: () => page!.back() }];
      },
      paint(pen, pressed, picture) {
        if (phone) {
          const power = powerOf(host.seats(), false), more = picture(hall(now()).pictures[0]), { level: is } = draft();
          if (is !== 'clever') pen.drawImage(more, 0, is === 'casual' ? 0 : 248, 585, 248, 0, 1018, 585, 248); if (power === PAIR[now()][1]) pen.drawImage(more, 0, 496, 585, 268, 0, 750, 585, 268);
          PAIR[now()].forEach((each, i) => plate(pen, picture, now(), each, each === power, 750 + i * 134, 134, pressed));
          for (const each of LEVELS) write(pen, text[each], { size: 24, tone: each === is ? GOLD : WHITE, edge: EDGE, x: BOWLS[each], y: 1149 + (pressed === each ? 2 : 0) });
          if (pressed === 'last') sink(pen, [98, 88, 27, 34]); if (pressed === 'next') sink(pen, [461, 88, 27, 34]); return;
        }
        const power = powerOf(host.seats(), false), second = power === PAIR[now()][1], at = LEVELS.indexOf(draft().level), strip = second ? 2 + at : at === 1 ? -1 : at && 1;
        if (strip >= 0) pen.drawImage(picture(hall(now()).pictures[0]), 0, strip * 300, 718, 300, 0, 580, 718, 300);
        // The frame of the Shadow hall lies two dots higher, and its thorns reach up from below.
        const low = now() === 'Shadow', high = low ? 696 : 698;
        PAIR[now()].forEach((each, i) => {
          const dip = pressed === `power-${each}` ? 2 : 0; write(pen, POWER_NAME[each], { size: 24, tone: each === power ? GOLD : WHITE, x: i ? 428 : 120, y: high + dip, anchor: 0 });
          const size = ruleSize(each, RULE_ROOM, 3); write(pen, ruleLines(each, RULE_ROOM, size), { ...ruleWords, size, x: i ? 395 : 85, y: high + 24 - (low ? 3 : 0) + dip, step: low ? 19 : 20, anchor: 0 });
        });
        for (const each of LEVELS) write(pen, text[each], { size: 20, tone: each === draft().level ? GOLD : WHITE, edge: EDGE, x: MIDDLE[each], y: 860 + (pressed === each ? 2 : 0) });
        if (pressed === 'last') sink(pen, [138, 22, 22, 28]); if (pressed === 'next') sink(pen, [559, 22, 22, 28]);
      },
    };
    walkKeys = event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); void walk(event.key === 'ArrowLeft' ? -1 : 1); } };
    void steps('other', view, ...[1, -1].map(n => hall(ROW[(ROW.indexOf(now()) + n + ROW.length) % ROW.length])));
  }
  let walkKeys: ((event: KeyboardEvent) => void) | undefined;

  function toClock() {
    const view = clockView({
      phone, pair, draw: () => page?.draw(), done: () => page!.back(),
      change: next => { const { speed: _, whole: __, ...rest } = draft().options; host.change(changeSeats(host.seats(), { options: { ...rest, ...choiceOf(next) } })); pulse('tick'); },
    });
    void steps('clock', view);
  }
  /** One step further, when its pictures are here. Then those that the next touch can ask for. */
  let going = false;
  async function steps(choice: HomeChoice, view: View, ...soon: Pick<View, 'scene' | 'pictures'>[]) {
    if (going || !page) return;
    going = true;
    try {
      await inTime(bring(view));
      if (!page.element.open || page.element.inert || play) return;
      page.go(view, 'light');
    } catch { fallback(choice); return; }
    finally { going = false; }
    for (const each of soon) void bring(each).catch(() => {});
  }

  const arrows = (event: KeyboardEvent) => { if (page!.element.querySelector('[data-key=last]')) walkKeys?.(event); };
  page = await openPage(host.king ? ownKing() : hub, { name: host.king ? panelText.yourKing : 'Your next match', from: host.from, ...host.king, layers: host.layers, closed: () => { document.removeEventListener('keydown', arrows); if (play) host.start(); else if (missing) host.plain?.(missing); else host.closed(); } });
  if (host.king?.signal.aborted) page?.close(); else host.king?.signal.addEventListener('abort', () => page?.close(), { once: true });
  // A press beside the keys leaves the focus on the page behind, so the arrows are heard everywhere.
  if (page) document.addEventListener('keydown', arrows);
  return !!page;
}
const eachTurn = 'Each turn';
