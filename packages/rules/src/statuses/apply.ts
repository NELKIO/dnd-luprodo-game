/**
 * Наложение и снятие статусов (документ 11 §7, `03_conditions.md` §1).
 *
 * Стакинг по ключу `stacking.key ?? id`:
 * - `'replace'` — прежние экземпляры с ключом снимаются (если ни у одного `priority` не выше нового);
 * - `'refresh'` — экземпляр не дублируется: обновляются длительность, источник и концентрация;
 * - `'ignore'` — при наличии экземпляра ничего не происходит;
 * - `'stackDuration'` — `{ rounds }` складываются, иначе как `'refresh'`;
 * - `'stackInstances'` — всегда новый экземпляр;
 * - без `stacking` — экземпляр на источник (2024: состояние от каждого источника со своей длительностью):
 *   тот же источник обновляет свой экземпляр, другой — добавляет новый;
 * - `levels` (Exhaustion) — один экземпляр, уровень растёт до `max`, на максимуме — `onMax`.
 *
 * Иммунитет (`conditionImmunity` по id или группе) — статус не накладывается. Недееспособность после наложения
 * (в т.ч. через `implies`) прерывает концентрацию носителя. Триггеры статуса `statusApplied` / `statusRemoved`
 * исполняются с ролями `self = target = носитель`, `source = наложивший`.
 */
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds } from '../conditions/predicates';
import { executeEffects } from '../effects/execute';
import { emit } from '../events/emit';
import { collectModifiers } from '../modifiers/collect';
import { requireCreature } from '../queries/creature';
import type { ContentBundle, DurationSpec, EventType, StatusDef } from '../types/content';
import type { EntityId, StatusId, Subject } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, StatusInstance } from '../types/state';
import { endConcentration } from './concentration';
import { resolveDuration } from './duration';

export interface ApplyStatusOptions {
  /** Кто наложил; по умолчанию — сам носитель. */
  sourceId?: EntityId;
  /** По умолчанию: `'concentration'` при `concentrationOf`, иначе `'permanent'`. */
  duration?: DurationSpec;
  /** Чья концентрация держит статус (у него должна идти концентрация, иначе статус не накладывается). */
  concentrationOf?: EntityId;
  /** Уровни (Exhaustion): сколько добавить, по умолчанию 1. */
  level?: number;
  params?: StatusInstance['params'];
  /** Роли для `whose` в длительности; по умолчанию `self = source = sourceId`, `target = носитель`. */
  roles?: Partial<Record<Subject, EntityId>>;
}

function stackKey(def: StatusDef): string {
  return def.stacking?.key ?? def.id;
}

function isImmune(draft: GameState, target: EntityId, def: StatusDef, content: ContentBundle): boolean {
  const ids = new Set([def.id]);
  const groups = new Set<string>();
  for (const id of ids) {
    const status = content.statuses[id];
    for (const next of status?.implies ?? []) ids.add(next);
    for (const group of status?.groups ?? []) groups.add(group);
  }
  const template = content.creatures[requireCreature(draft, target).templateId];
  if (template?.conditionImmunities?.some((id) => ids.has(id))) return true;
  return collectModifiers(draft, target, content).some(
    (a) =>
      a.mod.m === 'conditionImmunity' &&
      a.mod.conditions.some((c) => (typeof c === 'string' ? ids.has(c) : groups.has(c.group))),
  );
}

export function runStatusTriggers(
  draft: GameState,
  owner: EntityId,
  inst: StatusInstance,
  def: StatusDef,
  on: EventType,
  content: ContentBundle,
  out: GameEvent[],
): void {
  for (const t of def.triggers ?? []) {
    if (t.on !== on) continue;
    const roles = { self: owner, target: owner, source: inst.sourceId };
    if (t.if && !evaluateCondition(t.if, { state: draft, content, roles }, 'fast').ok) continue;
    executeEffects(draft, t.do, { roles }, content, out);
  }
}

function track(draft: GameState, inst: StatusInstance): void {
  if (inst.concentrationOf === undefined) return;
  draft.entities[inst.concentrationOf]?.concentration?.statusIds.push(inst.id);
}

/**
 * Убирает экземпляр `instanceId` из концентрации `holder`; последний отпущенный статус завершает концентрацию.
 * Вызывать, когда экземпляр уже снят или уже переписан на другого держателя, — иначе конец концентрации снимет и его.
 */
function untrack(
  draft: GameState,
  holder: EntityId | undefined,
  instanceId: string,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (holder === undefined) return;
  const conc = draft.entities[holder]?.concentration;
  if (!conc) return;
  const i = conc.statusIds.indexOf(instanceId);
  if (i < 0) return;
  conc.statusIds.splice(i, 1);
  if (
    conc.statusIds.length === 0 &&
    !conc.markedId &&
    !draft.hazards.some((h) => h.concentrationOf === holder) &&
    !Object.values(draft.entities).some((c) => c.summon?.concentrationOf === holder)
  )
    endConcentration(draft, holder, content, out);
}

function breakConcentrationIfIncapacitated(
  draft: GameState,
  c: Creature,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (!activeStatusIds(c, content).has('incapacitated')) return;
  removeStatuses(draft, c.id, 'wildShape', content, out);
  if (c.concentration) endConcentration(draft, c.id, content, out);
}

/**
 * Накладывает статус. МУТИРУЕТ `draft`, пишет события. Возвращает id экземпляра или `undefined`, если статус
 * не наложен (иммунитет, `'ignore'` без экземпляра, приоритет, нет концентрации, `'instant'`).
 */
export function applyStatus(
  draft: GameState,
  target: EntityId,
  statusId: StatusId,
  opts: ApplyStatusOptions,
  content: ContentBundle,
  out: GameEvent[],
): string | undefined {
  const def = content.statuses[statusId];
  if (!def) throw new Error(`rules.error.noStatus: ${statusId}`);
  const c = requireCreature(draft, target);
  if (isImmune(draft, target, def, content)) return undefined;
  if (opts.concentrationOf !== undefined && !draft.entities[opts.concentrationOf]?.concentration) return undefined;

  const sourceId = opts.sourceId ?? target;
  const roles = { self: sourceId, source: sourceId, target, ...opts.roles };
  const spec = opts.duration ?? (opts.concentrationOf !== undefined ? 'concentration' : 'permanent');
  const duration = resolveDuration(spec, roles, draft);
  const key = stackKey(def);
  const same = c.statuses.filter((s) => {
    const d = content.statuses[s.statusId];
    return (d ? stackKey(d) : s.statusId) === key;
  });

  const announce = (inst: StatusInstance) => {
    if (inst.statusId === 'lethargic' && draft.combat?.turn.actorId === target) draft.combat.turn.movementLeft = 0;
    emit(draft, out, { t: 'statusApplied', target, statusId: inst.statusId, instanceId: inst.id });
    runStatusTriggers(draft, target, inst, def, 'statusApplied', content, out);
    breakConcentrationIfIncapacitated(draft, c, content, out);
  };

  const reachMax = (before: number, after: number) => {
    if (def.levels?.onMax && before < def.levels.max && after >= def.levels.max) {
      executeEffects(draft, def.levels.onMax, { roles: { self: target, target, source: sourceId } }, content, out);
    }
  };

  const params =
    statusId === 'hidden' && typeof opts.params?.stealthRoll !== 'number'
      ? { ...(opts.params ?? {}), stealthRoll: 10 }
      : opts.params;

  const refresh = (inst: StatusInstance): string => {
    if (duration !== 'instant') inst.duration = duration;
    inst.sourceId = sourceId;
    if (params)
      inst.params =
        statusId === 'smiteOpening' ? { ...params, crit: Boolean(inst.params?.crit || params.crit) } : { ...params };
    const holder = inst.concentrationOf;
    if (holder !== opts.concentrationOf) {
      if (opts.concentrationOf === undefined) delete inst.concentrationOf;
      else inst.concentrationOf = opts.concentrationOf;
      track(draft, inst);
      untrack(draft, holder, inst.id, content, out);
    }
    announce(inst);
    return inst.id;
  };

  const existing = same[0];
  if (def.levels) {
    const add = opts.level ?? 1;
    if (existing) {
      const before = existing.level ?? 1;
      existing.level = Math.min(def.levels.max, before + add);
      announce(existing);
      reachMax(before, existing.level);
      return existing.id;
    }
  } else if (existing) {
    switch (def.stacking?.policy) {
      case 'ignore':
        return existing.id;
      case 'refresh':
        return refresh(existing);
      case 'stackDuration': {
        const d = existing.duration;
        if (typeof d === 'object' && 'rounds' in d && typeof duration === 'object' && 'rounds' in duration) {
          d.rounds += duration.rounds;
          announce(existing);
          return existing.id;
        }
        return refresh(existing);
      }
      case 'replace': {
        const priority = def.stacking?.priority ?? 0;
        const higher = same.some((s) => (content.statuses[s.statusId]?.stacking?.priority ?? 0) > priority);
        if (higher) return undefined;
        for (const s of same) removeStatusInstance(draft, target, s.id, content, out);
        break;
      }
      case 'stackInstances':
        break;
      case undefined: {
        const mine = same.find((s) => s.sourceId === sourceId);
        if (mine) return refresh(mine);
        break;
      }
    }
  }

  const seq = draft.seq + 1;
  const inst: StatusInstance = {
    id: `st${seq}`,
    statusId,
    sourceId,
    appliedSeq: seq,
    duration: duration === 'instant' ? 'permanent' : duration,
    ...(def.levels ? { level: Math.min(def.levels.max, opts.level ?? 1) } : {}),
    ...(opts.concentrationOf !== undefined ? { concentrationOf: opts.concentrationOf } : {}),
    ...(params ? { params: { ...params } } : {}),
  };
  c.statuses.push(inst);
  track(draft, inst);
  announce(inst);
  if (def.levels) reachMax(0, inst.level ?? 1);
  if (duration === 'instant') {
    removeStatusInstance(draft, target, inst.id, content, out);
    return undefined;
  }
  return inst.id;
}

/** Снимает экземпляр статуса. МУТИРУЕТ `draft`, пишет `statusRemoved`. `false` — экземпляра нет. */
export function removeStatusInstance(
  draft: GameState,
  owner: EntityId,
  instanceId: string,
  content: ContentBundle,
  out: GameEvent[],
): boolean {
  const c = draft.entities[owner];
  const i = c ? c.statuses.findIndex((s) => s.id === instanceId) : -1;
  if (!c || i < 0) return false;
  const [inst] = c.statuses.splice(i, 1);
  if (!inst) return false;
  emit(draft, out, { t: 'statusRemoved', target: owner, statusId: inst.statusId, instanceId: inst.id });
  if (inst.statusId === 'wildShape' && c.grantedActions) {
    c.grantedActions = c.grantedActions.filter((g) => {
      if (g.sourceId !== owner || !['beastBite', 'direBite', 'revertWildShape'].includes(g.action)) return true;
      emit(draft, out, { t: 'actionRevoked', who: owner, action: g.action, grantId: g.id });
      return false;
    });
  }
  const def = content.statuses[inst.statusId];
  if (def) runStatusTriggers(draft, owner, inst, def, 'statusRemoved', content, out);
  untrack(draft, inst.concentrationOf, inst.id, content, out);
  return true;
}

/**
 * Снимает экземпляры статуса `id` или группы `{ group }` (только собственные экземпляры, не подразумеваемые
 * через `implies`). `count` — сколько снять (по порядку наложения), по умолчанию все. Возвращает число снятых.
 */
export function removeStatuses(
  draft: GameState,
  owner: EntityId,
  match: StatusId | { group: string },
  content: ContentBundle,
  out: GameEvent[],
  count?: number,
  source?: EntityId,
): number {
  const c = draft.entities[owner];
  if (!c) return 0;
  const hits = c.statuses.filter(
    (s) =>
      (source === undefined || s.sourceId === source) &&
      (typeof match === 'string'
        ? s.statusId === match
        : (content.statuses[s.statusId]?.groups ?? []).includes(match.group)),
  );
  let removed = 0;
  for (const s of hits.slice(0, count ?? hits.length)) {
    if (removeStatusInstance(draft, owner, s.id, content, out)) removed += 1;
  }
  return removed;
}
