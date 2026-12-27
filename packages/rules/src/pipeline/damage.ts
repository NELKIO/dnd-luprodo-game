/**
 * Урон в конвейере (документ 11 §8: «compute damage → window beforeDamage → apply → window afterDamage»).
 *
 * Любой урон существу внутри конвейера идёт через `dealDamage`: попадание атаки, спасбросок, авто-урон (Magic
 * Missile), Graze, поверхности, эффекты триггеров и реакций. Эффект `damage` A2 попадает сюда через обработчик
 * сессии `hooks.damage` (`damageHook`); без сессии (A2 сам по себе) — прямой `applyDamage`.
 *
 * Порядок `dealDamage`: окно `beforeDamage` → урон по типам → `between` (триггеры попадания: Sneak Attack) →
 * разбор событий (`afterEvents`) → триггеры `damageTaken`/`damageDealt` (если урон > 0) → окно `afterDamage` →
 * окно `reducedToZero` и триггеры (если цель упала до 0).
 *
 * Урон, который триггеры добавляют к пакету во время `between` (та же цель, тот же источник: Sneak Attack), —
 * часть этого пакета: применяется сразу, без своих окон.
 */

import { deathThroes } from '../combat/eighth';
import { afterEvents } from '../combat/hazards';
import type { EvalEvent } from '../conditions/evaluate';
import { type DamageHook, type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { applyDamage, applyDamageBatch, applyHealing } from '../effects/life';
import { abilityMod } from '../math/abilities';
import { hasDirectTag } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import type { ContentBundle, Effect } from '../types/content';
import type { DamageType, EntityId } from '../types/core';
import type { DamagePart, GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { searingVengeance } from './capstones14';
import { addUsage, usageOf } from './economy';
import { redirectAttack } from './monk';
import type { Session, WindowContext } from './session';
import { fireTriggers } from './triggers';
import { openWindowIn } from './windows';

export interface DamageGroup {
  type: DamageType;
  amount: number;
  parts: DamagePart[];
}

export interface DamageDeal {
  source?: EntityId;
  target: EntityId;
  groups: DamageGroup[];
  crit: boolean;
  event?: EvalEvent;
  action?: string;
  halfOnSave?: boolean;
}

/** Урон по цели действия (`to` не задан, `target` или `defender`) — его бросает и применяет конвейер. */
export function isTargetDamage(e: Effect): e is Extract<Effect, { e: 'damage' }> {
  return e.e === 'damage' && (e.to === undefined || e.to === 'target' || e.to === 'defender');
}

/** Добавляет бросок к группе своего типа (или новой группе). */
export function addGroup(groups: DamageGroup[], type: DamageType, r: { total: number; parts: DamagePart[] }): void {
  const g = groups.find((x) => x.type === type);
  if (g) {
    g.amount += r.total;
    g.parts.push(...r.parts);
  } else groups.push({ type, amount: r.total, parts: [...r.parts] });
}

/** Бросок эффектов урона по типам (без крита и бонусов атакующего). МУТИРУЕТ `rng`. */
export function rollGroups(
  draft: GameState,
  content: ContentBundle,
  effects: readonly Extract<Effect, { e: 'damage' }>[],
  ctx: EffectContext,
): DamageGroup[] {
  const groups: DamageGroup[] = [];
  const vctx = valueContext(draft, content, ctx);
  for (const e of effects) {
    const type: DamageType | undefined = e.type === 'weapon' ? ctx.weaponDamageType : e.type;
    if (!type) throw new Error('rules.error.noWeaponDamageType');
    addGroup(groups, type, rollDamage(e.amount, vctx, draft.rng, false, type, ctx.event?.action));
  }
  return groups;
}

/** Урон групп пополам (успешный спасбросок): ⌊x/2⌋ до сопротивлений. */
export function halve(groups: DamageGroup[]): DamageGroup[] {
  return groups.map((g) => ({ ...g, amount: Math.floor(g.amount / 2) }));
}

/**
 * Урон пакета существу с окнами и триггерами (см. описание модуля). Возвращает итоговый урон цели (по событиям
 * `damage`, включая урон `between`).
 */
export function dealDamage(
  draft: GameState,
  session: Session,
  d: DamageDeal,
  out: GameEvent[],
  between?: () => void,
): number {
  const content = session.content;
  const t = draft.entities[d.target];
  if (!t || t.life.state === 'dead') return 0;
  // A single target per turn, including spell reactions and ongoing spell zones.
  // Add before halving, without modifying an area spell's shared roll for the other targets.
  const caster = d.source && draft.entities[d.source];
  const action = d.action ?? d.event?.action;
  const element = d.groups.find((g) => g.amount > 0 && (g.type === 'fire' || g.type === 'radiant'));
  if (
    caster &&
    element &&
    action &&
    (content.actions[action]?.spell || action === 'hellishRebuke') &&
    !usageOf(caster, 'turn', 'radiantSoul') &&
    hasDirectTag(draft, caster, content, 'radiantSoul')
  ) {
    const bonus = Math.max(1, abilityMod(abilityScore(draft, caster.id, content, 'cha')));
    d = {
      ...d,
      groups: d.groups.map((g) =>
        g === element
          ? { ...g, amount: g.amount + bonus, parts: [...g.parts, { type: g.type, dice: '', rolls: [], bonus }] }
          : g,
      ),
    };
    addUsage(caster, 'turn', 'radiantSoul');
  }
  if (d.halfOnSave) d = { ...d, groups: halve(d.groups) };
  const total = d.groups.reduce((s, g) => s + g.amount, 0);
  const damageTypes = d.groups.filter((g) => g.amount > 0).map((g) => g.type);
  const mergedEvent: EvalEvent = {
    ...d.event,
    ...(d.action !== undefined && d.event?.action === undefined ? { action: d.action } : {}),
    ...(damageTypes.length ? { damageTypes } : {}),
  };
  const base: WindowContext = {
    ...(d.source !== undefined ? { actor: d.source } : {}),
    target: d.target,
    ...(d.action !== undefined ? { action: d.action } : {}),
    event: mergedEvent,
  };
  const incoming: WindowContext = { ...base, damage: total };
  openWindowIn(draft, session, 'beforeDamage', incoming, out);
  if (draft.entities[d.target]?.life.state === 'dead') return 0;
  const wasUp = t.hp.current > 0;
  const from = out.length;
  let groups = incoming.halveDamage ? halve(d.groups) : d.groups;
  let remReduce = Math.max(0, incoming.reduceDamage ?? 0);
  if (remReduce > 0) {
    groups = groups.map((g) => {
      const sub = Math.min(g.amount, remReduce);
      remReduce -= sub;
      return { ...g, amount: g.amount - sub };
    });
  }
  const buffered: DamageGroup[] = [];
  if (between && draft.entities[d.target]) {
    const prev = session.packet;
    session.packet = {
      applied: false,
      target: d.target,
      halveDamage: incoming.halveDamage,
      ...(remReduce > 0 ? { reduceDamage: remReduce } : {}),
      ...(d.source !== undefined ? { source: d.source } : {}),
      buffer: buffered,
    };
    try {
      between();
    } finally {
      session.packet = prev;
    }
  }
  const allGroups = buffered.length > 0 ? [...groups, ...buffered] : groups;
  if (draft.entities[d.target] && allGroups.length > 0) {
    const allTypes = allGroups.filter((g) => g.amount > 0).map((g) => g.type);
    const batchEvent: EvalEvent = { ...mergedEvent, ...(allTypes.length ? { damageTypes: allTypes } : {}) };
    applyDamageBatch(
      draft,
      d.target,
      {
        items: allGroups,
        crit: d.crit,
        ...(d.source !== undefined ? { source: d.source } : {}),
      },
      content,
      out,
      batchEvent,
      session.hooks(),
    );
  }
  const mid = out.length;
  afterEvents(draft, session, from, mid, out);
  let dealt = 0;
  for (let i = from; i < out.length; i++) {
    const ev = out[i];
    if (ev?.t === 'damage' && ev.target === d.target) dealt += ev.amount;
  }
  if (!draft.entities[d.target]) return dealt;
  if (dealt > 0) {
    if (d.action === 'vampireBite' && d.source) applyHealing(draft, d.source, dealt, session.content, out, d.source);
    const roles = { ...(d.source !== undefined ? { attacker: d.source, source: d.source } : {}), target: d.target };
    fireTriggers(draft, session, { on: 'damageTaken', who: d.target, as: 'target', roles, event: mergedEvent }, out);
    if (d.source !== undefined && d.source !== d.target) {
      fireTriggers(draft, session, { on: 'damageDealt', who: d.source, as: 'actor', roles, event: mergedEvent }, out);
    }
  }
  openWindowIn(draft, session, 'afterDamage', { ...base, damage: dealt }, out);
  if (incoming.deflected && damageTypes[0] && total > 0 && !dealt && allGroups.every((g) => g.amount === 0))
    redirectAttack(draft, session, t, incoming, damageTypes[0], out);
  const now = draft.entities[d.target];
  if (wasUp && now && now.hp.current <= 0) {
    if (now.life.state === 'dead' && now.templateId === 'abyssalBalorOverlord') deathThroes(draft, session, now, out);
    searingVengeance(draft, session, now, out);
    if (now.hp.current <= 0) openWindowIn(draft, session, 'reducedToZero', { ...base, damage: dealt }, out);
    if (d.source !== undefined && d.source !== d.target) {
      fireTriggers(
        draft,
        session,
        { on: 'reducedToZero', who: d.source, as: 'actor', roles: { target: d.target, attacker: d.source } },
        out,
      );
    }
  }
  return dealt;
}

/**
 * Обработчик эффекта `damage` в конвейере: урон в пакете `between` (та же цель и источник) — сразу, остальной —
 * отдельным пакетом `dealDamage` с окнами.
 */
export function damageHook(session: Session): DamageHook {
  return (draft, p, ctx, content, out) => {
    const cur = session.packet;
    if (cur && cur.target === p.target && cur.source === p.source) {
      let amt = cur.halveDamage ? Math.floor(p.amount / 2) : p.amount;
      if (cur.reduceDamage && cur.reduceDamage > 0) {
        const sub = Math.min(amt, cur.reduceDamage);
        amt -= sub;
        cur.reduceDamage -= sub;
      }
      if (cur.buffer) {
        cur.buffer.push({ type: p.type, amount: amt, parts: p.parts });
        return;
      }
      const amount = applyDamage(
        draft,
        p.target,
        {
          secondary: cur.applied,
          amount: amt,
          type: p.type,
          crit: p.crit,
          parts: p.parts,
          ...(p.source !== undefined ? { source: p.source } : {}),
        },
        content,
        out,
        ctx.event,
        session.hooks(),
      );
      cur.applied ||= amount > 0;
      return;
    }
    dealDamage(
      draft,
      session,
      {
        ...(p.source !== undefined ? { source: p.source } : {}),
        target: p.target,
        groups: [{ type: p.type, amount: p.amount, parts: p.parts }],
        crit: p.crit,
        ...(ctx.event ? { event: ctx.event } : {}),
        ...(ctx.event?.action !== undefined ? { action: ctx.event.action } : {}),
      },
      out,
    );
  };
}
