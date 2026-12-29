import * as THREE from 'three';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';

// Authored in units of visual height, not collider radius. The first three bosses use
// shared KayKit portraits; key by creature template, never by portrait or spawn id.
const signatures = {
  astralDreadKnight: ['blades', '#98eaff', '#a16cff'],
  frostGiantJarlkyn: ['ice', '#ccfaff', '#469cff'],
  eclipseGrandWarlock: ['eclipse', '#ffbc4c', '#ba69ff'],
  youngObsidianDragon: ['obsidian', '#ff6321', '#ffc949'],
  hornedAbyssalFiend: ['barbs', '#ff3524', '#ff943b'],
  arcaneArchon: ['sun', '#79eeff', '#ffcb57'],
  archmageOfEclipse: ['eclipse', '#d080ff', '#ffa448'],
  titanIronGolem: ['furnace', '#ff8b24', '#ffe583'],
  stormTempestGiant: ['storm', '#9cfcff', '#549aff'],
  vampireDreadLord: ['blood', '#ff2a5c', '#ffb17a'],
  starspawnBeholder: ['eyes', '#bb64ff', '#ffce67'],
  adultCrimsonDragon: ['embers', '#ff3b0f', '#ffdd65'],
  solarSeraph: ['sun', '#ffdd5f', '#fff4bd'],
  dreadLichSovereign: ['souls', '#5bffdc', '#bc79ff'],
  abyssalBalorOverlord: ['hellfire', '#ff4a1f', '#ffd13b'],
  imperialEclipseEmperor: ['eclipse', '#ffce50', '#ff73d5'],
  ancientMagmaWyrm: ['embers', '#ff4212', '#ffcc43'],
  eclipseArchlich: ['souls', '#78ffdc', '#a573ff'],
  pitFiendSovereign: ['hellfire', '#ff310d', '#ff981b'],
  astralStarTitan: ['stars', '#a3f6ff', '#fff1aa'],
  bladeOfDisasterToken: ['stars', '#ffbe50', '#d999ff'],
  wraithReaper: ['wisps', '#94ffff', '#4d8eb7'],
  flameElemental: ['embers', '#ff7515', '#ffdf66'],
  trollRegenerator: ['wisps', '#69ff99', '#2bc680'],
  boneGolem: ['souls', '#b26bff', '#ffbe5a'],
  abyssalHydra: ['venom', '#c4ff47', '#29c880'],
  deathKnightMarshal: ['blood', '#ff2442', '#ff734d'],
  chronoArchon: ['stars', '#98bcff', '#ffdc72'],
  polyIronGolem: ['furnace', '#ff8b24', '#ffe583'],
  polyStormGiant: ['storm', '#9cfcff', '#549aff'],
  polyFireGiant: ['embers', '#ff5718', '#ffd34e'],
  polyAdultGoldDragon: ['embers', '#ffbe30', '#fff4bd'],
  polyAdultRedDragon: ['embers', '#ff3b0f', '#ffdd65'],
} as const;

const V = THREE.Vector3;
const polar = (a: number, r: number, y: number) => new V(Math.cos(a) * r, y, Math.sin(a) * r);

/** One unlit colour batch per boss, outside shadow/ink passes. Owned by the animator,
 * not by the palette or the shared rig. No lights, textures, timers or frame allocations. */
export function legendaryAura(parent: THREE.Object3D, id: string, height: number) {
  if (!Object.hasOwn(signatures, id)) return;
  const [kind, light, trim] = signatures[id as keyof typeof signatures];
  const g = new SpellGeometry();
  const floating =
    kind === 'embers' || kind === 'furnace' || kind === 'obsidian' || kind === 'barbs' || kind === 'hellfire';
  const vertical = kind === 'blood' || kind === 'sun' || kind === 'eclipse';
  let y = 0.56;
  let spin = 0.46;
  if (kind === 'wisps' || kind === 'venom') {
    const acid = kind === 'venom';
    y = acid ? 0.15 : 0.32;
    spin = acid ? -0.31 : 0.61;
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      const r = acid ? 0.49 : 0.3;
      const h = (i % 3) * 0.07;
      let prev = polar(a, r, h);
      for (let j = 1; j <= 5; j++) {
        const p = polar(a + 0.09 * j, r + 0.035 * Math.sin(j), h + j * (acid ? 0.01 : 0.039));
        g.stroke(prev, p, 0.016 - j * 0.0025, j < 3 ? light : trim);
        prev = p;
      }
      g.piece(
        new THREE.OctahedronGeometry().scale(0.013, 0.031, 0.013).translate(prev.x, prev.y + 0.05, prev.z),
        light,
      );
    }
  } else if (kind === 'stars') {
    const blade = id === 'bladeOfDisasterToken';
    spin = blade ? -0.83 : 0.27;
    y = blade ? 0.4 : 0.53;
    for (let i = 0; i < 18; i++) {
      const p = polar(i * 2.4, (blade ? 0.15 : 0.34) + 0.024 * (i % 5), ((i % 7) - 3) * 0.115);
      const size = i % 3 ? 0.017 : 0.034;
      g.piece(new THREE.OctahedronGeometry().scale(0.009, size, 0.009).translate(p.x, p.y, p.z), i % 2 ? trim : light);
      if (i % 3 === 0) g.piece(new THREE.OctahedronGeometry().scale(size, 0.008, size).translate(p.x, p.y, p.z), light);
    }
  } else if (floating) {
    const furnace = kind === 'furnace';
    spin = furnace ? 0 : 0.36;
    y = furnace ? 1.04 : 0.2;
    for (let i = 0; i < (furnace ? 14 : 32); i++) {
      const p = furnace
        ? new V((i % 2 ? 1 : -1) * 0.262 + 0.037 * Math.sin(i * 1.7), (0.17 * i) / 14, -0.05 + 0.04 * Math.sin(i))
        : polar(i * 2.39996, 0.31 + 0.053 * (i % 5), ((i * 0.37) % 1) * 0.64);
      g.piece(
        new THREE.OctahedronGeometry()
          .scale(0.012, 0.019 + 0.009 * (i % 3), 0.012)
          .rotateZ(0.41 * Math.sin(i))
          .translate(p.x, p.y, p.z),
        i % 3 ? light : trim,
      );
    }
    // Dragon glass, hooked chain links and a broken pyre keep the infernal silhouettes distinct.
    if (kind === 'obsidian' || kind === 'barbs' || kind === 'hellfire') {
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        if (kind === 'obsidian') {
          g.piece(
            new THREE.OctahedronGeometry()
              .scale(0.034, 0.095, 0.04)
              .rotateZ(-0.41)
              .translate(0.43, 0.1 + (i % 3) * 0.11, 0)
              .rotateY(a),
            '#694682',
          );
        } else if (kind === 'barbs') {
          g.piece(
            new THREE.TorusGeometry(0.062, 0.013, 4, 6)
              .scale(1.7, 0.72, 1)
              .rotateY(Math.PI / 2)
              .translate(0.36, 0.21, 0)
              .rotateY(a),
            trim,
          );
          g.piece(
            new THREE.OctahedronGeometry().scale(0.022, 0.079, 0.024).rotateZ(0.49).translate(0.36, 0.14, 0).rotateY(a),
            light,
          );
        } else {
          g.piece(
            new THREE.TorusGeometry(0.48, 0.014, 4, 7, 0.55)
              .rotateX(-Math.PI / 2)
              .rotateY(a)
              .translate(0, -0.07, 0),
            light,
          );
          g.piece(
            new THREE.OctahedronGeometry().scale(0.031, 0.13, 0.034).rotateX(0.36).translate(0.48, 0.03, 0).rotateY(a),
            trim,
          );
        }
      }
    }
  } else if (kind === 'storm') {
    y = 0.73;
    spin = -0.65;
    for (let j = 0; j < 3; j++) {
      const a = (j * TAU) / 3;
      let prev = polar(a, 0.35, 0);
      for (let i = 1; i <= 9; i++) {
        const p = polar(a + i * 0.175, 0.39 + 0.044 * Math.sin(i * 4.3 + j), 0.084 * Math.sin(i * 2.1 + j));
        g.stroke(prev, p, 0.011, i % 3 ? light : trim);
        if (i === 4 || i === 7) g.stroke(p, polar(a + i * 0.175 + 0.11, 0.48, p.y - 0.11), 0.007, light);
        prev = p;
      }
    }
  } else if (vertical) {
    y = kind === 'eclipse' ? 0.77 : 0.7;
    spin = kind === 'blood' ? -0.32 : 0.29;
    const r = kind === 'sun' ? 0.33 : 0.305;
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      g.piece(new THREE.TorusGeometry(r, 0.009, 4, 4, 0.37).rotateZ(a), i % 3 ? light : trim);
      const size = i % 3 ? 0.035 : 0.083;
      g.piece(
        new THREE.OctahedronGeometry()
          .scale(size, 0.019, 0.014)
          .translate(r + size * 0.9, 0, 0)
          .rotateZ(a),
        i % 3 ? trim : light,
      );
      if (kind === 'eclipse' && !(i % 2))
        g.piece(new THREE.TorusGeometry(r + 0.058, 0.006, 4, 5, 0.63).rotateZ(a - 0.28), trim);
    }
  } else {
    const blades = kind === 'blades';
    const ice = kind === 'ice';
    const eyes = kind === 'eyes';
    y = ice ? 0.66 : blades ? 0.54 : eyes ? 0.33 : 0.4;
    const count = blades ? 4 : ice ? 9 : 6;
    const r = eyes ? 0.46 : ice ? 0.43 : 0.39;
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      const lift = 0.065 * Math.sin(a * 2.4);
      const length = blades ? 0.21 : ice ? 0.15 : 0.064;
      g.piece(
        new THREE.OctahedronGeometry()
          .scale(eyes ? 0.071 : 0.033, length, 0.022)
          .rotateZ(ice ? -0.36 : 0)
          .translate(r, lift, 0)
          .rotateY(a),
        light,
      );
      if (blades) {
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.109, 0.024, 0.03)
            .translate(r, lift + 0.135, 0)
            .rotateY(a),
          trim,
        );
        g.piece(
          new THREE.OctahedronGeometry()
            .scale(0.018, 0.065, 0.018)
            .translate(r, lift + 0.213, 0)
            .rotateY(a),
          trim,
        );
      } else if (!ice) {
        g.piece(
          new THREE.TorusGeometry(0.092, 0.009, 4, 4)
            .scale(1, eyes ? 0.6 : 1.28, 1)
            .translate(r, lift, 0)
            .rotateY(a),
          trim,
        );
      }
      g.piece(
        new THREE.TorusGeometry(r, 0.007, 4, 5, (TAU / count) * 0.67)
          .rotateX(-Math.PI / 2)
          .rotateY(a + 0.12)
          .translate(0, lift - length - 0.04, 0),
        trim,
      );
    }
  }
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.83,
    depthWrite: false,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(g.build(), mat);
  mesh.name = `legendary:${id}:${kind}`;
  parent.add(mesh);
  const phase = id.length * 0.7;
  const update = (t: number, alive: boolean) => {
    mesh.visible = alive;
    if (!alive) return;
    const pulse = Math.sin(phase + t * 1.82);
    const lift = floating ? 0.06 * Math.sin(t * 1.25 + phase) : 0.016 * pulse;
    mesh.position.set(0, height * (y + lift), vertical ? -0.215 * height : 0);
    mesh.rotation.set(vertical ? 0.08 : 0, vertical ? 0 : t * spin, vertical ? t * spin : 0);
    mesh.scale.setScalar(height * (1 + 0.026 * pulse));
    mat.opacity = kind === 'storm' ? 0.58 + 0.34 * Math.sin(5.3 * t) ** 4 : 0.81 + 0.12 * pulse;
  };
  update(0, true);
  return {
    update,
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
