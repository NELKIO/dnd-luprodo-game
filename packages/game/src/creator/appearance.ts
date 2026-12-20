import type { ContentBundle } from '@luprodo/rules';

export const BODY_TYPES = ['athletic', 'slim', 'sturdy'] as const;
export const OUTFIT_STYLES = ['robe', 'light', 'medium', 'heavy'] as const;
export type OutfitStyle = (typeof OUTFIT_STYLES)[number];
export const HAIR_STYLES = ['short', 'long', 'ponytail', 'spiky', 'braid', 'hood', 'bald'] as const;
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
  hairStyle: (typeof HAIR_STYLES)[number];
  hairColor: string;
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
  const speciesId = typeof a.speciesId === 'string' && VALID_SPECIES_SLUG.test(a.speciesId) ? a.speciesId : undefined;
  const outfitStyle = a.outfitStyle && OUTFIT_STYLES.includes(a.outfitStyle) ? a.outfitStyle : undefined;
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
  return Object.entries(sanitizeAppearance(value)).every(([k, v]) => Reflect.get(value, k) === v);
}
