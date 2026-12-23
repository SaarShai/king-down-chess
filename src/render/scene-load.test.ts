import { afterEach, expect, it, vi } from 'vitest';
import { createScene, type PaintedScene } from './painted/scene.mjs';
import * as pieces from '../rules/engine';
import { fromFen } from '../rules/setup';
import { PIECE_STILLS } from './painted/piece-stills.mjs';

const isClip = (src: string) => /\/(tap|slam)(?:-[\w-]+)?\.webp/.test(src);
let scene: PaintedScene;
// The still pictures match the real package's rest frames, not the made-up banks of these tests: they fail to load,
// so each test sees the runtime bodies alone. The still test turns them on.
let stillsLoad = false;
// The scene options of the new board (holdStills, lazySheets); the old screens pass none. sheetsPending holds the
// legacy sheets (the painted figures and kings) until a test finishes them.
let sceneOptions: { holdStills?: boolean; lazySheets?: boolean } = {};
let sheetsPending = false;
const isSheet = (src: string) => /\/2d-first-pieces\/(?:king-\w+\/king|[\w-]+\/(?:beast|queen|paladin|maester|pawn|archer|ogre|knight|bishop|rook|guard))\.webp$/.test(src);

function board(motion: boolean, characterRuntime = false, largeRuntime = false, refreshMs = 16) {
  vi.useFakeTimers();
  const images: Art[] = [], draws: string[] = [], drawArgs: {src:string; args:number[]; at:number[]; alpha:number}[] = [], clouds: number[] = [], rotations: number[] = [];
  let at: number[] = [];
  let decodeBoard = () => {};
  const decoded = new Promise<void>(resolve => { decodeBoard = resolve; });
  class Art {
    naturalWidth = 0; width = 1152; height = 1152; complete = false;
    onload?: () => void;
    onerror?: () => void;
    private url = '';
    set src(src: string) {
      this.url = src; images.push(this);
      if (src.includes('/ui/pieces/') && !stillsLoad) { void Promise.resolve().then(() => this.finish(true)); return; }
      if (sheetsPending && isSheet(src)) return;
      if (!isClip(src) && !src.includes('runtime-deferred')) void Promise.resolve().then(() => this.finish());
    }
    get src() { return this.url; }
    finish(fail = false) { this.complete = true; this.naturalWidth = fail ? 0 : largeRuntime && this.src.includes('runtime-') ? 2048 : 1152; if(largeRuntime && this.src.includes('runtime-'))this.height=2048; (fail ? this.onerror : this.onload)?.(); }
    decode() { return this.src.includes('stone-board') ? decoded : this.src.includes('decode-fails') ? Promise.reject(new Error('decode')) : Promise.resolve(); }
  }
  const context: object = new Proxy({}, { get: (target, key) => key === 'drawImage'
    ? (image: Art, ...args: number[]) => { if (image.src) { draws.push(image.src); drawArgs.push({src:image.src,args,at,alpha:Reflect.get(target,'globalAlpha')}); } if (image.src?.includes('cloud-bank.webp') && args.length === 4) clouds.push(Reflect.get(target, 'globalAlpha')); }
    : key === 'rotate' ? (angle: number) => { rotations.push(angle); }
    : key === 'translate' ? (x: number, y: number) => { at = [x, y]; }
    : key === 'getImageData' || key === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) })
    : key in target ? Reflect.get(target, key) : () => context });
  const canvas = () => ({ width: 960, height: 1024, getContext: () => context });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('Image', Art);
  vi.stubGlobal('DOMMatrix', class { scale() { return this; } });
  vi.stubGlobal('document', { createElement: canvas });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), refreshMs));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  scene = createScene({ canvas: canvas() as unknown as HTMLCanvasElement, pieces, characterRuntime, kings: ['frost', 'flame'], ...sceneOptions });
  scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K2R w - - 0 1'));
  scene.setLively({ idle: true, atmosphere: true });
  scene.setReducedMotion(!motion);
  return { images, draws, drawArgs, clouds, rotations, decodeBoard, clips: () => images.filter(image => isClip(image.src)) };
}

afterEach(() => { scene?.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); stillsLoad = false; sceneOptions = {}; sheetsPending = false; });

// The footprint table follows the package index; the index is what starts the downloads.
const manifestFetches=(fetcher:{mock:{calls:[string][]}})=>fetcher.mock.calls.filter(([url])=>String(url).endsWith('/index.json')).length;
// The package index (669 bytes) starts at scene creation; character art waits for the first frame and page load.
const artFetches=(fetcher:{mock:{calls:[string][]}})=>fetcher.mock.calls.length-manifestFetches(fetcher);
it('draws a figure at rest from its still picture, at its rest frame\'s pivot and size, until the runtime loads', async () => {
 stillsLoad = true;
 vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const knight=PIECE_STILLS.knight.white,drawn=b.drawArgs.filter(d=>d.src.endsWith('/ui/pieces/knight-w.webp'));
 expect(drawn.length).toBeGreaterThan(0);
 expect(drawn.at(-1)!.args).toEqual([-knight.pivot[0],-knight.pivot[1],knight.size[0],knight.size[1]]);
 expect(b.draws.some(src=>src.endsWith('/ui/pieces/king-frost-w.webp'))).toBe(true);
 expect(scene.characterFrames).toHaveLength(0);
});

it('reports a rest still that cannot load only to a named onArtError option', async () => {
 vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));
 const onArtError=vi.fn();
 sceneOptions={holdStills:true,lazySheets:true,onArtError} as typeof sceneOptions;
 let b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const urls=onArtError.mock.calls.map(([url])=>String(url));
 expect(urls.some(url=>url.endsWith('/ui/pieces/knight-w.webp'))).toBe(true);
 expect(urls.every(url=>url.includes('/ui/pieces/'))).toBe(true);
 // The default (the old screens): the same failed stills, no callback and the same ready path.
 scene.dispose();vi.useRealTimers();sceneOptions={holdStills:true,lazySheets:true};onArtError.mockClear();
 b=board(true,true);const ready=scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 await expect(ready).resolves.toBeUndefined();expect(onArtError).not.toHaveBeenCalled();
});

it('drops a still picture when the loaded package has no body for that figure', async () => {
 stillsLoad = true;
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const drawn=b.draws.length;scene.setSelected(null);await vi.advanceTimersByTimeAsync(48);
 expect(scene.characterMemory.manifestReady).toBe(true);
 expect(b.draws.slice(drawn).some(src=>src.includes('/ui/pieces/'))).toBe(false);
});

it('prefetches only the selected capture and its full king turn route', async () => {
 const base={character:'king-frost',army:'white',canvasSize:[32,32],pivot:[16,28],bodyHeightPx:20,registrationHeightPx:20};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[idle.frames[0],{url:'runtime-turn-middle.png',timeMs:60},{url:'runtime-turn-N.png',timeMs:120}]};
 const attacks=['N','S'].map(facing=>({...base,id:`attack-${facing}`,kind:'attack',facing,durationMs:120,frames:[0,60,120].map(timeMs=>({url:`runtime-attack-${facing}-${timeMs}.png`,timeMs}))}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn,...attacks]})})));
 const b=board(true,true);scene.setPosition(fromFen('7k/p7/8/4n3/4K3/8/8/K7 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(28,[],[36]);await vi.advanceTimersByTimeAsync(48);
 expect(b.images.some(image=>image.src.includes('runtime-turn-middle.png'))).toBe(true);
 expect(b.images.filter(image=>image.src.includes('runtime-attack-N-'))).toHaveLength(3);
 expect(b.images.some(image=>image.src.includes('runtime-attack-S-'))).toBe(false);
});

it('prefetches the selected piece’s quiet move facing', async () => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const moves=['N','S'].map(facing=>({...base,id:`walk-${facing}`,kind:'move',facing,durationMs:640,strideSquares:1,frames:[0,160,320,480].map(timeMs=>({url:`runtime-walk-${facing}-${timeMs}.png`,timeMs}))}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,...moves]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(8,[16,24]);await vi.advanceTimersByTimeAsync(48);
 expect(b.images.filter(image=>image.src.includes('runtime-walk-N-'))).toHaveLength(4);
 expect(b.images.some(image=>image.src.includes('runtime-walk-S-'))).toBe(false);
});

it.each([
 {name:'one square',fen:'4k3/8/8/8/8/8/P7/4K3 w - - 0 1',from:8,to:16,ms:600},
 {name:'two squares',fen:'4k3/8/8/8/8/8/P7/4K3 w - - 0 1',from:8,to:24,ms:940},
 {name:'promotion',fen:'4k3/P7/8/8/8/8/8/4K3 w - - 0 1',from:48,to:56,ms:600,promo:pieces.Q},
])('plays a painted walk for $name at its own pace', async ({fen,from,to,ms,promo}) => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'N'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const move={...base,id:'painted',kind:'move',strideSquares:.8,durationMs:640,nearest:true,frames:[0,160,320,480].map(timeMs=>({url:`runtime-walk-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,move]})})));
 const b=board(true,true);scene.setPosition(fromFen(fen));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from,to,captures:[],...(promo?{promo}:{})});await vi.advanceTimersByTimeAsync(32);
 expect(scene.playing).toBe('paintedWalk');const seen=new Set<number>();
 for(let t=0;t<ms;t+=16){const frame=scene.characterFrames.find(f=>f.square===from);if(frame?.bank==='painted')seen.add(frame.time);await vi.advanceTimersByTimeAsync(16);}
 expect([...seen].sort((a,b)=>a-b)).toEqual([0,160,320,480]);await vi.advanceTimersByTimeAsync(48);await expect(playing).resolves.toBe(true);
});

it('uses the attack for a capture even when a painted walk exists', async () => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'NE'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const move={...base,id:'painted',kind:'move',strideSquares:1,durationMs:640,frames:[0,160,320,480].map(timeMs=>({url:`runtime-walk-${timeMs}.png`,timeMs}))};
 const attack={...base,id:'attack',kind:'attack',durationMs:600,frames:[{url:'runtime-attack.png',timeMs:0}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,move,attack]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/1p6/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from:8,to:17,captures:[17]});await vi.advanceTimersByTimeAsync(160);
 expect(scene.playing).not.toBe('paintedWalk');expect(scene.characterFrames.find(f=>f.square===8)?.bank).toBe('attack');
 await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it('waits for a late manifest inside the limit and plays the painted capture, not the still picture', async () => {
 // Live: when the manifest came after the click, the move slid the still picture at once (1660 ms).
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'NE'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const attack={...base,id:'attack',kind:'attack',durationMs:600,frames:[{url:'runtime-attack.png',timeMs:0}]};
 let send=()=>{};
 vi.stubGlobal('fetch',vi.fn((url:string)=>String(url).endsWith('/index.json')?new Promise(resolve=>{send=()=>resolve({ok:true,json:async()=>({schemaVersion:1,banks:[idle,attack]})});}):Promise.resolve({ok:false})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/1p6/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 expect(scene.characterMemory).toMatchObject({manifestReady:false,manifestPending:true});
 const playing=scene.play({from:8,to:17,captures:[17]});await vi.advanceTimersByTimeAsync(400);
 send();await vi.advanceTimersByTimeAsync(160);
 expect(scene.characterFrames.find(f=>f.square===8)?.bank).toBe('attack');
 await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it('waits for a late part of the index inside the limit and plays the painted capture', async () => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'NE'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const attack={...base,id:'attack',kind:'attack',durationMs:600,frames:[{url:'runtime-attack.png',timeMs:0}]};
 let send=()=>{};const asked:string[]=[];
 vi.stubGlobal('fetch',vi.fn((url:string)=>{asked.push(String(url));return String(url).endsWith('/index.json')?Promise.resolve({ok:true,json:async()=>({schemaVersion:2,effects:{},parts:{'pawn:white':'parts/pawn.white.json','pawn:black':'parts/pawn.black.json','king-frost:white':'parts/king-frost.white.json','rook:white':'parts/rook.white.json'}})})
  :String(url).endsWith('/parts/pawn.white.json')?new Promise(resolve=>{send=()=>resolve({ok:true,json:async()=>({banks:[idle,attack]})});}):Promise.resolve({ok:false});}));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/1p6/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 // Only the parts of the figures on the board load: no rook.
 expect(asked.filter(url=>url.includes('/parts/')).sort()).toEqual(['/character-runtime/parts/king-frost.white.json','/character-runtime/parts/pawn.black.json','/character-runtime/parts/pawn.white.json'].map(path=>expect.stringContaining(path)));
 expect(scene.characterMemory).toMatchObject({manifestReady:true,manifestPending:true});
 const playing=scene.play({from:8,to:17,captures:[17]});await vi.advanceTimersByTimeAsync(400);
 send();await vi.advanceTimersByTimeAsync(160);
 expect(scene.characterFrames.find(f=>f.square===8)?.bank).toBe('attack');
 await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it('raises the painted cadence to the cap for a long move', async () => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'N'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const move={...base,id:'painted',kind:'move',strideSquares:.4,durationMs:640,frames:[0,160,320,480].map(timeMs=>({url:`runtime-walk-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,move]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from:8,to:24,captures:[]});await vi.advanceTimersByTimeAsync(32);
 const seen:number[]=[];for(let t=0;t<500;t+=16){const frame=scene.characterFrames.find(f=>f.square===8&&f.bank==='painted');if(frame)seen.push(frame.time);await vi.advanceTimersByTimeAsync(16);}
 const last=seen.indexOf(480);expect(last).toBeGreaterThan(0);expect(seen.slice(last+1)).toContain(0);
 await vi.advanceTimersByTimeAsync(1400);await expect(playing).resolves.toBe(true);
});

it('keeps the old pawn hop when there is no painted walk', async () => {
 const idle={character:'pawn',army:'white',id:'idle',kind:'idle',facing:'N',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle]})})));
 const b=board(true,true);scene.setLively({moves:true});scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(80);expect(scene.playing).toBe('hop');
 await vi.advanceTimersByTimeAsync(500);await expect(playing).resolves.toBe(true);
});

it.each([true,false])('uses the rest pose and whole-figure gait when a quiet walk is unavailable (turn route %s)', async hasTurn => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'SE',to:'N',facing:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-facing.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:hasTurn?[idle,turn]:[idle]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(32);expect(scene.playing).toBe('hop');
 const feet:number[]=[];for(let t=0;t<420;t+=16){const frame=scene.characterFrames.find(f=>f.square===8);if(frame){expect(frame.bank).toBe('idle');feet.push(frame.foot.y);}await vi.advanceTimersByTimeAsync(16);}
 expect(Math.max(...feet)-Math.min(...feet)).toBeGreaterThan(112);await vi.advanceTimersByTimeAsync(48);await expect(playing).resolves.toBe(true);
});

it('walks the king on castling; the position update places the rook', async () => {
 const base={character:'king-frost',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,facing:'E'};
 const idle={...base,id:'idle',kind:'idle',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const move={...base,id:'painted',kind:'move',strideSquares:1,durationMs:640,frames:[0,160,320,480].map(timeMs=>({url:`runtime-walk-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,move]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/8/4K2R w K - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const castle={from:4,to:6,captures:[],castle:{from:7,to:5}},playing=scene.play(castle);await vi.advanceTimersByTimeAsync(160);
 expect(scene.playing).toBe('paintedWalk');expect(scene.position.board[7]).toBeTruthy();expect(scene.position.board[5]).toBeFalsy();
 await vi.advanceTimersByTimeAsync(1500);await expect(playing).resolves.toBe(true);
 scene.setPosition(fromFen('4k3/8/8/8/8/8/8/5RK1 b - - 0 1'));expect(scene.position.board[5]).toBeTruthy();
});

it.each([false, true])('F7: the board is ready with stalled clips (motion %s), after stone decode', async motion => {
  const b = board(motion), ready = vi.fn();
  void scene.load().then(ready);
  await vi.advanceTimersByTimeAsync(0);
  expect(ready).not.toHaveBeenCalled();
  expect(scene.frames).toBe(0);
  b.decodeBoard();
  await vi.advanceTimersByTimeAsync(0);
  expect(ready).toHaveBeenCalledOnce();
  expect(b.clips()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(16);
  expect(scene.frames).toBe(1);
  expect(b.draws.some(src => src.includes('stone-board'))).toBe(true);
  expect(b.draws.some(src => src.includes('knight'))).toBe(true);
  expect(scene.drawnKings).toEqual(['frost', 'flame']);
  expect(b.clips()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(16);
  expect(b.clips()).toHaveLength(motion ? 2 : 0);
});

it('starts character art after the first board frame, and only the package index before it', async () => {
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})}));
 vi.stubGlobal('fetch',fetcher);
 const b=board(true,true);void scene.load();
 await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);expect(artFetches(fetcher)).toBe(0);
 b.decodeBoard();await vi.advanceTimersByTimeAsync(16);
 expect(scene.frames).toBe(1);expect(b.draws.some(src=>src.includes('stone-board'))).toBe(true);expect(artFetches(fetcher)).toBe(0);
 await vi.advanceTimersByTimeAsync(16);expect(manifestFetches(fetcher)).toBe(1);
});

it('loads legacy clips when the runtime has no bodies', async () => {
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(1);await vi.advanceTimersByTimeAsync(16);expect(b.clips()).toHaveLength(2);
});

it('loads clips when the manifest fails', async () => {
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:false})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 expect(b.clips()).toHaveLength(2);
 for(const clip of b.clips())clip.finish();
 scene.setSelected(1);await vi.advanceTimersByTimeAsync(32);
 expect(b.draws.some(isClip)).toBe(true);
});

it('does not load clips when runtime bodies exist', async () => {
 const banks=['knight','rook'].map(character=>({id:character,character,army:'white',kind:'idle',facing:'SE',durationMs:100,pivot:[1,1],canvasSize:[10,10],registrationHeightPx:10,frames:[{url:`runtime-${character}`,timeMs:0}]}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks})})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(1);await vi.advanceTimersByTimeAsync(16);expect(b.clips()).toHaveLength(0);
});

it('does not request optional clips offline', async () => {
 const b=board(true);vi.stubGlobal('navigator',{onLine:false});
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(1);await vi.advanceTimersByTimeAsync(16);
 expect(b.clips()).toHaveLength(0);
 vi.stubGlobal('navigator',{onLine:true});scene.setReducedMotion(true);scene.setReducedMotion(false);
 expect(b.clips()).toHaveLength(2);
});

it('loads bundled clips offline in the iOS app', async () => {
 const b=board(true);vi.stubGlobal('navigator',{onLine:false});vi.stubGlobal('location',{protocol:'capacitor:'});
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(1);await vi.advanceTimersByTimeAsync(16);
 expect(b.clips()).toHaveLength(2);
});

it('removes page listeners when the scene is disposed', async () => {
 const b=board(true,true),listeners=new Map<string,EventListener>();
 Object.assign(document,{readyState:'interactive'});
 vi.stubGlobal('addEventListener',(name:string,fn:EventListener)=>listeners.set(name,fn));
 vi.stubGlobal('removeEventListener',(name:string,fn:EventListener)=>{if(listeners.get(name)===fn)listeners.delete(name);});
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(32);
 expect([...listeners.keys()]).toEqual(expect.arrayContaining(['pageshow','load']));
 scene.dispose();scene.dispose();expect(listeners.has('pageshow')).toBe(false);expect(listeners.has('load')).toBe(false);
});

it('waits for page load before starting character downloads', async () => {
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})}));
 vi.stubGlobal('fetch',fetcher);
 const b=board(true,true);let onLoad=()=>{};
 Object.assign(document,{readyState:'interactive'});
 vi.stubGlobal('addEventListener',(name:string,fn:()=>void)=>{if(name==='load')onLoad=fn;});vi.stubGlobal('removeEventListener',()=>{});
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(32);
 expect(scene.frames).toBeGreaterThan(0);expect(artFetches(fetcher)).toBe(0);
 onLoad();await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);
});

it('starts after load even if a worker install never becomes ready', async () => {
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})}));
 vi.stubGlobal('fetch',fetcher);
 const b=board(true,true), listeners=new Map<string,(event?: any)=>void>();
 Object.assign(document,{readyState:'interactive'});
 vi.stubGlobal('navigator',{serviceWorker:{ready:new Promise(()=>{})}});
 vi.stubGlobal('addEventListener',(name:string,fn:(event?: any)=>void)=>listeners.set(name,fn));
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(32);
 expect(artFetches(fetcher)).toBe(0);expect(listeners.has('load')).toBe(true);
 listeners.get('load')!();await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);
 listeners.get('pageshow')!({persisted:true});await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);
});

it('starts at once on an already loaded page and on a restored page', async () => {
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})}));vi.stubGlobal('fetch',fetcher);
 const b=board(true,true);Object.assign(document,{readyState:'complete'});
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(32);expect(manifestFetches(fetcher)).toBe(1);
});

it('starts on a restored page when load did not run', async () => {
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({schemaVersion:1,banks:[]})}));vi.stubGlobal('fetch',fetcher);
 const b=board(true,true),listeners=new Map<string,(event?: any)=>void>();Object.assign(document,{readyState:'interactive'});
 vi.stubGlobal('addEventListener',(name:string,fn:(event?: any)=>void)=>listeners.set(name,fn));
 void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(32);expect(artFetches(fetcher)).toBe(0);
 listeners.get('pageshow')!({persisted:true});await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);
 listeners.get('load')!();await vi.advanceTimersByTimeAsync(0);expect(manifestFetches(fetcher)).toBe(1);
});

it.each(['late', 'failed'] as const)('F7: a %s clip keeps the plain figure and a move works', async result => {
  const b = board(false);
  void scene.load(); b.decodeBoard();
  await vi.advanceTimersByTimeAsync(16);
  scene.setSelected(1);
  await vi.advanceTimersByTimeAsync(16);
  expect(b.clips()).toHaveLength(0);
  scene.setReducedMotion(false);
  expect(b.clips()).toHaveLength(2);
  // A partial image can have a width before its load ends.
  for (const image of b.clips()) image.naturalWidth = 1152;
  scene.setSelected(null); scene.setSelected(1);
  await vi.advanceTimersByTimeAsync(16);
  expect(scene.clip).toBeNull();
  for (const image of b.clips()) image.finish(result === 'failed');
  await vi.advanceTimersByTimeAsync(64);
  expect(scene.clip).toBeNull(); // A late sheet does not start in the middle of a selection.
  scene.setSelected(null); scene.setSelected(1);
  await vi.advanceTimersByTimeAsync(32);
  expect(scene.clip?.name ?? null).toBe(result === 'late' ? 'knight' : null);
  scene.setSelected(null); scene.setSelected(7);
  await vi.advanceTimersByTimeAsync(32);
  expect(scene.clip?.name ?? null).toBe(result === 'late' ? 'rook' : null);
  const moving = scene.play({ from: 7, to: 15, captures: [] });
  await vi.advanceTimersByTimeAsync(2000);
  await expect(moving).resolves.toBe(true);
  scene.setReducedMotion(true); scene.setReducedMotion(false);
  expect(b.clips()).toHaveLength(2);
});

it('F7: disposal before the first frame starts no clip load', async () => {
  const b = board(true);
  void scene.load(); b.decodeBoard();
  await vi.advanceTimersByTimeAsync(0);
  scene.dispose();
  await vi.advanceTimersByTimeAsync(100);
  expect(b.clips()).toHaveLength(0);
});

it('reduced motion cancels a ready-body action while its frame load is pending', async () => {
 const base={character:'knight',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,boardScale:null};
 const idle={...base,id:'white-idle',kind:'idle',facing:'SE',durationMs:2000,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'white-turn-SE-NE',kind:'turn',from:'SE',to:'NE',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-deferred.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 expect(scene.characterFrames.some(frame=>frame.square===1)).toBe(true);
 const contact=vi.fn(),playing=scene.play({from:1,to:18,captures:[]},{onContact:contact});await vi.advanceTimersByTimeAsync(0);
 const deferred=b.images.find(image=>image.src.includes('runtime-deferred'));expect(deferred).toBeDefined();expect(scene.animating).toBe(true);
 scene.setReducedMotion(true);await expect(playing).resolves.toBe(false);deferred!.finish();await vi.advanceTimersByTimeAsync(3000);
 expect(scene.animating).toBe(false);expect(scene.playing).toBeNull();expect(contact).not.toHaveBeenCalled();expect(scene.characterFrames.find(frame=>frame.square===1)?.time).toBe(0);
});

it('draws the movement endpoint across a straddled refresh on a move and its reverse', async () => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:'N',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'N',to:'S',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 const movements=['N','S'].map(facing=>({...base,id:`move-${facing}`,kind:'movement',facing,durationMs:200,frames:[0,100,200].map(timeMs=>({url:`runtime-${facing}-${timeMs}.png`,timeMs}))}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn,...movements]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const forward=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 await vi.advanceTimersByTimeAsync(432);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move-N',time:100});expect(scene.animating).toBe(true);
 await vi.advanceTimersByTimeAsync(16);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move-N',time:200});expect(scene.animating).toBe(true);
 await vi.advanceTimersByTimeAsync(16);await expect(forward).resolves.toBe(true);
 scene.setPosition(fromFen('4k3/8/8/8/8/P7/8/4K3 b - - 0 1'));
 const reverse=scene.play({from:16,to:8,captures:[]});await vi.advanceTimersByTimeAsync(0);
 await vi.advanceTimersByTimeAsync(528);expect(scene.characterFrames.find(f=>f.square===16)).toMatchObject({bank:'move-S',time:100});
 await vi.advanceTimersByTimeAsync(32);expect(scene.characterFrames.find(f=>f.square===16)).toMatchObject({bank:'move-S',time:200});
 await vi.advanceTimersByTimeAsync(16);expect(scene.characterFrames.find(f=>f.square===16)).toMatchObject({bank:'turn'});
 await vi.advanceTimersByTimeAsync(200);await expect(reverse).resolves.toBe(true);
});

it('draws a padded movement canvas at the rest pivot and scale', async () => {
 const idle={character:'pawn',army:'white',id:'idle',kind:'idle',facing:'N',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600,durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const movement={...idle,id:'move',kind:'movement',canvasSize:[968,968],pivot:[484,800],durationMs:200,frames:[0,200].map(timeMs=>({url:`runtime-padded-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,movement]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const rest=scene.characterFrames.find(f=>f.square===8)!;
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(16);
 const move=scene.characterFrames.find(f=>f.square===8)!;
 expect(move).toMatchObject({bank:'move',time:0,foot:rest.foot,scale:rest.scale,pivot:[484,800]});
 expect(b.drawArgs.slice().reverse().find(d=>d.src.endsWith('/runtime-padded-0.png'))?.args).toEqual([-484,-800]);
 expect(b.drawArgs.slice().reverse().find(d=>d.src.endsWith('/runtime-rest.png'))?.args).toEqual([-384,-700]);
 await vi.advanceTimersByTimeAsync(1000);await expect(playing).resolves.toBe(true);
});

it.each(['no turn','incoming turn'] as const)('draws the first movement frame at the boundary with %s', async route => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:route==='no turn'?'N':'S',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'S',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 const movement={...base,id:'move',kind:'movement',facing:'N',durationMs:200,frames:[0,1,200].map(timeMs=>({url:`runtime-move-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn,movement]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const origin=scene.characterFrames.find(f=>f.square===8)!.foot;
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 if(route==='incoming turn'){await vi.advanceTimersByTimeAsync(112);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'turn'});}
 await vi.advanceTimersByTimeAsync(16);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move',time:0,foot:origin});expect(b.draws.some(src=>src.endsWith('/runtime-move-0.png'))).toBe(true);
 await vi.advanceTimersByTimeAsync(16);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move',time:1});
 await vi.advanceTimersByTimeAsync(1000);await expect(playing).resolves.toBe(true);
});

it.each(['no turn','incoming turn'] as const)('keeps both movement endpoints when a refresh skips the full action with %s', async route => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:route==='no turn'?'N':'S',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'S',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 const movement={...base,id:'move',kind:'movement',facing:'N',durationMs:200,frames:[0,1,200].map(timeMs=>({url:`runtime-move-${timeMs}.png`,timeMs}))};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn,movement]})})));
 const b=board(true,true,false,600);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1800);
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 await vi.advanceTimersByTimeAsync(600);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move',time:0});expect(b.draws.some(src=>src.endsWith('/runtime-move-0.png'))).toBe(true);expect(scene.animating).toBe(true);
 await vi.advanceTimersByTimeAsync(600);expect(scene.characterFrames.find(f=>f.square===8)).toMatchObject({bank:'move',time:200});expect(b.draws.some(src=>src.endsWith('/runtime-move-200.png'))).toBe(true);expect(scene.animating).toBe(true);
 await vi.advanceTimersByTimeAsync(1200);await expect(playing).resolves.toBe(true);
});

it.each(['equal start times','overlapping end intervals'] as const)('draws the exact movement endpoints with %s', async condition => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:'N',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const frames=condition==='equal start times'
  ? [{url:'runtime-first.png',timeMs:0},{url:'runtime-middle.png',timeMs:0},{url:'runtime-last.png',timeMs:200}]
  : [{url:'runtime-first.png',timeMs:0,visibleIntervalMs:[0,50]},{url:'runtime-middle.png',timeMs:50,visibleIntervalMs:[50,200]},{url:'runtime-last.png',timeMs:150,visibleIntervalMs:[150,199]}];
 const movement={...base,id:'move',kind:'movement',facing:'N',nearest:false,durationMs:200,frames};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,movement]})})));
 const b=board(true,true,false,600);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1800);
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 let drawn=b.draws.length;await vi.advanceTimersByTimeAsync(600);expect(b.draws.slice(drawn).some(src=>src.endsWith('/runtime-first.png'))).toBe(true);expect(scene.animating).toBe(true);
 drawn=b.draws.length;await vi.advanceTimersByTimeAsync(600);expect(b.draws.slice(drawn).some(src=>src.endsWith('/runtime-last.png'))).toBe(true);expect(scene.animating).toBe(true);
 await vi.advanceTimersByTimeAsync(600);await expect(playing).resolves.toBe(true);
});

it.each(['cancel','replace'] as const)('releases prepared movement endpoints after %s before the first draw', async change => {
 const base={army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,character:'pawn',id:'idle',kind:'idle',facing:'N',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const movement={...idle,id:'move',kind:'movement',frames:[{url:'runtime-first.png',timeMs:0},{url:'runtime-last.png',timeMs:200}]};
 const others=['knight','bishop','rook','queen'].map(character=>({...idle,character,id:character,frames:[{url:`runtime-${character}.png`,timeMs:0}]}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,movement,...others]})})));
 const b=board(true,true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const playing=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 expect(b.images.some(image=>image.src.includes('runtime-last.png'))).toBe(true);
 if(change==='cancel')scene.cancel();else void scene.play({from:8,to:24,captures:[]});
 await expect(playing).resolves.toBe(false);
 scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1NBRQ2K w - - 0 1'));await vi.advanceTimersByTimeAsync(32);
 for(const bank of ['knight','bishop','rook','queen'])expect(scene.characterFrames.some(frame=>frame.bank===bank)).toBe(true);
 expect(scene.characterMemory.peakBytes).toBeLessThanOrEqual(64*1024*1024);
});

it.each(['cancel','replace'] as const)('ignores a held movement load after %s', async change => {
 const base={character:'pawn',army:'white',canvasSize:[768,768],pivot:[384,700],bodyHeightPx:600,registrationHeightPx:600};
 const idle={...base,id:'idle',kind:'idle',facing:'N',durationMs:200,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const movement={...base,id:'move',kind:'movement',facing:'N',durationMs:200,frames:[{url:'runtime-deferred.png',timeMs:0}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,movement]})})));
 const b=board(true,true);scene.setPosition(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const first=scene.play({from:8,to:16,captures:[]});await vi.advanceTimersByTimeAsync(0);
 const held=b.images.find(image=>image.src.includes('runtime-deferred'));expect(held).toBeDefined();
 let replacement: Promise<boolean> | undefined;
 if(change==='cancel')scene.cancel();else replacement=scene.play({from:8,to:24,captures:[]});
 await expect(first).resolves.toBe(false);held!.finish();await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterFrames.find(f=>f.square===8)?.bank).not.toBe('move');
 if(replacement){expect(scene.animating).toBe(true);await vi.advanceTimersByTimeAsync(1000);await expect(replacement).resolves.toBe(true);}else expect(scene.animating).toBe(false);
 expect(scene.characterMemory.peakBytes).toBeLessThanOrEqual(64*1024*1024);
});

it.each(['position', 'kings', 'cancel'] as const)('restores a selected Stratus idle after a %s refresh and exits from its drawn frame', async refresh => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-raised.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 // The lazy runtime starts after the first board frame, one 16 ms tick later.
 scene.setSelected(4);await vi.advanceTimersByTimeAsync(176);expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);
 if(refresh==='position')scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K2R w - - 0 1'));else if(refresh==='kings')scene.setKings(['stratus','frost']);else scene.cancel();
 scene.setSelected(4);
 let raised=false;for(let i=0;i<40&&!raised;i++){await vi.advanceTimersByTimeAsync(16);raised=scene.characterFrames.find(frame=>frame.square===4)?.time===100;}
 expect(raised).toBe(true);
 scene.setSelected(null);const playing=scene.play({from:4,to:12,captures:[]});await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterExit).not.toBeNull();expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);
 await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it('exits a selected Mud squat along its painted frames on a quiet move', async () => {
 const base={character:'king-mud',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'mud-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-low.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'mud-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['mud','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(4);let low=false;for(let i=0;i<40&&!low;i++){await vi.advanceTimersByTimeAsync(16);low=scene.characterFrames.find(frame=>frame.square===4)?.time===100;}
 expect(low).toBe(true);
 scene.setSelected(null);const playing=scene.play({from:4,to:12,captures:[]});await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterExit).not.toBeNull();expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);
 await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it.each(['mud','stratus'] as const)('a selected %s idle follows its painted frames back to rest on a deselect and on another selection', async king => {
 const base={character:`king-${king}`,army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'large-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-low.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle]})})));
 const b=board(true,true);scene.setKings([king,'flame']);scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K2R w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 for(const next of [null,1]){
  scene.setSelected(4);let low=false;for(let i=0;i<60&&!low;i++){await vi.advanceTimersByTimeAsync(16);low=scene.characterFrames.find(frame=>frame.square===4)?.time===100;}
  expect(low).toBe(true);
  scene.setSelected(next);await vi.advanceTimersByTimeAsync(48);
  expect(scene.animating).toBe(false);expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);
  await vi.advanceTimersByTimeAsync(220);expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(0);
  scene.setSelected(null);await vi.advanceTimersByTimeAsync(32);
 }
});

it.each([
 ['flame', 'black', '7K/8/8/3P4/3k4/8/8/8 b - - 0 1', 27, 35, 1],
 ['flame', 'white', '7k/8/8/3K4/3p4/8/8/8 w - - 0 1', 35, 27, -1],
 ['frost', 'black', '7K/8/8/3P4/3k4/8/8/8 b - - 0 1', 27, 35, 1],
 ['shadow', 'white', '7k/8/8/3p4/3K4/8/8/8 w - - 0 1', 27, 35, -1],
 ['flame', 'black', '7K/8/8/P7/k7/8/8/8 b - - 0 1', 24, 32, 1],
] as const)('a %s %s king on a file stands on the side its painted attack reaches to', async (king, army, fen, from, to, reach) => {
 const base={character:`king-${king}`,army,canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turns=['N','S'].map(direction=>({...base,id:`turn-${direction}`,kind:'turn',from:'SE',to:direction,durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:120}]}));
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,...turns]})})));
 const b=board(true,true);scene.setKings([king,king]);scene.setPosition(fromFen(fen));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const start=scene.characterFrames.find(f=>f.square===from)!.foot.x;
 const playing=scene.play({from,to,captures:[to]});await vi.advanceTimersByTimeAsync(700);
 const stand=scene.characterFrames.find(f=>f.square===from)!.foot.x;
 // The target shares the file, so the stand offset from the start is the side.
 expect(Math.sign(stand-start)).toBe(-reach);
 expect(stand).toBeGreaterThanOrEqual(32+20);expect(stand).toBeLessThanOrEqual(960-32-20);
 scene.cancel();await expect(playing).resolves.toBe(false);
});

it.each(['position', 'kings'] as const)('ignores a late Stratus reservation after %s removes the selected king', async refresh => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-deferred.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);scene.setSelected(4);await vi.advanceTimersByTimeAsync(32);
 const deferred=b.images.find(image=>image.src.includes('runtime-deferred'));expect(deferred).toBeDefined();
 if(refresh==='position')scene.setPosition(fromFen('4k3/8/8/8/8/8/4K3/1N5R w - - 0 1'));else scene.setKings(['frost','flame']);
 deferred!.finish();await vi.advanceTimersByTimeAsync(500);expect(scene.characterFrames.some(frame=>frame.square===4)).toBe(false);
 if(refresh==='kings'){
  scene.setKings(['stratus','flame']);let raised=false;for(let i=0;i<40&&!raised;i++){await vi.advanceTimersByTimeAsync(16);raised=scene.characterFrames.find(frame=>frame.square===4)?.time===100;}expect(raised).toBe(true);
 }
});


it.each(['selection', 'kings'] as const)('cancels an active Stratus exit when %s changes', async change => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-raised.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);scene.setSelected(4);await vi.advanceTimersByTimeAsync(176);expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);scene.setSelected(null);const playing=scene.play({from:4,to:12,captures:[]});await vi.advanceTimersByTimeAsync(32);expect(scene.characterExit).not.toBeNull();
 if(change==='selection')scene.setSelected(1);else scene.setKings(['frost','flame']);
 await expect(playing).resolves.toBe(false);await vi.advanceTimersByTimeAsync(1000);expect(scene.animating).toBe(false);expect(scene.playing).toBeNull();expect(scene.characterExit).toBeNull();
});

it.each(['position', 'kings', 'cancel'] as const)('keeps the last painted Stratus body for an immediate move after %s', async refresh => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-raised.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);scene.setSelected(4);await vi.advanceTimersByTimeAsync(176);expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);
 if(refresh==='position')scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K2R w - - 0 1'));else if(refresh==='kings')scene.setKings(['stratus','frost']);else scene.cancel();
 scene.setSelected(4);scene.setSelected(null);const playing=scene.play({from:4,to:12,captures:[]});await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterExit).not.toBeNull();expect(scene.characterFrames.find(frame=>frame.square===4)?.time).toBe(100);await vi.advanceTimersByTimeAsync(2000);await expect(playing).resolves.toBe(true);
});

it('starts a Stratus idle when a position refresh puts that king on the selected square', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-raised.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);scene.setSelected(1);
 scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1K5R w - - 0 1'));scene.setSelected(1);
 let raised=false;for(let i=0;i<40&&!raised;i++){await vi.advanceTimersByTimeAsync(16);raised=scene.characterFrames.find(frame=>frame.square===1)?.time===100;}expect(raised).toBe(true);
});

it.each([
 ['white', '7k/8/8/3p4/4K3/8/8/7R w - - 0 1', 28, 35, 'NW'],
 ['black', '7r/8/8/4k3/3P4/8/8/K7 b - - 0 1', 36, 27, 'SW'],
] as const)('a %s king turns, holds the target, and returns after the capture', async (army, fen, from, to, direction) => {
 const base={character:'king-frost',army,canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'SE',to:direction,durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-target.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['frost','frost']);scene.setPosition(fromFen(fen));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const rest=scene.characterFrames.find(f=>f.square===from)!;
 const contact=vi.fn(),playing=scene.play({from,to,captures:[to]},{onContact:contact});await vi.advanceTimersByTimeAsync(80);
 expect(scene.characterFrames.find(f=>f.square===from)).toMatchObject({bank:'turn',time:0});
 await vi.advanceTimersByTimeAsync(300);expect(scene.characterFrames.find(f=>f.square===from)).toMatchObject({bank:'turn',time:120});
 b.rotations.length=0;await vi.advanceTimersByTimeAsync(800);expect(scene.characterFrames.find(f=>f.square===from)).toMatchObject({bank:'turn',time:120});expect(contact).toHaveBeenCalledOnce();
 expect(b.rotations.some(angle=>Math.abs(angle)>.01)).toBe(true);
 await vi.advanceTimersByTimeAsync(220);expect(scene.characterFrames.find(f=>f.square===from)).toMatchObject({bank:'turn',time:0});
 await vi.advanceTimersByTimeAsync(200);await expect(playing).resolves.toBe(true);
 scene.cancel();await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterFrames.find(f=>f.square===from)).toMatchObject({bank:rest.bank,time:rest.time,foot:rest.foot,pivot:rest.pivot,scale:rest.scale});
});

it.each(['cancel','reduced'] as const)('restores the king rest frame when a capture is stopped by %s', async stop => {
 const base={character:'king-frost',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...base,id:'turn',kind:'turn',from:'SE',to:'NW',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-target.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setPosition(fromFen('7k/8/8/3p4/4K3/8/8/7R w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const rest=scene.characterFrames.find(f=>f.square===28)!;
 const playing=scene.play({from:28,to:35,captures:[35]});await vi.advanceTimersByTimeAsync(300);
 if(stop==='cancel')scene.cancel();else scene.setReducedMotion(true);
 await expect(playing).resolves.toBe(false);await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterFrames.find(f=>f.square===28)).toMatchObject({bank:rest.bank,time:rest.time,foot:rest.foot,pivot:rest.pivot,scale:rest.scale});
});

it('exits the raised Stratus idle before a capture even if the turn end still loads', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267};
 const idle={...base,id:'idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-raised.png',timeMs:100},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'turn',kind:'turn',from:'SE',to:'NW',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-deferred.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);scene.setPosition(fromFen('7k/8/8/3p4/4K3/8/8/7R w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 scene.setSelected(28);await vi.advanceTimersByTimeAsync(176);expect(scene.characterFrames.find(f=>f.square===28)?.time).toBe(100);
 scene.setSelected(null);const playing=scene.play({from:28,to:35,captures:[35]});await vi.advanceTimersByTimeAsync(1050);
 expect(scene.characterExit).not.toBeNull();await vi.advanceTimersByTimeAsync(250);
 // The turn end streams: the capture holds the turn's first frame, never the plain figure.
 expect(scene.characterFrames.find(f=>f.square===28)).toMatchObject({bank:'turn',time:0});
 await vi.advanceTimersByTimeAsync(1500);await expect(playing).resolves.toBe(true);
});

it.each(['cancel','reduced'] as const)('a Flame capture restores rest on %s', async stop => {
 const idle={character:'king-flame',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,id:'idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0}]};
 const turn={...idle,id:'turn',kind:'turn',from:'SE',to:'NW',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-target.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['flame','frost']);scene.setPosition(fromFen('7k/8/8/3p4/4K3/8/8/7R w - - 0 1'));void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const rest=scene.characterFrames.find(f=>f.square===28)!;
 const playing=scene.play({from:28,to:35,captures:[35]});await vi.advanceTimersByTimeAsync(300);
 expect(scene.characterFrames.find(f=>f.square===28)).toMatchObject({bank:'turn',time:120});
 if(stop==='cancel')scene.cancel();else scene.setReducedMotion(true);await expect(playing).resolves.toBe(false);await vi.advanceTimersByTimeAsync(32);
 expect(scene.characterFrames.find(f=>f.square===28)).toMatchObject({bank:rest.bank,time:rest.time,foot:rest.foot,pivot:rest.pivot,scale:rest.scale});
});

it.each([
  ['white', 4, 12, false], ['black', 60, 52, false],
  ['white', 4, 12, true], ['black', 60, 52, true],
] as const)('rewinds a pending %s Stratus move and settles promises (skip %s)', async (_army, from, to, skip) => {
 const b=board(true);scene.setKings(['stratus','stratus']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const move={from,to,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 expect(scene.prepareUndo({from,to:from,captures:[]})).toBe(false);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 const rewinding=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);
 if(skip)scene.cancel();else await vi.advanceTimersByTimeAsync(1000);
 await expect(rewinding).resolves.toBe(!skip);expect(scene.animating).toBe(false);
 const shown=scene as unknown as {position:{board:ArrayLike<number>}};expect(shown.position.board[from]).not.toBe(0);expect(shown.position.board[to]).toBe(0);
});

it('ignores a delayed body load after Undo interrupts preparation', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-deferred.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(80);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(32);
 const deferred=b.images.find(image=>image.src.includes('runtime-deferred'));expect(deferred).toBeDefined();expect(scene.animating).toBe(true);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);await expect(rewind).resolves.toBe(true);
 deferred!.finish();await vi.advanceTimersByTimeAsync(1500);expect(scene.animating).toBe(false);expect(scene.playing).toBeNull();
});

it('cancels the rewind when a replacement position arrives', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);const next=fromFen('4k3/8/8/8/8/8/4K3/1N5R w - - 0 1');scene.setPosition(next);
 await expect(rewind).resolves.toBe(false);await vi.advanceTimersByTimeAsync(1000);expect(scene.animating).toBe(false);
 const shown=scene as unknown as {position:{board:ArrayLike<number>}};expect(shown.position.board[4]).toBe(0);expect(shown.position.board[12]).not.toBe(0);
});

it('cancels a prepared-body rewind when reduced motion turns on', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(80);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);scene.setReducedMotion(true);await expect(rewind).resolves.toBe(false);await vi.advanceTimersByTimeAsync(1000);expect(scene.animating).toBe(false);expect(scene.playing).toBeNull();
});

it('keeps the drawn Stratus ground and cloud continuous as a move reverses', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const source=scene.foot(4),move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 const before=scene.characterFrames.find(frame=>frame.square===4)!.foot,cloudBefore=b.clouds.at(-1)!;
 expect(cloudBefore).toBeGreaterThan(0);expect(cloudBefore).toBeLessThan(1);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(16);
 const after=scene.characterFrames.find(frame=>frame.square===4)!.foot,cloudAfter=b.clouds.at(-1)!;
 const distance=(p:{x:number;y:number})=>Math.hypot(p.x-source.x,p.y-source.y);
 expect(distance(after)).toBeLessThanOrEqual(distance(before));expect(cloudAfter).toBeGreaterThanOrEqual(cloudBefore);expect(cloudAfter-cloudBefore).toBeLessThan(.13);
 await vi.advanceTimersByTimeAsync(1000);await expect(rewind).resolves.toBe(true);expect(distance(scene.characterFrames.find(frame=>frame.square===4)!.foot)).toBeLessThan(.001);
});

it('cancels a fallback rewind promptly when reduced motion turns on', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);scene.setReducedMotion(true);await expect(rewind).resolves.toBe(false);expect(scene.animating).toBe(false);
});

it('starts a mid-travel rewind at the current ground instead of snapping home', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(80);
 const source=scene.foot(4),move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(300);
 const before=scene.characterFrames.find(frame=>frame.square===4)!.foot,distance=(p:{x:number;y:number})=>Math.hypot(p.x-source.x,p.y-source.y);expect(distance(before)).toBeGreaterThan(20);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(16);
 const after=scene.characterFrames.find(frame=>frame.square===4)!.foot;expect(distance(after)).toBeLessThanOrEqual(distance(before));expect(distance(after)).toBeGreaterThan(distance(before)*.5);
 await vi.advanceTimersByTimeAsync(1000);await expect(rewind).resolves.toBe(true);expect(distance(scene.characterFrames.find(frame=>frame.square===4)!.foot)).toBeLessThan(.001);
});

it('does not keep a completed rewind clock across a replacement position', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 let beforeReplace=0,afterIndex=0;const rewind=scene.rewindUndo().then(done=>{beforeReplace=b.clouds.at(-1)!;scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1'));afterIndex=b.clouds.length;return done;});
 await vi.advanceTimersByTimeAsync(1000);await expect(rewind).resolves.toBe(true);const replacement=b.clouds.slice(afterIndex);expect(beforeReplace).toBeGreaterThan(.9);expect(replacement.length).toBeGreaterThan(1);expect(replacement[0]).toBeLessThan(.1);expect(replacement.at(-1)).toBeGreaterThan(.9);
});

it('keeps a completed rewind clock when the same position is synchronized', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const position=(scene as unknown as {position:{board:ArrayLike<number>}}).position,move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);
 const rewind=scene.rewindUndo().then(done=>{scene.setPosition(position);return done;});
 await vi.advanceTimersByTimeAsync(1000);await expect(rewind).resolves.toBe(true);expect(b.clouds.at(-1)).toBeGreaterThan(.9);
});

it('clears a skipped rewind clock when the game is replaced', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const position=(scene as unknown as {position:{board:ArrayLike<number>}}).position,move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);scene.cancel();await expect(rewind).resolves.toBe(false);
 scene.setPosition(position);await vi.advanceTimersByTimeAsync(32);expect(b.clouds.at(-1)).toBeGreaterThan(0);
 scene.resetKingEffects();scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1'));await vi.advanceTimersByTimeAsync(32);expect(b.clouds.at(-1)).toBeLessThan(.1);
});

it('keeps a stationary king clock across an ordinary move after a skipped rewind', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const position=(scene as unknown as {position:{board:ArrayLike<number>}}).position,move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 expect(scene.prepareUndo(move)).toBe(true);await expect(playing).resolves.toBe(false);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(32);scene.cancel();await expect(rewind).resolves.toBe(false);
 scene.setPosition(position);await vi.advanceTimersByTimeAsync(32);const before=b.clouds.at(-1)!;
 const other=scene.play({from:1,to:18,captures:[]}).then(done=>{scene.setPosition(fromFen('4k3/8/8/8/8/2N5/8/4K2R w - - 0 1'));return done;});
 await vi.advanceTimersByTimeAsync(2000);await expect(other).resolves.toBe(true);expect(b.clouds.at(-1)).toBeGreaterThanOrEqual(before);
});

it('rewinds the last landed Stratus move from the drawn cloud and position', async () => {
 const base={character:'king-stratus',army:'white',canvasSize:[384,384],pivot:[192,345],bodyHeightPx:267,registrationHeightPx:267,boardScale:null};
 const idle={...base,id:'stratus-idle',kind:'idle',facing:'SE',durationMs:400,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-rest.png',timeMs:400}]};
 const turn={...base,id:'stratus-turn',kind:'turn',from:'SE',to:'N',durationMs:120,frames:[{url:'runtime-rest.png',timeMs:0},{url:'runtime-turn.png',timeMs:120}]};
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({schemaVersion:1,banks:[idle,turn]})})));
 const b=board(true,true);scene.setKings(['stratus','flame']);scene.setLively({kings:true});void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(1216);
 const pre=scene.position,move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(1600);await expect(playing).resolves.toBe(true);
 const post=fromFen('4k3/8/8/8/8/8/4K3/1N5R b - - 0 1');scene.setPosition(post);await vi.advanceTimersByTimeAsync(500);
 const before=b.clouds.at(-1)!,end=scene.foot(12),source=scene.foot(4);expect(before).toBeGreaterThan(0);
 expect(scene.prepareUndo(move,pre)).toBe(true);const rewind=scene.rewindUndo();await vi.advanceTimersByTimeAsync(16);
 const first=scene.characterFrames.find(frame=>frame.square===4)!.foot;expect(Math.hypot(first.x-end.x,first.y-end.y)).toBeLessThan(1);
 expect(Math.abs(b.clouds.at(-1)!-before)).toBeLessThan(.08);
 await vi.advanceTimersByTimeAsync(240);const middle=scene.characterFrames.find(frame=>frame.square===4)!.foot;
 expect(Math.hypot(middle.x-source.x,middle.y-source.y)).toBeLessThan(Math.hypot(end.x-source.x,end.y-source.y));
 await vi.advanceTimersByTimeAsync(1200);await expect(rewind).resolves.toBe(true);expect(scene.position).toBe(pre);
});

it('does not retain a landed move after a different position or with reduced motion', async () => {
 const b=board(true);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const pre=scene.position,move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(1000);await playing;
 const post=fromFen('4k3/8/8/8/8/8/4K3/1N5R b - - 0 1');scene.setPosition(post);scene.setReducedMotion(true);
 expect(scene.prepareUndo(move,pre)).toBe(false);scene.setReducedMotion(false);expect(scene.prepareUndo(move,pre)).toBe(false);
});

it('rejects a non-Stratus king and a different shown position', async () => {
 const b=board(true);scene.setKings(['frost','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const pre=scene.position,move={from:4,to:12,captures:[]},first=scene.play(move);await vi.advanceTimersByTimeAsync(160);
 expect(scene.prepareUndo(move,pre)).toBe(false);scene.cancel();await first;
 scene.setKings(['stratus','flame']);const playing=scene.play(move);await vi.advanceTimersByTimeAsync(1000);await playing;
 const post=fromFen('4k3/8/8/8/8/8/4K3/1N5R b - - 0 1');scene.setPosition(post);
 scene.setPosition(fromFen('4k3/8/8/8/8/8/8/1N2K2R w - - 0 1'));
 expect(scene.prepareUndo(move,pre)).toBe(false);
});

it('does not prepare a Stratus rewind when reduced motion is already on', async () => {
 const b=board(false);scene.setKings(['stratus','flame']);void scene.load();b.decodeBoard();await vi.advanceTimersByTimeAsync(48);
 const move={from:4,to:12,captures:[]},playing=scene.play(move);await vi.advanceTimersByTimeAsync(80);
 expect(scene.prepareUndo(move)).toBe(false);scene.cancel();await expect(playing).resolves.toBe(false);
});

it('a king falls for as long as his demise lasts, half as long at Fast, and at once with no animation', async () => {
  const art = board(true);
  void scene.load();
  art.decodeBoard();
  await vi.advanceTimersByTimeAsync(48);
  const sq = 4; // e1: his square
  scene.setFallen(sq, true, -1.5);
  expect(scene.falling).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(scene.falling).toBe(true);
  await vi.advanceTimersByTimeAsync(120);
  expect(scene.falling).toBe(false);
  scene.setFallen(sq, true, -1.5, 0.5);
  await vi.advanceTimersByTimeAsync(560);
  expect(scene.falling).toBe(false);
  scene.setFallen(sq, false, -1.5);
  expect(scene.falling).toBe(false);
});

// The new board's scene options (holdStills, lazySheets) and methods (arrive, setBoardArt). The old screens pass no option.
it.each([false, true])('holdStills %s: a figure keeps its still while its part is in transfer, and drops it when the part has no body', async hold => {
 stillsLoad = true; sceneOptions = { holdStills: hold }; let send = () => {};
 vi.stubGlobal('fetch', vi.fn((url: string) => String(url).endsWith('/index.json') ? Promise.resolve({ ok: true, json: async () => ({ schemaVersion: 2, effects: {}, parts: { 'knight:white': 'parts/knight.white.json' } }) })
  : new Promise(resolve => { send = () => resolve({ ok: true, json: async () => ({ banks: [] }) }); })));
 const b = board(true, true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
 const still = async () => { const from = b.draws.length; scene.redraw(); await vi.advanceTimersByTimeAsync(48); return b.draws.slice(from).some(src => src.endsWith('/ui/pieces/knight-w.webp')); };
 expect(scene.characterMemory.manifestReady).toBe(true);
 expect(await still()).toBe(hold);
 send(); await vi.advanceTimersByTimeAsync(16);
 expect(await still()).toBe(false);
});

it.each([false, true])('lazySheets %s: ready needs only the stone and the rest stills, and a sheet error does not reject it', async lazy => {
 stillsLoad = true; sheetsPending = true; sceneOptions = { lazySheets: lazy };
 vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
 const b = board(true, true), ready = vi.fn(), failed = vi.fn(); void scene.load().then(ready, failed); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
 expect(ready).toHaveBeenCalledTimes(lazy ? 1 : 0);
 expect(b.draws.some(src => src.endsWith('/ui/pieces/knight-w.webp'))).toBe(lazy);
 const sheets = b.images.filter(image => isSheet(image.src)), knight = sheets.find(image => image.src.endsWith('/knight/knight.webp'))!;
 knight.finish(true); for (const sheet of sheets) if (sheet !== knight) sheet.finish();
 await vi.advanceTimersByTimeAsync(48);
 expect(failed).toHaveBeenCalledTimes(lazy ? 0 : 1); expect(ready).toHaveBeenCalledTimes(lazy ? 1 : 0);
});

it('never caches a legacy sheet that has not loaded: the figure draws from its sheet once it loads', async () => {
 sheetsPending = true; sceneOptions = { lazySheets: true };
 vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
 const b = board(true, true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
 expect(scene.frames).toBeGreaterThan(0);
 const knight = b.images.find(image => image.src.endsWith('/knight/knight.webp'))!;
 expect(b.draws).not.toContain(knight.src);
 knight.finish(); await vi.advanceTimersByTimeAsync(48);
 expect(b.draws).toContain(knight.src);
});

it('lazySheets: a moving figure whose sheet has not loaded slides its still along the move (M17)', async () => {
 stillsLoad = true; sheetsPending = true; sceneOptions = { lazySheets: true };
 vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ schemaVersion: 1, banks: [] }) })));
 const b = board(true, true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
 // A figure at rest (the Knight on b1) also draws its still in a new frame after the package index loads, not a blank.
 const rest = b.draws.length; scene.redraw(); await vi.advanceTimersByTimeAsync(48);
 expect(b.draws.slice(rest).some(src => src.endsWith('/ui/pieces/knight-w.webp'))).toBe(true);
 const from = b.drawArgs.length, playing = scene.play({ from: 7, to: 31, captures: [] });
 await vi.advanceTimersByTimeAsync(3000); await expect(playing).resolves.toBe(true);
 const feet = new Set(b.drawArgs.slice(from).filter(d => d.src.endsWith('/ui/pieces/rook-w.webp')).map(d => d.at[1]));
 expect(feet.size).toBeGreaterThan(3);
});

it('arrive(): a listed figure fades in and rises into place after its delay; reduced motion ends it', async () => {
 stillsLoad = true;
 vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
 const b = board(true, true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
 const knight = () => b.drawArgs.filter(d => d.src.endsWith('/ui/pieces/knight-w.webp')).at(-1)!, rest = knight().at[1];
 scene.arrive(new Map([[1, 100]]), 200, 24); await vi.advanceTimersByTimeAsync(150);
 expect(knight().alpha).toBeGreaterThan(0); expect(knight().alpha).toBeLessThan(1); expect(knight().at[1]).toBeGreaterThan(rest);
 await vi.advanceTimersByTimeAsync(300);
 expect(knight().alpha).toBe(1); expect(knight().at[1]).toBe(rest);
 scene.setReducedMotion(true); scene.arrive(new Map([[1, 0]])); await vi.advanceTimersByTimeAsync(48);
 expect(knight().alpha).toBe(1); expect(knight().at[1]).toBe(rest);
});

it('setBoardArt() draws the new board art; a decode failure keeps the old art and rejects', async () => {
 const b = board(true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(32);
 await scene.setBoardArt('/interface/stone-refined-light.webp');
 let from = b.draws.length; await vi.advanceTimersByTimeAsync(32);
 expect(b.draws.slice(from)).toContain('/interface/stone-refined-light.webp');
 expect(b.draws.slice(from).some(src => src.includes('stone-board'))).toBe(false);
 await expect(scene.setBoardArt('/interface/decode-fails.webp')).rejects.toThrow('decode');
 from = b.draws.length; scene.redraw(); await vi.advanceTimersByTimeAsync(32);
 expect(b.draws.slice(from)).toContain('/interface/stone-refined-light.webp');
});

it.each([1, .5])('opt-in action clock uses 900 ms times speed %s and keeps the default clock', async speed => {
  const b=board(true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
  let done=false; const m={from:1,to:18,captures:[]};
  const playing=scene.play(m,{speed,targetMs:900}).then(()=>{done=true;});
  await vi.advanceTimersByTimeAsync(900*speed-20);expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(40);await playing;expect(done).toBe(true);
  done=false;const legacy=scene.play(m,{speed}).then(()=>{done=true;});
  await vi.advanceTimersByTimeAsync(900*speed+20);expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);await legacy;
});

it.each([undefined, false, true])('ends a swap at arrival only with the named option: %s', async finishSwapOnArrival => {
  const b = board(true); void scene.load(); b.decodeBoard(); await vi.advanceTimersByTimeAsync(48);
  const done = vi.fn();
  void scene.play({ from: 1, to: 7, captures: [], swap: true }, { targetMs: 900, finishSwapOnArrival }).then(done);
  await vi.advanceTimersByTimeAsync(700);
  expect(done).toHaveBeenCalledTimes(finishSwapOnArrival ? 1 : 0);
  await vi.advanceTimersByTimeAsync(400);
  expect(done).toHaveBeenCalledOnce();
});

it('leaves no idle timer behind a board that went', async () => {
  const b = board(true); void scene.load(); b.decodeBoard(); scene.setLively({ ambient: true, idle: true });
  await vi.advanceTimersByTimeAsync(2000);
  const timers = vi.spyOn(globalThis, 'setTimeout');
  for (let i = 0; i < 400 && ![33, 250].includes(timers.mock.lastCall?.[1] ?? 0); i++) await vi.advanceTimersByTimeAsync(1);
  expect([33, 250]).toContain(timers.mock.lastCall?.[1]);   // it waits between two ambient frames
  timers.mockRestore();
  scene.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
