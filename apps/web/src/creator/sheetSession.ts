import { buildCreatureTemplate, type CharacterDraft, type computeCharacterPreview } from '@luprodo/game';
import { type ContentBundle, parseDice } from '@luprodo/rules';

export type SheetPreview = ReturnType<typeof computeCharacterPreview>;
export interface Pool {
  id: string;
  max: number;
  short: number;
  circle?: number;
}
export interface SheetLimits {
  maxHp: number;
  level: number;
  hitDie: number;
  con: number;
  pools: Pool[];
  sorcerousRestoration: boolean;
  resourceful: boolean;
  pact: boolean;
}
export function sheetLimits(content: ContentBundle, draft: CharacterDraft, preview: SheetPreview): SheetLimits {
  const cls = content.classes[draft.classId];
  const pact = cls?.spellcasting?.progression === 'pact';
  const pools: Pool[] = preview.spellSlots.flatMap((max, i) =>
    max > 0 ? [{ id: `slot${i + 1}`, circle: i + 1, max, short: pact ? max : 0 }] : [],
  );
  const has = (id: string) => preview.features.includes(id);
  const template = buildCreatureTemplate(draft, content);
  for (const [id, pool] of Object.entries(template.resources ?? {})) {
    if (id === 'spellSlot' || id === 'heroicInspiration' || !pool?.max) continue;
    const def = content.resources[id];
    const full =
      def?.recharge === 'shortRest' ||
      (id === 'bardicInspiration' && has('fontOfInspiration')) ||
      (id === 'wardingFlare' && has('improvedWardingFlare'));
    pools.push({ id, max: pool.max, short: full ? pool.max : (def?.shortRestRestore ?? 0) });
  }
  return {
    maxHp: preview.maxHp,
    level: draft.level,
    hitDie: cls?.hitDie ?? 8,
    con: preview.mods.con,
    pools,
    sorcerousRestoration: has('sorcerousRestoration'),
    resourceful: Boolean(template.resources?.heroicInspiration?.max),
    pact,
  };
}

export const CONDITIONS = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const;
export const exhaustionPenalty = (level: number) => -2 * bounded(level, 6);
export interface SheetSession {
  conditions: (typeof CONDITIONS)[number][];
  inspiration: boolean;
  exhaustion: number;
  maxHp: number;
  currentHp: number;
  tempHp: number;
  successes: number;
  failures: number;
  concentrating: boolean;
  concentration: string;
  concentrationChecks: number[];
  spent: Record<string, number[]>;
  hitDiceSpent: number;
  restoredSorcery: boolean;
  gold: number;
  notes: string;
  inventory: string;
}
const bounded = (n: unknown, max = 999999, fallback = 0) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(max, Math.trunc(n))) : fallback;
const text = (v: unknown, limit = 20000) => (typeof v === 'string' ? v.slice(0, limit) : '');
export function sessionFor(limits: SheetLimits, raw?: unknown): SheetSession {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SheetSession>;
  const oldMax = bounded(s.maxHp, 99999, limits.maxHp);
  const hp = bounded(s.currentHp, oldMax, oldMax);
  const concentrating = hp > 0 && s.concentrating === true;
  // Preserve spent charges on level-up, even when the Warlock's entire pool changes circle.
  const spent: SheetSession['spent'] = {};
  for (const { id, max, circle } of limits.pools) {
    const used =
      s.spent?.[id] ??
      (limits.pact && circle ? Object.entries(s.spent ?? {}).find(([key]) => /^slot[1-5]$/.test(key))?.[1] : undefined);
    spent[id] = Array.isArray(used) ? [...new Set(used.filter((i) => Number.isInteger(i) && i >= 0 && i < max))] : [];
  }
  return {
    conditions: CONDITIONS.filter((id) => Array.isArray(s.conditions) && s.conditions.includes(id)),
    inspiration: typeof s.inspiration === 'boolean' ? s.inspiration : limits.resourceful,
    exhaustion: bounded(s.exhaustion, 6),
    maxHp: limits.maxHp,
    currentHp: hp === 0 ? 0 : Math.max(1, limits.maxHp - (oldMax - hp)),
    tempHp: bounded(s.tempHp),
    successes: bounded(s.successes, 3),
    failures: bounded(s.failures, 3),
    concentrating,
    concentration: concentrating ? text(s.concentration, 120) : '',
    concentrationChecks:
      concentrating && Array.isArray(s.concentrationChecks)
        ? s.concentrationChecks.filter((dc) => Number.isInteger(dc) && dc >= 10 && dc <= 30)
        : [],
    spent,
    hitDiceSpent: bounded(s.hitDiceSpent, limits.level),
    restoredSorcery: s.restoredSorcery === true,
    gold: bounded(s.gold, 999999999),
    notes: text(s.notes),
    inventory: text(s.inventory),
  };
}
const lostFocus = { concentrating: false, concentration: '', concentrationChecks: [] };
export function resolveConcentration(s: SheetSession, total?: number): SheetSession {
  const dc = s.concentrationChecks[0];
  if (dc === undefined) return s;
  if (total !== undefined && total < dc) return { ...s, ...lostFocus };
  return { ...s, concentrationChecks: s.concentrationChecks.slice(1) };
}
export function adjustHp(s: SheetSession, delta: number): SheetSession {
  if (delta >= 0) return heal(s, delta);
  const currentHp = Math.max(0, s.currentHp - bounded(-delta));
  return { ...s, currentHp, ...(currentHp === 0 ? lostFocus : {}) };
}
export function damage(s: SheetSession, n: number): SheetSession {
  const loss = bounded(n);
  const absorbed = Math.min(s.tempHp, loss);
  const currentHp = Math.max(0, s.currentHp - loss + absorbed);
  return {
    ...s,
    tempHp: s.tempHp - absorbed,
    currentHp,
    // A hit absorbed by temporary HP still counts. Never combine separate sources of damage.
    concentrationChecks:
      s.concentrating && loss > 0
        ? [...s.concentrationChecks, Math.min(30, Math.max(10, Math.floor(loss / 2)))]
        : s.concentrationChecks,
    ...(currentHp === 0 ? lostFocus : {}),
  };
}
export function heal(s: SheetSession, n: number): SheetSession {
  const currentHp = Math.min(s.maxHp, s.currentHp + bounded(n));
  return { ...s, currentHp, ...(s.currentHp === 0 && currentHp > 0 ? { successes: 0, failures: 0 } : {}) };
}
export function toggleCharge(s: SheetSession, pool: Pool, index: number): SheetSession {
  if (!Number.isInteger(index) || index < 0 || index >= pool.max) return s;
  const used = s.spent[pool.id] ?? [];
  return {
    ...s,
    spent: { ...s.spent, [pool.id]: used.includes(index) ? used.filter((i) => i !== index) : [...used, index] },
  };
}
export function shortRest(s: SheetSession, limits: SheetLimits): SheetSession {
  const spent = { ...s.spent };
  let restoredSorcery = s.restoredSorcery;
  for (const pool of limits.pools) {
    const used = spent[pool.id] ?? [];
    const restore = pool.id === 'sorceryPoints' && limits.sorcerousRestoration && !restoredSorcery && used.length > 0;
    spent[pool.id] = used.slice(restore ? Math.floor(limits.level / 2) : pool.short);
    if (restore) restoredSorcery = true;
  }
  return { ...s, spent, restoredSorcery };
}
export function longRest(s: SheetSession, limits: SheetLimits): SheetSession {
  return {
    ...sessionFor(limits),
    gold: s.gold,
    notes: s.notes,
    inventory: s.inventory,
    conditions: s.conditions,
    inspiration: limits.resourceful || s.inspiration,
    exhaustion: Math.max(0, s.exhaustion - 1),
  };
}

const sessionKey = (id: string) => `luprodo.sheet.v1.${id}`;
const volatile = new Map<string, unknown>();
export function readSession(id: string): unknown {
  if (volatile.has(id)) return volatile.get(id);
  try {
    return JSON.parse(window.localStorage.getItem(sessionKey(id)) ?? 'null');
  } catch {
    return null;
  }
}
export function writeSession(id: string, s: SheetSession): boolean {
  try {
    window.localStorage.setItem(sessionKey(id), JSON.stringify(s));
    volatile.delete(id);
    return true;
  } catch {
    volatile.set(id, s);
    return false;
  }
}
export function forgetSession(id: string) {
  volatile.delete(id);
  try {
    window.localStorage.removeItem(sessionKey(id));
  } catch {
    /* Storage is disabled. */
  }
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage';
const die = (sides: number) => Math.floor(Math.random() * sides) + 1;
export function rollD20(mod: number, mode: RollMode = 'normal', roll = die) {
  const first = roll(20);
  const dice = mode === 'normal' ? [first] : [first, roll(20)];
  const natural = mode === 'advantage' ? Math.max(...dice) : Math.min(...dice);
  return { dice, natural, total: natural + mod, critical: natural === 20, fumble: natural === 1 };
}
export function rollDamage(expr: string, mod: number, critical = false, roll = die) {
  const dice: number[] = [];
  const groups: string[] = [];
  for (const term of parseDice(expr)) {
    const count = term.count * (critical ? 2 : 1);
    if (count) groups.push(`${count}d${term.sides}`);
    for (let i = 0; i < Math.abs(count); i++) dice.push(Math.sign(count) * roll(term.sides));
    mod += term.bonus;
  }
  return {
    dice,
    formula: groups.join('+'),
    mod,
    total: Math.max(
      0,
      dice.reduce((a, b) => a + b, mod),
    ),
  };
}
// Bound user input before rolling, including the total number of dice in a multi-term expression.
export function rollCustom(input: string, roll = die) {
  const expr = input.trim().toLowerCase();
  if (expr.length > 48 || !/^\d{0,3}d\d{1,4}(?:\s*[+-]\s*(?:\d{0,3}d\d{1,4}|\d{1,5}))*$/.test(expr)) return null;
  try {
    const terms = parseDice(expr);
    if (terms.some((t) => t.sides < 2 || t.sides > 1000) || terms.reduce((n, t) => n + Math.abs(t.count), 0) > 100)
      return null;
    const dice = terms.flatMap((t) =>
      Array.from({ length: Math.abs(t.count) }, () => Math.sign(t.count) * roll(t.sides)),
    );
    return { expr, dice, total: dice.reduce((a, b) => a + b, terms[0]?.bonus ?? 0) };
  } catch {
    return null;
  }
}
export function spendHitDie(s: SheetSession, limits: SheetLimits, roll = die) {
  if (s.hitDiceSpent >= limits.level || s.currentHp === s.maxHp) return s;
  return { ...heal(s, roll(limits.hitDie) + limits.con), hitDiceSpent: s.hitDiceSpent + 1 };
}
