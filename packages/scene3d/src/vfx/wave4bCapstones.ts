import * as THREE from 'three';
import type { HighCast } from './highSpells';
import { crossLight, type SpellLayer, trueSight } from './signatureSpells';
import { accent, iris, solarCrown } from './spectacle';
import { SpellGeometry, TAU } from './spellGeometry';
import { shower } from './spellShapes';
import { heavens, timedLayers, type Wave4aPool } from './wave4aSpells';

// Secondary actions reuse their parent feature's motif, but keep the event ID on each layer.
const motifs = new Map([
  ['energyRedirection', 'boonOfEnergyResistance'],
  ['natureMagician', 'archdruid'],
  ['restoreWildShape', 'archdruid'],
  ['elderMagic', 'elderChampion'],
  ['unerringStrike', 'boonOfCombatProwess'],
  ['legendaryResolve', 'livingLegend'],
  ['boonDimensionalStep', 'boonOfDimensionalTravel'],
  ['boonEnergyRedirect', 'boonOfEnergyResistance'],
  ['boonFateTwist', 'boonOfFate'],
  ['boonRecoverVitality', 'boonOfRecovery'],
  ['boonEscapeArtist', 'boonOfSpeed'],
  ['boonNightSpiritVeil', 'boonOfTheNightSpirit'],
]);
export const OATH_AVATARS = new Set(['holyNimbus', 'livingLegend', 'elderChampion', 'avengingAngel']);
export const CAPSTONES = new Set([
  ...OATH_AVATARS,
  'primalChampion',
  'bodyAndMind',
  'threeExtraAttacks',
  'foeSlayer',
  'wordsOfCreation',
  'archdruid',
  'arcaneApotheosis',
  'eldritchMaster',
  'strokeOfLuck',
  'signatureSpells',
  'greaterDivineIntervention',
]);
export const motifOf = (action: string) => motifs.get(action) ?? action;
export const WAVE4B_CAPSTONES = new Set([
  ...motifs.keys(),
  ...motifs.values(),
  'end_elderChampion',
  'end_avengingAngel',
  'nimbusWard',
  'commune',
  'legendLore',
  'communeWithNature',
  'scrying',
  'treeStride',
  'yolandesRegalPresence',
  ...CAPSTONES,
  'boonOfCombatProwess',
  'boonOfFortitude',
  'boonOfIrresistibleOffense',
  'boonOfSkill',
  'boonOfSpellRecall',
  'boonOfTruesight',
]);

const V = THREE.Vector3;
const gold = '#ffb522',
  light = '#fff5ae',
  crimson = '#fc1841',
  jade = '#21ff98',
  cyan = '#59faff',
  pink = '#ff45df';
const polar = (a: number, r: number, y = 0) => new V(Math.cos(a) * r, y, Math.sin(a) * r);
const facet = (x: number, y: number, z = x) => new THREE.OctahedronGeometry().scale(x, y, z);
const valid = (p: THREE.Vector3) => !!p && p.lengthSq() < 1e12;
const lift = (p: THREE.Vector3, y: number) => new V(p.x, p.y + y, p.z);

/** A single local-space batch per independently moving silhouette. */
function wings(ink: string) {
  const g = new SpellGeometry();
  for (const s of [-1, 1]) {
    const wrist = new V(s * 0.88, 0.85, 0);
    g.stroke(new V(), wrist, 0.085, gold);
    for (let i = 0; i < 9; i++) {
      const a = 0.86 + i * 0.235;
      const len = 1.15 - i * 0.071;
      const x = s * (0.88 + len * 0.74 * Math.sin(a) - i * 0.048);
      const y = 0.85 + len * 0.74 * Math.cos(a) - i * 0.105;
      g.piece(
        facet(0.167, len, 0.09)
          .rotateZ(-s * a)
          .translate(x, y, -0.02 * i),
        i % 3 ? ink : gold,
      );
      g.piece(
        facet(0.044, len * 0.8)
          .rotateZ(-s * a)
          .translate(x, y, 0.1),
        light,
      );
    }
  }
  return g.build();
}

function laurel() {
  const g = new SpellGeometry();
  for (const s of [-1, 1]) {
    const a = -Math.PI / 2;
    g.piece(new THREE.RingGeometry(0.83, 0.89, 20, 1, s > 0 ? a : a - 2.64, 2.64), '#d67d32');
    for (let i = 0; i < 12; i++) {
      const a = s * (0.16 + i * 0.21);
      g.piece(
        facet(0.089, 0.23, 0.055)
          .rotateZ(s * (i % 2 ? 0.84 : 2.14))
          .translate(0, i % 2 ? -1 : -0.74, 0)
          .rotateZ(a),
        i % 2 ? gold : '#ef8830',
      );
    }
  }
  return g.build();
}

function canopy(moon: boolean) {
  const g = new SpellGeometry();
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    const fork = polar(a, 0.98, 0.39);
    g.stroke(polar(a - 0.28, 0.47), fork, 0.052, jade);
    for (const s of [-1, 1]) {
      const tip = polar(a + s * 0.21, 1.61, 0.12);
      g.stroke(fork, tip, 0.036, s > 0 ? gold : jade);
      g.piece(
        facet(0.14, 0.38, 0.07)
          .rotateZ(s * 0.99)
          .translate(tip.x, tip.y, tip.z),
        s > 0 ? '#92ed44' : jade,
      );
    }
    g.piece(facet(0.047, 0.16).translate(fork.x, 0.68, fork.z), moon ? '#d6faff' : light);
  }
  if (moon) g.piece(new THREE.IcosahedronGeometry(0.28, 1).translate(0, 0.64, 0), '#c2ebff');
  return g.build();
}

function astralGate() {
  const g = new SpellGeometry();
  g.piece(new THREE.CircleGeometry(0.95, 32), '#12092f');
  g.piece(new THREE.RingGeometry(0.89, 1, 32), cyan);
  for (let i = 0; i < 32; i++) {
    const a = 2.4 * i,
      r = 0.81 * Math.sqrt(i / 32);
    g.shard(Math.cos(a) * r, Math.sin(a) * r, 0.02, 0.021, 0.046, '#ab67ff', light);
    if (i % 2) g.shard(Math.cos(a), Math.sin(a), 0, 0.044, 0.23, pink, cyan, a - 1.2);
  }
  return g.build();
}

function seal(ink: string, sides = 8) {
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(0.94, 1, 48), ink);
  g.piece(new THREE.RingGeometry(0.68, 0.71, sides), gold);
  for (let i = 0; i < sides; i++) {
    const a = (TAU * i) / sides;
    g.piece(facet(0.062, 0.21, 0.037).translate(0, 0.91, 0).rotateZ(a), light);
    g.piece(new THREE.RingGeometry(0.77, 0.82, 5, 1, a + 0.08, TAU / sides - 0.16), gold);
  }
  return g.build();
}

/** Persistent oath statuses follow the character root, including after seek/snap. No per-frame allocations. */
export function oathAura(id: string, follow: THREE.Object3D, height: number) {
  const sun = id === 'holyNimbus',
    angel = id === 'avengingAngel',
    grove = id === 'elderChampion';
  const ground = new THREE.Mesh(
    new THREE.RingGeometry(sun ? 8.91 : 1.12, sun ? 9 : 1.18, sun ? 96 : 36),
    new THREE.MeshBasicMaterial({
      color: angel ? crimson : grove ? jade : gold,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.075;
  ground.name = `vfx:${id}:perimeter`;
  const crest = new THREE.Mesh(
    sun ? shower(8.9, 'motes') : angel ? wings(crimson) : grove ? canopy(false) : laurel(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      fog: false,
      toneMapped: false,
    }),
  );
  crest.name = `vfx:${id}:aura`;
  if (angel) crest.position.z = -0.31;
  if (!sun && !angel && !grove) crest.rotation.x = -1.32;
  follow.add(ground, crest);
  function update(time: number) {
    const pulse = Math.sin(time * 2.6);
    ground.material.opacity = 0.48 + 0.13 * pulse;
    crest.material.opacity = 0.68 + 0.18 * pulse;
    crest.position.y = (sun ? 0.38 : height * (angel ? 0.58 : 1.12)) + 0.11 * pulse;
    crest.rotation.y = sun || grove ? time * 0.24 : 0.15 * pulse;
    crest.scale.x = angel ? 0.71 + 0.13 * pulse : 1;
  }
  update(0);
  return {
    update,
    stop() {
      follow.remove(ground, crest);
      ground.geometry.dispose();
      ground.material.dispose();
      crest.geometry.dispose();
      crest.material.dispose();
    },
  };
}

/** `from` and `at` are chest anchors, except for dimensional travel (two ground points). */
export function paintWave4bCapstone(cast: HighCast, paint: SpellLayer, pool?: Wave4aPool) {
  const { action, from, at } = cast;
  if (!WAVE4B_CAPSTONES.has(action) || !valid(from) || !valid(at)) return;
  const id = motifOf(action);
  const layer = timedLayers(action, paint, cast.speed, cast.reducedMotion);
  const floor = cast.ground && valid(cast.ground) ? cast.ground : lift(from, -1.05);
  const sky = lift(at, 1.16);
  function pulse(name: string, p: THREE.Vector3, radius: number, color: string, delay = 0) {
    const band = pool?.wave() ?? new THREE.RingGeometry(0.91, 1, 48);
    const mat = layer(name, p, band, delay, delay + 0.84, (m, t, e) => {
      m.rotation.x = -Math.PI / 2;
      m.position.y = p.y + 0.095;
      m.scale.setScalar(radius * (0.07 + 0.93 * e));
      m.material.opacity = 0.82 * (1 - t * t);
    });
    mat.color.set(color);
  }
  function spark(p: THREE.Vector3, color = gold, start = 0) {
    layer(
      'star',
      p,
      crossLight(color),
      start,
      start + 0.63,
      (m, t, e) => {
        m.rotateZ(0.63 * e);
        m.scale.setScalar(0.06 + 0.96 * Math.sin(Math.PI * e));
        m.material.opacity = 1 - t;
      },
      true,
      true,
    );
  }
  function motes(p: THREE.Vector3, r: number, kind: 'motes' | 'moon' | 'leaves' = 'motes') {
    layer(
      kind,
      p,
      shower(r, kind),
      0,
      1.27,
      (m, t, e) => {
        m.position.y = p.y + 1.9 * t;
        m.rotation.y = 1.64 * t;
        m.scale.setScalar(0.43 + 0.57 * e);
        m.material.opacity = 0.64 + 0.26 * Math.cos(16 * t);
      },
      false,
      true,
    );
  }
  if (id === 'greaterDivineIntervention') {
    heavens(layer, floor);
    return;
  }
  // Each boon signs its own constellation on the ground, then winds it up through the bearer.
  if (id.startsWith('boonOf') || (CAPSTONES.has(id) && id !== 'eldritchMaster')) {
    const ink = accent(id, id === 'wordsOfCreation' ? crimson : gold);
    const base = id === 'boonOfIrresistibleOffense' ? lift(at, -0.91) : id === 'boonOfDimensionalTravel' ? at : floor;
    layer(
      'ascension',
      base,
      iris(ink, id.startsWith('boonOf') ? 8 : 12),
      0.04,
      1.29,
      (m, t, e) => {
        m.rotation.set(-Math.PI / 2, 0, 2.4 * e);
        m.position.y = base.y + 0.12 + 2.7 * t * t;
        m.scale.setScalar(0.13 + e * (2.15 - 1.11 * t * t));
        m.material.opacity = 0.76 * (1 - t * t);
      },
      false,
      true,
    );
  }
  if (id === 'end_elderChampion' || id === 'end_avengingAngel') {
    const grove = id === 'end_elderChampion';
    layer(
      'recede',
      from,
      grove ? canopy(false) : wings(crimson),
      0,
      0.65,
      (m, t) => {
        m.scale.setScalar(1 - t * t);
        m.position.y = from.y + (grove ? 1 - 2 * t : t);
      },
      !grove,
    );
  } else if (id === 'commune' || id === 'nimbusWard') {
    const ward = id === 'nimbusWard';
    layer(
      ward ? 'shield' : 'oracle',
      from,
      seal(ward ? light : gold, ward ? 6 : 3),
      0,
      1,
      (m, t, e) => {
        m.position.y = from.y + (ward ? 0 : e * 1.4);
        m.scale.setScalar(ward ? 1.6 - 0.6 * e : 0.1 + e);
        m.rotateZ(t * (ward ? -1 : 1));
      },
      true,
    );
    spark(ward ? from : lift(from, 1.4), light, 0.22);
  } else if (id === 'legendLore') {
    const book = new SpellGeometry();
    for (const s of [-1, 1]) {
      book.piece(new THREE.PlaneGeometry(0.82, 1.1).translate(s * 0.42, 0, 0).rotateZ(s * 0.18), light);
      for (let i = 0; i < 5; i++)
        book.piece(
          new THREE.PlaneGeometry(0.61 - (i % 3) * 0.09, 0.052)
            .translate(s * 0.42, 0.32 - i * 0.16, 0.01)
            .rotateZ(s * 0.18),
          '#803539',
        );
    }
    layer(
      'tome',
      from,
      book.build(),
      0,
      1.2,
      (m, t, e) => {
        m.scale.x = 0.04 + e;
        m.position.y = from.y + t;
      },
      true,
    );
    motes(from, 1.2);
  } else if (id === 'scrying') {
    const mirror = lift(from, 1.12);
    layer(
      'mirror',
      mirror,
      seal(cyan, 10),
      0,
      1.2,
      (m, t, e) => {
        m.rotateZ(-t * 2);
        m.scale.setScalar(0.1 + e);
      },
      true,
    );
    layer('eye', mirror, trueSight(), 0.14, 1.2, (m, _, e) => m.scale.set(0.66, 0.66 * e, 1), true);
  } else if (id === 'communeWithNature' || id === 'treeStride') {
    const gate = id === 'treeStride';
    layer(gate ? 'boughs' : 'roots', floor, canopy(false), 0, 1.17, (m, t, e) => {
      if (gate) {
        m.rotation.x = Math.PI / 2;
        m.position.y = floor.y + 1.46 * e;
        m.scale.set(0.52 * e, 0.7, 0.94);
      } else {
        m.rotation.y = t;
        m.scale.setScalar(0.15 + 1.6 * e);
      }
    });
    motes(floor, gate ? 0.84 : 2.45, 'leaves');
  } else if (id === 'yolandesRegalPresence') {
    const crown = new SpellGeometry();
    crown.piece(new THREE.TorusGeometry(0.73, 0.07, 6, 32).rotateX(Math.PI / 2), gold);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      crown.piece(
        facet(0.19, i % 2 ? 0.32 : 0.5)
          .translate(0.73, 0.24, 0)
          .rotateY(a),
        i % 2 ? pink : gold,
      );
    }
    layer('crown', from, crown.build(), 0, 1.2, (m, t, e) => {
      m.position.y = from.y + 1.14 * e;
      m.rotation.y = t * 2;
    });
    pulse('command', floor, 3, pink);
  } else if (id === 'boonOfCombatProwess' || id === 'threeExtraAttacks' || id === 'foeSlayer') {
    spark(at);
    for (let i = 0; i < (id === 'threeExtraAttacks' ? 3 : 1); i++) {
      const g = new SpellGeometry();
      g.piece(new THREE.RingGeometry(0.87, 1.07, 32, 1, -1.66, 3.32), id === 'foeSlayer' ? jade : crimson);
      g.piece(new THREE.RingGeometry(1.05, 1.12, 32, 1, -2, 4), gold);
      layer(
        `slash:${i}`,
        at,
        g.build(),
        i * 0.11,
        0.56 + i * 0.11,
        (m, _, e) => {
          m.rotateZ(i * 2.1 + 3.85 * e);
          m.scale.setScalar(0.3 + 1.04 * e);
        },
        true,
      );
    }
  } else if (id === 'boonOfDimensionalTravel') {
    for (const exit of [true, false]) {
      const point = exit ? from : at;
      layer(
        exit ? 'exit' : 'arrival',
        lift(point, 1.08),
        astralGate(),
        exit ? 0 : 0.13,
        exit ? 0.78 : 1.04,
        (m, t, e) => {
          m.scale.set(0.06 + 0.77 * Math.sin(Math.PI * (exit ? t : e)), 1.24, 1);
          m.material.opacity = 0.72 + 0.25 * Math.sin(23 * t);
        },
        true,
      );
      pulse(exit ? 'departureRing' : 'arrivalRing', point, 1.63, exit ? cyan : gold, exit ? 0 : 0.13);
    }
  } else if (id === 'boonOfEnergyResistance') {
    const ward = new SpellGeometry();
    const spectrum = [crimson, gold, jade, cyan, '#7773ff', pink];
    for (const [i, color] of spectrum.entries()) {
      const a = (TAU * i) / 6;
      ward.piece(new THREE.RingGeometry(0.9, 1.05, 6, 1, a, TAU / 6), color);
      ward.piece(new THREE.RingGeometry(0.25, 0.31, 6).translate(0.55, 0, 0).rotateZ(a), color);
    }
    const corner = (i: number, r: number) => new V(r * Math.cos((i * TAU) / 6), r * Math.sin((i * TAU) / 6), 0);
    for (const [i, color] of spectrum.entries()) {
      ward.stroke(corner(i, 1.1), corner(i + 1, 1.1), 0.065, color);
      ward.stroke(corner(i, 0.9), corner(i, 1.1), 0.041, light);
    }
    layer(
      'ward',
      from,
      ward.build(),
      0,
      0.87,
      (m, t, e) => {
        m.rotateZ(0.66 * e);
        m.scale.setScalar(0.11 + e + 0.07 * Math.cos(27 * t));
      },
      true,
    );
    const beam = new SpellGeometry();
    const d = at.clone().sub(from);
    if (d.lengthSq() < 1e-8) d.set(0, 2.6, 0);
    beam.stroke(new V(), d, 0.08, light);
    for (const [i, color] of spectrum.entries()) {
      const mid = d
        .clone()
        .multiplyScalar(0.5)
        .add(polar((i * TAU) / 6, 0.34, Math.sin(i) * 0.27));
      beam.stroke(new V(), mid, 0.035, color);
      beam.stroke(mid, d, 0.035, color);
    }
    layer('counterBeam', from, beam.build(), 0.21, 0.79, (m, t) => m.scale.setScalar(Math.min(1, t * 5)), false, true);
  } else if (id === 'boonOfFate' || id === 'boonOfSkill' || id === 'boonOfTruesight' || id === 'strokeOfLuck') {
    const eye = id === 'boonOfTruesight';
    const fate = id === 'boonOfFate';
    layer(
      eye ? 'eye' : 'dial',
      sky,
      eye ? trueSight() : seal(gold, fate ? 12 : 6),
      0,
      1.14,
      (m, t, e) => {
        m.scale.setScalar(0.09 + e * (fate ? 1.19 : 0.83));
        if (!eye) m.rotateZ(3.2 * t);
      },
      true,
    );
    if (fate)
      layer('meridian', sky, seal(light, 4), 0, 1.14, (m, t, e) => {
        m.rotation.set(-1.04, TAU * t, t, 'YXZ');
        m.scale.setScalar(0.11 + e);
      }).side = THREE.DoubleSide;
    if (!eye) spark(sky, gold, 0.18);
  } else if (id === 'boonOfSpeed') {
    const g = new SpellGeometry();
    for (let i = 0; i < 11; i++) {
      const p = polar(i * 2.4, 0.68, -0.8 + i * 0.15);
      g.piece(facet(1.32, 0.054, 0.043).translate(p.x, p.y, p.z), i % 2 ? gold : light);
    }
    layer('wind', from, g.build(), 0, 0.64, (m, _, e) => {
      m.scale.x = 0.13 + e;
      m.position.x = from.x - e * 1.4;
    });
    const bolt = new SpellGeometry();
    let last = new V();
    for (let i = 1; i <= 12; i++) {
      const p = new V(-0.31 * i, 0.34 * Math.sin(i * 4), Math.cos(i * 2) * 0.28);
      bolt.stroke(last, p, 0.055, i % 3 ? gold : light);
      last = p;
    }
    layer('lightning', from, bolt.build(), 0.04, 0.77, (m, _, e) => m.scale.setScalar(e), false, true);
  } else if (id === 'boonOfTheNightSpirit') {
    const eclipse = new SpellGeometry();
    eclipse.piece(new THREE.CircleGeometry(0.64, 32), '#171028');
    eclipse.piece(new THREE.RingGeometry(0.57, 0.7, 32), '#dfdcff');
    eclipse.piece(new THREE.CircleGeometry(0.6, 32).translate(0.12, 0.08, 0.02), '#29123e');
    layer('eclipse', lift(from, 1.19), eclipse.build(), 0, 1.31, (m, _, e) => m.scale.setScalar(0.09 + e), true);
    const fog = new SpellGeometry();
    for (let i = 0; i < 14; i++)
      fog.piece(
        new THREE.IcosahedronGeometry(0.61)
          .scale(1, 0.56, 1)
          .translate(0.7, i * 0.104, 0)
          .rotateY(i * 2.4),
        i % 3 ? '#532095' : '#cbbfff',
      );
    layer('mist', floor, fog.build(), 0, 1.39, (m, t, e) => {
      m.rotation.y = -2.7 * t;
      m.scale.set(1.47 - 0.7 * e, 0.17 + e, 1.47 - 0.7 * e);
      m.material.opacity = 0.37;
    });
  } else if (id === 'boonOfIrresistibleOffense') {
    const shards = new SpellGeometry();
    for (let i = 0; i < 26; i++)
      shards.piece(
        facet(0.083, 0.31, 0.065)
          .rotateZ(i)
          .translate(1 + (i % 4) * 0.4, (i % 5) * 0.41, 0)
          .rotateY(i * 2.4),
        i % 3 ? gold : light,
      );
    layer('shards', at, shards.build(), 0, 0.91, (m, t, e) => {
      m.position.y = at.y - 1.65 * t * t;
      m.scale.setScalar(0.08 + e);
    });
    pulse('fracture', at, 3.1, gold);
    spark(at);
  } else if (id === 'eldritchMaster' || id === 'boonOfSpellRecall') {
    const pact = id === 'eldritchMaster';
    for (let i = 0; i < (pact ? 4 : 2); i++) {
      const g = new SpellGeometry();
      if (pact) {
        g.piece(new THREE.IcosahedronGeometry(0.29, 1), '#1f0634');
        g.piece(new THREE.TorusGeometry(0.33, 0.046, 5, 20), gold);
        for (let j = 0; j < 12; j++) {
          const a = (j * TAU) / 12;
          g.shard(Math.cos(a) * 0.43, Math.sin(a) * 0.43, 0, 0.043, 0.19, pink, gold, a - 1.19);
        }
        g.shard(0, 0, 0.29, 0.075, 0.22, pink, light);
      } else {
        for (let j = 0; j < 42; j++) {
          const node = (n: number) => polar(n * 0.18, 0.22 + n * 0.042, n * 0.038);
          g.stroke(node(j), node(j + 1), 0.054, i ? gold : '#349aff');
        }
      }
      layer(
        `${pact ? 'orb' : 'spiral'}:${i}`,
        from,
        g.build(),
        0,
        1.1,
        (m, t) => {
          const r = 1 - t * t;
          const a = i * (pact ? Math.PI / 2 : Math.PI) + t * 7.3;
          if (pact)
            m.position.set(
              from.x + r * 1.69 * Math.cos(a),
              from.y + r * (0.65 + Math.sin(a * 2)),
              from.z + r * 1.69 * Math.sin(a),
            );
          else m.rotation.y = a;
          m.scale.setScalar(pact ? 1 - t ** 6 : r);
        },
        pact,
      );
    }
    spark(from, pact ? pink : cyan, 0.79);
  } else if (id === 'wordsOfCreation') {
    const second = cast.targets?.find(
      (p) => valid(p) && p.distanceToSquared(at) > 1e-8 && (cast.targetGap ?? p.distanceTo(at)) <= 3 + 1e-6,
    );
    pulse('solar', at, 2.15, gold);
    pulse('obsidian', second ?? at, 2.24, '#230f25', 0.08);
    pulse('crimson', second ?? at, 2.07, crimson, 0.1);
    if (second) {
      const chord = new SpellGeometry();
      const d = second.clone().sub(at);
      for (const s of [-1, 1]) {
        const node = (i: number) => lift(d.clone().multiplyScalar(i / 28), s * 0.29 * Math.sin((i * TAU) / 14));
        for (let i = 0; i < 28; i++) chord.stroke(node(i), node(i + 1), 0.053, s > 0 ? gold : crimson);
      }
      layer('harmony', at, chord.build(), 0, 1.04, (m, t) => {
        m.scale.setScalar(Math.min(1, 6 * t));
        m.material.opacity = 0.71 + 0.26 * Math.cos(28 * t);
      });
    }
  } else if (id === 'archdruid' || id === 'elderChampion') {
    const roots = new SpellGeometry();
    for (let i = 0; i < 14; i++) {
      const a = (TAU * i) / 14;
      const knee = polar(a, 1.22, 0.34);
      roots.stroke(polar(a - 0.44, 0.61), knee, 0.081, jade);
      roots.stroke(knee, polar(a + 0.23, 2.17), 0.062, gold);
    }
    layer('roots', floor, roots.build(), 0, 1.16, (m, _, e) => m.scale.setScalar(0.05 + e));
    const moon = id === 'archdruid';
    layer('canopy', from, canopy(moon), 0.08, 1.38, (m, t, e) => {
      m.position.y = from.y + e * 1.21;
      m.scale.setScalar(0.09 + e + 0.09 * Math.sin(t * 14));
      m.rotation.y = t * 1.2;
    });
    pulse('grove', floor, 2.21, jade);
    motes(from, 1.94, moon ? 'moon' : 'leaves');
  } else if (id === 'arcaneApotheosis' || id === 'avengingAngel') {
    const angel = id === 'avengingAngel';
    layer(
      'wings',
      from,
      wings(angel ? crimson : pink),
      0,
      1.23,
      (m, t, e) => {
        m.scale.set(0.08 + e, 0.19 + e + 0.16 * Math.sin(11 * t), 1);
        m.position.y = from.y + 0.36 * e;
      },
      true,
    );
    if (angel) pulse('dread', floor, 3.2, crimson);
    else spark(from, pink, 0.18);
    motes(floor, 2.2);
  } else if (id === 'holyNimbus' || id === 'livingLegend' || id === 'signatureSpells') {
    const glory = id === 'livingLegend',
      sun = id === 'holyNimbus';
    const ink = id === 'signatureSpells' ? cyan : gold;
    layer(
      glory ? 'laurel' : 'sigil',
      lift(from, 1.18),
      glory ? laurel() : sun ? solarCrown() : seal(ink),
      0,
      1.26,
      (m, t, e) => {
        if (sun) m.rotateZ(1.43 * t);
        else if (!glory) m.rotation.set(-1.28, 0, 2.4 * t);
        m.scale.setScalar(0.08 + e * (sun ? 1.48 : 1) + 0.074 * Math.sin(18 * t));
      },
      glory || sun,
      sun,
    ).side = THREE.DoubleSide;
    pulse('halo', floor, sun ? 9 : 2.25, ink);
    motes(floor, sun ? 8.8 : 1.83);
  } else {
    const phoenix = id === 'boonOfRecovery';
    const ink = id === 'bodyAndMind' || id === 'boonOfFortitude' ? jade : phoenix ? '#ff4a0b' : '#ff8720';
    const rays = new SpellGeometry();
    for (let i = 0; i < 16; i++) {
      const h = (phoenix ? 1.61 : 0.86) + 0.21 * (i % 4);
      rays.piece(
        facet(phoenix ? 0.19 : 0.083, h, 0.079)
          .rotateZ(phoenix ? 0.18 : -0.18)
          .translate(0.76, h, 0)
          .rotateY((i * TAU) / 16),
        i % 3 ? ink : gold,
      );
    }
    layer(
      phoenix ? 'phoenix' : 'surge',
      floor,
      rays.build(),
      0,
      1.08,
      (m, t, e) => {
        m.rotation.y = t * 2.4;
        m.scale.set(1.44 - 0.61 * e, 0.07 + Math.sin(Math.PI * t), 1.44 - 0.61 * e);
        m.position.y = floor.y + (phoenix ? 1.87 * t : 0);
      },
      false,
      true,
    );
    if (phoenix)
      layer(
        'rebirth',
        from,
        wings('#ff4913'),
        0.14,
        1.32,
        (m, t, e) => {
          m.position.y = from.y + 3.4 * t;
          m.scale.set(0.06 + 1.21 * e, 0.14 + Math.sin(Math.PI * t), 1);
        },
        true,
        true,
      );
    pulse('aura', floor, 2.06, ink);
    motes(floor, 1.35);
  }
}
