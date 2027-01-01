import { createMockSession } from '@luprodo/game';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createOcclusionCutaway, generateDecor, mapKit, segmentIntersectsBox3 } from '../src/index';

describe('occlusion cutaway', () => {
  it('prepares the fade variant, restores bindings synchronously and reuses it on first orbit', async () => {
    const scene = new THREE.Scene();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 1), new THREE.MeshBasicMaterial());
    wall.position.y = 2;
    wall.userData.occluder = true;
    scene.add(wall);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 2, 5);
    const cut = createOcclusionCutaway(scene);
    cut.refresh();
    const original = wall.material;
    let prepared: THREE.Material | undefined;
    const renderer = {
      compileAsync: async (batch: THREE.Group, camera: THREE.Camera, target: THREE.Scene) => {
        expect(target).toBe(scene);
        expect(camera).toBe(cam);
        expect(batch.children[0]).toBe(wall);
        prepared = wall.material;
        expect(prepared.transparent).toBe(true);
      },
    } as unknown as THREE.WebGLRenderer;
    const ready = cut.warmup(renderer, cam, scene);
    expect(wall.material).toBe(original);
    expect(wall.parent).toBe(scene);
    await ready;
    cut.update(0, cam, [{ x: 0, y: 0, z: -5 }], 1);
    expect(wall.material).toBe(prepared);
    cut.dispose();
    expect(wall.material).toBe(original);
    wall.geometry.dispose();
    original.dispose();
  });
  it('still prewarms cutaways synchronously without parallel shader compilation', async () => {
    const scene = new THREE.Scene();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    wall.userData.occluder = true;
    scene.add(wall);
    const cut = createOcclusionCutaway(scene);
    cut.refresh();
    const original = wall.material;
    const compile = vi.fn(() => expect(wall.material.transparent).toBe(true));
    const renderer = { extensions: { has: () => false }, compile } as unknown as THREE.WebGLRenderer;
    await cut.warmup(renderer, new THREE.PerspectiveCamera(), scene);
    expect(compile).toHaveBeenCalledOnce();
    expect(wall.material).toBe(original);
    cut.dispose();
    wall.geometry.dispose();
    original.dispose();
  });
  it('uses parallel rays and actual head height, and refreshes moving walls', () => {
    const root = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.3), new THREE.MeshBasicMaterial());
    const original = wall.material;
    wall.position.set(6, 3.1, 5);
    wall.userData.occluder = true;
    root.add(wall);
    const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 30);
    cam.position.set(0, 2, 10);
    const cut = createOcclusionCutaway(root);
    cut.refresh();
    const target = { x: 6, y: 0, z: 0, height: 1.7 };
    cut.update(0, cam, [target], 1);
    expect(wall.material).toBe(original);
    target.height = 3.4;
    cut.update(0, cam, [target], 1);
    expect(wall.material.opacity).toBeCloseTo(0.28);
    wall.position.x = 0;
    cut.refresh();
    cut.update(0, cam, [target], 1);
    expect(wall.material).toBe(original);
    cut.dispose();
    wall.geometry.dispose();
    original.dispose();
  });
  it('segmentIntersectsBox3 точно определяет пересечения и не трогает стены позади цели', () => {
    const box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 4, 1));
    // Отрезок проходит сквозь бокс.
    expect(segmentIntersectsBox3(0, 2, -5, 0, 1, 5, box, 0, 0.95)).toBe(true);
    // Отрезок проходит мимо по X.
    expect(segmentIntersectsBox3(3, 2, -5, 3, 1, 5, box, 0, 0.95)).toBe(false);
    // Бокс расположен за конечной точкой отрезка.
    expect(segmentIntersectsBox3(0, 2, -8, 0, 1, -2, box, 0, 0.95)).toBe(false);
  });

  it('плавно гасит только перекрывающий окклюдер без порчи общего материала и чисто освобождает клоны', () => {
    const root = new THREE.Group();
    const sharedTex = new THREE.Texture();
    sharedTex.userData.shared = true;
    const texDispose = vi.spyOn(sharedTex, 'dispose');
    const sharedMat = new THREE.MeshToonMaterial({ color: '#d6b07a', map: sharedTex });

    // Колонна A стоит между камерой (0, 5, -8) и бойцом (0, 0, 4).
    const pillarA = new THREE.Group();
    pillarA.name = 'kit:occluder:pillarA';
    pillarA.userData.occluder = true;
    const meshA = new THREE.Mesh(new THREE.BoxGeometry(1, 4.5, 1), sharedMat);
    meshA.position.set(0, 2.25, 0);
    pillarA.add(meshA);

    // Колонна B стоит в стороне и делит тот же sharedMat.
    const pillarB = new THREE.Group();
    pillarB.name = 'kit:occluder:pillarB';
    pillarB.userData.occluder = true;
    const meshB = new THREE.Mesh(new THREE.BoxGeometry(1, 4.5, 1), sharedMat);
    meshB.position.set(8, 2.25, 0);
    pillarB.add(meshB);

    // Стена C стоит позади бойца (z = 6) — не должна затухать.
    const wallBehind = new THREE.Group();
    wallBehind.name = 'kit:occluder:wallBehind';
    wallBehind.userData.occluder = true;
    const meshC = new THREE.Mesh(new THREE.BoxGeometry(6, 4.5, 0.5), sharedMat);
    meshC.position.set(0, 2.25, 6);
    wallBehind.add(meshC);

    root.add(pillarA, pillarB, wallBehind);

    const cam = new THREE.PerspectiveCamera(35, 16 / 9, 0.5, 100);
    cam.position.set(0, 4.5, -8);
    cam.lookAt(0, 1, 4);
    cam.updateMatrixWorld(true);

    const occlusion = createOcclusionCutaway(root, { fadedOpacity: 0.28, fadeSpeed: 16 });
    occlusion.refresh();
    expect(occlusion.count).toBe(3);

    const targets = [{ x: 0, y: 0, z: 4 }];
    for (let i = 0; i < 40; i++) occlusion.update(1 / 30, cam, targets, 1);

    // Колонна A плавно затухла до ~0.28 с клонированным материалом, depthWrite = false, transparent = true.
    const matA = meshA.material as THREE.MeshToonMaterial;
    expect(matA).not.toBe(sharedMat);
    expect(matA.transparent).toBe(true);
    expect(matA.depthWrite).toBe(false);
    expect(matA.opacity).toBeCloseTo(0.28, 2);

    // Колонна B и стена C остались на исходном общем непрозрачном материале.
    expect(meshB.material).toBe(sharedMat);
    expect(meshC.material).toBe(sharedMat);
    expect(sharedMat.transparent).toBe(false);
    expect(sharedMat.depthWrite).toBe(true);
    expect(sharedMat.opacity).toBe(1);

    // Dynamic additions never rescan static architecture. The skin explicitly refreshes after planting.
    const sakura = new THREE.Group();
    sakura.name = 's4:sakura-tree';
    sakura.userData.occluder = true;
    const canopy = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.4), sharedMat, 1);
    canopy.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 2.6, -2));
    canopy.computeBoundingBox();
    sakura.add(canopy);
    const rescan = vi.spyOn(root, 'updateMatrixWorld');
    root.add(sakura);
    occlusion.update(1 / 30, cam, targets, 1);
    expect(rescan).not.toHaveBeenCalled();
    expect(occlusion.count).toBe(3);
    occlusion.refresh();

    for (let i = 0; i < 40; i++) occlusion.update(1 / 30, cam, targets, 1);
    expect(occlusion.count).toBe(4);
    expect(canopy.material).not.toBe(sharedMat);
    expect((canopy.material as THREE.MeshToonMaterial).opacity).toBeCloseTo(0.28, 2);

    // Боец ушёл в сторону — оба окклюдера плавно возвращаются к 1.0 и исходному материалу.
    const clearTargets = [{ x: -6, y: 0, z: 4 }];
    for (let i = 0; i < 60; i++) occlusion.update(1 / 30, cam, clearTargets, 1);
    expect(meshA.material).toBe(sharedMat);
    expect(canopy.material).toBe(sharedMat);

    // Освобождение удаляет ленивые клоны, не трогая общую текстуру.
    const fadeSpy = vi.spyOn(matA, 'dispose');
    occlusion.dispose();
    expect(fadeSpy).toHaveBeenCalledOnce();
    expect(texDispose).not.toHaveBeenCalled();

    meshA.geometry.dispose();
    meshB.geometry.dispose();
    meshC.geometry.dispose();
    canopy.geometry.dispose();
    canopy.dispose();
    sharedMat.dispose();
    sharedTex.dispose();
  });

  it('kitMapping и decor помечают высокие стены, колонны и плющ как окклюдеры, но не пол и низкие парапеты', () => {
    const session = createMockSession('combat');
    const kit = mapKit(session.map);
    const walls = kit.filter((p) => p.brush === 'wall_s_w' || p.brush === 'wall_s_e');
    const pillars = kit.filter((p) => p.brush === 'pillar_w1' || p.brush === 'arch_pier_w');
    const floors = kit.filter((p) => p.brush === 'floor');
    const parapets = kit.filter((p) => p.brush === 'parapet_c');

    expect(walls.length).toBeGreaterThan(0);
    expect(walls.every((p) => Boolean(p.occluder))).toBe(true);
    expect(pillars.length).toBeGreaterThan(0);
    expect(pillars.every((p) => p.occluder === p.brush)).toBe(true);
    expect(floors.length).toBeGreaterThan(0);
    expect(floors.every((p) => p.occluder === undefined)).toBe(true);
    expect(parapets.length).toBeGreaterThan(0);
    expect(parapets.every((p) => p.occluder === undefined)).toBe(true);

    const decor = generateDecor(session.map, 1);
    const vines = decor.placements.filter((p) => p.piece.includes('Prop_Vine'));
    expect(vines.length).toBeGreaterThan(0);
    expect(vines.some((p) => Boolean(p.occluder))).toBe(true);
  });
});
