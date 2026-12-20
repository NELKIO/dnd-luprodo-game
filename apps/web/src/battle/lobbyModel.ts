/**
 * Чистая модель конфигурации боя для `BattleLobby`: сборка и изменение `BattleConfig`, смена режима с
 * автоназначением контроллеров (`pve` / `pvp` / `coop` / `spectate`), пресеты стычек, форматирование CR и сводка сил.
 */
import { BATTLE_ARENAS, BATTLE_ENEMIES, BATTLE_HERO_PRESETS, type BattleArenaMeta } from '@luprodo/content';
import {
  type AcademyHeroId,
  type BattleArchetypeId,
  type BattleConfig,
  type BattleMode,
  type CharacterDraft,
  type ClassArchetypeId,
  type CombatantSlot,
  computeCharacterPreview,
  computeTemplateStats,
  createArchetypeDraft,
  listAvailableArenas,
  listAvailableEnemies,
  listAvailableHeroes,
  listEncounterPresets,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  sanitizeCharacterName,
  type TeamSide,
} from '@luprodo/game';
import { type ContentBundle, DEFAULT_HOUSE_RULES, type HouseRules } from '@luprodo/rules';

export const BATTLE_MODES: readonly BattleMode[] = ['pve', 'pvp', 'coop', 'spectate'] as const;
export const CONTROLLERS = ['p1', 'p2', 'ai'] as const;
export type SlotController = (typeof CONTROLLERS)[number];
export const MAX_ALPHA_SLOTS = 4;
export const MAX_BETA_SLOTS = 6;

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
const academyHeroCache = new WeakMap<ContentBundle, PresetHeroInfo<AcademyHeroId>[]>();
const classArchetypeCache = new WeakMap<ContentBundle, PresetHeroInfo<ClassArchetypeId>[]>();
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
>(presets: readonly T[], content: ContentBundle): PresetHeroInfo<T['id']>[] {
  return presets.map((preset) => {
    let hp = 0;
    let ac = 10;
    try {
      const draft = createArchetypeDraft(preset.id, content);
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
      level: preset.level,
      portraitId: preset.portraitId,
      hp,
      ac,
    };
  });
}

/** Все 8 именных героев Академии Лупродо с кэшированными ОЗ и КД. */
export function resolveAcademyHeroes(content: ContentBundle): PresetHeroInfo<AcademyHeroId>[] {
  const cached = academyHeroCache.get(content);
  if (cached) return cached;
  const result = resolvePresetList(PRESET_ACADEMY_HEROES, content);
  academyHeroCache.set(content, result);
  return result;
}

/** Все 12 классовых архетипов D&D 2024 с кэшированными ОЗ и КД. */
export function resolveClassArchetypes(content: ContentBundle): PresetHeroInfo<ClassArchetypeId>[] {
  const cached = classArchetypeCache.get(content);
  if (cached) return cached;
  const result = resolvePresetList(PRESET_CLASS_ARCHETYPES, content);
  classArchetypeCache.set(content, result);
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
    result.push({
      id,
      nameKey: meta?.nameKey ?? map.name,
      indoor: meta?.indoor ?? false,
      size: meta?.size ?? map.size,
      defaultAtmosphere: meta?.defaultAtmosphere ?? 'sakura',
      spawnCapacity: map.spawnCapacity,
    });
  }
  arenaCache.set(content, result);
  return result;
}

/** Все 12 монстров бестиария в порядке возрастания опасности (`BATTLE_ENEMIES`) с живыми HP/AC/CR. */
export function resolveEnemies(content: ContentBundle): EnemyInfo[] {
  const cached = enemyCache.get(content);
  if (cached) return cached;
  const result = listAvailableEnemies(content)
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
): CombatantSlot {
  const draft = createArchetypeDraft(archetypeId, content);
  return makeCustomSlot(config, team, draft, localizedName ?? draft.name);
}

/** Стартовая готовая к запуску конфигурация: 2 героя против отряда `skirmish` во Дворе Академии. */
export function createInitialBattleConfig(
  content: ContentBundle,
  customRoster: readonly CharacterDraft[] = [],
): BattleConfig {
  const arenas = resolveArenas(content);
  const firstArena = arenas[0];
  const base: BattleConfig = {
    arenaId: firstArena?.id ?? 'trialCourtyard',
    preset: firstArena?.defaultAtmosphere ?? 'sakura',
    mode: 'pve',
    seed: 'academy-1024',
    houseRules: { ...DEFAULT_HOUSE_RULES },
    alpha: [],
    beta: [],
  };

  // Команда Альфа: до 2 сохранённых персонажей или стартовая пара героев (Кайрен + Илвера).
  const initialCustom = customRoster.slice(0, 2);
  if (initialCustom.length > 0) {
    for (const draft of initialCustom) {
      base.alpha.push(makeCustomSlot(base, 'alpha', draft));
    }
  } else {
    for (const hero of BATTLE_HERO_PRESETS.slice(0, 2)) {
      if (content.creatures[hero.templateId]) {
        base.alpha.push(makeTemplateSlot(base, 'alpha', hero.templateId));
      }
    }
  }

  // Команда Бета: первый доступный пресет стычки (`skirmish`).
  const preset = listEncounterPresets(content)[0];
  if (preset) {
    for (const templateId of preset.templateIds) {
      base.beta.push(makeTemplateSlot(base, 'beta', templateId));
    }
  } else {
    const firstEnemy = listAvailableEnemies(content)[0];
    if (firstEnemy) base.beta.push(makeTemplateSlot(base, 'beta', firstEnemy.templateId));
  }

  return base;
}

/** Смена арены с обрезкой команд по реальной вместимости спавнов новой арены. */
export function applyArena(config: BattleConfig, arenaId: string, content: ContentBundle): BattleConfig {
  const arena = resolveArenas(content).find((a) => a.id === arenaId);
  const caps = arenaCaps(arena);
  return {
    ...config,
    arenaId,
    alpha: config.alpha.slice(0, caps.alpha),
    beta: config.beta.slice(0, caps.beta),
  };
}

/** Смена режима боя с умным переназначением контроллеров всех слотов. */
export function applyBattleMode(config: BattleConfig, mode: BattleMode): BattleConfig {
  return {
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

export function summarizeTeam(slots: readonly CombatantSlot[], content: ContentBundle) {
  let hp = 0;
  let cr = 0;
  let hasCr = false;
  for (const s of slots) {
    const st = slotStats(s, content);
    hp += st.hp;
    if (st.cr !== undefined) {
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
