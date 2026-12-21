import {
  CLOAK_STYLES,
  DEFAULT_APPEARANCE,
  EYE_COLORS,
  FACE_MARKS,
  FACIAL_HAIR_STYLES,
  HAIR_STYLES,
  HEADGEAR_STYLES,
} from '@luprodo/game';
import type { Creature, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AssetLoader } from '../src/assets';
import {
  applyCharacterAppearance,
  type CharacterAppearance3D,
  clearCharacterAppearance,
} from '../src/characters/appearance3d';
import { createCharacter } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';

function rig() {
  const root = new THREE.Group(),
    head = new THREE.Group(),
    chest = new THREE.Group();
  head.name = 'head';
  chest.name = 'chest';
  root.add(chest);
  chest.add(head);
  const apply = (changes: Partial<CharacterAppearance3D>) =>
    applyCharacterAppearance(root, { ...DEFAULT_APPEARANCE, ...changes }, { customFace: true });
  const get = (name: string) => root.getObjectByName(name);
  const mesh = (name: string) => {
    const part = get(name);
    if (!(part instanceof THREE.Mesh)) throw Error(`Missing ${name}`);
    const p = part.geometry.getAttribute('position');
    expect(p.count).toBeGreaterThan(0);
    expect(p.array.every(Number.isFinite)).toBe(true);
    expect(part.geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
    return part as THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
  };
  return { root, head, chest, apply, get, mesh };
}

describe('live creator wardrobe', () => {
  it('uses the game palette and all 12 cuts, with independently dyed ribbons', () => {
    const { apply, get, mesh, root } = rig();
    const silhouettes = new Set<string>();
    expect(HAIR_STYLES).toHaveLength(12);
    for (const hairStyle of HAIR_STYLES) {
      apply({ hairStyle });
      if (hairStyle === 'bald') {
        expect(root.userData.appearanceHair).toBeNull();
        continue;
      }
      const hair = mesh(`hair:${hairStyle}`);
      const size = new THREE.Box3().setFromObject(hair).getSize(new THREE.Vector3());
      silhouettes.add(
        size
          .toArray()
          .map((n) => n.toFixed(3))
          .join(','),
      );
      expect(hair.material.color.getHexString()).toBe(
        (hairStyle === 'hood' ? DEFAULT_APPEARANCE.cloakColor : DEFAULT_APPEARANCE.hairColor).slice(1),
      );
    }
    expect(silhouettes.size).toBe(11);
    for (const accentColor of ['#304880', '#ec637d']) {
      apply({ hairStyle: 'twinTails', accentColor });
      expect(mesh('hair:ribbons').material.color.getHexString()).toBe(accentColor.slice(1));
    }
    apply({ hairStyle: 'bald' });
    expect(get('hair:ribbons')).toBeUndefined();
    clearCharacterAppearance(root);
  });

  it.each(EYE_COLORS)('renders %s irises separate from whites, pupils and catchlights', (eyeColor) => {
    const { apply, mesh, head, root } = rig();
    apply({ eyeColor });
    const iris = mesh('eyes:iris');
    expect(iris.parent).toBe(head);
    expect(iris.material.color.getHexString()).toBe(eyeColor.slice(1));
    const frame = mesh('eyes:frame');
    expect(frame.geometry.getAttribute('color').array).toContain(1);
    expect(frame.geometry.boundingBox?.max.z).toBeGreaterThan(iris.geometry.boundingBox?.max.z ?? Infinity);
    clearCharacterAppearance(root);
  });

  it('covers every beard, head accessory and face mark, including explicit and omitted none', () => {
    const { apply, get, mesh, head, root } = rig();
    for (const [field, options] of [
      ['facialHair', FACIAL_HAIR_STYLES],
      ['headgear', HEADGEAR_STYLES],
      ['faceMark', FACE_MARKS],
    ] as const) {
      for (const value of options) {
        if (value === 'none') continue;
        const name = `${field}:${value}`;
        apply({ [field]: value });
        const part = mesh(name);
        expect(part.parent).toBe(head);
        if (field === 'facialHair')
          expect(part.material.color.getHexString()).toBe(DEFAULT_APPEARANCE.hairColor.slice(1));
        if (value === 'arcaneMark') expect(part.material.emissiveIntensity).toBeGreaterThan(0);
        apply({ [field]: 'none' });
        expect(get(name)).toBeUndefined();
        expect(part.parent).toBeNull();
      }
    }
    clearCharacterAppearance(root);
  });

  it('keeps the default dwarf braids below the eyes and in front of heavy plate on the turntable', () => {
    const { apply, mesh, root, head } = rig();
    head.position.y = 0.22;
    head.scale.setScalar(0.78);
    apply({ speciesId: 'dwarf', outfitStyle: 'heavy' });
    root.updateMatrixWorld(true);
    const frame = mesh('eyes:frame').geometry.boundingBox as THREE.Box3;
    const braid = mesh('species:dwarf:beard');
    const beard = braid.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    const plate = new THREE.Box3().setFromObject(mesh('outfit:heavy:trim'), true);
    let lowestDepth = Infinity;
    let mustacheTop = -Infinity;
    for (let i = 0; i < beard.count; i++) {
      if (Math.abs(beard.getX(i)) < frame.max.x) mustacheTop = Math.max(mustacheTop, beard.getY(i));
      if (beard.getY(i) < -0.07) {
        point.fromBufferAttribute(beard, i).applyMatrix4(braid.matrixWorld);
        lowestDepth = Math.min(lowestDepth, point.z);
      }
    }
    expect(mustacheTop).toBeLessThan(frame.min.y);
    expect(lowestDepth).toBeGreaterThan(plate.max.z);
    const clasp = new THREE.Box3().setFromObject(mesh('species:dwarf:clasp'), true);
    expect(clasp.min.z).toBeGreaterThan(plate.max.z);
    clearCharacterAppearance(root);
  });

  it.each([
    ['dwarf', 'clasp'],
    ['elf', 'ears'],
    ['tiefling', 'horns'],
  ])('refreshes %s jewelry without losing the accent to skin or hair tint', (speciesId, part) => {
    const { apply, mesh, root } = rig();
    const name = `species:${speciesId}:${part}`;
    apply({ speciesId });
    const before = mesh(name);
    const accentColor = '#22edaa';
    apply({ speciesId, accentColor });
    const after = mesh(name);
    expect(after).not.toBe(before);
    const colors = after.geometry.getAttribute('color');
    const swatches = new Set<string>();
    for (let i = 0; i < colors.count; i++) {
      swatches.add(new THREE.Color().fromBufferAttribute(colors, i).multiply(after.material.color).getHexString());
    }
    expect(swatches.has(accentColor.slice(1))).toBe(true);
    apply({ speciesId, accentColor });
    expect(mesh(name)).toBe(after);
    clearCharacterAppearance(root);
  });

  it('keeps dyed dwarf brows after shaving and restores the braid when the override is cleared', () => {
    const { apply, mesh, get, root } = rig();
    const dwarf = { speciesId: 'dwarf', hairStyle: 'bald' } as const;
    apply(dwarf);
    const faceWidth = mesh('appearance:face').geometry.boundingBox?.max.x;
    const beard = mesh('species:dwarf:beard');
    apply({ ...dwarf, facialHair: 'none' });
    expect(get('species:dwarf:beardGroup')).toBeUndefined();
    const features = mesh('species:dwarf:features');
    expect(features.geometry.boundingBox?.max.x).toBeGreaterThan(faceWidth ?? Infinity);
    const dyed = { ...dwarf, hairColor: '#b5562a' };
    apply({ ...dyed, facialHair: 'none' });
    expect(mesh('species:dwarf:features').geometry.getAttribute('color').array).not.toEqual(
      features.geometry.getAttribute('color').array,
    );
    apply({ ...dyed, facialHair: 'goatee' });
    expect(mesh('facialHair:goatee').material.color.getHexString()).toBe('b5562a');
    expect(get('species:dwarf:beard')).toBeUndefined();
    apply(dyed);
    expect(get('facialHair:goatee')).toBeUndefined();
    expect(mesh('species:dwarf:beard')).not.toBe(beard);
    expect(mesh('species:dwarf:beard').material.color.getHexString()).toBe('b5562a');
    clearCharacterAppearance(root);
  });

  it('changes cloak silhouette and hides or restores an existing cape without disposing its source', () => {
    const { apply, get, mesh, root, chest } = rig();
    const original = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
    original.name = 'cape';
    const source = original.material;
    chest.add(original);
    const lengths = new Map<string, number>();
    for (const cloakStyle of CLOAK_STYLES) {
      apply({ cloakStyle });
      expect(original.visible).toBe(false);
      if (cloakStyle === 'none') {
        expect(get('appearance:cape')).toBeUndefined();
        continue;
      }
      const cloth = mesh('appearance:cape');
      expect(cloth.parent).toBe(chest);
      lengths.set(cloakStyle, new THREE.Box3().setFromObject(cloth).getSize(new THREE.Vector3()).y);
      if (cloakStyle === 'royal' || cloakStyle === 'furMantle') expect(mesh(`cloak:${cloakStyle}`).parent).toBe(cloth);
    }
    expect(lengths.get('short')).toBeLessThan(lengths.get('long') ?? 0);
    expect(lengths.get('royal')).toBeGreaterThan(lengths.get('long') ?? Infinity);
    apply({ cloakStyle: 'none' });
    expect(get('appearance:cape')).toBeUndefined();
    clearCharacterAppearance(root);
    expect(original.visible).toBe(true);
    expect(original.material).toBe(source);
    source.dispose();
    original.geometry.dispose();
  });

  it('replaces round creator ears with a finned muzzle or notched tusked profile', () => {
    const { apply, mesh, root } = rig();
    const bounds = (name: string) => mesh(name).geometry.boundingBox as THREE.Box3;
    apply({ speciesId: 'human' });
    const round = bounds('appearance:face').max.x;
    apply({ speciesId: 'elf' });
    const elf = bounds('species:elf:ears');
    apply({ speciesId: 'orc' });
    expect(bounds('appearance:face').max.x).toBeLessThan(round);
    const orc = bounds('species:orc:features');
    expect(orc.max.x).toBeGreaterThan(elf.max.x);
    expect(orc.min.y).toBeLessThan(0.1);
    apply({ speciesId: 'dragonborn' });
    expect(bounds('appearance:face').max.x).toBeLessThan(round);
    const dragon = bounds('species:dragonborn:head');
    expect(dragon.max.z).toBeGreaterThan(0.6);
    expect(dragon.min.z).toBeLessThan(-0.75);
    expect(bounds('species:dragonborn:tail').max.y).toBeLessThan(0);
    apply({ speciesId: 'human' });
    expect(bounds('appearance:face').max.x).toBe(round);
    clearCharacterAppearance(root);
  });

  it.each(['dragonborn', 'goliath', 'aasimar'])('refreshes both %s palettes on live accent edits', (speciesId) => {
    const { apply, root, mesh } = rig();
    apply({ speciesId });
    const parts = root.userData.appearanceSpecies as THREE.Mesh[];
    const previous = parts.slice();
    apply({ speciesId, accentColor: '#22edaa' });
    for (const part of previous) {
      expect(part.parent).toBeNull();
      expect(mesh(part.name).geometry.getAttribute('color').array).not.toEqual(
        part.geometry.getAttribute('color').array,
      );
    }
    clearCharacterAppearance(root);
  });

  it('raises the goliath shoulder ridge with the armor without crowding the gorget', () => {
    const { apply, mesh, root } = rig();
    let lastHeight = 0;
    for (const outfitStyle of ['light', 'medium', 'heavy'] as const) {
      apply({ speciesId: 'goliath', outfitStyle });
      const ridge = mesh('species:goliath:lithoderms').geometry;
      const height = ridge.boundingBox?.max.y ?? 0;
      expect(height).toBeGreaterThan(lastHeight);
      lastHeight = height;
      const pos = ridge.getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(Math.abs(pos.getX(i))).toBeGreaterThan(0.16);
    }
    clearCharacterAppearance(root);
  });

  it('keeps the luminous halo above headwear and the folded wings behind the shoulders', () => {
    const { apply, root, mesh } = rig();
    for (const headgear of HEADGEAR_STYLES) {
      apply({ speciesId: 'aasimar', hairStyle: 'mohawk', headgear });
      const halo = mesh('species:aasimar:halo');
      expect(halo.material.emissiveIntensity).toBeGreaterThan(0);
      const top = (name: string) => mesh(name).geometry.boundingBox?.max.y ?? Infinity;
      const crown = Math.max(top('hair:mohawk'), headgear === 'none' ? 0 : top(`headgear:${headgear}`));
      expect(halo.geometry.boundingBox?.min.y).toBeGreaterThan(crown);
    }
    const wings = mesh('species:aasimar:wings');
    expect(wings.material.emissiveIntensity).toBeGreaterThan(0);
    expect(wings.geometry.boundingBox?.max.z).toBeLessThan(0);
    expect(wings.geometry.boundingBox?.min.z).toBeGreaterThan(-0.65);
    expect(wings.geometry.boundingBox?.max.x).toBeLessThan(0.75);
    clearCharacterAppearance(root);
  });

  it('releases every submitted geometry and material exactly once across 60 switches and all 10 species', () => {
    const { apply, root, head, chest } = rig();
    const counts = new Map<THREE.BufferGeometry | THREE.Material, number>();
    const pick = <T>(list: readonly T[], i: number) => list[i % list.length] as T;
    for (let i = 0; i < 60; i++) {
      const changes = {
        speciesId: pick(
          ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'gnome', 'dragonborn', 'goliath', 'orc', 'aasimar'],
          i,
        ),
        hairStyle: pick(HAIR_STYLES, i),
        eyeColor: pick(EYE_COLORS, i),
        headgear: pick(HEADGEAR_STYLES, i),
        faceMark: pick(FACE_MARKS, i),
        ...(i % 3 === 0 ? {} : { facialHair: pick(FACIAL_HAIR_STYLES, i) }),
        cloakStyle: pick(CLOAK_STYLES, i),
      };
      apply(changes);
      const live = new Set<THREE.BufferGeometry | THREE.Material>();
      root.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        for (const resource of [node.geometry, node.material]) {
          live.add(resource);
          if (counts.has(resource)) continue;
          counts.set(resource, 0);
          resource.addEventListener('dispose', () => counts.set(resource, (counts.get(resource) ?? 0) + 1));
        }
      });
      apply(changes);
      for (const [part, n] of counts)
        if (n !== (live.has(part) ? 0 : 1)) throw Error(`Unexpected disposal count ${n} at ${i}`);
    }
    clearCharacterAppearance(root);
    clearCharacterAppearance(root);
    expect(new Set(counts.values())).toEqual(new Set([1]));
    expect(head.children).toHaveLength(0);
    expect(chest.children).toEqual([head]);
  });

  it('replaces baked eyes on the combat clone only and tracks all custom meshes for rendering', () => {
    const { root: scene } = rig();
    const stock = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    stock.name = 'Knight_Head';
    scene.add(stock);
    const assets = { get: () => ({ scene, animations: [] }), has: () => false } as unknown as AssetLoader;
    const mats = createMaterialFactory('toon');
    const view = createCharacter(
      assets,
      mats,
      { id: 'hero', templateId: 'kairen', modelKey: 'kairen-irsan', equipment: {} } as unknown as Creature,
      { items: {} } as GameState,
      undefined,
      {
        ...DEFAULT_APPEARANCE,
        hairStyle: 'noble',
        headgear: 'glasses',
        faceMark: 'scar',
        facialHair: 'goatee',
        eyeColor: '#2e8b57',
        cloakStyle: 'royal',
      },
    );
    expect(stock.visible).toBe(true);
    expect(view.model.getObjectByName(stock.name)?.visible).toBe(false);
    const names = view.meshes.map((m) => m.name);
    expect(names).not.toContain(stock.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'hair:noble',
        'appearance:face',
        'eyes:iris',
        'headgear:glasses',
        'facialHair:goatee',
        'faceMark:scar',
        'cloak:royal',
      ]),
    );
    view.dispose();
    expect(view.model.getObjectByName('appearance:face')).toBeUndefined();
    stock.geometry.dispose();
    stock.material.dispose();
    mats.dispose();
  });
});
