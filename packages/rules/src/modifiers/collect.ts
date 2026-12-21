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
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { ABILITIES } from '../math/abilities';
import { equippedItems, featuresOf, templateOf } from '../queries/creature';
import type { ClassLevel, ContentBundle, Modifier, StatusDef } from '../types/content';
import type { EntityId, LocKey, Subject } from '../types/core';
import type { Creature, GameState, StatusInstance } from '../types/state';

export interface ModifierSource {
  kind: 'status' | 'feature' | 'class' | 'item';
  /** statusId / featureId / classId или subclassId / defId предмета. */
  id: string;
  /** Экземпляр статуса (для подразумеваемых состояний — экземпляр, который их подразумевает). */
  instanceId?: string;
  /** Экземпляр предмета (`GameState.items`). */
  itemId?: string;
  /** Кто наложил статус. */
  entity?: EntityId;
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
}

function pickInstance(instances: StatusInstance[]): StatusInstance | undefined {
  let best: StatusInstance | undefined;
  for (const inst of instances) {
    if (!best || (inst.level ?? 0) > (best.level ?? 0)) best = inst;
  }
  return best;
}

function fromStatuses(c: Creature, content: ContentBundle, out: ActiveModifier[]): void {
  const byStatus = new Map<string, StatusInstance[]>();
  for (const inst of c.statuses) {
    const list = byStatus.get(inst.statusId);
    if (list) list.push(inst);
    else byStatus.set(inst.statusId, [inst]);
  }
  const seen = new Set<string>(byStatus.keys());

  const push = (def: StatusDef, inst: StatusInstance, id: string) => {
    const modifiers = [...(def.modifiers ?? [])];
    if (id === 'hex') {
      const ability = ABILITIES.find((a) => a === inst.params?.ability);
      if (ability) modifiers.push({ m: 'rollMode', on: { roll: 'check', ability }, mode: 'disadvantage' });
    }
    if (id === 'wildShape') {
      const dire = inst.params?.form === 'direWolf';
      modifiers.push({ m: 'grant', actions: [dire ? 'direBite' : 'beastBite', 'revertWildShape'] });
      if (dire) modifiers.push({ m: 'speed', add: { ft: 10 } }, { m: 'ac', formula: { base: 14, abilities: [] } });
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
  for (const featureId of featuresOf(c, content)) {
    const def = content.features[featureId];
    if (!def) continue;
    for (const mod of def.modifiers ?? []) {
      // A chosen Resilient save replaces the pack's default, not a second proficiency.
      if (featureId === 'resilient' && mod.m === 'proficiency' && templateOf(c, content)?.resilientAbility) continue;
      out.push({ mod, owner: c.id, source: { kind: 'feature', id: featureId }, label: def.name });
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

export function collectModifiers(
  state: GameState,
  who: EntityId,
  content: ContentBundle,
  opts: CollectOptions = {},
): ActiveModifier[] {
  const c = state.entities[who];
  if (!c) return [];
  const all: ActiveModifier[] = [];
  fromStatuses(c, content, all);
  fromFeatures(c, content, all);
  fromClasses(c, content, all);
  fromEquipment(state, c, content, all);
  if (opts.unconditionalOnly) return all.filter((a) => a.mod.when === undefined);
  const roles = { ...opts.roles, self: who };
  const event = opts.event ? { event: opts.event } : {};
  return all.filter((a) => {
    if (a.mod.when === undefined) return true;
    // У модификатора статуса `source` — наложивший статус (как в триггерах и `endsOn`): «только против наложившего».
    const own =
      a.source.kind === 'status' && a.source.entity !== undefined ? { ...roles, source: a.source.entity } : roles;
    return evaluateCondition(a.mod.when, { state, content, roles: own, ...event }, 'fast').ok;
  });
}

/** Множитель `perLevel`: уровень статуса-источника (нет уровня — 1). */
export function levelFactor(a: ActiveModifier): number {
  return a.mod.perLevel ? (a.level ?? 1) : 1;
}
