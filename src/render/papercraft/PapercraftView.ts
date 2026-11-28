// The papercraft board behind the Board interface (board-api.ts). It loads only for ?board=paper, as a lazy chunk:
// the default board (PaintedView) never imports this file or three.
// - Pieces: one AnimatedPaperPiece per occupied square. A card shows its WebP rest still (public/ui/pieces) at once;
//   its character-runtime banks (turns, walks, leaps, attacks, idles) load behind it and play for actions only.
//   At rest every card holds a one-frame still, so the board makes no draws.
// - Input: PaperPicker on the canvas; the play screen's square grid lets taps through (data-engine on the host).
// - Playback: turn to the target, walk or leap, strike, Capture B fall, VFX; reduced motion keeps slides only.
import { colorOf, K, A, N, L, S, O, M, P, Q, B, R, G, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { GameRules } from '../../game-rules';
import { PLAIN_KINGS } from '../../rules/rules';
import type { Highlights } from '../marks';
import type { PlainMarks } from '../plain-marks';
import type { Pace } from '../PaintedView';
import type { Board, BoardAction, Playback } from '../../interface/board-api';
import type { DaylightSceneHooks } from '../painted/scene.mjs';
import { boardSounds } from '../sounds';
import { snd } from '../sfx';
import { boardStates } from '../effects/states';
import { PIECE_STILLS } from '../painted/piece-stills.mjs';
import { createCharacterRuntime, facingOf, restBankOf, reverseRoute, thinTurn, turnRoute, walkStride, type RuntimeBank } from '../painted/character-runtime.mjs';
import { Vector3 } from 'three';
import { PaperBoardScene } from './PaperBoardScene';
import { AnimatedPaperPiece, sharedSpriteCache, UNITS_PER_BOARD_PX, type TurnStep } from './AnimatedPaperPiece';
import { PaperMarks, highlightsToPlainMarks } from './PaperMarks';
import { PaperStates } from './PaperStates';
import { PaperPicker } from './PaperPicker';
import { PaperVfx } from './vfx/PaperVfx';
import { detectDeviceProfile } from './DeviceTier';
import { BOARD_Y, squareToWorld, TILE_SIZE } from './types';

export interface PapercraftBoardOptions {
  liveInput?: boolean;
  plainMarks?: boolean;
  armourSounds?: boolean;
  sceneHooks?: DaylightSceneHooks;
  onArtError?: (url: string) => void;
}

// ---------------------------------------------------------------------------------------------------------------
// pure helpers (unit-tested)
// ---------------------------------------------------------------------------------------------------------------
const ART: Record<number, string> = { [K]: 'king', [S]: 'beast', [Q]: 'queen', [L]: 'paladin', [M]: 'maester', [P]: 'pawn', [A]: 'archer', [O]: 'ogre', [N]: 'knight', [B]: 'bishop', [R]: 'rook', [G]: 'guard' };
type Stills = Record<string, Record<string, { pivot: number[]; size: number[]; registrationHeightPx: number; boardScale: number | null }>>;
const STILLS = PIECE_STILLS as unknown as Stills;

/** The king design a side plays (Spirit and Shadow without powers), as PaintedView draws it. */
export const kingDesignOf = (rules: GameRules, c: Color): string => (rules.rules.kings[c]?.king ?? PLAIN_KINGS[c]).toLowerCase();

/** The runtime character of a piece code; a type with no art (catapult, reaver, a designed piece) draws as a pawn. */
export function characterOf(value: number, kings: readonly [string, string]): string {
  const name = typeOf(value) === K ? `king-${kings[colorOf(value)]}` : ART[typeOf(value)];
  return name && STILLS[name] ? name : 'pawn';
}
export const armyOf = (value: number): 'white' | 'black' => (colorOf(value) ? 'black' : 'white');

/** A one-frame bank of a piece's WebP rest still: the same pivot and size as its runtime rest frame. */
export function stillBankOf(character: string, army: 'white' | 'black'): RuntimeBank {
  const meta = STILLS[character]?.[army] ?? STILLS.pawn[army];
  const known = STILLS[character]?.[army] ? character : 'pawn';
  return {
    id: `${army}-still`, character: known, army, kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
    frames: [{ url: `/ui/pieces/${known}-${army[0]}.webp`, timeMs: 0 }],
    pivot: [meta.pivot[0], meta.pivot[1]], canvasSize: [meta.size[0], meta.size[1]],
    bodyHeightPx: meta.registrationHeightPx, registrationHeightPx: meta.registrationHeightPx, ...(meta.boardScale != null && { boardScale: meta.boardScale }),
  };
}

/** The facing from one square toward another as the viewer sees the board (world x right, z toward the camera). */
export function facingFor(from: number, to: number, flipped: boolean): string {
  const a = squareToWorld(from, flipped), b = squareToWorld(to, flipped);
  return facingOf(b.x - a.x, b.z - a.z);
}

const jumps = (character: string) => character === 'knight' || character === 'paladin';
/** The travel bank toward a facing: a leap ('movement') for a jumper, else a walk ('move'), else either. */
export function travelBankOf(banks: readonly RuntimeBank[], character: string, facing: string): RuntimeBank | null {
  const ok = (b: RuntimeBank) => b.facing === facing && b.frames.length > 0 && b.durationMs > 0;
  const first = jumps(character) ? 'movement' : 'move', second = jumps(character) ? 'move' : 'movement';
  return banks.find(b => b.kind === first && ok(b)) ?? banks.find(b => b.kind === second && ok(b)) ?? null;
}
export const attackBankOf = (banks: readonly RuntimeBank[], facing: string): RuntimeBank | null =>
  banks.find(b => b.kind === 'attack' && b.facing === facing && b.frames.length > 0) ?? null;

/** The elemental burst of a king's power or a card, by the side's king design. */
export function burstFor(design: string): string {
  return ({ frost: 'frost-burst', spirit: 'holy-burst', stratus: 'holy-burst', shadow: 'shadow-burst', flame: 'ember-burst' } as Record<string, string>)[design] ?? 'paper-burst';
}

/** Merge the imported highlights into the plain marks (the check mark of a check action keeps the plain rings). */
export function mergeMarks(plain: PlainMarks | null, h: Highlights): PlainMarks {
  const base = plain ?? { rings: [], paths: [], steps: [] };
  const lit = highlightsToPlainMarks(h);
  return { ...base, rings: [...base.rings, ...lit.rings], paths: [...base.paths, ...lit.paths], steps: [...base.steps, ...lit.steps], check: h.check ?? base.check, threats: base.threats ?? lit.threats };
}

/** WebGL2 is there (the papercraft board needs it); false in Node and on old GPUs. */
export function webgl2Available(doc: Document | undefined = globalThis.document): boolean {
  if (!doc) return false;
  try {
    const gl = doc.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch { return false; }
}

// ---------------------------------------------------------------------------------------------------------------
// the board
// ---------------------------------------------------------------------------------------------------------------
interface Card { piece: AnimatedPaperPiece; character: string; army: 'white' | 'black'; symbol: boolean }

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, Math.max(0, ms)));
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const FLAT_LEAN = Math.PI / 2 - (22 * Math.PI) / 180 - 0.02;

/** Mount the papercraft board in element. Throws when WebGL2 is not available (the caller falls back to PaintedView). */
export function mountPapercraftBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: PapercraftBoardOptions = {}): Board {
  if (!webgl2Available(element.ownerDocument)) throw new Error('WebGL2 is not available for the papercraft board.');
  const page = element.ownerDocument;
  let reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pace: Pace = 'normal';
  let lostTimer: ReturnType<typeof setTimeout> | undefined, contextLost = false;
  const scene = new PaperBoardScene({
    container: element, profile: detectDeviceProfile(), reducedMotion: reduced,
    onContextLost: () => { contextLost = true; finish(); lostTimer = setTimeout(() => options.onArtError?.('webgl-context-lost'), 3000); },
    onContextRestored: () => { contextLost = false; clearTimeout(lostTimer); rebuild(); },
  });
  element.dataset.engine = 'papercraft';
  scene.canvas.style.pointerEvents = 'auto';
  scene.canvas.classList.add('kd-paper-board');
  const marks = new PaperMarks(scene), states = new PaperStates(scene), picker = new PaperPicker(scene);
  const vfx = new PaperVfx(scene, { reducedMotion: false });
  const offStates = scene.registerTick(dt => states.step(dt));
  const offVfx = scene.registerTick(dt => vfx.update(dt));
  const cache = sharedSpriteCache(scene.renderer);
  const runtime = createCharacterRuntime({ wake: () => {} });
  const bankCache = new Map<string, RuntimeBank[]>();
  const bankLoads = new Map<string, Promise<RuntimeBank[]>>();

  let rules = new GameRules(), position: Position | null = null, kings: [string, string] = ['spirit', 'shadow'];
  let busy = false, skipped = false, generation = 0, disposed = false, symbols: ((piece: number) => HTMLImageElement) | undefined;
  let plain: PlainMarks | null = null, lit: Highlights = {};
  let selection: [number | null, number[], number[]] = [null, [], []], shownSelection = '';
  const cards = new Map<number, Card>();
  const dying = new Set<AnimatedPaperPiece>();
  const skips = new Set<() => void>();
  const effects = new Map<number, { kind: 'frozen' | 'protected'; turns: number }>();
  const { move: moveSound, stop: stopCues } = boardSounds();

  // ----- banks ---------------------------------------------------------------------------------------------------
  const key = (c: string, a: string) => `${c}:${a}`;
  function banksOf(character: string, army: string): readonly RuntimeBank[] { return bankCache.get(key(character, army)) ?? []; }
  function loadBanks(character: string, army: string): Promise<RuntimeBank[]> {
    const k = key(character, army);
    const have = bankCache.get(k);
    if (have) return Promise.resolve(have);
    let p = bankLoads.get(k);
    if (!p) {
      p = runtime.warm(character, army).then(() => {
        const all = runtime.banks(character, army);
        if (all.length) bankCache.set(k, all);
        return all;
      }, () => []).finally(() => bankLoads.delete(k));
      bankLoads.set(k, p);
    }
    return p;
  }
  const restOf = (c: Card) => restBankOf([...banksOf(c.character, c.army)]);
  const turnsOf = (c: Card) => banksOf(c.character, c.army).filter(b => b.kind === 'turn').map(thinTurn);

  // ----- cards ---------------------------------------------------------------------------------------------------
  function stillFor(card: Pick<Card, 'character' | 'army' | 'symbol'>, value: number): RuntimeBank {
    return card.symbol ? symbolBank(value) : stillBankOf(card.character, card.army);
  }
  function symbolBank(value: number): RuntimeBank {
    const url = `symbol:${value}`, e = cache.get(url), w = e?.width ?? 128, h = e?.height ?? 128;
    return {
      id: `symbol-${value}`, character: 'symbol', army: armyOf(value), kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
      frames: [{ url, timeMs: 0 }], pivot: [w / 2, h], canvasSize: [w, h], bodyHeightPx: h, registrationHeightPx: h,
      boardScale: (TILE_SIZE * 0.62) / (h * UNITS_PER_BOARD_PX),
    };
  }
  function makeCard(square: number, value: number, rise: boolean): Card {
    const character = characterOf(value, kings), army = armyOf(value), symbol = !!symbols && cache.has(`symbol:${value}`);
    const piece = new AnimatedPaperPiece({ ...scene.pieceOptions(), reducedMotion: reduced, square, pieceCode: value, bank: stillFor({ character, army, symbol }, value) });
    scene.addPiece(piece);
    if (rise && !reduced) piece.rise(0);
    if (!symbol) void loadBanks(character, army);
    return { piece, character, army, symbol };
  }
  function dropCard(card: Card) { scene.removePiece(card.piece); card.piece.dispose(); }
  // Where each card's foot is now (board x, z): a glide starts there, not at its square (a strike stops short).
  let where = new WeakMap<AnimatedPaperPiece, { x: number; z: number }>();
  function setPos(piece: AnimatedPaperPiece, x: number, y: number, z: number) { where.set(piece, { x, z }); piece.setWorldPos(x, y, z); }
  function placeAt(piece: AnimatedPaperPiece, square: number) { const w = squareToWorld(square, scene.flipped); setPos(piece, w.x, BOARD_Y, w.z); }

  /** Show the position's pieces. hard: also put every kept card back at rest (after a skip or a new position). */
  function syncPieces(hard: boolean, rise = false) {
    if (!position) return;
    const board = position.board, next = new Map<number, Card>();
    for (const card of cards.values()) {
      const p = card.piece, sq = p.square, wantSymbol = !!symbols && cache.has(`symbol:${p.pieceCode}`);
      if (p.visible && sq >= 0 && sq < 64 && board[sq] === p.pieceCode && characterOf(p.pieceCode, kings) === card.character && wantSymbol === card.symbol && !next.has(sq)) {
        next.set(sq, card);
        if (hard) { placeAt(p, sq); p.setLean(0, 0); p.setLift(0); p.setFlash(0); p.play(stillFor(card, p.pieceCode)); }
      } else dropCard(card);
    }
    if (hard) { for (const p of dying) { scene.removePiece(p); p.dispose(); } dying.clear(); }
    cards.clear();
    for (const [sq, card] of next) cards.set(sq, card);
    for (let sq = 0; sq < 64; sq++) if (board[sq] && !cards.has(sq)) cards.set(sq, makeCard(sq, board[sq], rise));
    drawMarks();
  }
  function rebuild() { for (const card of cards.values()) dropCard(card); cards.clear(); syncPieces(true); syncEffects(); applySelection(true); }

  // ----- marks, states, selection --------------------------------------------------------------------------------
  function drawMarks() { marks.setMarks(Object.keys(lit).length ? mergeMarks(plain, lit) : plain); }
  function syncEffects(animate = true) {
    if (!position) return;
    const shown = structuredClone(position);
    for (const [square, effect] of effects) {
      const by = effect.kind === 'frozen' ? (colorOf(shown.board[square]) ^ 1) : colorOf(shown.board[square]);
      shown.marks = [
        by === 0 ? { sq: square, left: effect.turns, ward: effect.kind === 'protected' } : shown.marks?.[0],
        by === 1 ? { sq: square, left: effect.turns, ward: effect.kind === 'protected' } : shown.marks?.[1],
      ];
    }
    let list: ReturnType<typeof boardStates> = [];
    try { list = boardStates(rules, shown); } catch { list = []; }
    states.sync(list, { animate: animate && !reduced && pace !== 'off' });
  }
  let idling: Card | null = null;
  function applySelection(force = false) {
    const k = JSON.stringify(selection);
    if (busy || (!force && k === shownSelection)) return;
    shownSelection = k;
    const [square, targets, captures] = selection;
    scene.setTileLift(square);
    if (idling && idling !== cards.get(square ?? -1)) { idling.piece.play(stillFor(idling, idling.piece.pieceCode)); idling = null; }
    const card = square == null ? undefined : cards.get(square);
    if (!card || card.symbol) return;
    // The selected figure plays its idle and its move frames load (the other cards hold their stills: no draws).
    void loadBanks(card.character, card.army).then(all => {
      if (disposed || cards.get(square!) !== card || JSON.stringify(selection) !== k || busy) return;
      const idle = all.find(b => b.kind === 'idle' && b.frames.length > 1);
      if (idle && !reduced && pace !== 'off') { idling = card; card.piece.play(idle, { loop: true }); }
      const rest = restBankOf(all), turns = all.filter(b => b.kind === 'turn').map(thinTurn), wanted: RuntimeBank[] = [];
      for (const t of targets) {
        const facing = facingFor(square!, t, scene.flipped), travel = captures.includes(t) ? attackBankOf(all, facing) : travelBankOf(all, card.character, facing);
        if (travel) wanted.push(travel);
        if (rest) for (const part of turnRoute(turns, rest.facing, facing) ?? []) wanted.push(part.bank);
      }
      void card.piece.preload(wanted.slice(0, 12)).catch(() => {});
    });
  }

  // ----- input ---------------------------------------------------------------------------------------------------
  picker.listen(hit => {
    if (hit.square == null) return;
    if (options.liveInput && busy) finish();
    if (!busy) onSquare(hit.square);
  }, () => ({ selected: selection[0], marked: marks.markedSquares, anchors: marks.anchors, pins: marks.pins }), scene.canvas);

  // ----- playback ------------------------------------------------------------------------------------------------
  const motionOn = () => pace !== 'off' && !symbols && !page.hidden && !contextLost;   // no frames: show the position at once
  const factor = () => (pace === 'fast' ? 0.55 : 1);
  /** A wait that a skip ends at once and a lost context cannot hold up (each has a ceiling). */
  function wait<T>(p: Promise<T> | number, ceiling = 4000): Promise<void> {
    return new Promise<void>(resolve => {
      let done = false;
      const end = () => { if (done) return; done = true; clearTimeout(timer); skips.delete(end); resolve(); };
      const timer = setTimeout(end, typeof p === 'number' ? p : ceiling);
      skips.add(end);
      if (typeof p !== 'number') void p.then(end, end);
    });
  }
  /** Slide (and hop) a card from one square to another over ms; the card's square becomes `to` at the start. */
  function glide(piece: AnimatedPaperPiece, from: number, to: number, ms: number, hop = 0, stopShort = 0): Promise<void> {
    const a = where.get(piece) ?? squareToWorld(from, scene.flipped), b = squareToWorld(to, scene.flipped);
    const len = Math.hypot(b.x - a.x, b.z - a.z), k = len > 0 ? Math.max(0, 1 - stopShort / len) : 1;
    const end = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    if (ms <= 0 || skipped) { setPos(piece, end.x, BOARD_Y, end.z); return Promise.resolve(); }
    return new Promise<void>(resolve => {
      let t = 0, off = () => {};
      // A tick that never comes (a lost context) cannot hold the glide past its time.
      const timer = setTimeout(() => stop(), ms + 1000);
      const stop = () => { clearTimeout(timer); off(); skips.delete(stop); setPos(piece, end.x, BOARD_Y, end.z); resolve(); };
      skips.add(stop);
      off = scene.registerTick(dt => {
        t += dt * 1000;
        const u = Math.min(1, t / ms), e = ease(u);
        setPos(piece, a.x + (end.x - a.x) * e, BOARD_Y + hop * 4 * u * (1 - u), a.z + (end.z - a.z) * e);
        if (u >= 1) { stop(); return false; }
        return true;
      });
    });
  }
  /** Turn a card toward a facing; resolves when the walk may start (the card is past edge-on). */
  function turnToward(card: Card, facing: string, after: RuntimeBank | null): Promise<void> {
    const rest = restOf(card);
    if (!motionOn() || reduced) { if (after) card.piece.play(after); return Promise.resolve(); }
    const route: TurnStep[] | null = rest ? turnRoute(turnsOf(card), rest.facing, facing) : null;
    if (rest && facing === rest.facing) { if (after) card.piece.play(after); return Promise.resolve(); }
    const done = card.piece.turn(route, after ?? stillFor(card, card.piece.pieceCode), facing.includes('W') ? -1 : 1);
    return wait(Promise.race([done, sleep(260 * factor())]), 900);
  }
  function turnBack(card: Card, facing: string): Promise<void> {
    const rest = restOf(card), still = stillFor(card, card.piece.pieceCode);
    if (!motionOn() || reduced || !rest || facing === rest.facing) { card.piece.play(still); return Promise.resolve(); }
    const route = turnRoute(turnsOf(card), rest.facing, facing);
    return wait(card.piece.turn(route && reverseRoute(route), still, facing.includes('W') ? 1 : -1), 900);
  }
  async function travel(card: Card, from: number, to: number, facing: string, hopScale = 1, stopShort = 0): Promise<void> {
    const bank = travelBankOf(banksOf(card.character, card.army), card.character, facing);
    const dist = Math.hypot((to & 7) - (from & 7), (to >> 3) - (from >> 3));
    const leap = card.character === 'knight' || card.character === 'beast' || card.character === 'paladin' || bank?.kind === 'movement';
    let ms = leap ? 560 : 260 + 260 * dist;
    if (bank?.kind === 'move' && bank.strideSquares) ms = (dist / Math.max(0.2, walkStride(bank))) * bank.durationMs;
    ms = Math.min(1500, Math.max(320, ms)) * factor();
    if (!motionOn()) ms = 0;
    await turnToward(card, facing, bank);
    if (bank && motionOn() && !reduced) card.piece.play(bank, bank.kind === 'movement' ? { durationMs: ms } : { loop: true });
    await glide(card.piece, from, to, ms, leap && !reduced ? TILE_SIZE * 0.55 * hopScale : 0, stopShort);
  }

  async function animate(before: Position, action: Move, sound: ReturnType<typeof moveSound>, own: number): Promise<void> {
    const live = () => own === generation && !skipped && !disposed;
    const mover = cards.get(action.from), value = before.board[action.from];
    sound.start?.();
    const design = kingDesignOf(rules, colorOf(value) as Color);
    const burst = () => { if (action.power && motionOn() && !reduced) vfx.play(burstFor(design), { toSquare: action.to, victim: cards.get(action.to)?.piece }); };
    if (!mover || action.drop !== undefined && !action.power) { burst(); return; }
    // A power that changes no square (Freeze, Ice Wall, a card on the king): the burst only.
    if (action.from === action.to && !action.captures.length && !action.pushes?.length) { burst(); await wait(motionOn() && !reduced ? 650 * factor() : 0); return; }

    const others: Promise<void>[] = [];
    const facing = facingFor(action.from, action.captures[0] ?? action.shove?.from ?? action.to, scene.flipped);
    // Castling: the rook slides beside the king.
    if (action.castle) { const rook = cards.get(action.castle.from); if (rook) { rook.piece.square = action.castle.to; others.push(glide(rook.piece, action.castle.from, action.castle.to, motionOn() ? 620 * factor() : 0)); } }
    // Maester swap (and Skylift, Firewall B, Morph S): two curved paper arcs.
    if (action.swap) {
      const other = cards.get(action.to);
      mover.piece.square = action.to;
      if (other) { other.piece.square = action.from; others.push(glide(other.piece, action.to, action.from, motionOn() ? 620 * factor() : 0, reduced ? 0 : TILE_SIZE * 0.35)); }
      await glide(mover.piece, action.from, action.to, motionOn() ? 620 * factor() : 0, reduced ? 0 : TILE_SIZE * 0.7);
      await Promise.all(others); return;
    }
    // Earth Quake: each pushed piece slides one square.
    for (const push of action.pushes ?? []) { const c = cards.get(push.from); if (c) { c.piece.square = push.to; others.push(glide(c.piece, push.from, push.to, motionOn() ? 360 * factor() : 0)); } }

    if (action.captures.length || action.shove) {
      const ranged = action.from === action.to && typeOf(value) === A;
      let at = action.from;
      for (const [i, victimSq] of (action.shove ? [action.shove.from] : action.captures).entries()) {
        const f = facingFor(at, victimSq, scene.flipped), victim = cards.get(victimSq);
        const attack = attackBankOf(banksOf(mover.character, mover.army), f);
        const dist = Math.max(Math.abs((victimSq & 7) - (at & 7)), Math.abs((victimSq >> 3) - (at >> 3)));
        // A melee striker walks up to the square before its victim's.
        if (!ranged && dist > 1 && live()) { await travel(mover, at, victimSq, f, 1, TILE_SIZE * 0.95); }
        else await turnToward(mover, f, null);
        if (!live()) break;
        const contactMs = (attack?.contactMs ?? (attack ? attack.durationMs * 0.5 : 300)) * factor();
        if (attack && motionOn() && !reduced) mover.piece.play(attack, { durationMs: attack.durationMs * factor() });
        let contact: Promise<void>;
        if (motionOn() && !reduced) {
          if (ranged) {
            let hit!: () => void;
            contact = new Promise<void>(r => { hit = r; });
            vfx.play('paper-shot', { actor: mover.piece, victim: victim?.piece, fromSquare: at, toSquare: victimSq, delayMs: Math.max(0, contactMs - 650), onBeat: b => { if (b === 'contact') hit(); } });
            contact = wait(contact, contactMs + 1200);
          } else {
            vfx.play(action.power ? burstFor(design) : 'paper-lunge', { victim: victim?.piece, fromSquare: at, toSquare: victimSq, delayMs: Math.max(0, contactMs - (action.power ? 260 : 550)) });
            contact = wait(contactMs);
          }
        } else contact = wait(0);
        await contact;
        if (!live()) break;
        if (action.shove) {
          sound.contact();
          if (victim) { victim.piece.square = action.shove.to; others.push(glide(victim.piece, action.shove.from, action.shove.to, motionOn() ? 300 * factor() : 0)); }
        } else if (victim) {
          sound.contact();
          options.sceneHooks?.onCaptureContact?.(victimSq, false);
          cards.delete(victimSq); victim.piece.square = -1; dying.add(victim.piece);
          const w0 = squareToWorld(at, scene.flipped), w1 = squareToWorld(victimSq, scene.flipped);
          const fall = victim.piece.triggerHitFallFoldSlide(w1.x - w0.x || 1, w1.z - w0.z).then(() => { if (dying.delete(victim.piece)) { scene.removePiece(victim.piece); victim.piece.dispose(); } });
          others.push(wait(fall, 1800));
        }
        if (attack && motionOn() && !reduced) await wait(Math.max(0, attack.durationMs * factor() - contactMs), 1500);
        if (!ranged && i < action.captures.length - 1) { mover.piece.square = victimSq; await glide(mover.piece, at, victimSq, motionOn() ? 300 * factor() : 0); at = victimSq; }
      }
      if (live() && action.to !== at) { mover.piece.square = action.to; await travel(mover, at, action.to, facingFor(at, action.to, scene.flipped), 0.6); }
      if (live()) await turnBack(mover, facing);
      burst();
      await Promise.all(others.map(p => wait(p, 1800)));
      return;
    }

    mover.piece.square = action.to;
    await travel(mover, action.from, action.to, facing);
    if (live()) { await turnBack(mover, facing); burst(); }
    await Promise.all(others);
  }

  function layKing(square: number, animated: boolean) {
    const card = cards.get(square);
    if (!card) return Promise.resolve();
    card.piece.setLean(FLAT_LEAN, 0.04);
    if (!animated) { card.piece.setReducedMotion(true); card.piece.setReducedMotion(reduced); return Promise.resolve(); }
    return wait(900 * factor());
  }

  function finish() {
    stopCues(); skipped = true;
    for (const end of [...skips]) end();
    skips.clear();
    vfx.clear();
    if (options.liveInput && busy) { generation++; busy = false; syncPieces(true); syncEffects(false); applySelection(true); }
  }
  const hideMovement = () => { if (page.hidden) { stopCues(); finish(); } };
  page.addEventListener('visibilitychange', hideMovement);

  const board: Board = {
    async ready() {
      const urls = [...cards.values()].map(c => c.piece.currentBank?.frames[0].url).filter((u): u is string => !!u && !u.startsWith('symbol:'));
      await wait(Promise.allSettled(urls.map(u => cache.load(u))), 5000);
      scene.requestRender();
      for (let i = 0; i < 30 && scene.stats.draws === 0 && !disposed; i++) await frame();
    },
    setSkin() { return Promise.resolve(); },   // the tiles keep their stone-paper print; the painted board picture is not a tile skin
    setPosition(next, context = rules) {
      stopCues(); for (const end of [...skips]) end(); skips.clear(); vfx.clear();
      generation++; busy = false; effects.clear();
      position = structuredClone(next); rules = context;
      kings = [kingDesignOf(rules, 0), kingDesignOf(rules, 1)];
      lit = {};
      shownSelection = JSON.stringify([null, [], []]); selection = [null, [], []];
      syncPieces(true); syncEffects(false); applySelection(true);
    },
    async play(action: BoardAction, after?: Position, onStand?: () => void): Promise<Playback> {
      if (!position) throw new Error('Set a position before playback.');
      if (busy) throw new Error('The board already plays an action.');
      const own = generation, before = position, start = performance.now();
      busy = true; skipped = false;
      if (options.liveInput && !('kind' in action)) position = structuredClone(after ?? rules.makeMove(before, action));
      try {
        if ('kind' in action) {
          if (action.kind === 'check') { lit = { check: action.square }; drawMarks(); snd.check(); }
          else await layKing(action.square, motionOn() && !reduced);
        } else {
          const silent = action.power === 'freeze';
          const sound = moveSound(before, action, rules, pace !== 'off' && !symbols, () => own === generation, options.armourSounds !== false, silent);
          try { if (motionOn()) await animate(before, action, sound, own); }
          finally { sound.finish(); }
          sound.contact();
          if (own === generation) onStand?.();
          if (own === generation) {
            position = structuredClone(after ?? rules.makeMove(before, action));
            lit = {};
            syncPieces(skipped || !motionOn(), motionOn() && !reduced);
            syncEffects();
          }
        }
        const durationMs = performance.now() - start;
        await frame();
        return { durationMs, blockedMs: performance.now() - start, skipped: skipped || own !== generation };
      } finally { if (own === generation) { busy = false; applySelection(true); } }
    },
    showEffect(kind, square, turns = 1) {
      if (!position?.board[square] || !Number.isInteger(turns) || turns < 1) throw new Error('A mark needs a piece and a positive turn count.');
      effects.set(square, { kind, turns }); syncEffects();
      const by = kind === 'frozen' ? colorOf(position.board[square]) ^ 1 : colorOf(position.board[square]);
      return rules.markKind((by ^ 1) as Color, by as Color, kind === 'protected') !== '';
    },
    clearEffect(square) { if (square == null) effects.clear(); else effects.delete(square); syncEffects(false); },
    setMotion(speed, reducedMotion = null) {
      pace = speed;
      const next = reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (pace === 'off') stopCues();
      if (next !== reduced) { reduced = next; scene.setReducedMotion(reduced); }
    },
    skip() { finish(); },
    pause() { /* the paper board draws on demand: there is no running clock to hold */ },
    resume() { scene.requestRender(); },
    setSymbols(next) {
      symbols = next;
      if (next) stopCues();
      if (!next || !position) { if (position) syncPieces(true); return; }
      const codes = [...new Set([...position.board].filter(Boolean))];
      void Promise.all(codes.map(async code => {
        const url = `symbol:${code}`;
        if (cache.has(url)) return;
        const img = next(code);
        try { if (!img.complete || !img.naturalWidth) await img.decode(); cache.add(url, img); } catch { /* the character card stays */ }
      })).then(() => { if (!disposed && symbols === next) syncPieces(true); });
    },
    highlight(h) { lit = h ?? {}; drawMarks(); },
    mark(m) { if (options.plainMarks) { plain = m; drawMarks(); } },
    select(square, targets = [], captures = []) { selection = [square, targets, captures]; applySelection(); },
    arrive(delays, ms = 900) {
      if (!delays.size) { scene.setReducedMotion(true); void scene.arrive(null, 1); scene.setReducedMotion(reduced); return; }
      const seconds = new Map([...delays].map(([sq, d]) => [sq, d / 1000]));
      void scene.arrive(seconds, ms);
    },
    dispose() {
      if (disposed) return;
      disposed = true; generation++; busy = false;
      stopCues(); for (const end of [...skips]) end(); skips.clear(); clearTimeout(lostTimer);
      page.removeEventListener('visibilitychange', hideMovement);
      offStates(); offVfx();
      picker.dispose(); marks.dispose(); states.dispose(); vfx.dispose();
      for (const p of dying) p.dispose();
      dying.clear(); cards.clear();
      scene.dispose(); runtime.dispose();
      delete element.dataset.engine;
      element.replaceChildren();
      if ((globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard === debug) delete (globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard;
    },
    flip(black) {
      if (black === scene.flipped) return;
      scene.flip(black, scene.stats.draws > 0 && !reduced && pace !== 'off');   // the first flip, before any frame, is instant
      where = new WeakMap();
      drawMarks();
    },
  };
  // Diagnostics for the browser checks: draw counts (0 at rest), the engine and the card count.
  const debug = {
    engine: 'papercraft', stats: scene.stats, pieces: () => cards.size, profile: scene.profile, busy: () => busy, scene,
    /** Client px of a square's centre on the tiles, or `up` world units above it (a card's body). */
    screenOf(square: number, up = 0) {
      const w = squareToWorld(square, scene.flipped), v = scene.boardGroup.localToWorld(new Vector3(w.x, BOARD_Y + up, w.z)).project(scene.camera);
      const r = scene.canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
  };
  (globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard = debug;
  return board;
}
