import type { HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import type { BuiltHighHazard } from './highHazards';
import { SpellGeometry, TAU } from './spellGeometry';

const V = THREE.Vector3;
const finite = (n: number | undefined, fallback = 0): number => (n !== undefined && Number.isFinite(n) ? n : fallback);
const extent = (n: number | undefined, fallback: number): number =>
  THREE.MathUtils.clamp(finite(n, fallback), 0.05, 120);

/** Persistent zones for Wave 2D VIII-circle hazards (`packages/content/packs/core-srd521/eighth.ts`). */
export const WAVE2D_HAZARDS = new Set(['incendiaryCloud', 'earthquake', 'maddeningDarkness']);

export function wave2dSurfaceShape(h: HazardInstance): string {
  return h.shape ?? 'circle';
}

/** Deterministic unit-space jagged psychic arc for Maddening Darkness. */
function addMadnessArc(
  g: SpellGeometry,
  start: THREE.Vector3,
  end: THREE.Vector3,
  seed: number,
  width: number,
  color: string,
  accent: string,
): void {
  const delta = end.clone().sub(start);
  const steps = 6;
  let prev = start.clone();
  for (let i = 1; i <= steps; i++) {
    const p = start.clone().addScaledVector(delta, i / steps);
    if (i < steps) {
      p.x += Math.sin(i * 19.3 + seed * 1.7) * 0.07;
      p.y += Math.cos(i * 11.7 + seed * 0.9) * 0.25;
      p.z += Math.sin(i * 13.1 - seed * 2.1) * 0.07;
    }
    g.stroke(prev, p, width, i % 3 === 0 ? accent : color);
    prev = p;
  }
}

/** Deterministic branching fissure crack in unit XZ disc space (`r <= 0.96`). */
function addUnitFissure(
  trenches: SpellGeometry,
  magma: SpellGeometry,
  angle: number,
  seed: number,
  baseW: number,
): void {
  const segs = 7;
  let prev = new V(Math.cos(angle) * 0.05, 0.048, Math.sin(angle) * 0.05);
  let curA = angle;
  for (let s = 1; s <= segs; s++) {
    const u = s / segs;
    curA += Math.sin(seed * 3.1 + s * 2.7) * 0.22;
    const dist = 0.05 + u * 0.89;
    const next = new V(Math.cos(curA) * dist, 0.048, Math.sin(curA) * dist);
    const w = baseW * (1.15 - 0.65 * u);
    trenches.stroke(prev, next, w * 1.55, '#120705');
    magma.stroke(prev, next, w * 0.65, s % 2 === 0 ? '#ff7c22' : '#ffcf56');
    if (s === 3 || s === 5) {
      const forkA = curA + (s % 2 === 0 ? 0.56 : -0.6);
      const mid = next.clone().add(new V(Math.cos(forkA) * 0.14, 0, Math.sin(forkA) * 0.14));
      const tip = mid.clone().add(new V(Math.cos(forkA + 0.24) * 0.11, 0, Math.sin(forkA + 0.24) * 0.11));
      trenches.stroke(next, mid, w * 1.05, '#150907');
      trenches.stroke(mid, tip, w * 0.65, '#150907');
      magma.stroke(next, mid, w * 0.42, '#ff6818');
      magma.stroke(mid, tip, w * 0.26, '#ffb842');
    }
    prev = next;
  }
}

/** Build unique, NaN-safe, animated 3D persistent zones for Wave 2D VIII-circle hazards. */
export function wave2dHazard(h: HazardInstance, disposeGroup: (root: THREE.Group) => void): BuiltHighHazard {
  const kind = h.hazard;
  const shape = wave2dSurfaceShape(h);
  const root = new THREE.Group();
  const center = new V();
  root.name = `vfx:${kind}`;

  const addMesh = (name: string, geometry: THREE.BufferGeometry, color: string, opacity = 1, glow = false) => {
    const m = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color,
        vertexColors: geometry.hasAttribute('color'),
        transparent: opacity < 1 || glow,
        opacity,
        depthWrite: opacity === 1 && !glow,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        toneMapped: false,
        blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    m.name = `${kind}:${name}`;
    root.add(m);
    return m;
  };

  const rim = (color: string, width = 0.035, name = 'boundary') =>
    addMesh(
      name,
      new THREE.RingGeometry(Math.max(0.1, 1 - width), 1, 56).rotateX(-Math.PI / 2).translate(0, 0.055, 0),
      color,
      0.84,
      true,
    );

  let radius = 6;
  let animate: (time: number) => void = () => {};

  const move = (next: HazardInstance) => {
    const a = next.center;
    center.set(finite(a?.x), finite(a?.y), finite(a?.z));
    root.position.copy(center);
    radius = extent(next.radius, kind === 'maddeningDarkness' ? 18 : kind === 'earthquake' ? 12 : 6);
    root.scale.set(radius, 1, radius);
  };
  move(h);

  const pose = new THREE.Object3D();
  const col = new THREE.Color();

  if (kind === 'incendiaryCloud') {
    // Fiery rolling soot-and-inferno cloud with rising incandescent embers
    const outerRim = rim('#ff5c14', 0.04);
    addMesh('scorch', new THREE.CircleGeometry(0.98, 48).rotateX(-Math.PI / 2).translate(0, 0.038, 0), '#2e1008', 0.34);

    // Billowing soot/ash smoke puffs (`NormalBlending`)
    const smokeCount = 28;
    const puffGeo = new THREE.IcosahedronGeometry(0.3, 1);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      toneMapped: false,
    });
    const smoke = new THREE.InstancedMesh(puffGeo, smokeMat, smokeCount);
    smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    smoke.frustumCulled = false;
    smoke.name = 'incendiaryCloud:smoke';
    for (let i = 0; i < smokeCount; i++) {
      smoke.setColorAt(i, col.set(i % 3 === 0 ? '#1e100e' : i % 2 ? '#3e1a10' : '#642410'));
    }
    if (smoke.instanceColor) smoke.instanceColor.needsUpdate = true;
    root.add(smoke);

    // Roaring internal flame billows (`AdditiveBlending`)
    const fireCount = 24;
    const fireGeo = new THREE.IcosahedronGeometry(0.24, 1);
    const fireMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const flames = new THREE.InstancedMesh(fireGeo, fireMat, fireCount);
    flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    flames.frustumCulled = false;
    flames.name = 'incendiaryCloud:flames';
    for (let i = 0; i < fireCount; i++) {
      flames.setColorAt(i, col.set(i % 3 === 0 ? '#ffe872' : i % 2 ? '#ff6410' : '#e02206'));
    }
    if (flames.instanceColor) flames.instanceColor.needsUpdate = true;
    root.add(flames);

    // Rising glowing ember cinders (un-stretched via inv radius)
    const emberCount = 44;
    const emberGeo = new THREE.OctahedronGeometry(0.09, 0);
    const emberMat = new THREE.MeshBasicMaterial({
      color: '#ffe478',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const embers = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
    embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    embers.frustumCulled = false;
    embers.name = 'incendiaryCloud:embers';
    root.add(embers);

    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      outerRim.material.opacity = 0.72 + 0.16 * Math.sin(t * 4.2);
      for (let i = 0; i < smokeCount; i++) {
        const a = i * 2.39996 + t * (0.14 + 0.04 * (i % 3));
        const d = 0.78 * Math.sqrt((i + 0.5) / smokeCount);
        const pulse = 0.9 + 0.16 * Math.sin(t * 1.9 + i * 1.3);
        const dome = 1 - 0.34 * d;
        const y = (0.78 + 0.38 * Math.sin(t * 1.4 + i)) * dome + 0.35;
        pose.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
        pose.rotation.set(t * 0.25 + i, a, 0);
        pose.scale.set(inv * pulse, (0.92 + 0.22 * Math.cos(t * 1.5 + i)) * dome, inv * pulse);
        pose.updateMatrix();
        smoke.setMatrixAt(i, pose.matrix);
      }
      smoke.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < fireCount; i++) {
        const a = i * 2.39996 - t * (0.34 + 0.06 * (i % 4)) + 0.8;
        const d = 0.68 * Math.sqrt((i + 0.5) / fireCount);
        const surge = 0.82 + 0.28 * Math.sin(t * 4.4 + i * 1.7);
        const y = 0.58 + 0.42 * Math.sin(t * 3.1 + i * 1.1) + (i % 3) * 0.38;
        pose.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
        pose.rotation.set(t * 0.9 + i, -a, t * 0.7);
        pose.scale.set(inv * surge * 0.92, surge * 1.25, inv * surge * 0.92);
        pose.updateMatrix();
        flames.setMatrixAt(i, pose.matrix);
      }
      flames.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < emberCount; i++) {
        const u = (t * 0.38 + ((i * 0.37) % 1)) % 1;
        const a = i * 1.93 + t * 0.95;
        const d = 0.92 * Math.sqrt((i + 0.5) / emberCount);
        const s = 0.65 + 0.55 * Math.sin(u * Math.PI);
        pose.position.set(Math.cos(a) * d, 0.25 + u * 3.6, Math.sin(a) * d);
        pose.rotation.set(t * 2 + i, a, t * 1.4);
        pose.scale.set(inv * s, s * 1.65, inv * s);
        pose.updateMatrix();
        embers.setMatrixAt(i, pose.matrix);
      }
      embers.instanceMatrix.needsUpdate = true;
    };
  } else if (kind === 'earthquake') {
    // Cracked obsidian earth + branching deep canyon fissures + molten seams + trembling basalt slabs
    rim('#d8a868', 0.025);
    addMesh('scar', new THREE.CircleGeometry(0.98, 48).rotateX(-Math.PI / 2).translate(0, 0.032, 0), '#2b1e16', 0.28);

    const trenches = new SpellGeometry();
    const magma = new SpellGeometry();
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12 + Math.sin(i * 1.9) * 0.14;
      addUnitFissure(trenches, magma, a, i * 2.7 + 0.8, 0.015);
    }
    // Cross-fault concentric fracture arc segments
    for (const rRing of [0.36, 0.68]) {
      for (let i = 0; i < 10; i++) {
        if (i % 3 === 1) continue;
        const a0 = (i * TAU) / 10;
        const a1 = a0 + 0.42;
        const p0 = new V(Math.cos(a0) * rRing, 0.048, Math.sin(a0) * rRing);
        const p1 = new V(Math.cos(a1) * rRing, 0.048, Math.sin(a1) * rRing);
        trenches.stroke(p0, p1, 0.013, '#160b07');
        magma.stroke(p0, p1, 0.0055, '#ff862c');
      }
    }
    addMesh('fissures', trenches.build(), '#ffffff', 0.92);
    const seams = addMesh('magma', magma.build(), '#ffffff', 0.8, true);
    seams.position.y = 0.008;

    // Periodic expanding seismic shockwave ring
    const quakeRing = addMesh(
      'tremor',
      new THREE.RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2).translate(0, 0.072, 0),
      '#e8c084',
      0.56,
      true,
    );

    // Upheaved jagged basalt rock slabs trembling subtly (un-stretched via inv radius)
    const rockCount = 32;
    const rockGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const rockMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    rocks.frustumCulled = false;
    rocks.name = 'earthquake:slabs';
    for (let i = 0; i < rockCount; i++) {
      rocks.setColorAt(i, col.set(i % 3 === 0 ? '#5c4838' : i % 2 ? '#80644a' : '#3d3028'));
    }
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    root.add(rocks);

    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      seams.material.opacity = 0.56 + 0.3 * Math.sin(t * 3.8);

      const wave = (t * 0.48) % 1;
      quakeRing.scale.set(0.08 + 0.92 * wave, 1, 0.08 + 0.92 * wave);
      quakeRing.material.opacity = 0.58 * (1 - wave);

      for (let i = 0; i < rockCount; i++) {
        const a = i * 2.39996;
        const d = 0.14 + 0.78 * Math.sqrt((i + 0.5) / rockCount);
        const jitter = Math.sin(t * 16 + i * 3.7) * 0.008;
        const sy = 0.7 + ((i * 3) % 5) * 0.34;
        const sx = 0.8 + (i % 3) * 0.35;
        pose.position.set(Math.cos(a) * d + jitter, sy * 0.12 + Math.abs(jitter) * 3, Math.sin(a) * d - jitter);
        pose.rotation.set(0.24 * Math.sin(i * 1.3), a, 0.28 * Math.cos(i * 1.9 + t * 5));
        pose.scale.set(inv * sx, sy, inv * sx * 0.78);
        pose.updateMatrix();
        rocks.setMatrixAt(i, pose.matrix);
      }
      rocks.instanceMatrix.needsUpdate = true;
    };
  } else {
    // maddeningDarkness: oppressive pitch-black void cloud laced with psychic madness lightning & blinking eyes
    rim('#762eb8', 0.006, 'boundary').material.opacity = 0.45;
    rim('#aa509e', 0.003, 'innerRim').material.opacity = 0.28;

    // Outer translucent pitch-black dome silhouette (`NormalBlending`)
    const shell = addMesh('voidDome', new THREE.SphereGeometry(0.94, 48, 16, 0, TAU, 0, Math.PI / 2), '#080312', 0.2);
    shell.material.side = THREE.FrontSide;

    // Dense swirling shadow billows (`NormalBlending`)
    const cloudCount = 32;
    const cloudGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      toneMapped: false,
    });
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
    clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    clouds.frustumCulled = false;
    clouds.name = 'maddeningDarkness:clouds';
    for (let i = 0; i < cloudCount; i++) {
      clouds.setColorAt(i, col.set(i % 3 === 0 ? '#07020e' : i % 2 ? '#160728' : '#240c40'));
    }
    if (clouds.instanceColor) clouds.instanceColor.needsUpdate = true;
    root.add(clouds);

    // Whispering jagged violet/magenta psychic arcs crown (`AdditiveBlending`)
    const arcsG = new SpellGeometry();
    for (let i = 0; i < 14; i++) {
      const a0 = (i * TAU) / 14;
      const a1 = a0 + 0.72 + (i % 3) * 0.24;
      addMadnessArc(
        arcsG,
        new V(Math.cos(a0) * 2.6, 0.35 + (i % 4) * 0.32, Math.sin(a0) * 2.6),
        new V(Math.cos(a1) * 1.65, 0.8 + (i % 5) * 0.25, Math.sin(a1) * 1.65),
        i * 2.9,
        0.0085,
        i % 2 ? '#c034ff' : '#ff2ca8',
        '#ffe0ff',
      );
    }
    const arcs = addMesh('whispers', arcsG.build(), '#ffffff', 0.32, true);

    // Unblinking eldritch psychic eye-diamonds orbiting & pulsing inside (`AdditiveBlending`)
    const eyeCount = 36;
    const eyeGeo = new THREE.OctahedronGeometry(0.24, 0);
    eyeGeo.scale(1.65, 0.62, 0.45);
    const eyeMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const eyes = new THREE.InstancedMesh(eyeGeo, eyeMat, eyeCount);
    eyes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    eyes.frustumCulled = false;
    eyes.name = 'maddeningDarkness:eyes';
    for (let i = 0; i < eyeCount; i++) {
      eyes.setColorAt(i, col.set(i % 3 === 0 ? '#ff5ed4' : i % 2 ? '#b64aff' : '#ffe6ff'));
    }
    if (eyes.instanceColor) eyes.instanceColor.needsUpdate = true;
    root.add(eyes);

    animate = (t) => {
      const inv = 1 / Math.max(0.05, radius);
      shell.scale.set(1, Math.min(radius, 2.5 + 0.18 * Math.sin(t * 0.9)), 1);
      shell.material.opacity = 0.2 + 0.035 * Math.sin(t * 1.4);
      // Local flashes in metres, not long ribbons stretched across the whole arena.
      const local = Math.min(inv, 1 / 3);
      arcs.scale.set(local, 1, local);
      arcs.rotation.y = -t * 0.36;
      arcs.material.opacity = 0.28 + 0.12 * Math.sin(t * 5.2);

      for (let i = 0; i < cloudCount; i++) {
        const a = i * 2.39996 + t * (0.09 + 0.03 * (i % 3));
        const d = 0.82 * Math.sqrt((i + 0.5) / cloudCount);
        const dome = 1 - 0.36 * d;
        const p = 0.9 + 0.14 * Math.sin(t * 1.2 + i);
        pose.position.set(Math.cos(a) * d, (0.9 + 0.48 * Math.sin(t * 0.9 + i * 1.4)) * dome + 0.4, Math.sin(a) * d);
        pose.rotation.set(t * 0.15 + i, -a, 0);
        pose.scale.set(inv * p, (1.1 + 0.25 * Math.cos(t * 1.1 + i)) * dome, inv * p);
        pose.updateMatrix();
        clouds.setMatrixAt(i, pose.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < eyeCount; i++) {
        const a = i * 2.39996 - t * (0.18 + 0.06 * (i % 3));
        const d = 0.2 + 0.7 * Math.sqrt((i + 0.5) / eyeCount);
        const blink = Math.max(0.12, Math.abs(Math.sin(t * 1.4 + i * 2.1)));
        const y = 0.85 + 2.2 * ((i * 0.37) % 1) + 0.2 * Math.sin(t * 1.1 + i);
        pose.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
        pose.rotation.set(0, -a + Math.PI / 2, 0);
        pose.scale.set(inv * 1.15, blink * 1.15, inv * 1.15);
        pose.updateMatrix();
        eyes.setMatrixAt(i, pose.matrix);
      }
      eyes.instanceMatrix.needsUpdate = true;
    };
  }

  return {
    kind,
    shape,
    mesh: root,
    center,
    move,
    update: (t: number) => animate(finite(t)),
    dispose: () => disposeGroup(root),
  };
}
