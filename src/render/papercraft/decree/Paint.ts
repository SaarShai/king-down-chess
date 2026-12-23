import * as T from 'three';
import type { PaperBoardScene } from '../PaperBoardScene';
import { squareToWorld, TILE_SIZE } from '../types';
import { StrikeInk } from '../vfx/StrikeInk';
import { arc, type Point } from './path';

/** Load only the art used by this match. Decode and upload before the cast, off its clock. */
export class Paint {
  private readonly textures = new Map<string,T.Texture>();
  private readonly wanted = new Set<string>();
  private readonly screen = new T.Group();
  private readonly layer = new T.Group();
  readonly ink: StrikeInk;
  readonly front: Prints;
  readonly back: Prints;
  readonly portrait: Prints;
  readonly echo: Prints;
  readonly frost: Prints;
  readonly seals: Prints;
  readonly guard: Prints;
  readonly standard: Prints;
  readonly halo: Prints;
  readonly stones: Prints[];
  readonly terrain: Prints;
  readonly mural: Mural;
  readonly focus: Focus;
  private readonly vec = new T.Vector3();
  private readonly inverse = new T.Quaternion();
  private readonly view = new T.Quaternion();
  private readonly eye = new T.Vector3();

  constructor(readonly scene: PaperBoardScene) {
    this.layer.name = 'decree';
    scene.boardGroup.add(this.layer);
    // A drop can be the first move with any ink on the board. Prime its hidden ground sheet too.
    const ink=scene.boardGroup.getObjectByName('ink-sheet') as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial> | undefined;
    if (ink?.material.map) {
      scene.renderer.compile?.(ink,scene.camera,scene.scene);
      scene.renderer.initTexture(ink.material.map);
    }
    this.ink = new StrikeInk(this.layer, scene.camera);
    this.layer.add(this.screen);
    this.screen.scale.setScalar(TILE_SIZE);
    this.mural = new Mural(this.screen);
    this.focus = new Focus(this.screen);
    this.front = new Prints(this.screen, 26, false);
    this.back = new Prints(this.screen, 3, true);
    this.portrait = new Prints(this.screen, 23, false);
    this.echo = new Prints(this.screen, 27, false);
    this.frost = new Prints(this.screen, 21, false);
    this.seals = new Prints(this.screen, 21, false);
    this.guard = new Prints(this.screen, 21, false);
    this.standard = new Prints(this.screen, 21, false);
    this.halo = new Prints(this.screen, 22, false);
    // One print per ply. The reply may lay a different material beside the first.
    const ground = () => {
      const stone = new Prints(this.layer, 1, true);
      stone.mesh.rotation.x = -Math.PI/2;
      stone.mesh.scale.setScalar(TILE_SIZE);
      stone.mesh.position.y = .026;
      return stone;
    };
    this.stones = [ground(),ground()];
    this.terrain = ground();
    scene.requestRender();
  }

  /** Open another match on this board. `ask` loads its art first, so that shared art stays in place. The rest goes. */
  match(ask: () => void) {
    this.wanted.clear();
    ask();
    for (const [url, texture] of this.textures) if (!this.wanted.has(url)) {
      this.textures.delete(url);
      texture.dispose();
    }
  }

  load(url: string, uploaded?: () => void) {
    this.wanted.add(url);
    if (this.textures.has(url)) return;
    const texture = new T.Texture(), image = new Image();
    this.textures.set(url, texture);
    image.decoding = 'async';
    image.src = url;
    void image.decode().then(() => {
      // The match can end during the decode, and the next one can ask for the same art again.
      if (this.textures.get(url) !== texture) return;
      texture.image = image;
      texture.needsUpdate = true;
      this.scene.renderer.initTexture(texture);
      uploaded?.();
      this.scene.requestRender();
    }, () => { if (this.textures.get(url) === texture) this.textures.delete(url); });
  }

  get(url: string) {
    const texture = this.textures.get(url);
    return texture?.image ? texture : null;
  }

  start(atlas: T.Texture | null, portrait: T.Texture | null = null) {
    this.ink.start();
    this.ink.air.at(0,0,0);
    this.orient();
    this.front.start(atlas); this.back.start(atlas);
    this.terrain.start(atlas);
    this.halo.start(atlas);
    this.portrait.start(portrait);
    this.echo.start(null);
    this.mural.hide();
    this.focus.hide();
  }

  orient() {
    this.screen.quaternion.copy(this.layer.getWorldQuaternion(this.inverse).invert().multiply(this.scene.camera.quaternion));
    this.inverse.copy(this.screen.quaternion).invert();
    this.eye.copy(this.scene.camera.position).sub(this.layer.getWorldPosition(this.vec))
      .applyQuaternion(this.view.copy(this.scene.camera.quaternion).invert()).divideScalar(TILE_SIZE);
  }

  /** Camera plane in squares, in the same frame as the board's recoil and depth buffer. */
  point(x: number, y: number, z: number) {
    return this.vec.set(x,y,z).applyQuaternion(this.inverse).divideScalar(TILE_SIZE).clone();
  }

  /** Follow the sight line to the plane of the foreground artwork, including foreshortening. */
  project(point: T.Vector3) {
    const scale = this.eye.z/(this.eye.z-point.z);
    return point.sub(this.eye).multiplyScalar(scale).add(this.eye);
  }

  /** DuelLens pans and magnifies the projection itself. Read its live frame without a layout query. */
  frame() {
    const camera=this.scene.camera, m=camera.projectionMatrix.elements;
    const w=this.eye.z/m[0], h=this.eye.z/m[5];
    return { x:this.eye.x+m[8]*w, y:this.eye.y+m[9]*h, w, h, zoom:m[5]*Math.tan(camera.fov*Math.PI/360) };
  }

  at(square: number) {
    const { x,z } = squareToWorld(square, this.scene.flipped);
    return this.point(x, this.scene.getTileLift(square), z);
  }

  finish() {
    this.ink.finish();
    this.terrain.finish();
    this.halo.finish();
    this.front.finish(); this.back.finish(); this.portrait.finish(); this.echo.finish();
    this.scene.requestRender();
  }

  clear() {
    this.focus.hide();
    this.terrain.hide();
    this.halo.hide();
    this.ink.clear(); this.front.hide(); this.back.hide(); this.portrait.hide(); this.echo.hide(); this.mural.hide();
    this.scene.requestRender();
  }

  dispose() {
    this.layer.removeFromParent();
    this.focus.dispose();
    this.terrain.dispose();
    this.frost.dispose();
    this.seals.dispose();
    this.guard.dispose();
    this.standard.dispose();
    this.halo.dispose();
    this.echo.dispose();
    this.front.dispose(); this.back.dispose(); this.portrait.dispose(); this.mural.dispose();
    this.stones.forEach(s => s.dispose());
    this.ink.dispose();
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
  }
}

// Alpha is applied after the colour conversion, including on the board's linear post pass.
const fragment = `
  uniform sampler2D art;
  varying vec2 st;
  varying float fade;
  void main(){
    vec4 c = texture2D(art,st);
    gl_FragColor = sRGBTransferEOTF(vec4(c.rgb,1.));
    #include <colorspace_fragment>
    gl_FragColor.a = c.a*fade;
  }`;
const vertex = `
  varying vec2 st;
  varying float fade;
  attribute float coverage;
  void main(){
    st = uv; fade = coverage;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }`;

/** One dynamic batch for each depth. A curved jet is a strip of adjoining quads. */
export class Prints {
  private readonly data = new Float32Array(96*4*6);
  private readonly buffer = new T.InterleavedBuffer(this.data,6).setUsage(T.DynamicDrawUsage);
  private readonly geo = new T.BufferGeometry();
  private readonly mat: T.ShaderMaterial;
  readonly mesh: T.Mesh;
  private n = 0;
  private prime = true;
  private depth = 0;

  constructor(group: T.Group, order: number, depthTest: boolean) {
    this.mat = new T.ShaderMaterial({ uniforms: { art: { value: null } }, vertexShader: vertex, fragmentShader: fragment,
      side: T.DoubleSide, transparent: true, depthTest, depthWrite: false });
    this.mat.forceSinglePass = true;
    this.geo.setAttribute('position', new T.InterleavedBufferAttribute(this.buffer,3,0));
    this.geo.setAttribute('uv', new T.InterleavedBufferAttribute(this.buffer,2,3));
    this.geo.setAttribute('coverage', new T.InterleavedBufferAttribute(this.buffer,1,5));
    const indices: number[] = [];
    for (let i=0; i<96*4; i+=4) indices.push(i,i+1,i+2,i,i+2,i+3);
    this.geo.setIndex(indices);
    this.geo.setDrawRange(0,6);
    this.mesh = new T.Mesh(this.geo,this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.onAfterRender = () => {
      this.prime = false;
      if (!this.n) this.mesh.visible = false;
    };
    group.add(this.mesh);
  }

  start(texture: T.Texture | null) {
    this.mat.uniforms.art.value = texture;
    this.n = this.depth = 0;
  }

  plane(depth: number) { this.depth = depth; return this; }

  private point(x: number,y: number,u: number,v: number,a: number) {
    const i = this.n, d = this.data;
    d[i]=x; d[i+1]=y; d[i+2]=this.depth; d[i+3]=u; d[i+4]=v; d[i+5]=a;
    this.n += 6;
  }

  print(cell: number, x: number, y: number, w: number, h: number, angle: number, a: number, shiftU = 0, spanU?: number) {
    if (a<=.001 || this.n+24>this.data.length) return;
    const c = Math.cos(angle)*.5, s = Math.sin(angle)*.5;
    const u = cell<0 ? 0 : (cell%2)*.5+.003+shiftU, v = cell<0 ? 0 : cell<2 ? .503 : .003;
    const span=cell<0 ? 1 : .494;
    const ux = c*w, uy = s*w, vx = -s*h, vy = c*h;
    this.point(x-ux-vx,y-uy-vy,u,v,a);
    this.point(x+ux-vx,y+uy-vy,u+(spanU??span),v,a);
    this.point(x+ux+vx,y+uy+vy,u+(spanU??span),v+span,a);
    this.point(x-ux+vx,y-uy+vy,u,v+span,a);
  }

  /** The reflected card fills the oval glass. Crop wide paintings around their centre. */
  reflection(x:number,y:number,rx:number,ry:number,alpha:number) {
    if (alpha<=.001 || this.n+24*24>this.data.length) return;
    const image=this.mat.uniforms.art.value?.image;
    const span=Math.min(.5,rx/ry*.5*(image ? image.height/image.width : 1));
    const edge=(i:number,side:number)=>{
      const angle=i*Math.PI/24;
      const dx=side*Math.sin(angle),dy=Math.cos(angle);
      this.point(x+rx*dx,y+ry*dy,.5-span*dx,.5+.5*dy,alpha);
    };
    for (let i=0;i<24;i++) {
      edge(i,-1); edge(i,1); edge(i+1,1); edge(i+1,-1);
    }
  }

  /** Join strips on either side of a painted fracture. Coordinates run from the top in cell pixels. */
  split(x:number, y:number, h:number, side:number, angle:number, alpha:number, edge:readonly (readonly [number,number])[]) {
    if (alpha<=.001 || this.n+24*(edge.length-1)>this.data.length) return;
    const c=h*Math.cos(angle), s=h*Math.sin(angle);
    const point=(index:number,outer:boolean)=>{
      const [px,py]=edge[index];
      const u=outer ? (side>0 ? 1 : 0) : px/384, v=py/384;
      const dx=u-.5-.25*side,dy=.5-v;
      this.point(x+c*dx-s*dy,y+s*dx+c*dy,.003+.494*u,.997-.494*v,alpha);
    };
    for (let i=1;i<edge.length;i++) {
      point(i-1,true); point(i-1,false); point(i,false); point(i,true);
    }
  }

  /** Four rigid leaves share three alternating creases. The whole folded print tips on its foot. */
  fold(x:number,y:number,w:number,h:number,t:number) {
    const angle=t*1.487, pitch=t*t*1.39;
    const side=w*Math.cos(angle), pleat=w*.25*Math.sin(angle);
    const c=Math.cos(pitch), s=Math.sin(pitch);
    const corner=(i:number,v:number,a:number)=>{
      const depth=(i%2)*pleat;
      this.depth=depth*c-v*h*s;
      this.point(x+(i*.25-.5)*side,y+v*h*c+depth*s,i*.25,v,a);
    };
    for (let i=0;i<4;i++) {
      const k=i%2 ? 1-t*.35 : 1;
      corner(i,0,k); corner(i+1,0,k); corner(i+1,1,k); corner(i,1,k);
    }
    this.depth=0;
  }

  jet(from: Point, to: Point, bend: number, start: number, end: number, width: number, alpha: number, cell = 1) {
    if (end<=start || alpha<=.001 || this.n+16*24>this.data.length) return;
    let x=0,y=0,sx=0,sy=0;
    for (let i=0;i<=16;i++) {
      const t = i/16, p = arc(from,to,bend,start+t*(end-start));
      const k = width / (Math.hypot(p.dx,p.dy) || 1);
      const dx = -p.dy*k, dy = p.dx*k, u = cell*.5+.003+.494*t;
      if (i) {
        this.point(x-sx,y-sy,u-.494/16,.655,alpha);
        this.point(p.x-dx,p.y-dy,u,.655,alpha);
        this.point(p.x+dx,p.y+dy,u,.852,alpha);
        this.point(x+sx,y+sy,u-.494/16,.852,alpha);
      }
      x=p.x; y=p.y; sx=dx; sy=dy;
    }
  }

  hide() {
    this.n = 0;
    this.mesh.visible = this.prime;
    if (this.prime) this.geo.setDrawRange(0,0);
  }

  finish() {
    if (!this.n || !this.mat.uniforms.art.value) { this.hide(); return; }
    this.prime = false;
    this.mesh.visible = true;
    this.geo.setDrawRange(0,this.n/4);
    this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0,this.n);
    this.buffer.needsUpdate = true;
  }

  dispose() { this.mat.dispose(); this.geo.dispose(); }
}

/** Separate pools keep the lender, the moving figure and a distant victim in the light together. */
class Focus {
  private readonly material=new T.ShaderMaterial({
    uniforms: { a:{value:new T.Vector3()}, b:{value:new T.Vector3()}, c:{value:new T.Vector3()}, opacity:{value:0} },
    transparent:true, depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec2 at;
      void main() {
        at=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 at;
      uniform vec3 a,b,c;
      uniform float opacity;
      float edge(vec3 centre){
        vec2 d=(at-centre.xy)*centre.z;
        return smoothstep(.19,3.6,dot(d,d));
      }
      void main() {
        gl_FragColor=sRGBTransferEOTF(vec4(.016,.051,.132,1.));
        #include <colorspace_fragment>
        gl_FragColor.a=opacity*min(edge(a),min(edge(b),edge(c)));
      }`,
  });
  private readonly screen=new T.Mesh(new T.PlaneGeometry(24,24),this.material);
  constructor(group:T.Group) {
    this.screen.renderOrder=20;
    this.screen.onAfterRender=()=>{if (!this.material.uniforms.opacity.value) this.hide();};
    group.add(this.screen);
  }
  show(a:Point,b:Point,c:Point,opacity:number,zoom=1) {
    const u=this.material.uniforms;
    // During a Mirror handoff keep the stronger of the two pools.
    if (this.screen.visible && u.opacity.value>opacity) return;
    u.a.value.set(a.x,a.y,1.22*zoom); u.b.value.set(b.x,b.y,.81*zoom); u.c.value.set(c.x,c.y,1.05*zoom);
    u.opacity.value=opacity;
    this.screen.visible=opacity>.001;
  }
  hide() { this.screen.visible=false; }
  dispose() { this.screen.geometry.dispose(); this.material.dispose(); }
}

/** The card opens like gilded paper. Heat eats into its edge as the painting empties. */
class Mural {
  private readonly material = new T.ShaderMaterial({
    uniforms: { art: {value: null}, reveal: {value: 0}, heat: {value: 0}, opacity: {value: 0}, charred: {value: 1} },
    transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `
      varying vec2 st;
      void main(){
        st=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D art;
      uniform float reveal, heat, opacity, charred;
      varying vec2 st;
      float grain(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 f = fract(p); p=floor(p);
        f = f*f*(3.-2.*f);
        return mix(mix(grain(p),grain(p+vec2(1.,0.)),f.x),mix(grain(p+vec2(0.,1.)),grain(p+1.),f.x),f.y);
      }
      void main(){
        vec2 p = abs(2.*st-1.);
        vec2 edge = vec2((reveal-p.x)*2., 1.-p.y);
        float d = min(min(edge.x,edge.y), (edge.x+edge.y-.19)*.707);
        if (d < 0.) discard;
        vec3 c = texture2D(art, vec2(st.x,st.y*.91+.045)).rgb;
        float chip = noise(st*vec2(25.,12.))*.6 + noise(st*vec2(112.,56.))*.3 + grain(floor(st*vec2(530.,265.)))*.1;
        // The painting is already alight at the bottom. The last strip burns towards the sky.
        float foot = charred*smoothstep(.69,1.,1.-st.y);
        float burn = d - (heat * (1.72-st.y*.28) + (chip-.5)*.8*smoothstep(.0,.22,heat))
          - foot * (.06+.61*chip) * (1.-.61*p.x);
        if (burn<0.) discard;
        vec3 gold = mix(vec3(.65,.28,.045),vec3(1.,.94,.61),clamp(.6+.34*cos(st.x*37.)+chip*.28,0.,1.));
        c *= .69+.31*smoothstep(.0,.24,d);
        if (d<.062) c = mix(vec3(.17,.06,.018),gold, max(1.-smoothstep(.009,.024,abs(d-.019)),1.-smoothstep(.003,.008,abs(d-.055))));
        float glow = (1.-smoothstep(.0,.11,burn)) * max(foot,smoothstep(.0,.08,heat));
        c = mix(c,vec3(1.,.25,.015),glow) + vec3(.6,.75,.4)*glow*glow;
        gl_FragColor = sRGBTransferEOTF(vec4(c,1.));
        #include <colorspace_fragment>
        gl_FragColor.a = opacity*smoothstep(.0,.008,burn);
      }`,
  });
  private readonly panel = new T.Mesh(new T.PlaneGeometry(), this.material);

  constructor(group: T.Group) {
    this.panel.renderOrder = 25;
    this.panel.scale.setScalar(0);
    this.panel.frustumCulled = false;
    this.panel.onAfterRender = () => { if (!this.material.uniforms.opacity.value) this.panel.visible = false; };
    group.add(this.panel);
  }

  show(art: T.Texture | null, x: number,y: number,w: number,h: number,reveal: number,heat: number,opacity: number,charred=true) {
    if (!art || opacity<=0) return;
    const u=this.material.uniforms;
    u.art.value = art; u.reveal.value = reveal; u.heat.value = heat; u.opacity.value = opacity;
    u.charred.value = charred ? 1 : 0;
    this.panel.visible = true; this.panel.position.set(x,y,0); this.panel.scale.set(w,h,1);
  }

  hide() { this.panel.visible = false; }
  dispose() { this.material.dispose(); this.panel.geometry.dispose(); }
}
