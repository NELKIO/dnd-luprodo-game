import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { type CreatureRigParts, legPivot, makeBuilder } from './proceduralCreatures';
import { gem, type Mount, pivot, Relief, reliefMount, rock, sail } from './relief';

// Height in metres and the local crown height (including the idle hover offset).
function model(id: string, radius: number, height: number, crown: number) {
  return { base: `proc:${id}`, rig: 'procedural' as const, scale: 1, radius, height, crown };
}
export const BESTIARY12_MODELS = {
  orcBerserker: model('orcBerserker', 0.51, 2.13, 2.34),
  cultistPyromancer: model('cultistPyromancer', 0.39, 2.04, 2.49),
  minotaurCharger: model('minotaurCharger', 0.86, 3.17, 2.69),
  wraithReaper: model('wraithReaper', 0.5, 2.42, 2.77),
  stoneGargoyle: model('stoneGargoyle', 0.55, 2.07, 2.05),
  manticoreHunter: model('manticoreHunter', 0.99, 2.58, 2.29),
  flameElemental: model('flameElemental', 0.82, 3.15, 2.72),
  trollRegenerator: model('trollRegenerator', 0.85, 2.88, 2.27),
  boneGolem: model('boneGolem', 1.06, 3.77, 2.64),
  abyssalHydra: model('abyssalHydra', 1.42, 3.91, 2.88),
  deathKnightMarshal: model('deathKnightMarshal', 0.62, 2.63, 2.72),
  chronoArchon: model('chronoArchon', 0.59, 2.91, 3.13),
} satisfies Record<string, CharacterDef & { height: number; crown: number }>;
type Id = keyof typeof BESTIARY12_MODELS;
export function bestiaryModelIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): Id | null {
  for (const key of [c.templateId, c.modelKey]) {
    const id = key?.replace(/^proc:/, '');
    if (id && Object.hasOwn(BESTIARY12_MODELS, id)) return id as Id;
  }
  return null;
}

const V = THREE.Vector3;
const sides = [-1, 1];
const ink = '#161322',
  iron = '#424156',
  leather = '#512d29',
  bronze = '#b46b35',
  gold = '#ffcb62',
  ivory = '#ffe5ae';
const blood = '#a21b32',
  fire = '#ff5611',
  sun = '#fff08c',
  acid = '#c2ff35',
  frost = '#8ffaff',
  violet = '#be77ff';

function eyes(g: Relief, color: string, x: number, y: number, z: number) {
  for (const s of sides)
    g.piece(
      gem(0.094, 0.042, 0.05)
        .rotateZ(s * 0.34)
        .translate(s * x, y, z),
      color,
    );
}
function horns(g: Relief, span: number, base: string, tip: string) {
  for (const s of sides) {
    const bend = new V(span * s, 0.28, -0.07);
    g.curve(
      [new V(s * 0.16, 0.13, 0), new V(s * span * 0.79, 0.166, -0.09), bend, new V(s * span * 1.04, 0.404, -0.012)],
      [0.146, 0.125, 0.095, 0.073],
      base,
      6,
      8,
    );
    g.curve(
      [new V(s * span * 1.04, 0.401, -0.013), new V(s * span, 0.536, 0.053), new V(s * (span - 0.1), 0.66, 0.1)],
      [0.078, 0.046, 0],
      tip,
      4,
      7,
    );
  }
}
function legs(p: CreatureRigParts, mount: Mount, hip: number, skin: string, boot: string, width = 0.32) {
  for (const s of sides) {
    const g = new Relief();
    const x = width * s;
    const knee = new V(x * 1.29, hip * 0.51, 0.16);
    g.curve([new V(x * 0.66, hip, 0), new V(x, hip * 0.77, 0.076), knee], [0.198, 0.241, 0.169], skin, 4);
    g.taper(knee, new V(x * 1.35, 0.11, 0), 0.186, 0.124, boot);
    g.piece(rock(0.225, 0.146, 0.3).translate(x * 1.35, 0.117, 0.1), boot);
    g.piece(gem(0.19, 0.21, 0.117).translate(knee.x, knee.y, 0.26), skin);
    const joint = legPivot(p, x * 0.66, hip);
    mount(joint, `leg-${s}`, g).position.copy(joint.position).negate();
  }
}
function hand(p: CreatureRigParts, s: number, x: number, y: number, z = 0) {
  const arm = pivot(p.body, s * x, y, z);
  if (s < 0) p.leftArm = arm;
  else p.rightArm = arm;
  return arm;
}
function talons(g: Relief, wrist: THREE.Vector3, color: string, length: number) {
  for (let j = -1; j <= 1; j++) {
    const joint = wrist.clone().add(new V(j * 0.134, -length * 0.48, 0.13));
    g.taper(wrist.clone().add(new V(j * 0.092, 0, 0)), joint, 0.072, 0.05, color);
    g.taper(joint, wrist.clone().add(new V(j * 0.157, -length, 0.06)), 0.06, 0, ivory);
  }
}

function axeBrute(p: CreatureRigParts, mount: Mount, bull: boolean) {
  const skin = bull ? '#70403a' : '#899545';
  const flesh = new Relief(),
    face = new Relief(),
    glare = new Relief(),
    arms = new Relief();
  legs(p, mount, 0.97, skin, bull ? ink : leather);
  flesh.taper(new V(0, 0.81, 0), new V(0, 1.69, 0), 0.34, 0.62, skin);
  flesh.taper(new V(0, 0.78, 0), new V(0, 1.02, 0), 0.44, 0.4, leather);
  flesh.piece(gem(0.23, 0.29, 0.08).translate(0, 0.88, 0.39), bronze);
  const head = pivot(p.body, 0, 2, bull ? 0.27 : 0.16);
  p.head = head;
  face.piece(rock(0.353, 0.362, 0.31), skin);
  face.piece(rock(0.34, 0.34, 0.28).translate(0, 0.045, -0.102), '#2c1c25');
  face.piece(
    rock(0.249, 0.177, bull ? 0.253 : 0.134).translate(0, -0.146, bull ? 0.32 : 0.21),
    bull ? '#44262b' : '#758039',
  );
  eyes(glare, sun, 0.138, 0.035, 0.272);
  if (bull) {
    horns(face, 0.74, ivory, '#805138');
    face.piece(new THREE.TorusGeometry(0.103, 0.026, 6, 14).translate(0, -0.243, 0.556), gold);
  } else face.block(0, -0.12, 0.33, 0.35, 0.066, 0.038, ink);
  // One yoke drives both elbows and the haft. Grip centres lie on the same rotated Y axis.
  const yoke = pivot(p.body, 0, 1.63, 0);
  p.rightArm = yoke;
  const angle = bull ? 1.16 : -0.76;
  for (const s of sides) {
    face.taper(new V(0.23 * s, 0.04, 0), new V(0.536 * s, bull ? 0 : 0.25, 0), 0.127, 0, skin);
    if (bull) face.piece(rock(0.055, 0.04, 0.022).translate(0.111 * s, -0.123, 0.526), ink);
    else face.taper(new V(s * 0.153, -0.215, 0.32), new V(s * 0.195, 0.01, 0.39), 0.06, 0, ivory);
    flesh.piece(rock(0.366, 0.29, 0.29).translate(s * 0.247, 1.51, 0.251), skin);
    flesh.stroke(new V(0, 1.219, 0.49), new V(s * 0.47, 1.74, 0.399), 0.077, leather);
    const shoulder = new V(s * 0.62, 0, 0);
    const elbow = new V(s * 0.74, -0.448, 0.31);
    const grip = new V(Math.abs(Math.sin(angle)) * s * 0.4, -0.55 + s * (bull ? -1 : 1) * 0.4 * Math.cos(angle), 0.68);
    face.piece(
      rock(0.134, 0.045, 0.079, 6)
        .rotateZ(0.29 * s)
        .translate(s * 0.166, 0.105, 0.259),
      bull ? '#44262b' : '#627039',
    );
    arms.curve([shoulder, new V(s * 0.714, -0.221, 0.142), elbow], [0.232, 0.251, 0.18], skin, 4);
    arms.taper(elbow, grip, 0.198, 0.142, leather);
    arms.piece(rock(0.201, 0.195, 0.189).translate(grip.x, grip.y, grip.z), skin);
    arms.piece(rock(0.368, 0.297, 0.356).translate(shoulder.x, 0.037, 0), bronze);
    arms.piece(gem(0.399, 0.112, 0.39).translate(shoulder.x, -0.04, 0), gold);
    for (let j = 0; j < (bull ? 1 : 3); j++)
      arms.taper(
        new V(s * (0.54 + j * 0.146), 0.189, 0.08),
        new V(s * (0.62 + j * 0.21), 0.51 - j * 0.062, 0.153),
        0.102,
        0,
        bull ? gold : '#cdd5cd',
      );
  }
  const haft = pivot(yoke, 0, -0.55, 0.68);
  haft.rotation.z = angle;
  const axe = new Relief();
  axe.taper(new V(0, -1.03, 0), new V(0, 1.42, 0), 0.067, 0.079, leather);
  axe.taper(new V(0, 0.89, 0), new V(0, 1.48, 0), 0.106, 0.106, iron);
  for (const s of sides) {
    const w = s < 0 && !bull ? 0.27 : 0.5;
    const blade = new THREE.Shape();
    blade
      .moveTo(0, 0.99)
      .quadraticCurveTo(0.32 * w, 1.03, 0.82 * w, 0.72)
      .lineTo(w, 1.01)
      .lineTo(0.82 * w, 1.06)
      .lineTo(w, 1.1)
      .lineTo(0.96 * w, 1.41)
      .lineTo(0.78 * w, 1.59)
      .quadraticCurveTo(0.48 * w, 1.33, 0, 1.34)
      .closePath();
    axe.piece(
      new THREE.ExtrudeGeometry(blade, { depth: 0.082, bevelEnabled: false, curveSegments: 4 })
        .translate(0, 0, -0.041)
        .rotateY(s < 0 ? Math.PI : 0),
      '#a2adba',
    );
    axe.piece(gem(0.17, 0.168, 0.084).translate(0.17 * s, 1.17, 0), iron);
  }
  mount(p.body, 'hide', flesh);
  mount(head, bull ? 'bull-nose-ring' : 'tusks', face);
  mount(head, 'glare', glare, true);
  mount(yoke, 'bronze-pauldrons', arms, false, 'metal');
  mount(haft, bull ? 'battleaxe' : 'notched-greataxe', axe, false, 'metal');
}

function mage(p: CreatureRigParts, mount: Mount, id: 'wraithReaper' | 'cultistPyromancer' | 'chronoArchon') {
  const ghost = id === 'wraithReaper',
    clock = id === 'chronoArchon';
  const cloth = ghost ? '#303047' : clock ? '#413c91' : blood;
  const trim = ghost ? '#538399' : clock ? gold : bronze;
  const robes = new Relief(),
    hood = new Relief(),
    light = new Relief();
  p.baseY = ghost ? 0.38 : clock ? 0.31 : 0.03;
  p.hoverAmp = ghost || clock ? 0.112 : 0.012;
  p.spectral = ghost;
  robes.taper(new V(0, 0.19, 0), new V(0, 1.09, 0), 0.491, 0.223, cloth);
  robes.taper(new V(0, 0.96, 0), new V(0, 1.79, 0), 0.245, 0.435, ink);
  robes.taper(new V(0, 0.94, 0), new V(0, 1.05, 0), 0.302, 0.299, trim);
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12;
    if (ghost) {
      robes.curve(
        [
          new V(Math.sin(a) * 0.209, 1, Math.cos(a) * 0.209),
          new V(Math.sin(a + 0.42) * 0.465, 0.47, Math.cos(a + 0.42) * 0.465),
          new V(Math.sin(a + 0.82) * 0.56, 0.11 + 0.19 * Math.sin(5 * i), Math.cos(a + 0.82) * 0.56),
        ],
        [0.089, 0.133, 0],
        i % 3 ? cloth : trim,
        5,
        5,
      );
      continue;
    }
    robes.taper(
      new V(Math.sin(a) * 0.208, 1, Math.cos(a) * 0.208),
      new V(Math.sin(a) * 0.54, 0.03, Math.cos(a) * 0.54),
      0.121,
      0.087,
      i % 2 ? ink : cloth,
    );
  }
  const head = pivot(p.body, 0, 1.95, 0.063);
  p.head = head;
  hood.piece(rock(0.35, 0.366, 0.32), cloth);
  hood.curve([new V(0, 0.02, 0), new V(0, 0.266, -0.041), new V(0, 0.513, -0.167)], [0.339, 0.248, 0], cloth, 6, 10);
  for (const s of sides)
    hood.curve(
      [
        new V(0, 0.289, 0.209),
        new V(0.216 * s, 0.142, 0.22),
        new V(0.235 * s, -0.149, 0.251),
        new V(0.132 * s, -0.314, 0.19),
      ],
      [0.041, 0.053, 0.036, 0.018],
      trim,
      7,
      5,
    );
  hood.piece(rock(0.245, 0.274, 0.158).translate(0, -0.017, 0.202), '#0b0b19');
  eyes(light, ghost ? frost : sun, 0.102, 0.009, 0.347);
  if (clock) {
    horns(hood, 0.356, bronze, gold);
    hood.piece(gem(0.145, 0.23, 0.092).translate(0, -0.094, 0.34), gold);
    light.piece(gem(0.09, 0.124, 0.052).translate(0, 0.126, 0.36), frost);
  }
  const orbs: THREE.Mesh[] = [];
  for (const s of sides) {
    robes.stroke(new V(0, 1.12, 0.302), new V(s * 0.425, 1.72, 0.202), 0.057, trim);
    robes.stroke(new V(s * 0.176, 0.189, 0.473), new V(s * 0.071, 1, 0.263), 0.038, trim);
    const arm = hand(p, s, 0.431, 1.618);
    const sleeve = new Relief();
    const wrist = new V(s * (clock ? 0.429 : 0.21), -0.379, 0.42);
    sleeve.piece(gem(0.317, 0.197, 0.31).rotateZ(s * 0.39), trim);
    sleeve.taper(new V(), wrist, 0.166, 0.219, cloth);
    sleeve.taper(wrist, new V(wrist.x, -0.322, 0.59), 0.203, 0.121, ink);
    sleeve.piece(rock(0.134, 0.121, 0.153).translate(wrist.x, -0.303, 0.62), ghost ? '#90c0c6' : trim);
    mount(arm, 'sleeve', sleeve);
    if (!ghost && !clock) {
      const ember = new Relief();
      ember.piece(new THREE.IcosahedronGeometry(0.152, 1), fire);
      ember.piece(gem(0.102, 0.15, 0.077).translate(0, 0, 0.117), sun);
      for (let j = 0; j < 4; j++) {
        const a = (j * TAU) / 4;
        ember.curve(
          [
            new V(),
            new V(0.102 * Math.sin(a), 0.166, 0.102 * Math.cos(a)),
            new V(0.11 * Math.sin(a + 1), 0.312, 0.11 * Math.cos(a + 1)),
          ],
          [0.078, 0.061, 0],
          j % 2 ? gold : sun,
          5,
          5,
        );
      }
      const orb = mount(arm, 'ember', ember, true);
      orb.position.set(wrist.x, 0, 0.62);
      orbs.push(orb);
      const palm = new Relief();
      palm.piece(rock(0.147, 0.143, 0.166).translate(wrist.x, -0.303, 0.62), gold);
      mount(arm, 'burning-hand', palm, true);
    }
    if (ghost && s > 0) {
      const grip = pivot(arm, wrist.x, -0.303, 0.62);
      grip.rotation.z = -0.13;
      const scythe = new Relief(),
        edge = new Relief();
      scythe.taper(new V(0, -1.23, 0), new V(0, 1.134, 0), 0.042, 0.063, trim);
      scythe.piece(gem(0.15, 0.213, 0.116).translate(0, 1, 0), iron);
      const blade = new THREE.Shape();
      blade
        .moveTo(0, 0.91)
        .quadraticCurveTo(-0.61, 1.26, -1.59, 0.89)
        .quadraticCurveTo(-0.76, 1.59, 0, 1.142)
        .closePath();
      edge.piece(
        new THREE.ExtrudeGeometry(blade, { depth: 0.065, bevelEnabled: false }).translate(0, 0, -0.032),
        frost,
      );
      mount(grip, 'haft', scythe);
      mount(grip, 'spectral-scythe', edge, true);
    }
  }
  if (ghost) {
    const tatters = new Relief();
    p.mantle = pivot(p.body, 0, 1.67, -0.19);
    for (let i = -4; i <= 4; i++)
      tatters.curve(
        [
          new V(0.101 * i, 0, 0),
          new V(0.174 * i, -0.907, -0.279),
          new V(0.239 * i + 0.16, -1.6 + 0.32 * Math.cos(2.2 * i), -0.32),
        ],
        [0.16, 0.129, 0],
        i % 2 ? ink : cloth,
        5,
        5,
      );
    mount(p.mantle, 'tatters', tatters);
  } else if (clock) {
    p.gears = [];
    p.gearSpeed = 0.73;
    for (const s of sides) {
      const axis = pivot(p.body, 0, 1.13 + s * 0.24, 0);
      axis.rotation.set(1.19, 0.52 * s, 0);
      const ring = new Relief();
      ring.dial(1.118 + s * 0.084, gold, s > 0 ? frost : ivory, 18);
      ring.piece(rock(0.099, 0.099, 0.099).translate(1.118 + s * 0.084, 0, 0), gold);
      mount(axis, `astrolabe:${s}`, ring, true);
      p.gears.push(axis);
    }
    const halo = new Relief();
    halo.dial(0.383, gold, ivory);
    for (const s of sides) {
      halo.block(0, 0.249 * s, 0, 0.364, 0.039, 0.114, gold);
      halo.taper(new V(), new V(0, s * 0.227, 0), 0.022, 0.15, ivory);
    }
    halo.piece(new THREE.TorusGeometry(0.3, 0.019, 4, 24).rotateY(0.69), bronze);
    for (const s of sides)
      robes.piece(
        rock(0.246, 0.164, 0.113)
          .rotateZ(0.32 * s)
          .translate(s * 0.209, 1.58, 0.283),
        gold,
      );
    mount(head, 'hourglass-halo', halo, true).position.set(0, 0.513, -0.23);
  } else
    p.animateDetails = (t) => {
      for (const [i, orb] of orbs.entries()) {
        orb.position.y = 0.052 + 0.074 * Math.sin(3 * t + i * Math.PI);
        orb.rotation.y = t * 1.72;
      }
    };
  mount(head, clock ? 'gold-mask' : 'hood', hood);
  mount(head, 'eyes', light, true);
  mount(p.body, 'vestments', robes, false, clock ? 'metal' : 'cloth');
}

/** Separate finger fans: slab-cut basalt on the gargoyle, scalloped membranes on the lion. */
function wings(p: CreatureRigParts, mount: Mount, stone: boolean) {
  p.wingSpeed = stone ? 0.96 : 2.31;
  for (const s of sides) {
    const hinge = pivot(p.body, 0.32 * s, stone ? 1.09 : 1.18, -0.19);
    if (s < 0) p.leftWing = hinge;
    else p.rightWing = hinge;
    const wing = sail(
      s,
      stone ? 1.29 : 1.87,
      stone ? 1.09 : 1.177,
      stone ? iron : leather,
      stone ? '#92939c' : bronze,
      stone ? ['#595867', '#393949'] : ['#9a3046', '#75243c'],
    );
    mount(hinge, stone ? 'basalt-pinions' : 'bat-wing', wing.frame, false, stone ? 'stone' : 'character');
    const web = mount(hinge, 'web', wing.skin, false, stone ? 'stone' : 'cloth');
    (web.material as THREE.Material).side = THREE.DoubleSide;
  }
}

function hunched(p: CreatureRigParts, mount: Mount, stone: boolean) {
  const hide = stone ? '#514f60' : '#65843f',
    dark = stone ? '#302e3a' : '#36482a',
    glow = stone ? '#ffae36' : '#67ff79';
  const trunk = new Relief(),
    face = new Relief(),
    veins = new Relief(),
    glare = new Relief();
  const y = stone ? 1.05 : 1.604;
  legs(p, mount, stone ? 0.524 : 0.923, hide, dark, stone ? 0.39 : 0.31);
  trunk.taper(new V(0, y * 0.47, -0.139), new V(0, y, 0.034), 0.312, 0.582, hide);
  trunk.piece(rock(0.63, 0.495, 0.513).translate(0, y, -0.05), dark);
  const head = pivot(p.body, 0, y + 0.222, 0.503);
  p.head = head;
  face.piece(rock(0.364, 0.373, 0.309), hide);
  face.piece(rock(0.266, 0.162, 0.242).translate(0, -0.173, 0.168), hide);
  face.block(0, -0.129, 0.372, 0.323, 0.106, 0.059, ink);
  eyes(glare, stone ? glow : sun, 0.137, 0.039, 0.283);
  if (stone) {
    wings(p, mount, true);
    horns(face, 0.413, iron, ink);
    glare.piece(gem(0.064, 0.114, 0.049).translate(0, 0.208, 0.253), glow);
  } else {
    face.taper(new V(0, 0.065, 0.28), new V(0, -0.156, 0.5), 0.105, 0.02, '#8da451');
    for (let j = -4; j <= 4; j++)
      trunk.piece(
        gem(0.17, 0.35, 0.159)
          .rotateX(-0.57)
          .translate(j * 0.123, y + 0.307, -0.145),
        dark,
      );
  }
  for (const s of sides) {
    face.taper(new V(0.28 * s, 0.082, 0), new V(0.532 * s, 0.314, -0.14), 0.117, 0, hide);
    face.taper(new V(s * 0.151, -0.23, 0.328), new V(s * 0.227, 0.032, 0.421), 0.067, 0, ivory);
    const arm = hand(p, s, 0.548, y, 0.072),
      claws = new Relief();
    const elbow = new V(s * 0.293, -0.397, 0.218),
      wrist = new V(s * (stone ? -0.04 : 0.28), stone ? -0.764 : -1.083, 0.68);
    const mass = stone ? 1 : 1 + s * 0.114;
    trunk.piece(
      rock(0.312 * mass, 0.279, 0.186)
        .rotateZ(0.24 * s)
        .translate(0.245 * s, y - 0.162, 0.301),
      hide,
    );
    claws.piece(rock(0.332 * mass, 0.323 * mass, 0.361), hide);
    claws.curve([new V(), elbow, wrist], [0.244 * mass, 0.187, 0.122], hide, 7, 7);
    claws.piece(rock(0.211, 0.147, 0.164).translate(wrist.x, wrist.y, wrist.z), hide);
    talons(claws, wrist, dark, stone ? 0.278 : 0.461);
    mount(arm, 'hooked-claws', claws);
    const seam = new Relief();
    seam.stroke(new V(0, 0.24, 0.195), new V(0.156 * s, 0.032, 0.31), 0.028, glow);
    seam.stroke(new V(0.156 * s, 0.032, 0.31), new V(0.036 * s, -0.109, 0.308), 0.023, glow);
    mount(arm, 'fissures', seam, true);
    veins.stroke(new V(0, y - 0.39, 0.352), new V(s * 0.224, y - 0.19, 0.436), 0.03, glow);
  }
  mount(head, 'snarl', face);
  mount(head, 'gaze', glare, true);
  mount(p.body, 'hump', trunk, false, stone ? 'stone' : 'character');
  mount(p.body, stone ? 'amber-veins' : 'vitality', veins, true);
  if (!stone) rising(p, mount, glow, 'steam', 1.597);
}

function manticore(p: CreatureRigParts, mount: Mount) {
  wings(p, mount, false);
  const hide = '#802235',
    mane = '#421b2a';
  const body = new Relief(),
    lion = new Relief(),
    tail = new Relief(),
    gaze = new Relief();
  body.piece(rock(0.592, 0.56, 1.184).translate(0, 0.912, -0.075), hide);
  const head = pivot(p.body, 0, 1.193, 0.872);
  p.head = head;
  for (let i = 0; i < 13; i++)
    lion.piece(
      gem(0.192, 0.353, 0.245)
        .translate(0, 0.431, 0)
        .rotateZ((i * TAU) / 13),
      i % 2 ? mane : '#5c2030',
    );
  lion.piece(rock(0.472, 0.475, 0.461).translate(0, 0, 0.111), hide);
  lion.piece(rock(0.237, 0.24, 0.154).translate(0, -0.182, 0.45), ink);
  eyes(gaze, sun, 0.172, 0.094, 0.514);
  for (const s of sides) {
    for (const z of [-0.714, 0.531]) {
      const leg = new Relief();
      const knee = new V(s * 0.5, 0.499, z - 0.164);
      leg.piece(rock(0.24, 0.325, 0.264, 6).translate(s * 0.429, 0.874, z), hide);
      leg.taper(new V(s * 0.316, 0.96, z), knee, z < 0 ? 0.332 : 0.243, 0.161, hide);
      leg.taper(knee, new V(s * 0.541, 0.159, z + 0.047), 0.156, 0.121, mane);
      leg.piece(rock(0.199, 0.158, 0.26).translate(0.541 * s, 0.121, z + 0.132), hide);
      for (let j = -1; j <= 1; j++)
        leg.piece(gem(0.05, 0.073, 0.141).translate(0.541 * s + j * 0.092, 0.083, z + 0.312), ivory);
      const joint = legPivot(p, s * 0.316, 0.96, z, z > 0);
      mount(joint, `leg-${s}-${z}`, leg).position.copy(joint.position).negate();
    }
    lion.piece(rock(0.174, 0.125, 0.157).translate(s * 0.137, -0.066, 0.509), '#cf7756');
    lion.taper(new V(s * 0.139, -0.119, 0.614), new V(s * 0.131, -0.35, 0.6), 0.058, 0, ivory);
  }
  lion.piece(gem(0.117, 0.081, 0.093).translate(0, 0.018, 0.61), ink);
  p.tail = pivot(p.body, 0, 0.944, -0.927);
  let prev = new V();
  for (let j = 1; j <= 9; j++) {
    const a = j * 0.39;
    const tip = new V(0.723 * Math.sin(a), 0.749 * (1 - Math.cos(a)), -0.601 * Math.sin(a) + 0.085 * j);
    tail.taper(prev, tip, 0.185 - j * 0.005, 0.113, j % 2 ? bronze : mane);
    tail.piece(gem(0.119, 0.208, 0.104).rotateZ(-a).translate(tip.x, tip.y, tip.z), mane);
    prev = tip;
  }
  tail.piece(rock(0.209, 0.213, 0.205).translate(prev.x, prev.y, prev.z), bronze);
  tail.curve(
    [prev, prev.clone().add(new V(-0.23, -0.097, 0.299)), prev.clone().add(new V(-0.28, -0.41, 0.422))],
    [0.152, 0.095, 0],
    gold,
  );
  mount(p.tail, 'segmented-stinger', tail);
  mount(head, 'lion-mane', lion);
  mount(head, 'gaze', gaze, true);
  mount(p.body, 'haunches', body);
}

/** Two interleaved batches rise and shrink out of phase. No per-particle nodes or timers. */
function rising(p: CreatureRigParts, mount: Mount, color: string, name: string, y: number) {
  const clouds: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const g = new Relief();
    for (let j = 0; j < 13; j++)
      g.piece(
        gem(0.034, 0.081, 0.031)
          .rotateZ(0.36 * Math.sin(j))
          .translate(0.46 + (j % 4) * 0.109, 0.373 * Math.sin(j * 3.7), 0)
          .rotateY(i + j * 2.4),
        j % 3 ? color : ivory,
      );
    clouds.push(mount(p.body, name, g, true));
  }
  p.animateDetails = (t) => {
    for (const [i, m] of clouds.entries()) {
      const u = (t * 0.68 + i * 0.5) % 1;
      m.position.y = y + u * (y > 1 ? 0.85 : 1.94);
      m.rotation.y = 1.5 * t;
      m.scale.setScalar(0.001 + Math.sin(Math.PI * u));
    }
  };
}
function elemental(p: CreatureRigParts, mount: Mount) {
  p.spectral = true;
  p.hoverAmp = 0.067;
  p.baseY = 0.128;
  p.gears = [];
  const magma = new Relief(),
    crown = new Relief(),
    heat = new Relief();
  magma.taper(new V(0, 0.35, 0), new V(0, 1.72, 0), 0.16, 0.517, '#731729');
  for (let i = 0; i < 3; i++) {
    const whorl = new Relief();
    for (let j = 0; j < 7; j++) {
      const a = (j * TAU) / 7;
      const h = 0.797 + 0.261 * Math.cos(2.8 * j);
      const foot = new V(0.21 * Math.sin(a), 0, 0.21 * Math.cos(a));
      const bend = new V(0.494 * Math.sin(a + 0.57), 0.453, 0.494 * Math.cos(a + 0.57));
      whorl.curve(
        [foot, bend, new V(0.631 * Math.sin(a + 1.43), h + 0.29, 0.631 * Math.cos(a + 1.43))],
        [0.139, 0.19, 0],
        j % 2 ? fire : gold,
        5,
        5,
      );
    }
    const axis = pivot(p.body, 0, 0.061 + i * 0.344, 0);
    axis.rotation.x = -Math.PI / 2;
    p.gears.push(axis);
    mount(axis, 'vortex', whorl, true).rotation.x = Math.PI / 2;
  }
  p.gearSpeed = 1.72;
  p.head = pivot(p.body, 0, 1.949, 0.196);
  crown.piece(rock(0.329, 0.371, 0.304), '#5a1725');
  horns(crown, 0.529, blood, fire);
  eyes(heat, sun, 0.126, 0.04, 0.269);
  heat.piece(gem(0.178, 0.079, 0.052).translate(0, -0.136, 0.236), gold);
  for (let i = -2; i <= 2; i++)
    heat.piece(
      gem(0.108, 0.319 - 0.066 * Math.abs(i), 0.124)
        .rotateZ(-0.29)
        .translate(i * 0.097, 0.374, -0.066),
      i % 2 ? gold : fire,
    );
  for (const s of sides) {
    const arm = hand(p, s, 0.539, 1.623),
      flame = new Relief();
    const elbow = new V(s * 0.32, -0.543, 0.025),
      fist = new V(s * 0.447, -0.6, 0.397);
    flame.taper(new V(), elbow, 0.268, 0.131, blood);
    flame.taper(elbow, fist, 0.175, 0.134, fire);
    flame.piece(rock(0.192, 0.222, 0.19).translate(fist.x, fist.y, fist.z), gold);
    for (let i = -1; i <= 1; i++)
      flame.taper(fist, new V(fist.x + i * 0.17, -0.17 + 0.066 * i, 0.482), 0.111, 0, i ? fire : sun);
    mount(arm, 'firebrand', flame, true);
  }
  mount(p.body, 'molten-column', magma);
  mount(p.head, 'horns', crown);
  mount(p.head, 'fiery-crown', heat, true);
  rising(p, mount, gold, 'sparks', 0.672);
}

function skull(g: Relief, x: number, y: number, z: number, r: number) {
  g.piece(rock(r, r, r * 0.878).translate(x, y, z), ivory);
  g.block(x, y - 0.644 * r, z + 0.394 * r, r, 0.744 * r, 0.741 * r, '#d7ad79');
  for (const s of sides)
    g.piece(rock(r * 0.292, r * 0.332, r * 0.208).translate(x + s * r * 0.369, y, z + r * 0.753), ink);
  for (let j = -1; j <= 1; j++)
    g.block(x + j * 0.28 * r, y - 0.741 * r, z + 0.79 * r, r * 0.179, r * 0.353, r * 0.167, ivory);
}
function ossuary(p: CreatureRigParts, mount: Mount) {
  const bones = new Relief(),
    core = new Relief(),
    mask = new Relief(),
    light = new Relief();
  legs(p, mount, 0.921, '#bf9366', ivory, 0.389);
  bones.taper(new V(0, 0.81, 0), new V(0, 2.184, -0.12), 0.212, 0.197, '#987454');
  bones.piece(rock(0.509, 0.254, 0.282).translate(0, 0.933, 0), bronze);
  core.piece(rock(0.41, 0.527, 0.339), '#8939bd');
  core.piece(gem(0.241, 0.383, 0.131).translate(0, 0, 0.256), gold);
  const heart = mount(p.body, 'soul-core', core, true);
  heart.position.set(0, 1.551, 0.086);
  p.animateDetails = (t) => heart.scale.setScalar(0.908 + 0.106 * Math.sin(4.222 * t));
  for (let j = 0; j < 5; j++) {
    const r = 0.422 + j * 0.056;
    bones.curve(
      [
        new V(-r, 1.306 + j * 0.172, 0),
        new V(0, 1.374 + j * 0.172, -r * 0.851),
        new V(r, 1.29 + j * 0.172, 0),
        new V(0.04, 1.219 + j * 0.172, r * 0.85),
        new V(-r, 1.306 + j * 0.172, 0),
      ],
      [0.057, 0.067, 0.048, 0.051, 0.057],
      ivory,
      16,
      5,
    );
  }
  bones.piece(gem(0.101, 0.475, 0.103).rotateX(0.23).translate(0, 1.562, 0.461), ivory);
  for (const s of sides) {
    const arm = hand(p, s, 0.716, 1.926),
      g = new Relief();
    skull(g, 0, 0, 0, 0.363);
    skull(g, 0.22 * s, 0.193, 0, 0.189);
    g.taper(new V(0.113 * s, 0.182, -0.09), new V(0.344 * s, 0.654, -0.164), 0.103, 0, ivory);
    const elbow = new V(0.199 * s, -0.583, 0.052),
      wrist = new V(0.208 * s, -1.169, 0.293);
    g.taper(new V(), elbow, 0.157, 0.127, ivory);
    g.taper(elbow, wrist, 0.193, 0.14, '#d1ac7a');
    g.piece(rock(0.198, 0.196, 0.186).translate(wrist.x, wrist.y, wrist.z), ivory);
    talons(g, wrist, ivory, 0.377);
    for (const y of [-0.994, -0.726, -0.354])
      g.piece(new THREE.TorusGeometry(0.191, 0.036, 5, 10).rotateX(1.24).translate(0.204 * s, y, -y * 0.213), gold);
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      g.piece(
        new THREE.TorusGeometry(0.087, 0.022, 4, 8)
          .scale(0.84, 1.32, 1)
          .rotateY(i % 2 ? 1.073 : 0)
          .translate((0.197 - 0.493 * Math.sin(Math.PI * u)) * s, -0.351 - u * 0.671, 0.192),
        gold,
      );
    }
    mount(arm, 'skull-pauldron-chains', g);
  }
  p.head = pivot(p.body, 0, 2.263, 0.318);
  skull(mask, 0, 0, 0, 0.364);
  eyes(light, violet, 0.134, 0, 0.339);
  mount(p.head, 'death-mask', mask);
  mount(p.head, 'soul-fire', light, true);
  mount(p.body, 'ribcage', bones);
}

function hydra(p: CreatureRigParts, mount: Mount) {
  const scale = '#206049',
    belly = '#85954f',
    dark = '#122b30';
  const coils = new Relief();
  for (let i = 0; i < 2; i++)
    coils.piece(
      new THREE.TorusGeometry(0.914 - i * 0.247, 0.299, 7, 24)
        .rotateX(1.57)
        .rotateZ(0.128 * i)
        .translate(0, 0.297 + i * 0.342, 0),
      i ? scale : dark,
    );
  for (let i = 0; i < 18; i++)
    coils.piece(
      gem(0.141, 0.171, 0.22)
        .rotateZ(-0.49)
        .translate(1.031, 0.544, 0)
        .rotateY((i * TAU) / 18),
      i % 2 ? scale : dark,
    );
  coils.piece(rock(0.879, 0.462, 0.781, 10).translate(0, 0.537, 0), scale);
  p.coils = pivot(p.body, 0, 0, 0);
  mount(p.coils, 'coils', coils);
  p.tail = pivot(p.body, 0, 0.448, -0.73);
  const tail = new Relief();
  const lash = [new V(), new V(0.67, -0.107, -0.437), new V(1.186, -0.193, -0.252), new V(1.41, 0.138, 0.171)];
  tail.curve(lash, [0.31, 0.205, 0.106, 0], scale, 12, 8);
  const line = new THREE.CatmullRomCurve3(lash);
  for (let i = 1; i <= 7; i++) {
    const v = line.getPoint(i / 8);
    tail.piece(
      gem(0.095, 0.188, 0.127)
        .rotateZ(-0.49)
        .translate(v.x, v.y + 0.29 - i * 0.026, v.z),
      dark,
    );
  }
  mount(p.tail, 'ridged-tail', tail);
  const necks: THREE.Group[] = [];
  // Retain the three original neck pivots; two lower outriders strike from ahead of the coils.
  for (const s of [-2, -1, 0, 1, 2]) {
    const outer = Math.abs(s) === 2;
    const axis = pivot(p.body, s * 0.317, 0.553, outer ? 0.293 : -0.137);
    const neck = new Relief(),
      maw = new Relief(),
      venom = new Relief();
    const h = 1.817 - 0.372 * Math.abs(s) + s * 0.044;
    const knots = [
      new V(),
      new V(s * 0.291 + 0.095, h * 0.334, -0.317),
      new V(s * 0.473 - 0.07, h * 0.781, -0.239),
      new V(s * 0.406, h, 0.319),
    ];
    const path = new THREE.CatmullRomCurve3(knots);
    const last = path.getPoint(1);
    neck.curve(knots, [0.26, 0.222, 0.178, 0.145], scale, 13, 9);
    for (let i = 1; i < 8; i++) {
      const v = path.getPoint(i / 8),
        r = 0.26 - 0.014 * i;
      neck.piece(gem(r * 0.79, 0.161, 0.081).translate(v.x, v.y, v.z + r * 0.883), belly);
      neck.piece(
        gem(0.081, 0.181, 0.139)
          .rotateX(-0.69)
          .translate(v.x, v.y + 0.068, v.z - r),
        dark,
      );
    }
    mount(axis, outer ? `flank-neck:${s}` : `neck:${s}`, neck);
    const face = pivot(axis, last.x, last.y, last.z);
    face.scale.setScalar(outer ? 0.821 : s ? 0.91 : 1);
    face.rotation.y = -s * 0.152;
    face.rotation.x = outer ? -0.062 : 0.072;
    maw.piece(rock(0.341, 0.256, 0.417), scale);
    maw.piece(rock(0.284, 0.141, 0.379).translate(0, -0.017, 0.339), scale);
    maw.piece(rock(0.259, 0.093, 0.414).rotateX(0.284).translate(0, -0.329, 0.298), dark);
    maw.piece(rock(0.216, 0.063, 0.322).rotateX(0.284).translate(0, -0.28, 0.338), blood);
    eyes(venom, acid, 0.206, 0.097, 0.294);
    for (const d of sides) {
      maw.curve(
        [new V(0.173 * d, 0.102, 0.088), new V(0.345 * d, 0.28, -0.093), new V(0.401 * d, 0.456, -0.436)],
        [0.124, 0.076, 0],
        dark,
        5,
        6,
      );
      maw.piece(
        gem(0.138, 0.057, 0.146)
          .rotateZ(d * 0.42)
          .translate(d * 0.212, 0.174, 0.246),
        dark,
      );
      for (let i = 0; i < 3; i++)
        maw.taper(
          new V(0.189 * d, -0.087, 0.273 + i * 0.137),
          new V(0.168 * d, -0.23 - i * 0.059, 0.324 + i * 0.133),
          0.054,
          0,
          ivory,
        );
      venom.piece(gem(0.035, 0.151, 0.036).translate(0.158 * d, -0.493, 0.606), acid);
      venom.piece(gem(0.046, 0.069, 0.039).translate(0.158 * d, -0.74 - 0.102 * d, 0.606), acid);
    }
    mount(face, `fanged-head:${s}`, maw);
    mount(face, `acid:${s}`, venom, true);
    necks.push(axis);
  }
  p.animateDetails = (t) => {
    for (const [i, n] of necks.entries()) {
      const a = t * 1.684 + (i * TAU) / 5;
      n.rotation.set(0.128 * Math.sin(a), 0.216 * Math.cos(a), 0.118 * Math.sin(a * 1.264));
    }
  };
}

function marshal(p: CreatureRigParts, mount: Mount) {
  const armor = new Relief(),
    helm = new Relief(),
    visor = new Relief(),
    cape = new Relief();
  legs(p, mount, 1.031, iron, ink);
  armor.taper(new V(0, 0.827, 0), new V(0, 1.816, 0), 0.331, 0.542, ink);
  for (let j = 0; j < 4; j++)
    armor.piece(
      gem(0.436 + j * 0.058, 0.23, 0.172).translate(0, 1.056 + j * 0.169, 0.315 + j * 0.032),
      j % 2 ? iron : '#602239',
    );
  armor.piece(gem(0.152, 0.304, 0.096).translate(0, 1.506, 0.555), blood);
  p.mantle = pivot(p.body, 0, 1.768, -0.278);
  for (let i = -5; i <= 5; i++)
    cape.taper(
      new V(i * 0.095, 0, 0),
      new V(i * 0.201, -1.81 + 0.094 * Math.cos(2 * i), -0.476),
      0.121,
      0.162,
      Math.abs(i) === 5 ? blood : i % 2 ? '#3d172e' : ink,
    );
  mount(p.mantle, 'dread-cape', cape);
  p.head = pivot(p.body, 0, 2.011, 0.067);
  helm.piece(rock(0.338, 0.392, 0.334), iron);
  helm.block(0, 0, 0.292, 0.488, 0.155, 0.089, ink);
  horns(helm, 0.46, ink, blood);
  eyes(visor, '#ff152f', 0.131, 0.01, 0.345);
  helm.piece(gem(0.088, 0.382, 0.103).translate(0, 0.015, 0.298), bronze);
  for (const s of sides) {
    const arm = hand(p, s, 0.575, 1.702),
      g = new Relief();
    const wrist = new V(0.135 * s, -0.755, 0.497);
    g.taper(new V(), wrist, 0.217, 0.134, iron);
    g.piece(rock(0.171, 0.191, 0.172).translate(wrist.x, wrist.y, wrist.z), ink);
    for (let j = 0; j < 3; j++)
      g.piece(
        gem(0.37 - j * 0.039, 0.253, 0.369).translate(j * 0.035 * s, 0.026 - j * 0.147, 0.082 * j),
        j === 1 ? blood : iron,
      );
    g.taper(new V(0.102 * s, 0.097, 0), new V(0.343 * s, 0.534, 0.019), 0.129, 0, ink);
    mount(arm, 'black-plate', g, false, 'metal');
    if (s < 0) continue;
    const hilt = pivot(arm, wrist.x, wrist.y, wrist.z);
    hilt.rotation.set(0.278, 0, -0.304);
    const blade = new Relief(),
      runes = new Relief();
    blade.block(0, 0, 0, 0.079, 0.654, 0.092, bronze);
    blade.piece(gem(0.391, 0.104, 0.113).translate(0, 0.222, 0), gold);
    blade.piece(gem(0.176, 0.873, 0.096).translate(0, 0.892, 0), iron);
    for (const d of sides) {
      runes.stroke(new V(0.114 * d, 0.233, 0), new V(0.18 * d, 0.886, 0), 0.028, '#ff1940');
      runes.stroke(new V(0.18 * d, 0.886, 0), new V(0, 1.777, 0), 0.026, '#ff4433');
      for (let j = 0; j < 5; j++) {
        runes.piece(gem(0.052, 0.102, 0.028).translate(0, 0.393 + j * 0.216, 0.084 * d), fire);
        runes.piece(
          gem(0.049, 0.16, 0.04)
            .rotateZ(-0.456 * d)
            .translate(0.169 * d, 0.536 + j * 0.18, 0),
          '#df1231',
        );
      }
    }
    for (const d of sides)
      blade.curve(
        [new V(0, 0.21, 0), new V(d * 0.245, 0.229, 0), new V(d * 0.38, 0.384, -0.017)],
        [0.07, 0.062, 0],
        gold,
        5,
        6,
      );
    mount(hilt, 'runeblade', blade, false, 'metal');
    const flame = mount(hilt, 'flaming-runes', runes, true);
    p.animateDetails = (t) => {
      flame.scale.x = 1.036 + 0.058 * Math.sin(t * 9);
    };
  }
  mount(p.head, 'horned-helm', helm);
  mount(p.head, 'blazing-visor', visor, true);
  armor.piece(new THREE.TorusGeometry(0.417, 0.049, 5, 18).rotateX(1.57).translate(0, 1.82, 0), bronze);
  mount(p.body, 'cuirass', armor, false, 'metal');
}

export function createBestiaryCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  id: Id,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = BESTIARY12_MODELS[id];
  const key = `summon:${id}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0.027, hoverAmp: 0.014, fadeMats: [] };
  const mount = reliefMount(b);
  switch (id) {
    case 'orcBerserker':
    case 'minotaurCharger':
      axeBrute(parts, mount, id === 'minotaurCharger');
      break;
    case 'cultistPyromancer':
    case 'wraithReaper':
    case 'chronoArchon':
      mage(parts, mount, id);
      break;
    case 'stoneGargoyle':
    case 'trollRegenerator':
      hunched(parts, mount, id === 'stoneGargoyle');
      break;
    case 'manticoreHunter':
      manticore(parts, mount);
      break;
    case 'flameElemental':
      elemental(parts, mount);
      break;
    case 'boneGolem':
      ossuary(parts, mount);
      break;
    case 'abyssalHydra':
      hydra(parts, mount);
      break;
    case 'deathKnightMarshal':
      marshal(parts, mount);
      break;
  }
  model.scale.setScalar(def.height / def.crown);
  return b.finalize(c.id, key, def, def.height, parts);
}
