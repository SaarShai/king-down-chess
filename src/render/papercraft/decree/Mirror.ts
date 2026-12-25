import { gallery } from './Borrow';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { ramp } from './path';

export const GLASS=458;

/** Before the copied card starts, its own illustration appears in the painted glass.
 * The rim opens toward the viewer and lets the reflection through. */
export function reflect(p:Paint, from:number, to:number, name:string, ms:number) {
  const actor=p.project(p.at(from)), target=p.project(p.at(to));
  const {x,y,w}=gallery([actor,target]), h=w*.56;
  const rise=ramp(ms/117), glint=ramp((ms-93)/153), open=ramp((ms-299)/159);
  const light=rise*(1-open);
  const silver=glint*(1-ramp((ms-GLASS+35)/155));
  // Hold the shadow while the next painting gains opacity. Freeze uses a vignette
  // and March lights the squares directly, so neither should flash back to daylight.
  const remaining=1-ramp((ms-GLASS)/120);
  if (remaining>0) p.focus.show(actor,target,target,.79*rise*remaining);
  p.mural.show(p.get(painting('MirrorB')),x,y,w,h,rise,0,light,false);
  const cx=x+w*.12, cy=y+.074*h;
  const rx=w*.134*(1+open*.94), ry=h*.33*(1+open*.36);
  const f=p.ink.air;
  p.echo.start(p.get(painting(name)));
  p.echo.reflection(cx,cy,rx,ry,silver);
  // A moving highlight sweeps around each half of the silvered edge.
  for (const side of [-1,1]) {
    for (let i=0;i<30;i++) {
      const t=i/30, a=Math.PI*t;
      const px=cx+side*rx*Math.sin(a), py=cy+ry*Math.cos(a);
      const spark=Math.max(0,1-4*Math.abs(t-glint));
      const intensity=light*(.28+.72*spark);
      f.streak(px,py,side*rx*.109*Math.cos(a),-ry*.109*Math.sin(a),.022+.027*spark,0xa2eeff,intensity);
      if (spark>.86) f.spot(px,py,.62,.67,0x77ceff,.71*intensity);
      if (i%2===0) {
        const dx=side*Math.sin(a)*(.48+i%5*.31), dy=Math.cos(a)*1.16;
        f.streak(px+dx*open,py+dy*open,dx*.24,dy*.24,.027,0xc9faff,silver);
      }
    }
  }
}
