/**
 * Bespoke low-poly procedural 3D models for all 4 Wave 2C CR 13–14 Bosses (§5.3):
 * - `stormTempestGiant` (`proc:stormTempestGiant`) — Huge tempest titan with cloud pauldrons, astrolabe & lightning blade
 * - `vampireDreadLord` (`proc:vampireDreadLord`) — Gothic winged dread lord with high bat-collar cape, crimson blade & blood orb
 * - `starspawnBeholder` (`proc:starspawnBeholder`) — Hovering Astral Eye Tyrant with giant antimagic eye & 10 writhing chromatic eyestalks
 * - `adultCrimsonDragon` (`proc:adultCrimsonDragon` / `proc:dragonCrimson`) — Colossal crimson dragon with sweeping wings & horned roaring skull
 *
 * Every geometry has finite sanitized normals, is tracked for clean disposal, and exposes
 * articulated limbs/wings/tail/tentacles/gears to `ProceduralCreatureAnimator`.
 */
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { addRuneRing, type CreatureRigParts, makeBuilder } from './proceduralCreatures';

export type Wave2cBossId = 'stormTempestGiant' | 'vampireDreadLord' | 'starspawnBeholder' | 'adultCrimsonDragon';

export const WAVE2C_BOSS_DEFS: Record<Wave2cBossId, CharacterDef & { height: number }> = {
  stormTempestGiant: { base: 'proc:stormTempestGiant', rig: 'procedural', scale: 1, radius: 1.12, height: 3.68 },
  vampireDreadLord: { base: 'proc:vampireDreadLord', rig: 'procedural', scale: 1, radius: 0.62, height: 2.48 },
  starspawnBeholder: { base: 'proc:starspawnBeholder', rig: 'procedural', scale: 1, radius: 0.96, height: 2.95 },
  adultCrimsonDragon: { base: 'proc:adultCrimsonDragon', rig: 'procedural', scale: 1, radius: 1.28, height: 3.38 },
};

const WAVE2C_BOSS_ALIASES: Readonly<Record<string, Wave2cBossId>> = {
  stormTempestGiant: 'stormTempestGiant',
  'storm-tempest-giant': 'stormTempestGiant',
  'proc:stormTempestGiant': 'stormTempestGiant',
  vampireDreadLord: 'vampireDreadLord',
  'vampire-dread-lord': 'vampireDreadLord',
  'proc:vampireDreadLord': 'vampireDreadLord',
  starspawnBeholder: 'starspawnBeholder',
  'starspawn-beholder': 'starspawnBeholder',
  'proc:starspawnBeholder': 'starspawnBeholder',
  astralEyeTyrant: 'starspawnBeholder',
  adultCrimsonDragon: 'adultCrimsonDragon',
  'adult-crimson-dragon': 'adultCrimsonDragon',
  'proc:adultCrimsonDragon': 'adultCrimsonDragon',
  'proc:dragonCrimson': 'adultCrimsonDragon',
  dragonCrimson: 'adultCrimsonDragon',
};

export function wave2cBossIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): Wave2cBossId | null {
  if (c.templateId && c.templateId in WAVE2C_BOSS_ALIASES) {
    return WAVE2C_BOSS_ALIASES[c.templateId] as Wave2cBossId;
  }
  if (c.modelKey && c.modelKey in WAVE2C_BOSS_ALIASES) {
    return WAVE2C_BOSS_ALIASES[c.modelKey] as Wave2cBossId;
  }
  return null;
}

function wingMembrane(side: -1 | 1, span: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const s = side;
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0,
        0,
        0,
        s * span * 0.45,
        height * 0.96,
        -0.08,
        s * span,
        height * 0.42,
        -0.44,
        s * span * 0.72,
        -height * 0.16,
        -0.58,
        s * span * 0.34,
        -height * 0.42,
        -0.66,
      ],
      3,
    ),
  );
  g.setIndex([0, 1, 3, 1, 2, 3, 0, 3, 4]);
  g.computeVertexNormals();
  return g;
}

const EYESTALK_COLORS = [
  '#2eff62', // Disintegration
  '#52e6ff', // Paralyzing
  '#c852ff', // Fear
  '#ffd24a', // Telekinetic
  '#ff2e64', // Enervation
  '#ff7e18', // Fire/Scorch
  '#78a8ff', // Slow
  '#e888ff', // Charm
  '#a4ff4a', // Acid/Poison
  '#ffffff', // Death/Void
] as const;

/** Build articulated low-poly 3D model for any of the 4 Wave 2C CR 13–14 Bosses. */
export function createWave2cBossCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  bossId: Wave2cBossId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
  form?: 'adultRedDragon' | 'adultGoldDragon' | 'fireGiant' | 'stormGiant',
): CharacterView {
  const def = WAVE2C_BOSS_DEFS[bossId];
  const key = form ? `beast:${form}` : `summon:${bossId}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [] };

  switch (bossId) {
    case 'stormTempestGiant': {
      // Huge tempest giant clad in slate-cobalt armor, cloud pauldrons, spinning brass astrolabe & lightning greatsword.
      parts.hoverAmp = 0.025;
      const fire = form === 'fireGiant';
      const skin = b.mat({
        color: fire ? '#67322c' : '#4c668a',
        emissive: fire ? '#ab280d' : '#142648',
        emissiveIntensity: 0.32,
        roughness: 0.56,
      });
      const armor = b.mat({ color: fire ? '#30212a' : '#24304c', roughness: 0.38, metalness: 0.72 });
      const brass = b.mat({
        color: '#d8ae48',
        emissive: '#78500e',
        emissiveIntensity: 0.38,
        roughness: 0.28,
        metalness: 0.84,
      });
      const cloud = b.mat({ color: fire ? '#db461a' : '#dce8f6', roughness: 0.92 });
      const glow = fire ? '#ff4a0d' : '#38dcff';
      const bolt = b.mat({ color: fire ? '#ffd65d' : '#e6ffff', emissive: glow, emissiveIntensity: 2.15 });

      b.mesh(body, 'torso', new THREE.BoxGeometry(1.38, 1.44, 0.96), skin, [0, 2.02, 0]);
      b.mesh(body, 'cuirass', new THREE.BoxGeometry(1.44, 0.92, 1.02), armor, [0, 2.12, 0.02]);
      b.mesh(body, 'storm-core', new THREE.OctahedronGeometry(0.28, 0).scale(1.1, 1.35, 0.55), bolt, [0, 2.14, 0.52]);
      b.mesh(body, 'belt', new THREE.CylinderGeometry(0.62, 0.54, 0.34, 8), brass, [0, 1.24, 0]);
      b.mesh(body, 'kilt', new THREE.CylinderGeometry(0.56, 0.68, 0.66, 8), armor, [0, 0.92, 0]);

      // Rotating brass tempest astrolabe halo behind back
      const astro = new THREE.Group();
      astro.position.set(0, 2.68, -0.62);
      body.add(astro);
      b.mesh(astro, 'astro-outer', new THREE.TorusGeometry(0.86, 0.055, 6, 20), brass);
      b.mesh(astro, 'astro-inner', new THREE.TorusGeometry(0.62, 0.036, 5, 16), bolt);
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        b.mesh(
          astro,
          `spike-${i}`,
          new THREE.ConeGeometry(0.08, 0.38, 4),
          bolt,
          [Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0],
          [0, 0, a - Math.PI / 2],
        );
      }
      parts.gears = [astro];

      for (const s of [-1, 1] as const) {
        b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.42, 1.12, 0.46), skin, [s * 0.42, 0.56, 0]);
        b.mesh(body, `greave-${s}`, new THREE.BoxGeometry(0.48, 0.56, 0.52), brass, [s * 0.42, 0.32, 0.02]);
        // Billowing cloud pauldrons
        b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.42, 0), armor, [s * 0.88, 2.58, 0]);
        b.mesh(body, `cloud-puff-${s}`, new THREE.DodecahedronGeometry(0.32, 0), cloud, [s * 0.96, 2.86, -0.06]);

        const arm = new THREE.Group();
        arm.position.set(s * 0.96, 2.42, 0.08);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.36, 1.08, 0.38), skin, [0, -0.46, 0.06], [0.22, 0, 0]);
        b.mesh(arm, `bracer-${s}`, new THREE.BoxGeometry(0.4, 0.36, 0.42), brass, [0, -0.78, 0.14], [0.22, 0, 0]);
        if (s === 1) {
          // Colossal crackling lightning greatsword
          b.mesh(arm, 'hilt', new THREE.BoxGeometry(0.68, 0.14, 0.16), brass, [0, -0.76, 0.42]);
          b.mesh(
            arm,
            'blade',
            new THREE.OctahedronGeometry(0.24).scale(0.68, 5.4, 0.16),
            bolt,
            [0, 0.62, 0.56],
            [0.14, 0, 0],
          );
          b.mesh(arm, 'blade-core', new THREE.BoxGeometry(0.14, 2.25, 0.1), armor, [0, 0.48, 0.56], [0.14, 0, 0]);
        } else {
          // Tempest lightning orb
          b.mesh(arm, 'orb', new THREE.IcosahedronGeometry(0.24, 0), bolt, [0, -0.96, 0.36]);
          b.mesh(arm, 'orb-ring', new THREE.TorusGeometry(0.34, 0.036, 5, 16), brass, [0, -0.96, 0.36]);
        }
      }

      const head = new THREE.Group();
      head.position.set(0, 3.04, 0.08);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.56, 0.52, 0.54), skin);
      b.mesh(head, 'beard', new THREE.ConeGeometry(0.34, 0.62, 6).rotateX(Math.PI), cloud, [0, -0.34, 0.18]);
      b.mesh(head, 'crown', new THREE.TorusGeometry(0.32, 0.055, 5, 12).rotateX(Math.PI / 2), brass, [0, 0.28, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.068, 6, 5), bolt, [s * 0.15, 0.08, 0.28]);
        b.mesh(
          head,
          `horn-${s}`,
          new THREE.ConeGeometry(0.075, 0.44, 4),
          bolt,
          [s * 0.28, 0.42, -0.04],
          [0, 0, s * -0.25],
        );
      }
      parts.halo = addRuneRing(b, model, 1.24, glow, '#ffe066');
      break;
    }

    case 'vampireDreadLord': {
      // Regal gothic vampire lord with high bat-collar cape, shadow wings, crimson blade & blood orb.
      parts.baseY = 0.12;
      parts.hoverAmp = 0.07;
      parts.wingSpeed = 2.0;
      const obsidian = b.mat({ color: '#1a1222', roughness: 0.42, metalness: 0.64 });
      const crimson = b.mat({ color: '#8f1024', emissive: '#580a18', emissiveIntensity: 0.45, roughness: 0.5 });
      const gold = b.mat({ color: '#d8aa4c', roughness: 0.3, metalness: 0.82 });
      const pale = b.mat({ color: '#ddd2dc', roughness: 0.62 });
      const blood = b.mat({ color: '#ff3448', emissive: '#c80e28', emissiveIntensity: 1.9 });
      const wingMat = b.mat({
        color: '#460a1c',
        emissive: '#8f1228',
        emissiveIntensity: 0.65,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });

      b.mesh(body, 'coat', new THREE.ConeGeometry(0.52, 1.18, 7), obsidian, [0, 0.62, -0.04]);
      b.mesh(body, 'lining', new THREE.ConeGeometry(0.46, 1.06, 7), crimson, [0, 0.6, 0.04]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.36, 0.28, 0.84, 7), obsidian, [0, 1.38, 0]);
      b.mesh(body, 'ruby-heart', new THREE.OctahedronGeometry(0.14, 0), blood, [0, 1.48, 0.26]);
      b.mesh(body, 'collar', new THREE.ConeGeometry(0.58, 0.54, 6).rotateX(Math.PI), crimson, [0, 1.88, -0.14]);
      b.mesh(body, 'trim', new THREE.TorusGeometry(0.36, 0.03, 5, 16).rotateX(Math.PI / 2), gold, [0, 1.02, 0]);

      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.24, 1.56, -0.2);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(wing, `wing-mem-${s}`, wingMembrane(s, 1.75, 1.24), wingMat, undefined, undefined, false);
        b.mesh(wing, `wing-spar-${s}`, new THREE.CylinderGeometry(0.042, 0.075, 1.36, 5).rotateZ(s * -0.82), obsidian, [
          s * 0.48,
          0.46,
          -0.02,
        ]);

        const arm = new THREE.Group();
        arm.position.set(s * 0.46, 1.54, 0.1);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.18, 0.64, 0.18), obsidian, [0, -0.26, 0.08], [0.28, 0, 0]);
        if (s === 1) {
          b.mesh(arm, 'guard', new THREE.BoxGeometry(0.46, 0.08, 0.12), gold, [0, -0.5, 0.34]);
          b.mesh(
            arm,
            'crimson-blade',
            new THREE.OctahedronGeometry(0.11).scale(0.45, 4.6, 0.18),
            blood,
            [0, 0.32, 0.5],
            [0.24, 0, 0],
          );
        } else {
          b.mesh(arm, 'blood-orb', new THREE.IcosahedronGeometry(0.16, 0), blood, [0, -0.44, 0.38]);
        }
      }

      const head = new THREE.Group();
      head.position.set(0, 1.98, 0.04);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.32, 0.36, 0.32), pale);
      b.mesh(head, 'hair', new THREE.BoxGeometry(0.36, 0.18, 0.38), obsidian, [0, 0.16, -0.06]);
      b.mesh(head, 'diadem', new THREE.TorusGeometry(0.2, 0.028, 5, 12).rotateX(Math.PI / 2), gold, [0, 0.22, 0]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.045, 6, 5), blood, [s * 0.09, 0.04, 0.16]);
        b.mesh(head, `crown-spire-${s}`, new THREE.ConeGeometry(0.04, 0.22, 4), blood, [s * 0.12, 0.34, 0.06]);
      }
      parts.halo = addRuneRing(b, model, 0.78, '#c81432', '#ff88a4');
      break;
    }

    case 'starspawnBeholder': {
      // Hovering Astral Eye Tyrant with massive central antimagic eye, fanged maw & 10 writhing chromatic eyestalks!
      parts.baseY = 0.68;
      parts.hoverAmp = 0.16;
      const hide = b.mat({ color: '#2b1644', emissive: '#1e0a36', emissiveIntensity: 0.42, roughness: 0.48 });
      const plate = b.mat({ color: '#1a0e2c', roughness: 0.38, metalness: 0.45 });
      const gold = b.mat({ color: '#e2b652', roughness: 0.28, metalness: 0.85 });
      const sclera = b.mat({ color: '#f8f4e8', emissive: '#9478c8', emissiveIntensity: 0.45, roughness: 0.25 });
      const iris = b.mat({ color: '#ffea78', emissive: '#9c4aff', emissiveIntensity: 1.85 });
      const pupil = b.mat({ color: '#050208', roughness: 0.1 });
      const tooth = b.mat({ color: '#f2ece0', roughness: 0.35 });

      // Main bulbous astral carapace
      b.mesh(body, 'carapace', new THREE.IcosahedronGeometry(0.84, 1), hide, [0, 1.38, 0]);
      b.mesh(body, 'brow', new THREE.BoxGeometry(0.92, 0.22, 0.38), plate, [0, 1.72, 0.62], [0.22, 0, 0]);

      // Giant central Antimagic Eye
      b.mesh(body, 'central-sclera', new THREE.SphereGeometry(0.38, 12, 10), sclera, [0, 1.44, 0.66]);
      b.mesh(body, 'central-iris', new THREE.TorusGeometry(0.22, 0.06, 6, 18), iris, [0, 1.44, 0.99]);
      b.mesh(body, 'central-pupil', new THREE.BoxGeometry(0.08, 0.34, 0.08), pupil, [0, 1.44, 1.02]);

      // Gaping fanged maw beneath central eye
      b.mesh(body, 'maw', new THREE.BoxGeometry(0.68, 0.22, 0.36), pupil, [0, 0.96, 0.64]);
      for (let i = -2; i <= 2; i++) {
        b.mesh(body, `upper-fang-${i}`, new THREE.ConeGeometry(0.048, 0.18, 4).rotateX(Math.PI), tooth, [
          i * 0.12,
          1.03,
          0.8,
        ]);
        b.mesh(body, `lower-fang-${i}`, new THREE.ConeGeometry(0.044, 0.16, 4), tooth, [i * 0.12, 0.89, 0.78]);
      }

      // Orbiting celestial antimagic astrolabe rings
      const ringA = new THREE.Group();
      ringA.position.set(0, 1.38, 0);
      body.add(ringA);
      b.mesh(ringA, 'astro-ring-a', new THREE.TorusGeometry(1.18, 0.036, 5, 28), gold);
      const ringB = new THREE.Group();
      ringB.position.set(0, 1.38, 0);
      ringB.rotation.x = Math.PI / 2;
      body.add(ringB);
      b.mesh(ringB, 'astro-ring-b', new THREE.TorusGeometry(1.06, 0.028, 5, 24), iris);
      parts.gears = [ringA, ringB];

      // 10 writhing articulated chromatic eyestalks fanning around upper hemisphere
      const tentacles: THREE.Object3D[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10;
        const stalk = new THREE.Group();
        stalk.position.set(Math.cos(a) * 0.44, 1.98, Math.sin(a) * 0.44);
        body.add(stalk);
        const dirX = Math.cos(a);
        const dirZ = Math.sin(a);
        b.mesh(
          stalk,
          `stalk-seg-${i}`,
          new THREE.CylinderGeometry(0.055, 0.095, 0.78, 6),
          hide,
          [dirX * 0.24, 0.34, dirZ * 0.24],
          [dirZ * 0.56, 0, -dirX * 0.56],
        );
        const orbCol = EYESTALK_COLORS[i] as string;
        const eyeMat = b.mat({ color: orbCol, emissive: orbCol, emissiveIntensity: 1.95 });
        b.mesh(stalk, `stalk-eye-${i}`, new THREE.SphereGeometry(0.115, 7, 6), eyeMat, [
          dirX * 0.48,
          0.68,
          dirZ * 0.48,
        ]);
        tentacles.push(stalk);
      }
      parts.tentacles = tentacles;
      parts.halo = addRuneRing(b, model, 1.12, '#a848ff', '#ffd868');
      break;
    }

    case 'adultCrimsonDragon': {
      // Colossal Adult Crimson Dragon: massive swept wings, gilded belly armor, roaring horned skull & spiked tail mace.
      parts.hoverAmp = 0.055;
      parts.wingSpeed = 1.45;
      const gold = form === 'adultGoldDragon';
      const scales = b.mat({
        color: gold ? '#dfa12b' : '#8f1618',
        emissive: gold ? '#8f5010' : '#3e0608',
        emissiveIntensity: 0.36,
        roughness: 0.42,
        metalness: 0.36,
      });
      const darkScale = b.mat({ color: gold ? '#94521a' : '#4c0c14', roughness: 0.5, metalness: 0.38 });
      const belly = b.mat({ color: gold ? '#ffec9c' : '#d49238', roughness: 0.38, metalness: 0.56 });
      const horn = b.mat({ color: gold ? '#ffdd7d' : '#1b141a', roughness: 0.32, metalness: 0.55 });
      const magma = b.mat({ color: '#fff0a4', emissive: '#ff4e10', emissiveIntensity: 2.1 });
      const wingMat = b.mat({
        color: gold ? '#ffcf53' : '#be2218',
        emissive: gold ? '#b76219' : '#ff4810',
        emissiveIntensity: 0.85,
        side: THREE.DoubleSide,
      });

      // Massive barrel dragon torso & golden underbelly plates
      b.mesh(body, 'torso', new THREE.BoxGeometry(1.42, 1.16, 2.38), scales, [0, 1.48, 0]);
      b.mesh(body, 'chest', new THREE.DodecahedronGeometry(0.84, 0).scale(1.06, 0.92, 1.12), scales, [0, 1.62, 0.92]);
      b.mesh(body, 'belly', new THREE.BoxGeometry(1.18, 0.36, 2.18), belly, [0, 0.92, 0.04]);
      b.mesh(body, 'throat-glow', new THREE.OctahedronGeometry(0.28, 0).scale(1.1, 0.9, 1.1), magma, [0, 1.66, 1.56]);

      // Dorsal spine crest running along back
      for (let i = 0; i < 6; i++) {
        b.mesh(
          body,
          `spine-${i}`,
          new THREE.ConeGeometry(0.11, 0.48 + (i === 2 ? 0.16 : 0), 4),
          horn,
          [0, 2.22, -0.95 + i * 0.44],
          [-0.25, 0, 0],
        );
      }

      // Four sturdy clawed dragon legs
      for (const [lx, lz] of [
        [-0.78, 0.86],
        [0.78, 0.86],
        [-0.78, -0.82],
        [0.78, -0.82],
      ] as const) {
        b.mesh(body, `thigh-${lx}-${lz}`, new THREE.BoxGeometry(0.42, 0.82, 0.5), scales, [lx, 0.82, lz]);
        b.mesh(body, `shin-${lx}-${lz}`, new THREE.BoxGeometry(0.32, 0.62, 0.34), darkScale, [lx, 0.34, lz + 0.04]);
        b.mesh(body, `talon-${lx}-${lz}`, new THREE.BoxGeometry(0.42, 0.14, 0.56), horn, [lx, 0.07, lz + 0.16]);
      }

      // Colossal swept crimson wings (span ~3.2m per side!)
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.58, 1.98, 0.28);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(wing, `wing-mem-${s}`, wingMembrane(s, 3.05, 1.96), wingMat, undefined, undefined, false);
        b.mesh(wing, `wing-arm-${s}`, new THREE.CylinderGeometry(0.085, 0.14, 2.38, 6).rotateZ(s * -0.86), darkScale, [
          s * 0.88,
          0.72,
          -0.04,
        ]);
        b.mesh(
          wing,
          `wing-thumb-${s}`,
          new THREE.ConeGeometry(0.095, 0.42, 4),
          horn,
          [s * 1.38, 1.88, -0.08],
          [0, 0, s * -0.3],
        );
      }

      // S-curved armored neck + ferocious roaring horned head
      const head = new THREE.Group();
      head.position.set(0, 2.28, 1.36);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'neck', new THREE.BoxGeometry(0.62, 0.78, 0.78), scales, [0, -0.22, -0.18], [0.46, 0, 0]);
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.72, 0.52, 0.98), scales, [0, 0.42, 0.34]);
      b.mesh(head, 'snout', new THREE.BoxGeometry(0.48, 0.32, 0.74), darkScale, [0, 0.32, 0.96]);
      b.mesh(head, 'jaw', new THREE.BoxGeometry(0.46, 0.2, 0.86), belly, [0, 0.04, 0.72], [0.28, 0, 0]);
      b.mesh(head, 'maw-glow', new THREE.BoxGeometry(0.32, 0.14, 0.48), magma, [0, 0.16, 0.78]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.08, 6, 5), magma, [s * 0.34, 0.5, 0.46]);
        b.mesh(
          head,
          `horn-a-${s}`,
          new THREE.ConeGeometry(0.11, 0.96, 5),
          horn,
          [s * 0.34, 0.82, -0.06],
          [-0.95, 0, s * -0.22],
        );
        b.mesh(
          head,
          `horn-b-${s}`,
          new THREE.ConeGeometry(0.075, 0.62, 5),
          belly,
          [s * 0.44, 0.48, 0.04],
          [-0.6, 0, s * -0.58],
        );
        b.mesh(head, `fang-${s}`, new THREE.ConeGeometry(0.055, 0.2, 4).rotateX(Math.PI), magma, [
          s * 0.18,
          0.14,
          1.18,
        ]);
      }

      // Sweeping armored tail with blazing spiked tail-spade
      const tail = new THREE.Group();
      tail.position.set(0, 1.32, -1.16);
      body.add(tail);
      parts.tail = tail;
      b.mesh(tail, 'tail-base', new THREE.BoxGeometry(0.76, 0.62, 1.18), scales, [0, -0.08, -0.56]);
      b.mesh(tail, 'tail-mid', new THREE.BoxGeometry(0.5, 0.42, 1.12), darkScale, [0, -0.18, -1.58]);
      b.mesh(tail, 'tail-tip', new THREE.ConeGeometry(0.24, 1.24, 5).rotateX(-Math.PI / 2), horn, [0, -0.2, -2.56]);
      b.mesh(tail, 'tail-mace', new THREE.OctahedronGeometry(0.28, 0).scale(1.1, 0.55, 1.6), magma, [0, -0.2, -3.14]);
      parts.halo = addRuneRing(b, model, 1.48, gold ? '#fff1aa' : '#ff3412', '#ffd44c');
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}
