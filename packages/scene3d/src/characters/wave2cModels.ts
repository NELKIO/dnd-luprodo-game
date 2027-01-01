/**
 * Bespoke procedural 3D models for all 4 Wave 2C CR 13–14 Bosses (§5.3):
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
import { addRuneRing, type CreatureRigParts, legPivot, makeBuilder, sculptDragon } from './proceduralCreatures';
import { batWing, contour, Relief, reliefMount, rock } from './relief';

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

/** Build articulated 3D model for any of the 4 Wave 2C CR 13–14 Bosses. */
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
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [], batchRigid: bossId !== 'adultCrimsonDragon' };

  switch (bossId) {
    case 'stormTempestGiant': {
      // Huge tempest giant clad in slate-cobalt armor, cloud pauldrons, spinning brass astrolabe & lightning greatsword.
      parts.hoverAmp = 0.025;
      const mount = reliefMount(b);
      const fire = form === 'fireGiant';
      const skinColor = fire ? '#67322c' : '#4c668a';
      const skin = b.mat({
        color: skinColor,
        emissive: fire ? '#ab280d' : '#142648',
        emissiveIntensity: 0.32,
        roughness: 0.56,
      });
      const armor = b.mat({ kind: 'metal', color: fire ? '#30212a' : '#24304c', roughness: 0.38, metalness: 0.72 });
      const brass = b.mat({
        kind: 'metal',
        color: '#d8ae48',
        emissive: '#78500e',
        emissiveIntensity: 0.38,
        roughness: 0.28,
        metalness: 0.84,
      });
      const cloud = b.mat({ color: fire ? '#db461a' : '#dce8f6', roughness: 0.92 });
      const glow = fire ? '#ff4a0d' : '#38dcff';
      const bolt = b.mat({ color: fire ? '#ffd65d' : '#e6ffff', emissive: glow, emissiveIntensity: 2.15 });

      b.mesh(body, 'torso', contour(1.38, 1.44, 0.96), skin, [0, 2.02, 0]);
      b.mesh(body, 'cuirass', contour(1.44, 0.92, 1.02), armor, [0, 2.12, 0.02]);
      b.mesh(body, 'storm-core', new THREE.OctahedronGeometry(0.28, 0).scale(1.1, 1.35, 0.55), bolt, [0, 2.14, 0.52]);
      b.mesh(body, 'belt', new THREE.CylinderGeometry(0.62, 0.54, 0.34, 12), brass, [0, 1.24, 0]);
      b.mesh(body, 'kilt', new THREE.CylinderGeometry(0.56, 0.68, 0.66, 12), armor, [0, 0.92, 0]);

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
        const leg = new Relief();
        leg.block(0, -0.56, 0, 0.42, 1.12, 0.46, skinColor);
        leg.block(0, -0.8, 0.02, 0.48, 0.56, 0.52, '#d8ae48');
        mount(legPivot(parts, s * 0.42, 1.12), `leg-${s}`, leg, false, 'metal');
        // Billowing cloud pauldrons
        b.mesh(body, `pauldron-${s}`, new THREE.SphereGeometry(0.42, 10, 6), armor, [s * 0.88, 2.58, 0]);
        b.mesh(body, `cloud-puff-${s}`, new THREE.SphereGeometry(0.32, 10, 6), cloud, [s * 0.96, 2.86, -0.06]);

        const arm = new THREE.Group();
        arm.position.set(s * 0.96, 2.42, 0.08);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        const sleeve = new Relief();
        sleeve.piece(contour(0.36, 1.08, 0.38).rotateX(0.22).translate(0, -0.46, 0.06), skinColor);
        sleeve.piece(contour(0.4, 0.36, 0.42).rotateX(0.22).translate(0, -0.78, 0.14), '#d8ae48');
        if (s === 1) {
          // Colossal crackling lightning greatsword
          sleeve.block(0, -0.76, 0.42, 0.68, 0.14, 0.16, '#d8ae48');
          b.mesh(
            arm,
            'blade',
            new THREE.OctahedronGeometry(0.24).scale(0.68, 5.4, 0.16),
            bolt,
            [0, 0.62, 0.56],
            [0.14, 0, 0],
          );
          b.mesh(arm, 'blade-core', contour(0.14, 2.25, 0.1), armor, [0, 0.48, 0.56], [0.14, 0, 0]);
        } else {
          // Tempest lightning orb
          b.mesh(arm, 'orb', new THREE.IcosahedronGeometry(0.24, 0), bolt, [0, -0.96, 0.36]);
          sleeve.piece(new THREE.TorusGeometry(0.34, 0.036, 5, 16).translate(0, -0.96, 0.36), '#d8ae48');
        }
        mount(arm, `arm-${s}`, sleeve);
      }

      const head = new THREE.Group();
      head.position.set(0, 3.04, 0.08);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', contour(0.56, 0.52, 0.54), skin);
      b.mesh(head, 'beard', new THREE.ConeGeometry(0.34, 0.62, 12).rotateX(Math.PI), cloud, [0, -0.34, 0.18]);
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

      b.mesh(body, 'coat', new THREE.ConeGeometry(0.52, 1.18, 12), obsidian, [0, 0.62, -0.04]);
      b.mesh(body, 'lining', new THREE.ConeGeometry(0.46, 1.06, 12), crimson, [0, 0.6, 0.04]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.36, 0.28, 0.84, 12), obsidian, [0, 1.38, 0]);
      b.mesh(body, 'ruby-heart', new THREE.OctahedronGeometry(0.14, 0), blood, [0, 1.48, 0.26]);
      b.mesh(body, 'collar', new THREE.ConeGeometry(0.58, 0.54, 12).rotateX(Math.PI), crimson, [0, 1.88, -0.14]);
      b.mesh(body, 'trim', new THREE.TorusGeometry(0.36, 0.03, 5, 16).rotateX(Math.PI / 2), gold, [0, 1.02, 0]);

      for (const s of [-1, 1] as const) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.24, 1.56, -0.2);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        batWing(b, wing, s, 1.75, 1.24, obsidian, wingMat, `wing-mem-${s}`);

        const arm = new THREE.Group();
        arm.position.set(s * 0.46, 1.54, 0.1);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, contour(0.18, 0.64, 0.18), obsidian, [0, -0.26, 0.08], [0.28, 0, 0]);
        if (s === 1) {
          b.mesh(arm, 'guard', contour(0.46, 0.08, 0.12), gold, [0, -0.5, 0.34]);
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
      b.mesh(head, 'skull', contour(0.32, 0.36, 0.32), pale);
      b.mesh(head, 'hair', contour(0.36, 0.18, 0.38), obsidian, [0, 0.16, -0.06]);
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
      b.mesh(body, 'carapace', new THREE.SphereGeometry(0.84, 16, 10), hide, [0, 1.38, 0]);
      b.mesh(body, 'brow', contour(0.92, 0.22, 0.38), plate, [0, 1.72, 0.62], [0.22, 0, 0]);

      // Giant central Antimagic Eye
      b.mesh(body, 'central-sclera', new THREE.SphereGeometry(0.38, 12, 10), sclera, [0, 1.44, 0.66]);
      b.mesh(body, 'central-iris', new THREE.TorusGeometry(0.22, 0.06, 6, 18), iris, [0, 1.44, 0.99]);
      b.mesh(body, 'central-pupil', contour(0.08, 0.34, 0.08), pupil, [0, 1.44, 1.02]);

      // Gaping fanged maw beneath central eye
      b.mesh(body, 'maw', contour(0.68, 0.22, 0.36), pupil, [0, 0.96, 0.64]);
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

      // One draw per independently animated stalk. Bake the lens colours into
      // the mesh rather than cloning an emissive material for every eye.
      const stalkMat = b.mat({ color: '#ffffff', roughness: 0.34, emissive: '#1e0a36', emissiveIntensity: 0.42 });
      stalkMat.vertexColors = true;
      const tentacles: THREE.Object3D[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10;
        const stalk = new THREE.Group();
        stalk.position.set(Math.cos(a) * 0.44, 1.98, Math.sin(a) * 0.44);
        body.add(stalk);
        const dirX = Math.cos(a);
        const dirZ = Math.sin(a);
        stalk.name = `${key}:stalk-seg-${i}`;
        const tip = new THREE.Vector3(dirX * 0.48, 0.68, dirZ * 0.48);
        const eye = new Relief();
        eye.curve(
          [new THREE.Vector3(), new THREE.Vector3(dirX * 0.305, 0.276, dirZ * 0.305), tip],
          [0.103, 0.069, 0.046],
          '#2b1644',
          6,
          6,
        );
        eye.piece(rock(0.133, 0.133, 0.128).translate(tip.x, tip.y, tip.z), '#422c5f');
        eye.piece(rock(0.111, 0.111, 0.071).translate(tip.x, tip.y, tip.z + 0.094), EYESTALK_COLORS[i] ?? '#ffffff');
        eye.piece(rock(0.029, 0.074, 0.028, 6).translate(tip.x, tip.y, tip.z + 0.151), '#130d24');
        b.mesh(stalk, `stalk-eye-${i}`, eye.build(), stalkMat);
        tentacles.push(stalk);
      }
      parts.tentacles = tentacles;
      parts.halo = addRuneRing(b, model, 1.12, '#a848ff', '#ffd868');
      break;
    }

    case 'adultCrimsonDragon': {
      const gold = form === 'adultGoldDragon';
      sculptDragon(b, parts, gold ? 'gold' : 'crimson');
      parts.halo = addRuneRing(b, model, 1.48, gold ? '#fff1aa' : '#ff3412', '#ffd44c');
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}
