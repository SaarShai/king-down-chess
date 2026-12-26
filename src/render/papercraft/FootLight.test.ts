import { describe, expect, it } from 'vitest';
import { Color, Group, Matrix4, type ShaderMaterial, type DataTexture } from 'three';
import { addFootLight, footLight, type GroundedPiece } from './FootLight';
import { setFootprints, footprints } from './Footprints';
import { TILE_SIZE } from './types';

describe('standee grounding', () => {
  const light = footLight();
  setFootprints(light);
  function print(character: string, hop = 0, army = 'white', facing = 1) {
    const root = new Group(), hingeGroup = new Group();
    hingeGroup.scale.x = facing;
    root.position.set(3, 0.12 + hop, 4);
    light.count = 0;
    addFootLight(light, { root, height: TILE_SIZE, hingeGroup, currentBank: { character, army, kind: 'still' } } as GroundedPiece, 1, 0.12);
    return Array.from({ length: light.count }, (_, i) => {
      const m = new Matrix4();
      light.getMatrixAt(i, m);
      return m.elements;
    });
  }
  it('moves each shadow with a mirrored attack while keeping its width and depth', () => {
    for (const army of ['black','white']) {
      const before = print('rook',0,army), after = print('rook',0,army,-1);
      for (const i of [0,1,2]) {
        expect(after[i][0]).toBeCloseTo(before[i][0]);
        expect(after[i][14]).toBeCloseTo(before[i][14]);
        if (i) expect(after[i][12]).toBeCloseTo(6-before[i][12]);
      }
    }
  });
  it('fits the painted stance on the lifted tile and separates the two feet', () => {
    const [pool, left, right] = print('ogre');
    expect(pool[0]).toBeGreaterThan(print('archer')[0][0]);
    expect(left[12]).toBeLessThan(3);
    expect(right[12]).toBeGreaterThan(3);
    expect(left[13]).toBeCloseTo(0.126);
    expect(right[14]).toBeLessThan(left[14]);
  });
  it('plants both black Guard boots level and puts a darker core beneath each sole', () => {
    const [pool, left, right] = print('guard', 0, 'black');
    expect(left[12]).toBeCloseTo(3 - .15 * TILE_SIZE);
    expect(right[12]).toBeCloseTo(3 + .15 * TILE_SIZE);
    expect(left[14]).toBeCloseTo(4);
    expect(right[14]).toBeCloseTo(4);
    const c = new Color();
    for (const [i, foot] of [pool, left, right].entries()) {
      light.getColorAt(i, c);
      expect(c.r).toBeCloseTo(i ? 1 : .58);
      if (i) expect(foot[10]).toBeLessThan(pool[10] / 2);
    }
    expect(print('beast', 0, 'black')).toHaveLength(3);
    expect(print('beast')).toHaveLength(2);
    expect(print('guard')[1][14]).toBeLessThan(4);
  });
  it('loses both contacts on a leap but leaves the pool on the square', () => {
    const airborne = print('pawn', TILE_SIZE);
    expect(airborne).toHaveLength(1);
    expect(airborne[0][13]).toBeCloseTo(0.126);
  });
  it('keeps the soft pool on the near left of the planted feet through a turn', () => {
    const p = { root: new Group(), hingeGroup: new Group(), height: TILE_SIZE } as GroundedPiece;
    for (const angle of [0, Math.PI / 3, Math.PI]) {
      light.count = 0;
      addFootLight(light, p, 1, 0, Math.sin(angle), Math.cos(angle));
      const m = new Matrix4();
      light.getMatrixAt(0, m);
      m.premultiply(new Matrix4().makeRotationY(angle));
      expect(m.elements[12]).toBeLessThan(0);
      expect(m.elements[14]).toBeGreaterThan(0);
      expect(m.elements[14] / m.elements[12]).toBeCloseTo(-.65 / 1.2, 6);
    }
  });
  it('fades the contact pool with a collapsing figure and leaves no ghost under the wings', () => {
    const piece = { root:new Group(), hingeGroup:new Group(), height:TILE_SIZE } as GroundedPiece;
    const color = new Color();
    light.count = 0;
    addFootLight(light,{ ...piece, footOpacity:.5 },1,0);
    light.getColorAt(0,color);
    expect(color.r).toBeCloseTo(.29);
    light.count = 0;
    addFootLight(light,{ ...piece, footOpacity:0 },1,0);
    expect(light.count).toBe(0);
  });
  it('moves the contact shade with the lunging foot without moving the square', () => {
    const root = new Group(), yaw = new Group(), hingeGroup = new Group();
    root.add(yaw); yaw.add(hingeGroup);
    const p = { root, hingeGroup, height: TILE_SIZE } as GroundedPiece;
    const centre = () => {
      light.count = 0;
      addFootLight(light, p, 1, 0);
      const m = new Matrix4();
      light.getMatrixAt(0, m);
      return m.elements[14];
    };
    const rest = centre();
    yaw.rotation.y = Math.PI / 2;
    hingeGroup.position.x = .55 * TILE_SIZE;
    expect(centre()).toBeCloseTo(rest - .55 * TILE_SIZE);
    expect(root.position.lengthSq()).toBe(0);
    hingeGroup.position.x = 0;
    expect(centre()).toBeCloseTo(rest);
  });
  it('separates the two touching paws within one footprint without splitting the pool', () => {
    print('beast');
    const c = new Color();
    light.getColorAt(0, c);
    expect(c.g).toBe(0);
    light.getColorAt(1, c);
    expect(c.g).toBeGreaterThan(0);
    expect(c.g).toBeLessThan(.3);
    expect(c.r).toBe(1);
  });

  it('seats the rear foot behind the stone knuckles and leaves air beyond the planted paws', () => {
    const { data, width, height, count, rows } = footprints;
    const h = height / count;
    const at = (band: number, x: number, y: number) => data[
      ((band - 1) * h + Math.floor((y + 1) * h / 2)) * width + Math.floor((x + 1) * width / 2)
    ];
    expect(at(rows.fist, 0, 0)).toBeGreaterThan(225);
    expect(at(rows.fist, .65, -.77)).toBeGreaterThan(225);
    expect(at(rows.fist, .65, 0)).toBeLessThan(15);
    expect(at(rows.fist, -.56, .45)).toBeGreaterThan(at(rows.fist, .56, .45));
    expect(at(rows.paw, .8, 0)).toBe(0);
    expect(at(rows.paw, -.25, 0)).toBeGreaterThan(215);
    expect(at(rows.paw, .28, -.29)).toBeGreaterThan(215);
    for (let i = 0; i < height; i++) {
      if (i % h === 0 || i % h === h - 1) expect(data.subarray(i * width, (i + 1) * width).some(Boolean)).toBe(false);
    }
  });

  it('reuses the same stamps in both armies and preserves the original broad Ogre contacts', () => {
    const { rows } = footprints, c = new Color();
    const bands = (name: string, army: string) => print(name, 0, army).slice(1).map((_, i) => {
      light.getColorAt(i + 1, c);
      return c.b;
    });
    for (const army of ['white', 'black']) {
      expect(bands('rook', army)).toEqual([rows.fist, rows.sole]);
      expect(bands('guard', army)).toEqual([rows.boot, rows.toe]);
      expect(bands('queen', army)).toEqual([rows.hem]);
      expect(bands('king-spirit', army)).toEqual([rows.robe, rows.train]);
      expect(bands('ogre', army)).toEqual([0, 0]);
      for (const king of ['mud', 'stratus', 'shadow', 'flame', 'frost']) {
        const marks = bands('king-' + king, army);
        expect(marks).toHaveLength(2);
        expect(marks.every(n => n > 0 && n <= footprints.count)).toBe(true);
      }
    }
  });

  it('keeps the wide base offline, uploads one shared strip and releases it with the board', () => {
    const ao = footLight(), root = new Group(), hingeGroup = new Group();
    const piece = { root, hingeGroup, height: TILE_SIZE, currentBank: { character: 'rook', kind: 'still' } } as GroundedPiece;
    addFootLight(ao, piece, 1, 0);
    expect(ao.count).toBe(3);
    const { ink } = (ao.material as ShaderMaterial).uniforms;
    expect(ink.value).toBeNull();
    setFootprints(ao);
    const strip = ink.value as DataTexture, version = strip.version;
    expect(strip.image.data).toBe(footprints.data);
    expect(version).toBeGreaterThan(0);
    for (let i = 0; i < 64; i++) {
      root.position.x = i / 64;
      ao.count = 0;
      addFootLight(ao, piece, 1, 0);
      expect(ao.count).toBe(3);
      expect(ink.value).toBe(strip);
      expect(strip.version).toBe(version);
    }
    let released = false;
    strip.addEventListener('dispose', () => { released = true; });
    ao.dispose();
    expect(released).toBe(true);
  });
});
