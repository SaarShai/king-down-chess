import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Game } from '../game';
import { FIRST_DEAL } from '../first-deal';
import offers from '../interface/play/crown-matches.json';
import pendingV1 from './fixtures/archive-v1-offline.json';
import { gameConfig } from '../rules/game-config';
import { keepEdition } from '../rules/editions';
import { matchPromotions, POWER_READINGS, type PowerReading } from '../rules/readings';
import { toFen } from '../rules/setup';
import { captureSolo, type Completion } from '../account/match-archive';
import { readSolo, verifySolo } from './archive-validate';
import { unpackReplay } from './archive';
import type { ArchiveSummary, SoloRecord } from './archive-format';

const play = gameConfig('play');
const id = randomUUID(), owner = randomUUID();
const end = (game: Game, extra: Partial<Completion> = {}): Completion => ({
  game, seat: 0, level: 'club', scope: 'full', retry: false, staged: false,
  ending: game.status === 'playing' ? 'resigned' : game.status, finishedMs: 1800000000000, ...extra,
});
function sample() {
  const game = new Game('RNBQKBNR', play.rules('pieces', [null, null], [[], []]));
  game.play(game.legal[0]);
  return captureSolo({ id, owner }, end(game))!;
}

describe('lossless solo archive', () => {
  // These are uploads from an older offline client. Keep the fixtures fixed across engine changes.
  it.each(pendingV1)('accepts the original version 1 $mode upload with every original position', async frozen => {
    const original=readSolo(frozen.record);
    const checked=await verifySolo(original);
    expect(checked.mode).toBe(frozen.mode);
    expect(checked.frames).toEqual(frozen.frames);
    expect(checked.result).toBe('lost');
    expect(original.playedMs).toBe(32100);
  });
  it('replays every frame for both colours, every mode and all king choices', async () => {
    let seed = 220;
    const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    let count = 0;
    for (const mode of play.canon.modes) {
      const kings = play.kingChoices(mode);
      for (const first of kings.length ? kings : [null]) {
        const pair = [first, first ? kings[(kings.indexOf(first) + 1) % kings.length] : null] as const;
        const cards = play.hasCards(mode) ? play.dealHand(play.canon.releasedDeal, { kings: pair }, rng) : [];
        const game = new Game(play.drawArmy(rng), play.rules(mode, pair, [cards, cards]));
        const frames = [toFen(game.pos)];
        for (let i = 0; i < 12 && game.status === 'playing'; i++) {
          const special = game.legal.filter(m => m.power || m.captures.length);
          const choices = special.length ? special : game.legal;
          game.play(choices[Math.floor(rng() * choices.length)]);
          frames.push(toFen(game.pos));
        }
        for (const seat of [0, 1] as const) {
          const raw = captureSolo({ owner, id }, end(game, { seat }));
          expect(raw).toBeDefined();
          const verified = await verifySolo(readSolo(JSON.parse(JSON.stringify(raw))));
          expect(verified.frames).toEqual(frames);
          expect(verified.mode).toBe(mode);
          expect(verified.rules).toEqual(game.rules);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(30);
  }, 30000);

  it('keeps the rules a match began with by name: the powers and the promotion, in every mode', async () => {
    const seen = new Set<string>();
    for (const mode of play.canon.modes) for (const reading of mode === 'pieces' ? [null] : Object.keys(POWER_READINGS) as PowerReading[])
      for (const promotion of ['standard','lineup'] as const) for (const black of ['QRNAKBBS','SBBKANRQ']) {
        const [first, second] = play.kingChoices(mode), kings = first ? [first, second] as const : [null, null] as const;
        const cards = play.hasCards(mode) ? play.dealHand(play.canon.releasedDeal, { kings }, () => 0.4) : [];
        const fen = black.toLowerCase() + '/pppppppp/8/8/8/8/PPPPPPPP/QRNAKBBS w - - 0 1';
        const { promotionSet: _, ...rules } = play.rules(mode, kings, [cards, cards]);
        const game = new Game('QRNAKBBS', { ...rules, ...(reading && POWER_READINGS[reading]), ...matchPromotions({ fen }, promotion) });
        game.load(game.context.fromFen(fen));
        game.play(game.legal[0]);
        const record = captureSolo({ owner, id }, end(game))!;
        expect(record).toMatchObject({ version: 2, reading, promotion });
        const checked = await verifySolo(readSolo(JSON.parse(JSON.stringify(record))));
        expect(checked.rules).toEqual(game.rules);
        expect(checked.frames.at(-1)).toBe(toFen(game.pos));
        seen.add(mode + reading + promotion);
      }
    expect(seen.size).toBe(2 + 3 * 2 * Object.keys(POWER_READINGS).length);
  }, 30000);
  it('never sends a match whose rules have no name, and asks a device to keep one that this server cannot name yet', () => {
    const [first, second] = play.kingChoices('powers');
    const other = new Game('QRNAKBBS', { ...play.rules('powers', [first, second], [[], []]), iceWallUses: 7 } as unknown as Game['rules']);
    other.play(other.legal[0]);
    expect(() => captureSolo({ owner, id }, end(other))).toThrow('no name');
    const { reading: _, promotion: __, ...raw } = sample();
    const refused = (changes: object) => { try { readSolo({ ...raw, ...changes }); } catch (error) { return (error as { status: number; code: string }).status + ' ' + (error as { code: string }).code; } };
    expect(refused({ reading: null, promotion: 'standard' })).toBeUndefined();
    expect(refused({ reading: 'later', promotion: 'standard' })).toBe('409 MATCH_INCOMPATIBLE');
    expect(refused({ reading: null, promotion: 'later' })).toBe('409 MATCH_INCOMPATIBLE');
    // A name on a match with no powers, a missing name, and names on version 1 are damaged records.
    expect(refused({ reading: 'wall', promotion: 'standard' })).toBe('400 INVALID_INPUT');
    expect(refused({ version: 1, reading: null, promotion: 'standard' })).toBe('400 INVALID_INPUT');
    expect(refused({})).toBe('400 INVALID_INPUT');
  });

  it('keeps the edition that dealt the match, and none for a save from before the numbers', () => {
    const game = new Game('QRNAKBBS'); game.play(game.legal[0]);
    expect(captureSolo({ owner, id }, end(game))).not.toHaveProperty('edition');
    keepEdition(game, 2); const record = captureSolo({ owner, id }, end(game))!;
    expect(readSolo(JSON.parse(JSON.stringify(record))).edition).toBe(2);
    // An edition after this server's own is only a number: the names decide the replay.
    expect(readSolo({ ...record, edition: 9 }).edition).toBe(9);
    for (const edition of [0, 1.5, '2', null]) expect(() => readSolo({ ...record, edition })).toThrow('cannot be replayed');
    const { reading: _, promotion: __, ...first } = record;
    expect(() => readSolo({ ...first, version: 1 })).toThrow('cannot be replayed');
  });

  it('accepts two different full legal ranks, including manual arrangements', async () => {
    const game = new Game('RNBQKBNR', play.rules('pieces', [null, null], [[], []]));
    game.load(game.context.fromFen('rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1'));
    game.play(game.legal[0]);
    expect((await verifySolo(readSolo(captureSolo({ id, owner }, end(game))))).frames[0]).toContain('rnbkqbnr/');
  });

  it('checks the losing side from the board and refuses a false ending or extra move', async () => {
    const game = new Game('RNBQKBNR', play.rules('pieces', [null, null], [[], []]));
    for (const [from, to] of [[13, 21], [52, 36], [14, 30], [59, 31]]) {
      game.play(game.legal.find(m => m.from === from && m.to === to)!);
    }
    expect(game.status).toBe('checkmate');
    const record = readSolo(captureSolo({ owner, id }, end(game)));
    expect((await verifySolo(record)).result).toBe('lost');
    expect((await verifySolo({ ...record, seat: 1 })).result).toBe('won');
    await expect(verifySolo({ ...record, ending: 'resigned' })).rejects.toMatchObject({ status: 400 });
    await expect(verifySolo({ ...record, moves: [...record.moves, record.moves[0]] })).rejects.toMatchObject({ status: 400 });
  });

  it('requires a possible crown offer, even when the Bot has played enough turns', async () => {
    const game = new Game(FIRST_DEAL, play.rules('pieces', [null,null], [[],[]]));
    const example = offers.find(m => m.seed === 1000 && m.offer === 10)!;
    for (const move of example.moves.split(' ').slice(0,19)) expect(game.playLan([move])).toBe(1);
    const surrender = (g: Game) => readSolo(captureSolo({owner,id},end(g,{ending:'surrender'})));
    expect((await verifySolo(surrender(game))).result).toBe('won');
    const even = new Game('RNBQKBNR', play.rules('pieces', [null,null], [[],[]]));
    for (const file of 'abcdefgh') {
      for (const step of ['2-3','7-6']) expect(even.playLan([file+step[0]+'-'+file+step[2]])).toBe(1);
    }
    for (const move of ['a3-a4','a6-a5','b3-b4']) expect(even.playLan([move])).toBe(1);
    expect(captureSolo({owner,id},end(even,{ending:'surrender'}))).toBeUndefined();
    const evenRecord = readSolo(captureSolo({owner,id},end(even)));
    await expect(verifySolo({...evenRecord,ending:'surrender'})).rejects.toMatchObject({status:400});
  });

  it('checks draw by repetition, including the final repeated position', async () => {
    const game = new Game('RNBQKBNR', play.rules('pieces', [null, null], [[], []]));
    for (let i = 0; i < 2; i++) for (const [from, to] of [[6,21],[62,45],[21,6],[45,62]]) {
      game.play(game.legal.find(m => m.from === from && m.to === to)!);
    }
    expect(game.status).toBe('drawRepetition');
    expect((await verifySolo(readSolo(captureSolo({ owner, id }, end(game))))).result).toBe('drawn');
  });

  it('refuses untrusted fields, illegal setups, clocks, truncated replays and a wrong final board', async () => {
    const raw = sample();
    for (const changes of [{ version: 1 }, { version: 3 }, { id: 'abc' }, { owner }, { rating: 1 }, { result: 'won' },
      { rules: {} }, { hand: ['bad'] }, { kings: [{ king: 'Spirit', power: 'Haste' },null] },
      { rows: ['KKKKKKKK','QRNAKBBS'] }, { moves: [] }, { moves: ['a'.repeat(121)] },
      { finalFen: '\u0000' }, { moves: ['\ud800'] }]) {
      expect(() => readSolo({ ...raw, ...changes })).toThrow();
    }
    for (const changes of [{ rows: ['RNBQKBNR','QRNAKBBS'] }, { moves: ['a1-a8'] }, { finalFen: 'wrong' },
      { ending: 'timeout' }, { ending: 'checkmate' }, { seat: 1, ending: 'resigned' }]) {
      await expect((async () => verifySolo(readSolo({ ...raw, ...changes })))()).rejects.toMatchObject({ status: 400 });
    }
  });
});

describe('private replay reads', () => {
  const summary: ArchiveSummary = { id, source: 'online', kind: 'friend', level: null, rival: null, reason: 'resignation',
    finished: new Date().toISOString(), result: 'won', actions: 1, seat: 0 };
  it('uses recorded boards, refuses missing actions and never sends command metadata', () => {
    const record: SoloRecord = sample();
    const state = JSON.stringify({ schema: 'kingdown-local-match/1', initialFen: 'start',
      commands: [{ id: 'internal', lan: record.moves[0], fen: record.finalFen }] });
    const row = { ...summary, rules: {}, moves: record.moves, state };
    const result = unpackReplay(row);
    expect(result.frames).toEqual(['start', record.finalFen]);
    expect(JSON.stringify(result)).not.toContain('internal');
    expect(result).not.toHaveProperty('state');
    for (const broken of [{ moves: ['wrong'] }, { state: '{}' }, { moves: [] }, { state: 'bad' }]) {
      expect(() => unpackReplay({ ...row, ...broken })).toThrow('incomplete');
    }
  });
});

it('filters the personal history before the page limit once the step is applied, and not before', async () => {
  const { GameService } = await import('./service');
  for (const installed of [false, true]) {
    const calls: string[] = [];
    const client = { query: async (sql:string, values:unknown[]) => {
      expect(values[0]).toBe(owner);
      calls.push(sql);
      return { rows: sql.includes('set_config') ? [{ installed, safe: true }] : [] };
    } };
    const store = {
      pool: client, transaction: async (fn:(c:typeof client) => Promise<unknown>) => fn(client),
    } as unknown as import('./store').PostgresMatchStore;
    const web = new GameService(store);
    for (const service of [web, web.withStore({...store} as typeof store)]) {
      await service.history(owner);
      expect(calls.shift()).toContain("set_config('kingdown.archive_owner',$1,true)");
      const sql = calls.shift()!;
      if (!installed) { expect(sql).not.toContain('match_archive_hidden'); continue; }
      expect(sql).toContain("h.source='online' and h.match_id=me.game_id");
      expect(sql.indexOf('match_archive_hidden')).toBeLessThan(sql.indexOf('order by g.finished_at'));
    }
  }
});

it('uses the saved online command frames for the earlier engine versions', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['cards-only-e58d7d37','maester-swap-364365e3','material-draw-e97592e3','two-walls-e5b4924a']) {
    const state = readFileSync('src/match/fixtures/' + file + '.save.json', 'utf8');
    const { commands, initialFen } = JSON.parse(state);
    const moves = commands.map((c:{lan:string}) => c.lan);
    const result = unpackReplay({ source:'online',id,kind:'friend',level:null,rival:null,seat:0,reason:'resignation',
      finished:new Date(0).toISOString(),result:'won',actions:moves.length,rules:{},moves,state });
    expect(result.frames).toEqual([initialFen, ...commands.map((c:{fen:string}) => c.fen)]);
    expect(result).not.toHaveProperty('state');
  }
});

it('discards a connection if rollback fails and preserves the original failure', async () => {
  const { PostgresMatchStore } = await import('./store');
  for (const broken of [true,false]) {
    const released: boolean[] = [];
    const client = {
      query: async (sql:string) => { if (broken && sql === 'rollback') throw new Error('closed'); },
      release: (discard:boolean) => released.push(discard),
    };
    const store = new PostgresMatchStore({connect:async () => client} as unknown as import('pg').Pool);
    const original = new Error('save interrupted');
    await expect(store.transaction(async () => { throw original; })).rejects.toBe(original);
    expect(released).toEqual([broken]);
  }
});

it('keeps a real timeout on either side and rejects one on the wrong turn before enqueue', async () => {
  for (const seat of [0,1] as const) {
    const game = new Game('RNBQKBNR',play.rules('pieces',[null,null],[[],[]]));
    for (let i=0;i<2+seat;i++) game.play(game.legal[0]);
    const completion = end(game,{seat,ending:'timeout'});
    const valid = readSolo(captureSolo({owner,id},completion));
    expect((await verifySolo(valid)).result).toBe('lost');
    expect(captureSolo({owner,id},{...completion,seat:seat===0?1:0})).toBeUndefined();
  }
});

it('combines repeat wins against one king across levels without credit for other modes', async ()=>{
  const {crownRecord}=await import('./archive-format');
  const base = {kind:'solo',level:'club',won:1,lost:2,drawn:1} as const;
  const rows = [
    {...base,rival:'Flame' as const},
    {...base,rival:'Flame' as const,level:'casual',won:2},
    {...base,rival:'Shadow' as const},
    {...base,rival:'Frost' as const,won:0},
    {...base,rival:null,won:40},
    {...base,kind:'friend' as const,rival:'Shadow' as const,won:40},
  ];
  expect(crownRecord('device',rows)).toEqual([{king:'Flame',ghosts:2},{king:'Shadow',ghosts:0}]);
  expect(crownRecord('online',rows)).toEqual([]);
});
