import * as THREE from 'three';
import { BESTIARY12_VFX, paintBestiarySpell } from './bestiary12Vfx';
import { divineSmite, type SpellLayer as Paint, raiseStone, steelWind, trueSight } from './signatureSpells';
import { SpellGeometry, TAU } from './spellGeometry';
import { paintWave2cSpell, WAVE2C_SPELLS } from './wave2cSpells';
import { paintWave2dSpell, WAVE2D_SPELLS } from './wave2dSpells';
import { paintWave4aSpell, WAVE4A_SPELLS, type Wave4aPool } from './wave4aSpells';
import { paintWave4bCapstone, WAVE4B_CAPSTONES } from './wave4bCapstones';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);
const polar = (a: number, r: number, y: number) => new V(r * Math.cos(a), y, r * Math.sin(a));
const finite = (n: number | undefined, fallback = 0): number => (n !== undefined && Number.isFinite(n) ? n : fallback);
const valid = (p: THREE.Vector3 | undefined): p is THREE.Vector3 =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && Number.isFinite(p.lengthSq());

export const HIGH_SPELLS = new Set([
  ...BESTIARY12_VFX,
  ...WAVE4B_CAPSTONES,
  ...WAVE4A_SPELLS,
  ...WAVE2D_SPELLS,
  ...WAVE2C_SPELLS,
  // Wave 2B VI-circle spells & repeats
  'chainLightning',
  'disintegrate',
  'sunbeam',
  'sunbeamRay',
  'sunbeamRepeat',
  'repeatSunbeam',
  'heal',
  'harm',
  'circleOfDeath',
  'globeOfInvulnerability',
  'bladeBarrier',
  'wallOfIce',
  'frigidAir',
  'arcaneGate',
  'bonesOfTheEarth',
  'earthRubble',
  'escapePillar',
  'heroesFeast',
  'trueSeeing',
  'massSuggestion',
  'ottoIrresistibleDance',
  'resistDance',
  'eyebite',
  'eyebiteRepeat',
  'repeatEyebite',
  'mentalPrison',
  'breachPrison',
  'fleshToStone',
  'tashaBubblingCauldron',
  'drawCauldron',
  'scatter',
  'conjureFey',
  'feyGuardianStrike',
  'summonFiend',
  // Wave 2B Boss & Defiance actions
  'abyssalFork',
  'barbedTail',
  'infernalFlurry',
  'hurlFlame',
  'radiantLance',
  'twinLances',
  'arcaneBolt',
  'titanSlam',
  'titanBarrage',
  'poisonBreath',
  'legendaryResistance',
  'indomitable',
  'relentlessRage',
  // Wave 2A V-circle spells
  'steelWindStrike',
  'trueStrike',
  'telekinesis',
  'telekineticPull',
  'dominatePerson',
  'holdMonster',
  'abjureFoes',
  'banishingSmite',
  'coneOfCold',
  'wingGust',
  'destructiveWave',
  'flameStrike',
  'dawn',
  'moveDawn',
  'summonDragon',
  'summonCelestial',
  'cloudkill',
  'insectPlague',
  'conjureElemental',
  'synapticStatic',
  'circleOfPower',
  'holyWeapon',
  'greaterRestoration',
  'massCureWounds',
  'bigbysHand',
  'animateObjects',
  'mislead',
  'wallOfStone',
  'wallOfForce',
]);

export interface HighCast {
  action: string;
  from: THREE.Vector3;
  at: THREE.Vector3;
  /** Caster's feet, independent of body height and terrain elevation. */
  ground?: THREE.Vector3;
  targets?: THREE.Vector3[];
  /** Words of Creation measures the gap between footprints, not between chest anchors. */
  targetGap?: number;
  centers?: THREE.Vector3[];
  reducedMotion?: boolean;
  radius?: number;
  speed?: number;
  variant?: string;
  lethal?: boolean;
}

/** Deterministic local-space jagged lightning bolt with sub-forks so replays match live casts. */
function arc(delta: THREE.Vector3, seed: number, thickness: number, primary: string, forkColor: string) {
  const g = new SpellGeometry();
  const len = delta.length();
  const steps = Math.min(48, Math.max(6, Math.ceil(finite(len, 1) * 2.4)));
  const jitterScale = THREE.MathUtils.clamp(len * 0.055, 0.14, 0.36);
  let prev = new V();
  for (let i = 1; i <= steps; i++) {
    const p = delta.clone().multiplyScalar(i / steps);
    if (i < steps) {
      p.add(
        new V(
          Math.sin(i * 37.3 + seed * 1.7),
          Math.cos(i * 13.7 + seed * 0.9),
          Math.sin(i * 4.3 - seed * 1.3),
        ).multiplyScalar(jitterScale),
      );
    }
    g.stroke(prev, p, thickness, i % 3 ? '#e8ffff' : primary);
    if (i % 3 === 1 && i < steps) {
      const fork = p.clone().add(new V(Math.sin(i * 1.9 + seed) * 0.62, 0.34, Math.cos(i * 2.1 - seed) * 0.68));
      g.stroke(p, fork, thickness * 0.52, forkColor);
      const ember = fork.clone().addScaledVector(delta, 0.045).addScaledVector(UP, -0.26);
      g.stroke(fork, ember, thickness * 0.31, '#88faff');
      const split = ember.clone().addScaledVector(delta, 0.043);
      g.stroke(ember, split, thickness * 0.21, primary);
      g.stroke(ember, split.clone().addScaledVector(UP, -0.37), thickness * 0.16, '#837eff');
    }
    prev = p;
  }
  return g.build();
}

function safeAlign(delta: THREE.Vector3): THREE.Quaternion | null {
  const len = delta.length();
  if (!Number.isFinite(len) || len < 1e-5) return null;
  const dir = delta.clone().divideScalar(len);
  if (!valid(dir)) return null;
  return new THREE.Quaternion().setFromUnitVectors(UP, dir);
}

const DEFAULT_FIEND_PALETTE: [string, string, string] = ['#ff7818', '#ffcc44', '#fff0a4'];
const FIEND_PALETTES: Readonly<Record<string, [string, string, string]>> = {
  demon: ['#ff2418', '#ff6c1a', '#ffd478'],
  devil: DEFAULT_FIEND_PALETTE,
  yugoloth: ['#7ee82e', '#9c4cff', '#d8ff98'],
};

const ZONE_PALETTES: Readonly<Record<string, [string, string]>> = {
  frigidAir: ['#a4ecff', '#e8fbff'],
  earthRubble: ['#a48a70', '#6d5e50'],
  escapePillar: ['#e8b66c', '#fff0c4'],
  conjureElemental: ['#fe7732', '#ffdc70'],
  summonDragon: ['#56ecff', '#c8fbff'],
  summonCelestial: ['#ffea77', '#ffffff'],
  conjureFey: ['#e188ff', '#8cffd8'],
  feyGuardianStrike: ['#85ffda', '#e688ff'],
  scatter: ['#55caff', '#c488ff'],
  mislead: ['#a77eff', '#f0c8ff'],
  bigbysHand: ['#92a4ff', '#d8e8ff'],
  animateObjects: ['#e7ba77', '#fff2be'],
};

/**
 * Paint unique multi-layered 3D one-shot VFX for Wave 2A/2B spells and CR11–12 boss actions.
 * Strictly NaN-safe and respects `cast.speed` (`1 | 1.5 | 2`, clamped `[0.1, 8]`).
 */
export function paintHighSpell(cast: HighCast, paint: Paint, pool?: Wave4aPool): void {
  const { action, from, at, variant } = cast;
  if (!valid(from) || !valid(at)) return;
  // Older casts lack the timed layers' reduced-motion path. Show their contact pose
  // as a fading cue, preserving geometry ownership and the original scaled lifetime.
  if (cast.reducedMotion && !WAVE4A_SPELLS.has(action) && !WAVE4B_CAPSTONES.has(action)) {
    const add = paint;
    paint = (pos, geo, seconds, pose, billboard) =>
      add(
        pos,
        geo,
        seconds,
        (mesh, t) => {
          mesh.material.opacity = 1;
          pose(mesh, 0.38, 1 - 0.62 ** 3);
          mesh.material.opacity *= 0.58 * (1 - t * t);
        },
        billboard,
      );
  }
  if (BESTIARY12_VFX.has(action)) {
    paintBestiarySpell(cast, paint);
    return;
  }
  if (WAVE4B_CAPSTONES.has(action)) {
    paintWave4bCapstone(cast, paint, pool);
    return;
  }
  if (WAVE4A_SPELLS.has(action)) {
    paintWave4aSpell(cast, paint, pool);
    return;
  }
  if (WAVE2D_SPELLS.has(action)) {
    paintWave2dSpell(cast, paint);
    return;
  }
  if (WAVE2C_SPELLS.has(action)) {
    paintWave2cSpell(cast, paint);
    return;
  }
  const k = THREE.MathUtils.clamp(finite(cast.speed, 1), 0.1, 8);
  const r = THREE.MathUtils.clamp(finite(cast.radius, 2), 0.25, 60);
  const points = cast.targets?.filter(valid) ?? [];
  const targets = points.length > 0 ? points : [at];

  const layer: Paint = (pos, geo, duration, animate, billboard = false) => {
    const safeSeconds = Math.max(0.05, finite(duration, 0.5) / k);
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

  const pulse = (p: THREE.Vector3, color: string, size: number, seconds = 0.6, billboard = false) => {
    const sz = THREE.MathUtils.clamp(finite(size, 1), 0.2, 60);
    const geo = new THREE.RingGeometry(0.9, 1, 48);
    if (!billboard) geo.rotateX(-Math.PI / 2);
    layer(
      p,
      geo,
      seconds,
      (m, t, e) => {
        if (!billboard) m.position.y = p.y + 0.08 + t * 0.18;
        m.scale.setScalar(sz * (0.08 + 0.92 * e));
        m.material.color.set(color);
      },
      billboard,
    );
  };

  if (action === 'steelWindStrike') {
    steelWind(from, targets.slice(0, 5), layer);
    return;
  }
  if (action === 'trueStrike') {
    layer(
      at,
      trueSight(),
      0.46,
      (m, t, e) => {
        m.scale.setScalar(1.7 - 0.92 * e);
        m.rotateZ((1 - e) * 0.82);
        m.material.opacity = 0.88 * (1 - t * t);
      },
      true,
    );
    const blade = new SpellGeometry();
    blade.piece(new THREE.OctahedronGeometry().scale(1.64, 0.09, 0.035).rotateZ(-0.74), '#fff3ae');
    layer(
      at,
      blade.build(),
      0.55,
      (m, t) => {
        m.visible = t > 0.3;
        m.scale.x = THREE.MathUtils.clamp((t - 0.3) * 6, 0.02, 1);
        m.material.opacity = 0.93 * (1 - t * t);
      },
      true,
    ).side = THREE.FrontSide;
    return;
  }
  // Keep the dedicated smite() presenter route (feet, flash and shake) outside HIGH_SPELLS.
  if (action === 'divineSmite') {
    divineSmite(at, layer);
    return;
  }

  // ── Chain Lightning: branching arcs (caster -> primary, primary -> secondaries) ──
  if (action === 'chainLightning') {
    const primary = targets[0] ?? at;
    for (const [i, p] of targets.slice(0, 4).entries()) {
      const base = i === 0 ? from : primary;
      const d = p.clone().sub(base);
      const delay = i === 0 ? 0 : 0.16 + (i - 1) * 0.066;
      if (d.lengthSq() > 1e-8 && valid(d))
        for (let j = 0; j < 2; j++) {
          const boltGeo = arc(d, i * 7 + j * 3, j ? 0.038 : 0.085, i === 0 ? '#72e6ff' : '#8fd0ff', '#4ea8ff');
          layer(base, boltGeo, 0.62, (m, t) => {
            m.name = `vfx:chainLightning:${i ? 'fork' : 'trunk'}:${i}:${j}`;
            const u = t - delay - j * 0.085;
            m.visible = u >= 0;
            const progress = THREE.MathUtils.clamp(u * 8, 0, 1);
            boltGeo.setDrawRange(0, 24 * Math.ceil(((boltGeo.index?.count ?? 0) / 24) * progress));
            m.material.opacity = (1 - t * t) * (j ? 0.66 : 0.96) * (0.78 + 0.22 * Math.cos(u * 49));
          }).side = THREE.FrontSide;
        }
      // Do not announce a secondary hit until its fork actually lands.
      const spark = new SpellGeometry();
      spark.piece(new THREE.RingGeometry(0.88, 1, 24), '#67caff');
      for (let j = 0; j < 6; j++)
        spark.piece(
          new THREE.OctahedronGeometry()
            .scale(0.43, 0.075, 0.04)
            .translate(0.77, 0, 0)
            .rotateZ((j * TAU) / 6),
          '#bfffff',
        );
      layer(
        p,
        spark.build(),
        0.62,
        (m, t) => {
          const u = THREE.MathUtils.clamp((t - delay - 0.12) * 2, 0, 1);
          m.name = `vfx:chainLightning:contact:${i}`;
          m.visible = u > 0 && u < 1;
          m.rotateZ(u * 0.8);
          m.scale.setScalar(0.19 + Math.sqrt(u) * (i ? 1.06 : 1.55));
          m.material.opacity = 0.85 * (1 - u);
        },
        true,
      );
    }
    return;
  }

  // ── Disintegrate (emerald hyper-beam + ash dust) & Sunbeam (golden solar lance) ──
  if (action === 'disintegrate' || action.toLowerCase().includes('sunbeam')) {
    const green = action === 'disintegrate';
    const delta = at.clone().sub(from);
    const len = delta.length();
    const tint = green ? '#2eff62' : '#ffaa18';
    const coreColor = green ? '#d4ffbf' : '#fffde0';
    const align = safeAlign(delta);
    if (align && len > 1e-5) {
      // Muzzle flare starburst at caster hand
      const muzzle = new SpellGeometry();
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        muzzle.stroke(
          new V(),
          new V(Math.cos(a) * (green ? 0.48 : 0.85), Math.sin(a) * (green ? 0.48 : 0.85), 0),
          green ? 0.03 : 0.055,
          i % 2 ? tint : coreColor,
        );
      }
      layer(
        from,
        muzzle.build(),
        green ? 0.46 : 0.72,
        (m, t, e) => {
          m.rotateZ(t * (green ? 6 : 2.2));
          m.scale.setScalar((0.35 + 1.05 * e) * (1 - 0.5 * t * t));
        },
        true,
      );

      for (const i of [0, 1, 2]) {
        const width = (green ? 0.062 : 0.21) * (1 + i * 1.6);
        const g = new SpellGeometry();
        g.piece(
          new THREE.CylinderGeometry(width * 0.92, width * 1.06, len, 12, 1, true).translate(0, len * 0.5, 0),
          i === 0 ? coreColor : tint,
        );
        if (i === 1) {
          const step = Math.max(len / 22, green ? 1.15 : 1.45);
          for (let y = 0.4; y < len; y += step) {
            g.piece(
              new THREE.TorusGeometry(width * 1.55, green ? 0.028 : 0.042, 4, 16)
                .rotateX(Math.PI / 2)
                .translate(0, y, 0),
              green ? '#ffc334' : tint,
            );
          }
          // Twin helical energy ribbons twisting around the beam
          for (const strand of [0, 1]) {
            const segs = Math.min(28, Math.max(8, Math.ceil(len * 1.6)));
            let prev = polar(strand * Math.PI, width * 1.45, 0);
            for (let s = 1; s <= segs; s++) {
              const u = s / segs;
              const p = polar(strand * Math.PI + u * TAU * (green ? 3 : 1.8), width * 1.45, u * len);
              g.stroke(prev, p, green ? 0.038 : 0.04, strand === 0 ? coreColor : green ? '#ffbd22' : tint);
              prev = p;
            }
          }
        }
        layer(from, g.build(), green ? 0.54 : 0.84, (m, t) => {
          m.quaternion.copy(align);
          const w = 0.1 + 0.9 * Math.sin(Math.PI * t) ** 0.42;
          m.scale.set(w, Math.min(1, 0.02 + t * 11), w);
          if (green) m.rotateY(t * 6.2);
          m.material.opacity *= i === 0 ? 1 : i === 1 ? 0.48 : 0.18;
        });
      }
      if (!green) {
        // Scorching radiant ground wake along the 60x5 ft sunbeam line
        const wake = new THREE.PlaneGeometry(1.45, len).rotateX(-Math.PI / 2).translate(0, 0, len * 0.5);
        const yaw = Math.atan2(delta.x, delta.z);
        layer(from, wake, 0.86, (m, t) => {
          m.position.y = from.y + 0.06;
          m.rotation.set(0, yaw, 0);
          m.material.color.set('#ffd45a');
          m.material.opacity = 0.36 * (1 - t * t);
        });
      }
    }
    const dust = new SpellGeometry();
    for (let i = 0; i < 60; i++) {
      const p = polar(i * 2.39996, 0.14 + (i % 7) * 0.17, (i % 11) * 0.19 - 0.85);
      const col = green && cast.lethal && i % 2 === 0 ? '#504a52' : green && i % 3 === 0 ? '#ccffbe' : tint;
      dust.piece(new THREE.BoxGeometry(0.068, green ? 0.068 : 0.38, 0.072).rotateZ(i).translate(p.x, p.y, p.z), col);
    }
    const sparks = layer(at, dust.build(), 0.9, (m, t, e) => {
      m.position.y = at.y + t * (green ? 1.55 : 0.45);
      m.scale.setScalar(0.08 + e * 1.45);
      m.rotation.y = t * (green ? 1.8 : 1.1);
    });
    if (green) {
      const ash = new SpellGeometry();
      for (let i = 0; i < 48; i++) {
        const p = polar(i * 2.4, 0.32 + (i % 6) * 0.13, (i % 11) * 0.18 - 0.91);
        ash.shard(p.x, p.y, p.z, 0.043, 0.09, '#241832', i % 3 ? '#59ffb8' : '#ffc632', i);
      }
      layer(at, ash.build(), 1.08, (m, t) => {
        m.name = 'vfx:disintegrate:ash';
        m.position.y = at.y + 2.55 * t * t;
        m.scale.setScalar(0.16 + 1.24 * t);
        m.rotation.y = -3.6 * t;
        m.material.opacity = Math.sin(t * Math.PI);
      }).blending = THREE.NormalBlending;
      if (cast.lethal) sparks.blending = THREE.NormalBlending;
    }
    pulse(at, green ? '#58ff7e' : '#ffe066', green ? 1.7 : 2.1, 0.52);
    return;
  }

  // ── Arcane Gate: twin linked cyan-violet vortex portals ──
  if (action === 'arcaneGate') {
    const near = points.length >= 2 ? points[0] : from;
    const far = points.length >= 2 ? points[1] : at;
    for (const [idx, portalPt] of [near, far].entries()) {
      if (!valid(portalPt)) continue;
      pulse(portalPt, idx === 0 ? '#56ecff' : '#c07cff', Math.max(1.8, r), 0.72);
      const other = idx === 0 ? far : near;
      const yaw =
        valid(other) && other.distanceToSquared(portalPt) > 1e-4
          ? Math.atan2(other.x - portalPt.x, other.z - portalPt.z)
          : 0;
      const g = new SpellGeometry();
      for (let i = 0; i < 18; i++) {
        const a = (i * TAU) / 18;
        g.piece(new THREE.TorusGeometry(1.1, 0.05, 5, 8, 0.3).rotateZ(a), i % 2 ? '#6dfeff' : '#b38dff');
        g.piece(new THREE.OctahedronGeometry(0.08).scale(1.6, 0.6, 0.6).translate(0.9, 0, 0).rotateZ(a), '#d4fbff');
      }
      layer(portalPt, g.build(), 0.88, (m, t, e) => {
        m.position.y = portalPt.y + 1.15;
        m.rotation.set(0, yaw, (idx === 0 ? 1 : -1) * t * 4.2);
        m.scale.setScalar(0.2 + 0.95 * e);
      });
    }
    return;
  }

  // ── Bones of the Earth: basalt pillar bursts at every target point ──
  if (action === 'bonesOfTheEarth') {
    for (const p of targets.slice(0, 10)) {
      pulse(p, '#ffb444', 1.35, 0.62);
      const g = new SpellGeometry();
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        g.piece(
          new THREE.CylinderGeometry(0.18, 0.28, 1.4 + (i % 3) * 0.4, 5).translate(
            Math.cos(a) * 0.55,
            0.7,
            Math.sin(a) * 0.55,
          ),
          i % 2 ? '#8c694c' : '#be9262',
        );
      }
      g.piece(new THREE.CylinderGeometry(0.66, 0.76, 2.2, 7).translate(0, 1.1, 0), '#7a5e44');
      layer(p, g.build(), 0.78, (m, t, e) => {
        m.position.y = p.y;
        m.scale.set(0.8 + 0.3 * e, 0.12 + 1.2 * e - 0.25 * t * t, 0.8 + 0.3 * e);
      });
    }
    return;
  }

  // ── Blade Barrier: whirling steel-gold razor curtain flash (line or ring) ──
  if (action === 'bladeBarrier') {
    const p0 = points[0];
    const p1 = points[1];
    const isRing = variant === 'ring' || !p0 || !p1;
    const anchor = !isRing && p0 && p1 ? p0.clone().lerp(p1, 0.5) : at;
    const g = new SpellGeometry();
    if (!isRing && p0 && p1) {
      const delta = p1.clone().sub(p0);
      const len = THREE.MathUtils.clamp(delta.length(), 1, 40);
      const yaw = Math.atan2(delta.x, delta.z);
      const count = Math.min(24, Math.max(6, Math.ceil(len * 1.4)));
      for (let i = 0; i < count; i++) {
        const z = ((i + 0.5) / count - 0.5) * len;
        g.piece(
          new THREE.OctahedronGeometry(0.55).scale(0.14, 1.5, 0.28).translate(0, 1.35, z),
          i % 2 ? '#ffe08a' : '#b8e8ff',
        );
      }
      layer(anchor, g.build(), 0.72, (m, t, e) => {
        m.rotation.set(0, yaw, 0);
        m.scale.set(1, 0.2 + 1.0 * e, 0.3 + 0.7 * (1 - t * 0.3));
      });
    } else {
      const ringR = THREE.MathUtils.clamp(r, 1.5, 12);
      const count = 20;
      for (let i = 0; i < count; i++) {
        const ang = (i * TAU) / count;
        g.piece(
          new THREE.OctahedronGeometry(0.52)
            .scale(0.14, 1.5, 0.28)
            .rotateY(-ang)
            .translate(Math.cos(ang) * ringR, 1.35, Math.sin(ang) * ringR),
          i % 2 ? '#ffe08a' : '#b8e8ff',
        );
      }
      layer(anchor, g.build(), 0.78, (m, t, e) => {
        m.rotation.y = t * 2.8;
        m.scale.set(0.75 + 0.25 * e, 0.25 + 0.9 * e, 0.75 + 0.25 * e);
      });
      pulse(anchor, '#ffd978', ringR, 0.65);
    }
    return;
  }

  // ── Wall of Ice: crystalline glacier eruption flash (line or ring) ──
  if (action === 'wallOfIce') {
    const p0 = points[0];
    const p1 = points[1];
    const isRing = variant === 'ring' || !p0 || !p1;
    const anchor = !isRing && p0 && p1 ? p0.clone().lerp(p1, 0.5) : at;
    const g = new SpellGeometry();
    if (!isRing && p0 && p1) {
      const delta = p1.clone().sub(p0);
      const len = THREE.MathUtils.clamp(delta.length(), 1, 40);
      const yaw = Math.atan2(delta.x, delta.z);
      const count = Math.min(22, Math.max(6, Math.ceil(len * 1.4)));
      for (let i = 0; i < count; i++) {
        const z = ((i + 0.5) / count - 0.5) * len;
        const h = 2.0 + 0.85 * Math.sin(i * 2.3);
        g.piece(new THREE.ConeGeometry(0.32, h, 5).translate(0, h * 0.48, z), i % 3 === 0 ? '#ebffff' : '#64ccff');
      }
      layer(anchor, g.build(), 0.74, (m, t, e) => {
        m.rotation.set(0, yaw, 0);
        m.scale.set(1, 0.14 + 1.08 * e - 0.2 * t * t, 1);
      });
    } else {
      const ringR = THREE.MathUtils.clamp(r, 1.5, 10);
      for (let i = 0; i < 18; i++) {
        const ang = (i * TAU) / 18;
        const h = 2.0 + 0.7 * Math.cos(i * 1.9);
        g.piece(
          new THREE.ConeGeometry(0.34, h, 5).translate(Math.cos(ang) * ringR, h * 0.48, Math.sin(ang) * ringR),
          i % 2 ? '#ebffff' : '#64ccff',
        );
      }
      layer(anchor, g.build(), 0.76, (m, t, e) => {
        m.scale.set(1, 0.15 + 1.08 * e - 0.2 * t * t, 1);
      });
      pulse(anchor, '#9cecff', ringR, 0.62);
    }
    return;
  }

  // ── Cone of Cold & Poison Breath ──
  if (action === 'coneOfCold' || action === 'poisonBreath') {
    const ice = action === 'coneOfCold';
    const axis = at.clone().sub(from).setY(0);
    if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
    const align = safeAlign(axis) ?? new THREE.Quaternion();
    const g = new SpellGeometry();
    for (let i = 1; i <= 110; i++) {
      const u = Math.sqrt(i / 110);
      const p = polar(i * 2.39996, r * u * 0.47 * (((i * 17) % 23) / 23), r * u);
      g.piece(
        (ice
          ? new THREE.OctahedronGeometry(0.12).scale(1, 2.7, 1)
          : new THREE.IcosahedronGeometry(0.16 + u * 0.44)
        ).translate(p.x, p.y, p.z),
        ice ? (i % 2 ? '#55cfff' : '#ebffff') : i % 2 ? '#94dd31' : '#408537',
      );
    }
    for (let i = 0; i < 2; i++) {
      const mat = layer(
        from,
        i ? g.build() : new THREE.ConeGeometry(r * 0.5, r, 24, 1, true).rotateZ(Math.PI).translate(0, r * 0.5, 0),
        0.82,
        (m, t, e) => {
          m.quaternion.copy(align);
          m.scale.setScalar(0.03 + 0.97 * e);
          m.material.opacity *= (i ? (ice ? 0.97 : 0.46) : 0.22) * (1 - t * 0.4);
          if (!i) m.material.color.set(ice ? '#7cdfff' : '#7fc73d');
        },
      );
      if (!ice) mat.blending = THREE.NormalBlending;
    }
    if (ice) {
      const front = new SpellGeometry();
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        const point = (x: number, y: number) =>
          new V(x * Math.cos(a) - y * Math.sin(a), 0, x * Math.sin(a) + y * Math.cos(a));
        front.stroke(new V(), point(r * 0.48, 0), 0.065, '#9deaff');
        for (const s of [-1, 1]) front.stroke(point(r * 0.31, 0), point(r * 0.39, r * s * 0.09), 0.055, '#edfaff');
      }
      layer(from, front.build(), 0.74, (m, t, e) => {
        m.name = 'vfx:coneOfCold:snowflake';
        m.quaternion.copy(align);
        m.rotateY(t * 0.93);
        m.position.copy(from).addScaledVector(axis, (r * (0.01 + 0.95 * e)) / axis.length());
        m.scale.setScalar(0.06 + e);
        m.material.opacity = 0.75 * (1 - t * t);
      }).side = THREE.FrontSide;
    }
    return;
  }

  // ── Flame Strike / Dawn / Move Dawn ──
  if (action === 'flameStrike' || action === 'dawn' || action === 'moveDawn') {
    const g = new SpellGeometry();
    for (let i = 0; i < 28; i++) {
      const p = polar(i * 2.4, r * (0.22 + 0.75 * ((i % 9) / 8)), 0);
      g.stroke(p, p.clone().addScaledVector(UP, 5 + (i % 6)), 0.04 + (i % 4) * 0.03, i % 3 ? '#ff8b18' : '#fffac9');
    }
    layer(at, g.build(), 0.78, (m, t) => {
      m.position.y = at.y + Math.max(0, 5 - 30 * t);
      m.rotation.y = t * 1.5;
    });
    pulse(at, '#ffb326', r, 0.72);
    return;
  }

  // ── Circle of Death & Grand Radial Area Spells ──
  if (['circleOfDeath', 'wingGust', 'destructiveWave', 'synapticStatic', 'circleOfPower'].includes(action)) {
    const death = action === 'circleOfDeath';
    const wind = action === 'wingGust';
    const tint = death
      ? '#8a34e0'
      : wind
        ? '#cdedff'
        : action === 'synapticStatic'
          ? '#ff91ef'
          : variant === 'necrotic'
            ? '#a95bff'
            : '#ffce4d';
    const g = new SpellGeometry();
    for (let i = 0; i < 48; i++) {
      const p = polar((i * TAU) / 48, r, 0.15);
      g.stroke(
        p,
        polar(
          ((i + (wind ? 5 : 1)) * TAU) / 48,
          r * (wind ? 0.62 : 0.88),
          death ? 2.2 + (i % 4) * 0.45 : wind ? 1.6 : 0.6,
        ),
        death ? 0.09 : 0.075,
        i % 3 === 0 && death ? '#26083a' : tint,
      );
    }
    layer(at, g.build(), death ? 0.96 : 0.85, (m, t, e) => {
      m.rotation.y = (wind ? 3 : 0.75) * t;
      m.scale.setScalar(0.02 + 0.98 * e);
    });
    if (death) {
      const dome = layer(at, new THREE.SphereGeometry(r, 32, 14, 0, TAU, 0, Math.PI / 2), 1.0, (m, t, e) => {
        m.material.color.set('#1a082b');
        m.material.opacity = 0.56 * (1 - t * t);
        m.scale.set(0.02 + e, 0.05 + 0.28 * Math.sin(t * Math.PI), 0.02 + e);
      });
      dome.blending = THREE.NormalBlending;
    }
    if (action === 'synapticStatic' || action === 'destructiveWave') {
      const staticField = action === 'synapticStatic';
      const shock = new SpellGeometry();
      for (let i = 0; i < 16; i++) {
        const a = (i * TAU) / 16;
        if (staticField) {
          let prev = polar(a, r * 0.13, 0);
          for (let j = 1; j <= 6; j++) {
            const p = polar(a + 0.11 * Math.sin(i + j * 4), (r * j) / 6, Math.sin(j * 3.9 + i) * 0.55);
            shock.stroke(prev, p, 0.043, j % 2 ? '#bd5cff' : '#ffb8ed');
            prev = p;
          }
        } else {
          shock.piece(
            new THREE.OctahedronGeometry()
              .scale(0.18, i % 2 ? 0.86 : 1.45, 0.13)
              .rotateZ(-0.44)
              .translate(r * 0.78, 0.6, 0)
              .rotateY(a),
            i % 2 ? tint : '#c6ecff',
          );
        }
      }
      layer(at, shock.build(), 0.76, (m, t, e) => {
        m.name = `vfx:${action}:${staticField ? 'synapses' : 'lances'}`;
        const s = staticField ? 1.05 - 0.8 * t * t : 0.06 + e;
        m.scale.set(s, 0.12 + Math.sin(t * Math.PI), s);
        m.rotation.y = staticField ? -t * 1.6 : t * 0.35;
        m.material.opacity = (1 - t * t) * (staticField ? 0.66 + 0.24 * Math.cos(t * 38) : 0.85);
      }).side = THREE.FrontSide;
    }
    pulse(at, tint, r, 0.85);
    return;
  }

  // ── Summon Fiend (Demon / Devil / Yugoloth hellfire pentagram + flame column) ──
  if (action === 'summonFiend') {
    const [c0, c1, c2] = FIEND_PALETTES[variant ?? ''] ?? DEFAULT_FIEND_PALETTE;
    for (const p of targets) {
      const sigil = new SpellGeometry();
      sigil.piece(new THREE.RingGeometry(1.5, 1.72, 36).rotateX(-Math.PI / 2).translate(0, 0.08, 0), c0);
      for (let i = 0; i < 5; i++) {
        const a = polar((i * TAU) / 5, 1.55, 0.1);
        const b = polar((((i + 2) % 5) * TAU) / 5, 1.55, 0.1);
        sigil.stroke(a, b, 0.05, c1);
      }
      layer(p, sigil.build(), 0.86, (m, t, e) => {
        m.rotation.y = -t * 2.1;
        m.scale.setScalar(0.25 + 0.85 * e);
      });
      const col = new THREE.CylinderGeometry(0.95, 1.35, 3.8, 12, 1, true).translate(0, 1.9, 0);
      layer(p, col, 0.72, (m, t, e) => {
        m.material.color.set(c2);
        m.material.opacity = 0.5 * (1 - t * t);
        m.scale.set(0.4 + 0.65 * e, 0.18 + 1.0 * e - 0.35 * t, 0.4 + 0.65 * e);
      });
      pulse(p, c0, 2.2, 0.58);
    }
    return;
  }

  // ── Boss weapon slashes & defiant pulses ──
  if (
    ['abyssalFork', 'barbedTail', 'infernalFlurry', 'radiantLance', 'twinLances', 'arcaneBolt', 'hurlFlame'].includes(
      action,
    )
  ) {
    const radiant = action === 'radiantLance' || action === 'twinLances';
    const arcane = action === 'arcaneBolt';
    const fire = action === 'hurlFlame';
    const tint = radiant ? '#ffe074' : arcane ? '#b46eff' : fire ? '#ff6a18' : '#ff3020';
    const accent = radiant ? '#ffffff' : arcane ? '#e8ccff' : '#ffcf68';
    const align = safeAlign(at.clone().sub(from));
    if (align && from.distanceToSquared(at) > 0.04) {
      const len = THREE.MathUtils.clamp(from.distanceTo(at), 0.5, 40);
      const beam = new SpellGeometry();
      beam.stroke(new V(), new V(0, len, 0), radiant ? 0.08 : 0.055, accent);
      beam.stroke(new V(), new V(0, len, 0), radiant ? 0.16 : 0.11, tint);
      layer(from, beam.build(), radiant ? 0.42 : 0.34, (m, t) => {
        m.quaternion.copy(align);
        m.material.opacity = 1 - t * t;
      });
    }
    pulse(at, tint, radiant ? 1.5 : 1.25, 0.38, true);
    return;
  }

  if (['titanSlam', 'titanBarrage', 'legendaryResistance', 'indomitable', 'relentlessRage'].includes(action)) {
    const slam = action === 'titanSlam' || action === 'titanBarrage';
    const tint = slam
      ? '#c89b62'
      : action === 'legendaryResistance'
        ? '#ffd868'
        : action === 'indomitable'
          ? '#ffb444'
          : '#ff2838';
    pulse(at, tint, slam ? Math.max(2.2, r) : 2.0, 0.55);
    pulse(at, '#ffffff', slam ? 1.3 : 1.5, 0.38, !slam);
    const crown = new SpellGeometry();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      crown.piece(
        new THREE.OctahedronGeometry(0.14)
          .scale(0.8, slam ? 1.2 : 2.0, 0.8)
          .translate(Math.cos(a) * 1.15, slam ? 0.25 : 0.9, Math.sin(a) * 1.15),
        i % 2 ? tint : '#fff6d4',
      );
    }
    layer(at, crown.build(), 0.62, (m, t, e) => {
      m.rotation.y = t * (slam ? 1.2 : 3.4);
      m.scale.setScalar(0.35 + 1.05 * e);
    });
    return;
  }

  // Reveal the actual span, not a radial burst at both ends of a wall.
  if (action === 'wallOfStone' || action === 'wallOfForce') {
    const stone = action === 'wallOfStone';
    const end = points.at(-1);
    const delta = end?.clone().sub(at).setY(0) ?? new V();
    const span = delta.length();
    if (span < 0.1 || !Number.isFinite(span)) delta.set(Math.min(6, r), 0, 0);
    else delta.setLength(Math.min(60, span));
    if (stone) {
      raiseStone(at, delta, layer);
      return;
    }
    const panels = Math.ceil(delta.length() / 1.5);
    const g = new SpellGeometry();
    for (let i = 0; i < panels; i++) {
      const a = delta.clone().multiplyScalar(i / panels),
        b = delta.clone().multiplyScalar((i + 1) / panels);
      const topA = a.clone().addScaledVector(UP, 2.6);
      const topB = b.clone().addScaledVector(UP, 2.6);
      g.stroke(a, topA, 0.045, '#9aeaff');
      g.stroke(a, topB, 0.03, '#548cff');
      g.stroke(topA, topB, 0.05, '#a2ffff');
    }
    g.stroke(delta, delta.clone().addScaledVector(UP, 2.6), 0.045, '#9aeaff');
    layer(at, g.build(), 0.68, (m, _, e) => {
      m.scale.y = 0.04 + 0.96 * e;
    });
    return;
  }
  if (action === 'globeOfInvulnerability') {
    const g = new SpellGeometry();
    for (let i = 0; i < 6; i++)
      g.piece(
        new THREE.TorusGeometry(r, 0.038, 4, 32, Math.PI).rotateY((i * Math.PI) / 6),
        i % 3 ? '#7edaff' : '#ffe99f',
      );
    layer(at, g.build(), 0.78, (m, t, e) => {
      m.rotation.y = t * 0.68;
      m.scale.setScalar(0.1 + 0.9 * e);
    });
    pulse(at, '#80e5ff', r);
    return;
  }
  if (action === 'cloudkill' || action === 'insectPlague') {
    const swarm = action === 'insectPlague';
    const g = new SpellGeometry();
    for (let i = 0; i < (swarm ? 38 : 14); i++) {
      const p = polar(i * 2.4, r * (0.2 + (0.7 * ((i * 7) % 13)) / 13), 0.25 + (i % 5) * 0.26);
      const geo = swarm
        ? new THREE.OctahedronGeometry(0.1).scale(1.7, 0.6, 1)
        : new THREE.TorusGeometry(0.24 + (i % 4) * 0.14, 0.055, 4, 12);
      g.piece(geo.rotateY(i).translate(p.x, p.y, p.z), swarm ? (i % 2 ? '#592916' : '#ffb833') : '#adf342');
    }
    pulse(at, swarm ? '#ffa136' : '#93cd47', r);
    layer(at, g.build(), 0.86, (m, t, e) => {
      m.rotation.y = t * (swarm ? 3.5 : 0.66);
      m.position.y = at.y + t * 0.7;
      m.scale.setScalar(0.2 + 0.8 * e);
    });
    return;
  }

  // ── Zone / Summon / Barrier / Scatter bursts ──
  const zonePal = ZONE_PALETTES[action];
  if (zonePal) {
    const [color, accent] = zonePal;
    for (const p of targets) {
      pulse(p, color, Math.min(4.2, Math.max(1.2, r)), 0.64);
      const g = new SpellGeometry();
      let spin = 3;
      if (action === 'bigbysHand') {
        spin = 0.45;
        g.piece(new THREE.TorusGeometry(0.46, 0.09, 5, 12).translate(0, 0.77, 0), accent);
        for (let i = -2; i <= 2; i++)
          g.stroke(new V(i * 0.21, 1, 0), new V(i * 0.31, 2.1 - 0.15 * Math.abs(i), 0.18), 0.08, color);
      } else if (action === 'animateObjects') {
        for (let i = 0; i < 9; i++) {
          const q = polar((i * TAU) / 9, 1, 0.4 + i * 0.18);
          g.piece(new THREE.BoxGeometry(0.21, 0.28, 0.21).rotateZ(i).translate(q.x, q.y, q.z), i % 2 ? color : accent);
        }
      } else if (action === 'scatter' || action === 'mislead') {
        spin = 0;
        const split = action === 'mislead';
        for (const s of [-1, 1])
          g.piece(
            new THREE.TorusGeometry(0.68, 0.045, 5, 24)
              .scale(1, 1.45, 1)
              .rotateY(s * 0.48)
              .translate(s * (split ? 0.55 : 0.15), split ? 1 : 0, 0),
            s > 0 ? color : accent,
          );
      } else if (action === 'summonCelestial' || action === 'summonDragon' || action === 'conjureFey') {
        spin = 0.8;
        const feathered = action === 'summonCelestial',
          fey = action === 'conjureFey';
        if (feathered)
          g.piece(new THREE.TorusGeometry(0.54, 0.06, 5, 24).rotateX(Math.PI / 2).translate(0, 2.2, 0), accent);
        for (const s of [-1, 1])
          for (let i = 0; i < 6; i++) {
            const tip = new V(s * (fey ? 1 : 1.75) * (1 - i * 0.09), 1.96 - i * 0.29, 0.22 * Math.sin(i));
            g.stroke(new V(s * 0.14, 0.84, 0), tip, feathered ? 0.095 : 0.045, i % 2 ? color : accent);
            if (fey) g.piece(new THREE.OctahedronGeometry(0.12).translate(tip.x, tip.y, tip.z), accent);
            else if (!feathered) g.stroke(tip, tip.clone().add(new V(s * 0.24, 0.24, -0.12)), 0.052, color);
          }
      } else {
        for (let i = 0; i < 16; i++) {
          const q = polar((i * TAU) / 16, 1, 0.1);
          g.stroke(q, polar(((i + 2) * TAU) / 16, 0.48, 1 + (i % 3) * 0.55), 0.044, i % 4 ? color : accent);
        }
      }
      layer(p, g.build(), 0.64, (m, t, e) => {
        m.rotation.y = t * spin;
        m.scale.setScalar(0.1 + e * 0.95);
      });
    }
    return;
  }

  // ── Targeted glyphs: True Seeing, Eyebite, Dance, Flesh to Stone, Mental Prison, Cauldron, Heal, Harm, Mass Suggestion ──
  for (const p of targets) {
    const g = new SpellGeometry();
    let spin = 1.6;
    let rise = 0.6;
    let billboard = false;

    if (action === 'telekinesis' || action === 'telekineticPull' || action === 'dominatePerson') {
      const mind = action === 'dominatePerson';
      const tint = mind ? '#fa70ba' : '#7deaff';
      const delta = p.clone().sub(from);
      if (valid(delta) && delta.lengthSq() > 0.01) {
        const thread = new SpellGeometry();
        thread.stroke(new V(), delta, 0.04, tint);
        layer(from, thread.build(), 0.52, (m, t) => {
          m.material.opacity = (1 - t) * 0.85;
        });
      }
      rise = mind ? 0.72 : 0.36;
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        const q = polar(a, 0.66, 0);
        g.stroke(q, polar(a, 0.78, mind ? 0.52 : 0.28), 0.07, tint);
        g.stroke(q, polar(a + TAU / 6, 0.66, 0), 0.04, '#fff5ce');
        if (mind) g.piece(new THREE.OctahedronGeometry(0.11).translate(q.x, 0.47, q.z), tint);
      }
    } else if (action === 'holyWeapon') {
      g.stroke(new V(0, -0.92, 0), new V(0, 1.2, 0), 0.11, '#ffec8c');
      g.stroke(new V(-0.43, -0.42, 0), new V(0.43, -0.42, 0), 0.065, '#ffffff');
      g.piece(new THREE.TorusGeometry(0.55, 0.04, 5, 20), '#ffbf52');
      billboard = true;
    } else if (action === 'trueSeeing' || action.toLowerCase().includes('eyebite')) {
      const isTrue = action === 'trueSeeing';
      const tint = isTrue
        ? '#ffdf60'
        : variant === 'asleep'
          ? '#7e94ff'
          : variant === 'sickened'
            ? '#a0f447'
            : '#ff4488';
      for (const s of [-1, 1]) {
        for (let i = 0; i < 18; i++) {
          const eye = (j: number) => new V((j - 9) * 0.1, 0.38 * s * Math.sin((j * Math.PI) / 18), 0);
          g.stroke(eye(i), eye(i + 1), 0.048, tint);
        }
      }
      g.piece(new THREE.TorusGeometry(0.24, 0.052, 6, 20), tint);
      g.piece(new THREE.OctahedronGeometry(0.14).scale(0.54, 1.5, 1), '#ffffff');
      billboard = true;
      rise = 0.95;
      if (!isTrue && from.distanceToSquared(p) > 0.25) {
        const gaze = new SpellGeometry();
        gaze.stroke(new V(), p.clone().sub(from), 0.036, tint);
        layer(from, gaze.build(), 0.44, (m, t) => {
          m.material.opacity = (1 - t * t) * 0.85;
        });
      }
    } else if (action === 'ottoIrresistibleDance' || action === 'resistDance') {
      for (let i = 0; i < 8; i++) {
        const q = polar((i * TAU) / 8, 0.96, (i % 3) * 0.4 - 0.4);
        g.piece(new THREE.SphereGeometry(0.14, 8, 4).scale(1, 0.6, 1).translate(q.x, q.y, q.z), '#ff84f8');
        q.x += 0.1;
        g.stroke(q, q.clone().addScaledVector(UP, 0.5), 0.032, '#ffdf45');
      }
      spin = 5.2;
    } else if (
      ['mentalPrison', 'breachPrison', 'holdMonster', 'fleshToStone', 'banishingSmite', 'abjureFoes'].includes(action)
    ) {
      const stone = action === 'fleshToStone';
      const tint = stone
        ? '#b39d86'
        : action === 'mentalPrison' || action === 'breachPrison'
          ? '#e83399'
          : action === 'holdMonster'
            ? '#66bcff'
            : '#ffe267';
      for (let i = 0; i < 10; i++) {
        const q = polar((i * TAU) / 10, 0.78, 0);
        g.piece(new THREE.OctahedronGeometry(1).scale(stone ? 0.34 : 0.088, 1.38, 0.18).translate(q.x, 0, q.z), tint);
      }
      for (const y of [-0.68, 0.67])
        g.piece(new THREE.TorusGeometry(0.76, 0.05, 5, 20).rotateX(Math.PI / 2).translate(0, y, 0), tint);
      spin = stone ? 0.12 : 0.85;
      rise = 0.08;
    } else if (action === 'tashaBubblingCauldron' || action === 'drawCauldron') {
      g.piece(new THREE.SphereGeometry(0.58, 12, 7, 0, TAU, 1.1, Math.PI - 1.1), '#67428d');
      g.piece(new THREE.TorusGeometry(0.5, 0.08, 6, 16).rotateX(Math.PI / 2).translate(0, 0.24, 0), '#ffcc42');
      for (let i = 0; i < 14; i++) {
        g.piece(
          new THREE.IcosahedronGeometry(0.06 + (i % 3) * 0.03).translate(
            0.34 * Math.sin(i * 1.4),
            0.3 + i * 0.09,
            0.3 * Math.cos(i * 1.4),
          ),
          i % 3 === 0 ? '#d8ff9e' : '#66ff83',
        );
      }
    } else {
      const healing = ['heal', 'massCureWounds', 'greaterRestoration', 'heroesFeast'].includes(action);
      const dark = action === 'harm';
      const tint = dark
        ? '#c82068'
        : healing
          ? action === 'heroesFeast'
            ? '#ffcb36'
            : '#45ffaa'
          : action === 'massSuggestion'
            ? '#ff91e3'
            : '#9764ff';
      for (let i = 0; i < 3; i++) {
        g.piece(
          new THREE.TorusGeometry(0.8 + i * 0.1, 0.04, 5, 24).rotateX(Math.PI / 2 + i * 0.5).rotateY(i * 2),
          tint,
        );
        const q = polar((i * TAU) / 3, 0.84, 0.42);
        if (healing) {
          g.piece(new THREE.BoxGeometry(0.12, 0.48, 0.12).translate(q.x, q.y, q.z), '#fffaba');
          g.piece(new THREE.BoxGeometry(0.45, 0.12, 0.12).translate(q.x, q.y, q.z), '#fffaba');
        } else {
          g.piece(new THREE.OctahedronGeometry(0.22).scale(1, 2, 1).translate(q.x, q.y, q.z), tint);
        }
      }
      if (action === 'heal') {
        const pillar = new THREE.CylinderGeometry(0.55, 0.9, 3.6, 12, 1, true).translate(0, 1.8, 0);
        layer(p, pillar, 0.76, (m, t, e) => {
          m.material.color.set('#78ffbe');
          m.material.opacity = 0.34 * (1 - t * t);
          m.scale.set(0.5 + 0.5 * e, 0.3 + 0.9 * e, 0.5 + 0.5 * e);
        });
      }
      if (dark) {
        pulse(p, '#9c1658', 1.8, 0.56);
      }
      rise = dark ? -0.68 : 0.72;
    }

    const mat = layer(
      p,
      g.build(),
      0.86,
      (m, t, e) => {
        if (!billboard) m.rotation.y = t * spin;
        m.position.y = p.y + rise * e;
        m.scale.setScalar(action === 'harm' ? Math.max(0.08, 1.52 - 1.44 * t) : 0.12 + 0.88 * e);
      },
      billboard,
    );
    if (action === 'fleshToStone' || action === 'harm' || action === 'tashaBubblingCauldron') {
      mat.blending = THREE.NormalBlending;
    }
  }
}
