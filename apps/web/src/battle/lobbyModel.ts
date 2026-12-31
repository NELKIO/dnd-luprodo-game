/**
 * Чистая модель конфигурации боя для `BattleLobby`: сборка и изменение `BattleConfig`, смена режима с
 * автоназначением контроллеров (`pve` / `pvp` / `coop` / `spectate`), пресеты стычек, форматирование CR и сводка сил.
 */
import { BATTLE_ARENAS, BATTLE_ENEMIES, BATTLE_HERO_PRESETS, type BattleArenaMeta } from '@luprodo/content';
import {
  type AcademyHeroId,
  autoLevelUpDraft,
  type BattleArchetypeId,
  type BattleConfig,
  type BattleMode,
  battleBudget,
  type CharacterDraft,
  type ClassArchetypeId,
  type CombatantSlot,
  CREATOR_LEVELS,
  computeCharacterPreview,
  computeTemplateStats,
  createArchetypeDraft,
  listAvailableArenas,
  listAvailableEnemies,
  listAvailableHeroes,
  listEncounterPresets,
  MAX_PLAYABLE_LEVEL,
  matchHighLevelEnemies,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  sanitizeCharacterName,
  type TeamSide,
  validateBattlePlacement,
} from '@luprodo/game';
import { type ContentBundle, DEFAULT_HOUSE_RULES, type HouseRules, type MapDef } from '@luprodo/rules';

export const BATTLE_MODES: readonly BattleMode[] = ['pve', 'pvp', 'coop', 'spectate'] as const;
export const CONTROLLERS = ['p1', 'p2', 'ai'] as const;
export type SlotController = (typeof CONTROLLERS)[number];
export const MAX_ALPHA_SLOTS = 4;
export const MAX_BETA_SLOTS = 6;
export const ARCHETYPE_LEVELS = CREATOR_LEVELS;

export const HOUSE_RULE_KEYS: readonly (keyof HouseRules)[] = [
  'highGroundAdvantage',
  'bonusActionPotions',
  'shoveAsBonusAction',
  'jumpAsBonusAction',
  'helpRevivesDowned',
  'karmicDice',
  'nat20AutoSuccessChecks',
] as const;

export interface ArenaInfo {
  id: string;
  nameKey: string;
  customMap?: MapDef;
  indoor: boolean;
  size: { w: number; d: number };
  defaultAtmosphere: 'sakura' | 'twilight';
  spawnCapacity: { alpha: number; beta: number };
}

export interface EnemyInfo {
  id: string;
  templateId: string;
  nameKey: string;
  cr: number;
  hp: number;
  ac: number;
  role: string;
  portrait?: string;
}

export interface HeroInfo {
  id: string;
  templateId: string;
  nameKey: string;
  classId: string;
  role: string;
  hp: number;
  ac: number;
  level?: number;
  portrait?: string;
}

export interface PresetHeroInfo<Id extends BattleArchetypeId = BattleArchetypeId> {
  id: Id;
  classId: string;
  level: number;
  portraitId: string;
  hp: number;
  ac: number;
}

type CharacterPreview = ReturnType<typeof computeCharacterPreview>;
interface PreviewCacheBucket {
  byRef: WeakMap<CharacterDraft, CharacterPreview | null>;
  byKey: Map<string, CharacterPreview | null>;
}
const MAX_PREVIEW_KEY_CACHE = 200;

const ARENA_META_MAP = new Map<string, BattleArenaMeta>(BATTLE_ARENAS.map((a) => [a.id, a]));
const ENEMY_META_ORDER = new Map<string, number>(BATTLE_ENEMIES.map((e, i) => [e.templateId, i]));
const ENEMY_ROLE_MAP = new Map<string, string>(BATTLE_ENEMIES.map((e) => [e.templateId, e.role]));
const HERO_META_MAP = new Map(BATTLE_HERO_PRESETS.map((h, i) => [h.templateId, { ...h, order: i }]));

const arenaCache = new WeakMap<ContentBundle, ArenaInfo[]>();
const enemyCache = new WeakMap<ContentBundle, EnemyInfo[]>();
const heroCache = new WeakMap<ContentBundle, HeroInfo[]>();
const academyHeroCache = new WeakMap<ContentBundle, Map<number, PresetHeroInfo<AcademyHeroId>[]>>();
const classArchetypeCache = new WeakMap<ContentBundle, Map<number, PresetHeroInfo<ClassArchetypeId>[]>>();
const templateStatsCache = new WeakMap<ContentBundle, Map<string, ReturnType<typeof computeTemplateStats>>>();
const previewCache = new WeakMap<ContentBundle, PreviewCacheBucket>();

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

/** Канонический JSON (сортированные ключи, без `undefined`-полей) для надёжного сравнения конфигов. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

/** Сравнение `BattleConfig` без зависимости от порядка ключей и `undefined`-полей. */
export function configsEqual(a: BattleConfig, b: BattleConfig): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Реальная вместимость команд на арене (ограничена глобальными лимитами лобби). */
export function arenaCaps(arena: Pick<ArenaInfo, 'spawnCapacity'> | undefined): { alpha: number; beta: number } {
  return {
    alpha: Math.min(MAX_ALPHA_SLOTS, arena?.spawnCapacity.alpha ?? MAX_ALPHA_SLOTS),
    beta: Math.min(MAX_BETA_SLOTS, arena?.spawnCapacity.beta ?? MAX_BETA_SLOTS),
  };
}

/** Кэшированный расчёт `computeCharacterPreview` (WeakMap по ссылке + ограниченный Map по ключу). */
export function cachedCharacterPreview(draft: CharacterDraft, content: ContentBundle): CharacterPreview | null {
  let bucket = previewCache.get(content);
  if (!bucket) {
    bucket = { byRef: new WeakMap(), byKey: new Map() };
    previewCache.set(content, bucket);
  }
  if (bucket.byRef.has(draft)) return bucket.byRef.get(draft) ?? null;

  const key = canonicalJson(draft);
  if (bucket.byKey.has(key)) {
    const hit = bucket.byKey.get(key) ?? null;
    bucket.byRef.set(draft, hit);
    return hit;
  }

  let computed: CharacterPreview | null;
  try {
    computed = computeCharacterPreview(draft, content);
  } catch {
    computed = null;
  }
  bucket.byRef.set(draft, computed);
  if (bucket.byKey.size >= MAX_PREVIEW_KEY_CACHE) {
    const oldest = bucket.byKey.keys().next().value;
    if (oldest !== undefined) bucket.byKey.delete(oldest);
  }
  bucket.byKey.set(key, computed);
  return computed;
}

function resolvePresetList<
  T extends {
    readonly id: BattleArchetypeId;
    readonly classId: string;
    readonly level: number;
    readonly portraitId: string;
  },
>(presets: readonly T[], content: ContentBundle, levelOverride?: number): PresetHeroInfo<T['id']>[] {
  return presets.map((preset) => {
    const resolvedLevel =
      levelOverride !== undefined && Number.isFinite(levelOverride)
        ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.trunc(levelOverride)))
        : preset.level;
    let hp = 0;
    let ac = 10;
    try {
      const draft = createArchetypeDraft(preset.id, content, { level: resolvedLevel });
      const preview = cachedCharacterPreview(draft, content);
      if (preview) {
        hp = preview.maxHp;
        ac = preview.ac;
      }
    } catch {
      hp = 0;
      ac = 10;
    }
    return {
      id: preset.id,
      classId: preset.classId,
      level: resolvedLevel,
      portraitId: preset.portraitId,
      hp,
      ac,
    };
  });
}

/** Все 8 именных героев Академии Лупродо с кэшированными ОЗ и КД (с опциональным уровнем 1–12). */
export function resolveAcademyHeroes(content: ContentBundle, level?: number): PresetHeroInfo<AcademyHeroId>[] {
  const key =
    level !== undefined && Number.isFinite(level) ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.trunc(level))) : 0;
  let byLevel = academyHeroCache.get(content);
  if (!byLevel) {
    byLevel = new Map();
    academyHeroCache.set(content, byLevel);
  }
  const cached = byLevel.get(key);
  if (cached) return cached;
  const result = resolvePresetList(PRESET_ACADEMY_HEROES, content, key || undefined);
  byLevel.set(key, result);
  return result;
}

/** Все 12 классовых архетипов D&D 2024 с кэшированными ОЗ и КД (на любом уровне 1–12). */
export function resolveClassArchetypes(content: ContentBundle, level?: number): PresetHeroInfo<ClassArchetypeId>[] {
  const key =
    level !== undefined && Number.isFinite(level) ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.trunc(level))) : 0;
  let byLevel = classArchetypeCache.get(content);
  if (!byLevel) {
    byLevel = new Map();
    classArchetypeCache.set(content, byLevel);
  }
  const cached = byLevel.get(key);
  if (cached) return cached;
  const result = resolvePresetList(PRESET_CLASS_ARCHETYPES, content, key || undefined);
  byLevel.set(key, result);
  return result;
}

/** Все доступные арены в каноническом порядке `BATTLE_ARENAS` с живыми лимитами спавна из контента. */
export function resolveArenas(content: ContentBundle): ArenaInfo[] {
  const cached = arenaCache.get(content);
  if (cached) return cached;
  const live = listAvailableArenas(content);
  const byId = new Map(live.map((m) => [m.id, m]));
  const orderedIds = [
    ...BATTLE_ARENAS.map((a) => a.id).filter((id) => byId.has(id)),
    ...live.map((m) => m.id).filter((id) => !ARENA_META_MAP.has(id)),
  ];
  const result: ArenaInfo[] = [];
  for (const id of orderedIds) {
    const map = byId.get(id);
    if (!map) continue;
    const meta = ARENA_META_MAP.get(id);
    const { timeOfDay } = map.lighting;
    result.push({
      id,
      nameKey: meta?.nameKey ?? map.name,
      ...(id.startsWith('custom_') ? { customMap: content.maps[id] } : {}),
      indoor: meta?.indoor ?? false,
      size: meta?.size ?? map.size,
      defaultAtmosphere:
        meta?.defaultAtmosphere ?? (timeOfDay === 'dusk' || timeOfDay === 'night' ? 'twilight' : 'sakura'),
      spawnCapacity: map.spawnCapacity,
    });
  }
  arenaCache.set(content, result);
  return result;
}

// Keep transformation previews in the live creature registry but out of recruiting and matchmaking.
const lobbyEnemies = (content: ContentBundle) =>
  listAvailableEnemies(content).filter(
    (e) => !['polyStormGiant', 'polyIronGolem', 'polyAdultGoldDragon'].includes(e.id),
  );

/** Все монстры бестиария в порядке возрастания опасности (`BATTLE_ENEMIES`) с живыми HP/AC/CR. */
export function resolveEnemies(content: ContentBundle): EnemyInfo[] {
  const cached = enemyCache.get(content);
  if (cached) return cached;
  const result = lobbyEnemies(content)
    .map((e) => ({
      id: e.id,
      templateId: e.templateId,
      nameKey: e.name,
      cr: e.cr,
      hp: e.hp,
      ac: e.ac,
      role: ENEMY_ROLE_MAP.get(e.id) ?? e.role,
      ...(e.template.portrait ? { portrait: e.template.portrait } : {}),
    }))
    .sort((a, b) => {
      const oa = ENEMY_META_ORDER.get(a.id) ?? 999;
      const ob = ENEMY_META_ORDER.get(b.id) ?? 999;
      return oa - ob || a.cr - b.cr || a.id.localeCompare(b.id);
    });
  enemyCache.set(content, result);
  return result;
}

/** Все герои-пресеты с живыми HP и истинным КД из `listAvailableHeroes` (`queries.ac`). */
export function resolveHeroes(content: ContentBundle): HeroInfo[] {
  const cached = heroCache.get(content);
  if (cached) return cached;
  const result = listAvailableHeroes(content)
    // Dated expedition copies share names and portraits with the four base heroes.
    .filter((h) => !/^echo\d+_/.test(h.templateId))
    .map((h) => {
      const meta = HERO_META_MAP.get(h.templateId);
      return {
        id: h.id,
        templateId: h.templateId,
        nameKey: h.name,
        classId: meta?.classId ?? h.template.classes?.[0]?.classId ?? 'fighter',
        role: meta?.role ?? 'striker',
        hp: h.hp,
        ac: h.ac,
        ...(h.level ? { level: h.level } : {}),
        ...(h.portrait ? { portrait: h.portrait } : {}),
      };
    })
    .sort((a, b) => {
      const oa = HERO_META_MAP.get(a.templateId)?.order ?? 999;
      const ob = HERO_META_MAP.get(b.templateId)?.order ?? 999;
      return oa - ob || a.id.localeCompare(b.id);
    });
  heroCache.set(content, result);
  return result;
}

function cachedTemplateStats(content: ContentBundle, templateId: string) {
  let cache = templateStatsCache.get(content);
  if (!cache) {
    cache = new Map();
    templateStatsCache.set(content, cache);
  }
  if (!cache.has(templateId)) cache.set(templateId, computeTemplateStats(templateId, content));
  return cache.get(templateId) ?? null;
}

/** Красивое отображение CR: 0.125 → 1/8, 0.25 → 1/4, 0.5 → 1/2. */
export function formatCr(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

/** Читаемый случайный сид матча. */
export function randomSeed(rnd = Math.random): string {
  const words = ['sakura', 'bastion', 'arcane', 'valor', 'twilight', 'aegis', 'ember', 'crest'];
  const word = words[Math.floor(rnd() * words.length)] ?? 'battle';
  const num = Math.floor(1000 + rnd() * 9000);
  return `${word}-${num}`;
}

export function nextBattleSeed(current: string, rnd = Math.random): string {
  const seed = randomSeed(rnd);
  return seed === current ? `${seed}-2` : seed;
}

/** Контроллер по умолчанию для слота команды в выбранном режиме. */
export function defaultControllerFor(mode: BattleMode, team: TeamSide, index: number): SlotController {
  if (mode === 'spectate') return 'ai';
  if (mode === 'pvp') return team === 'alpha' ? 'p1' : 'p2';
  if (mode === 'coop') return team === 'alpha' ? (index % 2 === 0 ? 'p1' : 'p2') : 'ai';
  return team === 'alpha' ? 'p1' : 'ai';
}

export function nextSlotId(config: Pick<BattleConfig, 'alpha' | 'beta'>, team: TeamSide): string {
  const used = new Set([...config.alpha, ...config.beta].map((s) => s.slotId));
  let n = 1;
  while (used.has(`${team}_${n}`)) n += 1;
  return `${team}_${n}`;
}

export function makeTemplateSlot(
  config: Pick<BattleConfig, 'alpha' | 'beta' | 'mode'>,
  team: TeamSide,
  templateId: string,
): CombatantSlot {
  return {
    slotId: nextSlotId(config, team),
    team,
    controller: defaultControllerFor(config.mode, team, config[team].length),
    source: { kind: 'template', templateId },
  };
}

export function makeCustomSlot(
  config: Pick<BattleConfig, 'alpha' | 'beta' | 'mode'>,
  team: TeamSide,
  draft: CharacterDraft,
  displayName?: string,
): CombatantSlot {
  const cleanName = sanitizeCharacterName(displayName ?? draft.name) || 'Hero';
  const cleanDraft: CharacterDraft = { ...draft, name: cleanName };
  return {
    slotId: nextSlotId(config, team),
    team,
    controller: defaultControllerFor(config.mode, team, config[team].length),
    source: { kind: 'custom', draft: cleanDraft },
    displayName: cleanName,
    appearance: { ...cleanDraft.appearance },
  };
}

export function makeArchetypeSlot(
  config: Pick<BattleConfig, 'alpha' | 'beta' | 'mode'>,
  team: TeamSide,
  archetypeId: BattleArchetypeId,
  content: ContentBundle,
  localizedName?: string,
  level?: number,
): CombatantSlot {
  const draft = createArchetypeDraft(archetypeId, content, level !== undefined ? { level } : undefined);
  return makeCustomSlot(config, team, draft, localizedName ?? draft.name);
}

/** Стартовая конфигурация: до 2 героев против тематического отряда (по умолчанию — `academyHall`). */
export function createInitialBattleConfig(
  content: ContentBundle,
  customRoster: readonly CharacterDraft[] = [],
  arenaId?: string,
): BattleConfig {
  const arenas = resolveArenas(content);
  const arena = arenaId === undefined ? arenas[0] : arenas.find((a) => a.id === arenaId);
  const caps = arenaCaps(arena);
  const heroCount = Math.min(2, caps.alpha);
  const base: BattleConfig = {
    arenaId: arena?.id ?? arenaId ?? 'academyHall',
    preset: arena?.defaultAtmosphere ?? 'sakura',
    mode: 'pve',
    seed: 'academy-1024',
    houseRules: { ...DEFAULT_HOUSE_RULES },
    alpha: [],
    beta: [],
  };

  // Команда Альфа: до 2 сохранённых персонажей или стартовая пара героев (Селена Вейс + Рия Алая).
  const initialCustom = customRoster.slice(0, heroCount);
  if (initialCustom.length > 0) {
    for (const draft of initialCustom) {
      base.alpha.push(makeCustomSlot(base, 'alpha', draft));
    }
  } else {
    const preferredIds = ['pim', 'ilvera'];
    const picked = [
      ...preferredIds.filter((id) => content.creatures[id]),
      ...BATTLE_HERO_PRESETS.map((h) => h.templateId).filter(
        (id) => !preferredIds.includes(id) && content.creatures[id],
      ),
    ].slice(0, heroCount);
    for (const templateId of picked) {
      base.alpha.push(makeTemplateSlot(base, 'alpha', templateId));
    }
  }

  if (!initialCustom.length && base.arenaId === 'academyHall' && content.creatures.scout) {
    return applyEncounterPreset({ ...base, seed: 'academy-intro' }, ['scout', 'scout'], caps.beta);
  }
  // Команда Бета: тематический и сбалансированный автоподбор под арену и реальную силу Отряда А.
  if (base.alpha.length > 0) {
    return autoMatchBetaTeam(base, content, { variation: 0 });
  }
  const preset = listEncounterPresets(content)[0];
  if (preset) {
    for (const templateId of preset.templateIds.slice(0, caps.beta)) {
      base.beta.push(makeTemplateSlot(base, 'beta', templateId));
    }
  } else {
    const firstEnemy = lobbyEnemies(content)[0];
    if (firstEnemy && caps.beta > 0) base.beta.push(makeTemplateSlot(base, 'beta', firstEnemy.templateId));
  }

  return base;
}

export function canPlayBell({ arenaId, mode }: BattleConfig) {
  return arenaId === 'astralBridge' && (mode === 'pvp' || mode === 'pve');
}

export function setBell(config: BattleConfig, enabled: boolean): BattleConfig {
  const next = { ...config };
  if (enabled && canPlayBell(config)) next.objective = config.objective ?? { kind: 'bell' };
  else delete next.objective;
  return next;
}

/** Смена арены с обрезкой команд по вместимости спавнов и опциональным автоподбором Отряда Б под новую арену. */
export function applyArena(
  config: BattleConfig,
  arenaId: string,
  content: ContentBundle,
  opts?: { autoMatchBeta?: boolean },
): BattleConfig {
  const arena = resolveArenas(content).find((a) => a.id === arenaId);
  const caps = arenaCaps(arena);
  const next: BattleConfig = {
    ...config,
    arenaId,
    alpha: config.alpha.slice(0, caps.alpha),
    beta: config.beta.slice(0, caps.beta),
  };
  if (!canPlayBell(next)) delete next.objective;
  if (config.arenaId !== arenaId) delete next.field;
  if (opts?.autoMatchBeta && next.alpha.length > 0) {
    return autoMatchBetaTeam(next, content, { variation: 0 });
  }
  return next;
}

/** Смена режима боя с умным переназначением контроллеров всех слотов. */
export function applyBattleMode(config: BattleConfig, mode: BattleMode): BattleConfig {
  const next: BattleConfig = {
    ...config,
    mode,
    alpha: config.alpha.map((slot, i) => ({
      ...slot,
      controller: defaultControllerFor(mode, 'alpha', i),
    })),
    beta: config.beta.map((slot, i) => ({
      ...slot,
      controller: defaultControllerFor(mode, 'beta', i),
    })),
  };
  if (!canPlayBell(next)) delete next.objective;
  if (mode === 'pvp' && next.field?.lair) next.field = { ...next.field, lair: false };
  return next;
}

/** Применить готовый пресет противников к команде Бета. */
export function applyEncounterPreset(
  config: BattleConfig,
  templateIds: readonly string[],
  maxSlots = MAX_BETA_SLOTS,
): BattleConfig {
  const next: BattleConfig = { ...config, beta: [] };
  for (const templateId of templateIds.slice(0, maxSlots)) {
    next.beta.push(makeTemplateSlot(next, 'beta', templateId));
  }
  return next;
}

type TacticalBucket = 'frontline' | 'ranged' | 'caster' | 'beast' | 'rival';

interface AutoEnemyCandidate {
  xp: number;
  templateId: string;
  legendary: number;
  cr: number;
  hp: number;
  role: string;
  buckets: Set<TacticalBucket>;
  isUndead: boolean;
  isBeast: boolean;
}

type AutoThemeId = 'vanguard' | 'arcane' | 'pack' | 'rivals';

export interface ArenaEnemyProfile {
  readonly templateIds: readonly string[];
  readonly preferredThemes: readonly AutoThemeId[];
}

export interface AutoMatchOptions {
  /** Номер вариации (0 — сигнатурный тематический состав арены; 1, 2, 3… — ротация альтернативных формаций). */
  variation?: number;
}

export const FIELD_PRESETS: Readonly<Record<string, string>> = {
  floodedArchive: 'obsidianRoost',
  skyOrrery: 'tempestCourt',
  eclipseForge: 'eclipseThrone',
};

export function lairOwnerSlot(config: BattleConfig, content: ContentBundle) {
  const id = content.maps[config.arenaId]?.field?.lair?.ownerTemplate;
  if (config.mode === 'pvp' || !id) return undefined;
  return config.beta.find((s) => s.controller === 'ai' && s.source.kind === 'template' && s.source.templateId === id);
}

/** Тематические пулы противников для девяти арен. */
export const ARENA_ENEMY_PROFILES: Readonly<Record<string, ArenaEnemyProfile>> = {
  floodedArchive: {
    templateIds: [
      'abyssalHydra',
      'boneGolem',
      'wraithReaper',
      'youngObsidianDragon',
      'royalGuard',
      'astralDreadKnight',
      'eclipseArchmage',
      'battleMage',
      'skeletonArcher',
      'skeleton',
      'spellbreakerKnight',
      'abyssalArchmage',
      'archmageOfEclipse',
      'dreadLichSovereign',
      'imperialEclipseEmperor',
    ],
    preferredThemes: ['arcane', 'vanguard', 'rivals', 'pack'],
  },
  skyOrrery: {
    templateIds: [
      'chronoArchon',
      'stoneGargoyle',
      'manticoreHunter',
      'stormTempestGiant',
      'arcaneArchon',
      'solarSeraph',
      'abyssalBalorOverlord',
      'eclipseGrandWarlock',
      'eclipsePaladin',
      'astralDreadKnight',
      'eclipseArchmage',
      'spellbreakerKnight',
      'scout',
      'goblinArcher',
      'battleMage',
      'royalGuard',
    ],
    preferredThemes: ['vanguard', 'arcane', 'pack', 'rivals'],
  },
  eclipseForge: {
    templateIds: [
      'flameElemental',
      'cultistPyromancer',
      'deathKnightMarshal',
      'imperialEclipseEmperor',
      'titanIronGolem',
      'dreadLichSovereign',
      'eclipsePaladin',
      'usurperKing',
      'royalGuard',
      'highInquisitor',
      'astralDreadKnight',
      'spellbreakerKnight',
      'battleMage',
      'banditBruiser',
      'bandit',
      'scout',
    ],
    preferredThemes: ['vanguard', 'rivals', 'arcane', 'pack'],
  },
  academyHall: {
    templateIds: [
      'stoneGargoyle',
      'cultistPyromancer',
      'imperialEclipseEmperor',
      'dreadLichSovereign',
      'starspawnBeholder',
      'vampireDreadLord',
      'archmageOfEclipse',
      'arcaneArchon',
      'eclipseGrandWarlock',
      'rivalCaptain',
      'rivalMage',
      'rivalArcher',
      'rivalCleric',
      'battleMage',
      'spellbreakerKnight',
      'royalGuard',
      'scout',
      'highInquisitor',
      'shadowBladeMaster',
    ],
    preferredThemes: ['rivals', 'arcane', 'vanguard', 'pack'],
  },
  provincialRoad: {
    templateIds: [
      'trollRegenerator',
      'minotaurCharger',
      'orcBerserker',
      'manticoreHunter',
      'solarSeraph',
      'abyssalBalorOverlord',
      'adultCrimsonDragon',
      'stormTempestGiant',
      'titanIronGolem',
      'hornedAbyssalFiend',
      'youngObsidianDragon',
      'frostGiantJarlkyn',
      'bandit',
      'scout',
      'wolf',
      'direWolf',
      'banditBruiser',
      'banditCaptain',
      'assassin',
      'goblinArcher',
      'primordialBehemoth',
      'shadowBladeMaster',
    ],
    preferredThemes: ['pack', 'vanguard', 'arcane', 'rivals'],
  },
  throneHall: {
    templateIds: [
      'deathKnightMarshal',
      'boneGolem',
      'orcBerserker',
      'imperialEclipseEmperor',
      'solarSeraph',
      'adultCrimsonDragon',
      'vampireDreadLord',
      'archmageOfEclipse',
      'titanIronGolem',
      'astralDreadKnight',
      'eclipseGrandWarlock',
      'royalGuard',
      'spellbreakerKnight',
      'battleMage',
      'eclipseArchmage',
      'usurperKing',
      'assassin',
      'banditCaptain',
      'eclipsePaladin',
      'highInquisitor',
      'abyssalArchmage',
    ],
    preferredThemes: ['rivals', 'arcane', 'vanguard', 'pack'],
  },
  astralBridge: {
    templateIds: [
      'chronoArchon',
      'wraithReaper',
      'solarSeraph',
      'dreadLichSovereign',
      'abyssalBalorOverlord',
      'starspawnBeholder',
      'stormTempestGiant',
      'archmageOfEclipse',
      'arcaneArchon',
      'youngObsidianDragon',
      'eclipseGrandWarlock',
      'astralDreadKnight',
      'rivalCaptain',
      'rivalMage',
      'rivalArcher',
      'rivalCleric',
      'battleMage',
      'eclipseArchmage',
      'spellbreakerKnight',
      'assassin',
      'abyssalArchmage',
      'eclipsePaladin',
      'shadowBladeMaster',
    ],
    preferredThemes: ['arcane', 'rivals', 'vanguard', 'pack'],
  },
  caravanAmbush: {
    templateIds: [
      'orcBerserker',
      'minotaurCharger',
      'trollRegenerator',
      'manticoreHunter',
      'abyssalBalorOverlord',
      'dreadLichSovereign',
      'adultCrimsonDragon',
      'stormTempestGiant',
      'vampireDreadLord',
      'titanIronGolem',
      'hornedAbyssalFiend',
      'frostGiantJarlkyn',
      'caravanCaptain',
      'caravanMage',
      'caravanGuard',
      'caravanScout',
      'bandit',
      'banditBruiser',
      'scout',
      'goblinArcher',
      'banditCaptain',
      'shadowBladeMaster',
      'primordialBehemoth',
    ],
    preferredThemes: ['vanguard', 'rivals', 'arcane', 'pack'],
  },
  trialCourtyard: {
    templateIds: [
      'minotaurCharger',
      'stoneGargoyle',
      'flameElemental',
      'cultistPyromancer',
      'dreadLichSovereign',
      'imperialEclipseEmperor',
      'starspawnBeholder',
      'adultCrimsonDragon',
      'stormTempestGiant',
      'vampireDreadLord',
      'hornedAbyssalFiend',
      'arcaneArchon',
      'youngObsidianDragon',
      'astralDreadKnight',
      'corvinGast',
      'lissaMagpie',
      'royalGuard',
      'bandit',
      'wolf',
      'skeleton',
      'skeletonArcher',
      'banditBruiser',
      'banditCaptain',
      'primordialBehemoth',
      'highInquisitor',
    ],
    preferredThemes: ['vanguard', 'pack', 'rivals', 'arcane'],
  },
};

const autoPoolCache = new WeakMap<ContentBundle, readonly AutoEnemyCandidate[]>();
function collectAutoEnemyPool(content: ContentBundle): readonly AutoEnemyCandidate[] {
  const cached = autoPoolCache.get(content);
  if (cached) return cached;
  const pool: AutoEnemyCandidate[] = [];
  for (const e of lobbyEnemies(content)) {
    if (e.templateId === 'spiritualWeaponToken') continue;
    const actions = e.template.actions;
    if (!actions || actions.length === 0) continue;
    const classLevel = e.template.classes?.reduce((sum, c) => sum + c.level, 0) ?? 0;
    if (e.cr <= 0 && classLevel <= 0) continue;

    const effectiveCr = e.cr > 0 ? e.cr : classLevel * 0.55;
    const role = ENEMY_ROLE_MAP.get(e.templateId) ?? e.role;
    const isBeast = role === 'beast' || e.template.creatureType === 'beast';
    const isUndead = e.template.creatureType === 'undead';
    const buckets = new Set<TacticalBucket>();
    if (role === 'melee' || role === 'boss' || role === 'tank' || isBeast) buckets.add('frontline');
    if (role === 'ranged' || role === 'skirmisher') buckets.add('ranged');
    if (role === 'caster' || role === 'healer' || role === 'support' || e.template.spellcasting) {
      buckets.add('caster');
    }
    if (isBeast) buckets.add('beast');
    if (classLevel > 0 || e.templateId.startsWith('rival') || role === 'boss') buckets.add('rival');
    if (buckets.size === 0) buckets.add('frontline');

    pool.push({
      templateId: e.templateId,
      legendary: e.template.resources?.legendaryActions?.max ?? 0,
      xp: e.template.xp || ENCOUNTER_XP[Math.ceil(effectiveCr)] || Infinity,
      cr: effectiveCr,
      hp: e.hp,
      role,
      buckets,
      isUndead,
      isBeast,
    });
  }
  autoPoolCache.set(content, pool);
  return pool;
}

function measureAlphaStrength(slots: readonly CombatantSlot[], content: ContentBundle) {
  const levels: number[] = [];
  let totalHp = 0;
  for (const slot of slots) {
    const st = slotStats(slot, content);
    const rawLevel =
      slot.source.kind === 'custom'
        ? slot.source.draft.level
        : (st.level ?? (st.cr !== undefined ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.round(st.cr * 1.5))) : 3));
    levels.push(rawLevel);
    totalHp += Number.isFinite(st.hp) ? st.hp : 0;
  }
  return { ...battleBudget(levels), totalHp };
}

function themeAffinityBonus(candidate: AutoEnemyCandidate, theme: AutoThemeId, avgLevel: number): number {
  if (theme === 'vanguard') {
    return candidate.templateId.startsWith('rival') ? -0.18 : 0.12;
  }
  if (theme === 'arcane') {
    if (candidate.buckets.has('caster')) return 0.55;
    if (candidate.templateId === 'assassin' || candidate.buckets.has('ranged')) return 0.22;
    return -0.05;
  }
  if (theme === 'pack') {
    if (candidate.isBeast) return 0.72;
    if (candidate.buckets.has('ranged')) return 0.2;
    return -0.08;
  }
  // 'rivals': Academy rivals & captains at mid/high levels; undead + caravan squad at level 1-2.
  if (avgLevel >= 2.5) {
    if (candidate.templateId.startsWith('rival')) return 0.85;
    if (candidate.buckets.has('rival') || candidate.templateId === 'corvinGast') return 0.45;
    return -0.06;
  }
  if (candidate.isUndead || candidate.templateId.startsWith('caravan')) return 0.55;
  return 0;
}

// SRD XP for integral CR. Round class-based rivals up, never down, when budgeting.
const ENCOUNTER_XP = [
  10, 200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000, 11500, 13000, 15000, 18000, 20000,
  22000, 25000,
];
export function includeSavedHero(config: BattleConfig, hero: CharacterDraft, content: ContentBundle, manual: boolean) {
  const index = config.alpha.findIndex((s) => s.source.kind === 'custom' && s.source.draft.id === hero.id);
  const cap = arenaCaps(resolveArenas(content).find((a) => a.id === config.arenaId)).alpha;
  if (index < 0 && config.alpha.length >= cap) return config;
  const alpha = [...config.alpha];
  const fresh = makeCustomSlot(config, 'alpha', hero);
  const old = alpha[index];
  if (old) alpha[index] = { ...fresh, slotId: old.slotId, controller: old.controller };
  else alpha.push(fresh);
  const next = { ...config, alpha };
  return manual || config.mode === 'pvp' ? next : autoMatchBetaTeam(next, content);
}

export function matchPartyLevel(config: BattleConfig, content: ContentBundle, level: number) {
  const alpha = config.alpha.map((slot) => {
    const source = slot.source;
    if ((slotStats(slot, content).level ?? 0) >= level) return slot;
    const cls = source.kind === 'template' ? content.creatures[source.templateId]?.classes?.[0]?.classId : undefined;
    const preset =
      PRESET_ACADEMY_HEROES.find((p) => p.classId === cls) ?? PRESET_CLASS_ARCHETYPES.find((p) => p.classId === cls);
    const draft =
      source.kind === 'custom'
        ? autoLevelUpDraft(content, source.draft, level).draft
        : preset
          ? createArchetypeDraft(preset.id, content, { level })
          : undefined;
    return draft ? { ...slot, source: { kind: 'custom' as const, draft }, appearance: draft.appearance } : slot;
  });
  return { ...config, alpha };
}

export function mixedLevelRisk(levels: number[], budget: { low: number; xp: number }, autoMatched: boolean) {
  if (levels.length < 2) return;
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  const belowLow = autoMatched && budget.xp < budget.low;
  if (max - min >= 5 || (max > min && belowLow)) return { min, max, belowLow };
}

export function encounterBudget(config: BattleConfig, content: ContentBundle) {
  const { low, high, moderate } = measureAlphaStrength(config.alpha, content);
  let xp = 0;
  for (const { source } of config.beta) {
    if (source.kind !== 'template') continue;
    const t = content.creatures[source.templateId];
    if (!t) continue;
    const cr = t.cr || (t.classes?.reduce((sum, c) => sum + c.level, 0) ?? 0) * 0.55;
    xp += t.xp || ENCOUNTER_XP[Math.ceil(cr)] || 0;
  }
  return { low, high, moderate, xp };
}

/**
 * Автоподбор сбалансированного, тематичного под арену и тактически разнообразного отряда противников (Команда Б).
 * Учитывает профиль арены, уровень и ОЗ героев, эффективный ПО (включая классовых соперников Академии),
 * вместимость спавнов и ротирует формации по `opts` (`variation` или числовой `variantIndex`).
 */
export function autoMatchBetaTeam(
  config: BattleConfig,
  content: ContentBundle,
  opts: number | AutoMatchOptions = 0,
): BattleConfig {
  if (config.alpha.length === 0) return config;

  const pool = collectAutoEnemyPool(content);
  if (pool.length === 0) return config;

  const arena = resolveArenas(content).find((a) => a.id === config.arenaId);
  const betaCap = Math.max(1, arenaCaps(arena).beta);
  const alpha = measureAlphaStrength(config.alpha, content);
  const rawVariant = typeof opts === 'number' ? opts : (opts.variation ?? 0);
  const normVariant = Number.isFinite(rawVariant) ? Math.abs(Math.trunc(rawVariant)) : 0;

  const profile = ARENA_ENEMY_PROFILES[config.arenaId];
  const profileSet = profile ? new Set(profile.templateIds) : null;
  const theme = profile?.preferredThemes[0] ?? 'vanguard';
  // Use one stable ordering for every variation: the matcher rotates complete squads.
  const affinity = (e: AutoEnemyCandidate) => themeAffinityBonus(e, theme, alpha.avgLevel);
  const sorted = [...pool].sort((a, b) => affinity(b) - affinity(a));
  // A half-edited seed must not mask a placement failure; it never affects spawning.
  const probe = config.seed.trim() ? config : { ...config, seed: 'preflight' };
  const canPlace = (members: AutoEnemyCandidate[]) => {
    const candidate = withAutoEnemies(probe, members, normVariant);
    const result = validateBattlePlacement(candidate, arena?.customMap);
    // Changing enemies cannot repair an unrelated draft error. Keep it visible in the lobby.
    return !result.errors.some((e) => e.code === 'noWalkableSpawn');
  };
  const chosen = matchHighLevelEnemies(sorted, alpha, betaCap, profileSet, normVariant, undefined, canPlace);
  return withAutoEnemies(config, chosen, normVariant);
}

function withAutoEnemies(config: BattleConfig, chosen: AutoEnemyCandidate[], normVariant: number): BattleConfig {
  const usedIds = new Set(config.alpha.map((s) => s.slotId));
  const beta: CombatantSlot[] = chosen.map((enemy, idx) => {
    let slotId = `beta_auto_${normVariant}_${idx + 1}`;
    let suffix = 1;
    while (usedIds.has(slotId)) {
      slotId = `beta_auto_${normVariant}_${idx + 1}_${suffix++}`;
    }
    usedIds.add(slotId);
    return {
      slotId,
      team: 'beta',
      controller: defaultControllerFor(config.mode, 'beta', idx),
      source: { kind: 'template', templateId: enemy.templateId },
    };
  });

  return {
    ...config,
    beta,
  };
}

/** Изменить контроллер отдельного слота (в `spectate` всегда остаётся `ai`). */
export function setSlotController(
  config: BattleConfig,
  team: TeamSide,
  slotId: string,
  controller: CombatantSlot['controller'],
): BattleConfig {
  if (config.mode === 'spectate') return config;
  return {
    ...config,
    [team]: config[team].map((s) => (s.slotId === slotId ? { ...s, controller } : s)),
  };
}

export function removeSlot(config: BattleConfig, team: TeamSide, slotId: string): BattleConfig {
  return {
    ...config,
    [team]: config[team].filter((s) => s.slotId !== slotId),
  };
}

export function clearTeam(config: BattleConfig, team: TeamSide): BattleConfig {
  return { ...config, [team]: [] };
}

export function toggleHouseRule(config: BattleConfig, key: keyof HouseRules): BattleConfig {
  const current = { ...DEFAULT_HOUSE_RULES, ...config.houseRules };
  return {
    ...config,
    houseRules: { ...current, [key]: !current[key] },
  };
}

export function slotStats(
  slot: CombatantSlot,
  content: ContentBundle,
): { hp: number; ac: number; level?: number; cr?: number; portrait?: string } {
  if (slot.source.kind === 'custom') {
    const p = cachedCharacterPreview(slot.source.draft, content);
    if (!p) return { hp: 0, ac: 10, level: slot.source.draft.level };
    return {
      hp: p.maxHp,
      ac: p.ac,
      level: slot.source.draft.level,
      portrait: slot.appearance?.portraitId ?? slot.source.draft.appearance.portraitId,
    };
  }
  const st = cachedTemplateStats(content, slot.source.templateId);
  if (!st) return { hp: 0, ac: 10 };
  return {
    hp: st.hp,
    ac: st.ac,
    ...(st.level ? { level: st.level } : {}),
    ...(st.cr !== undefined ? { cr: st.cr } : {}),
    ...(st.portrait ? { portrait: st.portrait } : {}),
  };
}

const PRESET_BY_DRAFT_ID = new Map<string, { id: BattleArchetypeId; isClassArchetype: boolean }>([
  ...PRESET_ACADEMY_HEROES.map((p) => [p.id.toLowerCase(), { id: p.id, isClassArchetype: false }] as const),
  ...PRESET_CLASS_ARCHETYPES.map((p) => [p.id.toLowerCase(), { id: p.id, isClassArchetype: true }] as const),
]);

export function slotPresetInfo(slot: CombatantSlot): { id: BattleArchetypeId; isClassArchetype: boolean } | undefined {
  if (slot.source.kind !== 'custom') return undefined;
  return PRESET_BY_DRAFT_ID.get(slot.source.draft.id.toLowerCase());
}

export function summarizeTeam(slots: readonly CombatantSlot[], content: ContentBundle) {
  let hp = 0;
  let cr = 0;
  let hasCr = false;
  for (const s of slots) {
    const st = slotStats(s, content);
    hp += st.hp;
    if (st.cr !== undefined && st.cr > 0) {
      cr += st.cr;
      hasCr = true;
    } else if (st.level !== undefined && st.level > 0) {
      cr += st.level * 0.55;
      hasCr = true;
    } else if (st.cr !== undefined) {
      cr += st.cr;
      hasCr = true;
    }
  }
  return {
    count: slots.length,
    totalHp: hp,
    totalCr: hasCr ? Math.round(cr * 100) / 100 : undefined,
  };
}
