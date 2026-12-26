import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import type { OverlayStyle, ShotPaths } from '../types';
import { RENDER_ORDER } from './common';
import { createPathOverlay } from './path';

type ShotId = ShotPaths[number]['id'];

// A self-contained, camera-facing enamel badge; no canvas, font load or per-frame redraw.
function badge(id: ShotId) {
  const glyph = id === 'A' ? [14, 17, 17, 31, 17, 17, 17] : [30, 17, 17, 30, 17, 17, 30];
  const rim = id === 'A' ? [84, 230, 211] : [255, 169, 53];
  const size = 48;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 23.5;
      const dy = 23.5 - y;
      const d = id === 'A' ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy));
      if (d > 23) continue;
      const col = Math.floor(dx / 4 + 2.5);
      const row = glyph[Math.floor(dy / 4 + 3.5)] ?? 0;
      const ink = col >= 0 && col < 5 && row & (16 >> col);
      const rgb = ink ? [255, 238, 195] : d > 20 ? rim : [26, 19, 13];
      pixels.set([...rgb, 255], (y * size + x) * 4);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false, fog: false }));
  marker.name = `overlay.shot.end.${id}`;
  marker.renderOrder = RENDER_ORDER.icons;
  marker.scale.setScalar(0.7);
  marker.visible = false;
  return marker;
}

export function createShotPaths(group: THREE.Group, map: CompiledMap, initial: OverlayStyle) {
  let style = initial;
  function create(id: ShotId) {
    const path = createPathOverlay(map, style, id);
    const marker = badge(id);
    marker.material.depthTest = style.depthTest;
    group.add(path.mesh, marker);
    return { path, marker };
  }
  const slots = new Map<ShotId, ReturnType<typeof create>>();
  return {
    set(options?: ShotPaths) {
      for (const id of ['A', 'B'] as const) {
        const points = options?.find((o) => o.id === id)?.path;
        let slot = slots.get(id);
        const end = points?.at(-1);
        if (!points || points.length < 2 || !end) {
          slot?.path.set(undefined);
          if (slot) slot.marker.visible = false;
          continue;
        }
        if (!slot) {
          slot = create(id);
          slots.set(id, slot);
        }
        slot.path.set({ points, reachableUpTo: points.length - 1, total: 0, warnOA: [] });
        slot.marker.position.set(end.x, end.y + 0.39, end.z);
        slot.marker.visible = true;
      }
    },
    setStyle(next: OverlayStyle) {
      style = next;
      for (const { path, marker } of slots.values()) {
        path.setStyle(next);
        marker.material.depthTest = next.depthTest;
      }
    },
    dispose() {
      for (const { path, marker } of slots.values()) {
        path.dispose();
        marker.material.map?.dispose();
        marker.material.dispose();
        marker.removeFromParent();
      }
      slots.clear();
    },
  };
}
