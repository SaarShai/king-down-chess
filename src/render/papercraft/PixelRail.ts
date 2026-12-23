import * as THREE from 'three';

const WIDE = 10, TALL = 16;
/** a to h and 1 to 8. The last three rows hang below the line. */
const GLYPHS = `
|||| ..##### .##...## .##...## ..###### .##...## ##....## ##....## ##...### .####.###
###| .##| .##| .##| .##.### .###..## .##....## .##....## .##....## .##....## .##....## .###..## .#..###
|||| ..##### .##...## ##....## ##| ##| ##| ##.....# .##...## ..#####
.....### ......## ......## ......## ..###.## .##..### ##....## ##....## ##....## ##....## ##....## .##..### ..###.###
|||| ..##### .##...## ##.....## ##.....## ######### ##| ##.....# .##...## ..#####
...#### ..##..## ..##| ..##| ######| ..##| ..##| ..##| ..##| ..##| ..##| ..##| ######
|||| ..###.## .##..### ##....## ##....## ##....## ##....## .##..### ..###.## ......## ......## .##...## ..#####
###| .##| .##| .##| .##.### .###..## .##...## .##...## .##...## .##...## .##...## .##...## ####.####
....## ...### .##### ....## ....## ....## ....## ....## ....## ....## ....## ....## .########
..##### .##...## ##.....## ##.....## .......## ......## .....## ....## ...## ..## .##.....# ######### #########
..##### .##...## ##.....## .......## ......## ...#### ......## .......## .......## ##.....## ##.....## .##...## ..#####
......## .....### ....#### ...##.## ..##..## .##...## ##....## ######### ######### ......## ......## ......## .....####
.####### .####### .## .## .##.### .###..## .......## .......## .......## ##.....## ##.....## .##...## ..#####
...#### ..##..## .## ## ##.#### ###...## ##.....## ##.....## ##.....## ##.....## ##.....## .##...## ..#####
######### ######### #......## ......## ......## .....## .....## ....## ....## ...## ...## ...## ...##
..##### .##...## ##.....## ##.....## .##...## ..##### .##...## ##.....## ##.....## ##.....## ##.....## .##...## ..#####
`.trim().split('\n').map(glyph => glyph.replace('|||| ', '- - - - ').replaceAll('|', '').split(' '));
const STUD = ['...a', '..aab', '.aaabb', 'aaaabbb', '.ccbdd', '..cdd', '...d'];
const INKS: Record<string, number[]> = { '#': [241, 204, 130], '=': [205, 150, 78], s: [9, 18, 27], a: [255, 226, 145], b: [226, 156, 66], c: [168, 98, 42], d: [96, 52, 30] };

/** The size of the canvas in pixels of the board, and the pixels to each dot of a letter. */
type Lattice = { cells: THREE.IUniform; scale: THREE.IUniform };

/** Small drawings that stand upright on the pixel grid, each at the middle of its own quad. */
function upright({ cells, scale }: Lattice, across: number, down: number, rows: (i: number) => string[]): THREE.ShaderMaterial {
  const w = WIDE + 1, h = TALL + 1, data = new Uint8Array(across * w * down * h * 4);
  for (let i = 0; i < across * down; i++) rows(i).forEach((row, y) => [...row].forEach((ink, x) => {
    if (!INKS[ink]) return;
    // Texture rows count from the bottom.
    data.set([...INKS[ink], 255], (((down - Math.floor(i / across)) * h - 1 - y) * across * w + (i % across) * w + x) * 4);
  }));
  const map = new THREE.DataTexture(data, across * w, down * h);
  map.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { cells, map: { value: map }, scale }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec2 cells;
      uniform float scale;
      attribute vec3 middle;
      varying vec2 at;
      void main() {
        vec4 p = projectionMatrix * modelViewMatrix * vec4(middle, 1.);
        vec2 corner = vec2(gl_VertexID % 4 == 1 || gl_VertexID % 4 == 2, gl_VertexID % 4 > 1);
        vec2 cell = floor((p.xy / p.w * .5 + .5) * cells - vec2(${w / 2}, ${h / 2}) * scale + .5);
        at = uv;
        gl_Position = vec4((cell + corner * vec2(${w}., ${h}.) * scale) / cells * 2. - 1., 0., 1.);
      }`,
    fragmentShader: 'uniform sampler2D map; varying vec2 at; void main() { gl_FragColor = texture2D(map, at); if (gl_FragColor.a < .5) discard; }',
  });
  material.addEventListener('dispose', () => map.dispose());
  return material;
}

/** The letters and numbers of the frame. The mesh keeps its own places and glyph order. The gold is
 * darker toward the foot of each glyph, and one dark pixel lifts it off the stone. */
export const railInk = (lattice: Lattice): THREE.ShaderMaterial => upright(lattice, 8, 2, i => {
  const glyph = GLYPHS[i], on = (x: number, y: number) => glyph[y]?.[x] === '#';
  return Array.from({ length: TALL + 1 }, (_, y) => Array.from({ length: WIDE + 1 }, (_, x) =>
    on(x, y) ? y > 8 ? '=' : '#' : on(x - 1, y - 1) || on(x, y - 1) ? 's' : '.').join(''));
});

/** The gold stud between two squares, on each side of the frame. */
export function railStuds(lattice: Lattice, places: readonly (readonly [number, number, number])[]): THREE.Mesh {
  const geometry = new THREE.BufferGeometry(), middle = places.flatMap(p => [p, p, p, p]).flat();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(middle, 3));
  geometry.setAttribute('middle', new THREE.Float32BufferAttribute(middle, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(places.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex(places.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map(n => n + 4 * i)));
  const pad = '..', top = Array.from({ length: 5 }, () => '');
  const mesh = new THREE.Mesh(geometry, upright(lattice, 1, 1, () => [...top, ...STUD.map(row => pad + row)]));
  mesh.name = 'kd-pixel-studs';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return mesh;
}
