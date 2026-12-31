/**
 * Атмосферное движение кадра: трава у стен качается на ветру (вершинный шейдер), пылинки в закатном свете,
 * редкие листья, птицы кружат над крышами, свечи и костёр. Всё дёшево: трава — один инстанс-меш, птицы — один,
 * частицы — общая система.
 */
import * as THREE from 'three';
import type { DecorResult } from './decor';
import { buildGroundDecals } from './groundDecals';
import type { MaterialFactory, MaterialKind } from './materials/palette';
import { PALETTE } from './materials/palette';
import { spireAtmospheres } from './spireSetDressing';
import { type FlameHandle, torchFlame } from './vfx/fire';
import type { ParticleSystem } from './vfx/particles';

/** Batch local weather into one camera-facing sheet per mote. No emitter handles or
 * particle-pool pressure; a closed sluice removes the entire column immediately. */
export function fieldAir(kind: 'rain' | 'petals' | 'fog' | 'light', seeds: number[], clock: THREE.IUniform<number>) {
  const geo = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry();
  geo.setIndex(plane.index);
  geo.setAttribute('position', plane.attributes.position as THREE.BufferAttribute);
  geo.setAttribute('uv', plane.attributes.uv as THREE.BufferAttribute);
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
  geo.instanceCount = seeds.length / 4;
  plane.dispose();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: clock },
    defines: { [kind.toUpperCase()]: 1 },
    vertexShader: `uniform float time; attribute vec4 seed; varying vec2 v;
      void main(){
        v = uv*2.-1.;
        vec3 p=seed.xyz;
        vec2 span;
        #ifdef RAIN
          p.y+=.21+4.5*fract(seed.w-time*1.6); span=vec2(.045,.42);
        #elif defined(PETALS)
          p.y+=.1+1.6*fract(seed.w-time*.27); p.x+=.12*sin(time*1.8+seed.w*27.);
          span=vec2(.13,.065+.05*cos(time*3.+seed.w*17.));
        #elif defined(FOG)
          p.y+=.34+.16*sin(seed.w*19.+time*.27); p.x+=1.2*sin(time*.18+seed.w*23.);
          span=vec2(6.+seed.w*5.,.65+seed.w*.55);
        #else
          p.y+=3.; span=vec2(.56+seed.w*1.25,6.);
        #endif
        vec4 mv = modelViewMatrix*vec4(p,1.);
        #ifdef LIGHT
          mv.xyz+=mat3(modelViewMatrix)*vec3(0.,position.y*span.y,0.);
          mv.x+=position.x*span.x;
        #else
          mv.xy+=position.xy*span;
        #endif
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `varying vec2 v;
      void main(){
        #ifdef RAIN
          gl_FragColor=vec4(.57,.84,1.,.5*(1.-abs(v.y)));
        #elif defined(PETALS)
          if(dot(v,v)>1.) discard;
          gl_FragColor=vec4(1.,.52,.71,.96);
        #elif defined(FOG)
          gl_FragColor=vec4(.63,.78,.87,.21*max(0.,1.-dot(v,v)));
        #else
          gl_FragColor=vec4(1.,.66,.19,.16*(1.-abs(v.x))*(1.-v.y));
        #endif
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `field:${kind}`;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

export interface Atmosphere {
  group: THREE.Group;
  flames: FlameHandle[];
  update(t: number, dt: number): void;
  dispose(): void;
}

/** Пучок травы: три скрещённых сужающихся листа, высота 1 (масштаб — на инстанс). */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const base = new THREE.Color('#3c4a22');
  const tip = new THREE.Color('#a9a457');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI + (i % 2) * 0.3;
    const lean = 0.12 + (i % 3) * 0.06;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const w = 0.06;
    const h = 0.75 + (i % 3) * 0.15;
    const lx = Math.cos(a + 1.2) * lean;
    const lz = Math.sin(a + 1.2) * lean;
    const p0 = [-c * w, 0, -s * w];
    const p1 = [c * w, 0, s * w];
    const p2 = [lx, h, lz];
    for (const p of [p0, p1, p2]) pos.push(p[0] as number, p[1] as number, p[2] as number);
    // Нормаль вверх-вбок: трава освещается мягко с обеих сторон.
    for (let k = 0; k < 3; k++) nor.push(0, 1, 0);
    for (const cc of [base, base, tip]) col.push(cc.r, cc.g, cc.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Ветер в вершинах (верх качается сильнее), фаза — от положения инстанса. */
function addSway(mat: THREE.Material, uTime: { value: number }, amp: number): void {
  const m = mat as THREE.MeshStandardMaterial;
  if (
    !(
      m.isMeshStandardMaterial ||
      (m as unknown as THREE.MeshToonMaterial).isMeshToonMaterial ||
      (m as unknown as THREE.MeshLambertMaterial).isMeshLambertMaterial
    )
  )
    return;
  const prev = m.onBeforeCompile;
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}:scene3d-sway-${amp}`;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uWindTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3( 0.0 );
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float k = transformed.y * transformed.y;
          float ph = ip.x * 0.7 + ip.z * 0.4;
          transformed.x += sin( uWindTime * 1.7 + ph ) * ${amp.toFixed(3)} * k;
          transformed.z += sin( uWindTime * 1.3 + ph * 1.3 ) * ${(amp * 0.6).toFixed(3)} * k;
        }`,
      );
  };
  m.needsUpdate = true;
}

export function createAtmosphere(
  ps: ParticleSystem,
  mats: MaterialFactory,
  decor: DecorResult,
  bounds: { w: number; d: number },
  opts: { lights: boolean; onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void },
): Atmosphere {
  const group = new THREE.Group();
  group.name = 'atmosphere';
  // The tower has its own moving air, without outdoor leaves, birds or emitters.
  const spire = spireAtmospheres.get(mats);
  if (spire) return { group, flames: [], update: spire, dispose: () => group.removeFromParent() };
  const uTime = { value: 0 };
  const disposables: { dispose(): void }[] = [];

  // Трава.
  if (decor.grass.length) {
    const geo = tuftGeometry();
    const mat = mats.get({
      kind: 'foliage',
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.95,
      key: 'atmo.grass',
    });
    addSway(mat, uTime, 0.12);
    const mesh = new THREE.InstancedMesh(geo, mat, decor.grass.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    const tones = [new THREE.Color('#ffffff'), new THREE.Color('#d8c890'), new THREE.Color('#b8d09a')];
    const upAxis = new THREE.Vector3(0, 1, 0);
    decor.grass.forEach((g, i) => {
      q.setFromAxisAngle(upAxis, g.tone * 12.3);
      s.set(g.s * 0.55, g.s * 0.5, g.s * 0.55);
      p.set(g.x, g.y, g.z);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.copy(tones[Math.floor(g.tone * 3) % 3] as THREE.Color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'atmo:grass';
    mesh.computeBoundingSphere();
    group.add(mesh);
    disposables.push(mesh, geo);
  }

  // Камешки и сколы на плитах: один инстанс-меш, тона известняка и кирпича.
  if (decor.pebbles.length) {
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    geo.translate(0, 0.25, 0);
    const mat = mats.get({ kind: 'stone', color: '#ffffff', roughness: 0.9, key: 'atmo.pebbles' });
    const mesh = new THREE.InstancedMesh(geo, mat, decor.pebbles.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    const tones = ['#d9bf93', '#bfa47c', '#a88d6a', '#c98f63', '#8f8170'];
    decor.pebbles.forEach((pb, i) => {
      q.setFromEuler(e.set(pb.tone * 3, pb.tone * 17, pb.tone * 7));
      sc.set(pb.s * (1 + pb.tone * 0.6), pb.s * 0.45, pb.s);
      p.set(pb.x, pb.y - pb.s * 0.08, pb.z);
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(tones[Math.floor(pb.tone * tones.length) % tones.length] as string));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'atmo:pebbles';
    mesh.computeBoundingSphere();
    group.add(mesh);
    disposables.push(mesh, geo);
  }

  // Пятна на плитах.
  if (decor.decals.length) {
    const d = buildGroundDecals(decor.decals, mats);
    group.add(d.mesh);
    disposables.push(d);
  }

  // Пылинки в закатном свете над двором.
  const ambientEmitters = [
    ps.emit(
      {
        layer: 'add',
        rate: 9,
        burst: 80,
        life: [7, 12],
        dir: new THREE.Vector3(0.4, 0.3, 0.2),
        spread: 1.2,
        speed: [0.05, 0.18],
        radius: Math.max(bounds.w, bounds.d) * 0.45,
        color0: '#ffe4b0',
        color1: '#ffc880',
        size: [0.045, 0.03],
        alpha: 0.55,
        duration: Number.POSITIVE_INFINITY,
        swirl: 0.02,
      },
      new THREE.Vector3(bounds.w / 2, 2.6, bounds.d / 2),
    ),
    // Редкие листья с плюща.
    ps.emit(
      {
        layer: 'alpha',
        rate: 1.4,
        life: [5, 8],
        dir: new THREE.Vector3(0.3, -1, 0.2),
        spread: 0.6,
        speed: [0.25, 0.5],
        radius: Math.max(bounds.w, bounds.d) * 0.45,
        shape: 'disk',
        drag: 0.3,
        color0: '#6d7a34',
        color1: '#8a6a30',
        size: [0.07, 0.06],
        alpha: 0.9,
        duration: Number.POSITIVE_INFINITY,
        swirl: 0.05,
      },
      new THREE.Vector3(bounds.w / 2, 6, bounds.d / 2),
    ),
  ];

  // Огоньки декора: свечи (без света), костёр (со светом).
  const flames: FlameHandle[] = [];
  // Тёплое пятно света над свечами оссуария: один источник на всю группу (склеп в тени северной стены).
  const candles = decor.flames.filter((f) => f.size === 'candle');
  if (candles.length && opts.lights) {
    const c = candles.reduce((a, f) => a.add(new THREE.Vector3(f.at.x, f.at.y, f.at.z)), new THREE.Vector3());
    c.divideScalar(candles.length);
    const glow = new THREE.PointLight('#ffb36a', 3.2, 7.5, 1.6);
    glow.position.set(c.x, c.y + 1.1, c.z);
    glow.name = 'atmo:candle-glow';
    group.add(glow);
    let ph = 0;
    flames.push({
      emitters: [],
      light: glow,
      update(t) {
        ph = t;
        glow.intensity = 3.2 * (0.9 + 0.1 * Math.sin(ph * 7.3) * Math.sin(ph * 3.1 + 1));
      },
      stop() {
        glow.parent?.remove(glow);
        glow.dispose();
      },
    });
  }
  decor.flames.forEach((f, i) => {
    const at = new THREE.Vector3(f.at.x, f.at.y, f.at.z);
    if (f.size === 'candle') {
      const e = ps.emit(
        {
          layer: 'add',
          rate: 10,
          life: [0.25, 0.4],
          dir: new THREE.Vector3(0, 1, 0),
          spread: 0.1,
          speed: [0.15, 0.3],
          radius: 0.01,
          color0: '#fff0b0',
          color1: '#ff7a20',
          size: [0.07, 0.02],
          alpha: 1,
          duration: Number.POSITIVE_INFINITY,
        },
        at,
      );
      flames.push({ emitters: [e], light: null, update() {}, stop: () => e.stop() });
    } else {
      const h = torchFlame(ps, at, opts.lights, i * 1.7);
      // Костёр крупнее.
      const big = ps.emit(
        {
          layer: 'add',
          rate: 55,
          life: [0.4, 0.8],
          dir: new THREE.Vector3(0, 1, 0),
          spread: 0.3,
          speed: [0.6, 1.2],
          radius: 0.22,
          shape: 'disk',
          color0: '#ffe08a',
          color1: '#c2340c',
          size: [0.38, 0.08],
          alpha: 0.9,
          duration: Number.POSITIVE_INFINITY,
        },
        at,
      );
      h.emitters.push(big);
      if (h.light) {
        h.light.distance = 10;
        group.add(h.light);
      }
      flames.push(h);
    }
  });

  // Птицы над крышами.
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [0, 0, 0.15, -0.55, 0.12, -0.1, 0, 0, -0.1, 0, 0, 0.15, 0, 0, -0.1, 0.55, 0.12, -0.1],
      3,
    ),
  );
  birdGeo.computeVertexNormals();
  // Силуэты: материал из фабрики (вид `prop`, хук скина), почти чёрный при любом освещении.
  const birdMat = mats.get({
    kind: 'prop',
    color: '#241c26',
    roughness: 1,
    side: THREE.DoubleSide,
    key: 'scene3d.birds',
  });
  const BIRDS = 7;
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, BIRDS);
  birds.frustumCulled = false;
  birds.name = 'atmo:birds';
  group.add(birds);
  opts.onMesh?.('prop', birds);
  disposables.push(birds, birdGeo);
  const birdM = new THREE.Matrix4();
  const birdQ = new THREE.Quaternion();
  const birdS = new THREE.Vector3();
  const birdP = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  return {
    group,
    flames,
    update(t, dt) {
      uTime.value = t;
      for (const f of flames) f.update(t);
      for (let i = 0; i < BIRDS; i++) {
        const r = 26 + (i % 3) * 7;
        const sp = 0.12 + (i % 4) * 0.02;
        const a = t * sp + i * 0.9;
        birdP.set(
          bounds.w / 2 + Math.cos(a) * r,
          19 + (i % 3) * 3 + Math.sin(t * 0.7 + i) * 0.8,
          bounds.d / 2 + Math.sin(a) * r,
        );
        birdQ.setFromAxisAngle(up, -a);
        const flap = 0.35 + 0.65 * Math.abs(Math.sin(t * 6 + i * 1.3));
        birdS.set(1.1, flap * 1.6, 1.1);
        birdM.compose(birdP, birdQ, birdS);
        birds.setMatrixAt(i, birdM);
      }
      birds.instanceMatrix.needsUpdate = true;
      void dt;
    },
    dispose() {
      for (const e of ambientEmitters) e.stop();
      for (const f of flames) f.stop();
      for (const d of disposables) d.dispose();
      void PALETTE;
    },
  };
}
