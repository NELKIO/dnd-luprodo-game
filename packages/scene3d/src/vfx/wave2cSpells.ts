import * as THREE from 'three';
import type { HighCast } from './highSpells';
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

/** All Wave 2C L13–14 VII-circle spells, secondary actions, and CR 13–14 boss signature actions. */
export const WAVE2C_SPELLS = new Set([
  'grandCarillon',
  'disciplinedSurvivor',
  // Level-seven spells
  'forcecage',
  'fireStorm',
  'fingerOfDeath',
  'prismaticSpray',
  'delayedBlastFireball',
  'reverseGravity',
  'mordenkainenSword',
  'crownOfStars',
  'powerWordFortify',
  'conjureCelestial',
  'regenerate',
  'divineWord',
  'whirlwind',
  // Follow-up actions
  'detonateFireball',
  'strikeMordenkainenSword',
  'launchStar',
  'moveCelestial',
  'moveWhirlwind',
  'escapeWhirlwind',
  // CR 13–14 boss signature actions
  'tempestGreatsword',
  'tempestFlurry',
  'thunderclapWave',
  'crimsonFireBreath',
  'fireBreath',
  'crimsonRend',
  'crimsonRendCombo',
  'frightfulPresence',
  'crimsonWingAttack',
  'wingAttack',
  'lightningStrike',
  'antimagicCone',
  'antimagicConeSweep',
  'eyeRay',
  'eyeRayVolley',
  'eyeRayDisintegration',
  'eyeRayParalyzing',
  'eyeRayFear',
  'eyeRayTelekinetic',
  'eyeRayEnervation',
  'disintegrationRay',
  'paralyzingRay',
  'fearRay',
  'telekineticRay',
  'enervationRay',
  'dreadClaw',
  'vampireCombo',
  'vampireBite',
  'vampireClaw',
  'shadowDash',
  'zombieSlam',
]);

const PRISMATIC_RAYS = [
  '#ff2438', // Red (Fire)
  '#ff7e18', // Orange (Acid)
  '#ffe628', // Yellow (Lightning)
  '#28f058', // Green (Poison)
  '#28a8ff', // Blue (Cold)
  '#4f3eff', // Indigo (Restrained / Petrified)
  '#c844ff', // Violet (Blinded / Banished)
] as const;

const EYE_RAY_PALETTES: Readonly<Record<string, [string, string]>> = {
  disintegrationRay: ['#2eff62', '#d8ffc6'],
  eyeRayDisintegration: ['#2eff62', '#d8ffc6'],
  paralyzingRay: ['#52e6ff', '#e4ffff'],
  eyeRayParalyzing: ['#52e6ff', '#e4ffff'],
  fearRay: ['#c852ff', '#ffe0ff'],
  eyeRayFear: ['#c852ff', '#ffe0ff'],
  telekineticRay: ['#ffd24a', '#fffce0'],
  eyeRayTelekinetic: ['#ffd24a', '#fffce0'],
  enervationRay: ['#ff2e64', '#220618'],
  eyeRayEnervation: ['#ff2e64', '#220618'],
  eyeRay: ['#b86eff', '#fff0ff'],
  eyeRayVolley: ['#c870ff', '#fff2ff'],
};

function safeAlign(delta: THREE.Vector3): THREE.Quaternion | null {
  const len = delta.length();
  if (!Number.isFinite(len) || len < 1e-5) return null;
  const dir = delta.clone().divideScalar(len);
  if (!valid(dir)) return null;
  return new THREE.Quaternion().setFromUnitVectors(UP, dir);
}

/** Deterministic jagged bolt in local space pointing along `delta`. */
function lightningBolt(delta: THREE.Vector3, seed: number, thickness: number, primary: string, core: string) {
  const g = new SpellGeometry();
  const len = delta.length();
  const steps = Math.min(44, Math.max(7, Math.ceil(finite(len, 2) * 2.2)));
  const jitter = THREE.MathUtils.clamp(len * 0.06, 0.16, 0.42);
  let prev = new V();
  for (let i = 1; i <= steps; i++) {
    const p = delta.clone().multiplyScalar(i / steps);
    if (i < steps) {
      p.add(
        new V(
          Math.sin(i * 29.7 + seed * 1.9),
          Math.cos(i * 17.3 + seed * 0.7),
          Math.sin(i * 11.1 - seed * 2.3),
        ).multiplyScalar(jitter),
      );
    }
    g.stroke(prev, p, thickness, i % 3 === 0 ? primary : core);
    if (i % 3 === 1 && i < steps) {
      const fork = p.clone().add(new V(Math.sin(i * 2.3 + seed) * 0.75, -0.35, Math.cos(i * 1.7 - seed) * 0.75));
      g.stroke(p, fork, thickness * 0.52, primary);
    }
    prev = p;
  }
  return g.build();
}

/** Add a four-pointed blazing star primitive to a SpellGeometry batch. */
function addStar(g: SpellGeometry, center: THREE.Vector3, size: number, color: string, coreColor: string): void {
  g.piece(new THREE.OctahedronGeometry(size).scale(0.32, 1.85, 0.32).translate(center.x, center.y, center.z), color);
  g.piece(new THREE.OctahedronGeometry(size).scale(1.85, 0.32, 0.32).translate(center.x, center.y, center.z), color);
  g.piece(new THREE.OctahedronGeometry(size * 0.58).translate(center.x, center.y, center.z), coreColor);
}

/** Add a low-poly arcane greatsword oriented vertically along +Y (tip up) or flipped. */
function addGreatsword(
  g: SpellGeometry,
  yOffset: number,
  scale: number,
  bladeCol: string,
  edgeCol: string,
  hiltCol: string,
): void {
  g.piece(
    new THREE.OctahedronGeometry(0.24 * scale).scale(0.56, 4.4, 0.14).translate(0, yOffset + 0.96 * scale, 0),
    bladeCol,
  );
  g.piece(
    new THREE.OctahedronGeometry(0.16 * scale).scale(0.34, 4.0, 0.22).translate(0, yOffset + 0.96 * scale, 0),
    edgeCol,
  );
  g.piece(
    new THREE.BoxGeometry(0.76 * scale, 0.12 * scale, 0.16 * scale).translate(0, yOffset - 0.12 * scale, 0),
    hiltCol,
  );
  g.piece(
    new THREE.CylinderGeometry(0.055 * scale, 0.065 * scale, 0.54 * scale, 6).translate(0, yOffset - 0.44 * scale, 0),
    '#2b2248',
  );
  g.piece(new THREE.OctahedronGeometry(0.12 * scale).translate(0, yOffset - 0.76 * scale, 0), edgeCol);
}

/**
 * Paint unique multi-layered 3D one-shot VFX for Wave 2C spells, secondary actions, and CR 13–14 bosses.
 * Strictly NaN-safe and respects `cast.speed` (`1 | 1.5 | 2`, clamped `[0.1, 8]`).
 */
export function paintWave2cSpell(cast: HighCast, paint: Paint): void {
  const { action, from, at, variant } = cast;
  if (!valid(from) || !valid(at)) return;
  const k = THREE.MathUtils.clamp(finite(cast.speed, 1), 0.1, 8);
  const r = THREE.MathUtils.clamp(finite(cast.radius, 2.4), 0.25, 60);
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

  const pulse = (p: THREE.Vector3, color: string, size: number, seconds = 0.6, billboard = false) => {
    const sz = THREE.MathUtils.clamp(finite(size, 1), 0.2, 60);
    const geo = new THREE.RingGeometry(0.88, 1, 48);
    if (!billboard) geo.rotateX(-Math.PI / 2);
    layer(
      p,
      geo,
      seconds,
      (m, t, e) => {
        if (!billboard) m.position.y = p.y + 0.08 + t * 0.16;
        m.scale.setScalar(sz * (0.08 + 0.92 * e));
        m.material.color.set(color);
      },
      billboard,
    );
  };

  if (action === 'grandCarillon') {
    const bells = new SpellGeometry();
    for (let i = 0; i < 8; i++) {
      const p = polar((i * TAU) / 8, 1.35, 2.1 + 0.25 * (i % 2));
      bells.piece(new THREE.CylinderGeometry(0.13, 0.29, 0.46, 12).translate(p.x, p.y, p.z), '#ffd360');
      bells.piece(new THREE.SphereGeometry(0.09, 8, 6).translate(p.x, p.y - 0.25, p.z), '#fff8cf');
      bells.piece(
        new THREE.TorusGeometry(0.29, 0.025, 5, 16).rotateX(Math.PI / 2).translate(p.x, p.y - 0.22, p.z),
        '#fffce7',
      );
    }
    layer(at, bells.build(), 1.15, (m, t, e) => {
      m.rotation.y = (e * TAU) / 4;
      m.position.y = at.y + Math.sin(t * Math.PI) * 0.45;
    });
    pulse(at, '#ffb731', 9, 0.85);
    pulse(at, '#fffad3', 9, 1.15);
    for (const p of targets) pulse(p, '#ffef9f', 0.85, 0.62, true);
    return;
  }
  if (action === 'disciplinedSurvivor') {
    pulse(at, '#63f7df', 1.45, 0.5);
    pulse(from, '#ebfffc', 0.8, 0.4, true);
    return;
  }
  // ── Prismatic Spray: 7-color rainbow fan cone + refracting prism burst ──
  if (action === 'prismaticSpray') {
    const axis = at.clone().sub(from).setY(0);
    if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
    axis.normalize();
    const coneLen = THREE.MathUtils.clamp(Math.max(r, from.distanceTo(at)), 4, 24);
    const yaw = Math.atan2(axis.x, axis.z);

    // Muzzle spinning prism crystal at caster hand
    const prism = new SpellGeometry();
    prism.piece(new THREE.OctahedronGeometry(0.42).scale(0.85, 1.35, 0.85), '#ffffff');
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      prism.stroke(new V(), new V(Math.cos(a) * 0.95, Math.sin(a) * 0.95, 0), 0.045, PRISMATIC_RAYS[i] as string);
    }
    layer(
      from,
      prism.build(),
      0.72,
      (m, t, e) => {
        m.rotateZ(t * 5.2);
        m.scale.setScalar((0.35 + 1.15 * e) * (1 - 0.35 * t * t));
      },
      true,
    );

    // 7 vivid fanning rainbow beams across ±28° spread with helical spark ribbons
    for (const [i, col] of PRISMATIC_RAYS.entries()) {
      const spread = (i - 3) * 0.155;
      const elev = Math.sin(i * 1.9) * 0.04;
      const rayGeo = new SpellGeometry();
      const endX = Math.sin(spread) * coneLen;
      const endY = elev * coneLen;
      const endZ = Math.cos(spread) * coneLen;
      const tip = new V(endX, endY, endZ);
      rayGeo.stroke(new V(), tip, 0.095, col);
      rayGeo.stroke(new V(), tip, 0.042, '#ffffff');
      const segs = 14;
      let prev = new V();
      for (let s = 1; s <= segs; s++) {
        const u = s / segs;
        const twist = u * TAU * 1.6 + i * 0.9;
        const amp = 0.14 + u * 0.24;
        const pt = new V(endX * u + Math.cos(twist) * amp, endY * u + Math.sin(twist) * amp, endZ * u);
        rayGeo.stroke(prev, pt, 0.028, s % 2 ? col : '#fffdf0');
        prev = pt;
      }
      layer(from, rayGeo.build(), 0.88, (m, t) => {
        m.rotation.set(0, yaw, 0);
        const reach = Math.min(1, 0.08 + t * 6.5);
        m.scale.set(1, 0.4 + 0.6 * Math.sin(Math.PI * t) ** 0.45, reach);
        const delay = Math.abs(i - 3) * 0.025;
        const u = Math.max(0, t - delay);
        m.material.opacity = Math.max(0, (1 - u * u) * (0.85 + 0.15 * Math.sin(u * 26 + i)));
      });
    }

    // Refracted floor fan sheet & rainbow prism scatter shards
    const fan = new SpellGeometry();
    for (let i = 0; i < 7; i++) {
      const a0 = -0.52 + (i / 7) * 1.04;
      const a1 = -0.52 + ((i + 1) / 7) * 1.04;
      const tri = new THREE.BufferGeometry();
      tri.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [
            0,
            0.08,
            0,
            Math.sin(a0) * coneLen,
            0.08,
            Math.cos(a0) * coneLen,
            Math.sin(a1) * coneLen,
            0.08,
            Math.cos(a1) * coneLen,
          ],
          3,
        ),
      );
      tri.computeVertexNormals();
      fan.piece(tri, PRISMATIC_RAYS[i] as string);
    }
    layer(from, fan.build(), 0.84, (m, t, e) => {
      m.position.y = Math.max(0.06, from.y - 0.95);
      m.rotation.set(0, yaw, 0);
      m.scale.setScalar(0.14 + 0.88 * e);
      m.material.opacity = 0.24 * (1 - t * t);
    });

    const shards = new SpellGeometry();
    for (let i = 0; i < 42; i++) {
      const a = ((i % 14) / 13 - 0.5) * 1.05;
      const d = coneLen * (0.28 + 0.68 * ((i * 0.37) % 1));
      const y = (i % 5) * 0.32 - 0.3;
      shards.piece(
        new THREE.OctahedronGeometry(0.11 + (i % 3) * 0.05)
          .scale(0.8, 1.8, 0.8)
          .rotateZ(i * 0.9)
          .translate(Math.sin(a) * d, y, Math.cos(a) * d),
        PRISMATIC_RAYS[i % 7] as string,
      );
    }
    layer(from, shards.build(), 0.92, (m, t, e) => {
      m.rotation.set(0, yaw, 0);
      m.scale.setScalar(0.2 + 0.92 * e);
      m.position.y = from.y + t * 0.5;
    });

    for (const [idx, p] of targets.entries()) {
      pulse(p, PRISMATIC_RAYS[idx % 7] as string, 1.45, 0.56, true);
    }
    return;
  }

  // ── Fire Storm: roaring cataclysmic columns of cascading flame + ember vortex + dark smoke ──
  if (action === 'fireStorm') {
    const stormR = THREE.MathUtils.clamp(r, 2.5, 16);
    const hubs =
      points.length >= 2
        ? points.slice(0, 6)
        : [
            at,
            at.clone().add(new V(stormR * 0.52, 0, stormR * 0.22)),
            at.clone().add(new V(-stormR * 0.48, 0, stormR * 0.36)),
            at.clone().add(new V(0.1, 0, -stormR * 0.54)),
          ];

    pulse(at, '#ff6814', stormR * 1.08, 0.92);
    pulse(at, '#ffd84c', stormR * 0.72, 0.68);

    // Towering multi-column descending firefalls across storm footprint
    const cols = new SpellGeometry();
    for (const [hi, hub] of hubs.entries()) {
      const local = hub.clone().sub(at);
      cols.piece(
        new THREE.CylinderGeometry(0.95 + (hi % 2) * 0.28, 1.45, 10.5, 10, 1, true).translate(local.x, 5.25, local.z),
        hi % 2 ? '#ff4a10' : '#ff9418',
      );
      cols.piece(new THREE.CylinderGeometry(0.45, 0.68, 10.5, 8, 1, true).translate(local.x, 5.25, local.z), '#fff5b0');
    }
    layer(at, cols.build(), 1.02, (m, t, e) => {
      m.position.y = at.y + Math.max(0, 6.5 - t * 28);
      m.scale.set(0.55 + 0.55 * e, 0.6 + 0.55 * (1 - t * 0.35), 0.55 + 0.55 * e);
      m.rotation.y = t * 1.9;
      m.material.opacity = 0.68 * (1 - t * t);
    });

    // Swirling magma-fire ribbon tornado wrapping the storm
    const vortex = new SpellGeometry();
    for (let i = 0; i < 42; i++) {
      const a0 = i * 0.58;
      const d = stormR * (0.2 + 0.78 * ((i % 9) / 8));
      const y = (i % 10) * 0.55;
      vortex.stroke(
        polar(a0, d, y),
        polar(a0 + 0.75, d * 0.92, y + 1.45),
        0.08 + (i % 3) * 0.03,
        i % 3 === 0 ? '#fff2a4' : i % 2 ? '#ff6414' : '#d62208',
      );
    }
    layer(at, vortex.build(), 1.06, (m, t, e) => {
      m.rotation.y = t * 3.8;
      m.scale.setScalar(0.18 + 0.88 * e);
      m.position.y = at.y + t * 1.4;
    });

    // Scorching dark ash/smoke crown (`NormalBlending`)
    const smoke = new SpellGeometry();
    for (let i = 0; i < 20; i++) {
      const p = polar(i * 2.39996, stormR * (0.25 + 0.68 * ((i % 7) / 6)), 0.7 + (i % 5) * 0.7);
      smoke.piece(
        new THREE.IcosahedronGeometry(0.42 + (i % 3) * 0.22, 0).translate(p.x, p.y, p.z),
        i % 2 ? '#2c1814' : '#4a2414',
      );
    }
    const smokeMat = layer(at, smoke.build(), 1.15, (m, t, e) => {
      m.rotation.y = -t * 0.75;
      m.position.y = at.y + t * 2.2;
      m.scale.setScalar(0.3 + 0.9 * e);
      m.material.opacity = 0.52 * (1 - t * t);
    });
    smokeMat.blending = THREE.NormalBlending;
    return;
  }

  // ── Finger of Death: sickly emerald-black necrotic death lance + soul-drain tendrils ──
  if (action === 'fingerOfDeath') {
    const delta = at.clone().sub(from);
    const len = delta.length();
    const align = safeAlign(delta);

    // Emerald skeletal muzzle flare
    const muzzle = new SpellGeometry();
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      muzzle.stroke(new V(), new V(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0), 0.036, i % 2 ? '#2dff72' : '#d2ffda');
    }
    layer(
      from,
      muzzle.build(),
      0.56,
      (m, t, e) => {
        m.rotateZ(-t * 4.5);
        m.scale.setScalar((0.35 + 1.0 * e) * (1 - 0.5 * t * t));
      },
      true,
    );

    if (align && len > 1e-5) {
      // Three nested cylinders: razor pale-green core, pulsing emerald aura, dark-void necrotic sheath
      for (const i of [0, 1, 2]) {
        const w = [0.055, 0.14, 0.25][i] as number;
        const g = new SpellGeometry();
        g.piece(
          new THREE.CylinderGeometry(w * 0.85, w * 1.15, len, 10, 1, true).translate(0, len * 0.5, 0),
          i === 0 ? '#dcffe2' : i === 1 ? '#20ff66' : '#0b2614',
        );
        if (i === 1) {
          // Twin twisted necrotic soul-drain helices
          for (const strand of [0, 1]) {
            const segs = Math.min(28, Math.max(8, Math.ceil(len * 1.8)));
            let prev = polar(strand * Math.PI, 0.28, 0);
            for (let s = 1; s <= segs; s++) {
              const u = s / segs;
              const p = polar(strand * Math.PI + u * TAU * 2.8, 0.28 + 0.08 * Math.sin(u * Math.PI), u * len);
              g.stroke(prev, p, 0.032, strand === 0 ? '#4eff84' : '#96ffae');
              prev = p;
            }
          }
          for (let y = 0.6; y < len; y += 1.4) {
            g.piece(new THREE.TorusGeometry(0.28, 0.025, 4, 14).rotateX(Math.PI / 2).translate(0, y, 0), '#34ff76');
          }
        }
        const mat = layer(from, g.build(), 0.72, (m, t) => {
          m.quaternion.copy(align);
          const pulseW = 0.14 + 0.86 * Math.sin(Math.PI * t) ** 0.36;
          m.scale.set(pulseW, Math.min(1, 0.08 + t * 10), pulseW);
          m.material.opacity *= [1, 0.62, 0.55][i] ?? 1;
        });
        if (i === 2) mat.blending = THREE.NormalBlending;
      }
    }

    // Impact necrotic shockwave & rising emerald-ash soul pillar (dramatic when lethal!)
    pulse(at, '#28ff6e', 1.85, 0.62);
    pulse(at, '#0a2214', 1.25, 0.72, true);
    const souls = new SpellGeometry();
    for (let i = 0; i < (cast.lethal ? 36 : 20); i++) {
      const p = polar(i * 2.39996, 0.22 + (i % 6) * 0.18, (i % 7) * 0.25 - 0.3);
      souls.piece(
        new THREE.OctahedronGeometry(cast.lethal ? 0.11 : 0.085).scale(0.8, 2.2, 0.8).translate(p.x, p.y, p.z),
        i % 3 === 0 ? '#102418' : i % 2 ? '#3aff7a' : '#d2ffdc',
      );
    }
    layer(at, souls.build(), cast.lethal ? 1.1 : 0.82, (m, t, e) => {
      m.position.y = at.y + t * (cast.lethal ? 2.4 : 1.35);
      m.rotation.y = t * 2.6;
      m.scale.setScalar(0.25 + 1.05 * e);
    });
    if (cast.lethal) {
      // Spectral zombie-rise ring seal on the floor
      const rise = new THREE.CylinderGeometry(0.65, 1.05, 3.2, 10, 1, true).translate(0, 1.6, 0);
      const rm = layer(at, rise, 1.08, (m, t, e) => {
        m.material.color.set('#30ff6e');
        m.material.opacity = 0.42 * (1 - t * t);
        m.scale.set(0.45 + 0.65 * e, 0.15 + 1.0 * e, 0.45 + 0.65 * e);
      });
      rm.blending = THREE.NormalBlending;
    }
    return;
  }

  // ── Forcecage: descending cyan arcane barred cage or solid crystalline force box ──
  if (action === 'forcecage') {
    const isBox = variant === 'box';
    const half = THREE.MathUtils.clamp(r, 1.5, 6);
    const h = Math.min(4.8, Math.max(2.6, half * 1.4));
    const g = new SpellGeometry();

    // Top & bottom glowing locking cornice frames
    for (const y of [0.1, h]) {
      for (const s of [-1, 1]) {
        g.stroke(new V(-half, y, s * half), new V(half, y, s * half), 0.075, '#78ecff');
        g.stroke(new V(s * half, y, -half), new V(s * half, y, half), 0.075, '#78ecff');
      }
      g.stroke(new V(-half, y, -half), new V(half, y, half), 0.036, '#e2ffff');
      g.stroke(new V(half, y, -half), new V(-half, y, half), 0.036, '#e2ffff');
    }

    if (isBox) {
      // Solid shimmering translucent walls flash
      for (const s of [-1, 1]) {
        g.piece(new THREE.PlaneGeometry(half * 2, h).translate(0, h * 0.5, s * half), '#44c8ff');
        g.piece(new THREE.PlaneGeometry(half * 2, h).rotateY(Math.PI / 2).translate(s * half, h * 0.5, 0), '#44c8ff');
      }
      g.piece(new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2).translate(0, h, 0), '#8cf4ff');
    } else {
      // Iconic barred energy cage around all 4 sides
      const perSide = 5;
      for (let i = 0; i <= perSide; i++) {
        const u = -half + (i / perSide) * half * 2;
        const col = i === 0 || i === perSide ? '#e2ffff' : '#64e2ff';
        const thick = i === 0 || i === perSide ? 0.075 : 0.048;
        g.stroke(new V(u, 0.08, -half), new V(u, h, -half), thick, col);
        g.stroke(new V(u, 0.08, half), new V(u, h, half), thick, col);
        if (i > 0 && i < perSide) {
          g.stroke(new V(-half, 0.08, u), new V(-half, h, u), thick, col);
          g.stroke(new V(half, 0.08, u), new V(half, h, u), thick, col);
        }
      }
    }
    const mat = layer(at, g.build(), 0.92, (m, t, e) => {
      m.position.y = at.y + Math.max(0, (1 - e) * 3.8);
      m.scale.set(0.92 + 0.08 * e, 0.18 + 0.82 * e, 0.92 + 0.08 * e);
      m.material.opacity = (isBox ? 0.42 : 0.82) * (1 - t * t * 0.85);
    });
    if (isBox) mat.blending = THREE.AdditiveBlending;
    pulse(at, '#78ecff', half * 1.45, 0.68);
    pulse(at, '#d8b4ff', half * 1.15, 0.52);
    return;
  }

  // ── Crown of Stars: 7 blazing star motes descending into a celestial crown ──
  if (action === 'crownOfStars') {
    const crown = new SpellGeometry();
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      const col = i % 3 === 0 ? '#ffe06e' : i % 3 === 1 ? '#82f0ff' : '#ffd0eb';
      addStar(crown, polar(a, 0.78, 0.25 * Math.sin(i * 1.7)), 0.13, col, '#ffffff');
    }
    crown.piece(new THREE.TorusGeometry(0.78, 0.025, 5, 32).rotateX(Math.PI / 2), '#ffeb9a');
    layer(at, crown.build(), 0.98, (m, t, e) => {
      m.position.y = at.y + 1.4 + (1 - e) * 3.2;
      m.rotation.set(0.18, t * 4.4, 0.08);
      m.scale.setScalar(0.35 + 0.75 * e);
    });
    const spire = new THREE.CylinderGeometry(0.42, 0.95, 5.2, 12, 1, true).translate(0, 2.6, 0);
    layer(at, spire, 0.72, (m, t, e) => {
      m.material.color.set('#fff2a8');
      m.material.opacity = 0.34 * (1 - t * t);
      m.scale.set(0.45 + 0.65 * e, 0.25 + 0.95 * e, 0.45 + 0.65 * e);
    });
    pulse(at, '#ffe270', 2.2, 0.64);
    pulse(at, '#8cf0ff', 1.65, 0.52);
    return;
  }

  // ── Launch Star (Crown of Stars BA): radiant star meteor streak + supernova flare ──
  if (action === 'launchStar') {
    const startPt = from.clone().add(new V(0, 1.35, 0));
    const delta = at.clone().sub(startPt);
    const len = delta.length();
    const align = safeAlign(delta);
    if (align && len > 1e-5) {
      const streak = new SpellGeometry();
      streak.stroke(new V(), new V(0, len, 0), 0.095, '#ffe074');
      streak.stroke(new V(), new V(0, len, 0), 0.042, '#ffffff');
      for (let i = 1; i <= 5; i++) {
        const y = (i / 6) * len;
        addStar(streak, new V(Math.sin(i * 2.1) * 0.14, y, Math.cos(i * 1.9) * 0.14), 0.065, '#8cf2ff', '#ffffff');
      }
      layer(startPt, streak.build(), 0.44, (m, t) => {
        m.quaternion.copy(align);
        m.scale.set(1 - 0.35 * t, Math.min(1, 0.12 + t * 5), 1 - 0.35 * t);
        m.material.opacity = 1 - t * t;
      });
    }
    const burst = new SpellGeometry();
    addStar(burst, new V(), 0.52, '#ffe074', '#ffffff');
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      burst.stroke(new V(), new V(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0), 0.04, i % 2 ? '#8cf2ff' : '#ffd866');
    }
    layer(
      at,
      burst.build(),
      0.58,
      (m, t, e) => {
        m.rotateZ(t * 4.2);
        m.scale.setScalar((0.28 + 1.05 * e) * (1 - 0.45 * t * t));
      },
      true,
    );
    pulse(at, '#ffe274', 1.7, 0.48, true);
    return;
  }

  // ── Reverse Gravity: upward inversion vortex with floating debris & concentric rising rings ──
  if (action === 'reverseGravity') {
    const gr = THREE.MathUtils.clamp(r, 2.5, 18);
    pulse(at, '#60d6ff', gr, 0.88);
    pulse(at, '#a864ff', gr * 0.72, 0.72);

    const ribbons = new SpellGeometry();
    for (let h = 0; h < 4; h++) {
      const a0 = (h * TAU) / 4;
      let prev = polar(a0, gr * 0.72, 0.1);
      for (let s = 1; s <= 18; s++) {
        const u = s / 18;
        const p = polar(a0 + u * TAU * 1.3, gr * (0.72 - 0.24 * u), u * 8.5);
        ribbons.stroke(prev, p, 0.075, h % 2 ? '#60d8ff' : '#a866ff');
        prev = p;
      }
    }
    layer(at, ribbons.build(), 1.05, (m, t, e) => {
      m.rotation.y = t * 2.8;
      m.position.y = at.y + t * 2.2;
      m.scale.set(0.3 + 0.75 * e, 0.2 + 0.9 * e, 0.3 + 0.75 * e);
    });

    const rocks = new SpellGeometry();
    for (let i = 0; i < 40; i++) {
      const p = polar(i * 2.39996, gr * 0.82 * Math.sqrt((i + 0.5) / 40), (i % 7) * 0.65);
      rocks.piece(
        new THREE.DodecahedronGeometry(0.14 + (i % 3) * 0.08, 0).translate(p.x, p.y, p.z),
        i % 3 === 0 ? '#78e2ff' : i % 2 ? '#8f72c8' : '#584e68',
      );
    }
    layer(at, rocks.build(), 1.1, (m, t, e) => {
      m.position.y = at.y + t * 4.8;
      m.rotation.y = -t * 1.6;
      m.scale.setScalar(0.5 + 0.55 * e);
    });
    return;
  }

  // ── Whirlwind / Move Whirlwind / Escape Whirlwind ──
  if (action === 'whirlwind' || action === 'moveWhirlwind' || action === 'escapeWhirlwind') {
    const isEscape = action === 'escapeWhirlwind';
    const isMove = action === 'moveWhirlwind';
    if (isEscape) {
      pulse(at, '#b8f4ff', 2.4, 0.55);
      pulse(at, '#74ffd2', 1.7, 0.42, true);
      const bursts = new SpellGeometry();
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12;
        bursts.stroke(polar(a, 0.4, 0.8), polar(a + 0.35, 2.2, 1.4), 0.055, i % 2 ? '#e2fbff' : '#6ee8ff');
      }
      layer(at, bursts.build(), 0.56, (m, t, e) => {
        m.rotation.y = t * 4.2;
        m.scale.setScalar(0.25 + 0.9 * e);
      });
      return;
    }

    const wr = THREE.MathUtils.clamp(r, 1.8, 10);
    const funnel = new SpellGeometry();
    for (let ring = 0; ring < 7; ring++) {
      const u = ring / 6;
      const rad = THREE.MathUtils.lerp(wr * 0.34, wr * 0.95, u);
      const y = 0.25 + u * 6.8;
      funnel.piece(
        new THREE.TorusGeometry(rad, 0.055 + u * 0.03, 5, 28, Math.PI * 1.55)
          .rotateX(Math.PI / 2)
          .rotateY(ring * 1.2)
          .translate(0, y, 0),
        ring % 2 ? '#e8fbff' : '#78d4f8',
      );
    }
    for (let i = 0; i < 24; i++) {
      const u = (i + 0.5) / 24;
      const p = polar(i * 1.8, THREE.MathUtils.lerp(wr * 0.35, wr * 0.92, u), u * 6.4);
      funnel.piece(
        new THREE.DodecahedronGeometry(0.11 + (i % 3) * 0.05, 0).translate(p.x, p.y, p.z),
        i % 2 ? '#9a8c7c' : '#cdeeff',
      );
    }
    layer(isMove ? from : at, funnel.build(), isMove ? 0.72 : 0.96, (m, t, e) => {
      if (isMove) m.position.lerpVectors(from, at, e);
      m.rotation.y = t * 7.2;
      m.scale.set(0.35 + 0.72 * e, 0.28 + 0.78 * e, 0.35 + 0.72 * e);
    });
    pulse(at, '#98e4ff', wr, 0.62);
    return;
  }

  // ── Mordenkainen's Sword & Strike Mordenkainen's Sword ──
  if (action === 'mordenkainenSword' || action === 'strikeMordenkainenSword') {
    const isStrike = action === 'strikeMordenkainenSword';
    const sword = new SpellGeometry();
    addGreatsword(sword, 0, isStrike ? 1.15 : 1.35, '#8ce0ff', '#fff0ff', '#ffd868');
    if (isStrike) {
      // Colossal sweeping arcane crescent slash arc + force cleave shockwave
      const arc = new SpellGeometry();
      arc.piece(new THREE.TorusGeometry(1.75, 0.14, 5, 28, Math.PI * 1.15).rotateZ(-0.45), '#c06cff');
      arc.piece(new THREE.TorusGeometry(1.88, 0.06, 4, 28, Math.PI * 1.05).rotateZ(-0.4), '#e8ffff');
      layer(
        at,
        arc.build(),
        0.46,
        (m, _t, e) => {
          m.rotateZ(-1.6 + e * 2.8);
          m.scale.setScalar(0.55 + 0.72 * e);
        },
        true,
      );
      layer(at, sword.build(), 0.52, (m, t, e) => {
        m.position.y = at.y + 0.6;
        m.rotation.set(0.4, Math.atan2(at.x - from.x, at.z - from.z), -1.3 + e * 2.9);
        m.scale.setScalar(0.85 + 0.28 * Math.sin(Math.PI * t));
      });
      pulse(at, '#b87cff', 1.85, 0.44, true);
    } else {
      layer(at, sword.build(), 0.92, (m, t, e) => {
        m.position.y = at.y + 1.45 + (1 - e) * 3.4;
        m.rotation.set(0.18, t * 2.8, Math.PI);
        m.scale.setScalar(0.35 + 0.75 * e);
      });
      pulse(at, '#78d8ff', 2.0, 0.66);
      pulse(at, '#ff98f0', 1.3, 0.5);
    }
    return;
  }

  // ── Delayed Blast Fireball (bead cast) & Detonate Fireball (supernova!) ──
  if (action === 'delayedBlastFireball') {
    const bead = new SpellGeometry();
    bead.piece(new THREE.IcosahedronGeometry(0.42, 1), '#fff6b0');
    bead.piece(new THREE.TorusGeometry(0.72, 0.04, 5, 24).rotateX(Math.PI / 2), '#ff8c18');
    bead.piece(new THREE.TorusGeometry(0.92, 0.03, 5, 24).rotateY(0.8), '#ff4010');
    layer(at, bead.build(), 0.86, (m, t, e) => {
      m.position.y = at.y + 1.15;
      m.rotation.set(t * 2.2, t * 3.6, 0);
      m.scale.setScalar(0.25 + 0.85 * e + 0.14 * Math.sin(t * 16));
    });
    pulse(at, '#ff7818', Math.max(1.8, r * 0.55), 0.72);
    return;
  }

  if (action === 'detonateFireball') {
    const br = THREE.MathUtils.clamp(r, 2.5, 16);
    pulse(at, '#fff6c0', br * 1.15, 0.62);
    pulse(at, '#ff4e12', br, 0.92);
    const dome = new THREE.SphereGeometry(br, 28, 12, 0, TAU, 0, Math.PI / 2);
    layer(at, dome, 0.98, (m, t, e) => {
      m.material.color.set(t < 0.35 ? '#ffe878' : '#ff4a0e');
      m.material.opacity = 0.58 * (1 - t * t);
      m.scale.set(0.15 + 0.92 * e, 0.2 + 0.95 * e, 0.15 + 0.92 * e);
    });
    const shrapnel = new SpellGeometry();
    for (let i = 0; i < 32; i++) {
      const a = i * 2.39996;
      const d = br * (0.35 + 0.62 * ((i % 7) / 6));
      shrapnel.stroke(new V(0, 0.6, 0), polar(a, d, 0.4 + (i % 5) * 0.85), 0.075, i % 3 === 0 ? '#fff6be' : '#ff5810');
    }
    layer(at, shrapnel.build(), 0.78, (m, t, e) => {
      m.scale.setScalar(0.1 + 1.05 * e);
      m.rotation.y = t * 0.9;
    });
    return;
  }

  // ── Power Word Fortify: imperial golden bastion links + shield domes for up to 6 allies ──
  if (action === 'powerWordFortify') {
    pulse(from, '#ffe070', 2.8, 0.68);
    for (const p of targets.slice(0, 6)) {
      if (from.distanceToSquared(p) > 0.25) {
        const arcGeo = new SpellGeometry();
        let prev = new V();
        const d = p.clone().sub(from);
        for (let s = 1; s <= 10; s++) {
          const u = s / 10;
          const pt = d
            .clone()
            .multiplyScalar(u)
            .addScaledVector(UP, Math.sin(u * Math.PI) * 1.45);
          arcGeo.stroke(prev, pt, 0.045, s % 2 ? '#ffe478' : '#fffbe0');
          prev = pt;
        }
        layer(from, arcGeo.build(), 0.66, (m, t) => {
          m.material.opacity = 0.85 * (1 - t * t);
        });
      }
      const ward = new SpellGeometry();
      ward.piece(new THREE.TorusGeometry(0.92, 0.045, 5, 6).rotateX(Math.PI / 2).translate(0, 0.25, 0), '#ffe066');
      ward.piece(new THREE.TorusGeometry(0.76, 0.036, 5, 6).rotateX(Math.PI / 2).translate(0, 1.55, 0), '#fff4c2');
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        ward.stroke(polar(a, 0.92, 0.25), polar(a, 0.76, 1.55), 0.032, '#ffd858');
      }
      layer(p, ward.build(), 0.92, (m, t, e) => {
        m.position.y = p.y - 0.1 + 0.18 * e;
        m.rotation.y = t * 2.2;
        m.scale.setScalar(0.35 + 0.72 * e);
      });
      pulse(p, '#ffe878', 1.75, 0.64);
    }
    return;
  }

  // ── Conjure Celestial / Move Celestial: cathedral radiant column + winged light arcs ──
  if (action === 'conjureCelestial' || action === 'moveCelestial') {
    const isMove = action === 'moveCelestial';
    const cr = THREE.MathUtils.clamp(r, 1.8, 8);
    const pillar = new SpellGeometry();
    pillar.piece(new THREE.CylinderGeometry(cr * 0.72, cr * 0.88, 10.5, 18, 1, true).translate(0, 5.25, 0), '#ffd95e');
    pillar.piece(new THREE.CylinderGeometry(cr * 0.34, cr * 0.42, 10.5, 14, 1, true).translate(0, 5.25, 0), '#fffde8');
    for (const s of [-1, 1]) {
      pillar.piece(
        new THREE.OctahedronGeometry(0.45)
          .scale(0.18, 2.2, 1.1)
          .rotateZ(s * -0.45)
          .translate(s * (cr * 0.78), 3.4, 0),
        '#fff6c4',
      );
    }
    layer(isMove ? from : at, pillar.build(), isMove ? 0.68 : 0.96, (m, t, e) => {
      if (isMove) m.position.lerpVectors(from, at, e);
      m.rotation.y = t * 1.4;
      m.scale.set(0.5 + 0.55 * e, 0.35 + 0.72 * e, 0.5 + 0.55 * e);
      m.material.opacity = 0.55 * (1 - t * t);
    });
    pulse(at, '#ffe272', cr * 1.05, 0.78);
    return;
  }

  // ── Regenerate: emerald-gold ascending life spiral + blooming lotus seal ──
  if (action === 'regenerate') {
    for (const p of targets) {
      const helix = new SpellGeometry();
      for (const s of [0, 1]) {
        let prev = polar(s * Math.PI, 0.82, 0.1);
        for (let i = 1; i <= 18; i++) {
          const u = i / 18;
          const q = polar(s * Math.PI + u * TAU * 1.8, 0.82 * (1 - 0.3 * u), u * 2.4);
          helix.stroke(prev, q, 0.042, s === 0 ? '#42ff96' : '#ffe878');
          prev = q;
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        helix.piece(
          new THREE.BoxGeometry(0.08, 0.34, 0.08).translate(
            Math.cos(a) * 0.72,
            1.15 + (i % 2) * 0.25,
            Math.sin(a) * 0.72,
          ),
          '#e8ffbe',
        );
        helix.piece(
          new THREE.BoxGeometry(0.32, 0.08, 0.08).translate(
            Math.cos(a) * 0.72,
            1.15 + (i % 2) * 0.25,
            Math.sin(a) * 0.72,
          ),
          '#e8ffbe',
        );
      }
      layer(p, helix.build(), 0.96, (m, t, e) => {
        m.position.y = p.y - 0.15 + t * 0.55;
        m.rotation.y = t * 2.9;
        m.scale.setScalar(0.3 + 0.8 * e);
      });
      pulse(p, '#48ff98', 1.85, 0.72);
      pulse(p, '#ffea80', 1.3, 0.56);
    }
    return;
  }

  // ── Divine Word: booming golden voice-of-god harmonic shockwave + radiant target smites ──
  if (action === 'divineWord') {
    const wr = THREE.MathUtils.clamp(r, 4, 14);
    for (let i = 0; i < 3; i++) {
      pulse(from, i === 0 ? '#ffffff' : i === 1 ? '#ffe066' : '#7ae8ff', wr * (0.6 + i * 0.22), 0.56 + i * 0.18);
    }
    const word = new SpellGeometry();
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      word.stroke(polar(a, 0.6, 1.4), polar(a, wr * 0.95, 0.35), 0.068, i % 2 ? '#fffbe0' : '#ffcf48');
    }
    word.piece(new THREE.CylinderGeometry(0.55, 1.4, 9.5, 12, 1, true).translate(0, 4.75, 0), '#fff5c0');
    layer(from, word.build(), 0.92, (m, t, e) => {
      m.rotation.y = t * 1.1;
      m.scale.set(0.18 + 0.9 * e, 0.4 + 0.65 * e, 0.18 + 0.9 * e);
      m.material.opacity = 0.76 * (1 - t * t);
    });
    for (const p of points.slice(0, 8)) {
      const smite = new THREE.CylinderGeometry(0.28, 0.46, 5.2, 8, 1, true).translate(0, 2.6, 0);
      layer(p, smite, 0.58, (m, t, e) => {
        m.material.color.set('#ffe478');
        m.material.opacity = 0.56 * (1 - t * t);
        m.scale.set(0.4 + 0.6 * e, 1, 0.4 + 0.6 * e);
      });
    }
    return;
  }

  // ── Dragon Crimson Fire Breath ──
  if (action === 'crimsonFireBreath' || action === 'fireBreath') {
    const axis = at.clone().sub(from).setY(0);
    if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
    const align = safeAlign(axis) ?? new THREE.Quaternion();
    const len = THREE.MathUtils.clamp(Math.max(r, from.distanceTo(at)), 4, 24);
    const g = new SpellGeometry();
    for (let i = 1; i <= 96; i++) {
      const u = Math.sqrt(i / 96);
      const p = polar(i * 2.39996, len * u * 0.48 * (((i * 17) % 23) / 23), len * u);
      g.piece(
        new THREE.IcosahedronGeometry(0.18 + u * 0.52, 0).translate(p.x, p.y, p.z),
        i % 4 === 0 ? '#fff4a8' : i % 2 ? '#ff6410' : '#c8160c',
      );
    }
    layer(from, g.build(), 0.92, (m, t, e) => {
      m.quaternion.copy(align);
      m.scale.setScalar(0.06 + 0.96 * e);
      m.material.opacity = 0.78 * (1 - t * 0.48);
    });
    layer(
      from,
      new THREE.ConeGeometry(len * 0.48, len, 24, 1, true).rotateZ(Math.PI).translate(0, len * 0.5, 0),
      0.86,
      (m, t, e) => {
        m.quaternion.copy(align);
        m.scale.setScalar(0.08 + 0.94 * e);
        m.material.color.set('#ff4e14');
        m.material.opacity = 0.24 * (1 - t * t);
      },
    );
    return;
  }

  // ── Storm Giant Tempest Greatsword / Flurry / Thunderclap Wave ──
  if (action === 'tempestGreatsword' || action === 'tempestFlurry' || action === 'thunderclapWave') {
    if (action === 'thunderclapWave') {
      const wr = THREE.MathUtils.clamp(r, 3, 14);
      pulse(from, '#60e6ff', wr, 0.64);
      pulse(from, '#ffe066', wr * 0.72, 0.52);
      const shock = new SpellGeometry();
      for (let i = 0; i < 16; i++) {
        const a = (i * TAU) / 16;
        shock.stroke(polar(a, 0.6, 0.8), polar(a + 0.15, wr * 0.92, 0.5), 0.065, i % 2 ? '#e8ffff' : '#40c8ff');
      }
      layer(from, shock.build(), 0.68, (m, t, e) => {
        m.rotation.y = t * 2.4;
        m.scale.setScalar(0.2 + 0.88 * e);
      });
      return;
    }
    const arc = new SpellGeometry();
    arc.piece(new THREE.TorusGeometry(2.1, 0.15, 5, 28, Math.PI * 1.1).rotateZ(-0.45), '#38dcff');
    arc.piece(new THREE.TorusGeometry(2.25, 0.07, 4, 28, Math.PI).rotateZ(-0.4), '#f0ffff');
    layer(
      at,
      arc.build(),
      0.46,
      (m, _t, e) => {
        m.rotateZ(-1.4 + e * 2.7);
        m.scale.setScalar(0.55 + 0.72 * e);
      },
      true,
    );
    pulse(at, '#68e8ff', 1.9, 0.44, true);
    return;
  }

  // ── Adult Crimson Dragon Rend / Rend Combo ──
  if (action === 'crimsonRend' || action === 'crimsonRendCombo') {
    const rend = new SpellGeometry();
    for (const s of [-1, 0, 1]) {
      rend.stroke(new V(s * 0.34, -0.68, 0), new V(s * 0.16 + 0.42, 0.68, 0), 0.072, s === 0 ? '#fff098' : '#ff3014');
    }
    layer(
      at,
      rend.build(),
      0.48,
      (m, t, e) => {
        m.scale.setScalar(0.6 + 0.85 * e);
        m.rotateZ(t * 0.6);
      },
      true,
    );
    pulse(at, '#ff4e14', 1.8, 0.46, true);
    return;
  }

  // ── Storm Giant Lightning Strike ──
  if (action === 'lightningStrike') {
    const sky = at.clone().add(new V(0, 12.5, 0));
    const delta = at.clone().sub(sky);
    for (let j = 0; j < 2; j++) {
      layer(sky, lightningBolt(delta, j * 5 + 1, j ? 0.065 : 0.14, '#44b8ff', '#eeffff'), 0.72, (m, t) => {
        m.material.opacity = Math.max(0, (1 - t * 1.15) * (j ? 0.72 : 1) * (0.75 + 0.25 * Math.cos(t * 48)));
      });
    }
    pulse(at, '#60e6ff', Math.max(2.6, r), 0.66);
    pulse(at, '#ffffff', 1.8, 0.42, true);
    return;
  }

  // ── Starspawn Beholder Eye Rays (single or volley) ──
  if (action in EYE_RAY_PALETTES) {
    const [primary, core] = EYE_RAY_PALETTES[action] as [string, string];
    const rayTargets = action === 'eyeRayVolley' ? targets.slice(0, 3) : [at];
    for (const [ri, rt] of rayTargets.entries()) {
      const delta = rt.clone().sub(from);
      const len = delta.length();
      const align = safeAlign(delta);
      const [rp, rc] =
        action === 'eyeRayVolley'
          ? ([
              ['#2eff62', '#d8ffc6'],
              ['#52e6ff', '#e4ffff'],
              ['#c852ff', '#ffe0ff'],
            ][ri % 3] as [string, string])
          : [primary, core];
      if (align && len > 1e-5) {
        const beam = new SpellGeometry();
        beam.stroke(new V(), new V(0, len, 0), 0.09, rp);
        beam.stroke(new V(), new V(0, len, 0), 0.036, rc);
        const mat = layer(from, beam.build(), 0.54, (m, t) => {
          m.quaternion.copy(align);
          m.scale.set(0.6 + 0.5 * Math.sin(Math.PI * t), Math.min(1, 0.1 + t * 9), 0.6 + 0.5 * Math.sin(Math.PI * t));
          m.material.opacity = 1 - t * t;
        });
        if (action === 'enervationRay' || action === 'eyeRayEnervation') mat.blending = THREE.NormalBlending;
      }
      pulse(rt, rp, 1.55, 0.48, true);
    }
    return;
  }

  // ── Antimagic Cone / Frightful Presence / Wing Attack ──
  if (
    action === 'antimagicCone' ||
    action === 'antimagicConeSweep' ||
    action === 'frightfulPresence' ||
    action === 'wingAttack' ||
    action === 'crimsonWingAttack'
  ) {
    const isAnti = action === 'antimagicCone' || action === 'antimagicConeSweep';
    const isFear = action === 'frightfulPresence';
    const col = isAnti ? '#9a68ff' : isFear ? '#ff1c38' : '#ffe0a8';
    const ringR = THREE.MathUtils.clamp(r, 3, 14);
    pulse(from, col, ringR, 0.72);
    const crown = new SpellGeometry();
    for (let i = 0; i < 18; i++) {
      const a = (i * TAU) / 18;
      crown.stroke(
        polar(a, 0.8, 0.5),
        polar(a + (isAnti ? 0.25 : 0), ringR * 0.88, isFear ? 1.8 : 0.9),
        0.068,
        i % 2 ? col : '#fff2f0',
      );
    }
    layer(from, crown.build(), 0.78, (m, t, e) => {
      m.rotation.y = t * (isAnti ? -1.4 : 2.2);
      m.scale.setScalar(0.18 + 0.86 * e);
    });
    return;
  }

  // ── Zombie Slam & Vampire Dread Lord: Bite, Claw, Combo & Shadow Dash ──
  if (action === 'zombieSlam') {
    const slam = new SpellGeometry();
    for (const s of [-1, 1]) {
      slam.stroke(new V(s * 0.25, -0.35, 0), new V(s * -0.1, 0.45, 0), 0.06, '#58e078');
    }
    layer(
      at,
      slam.build(),
      0.42,
      (m, _t, e) => {
        m.scale.setScalar(0.5 + 0.7 * e);
      },
      true,
    );
    pulse(at, '#38b858', 1.25, 0.4, true);
    return;
  }
  const slashGeo = new SpellGeometry();
  const isDash = action === 'shadowDash';
  const isBite = action === 'vampireBite' || action === 'vampireCombo';
  if (isDash) {
    const wake = new SpellGeometry();
    for (let i = 0; i < 12; i++) {
      const u = i / 11;
      const p = from.clone().lerp(at, u).sub(from);
      wake.piece(
        new THREE.OctahedronGeometry(0.16).scale(2.2, 0.5, 0.7).translate(p.x, p.y + Math.sin(i * 1.9) * 0.45, p.z),
        i % 2 ? '#c41432' : '#24081e',
      );
    }
    const wm = layer(from, wake.build(), 0.6, (m, t, e) => {
      m.scale.setScalar(0.6 + 0.55 * e);
      m.material.opacity = 0.78 * (1 - t * t);
    });
    wm.blending = THREE.NormalBlending;
    pulse(at, '#c81838', 1.65, 0.46);
    return;
  }
  if (isBite && from.distanceToSquared(at) > 0.25) {
    const drain = new SpellGeometry();
    drain.stroke(new V(), from.clone().sub(at), 0.055, '#d81634');
    layer(at, drain.build(), 0.52, (m, t) => {
      m.material.opacity = 0.86 * (1 - t * t);
    });
  }
  for (const s of [-1, 0, 1]) {
    slashGeo.stroke(new V(s * 0.28, -0.55, 0), new V(s * 0.14 + 0.35, 0.55, 0), 0.055, s === 0 ? '#ffe0e4' : '#d81634');
  }
  layer(
    at,
    slashGeo.build(),
    0.46,
    (m, t, e) => {
      m.scale.setScalar(0.55 + 0.78 * e);
      m.rotateZ(t * 0.8);
    },
    true,
  );
  pulse(at, '#c81634', 1.45, 0.44, true);
}
