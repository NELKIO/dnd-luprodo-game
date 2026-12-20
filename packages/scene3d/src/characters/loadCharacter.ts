/**
 * Персонаж на сцене: `Creature.modelKey` → база KayKit (рыцарь, плут, маг, варвар, скелеты) или волк, перекраска
 * атласа под персонажа (`docs/design/stage0_characters.md`), скрытые встроенные предметы, мелкие процедурные детали
 * (причёски и форма кадетов), масштаб по росту, аниматор, снаряжение и невидимый коллайдер пикинга у ног.
 *
 * KayKit — чиби (голова ≈ 1 : 2,2 роста, короткие ноги, яркий пластик). Для тёмной готической академии
 * гуманоиды и скелеты получают `HEROIC_PROPORTIONS` (выше и стройнее, голова × 0,78 поверх анимации — см.
 * `Animator`), а атлас — приглушённую насыщенность (`CHARACTER_SATURATION`) и более матовую поверхность. Волк — как
 * есть. Волосы, повязка и шапочка висят на кости головы и масштабируются вместе с ней, оружие — на
 * костях рук. Материалы идут через фабрику (`kind: 'character'`) — хуки туна S3 и палитры S4 работают как раньше.
 */
import type { Creature, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AssetLoader } from '../assets';
import type { MaterialFactory, MaterialHook, MaterialKind } from '../materials/palette';
import { type RecolorRule, recolorTexture } from '../materials/recolor';
import { Animator, type ClipMap } from './animator';
import { applyCharacterAppearance, type CharacterAppearance3D, disposeAppearance, proportions } from './appearance3d';
import { createEquipmentRig, type EquipmentRig, findNode } from './equipmentVisuals';

export type RigKind = 'kaykit' | 'skeleton' | 'wolf';

export interface CharacterDef {
  base: string;
  rig: RigKind;
  /** Масштаб модели (KayKit ≈ 2,2 м в высоту с головным убором). */
  scale: number;
  /** Доп. множитель по горизонтали (коренастый дварф). */
  widen?: number;
  recolor?: RecolorRule[];
  /** Узлы модели, которые скрыть (встроенные предметы, шляпы). */
  hide?: string[];
  extras?: ('cap' | 'eyepatch')[];
  /** Presets use the same bone-mounted wardrobe as custom heroes. */
  appearance?: CharacterAppearance3D;
  /** Линейный множитель цвета материала (мех волка: из бирюзового в серый). */
  tint?: [number, number, number];
  /** Радиус коллайдера и кольца подсветки, м. */
  radius: number;
}

const ADV = 'kaykit-adventurers/characters/';
const SK = 'kaykit-skeletons/characters/';
const KNIGHT_ITEMS = ['1H_Sword', '1H_Sword_Offhand', 'Knight_Helmet'];
const ROGUE_ITEMS = ['1H_Crossbow', 'Knife_Offhand'];
const MAGE_ITEMS = ['Mage_Hat', 'Spellbook', '1H_Wand'];

// The base atlas and the procedural wardrobe share one palette. Keep skin, eyes and metal gradients intact.
function cadet(
  base: 'Knight' | 'Rogue' | 'Mage',
  scale: number,
  radius: number,
  look: Omit<CharacterAppearance3D, 'heightScale' | 'skinTone'>,
): CharacterDef {
  const { hairColor, outfitPrimary, outfitSecondary, accentColor, cloakColor } = look;
  const hide = base === 'Knight' ? KNIGHT_ITEMS : base === 'Mage' ? MAGE_ITEMS : ROGUE_ITEMS;
  const recolor: RecolorRule[] =
    base === 'Knight'
      ? [
          { from: '#c63843', to: cloakColor },
          { from: '#eac058', to: accentColor },
          { from: '#daae7d', to: hairColor },
          { from: '#995842', to: outfitPrimary, tol: 10 },
          { from: '#d5dcdf', to: outfitSecondary },
        ]
      : base === 'Rogue'
        ? [
            { from: '#086253', to: cloakColor },
            { from: '#008454', to: outfitPrimary },
            { from: '#67b46f', to: accentColor },
            { from: '#b27052', to: hairColor, tol: 10 },
          ]
        : [
            { from: '#47436e', to: outfitPrimary },
            { from: '#2c294c', to: outfitSecondary },
            { from: '#a41a5a', to: accentColor },
            { from: '#b45829', to: accentColor },
          ];
  return {
    base: `${ADV}${base}`,
    rig: 'kaykit',
    scale,
    radius,
    hide: [...hide, `${base}_Cape`],
    recolor,
    appearance: { speciesId: 'human', skinTone: '#fac3a0', heightScale: 1, ...look },
  };
}

/**
 * Решения по персонажам (B4): база, перекраска, что скрыть.
 * Цвета `from` — средние цвета ячеек атласа KayKit (см. отчёт), `to` — палитра сеттинга.
 */
export const CHARACTER_DEFS: Record<string, CharacterDef> = {
  'kairen-irsan': cadet('Knight', 0.8, 0.38, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#e8c474',
    outfitStyle: 'light',
    outfitPrimary: '#1e283b',
    outfitSecondary: '#6b232a',
    accentColor: '#d4ae58',
    cloakColor: '#192133',
  }),
  'ilvera-tess': cadet('Rogue', 0.78, 0.36, {
    bodyType: 'slim',
    hairStyle: 'ponytail',
    hairColor: '#c94524',
    outfitStyle: 'light',
    outfitPrimary: '#6d212b',
    outfitSecondary: '#3b2420',
    accentColor: '#d6ae56',
    cloakColor: '#581922',
  }),
  'tamir-vale': cadet('Knight', 0.84, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#1f3666',
    outfitStyle: 'medium',
    outfitPrimary: '#242d52',
    outfitSecondary: '#47506d',
    accentColor: '#d8b25a',
    cloakColor: '#292e54',
  }),
  'pim-okar': cadet('Mage', 0.78, 0.3, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#e8ecf5',
    outfitStyle: 'robe',
    outfitPrimary: '#ebe5d8',
    outfitSecondary: '#2f2726',
    accentColor: '#cfa852',
    cloakColor: '#3a3030',
  }),
  'siren-infinite': cadet('Mage', 0.79, 0.35, {
    bodyType: 'slim',
    hairStyle: 'spiky',
    hairColor: '#be6a34',
    outfitStyle: 'robe',
    outfitPrimary: '#24232a',
    outfitSecondary: '#1a1920',
    accentColor: '#d4ac54',
    cloakColor: '#2c2933',
  }),
  'amy-crimson': cadet('Knight', 0.8, 0.37, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#a82e2b',
    outfitStyle: 'light',
    outfitPrimary: '#5e1d25',
    outfitSecondary: '#261f24',
    accentColor: '#d4ac54',
    cloakColor: '#231d24',
  }),
  'eugene-reincarnated': cadet('Knight', 0.85, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'spiky',
    hairColor: '#bfc7d4',
    outfitStyle: 'medium',
    outfitPrimary: '#252a38',
    outfitSecondary: '#4a4e58',
    accentColor: '#cfa552',
    cloakColor: '#26272c',
  }),
  'sienna-archmage': cadet('Mage', 0.78, 0.35, {
    speciesId: 'elf',
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#d4cee4',
    outfitStyle: 'robe',
    outfitPrimary: '#231e30',
    outfitSecondary: '#181422',
    accentColor: '#d4ac54',
    cloakColor: '#2a223a',
  }),
  'horven-dol': {
    base: `${ADV}Barbarian`,
    rig: 'kaykit',
    scale: 0.66,
    widen: 1.18,
    hide: ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand'],
    extras: ['eyepatch'],
    radius: 0.4,
    recolor: [
      { from: '#908781', to: '#d9d6cf', cells: [[1, 0]] }, // седая борода
      { from: '#4d6c83', to: '#4a3a30' }, // тяжёлый плащ
      { from: '#d5dcdf', to: '#bdb3a2' },
    ],
  },
  'corvin-gast': {
    base: `${ADV}Rogue`,
    rig: 'kaykit',
    scale: 0.86,
    hide: ROGUE_ITEMS,
    radius: 0.4,
    recolor: [
      { from: '#086253', to: '#1c1c21' }, // старая форма Верхнего двора, перекрашенная в чёрный
      { from: '#008454', to: '#26262c' },
      { from: '#008453', to: '#26262c' },
      { from: '#67b46f', to: '#c99a3e' }, // латунные пуговицы
      { from: '#b27052', to: '#3a2b24', tol: 10 },
    ],
  },
  bandit: {
    base: `${ADV}Rogue_Hooded`,
    rig: 'kaykit',
    scale: 0.78,
    hide: ROGUE_ITEMS,
    radius: 0.37,
    recolor: [
      { from: '#086253', to: '#3c3d42' }, // рваная серо-чёрная форма
      { from: '#008454', to: '#2f3034' },
      { from: '#008453', to: '#2f3034' },
      { from: '#67b46f', to: '#55575c' },
    ],
  },
  'bandit:b': {
    base: `${ADV}Barbarian`,
    rig: 'kaykit',
    scale: 0.78,
    hide: ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand', 'Barbarian_Cape'],
    extras: ['cap'],
    radius: 0.38,
    recolor: [
      { from: '#908781', to: '#3b2a20', cells: [[1, 0]] }, // тёмная щетина — моложе экзаменатора
      { from: '#f5bd98', to: '#d9a07a', cells: [[0, 0]] }, // загар
      { from: '#4d6c83', to: '#38393e' },
      { from: '#d5dcdf', to: '#5b5c61' },
    ],
  },
  'lissa-magpie': {
    base: `${ADV}Rogue_Hooded`,
    rig: 'kaykit',
    scale: 0.76,
    hide: ROGUE_ITEMS,
    radius: 0.35,
    recolor: [
      { from: '#086253', to: '#3f4a33' }, // капюшон — тёмный болотный
      { from: '#008454', to: '#4b4a3c' },
      { from: '#008453', to: '#4b4a3c' },
      { from: '#67b46f', to: '#8c8f99' }, // перья — сорочьи
    ],
  },
  skeleton: {
    base: `${SK}Skeleton_Warrior`,
    rig: 'skeleton',
    scale: 0.8,
    hide: [],
    radius: 0.36,
    recolor: [
      { from: '#e8ceb4', to: '#d8c48e' }, // пожелтевшие кости
      { from: '#e7ceb4', to: '#d8c48e' },
      { from: '#7c8081', to: '#7a4f33' }, // ржавые шлемы и наручи
      { from: '#828c91', to: '#85583a' },
      { from: '#4b5156', to: '#5a3c2a' },
      { from: '#ac2741', to: '#5b3a2c' },
      { from: '#6d233c', to: '#3b302a' }, // истлевшая ткань вместо пурпура
      { from: '#575884', to: '#4a4038' },
    ],
  },
  'skeleton:b': {
    base: `${SK}Skeleton_Minion`,
    rig: 'skeleton',
    scale: 0.8,
    radius: 0.36,
    recolor: [
      { from: '#e8ceb4', to: '#d8c48e' },
      { from: '#7c8081', to: '#7a4f33' },
      { from: '#828c91', to: '#85583a' },
    ],
  },
  // «Большой серый волк» вожака: крупнее и теплее исходного бирюзового меха.
  wolf: { base: 'oga-animated-wolf/wolf', rig: 'wolf', scale: 1.0, radius: 0.5, tint: [3.2, 2.0, 1.9] },
  // ─── Расширенный бестиарий симулятора боёв ───
  goblin: {
    base: `${ADV}Rogue`,
    rig: 'kaykit',
    scale: 0.56,
    hide: ROGUE_ITEMS,
    radius: 0.3,
    recolor: [
      { from: '#f5bd98', to: '#639148' }, // зелёная кожа гоблина
      { from: '#f3b08a', to: '#557d3e' },
      { from: '#e1b394', to: '#5d8743' },
      { from: '#086253', to: '#6b472c' }, // кожаный обвес и лохмотья
      { from: '#008454', to: '#593b24' },
      { from: '#008453', to: '#593b24' },
      { from: '#67b46f', to: '#7d5738' },
    ],
  },
  'goblin-archer': {
    base: `${ADV}Rogue_Hooded`,
    rig: 'kaykit',
    scale: 0.56,
    hide: ROGUE_ITEMS,
    radius: 0.3,
    recolor: [
      { from: '#f5bd98', to: '#639148' },
      { from: '#f3b08a', to: '#557d3e' },
      { from: '#e1b394', to: '#5d8743' },
      { from: '#086253', to: '#3d5e37' }, // лесной капюшон снайпера
      { from: '#008454', to: '#4b5932' },
      { from: '#008453', to: '#4b5932' },
      { from: '#67b46f', to: '#8a6b43' },
    ],
  },
  'skeleton-archer': {
    base: `${SK}Skeleton_Rogue`,
    rig: 'skeleton',
    scale: 0.78,
    hide: [],
    radius: 0.35,
    recolor: [
      { from: '#e8ceb4', to: '#dfd0a4' }, // выбеленные кости
      { from: '#e7ceb4', to: '#dfd0a4' },
      { from: '#ac2741', to: '#353e59' }, // тёмно-синий капюшон стрелка
      { from: '#6d233c', to: '#282f45' },
      { from: '#575884', to: '#434a66' },
    ],
  },
  'dire-wolf': {
    base: 'oga-animated-wolf/wolf',
    rig: 'wolf',
    scale: 1.38,
    widen: 1.1,
    radius: 0.65,
    tint: [1.45, 1.4, 1.6],
  },
  'bandit-bruiser': {
    base: `${ADV}Barbarian`,
    rig: 'kaykit',
    scale: 0.88,
    widen: 1.14,
    hide: ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand'],
    radius: 0.44,
    recolor: [
      { from: '#4d6c83', to: '#6e2328' }, // багровый наплечник и плащ громилы
      { from: '#d5dcdf', to: '#636875' }, // потемневшая сталь
      { from: '#908781', to: '#2b201c', cells: [[1, 0]] }, // тёмная борода
    ],
  },
  'battle-mage': {
    base: `${ADV}Mage`,
    rig: 'kaykit',
    scale: 0.8,
    hide: ['Spellbook', '1H_Wand'],
    radius: 0.36,
    recolor: [
      { from: '#47436e', to: '#2b3275' }, // королевский академический индиго
      { from: '#2c294c', to: '#1e2254' },
      { from: '#a41a5a', to: '#b8324a' }, // алая окантовка боевого мага
      { from: '#b45829', to: '#e0b75e' }, // золотые пряжки
    ],
  },
  assassin: {
    base: `${ADV}Rogue_Hooded`,
    rig: 'kaykit',
    scale: 0.8,
    hide: ROGUE_ITEMS,
    radius: 0.36,
    recolor: [
      { from: '#086253', to: '#8a1f30' }, // алый шарф
      { from: '#008454', to: '#1b1d26' }, // обсидиановый капюшон и плащ
      { from: '#008453', to: '#1b1d26' },
      { from: '#67b46f', to: '#353847' },
    ],
  },
};

/** Запасной вид для неизвестного `modelKey`. */
const FALLBACK: CharacterDef = {
  base: `${ADV}Rogue_Hooded`,
  rig: 'kaykit',
  scale: 0.78,
  hide: ROGUE_ITEMS,
  radius: 0.37,
};

/**
 * «Серьёзный» силуэт чиби-моделей KayKit (герои, люди-враги, скелеты): ширина и глубина × 0,86, высота × 1,15,
 * голова × 0,78 (поверх позы клипа, в аниматоре). Волк не меняется.
 */
export const HEROIC_PROPORTIONS = { width: 0.86, height: 1.15, head: 0.78 } as const;
/** Насыщенность атласа персонажей KayKit после перекраски (1 — исходная, «игрушечная»). */
export const CHARACTER_SATURATION = 0.84;
/** Шероховатость ткани/кожи персонажей (было 0,72 — блик «пластика»). */
const CHARACTER_ROUGHNESS = 0.84;
/** Кость головы KayKit над ногами и верх головы в единицах модели (до масштаба). */
const KAYKIT_HEAD_Y = 1.24;
const KAYKIT_TOP = 2.1;

/** Масштаб модели по осям, множитель головы и высота головы над ногами (м) для вида персонажа. */
export function modelScaleFor(def: CharacterDef): {
  x: number;
  y: number;
  z: number;
  headScale: number;
  height: number;
} {
  const widen = def.widen ?? 1;
  if (def.rig === 'wolf') {
    return { x: def.scale * widen, y: def.scale, z: def.scale * widen, headScale: 1, height: 0.85 };
  }
  const p = HEROIC_PROPORTIONS;
  const y = def.scale * p.height;
  return {
    x: def.scale * p.width * widen,
    y,
    z: def.scale * p.width * widen,
    headScale: p.head,
    height: (KAYKIT_HEAD_Y + (KAYKIT_TOP - KAYKIT_HEAD_Y) * p.head) * y,
  };
}

/** Вид персонажа: по `modelKey`, варианты для повторяющихся шаблонов (второй бандит, второй скелет). */
export function characterDefFor(c: Pick<Creature, 'id' | 'modelKey'>): { key: string; def: CharacterDef } {
  const key = c.modelKey;
  const alt = `${key}:b`;
  const second = /2$/.test(c.id);
  if (second && CHARACTER_DEFS[alt]) return { key: alt, def: CHARACTER_DEFS[alt] as CharacterDef };
  const def = CHARACTER_DEFS[key];
  return def ? { key, def } : { key: 'fallback', def: FALLBACK };
}

/** Модели, нужные для всех персонажей среза. */
export const CHARACTER_MODELS = [...new Set([...Object.values(CHARACTER_DEFS), FALLBACK].map((d) => d.base))];

const CLIPS: Record<RigKind, ClipMap> = {
  kaykit: {
    idle: { clip: 'Idle' },
    walk: { clip: 'Walking_A' },
    run: { clip: 'Running_A' },
    attack_melee: {
      clip: ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Horizontal'],
      impactAt: 0.42,
      timeScale: 1.1,
    },
    attack_ranged: { clip: ['2H_Ranged_Shoot', '1H_Ranged_Shoot'], impactAt: 0.45 },
    cast: { clip: ['Spellcast_Shoot', 'Spellcast_Raise', 'Spellcast_Long'], impactAt: 0.5 },
    hit: { clip: ['Hit_A', 'Hit_B'], timeScale: 1.1 },
    dodge: { clip: ['Dodge_Backward', 'Block'], endAt: 0.85 },
    downed: { clip: 'Lie_Down' },
    downedLoop: { clip: 'Lie_Idle' },
    death: { clip: ['Death_A', 'Death_B'] },
    jump: { clip: 'Jump_Full_Short', impactAt: 0.5 },
    interact: { clip: ['Interact', 'PickUp'], impactAt: 0.5 },
    spawn: { clip: 'Jump_Land' },
  },
  skeleton: {
    idle: { clip: 'Idle_Combat' },
    walk: { clip: 'Walking_A' },
    run: { clip: 'Running_A' },
    attack_melee: { clip: ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal'], impactAt: 0.42 },
    attack_ranged: { clip: ['2H_Ranged_Shoot', '1H_Ranged_Shoot'], impactAt: 0.45 },
    cast: { clip: 'Spellcast_Shoot', impactAt: 0.5 },
    hit: { clip: ['Hit_A', 'Hit_B'] },
    dodge: { clip: ['Dodge_Backward', 'Block'], endAt: 0.85 },
    downed: { clip: 'Death_C_Skeletons' },
    death: { clip: ['Death_C_Skeletons', 'Death_A'] },
    jump: { clip: 'Running_B' },
    interact: { clip: 'Interact' },
    spawn: { clip: 'Skeletons_Awaken_Floor', impactAt: 0.3 },
  },
  wolf: {
    idle: { clip: 'idle' },
    // У волка нет шага: бег с уменьшенной скоростью.
    walk: { clip: 'run', timeScale: 0.55 },
    run: { clip: 'run', timeScale: 1.1 },
    attack_melee: { clip: ['ATK1', 'ATK2'], impactAt: 0.45 },
    attack_ranged: { clip: 'ATK2', impactAt: 0.45 },
    cast: { clip: 'ATK2', impactAt: 0.45 },
    hit: { clip: 'hit' },
    dodge: { clip: 'rotation', endAt: 0.6 },
    downed: { clip: 'death' },
    death: { clip: 'death' },
    jump: { clip: 'ATK2', impactAt: 0.5 },
    interact: { clip: 'idle' },
    spawn: { clip: 'idle' },
  },
};

export function clipMapFor(rig: RigKind): ClipMap {
  return CLIPS[rig];
}

export interface CharacterView {
  id: string;
  key: string;
  def: CharacterDef;
  /** Корень у ног: позиция = живая позиция существа, поворот = `facing`. */
  root: THREE.Group;
  model: THREE.Object3D;
  animator: Animator;
  equipment: EquipmentRig | null;
  /** Коллайдер пикинга (дочерний невидимый цилиндр). */
  collider: THREE.Object3D;
  /** Видимые меши (контуры подсветки). */
  meshes: THREE.Mesh[];
  /** Высота головы над ногами, м (для эффектов и значков). */
  height: number;
  dispose(): void;
}

const textureCache = new Map<string, THREE.Texture>();

/** Hair is baked into the skinned head primitive of these KayKit bases (atlas column 1,
 * including the Mage's tied tail). Never edit the GLTF shared by other party members. */
function removeStockHair(m: THREE.Mesh, owned: THREE.BufferGeometry[]) {
  const g = m.geometry,
    uv = g.getAttribute('uv');
  if (!uv || !g.index || !/^(Knight|Rogue|Mage)_Head$/.test(m.name)) return false;
  const keep: number[] = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i),
      b = g.index.getX(i + 1),
      c = g.index.getX(i + 2);
    if (Math.floor(uv.getX(a) * 8) === 1 && Math.floor(uv.getX(b) * 8) === 1 && Math.floor(uv.getX(c) * 8) === 1)
      continue;
    keep.push(a, b, c);
  }
  if (!keep.length || keep.length === g.index.count) return false;
  m.geometry = g.clone().setIndex(keep);
  owned.push(m.geometry);
  return true;
}

export function createCharacter(
  assets: AssetLoader,
  mats: MaterialFactory,
  c: Creature,
  state: GameState,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
  appearance?: CharacterAppearance3D,
  materialHook?: MaterialHook,
): CharacterView {
  const { key, def } = characterDefFor(c);
  const shape = modelScaleFor(def);
  const muted = def.rig !== 'wolf';
  const src = assets.get(def.base);
  const model = skClone(src.scene) as THREE.Object3D;
  model.name = `model:${key}`;
  for (const n of def.hide ?? []) {
    const node = findNode(model, n);
    if (node) node.visible = false;
  }
  const meshes: THREE.Mesh[] = [];
  const extraGeometries: THREE.BufferGeometry[] = [];
  const look = appearance ?? def.appearance;
  let needsScalp = false;
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let hidden = false;
    for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) hidden = true;
    if (hidden) return;
    if (look && def.appearance && removeStockHair(m, extraGeometries)) needsScalp = true;
    // KayKit meshes use a multi-colour atlas: dyeing the entire head/body a second
    // time would tint the eyes and turn gold buttons into navy ones.
    if (def.appearance && !appearance) m.userData.appearanceIgnore = true;
    const srcMat = m.material as THREE.MeshStandardMaterial;
    let map = srcMat.map;
    if (map && (def.recolor?.length || muted)) {
      const tk = `${key}|${def.base}|${muted ? CHARACTER_SATURATION : 1}`;
      let t = textureCache.get(tk);
      if (!t) {
        t = recolorTexture(map, def.recolor ?? [], 512, muted ? { saturation: CHARACTER_SATURATION } : {});
        t.userData.shared = true;
        textureCache.set(tk, t);
      }
      map = t;
    }
    const glow = srcMat.emissive && srcMat.emissive.r + srcMat.emissive.g > 0.4;
    m.material = mats.get({
      kind: 'character',
      source: srcMat,
      map,
      roughness: CHARACTER_ROUGHNESS,
      ...(def.tint ? { tint: new THREE.Color().setRGB(...def.tint) } : {}),
      ...(glow ? { emissive: srcMat.emissive, emissiveIntensity: 1.2 } : {}),
    });
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    meshes.push(m);
    onMesh?.('character', m);
  });
  // Выше и стройнее (гуманоиды и скелеты); голову уменьшает аниматор поверх позы.
  model.scale.set(shape.x, shape.y, shape.z);

  // Тёмная шапочка-повязка (второй тип бандита: «отчисленный» громила).
  if (def.extras?.includes('cap')) {
    const head = findNode(model, 'head');
    if (head) {
      const mat = mats.get({ kind: 'character', color: '#3a2f2a', roughness: 0.9 });
      const capGeo = new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const cap = new THREE.Mesh(capGeo, mat);
      cap.position.set(0, 0.6, -0.02);
      cap.scale.set(1.04, 0.78, 1.04);
      cap.castShadow = true;
      head.add(cap);
      meshes.push(cap);
      const knotGeo = new THREE.ConeGeometry(0.08, 0.3, 5);
      const knot = new THREE.Mesh(knotGeo, mat);
      knot.position.set(0.18, 0.62, -0.5);
      knot.rotation.set(-2.2, 0, 0.4);
      head.add(knot);
      meshes.push(knot);
      extraGeometries.push(capGeo, knotGeo);
    }
  }
  // Повязка на глазу экзаменатора.
  if (def.extras?.includes('eyepatch')) {
    const head = findNode(model, 'head');
    if (head) {
      const mat = mats.get({ kind: 'character', color: '#1d1716', roughness: 0.8 });
      const patchGeo = new THREE.CircleGeometry(0.11, 10);
      const patch = new THREE.Mesh(patchGeo, mat);
      patch.position.set(-0.16, 0.54, 0.475);
      head.add(patch);
      const strapGeo = new THREE.TorusGeometry(0.47, 0.016, 4, 28);
      const strap = new THREE.Mesh(strapGeo, mat);
      strap.position.set(0, 0.6, 0);
      strap.rotation.set(Math.PI / 2 - 0.25, 0.35, 0);
      head.add(strap);
      meshes.push(patch, strap);
      extraGeometries.push(patchGeo, strapGeo);
    }
  }
  let height = shape.height;
  if (look && def.rig !== 'wolf') {
    const known = new Set<THREE.Object3D>(meshes);
    if (needsScalp) {
      // Stock faces are open behind the temples. Close them even for the bald creator option.
      const skull = new THREE.SphereGeometry(1, 16, 12).scale(0.47, 0.48, 0.455);
      extraGeometries.push(skull);
      const skin = new THREE.Mesh(skull, mats.get({ kind: 'character', color: look.skinTone }));
      skin.userData.appearanceIgnore = true;
      skin.name = 'appearance:scalp';
      skin.position.set(0, 0.435, -0.045);
      skin.castShadow = true;
      findNode(model, 'head')?.add(skin);
    }
    applyCharacterAppearance(
      model,
      appearance ? look : { ...look, portraitId: key },
      materialHook ? { materialHook } : {},
    );
    height *= proportions(look).height;
    model.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || known.has(m)) return;
      meshes.push(m);
      onMesh?.('character', m);
    });
  }

  const root = new THREE.Group();
  root.name = `entity:${c.id}`;
  root.add(model);
  const collider = new THREE.Mesh(
    new THREE.CylinderGeometry(def.radius, def.radius, height, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  collider.position.y = height / 2;
  collider.name = `collider:${c.id}`;
  root.add(collider);

  const animator = new Animator(model, src.animations, clipMapFor(def.rig), { headScale: shape.headScale });
  animator.setBase('idle', { instant: true });
  // Небольшой сдвиг фазы, чтобы толпа не дышала в унисон (через аниматор — с масштабом головы с первого кадра).
  animator.update(Math.random() * 2);

  const baseMeshCount = meshes.length;
  let equipment: EquipmentRig | null = null;
  const syncEquipmentMeshes = () => {
    meshes.length = baseMeshCount;
    if (!equipment) return;
    for (const m of equipment.meshes) meshes.push(m);
  };
  if (def.rig !== 'wolf') {
    equipment = createEquipmentRig(assets, model, {
      templateId: c.templateId,
      mats,
      ...(onMesh ? { onMesh } : {}),
      onChange: syncEquipmentMeshes,
    });
    equipment.apply(c, state);
    syncEquipmentMeshes();
  }
  return {
    id: c.id,
    key,
    def,
    root,
    model,
    animator,
    equipment,
    collider,
    meshes,
    height,
    dispose() {
      animator.dispose();
      equipment?.dispose();
      disposeAppearance(model);
      for (const geo of extraGeometries) geo.dispose();
      extraGeometries.length = 0;
      collider.geometry.dispose();
      (collider.material as THREE.Material).dispose();
    },
  };
}

export function disposeCharacterTextures(): void {
  for (const t of textureCache.values()) t.dispose();
  textureCache.clear();
}
