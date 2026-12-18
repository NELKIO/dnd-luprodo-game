/**
 * Стол и всё, что вокруг макета: деревянная столешница (Poly Haven PBR), лоток для костей с сукном, лист
 * персонажа, книги правил, свеча (мерцающий свет и пламя), кружка с паром, монетки; комната за столом —
 * тёмная, с размытыми огнями (боке) и пылинками в свете лампы. Свет: лампа над столом (тени), свеча, холодный
 * контровой из «окна», окружение RoomEnvironment для бликов на костях.
 */
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Assets } from './assets';
import { mulberry32 } from './dice/sim';
import { BOARD_MARGIN, TABLE_Y } from './diorama';
import { paintBookCover, paintCharacterSheet, paintFelt, paintFlame, paintPages, paintSoftDot } from './paint';

/** Лоток для костей: центр на столе и половины внутренних размеров (дно — `TABLE_Y + floor`). */
export const TRAY = { x: -14.5, z: 5, halfW: 7.5, halfD: 5, wall: 1.7, floor: 0.25 };

export interface TableScene {
  group: THREE.Group;
  /** Группа лотка: локальные координаты физики костей (дно — y = 0). */
  tray: THREE.Group;
  lights: { lamp: THREE.SpotLight; candle: THREE.PointLight };
  update(t: number, dt: number): void;
  /** Перерисовать лист персонажа (выбран другой герой). */
  setSheet(c: Creature | undefined): void;
  dispose(): void;
}

export async function buildTable(
  ctx: { renderer: THREE.WebGLRenderer; scene: THREE.Scene },
  assets: Assets,
  boardSize: { w: number; d: number },
): Promise<TableScene> {
  const group = new THREE.Group();
  group.name = 's5.table';
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const rnd = mulberry32(77);
  const cx = boardSize.w / 2;
  const cz = boardSize.d / 2;

  // ─── Столешница ──────────────────────────────────────────────────────────
  const T = { x0: cx - 58, x1: cx + 58, z0: cz - 48, z1: cz + 50 };
  const tw = T.x1 - T.x0;
  const td = T.z1 - T.z0;
  const pbr = await assets.pbr('brown_planks_03');
  const woodMat = own(
    new THREE.MeshStandardMaterial({ color: pbr ? '#d9b48a' : '#6e4a2c', roughness: 0.62, metalness: 0 }),
  );
  if (pbr) {
    for (const t of [pbr.map, pbr.normalMap, pbr.arm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(tw / 26, td / 26);
    }
    woodMat.map = pbr.map;
    woodMat.normalMap = pbr.normalMap;
    woodMat.normalScale.set(0.6, 0.6);
    woodMat.roughnessMap = pbr.arm;
    woodMat.aoMap = pbr.arm;
    woodMat.aoMapIntensity = 0.6;
  }
  const topGeo = own(new THREE.BoxGeometry(tw, 3, td));
  const top = new THREE.Mesh(topGeo, woodMat);
  top.position.set((T.x0 + T.x1) / 2, TABLE_Y - 1.5, (T.z0 + T.z1) / 2);
  top.receiveShadow = true;
  top.name = 's5.tabletop';
  group.add(top);

  // Сукно-подложка под планшетом (тёмно-зелёный войлок чуть шире поля).
  const matFelt = own(paintFelt('#203a2b', 8));
  matFelt.repeat.set(6, 6);
  const underMat = own(new THREE.MeshStandardMaterial({ map: matFelt, roughness: 1 }));
  const under = new THREE.Mesh(
    own(new THREE.BoxGeometry(boardSize.w + BOARD_MARGIN * 2 + 5, 0.12, boardSize.d + BOARD_MARGIN * 2 + 5)),
    underMat,
  );
  under.position.set(cx, TABLE_Y + 0.06, cz);
  under.rotation.y = 0.012;
  under.receiveShadow = true;
  group.add(under);

  // ─── Лоток для костей ────────────────────────────────────────────────────
  const tray = new THREE.Group();
  tray.name = 's5.tray';
  const trayRoot = new THREE.Group();
  trayRoot.position.set(TRAY.x, TABLE_Y, TRAY.z);
  trayRoot.rotation.y = 0.06;
  group.add(trayRoot);
  tray.position.y = TRAY.floor;
  trayRoot.add(tray);
  const feltTex = own(paintFelt('#5b1620', 12));
  feltTex.repeat.set(3, 2);
  const trayFelt = own(new THREE.MeshStandardMaterial({ map: feltTex, roughness: 1, color: '#ffffff' }));
  const trayWood = own(new THREE.MeshStandardMaterial({ color: '#3a2416', roughness: 0.55, metalness: 0.05 }));
  if (pbr) {
    trayWood.map = pbr.map;
    trayWood.normalMap = pbr.normalMap;
    trayWood.color.set('#7a5a40');
  }
  const floorMesh = new THREE.Mesh(own(new THREE.BoxGeometry(TRAY.halfW * 2, TRAY.floor, TRAY.halfD * 2)), trayFelt);
  floorMesh.position.y = TRAY.floor / 2;
  floorMesh.receiveShadow = true;
  trayRoot.add(floorMesh);
  const wt = 0.7;
  for (const [sx, sz, w, d] of [
    [0, TRAY.halfD + wt / 2, TRAY.halfW * 2 + wt * 2, wt],
    [0, -TRAY.halfD - wt / 2, TRAY.halfW * 2 + wt * 2, wt],
    [TRAY.halfW + wt / 2, 0, wt, TRAY.halfD * 2],
    [-TRAY.halfW - wt / 2, 0, wt, TRAY.halfD * 2],
  ] as [number, number, number, number][]) {
    const wall = new THREE.Mesh(own(new THREE.BoxGeometry(w, TRAY.wall, d)), trayWood);
    wall.position.set(sx, TRAY.wall / 2, sz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    trayRoot.add(wall);
  }

  // ─── Лист персонажа и карандаш ───────────────────────────────────────────
  const sheetGeo = own(new THREE.PlaneGeometry(12.6, 17.2, 12, 16));
  {
    // Лёгкий изгиб: дальний правый угол приподнят.
    const p = sheetGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / 6.3;
      const y = p.getY(i) / 8.6;
      const lift = Math.max(0, x + y - 1.2) ** 2 * 0.9 + Math.max(0, -y - 0.85) * 0.4;
      p.setZ(i, lift);
    }
    sheetGeo.computeVertexNormals();
  }
  let sheetTex = paintCharacterSheet(undefined);
  const sheetMat = own(new THREE.MeshStandardMaterial({ map: sheetTex, roughness: 0.92, side: THREE.DoubleSide }));
  const sheet = new THREE.Mesh(sheetGeo, sheetMat);
  sheet.rotation.x = -Math.PI / 2;
  sheet.rotation.z = Math.PI - 0.22;
  sheet.position.set(cx + 27.5, TABLE_Y + 0.05, cz - 21);
  sheet.receiveShadow = true;
  sheet.castShadow = true;
  group.add(sheet);
  const pencil = new THREE.Group();
  const pBody = new THREE.Mesh(
    own(new THREE.CylinderGeometry(0.38, 0.38, 10, 6)),
    own(new THREE.MeshStandardMaterial({ color: '#d8a82b', roughness: 0.5 })),
  );
  const pTip = new THREE.Mesh(
    own(new THREE.ConeGeometry(0.38, 1.3, 6)),
    own(new THREE.MeshStandardMaterial({ color: '#e8c9a0', roughness: 0.8 })),
  );
  pTip.position.y = 5.65;
  const pRub = new THREE.Mesh(
    own(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 10)),
    own(new THREE.MeshStandardMaterial({ color: '#d87a8a', roughness: 0.9 })),
  );
  pRub.position.y = -5.45;
  pencil.add(pBody, pTip, pRub);
  pencil.rotation.set(Math.PI / 2, 0, 1.1);
  pencil.position.set(cx + 19.5, TABLE_Y + 0.4, cz - 27);
  pencil.traverse((o) => {
    (o as THREE.Mesh).castShadow = true;
  });
  group.add(pencil);

  // ─── Книги правил ────────────────────────────────────────────────────────
  const pagesTex = own(paintPages());
  const pagesMat = own(new THREE.MeshStandardMaterial({ map: pagesTex, roughness: 0.95 }));
  const books: [number, number, number, number, string, string, number][] = [
    [13.5, 18, 1.6, 0.18, '#6b1d1d', '#d9b45c', 1],
    [12.6, 17, 1.3, -0.12, '#1f3550', '#c9b27a', 2],
    [11.8, 15.6, 1.1, 0.32, '#2f4a25', '#d8c58a', 3],
  ];
  let by = TABLE_Y;
  for (const [w, d, h, rot, col, acc, seed] of books) {
    const cover = own(paintBookCover(col, acc, seed));
    const coverMat = own(new THREE.MeshStandardMaterial({ map: cover, roughness: 0.6 }));
    const sideMat = own(new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 }));
    const book = new THREE.Mesh(own(new THREE.BoxGeometry(w, h, d)), [
      sideMat,
      pagesMat,
      coverMat,
      sideMat,
      pagesMat,
      pagesMat,
    ]);
    book.position.set(cx + 33 + (rnd() - 0.5), by + h / 2, cz + 22 + (rnd() - 0.5));
    book.rotation.y = rot + 0.5;
    book.castShadow = true;
    book.receiveShadow = true;
    group.add(book);
    by += h;
  }

  // ─── Свеча ───────────────────────────────────────────────────────────────
  const candle = new THREE.Group();
  candle.position.set(cx - 30, TABLE_Y, cz + 26);
  const brass = own(new THREE.MeshStandardMaterial({ color: '#b98a3e', roughness: 0.3, metalness: 0.9 }));
  const dish = new THREE.Mesh(own(new THREE.CylinderGeometry(2.8, 3.1, 0.35, 28)), brass);
  dish.position.y = 0.18;
  const rim = new THREE.Mesh(own(new THREE.TorusGeometry(2.85, 0.16, 8, 28)), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.42;
  const wax = own(
    new THREE.MeshStandardMaterial({ color: '#f3e7cf', roughness: 0.55, emissive: '#3a2410', emissiveIntensity: 0.35 }),
  );
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(1.05, 1.1, 6.2, 22)), wax);
  body.position.y = 3.45;
  const wick = new THREE.Mesh(
    own(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 5)),
    own(new THREE.MeshBasicMaterial({ color: '#1b120b' })),
  );
  wick.position.y = 6.75;
  candle.add(dish, rim, body, wick);
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI * 2;
    const drip = new THREE.Mesh(own(new THREE.CapsuleGeometry(0.2, 0.6 + rnd() * 1.4, 3, 8)), wax);
    drip.position.set(Math.cos(a) * 1.08, 5.4 - rnd() * 1.2, Math.sin(a) * 1.08);
    candle.add(drip);
  }
  candle.traverse((o) => {
    (o as THREE.Mesh).castShadow = true;
  });
  const flameTex = own(paintFlame());
  const flameMat = own(
    new THREE.SpriteMaterial({
      map: flameTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  const flame = new THREE.Sprite(flameMat);
  flame.scale.set(0.9, 1.8, 1);
  flame.position.y = 7.6;
  const dot = own(paintSoftDot());
  const glowMat = own(
    new THREE.SpriteMaterial({
      map: dot,
      color: '#ff9a3c',
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.35,
      fog: false,
    }),
  );
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(7, 7, 1);
  glow.position.y = 7.4;
  candle.add(flame, glow);
  const candleLight = new THREE.PointLight('#ffae5c', 90, 90, 1.2);
  candleLight.position.y = 8.2;
  candle.add(candleLight);
  group.add(candle);

  // ─── Кружка с паром ──────────────────────────────────────────────────────
  const mug = new THREE.Group();
  mug.position.set(cx - 44, TABLE_Y, cz - 21);
  const prof: THREE.Vector2[] = [];
  prof.push(new THREE.Vector2(0, 0), new THREE.Vector2(3.1, 0), new THREE.Vector2(3.3, 0.3));
  for (let i = 0; i <= 8; i++) prof.push(new THREE.Vector2(3.3 + Math.sin((i / 8) * Math.PI) * 0.25, 0.3 + i * 0.75));
  prof.push(
    new THREE.Vector2(3.0, 6.3),
    new THREE.Vector2(2.8, 6.0),
    new THREE.Vector2(2.75, 1.0),
    new THREE.Vector2(0, 1.0),
  );
  const glaze = own(new THREE.MeshStandardMaterial({ color: '#2f6f78', roughness: 0.28, metalness: 0.05 }));
  const cup = new THREE.Mesh(own(new THREE.LatheGeometry(prof, 36)), glaze);
  const handle = new THREE.Mesh(own(new THREE.TorusGeometry(1.5, 0.38, 10, 20, Math.PI * 1.3)), glaze);
  handle.position.set(3.4, 3.4, 0);
  handle.rotation.z = -Math.PI * 0.65;
  const tea = new THREE.Mesh(
    own(new THREE.CircleGeometry(2.76, 32)),
    own(new THREE.MeshStandardMaterial({ color: '#3a1d0c', roughness: 0.15 })),
  );
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 5.2;
  mug.add(cup, handle, tea);
  mug.rotation.y = 0.9;
  cup.castShadow = true;
  handle.castShadow = true;
  group.add(mug);
  const steamMat = own(
    new THREE.SpriteMaterial({
      map: dot,
      color: '#fff3e0',
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      fog: false,
    }),
  );
  const steam: THREE.Sprite[] = [];
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Sprite(steamMat.clone());
    own(s.material);
    mug.add(s);
    steam.push(s);
  }

  // ─── Монетки и запасные жетоны ───────────────────────────────────────────
  const gold = own(new THREE.MeshStandardMaterial({ color: '#d8b04a', roughness: 0.3, metalness: 0.85 }));
  const coinGeo = own(new THREE.CylinderGeometry(1, 1, 0.18, 20));
  for (let i = 0; i < 9; i++) {
    const coin = new THREE.Mesh(coinGeo, gold);
    const stack = i < 5;
    coin.position.set(
      cx + 22 + (stack ? 0.1 * (rnd() - 0.5) : rnd() * 5),
      TABLE_Y + 0.09 + (stack ? i * 0.19 : 0),
      cz + 31 + (stack ? 0.1 * (rnd() - 0.5) : rnd() * 4),
    );
    coin.rotation.y = rnd() * 6;
    coin.castShadow = true;
    coin.receiveShadow = true;
    group.add(coin);
  }

  // ─── Комната: боке и пыль ────────────────────────────────────────────────
  const bokeh = new THREE.Group();
  const bokehCols = ['#ffb35c', '#ffd08a', '#ff8a4c', '#ffe3b0', '#9fb8ff'];
  for (let i = 0; i < 16; i++) {
    const m = own(
      new THREE.SpriteMaterial({
        map: dot,
        color: bokehCols[i % bokehCols.length] as string,
        transparent: true,
        opacity: 0.18 + rnd() * 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    const s = new THREE.Sprite(m);
    const a = Math.PI * (0.15 + rnd() * 0.7) + (i % 2 ? 0 : Math.PI);
    const r = 210 + rnd() * 90;
    s.position.set(cx + Math.cos(a) * r, 20 + rnd() * 70, cz + Math.sin(a) * r);
    const sz = 22 + rnd() * 30;
    s.scale.set(sz, sz, 1);
    bokeh.add(s);
  }
  group.add(bokeh);

  const NDUST = 360;
  const dustPos = new Float32Array(NDUST * 3);
  const dustSeed = new Float32Array(NDUST);
  for (let i = 0; i < NDUST; i++) {
    dustPos[i * 3] = cx + (rnd() - 0.5) * 70;
    dustPos[i * 3 + 1] = rnd() * 40;
    dustPos[i * 3 + 2] = cz + (rnd() - 0.5) * 70;
    dustSeed[i] = rnd() * 100;
  }
  const dustGeo = own(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 1));
  const dustMat = own(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uMap: { value: dot }, uScale: { value: 300 } },
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uTime;
        uniform float uScale;
        varying float vA;
        void main() {
          vec3 p = position;
          float t = uTime * 0.15 + seed;
          p.x += sin(t * 1.3) * 2.0 + sin(t * 0.37) * 3.0;
          p.y = mod(p.y + uTime * 0.25 + seed, 40.0) + ${TABLE_Y.toFixed(2)};
          p.z += cos(t * 1.1) * 2.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * (0.12 + 0.08 * fract(seed)) / -mv.z, 1.0, 6.0);
          vA = 0.25 + 0.35 * fract(seed * 7.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vA;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).r * vA;
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  // ─── Свет ────────────────────────────────────────────────────────────────
  const hemi = new THREE.HemisphereLight('#ffe2bf', '#2a1c12', 0.55);
  group.add(hemi);
  const lamp = new THREE.SpotLight('#ffd6a0', 3.4, 0, 0.62, 0.75, 0);
  lamp.position.set(cx + 22, 95, cz - 30);
  lamp.target.position.set(cx - 2, TABLE_Y, cz + 2);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.camera.near = 50;
  lamp.shadow.camera.far = 200;
  lamp.shadow.bias = -0.00025;
  lamp.shadow.normalBias = 0.04;
  lamp.shadow.radius = 3;
  group.add(lamp, lamp.target);
  const rimLight = new THREE.DirectionalLight('#9fb6ff', 0.45);
  rimLight.position.set(cx - 60, 40, cz + 80);
  rimLight.target.position.set(cx, 0, cz);
  group.add(rimLight, rimLight.target);

  const pmrem = new THREE.PMREMGenerator(ctx.renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  pmrem.dispose();
  own(envRT);
  ctx.scene.environment = envRT.texture;
  ctx.scene.environmentIntensity = 0.28;
  ctx.scene.background = new THREE.Color('#120c08');
  ctx.scene.fog = new THREE.FogExp2('#120c08', 0.0042);

  return {
    group,
    tray,
    lights: { lamp, candle: candleLight },
    update(t) {
      const fl = 0.82 + 0.1 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 23.7 + 1.3) + 0.04 * Math.sin(t * 5.1);
      candleLight.intensity = 90 * fl;
      flame.scale.set(0.9 * (0.94 + 0.06 * fl), 1.8 * fl, 1);
      flame.position.x = Math.sin(t * 3.1) * 0.05;
      glowMat.opacity = 0.3 * fl;
      (dustMat.uniforms.uTime as THREE.IUniform<number>).value = t;
      steam.forEach((s, i) => {
        const k = (t * 0.22 + i / steam.length) % 1;
        s.position.set(Math.sin(t * 0.8 + i) * 0.8 * k, 5.6 + k * 8, Math.cos(t * 0.6 + i * 2) * 0.6 * k);
        const sz = 1.8 + k * 4.5;
        s.scale.set(sz, sz, 1);
        (s.material as THREE.SpriteMaterial).opacity = 0.14 * Math.sin(k * Math.PI);
      });
    },
    setSheet(c) {
      const next = paintCharacterSheet(c);
      sheetMat.map = next;
      sheetMat.needsUpdate = true;
      sheetTex.dispose();
      sheetTex = next;
    },
    dispose() {
      sheetTex.dispose();
      for (const d of disposables) d.dispose();
      if (ctx.scene.environment === envRT.texture) ctx.scene.environment = null;
    },
  };
}
