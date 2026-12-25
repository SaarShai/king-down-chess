import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import atlas from '../pixel/atlas.json';

// The kit's paperkit-3d draws Canvas2D textures at import; the helpers under test need none of it.
vi.mock('./lib/paperkit-3d.js', () => ({
  paperMaterial: () => new THREE.MeshLambertMaterial(),
  paperLights: () => ({}), paperTextures: () => ({}), enableSoftShadows: () => {}, PaperPost: class {}, PAPER_LIGHT: { leak: { value: new THREE.Color() } },
  extrudedLayerStack: () => new THREE.Group(), hinge: () => ({}), makeCard: () => new THREE.Group(), prismFold: () => new THREE.Group(),
}));

const { actionVfxList, actionVfxOf, actorOf, armyOf, attackBankOf, captureContact, characterOf, contactLeadMs, landingOf, nextBeastChain, PROMOTE_STAR, facingFor, mergeMarks, mountPapercraftBoard, playsElementCue, sceneHitSound, sceneOwnsLaunch, SELECTION_PRELOAD_CAP, selectionBanks, stillBankOf, travelBankOf, webgl2Available } = await import('./PapercraftView');
const { DEFAULT_PAPER_TIMELINES, resolvePaperTimeline } = await import('./vfx/PaperVfx');
const { beastComboChoreography } = await import('./PaperCombat');
const { fixtures } = await import('../../../docs/specs/effects-animation/preview/signals/fixtures');
const { FACINGS, restBankOf, reverseRoute, thinTurn, turnRoute } = await import('../painted/character-runtime.mjs');
const { A, B, K, N, P, colorOf } = await import('../../rules/engine');
const { GameRules } = await import('../../game-rules');
const { boardSounds } = await import('../sounds');
const { snd } = await import('../sfx');

const bank = (kind: string, facing: string, extra: Partial<RuntimeBank> = {}): RuntimeBank => ({
  id: `${kind}-${facing}`, character: 'knight', army: 'white', kind, from: 'SE', to: facing, facing, durationMs: 400,
  frames: [{ url: `assets/${kind}-${facing}.webp`, timeMs: 0 }], pivot: [192, 350], canvasSize: [384, 384], bodyHeightPx: 240, registrationHeightPx: 240, ...extra,
});

describe('papercraft view helpers', () => {
  it('maps pieces to runtime characters, kings by design, and art-less types to the pawn', () => {
    const kings = ['frost', 'shadow'] as const;
    expect(characterOf(K, kings)).toBe('king-frost');
    expect(characterOf(K | 16, kings)).toBe('king-shadow');
    expect(characterOf(A, kings)).toBe('archer');
    expect(characterOf(N | 16, kings)).toBe('knight');
    expect(characterOf(14, kings)).toBe('pawn');   // the reaver has no art
    expect(armyOf(B | 16)).toBe('black');
    expect(colorOf(P)).toBe(0);
  });

  it('makes a one-frame rest bank from the WebP still with its runtime framing', () => {
    const still = stillBankOf('archer', 'black');
    expect(still.kind).toBe('still');
    expect(still.frames).toEqual([{ url: '/ui/pieces/archer-b.webp', timeMs: 0 }]);
    expect(still.canvasSize).toHaveLength(2);
    expect(still.registrationHeightPx).toBeGreaterThan(0);
    expect(stillBankOf('reaver', 'white').frames[0].url).toBe('/ui/pieces/pawn-w.webp');
  });

  it('turns a square step into the facing the viewer sees, also on a flipped board', () => {
    expect(facingFor(12, 28, false)).toBe('N');   // e2 to e4: away from White
    expect(facingFor(12, 28, true)).toBe('S');    // seen from Black, the same step comes toward the camera
    expect(facingFor(12, 13, false)).toBe('E');
  });

  it('chooses a leap for a jumper and a walk for the others, and the attack by facing', () => {
    const banks = [bank('move', 'N'), bank('movement', 'N'), bank('attack', 'NE')];
    expect(travelBankOf(banks, 'knight', 'N')?.kind).toBe('movement');
    expect(travelBankOf(banks, 'archer', 'N')?.kind).toBe('move');
    expect(travelBankOf(banks, 'archer', 'S')).toBeNull();
    expect(attackBankOf(banks, 'NE')?.id).toBe('attack-NE');
    expect(attackBankOf(banks, 'N')).toBeNull();
  });

  it('plays each power or card on its own paper timeline, and none for a plain move', () => {
    const rules = new GameRules({ kings: [{ king: 'Frost', power: 'Freeze' }, { king: 'Shadow', power: 'Darkness' }] });
    const start = rules.startPosition('RNBQKBNR');
    const plain = rules.legalMoves(start).find(m => !m.power && m.from === 12 && m.to === 28)!;
    expect(plain).toBeDefined();
    expect(actionVfxOf(rules, start, plain, 'frost')).toBeNull();
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'freeze' }, 'frost')).toBe('card-freeze');
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'freeze', via: 'mirrorb' }, 'frost')).toBe('card-mirrorb');
    expect(actionVfxList(rules, start, { ...plain, to: 12, power: 'freeze', via: 'mirrorb' }, 'frost')).toEqual(['card-mirrorb', 'card-freeze']);
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'quake' }, 'mud')).toBe('card-earthquake');
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'rage' }, 'flame')).toBe('king-flame');
    expect(actionVfxOf(rules, start, { ...plain, pass: true, power: 'haste' }, 'flame')).toBeNull();
    expect(PROMOTE_STAR.extends).toBe('paper-burst');
  });

  it('keeps the plain rings when a check mark comes in', () => {
    const merged = mergeMarks({ rings: [{ square: 3 } as never], paths: [], steps: [] }, { check: 4 });
    expect(merged.check).toBe(4);
    expect(merged.rings).toHaveLength(1);
  });

  it('refuses to mount without WebGL2, so the caller falls back to the painted board', () => {
    expect(webgl2Available(undefined)).toBe(false);
    const doc = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    expect(webgl2Available(doc)).toBe(false);
    expect(() => mountPapercraftBoard({ ownerDocument: doc } as unknown as HTMLElement)).toThrow(/WebGL2/);
    // Textures of 2048 pixels are too small for the Pixel sheet: figures of other cells stood on the squares. Paper needs no such size.
    const small = { createElement: () => ({ getContext: () => ({ MAX_TEXTURE_SIZE: 3379, getParameter: () => 2048, getExtension: () => null }) }) } as unknown as Document;
    expect(webgl2Available(small)).toBe(true); expect(webgl2Available(small, 2048)).toBe(true); expect(webgl2Available(small, atlas.height)).toBe(false);
    const figures = Object.assign(() => { throw new Error('mounted'); }, { size: atlas.height });
    expect(() => mountPapercraftBoard({ ownerDocument: small } as unknown as HTMLElement, undefined, { figures })).toThrow(/WebGL2/);
  });

  it('preloads at most 24 banks for a selection, every turn-route bank before any walk or attack', () => {
    const turn = (from: string, to: string) => bank('turn', to, { id: `turn-${from}-${to}`, from, to });
    const all = [
      ...FACINGS.map((f, i) => turn(f, FACINGS[(i + 1) % 8])), bank('idle', 'SE'),
      ...FACINGS.flatMap(f => [bank('move', f), bank('attack', f)]),
    ];
    // a rook on d4 (27) with targets in every direction; one is a capture
    const targets = [35, 43, 28, 29, 19, 11, 26, 25, 34, 20, 18, 36], captures = [11];
    expect(SELECTION_PRELOAD_CAP).toBe(24);
    const banks = selectionBanks(all, 'rook', 27, targets, captures, false);
    expect(banks.length).toBeLessThanOrEqual(SELECTION_PRELOAD_CAP);
    expect(new Set(banks).size).toBe(banks.length);
    const firstOther = banks.findIndex(b => b.kind !== 'turn');
    expect(firstOther).toBeGreaterThan(0);
    expect(banks.slice(firstOther).every(b => b.kind !== 'turn')).toBe(true);
    expect(banks.some(b => b.kind === 'attack')).toBe(true);
    // a small cap keeps only turn banks: the turn plays first
    expect(selectionBanks(all, 'rook', 27, targets, captures, false, 3).every(b => b.kind === 'turn')).toBe(true);
  });
});

describe('papercraft juice helpers', () => {
  const registry = new Map(DEFAULT_PAPER_TIMELINES.map(spec => [spec.id, spec]));
  const lead = (id: string) => contactLeadMs(id, resolvePaperTimeline(id, registry));

  it('takes the contact lead from the timeline clock for each strike, Beast tier and burst', () => {
    expect([0, 1, 2, 5].map(i => lead(beastComboChoreography(i).vfx))).toEqual([320, 320, 320, 320]);
    expect(lead('paper-lunge')).toBe(340);
    expect(lead('paper-shot')).toBe(460);
    expect(lead('ogre-slam')).toBe(150);
    expect(lead('paladin-lance')).toBe(360);
    // a burst has an impact beat, not a contact: 260 (King powers: 320)
    expect(lead('paper-burst')).toBe(260);
    expect(lead('king-spirit')).toBe(320);
    // no timeline: the fallback table
    expect([contactLeadMs('paper-shot'), contactLeadMs('beast-maul-2'), contactLeadMs('rook-ram')]).toEqual([460, 320, 340]);
  });

  it('climbs the Beast tiers over a bot chain (one move) and over a human chain (one move for each bite)', () => {
    const { before, move } = fixtures.beast, beast = before.board[move!.from];
    const bot = nextBeastChain(null, before, move!);
    expect([bot.combo, bot.chain]).toEqual([0, { value: beast, at: move!.to, ply: before.ply, bites: 4 }]);
    // the human bites: each from the square of the bite before, on the turn's ply (the first) or one after it
    const at = (square: number, from: number, ply: number) => { const p = structuredClone(before); p.board[square] = beast; p.board[from] = 0; p.ply = ply; return p; };
    const one = nextBeastChain(null, before, { from: 27, to: 26, captures: [26] });
    const two = nextBeastChain(one.chain, at(26, 27, before.ply + 1), { from: 26, to: 35, captures: [35] });
    const three = nextBeastChain(two.chain, at(35, 26, before.ply + 1), { from: 35, to: 36, captures: [36] });
    expect([one.combo, two.combo, three.combo]).toEqual([0, 1, 2]);
    // the next turn of the same Beast starts again; so does a bite from another square, or another piece's move
    expect(nextBeastChain(three.chain, at(36, 35, before.ply + 2), { from: 36, to: 45, captures: [45] }).combo).toBe(0);
    expect(nextBeastChain(three.chain, at(35, 26, before.ply + 1), { from: 35, to: 36, captures: [36] }).combo).toBe(0);
    expect(nextBeastChain(three.chain, fixtures.rook.before, fixtures.rook.move!).chain).toBeNull();
  });

  it('lands heavy and leaping pieces with a thump, and a Sky Lift or a Vault too', () => {
    expect(['ogre', 'paladin', 'rook', 'queen', 'king', 'knight', 'beast'].map(p => landingOf(p as never).thump)).toEqual(Array(7).fill(true));
    expect([landingOf('pawn'), landingOf('guard'), landingOf('maester'), landingOf('maester', 'SkyLift'), landingOf('pawn', 'vault')])
      .toEqual([{ dust: false, thump: false }, { dust: true, thump: false }, { dust: false, thump: false }, { dust: true, thump: true }, { dust: true, thump: true }]);
  });

  it.each(['queen', 'ogre'] as const)('reserves the %s contact for its own cue, even when the screen declines it', piece => {
    const hook = vi.fn(() => false), hit = vi.fn(), sound = { contact: vi.fn() };
    const cues = { meleeHit: vi.fn(() => hit), beastChain: vi.fn() };
    captureContact({ piece, ranged: false, combo: 0, square: 27, animated: true, hook, cues, sound });
    expect(hook).toHaveBeenCalledWith(27, true, true);
    expect(cues.meleeHit).toHaveBeenCalledWith(piece);
    expect(hit).toHaveBeenCalledOnce();
    expect(sound.contact).toHaveBeenCalledWith(true, { combo: 0, kind: 'capture', pieceType: piece });
  });

  it('gives each capture victim exactly one hit sound: the impact, the Beast bite or the arrow hit', () => {
    const capture = vi.spyOn(snd, 'capture').mockImplementation(() => {}), chain = vi.spyOn(snd, 'chain').mockImplementation(() => {});
    try {
      /** The victims of one move through captureContact, with the play screen's hook (main.ts: no impact when the scene sounds). */
      const run = (f: { rules: InstanceType<typeof GameRules>; before: never; move: never }, piece: string, ranged: boolean, screen = true) => {
        const heard: string[] = [];
        const hook = screen ? (_sq: number, _animated: boolean, sceneSound = false) => { if (!sceneSound) heard.push('impact'); return true; } : undefined;
        const cues = { beastChain: (combo: number) => heard.push(`bite${combo}`) };
        const sound = boardSounds().move(f.before, f.move, f.rules, true, () => true, true);
        const victims = (f.move as { captures: number[] }).captures;
        victims.forEach((square, i) => captureContact({ piece: piece as never, ranged, combo: i, square, animated: true, hook, cues, sound }));
        if (ranged && sceneHitSound(piece as never, ranged) === 'arrow') heard.push('arrow');   // the strike's archerHit at the contact beat
        heard.push(...Array(capture.mock.calls.length + chain.mock.calls.length).fill('board'));
        capture.mockClear(); chain.mockClear();
        return heard;
      };
      const plain = new GameRules(), rookPos = plain.fromFen('7k/8/8/3p4/3R4/8/8/K7 w - - 0 1');
      const rookTake = { rules: plain, before: rookPos as never, move: plain.legalMoves(rookPos).find(m => m.captures.length)! as never };
      const beast = fixtures.beast as never as { rules: InstanceType<typeof GameRules>; before: never; move: never };
      const bite = { ...beast, move: { from: 27, to: 26, captures: [26] } as never };
      // a standard capture: the screen's impact only; with no screen, the board's own capture sound
      expect(run(rookTake, 'rook', false)).toEqual(['impact']);
      expect(run(rookTake, 'rook', false, false)).toEqual(['board']);
      // the bot's 4-victim Beast chain (one move): one rising bite for each victim, no impact and no capture sound
      expect(run(beast, 'beast', false)).toEqual(['bite0', 'bite1', 'bite2', 'bite3']);
      expect(run(beast, 'beast', false, false)).toEqual(['bite0', 'bite1', 'bite2', 'bite3']);
      // the person's single bite
      expect(run(bite, 'beast', false)).toEqual(['bite0']);
      // the archer's shot: the arrow hit only
      expect(run(fixtures.archer as never, 'archer', true)).toEqual(['arrow']);
      // the Paladin's and the Ogre's captures: the impact (the Paladin's sacrifice cue is its own beat, after)
      expect([run(rookTake, 'paladin', false), run(rookTake, 'ogre', false)]).toEqual([['impact'], ['impact']]);
    } finally { capture.mockRestore(); chain.mockRestore(); }
  });

  it('plays the King element cue for a spent power (Freeze, Flight, Rage), never for a card follow-up or a Mirror copy', () => {
    const freeze = fixtures.freeze.move!;
    expect(playsElementCue(freeze, 'card-freeze', null)).toBe(true);
    expect(playsElementCue({ from: 11, to: 17, captures: [], power: 'flight' }, 'card-flight', null)).toBe(true);
    expect(playsElementCue({ from: 12, to: 12, captures: [], power: 'rage' }, 'king-flame', null)).toBe(true);
    // the second move of Haste replays the card's timeline but spends no power
    expect(playsElementCue({ from: 0, to: 8, captures: [] }, 'card-haste', null)).toBe(false);
    expect(playsElementCue({ ...freeze, via: 'mirrorb' }, 'card-freeze', 'card-mirrorb')).toBe(false);
    expect(playsElementCue(freeze, null, null)).toBe(false);
    // Freeze marks an enemy piece: the element is the side to move (the Frost King's), not the target's
    const { before } = fixtures.freeze;
    expect(colorOf(before.board[freeze.from])).not.toBe(before.turn);
    expect(actorOf(before, freeze)).toBe(before.turn);
    // a Curse moves an enemy piece to another square: the side to move still acts
    const curse = { from: freeze.from, to: freeze.from === 0 ? 1 : freeze.from - 1, captures: [] as number[], power: 'curse' as const };
    expect(actorOf(before, curse)).toBe(before.turn);
    expect(actorOf(fixtures.rook.before, fixtures.rook.move!)).toBe(colorOf(fixtures.rook.before.board[fixtures.rook.move!.from]));
  });

  it('lets the scene play the archer shot, swap and power launches without a second arrow sound', () => {
    const { before, move } = fixtures.rook;
    expect(sceneOwnsLaunch(before, { ...move!, power: 'strike' })).toBe(true);
    const from = before.board.findIndex(v => v===K);
    expect(sceneOwnsLaunch(before, { from, to:from, captures:[from+16] })).toBe(true);
    expect(sceneOwnsLaunch(fixtures.archer.before, fixtures.archer.move!)).toBe(true);
    expect(sceneOwnsLaunch(fixtures.swap.before, fixtures.swap.move!)).toBe(true);
    expect(sceneOwnsLaunch(fixtures.beast.before, fixtures.beast.move!)).toBe(false);
    expect(sceneOwnsLaunch(fixtures.rook.before, fixtures.rook.move!)).toBe(false);
  });
});

describe('painted turn routes in the runtime manifest', () => {
  it('resolves a valid turn route to all 8 facings, and back, for each of the 34 character/army pairs', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../public/character-runtime/manifest.json', import.meta.url), 'utf8')) as { banks: RuntimeBank[] };
    const pairs = new Map<string, RuntimeBank[]>();
    for (const b of manifest.banks) pairs.set(`${b.character}/${b.army}`, [...(pairs.get(`${b.character}/${b.army}`) ?? []), b]);
    expect(pairs.size).toBe(34);
    let checked = 0;
    for (const [pair, all] of pairs) {
      const rest = restBankOf(all), turns = all.filter(b => b.kind === 'turn').map(thinTurn);
      expect(rest, pair).not.toBeNull();
      for (const facing of FACINGS) {
        const route = turnRoute(turns, rest!.facing, facing);
        expect(route, `${pair}: ${rest!.facing} to ${facing}`).not.toBeNull();
        // each step starts where the step before it ended; the last ends on the facing, and the reverse comes back
        let at = rest!.facing;
        for (const { bank: b, reverse } of route!) { expect(reverse ? b.to : b.from, pair).toBe(at); at = reverse ? b.from : b.to; }
        expect(at, pair).toBe(facing);
        for (const { bank: b, reverse } of reverseRoute(route!)) { expect(reverse ? b.to : b.from, pair).toBe(at); at = reverse ? b.from : b.to; }
        expect(at, pair).toBe(rest!.facing);
        checked++;
      }
    }
    expect(checked).toBe(34 * 8);
  });
});
