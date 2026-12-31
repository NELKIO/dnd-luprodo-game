/**
 * ModifierIndex: какие модификаторы сейчас действуют на существо (документ 11 §2, §7).
 *
 * Источники (в этом порядке): статусы → `StatusDef.modifiers` (+ подразумеваемые состояния `implies`),
 * фичи → `FeatureDef.modifiers`, классы/подклассы → `Grant { modifier }` до текущего уровня,
 * надетые предметы → `ItemDef.modifiers`. Фильтр `when` — через `evaluateCondition`.
 *
 * Один и тот же статус не складывается сам с собой (2024: одинаковые эффекты не суммируются) —
 * действует один экземпляр (с наибольшим `level`), кроме `stacking.policy = 'stackInstances'`.
 *
 * Роли `when`: `self` — владелец, плюс `opts.roles`; у модификаторов статуса роль `source` — тот, кто наложил
 * экземпляр (A4: Vex и Help «только для наложившего», Frightened «видит источник»), она перекрывает `opts.roles.source`.
 */

import { absentFromMap, suppressed } from '../combat/antimagic';
import { auraMatchesRecipient, collectActiveAuras } from '../combat/auras';
import { beastFormActions, resolveBeastForm } from '../combat/forms';
import { touchesHazard } from '../combat/hazards';
import { isTimeStoppedForOther } from '../combat/timeStop';
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { ABILITIES, abilityMod, toMeters } from '../math/abilities';
import { evaluateValue, hasDice } from '../math/values';
import { equippedItems, featuresOf, templateOf } from '../queries/creature';
import type { ClassLevel, ContentBundle, Modifier, StatusDef } from '../types/content';
import type { DamageType, EntityId, LocKey, Subject } from '../types/core';
import type { Creature, GameState, StatusInstance } from '../types/state';

export interface ModifierSource {
  kind: 'status' | 'feature' | 'class' | 'item' | 'hazard';
  /** statusId / featureId / classId или subclassId / defId предмета. */
  id: string;
  /** Экземпляр статуса (для подразумеваемых состояний — экземпляр, который их подразумевает). */
  instanceId?: string;
  /** Экземпляр предмета (`GameState.items`). */
  itemId?: string;
  /** Кто наложил статус или проецирует ауру. */
  entity?: EntityId;
  /** Идентификатор ауры (если модификатор спроецирован аурой). */
  auraId?: string;
}

export interface ActiveModifier {
  mod: Modifier;
  /** На ком действует. */
  owner: EntityId;
  source: ModifierSource;
  /** Имя источника — подпись в `RollBreakdown.mods`. */
  label: LocKey;
  /** Уровень статуса-источника (для `perLevel`). */
  level?: number;
}

export interface CollectOptions {
  /** Дополнительные роли для `when` (`self` = владелец всегда). */
  roles?: Partial<Record<Subject, EntityId>>;
  event?: EvalEvent;
  /**
   * Только модификаторы без `when`, условия не вычисляются. Для предикатов (`hasTag`, `canSee`, `canReact`):
   * иначе `when`, который сам спрашивает тот же предикат о том же существе, зациклится.
   */
  unconditionalOnly?: boolean;
  /** Пропустить проекцию аур (защита от рекурсии при проверке источника ауры). */
  skipAuras?: boolean;
}

/** Синхронный счётчик глубины сбора аур — предотвращает бесконечную рекурсию. */
let auraDepth = 0;

/** Проверка тега напрямую на существе (шаблон + безусловные модификаторы без аур). */
export function hasDirectTag(state: GameState, c: Creature, content: ContentBundle, tag: string): boolean {
  if (templateOf(c, content)?.tags?.includes(tag)) return true;
  return collectModifiers(state, c.id, content, { unconditionalOnly: true, skipAuras: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes(tag),
  );
}

export function hasDazedActionCap(state: GameState, c: Creature, content: ContentBundle): boolean {
  return collectModifiers(state, c.id, content, { unconditionalOnly: true }).some(
    ({ mod }) => mod.m === 'tag' && mod.tags.includes('dazedActionCap'),
  );
}

/** Существо изгнано на другой план (Banishment). */
export function isBanished(state: GameState, c: Creature, content: ContentBundle): boolean {
  return absentFromMap(state, c) || hasDirectTag(state, c, content, 'banished');
}

/** Существо заключено в неуязвимую сферу (Otiluke's Resilient Sphere). */
export function isEnclosedSphere(state: GameState, c: Creature, content: ContentBundle): boolean {
  return (
    c.statuses.some((s) => s.statusId === 'resilientSphere' && !suppressed(state, c, s, content)) ||
    hasDirectTag(state, c, content, 'enclosedSphere')
  );
}

/** На существо действует Freedom of Movement. */
export function hasFreedomOfMovement(state: GameState, c: Creature, content: ContentBundle): boolean {
  return (
    c.statuses.some((s) => s.statusId === 'freedomOfMovement' && !suppressed(state, c, s, content)) ||
    hasDirectTag(state, c, content, 'freedomOfMovement')
  );
}

function pickInstance(instances: StatusInstance[]): StatusInstance | undefined {
  let best: StatusInstance | undefined;
  for (const inst of instances) {
    if (!best || (inst.level ?? 0) > (best.level ?? 0)) best = inst;
  }
  return best;
}

function fromStatuses(state: GameState, c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  const byStatus = new Map<string, StatusInstance[]>();
  for (const inst of c.statuses) {
    if (suppressed(state, c, inst, content)) continue;
    const list = byStatus.get(inst.statusId);
    if (list) list.push(inst);
    else byStatus.set(inst.statusId, [inst]);
  }
  const seen = new Set<string>(byStatus.keys());

  const push = (def: StatusDef, inst: StatusInstance, id: string) => {
    const modifiers = [...(def.modifiers ?? [])];
    if (id === 'superiorHuntersDefense' && typeof inst.params?.type === 'string')
      modifiers.push({ m: 'resistance', level: 'resist', types: [inst.params.type as DamageType] });
    if (inst.params?.relentless)
      for (const [i, mod] of modifiers.entries()) {
        if (mod.m === 'damageBonus') modifiers[i] = { ...mod, value: { dice: '1d8' } };
        if (mod.m === 'rollBonus') modifiers[i] = { ...mod, value: { mul: [{ dice: '1d8' }, -1] } };
      }
    if (id === 'hex') {
      const ability = ABILITIES.find((a) => a === inst.params?.ability);
      if (ability) modifiers.push({ m: 'rollMode', on: { roll: 'check', ability }, mode: 'disadvantage' });
      if (ability && state.entities[inst.sourceId]?.features.includes('eldritchHex'))
        modifiers.push({ m: 'rollMode', on: { roll: 'save', ability }, mode: 'disadvantage' });
    }
    if (['starArcher', 'starChalice', 'starDragon'].includes(id) && c.features.includes('fullOfStars'))
      modifiers.push({ m: 'resistance', types: ['bludgeoning', 'piercing', 'slashing'], level: 'resist' });
    if (id === 'wildShape') {
      const formName = typeof inst.params?.form === 'string' ? inst.params.form : 'wolf';
      const form = resolveBeastForm({ ...inst.params, form: formName });
      for (let i = modifiers.length - 1; i >= 0; i--) {
        const m = modifiers[i]?.m;
        if (m === 'speed' || m === 'ac') modifiers.splice(i, 1);
      }
      const actions =
        formName === 'polarBear' || formName === 'giantConstrictor'
          ? beastFormActions(inst.params, content)
          : [formName === 'direWolf' ? 'direBite' : 'beastBite'];
      const granted = [...actions, ...(content.actions.revertWildShape ? ['revertWildShape'] : [])];
      modifiers.push(
        { m: 'grant', actions: granted },
        { m: 'ability', ability: 'str', set: form.str },
        { m: 'ability', ability: 'dex', set: form.dex },
        { m: 'ability', ability: 'con', set: form.con },
      );
      const moonAc = featuresOf(c, content).includes('circleForms')
        ? Math.max(form.ac, 13 + abilityMod(c.abilities.wis))
        : form.ac;
      modifiers.push({ m: 'ac', formula: { base: moonAc, abilities: [] } });
    }
    if (id === 'polymorph') {
      const form = resolveBeastForm(inst.params);
      const actions = beastFormActions(inst.params, content);
      const granted = [
        ...actions,
        ...(inst.sourceId === c.id && content.actions.revertPolymorph ? ['revertPolymorph'] : []),
      ];
      modifiers.push(
        { m: 'tag', tags: ['polymorphed'] },
        { m: 'block', what: 'spellcasting' },
        { m: 'ability', ability: 'str', set: form.str },
        { m: 'ability', ability: 'dex', set: form.dex },
        { m: 'ability', ability: 'con', set: form.con },
        { m: 'ability', ability: 'int', set: form.int },
        { m: 'ability', ability: 'wis', set: form.wis },
        { m: 'ability', ability: 'cha', set: form.cha },
        { m: 'ac', formula: { base: form.ac, abilities: [] } },
      );
      if (granted.length > 0) modifiers.push({ m: 'grant', actions: granted });
    }
    for (const mod of modifiers) {
      out.push({
        mod,
        owner: c.id,
        source: { kind: 'status', id, instanceId: inst.id, entity: inst.sourceId },
        label: def.name,
        ...(inst.level !== undefined ? { level: inst.level } : {}),
      });
    }
  };

  const pushImplied = (def: StatusDef, inst: StatusInstance) => {
    for (const name of def.implies ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      const implied = content.statuses[name];
      if (!implied) continue;
      push(implied, inst, name);
      pushImplied(implied, inst);
    }
  };

  for (const [statusId, instances] of byStatus) {
    const def = content.statuses[statusId];
    if (!def) continue;
    const active = def.stacking?.policy === 'stackInstances' ? instances : [pickInstance(instances)];
    for (const inst of active) if (inst) push(def, inst, statusId);
    const rep = pickInstance(instances);
    if (rep) pushImplied(def, rep);
  }
}

function fromFeatures(c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  const features = new Set(featuresOf(c, content));
  for (const cl of c.classes)
    if (cl.level === 20) {
      if (cl.classId === 'barbarian') features.add('primalChampion');
      if (cl.classId === 'monk') features.add('bodyAndMind');
    }
  for (const featureId of features) {
    const def = content.features[featureId];
    const mods = (def?.modifiers ?? []).filter((m) => featureId !== 'indomitableMight' || m.m !== 'minRoll');
    // These are permanent bonuses; templates keep base scores. Never stack with authored equivalents.
    const attributes =
      featureId === 'primalChampion'
        ? (['str', 'con'] as const)
        : featureId === 'bodyAndMind'
          ? (['dex', 'wis'] as const)
          : [];
    for (const ability of attributes)
      if (!mods.some((m) => m.m === 'ability' && m.ability === ability))
        mods.push({ m: 'ability', ability, add: 4, max: 25 });
    if (featureId === 'boonOfFortitude' && !mods.some((m) => m.m === 'hpMax')) mods.push({ m: 'hpMax', add: 40 });
    if (featureId === 'boonOfSpeed' && !mods.some((m) => m.m === 'speed')) mods.push({ m: 'speed', add: { m: 9 } });
    if (featureId === 'boonOfTruesight') mods.push({ m: 'sense', sense: 'truesight', range: { m: 18 } });
    if (featureId === 'boonOfEnergyResistance' && c.energyResistances)
      mods.push({ m: 'resistance', level: 'resist', types: c.energyResistances });
    for (const mod of mods) {
      // A chosen Resilient save replaces the pack's default, not a second proficiency.
      if (
        featureId === 'resilient' &&
        mod.m === 'proficiency' &&
        (c.resilientAbility ?? templateOf(c, content)?.resilientAbility)
      )
        continue;
      out.push({ mod, owner: c.id, source: { kind: 'feature', id: featureId }, label: def?.name ?? String(featureId) });
    }
  }
}

function fromLevels(
  c: Creature,
  id: string,
  label: LocKey,
  levels: ClassLevel[],
  upTo: number,
  out: ActiveModifier[],
): void {
  for (const lvl of levels) {
    if (lvl.level > upTo) continue;
    for (const grant of lvl.grants ?? []) {
      if ('modifier' in grant) out.push({ mod: grant.modifier, owner: c.id, source: { kind: 'class', id }, label });
    }
  }
}

function fromClasses(c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  for (const cl of c.classes) {
    const def = content.classes[cl.classId];
    if (def) fromLevels(c, def.id, def.name, def.levels, cl.level, out);
    const sub = cl.subclassId !== undefined ? content.subclasses[cl.subclassId] : undefined;
    if (sub) fromLevels(c, sub.id, sub.name, sub.levels, cl.level, out);
  }
}

function fromEquipment(state: GameState, c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  for (const { itemId, def } of equippedItems(state, c, content)) {
    for (const mod of def.modifiers ?? []) {
      out.push({ mod, owner: c.id, source: { kind: 'item', id: def.id, itemId }, label: def.name });
    }
  }
}

function fromHazards(state: GameState, c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  if (c.fled || c.life.state === 'dead' || !state.hazards.length) return;
  if (
    absentFromMap(state, c) ||
    c.statuses.some((s) => s.statusId === 'resilientSphere' && !suppressed(state, c, s, content))
  )
    return;
  for (const h of state.hazards) {
    const def = content.hazards[h.hazard];
    if (!def?.modifiers?.length) continue;
    if (!touchesHazard(c, c.pos, h, content, state)) continue;
    for (const mod of def.modifiers) {
      out.push({
        mod,
        owner: c.id,
        source: {
          kind: 'hazard',
          id: h.hazard,
          instanceId: h.id,
          ...(h.ownerId !== undefined ? { entity: h.ownerId } : {}),
        },
        label: def.name,
      });
    }
  }
}

function auraPotency(
  state: GameState,
  recipient: EntityId,
  sourceId: EntityId,
  modifiers: readonly Modifier[],
  content: ContentBundle,
): number {
  let score = 0;
  const roles = { self: recipient, target: recipient, source: sourceId, caster: sourceId };
  const safeVal = (v: Parameters<typeof evaluateValue>[0]): number => {
    try {
      return hasDice(v) ? evaluateValue(v, { state, content, roles }) : evaluateValue(v, { state, content, roles });
    } catch {
      return 0;
    }
  };
  for (const m of modifiers) {
    if (m.m === 'rollBonus' || m.m === 'damageBonus') score += safeVal(m.value);
    else if (m.m === 'ac' && m.add !== undefined) score += safeVal(m.add);
    else if (m.m === 'hpMax') score += safeVal(m.add);
    else if (m.m === 'speed' && m.add) score += toMeters(m.add);
  }
  return score;
}

function fromAuras(
  state: GameState,
  c: Creature,
  content: ContentBundle,
  out: ActiveModifier[],
  opts: CollectOptions,
): void {
  if (c.fled || c.life.state === 'dead') return;
  auraDepth += 1;
  try {
    const byKey = new Map<
      string,
      {
        entry: ReturnType<typeof collectActiveAuras>[number];
        modifiers: Modifier[];
      }[]
    >();
    const sources = Object.values(state.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const src of sources) {
      if (isTimeStoppedForOther(state, src.id)) continue;
      for (const entry of collectActiveAuras(state, src, content)) {
        const mods = entry.aura.modifiers;
        if (!mods?.length) continue;
        if (opts.unconditionalOnly && entry.aura.when !== undefined) continue;
        if (!auraMatchesRecipient(state, src, c, entry.aura, content, { skipWhen: opts.unconditionalOnly === true }))
          continue;
        const list = byKey.get(entry.key);
        if (list) list.push({ entry, modifiers: mods });
        else byKey.set(entry.key, [{ entry, modifiers: mods }]);
      }
    }
    for (const [key, candidates] of byKey) {
      let best = candidates[0];
      if (!best) continue;
      if (candidates.length > 1) {
        let bestScore = auraPotency(state, c.id, best.entry.src.id, best.modifiers, content);
        for (let i = 1; i < candidates.length; i++) {
          const cur = candidates[i];
          if (!cur) continue;
          const sc = auraPotency(state, c.id, cur.entry.src.id, cur.modifiers, content);
          if (sc > bestScore) {
            best = cur;
            bestScore = sc;
          }
        }
      }
      const { entry, modifiers } = best;
      for (const mod of modifiers) {
        out.push({
          mod,
          owner: c.id,
          source: {
            kind: entry.sourceKind,
            id: entry.sourceId,
            ...(entry.instance ? { instanceId: entry.instance.id } : {}),
            entity: entry.src.id,
            auraId: key,
          },
          label: entry.label,
          ...(entry.instance?.level !== undefined ? { level: entry.instance.level } : {}),
        });
      }
    }
  } finally {
    auraDepth -= 1;
  }
}

// Queries during one synchronous planning pass read immutable snapshots. Never
// reuse a cache for command execution: effects mutate their draft in place.
interface ModifierCache {
  content: ContentBundle;
  states: WeakMap<GameState, Map<EntityId, ActiveModifier[][]>>;
}
let planning: ModifierCache | undefined;

/** Scope repeated read-only queries to this call (including simulated positions). */
export function withModifierCache<T>(content: ContentBundle, query: () => T): T {
  const previous = planning;
  planning = { content, states: new WeakMap() };
  try {
    return query();
  } finally {
    planning = previous;
  }
}

function modifierSources(
  state: GameState,
  c: Creature,
  content: ContentBundle,
  opts: CollectOptions,
): ActiveModifier[] {
  const project = !opts.skipAuras && auraDepth === 0;
  // Conditional auras and conditional modifiers are separate: only the
  // former are part of the projection. Roles and events vary per roll.
  const index = (project ? 2 : 0) + (opts.unconditionalOnly ? 1 : 0);
  let cache: ActiveModifier[][] | undefined;
  if (planning?.content === content) {
    let byOwner = planning.states.get(state);
    if (!byOwner) {
      byOwner = new Map();
      planning.states.set(state, byOwner);
    }
    cache = byOwner.get(c.id);
    if (!cache) {
      cache = [];
      byOwner.set(c.id, cache);
    }
    const cached = cache[index];
    if (cached) return cached;
  }
  const all: ActiveModifier[] = [];
  const isPolymorphed = c.statuses.some((s) => s.statusId === 'polymorph' && !suppressed(state, c, s, content));
  fromStatuses(state, c, content, all);
  if (!isPolymorphed) {
    fromFeatures(c, content, all);
    fromClasses(c, content, all);
    fromEquipment(state, c, content, all);
  }
  fromHazards(state, c, content, all);
  if (project) fromAuras(state, c, content, all, opts);
  // Aura of Courage suppresses existing fear without removing the underlying duration.
  if (all.some((a) => a.source.auraId === 'auraOfCourage')) {
    for (let i = all.length - 1; i >= 0; i--) {
      const source = all[i]?.source;
      if (source?.kind === 'status' && (source.id === 'frightened' || source.id === 'abjured')) all.splice(i, 1);
    }
  }
  if (cache) cache[index] = all;
  return all;
}

export function collectModifiers(
  state: GameState,
  who: EntityId,
  content: ContentBundle,
  opts: CollectOptions = {},
): ActiveModifier[] {
  const c = state.entities[who];
  if (!c) return [];
  const all = modifierSources(state, c, content, opts);
  if (opts.unconditionalOnly) return all.filter((a) => a.mod.when === undefined);
  const roles = { ...opts.roles, self: who };
  const event = opts.event ? { event: opts.event } : {};
  return all.filter((a) => {
    if (a.mod.when === undefined) return true;
    // У модификатора статуса или ауры `source` — наложивший статус / носитель ауры.
    const own = a.source.entity !== undefined ? { ...roles, source: a.source.entity } : roles;
    return evaluateCondition(a.mod.when, { state, content, roles: own, ...event }, 'fast').ok;
  });
}

/** Множитель `perLevel`: уровень статуса-источника (нет уровня — 1). */
export function levelFactor(a: ActiveModifier): number {
  return a.mod.perLevel ? (a.level ?? 1) : 1;
}
