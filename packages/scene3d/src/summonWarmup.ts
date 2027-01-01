import * as THREE from 'three';
import { createSpiritualWeaponTemplate } from './characters/loadCharacter';
import type { MaterialFactory } from './materials/palette';
import { hazardMaterials } from './vfx/hazardMaterials';

/** Retain program references across gaps between the cast, strike and spawn layers.
 * Compile and draw with the real scene lights, fog, shadows and HDR destination, not
 * a scratch Scene (which generates different WebGL program keys). */
export function createSummonWarmup(mats: MaterialFactory) {
  const weapon = createSpiritualWeaponTemplate(mats);
  const batch = new THREE.Group();
  batch.name = 'summon-warmup';
  batch.add(weapon.root);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.01, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(9).fill(1), 3));
  geo.computeVertexNormals();
  const glyph = geo.clone().deleteAttribute('normal');
  const rgba = geo.clone().setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const owned: THREE.Material[] = [];
  const instances: THREE.InstancedMesh[] = [];
  function add(mesh: THREE.Mesh | THREE.LineSegments) {
    mesh.frustumCulled = false;
    batch.add(mesh);
  }
  function skin(material: THREE.Material) {
    const mesh = new THREE.SkinnedMesh(geo, material);
    mesh.bind(skeleton, new THREE.Matrix4());
    add(mesh);
  }
  function instance(material: THREE.Material, colored = false, geometry = geo) {
    const mesh = new THREE.InstancedMesh(geometry, material, 1);
    if (colored) mesh.setColorAt(0, new THREE.Color());
    instances.push(mesh);
    add(mesh);
  }
  // Emission intensity is a uniform, not a program switch. The actual
  // permutations are map, vertex color, culling, skinning and alpha pass.
  for (const transparent of [false, true]) {
    for (const vertexColors of [false, true]) {
      for (const side of [THREE.FrontSide, THREE.DoubleSide] as const) {
        for (const map of [null, white]) {
          const mat = mats.get({ kind: 'character', map, transparent, vertexColors, side });
          add(new THREE.Mesh(geo, mat));
          skin(mat);
        }
        add(new THREE.Mesh(geo, mats.get({ kind: 'vfx', transparent, vertexColors, side, emissive: 0xffffff })));
      }
    }
    // A material with forceSinglePass uses DOUBLE_SIDED even when transparent.
    if (transparent) {
      for (const vertexColors of [false, true]) {
        const mat = mats.get({
          kind: 'character',
          transparent,
          vertexColors,
          side: THREE.DoubleSide,
          key: `warm:single:${vertexColors}`,
        });
        mat.forceSinglePass = true;
        skin(mat);
        add(new THREE.Mesh(geo, mat));
      }
    }
  }
  instance(mats.get(hazardMaterials.tentacles));
  instance(mats.get(hazardMaterials.spikes), true);
  add(new THREE.Mesh(geo, mats.get(hazardMaterials.force)));
  const rim = new THREE.LineBasicMaterial({ toneMapped: false, fog: false });
  add(new THREE.LineSegments(glyph, rim));
  owned.push(rim);
  function basic(options: THREE.MeshBasicMaterialParameters = {}) {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      ...options,
    });
    owned.push(mat);
    return mat;
  }
  // Glyphs may omit normals; two-sided shells may issue two culled passes.
  for (const vertexColors of [false, true]) {
    for (const side of [THREE.FrontSide, THREE.DoubleSide] as const) {
      for (const geometry of [geo, glyph])
        add(new THREE.Mesh(geometry, basic({ vertexColors, side, forceSinglePass: true })));
      add(new THREE.Mesh(geo, basic({ vertexColors, side, transparent: false })));
    }
    add(new THREE.Mesh(geo, basic({ vertexColors, side: THREE.DoubleSide })));
    // Legacy rune halos and solid boss enamel still use scene fog.
    add(new THREE.Mesh(geo, basic({ vertexColors, side: THREE.DoubleSide, fog: true })));
    add(new THREE.Mesh(geo, basic({ transparent: false, vertexColors, fog: true })));
    for (const transparent of [false, true]) instance(basic({ transparent, vertexColors }));
  }
  for (const transparent of [false, true]) instance(basic({ transparent }), true);
  instance(basic({ vertexColors: true }), false, rgba);
  add(new THREE.Mesh(geo, basic({ wireframe: true })));
  return {
    batch,
    weapon,
    dispose() {
      batch.removeFromParent();
      weapon.dispose();
      for (const mesh of instances) mesh.dispose();
      skeleton.dispose();
      white.dispose();
      glyph.dispose();
      rgba.dispose();
      geo.dispose();
      for (const m of owned) m.dispose();
    },
  };
}
