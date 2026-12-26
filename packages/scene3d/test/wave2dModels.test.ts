import { createSession } from '@luprodo/game';
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { CHARACTER_DEFS, createCharacter, wave2dBossIdOf } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';

it.each([
  ['solarSeraph', 'quill-9'],
  ['dreadLichSovereign', 'phylactery'],
  ['abyssalBalorOverlord', 'fire-whip'],
  ['imperialEclipseEmperor', 'black-sun'],
] as const)('builds, animates and disposes %s', (templateId, signature) => {
  const state = createSession({ autoAi: false }).getState();
  const mats = createMaterialFactory('toon');
  const modelKey = `proc:${templateId}`;
  expect(wave2dBossIdOf({ modelKey })).toBe(templateId);
  expect(wave2dBossIdOf({ modelKey: 'iron-king', templateId })).toBe(templateId);
  const view = createCharacter(
    null,
    mats,
    { ...Object.values(state.entities)[0], id: templateId, templateId, modelKey } as Creature,
    state,
  );
  expect(view.def).toBe(CHARACTER_DEFS[modelKey]);
  expect(view.key).toBe(`summon:${templateId}`);
  expect(view.meshes.some((mesh) => mesh.name.endsWith(`:${signature}`))).toBe(true);
  for (const action of ['spawn', 'walk', 'attack_melee', 'channel', 'death'] as const) {
    view.animator.play(action);
    view.animator.update(0.18);
    view.root.updateMatrixWorld(true);
    for (const mesh of view.meshes) expect(mesh.matrixWorld.elements.every(Number.isFinite)).toBe(true);
  }
  const geometries = new Set<THREE.BufferGeometry>();
  view.root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      expect(o.geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
      geometries.add(o.geometry);
    }
  });
  const disposers = [...geometries].map((geometry) => vi.spyOn(geometry, 'dispose'));
  view.dispose();
  for (const dispose of disposers) expect(dispose).toHaveBeenCalledOnce();
  mats.dispose();
});
