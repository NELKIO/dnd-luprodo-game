/**
 * Тик статусов на границах ходов (`02_combat.md` §11.1) и окончание статусов по событиям (`endsOn`).
 *
 * На границе хода `actor`:
 * - длительности всех экземпляров (у всех существ) и выданных действий (истечение — `actionRevoked`):
 *   `{ rounds }` отсчитывают начала ходов наложившего (если он в порядке инициативы и жив), иначе — носителя;
 *   `{ until }` — границы хода `whose`;
 * - у статусов самого `actor`: триггеры `turnStart`/`turnEnd`, `endsOn { event: 'turnStart' | 'turnEnd' }`,
 *   `endsOn { saveAt }` — спасбросок (событие `roll`), успех снимает статус.
 * Порядок: в начале хода сначала истекают длительности, потом триггеры и спасброски; в конце хода — наоборот.
 */
import { suppressed } from '../combat/antimagic';
import { checkEyebitePanickedEnd, resolveFleshToStoneSave } from '../combat/curses6';
import { finishRay } from '../combat/seventh';
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import type { EffectHooks } from '../effects/context';
import { executeEffects } from '../effects/execute';
import { emit } from '../events/emit';
import { evaluateDc } from '../math/dc';
import { templateOf } from '../queries/creature';
import { rollSave, saveConditions } from '../rolls/save';
import type { ContentBundle, EventType } from '../types/content';
import type { EntityId, Subject } from '../types/core';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { applyStatus, removeStatusInstance, runStatusTriggers } from './apply';
import { durationExpires } from './duration';

export interface TickAt {
  phase: 'turnStart' | 'turnEnd';
  actor: EntityId;
}

function clockOf(draft: GameState, owner: EntityId, sourceId: EntityId): EntityId {
  if (sourceId === owner) return owner;
  const inOrder = draft.combat?.order.some((o) => o.entityId === sourceId) ?? false;
  const alive = draft.entities[sourceId] !== undefined && draft.entities[sourceId]?.life.state !== 'dead';
  return inOrder && alive ? sourceId : owner;
}

export const EXTRAPLANAR_TYPES = new Set(['aberration', 'celestial', 'elemental', 'fey', 'fiend']);

export function isPermanentBanish(
  inst: { statusId: string; params?: Record<string, unknown> },
  c: { templateId: string },
  content: ContentBundle,
): boolean {
  if (inst.params?.temporaryBanish === true) return false;
  const def = content.statuses[inst.statusId];
  if (inst.statusId !== 'banished' && def?.permanentBanish !== true) return false;
  return inst.params?.permanent === true || EXTRAPLANAR_TYPES.has(templateOf(c as never, content)?.creatureType ?? '');
}

function expireDurations(
  draft: GameState,
  at: TickAt,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): void {
  for (const c of Object.values(draft.entities)) {
    for (const inst of [...c.statuses]) {
      if (!c.statuses.includes(inst)) continue;
      if (durationExpires(inst.duration, at.phase, at.actor, clockOf(draft, c.id, inst.sourceId))) {
        const permanentBanish = isPermanentBanish(inst, c, content);
        if (permanentBanish) c.fled = true;
        removeStatusInstance(draft, c.id, inst.id, content, out, hooks?.session, 'expired');
      }
    }
    for (const g of [...(c.grantedActions ?? [])]) {
      if (!durationExpires(g.duration, at.phase, at.actor, clockOf(draft, c.id, g.sourceId))) continue;
      c.grantedActions = (c.grantedActions ?? []).filter((x) => x.id !== g.id);
      emit(draft, out, { t: 'actionRevoked', who: c.id, action: g.action, grantId: g.id });
    }
  }
}

function ownTurnBoundary(
  draft: GameState,
  at: TickAt,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): void {
  const owner = draft.entities[at.actor];
  const dead = () => draft.entities[at.actor]?.life.state === 'dead';
  if (!owner || dead()) return;
  for (const inst of [...owner.statuses]) {
    if (dead()) return;
    if (!owner.statuses.includes(inst) || suppressed(draft, owner, inst, content)) continue;
    const def = content.statuses[inst.statusId];
    if (inst.statusId === 'delayedBlastFireball' && at.phase === 'turnEnd' && inst.params)
      inst.params.rounds = Math.min(10, Number(inst.params.rounds ?? 0) + 1);
    if (def) runStatusTriggers(draft, at.actor, inst, def, at.phase, content, out, hooks);
  }
  if (dead()) return;
  endStatusesOnEvent(draft, at.actor, at.phase, {}, content, out);
  if (dead()) return;
  if (at.phase === 'turnEnd') {
    for (const inst of [...owner.statuses]) {
      if (dead()) return;
      if (!owner.statuses.includes(inst)) continue;
      if (inst.statusId === 'eyebitePanicked') checkEyebitePanickedEnd(draft, at.actor, inst, content, out);
    }
    if (dead()) return;
  }

  const when = at.phase === 'turnStart' ? 'startOfTurn' : 'endOfTurn';
  for (const inst of [...owner.statuses]) {
    if (dead()) return;
    if (!owner.statuses.includes(inst)) continue;
    if (inst.params?.temporaryBanish === true || suppressed(draft, owner, inst, content)) continue;
    const def = content.statuses[inst.statusId];
    for (const end of def?.endsOn ?? []) {
      if (!('saveAt' in end) || end.saveAt !== when) continue;
      const roles = { self: at.actor, target: at.actor, source: inst.sourceId };
      const dc = evaluateDc(end.dc, { state: draft, content, roles });
      const action =
        typeof inst.params?.saveAction === 'string'
          ? inst.params.saveAction
          : inst.concentrationOf
            ? draft.entities[inst.concentrationOf]?.concentration?.actionId
            : undefined;
      const slotLevel = typeof inst.params?.slotLevel === 'number' ? inst.params.slotLevel : undefined;
      const roll = rollSave(
        draft,
        {
          kind: 'save',
          who: at.actor,
          source: inst.sourceId,
          ability: end.ability,
          target: { kind: 'DC', value: dc },
          event: { action, slotLevel, saveConditions: saveConditions(content, undefined, [inst.statusId]) },
        },
        content,
        out,
        hooks,
      );
      if (end.onFail && (roll.outcome === 'failure' || roll.outcome === 'critFailure')) {
        executeEffects(
          draft,
          end.onFail,
          {
            roles: { ...roles, caster: inst.sourceId },
            dealer: inst.sourceId,
            event: { action, slotLevel, outcome: 'saveFailed' },
            slotLevel,
            hooks,
            concentrationOf: inst.concentrationOf,
          },
          content,
          out,
        );
        if (dead() || !owner.statuses.includes(inst)) break;
      }
      if (inst.statusId === 'indigoRay' || inst.statusId === 'violetRay') {
        finishRay(draft, owner, inst, roll.outcome === 'success' || roll.outcome === 'critSuccess', content, out);
        break;
      }
      if (inst.statusId === 'fleshToStone') {
        resolveFleshToStoneSave(draft, at.actor, inst, roll.outcome, content, out);
        break;
      }
      if (roll.outcome === 'success' || roll.outcome === 'critSuccess') {
        removeStatusInstance(draft, at.actor, inst.id, content, out, hooks?.session, 'saveSucceeded');
        if (inst.statusId === 'crimsonFrightened') {
          applyStatus(
            draft,
            at.actor,
            'frightfulImmune',
            { sourceId: inst.sourceId, duration: { hours: 24 } },
            content,
            out,
          );
        }
        break;
      }
    }
  }
}

/** Граница хода: длительности, триггеры, `endsOn`. МУТИРУЕТ `draft` (в т.ч. `rng` для спасбросков). */
export function tickStatuses(
  draft: GameState,
  at: TickAt,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): void {
  if (at.phase === 'turnStart') {
    expireDurations(draft, at, content, out, hooks);
    ownTurnBoundary(draft, at, content, out, hooks);
  } else {
    ownTurnBoundary(draft, at, content, out, hooks);
    expireDurations(draft, at, content, out, hooks);
  }
}

/**
 * Снимает статусы `who` с `endsOn { event }` (и выполненным `if`). Роли условия: `self = target = who`,
 * `source` — наложивший, плюс `ctx.roles`. Вызывается ядром для `damageTaken`, `turnStart`, `turnEnd`;
 * конвейер действий (A4) — для остальных событий.
 * `ctx.as` (A4) — роль `who` в событии (`'actor'` — действует сам, `'target'` — действуют на него): записи
 * `endsOn` с другим `as` не срабатывают; без `ctx.as` или без `as` в записи роль не проверяется.
 */
export function endStatusesOnEvent(
  draft: GameState,
  who: EntityId,
  event: EventType,
  ctx: { roles?: Partial<Record<Subject, EntityId>>; event?: EvalEvent; as?: 'actor' | 'target' },
  content: ContentBundle,
  out: GameEvent[],
): void {
  const c = draft.entities[who];
  if (!c) return;
  for (const inst of [...c.statuses]) {
    if (!c.statuses.includes(inst)) continue;
    if (
      inst.statusId === 'hidden' &&
      event === 'actionDeclared' &&
      ctx.event?.action &&
      content.actions[ctx.event.action]?.resolution.kind === 'attack'
    )
      continue;
    if (suppressed(draft, c, inst, content)) continue;
    const ends = content.statuses[inst.statusId]?.endsOn?.some(
      (e) =>
        'event' in e &&
        e.event === event &&
        (e.as === undefined || ctx.as === undefined || e.as === ctx.as) &&
        (e.if === undefined ||
          evaluateCondition(
            e.if,
            {
              state: draft,
              content,
              roles: { self: who, target: who, source: inst.sourceId, ...ctx.roles },
              ...(ctx.event ? { event: ctx.event } : {}),
            },
            'fast',
          ).ok),
    );
    if (ends) removeStatusInstance(draft, who, inst.id, content, out);
  }
}
