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
import type { AssetLoader } from '../assets';
import type { MaterialFactory, MaterialHook, MaterialKind } from '../materials/palette';
import { type RecolorRule, recolorTexture } from '../materials/recolor';
import { cloneSurface } from '../materials/surfaces';
import { cloneRig, disposeSkeletons } from '../skinned';
import { SpellGeometry, TAU } from '../vfx/spellGeometry';
import {
  Animator,
  type AnimState,
  type BaseState,
  type CharacterAnimator,
  type ClipMap,
  type PlayHandle,
} from './animator';
import { applyCharacterAppearance, type CharacterAppearance3D, disposeAppearance, proportions } from './appearance3d';
import { BESTIARY12_MODELS, bestiaryModelIdOf, createBestiaryCharacter } from './bestiary12Models';
import { createEquipmentRig, type EquipmentRig, findNode } from './equipmentVisuals';
import {
  createProceduralBossCharacter,
  createProceduralFiendCharacter,
  proceduralBossIdOf as legacyBossIdOf,
  PROCEDURAL_BOSS_DEFS,
  PROCEDURAL_FIEND_DEFS,
  type ProceduralBossId,
  type ProceduralFiendId,
  type ProceduralFiendVariant,
  proceduralFiendIdOf,
  proceduralFiendVariantOf,
} from './highModels';
import { legendaryAura } from './legendaryAura';
import { dressPortrait } from './portraitCostume';
import {
  createProceduralBeastCharacter,
  createProceduralSummonCharacter,
  proceduralSummonIdOf as legacySummonIdOf,
  PROCEDURAL_BEAST_DEFS,
  PROCEDURAL_SUMMON_DEFS,
  type ProceduralBeastForm,
  type ProceduralSummonId,
} from './proceduralCreatures';
import { batchSkin } from './skinBatch';
import { createWave2cBossCharacter, WAVE2C_BOSS_DEFS, type Wave2cBossId, wave2cBossIdOf } from './wave2cModels';
import { createWave2dBossCharacter, WAVE2D_BOSS_DEFS, type Wave2dBossId, wave2dBossIdOf } from './wave2dModels';
import { createWave4aCharacter, WAVE4A_MODELS, wave4aModelIdOf } from './wave4aModels';

// The scene uses these same predicates before asset loading. Keep the older, catalog-specific
// definition tables intact: their entries enumerate the templates for their respective waves.
type ModelRef = Pick<Creature, 'modelKey'> & { templateId?: string };
export function proceduralBossIdOf(c: ModelRef) {
  const id = wave4aModelIdOf(c);
  return id && id !== 'bladeOfDisasterToken' ? id : (bestiaryModelIdOf(c) ?? legacyBossIdOf(c));
}
export function proceduralSummonIdOf(c: ModelRef) {
  const id = wave4aModelIdOf(c);
  return id === 'bladeOfDisasterToken' ? id : legacySummonIdOf(c);
}

export type {
  ProceduralBeastForm,
  ProceduralBossId,
  ProceduralFiendId,
  ProceduralFiendVariant,
  ProceduralSummonId,
  Wave2cBossId,
  Wave2dBossId,
};
export {
  PROCEDURAL_BEAST_DEFS,
  PROCEDURAL_BOSS_DEFS,
  PROCEDURAL_FIEND_DEFS,
  PROCEDURAL_SUMMON_DEFS,
  proceduralFiendIdOf,
  proceduralFiendVariantOf,
  WAVE2C_BOSS_DEFS,
  WAVE2D_BOSS_DEFS,
  WAVE4A_MODELS,
  wave2cBossIdOf,
  wave2dBossIdOf,
  wave4aModelIdOf,
};

export type RigKind = 'kaykit' | 'skeleton' | 'wolf' | 'procedural';

const TRUE_POLYMORPH_DEFS = {
  adultRedDragon: WAVE2C_BOSS_DEFS.adultCrimsonDragon,
  adultGoldDragon: WAVE2C_BOSS_DEFS.adultCrimsonDragon,
  fireGiant: WAVE2C_BOSS_DEFS.stormTempestGiant,
  stormGiant: WAVE2C_BOSS_DEFS.stormTempestGiant,
  ironGolem: PROCEDURAL_BOSS_DEFS.titanIronGolem,
};
export type WildShapeForm = 'wolf' | 'direWolf' | ProceduralBeastForm | keyof typeof TRUE_POLYMORPH_DEFS;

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
  skinTone = '#fac3a0',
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
          { from: '#c1cbcd', to: outfitSecondary },
          { from: '#818b90', to: outfitPrimary },
        ]
      : base === 'Rogue'
        ? [
            { from: '#086253', to: cloakColor },
            { from: '#008454', to: outfitPrimary },
            { from: '#67b46f', to: accentColor },
            { from: '#b27052', to: outfitSecondary, tol: 10 },
            { from: '#995842', to: outfitPrimary },
            { from: '#f5bd98', to: skinTone, tol: 8 },
            { from: '#f3b28b', to: skinTone, tol: 10 },
            { from: '#e3b494', to: skinTone, tol: 10 },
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
    appearance: { speciesId: 'human', skinTone, heightScale: 1, ...look },
  };
}

/**
 * Решения по персонажам (B4): база, перекраска, что скрыть.
 * Цвета `from` — средние цвета ячеек атласа KayKit (см. отчёт), `to` — палитра сеттинга.
 */
export const CHARACTER_DEFS: Record<string, CharacterDef> = {
  ...Object.fromEntries(Object.values(PROCEDURAL_SUMMON_DEFS).map((def) => [def.base, def])),
  'proc:fiendishSpirit': PROCEDURAL_FIEND_DEFS.fiendishSpirit,
  'proc:fiendishSpirit:demon': PROCEDURAL_FIEND_DEFS.fiendishSpiritDemon,
  'proc:fiendishSpirit:devil': PROCEDURAL_FIEND_DEFS.fiendishSpiritDevil,
  'proc:fiendishSpirit:yugoloth': PROCEDURAL_FIEND_DEFS.fiendishSpiritYugoloth,
  'proc:hornedAbyssalFiend': PROCEDURAL_BOSS_DEFS.hornedAbyssalFiend,
  'proc:arcaneArchon': PROCEDURAL_BOSS_DEFS.arcaneArchon,
  'proc:archmageOfEclipse': PROCEDURAL_BOSS_DEFS.archmageOfEclipse,
  'proc:titanIronGolem': PROCEDURAL_BOSS_DEFS.titanIronGolem,
  'proc:stormTempestGiant': WAVE2C_BOSS_DEFS.stormTempestGiant,
  'proc:vampireDreadLord': WAVE2C_BOSS_DEFS.vampireDreadLord,
  'proc:starspawnBeholder': WAVE2C_BOSS_DEFS.starspawnBeholder,
  'proc:adultCrimsonDragon': WAVE2C_BOSS_DEFS.adultCrimsonDragon,
  'proc:dragonCrimson': WAVE2C_BOSS_DEFS.adultCrimsonDragon,
  ...Object.fromEntries(Object.values(WAVE2D_BOSS_DEFS).map((def) => [def.base, def])),
  ...BESTIARY12_MODELS,
  ...Object.fromEntries(Object.values(BESTIARY12_MODELS).map((def) => [def.base, def])),
  ...WAVE4A_MODELS,
  ...Object.fromEntries(Object.values(WAVE4A_MODELS).map((def) => [def.base, def])),
  'proc:summon:bladeOfDisasterToken': WAVE4A_MODELS.bladeOfDisasterToken,
  'kairen-irsan': cadet('Knight', 0.8, 0.38, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#f2c850',
    outfitStyle: 'light',
    outfitPrimary: '#1e283b',
    outfitSecondary: '#75505c',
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
    cloakColor: '#992638',
  }),
  'tamir-vale': cadet('Knight', 0.84, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#1f3666',
    outfitStyle: 'medium',
    outfitPrimary: '#242d52',
    outfitSecondary: '#778baf',
    accentColor: '#d8b25a',
    cloakColor: '#292e54',
  }),
  'pim-okar': cadet('Mage', 0.78, 0.3, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#e8ecf5',
    outfitStyle: 'robe',
    outfitPrimary: '#dbc7ac',
    outfitSecondary: '#2f2726',
    accentColor: '#cfa852',
    cloakColor: '#3a3030',
  }),
  'siren-infinite': cadet('Mage', 0.79, 0.35, {
    bodyType: 'slim',
    hairStyle: 'spiky',
    hairColor: '#ecba40',
    outfitStyle: 'robe',
    outfitPrimary: '#24232a',
    outfitSecondary: '#1a1920',
    accentColor: '#d4ac54',
    cloakColor: '#433350',
  }),
  'amy-crimson': cadet('Knight', 0.8, 0.37, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#a82e2b',
    outfitStyle: 'light',
    outfitPrimary: '#5e1d25',
    outfitSecondary: '#261f24',
    accentColor: '#d4ac54',
    cloakColor: '#812139',
  }),
  'eugene-reincarnated': cadet('Knight', 0.85, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'spiky',
    hairColor: '#bfc7d4',
    outfitStyle: 'medium',
    outfitPrimary: '#252a38',
    outfitSecondary: '#4a4e58',
    accentColor: '#cfa552',
    cloakColor: '#324467',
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
    cloakColor: '#543377',
  }),
  'royal-guard': cadet('Knight', 0.86, 0.41, {
    bodyType: 'athletic',
    hairStyle: 'bald', // The sallet replaces the entire crown, not the face.
    hairColor: '#553833',
    outfitStyle: 'heavy',
    outfitPrimary: '#7085aa',
    outfitSecondary: '#d8e6ff',
    accentColor: '#ffc354',
    cloakColor: '#ba153b',
  }),
  'dark-archmage': cadet('Mage', 0.86, 0.37, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#e4ebff',
    outfitStyle: 'robe',
    outfitPrimary: '#25205d',
    outfitSecondary: '#6436a1',
    accentColor: '#efb755',
    cloakColor: '#492488',
  }),
  'iron-king': cadet('Knight', 0.94, 0.47, {
    bodyType: 'sturdy',
    hairStyle: 'short',
    hairColor: '#362934',
    outfitStyle: 'heavy',
    outfitPrimary: '#181b2b',
    outfitSecondary: '#343e57',
    accentColor: '#edae45',
    cloakColor: '#a30b2b',
  }),
  'spellbreaker-knight': cadet('Rogue', 0.85, 0.38, {
    bodyType: 'athletic',
    hairStyle: 'bald',
    hairColor: '#251f30',
    outfitStyle: 'medium',
    outfitPrimary: '#2d2e40',
    outfitSecondary: '#444e66',
    accentColor: '#f0b342',
    cloakColor: '#a81534',
  }),
  'bandit-captain': cadet('Rogue', 0.85, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'spiky',
    hairColor: '#392732',
    outfitStyle: 'light',
    outfitPrimary: '#33273c',
    outfitSecondary: '#69392d',
    accentColor: '#e1a34d',
    cloakColor: '#8a2337',
  }),
  scout: cadet('Rogue', 0.79, 0.35, {
    bodyType: 'slim',
    hairStyle: 'hood',
    hairColor: '#6e4129',
    outfitStyle: 'light',
    outfitPrimary: '#975631',
    outfitSecondary: '#492c28',
    accentColor: '#e1bb6e',
    cloakColor: '#566f34',
  }),
  'caravan-guard': cadet('Knight', 0.82, 0.39, {
    bodyType: 'athletic',
    hairStyle: 'bald',
    hairColor: '#38282a',
    outfitStyle: 'medium',
    outfitPrimary: '#88472b',
    outfitSecondary: '#536989',
    accentColor: '#ddb074',
    cloakColor: '#994536',
  }),
  'caravan-captain': cadet('Knight', 0.86, 0.41, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#452b28',
    outfitStyle: 'medium',
    outfitPrimary: '#493334',
    outfitSecondary: '#3c3841',
    accentColor: '#bd9663',
    cloakColor: '#4b2f3c',
  }),
  'caravan-mage': cadet('Mage', 0.8, 0.36, {
    bodyType: 'slim',
    hairStyle: 'hood',
    hairColor: '#221b27',
    outfitStyle: 'robe',
    outfitPrimary: '#821d34',
    outfitSecondary: '#191721',
    accentColor: '#e4ae55',
    cloakColor: '#493554',
  }),
  'caravan-driver': cadet('Rogue', 0.74, 0.37, {
    bodyType: 'athletic',
    hairStyle: 'bald',
    hairColor: '#88776c',
    outfitStyle: 'light',
    outfitPrimary: '#935434',
    outfitSecondary: '#63382d',
    accentColor: '#dcab65',
    cloakColor: '#435b55',
  }),
  'rival-captain': cadet('Knight', 0.85, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'spiky',
    hairColor: '#eff5ff',
    outfitStyle: 'heavy',
    outfitPrimary: '#15254e',
    outfitSecondary: '#6382b2',
    accentColor: '#edfaff',
    cloakColor: '#234baa',
  }),
  'rival-mage': cadet('Mage', 0.79, 0.35, {
    bodyType: 'slim',
    hairStyle: 'long',
    hairColor: '#403068',
    outfitStyle: 'robe',
    outfitPrimary: '#453188',
    outfitSecondary: '#201937',
    accentColor: '#ffce68',
    cloakColor: '#48298b',
  }),
  'rival-archer': cadet('Rogue', 0.81, 0.36, {
    bodyType: 'slim',
    hairStyle: 'short',
    hairColor: '#8c4227',
    outfitStyle: 'light',
    outfitPrimary: '#955332',
    outfitSecondary: '#492921',
    accentColor: '#efbe6b',
    cloakColor: '#19805f',
  }),
  'rival-cleric': cadet('Knight', 0.8, 0.38, {
    bodyType: 'athletic',
    hairStyle: 'braid',
    hairColor: '#ffcd66',
    outfitStyle: 'heavy',
    outfitPrimary: '#fff2d6',
    outfitSecondary: '#8a9fc8',
    accentColor: '#f6b93c',
    cloakColor: '#f6dfb4',
  }),
  'horven-dol': cadet('Knight', 0.8, 0.4, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#a8a6aa',
    outfitStyle: 'medium',
    outfitPrimary: '#22283c',
    outfitSecondary: '#394462',
    accentColor: '#e0be82',
    cloakColor: '#922439',
  }),
  'corvin-gast': cadet('Rogue', 0.86, 0.4, {
    bodyType: 'slim',
    hairStyle: 'ponytail',
    hairColor: '#382732',
    outfitStyle: 'light',
    outfitPrimary: '#242331',
    outfitSecondary: '#151421',
    accentColor: '#d89f50',
    cloakColor: '#702240',
  }),
  bandit: cadet('Rogue', 0.78, 0.37, {
    bodyType: 'slim',
    hairStyle: 'hood',
    hairColor: '#251d26',
    outfitStyle: 'light',
    outfitPrimary: '#503c40',
    outfitSecondary: '#271e29',
    accentColor: '#ae8859',
    cloakColor: '#414766',
  }),
  'bandit:b': cadet('Rogue', 0.79, 0.38, {
    bodyType: 'athletic',
    hairStyle: 'spiky',
    hairColor: '#3c2922',
    outfitStyle: 'medium',
    outfitPrimary: '#5c3531',
    outfitSecondary: '#454557',
    accentColor: '#bb8052',
    cloakColor: '#872e37',
  }),
  'lissa-magpie': cadet('Rogue', 0.76, 0.35, {
    bodyType: 'slim',
    hairStyle: 'ponytail',
    hairColor: '#242137',
    outfitStyle: 'light',
    outfitPrimary: '#385042',
    outfitSecondary: '#322739',
    accentColor: '#d4e5e9',
    cloakColor: '#146473',
  }),
  skeleton: {
    base: `${SK}Skeleton_Warrior`,
    rig: 'skeleton',
    scale: 0.8,
    hide: [],
    radius: 0.36,
    recolor: [
      { from: '#ccb199', to: '#dbbf91' },
      { from: '#e8ceb4', to: '#f3deb2' },
      { from: '#7c8081', to: '#957051', tol: 8 },
      { from: '#828c91', to: '#a77c51' },
      { from: '#4b5156', to: '#40394c' },
      { from: '#ac2741', to: '#962f40' },
      { from: '#6d233c', to: '#592038' },
      { from: '#575884', to: '#434864' },
    ],
  },
  'skeleton:b': {
    base: `${SK}Skeleton_Minion`,
    rig: 'skeleton',
    scale: 0.8,
    radius: 0.36,
    recolor: [
      { from: '#ccb199', to: '#dfcfb4' },
      { from: '#e8ceb4', to: '#fff2ca' },
      { from: '#7c8081', to: '#59718d' },
      { from: '#ac2741', to: '#287e7c' },
    ],
  },
  // «Большой серый волк» вожака: крупнее и теплее исходного бирюзового меха.
  wolf: { base: 'oga-animated-wolf/wolf', rig: 'wolf', scale: 1.0, radius: 0.5, tint: [4.1, 2.6, 2.3] },
  // ─── Расширенный бестиарий симулятора боёв ───
  goblin: cadet(
    'Rogue',
    0.56,
    0.3,
    {
      bodyType: 'sturdy',
      hairStyle: 'spiky',
      hairColor: '#493145',
      outfitStyle: 'light',
      outfitPrimary: '#924627',
      outfitSecondary: '#50313a',
      accentColor: '#ffbf57',
      cloakColor: '#9e3824',
    },
    '#83ae49',
  ),
  'goblin-archer': cadet(
    'Rogue',
    0.57,
    0.3,
    {
      bodyType: 'athletic',
      hairStyle: 'hood',
      hairColor: '#483146',
      outfitStyle: 'light',
      outfitPrimary: '#775031',
      outfitSecondary: '#563033',
      accentColor: '#ffc45b',
      cloakColor: '#24634e',
    },
    '#83ae49',
  ),
  'skeleton-archer': {
    base: `${SK}Skeleton_Rogue`,
    rig: 'skeleton',
    scale: 0.78,
    hide: [],
    radius: 0.35,
    recolor: [
      { from: '#e8ceb4', to: '#dfd0a4' }, // выбеленные кости
      { from: '#ccb199', to: '#ebdfbd' },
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
    tint: [2.4, 2.35, 3.8],
  },
  'bandit-bruiser': cadet('Knight', 0.87, 0.44, {
    bodyType: 'athletic',
    hairStyle: 'bald',
    hairColor: '#271d23',
    outfitStyle: 'heavy',
    outfitPrimary: '#36222a',
    outfitSecondary: '#343342',
    accentColor: '#d68a4d',
    cloakColor: '#991a30',
  }),
  'battle-mage': cadet('Mage', 0.8, 0.36, {
    bodyType: 'athletic',
    hairStyle: 'short',
    hairColor: '#ac4633',
    outfitStyle: 'robe',
    outfitPrimary: '#3549a2',
    outfitSecondary: '#201944',
    accentColor: '#f9c360',
    cloakColor: '#a52444',
  }),
  assassin: cadet('Rogue', 0.81, 0.36, {
    bodyType: 'slim',
    hairStyle: 'hood',
    hairColor: '#231b33',
    outfitStyle: 'light',
    outfitPrimary: '#542239',
    outfitSecondary: '#242337',
    accentColor: '#adbed8',
    cloakColor: '#302b48',
  }),
};

/** Профиль процедурного призрачного клинка (`spiritual-weapon`). */
export const SPIRITUAL_WEAPON_DEF: CharacterDef = {
  base: 'proc:spiritual-weapon',
  rig: 'procedural',
  scale: 1,
  radius: 0.36,
};

/** Профили 3D-форм Дикого облика (`wildShape`) и Превращения (`polymorph`). */
export const WILD_SHAPE_DEFS: Record<WildShapeForm, CharacterDef> = {
  wolf: {
    base: 'oga-animated-wolf/wolf',
    rig: 'wolf',
    scale: 1.0,
    radius: 0.5,
    tint: [3.2, 2.0, 1.9],
  },
  direWolf: {
    base: 'oga-animated-wolf/wolf',
    rig: 'wolf',
    scale: 1.32,
    widen: 1.08,
    radius: 0.62,
    tint: [2.35, 2.55, 3.15],
  },
  ...PROCEDURAL_BEAST_DEFS,
  ...TRUE_POLYMORPH_DEFS,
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
    return { x: def.scale * widen, y: def.scale, z: def.scale * widen, headScale: 1, height: 0.85 * def.scale };
  }
  if (def.rig === 'procedural') {
    const baseHeight = (def as { height?: number }).height ?? 1.75;
    return { x: def.scale * widen, y: def.scale, z: def.scale * widen, headScale: 1, height: baseHeight * def.scale };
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
  if (key === 'spiritual-weapon') return { key: 'spiritual-weapon', def: SPIRITUAL_WEAPON_DEF };
  const alt = `${key}:b`;
  const second = /2$/.test(c.id);
  if (second && CHARACTER_DEFS[alt]) return { key: alt, def: CHARACTER_DEFS[alt] as CharacterDef };
  const def = CHARACTER_DEFS[key];
  return def ? { key, def } : { key: 'fallback', def: FALLBACK };
}

/** Модели, нужные для всех персонажей среза. */
export const CHARACTER_MODELS = [
  ...new Set([...Object.values(CHARACTER_DEFS), FALLBACK].filter((d) => d.rig !== 'procedural').map((d) => d.base)),
];

const martial: ClipMap = {
  attack_heavy: {
    clip: ['2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Stab'],
    impactAt: 0.5,
    contact: { '2H_Melee_Attack_Slice': 0.405, '2H_Melee_Attack_Stab': 0.32 },
    timeScale: 1.26,
    endAt: 0.86,
  },
  rally: { clip: 'Cheer', impactAt: 0.22, timeScale: 1.45, endAt: 0.75 },
  guard: { clip: 'Block', impactAt: 0.32, timeScale: 1.25 },
  invoke: { clip: 'Spellcast_Raise', impactAt: 0.35, timeScale: 1.65, endAt: 0.88 },
  phase_blink: { clip: ['Dodge_Forward', 'Dodge_Backward'], impactAt: 0.46, timeScale: 1.5, endAt: 0.82 },
  elemental_burst: { clip: ['2H_Melee_Attack_Spin', 'Spellcast_Raise'], impactAt: 0.44, timeScale: 1.2, endAt: 0.88 },
};
const CLIPS: Record<RigKind, ClipMap> = {
  kaykit: {
    ...martial,
    channel: { clip: ['Spellcast_Long', 'Spellcast_Raise'], impactAt: 0.42, timeScale: 1.08, endAt: 0.88 },
    smite_cleave: {
      clip: ['2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice'],
      impactAt: 0.46,
      timeScale: 1.15,
      endAt: 0.88,
    },
    ward_guard: { clip: ['Blocking', 'Block'], impactAt: 0.3, timeScale: 1.2, endAt: 0.85 },
    beast_roar: { clip: ['Cheer', 'Spellcast_Raise'], impactAt: 0.34, timeScale: 1.25, endAt: 0.82 },
    proneLoop: { clip: 'Sit_Floor_Idle' },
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
    ...martial,
    channel: { clip: ['Spellcast_Summon', 'Spellcast_Long'], impactAt: 0.42, timeScale: 1.08, endAt: 0.88 },
    smite_cleave: {
      clip: ['1H_Melee_Attack_Jump_Chop', '2H_Melee_Attack_Chop'],
      impactAt: 0.46,
      timeScale: 1.15,
      endAt: 0.88,
    },
    ward_guard: { clip: ['Block', 'Block_Hit'], impactAt: 0.3, timeScale: 1.2, endAt: 0.85 },
    beast_roar: { clip: ['Taunt', 'Cheer'], impactAt: 0.34, timeScale: 1.25, endAt: 0.82 },
    idle: { clip: 'Idle_Combat' },
    walk: { clip: 'Walking_A' },
    run: { clip: 'Running_A' },
    attack_melee: { clip: ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal'], impactAt: 0.42 },
    attack_ranged: { clip: ['2H_Ranged_Shoot', '1H_Ranged_Shoot'], impactAt: 0.45 },
    cast: { clip: 'Spellcast_Shoot', impactAt: 0.5 },
    hit: { clip: ['Hit_A', 'Hit_B'] },
    dodge: { clip: ['Dodge_Backward', 'Block'], endAt: 0.85 },
    downed: { clip: 'Death_A' },
    death: { clip: 'Death_C_Skeletons' },
    jump: { clip: 'Running_B' },
    interact: { clip: 'Interact' },
    spawn: { clip: 'Skeletons_Awaken_Floor', impactAt: 0.3 },
  },
  wolf: {
    idle: { clip: 'idle' },
    attack_heavy: { clip: 'ATK1', impactAt: 0.45 },
    rally: { clip: 'ATK2' },
    guard: { clip: 'rotation', endAt: 0.5 },
    invoke: { clip: 'ATK2' },
    channel: { clip: 'ATK2', impactAt: 0.4, timeScale: 0.9 },
    smite_cleave: { clip: 'ATK1', impactAt: 0.45, timeScale: 1.1 },
    ward_guard: { clip: 'rotation', impactAt: 0.3, endAt: 0.55 },
    phase_blink: { clip: 'run', impactAt: 0.45, timeScale: 1.6, endAt: 0.65 },
    elemental_burst: { clip: 'rotation', impactAt: 0.45, timeScale: 1.35, endAt: 0.85 },
    beast_roar: { clip: 'ATK2', impactAt: 0.35, timeScale: 1.05 },
    // У волка нет шага: бег с уменьшенной скоростью.
    walk: { clip: 'run', timeScale: 0.55 },
    run: { clip: 'run', timeScale: 1.1 },
    attack_melee: { clip: ['ATK1', 'ATK2'], impactAt: 0.45 },
    attack_ranged: { clip: 'ATK2', impactAt: 0.45 },
    cast: { clip: 'ATK2', impactAt: 0.45 },
    hit: { clip: 'hit' },
    dodge: { clip: 'rotation', endAt: 0.6 },
    proneLoop: { clip: 'idle', timeScale: 1.55 },
    downed: { clip: 'death' },
    death: { clip: 'death' },
    jump: { clip: 'ATK2', impactAt: 0.5 },
    interact: { clip: 'idle' },
    spawn: { clip: 'idle' },
  },
  procedural: {},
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
  animator: CharacterAnimator;
  equipment: EquipmentRig | null;
  /** Коллайдер пикинга (дочерний невидимый цилиндр). */
  collider: THREE.Object3D;
  /** Видимые меши (контуры подсветки). */
  meshes: THREE.Mesh[];
  /** Высота головы над ногами, м (для эффектов и значков). */
  height: number;
  dispose(): void;
}

interface ProceduralOneShot {
  state: AnimState;
  elapsed: number;
  duration: number;
  impactAt: number;
  timeScale: number;
  variant: number;
  fired: boolean;
  resolveImpact: () => void;
  resolveDone: () => void;
}

interface FadeMatEntry {
  mat: THREE.Material;
  baseOpacity: number;
  baseEmissiveIntensity: number;
}

/**
 * Процедурный аниматор парящего призрачного клинка (`spiritual-weapon`):
 * - `idle`: плавное парение на ~1.1 м с мягким покачиванием и вращением;
 * - `walk`/`run`: наклон вперёд и быстрый парящий полёт;
 * - `attack_melee`/`attack_ranged`/`cast`: резкий светящийся замах и рубящий удар с быстрым `impact` и `done`;
 * - `death`: быстрое растворение вверх.
 */
export class SpiritualWeaponAnimator implements CharacterAnimator {
  private base: BaseState = 'idle';
  private current: AnimState = 'idle';
  private oneShot: ProceduralOneShot | null = null;
  private clock = 0;
  private lean = 0;
  locomotionScale = 1;

  constructor(
    private readonly swordPivot: THREE.Object3D,
    private readonly runeHalo: THREE.Object3D,
    private readonly fadeMats: readonly FadeMatEntry[],
  ) {
    this.applyPose();
  }

  get state(): AnimState {
    return this.current;
  }

  get baseState(): BaseState {
    return this.base;
  }

  get busy(): boolean {
    return this.oneShot !== null;
  }

  has(_s: AnimState | 'downedLoop' | 'deadPose'): boolean {
    return true;
  }

  setBase(b: BaseState, opts: { instant?: boolean } = {}): void {
    this.base = b;
    if (!this.oneShot) {
      this.current = b === 'dead' ? 'death' : (b as AnimState);
      if (opts.instant) {
        this.lean = this.travelLean();
        this.applyPose();
      }
    }
  }

  setLocomotionScale(k: number): void {
    this.locomotionScale = Math.max(0.2, k);
  }

  play(s: AnimState, opts: { variant?: number; timeScale?: number } = {}): PlayHandle {
    if (s === 'idle' || s === 'walk' || s === 'run') {
      this.setBase(s);
      return { impact: Promise.resolve(), done: Promise.resolve() };
    }
    this.finishPending();
    let resolveImpact!: () => void;
    let resolveDone!: () => void;
    const impact = new Promise<void>((r) => {
      resolveImpact = r;
    });
    const done = new Promise<void>((r) => {
      resolveDone = r;
    });
    const isStrike =
      s === 'attack_melee' ||
      s === 'attack_heavy' ||
      s === 'attack_ranged' ||
      s === 'cast' ||
      s === 'smite_cleave' ||
      s === 'elemental_burst';
    const duration = isStrike ? 0.44 : s === 'death' ? 0.42 : s === 'spawn' ? 0.38 : 0.32;
    const impactAt = isStrike ? 0.18 : s === 'death' ? 0.16 : duration * 0.45;
    this.oneShot = {
      state: s,
      elapsed: 0,
      duration,
      impactAt,
      timeScale: Math.max(0.1, opts.timeScale ?? 1),
      variant: opts.variant ?? 0,
      fired: false,
      resolveImpact,
      resolveDone,
    };
    this.current = s;
    this.applyPose();
    return { impact, done };
  }

  private finishPending(): void {
    const o = this.oneShot;
    if (!o) return;
    this.oneShot = null;
    o.resolveImpact();
    o.resolveDone();
  }

  private setOpacityAndGlow(opacityScale: number, glowBoost: number): void {
    for (let i = 0; i < this.fadeMats.length; i++) {
      const entry = this.fadeMats[i] as FadeMatEntry;
      entry.mat.opacity = entry.baseOpacity * opacityScale;
      const em = entry.mat as THREE.Material & { emissiveIntensity?: number };
      if (typeof em.emissiveIntensity === 'number') {
        em.emissiveIntensity = entry.baseEmissiveIntensity * glowBoost;
      }
    }
  }

  private applyPose(): void {
    const t = this.clock;
    const haloScale = 1 + 0.06 * Math.sin(t * 3.2);
    this.runeHalo.rotation.y = t * 1.15;
    this.runeHalo.scale.setScalar(haloScale);
    this.runeHalo.visible = true;

    const o = this.oneShot;
    if (o) {
      const u = THREE.MathUtils.clamp(o.elapsed / o.duration, 0, 1);
      if (
        o.state === 'attack_melee' ||
        o.state === 'attack_heavy' ||
        o.state === 'attack_ranged' ||
        o.state === 'cast' ||
        o.state === 'smite_cleave' ||
        o.state === 'elemental_burst'
      ) {
        const side = o.variant % 2 === 0 ? 1 : -1;
        if (u < 0.34) {
          // Резкий светящийся замах назад и вверх.
          const k = Math.sin((u / 0.34) * Math.PI * 0.5);
          this.swordPivot.position.set(-0.08 * side * k, 1.12 + 0.42 * k, -0.24 * k);
          this.swordPivot.rotation.set(-0.9 * k, 0.25 * side * k, 0.42 * side * k);
          this.swordPivot.scale.setScalar(1 + 0.14 * k);
          this.setOpacityAndGlow(1, 1 + 0.7 * k);
        } else if (u < 0.64) {
          // Мощный рубящий удар вперёд через точку контакта.
          const k = Math.sin(((u - 0.34) / 0.3) * Math.PI * 0.5);
          this.swordPivot.position.set(
            THREE.MathUtils.lerp(-0.08 * side, 0.12 * side, k),
            THREE.MathUtils.lerp(1.54, 0.96, k),
            THREE.MathUtils.lerp(-0.24, 0.44, k),
          );
          this.swordPivot.rotation.set(
            THREE.MathUtils.lerp(-0.9, 1.38, k),
            THREE.MathUtils.lerp(0.25 * side, -0.35 * side, k),
            THREE.MathUtils.lerp(0.42 * side, -0.58 * side, k),
          );
          this.swordPivot.scale.setScalar(1.14 + 0.08 * Math.sin(k * Math.PI));
          this.setOpacityAndGlow(1, 1.85);
        } else {
          // Плавное возвращение в парящую стойку.
          const k = (u - 0.64) / 0.36;
          const ease = 1 - (1 - k) * (1 - k);
          this.swordPivot.position.set(
            0.12 * side * (1 - ease),
            THREE.MathUtils.lerp(0.96, 1.1, ease),
            0.44 * (1 - ease),
          );
          this.swordPivot.rotation.set(1.38 * (1 - ease), -0.35 * side * (1 - ease), -0.58 * side * (1 - ease));
          this.swordPivot.scale.setScalar(THREE.MathUtils.lerp(1.14, 1, ease));
          this.setOpacityAndGlow(1, THREE.MathUtils.lerp(1.6, 1, ease));
        }
        return;
      }
      if (o.state === 'death') {
        const fade = Math.max(0, 1 - u);
        this.swordPivot.position.set(0, 1.1 + u * 1.45, 0);
        this.swordPivot.rotation.set(0.15 * u, t * 5.2, 0);
        this.swordPivot.scale.setScalar(Math.max(0.02, 1 - 0.85 * u * u));
        this.runeHalo.scale.setScalar(Math.max(0.02, haloScale * fade));
        this.setOpacityAndGlow(fade, 1 + 0.8 * u);
        return;
      }
      if (o.state === 'spawn') {
        const ease = 1 - (1 - u) ** 3;
        this.swordPivot.position.set(0, THREE.MathUtils.lerp(0.28, 1.1, ease), 0);
        this.swordPivot.rotation.set(0, (1 - ease) * Math.PI * 2, 0);
        this.swordPivot.scale.setScalar(0.25 + 0.75 * ease);
        this.runeHalo.scale.setScalar(0.2 + 0.8 * ease);
        this.setOpacityAndGlow(ease, 1 + 0.9 * (1 - ease));
        return;
      }
      // hit / dodge / jump / interact
      const pulse = Math.sin(u * Math.PI);
      this.swordPivot.position.set(0, 1.1 + 0.16 * pulse, -0.14 * pulse);
      this.swordPivot.rotation.set(-0.32 * pulse, 0.35 * pulse, 0.2 * pulse);
      this.swordPivot.scale.setScalar(1);
      this.setOpacityAndGlow(1, 1 + 0.35 * pulse);
      return;
    }

    if (this.base === 'dead') {
      this.swordPivot.position.set(0, 2.55, 0);
      this.swordPivot.scale.setScalar(0.001);
      this.runeHalo.visible = false;
      this.setOpacityAndGlow(0, 1);
      return;
    }

    this.setOpacityAndGlow(1, 1);
    this.swordPivot.scale.setScalar(1);

    if (this.base === 'run' || this.base === 'walk') {
      const fast = this.base === 'run';
      const freq = (fast ? 7.5 : 5.0) * this.locomotionScale;
      this.swordPivot.position.set(0, 1.14 + Math.sin(t * freq) * 0.08, fast ? 0.1 : 0.05);
      this.swordPivot.rotation.set(this.lean, 0, Math.sin(t * freq * 0.7) * 0.08);
      return;
    }

    if (this.base === 'downed') {
      this.swordPivot.position.set(0, 0.55, 0);
      this.swordPivot.rotation.set(0.75, Math.sin(t * 1.4) * 0.15, 0);
      return;
    }

    // idle: плавное парение на ~1.1 м, мягкое покачивание и лёгкое вращение.
    this.swordPivot.position.set(0, 1.1 + Math.sin(t * 2.6) * 0.1, 0);
    this.swordPivot.rotation.set(
      this.lean + Math.sin(t * 2.1) * 0.06,
      Math.sin(t * 1.1) * 0.38,
      Math.sin(t * 1.7) * 0.08,
    );
  }

  private travelLean() {
    return this.base === 'run' ? 0.49 : this.base === 'walk' ? 0.28 : 0;
  }

  update(dt: number): void {
    this.lean = THREE.MathUtils.damp(this.lean, this.travelLean(), 11, dt);
    this.clock += dt;
    const o = this.oneShot;
    if (o) {
      o.elapsed += dt * o.timeScale;
      if (!o.fired && o.elapsed >= o.impactAt) {
        o.fired = true;
        o.resolveImpact();
      }
      if (o.elapsed >= o.duration) {
        this.oneShot = null;
        if (o.state === 'death') {
          this.base = 'dead';
          this.current = 'death';
        } else if (o.state === 'downed') {
          this.base = 'downed';
          this.current = 'downed';
        } else {
          this.current = this.base === 'dead' ? 'death' : (this.base as AnimState);
        }
        this.applyPose();
        o.resolveImpact();
        o.resolveDone();
        return;
      }
    }
    this.applyPose();
  }

  dispose(): void {
    this.finishPending();
  }
}

/**
 * Процедурная 3D-модель парящего призрачного клинка (`spiritual-weapon`):
 * золотисто-небесный клеймор (лезвие, спектральная аура, перекрестье с кристаллом, рукоять,
 * навершие-кристалл) и светящийся рунический диск у земли.
 */
function createSpiritualWeaponCharacter(
  mats: MaterialFactory,
  c: Creature,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  const def = SPIRITUAL_WEAPON_DEF;
  const geometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const fadeMats: FadeMatEntry[] = [];
  const meshes: THREE.Mesh[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const makeMat = (req: Parameters<MaterialFactory['get']>[0], baseOpacity: number, baseEmissiveIntensity: number) => {
    // Клонируем материал фабрики для индивидуального fade при смерти (без мутации кэша и с сохранением S4-хука).
    const m = cloneSurface(mats.get(req));
    m.transparent = true;
    m.opacity = baseOpacity;
    const em = m as THREE.Material & { emissiveIntensity?: number };
    if (typeof em.emissiveIntensity === 'number') em.emissiveIntensity = baseEmissiveIntensity;
    ownedMaterials.push(m);
    fadeMats.push({ mat: m, baseOpacity, baseEmissiveIntensity });
    return m;
  };

  const bladeMat = makeMat(
    {
      kind: 'character',
      color: '#fff4c8',
      emissive: '#ffd25a',
      emissiveIntensity: 1.55,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.92,
      key: 'proc:spiritual-weapon:blade',
    },
    0.92,
    1.55,
  );
  const auraMat = makeMat(
    {
      kind: 'character',
      color: '#ffe07a',
      emissive: '#ffaa28',
      emissiveIntensity: 1.25,
      roughness: 0.3,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      key: 'proc:spiritual-weapon:aura',
    },
    0.38,
    1.25,
  );
  auraMat.depthWrite = false;
  const goldMat = makeMat(
    {
      kind: 'character',
      color: '#f2c45a',
      emissive: '#d88c1e',
      emissiveIntensity: 0.9,
      roughness: 0.28,
      metalness: 0.72,
      transparent: true,
      opacity: 0.96,
      key: 'proc:spiritual-weapon:gold',
    },
    0.96,
    0.9,
  );
  const gemMat = makeMat(
    {
      kind: 'character',
      color: '#c4f2ff',
      emissive: '#7ad8ff',
      emissiveIntensity: 1.75,
      roughness: 0.15,
      transparent: true,
      opacity: 0.95,
      key: 'proc:spiritual-weapon:gem',
    },
    0.95,
    1.75,
  );
  const haloMat = makeMat(
    {
      kind: 'vfx',
      color: '#ffdf70',
      emissive: '#ffaa22',
      emissiveIntensity: 1.35,
      roughness: 0.4,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      key: 'proc:spiritual-weapon:halo',
    },
    0.62,
    1.35,
  );
  haloMat.depthWrite = false;

  const model = new THREE.Group();
  model.name = 'model:spiritual-weapon';

  const swordPivot = new THREE.Group();
  swordPivot.name = 'spiritual-weapon:sword';
  model.add(swordPivot);

  const addSwordPart = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, includeInOutline = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = includeInOutline;
    m.receiveShadow = false;
    m.frustumCulled = false;
    swordPivot.add(m);
    if (includeInOutline) {
      meshes.push(m);
      onMesh?.('character', m);
    }
    return m;
  };

  // Клинок: верхняя заострённая часть + нижняя основа, приплюснутые в ромбический профиль клеймора.
  const bladeUpper = trackGeo(new THREE.CylinderGeometry(0.004, 0.088, 0.88, 4));
  bladeUpper.rotateY(Math.PI / 4);
  bladeUpper.scale(1, 1, 0.28);
  bladeUpper.translate(0, 0.36, 0);
  addSwordPart('spiritual-weapon:blade-upper', bladeUpper, bladeMat);

  const bladeBase = trackGeo(new THREE.CylinderGeometry(0.088, 0.068, 0.22, 4));
  bladeBase.rotateY(Math.PI / 4);
  bladeBase.scale(1, 1, 0.28);
  bladeBase.translate(0, -0.19, 0);
  addSwordPart('spiritual-weapon:blade-base', bladeBase, bladeMat);

  // Центральное сияющее ребро клинка.
  const fuller = trackGeo(new THREE.BoxGeometry(0.028, 0.82, 0.062));
  fuller.translate(0, 0.24, 0);
  addSwordPart('spiritual-weapon:fuller', fuller, goldMat);

  // Спектральная полупрозрачная оболочка-сияние вокруг лезвия.
  const bladeAura = trackGeo(new THREE.CylinderGeometry(0.012, 0.135, 1.14, 4));
  bladeAura.rotateY(Math.PI / 4);
  bladeAura.scale(1, 1, 0.34);
  bladeAura.translate(0, 0.26, 0);
  addSwordPart('spiritual-weapon:blade-aura', bladeAura, auraMat, false);

  // Крылатое перекрестье (гарда) + небесный кристалл в центре.
  const guardCenter = trackGeo(new THREE.BoxGeometry(0.14, 0.09, 0.09));
  guardCenter.translate(0, -0.32, 0);
  addSwordPart('spiritual-weapon:guard-center', guardCenter, goldMat);

  for (const dir of [-1, 1] as const) {
    const wing = trackGeo(new THREE.ConeGeometry(0.046, 0.28, 4));
    wing.rotateZ(dir * -Math.PI * 0.42);
    wing.translate(dir * 0.18, -0.28, 0);
    addSwordPart(dir < 0 ? 'spiritual-weapon:guard-l' : 'spiritual-weapon:guard-r', wing, goldMat);
  }

  const guardGem = trackGeo(new THREE.OctahedronGeometry(0.056, 0));
  guardGem.scale(0.85, 1.15, 0.9);
  guardGem.translate(0, -0.32, 0);
  addSwordPart('spiritual-weapon:guard-gem', guardGem, gemMat);

  // Рукоять и навершие-кристалл.
  const grip = trackGeo(new THREE.CylinderGeometry(0.028, 0.024, 0.26, 8));
  grip.translate(0, -0.49, 0);
  addSwordPart('spiritual-weapon:grip', grip, goldMat);

  const pommel = trackGeo(new THREE.OctahedronGeometry(0.072, 0));
  pommel.scale(0.95, 1.25, 0.95);
  pommel.translate(0, -0.66, 0);
  addSwordPart('spiritual-weapon:pommel', pommel, gemMat);

  // Мягкий светящийся рунический диск-ореол под парящим мечом.
  const runeHalo = new THREE.Group();
  runeHalo.name = 'spiritual-weapon:halo';
  runeHalo.position.y = 0.08;
  model.add(runeHalo);

  const outerRingGeo = trackGeo(new THREE.RingGeometry(0.32, 0.4, 24));
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerRing = new THREE.Mesh(outerRingGeo, haloMat);
  outerRing.name = 'spiritual-weapon:halo-outer';
  runeHalo.add(outerRing);

  const innerRingGeo = trackGeo(new THREE.RingGeometry(0.16, 0.21, 24));
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRing = new THREE.Mesh(innerRingGeo, haloMat);
  innerRing.name = 'spiritual-weapon:halo-inner';
  runeHalo.add(innerRing);

  const pipGeo = trackGeo(new THREE.OctahedronGeometry(0.042, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const pip = new THREE.Mesh(pipGeo, gemMat);
    pip.position.set(Math.cos(a) * 0.36, 0.05, Math.sin(a) * 0.36);
    runeHalo.add(pip);
  }

  // Double-faced sun script: each diamond clears the fuller, even seen from behind.
  const glyphs = new SpellGeometry();
  for (const z of [-0.043, 0.043]) {
    for (let i = 0; i < 5; i++) {
      const y = i * 0.144 - 0.15;
      const r = 0.049 - i * 0.005;
      for (const sign of [-1, 1]) {
        const tip = new THREE.Vector3(sign * r, y, z);
        glyphs.stroke(new THREE.Vector3(0, y - 0.058, z), tip, 0.013, '#fffada');
        glyphs.stroke(new THREE.Vector3(0, y + 0.058, z), tip, 0.013, '#ffa718');
      }
    }
  }
  const script = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, toneMapped: false });
  ownedMaterials.push(script);
  fadeMats.push({ mat: script, baseOpacity: 1, baseEmissiveIntensity: 0 });
  addSwordPart('spiritual-weapon:runes', trackGeo(glyphs.build()), script, false);
  const dust = new SpellGeometry();
  for (let i = 0; i < 18; i++)
    dust.piece(
      new THREE.OctahedronGeometry(0.032)
        .scale(1, 1.8, 1)
        .translate(0.27 + 0.12 * Math.sin(i), 0.16 + ((i * 0.61) % 1.5), 0)
        .rotateY((i * TAU) / 18),
      i % 3 ? '#ffe46a' : '#fffde0',
    );
  const motes = new THREE.Mesh(trackGeo(dust.build()), script);
  motes.name = 'spiritual-weapon:motes';
  runeHalo.add(motes);

  const height = 1.75;
  const root = new THREE.Group();
  root.name = `entity:${c.id}`;
  root.add(model);

  const colliderGeo = trackGeo(new THREE.CylinderGeometry(def.radius, def.radius, height, 8));
  const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
  ownedMaterials.push(colliderMat);
  const collider = new THREE.Mesh(colliderGeo, colliderMat);
  collider.position.y = height / 2;
  collider.name = `collider:${c.id}`;
  root.add(collider);

  const animator = new SpiritualWeaponAnimator(swordPivot, runeHalo, fadeMats);
  animator.setBase('idle', { instant: true });
  animator.update(0);

  return {
    id: c.id,
    key: 'spiritual-weapon',
    def,
    root,
    model,
    animator,
    equipment: null,
    collider,
    meshes,
    height,
    dispose() {
      animator.dispose();
      for (const g of geometries) g.dispose();
      geometries.length = 0;
      for (const m of ownedMaterials) m.dispose();
      ownedMaterials.length = 0;
    },
  };
}

/** Создать 3D-вид зверя для статуса `wildShape` (`wolf`, `direWolf`, `polarBear`, …) или `polymorph`. */
export function createWildShapeCharacter(
  assets: AssetLoader | null,
  mats: MaterialFactory,
  c: Pick<Creature, 'id'>,
  form: WildShapeForm,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
): CharacterView {
  if (form === 'ironGolem') return createProceduralBossCharacter(mats, c, 'titanIronGolem', onMesh, form);
  if (form === 'adultRedDragon' || form === 'adultGoldDragon')
    return createWave2cBossCharacter(mats, c, 'adultCrimsonDragon', onMesh, form);
  if (form === 'fireGiant' || form === 'stormGiant')
    return createWave2cBossCharacter(mats, c, 'stormTempestGiant', onMesh, form);
  if (form !== 'wolf' && form !== 'direWolf') return createProceduralBeastCharacter(mats, c, form, onMesh);
  const def = WILD_SHAPE_DEFS[form];
  if (!assets) throw new Error(`scene3d.assetsUnavailable: ${def.base}`);
  const key = form === 'direWolf' ? 'wildShape:direWolf' : 'wildShape:wolf';
  const shape = modelScaleFor(def);
  const src = assets.get(def.base);
  const model = cloneRig(src.scene);
  model.name = `model:${key}`;
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const srcMat = m.material as THREE.MeshStandardMaterial;
    m.material = mats.get({
      kind: 'character',
      source: srcMat,
      map: srcMat.map,
      roughness: CHARACTER_ROUGHNESS,
      ...(def.tint ? { tint: new THREE.Color().setRGB(...def.tint) } : {}),
    });
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    meshes.push(m);
    onMesh?.('character', m);
  });
  model.scale.set(shape.x, shape.y, shape.z);

  const height = shape.height;
  const root = new THREE.Group();
  root.name = `entity:${c.id}:${key}`;
  root.add(model);

  const collider = new THREE.Mesh(
    new THREE.CylinderGeometry(def.radius, def.radius, height, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  collider.position.y = height / 2;
  collider.name = `collider:${c.id}:${key}`;
  root.add(collider);

  const animator = new Animator(model, src.animations, clipMapFor('wolf'), { headScale: 1 });
  animator.setBase('idle', { instant: true });
  animator.update(0);

  return {
    id: c.id,
    key,
    def,
    root,
    model,
    animator,
    equipment: null,
    collider,
    meshes,
    height,
    dispose() {
      animator.dispose();
      disposeSkeletons(model);
      collider.geometry.dispose();
      (collider.material as THREE.Material).dispose();
    },
  };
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
  assets: AssetLoader | null,
  mats: MaterialFactory,
  c: Creature,
  state: GameState,
  onMesh?: (kind: MaterialKind, mesh: THREE.Mesh) => void,
  appearance?: CharacterAppearance3D,
  materialHook?: MaterialHook,
): CharacterView {
  if (c.modelKey === 'spiritual-weapon') {
    return createSpiritualWeaponCharacter(mats, c, onMesh);
  }
  // Preview templates share boss model keys; keep their palettes and regalia identical to live transformations.
  switch (c.templateId) {
    case 'polyIronGolem':
      return createWildShapeCharacter(assets, mats, c, 'ironGolem', onMesh);
    case 'polyStormGiant':
      return createWildShapeCharacter(assets, mats, c, 'stormGiant', onMesh);
    case 'polyAdultGoldDragon':
      return createWildShapeCharacter(assets, mats, c, 'adultGoldDragon', onMesh);
  }
  const bestiary = bestiaryModelIdOf(c);
  if (bestiary) return createBestiaryCharacter(mats, c, bestiary, onMesh);
  const mythic = wave4aModelIdOf(c);
  if (mythic) return createWave4aCharacter(mats, c, mythic, onMesh);
  const epicId = wave2dBossIdOf(c);
  if (epicId) return createWave2dBossCharacter(mats, c, epicId, onMesh);
  const w2cBossId = wave2cBossIdOf(c);
  if (w2cBossId) {
    return createWave2cBossCharacter(mats, c, w2cBossId, onMesh);
  }
  const bossId = legacyBossIdOf(c);
  if (bossId) {
    return createProceduralBossCharacter(mats, c, bossId, onMesh);
  }
  const fiendId = proceduralFiendIdOf(c);
  if (fiendId) {
    return createProceduralFiendCharacter(mats, c, fiendId, onMesh);
  }
  const summonId = legacySummonIdOf(c);
  if (summonId) {
    return createProceduralSummonCharacter(mats, c, summonId, onMesh);
  }
  if (!assets) throw new Error(`scene3d.assetsUnavailable: ${c.modelKey}`);
  const { key, def } = characterDefFor(c);
  const shape = modelScaleFor(def);
  const muted = def.rig !== 'wolf';
  const src = assets.get(def.base);
  const model = cloneRig(src.scene);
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
    // A creator face replaces the entire baked head (including the atlas eyes and hair).
    // Only the rig clone is hidden; authored portraits still use their original expressions.
    if (appearance && /^(Knight|Rogue|Mage)_Head$/.test(m.name)) {
      m.visible = false;
      return;
    }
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

  let height = shape.height;
  const known = new Set<THREE.Object3D>(meshes);
  if (look && def.rig !== 'wolf') {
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
    applyCharacterAppearance(model, appearance ? look : { ...look, portraitId: key }, {
      customFace: !!appearance,
      ...(materialHook ? { materialHook } : {}),
    });
    height *= proportions(look).height;
  }
  if (!appearance) dressPortrait(key, model, look, mats, extraGeometries);
  model.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || known.has(m)) return;
    meshes.push(m);
    onMesh?.('character', m);
  });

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

  const animator = new Animator(model, src.animations, clipMapFor(def.rig), {
    headScale: shape.headScale,
    aura: legendaryAura(model, c.templateId, height / model.scale.y),
  });
  animator.setBase('idle', { instant: true });
  // Небольшой сдвиг фазы, чтобы толпа не дышала в унисон (через аниматор — с масштабом головы с первого кадра).
  let phase = 0;
  for (const char of c.id) phase = (phase * 31 + char.charCodeAt(0)) % 2000;
  animator.update(phase / 1000);

  const releaseBatch =
    def.rig === 'kaykit' || def.rig === 'skeleton' ? batchSkin(model, meshes, src.animations) : undefined;
  let equipmentCount = 0;
  let equipment: EquipmentRig | null = null;
  const syncEquipmentMeshes = () => {
    if (!equipment) return;
    meshes.length -= equipmentCount;
    for (const m of equipment.meshes) meshes.push(m);
    equipmentCount = equipment.meshes.length;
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
      releaseBatch?.();
      disposeSkeletons(model);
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
