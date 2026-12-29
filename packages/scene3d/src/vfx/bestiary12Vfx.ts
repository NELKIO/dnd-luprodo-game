import * as THREE from 'three';
import type { HighCast } from './highSpells';
import { crossLight, type SpellLayer } from './signatureSpells';
import { SpellGeometry, TAU } from './spellGeometry';
import { shower } from './spellShapes';
import { timedLayers } from './wave4aSpells';

export const BESTIARY12_VFX = new Set([
  'minotaurGore',
  'wraithLifeDrain',
  'wraithShadowStep',
  'gargoyleSwoop',
  'manticoreTailSpikes',
  'flameElementalTouch',
  'flameElementalFlare',
  'boneShardsVolley',
  'hydraAcidBreath',
  'deathKnightHellfireOrb',
  'chronoTimeBolt',
  'chronoTemporalStasis',
  'chronoRewind',
]);

const V = THREE.Vector3;
const forward = new V(0, 0, 1);
const up = new V(0, 1, 0);
const gold = '#ffc145',
  ivory = '#fff3bb',
  coral = '#ff4714',
  cyan = '#77fffb',
  indigo = '#7758f7';
const shard = (x: number, y: number, z: number) => new THREE.OctahedronGeometry().scale(x, y, z);
const ring = () => new THREE.TorusGeometry(1, 0.038, 5, 40).rotateX(-Math.PI / 2);

function clockFace() {
  const g = new SpellGeometry();
  g.piece(new THREE.TorusGeometry(1, 0.029, 5, 48), gold);
  g.piece(new THREE.TorusGeometry(0.78, 0.017, 4, 36), ivory);
  for (let j = 0; j < 24; j++) {
    const a = (TAU * j) / 24;
    g.piece(
      shard(j % 2 ? 0.057 : 0.134, 0.038, 0.04)
        .translate(0.91, 0, 0)
        .rotateZ(a),
      j % 2 ? ivory : gold,
    );
    if (j % 3 === 0) g.piece(new THREE.BoxGeometry(0.114, 0.12, 0.06).translate(1.05, 0, 0).rotateZ(a), gold);
  }
  return g.build();
}

/** Each timed layer owns one buffer. Delays, travel, impact and reverse motion share AnimeCombat's clock. */
export function paintBestiarySpell(cast: HighCast, paint: SpellLayer) {
  const { action, from, at } = cast;
  const layer = timedLayers(action, paint, cast.speed);
  const radius = THREE.MathUtils.clamp(Number.isFinite(cast.radius) ? (cast.radius ?? 3) : 3, 0.8, 12);
  const dir = at.clone().sub(from);
  if (dir.lengthSq() < 1e-8) dir.copy(forward);
  dir.normalize();
  const aim = new THREE.Quaternion().setFromUnitVectors(forward, dir);
  const side = new V(1, 0, 0).applyQuaternion(aim);
  function wave(center: THREE.Vector3, color: string, size: number, start: number) {
    layer(
      'shockwave',
      center,
      ring(),
      start,
      start + 0.46,
      (m, t, e) => {
        m.scale.setScalar(size * (0.09 + 0.91 * e));
        m.material.color.set(color);
        m.material.opacity = 0.85 * (1 - t);
      },
      false,
      true,
    );
  }
  function burst(center: THREE.Vector3, light: string, dark: string, size: number, start: number) {
    const g = new SpellGeometry();
    for (let i = 0; i < 32; i++) {
      const a = i * 2.4;
      g.piece(
        shard(0.036, 0.046, 0.132 + (i % 4) * 0.049)
          .translate(0, 0, 0.49 + (i % 5) * 0.07)
          .rotateX(0.91 * Math.sin(1.36 * i))
          .rotateY(a),
        i % 3 ? light : dark,
      );
    }
    layer('burst', center, g.build(), start, start + 0.57, (m, t, e) => {
      m.scale.setScalar(size * (0.04 + e));
      m.position.y = center.y + size * (0.3 * t - 0.42 * t * t);
      m.material.opacity = 1 - t * t;
    });
  }
  switch (action) {
    case 'minotaurGore': {
      const horns = new SpellGeometry();
      for (const s of [-1, 1]) {
        let prev = new V(s * 0.108, -0.23, -0.62);
        for (let i = 1; i <= 9; i++) {
          const u = i / 9;
          const v = new V(s * (0.108 + 0.444 * Math.sin(2.26 * u)), 0.951 * u * u - 0.23, u - 0.62);
          horns.stroke(prev, v, 0.134 - 0.013 * i, i < 4 ? gold : ivory);
          prev = v;
        }
      }
      layer('horns', from, horns.build(), 0, 0.32, (m, t, e) => {
        m.quaternion.copy(aim);
        m.position.lerpVectors(from, at, e).y += 0.68 * t * t - 0.27;
        m.rotateX(-t * 0.95);
        m.scale.setScalar(0.47 + 0.86 * e);
      });
      burst(at, ivory, '#bc532b', 1.21, 0.154);
      break;
    }
    case 'wraithLifeDrain': {
      // Soul fragments converge on the reaper, not the victim.
      for (let j = 0; j < 3; j++) {
        const trail = new SpellGeometry();
        for (let k = 0; k < 8; k++)
          trail.piece(shard(0.093 - 0.009 * k, 0.079, 0.153).translate(0, 0, k * 0.122), k < 2 ? cyan : '#6492da');
        const phase = (j * TAU) / 3;
        layer(
          `soul:${j}`,
          at,
          trail.build(),
          j * 0.077,
          0.54 + j * 0.077,
          (m, t) => {
            const offset = 0.453 * Math.sin(t * Math.PI);
            m.quaternion.copy(aim);
            m.position.lerpVectors(at, from, t).addScaledVector(side, offset * Math.sin(phase + t * 8)).y +=
              offset * Math.cos(phase + t * 8);
          },
          false,
          true,
        );
      }
      wave(from, cyan, 0.99, 0.428);
      break;
    }
    case 'wraithShadowStep': {
      for (const arrive of [false, true]) {
        const shroud = new SpellGeometry();
        for (let i = 0; i < 12; i++)
          shroud.piece(
            shard(0.096, 0.715 + 0.26 * Math.sin(i), 0.125)
              .rotateZ(-0.2)
              .translate(0.52, 0, 0)
              .rotateY((i * TAU) / 12),
            i % 3 ? '#28203f' : cyan,
          );
        const center = arrive ? at : from;
        layer(
          arrive ? 'emerge' : 'vanish',
          center,
          shroud.build(),
          arrive ? 0.218 : 0,
          arrive ? 0.74 : 0.41,
          (m, t) => {
            const u = arrive ? t : 1 - t;
            m.rotation.y = u * 4.5;
            m.scale.set(0.04 + u, 1.3 - u * 0.41, 0.04 + u);
            m.position.y = center.y + (arrive ? 0.853 : 0.19) * u;
          },
        );
      }
      break;
    }
    case 'gargoyleSwoop': {
      const wings = new SpellGeometry();
      for (const s of [-1, 1])
        for (let i = 0; i < 5; i++) {
          const tip = new V(s * (0.45 + i * 0.232), 0.053 * i * i, -0.67 + 0.03 * i);
          wings.stroke(new V(0, 0, 0.242), tip, 0.083, i % 2 ? '#a59da0' : gold);
          wings.stroke(tip, tip.clone().add(new V(0, 0, -0.59)), 0.032, ivory);
        }
      layer('dive', from, wings.build(), 0, 0.427, (m, t) => {
        m.position.lerpVectors(from, at, t).y += 1.46 * Math.sin(t * Math.PI);
        m.quaternion.copy(aim);
        m.rotateX((t - 0.5) * 1.6);
      });
      burst(at, '#897684', gold, 1.46, 0.38);
      wave(at, gold, 1.57, 0.4);
      break;
    }
    case 'manticoreTailSpikes': {
      for (let i = 0; i < 3; i++) {
        const start = i * 0.069;
        const spike = new SpellGeometry();
        spike.piece(shard(0.129, 0.129, 0.512), '#b26736');
        spike.piece(shard(0.096, 0.095, 0.251).translate(0, 0, 0.337), ivory);
        for (const s of [-1, 1]) spike.stroke(new V(), new V(0.137 * s, 0, -0.317), 0.046, gold);
        spike.piece(shard(0.051, 0.051, 0.69).translate(0, 0, -0.632), '#ff6345');
        const destination = cast.targets?.[i];
        const target = destination && destination.lengthSq() < 1e12 ? destination : at;
        const q = new THREE.Quaternion().setFromUnitVectors(
          forward,
          target.equals(from) ? dir : target.clone().sub(from).normalize(),
        );
        layer(`spike:${i}`, from, spike.build(), start, start + 0.341, (m, t) => {
          m.position.lerpVectors(from, target, t).addScaledVector(side, (i - 1) * 0.672 * Math.sin(Math.PI * t));
          m.position.y += 0.413 * Math.sin(Math.PI * t);
          m.quaternion.copy(q);
          m.rotateZ(t * 6);
        });
        burst(target, gold, '#e54428', 0.586, start + 0.32);
      }
      break;
    }
    case 'flameElementalTouch': {
      const streaks = new SpellGeometry();
      for (let i = -1; i <= 1; i++) {
        streaks.piece(
          new THREE.TorusGeometry(0.804 + i * 0.151, 0.061, 5, 16, 1.974).translate(0, -0.704, 0),
          i === 0 ? ivory : coral,
        );
      }
      layer(
        'searing-claws',
        at,
        streaks.build(),
        0,
        0.38,
        (m, _t, e) => {
          m.quaternion.copy(aim);
          m.rotateZ(1.56 - e * 2.15);
          m.scale.setScalar(0.42 + e * 0.728);
        },
        false,
        true,
      );
      burst(at, coral, gold, 0.91, 0.104);
      break;
    }
    case 'flameElementalFlare': {
      const plume = new SpellGeometry();
      for (let i = 0; i < 22; i++)
        plume.piece(
          shard(0.114, 0.332 + 0.221 * Math.sin(2.4 * i), 0.12)
            .rotateZ(-0.314)
            .translate(0.82, 0, 0)
            .rotateY((i * TAU) / 22),
          i % 3 ? coral : gold,
        );
      layer(
        'pyre',
        from,
        plume.build(),
        0,
        0.628,
        (m, t, e) => {
          m.rotation.y = t * 1.93;
          m.scale.set(radius * e, 0.173 + 2.617 * Math.sin(t * Math.PI), radius * e);
          m.position.y = from.y + 0.8 * t - 0.51;
        },
        false,
        true,
      );
      wave(from, gold, radius, 0);
      burst(from, coral, ivory, radius, 0.041);
      break;
    }
    case 'boneShardsVolley': {
      for (let j = 0; j < 2; j++) {
        const bones = new SpellGeometry();
        for (let i = 0; i < 17; i++) {
          const a = ((i + j * 0.5) * TAU) / 17;
          const len = 0.098 + (i % 4) * 0.018;
          bones.piece(
            shard(0.019, 0.025, len)
              .translate(0, 0, 0.822)
              .rotateX(0.137 * Math.cos(i))
              .rotateY(a),
            ivory,
          );
          bones.piece(
            shard(0.012, 0.015, 0.169)
              .translate(0, 0, 0.62)
              .rotateX(0.137 * Math.cos(i))
              .rotateY(a),
            indigo,
          );
        }
        layer(`shards:${j}`, from, bones.build(), j * 0.104, 0.51 + j * 0.104, (m, t) => {
          m.scale.setScalar(radius * (0.075 + 0.925 * t));
          m.position.y = from.y + 0.56 * Math.sin(t * Math.PI) - t * 0.47;
        });
      }
      wave(from, indigo, radius * 0.47, 0);
      break;
    }
    case 'hydraAcidBreath': {
      // Local +Z points down the cone. The presenter can supply a unit aim point rather than its end.
      const range = Number.isFinite(cast.radius) ? radius : THREE.MathUtils.clamp(from.distanceTo(at), 1, 12);
      const axis = dir.clone().setY(0);
      if (axis.lengthSq() < 1e-8) axis.copy(forward);
      axis.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(forward, axis);
      const end = from.clone().addScaledVector(axis, range);
      const jets = new SpellGeometry();
      for (let i = 0; i < 23; i++) {
        const x = 0.47 * Math.sin(i * 2.4),
          y = 0.126 * Math.cos(i * 2.4);
        jets.stroke(new V(), new V(x, y, 1), 0.008, i % 3 ? '#62e837' : '#ddff54');
        jets.piece(shard(0.015, 0.016, 0.068).translate(x * 0.91, y * 0.91, 0.91), ivory);
      }
      layer('cone', from, jets.build(), 0, 0.547, (m, t, e) => {
        m.quaternion.copy(q);
        m.scale.setScalar(range * (0.017 + 0.983 * e));
        m.material.opacity = 0.872 * (1 - t * t);
      });
      layer('acid-spray', end, shower(range * 0.41, 'acid'), 0.218, 0.823, (m, t, e) => {
        m.scale.setScalar(0.159 + e);
        m.position.y = end.y - 1.42 * t * t;
      });
      break;
    }
    case 'deathKnightHellfireOrb': {
      const sphere = new SpellGeometry();
      sphere.piece(new THREE.IcosahedronGeometry(0.422, 1), '#170e24');
      for (let j = 0; j < 4; j++)
        sphere.piece(new THREE.TorusGeometry(0.435, 0.037, 4, 16).rotateX(j * 0.812), j % 2 ? coral : '#cd43a4');
      layer('obsidian', from, sphere.build(), 0, 0.44, (m, t, e) => {
        m.position.lerpVectors(from, at, t).y += 1.23 * Math.sin(t * Math.PI);
        m.rotation.set(3 * t, 5 * t, 0);
        m.scale.setScalar(0.42 + e);
      });
      layer('necrotic-core', at, new THREE.IcosahedronGeometry(1, 1), 0.406, 0.874, (m, t, e) => {
        m.material.color.set('#361638');
        m.material.opacity = 0.768 * (1 - t);
        m.scale.setScalar(0.13 + e * radius * 0.623);
      });
      burst(at, coral, '#d451ff', radius, 0.406);
      wave(at, gold, radius, 0.415);
      break;
    }
    case 'chronoTimeBolt': {
      const bolt = new SpellGeometry();
      bolt.piece(shard(0.129, 0.133, 0.814), ivory);
      for (let j = 0; j < 5; j++)
        bolt.piece(
          new THREE.TorusGeometry(0.298 - j * 0.045, 0.027, 4, 9).translate(0, 0, -0.29 * j),
          j % 2 ? indigo : gold,
        );
      layer('time-bolt', from, bolt.build(), 0, 0.357, (m, t) => {
        m.position.lerpVectors(from, at, t);
        m.quaternion.copy(aim);
        m.rotateZ(4 * t);
      });
      layer(
        'time-flash',
        at,
        crossLight(gold),
        0.325,
        0.686,
        (m, t, e) => {
          m.scale.setScalar(0.178 + 0.743 * e);
          m.rotateZ(t * 0.724);
        },
        true,
        true,
      );
      break;
    }
    case 'chronoTemporalStasis': {
      const hands = new SpellGeometry();
      hands.stroke(new V(), new V(0, 0.758, 0), 0.052, ivory);
      hands.stroke(new V(), new V(0.456, 0.17, 0), 0.066, gold);
      hands.piece(shard(0.132, 0.132, 0.071), cyan);
      for (const dial of [true, false])
        layer(dial ? 'freeze-ring' : 'hands', at, dial ? clockFace() : hands.build(), 0, 1.145, (m, t, e) => {
          const turn = Math.min(t / 0.358, 1);
          m.rotation.set(-0.76, 0, (dial ? -2.04 : TAU) * (1 - turn) ** 2);
          m.scale.setScalar(0.24 + 1.068 * e);
          m.material.opacity = 0.976;
        });
      wave(at, cyan, 1.464, 0.401);
      break;
    }
    case 'chronoRewind': {
      const glass = new SpellGeometry();
      for (const s of [-1, 1]) {
        glass.piece(new THREE.TorusGeometry(0.443, 0.054, 6, 24).rotateX(Math.PI / 2).translate(0, s * 0.676, 0), gold);
        glass.piece(
          new THREE.ConeGeometry(0.382, 0.604, 12).rotateX(s > 0 ? Math.PI : 0).translate(0, s * 0.337, 0),
          s > 0 ? cyan : ivory,
        );
        glass.stroke(new V(s * 0.443, -0.69, 0), new V(s * 0.443, 0.69, 0), 0.034, gold);
      }
      layer('hourglass', from, glass.build(), 0, 0.906, (m, t, e) => {
        m.rotation.z = -Math.PI * e;
        m.scale.setScalar(0.132 + Math.sin(Math.PI * t));
      });
      layer(
        'reverse-sand',
        from,
        shower(1.64, 'motes'),
        0,
        0.823,
        (m, t) => {
          m.scale.setScalar(1.16 - 1.14 * t);
          m.position.y = from.y - 1.41 + 1.51 * t;
          m.rotation.y = -5.4 * t;
        },
        false,
        true,
      );
      layer('rewind', from, clockFace(), 0, 0.816, (m, t) => {
        m.quaternion.setFromAxisAngle(up, -t * TAU);
        m.rotateX(-Math.PI / 2);
        m.scale.setScalar(1.789 - 1.648 * t);
      });
      burst(from, gold, cyan, 1.24, 0.686);
      break;
    }
  }
}
