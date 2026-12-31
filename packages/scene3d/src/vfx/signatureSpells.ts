import * as THREE from 'three';
import { iris } from './spectacle';
import { SpellGeometry, TAU } from './spellGeometry';

const V = THREE.Vector3;
export type SpellLayer = (
  at: THREE.Vector3,
  geo: THREE.BufferGeometry,
  seconds: number,
  animate: (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, t: number, ease: number) => void,
  billboard?: boolean,
) => THREE.MeshBasicMaterial;

/** A long ivory cross over a shorter, canted gold one. One batch even on a critical hit. */
export function crossLight(gold: string) {
  const g = new SpellGeometry();
  for (let i = 0; i < 8; i++) {
    const angle = (i * TAU) / 8;
    const length = i % 2 ? 0.87 : i % 4 ? 1.68 : 1.34;
    g.piece(
      new THREE.OctahedronGeometry()
        .scale(length * 0.56, i % 2 ? 0.08 : 0.12, 0.04)
        .translate(length * 0.48, 0, i % 2 ? -0.035 : 0)
        .rotateZ(angle),
      i % 2 ? gold : '#fff3ba',
    );
    g.piece(
      new THREE.OctahedronGeometry()
        .scale(0.19, 0.05, 0.03)
        .translate(1.15, 0, 0)
        .rotateZ(angle + 0.32),
      gold,
    );
  }
  return g.build();
}

export function divineSmite(feet: THREE.Vector3, layer: SpellLayer) {
  // The hilt clears the pillar as the point drives into the seal. One draw for the whole sword.
  const sword = new SpellGeometry();
  sword.shard(0, 2.8, 0, 0.26, 2.8, '#fffddd', '#ffbc28');
  sword.shard(0, 5.38, 0, 0.17, 1.17, '#ff9411', '#fff99c', Math.PI / 2);
  sword.shard(0, 6, 0, 0.13, 0.86, '#ff9811', '#fffde3');
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 6; j++) {
      sword.shard(
        sign * (0.74 + j * 0.31),
        5.82 + j * 0.16,
        0,
        0.12,
        0.81 - 0.066 * j,
        '#ffae13',
        '#ffffe4',
        -sign * 0.68,
      );
    }
  }
  layer(feet, sword.build(), 0.68, (m, t, e) => {
    m.name = 'vfx:divineSmite:judgement';
    m.position.y = feet.y + 4.8 * (1 - THREE.MathUtils.smoothstep(t, 0, 0.18));
    m.rotation.y = 0.21 + 1.9 * e;
    m.scale.set(1 - t ** 3, 1 - t ** 4, 1 - t ** 3);
    m.material.opacity = 0.94 * (1 - t * t);
  }).side = THREE.FrontSide;
  layer(feet, iris('#ffb325', 8), 0.75, (m, t, e) => {
    m.name = 'vfx:divineSmite:seal';
    m.position.y = feet.y + 0.065;
    m.rotation.set(-Math.PI / 2, 0, -1.34 * e);
    m.scale.setScalar(0.65 + 1.37 * e);
    m.material.opacity = 0.88 * (1 - t * t);
  });
  layer(
    feet.clone().add(new V(0, 1.05, 0)),
    crossLight('#ffad29'),
    0.44,
    (m, t, e) => {
      m.rotateZ((1 - e) * 0.45);
      m.scale.setScalar((0.4 + e) * (1 - 0.55 * t * t));
      m.material.opacity = 0.86 * (1 - t * t);
    },
    true,
  ).side = THREE.FrontSide;
  const rays = new SpellGeometry();
  for (let i = 0; i < 12; i++) {
    const h = i % 2 ? 3.5 : 6.4;
    rays.piece(
      new THREE.OctahedronGeometry()
        .scale(0.065, h * 0.52, 0.07)
        .translate(0.78, h * 0.5, 0)
        .rotateY((i * TAU) / 12),
      i % 2 ? '#ffb423' : '#fff4a8',
    );
  }
  layer(feet, rays.build(), 0.58, (m, _t, e) => {
    m.rotation.y = -1.3 * e;
    m.scale.set(0.35 + e, 1 - 0.88 * e, 0.35 + e);
  }).side = THREE.FrontSide;
  const column = layer(
    feet,
    new THREE.CylinderGeometry(0.54, 0.24, 8, 12, 1, true).translate(0, 4, 0),
    0.49,
    (m, t, e) => {
      m.scale.set(1.3 - e, 1, 1.3 - e);
      m.material.color.set('#ffca49');
      m.material.opacity = 0.44 * (1 - t);
    },
  );
  column.side = THREE.FrontSide;
  layer(feet, new THREE.RingGeometry(0.91, 1, 40).rotateX(-Math.PI / 2), 0.54, (m, t, e) => {
    m.position.y = feet.y + 0.09;
    m.scale.setScalar(0.12 + 2.25 * e);
    m.material.color.set('#ffca4d');
    m.material.opacity = 0.85 * (1 - t);
  });
}

/** A sight that locks inward before the blade cuts across it. */
export function trueSight() {
  const g = new SpellGeometry();
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4;
    g.piece(new THREE.RingGeometry(0.73, 0.8, 9, 1, a + 0.19, 1.19), '#ffb53b');
    g.piece(new THREE.OctahedronGeometry().scale(0.28, 0.07, 0.035).translate(0.72, 0, 0).rotateZ(a), '#fff4b3');
  }
  for (const s of [-1, 1]) {
    g.stroke(new V(-0.49, 0, 0), new V(0, s * 0.25, 0), 0.044, '#75eaff');
    g.stroke(new V(0, s * 0.25, 0), new V(0.49, 0, 0), 0.044, '#75eaff');
  }
  g.piece(new THREE.OctahedronGeometry().scale(0.1, 0.18, 0.05), '#fff7cf');
  return g.build();
}

/** One leg per 90 ms. Both the public multi-target cast and the presenter's per-roll link use this path. */
export function steelWind(from: THREE.Vector3, targets: THREE.Vector3[], layer: SpellLayer, phase = 0) {
  let start = from;
  for (const [i, p] of targets.entries()) {
    const sign = (i + phase) % 2 ? -1 : 1;
    const delay = i * 0.09;
    const delta = p.clone().sub(start);
    if (delta.lengthSq() > 1e-8) {
      const trail = new SpellGeometry();
      const side = new V(-delta.z, 0, delta.x).normalize();
      // Bake in travel order so the three blades advance as one, never stretching the endpoints.
      for (let j = 0; j < 12; j++) {
        for (const lane of [-1, 0, 1]) {
          const point = (u: number) => {
            const q = delta
              .clone()
              .multiplyScalar(u)
              .addScaledVector(side, lane * 0.21 * Math.sin(Math.PI * u));
            q.y += sign * ((u - 0.5) * 0.88 + lane * 0.16);
            return q;
          };
          trail.stroke(
            point(j / 12),
            point((j + 1) / 12),
            lane ? 0.035 : 0.081,
            lane > 0 ? '#ffbd42' : lane ? '#83caff' : '#ebf6ff',
          );
        }
      }
      const geo = trail.build();
      const count = geo.index?.count ?? 0;
      const duration = delay + 0.27;
      layer(start, geo, duration, (m, t) => {
        const age = t * duration - delay;
        m.name = `vfx:steelWindStrike:dash:${phase + i}`;
        m.visible = age >= 0;
        geo.setDrawRange(0, (Math.ceil(12 * THREE.MathUtils.clamp(age / 0.078, 0, 1)) * count) / 12);
        m.material.opacity = 0.92 * THREE.MathUtils.clamp((0.27 - age) / 0.18, 0, 1);
      }).side = THREE.FrontSide;
    }
    const cut = new SpellGeometry();
    for (const lane of [-1, 0, 1])
      cut.piece(
        new THREE.OctahedronGeometry()
          .scale(lane ? 1.14 : 1.75, lane ? 0.047 : 0.11, 0.035)
          .translate(lane * 0.28, lane * 0.18, 0),
        lane ? '#ffc443' : '#e5faff',
      );
    const duration = delay + 0.35;
    layer(
      p,
      cut.build(),
      duration,
      (m, t) => {
        const u = THREE.MathUtils.clamp((t * duration - delay - 0.057) / 0.293, 0, 1);
        m.name = `vfx:steelWindStrike:cut:${phase + i}`;
        m.visible = u > 0;
        m.rotateZ(sign * (0.62 + u * 0.22));
        m.scale.set(0.08 + Math.min(1, u * 5), 1 - u * 0.9, 1);
        m.material.opacity = 0.9 * (1 - u * u);
      },
      true,
    ).side = THREE.FrontSide;
    start = p;
  }
  const impact = targets.length * 0.09;
  layer(
    start,
    crossLight('#ffb842'),
    impact + 0.35,
    (m, t) => {
      const u = THREE.MathUtils.clamp((t * (impact + 0.35) - impact) / 0.35, 0, 1);
      m.name = 'vfx:steelWindStrike:finish';
      m.visible = u > 0;
      m.rotateZ(0.24 - u * 0.42);
      m.scale.setScalar(0.24 + 1.12 * Math.sin(Math.PI * Math.sqrt(u)));
      m.material.opacity = 0.86 * (1 - u);
    },
    true,
  ).side = THREE.FrontSide;
}

/** Same silhouette and runes during the reveal and on the persistent, batched wall. */
export function stonePanel(g: SpellGeometry, x: number, w: number, i: number) {
  const h = 2.64 + (i % 3) * 0.12;
  g.piece(new THREE.BoxGeometry(w * 0.978, h, 0.34).translate(x, h / 2, 0), i % 2 ? '#635766' : '#766870');
  g.piece(new THREE.BoxGeometry(w, 0.11, 0.38).translate(x, h, 0), '#e6b56c');
  for (const s of [-1, 1]) {
    const z = s * 0.202;
    const p = (u: number, y: number) => new V(x + u * w, y, z);
    g.stroke(p(-0.43, 0.08), p(-0.43, h), 0.029, '#ffc25a');
    for (const side of [-1, 1]) {
      g.stroke(p(0, 2.25), p(side * 0.23, 1.58), 0.041, '#ffe096');
      g.stroke(p(side * 0.23, 1.58), p(0, 0.91), 0.041, '#ffb744');
    }
    g.stroke(p(0, 1.75), p(0, 0.41), 0.034, '#fff2c4');
  }
}

/** Three interleaved rows give the stones a staggered rise without one draw per slab. */
export function raiseStone(at: THREE.Vector3, delta: THREE.Vector3, layer: SpellLayer) {
  const span = delta.length();
  const count = Math.ceil(span / 1.5);
  const w = span / count;
  const yaw = -Math.atan2(delta.z, delta.x);
  const dust = new SpellGeometry();
  for (let row = 0; row < Math.min(count, 3); row++) {
    const g = new SpellGeometry();
    for (let i = row; i < count; i += 3) {
      const x = w * (i + 0.5);
      stonePanel(g, x, w, i);
      dust.piece(
        new THREE.RingGeometry(0.78, 1, 18)
          .rotateX(-Math.PI / 2)
          .scale(w * 0.58, 1, 0.23)
          .translate(x, 0.08, 0),
        '#ffd38e',
      );
      for (let j = 0; j < 5; j++)
        dust.piece(
          new THREE.IcosahedronGeometry(0.108)
            .scale(1.5, 1 + (j % 3), 1)
            .translate(x + w * (j - 2) * 0.19, 0.16 + 0.14 * ((j + i) % 3), j % 2 ? 0.123 : -0.123),
          '#c3a382',
        );
    }
    const slab = layer(at, g.build(), 0.85, (m, t) => {
      const u = THREE.MathUtils.clamp((t - row * 0.064) * 3.2, 0, 1);
      m.name = `vfx:wallOfStone:slab:${row}`;
      m.rotation.y = yaw;
      m.scale.y = 0.02 + 0.98 * (1 - (1 - u) ** 3) + 0.06 * Math.sin(u * Math.PI);
      m.material.opacity = 0.97 * (1 - THREE.MathUtils.smoothstep(t, 0.48, 1));
    });
    slab.blending = THREE.NormalBlending;
    slab.side = THREE.FrontSide;
  }
  layer(at, dust.build(), 0.68, (m, t, e) => {
    m.name = 'vfx:wallOfStone:dust';
    m.rotation.y = yaw;
    m.scale.set(1, 0.24 + e, 0.3 + 0.7 * e);
    m.material.opacity = 0.68 * (1 - t * t);
  }).blending = THREE.NormalBlending;
}
