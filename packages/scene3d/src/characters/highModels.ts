/**
 * Bespoke low-poly procedural 3D models for Wave 2B L11–12:
 * - `fiendishSpirit` with 3 distinct forms: `demon`, `devil`, `yugoloth`
 * - 4 CR 11–12 Bosses: `hornedAbyssalFiend`, `arcaneArchon`, `archmageOfEclipse`, `titanIronGolem`
 *
 * Every geometry has finite non-zero normals (`sanitizeGeometryNormals`), is tracked for clean
 * disposal, and exposes articulated limbs/wings/halo/gears to `ProceduralCreatureAnimator`.
 */
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { addRuneRing, type CreatureRigParts, makeBuilder } from './proceduralCreatures';

export type ProceduralFiendVariant = 'demon' | 'devil' | 'yugoloth';
export type ProceduralFiendId =
  'fiendishSpirit' | 'fiendishSpiritDemon' | 'fiendishSpiritDevil' | 'fiendishSpiritYugoloth';

export type ProceduralBossId = 'hornedAbyssalFiend' | 'arcaneArchon' | 'archmageOfEclipse' | 'titanIronGolem';

export const PROCEDURAL_FIEND_DEFS: Record<ProceduralFiendId, CharacterDef & { height: number }> = {
  fiendishSpirit: { base: 'proc:fiendishSpirit', rig: 'procedural', scale: 1, radius: 0.58, height: 2.42 },
  fiendishSpiritDemon: { base: 'proc:fiendishSpirit:demon', rig: 'procedural', scale: 1, radius: 0.64, height: 2.38 },
  fiendishSpiritDevil: { base: 'proc:fiendishSpirit:devil', rig: 'procedural', scale: 1, radius: 0.58, height: 2.48 },
  fiendishSpiritYugoloth: {
    base: 'proc:fiendishSpirit:yugoloth',
    rig: 'procedural',
    scale: 1,
    radius: 0.56,
    height: 2.32,
  },
};

export const PROCEDURAL_BOSS_DEFS: Record<ProceduralBossId, CharacterDef & { height: number }> = {
  hornedAbyssalFiend: { base: 'proc:hornedAbyssalFiend', rig: 'procedural', scale: 1, radius: 0.92, height: 3.1 },
  arcaneArchon: { base: 'proc:arcaneArchon', rig: 'procedural', scale: 1, radius: 0.62, height: 2.68 },
  archmageOfEclipse: { base: 'proc:archmageOfEclipse', rig: 'procedural', scale: 1, radius: 0.56, height: 2.44 },
  titanIronGolem: { base: 'proc:titanIronGolem', rig: 'procedural', scale: 1, radius: 1.05, height: 3.28 },
};

const FIEND_ALIASES: Readonly<Record<string, ProceduralFiendId>> = {
  fiendishSpirit: 'fiendishSpirit',
  'fiendish-spirit': 'fiendishSpirit',
  'proc:fiendishSpirit': 'fiendishSpirit',
  fiendishSpiritDemon: 'fiendishSpiritDemon',
  'fiendish-spirit-demon': 'fiendishSpiritDemon',
  'proc:fiendishSpirit:demon': 'fiendishSpiritDemon',
  demonSpirit: 'fiendishSpiritDemon',
  fiendishSpiritDevil: 'fiendishSpiritDevil',
  'fiendish-spirit-devil': 'fiendishSpiritDevil',
  'proc:fiendishSpirit:devil': 'fiendishSpiritDevil',
  devilSpirit: 'fiendishSpiritDevil',
  fiendishSpiritYugoloth: 'fiendishSpiritYugoloth',
  'fiendish-spirit-yugoloth': 'fiendishSpiritYugoloth',
  'proc:fiendishSpirit:yugoloth': 'fiendishSpiritYugoloth',
  yugolothSpirit: 'fiendishSpiritYugoloth',
};

const BOSS_ALIASES: Readonly<Record<string, ProceduralBossId>> = {
  hornedAbyssalFiend: 'hornedAbyssalFiend',
  'horned-abyssal-fiend': 'hornedAbyssalFiend',
  'proc:hornedAbyssalFiend': 'hornedAbyssalFiend',
  arcaneArchon: 'arcaneArchon',
  'arcane-archon': 'arcaneArchon',
  'proc:arcaneArchon': 'arcaneArchon',
  archmageOfEclipse: 'archmageOfEclipse',
  'archmage-of-eclipse': 'archmageOfEclipse',
  'proc:archmageOfEclipse': 'archmageOfEclipse',
  titanIronGolem: 'titanIronGolem',
  'titan-iron-golem': 'titanIronGolem',
  'proc:titanIronGolem': 'titanIronGolem',
};

export function proceduralFiendIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): ProceduralFiendId | null {
  if (c.templateId && c.templateId in FIEND_ALIASES) {
    return FIEND_ALIASES[c.templateId] as ProceduralFiendId;
  }
  if (c.modelKey && c.modelKey in FIEND_ALIASES) {
    return FIEND_ALIASES[c.modelKey] as ProceduralFiendId;
  }
  return null;
}

export function proceduralBossIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): ProceduralBossId | null {
  if (c.templateId && c.templateId in BOSS_ALIASES) {
    return BOSS_ALIASES[c.templateId] as ProceduralBossId;
  }
  if (c.modelKey && c.modelKey in BOSS_ALIASES) {
    return BOSS_ALIASES[c.modelKey] as ProceduralBossId;
  }
  return null;
}

/** Resolve demon / devil / yugoloth variant from id, modelKey, name, or status params. */
export function proceduralFiendVariantOf(
  c: Partial<Pick<Creature, 'modelKey' | 'name' | 'statuses'>> & { templateId?: string },
  fiendId?: ProceduralFiendId,
): ProceduralFiendVariant {
  // The unqualified SRD creature template is the demon, regardless of translated name.
  if (fiendId === 'fiendishSpiritDemon' || c.templateId === 'fiendishSpirit') return 'demon';
  if (fiendId === 'fiendishSpiritYugoloth') return 'yugoloth';
  if (fiendId === 'fiendishSpiritDevil') return 'devil';
  const hints = [c.templateId ?? '', c.modelKey ?? '', c.name ?? ''].join(' ').toLowerCase();
  if (hints.includes('demon') || hints.includes('демон')) return 'demon';
  if (hints.includes('yugoloth') || hints.includes('юголот')) return 'yugoloth';
  if (hints.includes('devil') || hints.includes('дьявол')) return 'devil';
  if (c.statuses) {
    for (const s of c.statuses) {
      const p = (s as { params?: { variant?: string; form?: string } }).params;
      const v = (p?.variant ?? p?.form ?? s.statusId).toLowerCase();
      if (v.includes('demon')) return 'demon';
      if (v.includes('yugoloth')) return 'yugoloth';
      if (v.includes('devil')) return 'devil';
    }
  }
  return 'devil';
}

function batWingMembrane(side: -1 | 1, span: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const s = side;
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0,
        0,
        0,
        s * span * 0.52,
        height * 0.92,
        -0.06,
        s * span,
        height * 0.34,
        -0.38,
        s * span * 0.68,
        -height * 0.14,
        -0.52,
        s * span * 0.32,
        -height * 0.38,
        -0.62,
      ],
      3,
    ),
  );
  g.setIndex([0, 1, 3, 1, 2, 3, 0, 3, 4]);
  g.computeVertexNormals();
  return g;
}

/** Build articulated low-poly `fiendishSpirit` (demon, devil, or yugoloth silhouette). */
export function createProceduralFiendCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'> & Partial<Pick<Creature, 'modelKey' | 'name' | 'statuses'>> & { templateId?: string },
  fiendId: ProceduralFiendId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const variant = proceduralFiendVariantOf(c, fiendId);
  const def = PROCEDURAL_FIEND_DEFS[fiendId];
  const key = fiendId === 'fiendishSpirit' ? 'summon:fiendishSpirit' : `summon:fiendishSpirit:${variant}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [] };

  if (variant === 'demon') {
    // Hulking abyssal molten-hide brute with jagged horns & massive clawed arms.
    parts.hoverAmp = 0.03;
    const hide = b.mat({ color: '#42161c', emissive: '#6e1410', emissiveIntensity: 0.45, roughness: 0.62 });
    const armor = b.mat({ color: '#24181e', roughness: 0.44, metalness: 0.55 });
    const magma = b.mat({ color: '#ffae44', emissive: '#ff3610', emissiveIntensity: 1.75 });
    const horn = b.mat({ color: '#1b1418', roughness: 0.35, metalness: 0.4 });

    b.mesh(body, 'torso', new THREE.DodecahedronGeometry(0.56, 0).scale(1.18, 1.15, 0.92), hide, [0, 1.24, 0]);
    b.mesh(body, 'chest-fissure', new THREE.OctahedronGeometry(0.24, 0).scale(1.15, 1.1, 0.5), magma, [0, 1.26, 0.36]);
    b.mesh(body, 'belt', new THREE.CylinderGeometry(0.46, 0.38, 0.24, 7), armor, [0, 0.72, 0]);
    for (const s of [-1, 1] as const) {
      b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.26, 0.68, 0.3), hide, [s * 0.26, 0.34, 0]);
      b.mesh(body, `hoof-${s}`, new THREE.BoxGeometry(0.28, 0.14, 0.34), horn, [s * 0.26, 0.07, 0.06]);
      b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.26, 0), armor, [s * 0.62, 1.62, 0]);
      b.mesh(
        body,
        `spike-${s}`,
        new THREE.ConeGeometry(0.08, 0.42, 4),
        magma,
        [s * 0.74, 1.88, -0.02],
        [0, 0, s * -0.5],
      );
      const arm = new THREE.Group();
      arm.position.set(s * 0.64, 1.5, 0.08);
      body.add(arm);
      if (s < 0) parts.leftArm = arm;
      else parts.rightArm = arm;
      b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.26, 0.78, 0.28), hide, [0, -0.34, 0.08], [-0.2, 0, 0]);
      b.mesh(arm, `claw-${s}`, new THREE.ConeGeometry(0.11, 0.46, 4), magma, [0, -0.78, 0.24], [0.85, 0, 0]);
    }
    const head = new THREE.Group();
    head.position.set(0, 1.88, 0.14);
    body.add(head);
    parts.head = head;
    b.mesh(head, 'skull', new THREE.BoxGeometry(0.42, 0.36, 0.42), hide);
    b.mesh(head, 'jaw', new THREE.BoxGeometry(0.36, 0.16, 0.3), armor, [0, -0.14, 0.12]);
    for (const s of [-1, 1] as const) {
      b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.055, 6, 5), magma, [s * 0.12, 0.06, 0.22]);
      b.mesh(
        head,
        `horn-${s}`,
        new THREE.ConeGeometry(0.09, 0.62, 5),
        horn,
        [s * 0.24, 0.28, -0.04],
        [-0.45, 0, s * -0.58],
      );
    }
    parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.1, 0.95, 5).rotateX(-1.35), hide, [0, 0.66, -0.68]);
    parts.halo = addRuneRing(b, model, 0.68, '#ff3018', '#ffb844');
  } else if (variant === 'yugoloth') {
    // Gaunt toxic mercenary fiend with hunched mantle & twin curved scythe blades.
    parts.baseY = 0.16;
    parts.hoverAmp = 0.07;
    const chitin = b.mat({
      color: '#2b2438',
      emissive: '#1e2c14',
      emissiveIntensity: 0.4,
      roughness: 0.5,
      metalness: 0.35,
    });
    const olive = b.mat({ color: '#465e2a', roughness: 0.68 });
    const acid = b.mat({ color: '#c4ff52', emissive: '#76e81c', emissiveIntensity: 1.75 });
    const blade = b.mat({ color: '#d094ff', emissive: '#8834d8', emissiveIntensity: 1.35 });

    b.mesh(body, 'cloak', new THREE.ConeGeometry(0.46, 1.36, 7), chitin, [0, 0.68, 0]);
    b.mesh(body, 'torso', new THREE.CylinderGeometry(0.28, 0.22, 0.72, 6), olive, [0, 1.32, 0.06], [0.2, 0, 0]);
    b.mesh(
      body,
      'collar',
      new THREE.TorusGeometry(0.36, 0.08, 5, 10).rotateX(Math.PI / 2 - 0.3),
      chitin,
      [0, 1.62, 0.02],
    );
    for (const s of [-1, 1] as const) {
      b.mesh(
        body,
        `pauldron-${s}`,
        new THREE.ConeGeometry(0.18, 0.48, 4),
        olive,
        [s * 0.38, 1.68, -0.06],
        [0, 0, s * -0.45],
      );
      const arm = new THREE.Group();
      arm.position.set(s * 0.38, 1.48, 0.12);
      body.add(arm);
      if (s < 0) parts.leftArm = arm;
      else parts.rightArm = arm;
      b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.14, 0.66, 0.16), chitin, [0, -0.28, 0.08], [0.3, 0, 0]);
      b.mesh(
        arm,
        `scythe-${s}`,
        new THREE.OctahedronGeometry(0.12).scale(0.35, 3.2, 0.85),
        blade,
        [0, -0.34, 0.42],
        [1.15, 0, 0],
      );
    }
    const head = new THREE.Group();
    head.position.set(0, 1.84, 0.22);
    body.add(head);
    parts.head = head;
    b.mesh(head, 'skull', new THREE.OctahedronGeometry(0.24, 0).scale(0.88, 1.05, 1.25), olive);
    for (const s of [-1, 1] as const) {
      b.mesh(head, `eye-hi-${s}`, new THREE.SphereGeometry(0.048, 6, 5), acid, [s * 0.1, 0.06, 0.22]);
      b.mesh(head, `eye-lo-${s}`, new THREE.SphereGeometry(0.032, 5, 4), acid, [s * 0.14, -0.04, 0.2]);
      b.mesh(
        head,
        `mandible-${s}`,
        new THREE.ConeGeometry(0.045, 0.32, 4),
        chitin,
        [s * 0.12, -0.14, 0.22],
        [1.2, s * -0.3, 0],
      );
    }
    parts.halo = addRuneRing(b, model, 0.6, '#84ee28', '#a854ff');
  } else {
    // Devil (also default `fiendishSpirit`): regal winged infernal knight with blazing trident.
    parts.baseY = 0.14;
    parts.hoverAmp = 0.08;
    parts.wingSpeed = 2.4;
    const hide = b.mat({
      color: '#58141c',
      emissive: '#781812',
      emissiveIntensity: 0.42,
      roughness: 0.48,
      metalness: 0.28,
    });
    const brass = b.mat({
      color: '#d8a446',
      emissive: '#945210',
      emissiveIntensity: 0.48,
      roughness: 0.3,
      metalness: 0.78,
    });
    const fire = b.mat({ color: '#ffe478', emissive: '#ff5210', emissiveIntensity: 1.85 });
    const wingMat = b.mat({
      color: '#d43a24',
      emissive: '#a81e0a',
      emissiveIntensity: 0.95,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });

    b.mesh(body, 'greaves', new THREE.CylinderGeometry(0.32, 0.24, 0.76, 7), brass, [0, 0.38, 0]);
    b.mesh(body, 'torso', new THREE.CylinderGeometry(0.38, 0.26, 0.84, 7), hide, [0, 1.18, 0]);
    b.mesh(body, 'cuirass', new THREE.BoxGeometry(0.62, 0.48, 0.42), brass, [0, 1.32, 0.04]);
    b.mesh(body, 'heart', new THREE.OctahedronGeometry(0.14, 0), fire, [0, 1.32, 0.26]);

    for (const s of [-1, 1] as const) {
      const wing = new THREE.Group();
      wing.position.set(s * 0.24, 1.44, -0.18);
      body.add(wing);
      if (s < 0) parts.leftWing = wing;
      else parts.rightWing = wing;
      b.mesh(wing, `membrane-${s}`, batWingMembrane(s, 1.25, 0.95), wingMat, undefined, undefined, false);
      b.mesh(wing, `spar-${s}`, new THREE.CylinderGeometry(0.04, 0.075, 1.05, 5).rotateZ(s * -0.82), brass, [
        s * 0.34,
        0.36,
        -0.02,
      ]);

      const arm = new THREE.Group();
      arm.position.set(s * 0.48, 1.42, 0.1);
      body.add(arm);
      if (s < 0) parts.leftArm = arm;
      else parts.rightArm = arm;
      b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.18, 0.62, 0.18), hide, [0, -0.26, 0.08], [0.25, 0, 0]);
      if (s === 1) {
        // Blazing hellfire trident in right hand
        b.mesh(arm, 'shaft', new THREE.CylinderGeometry(0.036, 0.042, 1.85, 6), brass, [0, 0.18, 0.24], [0.18, 0, 0]);
        for (const p of [-0.14, 0, 0.14]) {
          b.mesh(arm, `prong-${p}`, new THREE.ConeGeometry(0.042, 0.42, 4), fire, [p, 1.15, 0.4]);
        }
      }
    }
    const head = new THREE.Group();
    head.position.set(0, 1.8, 0.04);
    body.add(head);
    parts.head = head;
    b.mesh(head, 'skull', new THREE.BoxGeometry(0.32, 0.34, 0.32), hide);
    for (const s of [-1, 1] as const) {
      b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.045, 6, 5), fire, [s * 0.09, 0.04, 0.16]);
      b.mesh(
        head,
        `horn-${s}`,
        new THREE.ConeGeometry(0.065, 0.56, 5),
        brass,
        [s * 0.18, 0.34, -0.08],
        [-0.45, 0, s * -0.35],
      );
    }
    parts.tail = b.mesh(body, 'tail', new THREE.ConeGeometry(0.07, 0.9, 5).rotateX(-1.45), fire, [0, 0.62, -0.58]);
    parts.halo = addRuneRing(b, model, 0.62, '#ff6818', '#ffd868');
  }

  return b.finalize(c.id, key, def, def.height, parts);
}

/** Build articulated low-poly 3D model for any of the 4 Wave 2B CR 11–12 Bosses. */
export function createProceduralBossCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  bossId: ProceduralBossId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
  form?: 'ironGolem',
): CharacterView {
  const def = PROCEDURAL_BOSS_DEFS[bossId];
  const key = form ? `beast:${form}` : `summon:${bossId}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const parts: CreatureRigParts = { body, baseY: 0, fadeMats: [] };

  switch (bossId) {
    case 'hornedAbyssalFiend': {
      // Large winged fire-demon jailer with colossal horns, barbed fork & bleeding tail.
      parts.baseY = 0.08;
      parts.hoverAmp = 0.06;
      parts.wingSpeed = 1.9;
      const hide = b.mat({
        color: '#461018',
        emissive: '#62100c',
        emissiveIntensity: 0.48,
        roughness: 0.52,
        metalness: 0.25,
      });
      const iron = b.mat({ color: '#1e1a24', roughness: 0.38, metalness: 0.72 });
      const fire = b.mat({ color: '#ffd868', emissive: '#ff3c0e', emissiveIntensity: 1.9 });
      const wingMat = b.mat({
        color: '#b82814',
        emissive: '#ff4212',
        emissiveIntensity: 1.05,
        side: THREE.DoubleSide,
      });

      b.mesh(body, 'torso', new THREE.DodecahedronGeometry(0.68, 0).scale(1.16, 1.24, 0.88), hide, [0, 1.56, 0]);
      b.mesh(body, 'breastplate', new THREE.BoxGeometry(0.96, 0.72, 0.52), iron, [0, 1.72, 0.14]);
      b.mesh(body, 'furnace-rib', new THREE.OctahedronGeometry(0.24, 0).scale(1.2, 0.9, 0.5), fire, [0, 1.68, 0.42]);
      b.mesh(body, 'tasset', new THREE.CylinderGeometry(0.56, 0.44, 0.36, 7), iron, [0, 0.96, 0]);

      for (const s of [-1, 1] as const) {
        b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.32, 0.86, 0.34), hide, [s * 0.32, 0.43, 0]);
        b.mesh(body, `hoof-${s}`, new THREE.BoxGeometry(0.36, 0.18, 0.42), iron, [s * 0.32, 0.09, 0.06]);
        b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.32, 0), iron, [s * 0.78, 2.04, 0]);
        b.mesh(
          body,
          `shoulder-spike-${s}`,
          new THREE.ConeGeometry(0.11, 0.54, 4),
          fire,
          [s * 0.94, 2.38, -0.02],
          [0, 0, s * -0.42],
        );

        const wing = new THREE.Group();
        wing.position.set(s * 0.34, 1.88, -0.26);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        b.mesh(wing, `wing-mem-${s}`, batWingMembrane(s, 2.1, 1.48), wingMat, undefined, undefined, false);
        b.mesh(wing, `wing-spar-${s}`, new THREE.CylinderGeometry(0.065, 0.12, 1.72, 6).rotateZ(s * -0.84), iron, [
          s * 0.58,
          0.58,
          -0.02,
        ]);

        const arm = new THREE.Group();
        arm.position.set(s * 0.78, 1.92, 0.12);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.28, 0.86, 0.28), hide, [0, -0.38, 0.08], [0.22, 0, 0]);
        if (s === 1) {
          // Giant flaming barbed iron fork
          b.mesh(
            arm,
            'fork-shaft',
            new THREE.CylinderGeometry(0.055, 0.065, 2.65, 6),
            iron,
            [0, 0.18, 0.32],
            [0.16, 0, 0],
          );
          b.mesh(arm, 'fork-guard', new THREE.BoxGeometry(0.56, 0.1, 0.12), iron, [0, 1.38, 0.52]);
          for (const px of [-0.22, 0, 0.22]) {
            b.mesh(arm, `fork-tine-${px}`, new THREE.ConeGeometry(0.062, 0.58, 4), fire, [px, 1.66, 0.56]);
          }
        } else {
          b.mesh(arm, 'gauntlet-l', new THREE.DodecahedronGeometry(0.22, 0), iron, [0, -0.82, 0.22]);
        }
      }

      const head = new THREE.Group();
      head.position.set(0, 2.42, 0.12);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'skull', new THREE.BoxGeometry(0.48, 0.44, 0.46), hide);
      b.mesh(head, 'jaw', new THREE.BoxGeometry(0.42, 0.18, 0.34), iron, [0, -0.18, 0.1]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.062, 6, 5), fire, [s * 0.13, 0.06, 0.24]);
        b.mesh(
          head,
          `horn-base-${s}`,
          new THREE.ConeGeometry(0.11, 0.72, 5),
          iron,
          [s * 0.28, 0.36, -0.06],
          [-0.42, 0, s * -0.52],
        );
        b.mesh(
          head,
          `horn-tip-${s}`,
          new THREE.ConeGeometry(0.065, 0.48, 5),
          fire,
          [s * 0.52, 0.62, -0.2],
          [0.22, 0, s * -0.18],
        );
      }

      const tail = new THREE.Group();
      tail.position.set(0, 0.9, -0.52);
      body.add(tail);
      parts.tail = tail;
      b.mesh(tail, 'tail-base', new THREE.ConeGeometry(0.15, 1.35, 6).rotateX(-1.45), hide, [0, -0.08, -0.62]);
      b.mesh(tail, 'tail-barb', new THREE.OctahedronGeometry(0.18, 0).scale(0.85, 0.6, 1.9), fire, [0, -0.18, -1.32]);
      parts.halo = addRuneRing(b, model, 1.05, '#ff3a18', '#ffbb44');
      break;
    }

    case 'arcaneArchon': {
      // Winged golden celestial sentinel with double-tiered solar wings & twin radiant lances.
      parts.baseY = 0.22;
      parts.hoverAmp = 0.09;
      parts.wingSpeed = 2.1;
      const ivory = b.mat({ color: '#f6f2e2', roughness: 0.32, metalness: 0.28 });
      const gold = b.mat({
        color: '#f5c24a',
        emissive: '#a86e10',
        emissiveIntensity: 0.55,
        roughness: 0.22,
        metalness: 0.85,
      });
      const sapphire = b.mat({ color: '#2b4fa8', emissive: '#2864d8', emissiveIntensity: 0.45, roughness: 0.4 });
      const sun = b.mat({ color: '#fffde0', emissive: '#ffd24a', emissiveIntensity: 1.95 });
      const wingMat = b.mat({
        color: '#fff8d4',
        emissive: '#ffce4c',
        emissiveIntensity: 1.35,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      });

      b.mesh(body, 'tabard', new THREE.ConeGeometry(0.46, 1.06, 8), sapphire, [0, 0.54, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.4, 0.3, 0.88, 8), ivory, [0, 1.36, 0]);
      b.mesh(body, 'cuirass', new THREE.BoxGeometry(0.7, 0.52, 0.44), gold, [0, 1.48, 0.04]);
      b.mesh(body, 'sun-emblem', new THREE.OctahedronGeometry(0.16, 0), sun, [0, 1.48, 0.28]);

      for (const s of [-1, 1] as const) {
        b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.24, 0), gold, [s * 0.5, 1.72, 0]);
        const wing = new THREE.Group();
        wing.position.set(s * 0.22, 1.62, -0.22);
        body.add(wing);
        if (s < 0) parts.leftWing = wing;
        else parts.rightWing = wing;
        // Double-tiered feathered solar wings
        b.mesh(
          wing,
          `wing-top-${s}`,
          new THREE.BoxGeometry(1.45, 0.38, 0.06),
          wingMat,
          [s * 0.78, 0.34, -0.08],
          [0, s * -0.28, s * 0.38],
          false,
        );
        b.mesh(
          wing,
          `wing-mid-${s}`,
          new THREE.BoxGeometry(1.18, 0.3, 0.055),
          wingMat,
          [s * 0.62, -0.02, -0.14],
          [0, s * -0.25, s * 0.16],
          false,
        );
        b.mesh(
          wing,
          `wing-bot-${s}`,
          new THREE.BoxGeometry(0.84, 0.24, 0.05),
          wingMat,
          [s * 0.44, -0.34, -0.18],
          [0, s * -0.22, s * -0.06],
          false,
        );

        // Twin blazing Radiant Lances
        const arm = new THREE.Group();
        arm.position.set(s * 0.54, 1.56, 0.14);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.18, 0.58, 0.18), ivory, [0, -0.22, 0.1], [0.4, 0, 0]);
        b.mesh(
          arm,
          `lance-shaft-${s}`,
          new THREE.CylinderGeometry(0.036, 0.044, 1.85, 6),
          gold,
          [0, 0.18, 0.28],
          [0.22, 0, 0],
        );
        b.mesh(arm, `lance-tip-${s}`, new THREE.ConeGeometry(0.1, 0.62, 4), sun, [0, 1.24, 0.52], [0.22, 0, 0]);
      }

      const head = new THREE.Group();
      head.position.set(0, 2.02, 0);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'helm', new THREE.CylinderGeometry(0.2, 0.22, 0.38, 8), gold);
      b.mesh(head, 'visor', new THREE.BoxGeometry(0.26, 0.08, 0.08), sun, [0, 0.02, 0.2]);
      b.mesh(head, 'crest-ring', new THREE.TorusGeometry(0.36, 0.036, 6, 20), sun, [0, 0.12, -0.16]);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        b.mesh(
          head,
          `ray-${i}`,
          new THREE.ConeGeometry(0.04, 0.28, 4),
          sun,
          [Math.cos(a) * 0.48, 0.12 + Math.sin(a) * 0.48, -0.16],
          [0, 0, a - Math.PI / 2],
        );
      }
      parts.halo = addRuneRing(b, model, 0.78, '#ffe074', '#86ccff');
      break;
    }

    case 'archmageOfEclipse': {
      // Levitating purple eclipse archmage with shattered black-sun corona & singularity staff.
      parts.baseY = 0.2;
      parts.hoverAmp = 0.1;
      parts.spectral = true;
      const robe = b.mat({ color: '#1b1438', emissive: '#281454', emissiveIntensity: 0.45, roughness: 0.62 });
      const mantle = b.mat({ color: '#3b1c72', roughness: 0.48, metalness: 0.22 });
      const gold = b.mat({
        color: '#e8b64c',
        emissive: '#8f5e14',
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.78,
      });
      const violet = b.mat({ color: '#df9eff', emissive: '#a83cff', emissiveIntensity: 1.9 });
      const voidCore = b.mat({ color: '#090312', emissive: '#4c1498', emissiveIntensity: 0.85, roughness: 0.15 });

      b.mesh(body, 'robe', new THREE.ConeGeometry(0.5, 1.38, 8), robe, [0, 0.69, 0]);
      b.mesh(body, 'hem-ring', new THREE.TorusGeometry(0.46, 0.032, 5, 18).rotateX(Math.PI / 2), gold, [0, 0.12, 0]);
      b.mesh(body, 'torso', new THREE.CylinderGeometry(0.32, 0.28, 0.74, 7), mantle, [0, 1.4, 0]);
      b.mesh(body, 'collar', new THREE.ConeGeometry(0.52, 0.4, 7).rotateX(Math.PI), gold, [0, 1.72, -0.04]);

      // Floating Black-Sun Eclipse Halo behind shoulders
      const eclipse = new THREE.Group();
      eclipse.position.set(0, 1.92, -0.34);
      body.add(eclipse);
      b.mesh(eclipse, 'eclipse-disc', new THREE.CircleGeometry(0.46, 20), voidCore, [0, 0, 0], undefined, false);
      b.mesh(eclipse, 'eclipse-corona', new THREE.TorusGeometry(0.5, 0.048, 6, 24), violet, [0, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        b.mesh(
          eclipse,
          `eclipse-shard-${i}`,
          new THREE.OctahedronGeometry(0.085).scale(0.8, 1.8, 0.6),
          gold,
          [Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0],
          [0, 0, a - Math.PI / 2],
        );
      }
      parts.gears = [eclipse];

      for (const s of [-1, 1] as const) {
        const arm = new THREE.Group();
        arm.position.set(s * 0.42, 1.56, 0.1);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `sleeve-${s}`, new THREE.ConeGeometry(0.16, 0.56, 6), mantle, [0, -0.22, 0.1], [0.55, 0, 0]);
        if (s === 1) {
          b.mesh(arm, 'staff', new THREE.CylinderGeometry(0.036, 0.045, 2.05, 6), gold, [0, 0.1, 0.24], [0.12, 0, 0]);
          b.mesh(arm, 'staff-ring', new THREE.TorusGeometry(0.22, 0.032, 5, 16), violet, [0, 1.15, 0.36]);
          b.mesh(arm, 'singularity', new THREE.IcosahedronGeometry(0.14, 1), voidCore, [0, 1.15, 0.36]);
        } else {
          b.mesh(arm, 'cast-orb', new THREE.OctahedronGeometry(0.12, 0), violet, [0, -0.34, 0.34]);
        }
      }

      const head = new THREE.Group();
      head.position.set(0, 1.98, 0.04);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'cowl', new THREE.ConeGeometry(0.28, 0.5, 7), robe, [0, 0.1, -0.02], [-0.14, 0, 0]);
      b.mesh(head, 'face', new THREE.SphereGeometry(0.15, 8, 6), voidCore, [0, -0.02, 0.08]);
      for (const s of [-1, 1] as const) {
        b.mesh(head, `eye-${s}`, new THREE.SphereGeometry(0.04, 6, 5), violet, [s * 0.07, 0.0, 0.2]);
      }
      parts.halo = addRuneRing(b, model, 0.72, '#a448ff', '#ffd868');
      break;
    }

    case 'titanIronGolem': {
      // Colossal furnace-chest iron titan with twin smokestack pauldrons & rotating gears.
      parts.hoverAmp = 0.015;
      const iron = b.mat({ color: '#383a44', roughness: 0.42, metalness: 0.8 });
      const darkIron = b.mat({ color: '#22232c', roughness: 0.5, metalness: 0.72 });
      const brass = b.mat({
        color: '#c89238',
        emissive: '#6e420c',
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.85,
      });
      const furnace = b.mat({ color: '#ffe478', emissive: '#ff6412', emissiveIntensity: 2.1 });

      b.mesh(body, 'torso', new THREE.BoxGeometry(1.36, 1.32, 0.98), iron, [0, 1.96, 0]);
      b.mesh(body, 'furnace-core', new THREE.BoxGeometry(0.76, 0.62, 0.16), furnace, [0, 1.92, 0.46]);
      for (const gx of [-0.22, 0, 0.22]) {
        b.mesh(body, `grate-${gx}`, new THREE.BoxGeometry(0.07, 0.68, 0.18), darkIron, [gx, 1.92, 0.5]);
      }
      b.mesh(body, 'waist', new THREE.CylinderGeometry(0.46, 0.52, 0.38, 8), brass, [0, 1.18, 0]);

      for (const s of [-1, 1] as const) {
        // Heavy armored greaves
        b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(0.44, 1.02, 0.5), iron, [s * 0.4, 0.51, 0]);
        b.mesh(body, `knee-${s}`, new THREE.BoxGeometry(0.5, 0.22, 0.56), brass, [s * 0.4, 0.66, 0.04]);
        // Oversized smokestack pauldrons
        b.mesh(body, `pauldron-${s}`, new THREE.DodecahedronGeometry(0.42, 0), darkIron, [s * 0.86, 2.48, -0.02]);
        b.mesh(body, `stack-${s}`, new THREE.CylinderGeometry(0.16, 0.2, 0.66, 7), brass, [s * 0.86, 2.94, -0.18]);
        b.mesh(body, `vent-${s}`, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 7), furnace, [s * 0.86, 3.26, -0.18]);

        // Colossal battering piston arms
        const arm = new THREE.Group();
        arm.position.set(s * 0.96, 2.26, 0.08);
        body.add(arm);
        if (s < 0) parts.leftArm = arm;
        else parts.rightArm = arm;
        b.mesh(arm, `arm-${s}`, new THREE.BoxGeometry(0.42, 1.16, 0.46), iron, [0, -0.52, 0]);
        b.mesh(arm, `piston-${s}`, new THREE.CylinderGeometry(0.12, 0.12, 0.54, 6), brass, [0, -0.34, 0.22]);
        b.mesh(arm, `fist-${s}`, new THREE.BoxGeometry(0.52, 0.46, 0.54), darkIron, [0, -1.16, 0.06]);
        b.mesh(arm, `knuckle-${s}`, new THREE.BoxGeometry(0.44, 0.12, 0.12), furnace, [0, -1.18, 0.34]);
      }

      const gears: THREE.Object3D[] = [];
      for (const s of [-1, 1] as const) {
        const gear = b.mesh(body, `gear-${s}`, new THREE.TorusGeometry(0.38, 0.085, 5, 8), brass, [
          s * 0.66,
          2.34,
          -0.6,
        ]);
        gears.push(gear);
      }
      parts.gears = gears;

      const head = new THREE.Group();
      head.position.set(0, 2.86, 0.06);
      body.add(head);
      parts.head = head;
      b.mesh(head, 'helm', new THREE.BoxGeometry(0.58, 0.52, 0.58), darkIron);
      b.mesh(head, 'visor', new THREE.BoxGeometry(0.44, 0.12, 0.08), furnace, [0, 0.04, 0.3]);
      b.mesh(head, 'crest', new THREE.BoxGeometry(0.14, 0.26, 0.62), brass, [0, 0.28, 0]);
      parts.halo = addRuneRing(b, model, 1.12, '#ff7824', '#86c838');
      break;
    }
  }

  return b.finalize(c.id, key, def, def.height, parts);
}
