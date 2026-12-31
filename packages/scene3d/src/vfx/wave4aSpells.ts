import * as THREE from 'three';
import type { HighCast } from './highSpells';
import { crossLight, type SpellLayer } from './signatureSpells';
import { iris, rippleDome } from './spectacle';
import { SpellGeometry, TAU } from './spellGeometry';
import { grasp, shower } from './spellShapes';

export const WAVE4A_SPELLS = new Set([
  'dragonCompanion',
  'conjureVolley',
  'swiftQuiver',
  'telekineticMaster',
  'seeming',
  'meteorSwarm',
  'timeStop',
  'powerWordKill',
  'powerWordHeal',
  'massHeal',
  'wish',
  'foresight',
  'psychicScream',
  'weird',
  'stormOfVengeance',
  'truePolymorph',
  'bladeOfDisaster',
]);

/** Borrowed, immutable unit shapes. AnimeCombat owns these through scene teardown. */
export interface Wave4aPool {
  wave(): THREE.BufferGeometry;
  sphere(): THREE.BufferGeometry;
}

const V = THREE.Vector3;
const Z = new V(0, 0, 1);
const { clamp } = THREE.MathUtils;
const unit = (t: number) => clamp(t, 0, 1);
const polar = (a: number, r: number, y = 0) => new V(r * Math.cos(a), y, r * Math.sin(a));
const jewel = (x: number, y: number, z = x) => new THREE.OctahedronGeometry().scale(x, y, z);
const valid = (p: THREE.Vector3) => !!p && p.lengthSq() < 1e12;
const gold = '#ffb537',
  ivory = '#fff2b1',
  lilac = '#ce6eff',
  ice = '#91faff';

function spectralArrow(g: SpellGeometry, tip: THREE.Vector3, direction: 1 | -1) {
  const { x, y, z } = tip;
  const tail = new V(x, y - direction * 1.24, z);
  g.stroke(tip, tail, 0.035, ivory);
  g.piece(jewel(0.13, 0.22, 0.09).translate(x, y - direction * 0.22, z), '#57ffcb');
  for (const s of [-1, 1]) g.stroke(tail, new V(x + s * 0.13, tail.y - direction * 0.22, z), 0.055, gold);
}

/** Broken arcs and three different engraved glyphs in the XY plane. */
function zodiac(r: number, ink: string, light: string) {
  const g = new SpellGeometry();
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    const p = (x: number, y: number) => new V(r * (1 + x), y * r, 0).applyAxisAngle(Z, a);
    g.piece(new THREE.RingGeometry(r * 1.13, r * 1.17, 5, 1, a - 0.19, 0.38), ink);
    g.stroke(p(-0.1, 0), p(0.1, 0), r * 0.021, light);
    for (const s of [-1, 1]) {
      g.stroke(p(i % 3 === 0 ? -0.07 : 0.08, s * 0.077), p(0, 0), r * 0.018, ink);
      if (i % 3 === 2) g.stroke(p(-0.09, 0), p(0, s * 0.077), r * 0.018, light);
    }
  }
  return g.build();
}

function fracture(g: SpellGeometry, a: THREE.Vector3, b: THREE.Vector3, seed: number, color: string) {
  let prev = a;
  const w = Math.min(0.46, a.distanceTo(b) * 0.1);
  for (let i = 1; i <= 10; i++) {
    const p = a.clone().lerp(b, i / 10);
    if (i !== 10) p.addScaledVector(polar(i * 3.71 + seed, 1, Math.sin(i * 5 + seed)), w);
    g.stroke(prev, p, i % 3 ? 0.058 : 0.086, i % 3 ? color : '#ffeaff');
    if (i === 3 || i === 6) {
      let fork = p;
      for (let j = 1; j <= 4; j++) {
        const next = p.clone().add(polar(seed + i + 0.22 * Math.sin(4 * j), j * 0.39, -0.27 * j));
        g.stroke(fork, next, 0.048 - 0.009 * j, j === 1 ? '#ffffff' : color);
        fork = next;
      }
    }
    prev = p;
  }
}

/** Shared by the ninth-circle spells and capstones. Delays live on the particle clock, not timers. */
export function timedLayers(action: string, paint: SpellLayer, rate = 1, reducedMotion = false) {
  const speed = Number.isFinite(rate) ? clamp(rate, 0.1, 8) : 1;
  return function layer(
    name: string,
    origin: THREE.Vector3,
    shape: THREE.BufferGeometry,
    start: number,
    end: number,
    pose: Parameters<SpellLayer>[3],
    billboard = false,
    glow = false,
  ) {
    const nameTag = `vfx:${action}:${name}`;
    const mat = paint(
      origin,
      shape,
      end / speed,
      (m, clock) => {
        m.name = nameTag;
        const t = unit(((Number.isFinite(clock) ? clock : 0) * end - start) / (end - start));
        m.visible = (start === 0 || t > 0) && t < 1;
        if (!billboard) m.rotation.set(0, 0, 0);
        m.material.opacity = 0.92;
        // Keep contact timing and targeting cues, but crossfade a fixed pose instead of sweeping the arena.
        const phase = reducedMotion ? 0.38 : t;
        pose(m, phase, 1 - (1 - phase) ** 3);
        m.material.opacity *= reducedMotion ? 0.58 * (1 - t * t) : 1 - t ** 4;
      },
      billboard,
    );
    mat.toneMapped = true;
    mat.side = THREE.FrontSide;
    mat.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    return mat;
  };
}

/** The descending beam, three independent gimbals and rain use just five draws. */
export function heavens(layer: ReturnType<typeof timedLayers>, floor: THREE.Vector3) {
  const light = new SpellGeometry(),
    stars = new SpellGeometry();
  const spectrum = [gold, ice, lilac, '#ff84ae', ivory];
  light.piece(new THREE.CylinderGeometry(0.23, 0.6, 22, 16, 1, true).translate(0, 11, 0), ivory);
  for (let i = 0; i < 80; i++) {
    const a = 2.4 * i,
      r = 1.2 + Math.sqrt(i / 80) * 8,
      ink = spectrum[i % 5] as string;
    if (i < 14) light.shard(0.91 * Math.cos(a), 10, 0.91 * Math.sin(a), 0.076, 10, ink, ivory);
    const x = r * Math.cos(a),
      z = r * Math.sin(a),
      y = i % 9;
    stars.shard(x, y, z, 0.043, 0.22 + (i % 3) * 0.18, ink, ivory);
    stars.shard(x, y, z, 0.025, 0.15, ivory, ink, Math.PI / 2);
  }
  layer(
    'zenith',
    floor,
    light.build(),
    0,
    1.32,
    (m, t) => {
      const w = 0.16 + Math.sin(Math.PI * t) ** 0.65;
      m.position.y = floor.y + 12 * (1 - unit(t * 5)) ** 2;
      m.scale.set(w, 1, w);
      m.rotation.y = 1.6 * t;
      m.material.opacity = 0.43 * (1 - t * t);
    },
    false,
    true,
  );
  for (let i = 0; i < 3; i++) {
    const sign = i === 1 ? -1 : 1;
    layer(
      `orison:${i}`,
      floor,
      iris(i === 1 ? ice : gold, 8 + i * 4),
      i * 0.075,
      1.43,
      (m, t, e) => {
        m.position.y = floor.y + 0.28 + i * 1.68 + 2 * (1 - e) + t * t;
        m.rotation.set(-Math.PI / 2 + sign * 0.27, 0.44 * i, sign * t * (2.9 + i), 'YXZ');
        m.scale.setScalar((0.16 + e) * (3.1 - i * 0.58));
      },
      false,
      true,
    ).side = THREE.DoubleSide;
  }
  layer(
    'starfall',
    floor,
    stars.build(),
    0.12,
    1.46,
    (m, t, e) => {
      m.position.y = floor.y + 4 - 10 * t;
      m.scale.set(0.06 + e, 1, 0.06 + e);
      m.rotation.y = 0.41 * t;
      m.material.opacity = 0.76 + 0.21 * Math.sin(t * 23);
    },
    false,
    true,
  );
}

/** Roman chapter ring and 48 teeth, engraved directly into the XY face. */
function clockwork() {
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(1.02, 1.057, 96), gold);
  for (let i = 0; i < 48; i++) {
    const a = (i * TAU) / 48;
    g.piece(new THREE.RingGeometry(1.04, 1.11, 3, 1, a, 0.074), i % 4 ? gold : ivory);
  }
  for (const [i, text] of ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].entries()) {
    const a = (-i * TAU) / 12;
    for (const [j, glyph] of [...text].entries()) {
      const x = (j - (text.length - 1) / 2) * 0.067;
      const p = (u: number, v: number) => new V(x + u, 0.936 + v, 0).applyAxisAngle(Z, a);
      if (glyph === 'I') g.stroke(p(0, -0.054), p(0, 0.054), 0.009, ivory);
      else
        for (const s of [-1, 1]) g.stroke(p(s * 0.026, 0.054), p(glyph === 'V' ? 0 : -s * 0.026, -0.054), 0.009, ivory);
    }
  }
  return g.build();
}

/** Seconds after release, also used to schedule presenter contact and lighting. */
export const meteorImpact = (index: number) => 0.39 + 0.06 * index;

export function paintWave4aSpell(cast: HighCast, paint: SpellLayer, pool?: Wave4aPool) {
  const { action, from, at, speed: rate = 1, radius: size = 5 } = cast;
  if (!valid(from) || !valid(at) || !WAVE4A_SPELLS.has(action)) return;
  const layer = timedLayers(action, paint, rate, cast.reducedMotion);
  const radius = Number.isFinite(size) ? clamp(size, 2.5, 14) : 5;
  const points = cast.targets?.slice(0, action === 'seeming' ? 30 : 10).filter(valid) ?? [];
  if (!points.length) points.push(at);
  // The generic high-spell presenter passes either a ground position or a chest anchor.
  const feet = (p: THREE.Vector3) =>
    new V(p.x, p.y > 0.5 && Math.abs(from.y - p.y) < 0.75 ? Math.max(0, p.y - 1.05) : p.y, p.z);
  // Preserve the actual height of point-targeted zones on balconies and raised terrain.
  const groundCast =
    action === 'meteorSwarm' ||
    action === 'stormOfVengeance' ||
    action === 'weird' ||
    action === 'bladeOfDisaster' ||
    action === 'dragonCompanion' ||
    action === 'conjureVolley';
  const floor =
    (action === 'wish' || action === 'timeStop') && cast.ground && valid(cast.ground)
      ? cast.ground
      : groundCast
        ? at.clone()
        : feet(at);
  const center = at.clone();
  if (groundCast || at.y === 0) center.y += 1.05;
  const sphere = () => pool?.sphere() ?? new THREE.IcosahedronGeometry(1, 1);
  function ring(name: string, p: THREE.Vector3, r: number, ink: string, start: number, end: number) {
    const band = pool?.wave() ?? new THREE.RingGeometry(0.91, 1, 36);
    const color = new THREE.Color(ink);
    layer(
      name,
      p,
      band,
      start,
      end,
      (m, t, e) => {
        m.rotation.x = -Math.PI / 2;
        m.position.y = p.y + 0.085 + t * 0.08;
        m.scale.setScalar(0.12 + r * e);
        m.material.color.copy(color);
        m.material.opacity = 0.52 * (1 - t);
      },
      false,
      true,
    );
  }
  function stars(p: THREE.Vector3, r: number, kind: 'motes' | 'prism') {
    layer(
      'stardust',
      p,
      shower(r, kind),
      0.03,
      1.24,
      (m, t, e) => {
        m.position.y = p.y + t * 1.55;
        m.rotation.y = -1.32 * t;
        m.scale.setScalar(0.34 + 0.78 * e);
        m.material.opacity = 0.51 + 0.3 * Math.sin(17 * t);
      },
      false,
      true,
    );
  }

  if (action === 'dragonCompanion') {
    const bond = new SpellGeometry();
    const delta = center.clone().sub(from);
    bond.stroke(new V(), delta, 0.045, gold);
    bond.piece(jewel(0.17, 0.34).translate(delta.x, delta.y, delta.z), ice);
    layer('bond', from, bond.build(), 0, 0.65, (m, t) => {
      m.scale.setScalar(0.02 + 0.98 * unit(t * 3));
    });
    for (const s of [-1, 1]) {
      const wing = new SpellGeometry();
      const wrist = new V(s * 0.94, 1.35, 0);
      wing.stroke(new V(), wrist, 0.075, gold);
      let prev = new V();
      for (let i = 0; i < 5; i++) {
        const tip = new V(s * (0.66 + 0.42 * i), -0.57 + 0.105 * i * i, 0);
        wing.stroke(wrist, tip, 0.044, ice);
        const notch = prev.clone().lerp(tip, 0.5).lerp(wrist, 0.19);
        wing.stroke(prev, notch, 0.035, lilac);
        wing.stroke(notch, tip, 0.035, lilac);
        prev = tip;
      }
      layer(
        `wing:${s}`,
        center,
        wing.build(),
        0.2,
        1.12,
        (m, t, e) => {
          m.scale.set(0.08 + e, 0.24 + e, 1);
          m.rotateZ(s * (0.47 - 0.76 * Math.sin(Math.PI * t)));
          m.position.y = center.y + t;
        },
        true,
      );
    }
    ring('summon', floor, 2.2, ice, 0.2, 1.07);
    return;
  }

  if (action === 'conjureVolley') {
    for (let j = 0; j < 3; j++) {
      const arrows = new SpellGeometry();
      const hits = new SpellGeometry();
      for (let i = 0; i < 16; i++) {
        const n = i * 3 + j;
        const p = polar(n * 2.4, radius * Math.sqrt(n / 48), 0.08);
        spectralArrow(arrows, p, -1);
        hits.piece(new THREE.RingGeometry(0.24, 0.33, 8).rotateX(-Math.PI / 2).translate(p.x, p.y, p.z), ice);
      }
      const impact = 0.42 + j * 0.17;
      layer(`volley:${j}`, floor, arrows.build(), impact - 0.42, impact + 0.11, (m, t) => {
        m.position.y = floor.y + 7 * (1 - unit((t * 0.53) / 0.42) ** 2);
      });
      layer(`impacts:${j}`, floor, hits.build(), impact, impact + 0.36, (m, t) => {
        m.material.opacity = 1 - t;
      });
    }
    ring('perimeter', floor, radius, '#59ffc8', 0, 0.82);
    return;
  }

  if (action === 'swiftQuiver') {
    const arrows = new SpellGeometry();
    for (let i = 0; i < 8; i++) spectralArrow(arrows, polar((i * TAU) / 8, 0.82, 1.65 + 0.26 * (i % 2)), 1);
    layer('quiver', floor, arrows.build(), 0, 1.03, (m, t, e) => {
      m.rotation.y = 3.8 * e;
      m.scale.set(1.7 - e, 0.1 + e, 1.7 - e);
      m.position.y = floor.y + 2.2 * t ** 4;
    });
    ring('nock', floor, 1.35, gold, 0, 0.67);
    return;
  }

  if (action === 'telekineticMaster') {
    const tether = new SpellGeometry();
    const d = center.clone().sub(from);
    for (const s of [-1, 1]) {
      const mid = d
        .clone()
        .multiplyScalar(0.5)
        .add(new V(0, s * 0.38, 0));
      tether.stroke(new V(), mid, 0.04, lilac);
      tether.stroke(mid, d, 0.04, ice);
    }
    layer('tether', from, tether.build(), 0, 0.78, (m, t) => {
      m.scale.setScalar(0.02 + 0.98 * unit(t * 4));
    });
    layer('grip', center, grasp(), 0.18, 1.06, (m, _t, e) => {
      m.scale.set(2.2 - e, 0.28 + e, 2.2 - e);
      m.rotation.y = e * 1.4;
      m.position.y = center.y - 0.6 + e;
    });
    return;
  }

  if (action === 'seeming') {
    // Batch the two halves separately so they can slide together over every ally at once.
    for (const s of [-1, 1]) {
      const masks = new SpellGeometry();
      for (const p of points) {
        const q = p.clone().sub(at);
        const x = q.x + s * 0.21;
        masks.piece(
          jewel(0.33, 0.42, 0.14)
            .rotateZ(-s * 0.56)
            .translate(x, q.y, q.z),
          lilac,
        );
        masks.piece(
          jewel(0.16, 0.054, 0.17)
            .rotateZ(s * 0.36)
            .translate(x, q.y, q.z),
          '#27143c',
        );
        masks.piece(
          jewel(0.09, 0.29, 0.05)
            .rotateZ(-s * 0.41)
            .translate(x + s * 0.23, q.y + 0.28, q.z),
          gold,
        );
      }
      layer(`masks:${s}`, at, masks.build(), 0, 1.18, (m, t, e) => {
        m.position.x = at.x + s * (1 - unit(e * 1.2));
        m.position.y = at.y + 0.4 + 0.64 * e + 0.54 * t ** 4;
        m.scale.y = 1;
      });
    }
    return;
  }

  if (action === 'meteorSwarm') {
    const spread = Math.max(3, radius);
    const centers = cast.centers?.slice(0, 4).filter(valid) ?? [];
    // A single draw marks every chosen zone on the ground during the descent.
    if (centers.length) {
      const preview = new SpellGeometry();
      for (const p of centers) {
        const q = p.clone().sub(floor);
        preview.shard(q.x, q.y + 4, q.z, 0.14, 4, '#ff1434', '#ffcb58');
        for (let i = 0; i < 8; i++) {
          const a = (i * TAU) / 8,
            r = 1.48;
          preview.shard(q.x + r * Math.cos(a), q.y + 1.6, q.z + r * Math.sin(a), 0.076, 1.6, '#ed1531', '#ffb434');
          preview.piece(
            new THREE.RingGeometry(1.3, 1.48, 5, 1, a, 0.58).rotateX(-Math.PI / 2).translate(q.x, q.y + 0.09, q.z),
            '#ff422d',
          );
        }
        preview.piece(
          new THREE.RingGeometry(spread - 0.13, spread, 72).rotateX(-Math.PI / 2).translate(q.x, q.y + 0.07, q.z),
          '#ff9531',
        );
      }
      layer('preview', floor, preview.build(), 0, meteorImpact(centers.length - 1), (m, t) => {
        m.scale.y = 0.16 + 0.84 * unit(t * 5);
        m.material.opacity = 0.73 + 0.21 * Math.sin(14 * t);
      });
    }
    const coals = new SpellGeometry();
    // A legacy cast without a point list retains its simultaneous four-rock cluster.
    const count = centers.length || 4;
    const lastImpact = centers.length ? meteorImpact(count - 1) : 0.47;
    for (let i = 0; i < count; i++) {
      const impact = centers.length ? meteorImpact(i) : lastImpact;
      const a = 0.48 + (i * TAU) / count;
      const p = centers[i] ?? floor.clone().add(polar(a, spread * (i % 2 ? 0.57 : 0.4)));
      if (cast.reducedMotion) {
        ring(`shock:${i}`, p, spread, '#ffa432', impact, impact + 0.56);
        continue;
      }
      const fall = new V(-12 + 4.8 * Math.cos(a), 26, -6 + 4.8 * Math.sin(a));
      const meteor = new SpellGeometry();
      meteor.piece(new THREE.IcosahedronGeometry(0.86, 1).rotateX(a), '#ffad16');
      // Offset plates leave incandescent seams; cool streaks break the outer silhouette.
      for (let j = 0; j < 32; j++) {
        const angle = j * 2.4,
          r = 0.8 + (j % 4) * 0.12;
        if (j < 11)
          meteor.shard(
            0.78 * Math.cos(angle),
            0.37 * ((j % 3) - 1),
            0.78 * Math.sin(angle),
            0.31,
            0.59,
            '#591329',
            '#ff4e10',
            0.39,
          );
        const y = 1.7 + (j % 9) * 0.94;
        meteor.shard(
          Math.cos(angle) * r,
          y,
          Math.sin(angle) * r,
          j % 3 ? 0.052 : 0.22,
          0.74 + (j % 3),
          j % 3 ? '#ffae24' : '#572637',
          j % 3 ? '#fa2813' : '#36253c',
          0.067,
        );
      }
      for (let j = 0; j < 8; j++) {
        const h = 2.2 + (j % 3) * 1.2;
        meteor.piece(
          jewel(0.24, h * 0.52, 0.17)
            .rotateZ(-0.075)
            .translate(0.45, h * 0.41, 0)
            .rotateY((j * TAU) / 8),
          j % 2 ? '#ff4a0d' : '#ffba2d',
        );
      }
      meteor.piece(jewel(0.42, 3.62).translate(0, 2.95, 0), '#fff07b');
      const axis = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), fall.clone().normalize());
      layer(`meteor:${i}`, p, meteor.build(), 0, impact, (m, t) => {
        m.position.copy(p).addScaledVector(fall, (1 - t) * (1 + 0.26 * t));
        m.quaternion.copy(axis);
        m.rotateY(t * 3.7);
        // Keep the fire visible through the last frame of descent.
        m.material.opacity = 1 / Math.max(0.03, 1 - t ** 4);
        m.scale.set(1.18, 1.2 - 0.36 * t ** 6, 1.18);
      });
      const blast = new SpellGeometry();
      blast.piece(new THREE.IcosahedronGeometry(1.08).scale(1, 0.74, 1), '#ff4714');
      for (let j = 0; j < 11; j++) {
        const angle = j * 2.4;
        blast.piece(
          jewel(0.22, 1.12 + 0.26 * (j % 4))
            .rotateZ(-0.32 - (j % 3) * 0.31)
            .translate(0.77, 0.83, 0)
            .rotateY(angle),
          j % 2 ? '#ffd548' : '#bd1023',
        );
        const q = polar(angle, (0.25 + 0.07 * (j % 7)) * spread, 0.065)
          .add(p)
          .sub(floor);
        coals.piece(jewel(0.16, 0.054, 0.09).rotateY(angle).translate(q.x, q.y, q.z), j % 3 ? '#ff5813' : '#ffcb44');
      }
      layer(`eruption:${i}`, p, blast.build(), impact, impact + 0.56, (m, t, e) => {
        m.rotation.y = a + t * 0.6;
        m.scale.set(0.2 + e, 0.16 + 1.08 * Math.sin(Math.PI * e), 0.2 + e);
        m.material.opacity = 1 - t * t;
      });
      ring(`shock:${i}`, p, centers.length ? spread : spread * 0.57, '#ff7827', impact, impact + 0.62);
    }
    if (cast.reducedMotion) return;
    if (!centers.length) ring('aftershock', floor, spread * 1.1, '#ff3145', 0.54, 1.28);
    layer(
      'cinders',
      floor,
      coals.build(),
      lastImpact,
      1.44,
      (m, t) => {
        m.position.y = floor.y + 0.86 * Math.sin(Math.PI * unit(t * 2.3));
        m.material.opacity = 0.7 + 0.18 * Math.sin(26 * t);
      },
      false,
      true,
    );
    return;
  }

  if (action === 'timeStop') {
    const r = clamp(radius, 8, 12);
    const stop = (t: number) => Math.min(t, 0.39) + Math.max(0, t - 0.76);
    const face = new SpellGeometry();
    for (let i = 0; i < 60; i++) {
      const a = (i * TAU) / 60;
      face.piece(
        jewel(i % 5 ? 0.035 : 0.105, i % 5 ? 0.008 : 0.022, 0.011)
          .translate(0.79, 0, 0)
          .rotateZ(a),
        i % 5 ? gold : ivory,
      );
    }
    face.piece(new THREE.RingGeometry(0.697, 0.713, 48), gold);
    layer('dial', floor, face.build(), 0, 1.4, (m, _, e) => {
      m.position.y = floor.y + 0.09;
      m.rotation.x = -Math.PI / 2;
      m.scale.setScalar(r * (0.5 + 0.5 * unit(e * 1.8)));
    });
    layer('hours', floor, clockwork(), 0, 1.4, (m, t, e) => {
      m.position.y = floor.y + 0.115;
      m.rotation.set(-Math.PI / 2, 0, 1.1 * stop(t));
      m.scale.setScalar(r * (0.1 + 0.9 * unit(e * 1.55)));
    });
    layer(
      'escapement',
      floor,
      rippleDome(gold, ivory),
      0,
      1.4,
      (m, t) => {
        const u = stop(t),
          size = r * (0.05 + 1 - (1 - unit(u * 2.56)) ** 3);
        m.scale.set(size, size * 0.68, size);
        m.rotation.y = -u * 1.7;
        m.material.opacity = 0.37;
      },
      false,
      true,
    );
    ring('refraction', floor, r * 1.47, ice, 0.075, 0.86);
    for (const sign of [-1, 1]) {
      const length = sign < 0 ? 0.68 : 0.47;
      layer(
        `hand:${sign}`,
        floor,
        jewel(0.036, length * 0.62, 0.023).translate(0, length * 0.38, 0),
        0,
        1.4,
        (m, t) => {
          m.position.y = floor.y + 0.15;
          m.rotation.set(-Math.PI / 2, 0, sign + (sign < 0 ? -13 : -2.2) * stop(t));
          m.scale.setScalar(r);
          m.material.color.setHex(sign < 0 ? 0xfff2b1 : 0xffb537);
        },
      );
    }
    layer('stasis', floor, shower(r, 'motes'), 0, 1.4, (m, t) => {
      const u = stop(t);
      m.rotation.y = -u * 1.55;
      m.position.y = floor.y + 2 * u;
      m.scale.setScalar(0.6 + u);
    });
    ring('wave', floor, r * 1.45, gold, 0, 0.66);
    return;
  }

  if (action === 'powerWordKill' || action === 'bladeOfDisaster') {
    const kill = action === 'powerWordKill';
    const split = kill ? 0.32 : 0.15;
    const sigil = new SpellGeometry();
    if (kill) {
      const collapse = new SpellGeometry();
      collapse.piece(new THREE.RingGeometry(0.78, 1, 64), '#12071c');
      collapse.piece(new THREE.RingGeometry(0.74, 0.8, 64), '#ff1236');
      for (let i = 0; i < 24; i++) {
        const a = (i * TAU) / 24;
        collapse.shard(Math.cos(a), Math.sin(a), 0.01, 0.027, 0.29, '#320b21', gold, a - Math.PI / 2);
      }
      layer('implosion', floor, collapse.build(), 0, split, (m, t) => {
        m.rotation.set(-Math.PI / 2, 0, t * 1.6);
        m.position.y = floor.y + 0.09 + t * t;
        m.scale.setScalar(5.3 * (1 - t * t) + 0.04);
      });
      sigil.piece(new THREE.RingGeometry(0.71, 1.12, 12), '#14091a');
      sigil.piece(new THREE.RingGeometry(1.08, 1.12, 12).translate(0, 0, 0.04), gold);
      sigil.piece(new THREE.RingGeometry(0.77, 0.85, 32).translate(0, 0, 0.02), '#ff193f');
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        sigil.piece(jewel(0.09, 0.43, 0.04).translate(0, 0.86, 0.07).rotateZ(a), '#eb1445');
        sigil.piece(jewel(0.055, 0.8, 0.04).translate(0, 0.68, 0.02).rotateZ(a), '#390a21');
      }
    } else {
      sigil.piece(jewel(0.36, 2.82, 0.12), '#100821');
      for (const s of [-1, 1]) {
        sigil.stroke(new V(0, -2.82, 0), new V(s * 0.36, 0, 0), 0.053, s < 0 ? '#ff244b' : gold);
        sigil.stroke(new V(s * 0.36, 0, 0), new V(0, 2.82, 0), 0.058, s < 0 ? gold : lilac);
      }
    }
    layer(
      kill ? 'seal' : 'rift',
      center,
      sigil.build(),
      0,
      kill ? 0.39 : 0.85,
      (m, t, e) => {
        m.rotateZ(kill ? t * t * 2.8 : -0.71);
        if (kill) {
          m.position.y = center.y + 1.33 - 0.55 * t * t;
          m.scale.setScalar(0.08 + 1.27 * (1 - unit((t / 0.82) ** 3)));
        } else m.scale.set(0.05 + Math.sin(t * Math.PI), 0.05 + unit(2 * e), 1);
      },
      true,
    );
    layer(
      'flash',
      center,
      crossLight(kill ? '#ff1436' : lilac),
      split,
      split + 0.28,
      (m, t, e) => {
        m.rotateZ(kill ? 0 : -0.71);
        m.scale.set(0.22 + 0.55 * e, 0.23 + e, 1);
        m.material.opacity = 0.81 * (1 - t);
      },
      true,
      true,
    );
    const cut = new SpellGeometry();
    if (kill) {
      cut.shard(0, 0, 0, 0.17, 4.6, '#ff0022', '#fffecd', -0.81);
      cut.shard(0, 0, 0.04, 0.041, 3.8, ivory, gold, -0.81);
    } else
      for (const s of [-1, 1]) {
        const a = s * 1.57 - 1.31;
        cut.piece(new THREE.RingGeometry(1.44, 1.68, 40, 1, a, 2.62), '#ff1636');
        cut.piece(new THREE.RingGeometry(1.66, 1.73, 40, 1, a - 0.12, 2.81), gold);
      }
    layer(
      'sever',
      center,
      cut.build(),
      split,
      split + 0.42,
      (m, t, e) => {
        m.rotateZ(kill ? 0 : -1.32 + e * 3.47);
        m.scale.set(kill ? 1 - t : 0.12 + e, 0.16 + e, 1);
      },
      true,
      true,
    );
    const debris = new SpellGeometry();
    for (let i = 0; i < 22; i++) {
      const p = polar(i * 2.4, 1.24 + (i % 4) * 0.36, ((i % 5) - 2) * 0.58);
      debris.piece(
        jewel(0.095, 0.16 + (i % 3) * 0.09, 0.08)
          .rotateZ(i)
          .translate(p.x, p.y, p.z),
        i % 4 ? '#200d31' : kill ? gold : '#a24fff',
      );
    }
    layer('splinters', center, debris.build(), split, 0.95, (m, t, e) => {
      m.scale.setScalar(0.09 + e);
      m.rotation.y = t * 0.64;
      m.position.y = center.y + (kill ? 0.88 : 0) - t * t;
    });
    return;
  }

  if (action === 'massHeal' || action === 'powerWordHeal') {
    const mass = action === 'massHeal';
    const shafts = new SpellGeometry();
    const feathers = new SpellGeometry();
    let reach = mass ? Math.max(5, radius) : 2.7;
    for (const [j, target] of (mass ? points : [at]).entries()) {
      const p = feet(target).sub(floor);
      reach = Math.min(20, Math.max(reach, p.length() + 1));
      shafts.piece(
        new THREE.CylinderGeometry(0.28, mass ? 0.53 : 0.83, 7, 12, 1, true).translate(p.x, p.y + 3.5, p.z),
        '#ffbf40',
      );
      for (let i = 0; i < (mass ? 5 : 11); i++) {
        const q = polar(i * 2.4 + j, 0.63 + (i % 3) * 0.21, 0.18 + (i % 5) * 0.37).add(p);
        const a = q.clone().add(new V(0.16, 0.4, 0.06));
        feathers.stroke(q, a, 0.026, gold);
        for (const side of [-1, 1]) {
          const mid = q
            .clone()
            .lerp(a, 0.57)
            .add(new V(side * 0.093, 0, 0));
          feathers.piece(
            jewel(0.07, 0.21, 0.046)
              .rotateZ(-0.39 + 0.29 * side)
              .translate(mid.x, mid.y, mid.z),
            side < 0 ? ivory : '#ffd76c',
          );
        }
      }
    }
    layer(
      'columns',
      floor,
      shafts.build(),
      0,
      1.05,
      (m, t, e) => {
        m.scale.y = 0.08 + e;
        m.material.opacity = (mass ? 0.23 : 0.39) * (1 - t * t);
      },
      false,
      true,
    );
    layer('feathers', floor, feathers.build(), 0.04, 1.32, (m, t) => {
      m.position.y = floor.y + 2.15 * t;
      m.position.x = floor.x + 0.22 * Math.sin(8 * t);
    });
    ring('grace', floor, reach, gold, 0, 1.03);
    ring('echo', floor, reach * 0.92, ivory, 0.14, 1.19);
    stars(floor, reach * 0.69, 'motes');
    return;
  }

  if (action === 'wish' || action === 'foresight') {
    const wish = action === 'wish';
    const sky = (wish ? from : center).clone();
    sky.y += wish ? 1.5 : 1.2;
    if (wish) heavens(layer, floor);
    else
      layer(
        'orbit',
        sky,
        zodiac(1.05, gold, ivory),
        0,
        1.36,
        (m, t, e) => {
          m.rotateZ(-0.76 * t);
          m.scale.setScalar(0.09 + e);
        },
        true,
      ).side = THREE.DoubleSide;
    if (wish) {
      const prism = new SpellGeometry();
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        const p = polar(a, 0.69);
        prism.stroke(new V(0, 1.31, 0), p, 0.043, i % 2 ? gold : ivory);
        prism.stroke(new V(0, -1.1, 0), p, 0.043, i % 2 ? lilac : ice);
        prism.piece(
          jewel(0.15, 0.49, 0.13).rotateZ(-0.86).translate(0.49, 0.32, 0).rotateY(a),
          i % 2 ? ice : '#ff9fc4',
        );
      }
      layer('prism', sky, prism.build(), 0, 1.27, (m, t, e) => {
        const open = 0.06 + 0.95 * e + 1.42 * t ** 4;
        m.scale.set(open, 0.15 + e, open);
        m.rotation.y = 3.2 * t;
      });
      layer(
        'nova',
        sky,
        crossLight(gold),
        0.26,
        1.27,
        (m, t, e) => {
          m.rotateZ(t * 0.58);
          m.scale.setScalar(0.14 + e * (0.7 + 0.14 * Math.sin(14 * t)));
        },
        true,
        true,
      );
    } else {
      const eye = new SpellGeometry();
      eye.piece(new THREE.TorusGeometry(0.29, 0.057, 4, 24), gold);
      eye.piece(jewel(0.083, 0.23, 0.06), ivory);
      for (const s of [-1, 1]) {
        let prev = new V(-0.94, 0, 0);
        for (let i = 1; i <= 10; i++) {
          const p = new V(0.94 * (i / 5 - 1), s * Math.sin((Math.PI * i) / 10) * 0.45, 0);
          eye.stroke(prev, p, 0.052, gold);
          prev = p;
        }
      }
      layer(
        'eye',
        sky,
        eye.build(),
        0,
        1.36,
        (m, t, e) => {
          m.scale.set(0.28 + 0.72 * e, 0.04 + unit(e * 1.4) * unit((1 - t) * 6), 1);
        },
        true,
      );
    }
    stars(sky, 1.72, wish ? 'prism' : 'motes');
    return;
  }

  if (action === 'psychicScream' || action === 'weird') {
    const anchor = action === 'weird' ? floor : from;
    for (const sign of [-1, 1])
      layer(
        `mindquake:${sign}`,
        anchor,
        rippleDome(sign > 0 ? '#ff42c9' : '#7b3bff', lilac),
        sign > 0 ? 0.14 : 0,
        sign > 0 ? 1.13 : 0.84,
        (m, t, e) => {
          const size = (0.06 + e) * clamp(radius, 5, 12);
          m.scale.set(size, size * (0.64 + 0.15 * Math.sin(t * 12)), size);
          m.rotation.y = sign * t * 1.12;
          m.material.opacity = 0.71 * (1 - t * t);
        },
        false,
        true,
      );
  }
  if (action === 'psychicScream') {
    const arcs = new SpellGeometry();
    let reach = radius;
    for (const [i, p] of points.entries()) {
      const delta = p.clone().sub(from);
      reach = Math.min(16, Math.max(reach, delta.length()));
      fracture(arcs, new V(), delta, i, lilac);
      arcs.piece(jewel(0.18, 0.63, 0.16).translate(delta.x, delta.y, delta.z), '#ff78ed');
    }
    layer(
      'synapses',
      from,
      arcs.build(),
      0.04,
      0.76,
      (m, t) => {
        m.scale.setScalar(0.03 + 0.97 * unit(t * 5));
        m.material.opacity = 0.44 + 0.48 * Math.sin(t * 12) ** 2;
      },
      false,
      true,
    );
    layer('shock', from, sphere(), 0, 0.73, (m, t, e) => {
      m.scale.setScalar(0.14 + e * reach);
      m.material.color.setHex(0xaa42ff);
      m.material.opacity = 0.29 * (1 - t);
    });
    ring('echo', from, reach, '#c259ff', 0.11, 0.88);
    return;
  }

  if (action === 'weird' || action === 'stormOfVengeance') {
    const storm = action === 'stormOfVengeance';
    const r = clamp(radius, 3.6, 10);
    const spiral = new SpellGeometry();
    for (let j = 0; j < 3; j++) {
      const a = (j * TAU) / 3;
      let prev = polar(a, 0.21 * r, 0.21);
      for (let i = 1; i <= 24; i++) {
        const u = i / 24;
        const p = polar(a + u * 5.2, r * (0.21 + 0.79 * u), 0.21 + u * (storm ? 4.6 : 1.43));
        spiral.stroke(
          prev,
          p,
          (storm ? 0.09 : 0.056) * (1 + u),
          storm ? (i % 5 ? '#5f5ba7' : ice) : j % 2 ? '#992cf2' : '#cb164c',
        );
        prev = p;
      }
    }
    layer('vortex', floor, spiral.build(), 0, 1.42, (m, t, e) => {
      m.rotation.y = 3.7 * t;
      m.scale.setScalar(0.31 + 0.69 * e);
      m.material.opacity = 0.71;
    });
    if (storm) {
      const clouds = new SpellGeometry();
      for (let i = 0; i < 18; i++)
        clouds.piece(
          new THREE.IcosahedronGeometry(1)
            .scale(r * 0.2, 0.5 + 0.18 * (i % 3), r * 0.22)
            .translate(r * 0.86, 4.83, 0)
            .rotateY((i * TAU) / 18),
          i % 2 ? '#26274c' : '#393263',
        );
      layer('thunderhead', floor, clouds.build(), 0, 1.41, (m, t) => {
        m.rotation.y = t * 1.8;
        m.material.opacity = 0.44;
      });
      for (const j of [0, 1, 2]) {
        const rain = new SpellGeometry();
        const bolt = new SpellGeometry();
        const angle = j * 2.4;
        fracture(bolt, polar(angle, 0.76 * r, 5), polar(angle + 0.41, r * 0.5), 4 + j, ice);
        layer(
          `lightning:${j}`,
          floor,
          bolt.build(),
          0.24 + j * 0.33,
          0.55 + j * 0.33,
          (m, t) => {
            m.material.opacity = 0.33 + 0.58 * Math.cos(t * 6.2) ** 2;
          },
          false,
          true,
        );
        for (let i = 0; i < 34; i++) {
          const p = polar(i * 2.4 + j, r * Math.sqrt((i + 1) / 34), (i % 6) * 0.29);
          rain.piece(
            (i % 3 ? jewel(0.039, 0.36).rotateZ(0.26) : new THREE.OctahedronGeometry(0.137)).translate(p.x, p.y, p.z),
            i % 3 ? '#a4f849' : '#c7f5ff',
          );
        }
        layer(`hail:${j}`, floor, rain.build(), 0.11 + j * 0.34, 0.71 + j * 0.34, (m, t) => {
          m.position.y = floor.y + 3.95 - 4.62 * t;
          m.position.x = floor.x + 1.12 * t;
        });
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const wraith = new SpellGeometry();
        wraith.piece(new THREE.IcosahedronGeometry(0.55).scale(1, 1.29, 0.64), '#20132e');
        for (const s of [-1, 1]) {
          wraith.piece(
            jewel(0.149, 0.059, 0.04)
              .rotateZ(s * 0.42)
              .translate(s * 0.19, 0.07, 0.37),
            '#ff2369',
          );
          wraith.piece(
            jewel(0.19, 0.89, 0.13)
              .rotateZ(-0.34)
              .translate(s * 0.16 - 0.18, -0.72, 0),
            '#321249',
          );
        }
        layer(
          `phantom:${i}`,
          floor,
          wraith.build(),
          i * 0.044,
          1.41,
          (m, t, e) => {
            const a = (i * TAU) / 5 - 1.55 * t;
            m.position.set(
              floor.x + r * 0.66 * Math.cos(a),
              floor.y + 0.22 + 2.14 * e + 0.4 * Math.sin(8 * t + i),
              floor.z + r * 0.66 * Math.sin(a),
            );
            m.scale.setScalar(0.09 + 0.95 * e);
            m.rotateZ(0.24 * Math.sin(6 * t + i));
            m.material.opacity = 0.78;
          },
          true,
        ).depthTest = true;
      }
    }
    return;
  }

  // True polymorph: counter-wound strands close into a spindle, then shed the runes.
  for (const s of [-1, 1]) {
    const cocoon = new SpellGeometry();
    let prev = new V(0, -1.17, 0);
    for (let i = 1; i <= 54; i++) {
      const u = i / 54;
      const p = polar(s * u * TAU * 3, 0.93 * Math.sin(u * Math.PI), (u - 0.5) * 2.34);
      cocoon.stroke(prev, p, 0.051, i % 6 ? (s > 0 ? ice : lilac) : ivory);
      prev = p;
    }
    layer(`helix:${s}`, center, cocoon.build(), 0, 1.07, (m, t, e) => {
      m.rotation.y = 5 * s * t;
      const width = 0.17 + 0.86 * Math.sin(Math.PI * unit(t * 1.08));
      m.scale.set(width, 0.06 + e, width);
    });
  }
  layer('release', center, zodiac(1, gold, ice), 0.51, 1.23, (m, t) => {
    m.rotation.set(-1.28, 0, t * 2.2);
    m.scale.setScalar(0.35 + t * t * 2.66);
    m.position.y = center.y + t;
  }).side = THREE.DoubleSide;
  stars(floor, 1.34, 'prism');
}
