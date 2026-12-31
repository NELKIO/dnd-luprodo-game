import * as THREE from 'three';

export const TAU = Math.PI * 2;

/** Batch the small, solid-colour pieces of a spell into one draw call. */
export class SpellGeometry {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  piece(geometry: THREE.BufferGeometry, color: string) {
    const offset = this.positions.length / 3;
    const c = new THREE.Color(color);
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
      this.colors.push(c.r, c.g, c.b);
    }
    const index = geometry.index;
    for (let i = 0; i < (index?.count ?? p.count); i++) this.indices.push(offset + (index ? index.getX(i) : i));
    geometry.dispose();
  }

  /** Tapered, two-tone facets. No intermediate geometries for showers of sparks / gear teeth. */
  shard(x: number, y: number, z: number, width: number, height: number, ink: string, tip: string, tilt = 0) {
    const i = this.positions.length / 3;
    const a = new THREE.Color(ink),
      b = new THREE.Color(tip);
    const c = Math.cos(tilt),
      s = Math.sin(tilt);
    this.positions.push(
      x - height * s,
      y + height * c,
      z,
      x + height * s,
      y - height * c,
      z,
      x + width * c,
      y + width * s,
      z,
      x,
      y,
      z + width,
      x - width * c,
      y - width * s,
      z,
      x,
      y,
      z - width,
    );
    this.colors.push(b.r, b.g, b.b, a.r, a.g, a.b);
    for (let j = 0; j < 4; j++) {
      this.colors.push(a.r, a.g, a.b);
      const p = i + 2 + j,
        q = i + 2 + ((j + 1) % 4);
      this.indices.push(i, q, p, i + 1, p, q);
    }
  }

  /** Straight segments preserve sharp corners even seen end-on. */
  stroke(a: THREE.Vector3, b: THREE.Vector3, width: number, color: string) {
    // A diamond cross-section, directly in the shared buffers (hundreds of web segments).
    const axis = b.clone().sub(a);
    if (axis.lengthSq() < 1e-10) return;
    axis.normalize();
    const u = new THREE.Vector3(0, 1, 0);
    if (Math.abs(axis.y) > 0.99) u.set(1, 0, 0);
    u.cross(axis).normalize().multiplyScalar(width);
    const v = axis.clone().cross(u);
    const c = new THREE.Color(color);
    const offset = this.positions.length / 3;
    for (const [i, d] of [u, v, u.clone().negate(), v.clone().negate()].entries()) {
      this.positions.push(a.x + d.x, a.y + d.y, a.z + d.z, b.x + d.x, b.y + d.y, b.z + d.z);
      this.colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      const j = offset + i * 2;
      const next = offset + ((i + 1) % 4) * 2;
      this.indices.push(j, next, j + 1, j + 1, next, next + 1);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    sanitizeGeometryNormals(g);
    return g;
  }
}

/** Ensure every normal is finite and non-zero so lit shaders never compute normalize(0) = NaN. */
export function sanitizeGeometryNormals(geo: THREE.BufferGeometry): void {
  const n = geo.getAttribute('normal');
  if (!n) return;
  let dirty = false;
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i);
    const y = n.getY(i);
    const z = n.getZ(i);
    const lenSq = x * x + y * y + z * z;
    if (!Number.isFinite(lenSq) || lenSq < 1e-10) {
      n.setXYZ(i, 0, 1, 0);
      dirty = true;
    }
  }
  if (dirty) n.needsUpdate = true;
}
