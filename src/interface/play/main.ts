import '../ui/tokens.css';
import '../ui/components.css';
import './play.css';
import './shell.css';
import './sides.css';
import './menus.css';
import './reading-b.css';
import './table.css';
import './rivals.css';
import './oak/match.css';
import './first/battle.css';
import './oak/menus.css';
import './oak/tray.css';
import './oak/top.css';
import './oak/bottom.css';
import './oak/result.css';
import './oak/say.css';
import './oak/menu.css';
import './oak/clock.css';
import '../../render/papercraft/Preview.css';
import '../../render/papercraft/decree/reserve.css';
import { crownResult, quietResult, showMate, skipHold, prepareMate, behindPortrait, afterLayout, afterFall } from '../crown/ending';
import { flashCheck, survivors } from '../crown/check';
import { mark as tableMark } from './insignia';
import { kingPortrait } from './king-portrait';
import { openRecording, recording } from './match-replay';
import { liftCard } from './card-lift';
import { drawPile, folds, openPile } from './pile';
import { matchScroll, said, type ScrollTurn } from './scroll';
import { readTask, taskPaper, type Task } from './task';
import { moveWords } from './move-words';
import { crownDown } from '../motion/crown';
import { lookChange } from '../motion/look';
import { watchMatch } from '../motion/match';
import { meeting, type Meeting } from '../motion/meet';
import { off, pixel } from '../motion/play';
import { POSE, TIMES } from '../motion/times';
import { facing, GLANCE, opens, seenBefore } from '../motion/versus';
import { watchPieceHold } from './piece-hold';
import { placePaperGrid } from './board-cursor';
import { turnPage, turnRows } from './turn-page';
import { dragPreview } from './drag-preview';
import { boardPress } from './board-press';
import { pointRule, type PointRule } from './point-rule';
import { bindNameSquares, namesControl, pieceLabels } from './piece-names';
import { showGuides, turnGuides, type Guides } from './turn-guides';
import { markWarning, turnWarning, warnsHere, type Warning } from './warn';
import { foot, matchRule, say, whyMove } from './say';
import { calmTurn, clipSign, fitWords } from './speech';
import { clipWindow, filmFits } from './clip-window';
import { beastCount, lenderLine, lenderOf } from './turn-signs';
import { reachMarks } from './attacks';
import { boardGuide } from './board-guide';
import type { PaperFlapKind, PaperSkinHandle } from './paper-skin';
import { historyGroups, moveTranscript, newLine } from './history';
import { resultReason, type ResultReason } from './result-reason';
import { summaryOfGame } from './result-share';
import { pictureButton } from '../crown/share';
import { copyText } from '../../clipboard';
import { mountShell, type Route } from './shell';
import { freshPage, loadPage, pageFailed, pageWait } from './page-wait';
import { quietCount, repeatLine } from './quiet-count';
import { guidePage, closeGuidePanel, warmGuide } from './guide-host';
import { button, closeX, confirmDialog, errorState, liveRegion, setButtonState, targetChoice } from '../ui/kit.js';
import { turnControls } from '../ui/turn-controls';
import type { Board, Move, Pace, Position } from '../board-api';
import { hitTwice, type PreparePieceDrag } from '../../render/tap';
import { earlyPress } from './early-press';
import { Game, Engine } from '../../game';
import { inApp } from '../../platform';
import { gameJSON, readSave } from '../../screen/save';
import type { SkillName } from '../../ai/skill';
import { legalBotMove, type BossPolicy } from '../../ai/bot-policy';
import { gameBotOptions } from './bot-match';
import { beginBot } from './bot-switch';
import { botPaceMs, PACE_KEY, paceWaitMs, thinkPauseOn } from '../../ai/pace';
import { learningEntry, firstMinute, newPieces, stepLine, subjectKey, type LearnSubject } from './learning';
import { createGameHelp } from './help/panel';
import { blockedReason, refusalReason, shutIn, unsafeTarget, type Refusal } from './help/reasons';
import { markHintSeen, readHints } from './hints';
import { refusalForTap } from './refusals';
import { lastReplySteps, replayController, undoReplayState, type ReplayStep } from './replay';
import { S, K, M, G, LETTERS, PLAIN_KINGS, colorOf, isMarkTag, findKing, parseSq, piece, sqName, typeOf, TAG_POWER, type Color, type PowerTag, type Rules, type Status } from '../../rules/engine';
import { FIRST_DEAL } from '../../first-deal';
import { toFen } from '../../rules/setup';
import { RELEASED_CARDS } from '../../content/cards';
import { POWER_NAME, POWER_TAG, cardName, coinState, usesAllowed } from '../../powers-ui';
import { cardPicture } from './card-picture';
import { powerMark } from './power-mark';
import { DraftTurn, isDirect, armKey } from './turn';
import { taskLine, whereLine } from './spoken';
import { Arrangement, ARRANGE_KEY } from './arrange';
import { PLAIN, type PlainMarks } from '../../render/plain-marks';
import { afterStrikeFrame } from '../../render/papercraft/vfx/FirstFrame';
import { boardFitOf } from '../../render/papercraft/BoardFit';
import { actorMarks, inShelter, kingSquare, mergeMarks, previewMarks, resultMarks, stateMarks, type MarkAction } from './marks';
import { castOf, decreeOf, showReserve } from './cast';
import { drama } from './drama';
import { rivalCard } from './rival';
import { cardUsed, handShifts } from './rival/hand';
import { FIRST_BATTLE, BATTLE_LEVEL, battleAt, battleDraft, type Battle } from './first/battle';
import { battleAgain, crownTurn, isBattle, levelIn, playOpens } from './first/path';
import { crownOffer } from './yield';
import { passOn } from './muster/press';
import { armedCost, costTag, targetCue, cardCondition, cardLine, chainPrompt, pieces, powerLines,  stagedSlip, text, sentence, draftSentences, squareLabel, effectEndLines, stateDescriptions, routeLine, versusLine, kingLabel, kingWords, theirWords, rematchLine, resultSheet, resultText, crownLine } from './texts';
import { readingText, checkLines, mercyOpen, armedStep, cancelLine, freeLine, opponentLines, choiceLabel, choicePrompt, spentName, readingBText, arrangeText, panelText } from './texts';
import { armCard, calm, cardFly, disarm, screenChange, setInterfaceMotion, sheetMotion, trackCard, time } from './motion';
import { at, burst, castIn, closeIn, ease, edgeLight, hold, later, onFrame, pulse, reducedMotion, seal, SEAL_MS, setFxMotion, setVibration as setFxVibration, setPauseHook, shake, sound as cue, Spring, startFx, streak, strike, tween, type Effect } from './fx';
import { gameLayout, panelBox, type Form } from './layout';
import { fitReader, narratorView, readerNodes, readerView, resetFit, sentences, type ReaderModel } from './reader';
import { answerOffer, beforeNewGame, onlineFailedLine, GAME_KEY, gameKeyOf, gameType, keepCopy, keptOffer, LEVEL_KEY, levelOf, storedLevel, readStored, SaveWriter, SKILLS, snapshot, gameFacts, savedPlayTime, storeChoice as store, storedChoice as stored, storedGameType, dangerMarks, storeDangerMarks, storedVibration, storeVibration, storedBoardStyle, storeBoardStyle, type BoardStyle, type GameType as Setup, type KeptOffer, type Level } from './saved';
import { arrowStep, fileLabelRow, firstSquare, rankLabelColumn, sideText, SIDE_KEY, squareAt, type SideChoice } from './sides';
import { movesPlayed } from './move-count';
import { countGame, countOffer, loadProgress, matchNews, metPowers, newArmyIsNews, newsTold, notePlayed, noteSecondTry, noteSetup, offeredLevel, resultOffer, secondTry, type News } from './progress';
import { SEAL_COUNT, sealsEarned } from './seals';
import { openingAtPlay, storageBlocked } from './first/visit';
import { boardOverride, changeDraft, createDraft, customSetupEnabled, firstArmy, hasWebGL2, mvpOptions, mvpPanel, OPTIONS_KEY, PANEL_KEY, readPanel, readOptions, quickDraft, rulesFor, rulesOn, shownBoardStyle, startOf, whatIfEnabled, type Choices, type NewGameDraft } from './new-game';
import { newsLine, nextStep } from './rival/draft';
import { dealAgain, wonAtOnce } from '../../match/first-turn';
import { botArt, crownArt, pieceArt, pixelArt, setPixelArt } from './piece-art';
import { boardPicker } from './board-style';
import { mercyCheck, mercyLimit } from './power-refusal';
import { replyEffect, replyCheck, rivalTurn, hasPowerReply } from './reply-effect';
import { controlReason, enemyRule, mercyMate } from './rule-reasons';
import { playScreen, showFilm, statusParts, type Art, dailyOpened } from './home';
import { openGate } from './title/gate';
import { handOffPlay } from './title/opening';
import { clearResult, markedResult, markResult } from './result-mark';
import { countRival, rivalEnding, rivalScore } from './rivals';
import { newGamePanel } from './setup-table';
import { atZero } from './time-up';
import { lastSeconds } from './board-edge';
import { SoloClock, clockFace, clockWords, incrementFlash, newClock, type SoloClockState } from './solo-clock';
import { boardTime } from './board-time';
import { dismissSheet, gameMenu, settingsSheet, swipeSheet, type Settings } from './menus';
import { clearTry, parseTryPiece } from '../finish/route';
import { afterSheets, SHEETS, STAYS } from './link-hold';
import { createTryPieceDraft, isTryScene, signatureDone, tryDraftFromSearch, tryGame, type TryPieceDraft, type TrySpotlight } from './try-piece';
import { createCoachHost, whatIfLine, type CoachHost } from './what-if';
import type { CostlyTurn } from './turning-point';
import { figureOf } from '../../account/profile';
import { AUTH_KEY, SEAT_STORE, SIGN_IN_FLOW_KEY, hasSignInCallback } from '../../account/session';
import { computerPortrait, profilePortrait } from '../people/host/portrait';
import type { OnlineHost } from '../people/host/index';
import { ObsoleteAction } from '../people/server';
import type { PeopleState } from '../people/controller';
import { lastTurnOf } from '../people/replica';
import { seatKingUnsaved } from '../people/seat-king';
import { closedGameLine, homeInvite, personGame, personTurn, personWords, setupWaits, timeUpLine } from '../people/host/games';
import { timeLeft, urgent } from '../people/words';
import { runPoll } from '../../plugin/poll';
import { waitingActions } from '../people/screens/waiting';
import { figureText, guestText, landingText, leavingText, passingNote, personText, signInText } from '../people/screens/copy';
import { chooseFigure } from '../people/screens/figure';
import { challengeOffered, claimLine, guestRecovery, safetyShown, safetyTarget, closedKeepLines, closeKeepLine, keepLineShown, personCardPlates, type ClaimOutcome } from '../people/guest';
import { sendPersonLink } from '../people/screens/person';
import { pageBeacon } from '../../diagnostics/funnel';
import { blockedPlayers, deleteAccount, playerOptions, playerSafety } from '../people/screens/safety';
import { peopleSheet, type PeopleSheet } from '../people/screens/sheet';
import { nameSheet, signInSheet } from '../people/screens/sign-in';
import { arenaAudio } from './arena-audio';
import { prepareSharedAudioContext, unlockSharedAudioContext } from '../../render/audio-context';
import { boardCodeIn, boardCodeSettled, orLater } from './board-first';


const root = document.querySelector<HTMLElement>('#app')!;
let homeView: ReturnType<typeof playScreen> | undefined;
const live = liveRegion(); document.body.append(live.element);
let announcement = 0;
const engine = new Engine({ waitReady: true, workClock: true });
interface Resource { subject: LearnSubject; hint?: string; side: Color; key: PowerTag | 'mirrorb' | null; name: string; short: string; card: number | null; control: HTMLButtonElement; cancel?: HTMLButtonElement }
// The game type and options of the next game (owner playtest section 2). 'kingdown.setup' held 'cards' for powers and cards before the four types.
let setup: Setup = storedGameType();
let options = mvpOptions(readOptions((() => { try { return JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null'); } catch { return null; } })())), resources: Resource[] = [], shown: Resource | null = null;
let pieceView = stored('kingdown.piece-view', ['figures', 'symbols']);
// The next game's side choice, and the side of the live game (launch decision 10). The computer plays the other side.
// New Game has no side choice: a new game plays Light. A rematch changes sides (start).
let sideChoice: SideChoice = 'light', player: Color = 0;
const cpu = () => (player ^ 1) as Color;
const fresh = () => firstMinute(draft, player);
/** A page fault with one safe next step (launch decision 12): the art, or the computer's move. */
let fault: 'art' | 'computer' | null = null;
// Sound, coordinates, level and pace use the shared save fields.
const first = readStored(), kept = first.settings;
let level: Level = storedLevel() || (first.save || kept.skill !== undefined ? levelOf(kept.skill) : 'casual');
let motion: Pace = kept.pace === 'normal' || kept.pace === 'fast' || kept.pace === 'off' ? kept.pace : matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal';
let coords = typeof kept.coords === 'boolean' ? kept.coords : true, sound = typeof kept.sound === 'boolean' ? kept.sound : true;
const arena = arenaAudio(sound, () => game);
let vibration = storedVibration();
let thinkPause = stored(PACE_KEY, ['off', 'on']) === 'on';
let paperSkinHandle: PaperSkinHandle | null = null;
let paperSkinSound = sound;
let paperSkinReduced = motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const paperSkin: PaperSkinHandle = {
  setSound(on) { paperSkinSound = on; paperSkinHandle?.setSound(on); },
  setReducedMotion(on) { paperSkinReduced = on; paperSkinHandle?.setReducedMotion(on); },
  playFlap(kind: PaperFlapKind, id?: string) { paperSkinHandle?.playFlap(kind, id); },
  get active() { return paperSkinHandle?.active ?? false; },
  dispose() { paperSkinHandle?.dispose(); paperSkinHandle = null; },
};
// The board style: Pixel, or the one that ?board= names for our tests. next.html sets
// data-skin before the first paint with the same rule and hides the page (data-skin-pending) until the skin styles load.
const PAPER_FAILED_KEY = 'kingdown.paper-failed';
const paperFailed = () => { try { return sessionStorage.getItem(PAPER_FAILED_KEY) === '1'; } catch { return false; } };
const boardFit = boardFitOf();
let boardStyle = shownBoardStyle(location.search, storedBoardStyle(), hasWebGL2() && !paperFailed());
let paperLoad = 0;
/** The interface of the Pixel look (src/interface/pixel). Without its files the paper page stays. */
let pixelGui: typeof import('../pixel') | undefined;
const loadPixelGui = () => import('../pixel').then(code => code.ready().then(() => { pixelGui = code; })).catch(() => {});
function wearPixel(own: number): Promise<void> | undefined {
  const wear = () => { if (own === paperLoad) pixelGui?.wear(boardStyle === 'pixel'); };
  if (pixelGui || boardStyle !== 'pixel') { wear(); return; }
  return loadPixelGui().then(wear);
}
const skinReady = () => { delete document.documentElement.dataset.skinPending; };
function setPageSkin(paper: boolean) {
  const root = document.documentElement;
  if (paper) root.dataset.skin = 'paper'; else delete root.dataset.skin;
  const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (theme) theme.content = '#071c22';
}
function applyBoardStyle() {
  const own = ++paperLoad, paper = boardStyle !== 'classic'; // the pixel board keeps the paper skin round it
  setPixelArt(boardStyle === 'pixel');
  document.documentElement.dataset.boardStyle = boardStyle;
  setPageSkin(paper);
  const gui = wearPixel(own);
  if (!paper) { paperSkin.dispose(); skinReady(); return; }
  if (paperSkinHandle) { if (gui) void gui.then(skinReady); else skinReady(); return; }
  void Promise.all([import('./paper-skin'), gui]).then(([{ initPaperSkin }]) => {
    if (own !== paperLoad || boardStyle === 'classic') return;
    paperSkinHandle = initPaperSkin({ enabled: true, sound: paperSkinSound, reducedMotion: paperSkinReduced });
  }).catch(() => {
    if (own === paperLoad) setPageSkin(false);
  }).finally(() => { if (own === paperLoad) skinReady(); });
}
applyBoardStyle();
/** A failed papercraft renderer switches the page and this session to Painted. A pixel board without its files switches this page only: the next load tries it again. */
function boardEngineFailed(failed: BoardStyle) {
  if (failed === 'paper') { try { sessionStorage.setItem(PAPER_FAILED_KEY, '1'); } catch { /* private mode */ } }
  if (boardStyle !== failed) return;
  boardStyle = 'classic'; applyBoardStyle();
  // The figures beside the board become painted too.
  for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/ui/pixel/"]')) { image.style.visibility = ''; image.src = image.getAttribute('src')!.replace('/pixel/', '/pieces/'); }
}
function rememberBoardStyle(style: BoardStyle) {
  storeBoardStyle(style);
  if (boardOverride()) {
    const url = new URL(location.href);
    url.searchParams.delete('board'); url.searchParams.delete('figures');
    history.replaceState(history.state, '', url);
  }
}
function setBoardStyle(style: BoardStyle) {
  rememberBoardStyle(style);
  // An explicit Papercraft choice tries the paper board again after a failed context.
  if (style === 'paper') { try { sessionStorage.removeItem(PAPER_FAILED_KEY); } catch { /* private mode */ } }
  boardStyle = shownBoardStyle('', style, hasWebGL2());
  applyBoardStyle();
  warmStyle();
  if (codeLoad) { void warmStyleCode(); warmPixelSheet(); }
}
const styles = boardPicker(() => boardStyle, () => board, setBoardStyle, rememberBoardStyle, style => style === 'pixel' && !pixelGui ? loadPixelGui() : undefined, lookChange);
/** The still figures of a position load beside the board code, so that they do not queue behind it. The paper board asks for the same pictures in the same mode. */
const firstFigures = new Map<string, HTMLImageElement>();
function warmFigures(of: Game) {
  if (boardStyle !== 'paper' || pieceView === 'symbols') return;
  for (const code of new Set(of.pos.board)) {
    if (!code) continue;
    const src = art.rest!(code, of.context.rules.kings);
    if (firstFigures.has(src)) continue;
    const image = new Image(); image.crossOrigin = 'anonymous'; image.fetchPriority = 'high'; image.src = src;
    firstFigures.set(src, image);
  }
}
/** Ask the offline worker to keep the files of the shown style: Pixel installs with the page, an older worker asks for
 *  them, and Paper and Painted ask for their painted art. The offline worker keeps the files of its own build: after a release an open page knows only the old names. */
function warmStyle() {
  navigator.serviceWorker?.controller?.postMessage({ type: `kingdown-keep-${boardStyle}` });
}
/** A player of the Daily keeps it without a connection: the worker of a new release starts without its code. The board
 *  comes first. A worker that is being replaced gets no new file: `controllerchange` asks the next one. */
async function warmDaily() {
  if (!dailyOpened()) return;
  await boardCodeIn();
  if (boardAsked) await orLater(firstBoard);
  const workers = navigator.serviceWorker, own = await workers?.getRegistration();
  if (own && !own.installing && !own.waiting) workers.controller?.postMessage({ type: 'kingdown-keep-daily' });
}
/** The board code of the shown style beyond board-api: the papercraft board, and for Pixel its figures, in one trip, not
 *  one after another after the press. Without WebGL2 Pixel draws on its flat board. Its picture sheet comes after the code
 *  (warmPixelSheet): on a slow line it would share the line with the code, and the board shows stand-ins until it comes. */
function warmStyleCode(): Promise<typeof import('../../render/papercraft/PapercraftView') | undefined> {
  if (boardStyle === 'classic') { void import('../painted-board').catch(() => {}); return Promise.resolve(undefined); }
  const webgl2 = hasWebGL2();
  // Two separate imports: in one expression the build preloads the files of both.
  if (boardStyle === 'pixel' && webgl2) void import('../../render/papercraft/PixelFigures').catch(() => {});
  if (boardStyle === 'pixel' && !webgl2) void import('../../render/pixel/PixelBoard').catch(() => {});
  if (boardStyle === 'paper' && webgl2) void import('../../render/papercraft/small-figures').catch(() => {});
  return webgl2 ? import('../../render/papercraft/PapercraftView').catch(() => undefined) : Promise.resolve(undefined);
}
/** The picture sheet of the Pixel figures. A board asks for it itself when it mounts. */
function warmPixelSheet() {
  if (boardStyle === 'pixel') void import('../../render/pixel/PixelBoardSheet').then(m => m.loadPixelArt()).catch(() => {});
}
// The board code (the renderer and the sounds) loads when a game starts or continues, or in idle time after home
// shows (launch decision 45): home does not wait for it.
let paperCode: typeof import('../../render/papercraft/PapercraftView') | undefined;
let boardCode: typeof import('../board-api') | undefined, sfx: typeof import('../../render/sfx') | undefined, codeLoad: Promise<void> | undefined;
// Only Painted uses the stone board. Keep its preload in the same image mode as the board.
const SKIN = '/interface/stone-refined-light.webp';
let skinUrl = SKIN;
const firstArt = new Set<string>();
let skinLoad: HTMLImageElement | undefined;
// After a failed load the next try fetches the module files again first: WebKit keeps a failed module in its memory
// cache across a reload (the boot fault of next.html does the same).
let codeFailed = false;
const refetchCode = () => Promise.race([Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel=modulepreload]')].map(link => fetch(link.href, { cache: 'reload' }).catch(() => {}))), new Promise(done => setTimeout(done, 4000))]);
let soundBound = false, boardDrawn = false, armourWarmed = false, boardAsked = false;
// Pictures for later moments wait here until the first board stands.
let boardStands!: () => void;
const firstBoard = new Promise<void>(done => { boardStands = done; });
const warmArmourIdle = () => {
  if (armourWarmed || !sound || !sfx) return;
  armourWarmed = true;
  const run = () => { if (sound && sfx) sfx.preloadArmour(); };
  setTimeout(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 });
    else run();
  }, 4000);
};
const loadBoardCode = () => { if (boardStyle === 'classic' && !skinLoad) { skinLoad = new Image(); skinLoad.fetchPriority = 'high'; skinLoad.src = SKIN; } return codeLoad ??= (codeFailed ? refetchCode() : Promise.resolve())
  // The paper board's own code comes in the same trip. If it fails, the board falls back as before.
  .then(() => Promise.all([import('../board-api'), import('../../render/sfx'), warmStyleCode()]))
  .then(([b, s, paper]) => { boardCode = b; sfx = s; paperCode = paper || undefined; s.setSound(sound); paperSkin.setSound(s.isSoundEnabled()); if (!soundBound) { soundBound = true; s.onSoundChange(on => { paperSkin.setSound(on); arena.sound(on); }); } }, error => { codeLoad = undefined; codeFailed = true; throw error; }); };
// Sound unlocks synchronously inside the user gesture (even before sfx loads), and recovers after iOS Safari audio interruption.
// Defer bulk WAV preload until after the board draws its first frame so audio never blocks mobile first paint.
const unlock = () => { if (!sound) return; unlockSharedAudioContext(); arena.unlock(); if (sfx) sfx.unlockSound(boardDrawn); };
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown'] as const) document.addEventListener(ev, unlock, { capture: true, passive: true });
// `next` is the next game (its army, kings, cards and side, launch decision 26); `game` stays the live game, so
// Continue can open it when it could not save.
let next: NewGameDraft = createDraft({ setup, level, sideChoice, options }), game = next.game, draft = new DraftTurn(game), board: Board | undefined;
let arrangement: Arrangement | undefined, arrangementGame = '';
let trySpotlight: TrySpotlight | null = null, cheered: TrySpotlight | null = null;
// The choices from before a try link: a try scene plays its own, and the next full game takes these back.
let beforeTry: Choices | null = null;
/** The opening help of this match says that the army is new (progress.ts). */
let armyNews = false;
/** What this match has for the first time. Its first line says so, in place of the goal (progress.ts). */
let matchIsNew: News | undefined;
let playedOptions = options;
let gameLevel: Level = level, resigned: Color | null = null, liveGame = false;
let resultSeen = false, resultScore: ReturnType<typeof rivalScore>;
// The Solo Gauntlet loads for a Gauntlet link or a saved run. A battle in play writes its run, never the saved game.
let gauntletPolicy: BossPolicy | undefined;
let gauntletActive = false, gauntletSkill: SkillName | null = null, gauntletBoss: { title: string; tier: string; portrait: string } | null = null;
let gauntletRun: { moved(game: Game, draft: DraftTurn): void; ended(outcome: 'win' | 'loss' | 'draw'): void; leave(): void; turnDone?(game: Game): boolean;
  readonly fromResult?: boolean; readonly lead?: number;
  /** The way out of a puzzle, in the Menu. */ readonly exit?: { label: string; go(): void };
  /** The words of an exercise: its paper, and what to press now. */ task?(): Task | undefined;
  readonly sealCursor?: number; sealLine?(draft: DraftTurn, square: number | null): [string, string] | undefined } | null = null;
// The Daily Puzzles (a ?daily=1 or ?puzzles=1 link) use the Gauntlet seams; the narrator shows the puzzle's prompt.
let gauntletPrompt: string | null = null;
// Learn the pieces (a ?learn= link) uses the same seams; its hint marks squares and the card or power to press.
let puzzleHint: { squares: number[]; card?: string; power?: boolean } | null = null;
// A solved Daily Puzzle: the explanation under the solve line in the narrator, for the pause before the next puzzle.
let puzzleCheer = '', puzzleCardRule = '';
let gauntletKeep: { setup: Setup; level: Level } | null = null;
// Each Gauntlet battle or puzzle that opens, and each Leave, adds 1. A start that waits for the board code checks it,
// so a Leave (or a newer puzzle) in that wait never opens the old board as a normal game that writes kingdown.save.
let gauntletOpen = 0;
const saveBlocked = () => !onlineActive && !gauntletActive && writer.blocked;
const writer = new SaveWriter(line => {
  if (document.body.dataset.page === 'game' && screen?.isConnected) showGameMessage(line);
  else announce(line);
});
const boardNow = boardTime();
const elapsedGame = () => playedMs + (enteredAt === undefined ? 0 : boardNow() - enteredAt);
function stopGameTime() { playedMs = elapsedGame(); enteredAt = undefined; clock?.setRunning(false, performance.now()); }
// Speed Play (solo-clock.ts): the player's clock of this solo game. It is null with Off, online, in a Gauntlet battle and in a puzzle.
let clock: SoloClock | null = null, clockNode: HTMLElement | null = null, clockTimer = 0, clockSavedAt = 0, wasLow = false, tockAt = -1, timedOutGame = false;
const clockState = (): SoloClockState | null => clock ? clock.state(performance.now()) : null;
/** The pieces that wait in the open promotion sheet (`choice` holds every other open choice). */
let promoting: Move[] = [];
/** A step of `playAtZero` runs. To close the promotion sheet draws the page, and that frame must not end the match. */
let zeroStep = false;
/** The level of the save. A battle is always Friendly, and the player's own level waits for his next match. */
const ownLevel = () => battleAt(game) ? level : gameLevel;
const prefs = () => ({ skill: SKILLS[ownLevel()], coords, sound, vibration, pace: motion });
/** Write the live game: its handed-over plies and its whole staged steps (decision 2). */
const save = (step: boolean) => onlineActive ? void people?.saveDraft() : gauntletActive ? void gauntletRun?.moved(game, draft) : writer.game(snapshot(draft, resigned, player, elapsedGame(), arrangement, clockState(), crown), prefs(), step);
let selected: number | null = null, inspected: number | null = null, cursor = 12;
// The Bot king's last offer of his crown (yield.ts), and the open scene.
let crown: { at: number; open?: true } | undefined, crownScreen: { close(): void } | undefined;
let thinking = false, ended = false, generation = 0, reading: 'normal' | 'result' = 'normal';
/**
 * The What If coach (what-if.ts) of the solo game on desktop (`wide` layout): none on portrait phones
 * (where `fitResult()` hides the line), online, in a Gauntlet battle, a puzzle, a try scene, a reloaded
 * result or the iOS app. `botThinks`: Bot Brain's think loop runs (not its last playback).
 * `whatIf`: the line of one game identity, so a card drawn again shows the same line and a newer game never shows it.
 */
let coach: CoachHost | null = null, botThinks = false;
let whatIf: { identity: object; line: string | null; ms: number; graded: number; plies: number } | null = null;
const coachable = () => whatIfEnabled() && !inApp && !onlineActive && !gauntletActive && !trySpotlight && !ended && screen?.dataset.layout === 'wide';
function holdCoach(on: boolean) { botThinks = on; coach?.hold(on); }
function stopCoach() { botThinks = false; coach?.stop(); coach = null; }
// End active sequences when the player leaves the game.
let endResult: (() => void) | undefined, endReply: (() => void) | null = null, starting = 0, endVersus: (() => void) | null = null, endArrival: (() => void) | null = null;
let endCardFlight = () => {}, checkFrame: Effect | undefined, checkPulse: { square: number; threats: PlainMarks['threats']; progress: number } | null = null, mateHold: Effect | undefined;
let playedMs = 0, enteredAt: number | undefined;
let lastActions: MarkAction[] = [], playingAction: (MarkAction & { landed?: Position; hits?: number; again?: boolean }) | null = null, markFocus: number | undefined, nextMarksAt = 0;
// The last input was a key: only keyboard focus on a square gives the candidate sentence (reading decision 22).
let keyed = false;
document.addEventListener('keydown', () => {
  keyed = true;
  document.documentElement.setAttribute('data-keys', '');
}, true);
document.addEventListener('pointerdown', () => {
  keyed = false;
  document.documentElement.removeAttribute('data-keys');
}, true);
let replySteps: ReplayStep[] = [];
const boardReplay = replayController();
let gameHelp: ReturnType<typeof createGameHelp> | undefined;
// You opened the pile of your cards in this turn (pile.ts).
let pileOpened = false, pileWaited = false;
// boardNotice: the refusal that the board already says near the finger; the tray does not say it again.
let boardNotice = '';
let last = '', notice = '', resultCause = '', choice: Move[] = [], choiceSquare = -1;
// The effect groups that the player opened, for this visit only (reading decision 18).

// Stage "readingb": the form of the layout, the persistent reader nodes, the open effects summary (its subject key),
// the computer's card group, and the computer's text while its reply plays.
let sealing: Effect[] = [], form: Form = 'tall', nodes = readerNodes(), rivalGroup: Resource | null = null, acting = '';
let pieceHeld: ReturnType<typeof watchPieceHold>;
let screen: HTMLElement, boardBox: HTMLElement, boardHost: HTMLElement, reader: HTMLElement, detail: HTMLElement, choiceBox: HTMLElement;
let cells: HTMLButtonElement[] = [], choiceCancel: HTMLButtonElement, struck: { square: number; height: number } | undefined, beat: Effect | undefined, casting: Effect | undefined;
let menuButton: HTMLButtonElement;
let scroll: ReturnType<typeof matchScroll> | ReturnType<typeof taskPaper> | undefined;
let floatingSource: HTMLElement | null = null, swallowedPointer = false;
let freshLine = newLine();
let seatFrame: Effect | undefined, rewind: Effect | undefined;
let seatRings: [HTMLElement, HTMLElement];
let turnClock: HTMLElement, turnClockTick = 0;
/** The short words in the foot (say.ts), and what you would lose if you end the turn now. */
let footLine: HTMLElement, danger: Warning | null = null;
/** "New match" in the menu of a match: Home opens with the choices of the next one. The match waits there. */
let setupNext = false;
let staged = false, silentStage = false;
const freezeArmed = () => draft.armed === 'freeze';


let controls: ReturnType<typeof turnControls>;
let names: ReturnType<typeof namesControl> | undefined;
let pointNote: ReturnType<typeof pointRule> | undefined;
let resignDialog: ReturnType<typeof confirmDialog>;
let decision: ReturnType<typeof confirmDialog> | undefined;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
const nameOf = (code: number) => pieces[typeOf(code)]?.name ?? '';
// An <img> cannot read page CSS, so each symbol gets the existing game's army colours (APP/src/style.css:160-161) in its own copy.
const ARMY = [{ disc: '#fffcf4', ring: '#2b2621', glyph: '#2b2621' }, { disc: '#4a4850', ring: '#6e6a74', glyph: '#f3ead7' }];
const svgText = new Map<string, string>(), symbolImages = new Map<number, HTMLImageElement>();
let symbolsRequested = false;
function symbol(code: number): string {
  if (!symbolsRequested) { symbolsRequested = true; void loadSymbols(); }
  const file = `/ui/icons/${nameOf(code).toLowerCase()}.svg`, svg = svgText.get(file), army = ARMY[colorOf(code)];
  // Keep armies and piece types distinct even if a file never arrives.
  const shape = svg ? svg.replace('<svg ', '<svg width="96" height="96" ')
    .replace('var(--pi-disc,#bccac8)', army.disc).replace('var(--pi-ring,currentColor)', army.ring)
    .replaceAll('var(--pi-glyph,currentColor)', army.glyph)
    : `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48">
       <circle cx="24" cy="24" r="22" fill="${army.disc}" stroke="${army.glyph}" stroke-width="2"/>
       <text x="24" y="35" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="bold" fill="${army.glyph}">${LETTERS[typeOf(code)]}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(shape)}`;
}
function decorativeImage(img: HTMLImageElement, src: string) {
  img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
  img.alt = ''; img.src = src; return img;
}
/** A full figure: the board's own rest still (piece-art.ts), so one piece looks the same everywhere. */
const figure = (file: string) => {
  const picture = el('img', 'play-figure');
  picture.crossOrigin = 'anonymous'; // The mode of the board, so one request serves both.
  decorativeImage(picture, pieceArt(file));
  if (boardStyle === 'paper') void paperCode?.standBehind(picture, file);
  return picture;
};
const kingFile = (side: Color, rules: Pick<Rules, 'kings'> = game.context.rules) => `king-${(rules.kings[side]?.king ?? PLAIN_KINGS[side]).toLowerCase()}-${side ? 'b' : 'w'}`;
const image = (code: number, figure = false) => { const img = el('img'); img.src = figure ? pieceArt(typeOf(code) === K ? kingFile(colorOf(code)) : `${nameOf(code).toLowerCase()}-${colorOf(code) ? 'b' : 'w'}`) : symbol(code); img.alt = '';
  // Without a connection the letter on its disc stands in: it needs no file.
  if (figure) img.addEventListener('error', () => { img.src = symbol(code); }, { once: true });
  return img; };
/** The figure of a piece beside its name on your scroll. */
const pieceImage = (code: number) => image(code, pieceView !== 'symbols').src;
const symbolImage = (code: number) => symbolImages.get(code & 31) ?? image(code);
const symbolLoad = new AbortController();
// A cancelled fetch during navigation must not start a fallback image in the departing page.
for (const event of ['beforeunload', 'pagehide']) addEventListener(event, () => symbolLoad.abort(), { once: true });
async function loadSymbols() {
  await Promise.all(Object.keys(pieces).map(async type => {
    if ((window as Window & { kdLeaving?: boolean }).kdLeaving) return;
    const file = `/ui/icons/${pieces[+type].name.toLowerCase()}.svg`;
    try {
      const response = await fetch(file, { signal: symbolLoad.signal });
      const data = response.ok ? await response.text() : '';
      if (data.trimStart().startsWith('<svg ')) svgText.set(file, data);
    } catch { /* The letter on its disc stays. */ }
    if (symbolLoad.signal.aborted) return;
    await Promise.all([0, 16].map(color => {
      const img = image(+type | color);
      symbolImages.set(+type | color, img);
      return img.decode().catch(() => {});
    }));
  }));
  if (symbolLoad.signal.aborted) return;
  if (pieceView === 'symbols') applyPieceView();
  document.querySelectorAll<HTMLImageElement>('.mini-board .mini-glyph[data-code]:not([data-figure])').forEach(img => {
    img.src = symbol(Number(img.dataset.code));
  });
}
const cards = (side: Color) => game.context.rules.hands[side].length > 0;
let liveTimer: ReturnType<typeof setTimeout> | undefined;
/** One live region. A new event with the same words clears it first, so a screen reader reads it again. */
function announce(message: string) {
  message = gameWords(message);
  announcement++; clearTimeout(liveTimer);
  if (live.element.textContent === message) { live.clear(); liveTimer = setTimeout(() => live.announce(message), 60); } else live.announce(message);
}
/**
 * A message over the board. Quiet notices have no sound or vibration.
 * With reduced motion each message closes after REDUCED_MESSAGE_MS. `stay`: a reason waits for the next press or key.
 */
function showGameMessage(message: string, { quiet = false, stay: reason = false } = {}) {
  screen.querySelector('.play-toast')?.remove();
  const notice = el('div', 'kd-toast play-toast');
  notice.toggleAttribute('data-brief', !reason);
  let stay: Effect | undefined;
  const close = () => {
    stay?.cancel(); notice.inert = true;
    for (const type of ['pointerdown', 'keydown'] as const) document.removeEventListener(type, close, true);
    tween(160, t => { notice.style.opacity = String(1 - t); }, { curve: ease.EASE, done: () => notice.remove() });
  };
  notice.append(el('p', '', message), closeX('Close notice', close)); screen.append(notice); announce(message);
  notice.addEventListener('click', event => { if (!(event.target as Element).closest('button')) close(); });
  if (!quiet) { cue('ting'); pulse('light'); }
  tween(240, t => { notice.style.transform = `translateY(${14 * (1 - t)}px)`; }, { curve: ease.OVER });
  // The press that brought the reason has ended, so the listener starts after it.
  if (reason) setTimeout(() => { if (notice.isConnected && !notice.inert) for (const type of ['pointerdown', 'keydown'] as const) document.addEventListener(type, close, true); });
  else if (!reducedMotion()) stay = later(1800, close);
  // The fx clock ends each effect at once with reduced motion, so this timer is a plain timeout.
  else { const timer = setTimeout(close, REDUCED_MESSAGE_MS); stay = { cancel: () => clearTimeout(timer), finish: close }; }
}
/** Each game message with reduced motion closes after this time (with motion: 1800 ms). Owner, 2026-12-01. */
const REDUCED_MESSAGE_MS = 4000;

/** The button that ends the turn has another name in a match with a friend. */
const stagedLine = () => onlineActive ? text.staged.replace('End turn', 'Send turn') : text.staged;
const lockedLine = () => onlineActive ? timeUpLine(people?.controller?.state() ?? onlineState) : undefined;
let noMoveTimer: ReturnType<typeof setTimeout> | undefined;
function refuse(message: string, square?: number, reason?: Refusal | null) {
  clearTimeout(noMoveTimer);
  notice = message;
  if (square != null && !freezeArmed()) cue('no');
  if (square != null) { const cell = cells[square]; cell.classList.remove('square-error'); void cell.offsetWidth; cell.classList.add('square-error'); }
  boardNotice = '';
  update();
  // The reader already names a blocked path. Leave the intervening pieces visible.
  if (reason && square != null && (reason.code !== 'path' || draft.length) && gameHelp?.showRefusal(reason, cells[square], helpAvoid())) { boardNotice = message; update(); }
  // It asks for nothing, so it goes by itself. A line that says what to press stays until the next press.
  // A plain timer: the fx clock ends each wait at once with reduced motion.
  if (message === 'No move now') noMoveTimer = setTimeout(() => { if (notice === message) { notice = boardNotice = ''; gameHelp?.close(); update(); } }, reducedMotion() ? REDUCED_MESSAGE_MS : 2000);
  announce(message);
}
/** The choices that the person accepted: the stored setup and side choice, and the level of the saved game. */
const accepted = () => beforeTry ?? { setup, level, sideChoice, options };
const gamesList = { expanded: false };
const homePreviews = new Map<string, string>();
const art: Art = {
  openPuzzleGuide,
  figure: (type, side, rules) => figure(type === K ? kingFile(side, rules) : `${pieces[type].name.toLowerCase()}-${side ? 'b' : 'w'}`),
  symbol,
  get figures() { return pieceView !== 'symbols'; },
  rest: (code, kings) => {
    const side = colorOf(code);
    const id = typeOf(code) === K ? kingFile(side, { kings: kings ?? [null, null] }) : nameOf(code).toLowerCase() + (side ? '-b' : '-w');
    return pieceArt(id);
  },
  card: k => decorativeImage(el('img'), cardPicture(RELEASED_CARDS[k].art)),
};
let people: OnlineHost | undefined, peopleReady: Promise<OnlineHost> | undefined, onlineActive = false, onlineState: PeopleState | undefined;
let peopleStatus: 'checking' | 'ready' | 'failed' = 'checking', accountNote = '';
const peopleLoadError = 'Online play cannot load. Check your connection and try again.';
const peopleStorageError = panelText.siteData, peopleError = onlineFailedLine;
const signInRetry = 'Sign-in does not finish. Try again.';
let homePoll: ReturnType<typeof runPoll> | undefined;
let enteredHomeAt = Date.now();
function gameWords(line: string) { return onlineActive ? personWords(line) : gauntletActive || trySpotlight ? theirWords(line) : kingWords(line, rivalName()); }
let mountingOnline = false, shownRevision = -1, onlineNote = '', onlineReconnecting = false;
/** The tries of this online game that ended with no board code. After two, the player chooses when to try again. */
let boardMisses = 0;
const inviteLinkStatus = el('p', 'home-status');
let inviteLinkTimer: ReturnType<typeof setTimeout> | undefined;
function clearInviteLinkStatus() {
  clearTimeout(inviteLinkTimer);
  inviteLinkStatus.remove();
}
let onlineGameNotice: { id: string; line: string; revision?: number } | undefined;
/** The next game that waits for you, looked up one time after each turn you send. */
let nextUp: { id: string; name: string } | undefined, nextUpFor = '', findingNext = false;
/** The question that stands on your scroll in a match with a friend. */
let asked: string | null = null;
let waitingMessage: { id: string; message: string } | undefined, waitingAddress: string | undefined, focusAfterSend = false;
const automaticReadyAt = new Map<string, number>();
function automaticReady(state: PeopleState) {
  const view = state.view;
  if (state.phase !== 'setup' || arrangement || !view || view.ready?.[view.seat] || view.seat === 1 && view.ready?.[0] === false) return;
  const now = performance.now();
  if (now - (automaticReadyAt.get(view.game_id) ?? -Infinity) < 4000) return;
  // Record before Ready: even an offline refusal can emit in this stack.
  automaticReadyAt.set(view.game_id, now);
  void people?.controller?.ready();
}
async function loadPeople() {
  return peopleReady ??= import('../people/host/index').then(async ({ onlineHost }) => {
    people ??= onlineHost({ rules: () => setup, setRules: value => { setup = value; next = changeDraft(next, { setup }); store(GAME_KEY, setup); },
      changed: () => {
        if (!people?.signedIn) clearInviteLinkStatus();
        if (document.body.dataset.page === 'home' && shell.route.place === 'play') home();
        showAccount();
      },
      home: () => { onlineActive = false; shell.go({ place: 'play' }); if (document.body.dataset.page === 'game') home(); },
      open: (id, line) => { onlineGameNotice = line ? { id, line } : undefined; 
        // A game that opens from its invite link takes the place of the link, so Back leaves the invite.
        shell.go({ place: 'online', entry: id }, true, shell.route.place === 'join');
      },
      playBot,
      playBotBrain: () => {
        onlineActive = false;
        shell.go({ place: 'play' });
        openNewGame(root.querySelector<HTMLElement>('.home-hero-new, .home-side-new') ?? root, { opponent: 'computer' });
      },
      toast: message => {
        announce(message);
        if (passingNote(message)) {
          clearInviteLinkStatus();
          inviteLinkStatus.textContent = message;
          root.querySelector('.home-start')?.prepend(inviteLinkStatus);
          inviteLinkTimer = setTimeout(clearInviteLinkStatus, 6000);
          return;
        }
        onlineNote = message;
        const line = root.querySelector<HTMLElement>('.home-note');
        if (line) line.textContent = message;
        else if (document.body.dataset.page === 'home') root.querySelector('.home-start')?.prepend(el('p', 'home-note', message));
      },
    });
    const returned = await people.init();
    // A provider return of a guest flow claimed the seat in init; its line shows on the game page (keep line).
    const claimed = people.takeClaim();
    peopleStatus = 'ready';
    if (onlineNote === peopleLoadError || onlineNote === peopleStorageError) {
      onlineNote = '';
      if (document.body.dataset.page === 'home' && shell.route.place === 'play') home();
    }
    if (returned.status !== 'none' && returned.route?.screen === 'you') {
      accountNote = returned.status === 'retry' ? signInRetry : '';
      shell.go({ place: 'play' }, true, true);
      openSettings(homeSettingsButton() ?? root);
      if (accountNote) announce(accountNote);
    } else if (returned.status === 'signed-in') {
      const route = returned.route;
      if (route.screen === 'new-friend') personFlow(null, true);
      else if (route.screen === 'join') shell.go({ place: 'join', entry: route.key ?? '' });
      else if (route.screen === 'game') {
        if (claimed && (claimed.ok || claimed.code !== 'HANDLE_NEEDED' && claimed.code !== 'NO_SEAT')) keepNote = { game: route.gameId, line: claimLine(claimed) };
        shell.go({ place: 'online', entry: route.gameId });
      }
      if (claimed && !claimed.ok && claimed.code === 'HANDLE_NEEDED') { const host = people, sheet = peopleSheet(root); nameSheet(sheet, host.host, () => claimSeat(host, sheet, outcome => { sheet.close(); claimShown(outcome); })); }
      else if (claimed && route.screen !== 'game' && (claimed.ok || claimed.code !== 'NO_SEAT')) people.host.toast(claimLine(claimed));
    } else if (returned.status === 'retry') {
      onlineNote = signInRetry;
      if (shell.route.place === 'play') home();
      personFlow(null, false);
    }
    showAccount();
    homeView?.element.querySelector('.home-signin')?.toggleAttribute('hidden', !canSignIn());
    return people;
  }).catch(error => {
    peopleReady = undefined; peopleStatus = 'failed'; onlineNote = peopleError();
    showAccount();
    // The note must show on an open Home: with a stored session the top bar has no Sign in to explain the state.
    if (document.body.dataset.page === 'home' && shell.route.place === 'play') home();
    announce(onlineNote);
    throw error;
  });
}
const storedSession = () => { try { return !!localStorage.getItem(AUTH_KEY); } catch { return false; } };
/** A stored session reads as signed out until the account answers: Home waits for that before it offers Sign in.
 *  If the account code cannot load, Home offers it only with no stored session. A press loads the code again. */
const canSignIn = () => peopleStatus === 'ready' ? !!people?.canSignIn && !people.signedIn
  : peopleStatus === 'failed' && !!import.meta.env.VITE_SUPABASE_URL && !storedSession();
const homeSettingsButton = () => root.querySelector<HTMLButtonElement>('.play-home:not(.shell-departing) .home-settings-btn');

function accountSignIn(source: HTMLButtonElement) {
  shell.settled(() => {
    if (!source.isConnected || shell.route.place !== 'play' || document.querySelector('dialog[open]')) return;
    const sheet = peopleSheet(source, () => {
      void shell.closeLayer().then(() => {
        if (shell.route.place !== 'play') return;
        if (!source.classList.contains('home-signin')) { openSettings(homeSettingsButton() ?? root); return; }
        // Home draws again after a sign-in, and its picture takes the place of Sign in.
        if (!source.isConnected) (root.querySelector<HTMLElement>('.play-home .home-signin:not([hidden])') ?? homeSettingsButton())?.focus({ preventScroll: true });
      });
    });
    sheet.element.classList.add('account-sign-in');
    const done = () => {
      if (!people?.signedIn) return;
      accountNote = '';
      sheet.close();
      showAccount();
    };
    const load = async () => {
      sheet.show({ title: text.signIn, body: [el('p', '', signInText.loading)] });
      try {
        const host = await loadPeople();
        if (!sheet.isOpen) return;
        if (host.signedIn) done();
        else signInSheet(sheet, { ...host.host, start: host.startAccountSignIn }, { kind: 'account' }, done);
      } catch {
        if (sheet.isOpen) sheet.show({ title: text.signIn, body: [el('p', '', peopleError()), button('Try again', { onPress: () => { void load(); } })] });
      }
    };
    void load();
    shell.openLayer(sheet.close);
  });
}
function personFlow(source: HTMLElement | null = null, resumeInviteAction = false) {
  const legacy = shell.route.place === 'person' || location.hash === '#person';
  if (shell.route.place !== 'play' || legacy) shell.go({ place: 'play' }, true, legacy);
  openNewGame(source ?? root.querySelector<HTMLElement>('.home-summary, .home-side-new') ?? root, { opponent: 'person', resumeInviteAction });
}
/** "Play the bot" on the guest landing's dead link: a Bot game, with the guard of Home's Play button. */
function playBot() {
  onlineActive = false;
  shell.go({ place: 'play' });
  if (replacement()) openNewGame(root.querySelector<HTMLElement>('.home-hero-new, .home-side-new') ?? root, { opponent: 'computer' });
  else void start(undefined, undefined, next);
}
// The guest keep line (docs/specs/guest-friend-links, "Keep line"): closes on this page, and a line after a claim.
let keepNote: { game: string; line: string } | undefined;
const keepClosed: string[] = [];
function closedKeeps(): string[] { try { return [...keepClosed, ...closedKeepLines(localStorage)]; } catch { return keepClosed; } }
// The line is one row at the top of the reader. The layout gives the reader this row for the whole guest game (and while
// the saved line shows), so the board does not move at move 1 or at Close.
const KEEP_ROW = 22;
let keepRow = 0;
function keepRoom(): number {
  const id = onlineActive ? onlineState?.view?.game_id : undefined;
  return id && people && (people.guestGame === id || keepNote?.game === id) ? KEEP_ROW : 0;
}
/** One quiet line above the reading area: after the guest's first move, or the answer of a claim. It never covers the board. */
function placeKeepLine() {
  if (keepRoom() !== keepRow) layout();
  const shown = reader?.querySelector<HTMLElement>(':scope > .guest-keep'), view = onlineState?.view;
  const id = view?.game_id;
  // A refused claim has a long answer: it shows in the notice over the action row, and the keep line stays for a new try.
  if (id && keepNote?.game === id && keepNote.line !== guestText.saved && onlineActive && reading !== 'result' && reader?.isConnected) {
    const line = keepNote.line; keepNote = undefined; showGameMessage(line);
  }
  const note = id && keepNote?.game === id ? keepNote.line : undefined;
  const wanted = onlineActive && view && people && reading !== 'result' && reader?.isConnected && (note || people.guestGame === id && keepLineShown(view, onlineState?.game, closedKeeps()));
  // Each poll draws the page again: the same line stays, so focus and a tap in progress stay on its controls.
  const mark = wanted ? `${id}|${note ?? 'keep'}` : '';
  if (shown && shown.dataset.mark === mark) return;
  shown?.remove();
  if (!wanted || !id) return;
  const line = el('div', 'guest-keep'); line.dataset.guest = note ? 'note' : 'keep'; line.dataset.mark = mark;
  line.append(el('p', '', note ?? guestText.keep));
  if (!note) { const keep: HTMLButtonElement = button(guestText.keepAction, { onPress: () => keepGame(keep) }); keep.dataset.guest = 'keep-action'; keep.classList.add('text-button'); line.append(keep); }
  const close = closeX(note ? 'Dismiss seat update' : 'Dismiss keep game reminder', () => {
    if (note) keepNote = undefined;
    else { keepClosed.push(id); try { closeKeepLine(localStorage, id); } catch { /* The page list keeps the close. */ } }
    line.remove();
    if (keepRoom() !== keepRow) layout();
    cells[cursor]?.focus({ preventScroll: true });
  });
  close.dataset.guest = 'keep-close'; line.append(close);
  reader.insertBefore(line, detail);
}
/** Claim with the sheet open (it covers the board while the seat moves); a missing name opens the name sheet, then claims again. */
function claimSeat(host: OnlineHost, sheet: PeopleSheet, after: (outcome: ClaimOutcome) => void) {
  sheet.show({ title: guestText.keepAction, body: [el('p', '', guestText.saving)] });
  void host.claimSeat().then(outcome => {
    if (!outcome.ok && outcome.code === 'HANDLE_NEEDED' && sheet.isOpen) nameSheet(sheet, host.host, () => claimSeat(host, sheet, after));
    else after(outcome);
  }, () => after({ ok: false, code: 'UNAVAILABLE', message: '' }));
}
/** An account that was signed in before the press can be somebody else's on a shared device: its name stands in one question first. */
function askSeat(host: OnlineHost, sheet: PeopleSheet, next: () => void) {
  const name = host.host.me()?.handle ?? host.user?.name ?? 'another player';
  sheet.show({ title: guestText.keepAction, body: [el('p', '', guestText.whose(name)), button(guestText.keepAs(name), { kind: 'main', onPress: next })] });
}
/** The answer of a claim on the page: the game opens again as an account game when the claim moved it. */
function claimShown(outcome: ClaimOutcome) {
  const id = onlineActive && shell.route.place === 'online' ? shell.route.entry : undefined;
  if (!outcome.ok && outcome.code === 'NO_SEAT') { if (id) void openOnline(id); return; }
  const line = claimLine(outcome);
  if (!id) { people?.host.toast(line); return; }
  announce(line);
  const card = reading === 'result' && screen?.isConnected;
  if (card) showGameMessage(line); else keepNote = { game: id, line };
  if (outcome.ok ? outcome.game === id : !card && (outcome.code === 'SEAT_CLAIMED' || outcome.code === 'SEAT_INVALID')) void openOnline(id);
  else if (board) update();
}
/** From Settings: the games that somebody played here as a guest move to the account that is signed in now. */
function keepSeat(host: OnlineHost, source: HTMLElement) {
  const sheet = peopleSheet(source);
  claimSeat(host, sheet, outcome => { sheet.close(); claimShown(outcome); void host.refresh(); });
}
/** "Keep this game" and the guest sign-in state: sign in, then claim the seat (or open the game again with no seat). */
function keepGame(source: HTMLElement) {
  void loadPeople().then(host => {
    const sheet = peopleSheet(source);
    const after = () => {
      if (host.guestGame && host.guestHolds(host.guestGame)) { claimSeat(host, sheet, outcome => { sheet.close(); claimShown(outcome); }); return; }
      sheet.close();
      if (onlineActive && shell.route.place === 'online') void openOnline(shell.route.entry!);
    };
    if (!host.signedIn) signInSheet(sheet, host.guestSignIn(), { kind: 'account' }, after);
    else if (host.guestGame && host.guestHolds(host.guestGame)) askSeat(host, sheet, after);
    else after();
  }).catch(() => announce(peopleError()));
}
/** "Challenge a friend" on the person-game card: the send-link flow. A guest signs in first, and the seat moves to the account. */
function challengeFriend(source: HTMLElement) {
  void loadPeople().then(host => {
    const sheet = peopleSheet(source);
    const send = () => { const go = () => void sendPersonLink(sheet, host.host, host.host.rules, () => sheet.close()); if (host.host.me()?.handle) go(); else nameSheet(sheet, host.host, go); };
    const signedIn = () => {
      if (!host.guestGame || !host.guestHolds(host.guestGame)) { send(); return; }
      // A claim that fails does not stop the link: the account sends it, and the card shows the claim's line.
      claimSeat(host, sheet, outcome => {
        if (outcome.ok || outcome.code === 'NO_SEAT') { if (outcome.ok) announce(claimLine(outcome)); send(); return; }
        const line = claimLine(outcome); announce(line);
        if (reading === 'result' && screen?.isConnected) showGameMessage(line);
        send();
      });
    };
    if (host.signedIn && host.guestGame && host.guestHolds(host.guestGame)) askSeat(host, sheet, signedIn);
    else if (host.signedIn) signedIn();
    else signInSheet(sheet, host.guestGame && host.guestHolds(host.guestGame) ? host.guestSignIn() : host.host, { kind: 'person' }, signedIn);
  }).catch(() => announce(peopleError()));
}
async function openOnline(id: string) {
  if (waitingMessage?.id !== id) waitingMessage = undefined;
  if (onlineGameNotice?.id !== id) onlineGameNotice = undefined;
  onlineActive = true; onlineState = undefined; shownRevision = -1; boardMisses = 0; onlineReconnecting = false; arrangement = undefined; arrangementGame = '';
  endResult?.(); rewind?.finish(); seatFrame?.finish(); boardReplay.cancel(); generation++; engine.cancel(); stopCoach(); endEntry(); board?.dispose(); board = undefined;
  document.body.dataset.page = 'game'; root.replaceChildren(el('p', 'people-loading', 'Loading your game…'));
  try { const host = await loadPeople(); if (!onlineActive || shell.route.entry !== id) return; await host.open(id, receiveOnline); }
  catch { root.replaceChildren(el('p', 'people-loading', onlineNote), button(text.home, { onPress: () => shell.go({ place: 'play' }) })); }
}
function receiveOnline(state: PeopleState) {
  if (!onlineActive) return;
  const previous = onlineState, previousStatus = previous?.view?.status;
  if (state.connection !== 'online') onlineReconnecting = true;
  const liveOnline = !onlineReconnecting && previousStatus === 'playing';
  // The online event can come before the server answers the first read.
  if (state.connection === 'online' && state.view && state.view !== onlineState?.view) onlineReconnecting = false;
  onlineState = state;
  if (previousStatus === 'setup' && state.view?.status === 'playing' && board) {
    board.dispose(); board = undefined; shownRevision = -1;
  }
  if (state.view?.status === 'setup' && state.view.options?.arrangement && state.view.draw) {
    if (arrangementGame !== state.view.game_id) {
      arrangementGame = state.view.game_id;
      arrangement = new Arrangement(state.view.draw, state.view.seat, state.view.choices?.[state.view.seat]?.order ?? state.view.draw, state.view.setup_admission);
    }
  } else { arrangement = undefined; arrangementGame = ''; }
  if (state.view?.status === 'aborted') {
    if (gameDialog) closeGameDialog(); // an open Menu or History would cover the end page
    endEntry(); boardReplay.cancel(); board?.dispose(); board = undefined; liveGame = false; ended = true; thinking = false;
    const page = el('section', 'people-landing'), title = el('h1', '', onlineResult(state)); title.tabIndex = -1;
    const invitation = state.view.invitation;
    const declined = invitation?.direction === 'outgoing' && invitation.state === 'declined';
    if (declined && invitation.player?.handle) title.textContent = `${invitation.player.handle} declined your invite.`;
    page.append(title);
    if (declined) {
      const again: HTMLButtonElement = button('Invite another friend', { kind: 'main', onPress: () => openNewGame(again, { opponent: 'person', fromResult: true }) });
      page.append(again);
    }
    page.append(button(text.home, { kind: declined ? undefined : 'main', onPress: () => shell.go({ place: 'play' }) }));
    if (people && safetyShown(state.view, people.guestGame === state.view.game_id)) page.append(...playerSafety(people.safety, safetyTarget(state.view), () => { void people?.refresh(); }));
    root.replaceChildren(page); title.focus({ preventScroll: true }); return;
  }
  // A send with no answer shows its board, with Check again. Once it is settled, the page says again who the game waits for.
  if (board && !mountingOnline && state.phase === 'setup' && !arrangement) {
    closeStaleDialogs(); endEntry(); boardReplay.cancel(); board.dispose(); board = undefined; shownRevision = -1;
  }
  // The choice goes out from the waiting page: a board that opens for it would stay after the answer.
  const choosing = state.phase === 'setup' || state.phase === 'sending' && state.view?.status === 'setup';
  if (state.view && (state.phase === 'waiting' || choosing && !arrangement) && !board) {
    boardMisses = 0; // Tries on a dead line before the game starts do not count for its board.
    // A poll must not dismiss a confirmation or the manual copy field while the invitation is unchanged.
    if (state.phase === 'waiting' && previous?.phase === 'waiting' && previous.view?.game_id === state.view.game_id
      && previous.view.invite_id === state.view.invite_id && previous.connection === state.connection
      && waitingAddress === people?.linkFor(state.view) && root.querySelector('.online-waiting')) return;
    // Nor must it take the focus, or a press on Home, from a player who waits for the other one.
    if (state.phase === 'setup' && previous?.phase === 'setup' && String(previous.view?.ready) === String(state.view.ready)
      && previous.connection === state.connection && previous.notice === state.notice && previous.opponent?.handle === state.opponent?.handle
      && root.querySelector('.online-waiting')) { automaticReady(state); return; }
    waitingAddress = people?.linkFor(state.view);
    const invited = state.phase === 'waiting' && state.view.invitation?.direction === 'outgoing' ? state.view.invitation.player : null;
    const box = el('section', 'online-waiting');
    const line = takeOnlineNotice(state); if (line) box.append(el('p', 'play-notice', line));
    // The other player can be away: the game starts when that page opens and confirms the seat.
    const late = state.phase === 'setup' ? setupWaits(state.view) : undefined, absent = late === undefined || late === state.view.seat ? undefined : state.opponent?.handle;
    box.append(el('h1', '', state.phase === 'waiting' ? invited ? `Invite sent to ${invited.handle}` : 'Waiting for a player' : absent ? `Waiting for ${absent}` : 'Getting the game ready'));
    if (absent) box.append(el('p', '', `The game starts when ${absent} opens it.`));
    box.append(onlineActions(state), button(text.home, { onPress: () => shell.go({ place: 'play' }) }));
    if (people && safetyShown(state.view, people.guestGame === state.view.game_id)) box.append(...playerSafety(people.safety, safetyTarget(state.view), () => { void people?.refresh(); }));
    waitingMessage = undefined;
    root.replaceChildren(box);
    box.querySelector('h1')!.tabIndex = -1; box.querySelector('h1')!.focus({ preventScroll: true });
    automaticReady(state);
    return;
  }
  if (!state.game || !state.view || state.phase === 'gone' || state.phase === 'account' || state.phase === 'failed') { void onlineRecovery(state); return; }
  if (!board && !mountingOnline) {
    // Each try asks for every file again, and each answer of the server comes here: no third try, and one panel.
    if (!boardCode && boardMisses > 1) {
      // The panel is a file too. Without it the page still says what to do, with a way out.
      if (!root.querySelector('.online-recovery')) onlineRecovery(state).catch(() => { if (onlineActive && onlineState === state) root.replaceChildren(el('p', 'people-loading', text.loadFailed), button(text.home, { onPress: () => shell.go({ place: 'play' }) })); });
      return;
    }
    mountingOnline = true;
    void start({ game: state.game, draft: state.draft ?? new DraftTurn(state.game), player: state.view.seat, level: gameLevel }).finally(() => { mountingOnline = false; if (!boardCode) boardMisses++; if (onlineActive && onlineState) receiveOnline(onlineState); });
    return;
  }
  if (!board || mountingOnline) return;
  const previousRevision = shownRevision, changed = shownRevision !== state.view.revision, wasWaiting = thinking;
  if (changed || wasWaiting && state.phase !== 'their-move') scroll?.present();
  notice = takeOnlineNotice(state);
  // A draw offer is a new revision with no move: the piece that the player has chosen stays chosen.
  const mine = !thinking && previousRevision >= 0 && draft ? { selected, inspected, at: toFen(draft.position) } : undefined;
  game = state.game; draft = state.draft ?? new DraftTurn(game); player = state.view.seat;
  thinking = !state.draft || state.phase === 'sending' || state.phase === 'checking';
  const wasEnded = ended; ended = state.phase === 'over'; liveGame = false;
  if (ended && !wasEnded) closeStaleDialogs();
  if ((changed || ended) && document.querySelector('[data-help-sheet="promotion"]')) gameHelp?.close();
  if (changed) drama.arrived(game, state.view, previousRevision, liveOnline);
  let playback: Promise<void> | undefined, liveRevision = false;
  if (changed) {
    shownRevision = state.view.revision; selected = inspected = null; shown = null; clearChoice(); skipBoard(); endResult?.();
    if (wasWaiting && !thinking) checkShown = false; // your turn: no check of yours was heard in it yet
    replySteps = state.received?.steps ?? lastReplySteps(game, cpu());
    const h = game.history; let i = h.length; const side = h.at(-1)?.pos.turn; while (i > 0 && h[i - 1].pos.turn === side) i--;
    const chain = draft.previewMove;
    if (chain) { selected = chain.from; inspected = chain.to; }
    else if (draft.length && draft.open && draft.now.haste !== undefined && draft.now.rage !== 3) selected = draft.now.haste;
    else if (mine && !thinking && !ended && toFen(draft.position) === mine.at) ({ selected, inspected } = mine);
    lastActions = draft.length ? [...draft.steps, ...(chain ? [{ before: draft.now, move: chain }] : [])] : turnActions(i); last = turnText(i, side !== player);
    if (!inApp && liveOnline && previousRevision >= 0) {
      const commands = state.view.last_commands.filter(command => command.seq > previousRevision);
      const turns = commands.filter(({ action }) => action.type === 'turn' || action.type === 'computer');
      liveRevision = commands.length === shownRevision - previousRevision && turns.length <= 1;
      const turn = turns[0];
      if (liveRevision && turn && turn.seat !== player && pieceView !== 'symbols' && replyMotion()) {
        const reply = state.received ?? lastTurnOf(game, state.view);
        if (reply?.seq === turn.seq && reply.steps.length) playback = playReply(reply.steps, board, true);
      }
    }
    if (!playback) board.setPosition(draft.position, game.context);
    arena.revealed(playback);
  }
  // A live checkmate holds the result card (holdMate) until the threat lines and the beat have shown.
  if (changed && previousRevision >= 0 && ended && !wasEnded) countGame(gameType(game.rules));
  const mate = changed && previousRevision >= 0 && ended && !wasEnded && state.view.result?.reason === 'checkmate' && (inApp || liveRevision);
  // A held checkmate keeps the card back also for a repeated revision or a lost connection.
  if (ended) { resultCause = onlineResult(state); reading = mate || endResult ? 'normal' : 'result'; if (changed || detail.dataset.rematch !== state.rematch) detail.dataset.mode = ''; detail.dataset.rematch = state.rematch; } // a block closes the rematch and makes no new revision
  else if (reading === 'result') reading = 'normal';
  update();
  if (mate) {
    // One hold for this revision: exit and a newer revision cancel it (endResult); the deadline opens the card.
    let hold: Effect | undefined;
    const deadline = armResult(() => { endResult = undefined; hold?.cancel(); boardReplay.cancel(); reading = 'result'; update(); playOnlineKingResult(); });
    const stop = endResult = () => { endResult = undefined; hold?.cancel(); deadline.stop(); };
    const held = () => { if (endResult !== stop) return; const king = findKing(game.pos.board, game.pos.turn); if (king < 0) deadline.go(); else hold = holdMate(king, deadline.go, false, game.pos.turn !== player && checkShown); };
    if (!playback) held(); else void playback.then(held);
  }
  // A draw against a friend, once: a rematch offer is a new revision of the same ended game. The board shows a last live move first.
  else if (changed && previousRevision >= 0 && ended && previousStatus === 'playing' && state.view.result?.winner === null) { // a rematch is news about the same draw
    const own = generation;
    void Promise.resolve(playback).then(() => { if (onlineActive && own === generation) cue('draw'); });
  }
  if (changed && previousRevision >= 0 && wasWaiting && !thinking && !ended && !arrangement) passTurn(false);
  if (changed && previousRevision >= 0) announce(arrangementWaiting() ? arrangeText.wait : ended ? resultCause : state.draft ? `${replyText()} ${turnWords(text.ready)}` : state.sent ? 'Turn sent. Your opponent now plays.' : 'The game changes.');
  void onlineRecovery(state);
  automaticReady(state);
}
/** Keep the local save line until board input, a saved king or a new play revision; a server notice takes priority. */
function takeOnlineNotice(state: PeopleState): string {
  if (onlineGameNotice && state.view && people?.userId && !seatKingUnsaved(localStorage, people.userId, state.view)) onlineGameNotice = undefined;
  if (onlineGameNotice?.revision != null && onlineGameNotice.revision !== state.view?.revision) onlineGameNotice = undefined;
  if (onlineGameNotice && state.view?.status === 'playing') onlineGameNotice.revision ??= state.view.revision;
  const kind = state.notice?.kind;
  const server = state.notice?.message ?? (
    kind === 'stale' && state.phase === 'setup' ? 'Game updated. Check your setup.' :
    kind === 'stale' && state.phase === 'staged' && state.draw === 'none' ? 'Game updated. Review your move.' :
    kind === 'illegal' ? 'This turn cannot play. Undo it, then choose again.' :
    kind === 'draw-declined' && !declinedByMove(state) ? 'Your opponent keeps playing.' :
    kind === 'offline' ? state.phase === 'staged' ? 'Offline. Your turn waits, not sent yet.' : 'You are offline.' : '');
  if (server || state.view?.status === 'setup') return server;
  const saved = onlineGameNotice?.line;
  if (state.view?.status !== 'playing') onlineGameNotice = undefined;
  return saved ?? '';
}
const onlineResult = (state: PeopleState) => state.view?.status === 'aborted' ? closedGameLine(state.view) : state.view?.result?.winner == null ? 'Draw.' : state.view.result.winner === state.view.seat ? 'You win.' : `${state.opponent?.handle ?? 'The opponent'} wins.`;
async function onlineRecovery(state: PeopleState) {
  const host = people; if (!host || !onlineActive) return;
  const { recoveryPanel, signInAgain } = await import('../people/screens/recovery');
  if (!onlineActive || onlineState !== state) return;
  root.querySelector('.online-recovery')?.remove();
  const entry = shell.route.entry ?? '';
  const guest = guestRecovery({ auth: state.connection === 'auth', signedIn: host.signedIn, guestGame: host.guestGame === entry, lost: host.seatLost(entry), holds: host.guestHolds(entry) });
  // Another tab moved the seat to the account that this page now shares: open the game as that account.
  if (guest === 'reopen') { void openOnline(entry); return; }
  if (guest !== 'main') {
    // A guest seat that the server refused (lost key, claimed elsewhere) or a switch that went off: sign in, then claim.
    const lost = guest === 'seat-lost', panel = el('section', 'online-recovery'); panel.dataset.state = lost ? 'seat-lost' : 'guest-auth';
    const title = el('h2', '', lost ? guestText.lostTitle : guestText.keepTitle); title.tabIndex = -1;
    const signIn: HTMLButtonElement = button(guestText.signInAction, { kind: 'main', onPress: () => keepGame(signIn) }); signIn.dataset.guest = 'sign-in';
    panel.append(title, el('p', '', lost ? guestText.lostLine : guestText.keepLine), signIn, button(text.home, { onPress: () => shell.go({ place: 'play' }) }));
    if (screen?.isConnected) { screen.inert = true; screen.setAttribute('aria-hidden', 'true'); }
    root.append(panel); title.focus({ preventScroll: true });
    return;
  }
  if (state.connection === 'auth') {
    if (!state.view) {
      const recovery = el('section', 'online-recovery'); recovery.dataset.state = 'auth';
      recovery.append(el('h2', '', 'Sign in again'), el('p', '', 'Your game stays saved.'), button('Sign in again', { kind: 'main', onPress: () => { if (onlineState) void onlineRecovery(onlineState); } }), button(text.home, { onPress: () => shell.go({ place: 'play' }) })); root.append(recovery);
    }
    if (!document.querySelector('dialog[open]')) signInAgain(host.host, () => { void host.signIn().then(() => { if (onlineActive && shell.route.place === 'online') return host.controller ? host.controller.signedIn() : openOnline(shell.route.entry!); }); }, menuButton);
    return;
  }
  const noBoard = !boardCode && boardMisses > 1, kind = state.phase === 'gone' ? 'gone' : state.phase === 'account' ? 'account' : state.phase === 'failed' || state.connection === 'down' || noBoard ? 'down' : null;
  if (screen?.isConnected) { screen.inert = !!kind; screen.setAttribute('aria-hidden', String(!!kind)); }
  if (kind) {
    const panel = recoveryPanel(kind, { toPlay: () => shell.go({ place: 'play' }), switchAccount: () => { void host.signOut().then(() => personFlow()); }, retry: () => { if (noBoard) { freshBoard(panel); return; } void (host.controller?.state().view ? host.controller.refresh() : openOnline(shell.route.entry!)); } }, host.host.me()?.handle ?? '');
    if (kind === 'down') panel.append(button(text.home, { onPress: () => shell.go({ place: 'play' }) }));
    panel.classList.add('online-recovery'); root.append(panel);
    panel.querySelector('h2')?.focus({ preventScroll: true });
  }
}
/** Try again after a board file failed: Safari can keep the failure as long as this page lives, so the page loads again. */
function freshBoard(panel: HTMLElement) {
  const again = panel.querySelector<HTMLButtonElement>('[data-kind=main]')!;
  setButtonState(again, { busy: true });
  void freshPage(() => panel.isConnected).then(leaves => { if (!leaves) setButtonState(again, { busy: false }); });
}
function onlineActions(state: PeopleState): HTMLElement {
  const block = el('section', 'online-actions');
  if (state.phase === 'sending') return block;
  const request = !!state.request && state.request !== 'turn';
  if (state.connection === 'auth') {
    block.append(el('p', '', request ? 'Your request stays on this device.' : state.phase === 'staged' || state.phase === 'checking' ? 'Your turn stays on this device.' : 'Your game stays saved.'), button('Sign in again', { kind: 'main', onPress: () => { if (onlineState) void onlineRecovery(onlineState); } }));
    return block;
  }
  if (state.phase === 'checking') {
    block.dataset.pending = '';
    const retry = button('Check again', { kind: 'main', onPress: () => { void people!.controller!.check(); } });
    block.append(el('p', '', request ? 'Request saved on this device.' : 'Turn saved on this device.'), retry);
    if (state.check?.canDiscard) {
      const discard = button('Stop checking', { onPress: () => onlineDecision('discard', discard, state) });
      block.append(discard);
    }
  }
  else if (state.claim) {
    block.dataset.claim = state.claim;
    block.append(button(state.claim === 'win' ? 'Claim win' : 'End with no result', { onPress: () => { void people!.controller!.claim(); } }));
  }
  else if (state.draw === 'theirs' && state.phase !== 'staged') {
    block.dataset.draw = '';
    const accept = button('Accept draw', { kind: 'main', onPress: () => onlineDecision('draw', accept, state) });
    const keep = button('Decline draw', { onPress: () => { void people!.controller!.answerDraw(false); } });
    block.append(accept, keep);
  }
  if (state.phase === 'waiting' && state.view && people) {
    const view = state.view, host = people, controller = host.controller;
    waitingActions(block, {
      invited: view.invitation?.direction === 'outgoing' ? view.invitation.player?.handle : null,
      address: host.linkFor(view),
      message: waitingMessage?.id === view.game_id ? waitingMessage.message : undefined,
      replace: () => host.replaceLink(view),
      cancel: async () => {
        if (!controller || controller !== host.controller) return false;
        // A cancel with no answer stays on this device and goes out later, so the next press asks about that one.
        const done = controller.state().phase === 'checking' ? await controller.check() : await controller.abort();
        if (!done) return controller.state().phase === 'checking' ? 'pending' : false;
        await host.refresh(); return true;
      },
    });
  }
  return block;
}
function leaveHome() {
  homeView?.dispose();
  homeView = undefined;
}

/** Leave a Gauntlet battle: its screens go and the next game's choices come back. The run stays saved. */
function leaveGauntlet() {
  if (gauntletActive) {
    gauntletOpen++; // a battle that still waits for the board code does not open (start)
    gauntletActive = false; gauntletSkill = gauntletBoss = gauntletPrompt = puzzleHint = null; puzzleCheer = puzzleCardRule = ''; liveGame = false;
    if (gauntletKeep) ({ setup, level } = gauntletKeep);
    gauntletKeep = null;
  }
  gauntletPolicy = undefined;
  gauntletRun?.leave();
  gauntletRun = null;
}
/**
 * A Gauntlet battle on the game screen: the computer plays the boss's skill, and the board starts new (no rematch keep).
 * `seat`: the player's side (White in a Gauntlet battle; the side to move in a puzzle).
 */
function playGauntlet({ game: battle, skill, boss, staged, policy }: { game: Game; skill: SkillName; boss: { title: string; tier: string; portrait: string }; staged: readonly string[]; policy?: BossPolicy }, replaceRoute = false, seat: Color = 0) {
  gauntletPolicy = policy;
  gauntletKeep ??= { setup, level };
  gauntletActive = true; gauntletSkill = skill; gauntletBoss = boss; gauntletOpen++;
  const turn = new DraftTurn(battle);
  for (const lan of staged) { const move = turn.legal.find(m => battle.context.toLan(turn.now, m) === lan); if (!move) break; turn.stage(move); }
  return start({ game: battle, draft: turn, level: 'club', player: seat }, undefined, undefined, { replaceRoute, keepBoard: gauntletRun?.fromResult });
}
/**
 * A Daily Puzzle or a Learn puzzle on the game screen: the Gauntlet seams, no Bot thinking, and the puzzle's prompt in
 * the narrator. The player sits on the solver's side (the side to move at the start), also after the Bot's reply: a
 * Black puzzle turns the board.
 */
let finale: typeof import('./first/finale') | undefined;
function playPuzzle({ game: puzzle, prompt, cardRule = '', boss }: { game: Game; prompt: string; cardRule?: string; boss: { title: string; tier: string; portrait: string } }, replaceRoute = false) {
  preparePuzzleEnd(puzzle);
  gauntletPrompt = prompt; puzzleCardRule = cardRule; puzzleHint = null; puzzleCheer = '';
  return playGauntlet({ game: puzzle, skill: 'club', boss, staged: [] }, replaceRoute, puzzle.history[0]?.pos.turn ?? puzzle.pos.turn);
}
function preparePuzzleEnd(puzzle: Game) {
  if (pieceView === 'symbols' || reducedMotion()) return;
  const art = kingFile(((puzzle.history[0]?.pos.turn ?? puzzle.pos.turn) ^ 1) as Color, puzzle.rules);
  void import('./first/finale').then(async module => {
    finale = module;
    await firstBoard;
    if (gauntletPrompt && module.playsCloseUp(boardStyle === 'pixel' ? 'pixel' : boardHost.dataset.engine, pieceView, reducedMotion())) module.prepareFall(art);
  }).catch(() => {});
}
/** What the paper of a puzzle says: the goal, then the last answer of the rival or the hint. After the solve it says how. */
function puzzleTask(): Task {
  const own = gauntletRun?.task?.();
  if (own) return own;
  const picture = gauntletBoss?.portrait;
  if (ended) return { goal: game.status === 'checkmate' ? 'Checkmate' : 'Solved', line: puzzleCheer, picture };
  const task = readTask(gauntletPrompt!), reply = scrollTurns()[0];
  // A card puzzle needs the place of the words for the rule of its card, so the paper says your side.
  const more = puzzleCardRule ? '' : reply && !reply.own ? `${rivalName()}: ${reply.words}.` : task.line, thin = screen.hasAttribute('data-thin');
  return { goal: task.goal, picture, line: !thin && more || youPlay(), more: thin ? more : '', replay: !!reply && !reply.own && !thin || undefined };
}
const youPlay = () => `You play ${player ? 'Black' : 'White'}`;
/** The count of a match or a puzzle shows in the narrator. */
function quietLine() {
  if (ended || thinking || arrangement || choice.length || shown || draft.armed || selected != null || inspected != null) return;
  const count = !draft.length && repeatLine(game) || quietCount(draft.position, game.context.rules, gauntletPrompt);
  return count ? el('p', 'play-quiet-count', count) : undefined;
}
let resumableGauntletRaw: string | null = null;
let resumableGauntletRun = false;
let resumableGauntletCheck = 0;
function refreshResumableGauntlet() {
  let raw: string | null = null;
  try { raw = localStorage.getItem('kingdown.gauntlet.run.v1'); } catch { /* storage is unavailable */ }
  if (!raw) {
    if (resumableGauntletRaw !== null) resumableGauntletCheck++;
    resumableGauntletRaw = null;
    resumableGauntletRun = false;
  } else if (raw !== resumableGauntletRaw) {
    resumableGauntletRaw = raw;
    const check = ++resumableGauntletCheck;
    void import('../gauntlet/controller').then(({ hasResumableGauntlet }) => {
      if (check !== resumableGauntletCheck) return;
      const found = !!hasResumableGauntlet();
      if (found !== resumableGauntletRun) {
        resumableGauntletRun = found;
        if (document.body.dataset.page === 'home' && shell.route.place === 'play') home();
      }
    }).catch(() => {});
  }
}

function pauseLocalGame() {
  if (!liveGame || onlineActive) return;
  // Continue can accept input during the fade, before the game clock starts.
  // Retry a failed write even when the player goes straight back to Home.
  if (enteredAt === undefined && !(starting && !gauntletActive && inMemory())) return;
  stopGameTime();
  save(false);
}
/** No full Bot match with a turn of the player on this device (that turn stores the game type), and no person game is known. */
function firstMatch() {
  if (matchPlayed || people?.views.length) return false;
  try { return [GAME_KEY, 'kingdown.setup', 'kingdown.first-deal'].every(key => localStorage.getItem(key) === null); } catch { return true; }
}
/** A browser that keeps nothing remembers that turn, and the battle, for this visit only. */
let matchPlayed = false, fought = false;
/** And no other game is known. */
function newPlayer(saved: ReturnType<typeof readStored>['kind']) { return (saved === 'none' || saved === 'empty') && !loadProgress().games && firstMatch(); }
/** The first full match deals the army that Home teaches, also after the battle and after a full match that was left before a turn. */
function taughtArmy(stored: ReturnType<typeof readStored>) { return newPlayer(stored.kind) || firstMatch() && (stored.kind === 'empty' || stored.kind === 'blocked' || isBattle(stored.save)); }
/** On Home: a full match that waits keeps the way of a player who is not new. A battle that waits does not. */
function taughtNext(stored: ReturnType<typeof readStored>, resume: { game: Game } | null) { return (!resume || !!battleAt(resume.game)) && taughtArmy(stored); }
/**
 * The way of a new player is still open: the exercises, then the battle.
 * A setting changed before the first Play writes a save with game time 0. A match that has started has its time.
 */
function newcomer(saved: ReturnType<typeof readStored>) { return !fought && (storageBlocked() || (saved.kind === 'none' || saved.save?.gameAt === 0) && newPlayer(saved.kind)); }
function home(newArmy = false) {
  pauseLocalGame();
  // A refresh of Home (the account, a saved run) does not end a puzzle that still waits for its board code.
  if (gauntletActive && document.body.dataset.page !== 'home') leaveGauntlet();
  if (shell.route.place !== 'play') { if (newArmy) next = createDraft(accepted()); shell.go({ place: 'play' }); return; }
  const enteringHome = document.body.dataset.page !== 'home';
  const active = document.activeElement as HTMLElement | null;
  let focused: string | undefined;
  if (!enteringHome && active && root.contains(active)) {
    const name = ['home-side-new', 'home-hero-new', 'home-summary', 'home-quick', 'home-friend', 'home-guide', 'home-practice', 'home-learn', 'home-daily-btn', 'home-film', 'home-signin', 'home-settings-btn', 'all-games'].find(name => active.classList.contains(name));
    focused = active.dataset.game ? `[data-game="${active.dataset.game}"]` : active.dataset.saved === 'computer' ? '[data-saved="computer"]' : name ? `.${name}` : undefined;
  }
  // The rival stays in the picture of the match while its window closes (motion/door.ts).
  const sitting = enteringHome ? root.querySelector<HTMLElement>('.play-game .rival-seat') : null, chair = sitting?.parentElement, beside = sitting?.nextSibling, suit = sitting?.closest<HTMLElement>('.play-game')?.dataset.rival;
  onlineActive = false; onlineState = undefined; people?.stopGame();
  gameHelp?.close(); closeGuidePanel();
  endResult?.(); rewind?.finish(); seatFrame?.finish(); boardReplay.cancel(); generation++; engine.cancel(); stopCoach(); endEntry(); endCardFlight(); cancelCheckPulse(); casting?.cancel(); endReply = null;
  // The game screen slides away over the home screen; its board goes when it has left.
  board?.skip();
  const old = root.querySelector<HTMLElement>('.play-game'), oldBoard = board; board = undefined;
  styles.next();
  if (old) old.inert = true;
  if (old && sitting && chair && !sitting.isConnected) { chair.insertBefore(sitting, beside?.parentNode === chair ? beside : null); if (suit) old.dataset.rival = suit; }
  thinking = false; ended = false; fault = null; document.body.dataset.page = 'home';
  // Continue: the stored game, or the game in memory when its last write failed (decisions 3, 5 and 8).
  const saved = readStored(), memory = inMemory();
  const resume = memory ? { game, draft, level: ownLevel(), player } : saved.resume ? { ...saved.resume, level: levelOf(saved.save!.skill) } : null;
  if (resume && enteringHome) level = resume.level; // the level of the next game starts at the saved game's level; it is written only when a new game starts. A refresh keeps the level that the player has just chosen
  next = firstArmy(newArmy ? createDraft(accepted()) : changeDraft(next, accepted()), taughtNext(saved, resume));
  const copy = saved.kind === 'kept' ? keepCopy(saved.raw) : null;
  const status = memory ? `${text.cannotSave} Keep this tab open.`
    : saved.kind === 'blocked' || copy === 'failed' ? text.cannotSave : copy === 'full' ? text.keptFull : copy === 'copied' || copy === 'already' ? text.kept : '';
  if (enteringHome) { enteredHomeAt = Date.now(); void people?.refresh(); }
  refreshResumableGauntlet();
  const me = people?.host.me();
  const hadInviteLinkStatus = inviteLinkStatus.isConnected;
  const play = homeView = playScreen({
    resume: resume && { ...resume, level: levelIn(resume.game, resume.level) }, next, gamesList, previews: homePreviews, status: [status, onlineNote].filter(Boolean).join(' '),
    people: people?.views.filter(view => view.status !== 'aborted' || !!view.history?.actions?.length).map(personGame) ?? [],
    invites: people ? [...people.incomingInvites, ...people.inviteUpdates].map(invite => homeInvite(invite)) : [],
    onPersonGame: id => shell.go({ place: 'online', entry: id }),
    onAcceptInvite: id => { const invite = people?.incomingInvites.find(row => row.invite_id === id); if (invite) void people!.acceptInvite(invite).catch(error => { if (error instanceof ObsoleteAction) return; onlineNote = 'The invite cannot accept right now. Try again.'; announce(onlineNote); void people?.refresh(); home(); }); },
    onDeclineInvite: id => { const invite = people?.incomingInvites.find(row => row.invite_id === id); if (invite) void people!.declineInvite(invite).catch(error => { if (error instanceof ObsoleteAction) return; onlineNote = 'The invite cannot decline right now. Try again.'; announce(onlineNote); void people?.refresh(); home(); }); },
    onInvitePlayer: (id, source) => {
      const invite = people?.incomingInvites.find(row => row.invite_id === id);
      if (people && invite?.player) {
        playerOptions(people.safety, { user_id: invite.player.user_id }, source, () => { void people?.refresh(); });
      }
    },
    onDismissInvite: id => { const invite = people?.inviteUpdates.find(row => row.invite_id === id); if (invite) people!.dismissInvite(invite); },
    offer: fallback => { const offer = keptOffer(saved); return offer ? keptRow(offer, fallback) : null; },
    onContinue: source => resumeGame(source, memory),
    onChange: source => openNewGame(source, { opponent: 'computer' }),
    onNewGame: source => openNewGame(source, { opponent: 'computer' }),
    // Back of the browser closes an open choice on Home.
    onChoice: close => { if (close) shell.settled(() => shell.openLayer(close)); else void shell.closeLayer(); },
    // Home holds the choices of the next match and hands each change back.
    // A stored game type says that a full match was played (firstMatch), so only a choice of the player stores it: a battle that waits keeps its Skip.
    onSetup: (draft, chosen) => { next = draft; beforeTry = null; ({ setup, level, sideChoice, options } = draft); if (chosen) { store(GAME_KEY, setup); store(LEVEL_KEY, level); } store(OPTIONS_KEY, JSON.stringify(options)); },
    onLearn: afterWarmup => shell.go({ place: 'play', practice: 'learn', afterWarmup }),
    onSeal: openSeal,
    onGuide: () => shell.settled(() => shell.go({ place: 'guide' })),
    onFriend: source => openNewGame(source, { opponent: 'person' }),
    onQuick: quickBot, playOpens: playOpens(newcomer(saved), openingAtPlay()),
    resumeGauntlet: resumableGauntletRun,
    onResumeGauntlet: () => location.assign('?gauntlet=1'),
    // Daily and Gauntlet open their links (owner, 2026-12-04): ?daily=1 is the Daily Puzzles, ?gauntlet=1 the Gauntlet.
    onDaily: () => shell.go({ place: 'play', practice: 'daily' }),
    onGauntlet: () => location.assign('?gauntlet=1'),
    onSettings: openSettings, onSignIn: accountSignIn,
    account: { signedIn: !!people?.signedIn, canSignIn: canSignIn(), name: me?.handle ?? people?.user?.name, icon: me && figureOf(me.icon, me.handle) },
  }, art, homeView);
  if (hadInviteLinkStatus) play.element.querySelector('.home-start')!.prepend(inviteLinkStatus);
  if (!play.element.isConnected) {
    play.element.addEventListener('click', event => {
      const control = (event.target as Element).closest('button, a');
      if (!control || control.getAttribute('aria-disabled') === 'true') return; // A second tap on a busy PLAY keeps the board that loads.
      clearInviteLinkStatus();
      if (!control.matches(STAYS)) endOpening(control.matches(SHEETS));
    }, true);
    root.replaceChildren(play.element, ...(old ? [old] : []));
  }
  if (enteringHome) { if (!shell.firstDraw) play.focus(); } else if (focused) (play.element.querySelector<HTMLElement>(focused) ?? homeSettingsButton())?.focus({ preventScroll: true });
  if (setupNext) { setupNext = false; play.element.querySelector<HTMLElement>('.home-side-new')?.click(); }
  homePoll?.update();
  if (old) void screenChange(old, play.element, true).then(() => { old.remove(); oldBoard?.dispose(); }); else oldBoard?.dispose();
}
/** Use the same save guard for the cover, the first win, and the end of Learn. */
function quickBot(source: HTMLButtonElement, fromLearn = false) {
  shell.settled(() => {
    if (shell.route.place !== 'play' || !source.isConnected || starting || document.querySelector('dialog[open]')) return;
    // Never replace a save or discard a setup restored from sign-in in a shortcut.
    if (sessionPanel()) { openNewGame(source, { opponent: 'computer' }); return; }
    if (replacement()) { askNewMatch(root, source, () => { next = quickDraft(next); void start(undefined, source, next, { quick: true }); }); return; }
    const opens = playOpens(!fromLearn && newcomer(readStored()), openingAtPlay());
    if (typeof opens === 'number') { setButtonState(source, { busy: true }); void openSeal(opens, 'play'); return; }
    if (opens === 'battle') { startBattle(source); return; }
    next = quickDraft(next);
    void start(undefined, source, next, { quick: true });
  });
}
/** The short battle (first/battle.ts). The next full match and the player's own level stay as they are. */
function startBattle(from?: HTMLButtonElement, battle: Battle = FIRST_BATTLE, options: Pick<StartOptions, 'keepBoard' | 'replaceRoute' | 'arrival'> = {}) {
  void start(undefined, from, battleDraft(accepted(), battle), { quick: true, ...options });
}
/** Skip leaves a battle with no loss. A battle with a move in it asks first. */
function battleSkip() {
  const skip: HTMLButtonElement = button('Skip', { onPress: () => {
    if (starting || ended) return;
    if (game.history.length || draft.length) ask.open(skip); else startOver(skip, wholeArmy);
  } });
  skip.classList.add('battle-skip'); skip.setAttribute('aria-label', 'Skip to a full match'); skip.append(tableMark('next'));
  const ask = confirmDialog({ title: 'Skip this battle?', consequence: 'A full match starts. This battle does not count.', action: 'Skip', cancel: 'Keep fighting', fallback: skip, onConfirm: () => startOver(skip, wholeArmy) });
  return [skip, ask.element];
}
/** The king of the match that a new start ends. */
function savedRival() {
  const match = inMemory() ? { game, player } : readStored().resume, side: Color = match?.player ? 0 : 1;
  return `the ${kingLabel(match?.game.rules.kings[side]?.king, side)}`;
}
/** A start that would end a match of another tab asks first. A result card can stand here while another tab plays. */
function startOver(source: HTMLElement, run: () => void) {
  if (!(onlineActive || writer.changed) || !replacement()) { run(); return; }
  askNewMatch(screen, source, run);
}
/** Back of the browser closes the question, as Keep my game does, and leaves neither Home nor the result. */
function askNewMatch(place: HTMLElement, source: HTMLElement, run: () => void) {
  let left = Promise.resolve();
  const ask = confirmDialog({ title: text.newTitle, consequence: `Your saved game against ${savedRival()} ends.`, action: 'Start a new game', cancel: text.keepGame, fallback: source, onConfirm: () => void left.then(run) });
  const answered = () => { left = shell.closeLayer(); };
  ask.element.addEventListener('kd-before-close', answered, { once: true });
  ask.element.addEventListener('close', () => ask.element.remove());
  place.append(ask.element); ask.open(source);
  shell.openLayer(() => { ask.element.removeEventListener('kd-before-close', answered); ask.element.close(); });
}
/** From the battle to a full match: the whole army marches in from where the battle ended. */
function wholeArmy() {
  next = firstArmy(quickDraft(next), firstMatch());
  void start(undefined, undefined, next, { quick: true, keepBoard: boardDrawn, arrival: { from: game.pos, player } });
}

function practiceBot(battle = false) {
  // Skip is live during the Home fade. A new start supersedes that board generation.
  const keepBoard = !starting && boardDrawn;
  if (gauntletPrompt) starting = 0;
  leaveGauntlet();
  if (replacement() || sessionPanel()) { endGauntletAtHome(); return; }
  clearTry();
  if (battle) { startBattle(undefined, FIRST_BATTLE, { replaceRoute: true, keepBoard }); return; }
  next = firstArmy(quickDraft(next), taughtArmy(readStored()));
  void start(undefined, undefined, next, { quick: true, replaceRoute: true, keepBoard });
}
function replayPuzzleReply() { if (!draft.length) undoOrReplay(); }
function puzzleBoard() {
  // The previous turn's marks belong on the restored puzzle, not on the escape being replayed.
  const draw = (at?: Position) => at ? board?.mark(stateMarks(game.context, at)) : drawMarks();
  return board && { screen, board, animate, skip: skipBoard, rewind: rewindStep, draw };
}
function freeHomePlay() {
  const quick = root.querySelector<HTMLButtonElement>('.home-quick[aria-busy=true]');
  if (quick) setButtonState(quick, { busy: false });
}
/** Home stays usable after a failed download: the note shows, and Play can be pressed again. */
function homeLoadFault() {
  freeHomePlay();
  root.querySelector('.home-load-fault')?.remove();
  root.querySelector('.home-start')?.prepend(el('p', 'home-note home-load-fault', text.loadFailed));
  announce(text.loadFailed);
}
async function openSeal(index: number, origin: 'play' | 'practice' = 'practice') {
  const route = shell.route;
  openingPractice?.close();
  // Another choice on Home ends the wait (endOpening), and gives Play back.
  const wait = openingPractice = { failed() {}, close: freeHomePlay };
  const first = await import('./first/practice').catch(() => { pageFailed('practice'); return null; });
  if (openingPractice !== wait) return;
  if (!first) {
    openingPractice = undefined; freeHomePlay();
    // The board and the Bot are in the offline install, so Play still opens a match.
    if (origin === 'play' && shell.route === route && !starting && !gauntletRun && !document.querySelector('dialog[open]')) startBattle(root.querySelector<HTMLButtonElement>('.home-quick') ?? undefined);
    else homeLoadFault();
    return;
  }
  if (shell.route !== route || starting || gauntletRun || document.querySelector('dialog[open]')) { openingPractice = undefined; freeHomePlay(); return; }
  gauntletRun = first.practice(index, {
    play: playPuzzle, home: endGauntletAtHome, announce,
    army: newPlayer(readStored().kind) ? next.game : undefined,
    bot: replacement() || sessionPanel() ? undefined : () => practiceBot(origin === 'play'),
    replay: replayPuzzleReply, trap: puzzleBoard,
    next: () => { endGauntletAtHome(); shell.settled(() => shell.go({ place: 'play', practice: 'learn', afterWarmup: true })); },
    solved: line => { ended = true; resultCause = line; selected = inspected = null; puzzleWin(); },
  }, origin);
}

function sessionPanel() {
  try { return mvpPanel(readPanel(JSON.parse(sessionStorage.getItem(PANEL_KEY) ?? 'null'))); } catch { return null; }
}
const replacement = () => inMemory() ? gameJSON(snapshot(draft, null, player, undefined, arrangement)) : gameKeyOf(readStored());
/** The choices stay in the panel until the player starts a game or sends an invite. */
function openNewGame(source: HTMLElement, opts: { opponent?: 'computer' | 'person'; fromResult?: boolean; resumeInviteAction?: boolean } = {}) {
  shell.settled(() => {
    const startRoute = shell.route, startPlace = startRoute.place;
    if (startPlace !== 'play' && !(opts.fromResult && ended && (startPlace === 'game' || startPlace === 'online'))) return;
    if (document.querySelector('dialog[open]')) return;
    const memory = sessionPanel();
    const panel = newGamePanel({
      next,
      memory,
      opponent: opts.opponent,
      backLabel: opts.fromResult ? 'Back to result' : undefined,
      resumeInviteAction: opts.resumeInviteAction,
      people: async () => (await loadPeople()).host,
      remember: value => { try { if (value) sessionStorage.setItem(PANEL_KEY, JSON.stringify(value)); else sessionStorage.removeItem(PANEL_KEY); } catch { /* The current panel still keeps its draft. */ } },
      replacement, rival: savedRival,
      onStart: async (draft, acceptedSave) => {
        const met = meeting();
        await shell.closeLayer();
        if (shell.route !== startRoute) { met?.end(); return; }
        met?.watch();
        if (replacement() !== acceptedSave) {
          met?.end();
          if (startPlace === 'play') home();
          else announce('A saved game changed. Check before starting.');
          return;
        }
        if (battleAt(draft.game)) { startBattle(); return; }
        next = draft;
        if (met) { cue('impact', { volume: .6 }); pulse('heavy'); }
        void start(undefined, undefined, draft, { met }).finally(() => met?.end());
      },
      onInvite: draft => {
        next = draft; beforeTry = null; ({ setup, level, sideChoice, options } = draft);
        store(GAME_KEY, setup); store(OPTIONS_KEY, JSON.stringify(options));
        if (shell.route.place === 'play') home();
      },
      onClose: async invite => {
        await shell.closeLayer();
        if (invite && shell.route === startRoute) {
          // Keep the sender in the game they just shared, even when Home holds several other games.
          waitingMessage = invite;
          shell.go({ place: 'online', entry: invite.id });
        }
      },
      openView: shell.openLayerView,
      backView: shell.backLayerViews,
    }, art);
    // A Home refresh may replace the opener while the panel is open.
    const controls = ['home-side-new', 'home-hero-new', 'home-summary', 'home-quick', 'home-friend'];
    const opener = controls.find(name => source.classList.contains(name));
    panel.element.addEventListener('close', () => {
      if (opts.fromResult) arena.menu(false);
      panel.element.remove();
      if (source.isConnected || shell.route !== startRoute) return;
      if (opts.fromResult) screen.querySelector<HTMLElement>('.play-result-new')?.focus({ preventScroll: true });
      else if (opener) [opener, ...controls].map(name => root.querySelector<HTMLElement>(`.${name}`)).find(control => control?.getClientRects().length)?.focus({ preventScroll: true });
    });
    document.body.append(panel.element); panel.open(source); shell.openLayer(panel.close, panel.element, panel.back);
    if (opts.fromResult) arena.menu(true);
  });
}
/**
 * The offer of a kept Dark game (launch decision 10): Open makes it the saved game, after a confirmation when it ends
 * another game; Not now answers it. Both read the stored data again at the press.
 */
function keptRow(offer: KeptOffer, fallback: HTMLButtonElement): HTMLElement {
  const row = el('div', 'home-offer'), line = el('p', '', sideText.offer);
  const promote = (source: HTMLButtonElement) => {
    const now = keptOffer(readStored()); if (!now || now.raw !== offer.raw) { home(); return; }
    writer.replace(); gameLevel = levelOf(now.save.skill); player = now.resume.player; ({ game, draft } = now.resume);
    if (writer.game(snapshot(draft, null, player, undefined, now.resume.arrangement), prefs(), true)) answerOffer(now.raw);
    liveGame = false; void start({ ...now.resume, level: gameLevel, playedMs: savedPlayTime(now.save) }, source);
  };
  const open: HTMLButtonElement = button(sideText.open, { onPress: () => {
    const now = readStored(), again = keptOffer(now);
    if (!again || again.raw !== offer.raw) { home(); return; }
    if (now.kind === 'resume' || inMemory()) ask.open(open); else promote(open);
  } });
  const later = button(sideText.notNow, { onPress: () => { answerOffer(offer.raw); row.remove(); fallback.focus(); } });
  const ask = confirmDialog({ title: sideText.openTitle, consequence: text.newCause, action: sideText.open, cancel: text.keepGame, fallback, onConfirm: () => promote(open) });
  row.append(line, open, later, ask.element); return row;
}
const loadFinish = () => import('../finish/run');
/** A link borrows the puzzle board. The saved match and setup stay on Home. `replace`: the scene takes this history entry. */
async function openTry(tried: TryPieceDraft, replace = false) {
  const route = shell.route;
  openingPractice?.close();
  const link = openingPractice = { failed() {}, close() {} };
  const puzzle = await loadFinish().catch(() => null);
  if (openingPractice !== link) return;
  if (!puzzle) { homeLoadFault(); return; }
  if (shell.route !== route || starting || gauntletRun || onlineActive || route.place !== 'play') return;
  const run = puzzle.mountFinish(tried, {
    play: (board, again) => playPuzzle(board, again || replace), home: endGauntletAtHome, announce, bot: () => practiceBot(newcomer(readStored())),
    solved: line => { ended = true; resultCause = line; selected = inspected = null; puzzleWin(); },
  });
  gauntletRun = run;
  await run.open();
}
/**
 * A link, Learn or Daily opens its puzzle behind a Home that still takes taps. The player's tap wins: the puzzle does
 * not open, and one that already waits for its board gives the page back to Home. `hold`: the tap opens a sheet, so the
 * link stays and opens when the sheet has closed.
 */
let heldLink: (() => void) | undefined;
function endOpening(hold = false) {
  heldLink?.(); heldLink = undefined;
  if (!hold) clearTry(); // Also when Settings holds the link: a match from this Home must not carry the scene's address.
  // Learn and Daily that Home opened have a place of their own. Until a puzzle starts, a change of place ends them.
  if (!openingPractice || shell.route.practice && !gauntletActive) return;
  const opened = gauntletActive;
  openingPractice.close(); openingPractice = undefined;
  if (!hold) {
    const url = new URL(location.href);
    for (const key of ['daily', 'puzzles', 'learn']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }
  leaveGauntlet();
  if (opened && document.body.dataset.page === 'game') {
    generation++; endEntry(); board?.dispose(); board = undefined; screen.remove();
    document.body.dataset.page = 'home';
  }
  // Home is the place again: while the route still said Daily, the next press on Daily went nowhere.
  if (opened && (shell.route.place !== 'play' || shell.route.practice && !hold)) shell.go({ place: 'play' }, false, true);
  if (hold) heldLink = afterSheets(shell.settled, () => {
    heldLink = undefined;
    if (document.body.dataset.page !== 'home' || shell.route.place !== 'play' || starting || gauntletRun) return;
    const scene = tryDraftFromSearch(location.search, { options });
    if (scene) void openTry(scene); else mountLinkedPuzzle(shell.route);
  });
}
/** Continue: the game in memory, or the stored game read again at the press. A save that cannot open stays on the home screen. */
function resumeGame(source: HTMLButtonElement, memory: boolean) {
  if (memory && inMemory()) { void start({ game, draft, level: ownLevel(), player }, source); return; }
  const now = readStored();
  if (!now.resume) { home(); return; }
  writer.load(now.save);
  void start({ ...now.resume, level: levelOf(now.save!.skill), playedMs: savedPlayTime(now.save) }, source);
}
const inMemory = () => liveGame && writer.lost && !writer.blocked && (game.history.length > 0 || draft.length > 0 || !!arrangement || game.backRank === '');
function endEntry() { starting = 0; endVersus?.(); endVersus = null; endArrival?.(); endArrival = null; crownScreen?.close(); crownScreen = undefined; drama.left(); }
/** A rematch or short exercise keeps the renderer. Only an open puzzle can carry
 * its board into a trap replay or the first Bot game. Other Gauntlet battles reset. */
function retainedBoard(fromHome: boolean, freshDraft: boolean, firstGame: boolean) {
  const trap = (screen?.dataset.puzzle === 'daily' || screen?.dataset.seal === 'trap') && screen.dataset.trap === 'opening';
  // A Daily puzzle keeps its board too: after a wrong move the pieces go back, and no empty frame stands between two boards.
  const keep = fromHome || freshDraft || gauntletActive && !screen?.dataset.seal && screen?.dataset.puzzle !== 'daily' ? undefined : board;
  return { trap, keep: !fromHome && firstGame && (screen?.dataset.puzzle === 'learn' || screen?.dataset.state === 'result' || !!screen?.dataset.battle) ? board : keep };
}
interface StartOptions {
  quick?: boolean; replaceRoute?: boolean; keepBoard?: boolean;
  /** How the armies take their places: the short entrance of a second try, or a march from the end of the battle. A battle has its entrance without it. */
  arrival?: 'short' | { from: Position; player: Color };
  /** The two kings of New game still stand on the screen: the match opens between them, with no Versus card. */
  met?: Meeting;
}
/** A new game shows Versus. Continue opens the saved board at rest, and a reload opens the result card at rest (`finished`). */
async function start(resumed?: { game: Game; draft: DraftTurn; level: Level; player: Color; playedMs?: number; arrangement?: Arrangement; clock?: SoloClockState; crown?: typeof crown; finished?: { resigned: Color | null; at: number } }, from?: HTMLButtonElement, freshDraft?: NewGameDraft | TryPieceDraft, { quick, replaceRoute, keepBoard, arrival, met }: StartOptions = {}) {
  // Only the next step of an exercise may pass a start that still runs. It never comes from a button on Home.
  if (starting && (from || !(gauntletPrompt && screen?.dataset.seal && resumed))) return;
  const battle = gauntletActive ? gauntletOpen : -1;
  if (battle < 0) gauntletPolicy = undefined;
  const progressiveArt = !inApp && (!onlineActive || !!freshDraft);
  // Keep the accepted game identity through the code load. Settings alone do not need a new choice.
  const acceptedSave = readSave(), identity = acceptedSave.unreadable ? acceptedSave.raw : gameJSON(acceptedSave.save);
  boardAsked = true;
  if (!boardCode && progressiveArt) warmFigures(resumed?.game ?? freshDraft?.game ?? game);
  if (!boardCode && !progressiveArt) {
    // Start the first frame's images beside the board code, in the scene's image modes.
    const position = resumed?.draft.position ?? freshDraft?.game.pos ?? game.pos, rules = resumed?.game.context.rules ?? freshDraft?.game.context.rules ?? game.context.rules;
    const files = [skinUrl, ...[...new Set(position.board)].filter(Boolean).map(code => pieceArt(typeOf(code) === K ? kingFile(colorOf(code), rules) : `${nameOf(code).toLowerCase()}-${colorOf(code) ? 'b' : 'w'}`))];
    // The pixel board has one sheet, which loads with its code.
    if (boardStyle !== 'pixel') for (const href of files) if (!firstArt.has(href)) {
      const link = document.createElement('link'); link.rel = 'preload'; link.as = 'image'; link.href = href;
      link.fetchPriority = 'high'; document.head.append(link); firstArt.add(href);
    }
  }
  if (!boardCode) {
    // The press waits for the board code; a second press, or a move to another place, ends this start.
    const route = shell.route;
    root.querySelector('.home-load-fault')?.remove();
    if (from) setButtonState(from, { busy: true });
    // Any other press in the wait (Friend, New game, Daily, Settings…) is a newer choice: this start yields to it.
    let newer = false;
    const other = (event: Event) => { const hit = (event.target as Element | null)?.closest?.('button, a[href], [role="button"]'); if (hit && hit !== from && hit.getAttribute('aria-disabled') !== 'true') newer = true; };
    if (from) document.addEventListener('click', other, true);
    try { await loadBoardCode(); } catch {
      document.removeEventListener('click', other, true);
      if (from) setButtonState(from, { busy: false });
      // An opening exercise that could not open must not hold the next press.
      if (gauntletPrompt && document.body.dataset.page === 'home') leaveGauntlet();
      if (shell.route === route) homeLoadFault(); else announce(text.loadFailed);
      return;
    }
    document.removeEventListener('click', other, true);
    if (newer) { if (from) setButtonState(from, { busy: false }); return; }
    if (starting || shell.route !== route) return;
    // A Gauntlet battle or puzzle that the player left (or that a newer one replaced) in the wait does not open.
    if (battle >= 0 && (!gauntletActive || battle !== gauntletOpen)) return;
    // Nor does a match when a puzzle has opened in the wait: it would play under the puzzle's title with no save.
    if (battle < 0 && gauntletActive) return;
  }
  if (!resumed) {
    const current = readSave();
    if ((current.unreadable ? current.raw : gameJSON(current.save)) !== identity) {
      if (shell.route.place === 'play') home();
      else announce('A saved game changed. Check before starting.');
      return;
    }
    beforeNewGame(writer);
    if (writer.blocked) { if (shell.route.place === 'play') home(); return; }
    if (onlineActive && freshDraft) { onlineActive = false; onlineState = undefined; people?.stopGame(); }
  }
  const finished = resumed?.finished;
  if (!finished && !gauntletRun?.fromResult) clearResult();
  const fromHome = document.body.dataset.page !== 'game', homeScreen = root.querySelector<HTMLElement>('.play-home');
  gameHelp?.close(); closeGuidePanel();
  endResult?.(); rewind?.finish(); seatFrame?.finish(); boardReplay.cancel(); generation++; const own = generation; engine.cancel(); stopCoach(); endEntry(); endCardFlight(); cancelCheckPulse(); endReply = null;
  const nextStyle = (!board || resumed?.game !== game) && styles.next();
  const { keep, trap } = retainedBoard(fromHome || nextStyle, !!freshDraft, !!keepBoard);
  const changeSeat = keep && (keepBoard || gauntletPrompt) && player !== (resumed ?? freshDraft)?.player;
  const sameSeat = keep && gauntletPrompt && (screen.dataset.seal || trap) && !resources.length && resumed?.player === player && !scroll?.open;
  if (sameSeat) cells[cursor].tabIndex = -1;
  if (!keep) { board?.dispose(); board = undefined; }
  const memory = resumed?.game === game && liveGame;
  trySpotlight = freshDraft && 'spotlight' in freshDraft ? freshDraft.spotlight : null;
  // The battle has its own level, side and army. The choices of the player's next match stay.
  const fight = gauntletActive || onlineActive ? undefined : battleAt((resumed ?? freshDraft)?.game ?? game);
  if (!memory) matchIsNew = fight || gauntletActive || onlineActive || freshDraft && 'spotlight' in freshDraft ? undefined : matchNews(freshDraft?.setup ?? gameType((resumed?.game ?? game).rules));
  if (!memory) armyNews = !matchIsNew && !!freshDraft && !fight && !('spotlight' in freshDraft) && newArmyIsNews(freshDraft);
  if (resumed) {
    if (!memory) beforeTry = null;
    ({ game, draft } = resumed); level = resumed.level; gameLevel = fight ? BATTLE_LEVEL : level; player = resumed.player;
    if (!fight) setup = gameType(game.rules);
  } else if (fight && freshDraft) {
    fought = true; // Not at the press: after a failed load the next press still opens the battle.
    if (beforeTry) ({ setup, level, sideChoice, options = options } = beforeTry);
    beforeTry = null;
    game = startOf(freshDraft as NewGameDraft); draft = new DraftTurn(game); gameLevel = BATTLE_LEVEL; player = freshDraft.player;
    next = createDraft(accepted());
  } else if (freshDraft) {
    beforeTry = 'spotlight' in freshDraft ? accepted() : null;
    ({ setup, level, sideChoice, options, player } = freshDraft);
    game = 'spotlight' in freshDraft ? tryGame(freshDraft) : startOf(freshDraft); draft = new DraftTurn(game); gameLevel = level;
    if (!('spotlight' in freshDraft)) { store(SIDE_KEY, sideChoice); store(LEVEL_KEY, level); store(OPTIONS_KEY, JSON.stringify(options)); if (setup !== storedGameType()) store(GAME_KEY, setup); noteSetup(setup); }
    notePlayed(setup);
    next = createDraft(accepted());
  } else {
    const previous = game;
    player = cpu();
    // A reload forgets the Bot's king in the options, but the match still has him.
    game = new Game(previous.backRank || undefined, rulesOn(previous.backRank, gameType(previous.rules), Math.random, { ...playedOptions, opponentKing: previous.rules.kings[player] ?? undefined }, player));
    if (!previous.backRank) game.load(game.context.fromFen(toFen(previous.history[0]?.pos ?? previous.pos)));
    draft = new DraftTurn(game);
  }
  if (!resumed && !gauntletActive && !onlineActive) { beginBot(game, !!fight); noteSecondTry(freshDraft && 'moves' in freshDraft ? freshDraft.moves : undefined); }
  if (fight) playedOptions = battleDraft({ options }).options;
  else if (freshDraft || resumed && !memory) playedOptions = options;
  seatFrame?.finish(); staged = silentStage = false;
  if (!onlineActive) {
    onlineGameNotice = undefined;
    arrangement = resumed ? memory ? arrangement : resumed.arrangement : playedOptions.arrangement === 'manual' ? new Arrangement(toFen(game.pos).split(' ')[0].split('/')[player ? 0 : 7].toUpperCase(), player) : undefined;
  }
  if (!onlineActive && !memory) playedMs = resumed?.playedMs ?? 0;
  if (!memory) {
    crown = resumed?.crown;
    // Speed Play: a saved game brings its own clock; a new game takes the panel's preset; a rematch takes the last game's.
    const solo = !onlineActive && !gauntletActive && !trySpotlight;
    const state = !solo ? null : resumed ? resumed.clock ?? null : newClock(freshDraft ? 'spotlight' in freshDraft ? 'off' : freshDraft.options.speed ?? 'off' : playedOptions.speed ?? 'off');
    clock = state ? new SoloClock(state) : null;
    timedOutGame = !!resumed?.finished && !!clock && resumed.finished.resigned === player && clock.state(0).leftMs === 0;
  }
  enteredAt = undefined;
  freshLine = newLine();
  resources = []; shown = null; replySteps = []; resigned = finished?.resigned ?? null; liveGame = !finished;
  resultSeen = !!finished;
  resultScore = finished ? rivalScore(finished.at, rivalName()) : undefined;
  ended = !!finished; fault = null; thinking = arrangement || finished ? false : onlineActive ? !onlineState?.draft : game.pos.turn === cpu() && game.status === 'playing'; cursor = arrangement ? player ? 63 : 0 : firstSquare(game.pos.board, player);
  // Practice starts keyboard focus on its actor. Only a try link selects its piece.
  cursor = gauntletRun?.lead ?? gauntletRun?.sealCursor ?? cursor;
  selected = trySpotlight?.square ?? gauntletRun?.lead ?? null; inspected = null; choice = []; promoting = []; reading = finished ? 'result' : 'normal'; last = ''; lastActions = []; playingAction = null; checkShown = false; beat?.cancel(); casting?.cancel(); markFocus = undefined; nextMarksAt = 0; notice = ''; resultCause = finished ? resultLine() : '';
  if (resumed || game.history.length) {
    // The last handed-over turn shows in the reading area and in the marks.
    const h = game.history, side = h.at(-1)?.pos.turn; let i = h.length;
    while (i > 0 && h[i - 1].pos.turn === side) i--;
    if (h.length) { last = turnText(i, side === cpu()); lastActions = turnActions(i); }
    replySteps = lastReplySteps(game, cpu());
    if (draft.length) lastActions = [...draft.steps, ...(draft.previewMove ? [{ before: draft.now, move: draft.previewMove }] : [])];
    if (draft.previewMove) selected = draft.previewMove.from;
  }
  const practice = gauntletPrompt ? shell.route.practice : undefined;
  const inLearn = !!gauntletPrompt && (practice === 'learn' || (!practice && learnLink() && !puzzleLink()));
  shell.go(onlineActive ? { place: 'online', entry: onlineState!.view!.game_id } : practice ? { place: 'game', practice } : { place: 'game' }, false, replaceRoute || !!practice);
  // Home stays on the page until the pictures of a linked puzzle are there, and a tap can still give the page back to it.
  const homeWaits = fromHome && !!openingPractice;
  if (!homeWaits) leaveHome();
  document.body.dataset.page = 'game';
  // Consecutive practice positions have the same seats and controls. A side change still rebuilds the grid.
  if (sameSeat && keep) {
    names?.hide(false);
    // A trap holds the failed move in place until its answer lands.
    if (!trap) keep.setPosition(draft.position, game.context);
    if (pieceView === 'symbols') applyPieceView();
    if (screen.dataset.puzzle === 'learn') screen.querySelector('.opponent-clock')!.textContent = gauntletBoss!.tier;
    update(); drama.start(game, draft.position, player, 'puzzle', false, false);
    moveCursor(cursor);
    arena.boardReady(inLearn);
    enteredAt = boardNow();
    return;
  }
  screen = el('section', 'play-game');
  readFirstAct(); // Before a result needs it.
  // Even a zero-move Continue has a fresh board. Only Play introduces the armies here.
  if (quick && !clock) screen.dataset.quick = '';
  if (fight) screen.dataset.battle = fight.id;
  // The armies come in on the Papercraft board itself, so the painted opening of a match (rival/index.ts) stays out.
  const arrives = !resumed && !!(fight || arrival);
  if (arrives && boardStyle !== 'classic') screen.dataset.arrival = '';
  screen.toggleAttribute('data-online', onlineActive);
  if (gauntletPrompt) screen.dataset.puzzle = document.querySelector('.kd-daily-hud') ? 'daily' : 'learn';
  screen.dataset.hand = 'hand'; screen.dataset.coords = String(coords);
  // Opponent strip: name and level, the opponent's power with its uses, Menu.
  const oppName = onlineActive ? onlineState?.opponent?.deleted ? 'Deleted player' : onlineState?.opponent?.handle ?? 'A player' : gauntletPrompt ? kingLabel(game.rules.kings[cpu()]?.king, cpu()) : gauntletBoss?.title ?? rivalName();
  const opponent = el('div', 'play-opp'), who = el('strong');
  who.append(el('span', 'play-opponent-name', oppName));
  who.append(el('small', 'opponent-clock', onlineActive || screen.dataset.puzzle === 'daily' ? '' : gauntletBoss?.tier ?? text[gameLevel]));
  const face = onlineActive ? profilePortrait(oppName, onlineState?.opponent?.icon) : el('img', 'profile-portrait');
  if (face instanceof HTMLImageElement) decorativeImage(face, botArt(gauntletBoss?.portrait ?? computerPortrait(gameLevel)));
  const opponentGroup = el('div', 'play-opponent-group');
  const opponentRing = el('span', 'play-seat-ring'); opponentRing.append(face);
  opponentGroup.append(opponentRing, who); opponent.append(opponentGroup);
  // Until the first full match the battle has a way past it, in the place where the exercises have theirs.
  if (fight && !finished && firstMatch()) opponent.append(...battleSkip());
  addPower(cpu(), opponentGroup); rivalGroup = cards(cpu()) ? addRivalCards(opponentGroup) : null;
  menuButton = button(text.menu, { icon: 'more', iconOnly: true, onPress: openMenuDialog });
  menuButton.classList.add('play-menu-button');
  menuButton.setAttribute('aria-haspopup', 'dialog');
  opponent.append(menuButton);
  // Your strip: your power and the four cards, or your king when the game has no powers.
  const mine = el('div', 'play-own'); mine.setAttribute('role', 'group'); mine.setAttribute('aria-label', text.you);
  const king = game.context.rules.kings[player];
  if (king) addPower(player, mine);
  const ownRing = !king && !cards(player) && !gauntletActive && !arrangement && !trySpotlight
    ? el('button', 'play-seat-ring') : el('span', 'play-seat-ring');
  if (ownRing instanceof HTMLButtonElement) {
    ownRing.type = 'button'; ownRing.setAttribute('aria-label', 'Find my King');
    ownRing.addEventListener('click', () => {
      if (!screen.hasAttribute('data-explore') || playingAction || scroll?.open || saveBlocked()) return;
      const square = findKing(draft.position.board, player);
      if (square >= 0) choosePortrait(inspected === square ? null : square);
    });
  }
  const coin = mine.querySelector('.play-power-coin');
  if (coin) coin.replaceWith(ownRing), ownRing.append(coin);
  else { ownRing.append(figure(kingFile(player))); mine.append(ownRing); }
  if (!king && !cards(player)) {
    const label = el('span', 'play-player-name');
    label.append(el('strong', '', 'You'), el('span', 'play-player-side', player ? 'Black' : 'White'));
    mine.append(label);
  }
  seatRings = [ownRing, opponentRing];
  if (cards(player)) addCards(mine);
  reader = el('section', 'play-reader'); reader.dataset.daylightHelpNarrator = ''; reader.id = 'play-panel'; reader.setAttribute('aria-label', text.last); nodes = readerNodes(); acting = ''; resetFit();
  detail = el('div', 'play-detail');
  turnClock = el('span', 'turn-clock'); turnClock.hidden = true; footLine = el('p', 'play-foot');
  turnClock.setAttribute('role', 'timer'); turnClock.setAttribute('aria-live', 'off');
  boardBox = el('div', 'play-board');
  boardBox.addEventListener('pointerdown', () => { pressed = null; }, true);
  pieceHeld = watchPieceHold(boardBox, target => {
    const cell = target.closest<HTMLElement>('.play-square');
    // Heads in the back row extend beyond the grid cells. The paper picker can still identify them.
    if ((!cell && !target.matches('.play-grid, .play-grid-row, .play-board')) || ended || arrangement || !draft || fault || saveBlocked()) return;
    return (square = cell ? Number(cell.dataset.square) : undefined) => {
      if (square == null || !boardBox.contains(target)) return;
      const code = draft.position.board[square];
      // A slow press on a marked piece is the capture (or the use of the armed card), not a question about that piece:
      // a hand that cannot be quick could never capture anything.
      if (aimed(square)) { moveCursor(square); tap(square); }
      else if (code) openGameGuide(cells[square], { kind: 'piece', type: typeOf(code) }, square);
      // An empty square has nothing to read: a slow press there is a move.
      else { moveCursor(square); tap(square); }
    };
  }, answerHold);
  if (!keep) { boardHost = el('div', 'play-board-host'); boardHost.style.visibility = 'hidden'; boardHost.setAttribute('aria-hidden', 'true'); }
  const host = boardHost;
  const grid = el('div', 'play-grid'); grid.setAttribute('role', 'grid'); grid.setAttribute('aria-label', text.title); grid.setAttribute('aria-description', text.shortcuts);
  if (progressiveArt && !keep) grid.inert = true;
  const sameTap = boardPress(boardBox);
  // A touch hits the 3D picker. Focusing the flat button underneath can select a
  // different square for the keyboard and force two full style passes on release.
  grid.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.isPrimary && host.dataset.engine === 'papercraft') event.preventDefault();
  });
  cells = Array.from({ length: 64 }, (_, square) => {
    const cell = el('button', 'play-square'); cell.type = 'button'; cell.tabIndex = square === cursor ? 0 : -1;
    cell.dataset.square = String(square); cell.dataset.dark = String(((square % 8) + (square >> 3)) % 2 === 0);
    if (fileLabelRow(square, player)) cell.dataset.file = sqName(square)[0];
    if (!gauntletActive && !arrangement && typeOf(game.pos.board[square]) === K) {
      const crown = tableMark('crown'); crown.classList.add('opening-crown');
      crown.dataset.side = String(colorOf(game.pos.board[square])); cell.append(crown);
    }
    if (rankLabelColumn(square, player)) cell.dataset.rank = sqName(square)[1]; cell.setAttribute('role', 'gridcell');
    cell.addEventListener('focus', () => { cells[cursor].tabIndex = -1; cursor = square; cell.tabIndex = 0; });
    cell.addEventListener('click', event => {
      if (boardHost.dataset.engine === 'papercraft' && sameTap(event)) return;
      moveCursor(square); tap(square);
    });
    cell.addEventListener('pointerenter', event => {
      if (boardHost.dataset.engine === 'papercraft') return;
      if (event.pointerType !== 'touch') { markFocus = square; drawMarks(); if (!event.buttons) pointNote?.point(square); }
    });
    cell.addEventListener('focus', () => { if (keyed) { markFocus = square; drawMarks(); } });
    cell.addEventListener('keydown', key); return cell;
  });
  // Eight rows in the player's view, each with its eight cells in screen order (launch decision 11).
  grid.append(...Array.from({ length: 8 }, (_, row) => { const line = el('div', 'play-grid-row'); line.setAttribute('role', 'row'); line.append(...Array.from({ length: 8 }, (_, col) => cells[squareAt(row, col, player)])); return line; }));
  // A pointer that leaves the board leaves no candidate sentence (check "play" fault 4).
  grid.addEventListener('pointerleave', event => {
    if (boardHost.dataset.engine === 'papercraft') return;
    if (event.pointerType !== 'touch' && markFocus !== undefined) { markFocus = undefined; drawMarks(); pointNote?.clear(); }
  });
  choiceBox = el('div', 'play-choices'); boardBox.append(host, grid);
  gameHelp = createGameHelp({ board: boardBox, player, finish: onlineActive ? text.send : text.finish, effects: {
    onSheetOpen: sheet => sheetMotion(sheet, true, () => gameHelp?.close()),
    onSheetClose: (sheet, bounds) => sheetMotion(sheet, false, undefined, bounds),
    // The board lost its note to a scroll or resize: the tray says the reason again until the next press.
    onRefusalMoved: () => { if (boardNotice) { boardNotice = ''; update(); } },
  } }); // the choice box shows in the reading area
  const finalCheck = () => !onlineActive && !draft.chain && draft.now.turn !== player && game.context.inCheck(draft.now) && !draft.legal.length;
  controls = turnControls(onlineActive ? { ...text, finish: text.send } : text, {
    undo: undoOrReplay,
    finish: () => {
      if (draft.canFinish && !choice.length && !thinking && !ended && !saveBlocked() && !arrangement) {
        // Mate has its own downbeat. A paper turn here would synthesize over the check horn.
        if (!finalCheck()) paperSkin.playFlap('turn-commit');
      }
      void finish();
    },
    refusedFinish: () => {
      if (arrangement || ended || fault) return;
      const reason = refusalReason({ draft, player, inputLocked: thinking, lockedLine: lockedLine() }, { kind: 'end' });
      if (reason?.code === 'no-moves' && choice.length) reason.line = choicePrompt(choice);
      if (reason) gameHelp?.showRefusal(reason, controls.finish, helpAvoid());
    },
  });
  const book = button(text.guide, { kind: 'quiet', onPress: () => {
    if (names?.active) { names.hide(); return; }
    openGameGuide(book);
  } });
  book.classList.add('play-book');
  // The finger is down: the pages can load before it goes up.
  book.addEventListener('pointerdown', () => warmGuide());
  book.setAttribute('aria-haspopup', 'dialog');
  book.title = 'Open Guide. Hold to see piece names.';
  book.prepend(tableMark('guide'));
  // In a match you and the rival each have a side of the board (layout.ts): your king and Guide stand on yours.
  if (gauntletActive && !gauntletPrompt) controls.buttons.prepend(book); else mine.prepend(ownBust(), book);
  names = namesControl(book, canShowNames, () => {
    pointNote?.clear();
    book.querySelector('[data-button-label]')!.textContent = names?.active ? 'Done' : text.guide;
    drawMarks();
  });
  bindNameSquares(boardBox, square => {
    if (!names?.active || !screen.hasAttribute('data-explore') || selected != null || draft.armed || draft.length
      || !draft.position.board[square] || arrangement || playingAction || saveBlocked() || !boardBox.isConnected) return;
    names.hide(false);
    moveCursor(square); tap(square);
  });
  if (onlineActive) {
    const leave = button('Home', { kind: 'quiet', onPress: () => {
      if (onlineActive && (screen.hasAttribute('data-watching') || screen.hasAttribute('data-away'))) home(true);
    } });
    leave.classList.add('play-wait-home'); leave.prepend(tableMark('home'));
    controls.buttons.insertBefore(leave, controls.finish);
    const onward = button('Next game', { kind: 'main', onPress: () => { void openNextGame(); } });
    onward.classList.add('play-next-game'); onward.hidden = true; onward.append(tableMark('next'));
    onward.querySelector('[data-button-label]')!.append(el('small', 'next-name'));
    controls.buttons.insertBefore(onward, controls.finish);
  }
  controls.finish.prepend(tableMark('crown'));
  // Move focus straight from the board to Skip. Focusing End turn for one
  // frame would make the browser recalculate the entire table twice.
  controls.finish.addEventListener('mousedown', e => { if (draft.canFinish && finalCheck()) e.preventDefault(); });
  controls.finish.querySelector<HTMLElement>('[data-button-label]')!.dataset.commitKey = 'Shift+Enter';
  clockNode = clock ? buildClock() : null; screen.toggleAttribute('data-clock', !!clock);
  if (clockNode) {
    if (!clockTimer) clockTimer = window.setInterval(clockFrame, 100);
    wasLow = clock!.tick(performance.now()).low; tockAt = -1; paintClock();
  }
  reader.append(controls.line, detail);
  resignDialog = confirmDialog({ title: text.resignTitle, get consequence() {
    if (onlineActive) return draft.length ? 'Your opponent wins. Your unsent turn does not count.' : 'Your opponent wins.';
    return (draft.length ? text.resignStaged : text.resignCause).replace(text.computer, rivalName());
  }, action: text.resign, cancel: text.keepPlaying, fallback: controls.finish, onConfirm: () => {
    if (onlineActive) { void people?.controller?.resign(); return; }
    concede(false);
    if (gauntletActive) gauntletRun?.ended('loss');
  } });
  controls.undo.classList.add('play-step-back');
  rewindAction(false);
  // A puzzle has the screen of a match: its goal lies where your scroll lies, and its steps stand where the rival's stands.
  scroll = gauntletPrompt ? taskPaper(puzzleTask, replayPuzzleReply) : gauntletActive || forcedColours() ? undefined /* the words and Menu tell the moves */ : makeScroll();
  const run = gauntletPrompt && document.querySelector<HTMLElement>('.kd-daily-hud, .kd-learn-hud');
  if (run) scroll!.foe.append(run);
  watchMatch(screen);
  if (scroll) opponent.append(scroll.foe);
  screen.append(opponent, boardBox, ...scroll && !gauntletPrompt ? pastVeil : [], reader, mine, controls.element, ...clockNode ? [clockNode] : [], ...scroll ? [scroll.element] : [], ...onTable() ? [footLine] : [], ...scroll && 'foot' in scroll ? [scroll.foot] : [], resignDialog.element);
  pointNote?.clear();
  pointNote = pointRule(screen, grid, describePoint);
  screen.prepend(el('span', 'play-wordmark', text.title));
  // The first online revision clears old selections. Keep the loading message until the board
  // can take a tap, including when its artwork needs longer than the match data.
  const opening = onlineActive && !fromHome && !keep ? el('p', 'people-loading', 'Loading your game…') : null;
  if (opening) {
    screen.style.visibility = 'hidden';
    root.replaceChildren(opening, screen);
  } else if (fromHome) { root.querySelectorAll('.play-game').forEach(node => node.remove()); screen.style.visibility = 'hidden'; root.append(screen); }
  else root.replaceChildren(screen);
  const onArtError = () => { if (host === boardHost && document.body.dataset.page === 'game') artFailed(generation); };
  const mounted = boardStyle, view = keep ?? boardCode!.mountBoard(host, square => { if (!pieceHeld(square) && (!onlyMovers || draft.options(square).length)) tap(square); }, {
    liveInput: true, quiet: true, plainMarks: true, daylight: true, initialBoardArt: skinUrl, progressiveArt, prepareDrag: preparePieceDrag,
    soloResult: () => !onlineActive && ended && !gauntletPrompt,
    engine: ({ paper: 'papercraft', classic: 'painted', pixel: 'pixel' } as const)[mounted],
    onEngineFallback: () => { if (host === boardHost) boardEngineFailed(boardStyle); },
    onArtError: progressiveArt ? undefined : onArtError,
    sceneHooks: {
      hold,
      // The scene reports the struck figure's height just before its contact.
      onCaptureVictim: (square: number, _kind: string, _army: string, height: number) => { struck = { square, height }; },
      // One sound for each victim: the impact cue, unless the scene plays its own hit (the Beast's bite, the arrow's hit).
      onCaptureContact: (square: number, animated: boolean, sceneSound = false) => {
        const victim = playingAction?.before.board[square], move = playingAction?.move;
        if (!victim || !move) return false;
        if (!playingAction!.again) drama.contact(playingAction!, square, animated);
        playingAction!.hits = (playingAction!.hits ?? 0) + 1;
        if (!draft.length) scroll?.update(); // the line of the rival's capture comes with the blow
        if (!sceneSound) cue('impact');
        if (animated) {
          shake(seatRings[colorOf(victim) === player ? 0 : 1], { amplitude: 4, ms: 260 }); pulse('medium');
          // The paper and pixel boards draw their own hit: the 2D slash is for the painted board only.
          if (!host.dataset.engine) {
            beat?.cancel();
            beat = strike(cells[square].getBoundingClientRect(), { from: at(cells[move.from]), height: struck?.square === square ? struck.height : undefined, ranged: move.from === move.to });
          }
        }
        return true;
      },
      onKingImpact: () => { if (endResult || onlineActive) { cue('kingTopple'); pulse('medium'); } },
    },
  });
  board = view;
  setPauseHook(paused => {
    if (board !== view) return;
    if (paused) view.pause(); else view.resume();
  });
  // Fit the touch grid to the new seat immediately. applyPieceView restores the player's pace below.
  if (changeSeat) board.setMotion('off');
  board.flip(player === 1);
  board.setCoordinates(coords);
  if (progressiveArt) applyPieceView();
  board.setPosition(draft.position, game.context);
  // A retained puzzle board learns the symbol codes for the new army from its new position.
  if (!progressiveArt || (keep && (gauntletPrompt || keepBoard) && pieceView === 'symbols')) applyPieceView();
  if (finished && fallen()) { screen.dataset.moment = game.pos.turn === cpu() ? 'win' : 'loss'; resultLight(game.pos.turn === cpu(), 1); }
  layout(); update();
  drama.start(game, draft.position, player, onlineActive ? 'online' : gauntletPrompt ? 'puzzle' : gauntletActive ? 'gauntlet' : trySpotlight ? 'try' : 'bot', ended, !!arrangement);
  fit.disconnect(); fit.observe(screen);
  // The board can finish fitting after a restored game is visible. The page
  // size stays the same while the renderer changes its camera for this host.
  if (boardStyle !== 'classic') fit.observe(host);
  const dailyHud = gauntletActive && document.querySelector('.kd-daily-hud, .kd-learn-hud');
  if (dailyHud) fit.observe(dailyHud);
  if (!resumed && save(true)) store(ARRANGE_KEY, 'null');
  const loaded = keep ? Promise.resolve() : board.ready().then(() => {
    if (own !== generation) return;
    if (finished && !onlineActive && host.dataset.engine === 'papercraft' && pieceView !== 'symbols' && fallen()) {
      const square = findKing(game.pos.board, game.pos.turn);
      // The game ended before this page opened: he lies there already, with no second fall and no close-up.
      if (square >= 0) void view.play({ kind: 'fall', square, still: true }).catch(() => {});
    }
    // The first hints may use the flat grid before the tilted board supplies its projection.
    if (boardBox.querySelector('.turn-guides')) drawMarks();
    placePaperGrid(grid);
    const canvas = host.querySelector('canvas');
    if (boardStyle !== 'classic' && canvas) fit.observe(canvas);
    host.style.visibility = '';
    if (progressiveArt) grid.inert = false;
  });
  // The engine worker loads when the board can draw, so it does not hold the first frame (decision 44).
  void loaded.catch(() => {}).then(() => {
    boardDrawn = true; boardStands(); if (own === generation) arena.boardReady(inLearn);
    warmArmourIdle();
    // Both puzzle modes play written replies. Neither needs to load a search worker.
    if (own !== generation || onlineActive || gauntletPrompt) return;
    engine.prepare(game);
    // The coach loads after the board can draw too, with its own worker; a reply that already thinks holds it at once.
    if (coachable() && !coach) { coach = createCoachHost(game, player, engine); if (botThinks) coach.hold(true); }
  });
  // Play vs Bot goes straight to the board. Custom games still introduce both kings and their powers.
  const versus = !quick && !met && !resumed && !arrangement && !trySpotlight && !gauntletActive ? versusCard(loaded) : null;
  const entryAnnouncement = announcement;
  if (fromHome) {
    starting = own;
    try {
      if (!versus || progressiveArt) { if (from) setButtonState(from, { busy: true }); await loaded.catch(() => {}); }
      if (own !== generation) return;
      if (homeWaits) leaveHome();
      screen.style.visibility = ''; cells[cursor].focus({ preventScroll: true });
      if (finished) focusResult();
      if (quick && homeScreen?.dataset.table === 'cover') openGate(homeScreen, screen, calm() ? 0 : time(340));
      else if (homeScreen) { if (!versus && !met) await screenChange(homeScreen, screen, false, from); homeScreen.remove(); }
    } finally { if (starting === own) starting = 0; }
  } else if (!versus && !opening) cells[cursor].focus({ preventScroll: true });
  if (own !== generation) return;
  try { await loaded; } catch { artFailed(own); }
  if (opening && own === generation && opening.isConnected) {
    opening.remove();
    screen.style.visibility = '';
    cells[cursor].focus({ preventScroll: true });
  }
  if (versus) await versus;
  void met?.open();
  const press = arrives && own === generation && !fault ? await armiesArrive(own, arrival) : undefined;
  if (own === generation && !onlineActive && !ended) enteredAt = boardNow();
  if (own === generation) { sheltersUntil = performance.now() + 2000; setTimeout(() => drawMarks(), 2010); }
  if (own === generation && fault) focusFault();
  if (own === generation && announcement === entryAnnouncement && !notice && !fault) {
    const context = arrangement ? [arrangeText.instruction, arrangement.error ?? arrangeText.legal, arrangeText.keys].join(' ') : thinking ? '' : draft.length ? stepLines().join(' ') : replySteps.length ? replyText() : gauntletPrompt ? '' : fresh() ? text.firstMinute : last;
    announce([openingWords(controls.state.textContent), context, gauntletPrompt && taskLine(player, gauntletPrompt)].filter(Boolean).join(' '));
  }
  // The computer moves first in a Dark game, and after Continue on its turn. Wait for the first board frame.
  if (own === generation && !onlineActive && !arrangement && !fault && !finished && game.pos.turn === cpu() && game.status === 'playing') void reply();
  if (press && own === generation && !fault) {
    onlyMovers = true;
    try { passOn(press); } finally { onlyMovers = false; }
  }
}
/** The press that ended an entrance reaches a piece only if the player can move it. Anywhere else on the board it was a skip. */
let onlyMovers = false;
/** The entrance of a battle, or the whole army after it. Any press ends it and comes back, and a board without it starts at once. */
async function armiesArrive(own: number, arrival: StartOptions['arrival']): Promise<MouseEvent | undefined> {
  const muster = await import('./muster').catch(() => null);
  if (!muster || own !== generation) return;
  return new Promise(resolve => {
    const common = { board: boardHost, player, motion, sound, symbols: pieceView === 'symbols', onDone: (press?: MouseEvent) => { endArrival = null; resolve(press); } };
    const king = cpu();
    const run = typeof arrival === 'object' ? muster.playWholeArmy({ ...common, from: arrival.from, fromPlayer: arrival.player, to: game.pos })
      : muster.playEntrance({ ...common, voices: arena.voices, position: game.pos, king: game.rules.kings[king]?.king ?? PLAIN_KINGS[king], short: arrival === 'short' });
    endArrival = () => { run.dispose(); resolve(undefined); };
  });
}
/** The art cannot load: one safe next step, Try again. The game, its staged steps and its save stay. */
function artFailed(own: number) {
  if (own !== generation || fault === 'art') return;
  fault = 'art'; boardBox.querySelector<HTMLElement>('.play-grid')!.inert = true; update(); announce(`${sideText.artFailed} ${sideText.staysSaved}`); focusFault();
}
const focusFault = () => boardBox.querySelector<HTMLButtonElement>('.play-fault button')?.focus({ preventScroll: true });
/** Try again: a new search on the same turn, or a new board with the same game (no deal, no opening, no new save). */
function retryFault() {
  if (fault === 'computer') { engine.cancel(); holdCoach(false); engine.prepare(game); fault = null; void reply(); return; }
  skinUrl = `${SKIN}?retry=${generation}`; // WebKit keeps a failed image in its memory cache.
  fault = null; endEntry(); board?.dispose(); board = undefined; void start({ game, draft, level: ownLevel(), player });
}
/** Calm Versus starts the game at 1800 ms or when the player skips it. After the first rematch of a visit it is only a glance. */
function versusCard(loaded: Promise<unknown>): Promise<void> {
  const card = el('section', 'play-versus'), stage = el('div', 'vs-stage');
  const skip = button('Skip Versus', { onPress: () => leave(true) });
  skip.classList.add('play-sequence-skip');
  const side = (s: Color) => {
    const king = game.context.rules.kings[s], box = el('div', 'vs-side'), portrait = el('div', 'vs-fig setup-figure');
    const figure = kingPortrait(king?.king, s);
    portrait.append(figure);
    if (pixelArt()) {
      const crown = figure.cloneNode() as HTMLImageElement;
      crown.src = crownArt('crown', figure.src); figure.src = crownArt('bare', figure.src);
      portrait.append(crown); crowns.push(crown);
    }
    box.append(portrait, el('strong', 'vs-king', kingLabel(king?.king, s)));
    if (king) box.append(el('b', 'vs-power', POWER_NAME[king.power]));
    box.append(el('small', 'vs-who', s !== player ? text[gameLevel] : `${text.you} (${s ? 'Black' : 'White'})`));
    return box;
  };
  const crowns: HTMLElement[] = [];
  const you = side(player), rival = side(cpu()), word = el('span', 'vs-mark setup-vs', text.versus);
  stage.append(you, word, rival); card.append(stage, skip); screen.append(card);
  card.tabIndex = -1; card.focus({ preventScroll: true });
  const [k0, k1] = [game.context.rules.kings[player], game.context.rules.kings[cpu()]];
  announce(versusLine(kingLabel(k0?.king, player), k0 ? POWER_NAME[k0.power] : '',
    kingLabel(k1?.king, cpu()), k1 ? POWER_NAME[k1.power] : ''));
  const cues: Effect[] = [];
  const schedule = (ms: number, doIt: () => void) => { cues.push(later(ms, doIt)); };
  const draw = (ms: number, step: (t: number) => void, curve = ease.EASE) => { cues.push(tween(ms, step, { curve })); };
  let complete = () => {};
  const wait = new Promise<void>(resolve => { complete = resolve; });
  let leaving = false;
  const clear = () => {
    cues.forEach(effect => effect.cancel());
    document.removeEventListener('keydown', key, true);
    card.remove(); complete();
    if (endVersus === clear) { endVersus = null; cells[cursor]?.focus({ preventScroll: true }); }
  };
  endVersus = clear;
  const leave = (skip: boolean) => {
    if (skip || reducedMotion()) { if (skip && !leaving) cue('tick'); clear(); return; }
    if (leaving) return;
    leaving = true;
    cue('arrive'); pulse('light');
    if (opens(card, word, clear)) return;
    const figures = [you, rival].map(box => box.querySelector<HTMLElement>('.vs-fig')!);
    const labels = [word, ...stage.querySelectorAll<HTMLElement>('.vs-king, .vs-power, .vs-who')];
    const paths = figures.map((figure, i) => ({ from: at(figure), to: at(seatRings[i]) }));
    draw(360, t => {
      card.style.setProperty('--versus-ground', String(1 - t));
      for (const part of labels) part.style.opacity = String(Math.max(0, 1 - 3 * t));
      figures.forEach((figure, i) => {
        const { from, to } = paths[i];
        figure.style.transform = `translate(${(to.x - from.x) * t}px, ${(to.y - from.y) * t}px) scale(${1 - .86 * t})`;
        figure.style.opacity = String(Math.min(1, 2 * (1 - t)));
      });
    });
    schedule(360, clear);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault(); event.stopImmediatePropagation(); leave(true);
  };
  document.addEventListener('keydown', key, true);
  const show = (node: HTMLElement, start: number, ms: number, transform: (t: number) => string, curve = ease.EASE) => {
    node.style.opacity = '0';
    schedule(start, () => draw(ms, t => { node.style.opacity = String(t); node.style.transform = transform(t); }, curve));
  };
  if (reducedMotion()) { clear(); return loaded.then(() => {}, () => {}); }
  const names = [k0?.king ?? '', k1?.king ?? ''], brief = seenBefore(player, names), turned = facing(card, [you, rival], crowns, word, player, names, brief);
  if (brief) {
    board!.setMotion('off'); setMotion(); // the board has turned to your new side already: the match opens on a board that stands
    schedule(GLANCE, () => leave(false));
  } else {
  if (!turned) {
  show(you, 0, 280, t => `translateX(${-40 * (1 - t)}px)`);
  show(rival, 90, 280, t => `translateX(${40 * (1 - t)}px)`);
  show(word, 420, 150, t => `scale(${1.3 - .3 * t})`, ease.in3);
  stage.querySelectorAll<HTMLElement>('.vs-king, .vs-power, .vs-who').forEach((node, i) =>
    show(node, 640 + i * 36, 220, t => `translateY(${8 * (1 - t)}px)`));
  // Whole art pixels: each still is 66 pixels high. The crowns land with the seal.
  for (const crown of crowns) show(crown, 230, 340, t => `translateY(${Math.round(-34 * (1 - t * t)) / .66}%)`, ease.lin);
  }
  schedule(280, () => { cue('knock', { volume: .6 }); pulse('medium'); });
  schedule(370, () => { cue('knock', { pitch: .8, volume: .6 }); pulse('medium'); });
  schedule(570, () => { cue('impact', { volume: .6 }); cue('clink', { volume: .6 }); pulse('heavy'); });
  schedule(1440, () => leave(false));
  }
  return Promise.all([wait, loaded.catch(() => {})]).then(() => {});
}

/** End any board playback; a computer reply that only waits for its playback ends with it. */
function skipBoard(counts = true) {
  // A quick press ends the picture before the blow. The blow still counts, except at Undo: the figure speaks and the music answers.
  const action = playingAction; // read first: the end of a friend's turn (boardReplay) forgets it
  beat?.cancel(); casting?.cancel(); rewind?.finish(); boardReplay.cancel(); endCardFlight(); cancelCheckPulse(); board?.skip(counts);
  if (counts && action && !action.again) for (const square of action.move.captures.slice(action.hits ?? 0)) drama.contact(action, square, false);
  if (counts) arena.skipped();
  playingAction = null; endReply?.();
}
function focusBoard() { cells[cursor]?.focus({ preventScroll: true }); }
/** A control that the tray has hidden (inert) gives the focus to the board instead of dropping it on the page. */
function focusOrBoard(control: HTMLElement) { if (control.closest('[inert]')) focusBoard(); else control.focus({ preventScroll: true }); }
function moveCursor(square: number) { cells[cursor].tabIndex = -1; cursor = square; cells[cursor].tabIndex = 0; cells[cursor].focus({ preventScroll: true }); }
document.addEventListener('keydown', gameKey);
function gameKey(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  const targetNode = event.target;
  if (event.key === 'Escape' && shell.route.place === 'guide' && !document.querySelector('dialog[open]')) {
    event.preventDefault(); closeHomeGuide(); return;
  }
  // A puzzle sheet owns its keys, including Escape. A solved puzzle has no match result.
  if (document.body.dataset.page !== 'game' || document.querySelector('.kd-gauntlet-scrim')) return;
  const openDialog = document.querySelector<HTMLDialogElement>('dialog[open]');
  if (openDialog) {
    if (event.key === 'Escape' && !(targetNode instanceof Element && targetNode.closest('dialog'))) {
      event.preventDefault();
      openDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    }
    return;
  }
  if (targetNode instanceof Element && (targetNode.closest('dialog, input, textarea, select') || targetNode instanceof HTMLElement && targetNode.isContentEditable)) return;
  if (targetNode instanceof Element && targetNode.closest('.play-grid, .play-own, .play-turn')
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
    if (event.key.toLowerCase() === 'z') { event.preventDefault(); undoOrReplay(); return; }
    if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      if (!event.repeat) { settings().setSound(!sound); showGameMessage(sound ? 'Sound on.' : 'Sound off.', { quiet: true }); }
      return;
    }
  }
  if (event.key !== 'Escape') return;
  if (gauntletPrompt && ended) return;
  if (pointNote?.dismiss()) { event.preventDefault(); return; }
  if (names?.active) { event.preventDefault(); names.hide(); return; }
  if (scroll?.open || reader?.dataset.floating === 'true') { event.preventDefault(); closeFloating(); return; }
  const target = (shown ?? armedResource())?.control ?? cells[cursor], cancelled = armedResource();
  if (arrangement) arrangement.selected = null;
  event.preventDefault(); clearChoice(); draft.armed = null; shown = null; selected = inspected = null; notice = '';
  if (reading !== 'result') reading = ended ? 'result' : 'normal';
  update(); focusOrBoard(target); if (cancelled) announce(cancelLine(cancelled.subject.kind));
}
function key(event: KeyboardEvent) {
  if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
    event.preventDefault();
    if (!event.repeat && !arrangement && draft.length && controls.finish.dataset.turnState === 'ready') controls.finish.click();
    return;
  }
  // The arrows follow the screen in both views.
  if (event.key.startsWith('Arrow')) {
    event.preventDefault();
    const next = arrowStep(cursor, event.key, player);
    if (next != null && (!arrangement || Math.floor(next / 8) === player * 7)) moveCursor(next);
  }
}
function clearChoice() { choice = []; choiceBox.replaceChildren(); }
/** How the match ended, with the reason in it. The plain words wait for a card with no room (fitResult). */
function causeLine(full: string, plain: string) {
  const line = el('p', 'play-result-cause', full);
  if (full !== plain) { line.dataset.full = full; line.dataset.plain = plain; }
  return line;
}
function fitResult() {
  const card = detail?.querySelector<HTMLElement>('.play-result'), row = card?.querySelector('.play-result-actions');
  if (!card || !row) return;
  // Trim decoration before match details. Keep the cause and all actions in view.
  // The controls stay inside the gilt frame: above the bottom padding of the card.
  card.dataset.fit = '';
  delete card.dataset.tight;
  const reason = card.querySelector<HTMLElement>('.play-result-cause'), offer = card.querySelector<HTMLElement>('.play-result-facts[data-short]');
  if (offer?.hidden) { offer.hidden = false; reason!.textContent = reason!.dataset.alone!; }
  const cause = card.querySelector<HTMLElement>('.play-result-cause[data-plain]');
  if (cause) cause.textContent = cause.dataset.full!;
  // The card can have a fixed height (the paper skin): its controls must also stay above its bottom padding and frame.
  const edge = () => Math.min(detail.getBoundingClientRect().bottom, card.getBoundingClientRect().bottom - parseFloat(getComputedStyle(card).paddingBottom));
  // The What If line goes first, so the card without it is the card as it was (whatIfResult).
  for (const part of [...card.querySelector('.play-result-whatif') ? ['whatif'] : [], 'figures', 'seal', 'numbers']) {
    if (row.getBoundingClientRect().bottom <= edge() + 1) break;
    card.dataset.fit += ` ${part}`;
  }
  // A few pixels can keep the totals: try them again with the smaller crest and closer lines of `data-tight`.
  if (card.dataset.fit.includes('numbers')) {
    const trimmed = card.dataset.fit;
    card.dataset.tight = '';
    card.dataset.fit = trimmed.replace(' numbers', '');
    const print = card.querySelector('.crown-print'), high = print && print.getBoundingClientRect().top < detail.getBoundingClientRect().top - 1;
    // With large text the Share picture is taller than the smaller crest: it must not pass the top of the reader.
    if (high || row.getBoundingClientRect().bottom > edge() + 1) { delete card.dataset.tight; card.dataset.fit = trimmed; }
  }
  // On a small phone the reason can still push the buttons out. The plain words then stand alone.
  // First the series score gives its row to the reason (320 px with large text): the reason says why the game ended.
  if (cause && card.querySelector('.rival-score') && row.getBoundingClientRect().bottom > edge() + 1) card.dataset.fit += ' score';
  if (cause && row.getBoundingClientRect().bottom > edge() + 1) card.dataset.fit = card.dataset.fit.replace(' score', '');
  if (cause && row.getBoundingClientRect().bottom > edge() + 1) cause.textContent = cause.dataset.plain!;
  // The line of a rematch then stands behind the reason, without the next colour: every button stays on the card.
  if (reason && offer && row.getBoundingClientRect().bottom > edge() + 1) {
    reason.dataset.alone = reason.textContent!; reason.textContent += ` ${offer.dataset.short}`; offer.hidden = true;
  }
  if (!onlineActive || reading !== 'result') return;
  const body = card.querySelector<HTMLElement>('.play-result-body');
  if (!body) return;
  // Give the keyboard a scroll target only when the result text needs it.
  if (body.scrollHeight > body.clientHeight + 1) body.tabIndex = 0;
  else body.removeAttribute('tabindex');
}
/** The picture lands on the card after the first fit. The scene of a mate fits the card at its end. */
function refit() { if (screen.dataset.finale !== 'play') fitResult(); }
/** The square of the present press, when it is not a legal target. */
let pressed: number | null = null;
/** A press became a hold: the piece is lifted and named now, as a tap would do. The Guide still opens on release. */
/** The square is a target of the chosen piece, or of the armed power or card: a slow press there is the action itself. */
function aimed(square: number) {
  const chosen = draft.chain ? draft.previewMove!.from : selected;
  return chosen != null ? draft.targets(chosen).includes(square) : !!draft.armed && draft.options(square).length > 0;
}
function answerHold() {
  const square = pressed, code = square == null ? 0 : draft?.position.board[square];
  if (square == null || !code || draft.length || draft.armed || draft.chain || choice.length || ended || thinking || playingAction || arrangement
    || fault || saveBlocked() || lockedLine() || aimed(square)) return;
  selected = colorOf(code) === player ? square : null; inspected = square;
  shown = null; notice = ''; pulse('light');
  update(); warmGuide();
}
/** A plain move that a finger or a mouse has carried to its square. The board does not walk it there again. */
let dropping = false;
/** The squares of a waiting piece while a finger or a mouse carries it on. */
let carried: Guides['squares'] | null = null;
const dropped = new WeakSet<Move>();
/** The one plain move of this turn, when it stands on this square and only waits for End turn: the piece can be carried on from here. */
function waitingMove(square: number): Move | undefined {
  const move = draft.length === 1 && draft.canFinish && !draft.open && !draft.chain && !draft.armed ? draft.steps[0]?.move : undefined;
  return move && !armKey(move) && move.to === square && move.from !== square ? move : undefined;
}
const preparePieceDrag: PreparePieceDrag = from => {
  pressed = from;
  const turn = draft, position = draft.now, armed = draft.armed, count = draft.length, view = board;
  const usable = () => board === view && draft === turn && draft.now === position && draft.armed === armed && draft.length === count
    && !arrangement && !ended && !thinking && !playingAction && !fault && !choice.length && !saveBlocked() && !lockedLine();
  if (!usable()) return;
  const first = waitingMove(from), source = first ? first.from : draft.chain ? draft.previewMove!.from : from, code = draft.position.board[from];
  if (!code || colorOf(code) !== player || draft.chain && draft.captures.at(-1) !== from) return;
  const reach = first ? new DraftTurn(game) : draft, targets = reach.targets(source).filter(square => square !== from);
  if (!targets.length && !first) return; // the only move can still be carried home
  let prior: { selected: number | null; inspected: number | null; focus: typeof markFocus } | undefined;
  let ghost: HTMLImageElement | undefined, preview: ReturnType<typeof dragPreview> | undefined;
  const picture = (piece: number) => pieceView === 'symbols' ? image(piece) : art.figure(typeOf(piece), colorOf(piece), game.rules);
  return {
    start() {
      if (!usable()) return false;
      prior = { selected, inspected, focus: markFocus };
      if (!first) selected = source;
      inspected = from; markFocus = undefined;
      if (first) carried = new Map([...turnGuides(reach.now, source, reach.options(source), false, [], []).squares].filter(([square]) => square !== from)); // where it can go, and its own square, which is Undo
      drawMarks();
      return true;
    },
    move(to, event) {
      if (!usable()) { ghost?.remove(); preview?.remove(); return; }
      const focus = to != null && targets.includes(to) ? to : undefined;
      if (focus !== markFocus) { markFocus = focus; drawMarks(); }
      if (event.pointerType === 'touch') {
        preview ??= dragPreview(picture(code));
        preview.move(event, focus != null ? cells[focus].getBoundingClientRect() : null);
        return;
      }
      if (!ghost) {
        // The painted figure follows the pointer, as it stands on the board.
        ghost = picture(code); ghost.className = 'play-drag-piece'; ghost.draggable = false;
        ghost.style.width = `${cells[from].getBoundingClientRect().width * .8}px`;
        document.body.append(ghost);
      }
      ghost.style.translate = `${event.clientX}px ${event.clientY}px`;
    },
    finish(to) {
      ghost?.remove(); carried = null;
      if (!prior || !usable() || !first && selected !== source) { preview?.remove(); return; }
      markFocus = prior.focus;
      if (to == null || !targets.includes(to) && !(first && to === source)) preview?.back(cells[from].getBoundingClientRect()); else preview?.land();
      if (first && to === source) { undo(); return; } // carried home: that is Undo
      if (first && to != null && targets.includes(to)) {
        skipBoard(false); draft.undo(); drama.undone(game.context, first, draft.position);
        selected = inspected = source; board?.setPosition(draft.position, game.context);
      }
      if (to != null && targets.includes(to)) { dropping = true; try { tap(to, false); } finally { dropping = false; } return; }
      selected = prior.selected; inspected = prior.inspected;
      // Let go on its own square: the finger only slid, and it meant this piece. A piece that was chosen before stays chosen.
      // It only chooses: a piece that is put back is never the target of the piece or card that waits.
      if (to === from && prior.selected !== source && !draft.chain && !draft.armed) { selected = inspected = null; tap(from); return; }
      drawMarks();
    },
  };
};
/** Only identify an explicit target. The flat keyboard grid and the tilted board have different centres. */
function describePoint(target: number | HTMLButtonElement): PointRule | null {
  if (!screen.hasAttribute('data-explore') || reading !== 'normal' || shown || draft.armed || choice.length
    || selected != null || inspected != null || arrangement || playingAction || scroll?.open
    || gauntletPrompt || trySpotlight || saveBlocked() || writer.warning || notice || checkLines(game.context, draft.position, player).mine
    || document.querySelector('dialog[open]')) return null;
  const pos = draft.position;
  if (typeof target === 'number') {
    const code = pos.board[target];
    if (!code) return null;
    const type = typeOf(code), side = colorOf(code);
    const entry = learningEntry({ kind: 'piece', type }, game.context, pos, side);
    return { name: entry.name, tag: (side ? 'Black' : 'White') + ' · ' + sqName(target),
      words: entry.short, picture: art.figure(type, side, game.rules) };
  }
  const item = resources.find(r => r.control === target);
  const image = target.querySelector('img');
  if (!item || !image) return null;
  const { subject, side } = item;
  const entry = learningEntry(subject, game.context, pos, side, item.card ?? undefined);
  const words = subject.kind === 'power' && side !== player ? opponentLines[subject.id] ?? entry.short : entry.short;
  const tag = subject.kind === 'power' ? (side === player ? 'Your power' : 'Their power')
    : target.dataset.cost === 'free' ? 'Free' : target.dataset.cost === 'copy' ? 'Copy a card' : 'Your card';
  return { name: entry.name, tag, words: gameWords(words), picture: image.cloneNode() as HTMLImageElement };
}

/** Only inspect a source. Routing the press through tap() could push a friendly piece. */
function choosePortrait(square: number | null) {
  coach?.interact(); gameHelp?.close(); names?.hide(false);
  lastActions = []; inspected = square; selected = thinking ? null : square; markFocus = undefined;
  notice = !thinking && square != null && !draft.options(square).length ? text.noMoves : '';
  update();
  if (square == null) { announce(text.choose); return; }
  const type = typeOf(draft.position.board[square]);
  const entry = learningEntry({ kind: 'piece', type }, game.context, draft.position, player);
  cue('mark', { piece: type });
  announce([entry.name, sqName(square), notice ? `${text.blocked}. ${blockedReason(draft, square)}` : '', entry.short].filter(Boolean).join(' '));
}
/** A finger that hits twice chose its piece once; it did not drop it again. */
const hits = hitTwice();
/** In the next turn the same square is a new choice, however fast the reply came. So is a piece that a free card just marked: nothing is chosen yet that a second hit could drop. */
const hitAgain = (square: number) => hits(square + 64 * game.history.length) && !(draft.open && draft.length > 0 && selected == null);
function tap(square: number, deliberate = true) {
  if (hitAgain(square)) return;
  const ownTurn = deliberate && !thinking && !ended && !playingAction;
  if (ended && gauntletPrompt) return;
  if (fault === 'art' || saveBlocked()) return; // a fault waits for recovery
  coach?.interact();
  const wasEnded = ended; skipBoard(); endSeal();
  cells.forEach(cell => cell.classList.toggle('square-error', false)); // a new tap ends the red edge of an earlier refusal
  if (ended && !wasEnded) return; // the last reply can end the game inside skipBoard: the result and its announcement keep their place (decision 129)
  lastActions = []; notice = ''; onlineGameNotice = undefined;
  if (arrangement && !ended) {
    if (arrangementLocked()) return;
    gameHelp?.close();
    const order = arrangement.order;
    if (!arrangement.pick(square)) { moveCursor(player * 56); announce(arrangeText.choose); return; }
    if (!onlineActive && arrangement.order !== order) save(true);
    board?.setPosition(arrangement.position(game.pos), game.context); update();
    announce(arrangement.error ?? (arrangement.selected === null ? arrangeText.instruction : arrangeText.selected)); return;
  }
  shown = armedResource() ?? null;
  gameHelp?.close();
  // Help is never modal: a board tap closes it and also acts.
  if (ended) reading = 'result';
  if (choice.length) clearChoice();
  const pos = draft.position, code = pos.board[square], source = draft.chain ? draft.previewMove!.from : selected;
  const enemy = !!code && colorOf(code) !== player;
  if (ownTurn) arena.target(square);
  if (source == null && inspected != null && !draft.length && !draft.armed && !ended && (!code || !enemy && square === inspected)) {
    inspected = null; update(); announce(text.choose); return;
  }
  const reason = refusalReason({ draft, player, inputLocked: thinking, lockedLine: lockedLine(), stagedLine: stagedLine() }, { kind: 'board', square, source });
  const refuseAt = (fallback: string) => refuse(reason?.line ?? fallback, square, reason);
  if (!ended && !thinking && !draft.open && !draft.chain && !enemy) { refuseAt(stagedLine()); return; }
  if (ended || thinking) {
    if (code) { inspected = square; selected = null; update(); announce(learningEntry({ kind: 'piece', type: typeOf(code) }, game.context, pos, colorOf(code)).short); }
    else refuseAt(ended ? text.final : fault ? sideText.computerFailed : thinking ? text.wait : text.staged);
    return;
  }
  if (source != null) {
    const options = draft.at(source, square);
    if (options.length) {
      if (!draft.armed && typeOf(draft.now.board[source]) === S && options.every(m => m.captures.length > 0)) {
        bite(source, square); return;
      }
      if (options.length > 1) { showChoice(square, options); return; }
      stage(options[0]); return;
    }
    if (reason?.code === 'power' || reason?.code === 'in-check' && !draft.chain && unsafeTarget(draft, source, square)) { refuseAt(reason.line); return; }
    if (draft.chain && !enemy) { refuseAt(refusalForTap(draft, source, square)); return; }
  }
  const own = draft.chain ? [] : draft.options(square);
  if (draft.armed && !own.length && !enemy) { refuseAt(refusalForTap(draft, source, square)); return; }
  // An armed mark, pawn change, returned piece or quake stages at its one square.
  if (draft.armed && own.length && own.every(isDirect)) { if (own.length > 1) showChoice(square, own); else stage(own[0]); return; }
  // The card asks for the piece that acts first, so a tap on its victim gets that answer, not the victim's own rule.
  if (draft.armed && enemy && source == null && !own.length && reason?.code === 'armed') { refuseAt(reason.line); return; }
  if (code) {
    inspected = square;
    if (own.length || colorOf(code) === player) {
      selected = !draft.armed && selected === square && (draft.length > 0 || square !== (trySpotlight?.square ?? gauntletRun?.lead)) ? null : square; if (selected == null) inspected = null; // a link scene keeps the piece it gave you
      const spoke = ownTurn && !enemy && !draft.armed && !draft.length && !draft.chain && arena.tap(square, typeOf(code));
      if (!spoke && selected != null && !freezeArmed()) cue('mark', { piece: typeOf(code), king: game.context.rules.kings[colorOf(code)]?.king ?? PLAIN_KINGS[colorOf(code)] });
      if (selected != null && !own.length) {
        notice = reason?.code === 'no-moves' ? text.noMoves : reason?.line ?? refusalForTap(draft, draft.armed ? null : square, square);
      }
    } else {
      // Legal targets (including direct cards) took priority. Reading a rule keeps a chain or armed action intact.
      if (!draft.armed && !draft.chain) selected = null;
      shown = null;
    }
    const short = learningEntry({ kind: 'piece', type: typeOf(code) }, game.context, pos, colorOf(code)).short;
    boardNotice = '';
    update();
    if (reason && notice && notice !== text.noMoves && gameHelp?.showRefusal(reason, cells[square], helpAvoid())) { boardNotice = notice; update(); }
    const rule = enemy && !onlineActive ? enemyRule(game.context, pos, square, short) : short;
    // The marks on the board, in words: where the chosen piece can go. It comes before the rule, so that a second press can cut the rule off.
    const where = selected === square ? whereLine(draft, square) : '';
    announce(`${nameOf(code)} ${sqName(square)}. ${[notice === text.noMoves ? `${text.blocked}. ${blockedReason(draft, square)}` : notice, where, rule].filter(Boolean).join(' ')}`);
  } else refuseAt(refusalForTap(draft, source, square));
}
/** One capture of a Beast chain. */
function bite(source: number, square: number) {
  const before = draft.position; draft.bite(source, square);
  const from = before.board[source] ? source : draft.captures.at(-2)!;
  afterStage(before, { from, to: square, captures: [square] });
}
function stage(move: Move) {
  if (gauntletPrompt) screen.querySelector('.play-toast')?.remove();
  // A choice button stages as a board tap does: it ends a Replay or an animation first (review finding, decision 127).
  coach?.interact(); skipBoard();
  const card = armedResource(), before = draft.position; draft.stage(move);
  // A played card travels to its square; the card in the hand shows it as spent.
  // Paper's board opens the painting itself for some cards; in Pixel every card goes from the hand to its square.
  if (card?.card != null && card.control.dataset.carried === undefined && (pixel() || !(boardHost.dataset.engine === 'papercraft' && pieceView !== 'symbols' && decreeOf(move)))) { const box = cells[move.to].getBoundingClientRect(); endCardFlight(); endCardFlight = cardFly(card.control, screen, box.left + box.width / 2, box.top + box.height / 2, box.width, move.power === "freeze"); }
  afterStage(before, move);
}
// Wait for the account lock before presenting a draft or a completed Undo. Leaving the
// page cancels a queued write. A newer edit, a new turn or navigation retires the paint.
let editVersion = 0;
function showSavedEdit(paint: () => void) {
  if (!onlineActive || !people) { save(true); paint(); return; }
  const version = ++editVersion, owner = screen, turn = draft;
  void people.saveDraft().then(() => {
    if (version === editVersion && owner.isConnected && screen === owner && draft === turn && !ended && !thinking) paint();
  });
}
function afterStage(before: Position, move: Move) {
  if (dropping && !off() && !move.captures.length && !move.power && !move.swap && !move.shove && !move.castle && !move.promo && move.from !== move.to) dropped.add(move);
  const now = draft.now; shown = null; resources.forEach(r => { r.hint = undefined; });
  lastActions = [...draft.steps, ...(draft.previewMove ? [{ before: draft.now, move: draft.previewMove }] : [])];
  // A Haste or Rage second move belongs to the same piece: keep it selected.
  selected = draft.chain ? draft.previewMove!.from : draft.open && now.haste !== undefined && now.rage !== 3 ? now.haste : null;
  const preview = draft.position, landed = preview.board[move.to];
  inspected = landed && colorOf(landed) === player ? move.to : null;
  staged = true; silentStage = move.power === 'freeze';
  drama.staged(game.context, before, move, preview);
  showSavedEdit(() => {
    const after = onlineActive ? draft.position : preview;
    void animate(before, move, after, !onlineActive).then(() => { if (move.power && draft.now === after && !thinking && !ended && !off()) rally(move.to); });
    const action = playingAction;
    const panel = () => {
      update();
      const hint = keyed && draft.canFinish ? onlineActive ? text.sendHint : text.commitHint : '';
      const checking = !onlineActive && after.turn !== player && game.context.inCheck(after) && draft.canFinish;
      if (checking && boardStyle === 'paper' && pieceView !== 'symbols') {
        prepareMate(() => !ended && draft.now === after && !draft.legal.length);
      }
      const state = checking ? 'Check. End turn, or undo.' : controls.state.textContent;
      const reason = !onlineActive && controlReason(game.context, before, move);
      const more = draft.chain ? whereLine(draft, draft.previewMove!.from) : '';
      // The Beast exercise needs three captures: its own count, not "another capture is optional".
      const count = draft.chain && gauntletRun?.sealLine?.(draft, selected)?.join(' ');
      announce([count || stepLines().at(-1), state, more, reason, hint].filter(Boolean).join(' '));
    };
    if (!onlineActive && action && boardHost.dataset.engine === 'papercraft' && !keyed && replyMotion() && pieceView !== 'symbols'
      && (move.captures.length || boardStyle === 'paper' && decreeOf(move))) {
      board?.mark({ rings: [], paths: [], steps: [] });
      const caught = earlyPress(screen);
      afterStrikeFrame(boardBox, () => { if (playingAction === action && staged) panel(); caught(); });
    } else panel();
  });
}
/** A card is played and a move is still free. When the picture of the card has gone, the pieces that can move jump once, from the card outward. */
function rally(from: number) {
  const waits = new Map<number, number>();
  for (const { power, pass, from: square } of draft.legal) if (!power && !pass && !waits.has(square)) waits.set(square, (5 + Math.min(3, Math.floor(Math.max(Math.abs(square % 8 - from % 8), Math.abs((square >> 3) - (from >> 3))) / 2))) * POSE);
  board?.rally?.(waits);
}
/** Play one action on the board. Resolves when its playback ends (a board tap ends it at once). */
function animate(before: Position, move: Move, after: Position, marksInUpdate = false): Promise<unknown> {
  if (!board) return Promise.resolve();
  nextMarksAt = 0;
  checkShown = false; cancelCheckPulse();
  const action: NonNullable<typeof playingAction> = playingAction = { before, move }; endSeal();
  beat?.cancel(); casting?.cancel(); board.setPosition(before, game.context);
  const turned = !move.pass && before.turn !== after.turn && game.context.inCheck(after);
  // The list of the position that the page already keeps (the game's, or the staged turn's) is not built again.
  const replies = () => after === game.pos ? game.legal : after === draft.now ? draft.legal : game.context.legalMoves(after);
  // A staged check gets the same cue even when there is no reply. Only a committed mate goes straight to the result.
  const checkCue = turned ? (draft.length || replies().length ? finalCheckCue : drawCheckIn)
    : !move.pass && newCheck(before, after) ? drawCheckIn : undefined;
  // The marks follow the landed move: a check that ends or starts shows at the landing.
  const done = board.play(move, after, () => { action.landed = after; scroll?.update(); checkCue?.(after); drawMarks(); if (playingAction === action) castBeat(move, before); }, dropped.has(move)).catch(error => { refuse(String(error)); }).finally(() => {
    if (playingAction === action) {
      playingAction = null;

      if ((draft.chain || draft.open && draft.now.haste !== undefined) && motion !== 'off' && pieceView !== 'symbols' && !calm()) { nextMarksAt = performance.now() + time(260); later(262, () => drawMarks()); }
      drawMarks();
    }
  });
  // A local tap updates the turn panel with its own marks. Only project them once.
  if (!marksInUpdate) drawMarks();
  return done;
}
function canShowNames() {
  return !!screen?.hasAttribute('data-explore') && !playingAction && !arrangement && !saveBlocked();
}

/** Reuse the same focus target. Replay never changes the position. */
function rewindAction(replay: boolean) {
  const button = controls.undo;
  const mode = replay ? 'replay' : 'undo';
  if (button.dataset.action === mode) return;
  button.dataset.action = mode;
  button.replaceChildren(tableMark(mode), el('span', 'play-turn-action-label', replay ? text.replay : text.undo));
}
/** Undo takes back a step of the unfinished turn. Only a puzzle still plays the reply again with the same key. */
function undoOrReplay() {
  const state = undoReplayState(draft.length, replySteps.length, thinking || ended || !!fault || !!arrangement || saveBlocked());
  if (!state.enabled) return;
  if (state.replay) replayReply(); else undo(document.activeElement === controls.undo);
}
function replayReply() {
  if (!board || boardReplay.running) return;
  closeFloating(false);
  lastActions = replySteps.map(({ before, move }) => ({ before, move }));
  if (!replyMotion()) {
    // A second look must work with all animation off. Keep the player's selection.
    screen.dataset.traceReply = 'true';
    drawMarks();
    announce(replyText());
    return;
  }
  void playReply(replySteps, board);
}
function replyMotion() { return !calm() && motion !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches; }
/** Live playback draws a new check in; a manual Replay shows it at once. */
function playReply(steps: readonly ReplayStep[], view: Board, live = false) {
  const own = generation;
  beat?.cancel(); casting?.cancel(); endSeal(); screen.dataset.replaying = 'true';
  return boardReplay.play(steps, view, game.context, () => own === generation && board === view,
    () => { playingAction = null; view.setPosition(draft.position, game.context); screen.dataset.replaying = 'false'; drawMarks(); },
    (pos, step) => { if (step) casting?.cancel(); playingAction = step ? { before: pos, move: step.move, again: !live } : null; drawMarks(); },
    step => { if (playingAction) playingAction.landed = step.after; if (live) scroll?.update(); if (live && newCheck(step.before, step.after)) drawCheckIn(step.after); drawMarks(); if (playingAction?.move === step.move && pieceView !== 'symbols') castBeat(step.move, step.before); })
    .catch(error => refuse(String(error)));
}
/** A card's finale where it changed the board, for both players (cast.ts); none on a hidden page or after the game end. */
function castBeat(move: Move, before: Position) {
  casting?.cancel();
  const cast = document.hidden || ended || (boardHost.dataset.engine === 'papercraft' && pieceView !== 'symbols' && decreeOf(move)) ? undefined : castOf(move, before);
  casting = cast && castIn(cast.family, cast.squares.map(square => cells[square]), () => [...detail.querySelectorAll('.play-turn-state'), nodes.title]);
}
/** A page that becomes hidden ends the beat: a quick tab switch does not resume it part drawn. */
function castHidden() { if (document.hidden) casting?.cancel(); }
/** A move gives a new check: also on the side that does not move now (Haste). */
function newCheck(before: Position, after: Position) {
  const king = stateMarks(game.context, after).check;
  return king != null && king !== stateMarks(game.context, before).check;
}
function undo(focused = false) {
  if (!draft.length || thinking || ended || saveBlocked()) return;
  hits(-1);
  const before = draft.position, chain = draft.previewMove;
  const move = chain ? { ...chain, from: chain.captures.at(-2) ?? chain.from } : draft.steps.at(-1)?.move;
  gameHelp?.close();
  skipBoard(false); clearChoice(); draft.undo(); checkShown = false; shown = null; resources.forEach(r => { r.hint = undefined; }); selected = draft.chain ? draft.previewMove!.from : null; inspected = null; notice = '';
  lastActions = [...draft.steps, ...(draft.previewMove ? [{ before: draft.now, move: draft.previewMove }] : [])];
  if (move) drama.undone(game.context, move, draft.position);
  showSavedEdit(() => {
    board?.setPosition(draft.position, game.context); update(); announce(text.undone);
    // The first turn has no reply to replay, so the button goes. An online turn paints late: take no focus from another control.
    // A hidden Undo keeps its rectangles (visibility: hidden in tray.css), so ask whether it can be seen.
    if (focused && !(controls.undo.checkVisibility?.({ visibilityProperty: true }) ?? controls.undo.getClientRects().length > 0) && [document.body, controls.undo].includes(document.activeElement as HTMLElement)) cells[cursor]?.focus({ preventScroll: true });
    rewindStep(before, move);
  });
}
function rewindStep(before: Position, move?: Move) {
  if (!move || move.power === 'freeze') return;
  cue('rewind'); pulse('tick');
  edgeLight(controls.undo, { width: 2.2, reverse: true });
  const arrow = controls.undo.querySelector<SVGElement>('svg');
  if (!pixel() || off()) tween(460, t => { if (arrow) arrow.style.transform = `rotate(${-360 * t}deg)`; }, { curve: ease.back });
  const code = before.board[move.to];
  if (!code || move.from === move.to || !draft.position.board[move.from] || colorOf(code) !== colorOf(draft.position.board[move.from]) || reducedMotion()) {
    cue('knock'); pulse('medium'); return;
  }
  // Pixel: the drawn figure itself goes back on the board, in its own size and pixels.
  if (!off() && board?.back?.(move.to, move.from)) {
    rewind = tween(TIMES.drop.pixel, () => {}, { done: () => { rewind = undefined; cue('knock'); pulse('medium'); } });
    return;
  }
  const position = structuredClone(draft.position), from = at(cells[move.to]), to = at(cells[move.from]);
  const piece = nameOf(code).toLowerCase(), side = colorOf(code);
  const width = cells[move.from].offsetWidth;
  const sprites = Array.from({ length: 4 }, (_, i) => {
    const ghost = pieceView === 'symbols' ? image(code) : figure(typeOf(code) === K ? kingFile(side) : `${piece}-${side ? 'b' : 'w'}`);
    ghost.className = 'play-rewind';
    Object.assign(ghost.style, { width: `${width}px`, left: `${from.x}px`, top: `${from.y}px`, opacity: String(i === 3 ? 1 : .24 + i * .05) });
    screen.append(ghost); return ghost;
  });
  position.board[move.from] = 0; board?.setPosition(position, game.context);
  const paint = (t: number) => sprites.forEach((ghost, i) => {
    const at = ease.EASE(Math.max(0, t - (3 - i) * .11));
    ghost.style.transform = `translate3d(${(to.x - from.x) * at}px, ${(to.y - from.y) * at}px, 0)`;
  });
  paint(0);
  rewind = tween(215, (_, t) => paint(t), { done: () => {
    rewind = undefined; sprites.pop()?.remove(); board?.setPosition(draft.position, game.context); drawMarks();
    cue('knock'); pulse('medium');
    sprites.forEach((sprite, i) => tween(160 - i * 35, t => { sprite.style.opacity = String((.24 + i * .05) * (1 - t)); }, { done: () => sprite.remove() }));
  } });
}
function showChoice(square: number, options: Move[]) {
  if (options.every(move => move.promo != null) && gameHelp) {
    const revision = shownRevision; // a choice made after the game ends or the online turn changes must not stage
    gameHelp.openPromotion(options, cells[square], player, move => { promoting = []; if (ended || shownRevision !== revision) return; stage(move); moveCursor(square); }, () => { promoting = []; selected = inspected = null; update(); });
    promoting = options; paintClock();
    announce(text.promote); return;
  }
  choice = options; choiceSquare = square; choiceBox.replaceChildren();
  // The choice shows in the reading area with short labels, so it covers no square and each choice is in reach (reading decision 22).
  if (options.some(m => m.shove) && options.some(m => !m.shove)) {
    choiceBox.append(targetChoice(sqName(square), action => { const m = choice.find(m => action.toLowerCase() === (m.shove ? 'push' : 'capture'))!; clearChoice(); stage(m); cells[square].focus(); }));
  } else {
    const group = el('section', 'kd-target-choice'); group.setAttribute('aria-label', choicePrompt(options));
    for (const m of options) {
      const pick = button(choiceLabel(draft.now, m, cards(player)), { onPress: () => { clearChoice(); stage(m); cells[square].focus(); } });
      if (m.drop) pick.prepend(art.figure(m.drop, player, game.context.rules));
      group.append(pick);
    }
    choiceBox.append(group);
  }
  const cancel = closeX('Cancel action choice', () => { clearChoice(); selected = inspected = null; update(); cells[square].focus(); });
  cancel.classList.add('play-choice-cancel'); choiceCancel = cancel;
  update(); choiceBox.querySelector<HTMLButtonElement>('button')?.focus(); announce(`${choicePrompt(options)} ${sqName(square)}.`);
}
function stepLines(): string[] {
  return draftSentences(draft, cards(player));
}
function recordLine(before: Position, move: Move, computer: boolean) {
  const hand = cards(computer ? cpu() : player);
  const named = !!move.power && computer && !onlineActive && !gauntletActive && !trySpotlight;
  const moveLine = sentence(before, move, computer, hand, named, named ? rivalName() : undefined);
  if (onlineActive || (move.power !== 'control' && move.power !== 'mimic')) return moveLine;
  return [moveLine, controlReason(game.context, before, move)].filter(Boolean).join(' ');
}
/** The sentence of a whole turn from history entry `start`: each step, with no pass. */
const turnText = (start: number, computer: boolean) => game.history.slice(start).filter(h => !h.move.pass).map(h => recordLine(h.pos, h.move, computer)).join(' ');
const turnActions = (start: number): MarkAction[] => game.history.slice(start).filter(h => !h.move.pass).map(h => ({ before: h.pos, move: h.move }));
async function sendOnline(sealed: boolean) {
  const checkWasInFlight = playingAction && game.context.inCheck(draft.position);
  selected = inspected = null; skipBoard(); // as against the Bot: the figure still speaks for a blow that has not landed
  if (checkWasInFlight && !checkShown && game.context.status(draft.position) === 'playing') finalCheckCue(draft.position); // the mate brings its own horn
  passTurn(true, sealed);
  await people?.controller?.send();
}
async function finish() {
  gameHelp?.close();
  if (arrangement && !ended) {
    if (!arrangement.canReady || arrangementLocked() || fault || saveBlocked()) return;
    if (onlineActive) { await people?.controller?.ready(arrangement.order); return; }
    const placed = arrangement.position(game.pos);
    // The two orders can together let White win on his first turn (first-turn.ts): both stay, and the cards are dealt again.
    if (game.rules.hands[0].length && wonAtOnce(placed, game.rules)) {
      const { kings } = game.rules, type = gameType(game.rules);
      game = new Game(undefined, dealAgain(() => rulesFor(type, Math.random, { ...playedOptions, king: kings[player] ?? playedOptions.king, opponentKing: kings[player ^ 1] ?? undefined }, player), rules => wonAtOnce(placed, rules)));
    }
    game.load(placed); arrangement = undefined;
    draft = new DraftTurn(game); selected = inspected = null;
    if (save(true)) store(ARRANGE_KEY, 'null');
    board?.setPosition(game.pos, game.context); layout(); update();
    if (game.pos.turn === cpu()) void reply(); else announce(text.ready);
    return;
  }
  // The seal is for a turn that keeps the game going and is more than a free action (a game end has its own moment).
  const sealed = !freeText() && game.context.status(draft.position) === 'playing';
  if (onlineActive) {
    if (!draft.canFinish || choice.length || thinking || ended) return;
    if (onlineState?.draw === 'theirs') onlineDecision('send', controls.finish, onlineState);
    else await sendOnline(sealed);
    return;
  }
  if (!draft.canFinish || choice.length || thinking || ended || saveBlocked()) return;
  const turnAt = clock ? performance.now() : 0;
  // A quick turn always counts its move: at zero the clock itself comes here.
  if (clock && !clock.eachTurn && clock.expired(turnAt)) { timeOut(); return; }
  const checkWasInFlight = playingAction && game.context.inCheck(draft.position);
  skipBoard(); const mine = game.history.length; if (draft.commit().at(-1)!.pass) board?.setPosition(game.pos, game.context); last = turnText(mine, false); lastActions = turnActions(mine); selected = inspected = null; notice = ''; shown = null;
  if (clock) flashGain(clock.turnEnd(turnAt).gainedMs);
  clearChoice(); save(true); coach?.committed();
  if (firstMatch() && !gauntletActive && !trySpotlight && !battleAt(game)) { matchPlayed = true; store(GAME_KEY, setup); }
  if (matchIsNew) { newsTold(matchIsNew); matchIsNew = undefined; }
  drama.committed(game, mine);
  // A Daily Puzzle judges the turn: the Bot does not reply and the game end has no result card.
  if (gauntletActive && gauntletRun?.turnDone?.(game)) { draft = new DraftTurn(game); update(); return; }
  if (game.status !== 'playing') { showResult(); return; }
  if (checkWasInFlight && game.inCheck && !checkShown) finalCheckCue(game.pos);
  passTurn(true, sealed); void reply(); announce(text.sent);
}
/** The computer's turn: after End turn, or after Continue when the computer is to move. */
async function reply() {
  thinking = true; acting = ''; fault = null; holdCoach(true); update();
  drama.thinking();
  // A Try again continues the same computer turn: its start is the end of the player's last turn.
  const own = generation; let start = game.history.length;
  while (start > 0 && game.history[start - 1].pos.turn === cpu()) start--;
  let played: Promise<unknown> = Promise.resolve();
  try {
    // The page closed on his offer: he holds the crown out again, before he thinks.
    if (crown?.open && await crownAnswered(own, crown.at, true)) return;
    while (game.pos.turn === cpu() && game.status === 'playing' && own === generation) {
      const current = game, before = game.pos, thinkStart = performance.now();
      const options = gameBotOptions(current, gauntletSkill ?? SKILLS[gameLevel], undefined, gauntletPolicy);
      const result = await engine.think(current, options);
      if (own !== generation || game !== current || game.pos !== before) return;
      coach?.botThought(before, options, result); // in a game with no king and no card the coach can take this search in place of its own
      const m = legalBotMove(current, result.move);
      if (!m) throw new Error(text.computerFailed);
      if (game.history.length === start && normalBotMatch()) {
        const at = crownTurn(battleAt(current), crownOffer(current, { kind: 'bot', bot: cpu(), thought: result, askedAt: crown?.at }));
        if (at !== null && await crownAnswered(own, at)) return;
        if (own !== generation || game !== current || game.pos !== before) return;
      }
      // Friendly and Focused take a human think pause before the first action of a reply (ai/pace.ts).
      if (!gauntletSkill && game.history.length === start && pacedReplies()) {
        const due = paceWaitMs(botPaceMs(SKILLS[gameLevel], current.legal.length, options.candidates?.seed ?? 0), performance.now() - thinkStart);
        if (due) await new Promise<void>(resolve => { later(due, resolve); });
        if (own !== generation || game !== current || game.pos !== before) return;
      }
      // A second move of the reply waits until the board has shown the first.
      await played; if (own !== generation) return;
      if (game.history.length > start && !calm() && pieceView !== 'symbols') await new Promise<void>(resolve => { later(260, resolve); });
      if (own !== generation || game !== current || game.pos !== before) return;
      game.play(m); last = turnText(start, true); lastActions = turnActions(start);
      // A capture or displacement ends the inspection. Never select the replacement.
      if (inspected != null && before.board[inspected] !== game.pos.board[inspected]) inspected = null;
      // The whole reply is saved before its playback ends: a reload then shows it as done.
      if (game.pos.turn !== cpu() || game.status !== 'playing') save(false);
      drama.replied(current.context, before, m, game.pos);
      const card = m.power && !calm() && rivalCard();
      // A pass changes no square: show its end of marks at once.
      if (m.pass) { casting?.cancel(); board?.setPosition(game.pos, game.context); played = Promise.resolve(); }
      else if (card && board) {
        checkShown = false; playingAction = { before, move: m };
        const view = board, after = game.pos;
        const flight = card(view, () => own === generation && board === view, skipBoard,
          () => animate(before, m, after), () => view.setPosition(after, current.context));
        endCardFlight = flight.skip;
        played = flight.done.finally(() => { if (endCardFlight === flight.skip) endCardFlight = () => {}; });
      } else played = animate(before, m, game.pos);
      // The computer acts: the reading area follows the step that plays (design section 4).
      if (!m.pass) {
        const hand = cards(cpu()), actor = m.power && !gauntletSkill ? rivalName() : undefined;
        acting = [...effectEndLines(game.context, before, m, game.pos, player), sentence(before, m, true, hand, !gauntletSkill, actor)].join(' '); update();
      }
    }
    if (own !== generation) return;
    // The think loop ends here: the coach grades the player's last turn while the board plays the reply.
    holdCoach(false);
    const deadline = game.status !== 'playing' ? armResult(() => { if (own === generation) endReply?.(); }) : undefined;
    if (game.status === 'checkmate' && screen.isConnected && boardStyle === 'paper' && pieceView !== 'symbols') prepareMate(() => own === generation && !ended);
    // The status changes when the board has shown the reply, not before (fault C2). A board tap ends both at once.
    endReply = () => {
      endReply = null; if (own !== generation) return;
      thinking = false; acting = ''; notice = ''; playingAction = null; draft = new DraftTurn(game); replySteps = lastReplySteps(game, cpu());
      if (game.status !== 'playing') { showResult(deadline); return; }
      // A tap during the search chooses a piece, never a move. The new draft supplies its legal targets.
      if (inspected != null && colorOf(game.pos.board[inspected]) === player) selected = inspected;
      passTurn(false); update();
      // With all animation off the Bot's piece only stands on a new square: the still arrow of Replay shows its way.
      if (replySteps.length && !replyMotion()) { screen.dataset.traceReply = 'true'; drawMarks(); }
      announce(`${replyText()} ${openingWords(game.inCheck ? text.check : text.ready)}`);
    };
    await played; if (own === generation) endReply?.();
  } catch {
    // The computer keeps its turn: the player cannot move for it. The last save stays (launch decision 12).
    if (own !== generation) return;
    holdCoach(false); acting = ''; fault = 'computer'; update(); announce(`${sideText.computerFailed} ${sideText.staysSaved}`); focusFault();
  }
}
/** The Bot king holds out his crown in place of his move. True: the match is over, or the player left it. */
async function crownAnswered(own: number, at: number, again = false): Promise<boolean> {
  const scene = await import('../crown/offer').catch(() => null);
  if (own !== generation) return true;
  if (!scene) { crown = { at }; return false; }
  crown = { at, open: true }; save(false);
  const side = cpu(), view = board, square = findKing(game.pos.board, side), symbols = pieceView === 'symbols';
  const taken = await new Promise<boolean>(resolve => {
    const answer = (yes: boolean) => { crownScreen = undefined; if (own === generation) resolve(yes); };
    const offer = scene.openCrownOffer({
      board: boardHost, king: game.rules.kings[side]?.king, side, name: rivalName(), motion, sound,
      mode: symbols ? 'symbols' : boardStyle, onAccept: () => answer(true), onDecline: () => answer(false),
      // The one place for the pose of a Pixel king who offers his crown. Until it is drawn he uses the pose of a resignation.
      pixelPose: phase => { if (board === view && square >= 0) { if (phase === 'hold') view?.crown?.(square, 'yield'); if (phase === 'return') view?.crown?.(square, 'rise'); if (phase === 'clear') view?.setPosition(game.pos, game.context); } },
    });
    crownScreen = offer;
    if (again) offer.restore();
  });
  crown = { at };
  if (taken) takeCrown(); else save(false);
  return taken;
}
/** The player takes the crown: the match ends as his win, with the fall of a mated king. */
function takeCrown() {
  holdCoach(false); draft = new DraftTurn(game); acting = ''; notice = ''; resigned = cpu(); liveGame = false; stopGameTime();
  save(true);
  showResult();
}
/** The king of the losing side lies on the board: a checkmate, or a crown that the Bot gave up. */
function fallen() { return game.status === 'checkmate' || resigned === cpu(); }
/** The clock runs only while the board takes the player's input: no playback, no Bot Brain turn, no dialog, no open cards of the rival, no hidden page. */
const clockRuns = () => !!clock && !ended && !thinking && !arrangement && !fault && !saveBlocked() && !playingAction && !boardReplay.running && enteredAt !== undefined
  && !document.hidden && !document.querySelector('dialog[open]') && !(shown && shown === rivalGroup) && game.pos.turn === player && shell.route.place === 'game' && !!screen?.isConnected;
/** The time in a game against a person: yours beside the turn message, theirs in the top strip. It paints again when its words change. */
function paintOnlineClock(state: PeopleState) {
  clearTimeout(turnClockTick);
  const { left, mine } = state.clock, side = screen.querySelector<HTMLElement>('.opponent-clock'), own = !!screen.querySelector('.play-player-side');
  const words = left == null || left <= 0 || ended || state.phase === 'checking' || state.phase === 'sending' ? null : timeLeft(left);
  if (side) {
    const theirs = words && !mine ? words.short.replaceAll(' ', '\u00a0') + '\u00a0left' : '';
    // With cards or powers the lower seat has no label with your side, so this strip names the clock owner.
    statusParts(side, theirs && !own ? ['They have ' + theirs] : [player ? 'White' : 'Black', theirs]);
    if (theirs) { side.setAttribute('role', 'timer'); side.setAttribute('aria-label', `They have ${words!.full} left`); }
    else { side.removeAttribute('role'); side.removeAttribute('aria-label'); }
  }
  turnClock.hidden = !words || !mine;
  if (!words) return;
  const soon = urgent(left!) && state.view?.speed !== 'live';
  turnClock.dataset.soon = String(soon);
  turnClock.setAttribute('aria-label', `${soon ? 'Due soon. ' : ''}You have ${words.full} left`);
  const time = el('span', 'turn-clock-time', words.short); time.append(el('span', 'turn-clock-left', ' left'));
  turnClock.replaceChildren(tableMark('clock'), time, ...soon ? [el('small', '', 'Due soon')] : []);
  turnClockTick = window.setTimeout(() => {
    if (!onlineActive || !screen.isConnected) return;
    const now = people?.controller?.state();
    if (now?.clock.left == null || now.clock.left <= 0) update(); else paintOnlineClock(now);
  }, words.next);
}
/** Your time stays beside the turn message, a selected piece, a choice and a draw offer. The text runs around it. An open power or card needs the whole width. */
function placeTurnClock(view: HTMLElement) {
  if (turnClock.hidden || shown && !draft.armed) return;
  const tools = view.querySelector('.play-bhead-tools, .play-head-tools');
  if (tools) tools.prepend(turnClock);
  else (view.querySelector('.play-narr-copy, .play-bhead, .play-head') ?? view).prepend(turnClock);
}
/** After your turn, "Next game" names the next opponent. Without another game that waits, the buttons stay as they are. */
function offerNextGame(view: NonNullable<PeopleState['view']>, watching: boolean) {
  const key = `${view.game_id}.${view.revision}`;
  if (watching && nextUpFor !== key) {
    nextUpFor = key; nextUp = undefined;
    // A failed look leaves Home as the way on.
    void people?.waitingGames(view.game_id).then(games => { if (nextUpFor === key) { nextUp = games[0]; paintNextGame(); placeWords(); } }, () => {});
  }
  paintNextGame();
}
function paintNextGame() {
  const onward = screen?.querySelector<HTMLButtonElement>('.play-next-game');
  if (!onward) return;
  const offered = screen.hasAttribute('data-watching') && !asked ? nextUp : undefined; // a question comes first: one gold button
  onward.hidden = !offered; screen.toggleAttribute('data-next', !!offered); screen.querySelector('.play-wait-home')!.classList.toggle('play-home-tool', !!offered);
  onward.querySelector('.next-name')!.textContent = offered?.name ?? '';
  onward.setAttribute('aria-label', `Next game ${offered?.name ?? ''}`);
}
/** The offer can be old at the tap, so the list is read again: the named game, the next one that waits, or Home. */
async function openNextGame() {
  const offered = nextUp, from = shell.route.place === 'online' ? shell.route.entry : undefined, page = screen;
  if (!people || !offered || !from || findingNext) return;
  const here = () => onlineActive && page === screen && page.isConnected && page.hasAttribute('data-watching');
  findingNext = true;
  try {
    const games = await people.waitingGames(from);
    if (!here()) return;
    const next = games.find(game => game.id === offered.id) ?? games[0];
    if (next) { shell.go({ place: 'online', entry: next.id }); return; }
    nextUp = undefined; home(true);
    shell.settled(() => people?.host.toast(personText.noNextGame));
  } catch { if (here()) showGameMessage('Your games cannot load. Check your connection and try again.'); }
  finally { findingNext = false; }
}
/** Both sides have played one turn: from now the player's time counts (the free first turn, as in deadline.ts). */
const bothPlayed = () => game.history.some(h => h.pos.turn === player) && game.history.some(h => h.pos.turn !== player);
function clockFrame() {
  if (!clock) return;
  const now = performance.now();
  if (!clock.started && game.pos.turn === player && bothPlayed()) clock.start();
  clock.setRunning(clockRuns(), now);
  const tick = clock.tick(now);
  if (tick.low && !wasLow) { if (tick.leftMs > 5000) cue('tick', { volume: .7 }); pulse(clock.eachTurn ? 'light' : 'warn'); }
  // The last five seconds knock one by one, and zero has its own bell.
  // `tockAt` keeps the second over a pause, so a dialog or a slow move does not knock again. The bell waits, as the quick turn does, until the board takes input.
  const second = Math.max(0, Math.ceil(tick.leftMs / 1000));
  if (second > 5) tockAt = -1;
  else if (second !== tockAt && !ended && liveGame && (second ? clock.running : !clock.eachTurn || clockRuns())) { tockAt = second; cue(second ? 'tock' : 'timeUp', { volume: .6 }); }
  if (wasLow && !tick.low) clockNode?.querySelector('.play-clock-say')!.replaceChildren(); // the next turn says its marks again
  wasLow = tick.low;
  for (const mark of tick.crossed) if (clockNode) clockNode.querySelector('.play-clock-say')!.textContent = `${clockWords(mark)} left.`;
  paintClock();
  if (clock.running && now - clockSavedAt > 5000) { clockSavedAt = now; if (liveGame && !onlineActive) save(false); }
  // A quick turn decides at zero only while the board takes input: a move that lands now is still in time.
  if (clock.eachTurn && tick.leftMs <= 0 && (!clockRuns() || playAtZero())) return;
  if (tick.expired && !ended && liveGame) timeOut();
}
/** The time of a quick turn is over: play what stands on the board, one step per call. False: nothing stands there. */
function playAtZero(): boolean {
  if (zeroStep) return true;
  const step = atZero(draft, choice.length ? choice : promoting);
  if (!step) return false;
  zeroStep = true;
  try {
    if (scroll?.looking) scroll.close(false); // the turn ends on the real board, never on an old one
    gameHelp?.close(); clearChoice();
    if (step.do === 'bite') bite(step.source, step.square);
    else if (step.do === 'stage') stage(step.move);
    else {
      void finish();
      // A move that ends the match has its result: no line over it.
      if (game.status === 'playing') showGameMessage(text.timePlayed, { quiet: true });
    }
  } finally { zeroStep = false; }
  return true;
}
/** The player's clock ran out: the game ends as a loss, "Out of time." */
const timeOut = () => concede(true);
function paintClock() {
  if (!clock || !clockNode) return;
  const left = clock.leftAt(performance.now()), time = clockNode.querySelector('.play-clock-time')!, face = clockFace(left, !clock.eachTurn);
  if (time.textContent !== face) time.textContent = face;
  gameHelp?.showTime(face, left <= clock.lowMs);
  if (!clockNode.dataset.gain) {
    const cap = clockNode.querySelector('.play-clock-cap')!;
    const caption = !clock.started && !ended ? text.clockFree : clock.running ? 'Running' : text.clockPaused;
    if (cap.textContent !== caption) cap.textContent = caption;
  }
  clockNode.dataset.low = String(left <= clock.lowMs);
  clockNode.dataset.running = String(clock.running);
  clockNode.dataset.free = String(!clock.started && !ended);
  clockNode.dataset.over = String(ended && left <= 0);
  if (clock.eachTurn) lastSeconds(boardBox, cells, clock.running && left <= clock.lowMs);
}
/** The increment shows beside the clock for half a second when a turn ends. */
function flashGain(ms: number) {
  if (!clockNode || ms <= 0) return;
  const node = clockNode, cap = node.querySelector('.play-clock-cap')!;
  cap.textContent = incrementFlash(ms); node.dataset.gain = 'true';
  setTimeout(() => { delete node.dataset.gain; if (node === clockNode) paintClock(); }, 500);
}
function buildClock(): HTMLElement {
  const node = el('div', 'play-clock'), row = el('span', 'play-clock-row'), icon = el('span', 'play-clock-icon'), say = el('span', 'play-clock-say kd-sr');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 21h12M7 3v3.5L12 12l-5 5.5V21M17 3v3.5L12 12l5 5.5V21"/></svg>';
  say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
  const cap = el('span', 'play-clock-cap', text.clockFree);
  row.append(icon, el('span', 'play-clock-time'));
  node.setAttribute('role', 'timer'); node.setAttribute('aria-label', text.clockLabel);
  node.append(el('span', 'play-clock-owner', text.clockLabel), row, cap, say);
  return node;
}
/** A continued link has no spotlight. Its first position still identifies the exercise. */
function normalBotMatch() {
  return !onlineActive && !gauntletActive && !trySpotlight && !isTryScene(toFen(game.history[0]?.pos ?? game.pos));
}
/** A reload can interrupt the final animation before the result card is drawn. */
function rememberSoloResult() {
  if (onlineActive || gauntletActive) return;
  const record = snapshot(draft, resigned, player), at = markResult(record);
  if (at === undefined) return;
  if (secondTry(game.history)) return;
  const end = rivalEnding(game, player, resigned, timedOutGame);
  if (end) resultScore = countRival(at, rivalName(), end);
  if (!battleAt(game)) countOffer(gameLevel, end === 'win', gameType(game.rules));
}
/** The player's side ends the game: Resign, or a clock with no time left (`onTime`: the result reads "Out of time."). */
function concede(onTime: boolean) {
  gameHelp?.close(); if (ended) return; // to close the promotion sheet draws the page, and that frame can end the match on time
  generation++; engine.cancel(); holdCoach(false); board?.skip(); thinking = false;
  if (onTime) { casting?.cancel(); clearChoice(); selected = inspected = null; }
  while (draft.length) draft.undo(); draft.armed = null; shown = null; board?.setPosition(game.pos, game.context);
  arrangement = undefined;
  ended = true; resigned = player; timedOutGame = onTime; liveGame = false; stopGameTime(); if (!gauntletActive && !battleAt(game) && !secondTry(game.history)) countGame(gameType(game.rules));
  if (save(true)) store(ARRANGE_KEY, 'null');
  if (normalBotMatch()) rememberSoloResult();
  resultCause = resultLine(); reading = 'result'; update(); focusResult(); announce(`${replyText()} ${spokenResult()}`);
  cue('defeat');
  drama.ended(game, onTime ? 'timeout' : 'resignation');
}
let clearGlint: (() => void) | undefined;
function cancelCheckPulse() { checkFrame?.cancel(); checkFrame = undefined; checkPulse = null; clearGlint?.(); clearGlint = undefined; }
let checkShown = false;
function finalCheckCue(pos: Position) {
  checkShown = true;
  cue(pos.turn === player ? 'check' : 'giveCheck', { volume: .69 }); pulse('warn');
  // One Hop's portrait is the player's Queen. Mark the checked King on the board
  // before changing the sentence, without shaking the Queen or measuring her seat.
  if (gauntletRun?.fromResult) {
    drawCheckIn(pos); renderReader(); riseNarrator(); return;
  }
  const ring = seatRings[pos.turn === player ? 0 : 1];
  ring.dataset.check = 'true';
  update();
  riseNarrator();
  if (pos.turn === player || !screen.dataset.rival) {
    shake(ring, { amplitude: 5, ms: 340 }); burst('sparks', at(ring), { count: 8, ms: 400 });
  }
  drawCheckIn(pos);
}
/** The check mark and its threat lines draw in (200 ms; at once in reduced motion). */
function drawCheckIn(pos: Position) {
  cancelCheckPulse();
  const marks = stateMarks(game.context, pos);
  if (marks.threats?.length && boardHost.dataset.engine === 'papercraft' && !onlineActive && pieceView !== 'symbols' && !reducedMotion() && !document.hidden)
    clearGlint = flashCheck(boardBox, cells, marks.threats, motion === 'fast');
  checkPulse = { square: marks.check!, threats: marks.threats, progress: 0 };
  checkFrame = tween(200, t => { if (checkPulse) checkPulse.progress = t; drawMarks(); }, {
    curve: ease.EASE, done: () => { checkPulse = null; drawMarks(); },
  });
}
/**
 * The checkmate hold: the threat lines stand and the mated king takes one beat, then `then` runs. The lines need 280 ms
 * to be seen; a player who saw them before End turn (`heardCheck`) waits half of that. Paper's film has its own clock
 * (600 ms), and reduced motion a plain 300 ms pause. A timer, not the effect clock, ends it: it also ends on a hidden page.
 */
function holdMate(square: number, then: () => void, tracking = false, heardCheck = false): Effect {
  const reduce = reducedMotion(), beat = reduce || tracking ? undefined : closeIn(cells[square].getBoundingClientRect());
  if (!reduce && !heardCheck) cue(game.pos.turn === player ? 'check' : 'giveCheck', { volume: .37 });
  const end = () => { clearTimeout(timer); beat?.cancel(); if (mateHold === hold) mateHold = undefined; };
  const timer = setTimeout(() => hold.finish(), reduce ? 300 : tracking ? 600 : heardCheck ? 140 : 280);
  const hold: Effect = mateHold = { cancel: end, finish: () => { end(); then(); } };
  return hold;
}
/**
 * A game end: the card opens by 3 s after the game detects it, and at once on a hidden page, where playback waits for
 * frames that do not come. `open` can change; `late` says that the deadline came.
 */
function armResult(open = () => {}) {
  const listen = new AbortController(), timer = setTimeout(() => deadline.go(), document.hidden ? 0 : 3000);
  const deadline = { open, late: false, stop() { clearTimeout(timer); listen.abort(); }, go() { deadline.stop(); deadline.late = true; deadline.open(); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) deadline.go(); }, { signal: listen.signal });
  return deadline;
}
/** The seal marks: a crown for a win, a broken crown for a loss, two equal lines for a draw. */
const SEAL = { win: 'm4 8 4 4 4-7 4 7 4-4-2 11H6L4 8ZM7 22h10', loss: 'm5 7 4 4 3-6 3 6 4-4-2 10H7L5 7ZM7 21h10M4 4l16 19', draw: 'M5 9h14M5 16h14' };
function sealOf(outcome: keyof typeof SEAL) {
  const seal = el('span', 'play-result-seal');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  for (const [key, value] of Object.entries({ 'aria-hidden': 'true', viewBox: '0 0 24 26', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(key, value);
  path.setAttribute('d', SEAL[outcome]); svg.append(path); seal.append(svg);
  return seal;
}
const focusResult = () => detail.querySelector<HTMLButtonElement>('.play-result-actions .kd-button')?.focus({ preventScroll: true });
function riseNarrator() {
  const text = detail.querySelector<HTMLElement>('.play-narr-copy');
  if (!text) return;
  tween(180, t => { text.style.transform = `translateY(${8 * (1 - t)}px)`; text.style.opacity = String(t); }, { curve: ease.EASE });
}
function resultLine(): string {
  const status: Status = game.status;
  const line = resigned === cpu() ? crownLine(rivalName()) : resigned != null ? timedOutGame ? text.outOfTime : text.resigned : status === 'checkmate' ? game.pos.turn === cpu() ? text.win : text.loss : text[status as 'stalemate' | 'draw50' | 'drawRepetition' | 'drawMaterial'];
  const reason = status === 'checkmate' && resigned == null && !onlineActive ? mercyMate(game) : '';
  return [line?.replace(text.computer, () => rivalName()), reason].filter(Boolean).join(' ');
}
/** The board light of a checkmate: `t` 0 at the king's fall, 1 at rest. */
function resultLight(won: boolean, t: number) {
  boardBox.style.setProperty('--result-light', String(won ? .26 - .13 * t : .16 * t));
  if (!won) boardBox.style.setProperty('--result-saturation', String(1 - .5 * t));
}
function lastKings() {
  const side = game.pos.turn;
  return { king: game.rules.kings[side]?.king ?? PLAIN_KINGS[side], dark: !!side, winner: kingFile((side ^ 1) as Color) };
}
function showResult(deadline = armResult()) {
  gameHelp?.close(); closeStaleDialogs();
  ended = true; thinking = false; liveGame = false; stopGameTime(); if (!gauntletActive && !battleAt(game) && !secondTry(game.history)) countGame(gameType(game.rules));
  if (normalBotMatch()) rememberSoloResult();
  const status: Status = game.status, given = resigned === cpu();
  drama.ended(game, given ? 'crown' : undefined);
  const won = game.pos.turn === cpu();
  resultCause = resultLine();
  const standing = fallen() ? findKing(game.pos.board, game.pos.turn) : -1;
  const tracking = !given && screen.isConnected && standing >= 0 && pieceView !== 'symbols' && boardStyle !== 'pixel' && !reducedMotion() && !document.hidden && !deadline.late;
  // The live board already holds the staged move, even on an early commit.
  if (!tracking || !won) { board?.skip(); board?.setPosition(game.pos, game.context); }
  shown = null;
  const show = () => {
    reading = 'result'; update();
    if (screen.dataset.finale) afterLayout(detail, focusResult); else focusResult();
    // A win starts with the result. The last reply is older than the winning move.
    announce(given || game.history.at(-1)?.pos.turn === player ? spokenResult() : `${replyText()} ${spokenResult()}`);
    if (gauntletActive) gauntletRun?.ended(status === 'checkmate' ? won ? 'win' : 'loss' : 'draw');
  };
  if (!fallen()) { deadline.stop(); cue('draw'); pulse('light'); show(); return; }
  const square = standing >= 0 ? standing : kingSquare(game.history, game.pos.turn);
  const view = board, skip = button('Skip', { onPress: () => finish(true) });
  skip.classList.add('play-sequence-skip'); skip.setAttribute('aria-label', 'Skip result animation');
  skip.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(true); } });
  const moment = won ? 'win' : 'loss';
  const cues: Effect[] = [];
  let falling = false;
  const kneel = () => {
    if (falling || standing < 0) return;
    falling = true;
    void view?.play({ kind: 'fall', square }).catch(() => {});
    view?.skip();
  };
  const finish = (showCard: boolean, settled = false) => {
    if (endResult !== cancel) return;
    endResult = undefined;
    if (showCard) {
      // A tap can beat the camera's first paint.
      if (screen.dataset.moment !== moment) screen.dataset.moment = moment;
      kneel();
    }
    cues.forEach(effect => effect.cancel()); skip.remove(); view?.skip();
    resultLight(won, 1);
    if (showCard) show();
    scene?.(showCard && settled);
  };
  const cancel = () => finish(false);
  endResult = cancel;
  const scene = tracking
    ? showMate({ screen, board: boardBox, cells, square, threats: stateMarks(game.context, game.pos).threats, won,
      ...lastKings(), army: won ? survivors(game.pos) : [], plain: !game.rules.kings[game.pos.turn], fast: motion === 'fast', skip: () => finish(true) }) : null;
  if (screen.isConnected && !scene) cues.push(skipHold(screen, () => finish(true)));
  // The capture listener already takes skips. Commit the table changes in
  // the same paint as the camera, after the camera has read the board.
  const begin = () => {
    if (endResult !== cancel) return;
    const title = detail.querySelector('.play-narrator .play-title');
    if (title) { title.textContent = given ? 'The crown is yours.' : 'Checkmate.'; detail.querySelector('.play-narrator .play-step')?.remove(); if (!tracking) riseNarrator(); }
    // The skip covers the board only: Menu and Back to home stay free.
    boardBox.append(skip);
    scroll?.update(); // the move that gave mate stands on its scroll while the king falls
    screen.dataset.moment = moment;
    screen.dataset.state = 'result';
    // A quick End turn can beat the check. Keep its red corners under
    // the camera's line while clearing the staged move and its arrow.
    if (!tracking || checkShown) drawMarks();
    else { showGuides(boardBox, player, null); board?.mark({ check: square, rings: [], paths: [], steps: [] }); }
    if (scene) afterLayout(skip, () => skip.focus({ preventScroll: true }));
    else skip.focus({ preventScroll: true });
  };
  if (scene) requestAnimationFrame(begin); else begin();
  const fall = () => {
    // Once the close-up covers the board, skip straight to its kneeling pose.
    // This avoids a second, invisible fall and leaves the result ready for a tap.
    if (scene) {
      cues.push(...behindPortrait(() => { reading = 'result'; screen.dataset.reading = reading; renderReader(); }, kneel, () => finish(true, true)));
      return;
    }
    falling = true;
    cue('mateImpact'); pulse('heavy'); hold(90);
    shake(boardBox, { amplitude: 2.5, ms: 240 });
    // A taken king has no figure to fall: the light and the sparks play on the square where it was taken.
    const playback = standing >= 0 ? view?.play({ kind: 'fall', square }) : new Promise<void>(done => cues.push(later(won ? 900 : 1100, done)));
    cues.push(later(200, () => {
      cues.push(tween(won ? 700 : 900, t => resultLight(won, t), { curve: won ? ease.lin : ease.out2 }));
    }));
    cues.push(later(won ? 260 : 300, () => {
      if (won) { cue('victory'); pulse('success'); if (boardStyle !== 'pixel') burst('sparks', at(cells[square]), { count: 12, ms: 700 }); }
      else { cue('defeat'); pulse('error'); }
    }));
    void Promise.resolve(playback).catch(() => {}).then(() => finish(true, true));
  };
  // The card comes in any case: a fall that never ends meets the hard end, a hidden page shows the card at once.
  deadline.open = () => finish(true, true);
  cues.push({ cancel: deadline.stop, finish() {} });
  if (document.hidden || deadline.late) finish(true);
  // A mate (not a taken king, which has its own moment) holds first. Reduced motion: the board lays the King down in
  // the same call, with no motion, and the card comes at once.
  else if (given) { if (reducedMotion()) { cue('victory'); finish(true); } else fall(); }
  else if (standing >= 0) cues.push(holdMate(square, () => { if (reducedMotion()) { cue(won ? 'victory' : 'defeat'); finish(true); } else fall(); }, !!scene, won && checkShown));
  else if (reducedMotion()) finish(true);
  else fall();
}
/** Pixel board: a king who resigns lays his crown down. In a draw the two kings salute each other. */
function crownScene(loser: Color | null, seen: boolean) {
  if (boardStyle !== 'pixel' || pieceView === 'symbols') return;
  for (const side of [0, 1] as const) {
    const square = findKing(game.pos.board, side);
    if (square >= 0 && (loser === null ? !seen : side === loser)) board?.crown?.(square, loser === null ? 'salute' : 'yield', seen || document.hidden);
  }
}
let crownedGame = '';
function playOnlineKingResult() {
  const view = board;
  if (!view) return;
  const won = game.pos.turn !== player;
  cue('mateImpact'); later(won ? 260 : 300, () => cue(won ? 'victory' : 'defeat'));
  const lifetime = new AbortController();
  if (!reducedMotion() && pieceView !== 'symbols' && !document.hidden) {
    screen.addEventListener('click', event => {
      event.preventDefault(); event.stopImmediatePropagation(); view.skip();
    }, { capture: true, once: true, signal: lifetime.signal });
  }
  void view.play({ kind: 'fall', square: findKing(game.pos.board, game.pos.turn) })
    .catch(() => {}).finally(() => lifetime.abort());
}

const arrangementLocked = () => !!(onlineActive && (onlineState?.view?.ready?.[player] || onlineState?.phase !== 'setup'));
const arrangementWaiting = () => !!(onlineActive && onlineState?.view?.ready?.[player]);
function updateArrangement() {
  const a = arrangement!, wait = arrangementWaiting(), locked = arrangementLocked();
  thinking = false;
  controls.finish.querySelector('[data-button-label]')!.textContent = arrangeText.ready;
  rewindAction(false);
  controls.update({ state: wait ? arrangeText.wait : arrangeText.title, help: notice || a.error || arrangeText.instruction,
    undoReason: text.noStep, finishReason: fault ? text.loadFailed : saveBlocked() ? writer.warning : locked ? wait ? arrangeText.wait : arrangeText.confirming : a.error ?? '' });
  screen.dataset.state = wait ? 'arrange-wait' : 'arrange'; screen.dataset.canFinish = String(a.canReady && !locked);
  screen.dataset.reading = reading; screen.dataset.borrow = 'false'; screen.dataset.readerActive = 'true';
  screen.dataset.tray = 'seal'; screen.dataset.words = 'note'; // Ready shows, and the words stand over it, not on it
  controls.element.inert = false;
  const grid = screen.querySelector<HTMLElement>('.play-grid')!;
  grid.inert = locked || !!fault || saveBlocked();
  grid.setAttribute('aria-description', arrangeText.keys);
  const pos = a.position(game.pos), faults = a.faults;
  cells.forEach((cell, square) => {
    cell.setAttribute('aria-label', squareLabel(pos, square)); cell.setAttribute('aria-selected', String(square === a.selected));
    cell.toggleAttribute('data-arrange-fault', faults.includes(square));
    if (faults.includes(square)) cell.setAttribute('aria-description', a.error!);
    else cell.removeAttribute('aria-description');
  });
  screen.querySelectorAll<HTMLElement>('.play-own, .play-opp .play-power, .play-opp .play-rival-cards').forEach(part => part.inert = true);
  board?.setPosition(pos, game.context); renderReader(); renderHistory(); placeFloating(); drawMarks();
}
/** The filled notches are the uses spent. Only a use that the player spends now moves: its notch fills with wax. */
function markUses(control: HTMLElement, left: number | null, spentNow: boolean) {
  control.querySelectorAll<HTMLElement>('.play-power-notch').forEach((notch, i) => {
    const used = i >= (left ?? 0), fills = spentNow && used && notch.dataset.used === 'false' && !reducedMotion();
    if (fills) notch.animate([{ backgroundColor: 'var(--kd-teal, var(--power-ink))', offset: 0 }], time(180));
    notch.dataset.used = String(used);
  });
}
/** A hand stays locked through the Bot's turn. Recheck legal actions when it returns. */
function resourceLocked(res: Resource, spent: boolean): boolean {
  if (res.side !== player || !res.key || spent || ended) return false;
  if (thinking) return res.card != null && !onlineActive;
  return draft.armed !== res.key && !draft.armable(res.key);
}
function update() {
  pointNote?.clear();
  if (!board || !controls) return;
  delete screen.dataset.traceReply;
  // Measure before changing the turn panel, and only when a card leaves or returns to the hand.
  const hand = !ended && handShifts(resources, draft.position.used) && screen.querySelector('.play-hand');
  const cardPositions = hand && hand.childElementCount > 1 && !reducedMotion() ? [...hand.children].map(card => ({ card: card as HTMLElement, x: card.getBoundingClientRect().left })) : [];
  // The result replaces the turn history. Keep the board still during the camera move.
  const betweenShots = ended && screen.dataset.seal === 'shot';
  if (!screen.dataset.finale && !betweenShots && screen.dataset.hasHistory !== String(!!game.history.length)) {
    // The first Bot turn only moves the reader. Measuring the board again stalls the card leaving his hand.
    if (firstTurnY && screen.dataset.hasHistory === 'false') {
      screen.dataset.hasHistory = 'true';
      screen.style.setProperty('--reader-y', firstTurnY);
    } else layout();
  }
  clockFrame();
  const net = onlineActive ? people?.controller?.state() ?? onlineState : undefined;
  if (onlineActive && onlineState) {
    const state = people?.controller?.state() ?? onlineState;
    thinking = !state.draft || state.phase === 'sending' || state.phase === 'checking'; ended = state.phase === 'over';
    const oppName = state.opponent?.deleted ? 'Deleted player' : state.opponent?.handle ?? 'A player';
    const opp = screen.querySelector<HTMLElement>('.play-opp'), who = opp?.querySelector<HTMLElement>('.play-opponent-group > strong');
    const nameChanged = !!who && (who.firstChild?.textContent ?? '') !== oppName;
    if (who && nameChanged) who.querySelector('.play-opponent-name')!.textContent = oppName;
    const face = opp?.querySelector<HTMLElement>('.profile-portrait');
    if (face && face.dataset.figure !== figureOf(state.opponent?.icon, oppName)) face.replaceWith(profilePortrait(oppName, state.opponent?.icon));
    paintOnlineClock(state);
  }
  if (arrangement && !ended) { updateArrangement(); return; }
  screen.querySelector('.play-grid')!.setAttribute('aria-description', text.shortcuts);
  cells.forEach(cell => cell.removeAttribute('data-arrange-fault'));
  const code = draft.position.board[inspected ?? selected ?? -1];
  const now = draft.now, midway = draft.open && draft.length > 0 && draft.canFinish ? now.haste !== undefined ? draft.legal.every(m => m.pass) ? text.noneLeft : now.rage === 3 ? text.another : text.again : text.after : '';
  let help = fault ? '' : notice || (ended ? text.rematchHint : thinking ? gameWords(text.wait) : draft.armed ? '' : draft.chain ? chainPrompt(draft) : midway === text.after ? '' : midway || (draft.length || code || fresh() || replySteps.length ? '' : text.choose));
  if (net) help = (net.connection === 'auth' || net.phase === 'checking' || net.phase === 'sending' ? net.request && net.request !== 'turn' ? 'Your request is not confirmed yet.' : 'Your turn is not confirmed yet.' : net.phase === 'their-move' ? net.clock.mine ? '' : 'Your opponent now plays.' : help).replaceAll(text.finish, text.send);
  if (choice.length) help = notice;
  // Check names the player's own king only; a check that the player gives shows in the reading area (reading decision 22).
  const checked = !thinking && checkLines(game.context, draft.position, player).mine;
  // After a free action alone, the line says what is possible next (reading decision 20).
  const free = freeText();
  controls.finish.dataset.free = String(!!free && draft.canFinish);
  const declinesDraw = net && net.draw === 'theirs' && draft.canFinish && !thinking;
  controls.finish.querySelector('[data-button-label]')!.textContent = declinesDraw ? 'Send & decline' : onlineActive ? text.send : thinking ? 'Waiting' : text.finish;
  const rewind = undoReplayState(draft.length, replySteps.length, thinking || ended || !!fault);
  rewindAction(!scroll && rewind.replay);
  controls.update({ sent: !fault && (net ? net.phase === 'sending' || net.phase === 'checking' : thinking), staged, silent: silentStage, state: ended ? resultCause : fault ? fault === 'art' ? sideText.artFailed : gameWords(sideText.computerFailed) : net && personTurn(net) || (thinking ? gameWords(text.thinking) : choice.length ? choicePrompt(choice) : draft.armed ? armedStep(draft.armedMoves, draft.now, selected, player) : checked ? text.check : free || (draft.length ? draft.canFinish ? text.draft : text.mustContinue : fresh() && !replySteps.length && !code && !player ? text.first : text.ready)), help,
    // Keep the turn confirmation behind the weapon while the attack is still winding up.
    underStrike: staged && boardHost.dataset.engine === 'papercraft' && !!playingAction?.move.captures.length,
    undoReason: saveBlocked() ? writer.warning : rewind.enabled ? '' : text.noStep,
    finishReason: saveBlocked() ? writer.warning : ended ? text.final : fault ? fault === 'art' ? sideText.artFailed : gameWords(sideText.computerFailed) : net?.connection === 'auth' ? personTurn(net) ?? 'Sign in to send your turn.' : thinking ? net ? personTurn(net) ?? text.wait : gameWords(text.wait) : choice.length ? text.choiceFirst : (net?.canSend ?? draft.canFinish) ? '' : draft.length ? text.mustContinue : text.needMove });
  if (rewind.enabled && !saveBlocked()) controls.undo.title = rewind.replay ? 'Watch the last reply again.' : 'Undo your last step.';
  const spentNow = staged; staged = silentStage = false;
  updateSeats();
  const pos = draft.position;
  const confirming = net?.phase === 'sending' || net?.phase === 'checking' || net?.connection === 'auth';
  const sent = screen.hasAttribute('data-confirming');
  if (confirming && !sent) focusAfterSend = !!document.activeElement?.closest('.play-grid, .play-turn');
  screen.toggleAttribute('data-confirming', !!confirming);
  // Your turn cannot go out now: Home stands where it stands while you wait for your friend.
  screen.toggleAttribute('data-away', !!confirming && (net!.connection === 'offline' || net!.connection === 'down') && !net!.check?.canDiscard); // Stop checking has this place too
  screen.querySelector<HTMLElement>('.play-grid')!.inert = ended || !!fault || saveBlocked() || confirming;
  // The board and Send take no focus while the turn goes out. Give it back, but not from a sheet that opened.
  if (sent && !confirming) {
    if (focusAfterSend && document.activeElement === document.body) cells[cursor]?.focus({ preventScroll: true });
    focusAfterSend = false;
  }
  controls.element.inert = ended;
  // Keep the grid current without rewriting every square on the first frame of a capture.
  cells.forEach((cell, square) => {
    const pick = String(square === selected);
    if (cell.getAttribute('aria-selected') !== pick) cell.setAttribute('aria-selected', pick);
  });
  screen.dataset.state = ended ? 'result' : thinking ? 'thinking' : choice.length ? 'choice' : draft.length ? 'draft' : 'ready';
  // A question of your friend, or your claim: its words and its buttons lie on your scroll, so an open list makes room when it arrives.
  const asks = net && !ended ? net.claim ?? (net.draw === 'theirs' ? 'draw' : null) : null;
  if (asks !== asked) { asked = asks; if (asks) scroll?.fold(); }
  // The tray shows one thing: the hand while the player chooses, End turn while a move waits (oak/tray.css).
  scroll?.update();
  if (!scroll?.looking) nameSquares(pos);
  screen.dataset.tray = thinking ? 'wait' : (draft.length || draft.chain) && !draft.armed ? 'seal' : 'hand';
  const watching = !!net && net.phase === 'their-move' && !ended && !fault;
  screen.toggleAttribute('data-watching', watching);
  if (net?.view) offerNextGame(net.view, watching);
  const locatingKing = inspected != null && typeOf(pos.board[inspected]) === K;
  const revealKings = !ended && !draft.length && !draft.armed && !choice.length && !playingAction && !shown
    && (locatingKing || selected == null && !game.history.some(step => step.pos.turn === player));
  screen.toggleAttribute('data-first-look', revealKings);
  if (revealKings && locatingKing) for (const crown of screen.querySelectorAll<SVGElement>('.opening-crown')) {
    const cell = cells[findKing(pos.board, Number(crown.dataset.side) as Color)];
    if (cell && crown.parentElement !== cell) cell.append(crown);
  }
  screen.toggleAttribute('data-explore', watching || !draft.length && !draft.canFinish && !draft.armed && !choice.length && !ended && !fault && !thinking && (!net || net.phase === 'your-move'));
  if (net && gameDialog?.open && gameDialog.classList.contains('game-menu-dialog')) syncGameMenu(gameDialog, net);
  const portrait = seatRings[0];
  if (portrait instanceof HTMLButtonElement) {
    portrait.disabled = !screen.hasAttribute('data-explore') || saveBlocked() || !!scroll?.open || !!playingAction;
    portrait.setAttribute('aria-pressed', String(locatingKing && inspected != null && colorOf(pos.board[inspected]) === player));
  }
  screen.dataset.canFinish = String(draft.canFinish && !choice.length && !thinking && !ended);
  screen.dataset.armed = draft.armed ?? ''; screen.dataset.fault = fault ?? '';
  // After the end the power and card row and the finish row are inert; the result card keeps its actions (reading decision 21).
  screen.querySelectorAll<HTMLElement>('.play-own, .play-turn, .play-opp .play-power, .play-opp .play-rival-cards').forEach(part => part.toggleAttribute('inert', ended || saveBlocked() || confirming && !(screen.hasAttribute('data-away') && part.classList.contains('play-turn'))));
  for (const res of resources) {
    const coin = res.card == null ? coinState(draft.position, res.side, game.context.rules, game.history, res.side === player && draft.armed === res.key) : null, left = coin?.left ?? null;
    const spent = res.card == null ? left === 0 : cardUsed(pos.used, res.side, res.card);
    if (coin) {
      res.control.dataset.coin = coin.state;
      const count = left == null ? text.unlimited : `${left} left`;
      // Saar removed "Free" and "Always on": a power without a count is always on; its rule says so when read.
      res.control.querySelector('small')!.textContent = coin.state === 'always' ? '' : count;
      markUses(res.control, left, spentNow);
    } else {
      res.control.querySelector('.play-card-state')!.textContent = spent ? readingBText.used : '';
    }
    // A card or power that cannot act at this step shows "Not now" (design section 6); a tap still gives its reason.
    const notNow = resourceLocked(res, spent);
    res.control.dataset.spent = String(spent); res.control.dataset.notNow = String(notNow); res.control.dataset.uses = String(!!res.key);
    if (res.key === 'mirrorb') {
      showCost(res.control, spent || notNow || ended || thinking || !draft.open ? 'copy'
        : costTag(draft.legal.filter(move => move.via === 'mirrorb'), game.rules));
    }
    const cost = res.control.dataset.cost;
    const description = spent ? text.spent : notNow ? readingBText.notNow : cost === 'free' ? 'You can still move.'
      : cost === 'copy' ? 'Cost follows the copied card.' : '';
    if (description) res.control.setAttribute('aria-description', description);
    else res.control.removeAttribute('aria-description');
    if (res.side === player && res.key) {
      const was = res.control.getAttribute('aria-pressed') === 'true', armed = draft.armed === res.key;
      if (res.card != null && (res.key === 'salvation' || res.key === 'sacrifice') && (armed || was))
        showReserve(res.control, player, armed && boardStyle === 'paper' && pieceView !== 'symbols' ? draft.armedMoves : []);
      res.control.setAttribute('aria-pressed', String(armed));
      if (was !== armed) {
        if (res.card != null) armCard(res.control, armed);
        else if (was) disarm(res.control);
      }
    }
  }
  updateTurnSlip();
  for (const { card, x } of cardPositions) {
    if (card.dataset.spent === 'true' || !x) continue;
    const gap = x - card.getBoundingClientRect().left;
    if (gap) card.style.translate = `${gap}px`; // at once: the first step of the tween comes one frame later
    if (gap) tween(300, t => { card.style.translate = `${gap * (1 - t)}px`; }, { curve: ease.EASE, done: () => { card.style.translate = ''; } });
  }
  if (rivalGroup) {
    const used = (thinking ? game.pos : draft.position).used?.[cpu()] ?? 0;
    rivalGroup.control.querySelectorAll<HTMLElement>('.play-rival-mark').forEach((mark, k) => { mark.dataset.spent = String(!!(used >> k & 1)); });
    const left = game.context.rules.hands[cpu()].filter((_, k) => !(used >> k & 1)).length;
    nameHand(rivalGroup.control, left, used);
    rivalGroup.control.setAttribute('aria-expanded', String(shown === rivalGroup));
  }
  screen.dataset.reading = reading; screen.dataset.borrow = 'false';
  danger = screen.dataset.tray === 'seal' && screen.dataset.canFinish === 'true' && warnsHere({ online: onlineActive, puzzle: gauntletActive || !!trySpotlight, marks: dangerMarks() }) ? turnWarning(game.context, draft, player) : null;
  const actions = net ? onlineActions(net) : undefined;
  // While a notice waits with a control, the hand keeps the place that the notice needs, also under an open reader (reading-b.css).
  screen.dataset.onlineAction = String(!!actions?.querySelector('.kd-button'));
  screen.dataset.readerActive = String(!!(selected != null || !draft.length && inspected != null || draft.armed || choice.length || notice || actions?.childElementCount));
  renderReader(actions); placeWords(); placeKeepLine(); renderHistory(); placeFloating();
  // The tray hides the hand by style alone (oak/tray.css, same selector): a keyboard must not reach a card it cannot see (critic, 24 December).
  const handHidden = matchMedia('(forced-colors: none)').matches && screen.matches(':is([data-tray=seal], [data-tray=wait]):not([data-reading=result], [data-log], [data-state=choice], [data-online], [data-seal=hop], [data-form=compact][data-layout=wide])');
  const handRow = screen.querySelector<HTMLElement>('.play-own > .play-hand');
  if (handRow && handRow.inert !== handHidden) handRow.inert = handHidden;
  foldHand(handRow);
  // Undo and End turn hide as the tray turns (tray.css); a keyboard on them moves to the board, not to the page.
  // It moves as the Bot starts to think: arrows on the button that says Waiting did nothing.
  const turnFocus = document.activeElement instanceof HTMLElement && document.activeElement.closest('.play-turn .play-turn-buttons > *');
  if (turnFocus && !turnFocus.matches('.play-book') && ['hand', 'wait'].includes(screen.dataset.tray ?? '')
    && screen.matches(':not([data-reading=result], [data-state=choice], [data-online], [data-seal=hop])')) {
    // The second hit of a double Enter on End turn does nothing on the board. A finger or a mouse may touch that piece at once.
    const key = turnFocus.matches(':focus-visible');
    focusBoard(); if (key) hitAgain(cursor);
  }
  if (screen.dataset.finale === 'play' && reading === 'result') afterLayout(detail, fitResult);
  else fitResult();
  // Before End turn: can the piece that you have just moved be captured? Only against the Bot: a friend gets no help that the other player lacks.
  markWarning(boardBox, danger);
  drawMarks();
}
/** Your cards are a pile while a piece is chosen, a move waits or the rival plays. The next turn starts with a pile again. */
function foldHand(hand: HTMLElement | null) {
  if (thinking && !pileWaited) pileOpened = false;
  pileWaited = thinking;
  drawPile(screen, hand, folds({ table: screen.hasAttribute('data-log') && !!scroll && !gauntletPrompt && !arrangement, opened: pileOpened, picked: selected != null, staged: draft.length > 0 || !!draft.chain, thinking, armed: !!draft.armed, choice: choice.length > 0, ended }),
    resources.filter(res => res.side === player && res.card != null).map(res => ({ control: res.control, spent: res.control.dataset.spent === 'true', ready: !!res.key && res.control.dataset.notNow !== 'true' })));
}
/** End the commit seal: its marks and the brass plate go, and the plate shows its true state on the next frame. */
function endSeal() {
  for (const effect of sealing) effect.cancel();
  sealing = []; delete controls.finish.dataset.sealed; controls.finish.style.removeProperty('--wait-shade');
}
function passTurn(out: boolean, sealed = false) {
  if (!onlineActive) drama.handOver(out, game);
  const from = out ? controls.finish : scroll?.foe ?? seatRings[1], seat = scroll && out ? scroll.foe : seatRings[out ? 1 : 0];
  // A king with no power has no ring on a phone: the line then goes to the words that say whose turn it is.
  const to = seat.checkVisibility?.() === false ? nodes.title : seat;
  endSeal();
  // One quiet sound when the turn goes, one chime when it comes back.
  if (out) pulse('medium');
  // The own End turn is one moment: a seal on the plate, then a brass line to the turn text (gui-commit).
  if (sealed) {
    later(60, () => cue('pass')); from.dataset.sealed = '';
    // The turn text is in the online status panel when it shows (a draw offer), else in the reader.
    sealing = [seal(from, () => [...detail.querySelectorAll('.play-turn-state'), nodes.title]),
      tween(SEAL_MS, (_, p) => { from.style.setProperty('--wait-shade', String(ease.out2(Math.max(0, p * SEAL_MS - 300) / 120))); }, { done: endSeal })];
    return;
  }
  if (out) edgeLight(from, { width: 2.4, ms: 420 });
  // On return, sample the rings on the next paint. The player already has the turn.
  const returning = onlineActive || gauntletActive || trySpotlight ? 0 : 1;
  later(out ? 60 : returning, () => {
    if (!from.isConnected) return;
    if (out) cue('pass');
    const arrive = () => {
      if (!to.isConnected) return;
      if (!out) cue('arrive');
      pulse(out ? 'tick' : 'light');
      const pop = new Spring(0, 420, 16); pop.v = out ? 1.6 : 2.6;
      onFrame(dt => { to.style.scale = String(1 + pop.step(dt)); if (pop.still) return false; }, () => { to.style.scale = ''; });
    };
    // Your scroll, your cards and the words say that the turn is back: no line runs across the board for it.
    if (scroll && !out) later(360, arrive); else streak(at(from), at(to), { width: out ? 6 : 8, ms: out ? 340 : 360, onArrive: arrive });
  });
}

function updateSeats() {
  const pos = playingAction && !checkShown ? playingAction.before : thinking ? game.pos : draft.position, active = thinking ? cpu() : player;
  const checked = !ended && game.context.inCheck(pos) ? pos.turn : null;
  seatRings.forEach((ring, i) => {
    const side = i === 0 ? player : cpu();
    ring.dataset.turn = String(!ended && side === active);
    ring.dataset.check = String(side === checked);
    ring.dataset.thinking = String(i === 1 && thinking && !ended && !onlineActive);
  });
  // Papercraft keeps both ring transforms on the compositor, even if the board mounts late.
  if (!seatFrame && !ended && !reducedMotion() && boardHost.dataset.engine !== 'papercraft') {
    seatFrame = onFrame((_, now) => {
      if (!screen.isConnected || ended || boardHost.dataset.engine === 'papercraft') return false;
      seatRings.forEach(ring => {
        ring.style.setProperty('--breath', ring.dataset.turn === 'true' ? String(1 + .012 * Math.sin(now / 500)) : '.94');
        ring.style.setProperty('--arc', `${now / 4}deg`);
      });
    }, () => { seatFrame = undefined; seatRings.forEach(ring => { ring.style.removeProperty('--breath'); ring.style.removeProperty('--arc'); }); });
  }
}

const armedResource = () => resources.find(r => r.side === player && draft.armed && r.key === draft.armed);
/** The What If report of this game, once: the coach reveals it when the result card is first drawn, then stops. */
function whatIfResult(outcome: 'win' | 'loss' | 'draw') {
  if (whatIf?.identity === game.identity) return whatIf;
  const host = coach;
  if (!host) return null;
  coach = null; botThinks = false;
  // A host of another game (a stale identity) gets no line; reveal() stops the host.
  const report = host.game === game ? host.reveal() : (host.stop(), null);
  if (!report) return null;
  whatIf = { identity: game.identity, line: whatIfLine(report, game.history, cards(player), outcome), ms: report.revealedInMs, graded: report.gradedPlayerPlies, plies: report.totalPlayerPlies };
  return whatIf;
}
// Menu keeps its full preview when the result also offers a single press.
const shareFor = new WeakMap<HTMLElement, () => HTMLButtonElement>();
let why: { identity: object; reason: ResultReason | null } | null = null;
/** The one line that says why this match ended so (result-reason.ts). It is asked once for a match. */
function whyResult(): ResultReason | null {
  if (!ended || onlineActive || gauntletActive || !normalBotMatch() || resigned == null && mercyMate(game)) return null;
  if (why?.identity !== game.identity) why = { identity: game.identity, reason: resultReason(game, player, { resigned, timedOut: timedOutGame }) };
  return why.reason;
}
/** What a listener hears: the end, then the reason. */
function spokenResult() {
  const why = whyResult();
  return [resultCause, why?.text.replace(/^Checkmate\. /, '')].filter(Boolean).join(' ');
}
/** The chosen card's painting opens above the hand with one line beside its name. Cancel or Close beside the buttons folds it. */
function openCard(res: Resource, words: string, locked = false, note = '') {
  const face = res.control.querySelector('img')!.cloneNode() as HTMLImageElement;
  const card = el('div', 'spell-page'), copy = el('span', 'spell-text'), line = el('span', '', words);
  face.removeAttribute('style');
  face.alt = '';
  card.toggleAttribute('data-locked', locked);
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', res.name);
  line.id = 'spell-action';
  copy.append(el('strong', 'play-title', res.name), line);
  // The tray hides the words beside the buttons: the page carries the cost itself. A locked page says why first, then the rule.
  if (note) copy.append(el('em', 'spell-note', note));
  card.setAttribute('aria-describedby', line.id);
  card.append(face, copy);
  reader.dataset.hasLiveInfo = 'true';
  detail.append(card);
  // A cut sentence says the wrong thing: without room for both, the reason stands alone. Guide has the rule.
  // The Close button comes after this and lowers the page, so the size is read again before the next picture.
  const fit = () => { if (locked && copy.offsetHeight > card.clientHeight - 6) copy.querySelector('.spell-note')?.remove(); };
  fit(); requestAnimationFrame(fit);
  // Where the hand hides behind the opened card, a keyboard moves to the visible Cancel or Close instead of falling to the page.
  const focus = document.activeElement;
  if (focus && focus !== document.body && !screen.querySelector('.play-own')?.contains(focus)) return;
  requestAnimationFrame(() => {
    // Decide after the layout settles: the hand may stay as a row below the card.
    const now = document.activeElement, own = screen.querySelector<HTMLElement>('.play-own');
    if (now && now !== document.body && !(own?.contains(now) && getComputedStyle(own).visibility === 'hidden')) return;
    (locked ? closeCard : res.cancel)?.focus({ preventScroll: true });
  });
}
/** Your own card that cannot be played now, read with nothing else under way. */
function lockedPage() {
  return !!shown && !!notice && shown.side === player && shown.card != null && shown.subject.kind === 'card' && shown !== armedResource() &&
    !gauntletActive && !onlineActive && !ended && !thinking && !draft.length && !choice.length && !saveBlocked() && !scroll?.open &&
    (form !== 'compact' || screen.dataset.layout === 'portrait');
}
function closeShown(res: Resource) { shown = null; notice = ''; update(); focusOrBoard(res.control); }
let closeCard: HTMLButtonElement | undefined;
function renderReader(actions?: HTMLElement, looking?: number) {
  if (!detail) return;
  // A power or card explained in the docked reader (only the rival's hand floats): the strip of the last move gives it room.
  reader.toggleAttribute('data-explaining', !!shown && shown.card !== -1 && reading === 'normal');
  if (detail.childElementCount && detail.dataset.mode === 'result' && reading === 'result') return;
  // Resetting scroll on an empty reader forces a layout on the move tap. The normal narrator never scrolls.
  const wasNarrator = detail.dataset.mode === 'normal' && detail.firstElementChild?.classList.contains('play-narrator');
  detail.replaceChildren(); detail.dataset.mode = reading;
  if ((!wasNarrator || reading !== 'normal') && (reading !== 'result' || !screen.dataset.finale)) detail.scrollTop = 0;
  if (reading === 'result' && onlineActive && onlineState) {
    const state = onlineState, block = el('section', 'play-result'), body = el('div', 'play-result-body'), actions = el('div', 'play-result-actions');
    const winner = state.view?.result?.winner;
    block.dataset.outcome = winner == null ? 'draw' : winner === state.view?.seat ? 'win' : 'loss';
    if (boardStyle === 'pixel') block.dataset.kings = [state.view?.seat ?? 0, (state.view?.seat ?? 0) ^ 1].map(side => kingFile(side as Color)).join(' ');
    // The top seat still identifies the player. Keep long names out of the verdict.
    const heading = el('h3', '', block.dataset.outcome === 'loss' ? 'You lose' : onlineResult(state).replace(/\.$/, ''));
    const reason = state.view?.result?.reason;
    if (state.view?.result && (reason === 'resignation' || reason !== 'timeout' && block.dataset.outcome === 'draw')) {
      const seen = crownedGame === state.view.game_id, seat = state.view.seat;
      crownedGame = state.view.game_id;
      crownScene(reason === 'resignation' ? block.dataset.outcome === 'loss' ? seat : (seat ^ 1) as Color : null, seen);
    }
    const cause = reason === 'resignation' ? (block.dataset.outcome === 'loss' ? 'You resigned.' : 'Opponent resigned.')
      : reason === 'agreement' ? 'By agreement.' : reason === 'timeout' ? 'Time ran out.' : reason === 'checkmate' ? 'Checkmate.' : '';
    body.append(sealOf(block.dataset.outcome as keyof typeof SEAL), heading);
    const ends = reason === 'resignation' || reason === 'timeout';
    const why = winner != null && state.view && (ends || reason === 'checkmate')
      ? resultReason(game, state.view.seat, { resigned: ends ? (winner ^ 1) as Color : null, timedOut: reason === 'timeout' }) : null;
    const said = why && (reason === 'checkmate' || why.kind === 'time') ? why.text : [cause, why?.text].filter(Boolean).join(' ');
    if (said) body.append(causeLine(said, cause || said));
    block.toggleAttribute('data-why', !!why);
    const rematch = state.view ? rematchLine(state.rematch, state.view.seat) : '';
    if (rematch) { const line = el('p', 'play-result-facts', rematch); line.dataset.short = rematch.split('. ')[0].replace(/\.?$/, '.'); body.append(line); }
    // The plates in main's order; "Challenge a friend" takes the slot of "New game" (docs/specs/guest-friend-links, decision 5)
    // only on the website, in a person game, with the join switch on. The switch is read once; an "on" draws the card again.
    const host = people, guestViewer = !!state.view && host?.guestGame === state.view.game_id;
    const challenge = challengeOffered({ app: inApp, kind: state.view?.kind, guest: guestViewer, join: !!host?.guestJoin });
    if (host && !challenge && !inApp && state.view && state.view.kind !== 'solo') void host.readGuestJoin().then(on => {
      if (on && onlineActive && onlineState?.view?.game_id === state.view?.game_id && reading === 'result' && detail.dataset.mode === 'result') { detail.dataset.mode = ''; update(); }
    });
    for (const plate of personCardPlates(state.rematch, { challenge })) switch (plate) {
      case 'accept': actions.append(button('Accept rematch', { kind: 'main', onPress: () => {
        const controller = people!.controller!, here = generation;
        void controller.rematch('accept').then(ok => {
          // Follow that tap only. Leave history, a replay, or a different game where the player put it.
          if (!ok || !onlineActive || generation !== here || controller !== people?.controller || gameDialog) return;
          const next = controller.state().rematchGame;
          if (next && shell.route.entry === state.view?.game_id) shell.go({ place: 'online', entry: next });
        });
      } })); break;
      case 'decline': actions.append(button('Decline', { onPress: () => { void people!.controller!.rematch('decline'); } })); break;
      case 'open': actions.append(button('Open rematch', { kind: 'main', onPress: () => shell.go({ place: 'online', entry: state.rematchGame! }) })); break;
      case 'rematch': actions.append(button('Rematch', { kind: 'main', onPress: () => { void people!.controller!.rematch('offer'); } })); break;
      case 'challenge': actions.append(resultChallenge()); break;
      case 'new-game': actions.append(resultNewGame()); break;
      case 'home': actions.append(button(text.home, { onPress: () => shell.go({ place: 'play' }) })); break;
    }
    if (game.history.length && state.view?.status === 'finished') {
      const verdict = reason === 'agreement' ? 'Draw by agreement.' : joinSentences(heading.textContent, cause);
      actions.append(reviewLastMove(verdict));
    }
    if (state.view?.status === 'finished' && state.view.result && state.rematch !== 'theirs') {
      const summary = summaryOfGame(game, state.view.seat, { opponent: state.view.kind === 'solo' ? 'computer' : 'person',
        king: game.rules.kings[state.view.seat], result: state.view.result });
      if (summary) shareFor.set(block, pictureButton(summary, state.view.seat, game.rules.kings, announce, body, refit));
    }
    finishActions(actions);
    block.append(body, actions); detail.append(block); void document.fonts.ready.then(fitResult); return;
  }
  if (reading === 'result') {
    const back = gauntletActive || resultSeen;
    resultSeen = true;
    const won = fallen() && game.pos.turn === cpu(), lost = resigned === player || (game.status === 'checkmate' && !won);
    const outcome = won ? 'win' : lost ? 'loss' : 'draw';
    const result = resultText(game.status, resigned === cpu() ? 'crown' : resigned != null, game.pos.turn, player, timedOutGame, rivalName());
    if (!timedOutGame && !won && (resigned != null || outcome === 'draw')) crownScene(resigned, back);
    const reason = resigned == null ? mercyMate(game) : '', why = whyResult(), fight = gauntletActive ? undefined : battleAt(game);
    if (reason) result.cause += ' ' + reason;
    // The title and the board say how it ended; the line says why. A clock, a crown and a last piece keep their own words.
    const plain = result.cause;
    if (why) result.cause = resigned === cpu() || timedOutGame && why.kind !== 'time' || game.status === 'drawMaterial' ? `${result.cause} ${why.text}` : why.text;
    screen.querySelector<HTMLElement>('.play-opp .play-seat-ring')!.dataset.outcome = won ? 'loss' : lost ? 'win' : 'draw';
    const card = el('section', 'play-result'), body = el('div', 'play-result-body'), seal = sealOf(outcome);
    card.dataset.outcome = outcome;
    if (boardStyle === 'pixel') card.dataset.kings = [player, player ^ 1].map(side => kingFile(side as Color)).join(' ');
    card.toggleAttribute('data-mercy', !!reason);
    const sheet = resultSheet({ ...gameFacts(game, elapsedGame(), player), moves: movesPlayed(game.history) }, player, gauntletBoss?.tier ?? text[gameLevel], rivalName());
    body.append(seal, el('h3', '', result.title), causeLine(result.cause, plain));
    card.toggleAttribute('data-why', !!why);
    if (resultScore && resultScore.you + resultScore.king > 1) {
      const { you, king } = resultScore, name = rivalName();
      const line = el('p', 'rival-score'), visible = el('span', '', `You ${you}, ${name} ${king}`);
      visible.setAttribute('aria-hidden', 'true');
      line.append(visible, el('span', 'kd-sr', `You have won ${you} ${you === 1 ? 'game' : 'games'}. The ${name} has won ${king}.`));
      body.append(line);
    }
    const what = why ? null : whatIfResult(outcome);
    if (what) Object.assign(card.dataset, { whatifGraded: String(what.graded), whatifPlies: String(what.plies), whatifRevealMs: what.ms.toFixed(1) });
    if (what?.line) { const line = el('p', 'play-result-whatif', gameWords(what.line)); line.dataset.revealMs = what.ms.toFixed(1); body.append(line); }
    card.setAttribute('aria-label', sheet.players);
    // Keep the next game and the finished game on two rows.
    const actions = el('div', 'play-result-actions play-result-solo');
    // The battle leads to the full match when it is won, and to itself until then.
    const again = () => startBattle(undefined, battleAgain(fight!, won), { keepBoard: boardDrawn, arrival: won ? undefined : 'short' });
    const starter = (label: string, run: () => void, kind?: 'main') => { const control: HTMLButtonElement = button(label, { kind, onPress: () => startOver(control, run) }); return control; };
    const rematch = !fight ? starter(text.rematch, () => { void start(); }, 'main') : won ? starter('Bring your whole army', wholeArmy, 'main') : starter('Try again', again, 'main');
    // The side shows on the plate; the name stays "Play again" and the side is its description.
    const side = el('span', 'play-result-side'); side.append(sheet.next.replace('Play ', ' as '));
    side.id = 'play-result-side'; side.setAttribute('aria-hidden', 'true');
    if (!fight) { rematch.querySelector('[data-button-label]')!.append(side); rematch.setAttribute('aria-describedby', side.id); }
    const offers = !fight ? resultOffers(lost) : [won ? starter('New battle', again) : starter('Full match', wholeArmy)];
    if (fight) offers[0].classList.add('play-result-try'); // it has a sign, as each button of that row
    actions.append(...gauntletActive ? [] : [rematch, ...offers], button('Home', { onPress: () => home() }));
    if (game.history.length) actions.append(reviewLastMove(joinSentences(result.title, result.cause)));
    const summary = summaryOfGame(game, player, { resigned, timedOut: timedOutGame, level: gameLevel, king: game.rules.kings[player] });
    if (summary && !gauntletActive) shareFor.set(card, pictureButton(summary, player, game.rules.kings, announce, body, refit));
    finishActions(actions);
    card.append(body, actions);
    if (fallen() && boardStyle !== 'pixel') crownResult(card, won, lastKings(), screen.dataset.finale === 'play');
    else if (!gauntletActive && !timedOutGame && boardStyle !== 'pixel' && (resigned != null || outcome === 'draw'))
      quietResult(screen, boardBox, card, resigned != null ? 'resign' : 'draw', !back && pieceView !== 'symbols', motion === 'fast');
    detail.append(card);
    if (lost) showCostlyTurn(card, joinSentences(result.title, result.cause));
    if (!gauntletActive && boardStyle !== 'pixel' && pieceView !== 'symbols') {
      const side = cpu(), king = game.rules.kings[side]?.king;
      void import('../crown/court').then(({ atTable }) => atTable(card, king, side, won)).catch(() => {});
    }
    if (!screen.dataset.finale || document.fonts.status === 'loading') void document.fonts.ready.then(fitResult);
    if (back || reducedMotion() || card.hasAttribute('data-crowned')) return;
    if (pixel()) { if (won) crownDown(card, screen.querySelector('.rival-bust'), rematch); return; }
    // The seal presses into the sheet once, then the light runs along Rematch.
    seal.animate([{ transform: 'scale(1.16)', opacity: 0 }, { transform: 'scale(.95)', opacity: 1, offset: .7 }, { transform: 'none' }], { duration: time(240), easing: 'cubic-bezier(.3, 0, .2, 1)' })
      .finished.then(() => { if (card.isConnected) edgeLight(rematch, { ms: 420, width: 2.4 }); }, () => {});
    return;
  }
  // The fault sits on the board, which waits: the reader has no room on a short screen.
  const onBoard = boardBox.querySelector<HTMLElement>('.play-fault');
  if (onBoard && onBoard.dataset.fault !== fault) onBoard.remove();
  if (fault) {
    if (onBoard?.isConnected) return;
    const block = errorState({ title: fault === 'art' ? sideText.artFailed : gameWords(sideText.computerFailed), text: sideText.staysSaved, action: sideText.tryAgain, onAction: retryFault });
    block.classList.add('play-fault'); block.dataset.fault = fault; boardBox.append(block); return;
  }
  // The B reading area (stage "readingb", design sections 2 and 4): turn state, headline, subject, effects summary.
  // The words and their order are A's (reading decisions 17 to 22): the current action first, the lasting effects last.
  if (onlineActive && onlineState && (thinking || !choice.length && !draft.armed && selected == null) && !(shown && shown !== armedResource())) {
    const state = people?.controller?.state() ?? onlineState;
    actions ??= onlineActions(state);
    if (actions.childElementCount || state.phase === 'sending') {
      const status = el('section', 'online-status');
      status.setAttribute('role', 'status');
      const message = actions.hasAttribute('data-draw')
        ? state.connection === 'offline' ? 'Offline. Your draw decision has not been sent.' : `${!state.opponent?.deleted && state.opponent?.handle || 'Your opponent'} offers a draw.`
        : personTurn(state) ?? text.ready;
      status.append(el('p', 'play-turn-state', message), actions); placeTurnClock(status); detail.append(status); return;
    }
  }
  if (spotlightIdle()) reader.dataset.spotlight = 'true'; else delete reader.dataset.spotlight;
  if (trySpotlight && !onlineActive && !game.history.length && draft.length && !choice.length && !thinking && !ended && signatureDone(trySpotlight, draft.position)) {
    // The 2-second hook lands: one cheer, then End turn plays on, or one tap to a full game or to the next piece.
    const next = trySpotlight.next, status = el('section', 'online-status try-cheer'), actions = el('section', 'online-actions');
    const full: HTMLButtonElement = button('Play a full game', { kind: 'main', onPress: () => startOver(full, () => { void start(undefined, full, firstArmy(createDraft(accepted()), taughtArmy(readStored()))); }) });
    const another = button('Try another piece', { onPress: () => { void start(undefined, another, createTryPieceDraft(next, { options })); } });
    actions.append(full, another);
    status.append(el('p', 'try-cheer-line', trySpotlight.cheer), actions); detail.append(status);
    // The light runs along Play a full game once, as on Rematch.
    if (cheered !== trySpotlight && !reducedMotion()) { cheered = trySpotlight; later(200, () => { if (full.isConnected) edgeLight(full, { ms: 420, width: 2.4 }); }); }
    return;
  }
  // A solved Daily Puzzle: its cheer can take more lines than the narrator box; the turn controls are hidden then,
  // so the box grows to the cheer (daily-puzzles.css).
  if (ended && gauntletPrompt && puzzleCheer) screen.dataset.puzzleCheer = 'true'; else delete screen.dataset.puzzleCheer;
  // A card awaiting its first target opens across the hand. Cancel beside the buttons folds it back.
  const spell = armedResource();
  const quiet = !gauntletActive && !onlineActive && !ended && !thinking && !draft.length && !choice.length && !saveBlocked() && !scroll?.open &&
    (form !== 'compact' || screen.dataset.layout === 'portrait');
  if (!scroll && spell && spell === shown && spell.card != null && spell.subject.kind === 'card' && quiet &&
      !['salvation', 'sacrifice'].includes(spell.key ?? '')) {
    const cue = targetCue(spell.subject.id, draft.armedMoves, draft.now, selected, player);
    // A refused tap leaves the page open. The board says why beside the square; without room there, the page says it.
    openCard(spell, notice && notice !== boardNotice ? gameWords(notice) : spell.key === 'ward' ? 'Choose a piece. It cannot be captured next turn.' : cue, false, budgetLine(spell));
    return;
  }
  // A card that cannot be played now opens the same way: the reason, its rule below when there is room, and Close.
  // Another card may stay armed under it: the slip then names both and Cancel still clears the armed one.
  if (!scroll && lockedPage()) { openCard(shown!, gameWords(notice), true, shown!.short); return; }
  // Once no more steps are possible, the draft can borrow the locked hand.
  // Keep checks, exceptional instructions and puzzle prompts in their own reader.
  if (draft.length && !onlineActive && !gauntletActive && !trySpotlight && !ended && !thinking &&
      !shown && !notice && !choice.length && !saveBlocked() && !quietLine() && !scroll?.open &&
      !scroll && screen.querySelector('.play-hand') &&
      !checkLines(game.context, draft.position, player).lines.length) {
    const rows = turnRows(draft);
    if (rows) {
      reader.dataset.hasLiveInfo = 'true';
      detail.append(turnPage(rows, (move, before) => {
        const card = resources.find(item => item.side === player && item.key === move.power)?.card;
        if (card != null) return decorativeImage(el('img'), cardArt(player, card));
        const actor = before.board[move.from];
        return pieceView === 'symbols' ? image(actor) : art.figure(typeOf(actor), colorOf(actor), game.rules);
      }));
      return;
    }
  }
  const model = readerModel(looking);
  const hasCheck = checkLines(game.context, draft.position, player).mine;
  // A player waiting for a reply still needs to see the move they just sent on a short phone.
  const waitingForMove = onlineActive && onlineState?.phase === 'their-move' && onlineState.connection === 'online'
    && onlineState.draw === 'none' && !onlineState.claim && !onlineState.clock?.mine && !acting;
  const liveInfo = !!(arrangement || choice.length || shown || draft.armed || draft.length || selected != null || inspected != null || ended || thinking && !waitingForMove || notice || gauntletPrompt || spotlightIdle() || saveBlocked() || hasCheck || quietLine());
  reader.dataset.hasLiveInfo = String(looking != null || liveInfo || !game.history.length || !!matchIsNew && fresh() || model.title === text.openingGoal);
  const full = arrangement || choice.length || shown?.card === -1 && !onTable() || model.tools.length;
  const view = full ? readerView(model, form, nodes) : narratorView(model, nodes);
  if (saveBlocked() && !arrangement) view.classList.add('play-save-blocked');
  placeTurnClock(view);
  detail.append(view); if (full) fitReader(view, model); else fitNarrator();
  // His scroll answers for his cards. The question of your friend keeps its buttons in the foot (oak/say.css).
  if (asked && onlineState && onTable() && shown && shown.side !== player) { const question = el('section', 'online-status'); question.append(actions ?? onlineActions(people?.controller?.state() ?? onlineState)); detail.append(question); }
}
/** The mark of a power goes when it pushes the narrator's text below the reader. */
function fitNarrator() {
  const view = detail.querySelector('.play-narrator');
  if (view && !nodes.art.isConnected && nodes.art.getAttribute('src')) view.prepend(nodes.art);
  // On the scroll the figure has its own column (oak/say.css): it never goes because its picture came late.
  if (view && !onTable() && nodes.art.isConnected && detail.scrollHeight > detail.clientHeight) nodes.art.remove();
}
/** The first act of Learn has a puzzle to solve. Only a saved run loads the campaign, and the card then draws again if the act is solved. */
let firstActOpen = true;
function readFirstAct() {
  let saved = false;
  try { saved = !!localStorage.getItem('kingdown.learn.v1'); } catch { /* No Learn progress. */ }
  if (firstActOpen && saved && sealsEarned() === SEAL_COUNT) void import('../learn/trail').then(({ firstActSolved }) => {
    if (!firstActSolved(sealsEarned())) return;
    firstActOpen = false;
    if (ended && reading === 'result' && detail.querySelector('.play-result-puzzle')) { detail.dataset.mode = ''; update(); }
  }).catch(() => { /* The next puzzle stays on the card. */ });
  return firstActOpen;
}
/** Beside Look back and Share: the one offer that suits the result (progress.ts). The choices of a new match stand on Home. */
function resultOffers(lost: boolean): HTMLButtonElement[] {
  const up = !lost && normalBotMatch() ? offeredLevel(gameLevel) : undefined;
  if (up) return [tryLevel(up)];
  const offer = resultOffer(loadProgress(), gameType(game.rules), lost, readFirstAct, metPowers());
  if (offer === 'powers') return [tryPowers()];
  if (offer === 'cards') return [tryAll(screen.dataset.finale === 'play')];
  if (!offer) return [];
  // The name says what opens: the Archer, then the Beast, then the puzzles that follow.
  const puzzle = button(['Archer puzzle', 'Beast puzzle'][sealsEarned()] ?? 'Next puzzle', { onPress: () => shell.go({ place: 'play', practice: 'learn', afterWarmup: true }) });
  puzzle.classList.add('play-result-puzzle');
  return [puzzle];
}
/** "Try king powers" beside Rematch: the same match with one new thing (progress.ts). */
function tryPowers(): HTMLButtonElement {
  const offer: HTMLButtonElement = button(panelText.tryPowers, { onPress: () => startOver(offer, () => { void start(undefined, offer, nextStep('powers', next, game)); }) });
  offer.classList.add('play-result-try');
  return offer;
}
/** "Try Focused" after two wins in a row: one tap starts a new match with the same settings against the next Bot level. */
function tryLevel(up: Level): HTMLButtonElement {
  const offer: HTMLButtonElement = button(`Try ${text[up]}`, { onPress: () => startOver(offer, () => { void start(undefined, offer, quickDraft(changeDraft(next, { level: up, setup: gameType(game.rules) }))); }) });
  offer.classList.add('play-result-try');
  return offer;
}
/** "Try cards" after a match with powers: one card to try, then the match with both. The offer stays until that match starts. */
function tryAll(covered = false): HTMLButtonElement {
  // Fetch the exercise beside the offer. A second press can skip even a slow download.
  const hopModule = !onlineActive && firstActOpen ? () => import('./first/hop').catch(() => null) : null;
  let pending: NewGameDraft | undefined;
  function playDeal(match: NewGameDraft, fromHop = false) {
    pending = undefined;
    // Another tab can start a game during the download as well as during the exercise.
    if (!fromHop) { startOver(offer, () => { void start(undefined, offer, match); }); return; }
    if (replacement()) { shell.go({ place: 'play' }); return; }
    leaveGauntlet();
    void start(undefined, undefined, match, { keepBoard: boardDrawn, replaceRoute: true });
  }
  const offer: HTMLButtonElement = button(panelText.tryAll, { onPress: () => {
    const match = pending ?? nextStep('both', next, game), route = shell.route;
    if (!hopModule || pending) { playDeal(match); return; }
    pending = match;
    setButtonState(offer, { label: 'Skip to game' });
    void hopModule().then(intro => {
      if (pending !== match || route !== shell.route || !offer.isConnected || starting || gauntletRun) return;
      if (!intro) { playDeal(match); return; }
      const run = intro.mountHop({
        hand: match.game.rules.hands[0], play: playPuzzle, home: () => shell.go({ place: 'play' }), announce,
        bot: () => playDeal(match, true),
        solved: line => { ended = true; resultCause = line; selected = inspected = null; puzzleWin(); },
      });
      gauntletRun = run;
      return run.open();
    });
  } });
  offer.classList.add('play-result-try');
  if (hopModule) {
    offer.setAttribute('aria-description', 'Try one card first, or skip to the Bot game.');
    if (covered) afterFall(screen, offer, hopModule);
    else void hopModule();
  }
  return offer;
}
/** "Challenge a friend": the plate of the person-game card in the slot of "New game" (same class, so focus comes back to it). */
function resultChallenge() {
  const control: HTMLButtonElement = button(guestText.challenge, { onPress: () => challengeFriend(control) });
  control.classList.add('play-result-new'); control.dataset.guest = 'challenge';
  control.setAttribute('aria-haspopup', 'dialog');
  return control;
}
function resultNewGame() {
  const newGameBtn = button('New match', { onPress: () => openNewGame(newGameBtn, { fromResult: true }) });
  newGameBtn.classList.add('play-result-new');
  newGameBtn.setAttribute('aria-haspopup', 'dialog');
  return newGameBtn;
}
const line = (className: string, content: string) => el('p', className, gameWords(content));
/** After a free action alone (a mark that does not end the turn): what is possible next (reading decision 20). */
const freeText = () => draft.length > 0 && draft.open && !!draft.now.free ? freeLine(spentName(draft.steps.at(-1)!.move), draft.canFinish, draft.legal.some(m => !m.pass && !armKey(m))) : '';
/** The painting of a card that a move plays (joy item 5): only for a side that plays cards. */
function playedCard(side: Color, move?: Move): string | undefined {
  if (!move?.power || !cards(side)) return undefined;
  const k = game.context.rules.hands[side].indexOf(TAG_POWER[move.power as PowerTag] as never);
  return k < 0 ? undefined : cardArt(side, k);
}
/** The spoken first line: what this match has for the first time, else the goal or the state. */
const openingWords = (state: string | null) =>
  matchIsNew && detail.querySelector('.play-goal') ? newsLine(matchIsNew, game.rules, player).join(' ') : turnWords(state);
/** A reply to a draw offer can itself be a move. Keep the move in the log under the turn. */
function declinedByMove(state: PeopleState) {
  return state.notice?.kind === 'draw-declined' && state.received && state.received.seq === state.view?.revision;
}
/** Announce the goal only when it is the active instruction. */
function turnWords(state: string | null) {
  const goal = detail.querySelector('.play-goal');
  return goal ? `${text.openingGoal} ${goal.textContent}` : state;
}
/** A card or a power that you can play now. */
const hand = () => resources.some(res => { const used = res.card != null && cardUsed(draft.position.used, player, res.card); return res.side === player && res.card != null && res.key && !used && !resourceLocked(res, used); });
/** A match with its two scrolls. What you chose, your waiting move and every notice lie on your scroll; the foot says whose turn it is (oak/say.css). A puzzle has its paper (task.ts). */
const onTable = () => !!scroll && !gauntletPrompt;
function footWords(): string {
  if (ended || choice.length || arrangement || saveBlocked() || fault || !scroll || scroll.looking) return '';
  if (scroll.open) return 'Tap a move';
  if (screen.hasAttribute('data-next')) return ''; // "Next game" has this place
  const net = onlineActive ? people?.controller?.state() ?? onlineState : undefined, active = armedResource();
  if (net && ['sending', 'checking'].includes(net.phase) || net?.connection === 'auth') return '';
  if (net?.clock?.mine && net.clock.left != null && net.clock.left <= 0) return ''; // your time is up: it is nobody's turn
  // The scroll holds the rule of the card, so the foot only says what to tap.
  if (active) return active.subject.kind === 'piece' ? '' : draft.armedMoves.some(move => move.from === selected) ? targetCue(active.subject.id, draft.armedMoves, draft.now, selected, player) : armedStep(draft.armedMoves, draft.now, null, player);
  if (draft.length || draft.chain) return '';
  return foot({ moment: thinking ? 'thinking' : 'rest', rival: !net ? rivalName() : !net.opponent?.deleted && net.opponent?.handle || 'Your opponent' });
}
/** The rival's scroll has room for a sentence. */
function foeHigh() { return parseFloat(screen.style.getPropertyValue('--t-foe-h')) >= 38; }
/** One place speaks at a time: your scroll shows your last move, or the words that lie on it. */
function placeTableWords() {
  const waits = draft.length > 0 || !!draft.chain, block = detail.querySelector('.online-status');
  screen.dataset.words = saveBlocked() ? 'whole' : arrangement ? 'note' : ended || choice.length ? 'wait' : draft.armed || waits && !draft.canFinish ? 'end' : waits ? 'none' : 'turn';
  // A tap on the rival's cards or power is answered on his scroll, not beside your king.
  // The lowest windows have no room for a rule there.
  const high = foeHigh();
  // Against a person your time alone is no sentence: your last move stays, and the time stands at its end (oak/scroll.css).
  const time = turnClock.hidden || !detail.contains(turnClock) ? '' : turnClock.textContent!.trim();
  screen.toggleAttribute('data-time', !!time);
  screen.dataset.says = scroll!.looking || scroll!.open || detail.textContent!.trim() === time ? 'scroll' : high && shown && shown.side !== player && !ended ? 'theirs' : 'words';
  // Accept, Claim, Check again: the buttons of a notice stand in the foot, where the next step always stands.
  const buttons = block?.querySelectorAll('.online-actions .kd-button').length ?? 0;
  screen.dataset.notice = String(buttons); screen.toggleAttribute('data-loss', !!danger && !ended);
  const words = buttons && !scroll!.open ? '' : footWords();
  if (footLine.textContent !== words) footLine.textContent = words;
  footLine.hidden = !words;
  if (screen.dataset.says !== 'scroll') fitWords(reader);
}
/** Where the words of a puzzle stand (oak/bottom.css): one line alone stands on the middle line of End turn. Undo and End turn take their place as soon as the turn can end. */
function placeWords() {
  if (!scroll) return;
  if (onTable()) { placeTableWords(); return; }
  const waits = draft.length > 0 || !!draft.chain;
  const alone = !detail.querySelector('.play-narr-copy > :not(.play-headline), .online-status, .play-b');
  const opens = !hand() && !game.history.length && inspected == null && !shown && !!detail.querySelector('.play-goal');
  screen.dataset.words = saveBlocked() ? 'whole' : !scroll.looking && !ended && !choice.length && !arrangement && !draft.armed && !waits && alone ? 'turn' : scroll.looking || ended || choice.length || arrangement ? 'wait' : draft.armed || waits && !draft.canFinish ? 'end' : opens && !waits ? 'open'
    : waits && !notice && draft.captures.length > 2 && screen.querySelector(':scope > .first-chain') ? 'none' // three of three: the drawing is full, and End turn is next
    : waits ? notice && notice !== boardNotice || shown || inspected != null && inspected !== draft.steps.at(-1)?.move.to || freeText() ? 'note' : 'none' : 'wait';
}
/** The small turn state of the B reader (design section 4, column "Turn state"). */
function turnState(mine: boolean, code: number): string {
  const state = onlineActive && (people?.controller?.state() ?? onlineState), onlineLine = state && personTurn(state);
  // The scrolls say what happened, so in a match the words say only what to do now.
  if (scroll && !ended && !onlineLine && thinking) return `${rivalName()}’s turn`;
  if (scroll && !ended) return onlineLine ? onlineLine
    : state && state.phase === 'your-move' && declinedByMove(state) ? 'Draw declined.' : choice.length || draft.length || thinking ? '' : mine ? gauntletPrompt ? 'Your King is in check' : 'Protect your King' : 'Your turn';
  if (onlineLine) return onlineLine;
  if (ended && gauntletPrompt) return resultCause; // a solved Daily Puzzle
  if (thinking) return onlineActive || gauntletActive || trySpotlight ? text.thinking : `${rivalName()}’s turn.`;
  if (mine && !choice.length) return text.check;
  if (state && state.phase === 'your-move') {
    if (declinedByMove(state)) return 'Your turn. Draw declined.';
    if (state.notice?.kind === 'stale') return 'Game updated. Your turn.';
  }
  if (draft.length) return freeText() || !draft.canFinish || (form === 'compact' && !!(shown ?? armedResource())) ? text.notFinal : text.draft;
  return text.ready;
}
/** A try link before its first move: the spotlight piece is selected, or nothing is. */
const spotlightIdle = () => !!trySpotlight && !onlineActive && !game.history.length && !draft.length && !draft.armed && !notice && !ended && !thinking
  && (selected == null || selected === trySpotlight.square) && (inspected == null || inspected === trySpotlight.square);
/** The words of the reading area in each state, from the A functions of texts.ts, placed in the B slots. */
function readerModel(looking?: number): ReaderModel {
  if (arrangement && !ended) return { state: arrangementWaiting() ? arrangeText.wait : arrangeText.title,
    title: notice || arrangementWaiting() ? '' : arrangeText.instruction, named: form === 'compact', headTools: [],
    primary: [...(notice ? [line('play-notice', notice)] : []), ...(arrangementWaiting() ? [] : [line('play-arrange-rule', `${notice ? arrangeText.instruction + ' ' : ''}${arrangement.error ?? arrangeText.legal}`)])],
    secondary: [], tools: [], summary: null };

  /** The last words on the paper: what a card costs, or why it cannot be used now. */
  let tail: ReturnType<typeof line> | undefined;
  if (scroll?.looking && onTable()) return { state: '', title: '', named: false, headTools: [], primary: [], secondary: [], tools: [], summary: null };
  if (scroll?.looking) return { state: '', title: 'This is the past', named: false, headTools: [], primary: [], tools: [], summary: null,
    secondary: [line('play-instruction', screen.hasAttribute('data-stands') ? 'Tap the board to go on.' : 'Close the scroll to go on.')] };
  const active = armedResource(), res = shown ?? active, square = looking ?? inspected ?? selected, code = draft.position.board[square ?? -1];
  const check = choice.length || playingAction && !checkShown ? { mine: false, lines: [] as string[] }
    : checkLines(game.context, draft.position, player, onlineActive || gauntletActive || trySpotlight ? undefined : rivalName());
  // The scroll says "Check". The words add only the rule of a power that a player can miss.
  if (scroll) check.lines = check.lines.filter(words => /Death Touch|Darkness|Mercy/.test(words)).map(words => words.replace(/^Check: (.)/, (_, first: string) => first.toUpperCase()));
  const checks = res?.subject.kind === 'power' && check.lines.length ? [line('play-check', 'Check.')] : check.lines.map(t => line('play-check', t));
  // A refusal that the board says beside the square is not said again in the tray, as a notice or as the help line (critic, 24 December).
  const helpText = controls.help.textContent ?? '', help = notice && boardNotice && helpText === boardNotice ? '' : helpText, notices = notice && notice !== boardNotice ? [line('play-notice', notice)] : [];
  const m: ReaderModel = { state: turnState(check.mine, code), title: '', named: false, headTools: [], primary: [], secondary: [], tools: [], summary: null };
  const enemy = code && colorOf(code) !== player && square !== selected && !ended && !shown && !notice && !choice.length && !saveBlocked();
  if (code && (looking != null || enemy)) {
    const parts = subjectModel(m, { kind: 'piece', type: typeOf(code) }, colorOf(code));
    if (looking != null) describeSwap(parts.short, looking);
    if (enemy) m.title = (colorOf(code) ? 'Black ' : 'White ') + m.title;
    m.title += ' on ' + sqName(square!);
    if (enemy && onTable()) { m.named = true; m.art = pieceImage(code); m.headTools = [clipSign(pieces[typeOf(code)].name, () => { void openClip(pieceTopic(code), cells[square!], colorOf(code), square!); })]; }
    if (enemy && !onlineActive) parts.short.textContent = enemyRule(game.context, draft.position, square!, parts.short.textContent ?? '');
    m.secondary = [parts.short];
    return m;
  }
  if (saveBlocked()) {
    Object.assign(m, { title: writer.warning, tools: [button('Load the newer game', { onPress: () => {
      const now = readStored();
      if (!now.resume) { liveGame = false; home(); return; }
      writer.load(now.save); void start({ ...now.resume, level: levelOf(now.save!.skill), playedMs: savedPlayTime(now.save) });
    } })] });
    return m;
  }
  const seal = !ended && !notice && !res && !choice.length && gauntletRun?.sealLine?.(draft, square);
  if (seal) {
    m.state = ''; m.title = seal[0]; m.secondary = [line('play-instruction', seal[1])];
  } else if (choice.length) {
    const at = draft.position.board[choiceSquare];
    const target = at ? `${nameOf(at)} on ${sqName(choiceSquare)}` : sqName(choiceSquare);
    Object.assign(m, { state: target, title: choicePrompt(choice), named: true, headTools: [choiceCancel], primary: notices, tools: [choiceBox] });
  } else if (res?.card === -1 && onTable()) {
    m.state = ''; m.title = say({ moment: 'theirs', rival: '' })!.title; m.secondary = [line('play-last', theirCards())];
  } else if (res?.card === -1) {
    rivalCardsModel(m, res);
  }
  else if (res) {
    const parts = subjectModel(m, res.subject, res.side, active ? undefined : closeX(`Close ${res.name}`, () => {
      shown = null; notice = ''; reading = ended ? 'result' : 'normal'; update();
      focusOrBoard(res.control);
    }));
    if (!onlineActive && res.subject.kind === 'card' && res !== active && notice) {
      // The slip below the hand already says why this card cannot be played.
      m.primary = [parts.short];
    } else if (active && res !== active) {
      m.title = `${active.name} armed`;
      m.art = undefined;
      m.primary = [line(res.subject.kind === 'power' ? 'learn-short' : 'play-step', `${res.name}: ${notice || parts.short.textContent}`)];
    } else {
      m.primary = [...notices, ...(active && active.subject.kind !== 'piece' ? [line('play-step', targetCue(active.subject.id, draft.armedMoves, draft.now, selected, player))] : []), ...(active && res.hint && selected == null && !notice && active.subject.kind !== 'piece' && !['Freeze', 'IceWall', 'Haste'].includes(active.subject.id) ? [line('play-first-step', res.hint)] : []), ...checks];
    }
    if (res.side === player && res.subject.kind === 'power' && res.subject.id === 'Mercy') parts.short.textContent = mercyOpen;
    m.secondary = [...(parts.owner && !scroll ? [parts.owner] : []), parts.short, line('play-mark-line', '')];
    // The selected power already shows its name and crest below the board.
    if (res === active && res.subject.kind === 'power' && !notice && m.primary[0]) {
      m.art = undefined;
      m.title = (selected == null ? parts.short : m.primary[0]).textContent ?? res.name;
      // On short screens the first-use instructions can repeat the rule for two more lines.
      m.primary = form === 'compact' ? checks : m.primary.slice(1);
      if (selected == null) m.secondary = [];
    }
    // The card stands up in the hand and says its own name: the words say what it does, then what to press.
    if (onTable() && active && res === active) { m.title = res.name; m.primary = notices.length ? notices : [parts.short]; m.secondary = []; if (!notices.length && res.card != null) tail = line('play-cost', budgetLine(res) + '.'); }
    // A puzzle has one place for words, and the King alone has no corners on the board: the rule ends with the tap that it needs.
    else if (scroll && active && res === active) { m.title = ''; if (selected == null && !notice) { m.primary = [parts.short]; if (armedStep(draft.armedMoves, draft.now, null, player) === readingText.pickKing) parts.short.textContent += ` ${readingText.pickKing}`; } }
    // A press that cannot work says why, under the name. The next press takes the words away.
    if (scroll && res !== active) { m.headTools = []; m.primary = notices.length ? notices : m.primary; if (onTable() && notices.length && res.side === player) { m.primary = [parts.short]; tail = notices[0]; } }
    if (scroll) m.state = '';
    if (onTable() && (res.subject.kind === 'card' || res.subject.kind === 'power')) { m.named = true; m.art = res.card == null ? (res.subject.kind === 'power' ? powerMark(res.subject.id, true) : undefined) : cardArt(res.side, res.card); m.headTools = [clipSign(res.name, () => { void openClip(res.subject, res.control, res.side); })]; }
  } else if (draft.length) {
    m.state ||= text.ready;
    const net = onlineActive ? people?.controller?.state() ?? onlineState : undefined, draw = net?.draw;
    const ready = scroll && !draw ? '' : draw === 'theirs' ? 'Draw offered. Undo to accept.'
      : draw === 'mine' ? 'Draw offer sent. Your move is still unsent.'
      : scroll && net?.connection === 'offline' ? personTurn(net)!
      : checks.length ? (onlineActive ? 'Send turn, or undo.' : gauntletPrompt ? 'End turn to try it, or undo.' : 'End turn, or undo.')
      : onlineActive ? 'Not sent yet. Send turn or undo.' : ''; // the gold button says it
    const next = (draw === 'mine' || draw === 'theirs') && draft.canFinish && !notice ? ready : help || freeText() || (draft.canFinish ? ready : text.mustContinue);
    const short = !checks.length && draft.length === 1 ? stagedSlip(draft).title.replace(/\. Staged$/, '') : '';
    // The arrow on the board shows where the piece came from, so the words name only where it stands.
    const move = checks.length ? 'Check.' : short.replace(/ [a-h][1-8] ?([→×↔]) ?(?=[a-h][1-8]$)/, (_, sign) => sign === '→' ? ' to ' : sign === '×' ? ' captures on ' : ' swaps with ') || (draft.chain && draft.captures.length ? `Beast captures on ${sqName(draft.captures.at(-1)!)}` : '') || stepLines().at(-1) || 'Move ready';
    const step = draft.steps.at(-1), waits = !scroll || !step ? '' : (onTable() ? draft.steps.filter(({ move }) => !move.pass) : [step]).map(({ before, move }) => moveWords(before, move)).join(', '); // the whole turn, as the list will name it
    const reason = step && !onlineActive && controlReason(game.context, step.before, step.move);
    Object.assign(m, { title: waits ? waits + (stateMarks(game.context, draft.position).check != null ? ', check' : '') : move,
      primary: [line('play-step', reason ? next + ' ' + reason : next)] });
    if (onTable() && danger && !notice) m.primary = [line('play-loss', danger.line + (draft.chain && draft.targets(draft.previewMove!.from).length ? ' You can capture again.' : ''))];
    const acts = draft.previewMove ? { before: draft.now, move: draft.previewMove } : step;
    if (onTable() && acts) {
      // The piece that moves, also in the middle of its captures; a mark on an empty square has the picture of its card or power.
      const mover = acts.before.board[acts.move.from] || (acts.move.drop ? piece(acts.move.drop, player) : acts.before.board[acts.move.to]), by = mover ? undefined : resources.find(item => item.side === player && item.key && item.key === (acts.move.via ?? acts.move.power));
      m.named = true; m.art = mover ? pieceImage(mover) : by?.card != null ? cardArt(player, by.card) : by?.subject.kind === 'power' ? powerMark(by.subject.id, true) : undefined;
    }
  } else if (spotlightIdle()) {
    Object.assign(m, { title: trySpotlight!.hint, primary: [...notices, ...checks] });
  } else if (code && !ended) {
    // The piece's own effect lines come before its general rule (reading decision 18).
    const parts = subjectModel(m, { kind: 'piece', type: typeOf(code) }, colorOf(code));
    if (onTable()) parts.short.textContent = matchRule(typeOf(code), colorOf(code) === player, parts.short.textContent!);
    if (square != null) describeSwap(parts.short, square);
    // A Guard that is not on the board says nothing to a new player; how to win does.
    if (typeOf(code) === K && !draft.now.board.some(c => c && typeOf(c) === G))
      parts.short.textContent = parts.short.textContent!.replace(' Only a king can capture a Guard.', colorOf(code) === player ? '' : ' You never capture the King. Trap him.');
    if (colorOf(code) !== player) m.title = (colorOf(code) ? 'Black ' : 'White ') + m.title + (square == null ? '' : ' on ' + sqName(square));
    const blocked = square != null && (notice === text.noMoves || selected === square && colorOf(code) === player && !thinking
      && draft.open && !draft.armed && !draft.options(square).length);
    const why = blocked ? blockedReason(draft, square) : '';
    // A new piece that is only shut in, as most are at the start, teaches its rule first.
    const teach = blocked && (!notice || notice === text.noMoves) && newPieces.has(typeOf(code)) && shutIn(typeOf(code), why);
    if (blocked && !teach) m.title += ` is ${text.blocked.toLowerCase()}`;
    if (teach) parts.short.textContent += ` ${text.blocked}.`;
    else if (blocked && (!notice || notice === text.noMoves)) parts.short.textContent = why;
    else m.primary = [...notices, ...checks];
    m.secondary = [parts.short];
    if (onTable()) { m.named = true; m.art = pieceImage(code); m.headTools = [clipSign(pieces[typeOf(code)].name, () => { void openClip(pieceTopic(code), cells[square!], colorOf(code), square!); })]; }
  } else if (ended) {
    m.title = gauntletPrompt ? resultCause : 'Checkmate.'; // the checkmate hold, also when an online game has no draft; a result card has its own words
    if (gauntletPrompt && puzzleCheer) m.secondary = [line('play-instruction', puzzleCheer)]; // a solved Daily Puzzle: its explanation
  }
  else if (thinking) {
    // The computer chooses: the state alone. The computer acts: the sentence of the step that plays.
    // A plain move stands on the scroll at once. A card or a power also says what it does.
    const [first = '', ...rest] = scroll && !playingAction?.move.power ? [] : sentences(acting); Object.assign(m, { title: notice || first, secondary: (notice && first ? [first, ...rest] : rest).map(t => line('play-last', t)), art: playedCard(cpu(), playingAction?.move) });
  } else if (puzzleCardRule && !notice) {
    // A phone fits the check and rule in one paragraph. The board marks the attacker.
    const warning = check.mine && form !== 'wide' ? 'Check. ' : '';
    m.state = '';
    m.primary = warning ? checks.slice(1) : checks;
    m.secondary = [line('play-instruction play-daily-rule', warning + puzzleCardRule)];
  } else {
    const idle = selected == null && inspected == null && !draft.armed && !notice && !check.mine && (gauntletActive || !writer.warning);
    // Frameless turns log: when history already lists the newest move directly below, do not duplicate it here.
    const quietIdle = idle && game.history.length > 0 && !notice && !check.mine;
    const reply = !gauntletPrompt && !notice && hasPowerReply(game.history, player);
    // Use the first quiet turn for either side. A check, puzzle or connection warning takes priority.
    const fight = idle && !gauntletActive && !onlineActive && !game.history.length ? battleAt(game) : undefined;
    // The first words of a match (what is new, else the goal) take the place of a plain "your turn". turnState() says it without a full stop on the match table.
    const plain = m.state === text.ready || m.state === 'Your turn';
    if (gauntletPrompt && selected == null && inspected == null && !draft.armed && !notice) {
      // The paper has the goal, so this place says whose turn it is. An exercise says what to press.
      const task = gauntletRun?.task?.() ?? puzzleTask(), side = youPlay(), ask = task.ask ?? task.more;
      if (ask || task.line !== side) m.state = '';
      if (!ask && task.line !== side) m.title = side;
      if (check.mine) m.title = 'Your King is in check';
      m.secondary = ask ? [line('play-instruction', ask)] : [];
    } else if (reply) {
      if (check.mine && scroll) m.secondary = checks;
      else if (check.mine) {
        m.title = form === 'wide' && check.lines.length === 1 ? gameWords(check.lines[0]) : replyCheck(game.context, draft.position);
        if (check.lines.includes(mercyCheck)) m.primary = [line('play-check', mercyLimit)];
      }
      // The tray hides the log, so the line under "Your turn." says what the rival's card or power did. A small phone has three lines:
      // there a check stands alone, and the effect takes the place of "Your turn.". A phone on its side and an online match keep the log.
      if (!onlineActive && (scroll || form !== 'compact' || !check.mine && screen.dataset.layout === 'portrait')) {
        const effect = replyEffect(game.context, rivalTurn(game.history, player).filter(step => !step.move.pass));
        if (effect) { m.secondary = [line('play-last', effect)]; if (form === 'compact') m.state = ''; }
      }
    } else if (fight) {
      m.state = ''; m.title = text.openingGoal;
      // The threat is his: it stands on his scroll, under his name. A scroll too low for it leaves it here, with his name.
      m.secondary = [onTable() && foeHigh() ? line('play-instruction play-goal', say({ moment: 'first', rival: '' })!.line!) : line('play-instruction play-goal battle-line', `${rivalName()}: “${fight.line}”`)];
    } else if (matchIsNew && idle && plain && fresh()) {
      const [title, action] = newsLine(matchIsNew, game.rules, player);
      m.title = title; m.secondary = [line('play-instruction play-goal', action)];
    } else if (idle && !gauntletActive && !trySpotlight && plain && fresh()) {
      m.title = text.openingGoal;
      const army = armyNews || game.backRank === FIRST_DEAL ? text.newArmy : '';
      m.secondary = army ? [line('play-instruction play-goal', army)] : onTable() ? [line('play-instruction play-goal', say({ moment: 'first', rival: '' })!.line!)] : [];
    } else {
      const opening = form === 'wide' ? 'Select a piece to move. Hold it for help.'
        : 'Tap a piece to move. Hold it for help.';
      Object.assign(m, { title: notice || (check.mine && !scroll ? gameWords(check.lines[0]) : ''),
        primary: checks.slice(check.mine && !scroll && !notice ? 1 : 0),
        // The paper of an exercise stands over these lines: there is room for the notice alone.
        secondary: quietIdle || notice && screen.hasAttribute('data-seal') ? [] : [line('play-instruction', (idle && !scroll && last) || (fresh() ? opening : scroll ? '' : 'Choose a piece.'))] });
    }
  }
  if (onlineActive) { m.title = gameWords(m.title); m.state = gameWords(m.state); for (const node of [...m.primary, ...m.secondary]) { const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); while (walk.nextNode()) walk.currentNode.textContent = gameWords(walk.currentNode.textContent ?? ''); } }
  if (writer.warning && !onlineActive && !gauntletActive) {
    m.primary.unshift(line('play-notice', writer.warning));
  }
  if (onTable() && calmTurn(m.state)) m.state = ''; // the foot says it
  // Beside another line there is room for the count alone.
  m.note = quietLine();
  if (tail) { m.note = tail; return m; }
  // A small phone and a puzzle have three lines, and a check takes two: the count replaces the tip. A second attacker or a warning comes first.
  if (m.note && (form === 'compact' || gauntletPrompt)) {
    if (m.title && m.primary.length) m.note = undefined;
    else if (check.mine) m.secondary = [];
  }
  return m;
}
/** Temporary panels stay in the rail on wide screens. Outside input closes only. */
function closeFloating(focus = true) {
  if (scroll?.open) { scroll.close(focus); return; }
  const target = floatingSource;
  gameHelp?.close(); shown = null;
  update();
  if (focus && target?.isConnected) target.focus({ preventScroll: true });
}
/** The turns of the match for the scroll, the newest first. A free card and the move after it are one turn. The game has the
 * rival's action before the board plays it: its line waits for the last blow, or for the landing of a move without one. */
/** The moment of the match that "Look back" shows after the end: both scrolls go back with the board. */
let reviewing: number | undefined;
function scrollTurns(): ScrollTurn[] {
  const { history } = game, turns: ScrollTurn[] = [], plays = playingAction;
  const at = plays && !plays.again ? history.findIndex(step => step.move === plays.move) : -1;
  const shown = at < 0 ? history.length : plays!.landed || (plays!.hits ?? 0) >= (plays!.move.captures.length || 1) ? at + 1 : at;
  let parts: ScrollTurn | undefined;
  const told = new Set<string>();
  history.forEach(({ pos, move }, i) => {
    if (i >= shown) return;
    const after = history[i + 1]?.pos ?? game.pos, side = pos.turn as Color;
    if (!move.pass) {
      const words = moveWords(pos, move), actor = pos.board[move.from] || (move.drop ? piece(move.drop, side) : pos.board[move.to]);
      // A card on an empty square has no figure of its own: the piece that moves with it, or the King who plays it.
      parts = parts ? { ...parts, code: actor || parts.code, words: `${parts.words}, ${words}` }
        : { step: 0, own: side === player, who: side === player ? text.you : onlineActive ? 'Opponent' : rivalName(), code: actor || piece(K, side), words };
    }
    // An always-on power has its name in the first turn that needs it.
    const why = whyMove(game.context, pos, move); if (parts && why && !told.has(why)) { told.add(why); parts.why = why; }
    if (!parts || after.turn === side && i + 1 < shown) return;
    const mate = i + 1 === history.length && game.status === 'checkmate';
    turns.unshift({ ...parts, words: gameWords(parts.words), step: i + 1, check: mate ? 'checkmate' : stateMarks(game.context, after).check != null ? 'check' : '' });
    parts = undefined;
  });
  return turns;
}
/** In the other player's turn of an online game you can look back too: receiveOnline brings the match back before his move plays. */
const lookReady = () => !!board && (!thinking || screen.hasAttribute('data-watching')) && !playingAction && !choice.length && !fault && !arrangement && !draft.chain && !boardReplay.running && !saveBlocked() && !gameDialog && !ended;
/** Your king, as large as the rival's portrait. Pixel has a drawn bust; the other looks show the figure of the board. */
function ownBust() {
  const picture = el('img', 'own-bust'); picture.alt = ''; picture.draggable = false;
  picture.src = pixelArt() ? `/ui/pixel-art/${kingFile(player)}.webp` : pieceArt(kingFile(player));
  return picture;
}
/** Two glasses: one takes the colour, the other the light. */
const pastVeil = [el('div', 'past-veil'), el('div', 'past-veil past-shade')];
/** The grey glass over the past has a hole for each square of the move, as high as the figure that stands there. */
function holes(action?: Pick<Move, 'from' | 'to' | 'captures'>) {
  if (!action) { for (const glass of pastVeil) glass.style.clipPath = ''; return; }
  const box = screen.getBoundingClientRect(), open = new Set([action.from, action.to, ...action.captures]);
  const parts = [...open].map(square => {
    const { left, top, width: w, height: h } = cells[square].getBoundingClientRect(), x = left - box.left, y = top - box.top;
    // Only the square: a hole for the head above it would show a patch of the next square in colour.
    return `M${x} ${y}h${w}v${h}h${-w}z`;
  });
  for (const glass of pastVeil) glass.style.clipPath = `path(evenodd, "M0 0H${box.width}V${box.height}H0z${parts.join('')}")`;
}
/** The squares say what stands on the board that is shown: the match, or an old moment of it. */
function nameSquares(pos: Position) {
  cells.forEach((cell, square) => {
    const label = squareLabel(pos, square);
    if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label);
  });
}
/** Forced colours hide the scrolls (oak/scroll.css), also when they start in the middle of a match. */
const forcedColours = () => matchMedia('(forced-colors: active)').matches;
function makeScroll() {
  return matchScroll(screen, {
    turns: () => reviewing === undefined ? scrollTurns() : scrollTurns().filter(turn => turn.step <= reviewing!),
    figure: code => image(code, pieceView !== 'symbols'),
    ready: lookReady,
    busy: () => !!playingAction || boardReplay.running,
    free: () => !thinking && !draft.length && !draft.chain && !draft.armed,
    opening: () => foeHigh() && !onlineActive ? battleAt(game)?.line : undefined,
    show: step => {
      const { position, action } = recording(game).frame(step);
      gameHelp?.close(); pointNote?.clear(); pulse('tick');
      board!.select(null); board!.setPosition(position, game.context);
      board!.mark(mergeMarks(stateMarks(game.context, position), resultMarks(position, action ? [action] : [])));
      holes(action?.move);
      nameSquares(position); cells.forEach(cell => cell.removeAttribute('aria-description'));
      const turn = scrollTurns().find(turn => turn.step === step);
      announce(`${turn ? `${said(turn)}. ` : ''}This is the past.`);
    },
    home: () => { if (board) { board.setPosition(ended ? game.pos : draft.position, game.context); drawMarks(); announce('Back to the match.'); } },
    over: () => ended,
    replay: () => replySteps.length && !thinking && lookReady() && !draft.length ? replayReply : undefined,
    changed: () => { gameHelp?.close(); shown = null; notice = ''; selected = inspected = null; update(); },
  });
}
const rivalName = () => (gauntletActive && screen.dataset.puzzle !== 'daily') || trySpotlight ? text.computer : kingLabel(game.rules.kings[cpu()]?.king, cpu());
function currentHistory() {
  return historyGroups(game.history, [], (before, move) => gameWords(recordLine(before, move, before.turn !== player)),
    (move, side) => `${move} · ${side === player ? text.you : onlineActive ? 'Opponent' : rivalName()}`, text.stagedTurn);
}
function copyMovesButton() {
  const control = button('Copy moves', { onPress: async () => {
    try {
      const result = onlineActive ? onlineState?.view?.result : timedOutGame ? { winner: cpu(), reason: 'timeout' as const } : undefined;
      const transcript = moveTranscript(game, onlineActive || timedOutGame ? null : resigned, result);
      if (await copyText(transcript)) {
        control.querySelector('[data-button-label]')!.textContent = 'Moves copied';
        control.setAttribute('aria-label', 'Copy moves');
        announce('Moves copied.'); return;
      }
    } catch { /* The clipboard or transcript is unavailable. */ }
    control.querySelector('[data-button-label]')!.textContent = 'Try again';
    control.setAttribute('aria-label', 'Copy moves');
    announce('Could not copy moves.');
  } });
  return control;
}
function historyRows(groups: ReturnType<typeof currentHistory>, ink?: (node: HTMLElement, key: string) => void): HTMLElement[] {
  if (!groups.length) return [line('', text.noHistory)];
  return groups.map(group => {
    const section = el('section', 'play-history-turn');
    section.append(el('h4', '', group.title));
    for (const item of group.lines) {
      const row = line('play-history-line', item.line);
      row.dataset.historyKey = item.key; ink?.(row, item.key);
      section.append(row);
    }
    return section;
  });
}
function renderHistory() {
  const groups = currentHistory(), fresh = freshLine(groups, performance.now()), dry = time(160);
  // The new line goes from brown to ink one time. A redraw builds its node again: the motion goes on from its place.
  const ink = (node: HTMLElement, key: string) => {
    if (key === fresh.key && fresh.age < dry && !reducedMotion()) node.animate([{ color: 'var(--text-muted)', offset: 0 }], dry).currentTime = fresh.age;
  };
  // An open History moves the line only if it showed the line as it came.
  const inkIn = (view: HTMLElement) => { if (fresh.came) view.dataset.ink = fresh.key; return view.dataset.ink === fresh.key ? ink : undefined; };
  const openHistory = document.querySelector<HTMLElement>('.history-dialog .sheet-body');
  if (openHistory) {
    const reviewing = openHistory.contains(document.activeElement);
    openHistory.replaceChildren(...historyRows(groups, inkIn(openHistory)));
    if (reviewing) focusLastTurn(openHistory, true);
  }
}
function placeFloating() {
  if (!reader || !screen) return;
  // A power or card panel floats only in the normal reading: the result stays in its docked place (decision 124).
  const source = reading === 'normal' && shown?.card === -1 && !onTable() ? shown.control : undefined;
  const wasFloating = reader.dataset.floating === 'true';
  reader.dataset.floating = String(!!source);
  reader.classList.toggle('kd-paper', !!source);
  if (floatingSource && floatingSource !== source) floatingSource.setAttribute('aria-expanded', 'false');
  floatingSource = source ?? null;
  if (source) { source.setAttribute('aria-controls', reader.id); source.setAttribute('aria-expanded', 'true'); }
  reader.setAttribute('aria-label', shown?.name ?? text.last);
  const place = (panel: HTMLElement, anchor: HTMLElement) => {
    const box = screen.getBoundingClientRect(), at = anchor.getBoundingClientRect();
    const rail = screen.dataset.layout === 'wide';
    const railLeft = parseFloat(screen.style.getPropertyValue('--board-x')) + parseFloat(screen.style.getPropertyValue('--board')) + parseFloat(screen.style.getPropertyValue('--gap'));
    const left = rail ? railLeft : Math.max(4, at.left - box.left);
    const width = Math.min(rail ? parseFloat(screen.style.getPropertyValue('--rail')) : 380, box.width - 8);
    const wide = screen.dataset.form === 'wide';
    const { top, height } = panelBox(wide ? parseFloat(screen.style.getPropertyValue('--action-y')) : box.height,
      at.top - box.top, at.bottom - box.top);
    panel.style.setProperty('--panel-left', `${Math.min(left, box.width - width - 4)}px`);
    panel.style.setProperty('--panel-top', `${top}px`); panel.style.setProperty('--panel-width', `${width}px`);
    panel.style.setProperty('--panel-height', `${height}px`);
  };
  if (source) { place(reader, source); if (!wasFloating && keyed) detail.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }); }
}
function outsidePanel(event: Event) {
  if (event.type === 'pointerdown') swallowedPointer = false;
  if (document.body.dataset.page !== 'game' || document.querySelector('dialog[open]')) return;
  if ((event.target as Element).closest?.('.daylight-help-sheet, .daylight-help-shade')) return;
  if ((event.target as Element).closest?.('.play-menu-button, .play-cancel-armed, .play-book')) return;
  const target = event.target as Node;
  if (scroll?.open) {
    if (scroll.contains(target)) return;
    // A press on the past only comes back to the match. Else the press does its own work, and the scroll rolls up.
    const past = scroll.looking;
    scroll.close();
    if (past) { event.preventDefault(); event.stopImmediatePropagation(); swallowedPointer = event.type === 'pointerdown'; }
    return;
  }
  const active = reader?.dataset.floating === 'true' ? reader : null, control = floatingSource;
  if (!active || active.contains(target) || control?.contains(target)) return;
  event.preventDefault(); event.stopImmediatePropagation(); closeFloating(); swallowedPointer = event.type === 'pointerdown';
}
document.addEventListener('pointerdown', outsidePanel, true);
document.addEventListener('pointercancel', () => { swallowedPointer = false; }, true);
document.addEventListener('click', event => {
  if (swallowedPointer) { swallowedPointer = false; if (event.detail) { event.preventDefault(); event.stopImmediatePropagation(); return; } }
  outsidePanel(event);
}, true);

/** The names of the rival's cards for your scroll: what he can still play, then what he has used. */
function theirCards() {
  const used = (thinking ? game.pos : draft.position).used?.[cpu()] ?? 0, names = (spent: boolean) => game.context.rules.hands[cpu()].filter((_, k) => !!(used >> k & 1) === spent).map(id => cardName(id)).join(', ');
  return [names(false) && `${names(false)}.`, names(true) && `Used: ${names(true)}.`].filter(Boolean).join(' ');
}
/** The opponent's cards stay readable after use. A tap opens the rule without arming a card. */
function rivalCardsModel(m: ReaderModel, res: Resource) {
  const used = (thinking ? game.pos : draft.position).used?.[cpu()] ?? 0;
  const rows = game.context.rules.hands[cpu()].map((id, k) => {
    const row = button(cardName(id), { onPress: () => {
      openGameGuide(row, { kind: 'card', id });
    } });
    row.classList.add('play-rival-row');
    row.prepend(decorativeImage(el('img'), cardArt(cpu(), k)));
    if (used >> k & 1) {
      row.dataset.spent = 'true';
      row.append(el('small', '', readingBText.used));
    }
    return row;
  });
  const close = closeX(`Close ${res.name}`, () => { shown = null; notice = ''; update(); focusOrBoard(res.control); });
  const list = el('div', 'play-rival-rows'); list.append(...rows);
  Object.assign(m, { title: res.name, named: true, headTools: [close], primary: [list] });
}
/** The regular short rule names the King swap only when that swap is legal now. */
function describeSwap(short: HTMLElement, source: number) {
  if (typeOf(draft.position.board[source]) === M &&
      draft.options(source).some(move => move.swap && typeOf(draft.position.board[move.to]) === K && [source, move.to].every(sq => sq >> 3 === (player ? 7 : 0)))) {
    short.textContent = text.kingSwap;
  }
}
/** The narrator supplies one rule line and one route to the full rule. */
function subjectModel(m: ReaderModel, subject: LearnSubject, side: Color, action?: HTMLButtonElement) {
  const entry = learningEntry(subject, game.context, draft.position, side);
  Object.assign(m, { title: entry.name, named: true, ...(subject.kind === 'power' ? { art: powerMark(subject.id, true) } : {}), headTools: [
    ...(action ? [action] : []),
  ] });
  return { owner: subject.kind === 'power' ? line('learn-owner', `${side === cpu() ? readingText.computerPower : readingText.yourPower} · ${entry.uses}`) : null,
    short: line('learn-short', side === cpu() && subject.kind === 'power' ? opponentLines[subject.id] ?? entry.short : entry.short) };
}

function helpAvoid() {
  return [reader, ...screen.querySelectorAll('.play-opp, .play-own, .play-turn')].map(node => node.getBoundingClientRect());
}

const replyText = () => [...replySteps.flatMap(step => effectEndLines(game.context, step.before, step.move, step.after, player)), ...replySteps.map(step => recordLine(step.before, step.move, true)).filter(Boolean)].join(' ');
const cardArt = (side: Color, k: number) => { const id = game.context.rules.hands[side][k], art = RELEASED_CARDS.find(c => c.id === id)?.art; return cardPicture(art); };
/** The power as an enamel object: its name and its uses left. The computer's power only reads. */
function addPower(side: Color, parent: HTMLElement) {
  const r = game.context.rules, king = r.kings[side];
  if (!king) return;
  const uses = usesAllowed(king.power, r);
  const passive = uses === null || uses === 0 && (king.power === 'March' || king.power === 'Leap');
  const res: Resource = { subject: { kind: 'power', id: king.power }, side, key: passive ? null : POWER_TAG[king.power] ?? null, name: POWER_NAME[king.power], short: powerLines[king.power] ?? '', card: null, control: button(POWER_NAME[king.power], { onPress: () => pressResource(res) }) };
  const coin = el('span', 'play-power-coin'), mark = decorativeImage(el('img'), powerMark(king.power, true));
  const notches = el('span', 'play-power-notches'); notches.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < (uses ?? 0); i++) notches.append(el('i', 'play-power-notch'));
  coin.append(mark, notches);
  res.control.classList.add('play-power');
  const label = res.control.querySelector('[data-button-label]')!;
  const copy = el('span', 'play-power-copy'); copy.append(label, el('small'));
  res.control.append(coin, copy); resources.push(res); parent.append(res.control);
}
/** Only a free card or a copy names its cost. A card that uses the turn is the normal case and says nothing (owner, 24 December). */
function showCost(control: HTMLElement, cost: 'free' | 'turn' | 'copy') {
  if (cost === 'turn') delete control.dataset.cost; else control.dataset.cost = cost;
}
/** The four shared cards as painted cards. The Ribbon setting hides the paintings. */
function addCards(parent: HTMLElement) {
  const r = game.context.rules, hand = el('div', 'play-hand'); hand.setAttribute('role', 'group'); hand.setAttribute('aria-label', text.yourCards); parent.append(hand);
  openPile(screen, hand, () => { pileOpened = true; cue('lift'); update(); });
  r.hands[player].forEach((card, k) => {
    const key = card === 'MirrorB' ? 'mirrorb' : (Object.keys(TAG_POWER) as PowerTag[]).find(tag => TAG_POWER[tag] === card) ?? null;
    const res: Resource = { subject: { kind: 'card', id: card }, side: player, key, name: cardName(card), short: cardLine(card), card: k, control: button(cardName(card), { onPress: () => pressResource(res) }) };
    // A free card and a copy say so on the hand, even before they are selected.
    const atNoCost = key === 'growthb' || game.rules.markFree && key !== 'mirrorb' && isMarkTag(key ?? undefined);
    showCost(res.control, card === 'MirrorB' ? 'copy' : atNoCost ? 'free' : 'turn');
    const face = cardArt(player, k), picture = decorativeImage(el('img'), face.replace('/card-faces/', '/hand/'));
    // The hand crop is not in the offline install. The small face is.
    picture.addEventListener('error', () => { picture.style.visibility = ''; decorativeImage(picture, face); }, { once: true });
    res.control.prepend(picture); res.control.append(el('small', 'play-card-state'));
    const unavailable = el('i', 'play-card-unavailable');
    unavailable.setAttribute('aria-hidden', 'true');
    unavailable.append(tableMark('lock')); res.control.append(unavailable);
    // Keep words intact when a two-word card name wraps at the top edge.
    const words = res.name.split(' '), label = res.control.querySelector('[data-button-label]')!;
    label.replaceChildren(...words.flatMap((word, i) => [...(i ? [' '] : []), el('span', '', word)]));
    res.control.classList.add('play-card'); res.control.toggleAttribute('data-long', res.name.length > 9 && !res.name.includes(' ')); res.control.dataset.frost = String(key === 'freeze'); res.control.style.setProperty('--fan-angle', `${(k - (r.hands[player].length - 1) / 2) * 4}deg`);
    res.control.style.setProperty('--fan-drop', `${Math.abs(k - (r.hands[player].length - 1) / 2) * 2}px`); resources.push(res); hand.append(res.control); trackCard(res.control, key === 'freeze');
    // Pull a card up onto the board; hold it to open its page, the same page a tap opens.
    liftCard(res.control, screen, {
      ready: () => !!key && !thinking && !ended && !fault && !saveBlocked() && !arrangement && !choice.length && res.control.dataset.spent !== 'true' && (draft.armed === key || draft.armable(key)),
      lift: () => {
        if (draft.armed !== key) pressResource(res);
        if (draft.armed !== key) return [];
        return [...new Set(draft.armedMoves.map(move => isDirect(move) ? move.to : move.from))];
      },
      square: at => cells[at].getBoundingClientRect(),
      drop: square => tap(square, false),
      back: () => { if (draft.armed === key) pressResource(res); },
      read: () => { if (shown !== res && draft.armed !== key) pressResource(res); },
      name: res.name,
    });
  });
}
/** The accessible name of the computer's card group: each name and its used state (design section 5, b1). */
const handName = () => onlineActive || gauntletActive || trySpotlight ? gameWords(readingBText.rivalCards) : `${rivalName()}’s cards`;
const rivalLine = (used: number) => `${handName()}: ${game.context.rules.hands[cpu()].map((id, k) => `${cardName(id)}${used >> k & 1 ? `, ${readingBText.used.toLowerCase()}` : ''}`).join('; ')}.`;
function nameHand(control: HTMLElement, left: number, used: number) {
  const count = control.querySelector<HTMLElement>('.play-rival-count')!;
  count.textContent = String(left);
  count.dataset.unit = left === 1 ? 'card' : 'cards';
  control.setAttribute('aria-label', `${handName()}: ${text.cardsLeft(left)}`);
  control.setAttribute('aria-description', gameWords(rivalLine(used)));
}
/** The computer's four cards as one group in its strip (option b1): four small marks in the dealt order and one 44 px target. */
function addRivalCards(parent: HTMLElement): Resource {
  const res: Resource = { subject: { kind: 'card', id: game.context.rules.hands[cpu()][0] }, side: cpu(), key: null, name: handName(), short: '', card: -1, control: button(handName(), { onPress: () => {
    if (shown === res) { closeFloating(); return; } // the second press closes the panel, as aria-expanded says
    res.short = rivalLine((thinking ? game.pos : draft.position).used?.[cpu()] ?? 0); pressResource(res);
  } }) };
  res.control.classList.add('play-rival-cards');
  res.control.append(el('span', 'play-rival-count'));
  nameHand(res.control, game.context.rules.hands[cpu()].length, 0);
  res.control.prepend(...game.context.rules.hands[cpu()].map((_, k) => { const mark = el('span', 'play-rival-mark'); mark.style.backgroundImage = `url('${cardArt(cpu(), k)}')`; return mark; }));
  parent.append(res.control); return res;
}
/** Words in full sentences, never joined by a dot in the middle. */
function joinSentences(...parts: (string | null | undefined)[]) {
  return parts.filter(Boolean).map(part => part!.replace(/[.\s]+$/, '')).join('. ') + '.';
}
/** What an armed card costs, in the words of the slip and of the opened page. */
function budgetLine(active: Resource) {
  const cost = armedCost(draft.armedMoves, game.rules);
  return cost === 'Free + move' ? 'You can still move' : cost || (active.card != null ? 'Uses your move' : active.name);
}
function updateTurnSlip() {
  if (ended || fault || thinking && !shown) { controls.setSlip('', ''); return; }
  const active = armedResource();
  const cancel = active ? active.cancel ??= cancelArmed(active) : undefined;
  // A locked card explains itself in the reader. Keep the staged move above Undo.
  if (shown?.side === player && shown !== active && notice && (active || !draft.length || !onlineActive && shown.subject.kind === 'card')) {
    // With nothing else under way, the reader above already names the card: the slip gives only the reason.
    if (!active && !draft.length) {
      if (lockedPage() && !scroll) {
        closeCard ??= button('Close', { onPress: () => { if (shown) closeShown(shown); } });
        closeCard.classList.add('play-cancel-armed');
        closeCard.setAttribute('aria-label', 'Close ' + shown.name);
      }
      controls.setSlip(gameWords(notice), '', lockedPage() && !scroll ? closeCard : cancel);
      return;
    }
    const title = active ? `${shown.name}. ${active.name} is armed` : stagedSlip(draft).title;
    controls.setSlip(title, gameWords(notice), cancel);
  } else if (active) {
    const moves = draft.armedMoves;
    const cost = armedCost(moves, game.rules);
    if (shown && shown !== active) {
      // Inspecting another piece or power must not hide an unfinished choice.
      controls.setSlip(cost ? `${active.name} · ${cost}` : active.name, armedStep(moves, draft.now, selected, player), cancel);
      return;
    }
    const budget = budgetLine(active);
    controls.setSlip(budget, '', cancel);
  } else {
    const { title, detail } = stagedSlip(draft);
    // A single action already has a full sentence beneath the board. Keep a running record for chains.
    const recap = draft.length > 1 || !!draft.chain || !!shown || !!notice || !!choice.length;
    // The first capture of a chain is already the reader's title: the slip keeps only what Undo does.
    if (draft.length === 1 && draft.chain && !shown && !notice && !choice.length && detail) { controls.setSlip(detail, ''); return; }
    controls.setSlip(recap ? title : '', draft.chain || shown || notice || choice.length ? detail : '');
  }
}
function cancelArmed(active: Resource) {
  const label = `Cancel ${active.name}`;
  const cancel = button(text.cancel, { onPress: () => {
    pressResource(active); focusOrBoard(active.control);
  } });
  cancel.classList.add('play-cancel-armed');
  cancel.setAttribute('aria-label', label);
  return cancel;
}
/** Reading a card or a power keeps the chosen piece. Arming or cancelling one keeps it only when that piece still has a move to choose. */
function keepChosen() {
  if (selected == null || colorOf(draft.position.board[selected]) !== player || draft.armed && !draft.options(selected).some(m => !isDirect(m))) selected = inspected = null;
}
function pressResource(res: Resource) {
  if (arrangement) return;
  if (saveBlocked()) return;
  if (ended) return; // after the end the result card keeps its place (reading decision 21)
  gameHelp?.close(); skipBoard();
  if (ended) return; // the last reply can end the game inside skipBoard: the result keeps its place (decision 129)
  // A power that only explains itself, or says why it cannot act now, closes with the press that opened it.
  if (shown === res && res.subject.kind === 'power' && (res.side === cpu() || !res.key || !!notice && draft.armed !== res.key)) { closeShown(res); return; }
  clearChoice();
  // One card is up at most: another card of the hand, also a locked one, puts the first one down.
  if (res.side === player && res.card != null && res.key && draft.armed && draft.armed !== res.key) { draft.armed = null; keepChosen(); }
  reading = 'normal'; shown = res;
  const reason = res.side === player && res.card != null && res.key ? refusalReason({ draft, player, inputLocked: thinking, lockedLine: lockedLine() },
    { kind: 'card', index: res.card, key: res.key }) : null;
  const spent = res.control.dataset.spent === 'true', short = res.side === cpu() && res.subject.kind === 'power' ? opponentLines[res.subject.id] ?? res.short : res.short;
  // The owner line of the reading area names who has a power; the cancel line names a card or a power (reading decisions 19 and 22).
  if (res.side === cpu() || !res.key) notice = '';
  else if (draft.armed === res.key) { if (res.key !== 'freeze') cue('tick'); draft.arm(res.key); keepChosen(); shown = null; res.hint = undefined; notice = ''; update(); announce(cancelLine(res.subject.kind)); return; }
  else if (spent) notice = text.spent;
  else if (thinking) notice = fault ? gameWords(sideText.computerFailed) : gameWords(text.wait);
  else if (!draft.armable(res.key)) notice = !draft.open ? text.notYet : res.card == null && game.context.inCheck(draft.now) ? `${res.name} cannot stop the check.` : text.noTarget;
  else {
    draft.arm(res.key); keepChosen(); notice = '';
    if (draft.armed === res.key) paperSkin.playFlap('card-arm', res.key);
    if (res.key !== 'freeze') {
      cue('lift'); cue('clink'); pulse('light');
      if (res.card != null) later(90, () => { if (res.control.isConnected && draft.armed === res.key) edgeLight(res.control, { ms: 300, width: 2.4 }); });
    } resources.forEach(r => { r.hint = undefined; });
    const key = subjectKey(res.subject); if (!readHints().has(key)) res.hint = stepLine(res.subject);
  }
  if (notice && reason) {
    if (reason.line === 'No move now' && res.subject.kind === 'card') reason.line = cardCondition(draft, res.subject.id, onlineActive);
    if (reason.code === 'card-used' && !spent && reason.line === 'You used this card.') reason.line = 'One card a turn. Undo to play another.';
    notice = reason.line;
  }
  if (notice && res.key !== 'freeze') { cue('no'); pulse('refuse'); shake(res.control, { ms: 200, amplitude: 3 }); }
  update();
  if (res.hint && draft.armed === res.key) markHintSeen(subjectKey(res.subject));
  const owner = res.card == null ? ` ${res.side === cpu() ? readingText.computerPower : readingText.yourPower}${res.key ? '' : ', always on'}.` : '';
  const active = armedResource();
  const pending = active && active !== res ? ` ${active.name} is still armed.` : '';
  const armed = active === res ? [armedCost(draft.armedMoves, game.rules), armedStep(draft.armedMoves, draft.now, selected, player), whereLine(draft, selected)].filter(Boolean).join('. ') : '';
  announce(`${res.name}.${owner} ${short} ${notice || armed}${res.hint ? ` ${res.hint}` : ''}${pending}`.trim());
}
function applyPieceView() { screen?.toggleAttribute('data-symbols', pieceView === 'symbols'); board?.setSymbols(pieceView === 'symbols' ? symbolImage : undefined); setMotion(); }
// The scene has no travel for a symbol: symbols show each result at once.
// Interface motion follows the system setting and Motion speed Off (play/motion.ts reads the attribute).
function setMotion() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setInterfaceMotion(motion, reduce);
  setFxMotion(motion, reduce);
  if (reducedMotion()) mateHold?.finish();
  if (screen?.isConnected && seatRings) updateSeats();
  const pace = reduce || pieceView === 'symbols' ? 'off' : motion;
  board?.setMotion(pace);
  // Motion Off ends a running Replay: its restore shows the current draft.
  if (pace === 'off') boardReplay.cancel();
  // The player can turn Figures or motion back on before committing the puzzle.
  else if (gauntletPrompt && boardDrawn && !ended) preparePuzzleEnd(game);
}
// A sound before the board code (the Home sword slice): the sound code loads on its own (no modulepreload on Home)
// and starts the foley load. A beat that waits longer than LATE_SOUND_MS for it stays silent: it is past its moment.
const LATE_SOUND_MS = 150;
let sfxLoad: Promise<typeof import('../../render/sfx')> | undefined;
startFx((name, options) => {
  if (!sound) return;
  if (sfx) { sfx.playDaylightSound(name, options); return; }
  const asked = performance.now();
  sfxLoad ??= import('../../render/sfx').then(audio => { sfx ??= audio; audio.setSound(sound); if (sound && boardDrawn) audio.preloadFoley(); return audio; });
  sfxLoad.then(audio => { if (sound && performance.now() - asked < LATE_SOUND_MS) audio.playDaylightSound(name, options); }, () => { sfxLoad = undefined; });
});
setFxVibration(vibration);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { setMotion(); paperSkin.setReducedMotion(reducedMotion()); }); setMotion();
let firstTurnY: string | undefined;
/** The layout classes of decision 34 (layout.ts). The game box is the viewport after the safe areas, so its size is W and H. */
function layout() {
  if (!boardBox?.isConnected) return;
  // the slim-lip phone board (BoardFit.ts) changes only a board with the paper skin on a phone
  const fit = boardStyle !== 'classic' ? boardFit : 1, phoneFit = fit !== 1 && screen.clientWidth <= 500;
  keepRow = keepRoom();
  const hasHistory = game.history.length > 0;
  // Only the rival has a power or cards: the player's own row is empty, and a short puzzle gives it to the board.
  const theirs = gameType(game.context.rules), setup = gauntletPrompt && !game.context.rules.kings[player] && !cards(player) ? 'pieces' : theirs;
  const l = gameLayout(screen.clientWidth, screen.clientHeight, setup, fit, keepRow, hasHistory, gauntletActive && !gauntletPrompt, !!clockNode, theirs), changed = form !== l.form;
  firstTurnY = l.table ? `${l.readerY}px` : undefined; // the table keeps its places when the first move is there
  form = l.form;
  Object.assign(screen.dataset, { layout: l.kind === 'rail' ? 'wide' : 'portrait', form: l.form, short: String(l.form === 'compact'), hasHistory: String(hasHistory) });
  if (phoneFit) screen.dataset.boardfit = String(fit); else delete screen.dataset.boardfit;
  // Reserve the slip once per viewport. Spare rail or narrator space pays before the hand gives up any height.
  const slip = 44;
  const advance = l.form === 'wide' ? slip : 0;
  screen.toggleAttribute('data-log', !!l.table);
  if (l.table) {
    const { top, open, stands, shut, row, ...boxes } = l.table;
    if (gauntletPrompt) { // the goal of a puzzle has more room than your scroll: your king shows his whole crown over it, or he goes
      if (boxes.paper.y - boxes.bust.y < 30 && boxes.paper.x < boxes.bust.x + boxes.bust.w) boxes.bust = { ...boxes.bust, w: 0, h: 0 };
      boxes.log = boxes.paper;
    }
    screen.toggleAttribute('data-stands', stands);
    for (const [part, box] of Object.entries(boxes)) for (const [side, value] of Object.entries(box)) screen.style.setProperty(`--t-${part}-${side}`, `${value}px`);
    for (const [name, value] of Object.entries({ open, top, shut, row })) screen.style.setProperty(`--t-${name}`, `${value}px`);
    // A low window, or a hand: the paper of a puzzle has one line, and grows over the hand when it has more to say.
    screen.toggleAttribute('data-thin', boxes.log.h < 84);
    screen.toggleAttribute('data-disc', boxes.power.w < 100); // no room for the name of your power
    screen.style.setProperty('--t-more', `${(boxes.hand.h ? boxes.hand.y + boxes.hand.h : boxes.wait.y + boxes.wait.h) - boxes.log.y}px`);
  }
  const readerRoom = l.form === 'compact' && cards(player) && !gauntletPrompt ? 44 + keepRow : l.reader;
  const lift = l.kind === 'stack' ? Math.min(slip, Math.max(0, l.handY - l.boardY - l.board - readerRoom - 8)) : 0;
  const values = { board: l.board, opp: l.opp, own: l.own, fin: l.fin, reader: l.reader, 'usable-height': l.H, rail: l.col,
    col: (l.W - l.col) / 2, gap: l.gap, 'rail-top': l.railTop, 'rail-h': l.railH, 'board-x': l.boardX, 'board-y': l.boardY,
    'reader-y': l.readerY, 'hand-y': l.handY, 'action-y': l.actionY, 'slip-size': slip,
    'tray-y': l.handY - lift, 'tray-height': l.own - slip + lift + advance, 'commit-y': l.actionY + advance };
  for (const [name, value] of Object.entries(values)) screen.style.setProperty(`--${name}`, `${value}px`);
  // A rotation or a resize keeps the draft, the selection and the save; only the places change.
  const grid = boardBox.querySelector<HTMLElement>('.play-grid');
  if (boardStyle !== 'classic' && grid) requestAnimationFrame(() => placePaperGrid(grid));
  if (changed) { resetFit(); update(); } else { fitResult(); fitNarrator(); }
}
// The layout runs again when the game box changes size: a resize, a rotation, or safe-area values that arrive or change (iOS need P3).
const fit = new ResizeObserver(() => {
  layout();
  if (board && boardBox?.querySelector('.turn-guides')) requestAnimationFrame(() => drawMarks());
});
window.addEventListener('resize', () => {
  layout(); placeFloating();
});
/** The rings of the pieces beside a king say something only at the start, while his power is open, and while he or one of them is chosen. */
let sheltersUntil = Infinity;
function sheltersShown() {
  const at = selected ?? inspected, open = shown?.subject.kind === 'power' && (shown.subject.id === 'Mercy' || shown.subject.id === 'HolyLight');
  return open || performance.now() < sheltersUntil || at != null && inShelter(game.context, draft.position, at);
}
function drawMarks(looking?: number) {
  if (!board || screen.dataset.looking) return;
  if (arrangement && !ended) { board.select(arrangement.selected); board.mark(arrangement.marks()); return; }
  const source = looking ?? (draft.chain ? draft.previewMove!.from : selected);
  const picked = source != null && !thinking && !ended, targets = picked ? draft.targets(source) : [];
  const spotlightSq = !picked && typeof trySpotlight !== 'undefined' && trySpotlight && typeof onlineActive !== 'undefined' && !onlineActive && !game.history.length && !draft.length && !thinking && !ended ? trySpotlight.square : null;
  // A staged move waits for End turn: its piece hovers over the new square until the player ends the turn.
  const staged = playingAction || thinking || ended || draft.chain ? undefined : draft.steps.filter(({ move }) => move.from !== move.to).at(-1)?.move.to;
  board.hold?.(staged != null && !off() && draft.position.board[staged] && colorOf(draft.position.board[staged]) === player ? staged : null);
  board.select(picked ? draft.chain ? draft.captures.at(-1)! : source : spotlightSq, targets, targets.filter(sq => draft.at(source!, sq)[0].captures.includes(sq)));
  const options = !playingAction && performance.now() < nextMarksAt ? [] : playingAction ? [playingAction.move] : picked ? draft.options(source) : !thinking && !ended ? draft.armedMoves : [];
  const pos = playingAction?.before ?? (thinking ? game.pos : draft.position);
  const chooseActor = !playingAction && source == null && !!draft.armed && !options.every(isDirect);
  const preview = chooseActor ? actorMarks(draft.now, options, markFocus) : previewMarks(game.context, playingAction?.before ?? draft.now, options, markFocus, playingAction ? [] : draft.captures, picked ? draft.captures.at(-1) ?? source : undefined, !playingAction);
  const focus = preview.rings.find(r => r.role === 'focus')?.square;
  const hits = options.filter(m => m.captures.includes(focus!) || (m.shove?.from ?? m.to) === focus);
  // A square with a later choice (a new piece, a returned piece, capture or push) has no one result to name (check "play" fault 4).
  const action = new Set(hits.map(m => `${m.promo}:${m.drop}:${!!m.shove}`)).size > 1 ? undefined : hits.sort((a, b) => b.captures.length - a.captures.length)[0];
  const route = routeLine(preview), states = stateDescriptions(game.context, pos, player);
  const enemy = cells.length && inspected != null && inspected !== selected && looking == null && pos.board[inspected]
    && colorOf(pos.board[inspected]) !== player && !shown && !notice && !choice.length && !playingAction && !ended && !fault ? inspected : null;
  const attacks = enemy == null ? null : reachMarks(game.context, pos, enemy);
  const line = detail.querySelector<HTMLElement>('.play-mark-line');
  if (line) {
    const height = line.getBoundingClientRect().height;
    // A candidate action shows only for the square that the pointer or the keyboard is on, with its label (reading decision 22).
    line.textContent = action && !playingAction && focus === markFocus ? `${readingText.possible} ${[sentence(draft.now, action, false, cards(player)), route].filter(Boolean).join(' ')}` : '';
    // Keep the action space while the next-step marks pause or change their text.
    line.style.minHeight = `${Math.max(height, line.getBoundingClientRect().height)}px`;
  }
  if (!playingAction) for (const cell of cells) {
    const square = Number(cell.dataset.square), moves = picked ? draft.at(source, square) : options.filter(m => m.from === square);
    const descriptions = states.filter(state => state.squares.includes(square)).map(state => state.line);
    if (enemy != null && attacks?.has(square)) descriptions.push(attacks.get(square) === 'capture'
      ? `The ${nameOf(pos.board[enemy])} on ${sqName(enemy)} can capture this piece.` : `Attacked by the ${nameOf(pos.board[enemy])} on ${sqName(enemy)}.`);
    if (moves.length) descriptions.push(chooseActor ? `Choose this piece for ${armedResource()?.name}.` : `${readingText.possible} ${moves.map(m => sentence(draft.now, m, false, cards(player))).join(' ')}`);
    if (route && preview.steps.some(step => step.square === square)) descriptions.push(route);
    if (descriptions.length) cell.setAttribute('aria-description', gameWords(descriptions.join(' ')));
    else cell.removeAttribute('aria-description');
  }
  // Playback holds its target.
  // A finished game keeps the check marks of its last position; a landed move shows its own.
  const shelters = sheltersShown(), state = stateMarks(game.context, playingAction?.landed ?? pos, shelters);
  board.shelters?.(shelters);
  // A cue is a legal first step or a record of an action the player already took.
  // Use one marker per square, keeping check lines, lasting effects and forced landings.
  const interactive = cells.length > 0 && !ended && !thinking && !playingAction && !choice.length && !fault;
  let cued: Guides['squares'] | undefined;
  if (cells.length && boardBox.isConnected) {
    const pending = draft.previewMove ? [...draft.steps, { before: draft.now, move: draft.previewMove }] : draft.steps;
    const trace = screen.hasAttribute('data-trace-reply') && !pending.length ? lastActions : pending;
    const readingPiece = enemy ?? (!picked && inspected != null && pos.board[inspected] && !draft.length && !draft.armed
      && !choice.length && !playingAction && !ended && !fault ? inspected : null);
    const guides = interactive || readingPiece != null ? turnGuides(draft.now, picked ? source : null, options, chooseActor, draft.captures, trace)
      : choice.length ? { squares: new Map(), routes: [[choiceSquare]] } as Guides : null; // the square that the question is about
    cued = guides?.squares;
    if (guides) {
      if (readingPiece != null) guides.squares.set(readingPiece, 'inspect');
      attacks?.forEach((cue, sq) => { if (!guides.squares.has(sq)) guides.squares.set(sq, cue); });
      carried?.forEach((cue, sq) => guides.squares.set(sq, cue));
      preview.rings = preview.rings.filter(ring => !guides.squares.has(ring.square) || ring.role === 'landing');
      const drawn = guides.outcomes && !screen.dataset.seal; // the marks over the board already show the outcome
      if (drawn) preview.rings = preview.rings.filter(ring => ring.role !== 'landing' && !guides.outcomes!.some(o => o.to === ring.square));
      // A Beast shows its next bites and one quiet hint, never the whole chain in red (lead, 24 December).
      if (drawn && guides.outcomes!.some(o => o.kind === 'bite')) preview.rings = preview.rings.filter(ring => guides.squares.has(ring.square));
      if (drawn || markFocus === undefined && !draft.chain && !preview.steps.length && !options.some(m => m.shove || m.swap)) preview.paths = [];
    }
    if (!(interactive || screen.hasAttribute('data-watching') && !playingAction) || draft.armed || draft.length) names?.hide(false);
    const guideLabel = screen.querySelector('.play-book [data-button-label]');
    if (guideLabel && !names?.active && guideLabel.textContent !== text.guide) guideLabel.textContent = text.guide;
    const namePick = !!names?.active && selected == null && !arrangement && screen.hasAttribute('data-explore') && !saveBlocked();
    // Name only pieces already mentioned in the problem. Do not indicate a solution or take over their taps.
    const firstLook = interactive && screen.dataset.puzzle === 'learn' && !draft.length && !draft.armed &&
      !game.history.length && selected == null && inspected == null && !shown && !notice && gauntletPrompt;
    const labels = names?.active ? pieceLabels(draft.position.board, nameOf)
      : firstLook ? pieceLabels(draft.position.board, nameOf).filter(item => item.text && firstLook.includes(item.text))
        .map(item => ({ ...item, under: !!draft.position.board[item.first + (player ? 8 : -8)] })) : [];
    showGuides(boardBox, player, guides, labels, namePick);
    beastCount(controls.finish, draft);
    lenderLine(boardBox, player, interactive ? lenderOf(draft, picked ? source : null, markFocus) : null);
  }
  // The last reply stays marked, below the active cues, while the player chooses and stages a move.
  const recent = (playingAction ? lastActions.slice(0, -1) : lastActions).filter(action => action.before.turn === cpu());
  const reply = resultMarks(pos, recent.length || thinking || ended || playingAction?.before.turn === cpu() ? recent : replySteps);
  // A red ring is a record: a square with an active cue shows the cue.
  if (reply.hits) reply.hits = reply.hits.filter(square => !cued?.has(square));
  const marks = mergeMarks(reply, preview, ended ? { ...state, rings: [] } : state);
  if (checkPulse) {
    marks.check = checkPulse.square; marks.threats = checkPulse.threats;
    marks.checkProgress = checkPulse.progress;
  }
  drawPuzzleHint(marks, pos);
  board.mark(marks);
}
/** A Learn hint: a soft dashed ring on the piece (brass) and on its target, and a gentle pulse on the card or power to press. */
function drawPuzzleHint(marks: PlainMarks, pos: Position) {
  const hint = puzzleHint && !ended && !thinking && !playingAction ? puzzleHint : null;
  hint?.squares.forEach((square, i) => marks.rings.push({ square, color: i ? PLAIN.move : PLAIN.actor, role: 'focus', width: 1.1, size: pos.board[square] ? 1.12 : .78, dash: [4, 4] }));
  for (const cell of cells) {
    const i = hint ? hint.squares.indexOf(Number(cell.dataset.square)) : -1;
    if (i < 0 && !cell.dataset.hint) continue;
    // Remove the hint words of an earlier call, so that they never stack or stay after the hint goes.
    const base = (cell.getAttribute('aria-description') ?? '').replace(/\s*Hint: (?:start here|the target square)\.$/, '');
    if (i < 0) { delete cell.dataset.hint; if (base) cell.setAttribute('aria-description', base); else cell.removeAttribute('aria-description'); continue; }
    cell.dataset.hint = i ? 'target' : 'piece';
    cell.setAttribute('aria-description', `${base} Hint: ${i ? 'the target square' : 'start here'}.`.trim());
  }
  for (const res of resources) {
    const on = !!hint && res.side === player && (res.subject.kind === 'card' ? res.subject.id === hint.card : res.subject.kind === 'power' && !!hint.power);
    if (on) res.control.dataset.learnHint = 'true'; else delete res.control.dataset.learnHint;
  }
}
/** A solved Learn puzzle: the board's own checkmate moment (the King falls, the impact, the fanfare), with no result card. */
function puzzleWin() {
  drama.ended(game, 'solved');
  screen.querySelector('.play-toast')?.remove();
  const view = board, king = findKing(game.pos.board, game.pos.turn);
  if (!view || game.status !== 'checkmate' || king < 0) {
    cue(screen.dataset.seal === 'shot' ? 'ting' : 'victory'); pulse('success'); return;
  }
  view.skip(); view.setPosition(game.pos, game.context);
  if (finale?.playsCloseUp(boardStyle === 'pixel' ? 'pixel' : boardHost.dataset.engine, pieceView, reducedMotion()) && !document.hidden) {
    const cancel = finale.puzzleFall({ screen, board: boardBox, cells, square: king, threats: stateMarks(game.context, game.pos).threats,
      ...lastKings(), army: survivors(game.pos), plain: !game.rules.kings[game.pos.turn], fast: motion === 'fast' }, () => {
      void view.play({ kind: 'fall', square: king }).catch(() => {}); view.skip();
    });
    endResult = () => { endResult = undefined; cancel(); };
    return;
  }
  void view.play({ kind: 'fall', square: king }).catch(() => {});
  if (reducedMotion()) { cue('victory'); pulse('success'); return; }
  cue('impact'); pulse('heavy'); shake(boardBox, { amplitude: 2.5, ms: 240 });
  later(260, () => { if (!ended || board !== view) return; cue('victory'); pulse('success'); burst('sparks', at(cells[king]), { count: 12, ms: 700 }); });
}
/** Account settings and the game menu share the same save writer. */
function settings(): Settings {
  const write = () => {
    if (gauntletActive && gauntletPrompt === null) return; // a Gauntlet battle keeps the settings for this visit only: the saved game stays as it is
    if (!onlineActive && !gauntletActive && shell.route.place === 'game') writer.settings(prefs(), () => snapshot(draft, resigned, player, elapsedGame(), arrangement, clockState(), crown));
    // A puzzle plays at its own level: the player's level stays.
    else writer.settings({ ...prefs(), skill: readSave().save?.skill ?? SKILLS[gauntletKeep?.level ?? level] }, () => snapshot(new DraftTurn(next.game), null, 0));
  };
  return {
    pieceView, coords, sound, vibration, motion, thinkPause,
    music: arena.music, setMusic: arena.setMusic,
    crowd: arena.crowd, setCrowd: arena.setCrowd,
    voices: arena.voices, setVoices: arena.setVoices,
    setPieceView: value => { pieceView = value; store('kingdown.piece-view', pieceView); applyPieceView(); },
    setCoords: on => { coords = on; if (screen) screen.dataset.coords = String(coords); board?.setCoordinates(coords); write(); },
    setSound: on => { sound = on; if (sound) { unlockSharedAudioContext(); arena.unlock(); } sfx?.setSound(sound); if (!soundBound) arena.sound(sound); if (sound) sfx?.unlockSound(); paperSkin.setSound(sound); write(); },
    setVibration: on => { vibration = on; setFxVibration(on); storeVibration(prefs()); },
    danger: dangerMarks(), setDanger: on => { storeDangerMarks(on); if (screen?.isConnected && board && !ended) update(); },
    setMotion: value => { motion = value as Pace; setMotion(); paperSkin.setReducedMotion(reducedMotion()); write(); },
    setThinkPause: on => { thinkPause = on; store(PACE_KEY, on ? 'on' : 'off'); },
  };
}

function openPeopleLayer(open: (onClose: () => void) => PeopleSheet) {
  if (document.querySelector('dialog[open]')) return;
  const sheet = open(() => { void shell.closeLayer(); });
  if (sheet.isOpen) shell.openLayer(sheet.close);
}

let settingsDialog: HTMLDialogElement | undefined, settingsOpener: HTMLElement | undefined;
function openSettings(source: HTMLElement) {
  shell.settled(() => {
    if (shell.route.place !== 'play' || settingsDialog || document.querySelector('dialog[open]')) return;
    settingsOpener = source;
    const dialog = settingsSheet(settings(), {
      account: buildAccountSection(), onClose: closeSettings,
    });
    settingsDialog = dialog;
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('h2')!.focus({ preventScroll: true });
    shell.openLayer(() => shutSettings(false));
    if (peopleStatus === 'checking') void loadPeople().catch(() => {});
  });
}
function shutSettings(history: boolean) {
  if (!settingsDialog) return;
  settingsDialog.close();
  settingsDialog.remove();
  settingsDialog = undefined;
  const source = settingsOpener?.isConnected ? settingsOpener : homeSettingsButton();
  settingsOpener = undefined;
  source?.focus({ preventScroll: true });
  if (history) void shell.closeLayer();
}
function closeSettings() { shutSettings(true); }
function fromSettings(open: (source: HTMLButtonElement) => void) {
  closeSettings();
  shell.settled(() => {
    const source = homeSettingsButton();
    if (shell.route.place === 'play' && source) open(source);
  });
}

function buildAccountSection() {
  const host = people;
  const section = el('section', 'settings-account'), me = host?.host.me();
  section.append(el('h3', '', 'Account'));
  if (host && me && peopleStatus !== 'failed') {
    const name = me.handle ?? host.user?.name ?? 'Player';
    const friends = host.unkept;
    const due = el('p', 'account-note', host.leaving ? leavingText.due(host.leaving) : '');
    const keep: HTMLButtonElement = button(leavingText.keep, { kind: 'main', onPress: () => {
      if (keep.getAttribute('aria-busy') === 'true') return;
      setButtonState(keep, { busy: true }); void host.keepAccount().catch(() => { setButtonState(keep, {}); due.textContent = leavingText.failed; announce(leavingText.failed); });
    } });
    const face = button(figureText.change, { onPress: () => fromSettings(source => openPeopleLayer(onClose => chooseFigure(host.host, source, () => {
      onClose(); if (!source.isConnected) homeSettingsButton()?.focus({ preventScroll: true }); // a saved figure draws Home again
    }))) });
    face.classList.add('account-face'); face.setAttribute('aria-label', figureText.change); face.setAttribute('aria-haspopup', 'dialog');
    face.replaceChildren(profilePortrait(name, figureOf(me.icon, me.handle)));
    section.append(face, el('p', '', name),
      ...(host.leaving ? [due, keep] : []),
      ...(friends.length ? [button(guestText.keepYours(friends), { kind: 'main', onPress: () => fromSettings(source => keepSeat(host, source)) })] : []),
      button('Sign out', { onPress: () => { void host.signOut().catch(() => announce('Sign-out cannot finish. Try again.')); } }),
      button('Blocked players', { onPress: () => fromSettings(source => openPeopleLayer(onClose => blockedPlayers(host.safety, source, onClose))) }),
      ...(host.leaving ? [] : [button('Delete account', { kind: 'danger', onPress: () => fromSettings(source => openPeopleLayer(onClose => deleteAccount(source, host.deletion, onClose))) })]));
  } else if (peopleStatus === 'checking') section.append(el('p', '', 'Checking sign-in…'));
  else {
    const signIn = button(text.signIn, { onPress: () => fromSettings(accountSignIn) });
    signIn.setAttribute('aria-haspopup', 'dialog');
    const note = peopleStatus === 'failed' ? peopleError() : accountNote;
    if (note) section.append(el('p', 'account-note', note));
    section.append(signIn);
  }
  return section;
}
function showAccount() {
  const account = settingsDialog?.querySelector('.settings-account');
  if (!account) return;
  const next = buildAccountSection();
  if (!account.isEqualNode(next)) account.replaceChildren(...next.childNodes);
}

let gameDialog: HTMLDialogElement | undefined, gameDialogOpener: HTMLElement | undefined;
function showGameDialog(dialog: HTMLDialogElement, back?: () => boolean, source?: HTMLElement) {
  gameDialog = dialog;
  arena.menu(dialog.matches('.game-menu-dialog, .guide-dialog'));
  gameDialogOpener = source;
  document.body.append(dialog);
  dismissSheet(dialog, closeGameDialog);
  dialog.showModal();
  dialog.querySelector<HTMLElement>('[tabindex="-1"]')?.focus({ preventScroll: true });
  shell.openLayer(() => shutGameDialog(false), undefined, back);
}
function shutGameDialog(history: boolean) {
  const dialog = gameDialog;
  if (!dialog) return;
  gameDialog = undefined;
  arena.menu(false);
  if (dialog.hasAttribute('data-index')) {
    screen.removeAttribute('data-guide-index'); names?.hide();
  }
  dialog.close();
  dialog.remove();
  if (dialog.classList.contains('guide-dialog')) {
    closeGuidePanel();
    if (!dialog.hasAttribute('data-puzzle')) update();
  }
  const source = gameDialogOpener?.isConnected ? gameDialogOpener
    : dialog.hasAttribute('data-puzzle') ? document.querySelector<HTMLElement>('.table-title')
    : gameDialogOpener && screen.querySelector<HTMLButtonElement>('.play-result-review') || menuButton;
  gameDialogOpener = undefined; source?.focus({ preventScroll: true });
  if (history) void shell.closeLayer();
}
function closeGameDialog() { shutGameDialog(true); }
/** At game end, close the menu, pending decision and commit seal. Keep Guide and History open. */
function closeStaleDialogs() {
  endSeal(); casting?.cancel();
  if (gameDialog?.classList.contains('game-menu-dialog')) closeGameDialog();
  // Cancel releases the history layer and clears decision before the native dialog closes.
  const dialog = decision?.element;
  if (dialog?.open) {
    dialog.dispatchEvent(new Event('cancel'));
    dialog.close('cancel');
  }
}
function closeMenu(next?: () => void) {
  const route = shell.route, current = screen;
  closeGameDialog();
  if (next) shell.settled(() => {
    if (shell.route === route && screen === current && screen.isConnected) next();
  });
}
function openMenuDialog() {
  gameHelp?.close();
  closeFloating(false);
  shell.settled(() => {
    if (!screen.isConnected || document.querySelector('dialog[open]')) return;
    const dialog = el('dialog', 'kd-dialog sheet-dialog game-menu-dialog');
    dialog.setAttribute('aria-labelledby', 'game-menu-title');
    syncGameMenu(dialog, onlineActive ? people?.controller?.state() ?? onlineState : undefined);
    swipeSheet(dialog, dialog.querySelector('.menu-head')!, closeGameDialog);
    showGameDialog(dialog);
  });
}
// A turn can finish while Menu is open. Update only the actions that can change.
function syncGameMenu(dialog: HTMLDialogElement, state?: PeopleState) {
  const key = [state?.view?.revision, state?.phase, state?.canOfferDraw, state?.abortOpen,
    screen.hasAttribute('data-confirming'), canShowNames()].join('/');
  if (dialog.dataset.actions === key) return;
  dialog.dataset.actions = key;
  const menu = menuFor(state), body = dialog.querySelector<HTMLElement>('.sheet-body');
  if (!body) { dialog.append(menu); return; }
  const focus = document.activeElement;
  const controls = ['.menu-exit', '.online-menu-actions', '.sheet-body > .menu-resign'];
  for (const selector of controls) {
    const current = body.querySelector(selector), next = menu.querySelector(selector);
    if (current && next) current.replaceWith(next);
    else if (current) current.remove();
    else if (next && selector === '.menu-exit') body.prepend(next);
    else if (next && selector.endsWith('.menu-resign')) body.append(next);
    else if (next) body.querySelector('.menu-quick, .menu-preferences')?.before(next);
  }
  if (focus && !focus.isConnected) dialog.querySelector<HTMLElement>('.menu-head h3')?.focus({ preventScroll: true });
}
function menuFor(state?: PeopleState) {
  const actions = el('div', 'online-menu-actions'), table = onTable();
  const result = ended && detail.querySelector<HTMLElement>('.play-result');
  if (result) {
    const share = shareFor.get(result);
    actions.classList.toggle('menu-with-share', !!share);
    if (share) actions.append(share());
    if (!table && result.querySelector('.play-result-try')) {
      const another = button(text.newGame, { onPress: () => closeMenu(() => openNewGame(menuButton, { fromResult: true })) });
      another.setAttribute('aria-haspopup', 'dialog');
      actions.append(another);
    }
  }
  // A plain Replay stays in Menu beside the beam: it plays the rival's last turn again.
  const again = undoReplayState(draft.length, replySteps.length, thinking || ended || !!fault || !!arrangement || saveBlocked());
  if (state && !screen.hasAttribute('data-confirming')) {
    if (state.canOfferDraw) actions.append(button('Offer draw', { onPress: () => { void people!.controller!.offerDraw(); closeMenu(); } }));
    if (state.abortOpen) actions.append(button('End with no result', { onPress: () =>
      closeMenu(() => onlineDecision('abort', menuButton, state)) }));
    if (people && state.view && safetyShown(state.view, people.guestGame === state.view.game_id)) actions.append(...playerSafety(people.safety, safetyTarget(state.view),
      () => { void people?.controller?.refresh(); }, closeMenu, menuButton, openPeopleLayer));
  }
  return gameMenu(onlineActive ? { ...settings(), danger: undefined } : settings(), {
    table, onNew: table && !onlineActive ? () => closeMenu(() => { setupNext = true; home(true); }) : undefined,
    saveLine: !ended && !onlineActive && !gauntletActive ? writer.warning : '',
    onClose: () => closeMenu(),
    onHome: () => closeMenu(gauntletPrompt ? gauntletRun?.exit?.go ?? endGauntletAtHome : () => home(true)), homeLabel: gauntletRun?.exit?.label,
    showHome: !result && !screen.hasAttribute('data-watching') && !screen.hasAttribute('data-away'),
    onGuide: ended || screen.hasAttribute('data-log') ? () => closeMenu(openGameGuide) : undefined, // the table has no button for it
    onNames: canShowNames() ? () => closeMenu(() => {
      selected = inspected = null;
      update(); names?.show();
    }) : undefined,
    onHistory: game.history.length && (!scroll || gauntletPrompt || forcedColours()) ? /* a match has its scroll */ () => closeMenu(openGameHistory) : undefined,
    // Replay stands with the other exits, so the menu has equal rows.
    onReplay: again.enabled && again.replay && (!scroll || gauntletPrompt || forcedColours()) ? () => closeMenu(undoOrReplay) : undefined,
    onResign: () => closeMenu(openResign),
    // A puzzle (Learn or Daily) has no Resign: a resign would end in a normal result card with no retry.
    showResign: !ended && !gauntletPrompt && !screen.hasAttribute('data-confirming'),
    onlineActions: actions,
  });
}
function openResign() { showDecision(resignDialog, menuButton); }

/** An accidental tap must not settle a match or abandon an unconfirmed request. */
function onlineDecision(kind: 'draw' | 'discard' | 'abort' | 'send', source: HTMLButtonElement, original: PeopleState) {
  const host = people?.controller;
  if (!host || !onlineActive || ended || document.querySelector('dialog[open]')) return;
  const draw = kind === 'draw', abort = kind === 'abort', send = kind === 'send';
  const prompt = confirmDialog({
    title: send ? 'Decline the draw?' : abort ? 'End this game?' : draw ? 'Accept draw?' : 'Stop checking?',
    consequence: send ? 'Sending this turn also declines the draw. To accept, go back and undo your move.' : abort ? 'The game ends for both players. Nobody wins or loses.' : draw ? 'This ends the game in a draw.' : 'Your request may have arrived. This only clears the check on this device.',
    action: send ? 'Send & decline' : abort ? 'End game' : draw ? 'Accept draw' : 'Stop checking', cancel: abort ? 'Keep playing' : 'Back', fallback: menuButton,
    onConfirm() {
      if (!onlineActive || ended || host !== people?.controller) return;
      const current = host.state();
      if (current.view?.game_id !== original.view?.game_id || current.phase !== original.phase || current.request !== original.request) return;
      if (draw && current.draw === 'theirs') void host.answerDraw(true);
      if (send && current.draw === 'theirs' && current.canSend && current.view?.revision === original.view?.revision
        && draft === original.draft && !choice.length && !thinking) {
        void sendOnline(!freeText() && game.context.status(draft.position) === 'playing');
      }
      if (abort && current.abortOpen && current.view?.revision === original.view?.revision) void host.abort();
      if (kind === 'discard' && current.check?.canDiscard) void host.discard();
    },
  });
  screen.append(prompt.element);
  prompt.element.addEventListener('close', () => prompt.element.remove(), { once: true });
  showDecision(prompt, source);
}
function showDecision(prompt: ReturnType<typeof confirmDialog>, source: HTMLElement) {
  if (ended || document.querySelector('dialog[open]')) return;
  decision = prompt;
  const dialog = prompt.element;
  const closed = () => { decision = undefined; void shell.closeLayer(); };
  dialog.addEventListener('kd-before-close', closed, { once: true });
  prompt.open(source);
  shell.openLayer(() => {
    dialog.removeEventListener('kd-before-close', closed);
    decision = undefined;
    dialog.close();
  });
}
function placeGuide(dialog: HTMLDialogElement, board: Element) {
  const place = () => {
    const rect = board.getBoundingClientRect();
    const wood = parseFloat(board.closest<HTMLElement>('[data-log][data-layout=portrait]')?.style.getPropertyValue('--t-top') ?? '');
    const across = innerWidth - rect.right, under = wood ? innerHeight - wood + 4 : innerHeight - rect.bottom;
    const side = across >= 300 && under < 268;
    dialog.toggleAttribute('data-beside', side);
    dialog.toggleAttribute('data-diagram', side ? across >= 380 && innerHeight >= 360 : under >= 285 && innerWidth >= 360);
    dialog.style.setProperty('--guide-room', Math.floor(side ? across - 24 : Math.max(162, under - 4)) + 'px');
  };
  const observer = new ResizeObserver(place);
  observer.observe(board);
  window.addEventListener('resize', place);
  dialog.addEventListener('close', () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
  }, { once: true });
  place();
}
/** The page of a piece. A king with a power has the page of that power. */
function pieceTopic(code: number): LearnSubject {
  const king = typeOf(code) === K ? game.context.rules.kings[colorOf(code)] : null;
  return king ? { kind: 'power', id: king.power } : { kind: 'piece', type: typeOf(code) };
}
/** The play sign beside a name: one clip and one line. A look without clips opens the page of the Guide. */
async function openClip(subject: LearnSubject, source: HTMLElement, side: Color, square?: number) {
  const page = screen, here = () => page === screen && page.isConnected && !document.querySelector('dialog[open]');
  if (!here()) return;
  const guide = () => openGameGuide(source, subject, square, side), entry = learningEntry(subject, game.context, undefined, side);
  const id = subject.kind === 'piece' ? 'piece/' + LETTERS[subject.type] : `${subject.kind}/${subject.id}`;
  const dialog = boardStyle !== 'pixel' || !filmFits(subject, side === player, game.context.rules.kings.map(king => king?.power)) ? null : await clipWindow({ entry: { id, name: entry.name }, line: entry.short, still: reducedMotion, here, onClose: closeGameDialog, onGuide: () => closeMenu(guide) });
  if (!here()) return;
  if (dialog) showGameDialog(dialog, undefined, source); else guide();
}
function openPuzzleGuide(type: number, source: HTMLElement) {
  if (gameDialog) return;
  const dialog = el('dialog', 'kd-dialog guide-dialog');
  dialog.setAttribute('aria-label', text.guide);
  dialog.setAttribute('data-puzzle', '');
  placeGuide(dialog, source.closest('.seal-table')!.querySelector('.seal-board')!);
  function show(section?: string, entry?: string, focused = false) {
    dialog.replaceChildren(guidePage(section, entry, show, announce, { focused, backLabel: 'Puzzle', onBack: closeGameDialog }));
    dialog.scrollTop = 0;
  }
  show('New pieces', 'piece/' + LETTERS[type], true);
  showGameDialog(dialog, undefined, source);
}
/** `heldSide`: whose piece, power or card was pressed. Without it the side comes from the selected piece. */
function openGameGuide(source?: HTMLElement, requested?: LearnSubject, heldSquare?: number, heldSide?: Color) {
  if (document.querySelector('dialog[open]')) return;
  if (scroll?.looking) scroll.close(false); // the match comes back first, as it does before Menu
  const dialog = el('dialog', 'kd-dialog guide-dialog');
  placeGuide(dialog, boardBox);
  dialog.setAttribute('aria-label', text.guide);
  let guideSection: string | undefined, guideEntry: string | undefined;
  const { board } = draft.position;
  const { kings, hands, classicChess } = game.context.rules;
  const powers = [kings[player], kings[cpu()]].flatMap(k => k ? ['power/' + k.power] : []);
  const subjects = resources.filter(item => item.side === player || item.subject.kind === 'power');
  const status = new Map<string, string>();
  for (const item of subjects) {
    if (item.subject.kind === 'piece') continue;
    const id = item.subject.kind + '/' + item.subject.id;
    const { spent } = item.control.dataset;
    if (item.subject.kind === 'card') {
      status.set(id, spent === 'true' ? 'Used' : 'In hand'); // no Free or Varies tags: the page says what a card costs
    } else if (!status.has(id) || item.side === player) {
      const uses = item.control.querySelector('small')?.textContent;
      if (uses) status.set(id, uses);
    }
  }
  const match = {
    classic: classicChess,
    pieces: Array.from(new Set([...board].filter(Boolean).map(c => 'piece/' + LETTERS[typeOf(c)])))
      .sort((a, b) => Number('PNBRQK'.includes(a.slice(6))) - Number('PNBRQK'.includes(b.slice(6)))),
    cards: hands[player].map(id => 'card/' + id),
    powers,
    status: (id: string) => status.get(id),
    rival(id: string) {
      const theirs = kings[cpu()] && id === 'power/' + kings[cpu()]!.power && (side !== player || kings[player]?.power !== kings[cpu()]!.power);
      return theirs || side !== player && id.startsWith('piece/') ? cpu() ? 'Black' as const : 'White' as const : undefined;
    },
    describe: (topic: LearnSubject) => learningEntry(topic, game.context, undefined, side),
    example(id: string) {
      const power = kings[side]?.power;
      if (id === 'piece/P' && (power === 'Darkness' || power === 'March')) return 'power/' + power;
      if (id === 'piece/K' && (power === 'DeathTouch' || power === 'Mercy')) return 'power/' + power;
      return undefined;
    },
    rule(id: string) {
      const power = kings[side]?.power;
      const colour = side ? 'Black' : 'White';
      if (id === 'piece/P' && power === 'Darkness') return `Darkness lets ${colour} pawns step straight or diagonally forward. They capture only straight ahead.`;
      if (id === 'piece/P' && power === 'March') return `March lets ${colour} pawns move two squares forward from any row. Both squares must be empty.`;
      if (id === 'piece/K' && power === 'DeathTouch') return `The ${colour} King steps one square or captures without moving. It reaches one square, or two ahead or back if clear.`;
      if (id === 'piece/K' && power === 'Mercy') return `The ${colour} King steps 1 or 2 squares, also over friends. It captures only a pawn or Guard next to it.${kings[side ^ 1]?.power === 'Mercy' ? '' : ' The other King can give it check.'}`;
      if (id === 'piece/K' && power === 'Darkness') return `The ${colour} King can move one square, or two empty squares in any direction. It must land on a safe square.`;
      if (id === 'piece/K' && classicChess) return 'Move one safe square. Castling is allowed in this game.';
      if (id === 'piece/P' && classicChess && !powers.includes('power/Darkness')) return 'Move forward. Capture diagonally forward. En passant is allowed in this game.';
      if (id === 'piece/S' && (!game.rules.beastChains || game.rules.beastChainMax !== 3)) return learningEntry({ kind: 'piece', type: S }, game.context).short;
      if (id === 'card/March' && kings[player]?.power === 'March') return 'Your King already gives your pawns March. This card adds no moves.';
      return undefined;
    },
  };
  let stopIndex: (() => void) | undefined;
  function show(section?: string, entry?: string, focused = false, king = false) {
    const wasIndex = !!stopIndex;
    if (stopIndex) { stopIndex(); stopIndex = undefined; names?.hide(); }
    guideSection = section; guideEntry = entry;
    if (!focused) firstCard = undefined;
    dialog.replaceChildren(guidePage(guideSection, guideEntry, show, announce, { focused, king, backLabel: gauntletPrompt ? 'Puzzle' : 'Game', onBack: closeGameDialog, match, custom: customSetupEnabled() }));
    dialog.scrollTop = 0;
    if (wasIndex) dialog.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }
  function backGuide() {
    if (guideEntry === firstCard || !guideEntry || guideSection !== 'Live cards' || matchMedia('(min-width: 46.01em)').matches) return false;
    show(guideSection);
    return true;
  }
  // The toolbar follows the selected piece. The menu always opens the whole book.
  const square = heldSquare ?? inspected ?? selected;
  const code = source && square != null ? draft.position.board[square] : 0;
  let side = heldSide ?? (code ? colorOf(code) : shown?.side ?? player);
  const king = code && typeOf(code) === K ? game.context.rules.kings[side] : null;
  const subject = requested ?? (source && ((shown ?? armedResource())?.subject ?? (king ? { kind: 'power', id: king.power } as const
    : code ? { kind: 'piece', type: typeOf(code) } as const : undefined)));
  const read = (topic: LearnSubject, king = false) => {
    if (topic.kind === 'piece') show('New pieces', 'piece/' + LETTERS[topic.type], true);
    else if (topic.kind === 'power') show('The six Kings', 'power/' + topic.id, true, king);
    else { firstCard = 'card/' + topic.id; show('Live cards', firstCard, true); }
  };
  let firstCard: string | undefined;
  if (subject) read(subject, !requested && !!king && !shown && !armedResource());
  else if (source && canShowNames() && !scroll?.open && !shown) {
    pointNote?.clear();
    names?.show();
    stopIndex = boardGuide(dialog, {
      screen, board: boardBox, reader, footer: controls.buttons, all: () => show(), done: closeGameDialog,
      label: sq => (colorOf(board[sq]) ? 'Black ' : 'White ') + nameOf(board[sq]),
      read: sq => {
        const code = board[sq]; if (!code) return;
        side = colorOf(code);
        const king = typeOf(code) === K ? kings[side] : null;
        read(king ? { kind: 'power', id: king.power } : { kind: 'piece', type: typeOf(code) }, !!king);
      },
      resources: resources.map(item => ({
        control: item.control,
        name: (item.side === player ? 'Your ' : 'Opponent’s ') + item.name,
        read: () => { side = item.side; read(item.subject); },
      })),
    });
  } else show();
  showGameDialog(dialog, backGuide, source);
}
function finishActions(actions: HTMLElement) {
  const main = el('div', 'result-next'), rest = el('div', 'result-tools');
  const buttons = Array.from(actions.querySelectorAll<HTMLButtonElement>('button'));
  const decline = buttons.find(item => item.textContent === 'Decline');
  const homeButton = buttons.find(item => item.textContent === text.home || item.textContent === text.homeLabel);
  for (const item of buttons) {
    const label = item.querySelector<HTMLElement>('[data-button-label]');
    if (!label) continue;
    if (label.textContent === text.home || label.textContent === text.homeLabel) {
      item.classList.add('play-result-home'); label.textContent = 'Home'; item.prepend(tableMark('home'));
    } else if (item.classList.contains('play-result-new')) {
      item.prepend(tableMark(item.dataset.guest ? 'duel' : 'setup'));
    } else if (item.classList.contains('play-result-try')) {
      item.prepend(tableMark('crown'));
    }
  }
  const primary = buttons.find(item => item.dataset.kind === 'main');
  if (primary) main.append(primary);
  if (decline) main.append(decline);
  else if (homeButton && primary) main.append(homeButton); // without a main button, all stand in one row
  const replay = buttons.find(item => item.classList.contains('play-result-review'));
  if (replay) rest.append(replay);
  for (const item of buttons) if (item.parentElement === actions) rest.append(item);
  // Where each one stands on the table: the gold step, the plate at its left, and the paper of your scroll.
  for (const item of buttons) item.dataset.place = item === primary ? 'gold' : item === (decline ?? homeButton) ? 'left' : 'paper';
  // The next match has one full-width plate, and up to three equal ones below it.
  if (actions.classList.contains('play-result-solo') && primary && homeButton && rest.childElementCount < 3) {
    rest.append(homeButton);
    actions.classList.add('result-simple');
  }
  if (main.childElementCount) actions.append(main);
  if (rest.childElementCount) actions.append(rest);
}
/** After a loss to the Bot the offer makes room for the turn that cost the match, once the search is sure of it. Without an offer it is Look back that opens on this turn. */
function showCostlyTurn(card: HTMLElement, verdict: string) {
  const source = game, side = player;
  if (!normalBotMatch() || timedOutGame || battleAt(source)) return;
  void import('./turning-point').then(({ costlyTurn }) => costlyTurn(source, side, () => game === source && ended && reading === 'result')).then(turn => {
    const offer = card.querySelector<HTMLElement>('.play-result-try, .play-result-puzzle') ?? card.querySelector<HTMLElement>('.play-result-review');
    if (!turn || !offer || !card.isConnected) return;
    const control = reviewLastMove(verdict, turn);
    control.dataset.place = offer.dataset.place;
    // Never under a finger or the focus of a keyboard: the offer that is pressed now opens.
    const change = () => { if (offer.matches(':active, :focus')) { later(600, change); return; } offer.replaceWith(control); refit(); };
    change();
  }).catch(() => { /* The page stays as it is. */ });
}
/** The same match again from a turn of it. It counts for nothing: the first result stays. */
function playFrom(moves: readonly string[], source: HTMLButtonElement) {
  const first = game.history[0]?.pos ?? game.pos;
  const draft: NewGameDraft = { ...next, setup: gameType(game.rules), level: gameLevel, player, back: game.backRank, ...!game.backRank && { fen: toFen(first) }, rules: game.rules, game, moves };
  startOver(source, () => { void start(undefined, undefined, draft, { keepBoard: boardDrawn }); });
}
function reviewLastMove(verdict: string, turn?: CostlyTurn) {
  const control: HTMLButtonElement = button(turn ? 'Show my mistake' : 'Look back', { onPress: () => {
    const view = board, recording = game;
    if (gameDialog || !view || !ended || reading !== 'result' || !recording.history.length) return;
    openRecording({
      game: recording, board: view, anchor: detail, verdict,
      fall: (recording.status === 'checkmate' || !onlineActive && resigned === cpu()) && (!onlineActive || onlineState?.view?.result?.reason === 'checkmate')
        ? { screen, board: boardBox, cells, ...lastKings(), won: recording.pos.turn !== player, fast: motion === 'fast' } : undefined,
      current: () => board === view && game === recording && ended && reading === 'result',
      reduced: () => !replyMotion(),
      describe: (before, move) => gameWords(sentence(before, move, before.turn !== player, cards(before.turn))),
      copyMoves: copyMovesButton,
      turn: turn && { ...turn, play: () => { closeGameDialog(); playFrom(turn.moves, control); } },
      show: dialog => showGameDialog(dialog, undefined, control), close: closeGameDialog,
      step: index => { reviewing = index < recording.history.length ? index : undefined; scroll?.update(); },
      restore: () => {
        drawMarks();
        if (fallen()) {
          const square = findKing(game.pos.board, game.pos.turn);
          if (square >= 0) void view.play({ kind: 'fall', square, still: true }).then(() => drawMarks()).catch(() => {});
        }
      },
    });
  } });
  if (!turn) control.prepend(tableMark('clock'));
  control.classList.add(turn ? 'play-result-turn' : 'play-result-review'); control.setAttribute('aria-haspopup', 'dialog');
  return control;
}
function focusLastTurn(body: HTMLElement, preventScroll = false) {
  const lastTurn = body.querySelector('h4');
  if (lastTurn) { lastTurn.tabIndex = -1; lastTurn.focus({ preventScroll }); }
}
function openGameHistory(source?: HTMLElement) {
  if (document.querySelector('dialog[open]')) return;
  const dialog = el('dialog', 'kd-dialog sheet-dialog history-dialog');
  const head = el('header', 'sheet-head'), title = el('h3', '', text.history);
  title.id = 'game-history-title'; title.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', title.id);
  head.append(title, ...(game.history.length ? [copyMovesButton()] : []), closeX('Close moves', closeGameDialog));
  const body = el('div', 'sheet-body');
  body.append(...historyRows(currentHistory()));
  dialog.append(head, body);
  showGameDialog(dialog, undefined, source);
  if (source) {
    dialog.dataset.review = 'last';
    focusLastTurn(body);
  }
}

/** The film over the Guide: Back closes the film and keeps the page. */
function openGuideFilm() {
  shell.settled(() => {
    const film = showFilm();
    film.addEventListener('close', () => { void shell.closeLayer(); }, { once: true });
    shell.openLayer(() => film.close());
  });
}
function closeHomeGuide() {
  shell.closeReading();
}

/** A reload on the open result card: the board code loads, then one more read of the save. No code or another game: Home. Another route: the restore gives way. */
async function restoreResult(route: Route) {
  const loading = el('p', 'people-loading', 'Loading your game…');
  const slow = setTimeout(() => { if (shell.route === route) root.prepend(loading); }, 300);
  try { await loadBoardCode(); } catch { announce(text.loadFailed); }
  if (shell.route === route) {
    const stored = readStored(), result = boardCode ? markedResult(stored) : null;
    if (result) { writer.load(stored.save); await start(result); }
    else shell.go({ place: 'play' }, true, true);
  }
  clearTimeout(slow); loading.remove();
}
let openingPractice: ReturnType<typeof pageWait> | undefined;
function renderPlace(route: Route) {
  openingPractice?.close();
  openingPractice = undefined;
  if (reload) { reload = false; void restoreResult(route); return; }
  if (!gauntletRun?.fromResult) clearResult();
  // Forward from the Learn map starts Learn again, so the run of the open map ends first.
  if (route.place !== 'game' || gauntletPrompt || route.practice) leaveGauntlet();
  homePoll?.update();
  if (route.place !== 'play') clearInviteLinkStatus();
  // Only the scene's own address keeps its ?try, for a reload. A later page of this visit does not open the scene again.
  if (route.place !== 'game' && !shell.firstDraw) clearTry();
  if (route.place !== 'play' && route.place !== 'you' && route.place !== 'person') leaveHome();
  if (route.place === 'online') { void openOnline(route.entry!); return; }
  if (route.place === 'join') {
    onlineActive = false; people?.stopGame();
    document.body.dataset.page = 'join'; root.replaceChildren(el('p', 'people-loading', landingText.loading));
    void loadPeople().then(async host => { const { landingPage } = await import('../people/screens/landing'); if (shell.route.place === 'join') { document.body.dataset.page = 'join'; root.replaceChildren(landingPage(host.host, route.entry ?? '')); void host.host.guest?.counts?.().then(on => { if (on) pageBeacon('friend', inApp); }); } }).catch(() => shell.go({ place: 'play' })); return;
  }
  if (route.place === 'person') { personFlow(); return; }
  if (onlineActive) { onlineActive = false; onlineState = undefined; people?.stopGame(); liveGame = false; }
  pauseLocalGame();
  gameHelp?.close(); closeGuidePanel();
  if (route.place === 'game') {
    if (mountLinkedPuzzle(route)) return;
    const scene = inMemory() ? null : tryDraftFromSearch(location.search, { options });
    if (scene) { shell.go({ place: 'play' }, false, true); home(); void openTry(scene, true); return; }
    // The match that this page left. If another tab has played since then, the stored match opens.
    if (liveGame && !ended && (inMemory() || !writer.changed)) { void start({ game, draft, level: ownLevel(), player }); return; }
    if (gauntletActive || gauntletLink()) { shell.go({ place: 'play' }, false, true); home(); return; }
    const now = readStored();
    if (now.resume) { writer.load(now.save); void start({ ...now.resume, level: levelOf(now.save!.skill), playedMs: savedPlayTime(now.save) }); return; }
    shell.go({ place: 'play' }, false, true); home(); return;
  }
  if (route.place === 'play') {
    home();
    if (route.practice && !shell.firstDraw) mountLinkedPuzzle(route);
    return;
  }
  if (route.place === 'you') {
    shell.go({ place: 'play' }, false, true);
    home();
    openSettings(homeSettingsButton() ?? root);
    return;
  }
  endResult?.(); rewind?.finish(); seatFrame?.finish(); boardReplay.cancel(); generation++; engine.cancel(); stopCoach(); endEntry(); endCardFlight(); cancelCheckPulse(); casting?.cancel(); board?.dispose(); board = undefined; endReply = null;
  document.body.dataset.page = route.place;
  if (route.place === 'guide') root.replaceChildren(guidePage(route.section, route.entry,
    (section, entry) => shell.go({ place: 'guide', ...(section && { section }), ...(entry && { entry }) }, true, true),
    announce, { onBack: closeHomeGuide, onIntro: openGuideFilm, custom: customSetupEnabled() }));
}
const gauntletLink = () => /[?&](?:daily|gauntlet|gauntletTest|puzzles)=(?!0?(?:&|#|$))/.test(location.search);
// ?daily=1 and ?puzzles=1 open the Daily Puzzles; ?daily=<date> stays the five-battle Daily Gauntlet.
// The think pause is off by default. The Think pause setting turns it on; `?pace=1` and `?pace=0` set it for the visit.
function pacedReplies() { return thinkPauseOn(new URLSearchParams(location.search).get('pace'), thinkPause); }
const puzzleLink = () => { const q = new URLSearchParams(location.search); return q.get('daily') === '1' || q.get('puzzles') === '1'; };
// ?learn=1 opens Learn the pieces (its map); ?learn=2 to ?learn=20 open that puzzle when it is open.
const learnLink = () => /^(?:[1-9]|1\d|20)$/.test(new URLSearchParams(location.search).get('learn') ?? '');
// Only a reload of the normal game screen opens the marked card again, in the same history entry.
let reload = location.hash === '#game' && !parseTryPiece() && !puzzleLink() && !learnLink() && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload' && !!markedResult(readStored());

function endGauntletAtHome() {
  leaveGauntlet();
  // Step back to the Home behind the puzzle. A new Home entry would leave the puzzle's entry behind it, and Back would
  // open the saved match there and start its clock.
  if (shell.route.practice || shell.route.place === 'game') {
    shell.settled(() => {
      // The puzzle has taken its link out of its own entry. The Home behind it still has the link, so a reload would open it.
      const left = new URL(location.href); left.searchParams.delete('try');
      shell.closeReading();
      shell.settled(() => {
        if (shell.route.place === 'play' && !shell.route.practice) history.replaceState(history.state, '', location.pathname + left.search + location.hash);
      });
    });
    return;
  }
  home();
}

/** A puzzle from the Learn map gets its own history entry, also while the board loads. So Back opens the map. */
function leaveMap() {
  if (shell.route.place === 'play' && shell.route.practice === 'learn') shell.go({ place: 'game', practice: 'learn' }, false);
}

/** Open the puzzle link on load or when history returns to its game entry. */
function mountLinkedPuzzle(route: Route): boolean {
  const daily = route.practice === 'daily' || puzzleLink();
  if (!daily && route.practice !== 'learn' && !learnLink()) return false;
  openingPractice?.close();
  const search = location.search;
  const wait = openingPractice = pageWait(daily ? 'Daily Puzzles' : 'Learn', () => {
    const url = new URL(location.href);
    for (const key of daily ? ['daily', 'puzzles'] : ['learn']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
    wait.close();
    openingPractice = undefined;
    if (route.practice) shell.closeReading();
    else if (route.place === 'game') shell.go({ place: 'play' }, true, true);
    else home();
  });
  const stillHere = () => openingPractice === wait && shell.route === route && location.search === search;
  // A match that only this page holds must not go with a new page.
  const free = () => stillHere() && !inMemory();
  const fail = () => { pageFailed(daily ? 'daily' : 'learn'); if (stillHere()) wait.failed(); };
  if (daily) void loadPage('daily', () => import('../daily-puzzles/controller'), free).then(({ mountDailyPuzzles }) => {
    if (!stillHere()) return;
    wait.close();
    gauntletRun = mountDailyPuzzles({
      play: playPuzzle,
      trap: puzzleBoard,
      notice: line => { if (document.body.dataset.page === 'game' && screen?.isConnected) showGameMessage(line, { quiet: true, stay: true }); else announce(line); },
      // A solve plays the board's win moment (puzzleWin), as in Learn. The controller plays no win cue.
      solved: (line, more) => {
        ended = true; resultCause = line; puzzleCheer = more ?? ''; selected = inspected = null;
        update(); puzzleWin();
      },
      home: endGauntletAtHome,
      announce,
    });
  }).catch(fail);
  else void loadPage('learn', () => import('../learn/controller'), free).then(async ({ mountLearn }) => {
    const { withPractice } = await import('./first/book');
    if (!stillHere()) return;
    wait.close();
    // The opening puzzle after a loss opens once. Without this, the map's own entry would open it again on Back.
    if (route.afterWarmup) shell.go({ place: 'play', practice: 'learn' }, false, true);
    gauntletRun = withPractice(mountLearn, replayPuzzleReply, puzzleBoard)({
      trap: puzzleBoard,
      afterWarmup: route.afterWarmup,
      bot: replacement() || sessionPanel() ? undefined : () => {
        endGauntletAtHome();
        shell.settled(() => {
          const source = root.querySelector<HTMLButtonElement>('.home-quick, .home-side-new');
          if (source) quickBot(source, true);
        });
      },
      daily: () => {
        endGauntletAtHome();
        shell.settled(() => shell.go({ place: 'play', practice: 'daily' }));
      },
      guide: section => {
        endGauntletAtHome();
        shell.settled(() => {
          shell.go({ place: 'guide', section });
          // The Learn sheet still closes on the screen, so the shell saw an open dialog and moved no focus.
          root.querySelector<HTMLElement>(':scope > :not(.shell-departing) h1')?.focus({ preventScroll: true });
        });
      },
      play: (round, replaceRoute) => { if (!replaceRoute) leaveMap(); return playPuzzle(round, replaceRoute); },
      toMap: () => {
        // A reload of a puzzle draws the map on the puzzle's entry. Then only the history goes back.
        const drawn = shell.route.place === 'play';
        if (shell.backToMap()) return !drawn;
        shell.go({ place: 'play', practice: 'learn' }, false, true);
        return false;
      },
      notice: line => { if (document.body.dataset.page === 'game' && screen?.isConnected) showGameMessage(line, { quiet: true, stay: true }); else announce(line); },
      solved: line => { ended = true; resultCause = line; selected = inspected = null; puzzleHint = null; update(); puzzleWin(); },
      home: endGauntletAtHome,
      announce,
      draft: () => draft,
      hint: hint => { puzzleHint = hint && { ...hint, squares: hint.squares.map(parseSq) }; if (board) drawMarks(); },
      reduced: reducedMotion,
    });
  }).catch(fail);
  return true;
}
const sceneReload = location.hash === '#game' && !!parseTryPiece();

const shell = mountShell(root, renderPlace);
if (reload) shell.go({ place: 'game' }, false, true);
// Home does not wait for the symbol files (launch decision 45): the small board and the Symbols view take them when they come.
shell.start();
window.addEventListener('kingdown-interface-ready', handOffPlay, { once: true });
// A dated Daily Gauntlet or ?gauntlet= link loads the Solo Gauntlet.
if (!mountLinkedPuzzle(shell.route) && gauntletLink()) void import('../gauntlet/controller').then(({ mountGauntlet }) => {
  // On a slow line the player can already be in a match or a scene, or on another page.
  if (starting || gauntletRun || liveGame || onlineActive || !['play', 'game'].includes(shell.route.place)) return;
  gauntletRun = mountGauntlet({
    play: playGauntlet,
    stop: () => { generation++; engine.cancel(); stopCoach(); endResult?.(); endReply = null; board?.skip(); thinking = false; ended = true; liveGame = false; stopGameTime(); if (screen) screen.inert = true; },
    home: endGauntletAtHome,
    announce,
  });
}).catch(() => announce(text.loadFailed));
// A ?try=<piece> link opens a one-turn position with that piece selected.
const tried = tryDraftFromSearch(location.search, { options });
// The address keeps it, so a reload opens the scene again, in the same history entry.
// The cover of the link (next.html) goes when the scene stands, or says that it cannot.
if (tried) openTry(tried, sceneReload).finally(() => (globalThis as { kdCover?: { settle(): void } | null }).kdCover?.settle());
homePoll = runPoll(() => document.body.dataset.page === 'home' && shell.route.place === 'play' && (people?.signedIn || people?.guestSeat && people.views.length)
  ? { view: people.views.find(view => view.status === 'playing' || view.status === 'waiting' || view.status === 'setup') ?? 'waiting for a join',
      read: () => people!.pollHome(), fastStart: true, maxMs: Date.now() - enteredHomeAt < 60_000 ? 3000 : 15_000 }
  : undefined);
const idle = (task: () => void) => 'requestIdleCallback' in window ? requestIdleCallback(task, { timeout: 2000 }) : setTimeout(task, 1000);
function warmAfterHome() {
  const code = loadBoardCode();
  void code.catch(() => {}).finally(boardCodeSettled);
  // The Pixel sheet comes as soon as the code is in, also after a press: a board that waits for it shows stand-ins.
  code.then(() => { warmPixelSheet(); return boardAsked ? firstBoard : undefined; }).then(() => warmFigures(next.game), () => {});
  // A stranger's account code waits for the board code, and after a press for the first board: the first minute's line
  // belongs to the board (board-first.ts). A stored session, a guest's seat, a sign-in on its way back or blocked storage loads it at once.
  let returning = true;
  try { returning = hasSignInCallback(location.href) || localStorage.getItem(AUTH_KEY) !== null || localStorage.getItem(SEAT_STORE) !== null || sessionStorage.getItem(SIGN_IN_FLOW_KEY) !== null; } catch { /* Blocked storage. */ }
  const ready = returning ? Promise.resolve() : boardCodeIn().then(() => boardAsked ? orLater(firstBoard) : undefined);
  void ready.then(() => loadPeople()).catch(() => {});
}
idle(() => { warmAfterHome(); void warmDaily().catch(() => {}); warmStyle(); });
// The first press only resumes the sound (audio-context.ts). Safari (it has navigator.audioSession) keeps making the
// context inside the press, after the press sets the page's audio session.
// A piece link (its cover hides Home) opens it on its first touch.
if (!('audioSession' in navigator)) idle(() => { if (sound && !tried && document.body.dataset.page === 'home') prepareSharedAudioContext(); });
// Each deploy brings a new offline worker with an empty cache.
navigator.serviceWorker?.addEventListener('controllerchange', warmStyle);
navigator.serviceWorker?.addEventListener('controllerchange', () => void warmDaily().catch(() => {}));
setInterval(() => { if (onlineActive && onlineState) update(); }, 30_000);
// A cached page resumes the same board. Keep its controller so visibility can wake the
// poller, including the unsent turn and the receipt for a reply that never arrived.
addEventListener('pagehide', event => { if (!event.persisted) people?.stopGame(); });
document.addEventListener('visibilitychange', castHidden);
// Speed Play: a hidden page pauses the clock at once; a hidden or closing page saves it, so a reload gives back the exact time.
// Only the board does this. On Home the match is saved, and another tab can play it on.
const clockShown = () => !!clock && shell.route.place === 'game';
document.addEventListener('visibilitychange', () => { if (!clockShown()) return; clockFrame(); if (document.hidden && liveGame && !ended && !onlineActive) save(false); });
addEventListener('pagehide', () => { if (clockShown() && liveGame && !ended && !onlineActive) { clockFrame(); save(false); } });
