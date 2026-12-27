import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { addRuneRing, type CreatureRigParts, makeBuilder } from './proceduralCreatures';

function epic(base: string, radius: number, height: number, plate: string, trim: string, light: string) {
  return {
    base: `proc:${base}`,
    rig: 'procedural',
    scale: 1,
    radius,
    height,
    plate,
    trim,
    light,
  } satisfies CharacterDef & { height: number; plate: string; trim: string; light: string };
}
export const WAVE2D_BOSS_DEFS = {
  solarSeraph: epic('solarSeraph', 0.94, 3.15, '#fff5d6', '#dc8c26', '#ffce46'),
  dreadLichSovereign: epic('dreadLichSovereign', 0.58, 2.52, '#392155', '#d0b998', '#50ffd7'),
  abyssalBalorOverlord: epic('abyssalBalorOverlord', 1.22, 3.98, '#371d26', '#b94024', '#ff5e0d'),
  imperialEclipseEmperor: epic('imperialEclipseEmperor', 0.64, 2.56, '#14152c', '#ffbe51', '#f390ff'),
};
export type Wave2dBossId = keyof typeof WAVE2D_BOSS_DEFS;
export function wave2dBossIdOf(c: Pick<Creature, 'modelKey'> & { templateId?: string }): Wave2dBossId | null {
  for (const key of [c.templateId, c.modelKey]) {
    const id = key?.replace(/^proc:/, '');
    if (id && Object.hasOwn(WAVE2D_BOSS_DEFS, id)) return id as Wave2dBossId;
  }
  return null;
}

/** A shared articulated chassis with distinct silhouettes, regalia and weapons. */
export function createWave2dBossCharacter(
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  id: Wave2dBossId,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = WAVE2D_BOSS_DEFS[id];
  const key = `summon:${id}`;
  const { model, body, b } = makeBuilder(mats, key, onMesh);
  const seraph = id === 'solarSeraph',
    lich = id === 'dreadLichSovereign',
    balor = id === 'abyssalBalorOverlord';
  const parts: CreatureRigParts = {
    body,
    // Hover is an offset around this baseline; keep the lowest breathing sample
    // above the floor for floating seraph/lich silhouettes.
    baseY: lich || seraph ? 0.16 : 0.025,
    fadeMats: [],
    hoverAmp: lich || seraph ? 0.08 : 0.015,
    wingSpeed: seraph ? 1.75 : 2.15,
    spectral: lich,
  };
  model.scale.setScalar(def.height / 2.6);
  const plate = b.mat({ color: def.plate, metalness: 0.45, roughness: 0.43 });
  const trim = b.mat({ color: def.trim, metalness: 0.64, roughness: 0.35 });
  const glow = b.mat({ color: def.light, emissive: def.light, emissiveIntensity: 1.55 });
  const dark = b.mat({ color: '#100e20' });
  const group = (parent: THREE.Group, x: number, y: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const gem = (x: number, y: number, z: number) => new THREE.OctahedronGeometry(1).scale(x, y, z);
  const width = balor ? 0.56 : lich ? 0.29 : 0.38;
  b.mesh(body, 'breastplate', new THREE.CylinderGeometry(width, width * 0.63, 0.75, 7), plate, [0, 1.35, 0]);
  b.mesh(body, 'belt', new THREE.CylinderGeometry(width * 0.72, width * 0.74, 0.12, 8), trim, [0, 1, 0]);
  b.mesh(body, 'heart', gem(0.13, 0.25, 0.1), glow, [0, 1.4, width * 0.91]);
  b.mesh(body, 'mask', new THREE.DodecahedronGeometry(0.27), lich ? trim : plate, [0, 1.95, 0]);
  b.mesh(body, 'visor', new THREE.BoxGeometry(0.37, 0.13, 0.09), dark, [0, 1.96, 0.205]);
  if (lich) {
    b.mesh(body, 'shroud', new THREE.CylinderGeometry(0.21, 0.52, 0.86, 9), plate, [0, 0.56, 0]);
    b.mesh(body, 'jaw', new THREE.BoxGeometry(0.25, 0.1, 0.19), trim, [0, 1.77, 0.12]);
    for (let i = -2; i <= 2; i++)
      b.mesh(body, `crown-${i}`, gem(0.054, 0.26 - Math.abs(i) * 0.036, 0.05), glow, [i * 0.12, 2.32, 0]);
    const choir = group(body, 0, 1.55, -0.34);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      b.mesh(choir, `soul-${i}`, gem(0.09, 0.17, 0.09), glow, [0.83 * Math.cos(a), 0.83 * Math.sin(a), 0], [0, 0, a]);
    }
    parts.gears = [choir];
  } else if (!balor) {
    const sun = group(body, 0, 1.9, -0.41);
    b.mesh(sun, 'corona', new THREE.TorusGeometry(0.55, 0.035, 6, 36), seraph ? glow : trim);
    if (!seraph) {
      b.mesh(sun, 'black-sun', new THREE.CylinderGeometry(0.51, 0.51, 0.06, 32).rotateX(Math.PI / 2), dark);
      const mantle = group(body, 0, 1.66, -0.26);
      parts.mantle = mantle;
      b.mesh(
        mantle,
        'imperial-mantle',
        new THREE.CylinderGeometry(0.38, 0.82, 1.5, 8).scale(1, 1, 0.24),
        b.mat({ color: '#921641' }),
        [0, -0.75, 0],
      );
      // Offset gold edging travels with the shoulder pivot, not the waist.
      const livery = new SpellGeometry();
      for (const s of [-1, 1]) {
        livery.stroke(new THREE.Vector3(s * 0.36, -0.03, 0), new THREE.Vector3(s * 0.824, -1.49, 0), 0.034, '#ffb641');
        livery.stroke(new THREE.Vector3(0, -0.24, -0.14), new THREE.Vector3(s * 0.34, -0.8, -0.177), 0.037, '#ffb641');
        livery.stroke(new THREE.Vector3(s * 0.34, -0.8, -0.177), new THREE.Vector3(0, -1.34, -0.223), 0.037, '#ffb641');
      }
      const enamel = b.trackMat(new THREE.MeshBasicMaterial({ vertexColors: true }));
      b.mesh(mantle, 'imperial-embroidery', livery.build(), enamel, undefined, undefined, false);
      const crown = new SpellGeometry();
      crown.piece(new THREE.TorusGeometry(0.236, 0.04, 5, 12).rotateX(Math.PI / 2), '#ffb334');
      for (let j = 0; j < 8; j++) {
        const h = j % 2 ? 0.12 : 0.21;
        crown.piece(
          gem(0.052, h, 0.053)
            .rotateX(0.35)
            .translate(0, h * 0.8, 0.26)
            .rotateY((j * TAU) / 8),
          '#ffce56',
        );
        crown.piece(
          gem(0.036, 0.067, 0.036)
            .translate(0, h * 1.25, 0.32)
            .rotateY((j * TAU) / 8),
          '#f781ff',
        );
      }
      b.mesh(body, 'imperial-crown', crown.build(), enamel, [0, 2.117, 0], undefined, false);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      b.mesh(
        sun,
        `ray-${i}`,
        gem(0.035, i % 2 ? 0.09 : 0.18, 0.035),
        trim,
        [0.63 * Math.cos(a), 0.63 * Math.sin(a), 0],
        [0, 0, a - Math.PI / 2],
      );
    }
    parts.gears = [sun];
  }
  for (const s of [-1, 1] as const) {
    b.mesh(body, `eye-${s}`, gem(0.075, 0.035, 0.035), glow, [s * 0.09, 1.96, 0.256], [0, 0, s * 0.22]);
    if (!lich) {
      b.mesh(body, `leg-${s}`, new THREE.BoxGeometry(width * 0.65, 0.95, 0.32), plate, [s * width * 0.48, 0.52, 0]);
      b.mesh(body, `boot-${s}`, new THREE.BoxGeometry(width * 0.72, 0.3, 0.41), trim, [s * width * 0.48, 0.15, 0.06]);
    }
    const arm = group(body, s * (width + 0.1), 1.6, 0.02);
    if (s < 0) parts.leftArm = arm;
    else parts.rightArm = arm;
    b.mesh(arm, 'pauldron', gem(0.27, 0.26, 0.33), trim, [0, 0.05, 0]);
    b.mesh(arm, 'arm', new THREE.BoxGeometry(0.22, 0.69, 0.22), plate, [0, -0.32, 0.1], [-0.3, 0, 0]);
    b.mesh(arm, 'gauntlet', new THREE.DodecahedronGeometry(0.165), trim, [0, -0.65, 0.24]);
    if (seraph || balor) {
      const wing = group(body, s * 0.28, 1.55, -0.23);
      if (s < 0) parts.leftWing = wing;
      else parts.rightWing = wing;
      if (seraph) {
        for (let i = 0; i < 10; i++) {
          const a = 0.91 - i * 0.175;
          const len = 1.65 - i * 0.068;
          b.mesh(
            wing,
            `quill-${i}`,
            gem(0.145, len * 0.56, 0.07),
            i % 3 ? plate : trim,
            [s * len * 0.5 * Math.cos(a), len * 0.5 * Math.sin(a), -i * 0.025],
            [0, 0, s * (a - Math.PI / 2)],
          );
        }
      } else {
        b.mesh(body, `horn-${s}`, new THREE.ConeGeometry(0.15, 0.74, 6), trim, [s * 0.3, 2.21, 0], [0, 0, -s * 0.44]);
        b.mesh(wing, 'spar', gem(0.1, 0.86, 0.1), trim, [s * 0.69, 0.28, 0], [0, 0, -s * 1.17]);
        for (let i = 0; i < 5; i++) {
          b.mesh(
            wing,
            `pinion-${i}`,
            new THREE.ConeGeometry(0.29, 1.15 - i * 0.12, 4).scale(1, 1, 0.27),
            plate,
            [s * (0.45 + i * 0.25), 0.09 + i * 0.07, -0.09],
            [0, 0, Math.PI + s * 0.56],
          );
          b.mesh(
            body,
            `rib-${s}-${i}`,
            gem(0.22, 0.037, 0.04),
            glow,
            [s * 0.23, 1.63 - i * 0.125, 0.43 - i * 0.031],
            [0, 0, s * 0.32],
          );
        }
      }
    }
    if (s === 1) {
      if (lich) {
        b.mesh(arm, 'sceptre', new THREE.CylinderGeometry(0.037, 0.037, 1.91, 7), trim, [0, -0.48, 0.33]);
        b.mesh(arm, 'phylactery', gem(0.15, 0.3, 0.15), glow, [0, 0.58, 0.33]);
      } else {
        b.mesh(arm, 'crossguard', new THREE.BoxGeometry(0.55, 0.09, 0.12), trim, [0, -0.61, 0.39]);
        const blade = balor ? b.mat({ color: '#cafaff', emissive: '#649eff', emissiveIntensity: 2 }) : glow;
        b.mesh(arm, 'greatsword', gem(0.16, 0.78, 0.06), blade, [0.14, 0.11, 0.52], [0.14, 0, -0.18]);
      }
    } else if (balor) {
      const lash = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.65, 0.3),
        new THREE.Vector3(-0.55, -1, 0.54),
        new THREE.Vector3(-0.92, -0.38, 0.67),
        new THREE.Vector3(-0.58, 0.22, 0.52),
        new THREE.Vector3(-0.33, 0.6, 0.51),
      ]);
      b.mesh(arm, 'fire-whip', new THREE.TubeGeometry(lash, 24, 0.04, 5), glow);
    } else if (lich) b.mesh(arm, 'soul-flame', gem(0.12, 0.22, 0.12), glow, [0, -0.31, 0.42]);
  }
  parts.halo = addRuneRing(b, model, width * 1.85, def.light, def.trim);
  const view = b.finalize(c.id, key, def, def.height, parts);
  // Fine details remain in the colour/ink pass, but don't cast flickering subpixel shadows.
  for (const m of view.meshes)
    if (m.material === glow || /:(ray-|rib-|eye-|crown-|soul-)/.test(m.name)) m.castShadow = false;
  return view;
}
