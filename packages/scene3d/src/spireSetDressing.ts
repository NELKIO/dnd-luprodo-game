/** Tower scenery. The stage origin is the centre of the board; +Z on a bay
 * faces inwards. Tall silhouettes sit beyond the orbit corridor, the nearer
 * tier hangs below the playing surface. Nothing here participates in picking. */
import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import type { Backdrop } from './backdrop';
import { rngFrom, type SpireBiome } from './kitMapping';
import type { MaterialFactory } from './materials/palette';
import { type Point, Sculpt, TAU } from './sculpt';

const brass = '#db9a51',
  basalt = '#52485f',
  gold = '#ffcc75',
  ink = '#251f36';
const grades = {
  // key, rim, ambient, reflected, mist/horizon
  spireVault: ['#ffdaab', '#8597ca', '#b69eb1', '#60404a', '#432c42'],
  spireCatwalks: ['#bddbff', '#ffbc77', '#8ba6c8', '#393458', '#2b385b'],
  spireCrucible: ['#ffcb94', '#75e6c6', '#d2a097', '#744539', '#643b41'],
  spirePrism: ['#b2f3ff', '#c486ff', '#9dadec', '#594787', '#393562'],
  spirePinnacle: ['#ffe1ac', '#d77ab1', '#9da2d6', '#673957', '#c96259'],
} as const;

/** Reuse the scene's key, fill and hemisphere, including its single shadow map. */
function lightStage(root: THREE.Object3D, biome: SpireBiome) {
  const [key, rim, ambient, reflected, horizon] = grades[biome];
  let first = true;
  for (const light of root.getObjectByName('lights')?.children ?? []) {
    if (light instanceof THREE.HemisphereLight) {
      light.color.set(ambient);
      light.groundColor.set(reflected);
      light.intensity = 1.24;
    } else if (light instanceof THREE.DirectionalLight) {
      light.color.set(first ? key : rim);
      light.intensity = first ? 2.85 : biome === 'spirePrism' ? 0.96 : 0.62;
      if (light.castShadow) {
        light.shadow.radius = 1;
        light.shadow.bias = -0.0005;
        light.shadow.normalBias = 0.04;
      }
      first = false;
    }
  }
  const sky = root.getObjectByName('sky');
  if (sky instanceof THREE.Mesh && sky.material instanceof THREE.ShaderMaterial) {
    const u = sky.material.uniforms;
    u.sunDir?.value.set(0, 0, 0);
    u.top?.value.set('#100e27');
    u.mid?.value.set(biome === 'spirePinnacle' ? '#442353' : reflected);
    u.horizon?.value.set(horizon);
  }
  if (root.parent instanceof THREE.Scene) root.parent.fog?.color.set(horizon);
}

interface Stage {
  stone: Sculpt;
  light: Sculpt;
  air: Sculpt;
  moving: Sculpt;
  radius: number;
  random(): number;
}

function polar(a: number, r: number, y: number): Point {
  return [r * Math.sin(a), y, r * Math.cos(a)];
}

// A single inward-facing wall, not intersecting corner panels. Bake the
// height falloff so the well still has depth when camera fog is disabled.
function well(s: Stage, r: number, bottom: string, top: string) {
  const shell = new THREE.CylinderGeometry(r, r, 44, 48, 1, true, 0, -TAU).translate(0, -11, 0);
  const pos = shell.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const high = new THREE.Color(top),
    low = new THREE.Color(bottom);
  for (let i = 0; i < pos.count; i++) {
    const c = pos.getY(i) > 0 ? high : low;
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  shell.setAttribute('color', colors);
  shell.computeVertexNormals();
  s.light.append(shell);
  const sea = new THREE.CircleGeometry(r + 1, 48).rotateX(-Math.PI / 2);
  const rim = low.clone().lerp(high, 0.22);
  const sky = new THREE.BufferAttribute(new Float32Array(sea.getAttribute('position').count * 3), 3);
  for (let i = 0; i < sky.count; i++) {
    const c = i ? rim : low;
    sky.setXYZ(i, c.r, c.g, c.b);
  }
  sea.setAttribute('color', sky);
  s.light.append(sea.translate(0, -32.8, 0));
}

/** Twin lancets and keystones. Repeat a baked bay instead of rebuilding every rib. */
function arcade(s: Stage, copper: boolean) {
  const r = s.radius + 14;
  well(s, r + 4, copper ? '#311928' : '#151424', copper ? '#56303a' : '#32263a');
  const count = Math.max(12, Math.round((TAU * r) / 9));
  const half = r * Math.tan(Math.PI / count);
  const frame = new Sculpt(),
    fire = new Sculpt();
  frame.drum(basalt, -half, -9, 0, 1.03, 0.66, 22);
  for (const y of [-7, -1.7, 1.85]) {
    frame.drum('#897082', -half, y, 0, 0.94, 0.94, 0.56);
    frame.drum(brass, -half, y, 0, 1.02, 1.02, 0.18);
  }
  for (const k of [-1, 1]) {
    for (const inset of [0, 0.68]) {
      const point = (t: number): Point => [k * (half - inset) * (1 - t * t), 2 + t * (5.4 - inset), -inset];
      const radius = inset ? 0.12 : 0.44;
      for (let i = 0; i < 5; i++)
        frame.rod(inset ? brass : '#887387', point(i / 5), point((i + 1) / 5), radius, radius, 5);
    }
    frame.box('#413749', k * (half - 0.7), -5, -0.75, 0.65, 14, 1.3);
  }
  frame.gem(brass, 0, 7.3, 0, 0.57, 1, 0.7);
  if (copper) {
    // Goose-neck still, return pipe and high reagent rack.
    frame.drum('#82402b', 0, -4.7, 1, 2.12, 2.32, 6, 12);
    frame.drum('#945135', 0, -0.9, 1, 2.32, 0.42, 1.6, 12);
    for (let j = 0; j < 12; j++) {
      const a = (j * TAU) / 12;
      frame.gem(gold, 2.41 * Math.sin(a), -1.86, 1 + 2.41 * Math.cos(a), 0.13, 0.13, 0.13);
    }
    for (const y of [-6.9, -4.6, -1.86]) frame.drum(brass, 0, y, 1, 2.42, 2.42, 0.24, 12);
    frame.drum(brass, 0, 0.59, 1, 0.43, 0.43, 1.5);
    frame.add('#c87947', new THREE.TorusGeometry(1.48, 0.38, 6, 12, Math.PI), 1.48, 1.34, 1);
    frame.drum('#b96639', 2.96, -4.7, 1, 0.36, 0.36, 12.08);
    frame.box(brass, 0, 3.34, -0.19, 5.9, 0.25, 1.4);
    for (let i = -2; i <= 2; i++) {
      const tint = i % 2 ? '#65deb4' : '#ffae4f';
      fire.drum(tint, i, 3.91, 0, 0.43, 0.16, 0.89);
      frame.drum('#91acaa', i, 4.53, 0, 0.14, 0.14, 0.35);
    }
    fire.box('#8effb4', 0, -3.25, 3.3, 0.39, 1.89, 0.17);
  } else {
    frame.box(ink, 0, -2, -2, 4, 12, 1.6);
    for (const k of [-1, 1]) fire.box('#d9783d', k * 1.42, -1.85, -1.1, 0.16, 10.1, 0.25);
    frame.box('#765769', 0, -1.16, -0.65, 1.66, 0.43, 2.52);
    frame.drum('#975331', 0, -0.43, 0, 0.36, 0.93, 1);
    frame.drum(brass, 0, 0.06, 0, 1, 1, 0.19);
    for (let i = -1; i <= 1; i++)
      fire.rod(i ? '#ff7836' : '#ffdc85', [0.41 * i, 0.14, 0], [0.62 * i + 0.16, i ? 1.1 : 2.05, 0.2 * i], 0.4, 0, 5);
    for (const k of [-1, 1]) frame.rod(brass, [0, -1.1, 0], [k * 1.4, -4, -1.45], 0.22);
  }
  const bay = frame.geometry().translate(0, 0, -r),
    lamp = fire.geometry().translate(0, 0, -r);
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count;
    s.stone.append(bay.clone().rotateY(a));
    s.light.append(lamp.clone().rotateY(a));
    if (!copper && i % 3 === 0) {
      for (const x of [0, 1.55])
        s.air.add(
          '#ffbb5c',
          new THREE.PlaneGeometry(x ? 0.57 : 1.88, 21, 4, 4).rotateX(-0.74).translate(x, -2, 8).rotateY(a),
          ...polar(a, -r, 0),
        );
    }
  }
  bay.dispose();
  lamp.dispose();
  if (copper) {
    for (const y of [-8, -9.3])
      s.stone.add('#ba6841', new THREE.TorusGeometry(r - 3, 0.46, 6, 64).rotateX(Math.PI / 2), 0, y);
    for (let i = 0; i < 32; i++) {
      const a = (i * TAU) / 32;
      s.air.add(
        '#ffac75',
        new THREE.PlaneGeometry(10, 4, 6, 4).rotateX(-1.04).rotateY(a),
        ...polar(a, s.radius + s.random() * 7, -5 + s.random() * 3),
      );
    }
  }
}

/** Inner tier, seen at the normal combat zoom where the outer wall is off
 * screen. All four wings have a clear lip: never put a prop above the board. */
function lowerTier(s: Stage, biome: SpireBiome, w: number, d: number) {
  const frame = new Sculpt(),
    lamp = new Sculpt();
  switch (biome) {
    case 'spireVault':
      frame.drum(basalt, 0, -6.4, 0, 1.23, 0.75, 10.4);
      frame.drum(brass, 0, -1.23, 0, 0.88, 0.88, 0.28);
      frame.drum(ink, 0, -0.91, 0, 0.69, 0.69, 0.36);
      for (const k of [-1, 1]) {
        frame.rod('#77657a', [0, -6, 0], [k * 1.62, -3.4, 0], 0.58, 0.4);
        frame.rod('#77657a', [k * 1.62, -3.4, 0], [k * 3, -2.72, 0], 0.4);
        lamp.gem('#fc8645', 0.26 * k, -0.57, 0, 0.19, 0.38, 0.19);
      }
      lamp.gem('#ffdb89', 0, -0.41, 0, 0.24, 0.39, 0.24);
      break;
    case 'spireCrucible':
      frame.drum('#733826', 0, -5.7, 0, 0.99, 0.99, 9.5, 12);
      for (const y of [-4.3, -1.14]) frame.drum('#ae733f', 0, y, 0, 1.12, 1.12, 0.27, 12);
      frame.drum('#533432', 0, -0.89, 0, 1.08, 0.94, 0.27, 12);
      lamp.drum('#348c77', 0, -0.75, 0, 0.72, 0.67, 0.06, 12);
      for (let j = 0; j < 6; j++) frame.gem(brass, ...polar((j * TAU) / 6, 0.85, -0.75), 0.09, 0.08, 0.09);
      for (const k of [-1, 1]) frame.box(ink, k * 0.26, -0.69, 0, 0.12, 0.14, 1.54);
      for (const k of [-1, 1]) frame.rod('#c56b3f', [0, -2.16, k * 0.4], [k * 3, -2.16, k * 0.4], 0.24);
      break;
    case 'spireCatwalks':
      frame.drum(brass, 0, -1.02, 0, 0.39, 0.06, 0.52, 5);
      frame.drum(brass, 0, -2.51, 0, 0.06, 0.39, 0.52, 5);
      lamp.gem('#75e7e1', 0, -1.76, 0, 0.42, 0.76, 0.42);
      frame.drum('#786281', 0, -7, 0, 0.075, 0.075, 8.6, 5);
      break;
    case 'spirePrism':
      frame.gem('#9d6ad2', 0, -4.6, 0, 1.44, 4.18, 1.44);
      lamp.gem('#59cada', 0.94, -3.18, 0.29, 0.51, 1.71, 0.51);
      frame.drum('#895074', 0, -2.58, 0, 0.94, 0.74, 0.44, 4);
      frame.drum(brass, 0, -2.35, 0, 0.78, 0.73, 0.12, 4);
      break;
    case 'spirePinnacle':
      frame.drum('#574362', 0, -5.8, 0, 0, 1.14, 6, 5);
      frame.drum(brass, 0, -2.66, 0, 1.17, 1.17, 0.28, 5);
      frame.drum('#7e5362', 0, -2.41, 0, 1.09, 0.62, 0.29, 5);
      lamp.gem('#ffce72', 0, -1.69, 0, 0.37, 0.69, 0.37);
      for (let j = 0; j < 5; j++)
        frame.rod(brass, polar((j * TAU) / 5, 0.74, -2.49), polar((j * TAU) / 5, 0.52, -1.37), 0.16, 0, 4);
      break;
  }
  const mass = frame.geometry(),
    rune = lamp.geometry();
  for (let side = 0; side < 4; side++) {
    const span = side % 2 ? d : w,
      distance = (side % 2 ? w : d) / 2 + 3.1;
    const n = Math.max(1, Math.round(span / 6));
    const angle = (side * Math.PI) / 2;
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * span;
      const y = biome === 'spireVault' || biome === 'spireCrucible' ? 0 : -s.random() * 2.8;
      const place = (g: THREE.BufferGeometry) =>
        g
          .clone()
          .scale(span / n / 6, 1, 1)
          .translate(x, y, -distance)
          .rotateY(angle);
      s.stone.append(place(mass));
      s.light.append(place(rune));
    }
  }
  mass.dispose();
  rune.dispose();
}

function galleries(s: Stage) {
  well(s, s.radius + 14, '#17162f', '#3b4463');
  // The helix curls under the board, visible through the gaps at steep zoom.
  const radiusAt = (y: number) => s.radius + 9 - THREE.MathUtils.clamp((-y - 2) / 17, 0, 1) * (s.radius * 0.69 + 7);
  for (let i = 0; i < 144; i++) {
    const a = (i * TAU) / 48,
      y = 2.5 - i * 0.214;
    const r = radiusAt(y);
    const w = (TAU * r) / 48;
    s.stone.add(i % 2 ? '#675a73' : '#544d68', new THREE.BoxGeometry(w * 1.1, 0.55, 3.8).rotateY(a), ...polar(a, r, y));
    s.stone.add(
      '#ac8e81',
      new THREE.BoxGeometry(0.16, 0.12, 3.79).translate(w * 0.49, 0, 0).rotateY(a),
      ...polar(a, r, y + 0.24),
    );
    for (const k of [-1, 1]) {
      const edge = r + k * 1.8;
      s.stone.rod(
        brass,
        polar(a, edge, y + 1.27),
        polar(a + TAU / 48, radiusAt(y - 0.214) + k * 1.8, y + 1.056),
        0.1,
        0.1,
        4,
      );
      s.stone.drum('#ad7446', ...polar(a, edge, y + 0.76), 0.1, 0.08, 1.11, 4);
    }
    if (i % 3 === 0) {
      s.stone.drum(brass, ...polar(a, r - 1.8, y + 1.4), 0.16, 0.37, 0.27, 5);
      s.light.gem('#ffc57a', ...polar(a, r - 1.8, y + 1.83), 0.29, 0.49, 0.29);
    }
  }
  const links = new Sculpt();
  for (let j = 0; j < 25; j++)
    links.add(
      '#a88669',
      new THREE.TorusGeometry(0.33, 0.095, 4, 6).scale(1, 1.72, 1).rotateY(((j % 2) * Math.PI) / 2),
      0,
      -j * 0.89,
    );
  const chain = links.geometry();
  for (let i = 0; i < 14; i++) {
    const a = (i * TAU) / 14;
    s.stone.append(
      chain
        .clone()
        .rotateY(a)
        .translate(...polar(a, i % 2 ? s.radius + 5 : s.radius * 0.5, i % 2 ? 2 : -1.2)),
    );
    const [x, y, z] = polar(a + 0.13, s.radius + 3, s.random() * 4 - 4.4);
    s.moving.gem(gold, x, y, z, 0.55, 1.03, 0.55);
    for (const k of [-1, 1]) s.moving.drum('#915039', x, y + k * 0.69, z, k > 0 ? 0.58 : 0, k > 0 ? 0 : 0.58, 0.62, 6);
  }
  chain.dispose();
  for (const y of [-12, -20, -27])
    s.air.add('#7188ba', new THREE.CircleGeometry(s.radius + 11, 40).rotateX(-Math.PI / 2), 0, y);
}

function orbit(s: Sculpt, r: number, tilt: number, crystal: boolean) {
  const ring = new Sculpt();
  ring.add(crystal ? '#66bed6' : brass, new THREE.TorusGeometry(r, 0.17, 6, 96));
  ring.add(crystal ? '#a284d4' : '#88523c', new THREE.TorusGeometry(r + 0.68, 0.09, 5, 96));
  for (let i = 0; i < 48; i++) {
    const a = (i * TAU) / 48;
    const at = (da: number, d: number): Point => [Math.cos(a + da) * d, Math.sin(a + da) * d, 0];
    if (i % 4) ring.rod(gold, at(0, r), at(0, r + 0.73), 0.082, 0.082, 4);
    else
      for (const k of [-1, 1]) {
        const p = at(0.024 * k, r + 0.22);
        ring.rod(crystal ? '#86eeff' : gold, at(0, r - 1.12), p, 0.12);
        ring.rod(crystal ? '#ddaaff' : gold, p, at(0, r + 1.53), 0.12);
      }
  }
  s.append(ring.geometry().rotateX(Math.PI / 2 + tilt));
}

function prisms(s: Stage) {
  well(s, s.radius + 16, '#151c40', '#453063');
  for (let i = 0; i < 24; i++) {
    const a = (TAU * i) / 24,
      h = 4 + s.random() * 4;
    const p = polar(a, s.radius + 8 + s.random() * 3, 3.2 - h * 1.52 - s.random() * 2);
    const shard = new THREE.OctahedronGeometry()
      .scale(2.6, h * 1.52, 2.1)
      .rotateZ(0.21)
      .rotateY(a);
    s.stone.add(i % 2 ? '#9782da' : '#64cadf', shard, ...p);
    for (const k of [-1, 1])
      s.light.gem(k > 0 ? '#ae81ed' : '#69deed', ...polar(a + k * 0.07, s.radius + 4, -h), 0.54, 2.3, 0.64);
  }
  orbit(s.moving, s.radius + 3, 0.13, true);
  orbit(s.moving, s.radius + 5, -0.16, true);
}

function pinnacle(s: Stage) {
  // The dusk band lives below the true horizon too, in view of a top-down camera.
  well(s, s.radius + 62, '#261b46', '#b94f55');
  for (let i = 0; i < 440; i++) {
    const a = s.random() * TAU,
      r = s.random() * (s.radius + 58);
    const p = polar(a, r, r < s.radius + 18 ? -9 - s.random() * 20 : -28 + s.random() * 49);
    const size = 0.05 + s.random() * 0.104;
    s.light.gem(i % 4 ? '#bcbafa' : '#ffda96', ...p, size, i % 11 ? size : size * 4, size);
    if (!(i % 11)) s.light.gem('#ffe0af', ...p, size * 3, size * 0.54, size * 3);
  }
  for (let i = 0; i < 52; i++) {
    const a = (TAU * i) / 52;
    const height = 2 + s.random() * 3;
    const pCloud = polar(a, s.radius + 8 + s.random() * 28, -18 - s.random() * 8);
    s.stone.add('#644e7c', new THREE.IcosahedronGeometry().scale(9, height, 6).rotateY(a), ...pCloud);
    s.stone.add(
      i % 2 ? '#b67582' : '#866f9e',
      new THREE.IcosahedronGeometry()
        .scale(6, height, 5)
        .translate(1.5, height * 0.52, 0)
        .rotateY(a),
      ...pCloud,
    );
    if (i % 3) continue;
    const p = polar(a, s.radius + 3 + s.random() * 8, -3 - s.random() * 6);
    s.stone.drum(basalt, ...p, 0, 1.8, 6, 5);
    s.light.drum(brass, p[0], p[1] + 3.07, p[2], 1.84, 1.84, 0.14, 5);
    s.stone.drum('#907b94', p[0], p[1] + 4.25, p[2], 1.68, 0.51, 2.22, 5);
  }
  orbit(s.moving, s.radius + 6, 0.22, false);
  orbit(s.moving, s.radius + 13, -0.32, false);
}

const themes = {
  spireVault: (s: Stage) => arcade(s, false),
  spireCatwalks: galleries,
  spireCrucible: (s: Stage) => arcade(s, true),
  spirePrism: prisms,
  spirePinnacle: pinnacle,
};

/** Soft edges on the merged sheets without a texture, custom shader or
 * per-frame vertex updates. The cylinder mist uses the same radial falloff. */
function softAir(s: Sculpt, biome: SpireBiome) {
  const g = s.geometry();
  const uv = g.getAttribute('uv'),
    color = g.getAttribute('color');
  const rgba = new THREE.BufferAttribute(new Float32Array(color.count * 4), 4);
  for (let i = 0; i < color.count; i++) {
    const x = uv.getX(i) * 2 - 1,
      y = uv.getY(i) * 2 - 1;
    const fade = biome === 'spireVault' ? (1 - x * x) * (1 - y * y) : Math.max(0, 1 - x * x - y * y);
    rgba.setXYZW(i, color.getX(i), color.getY(i), color.getZ(i), fade);
  }
  g.setAttribute('color', rgba);
  return g;
}

// Scene3D supplies the same per-scene factory to the set and atmosphere but
// only passes bounds to the latter. Never use a global current map or a RAF.
export const spireAtmospheres = new WeakMap<MaterialFactory, (t: number) => void>();

export function buildSpireBackdrop(map: CompiledMap, mats: MaterialFactory, biome: SpireBiome): Backdrop {
  const { w, d } = map.def.size;
  const s: Stage = {
    stone: new Sculpt(),
    light: new Sculpt(),
    air: new Sculpt(),
    moving: new Sculpt(),
    radius: Math.hypot(w, d) / 2,
    random: rngFrom(`${map.def.id}:spire`),
  };
  themes[biome](s);
  lowerTier(s, biome, w, d);
  const group = new THREE.Group();
  group.name = 'backdrop';
  group.position.set(w / 2, 0, d / 2);
  group.userData.biome = biome;
  const onAdded = () => {
    if (group.parent) lightStage(group.parent, biome);
  };
  group.addEventListener('added', onAdded);
  const mass = new THREE.Mesh(
    s.stone.geometry(),
    mats.get({ kind: 'backdrop', vertexColors: true, roughness: 1, key: 'spire.mass' }),
  );
  mass.name = `backdrop:${biome}`;
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const windows = new THREE.Mesh(s.light.geometry(), glow);
  windows.name = 'backdrop:windows';
  group.add(mass, windows);
  const mist =
    biome === 'spireVault' || biome === 'spireCrucible' || biome === 'spireCatwalks'
      ? new THREE.Mesh(
          softAir(s.air, biome),
          new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            opacity: biome === 'spireCatwalks' ? 0.15 : 0.13,
            side: THREE.DoubleSide,
          }),
        )
      : null;
  if (mist) {
    mist.name = `backdrop:${biome}:air`;
    mist.material.forceSinglePass = true;
    group.add(mist);
  }
  const moving = biome === 'spireVault' || biome === 'spireCrucible' ? null : new THREE.Mesh(s.moving.geometry(), glow);
  if (moving) {
    moving.name = `backdrop:${biome}:orbit`;
    group.add(moving);
  }
  function update(t: number) {
    if (mist && biome === 'spireCrucible') mist.position.y = Math.sin(t * 0.39) * 0.51;
    if (!moving) return;
    if (biome === 'spireCatwalks') moving.position.y = Math.sin(t * 0.91) * 0.32;
    else {
      moving.rotation.y = t * (biome === 'spirePrism' ? 0.057 : -0.033);
      moving.position.y = -4;
    }
  }
  update(0);
  spireAtmospheres.set(mats, update);
  let disposed = false;
  return {
    group,
    windows,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (spireAtmospheres.get(mats) === update) spireAtmospheres.delete(mats);
      group.removeEventListener('added', onAdded);
      group.removeFromParent();
      for (const mesh of group.children) if (mesh instanceof THREE.Mesh) mesh.geometry.dispose();
      glow.dispose();
      mist?.material.dispose();
      group.clear();
    },
  };
}
