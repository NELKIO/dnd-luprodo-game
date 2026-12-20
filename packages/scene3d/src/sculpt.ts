import * as THREE from 'three';
import { type KitContext, mergeSimple } from './buildMap';
import type { MaterialKind, MaterialRequest } from './materials/palette';

export type Point = [number, number, number];
export const TAU = Math.PI * 2;
const up = new THREE.Vector3(0, 1, 0);

/** Bake local transforms and linear colours once. One indexed draw per independently moving part, not per trim. */
export class Sculpt {
  private parts: THREE.BufferGeometry[] = [];
  private colors: number[] = [];

  add(color: string, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) {
    const c = new THREE.Color(color);
    for (let i = 0; i < geo.getAttribute('position').count; i++) this.colors.push(c.r, c.g, c.b);
    this.parts.push(geo.translate(x, y, z));
    return geo;
  }

  /** Append a transformed, already vertex-coloured module without losing its palette. */
  append(geo: THREE.BufferGeometry) {
    const c = geo.getAttribute('color');
    for (let i = 0; i < c.count; i++) this.colors.push(c.getX(i), c.getY(i), c.getZ(i));
    this.parts.push(geo);
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0, roll = 0) {
    this.add(color, new THREE.BoxGeometry(w, h, d).rotateZ(roll).rotateX(tilt), x, y, z);
  }

  drum(color: string, x: number, y: number, z: number, bottom: number, top: number, h: number, sides = 8) {
    this.add(color, new THREE.CylinderGeometry(top, bottom, h, sides), x, y, z);
  }

  rod(color: string, a: Point, b: Point, radius: number, end = radius, sides = 6) {
    const v = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(v);
    const len = dir.length();
    if (!(len >= 1e-6)) return;
    const g = new THREE.CylinderGeometry(end, radius, len, sides);
    v.addScaledVector(dir, 0.5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.multiplyScalar(1 / len)));
    this.add(color, g, v.x, v.y, v.z);
  }

  gem(color: string, x: number, y: number, z: number, rx: number, ry: number, rz: number, turn = 0) {
    this.add(color, new THREE.OctahedronGeometry().scale(rx, ry, rz).rotateY(turn), x, y, z);
  }

  /** Bevelled silhouette in the XY plane. */
  relief(color: string, outline: [number, number][], z: number, depth: number, bevel = 0) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    this.add(
      color,
      new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 1,
      }),
      0,
      0,
      z - depth / 2,
    );
  }

  geometry() {
    const g = mergeSimple(this.parts);
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    this.parts = [];
    this.colors = [];
    return g;
  }

  mesh(kc: KitContext, kind: MaterialKind, name: string, props: Partial<MaterialRequest> = {}) {
    const mat = kc.mats.get({ ...props, kind, vertexColors: true });
    const mesh = new THREE.Mesh(this.geometry(), mat);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = kind !== 'vfx';
    kc.onMesh?.(kind, mesh);
    return mesh;
  }
}
