import * as THREE from 'three';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import type { Builder } from './proceduralCreatures';

const up = new THREE.Vector3(0, 1, 0);
export const gem = (x: number, y: number, z = x) => new THREE.OctahedronGeometry().scale(x, y, z);
export const rock = (x: number, y: number, z: number) => new THREE.DodecahedronGeometry().scale(x, y, z);

/** A coloured relief per moving pivot. Small primitives are consumed and disposed on insertion. */
export class Relief extends SpellGeometry {
  block(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    this.piece(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  }
  taper(a: THREE.Vector3, b: THREE.Vector3, base: number, tip: number, color: string) {
    const mid = a.clone().lerp(b, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize());
    this.piece(
      new THREE.CylinderGeometry(tip, base, a.distanceTo(b), 6).applyQuaternion(q).translate(mid.x, mid.y, mid.z),
      color,
    );
  }
  dial(radius: number, rim: string, glyph: string, count = 12) {
    this.piece(new THREE.TorusGeometry(radius, 0.022, 4, 36), rim);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      this.piece(
        gem(i % 3 ? 0.061 : 0.128, 0.032, 0.034)
          .translate(radius, 0, 0)
          .rotateZ(a),
        glyph,
      );
      if (i % 3 === 0) this.piece(new THREE.TorusGeometry(radius + 0.07, 0.012, 4, 6, 0.54).rotateZ(a + 0.1), rim);
    }
  }
}

export function pivot(parent: THREE.Object3D, x: number, y: number, z: number) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

export type Mount = (parent: THREE.Object3D, name: string, g: Relief, luminous?: boolean) => THREE.Mesh;
export function reliefMount(b: Builder): Mount {
  const lit = b.mat({ color: '#ffffff', metalness: 0.26, roughness: 0.56 });
  lit.vertexColors = true;
  // Enamel is unlit rather than high-emissive: no blowout when spawn and bloom overlap.
  const enamel = b.trackMat(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true }));
  return (parent, name, relief, luminous = false) =>
    b.mesh(parent, name, relief.build(), luminous ? enamel : lit, undefined, undefined, !luminous);
}
