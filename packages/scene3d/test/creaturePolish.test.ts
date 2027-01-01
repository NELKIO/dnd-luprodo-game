import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createBestiaryCharacter } from '../src/characters/bestiary12Models';
import { createProceduralBossCharacter, createProceduralFiendCharacter } from '../src/characters/highModels';
import { clipMapFor, createSpiritualWeaponTemplate } from '../src/characters/loadCharacter';
import { createProceduralBeastCharacter, createProceduralSummonCharacter } from '../src/characters/proceduralCreatures';
import { createWave2cBossCharacter } from '../src/characters/wave2cModels';
import { createWave2dBossCharacter } from '../src/characters/wave2dModels';
import { createWave4aCharacter } from '../src/characters/wave4aModels';
import { createMaterialFactory } from '../src/materials/palette';

it.each(['death', 'downed'] as const)(
  'settles and freezes real rig details through %s, then resumes on recovery',
  (action) => {
    const mats = createMaterialFactory('pbr');
    const actor = { id: 'fallen' };
    for (const view of [
      createWave2cBossCharacter(mats, actor, 'adultCrimsonDragon'),
      createWave2cBossCharacter(mats, actor, 'stormTempestGiant'),
      createWave2cBossCharacter(mats, actor, 'starspawnBeholder'),
      createWave4aCharacter(mats, actor, 'ancientMagmaWyrm'),
      createBestiaryCharacter(mats, actor, 'abyssalHydra'),
      createBestiaryCharacter(mats, actor, 'boneGolem'),
    ]) {
      const body = view.model.getObjectByName(`${view.key}:body`);
      expect.assert(body);
      const snapshot = () => {
        view.root.updateMatrixWorld(true);
        const poses: number[][] = [];
        body.traverse((obj) => poses.push(obj.matrix.toArray()));
        return poses;
      };
      view.root.position.set(6, 3, 5);
      view.root.rotation.y = 1.2;
      view.animator.update(0.65);
      view.animator.play(action);
      const secondary = snapshot().slice(1);
      view.animator.update(0.18);
      expect(snapshot().slice(1), view.key).toEqual(secondary);
      const halfway = body.scale.y;
      expect(halfway).toBeLessThan(1);
      view.animator.update(0.5);
      expect(body.scale.y).toBeLessThan(halfway);
      const resting = snapshot();
      expect(resting.slice(1), view.key).toEqual(secondary);
      const floor = Math.min(...view.meshes.map((mesh) => new THREE.Box3().setFromObject(mesh, true).min.y));
      expect(floor, view.key).toBeCloseTo(view.root.position.y, 3);
      view.animator.update(2.4);
      expect(snapshot(), view.key).toEqual(resting);
      view.animator.setBase('idle', { instant: true });
      view.animator.update(0.22);
      expect(snapshot().slice(1), view.key).not.toEqual(secondary);
      view.dispose();
    }
    mats.dispose();
  },
);

it('preconfigures spectral transparency and keeps the material versions stable through spawn and death', () => {
  const mats = createMaterialFactory('pbr');
  const view = createProceduralSummonCharacter(mats, { id: 'spirit' }, 'guardianOfFaith');
  const materials: THREE.Material[] = view.meshes.flatMap((m) => m.material);
  expect(materials.length).toBeGreaterThan(0);
  const versions = materials.map((m) => m.version);
  expect(materials.every((m) => m.transparent && !m.depthWrite)).toBe(true);
  view.animator.play('spawn');
  expect(materials.every((m) => m.opacity === 0)).toBe(true);
  view.animator.update(0.7);
  expect(materials.every((m) => m.opacity > 0)).toBe(true);
  view.animator.play('death');
  view.animator.update(0.7);
  expect(materials.every((m) => m.opacity === 0)).toBe(true);
  expect(materials.map((m) => m.version)).toEqual(versions);
  view.dispose();
  mats.dispose();
});

it('shares a scaled unit pick mesh across rigs until the last owner releases it', () => {
  const mats = createMaterialFactory('pbr');
  const big = createWave2cBossCharacter(mats, { id: 'big' }, 'stormTempestGiant');
  const weapon = createSpiritualWeaponTemplate(mats);
  const small = weapon.create('small');
  const a = big.collider as THREE.Mesh;
  const b = small.collider as THREE.Mesh;
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(b.material);
  for (const view of [big, small]) {
    const bounds = new THREE.Box3().setFromObject(view.collider);
    expect(bounds.min.y).toBeCloseTo(0);
    expect(bounds.max.y).toBeCloseTo(view.height);
    expect(bounds.max.x).toBeCloseTo(view.def.radius);
  }
  const dispose = vi.spyOn(a.geometry, 'dispose');
  big.dispose();
  big.dispose();
  small.dispose();
  expect(dispose).not.toHaveBeenCalled();
  weapon.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  mats.dispose();
});

it.each(['skeleton', 'wolf'] as const)(
  'uses a slow live prone clip for %s distinct from both unconscious and dead',
  (rig) => {
    const clips = clipMapFor(rig);
    expect.assert(clips.proneLoop);
    expect(clips.proneLoop.timeScale).toBeLessThan(1);
    expect(clips.proneLoop.clip).not.toEqual(clips.downed?.clip);
    expect(clips.proneLoop.clip).not.toEqual(clips.death?.clip);
  },
);

it('alternates planted and recovering legs relative to the body, with diagonal pairs in step', () => {
  const mats = createMaterialFactory('pbr');
  const actor = { id: 'moving' };
  for (const [view, count] of [
    [createProceduralBeastCharacter(mats, actor, 'brownBear'), 4],
    [createProceduralBeastCharacter(mats, actor, 'giantCrocodile'), 4],
    [createProceduralBeastCharacter(mats, actor, 'trex'), 2],
    [createProceduralSummonCharacter(mats, actor, 'faithfulHound'), 4],
    [createProceduralSummonCharacter(mats, actor, 'bestialSpirit'), 4],
    [createProceduralSummonCharacter(mats, actor, 'giantInsect'), 6],
    [createBestiaryCharacter(mats, actor, 'manticoreHunter'), 4],
    [createWave2cBossCharacter(mats, actor, 'adultCrimsonDragon'), 4],
    [createWave4aCharacter(mats, actor, 'pitFiendSovereign'), 2],
    [createProceduralBossCharacter(mats, actor, 'titanIronGolem'), 2],
  ] as const) {
    const hips = view.model.getObjectsByProperty('type', 'Group').filter((g) => g.name.includes(':hip:'));
    expect(hips, view.key).toHaveLength(count);
    view.animator.setBase('walk');
    view.animator.update(0.13);
    const first = hips.map((h) => h.rotation.x);
    expect(
      first.filter((x) => x > 0.1),
      view.key,
    ).toHaveLength(count / 2);
    expect(
      hips.filter((h) => h.scale.y < 1),
      view.key,
    ).toHaveLength(count / 2);
    if (count === 4) {
      const diagonal = hips.map((h) => Math.sign(h.position.x * h.position.z * h.rotation.x));
      expect(new Set(diagonal).size, view.key).toBe(1);
    }
    view.animator.update(0.5);
    for (const [i, hip] of hips.entries()) {
      expect(hip.getObjectsByProperty('type', 'Mesh').length).toBeGreaterThan(0);
      expect(hip.rotation.x * (first[i] ?? 0), view.key).toBeLessThan(0);
    }
    view.animator.setBase('idle', { instant: true });
    expect(hips.every((h) => h.rotation.x === 0 && h.scale.y === 1)).toBe(true);
    view.dispose();
  }
  mats.dispose();
});

it('keeps the two-handed yoke close to the torso while the legs run', () => {
  const mats = createMaterialFactory('toon');
  const view = createBestiaryCharacter(mats, { id: 'orc' }, 'orcBerserker');
  const yoke = view.model.getObjectByName(`${view.key}:bronze-pauldrons`)?.parent;
  expect.assert(yoke);
  view.animator.setBase('run');
  view.animator.update(0.17);
  expect(Math.abs(yoke.rotation.x)).toBeGreaterThan(0.1);
  expect(Math.abs(yoke.rotation.x)).toBeLessThanOrEqual(0.14);
  view.dispose();
  mats.dispose();
});

it.each(['fiendishSpiritDemon', 'fiendishSpiritDevil'] as const)('wags %s at the tail root, not the centre', (id) => {
  const mats = createMaterialFactory('pbr');
  const view = createProceduralFiendCharacter(mats, { id }, id);
  const mesh = view.model.getObjectByName(`${view.key}:tail`);
  expect.assert(mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.ConeGeometry);
  const body = view.model.getObjectByName(`${view.key}:body`);
  expect.assert(body);
  const point = (side: number) =>
    body.worldToLocal(mesh.localToWorld(new THREE.Vector3(0, (side * mesh.geometry.parameters.height) / 2, 0)));
  const base = point(-1),
    tip = point(1);
  view.animator.update(0.53);
  expect(point(-1).distanceTo(base)).toBeLessThan(1e-6);
  expect(point(1).distanceTo(tip)).toBeGreaterThan(0.1);
  view.dispose();
  mats.dispose();
});

it.each(['cast', 'attack_ranged'] as const)('raises the staff for %s without a melee lunge or chop', (action) => {
  const mats = createMaterialFactory('pbr');
  const view = createProceduralBossCharacter(mats, { id: 'mage' }, 'archmageOfEclipse');
  const staff = view.model.getObjectByName(`${view.key}:staff`)?.parent;
  const body = view.model.getObjectByName(`${view.key}:body`);
  const orb = view.model.getObjectByName(`${view.key}:cast-orb`);
  expect.assert(staff && body && orb instanceof THREE.Mesh);
  const glow = orb.material.emissiveIntensity;
  const baseY = body.position.y;
  view.animator.play(action);
  view.animator.update(0.21);
  expect(staff.rotation.x).toBeLessThan(-1);
  expect(body.position.y).toBeGreaterThan(baseY);
  expect(orb.material.emissiveIntensity).toBeGreaterThan(glow);
  view.animator.update(0.14);
  expect(body.position.z).toBeLessThanOrEqual(0.08);
  expect(staff.rotation.x).toBeLessThan(-0.9);
  view.animator.update(0.4);
  expect(staff.rotation.x).toBe(0);
  expect(orb.material.emissiveIntensity).toBe(glow);
  view.animator.play('attack_melee');
  view.animator.update(0.35);
  expect(body.position.z).toBeGreaterThan(0.25);
  expect(staff.rotation.x).toBeGreaterThan(0);
  view.dispose();
  mats.dispose();
});

it.each([
  ['solarSeraph', 'visor'],
  ['dreadLichSovereign', 'crown--2'],
  ['abyssalBalorOverlord', 'horns'],
  ['imperialEclipseEmperor', 'imperial-crown'],
] as const)('turns the %s face and headdress together during idle and roar', (id, detail) => {
  const mats = createMaterialFactory('toon');
  const view = createWave2dBossCharacter(mats, { id }, id);
  const head = view.model.getObjectByName(`${view.key}:mask`)?.parent;
  expect.assert(head);
  expect(head.parent?.name).toBe(`${view.key}:body`);
  expect(view.model.getObjectByName(`${view.key}:${detail}`)?.parent).toBe(head);
  view.animator.update(0.6);
  expect(head.rotation.y).toBeGreaterThan(0.02);
  view.animator.play('beast_roar');
  view.animator.update(0.28);
  expect(head.rotation.x).toBeLessThan(-0.3);
  if (id !== 'dreadLichSovereign') {
    const leg = view.model.getObjectByName(`${view.key}:greave-1`);
    expect.assert(leg instanceof THREE.Mesh);
    expect(leg.geometry.hasAttribute('color')).toBe(true);
  }
  view.dispose();
  mats.dispose();
});

it('shares descriptor-cached bases across summon ids without sharing animated materials', () => {
  const mats = createMaterialFactory('pbr');
  const get = vi.spyOn(mats, 'get');
  const a = createProceduralSummonCharacter(mats, { id: 'a' }, 'guardianOfFaith');
  const b = createProceduralSummonCharacter(mats, { id: 'b' }, 'celestialSpirit');
  const bases = get.mock.calls.flatMap(([req], i) => (req.color === '#fff6d0' ? [get.mock.results[i]?.value] : []));
  expect(bases).toHaveLength(2);
  expect(bases[0]).toBe(bases[1]);
  const torso = b.model.getObjectByName(`${b.key}:torso`);
  expect.assert(torso instanceof THREE.Mesh);
  const opacity = torso.material.opacity;
  a.animator.play('spawn');
  expect(torso.material.opacity).toBe(opacity);
  expect(torso.material).not.toBe(bases[0]);
  a.dispose();
  b.dispose();
  mats.dispose();
});
