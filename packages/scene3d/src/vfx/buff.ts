/**
 * Ауры статусов на персонаже (пока статус висит): благословение — золотые искры по спирали, «ослаблен» (Sap) —
 * лиловые капли вниз, концентрация — мягкое кольцо у ног, яд — зелёный пар, общий — бледные искры.
 * Ключ — `instanceId` статуса; повторное наложение не плодит ауры.
 */
import { toMeters } from '@luprodo/rules';
import * as THREE from 'three';
import type { EmitterSpec, ParticleSystem } from './particles';
import { SpellGeometry, TAU } from './spellGeometry';
import { OATH_AVATARS, oathAura } from './wave4bCapstones';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

function enchant(color0: string, color1: string): EmitterSpec {
  return {
    layer: 'add',
    rate: 8,
    life: [0.5, 1.1],
    dir: UP,
    spread: 0.14,
    speed: [0.45, 0.87],
    radius: 0.42,
    shape: 'ring',
    color0,
    color1,
    size: [0.109, 0.026],
    alpha: 0.95,
    duration: Infinity,
    swirl: 2.6,
  };
}
const AURAS: Record<string, EmitterSpec> = {
  sacredWeapon: enchant('#fff9dc', '#ffac18'),
  shillelagh: enchant('#d9ff87', '#1cbf75'),
  frightened: {
    ...enchant('#391554', '#933bc4'),
    layer: 'alpha',
    rate: 9,
    size: [0.28, 0.068],
    speed: [0.72, 1.23],
    life: [1, 1.5],
    swirl: 0.8,
    alpha: 0.82,
  },
  bless: {
    layer: 'add',
    rate: 9,
    life: [1.2, 1.8],
    dir: UP,
    spread: 0.1,
    speed: [0.25, 0.5],
    radius: 0.42,
    shape: 'ring',
    color0: '#fff4b0',
    color1: '#e0a020',
    size: [0.09, 0.03],
    alpha: 1,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.4,
  },
  sapped: {
    layer: 'add',
    rate: 6,
    life: [0.8, 1.2],
    dir: DOWN,
    spread: 0.2,
    speed: [0.2, 0.5],
    radius: 0.35,
    color0: '#d6a0ff',
    color1: '#4a2080',
    size: [0.08, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  poisoned: {
    layer: 'alpha',
    rate: 5,
    life: [1, 1.6],
    dir: UP,
    spread: 0.5,
    speed: [0.1, 0.3],
    radius: 0.3,
    color0: '#9ccf4a',
    color1: '#3c5a18',
    size: [0.2, 0.45],
    alpha: 0.35,
    duration: Number.POSITIVE_INFINITY,
  },
  concentration: {
    layer: 'add',
    rate: 7,
    life: [0.8, 1.2],
    dir: UP,
    spread: 0.05,
    speed: [0.05, 0.12],
    radius: 0.5,
    shape: 'ring',
    color0: '#b8d8ff',
    color1: '#6a8ae0',
    size: [0.07, 0.02],
    alpha: 0.8,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.8,
  },
  rage: {
    layer: 'add',
    rate: 13,
    life: [0.65, 1.1],
    dir: UP,
    spread: 0.25,
    speed: [0.5, 1.1],
    radius: 0.44,
    shape: 'ring',
    color0: '#ff6a28',
    color1: '#b81414',
    size: [0.13, 0.04],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.9,
  },
  wildShape: {
    layer: 'alpha',
    rate: 5,
    life: [0.75, 1.15],
    dir: UP,
    spread: 0.18,
    speed: [0.08, 0.21],
    radius: 0.56,
    shape: 'ring',
    color0: '#b5cf8c',
    color1: '#52876a',
    size: [0.09, 0.025],
    alpha: 0.33,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.72,
  },
  innateSorcery: {
    layer: 'add',
    rate: 12,
    life: [0.75, 1.25],
    dir: UP,
    spread: 0.18,
    speed: [0.35, 0.75],
    radius: 0.44,
    shape: 'ring',
    color0: '#f5a6ff',
    color1: '#7a34ff',
    size: [0.1, 0.03],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 2.3,
  },
  bardicInspiration: {
    layer: 'add',
    rate: 9,
    life: [1.0, 1.6],
    dir: UP,
    spread: 0.16,
    speed: [0.25, 0.55],
    radius: 0.45,
    shape: 'ring',
    color0: '#ffec98',
    color1: '#ff82c4',
    size: [0.1, 0.03],
    alpha: 0.95,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.1,
  },
  hex: {
    layer: 'add',
    rate: 9,
    life: [0.85, 1.3],
    dir: DOWN,
    spread: 0.22,
    speed: [0.22, 0.55],
    radius: 0.38,
    color0: '#d466ff',
    color1: '#3b0a54',
    size: [0.1, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  huntersMark: {
    layer: 'add',
    rate: 7,
    life: [0.75, 1.15],
    dir: DOWN,
    spread: 0.18,
    speed: [0.2, 0.45],
    radius: 0.35,
    color0: '#ffa84a',
    color1: '#c42828',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
  },
  shieldOfFaith: {
    layer: 'add',
    rate: 8,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.1,
    speed: [0.2, 0.4],
    radius: 0.46,
    shape: 'ring',
    color0: '#d8f0ff',
    color1: '#f0c868',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.9,
  },
  armorOfAgathys: {
    layer: 'add',
    rate: 8,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.18,
    speed: [0.18, 0.42],
    radius: 0.46,
    shape: 'ring',
    color0: '#e8ffff',
    color1: '#4cb8f5',
    size: [0.09, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.2,
  },
  hidden: {
    layer: 'alpha',
    rate: 4.5,
    life: [0.9, 1.5],
    dir: UP,
    spread: 0.25,
    speed: [0.08, 0.22],
    radius: 0.42,
    shape: 'ring',
    color0: '#6472a0',
    color1: '#1a1e33',
    size: [0.22, 0.36],
    alpha: 0.42,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.6,
  },
  invisible: {
    layer: 'add',
    rate: 5,
    life: [0.75, 1.2],
    dir: UP,
    spread: 0.2,
    speed: [0.12, 0.28],
    radius: 0.4,
    shape: 'ring',
    color0: '#d8eeff',
    color1: '#7098d8',
    size: [0.08, 0.02],
    alpha: 0.55,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.0,
  },
  greaterInvisibility: {
    layer: 'add',
    rate: 8,
    life: [0.85, 1.35],
    dir: UP,
    spread: 0.24,
    speed: [0.18, 0.38],
    radius: 0.46,
    shape: 'ring',
    color0: '#fff2b0',
    color1: '#6ef2ff',
    size: [0.085, 0.02],
    alpha: 0.72,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.45,
  },
  shadowOfMoil: {
    layer: 'alpha',
    rate: 11,
    life: [0.75, 1.3],
    dir: UP,
    spread: 0.26,
    speed: [0.35, 0.75],
    radius: 0.48,
    shape: 'ring',
    color0: '#160726',
    color1: '#7a28c8',
    size: [0.24, 0.06],
    alpha: 0.8,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.8,
  },
  fireShieldWarm: {
    layer: 'add',
    rate: 10,
    life: [0.65, 1.1],
    dir: UP,
    spread: 0.22,
    speed: [0.4, 0.85],
    radius: 0.48,
    shape: 'ring',
    color0: '#ffe078',
    color1: '#ff3812',
    size: [0.11, 0.03],
    alpha: 0.92,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.8,
  },
  fireShieldChill: {
    layer: 'add',
    rate: 10,
    life: [0.75, 1.2],
    dir: UP,
    spread: 0.2,
    speed: [0.25, 0.55],
    radius: 0.48,
    shape: 'ring',
    color0: '#eaffff',
    color1: '#3cb4ff',
    size: [0.1, 0.03],
    alpha: 0.9,
    duration: Number.POSITIVE_INFINITY,
    swirl: -1.5,
  },
  vitriolicBurn: {
    layer: 'add',
    rate: 9,
    life: [0.6, 1.05],
    dir: UP,
    spread: 0.3,
    speed: [0.3, 0.7],
    radius: 0.36,
    shape: 'disk',
    color0: '#dcff54',
    color1: '#309c1c',
    size: [0.12, 0.03],
    alpha: 0.92,
    duration: Number.POSITIVE_INFINITY,
  },
  radiantGlow: {
    layer: 'add',
    rate: 8,
    life: [0.8, 1.3],
    dir: UP,
    spread: 0.24,
    speed: [0.2, 0.48],
    radius: 0.44,
    shape: 'ring',
    color0: '#e2ff5c',
    color1: '#72d828',
    size: [0.1, 0.03],
    alpha: 0.86,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.2,
  },
  phantasmalKiller: {
    layer: 'alpha',
    rate: 9,
    life: [0.8, 1.3],
    dir: UP,
    spread: 0.28,
    speed: [0.45, 0.9],
    radius: 0.42,
    shape: 'ring',
    color0: '#2d0626',
    color1: '#c82468',
    size: [0.24, 0.07],
    alpha: 0.82,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.4,
  },
  polymorph: {
    layer: 'add',
    rate: 6,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.2,
    speed: [0.2, 0.45],
    radius: 0.52,
    shape: 'ring',
    color0: '#fff2a4',
    color1: '#42e07c',
    size: [0.09, 0.03],
    alpha: 0.78,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.1,
  },
  arcaneEye: enchant('#ffe88a', '#64d8ff'),
  locateCreature: enchant('#ffe074', '#86e8b4'),
  divinationOmen: enchant('#fff4b8', '#c898ff'),
  // Wave 2B L11–12 status auras
  trueSeeing: enchant('#fff2a6', '#ffd242'),
  heroesFeast: enchant('#ffe478', '#5ef29e'),
  abyssalWound: {
    layer: 'add',
    rate: 8,
    life: [0.65, 1.1],
    dir: DOWN,
    spread: 0.22,
    speed: [0.3, 0.72],
    radius: 0.38,
    color0: '#ff3428',
    color1: '#6e0a16',
    size: [0.1, 0.03],
    alpha: 0.92,
    duration: Number.POSITIVE_INFINITY,
  },
  eyebite: enchant('#d88cff', '#ff58a8'),
  eyebiteAsleep: {
    layer: 'add',
    rate: 6,
    life: [1.0, 1.6],
    dir: UP,
    spread: 0.2,
    speed: [0.12, 0.3],
    radius: 0.42,
    shape: 'ring',
    color0: '#9ea8ff',
    color1: '#4238a8',
    size: [0.09, 0.03],
    alpha: 0.8,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.9,
  },
  eyebitePanicked: {
    layer: 'alpha',
    rate: 9,
    life: [0.7, 1.2],
    dir: UP,
    spread: 0.3,
    speed: [0.55, 1.05],
    radius: 0.44,
    shape: 'ring',
    color0: '#ff3878',
    color1: '#2e0a24',
    size: [0.22, 0.06],
    alpha: 0.82,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.5,
  },
  eyebiteSickened: {
    layer: 'alpha',
    rate: 7,
    life: [0.9, 1.4],
    dir: UP,
    spread: 0.38,
    speed: [0.18, 0.42],
    radius: 0.38,
    color0: '#a8f038',
    color1: '#3a5414',
    size: [0.22, 0.38],
    alpha: 0.45,
    duration: Number.POSITIVE_INFINITY,
  },
  disintegrated: {
    layer: 'alpha',
    rate: 12,
    life: [0.9, 1.5],
    dir: UP,
    spread: 0.45,
    speed: [0.28, 0.72],
    radius: 0.48,
    shape: 'disk',
    color0: '#645c66',
    color1: '#32ff68',
    size: [0.14, 0.03],
    alpha: 0.7,
    duration: Number.POSITIVE_INFINITY,
    swirl: 0.9,
  },
  harmReduction: {
    layer: 'add',
    rate: 7,
    life: [0.75, 1.2],
    dir: DOWN,
    spread: 0.2,
    speed: [0.2, 0.5],
    radius: 0.38,
    color0: '#d82874',
    color1: '#3a0a28',
    size: [0.09, 0.03],
    alpha: 0.84,
    duration: Number.POSITIVE_INFINITY,
  },
  tashaBubblingCauldron: enchant('#68ff88', '#8a48c8'),
  cauldronStrength: enchant('#ff8c38', '#ffe074'),
  cauldronFire: enchant('#ff7824', '#ffd868'),
  cauldronCold: enchant('#8ce8ff', '#3898ff'),
  cauldronLightning: enchant('#64f4ff', '#9c88ff'),
  globeOfInvulnerability: enchant('#72dcff', '#ffe484'),
  // Wave 2C VII-circle status auras
  delayedBlastFireball: enchant('#ff9c24', '#ff3810'),
  mordenkainenSword: enchant('#82d8ff', '#d07cff'),
  conjureCelestial: enchant('#fff4b8', '#ffc83c'),
  regenerate: {
    layer: 'add',
    rate: 10,
    life: [0.85, 1.4],
    dir: UP,
    spread: 0.16,
    speed: [0.28, 0.58],
    radius: 0.44,
    shape: 'ring',
    color0: '#4eff9e',
    color1: '#ffe878',
    size: [0.1, 0.03],
    alpha: 0.92,
    duration: Number.POSITIVE_INFINITY,
    swirl: 1.8,
  },
  whirlwind: enchant('#c4f4ff', '#58b8e8'),
  // Class and subclass effects use the same timed emitters as the boss statuses.
  studiedAttacks: enchant('#ffebc5', '#f88934'),
  staggeringBlow: enchant('#ffce66', '#c25325'),
  sunderingBlow: enchant('#ff9c62', '#e33934'),
  cunningObscure: enchant('#4d3579', '#170628'),
  cunningDaze: enchant('#db9ef7', '#5438ba'),
  cunningKnockOut: enchant('#4f589a', '#bdd9ff'),
  psychicVeil: enchant('#d0a6ff', '#544ddd'),
  draconicWings: enchant('#ffbe48', '#b82c18'),
  wildFalcon: enchant('#edebdf', '#aab9ec'),
  wildLion: enchant('#ffef70', '#f6861f'),
  wildRam: enchant('#b2f6d5', '#439c78'),
  rageOfTheGods: enchant('#ffecb4', '#fffafa'),
  unbreakableMajesty: enchant('#f8adef', '#fece4c'),
  tranceOfOrder: enchant('#b5e0ff', '#ffe38a'),
  overchannel: enchant('#bf51fe', '#ff4c94'),
  createThrall: enchant('#98bc49', '#7c3e9b'),
  fleshFlight: enchant('#bf5c89', '#57dbc4'),
  fleshSight: enchant('#f6d476', '#ee49ad'),
  fleshFlow: enchant('#90ffbf', '#27dda9'),
  hellPassage: enchant('#f93508', '#33001b'),
  // Boss statuses
  vampireRadiantBurn: enchant('#fff49e', '#ff8224'),
  astralHover: enchant('#c892ff', '#ffe278'),
  crimsonAirborne: enchant('#ff7024', '#ffd858'),
  eyeRayFrightened: {
    ...enchant('#391554', '#c852ff'),
    layer: 'alpha',
    rate: 9,
    size: [0.26, 0.06],
    speed: [0.65, 1.15],
    life: [0.9, 1.4],
    swirl: 1.0,
    alpha: 0.82,
  },
  crimsonFrightened: {
    ...enchant('#3a080c', '#ff2438'),
    layer: 'alpha',
    rate: 9,
    size: [0.26, 0.06],
    speed: [0.65, 1.15],
    life: [0.9, 1.4],
    swirl: 1.0,
    alpha: 0.82,
  },
  eyeRayRestrained: enchant('#ffd24a', '#a878ff'),
  lichParalysis: enchant('#aafff4', '#3e659e'),
  handCover: enchant('#e8faff', '#829dff'),
  holyBurstBlindness: enchant('#fff9ec', '#ffd345'),
  bulwarkOfForce: enchant('#efffff', '#459aff'),
  smiteOfProtection: enchant('#fffade', '#ffaf3c'),
  superiorHuntersDefense: enchant('#e8ff95', '#41985e'),
  sunbeamBlindness: enchant('#ffffff', '#ffbf22'),
  fiendAirborne: enchant('#ffac31', '#af240a'),
  conjureFeyFrightened: enchant('#f287ff', '#673599'),
  versatileDistracted: enchant('#ed9af8', '#668aff'),
  banishingSmiteOpening: enchant('#fffbe3', '#a064ff'),
  holyWeapon: enchant('#ffffff', '#ffd343'),
  misled: enchant('#7cc0fe', '#9856c1'),
  generic: {
    layer: 'add',
    rate: 4,
    life: [0.8, 1.2],
    dir: UP,
    spread: 0.3,
    speed: [0.15, 0.3],
    radius: 0.35,
    color0: '#ffffff',
    color1: '#b0b0c0',
    size: [0.06, 0.02],
    alpha: 0.6,
    duration: Number.POSITIVE_INFINITY,
  },
};

/** Статусы без ауры (видны позой или исчезновением). */
const NO_AURA = new Set([
  'prone',
  'dodging',
  'dashing',
  'disengaged',
  'surprised',
  'banished',
  'maze',
  'eyebiteResisted',
  'danceAttempt',
  'prisonBreach',
  'wingedFlight',
  'antimagicConeOff',
  'frightfulImmune',
]);

function guardians(follow: THREE.Object3D, height: number) {
  const halo = new SpellGeometry();
  const baseY = height * 0.54;
  // Внешнее кольцо эманации ближе к реальному радиусу 15 фт (~4.0 м) у пола + внутренний хоровод духов на 2.35 м.
  halo.piece(new THREE.RingGeometry(3.88, 4.02, 64).rotateX(-Math.PI / 2).translate(0, -baseY + 0.1, 0), '#ffbd23');
  halo.piece(new THREE.RingGeometry(2.26, 2.36, 64).rotateX(-Math.PI / 2), '#ffd95e');
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    halo.piece(new THREE.ConeGeometry(0.16, 0.96, 4).rotateZ(-0.28).translate(2.35, 0.34, 0).rotateY(angle), '#fffacc');
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.15, 0.11, 0.38).translate(2.22, -0.04, 0).rotateY(angle),
      '#ffae22',
    );
    halo.piece(
      new THREE.OctahedronGeometry(1).scale(0.08, 0.22, 0.08).translate(2.18, -0.24, 0).rotateY(angle),
      '#ffe966',
    );
  }
  const mesh = new THREE.Mesh(
    halo.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:spiritGuardians';
  mesh.position.y = baseY;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.set(0, time * 1.15, 0);
      mesh.position.y = baseY + 0.06 * Math.sin(time * 2.6);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Ледяная кристаллическая броня Агатиса: вращающееся кольцо осколков льда вокруг персонажа. */
function agathysFrost(ps: ParticleSystem, follow: THREE.Object3D, height: number) {
  const shards = new SpellGeometry();
  shards.piece(new THREE.RingGeometry(0.58, 0.63, 32).rotateX(-Math.PI / 2), '#7ad8ff');
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    shards.piece(
      new THREE.OctahedronGeometry(1).scale(0.08, 0.24, 0.08).rotateZ(0.22).translate(0.6, 0.16, 0).rotateY(angle),
      i % 2 ? '#e8ffff' : '#64ccff',
    );
  }
  const mesh = new THREE.Mesh(
    shards.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:armorOfAgathys';
  mesh.position.y = height * 0.48;
  follow.add(mesh);
  const emitter = ps.emit(AURAS.armorOfAgathys as EmitterSpec, follow, new THREE.Vector3(0, height * 0.2, 0));
  return {
    update(time: number) {
      mesh.rotation.set(0.1, -time * 1.35, 0);
      mesh.position.y = height * 0.48 + 0.08 * Math.sin(time * 2.6);
    },
    stop() {
      emitter.stop();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Resilient Sphere: translucent iridescent geodesic crystal force bubble encapsulating the creature. */
function resilientSphereAura(follow: THREE.Object3D, height: number) {
  const group = new THREE.Group();
  group.name = 'vfx:resilientSphere';
  const r = Math.max(0.88, height * 0.62);
  const geo = new THREE.IcosahedronGeometry(r, 2);
  const shellMat = new THREE.MeshBasicMaterial({
    color: '#76dcff',
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const wireMat = new THREE.MeshBasicMaterial({
    color: '#e6b8ff',
    transparent: true,
    opacity: 0.56,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const shell = new THREE.Mesh(geo, shellMat);
  const wire = new THREE.Mesh(geo, wireMat);
  const bandGeo = new THREE.TorusGeometry(r * 1.01, 0.022, 5, 32);
  const bandMat = new THREE.MeshBasicMaterial({
    color: '#fff6c8',
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.rotation.x = 1.2;
  group.add(shell, wire, band);
  group.position.y = height * 0.52;
  follow.add(group);
  return {
    update(time: number) {
      group.rotation.y = time * 0.55;
      band.rotation.z = time * 1.4;
      shellMat.opacity = 0.15 + 0.05 * Math.sin(time * 3.1);
      wireMat.opacity = 0.48 + 0.14 * Math.cos(time * 2.4);
    },
    stop() {
      group.removeFromParent();
      geo.dispose();
      bandGeo.dispose();
      shellMat.dispose();
      wireMat.dispose();
      bandMat.dispose();
    },
  };
}

/** Fire Shield (Warm / Chill): orbiting flame tongues or frost crystal shards around the creature. */
function fireShieldAura(ps: ParticleSystem, follow: THREE.Object3D, height: number, warm: boolean) {
  const g = new SpellGeometry();
  const ringColor = warm ? '#ff7424' : '#64dcff';
  const c0 = warm ? '#fff08a' : '#ebffff';
  const c1 = warm ? '#ff3a10' : '#2a98f5';
  g.piece(new THREE.RingGeometry(0.62, 0.68, 32).rotateX(-Math.PI / 2), ringColor);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    const shape = warm
      ? new THREE.ConeGeometry(0.085, 0.36, 4)
          .rotateZ(-0.18)
          .translate(0.66, 0.14 + (i % 2) * 0.14, 0)
          .rotateY(a)
      : new THREE.OctahedronGeometry(1)
          .scale(0.075, 0.26, 0.075)
          .rotateZ(0.24)
          .translate(0.66, 0.12 + (i % 2) * 0.14, 0)
          .rotateY(a);
    g.piece(shape, i % 2 ? c0 : c1);
  }
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = warm ? 'vfx:fireShieldWarm' : 'vfx:fireShieldChill';
  mesh.position.y = height * 0.48;
  follow.add(mesh);
  const emitter = ps.emit(
    (warm ? AURAS.fireShieldWarm : AURAS.fireShieldChill) as EmitterSpec,
    follow,
    new THREE.Vector3(0, height * 0.18, 0),
  );
  return {
    update(time: number) {
      mesh.rotation.set(0.08, time * (warm ? 1.85 : -1.55), 0);
      mesh.position.y = height * 0.48 + 0.07 * Math.sin(time * 3.1);
    },
    stop() {
      emitter.stop();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Death Ward: subtle sacred golden halo ring hovering around shoulders & light ring at feet. */
function deathWardAura(follow: THREE.Object3D, height: number) {
  const g = new SpellGeometry();
  const yShoulder = height * 0.72;
  g.piece(new THREE.TorusGeometry(0.48, 0.022, 6, 32).rotateX(Math.PI / 2).translate(0, yShoulder, 0), '#ffe478');
  g.piece(new THREE.RingGeometry(0.54, 0.6, 32).rotateX(-Math.PI / 2).translate(0, 0.06, 0), '#fff6cc');
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4;
    g.piece(
      new THREE.OctahedronGeometry(0.048)
        .scale(0.8, 1.6, 0.8)
        .translate(Math.cos(a) * 0.5, yShoulder + 0.04, Math.sin(a) * 0.5),
      '#fffbe0',
    );
  }
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.74,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:deathWard';
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.y = time * 0.9;
      mesh.material.opacity = 0.64 + 0.16 * Math.sin(time * 2.6);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Freedom of Movement: shimmering golden wind ribbons circling the creature's feet. */
function freedomWindAura(follow: THREE.Object3D) {
  const g = new SpellGeometry();
  for (let r = 0; r < 3; r++) {
    const a0 = (r * TAU) / 3;
    let prev = new THREE.Vector3(Math.cos(a0) * 0.52, 0.1 + r * 0.12, Math.sin(a0) * 0.52);
    for (let s = 1; s <= 12; s++) {
      const u = s / 12;
      const a = a0 + u * Math.PI * 1.15;
      const rad = 0.52 + 0.08 * Math.sin(u * Math.PI);
      const p = new THREE.Vector3(Math.cos(a) * rad, 0.1 + r * 0.12 + 0.18 * Math.sin(u * Math.PI), Math.sin(a) * rad);
      g.stroke(prev, p, 0.018 * (1 - 0.35 * u), s % 2 ? '#ffe98a' : '#a8f8ff');
      prev = p;
    }
  }
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:freedomOfMovement';
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.y = time * 2.4;
      mesh.position.y = 0.04 * Math.sin(time * 3.5);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Stoneskin: warm amber geometric earth-rune facets orbiting torso. */
function stoneskinAura(follow: THREE.Object3D, height: number) {
  const g = new SpellGeometry();
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    const y = i % 2 === 0 ? 0.12 : -0.1;
    g.piece(
      new THREE.OctahedronGeometry(0.11, 0)
        .scale(0.85, 1.35, 0.45)
        .rotateY(-a)
        .translate(Math.cos(a) * 0.56, y, Math.sin(a) * 0.56),
      i % 2 ? '#e6a84c' : '#a87c3e',
    );
  }
  g.piece(new THREE.RingGeometry(0.52, 0.57, 6).rotateX(-Math.PI / 2), '#d89b3c');
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:stoneskin';
  mesh.position.y = height * 0.52;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.y = time * 0.72;
      mesh.position.y = height * 0.52 + 0.05 * Math.sin(time * 2.1);
    },
    stop() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Shadow of Moil: dark eclipse ground aura + orbiting black-violet necrotic flame wisps. */
function shadowOfMoilAura(ps: ParticleSystem, follow: THREE.Object3D, height: number) {
  const g = new SpellGeometry();
  g.piece(new THREE.RingGeometry(0.52, 0.76, 36).rotateX(-Math.PI / 2).translate(0, 0.05, 0), '#140624');
  g.piece(new THREE.RingGeometry(0.74, 0.8, 36).rotateX(-Math.PI / 2).translate(0, 0.06, 0), '#8834d8');
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    const y = height * (0.28 + 0.42 * ((i * 0.37) % 1));
    g.piece(
      new THREE.ConeGeometry(0.08, 0.34, 4).translate(Math.cos(a) * 0.62, y, Math.sin(a) * 0.62),
      i % 2 ? '#220838' : '#a448ff',
    );
  }
  const mesh = new THREE.Mesh(
    g.build(),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'vfx:shadowOfMoil';
  follow.add(mesh);
  const emitter = ps.emit(AURAS.shadowOfMoil as EmitterSpec, follow, new THREE.Vector3(0, height * 0.16, 0));
  return {
    update(time: number) {
      mesh.rotation.y = -time * 1.45;
      mesh.material.opacity = 0.76 + 0.14 * Math.sin(time * 3.8);
    },
    stop() {
      emitter.stop();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

/** Watery Sphere Engulfed: translucent swirling sapphire bubble encasing the restrained creature. */
function wateryEngulfedAura(follow: THREE.Object3D, height: number) {
  const geo = new THREE.IcosahedronGeometry(Math.max(0.72, height * 0.48), 1);
  const mat = new THREE.MeshBasicMaterial({
    color: '#34a8ff',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'vfx:waterySphereEngulfed';
  mesh.position.y = height * 0.52;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.set(time * 0.8, time * 1.4, 0);
      mesh.position.y = height * 0.52 + 0.06 * Math.sin(time * 3.0);
    },
    stop() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}

interface GroundAuraSpec {
  radius: number;
  color: string;
  accent: string;
  opacity: number;
  spin: number;
  orbitMotes?: { count: number; colors: readonly string[]; heightFactor: number };
}

const GROUND_AURAS: Readonly<Record<string, GroundAuraSpec>> = {
  circleOfPower: { radius: 9, color: '#ffd150', accent: '#fff7db', opacity: 0.36, spin: -0.18 },
  auraOfProtection: { radius: 3.0, color: '#ffd966', accent: '#fff4c2', opacity: 0.46, spin: 0.25 },
  auraOfDevotion: { radius: 3.18, color: '#e8f4ff', accent: '#ffffff', opacity: 0.44, spin: -0.28 },
  auraOfWarding: { radius: 3.18, color: '#4ee694', accent: '#ffe074', opacity: 0.46, spin: 0.32 },
  auraOfAlacrity: { radius: 3.18, color: '#ffbc42', accent: '#fff0a4', opacity: 0.46, spin: 0.65 },
  auraOfLife: {
    radius: 4.3,
    color: '#ff96c4',
    accent: '#fff2cc',
    opacity: 0.42,
    spin: 0.24,
    orbitMotes: { count: 6, colors: ['#ffb4d8', '#fff5cc'], heightFactor: 0.35 },
  },
  auraOfPurity: {
    radius: 4.3,
    color: '#bfe8ff',
    accent: '#ffffff',
    opacity: 0.42,
    spin: -0.24,
    orbitMotes: { count: 6, colors: ['#d8f6ff', '#ffffff'], heightFactor: 0.45 },
  },
  auraOfVitality: {
    radius: 3.8,
    color: '#66ef98',
    accent: '#ffe680',
    opacity: 0.44,
    spin: 0.32,
    orbitMotes: { count: 5, colors: ['#88ffb2', '#fff098'], heightFactor: 0.3 },
  },
  fountOfMoonlight: {
    radius: 3.1,
    color: '#a8e4ff',
    accent: '#ffffff',
    opacity: 0.54,
    spin: 0.48,
    orbitMotes: { count: 6, colors: ['#d6f6ff', '#b8c8ff'], heightFactor: 0.55 },
  },
  conjureWoodlandBeings: {
    radius: 3.0,
    color: '#5cf08e',
    accent: '#d48cff',
    opacity: 0.54,
    spin: 0.72,
    orbitMotes: { count: 6, colors: ['#78ffaa', '#e098ff', '#fff09c'], heightFactor: 0.52 },
  },
  conjureMinorElementals: {
    radius: 4.4,
    color: '#ff8a34',
    accent: '#6ae8ff',
    opacity: 0.5,
    spin: 0.64,
    orbitMotes: { count: 6, colors: ['#ff7a24', '#6ee8ff', '#ffe266'], heightFactor: 0.5 },
  },
};

/** Clean, subtle, readable translucent ground aura ring (+ optional orbiting motes) without clutter. */
function groundGeometry(spec: GroundAuraSpec, height: number) {
  const g = new SpellGeometry();
  const r = spec.radius;
  g.piece(new THREE.RingGeometry(r - 0.12, r, 56).rotateX(-Math.PI / 2).translate(0, 0.055, 0), spec.color);
  g.piece(new THREE.RingGeometry(r - 0.24, r - 0.2, 48).rotateX(-Math.PI / 2).translate(0, 0.052, 0), spec.accent);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    g.piece(
      new THREE.OctahedronGeometry(0.06)
        .scale(1, 0.5, 1.8)
        .rotateY(-a)
        .translate(Math.cos(a) * (r - 0.06), 0.07, Math.sin(a) * (r - 0.06)),
      spec.accent,
    );
  }
  if (spec.orbitMotes) {
    const { count, colors, heightFactor } = spec.orbitMotes;
    const orbitR = Math.min(r * 0.55, 1.45);
    const yBase = height * heightFactor;
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      g.piece(
        new THREE.OctahedronGeometry(0.09, 0)
          .scale(0.8, 1.35, 0.8)
          .translate(Math.cos(a) * orbitR, yBase + (i % 2) * 0.24, Math.sin(a) * orbitR),
        colors[i % colors.length] as string,
      );
    }
  }
  return g.build();
}

function groundAura(status: string, spec: GroundAuraSpec, follow: THREE.Object3D, geometry: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: spec.opacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = `vfx:${status}`;
  mesh.renderOrder = 3;
  follow.add(mesh);
  return {
    update(time: number) {
      mesh.rotation.y = time * spec.spin;
      mesh.material.opacity = spec.opacity * (0.86 + 0.14 * Math.sin(time * 2.2));
    },
    stop() {
      mesh.removeFromParent();
      mesh.material.dispose();
    },
  };
}

// Use one local-space batch per status, even for a cluster of orbiting stars.
const ORBITS = new Set([
  'hypnotized',
  'holdPerson',
  'paralyzed',
  'stunned',
  'faerieFire',
  'confused',
  'compelled',
  'dominated',
  'ottoIrresistibleDance',
  'ottoBriefDance',
  'suggestRetreat',
  'suggestDrop',
  'suggestFreeze',
  'mentalPrison',
  'fleshToStone',
  'turnedToStone',
  'petrified',
  'pillarPinned',
  'trueSeeing',
  // Wave 2C bespoke 3D status rings/crowns
  'crownOfStars',
  'gravitySuspended',
  'whirlwindCaught',
  'indigoRay',
  'violetRay',
  'deafened',
  'eyeRayParalyzed',
  // Wave 2D VIII-circle status crowns & rings
  'powerWordStun',
  'wordHalt',
  'sunburst',
  'befuddlement',
  'mindBlank',
]);
function orbit(status: string, follow: THREE.Object3D, height: number, geometry: THREE.BufferGeometry) {
  const high =
    status === 'stunned' ||
    status === 'hypnotized' ||
    status === 'confused' ||
    status === 'compelled' ||
    status === 'dominated' ||
    status === 'suggestRetreat' ||
    status === 'suggestDrop' ||
    status === 'suggestFreeze' ||
    status === 'trueSeeing' ||
    status === 'crownOfStars' ||
    status === 'violetRay' ||
    status === 'deafened' ||
    status === 'powerWordStun' ||
    status === 'sunburst' ||
    status === 'befuddlement' ||
    status === 'mindBlank';
  const low = status === 'pillarPinned' || status === 'gravitySuspended' || status === 'wordHalt';
  const baseY = high ? height + 0.24 : low ? 0.36 : height * 0.52;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = `vfx:${status}`;
  follow.add(mesh);
  mesh.position.y = baseY;
  return {
    update(time: number) {
      mesh.rotation.y = time * (high ? 2.36 : 1.04);
      mesh.position.y = baseY + 0.051 * Math.sin(time * 3);
      mesh.material.opacity = 0.86 + 0.14 * Math.sin(time * 6);
    },
    stop() {
      mesh.removeFromParent();
      mesh.material.dispose();
    },
  };
}
function orbitGeometry(status: string, height: number) {
  const g = new SpellGeometry();
  if (status === 'stunned') {
    for (let i = 0; i < 3; i++) {
      const shape = new THREE.Shape();
      for (let j = 0; j < 10; j++) {
        const a = (j * Math.PI) / 5,
          r = j % 2 ? 0.068 : 0.169;
        if (!j) shape.moveTo(0, r);
        else shape.lineTo(r * Math.sin(a), r * Math.cos(a));
      }
      g.piece(
        new THREE.ExtrudeGeometry(shape, { depth: 0.054, bevelEnabled: false })
          .rotateX(-0.74)
          .translate(0, 0, 0.39)
          .rotateY((i * TAU) / 3),
        '#ffdf45',
      );
    }
  } else if (status === 'confused') {
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3;
      g.piece(
        new THREE.TorusGeometry(0.36, 0.032, 5, 18, 3.8).rotateX(1.1 + i * 0.2).rotateY(a),
        i % 2 ? '#ffba42' : '#c864ff',
      );
      g.piece(new THREE.OctahedronGeometry(0.075).translate(Math.cos(a) * 0.38, 0.12, Math.sin(a) * 0.38), '#ffe478');
    }
  } else if (status === 'compelled') {
    for (let i = 0; i < 2; i++) {
      g.piece(
        new THREE.TorusGeometry(0.38 + i * 0.12, 0.025, 5, 24).rotateX(Math.PI / 2).translate(0, i * 0.12, 0),
        i === 0 ? '#ffe074' : '#ff82c4',
      );
    }
  } else if (status === 'dominated') {
    g.piece(new THREE.TorusGeometry(0.34, 0.03, 6, 20).rotateX(Math.PI / 2), '#d870ff');
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      g.piece(
        new THREE.ConeGeometry(0.055, 0.2, 4).translate(Math.cos(a) * 0.34, 0.12, Math.sin(a) * 0.34),
        i % 2 ? '#ffe478' : '#e688ff',
      );
    }
  } else if (status === 'ottoIrresistibleDance' || status === 'ottoBriefDance') {
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(
        new THREE.SphereGeometry(0.09, 7, 5)
          .scale(1.2, 0.7, 1)
          .translate(Math.cos(a) * 0.56, (i % 3) * 0.16 - 0.12, Math.sin(a) * 0.56),
        i % 2 ? '#ff84f8' : '#ffe066',
      );
      g.stroke(
        new THREE.Vector3(Math.cos(a) * 0.62, (i % 3) * 0.16 - 0.12, Math.sin(a) * 0.62),
        new THREE.Vector3(Math.cos(a) * 0.62, (i % 3) * 0.16 + 0.24, Math.sin(a) * 0.62),
        0.022,
        '#fff4a8',
      );
    }
    g.piece(new THREE.TorusGeometry(0.56, 0.026, 5, 28).rotateX(Math.PI / 2), '#ff70e4');
  } else if (status === 'suggestRetreat' || status === 'suggestDrop' || status === 'suggestFreeze') {
    const col = status === 'suggestFreeze' ? '#8ce8ff' : status === 'suggestDrop' ? '#ff9848' : '#ff82d8';
    g.piece(new THREE.TorusGeometry(0.36, 0.028, 5, 24).rotateX(Math.PI / 2), col);
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.piece(new THREE.OctahedronGeometry(0.075).translate(Math.cos(a) * 0.36, 0.08, Math.sin(a) * 0.36), '#fff4b8');
    }
  } else if (status === 'mentalPrison') {
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      g.piece(
        new THREE.OctahedronGeometry(1).scale(0.06, 0.72, 0.06).translate(Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58),
        i % 2 ? '#e83399' : '#ff88dc',
      );
    }
    for (const y of [-0.45, 0.45]) {
      g.piece(new THREE.TorusGeometry(0.58, 0.028, 5, 24).rotateX(Math.PI / 2).translate(0, y, 0), '#ff4ca8');
    }
  } else if (status === 'fleshToStone' || status === 'turnedToStone' || status === 'petrified') {
    const col = status === 'turnedToStone' || status === 'petrified' ? '#7a7570' : '#b89f82';
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(
        new THREE.OctahedronGeometry(0.14)
          .scale(1.1, 1.8, 0.5)
          .rotateY(-a)
          .translate(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56),
        i % 2 ? col : '#9e958a',
      );
    }
    g.piece(new THREE.TorusGeometry(0.56, 0.04, 5, 18).rotateX(Math.PI / 2), col);
  } else if (status === 'crownOfStars') {
    // Iconic orbiting crown of 7 radiant four-pointed stars above head/shoulders
    g.piece(new THREE.TorusGeometry(0.64, 0.018, 5, 36).rotateX(Math.PI / 2), '#ffeb9a');
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      const sx = Math.cos(a) * 0.64;
      const sy = 0.08 * Math.sin(i * 1.9);
      const sz = Math.sin(a) * 0.64;
      const col = i % 3 === 0 ? '#ffe06e' : i % 3 === 1 ? '#82f0ff' : '#ffd0eb';
      g.piece(new THREE.OctahedronGeometry(0.11).scale(0.32, 1.8, 0.32).translate(sx, sy, sz), col);
      g.piece(new THREE.OctahedronGeometry(0.11).scale(1.8, 0.32, 0.32).translate(sx, sy, sz), col);
      g.piece(new THREE.OctahedronGeometry(0.065).translate(sx, sy, sz), '#ffffff');
    }
  } else if (status === 'gravitySuspended') {
    for (const y of [0, 0.52, 1.04]) {
      g.piece(
        new THREE.TorusGeometry(0.56 - y * 0.08, 0.025, 5, 24).rotateX(Math.PI / 2).translate(0, y, 0),
        y === 0.52 ? '#a86cff' : '#64dcff',
      );
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.piece(new THREE.ConeGeometry(0.08, 0.28, 4).translate(Math.cos(a) * 0.54, 0.28, Math.sin(a) * 0.54), '#c4f4ff');
    }
  } else if (status === 'whirlwindCaught') {
    for (let i = 0; i < 4; i++) {
      const u = i / 3;
      g.piece(
        new THREE.TorusGeometry(0.46 + u * 0.22, 0.032, 5, 20, Math.PI * 1.4)
          .rotateX(Math.PI / 2)
          .rotateY(i * 1.4)
          .translate(0, (u - 0.5) * 1.1, 0),
        i % 2 ? '#e8fbff' : '#6ec8f2',
      );
    }
  } else if (status === 'indigoRay') {
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(
        new THREE.OctahedronGeometry(0.12)
          .scale(0.85, 2.2, 0.5)
          .rotateY(-a)
          .translate(Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58),
        i % 2 ? '#4f3eff' : '#8e7aff',
      );
    }
    g.piece(new THREE.TorusGeometry(0.58, 0.032, 5, 18).rotateX(Math.PI / 2), '#6854ff');
  } else if (status === 'violetRay') {
    g.piece(new THREE.TorusGeometry(0.48, 0.036, 6, 24).rotateX(Math.PI / 2), '#c844ff');
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(new THREE.OctahedronGeometry(0.08).translate(Math.cos(a) * 0.48, 0.08, Math.sin(a) * 0.48), '#f0c4ff');
    }
  } else if (status === 'deafened') {
    g.piece(new THREE.TorusGeometry(0.42, 0.025, 5, 20, Math.PI * 1.2).rotateX(Math.PI / 2), '#928ca8');
    g.piece(new THREE.TorusGeometry(0.32, 0.02, 5, 18, Math.PI * 0.9).rotateX(Math.PI / 2).rotateY(Math.PI), '#d0c8e4');
  } else if (status === 'powerWordStun') {
    // Imperial golden-violet spoken-word stasis crown + downward lock needles
    g.piece(new THREE.TorusGeometry(0.48, 0.036, 6, 28).rotateX(Math.PI / 2), '#ffe066');
    g.piece(new THREE.TorusGeometry(0.32, 0.024, 5, 6).rotateX(Math.PI / 2).translate(0, 0.08, 0), '#c464ff');
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.stroke(
        new THREE.Vector3(Math.cos(a) * 0.48, 0.14, Math.sin(a) * 0.48),
        new THREE.Vector3(Math.cos(a) * 0.42, -0.22, Math.sin(a) * 0.42),
        0.028,
        i % 2 ? '#fff6c8' : '#b85eff',
      );
    }
  } else if (status === 'wordHalt') {
    // Low ankle-locking amber-violet halt shackle ring
    g.piece(new THREE.TorusGeometry(0.56, 0.038, 6, 24).rotateX(Math.PI / 2), '#c464ff');
    g.piece(new THREE.TorusGeometry(0.46, 0.024, 5, 24).rotateX(Math.PI / 2).translate(0, 0.08, 0), '#ffe074');
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.piece(
        new THREE.BoxGeometry(0.12, 0.24, 0.08).rotateY(-a).translate(Math.cos(a) * 0.56, 0.06, Math.sin(a) * 0.56),
        i % 2 ? '#ffd258' : '#a858e8',
      );
    }
  } else if (status === 'sunburst') {
    // Blinding solar corona ring with radiating white-gold flare spikes
    g.piece(new THREE.TorusGeometry(0.44, 0.03, 6, 28).rotateX(Math.PI / 2), '#fff8c8');
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      g.piece(
        new THREE.OctahedronGeometry(0.085)
          .scale(0.55, 2.1, 0.55)
          .rotateZ(Math.PI / 2)
          .rotateY(-a)
          .translate(Math.cos(a) * 0.54, (i % 2) * 0.06, Math.sin(a) * 0.54),
        i % 2 ? '#ffffff' : '#ffcf48',
      );
    }
  } else if (status === 'befuddlement') {
    // Chaotic scrambled-mind broken arcs & jagged magenta/amber/cyan shards
    const pal = ['#ff38b4', '#b842ff', '#ffe248', '#44e8ff'];
    for (let i = 0; i < 3; i++) {
      g.piece(
        new THREE.TorusGeometry(0.36 + i * 0.09, 0.025, 5, 16, Math.PI * 1.15)
          .rotateX(0.65 + i * 0.45)
          .rotateY((i * TAU) / 3),
        pal[i] as string,
      );
    }
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(
        new THREE.TetrahedronGeometry(0.075)
          .rotateZ(i * 1.2)
          .translate(Math.cos(a) * 0.48, ((i % 3) - 1) * 0.14, Math.sin(a) * 0.48),
        pal[i % pal.length] as string,
      );
    }
  } else if (status === 'mindBlank') {
    // Serene opalescent diamond-mirror gyro mind ward
    g.piece(new THREE.TorusGeometry(0.46, 0.022, 6, 32).rotateX(Math.PI / 2), '#e8fbff');
    g.piece(new THREE.TorusGeometry(0.38, 0.018, 5, 28).rotateX(0.85), '#d4b8ff');
    g.piece(new THREE.TorusGeometry(0.38, 0.018, 5, 28).rotateZ(0.85), '#9cf0ff');
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      g.piece(new THREE.OctahedronGeometry(0.065).translate(Math.cos(a) * 0.46, 0.04, Math.sin(a) * 0.46), '#ffffff');
    }
  } else if (status === 'pillarPinned') {
    g.piece(new THREE.TorusGeometry(0.56, 0.055, 6, 12).rotateX(Math.PI / 2), '#b88c5a');
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      g.piece(
        new THREE.CylinderGeometry(0.08, 0.12, 0.48, 5).translate(Math.cos(a) * 0.52, 0.04, Math.sin(a) * 0.52),
        i % 2 ? '#8f6c4a' : '#fba332',
      );
    }
  } else if (status === 'trueSeeing') {
    g.piece(new THREE.TorusGeometry(0.28, 0.026, 5, 22), '#ffe066');
    g.piece(new THREE.OctahedronGeometry(0.1).scale(0.55, 1.4, 0.55), '#ffffff');
    for (const s of [-1, 1]) {
      g.stroke(new THREE.Vector3(-0.46, 0, 0), new THREE.Vector3(0, s * 0.24, 0), 0.022, '#ffdf60');
      g.stroke(new THREE.Vector3(0, s * 0.24, 0), new THREE.Vector3(0.46, 0, 0), 0.022, '#ffdf60');
    }
  } else if (status === 'hypnotized') {
    for (let i = 0; i < 3; i++)
      g.piece(
        new THREE.TorusGeometry(0.39, 0.035, 5, 20, 4.52)
          .rotateZ((i * TAU) / 3)
          .rotateX(1.23)
          .rotateY((i * TAU) / 3),
        ['#ff7dfa', '#7ffaff', '#e9a1ff'][i] as string,
      );
  } else if (status === 'faerieFire') {
    for (let i = 0; i < 14; i++) {
      const y = height * (((i * 0.618) % 1) - 0.44);
      for (const side of [false, true])
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.038, 0.098, 0.038)
            .rotateZ(side ? Math.PI / 2 : 0)
            .translate(0, y, 0.53)
            .rotateY(i * 2.35),
          i % 3 ? '#d977ff' : '#ffdb68',
        );
    }
  } else {
    for (const k of [-1, 1]) {
      g.piece(
        new THREE.TorusGeometry(0.52, 0.041, 5, 32)
          .rotateX(Math.PI / 2)
          .rotateZ(k * 0.31)
          .translate(0, k * 0.132, 0),
        '#ffa521',
      );
      for (let i = 0; i < 8; i++)
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.054, 0.103, 0.054)
            .translate(0, 0, 0.52)
            .rotateY((i * TAU) / 8)
            .rotateZ(k * 0.31)
            .translate(0, k * 0.132, 0),
          '#fff4a8',
        );
    }
  }
  return g.build();
}

export interface AuraSet {
  update(time: number): void;
  add(key: string, statusId: string, follow: THREE.Object3D, height: number): void;
  remove(key: string): void;
  removeAll(prefix: string): void;
  clear(): void;
}

/** Antimagic Field: persistent visible 10ft (3.0m) radius null-void hemisphere dome suppressing magic. */
function antimagicFieldAura(follow: THREE.Object3D) {
  const r = toMeters({ ft: 10 }); // 3.0m
  const group = new THREE.Group();
  group.name = 'vfx:antimagicField';

  // Dark cool-void null hemisphere (`NormalBlending` so it unmistakably snuffs magic out)
  const domeGeo = new THREE.SphereGeometry(r, 36, 16, 0, TAU, 0, Math.PI / 2);
  const domeMat = new THREE.MeshBasicMaterial({
    color: '#14191b',
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = 'antimagicField:dome';

  // Geodesic null-lattice meridians & latitude suppression bands + anti-rune ticks
  const linesG = new SpellGeometry();
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    linesG.piece(new THREE.TorusGeometry(r, 0.022, 4, 28, Math.PI / 2).rotateY(a), i % 2 ? '#384443' : '#bfcbca');
    // Cancelled-rune diamond markers along lower hemisphere
    const mx = Math.cos(a) * r * 0.94;
    const mz = Math.sin(a) * r * 0.94;
    linesG.piece(new THREE.OctahedronGeometry(0.11).scale(0.65, 1.5, 0.65).translate(mx, r * 0.34, mz), '#e3ede8');
  }
  for (const frac of [0.28, 0.6, 0.84]) {
    const rr = r * Math.sqrt(1 - frac * frac);
    linesG.piece(
      new THREE.TorusGeometry(rr, 0.02, 5, 48).rotateX(Math.PI / 2).translate(0, r * frac, 0),
      frac === 0.6 ? '#c1caca' : '#455150',
    );
  }
  const latticeGeo = linesG.build();
  const latticeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
  });
  const lattice = new THREE.Mesh(latticeGeo, latticeMat);
  lattice.name = 'antimagicField:lattice';

  // Crisp 10ft ground boundary ring so allies & enemies clearly see the suppression edge
  const rimG = new SpellGeometry();
  rimG.piece(new THREE.RingGeometry(r - 0.14, r, 64).rotateX(-Math.PI / 2).translate(0, 0.06, 0), '#162323');
  rimG.piece(new THREE.RingGeometry(r - 0.28, r - 0.22, 56).rotateX(-Math.PI / 2).translate(0, 0.055, 0), '#e5eee7');
  const rimGeo = rimG.build();
  const rimMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.name = 'antimagicField:boundary';
  rim.renderOrder = 3;

  // Tilted counter-rotating null-ring bands orbiting inside the shell
  const orbitGeo = new THREE.TorusGeometry(r * 0.92, 0.024, 5, 48);
  const orbitMat = new THREE.MeshBasicMaterial({
    color: '#abbcb8',
    transparent: true,
    opacity: 0.34,
    blending: THREE.NormalBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const orbitBand = new THREE.Mesh(orbitGeo, orbitMat);
  orbitBand.position.y = r * 0.48;
  orbitBand.rotation.x = 1.25;
  orbitBand.scale.setScalar(0.76);
  orbitBand.name = 'antimagicField:band';

  group.add(dome, lattice, rim, orbitBand);
  follow.add(group);
  return {
    update(time: number) {
      lattice.rotation.y = -time * 0.22;
      rim.rotation.y = time * 0.14;
      orbitBand.rotation.z = time * 0.45;
      domeMat.opacity = 0.11 + 0.025 * Math.sin(time * 2.1);
      latticeMat.opacity = 0.4 + 0.09 * Math.cos(time * 1.9);
      rimMat.opacity = 0.82 + 0.1 * Math.sin(time * 2.5);
    },
    stop() {
      group.removeFromParent();
      domeGeo.dispose();
      domeMat.dispose();
      latticeGeo.dispose();
      latticeMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      orbitGeo.dispose();
      orbitMat.dispose();
    },
  };
}

/** Holy Aura: persistent 30ft (9.0m) radiant golden-ivory halo + overhead celestial nimbus. */
function holyAuraEffect(follow: THREE.Object3D, height: number) {
  const r = toMeters({ ft: 30 }); // 9.0m
  const group = new THREE.Group();
  group.name = 'vfx:holyAura';

  // Crisp expansive 30ft perimeter halo with 12 compass sunbeam notches + inner 2.7m choir ring
  const groundG = new SpellGeometry();
  groundG.piece(new THREE.RingGeometry(r - 0.22, r, 72).rotateX(-Math.PI / 2).translate(0, 0.06, 0), '#ffe474');
  groundG.piece(new THREE.RingGeometry(r - 0.46, r - 0.36, 72).rotateX(-Math.PI / 2).translate(0, 0.054, 0), '#fffbe4');
  groundG.piece(new THREE.RingGeometry(2.6, 2.76, 48).rotateX(-Math.PI / 2).translate(0, 0.058, 0), '#ffd858');
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    groundG.stroke(
      new THREE.Vector3(Math.cos(a) * (r - 1.25), 0.065, Math.sin(a) * (r - 1.25)),
      new THREE.Vector3(Math.cos(a) * (r - 0.08), 0.065, Math.sin(a) * (r - 0.08)),
      0.075,
      i % 2 ? '#fffce8' : '#ffd248',
    );
    groundG.piece(
      new THREE.OctahedronGeometry(0.14)
        .scale(0.8, 0.45, 1.8)
        .rotateY(-a)
        .translate(Math.cos(a) * (r - 0.12), 0.09, Math.sin(a) * (r - 0.12)),
      '#ffffff',
    );
  }
  const groundGeo = groundG.build();
  const groundMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.name = 'holyAura:ground';
  ground.renderOrder = 3;

  // Very gentle translucent light wash across the 30ft halo so floor remains legible
  const washGeo = new THREE.CircleGeometry(r - 0.2, 56).rotateX(-Math.PI / 2).translate(0, 0.04, 0);
  const washMat = new THREE.MeshBasicMaterial({
    color: '#ffe888',
    transparent: true,
    opacity: 0.055,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const wash = new THREE.Mesh(washGeo, washMat);
  wash.name = 'holyAura:wash';
  wash.renderOrder = 2;

  // Floating celestial crown/nimbus above caster + 8 orbiting radiant diamond motes + soft light shaft
  const crownG = new SpellGeometry();
  const nimbusY = height + 0.34;
  crownG.piece(new THREE.TorusGeometry(0.68, 0.032, 6, 36).rotateX(Math.PI / 2).translate(0, nimbusY, 0), '#fff4b4');
  crownG.piece(
    new THREE.TorusGeometry(0.92, 0.018, 5, 36).rotateX(Math.PI / 2).translate(0, nimbusY + 0.1, 0),
    '#ffd652',
  );
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    crownG.piece(
      new THREE.OctahedronGeometry(0.085)
        .scale(0.65, 1.8, 0.65)
        .translate(Math.cos(a) * 1.35, height * 0.65 + (i % 2) * 0.32, Math.sin(a) * 1.35),
      i % 2 ? '#ffffff' : '#ffe066',
    );
  }
  const crownGeo = crownG.build();
  const crownMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.84,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
  });
  const crown = new THREE.Mesh(crownGeo, crownMat);
  crown.name = 'holyAura:crown';

  const shaftGeo = new THREE.CylinderGeometry(0.45, 0.88, 4.8, 16, 1, true).translate(0, 2.4, 0);
  const shaftMat = new THREE.MeshBasicMaterial({
    color: '#fff4c0',
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.name = 'holyAura:shaft';

  group.add(wash, ground, shaft, crown);
  follow.add(group);
  return {
    update(time: number) {
      ground.rotation.y = time * 0.12;
      crown.rotation.y = -time * 0.52;
      crown.position.y = 0.08 * Math.sin(time * 2.2);
      groundMat.opacity = 0.54 + 0.12 * Math.sin(time * 1.8);
      washMat.opacity = 0.045 + 0.02 * Math.sin(time * 1.6);
      shaftMat.opacity = 0.09 + 0.035 * Math.cos(time * 2.4);
    },
    stop() {
      group.removeFromParent();
      groundGeo.dispose();
      groundMat.dispose();
      washGeo.dispose();
      washMat.dispose();
      crownGeo.dispose();
      crownMat.dispose();
      shaftGeo.dispose();
      shaftMat.dispose();
    },
  };
}

export function createAuras(ps: ParticleSystem): AuraSet {
  const templates = new Map<string, THREE.BufferGeometry>();
  function geometry(id: string, build: () => THREE.BufferGeometry) {
    let g = templates.get(id);
    if (!g) {
      g = build();
      templates.set(id, g);
    }
    return g;
  }
  const active = new Map<string, { stop(): void; update?(time: number): void }>();
  // Status meshes are unlit, like transient casts. Normalize only the
  // newly attached aura subtree, never the character or previous effects.
  function attach(key: string, statusId: string, follow: THREE.Object3D, height: number) {
    const first = follow.children.length;
    add(key, statusId, follow, height);
    for (let i = first; i < follow.children.length; i++)
      follow.children[i]?.traverse((node) => {
        if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshBasicMaterial) node.material.fog = false;
      });
  }
  return {
    update(time) {
      const safeTime = Number.isFinite(time) ? time : 0;
      for (const aura of active.values()) aura.update?.(safeTime);
    },
    add: attach,
    remove(key) {
      const e = active.get(key);
      if (!e) return;
      e.stop();
      active.delete(key);
    },
    removeAll(prefix) {
      for (const k of [...active.keys()]) if (k.startsWith(prefix)) this.remove(k);
    },
    clear() {
      for (const e of active.values()) e.stop();
      active.clear();
      for (const g of templates.values()) g.dispose();
      templates.clear();
    },
  };
  function add(key: string, statusId: string, follow: THREE.Object3D, height: number) {
    if (active.has(key) || NO_AURA.has(statusId)) return;
    if (OATH_AVATARS.has(statusId)) {
      active.set(key, oathAura(statusId, follow, height));
      return;
    }
    if (ORBITS.has(statusId)) {
      const id = statusId === 'faerieFire' ? `${statusId}:${height}` : statusId;
      active.set(
        key,
        orbit(
          statusId,
          follow,
          height,
          geometry(id, () => orbitGeometry(statusId, height)),
        ),
      );
      return;
    }
    if (statusId === 'antimagicField') {
      active.set(key, antimagicFieldAura(follow));
      return;
    }
    if (statusId === 'holyAura') {
      active.set(key, holyAuraEffect(follow, height));
      return;
    }
    if (statusId === 'spiritGuardians') {
      active.set(key, guardians(follow, height));
      return;
    }
    if (statusId === 'armorOfAgathys') {
      active.set(key, agathysFrost(ps, follow, height));
      return;
    }
    if (statusId === 'resilientSphere') {
      active.set(key, resilientSphereAura(follow, height));
      return;
    }
    if (statusId === 'fireShieldWarm' || statusId === 'fireShieldChill') {
      active.set(key, fireShieldAura(ps, follow, height, statusId === 'fireShieldWarm'));
      return;
    }
    if (statusId === 'deathWard') {
      active.set(key, deathWardAura(follow, height));
      return;
    }
    if (statusId === 'freedomOfMovement') {
      active.set(key, freedomWindAura(follow));
      return;
    }
    if (statusId === 'stoneskin') {
      active.set(key, stoneskinAura(follow, height));
      return;
    }
    if (statusId === 'shadowOfMoil') {
      active.set(key, shadowOfMoilAura(ps, follow, height));
      return;
    }
    if (statusId === 'waterySphereEngulfed') {
      active.set(key, wateryEngulfedAura(follow, height));
      return;
    }
    const groundSpec = GROUND_AURAS[statusId];
    if (groundSpec) {
      const id = groundSpec.orbitMotes ? `${statusId}:${height}` : statusId;
      active.set(
        key,
        groundAura(
          statusId,
          groundSpec,
          follow,
          geometry(id, () => groundGeometry(groundSpec, height)),
        ),
      );
      return;
    }
    const spec = AURAS[statusId] ?? (AURAS.generic as EmitterSpec);
    const y =
      spec.dir.y < 0 ? height * 0.95 : statusId === 'concentration' || statusId === 'wildShape' ? 0.05 : height * 0.15;
    active.set(key, ps.emit(spec, follow, new THREE.Vector3(0, y, 0)));
  }
}
