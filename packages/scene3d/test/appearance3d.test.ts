import { FACIAL_HAIR_STYLES } from '@luprodo/game';
import { type Creature, compileMap, type GameState, type MapDef, type MapProp } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildArena } from '../src/arena';
import { arenaProp, forgeFire } from '../src/arenaProps';
import type { AssetLoader } from '../src/assets';
import { buildBackdrop } from '../src/backdrop';
import type { KitContext } from '../src/buildMap';
import { type OutfitStyle, resolveSpeciesId, type SpeciesId } from '../src/characters/appearance3d';
import { makeVisual, resetEquipmentProcs, visualForItem } from '../src/characters/equipmentVisuals';
import { createCharacter } from '../src/characters/loadCharacter';
import {
  applyCharacterAppearance,
  attachEquipmentVisuals,
  buildHairMesh,
  type CharacterAppearance3D,
  createCharacterPreviewStage,
  createMaterialFactory,
  disposeAppearance,
  HEROIC_PROPORTIONS,
  proportions,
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

  const earR = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshToonMaterial({ color: '#ffffff' }));
  earR.name = 'ear.r';
  earR.userData.appearanceSlot = 'skinTone';
  head.add(earR);

  const earL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshToonMaterial({ color: '#ffffff' }));
  earL.name = 'ear.l';
  earL.userData.appearanceSlot = 'skinTone';
  head.add(earL);

  return { root, chest, head, handR, handL, skinMesh, tunicMesh, bootsMesh, buckleMesh, earR, earL };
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

  const SPECIES_CASES: readonly [SpeciesId, number, number, number][] = [
    ['human', 1, 1, 1],
    ['elf', 0.91, 1.06, 0.98],
    ['dwarf', 1.24, 0.84, 1.04],
    ['halfling', 0.86, 0.7, 1.18],
    ['tiefling', 0.96, 1.02, 1],
    ['gnome', 0.88, 0.68, 1.2],
    ['dragonborn', 1.12, 1.1, 1.02],
    ['goliath', 1.26, 1.17, 0.96],
    ['orc', 1.2, 1.07, 1.03],
    ['aasimar', 0.97, 1.05, 0.99],
  ];

  it.each(SPECIES_CASES)(
    'вид %s задаёт характерные пропорции (%f × %f, голова × %f)',
    (speciesId, expectedW, expectedH, expectedHead) => {
      expect(resolveSpeciesId(speciesId)).toBe(speciesId);
      const p = proportions({ ...BASE_APPEARANCE, speciesId });
      expect(p.width).toBeCloseTo(expectedW, 5);
      expect(p.height).toBeCloseTo(expectedH, 5);
      expect(p.head).toBeCloseTo(expectedHead, 5);
      const { root, head } = makeTestRig();
      applyCharacterAppearance(root, { ...BASE_APPEARANCE, speciesId });
      expect(root.scale.toArray()).toEqual([expectedW, expectedH, expectedW]);
      expect(head.scale.toArray()).toEqual([expectedHead, expectedHead, expectedHead]);
      disposeAppearance(root);
    },
  );

  it('неизвестный speciesId безопасно сводится к human', () => {
    expect(resolveSpeciesId('dragonborn_future')).toBe('human');
    expect(resolveSpeciesId(undefined)).toBe('human');
    expect(proportions({ ...BASE_APPEARANCE, speciesId: 'unknown' })).toEqual({ width: 1, height: 1, head: 1 });
  });

  it('все 10 видов строят выразительную анатомию, отслеживаются и освобождаются без утечек GPU', () => {
    const rig = makeTestRig();
    const baseHeadChildren = rig.head.children.length;
    const baseChestChildren = rig.chest.children.length;
    const trackedDisposes: ReturnType<typeof vi.spyOn>[] = [];

    const spySubtree = (nodes: THREE.Object3D[]) => {
      for (const node of nodes) {
        node.traverse((n) => {
          if (!(n instanceof THREE.Mesh)) return;
          trackedDisposes.push(vi.spyOn(n.geometry, 'dispose'));
          for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
            trackedDisposes.push(vi.spyOn(m, 'dispose'));
          }
        });
      }
    };

    const speciesChecks: {
      id: SpeciesId;
      headDelta: number;
      chestDelta: number;
      mustFind: string[];
      hidesBaseEars: boolean;
      skinTone?: string;
      hairColor?: string;
    }[] = [
      { id: 'human', headDelta: 0, chestDelta: 0, mustFind: [], hidesBaseEars: false },
      {
        id: 'elf',
        headDelta: 1,
        chestDelta: 0,
        mustFind: ['species:elf:ears'],
        hidesBaseEars: true,
        skinTone: '#f0c8a8',
      },
      {
        id: 'dwarf',
        headDelta: 2,
        chestDelta: 0,
        mustFind: ['species:dwarf:features', 'species:dwarf:beard', 'species:dwarf:clasp'],
        hidesBaseEars: true,
        hairColor: '#b5562a',
      },
      {
        id: 'halfling',
        headDelta: 1,
        chestDelta: 0,
        mustFind: ['species:halfling:ears'],
        hidesBaseEars: true,
        skinTone: '#e8b08a',
      },
      {
        id: 'tiefling',
        headDelta: 2,
        chestDelta: 1,
        mustFind: ['species:tiefling:ears', 'species:tiefling:horns', 'species:tiefling:tail'],
        hidesBaseEars: true,
        skinTone: '#a04452',
      },
      {
        id: 'gnome',
        headDelta: 1,
        chestDelta: 0,
        mustFind: ['species:gnome:ears'],
        hidesBaseEars: true,
        skinTone: '#d4a6f0',
      },
      {
        id: 'dragonborn',
        headDelta: 1,
        chestDelta: 1,
        mustFind: ['species:dragonborn:head', 'species:dragonborn:tail'],
        hidesBaseEars: true,
        skinTone: '#ac3d33',
      },
      {
        id: 'goliath',
        headDelta: 1,
        chestDelta: 1,
        mustFind: ['species:goliath:marks', 'species:goliath:lithoderms'],
        hidesBaseEars: false,
      },
      {
        id: 'orc',
        headDelta: 1,
        chestDelta: 0,
        mustFind: ['species:orc:features'],
        hidesBaseEars: true,
        skinTone: '#728d58',
      },
      {
        id: 'aasimar',
        headDelta: 1,
        chestDelta: 1,
        mustFind: ['species:aasimar:halo', 'species:aasimar:wings'],
        hidesBaseEars: false,
      },
    ];

    const earBounds: Record<string, THREE.Vector3> = {};

    for (const sc of speciesChecks) {
      applyCharacterAppearance(rig.root, {
        ...BASE_APPEARANCE,
        speciesId: sc.id,
        hairStyle: 'bald',
        ...(sc.skinTone ? { skinTone: sc.skinTone } : {}),
        ...(sc.hairColor ? { hairColor: sc.hairColor } : {}),
      });
      expect(rig.head.children.length, `${sc.id}: head children`).toBe(baseHeadChildren + sc.headDelta);
      // baseChest + cape + optional species attachment
      expect(rig.chest.children.length, `${sc.id}: chest children`).toBe(baseChestChildren + 1 + sc.chestDelta);
      expect(rig.earR.visible, `${sc.id}: earR visible`).toBe(!sc.hidesBaseEars);
      expect(rig.earL.visible, `${sc.id}: earL visible`).toBe(!sc.hidesBaseEars);

      const tracked = (rig.root.userData.appearanceSpecies ?? []) as THREE.Object3D[];
      if (sc.id === 'human') {
        expect(rig.root.userData.appearanceSpecies).toBeNull();
      } else {
        expect(tracked).toHaveLength(sc.headDelta + sc.chestDelta);
        expect(tracked[0]?.parent).toBe(rig.head);
        if (sc.chestDelta) expect(tracked[sc.headDelta]?.parent).toBe(rig.chest);
        let draws = 0;
        for (const node of tracked) {
          draws += assertFiniteGeometry(node, `species:${sc.id}`);
          node.traverse((n) => expect(n.userData.appearanceSpecies).toBe(true));
        }
        expect(draws).toBe(sc.mustFind.length);
        spySubtree(tracked);
      }

      for (const name of sc.mustFind) {
        const found = rig.root.getObjectByName(name) as THREE.Mesh;
        expect(found, `${sc.id}: missing ${name}`).toBeInstanceOf(THREE.Mesh);
        expect(found.castShadow).toBe(sc.id !== 'aasimar');
        expect(found.receiveShadow).toBe(sc.id !== 'aasimar');
        if (name === 'species:dwarf:beard') {
          expect((found.material as THREE.MeshToonMaterial).color.getHexString()).toBe(
            new THREE.Color('#b5562a').getHexString(),
          );
        }
        if (name === 'species:dwarf:clasp') {
          // Золотые пряжки не должны перекрашиваться цветом бороды.
          expect((found.material as THREE.MeshToonMaterial).color.getHexString()).toBe('ffffff');
        }
        if (name === 'species:elf:ears' || name === 'species:gnome:ears') {
          found.geometry.computeBoundingBox();
          earBounds[name] = found.geometry.boundingBox?.getSize(new THREE.Vector3()) as THREE.Vector3;
          const skin = new THREE.Color().fromBufferAttribute(found.geometry.getAttribute('color'), 0);
          expect(skin.getHexString()).toBe(new THREE.Color(sc.skinTone).getHexString());
        }
        if (name === 'species:tiefling:tail') {
          expect((found.material as THREE.MeshToonMaterial).color.getHexString()).toBe(
            new THREE.Color('#a04452').getHexString(),
          );
        }
      }
    }

    // Уши эльфа и гнома имеют разные скульптурные пропорции (у гнома ниже/шире, у эльфа выше).
    expect(earBounds['species:elf:ears']?.y).toBeGreaterThan(earBounds['species:gnome:ears']?.y ?? 0);

    // Смена цвета бороды у дварфа пересоздаёт и освобождает старый меш.
    applyCharacterAppearance(rig.root, { ...BASE_APPEARANCE, speciesId: 'dwarf', hairColor: '#222222' });
    applyCharacterAppearance(rig.root, { ...BASE_APPEARANCE, speciesId: 'dwarf', hairColor: '#eeeeee' });
    const beard = rig.root.getObjectByName('species:dwarf:beard') as THREE.Mesh;
    expect((beard.material as THREE.MeshToonMaterial).color.getHexString()).toBe('eeeeee');

    disposeAppearance(rig.root);
    for (const spy of trackedDisposes) {
      expect(spy).toHaveBeenCalledOnce();
    }
    expect(rig.root.userData.appearanceSpecies).toBeUndefined();
    expect(rig.earR.visible).toBe(true);
    expect(rig.earL.visible).toBe(true);
    expect(rig.head.scale.x).toBeCloseTo(1, 5);
    expect(rig.root.scale.x).toBeCloseTo(1, 5);
  });

  it.each([true, false])('keeps dwarf anatomy with exactly one facial hair choice (customFace=%s)', (customFace) => {
    const { root, head, earL, earR } = makeTestRig();
    const dwarf = { ...BASE_APPEARANCE, speciesId: 'dwarf' };
    for (const style of [undefined, ...FACIAL_HAIR_STYLES, undefined]) {
      applyCharacterAppearance(root, style ? { ...dwarf, facialHair: style } : dwarf, { customFace });
      const features = head.getObjectByName('species:dwarf:features') as THREE.Mesh;
      expect(features.parent).toBe(head);
      expect(features.userData.appearanceSpecies).toBe(true);
      const box = features.geometry.boundingBox as THREE.Box3;
      expect(box.max.x).toBeGreaterThan(0.56); // broad ears
      expect(box.max.y).toBeGreaterThan(0.57); // raised brows
      expect(box.max.z).toBeGreaterThan(0.5); // nose
      expect([earL.visible, earR.visible]).toEqual([false, false]);
      const hair: string[] = [];
      head.traverse(({ name }) => {
        if (/^(facialHair:|species:dwarf:(beard$|clasp$))/.test(name)) hair.push(name);
      });
      if (style === undefined) expect(hair).toEqual(['species:dwarf:beard', 'species:dwarf:clasp']);
      else expect(hair).toEqual(style === 'none' ? [] : [`facialHair:${style}`]);
    }
    disposeAppearance(root);
    expect([earL.visible, earR.visible]).toEqual([true, true]);
    expect(head.getObjectByName('species:dwarf:features')).toBeUndefined();
  });

  it('все 4 outfitStyle создают различимые силуэты и чисто освобождаются', () => {
    const rig = makeTestRig();
    const styles: OutfitStyle[] = ['robe', 'light', 'medium', 'heavy'];
    const boxes: Record<string, THREE.Box3> = {};
    const spies: ReturnType<typeof vi.spyOn>[] = [];

    for (const style of styles) {
      applyCharacterAppearance(rig.root, {
        ...BASE_APPEARANCE,
        outfitStyle: style,
        outfitPrimary: '#2a4c99',
        outfitSecondary: '#3b3240',
        accentColor: '#f2c866',
      });
      const outfitNodes = rig.root.userData.appearanceOutfit as THREE.Object3D[];
      expect(outfitNodes).toHaveLength(1);
      expect(rig.root.userData.appearanceOutfitStyle).toBe(style);
      const group = outfitNodes[0] as THREE.Object3D;
      expect(group.name).toBe(`outfit:${style}`);
      assertFiniteGeometry(group, `outfit:${style}`);

      const box = new THREE.Box3().setFromObject(group);
      boxes[style] = box;
      group.traverse((n) => {
        if (n instanceof THREE.Mesh) {
          expect(n.userData.appearanceOutfit).toBe(true);
          spies.push(vi.spyOn(n.geometry, 'dispose'));
          spies.push(vi.spyOn(n.material as THREE.Material, 'dispose'));
        }
      });
    }

    // Мантия уходит ниже остальных силуэтов (длинная юбка мага), а тяжёлый доспех шире в плечах (наплечники рыцаря).
    expect(boxes.robe?.min.y).toBeLessThan(boxes.light?.min.y ?? 0);
    expect(boxes.robe?.min.y).toBeLessThan(boxes.medium?.min.y ?? 0);
    expect(boxes.robe?.min.y).toBeLessThan(boxes.heavy?.min.y ?? 0);
    const widthOf = (b?: THREE.Box3) => (b ? b.max.x - b.min.x : 0);
    expect(widthOf(boxes.heavy)).toBeGreaterThan(widthOf(boxes.medium));
    expect(widthOf(boxes.heavy)).toBeGreaterThan(widthOf(boxes.light));

    // При активном outfitStyle previewStage не дублирует накладную коробку брони.
    attachEquipmentVisuals(rig.root, { mainHand: 'longsword', body: 'chainMail' });
    expect(rig.root.getObjectByName('preview:weapon:longsword')).toBeDefined();
    expect(rig.root.getObjectByName('preview:armor:chainMail')).toBeUndefined();

    disposeAppearance(rig.root);
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    expect(rig.root.userData.appearanceOutfit).toBeUndefined();
    expect(rig.root.userData.appearanceOutfitStyle).toBeUndefined();
  });

  it('борода дварфа компактна по ширине и тонально отделена от волос; плащ мага спрятан за мантией', () => {
    const rig = makeTestRig();
    applyCharacterAppearance(rig.root, {
      ...BASE_APPEARANCE,
      speciesId: 'dwarf',
      hairStyle: 'short',
      hairColor: '#b5562a',
      outfitStyle: 'heavy',
    });
    const beard = rig.root.getObjectByName('species:dwarf:beard') as THREE.Mesh;
    beard.geometry.computeBoundingBox();
    const beardBox = beard.geometry.boundingBox as THREE.Box3;
    // Компактная ширина бороды — не задевает массивные наплечники/рукоять меча.
    expect(beardBox.max.x - beardBox.min.x).toBeLessThan(0.92);
    // Вершинные цвета бороды дают мягкий тональный контраст (не чисто белый 1.0, как у волос головы).
    const vColor = beard.geometry.getAttribute('color') as THREE.BufferAttribute;
    let maxR = 0;
    for (let i = 0; i < vColor.count; i++) maxR = Math.max(maxR, vColor.getX(i));
    expect(maxR).toBeLessThan(0.96);

    applyCharacterAppearance(rig.root, {
      ...BASE_APPEARANCE,
      speciesId: 'human',
      outfitStyle: 'robe',
      cloakColor: '#e06699',
    });
    const cape = rig.root.getObjectByName('appearance:cape') as THREE.Mesh;
    expect(cape).toBeInstanceOf(THREE.Mesh);
    cape.updateMatrixWorld(true);
    cape.geometry.computeBoundingBox();
    const capeBox = (cape.geometry.boundingBox as THREE.Box3).clone().applyMatrix4(cape.matrix);
    // Плащ мага сдвинут за спину и уже плеч/руки с посохом (arm.r = -0.37, handslot.r = -0.445).
    expect(capeBox.min.x).toBeGreaterThan(-0.32);
    expect(capeBox.max.x).toBeLessThan(0.32);
    expect(capeBox.max.z).toBeLessThan(0.05);

    disposeAppearance(rig.root);
  });
});

describe('armory', () => {
  it('every core weapon has a visual; the druid, spears and duelling blades use one batched mesh each', async () => {
    const { items } = (await import(new URL('../../content/packs/core-srd521/items.ts', import.meta.url).href)) as {
      items: { kind: string; id: string }[];
    };
    for (const w of items.filter((it) => it.kind === 'weapon'))
      expect(visualForItem(w.id, 'hero', 'mainHand'), w.id).not.toBeNull();
    const kc = makeKitContext();
    expect(visualForItem('quarterstaff', 'hero', 'mainHand', 'druid')).toBe('druidStaff');
    for (const key of ['greatsword', 'rapier', 'whip', 'scimitar', 'spear', 'javelin', 'druidStaff'] as const) {
      const item = makeVisual(kc.assets, key, kc) as THREE.Mesh;
      expect(assertFiniteGeometry(item, key)).toBe(1);
      expect((item.material as THREE.MeshToonMaterial).vertexColors).toBe(true);
    }
    kc.mats.dispose();
    resetEquipmentProcs();
  });

  it.each(['shortbow', 'longbow'])('preview %s lies outside the cape and parallel to the back', (ranged) => {
    const { root } = makeTestRig();
    applyCharacterAppearance(root, { ...BASE_APPEARANCE, outfitStyle: 'robe' });
    attachEquipmentVisuals(root, { mainHand: 'quarterstaff', ranged });
    root.updateMatrixWorld(true);
    const cape = root.getObjectByName('appearance:cape') as THREE.Mesh;
    const limit = new THREE.Box3().setFromObject(cape).min.z;
    for (const name of ['limbs', 'string', 'brass', 'grip']) {
      const mesh = root.getObjectByName(`bow:${name}`) as THREE.Mesh;
      expect(new THREE.Box3().setFromObject(mesh, true).max.z).toBeLessThan(limit);
    }
    attachEquipmentVisuals(root, {});
    disposeAppearance(root);
  });
});

describe('arenas & carved props', () => {
  it.each(['trialCourtyard', 'academyHall', 'provincialRoad', 'throneHall', 'astralBridge'] as const)(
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
      const backdrop = buildBackdrop(compiled, kc.mats);
      expect(backdrop.group.children).toHaveLength(mapId === 'astralBridge' ? 4 : 2);
      if (mapId === 'astralBridge') {
        const rays = backdrop.group.getObjectByName('backdrop:shafts');
        for (const day of [false, true, false]) {
          backdrop.setDaylight?.(new THREE.Color(day ? '#fff4da' : '#c6d5f2'));
          expect(rays?.visible).toBe(day);
          expect(assertFiniteGeometry(backdrop.group, 'canyon')).toBe(4);
        }
      }
      const stage = backdrop.group.getObjectByName(`backdrop:${mapId}`) as THREE.Mesh;
      for (const { geometry } of [stage, backdrop.windows]) {
        expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
        expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
        expect(Number.isFinite(geometry.boundingSphere?.radius)).toBe(true);
      }
      const bounds = stage.geometry.boundingBox as THREE.Box3;
      if (mapId === 'academyHall') expect(bounds.min.y).toBeLessThan(-10);
      if (mapId === 'throneHall') expect(bounds.max.y).toBeLessThan(16);
      if (mapId === 'trialCourtyard') expect(bounds.max.y).toBeGreaterThan(22);
      if (mapId === 'provincialRoad') expect(bounds.max.y).toBeGreaterThan(30);
      backdrop.dispose();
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

  it.each(['short', 'spiky', 'long', 'ponytail'] as const)(
    'причёска %s не образует гигантских торчащих вверх шипов',
    (style) => {
      const hair = buildHairMesh(style, '#92513d');
      expect(hair).not.toBeNull();
      const box = new THREE.Box3().setFromObject(hair as THREE.Object3D);
      // Основание черепа около y ≈ 0.54, макушка шапочки ≈ 1.01; прежние «ежиные» шипы доходили до 1.32+.
      expect(box.max.y, `hair:${style} max.y`).toBeGreaterThan(0.95);
      expect(box.max.y, `hair:${style} max.y`).toBeLessThan(1.22);
      expect(box.max.x - box.min.x, `hair:${style} width`).toBeLessThan(1.4);
      disposeAppearance(hair as THREE.Object3D);
    },
  );

  it.each([
    ['kairen-irsan', 'short', 'light'],
    ['ilvera-tess', 'ponytail', 'light'],
    ['tamir-vale', 'short', 'medium'],
    ['pim-okar', 'long', 'robe'],
    ['siren-infinite', 'spiky', 'robe'],
    ['amy-crimson', 'long', 'light'],
    ['eugene-reincarnated', 'spiky', 'medium'],
    ['sienna-archmage', 'long', 'robe'],
  ] as const)('preset %s wears an owned hairstyle and uniform by default', (modelKey, cut, style) => {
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
      modelKey,
      equipment: {},
    } as unknown as Creature;
    const state = { items: {} } as unknown as GameState;

    const view = createCharacter(assets, mats, creature, state);
    const hair = view.model.getObjectByName(`hair:${cut}`) as THREE.Mesh;
    expect(view.meshes).toContain(hair);
    expect(hair.parent?.name).toBe('head');
    expect(view.model.userData.appearanceOutfitStyle).toBe(style);
    expect(view.model.getObjectByName('species:tiefling:horns')).toBeUndefined();
    if (modelKey === 'sienna-archmage') expect(view.model.getObjectByName('species:elf:ears')).toBeDefined();
    if (modelKey === 'pim-okar') expect(view.def.scale).toBe(0.78);
    const disposeSpy = vi.spyOn(hair.geometry, 'dispose');

    view.dispose();
    expect(disposeSpy).toHaveBeenCalledOnce();
    mats.dispose();
  });

  it('createCharacter: tiefling избегает двойных рогов, halfling держит голову через Animator, а оружие/щит попадают в meshes', () => {
    const makeHeroScene = () => {
      const modelScene = new THREE.Group();
      const chest = new THREE.Group();
      chest.name = 'chest';
      const head = new THREE.Group();
      head.name = 'head';
      const handR = new THREE.Group();
      handR.name = 'handslot.r';
      const handL = new THREE.Group();
      handL.name = 'handslot.l';
      chest.add(head, handR, handL);
      modelScene.add(chest);
      return modelScene;
    };

    const swordMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.05), new THREE.MeshStandardMaterial());
    swordMesh.name = 'sword_mesh';
    const shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.1), new THREE.MeshStandardMaterial());
    shieldMesh.name = 'shield_mesh';
    const assets = {
      has: (k: string) => k.includes('sword_1handed') || k.includes('shield_round_color'),
      get: (k: string) => {
        if (k.includes('sword_1handed')) {
          const g = new THREE.Group();
          g.add(swordMesh.clone());
          return { key: k, scene: g, animations: [] };
        }
        if (k.includes('shield_round_color')) {
          const g = new THREE.Group();
          g.add(shieldMesh.clone());
          return { key: k, scene: g, animations: [] };
        }
        return { key: k, scene: makeHeroScene(), animations: [] };
      },
    } as unknown as AssetLoader;

    const mats = createMaterialFactory('toon');
    const creature = {
      id: 'hero1',
      templateId: 'ilvera',
      modelKey: 'ilvera-tess',
      equipment: { mainHand: 'it_sword', offHand: 'it_shield', ranged: 'it_bow' },
    } as unknown as Creature;
    const state = {
      items: {
        it_sword: { defId: 'longsword' },
        it_shield: { defId: 'shield' },
        it_bow: { defId: 'shortbow' },
      },
    } as unknown as GameState;

    const view = createCharacter(assets, mats, creature, state, undefined, {
      ...BASE_APPEARANCE,
      speciesId: 'tiefling',
      outfitStyle: 'robe',
    });

    // Скульптурные рога и хвост тифлинга есть, а запасных конусов из def.extras нет.
    const hornsMeshes = view.meshes.filter((m) => m.name === 'species:tiefling:horns');
    expect(hornsMeshes).toHaveLength(1);
    expect(view.meshes.some((m) => m.name === 'species:tiefling:tail')).toBe(true);
    expect(view.meshes.some((m) => m.name === 'outfit:robe:cloth')).toBe(true);
    expect(view.meshes.some((m) => m.name === 'sword_mesh')).toBe(true);
    expect(view.meshes.some((m) => m.name === 'shield_mesh')).toBe(true);
    expect(view.meshes.some((m) => m.parent?.name === 'equip:shortbow')).toBe(true);

    // В режиме стрельбы из лука меч и щит скрываются и убираются из meshes (чтобы TeamInk не рисовал призрачный контур).
    view.equipment?.wield('ranged');
    expect(view.meshes.some((m) => m.name === 'sword_mesh')).toBe(false);
    expect(view.meshes.some((m) => m.name === 'shield_mesh')).toBe(false);
    expect(view.meshes.some((m) => m.parent?.name === 'equip:shortbow')).toBe(true);

    expect(view.meshes.some((m) => m.parent?.name === 'bow:arrow')).toBe(true);
    expect(view.equipment?.release()).toBeInstanceOf(THREE.Vector3);
    expect(view.meshes.some((m) => m.parent?.name === 'bow:arrow')).toBe(false);
    view.equipment?.wield('melee');
    expect(view.meshes.some((m) => m.name === 'sword_mesh')).toBe(true);
    expect(view.meshes.some((m) => m.name === 'shield_mesh')).toBe(true);

    view.dispose();
    expect(view.meshes.some((m) => m.name === 'sword_mesh')).toBe(false);

    // Полурослик сохраняет выразительную увеличенную голову через тики Animator.
    const halflingView = createCharacter(
      assets,
      mats,
      { id: 'half1', templateId: 'pim', modelKey: 'kairen-irsan', equipment: {} } as unknown as Creature,
      { items: {} } as unknown as GameState,
      undefined,
      { ...BASE_APPEARANCE, speciesId: 'halfling' },
    );
    const head = halflingView.model.getObjectByName('head') as THREE.Object3D;
    for (let i = 0; i < 10; i++) halflingView.animator.update(1 / 60);
    expect(head.scale.x).toBeCloseTo(HEROIC_PROPORTIONS.head * 1.18, 4);
    halflingView.dispose();
    swordMesh.geometry.dispose();
    (swordMesh.material as THREE.Material).dispose();
    shieldMesh.geometry.dispose();
    (shieldMesh.material as THREE.Material).dispose();
    mats.dispose();
  });

  it('Эйрен и Широн имеют благородный золотой цвет и многослойную аниме-причёску с асимметричным пробором и чёлкой', async () => {
    const { CHARACTER_DEFS } = await import('../src/characters/loadCharacter');
    expect(CHARACTER_DEFS['kairen-irsan']?.appearance?.hairColor).toBe('#f2c850');
    expect(CHARACTER_DEFS['siren-infinite']?.appearance?.hairColor).toBe('#ecba40');

    for (const style of ['short', 'spiky'] as const) {
      const hair = buildHairMesh(style, style === 'short' ? '#f2c850' : '#ecba40') as THREE.Mesh;
      expect(hair).toBeInstanceOf(THREE.Mesh);
      const pos = hair.geometry.getAttribute('position') as THREE.BufferAttribute;
      let frontLowestY = Number.POSITIVE_INFINITY;
      let sumXHigh = 0;
      let countHigh = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (z > 0.36) frontLowestY = Math.min(frontLowestY, y);
        if (y > 0.98) {
          sumXHigh += x;
          countHigh++;
        }
      }
      // Изящная удлинённая чёлка спускается на лоб/виски ниже 0.50, а верхний гребень макушки имеет асимметричный пробор.
      expect(frontLowestY, `${style}: bangs reach brow`).toBeLessThan(0.5);
      expect(countHigh).toBeGreaterThan(0);
      expect(Math.abs(sumXHigh / countHigh), `${style}: asymmetric crown crest`).toBeGreaterThan(0.015);
      hair.geometry.dispose();
      (hair.material as THREE.Material).dispose();
    }
  });
});
