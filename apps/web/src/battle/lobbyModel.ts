/**
 * Чистая модель конфигурации боя для `BattleLobby`: сборка и изменение `BattleConfig`, смена режима с
 * автоназначением контроллеров (`pve` / `pvp` / `coop` / `spectate`), пресеты стычек, форматирование CR и сводка сил.
 */
import { BATTLE_ARENAS, BATTLE_ENEMIES, BATTLE_HERO_PRESETS, type BattleArenaMeta } from '@luprodo/content';
import {
  type AcademyHeroId,
  autoLevelUpDraft,
  BATTLE_HIGH_XP,
  BATTLE_MODERATE_XP,
  type BattleArchetypeId,
  type BattleConfig,
  type BattleMode,
  type CharacterDraft,
  type ClassArchetypeId,
  type CombatantSlot,
  CREATOR_LEVELS,
  capEncounterXp,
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
  effectiveCr: number;
  hp: number;
  ac: number;
  power: number;
  buckets: Set<TacticalBucket>;
  uniqueNamed: boolean;
  isUndead: boolean;
  isBeast: boolean;
}

type AutoThemeId = 'vanguard' | 'arcane' | 'pack' | 'rivals';

interface AutoTheme {
  id: AutoThemeId;
  roles: readonly TacticalBucket[];
}

export interface ArenaEnemyProfile {
  readonly templateIds: readonly string[];
  readonly preferredThemes: readonly AutoThemeId[];
}

export interface AutoMatchOptions {
  /** Номер вариации (0 — сигнатурный тематический состав арены; 1, 2, 3… — ротация альтернативных формаций). */
  variation?: number;
}

const AUTO_THEME_MAP: Readonly<Record<AutoThemeId, AutoTheme>> = {
  vanguard: { id: 'vanguard', roles: ['frontline', 'ranged', 'caster', 'frontline', 'ranged', 'caster'] },
  arcane: { id: 'arcane', roles: ['caster', 'ranged', 'frontline', 'caster', 'ranged', 'caster'] },
  pack: { id: 'pack', roles: ['beast', 'beast', 'ranged', 'frontline', 'beast', 'ranged'] },
  rivals: { id: 'rivals', roles: ['rival', 'caster', 'ranged', 'frontline', 'rival', 'ranged'] },
};

const AUTO_THEMES: readonly AutoTheme[] = [
  AUTO_THEME_MAP.vanguard,
  AUTO_THEME_MAP.arcane,
  AUTO_THEME_MAP.pack,
  AUTO_THEME_MAP.rivals,
] as const;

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

const HERO_LEVEL_POWER: Record<number, number> = {
  1: 0.58,
  2: 0.98,
  3: 1.5,
  4: 2.15,
  5: 3.1,
  6: 3.9,
  7: 4.85,
  8: 5.85,
  9: 7.1,
  10: 8.3,
  11: 10,
  12: 11.4,
  13: 13.2,
  14: 14.8,
  15: 16.8,
  16: 18.6,
  17: 21.9,
  18: 25,
  19: 28,
  20: 32,
};

const HERO_EXPECTED_HP: Record<number, number> = {
  1: 10,
  2: 17,
  3: 24,
  4: 32,
  5: 42,
  6: 50,
  7: 58,
  8: 66,
  9: 74,
  10: 82,
  11: 90,
  12: 98,
  13: 106,
  14: 114,
  15: 122,
  16: 130,
  17: 138,
  18: 146,
  19: 154,
  20: 162,
};

const UNIQUE_NAMED_ENEMIES = new Set([
  'corvinGast',
  'lissaMagpie',
  'caravanCaptain',
  'rivalCaptain',
  'rivalMage',
  'rivalArcher',
  'rivalCleric',
  'eclipseArchmage',
  'usurperKing',
  'abyssalArchmage',
  'eclipsePaladin',
  'primordialBehemoth',
  'shadowBladeMaster',
  'highInquisitor',
  'astralDreadKnight',
  'frostGiantJarlkyn',
  'eclipseGrandWarlock',
  'youngObsidianDragon',
  'hornedAbyssalFiend',
  'arcaneArchon',
  'archmageOfEclipse',
  'titanIronGolem',
  'stormTempestGiant',
  'vampireDreadLord',
  'starspawnBeholder',
  'adultCrimsonDragon',
  'solarSeraph',
  'dreadLichSovereign',
  'abyssalBalorOverlord',
  'imperialEclipseEmperor',
]);

function idHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function maxReachablePower(eligible: readonly AutoEnemyCandidate[], count: number, maxCopiesDefault: number): number {
  const expanded: number[] = [];
  for (const e of eligible) {
    const cap = e.uniqueNamed ? 1 : maxCopiesDefault;
    for (let k = 0; k < cap; k += 1) expanded.push(e.power);
  }
  expanded.sort((a, b) => b - a);
  let total = 0;
  for (let i = 0; i < Math.min(count, expanded.length); i += 1) total += expanded[i] ?? 0;
  return total;
}

function collectAutoEnemyPool(content: ContentBundle): AutoEnemyCandidate[] {
  const pool: AutoEnemyCandidate[] = [];
  for (const e of lobbyEnemies(content)) {
    if (e.templateId === 'spiritualWeaponToken') continue;
    const actions = e.template.actions;
    if (!actions || actions.length === 0) continue;
    const classLevel = e.template.classes?.reduce((sum, c) => sum + c.level, 0) ?? 0;
    if (e.cr <= 0 && classLevel <= 0) continue;

    const effectiveCr = e.cr > 0 ? e.cr : classLevel * 0.55;
    const power = effectiveCr * 0.72 + (e.hp / 22) * 0.35 + Math.max(0, e.ac - 12) * 0.06;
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
      cr: e.cr,
      effectiveCr,
      hp: e.hp,
      ac: e.ac,
      power,
      buckets,
      uniqueNamed: UNIQUE_NAMED_ENEMIES.has(e.templateId) || classLevel > 0,
      isUndead,
      isBeast,
    });
  }
  return pool.sort((a, b) => a.power - b.power || a.templateId.localeCompare(b.templateId));
}

function measureAlphaStrength(slots: readonly CombatantSlot[], content: ContentBundle) {
  let totalPower = 0;
  let totalHp = 0;
  let totalLevel = 0;
  let moderate = 0,
    high = 0;
  for (const slot of slots) {
    const st = slotStats(slot, content);
    const rawLevel =
      slot.source.kind === 'custom'
        ? slot.source.draft.level
        : (st.level ?? (st.cr !== undefined ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.round(st.cr * 1.5))) : 3));
    const level = Number.isFinite(rawLevel) ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.round(rawLevel))) : 3;
    const expectedHp = HERO_EXPECTED_HP[level] ?? 24;
    const safeHp = Number.isFinite(st.hp) && st.hp > 0 ? st.hp : expectedHp;
    const safeAc = Number.isFinite(st.ac) && st.ac > 0 ? st.ac : 14;
    const hpRatio = Math.max(0.7, Math.min(1.4, safeHp / expectedHp));
    const acAdj = 1 + Math.max(-0.1, Math.min(0.15, (safeAc - 14) * 0.025));
    totalPower += (HERO_LEVEL_POWER[level] ?? 1.5) * (0.82 + 0.18 * hpRatio) * acAdj;
    totalHp += Number.isFinite(st.hp) ? st.hp : 0;
    totalLevel += level;
    moderate += BATTLE_MODERATE_XP[level] ?? 0;
    high += BATTLE_HIGH_XP[level] ?? 0;
  }
  const count = slots.length;
  return {
    count,
    moderate,
    high,
    totalPower,
    totalHp,
    avgLevel: count > 0 ? totalLevel / count : 1,
  };
}

function themeAffinityBonus(candidate: AutoEnemyCandidate, theme: AutoTheme, avgLevel: number): number {
  if (theme.id === 'vanguard') {
    // Classic mixed bestiary squad: slight preference against full academy-rival override so theme 3 stays distinct.
    return candidate.templateId.startsWith('rival') ? -0.18 : 0.12;
  }
  if (theme.id === 'arcane') {
    if (candidate.buckets.has('caster')) return 0.55;
    if (candidate.templateId === 'assassin' || candidate.buckets.has('ranged')) return 0.22;
    return -0.05;
  }
  if (theme.id === 'pack') {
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

function arenaAffinityBonus(
  candidate: AutoEnemyCandidate,
  profileSet: ReadonlySet<string> | null,
  eligibleInProfileCount: number,
  hasBalancedProfileUnit: boolean,
  used: number,
  isMonoSoFar: boolean,
  normVariant: number,
): number {
  if (!profileSet) return 0;
  if (profileSet.has(candidate.templateId)) {
    const base = normVariant === 0 ? 1.35 : 0.95;
    if (used === 0) return base;
    if (isMonoSoFar) return base * 0.2;
    return base * (normVariant === 0 ? 0.68 : 0.45);
  }
  if (eligibleInProfileCount >= 3 && hasBalancedProfileUnit) {
    return normVariant === 0 ? -0.65 : -0.22;
  }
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

export function encounterBudget(config: BattleConfig, content: ContentBundle) {
  const { high, moderate } = measureAlphaStrength(config.alpha, content);
  let xp = 0;
  for (const { source } of config.beta) {
    if (source.kind !== 'template') continue;
    const t = content.creatures[source.templateId];
    if (!t) continue;
    const cr = t.cr || (t.classes?.reduce((sum, c) => sum + c.level, 0) ?? 0) * 0.55;
    xp += t.xp || ENCOUNTER_XP[Math.ceil(cr)] || 0;
  }
  return { high, moderate, xp };
}

/**
 * Автоподбор сбалансированного, тематичного под арену и тактически разнообразного отряда противников (Команда Б).
 * Учитывает профиль арены, уровень и ОЗ/КД героев, эффективный ПО (включая классовых соперников Академии),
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
  const preferredThemeId = profile?.preferredThemes[normVariant % profile.preferredThemes.length];
  const theme: AutoTheme = (preferredThemeId ? AUTO_THEME_MAP[preferredThemeId] : undefined) ??
    AUTO_THEMES[normVariant % AUTO_THEMES.length] ?? {
      id: 'vanguard',
      roles: ['frontline', 'ranged', 'caster', 'frontline', 'ranged', 'caster'],
    };

  const finish = (choices: AutoEnemyCandidate[]) => {
    const themed = pool.filter((e) => profileSet?.has(e.templateId) && e.xp <= alpha.high).sort((a, b) => b.xp - a.xp);
    let safe = capEncounterXp(choices, alpha.high);
    const leader = themed[0];
    if (leader && alpha.avgLevel < 5 && !safe.some((e) => profileSet?.has(e.templateId)))
      safe = capEncounterXp([leader, ...choices], alpha.high).slice(0, betaCap);
    if (!safe.length) {
      const fallback = pool.filter((e) => e.xp <= alpha.high).sort((a, b) => b.xp - a.xp)[0];
      if (fallback) safe.push(fallback);
    }
    return withAutoEnemies(config, safe, normVariant);
  };
  const isSoloHigh = alpha.count === 1 && alpha.avgLevel >= 5;
  if ((alpha.count >= 2 && alpha.avgLevel >= 8) || alpha.avgLevel >= 17) {
    const high = matchHighLevelEnemies(pool, alpha, betaCap, profileSet, normVariant);
    return finish(high);
  }
  const targetPower = alpha.totalPower;

  // Уровни 1–7 и соло: ограничиваем ПО отдельного врага до сравнения силы.
  const maxSingleCr =
    alpha.avgLevel <= 1.35
      ? 0.5
      : alpha.avgLevel <= 2.3
        ? 1.1
        : isSoloHigh
          ? Math.max(4, Math.floor(alpha.avgLevel * 0.78))
          : Math.max(5, Math.floor(alpha.avgLevel));
  const minPreferredCr = alpha.avgLevel >= 6.5 ? 2 : alpha.avgLevel >= 4.2 ? 1 : alpha.avgLevel >= 3.2 ? 0.5 : 0;

  let eligible = pool.filter((e) => e.effectiveCr <= maxSingleCr);
  if (isSoloHigh && alpha.totalHp > 0) {
    const hpSafe = eligible.filter((e) => e.hp <= alpha.totalHp * 2.15);
    if (hpSafe.length) eligible = hpSafe;
  }
  if (eligible.length === 0) eligible = pool;
  if (isSoloHigh) {
    const best = eligible.at(-1);
    if (!best) return config;
    const peers = eligible
      .filter((e) => e.power >= best.power * 0.85 && e.legendary <= 3)
      .sort(
        (a, b) =>
          Number(profileSet?.has(b.templateId) ?? false) - Number(profileSet?.has(a.templateId) ?? false) ||
          b.power - a.power,
      )
      .slice(0, 3);
    return finish([peers[normVariant % peers.length] ?? best]);
  }
  let softMinCr = 0;
  if (minPreferredCr > 0) {
    const highTier = eligible.filter((e) => e.effectiveCr >= minPreferredCr);
    const highInProfile = profileSet ? highTier.filter((e) => profileSet.has(e.templateId)) : highTier;
    if (highTier.length >= 3 && highInProfile.length >= 3) {
      eligible = highTier;
    } else {
      const midTier = minPreferredCr > 1 ? eligible.filter((e) => e.effectiveCr >= 1) : [];
      const midInProfile = profileSet ? midTier.filter((e) => profileSet.has(e.templateId)) : midTier;
      if (midTier.length >= 3 && midInProfile.length >= 3) {
        eligible = midTier;
        softMinCr = minPreferredCr;
      } else {
        // Не выкидываем тематический профиль арены (и зверей для 'pack'): применяем мягкий штраф в скоринге.
        softMinCr = minPreferredCr;
      }
    }
  }

  const eligibleInProfile = profileSet ? eligible.filter((e) => profileSet.has(e.templateId)) : [];
  const hasHighTierArenaBoss = eligibleInProfile.some((e) => e.effectiveCr >= 4);

  // Целевой размер отряда врагов с учётом силы партии, уровня, соло-дуэли, элитных боссов арены и лимита спавнов.
  let targetCount: number;
  if (alpha.totalPower <= 1.35) {
    targetCount = Math.max(1, Math.min(betaCap, Math.max(2, alpha.count)));
  } else if (alpha.avgLevel >= 4.2 && alpha.count >= 3 && hasHighTierArenaBoss) {
    targetCount = Math.min(betaCap, Math.max(4, alpha.count));
  } else if (alpha.avgLevel >= 4.4 && alpha.count >= 3) {
    targetCount = Math.min(betaCap, Math.max(4, alpha.count + 2));
  } else if (alpha.avgLevel >= 3.4 && alpha.count >= 3) {
    targetCount = Math.min(betaCap, Math.max(4, alpha.count + 1));
  } else {
    targetCount = Math.min(betaCap, Math.max(2, Math.min(5, alpha.count + 1)));
  }

  // Если минимальные бойцы профиля арены ощутимо сильнее среднего слота, немного сокращаем численность ради баланса и темы.
  const lowestProfileUnit = eligibleInProfile[0];
  if (targetCount > 2 && eligibleInProfile.length >= 2 && lowestProfileUnit) {
    const avgDesired = targetPower / targetCount;
    if (avgDesired < lowestProfileUnit.power * 0.78) {
      targetCount = Math.max(2, Math.min(targetCount, Math.floor(targetPower / (lowestProfileUnit.power * 0.95))));
    }
  }

  // Если реального потолка силы (с учётом copyCap уникальных боссов) не хватает — добираем до betaCap (кроме соло-дуэли).
  const maxUnitPower = Math.max(...eligible.map((e) => e.power));
  const maxCopiesDefault = eligible.length >= 4 ? 2 : betaCap;
  while (targetCount < betaCap && maxReachablePower(eligible, targetCount, maxCopiesDefault) * 0.9 < targetPower) {
    targetCount += 1;
  }

  const chosen: AutoEnemyCandidate[] = [];
  const counts = new Map<string, number>();
  let remainingPower = targetPower;
  const highVarietyOffset = (normVariant * 3) % Math.max(1, eligible.length);
  const jitterAmp = 1.15;

  for (let i = 0; i < targetCount; i += 1) {
    const slotsLeft = targetCount - i;
    const desiredPower = Math.max(0.25, remainingPower / slotsLeft);
    const desiredRole = theme.roles[(i + normVariant) % theme.roles.length] ?? 'frontline';
    const hasBalancedProfileUnit = eligibleInProfile.some((e) => e.power <= desiredPower * 1.25);

    let best: AutoEnemyCandidate | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const [idx, cand] of eligible.entries()) {
      const used = counts.get(cand.templateId) ?? 0;
      const copyCap = cand.uniqueNamed ? 1 : maxCopiesDefault;
      const overCapPenalty = used >= copyCap ? -4.5 - (used - copyCap) * 2 : used === 1 ? -0.52 : 0;

      const diff = cand.power - desiredPower;
      const powerFit =
        desiredPower >= maxUnitPower * 0.85
          ? cand.power * 0.9 - Math.abs(diff) * 0.5
          : -Math.abs(diff) * 1.15 - (diff > 0.65 ? (diff - 0.65) * 0.7 : 0);

      const isMonoSoFar = chosen.length > 0 && chosen.every((entry) => entry.templateId === cand.templateId);
      const roleBonus = cand.buckets.has(desiredRole) ? 0.52 : 0;
      const themeBonus = themeAffinityBonus(cand, theme, alpha.avgLevel);
      const arenaBonus = arenaAffinityBonus(
        cand,
        profileSet,
        eligibleInProfile.length,
        hasBalancedProfileUnit,
        used,
        isMonoSoFar,
        normVariant,
      );
      const softCrPenalty = cand.effectiveCr < softMinCr ? -0.95 * (softMinCr - cand.effectiveCr) : 0;
      const eliteShowcaseBonus =
        alpha.totalPower >= 8 && alpha.avgLevel >= 6 && chosen.length === 0 && cand.effectiveCr >= 4
          ? profileSet?.has(cand.templateId)
            ? normVariant === 0
              ? 0.9
              : 0.25
            : normVariant === 0
              ? 0.45
              : 0.1
          : alpha.totalPower >= 8 &&
              alpha.avgLevel >= 4.2 &&
              chosen.length === 0 &&
              profileSet?.has(cand.templateId) &&
              cand.effectiveCr >= 3
            ? 0.55
            : 0;
      // Ротация кандидатов при повторных кликах «Автоподбор».
      const jitter =
        normVariant === 0
          ? (((idx + i * 7) % 7) - 3) * 0.035
          : ((((idx + highVarietyOffset + normVariant * 5 + i * 7 + (idHash(cand.templateId) % 11)) % 11) - 5) / 5) *
            jitterAmp;

      const score =
        powerFit + roleBonus + themeBonus + arenaBonus + softCrPenalty + eliteShowcaseBonus + overCapPenalty + jitter;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (!best) break;
    chosen.push(best);
    counts.set(best.templateId, (counts.get(best.templateId) ?? 0) + 1);
    remainingPower -= best.power;
  }

  // Тонкая калибровка: усиливаем слабейший слот (с вариацией при normVariant > 0) или добираем слот до betaCap при дефиците > 10%.
  let totalEnemyPower = chosen.reduce((sum, c) => sum + c.power, 0);
  const maxUpgradePasses = alpha.avgLevel >= 6 ? 5 : 3;
  if (totalEnemyPower < targetPower * 0.85) {
    for (let pass = 0; pass < maxUpgradePasses && totalEnemyPower < targetPower * 0.9; pass += 1) {
      let weakestIdx = -1;
      let weakestPower = Number.POSITIVE_INFINITY;
      for (let i = 0; i < chosen.length; i += 1) {
        const entry = chosen[i];
        if (entry && entry.power < weakestPower) {
          weakestPower = entry.power;
          weakestIdx = i;
        }
      }
      const current = weakestIdx >= 0 ? chosen[weakestIdx] : undefined;
      if (!current) break;
      const deficit = targetPower - totalEnemyPower;
      const upgrade = eligible
        .filter((cand) => {
          if (cand.power <= current.power + 0.15) return false;
          const used = counts.get(cand.templateId) ?? 0;
          const cap = cand.uniqueNamed ? 1 : maxCopiesDefault;
          return used < cap;
        })
        .sort((a, b) => {
          const aRot =
            normVariant === 0 ? 0 : ((((idHash(a.templateId) + normVariant * 5 + pass * 3) % 7) - 3) / 3) * 0.7;
          const bRot =
            normVariant === 0 ? 0 : ((((idHash(b.templateId) + normVariant * 5 + pass * 3) % 7) - 3) / 3) * 0.7;
          const aScore = Math.abs(a.power - current.power - deficit) - (profileSet?.has(a.templateId) ? 0.9 : 0) + aRot;
          const bScore = Math.abs(b.power - current.power - deficit) - (profileSet?.has(b.templateId) ? 0.9 : 0) + bRot;
          return aScore - bScore || b.power - a.power;
        })[0];
      if (!upgrade) break;
      counts.set(current.templateId, Math.max(0, (counts.get(current.templateId) ?? 1) - 1));
      counts.set(upgrade.templateId, (counts.get(upgrade.templateId) ?? 0) + 1);
      chosen[weakestIdx] = upgrade;
      totalEnemyPower = chosen.reduce((sum, c) => sum + c.power, 0);
    }
    while (chosen.length < betaCap && totalEnemyPower < targetPower * 0.9) {
      const deficit = targetPower - totalEnemyPower;
      const extra = eligible
        .filter((cand) => (counts.get(cand.templateId) ?? 0) < (cand.uniqueNamed ? 1 : maxCopiesDefault))
        .sort((a, b) => {
          const aScore = Math.abs(a.power - deficit) - (profileSet?.has(a.templateId) ? 0.8 : 0);
          const bScore = Math.abs(b.power - deficit) - (profileSet?.has(b.templateId) ? 0.8 : 0);
          return aScore - bScore || b.power - a.power;
        })[0];
      if (!extra) break;
      chosen.push(extra);
      counts.set(extra.templateId, (counts.get(extra.templateId) ?? 0) + 1);
      totalEnemyPower += extra.power;
    }
  }

  // Защита от перегруза для слабых отрядов (ур. 1–2): не душим 1–2 героев первого уровня.
  while (chosen.length > 1 && totalEnemyPower > alpha.totalPower * 1.42 && alpha.avgLevel <= 2.3) {
    let weakestIdx = 0;
    let weakestPower = chosen[0]?.power ?? Number.POSITIVE_INFINITY;
    for (let i = 1; i < chosen.length; i += 1) {
      const entry = chosen[i];
      if (entry && entry.power < weakestPower) {
        weakestPower = entry.power;
        weakestIdx = i;
      }
    }
    const [removed] = chosen.splice(weakestIdx, 1);
    if (!removed) break;
    totalEnemyPower -= removed.power;
  }

  return finish(chosen);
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
