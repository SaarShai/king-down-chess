import type { PlayerRecord } from '../../../match/protocol';
import type { SignInHost } from '../../people/screens/sign-in';
import type { Settings } from '../menus';
import type { Layers, Page, View } from '../page/frame';
import type { Account } from './settings-page';
import type { Player } from './player-page';
import type { Cover, PastHost } from '../shelf/past-page';
import { homeStands, night, phoneHall } from './asked';
import { text } from '../texts';

/** The rooms beside the hall that open over it and leave the address alone: Settings, and Sign in behind it or on its own. Every way in gives false when the painted page cannot stand; the caller then opens the sheet of today. */
export interface RoomsOf {
  layers: Layers; settings(): Settings; account(): Account;
  /** The service of the sign-in. Undefined: the player is signed in already. */
  host(): Promise<Pick<SignInHost, 'start' | 'ways'> | undefined>;
  /** The email code has the sheet of today, and so has a door whose picture does not come. */
  plainSignIn(email: boolean): void; signedIn(): void; left(): void;
  player(): Omit<Player, 'past' | 'numbers' | 'sheet'>; past: PastHost; /** The account in the sheet of today. */ plainAccount(): void;
}
export function rooms(own: RoomsOf) {
  let page: Page | undefined, shelf: { leaf(): number } | undefined, busy = false, refresh: (() => void) | undefined;
  const closed = () => { page = refresh = undefined; own.left(); };
  /** What comes next may open when this page and its place in the history are gone. */
  const after = (next: () => void) => { const open = page; if (!open) { next(); return; } own.layers.close().then(() => requestAnimationFrame(function wait() { if (open.element.isConnected) requestAnimationFrame(wait); else next(); })); open.close(); };
  const door = async () => {
    const [{ askDoor, doorPage }] = await Promise.all([import('../../people/screens/hall-door'), import('../page/letters').then(({ ready }) => ready())]), ask = () => askDoor(own.host), asked = await ask(); if (asked === 'in') return undefined;
    return doorPage(asked, { ask, email: () => after(() => own.plainSignIn(true)), done: () => { after(() => {}); own.signedIn(); } });
  };
  /** One step further from the open page. */
  const step = async (made: () => Promise<{ first(): View; open(page: Page): void }>, fault: () => void): Promise<void> => {
    const from = page; if (busy || !from) return; busy = true;
    try { const [next, { bring }] = await Promise.all([made(), import('../page/frame')]), first = next.first(); await bring(first); if (from !== page) return; next.open(from); from.go(first); }
    catch { if (from === page) fault(); } finally { busy = false; }
  };
  /** Privacy, Terms, Support and Credits: one step further, in the letters of the game. When the page does not come, the browser opens it as before. */
  const words = (href: string) => void step(async () => { const { bringText, textPage } = await import('./text-page'); return textPage(await bringText(href), name => words(href.replace(/[\w-]+\.html.*$/, `${name}.html`))); }, () => { location.href = href; });
  const mine = (): Player => ({ ...own.player(), past: () => { void made.past(); }, numbers: () => { void made.numbers(); }, sheet: () => after(own.plainAccount) });
  const pastShelf = async (leaf = 0) => { const { pastPage } = await import('../shelf/past-page'); return shelf = pastPage(own.past, leaf); };
  const made = {
    /** A player signed in or out, or the account has answered. */
    refresh: () => refresh?.(), get open() { return !!page; }, after,
    /** `over`: a match that stands below it. Then it shows only the settings. */
    async settings(source: HTMLElement, over?: HTMLElement): Promise<boolean> {
      if (!homeStands()) return false; if (busy || page) return true; busy = true;
      try {
        const [{ openPage }, { settingsPage }] = await Promise.all([import('../page/frame'), import('./settings-page'), import('../page/letters').then(({ ready }) => ready())]);
        const made = settingsPage(own.settings, over ? () => undefined : own.account, words); page = await openPage(made.first(), { name: text.settings, from: source, ...over && { under: over }, layers: own.layers, closed });
        if (page) { made.open(page); refresh = made.refresh; } return !!page;
      } catch { return false; } finally { busy = false; }
    },
    /** The player's own page, one step behind Settings. */
    async player(): Promise<void> {
      if (phoneHall() && own.player().account?.leaving) { after(own.plainAccount); return; }
      await step(async () => (await import('./player-page')).playerPage(mine()), () => after(own.plainAccount));
    },
    /** The shelf with the past matches: a step behind the player's own page. */
    past: () => step(pastShelf, () => {}),
    /** The player's matches in numbers: the other step behind his own page. */
    numbers: () => step(async () => { const { numbersPage, ownNumbers } = await import('../shelf/numbers-page'); return numbersPage({ numbers: ownNumbers, play: own.past.play }); }, () => {}),
    /** Home after a match that earned a badge: its statue lands on the shelf, once. `won`: the badges of the match against a person that has just ended. */
    async arrive(won: PlayerRecord['badges'] = []): Promise<void> {
      if (busy || page || !homeStands()) { night(false); return; } busy = true;
      try {
        const { keptMatches, meetBadge, statues } = await import('../shelf/matches'), fresh = statues(keptMatches(), won); if (!fresh.length) return;
        const [{ openPage }, { arrivalPage }] = await Promise.all([import('../page/frame'), import('../shelf/arrival-page')]), made = arrivalPage(fresh, badge => meetBadge(badge));
        if (document.body.dataset.page !== 'home') return; page = await openPage(made.first(), { name: 'Badges', layers: own.layers, closed }); if (page) made.open(page);
      } catch { /* The statue stands on the shelf all the same. */ } finally { busy = false; if (!page) night(false); }
    },
    /** Home from a past match: the shelf is there again, on the same leaf, before the dark that lies over the hall goes away. Settings and the player's page lie behind it as before, so Back takes the same steps. */
    async backToShelf(source: HTMLElement | null, cover?: Cover): Promise<void> {
      if (busy || page) { cover?.close(); return; } busy = true;
      try {
        const [{ openPage, bring }, { settingsPage }, { playerPage }, last] = await Promise.all([import('../page/frame'), import('./settings-page'), import('./player-page'), pastShelf(shelf?.leaf())]), root = settingsPage(own.settings, own.account, words);
        page = await openPage(root.first(), { name: text.settings, from: source, layers: own.layers, closed });
        if (page) {
          root.open(page); refresh = root.refresh; const here = page;
          for (const next of [playerPage(mine()), last]) {
            const view = next.first(), title = view.words?.find(({ as }) => as === 'h1')?.text; await bring(view); here.go(view, 'cut');
            for (let n = 0; n < 60 && here.element.querySelector('h1')?.textContent !== title; n++) await new Promise(done => requestAnimationFrame(done)); next.open(here);
          }
          await Promise.all(page.element.getAnimations().map(({ finished }) => finished)).catch(() => {}); }
      } catch { /* Home stands there. */ } finally { busy = false; cover?.close(); }
    },
    /** From the hall it is a page of its own, and from Settings one step further: Back goes to Settings. */
    async signIn(source: HTMLElement): Promise<void> {
      if (busy) return; if (phoneHall()) { after(() => own.plainSignIn(false)); return; } busy = true; const from = page; source.setAttribute('aria-busy', 'true');
      try {
        const made = await door(); if (!made) { own.signedIn(); return; } if (from && from !== page) return;
        if (from) { made.open(from); from.go(made.first()); return; }
        const { openPage } = await import('../page/frame'); page = await openPage(made.first(), { name: text.signIn, from: source, layers: own.layers, closed }); if (page) made.open(page); else own.plainSignIn(false);
      } catch { if (from === page) after(() => own.plainSignIn(false)); } finally { busy = false; source.removeAttribute('aria-busy'); }
    },
  };
  return made;
}
