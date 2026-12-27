import * as THREE from 'three';
import { cells, onePixel } from './PixelGrid';
import type { PixelSprite } from './PixelStage';
import type { PaperBoardScene } from './PaperBoardScene';

/** A drawn prop shares the figure texture and scale. Its projected pivot snaps once
 * at the last moment, after this frame's lens move. It has no clock of its own. */
export function atlasSprite(scene: PaperBoardScene, texture: THREE.Texture, scale: () => number,
  layer: 'air' | 'ground', pool: Set<PixelSprite>): PixelSprite {
  const cell = new THREE.Vector4(), pivot = new THREE.Vector2(), view = new THREE.Vector2();
  const uniforms = {
    atlas: { value: texture }, cell: { value: cell }, pivot: { value: pivot },
    view: { value: view }, zoom: { value: 1 }, direction: { value: 1 }, alpha: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: /* glsl */ `
      uniform vec2 view, pivot;
      uniform vec4 cell;
      uniform float zoom, direction;
      varying vec2 pin;
      void main() {
        vec4 c = projectionMatrix * modelViewMatrix * vec4(0.,0.,0.,1.);
        pin = ${onePixel ? 'fract(zoom) > .001 ? floor((c.xy/c.w + 1.)*.5*view + .5) : floor((c.xy/c.w + 1.)*.5*view/zoom + .5)*zoom' : 'floor((c.xy/c.w + 1.)*.5*view + .5)'};
        vec2 centre = vec2(direction > 0. ? pivot.x : cell.z - pivot.x, pivot.y);
        vec2 corner = floor((uv * cell.zw - centre) * zoom + .5);
        gl_Position = vec4(2.*(pin + corner)/view-1., c.z/c.w, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D atlas;
      uniform vec4 cell;
      uniform vec2 pivot;
      uniform float alpha, zoom, direction;
      varying vec2 pin;
      void main() {
        vec2 v = (gl_FragCoord.xy - pin) / zoom;
        vec2 t = floor(vec2(pivot.x+direction*v.x,cell.w-pivot.y-v.y)+.0001);
        if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,cell.zw))) discard;
        vec4 c = texelFetch(atlas, ivec2(cell.xy + t), 0);
        gl_FragColor = vec4(c.rgb,c.a*alpha);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  mesh.name = 'kd-pixel-prop';
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = layer === 'ground' ? 2.95 : 20; // on the drawn ground, below the figures
  mesh.onBeforeRender = () => {
    view.set(scene.canvas.width, scene.canvas.height);
    uniforms.zoom.value = scale();
  };
  scene.scene.add(mesh);
  const prop: PixelSprite = {
    show(key, at, flip = false, opacity = 1) {
      if (!cells[key] || !mesh.parent) { prop.hide(); return; }
      const [x,y,w,h,px,below = 0] = cells[key];
      cell.set(x,y,w,h);
      pivot.set(px,below);
      uniforms.direction.value = flip ? -1 : 1;
      uniforms.alpha.value = opacity;
      mesh.position.copy(at);
      mesh.visible = true;
      scene.requestRender();
    },
    hide() {
      if (!mesh.visible) return;
      mesh.visible = false;
      scene.requestRender();
    },
    dispose() {
      if (!pool.delete(prop)) return;
      prop.hide();
      mesh.removeFromParent();
      material.dispose();
      mesh.geometry.dispose();
    },
  };
  pool.add(prop);
  return prop;
}
