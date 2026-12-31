import {
  type CharacterDraft,
  computeCharacterPreview,
  healingFormula,
  levelOptions,
  type MagicItem,
  relicKey,
  selectedRelics,
  validateCharacterDraft,
} from '@luprodo/game';
import { type ContentBundle, concentrationDc, parseDice } from '@luprodo/rules';

export type SheetPreview = ReturnType<typeof computeCharacterPreview>;
export interface Pool {
  id: string;
  max: number;
  short: number;
  circle?: number;
  relic?: MagicItem;
}
export interface SheetLimits {
  maxHp: number;
  level: number;
  hitDie: number;
  con: number;
  pools: Pool[];
  spellMastery?: CharacterDraft['spellMastery'];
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
  for (const id of draft.signatureSpells ?? []) pools.push({ id: `signature:${id}`, max: 1, short: 1 });
  const has = (id: string) => preview.features.includes(id);
  for (const relic of selectedRelics(draft.magicItems)) {
    if (relic.charges) pools.push({ id: relicKey(relic.id), max: relic.charges, short: 0, relic });
  }
  for (const [id, max] of Object.entries(preview.resourceMax)) {
    if (id === 'heroicInspiration' || !max) continue;
    const def = content.resources[id];
    const full =
      def?.recharge === 'shortRest' ||
      (id === 'bardicInspiration' && has('fontOfInspiration')) ||
      (id === 'wardingFlare' && has('improvedWardingFlare'));
    pools.push({ id, max, short: full ? max : (def?.shortRestRestore ?? 0) });
  }
  return {
    maxHp: preview.maxHp,
    level: draft.level,
    hitDie: cls?.hitDie ?? 8,
    con: preview.mods.con,
    pools,
    spellMastery: preview.spellMastery,
    sorcerousRestoration: has('sorcerousRestoration'),
    resourceful: Boolean(preview.resourceMax.heroicInspiration),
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
  silver?: number;
  copper?: number;
  preparing?: boolean;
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
  const conditions = CONDITIONS.filter((id) => Array.isArray(s.conditions) && s.conditions.includes(id));
  const concentrating =
    hp > 0 &&
    s.concentrating === true &&
    !conditions.some((id) => ['incapacitated', 'stunned', 'unconscious', 'petrified', 'paralyzed'].includes(id));
  // Preserve spent charges on level-up, even when the Warlock's entire pool changes circle.
  const spent: SheetSession['spent'] = {};
  for (const { id, max, circle } of limits.pools) {
    const used =
      s.spent?.[id] ??
      (limits.pact && circle ? Object.entries(s.spent ?? {}).find(([key]) => /^slot[1-5]$/.test(key))?.[1] : undefined);
    spent[id] = Array.isArray(used) ? [...new Set(used.filter((i) => Number.isInteger(i) && i >= 0 && i < max))] : [];
  }
  return {
    conditions,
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
    silver: bounded(s.silver, 999999999),
    copper: bounded(s.copper, 999999999),
    ...(s.preparing === true ? { preparing: true } : {}),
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
      s.concentrating && loss > 0 ? [...s.concentrationChecks, concentrationDc(loss)] : s.concentrationChecks,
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
export function spendRelicCharge(s: SheetSession, pool: Pool, limits: SheetLimits, roll = die): SheetSession {
  const item = pool.relic;
  const index = Array.from({ length: pool.max }, (_, i) => i).find((i) => !s.spent[pool.id]?.includes(i));
  if (!item || index === undefined) return s;
  const next = toggleCharge(s, pool, index);
  if (item.healing) return heal(next, rollDamage(healingFormula(item.healing), 0, false, roll).total);
  if (item.id === 'pearlOfPower') {
    const slot = limits.pools.findLast((p) => p.circle && p.circle <= 3 && s.spent[p.id]?.length);
    return slot ? toggleCharge(next, slot, s.spent[slot.id]?.at(-1) ?? -1) : s;
  }
  return next;
}

/** Wizard books are distinct from daily lists. Always-prepared spells never use a pick. */
export function dailyPreparation(content: ContentBundle, draft: CharacterDraft) {
  const cls = content.classes[draft.classId];
  if (!cls) return;
  const opts = levelOptions(content, cls, draft.level, draft);
  if (opts.preparedSpellLimit)
    return {
      field: 'preparedSpells' as const,
      options: opts.preparationOptions,
      selected: opts.preparedSpells,
      limit: opts.preparedSpellLimit,
    };
  if (!['cleric', 'druid', 'paladin', 'ranger'].includes(cls.id) || !opts.spellLimit) return;
  const options = opts.spells.filter((id) => !opts.alwaysPreparedSpells.includes(id));
  return {
    field: 'spells' as const,
    options,
    selected: draft.spells.filter((id) => options.includes(id)),
    limit: opts.spellLimit,
  };
}
export function prepareAfterRest(content: ContentBundle, draft: CharacterDraft, s: SheetSession, ids: string[]) {
  if (!s.preparing) return;
  const prep = dailyPreparation(content, draft);
  if (!prep || ids.length > prep.limit || ids.some((id) => !prep.options.includes(id))) return;
  const next = { ...draft, [prep.field]: [...ids] };
  return validateCharacterDraft(next, content).ok ? next : undefined;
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
export function longRest(s: SheetSession, limits: SheetLimits, prepare = false): SheetSession {
  const rested = sessionFor(limits);
  for (const { id, relic } of limits.pools) {
    if (relic?.consumable || relic?.id === 'ringOfSpellStoring') rested.spent[id] = [...(s.spent[id] ?? [])];
  }
  return {
    ...rested,
    ...(prepare ? { preparing: true } : {}),
    gold: s.gold,
    silver: s.silver ?? 0,
    copper: s.copper ?? 0,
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
/** A dirty hero always owns a private session, even before its first sheet edit. */
export interface DraftSheet {
  value: SheetSession | null;
  update(session: SheetSession): void;
}

export function editSheet(id: string, limits: SheetLimits, value: SheetSession, draft: DraftSheet | null) {
  const session = sessionFor(limits, value);
  if (draft) draft.update(session);
  return { session, stored: !draft && writeSession(id, session) };
}

/** Never normalize the saved hero's wounds and resources against an uncommitted build. */
export function commitHeroSheet(
  content: ContentBundle,
  hero: CharacterDraft,
  preview: SheetSession | null,
  durable: boolean,
) {
  if (!durable) return false;
  const raw = preview ?? readSession(hero.id);
  if (!raw) return true;
  const limits = sheetLimits(content, hero, computeCharacterPreview(hero, content));
  return writeSession(hero.id, sessionFor(limits, raw));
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
export function sheetTest(base: number, exhaustion: number, mode: RollMode, roll = die) {
  const mod = base + exhaustionPenalty(exhaustion);
  const result = rollD20(mod, mode, roll);
  const notation = mode === 'normal' ? 'd20' : mode === 'advantage' ? '2d20↑' : '2d20↓';
  const modifier = mod === 0 ? '' : ` ${mod < 0 ? '−' : '+'} ${Math.abs(mod)}`;
  return { ...result, formula: `${notation} [${result.dice.join(', ')}]${modifier} = ${result.total}` };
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
