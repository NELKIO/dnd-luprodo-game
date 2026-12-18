/**
 * Бумажные стенди на круглых подставках.
 *
 * Арт — иллюстрации в стиле манхвы (B3, webp с альфой). При загрузке арт кладётся на холст с полями, по альфе
 * строится маска вырубки (расширенный силуэт + «язычок» к подставке) — белая бумажная кайма вокруг фигуры.
 * Шейдер (onBeforeCompile поверх MeshStandardMaterial): лицевая сторона — арт на бумаге, оборот — силуэт той же
 * позы из альфы арта (цвет стороны), лёгкий изгиб бумаги в вершинном шейдере, вспышка урона, «серость» павших.
 *
 * Анимации кодом: подскок при ходьбе, наклон-выпад при атаке, тряска при уроне, падение плашмя при смерти,
 * подъём при появлении. Стенди слегка доворачиваются к камере (на ребро не встают); в тактическом виде
 * откидываются назад, чтобы читаться сверху.
 */
import type { Creature, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import type { Assets } from './assets';

// ─── Таблица соответствия: персонаж → арт стенди (одно место) ───────────────

export interface StandeeDef {
  /** Ключ в `art/index.json → standees` или `null` (карточка-портрет). */
  art: string | null;
  /** Портрет для карточки без арта стенди. */
  portrait?: string;
  /** Высота карточки (с полями), м мира. */
  height: number;
}

/** Ключ модели существа (`Creature.modelKey`) → арт стенди. */
export const STANDEE_ART: Record<string, StandeeDef> = {
  'kairen-irsan': { art: 'kairen-irsan', height: 2.75 },
  'ilvera-tess': { art: 'ilvera-tess', height: 2.65 },
  'tamir-vale': { art: 'tamir-vale', height: 2.75 },
  'pim-okar': { art: 'pim-okar', height: 2.75 },
  'corvin-gast': { art: 'corvin-gast', height: 2.9 },
  'lissa-magpie': { art: 'lissa-magpie', height: 2.65 },
  bandit: { art: 'bandit', height: 2.65 },
  skeleton: { art: 'skeleton', height: 2.65 },
  wolf: { art: 'wolf', height: 1.9 },
  // Для экзаменатора нет стенди — карточка с портретом в рамке.
  'horven-dol': { art: null, portrait: 'portraits/manhwa/horven-dol.webp', height: 2.6 },
};
/** Запасной путь по шаблону (если `modelKey` неизвестен). */
const BY_TEMPLATE: Record<string, string> = {
  kairen: 'kairen-irsan',
  ilvera: 'ilvera-tess',
  tamir: 'tamir-vale',
  pim: 'pim-okar',
  corvinGast: 'corvin-gast',
  lissaMagpie: 'lissa-magpie',
  horvenDol: 'horven-dol',
};

export function standeeDefFor(c: Pick<Creature, 'modelKey' | 'templateId'>): StandeeDef {
  return (
    STANDEE_ART[c.modelKey] ?? STANDEE_ART[BY_TEMPLATE[c.templateId] ?? c.templateId] ?? { art: null, height: 2.5 }
  );
}

const SIZE_SCALE: Record<Creature['size'], number> = {
  tiny: 0.6,
  small: 0.86,
  medium: 1,
  large: 1.35,
  huge: 1.7,
  gargantuan: 2.1,
};

export const FACTION_COLOR: Record<Creature['faction'], string> = {
  party: '#2f5d9e',
  hostile: '#9e2f2a',
  neutral: '#b08a2e',
};
const BACK_COLOR: Record<Creature['faction'], string> = {
  party: '#33598f',
  hostile: '#8a2b27',
  neutral: '#93712c',
};
export const BASE_RADIUS = 0.62;
const FRONT_LIMIT = (110 * Math.PI) / 180;
const BASE_H = 0.16;

// ─── Текстуры: поля, маска вырубки ───────────────────────────────────────────

export interface StandeeArt {
  art: THREE.Texture;
  mask: THREE.Texture;
  /** Ширина / высота холста с полями. */
  aspect: number;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Арт на холсте с полями + маска: силуэт, расширенный кольцом смещений, и бумажный «язычок» снизу. */
function prepareArt(img: CanvasImageSource, w: number, h: number, framed: boolean): StandeeArt {
  const pad = Math.round(Math.max(w, h) * 0.035);
  const cw = w + pad * 2;
  const ch = h + pad * 2;
  const artC = document.createElement('canvas');
  artC.width = cw;
  artC.height = ch;
  const ag = artC.getContext('2d') as CanvasRenderingContext2D;
  const s = 0.5;
  const maskC = document.createElement('canvas');
  maskC.width = Math.round(cw * s);
  maskC.height = Math.round(ch * s);
  const mg = maskC.getContext('2d') as CanvasRenderingContext2D;
  mg.scale(s, s);
  if (framed) {
    // Карточка-портрет: скруглённая рамка и портрет внутри.
    const r = pad * 1.5;
    const path = new Path2D();
    path.roundRect(pad * 0.4, pad * 0.4, cw - pad * 0.8, ch - pad * 0.8, r);
    ag.fillStyle = '#efe3c4';
    ag.fill(path);
    ag.save();
    const inner = new Path2D();
    inner.roundRect(pad * 1.4, pad * 1.4, cw - pad * 2.8, ch - pad * 2.8, r * 0.6);
    ag.clip(inner);
    ag.drawImage(img, pad, pad, w, h);
    ag.restore();
    ag.lineWidth = pad * 0.35;
    ag.strokeStyle = '#8a6a3a';
    ag.stroke(inner);
    mg.fillStyle = '#fff';
    mg.fill(path);
  } else {
    ag.drawImage(img, pad, pad, w, h);
    const ring = pad * 0.85;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      mg.drawImage(img, pad + Math.cos(a) * ring, pad + Math.sin(a) * ring, w, h);
    }
    mg.drawImage(img, pad, pad, w, h);
    // «Язычок» — полоса бумаги от ног до низа карточки.
    mg.fillRect(cw * 0.3, ch - pad * 2.2, cw * 0.4, pad * 2.2);
    mg.globalCompositeOperation = 'source-in';
    mg.fillStyle = '#fff';
    mg.fillRect(0, 0, cw, ch);
  }
  const art = new THREE.CanvasTexture(artC);
  art.colorSpace = THREE.SRGBColorSpace;
  art.anisotropy = 4;
  const mask = new THREE.CanvasTexture(maskC);
  mask.colorSpace = THREE.NoColorSpace;
  return { art, mask, aspect: cw / ch };
}

/** Кэш артов (два бандита — одна текстура). */
export function createStandeeArtCache(assets: Assets) {
  const cache = new Map<string, Promise<StandeeArt | null>>();
  return {
    get(def: StandeeDef): Promise<StandeeArt | null> {
      const key = def.art ?? def.portrait ?? '';
      if (!key) return Promise.resolve(null);
      let p = cache.get(key);
      if (!p) {
        const file = def.art ? `assets/art/standees/${def.art}.webp` : `assets/art/${def.portrait}`;
        p = loadImage(assets.url(file)).then((img) =>
          img ? prepareArt(img, img.naturalWidth, img.naturalHeight, !def.art) : null,
        );
        cache.set(key, p);
      }
      return p;
    },
    dispose() {
      for (const p of cache.values())
        void p.then((a) => {
          a?.art.dispose();
          a?.mask.dispose();
        });
      cache.clear();
    },
  };
}

// ─── Материал карточки ────────────────────────────────────────────────────────

interface CardUniforms {
  uPaper: { value: THREE.Color };
  uBack: { value: THREE.Color };
  uFlash: { value: THREE.Vector4 };
  uBend: { value: number };
  uHalfW: { value: number };
  uDead: { value: number };
}

function cardMaterial(
  art: StandeeArt | null,
  faction: Creature['faction'],
  halfW: number,
): {
  mat: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  u: CardUniforms;
} {
  const u: CardUniforms = {
    uPaper: { value: new THREE.Color('#f4ecda') },
    uBack: { value: new THREE.Color(BACK_COLOR[faction]) },
    uFlash: { value: new THREE.Vector4(1, 0.15, 0.1, 0) },
    uBend: { value: 0.09 },
    uHalfW: { value: halfW },
    uDead: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({
    map: art?.art ?? null,
    alphaMap: art?.mask ?? null,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.78,
    color: art ? '#ffffff' : FACTION_COLOR[faction],
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBend;\nuniform float uHalfW;')
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `float s5x = position.x / uHalfW;
        vec3 objectNormal = normalize(vec3(-2.0 * uBend * s5x / uHalfW, 0.0, 1.0));
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `vec3 transformed = vec3(position);
        transformed.z += uBend * (s5x * s5x - 0.35);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uPaper;\nuniform vec3 uBack;\nuniform vec4 uFlash;\nuniform float uDead;',
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #ifdef USE_MAP
          vec4 s5art = texture2D(map, vMapUv);
          vec3 s5col;
          if (gl_FrontFacing) {
            s5col = mix(uPaper, s5art.rgb, s5art.a);
          } else {
            // Оборот: силуэт той же позы (альфа арта) цветом стороны на бумаге, со светлой кромкой и
            // типографской штриховкой — как у печатных стенди.
            float sil = smoothstep(0.3, 0.7, s5art.a);
            vec2 o = vec2(0.007, 0.004);
            float e = texture2D(map, vMapUv + vec2(o.x, 0.0)).a + texture2D(map, vMapUv - vec2(o.x, 0.0)).a
              + texture2D(map, vMapUv + vec2(0.0, o.y)).a + texture2D(map, vMapUv - vec2(0.0, o.y)).a;
            float inner = smoothstep(3.0, 3.8, e);
            float hatch = 0.5 + 0.5 * sin((vMapUv.x * 1.6 + vMapUv.y) * 520.0);
            vec3 body = uBack * (0.86 + 0.22 * hatch);
            vec3 rim = mix(uBack, uPaper, 0.6);
            s5col = mix(uPaper * 0.9, mix(rim, body, inner), sil);
          }
          float s5l = dot(s5col, vec3(0.299, 0.587, 0.114));
          s5col = mix(s5col, vec3(s5l) * vec3(0.8, 0.76, 0.72), uDead);
          s5col = mix(s5col, uFlash.rgb, uFlash.a);
          diffuseColor.rgb *= s5col;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 's5standee';
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    alphaMap: art?.mask ?? null,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  return { mat, depth, u };
}

// ─── Стенди ───────────────────────────────────────────────────────────────────

const ease = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = new THREE.Vector3(0, 1, 0);

interface Tween {
  kind: 'attack' | 'shake' | 'fall' | 'rise' | 'pop';
  t: number;
  dur: number;
  dir?: THREE.Vector3;
  resolve: () => void;
}

export interface StandeePose {
  pos: Vec3;
  facing: number;
  moving: boolean;
  kind?: string;
}

export class Standee {
  readonly root = new THREE.Group();
  readonly collider = new THREE.Group();
  private readonly fallNode = new THREE.Group();
  private readonly yawNode = new THREE.Group();
  private readonly leanNode = new THREE.Group();
  private readonly card: THREE.Mesh;
  private readonly base: THREE.Mesh;
  private readonly u: CardUniforms;
  private readonly mats: THREE.Material[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly cardH: number;
  private yaw = 0;
  private lean = 0;
  private hopPhase = 0;
  private hopAmp = 0;
  private last = new THREE.Vector3(Number.NaN, 0, 0);
  private tweens: Tween[] = [];
  private faceOverride: number | null = null;
  /** 0 — стоит, 1 — лежит. */
  private down = 0;
  private downDir = new THREE.Vector3(0, 0, 1);
  private flash = 0;
  private hidden = 0;
  private lifeState: Creature['life']['state'] = 'alive';

  constructor(
    readonly id: string,
    c: Creature,
    art: StandeeArt | null,
  ) {
    const def = standeeDefFor(c);
    const k = SIZE_SCALE[c.size] ?? 1;
    this.cardH = def.height * k;
    const aspect = art?.aspect ?? 0.62;
    const w = this.cardH * aspect;
    const geo = new THREE.PlaneGeometry(w, this.cardH, 10, 4);
    geo.translate(0, this.cardH / 2, 0);
    this.geos.push(geo);
    const { mat, depth, u } = cardMaterial(art, c.faction, w / 2);
    this.u = u;
    this.mats.push(mat, depth);
    this.card = new THREE.Mesh(geo, mat);
    this.card.customDepthMaterial = depth;
    this.card.castShadow = true;
    this.card.receiveShadow = true;
    this.card.position.y = BASE_H - 0.02;
    this.card.name = `standee:${c.id}`;

    const baseR = BASE_RADIUS * Math.max(0.9, Math.min(1.4, k));
    const baseGeo = new THREE.CylinderGeometry(baseR * 0.94, baseR, BASE_H, 32);
    baseGeo.translate(0, BASE_H / 2, 0);
    const baseMat = new THREE.MeshStandardMaterial({
      color: FACTION_COLOR[c.faction],
      roughness: 0.32,
      metalness: 0.05,
    });
    this.base = new THREE.Mesh(baseGeo, baseMat);
    this.base.castShadow = true;
    this.base.receiveShadow = true;
    const slotGeo = new THREE.BoxGeometry(Math.min(w * 0.6, baseR * 1.5), 0.05, 0.12);
    slotGeo.translate(0, BASE_H + 0.02, 0);
    const slotMat = new THREE.MeshStandardMaterial({ color: '#15110d', roughness: 0.6 });
    const slot = new THREE.Mesh(slotGeo, slotMat);
    this.geos.push(baseGeo, slotGeo);
    this.mats.push(baseMat, slotMat);

    this.leanNode.add(this.card, slot);
    this.yawNode.add(this.leanNode);
    this.fallNode.add(this.yawNode);
    this.root.add(this.base, this.fallNode);
    this.root.name = `entity:${c.id}`;

    // Коллайдер пикинга — в ногах (контракт pickMap), не анимируется.
    const colGeo = new THREE.BoxGeometry(baseR * 1.6, this.cardH * 0.9, baseR * 1.6);
    colGeo.translate(0, this.cardH * 0.45, 0);
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    this.geos.push(colGeo);
    this.mats.push(colMat);
    this.collider.add(new THREE.Mesh(colGeo, colMat));
    this.collider.name = `entity:${c.id}`;
    this.yaw = c.facing;
    this.setLife(c.life.state, true);
  }

  get height(): number {
    return this.cardH;
  }

  /** Повернуть к точке (атака, разговор) до следующего движения. */
  faceToward(p: Vec3) {
    const dx = p.x - this.root.position.x;
    const dz = p.z - this.root.position.z;
    if (Math.hypot(dx, dz) > 1e-3) this.faceOverride = Math.atan2(dx, dz);
  }

  private tween(kind: Tween['kind'], dur: number, dir?: THREE.Vector3): Promise<void> {
    return new Promise((resolve) => {
      this.tweens = this.tweens.filter((t) => {
        if (t.kind !== kind) return true;
        t.resolve();
        return false;
      });
      this.tweens.push({ kind, t: 0, dur, ...(dir ? { dir } : {}), resolve });
    });
  }

  /** Выпад к цели: стенди приподнимают, наклоняют и «стукают» к цели. */
  attack(target: Vec3 | null): Promise<void> {
    const dir = target
      ? new THREE.Vector3(target.x - this.root.position.x, 0, target.z - this.root.position.z)
      : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    if (target) this.faceToward(target);
    return this.tween('attack', 0.55, dir);
  }

  /** Тряска и красная вспышка при уроне. */
  hit(): Promise<void> {
    this.flash = 1;
    this.u.uFlash.value.set(1, 0.15, 0.1, this.u.uFlash.value.w);
    return this.tween('shake', 0.5);
  }

  /** Вспышка цветом (лечение, бафф). */
  glow(color: string) {
    const c = new THREE.Color(color);
    this.u.uFlash.value.set(c.r, c.g, c.b, this.u.uFlash.value.w);
    this.flash = 1;
  }

  /** Состояние жизни: павший/без сознания падает плашмя (от `away` — в сторону от камеры), живой поднимается. */
  setLife(state: Creature['life']['state'], instant: boolean, away?: THREE.Vector3): Promise<void> {
    const wasDown = this.lifeState !== 'alive';
    this.lifeState = state;
    const isDown = state !== 'alive';
    this.u.uDead.value = state === 'dead' ? 0.75 : 0;
    if (isDown && away) this.downDir.copy(away).setY(0).normalize();
    if (instant) {
      this.down = isDown ? 1 : 0;
      if (isDown) this.yaw = Math.atan2(-this.downDir.x, -this.downDir.z);
      for (const t of this.tweens) t.resolve();
      this.tweens = [];
      return Promise.resolve();
    }
    if (isDown && !wasDown) return this.tween('fall', 0.75);
    if (!isDown && wasDown) return this.tween('rise', 0.6);
    return Promise.resolve();
  }

  setHidden(h: boolean) {
    this.hidden = h ? 1 : 0;
    this.root.visible = !h;
  }

  /** Появление (засада): подставка «выпрыгивает», карточка встаёт. */
  spawn(): Promise<void> {
    this.root.visible = true;
    this.hidden = 0;
    return this.tween('pop', 0.6);
  }

  get busy(): boolean {
    return this.tweens.length > 0;
  }

  /** Довести все анимации до конца (пропуск подачи). */
  finish() {
    for (const t of this.tweens) {
      if (t.kind === 'fall') this.down = 1;
      if (t.kind === 'rise') this.down = 0;
      t.resolve();
    }
    this.tweens = [];
    this.flash = 0;
  }

  update(dt: number, pose: StandeePose | undefined, cam: THREE.Vector3, tactical: boolean) {
    if (pose) {
      this.root.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
      this.collider.position.copy(this.root.position);
    }
    const p = this.root.position;
    // Подскок по пройденному пути (шаг ≈ 0,8 м), затухает после остановки.
    if (!Number.isNaN(this.last.x)) {
      const moved = Math.hypot(p.x - this.last.x, p.z - this.last.z);
      if (pose?.moving && moved < 2) {
        this.hopPhase += moved;
        this.hopAmp = Math.min(1, this.hopAmp + dt * 8);
        this.faceOverride = null;
      } else {
        this.hopAmp = Math.max(0, this.hopAmp - dt * 5);
        if (this.hopAmp > 0) this.hopPhase += dt * 2.5;
      }
    }
    this.last.copy(p);
    const big = pose?.kind === 'jump' ? 2.2 : 1;
    const hop = Math.abs(Math.sin((Math.PI * this.hopPhase) / 0.8)) * 0.32 * big * this.hopAmp;
    const rock = Math.sin((Math.PI * this.hopPhase) / 0.8) * 0.1 * this.hopAmp;

    // Доворот к камере: лицевая сторона «тянется» к камере, оборот — от неё (на ребро не встаёт).
    // Лежащая карточка смотрит лицом вверх: падает «на спину» по `downDir`.
    if (this.down === 0 && this.lifeState === 'alive') this.downDir.set(p.x - cam.x, 0, p.z - cam.z).normalize();
    const facing = this.faceOverride ?? pose?.facing ?? this.yaw;
    const camAz = Math.atan2(cam.x - p.x, cam.z - p.z);
    const phi = wrap(camAz - facing);
    // Лицо видно и чуть «из-за спины» (до 110°): своих героев игрок узнаёт по арту, оборот — для взгляда сзади.
    const front = Math.abs(phi) <= FRONT_LIMIT;
    const rel = front ? phi : wrap(phi - Math.sign(phi) * Math.PI);
    const lying = this.lifeState !== 'alive';
    const target = lying ? Math.atan2(-this.downDir.x, -this.downDir.z) : facing + rel * 0.62;
    this.yaw += wrap(target - this.yaw) * Math.min(1, dt * (lying ? 14 : 7));
    const leanGoal = lying ? 0 : (tactical ? 0.95 : 0.1) * (front ? -1 : 1);
    this.lean += (leanGoal - this.lean) * Math.min(1, dt * 6);

    // Анимации.
    let lift = 0;
    let push = 0;
    let tilt = 0;
    let dir: THREE.Vector3 | undefined;
    let shake = 0;
    let pop = 1;
    for (const tw of this.tweens) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      switch (tw.kind) {
        case 'attack': {
          // Подъём — наклон к цели — «стук» — возврат.
          const s = Math.sin(Math.PI * k);
          lift = 0.45 * s;
          push = 0.75 * Math.sin(Math.PI * Math.min(1, k * 1.3)) ** 2;
          tilt = 0.5 * s;
          dir = tw.dir;
          break;
        }
        case 'shake':
          shake = Math.sin(k * Math.PI * 9) * (1 - k) * 0.32;
          break;
        case 'fall': {
          const f = Math.min(1, (k * 1.25) ** 2);
          const bounce = k > 0.8 ? Math.sin(((k - 0.8) / 0.2) * Math.PI) * 0.08 : 0;
          this.down = f - bounce;
          break;
        }
        case 'rise':
          this.down = 1 - ease(k);
          break;
        case 'pop':
          pop = k < 1 ? (1.1 * Math.sin(k * Math.PI * 0.62)) / Math.sin(Math.PI * 0.62) : 1;
          break;
      }
      if (k >= 1) {
        if (tw.kind === 'fall') this.down = 1;
        tw.resolve();
      }
    }
    this.tweens = this.tweens.filter((t) => t.t < t.dur);

    // Падение: карточка вылетает из подставки и ложится плашмя рядом с ней (лицом вверх).
    const fallAngle = (Math.PI / 2) * this.down;
    const axis = new THREE.Vector3().crossVectors(UP, this.downDir).normalize();
    this.fallNode.quaternion.setFromAxisAngle(axis, fallAngle);
    const out = BASE_RADIUS * 1.05 * Math.min(1, this.down * 1.6);
    this.fallNode.position.set(this.downDir.x * out, 0.05 * this.down, this.downDir.z * out);
    this.u.uBend.value = 0.09 * (1 - this.down);

    if (dir) {
      const ax = new THREE.Vector3().crossVectors(UP, dir).normalize();
      const q = new THREE.Quaternion().setFromAxisAngle(ax, tilt);
      this.fallNode.quaternion.premultiply(q);
      this.fallNode.position.addScaledVector(dir, push);
    }
    this.fallNode.position.y += hop + lift;
    this.base.position.set(dir ? dir.x * push : 0, hop * 0.9 + lift, dir ? dir.z * push : 0);
    this.yawNode.rotation.set(0, this.yaw + shake, rock * 0.6 + shake * 0.3);
    this.leanNode.rotation.x = this.lean;
    this.root.scale.setScalar(pop);

    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.u.uFlash.value.w = this.flash * 0.65 + (this.lifeState === 'downed' ? 0.22 : 0);
    if (this.hidden) this.root.visible = false;
  }

  dispose() {
    this.finish();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.root.removeFromParent();
    this.collider.removeFromParent();
  }
}
