/**
 * Мастерство оружия 2024 (SRD 5.2.1 «Weapon Mastery Properties», `06_equipment.md`). Действует, если вид оружия
 * есть в `CreatureTemplate.weaponMasteries` атакующего. Статусы — по соглашению пакетов контента: `sapped`,
 * `vexed`, `slowed`, `prone`.
 *
 * - Sap — попадание: `sapped` (помеха на следующую атаку цели) до начала следующего хода атакующего.
 * - Vex — попадание с уроном: `vexed` (преимущество атакующего на следующую атаку по цели) до конца его следующего
 *   хода.
 * - Slow — попадание с уроном: `slowed` (−3 м скорости) до начала следующего хода атакующего; от нескольких
 *   источников не суммируется (один экземпляр статуса действует).
 * - Topple — попадание: спасбросок Телосложения, Сл 8 + мод характеристики атаки + БМ; провал — Prone.
 * - Push — попадание: цель не больше Large отталкивается на 3 м прямо от атакующего (принудительное перемещение:
 *   без атак по возможности, вход в поверхности срабатывает). Опциональные эффекты учитывают masteryPolicy.
 * - Graze — промах: урон типа оружия, равный моду характеристики атаки (если он > 0), — пакетом `dealDamage` (окна
 *   урона, триггеры).
 * - Cleave — попадание рукопашной: раз в ход ещё одна атака тем же оружием по другому врагу в 1,5 м от первой цели
 *   и в досягаемости; урон без положительного мода. Решение: цель выбирается автоматически — ближайший к
 *   атакующему подходящий враг (затем по id).
 * - Nick — экономика: дополнительная атака Light этим оружием делается в рамках действия «Атака» (`declare.ts`).
 */
import { activeStatusIds, relationOf, SIZE_ORDER } from '../conditions/predicates';
import { abilityMod } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { creatureDistance } from '../spatial/footprint';
import { applyStatus } from '../statuses/apply';
import type { Ability, EntityId } from '../types/core';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { GameState } from '../types/state';
import { dealDamage } from './damage';
import type { WeaponUse } from './declare';
import { hasMastery } from './declare';
import { addUsage, usageOf } from './economy';
import { runEffects } from './run';
import type { Session } from './session';
import { EPS, reachOf } from './targets';

/** Отталкивание Push, м (10 фт). */
export const PUSH_DISTANCE = 3;
/** Радиус выбора второй цели Cleave от первой, м (5 фт). */
export const CLEAVE_RADIUS = 1.5;

export interface MasteryInput {
  attacker: EntityId;
  target: EntityId;
  weapon: WeaponUse;
  roll: RollBreakdown;
  hit: boolean;
  /** Урон, нанесённый цели атакой (после сопротивлений). */
  dealt: number;
  ability: Ability;
  melee: boolean;
  event: { action?: string };
}

/** Атака Cleave (передаёт `attack.ts`, чтобы не было циклической зависимости модулей). */
export type CleaveAttack = (draft: GameState, attacker: EntityId, target: EntityId, weapon: WeaponUse) => void;

/** Вторая цель Cleave: живой враг в 1,5 м от первой цели и в досягаемости атакующего, ближайший к атакующему. */
export function cleaveTarget(
  state: GameState,
  session: Session,
  attacker: EntityId,
  first: EntityId,
): EntityId | undefined {
  const a = state.entities[attacker];
  const f = state.entities[first];
  if (!a || !f) return undefined;
  if (isBanished(state, a, session.content) || isEnclosedSphere(state, a, session.content)) return undefined;
  const reach = reachOf(state, a, session.content);
  const options = Object.values(state.entities)
    .filter(
      (x) =>
        x.id !== attacker &&
        x.id !== first &&
        x.life.state !== 'dead' &&
        !isBanished(state, x, session.content) &&
        !isEnclosedSphere(state, x, session.content) &&
        relationOf(a, x) === 'enemy' &&
        creatureDistance(x, f) <= CLEAVE_RADIUS + EPS &&
        creatureDistance(a, x) <= reach + EPS,
    )
    .sort((x, y) => creatureDistance(a, x) - creatureDistance(a, y) || (x.id < y.id ? -1 : 1));
  return options[0]?.id;
}

/** Эффект мастерства оружия после попадания или промаха. МУТИРУЕТ `draft`. */
export function applyMastery(
  draft: GameState,
  session: Session,
  m: MasteryInput,
  cleave: CleaveAttack,
  out: GameEvent[],
): void {
  const content = session.content;
  const a = draft.entities[m.attacker];
  const t = draft.entities[m.target];
  const w = m.weapon.def?.weapon;
  if (!a || !t || !w || !hasMastery(a, m.weapon.def, content)) return;
  const skip = (id: 'cleave' | 'topple' | 'push' | 'graze') =>
    a.masteryPolicy === 'skip' || (typeof a.masteryPolicy === 'object' && a.masteryPolicy[id] === 'skip');
  const roles = { self: a.id, source: a.id, target: t.id };
  const opts = { sourceId: a.id, roles };
  const alive = t.life.state !== 'dead';
  const tactic = m.event.action;
  switch (
    tactic === 'tacticalPush'
      ? 'push'
      : tactic === 'tacticalSlow'
        ? 'slow'
        : tactic === 'tacticalSap'
          ? 'sap'
          : w.mastery
  ) {
    case 'sap':
      if (m.hit && alive && content.statuses.sapped) {
        applyStatus(
          draft,
          t.id,
          'sapped',
          { ...opts, duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
          content,
          out,
        );
      }
      return;
    case 'vex':
      if (m.hit && m.dealt > 0 && alive && content.statuses.vexed) {
        applyStatus(
          draft,
          t.id,
          'vexed',
          { ...opts, duration: { until: 'endOfTurn', whose: 'self', which: 'next' } },
          content,
          out,
        );
      }
      return;
    case 'slow':
      if (m.hit && m.dealt > 0 && alive && content.statuses.slowed) {
        applyStatus(
          draft,
          t.id,
          'slowed',
          { ...opts, duration: { until: 'startOfTurn', whose: 'self', which: 'next' } },
          content,
          out,
        );
      }
      return;
    case 'topple':
      if (skip('topple')) return;
      if (m.hit && alive && content.statuses.prone && !activeStatusIds(t, content).has('prone')) {
        runEffects(
          draft,
          session,
          [
            {
              e: 'save',
              who: 'target',
              ability: 'con',
              dc: { formula: 'weaponMastery' },
              onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
            },
          ],
          { roles, attackAbility: m.ability, ...(m.event.action ? { event: { action: m.event.action } } : {}) },
          out,
        );
      }
      return;
    case 'push':
      if (skip('push')) return;
      if (m.hit && alive && SIZE_ORDER.indexOf(t.size) <= SIZE_ORDER.indexOf('large')) {
        runEffects(
          draft,
          session,
          [{ e: 'move', who: 'target', kind: 'push', d: { m: PUSH_DISTANCE }, from: 'self' }],
          { roles },
          out,
        );
      }
      return;
    case 'graze': {
      if (m.hit || !alive || skip('graze')) return;
      const conditions = activeStatusIds(t, content, draft);
      if (['asleep', 'sleep', 'unconscious', 'charmed'].some((id) => conditions.has(id))) return;
      const mod = abilityMod(abilityScore(draft, a.id, content, m.ability));
      if (mod <= 0) return;
      dealDamage(
        draft,
        session,
        {
          source: a.id,
          target: t.id,
          groups: [
            { type: w.damageType, amount: mod, parts: [{ dice: '', rolls: [], bonus: mod, type: w.damageType }] },
          ],
          crit: false,
          event: { ...m.event, outcome: 'miss' },
          ...(m.event.action !== undefined ? { action: m.event.action } : {}),
        },
        out,
      );
      return;
    }
    case 'cleave': {
      if (!m.hit || !m.melee || skip('cleave') || usageOf(a, 'turn', 'mastery:cleave') > 0) return;
      const second = cleaveTarget(draft, session, a.id, t.id);
      if (second === undefined) return;
      addUsage(a, 'turn', 'mastery:cleave');
      cleave(draft, a.id, second, m.weapon);
      return;
    }
    case 'nick':
      return;
  }
}
