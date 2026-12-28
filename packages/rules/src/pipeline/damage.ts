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
import { type EvalEvent, evaluateCondition } from '../conditions/evaluate';
import { type DamageHook, type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { applyDamage, applyDamageBatch, applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { abilityMod, proficiencyBonus } from '../math/abilities';
import { hasDirectTag } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { characterLevel, creaturePb, featuresOf, hasFeature } from '../queries/creature';
import { rollSave } from '../rolls/save';
import { creatureDistance } from '../spatial/footprint';
import type { ContentBundle, Effect } from '../types/content';
import type { DamageType, EntityId } from '../types/core';
import type { DamagePart, GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { endNightSpirit } from './apex';
import { searingVengeance } from './capstones14';
import { chooseFeature, sees } from './decisions';
import { addUsage, spend, usageOf } from './economy';
import { redirectAttack } from './monk';
import type { Session, WindowContext } from './session';
import { fireTriggers } from './triggers';
import { openWindowIn } from './windows';

// Choose the damage type and recipient together, preserving a single replay decision.
function redirectEnergy(
  s: GameState,
  session: Session,
  c: Creature,
  types: Set<DamageType>,
  source: EntityId | undefined,
  out: GameEvent[],
) {
  const { content } = session;
  if (
    !s.combat ||
    !evaluateCondition({ p: 'canReact', who: 'self' }, { state: s, content, roles: { self: c.id } }, 'fast').ok
  )
    return;
  const options = new Map<string, { type: DamageType; target: Creature }>();
  for (const target of Object.values(s.entities)) {
    if (
      c === target ||
      target.life.state === 'dead' ||
      target.fled ||
      creatureDistance(c, target) > 18 ||
      !sees(s, session, c, target)
    )
      continue;
    for (const type of types) options.set(`${type}:${target.id}`, { type, target });
  }
  const reaction = 'energyRedirection';
  const auto = [...options].find(([, x]) => x.target.faction !== c.faction && x.target.faction !== 'neutral')?.[0];
  if (!auto && (c.controller === 'ai' || c.reactionPolicy[reaction] === 'auto')) return;
  const choice = chooseFeature(
    s,
    session,
    c,
    out,
    { window: 'afterDamage', reaction, trigger: { actor: source, target: c.id } },
    [...options.keys()],
    auto,
  );
  const picked = choice && options.get(choice);
  if (!picked) return;
  const { type, target } = picked;
  spend(s, c.id, 'reaction', 1, undefined, out);
  emit(s, out, { t: 'reactionUsed', who: c.id, reaction, target: target.id });
  const con = abilityMod(abilityScore(s, c.id, content, 'con'));
  const event = { action: reaction };
  const save = rollSave(
    s,
    {
      kind: 'save',
      who: target.id,
      source: c.id,
      ability: 'dex',
      target: { kind: 'DC', value: 8 + creaturePb(c, content) + con },
      event,
    },
    content,
    out,
    session.hooks(),
  );
  if (save.outcome === 'failure' || save.outcome === 'critFailure') {
    const groups = rollGroups(s, content, [{ e: 'damage', type, amount: { sum: [{ dice: '2d12' }, con] } }], {
      roles: { self: c.id, target: target.id },
      event,
    });
    dealDamage(s, session, { source: c.id, target: target.id, groups, crit: false, event }, out);
  }
  endNightSpirit(s, c, content, out);
}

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
  let multiplier = 1;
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
      const assassin = d.source && draft.entities[d.source];
      if (
        session.packet.sneakAttack &&
        draft.combat?.round === 1 &&
        assassin &&
        featuresOf(assassin, content).includes('deathStrike')
      ) {
        const dc =
          8 + proficiencyBonus(characterLevel(assassin)) + abilityMod(abilityScore(draft, assassin.id, content, 'dex'));
        const save = rollSave(
          draft,
          {
            kind: 'save',
            who: d.target,
            against: assassin.id,
            ability: 'con',
            target: { kind: 'DC', value: dc },
            event: { action: 'deathStrike' },
          },
          content,
          out,
          session.hooks(),
        );
        if (save.outcome === 'failure' || save.outcome === 'critFailure') multiplier = 2;
      }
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
        items: multiplier === 1 ? allGroups : allGroups.map((g) => ({ ...g, amount: g.amount * multiplier })),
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
  if (dealt && t.energyResistances && hasFeature(t, 'boonOfEnergyResistance')) {
    const types = new Set<DamageType>();
    for (const ev of out.slice(from, mid))
      if (ev.t === 'damage' && ev.target === t.id && ev.amount > 0 && t.energyResistances.includes(ev.type))
        types.add(ev.type);
    if (types.size) redirectEnergy(draft, session, t, types, d.source, out);
  }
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
