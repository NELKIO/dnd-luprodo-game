import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import type { SurfaceSet } from '../surfaces';
import { SpellGeometry, TAU } from './spellGeometry';

// Unit-radius meshes; resizing never changes floor clearance or mist height.
function web() {
  const silk = new SpellGeometry();
  const spokes = 15;
  const knot = (i: number, r: number) => {
    const angle = (TAU * i) / spokes;
    return new THREE.Vector3(
      Math.cos(angle) * r + 0.12 * (1 - r),
      0.045 + 0.035 * Math.sin(angle * 5 + r * 9),
      Math.sin(angle) * r - 0.09 * (1 - r),
    );
  };
  for (let i = 0; i < spokes; i++) {
    let last = knot(i, 0);
    for (let j = 1; j <= 6; j++) {
      const r = j / 6;
      const p = knot(i, r);
      const q = knot(i + 1, r);
      const mid = p.clone().lerp(q, 0.5).multiplyScalar(0.94);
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
  const matrix = new THREE.Matrix4();
  const update = (time: number) => {
    for (let i = 0; i < mesh.count; i++) {
      const a = i * 2.4 + time * 0.065;
      const r = 0.78 * Math.sqrt(i / mesh.count);
      const pulse = Math.sin(i * 7 + time * 0.85);
      // Объёмное облако тумана высотой ~1.8–2.2 м в центре с естественным куполом к краям.
      const dome = 1 - 0.32 * (r / 0.78);
      const halfH = (0.96 + 0.14 * pulse) * dome;
      const rx = (0.31 + 0.05 * pulse) * (0.92 + 0.18 * dome);
      matrix.makeScale(rx, halfH, 0.29 + 0.04 * pulse);
      matrix.setPosition(r * Math.cos(a), halfH * 0.9 + 0.05, r * Math.sin(a));
      mesh.setMatrixAt(i, matrix);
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
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = 0.04;
  rim.renderOrder = 4;

  group.add(rim, clouds, stars);
  const matrix = new THREE.Matrix4();
  const update = (time: number) => {
    for (let i = 0; i < clouds.count; i++) {
      const a = i * 2.399 + time * (0.12 + 0.03 * (i % 3));
      const r = 0.76 * Math.sqrt(i / clouds.count);
      const pulse = Math.sin(i * 5.3 + time * 1.1);
      const dome = 1 - 0.34 * (r / 0.76);
      const halfH = (0.86 + 0.14 * pulse) * dome;
      matrix.makeScale(0.32 + 0.05 * pulse, halfH, 0.3 + 0.04 * pulse);
      matrix.setPosition(r * Math.cos(a), halfH * 0.88 + 0.04, r * Math.sin(a));
      clouds.setMatrixAt(i, matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < stars.count; i++) {
      const a = i * 1.9 + time * (0.35 + 0.15 * (i % 4)) * (i % 2 ? 1 : -1);
      const r = 0.18 + 0.72 * ((i * 0.37) % 1);
      const y = 0.35 + ((i * 0.53 + time * 0.28) % 1.45);
      const s = 0.7 + 0.5 * Math.sin(time * 3.4 + i * 2.1);
      matrix.makeScale(s, s * 1.35, s);
      matrix.setPosition(r * Math.cos(a), y, r * Math.sin(a));
      stars.setMatrixAt(i, matrix);
    }
    stars.instanceMatrix.needsUpdate = true;
  };
  const dispose = () => {
    group.removeFromParent();
    clouds.dispose();
    stars.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    rimGeo.dispose();
    rimMat.dispose();
  };
  return { root: group, update, dispose };
}

type Kind = 'web' | 'vines' | 'fog' | 'voidHunger' | 'hungerOfHadar';
function surface(kind: Kind) {
  if (kind === 'voidHunger' || kind === 'hungerOfHadar') {
    const abyss = voidAbyss();
    return {
      kind,
      mesh: abyss.root,
      update: abyss.update,
      move(h: HazardInstance) {
        abyss.root.position.copy(h.center);
        abyss.root.position.y += 0.04;
        abyss.root.scale.set(h.radius, 1, h.radius);
      },
      dispose: abyss.dispose,
    };
  }
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: kind === 'web' ? 0.68 : 1,
    depthWrite: false,
    toneMapped: false,
  });
  const { mesh, update } =
    kind === 'fog' ? mist(mat) : { mesh: new THREE.Mesh(kind === 'web' ? web() : briars(), mat), update: () => {} };
  mesh.name = `vfx:${kind}`;
  mesh.renderOrder = kind === 'fog' ? 5 : kind === 'web' ? 3 : 4;
  return {
    kind,
    mesh,
    update,
    move(h: HazardInstance) {
      mesh.position.copy(h.center);
      mesh.position.y += kind === 'web' ? 0.052 : kind === 'vines' ? 0.095 : 0.08;
      mesh.scale.set(h.radius, 1, h.radius);
    },
    dispose() {
      mesh.removeFromParent();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}

/** A single id can change kind on ignition. Never leave a fallback puddle under a spell. */
export function spellSurfaces(parent: THREE.Object3D, base: SurfaceSet): SurfaceSet {
  const live = new Map<string, ReturnType<typeof surface>>();
  const sync = (h: HazardInstance) => {
    const old = live.get(h.id);
    if (old?.kind === h.hazard) {
      old.move(h);
      return;
    }
    if (old) {
      old.dispose();
      live.delete(h.id);
    }
    const kind: string = h.hazard;
    if (kind !== 'web' && kind !== 'vines' && kind !== 'fog' && kind !== 'voidHunger' && kind !== 'hungerOfHadar')
      return base.create(h);
    if (base.has(h.id)) void base.remove(h);
    const s = surface(kind);
    s.move(h);
    s.update(0);
    parent.add(s.mesh);
    live.set(h.id, s);
  };
  return {
    get size() {
      return live.size + base.size;
    },
    ids: () => [...base.ids(), ...live.keys()],
    center: (id) => live.get(id)?.mesh.position.clone() ?? base.center?.(id),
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
      base.update(time, dt);
      for (const s of live.values()) s.update(time);
    },
    dispose() {
      for (const s of live.values()) s.dispose();
      live.clear();
      base.dispose();
    },
  };
}
