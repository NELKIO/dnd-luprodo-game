import { type Creature, compileMap, type GameState, type MapDef, type MapProp } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildArena } from '../src/arena';
import { arenaProp, forgeFire } from '../src/arenaProps';
import type { AssetLoader } from '../src/assets';
import type { KitContext } from '../src/buildMap';
import { createCharacter } from '../src/characters/loadCharacter';
import {
  applyCharacterAppearance,
  attachEquipmentVisuals,
  buildHairMesh,
  type CharacterAppearance3D,
  createCharacterPreviewStage,
  createMaterialFactory,
  disposeAppearance,
} from '../src/index';
import { disposeObject3D } from '../src/scene3d';
import { Sculpt } from '../src/sculpt';

const BASE_APPEARANCE: CharacterAppearance3D = {
  bodyType: 'athletic',
  heightScale: 1,
  skinTone: '#edbb92',
  hairStyle: 'short',
  hairColor: '#57352c',
  outfitPrimary: '#304880',
  outfitSecondary: '#242233',
  accentColor: '#ebc775',
  cloakColor: '#992e46',
};

function assertFiniteGeometry(obj: THREE.Object3D, label: string): number {
  let meshCount = 0;
  obj.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    meshCount++;
    const pos = node.geometry.getAttribute('position');
    expect(pos, `${label}: position attribute`).toBeDefined();
    expect(pos.count, `${label}: vertex count`).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i)), `${label}: x[${i}]`).toBe(true);
      expect(Number.isFinite(pos.getY(i)), `${label}: y[${i}]`).toBe(true);
      expect(Number.isFinite(pos.getZ(i)), `${label}: z[${i}]`).toBe(true);
    }
    node.geometry.computeBoundingBox();
    const size = node.geometry.boundingBox?.getSize(new THREE.Vector3());
    expect(size && size.lengthSq() > 0, `${label}: non-empty bounding box`).toBe(true);
  });
  return meshCount;
}

function makeTestRig() {
  const root = new THREE.Group();
  const chest = new THREE.Group();
  chest.name = 'chest';
  root.add(chest);

  const head = new THREE.Group();
  head.name = 'head';
  chest.add(head);

  const handR = new THREE.Group();
  handR.name = 'handslot.r';
  chest.add(handR);

  const handL = new THREE.Group();
  handL.name = 'handslot.l';
  chest.add(handL);

  const skinMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 8, 6),
    new THREE.MeshToonMaterial({ color: '#ffffff' }),
  );
  skinMesh.name = 'face';
  skinMesh.userData.appearanceSlot = 'skinTone';
  head.add(skinMesh);

  const tunicMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.6, 0.3),
    new THREE.MeshToonMaterial({ color: '#ffffff' }),
  );
  tunicMesh.name = 'torso';
  tunicMesh.userData.appearanceSlot = 'outfitPrimary';
  chest.add(tunicMesh);

  const bootsMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.3, 0.3),
    new THREE.MeshToonMaterial({ color: '#ffffff' }),
  );
  bootsMesh.name = 'boots';
  bootsMesh.userData.appearanceSlot = 'outfitSecondary';
  root.add(bootsMesh);

  const buckleMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.1, 0.1),
    new THREE.MeshToonMaterial({ color: '#ffffff' }),
  );
  buckleMesh.name = 'buckle';
  buckleMesh.userData.appearanceSlot = 'accentColor';
  chest.add(buckleMesh);

  return { root, chest, head, handR, handL, skinMesh, tunicMesh, bootsMesh, buckleMesh };
}

function makeKitContext(): KitContext {
  const mats = createMaterialFactory('toon');
  return {
    assets: { has: () => false } as unknown as AssetLoader,
    mats,
  };
}

describe('appearance3d', () => {
  const NON_BALD_STYLES = ['short', 'long', 'ponytail', 'spiky', 'braid', 'hood'] as const;

  it.each(NON_BALD_STYLES)('buildHairMesh строит непустую конечную геометрию для стиля %s', (style) => {
    const hair = buildHairMesh(style, '#92513d');
    expect(hair).not.toBeNull();
    const meshCount = assertFiniteGeometry(hair as THREE.Object3D, `hair:${style}`);
    expect(meshCount).toBeGreaterThanOrEqual(1);
    expect(hair?.name).toBe(`hair:${style}`);
  });

  it('buildHairMesh возвращает null для стиля bald', () => {
    expect(buildHairMesh('bald', '#57352c')).toBeNull();
  });

  it('applyCharacterAppearance обновляет масштаб, цвета и причёску, не плодя дочерние узлы при повторных вызовах', () => {
    const rig = makeTestRig();
    const baseHeadChildren = rig.head.children.length;
    const baseChestChildren = rig.chest.children.length;

    applyCharacterAppearance(rig.root, BASE_APPEARANCE);

    expect(rig.root.scale.x).toBeCloseTo(1, 5);
    expect(rig.root.scale.y).toBeCloseTo(1, 5);
    expect(rig.head.children.length).toBe(baseHeadChildren + 1);
    expect(rig.chest.children.length).toBe(baseChestChildren + 1); // cape
    expect((rig.skinMesh.material as THREE.MeshToonMaterial).color.getHexString()).toBe(
      new THREE.Color(BASE_APPEARANCE.skinTone).getHexString(),
    );
    expect((rig.tunicMesh.material as THREE.MeshToonMaterial).color.getHexString()).toBe(
      new THREE.Color(BASE_APPEARANCE.outfitPrimary).getHexString(),
    );

    const firstHair = rig.root.userData.appearanceHair as THREE.Mesh;
    expect(firstHair).toBeInstanceOf(THREE.Mesh);

    // Повторные вызовы с разными стилями/масштабом/цветами не должны накапливать дочерние узлы.
    const updates: CharacterAppearance3D[] = [
      { ...BASE_APPEARANCE, bodyType: 'slim', heightScale: 0.9, hairStyle: 'ponytail', hairColor: '#ffe297' },
      { ...BASE_APPEARANCE, bodyType: 'sturdy', heightScale: 1.12, hairStyle: 'braid', outfitPrimary: '#992e46' },
      { ...BASE_APPEARANCE, hairStyle: 'hood', cloakColor: '#467454' },
      { ...BASE_APPEARANCE, hairStyle: 'spiky', hairColor: '#ed527d' },
    ];
    for (const next of updates) {
      applyCharacterAppearance(rig.root, next);
      expect(rig.head.children.length).toBe(baseHeadChildren + 1);
      expect(rig.chest.children.length).toBe(baseChestChildren + 1);
    }

    expect(firstHair.parent).toBeNull();
    expect(rig.root.scale.x).toBeCloseTo(1, 5);

    // Переключение на bald удаляет причёску полностью.
    applyCharacterAppearance(rig.root, {
      ...BASE_APPEARANCE,
      bodyType: 'sturdy',
      heightScale: 1.15,
      hairStyle: 'bald',
    });
    expect(rig.head.children.length).toBe(baseHeadChildren);
    expect(rig.root.userData.appearanceHair).toBeNull();
    expect(rig.root.scale.x).toBeCloseTo(1.14, 5);
    expect(rig.root.scale.y).toBeCloseTo(1.15, 5);

    // disposeAppearance восстанавливает исходные материалы и масштаб, убирая плащ.
    disposeAppearance(rig.root);
    expect(rig.chest.children.length).toBe(baseChestChildren);
    expect(rig.root.scale.x).toBeCloseTo(1, 5);
    expect(rig.root.scale.y).toBeCloseTo(1, 5);
  });
});

describe('arenas & carved props', () => {
  it.each(['trialCourtyard', 'academyHall', 'provincialRoad', 'throneHall'] as const)(
    'арена %s собирается buildArena с валидной конечной геометрией',
    async (mapId) => {
      const mod = (await import(
        new URL(`../../content/packs/campaign-stage0/maps/${mapId}.ts`, import.meta.url).href
      )) as Record<string, MapDef>;
      const mapDef = mod[mapId];
      expect(mapDef, mapId).toBeDefined();
      const compiled = compileMap(mapDef as MapDef);
      const kc = makeKitContext();
      const group = buildArena(compiled, kc);
      expect(group.name).toBe(`arena:${mapId}`);
      const meshes = assertFiniteGeometry(group, `arena:${mapId}`);
      if (mapId !== 'trialCourtyard') {
        expect(meshes, `${mapId}: arena geometry meshes`).toBeGreaterThan(0);
      }
      kc.mats.dispose();
    },
  );

  const NEW_PROPS = ['throne', 'brazier', 'desk', 'bookshelf', 'wagon', 'tree', 'boulder', 'banner_royal'] as const;

  it.each(NEW_PROPS)('проп %s строится arenaProp с непустой конечной геометрией', async (kind) => {
    const mod = (await import(
      new URL('../../content/packs/campaign-stage0/maps/academyHall.ts', import.meta.url).href
    )) as Record<string, MapDef>;
    const compiled = compileMap(mod.academyHall as MapDef);
    const kc = makeKitContext();
    const prop: MapProp = {
      id: `test_${kind}`,
      kind,
      pos: { x: 4, y: 0, z: 4 },
      rotY: 0,
      ...(kind === 'banner_royal'
        ? {}
        : { blocks: { min: { x: -0.6, y: 0, z: -0.6 }, max: { x: 0.6, y: 1.4, z: 0.6 } } }),
    };
    const mesh = arenaProp(kc, compiled, prop);
    expect(assertFiniteGeometry(mesh, `prop:${kind}`)).toBe(1);
    if (kind === 'brazier') {
      const fire = forgeFire(kc);
      expect(assertFiniteGeometry(fire, 'prop:brazier:fire')).toBe(1);
    }
    kc.mats.dispose();
  });
});

describe('previewStage', () => {
  it('attachEquipmentVisuals прикрепляет и заменяет снаряжение без утечки узлов', () => {
    const rig = makeTestRig();
    const baseR = rig.handR.children.length;
    const baseL = rig.handL.children.length;
    const baseChest = rig.chest.children.length;

    attachEquipmentVisuals(rig.root, {
      mainHand: 'longsword',
      offHand: 'mentorShield',
      ranged: 'longbow',
      body: 'chainMail',
    });
    expect(rig.handR.children.length).toBe(baseR + 1);
    expect(rig.handL.children.length).toBe(baseL + 1);
    expect(rig.chest.children.length).toBe(baseChest + 2); // back bow + armor
    expect(assertFiniteGeometry(rig.root, 'equip:knight')).toBeGreaterThan(4);

    // Замена на посох и робу — старые мечи/щиты удалены.
    attachEquipmentVisuals(rig.root, {
      mainHand: 'quarterstaff',
      body: 'mageRobe',
    });
    expect(rig.handR.children.length).toBe(baseR + 1);
    expect(rig.handL.children.length).toBe(baseL);
    expect(rig.chest.children.length).toBe(baseChest + 1);

    // Полное снятие снаряжения.
    attachEquipmentVisuals(rig.root, {});
    expect(rig.handR.children.length).toBe(baseR);
    expect(rig.handL.children.length).toBe(baseL);
    expect(rig.chest.children.length).toBe(baseChest);
  });

  it('createCharacterPreviewStage безопасно работает в headless-среде без WebGL', () => {
    const fakeContainer = {
      clientWidth: 320,
      clientHeight: 420,
      ownerDocument: {
        createElement: () => ({
          getContext: () => null,
        }),
      },
    } as unknown as HTMLElement;

    const stage = createCharacterPreviewStage(fakeContainer, {
      initial: BASE_APPEARANCE,
      equipment: { mainHand: 'longsword', offHand: 'shield', body: 'leather' },
    });

    expect(() =>
      stage.setAppearance({
        ...BASE_APPEARANCE,
        hairStyle: 'ponytail',
        hairColor: '#ed527d',
        bodyType: 'slim',
      }),
    ).not.toThrow();
    expect(() => stage.setEquipment({ mainHand: 'quarterstaff', ranged: 'shortbow', body: 'mageRobe' })).not.toThrow();
    expect(() => stage.resize(400, 520)).not.toThrow();
    expect(() => stage.dispose()).not.toThrow();
    expect(() => stage.dispose()).not.toThrow();
  });
});

describe('geometry safety & GPU cleanup regressions', () => {
  it('Sculpt.rod() пропускает вырожденные отрезки нулевой длины без NaN-нормалей', () => {
    const empty = new Sculpt();
    empty.rod('#ffffff', [1, 2, 3], [1, 2, 3], 0.1);
    empty.rod('#ffffff', [0, 0, 0], [1e-7, 0, 0], 0.1);
    empty.rod('#ffffff', [0, 0, 0], [Number.NaN, 0, 0], 0.1);
    const emptyGeo = empty.geometry();
    expect(emptyGeo.getAttribute('position').count).toBe(0);
    expect(emptyGeo.getAttribute('normal').count).toBe(0);
    emptyGeo.dispose();

    const mixed = new Sculpt();
    mixed.rod('#ff0000', [2, 2, 2], [2, 2, 2], 0.2);
    mixed.rod('#00ff00', [0, 0, 0], [0, 1.5, 0], 0.08, 0.05, 6);
    const geo = mixed.geometry();
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    expect(pos.count).toBeGreaterThan(0);
    expect(nor.count).toBe(pos.count);
    for (let i = 0; i < nor.count; i++) {
      expect(Number.isFinite(nor.getX(i))).toBe(true);
      expect(Number.isFinite(nor.getY(i))).toBe(true);
      expect(Number.isFinite(nor.getZ(i))).toBe(true);
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
    geo.dispose();
  });

  it('disposeObject3D сохраняет общие кэш-текстуры и освобождает локальные', () => {
    const group = new THREE.Group();
    const sharedTex = new THREE.Texture();
    sharedTex.userData.shared = true;
    const localTex = new THREE.Texture();
    const sharedUniformTex = new THREE.Texture();
    sharedUniformTex.userData.shared = true;
    const localUniformTex = new THREE.Texture();

    const sharedDispose = vi.spyOn(sharedTex, 'dispose');
    const localDispose = vi.spyOn(localTex, 'dispose');
    const sharedUniformDispose = vi.spyOn(sharedUniformTex, 'dispose');
    const localUniformDispose = vi.spyOn(localUniformTex, 'dispose');

    const geoA = new THREE.BoxGeometry(1, 1, 1);
    const matA = new THREE.MeshStandardMaterial({ map: sharedTex, normalMap: localTex });
    const geoADispose = vi.spyOn(geoA, 'dispose');
    const matADispose = vi.spyOn(matA, 'dispose');

    const geoB = new THREE.PlaneGeometry(1, 1);
    const matB = new THREE.ShaderMaterial({
      uniforms: {
        uShared: { value: sharedUniformTex },
        uLocal: { value: localUniformTex },
      },
    });
    const geoBDispose = vi.spyOn(geoB, 'dispose');
    const matBDispose = vi.spyOn(matB, 'dispose');

    group.add(new THREE.Mesh(geoA, matA), new THREE.Mesh(geoB, matB));
    disposeObject3D(group);

    expect(sharedDispose).not.toHaveBeenCalled();
    expect(sharedUniformDispose).not.toHaveBeenCalled();
    expect(localDispose).toHaveBeenCalledOnce();
    expect(localUniformDispose).toHaveBeenCalledOnce();
    expect(geoADispose).toHaveBeenCalledOnce();
    expect(matADispose).toHaveBeenCalledOnce();
    expect(geoBDispose).toHaveBeenCalledOnce();
    expect(matBDispose).toHaveBeenCalledOnce();

    sharedTex.dispose();
    sharedUniformTex.dispose();
  });

  it('createCharacter освобождает геометрии extras и включает очки в meshes', () => {
    const modelScene = new THREE.Group();
    const head = new THREE.Group();
    head.name = 'head';
    modelScene.add(head);

    const assets = {
      has: () => false,
      get: () => ({ key: 'mock', scene: modelScene, animations: [] }),
    } as unknown as AssetLoader;
    const mats = createMaterialFactory('toon');
    const creature = {
      id: 'pim1',
      templateId: 'pim',
      modelKey: 'pim-okar',
      equipment: {},
    } as unknown as Creature;
    const state = { items: {} } as unknown as GameState;

    const view = createCharacter(assets, mats, creature, state);
    expect(view.meshes).toHaveLength(2);
    const ringGeo = (view.meshes[0] as THREE.Mesh).geometry;
    expect((view.meshes[1] as THREE.Mesh).geometry).toBe(ringGeo);
    const disposeSpy = vi.spyOn(ringGeo, 'dispose');

    view.dispose();
    expect(disposeSpy).toHaveBeenCalledOnce();
    mats.dispose();
  });
});
