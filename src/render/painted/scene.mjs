// The painted board scene: art, poses, capture animations and effects drawn on one canvas.
// Shared by the board trial (prototype.mjs) and the game's painted look (src/render/PaintedView.ts).
// Rules helpers are passed in, so the scene never bundles its own copy of the engine.
import { idleSchedule } from './idle-schedule.mjs';
import { clamp } from './painted-mesh.mjs';
import {connected,createCharacterRuntime,prefetchCharacterIndex,facingOf,anchorAt,bankPointToWorld,bankScale,figureHeight,measuredScale,walkStride} from './character-runtime.mjs';
import {PIECE_STILLS} from './piece-stills.mjs';
import {strikeReach,strikeStance,crushPose,impalePose,thrownPose,bitePose,slashLine,drawCut,drawSlashArc,drawCrush,drawBurst,drawDust,drawChips,drawBitten,drawBiteHit} from './fx-melee.mjs';
import * as archer from './wrist-bow/aiming.mjs';
import * as pawn from './lance/aiming.mjs';
import * as ogre from './ogre/motion.mjs';
import * as knight from './knight/motion.mjs';
import * as bishop from './bishop/motion.mjs';
import * as rook from './rook/motion.mjs';
import * as guard from './guard/motion.mjs';
import * as court from './court-motion.mjs';
import {chargeAt,CHARGE_CONTACT} from './board/motion.mjs';
import {SWAP as SWAP_BELLS,swapBellsAt,swapArtReady,drawSwapFloor,drawSwapBells} from './swap-bells.mjs';
import {BLOW,KING_BLOW,STRAIGHT_REACH,blows,kingActionMs,tiltAt,footAt,stopPoint} from './blows.mjs';
import {GAITS,GAIT_OF,idleAt,paintedPace,paintedTravel} from './gait.mjs';
import {createKingEffects,phaseOffset} from './king-effects.mjs';
import {createQueenThorns} from './fx-queen.mjs';
import {DEMISE,IMPACT,SWAP,FALLEN_FILES,fallPose,effectsLeft,drawFall,drawLying,selfRemovalAt,createDemise} from './fx-fallen.mjs';
const SELF_FALL=-1.45;
import {KING_FILES} from './king-sheets.mjs';
import {DEATHS,THEMED,drawDeath,kingBodyBounds} from './king-captures.mjs';
import * as pawnIdle from './idle.mjs';
import {CLIPS,frameAt,drawFrame as drawClipFrame,inCell} from './clips.mjs';
import {afterBoard,boardReady} from './after-board.mjs';
import {loadWindArt} from './wind-art.mjs';
import {loadRiftArt} from './fx-kings.mjs';
import {SHADE,shadowField,shadowWeights,fxFade,poolShape,poolAlpha,glidePool} from './contact-shadow.mjs';
import {SHOT,RANGED,rangedPlan,heldClock,rangedFrame,drawDissolve,drawFlash,struckAt} from './fx-ranged.mjs';
import {hitFlash} from './fx-shot.mjs';
export const SIZE=960, PAD=32, TILE=112;
/** The floor round the board, by default: the trial, the trailer and the plugin page draw it. */
export const FLOOR='#e6e1cf';
/** The floor that createScene draws: FLOOR when the caller names none (the plugin page and the trial), else the caller's colour or null. */
export const floorOf=floor=>floor===undefined?FLOOR:floor;
/**
 * Clears the whole canvas (board units, the headroom above the board included) and fills it with `floor`.
 * A floor of null only clears it, so the page under the canvas shows round the board (the game's parchment floor).
 */
export function paintFloor(ctx,floor,headroom){
 ctx.clearRect(0,-headroom,SIZE,SIZE+headroom);
 if(floor){ctx.fillStyle=floor;ctx.fillRect(0,-headroom,SIZE,SIZE+headroom);}
}
// One literal URL per image: bundlers resolve and copy each file (a template string would not).
const ART_FILES={beast:new URL('../../../docs/2d-first-pieces/beast/beast.webp',import.meta.url).href,queen:new URL('../../../docs/2d-first-pieces/queen/queen.webp',import.meta.url).href,paladin:new URL('../../../docs/2d-first-pieces/paladin/paladin.webp',import.meta.url).href,maester:new URL('../../../docs/2d-first-pieces/maester/maester.webp',import.meta.url).href,pawn:new URL('../../../docs/2d-first-pieces/lance/pawn.webp',import.meta.url).href,archer:new URL('../../../docs/2d-first-pieces/wrist-bow/archer.webp',import.meta.url).href,ogre:new URL('../../../docs/2d-first-pieces/ogre/ogre.webp',import.meta.url).href,knight:new URL('../../../docs/2d-first-pieces/knight/knight.webp',import.meta.url).href,bishop:new URL('../../../docs/2d-first-pieces/bishop/bishop.webp',import.meta.url).href,rook:new URL('../../../docs/2d-first-pieces/rook/rook.webp',import.meta.url).href,guard:new URL('../../../docs/2d-first-pieces/guard/guard.webp',import.meta.url).href};
// One sheet per king design (king-sheets.mjs); a side draws the king it plays (setKings).
// Painted stone board inspired by the original King Down board's capital (board-art/README.md).
const BOARD_ART=new URL('../../../docs/2d-first-pieces/board-art/stone-board.webp',import.meta.url).href;
/**
 * pieces: {P,N,B,R,Q,K,S,L,M,G,A,O,typeOf,colorOf,sqName,LETTERS?} from the rules engine.
 * closeup: optional {panel,title,ctx} for steep Archer shots; without it the Archer shoots on the board.
 * onStatus: narration hook for contact moments.
 * headroom: extra canvas pixels above the board for tall back-rank figures (canvas height = SIZE+headroom).
 * setDecorate(fn): fn(ctx, scene, 'under') draws markers below the figures; fn(ctx, scene, 'over', row) is called
 * for each screen row 0–7 (top to bottom), after that row's figures and before the rows in front.
 * kings: [white, black] king designs (court.KING_DESIGNS); the trial and the trailer keep the Frost King.
 * floor: the colour round the board (floorOf: FLOOR when none is named; paintFloor); null leaves the canvas clear there.
 */
export function createScene({canvas,pieces,closeup=null,onStatus=()=>{},headroom=0,kings:initialKings=['frost','frost'],floor:floorOption,characterRuntime=false,holdStills=false,lazySheets=false,initialBoardArt,progressiveArt=false,onArtError,daylight}) {
 const floor=floorOf(floorOption);
 const {P,N,B,R,Q,K,S,L,M,G,A,O,typeOf,colorOf,sqName}=pieces;
 const ctx=canvas.getContext('2d');
 let pausedTime=null,clockOffset=0,contactFrame=null,contactTimer=null,lastPoses;
 const sceneTime=(real=performance.now())=>pausedTime??real-clockOffset;
 function pause(){pausedTime??=contactFrame??sceneTime();}
 function resume(){
  if(pausedTime==null)return;
  clockOffset=performance.now()-pausedTime;pausedTime=null;wake();
 }
 function endContactHold(){
  if(contactTimer==null)return;
  clearTimeout(contactTimer);contactTimer=null;resume();
 }

 const CHAIN_STEP=560, SPIN={duration:1400,travel:[250,780],contact:780,release:1150};
 let bodyRuntime=null, bodyWarm=!characterRuntime, startBodyRuntime=null;
 if(characterRuntime)prefetchCharacterIndex();
 // lazySheets: the legacy sheets and the art behind afterBoard start after the first frame (firstFrameLoads), so the
 // stone and the stills have the whole link. The wind and rift sheets load with the scene, or behind that gate.
 const late=lazySheets&&characterRuntime;let firstFrameLoads=null;
 const moduleArt=()=>{loadWindArt();loadRiftArt();};if(late)afterBoard(moduleArt);else moduleArt();
 const onPageShow=event=>{if(event.persisted)startBodyRuntime?.();};
 // These idles move the whole figure, so a quiet move, a deselect or another selection leaves them along the painted frames.
 const LARGE_IDLE=new Set(['king-stratus','king-mud','rook']);
 const characterOf=value=>typeOf(value)===K?`king-${kings[colorOf(value)]}`:ART[typeOf(value)];
 const armyOf=value=>colorOf(value)?'black':'white';
 function warmBodies(){if(!bodyRuntime)return Promise.resolve();return Promise.all([...new Set(position.board)].filter(Boolean).map(value=>bodyRuntime.warm(characterOf(value),armyOf(value))));}
 const ART={[K]:'king',[S]:'beast',[Q]:'queen',[L]:'paladin',[M]:'maester',[P]:'pawn',[A]:'archer',[O]:'ogre',[N]:'knight',[B]:'bishop',[R]:'rook',[G]:'guard'};
 // CORS images (crossOrigin 'anonymous'): a canvas may read them when the art comes from another origin (the plugin page).
 const corsImage=()=>Object.assign(new Image(),{crossOrigin:'anonymous'});
 // lazySheets (the new page, same origin): the stills and the board art load in the mode of the page's own pictures, so each file loads once.
 const pageImage=()=>lazySheets?new Image():corsImage();
 const imageReady=image=>image?.complete&&image.naturalWidth>0;
 function loadImage(image,url){
  return new Promise((resolve,reject)=>{
   image.onload=async()=>{try{if(progressiveArt)await image.decode?.();resolve(image);}catch(error){reject(error);}};
   image.onerror=reject;image.src=url;
  });
 }
 const art={};
 // King sheets load on demand: the two in play before the scene is ready, others when a side picks them.
 const kingArt={}, drawnKings=[null,null];
 let kings=[...initialKings];
 function kingImage(design){
  let entry=kingArt[design];
  if(!entry){
   entry=kingArt[design]={image:null,loaded:loadImage(corsImage(),KING_FILES[design]).then(image=>{entry.image=image;afterBoard(()=>lyingArt(design));}).finally(()=>wake(false))};
  }
  return entry;
 }
 // His painted lying figure (fx-fallen.mjs), or null until it has loaded. Each king in play loads his own after his sheet.
 const lyingArts={};
 function lyingArt(design){
  let image=lyingArts[design];
  if(!image){image=lyingArts[design]=corsImage();image.onload=()=>wake();image.src=FALLEN_FILES[design];demise.prepare();}
  return image.naturalWidth?image:null;
 }
 // A figure at rest draws its runtime rest frame (a still picture, piece-stills.mjs) until the runtime has that frame:
 // the same pivot and size, so the change to the animated art does not show.
 const stillArt={},publicUrl=path=>new URL(path,import.meta.url).href;
 function stillImage(value){
  const character=characterOf(value),army=armyOf(value),meta=characterRuntime?PIECE_STILLS[character]?.[army]:null;if(!meta)return null;
  const key=`${character}:${army}`;let entry=stillArt[key];
  if(!entry){
   const image=pageImage();
   entry=stillArt[key]={body:null,done:false,loaded:loadImage(image,publicUrl(`/ui/pieces/${character}-${army[0]}.webp`)).then(()=>{
    entry.body={image,pivot:meta.pivot,size:meta.size,scale:bankScale({character,boardScale:meta.boardScale,registrationHeightPx:meta.registrationHeightPx}),unitHeight:meta.registrationHeightPx,footprint:meta.footprint};
   },()=>{if(!disposed)onArtError?.(image.src);}).finally(()=>{entry.done=true;wake(false);})};
  }
  return entry;
 }
 // Progressive play keeps the intended still at rest. Other views use the legacy pose when the package lacks a body.
 // holdStills keeps the still while a part is in transfer.
 const stillBody=value=>!progressiveArt&&(holdStills?bodyRuntime&&!bodyRuntime.has(characterOf(value),armyOf(value))&&bodyRuntime.lacks(characterOf(value),armyOf(value)):bodyRuntime?.stats.manifestReady&&!bodyRuntime.has(characterOf(value),armyOf(value)))?null:stillImage(value)?.body??null;
 const sheetless=value=>!imageReady(typeOf(value)===K?kingArt[kings[colorOf(value)]]?.image:art[typeOf(value)]);
 function canIdle(value,clip=false){
  if(!progressiveArt||!ART[typeOf(value)])return true;
  const still=stillImage(value);
  return still?!!still.body:!!clip||!sheetless(value);
 }
 // The loads still pending for the figures on the board, or null when none is.
 const warmStills=()=>{const waits=[...new Set(position.board)].filter(Boolean).map(stillImage).filter(entry=>entry&&!entry.done).map(entry=>entry.loaded);return waits.length?Promise.all(waits):null;};
 let boardArt=initialBoardArt?pageImage():corsImage();
 // Clips load after the first frame with motion on, or when a selection needs one. They never gate readiness.
 // Choose the clip at selection time, so a late sheet never starts a clip in the middle of a selection.
 const CLIP_OF={[N]:'knight',[R]:'rook'},clipArt=Object.fromEntries(Object.keys(CLIPS).map(name=>[name,corsImage()]));
 const clipReady=name=>imageReady(clipArt[name]);
 function loadClips(name=null){
  if(disposed||reducedMotion||!frames||!connected())return;
  if(characterRuntime&&!bodyWarm)return;
  for(const key of name?[name]:Object.keys(clipArt))if(!clipArt[key].src&&(!characterRuntime||[...position.board].some(value=>value&&CLIP_OF[typeOf(value)]===key&&!bodyRuntime.has(characterOf(value),armyOf(value)))))clipArt[key].src=CLIPS[key].file;
 }
 const specs={ [P]:{anchor:{x:330,y:870},hit:{x:327,y:556},pivot:{x:430,y:521},scale:.1128,min:pawn.MIN_ANGLE,max:pawn.MAX_ANGLE}, [A]:{anchor:{x:382,y:1066},hit:{x:344,y:424},scale:.1166,min:archer.MIN_ANGLE,max:archer.MAX_ANGLE} };
specs[O]={anchor:ogre.ANCHOR,hit:ogre.HIT,scale:.1322};
specs[N]={anchor:knight.ANCHOR,hit:knight.HIT,scale:.144};
const newMotions={ [B]:bishop,[R]:rook,[G]:guard };
// These scales follow HEIGHT in character-runtime.mjs: the hit points, the effects and the old sprites use them.
for(const [type,scale] of [[B,.1425],[R,.155],[G,.125]])specs[type]={anchor:newMotions[type].ANCHOR,hit:newMotions[type].HIT,scale};
const courtNames={[Q]:'queen',[L]:'paladin',[M]:'maester',[K]:'king',[S]:'beast'};
for(const [type,name] of Object.entries(courtNames)){
 specs[type]={anchor:court.ANCHOR,hit:court.HIT,scale:court.figures[name].scale};
 newMotions[type]={DURATION:court.figures[name].duration,actionAt:court.actionAt};
}
 const FALLBACK={anchor:{x:576,y:1018},hit:{x:576,y:640},scale:.1};
 // A Workshop design's figure for a lab type (the game's slot T, ticket 17): [white, black] images, drawable once loaded.
 const figures={},figureOf=value=>{const image=figures[typeOf(value)]?.[colorOf(value)];return imageReady(image)?image:null;};
 // Lab pieces without painted art: a token that slides in, no body motion.
 for(let type=1;type<16;type++){if(!specs[type])specs[type]=FALLBACK;newMotions[type]??={DURATION:900,actionAt:()=>0};}
 const idle=new Map(), work=new Map();
 let position={board:new Uint8Array(64)}, selected=null, movePrefetchKey='', lifted=null, liftTell=true, aimSquare=null, animation=null, landed=null, aimAngle=0, aimFacing=1;
 let fallen=null, frozen, res=1, frame=0, previousTime=0, ready=false, disposed=false, flipped=false, coords=true, coordSize=13, coordInset=14, labels=false, reducedMotion=false, decorate=null;
 let effectTime=0,bodyFrames=[],effectFrames=[],idleReady=false,lastSelectedBody=null,pendingIdle=null,idleOut=null,selectionGeneration=0;
 const smokeStreams=new Map();let smokeTime=0;
 // Opt-in liveliness (setLively): quiet-move gaits, the selected figure's idle, the board's frame and light,
 // and each king's own idle effect (king-effects.mjs). All off by default, so the trial and the trailer draw exactly as before.
 const idleClocks=idleSchedule();let ambientIdles=new Map();
 const lively={ambient:false,moves:false,idle:false,atmosphere:false,kings:false,captures:false,pawns:false};
 const kingFx=createKingEffects({sheet:design=>kingArt[design]?.image??null,onLoad:()=>wake()}),queenThorns=createQueenThorns({onLoad:()=>wake()}),demise=createDemise({onLoad:()=>wake()});
 // Square → when a king's effect started there (what stands on his square grows back after a move).
 // drawnBefore: how many kings' effects the frame before drew (none: they all start together now).
 let kingSince=new Map(),nextSince=new Map(),frames=0,fxDrawn=[],drawnBefore=0,pawnsAtRest=0,pawnsActing=0;
 let arrival=null, clipShown=null, selectedClip=null, selectedAt=null, idleTimer=0, framePattern=null, awakeUntil=0, passiveUntil=0;
 const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
 const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
 const cell=s=>({col:flipped?7-(s&7):s&7,row:flipped?s>>3:7-(s>>3)});
 const foot=s=>{const c=cell(s);return {x:PAD+(c.col+.5)*TILE,y:PAD+(c.row+.5)*TILE+40};};
 const sideFacing=value=>colorOf(value)?-1:1;
 // A victim thrown up keeps its pool on the floor (pose.ground). (Atmosphere off, its old oval rises with it
 // as it always did: the trial and the trailer draw as before.)
 const onFloor=point=>lively.atmosphere?{ground:point}:{};
 const poseFor=(value,square)=>({foot:foot(square),scale:specs[typeOf(value)].scale,facing:sideFacing(value),angle:0});
 function drawLetter(out,value,x,y,radius){
  const dark=colorOf(value),scale=radius/260;
  out.save();out.translate(x,y);out.scale(scale,scale);
  out.fillStyle=dark?'#34383a':'#efe9d8';out.strokeStyle=dark?'#c9cdc8':'#4b4a3c';out.lineWidth=24;out.beginPath();out.arc(0,0,260,0,Math.PI*2);out.fill();out.stroke();
  out.fillStyle=out.strokeStyle;out.font='bold 300px Georgia,serif';out.textAlign='center';out.textBaseline='middle';out.fillText(pieces.LETTERS?.[typeOf(value)]??'?',0,12);
  out.restore();
 }
 const drawToken=(out,value,x,y)=>drawLetter(out,value,x,y,40);
 // Pieces without painted art (lab pieces) draw as a lettered token, or as the figure that setFigure gives their type.
 function token(value) {
  const fig=figureOf(value),key=`token:${value}${fig?`:${fig.src}`:''}`;let canvas=idle.get(key);if(canvas)return canvas;
  canvas=document.createElement('canvas');canvas.width=canvas.height=1152;const c=canvas.getContext('2d'),dark=colorOf(value);
  if(fig){const h=1000,w=h*fig.naturalWidth/fig.naturalHeight;c.drawImage(fig,576-w/2,1018-h,w,h);
   // Black's figure no lighter than a mean of 70 a channel, so it reads as dark as the black pieces beside it.
   if(dark){const sample=document.createElement('canvas');sample.width=sample.height=64;
    const sc=sample.getContext('2d');sc.imageSmoothingQuality='high';sc.drawImage(canvas,0,0,64,64);
    const d=sc.getImageData(0,0,64,64).data;let sum=0,n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>200){sum+=d[i]+d[i+1]+d[i+2];n++;}
    const k=210*n/sum;if(k<1){c.save();c.globalCompositeOperation='source-atop';c.globalAlpha=1-k;c.fillStyle='#000';c.fillRect(0,0,1152,1152);c.restore();}}
   idle.set(key,canvas);return canvas;}
  drawLetter(c,value,576,700,260);
  idle.set(key,canvas);return canvas;
 }
 function world(point,pose,type) { const a=specs[type].anchor; return {x:pose.foot.x+(point.x-a.x)*pose.scale*pose.facing,y:pose.foot.y+(point.y-a.y)*pose.scale}; }
function local(point,pose,type) { const a=specs[type].anchor; return {x:a.x+(point.x-pose.foot.x)/pose.scale/pose.facing,y:a.y+(point.y-pose.foot.y)/pose.scale}; }
function tip(type,side,angle,extension=0) { return type===A?archer.muzzle(angle,side):pawn.tipAt(angle,side,extension); }
function aimed(value,pose,target) {
 const type=typeOf(value), side=colorOf(value), spec=specs[type];
 pose={...pose,facing:Math.abs(target.x-pose.foot.x)>1?Math.sign(target.x-pose.foot.x):pose.facing};
 if(type!==P&&type!==A)return pose;
 const p=local(target,pose,type), pivot=type===A?{x:archer.pivot(side).x,y:archer.pivot(side).y+archer.FIGURE_Y}:spec.pivot;
 const zero=tip(type,side,0), dx=p.x-pivot.x,dy=p.y-pivot.y;
 const raw=Math.atan2(dy,dx)-Math.asin(clamp((zero.y-pivot.y)/Math.max(1,Math.hypot(dx,dy)),-1,1));
 return {...pose,angle:clamp(raw,spec.min,spec.max),outside:raw<spec.min-.01||raw>spec.max+.01};
}
// sheet: a king's sheet drawn in place of his own (an effect's: the Shadow King without his smoke).
// rest: a resting pawn's action (lance/idle.mjs), drawn from his still sprite.
function sprite(value,angle=0,extension=0,sheet=null,rest=null) {
 const type=typeOf(value),side=colorOf(value),design=type===K?kings[side]:null,key=spriteKey(value,sheet);
 if(!ART[type])return token(value);
 const image=design?sheet??kingImage(design).image:art[type];
 if(!sheet&&!imageReady(image))return blank; // The alternate sheet is a canvas made by the king effect.
 if(design)drawnKings[side]=design;
 const staticPose=Math.abs(angle)<.00001&&Math.abs(extension)<.0001;
 if(rest&&staticPose&&type===P){
  const still=sprite(value);let canvas=work.get('pawn-rest');
  if(!canvas){canvas=document.createElement('canvas');canvas.width=canvas.height=1152;work.set('pawn-rest',canvas);}
  pawnIdle.drawIdle(canvas,still,rest);return canvas;
 }
 let canvas=staticPose?idle.get(key):work.get(type);
 if(canvas&&staticPose)return canvas;
 if(!canvas){canvas=document.createElement('canvas');canvas.width=1152;canvas.height=1152;(staticPose?idle:work).set(staticPose?key:type,canvas);}
 if(type===L&&angle)court.drawPaladinSwing(canvas,art[type],side,angle);else if(type===S&&angle)court.drawBeastBite(canvas,art[type],side,angle);else if(type===B&&angle)bishop.drawSlash(canvas,art[type],side,angle);else if(design)court.drawCourt(canvas,image,`king-${design}`,side,extension);else if(courtNames[type])court.drawCourt(canvas,art[type],courtNames[type],side,extension);else if(type===A)archer.drawArcher(canvas,art[type],side,angle);else if(type===O)ogre.drawOgre(canvas,art[type],side,extension);else if(type===N)knight.drawKnight(canvas,art[type],side,extension);else if(type===B)bishop.drawBishop(canvas,art[type],side,extension);else if(type===R&&angle)rook.drawRookPound(canvas,art[type],side,angle);else if(type===R)rook.drawRook(canvas,art[type],side,extension);else if(type===G)guard.drawGuard(canvas,art[type],side,extension);else pawn.drawPawn(canvas,art[type],side,angle,extension);
 return canvas;
}
// Covers the headroom too, so an effect never crops a back-rank figure's head. Sized by setResolution().
// Drawn for a king whose sheet is still loading: nothing, and nothing cached.
const blank=document.createElement('canvas');blank.width=blank.height=1;
const fxCanvas=document.createElement('canvas');fxCanvas.width=SIZE;fxCanvas.height=SIZE+headroom;let fallCanvas=null;
// fx: {cut} splits along a slash; {frost, shatter} ices the figure then breaks it into wedges;
// {ranged} is a ranged capture's victim (fx-ranged.mjs).
// shadow: false when its pool is already on the floor (render() draws them all before any figure, those
// of figures with an effect too, fading as the effect takes them: fxFade).
function drawPiece(out,value,pose,opacity=1,extension=0,fx=null,shadow=true) {
 if(opacity<=0)return;
 if(fx?.death){
  // A king's capture (king-captures.mjs): the victim is drawn into the effect layer as the death needs.
  const c=fxCanvas.getContext('2d'),h=fx.death.hit;
  drawDeath(out,{...fx.death,size:SIZE,headroom,
   clear(){c.setTransform(res,0,0,res,0,headroom*res);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.clearRect(0,-headroom,SIZE,SIZE+headroom);return c;},
   // dx, dy: moved; q: scaled about its middle; spin: turned about its middle (radians, clockwise on screen).
   draw(g,{dx=0,dy=0,q=1,wobble=0,spin=0}={}){
    const fx=(pose.foot.x-h.x)*q,fy=(pose.foot.y-h.y)*q,c=Math.cos(spin),sn=Math.sin(spin);
    drawPiece(g,value,{...pose,foot:{x:h.x+dx+wobble+fx*c-fy*sn,y:h.y+dy+fx*sn+fy*c},sx:(pose.sx??1)*q,sy:(pose.sy??1)*q,rotation:(pose.rotation??0)+spin*pose.facing,shadow:.001},1,extension,null,false);
   },
   layer(clip){out.save();out.globalAlpha=opacity;if(clip!==Infinity){out.beginPath();out.rect(0,-headroom,SIZE,clip+headroom);out.clip();}if(res===1)out.drawImage(fxCanvas,0,-headroom);else out.drawImage(fxCanvas,0,-headroom,SIZE,SIZE+headroom);out.restore();},
  });
  return;
 }
 if(fx?.ranged){
  // A ranged capture's victim (fx-ranged.mjs): only its lit frames go through the effect layer.
  if(fx.ranged.kind==='shot'&&!fx.ranged.flash)return drawPiece(out,value,pose,opacity,extension,null,false);
  const c=fxCanvas.getContext('2d'),d={...fx.ranged,box:victimBox(pose,typeOf(value)),
   clear(){c.setTransform(res,0,0,res,0,headroom*res);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.clearRect(0,-headroom,SIZE,SIZE+headroom);return c;},
   draw(g,{dx=0}={}){drawPiece(g,value,{...pose,foot:{x:pose.foot.x+dx,y:pose.foot.y}},1,extension,null,false);},
   layer(x,y,w,h){out.save();out.globalAlpha=opacity;out.drawImage(fxCanvas,x*res,(y+headroom)*res,w*res,h*res,x,y,w,h);out.restore();}};
  (fx.ranged.kind==='ray'?drawDissolve:drawFlash)(d);
  return;
 }
 if(pose.lying){out.save();out.globalAlpha=opacity;drawLying(out,pose.lying,{foot:pose.ground??pose.foot,dir:Math.sign(pose.facing*pose.rotation)||1,side:colorOf(value)});out.restore();return;}
 if(pose.fall){
  // A king going down (fx-fallen.mjs): upright into the effect layer, with what moves with his figure, then in strips.
  const c=fxCanvas.getContext('2d'),up={...pose,rotation:0,fall:null};
  c.setTransform(res,0,0,res,0,headroom*res);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.clearRect(0,-headroom,SIZE,SIZE+headroom);
  drawPiece(c,value,up,1,extension,null,false);pose.fall.overlay?.(c,up);
  const strips={foot:pose.foot,facing:pose.facing,rotation:pose.fall.rotation,ms:pose.fall.ms,unit:res,offsetY:headroom};
  // (A fading figure is laid out whole first, so the strips' small overlaps do not show as bands.)
  if(opacity<1){
   fallCanvas??=document.createElement('canvas');if(fallCanvas.width!==fxCanvas.width||fallCanvas.height!==fxCanvas.height){fallCanvas.width=fxCanvas.width;fallCanvas.height=fxCanvas.height;}
   const g=fallCanvas.getContext('2d');g.setTransform(res,0,0,res,0,headroom*res);g.clearRect(0,-headroom,SIZE,SIZE+headroom);drawFall(g,fxCanvas,strips);
   out.save();out.globalAlpha=opacity;out.drawImage(fallCanvas,0,-headroom,SIZE,SIZE+headroom);out.restore();
  }else{out.save();drawFall(out,fxCanvas,strips);out.restore();}
  return;
 }
 if(fx&&(fx.frost||fx.shatter)){
  const c=fxCanvas.getContext('2d');c.setTransform(res,0,0,res,0,headroom*res);c.clearRect(0,-headroom,SIZE,SIZE+headroom);drawPiece(c,value,pose,1,extension,null,false);
  c.globalCompositeOperation='source-atop';
  if(fx.frost){c.fillStyle=`rgba(196,230,255,${.72*fx.frost})`;c.fillRect(0,-headroom,SIZE,SIZE+headroom);}
  c.globalCompositeOperation='source-over';
  const layer=()=>res===1?out.drawImage(fxCanvas,0,-headroom):out.drawImage(fxCanvas,0,-headroom,SIZE,SIZE+headroom);
  if(!fx.shatter){out.save();out.globalAlpha=opacity;layer();out.restore();return;}
  const {point,t}=fx.shatter,k=ease(t),n=9;
  for(let i=0;i<n;i++){
   const a0=i/n*Math.PI*2+.3,a1=(i+1)/n*Math.PI*2+.3,mid=(a0+a1)/2,far=400;
   out.save();out.globalAlpha=opacity*(1-t);
   out.translate(Math.cos(mid)*48*k,Math.sin(mid)*34*k+70*t*t);
   out.translate(point.x,point.y);out.rotate((i%2?1:-1)*.7*k);out.translate(-point.x,-point.y);
   out.beginPath();out.moveTo(point.x,point.y);out.lineTo(point.x+Math.cos(a0)*far,point.y+Math.sin(a0)*far);out.lineTo(point.x+Math.cos(a1)*far,point.y+Math.sin(a1)*far);out.closePath();out.clip();
   layer();out.restore();
  }
  return;
 }
 // A blade's cut (fx-melee.mjs): two halves of the figure.
 if(fx?.cut){drawCut(out,fx.cut,()=>drawPiece(out,value,pose,opacity,extension,null,false));return;}
 if(fx?.bitten){drawBitten(out,fx.bitten,()=>drawPiece(out,value,pose,opacity,extension,null,false));return;}
 const spec=specs[typeOf(value)],ground=pose.ground??pose.foot;
 out.save();out.globalAlpha=opacity;
 // (the charcoal army's pale rim fades out at the soles, where it meets the pool; base: board units to
 // device px, before the figure's own frame)
 const fade=lively.atmosphere&&colorOf(value)&&out!==closeup?.ctx,base=fade?out.getTransform():null;
 if(lively.atmosphere){if(shadow)contactShadow(out,value,pose,opacity);}
 else if(shadow!==null){const k=clamp(1-(pose.lift??0)/TILE*.4,.6,1)*(pose.shadow??1);out.fillStyle='#343a2229';out.beginPath();out.ellipse(ground.x,ground.y-2,210*pose.scale*k,36*pose.scale*k,0,0,Math.PI*2);out.fill();}
 if(fx?.frozen){
  const g=fxCanvas.getContext('2d');g.save();g.setTransform(res,0,0,res,0,headroom*res);
  g.globalCompositeOperation='source-over';g.globalAlpha=1;
  g.clearRect(0,-headroom,SIZE,SIZE+headroom);g.filter='saturate(.55) brightness(1.06)';
  drawPiece(g,value,pose,1,extension,null,null);g.filter='none';
  g.globalCompositeOperation='source-atop';g.fillStyle='rgba(127,183,217,.55)';g.fillRect(0,-headroom,SIZE,SIZE+headroom);g.restore();
  out.drawImage(fxCanvas,0,-headroom,SIZE,SIZE+headroom);out.restore();return;
 }
 if(progressiveArt&&!pose.bank&&!pose.still&&ART[typeOf(value)]){
  const still=stillImage(value);
  if(still?.body===null||!pose.clip&&sheetless(value)){
   if(still?.body)pose={...pose,still:still.body};
   else{drawToken(out,value,pose.foot.x,pose.foot.y-40);out.restore();return;}
  }
 }
 if(pose.bank||pose.still){const b=pose.bank??pose.still,k=b.scale*pose.scale/spec.scale;if(typeOf(value)===K)drawnKings[colorOf(value)]=kings[colorOf(value)];out.translate(pose.foot.x,pose.foot.y);out.scale(k*(pose.sx??1),k*(pose.sy??1));out.rotate((pose.rotation??0)*pose.facing);out.shadowColor=colorOf(value)?'rgba(250,246,232,.85)':'rgba(28,24,16,.8)';out.shadowBlur=3*res;if(b.size)out.drawImage(b.image,-b.pivot[0],-b.pivot[1],b.size[0],b.size[1]);else out.drawImage(b.image,-b.pivot[0],-b.pivot[1]);out.restore();return;}
 out.translate(pose.foot.x,pose.foot.y);out.scale(pose.scale*pose.facing*(pose.sx??1),pose.scale*(pose.sy??1));out.rotate(pose.rotation??0);
 // A clip's drawing is one atlas cell, at its clip's factor of the sprite's size.
 const clip=pose.clip,anchor=clip?inCell(clip.name,spec.anchor):spec.anchor;
 if(clip)out.scale(1/CLIPS[clip.name].factor,1/CLIPS[clip.name].factor);
 // A soft contrasting rim keeps each army readable on the painted board's light and dark zones.
 // (pose.rim: an effect may thin it, as the charcoal Spirit's black aura does.)
 const image=clip?clipSprite(value,clip):sprite(value,pose.angle,extension,pose.sheet,pose.rest),rim=colorOf(value)?`rgba(250,246,232,${.85*(pose.rim??1)})`:'rgba(28,24,16,.8)';
 if(fade&&image!==blank){
  const key=spriteKey(value,pose.sheet);
  if(!pose.rotation&&image===idle.get(key)){out.globalAlpha=opacity*(pose.rim??1);out.drawImage(stillRim(key,image,spec),-spec.anchor.x,-spec.anchor.y,1152,1152);out.globalAlpha=opacity;}
  else{const soles=pose.foot.y+(pose.rotation?lowerEdge(value,pose)*shadowWeights(pose).lying:0);fadedRim(out,image,anchor,rim,5*res,base.b*pose.foot.x+base.d*soles+base.f,Math.sqrt(Math.abs(base.a*base.d-base.b*base.c)));}
  out.drawImage(image,-anchor.x,-anchor.y);
 }
 else{out.shadowColor=rim;out.shadowBlur=5*res;out.drawImage(image,-anchor.x,-anchor.y);} // shadows ignore the transform
 out.restore();
}
// The drawing a clip shows now ({name, index}), in one canvas a clip (only the selected figure plays one).
function clipSprite(value,{name,index}){
 let canvas=work.get(`clip:${name}`);
 if(!canvas){canvas=document.createElement('canvas');work.set(`clip:${name}`,canvas);}
 drawClipFrame(canvas,clipArt[name],name,colorOf(value),index);return canvas;
}
// The soft pool under each figure (atmosphere on; contact-shadow.mjs has the numbers): one stamp, stretched to each
// figure's footprint and drawn with multiply, so the shade keeps the floor's own colour (dark wood gets a deeper one
// than light stone, or it would not read). A bank's frame has its footprint from the table the character runtime loads.
// A still sprite has one from its own outline.
// Outlines by sprite key; footprints by sprite key and the side the figure faces.
const outlines=new Map(),stillPrints=new Map(),EMPTY={empty:true};
// The key of a figure's still sprite: type:side[:design][:effect] (sprite() caches it under this key).
function spriteKey(value,sheet=null){
 const type=typeOf(value),side=colorOf(value),design=type===K?kings[side]:null,fig=figureOf(value);
 return design?`${type}:${side}:${design}${sheet?':effect':''}`:`${type}:${side}${fig?`:${fig.src}`:''}`;
}
// A still sprite's footprint, or null while it is not read. Missing ones are read when the browser is idle (within half
// a second), so the first frame does not wait for them; until then the figure has a typical pool (fallbackShape), and
// its pool glides to its own.
const queued=new Map();let idleBuild=0;
const requestBuild=()=>globalThis.requestIdleCallback?requestIdleCallback(buildQueued,{timeout:500}):setTimeout(buildQueued,0);
function stillPrint(value,sheet,f){
 const key=spriteKey(value,sheet),print=stillPrints.get(`${key}:${f}`);if(print)return print;
 if(!sheet&&ART[typeOf(value)]&&sheetless(value))return null;
 if(!queued.has(key)){queued.set(key,[value,sheet]);idleBuild||=requestBuild();}
 return null;
}
// Reads the floor's darkness and every queued outline in one go, then measures them.
function buildQueued(){
 idleBuild=0;readFloor();readOutlines([...queued.values()]);
 let measured=false;
 for(const [key,[value,sheet]] of queued){
  // The piece can change before this work runs.
  const outline=outlines.get(key);queued.delete(key);if(!outline)continue;
  const spec=specs[typeOf(value)];
  for(const f of [1,-1])stillPrints.set(`${key}:${f}`,shadowField(outline,spec,f)??EMPTY);
  measured=true;
 }
 if(measured)wake(false);
}
// The alpha of still sprites not read yet, at q px per board unit: [[value, sheet]]. All of them are read back in
// one go: each readback waits for the GPU, and one per figure would stall.
function readOutlines(figures){
 const todo=new Map();let x=0,y=0,row=0;
 for(const [value,sheet] of figures){
  const key=spriteKey(value,sheet);if(outlines.has(key)||todo.has(key))continue;
  const canvas=sprite(value,0,0,sheet??null);if(canvas===blank)continue;
  const n=Math.round(1152*specs[typeOf(value)].scale*SHADE.q);if(x&&x+n>2048){x=0;y+=row;row=0;}
  todo.set(key,{canvas,n,x,y});x+=n;row=Math.max(row,n);
 }
 if(!todo.size)return;
 const items=[...todo.values()],atlas=document.createElement('canvas');atlas.width=Math.max(...items.map(i=>i.x+i.n));atlas.height=y+row;
 const g=atlas.getContext('2d');for(const i of items)g.drawImage(i.canvas,i.x,i.y,i.n,i.n);
 const data=g.getImageData(0,0,atlas.width,atlas.height).data;
 for(const [key,{n,x,y}] of todo){
  const alpha=new Uint8Array(n*n);
  for(let r=0;r<n;r++){const o=((y+r)*atlas.width+x)*4+3;for(let c=0;c<n;c++)alpha[r*n+c]=data[o+c*4];}
  outlines.set(key,{alpha,n});
 }
}
// A figure's measures before its own are read, from its scale alone (a typical figure's: a stand-in for a moment).
const fallbackShape=spec=>({scale:spec.scale,tall:900*spec.scale,span:330*spec.scale,cx:0,cy:0,tilt:0,body:[220*spec.scale,220*spec.scale]});
// How dark the painted floor is at a point: 0 on the light stone, 1 on the dark wood. Read from the board art once
// (96 x 96, calibrated by the mean of the light and the dark square centres), so it follows a flipped board; it is
// read with the outlines, in idle time (its CPU copy of the art costs a first frame about 10 ms). Until then: the
// square's colour on screen (dark where column + row is odd).
const FLOOR=96;let floorMap=null;
function readFloor(){
 const n=FLOOR;if(floorMap||!boardArt.naturalWidth)return;
 // (Art that cannot be read, as a cross-origin image without CORS, counts as light stone.)
 try{
  const c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(boardArt,0,0,n,n);
  const d=g.getImageData(0,0,n,n).data,L=i=>.3*d[i*4]+.59*d[i*4+1]+.11*d[i*4+2],mean=[0,0];
  for(let col=0;col<8;col++)for(let row=0;row<8;row++)mean[(col+row)%2]+=L(Math.floor((row+.5)*n/8)*n+Math.floor((col+.5)*n/8))/32;
  floorMap=Float32Array.from({length:n*n},(_,i)=>clamp((mean[0]-L(i))/(mean[0]-mean[1]||1),0,1));
 }catch{floorMap=new Float32Array(n*n);}
}
function groundDark(p){
 const n=FLOOR;
 if(!floorMap){const col=Math.floor((p.x-PAD)/TILE),row=Math.floor((p.y-PAD)/TILE);return boardArt.naturalWidth&&col>=0&&col<8&&row>=0&&row<8?(col+row)%2:0;}
 let u=(p.x-PAD)/(8*TILE)*n-.5,v=(p.y-PAD)/(8*TILE)*n-.5;
 if(flipped){u=n-1-u;v=n-1-v;}
 u=clamp(u,0,n-1.001);v=clamp(v,0,n-1.001);const i=Math.floor(u),j=Math.floor(v),fu=u-i,fv=v-j,at=(x,y)=>floorMap[y*n+x];
 return (at(i,j)*(1-fu)+at(i+1,j)*fu)*(1-fv)+(at(i,j+1)*(1-fu)+at(i+1,j+1)*fu)*fv;
}
// The pool's stamp, made once: a soft oval, drawn at any size. No canvas or gradient per frame.
let poolStamp=null;
function poolCanvas(){
 if(poolStamp)return poolStamp;
 const n=128,canvas=document.createElement('canvas');canvas.width=canvas.height=n;
 const g=canvas.getContext('2d'),img=g.createImageData(n,n),[r,gr,b]=SHADE.rgb;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4;img.data[i]=r;img.data[i+1]=gr;img.data[i+2]=b;img.data[i+3]=Math.round(255*poolAlpha((x+.5)/n*2-1,(y+.5)/n*2-1));}
 g.putImageData(img,0,0);return poolStamp=canvas;
}
// The frame being drawn (render() sets it). The drawn pool of each square glides to its figure's footprint, and the board
// stays awake until it arrives (poolsGliding). With motion off (lively.idle false: Animations Off or reduced motion)
// it lands at once.
let frameTime=0,poolsGliding=false;
const glides=new Map();
// The drawn pool of the figure on a square. A figure that is new there starts on its footprint.
function glided(square,value,target){
 const at=glides.get(square);
 if(!at||at.value!==value||!lively.idle){glides.set(square,{value,time:frameTime,...target});return target;}
 glidePool(at,target,frameTime-at.time);at.time=frameTime;if(!at.settled)poolsGliding=true;return at;
}
// The figure's pool on the floor (pose.ground, or under its feet); shadowWeights says how much shows. In the air the
// pool slides a little away from the light; a figure that tips over or lies on the floor has a pool under its body,
// along its lower edge. square: the board's own figure on that square, whose pool glides (none: the frame's own).
function contactShadow(out,value,pose,opacity,square=null) {
 if(pose.lying)return; // (painted under him)
 const type=typeOf(value),design=type===K?kings[colorOf(value)]:null;
 // The footprint in board units: from this frame in the table, or from the still sprite.
 const row=(pose.bank??pose.still)?.footprint;
 if(!row&&design&&!pose.sheet&&!kingArt[design]?.image)return; // (the figure is not drawn yet either)
 // A king's still sheet loads in idle time, also for a bank body: his effects and his fall draw from it.
 if(row&&design)stillPrint(value,pose.sheet,1);
 const sx=pose.sx??1,sy=pose.sy??1,mirror=pose.facing*sx<0?-1:1,m=Math.max(Math.abs(sx),sy),spec=specs[type];
 let print,k,tall;
 if(row){const b=pose.bank??pose.still,side=sx<0?-1:1;k=b.scale*pose.scale/spec.scale;tall=b.unitHeight*k;print={span:row[0]*k*m,cx:row[1]*k*m*side,cy:row[2]*k*Math.min(1,m),tilt:side*(row[3]??0)/100};}
 else{const still=stillPrint(value,pose.sheet,mirror);if(still?.empty)return;const shape=still??fallbackShape(spec);k=pose.scale/shape.scale;tall=shape.tall*k;print={span:shape.span*k*m,cx:shape.cx*k*m,cy:shape.cy*k*Math.min(1,m),tilt:shape.tilt};}
 const w=shadowWeights(pose,opacity,row?(row[4]??0)*k:0);if(w.shown<=.004)return;
 if(!floorMap&&boardArt.naturalWidth)idleBuild||=requestBuild();
 const shape=poolShape(print,tall,TILE),pool=square==null?shape:glided(square,value,shape);
 const ground=pose.ground??pose.foot,dk=out===closeup?.ctx?0:groundDark(ground),floor=SHADE.pool[0]+(SHADE.pool[1]-SHADE.pool[0])*dk,stamp=poolCanvas();
 const alpha=floor*w.pool*w.shown,slideX=SHADE.slide[0]*w.h,slideY=SHADE.slide[1]*w.h;
 if(alpha>.004){
  const rx=pool.rx*w.size,ry=pool.ry*w.size;
  out.save();out.globalCompositeOperation='multiply';out.globalAlpha=alpha;out.translate(ground.x+slideX+pool.x,ground.y+slideY+pool.y);if(pool.tilt)out.rotate(pool.tilt);out.drawImage(stamp,-rx,-ry,2*rx,2*ry);out.restore();
 }
 if(w.lying&&floor*w.lying*w.shown>.004){
  const sn=Math.sin(pose.rotation),rx=(Math.abs(sn)*.5+.05)*tall,ry=.042*tall,x=pose.foot.x+pose.facing*sx*sn*tall/2,y=pose.foot.y+lowerEdge(value,pose)-.0125*tall;
  out.save();out.globalCompositeOperation='multiply';out.globalAlpha=floor*w.lying*w.shown;out.drawImage(stamp,x-rx,y-ry,2*rx,2*ry);out.restore();
 }
}
// How far below its foot point a tipped figure's lower edge is (board units).
function lowerEdge(value,pose){
 const r=pose.rotation??0;if(!r)return 0;
 let shape=stillPrint(value,pose.sheet,pose.facing*(pose.sx??1)<0?-1:1);
 if(!shape?.body)shape=fallbackShape(specs[typeOf(value)]);
 return (Math.sin(r)<0?shape.body[0]:shape.body[1])*Math.abs(Math.sin(r))*(pose.sy??1)*pose.scale/shape.scale;
}
// The charcoal army's pale readability rim fades out from 5.5 to 1.5 units above its soles (and along a lying
// figure's lower edge), so the pool meets the hem and the soles instead of a light ring. The rim alone is
// a shadow: the sprite lands off the canvas and the shadow offset brings its blur back.
// stillRim: a still sprite's, made once in its own frame at a quarter of its size, blurred as the board's shadowBlur
// (5 device px at 1 px per unit) blurs it at the board's scale; drawn with the sprite. No shadowBlur each frame.
const rims=new Map();
function stillRim(key,image,spec){
 let rim=rims.get(key);if(rim)return rim;
 const n=288,k=n/1152;rim=document.createElement('canvas');rim.width=rim.height=n;const g=rim.getContext('2d');
 g.shadowColor='rgba(250,246,232,.85)';g.shadowBlur=5*k/spec.scale;g.shadowOffsetX=-2*n;g.drawImage(image,2*n,0,n,n);g.shadowColor='transparent';
 fadeBelow(g,(spec.anchor.y-5.5/spec.scale)*k,4/spec.scale*k,n,n);
 rims.set(key,rim);return rim;
}
// fadedRim: a sprite drawn fresh each frame (a strike, an aim, a resting pawn's action) or tipped over: its rim is
// drawn into a layer and faded there, then laid on the canvas (the caller draws the figure over it).
// out: in the sprite's own frame; solesY: device y of the soles; unit: device px per board unit.
const rimLayer=document.createElement('canvas'),rimCtx=rimLayer.getContext('2d');
function fadedRim(out,image,anchor,colour,blurPx,solesY,unit){
 const m=out.getTransform(),pad=Math.ceil(2*blurPx)+2,W=out.canvas.width,H=out.canvas.height;
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const [u,v] of [[-anchor.x,-anchor.y],[image.width-anchor.x,-anchor.y],[-anchor.x,image.height-anchor.y],[image.width-anchor.x,image.height-anchor.y]]){
  const x=m.a*u+m.c*v+m.e,y=m.b*u+m.d*v+m.f;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
 }
 x0=Math.max(0,Math.floor(x0)-pad);y0=Math.max(0,Math.floor(y0)-pad);x1=Math.min(W,Math.ceil(x1)+pad);y1=Math.min(H,Math.ceil(y1)+pad);
 const w=x1-x0,h=y1-y0;if(w<=0||h<=0)return;
 if(rimLayer.width<w||rimLayer.height<h){rimLayer.width=Math.max(rimLayer.width,w);rimLayer.height=Math.max(rimLayer.height,h);}
 const g=rimCtx,off=rimLayer.width+pad;
 g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,w,h);
 g.setTransform(m.a,m.b,m.c,m.d,m.e-x0+off,m.f-y0);g.shadowColor=colour;g.shadowBlur=blurPx;g.shadowOffsetX=-off;
 g.drawImage(image,-anchor.x,-anchor.y);g.shadowColor='transparent';g.shadowOffsetX=0;
 fadeBelow(g,solesY-y0-5.5*unit,4*unit,w,h);
 out.save();out.setTransform(1,0,0,1,0,0);out.drawImage(rimLayer,0,0,w,h,x0,y0,w,h);out.restore();
}
// Erases a layer below device y top+fall, fading in from top.
function fadeBelow(g,top,fall,w,h){
 const ramp=g.createLinearGradient(0,top,0,top+fall);ramp.addColorStop(0,'rgba(0,0,0,0)');ramp.addColorStop(1,'#000');
 g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='destination-out';g.fillStyle=ramp;g.fillRect(0,Math.max(0,top),w,h);g.globalCompositeOperation='source-over';
}
function bolt(out,start,end,t,scale=1) {
 if(t<0||t>1)return;
 const p=mix(start,end,t),tail=mix(start,end,Math.max(0,t-.35)),angle=Math.atan2(end.y-start.y,end.x-start.x);
 // A pale trail keeps the small arrow visible on dark squares.
 streak(out,[tail,mix(tail,p,.5),p],2.2*scale,'#fff8e6');
 out.save();out.translate(p.x,p.y);out.rotate(angle);out.lineWidth=2.4*scale;out.strokeStyle='#6e4e2d';out.beginPath();out.moveTo(-19*scale,0);out.lineTo(0,0);out.stroke();
 out.fillStyle='#a1a9a3';out.beginPath();out.moveTo(4*scale,0);out.lineTo(-5*scale,-3.5*scale);out.lineTo(-5*scale,3.5*scale);out.closePath();out.fill();out.restore();
}
function impact(out,point,t,scale=1) {
 if(t<0||t>1)return;
 out.save();out.globalAlpha=(1-t)*.85;out.strokeStyle='#c18d4f';out.lineWidth=2*scale;out.beginPath();out.arc(point.x,point.y,(5+t*17)*scale,0,Math.PI*2);out.stroke();out.restore();
}
function streak(out,points,width,colour) {
 out.save();out.lineCap='round';out.strokeStyle=colour;
 for(let i=1;i<points.length;i++){const k=i/(points.length-1);out.globalAlpha=.85*k;out.lineWidth=width*k;out.beginPath();out.moveTo(points[i-1].x,points[i-1].y);out.lineTo(points[i].x,points[i].y);out.stroke();}
 out.restore();
}
function smash(out,point,t) {
 if(t<0||t>1)return;
 const k=ease(t);out.save();
 out.globalAlpha=(1-t)*.9;out.strokeStyle='#c9b58c';out.lineWidth=3*(1-t)+1;out.beginPath();out.ellipse(point.x,point.y,12+62*k,(12+62*k)*.32,0,0,Math.PI*2);out.stroke();
 out.strokeStyle='#3d3a2e';out.lineWidth=1.6;out.globalAlpha=1-t;
 for(let i=0;i<6;i++){const a=i*1.047+.4,l=34*Math.min(1,t*5);out.beginPath();out.moveTo(point.x,point.y);out.lineTo(point.x+Math.cos(a)*l*.55+4,point.y+Math.sin(a)*l*.2-2);out.lineTo(point.x+Math.cos(a)*l,point.y+Math.sin(a)*l*.34);out.stroke();}
 out.fillStyle='#b9ad91';
 for(let i=0;i<9;i++){const a=i*.698+.2,r=10+52*k;out.globalAlpha=.55*(1-t);out.beginPath();out.arc(point.x+Math.cos(a)*r,point.y+Math.sin(a)*r*.32-18*k,5+9*k,0,Math.PI*2);out.fill();}
 out.restore();
}
// A funnel of wind arcs around the spinning Queen.
function vortex(out,foot,phase,strength) {
 if(strength<=0)return;
 out.save();out.lineCap='round';
 for(let i=0;i<7;i++){
  const h=i/6,y=foot.y-8-h*112,rx=14+h*34,ry=rx*.28,start=phase*1.6+i*.9;
  out.globalAlpha=strength*(.25+.45*(1-h*.5));out.strokeStyle=i%2?'#e9e2cc':'#b9c7c9';out.lineWidth=2.2+1.4*(1-h);
  out.beginPath();out.ellipse(foot.x+Math.sin(phase+h*3)*4,y,rx,ry,0,start,start+Math.PI*1.25);out.stroke();
 }
 out.restore();
}
 function boardBackground() {
  paintFloor(ctx,floor,headroom);
  if(boardArt.complete&&boardArt.naturalWidth){
   // The painted board turns with the viewer, like the physical board.
   if(lively.atmosphere)drawFrame();
   ctx.save();if(flipped){ctx.translate(PAD+4*TILE,PAD+4*TILE);ctx.rotate(Math.PI);ctx.translate(-PAD-4*TILE,-PAD-4*TILE);}
   ctx.drawImage(boardArt,PAD,PAD,8*TILE,8*TILE);ctx.restore();
   if(lively.atmosphere)drawLight();
   ctx.strokeStyle='#3a3528';ctx.lineWidth=3;ctx.strokeRect(PAD-1.5,PAD-1.5,8*TILE+3,8*TILE+3);ctx.lineWidth=1;
  }else for(let row=0;row<8;row++)for(let col=0;col<8;col++){
   ctx.fillStyle=(row+col)%2?'#89977b':'#e9e6d5';ctx.fillRect(PAD+col*TILE,PAD+row*TILE,TILE,TILE);
   ctx.strokeStyle='#656e4d14';ctx.strokeRect(PAD+col*TILE+.5,PAD+row*TILE+.5,TILE-1,TILE-1);
  }
  decorate?.(ctx,api,'under');
  animation?.effect?.draw(ctx,api,'under',undefined,effectTime);
  // A host that draws its own marks (setDecorate) draws its own selection.
  if(selected!==null&&!decorate){const c=cell(selected);ctx.strokeStyle='#6b7954';ctx.lineWidth=3;ctx.strokeRect(PAD+c.col*TILE+1.5,PAD+c.row*TILE+1.5,TILE-3,TILE-3);ctx.lineWidth=1;}
  // A plain parchment backing keeps the small labels clear over the stone texture.
  if(coords){const framed=lively.atmosphere&&boardArt.naturalWidth;ctx.font=framed?`600 ${coordSize}px Cinzel,'Trajan Pro',Georgia,serif`:`${coordSize}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';
   const label=(text,x,y)=>{const width=ctx.measureText(text).width+8;ctx.fillStyle='#f3ead7';ctx.fillRect(x-width/2,y-coordSize*.58,width,coordSize*1.16);ctx.fillStyle='#2b2621';ctx.fillText(text,x,y);};
   for(let i=0;i<8;i++){label((framed?'ABCDEFGH':'abcdefgh')[flipped?7-i:i],PAD+(i+.5)*TILE,SIZE-coordInset);label(String(flipped?i+1:8-i),15,PAD+(i+.5)*TILE);}}
 }
 // A slate frame cut from the board's own dark stone, lit from the top left like the board.
 function drawFrame() {
  const o=PAD-26,w=8*TILE+52,b=PAD+8*TILE;
  if(!framePattern){
   // A mirrored 2×2 crop from inside one dark tile tiles without seams.
   const n=boardArt.naturalWidth/8,crop=n*.6,c=document.createElement('canvas');c.width=c.height=288;const g=c.getContext('2d');
   for(const [mx,my] of [[0,0],[1,0],[0,1],[1,1]]){g.save();g.translate(mx*288,my*288);g.scale(mx?-1:1,my?-1:1);g.drawImage(boardArt,n+n*.2,n*.2,crop,crop,mx?0:0,0,144,144);g.restore();}
   framePattern=ctx.createPattern(c,'repeat');framePattern.setTransform?.(new DOMMatrix().scale(.5));
  }
  ctx.save();
  ctx.shadowColor='rgba(46,32,14,.38)';ctx.shadowBlur=16*res;ctx.shadowOffsetY=5*res;
  ctx.fillStyle='#3b352c';ctx.beginPath();ctx.roundRect(o,o,w,w,7);ctx.fill();
  ctx.shadowColor='transparent';ctx.fillStyle=framePattern;ctx.fill();
  // Warm cast, then a bevel: lit top and left faces, shaded bottom and right.
  ctx.fillStyle='rgba(120,84,40,.16)';ctx.fill();
  const lit=ctx.createLinearGradient(o,o,o+w,o+w);lit.addColorStop(0,'rgba(255,238,205,.2)');lit.addColorStop(.5,'rgba(255,238,205,0)');lit.addColorStop(.5,'rgba(16,10,4,0)');lit.addColorStop(1,'rgba(16,10,4,.28)');
  ctx.fillStyle=lit;ctx.fill();
  ctx.strokeStyle='rgba(236,224,196,.55)';ctx.lineWidth=1.5;ctx.beginPath();ctx.roundRect(o+1.5,o+1.5,w-3,w-3,6);ctx.stroke();
  ctx.strokeStyle='rgba(20,14,6,.55)';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(o+.5,o+.5,w-1,w-1,7);ctx.stroke();
  // The board sits a step below the frame: a fine lit lip around the opening.
  ctx.strokeStyle='rgba(236,224,196,.35)';ctx.lineWidth=1.5;ctx.strokeRect(PAD-5,PAD-5,b-PAD+10,b-PAD+10);
  ctx.restore();
 }
 // Warm light from the top left with a soft fall-off to the far corners, and the frame's shade on the stone.
 function drawLight() {
  const b=8*TILE,cx=PAD+b/2;
  ctx.save();ctx.beginPath();ctx.rect(PAD,PAD,b,b);ctx.clip();
  ctx.globalCompositeOperation='soft-light';
  const warm=ctx.createRadialGradient(PAD+b*.3,PAD+b*.22,0,PAD+b*.3,PAD+b*.22,b*.95);warm.addColorStop(0,'rgba(255,190,110,.55)');warm.addColorStop(1,'rgba(255,190,110,0)');
  ctx.fillStyle=warm;ctx.fillRect(PAD,PAD,b,b);
  ctx.globalCompositeOperation='multiply';
  const fall=ctx.createRadialGradient(cx-b*.08,cx-b*.1,b*.38,cx,cx,b*.78);fall.addColorStop(0,'rgba(120,90,60,0)');fall.addColorStop(1,'rgba(120,90,60,.2)');
  ctx.fillStyle=fall;ctx.fillRect(PAD,PAD,b,b);
  ctx.globalCompositeOperation='source-over';
  for(const [x0,y0,x1,y1] of [[PAD,PAD,PAD,PAD+12],[PAD,PAD,PAD+12,PAD]]){const g=ctx.createLinearGradient(x0,y0,x1,y1);g.addColorStop(0,'rgba(24,16,6,.32)');g.addColorStop(1,'rgba(24,16,6,0)');ctx.fillStyle=g;ctx.fillRect(PAD,PAD,y1>y0?b:12,y1>y0?12:b);}
  ctx.restore();
 }
 // A figure's outline on `square`, from its still sprite (read once per piece): its highest painted y and,
 // every 8 sprite px of height, its left and right edge (board units), bottom row first.
 const shapes=new Map();
 function shapeOf(value,square){
  const spec=specs[typeOf(value)],pose=poseFor(value,square),n=144;
  if(!shapes.has(value)){
   const c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(sprite(value),0,0,n,n);
   const data=g.getImageData(0,0,n,n).data,rows=[];let top=n;
   for(let y=n-1;y>=0;y--){let l=-1,r=-1;for(let x=0;x<n;x++)if(data[(y*n+x)*4+3]>24){if(l<0)l=x;r=x;}if(l>=0){rows.push([y,l,r]);top=y;}}
   shapes.set(value,{top,rows});
  }
  const {top,rows}=shapes.get(value),k=1152/n,X=x=>pose.foot.x+(x*k-spec.anchor.x)*pose.scale*pose.facing,Y=y=>pose.foot.y+(y*k-spec.anchor.y)*pose.scale;
  return {top:Y(top),rows:rows.map(([y,l,r])=>{const a=X(l),b=X(r+1);return {y:Y(y),l:Math.min(a,b),r:Math.max(a,b)};})};
 }
 function selectionTarget() {
  if(aimSquare===null)return null;
  const value=position.board[aimSquare];
  return value?world(specs[typeOf(value)].hit,poseFor(value,aimSquare),typeOf(value)):foot(aimSquare);
 }
 function desiredPose() {
  if(selected===null||!position.board[selected])return null;
  const value=position.board[selected],pose=poseFor(value,selected),target=selectionTarget();
  return target?aimed(value,pose,target):pose;
 }
 // The hit-flash of the Archer's victim at its contact (null: not that victim, no shot look, or reduced motion).
 function struckFlash(square){
  const a=animation,look=a?.runtime?.ranged?.look;
  if(!look||reducedMotion||a.move.captures[0]!==square)return null;
  const lit=hitFlash(look,0);return lit.flash>0?{ranged:{kind:'shot',flash:lit.flash,colour:lit.colour,shadow:1}}:null;
 }
 // A ranged victim's drawn bounds, upright (its bank frame's outline; a sprite figure: from its hit point).
 function victimBox(pose,type){
  const shape=bankShape(pose,type);if(shape)return shape;
  const h=(specs[K].anchor.y-specs[K].hit.y)*pose.scale,x=pose.foot.x,foot=pose.foot.y;return {x,foot,top:foot-h*1.9,l:x-h*.62,r:x+h*.62};
 }
 // Read the outline of the exact frame, then use the same pivot and scale as drawPiece.
 const bankShapes=new WeakMap();
 function bankShape(pose,type=K){
  const b=pose.bank;if(!b)return null;
  let shape=bankShapes.get(b.image);
  if(!shape){
   const n=144,c=document.createElement('canvas');c.width=c.height=n;
   const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(b.image,0,0,n,n);
   const pixels=g.getImageData(0,0,n,n).data;let l=n,r=-1,top=n;
   for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(pixels[(y*n+x)*4+3]>24){l=Math.min(l,x);r=Math.max(r,x);top=Math.min(top,y);}
   shape={l,r,top,n};bankShapes.set(b.image,shape);
  }
  if(shape.r<0)return null;
  return kingBodyBounds(shape,b,pose.foot,pose.scale/specs[type].scale);
 }
 // A king's effect this frame, or null. k fades the whole effect as he falls; g fades what stands on his
 // square while he moves (it grows back on the new square).
 const fallMs=time=>(time-fallen.start)/fallen.speed;
 function kingEffect(sq,unit,time){
  const side=colorOf(unit.value),design=kings[side];
  if(!lively.kings||reducedMotion||unit.fx||!kingFx.has(design))return null;
  let k=unit.opacity;
  if(fallen?.sq===sq)k*=effectsLeft(fallMs(time));
  if(k<=.001)return null;
  // (A finished move counts until the next position comes: its last frame shows him on his new square.)
  const a=animation,moving=!!a&&(a.move.from===sq||(a.move.swap&&a.move.to===sq));
  // When his effect started on this square (and its loop's offset); kept while he moves off it, so nothing
  // jumps. A different piece on the square starts afresh. The two armies' loops are set apart only when no
  // king's effect was drawn the frame before (a new game or position): after a move only the mover restarts.
  const old=kingSince.get(sq),entry=old?.value===unit.value&&old.design===design?old:{since:time,value:unit.value,design,offset:phaseOffset(design,side,drawnBefore===0)};
  nextSince.set(sq,entry);const since=entry.since;
  // While he moves, what stands on his square fades from where it was (it may still have been growing in).
  const at=a?.rewind?.kind==='move'?Math.max(a.start,Math.min(a.rewind.at,a.rewind.at-(time-a.rewind.start))):time;
  const grown=t=>entry.resume?entry.resume.g+(1-entry.resume.g)*ease((t-entry.resume.start)/900):ease((t-since)/900);
  let g=moving?(design==='stratus'&&a.preparing?grown(time):grown(a.start)*(1-ease((at-a.start)/(200*a.speed)))):grown(time);
  if(moving&&a.rewind?.landedG!=null)g=a.rewind.landedG+(a.rewind.sourceG-a.rewind.landedG)*ease((a.rewind.at-at)/(a.rewind.at-a.start));
  if(moving&&design==='stratus')entry.lastG=g;
  // Each effect's loop starts again when he arrives on a square (so Mud's grass comes before his vines).
  // now: a clock that never restarts (Stratus's hover keeps its phase across a move). board: where the
  // squares are on the canvas (on screen a square is dark when its column + row is odd, a1 at either side's
  // corner) and how wide the dark stone frame round them is (none on the plain board) — an effect may follow
  // the colour of what is drawn under it.
  const s={design,side,pose:unit.pose,t:time-since+entry.offset,now:time+side*1777,k,opacity:unit.opacity,g,facing:unit.pose.facing,
   board:{x:PAD,y:PAD,tile:TILE,frame:lively.atmosphere&&boardArt.naturalWidth?26:0}};
  const walking=a?.gait==='paintedWalk'&&a.move.from===sq&&(at-a.start)/a.speed>=a.runtime.beforeMs&&(at-a.start)/a.speed<=a.runtime.beforeMs+a.actionDuration;
  if(!(walking&&design==='stratus'))s.pose=kingFx.pose(s);s.ground=s.pose.ground??s.pose.foot;
  if(s.pose.bank&&(design==='flame'||a?.runtime&&a.move.from===sq&&a.move.captures.length)){s.bodyScale=s.pose.scale/specs[K].scale;s.bodyBounds=bankShape(s.pose);}
  if(a?.rewind?.kind==='move'&&a.done&&moving&&design==='stratus'){if(a.rewind.landedG!=null)entry.resume={g,start:time};else {const shift=time-a.start;entry.since+=shift;entry.offset+=shift;if(entry.resume)entry.resume.start+=shift;}}
  return s;
 }
 // What the demise draws this frame (fx-fallen.mjs): where he falls, and the floor's darkness under a point.
 function demiseState(unit,ms){
  const side=colorOf(unit.value),design=kings[side],pose=unit.pose;
  return {design,side,ms,foot:pose.foot,dir:Math.sign(pose.facing*fallen.rotation)||1,tall:124,veil:!fallen.plain,dark:(x,y)=>groundDark({x,y}),board:{x:PAD,y:PAD,size:8*TILE},
   soul:lively.kings?g=>kingFx.soul(g,{design,side,pose,rotation:fallen.rotation,ms}):null};
 }
 function render(time=sceneTime()) {
 frames++;effectFrames=[];frameTime=time;poolsGliding=false;drawnBefore=fxDrawn.length;fxDrawn=[];nextSince=new Map();
 const a0=animation,lastHit=a0?.hits?.at(-1),elapsed=a0?clamp((time-a0.start)/a0.speed-(a0.runtime?.beforeMs??0),0,a0.actionDuration??a0.duration):0;
 const since=lastHit?time-lastHit.time:a0?.hits?-1:a0?.shakeAt!=null?effectTimeAt(a0,elapsed)-a0.shakeAt:fallen?fallMs(time)-IMPACT:-1;
 const shakeMs=lastHit?220:240;
 const shake=!reducedMotion&&since>=0&&since<shakeMs?(lastHit?2*SIZE/(canvas.getBoundingClientRect().width||SIZE):7)*(1-since/shakeMs):0;
 effectTime=a0?.effect?clamp((time-a0.start)/(a0.speed*a0.duration),0,1):0;
 const shown=a0?.effect?.position(effectTime)??position;
 ctx.save();ctx.translate(0,headroom);if(shake)ctx.translate(lastHit?Math.cos(since*.09)*shake:Math.sin(since*.09)*shake, lastHit?0:Math.cos(since*.13)*shake*.6);
 boardBackground();
 if(lifted!==null&&!animation&&position.board[lifted]){
  const f=foot(lifted);ctx.save();ctx.translate(f.x,f.y-2);ctx.scale(1,.35);
  const glow=ctx.createRadialGradient(0,0,8,0,0,48);
  glow.addColorStop(0,'#e6b84aa8');glow.addColorStop(1,'#e6b84a00');
  ctx.fillStyle=glow;ctx.fillRect(-48,-48,96,96);ctx.restore();
 }
 const poses=new Map();
 for(let sq=0;sq<64;sq++)if(shown.board[sq])poses.set(sq,{value:shown.board[sq],pose:poseFor(shown.board[sq],sq),opacity:1,extension:0});
 // arrive(): each listed figure fades in and rises into place after its delay; its pool stays on the floor.
 if(arrival){const t=time-arrival.start;if(t>=arrival.end||reducedMotion)arrival=null;else for(const [sq,u] of poses){const d=arrival.delays.get(sq);if(d==null)continue;const e=1-(1-clamp((t-d)/arrival.ms,0,1))**3;u.opacity*=e;u.pose.ground=u.pose.foot;u.pose.foot={x:u.pose.foot.x,y:u.pose.foot.y+arrival.rise*(1-e)};}}
 if(selected!==null&&poses.has(selected))Object.assign(poses.get(selected).pose,{angle:aimAngle,facing:aimFacing});
 // The selected figure plays his clip once (if he has one), then breathes from where the clip ends. The clock
 // starts on the first frame that draws him, so a late first frame (a busy page) still shows the first drawing.
 const selectedIdle=idling(),selectedValue=position.board[selected];
 const legacyIdle=!lively.ambient&&selectedIdle&&!bodyRuntime?.has(characterOf(selectedValue),armyOf(selectedValue));
 const breathing=legacyIdle&&canIdle(selectedValue);
 const clip=legacyIdle&&CLIP_OF[typeOf(selectedValue)]===selectedClip?selectedClip:null;
 clipShown=null;
 if(breathing||clip&&canIdle(selectedValue,true)){
  selectedAt??=time;
  const p=poses.get(selected).pose,ms=time-selectedAt,index=clip?frameAt(clip,ms):null;
  if(index!==null){p.clip={name:clip,index};clipShown={name:clip,frame:index};}
  else if(breathing){const i=idleAt(ms-(clip?CLIPS[clip].duration:0));Object.assign(p,{ground:p.foot,foot:{x:p.foot.x,y:p.foot.y-i.lift},sx:i.sx,sy:i.sy,shadow:i.shadow});}
 }
 // The tell: a fixed lift; the pool stays on the board.
 if(lifted!==null&&liftTell&&!reducedMotion&&!animation&&poses.has(lifted)){
  const p=poses.get(lifted).pose,lift=3*SIZE/(canvas.getBoundingClientRect().width||SIZE);
  Object.assign(p,{ground:p.ground??p.foot,foot:{x:p.foot.x,y:p.foot.y-lift},lift});
 }
 // King Down: the beaten king topples backwards onto the board.
 let fall=null;
 if(fallen?.painted)poses.delete(fallen.sq);
 else if(fallen&&poses.has(fallen.sq)){const u=poses.get(fallen.sq),ms=fallMs(time);if(ms<DEMISE&&typeOf(u.value)===K)fall=demiseState(u,ms);u.pose=fallPose(u.pose,fallen.rotation,ms);if(!fallen.plain&&ms>=SWAP&&typeOf(u.value)===K){const lying=lyingArt(kings[colorOf(u.value)]);if(lying){u.pose={...u.pose,fall:null,rotation:fallen.rotation,lying};drawnKings[colorOf(u.value)]=kings[colorOf(u.value)];}}}
 let shot=null,hit=null;const effects=[];
 if(animation&&!animation.effect&&!animation.preparing){
  const a=animation,duration=a.legacyDuration??a.duration,at=a.rewind?.kind==='move'?Math.max(a.start,Math.min(a.rewind.at,a.rewind.at-(time-a.rewind.start))):time,elapsed=clamp((at-a.start)/a.speed-(a.runtime?.beforeMs??0),0,a.actionDuration??duration),t=effectTimeAt(a,elapsed),actor=poses.get(a.move.from),victim=poses.get(a.move.swap?a.move.to:a.move.shove?.from??a.move.captures[0]);
  const bankBody=a.runtime?bodyRuntime.action(a.runtime,a.runtime.ranged?heldClock(elapsed,a.runtime.ranged.hold):elapsed,a.actionDuration,a.contactTime):null;
  const bankAnchor=(ids,fallback)=>{for(const id of ids){const p=anchorAt(a.runtime?.attack,id,bankBody?.time??elapsed);if(p&&bankBody)return bankPointToWorld(bankBody,actor.pose.foot,p,actor.pose.scale/specs[typeOf(a.value)].scale);}return fallback;};
  if(a.runtime?.effect){
   const r=a.runtime,bank=r.attack,release=r.release,end=r.ranged?.end??Math.max(bank.durationMs,release+r.effect.player.durationMs);
   actor.pose={...a.from,foot:mix(a.from.foot,a.to.foot,ease((elapsed-end)/420))};
   const project=(id,at)=>{const point=anchorAt(bank,id,at);return point&&bankBody?bankPointToWorld(bankBody,a.from.foot,point):null;};
   const kind=characterOf(a.value),id=kind==='queen'?'far-palm':kind==='maester'?'ocular':'arrow';
   const origin=project(id,release)??project('arrowhead-smoke',release),secondary=project('near-palm',release),target=a.target;
   if(origin&&target){
    const options={elapsedMs:elapsed-release,origin:[origin.x,origin.y],target:[target.x,target.y],scale:bankBody.scale*bank.bodyHeightPx/640,seed:a.move.from*64+a.move.to};
    if(kind==='queen'){options.secondaryOrigin=secondary?[secondary.x,secondary.y]:undefined;options.emissionMs=Math.min(240,(bank.beatTimes.releaseHoldEnd??bank.beatTimes.recovery)-release);options.originAt=(launch,palm)=>{const p=project(palm?'near-palm':'far-palm',release+launch);return p?[p.x,p.y]:null;};const body=victim?.pose.bank,at=victim?.pose.foot??target;Object.assign(options,{victim,bounds:[0,-headroom,SIZE,SIZE],foot:[at.x,at.y],height:body?body.unitHeight*body.scale*victim.pose.scale/specs[typeOf(victim.value)].scale:Math.max(60,(at.y-target.y)*2.3)});r.effect.player.pose(options);}
    if(r.ranged)rangedFrame(ctx,{plan:r.ranged,elapsed,release,origin,target,victim,box:()=>victimBox(victim.pose,typeOf(victim.value)),player:r.effect.player,scale:options.scale,seed:options.seed,effects,res,reduced:reducedMotion});
    else effects.push(()=>r.effect.player.draw(ctx,options));
    effectFrames.push({kind,painted:!!r.effect.player,at:time,speed:a.speed,bodyDurationMs:bank.durationMs,bodyTime:bankBody.time,releaseMs:release,durationMs:r.ranged?.effectMs??r.effect.player.durationMs,elapsedMs:options.elapsedMs,origin,target,foot:a.from.foot,pivot:bankBody.pivot,scale:bankBody.scale});
   }
   if(victim&&!r.ranged&&!(r.effect.player.pose&&origin&&target))victim.opacity=1-clamp((elapsed-a.contactTime)/180,0,1);
   if(a.move.selfRemove)actor.opacity=1-clamp((elapsed-a.contactTime)/180,0,1);
  }
  else if(a.type==='slash'){
   const s=bishop.SLASH,tipWorld=ms=>world(bishop.tipAt(bishop.slashAngle(ms),colorOf(a.value)),{...a.pose,foot:a.approach},B);
   const foot=t<s.approach?mix(a.from.foot,a.approach,ease(t/s.approach)):t<s.hold?a.approach:mix(a.approach,a.to.foot,ease((t-s.hold)/(s.duration-s.hold)));
   actor.pose={...a.pose,foot,angle:bishop.slashAngle(t)};
   const legacy=!a.runtime?.attack,{since,life,fx}=sinceContact(a,t,elapsed),strike=strikeOf(a);
   if(legacy){const trail=[];for(let ms=Math.max(s.strike[0],t-110);ms<=Math.min(t,s.strike[1]+50);ms+=6)trail.push(tipWorld(ms));if(trail.length>1)effects.push(()=>streak(ctx,trail,8,'#f7f6ee'));}
   if(victim){
    const body=strike.body,line=slashLine(strike.dir);
    if(since>=0){victim.fx={cut:{point:body,dir:line,since,life}};victim.opacity=1-clamp((since-life*.55)/(life*.44),0,1);effects.push(()=>drawChips(ctx,body,fx,colorOf(victim.value),{n:6,speed:.8}));}
    effects.push(()=>drawSlashArc(ctx,body,line,fx));
   }
  }
  else if(a.type==='hammer'){
   const s=court.SMASH;
   let foot=a.approach,ground,lift=0;
   if(t<s.charge){const f=clamp(t/s.charge,0,1);ground=mix(a.from.foot,a.approach,ease(f));lift=Math.min(TILE*.42,Math.max(0,ground.y-150))*4*f*(1-f);foot={x:ground.x,y:ground.y-lift};}
   else if(t>=s.hold&&!a.move.selfRemove)foot=mix(a.approach,a.to.foot,ease((t-s.hold)/(s.recover-s.hold)));
   actor.pose={...a.pose,foot,ground:ground??foot,lift,angle:court.smashAngle(t)};
   if(a.move.selfRemove&&t>=s.chop[1]+120){
    // He dies with his target: he falls back and fades as the dust clears (fx-fallen.mjs).
    const end=selfRemovalAt(t,s.chop[1]+120,duration);actor.pose={...fallPose(actor.pose,SELF_FALL,end.fall),ground:actor.pose.foot};actor.opacity=end.opacity;
    effects.push(()=>demise.over(ctx,{design:'dust',side:colorOf(a.value),ms:end.ms,foot:actor.pose.foot,dir:Math.sign(actor.pose.facing*SELF_FALL),tall:124,dark:(x,y)=>groundDark({x,y})}));
   }
   const face=ms=>world(court.hammerFace(colorOf(a.value),court.smashAngle(ms)),{...a.pose,foot:a.approach},L);
   if(!a.runtime?.attack){const trail=[];for(let ms=Math.max(s.chop[0],t-120);ms<=Math.min(t,s.chop[1]+30);ms+=6)trail.push(face(ms));if(trail.length>1)effects.push(()=>streak(ctx,trail,10,'#f2e6c8'));}
   const {since,life,fx}=sinceContact(a,t,elapsed);
   if(victim&&since>=0){const d=crushPose(victim.pose,since,life);victim.pose=d.pose;victim.opacity=d.opacity;}
   if(since>=0)effects.push(()=>drawCrush(ctx,{x:strikeOf(a).point.x,y:a.victimFoot.y},fx,victim?colorOf(victim.value):0));
  }
  else if(a.type==='chain'){
   // Beast: lunge until the jaws meet the victim, clamp shut, shake, then step onto that square;
   // a chain repeats from each captured square in turn, as the rules move him.
   if(a.bites){
    // Painted: each bite is its own attack; the Beast comes in until the jaws meet the victim, then steps on.
    const b=a.bites.findLast(x=>elapsed>=x.start)??a.bites[0],at=elapsed-b.start-b.turnMs,rest=b.duration-b.contact,go=b.contact*.85;
    const pose={...a.from,angle:0,foot:at<go?mix(b.from,b.stance,ease(at/go)):at<b.contact+rest*.3?b.stance:mix(b.stance,b.land,ease((at-b.contact-rest*.3)/(rest*.7)))};
    actor.pose=pose;
    a.bites.forEach(x=>{const w=poses.get(x.square),since=elapsed-x.start-x.turnMs-x.contact;if(!w)return;
     if(since<0)return;
     const tint=colorOf(w.value),life=x.duration-x.contact,d=bitePose(w.pose,since,life,x.point,x.bite),hole={x:x.bite.x+d.pose.foot.x-w.pose.foot.x,y:x.bite.y+d.pose.foot.y-w.pose.foot.y};
     w.fx={bitten:{...hole,r:23*ease(since/60)}};w.pose=d.pose;w.opacity=d.opacity;effects.push(()=>drawBiteHit(ctx,hole,afterglow(a,x.start+x.turnMs+x.contact),tint,x.dir));});
   }
   else{
   const n=a.move.captures.length,step=Math.min(n-1,Math.floor(t/CHAIN_STEP)),k=clamp((t-step*CHAIN_STEP)/CHAIN_STEP,0,1);
   const sq=a.move.captures[step],start=step?foot(a.move.captures[step-1]):a.from.foot,land=foot(sq),v=poses.get(sq);
   const facing=Math.sign(land.x-start.x)||(step?actor.pose.facing:a.from.facing);
   const target=v?world(specs[typeOf(v.value)].hit,v.pose,typeOf(v.value)):land;
   const mouth=world(court.beastMouth(colorOf(a.value)),{...a.from,facing,foot:start},S),near={x:target.x-facing*26,y:target.y-6},bite={x:start.x+near.x-mouth.x,y:start.y+near.y-mouth.y};
   let at=bite,jaw=court.BEAST_CLOSED;
   if(k<.3){at=mix(start,bite,ease(k/.3));jaw=.1*ease(k/.3);}
   else if(k<.38)jaw=.1+(court.BEAST_CLOSED-.1)*ease((k-.3)/.08);
   else if(k<.62)at={x:bite.x+Math.sin((k-.38)*90)*3,y:bite.y};
   else{at=mix(bite,land,ease((k-.62)/.38));jaw=court.BEAST_CLOSED*(1-ease((k-.62)/.38));}
   if(t>=n*CHAIN_STEP){at=land;jaw=0;}
   actor.pose={...a.from,facing,foot:at,angle:jaw};
   a.move.captures.forEach((c,i)=>{const w=poses.get(c);if(!w)return;const since=t-(i+.36)*CHAIN_STEP;if(since<0)return;
    const hit=world(specs[typeOf(w.value)].hit,w.pose,typeOf(w.value)),tint=colorOf(w.value),d=bitePose(w.pose,since,240,hit,hit);w.pose=d.pose;w.opacity=d.opacity;effects.push(()=>drawBiteHit(ctx,hit,since,tint,{x:facing,y:0}));});
   }
  }
  else if(a.type==='pound'){
   const P=rook.POUND,foot=t<P.approach?mix(a.from.foot,a.stop,ease(t/P.approach)):t<P.settle?a.stop:mix(a.stop,a.to.foot,ease((t-P.settle)/(P.duration-P.settle)));
   actor.pose={...a.pose,foot,angle:rook.poundAngle(t)};
   const baseAt=world(rook.towerBase(colorOf(a.value),0),{...a.pose,foot:a.stop},R);
   const {since,life,fx}=sinceContact(a,t,elapsed),legacy=!a.runtime?.attack;
   // The old sprite pounds twice; a painted attack strikes once.
   if(legacy&&t>=rook.SLAMS[0]&&t<rook.SLAMS[1]){const first=t-rook.SLAMS[0];effects.push(()=>smash(ctx,{x:baseAt.x,y:baseAt.y-2},first/320));if(victim)victim.pose={...victim.pose,...onFloor(victim.pose.foot),foot:{x:victim.pose.foot.x,y:victim.pose.foot.y-16*Math.sin(Math.PI*clamp(first/220,0,1))}};}
   if(since>=0){
    const strike=strikeOf(a);
    // The arm drives it along the blow as it goes down under the weight.
    if(victim){const d=crushPose(victim.pose,since,life,strike.dir);victim.pose=d.pose;victim.opacity=d.opacity;}
    effects.push(()=>{drawBurst(ctx,strike.point,fx,{size:.95,dir:strike.dir});drawCrush(ctx,{x:a.victimFoot.x,y:a.victimFoot.y},fx,victim?colorOf(victim.value):0,.85);});
   }
  }
  else if(a.type==='spin'){
   const S=SPIN,[t0,t1]=S.travel,spinRate=t<S.release?clamp(t/250,0,1):1-clamp((t-S.release)/(duration-S.release),0,1);
   const phase=t*.024*Math.max(spinRate,.001);
   const foot=t<t0?a.from.foot:t<t1?mix(a.from.foot,a.stop,ease((t-t0)/(t1-t0))):t<S.release?a.stop:mix(a.stop,a.to.foot,ease((t-S.release)/(duration-S.release)));
   const turn=Math.cos(phase);actor.pose={...a.from,foot,sx:spinRate>.02?(Math.abs(turn)<.2?.2*Math.sign(turn||1):turn):1};
   const strength=Math.min(1,t/250)*(t<S.release?1:1-clamp((t-S.release)/220,0,1));
   effects.push(()=>vortex(ctx,foot,phase,strength));
   if(victim&&t>=S.contact){const k=clamp((t-S.contact)/420,0,1),turnV=Math.cos((t-S.contact)*.03);
    const x=victim.pose.foot.x+(a.stop.x-victim.pose.foot.x)*.3*k;
    victim.pose={...victim.pose,sx:(Math.abs(turnV)<.2?.2*Math.sign(turnV||1):turnV)*(1-.5*k),sy:1-.5*k,...onFloor({x,y:victim.pose.foot.y}),foot:{x,y:victim.pose.foot.y-46*k}};
    victim.opacity=1-clamp((t-S.contact-150)/300,0,1);}
  }
  else if(a.type==='blow'){
   const spec=blows[a.blow],T=a.timing,since=t-T.strike;
   actor.pose={...a.pose,foot:footAt(t,a.from.foot,a.stop,a.to.foot,T),rotation:tiltAt(t,spec.tilt,T)};
   if(victim&&since>=0){
    // king: where the capturing king stands now (his outline from his square, moved with him).
    const kingNow=()=>{const kf=actor.pose.foot,ks=a.kingShape,kdy=kf.y-a.from.foot.y,kdx=kf.x-a.from.foot.x;
     return {x:kf.x,foot:kf.y,top:ks.top+kdy,l:Math.min(...ks.rows.map(r=>r.l))+kdx,r:Math.max(...ks.rows.map(r=>r.r))+kdx};};
    if(a.theme){const king=kingNow();victim.fx={death:{theme:a.theme,side:colorOf(a.value),t:since,foot:a.victimFoot,top:a.victimShape.top,shape:a.victimShape.rows,hit:a.target,away:a.away,king,board:{left:PAD,right:PAD+8*TILE}}};if(since>=DEATHS[a.theme].end)victim.opacity=0;}
    else if(spec.effect==='smash'){const k=ease(since/110);victim.pose={...victim.pose,sx:1+.28*k,sy:1-.5*k};victim.opacity=1-clamp((since-60)/260,0,1);effects.push(()=>smash(ctx,a.victimFoot,since/420));}
    else if(spec.effect==='topple'){const k=ease(since/380);victim.pose={...victim.pose,rotation:1.45*k*a.away*victim.pose.facing,foot:{x:victim.pose.foot.x+a.away*12*k,y:victim.pose.foot.y}};victim.opacity=1-clamp((since-220)/300,0,1);effects.push(()=>impact(ctx,a.target,since/320,1.6));}
    else victim.fx={frost:clamp(since/160,0,1),shatter:since>200?{point:a.target,t:clamp((since-200)/420,0,1)}:null};
   }
  }
  else if(a.type==='beam'){
   // Maester without his painted attack: the same ray from his sprite's lens, then he steps in.
   const s=court.BEAM;
   actor.extension=court.actionAt(t/duration);
   actor.pose={...a.from,foot:mix(a.from.foot,a.to.foot,ease((t-s.walk[0])/(s.walk[1]-s.walk[0])))};
   rangedFrame(ctx,{plan:{kind:'maester'},elapsed:t,release:s.on,origin:bankAnchor(['ocular'],world(court.maesterLens(colorOf(a.value),actor.extension),actor.pose,M)),target:a.target,victim,box:()=>victimBox(victim.pose,typeOf(victim.value)),scale:1,seed:a.move.from*64+a.move.to,effects,res});
  }
  else if(a.type==='move'){
   const slide=a.move.from===a.move.to?0:420,k=ease(t/(slide||1));
   actor.pose={...a.from,foot:mix(a.from.foot,a.to.foot,k)};
   if(a.move.swap&&victim)victim.pose={...victim.pose,foot:mix(a.to.foot,a.from.foot,k)};
   if(a.move.shove&&victim)victim.pose={...victim.pose,foot:mix(foot(a.move.shove.from),foot(a.move.shove.to),k)};
   // The fade is 150 ms in real time, at each playback speed.
   const fade=1-clamp((t-slide)*a.speed/150,0,1);
   for(const sq of a.move.captures){const v=poses.get(sq);if(v)v.opacity=fade;}
   if(a.move.selfRemove)actor.opacity=fade;
  }
  else if(a.type==='gait'){
   // Quiet move with character (gait.mjs): feet travel along the ground line; lift, squash and lean on top.
   const m=GAITS[a.gait].at(t/duration,a.squares,duration);
   const painted=a.gait==='paintedWalk'&&a.runtime?.movement?paintedTravel(t,duration,a.runtime.movementRate??1,a.runtime.movement.frames,a.runtime.movement.durationMs):null;
   const ground=mix(a.from.foot,a.to.foot,painted??m.travel);
   actor.pose={...a.from,ground,lift:m.lift,foot:{x:ground.x,y:ground.y-m.lift},sx:m.sx,sy:m.sy,rotation:m.tilt*a.lean,shadow:m.shadow};
  }
  else if(a.type==='swap'){
   // Each figure stands on its own square until its bell covers it, and on the other square before the bell lifts.
   a.swapArt??=swapArtReady();
   const p=t/duration*(a.finishSwapOnArrival?SWAP_BELLS.arrived:1),s=swapBellsAt(p,a.swapArt);
   if(a.finishSwapOnArrival&&s.arrived)s.opacity=1;
   actor.pose=s.arrived?a.to:a.from;actor.extension=s.arrived?0:court.actionAt(p);victim.pose=s.arrived?a.partnerEnd:a.partner;
   actor.opacity=victim.opacity=s.opacity;
   if(!a.finishSwapOnArrival||!s.arrived){drawSwapFloor(ctx,p,a.from.foot,a.to.foot);
    effects.push(()=>drawSwapBells(ctx,p,a.from.foot,a.to.foot,headroom));}
  }
  else if(a.type==='paladin'){
   const motion=chargeAt(t/duration),ground=mix(a.from.foot,a.to.foot,motion.travel);
   const lift=Math.min(TILE*.42,Math.max(0,ground.y-150))*motion.lift;
   actor.pose={...a.from,ground,lift,foot:{x:ground.x,y:ground.y-lift}};actor.extension=court.actionAt(t/duration);
   if(victim){victim.opacity=1-clamp((t/duration-CHARGE_CONTACT)/.18,0,1);hit={point:a.target,t:(t/duration-CHARGE_CONTACT)/.22};}
   if(a.move.selfRemove)actor.opacity=1-clamp((t/duration-.8)/.2,0,1);
  }
  else if(a.type==='advance'){
   actor.pose={...a.from,foot:mix(a.from.foot,a.to.foot,ease(t/(duration*.65)))};
   actor.extension=newMotions[typeOf(a.value)].actionAt(t/duration);
   if(victim)victim.opacity=1-clamp((t-duration*.5)/180,0,1);
   hit={point:a.target,t:(t-duration*.5)/240};
  }
  else if(a.type==='knight'){
   // A painted attack lands short, its spear in the victim, then it steps onto the square.
   const motion=knight.leapAt(t/duration),landing=duration*knight.LANDING,strike=strikeOf(a),land=strike.stance??a.to.foot,ground=t<landing?mix(a.from.foot,land,motion.travel):mix(land,a.to.foot,ease((t-landing)/(duration-landing)*1.4-.4));
   // Keep the complete spear visible when jumping along the board's top edge.
   const lift=Math.min(TILE*.7,Math.max(0,ground.y-specs[N].scale*1000-12))*motion.lift;
   actor.pose={...a.from,ground,lift,foot:{x:ground.x,y:ground.y-lift},rotation:motion.rotation};
   actor.extension=motion.crouch;
   const correction=a.runtime?.movement?.contactCorrection;
   if(correction&&t>=correction[0]&&t<correction[1])actor.pose.foot.y+=correction[2]*measuredScale('knight')*ease((t-correction[0])/(correction[1]-correction[0]));
   const {since,life,fx}=sinceContact(a,t,elapsed);
   if(since>=0){
    if(victim){const d=impalePose(victim.pose,since,life,strike.dir);victim.pose=d.pose;victim.opacity=d.opacity;}
    effects.push(()=>{drawDust(ctx,land,fx,{size:.55,n:5,ms:320});drawBurst(ctx,strike.point,fx,{size:.9,dir:strike.dir});if(victim)drawChips(ctx,strike.point,fx,colorOf(victim.value),{n:5,speed:.8,dir:strike.dir});});
   }
  }
  else if(a.type==='ogre'){
   const drive=ease((t-780)/360),travel=a.move.shove?{x:(a.pushedTo.foot.x-a.victimPose.foot.x)*drive,y:(a.pushedTo.foot.y-a.victimPose.foot.y)*drive}:{x:0,y:0};
   if(t<300)actor.pose={...a.pose,foot:mix(a.from.foot,a.approach,ease(t/300))};
   else if(t<1300){actor.pose={...a.pose,foot:{x:a.approach.x+travel.x,y:a.approach.y+travel.y}};actor.extension=ogre.PUSH*ogre.pushAt((t-300)/1000);}
   else actor.pose={...a.pose,foot:mix({x:a.approach.x+travel.x,y:a.approach.y+travel.y},a.to.foot,ease((t-1300)/300))};
   const {since,life,fx}=sinceContact(a,t,elapsed),strike=strikeOf(a);
   if(victim){if(a.move.shove)victim.pose={...a.victimPose,foot:mix(a.victimPose.foot,a.pushedTo.foot,drive)};else if(since>=0){const d=thrownPose(victim.pose,since,life,strike.dir,BOARD_X);victim.pose=d.pose;victim.opacity=d.opacity;}}
   if(since>=0)effects.push(()=>{drawBurst(ctx,{x:strike.point.x+travel.x,y:strike.point.y+travel.y},fx,{size:a.move.shove?.8:1.05,dir:strike.dir});if(!a.move.shove)drawDust(ctx,a.victimPose.foot,fx,{size:.6,n:5,ms:300});});
  }
  else if(a.type==='pawn'){
   if(t<280)actor.pose={...a.from,angle:a.pose.angle*ease(t/280),facing:a.pose.facing};
   else if(t<550)actor.pose={...a.pose,foot:mix(a.from.foot,a.approach,ease((t-280)/270))};
   else if(t<1350){actor.pose={...a.pose,foot:a.approach};actor.extension=pawn.THRUST*pawn.thrustAt((t-550)/800);}
   else actor.pose={...a.pose,foot:mix(a.approach,a.to.foot,ease((t-1350)/280)),angle:a.pose.angle*(1-ease((t-1350)/280))};
   const {since,life,fx}=sinceContact(a,t,elapsed);
   if(since>=0){
    const strike=strikeOf(a);
    if(victim){const d=impalePose(victim.pose,since,life,strike.dir);victim.pose=d.pose;victim.opacity=d.opacity;}
    effects.push(()=>{drawBurst(ctx,strike.point,fx,{size:.85,dir:strike.dir});if(victim)drawChips(ctx,strike.point,fx,colorOf(victim.value),{n:5,speed:.8,dir:strike.dir});});
   }
  }else{
   actor.pose={...a.pose,angle:a.pose.angle*ease(t/160)};
   if(t>180&&t<500)actor.pose.angle-=Math.sin(clamp((t-180)/320,0,1)*Math.PI)*1.8*Math.PI/180;
   if(victim&&a.closeup)victim.opacity=1-clamp((t-440)/180,0,1);
   else if(victim&&t>=440){
    // Struck: the victim staggers and falls away from the Archer (fx-ranged.mjs); here the arrow is the scene's own.
    const dir={x:a.away,y:0},m=struckAt((t-440)*SHOT.end/560,a.away,dir);
    victim.pose={...victim.pose,ground:victim.pose.foot,foot:{x:victim.pose.foot.x+m.dx,y:victim.pose.foot.y+m.dy},rotation:m.tilt*victim.pose.facing};
    victim.opacity=m.opacity;
   }
   if(!a.closeup){shot={start:bankAnchor(['arrow','arrowhead-smoke'],world(archer.muzzle(a.pose.angle,colorOf(a.value)),a.pose,A)),end:a.target,t:(t-180)/260,scale:1.8};hit={point:a.target,t:(t-440)/300,scale:1.6};}
   else actor.pose={...a.from,angle:0};
  }
  if(a.closeup)drawEncounter(a,t);else if(closeup)closeup.panel.hidden=true;
  if(a.rookFrom&&poses.has(a.move.castle.from))castleRook(a,poses.get(a.move.castle.from),(at-a.start)/a.speed);
  const impactTime=contactTime(a);
  if(a.type==='knight'&&t>=duration*.35&&!a.airborne){a.airborne=true;onStatus('Airborne. Clearing the intervening pieces…');}
  if(!a.hits&&a.type!=='move'&&a.type!=='gait'&&a.type!=='swap'&&t>=impactTime&&!a.contacted){a.contacted=true;a.onContact?.();onStatus(a.move.selfRemove?'The Paladin and his target are removed together.':a.type==='beam'?'Measured. Taking it apart…':a.type==='knight'||(a.type==='paladin'&&!victim)?'Landed. Settling into stance…':'Hit. Recovering…');}
 }
 for(const hit of a0?.hits??[]){
  if(hit.replace)poses.delete(hit.square);
  if(!reducedMotion)effects.push(()=>drawDust(ctx,foot(hit.square),time-hit.time,{size:.42,n:4,ms:350}));
 }
 // Resting pawns (lance/idle.mjs): any pawn that is not selected, moving, struck or aiming.
 pawnsAtRest=0;pawnsActing=0;
 if(lively.pawns&&!lively.ambient&&!reducedMotion)for(const [sq,u] of poses){
  if(typeOf(u.value)!==P||sq===selected||u.fx||u.extension||u.pose.angle||animation&&!animation.done&&animation.move.from===sq||!canIdle(u.value))continue;
  pawnsAtRest++;const rest=pawnIdle.idleAt(sq*2+colorOf(u.value)+1,time);
  if(rest){u.pose={...u.pose,rest};pawnsActing++;}
 }
 if(lively.ambient)ambientIdles=idleClocks.update(time,new Map([...poses].filter(([sq,u])=>!u.fx&&!u.extension&&!u.pose.angle&&fallen?.sq!==sq).map(([sq,u])=>[sq,u.value])),sq=>bodyRuntime?.idleDuration(characterOf(position.board[sq]),armyOf(position.board[sq]))??0,lively.idle&&!reducedMotion&&!animation);
 if(bodyRuntime){
  if(selected!==null&&idleOut?.square!==selected)selectedAt??=time;
  for(const [sq,u] of poses){
   const actor=animation&&!animation.effect&&animation.move.from===sq,a=actor?animation:null;
   const at=a?.rewind?.kind==='move'?Math.max(a.start,Math.min(a.rewind.at,a.rewind.at-(time-a.rewind.start))):time,elapsed=a?(at-a.start)/a.speed:0,local=a?.drawingMovementStart?0:a?.drawingMovementEndpoint?a.actionDuration:elapsed-(a?.runtime?.beforeMs??0);
   const settling=!actor&&idleOut?.square===sq&&idleOut.value===u.value;
   let body=settling?idleOut.exit((time-idleOut.start)/200)??bodyRuntime.rest(characterOf(u.value),armyOf(u.value)):a?.exitBody?(a.exitStart==null?a.exitBody:a.exit((time-a.exitStart)/200)):a?.bodyUnavailable?null:a?.runtime?bodyRuntime.action(a.runtime,a.runtime.ranged&&local<=a.actionDuration?heldClock(local,a.runtime.ranged.hold):local,a.actionDuration,a.contactTime,a.drawingTurnEndpoint?'turn-end':a.drawingMovementStart?'start':a.drawingMovementEndpoint?'end':undefined):bodyRuntime.rest(characterOf(u.value),armyOf(u.value),lively.ambient?(ambientIdles.get(sq)??0):time-(selectedAt??time),lively.ambient?ambientIdles.has(sq):sq===selected&&!animation&&!reducedMotion&&(characterOf(u.value)!=='king-stratus'||idleReady));
   if(settling&&body)idleOut.body=body;
   if(body){
    if(a?.runtime){
     if(local<0)u.pose={...a.from};else if(local>a.actionDuration)u.pose={...a.to};
     if(a.runtime.movement||a.runtime.attack||a.type!=='gait'){if(!(a.type==='knight'&&a.runtime.movement)&&(typeOf(u.value)!==K||!a.move.captures.length||a.runtime.attack)&&!u.pose.fall)u.pose.rotation=0;u.pose.sx=1;u.pose.sy=1;}
    }
    u.pose.bank=body;
   }
  }
 }
 if(bodyRuntime&&animation?.rookFrom&&animation.rookLocal!=null&&poses.has(animation.move.castle.from)){const a=animation,body=bodyRuntime.action(a.rookRuntime,a.rookLocal,a.rookWalk);if(body)poses.get(a.move.castle.from).pose.bank=body;}
 // A figure at rest with no runtime frame yet: its still picture.
 if(characterRuntime)for(const [sq,u] of poses)if(!u.pose.bank&&!u.pose.clip&&!u.fx){const bare=lazySheets&&sheetless(u.value);if(bare||!u.extension&&!u.pose.angle&&!(animation&&!animation.effect&&animation.move.from===sq)){const still=bare?stillImage(u.value)?.body:stillBody(u.value);if(still)u.pose.still=still;}}
 bodyFrames=[...poses].filter(([,u])=>u.pose.bank).map(([square,u])=>({square,bank:u.pose.bank.bank,sourceSha256:u.pose.bank.sourceSha256,sourceBankSha256:u.pose.bank.sourceBankSha256,opacity:u.opacity,struck:!!u.fx?.ranged,time:u.pose.bank.time,foot:{...u.pose.foot},pivot:[...u.pose.bank.pivot],scale:u.pose.bank.scale}));
 const ordered=[...poses].sort((a,b)=>a[1].pose.foot.y-b[1].pose.foot.y);
 if(animation&&!animation.effect){const i=ordered.findIndex(([sq])=>sq===animation.move.from);ordered.push(...ordered.splice(i,1));}
 // Castling: a rook passing on the near side of the king stands in front of him.
 if(animation?.rookFrom){const i=ordered.findIndex(([sq])=>sq===animation.move.castle.from);if(i>=0&&ordered[i][1].pose.foot.y>ordered.at(-1)[1].pose.foot.y)ordered.push(...ordered.splice(i,1));}
 // 'over' markers are drawn one screen row at a time, after that row's figures: a marker sits on its
 // own square's figure, and a tall figure standing in front of it (a lower row) covers it.
 let overRow=0;
 const over=last=>{for(;overRow<=last;overRow++){decorate?.(ctx,api,'over',overRow);animation?.effect?.draw(ctx,api,'over',overRow,effectTime);}};
 // A piece thrown into the air (a king's capture whose death has an `above` time) is drawn in two parts once
 // it leaves the ground: what stays on the floor in its own place ('back'), the piece itself over every figure ('front').
 const late=[];
 // Each figure's final pose first (a king's effect may change his: Stratus floats, Shadow has his own sheet, the
 // ivory Spirit lights his floor), then every pool on the floor before any figure: a shadow drawn after
 // a figure would darken it. A figure with its own effect (unit.fx) has its shadow fade as the effect takes it.
 const kingFxOf=new Map();
 for(const [sq,unit] of ordered)if(typeOf(unit.value)===K){const fx=kingEffect(sq,unit,time);if(fx)kingFxOf.set(sq,fx);}
 if(animation?.theme==='stratus'){const actor=poses.get(animation.move.from),victim=poses.get(animation.move.captures[0]),pose=kingFxOf.get(animation.move.from)?.pose??actor?.pose;const shape=pose&&bankShape(pose);if(shape&&victim?.fx?.death)victim.fx.death.king=shape;}
 if(fall)demise.floor(ctx,fall);
 if(lively.atmosphere)for(const [sq,unit] of ordered){const fade=fxFade(unit.fx);if(fade>0)contactShadow(ctx,unit.value,kingFxOf.get(sq)?.pose??unit.pose,unit.opacity*fade,sq);}
 for(const [sq,unit] of ordered){
  if(!animation||animation.effect)over(Math.floor((unit.pose.foot.y-40-PAD)/TILE)-1);
  const fx=kingFxOf.get(sq);
  if(fx){kingFx.back(ctx,fx);fxDrawn.push(fx.design);}
  // (above: a time, or a test of the death's own state: the piece is clear of the king or over his head.)
  const death=unit.fx?.death,above=death&&DEATHS[death.theme].above;
  if(above!=null&&death.t>=0){
   // Drawn in two parts from the strike on: its own place, and over every figure ('above': the piece too).
   const up=typeof above==='function'?above({...death,size:SIZE,headroom}):death.t>=above,d2={...death,above:up};
   drawPiece(ctx,unit.value,unit.pose,unit.opacity,unit.extension,{death:{...d2,part:'back'}});
   late.push(()=>drawPiece(ctx,unit.value,unit.pose,unit.opacity,unit.extension,{death:{...d2,part:'front'}}));
  }else {let drawn=fx?.pose??unit.pose;if(fx&&drawn.fall&&kingFx.onFigure(fx.design))drawn={...drawn,fall:{...drawn.fall,overlay:(g,up)=>kingFx.front(g,{...fx,pose:up})}};const ice=!drawn.fall&&!drawn.lying&&frozen?.has(sq)?{frozen:true}:null;drawPiece(ctx,unit.value,drawn,unit.opacity,unit.extension,unit.fx??ice,false);if(sq===selected&&!animation&&idleReady&&drawn.bank)lastSelectedBody={square:sq,value:unit.value,body:drawn.bank,pose:{...unit.pose,foot:{...unit.pose.foot}}};}
  if(fx&&!((fx.pose.fall||fx.pose.lying)&&kingFx.onFigure(fx.design)))kingFx.front(ctx,fx);
 }
 const smokeDt=Math.max(0,Math.min(.05,(time-smokeTime)/1000));smokeTime=time;
 if(reducedMotion)smokeStreams.clear();
 else if(bodyRuntime)for(const [sq,u] of ordered)if(typeOf(u.value)===A&&u.pose.bank&&!(u.fx?.death?.t>60)){
  let smoke=smokeStreams.get(sq);if(!smoke){smoke=bodyRuntime.smoke();if(smoke)smokeStreams.set(sq,smoke);}
  if(smoke){const body=u.pose.bank,point=body.effectAnchor?bankPointToWorld(body,u.pose.foot,body.effectAnchor):world(archer.muzzle(u.pose.angle,colorOf(u.value)),u.pose,A);smoke.tick(smokeDt,[point.x,point.y],.65*body.scale*body.unitHeight/640);smoke.draw(ctx);}
 }
 for(const draw of late)draw();
 kingSince=nextSince;
 for(const effect of effects)effect();
 if(shot)bolt(ctx,shot.start,shot.end,shot.t,shot.scale);
 if(hit)impact(ctx,hit.point,hit.t,hit.scale);
 if(fall)demise.over(ctx,fall);
 over(7);
 if(daylight?.onCaptureVictim)lastPoses=poses;
 ctx.restore();
 return selectedIdle&&(!progressiveArt||breathing||!!poses.get(selected)?.pose.bank);
}
function drawEncounter(a,t) {
 closeup.panel.hidden=false;closeup.title.textContent=`${['Ivory','Charcoal'][colorOf(a.value)]} Archer · ${sqName(a.move.from)} → ${sqName(a.move.captures[0])}`;
 const detail=closeup.ctx;detail.clearRect(0,0,900,480);
 const victimPose={foot:{x:665,y:445},scale:specs[typeOf(a.victim)].scale*3,facing:-1,angle:0};
 const target=world(specs[typeOf(a.victim)].hit,victimPose,typeOf(a.victim));
 const actor=aimed(a.value,{foot:{x:205,y:445},scale:.34,facing:1,angle:0},target);
 const angle=actor.angle*ease(t/160)-(t>180&&t<500?Math.sin((t-180)/320*Math.PI)*.025:0);
 drawPiece(detail,a.victim,victimPose,1-clamp((t-440)/180,0,1));
 drawPiece(detail,a.value,{...actor,angle});
 bolt(detail,world(archer.muzzle(actor.angle,colorOf(a.value)),actor,A),target,(t-180)/260,1.5);
 impact(detail,target,(t-440)/260,1.5);
}
 function tick(realTime) {
  if(disposed)return;
  const time=sceneTime(realTime);
  frame=0;const dt=previousTime?Math.min((time-previousTime)/1000,.05):1/60;previousTime=time;
  const wanted=animation?null:desiredPose();
  if(wanted){aimFacing=wanted.facing;aimAngle+=(wanted.angle-aimAngle)*(reducedMotion?1:1-Math.exp(-14*dt));if(Math.abs(wanted.angle-aimAngle)<.0001)aimAngle=wanted.angle;}
  const a=animation;
  if(!a&&pendingIdle){
   const p=pendingIdle,exit=position.board[p.square]===p.value&&fallen?.sq!==p.square?bodyRuntime?.idleExit(characterOf(p.value),armyOf(p.value),p.body):null;
   pendingIdle=null;if(exit&&exit(1)?.url!==p.body.url)idleOut={...p,exit,start:time};else bodyRuntime?.releaseIdle();
  }
  if(idleOut&&time-idleOut.start>=200){const reselected=idleOut.square===selected;idleOut=null;if(!reselected)bodyRuntime?.releaseIdle();}
  if(a?.exitReady&&!a.rewind){
   a.exitStart??=time;
   if(time-a.exitStart>=200){const prepared=a.exitReady.prepared;a.exitReady=null;a.exitBody=null;startPrepared(a,prepared,time);bodyRuntime.releaseIdle();}
  }
  if(daylight&&!reducedMotion&&a&&!a.done&&!a.preparing&&a.move.captures.length)captureContact(a,time);
  if(fallen?.onImpact&&fallMs(time)>=IMPACT){
   const {sq,onImpact}=fallen;fallen.onImpact=null;onImpact(sq);
  }
  if(a?.effect&&!a.hits&&!a.done&&!a.contacted&&(time-a.start)>=a.duration*a.speed*.62){a.contacted=true;if(a.move.captures.length)a.onContact?.();}
  if(animation!==a){wake();return;}
  const turnEndpoint=!a?.rewind&&a?.runtime?.movement?.kind==='move'&&a.runtime.beforeMs>0&&!a.turnEndpointDrawn&&(time-a.start)/a.speed>=a.runtime.beforeMs;
  if(turnEndpoint){a.start=time-a.runtime.beforeMs*a.speed;a.turnEndpointDrawn=true;a.drawingTurnEndpoint=true;}
  const startpoint=!turnEndpoint&&!a?.rewind&&a?.runtime?.movement&&!a.movementStarted&&(time-a.start)/a.speed>=a.runtime.beforeMs;
  if(startpoint){a.start=time-a.runtime.beforeMs*a.speed;a.movementStarted=true;a.drawingMovementStart=true;}
  const endpoint=!a?.rewind&&a?.runtime?.movement&&!startpoint&&!a.movementEndpoint&&(time-a.start)/a.speed>=a.runtime.beforeMs+a.actionDuration;
  if(endpoint){a.start=time-(a.runtime.beforeMs+a.actionDuration)*a.speed;a.movementEndpoint=true;a.drawingMovementEndpoint=true;}
  if(a&&!a.done&&a.rewind&&time>=a.rewind.end){a.done=true;a.resolve(true);}
  else if(a&&!a.done&&!a.preparing&&!endpoint&&!a.rewind&&(time-a.start)>=a.duration*a.speed){a.done=true;a.resolve(true);}
  const selectedIdle=render(time);
  if(turnEndpoint)a.drawingTurnEndpoint=false;
  if(startpoint){a.drawingMovementStart=false;a.runtime.releaseMovementStart?.();}
  if(endpoint){a.drawingMovementEndpoint=false;a.runtime.releaseMovement?.();}
  if(a?.done)a.runtime?.releaseFallback?.();
  if(labels)drawLabels();
  if(frames===1)requestAnimationFrame(()=>{
   if(disposed)return;
   const loads=firstFrameLoads;firstFrameLoads=null;loads?.();
   if(!reducedMotion)loadClips();
   if(characterRuntime){
    const start=()=>{if(disposed||bodyRuntime)return;bodyRuntime=createCharacterRuntime({wake:()=>wake(),drawnEffects:['queen'],lateEffects:RANGED});void bodyRuntime.ready().then(()=>{if(!disposed)return warmBodies();}).then(()=>{bodyWarm=true;loadClips();});};
    startBodyRuntime=start;globalThis.addEventListener('pageshow',onPageShow);
    if(document.readyState&&document.readyState!=='complete')globalThis.addEventListener('load',start,{once:true});else start();
   }
  });
  if(pausedTime!=null)return;
  if((a&&!a.done&&(!a.preparing||a.exitReady||a.rewind))||(wanted&&aimAngle!==wanted.angle)||(fallen&&fallMs(time)<DEMISE)||time<awakeUntil||poolsGliding||clipShown||idleOut)wake(false);
  else{previousTime=0;if(lively.ambient&&lively.idle&&!reducedMotion&&position.board.some(Boolean)){clearTimeout(idleTimer);idleTimer=setTimeout(()=>wake(false),ambientIdles.size?33:250);}else if((selectedIdle&&(daylight||bodyRuntime?.has(characterOf(position.board[selected]),armyOf(position.board[selected]))))||time<passiveUntil&&(selectedIdle||fxDrawn.length||pawnsAtRest)){clearTimeout(idleTimer);idleTimer=setTimeout(()=>wake(false),33);}} // Passive effects draw at ~30 fps for five seconds after a change.
 }
 function idling(){return lively.idle&&!reducedMotion&&!animation&&selected!==null&&!!position.board[selected]&&fallen?.sq!==selected;}
 function drawLabels() {
  ctx.save();ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  for(let sq=0;sq<64;sq++){const v=position.board[sq];if(!v||animation)continue;const p=foot(sq),x=p.x+TILE*.36,y=p.y-TILE*.12;
   ctx.fillStyle=colorOf(v)?'#2f3331':'#f4efe0';ctx.strokeStyle=colorOf(v)?'#c9cdc8':'#4b4a3c';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.fill();ctx.stroke();
   ctx.fillStyle=ctx.strokeStyle;ctx.fillText(pieces.LETTERS?.[typeOf(v)]??'',x,y+1);}
  ctx.restore();
 }
 function wake(changed=true){if(disposed)return;if(changed)passiveUntil=sceneTime()+5000;if(ready&&!frame)frame=requestAnimationFrame(tick);}
 function releasePrepared(prepared){prepared?.releaseMovementStart?.();prepared?.releaseMovement?.();prepared?.releaseFallback?.();}
 function cancelAnimation(a){endContactHold();a.prepareController?.abort();releasePrepared(a.runtime);releasePrepared(a.rookRuntime);releasePrepared(a.exitReady?.prepared);if(!a.done)a.resolve(false);}
 // A move is over: a king's effect on the square he moved from starts again from nothing if he is there next
 // (he stayed, as with Death Touch, or came back); its fade-out during the move stays seamless.
 function endMove(keepSource=false){
  selectionGeneration++;pendingIdle=null;idleOut=null;lastSelectedBody=null;idleReady=false;bodyRuntime?.releaseIdle();
  if(animation){const {from,to}=animation.move;if(glides.has(from)&&from!==to){glides.set(to,glides.get(from));glides.delete(from);}cancelAnimation(animation);if(!keepSource)kingSince.delete(animation.move.from);if(animation.move.swap)kingSince.delete(animation.move.to);}
  animation=null;
 }
 function reserveSelected(sq){
  if(lively.ambient||sq==null||reducedMotion||!bodyRuntime||!position.board[sq]||!LARGE_IDLE.has(characterOf(position.board[sq])))return;
  const value=position.board[sq],generation=++selectionGeneration;void bodyRuntime.reserveIdle(characterOf(value),armyOf(value)).then(ok=>{if(ok&&generation===selectionGeneration&&selected===sq&&position.board[sq]===value&&!disposed&&!reducedMotion){idleReady=true;wake();}});
 }
 function startPrepared(a,prepared,now){
  const useBaseGait=()=>{const gait=GAIT_OF[ART[typeOf(a.value)]];if(!gait)return;const dx=a.to.foot.x-a.from.foot.x,dy=a.to.foot.y-a.from.foot.y;a.type='gait';a.gait=gait;a.lean=.35+.65*Math.abs(dx)/(Math.hypot(dx,dy)||1);a.squares=Math.max(Math.abs((a.move.to&7)-(a.move.from&7)),Math.abs((a.move.to>>3)-(a.move.from>>3)));a.actionDuration=GAITS[gait].duration(a.squares);a.legacyDuration=a.actionDuration;a.duration=a.actionDuration;};
  if(!prepared){if(!reducedMotion&&(a.type==='move'||a.type==='gait')&&a.move.from!==a.move.to)useBaseGait();else a.bodyUnavailable=true;}
  if(prepared&&!reducedMotion){
   a.runtime=prepared;a.legacyDuration=a.duration;a.actionDuration=prepared.attack?.durationMs??a.duration;
   const painted=prepared.movement?.kind==='move'&&(a.type==='move'||a.type==='gait')&&a.move.from!==a.move.to;
   const distance=painted?Math.hypot((a.move.to&7)-(a.move.from&7),(a.move.to>>3)-(a.move.from>>3)):0;
   const pace=painted?paintedPace(distance,prepared.movement.durationMs,walkStride(prepared.movement)):null;
   if(painted&&!pace){prepared.releaseMovementStart?.();prepared.releaseMovement?.();prepared.movement=null;}
   if(!prepared.attack&&!prepared.movement&&(a.type==='move'||a.type==='gait')&&a.move.from!==a.move.to){
    prepared.before=[];prepared.after=[];prepared.beforeMs=0;prepared.afterMs=0;
    useBaseGait();
   }
   if(pace){
    a.squares=distance;
    a.type='gait';a.gait='paintedWalk';a.lean=0;
    a.actionDuration=pace.duration;a.legacyDuration=a.actionDuration;
    prepared.movementRate=pace.rate;
   }
   a.contactTime=prepared.attack?(prepared.attack.contactMs??prepared.attack.durationMs*.45):contactTime(a);
   if(prepared.attack&&!prepared.effect)setStance(a,prepared.attack);
   if(a.bites)a.duration=a.actionDuration+prepared.beforeMs+prepared.afterMs;
   if(prepared.effect){if(characterOf(a.value)==='queen')prepared.effect=queenThorns.effect(prepared.effect);prepared.release=prepared.attack.beatTimes.release??a.contactTime;a.contactTime=prepared.release+prepared.effect.contactMs;prepared.ranged=rangedPlan(characterOf(a.value),prepared.attack,prepared.release);a.actionDuration=(prepared.ranged?.end??Math.max(prepared.attack.durationMs,prepared.release+prepared.effect.player.durationMs))+(a.move.from===a.move.to?0:420);}
   if(a.theme&&prepared.attack)a.actionDuration=kingActionMs(a.actionDuration,a.contactTime);
   a.duration=a.actionDuration+prepared.beforeMs+prepared.afterMs;
  }
  if(a.rookFrom)planRook(a);
  if(a.targetMs)a.speed=a.pace*a.targetMs/a.duration;
  a.preparing=false;a.start=now;a.onStart?.();a.onStart=null;
 }
 // Castling: the rook walks round the king on a curve toward the board's middle, so neither passes through the other.
 const ROOK_ROUND=.62,ROOK_SETTLE=260;
 function planRook(a){
  const prepared=a.rookPrepared,squares=Math.abs((a.move.castle.to&7)-(a.move.castle.from&7))+.3;
  const pace=prepared?.movement?.kind==='move'?paintedPace(squares,prepared.movement.durationMs,walkStride(prepared.movement)):null;
  if(pace){prepared.movementRate=pace.rate;a.rookRuntime=prepared;a.rookWalk=pace.duration;a.rookEnd=prepared.beforeMs+pace.duration+prepared.afterMs;}
  else{releasePrepared(prepared);a.rookRuntime=null;a.rookWalk=GAITS.glide.duration(squares)*1.5;a.rookEnd=a.rookWalk;}
  a.duration=Math.max(a.duration,a.rookEnd+ROOK_SETTLE);
 }
 function castleRook(a,rook,ms){
  if(a.rookWalk==null)planRook(a);
  const r=a.rookRuntime,before=r?.beforeMs??0,local=ms-before,u=local<=0?0:local>=a.rookWalk?1:r?paintedTravel(local,a.rookWalk,r.movementRate,r.movement.frames,r.movement.durationMs):ease(local/a.rookWalk);
  const ground=mix(a.rookFrom.foot,a.rookTo.foot,u),inward=Math.sign(SIZE/2-a.rookFrom.foot.y)||-1;
  rook.pose={...(u<1?a.rookFrom:a.rookTo),foot:{x:ground.x,y:ground.y+inward*Math.sin(Math.PI*u)*TILE*ROOK_ROUND}};
  a.rookLocal=r?local:null;
 }
 // Body banks keep their recorded timing; the separate effect meets the body's contact drawing.
 function effectTimeAt(a,t){
  if(!a.runtime?.attack)return t;
  const hit=contactTime(a);
  return t<a.contactTime?t/a.contactTime*hit:hit+(t-a.contactTime)/(a.actionDuration-a.contactTime)*((a.legacyDuration??a.duration)-hit);
 }
 function contactTime(a){const duration=a.legacyDuration??a.actionDuration??a.duration;return a.type==='pound'?rook.SLAMS[1]:a.type==='spin'?SPIN.contact:a.type==='blow'?a.timing.strike:a.type==='chain'?CHAIN_STEP*.36:a.type==='slash'?bishop.CONTACT_MS:a.type==='hammer'?court.SMASH.chop[1]:a.type==='pawn'?910:a.type==='ogre'?780:a.type==='knight'?duration*knight.LANDING:a.type==='paladin'?duration*CHARGE_CONTACT:a.type==='advance'?duration*.5:a.type==='beam'?court.BEAM.apart[0]:440;}
 // Each Beast bite has its own contact frame. Other attacks have one contact for all victims.
 function captureContact(a,time){
  const i=a.hits.length,bite=a.bites?.[i],squares=a.type==='chain'?a.move.captures.slice(i,i+1):i?[]:a.move.captures;
  if(!squares.length)return;
  const at=a.effect?a.duration*.62:(a.runtime?.beforeMs??0)+(bite?bite.start+bite.turnMs+bite.contact:a.type==='chain'?(i+.36)*CHAIN_STEP:a.contactTime??contactTime(a));
  if(time<a.start+at*a.speed)return;
  a.start=time-at*a.speed;
  contactFrame=time;
  try{
   let soundHandled=false;
   for(const square of squares){
    const value=position.board[square],handler=daylight.onCaptureVictim;
    const hit={square,time,replace:false};
    a.hits.push(hit);
    if(value&&handler){
     const bounds=canvas.getBoundingClientRect(),scale=bounds.width/SIZE,{col,row}=cell(square),box=api.figureBox(value,square);
     const rect=new DOMRectReadOnly(bounds.left+(PAD+col*TILE)*scale,bounds.top+(headroom+PAD+row*TILE)*scale,TILE*scale,TILE*scale);
     handler(square,characterOf(value)??'workshop',armyOf(value),(box.foot-box.top)*scale,rect,()=>{
      if(animation!==a||a.done)return false;
      hit.replace=true;wake(false);return true;
     });
    }
    if(animation!==a)return;
    soundHandled=daylight.onCaptureContact?.(square,true)===true||soundHandled;
    if(animation!==a)return;
   }
   if(!a.contacted){a.contacted=true;a.onContact?.(soundHandled);onStatus('Hit. Recovering…');}
   if(animation!==a)return;
   if(daylight.hold)daylight.hold(45);
   else {pause();contactTimer=setTimeout(endContactHold,55);}
  }finally{contactFrame=null;}
 }
 // Melee strikes: time since the blow in the clock of the painted body (or the old sprite's), and until when the victim may stay.
 const BOARD_X={minX:PAD+6,maxX:SIZE-PAD-6};
 function sinceContact(a,t,elapsed){
  const painted=!!a.runtime?.attack,hit=painted?a.contactTime:contactTime(a),since=(painted?elapsed:t)-hit;
  return {since,life:(painted?a.actionDuration:a.legacyDuration??a.duration)-hit,fx:painted?afterglow(a,hit):since};
 }
 // A painted blow's dust, chips and cracks run past the attack's last drawing, on into the turn back. They end with
 // the animation, or they would stand still in the air and then vanish when it ends. (fx-melee.mjs: at most 560 ms.)
 function afterglow(a,hit){
  const ms=(frameTime-a.start)/a.speed-(a.runtime.beforeMs??0)-hit;
  return ms<0?ms:ms*Math.max(1,560/(a.actionDuration-hit+(a.runtime.afterMs??0)));
 }
 // Where the blow lands. The painted body's weapon sets it (setStance); the old sprite strikes the victim's hit point.
 function strikeOf(a){
  if(a.strike)return a.strike;
  const target=a.target??a.victimFoot??a.to.foot,from=a.from.foot,l=Math.hypot(target.x-from.x,target.y-from.y)||1;
  return a.strike={point:target,body:target,dir:{x:(target.x-from.x)/l,y:(target.y-from.y)/l}};
 }
 function setStance(a,bank){
  if(a.type==='chain')return setBites(a);
  const square=a.move.shove?.from??a.move.captures[0],v=a.victim,kind=a.type;
  if(square==null||!v||!['slash','hammer','pound','pawn','knight','ogre'].includes(kind))return;
  const reach=strikeReach(bank,bankScale(bank));if(!reach)return;
  const vf=foot(square),h=figureHeight(characterOf(v)),s=strikeStance(kind,a.from.foot,vf,h,reach,{minX:PAD+20,maxX:SIZE-PAD-20});
  a.strike={...s,body:{x:vf.x,y:vf.y-h*.55}};
  if(kind==='pound')a.stop=s.stance;else if(kind!=='knight')a.approach=s.stance;
 }
// A chain's bites on the painted body's clock: one attack each, with the turn between them.
 function setBites(a){
  const attacks=a.runtime.chain??[{attack:a.runtime.attack,turn:[],turnMs:0}];let start=0,from=a.from.foot;
  a.bites=a.move.captures.map((square,i)=>{
   const {attack,turnMs}=attacks[i],victim=position.board[square],vf=foot(square),h=figureHeight(victim?characterOf(victim):'beast');
   const s=strikeStance('chain',from,vf,h,strikeReach(attack,bankScale(attack)),{minX:PAD+20,maxX:SIZE-PAD-20});
   const bite={square,from,land:vf,start,turnMs,duration:attack.durationMs,contact:attack.contactMs??attack.durationMs*.45,...s,bite:{x:(s.point.x+vf.x)/2,y:(s.point.y+vf.y-h*.55)/2}};
   start+=turnMs+attack.durationMs;from=vf;return bite;
  });
  a.actionDuration=start;
 }
 function plan(move,speed,gait=null) {
 const value=position.board[move.from],from=poseFor(value,move.from),to=poseFor(value,move.to),victimSquare=move.swap?move.to:move.shove?.from??move.captures[0],victim=position.board[victimSquare];
 const base={move,value,from,to,victim,start:sceneTime(),speed,contacted:false};
 if(move.castle&&!reducedMotion&&position.board[move.castle.from]){base.rookValue=position.board[move.castle.from];base.rookFrom=poseFor(base.rookValue,move.castle.from);base.rookTo=poseFor(base.rookValue,move.castle.to);}
 // A file capture stands where the painted attack reaches the target; the feet stay on the board.
 const aim=victim&&!move.swap&&!reducedMotion?foot(victimSquare):null,reach=aim&&aim.x===from.foot.x&&aim.y!==from.foot.y?STRAIGHT_REACH[characterOf(value)]?.[aim.y<from.foot.y?'N':'S']:undefined;
 if(reach)from.facing=reach;
 const onBoard=p=>({...p,x:clamp(p.x,PAD+20,SIZE-PAD-20)});
 if(reducedMotion){base.type='move';base.duration=(move.from===move.to?0:420)+(move.captures.length?150/speed:0);}
 else if(move.swap){base.type='swap';base.duration=1100;base.partner=poseFor(victim,move.to);base.partnerEnd=poseFor(victim,move.from);}
 else if(typeOf(value)===N){base.type='knight';base.duration=knight.DURATION;from.facing=Math.sign(to.foot.x-from.foot.x);}
 else if(typeOf(value)===L&&victim){
  const target=world(specs[typeOf(victim)].hit,poseFor(victim,victimSquare),typeOf(victim)),dx=target.x-from.foot.x;
  const pose={...from,facing:reach||(Math.abs(dx)>1?Math.sign(dx):sideFacing(value))},contact=world(court.hammerFace(colorOf(value),court.SMASH.down),pose,L),approach={x:pose.foot.x+target.x-pose.facing*12-contact.x,y:pose.foot.y+target.y-contact.y};
  Object.assign(base,{type:'hammer',duration:court.SMASH.duration,shakeAt:court.SMASH.chop[1],target,pose,victimFoot:foot(victimSquare),approach:reach?onBoard(approach):approach});
 }
 else if(typeOf(value)===L){base.type='paladin';base.duration=court.figures.paladin.duration;from.facing=Math.sign(to.foot.x-from.foot.x)||sideFacing(value);if(victim)base.target=world(specs[typeOf(victim)].hit,poseFor(victim,victimSquare),typeOf(victim));}
 else if(!victim){
  const dx=to.foot.x-from.foot.x,dy=to.foot.y-from.foot.y;from.facing=dx?Math.sign(dx):sideFacing(value);
  gait=gait??(lively.moves?GAIT_OF[ART[typeOf(value)]]:null);
  if(GAITS[gait]){
   const squares=Math.max(Math.abs((move.to&7)-(move.from&7)),Math.abs((move.to>>3)-(move.from>>3)));
   // Lean fully into a sideways move, less when walking up or down the board.
   Object.assign(base,{type:'gait',gait,squares,duration:GAITS[gait].duration(squares),lean:.35+.65*Math.abs(dx)/(Math.hypot(dx,dy)||1)});
  }else{base.type='move';base.duration=420;}
 }
 else{
  const target=world(specs[typeOf(victim)].hit,poseFor(victim,victimSquare),typeOf(victim));
  const pose=aimed(value,from,target);if(reach)pose.facing=reach;Object.assign(base,{target,pose});
  if(typeOf(value)===O){
   base.type='ogre';base.duration=1600;
   const contact=world(ogre.palmAt(colorOf(value),ogre.PUSH),pose,O);
   base.approach={x:pose.foot.x+target.x-contact.x,y:pose.foot.y+target.y-contact.y};
   base.victimPose=poseFor(victim,victimSquare);
   if(move.shove)base.pushedTo=poseFor(victim,move.shove.to);
  }else if(typeOf(value)===P){
   base.type='pawn';base.duration=1630;
   const contact=world(pawn.tipAt(pose.angle,colorOf(value),pawn.THRUST),pose,P);
   base.approach={x:pose.foot.x+target.x-contact.x,y:pose.foot.y+target.y-contact.y};
  }else if(typeOf(value)===B){
   base.type='slash';base.duration=bishop.SLASH.duration;
   const contact=world(bishop.tipAt(bishop.SLASH.contact,colorOf(value)),pose,B);
   // Strike the near edge of the victim so the two figures overlap less.
   base.approach={x:pose.foot.x+target.x-pose.facing*12-contact.x,y:pose.foot.y+target.y-contact.y};
  }else if(typeOf(value)===S){
   // Beast chain: bite each victim in order, finishing on the last one.
   base.type='chain';base.duration=move.captures.length*CHAIN_STEP+120;from.facing=pose.facing;
  }else if(typeOf(value)===R){
   // Stand so the tower base lands just short of the victim's feet.
   const victimFoot=foot(victimSquare),away=Math.sign(victimFoot.x-from.foot.x)||from.facing,stand={...pose,facing:away};
   const base0=world(rook.towerBase(colorOf(value),0),stand,R);
   Object.assign(base,{type:'pound',duration:rook.POUND.duration,victimFoot,pose:stand,stop:onBoard({x:victimFoot.x-(base0.x-stand.foot.x)-away*16,y:victimFoot.y+2})});
  }else if(typeOf(value)===Q){
   const victimFoot=foot(victimSquare),away=Math.sign(victimFoot.x-from.foot.x)||sideFacing(value);
   Object.assign(base,{type:'spin',duration:SPIN.duration,victimFoot,stop:stopPoint(from.foot,victimFoot,78,sideFacing(value)),away});
  }else if([K].includes(typeOf(value))){
   // With themed captures (setLively captures) the victim dies the capturing king's way (king-captures.mjs);
   // Death Touch (the king stays on his square, to === from) strikes from where he stands.
   const name={[K]:'king'}[typeOf(value)],victimFoot=foot(victimSquare),design=kings[colorOf(value)];
   const theme=lively.captures&&THEMED.includes(design)?design:null,timing=theme?KING_BLOW:BLOW,touch=theme&&move.to===move.from;
   Object.assign(base,{type:'blow',blow:name,theme,timing,duration:timing.duration,victimFoot,victimShape:theme?shapeOf(victim,victimSquare):null,kingShape:theme?shapeOf(value,move.from):null,stop:touch?from.foot:onBoard(stopPoint(from.foot,victimFoot,blows[name].gap,from.facing)),away:Math.sign(victimFoot.x-from.foot.x)||from.facing,shakeAt:name==='rook'?BLOW.strike:null});from.facing=pose.facing;
  }else if(typeOf(value)===M){
   Object.assign(base,{type:'beam',duration:court.BEAM.duration,victimFoot:foot(victimSquare)});from.facing=pose.facing;
  }else if(!ART[typeOf(value)]){base.type='advance';base.duration=newMotions[typeOf(value)].DURATION;from.facing=pose.facing;}else{base.type='archer';base.duration=1000;base.closeup=pose.outside&&!!closeup;base.away=Math.sign(target.x-from.foot.x)||sideFacing(value);}
 }
 return {base,verb:base.type==='move'||base.type==='gait'?'Moving…':base.type==='swap'?'Trading places…':base.type==='pound'?'Pounding the ground…':base.type==='spin'?'Spinning up a whirlwind…':base.type==='blow'?(base.theme&&base.theme!=='frost'?'Striking…':blows[base.blow].verb):base.type==='chain'?(move.captures.length>1?`Starting a ${move.captures.length}-bite chain…`:'Lunging to bite…'):base.type==='slash'?'Drawing the dagger…':base.type==='hammer'?(move.selfRemove?'Raising the hammer. This capture will remove both pieces…':'Raising the hammer…'):base.type==='paladin'?(move.selfRemove?'Charging. This capture will remove both pieces…':'Preparing the Paladin’s charge…'):base.type==='advance'?'Advancing to capture…':base.type==='beam'?'Sighting through the goggles…':base.type==='knight'?'Preparing to leap…':base.type==='ogre'?'Bracing for contact…':base.closeup?'Taking aim · attack close-up.':'Taking aim…'};
 }
 const api={
  SIZE,PAD,TILE,headroom,
  get time(){return contactFrame??sceneTime();},
  pause,resume,
  get animating(){return !!animation&&!animation.done;},
  get falling(){return !!fallen&&fallMs(sceneTime())<DEMISE;},
  /** What is playing: a gait name for a quiet move with character, else the animation kind ('move' for the plain slide); null when idle. */
  get playing(){return animation&&!animation.done?animation.gait??animation.type:null;},
  get position(){return position;},
  foot,cell,
  /** Board square under a point in canvas pixels, or null. */
  squareAt(x,y){y-=headroom;const col=Math.floor((x-PAD)/TILE),row=Math.floor((y-PAD)/TILE);if(col<0||col>7||row<0||row>7)return null;return flipped?row*8+(7-col):(7-row)*8+col;},
  // Resolve when the scene can draw. With progressive art, the first frame can use plain squares and tokens.
  load(){afterBoard(()=>demise.prepare());
   const sheets=()=>[...kings.map(design=>kingImage(design).loaded),...Object.keys(ART).filter(type=>+type!==K).map(type=>loadImage(corsImage(),ART_FILES[ART[type]]).then(image=>{art[type]=image;}))],start=()=>{if(disposed)return;ready=true;warmBodies();wake();};
   const redraw=()=>wake(false);
   const loadAfterFrame=()=>{boardReady();for(const sheet of sheets())void sheet.then(redraw,redraw);};
   if(progressiveArt){
    void api.setBoardArt(initialBoardArt??BOARD_ART).catch(redraw);
    firstFrameLoads=loadAfterFrame;start();return Promise.resolve();
   }
   const board=new Promise((resolve,reject)=>{
    // One cold-play budget covers both the response and decode; only the new surface opts in.
    const timer=initialBoardArt?setTimeout(()=>finish(new Error('The board art takes too long.')),5000):null;
    let settled=false;
    const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);boardArt.onload=boardArt.onerror=null;if(error&&initialBoardArt)reject(error);else resolve();};
    boardArt.onload=()=>Promise.resolve().then(()=>boardArt.decode?.()).then(()=>finish(),finish);
    boardArt.onerror=()=>finish(new Error('The board art cannot load.'));
    boardArt.src=initialBoardArt??BOARD_ART;
   }); /* decoded, so the first frame has the stone */
   // lazySheets: the first frame needs only the stone and the rest stills; the legacy sheets (3 MB) load after that frame.
   if(late)return board.then(()=>warmStills()).then(start).finally(()=>{firstFrameLoads=loadAfterFrame;});
   return Promise.all([board,...sheets()]).then(()=>{const stills=warmStills();return stills?stills.then(start):start();}).finally(boardReady);},
  /** New position: ends any finished or running animation. */
  setPosition(next,ice){const a=animation,m=a?.move;frozen=daylight?ice:undefined;
   if(a?.done&&!a.rewind&&!a.effect&&!reducedMotion&&m.from!==m.to&&!m.captures.length&&!m.swap&&!m.shove&&!m.promo&&!m.selfRemove&&!m.power&&typeOf(a.value)===K&&kings[colorOf(a.value)]==='stratus'&&next.board[m.from]===0&&next.board[m.to]===a.value)landed={animation:a,source:position,post:next,sourceEntry:kingSince.get(m.from)};
   else if(landed&&next!==landed.post)landed=null;
   const selectedValue=selected===null?null:position.board[selected],keepIdle=!animation&&idleReady&&selectedValue&&selectedValue===next.board[selected]&&LARGE_IDLE.has(characterOf(selectedValue)),keepSource=!!animation?.rewind?.doneAtSource&&animation.done&&next===position&&position.board[m.from]===animation.value;if(m&&!animation.effect&&smokeStreams.has(m.from)&&next.board[m.to]===position.board[m.from]){const smoke=smokeStreams.get(m.from);smokeStreams.delete(m.from);smokeStreams.set(m.to,smoke);}else if([...position.board].some((v,sq)=>v!==next.board[sq]))smokeStreams.clear();if(!keepIdle)endMove(keepSource);lifted=null;position=next;if(selected!==null&&selectedValue!==position.board[selected])selectedAt=null;aimAngle=0;warmBodies();warmStills();if(!keepIdle)reserveSelected(selected);wake();},
  setSelected(sq,destinations=[],captures=[]){
   const value=sq==null?null:position.board[sq],from=value?foot(sq):null;
   const direction=to=>{const p=foot(to);return facingOf(p.x-from.x,p.y-from.y);};
   const directions=from?[...new Set(destinations.filter(to=>to!==sq).map(direction))]:[],attackDirections=from?[...new Set(captures.filter(to=>to!==sq).map(direction))]:[],key=value?`${sq}:${value}:${directions.join(',')}:${attackDirections.join(',')}`:'';
   if(key!==movePrefetchKey){movePrefetchKey=key;bodyRuntime?.releaseMovePrefetch();if(value&&bodyRuntime)void bodyRuntime.prefetchMoves(characterOf(value),armyOf(value),directions,attackDirections);}
   if(value&&bodyRuntime)void bodyRuntime.warm(characterOf(value),armyOf(value),true);
   if(sq!==selected){
   if(animation?.exitBody)endMove();
   selectionGeneration++;
   const ownIdle=sq!==null&&sq!==idleOut?.square&&!!position.board[sq]&&LARGE_IDLE.has(characterOf(position.board[sq]));
   if(ownIdle){pendingIdle=null;idleOut=null;bodyRuntime?.releaseIdle();}
   else if(!lively.ambient&&idleReady&&lastSelectedBody?.square===selected)pendingIdle=lastSelectedBody;
   else {pendingIdle=null;if(!idleOut)bodyRuntime?.releaseIdle();}
   idleReady=false;lastSelectedBody=null;selected=sq;selectedAt=null;
   reserveSelected(sq);
   const name=sq===null?null:CLIP_OF[typeOf(position.board[sq])];if(name&&lively.idle)loadClips(name);selectedClip=clipReady(name)?name:null;aimAngle=0;aimFacing=sq===null||!position.board[sq]?1:sideFacing(position.board[sq]);}wake();},
  /** Opt-in tell; lift=false shows only the glow. A new position or move clears it. */
  setLifted(sq,lift=true){lifted=sq;liftTell=lift;wake();},
  get lifted(){return lifted;},
  setAim(sq){aimSquare=sq;wake();},
  // (The footprints are kept: no sprite depends on the side shown.)
  setFlipped(on){if(on!==flipped)landed=null;flipped=on;idle.clear();wake();},
  /** [white, black] king designs ('frost' … 'shadow'): each side's king figure. */
  setKings(next){if(next[0]===kings[0]&&next[1]===kings[1])return;if(landed&&next[colorOf(landed.animation.value)]!==kings[colorOf(landed.animation.value)])landed=null;if(animation?.exitBody||animation?.rewind&&next[colorOf(animation.value)]!==kings[colorOf(animation.value)])endMove();const value=selected!==null?position.board[selected]:null,selectedDesign=value?characterOf(value):null,keepIdle=!animation&&idleReady&&LARGE_IDLE.has(selectedDesign)&&next[colorOf(value)]===kings[colorOf(value)];if(!keepIdle){selectionGeneration++;pendingIdle=null;idleOut=null;lastSelectedBody=null;idleReady=false;bodyRuntime?.releaseIdle();}kings=[...next];if(selectedDesign&&selectedDesign!==characterOf(value))selectedAt=null;for(const design of kings){const sheet=()=>kingImage(design).loaded.catch(()=>{});if(late)afterBoard(sheet);else sheet();if(lively.kings)afterBoard(()=>kingFx.has(design));}if(!keepIdle)reserveSelected(selected);wake();},
  get kings(){return [...kings];},
  /** Restart the visible ground loops together for the effects workshop. */
  restartKingGround(){landed=null;const since=sceneTime();for(const entry of kingSince.values()){entry.since=since;entry.offset=0;delete entry.resume;delete entry.lastG;}wake();},
  resetKingEffects(){landed=null;kingSince.clear();wake();},
  /** [white, black] figure URLs for a lab `type` with no painted art (a Workshop design), or null for its lettered token. */
  setFigure(type,urls){
   if(String(urls)===String(figures[type]?.urls??null))return;
   figures[type]=urls&&Object.assign(urls.map(u=>{const i=corsImage();i.onload=wake;i.src=u;return i;}),{urls});
   specs[type]=urls?{...FALLBACK,scale:.12}:FALLBACK;wake();
  },
  /** The king design each side's figure was last drawn with (null: not yet drawn). */
  get drawnKings(){return [...drawnKings];},
  /** size: letter height in board units (default 13); a small board on a phone needs more. */
  setCoords(on,size=13,inset=14){coords=on;coordSize=size;coordInset=inset;wake();},
  setLabels(on){labels=on;wake();},
  setReducedMotion(on){const was=reducedMotion;reducedMotion=on;if(on){ambientIdles.clear();idleClocks.update(0,new Map(),()=>0,false);landed=null;selectionGeneration++;pendingIdle=null;idleOut=null;lastSelectedBody=null;idleReady=false;bodyRuntime?.releaseIdle();}if(on&&(animation?.runtime||animation?.preparing||animation?.rewind||animation?.value&&typeOf(animation.value)===K&&animation.move.captures.length))endMove();if(on)awakeUntil=0;else if(was){loadClips();reserveSelected(selected);}wake();},
  /** Lay the king on `sq` down (null: nobody); animate=false shows it already fallen. speed: as in play (.5 is twice as fast). */
  setFallen(sq,animate=true,rotation=-1.5,speed=1,onImpact=null,painted=false){
   const value=sq==null?0:position.board[sq];
   // (A fall that starts before his painted figure or the dust has loaded ends as the rotated figure: no swap in the open.)
   fallen=sq==null?null:{sq,rotation,speed,painted,onImpact:animate?onImpact:null,start:animate?sceneTime():-Infinity,plain:animate&&!painted&&!(typeOf(value)===K&&lyingArt(kings[colorOf(value)])&&demise.ready)};
   if(animate&&sq!=null&&!painted)demise.prepare();wake();
  },
  /** Backing pixels per board unit (1 = 960 px wide), so the board stays sharp on high-density screens. */
  setResolution(k){if(k===res)return;res=k;canvas.width=fxCanvas.width=Math.round(SIZE*k);canvas.height=fxCanvas.height=Math.round((SIZE+headroom)*k);ctx.setTransform(k,0,0,k,0,0);wake();},
  /**
   * Opt in to quiet-move gaits (moves), the selected figure's idle breath (idle), the stone frame, soft pools
   * and warm light (atmosphere), the kings' idle effects (kings), each king's own death for what he takes
   * (captures) and the resting pawns' small actions (pawns).
   */
  setLively(options){Object.assign(lively,options);if(lively.kings)afterBoard(()=>{for(const design of kings)kingFx.has(design);});wake();},
  /** The king designs whose effects the last frame drew (for checks). */
  get effects(){return [...fxDrawn];},
  /** The clip drawing the last frame showed ({name, frame}), or null (for checks). */
  get clip(){return clipShown&&{...clipShown};},
  /** Resting pawns in the last frame, and how many of them were acting (for checks). */
  get idles(){return [...ambientIdles.keys()];},
  get pawns(){return {resting:pawnsAtRest,acting:pawnsActing};},
  /** Frames drawn so far (for checks). */
  get frames(){return frames;},
  /** The ready body frames the last draw used, for registration checks. */
  get characterFrames(){return bodyFrames;},
  get actionElapsed(){const a=animation;return a&&!a.done&&!a.preparing&&!a.effect?(sceneTime()-a.start)/a.speed:null;},
  get actionTotal(){const a=animation;return a&&!a.done&&!a.preparing&&!a.effect?a.duration:null;},
  get characterExit(){return animation?.exitStart??null;},
  get characterWarmupSettled(){return bodyWarm&&bodyRuntime?.stats.manifestReady&&bodyRuntime.stats.framesLoaded>0&&bodyRuntime.stats.active===0&&bodyRuntime.stats.queued===0;},
  get characterMemory(){return bodyRuntime?.stats??{bytes:0,peakBytes:0,framesLoaded:0,active:0,queued:0,manifestReady:false,manifestLoading:false,manifestPending:false};},
  get characterEffects(){return effectFrames;},
  setDecorate(fn){decorate=fn;wake();},
  redraw(){wake();},
  drawToken,
  /** Swap the board texture; square geometry does not change. A decode failure keeps the old art and rejects. */
  async setBoardArt(url){const next=pageImage();next.src=url;await next.decode();boardArt=next;floorMap=null;framePattern=null;wake(false);},
  /** Draw every frame for the next `ms` (a decoration's own short animation, such as markers appearing). */
  keepAwake(ms){awakeUntil=Math.max(awakeUntil,sceneTime()+ms);wake();},
  /** The figures on `delays` (square: ms) rise `rise` units into place in `ms` each; an empty map or reduced motion ends it. */
  arrive(delays,ms=380,rise=24){arrival=delays.size&&!reducedMotion?{start:sceneTime(),delays,ms,rise,end:Math.max(...delays.values())+ms}:null;if(arrival)awakeUntil=Math.max(awakeUntil,sceneTime()+arrival.end+40);wake();},
  /** A see-through copy of a figure standing on `square` (a move preview); for setDecorate. */
  /** Board-unit bounds {x,foot,top,l,r} of figure `value` standing at rest on `square`; from its height while its frames load. */
  figureBox(value,square){const pose=poseFor(value,square);pose.bank=bodyRuntime?.rest(characterOf(value),armyOf(value))??null;const h=figureHeight(characterOf(value)),{x,y}=pose.foot;return bankShape(pose,typeOf(value))??{x,foot:y,top:y-h,l:x-h*.4,r:x+h*.4};},
  // The painted collapse takes a shot's victim at its contact and starts from this snapshot, so the snapshot is the
  // struck figure lit by its hit-flash (fx-shot.mjs): its own frame and transform, through drawPiece's ranged path.
  momentFigure(square,snapshot){
   const value=position.board[square];
   if(!daylight||!value)return;
   const {x,y}=foot(square),unit=lastPoses?.get(square);
   const body=bodyRuntime?.rest(characterOf(value),armyOf(value))??stillBody(value);
   const figure={x,y:y+headroom,bodyHeight:body?body.scale*body.unitHeight:figureHeight(characterOf(value))};
   const lit=frozen?.has(square)?null:struckFlash(square);
   if((snapshot||lit)&&unit?.value===value){
    const rect={x:x-TILE,y:y+headroom-2*TILE,width:2*TILE,height:2.5*TILE};
    const image=document.createElement('canvas');image.width=rect.width*res;image.height=rect.height*res;
    const out=image.getContext('2d');
    if(out){
     out.setTransform(res,0,0,res,-rect.x*res,(headroom-rect.y)*res);
     drawPiece(out,value,unit.pose,unit.opacity,unit.extension,frozen?.has(square)?{frozen:true}:lit,null);
     figure.from=lit?{image,rect,flash:true}:{image,rect};
    }
   }
   return figure;
  },
  ghost(out,value,square,opacity=.4){if(ready&&value){const pose=poseFor(value,square);pose.bank=bodyRuntime?.rest(characterOf(value),armyOf(value));if(!pose.bank)pose.still=stillBody(value);drawPiece(out,value,pose,opacity);}},
  /** Animate a move on the current position. Resolves true at the final frame, false if cancelled. */
  play(move,{speed=1,onContact=null,onStart=null,gait=null,effect=null,targetMs,finishSwapOnArrival=false}={}){
   if(disposed)return Promise.resolve(false);
   landed=null;lifted=null;
   if(animation)cancelAnimation(animation);
   const {base,verb}=effect?{base:{type:'effect',move,start:sceneTime(),speed,duration:effect.duration,effect},verb:'Playing card…'}:plan(move,speed,gait);
   return new Promise(resolve=>{
    if(bodyRuntime&&!effect&&move.promo)void bodyRuntime.warm(ART[move.promo],armyOf(base.value));
    // A first manifest load still in transfer (manifestPending) is waited for inside the prepare limit: a late manifest
    // no longer slides the still picture at once. A retry after a failed load is not waited for.
    const available=!effect&&!!bodyRuntime&&(bodyRuntime.has(characterOf(base.value),armyOf(base.value))||bodyRuntime.stats.manifestPending);
    if(finishSwapOnArrival&&base.type==='swap'){base.finishSwapOnArrival=true;base.duration*=SWAP_BELLS.arrived;if(targetMs)targetMs*=SWAP_BELLS.arrived;}
    const a=animation={...base,resolve,onContact,onStart,bodyUnavailable:!!bodyRuntime&&!available,targetMs,pace:speed};
    if(daylight&&!reducedMotion&&move.captures.length)a.hits=[];
    if(targetMs)a.speed=speed*targetMs/a.duration;
    onStatus(verb);
    if(idleOut){if(idleOut.square===move.from)pendingIdle=idleOut;idleOut=null;}
    const lastPose=pendingIdle?.pose;
    if(pendingIdle&&pendingIdle.square===move.from&&pendingIdle.value===base.value&&!move.shove&&!move.swap&&!effect&&!reducedMotion&&fallen?.sq!==move.from&&lastPose.foot.x===base.from.foot.x&&lastPose.foot.y===base.from.foot.y&&lastPose.scale===base.from.scale&&!(lastPose.rotation??0)&&(lastPose.sx??1)===1&&(lastPose.sy??1)===1){
     a.exit=bodyRuntime.idleExit(characterOf(base.value),armyOf(base.value),pendingIdle.body);if(a.exit&&a.exit(1)?.url!==pendingIdle.body.url)a.exitBody=pendingIdle.body;
    }
    pendingIdle=null;if(!a.exitBody)bodyRuntime?.releaseIdle();
    if(available&&!effect&&!reducedMotion&&base.type!=='swap'){
     a.preparing=true;
     a.prepareController=new AbortController();
     const target=move.shove?.from??move.captures[0]??move.to,from=foot(move.from),to=foot(target);
     // Castling also waits for the rook's walk, so the two figures set off together.
     const rookPrepared=a.rookFrom?bodyRuntime.prepare(characterOf(a.rookValue),armyOf(a.rookValue),facingOf(a.rookTo.foot.x-a.rookFrom.foot.x,a.rookTo.foot.y-a.rookFrom.foot.y),false,false,a.prepareController.signal):null;
     void Promise.all([bodyRuntime.prepare(characterOf(base.value),armyOf(base.value),facingOf(to.x-from.x,to.y-from.y),!!move.captures.length||!!move.shove,Math.max(Math.abs(to.x-from.x),Math.abs(to.y-from.y))===TILE,a.prepareController.signal,base.type==='chain'&&move.captures.length>1?move.captures.map((sq,i)=>{const p=foot(i?move.captures[i-1]:move.from),q=foot(sq);return facingOf(q.x-p.x,q.y-p.y);}):null),rookPrepared]).then(([prepared,rook])=>{
      if(disposed||animation!==a||a.undoPending||a.rewind){releasePrepared(prepared);releasePrepared(rook);return;}
      a.rookPrepared=rook;
      const first=prepared?.before[0],join=first?(first.reverse?first.bank.frames.at(-1):first.bank.frames[0]):prepared?.rest.frames[0];
      if(a.exitBody&&(!prepared||join?.url===a.exit(1)?.url))a.exitReady={prepared};
      else {a.exitBody=null;bodyRuntime.releaseIdle();startPrepared(a,prepared,sceneTime());}
      wake();
     });
    }else { a.onStart?.(); a.onStart=null; }
    wake();
   });
  },
  prepareUndo(move,source=position){
   if(reducedMotion)return false;
   let a=animation;
   if(landed&&position===landed.post&&source===landed.source&&!a){
    a=landed.animation;
    if(a.move.from!==move.from||a.move.to!==move.to||kings[colorOf(a.value)]!=='stratus')return false;
    const entry=kingSince.get(move.to),old=landed.sourceEntry,now=frameTime;
    const growth=e=>!e?0:e.resume?e.resume.g+(1-e.resume.g)*ease((now-e.resume.start)/900):ease((now-e.since)/900);
    a.landedGrowth={landedG:growth(entry),sourceG:!old?0:old.resume?old.resume.g+(1-old.resume.g)*ease((a.start-old.resume.start)/900):ease((a.start-old.since)/900)};
    if(entry)kingSince.set(move.from,entry);else if(old)kingSince.set(move.from,old);
    position=source;animation=a;a.done=false;landed=null;
   }
   if(!a||a.done||source!==position||a.effect||a.move.from!==move.from||a.move.to!==move.to||a.move.captures.length||a.move.swap||a.move.shove||a.move.promo||a.move.selfRemove||a.move.power||a.move.from===a.move.to||typeOf(a.value)!==K||kings[colorOf(a.value)]!=='stratus')return false;
   a.undoPending=true;a.resolve(false);return true;
  },
  rewindUndo(){
   const a=animation;if(!a?.undoPending)return Promise.resolve(false);
   a.undoPending=false;const now=sceneTime();
   if(a.preparing){
    const elapsed=a.exitStart==null?0:Math.max(0,Math.min(200,frameTime-a.exitStart));
    releasePrepared(a.exitReady?.prepared);a.exitReady=null;
    if(a.exitBody){a.exitStart=now-elapsed;a.rewind={kind:'exit',start:now,end:now+200-elapsed,doneAtSource:true};}
    else a.rewind={kind:'exit',start:now,end:now,doneAtSource:true};
   }else{
    const at=a.landedGrowth?a.start+a.duration*a.speed:Math.max(a.start,Math.min(frameTime,a.start+a.duration*a.speed));
    a.rewind={...a.landedGrowth,kind:'move',at,start:now,end:now+at-a.start,doneAtSource:true};
   }
   return new Promise(resolve=>{a.resolve=resolve;wake();});
  },
  cancel(){
   const a=animation,keep=!!a?.rewind&&position.board[a.move.from]===a.value&&kings[colorOf(a.value)]==='stratus',entry=keep?kingSince.get(a.move.from):null;
   if(Number.isFinite(entry?.lastG))entry.resume={g:entry.lastG,start:sceneTime()};
   if(animation||!idleReady||selected===null){endMove(keep);reserveSelected(selected);}if(closeup)closeup.panel.hidden=true;aimAngle=0;wake();
  },
  dispose(){if(disposed)return;disposed=true;if(startBodyRuntime){globalThis.removeEventListener('pageshow',onPageShow);globalThis.removeEventListener('load',startBodyRuntime);}endMove();bodyRuntime?.dispose();smokeStreams.clear();cancelAnimationFrame(frame);frame=0;decorate=null;},
 };
 return api;
}
