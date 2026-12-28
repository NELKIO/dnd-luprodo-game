/**
 * Триггеры фич и статусов на события конвейера (документ 11 §8 `Trigger`): `attackHit` (Sneak Attack),
 * `attackMissed`, `attackRolled`, `healed` (Disciple of Life), `damageTaken`, `reducedToZero`, `actionDeclared`.
 *
 * - Источник: фичи существа (`featuresOf`) и его статусы (у статуса `source` — наложивший). Триггеры статусов на
 *   `statusApplied`/`turnStart`/`turnEnd` исполняет A2 (`runStatusTriggers`, `tickStatuses`), здесь — остальные.
 * - `as` — роль владельца в событии; нет — любая. `if` — с ролями события (`self` — владелец).
 * - `limit` — счётчик `Creature.usage` (`per: 'attack'` — на один бросок атаки, в сессии); `cost` — ресурсы, которых
 *   должно хватать (тратятся при срабатывании).
 * - Повторный вход того же триггера того же владельца во время его исполнения не срабатывает (собственное лечение
 *   Disciple of Life не запускает её снова).
 */

import { suppressed } from '../combat/antimagic';
import { isTimeStoppedForOther } from '../combat/timeStop';
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import type { EffectContext } from '../effects/context';
import type { ContentBundle, EventType, Trigger } from '../types/content';
import type { EntityId, Subject } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { controlledSurge } from './capstones14';
import { addUsage, canPay, featuresOf, spend, usageOf } from './economy';
import { chooseCunningStrike } from './rogue14';
import { runEffects } from './run';
import type { Session } from './session';
import { lineOfSightFn } from './targets';

export interface TriggerFire {
  on: EventType;
  /** Владелец триггеров. */
  who: EntityId;
  as: 'actor' | 'target' | 'observer';
  /** Роли события (кроме `self`). */
  roles: Partial<Record<Subject, EntityId>>;
  event?: EvalEvent;
  /** Данные для эффектов (крит, оружие, ячейка). */
  ctx?: Omit<EffectContext, 'roles'>;
  /** Id броска атаки — для `limit.per: 'attack'`. */
  attackId?: string;
}

interface OwnedTrigger {
  key: string;
  trigger: Trigger;
  source?: EntityId;
  saveAction?: string;
  slotLevel?: number;
}

function triggersOf(state: GameState, c: Creature, content: ContentBundle): OwnedTrigger[] {
  const out: OwnedTrigger[] = [];
  for (const id of featuresOf(c, content)) {
    // Replaced by initiative scheduling / damage packet resolution, not turn-boundary statuses.
    if (['superiorInspiration', 'thiefsReflexes', 'deathStrike'].includes(id)) continue;
    (content.features[id]?.triggers ?? []).forEach((trigger, i) => {
      out.push({ key: `feature:${id}#${i}`, trigger });
    });
  }
  // Status boundary triggers already run in tickStatuses. Only features need dispatch here.
  for (const inst of c.statuses) {
    if (suppressed(state, c, inst, content)) continue;
    (content.statuses[inst.statusId]?.triggers ?? []).forEach((trigger, i) => {
      out.push({
        key: `status:${inst.statusId}#${i}`,
        trigger,
        source: inst.sourceId,
        saveAction: typeof inst.params?.saveAction === 'string' ? inst.params.saveAction : undefined,
        slotLevel: typeof inst.params?.slotLevel === 'number' ? inst.params.slotLevel : undefined,
      });
    });
  }
  return out;
}

function attackKey(attackId: string, owner: EntityId, key: string): string {
  return `${attackId}|${owner}|${key}`;
}

/** Срабатывание триггеров владельца на событие. МУТИРУЕТ `draft`. Возвращает число сработавших. */
export function fireTriggers(draft: GameState, session: Session, f: TriggerFire, out: GameEvent[]): number {
  const content = session.content;
  const c = draft.entities[f.who];
  if (!c || c.life.state === 'dead' || isTimeStoppedForOther(draft, f.who)) return 0;
  const los = lineOfSightFn(draft, session.map);
  let fired = 0;
  for (const { key, trigger: t, source, saveAction, slotLevel } of triggersOf(draft, c, content)) {
    if ((f.on === 'turnStart' || f.on === 'turnEnd') && key.startsWith('status:')) continue;
    if (t.on !== f.on || (t.as !== undefined && t.as !== f.as)) continue;
    const guard = `${f.who}|${key}`;
    if (session.active.has(guard)) continue;
    const limit = t.limit;
    if (limit) {
      const used =
        limit.per === 'attack'
          ? f.attackId !== undefined
            ? (session.attackUsage.get(attackKey(f.attackId, f.who, key)) ?? 0)
            : 0
          : usageOf(c, limit.per, key);
      if (used >= limit.count) continue;
    }
    if (!(t.cost ?? []).every((x) => canPay(draft, c, x.res, x.amount))) continue;
    const roles = {
      ...f.roles,
      ...(source !== undefined ? { source, caster: source } : {}),
      self: f.who,
    };
    if (
      t.if &&
      !evaluateCondition(
        t.if,
        { state: draft, content, roles, ...(f.event ? { event: f.event } : {}), ...(los ? { lineOfSight: los } : {}) },
        'fast',
      ).ok
    ) {
      continue;
    }
    if (key === 'feature:sneakAttack#0' && session.packet?.source === c.id) {
      const victim = draft.entities[session.packet.target];
      if (victim) session.packet.cunningStrike = chooseCunningStrike(draft, session, c, victim, out);
    }
    for (const x of t.cost ?? []) spend(draft, f.who, x.res, x.amount, undefined, out);
    if (limit) {
      if (limit.per === 'attack') {
        if (f.attackId !== undefined) {
          const k = attackKey(f.attackId, f.who, key);
          session.attackUsage.set(k, (session.attackUsage.get(k) ?? 0) + 1);
        }
      } else addUsage(c, limit.per, key);
    }
    session.active.add(guard);
    try {
      runEffects(
        draft,
        session,
        key === 'feature:wildMagicSurge#0' && c.features.includes('controlledChaos')
          ? controlledSurge(draft, c, content)
          : t.do,
        {
          ...f.ctx,
          dealer: f.who,
          roles,
          saveAction,
          slotLevel: slotLevel ?? f.ctx?.slotLevel,
          ...(f.event ? { event: f.event } : {}),
        },
        out,
      );
    } finally {
      session.active.delete(guard);
    }
    fired += 1;
  }
  return fired;
}

/** Триггеры нескольких участников события по порядку (действующий, цель, наблюдатели — по id). */
export function fireAll(draft: GameState, session: Session, fires: TriggerFire[], out: GameEvent[]): void {
  for (const f of fires) fireTriggers(draft, session, f, out);
}
