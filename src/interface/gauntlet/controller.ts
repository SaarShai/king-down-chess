/**
 * The Solo Gauntlet on the game page. main.ts loads this module only for a `?daily=`, `?gauntlet=` or
 * `?gauntletTest=1` link, so the default page has no Gauntlet code, node or storage key.
 *
 * The controller owns the run (`kingdown.gauntlet.run.v1`) and the five screens. The game page owns the
 * board: `host.play` opens a battle on it, `moved` reports each move, `ended` reports the end of a battle,
 * and `leave` reports that the person left the game screen. A battle never writes `kingdown.save`.
 */
import { battleSalt, type BossPolicy } from '../../ai/bot-policy';
import type { Game } from '../../game';
import type { DraftTurn } from '../play/turn';
import { LETTERS, colorOf } from '../../rules/engine';
import {
  applyDraft, buildBattleGame, createDailyRun, createPracticeRun, loadRun, newPracticeSeed, openDaily, STARTER_ARMIES,
  parseGauntletRoute, pickStarter, readStats, recordFinish, recordProgress, resolveBattle, restoreBattleGame, saveRun,
  saveStats, startersOf, toShareSummary, type GauntletMode, type GauntletRoute, type GauntletRunState, type SkillName,
} from '../../gauntlet';
import { renderBossIntro } from './boss-intro';
import { renderChronicle } from './chronicle';
import { renderDraftSheet } from './draft-sheet';
import { renderHud } from './hud';
import { renderGauntletShareCard, shareGauntletResult, type GauntletShareCard } from './share';
import { renderStartSheet, type RestartConfirmation } from './start-sheet';
import { bossPortrait, kingName, ownerWords, type GauntletView, type ResumableGauntlet } from './view-types';
import { sound } from '../play/fx';

export type BattleOutcome = 'win' | 'loss' | 'draw';

/** What the opponent strip shows for a boss: its title, its tier and a portrait. */
export interface GauntletBoss { title: string; tier: string; portrait: string }

/** The game page side (main.ts). */
export interface GauntletHost {
  /** Open a battle on the game screen. `staged` are the saved staged steps (long algebraic). */
  play(battle: { game: Game; skill: SkillName; boss: GauntletBoss; staged: readonly string[]; policy: BossPolicy }): Promise<void>;
  /** Stop the battle in play: no more computer moves and no more input (the QA hook). */
  stop(): void;
  /** Go to Home. The game page then calls `leave` when a battle was open. */
  home(): void;
  announce(message: string): void;
}

/** The calls of the game page into the run. */
export interface GauntletRun {
  moved(game: Game, draft: DraftTurn): void;
  ended(outcome: BattleOutcome): void;
  leave(): void;
}

/** The QA hook of `?gauntletTest=1`, in the dev server and a test-pages build only (`__KINGDOWN_TEST_HOOKS__`). */
export interface GauntletTestHook {
  finishBattle(outcome: BattleOutcome): boolean;
  state(): GauntletRunState | null;
}
declare global { interface Window { __kdGauntletTest?: GauntletTestHook } }
/** False in a production build: there `?gauntletTest=1` gives no hook, so no console call can end a battle. */
declare const __KINGDOWN_TEST_HOOKS__: boolean;

/** The Gauntlet values of a link. The page link keeps them while the run is open, so a reload resumes. */
const LINK_KEYS = ['daily', 'gauntlet', 'gauntletTest'];
/** The pause between the end of a battle and the next screen, so the board shows the result first. */
const END_PAUSE_MS = 900;

/** Player turns and captures of a battle, for the run totals. */
export function battleCounts(game: Pick<Game, 'history'>): { turns: number; captures: number } {
  let turns = 0, captures = 0;
  game.history.forEach(({ pos, move }, i) => {
    if (pos.turn !== 0) return;
    if (i === 0 || game.history[i - 1].pos.turn !== 0) turns++;
    captures += move.captures.filter(square => pos.board[square] && colorOf(pos.board[square]) !== 0).length;
  });
  return { turns, captures };
}

function resumableRun(mode: GauntletMode): GauntletRunState | null {
  const saved = loadRun(mode);
  return saved?.status === 'playing' || saved?.status === 'drafting' ? saved : null;
}

function resumeDetails(saved: GauntletRunState): ResumableGauntlet {
  const army = STARTER_ARMIES.find(starter => starter.back === saved.playerBack);
  return { battleIndex: saved.battleIndex, warbandName: army?.title ?? `${kingName(saved.playerKing)} warband` };
}

/** Local preview run metadata for Home. Pass 'daily' for the saved Daily Gauntlet slot. */
export function hasResumableGauntlet(mode: GauntletMode = 'practice'): ResumableGauntlet | null {
  const saved = resumableRun(mode);
  return saved ? resumeDetails(saved) : null;
}

/**
 * What the link opens: a Daily (see `openDaily`) or Practice. The link then names the run's day (`daily=<date>`),
 * so a reload after 00:00 UTC resumes the same run. An old day with no saved run opens Practice.
 */
function openRoute(parsed: GauntletRoute, search: string, now: Date) {
  if (parsed.mode === 'daily' && parsed.dateKey) {
    const bare = new URLSearchParams(search).get('daily') !== parsed.dateKey;
    const daily = openDaily(parsed.dateKey, bare, now, loadRun('daily'), readStats());
    if (daily) return { route: { ...parsed, dateKey: daily.dateKey }, saved: daily.saved, canBegin: daily.canBegin, replacement: null };
  }
  const route: GauntletRoute = parsed.mode === 'daily' ? { mode: 'practice', dateKey: null, seed: null, test: parsed.test } : parsed;
  const replacement = resumableRun('practice');
  const saved = route.seed === null || route.seed === replacement?.seed ? replacement : null;
  return { route: { ...route, seed: route.seed ?? saved?.seed ?? newPracticeSeed() }, saved, canBegin: true, replacement };
}

/** The link names the run: `daily=<date>`, or `gauntlet=1` for Practice. */
function pinLink(route: GauntletRoute) {
  const url = new URL(location.href);
  if (route.mode === 'daily') url.searchParams.set('daily', route.dateKey!);
  else if (url.searchParams.has('daily')) { url.searchParams.delete('daily'); url.searchParams.set('gauntlet', '1'); }
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

export function mountGauntlet(host: GauntletHost, search: string = location.search, now: Date = new Date()): GauntletRun | null {
  const parsed = parseGauntletRoute(search, now);
  if (!parsed) return null;
  const { route, saved, canBegin, replacement } = openRoute(parsed, search, now);
  pinLink(route);
  let run: GauntletRunState | null = null, closed = false, battle = 0, latest: Game | null = null;
  let hud: GauntletView<GauntletRunState> | null = null, sheet: { dispose(): void } | null = null, pause: ReturnType<typeof setTimeout> | undefined;

  const keep = (next: GauntletRunState) => { run = next; saveRun(next); hud?.update(next); };
  const show = <M>(view: GauntletView<M>) => { sheet?.dispose(); sheet = view; document.body.append(view.element); view.focus(); };
  const closeSheet = () => { sheet?.dispose(); sheet = null; };
  const on = () => {
    document.documentElement.dataset.gauntlet = 'on';
    hud ??= renderHud(run!, { onLeave: exit });
    if (!hud.element.isConnected) document.body.append(hud.element);
    hud.update(run!);
  };
  /** Close the run and keep the Home entry available while a Practice run can resume. */
  function cleanup() {
    if (closed) return;
    closed = true; battle++; clearTimeout(pause);
    closeSheet(); hud?.dispose(); hud = null;
    delete document.documentElement.dataset.gauntlet;
    if (window.__kdGauntletTest) delete window.__kdGauntletTest;
    const url = new URL(location.href);
    for (const key of LINK_KEYS) url.searchParams.delete(key);
    if (route.mode === 'practice' && hasResumableGauntlet()) url.searchParams.set('gauntlet', '1');
    history.replaceState(history.state, '', url);
  }
  function exit() { cleanup(); host.home(); }

  /**
   * The Start folio: the warbands of this run, and Resume Run when a saved run is open. Begin starts the run
   * that the folio shows (the same day, or the same Practice seed). A Daily with a saved run or a result of
   * the day has no Begin, so the hearts never come back.
   */
  function startFolio() {
    if (saved && (saved.status === 'won' || saved.status === 'lost')) { run = saved; chronicle(); return; }
    const base = saved ?? (route.mode === 'daily' ? createDailyRun(route.dateKey!) : createPracticeRun(route.seed!));
    const opener = document.activeElement as HTMLElement | null;
    const begin = (index: number, approved?: GauntletRunState): RestartConfirmation | void => {
      if (closed || !canBegin) return;
      if (base.mode === 'practice') {
        const current = resumableRun('practice');
        // The saved slot may have changed in another tab while the confirmation was open.
        if (current && JSON.stringify(current) !== JSON.stringify(approved)) {
          return { ...resumeDetails(current), confirm: () => begin(index, current) };
        }
      }
      const fresh = base.mode === 'daily' ? createDailyRun(base.dateKey!) : createPracticeRun(base.seed);
      keep(pickStarter(fresh, index));
      on();
      intro(false);
    };
    show(renderStartSheet({
      mode: base.mode, dateKey: base.dateKey, dailyNumber: base.dailyNumber, seed: base.seed,
      battles: base.battles, starters: startersOf(base), resumable: !!saved, canBegin, canRestart: !!replacement,
      nextBattleIndex: saved ? saved.battleIndex + Number(saved.status === 'drafting') : 0,
    }, {
      onBegin: begin,
      onResume: () => { run = saved; on(); resume(); },
      onBack: () => {
        exit();
        // WebKit releases the modal's focus isolation after the dismissal event.
        requestAnimationFrame(() => {
          const target = opener?.isConnected && opener !== document.body ? opener
            : document.querySelector<HTMLElement>('.home-gauntlet-btn:not([hidden])')
              ?? document.querySelector<HTMLElement>('.home-logo');
          target?.focus({ preventScroll: true });
        });
      },
    }));
  }

  function resume() {
    if (!run) return;
    if (run.status === 'drafting') { draft(); return; }
    const restored = restoreBattleGame(run);
    if (!restored) { intro(false); return; }
    // The saved moves end the battle (a reload or Home during the result animation): the run takes the result now.
    if (restored.outcome) { latest = restored.game; resolve(restored.outcome, 0); return; }
    void fight(restored.game, restored.staged);
  }

  /** The Boss Dossier before each battle (and before a retry). Fight opens the battle. */
  function intro(retry: boolean) {
    if (!run || run.status !== 'playing') return;
    const spec = run.battles[run.battleIndex];
    sound('bossIntro');
    show(renderBossIntro({ battle: spec, hearts: run.hearts, maxHearts: run.maxHearts, retry }, {
      onFight: () => { closeSheet(); void fight(buildBattleGame(run!).game, []); },
    }));
  }

  async function fight(game: Game, staged: readonly string[]) {
    if (!run || closed) return;
    const spec = run.battles[run.battleIndex];
    battle++; latest = game;
    closeSheet(); on();
    const policy = { archetype: spec.archetype, salt: battleSalt(run.mode, run.seed, run.battleIndex), king: spec.bossKing?.king };
    await host.play({ game, skill: spec.skill, staged, policy, boss: { title: ownerWords(spec.title), tier: spec.tierLabel, portrait: bossPortrait(spec.index) } });
  }

  /** The battle ends: the run takes the result, then the draft, the next try or the Chronicle opens. */
  function resolve(outcome: BattleOutcome, wait: number) {
    if (!run || run.status !== 'playing' || closed) return false;
    const own = ++battle, { turns, captures } = latest ? battleCounts(latest) : { turns: 0, captures: 0 };
    const after = resolveBattle(run, outcome, turns, captures);
    keep(after);
    if (outcome === 'win') sound('bossDefeat');
    host.announce(outcome === 'win' ? 'Battle won.' : after.status === 'lost' ? 'The run ends.' : 'One heart lost. Try again.');
    const next = () => {
      if (own !== battle || closed || !run) return;
      if (run.status === 'drafting') draft();
      else if (run.status === 'playing') intro(true);
      else chronicle();
    };
    clearTimeout(pause);
    if (wait) pause = setTimeout(next, wait); else next();
    return true;
  }

  /** The 3-card Spoils Draft after battles 1 to 4. */
  function draft() {
    if (!run?.pendingDraft) return;
    on();
    show(renderDraftSheet({ battleIndex: run.battleIndex, options: run.pendingDraft, playerBack: run.playerBack, playerKing: run.playerKing, playerHand: run.playerHand }, {
      onChoose: id => { keep(applyDraft(run!, id)); intro(false); },
    }));
  }

  /** The Chronicle at the end of a run. The stats count a Daily day once; the run stays saved for a reload. */
  function chronicle() {
    if (!run || (run.status !== 'won' && run.status !== 'lost')) return;
    saveStats(recordFinish(readStats(), run));
    const summary = toShareSummary(run, readStats());
    // The share card names the star piece by its letter.
    const shared = { ...summary, starPiece: summary.starPiece ? LETTERS[summary.starPiece] : null };
    on();
    // The card draws when the Chronicle opens, so the share stays inside the tap.
    const card: Promise<GauntletShareCard> = renderGauntletShareCard(shared);
    const practice = new URL(location.href);
    for (const key of LINK_KEYS) practice.searchParams.delete(key);
    practice.searchParams.set('gauntlet', '1');
    practice.hash = '';
    show(renderChronicle({ summary }, {
      onShare: async () => {
        const done = await shareGauntletResult(shared, { ...defaultShareEnv(), card });
        if (done === 'failed') throw new Error('share failed');
        return done === 'cancelled' ? undefined : done;
      },
      onPractice: run.mode === 'daily' ? () => { cleanup(); location.assign(practice.href); } : undefined,
      onHome: exit,
    }));
  }

  if (__KINGDOWN_TEST_HOOKS__ && route.test) window.__kdGauntletTest = {
    finishBattle: outcome => { if (!run || run.status !== 'playing' || closed) return false; host.stop(); return resolve(outcome, 0); },
    state: () => run && structuredClone(run),
  };
  startFolio();

  return {
    moved(game, turn) {
      if (closed || !run || run.status !== 'playing') return;
      latest = game;
      keep(recordProgress(run, game.history.map(h => h.lan), turn.steps.map(step => game.context.toLan(step.before, step.move))));
    },
    ended(outcome) { resolve(outcome, END_PAUSE_MS); },
    leave: cleanup,
  };
}

/** The share sheet, the clipboard and a PNG download (share.ts reads the same parts by default). */
function defaultShareEnv() {
  const nav = globalThis.navigator;
  return {
    share: typeof nav?.share === 'function' ? (data: ShareData) => nav.share(data) : undefined,
    canShare: typeof nav?.canShare === 'function' ? (data: ShareData) => nav.canShare(data) : undefined,
  };
}
