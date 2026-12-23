import * as THREE from 'three';

const WIDE = 6, TALL = 10;
/** a to h and 1 to 8, in blocks. Each row of a glyph is six bits; the last two rows hang below the line. */
const GLYPHS = [
  '......|......|......|.####.|....##|.#####|##..##|.#####', '##....|##....|##....|#####.|##..##|##..##|##..##|#####.',
  '......|......|......|.####.|##..##|##....|##..##|.####.', '....##|....##|....##|.#####|##..##|##..##|##..##|.#####',
  '......|......|......|.####.|##..##|######|##....|.####.', '..###.|.##...|.##...|#####.|.##...|.##...|.##...|####..',
  '......|......|......|.#####|##..##|##..##|##..##|.#####|....##|#####.', '##....|##....|##....|#####.|##..##|##..##|##..##|##..##',
  '..##..|.###..|..##..|..##..|..##..|..##..|..##..|.####.', '.####.|##..##|....##|...##.|..##..|.##...|##....|######',
  '.####.|##..##|....##|..###.|....##|....##|##..##|.####.', '...##.|..###.|.####.|##.##.|##.##.|######|...##.|...##.',
  '######|##....|##....|#####.|....##|....##|##..##|.####.', '..###.|.##...|##....|#####.|##..##|##..##|##..##|.####.',
  '######|....##|....##|...##.|..##..|..##..|..##..|..##..', '.####.|##..##|##..##|.####.|##..##|##..##|##..##|.####.',
];

/** The letters and numbers of the frame, cut in whole blocks of the board. The mesh keeps its own
 * squares and glyph order; this material sets each glyph upright on the block grid at its place. */
export function railInk(uniforms: { size: THREE.IUniform; zoom: THREE.IUniform }): THREE.ShaderMaterial {
  const data = new Uint8Array(8 * WIDE * 2 * TALL);
  // The atlas has the letters in its upper half. Texture rows count from the bottom.
  GLYPHS.forEach((glyph, i) => glyph.split('|').forEach((row, y) => [...row].forEach((bit, x) => {
    if (bit === '#') data[((i < 8 ? 2 : 1) * TALL - 1 - y) * 8 * WIDE + (i % 8) * WIDE + x] = 255;
  })));
  const map = new THREE.DataTexture(data, 8 * WIDE, 2 * TALL, THREE.RedFormat);
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, glyphs: { value: map } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec2 size;
      uniform float zoom;
      attribute vec3 middle;
      varying vec2 at;
      void main() {
        vec4 p = projectionMatrix * modelViewMatrix * vec4(middle, 1.);
        vec2 corner = vec2(gl_VertexID % 4 == 1 || gl_VertexID % 4 == 2, gl_VertexID % 4 > 1);
        vec2 cell = floor((p.xy / p.w * .5 + .5) * size / zoom - vec2(${WIDE / 2}., ${TALL / 2}.) + .5);
        at = uv;
        gl_Position = vec4((cell + corner * vec2(${WIDE}., ${TALL}.)) * zoom / size * 2. - 1., 0., 1.);
      }`,
    fragmentShader: 'uniform sampler2D glyphs; varying vec2 at; void main() { if (texture2D(glyphs, at).r < .5) discard; gl_FragColor = vec4(.93, .78, .5, 1.); }',
  });
  material.addEventListener('dispose', () => map.dispose());
  return material;
}
