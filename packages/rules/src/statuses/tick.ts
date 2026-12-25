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
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { emit } from '../events/emit';
import { evaluateDc } from '../math/dc';
import { templateOf } from '../queries/creature';
import { d20Test } from '../rolls/d20';
import type { ContentBundle, EventType } from '../types/content';
import type { EntityId, Subject } from '../types/core';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { removeStatusInstance, runStatusTriggers } from './apply';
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

const EXTRAPLANAR_TYPES = new Set(['aberration', 'celestial', 'elemental', 'fey', 'fiend']);

function expireDurations(draft: GameState, at: TickAt, content: ContentBundle, out: GameEvent[]): void {
  for (const c of Object.values(draft.entities)) {
    for (const inst of [...c.statuses]) {
      if (!c.statuses.includes(inst)) continue;
      if (durationExpires(inst.duration, at.phase, at.actor, clockOf(draft, c.id, inst.sourceId))) {
        const permanentBanish =
          inst.statusId === 'banished' &&
          (inst.params?.permanent === true || EXTRAPLANAR_TYPES.has(templateOf(c, content)?.creatureType ?? ''));
        removeStatusInstance(draft, c.id, inst.id, content, out);
        if (permanentBanish) c.fled = true;
      }
    }
    for (const g of [...(c.grantedActions ?? [])]) {
      if (!durationExpires(g.duration, at.phase, at.actor, clockOf(draft, c.id, g.sourceId))) continue;
      c.grantedActions = (c.grantedActions ?? []).filter((x) => x.id !== g.id);
      emit(draft, out, { t: 'actionRevoked', who: c.id, action: g.action, grantId: g.id });
    }
  }
}

function ownTurnBoundary(draft: GameState, at: TickAt, content: ContentBundle, out: GameEvent[]): void {
  const owner = draft.entities[at.actor];
  const dead = () => draft.entities[at.actor]?.life.state === 'dead';
  if (!owner || dead()) return;
  for (const inst of [...owner.statuses]) {
    if (dead()) return;
    if (!owner.statuses.includes(inst)) continue;
    const def = content.statuses[inst.statusId];
    if (def) runStatusTriggers(draft, at.actor, inst, def, at.phase, content, out);
  }
  if (dead()) return;
  endStatusesOnEvent(draft, at.actor, at.phase, {}, content, out);
  if (dead()) return;

  const when = at.phase === 'turnStart' ? 'startOfTurn' : 'endOfTurn';
  for (const inst of [...owner.statuses]) {
    if (dead()) return;
    if (!owner.statuses.includes(inst)) continue;
    const def = content.statuses[inst.statusId];
    for (const end of def?.endsOn ?? []) {
      if (!('saveAt' in end) || end.saveAt !== when) continue;
      const roles = { self: at.actor, target: at.actor, source: inst.sourceId };
      const dc = evaluateDc(end.dc, { state: draft, content, roles });
      const roll = d20Test(
        draft,
        { kind: 'save', who: at.actor, ability: end.ability, target: { kind: 'DC', value: dc } },
        content,
      );
      emit(draft, out, { t: 'roll', roll });
      endStatusesOnEvent(draft, at.actor, 'saveRolled', { as: 'actor' }, content, out);
      if (roll.outcome === 'success' || roll.outcome === 'critSuccess') {
        removeStatusInstance(draft, at.actor, inst.id, content, out);
        break;
      }
    }
  }
}

/** Граница хода: длительности, триггеры, `endsOn`. МУТИРУЕТ `draft` (в т.ч. `rng` для спасбросков). */
export function tickStatuses(draft: GameState, at: TickAt, content: ContentBundle, out: GameEvent[]): void {
  if (at.phase === 'turnStart') {
    expireDurations(draft, at, content, out);
    ownTurnBoundary(draft, at, content, out);
  } else {
    ownTurnBoundary(draft, at, content, out);
    expireDurations(draft, at, content, out);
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
