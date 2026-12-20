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
    colors.push(0.39 + 0.4 * h, 0.51 + 0.4 * h, 0.77 + 0.23 * h, 0.12 + 0.28 * Math.sin(h * Math.PI));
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
      const h = 0.34 + 0.11 * pulse;
      matrix.makeScale(0.26 + 0.04 * pulse, h, 0.22);
      matrix.setPosition(r * Math.cos(a), h + 0.02, r * Math.sin(a));
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  return { mesh, update };
}

type Kind = 'web' | 'vines' | 'fog';
function surface(kind: Kind) {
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
      mesh.position.y += kind === 'web' ? 0.052 : kind === 'vines' ? 0.095 : 0.14;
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
    if (kind !== 'web' && kind !== 'vines' && kind !== 'fog') return base.create(h);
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
