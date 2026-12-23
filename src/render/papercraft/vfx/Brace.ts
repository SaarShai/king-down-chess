import { BufferAttribute, DynamicDrawUsage, PlaneGeometry, Vector3, type BufferGeometry, type Mesh } from 'three';

// One hinged sheet, using the existing face, UVs, light and shadow pass. The original
// planes stay untouched. Only the struck card needs the extra joints, for a few frames.
const across = [-Infinity,-.55,-.36,-.28,-.21,-.14,-.08,0,.08,.14,.21,.28,.36,.55,Infinity];
const down = [Infinity,1.15,.96,.82,.7,.59,.5,.41,.34,.28,.19,.1,0,-Infinity];
const live = new WeakMap<Mesh,Brace>();
const mix = (t: number) => {
  const k = Math.min(1,Math.max(0,t));
  return k*k*(3-2*k);
};

/** Keep a projectile in the surface as it bends. Input and result are in face space. */
export function onSurface(face: Mesh, point: Vector3): Vector3 {
  live.get(face)?.fold(point);
  return point;
}

export class Brace {
  private readonly front = new PlaneGeometry(1,1,across.length-1,down.length-1);
  private readonly back = new PlaneGeometry(1,1,across.length-1,down.length-1);
  private readonly rest = new Float32Array(across.length*down.length*2);
  private readonly temp = new Vector3();
  private base?: BufferGeometry;
  private drawn = 0;
  private height = 1;
  angle = 0;

  constructor() {
    (this.front.attributes.position as BufferAttribute).setUsage(DynamicDrawUsage);
    this.back.setAttribute('position',this.front.attributes.position);
    this.back.setAttribute('uv',this.front.attributes.uv);
    this.back.index!.array.reverse();
    const n = this.back.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setZ(i,-1);
  }

  private fit(original: BufferGeometry, height: number) {
    const {min,max} = original.boundingBox!;
    const uv = this.front.attributes.uv;
    let i = 0;
    for (const row of down) for (const column of across) {
      const x = Math.max(min.x,Math.min(max.x,column*height));
      const y = Math.max(min.y,Math.min(max.y,row*height));
      this.rest[i*2] = x;
      this.rest[i*2+1] = y;
      uv.setXY(i++, (x-min.x)/(max.x-min.x), (y-min.y)/(max.y-min.y));
    }
    uv.needsUpdate = true;
    this.front.boundingSphere = original.boundingSphere!.clone();
    this.front.boundingSphere.radius += height*.6;
    this.back.boundingSphere = this.front.boundingSphere;
    this.base = original;
    this.height = height;
    this.drawn = 0;
  }

  /** The knees stay still. Turn above the belt, then let the outside fold
   * trail the shoulders. A small turn in depth shortens the far edge. */
  fold(p: Vector3, c = Math.cos(this.angle), s = Math.sin(this.angle)) {
    const h = this.height, x = p.x / h, y = p.y / h;
    if (y<=.1) return;
    const side = Math.sign(this.angle);
    const edge = mix((-side*x-.03)/.21);
    const belt = mix((y-.1)/.35);
    // Rigid shoulders above a short flexible join. The outside strip turns
    // on its own line from the foot so a long weapon stays straight.
    const rise = y-.29;
    const dx = x*(c-1)+rise*s;
    const dy = rise*(c-1)-x*s;
    p.x += h*((1-edge)*belt*dx + edge*(y-.1)*s*.344);
    p.y += h*belt*(dy*(1-edge)+edge*(.08-(y-.1)*.085)*Math.abs(s));
    p.z -= h*belt*s*side*(.08*rise+.11*edge);
  }

  /** Warm the bend in the picker’s idle slice. No live mesh is attached here. */
  prepare(full: BufferGeometry, height: number) {
    this.fit(full,height);
    this.angle = .4;
    this.write();
    this.angle = 0;
  }

  pose(face: Mesh, planes: { full: BufferGeometry; fullBack: BufferGeometry },
       meshes: readonly Mesh[], height: number, joined: boolean) {
    if (!this.angle || !joined) {
      if (!live.has(face)) return;
      live.delete(face);
      if (joined) for (const m of meshes) {
        if (m.userData.half==='lo') m.geometry = m.userData.back ? planes.fullBack : planes.full;
      }
      return;
    }
    if (this.base !== planes.full) this.fit(planes.full,height);
    live.set(face,this);
    for (const m of meshes) if (m.userData.half==='lo') m.geometry = m.userData.back ? this.back : this.front;
    if (this.angle !== this.drawn) this.write();
  }

  private write() {
    this.drawn = this.angle;
    const p = this.front.attributes.position, xyz = p.array;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    for (let i=0; i<p.count; i++) {
      this.temp.set(this.rest[2*i],this.rest[2*i+1],0);
      this.fold(this.temp,c,s);
      xyz[i*3] = this.temp.x;
      xyz[i*3+1] = this.temp.y;
      xyz[i*3+2] = this.temp.z;
    }
    p.needsUpdate = true;
  }

  dispose(face: Mesh) {
    live.delete(face);
    this.front.dispose();
    this.back.dispose();
  }
}
