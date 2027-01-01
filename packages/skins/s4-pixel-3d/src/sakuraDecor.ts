/** Только визуальный декор S4: не участвует в навигации и выборе целей. */
import type { MapDef } from '@luprodo/rules';
import { type MaterialHook, PROP_PROXY_LAYER } from '@luprodo/scene3d';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPixelToonRamp } from './palette';

type CourtSize = { w: number; d: number };
const DEFAULT_COURT = { w: 24, d: 24 };
const UP = new THREE.Vector3(0, 1, 0);
const TAU = 2 * Math.PI;

/**
 * Определяет, является ли арена открытой (на улице): на закрытых аренах (Зал Магии, Тронный зал)
 * деревья сакуры и падающие лепестки не спавнятся внутри помещения.
 */
export function isOutdoorMap(mapDef: Partial<Pick<MapDef, 'id' | 'lighting' | 'brushes'>> | undefined): boolean {
  if (!mapDef) return true;
  if (mapDef.lighting?.mood?.toLowerCase().includes('indoor')) return false;
  if (mapDef.brushes?.some((b) => b.tags?.includes('indoor'))) return false;
  return true;
}

// Доли ширины/глубины, масштаб, разворот. При yaw = −π/4 камера со стороны (+X, −Z):
// оставляем этот угол, южные ворота (x ≈ 0.45..0.55, z ≈ 0.1) и центральную диагональ свободными,
// кроны обрамляют двор по периметру без пробивания ворот в стартовую камеру.
const GROVE = [
  [0.12, 0.16, 1.05, 0.7],
  [0.09, 0.34, 0.92, 2.4],
  [0.08, 0.56, 1.02, 4.1],
  [0.24, 0.93, 1.08, 1.5],
  [0.92, 0.62, 0.91, 3.6],
  [0.84, 0.92, 1.05, 5.2],
] as const;

/** Weld the ico seams before sculpting. Each lobe has the same local light-to-rose
 * gradient; the per-instance palette still controls the depth of the entire crown. */
function blossomCluster() {
  const base = new THREE.IcosahedronGeometry(1, 2);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const cluster = mergeVertices(base);
  base.dispose();
  const pos = cluster.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const soft = new THREE.Color('#fff7e9'),
    rose = new THREE.Color('#ff9ebc'),
    tint = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const petal = Math.sin(6 * x + 2 * y) * Math.cos(5 * z - 3 * y) + 0.48 * Math.sin(7 * y - 3 * x + z);
    const r = 0.981 + 0.091 * petal;
    pos.setXYZ(i, x * r, y * r + 0.052 * Math.sin(4 * z), z * r);
    tint.copy(soft).lerp(rose, THREE.MathUtils.clamp(0.33 - 0.31 * y + 0.22 * petal, 0, 1));
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  cluster.setAttribute('color', colors);
  cluster.computeVertexNormals();
  return cluster;
}

function bentBranch() {
  const wood = new THREE.CylinderGeometry(0.58, 1, 1, 12, 5);
  const pos = wood.getAttribute('position'),
    normal = wood.getAttribute('normal');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const a = Math.PI * (y + 0.5);
    pos.setXYZ(i, x + 0.52 * Math.sin(a), y, z + 0.18 * Math.sin(2 * a));
    // Inverse transpose of the local bend, including smooth UV seam normals.
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    n.y -= Math.PI * (0.52 * Math.cos(a) * n.x + 0.36 * Math.cos(2 * a) * n.z);
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    const tone = 0.83 + 0.14 * Math.sin(5 * Math.atan2(x, z) + 0.5 * y);
    colors.setXYZ(i, tone, tone, tone);
  }
  wood.setAttribute('color', colors);
  return wood;
}

/** Два инстанс-меша на дерево: изогнутые ветви и ярусы соцветий. */
export function buildSakuraTrees({ w, d }: CourtSize = DEFAULT_COURT, ramp?: THREE.DataTexture, hook?: MaterialHook) {
  const grove = new THREE.Group();
  grove.name = 's4:sakura-trees';
  const wood = bentBranch();
  const bloom = blossomCluster();
  const material = hook
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 })
    : new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp ?? createPixelToonRamp(4) });
  const bark = hook ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }) : material;
  hook?.('wood', bark);
  hook?.('foliage', material);
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  const delta = new THREE.Vector3();
  const batches: THREE.InstancedMesh[] = [];

  function batch(geometry: THREE.BufferGeometry, capacity: number, name: string) {
    const mesh = new THREE.InstancedMesh(geometry, geometry === wood ? bark : material, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    batches.push(mesh);
    return mesh;
  }
  function place(mesh: THREE.InstancedMesh, hex: string) {
    transform.updateMatrix();
    mesh.setMatrixAt(mesh.count, transform.matrix);
    mesh.setColorAt(mesh.count++, color.set(hex));
  }

  for (const [x, z, scale, turn] of GROVE) {
    const tree = new THREE.Group();
    tree.position.set(x * w - (x > 0.9 ? 0.6 : 0), 0, z * d);
    tree.scale.setScalar(scale);
    tree.rotation.y = turn;
    tree.userData.occluder = true;
    const limbs = batch(wood, 24, 's4:sakura-branches');
    const flowers = batch(bloom, 44, 's4:sakura-blossoms');
    tree.add(limbs, flowers);
    grove.add(tree);

    function branch(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
      delta.subVectors(b, a);
      transform.position.lerpVectors(a, b, 0.5);
      transform.scale.set(radius, delta.length() + radius * 0.55, radius);
      transform.quaternion.setFromUnitVectors(UP, delta.normalize());
      transform.rotateY(limbs.count * 2.4 + turn);
      place(limbs, radius > 0.13 ? '#543929' : '#452d38');
    }
    function cloud(center: THREE.Vector3, r: number, angle: number, hex: string) {
      transform.position.copy(center);
      transform.scale.set(r, r * 0.63, r * 0.87);
      transform.rotation.set(0.14 * Math.sin(angle), angle, 0.12 * Math.cos(angle));
      place(flowers, hex);
    }

    const knee = new THREE.Vector3(-0.26, 1.18, 0.12);
    const fork = new THREE.Vector3(0.18, 2.24, 0);
    branch(new THREE.Vector3(0, -0.15, 0), knee, 0.36);
    branch(knee, fork, 0.25);
    // Ветви тянутся в разные стороны и на разную высоту. Снизу глубокий розовый,
    // сверху небольшие «шапки» белых цветов; асимметрия силуэта сохраняется при повороте камеры.
    for (let i = 0; i < 6; i++) {
      const a = (TAU * i) / 6 + 0.17 * Math.sin(i + turn);
      const outward = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const side = new THREE.Vector3(-outward.z, 0, outward.x);
      const elbow = outward
        .clone()
        .multiplyScalar(0.92)
        .setY(2.36 + 0.22 * (i % 3));
      const tip = outward
        .clone()
        .multiplyScalar(1.7 + 0.24 * Math.sin(turn + i))
        .setY(3.2 + 0.52 * Math.cos(2 * a));
      const spur = elbow
        .clone()
        .addScaledVector(side, 0.76)
        .setY(tip.y + 0.24);
      branch(i % 2 ? fork : knee, elbow, 0.15);
      branch(elbow, tip, 0.105);
      branch(elbow, spur, 0.075);
      cloud(tip, 1.04, a, '#b85a7c');
      cloud(spur, 1.12, -a, '#e088ab');
      cloud(tip.clone().addScaledVector(side, -0.57).addScaledVector(UP, 0.35), 0.88, a, '#e088ab');
      cloud(tip.clone().addScaledVector(UP, 0.58), 1.12, a + 1, '#f7bfd4');
      cloud(spur.clone().addScaledVector(UP, 0.69), 0.73, a, i % 2 ? '#fff2f6' : '#f7bfd4');
      cloud(tip.clone().addScaledVector(outward, 0.694).addScaledVector(UP, -0.36), 0.46, a + 0.84, '#e088ab');
      cloud(tip.clone().addScaledVector(side, 0.65).addScaledVector(UP, 0.989), 0.5, a - 0.52, '#fff2f6');
    }
    branch(fork, new THREE.Vector3(-0.32, 3.88, 0.15), 0.18);
    cloud(new THREE.Vector3(-0.25, 4.05, 0), 1.56, turn, '#f7bfd4');
    cloud(new THREE.Vector3(-0.62, 4.72, 0.24), 1.03, turn, '#fff2f6');
    limbs.instanceMatrix.needsUpdate = true;
    if (limbs.instanceColor) limbs.instanceColor.needsUpdate = true;
    limbs.computeBoundingBox();
    limbs.computeBoundingSphere();
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    flowers.computeBoundingBox();
    flowers.computeBoundingSphere();
  }

  // Keep the six local bounds for cutaways. Copy the opaque subset into
  // two draws only when a tree enters/leaves a fade, never on every orbit frame.
  const local = batches.slice();
  const matrix = new THREE.Matrix4();
  let previousMask = -1;
  let branches: THREE.InstancedMesh | undefined;
  let blossoms: THREE.InstancedMesh | undefined;
  function syncBatches() {
    let mask = 0;
    for (let i = 0; i < local.length; i++) {
      const part = local[i] as THREE.InstancedMesh;
      if (part.material === (part.geometry === wood ? bark : material)) mask |= 1 << i;
    }
    if (mask === previousMask) return;
    previousMask = mask;
    if (!branches || !blossoms) {
      branches = batch(wood, GROVE.length * 24, 's4:grove-wood');
      blossoms = batch(bloom, GROVE.length * 44, 's4:grove-bloom');
      grove.add(branches, blossoms);
    }
    branches.count = blossoms.count = 0;
    for (let i = 0; i < local.length; i++) {
      const part = local[i] as THREE.InstancedMesh;
      const opaque = mask & (1 << i);
      part.layers.set(opaque ? PROP_PROXY_LAYER : 0);
      const tree = part.parent;
      if (!tree || !opaque) continue;
      tree.updateMatrix();
      const draw = part.geometry === wood ? branches : blossoms;
      for (let j = 0; j < part.count; j++) {
        part.getMatrixAt(j, matrix);
        part.getColorAt(j, color);
        draw.setMatrixAt(draw.count, matrix.premultiply(tree.matrix));
        draw.setColorAt(draw.count++, color);
      }
    }
    for (const draw of [branches, blossoms]) {
      draw.visible = draw.count > 0;
      draw.instanceMatrix.needsUpdate = true;
      if (draw.instanceColor) draw.instanceColor.needsUpdate = true;
      draw.computeBoundingSphere();
    }
  }
  let disposed = false;
  return Object.assign(grove, {
    syncBatches,
    dispose() {
      if (disposed) return;
      disposed = true;
      grove.removeFromParent();
      for (const mesh of batches) mesh.dispose();
      wood.dispose();
      bloom.dispose();
      if (!ramp && material instanceof THREE.MeshToonMaterial) material.gradientMap?.dispose();
      if (bark !== material) bark.dispose();
      material.dispose();
    },
  });
}

/** Один draw call, без перезаписи буферов: фаза, размер и оттенок каждого лепестка постоянны.
 * Экранный спрайт не поворачивается ребром и не пишет глубину для 1px-обводки S4. */
export function createSakuraPetals({ w, d }: CourtSize = DEFAULT_COURT) {
  const count = 84;
  const positions: number[] = [];
  const sizes: number[] = [];
  const colors: number[] = [];
  // Локальное зерно: не меняем генератор случайных чисел общей сцены.
  let seed = 4217;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    positions.push(random() * w, random() * 6, random() * d);
    sizes.push(0.14 + 0.08 * random());
    colors.push(...new THREE.Color(i % 4 === 0 ? '#fff2f6' : i % 2 ? '#f7bfd4' : '#e088ab').toArray());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const time = new THREE.Uniform(0);
  const height = new THREE.Uniform(450);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: { uTime: time, uHeight: height, uBox: new THREE.Uniform(new THREE.Vector3(w, 6, d)) },
    vertexShader: /* glsl */ `
      attribute float size;
      uniform float uTime, uHeight;
      uniform vec3 uBox;
      varying vec4 vPetal;
      varying float vAngle;
      void main() {
        float phase = position.x + position.z * 1.7;
        float t = uTime * (0.9 + 0.16 * sin(phase));
        vec3 p = position + t * vec3(0.54, -0.43, 0.31);
        p.xz += vec2(0.32 * sin(t * 1.3 + phase), 0.22 * cos(t + phase));
        p = mod(p, uBox);
        vec3 edge = min(p, uBox - p);
        float fade = smoothstep(0.0, 0.45, min(edge.y, min(edge.x, edge.z)));
        vPetal = vec4(color, fade * 0.94);
        vAngle = phase + 0.8 * sin(phase + t * 1.6);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(size * uHeight * projectionMatrix[1][1] * 0.5 / max(0.05, gl_Position.w), 3.0, 7.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vPetal;
      varying float vAngle;
      void main() {
        float c = cos(vAngle), s = sin(vAngle);
        vec2 p = mat2(c, s, -s, c) * (gl_PointCoord - 0.5);
        p.y *= 1.45 + 0.55 * p.x;
        float coverage = 1.0 - smoothstep(0.29, 0.52, length(p));
        gl_FragColor = vec4(vPetal.rgb, coverage * vPetal.a);
      }
    `,
  });
  const mesh = new THREE.Points(geometry, material);
  mesh.name = 's4:sakura-petals';
  mesh.frustumCulled = false;
  return {
    mesh,
    update(dt: number, renderHeight = 450) {
      time.value += dt;
      height.value = renderHeight;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
