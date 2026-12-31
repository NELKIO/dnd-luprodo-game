import * as THREE from 'three';
import type { HighCast } from './highSpells';
import { solarCrown } from './spectacle';
import { SpellGeometry, TAU } from './spellGeometry';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);
const polar = (a: number, r: number, y: number) => new V(r * Math.cos(a), y, r * Math.sin(a));
const finite = (n: number | undefined, fallback = 0): number => (n !== undefined && Number.isFinite(n) ? n : fallback);
const valid = (p: THREE.Vector3 | undefined): p is THREE.Vector3 =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && Number.isFinite(p.lengthSq());

type Paint = (
  at: THREE.Vector3,
  geo: THREE.BufferGeometry,
  seconds: number,
  animate: (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, t: number, ease: number) => void,
  billboard?: boolean,
) => THREE.MeshBasicMaterial;

/** All Wave 2D L15–16 VIII-circle spells (ids match `packages/content/packs/core-srd521/eighth.ts`). */
export const WAVE2D_SPELLS = new Set([
  'powerWordStun',
  'antimagicField',
  'holyAura',
  'mindBlank',
  'dominateMonster',
  'sunburst',
  'befuddlement',
  'maze',
  'incendiaryCloud',
  'earthquake',
  'maddeningDarkness',
  'horridWilting',
]);

function safeAlign(delta: THREE.Vector3): THREE.Quaternion | null {
  const len = delta.length();
  if (!Number.isFinite(len) || len < 1e-5) return null;
  const dir = delta.clone().divideScalar(len);
  if (!valid(dir)) return null;
  return new THREE.Quaternion().setFromUnitVectors(UP, dir);
}

/** Deterministic jagged bolt/crack along `delta` for psychic arcs, stun bolts, and fault veins. */
function jaggedStroke(
  g: SpellGeometry,
  start: THREE.Vector3,
  end: THREE.Vector3,
  seed: number,
  thickness: number,
  primary: string,
  accent: string,
  jitterScale = 0.08,
): void {
  const delta = end.clone().sub(start);
  const len = delta.length();
  if (!Number.isFinite(len) || len < 1e-4) return;
  const steps = Math.min(28, Math.max(5, Math.ceil(len * 1.4)));
  const jitter = THREE.MathUtils.clamp(len * jitterScale, 0.08, 0.55);
  let prev = start.clone();
  for (let i = 1; i <= steps; i++) {
    const p = start.clone().addScaledVector(delta, i / steps);
    if (i < steps) {
      p.add(
        new V(
          Math.sin(i * 23.7 + seed * 1.7) * jitter,
          Math.cos(i * 15.1 + seed * 0.9) * jitter * 0.5,
          Math.sin(i * 13.3 - seed * 2.1) * jitter,
        ),
      );
    }
    g.stroke(prev, p, thickness, i % 3 === 0 ? accent : primary);
    prev = p;
  }
}

/** Add a flat branching tectonic fissure crack in local XZ space centered at origin. */
function addFissureBranch(
  dark: SpellGeometry,
  glow: SpellGeometry,
  angle: number,
  length: number,
  seed: number,
  baseWidth: number,
): void {
  const segs = 7;
  let prev = new V(Math.cos(angle) * 0.35, 0.06, Math.sin(angle) * 0.35);
  let curA = angle;
  for (let s = 1; s <= segs; s++) {
    const u = s / segs;
    curA += Math.sin(seed * 3.7 + s * 2.3) * 0.24;
    const dist = 0.35 + u * length;
    const next = new V(Math.cos(curA) * dist, 0.06, Math.sin(curA) * dist);
    const w = baseWidth * (1.1 - 0.65 * u);
    dark.stroke(prev, next, w * 1.55, '#120806');
    glow.stroke(prev, next, w * 0.72, s % 2 === 0 ? '#ff7c24' : '#ffcf54');
    if (s === 3 || s === 5) {
      const forkA = curA + (s % 2 === 0 ? 0.58 : -0.62);
      const forkLen = length * 0.36;
      const mid = next.clone().add(new V(Math.cos(forkA) * forkLen * 0.55, 0, Math.sin(forkA) * forkLen * 0.55));
      const tip = mid
        .clone()
        .add(new V(Math.cos(forkA + 0.25) * forkLen * 0.45, 0, Math.sin(forkA + 0.25) * forkLen * 0.45));
      dark.stroke(next, mid, w * 1.05, '#160a07');
      dark.stroke(mid, tip, w * 0.68, '#160a07');
      glow.stroke(next, mid, w * 0.45, '#ff6818');
      glow.stroke(mid, tip, w * 0.28, '#ffb640');
    }
    prev = next;
  }
}

/** Add a four-pointed radiant starburst spike cluster. */
function addSolarStar(g: SpellGeometry, center: THREE.Vector3, size: number, outer: string, core: string): void {
  g.piece(new THREE.OctahedronGeometry(size).scale(0.24, 2.2, 0.24).translate(center.x, center.y, center.z), outer);
  g.piece(new THREE.OctahedronGeometry(size).scale(2.2, 0.24, 0.24).translate(center.x, center.y, center.z), outer);
  g.piece(new THREE.OctahedronGeometry(size).scale(0.24, 0.24, 2.2).translate(center.x, center.y, center.z), outer);
  g.piece(new THREE.OctahedronGeometry(size * 0.55).translate(center.x, center.y, center.z), core);
}

/**
 * Paint unique multi-layered 3D one-shot VFX for all 12 Wave 2D VIII-circle spells.
 * Strictly NaN-safe and respects `cast.speed` (`1 | 1.5 | 2`, clamped `[0.1, 8]`).
 */
export function paintWave2dSpell(cast: HighCast, paint: Paint): void {
  const { action, from, at, variant } = cast;
  if (!valid(from) || !valid(at)) return;
  const k = THREE.MathUtils.clamp(finite(cast.speed, 1), 0.1, 8);
  const r = THREE.MathUtils.clamp(finite(cast.radius, 3), 0.25, 60);
  const points = cast.targets?.filter(valid) ?? [];
  const targets = points.length > 0 ? points : [at];

  const layer: Paint = (pos, geo, duration, animate, billboard = false) => {
    const safeSeconds = Math.max(0.05, finite(duration, 0.6) / k);
    return paint(
      pos,
      geo,
      safeSeconds,
      (m, t, e) => {
        m.name = `vfx:${action}`;
        if (!billboard) m.rotation.set(0, 0, 0);
        const st = THREE.MathUtils.clamp(finite(t, 0), 0, 1);
        const se = THREE.MathUtils.clamp(finite(e, 0), 0, 1);
        animate(m, st, se);
      },
      billboard,
    );
  };

  const pulse = (p: THREE.Vector3, color: string, size: number, seconds = 0.65, billboard = false) => {
    const sz = THREE.MathUtils.clamp(finite(size, 1), 0.2, 60);
    const geo = new THREE.RingGeometry(0.87, 1, 56);
    if (!billboard) geo.rotateX(-Math.PI / 2);
    layer(
      p,
      geo,
      seconds,
      (m, t, e) => {
        if (!billboard) m.position.y = p.y + 0.08 + t * 0.16;
        m.scale.setScalar(sz * (0.08 + 0.92 * e));
        m.material.color.set(color);
        if (action === 'sunburst' || action === 'holyAura') m.material.opacity = 0.45 * (1 - t * t);
      },
      billboard,
    );
  };

  // Keep the shaft independent of the AoE. At 60 ft even a half-radius additive cylinder
  // would fill the camera. Narrow, front-facing gold under two precessing engraved dials.
  if (action === 'sunburst' || action === 'holyAura') {
    const burst = action === 'sunburst';
    const height = burst ? 12 : 8;
    const shaft = layer(
      at,
      new THREE.CylinderGeometry(0.52, 1.08, height, 16, 1, true).translate(0, height / 2, 0),
      0.94,
      (m, t, e) => {
        m.name = `vfx:${action}:shaft`;
        m.material.color.set('#ffbf3d');
        m.material.opacity = (burst ? 0.36 : 0.26) * (1 - t * t);
        const width = 0.16 + 1.04 * Math.sin(Math.PI * t);
        m.scale.set(width, 0.22 + 0.78 * e, width);
      },
    );
    shaft.side = THREE.FrontSide;
    shaft.toneMapped = true;
    for (const sign of [-1, 1]) {
      const dial = new SpellGeometry();
      const radius = sign > 0 ? 1.54 : 2.13;
      dial.piece(new THREE.TorusGeometry(radius, 0.055, 4, 40), '#ffbd35');
      for (let j = 0; j < 12; j++) {
        const a = (j * TAU) / 12;
        dial.piece(
          new THREE.OctahedronGeometry()
            .scale(j % 3 ? 0.14 : 0.34, 0.086, 0.052)
            .translate(radius, 0, 0)
            .rotateZ(a),
          j % 3 ? '#ffe89a' : '#fff6d8',
        );
        if (j % 3 === 0)
          dial.piece(new THREE.RingGeometry(radius + 0.22, radius + 0.28, 10, 1, a + 0.22, 1.13), '#ff9324');
      }
      layer(at, dial.build(), 1.08, (m, t, e) => {
        m.name = `vfx:${action}:astrolabe:${sign}`;
        m.position.y = at.y + 1 + 1.38 * e + (burst ? t * 0.9 : 0);
        m.rotation.set(Math.PI / 2 + sign * 0.61, sign * 2.35 * t, sign * 3.1 * t, 'YXZ');
        m.scale.setScalar(0.19 + e * (burst ? 1.16 : 0.88));
        m.material.opacity = 0.78 * (1 - t * t);
      }).blending = THREE.NormalBlending;
    }
  }

  // ── 1. Sunburst: layered solar shockwaves and 16 flaring sun-lances ──
  if (action === 'sunburst') {
    const sr = THREE.MathUtils.clamp(r, 4, 24);
    layer(
      at,
      solarCrown(),
      1.1,
      (m, t, e) => {
        m.name = 'vfx:sunburst:corona';
        m.position.y = at.y + 1.82 + 0.87 * e;
        m.rotateZ(-t * 0.91);
        m.scale.setScalar(0.25 + 1.56 * e + 0.1 * Math.sin(t * 21));
        m.material.opacity = 0.93 * (1 - t * t);
      },
      true,
    ).side = THREE.FrontSide;
    // Triple blinding expanding shockwave rings
    pulse(at, '#ffffff', sr * 1.12, 0.64);
    pulse(at, '#ffeb70', sr * 1.0, 0.88);
    pulse(at, '#ff9418', sr * 0.84, 1.05);

    // Soft amber washes preserve silhouettes behind the narrow lances.
    const innerDome = new THREE.SphereGeometry(sr * 0.58, 28, 14, 0, TAU, 0, Math.PI / 2);
    const wash = layer(at, innerDome, 0.72, (m, t, e) => {
      m.material.color.set('#ffd566');
      m.material.opacity = 0.15 * (1 - t * t);
      m.scale.setScalar(0.1 + 1.05 * e);
    });
    wash.side = THREE.FrontSide;
    wash.blending = THREE.NormalBlending;
    const outerDome = new THREE.SphereGeometry(sr, 32, 14, 0, TAU, 0, Math.PI / 2);
    layer(at, outerDome, 0.96, (m, t, e) => {
      m.material.color.set('#ff981e');
      m.material.opacity = 0.12 * (1 - t * t);
      m.scale.set(0.12 + 0.95 * e, 0.14 + 0.72 * e, 0.12 + 0.95 * e);
    }).side = THREE.FrontSide;

    // 16 radiant sunburst lance rays blasting outward + blinding core star
    const flares = new SpellGeometry();
    addSolarStar(flares, new V(0, 1.8, 0), Math.min(0.94, sr * 0.18), '#ffe668', '#fff4af');
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      const elev = 0.4 + (i % 4) * 1.15;
      const tip = polar(a, sr * (i % 2 === 0 ? 1.02 : 0.76), elev);
      flares.stroke(polar(a, 1.2, 1.5), tip, i % 2 === 0 ? 0.14 : 0.08, i % 2 === 0 ? '#fff1aa' : '#ffaa24');
    }
    layer(at, flares.build(), 0.9, (m, t, e) => {
      m.rotation.y = t * 0.72;
      m.scale.setScalar(0.14 + 0.94 * e);
      m.material.opacity = 0.65 * (1 - t * t);
    }).side = THREE.FrontSide;

    // Rising corona halo ring & sizzling blinding target flashes
    const halo = new THREE.TorusGeometry(sr * 0.65, 0.09, 6, 48).rotateX(Math.PI / 2);
    layer(at, halo, 0.98, (m, t, e) => {
      m.position.y = at.y + 0.4 + t * 5.2;
      m.scale.setScalar(0.28 + 0.85 * e);
      m.material.color.set(t < 0.5 ? '#fff8c4' : '#ffae24');
      m.material.opacity = 0.78 * (1 - t * t);
    });
    for (const p of targets.slice(0, 10)) {
      const flash = new SpellGeometry();
      addSolarStar(flash, new V(), 0.65, '#ffe868', '#ffffff');
      layer(
        p,
        flash.build(),
        0.64,
        (m, t, e) => {
          m.rotateZ(t * 3.8);
          m.scale.setScalar((0.35 + 1.0 * e) * (1 - 0.35 * t * t));
          m.material.opacity = 0.59 * (1 - t * t);
        },
        true,
      ).side = THREE.FrontSide;
    }
    return;
  }

  // ── 2. Incendiary Cloud: volcanic billowing soot-smoke mushroom + fiery ember inferno ──
  if (action === 'incendiaryCloud') {
    const cr = THREE.MathUtils.clamp(r, 2.5, 16);
    pulse(at, '#ff5c12', cr * 1.08, 0.94);
    pulse(at, '#ffe268', cr * 0.76, 0.68);

    // Dark billowing soot/ash cloud mass (`NormalBlending`)
    const soot = new SpellGeometry();
    for (let i = 0; i < 28; i++) {
      const d = cr * (0.14 + 0.78 * Math.sqrt((i + 0.5) / 28));
      const p = polar(i * 2.39996, d, 0.65 + (i % 5) * 0.65);
      soot.piece(
        new THREE.IcosahedronGeometry(0.65 + (i % 4) * 0.25, 0).translate(p.x, p.y, p.z),
        i % 3 === 0 ? '#1f1210' : i % 2 ? '#3d1c12' : '#5e2410',
      );
    }
    const sootMat = layer(at, soot.build(), 1.18, (m, t, e) => {
      m.rotation.y = -t * 0.62;
      m.position.y = at.y + t * 1.8;
      m.scale.set(0.24 + 0.86 * e, 0.3 + 0.88 * e, 0.24 + 0.86 * e);
      m.material.opacity = 0.68 * (1 - t * t);
    });
    sootMat.blending = THREE.NormalBlending;

    // Incandescent inner fire billows (`AdditiveBlending`)
    const fire = new SpellGeometry();
    for (let i = 0; i < 24; i++) {
      const d = cr * (0.1 + 0.68 * Math.sqrt((i + 0.5) / 24));
      const p = polar(i * 2.39996 + 0.6, d, 0.45 + (i % 4) * 0.58);
      fire.piece(
        new THREE.IcosahedronGeometry(0.55 + (i % 3) * 0.22, 0).translate(p.x, p.y, p.z),
        i % 3 === 0 ? '#fff29c' : i % 2 ? '#ff6a12' : '#e02808',
      );
    }
    layer(at, fire.build(), 1.04, (m, t, e) => {
      m.rotation.y = t * 1.45;
      m.position.y = at.y + t * 1.3;
      m.scale.setScalar(0.18 + 0.92 * e);
      m.material.opacity = 0.48 * (1 - t * t);
    }).side = THREE.FrontSide;

    // Swirling magma-cinder ribbons & rising ember sparks
    const embers = new SpellGeometry();
    for (let i = 0; i < 36; i++) {
      const a0 = i * 0.72;
      const d = cr * (0.18 + 0.76 * ((i % 9) / 8));
      const y = (i % 8) * 0.48;
      embers.stroke(
        polar(a0, d, y),
        polar(a0 + 0.65, d * 0.9, y + 1.25),
        0.065 + (i % 3) * 0.025,
        i % 3 === 0 ? '#fff6b8' : '#ff6814',
      );
    }
    layer(at, embers.build(), 1.08, (m, t, e) => {
      m.rotation.y = t * 2.9;
      m.position.y = at.y + t * 1.9;
      m.scale.setScalar(0.2 + 0.88 * e);
    });
    return;
  }

  // ── 3. Earthquake: ripping molten-edged tectonic fissures, erupting basalt slabs & seismic shockwaves ──
  if (action === 'earthquake') {
    const er = THREE.MathUtils.clamp(r, 3.5, 22);
    // Double seismic ground shockwaves
    pulse(at, '#ff9838', er * 1.06, 0.96);
    pulse(at, '#d8b27c', er * 0.78, 0.72);

    // Branching dark canyon fissures + glowing amber-crimson magma seams
    const darkCracks = new SpellGeometry();
    const glowSeams = new SpellGeometry();
    for (let i = 0; i < 10; i++) {
      const a = (i * TAU) / 10 + Math.sin(i * 1.7) * 0.14;
      addFissureBranch(darkCracks, glowSeams, a, er * (0.72 + 0.24 * (i % 2)), i * 2.3 + 1.1, 0.16);
    }
    const darkMat = layer(at, darkCracks.build(), 1.18, (m, t, e) => {
      m.position.y = at.y + 0.04;
      m.scale.set(0.18 + 0.86 * e, 1, 0.18 + 0.86 * e);
      m.material.opacity = 0.88 * (1 - t * t * 0.82);
    });
    darkMat.blending = THREE.NormalBlending;

    layer(at, glowSeams.build(), 1.18, (m, t, e) => {
      m.name = 'vfx:earthquake:seams';
      m.renderOrder = 1;
      m.position.y = at.y + 0.06;
      m.scale.set(0.18 + 0.86 * e, 1, 0.18 + 0.86 * e);
      m.material.opacity = 0.85 * (1 - t * t);
    });

    // Erupting jagged basalt slabs & boulders heaving upward
    const slabs = new SpellGeometry();
    for (let i = 0; i < 32; i++) {
      const a = i * 2.39996;
      const d = er * (0.12 + 0.78 * Math.sqrt((i + 0.5) / 32));
      const sx = 0.28 + (i % 3) * 0.18;
      const sy = 0.52 + (i % 4) * 0.28;
      slabs.piece(
        new THREE.DodecahedronGeometry(1, 0)
          .scale(sx, sy, sx * 0.75)
          .rotateZ(((i % 5) - 2) * 0.22)
          .rotateY(a)
          .translate(Math.cos(a) * d, sy * 0.45, Math.sin(a) * d),
        i % 3 === 0 ? '#5a4638' : i % 2 ? '#80644a' : '#3a2e26',
      );
    }
    const slabMat = layer(at, slabs.build(), 1.02, (m, t) => {
      const heave = Math.sin(Math.min(1, t * 1.4) * Math.PI);
      m.position.y = at.y + heave * 0.85;
      m.scale.set(1, 0.2 + 0.95 * heave, 1);
      m.material.opacity = 0.92 * (1 - t * t);
    });
    slabMat.blending = THREE.NormalBlending;

    // Two radial volleys: stagger take-off and landing independently of the heavy slabs.
    for (const beat of [0, 1]) {
      const grit = new SpellGeometry();
      for (let i = 0; i < 24; i++) {
        const p = polar(i * 2.4 + beat, er * (0.16 + 0.3 * beat + (0.35 * (i % 7)) / 6), 0.26 * (i % 5));
        grit.piece(
          new THREE.TetrahedronGeometry(0.11 + 0.06 * (i % 3)).rotateX(i).translate(p.x, p.y, p.z),
          i % 4 ? '#654135' : '#ffb545',
        );
      }
      layer(at, grit.build(), 1.12, (m, t) => {
        const u = THREE.MathUtils.clamp((t - 0.09 - beat * 0.17) * 1.48, 0, 1);
        m.name = `vfx:earthquake:ejecta:${beat}`;
        m.visible = u > 0 && u < 1;
        m.position.y = at.y + 4 * u * (1 - u) * (beat ? 1.3 : 2.1);
        m.scale.set(0.7 + 0.53 * u, 0.3 + Math.sin(Math.PI * u), 0.7 + 0.53 * u);
        m.rotation.y = (beat ? -1 : 1) * 0.15 * u;
        m.material.opacity = 1 - u ** 4;
      }).blending = THREE.NormalBlending;
    }

    // Rolling ochre dust cloud plume (`NormalBlending`)
    const dust = new SpellGeometry();
    for (let i = 0; i < 22; i++) {
      const p = polar(i * 2.39996, er * (0.18 + 0.72 * ((i % 7) / 6)), 0.35 + (i % 3) * 0.35);
      dust.piece(new THREE.IcosahedronGeometry(0.58 + (i % 3) * 0.24, 0).translate(p.x, p.y, p.z), '#9e8262');
    }
    const dustMat = layer(at, dust.build(), 1.12, (m, t, e) => {
      m.position.y = at.y + t * 1.5;
      m.rotation.y = t * 0.4;
      m.scale.setScalar(0.35 + 0.85 * e);
      m.material.opacity = 0.5 * (1 - t * t);
    });
    dustMat.blending = THREE.NormalBlending;
    return;
  }

  // ── 4. Maddening Darkness: devouring pitch-black eclipse dome + shrieking psychic lightning & eyes ──
  if (action === 'maddeningDarkness') {
    const mr = THREE.MathUtils.clamp(r, 4, 26);
    pulse(at, '#9628ff', mr * 1.02, 0.96);
    pulse(at, '#ff34a4', mr * 0.72, 0.72);

    // Pitch-black void hemisphere swallowing the arena (`NormalBlending`)
    const voidDome = new THREE.SphereGeometry(mr * 0.92, 32, 16, 0, TAU, 0, Math.PI / 2);
    const voidMat = layer(at, voidDome, 1.18, (m, t, e) => {
      m.material.color.set('#0a0314');
      m.material.opacity = 0.62 * (1 - t * t);
      m.scale.set(0.14 + 0.9 * e, 0.16 + 0.64 * e, 0.14 + 0.9 * e);
    });
    voidMat.blending = THREE.NormalBlending;

    // Jagged shrieking violet-magenta psychic arcs lacing across the dome
    const arcs = new SpellGeometry();
    for (let i = 0; i < 14; i++) {
      const a0 = (i * TAU) / 14;
      const a1 = a0 + 0.78 + (i % 3) * 0.25;
      jaggedStroke(
        arcs,
        polar(a0, mr * 0.86, 0.35 + (i % 4) * 0.95),
        polar(a1, mr * 0.38, 2.2 + (i % 5) * 1.1),
        i * 3.1,
        0.085,
        i % 2 ? '#c234ff' : '#ff2ca2',
        '#ffe0ff',
        0.11,
      );
    }
    layer(at, arcs.build(), 1.04, (m, t, e) => {
      m.rotation.y = -t * 1.6;
      m.scale.setScalar(0.2 + 0.85 * e);
      m.material.opacity = (0.8 + 0.2 * Math.sin(t * 28)) * (1 - t * t);
    });

    // Flickering eldritch psychic eye-diamond shards spiraling inside
    const eyes = new SpellGeometry();
    for (let i = 0; i < 28; i++) {
      const p = polar(i * 2.39996, mr * (0.18 + 0.68 * Math.sqrt((i + 0.5) / 28)), 0.7 + (i % 5) * 0.95);
      eyes.piece(
        new THREE.OctahedronGeometry(0.24 + (i % 3) * 0.08)
          .scale(1.6, 0.62, 0.5)
          .rotateY(i * 1.7)
          .translate(p.x, p.y, p.z),
        i % 3 === 0 ? '#ff64d8' : '#b24aff',
      );
      eyes.piece(new THREE.OctahedronGeometry(0.12).scale(0.42, 1.35, 0.42).translate(p.x, p.y, p.z), '#ffffff');
    }
    layer(at, eyes.build(), 1.1, (m, t, e) => {
      m.rotation.y = t * 1.15;
      m.position.y = at.y + t * 0.8;
      m.scale.setScalar(0.25 + 0.85 * e);
    });
    return;
  }

  // ── 5. Maze: iconic 3D conjuration labyrinth walls + blueprint grid + dimensional banish rift ──
  if (action === 'maze') {
    const isReturn = variant === 'return';
    const mr = THREE.MathUtils.clamp(r, 1.6, 6);
    const wallH = 2.8;

    // Intricate 3D orthogonal & concentric labyrinth walls slamming upward around the creature
    const walls = new SpellGeometry();
    const outline = new SpellGeometry();
    for (let ring = 0; ring < 3; ring++) {
      const s = mr * (0.36 + ring * 0.3);
      const thick = 0.09;
      const gap = ring % 2 === 0 ? 0.32 * s : -0.32 * s;
      // Four wall segments per concentric ring with staggered corridor openings
      const segs: Array<[THREE.Vector3, THREE.Vector3]> = [
        [new V(-s, 0, -s), new V(gap - 0.16 * s, 0, -s)],
        [new V(gap + 0.16 * s, 0, -s), new V(s, 0, -s)],
        [new V(-s, 0, s), new V(-gap - 0.16 * s, 0, s)],
        [new V(-gap + 0.16 * s, 0, s), new V(s, 0, s)],
        [new V(-s, 0, -s), new V(-s, 0, -gap - 0.16 * s)],
        [new V(-s, 0, -gap + 0.16 * s), new V(-s, 0, s)],
        [new V(s, 0, -s), new V(s, 0, gap - 0.16 * s)],
        [new V(s, 0, gap + 0.16 * s), new V(s, 0, s)],
      ];
      for (const [a, b] of segs) {
        const mid = a.clone().lerp(b, 0.5);
        const len = Math.max(0.12, a.distanceTo(b));
        const horiz = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z);
        walls.piece(
          new THREE.BoxGeometry(horiz ? len : thick, wallH, horiz ? thick : len).translate(mid.x, wallH * 0.5, mid.z),
          ring === 0 ? '#68d8ff' : ring === 1 ? '#5e48d8' : '#ffd268',
        );
        outline.stroke(new V(a.x, wallH, a.z), new V(b.x, wallH, b.z), 0.045, ring === 2 ? '#fff4b8' : '#c0e8ff');
        outline.stroke(new V(a.x, 0.08, a.z), new V(b.x, 0.08, b.z), 0.036, '#7ce4ff');
      }
      // Corner monolith caps
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          outline.stroke(new V(sx * s, 0.08, sz * s), new V(sx * s, wallH, sz * s), 0.042, '#ffe88a');
        }
      }
    }
    const wallMat = layer(at, walls.build(), isReturn ? 0.8 : 1.05, (m, t, e) => {
      const hAnim = isReturn ? 1 - e : Math.sin(Math.min(1, t * 1.45) * Math.PI);
      m.position.y = at.y;
      m.rotation.y = (isReturn ? -1 : 1) * t * 0.45;
      m.scale.set(
        isReturn ? 0.7 + 0.5 * e : 1.08 - 0.16 * e,
        Math.max(0.05, hAnim),
        isReturn ? 0.7 + 0.5 * e : 1.08 - 0.16 * e,
      );
      m.material.opacity = 0.34 * (1 - t * t);
    });
    wallMat.blending = THREE.AdditiveBlending;

    layer(at, outline.build(), isReturn ? 0.84 : 1.1, (m, t, e) => {
      const hAnim = isReturn ? Math.max(0.08, 1 - e) : Math.max(0.08, Math.min(1, e * 1.4));
      m.rotation.y = (isReturn ? -1 : 1) * t * 0.45;
      m.scale.set(isReturn ? 0.72 + 0.48 * e : 1.05 - 0.14 * e, hAnim, isReturn ? 0.72 + 0.48 * e : 1.05 - 0.14 * e);
      m.material.opacity = 0.92 * (1 - t * t);
    });

    // Blueprint rune floor grid
    const grid = new SpellGeometry();
    for (let i = -3; i <= 3; i++) {
      const off = (i / 3) * mr;
      grid.stroke(new V(-mr, 0.06, off), new V(mr, 0.06, off), 0.028, i === 0 ? '#ffe074' : '#64a8ff');
      grid.stroke(new V(off, 0.06, -mr), new V(off, 0.06, mr), 0.028, i === 0 ? '#ffe074' : '#64a8ff');
    }
    layer(at, grid.build(), 0.92, (m, t, e) => {
      m.position.y = at.y + 0.04;
      m.rotation.y = (isReturn ? -1 : 1) * t * 0.28;
      m.scale.setScalar(isReturn ? 0.9 + 0.25 * e : 0.2 + 0.88 * e);
      m.material.opacity = 0.65 * (1 - t * t);
    });

    // Swirling central extradimensional rift diamond pulling target in / ejecting out
    const rift = new SpellGeometry();
    rift.piece(new THREE.OctahedronGeometry(0.55).scale(0.85, 2.2, 0.22), isReturn ? '#ffe878' : '#78e8ff');
    rift.piece(new THREE.TorusGeometry(0.95, 0.045, 5, 24), isReturn ? '#ffffff' : '#b26eff');
    layer(
      at.clone().add(new V(0, 1.2, 0)),
      rift.build(),
      0.86,
      (m, t, e) => {
        m.rotateZ((isReturn ? -1 : 1) * t * 4.8);
        const s = isReturn ? 0.35 + 1.05 * e : 1.25 - 0.95 * e;
        m.scale.setScalar(Math.max(0.08, s));
        m.material.opacity = 0.9 * (1 - t * t);
      },
      true,
    );
    pulse(at, isReturn ? '#ffe272' : '#78b4ff', mr * 1.15, 0.78);
    return;
  }

  // ── 6. Horrid Wilting: parched ochre-bone desiccation cube imploding moisture from targets ──
  if (action === 'horridWilting') {
    const half = THREE.MathUtils.clamp(r * 0.5, 2, 10);
    const h = Math.min(4.8, half * 1.15);

    // 30ft cube wireframe seal outlining the desiccated volume
    const cube = new SpellGeometry();
    for (const y of [0.1, h]) {
      for (const s of [-1, 1]) {
        cube.stroke(new V(-half, y, s * half), new V(half, y, s * half), 0.065, '#c89b4c');
        cube.stroke(new V(s * half, y, -half), new V(s * half, y, half), 0.065, '#c89b4c');
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        cube.stroke(new V(sx * half, 0.1, sz * half), new V(sx * half, h, sz * half), 0.065, '#8c6030');
      }
    }
    const cubeMat = layer(at, cube.build(), 0.96, (m, t, e) => {
      m.scale.set(0.7 + 0.35 * e, 0.25 + 0.75 * e, 0.7 + 0.35 * e);
      m.material.opacity = 0.72 * (1 - t * t);
    });
    cubeMat.blending = THREE.NormalBlending;

    // Parched bone-ash & blood-ochre desiccation cloud (`NormalBlending`)
    const ash = new SpellGeometry();
    for (let i = 0; i < 36; i++) {
      const x = (((i * 0.618) % 1) - 0.5) * half * 1.8;
      const z = (((i * 0.382) % 1) - 0.5) * half * 1.8;
      const y = 0.4 + ((i * 0.53) % 1) * h * 0.85;
      ash.piece(
        new THREE.OctahedronGeometry(0.18 + (i % 3) * 0.08).scale(1.1, 1.8, 0.6).translate(x, y, z),
        i % 3 === 0 ? '#5c3c22' : i % 2 ? '#b88a48' : '#782e1e',
      );
    }
    const ashMat = layer(at, ash.build(), 1.05, (m, t, e) => {
      m.position.y = at.y + t * 1.45;
      m.rotation.y = -t * 0.85;
      // Slight inward siphon before dispersing!
      const s = 1.15 - 0.35 * Math.sin(e * Math.PI);
      m.scale.setScalar(s);
      m.material.opacity = 0.66 * (1 - t * t);
    });
    ashMat.blending = THREE.NormalBlending;

    // Inward-draining withered moisture ribbons rising off every affected creature
    for (const p of targets.slice(0, 8)) {
      const drain = new SpellGeometry();
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        drain.stroke(polar(a, 0.95, 0.25), polar(a + 0.5, 0.16, 2.2), 0.048, i % 2 ? '#d6aa5e' : '#8c341e');
      }
      layer(p, drain.build(), 0.82, (m, t, e) => {
        m.rotation.y = t * 3.1;
        m.position.y = p.y + t * 0.75;
        m.scale.setScalar(Math.max(0.18, 1.1 - 0.72 * e));
        m.material.opacity = 0.84 * (1 - t * t);
      });
    }
    pulse(at, '#b87a3c', half * 1.3, 0.78);
    return;
  }

  // ── 7. Power Word Stun: imperial golden-violet spoken-word shockwave + crushing stasis ring ──
  if (action === 'powerWordStun') {
    const delta = at.clone().sub(from);
    const len = delta.length();
    const align = safeAlign(delta);
    if (align && len > 0.4) {
      const voice = new SpellGeometry();
      for (let i = 0; i < 4; i++) {
        const u = (i + 1) / 5;
        voice.piece(
          new THREE.TorusGeometry(0.28 + u * 0.44, 0.038, 5, 24).rotateX(Math.PI / 2).translate(0, u * len, 0),
          i % 2 ? '#ffe074' : '#c068ff',
        );
      }
      voice.stroke(new V(), new V(0, len, 0), 0.06, '#fff8d4');
      layer(from, voice.build(), 0.52, (m, t) => {
        m.quaternion.copy(align);
        m.scale.set(0.6 + 0.75 * Math.sin(Math.PI * t), Math.min(1, 0.12 + t * 7), 0.6 + 0.75 * Math.sin(Math.PI * t));
        m.material.opacity = 0.92 * (1 - t * t);
      });
    }
    // Crushing overhead command sigil & jagged resonance spikes slamming downward onto target
    const sigil = new SpellGeometry();
    sigil.piece(new THREE.TorusGeometry(1.15, 0.065, 6, 32).rotateX(Math.PI / 2), '#ffe066');
    sigil.piece(new THREE.TorusGeometry(0.75, 0.04, 5, 6).rotateX(Math.PI / 2), '#c464ff');
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      sigil.stroke(polar(a, 1.15, 0), polar(a, 1.65, -0.55), 0.052, i % 2 ? '#fff6c8' : '#b458ff');
    }
    layer(at, sigil.build(), 0.92, (m, t, e) => {
      m.position.y = at.y + 2.2 - 1.5 * e;
      m.rotation.y = t * 3.8;
      m.scale.setScalar(1.3 - 0.35 * e);
    });
    pulse(at, '#ffe272', 2.6, 0.58);
    pulse(at, '#b85eff', 1.9, 0.74, true);
    return;
  }

  // ── 8. Antimagic Field: 10ft (3.0m) implosive null-void dome absorbing arcane glow ──
  if (action === 'antimagicField') {
    const ar = THREE.MathUtils.clamp(r, 2.2, 6);
    // Dark vacuum null hemisphere (`NormalBlending`)
    const dome = new THREE.SphereGeometry(ar, 32, 14, 0, TAU, 0, Math.PI / 2);
    const domeMat = layer(at, dome, 1.05, (m, t, e) => {
      m.material.color.set('#172222');
      m.material.opacity = 0.24 * (1 - t * t);
      m.scale.setScalar(0.18 + 0.86 * e);
    });
    domeMat.blending = THREE.NormalBlending;

    // Counter-rotating suppression meridians & cancelled-rune shards snapping into shell
    const cage = new SpellGeometry();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      cage.piece(new THREE.TorusGeometry(ar, 0.032, 4, 24, Math.PI / 2).rotateY(a), i % 2 ? '#253736' : '#c8d6d3');
    }
    for (const y of [0.25, 0.62]) {
      const rr = ar * Math.sqrt(1 - y * y);
      cage.piece(new THREE.TorusGeometry(rr, 0.035, 5, 36).rotateX(Math.PI / 2).translate(0, ar * y, 0), '#667877');
    }
    layer(at, cage.build(), 0.96, (m, t, e) => {
      m.rotation.y = -t * 1.4;
      m.scale.setScalar(1.22 - 0.22 * e);
      m.material.opacity = 0.85 * (1 - t * t);
    }).blending = THREE.NormalBlending;
    pulse(at, '#7f9891', ar * 1.02, 0.72);
    pulse(at, '#d7e6e2', ar * 0.68, 0.56);
    return;
  }

  // ── 9. Holy Aura: colossal 30ft (9.0m) golden cathedral halo eruption ──
  if (action === 'holyAura') {
    const hr = THREE.MathUtils.clamp(r, 4, 14);
    pulse(at, '#fffce0', hr * 1.06, 0.92);
    pulse(at, '#ffd858', hr * 0.82, 0.74);

    // Towering golden spire above caster + 12 sweeping ground cathedral sun-rays
    const halo = new SpellGeometry();
    for (let i = 0; i < 8; i++)
      halo.piece(
        new THREE.OctahedronGeometry()
          .scale(0.056, 2.7, 0.056)
          .translate(0.96, 2.78, 0)
          .rotateY((i * TAU) / 8),
        '#ffe37a',
      );
    halo.piece(new THREE.TorusGeometry(hr * 0.96, 0.08, 6, 64).rotateX(Math.PI / 2).translate(0, 0.14, 0), '#ffe26a');
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      halo.stroke(polar(a, 0.8, 0.25), polar(a, hr * 0.94, 0.18), 0.068, i % 2 ? '#fffce8' : '#ffd248');
    }
    layer(at, halo.build(), 1.05, (m, t, e) => {
      m.rotation.y = t * 0.48;
      m.scale.set(0.18 + 0.84 * e, 0.4 + 0.65 * e, 0.18 + 0.84 * e);
      m.material.opacity = 0.72 * (1 - t * t);
    }).side = THREE.FrontSide;

    // Overhead radiant angel-crown halo ring
    const crown = new THREE.TorusGeometry(1.15, 0.065, 6, 36).rotateX(Math.PI / 2);
    layer(at, crown, 0.92, (m, t, e) => {
      m.position.y = at.y + 2.3 + Math.sin(t * Math.PI) * 0.4;
      m.scale.setScalar(0.35 + 0.82 * e);
      m.material.color.set('#fff4b0');
    });
    return;
  }

  // ── 10. Mind Blank: opalescent pearl-cyan mirror-ward dome & gyroscope mind shields ──
  if (action === 'mindBlank') {
    for (const p of targets) {
      const shield = new SpellGeometry();
      shield.piece(new THREE.IcosahedronGeometry(1.12, 1), '#b8e8ff');
      for (let i = 0; i < 3; i++) {
        shield.piece(
          new THREE.TorusGeometry(1.26 + i * 0.12, 0.032, 5, 32).rotateX(i * 1.05).rotateY(i * 0.72),
          i === 0 ? '#ffffff' : i === 1 ? '#9ef4ff' : '#e6d4ff',
        );
      }
      layer(p.clone().add(new V(0, 0.25, 0)), shield.build(), 0.94, (m, t, e) => {
        m.rotation.set(t * 1.1, t * 2.2, t * 0.7);
        m.scale.setScalar(0.28 + 0.78 * e);
        m.material.opacity = 0.62 * (1 - t * t);
      });
      pulse(p, '#d8f8ff', 2.0, 0.64);
      pulse(p, '#e8d8ff', 1.35, 0.5, true);
    }
    return;
  }

  // ── 11. Dominate Monster: sovereign crimson-magenta psychic tether & descending tyrant crown ──
  if (action === 'dominateMonster') {
    const delta = at.clone().sub(from);
    if (delta.lengthSq() > 0.25) {
      const tether = new SpellGeometry();
      const segs = 14;
      let prev = new V();
      for (let s = 1; s <= segs; s++) {
        const u = s / segs;
        const pt = delta
          .clone()
          .multiplyScalar(u)
          .add(new V(0, Math.sin(u * Math.PI * 2) * 0.48, 0));
        jaggedStroke(tether, prev, pt, s * 1.7, 0.048, '#e028a8', '#ffb4f0', 0.05);
        prev = pt;
      }
      layer(from, tether.build(), 0.68, (m, t) => {
        m.material.opacity = 0.9 * (1 - t * t);
      });
    }
    const crown = new SpellGeometry();
    crown.piece(new THREE.TorusGeometry(0.68, 0.055, 6, 28).rotateX(Math.PI / 2), '#e828b4');
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      crown.piece(
        new THREE.ConeGeometry(0.11, 0.46, 4).translate(Math.cos(a) * 0.68, 0.24, Math.sin(a) * 0.68),
        i % 2 ? '#ffe074' : '#ff48c8',
      );
    }
    layer(at, crown.build(), 0.96, (m, t, e) => {
      m.position.y = at.y + 1.55 - 0.72 * e;
      m.rotation.y = t * 2.8;
      m.scale.setScalar(1.35 - 0.35 * e);
    });
    pulse(at, '#e028a8', 2.1, 0.66);
    pulse(at, '#ffe088', 1.4, 0.5, true);
    return;
  }

  // ── 12. Befuddlement: shattering chaotic psychic bolt + fractured prism mind-burst ──
  const delta = at.clone().sub(from);
  if (delta.lengthSq() > 0.25) {
    const bolt = new SpellGeometry();
    jaggedStroke(bolt, new V(), delta, 4.7, 0.088, '#c82eff', '#ffe45c', 0.12);
    jaggedStroke(bolt, new V(), delta, 9.3, 0.042, '#ff3498', '#ffffff', 0.14);
    layer(from, bolt.build(), 0.56, (m, t) => {
      m.material.opacity = (0.85 + 0.15 * Math.sin(t * 36)) * (1 - t * t);
    });
  }
  const shards = new SpellGeometry();
  const colors = ['#ff38b4', '#b842ff', '#ffe248', '#44e8ff'];
  for (let i = 0; i < 24; i++) {
    const p = polar(i * 2.39996, 0.35 + (i % 6) * 0.26, ((i % 5) - 2) * 0.36);
    shards.piece(
      new THREE.TetrahedronGeometry(0.14 + (i % 3) * 0.06)
        .rotateX(i * 1.1)
        .rotateZ(i * 0.7)
        .translate(p.x, p.y, p.z),
      colors[i % colors.length] as string,
    );
  }
  for (let i = 0; i < 3; i++) {
    shards.piece(
      new THREE.TorusGeometry(0.7 + i * 0.22, 0.032, 5, 18, Math.PI * 1.3).rotateX(i * 0.9 + 0.4).rotateY(i * 2.1),
      colors[i % colors.length] as string,
    );
  }
  layer(at.clone().add(new V(0, 0.35, 0)), shards.build(), 0.98, (m, t, e) => {
    m.rotation.set(t * 2.4, -t * 3.8, t * 1.9);
    m.scale.setScalar(0.28 + 1.02 * e);
    m.material.opacity = 0.92 * (1 - t * t);
  });
  pulse(at, '#ff34a8', 2.2, 0.62);
  pulse(at, '#ffe252', 1.45, 0.5, true);
}
