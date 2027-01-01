import { BATTLE_ENEMIES, ENCOUNTER_PRESETS, MYTHIC_BOSSES } from '@luprodo/content';
import {
  type ContentBundle,
  createRng,
  DEFAULT_HOUSE_RULES,
  type HouseRules,
  type MapDef,
  nextU32,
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

export const BATTLE_LOW_XP = [
  0, 50, 100, 150, 250, 500, 600, 750, 1000, 1300, 1600, 1900, 2200, 2600, 2900, 3300, 3800, 4500, 5000, 5500, 6400,
];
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

/** Sum individual allowances. Rounding a mixed party to its average can lose entire tiers. */
export function battleBudget(levels: readonly number[]) {
  const safe = levels.map((n) => (Number.isFinite(n) ? Math.max(1, Math.min(MAX_PLAYABLE_LEVEL, Math.round(n))) : 3));
  const sum = (table: number[]) => safe.reduce((total, level) => total + (table[level] ?? 0), 0);
  return {
    count: safe.length,
    avgLevel: safe.length ? safe.reduce((a, b) => a + b) / safe.length : 1,
    low: sum(BATTLE_LOW_XP),
    moderate: sum(BATTLE_MODERATE_XP),
    high: sum(BATTLE_HIGH_XP),
  };
}

/** Warn about vulnerable low-level slots independently of the aggregate XP cap. */
export function mixedLevelRisk(levels: readonly number[], budget: { low: number; xp: number }, autoMatched = true) {
  if (levels.length < 2) return;
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  const belowLow = autoMatched && budget.xp < budget.low;
  if (max - min >= 5 || (max > min && belowLow)) return { min, max, belowLow };
}

interface EncounterEnemy {
  templateId: string;
  cr: number;
  xp: number;
  legendary: number;
  role?: string;
  hp?: number;
}
const classicMythics = new Set<string>(MYTHIC_BOSSES.map((e) => e.templateId));
const roles = new Map(BATTLE_ENEMIES.map((e) => [e.templateId, e.role]));
export function isBattleBoss(templateId: string): boolean {
  return roles.get(templateId) === 'boss';
}

function formationRole(e: EncounterEnemy) {
  switch (roles.get(e.templateId) ?? e.role) {
    case 'caster':
    case 'ranged':
    case 'healer':
      return 'back';
    case 'beast':
    case 'skirmisher':
      return 'flank';
    default:
      return 'front';
  }
}

/** Build complete, affordable formations before rotating. Different orders of the same squad
 * are not variants. Each leader gets a small set of escort drafts rather than a combinatorial search. */
export function matchHighLevelEnemies<T extends EncounterEnemy>(
  pool: readonly T[],
  alpha: { count: number; avgLevel: number; moderate: number; high?: number; low?: number; totalHp?: number },
  cap: number,
  profile: ReadonlySet<string> | null,
  variation: number,
  seed?: string,
  canPlace?: (members: T[]) => boolean,
): T[] {
  const level = Math.floor(alpha.avgLevel);
  const high = alpha.high ?? (BATTLE_HIGH_XP[level] ?? 0) * alpha.count;
  const budget = Math.min(high, alpha.moderate);
  if (!(budget > 0) || cap < 1 || alpha.count < 1) return [];
  const solo = alpha.count === 1;
  const maxCr = level < 3 ? level / 2 : level >= 17 ? 20 : level;
  const preferred = (e: T) => Number(profile?.has(e.templateId) ?? false);
  const affordable = pool.filter(
    (e) => Number.isSafeInteger(e.xp) && e.xp > 0 && e.xp <= high && e.cr > 0 && e.legendary <= 3,
  );
  const candidates = affordable.filter(
    (e) => e.xp <= budget && e.cr <= maxCr && (!solo || level < 5 || e.cr <= Math.floor(level * 0.78)),
  );
  const leaders = candidates.filter((e) => !solo || !alpha.totalHp || !e.hp || e.hp <= alpha.totalHp * 2.15);
  const floor = (alpha.low ?? 0) * 0.55;
  const formations = new Map<string, { members: T[]; xp: number; score: number }>();
  const size = Math.min(cap, Math.max(2, alpha.count));
  const escorts = candidates.filter(
    (e) => !e.legendary && e.cr <= (level >= 17 ? 10 : 9) && (level < 8 || (e.cr >= 1 && Number.isInteger(e.cr))),
  );
  for (const lead of leaders.length ? leaders : candidates) {
    // Distribute the remainder evenly; above L18, allow extra non-legendary escorts.
    const slots = Math.min(cap, Math.max(size, 1 + Math.ceil((budget - lead.xp) / 5000)));
    const options = escorts.filter((e) => e.cr <= lead.cr && e.templateId !== lead.templateId);
    const desired = solo && level >= 5 && lead.xp >= budget * 0.75 ? 1 : slots;
    const firstEscorts = new Set<T>();
    for (let draft = 0; draft < 6; draft++) {
      const members = [lead];
      const usedRoles = new Set([formationRole(lead)]);
      let left = budget - lead.xp;
      let hits = preferred(lead);
      while (members.length < slots && left > 0 && (draft !== 0 || members.length < desired)) {
        const target = left / (slots - members.length);
        let best: T | undefined;
        let bestScore = -Infinity;
        for (const e of options) {
          if (e.xp > left || members.includes(e)) continue;
          const role = formationRole(e);
          const repeat = members.length === 1 && firstEscorts.has(e);
          const score =
            -Math.abs(e.xp - target) / target +
            preferred(e) * (draft === 0 ? 0.65 : 0.18) +
            Number(!usedRoles.has(role)) * 0.35 -
            Number(repeat);
          if (score > bestScore) {
            best = e;
            bestScore = score;
          }
        }
        if (!best) break;
        if (members.length === 1) firstEscorts.add(best);
        left -= best.xp;
        members.push(best);
        hits += preferred(best);
        usedRoles.add(formationRole(best));
      }
      const xp = budget - left;
      const signature = members
        .map((e) => e.templateId)
        .sort()
        .join(',');
      // Rating is secondary to the corridor. Prefer a duel for solo heroes, and a
      // level-appropriate showcase leader for established four-hero parties.
      const score =
        (-left / budget) * 12 +
        (hits / members.length) * 3 +
        usedRoles.size * 0.55 -
        Math.abs(desired - members.length) * 1.5 +
        preferred(lead) * 0.6 +
        (level >= 8 && !solo ? Math.min(lead.cr, 17) * 1.5 : 0) +
        (solo && level >= 5 && members.length === 1 ? 4 : 0);
      const prev = formations.get(signature);
      if (!prev || prev.score < score) formations.set(signature, { members, xp, score });
    }
  }
  const ranked = [...formations.values()].sort((a, b) => b.score - a.score);
  const good = ranked.filter((f) => f.xp >= Math.max(floor, budget * 0.75));
  const valid = good.length ? good : ranked.filter((f) => f.xp >= floor);
  if (!valid.length) {
    const fallback = capEncounterXp(
      affordable.sort((a, b) => b.xp - a.xp),
      high,
    ).slice(0, cap);
    if (!canPlace || canPlace(fallback)) return fallback;
  }
  const rotation = Number.isFinite(variation) ? Math.abs(Math.trunc(variation)) : 0;
  let rotationPool = valid;
  if (solo && level >= 5) {
    const duel = valid.find((f) => f.members.length === 1);
    if (duel) valid.unshift(...valid.splice(valid.indexOf(duel), 1));
  }
  if (!solo && level >= 8) {
    const leads = [...new Set(valid.flatMap((f) => f.members.slice(0, 1)))];
    const mythicPriority = (e: T) => (level <= 18 && classicMythics.has(e.templateId) ? 1 : 0);
    leads.sort((a, b) => mythicPriority(b) - mythicPriority(a) || b.cr - a.cr || preferred(b) - preferred(a));
    const best = leads[0];
    if (best) {
      const peers = leads.filter((e) =>
        best.cr >= 17
          ? e.cr >= 17
          : level >= 14
            ? e.cr === best.cr && (level === 14 || preferred(e) === preferred(best))
            : e.cr >= Math.min(best.cr, Math.max(8, best.cr - 2)),
      );
      // Rotate the starting leader, not the finished squad list: successive
      // variants still visit every affordable peer before repeating a boss.
      if (best.cr >= 17 && peers.length > 1) {
        const key = seed ?? `${alpha.avgLevel}:${alpha.count}:${cap}:${[...(profile ?? [])].sort().join(',')}`;
        // Preserve the four-boss showcase when the full L17/18 catalog
        // is available. Seeded encounters also rotate in the Chrono Archon.
        const showcase =
          seed === undefined &&
          level <= 18 &&
          peers.filter((e) => classicMythics.has(e.templateId)).length === classicMythics.size;
        const span = showcase ? classicMythics.size : peers.length;
        const head = peers.splice(0, span);
        const offset = nextU32(createRng(`leader:${key}`)) % span;
        peers.unshift(...head.slice(offset), ...head.slice(0, offset));
      }
      // Round-robin across leaders first, then across their distinct escorts.
      const groups = peers.map((lead) => valid.filter((f) => f.members[0] === lead));
      const choices = Array.from({ length: Math.max(...groups.map((group) => group.length)) }, (_, i) =>
        groups.flatMap((group) => group.slice(i, i + 1)),
      ).flat();
      if (choices.length < 4) choices.push(...valid.filter((f) => !choices.includes(f)));
      if (choices.length) rotationPool = choices;
    }
  }
  // Preserve the usual rotation on the first try. Only probe alternatives on failure;
  // a narrow arena may rule out the entire showcase or even every full formation.
  for (let i = 0; i < rotationPool.length; i++) {
    const group = rotationPool[((rotation % rotationPool.length) + i) % rotationPool.length];
    if (group && (!canPlace || canPlace(group.members))) return group.members;
  }
  if (canPlace) {
    const tried = new Set(rotationPool);
    for (const group of ranked) if (!tried.has(group) && canPlace(group.members)) return group.members;
    for (const enemy of candidates.sort((a, b) => b.xp - a.xp)) if (canPlace([enemy])) return [enemy];
  }
  return [];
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

/** Playable templates for encounter pickers; internal forms stay available to the rules. */
export function listBestiaryTemplates(bundle: ContentBundle) {
  return Object.values(bundle.creatures).filter(
    (t) =>
      !t.tags?.includes('summon') && !t.id.includes('Token') && !/^echo\d+_/.test(t.id) && !t.id.startsWith('poly'),
  );
}

export function listAvailableHeroes(bundle: ContentBundle) {
  return listBestiaryTemplates(bundle)
    .filter((t) => t.kind === 'character')
    .map((t) => computeTemplateStats(t.id, bundle))
    .filter((x): x is NonNullable<typeof x> => !!x);
}

export function listAvailableEnemies(bundle: ContentBundle) {
  return listBestiaryTemplates(bundle)
    .filter((t) => t.kind !== 'character' && (t.kind === 'monster' || t.actions?.length))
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
