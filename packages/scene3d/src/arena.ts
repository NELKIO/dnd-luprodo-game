import type { CompiledMap, MapBrush } from '@luprodo/rules';
import * as THREE from 'three';
import type { KitContext } from './buildMap';
import { rngFrom, type SpireBiome, spireBiome, stairCount } from './kitMapping';
import { type Point, Sculpt, TAU } from './sculpt';
import { spireInlay } from './surfaces';

const decalBias = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

const gold = '#f5cb70',
  ink = '#463659',
  marble = '#fff1d2';

/** Constellation of two interlocking triangles, compass rose and twelve inlaid glyphs. */
export function academySeal() {
  const s = new Sculpt();
  for (const r of [0.49, 1.39, 1.82]) s.add('#a2edff', new THREE.RingGeometry(r - 0.051, r, 64).rotateX(-Math.PI / 2));
  const at = (a: number, r: number): Point => [r * Math.cos(a), 0, r * Math.sin(a)];
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12;
    if (i % 2 === 0) s.rod('#78bdff', at(a, 1.32), at(a + TAU / 3, 1.32), 0.025);
    s.rod(gold, at(a - 0.063, 1.49), at(a, 1.735), 0.036);
    s.rod(gold, at(a, 1.735), at(a + 0.063, i % 2 ? 1.58 : 1.49), 0.036);
    if (i % 3 === 0) s.rod('#fff9dc', [0, 0, 0], at(a, 0.87), 0.151, 0, 4);
  }
  return s.geometry().scale(1, 0.01, 1);
}

function academy(root: THREE.Group, kc: KitContext, brushes: MapBrush[]) {
  const dais = brushes.find((b) => b.id === 'dais_core');
  if (!dais) return;
  const seal = new THREE.Mesh(
    academySeal(),
    kc.mats.get({ kind: 'vfx', vertexColors: true, emissive: '#4383d7', emissiveIntensity: 1.2 }),
  );
  Object.assign(seal.material, decalBias);
  seal.name = 'academy:seal';
  seal.position.set((dais.min.x + dais.max.x) / 2, dais.max.y + 0.008, (dais.min.z + dais.max.z) / 2);
  kc.onMesh?.('vfx', seal);
  root.add(seal);
  const arch = new Sculpt(),
    glass = new Sculpt(),
    shafts = new Sculpt();
  for (const wall of brushes) {
    if (wall.id !== 'wall_w' && wall.id !== 'wall_e') continue;
    const k = wall.id === 'wall_w' ? 1 : -1;
    const x = k === 1 ? wall.max.x : wall.min.x;
    const y = wall.max.y - 1.42;
    for (let i = 0; i < 6; i++) {
      const z = wall.min.z + ((i + 0.5) * (wall.max.z - wall.min.z)) / 6;
      for (const side of [-1, 1]) {
        const p = z + side * 1.024;
        arch.box(marble, x - k * 0.066, y / 2, p, 0.22, y, 0.307);
        arch.box(gold, x - k * 0.039, y, p, 0.253, 0.194, 0.431);
        arch.box(ink, x - k * 0.06, 1.741, p, 0.235, 0.207, 0.343);
      }
      const point = (a: number): Point => [x + k * 0.012, y + Math.sin(a), z + Math.cos(a)];
      for (let j = 0; j < 8; j++)
        arch.rod(j === 3 || j === 4 ? gold : marble, point((Math.PI * j) / 8), point((Math.PI * (j + 1)) / 8), 0.129);
      glass.box('#8bbaf1', x + k * 0.034, y - 0.96, z, 0.021, 1.92, 1.772);
      glass.add(
        '#ffcaa6',
        new THREE.CircleGeometry(0.89, 12, 0, Math.PI).rotateY((k * Math.PI) / 2),
        x + k * 0.045,
        y,
        z,
      );
      arch.box(ink, x + k * 0.071, y - 0.98, z, 0.066, 2.1, 0.109);
      arch.box(gold, x + k * 0.075, y - 0.035, z, 0.067, 0.117, 1.845);
      arch.gem('#fff5b7', x + k * 0.089, y + 0.35, z, 0.084, 0.359, 0.244);
      if (k === 1 && i < 4) {
        const g = new THREE.PlaneGeometry(1.62, 1, 8, 8);
        const p = g.getAttribute('position');
        for (let j = 0; j < p.count; j++) {
          const t = 0.5 - p.getY(j);
          p.setXYZ(j, x + 0.12 + 5.58 * t, 0.03 + (y + 0.339) * (1 - t), z + p.getX(j) * (1 + t * 0.42) + t * 1.75);
        }
        g.computeVertexNormals();
        shafts.add('#ffefbb', g);
      }
    }
  }
  const rays = shafts.mesh(kc, 'vfx', 'academy:rays', {
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    emissive: '#ffc369',
    emissiveIntensity: 0.7,
  });
  // Three's vertex-alpha path feathers both sides and dissolves the shaft before it hits the floor.
  const uv = rays.geometry.getAttribute('uv'),
    color = rays.geometry.getAttribute('color');
  const rgba = new THREE.BufferAttribute(new Float32Array(uv.count * 4), 4);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    const alpha =
      THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.5) *
      THREE.MathUtils.smoothstep(v, 0, 0.85) *
      THREE.MathUtils.smoothstep(1 - v, 0, 0.16);
    rgba.setXYZW(i, color.getX(i), color.getY(i), color.getZ(i), alpha);
  }
  rays.geometry.setAttribute('color', rgba);
  Object.assign(rays.material, { depthWrite: false, forceSinglePass: true });
  root.add(
    arch.mesh(kc, 'stone', 'academy:arcade'),
    glass.mesh(kc, 'vfx', 'academy:glass', { emissive: '#6388aa' }),
    rays,
  );
}

function palace(root: THREE.Group, kc: KitContext, brushes: MapBrush[]) {
  const s = new Sculpt(),
    rug = new Sculpt();
  for (const { min, max, kind } of brushes) {
    if (kind !== 'pillar') continue;
    const x = (min.x + max.x) / 2,
      z = (min.z + max.z) / 2;
    // Centre shaft is a separate inset kit piece. All tiers fit the pillar brush.
    for (const k of [-1, 1]) {
      const y = k === 1 ? min.y : max.y;
      s.box(ink, x, y + k * 0.101, z, 1, 0.202, 1);
      s.box(gold, x, y + k * 0.245, z, 0.965, 0.088, 0.965);
      s.drum(marble, x, y + k * 0.46, z, k > 0 ? 0.484 : 0.377, k > 0 ? 0.377 : 0.484, 0.342);
      s.drum(gold, x, y + k * 0.663, z, 0.435, 0.435, 0.089);
      s.gem(gold, x, max.y - 0.954, z + k * 0.408, 0.21, 0.328, 0.085);
      s.gem('#a82640', x, max.y - 0.954, z + k * 0.472, 0.117, 0.192, 0.028);
    }
  }
  const carpet = brushes.find((b) => b.id === 'carpet_main');
  if (!carpet) return;
  const x = (carpet.min.x + carpet.max.x) / 2;
  const width = carpet.max.x - carpet.min.x;
  const run = (start: number, end: number, y: number, rise = 0) => {
    // Shared edges across treads and risers; normals face up or south.
    const strip = (dx: number, w: number, c: string, outer = 0) => {
      const g = new THREE.PlaneGeometry(w, 1).rotateX(-Math.PI / 2);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const high = p.getZ(i) > 0;
        const bevel = outer * p.getX(i) > 0 ? 0.015 : 0;
        p.setXYZ(i, x + dx + p.getX(i), y + (high ? rise : 0) + 0.022 - bevel, high ? end : start);
      }
      g.computeVertexNormals();
      rug.add(c, g);
    };
    strip(0, width - 1.24, '#ae173c');
    for (const k of [-1, 1]) {
      strip(k * (width / 2 - 0.55), 0.14, gold);
      strip(k * (width / 2 - 0.34), 0.28, '#721736');
      strip(k * (width / 2 - 0.155), 0.09, gold);
      strip(k * (width / 2 - 0.055), 0.11, '#84203a', k);
    }
  };
  const stairs = brushes
    .filter((b) => b.id === 'stairs_center' || b.id === 'stairs_throne')
    .sort((a, b) => a.min.z - b.min.z);
  // Leave the full depth of the gate's stone threshold uncovered.
  let start = carpet.min.z + 0.65;
  for (const { min, max } of stairs) {
    const count = stairCount(max.y - min.y);
    const step = (max.y - min.y) / count;
    const tread = (max.z - min.z) / count;
    // Wrap the cloth 14 mm in front of each riser, 22 mm over each tread.
    for (let i = 0; i < count; i++) {
      const nose = min.z + i * tread - 0.014;
      const y = min.y + step * i;
      run(start, nose, y);
      run(nose, nose, y, step);
      start = nose;
    }
  }
  const top = brushes.find((b) => b.id === 'dais_upper');
  if (top) run(start, top.max.z, top.max.y);
  for (let z = carpet.min.z + 1; z < carpet.max.z; z += 2)
    for (const k of [-1, 1]) rug.gem(gold, x + k * (width / 2 - 0.809), carpet.max.y + 0.03, z, 0.16, 0.003, 0.29);
  const runner = rug.mesh(kc, 'cloth', 'palace:brocade', { key: 'palace.brocade' });
  Object.assign(runner.material, decalBias);
  runner.castShadow = false;
  root.add(s.mesh(kc, 'prop', 'palace:capitals'), runner);
}

function roadside(root: THREE.Group, kc: KitContext, brushes: MapBrush[]) {
  const road = brushes.find((b) => b.id === 'road_main');
  if (!road) return;
  const rnd = rngFrom('roadside');
  const tones = ['#6a6660', '#807567', '#756f6a', '#8c8478'];
  const s = new Sculpt();
  // Сплошная каменная сердцевина внутри гряд (`ridge_n`/`ridge_s`) от подложки (`-0.30`) до плит верха:
  // гарантирует, что через стыки стен, углы или трещины плит никогда не проглянет небо или фон.
  for (const b of brushes) {
    if (b.kind !== 'platform' || !b.tags?.includes('ridge')) continue;
    const inset = 0.08;
    const w = b.max.x - b.min.x - inset * 2;
    const d = b.max.z - b.min.z - inset * 2;
    const minY = b.min.y - 0.3;
    const maxY = b.max.y - 0.14;
    if (w > 0.2 && d > 0.2 && maxY > minY) {
      s.box('#6d5d4b', (b.min.x + b.max.x) / 2, (minY + maxY) / 2, (b.min.z + b.max.z) / 2, w, maxY - minY, d);
    }
  }
  // Столбики на концах парапетов мостика: оборачивают балюстраду 0,5 м СНАРУЖИ (глубина 0,56–0,64, верх 1,08)
  // и уходят на 8 см в грунт — полностью исключают Z-fighting с гранями `barrier` на z и y = 1.0.
  for (const b of brushes) {
    if (!b.tags?.includes('parapet')) continue;
    const z = (b.min.z + b.max.z) / 2;
    for (const x of [b.min.x + 0.22, b.max.x - 0.22]) {
      s.box('#6a4130', x, 0.42, z, 0.44, 1.0, 0.56);
      s.box('#af8352', x, 0.82, z, 0.47, 0.1, 0.6);
      s.box(marble, x, 1.01, z, 0.5, 0.14, 0.64);
      for (const k of [-1, 1]) s.gem(gold, x, 0.52, z + k * 0.3, 0.12, 0.171, 0.032);
    }
  }
  for (const k of [-1, 1]) {
    const edge = k === 1 ? road.max.z : road.min.z;
    for (let x = road.min.x + 0.33; x < road.max.x - 0.27; x += 0.44 + 0.22 * rnd()) {
      if (brushes.some((b) => b.tags?.includes('parapet') && x > b.min.x - 0.25 && x < b.max.x + 0.25)) continue;
      if (brushes.some((b) => b.id === 'road_cross' && x > b.min.x && x < b.max.x)) continue;
      const z = edge + k * (0.07 + 0.24 * rnd());
      if (rnd() > 0.18) {
        const scale = 0.65 + 0.7 * rnd();
        s.add(
          tones[Math.floor(rnd() * tones.length)] as string,
          new THREE.DodecahedronGeometry().scale(0.277 * scale, 0.085 * scale, 0.17 * scale).rotateY(rnd() * Math.PI),
          x,
          -0.019,
          z,
        );
      }
      for (let i = 0; i < 3; i++) {
        const dz = z + k * (0.31 + rnd() * 0.408);
        s.rod(
          i === 1 ? '#839f59' : '#5c8444',
          [x, -0.06, dz],
          [x - 0.16 + i * 0.14, 0.09 + rnd() * 0.129, dz + 0.06],
          0.08,
          0,
          4,
        );
      }
    }
  }
  root.add(s.mesh(kc, 'prop', 'road:verges'));
}

/** Recessed night-blue dial with a split eight-point wind rose. Every inlay has its own footprint. */
function astrolabe(root: THREE.Group, kc: KitContext, brushes: MapBrush[]) {
  const plaza = brushes.find((b) => b.id === 'sanctuary');
  if (!plaza) return;
  const stone = new Sculpt(),
    fire = new Sculpt();
  stone.add('#34385f', new THREE.CircleGeometry(4.86, 64).rotateX(-Math.PI / 2));
  for (const [radius, width] of [
    [0.59, 0.09],
    [3.36, 0.045],
    [3.64, 0.105],
    [4.57, 0.065],
    [4.8, 0.04],
  ] as const) {
    fire.add(gold, new THREE.RingGeometry(radius - width, radius, 64).rotateX(-Math.PI / 2), 0, 0.008);
  }
  for (let i = 0; i < 16; i++) {
    const angle = (TAU * i) / 16;
    const at = (da: number, r: number): Point => [Math.cos(angle + da) * r, 0.012, Math.sin(angle + da) * r];
    const tip = at(0, 4.42);
    for (const k of [-1, 1]) {
      fire.rod(i % 2 ? '#fbb365' : '#ffe69a', at(k * 0.075, 3.85), tip, 0.049, 0.037, 5);
      if (i % 2) continue;
      const ray = new THREE.BufferGeometry();
      const p = at(k * 0.31, 1.17);
      const q = at(0, i % 4 ? 2.45 : 3.26);
      ray.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([...at(0, 0.68), ...(k > 0 ? p : q), ...(k > 0 ? q : p)], 3),
      );
      ray.computeVertexNormals();
      fire.add(k > 0 ? '#ffe29b' : '#ba703a', ray);
    }
  }
  fire.gem('#fff1bb', 0, 0.01, 0, 0.44, 0.012, 0.44);
  const dial = stone.mesh(kc, 'stone', 'astral:dial', { key: 'astral.dial' });
  Object.assign(dial.material, decalBias);
  const runes = fire.mesh(kc, 'vfx', 'astral:runes', { emissive: '#ff942b', emissiveIntensity: 0.78 });
  Object.assign(runes.material, decalBias);
  runes.scale.y = 0.16;
  dial.castShadow = false;
  dial.position.set((plaza.min.x + plaza.max.x) / 2, plaza.max.y + 0.008, (plaza.min.z + plaza.max.z) / 2);
  runes.position.copy(dial.position).y += 0.012;
  root.add(dial, runes);
}

/** Permanent inlays: remain after draining, are not part of any mutable warning. */
function inlays(map: CompiledMap, kc: KitContext, root: THREE.Group) {
  const s = new Sculpt();
  for (const p of map.def.field?.patches ?? []) {
    if (p.kind === 'water') {
      for (let x = p.x0 + 1; x < p.x1; x += 2) {
        const z = (p.z0 + p.z1) / 2;
        s.box('#527180', x, p.floorY + 0.01, z, 0.08, 0.008, 1.3);
        for (const k of [-1, 1]) s.box('#527180', x + k * 0.25, p.floorY + 0.01, z + k * 0.29, 0.42, 0.008, 0.08);
        s.gem(gold, x, p.floorY + 0.022, z, 0.16, 0.004, 0.155);
      }
    }
  }
  for (const b of map.def.brushes) {
    const w = b.max.x - b.min.x,
      d = b.max.z - b.min.z,
      x = b.min.x + w / 2,
      z = b.min.z + d / 2;
    // Share the inlay batch, not a second draw. Follow each slab exactly
    // so the sky remains visible through the orrery's intentional gaps.
    if (b.material !== 'void' && (b.kind === 'floor' || b.kind === 'platform'))
      s.add('#352f40', new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), x, b.max.y - 0.06, z);
    if (b.material === 'astral_marble') {
      s.box('#313661', x, -0.55, z, w, 0.8, d);
      s.box('#b78443', x, -0.28, z, w + 0.015, 0.13, d + 0.015);
      if (b.id === 'dial') s.append(academySeal().scale(1.84, 1, 1.84).translate(x, 0.014, z));
    }
    if (b.material === 'forge_crucible') {
      // The two quenchable pools in fieldSetDressing sit just beyond these walls.
      // Leave a permanent recessed iron bed when either pool goes dark.
      const side = z < map.def.size.d / 2 ? -1 : 1;
      const trough = z + side * (d / 2 + 2.5);
      const iron = '#342835';
      s.box(iron, x, 0.35, z, w, 0.7, d);
      s.box('#201a26', x, -1.57, trough, w, 0.36, 5);
      for (const k of [-1, 1]) {
        s.box('#653c39', x, -0.84, trough + k * 2.34, w, 1.22, 0.32);
        s.box('#ba6843', x, -0.17, trough + k * 2.34, w, 0.16, 0.38);
        s.box(iron, x + k * (w / 2 - 0.39), -0.81, trough, 0.78, 1.28, 4.4);
        s.box('#b85d39', x, b.max.y + 0.025, z + k * (d / 2 - 0.14), w, 0.075, 0.24);
      }
      for (let i = -14; i <= 14; i++) {
        const heavy = i % 4 === 0;
        s.box(heavy ? '#584047' : iron, x + i * 0.725, -0.04, trough, heavy ? 0.42 : 0.18, heavy ? 0.32 : 0.2, 4.62);
      }
      s.box(iron, x, 0.16, trough, w, 0.36, 0.62);
      for (let i = -3; i <= 3; i++) {
        s.box('#6e423b', x + i * 2.9, 0.43, trough, 0.58, 0.54, 0.68);
      }
    }
  }
  const mesh = s.mesh(kc, 'stone', `inlays:${map.def.id}`);
  mesh.castShadow = false;
  root.add(mesh);
}

/** Gilt slab edges follow the floor, not the rectangular bounds of the map.
 * Put the deep courses below the 15 cm tiles, even alongside a void. */
function spireLanding(brushes: MapBrush[], kc: KitContext, root: THREE.Group, biome: SpireBiome) {
  const base = new Sculpt(),
    marks = new Sculpt();
  let hasFloor = false,
    hasSeals = false;
  for (const b of brushes) {
    if (b.material === 'void' || (b.kind !== 'floor' && b.kind !== 'platform')) continue;
    const w = b.max.x - b.min.x,
      d = b.max.z - b.min.z;
    const x = b.min.x + w / 2,
      z = b.min.z + d / 2,
      y = b.max.y;
    // A continuous mortar bed seals bevels without bridging real voids.
    base.add('#30283b', new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), x, y - 0.06, z);
    if (b.kind === 'floor') {
      hasFloor = true;
      base.box('#51445c', x, y - 0.48, z, w, 0.66, d);
      base.box('#b57442', x, y - 0.9, z, w, 0.18, d);
      base.box('#372f47', x, y - 1.22, z, w, 0.46, d);
    } else if (y - b.min.y > 0.21) {
      hasFloor = true;
      const h = y - b.min.y - 0.15;
      base.box('#615367', x, b.min.y + h / 2, z, w - 0.04, h, d - 0.04);
      base.box('#cd8746', x, y - 0.21, z, w, 0.09, d);
    }
    if (Math.min(w, d) < 4 || (b.kind === 'floor' && w * d < 48)) continue;
    spireInlay(marks, b, biome);
    hasSeals = true;
  }
  if (hasFloor) {
    const sides = base.mesh(kc, 'stone', `spire:${biome}:courses`);
    sides.castShadow = false;
    root.add(sides);
  }
  if (hasSeals) {
    const seals = marks.mesh(kc, 'metal', `spire:${biome}:inlays`, {
      key: 'spire.inlays',
      transparent: true,
      opacity: 0.72,
    });
    Object.assign(seals.material, decalBias, { depthWrite: false });
    seals.castShadow = false;
    root.add(seals);
  }
}

export function buildArena(map: CompiledMap, kc: KitContext) {
  const root = new THREE.Group();
  root.name = `arena:${map.def.id}`;
  const brushes = map.def.brushes;
  const biome = spireBiome(map.def.id);
  if (biome) {
    spireLanding(brushes, kc, root, biome);
    return root;
  }
  switch (map.def.id) {
    case 'skyOrrery':
    case 'floodedArchive':
    case 'eclipseForge':
      inlays(map, kc, root);
      break;
    case 'astralBridge':
      astrolabe(root, kc, brushes);
      break;
    case 'academyHall':
      academy(root, kc, brushes);
      break;
    case 'throneHall':
      palace(root, kc, brushes);
      break;
    case 'provincialRoad':
    case 'caravanAmbush':
      roadside(root, kc, brushes);
      break;
  }
  return root;
}
