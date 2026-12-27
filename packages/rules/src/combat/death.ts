/**
 * Спасброски от смерти и стабилизация (`02_combat.md` §8, SRD 5.2.1 «Death Saving Throws»).
 *
 * - В начале своего хода существо с 0 хитов (`downed`) бросает d20 (Сл 10, без характеристики): 10+ — успех,
 *   натуральная 20 — 1 хит (поднимается), натуральная 1 — два провала. Три успеха — `stable` (счётчики
 *   сбрасываются), три провала — `dead`. Счётчики меняются только через `setDeathSaves`.
 * - Первая помощь (действие Help 2024 на существо с 0 хитов): проверка Мудрости (Медицина) Сл 10 — стабилизация.
 *   Домашнее правило `helpRevivesDowned` (BG3): Help поднимает с 1 хитом без проверки.
 */

import { applyHealing, killCreature, setDeathSaves } from '../effects/life';
import { emit } from '../events/emit';
import { checkRolled } from '../pipeline/saves';
import { cloneState, type Session } from '../pipeline/session';
import { afterRollWindow } from '../pipeline/windows';
import { requireCreature } from '../queries/creature';
import { d20Test } from '../rolls/d20';
import { rollSave } from '../rolls/save';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { GameState } from '../types/state';

/** Сл первой помощи (Медицина). */
export const FIRST_AID_DC = 10;

/** Стабилизация: 0 хитов, счётчики сброшены, больше не бросает спасброски от смерти. */
export function stabilize(draft: GameState, who: EntityId, out: GameEvent[]): void {
  const c = requireCreature(draft, who);
  if (c.life.state !== 'downed') return;
  setDeathSaves(draft, who, 0, 0, out);
  c.life.state = 'stable';
  emit(draft, out, { t: 'life', who, state: 'stable' });
}

/** Спасбросок от смерти (только `downed`). МУТИРУЕТ `draft`; возвращает бросок или `undefined`. */
export function rollDeathSave(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
): RollBreakdown | undefined {
  const c = requireCreature(draft, who);
  if (c.life.state !== 'downed') return undefined;
  const roll = rollSave(draft, { kind: 'deathSave', who }, content, out, session?.hooks());
  const { s, f } = c.life.deathSaves;
  if (roll.outcome === 'critSuccess') {
    applyHealing(draft, who, 1, content, out);
    return roll;
  }
  if (roll.outcome === 'critFailure') setDeathSaves(draft, who, s, f + 2, out);
  else if (roll.outcome === 'success') setDeathSaves(draft, who, s + 1, f, out);
  else setDeathSaves(draft, who, s, f + 1, out);
  if (c.life.deathSaves.f >= 3) killCreature(draft, who, content, out);
  else if (c.life.deathSaves.s >= 3) stabilize(draft, who, out);
  return roll;
}

/**
 * Первая помощь существу с 0 хитов (`downed`). С `helpRevivesDowned` — 1 хит; иначе проверка Мудрости (Медицина)
 * Сл 10 помогающего, успех — стабилизация.
 */
export function firstAid(
  draft: GameState,
  helper: EntityId,
  target: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
): void {
  const t = requireCreature(draft, target);
  if (t.life.state !== 'downed') return;
  if (draft.houseRules.helpRevivesDowned) {
    applyHealing(draft, target, 1, content, out);
    return;
  }
  const roll = d20Test(
    draft,
    { kind: 'check', who: helper, ability: 'wis', skill: 'medicine', target: { kind: 'DC', value: FIRST_AID_DC } },
    content,
    session,
    out,
  );
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  if (session) {
    checkRolled(draft, session, helper, undefined, out);
    afterRollWindow(draft, session, { actor: helper, target, action: 'help', roll }, out);
  } else endStatusesOnEvent(draft, helper, 'checkRolled', { as: 'actor' }, content, out);
  if (roll.outcome === 'success' || roll.outcome === 'critSuccess') stabilize(draft, target, out);
}
