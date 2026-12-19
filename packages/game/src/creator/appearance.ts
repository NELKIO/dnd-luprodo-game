export const BODY_TYPES = ['athletic', 'slim', 'sturdy'] as const;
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
  '#ffe297',
  '#ffffed',
  '#a6b0bd',
  '#772747',
  '#ed527d',
  '#ee9435',
  '#62d5c1',
  '#5095ed',
  '#995def',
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
];

export interface CharacterAppearance {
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

export function sanitizeAppearance(value: unknown): CharacterAppearance {
  const a = value && typeof value === 'object' ? (value as Partial<CharacterAppearance>) : {};
  const d = DEFAULT_APPEARANCE;
  const pick = <T extends string>(options: readonly T[], candidate: T | undefined, fallback: T) =>
    candidate && options.includes(candidate) ? candidate : fallback;
  return {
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
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(sanitizeAppearance(value)).every(([k, v]) => Reflect.get(value, k) === v)
  );
}
