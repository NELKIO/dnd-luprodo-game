import type { ContentBundle } from '@luprodo/rules';

export const BODY_TYPES = ['athletic', 'slim', 'sturdy'] as const;
export const OUTFIT_STYLES = ['robe', 'light', 'medium', 'heavy'] as const;
export type OutfitStyle = (typeof OUTFIT_STYLES)[number];
export const HAIR_STYLES = [
  'short',
  'long',
  'ponytail',
  'spiky',
  'braid',
  'hood',
  'bald',
  'wavy',
  'noble',
  'twinTails',
  'bob',
  'mohawk',
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const EYE_COLORS = [
  '#2c4a80',
  '#2e8b57',
  '#d49a2a',
  '#a82838',
  '#7b4ca9',
  '#8cb8d6',
  '#6b4428',
  '#1f1a24',
] as const;

export const FACIAL_HAIR_STYLES = ['none', 'stubble', 'shortBeard', 'fullBeard', 'mustache', 'goatee'] as const;
export type FacialHairStyle = (typeof FACIAL_HAIR_STYLES)[number];

export const HEADGEAR_STYLES = [
  'none',
  'circlet',
  'crown',
  'wizardHat',
  'kettleHelm',
  'knightPlume',
  'inquisitorHat',
  'glasses',
  'eyepatch',
  'starPin',
] as const;
export type HeadgearStyle = (typeof HEADGEAR_STYLES)[number];

export const CLOAK_STYLES = ['none', 'short', 'long', 'furMantle', 'royal'] as const;
export type CloakStyle = (typeof CLOAK_STYLES)[number];

export const FACE_MARKS = ['none', 'scar', 'freckles', 'arcaneMark', 'warPaint'] as const;
export type FaceMark = (typeof FACE_MARKS)[number];

export const SKIN_TONES = [
  '#ffdfc4',
  '#edbb92',
  '#cb9168',
  '#ae714c',
  '#825139',
  '#563427',
  '#df887d',
  '#bda8dc',
  '#92bccb',
  '#bb753f', // Dragonborn: bronze, crimson, jade
  '#9c3540',
  '#338776',
  '#8592a4', // Goliath slate
  '#788650', // Orc moss
  '#fff0cc', // Aasimar ivory
];
export const HAIR_COLORS = [
  '#251c23',
  '#57352c',
  '#92513d',
  '#d79255',
  '#f2c850',
  '#ecba40',
  '#ffe297',
  '#ffffed',
  '#a6b0bd',
  '#772747',
  '#ed527d',
  '#ee9435',
  '#62d5c1',
  '#5095ed',
  '#995def',
  '#de272c',
  '#2257bd',
  '#f3f5ff',
  '#c81850',
  '#c7b5ee',
];
export const OUTFIT_COLORS = [
  '#242233',
  '#473746',
  '#6e5546',
  '#992e46',
  '#ec637d',
  '#d88643',
  '#ebc775',
  '#fcf0d7',
  '#467454',
  '#358890',
  '#304880',
  '#589acf',
  '#7b4ca9',
  '#aa9dcf',
  '#b3becd',
];
export const PORTRAIT_IDS = [
  'kairen-irsan',
  'ilvera-tess',
  'tamir-vale',
  'pim-okar',
  'corvin-gast',
  'lissa-magpie',
  'horven-dol',
  'siren-infinite',
  'amy-crimson',
  'eugene-reincarnated',
  'sienna-archmage',
  'rival-captain',
  'rival-mage',
  'rival-archer',
  'rival-cleric',
  'caravan-captain',
  'caravan-mage',
  'caravan-guard',
  'caravan-driver',
  'royal-guard',
  'dark-archmage',
  'iron-king',
  'spellbreaker-knight',
  'arch-fighter',
  'arch-rogue',
  'arch-cleric',
  'arch-wizard',
  'arch-paladin',
  'arch-ranger',
  'arch-barbarian',
  'arch-bard',
  'arch-druid',
  'arch-monk',
  'arch-sorcerer',
  'arch-warlock',
];

export interface CharacterAppearance {
  speciesId?: string;
  outfitStyle?: OutfitStyle;
  bodyType: (typeof BODY_TYPES)[number];
  heightScale: number;
  skinTone: string;
  hairStyle: HairStyle;
  hairColor: string;
  eyeColor?: string;
  facialHair?: FacialHairStyle;
  headgear?: HeadgearStyle;
  cloakStyle?: CloakStyle;
  faceMark?: FaceMark;
  outfitPrimary: string;
  outfitSecondary: string;
  accentColor: string;
  cloakColor: string;
  portraitId: string;
}

export const DEFAULT_APPEARANCE: Readonly<CharacterAppearance> = {
  bodyType: 'athletic',
  heightScale: 1,
  skinTone: '#edbb92',
  hairStyle: 'short',
  hairColor: '#57352c',
  outfitPrimary: '#304880',
  outfitSecondary: '#242233',
  accentColor: '#ebc775',
  cloakColor: '#992e46',
  portraitId: 'kairen-irsan',
};

const VALID_SPECIES_SLUG = /^[a-z0-9_-]{1,40}$/;

/** Derive the 3D outfit silhouette from equipped body armor, falling back to class identity. */
export function inferOutfitStyle(opts: {
  bodyItemId?: string;
  classId?: string;
  content?: Pick<ContentBundle, 'items'>;
}): OutfitStyle {
  const armor = opts.bodyItemId ? opts.content?.items[opts.bodyItemId]?.armor : undefined;
  if (armor) {
    if (armor.category === 'heavy') return 'heavy';
    if (armor.category === 'medium') return 'medium';
    return 'light';
  }
  switch (opts.classId) {
    case 'wizard':
    case 'sorcerer':
    case 'warlock':
    case 'cleric':
    case 'monk':
      return 'robe';
    case 'fighter':
    case 'paladin':
      return 'heavy';
    case 'barbarian':
    case 'druid':
      return 'medium';
    case 'rogue':
    case 'ranger':
    case 'bard':
      return 'light';
    default:
      return 'robe';
  }
}

export function sanitizeAppearance(value: unknown): CharacterAppearance {
  const a = value && typeof value === 'object' ? (value as Partial<CharacterAppearance>) : {};
  const d = DEFAULT_APPEARANCE;
  const pick = <T extends string>(options: readonly T[], candidate: T | undefined, fallback: T) =>
    candidate && options.includes(candidate) ? candidate : fallback;
  const pickOpt = <T extends string>(options: readonly T[], candidate: T | undefined): T | undefined =>
    candidate && options.includes(candidate) ? candidate : undefined;
  const speciesId = typeof a.speciesId === 'string' && VALID_SPECIES_SLUG.test(a.speciesId) ? a.speciesId : undefined;
  const outfitStyle = pickOpt(OUTFIT_STYLES, a.outfitStyle);
  const eyeColor = pickOpt(EYE_COLORS, a.eyeColor as (typeof EYE_COLORS)[number] | undefined);
  const facialHair = pickOpt(FACIAL_HAIR_STYLES, a.facialHair);
  const headgear = pickOpt(HEADGEAR_STYLES, a.headgear);
  const cloakStyle = pickOpt(CLOAK_STYLES, a.cloakStyle);
  const faceMark = pickOpt(FACE_MARKS, a.faceMark);
  return {
    ...(speciesId ? { speciesId } : {}),
    ...(outfitStyle ? { outfitStyle } : {}),
    bodyType: pick(BODY_TYPES, a.bodyType, d.bodyType),
    heightScale:
      typeof a.heightScale === 'number' && Number.isFinite(a.heightScale)
        ? Math.min(1.15, Math.max(0.85, a.heightScale))
        : d.heightScale,
    skinTone: pick(SKIN_TONES, a.skinTone, d.skinTone),
    hairStyle: pick(HAIR_STYLES, a.hairStyle, d.hairStyle),
    hairColor: pick(HAIR_COLORS, a.hairColor, d.hairColor),
    ...(eyeColor ? { eyeColor } : {}),
    ...(facialHair && facialHair !== 'none' ? { facialHair } : {}),
    ...(headgear && headgear !== 'none' ? { headgear } : {}),
    ...(cloakStyle ? { cloakStyle } : {}),
    ...(faceMark && faceMark !== 'none' ? { faceMark } : {}),
    outfitPrimary: pick(OUTFIT_COLORS, a.outfitPrimary, d.outfitPrimary),
    outfitSecondary: pick(OUTFIT_COLORS, a.outfitSecondary, d.outfitSecondary),
    accentColor: pick(OUTFIT_COLORS, a.accentColor, d.accentColor),
    cloakColor: pick(OUTFIT_COLORS, a.cloakColor, d.cloakColor),
    portraitId: pick(PORTRAIT_IDS, a.portraitId, d.portraitId),
  };
}

export function isCharacterAppearance(value: unknown): value is CharacterAppearance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const raw = value as Record<string, unknown>;
  if (raw.speciesId !== undefined && (typeof raw.speciesId !== 'string' || !VALID_SPECIES_SLUG.test(raw.speciesId)))
    return false;
  if (raw.outfitStyle !== undefined && !OUTFIT_STYLES.includes(raw.outfitStyle as OutfitStyle)) return false;
  if (raw.eyeColor !== undefined && !EYE_COLORS.includes(raw.eyeColor as (typeof EYE_COLORS)[number])) return false;
  if (raw.facialHair !== undefined && !FACIAL_HAIR_STYLES.includes(raw.facialHair as FacialHairStyle)) return false;
  if (raw.headgear !== undefined && !HEADGEAR_STYLES.includes(raw.headgear as HeadgearStyle)) return false;
  if (raw.cloakStyle !== undefined && !CLOAK_STYLES.includes(raw.cloakStyle as CloakStyle)) return false;
  if (raw.faceMark !== undefined && !FACE_MARKS.includes(raw.faceMark as FaceMark)) return false;
  const sanitized = sanitizeAppearance(value);
  return Object.entries(sanitized).every(([k, v]) => Reflect.get(value, k) === v);
}

/** Генерирует гармоничный случайный образ для кнопки «Случайный образ» в редакторе внешности. */
export function randomizeAppearance(
  current: Partial<CharacterAppearance> = {},
  rng: () => number = Math.random,
): CharacterAppearance {
  const one = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length] as T;
  const maybe = <T extends string>(list: readonly T[], chance: number): T | undefined => {
    if (rng() > chance) return undefined;
    const pool = list.filter((x) => x !== 'none');
    return pool.length ? one(pool) : undefined;
  };
  const heightScale = Math.round((0.92 + rng() * 0.18) * 100) / 100;
  return sanitizeAppearance({
    ...(current.speciesId ? { speciesId: current.speciesId } : {}),
    ...(current.outfitStyle ? { outfitStyle: current.outfitStyle } : {}),
    portraitId: current.portraitId ?? one(PORTRAIT_IDS),
    bodyType: one(BODY_TYPES),
    heightScale,
    skinTone: one(SKIN_TONES.slice(0, 6)),
    hairStyle: one(HAIR_STYLES),
    hairColor: one(HAIR_COLORS),
    eyeColor: one(EYE_COLORS),
    facialHair: maybe(FACIAL_HAIR_STYLES, 0.35),
    headgear: maybe(HEADGEAR_STYLES, 0.45),
    cloakStyle: one(CLOAK_STYLES),
    faceMark: maybe(FACE_MARKS, 0.3),
    outfitPrimary: one(OUTFIT_COLORS),
    outfitSecondary: one(OUTFIT_COLORS),
    accentColor: one(OUTFIT_COLORS),
    cloakColor: one(OUTFIT_COLORS),
  });
}
