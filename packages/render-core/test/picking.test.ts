import { createMockSession } from '@luprodo/game';
import type { CompiledMap, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groundPoint, pickMap, raycastHeightfield } from '../src/picking';
import { worldToScreen } from '../src/worldToScreen';
import { lookCamera, MINI, rng, stubHost } from './fixtures';

const cellOf = (map: CompiledMap, p: Vec3) => Math.floor(p.z / 0.5) * map.cols + Math.floor(p.x / 0.5);
const down = { x: 0, y: -1, z: 0 };
const north = { x: 0, y: 0, z: 1 };

function pickGround(map: CompiledMap, o: Vec3, d: Vec3): Vec3 | undefined {
  const hit = raycastHeightfield(map, o, d);
  return hit ? groundPoint(map, hit) : undefined;
}

/** Первое t, где луч ниже поверхности, шагом `step` (эталон для DDA). */
function bruteForce(map: CompiledMap, o: Vec3, d: Vec3, step = 0.002): number | null {
  const len = Math.hypot(d.x, d.y, d.z);
  const W = map.cols * map.def.cell;
  const D = map.rows * map.def.cell;
  let inside = false;
  for (let t = 0; t < 200; t += step) {
    const x = o.x + (d.x / len) * t;
    const y = o.y + (d.y / len) * t;
    const z = o.z + (d.z / len) * t;
    const inMap = x >= 0 && z >= 0 && x < W && z < D;
    if (inMap) inside = true;
    else if (inside) return null;
    if (inMap && y <= groundHeightAt(map, x, z)) return t;
  }
  return null;
}

describe('raycastHeightfield — 2.5D-карта', () => {
  it('вертикальный луч: пол, верх галереи, середина лестницы', () => {
    expect(pickGround(MINI, { x: 2.25, y: 10, z: 1.25 }, down)).toEqual({ x: 2.25, y: 0, z: 1.25 });
    const gallery = pickGround(MINI, { x: 2.25, y: 10, z: 7.25 }, down) as Vec3;
    expect(gallery.y).toBe(3);
    const stairs = raycastHeightfield(MINI, { x: 0.25, y: 10, z: 4 }, down);
    expect(stairs?.face).toBe('top');
    expect(stairs?.point.y).toBeCloseTo(1.5, 6);
    expect(stairs?.t).toBeCloseTo(8.5, 6);
  });

  it('пологий луч вдоль подъёма лестницы попадает в наклонный верх (аналитически z = 40/11)', () => {
    // Луч y = 0,5 + 0,2·z, лестница y = 0,75·(z − 2): пересечение z = 2/0,55.
    const hit = raycastHeightfield(MINI, { x: 0.5, y: 0.5, z: 0 }, { x: 0, y: 0.2, z: 1 });
    expect(hit?.face).toBe('top');
    expect(hit?.point.z).toBeCloseTo(2 / 0.55, 5);
    expect(hit?.point.y).toBeCloseTo(0.5 + 0.2 * (2 / 0.55), 5);
  });

  it('луч сбоку в лестницу ниже ступени — бок лестницы', () => {
    // С востока на запад на высоте 0,5 м у z = 5 (там ступень на 2,25 м).
    const hit = raycastHeightfield(MINI, { x: 3, y: 0.5, z: 5.1 }, { x: -1, y: 0, z: 0 });
    expect(hit?.face).toBe('side');
    expect(hit?.point.x).toBeCloseTo(1, 9);
  });

  it('край галереи: верхняя половина бока — кромка галереи сверху', () => {
    const hit = raycastHeightfield(MINI, { x: 2.25, y: 2.5, z: 4.5 }, north);
    expect(hit?.face).toBe('side');
    expect(hit?.point).toEqual({ x: 2.25, y: 2.5, z: 6 });
    const p = groundPoint(MINI, hit as NonNullable<typeof hit>);
    expect(p.y).toBe(3);
    expect(p.z).toBeGreaterThan(6);
    expect(p.z).toBeLessThan(6.01);
    expect(cellOf(MINI, p)).toBe(hit?.cell);
  });

  it('край галереи: нижняя половина бока — подножие во дворе', () => {
    const p = pickGround(MINI, { x: 2.25, y: 1, z: 4.5 }, north) as Vec3;
    expect(p.y).toBe(0);
    expect(p.z).toBeLessThan(6);
    expect(p.z).toBeGreaterThan(5.99);
  });

  it('бок парапета и колонны (непроходимо) — всегда подножие', () => {
    const parapet = raycastHeightfield(MINI, { x: 6.25, y: 3.3, z: 4.5 }, north);
    expect(parapet?.face).toBe('side');
    const foot = groundPoint(MINI, parapet as NonNullable<typeof parapet>);
    expect(foot.y).toBe(0);
    expect(foot.z).toBeLessThan(6);
    const pillar = pickGround(MINI, { x: 5.5, y: 3.9, z: 0.5 }, north) as Vec3;
    expect(pillar.y).toBe(0);
    expect(pillar.z).toBeCloseTo(3, 2);
    expect(pillar.z).toBeLessThan(3);
  });

  it('вход в карту снаружи сквозь бок галереи — кромка сверху', () => {
    const hit = raycastHeightfield(MINI, { x: 2.25, y: 1, z: 10 }, { x: 0, y: 0, z: -1 });
    expect(hit?.face).toBe('side');
    expect(hit?.prevCell).toBe(-1);
    const p = groundPoint(MINI, hit as NonNullable<typeof hit>);
    expect(p.y).toBe(3);
    expect(p.z).toBeLessThan(8);
  });

  it('промахи: в небо, мимо карты, параллельно над рельефом', () => {
    expect(raycastHeightfield(MINI, { x: 4, y: 10, z: 4 }, { x: 0.3, y: 1, z: 0 })).toBeNull();
    expect(raycastHeightfield(MINI, { x: -5, y: 10, z: 4 }, { x: -1, y: -0.2, z: 0 })).toBeNull();
    expect(raycastHeightfield(MINI, { x: 4, y: 5, z: -2 }, north)).toBeNull();
    // Камера внутри галереи, луч вдоль неё — выходит из карты, не выйдя из массива.
    expect(raycastHeightfield(MINI, { x: 2, y: 1, z: 7 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });

  it('начало внутри столбца (камера в колонне): столбец пропускается, попадание — за ним', () => {
    const hit = raycastHeightfield(MINI, { x: 5.5, y: 3, z: 3.5 }, { x: 0, y: -1, z: -1 });
    expect(hit?.face).toBe('top');
    expect(hit?.point.y).toBe(0);
    expect(hit?.point.z).toBeCloseTo(0.5, 6);
  });

  it('совпадает с перебором малым шагом на случайных лучах (мини-карта и двор испытаний)', () => {
    const court = createMockSession('combat').map;
    for (const [map, seed] of [
      [MINI, 1],
      [court, 2],
    ] as const) {
      const rand = rng(seed);
      const W = map.cols * 0.5;
      let hits = 0;
      for (let k = 0; k < 150; k++) {
        const o = { x: rand() * W * 1.4 - W * 0.2, y: 7 + rand() * 20, z: rand() * W * 1.4 - W * 0.2 };
        const target = { x: rand() * W, y: rand() * 2, z: rand() * W };
        const d = { x: target.x - o.x, y: target.y - o.y, z: target.z - o.z };
        const hit = raycastHeightfield(map, o, d);
        const ref = bruteForce(map, o, d);
        if (ref === null) {
          expect(hit).toBeNull();
          continue;
        }
        hits++;
        expect(hit).not.toBeNull();
        expect(Math.abs((hit as NonNullable<typeof hit>).t - ref)).toBeLessThan(0.01);
        if (hit?.face === 'top') expect(hit.point.y).toBeCloseTo(groundHeightAt(map, hit.point.x, hit.point.z), 4);
      }
      expect(hits).toBeGreaterThan(80);
    }
  });

  it('двор испытаний: кромка галереи в обвале (x 9–12) и бок парапета', () => {
    const court = createMockSession('combat').map;
    // Со двора на север на высоте 2,8 м в обвале (парапета нет): кромка галереи +3 м.
    const edge = pickGround(court, { x: 10.25, y: 2.8, z: 20 }, north) as Vec3;
    expect(edge.y).toBe(3);
    expect(edge.z).toBeGreaterThan(27.5);
    // Там же, но у парапета (x 16): бок парапета/галереи → подножие во дворе.
    const foot = pickGround(court, { x: 16.25, y: 3.2, z: 20 }, north) as Vec3;
    expect(foot.y).toBeLessThan(0.6);
    expect(foot.z).toBeLessThan(27.5);
    // Лестница вдоль западной стены: подъём 3 м на 8 м.
    const stair = raycastHeightfield(court, { x: 1.5, y: 20, z: 23.5 }, down);
    expect(stair?.point.y).toBeCloseTo(1.5, 5);
  });
});

describe('pickMap — экран → земля, существа, пропы', () => {
  const host = stubHost();
  host.camera = lookCamera({ x: 4, y: 12, z: -6 }, { x: 4, y: 0, z: 4 });

  it('круговой путь: worldToScreen(точка на поверхности) → pickMap → та же точка', () => {
    for (const p of [
      { x: 2, y: 0, z: 1 },
      { x: 2.25, y: 3, z: 7.25 },
      { x: 0.6, y: 1.575, z: 4.1 },
      { x: 6.7, y: 0, z: 2.2 },
    ]) {
      const s = worldToScreen(host.camera, host.size, p);
      expect(s.visible).toBe(true);
      const pick = pickMap(host, MINI, s.x, s.y, new Map());
      expect(pick.entity).toBeUndefined();
      expect(pick.point?.x).toBeCloseTo(p.x, 3);
      expect(pick.point?.y).toBeCloseTo(p.y, 3);
      expect(pick.point?.z).toBeCloseTo(p.z, 3);
    }
  });

  const unit = (id: string, pos: Vec3) => {
    const root = new THREE.Group();
    root.position.set(pos.x, pos.y, pos.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.8, 0.8));
    body.position.y = 0.9;
    body.visible = false; // невидимый коллайдер тоже пикается
    root.add(body);
    root.updateMatrixWorld(true);
    return [id, root] as const;
  };

  it('существо: id и точка — его позиция; существо за колонной не выбирается', () => {
    const colliders = new Map([unit('hero', { x: 2, y: 0, z: 2 }), unit('hidden', { x: 5.5, y: 0, z: 4.6 })]);
    const s = worldToScreen(host.camera, host.size, { x: 2, y: 1, z: 2 });
    expect(pickMap(host, MINI, s.x, s.y, colliders)).toEqual({ entity: 'hero', point: { x: 2, y: 0, z: 2 } });
    const h = worldToScreen(host.camera, host.size, { x: 5.5, y: 0.9, z: 4.6 });
    const behind = pickMap(host, MINI, h.x, h.y, colliders);
    expect(behind.entity).toBeUndefined();
    expect(behind.point).toBeDefined();
  });

  it('проп: бочка по боксу из данных, факел без `blocks` — по боксу вида', () => {
    const b = worldToScreen(host.camera, host.size, { x: 3, y: 0.8, z: 1 });
    expect(pickMap(host, MINI, b.x, b.y, new Map())).toEqual({ prop: 'barrel', point: { x: 3, y: 0, z: 1 } });
    const t = worldToScreen(host.camera, host.size, { x: 7, y: 2, z: 0.2 });
    expect(pickMap(host, MINI, t.x, t.y, new Map()).prop).toBe('torch');
  });

  it('мимо карты — пустой результат', () => {
    const sky = lookCamera({ x: 4, y: 2, z: -6 }, { x: 4, y: 8, z: 4 });
    expect(pickMap({ ...host, camera: sky }, MINI, 400, 100, new Map())).toEqual({});
  });

  it('ортокамера (изометрия): круговой путь', () => {
    const cam = new THREE.OrthographicCamera(-8, 8, 6, -6, 0.1, 400);
    cam.position.set(4 - 40, 40 * Math.tan(Math.PI / 6) * Math.SQRT2, 4 - 40);
    cam.lookAt(4, 0, 4);
    cam.updateMatrixWorld(true);
    const iso = { ...host, camera: cam };
    for (const p of [
      { x: 3, y: 0, z: 3 },
      { x: 2.25, y: 3, z: 7.25 },
    ]) {
      const s = worldToScreen(cam, host.size, p);
      const q = pickMap(iso, MINI, s.x, s.y, new Map()).point as Vec3;
      expect(q.x).toBeCloseTo(p.x, 3);
      expect(q.y).toBeCloseTo(p.y, 3);
      expect(q.z).toBeCloseTo(p.z, 3);
    }
  });
});
