/**
 * Арт по ключам ассетов (`PortraitVM.portrait`, `HotbarSlotVM.icon`, `ItemVM.icon`…): индекс
 * `<assetsBase>/art/index.json` (группы `portraits/painted`, `portraits/manhwa`, `standees`, `panels`, `icons`;
 * скалярные `version`/`base` пропускаются). Пока индекс не загружен или ключа нет — `undefined`, компоненты
 * рисуют монограмму или SVG-глиф.
 */
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

export type PortraitStyle = 'painted' | 'manhwa';

const GROUPS = ['portraits/painted', 'portraits/manhwa', 'standees', 'panels', 'icons'] as const;
type Group = (typeof GROUPS)[number];
export type ArtIndex = Partial<Record<Group, Record<string, string>>>;

/** Ключи иконок из контента, у которых в арте другое имя. */
const ICON_ALIASES: Record<string, string> = {
  'melee-attack': 'attack-sword',
  'ranged-attack': 'shortbow',
  'potion-of-healing': 'potion-healing',
  'drink-potion': 'potion-healing',
  quarterstaff: 'staff',
  'holy-symbol': 'mentor-shield',
  spellbook: 'scroll',
  'shield-of-faith': 'shield-spell',
  shieldSpell: 'shield-spell',
  'shield-spell': 'shield-spell',
  'thieves-tools': 'key',
  'ring-of-resolve': 'ring',
  'chest-key': 'key',
  study: 'scroll',
  influence: 'bardic-inspiration',
  'spiritual-weapon': 'spectral-blade',
  spiritual_weapon: 'spectral-blade',
  spiritualWeapon: 'spectral-blade',
  spiritualWeaponToken: 'spectral-blade',
  'spiritual-weapon-token': 'spectral-blade',
  spiritualWeaponStrike: 'spectral-blade',
  'spiritual-weapon-strike': 'spectral-blade',
  'revert-wild-shape': 'wild-shape',
  'move-moonbeam': 'moonbeam',
  'move-hex': 'hex',
  'tree-stride': 'travel-along-the-tree',
  'royal-command': 'crown-of-stars',
  'move-hunters-mark': 'hunters-mark',
};

export const SUMMON_ICON_BY_TEMPLATE: Record<string, string> = {
  bladeOfDisasterToken: 'blade-of-disaster',
  guardianOfFaith: 'guardian-of-faith',
  animatedObjectSwarm: 'animate-objects',
  arcaneHand: 'arcane-hand',
  illusoryDouble: 'mislead',
  draconicSpirit: 'summon-dragon',
  celestialSpirit: 'summon-celestial',
  faithfulHound: 'faithful-hound',
  giantInsect: 'giant-insect',
  aberrantSpirit: 'summon-aberration',
  constructSpirit: 'summon-construct',
  elementalSpirit: 'summon-elemental',
  bestialSpirit: 'summon-beast',
  feySpirit: 'summon-fey',
  undeadSpirit: 'summon-undead',
  spiritualWeaponToken: 'spiritual-weapon',
  phantasmalBeast: 'summon-beast',
  phantasmalFey: 'summon-fey',
};

export function summonIconFor(templateId: string | undefined, fallback?: string): string | undefined {
  if (templateId && SUMMON_ICON_BY_TEMPLATE[templateId]) return SUMMON_ICON_BY_TEMPLATE[templateId];
  return fallback;
}

const toKebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Standalone sheets live alongside art/, and are available before the index loads. */
const standalonePortraits = new Set([
  'ancientMagmaWyrm',
  'eclipseArchlich',
  'pitFiendSovereign',
  'astralStarTitan',
  'orcBerserker',
  'cultistPyromancer',
  'minotaurCharger',
  'wraithReaper',
  'stoneGargoyle',
  'manticoreHunter',
  'flameElemental',
  'trollRegenerator',
  'boneGolem',
  'abyssalHydra',
  'deathKnightMarshal',
  'chronoArchon',
]);
const standaloneIcons = new Map(
  [
    'meteorSwarm',
    'powerWordKill',
    'powerWordHeal',
    'timeStop',
    'wish',
    'foresight',
    'psychicScream',
    'massHeal',
    'truePolymorph',
    'weird',
    'bladeOfDisaster',
    'stormOfVengeance',
    'spellMastery',
    'superiorDefense',
    'elusive',
    'feralSenses',
    'boonOfCombatProwess',
    'boonOfDimensionalTravel',
    'boonOfEnergyResistance',
    'boonOfFate',
    'boonOfFortitude',
    'boonOfIrresistibleOffense',
    'boonOfRecovery',
    'boonOfSkill',
    'boonOfSpeed',
    'boonOfSpellRecall',
    'boonOfTheNightSpirit',
    'boonOfTruesight',
    'wordsOfCreation',
    'archdruid',
    'arcaneApotheosis',
    'eldritchMaster',
  ].map((id) => [toKebab(id), id]),
);
for (const [id, file] of Object.entries({
  primalChampion: 'boonOfFortitude',
  bodyAndMind: 'superiorDefense',
  threeExtraAttacks: 'boonOfCombatProwess',
  foeSlayer: 'feralSenses',
  strokeOfLuck: 'boonOfFate',
  signatureSpells: 'spellMastery',
  greaterDivineIntervention: 'wish',
  holyNimbus: 'massHeal',
  livingLegend: 'boonOfCombatProwess',
  elderChampion: 'archdruid',
  avengingAngel: 'arcaneApotheosis',
  boonDimensionalStep: 'boonOfDimensionalTravel',
  boonRecoverVitality: 'boonOfRecovery',
  boonEscapeArtist: 'boonOfSpeed',
  boonNightSpiritVeil: 'boonOfTheNightSpirit',
  boonEnergyRedirect: 'boonOfEnergyResistance',
  energyRedirection: 'boonOfEnergyResistance',
  boonFateTwist: 'boonOfFate',
  greataxe: 'boonOfCombatProwess',
  orcGreataxe: 'boonOfCombatProwess',
  orcRelentlessEndurance: 'boonOfFortitude',
  orcAggressive: 'boonOfSpeed',
  cultistFireWave: 'meteorSwarm',
  minotaurGore: 'boonOfIrresistibleOffense',
  minotaurGreataxe: 'boonOfCombatProwess',
  wraithLifeDrain: 'powerWordKill',
  wraithShadowStep: 'boonOfTheNightSpirit',
  gargoyleClaw: 'feralSenses',
  gargoyleClaws: 'feralSenses',
  gargoyleSwoop: 'boonOfSpeed',
  manticoreSpike: 'boonOfIrresistibleOffense',
  manticoreTailSpikes: 'boonOfIrresistibleOffense',
  manticoreBite: 'feralSenses',
  flameTouch: 'boonOfEnergyResistance',
  flameElementalTouch: 'boonOfEnergyResistance',
  flameElementalFlare: 'meteorSwarm',
  trollMultiattack: 'boonOfCombatProwess',
  trollClaws: 'boonOfIrresistibleOffense',
  trollBite: 'feralSenses',
  boneFist: 'boonOfFortitude',
  boneHammer: 'boonOfFortitude',
  boneColossusSlam: 'boonOfFortitude',
  boneShardsVolley: 'bladeOfDisaster',
  hydraBite: 'feralSenses',
  hydraMultiBite: 'feralSenses',
  hydraAcidBreath: 'stormOfVengeance',
  deathKnightMultiattack: 'boonOfCombatProwess',
  deathKnightRuneblade: 'bladeOfDisaster',
  deathKnightHellfireOrb: 'meteorSwarm',
  deathKnightParry: 'superiorDefense',
  chronoRay: 'boonOfFate',
  chronoTimeBolt: 'boonOfFate',
  chronoTemporalStasis: 'timeStop',
  chronoRewind: 'boonOfSpellRecall',
})) {
  standaloneIcons.set(toKebab(id), file);
}

export interface Art {
  portrait(key: string | undefined): string | undefined;
  standee(key: string | undefined): string | undefined;
  icon(key: string | undefined): string | undefined;
  panel(key: string | undefined): string | undefined;
  readonly style: PortraitStyle;
  readonly base: string;
  /** Раскладка pixel: картинки рисуются через маленький canvas без сглаживания. */
  readonly pixelate: boolean;
}

export function parseArtIndex(json: unknown): ArtIndex {
  const out: ArtIndex = {};
  if (!json || typeof json !== 'object') return out;
  for (const g of GROUPS) {
    const list = (json as Record<string, unknown>)[g];
    if (!Array.isArray(list)) continue;
    const m: Record<string, string> = {};
    for (const e of list) {
      if (e && typeof e === 'object' && typeof e.key === 'string' && typeof e.file === 'string') m[e.key] = e.file;
    }
    out[g] = m;
  }
  return out;
}

export const ART_VERSION = '3';

/** Добавляет версионирующий query-параметр `?v=<version>`, не ломая существующие параметры и хеш. */
export function withArtVersion(url: string | undefined, version = ART_VERSION): string | undefined {
  if (!url) return undefined;
  const hashIdx = url.indexOf('#');
  const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const qIdx = base.indexOf('?');
  if (qIdx >= 0) {
    const params = new URLSearchParams(base.slice(qIdx + 1));
    if (params.has('v')) return url;
    params.set('v', version);
    return `${base.slice(0, qIdx)}?${params.toString()}${hash}`;
  }
  return `${base}?v=${encodeURIComponent(version)}${hash}`;
}

export function createArt(index: ArtIndex, base: string, style: PortraitStyle, pixelate = false): Art {
  const url = (file: string | undefined) => (file ? `${base}/art/${file}` : undefined);
  const get = (g: Group, key: string | undefined) => (key ? url(index[g]?.[key]) : undefined);
  return {
    style,
    base,
    pixelate,
    portrait: (key) =>
      withArtVersion(
        key && standalonePortraits.has(key)
          ? `${base}/portraits/${key}.webp`
          : (get(style === 'manhwa' ? 'portraits/manhwa' : 'portraits/painted', key) ?? get('portraits/painted', key)),
      ),
    standee: (key) => get('standees', key),
    icon: (key) => {
      if (!key) return undefined;
      const alias = ICON_ALIASES[key];
      const kebab = toKebab(key);
      const standalone = standaloneIcons.get(kebab);
      if (standalone) return `${base}/icons/${standalone}.webp`;
      const kebabAlias = ICON_ALIASES[kebab];
      return (
        (alias ? get('icons', alias) : undefined) ??
        get('icons', key) ??
        get('icons', kebab) ??
        (kebabAlias ? get('icons', kebabAlias) : undefined)
      );
    },
    panel: (key) => withArtVersion(get('panels', key)),
  };
}

const ArtContext = createContext<Art>(createArt({}, '/assets', 'painted'));

const cache = new Map<string, Promise<ArtIndex>>();
function loadIndex(base: string): Promise<ArtIndex> {
  let p = cache.get(base);
  if (!p) {
    p = fetch(`${base}/art/index.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(parseArtIndex)
      .catch(() => ({}));
    cache.set(base, p);
  }
  return p;
}

export function ArtProvider(props: { base: string; style: PortraitStyle; pixelate: boolean; children: ReactNode }) {
  const { base, style, pixelate } = props;
  const [index, setIndex] = useState<ArtIndex>({});
  useEffect(() => {
    if (typeof fetch !== 'function') return;
    let live = true;
    void loadIndex(base).then((ix) => {
      if (live) setIndex(ix);
    });
    return () => {
      live = false;
    };
  }, [base]);
  const art = useMemo(() => createArt(index, base, style, pixelate), [index, base, style, pixelate]);
  return <ArtContext.Provider value={art}>{props.children}</ArtContext.Provider>;
}

export function useArt(): Art {
  return useContext(ArtContext);
}
