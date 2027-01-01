import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { type CreatureRigParts, legPivot, makeBuilder, sculptDragon } from './proceduralCreatures';
import { gem, type Mount, pivot, Relief, reliefMount, rock, sail } from './relief';

function mythic(id: string, radius: number, height: number) {
  return { base: `proc:${id}`, rig: 'procedural', scale: 1, radius, height } satisfies CharacterDef & {
    height: number;
  };
}
export const WAVE4A_MODELS = {
  ancientMagmaWyrm: mythic('ancientMagmaWyrm', 1.94, 5.26),
  eclipseArchlich: mythic('eclipseArchlich', 0.63, 2.71),
  pitFiendSovereign: mythic('pitFiendSovereign', 1.09, 3.64),
  astralStarTitan: mythic('astralStarTitan', 1.46, 4.65),
  bladeOfDisasterToken: mythic('bladeOfDisasterToken', 0.4, 2.4),
};
export type Wave4aModelId = keyof typeof WAVE4A_MODELS;
export function wave4aModelIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): Wave4aModelId | null {
  for (const key of [c.templateId, c.modelKey]) {
    const id = key === 'proc:summon:bladeOfDisasterToken' ? 'bladeOfDisasterToken' : key?.replace(/^proc:/, '');
    if (id && Object.hasOwn(WAVE4A_MODELS, id)) return id as Wave4aModelId;
  }
  return null;
}

const V = THREE.Vector3;
const ink = '#171126',
  bronze = '#ad602b',
  gold = '#ffbf52',
  bone = '#ffdfa4',
  coal = '#381425';
const flame = '#ff5313',
  sun = '#fff08a',
  star = '#9bfcff',
  soul = '#74ffd5',
  wine = '#8f1b34';
const sides = [-1, 1];

function archlich(parts: CreatureRigParts, mount: Mount) {
  const { body } = parts;
  parts.baseY = 0.29;
  parts.hoverAmp = 0.104;
  parts.spectral = true;
  parts.gearSpeed = 0.41;
  parts.gears = [];
  const robes = new Relief(),
    skull = new Relief(),
    eclipse = new Relief(),
    shreds = new Relief();
  robes.piece(new THREE.CylinderGeometry(0.35, 0.21, 0.77, 7).translate(0, 1.24, 0), '#352056');
  robes.piece(new THREE.CylinderGeometry(0.215, 0.5, 0.74, 9).translate(0, 0.6, 0), '#27163d');
  robes.piece(new THREE.CylinderGeometry(0.245, 0.27, 0.105, 8).translate(0, 0.94, 0), bronze);
  const mantle = pivot(body, 0, 1.6, -0.175);
  parts.mantle = mantle;
  for (let i = -4; i <= 4; i++) {
    const h = 1.31 + 0.24 * Math.cos(i * 2.2);
    shreds.piece(
      new THREE.CylinderGeometry(0.125, 0.061, h, 5)
        .scale(1, 1, 0.48)
        .translate(0, -h / 2, 0)
        .rotateZ(i * 0.097)
        .translate(i * 0.091, 0, -0.125),
      i % 2 ? '#713071' : '#42184d',
    );
    shreds.piece(
      gem(0.093, 0.21, 0.035)
        .translate(0, -h, 0)
        .rotateZ(i * 0.097)
        .translate(i * 0.091, 0, -0.125),
      i % 2 ? '#4a235c' : bronze,
    );
  }
  mount(mantle, 'tattered-mantle', shreds, false, 'cloth');
  const head = pivot(body, 0, 1.82, 0.02);
  parts.head = head;
  skull.piece(rock(0.26, 0.294, 0.224, 10), bone);
  skull.piece(gem(0.039, 0.059, 0.038).translate(0, -0.05, 0.22), ink);
  const ribs = new Relief();
  for (const s of sides) {
    skull.piece(rock(0.084, 0.051, 0.07, 6).translate(0.14 * s, -0.063, 0.163), bone);
    for (let i = 0; i < 4; i++) {
      const y = 1.19 + i * 0.101,
        w = 0.317 + i * 0.028;
      ribs.curve(
        [
          new V(s * w, y + 0.086, -0.04),
          new V(s * (w - 0.037), y + 0.05, 0.224),
          new V(s * 0.13, y - 0.043, 0.369),
          new V(s * 0.082, y - 0.015, 0.382),
        ],
        [0.021, 0.04, 0.021, 0],
        i === 3 ? gold : bone,
        6,
        5,
      );
    }
  }
  const cage = mount(body, 'floating-ribs', ribs, false, 'metal');
  parts.animateDetails = (t) => {
    cage.position.y = 0.037 * Math.sin(t * 2.7);
  };
  skull.block(0, -0.12, 0.19, 0.235, 0.156, 0.088, ink);
  for (let i = -2; i <= 2; i++) skull.block(i * 0.046, -0.144, 0.238, 0.034, 0.092, 0.021, bone);
  eclipse.piece(new THREE.CylinderGeometry(0.433, 0.433, 0.083, 24).rotateX(Math.PI / 2), '#100920');
  eclipse.piece(new THREE.TorusGeometry(0.44, 0.03, 5, 32), gold);
  for (let i = 0; i < 16; i++)
    eclipse.piece(
      gem(i % 2 ? 0.085 : 0.173, 0.055, 0.036)
        .translate(0.52, 0, 0)
        .rotateZ((i * TAU) / 16),
      i % 2 ? '#c769fa' : gold,
    );
  const sunPivot = pivot(body, 0, 1.78, -0.315);
  parts.gears.push(sunPivot);
  mount(sunPivot, 'black-sun', eclipse, true);
  for (const s of sides) {
    skull.block(s * 0.112, 0.035, 0.203, 0.165, 0.108, 0.067, ink);
    skull.piece(
      gem(0.067, 0.039, 0.04)
        .rotateZ(s * 0.3)
        .translate(s * 0.113, 0.035, 0.245),
      soul,
    );
    skull.curve(
      [new V(0.17 * s, 0.17, 0.04), new V(0.304 * s, 0.287, 0.039), new V(0.33 * s, 0.489, 0.025)],
      [0.087, 0.048, 0],
      gold,
    );
    robes.stroke(new V(0, 1.06, 0.295), new V(s * 0.305, 1.57, 0.16), 0.044, gold);
    const arm = pivot(body, s * 0.39, 1.49, 0);
    if (s < 0) parts.leftArm = arm;
    else parts.rightArm = arm;
    const sleeve = new Relief();
    sleeve.piece(gem(0.28, 0.21, 0.28).rotateZ(0.4 * s), bronze);
    sleeve.taper(new V(), new V(s * 0.27, -0.52, 0.32), 0.122, 0.215, '#552763');
    for (let i = -1; i <= 1; i++) sleeve.block(s * 0.29 + i * 0.057, -0.51, 0.51, 0.042, 0.066, 0.211, bone);
    mount(arm, 'sleeve', sleeve);
    const dial = new Relief();
    dial.dial(s < 0 ? 0.69 : 0.88, s < 0 ? soul : '#a557ed', gold);
    const axis = pivot(body, 0, s < 0 ? 0.4 : 0.83, 0);
    axis.rotation.x = -Math.PI / 2 + s * 0.22;
    parts.gears.push(axis);
    mount(axis, 'necrotic-runes', dial, true);
  }
  skull.piece(gem(0.093, 0.214, 0.071).translate(0, 0.27, 0.145), gold);
  robes.piece(gem(0.115, 0.19, 0.059).translate(0, 1.34, 0.266), soul);
  mount(body, 'vestments', robes);
  mount(head, 'death-mask', skull);
  const orb = new Relief();
  orb.piece(new THREE.IcosahedronGeometry(0.155, 1), '#3a9d94');
  orb.piece(gem(0.057, 0.112, 0.044).translate(0, 0, 0.139), '#b0ffdd');
  orb.piece(new THREE.TorusGeometry(0.2, 0.024, 4, 12).rotateY(0.49), gold);
  orb.piece(new THREE.TorusGeometry(0.21, 0.018, 4, 12).rotateX(0.94), soul);
  const drift = pivot(parts.rightArm ?? body, 0.299, -0.155, 0.5);
  parts.gears.push(drift);
  mount(drift, 'phylactery', orb, true).position.y = 0.067;
}

function champion(parts: CreatureRigParts, mount: Mount, fiend: boolean) {
  const { body } = parts;
  const plate = fiend ? '#312039' : '#b56b38',
    flesh = fiend ? '#a82e30' : '#334578';
  const light = fiend ? flame : star;
  // One shoulder axis for a two-handed swing. Both fists stay on the diagonal haft
  // even when the ordinary one-handed attack would give the off-hand a different angle.
  const yoke = fiend ? pivot(body, 0, 1.659, 0) : undefined;
  if (yoke) parts.rightArm = yoke;
  const cuirass = new Relief(),
    helm = new Relief(),
    runes = new Relief();
  const head = pivot(body, 0, 2.055, 0.015);
  parts.head = head;
  parts.wingSpeed = 2.27;
  parts.gears = [];
  parts.gearSpeed = 0.34;
  cuirass.piece(new THREE.CylinderGeometry(0.583, 0.326, 0.776, 14).scale(1, 1, 0.77).translate(0, 1.399, 0), plate);
  cuirass.piece(new THREE.TorusGeometry(0.389, 0.061, 5, 16).rotateX(1.57).translate(0, 1.763, 0), gold);
  if (!fiend) {
    cuirass.piece(new THREE.IcosahedronGeometry(0.448).scale(1.31, 1, 0.749).translate(0, 1.421, 0.185), '#425597');
    const meridian = new Relief();
    for (const s of sides)
      meridian.piece(new THREE.TorusGeometry(0.806, 0.022, 4, 28).rotateY(0.93 * s), s < 0 ? gold : star);
    const axis = pivot(body, 0, 1.773, -0.394);
    parts.gears.push(axis);
    mount(axis, 'armillary', meridian, false, 'metal');
  }
  cuirass.piece(new THREE.CylinderGeometry(0.383, 0.425, 0.18, 8).translate(0, 1.005, 0), bronze);
  cuirass.piece(gem(0.37, 0.48, 0.13).translate(0, 0.731, 0.332), fiend ? wine : '#29477f');
  cuirass.piece(gem(0.21, 0.29, 0.094).translate(0, 1.47, 0.36), gold);
  runes.piece(gem(0.114, 0.198, 0.069).translate(0, 1.47, 0.42), light);
  helm.piece(rock(0.32, 0.36, 0.291), fiend ? flesh : plate);
  helm.block(0, 0.002, 0.234, 0.48, 0.15, 0.108, ink);
  helm.block(0, -0.17, 0.19, 0.34, 0.158, 0.183, fiend ? coal : bronze);
  for (const s of sides) {
    helm.piece(
      gem(0.095, 0.037, 0.046)
        .rotateZ(s * 0.29)
        .translate(s * 0.124, 0.012, 0.292),
      fiend ? sun : star,
    );
    if (fiend) {
      const p = new V(s * 0.493, 0.257, -0.133);
      helm.curve(
        [new V(s * 0.16, 0.124, 0), p, new V(s * 0.513, 0.451, 0.011), new V(s * 0.38, 0.634, 0.098)],
        [0.162, 0.114, 0.069, 0],
        ink,
        10,
        8,
      );
      helm.taper(new V(s * 0.52, 0.38, -0.06), new V(s * 0.517, 0.445, 0.009), 0.103, 0.084, gold);
      helm.taper(new V(s * 0.137, -0.18, 0.27), new V(s * 0.192, -0.026, 0.353), 0.052, 0, bone);
      const hinge = pivot(body, 0.36 * s, 1.56, -0.26);
      if (s < 0) parts.leftWing = hinge;
      else parts.rightWing = hinge;
      const wing = sail(s, 2.13, 1.252, coal, gold, ['#a51e2d', '#df4120']);
      mount(hinge, 'hellwing', wing.frame);
      const membrane = mount(hinge, 'infernal-web', wing.skin, false, 'cloth');
      (membrane.material as THREE.Material).side = THREE.DoubleSide;
    } else {
      helm.piece(
        gem(0.081, 0.26, 0.17)
          .rotateZ(-s * 0.42)
          .translate(s * 0.26, 0.17, 0),
        gold,
      );
      const disc = new Relief();
      disc.dial(s > 0 ? 0.918 : 0.714, gold, s > 0 ? bone : star, s > 0 ? 18 : 12);
      const axis = pivot(body, 0, 1.753, s > 0 ? -0.492 : -0.555);
      axis.rotation.x = -0.19 * s;
      parts.gears.push(axis);
      mount(axis, 'solar-disc', disc, true);
    }
    const leg = new Relief();
    leg.block(0, -0.286, 0, 0.33, 0.65, 0.36, flesh);
    leg.block(0, -0.611, 0.02, 0.36, 0.52, 0.405, plate);
    leg.block(0, -0.855, 0.093, 0.391, 0.282, 0.56, ink);
    leg.block(0, -0.763, 0.093, 0.399, 0.081, 0.57, bronze);
    leg.piece(gem(0.21, 0.26, 0.145).translate(0, -0.395, 0.216), gold);
    mount(legPivot(parts, s * 0.29, 1), `greave-${s}`, leg, false, 'metal');
    for (let j = 0; j < 3; j++) {
      const y = 1.28 + j * 0.143;
      cuirass.stroke(
        new V(s * 0.15, y - 0.08, 0.317 + 0.034 * j),
        new V(s * (0.41 + 0.034 * j), y + 0.086, 0.115),
        0.052,
        gold,
      );
    }
    const arm = pivot(yoke ?? body, 0.623 * s, yoke ? 0 : 1.659, 0);
    if (!yoke) {
      if (s < 0) parts.leftArm = arm;
      else parts.rightArm = arm;
    }
    const sleeve = new Relief();
    const fist = fiend ? new V(-0.383 * s, -0.57 + 0.18 * s, 0.69) : new V(s * 0.11, -0.65, 0.32);
    const elbow = fiend ? new V(0.09 * s, -0.45, 0.25) : new V(0.06 * s, -0.34, 0.115);
    sleeve.taper(new V(), elbow, 0.193, 0.161, flesh);
    sleeve.taper(elbow, fist, 0.211, 0.157, bronze);
    sleeve.block(fist.x, fist.y, fist.z, 0.292, 0.28, 0.312, plate);
    sleeve.piece(rock(0.362, 0.289, 0.366), plate);
    sleeve.piece(gem(0.409, 0.155, 0.391).translate(0, 0.088, 0), gold);
    if (fiend) sleeve.taper(new V(s * 0.144, 0.106, 0), new V(s * 0.329, 0.487, -0.064), 0.162, 0, ink);
    sleeve.piece(rock(0.332, 0.172, 0.33).translate(0, -0.142, 0.038), bronze);
    mount(arm, 'pauldron', sleeve, false, 'metal');
  }
  if (!fiend) helm.piece(gem(0.11, 0.26, 0.32).translate(0, 0.236, 0.014), '#3655a4');
  mount(head, fiend ? 'horns' : 'celestial-helm', helm);
  mount(body, 'cuirass', cuirass, false, 'metal');
  mount(body, 'heart', runes, true);
  const shaft = new Relief(),
    crown = new Relief();
  shaft.taper(new V(0, -0.83, 0), new V(0, 1.124, 0), 0.059, 0.068, bronze);
  shaft.piece(gem(0.096, 0.171).translate(0, -0.793, 0), gold);
  if (fiend) {
    shaft.piece(rock(0.267, 0.307, 0.267).translate(0, 1.048, 0), ink);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      shaft.piece(gem(0.231, 0.135, 0.089).translate(0.232, 1.034, 0).rotateY(a), gold);
      crown.piece(
        gem(0.063, i % 2 ? 0.38 : 0.245, 0.063)
          .rotateZ(-0.21)
          .translate(0.182, 1.27, 0)
          .rotateY(a),
        i % 2 ? flame : sun,
      );
    }
    crown.piece(gem(0.155, 0.368).translate(0, 1.41, 0), flame);
  } else {
    shaft.piece(gem(0.147, 0.579, 0.075).translate(0, 1.386, 0), gold);
    crown.piece(gem(0.067, 0.449, 0.042).translate(0, 1.46, 0.054), star);
    crown.piece(gem(0.314, 0.063, 0.078).translate(0, 1.148, 0), bone);
    crown.piece(new THREE.TorusGeometry(0.201, 0.023, 4, 8).translate(0, 1.148, 0), star);
  }
  const hand = yoke ? pivot(yoke, 0.24, -0.39, 0.69) : pivot(parts.rightArm ?? body, 0.11, -0.65, 0.32);
  hand.rotation.z = fiend ? -Math.atan2(0.24, 0.18) : -0.12;
  mount(hand, fiend ? 'infernal-maul' : 'star-spear', shaft, false, 'metal');
  mount(hand, 'weapon-flare', crown, true);
}

function disasterBlade(parts: CreatureRigParts, mount: Mount) {
  parts.spectral = true;
  parts.baseY = 0.39;
  parts.hoverAmp = 0.143;
  const blade = new Relief(),
    light = new Relief();
  const grip = pivot(parts.body, 0, 0.495, 0);
  grip.rotation.set(0.09, 0.28, -0.24);
  parts.rightArm = pivot(grip, 0, 0, 0);
  blade.block(0, -0.201, 0, 0.083, 0.409, 0.081, ink);
  blade.piece(gem(0.105, 0.124).translate(0, -0.411, 0), gold);
  blade.piece(gem(0.498, 0.083, 0.103), bronze);
  blade.piece(gem(0.222, 0.982, 0.106).translate(0, 0.739, 0), '#140c2b');
  blade.taper(new V(0, 0.12, 0), new V(0, 1.326, 0), 0.187, 0.174, '#1c0c36');
  for (const s of sides) {
    const tip = new V(0, 1.743, 0),
      knee = new V(s * 0.18, 1.31, 0),
      base = new V(s * 0.177, 0.165, 0);
    blade.taper(new V(s * 0.262, 0, 0), new V(s * 0.473, 0.27, 0), 0.111, 0, '#6d308d');
    light.stroke(base, knee, 0.036, s < 0 ? '#ff1c48' : gold);
    light.stroke(knee, tip, 0.031, s < 0 ? gold : '#ff3555');
    for (let i = 0; i < 4; i++) {
      const y = 0.28 + i * 0.236;
      light.stroke(new V(0, y, s * 0.172), new V(0.055, y + 0.09, s * 0.179), 0.023, '#b13af1');
      light.stroke(new V(0.055, y + 0.09, s * 0.179), new V(0, y + 0.236, s * 0.17), 0.021, '#8032b6');
    }
  }
  light.piece(gem(0.13, 0.185, 0.139), '#ff3b48');
  mount(parts.rightArm, 'rift-blade', blade);
  mount(parts.rightArm, 'cataclysm-edge', light, true);
}

export function createWave4aCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  id: Wave4aModelId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = WAVE4A_MODELS[id];
  const key = `summon:${id}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0.035, hoverAmp: 0.016, fadeMats: [] };
  const mount = reliefMount(b);
  switch (id) {
    case 'ancientMagmaWyrm':
      sculptDragon(b, parts, 'magma');
      break;
    case 'eclipseArchlich':
      archlich(parts, mount);
      break;
    case 'pitFiendSovereign':
      champion(parts, mount, true);
      break;
    case 'astralStarTitan':
      champion(parts, mount, false);
      break;
    case 'bladeOfDisasterToken':
      disasterBlade(parts, mount);
      break;
  }
  model.scale.setScalar(def.height / (id === 'bladeOfDisasterToken' ? 2.58 : 2.77));
  return b.finalize(c.id, key, def, def.height, parts);
}
