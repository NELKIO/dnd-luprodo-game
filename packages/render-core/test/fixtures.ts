/**
 * Синтетическая карта 8 × 8 м для точных проверок (повторяет ситуации двора испытаний в миниатюре):
 * галерея +3 м вдоль севера (z 6–8) с открытой кромкой x 0–4 и парапетом x 4–8, каменная лестница на галерею
 * (x 0–1, z 2–6, подъём на север), колонна 1 × 1 × 4 м, бочка (проп с `blocks`) и факел (интерактив без `blocks`).
 */
import type { CompiledMap, MapDef } from '@luprodo/rules';
import { compileMap } from '@luprodo/rules';
import * as THREE from 'three';
import type { ViewHost, ViewSize } from '../src/types';

const v = (x: number, y: number, z: number) => ({ x, y, z });

export const MINI_DEF: MapDef = {
  id: 'mini',
  name: 'test.mini',
  size: { w: 8, d: 8 },
  cell: 0.5,
  brushes: [
    { id: 'floor', kind: 'floor', min: v(0, -0.3, 0), max: v(8, 0, 8), material: 'stone' },
    { id: 'gallery', kind: 'platform', min: v(0, 0, 6), max: v(8, 3, 8), material: 'stone' },
    { id: 'parapet', kind: 'wall', min: v(4, 3, 6), max: v(8, 3.6, 6.5), material: 'stone' },
    { id: 'stairs', kind: 'stairs', min: v(0, 0, 2), max: v(1, 3, 6), rotY: 0, material: 'stone' },
    { id: 'pillar', kind: 'pillar', min: v(5, 0, 3), max: v(6, 4, 4), material: 'stone' },
  ],
  props: [
    {
      id: 'barrel',
      kind: 'barrel_oil',
      pos: v(3, 0, 1),
      rotY: 0,
      blocks: { min: v(-0.3, 0, -0.3), max: v(0.3, 1, 0.3) },
    },
    { id: 'torch', kind: 'torch', pos: v(7, 2, 0.2), rotY: 0, interact: ['use'] },
  ],
  spawns: [],
  zones: [],
  lighting: { timeOfDay: 'day' },
};

export const MINI: CompiledMap = compileMap(MINI_DEF);

export function stubHost(width = 800, height = 600): ViewHost & { size: ViewSize } {
  return {
    camera: new THREE.PerspectiveCamera(40, width / height, 0.1, 500),
    size: { width, height, pixelRatio: 1 },
    onResize: () => () => {},
  };
}

/** Перспективная камера в позиции `pos`, смотрящая на `at`, с актуальными матрицами. */
export function lookCamera(
  pos: THREE.Vector3Like,
  at: THREE.Vector3Like,
  aspect = 800 / 600,
  fov = 45,
): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 500);
  cam.position.set(pos.x, pos.y, pos.z);
  cam.lookAt(at.x, at.y, at.z);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

/** Детерминированный ГПСЧ для property-тестов. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Listener = (e: never) => void;

/** Заглушка EventTarget: считает подписки, умеет диспатчить. */
export function stubTarget() {
  const map = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, fn: Listener) {
      let set = map.get(type);
      if (!set) {
        set = new Set();
        map.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      map.get(type)?.delete(fn);
    },
    dispatch(type: string, ev: object) {
      for (const fn of [...(map.get(type) ?? [])]) fn(ev as never);
    },
    count(): number {
      let n = 0;
      for (const set of map.values()) n += set.size;
      return n;
    },
  };
}

/** Заглушка DOM-элемента с окном (`ownerDocument.defaultView`) — для `attach`/отписки без jsdom. */
export function stubDom() {
  const win = stubTarget();
  const el = Object.assign(stubTarget(), {
    ownerDocument: { defaultView: win },
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  });
  return { el, win, dom: el as unknown as HTMLElement };
}

/** Событие указателя/клавиши для заглушек. */
export function ev(o: Record<string, unknown>): Record<string, unknown> {
  return { preventDefault() {}, pointerId: 1, button: 0, clientX: 0, clientY: 0, repeat: false, target: null, ...o };
}
