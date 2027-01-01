import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import type { MaterialFactory, MaterialKind } from '../materials/palette';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import type { CharacterDef, CharacterView } from './loadCharacter';
import { addRuneRing, type CreatureRigParts, legPivot, makeBuilder } from './proceduralCreatures';
import { batWing, contour, Relief, reliefMount, rock, sweep } from './relief';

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
    batchRigid: true,
    spectral: lich,
  };
  model.scale.setScalar(def.height / 2.6);
  const V = THREE.Vector3;
  const mount = reliefMount(b);
  const plate = b.mat({
    kind: lich ? 'cloth' : 'metal',
    color: def.plate,
    metalness: lich ? 0 : 0.45,
    roughness: lich ? 0.79 : 0.43,
  });
  const trim = b.mat({ kind: 'metal', color: def.trim, metalness: 0.64, roughness: 0.35 });
  const membrane = balor
    ? b.mat({ kind: 'cloth', color: '#9c1f2c', emissive: '#ff3412', emissiveIntensity: 0.32 })
    : undefined;
  const regalia = new Relief(),
    horns = new Relief(),
    ribs = new Relief();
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
  regalia.piece(
    sweep(
      [new V(0, 0.97, 0), new V(0, 1.19, 0), new V(0, 1.54, 0), new V(0, 1.73, 0)],
      [width * 0.68, width * 0.74, width * 1.06, width * 0.8],
      7,
      12,
    ).scale(1, 1, 0.87),
    def.plate,
  );
  regalia.piece(new THREE.CylinderGeometry(width * 0.72, width * 0.74, 0.12, 14).translate(0, 1, 0), def.trim);
  regalia.piece(new THREE.TorusGeometry(width * 0.81, 0.051, 5, 16).rotateX(1.57).translate(0, 1.728, 0), def.trim);
  b.mesh(body, 'heart', gem(0.13, 0.25, 0.1), glow, [0, 1.4, width * 0.91]);
  const head = group(body, 0, 1.95, 0);
  parts.head = head;
  b.mesh(head, 'mask', new THREE.SphereGeometry(0.27, 10, 6), lich ? trim : plate);
  b.mesh(head, 'visor', contour(0.37, 0.13, 0.09), dark, [0, 0.01, 0.205]);
  if (lich) {
    b.mesh(body, 'shroud', new THREE.CylinderGeometry(0.21, 0.52, 0.86, 9), plate, [0, 0.56, 0]);
    b.mesh(head, 'jaw', contour(0.25, 0.1, 0.19), trim, [0, -0.18, 0.12]);
    for (let i = -2; i <= 2; i++)
      b.mesh(head, `crown-${i}`, gem(0.054, 0.26 - Math.abs(i) * 0.036, 0.05), glow, [i * 0.12, 0.37, 0]);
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
        new THREE.CylinderGeometry(0.38, 0.82, 1.5, 12).scale(1, 1, 0.24),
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
      b.mesh(head, 'imperial-crown', crown.build(), enamel, [0, 0.167, 0], undefined, false);
    }
    const rays = new Relief();
    for (let i = 0; i < 12; i++)
      rays.piece(
        gem(i % 2 ? 0.09 : 0.18, 0.035, 0.035)
          .translate(0.63, 0, 0)
          .rotateZ((i * Math.PI) / 6),
        def.trim,
      );
    mount(sun, 'ray-corona', rays, false, 'metal');
    parts.gears = [sun];
  }
  for (const s of [-1, 1] as const) {
    b.mesh(head, `eye-${s}`, gem(0.075, 0.035, 0.035), glow, [s * 0.09, 0.01, 0.256], [0, 0, s * 0.22]);
    if (!lich) {
      const leg = new Relief();
      const calf = width * 0.37;
      leg.curve(
        [new V(), new V(s * 0.033, -0.22, 0.028), new V(0, -0.44, 0.07)],
        [calf * 0.87, calf, calf * 0.72],
        def.plate,
        5,
      );
      leg.taper(new V(0, -0.42, 0.06), new V(0, -0.9, 0), calf, calf * 0.67, def.plate);
      for (let j = 0; j < 3; j++) {
        leg.piece(
          rock(calf * (1.09 - j * 0.1), 0.114, 0.15)
            .rotateX(-0.2)
            .translate(0, -0.54 - j * 0.121, 0.072 - j * 0.018),
          j === 1 ? def.plate : def.trim,
        );
      }
      leg.piece(gem(calf * 1.18, 0.185, 0.093).translate(0, -0.43, 0.2), def.trim);
      leg.piece(gem(calf * 0.59, 0.101, 0.052).translate(0, -0.42, 0.26), def.light);
      leg.block(0, -0.89, 0.063, calf * 1.98, 0.22, 0.41, def.plate);
      mount(legPivot(parts, s * width * 0.48, 1), `greave-${s}`, leg, false, 'metal');
      regalia.piece(
        rock(width * 0.48, 0.211, 0.128)
          .rotateZ(s * 0.25)
          .translate(s * width * 0.37, 1.498, width * 0.654),
        def.plate,
      );
    }
    const arm = group(body, s * (width + 0.1), 1.6, 0.02);
    if (s < 0) parts.leftArm = arm;
    else parts.rightArm = arm;
    const sleeve = new Relief();
    sleeve.piece(
      contour(balor ? 0.32 : 0.22, 0.69, balor ? 0.32 : 0.22)
        .rotateX(-0.3)
        .translate(0, -0.32, 0.1),
      def.plate,
    );
    for (let i = 0; i < 3; i++)
      sleeve.piece(
        rock(0.271 - i * 0.025, 0.162, 0.291 - i * 0.022)
          .rotateZ(-s * 0.23)
          .translate(i * 0.023 * s, 0.097 - i * 0.104, 0.034 * i),
        i === 1 ? def.plate : def.trim,
      );
    sleeve.piece(rock(0.165, 0.165, 0.165).translate(0, -0.65, 0.24), def.trim);
    if (balor)
      sleeve.curve([new V(), new V(0.23 * s, 0.156, 0), new V(0.34 * s, 0.421, -0.13)], [0.137, 0.092, 0], def.plate);
    mount(arm, 'pauldron', sleeve, false, 'metal');
    if (seraph || balor) {
      const wing = group(body, s * 0.28, 1.55, -0.23);
      if (s < 0) parts.leftWing = wing;
      else parts.rightWing = wing;
      if (seraph) {
        const feathers = new Relief();
        for (let i = 0; i < 10; i++) {
          const a = 0.91 - i * 0.175,
            len = 1.65 - i * 0.068;
          feathers.piece(
            sweep([new V(), new V(0.044 * s, len * 0.57, 0), new V(-0.074 * s, len, 0)], [0.063, 0.144, 0], 5, 5)
              .scale(1, 1, 0.39)
              .rotateZ(s * (a - Math.PI / 2))
              .translate(0, 0, -0.025 * i),
            i % 3 ? def.plate : def.trim,
          );
        }
        mount(wing, 'quill-9', feathers);
      } else if (membrane) {
        batWing(b, wing, s, 1.78, 1.11, trim, membrane);
        horns.curve(
          [
            new V(s * 0.152, 0.085, 0),
            new V(s * 0.382, 0.178, -0.108),
            new V(s * 0.469, 0.402, -0.046),
            new V(s * 0.364, 0.603, 0.112),
          ],
          [0.135, 0.113, 0.079, 0],
          def.trim,
          10,
          8,
        );
        for (let i = 0; i < 4; i++) {
          const y = 1.51 - i * 0.119,
            z = 0.519 - i * 0.037;
          ribs.curve(
            [new V(0.056 * s, y, z), new V(0.242 * s, y + 0.034, z - 0.032), new V(0.49 * s, y + 0.133, z - 0.221)],
            [0.012, 0.033, 0],
            def.light,
            5,
            5,
          );
        }
      }
    }
    if (s === 1) {
      if (lich) {
        b.mesh(arm, 'sceptre', new THREE.CylinderGeometry(0.037, 0.037, 1.91, 12), trim, [0, -0.48, 0.33]);
        b.mesh(arm, 'phylactery', gem(0.15, 0.3, 0.15), glow, [0, 0.58, 0.33]);
      } else {
        b.mesh(arm, 'crossguard', contour(0.55, 0.09, 0.12), trim, [0, -0.61, 0.39]);
        const blade = balor ? b.mat({ color: '#cafaff', emissive: '#649eff', emissiveIntensity: 2 }) : glow;
        const steel = sweep(
          [new V(0, -0.78, 0), new V(0, -0.508, 0), new V(0, 0.461, 0), new V(0, 0.78, 0)],
          [0.079, 0.143, 0.108, 0],
          6,
          6,
        ).scale(1, 1, 0.373);
        b.mesh(arm, 'greatsword', steel, blade, [0.14, 0.11, 0.52], [0.14, 0, -0.18]);
      }
    } else if (balor) {
      const lash = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.65, 0.3),
        new THREE.Vector3(-0.55, -1, 0.54),
        new THREE.Vector3(-0.92, -0.38, 0.67),
        new THREE.Vector3(-0.58, 0.22, 0.52),
        new THREE.Vector3(-0.33, 0.6, 0.51),
      ]);
      const whip = new Relief();
      whip.curve(lash.points, [0.059, 0.048, 0.033, 0.022, 0], def.light, 24, 6);
      for (let j = 2; j <= 9; j++) {
        const v = lash.getPoint(j / 10);
        whip.curve(
          [v, v.clone().add(new V(-0.088, 0.103, 0.023)), v.clone().add(new V(-0.056, 0.196, 0.046))],
          [0.042, 0.027, 0],
          '#ffda45',
          4,
          4,
        );
      }
      b.mesh(arm, 'fire-whip', whip.build(), glow);
    } else if (lich) b.mesh(arm, 'soul-flame', gem(0.12, 0.22, 0.12), glow, [0, -0.31, 0.42]);
  }
  mount(body, 'breastplate', regalia, false, lich ? 'cloth' : 'metal');
  if (balor) {
    mount(head, 'horns', horns, false, 'metal');
    b.mesh(body, 'rib-flames', ribs.build(), glow);
  }
  parts.halo = addRuneRing(b, model, width * 1.85, def.light, def.trim);
  const view = b.finalize(c.id, key, def, def.height, parts);
  // Fine details remain in the colour/ink pass, but don't cast flickering subpixel shadows.
  for (const m of view.meshes)
    if (m.material === glow || /:(ray-|rib-|eye-|crown-|soul-)/.test(m.name)) m.castShadow = false;
  return view;
}
