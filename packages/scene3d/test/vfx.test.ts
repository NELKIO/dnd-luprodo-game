import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { healBurst } from '../src/vfx/heal';
import { createParticleSystem } from '../src/vfx/particles';

const at = new THREE.Vector3(2, 1, 3);
const camera = new THREE.PerspectiveCamera();
const effects: [string, number, number, (fx: AnimeCombat) => void][] = [
  ['slash', 0.22, 1, (fx) => fx.slash(at, 'slashing')],
  ['crit', 0.38, 2, (fx) => fx.crit(at)],
  ['shield', 0.45, 2, (fx) => fx.shield(at)],
  ['cast', 0.42, 1, (fx) => fx.cast(at, 'fire')],
  ['halo', 0.45, 1, (fx) => fx.halo(at, 1.7)],
  ['wave', 0.35, 1, (fx) => fx.wave(at)],
];

describe('AnimeCombat', () => {
  it.each(effects)('%s: expires and releases active resources on teardown', (_, duration, count, spawn) => {
    const fx = new AnimeCombat();
    for (const early of [false, true]) {
      spawn(fx);
      const meshes = fx.vfxGroup.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
      expect(meshes).toHaveLength(count);
      const disposals = meshes.flatMap((m) => [vi.spyOn(m.geometry, 'dispose'), vi.spyOn(m.material, 'dispose')]);
      fx.tick(duration / 2, camera);
      expect(meshes).toHaveLength(count);
      for (const m of meshes) {
        expect(m.material.opacity).toBeGreaterThan(0);
        expect(m.material.opacity).toBeLessThan(1);
      }
      if (early) fx.dispose();
      else fx.tick(duration / 2, camera);
      expect(meshes).toHaveLength(0);
      fx.dispose();
      for (const spy of disposals) expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it('uses the particle clock and clears the healing halo with the scene', () => {
    const ps = createParticleSystem();
    const group = ps.combat?.vfxGroup;
    expect(group?.parent).toBe(ps.group);
    healBurst(ps, at);
    expect(group?.children).toHaveLength(1);
    ps.update(0.45, camera, 720);
    expect(group?.children).toHaveLength(0);
    healBurst(ps, at);
    ps.clear();
    expect(group?.children).toHaveLength(0);
    healBurst(ps, at);
    ps.dispose();
    expect(group?.children).toHaveLength(0);
    expect(group?.parent).toBeNull();
  });
});
