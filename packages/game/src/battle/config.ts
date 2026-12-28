import { ENCOUNTER_PRESETS } from '@luprodo/content';
import {
  type ContentBundle,
  DEFAULT_HOUSE_RULES,
  type HouseRules,
  type MapDef,
  type PlayerId,
  queries,
  type WeatherId,
} from '@luprodo/rules';
import { AI_DIFFICULTIES, type AiDifficulty, inferProfile } from '../ai/tactics';
import { type CharacterAppearance, isCharacterAppearance } from '../creator/appearance';
import {
  type CharacterDraft,
  MAX_PLAYABLE_LEVEL,
  sanitizeCharacterName,
  type ValidationResult,
  validateCharacterDraft,
} from '../creator/builder';
import { inspectTemplate, unique } from '../creator/catalog';

export type BattleMode = 'pve' | 'pvp' | 'coop' | 'spectate';

// Deliberately more conservative than the DM's standard 8700 Moderate at L18.
export const BATTLE_MODERATE_XP = [
  0, 75, 150, 225, 375, 750, 1000, 1300, 1700, 2000, 2300, 2900, 3700, 4200, 4900, 5400, 6100, 7200, 8200, 10900, 13200,
];
export const BATTLE_HIGH_XP = [
  0, 100, 200, 400, 500, 1100, 1400, 1700, 2100, 2600, 3100, 4100, 4700, 5400, 6200, 7800, 9800, 11700, 14200, 15800,
  22000,
];

/** Final guard for power-based compositions as well as curated groups. Never round up to an unaffordable enemy. */
export function capEncounterXp<T extends { xp: number }>(chosen: readonly T[], high: number): T[] {
  let left = high;
  return chosen.filter((enemy) => {
    if (!Number.isFinite(left) || !Number.isSafeInteger(enemy.xp) || enemy.xp <= 0 || enemy.xp > left) return false;
    left -= enemy.xp;
    return true;
  });
}

/** Rotate affordable leaders, then spend only the remainder on distinct escorts. */
export function matchHighLevelEnemies<T extends { templateId: string; cr: number; xp: number; legendary: number }>(
  pool: readonly T[],
  alpha: { count: number; avgLevel: number; moderate: number; high?: number },
  cap: number,
  profile: ReadonlySet<string> | null,
  variation: number,
): T[] {
  const level = Math.floor(alpha.avgLevel);
  const ceiling = (BATTLE_HIGH_XP[level] ?? 0) * alpha.count;
  const high = Math.min(alpha.high ?? ceiling, ceiling);
  let budget = Math.min(high, alpha.moderate);
  const maxCr = level >= 17 ? 20 : level;
  const preferred = (e: T) => Number(profile?.has(e.templateId) ?? false);
  const candidates = pool
    .filter(
      (e) =>
        e.cr >= (level < 3 ? 0 : 1) && e.cr <= maxCr && e.xp > 0 && e.xp <= budget && (e.legendary <= 3 || e.cr >= 17),
    )
    .sort((a, b) => b.cr - a.cr || preferred(b) - preferred(a));
  const best = candidates[0];
  if (!best || cap < 1 || alpha.count < 1) return [];
  const peers = candidates.filter((e) =>
    best.cr >= 17
      ? e.cr >= 17
      : level >= 14
        ? e.cr === best.cr && preferred(e) === preferred(best)
        : e.cr >= Math.min(best.cr, Math.max(8, best.cr - 2)),
  );
  const boss = peers[variation % peers.length] ?? best;
  const chosen = [boss];
  budget -= boss.xp;
  let legendary = boss.legendary;
  const size = Math.min(cap, alpha.count, 5);
  while (chosen.length < size && budget > 0) {
    const target = budget / (size - chosen.length);
    const score = (e: T) => Math.abs(e.xp - target) - preferred(e) * target * 0.35;
    const escorts = candidates
      .filter(
        (e) =>
          e.cr <= Math.min(9, level - 1) &&
          e.xp <= budget &&
          !chosen.includes(e) &&
          (!e.legendary || legendary + e.legendary <= 3),
      )
      .sort((a, b) => score(a) - score(b));
    const next = escorts[variation % Math.min(3, escorts.length)] ?? escorts[0];
    if (!next) break;
    chosen.push(next);
    budget -= next.xp;
    legendary += next.legendary;
  }
  return capEncounterXp(chosen, high);
}
export type TeamSide = 'alpha' | 'beta';
export interface CombatantSlot {
  slotId: string;
  team: TeamSide;
  controller: PlayerId | 'ai';
  source: { kind: 'template'; templateId: string } | { kind: 'custom'; draft: CharacterDraft };
  displayName?: string;
  appearance?: CharacterAppearance;
}
export interface BattleConfig {
  arenaId: string;
  preset: 'sakura' | 'twilight';
  mode: BattleMode;
  aiDifficulty?: AiDifficulty;
  seed: string;
  houseRules?: Partial<HouseRules>;
  field?: { weather?: WeatherId; lair?: boolean };
  objective?: {
    kind: 'bell';
    targetScore?: number;
    maxRounds?: number;
    center?: { x: number; z: number };
    radius?: number;
  };
  alpha: CombatantSlot[];
  beta: CombatantSlot[];
  localPlayerId?: PlayerId;
}

export function spawnHints(map: MapDef, team: TeamSide) {
  const prefix = team === 'alpha' ? 'teamA_' : 'teamB_';
  const named = map.spawns
    .filter((p) => p.id.startsWith(prefix))
    .sort((a, b) => Number(a.id.slice(prefix.length)) - Number(b.id.slice(prefix.length)));
  return named.length ? named : map.spawns.filter((p) => p.faction === (team === 'alpha' ? 'party' : 'hostile'));
}
export function listAvailableArenas(content: ContentBundle) {
  return Object.values(content.maps).map((map) => ({
    ...map,
    spawnCapacity: { alpha: spawnHints(map, 'alpha').length, beta: spawnHints(map, 'beta').length },
  }));
}
export function computeTemplateStats(templateId: string, bundle: ContentBundle) {
  const t = bundle.creatures[templateId];
  if (!t) return null;
  const { state, content } = inspectTemplate(t, bundle);
  const actor = state.entities.hero;
  if (!actor) throw new Error('battle.missingTemplate');
  const level = t.classes?.reduce((sum, c) => sum + c.level, 0);
  return {
    id: t.id,
    templateId: t.id,
    name: t.name,
    hp: t.hp.max,
    ac: queries.ac(state, actor.id, content),
    speed: queries.speed(state, actor.id, content),
    ...(level ? { level } : {}),
    ...(t.cr !== undefined ? { cr: t.cr } : {}),
    ...(t.portrait ? { portrait: t.portrait } : {}),
    template: t,
  };
}

export function listAvailableHeroes(bundle: ContentBundle) {
  return Object.values(bundle.creatures)
    .filter((t) => t.kind === 'character')
    .map((t) => computeTemplateStats(t.id, bundle))
    .filter((x): x is NonNullable<typeof x> => !!x);
}

export function listAvailableEnemies(bundle: ContentBundle) {
  return Object.values(bundle.creatures)
    .filter(
      (t) =>
        t.kind !== 'character' &&
        t.id !== 'spiritualWeaponToken' &&
        !t.tags?.includes('summon') &&
        (t.kind === 'monster' || t.actions?.length),
    )
    .map((t) => {
      const { state, content } = inspectTemplate(t, bundle);
      const actor = state.entities.hero;
      if (!actor) throw new Error('battle.missingTemplate');
      const role = inferProfile(state, actor, content);
      return {
        id: t.id,
        templateId: t.id,
        name: t.name,
        cr: t.cr ?? 0,
        hp: t.hp.max,
        ac: queries.ac(state, actor.id, content),
        role,
        ...(t.portrait ? { portrait: t.portrait } : {}),
        tags: unique([role, t.creatureType, ...(t.tags ?? [])]),
        template: t,
      };
    });
}
// Presets are compositions over the live registry; never synthesize missing templates.
export function listEncounterPresets(content: ContentBundle) {
  const available = new Set(listAvailableEnemies(content).map((t) => t.id));
  return ENCOUNTER_PRESETS.map((p) => ({
    id: p.id,
    nameKey: p.nameKey,
    recommendedLevel: p.recommendedLevel,
    partySize: p.partySize ?? 4,
    tier: p.tier,
    templateIds: p.templateIds.filter((i) => available.has(i)),
  })).filter((p) => p.templateIds.length);
}

const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_:-]{1,64}$/.test(id) && !Object.hasOwn(Object.prototype, id);
export function validateBattleConfig(config: BattleConfig, content: ContentBundle): ValidationResult {
  const errors: ValidationResult['errors'] = [];
  const error = (field: string, code: string) => errors.push({ field, code });
  if (!config || typeof config !== 'object') return { ok: false, errors: [{ field: 'config', code: 'invalid' }] };
  if (typeof config.arenaId !== 'string' || !Object.hasOwn(content.maps, config.arenaId)) error('arenaId', 'unknown');
  if (!['sakura', 'twilight'].includes(config.preset)) error('preset', 'invalid');
  if (!['pve', 'coop', 'pvp', 'spectate'].includes(config.mode)) error('mode', 'invalid');
  if (config.aiDifficulty !== undefined && !AI_DIFFICULTIES.includes(config.aiDifficulty))
    error('aiDifficulty', 'invalid');
  if (typeof config.seed !== 'string' || !config.seed.trim() || config.seed.length > 256) error('seed', 'invalid');
  if (config.localPlayerId !== undefined && (!validId(config.localPlayerId) || config.localPlayerId === 'ai'))
    error('localPlayerId', 'invalid');
  if (
    config.houseRules !== undefined &&
    (!config.houseRules ||
      typeof config.houseRules !== 'object' ||
      Array.isArray(config.houseRules) ||
      Object.entries(config.houseRules).some(
        ([k, v]) => !Object.hasOwn(DEFAULT_HOUSE_RULES, k) || typeof v !== 'boolean',
      ))
  )
    error('houseRules', 'invalid');
  const field = config.field;
  if (field !== undefined) {
    const def = content.maps[config.arenaId]?.field;
    if (
      !field ||
      typeof field !== 'object' ||
      Array.isArray(field) ||
      Object.keys(field).some((k) => k !== 'weather' && k !== 'lair')
    ) {
      error('field', 'invalid');
    } else {
      if (field.weather !== undefined && !def?.allowed.includes(field.weather)) error('field.weather', 'invalid');
      if (
        field.lair !== undefined &&
        (typeof field.lair !== 'boolean' || (field.lair && (!def?.lair || config.mode === 'pvp')))
      )
        error('field.lair', 'invalid');
    }
  }
  const objective = config.objective;
  if (objective !== undefined) {
    const size = content.maps[config.arenaId]?.size;
    if (
      objective?.kind !== 'bell' ||
      config.arenaId !== 'astralBridge' ||
      (config.mode !== 'pvp' && config.mode !== 'pve') ||
      !size ||
      [objective.targetScore, objective.maxRounds].some(
        (n) => n !== undefined && (!Number.isSafeInteger(n) || n < 1 || n >= Number.MAX_SAFE_INTEGER),
      ) ||
      (objective.radius !== undefined &&
        (!Number.isFinite(objective.radius) || objective.radius <= 0 || objective.radius > Math.max(size.w, size.d))) ||
      (objective.center !== undefined &&
        (!objective.center ||
          !Number.isFinite(objective.center.x) ||
          !Number.isFinite(objective.center.z) ||
          objective.center.x < 0 ||
          objective.center.x >= size.w ||
          objective.center.z < 0 ||
          objective.center.z >= size.d))
    )
      error('objective', 'invalid');
  }
  const ids = new Set<string>();
  for (const team of ['alpha', 'beta'] as const) {
    const slots = config[team];
    if (!Array.isArray(slots) || !slots.length) {
      error(team, 'empty');
      continue;
    }
    for (const [index, slot] of slots.entries()) {
      const path = `${team}.${index}`;
      if (!slot || slot.team !== team) {
        error(path, 'wrongTeam');
        continue;
      }
      if (!validId(slot.slotId) || ids.has(slot.slotId)) error(`${path}.slotId`, 'invalid');
      ids.add(slot.slotId);
      if (!validId(slot.controller) || (config.mode === 'spectate' && slot.controller !== 'ai'))
        error(`${path}.controller`, 'invalid');
      if (slot.appearance !== undefined && !isCharacterAppearance(slot.appearance))
        error(`${path}.appearance`, 'invalid');
      if (
        slot.displayName !== undefined &&
        (typeof slot.displayName !== 'string' ||
          !slot.displayName ||
          slot.displayName !== sanitizeCharacterName(slot.displayName))
      )
        error(`${path}.displayName`, 'invalid');
      const source = slot.source;
      if (source?.kind === 'custom') {
        if (source.draft?.level > MAX_PLAYABLE_LEVEL) error(`${path}.source.draft.level`, 'outOfRange');
        for (const e of validateCharacterDraft(source.draft, content).errors)
          errors.push({ ...e, field: `${path}.source.draft.${e.field}` });
      } else if (
        source?.kind !== 'template' ||
        typeof source.templateId !== 'string' ||
        !Object.hasOwn(content.creatures, source.templateId)
      )
        error(`${path}.source`, 'unknown');
    }
  }
  return { ok: !errors.length, errors };
}
