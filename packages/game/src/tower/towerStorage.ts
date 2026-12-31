import { type ContentBundle, createRng, MAX_CHARACTER_LEVEL, rollDie } from '@luprodo/rules';
import { compileDraftToUnit } from '../creator/builder';
import { relicId } from '../creator/magicItems';
import type { StorageLike } from '../creator/storage';
import { TOWER_BOONS, type TowerBoonId } from './towerBoons';
import { ascentLevel, TOWER_DIFFICULTIES, type TowerDifficulty, type TowerHero, type TowerRunState } from './towerRun';

export const TOWER_STORAGE_KEY = 'luprodo.tower.v1';
export interface TowerRecord {
  runId: string;
  seed: string;
  difficulty: TowerDifficulty;
  floor: number;
  party: string[];
  boons: TowerBoonId[];
  score: number;
  turns: number;
  date: string;
  outcome: 'fallen' | 'retired' | 'summit';
}
export interface TowerArchive {
  active: TowerRunState | null;
  records: TowerRecord[];
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
/** Repair current values only on the private JSON copy. Never trust a save to raise slot capacity. */
function restoreResources(h: TowerHero, expected: TowerHero['resources']) {
  if (Object.keys(h.resources).length !== Object.keys(expected).length) return false;
  for (const [id, fresh] of Object.entries(expected)) {
    const pool = h.resources[id];
    if (!pool || !natural(pool.current) || !natural(pool.max)) return false;
    if (id !== 'spellSlot') {
      if (pool.max !== fresh.max || (id === 'portentDice' && pool.current > pool.max)) return false;
      if (pool.byLevel !== undefined || pool.byLevelMax !== undefined || pool.createdSlots !== undefined) return false;
      pool.current = Math.min(pool.current, pool.max);
      continue;
    }
    const caps = fresh.byLevelMax;
    if (!caps) return false;
    const { max, byLevel, byLevelMax, createdSlots } = pool;
    if (
      !Array.isArray(byLevel) ||
      !Array.isArray(byLevelMax) ||
      !byLevel.length ||
      byLevel.length !== caps.length ||
      byLevel.length !== byLevelMax.length
    )
      return false;
    if (
      createdSlots !== undefined &&
      (!Array.isArray(createdSlots) || createdSlots.length !== byLevel.length || !createdSlots.every(natural))
    )
      return false;
    if (byLevelMax.reduce((sum, n) => sum + n, 0) !== max) return false;
    // Nature Magician creates a single slot per long rest, not one per circle.
    if (h.draft.classId === 'druid' && createdSlots && createdSlots.reduce((a, b) => a + b, 0) > 1) return false;
    for (const [i, base] of caps.entries()) {
      const created = createdSlots?.[i] ?? 0;
      const n = byLevel[i] ?? -1;
      if (!natural(n) || created > n || byLevelMax[i] !== base + created) return false;
      if (
        created &&
        !(
          (h.draft.classId === 'sorcerer' && i < 5 && created <= h.draft.level) ||
          (h.draft.classId === 'druid' && h.draft.level === 20 && i % 2 === 1 && created === 1)
        )
      )
        return false;
      byLevel[i] = Math.min(n, base + created);
    }
    pool.current = byLevel.reduce((sum, n) => sum + n, 0);
  }
  return true;
}
function restorePortent(h: TowerHero, run: TowerRunState) {
  const pool = h.resources.portentDice;
  if (!pool) return h.portentDice === undefined;
  if (h.portentDice === undefined) {
    // Legacy v1 saved only the count. Repeated reads before the next write must agree.
    const rng = createRng(`${run.seed}:portent:${h.slotId}:legacy:${run.floor}`);
    h.portentDice = Array.from({ length: pool.current }, () => rollDie(rng, 20));
  }
  return (
    Array.isArray(h.portentDice) &&
    h.portentDice.length === pool.current &&
    h.portentDice.every((face) => Number.isInteger(face) && face >= 1 && face <= 20)
  );
}
function validHero(h: TowerHero, index: number, content: ContentBundle, run: TowerRunState) {
  const base = run.startLevel === 'ascending' ? ascentLevel(run.floor) : run.startLevel;
  const level = run.boons.reduce((n, id) => n + (id === 'wisdom' ? 1 : id === 'crown' ? 2 : 0), base);
  if (h?.draft?.level !== Math.min(level, MAX_CHARACTER_LEVEL)) return false;
  // Compilation validates the draft and installs only this build's item definitions.
  const { template, content: local } = compileDraftToUnit(h.draft, content);
  const caps = new Map<string, number>();
  for (const defId of template.inventory ?? []) {
    const max = local.items[defId]?.charges?.max;
    if (max !== undefined) caps.set(relicId(defId), max);
  }
  if (!h.charges || typeof h.charges !== 'object' || Array.isArray(h.charges)) return false;
  const charges: TowerHero['charges'] = {};
  for (const [key, current] of Object.entries(h.charges)) {
    const id = relicId(key);
    const max = caps.get(id);
    if (!natural(current) || max === undefined || current > max || Object.hasOwn(charges, id)) return false;
    charges[id] = current;
  }
  h.charges = charges;
  const stress = h.wishStress;
  const cooldown = h.divineInterventionCooldown;
  return (
    h?.slotId === `spire_${index}` &&
    natural(h.hp) &&
    h.hp > 0 &&
    natural(h.maxHp) &&
    h.hp <= h.maxHp &&
    h.maxHp === template.hp.max + run.boons.filter((id) => id === 'heart').length * 8 &&
    (h.wishLost === undefined || typeof h.wishLost === 'boolean') &&
    (stress === undefined ||
      (typeof stress?.backlash === 'boolean' && natural(stress.strengthDays) && stress.strengthDays <= 8)) &&
    (cooldown === undefined || (natural(cooldown) && cooldown <= 8)) &&
    natural(h.hitDiceSpent) &&
    h.hitDiceSpent <= h.draft.level &&
    !!h.usage &&
    typeof h.usage === 'object' &&
    !Array.isArray(h.usage) &&
    Object.values(h.usage).every(natural) &&
    !!h.resources &&
    typeof h.resources === 'object' &&
    !Array.isArray(h.resources) &&
    restoreResources(h, template.resources ?? {}) &&
    restorePortent(h, run)
  );
}
function validSummary(run: TowerRunState | TowerRecord) {
  return (
    typeof run?.runId === 'string' &&
    !!run.runId &&
    typeof run.seed === 'string' &&
    !!run.seed.trim() &&
    run.seed.length <= 128 &&
    TOWER_DIFFICULTIES.includes(run.difficulty) &&
    natural(run.score) &&
    natural(run.turns) &&
    natural(run.floor) &&
    run.floor > 0 &&
    Array.isArray(run.party) &&
    run.party.length > 0 &&
    run.party.length <= 4 &&
    Array.isArray(run.boons) &&
    run.boons.every((id) => typeof id === 'string' && Object.hasOwn(TOWER_BOONS, id))
  );
}
function validRecord(r: TowerRecord) {
  return (
    validSummary(r) &&
    r.party.every((name) => typeof name === 'string') &&
    typeof r.date === 'string' &&
    Number.isFinite(Date.parse(r.date)) &&
    ['fallen', 'retired', 'summit'].includes(r.outcome)
  );
}
function validActive(run: TowerRunState, content: ContentBundle) {
  const level = run.startLevel;
  return (
    validSummary(run) &&
    (level === 'ascending' || (natural(level) && level >= 3 && level <= MAX_CHARACTER_LEVEL)) &&
    ['ready', 'boon', 'shrine', 'summit'].includes(run.phase) &&
    (run.phase !== 'summit' || run.floor === 7) &&
    run.party.every((hero, i) => validHero(hero, i, content, run))
  );
}

/** A single write commits both changes, so a failed record write cannot delete a run. */
export function updateTowerArchive(archive: TowerArchive, run: TowerRunState, now = new Date()): TowerArchive {
  if (run.phase !== 'fallen' && run.phase !== 'retired' && run.phase !== 'summit') return { ...archive, active: run };
  const record: TowerRecord = {
    runId: run.runId,
    seed: run.seed,
    difficulty: run.difficulty,
    floor: run.floor,
    party: run.party.map((h) => h.draft.name),
    boons: [...run.boons],
    score: run.score,
    turns: run.turns,
    date: now.toISOString(),
    outcome: run.phase,
  };
  const records = [record, ...archive.records.filter((r) => r.runId !== run.runId)]
    .sort((a, b) => b.score - a.score || b.floor - a.floor || a.turns - b.turns)
    .slice(0, 20);
  return { active: run.phase === 'summit' ? run : null, records };
}

export function loadTowerArchive(content: ContentBundle, store?: StorageLike): TowerArchive {
  const empty: TowerArchive = { active: null, records: [] };
  try {
    const raw = (store ?? globalThis.localStorage).getItem(TOWER_STORAGE_KEY);
    if (!raw) return empty;
    const data = JSON.parse(raw);
    if (data?.version !== 1) return empty;
    if (Array.isArray(data.records)) empty.records = data.records.filter(validRecord).slice(0, 20);
    if (data.active && validActive(data.active, content)) empty.active = data.active;
  } catch {
    /* Treat corrupt saves and blocked browser storage as empty. */
  }
  return empty;
}
export function saveTowerArchive(archive: TowerArchive, store?: StorageLike): boolean {
  try {
    (store ?? globalThis.localStorage).setItem(TOWER_STORAGE_KEY, JSON.stringify({ version: 1, ...archive }));
    return true;
  } catch {
    return false;
  }
}
