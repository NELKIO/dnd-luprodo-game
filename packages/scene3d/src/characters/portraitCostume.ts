import * as THREE from 'three';
import type { MaterialFactory } from '../materials/palette';
import { Sculpt, TAU } from '../sculpt';
import type { CharacterAppearance3D } from './appearance3d';
import { blackCrown, courtPlate, eclipseHalo, highCollar, inquisitorHat, sallet } from './courtCostume';
import { findNode } from './equipmentVisuals';

// Measurements are local to KayKit's bones: eyes at y=.36, belt at y=-.4.
const gold = '#ffcb57',
  silver = '#e1efff';
export function star(s: Sculpt, x: number, y: number, z: number, r: number, color: string, rays = 5) {
  const outline: [number, number][] = [];
  for (let i = 0; i < rays * 2; i++) {
    const a = (i * Math.PI) / rays,
      d = i % 2 ? r * 0.44 : r;
    outline.push([x + d * Math.sin(a), y + d * Math.cos(a)]);
  }
  s.relief(color, outline, z, 0.036, 0.006);
}

export function helm(s: Sculpt, heavy: boolean, band = '#302938') {
  // Open mail curtain: a scalloped edge below the temples and a clear face aperture.
  for (let i = 0; i < 4; i++) {
    const y = 0.07 + i * 0.145,
      radius = 0.55 + 0.026 * Math.cos(i * 1.6);
    s.add(
      i % 2 ? '#313344' : '#414555',
      new THREE.CylinderGeometry(radius - 0.03, radius, 0.2, 20, 1, true, 0.77, TAU - 1.54),
      0,
      y,
      -0.01,
    );
    for (let j = 0; j < 13; j++) {
      const a = 0.8 + (j + (i % 2) * 0.3) * 0.38;
      s.gem('#7a8292', radius * Math.sin(a), y - 0.055, radius * Math.cos(a) - 0.01, 0.029, 0.035, 0.029);
    }
  }
  const steel = heavy ? '#353540' : '#8494a9',
    edge = heavy ? '#b57b51' : silver;
  s.add(steel, new THREE.SphereGeometry(0.555, 20, 9, 0, TAU, 0, Math.PI / 2).scale(1, 0.77, 1), 0, 0.57, -0.02);
  s.drum(band, 0, 0.62, -0.02, 0.562, 0.554, 0.1, 20);
  for (let i = 0; i < 14; i++) {
    const a = (i * TAU) / 14;
    s.gem(edge, 0.561 * Math.sin(a), 0.626, 0.561 * Math.cos(a) - 0.02, 0.032, 0.032, 0.032);
  }
  if (heavy) {
    s.drum('#22212c', 0, 0.185, 0, 0.47, 0.55, 0.21, 16);
    s.box(steel, 0, 0.38, 0.545, 0.095, 0.46, 0.064, 0.08);
    for (let i = -2; i <= 2; i++) {
      s.box('#0f0d19', i * 0.084, 0.18, 0.526 - i * i * 0.008, 0.04, 0.15, 0.027, 0.28);
      s.rod(edge, [i * 0.19, 0.95 - i * i * 0.027, 0], [i * 0.255, 1.22 - i * i * 0.047, -0.1], 0.092, 0.002);
    }
  } else {
    // Rolled silver lip, dark underside and central comb catch the sunset from high angles.
    // Turn the front up to leave the eyes visible from the tactical camera.
    const brim = (color: string, bottom: number, top: number, y: number, height: number) => {
      const part = new THREE.CylinderGeometry(top, bottom, height, 24);
      const pos = part.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const z = Math.max(0, pos.getZ(i));
        pos.setY(i, pos.getY(i) + 0.23 * z * z);
      }
      part.computeVertexNormals();
      s.add(color, part, 0, y, -0.02);
    };
    brim('#39404e', 0.758, 0.55, 0.492, 0.105);
    brim(steel, 0.767, 0.556, 0.519, 0.121);
    brim(edge, 0.773, 0.771, 0.463, 0.026);
    s.add(
      '#b4c6de',
      new THREE.TorusGeometry(0.549, 0.035, 6, 20, Math.PI).rotateY(Math.PI / 2).scale(1, 0.78, 1),
      0,
      0.57,
      -0.02,
    );
  }
}

export function beard(s: Sculpt, color: string, length: number) {
  for (let i = -5; i <= 5; i++) {
    const u = i / 5,
      z = 0.43 - 0.26 * u * u;
    s.rod(
      i % 2 ? color : `#${new THREE.Color(color).multiplyScalar(0.68).getHexString()}`,
      [u * 0.4, 0.115 + 0.145 * u * u, z],
      [u * 0.33, 0.02 - length * (1 - 0.8 * u * u), z + 0.015],
      0.106,
      0.018,
      6,
    );
  }
  for (const k of [-1, 1]) s.rod(color, [0, 0.155, 0.48], [k * 0.27, 0.093, 0.432], 0.06, 0.016);
}

export function spectacles(h: Sculpt, color = '#765233') {
  for (const k of [-1, 1]) {
    h.add(color, new THREE.TorusGeometry(0.148, 0.017, 6, 28), k * 0.166, 0.376, 0.479);
    h.rod(color, [k * 0.312, 0.386, 0.48], [k * 0.454, 0.41, 0], 0.014);
  }
  h.box(gold, 0, 0.38, 0.487, 0.103, 0.027, 0.03);
}

export function eyePatch(h: Sculpt) {
  h.add('#191522', new THREE.TorusGeometry(0.497, 0.027, 6, 32).rotateX(Math.PI / 2).rotateZ(0.31), 0, 0.428, 0);
  h.rod('#201b24', [-0.194, 0.362, 0.391], [-0.208, 0.362, 0.502], 0.138, 0.112, 9);
  h.gem(gold, -0.228, 0.41, 0.517, 0.023, 0.026, 0.018);
}

function brigandine(s: Sculpt, a: CharacterAppearance3D) {
  for (let j = 0; j < 3; j++) {
    const y = 0.109 - j * 0.156;
    s.add(
      j === 1 ? '#643826' : a.outfitPrimary,
      new THREE.CylinderGeometry(0.38, 0.407, 0.17, 12).scale(1, 1, 1.04),
      0,
      y,
      0,
    );
    for (const k of [-1, 1])
      for (const x of [0.09, 0.268]) s.gem(a.accentColor, k * x, y - 0.015, 0.416 - 1.6 * x * x, 0.035, 0.036, 0.034);
  }
  s.box('#432426', 0, -0.325, 0.355, 0.55, 0.095, 0.059);
  s.box(a.accentColor, 0, -0.325, 0.393, 0.135, 0.1, 0.028);
}

function quiver(c: Sculpt, edge: string, fletching: string) {
  // Opposite the stowed bow, between the cape and bowstring.
  c.rod('#552b24', [-0.13, -0.56, -0.54], [0.432, 0.24, -0.474], 0.108, 0.144, 10);
  c.rod(edge, [0.39, 0.18, -0.48], [0.436, 0.248, -0.474], 0.15, 0.151, 10);
  for (let i = -1; i <= 1; i++) {
    const x = 0.56 + i * 0.095,
      y = 0.52 - i * i * 0.06;
    c.rod('#d69b50', [0.4 + i * 0.05, 0.19, -0.48], [x, y, -0.48], 0.019);
    c.rod(fletching, [x - 0.045, y - 0.08, -0.48], [x + 0.052, y + 0.091, -0.48], 0.025, 0.057, 4);
  }
}

function sash(c: Sculpt, color: string, trim: string) {
  c.add(color, new THREE.CylinderGeometry(0.411, 0.4, 0.122, 16).rotateZ(-0.109), 0, -0.257, 0.013);
  c.gem(trim, 0.244, -0.274, 0.365, 0.079, 0.097, 0.06);
  for (const k of [-1, 1])
    c.rod(color, [0.248, -0.29, 0.33], [0.28 + k * 0.113, -0.64 + k * 0.071, 0.318], 0.073, 0.046, 4);
}

function gorget(c: Sculpt, color: string, edge: string) {
  for (const k of [-1, 1]) {
    c.rod(color, [k * 0.452, 0.212, 0.104], [0, 0.028, 0.369], 0.139, 0.077);
    c.rod(edge, [k * 0.453, 0.209, 0.244], [0, 0.024, 0.446], 0.021);
  }
}

// Forest Wolf uses centimetres and local +X along the neck, -Y towards the nape.
function ruff(c: Sculpt, dire: boolean) {
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.247,
      y = -Math.cos(angle),
      z = Math.sin(angle);
    const reach = (dire ? 32 : 27) - (i % 2 === 0 ? 0 : 4);
    c.rod(
      dire ? (i % 2 ? '#566381' : '#8c9bbb') : i % 2 ? '#87705e' : '#c6af8f',
      [7, y * 14, z * 11],
      [-12 - Math.abs(i), y * reach, z * reach * 0.68],
      6.1,
      0.3,
      5,
    );
  }
}

/** Each independently moving piece is one vertex-coloured draw; the material belongs to the scene. */
export function dressPortrait(
  key: string,
  model: THREE.Object3D,
  a: CharacterAppearance3D | undefined,
  mats: MaterialFactory,
  owned: THREE.BufferGeometry[],
) {
  const mount = (parent: THREE.Object3D, s: Sculpt, name: string, glow?: string) => {
    const geo = s.geometry();
    owned.push(geo);
    const mesh = new THREE.Mesh(
      geo,
      mats.get({
        kind: 'character',
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: 0.62,
        ...(glow ? { emissive: glow, emissiveIntensity: 1.25 } : {}),
      }),
    );
    mesh.name = `portrait:${name}`;
    mesh.castShadow = !glow;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  const h = new Sculpt(),
    c = new Sculpt();
  if (key === 'wolf' || key === 'dire-wolf') {
    const neck = findNode(model, 'cou');
    if (!neck) return;
    ruff(c, key === 'dire-wolf');
    mount(neck, c, key === 'wolf' ? 'tawny-ruff' : 'frost-mane');
    return;
  }
  const head = findNode(model, 'head'),
    chest = findNode(model, 'chest');
  if (!head || !chest) return;
  if (key === 'skeleton-archer') {
    quiver(c, '#7594af', '#9fe8ff');
    mount(chest, c, 'grave-quiver');
    return;
  }
  if (key === 'skeleton' || key === 'skeleton:b') {
    const warrior = key === 'skeleton';
    if (warrior) {
      for (let i = -2; i <= 2; i++)
        h.rod(
          i % 2 ? '#a93731' : '#ea7334',
          [0, 0.97, 0.14 * i],
          [0.05, 1.31 - i * i * 0.044, 0.21 * i - 0.119],
          0.102,
          0.032,
        );
      mount(head, h, 'rust-crest');
    } else {
      h.rod('#5d5354', [-0.23, 0.82, 0.185], [0.034, 0.605, 0.414], 0.029, 0.014);
      h.rod('#5d5354', [0.034, 0.605, 0.414], [-0.046, 0.534, 0.443], 0.018, 0.009);
      mount(head, h, 'cracked-skull');
    }
    gorget(c, warrior ? '#8b2332' : '#157275', '#b69063');
    mount(chest, c, 'burial-shroud');
    return;
  }
  if (!a) return;
  switch (key) {
    case 'royal-guard':
      sallet(h);
      mount(head, h, 'crested-sallet');
      courtPlate(c, false);
      star(c, 0, -0.014, 0.467, 0.156, gold, 8);
      c.gem('#fff7d3', 0, -0.01, 0.49, 0.063, 0.079, 0.024);
      mount(chest, c, 'star-surcoat');
      return;
    case 'iron-king':
      beard(h, a.hairColor, 0.24);
      blackCrown(h);
      mount(head, h, 'usurper-crown');
      courtPlate(c, true);
      star(c, 0, -0.088, 0.461, 0.134, gold, 4);
      c.gem('#ec1b38', 0, -0.095, 0.489, 0.059, 0.086, 0.045);
      mount(chest, c, 'ermine-plate');
      return;
    case 'dark-archmage':
      eclipseHalo(h);
      mount(head, h, 'eclipse-circlet', '#ba6b18');
      highCollar(c, a.outfitSecondary, gold, true);
      gorget(c, '#562990', gold);
      for (const k of [-1, 1]) {
        c.rod('#653bb5', [k * 0.25, 0.18, 0.303], [k * 0.11, -0.8, 0.419], 0.078, 0.045, 4);
        for (let i = 0; i < 4; i++)
          c.gem(
            i % 2 ? '#d59aff' : gold,
            k * (0.208 - i * 0.027),
            -0.186 - i * 0.178,
            0.426 + i * 0.019,
            0.048,
            0.074,
            0.021,
          );
      }
      star(c, 0, 0.028, 0.464, 0.138, '#c485ff', 4);
      mount(chest, c, 'eclipse-collar');
      return;
    case 'spellbreaker-knight':
      inquisitorHat(h);
      mount(head, h, 'inquisitor-visor');
      highCollar(c, a.cloakColor, '#ec4744', false);
      gorget(c, a.outfitPrimary, silver);
      for (const k of [-1, 1]) {
        c.box(a.outfitPrimary, k * 0.232, -0.43, 0.24, 0.248, 0.74, 0.113, -0.095, k * 0.135);
        c.rod(a.cloakColor, [k * 0.068, -0.09, 0.375], [k * 0.177, -0.8, 0.338], 0.051);
      }
      c.rod('#86132b', [0.488, 0.126, 0.145], [0.488, 0.126, 0.307], 0.172, 0.155, 12);
      c.add(gold, new THREE.TorusGeometry(0.132, 0.019, 5, 16), 0.488, 0.126, 0.32);
      star(c, 0.488, 0.126, 0.333, 0.104, gold, 4);
      mount(chest, c, 'inquisition-seal');
      return;
    case 'bandit-captain':
      beard(h, a.hairColor, 0.074);
      h.add(gold, new THREE.TorusGeometry(0.064, 0.019, 6, 12), 0.515, 0.059, 0.082);
      mount(head, h, 'outlaw-hoop');
      gorget(c, a.outfitPrimary, a.accentColor);
      sash(c, '#d2203b', gold);
      for (const k of [-1, 1]) {
        c.add('#ad6b32', new THREE.SphereGeometry(0.235, 12, 6, 0, TAU, 0, 1.7), k * 0.453, 0.148, 0);
        c.add(gold, new THREE.TorusGeometry(0.23, 0.021, 5, 16).rotateX(Math.PI / 2), k * 0.453, 0.143, 0);
        c.box(a.outfitPrimary, k * 0.261, -0.47, -0.169, 0.232, 0.501, 0.184, 0.1, k * 0.31);
      }
      mount(chest, c, 'brass-command');
      return;
    case 'scout':
      brigandine(c, a);
      gorget(c, a.cloakColor, '#9bba58');
      quiver(c, a.accentColor, '#f3d09a');
      mount(chest, c, 'woodland-quiver');
      for (const k of [-1, 1]) h.rod('#a7b869', [k * 0.43, 0.601, 0.416], [k * 0.24, 0.886, 0.56], 0.024);
      mount(head, h, 'leaf-hood');
      return;
    case 'goblin':
    case 'goblin-archer':
      for (const k of [-1, 1]) {
        h.rod(a.skinTone, [k * 0.414, 0.234, 0.098], [k * 0.99, 0.601, -0.18], 0.19, 0.009, 5);
        h.rod('#d4be71', [k * 0.596, 0.308, 0.173], [k * 0.94, 0.556, -0.119], 0.078, 0.002, 4);
        h.rod('#ffeccc', [k * 0.162, 0.049, 0.46], [k * 0.189, 0.214, 0.522], 0.055, 0.002);
      }
      h.add(gold, new THREE.TorusGeometry(0.09, 0.025, 5, 12), -0.658, 0.214, 0.115);
      mount(head, h, 'goblin-tusks');
      if (key === 'goblin-archer') quiver(c, '#d4ab60', '#ff7437');
      else sash(c, '#ea5724', gold);
      mount(chest, c, 'raider-kit');
      return;
    case 'assassin':
      h.drum('#302239', 0, 0.106, 0.018, 0.451, 0.55, 0.229, 14);
      for (const k of [-1, 1]) h.rod('#ef3047', [k * 0.435, 0.552, 0.357], [0, 0.76, 0.575], 0.039, 0.019);
      mount(head, h, 'night-veil');
      gorget(c, '#c51842', silver);
      c.rod('#d5163d', [-0.4, 0.18, 0], [-0.69, -0.09, -0.631], 0.133, 0.027, 4);
      mount(chest, c, 'silk-scarf');
      return;
    case 'battle-mage':
      highCollar(c, a.cloakColor, gold, false);
      gorget(c, a.cloakColor, gold);
      star(c, 0, 0, 0.454, 0.115, gold, 6);
      mount(chest, c, 'battlemage-order');
      h.add(gold, new THREE.TorusGeometry(0.543, 0.035, 5, 24).rotateX(1.76), 0, 0.626, -0.04);
      h.gem('#ff4534', 0, 0.545, 0.526, 0.08, 0.117, 0.058);
      mount(head, h, 'fire-diadem');
      return;
    case 'kairen-irsan':
    case 'ilvera-tess':
    case 'tamir-vale':
    case 'pim-okar':
    case 'siren-infinite':
    case 'amy-crimson':
    case 'eugene-reincarnated':
    case 'sienna-archmage': {
      // The academy braid is shared, but each cadet wears a different field insignia.
      gorget(c, a.cloakColor, a.accentColor);
      if (key === 'kairen-irsan') {
        for (let i = 0; i < 3; i++)
          c.rod(gold, [-0.33, 0.18, 0.26], [-0.696 + 0.041 * i, 0.326 - i * 0.087, 0.135], 0.058, 0.011);
      } else if (key === 'ilvera-tess') {
        sash(c, '#df5034', gold);
        quiver(c, gold, '#e95233');
      } else if (key === 'tamir-vale') {
        c.add(gold, new THREE.TorusGeometry(0.157, 0.026, 5, 18), 0, -0.084, 0.421);
        star(c, 0, -0.084, 0.45, 0.121, '#97eeff', 4);
      } else if (key === 'pim-okar') {
        spectacles(h);
        mount(head, h, 'reading-glasses');
      } else if (key === 'siren-infinite') {
        for (const k of [-1, 1])
          c.add(
            gold,
            new THREE.TorusGeometry(0.115, 0.026, 5, 16).scale(1, 0.645, 1).rotateZ(k * 0.3),
            k * 0.106,
            -0.051,
            0.446,
          );
      } else if (key === 'amy-crimson') {
        for (let i = 0; i < 5; i++)
          h.gem(
            '#ff394e',
            0.46 + 0.086 * Math.sin((i * TAU) / 5),
            0.683 + 0.086 * Math.cos((i * TAU) / 5),
            0.324,
            0.078,
            0.075,
            0.067,
          );
        h.gem(gold, 0.46, 0.683, 0.393, 0.059, 0.061, 0.035);
        mount(head, h, 'crimson-rose');
      } else if (key === 'eugene-reincarnated') {
        for (let i = 0; i < 3; i++)
          c.rod(silver, [0.36, 0.27 - i * 0.049, 0.151], [0.73 - i * 0.06, 0.435 - i * 0.119, -0.123], 0.097, 0.012, 4);
      } else {
        highCollar(c, '#572b84', a.accentColor, true);
        star(c, 0, -0.04, 0.443, 0.13, '#e18dff', 8);
      }
      mount(chest, c, `academy-${key}`);
      return;
    }
    case 'caravan-guard':
    case 'bandit-bruiser': {
      const heavy = key === 'bandit-bruiser';
      helm(h, heavy);
      mount(head, h, heavy ? 'iron-crown' : 'kettle-coif');
      if (!heavy) {
        brigandine(c, a);
        c.relief(
          a.cloakColor,
          [
            [-0.145, -0.35],
            [0.145, -0.35],
            [0.12, -0.64],
            [0, -0.73],
            [-0.12, -0.64],
          ],
          0.342,
          0.036,
        );
        c.gem(a.accentColor, 0, -0.56, 0.369, 0.064, 0.103, 0.021);
      }
      for (const k of [-1, 1]) {
        c.add(
          heavy ? '#464858' : '#48566a',
          new THREE.SphereGeometry(0.238, 12, 6, 0, TAU, 0, 1.72).scale(1.13, 0.9, 1),
          k * 0.445,
          0.152,
          0,
        );
        c.add(
          heavy ? '#995c47' : '#abbacb',
          new THREE.TorusGeometry(0.235, 0.023, 5, 16).rotateX(Math.PI / 2).scale(1.13, 1, 1),
          k * 0.445,
          0.145,
          0,
        );
        if (heavy) c.rod('#bcc3ce', [k * 0.56, 0.31, 0], [k * 0.71, 0.55, 0], 0.09, 0);
      }
      mount(chest, c, heavy ? 'spiked-plate' : 'road-guard');
      return;
    }
    case 'caravan-driver':
      beard(h, a.hairColor, 0.26);
      h.add('#854532', new THREE.SphereGeometry(1, 16, 10).scale(0.58, 0.39, 0.58).rotateZ(-0.15), 0.06, 0.705, -0.065);
      h.drum('#bf9066', 0, 0.565, -0.02, 0.592, 0.575, 0.16, 18);
      for (let i = 0; i < 20; i++)
        h.gem(
          i % 2 ? '#dca878' : '#a47556',
          0.58 * Math.sin((i * TAU) / 20),
          0.56,
          0.58 * Math.cos((i * TAU) / 20) - 0.02,
          0.09,
          0.105,
          0.09,
        );
      mount(head, h, 'fur-cap');
      brigandine(c, a);
      mount(chest, c, 'travel-vest');
      return;
    case 'caravan-captain':
      beard(h, a.hairColor, 0.17);
      mount(head, h, 'veteran');
      brigandine(c, a);
      for (let i = 0; i <= 16; i++) {
        const t = 0.45 + (i * (TAU - 0.9)) / 16;
        c.gem(
          i % 2 ? '#d3a075' : '#ae7552',
          0.42 * Math.sin(t),
          0.235 - 0.085 * Math.cos(t),
          0.36 * Math.cos(t),
          0.16,
          0.18 + (i % 3) * 0.037,
          0.158,
        );
      }
      c.add('#94a4b9', new THREE.SphereGeometry(0.262, 12, 8, 0, TAU, 0, 1.9), 0.48, 0.132, 0);
      for (const x of [0.46, 0.53]) c.rod('#4d5366', [x, 0.28, 0.222], [x - 0.076, 0.104, 0.27], 0.018, 0.004);
      mount(chest, c, 'wolf-fur');
      return;
    case 'caravan-mage':
      for (const k of [-1, 1]) {
        c.rod('#961e37', [k * 0.52, 0.2, 0], [k * 0.17, 0.107, 0.335], 0.159, 0.098);
        c.gem(gold, k * 0.22, 0.133, 0.419, 0.073, 0.087, 0.043);
        c.rod(gold, [k * 0.22, 0.133, 0.419], [0, 0.026, 0.429], 0.019);
      }
      mount(chest, c, 'blood-mantle');
      h.gem('#ffb438', 0, 0.008, 0.439, 0.061, 0.097, 0.046);
      mount(chest, h, 'ember', '#ff8516');
      return;
    case 'rival-captain':
      c.gem('#223e84', 0.46, 0.179, 0.226, 0.183, 0.195, 0.058);
      star(c, 0.46, 0.18, 0.285, 0.152, silver, 8);
      for (let i = 0; i < 3; i++)
        c.rod(silver, [0.51, 0.256, -i * 0.057], [0.72 - i * 0.048, 0.383 + i * 0.068, -i * 0.104], 0.064, 0.006);
      mount(chest, c, 'north-star');
      return;
    case 'rival-mage':
      star(h, 0.419, 0.647, 0.403, 0.132, gold);
      mount(head, h, 'star-pin');
      for (let i = -2; i <= 2; i++)
        star(c, 0.164 * i, -0.71 + (i % 2) * 0.106, 0.394 - 0.019 * i * i, i ? 0.048 : 0.078, gold);
      for (const k of [-1, 1]) c.rod(gold, [k * 0.32, 0.172, 0.285], [0, -0.064, 0.418], 0.028);
      for (let i = -1; i <= 1; i++)
        star(c, i * 0.14, -0.43 + 0.12 * Math.abs(i), -0.58 + 0.04 * Math.abs(i), i ? 0.048 : 0.096, gold, 4);
      mount(chest, c, 'constellation');
      return;
    case 'rival-archer':
      quiver(c, gold, '#55dfb4');
      brigandine(c, a);
      c.add(a.cloakColor, new THREE.TorusGeometry(0.405, 0.111, 7, 18).rotateX(1.42), 0, 0.179, -0.03);
      c.gem('#164238', 0, -0.034, -0.42, 0.36, 0.42, 0.196);
      star(c, 0, 0.135, 0.482, 0.094, gold);
      mount(chest, c, 'ranger-cowl');
      return;
    case 'rival-cleric':
      star(c, 0, 0.03, 0.407, 0.193, '#df8a1e', 12);
      c.rod(gold, [0, 0.03, 0.418], [0, 0.03, 0.457], 0.104, 0.08, 14);
      c.gem('#fffada', 0, 0.03, 0.46, 0.057, 0.074, 0.024);
      mount(chest, c, 'sunburst');
      return;
    case 'horven-dol':
      beard(h, a.hairColor, 0.22);
      eyePatch(h);
      mount(head, h, 'eyepatch');
      break;
    case 'corvin-gast':
      sash(c, '#ab1938', gold);
      break;
    case 'lissa-magpie':
      for (let i = 0; i < 3; i++)
        h.rod(
          i % 2 ? '#72c6cd' : silver,
          [-0.47, 0.39, 0.21],
          [-0.73 + i * 0.096, 0.82 + i * 0.089, -0.21],
          0.073,
          0.006,
        );
      quiver(c, silver, '#81f1fc');
      mount(chest, c, 'magpie-quiver');
      mount(head, h, 'magpie');
      return;
    case 'bandit':
      h.drum('#782336', 0, 0.116, 0, 0.474, 0.562, 0.221, 14);
      gorget(c, '#952b43', '#df974a');
      mount(chest, c, 'road-scarf');
      mount(head, h, 'mask');
      return;
    case 'bandit:b':
      h.add('#982b39', new THREE.CylinderGeometry(0.578, 0.56, 0.123, 18).rotateZ(-0.1), 0, 0.572, -0.02);
      h.rod('#982b39', [0.49, 0.55, -0.21], [0.676, 0.234, -0.52], 0.088, 0.024);
      sash(c, '#b33041', '#ffb749');
      mount(chest, c, 'road-sash');
      mount(head, h, 'headband');
      return;
    default:
      return;
  }
  for (const k of [-1, 1]) {
    c.rod(a.outfitPrimary, [k * 0.28, 0.25, 0.236], [0, -0.22, 0.331], 0.121, 0.061);
    c.rod(a.accentColor, [k * 0.29, 0.25, 0.344], [0, -0.22, 0.394], 0.019);
    for (let i = 0; i < 3; i++) c.gem(a.accentColor, k * 0.155, -0.026 - i * 0.118, 0.382, 0.034, 0.033, 0.027);
  }
  mount(chest, c, 'academy-frock');
}
