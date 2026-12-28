import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { type CreatureRigParts, makeBuilder } from './proceduralCreatures';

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
const up = new V(0, 1, 0);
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
const gem = (x: number, y: number, z = x) => new THREE.OctahedronGeometry().scale(x, y, z);
const rock = (x: number, y: number, z: number) => new THREE.DodecahedronGeometry().scale(x, y, z);

/** A coloured relief per moving pivot. Small primitives are consumed and disposed on insertion. */
class Relief extends SpellGeometry {
  block(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    this.piece(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  }
  taper(a: THREE.Vector3, b: THREE.Vector3, base: number, tip: number, color: string) {
    const mid = a.clone().lerp(b, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize());
    this.piece(
      new THREE.CylinderGeometry(tip, base, a.distanceTo(b), 6).applyQuaternion(q).translate(mid.x, mid.y, mid.z),
      color,
    );
  }
  dial(radius: number, rim: string, glyph: string, count = 12) {
    this.piece(new THREE.TorusGeometry(radius, 0.022, 4, 36), rim);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      this.piece(
        gem(i % 3 ? 0.061 : 0.128, 0.032, 0.034)
          .translate(radius, 0, 0)
          .rotateZ(a),
        glyph,
      );
      if (i % 3 === 0) this.piece(new THREE.TorusGeometry(radius + 0.07, 0.012, 4, 6, 0.54).rotateZ(a + 0.1), rim);
    }
  }
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

/** The wyrm's fingers support scalloped sails. The sovereign's pinions instead break up into flames. */
function wing(s: number, dragon: boolean) {
  const g = new Relief();
  const root = new V();
  const elbow = new V(s * 0.61, 0.51, -0.26);
  const wrist = new V(s * 1.41, 1.36, -0.39);
  g.taper(root, elbow, 0.22, 0.16, coal);
  g.taper(elbow, wrist, 0.165, 0.115, dragon ? wine : bronze);
  g.taper(wrist, new V(s * 1.55, 1.68, -0.28), 0.13, 0, dragon ? bone : gold);
  g.stroke(elbow, wrist, 0.047, flame);
  let prev = elbow;
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    const tip = new V(s * (0.32 + 2.49 * u), -0.39 + 1.51 * u ** 2, -0.7 - 0.38 * Math.sin(u * Math.PI));
    const notch = prev
      .clone()
      .lerp(tip, 0.5)
      .lerp(wrist, dragon ? 0.19 : 0.44);
    // Duplicate the back face so both sides are lit correctly with a single FrontSide batch.
    for (const [a, b] of [
      [prev, notch],
      [notch, tip],
    ] as const) {
      const face = new THREE.BufferGeometry().setFromPoints([wrist, a, b, b, a, wrist]);
      g.piece(face, dragon ? (i % 2 ? '#902036' : '#641633') : i % 2 ? '#ff5015' : '#bf2023');
    }
    g.taper(wrist, tip, 0.074, 0.013, dragon ? coal : flame);
    g.stroke(wrist, tip.clone().lerp(wrist, 0.35), 0.031, dragon ? flame : sun);
    if (!dragon) {
      g.taper(tip, tip.clone().add(new V(0.13 * s, -0.36, -0.03)), 0.088, 0, gold);
      g.taper(notch, notch.clone().add(new V(0.17 * s, -0.5, 0)), 0.12, 0, flame);
    }
    prev = tip;
  }
  return g;
}

type Mount = (parent: THREE.Object3D, name: string, g: Relief, luminous?: boolean) => THREE.Mesh;

function magmaWyrm(parts: CreatureRigParts, mount: Mount) {
  const { body } = parts;
  parts.wingSpeed = 1.45;
  const trunk = new Relief(),
    lava = new Relief(),
    face = new Relief(),
    eyes = new Relief();
  trunk.piece(rock(0.82, 0.69, 1.28).translate(0, 1.02, -0.24), '#64192e');
  trunk.piece(rock(0.74, 0.8, 0.66).translate(0, 1.14, 0.49), wine);
  trunk.taper(new V(0, 1.23, 0.51), new V(0, 2.03, 1.03), 0.59, 0.34, '#781b32');
  for (let i = 0; i < 6; i++) {
    const y = 0.9 + 0.194 * i,
      z = 0.99 + i * 0.069;
    trunk.piece(gem(0.49 - i * 0.038, 0.21, 0.15).translate(0, y, z), i % 2 ? '#b54b30' : bronze);
    trunk.piece(
      gem(0.16, 0.37 - i * 0.024, 0.23)
        .rotateX(-0.49)
        .translate(0, 1.87 - i * 0.08, 0.38 - 0.307 * i),
      coal,
    );
    for (const s of sides) {
      const p = new V(s * (0.48 - i * 0.047), y, z + 0.03);
      const q = new V(s * (0.58 - i * 0.052), y + 0.083, z - 0.25);
      lava.stroke(p, q, 0.034, i % 3 ? flame : gold);
      lava.stroke(q, q.clone().add(new V(0, 0.11, -0.17)), 0.029, flame);
    }
  }
  const head = pivot(body, 0, 2.02, 1.08);
  parts.head = head;
  face.piece(rock(0.48, 0.38, 0.54), '#901d31');
  face.block(0, -0.025, 0.47, 0.62, 0.28, 0.66, '#8a2430');
  face.block(0, -0.29, 0.42, 0.55, 0.12, 0.64, coal);
  eyes.block(0, -0.2, 0.46, 0.48, 0.073, 0.51, flame);
  for (const s of sides) {
    for (const z of [-0.73, 0.48]) {
      const x = s * (z < 0 ? 0.63 : 0.56);
      const knee = new V(x * 1.33, 0.57, z - 0.13);
      trunk.taper(new V(x * 0.7, 1.03, z), knee, z < 0 ? 0.46 : 0.32, 0.255, '#721c2f');
      trunk.taper(knee, new V(x * 1.4, 0.17, z + 0.2), 0.23, 0.19, coal);
      trunk.block(x * 1.4, 0.14, z + 0.25, 0.48, 0.24, 0.44, wine);
      for (let i = -1; i <= 1; i++) {
        trunk.taper(
          new V(x * 1.4 + i * 0.145, 0.15, z + 0.39),
          new V(x * 1.4 + i * 0.18, 0.04, z + 0.64),
          0.09,
          0,
          bone,
        );
      }
    }
    const joint = pivot(body, s * 0.46, 1.32, -0.02);
    if (s < 0) parts.leftWing = joint;
    else parts.rightWing = joint;
    mount(joint, `magma-wing:${s}`, wing(s, true));
    for (let j = 0; j < 3; j++) {
      const horn = new V(s * (0.14 + 0.14 * j), 0.27 - j * 0.115, -0.12);
      const bend = horn.clone().add(new V(s * 0.14, 0.27 - j * 0.058, -0.19));
      face.taper(horn, bend, 0.15, 0.096, coal);
      face.taper(
        bend,
        bend.clone().add(new V(0.08 * s, 0.19 - j * 0.068, -0.39)),
        0.098,
        0,
        j === 0 ? gold : '#ef8240',
      );
      face.taper(new V(s * 0.27, -0.13, 0.41 + 0.155 * j), new V(s * 0.3, -0.29, 0.43 + 0.155 * j), 0.05, 0, bone);
    }
    face.piece(
      gem(0.21, 0.075, 0.22)
        .rotateZ(s * 0.35)
        .translate(s * 0.295, 0.185, 0.32),
      coal,
    );
    eyes.piece(
      gem(0.121, 0.056, 0.068)
        .rotateZ(s * 0.38)
        .translate(s * 0.315, 0.095, 0.39),
      sun,
    );
    face.block(s * 0.18, 0.12, 0.72, 0.095, 0.044, 0.1, ink);
  }
  face.taper(new V(0, 0.19, 0.32), new V(0, 0.53, 0.19), 0.11, 0, gold);
  mount(body, 'basalt-scales', trunk);
  mount(body, 'lava-veins', lava, true);
  mount(head, 'horn-crown', face);
  mount(head, 'furnace', eyes, true);
  const tail = pivot(body, 0, 0.94, -1.05);
  parts.tail = tail;
  const barbs = new Relief();
  let prev = new V();
  for (let i = 1; i <= 8; i++) {
    const p = new V(0.98 * Math.sin(i * 0.42), -0.57 * Math.sin(i * 0.36), -i * 0.29);
    barbs.taper(prev, p, 0.53 - i * 0.054, 0.48 - i * 0.054, i % 2 ? wine : coal);
    barbs.piece(
      gem(0.085, 0.2, 0.12)
        .rotateX(-0.5)
        .translate(p.x, p.y + 0.51 - i * 0.047, p.z),
      i % 2 ? flame : gold,
    );
    prev = p;
  }
  mount(tail, 'spined-tail', barbs);
}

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
  mount(mantle, 'tattered-mantle', shreds);
  const head = pivot(body, 0, 1.82, 0.02);
  parts.head = head;
  skull.piece(rock(0.26, 0.294, 0.224), bone);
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
    skull.taper(new V(0.17 * s, 0.17, 0.04), new V(0.33 * s, 0.489, 0.025), 0.087, 0, gold);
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
  cuirass.piece(new THREE.CylinderGeometry(0.583, 0.326, 0.776, 8).scale(1, 1, 0.77).translate(0, 1.399, 0), plate);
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
      helm.taper(new V(s * 0.16, 0.124, 0), p, 0.165, 0.124, ink);
      helm.taper(p, new V(s * 0.38, 0.634, 0.098), 0.129, 0, gold);
      helm.taper(new V(s * 0.137, -0.18, 0.27), new V(s * 0.192, -0.026, 0.353), 0.052, 0, bone);
      const hinge = pivot(body, 0.36 * s, 1.56, -0.26);
      if (s < 0) parts.leftWing = hinge;
      else parts.rightWing = hinge;
      mount(hinge, 'hellwing', wing(s, false)).scale.set(0.76, 0.81, 0.75);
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
    const x = s * 0.29;
    cuirass.block(x, 0.714, 0, 0.33, 0.65, 0.36, flesh);
    cuirass.block(x, 0.389, 0.02, 0.36, 0.52, 0.405, plate);
    cuirass.block(x, 0.145, 0.093, 0.391, 0.282, 0.56, ink);
    cuirass.block(x, 0.237, 0.093, 0.399, 0.081, 0.57, bronze);
    cuirass.piece(gem(0.21, 0.26, 0.145).translate(x, 0.605, 0.216), gold);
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
    mount(arm, 'pauldron', sleeve);
  }
  if (!fiend) helm.piece(gem(0.11, 0.26, 0.32).translate(0, 0.236, 0.014), '#3655a4');
  mount(head, fiend ? 'horns' : 'celestial-helm', helm);
  mount(body, 'cuirass', cuirass);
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
  mount(hand, fiend ? 'infernal-maul' : 'star-spear', shaft);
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
  const lit = b.mat({ color: '#ffffff', metalness: 0.26, roughness: 0.56 });
  lit.vertexColors = true;
  // Enamel is unlit rather than high-emissive: no blowout when spawn and bloom overlap.
  const enamel = b.trackMat(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true }));
  const mount: Mount = (parent, name, relief, luminous = false) =>
    b.mesh(parent, name, relief.build(), luminous ? enamel : lit, undefined, undefined, !luminous);
  switch (id) {
    case 'ancientMagmaWyrm':
      magmaWyrm(parts, mount);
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
