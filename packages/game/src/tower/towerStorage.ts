import { type ContentBundle, MAX_CHARACTER_LEVEL } from '@luprodo/rules';
import { validateCharacterDraft } from '../creator/builder';
import type { StorageLike } from '../creator/storage';
import { TOWER_BOONS, type TowerBoonId } from './towerBoons';
import { TOWER_DIFFICULTIES, type TowerDifficulty, type TowerHero, type TowerRunState } from './towerRun';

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
const values = (a: number[] | undefined) => a === undefined || (Array.isArray(a) && a.every(natural));
function validHero(h: TowerHero, index: number, content: ContentBundle) {
  return (
    h?.slotId === `spire_${index}` &&
    natural(h.hp) &&
    h.hp > 0 &&
    natural(h.maxHp) &&
    h.hp <= h.maxHp &&
    validateCharacterDraft(h.draft, content).ok &&
    h.draft.level >= 3 &&
    h.draft.level <= MAX_CHARACTER_LEVEL &&
    natural(h.hitDiceSpent) &&
    h.hitDiceSpent <= h.draft.level &&
    Object.values(h.usage).every(natural) &&
    Object.values(h.charges).every(natural) &&
    Object.values(h.resources).every(
      (pool) =>
        natural(pool.current) &&
        natural(pool.max) &&
        values(pool.byLevel) &&
        values(pool.byLevelMax) &&
        values(pool.createdSlots),
    )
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
    run.party.every((hero, i) => validHero(hero, i, content))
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
