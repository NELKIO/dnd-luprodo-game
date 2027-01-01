/**
 * Dedicated GPU-efficient 3D spell hazard visuals (circles, cubes, lines, and rings):
 * - Existing: `web`, `vines`, `fog`, `voidHunger`, `hungerOfHadar`
 * - Levels 6–8 / L4 Spells: `wallOfFire` (line & ring!), `icyGround`, `blackTentacles`,
 *   `whirlpool`, `waterySphere`, `stormSphere`, `sickeningRadiance`, `hallucinatoryTerrain`,
 *   `privateSanctum`, `stoneBarrier`, `conjureAnimalsPack`.
 *
 * All dynamic animations reuse `InstancedMesh` matrices or material opacity/rotation — zero
 * per-frame geometry allocations, and every mesh/geometry/material is disposed cleanly.
 */
import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { createMaterialFactory, type MaterialFactory } from '../materials/palette';
import { cloneSurface } from '../materials/surfaces';
import { type SurfaceSet, safeHazard } from '../surfaces';
import { hazardMaterials } from './hazardMaterials';
import { HIGH_HAZARDS, highHazard, placePanel, surfaceShape } from './highHazards';
import { stonePanel } from './signatureSpells';
import { SpellGeometry, TAU } from './spellGeometry';

// Reusable scratch transforms (zero per-frame allocations).
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();

function flatOffset(factor: number) {
  return { polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor } as const;
}

function disposeGroupResources(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    const m = o as THREE.Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (Array.isArray(m.material)) {
      for (const mat of m.material) mats.add(mat);
    } else if (m.material) {
      mats.add(m.material);
    }
  });
  root.removeFromParent();
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

// ─── Classic Spell Hazards ────────────────────────────────────────────────────

// Unit-radius meshes; resizing never changes floor clearance or mist height.
function web() {
  const silk = new SpellGeometry();
  // A web's radius is the half-width of its centered cube. Every eighth
  // spoke lands exactly on a corner and the outer strands follow the sides.
  const spokes = 24;
  const knot = (i: number, r: number) => {
    const angle = (TAU * i) / spokes;
    const x = Math.cos(angle),
      z = Math.sin(angle);
    const reach = r / Math.max(Math.abs(x), Math.abs(z));
    return new THREE.Vector3(
      x * reach + 0.12 * (1 - r),
      0.045 + 0.035 * Math.sin(angle * 5 + r * 9),
      z * reach - 0.09 * (1 - r),
    );
  };
  for (let i = 0; i < spokes; i++) {
    let last = knot(i, 0);
    for (let j = 1; j <= 6; j++) {
      const r = j / 6;
      const p = knot(i, r);
      const q = knot(i + 1, r);
      const mid = p
        .clone()
        .lerp(q, 0.5)
        .multiplyScalar(j === 6 ? 1 : 0.94);
      silk.stroke(last, p, 0.011, '#f1ffff');
      silk.stroke(p, mid, 0.008, '#abbdef');
      silk.stroke(mid, q, 0.008, '#dbe9ff');
      if ((i + j) % 5 === 0) silk.stroke(p, knot(i + 1, r - 0.16), 0.007, '#ffffff');
      last = p;
    }
  }
  return silk.build();
}

function briars() {
  const vines = new SpellGeometry();
  for (let i = 0; i < 10; i++) {
    const path = [];
    for (let j = 0; j <= 16; j++) {
      const r = 0.07 + 0.055 * j;
      const a = (i * TAU) / 10 + 0.08 * j + 0.26 * Math.sin(i + j * 0.68);
      const p = new THREE.Vector3(r * Math.cos(a), 0.12 + 0.07 * Math.sin(i + j * 0.84), r * Math.sin(a));
      path.push(p);
      if (j % 3 === 1)
        vines.piece(
          new THREE.ConeGeometry(0.035, 0.22, 4)
            .rotateZ(0.48)
            .rotateY(a)
            .translate(p.x, p.y + 0.08, p.z),
          '#d0ec55',
        );
    }
    vines.piece(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 36, 0.025, 5), i % 2 ? '#73b333' : '#23673a');
  }
  return vines.build();
}

function mist(mat: THREE.MeshBasicMaterial) {
  const g = new THREE.SphereGeometry(1, 14, 10);
  const colors = [];
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const h = (p.getY(i) + 1) / 2;
    colors.push(0.45 + 0.38 * h, 0.56 + 0.36 * h, 0.78 + 0.22 * h, 0.16 + 0.34 * Math.sin(h * Math.PI));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const mesh = new THREE.InstancedMesh(g, mat, 32);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const update = (time: number) => {
    for (let i = 0; i < mesh.count; i++) {
      const a = i * 2.4 + time * 0.065;
      const r = 0.78 * Math.sqrt(i / mesh.count);
      const pulse = Math.sin(i * 7 + time * 0.85);
      // Объёмное облако тумана высотой ~1.8–2.2 м в центре с естественным куполом к краям.
      const dome = 1 - 0.32 * (r / 0.78);
      const halfH = (0.96 + 0.14 * pulse) * dome;
      const rx = (0.31 + 0.05 * pulse) * (0.92 + 0.18 * dome);
      _mat4.makeScale(rx, halfH, 0.29 + 0.04 * pulse);
      _mat4.setPosition(r * Math.cos(a), halfH * 0.9 + 0.05, r * Math.sin(a));
      mesh.setMatrixAt(i, _mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);
  return { mesh, update };
}

/** Тёмная звёздно-фиолетовая зона бездны (Hunger of Hadar / `voidHunger`) с парящими звёздными искрами. */
function voidAbyss() {
  const group = new THREE.Group();
  group.name = 'vfx:voidHunger';
  const cloudGeo = new THREE.SphereGeometry(1, 12, 9);
  const cloudColors: number[] = [];
  const cp = cloudGeo.getAttribute('position');
  for (let i = 0; i < cp.count; i++) {
    const h = (cp.getY(i) + 1) / 2;
    cloudColors.push(0.08 + 0.16 * h, 0.03 + 0.06 * h, 0.18 + 0.28 * h, 0.38 + 0.34 * Math.sin(h * Math.PI));
  }
  cloudGeo.setAttribute('color', new THREE.Float32BufferAttribute(cloudColors, 4));
  const cloudMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    toneMapped: false,
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, 28);
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  clouds.renderOrder = 5;
  clouds.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);

  const starGeo = new THREE.OctahedronGeometry(0.045, 0);
  const starMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const stars = new THREE.InstancedMesh(starGeo, starMat, 26);
  stars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  stars.renderOrder = 6;
  const starColor = new THREE.Color();
  for (let i = 0; i < stars.count; i++) {
    stars.setColorAt(i, starColor.set(i % 3 === 0 ? '#6cf0ff' : i % 2 ? '#c478ff' : '#e6c8ff'));
  }
  if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
  stars.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);

  const rimGeo = new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({
    color: '#7c38e8',
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = 0.04;
  rim.renderOrder = 4;

  group.add(rim, clouds, stars);
  const update = (time: number) => {
    for (let i = 0; i < clouds.count; i++) {
      const a = i * 2.399 + time * (0.12 + 0.03 * (i % 3));
      const r = 0.76 * Math.sqrt(i / clouds.count);
      const pulse = Math.sin(i * 5.3 + time * 1.1);
      const dome = 1 - 0.34 * (r / 0.76);
      const halfH = (0.86 + 0.14 * pulse) * dome;
      _mat4.makeScale(0.32 + 0.05 * pulse, halfH, 0.3 + 0.04 * pulse);
      _mat4.setPosition(r * Math.cos(a), halfH * 0.88 + 0.04, r * Math.sin(a));
      clouds.setMatrixAt(i, _mat4);
    }
    clouds.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < stars.count; i++) {
      const a = i * 1.9 + time * (0.35 + 0.15 * (i % 4)) * (i % 2 ? 1 : -1);
      const r = 0.18 + 0.72 * ((i * 0.37) % 1);
      const y = 0.35 + ((i * 0.53 + time * 0.28) % 1.45);
      const s = 0.7 + 0.5 * Math.sin(time * 3.4 + i * 2.1);
      _mat4.makeScale(s, s * 1.35, s);
      _mat4.setPosition(r * Math.cos(a), y, r * Math.sin(a));
      stars.setMatrixAt(i, _mat4);
    }
    stars.instanceMatrix.needsUpdate = true;
  };
  return { root: group, update, dispose: () => disposeGroupResources(group) };
}

// ─── Levels 6–8 / L4 Spell Hazards ────────────────────────────────────────────

interface BuiltHazard {
  kind: string;
  shape: string;
  mesh: THREE.Object3D;
  center: THREE.Vector3;
  update(time: number): void;
  move(h: HazardInstance): void;
  dispose(): void;
}

/** Wall of Fire: roaring crimson-orange volumetric flame curtain supporting `line`, `ring`, and fallback `circle`. */
function buildWallOfFire(h: HazardInstance): BuiltHazard {
  const shape = h.shape ?? 'line';
  const root = new THREE.Group();
  root.name = `vfx:wallOfFire:${shape}`;
  const center = new THREE.Vector3();

  const curtainMat = new THREE.MeshBasicMaterial({
    color: '#ff5214',
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#ff9630',
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const flameGeo = new THREE.ConeGeometry(0.42, 2.4, 5).translate(0, 1.2, 0);
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const emberGeo = new THREE.OctahedronGeometry(0.085, 0);
  const emberMat = new THREE.MeshBasicMaterial({
    color: '#ffe278',
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const flameCount = shape === 'ring' ? 32 : 28;
  const emberCount = 24;
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, flameCount);
  flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flames.renderOrder = 5;
  flames.frustumCulled = false;
  const flameCol = new THREE.Color();
  for (let i = 0; i < flameCount; i++) {
    flames.setColorAt(i, flameCol.set(i % 3 === 0 ? '#ffe066' : i % 2 ? '#ff6a18' : '#d82208'));
  }
  if (flames.instanceColor) flames.instanceColor.needsUpdate = true;

  const embers = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  embers.renderOrder = 6;
  embers.frustumCulled = false;

  let length = Math.max(1, h.radius);
  let bandWidth = Math.max(0.6, Math.min(h.width ?? 1.5, 2.6));
  let ringRadius = Math.max(1.2, h.radius);

  let curtainMesh: THREE.Mesh;
  let groundMesh: THREE.Mesh;

  if (shape === 'line') {
    curtainMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 2.75).translate(0, 1.38, 0), curtainMat);
    curtainMesh.rotation.y = Math.PI / 2;
    curtainMesh.renderOrder = 4;
    groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glowMat);
    groundMesh.position.y = 0.04;
    groundMesh.renderOrder = 3;
    root.add(groundMesh, curtainMesh, flames, embers);
  } else {
    // 'ring' (hollow cylindrical curtain) or 'circle' fallback
    const outerBand = Math.min(0.45, bandWidth / Math.max(2, ringRadius * 2));
    curtainMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.75, 40, 1, true).translate(0, 1.38, 0), curtainMat);
    curtainMesh.renderOrder = 4;
    groundMesh = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.35, 1 - outerBand), 1 + outerBand * 0.5, 48).rotateX(-Math.PI / 2),
      glowMat,
    );
    groundMesh.position.y = 0.04;
    groundMesh.renderOrder = 3;
    root.add(groundMesh, curtainMesh, flames, embers);
  }

  const move = (next: HazardInstance) => {
    bandWidth = Math.max(0.6, Math.min(next.width ?? 1.5, 2.6));
    if (shape === 'line') {
      const end = next.end ?? { x: next.center.x + next.radius, y: next.center.y, z: next.center.z };
      const dx = end.x - next.center.x;
      const dz = end.z - next.center.z;
      length = Math.max(0.8, Math.hypot(dx, dz));
      center.set((next.center.x + end.x) * 0.5, next.center.y, (next.center.z + end.z) * 0.5);
      root.position.copy(center);
      root.rotation.set(0, Math.atan2(dx, dz), 0);
      curtainMesh.scale.set(length, 1, 1);
      groundMesh.scale.set(bandWidth, 1, length);
    } else {
      ringRadius = Math.max(1.0, next.radius);
      center.set(next.center.x, next.center.y, next.center.z);
      root.position.copy(center);
      root.rotation.set(0, 0, 0);
      curtainMesh.scale.set(ringRadius, 1, ringRadius);
      groundMesh.scale.set(ringRadius, 1, ringRadius);
    }
  };

  const update = (time: number) => {
    curtainMat.opacity = 0.42 + 0.1 * Math.sin(time * 7.5);
    glowMat.opacity = 0.48 + 0.12 * Math.sin(time * 5.2);
    if (shape === 'line') {
      for (let i = 0; i < flameCount; i++) {
        const u = (i + 0.5) / flameCount - 0.5;
        const z = u * length;
        const x = Math.sin(i * 3.1 + time * 4.5) * Math.min(0.32, bandWidth * 0.25);
        const hScale = 0.72 + 0.42 * Math.sin(time * 6.8 + i * 1.7);
        const wScale = 0.8 + 0.25 * Math.cos(time * 5.3 + i * 2.3);
        _pos.set(x, 0.05, z);
        _euler.set(0.08 * Math.sin(time * 6 + i), i * 1.1, 0.1 * Math.cos(time * 5 + i));
        _quat.setFromEuler(_euler);
        _scale.set(wScale, hScale, wScale);
        _mat4.compose(_pos, _quat, _scale);
        flames.setMatrixAt(i, _mat4);
      }
      for (let i = 0; i < emberCount; i++) {
        const u = ((i * 0.37) % 1) - 0.5;
        const z = u * length;
        const x = Math.sin(time * 2.4 + i * 4.1) * bandWidth * 0.45;
        const y = 0.2 + ((i * 0.43 + time * 1.6) % 3.1);
        const s = 0.7 + 0.5 * Math.sin(time * 8 + i);
        _mat4.makeScale(s, s * 1.5, s);
        _mat4.setPosition(x, y, z);
        embers.setMatrixAt(i, _mat4);
      }
    } else {
      for (let i = 0; i < flameCount; i++) {
        const a = (i * TAU) / flameCount + time * 0.18;
        const r = ringRadius + Math.sin(i * 3.7 + time * 4) * 0.18;
        const hScale = 0.72 + 0.42 * Math.sin(time * 6.5 + i * 1.5);
        const wScale = 0.82 + 0.22 * Math.cos(time * 5.1 + i * 2.1);
        _pos.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
        _euler.set(0.08 * Math.sin(time * 5 + i), -a, 0.1 * Math.cos(time * 5 + i));
        _quat.setFromEuler(_euler);
        _scale.set(wScale, hScale, wScale);
        _mat4.compose(_pos, _quat, _scale);
        flames.setMatrixAt(i, _mat4);
      }
      for (let i = 0; i < emberCount; i++) {
        const a = (i * TAU) / emberCount + time * 0.42;
        const r = ringRadius + Math.sin(time * 2.8 + i * 3) * 0.35;
        const y = 0.2 + ((i * 0.47 + time * 1.65) % 3.2);
        const s = 0.7 + 0.45 * Math.sin(time * 7.2 + i);
        _mat4.makeScale(s, s * 1.4, s);
        _mat4.setPosition(Math.cos(a) * r, y, Math.sin(a) * r);
        embers.setMatrixAt(i, _mat4);
      }
    }
    flames.instanceMatrix.needsUpdate = true;
    embers.instanceMatrix.needsUpdate = true;
  };

  move(h);
  return {
    kind: 'wallOfFire',
    shape,
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Icy Ground (Ice Storm): frosty ground sheen + jagged translucent crystalline ice shards (unscaled). */
function buildIcyGround(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:icyGround';
  const center = new THREE.Vector3();

  const sheenGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const sheenMat = new THREE.MeshBasicMaterial({
    color: '#9ce6ff',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-1),
  });
  const sheen = new THREE.Mesh(sheenGeo, sheenMat);
  sheen.position.y = 0.035;
  sheen.renderOrder = 3;

  const rimGeo = new THREE.RingGeometry(0.92, 1.0, 44).rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({
    color: '#e8fbff',
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = 0.05;
  rim.renderOrder = 4;

  const shardGeo = new THREE.ConeGeometry(0.085, 0.42, 4);
  const shardMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });
  const shardCount = 24;
  const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
  shardMesh.renderOrder = 4;
  shardMesh.frustumCulled = false;
  const shardCol = new THREE.Color();
  for (let i = 0; i < shardCount; i++) {
    shardMesh.setColorAt(i, shardCol.set(i % 3 === 0 ? '#ffffff' : i % 2 ? '#b8f2ff' : '#64c6f5'));
  }
  if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;

  root.add(sheen, rim, shardMesh);
  const move = (next: HazardInstance) => {
    const rad = Math.max(0.5, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    sheen.scale.set(rad, 1, rad);
    rim.scale.set(rad, 1, rad);
    for (let i = 0; i < shardCount; i++) {
      const a = i * 2.39996;
      const r = rad * (0.16 + 0.78 * Math.sqrt((i + 0.5) / shardCount));
      const hScale = 0.62 + 0.88 * ((i * 0.41) % 1);
      const wScale = 0.65 + 0.35 * (i % 3);
      const tilt = 0.18 + 0.35 * ((i * 0.29) % 1);
      _pos.set(r * Math.cos(a), 0.04 + hScale * 0.16, r * Math.sin(a));
      _euler.set(tilt, a, 0);
      _quat.setFromEuler(_euler);
      _scale.set(wScale, hScale, wScale);
      _mat4.compose(_pos, _quat, _scale);
      shardMesh.setMatrixAt(i, _mat4);
    }
    shardMesh.instanceMatrix.needsUpdate = true;
  };
  const update = (time: number) => {
    sheenMat.opacity = 0.38 + 0.07 * Math.sin(time * 2.4);
    shardMat.opacity = 0.76 + 0.12 * Math.sin(time * 3.8);
  };
  move(h);
  return {
    kind: 'icyGround',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Black Tentacles: dark cracked earth pool + 14 animated writhing glossy obsidian-violet tentacles. */
function buildBlackTentacles(h: HazardInstance, mats: MaterialFactory): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:blackTentacles';
  const center = new THREE.Vector3();

  const poolGeo = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    color: '#12081f',
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-1),
  });
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.y = 0.035;
  pool.renderOrder = 3;

  const cracks = new SpellGeometry();
  cracks.piece(new THREE.RingGeometry(0.93, 1.0, 36).rotateX(-Math.PI / 2), '#6824b8');
  for (let i = 0; i < 10; i++) {
    const a = (i * TAU) / 10;
    const mid = new THREE.Vector3(Math.cos(a + 0.18) * 0.52, 0.04, Math.sin(a + 0.18) * 0.52);
    const tip = new THREE.Vector3(Math.cos(a) * 0.94, 0.04, Math.sin(a) * 0.94);
    cracks.stroke(new THREE.Vector3(0, 0.04, 0), mid, 0.015, '#541e96');
    cracks.stroke(mid, tip, 0.01, '#8c3ee8');
  }
  const crackMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const crackMesh = new THREE.Mesh(cracks.build(), crackMat);
  crackMesh.renderOrder = 4;

  // Curved glossy tentacle geometry shared across 14 animated instances.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08, 0.42, 0.04),
    new THREE.Vector3(-0.1, 0.92, -0.05),
    new THREE.Vector3(0.14, 1.48, 0.08),
    new THREE.Vector3(-0.04, 1.88, -0.02),
  ]);
  const tentGeo = new THREE.TubeGeometry(curve, 12, 0.068, 6, false);
  // Taper thickness toward the tip in local XZ.
  const posAttr = tentGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const taper = Math.max(0.18, 1 - y * 0.44);
    const pt = curve.getPoint(THREE.MathUtils.clamp(y / 1.88, 0, 1));
    posAttr.setX(i, pt.x + (posAttr.getX(i) - pt.x) * taper);
    posAttr.setZ(i, pt.z + (posAttr.getZ(i) - pt.z) * taper);
  }
  tentGeo.computeVertexNormals();

  const tentMat = cloneSurface(mats.get(hazardMaterials.tentacles));
  const count = 14;
  const tentacles = new THREE.InstancedMesh(tentGeo, tentMat, count);
  tentacles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tentacles.renderOrder = 5;
  tentacles.frustumCulled = false;

  root.add(pool, crackMesh, tentacles);

  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    pool.scale.set(radius, 1, radius);
    crackMesh.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996;
      const r = radius * (0.16 + 0.72 * Math.sqrt((i + 0.5) / count));
      const hScale = 0.72 + 0.34 * ((i * 0.37) % 1);
      _pos.set(Math.cos(a) * r, 0.02, Math.sin(a) * r);
      _euler.set(
        0.26 * Math.sin(time * 2.9 + i * 1.4),
        a + time * (i % 2 ? 0.6 : -0.6),
        0.24 * Math.cos(time * 2.4 + i * 1.9),
      );
      _quat.setFromEuler(_euler);
      _scale.set(1, hScale, 1);
      _mat4.compose(_pos, _quat, _scale);
      tentacles.setMatrixAt(i, _mat4);
    }
    tentacles.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'blackTentacles',
    shape: h.shape ?? 'cube',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Whirlpool / Watery Sphere: rotating translucent sapphire water vortex + white foam rings (+ globe for Watery Sphere). */
function buildWaterVortex(h: HazardInstance, sphere: boolean): BuiltHazard {
  const kind = sphere ? 'waterySphere' : 'whirlpool';
  const root = new THREE.Group();
  root.name = `vfx:${kind}`;
  const center = new THREE.Vector3();

  const spiral = new SpellGeometry();
  spiral.piece(new THREE.RingGeometry(0.88, 1.0, 44).rotateX(-Math.PI / 2), '#e8faff');
  spiral.piece(new THREE.RingGeometry(0.56, 0.64, 36).rotateX(-Math.PI / 2), '#88dcff');
  spiral.piece(new THREE.RingGeometry(0.24, 0.32, 28).rotateX(-Math.PI / 2), '#ffffff');
  for (let arm = 0; arm < 5; arm++) {
    const baseA = (arm * TAU) / 5;
    let prev = new THREE.Vector3(Math.cos(baseA) * 0.14, 0.07, Math.sin(baseA) * 0.14);
    for (let s = 1; s <= 10; s++) {
      const u = s / 10;
      const a = baseA + u * 2.35;
      const r = 0.14 + u * 0.82;
      const p = new THREE.Vector3(Math.cos(a) * r, 0.07 + 0.14 * Math.sin(u * Math.PI), Math.sin(a) * r);
      spiral.stroke(prev, p, 0.032 * (1 - 0.35 * u), s % 2 ? '#44b8ff' : '#e6faff');
      prev = p;
    }
  }
  const swirlMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const swirlMesh = new THREE.Mesh(spiral.build(), swirlMat);
  swirlMesh.renderOrder = 4;

  const baseDisk = new THREE.Mesh(
    new THREE.CircleGeometry(0.96, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#1668b8',
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-1),
    }),
  );
  baseDisk.position.y = 0.035;
  baseDisk.renderOrder = 3;
  root.add(baseDisk, swirlMesh);

  let waterGlobe: THREE.Mesh | null = null;
  let foamRing: THREE.Mesh | null = null;
  if (sphere) {
    waterGlobe = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.72, 2),
      new THREE.MeshBasicMaterial({
        color: '#349eff',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    waterGlobe.position.y = 0.92;
    waterGlobe.renderOrder = 5;
    foamRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.78, 0.05, 6, 24).rotateX(1.22),
      new THREE.MeshBasicMaterial({
        color: '#e8fbff',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    foamRing.position.y = 0.92;
    foamRing.renderOrder = 6;
    root.add(waterGlobe, foamRing);
  }

  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    baseDisk.scale.set(radius, 1, radius);
    swirlMesh.scale.set(radius, 1, radius);
    if (waterGlobe) waterGlobe.scale.setScalar(radius * 1.2);
    if (foamRing) foamRing.scale.setScalar(radius * 1.2);
  };
  const update = (time: number) => {
    swirlMesh.rotation.y = -time * (sphere ? 2.4 : 1.75);
    if (waterGlobe) {
      waterGlobe.position.y = 0.88 + 0.1 * Math.sin(time * 2.8);
      waterGlobe.rotation.set(time * 0.7, time * 1.4, 0);
    }
    if (foamRing) {
      foamRing.position.y = 0.88 + 0.1 * Math.sin(time * 2.8);
      foamRing.rotation.set(1.22 + 0.25 * Math.sin(time * 2.2), time * 2.6, 0);
    }
  };
  move(h);
  return {
    kind,
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Storm Sphere: hovering crackling dark-indigo storm orb + wind-shear ground ring + electric arcs. */
function buildStormSphere(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:stormSphere';
  const center = new THREE.Vector3();

  const windRing = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.0, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#5a8eff',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  windRing.position.y = 0.045;
  windRing.renderOrder = 3;

  const orb = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85, 2),
    new THREE.MeshBasicMaterial({
      color: '#1b1d4a',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  orb.position.y = 1.65;
  orb.renderOrder = 5;

  const coreGlow = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.54, 1),
    new THREE.MeshBasicMaterial({
      color: '#66ecff',
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  coreGlow.position.y = 1.65;
  coreGlow.renderOrder = 6;

  // Two prebuilt jagged electric arc crowns that strobe alternately (zero per-frame geometry rebuilds).
  const arcMeshes: THREE.Mesh[] = [];
  for (const phase of [0, 1]) {
    const g = new SpellGeometry();
    for (let b = 0; b < 6; b++) {
      const a0 = (b * TAU) / 6 + phase * 0.5;
      let prev = new THREE.Vector3(Math.cos(a0) * 0.72, 0, Math.sin(a0) * 0.72);
      for (let s = 1; s <= 4; s++) {
        const a = a0 + s * 0.35 * (phase ? 1 : -1);
        const r = 0.85 + 0.38 * Math.sin(s * 2.4 + b + phase);
        const y = 0.55 * Math.cos(s * 1.9 + b * 2.1 + phase * 3);
        const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        g.stroke(prev, p, 0.032, s % 2 ? '#e8ffff' : '#40d8ff');
        prev = p;
      }
    }
    const m = new THREE.Mesh(
      g.build(),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    m.position.y = 1.65;
    m.renderOrder = 7;
    arcMeshes.push(m);
  }

  root.add(windRing, orb, coreGlow, ...arcMeshes);

  const move = (next: HazardInstance) => {
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    windRing.scale.set(next.radius, 1, next.radius);
  };
  const update = (time: number) => {
    const bob = 1.65 + 0.14 * Math.sin(time * 2.6);
    windRing.rotation.y = time * 1.5;
    orb.position.y = bob;
    orb.rotation.set(time * 0.4, time * 1.1, 0);
    coreGlow.position.y = bob;
    coreGlow.scale.setScalar(0.92 + 0.16 * Math.sin(time * 8.5));
    const slot = Math.floor(time * 9) % 2;
    for (let i = 0; i < arcMeshes.length; i++) {
      const m = arcMeshes[i] as THREE.Mesh;
      m.position.y = bob;
      m.rotation.y = time * (i === 0 ? 1.8 : -2.2);
      (m.material as THREE.MeshBasicMaterial).opacity = i === slot ? 0.95 : 0.14;
    }
  };
  move(h);
  return {
    kind: 'stormSphere',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Sickening Radiance: eerie pulsing chartreuse-lime luminous dome + drifting radioactive motes. */
function buildSickeningRadiance(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:sickeningRadiance';
  const center = new THREE.Vector3();

  const domeMat = new THREE.MeshBasicMaterial({
    color: '#b4ff36',
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10, 0, TAU, 0, Math.PI / 2), domeMat);
  dome.renderOrder = 4;

  const rimMat = new THREE.MeshBasicMaterial({
    color: '#d4ff4a',
    transparent: true,
    opacity: 0.74,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-3),
  });
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.0, 48).rotateX(-Math.PI / 2), rimMat);
  rim.position.y = 0.045;
  rim.renderOrder = 4;

  const moteGeo = new THREE.OctahedronGeometry(0.065, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: '#d8ff58',
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, 24);
  motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  motes.renderOrder = 5;
  motes.frustumCulled = false;

  root.add(dome, rim, motes);

  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    dome.scale.set(radius, Math.min(3.6, radius * 0.55), radius);
    rim.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.8);
    domeMat.opacity = 0.12 + 0.09 * pulse;
    rimMat.opacity = 0.62 + 0.24 * pulse;
    for (let i = 0; i < motes.count; i++) {
      const a = i * 2.1 + time * 0.28 * (i % 2 ? 1 : -1);
      const r = radius * (0.14 + 0.78 * ((i * 0.31) % 1));
      const y = 0.25 + ((i * 0.57 + time * 0.42) % 2.4);
      const s = 0.75 + 0.45 * Math.sin(time * 4.2 + i);
      _mat4.makeScale(s, s * 1.4, s);
      _mat4.setPosition(Math.cos(a) * r, y, Math.sin(a) * r);
      motes.setMatrixAt(i, _mat4);
    }
    motes.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'sickeningRadiance',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Hallucinatory Terrain: shifting iridescent illusionary mist + floating mirage runes. */
function buildHallucinatoryTerrain(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:hallucinatoryTerrain';
  const center = new THREE.Vector3();

  const puffGeo = new THREE.SphereGeometry(0.6, 10, 8);
  const puffMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    toneMapped: false,
  });
  const puffs = new THREE.InstancedMesh(puffGeo, puffMat, 22);
  puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  puffs.renderOrder = 4;
  puffs.frustumCulled = false;
  const col = new THREE.Color();
  const palette = ['#c888ff', '#74f0e8', '#ffe48a', '#ff8ad8'];
  for (let i = 0; i < puffs.count; i++) {
    puffs.setColorAt(i, col.set(palette[i % palette.length] as string));
  }
  if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#d8a6ff',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-3),
  });
  const runeRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.0, 40).rotateX(-Math.PI / 2), ringMat);
  runeRing.position.y = 0.05;
  runeRing.renderOrder = 4;

  const runeGroup = new THREE.Group();
  const runeGeo = new THREE.OctahedronGeometry(0.14, 0).scale(0.7, 1.8, 0.7);
  const runeMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const runeCount = 12;
  const runeMesh = new THREE.InstancedMesh(runeGeo, runeMat, runeCount);
  runeMesh.renderOrder = 5;
  runeMesh.frustumCulled = false;
  for (let i = 0; i < runeCount; i++) {
    runeMesh.setColorAt(i, col.set(palette[i % palette.length] as string));
  }
  if (runeMesh.instanceColor) runeMesh.instanceColor.needsUpdate = true;
  runeGroup.add(runeMesh);

  root.add(puffs, runeRing, runeGroup);

  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    runeRing.scale.set(radius, 1, radius);
    for (let i = 0; i < runeCount; i++) {
      const a = (i * TAU) / runeCount;
      _pos.set(Math.cos(a) * radius * 0.88, 0.55 + 0.3 * (i % 3), Math.sin(a) * radius * 0.88);
      _euler.set(0, a, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      runeMesh.setMatrixAt(i, _mat4);
    }
    runeMesh.instanceMatrix.needsUpdate = true;
  };
  const update = (time: number) => {
    runeGroup.rotation.y = time * 0.35;
    runeRing.rotation.y = time * 0.35;
    for (let i = 0; i < puffs.count; i++) {
      const a = i * 2.399 + time * 0.14;
      const r = radius * 0.82 * Math.sqrt((i + 0.5) / puffs.count);
      const wave = Math.sin(time * 1.4 + i * 1.7);
      _mat4.makeScale(1.15 + 0.25 * wave, 0.55 + 0.18 * wave, 1.15 - 0.18 * wave);
      _mat4.setPosition(Math.cos(a) * r, 0.38 + 0.14 * wave, Math.sin(a) * r);
      puffs.setMatrixAt(i, _mat4);
    }
    puffs.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'hallucinatoryTerrain',
    shape: h.shape ?? 'cube',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Private Sanctum: translucent octagonal violet-gold ward boundary runes & fixed-width boundary pillars. */
function buildPrivateSanctum(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:privateSanctum';
  const center = new THREE.Vector3();

  const ringsGeo = new SpellGeometry();
  ringsGeo.piece(new THREE.RingGeometry(0.94, 1.0, 8).rotateX(-Math.PI / 2), '#b87cff');
  ringsGeo.piece(new THREE.RingGeometry(0.84, 0.88, 8).rotateX(-Math.PI / 2), '#ffdc74');
  const wardMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const ringMesh = new THREE.Mesh(ringsGeo.build(), wardMat);
  ringMesh.position.y = 0.04;
  ringMesh.renderOrder = 5;

  const pillarMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const pillarGeo = new THREE.CylinderGeometry(0.055, 0.075, 2.2, 6);
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, 8);
  pillars.renderOrder = 5;
  pillars.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < 8; i++) {
    pillars.setColorAt(i, col.set(i % 2 ? '#c48eff' : '#ffe078'));
  }
  if (pillars.instanceColor) pillars.instanceColor.needsUpdate = true;

  const barGeo = new THREE.BoxGeometry(1, 0.04, 0.04);
  const barMat = new THREE.MeshBasicMaterial({
    color: '#9e6cff',
    transparent: true,
    opacity: 0.74,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const bars = new THREE.InstancedMesh(barGeo, barMat, 8);
  bars.renderOrder = 5;
  bars.frustumCulled = false;

  const veilMat = new THREE.MeshBasicMaterial({
    color: '#6b3cc8',
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const veil = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.2, 8, 1, true).translate(0, 1.1, 0), veilMat);
  veil.renderOrder = 4;

  root.add(veil, ringMesh, pillars, bars);
  const move = (next: HazardInstance) => {
    const rad = Math.max(0.8, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    ringMesh.scale.set(rad, 1, rad);
    veil.scale.set(rad, 1, rad);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      const b = ((i + 1) * TAU) / 8;
      const x0 = Math.cos(a) * rad;
      const z0 = Math.sin(a) * rad;
      const x1 = Math.cos(b) * rad;
      const z1 = Math.sin(b) * rad;
      _pos.set(x0, 1.12, z0);
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      pillars.setMatrixAt(i, _mat4);

      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      _pos.set((x0 + x1) * 0.5, 1.85, (z0 + z1) * 0.5);
      _euler.set(0, -Math.atan2(dz, dx), 0);
      _quat.setFromEuler(_euler);
      _scale.set(segLen, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      bars.setMatrixAt(i, _mat4);
    }
    pillars.instanceMatrix.needsUpdate = true;
    bars.instanceMatrix.needsUpdate = true;
  };
  const update = (time: number) => {
    const op = 0.62 + 0.18 * Math.sin(time * 2.2);
    wardMat.opacity = op;
    pillarMat.opacity = op;
    barMat.opacity = op;
    veilMat.opacity = 0.11 + 0.05 * Math.sin(time * 1.8);
  };
  move(h);
  return {
    kind: 'privateSanctum',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** The cast fades into one opaque, depth-writing batch. Moving it never rebuilds the buffers. */
function buildStoneWall(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:wallOfStone';
  const center = new THREE.Vector3();
  const move = (next: HazardInstance) => placePanel(root, center, next);
  move(h);
  const span = root.scale.x;
  const count = Math.ceil(span / 1.5);
  const w = span / count;
  const panels = new SpellGeometry();
  for (let i = 0; i < count; i++) stonePanel(panels, w * (i + 0.5) - span / 2, w, i);
  const wall = new THREE.Mesh(panels.build(), new THREE.MeshBasicMaterial({ vertexColors: true, color: '#ded4d0' }));
  wall.scale.set(1 / span, 0.995, 1 / 0.34);
  root.add(wall);
  return {
    kind: h.hazard,
    shape: 'line',
    mesh: root,
    center,
    move,
    update: () => {},
    dispose: () => disposeGroupResources(root),
  };
}

function buildForceWall(h: HazardInstance, mats: MaterialFactory): BuiltHazard {
  const center = new THREE.Vector3();
  const root = new THREE.Group();
  const surface = cloneSurface(mats.get(hazardMaterials.force));
  surface.depthWrite = false;
  const block = new THREE.Mesh(new THREE.BoxGeometry(0.995, 2.6, 1), surface);
  block.position.y = 1.3;
  root.add(block);
  const rim = new THREE.LineSegments(
    new THREE.EdgesGeometry(block.geometry),
    new THREE.LineBasicMaterial({ color: 0xb7ffff, fog: false, toneMapped: false }),
  );
  block.add(rim);
  const move = (next: HazardInstance) => {
    const a = next.center;
    const b = next.end ?? a;
    const ax = Number.isFinite(a?.x) ? a.x : 0;
    const ay = Number.isFinite(a?.y) ? a.y : 0;
    const az = Number.isFinite(a?.z) ? a.z : 0;
    const bx = Number.isFinite(b?.x) ? b.x : ax;
    const bz = Number.isFinite(b?.z) ? b.z : az;
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    center.set(ax + dx * 0.5, ay, az + dz * 0.5);
    root.position.copy(center);
    root.rotation.y = len > 1e-4 ? -Math.atan2(dz, dx) : 0;
    root.scale.set(Math.max(0.05, len), 1, Math.max(0.05, Number.isFinite(next.width) ? (next.width as number) : 0.3));
  };
  move(h);
  return {
    kind: h.hazard,
    shape: 'line',
    mesh: root,
    center,
    move,
    update: () => {},
    dispose: () => disposeGroupResources(root),
  };
}

/** Stone Barrier (Stone Shape): jutting dark granite monolith spikes placed at radius without horizontal stretching. */
function buildStoneBarrier(h: HazardInstance, mats: MaterialFactory): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:stoneBarrier';
  const center = new THREE.Vector3();

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#464148',
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    ...flatOffset(-1),
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 24).rotateX(-Math.PI / 2), ringMat);
  ring.position.y = 0.03;
  ring.renderOrder = 3;

  const spikeGeo = new THREE.ConeGeometry(0.24, 1.25, 5);
  const spikeMat = cloneSurface(mats.get(hazardMaterials.spikes));
  const count = 16;
  const spikes = new THREE.InstancedMesh(spikeGeo, spikeMat, count);
  spikes.castShadow = true;
  spikes.receiveShadow = true;
  spikes.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    spikes.setColorAt(i, col.set(i % 3 === 0 ? '#6e6a74' : i % 2 ? '#4d4a54' : '#35323b'));
  }
  if (spikes.instanceColor) spikes.instanceColor.needsUpdate = true;

  root.add(ring, spikes);

  const move = (next: HazardInstance) => {
    const rad = Math.max(0.5, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    ring.scale.set(rad, 1, rad);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count + (i % 2) * 0.1;
      const r = rad * (i < 10 ? 0.68 + 0.2 * (i % 2) : 0.22 + 0.28 * ((i * 0.37) % 1));
      const hScale = 0.68 + 0.76 * ((i * 0.43) % 1);
      const wScale = 0.65 + 0.35 * (i % 3);
      _pos.set(Math.cos(a) * r, hScale * 0.54, Math.sin(a) * r);
      _euler.set(i % 2 ? 0.18 : -0.16, a, 0);
      _quat.setFromEuler(_euler);
      _scale.set(wScale, hScale, wScale);
      _mat4.compose(_pos, _quat, _scale);
      spikes.setMatrixAt(i, _mat4);
    }
    spikes.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'stoneBarrier',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update: () => {},
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Conjure Animals Pack: swirling emerald-gold spectral beast spirit silhouettes circling the zone. */
function buildConjureAnimalsPack(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:conjureAnimalsPack';
  const center = new THREE.Vector3();

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#5ef290',
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-2),
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 44).rotateX(-Math.PI / 2), ringMat);
  ring.position.y = 0.05;
  ring.renderOrder = 3;

  // Stylized leaping spirit-beast silhouette (elongated dart-head + swept mane/tail).
  const beastGeo = new THREE.ConeGeometry(0.22, 0.92, 5).rotateX(Math.PI / 2);
  const beastMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const count = 10;
  const pack = new THREE.InstancedMesh(beastGeo, beastMat, count);
  pack.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pack.renderOrder = 5;
  pack.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pack.setColorAt(i, col.set(i % 2 === 0 ? '#78ff9e' : '#ffe878'));
  }
  if (pack.instanceColor) pack.instanceColor.needsUpdate = true;

  root.add(ring, pack);

  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    ring.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    ring.rotation.y = -time * 0.85;
    for (let i = 0; i < count; i++) {
      const lane = 0.45 + 0.45 * ((i % 3) / 2);
      const r = radius * lane;
      const a = (i * TAU) / count + time * (1.55 + (i % 3) * 0.28);
      const leap = 0.45 + 0.34 * Math.abs(Math.sin(time * 4.4 + i * 1.3));
      _pos.set(Math.cos(a) * r, leap, Math.sin(a) * r);
      // Tangent heading along circular orbit
      _euler.set(0.18 * Math.cos(time * 4.4 + i * 1.3), -a, 0);
      _quat.setFromEuler(_euler);
      const s = 0.85 + 0.25 * Math.sin(time * 3 + i);
      _scale.set(s, s, s * 1.2);
      _mat4.compose(_pos, _quat, _scale);
      pack.setMatrixAt(i, _mat4);
    }
    pack.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'conjureAnimalsPack',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

// ─── Additional Volumetric Spell Hazards (iceShards, arrowArc, moonbeam, darkness, flamingSphere, sleetStorm, stinkingCloud, spikeGrowth) ──

/** Ice Shards (Ice Knife lingering burst): frosty ground ring + sparkling tilted crystal spikes. */
function buildIceShards(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:iceShards';
  const center = new THREE.Vector3();

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 1.0, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#a8f0ff',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.04;
  rim.renderOrder = 3;

  const shardGeo = new THREE.OctahedronGeometry(0.11, 0).scale(0.65, 2.2, 0.65);
  const shardMat = new THREE.MeshBasicMaterial({
    color: '#c8f6ff',
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    toneMapped: false,
  });
  const count = 14;
  const shards = new THREE.InstancedMesh(shardGeo, shardMat, count);
  shards.renderOrder = 4;
  shards.frustumCulled = false;

  root.add(rim, shards);
  let radius = Math.max(0.5, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(0.5, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    rim.scale.set(radius, 1, radius);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count + (i % 2) * 0.2;
      const r = radius * (0.2 + 0.7 * ((i * 0.37) % 1));
      _pos.set(Math.cos(a) * r, 0.2 + 0.14 * (i % 3), Math.sin(a) * r);
      _euler.set(0.32 * Math.sin(a), a, 0.28 * Math.cos(a));
      _quat.setFromEuler(_euler);
      const s = 0.65 + 0.55 * ((i * 0.43) % 1);
      _scale.set(s, s, s);
      _mat4.compose(_pos, _quat, _scale);
      shards.setMatrixAt(i, _mat4);
    }
    shards.instanceMatrix.needsUpdate = true;
  };
  const update = (time: number) => {
    shardMat.opacity = 0.72 + 0.18 * Math.sin(time * 4.5);
  };
  move(h);
  return {
    kind: 'iceShards',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Arrow Arc (Lightning Arrow lingering arcs): crackling electric ground ring + alternating lightning arcs. */
function buildArrowArc(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:arrowArc';
  const center = new THREE.Vector3();

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 1.0, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#4eeaff',
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.045;
  rim.renderOrder = 3;

  const arcMeshes: THREE.Mesh[] = [];
  for (const phase of [0, 1]) {
    const g = new SpellGeometry();
    for (let i = 0; i < 6; i++) {
      const a0 = (i * TAU) / 6 + phase * 0.45;
      let prev = new THREE.Vector3(Math.cos(a0) * 0.2, 0.12, Math.sin(a0) * 0.2);
      for (let s = 1; s <= 4; s++) {
        const u = s / 4;
        const a = a0 + 0.35 * Math.sin(s * 2.1 + phase + i);
        const r = 0.2 + u * 0.72;
        const p = new THREE.Vector3(Math.cos(a) * r, 0.15 + 0.75 * Math.sin(u * Math.PI), Math.sin(a) * r);
        g.stroke(prev, p, 0.028, s % 2 ? '#eaffff' : '#40dcff');
        prev = p;
      }
    }
    const m = new THREE.Mesh(
      g.build(),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    m.renderOrder = 5;
    arcMeshes.push(m);
  }
  root.add(rim, ...arcMeshes);

  const move = (next: HazardInstance) => {
    const rad = Math.max(0.5, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    rim.scale.set(rad, 1, rad);
    for (const m of arcMeshes) m.scale.set(rad, 1, rad);
  };
  const update = (time: number) => {
    const slot = Math.floor(time * 10) % 2;
    for (let i = 0; i < arcMeshes.length; i++) {
      const m = arcMeshes[i] as THREE.Mesh;
      m.rotation.y = time * (i === 0 ? 1.4 : -1.8);
      (m.material as THREE.MeshBasicMaterial).opacity = i === slot ? 0.94 : 0.16;
    }
  };
  move(h);
  return {
    kind: 'arrowArc',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Moonbeam: persistent towering silvery-blue lunar light column + glowing rune ring + rising moon motes. */
function buildMoonbeamHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:moonbeam';
  const center = new THREE.Vector3();

  const outerMat = new THREE.MeshBasicMaterial({
    color: '#8fd8ff',
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 9.0, 20, 1, true).translate(0, 4.5, 0), outerMat);
  outer.renderOrder = 4;

  const coreMat = new THREE.MeshBasicMaterial({
    color: '#f0faff',
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 9.2, 16, 1, true).translate(0, 4.6, 0), coreMat);
  core.renderOrder = 5;

  const rimMat = new THREE.MeshBasicMaterial({
    color: '#d4f2ff',
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    ...flatOffset(-3),
  });
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.0, 36).rotateX(-Math.PI / 2), rimMat);
  rim.position.y = 0.045;
  rim.renderOrder = 4;

  const motes = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.06, 0),
    new THREE.MeshBasicMaterial({
      color: '#e8faff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    16,
  );
  motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  motes.renderOrder = 6;
  motes.frustumCulled = false;

  root.add(rim, outer, core, motes);
  let radius = Math.max(0.6, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(0.6, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    outer.scale.set(radius, 1, radius);
    core.scale.set(radius, 1, radius);
    rim.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    outerMat.opacity = 0.2 + 0.06 * Math.sin(time * 2.2);
    coreMat.opacity = 0.28 + 0.09 * Math.sin(time * 3.1);
    rim.rotation.y = time * 0.6;
    for (let i = 0; i < motes.count; i++) {
      const a = i * 2.4 + time * 0.7;
      const r = radius * 0.62 * ((i * 0.37) % 1);
      const y = 0.2 + ((i * 0.55 + time * 0.8) % 4.2);
      const s = 0.7 + 0.4 * Math.sin(time * 4 + i);
      _mat4.makeScale(s, s * 1.4, s);
      _mat4.setPosition(Math.cos(a) * r, y, Math.sin(a) * r);
      motes.setMatrixAt(i, _mat4);
    }
    motes.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'moonbeam',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Darkness: dense obsidian-indigo magical darkness dome + swirling shadow shell. */
function buildDarknessHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:darkness';
  const center = new THREE.Vector3();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12, 0, TAU, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#07050e',
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  dome.renderOrder = 5;

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.0, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#341e64',
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.04;
  rim.renderOrder = 4;

  const wisps = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.92, 1),
    new THREE.MeshBasicMaterial({
      color: '#201040',
      transparent: true,
      opacity: 0.32,
      wireframe: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  wisps.position.y = 0.8;
  wisps.renderOrder = 6;

  root.add(rim, dome, wisps);
  const move = (next: HazardInstance) => {
    const rad = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    dome.scale.set(rad, Math.min(3.4, rad * 0.68), rad);
    rim.scale.set(rad, 1, rad);
    wisps.scale.set(rad * 0.86, Math.min(2.6, rad * 0.52), rad * 0.86);
  };
  const update = (time: number) => {
    wisps.rotation.y = time * 0.35;
    wisps.rotation.x = Math.sin(time * 0.5) * 0.14;
  };
  move(h);
  return {
    kind: 'darkness',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Flaming Sphere: rolling molten fire orb + orbiting flame tongues + scorched ground ring. */
function buildFlamingSphereHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:flamingSphere';
  const center = new THREE.Vector3();

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 1.0, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#ff7b24',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.04;
  rim.renderOrder = 3;

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.76, 2),
    new THREE.MeshBasicMaterial({
      color: '#ff6414',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  core.position.y = 0.88;
  core.renderOrder = 5;

  const inner = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.5, 1),
    new THREE.MeshBasicMaterial({
      color: '#ffe474',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  inner.position.y = 0.88;
  inner.renderOrder = 6;

  const tongues = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.24, 0.82, 5),
    new THREE.MeshBasicMaterial({
      color: '#ff9624',
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    10,
  );
  tongues.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tongues.renderOrder = 6;
  tongues.frustumCulled = false;

  root.add(rim, core, inner, tongues);
  let radius = Math.max(0.8, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(0.8, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    rim.scale.set(radius, 1, radius);
    const orbScale = Math.min(1.4, radius * 0.72);
    core.scale.setScalar(orbScale);
    inner.scale.setScalar(orbScale);
  };
  const update = (time: number) => {
    const bob = 0.86 + 0.08 * Math.sin(time * 4.2);
    core.position.y = bob;
    core.rotation.set(time * 1.4, time * 1.9, 0);
    inner.position.y = bob;
    inner.scale.setScalar(Math.min(1.4, radius * 0.72) * (0.9 + 0.14 * Math.sin(time * 7.5)));
    for (let i = 0; i < tongues.count; i++) {
      const a = (i * TAU) / tongues.count + time * 2.4;
      const r = radius * 0.52;
      _pos.set(Math.cos(a) * r, bob + 0.12 * Math.sin(time * 6 + i), Math.sin(a) * r);
      _euler.set(0.25 * Math.sin(time * 5 + i), a, -0.3);
      _quat.setFromEuler(_euler);
      const s = 0.75 + 0.35 * Math.sin(time * 8 + i * 1.3);
      _scale.set(s, s, s);
      _mat4.compose(_pos, _quat, _scale);
      tongues.setMatrixAt(i, _mat4);
    }
    tongues.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'flamingSphere',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Sleet Storm: swirling icy floor sheen + dense diagonal falling freezing rain streaks. */
function buildSleetStormHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:sleetStorm';
  const center = new THREE.Vector3();

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#a8dcff',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-1),
    }),
  );
  floor.position.y = 0.035;
  floor.renderOrder = 3;

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1.0, 44).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#e8fbff',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.045;
  rim.renderOrder = 4;

  const streaks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.035, 0.72, 0.035),
    new THREE.MeshBasicMaterial({
      color: '#dcf6ff',
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      toneMapped: false,
    }),
    36,
  );
  streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  streaks.renderOrder = 5;
  streaks.frustumCulled = false;

  root.add(floor, rim, streaks);
  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    floor.scale.set(radius, 1, radius);
    rim.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    for (let i = 0; i < streaks.count; i++) {
      const a = i * 2.399 + time * 0.25;
      const r = radius * 0.88 * Math.sqrt((i + 0.5) / streaks.count);
      const y = 4.2 - ((i * 0.73 + time * 5.2) % 4.2);
      _pos.set(Math.cos(a) * r, y, Math.sin(a) * r);
      _euler.set(0.18, 0, 0.14);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      streaks.setMatrixAt(i, _mat4);
    }
    streaks.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'sleetStorm',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Stinking Cloud: billowing toxic chartreuse-olive gas cloud + rising vapor motes. */
function buildStinkingCloudHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:stinkingCloud';
  const center = new THREE.Vector3();

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.0, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#8ab82e',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.04;
  rim.renderOrder = 3;

  const puffs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.75, 10, 8),
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      toneMapped: false,
    }),
    22,
  );
  puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  puffs.renderOrder = 5;
  puffs.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < puffs.count; i++) {
    puffs.setColorAt(i, col.set(i % 3 === 0 ? '#a8cc38' : i % 2 ? '#6d8e28' : '#4e6c1e'));
  }
  if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;

  root.add(rim, puffs);
  let radius = Math.max(1, h.radius);
  const move = (next: HazardInstance) => {
    radius = Math.max(1, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    rim.scale.set(radius, 1, radius);
  };
  const update = (time: number) => {
    for (let i = 0; i < puffs.count; i++) {
      const a = i * 2.399 + time * 0.14;
      const r = radius * 0.72 * Math.sqrt((i + 0.5) / puffs.count);
      const pulse = Math.sin(time * 1.6 + i * 1.9);
      const s = 1.05 + 0.25 * pulse;
      _mat4.makeScale(s * 1.2, 0.75 + 0.2 * pulse, s);
      _mat4.setPosition(Math.cos(a) * r, 0.75 + 0.35 * ((i * 0.41) % 1) + 0.12 * pulse, Math.sin(a) * r);
      puffs.setMatrixAt(i, _mat4);
    }
    puffs.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'stinkingCloud',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update,
    move,
    dispose: () => disposeGroupResources(root),
  };
}

/** Spike Growth: bristling field of sharp thorny bramble spikes across the circle + vine border ring. */
function buildSpikeGrowthHazard(h: HazardInstance): BuiltHazard {
  const root = new THREE.Group();
  root.name = 'vfx:spikeGrowth';
  const center = new THREE.Vector3();

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.0, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#4e8a34',
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      ...flatOffset(-2),
    }),
  );
  rim.position.y = 0.04;
  rim.renderOrder = 3;

  const spikeGeo = new THREE.ConeGeometry(0.09, 0.58, 4);
  const spikeMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    toneMapped: false,
  });
  const count = 32;
  const spikes = new THREE.InstancedMesh(spikeGeo, spikeMat, count);
  spikes.renderOrder = 4;
  spikes.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    spikes.setColorAt(i, col.set(i % 3 === 0 ? '#a8d448' : i % 2 ? '#54822e' : '#3a5822'));
  }
  if (spikes.instanceColor) spikes.instanceColor.needsUpdate = true;

  root.add(rim, spikes);
  const move = (next: HazardInstance) => {
    const rad = Math.max(0.8, next.radius);
    center.set(next.center.x, next.center.y, next.center.z);
    root.position.copy(center);
    rim.scale.set(rad, 1, rad);
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996;
      const r = rad * 0.88 * Math.sqrt((i + 0.5) / count);
      const hScale = 0.65 + 0.65 * ((i * 0.37) % 1);
      _pos.set(Math.cos(a) * r, hScale * 0.24, Math.sin(a) * r);
      _euler.set(0.22 * Math.sin(i * 1.7), a, 0.22 * Math.cos(i * 1.3));
      _quat.setFromEuler(_euler);
      _scale.set(0.8 + 0.3 * (i % 2), hScale, 0.8 + 0.3 * (i % 2));
      _mat4.compose(_pos, _quat, _scale);
      spikes.setMatrixAt(i, _mat4);
    }
    spikes.instanceMatrix.needsUpdate = true;
  };
  move(h);
  return {
    kind: 'spikeGrowth',
    shape: h.shape ?? 'circle',
    mesh: root,
    center,
    update: () => {},
    move,
    dispose: () => disposeGroupResources(root),
  };
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

const SPELL_HAZARDS = new Set([
  ...HIGH_HAZARDS,
  'wallOfForce',
  'wallOfStone',
  'cloudkill',
  'insectPlague',
  'dawn',
  'conjureElemental',
  'web',
  'vines',
  'fog',
  'voidHunger',
  'hungerOfHadar',
  'wallOfFire',
  'icyGround',
  'iceShards',
  'arrowArc',
  'moonbeam',
  'darkness',
  'flamingSphere',
  'sleetStorm',
  'stinkingCloud',
  'spikeGrowth',
  'blackTentacles',
  'whirlpool',
  'waterySphere',
  'stormSphere',
  'sickeningRadiance',
  'hallucinatoryTerrain',
  'privateSanctum',
  'stoneBarrier',
  'conjureAnimalsPack',
]);

function buildSpellHazard(
  h: HazardInstance,
  mats: MaterialFactory,
  templates: Map<string, THREE.BufferGeometry>,
): BuiltHazard {
  const kind = h.hazard;
  if (HIGH_HAZARDS.has(kind)) {
    return highHazard(h, disposeGroupResources);
  }
  switch (kind) {
    case 'wallOfStone':
      return buildStoneWall(h);
    case 'wallOfForce':
      return buildForceWall(h, mats);
    case 'cloudkill':
      return buildStinkingCloudHazard(h);
    case 'insectPlague':
      return buildBlackTentacles(h, mats);
    case 'dawn':
      return buildMoonbeamHazard(h);
    case 'conjureElemental':
      return buildFlamingSphereHazard(h);
    case 'wallOfFire':
      return buildWallOfFire(h);
    case 'icyGround':
      return buildIcyGround(h);
    case 'iceShards':
      return buildIceShards(h);
    case 'arrowArc':
      return buildArrowArc(h);
    case 'moonbeam':
      return buildMoonbeamHazard(h);
    case 'darkness':
      return buildDarknessHazard(h);
    case 'flamingSphere':
      return buildFlamingSphereHazard(h);
    case 'sleetStorm':
      return buildSleetStormHazard(h);
    case 'stinkingCloud':
      return buildStinkingCloudHazard(h);
    case 'spikeGrowth':
      return buildSpikeGrowthHazard(h);
    case 'blackTentacles':
      return buildBlackTentacles(h, mats);
    case 'whirlpool':
      return buildWaterVortex(h, false);
    case 'waterySphere':
      return buildWaterVortex(h, true);
    case 'stormSphere':
      return buildStormSphere(h);
    case 'sickeningRadiance':
      return buildSickeningRadiance(h);
    case 'hallucinatoryTerrain':
      return buildHallucinatoryTerrain(h);
    case 'privateSanctum':
      return buildPrivateSanctum(h);
    case 'stoneBarrier':
      return buildStoneBarrier(h, mats);
    case 'conjureAnimalsPack':
      return buildConjureAnimalsPack(h);
    case 'voidHunger':
    case 'hungerOfHadar': {
      const abyss = voidAbyss();
      const center = new THREE.Vector3();
      const move = (next: HazardInstance) => {
        center.set(next.center.x, next.center.y, next.center.z);
        abyss.root.position.copy(next.center);
        abyss.root.position.y += 0.04;
        abyss.root.scale.set(next.radius, 1, next.radius);
      };
      move(h);
      return {
        kind,
        shape: h.shape ?? 'circle',
        mesh: abyss.root,
        center,
        update: abyss.update,
        move,
        dispose: abyss.dispose,
      };
    }
    default: {
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: kind === 'web' ? 0.68 : 1,
        depthWrite: false,
        toneMapped: false,
      });
      const unit = () => {
        const key = kind === 'web' ? 'web' : 'briars';
        let geometry = templates.get(key);
        if (!geometry) {
          geometry = key === 'web' ? web() : briars();
          templates.set(key, geometry);
        }
        return geometry;
      };
      const { mesh, update } = kind === 'fog' ? mist(mat) : { mesh: new THREE.Mesh(unit(), mat), update: () => {} };
      mesh.name = `vfx:${kind}`;
      mesh.renderOrder = kind === 'fog' ? 5 : kind === 'web' ? 3 : 4;
      const center = new THREE.Vector3();
      const move = (next: HazardInstance) => {
        center.set(next.center.x, next.center.y, next.center.z);
        mesh.position.copy(next.center);
        mesh.position.y += kind === 'web' ? 0.052 : kind === 'vines' ? 0.095 : 0.08;
        mesh.scale.set(next.radius, 1, next.radius);
      };
      move(h);
      return {
        kind,
        shape: h.shape ?? 'circle',
        mesh,
        center,
        update,
        move,
        dispose() {
          mesh.removeFromParent();
          if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
          if (kind === 'fog') mesh.geometry.dispose();
          mat.dispose();
        },
      };
    }
  }
}

/** A single id can change kind on ignition or shape on recast. Never leave a fallback puddle under a spell. */
export function spellSurfaces(parent: THREE.Object3D, base: SurfaceSet, factory?: MaterialFactory): SurfaceSet {
  const mats = factory ?? createMaterialFactory('pbr');
  const live = new Map<string, BuiltHazard>();
  const templates = new Map<string, THREE.BufferGeometry>();
  const sync = (h: HazardInstance) => {
    h = safeHazard(h);
    const old = live.get(h.id);
    const wantShape = surfaceShape(h);
    if (old && old.kind === h.hazard && old.shape === wantShape) {
      old.move(h);
      return;
    }
    if (old) {
      old.dispose();
      live.delete(h.id);
    }
    if (!SPELL_HAZARDS.has(h.hazard)) return base.create(h);
    if (base.has(h.id)) void base.remove(h);
    const s = { ...buildSpellHazard(h, mats, templates), kind: h.hazard };
    // Unlit spell layers share the same program family as transient casts.
    s.mesh.traverse((node) => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshBasicMaterial) {
        node.material.fog = false;
        node.material.toneMapped = false;
      }
    });
    s.update(0);
    parent.add(s.mesh);
    live.set(h.id, s);
  };
  return {
    get size() {
      return live.size + base.size;
    },
    ids: () => [...base.ids(), ...live.keys()],
    center: (id) => live.get(id)?.center.clone() ?? base.center?.(id),
    has: (id) => live.has(id) || base.has(id),
    create: sync,
    change: sync,
    async remove(h) {
      const s = live.get(h.id);
      if (!s) return base.remove(h);
      live.delete(h.id);
      s.dispose();
    },
    update(time, dt) {
      if (!Number.isFinite(time) || !Number.isFinite(dt) || dt < 0) return;
      base.update(time, dt);
      for (const s of live.values()) s.update(time);
    },
    dispose() {
      for (const s of live.values()) s.dispose();
      live.clear();
      for (const geometry of templates.values()) geometry.dispose();
      templates.clear();
      if (!factory) mats.dispose();
      base.dispose();
    },
  };
}
