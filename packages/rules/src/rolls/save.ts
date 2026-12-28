import { interruptTimeStop } from '../combat/timeStop';
import type { EffectHooks } from '../effects/context';
import { resistanceOf } from '../effects/life';
import { emit } from '../events/emit';
import { evaluateValue } from '../math/values';
import { addUsage, usageOf } from '../pipeline/economy';
import { ask, cloneState } from '../pipeline/session';
import { featuresOf } from '../queries/creature';
import { parseDice } from '../rng/dice';
import { isImmune } from '../statuses/apply';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ContentBundle, Effect } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent, RollBreakdown } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { type D20TestParams, d20Test } from './d20';

const HARD_CONTROL_IMPLIES = new Set([
  'incapacitated',
  'paralyzed',
  'stunned',
  'unconscious',
  'petrified',
  'charmed',
  'frightened',
  'restrained',
  'blinded',
]);

const HIGH_VALUE_SAVE_ACTIONS = new Set([
  'disintegrate',
  'harm',
  'chainLightning',
  'circleOfDeath',
  'sunbeam',
  'sunbeamRepeat',
  'banishingSmite',
  'fleshToStone',
  'fingerOfDeath',
  'powerWordStun',
  'divineWord',
  'feeblemind',
  'befuddlement',
  'relentlessRage',
]);

const HIGH_VALUE_STATUS_IDS = new Set([
  'banished',
  'banishingSmite',
  'harmReduction',
  'holdPerson',
  'dominatePerson',
  'dominateMonster',
  'eyebiteAsleep',
  'eyebitePanicked',
  'ottoIrresistibleDance',
  'fleshToStone',
  'mentalPrison',
  'abjured',
  'hypnoticPattern',
  'sunbeamBlindness',
  'holyBurstBlindness',
]);

function flattenFailEffects(list: readonly Effect[] | undefined, out: Effect[] = []): Effect[] {
  if (!list) return out;
  for (const e of list) {
    out.push(e);
    if (e.e === 'if') {
      flattenFailEffects(e.then, out);
      flattenFailEffects(e.else, out);
    } else if (e.e === 'chance') {
      flattenFailEffects(e.then, out);
    }
  }
  return out;
}

export function saveConditions(
  content: ContentBundle,
  effects: readonly Effect[] | undefined,
  initial: string[] = [],
): string[] {
  const ids = new Set(initial);
  for (const effect of flattenFailEffects(effects)) if (effect.e === 'applyStatus') ids.add(effect.status);
  for (const id of ids) for (const implied of content.statuses[id]?.implies ?? []) ids.add(implied);
  return [...ids];
}

function isHardControlStatus(statusId: string, content: ContentBundle): boolean {
  if (HIGH_VALUE_STATUS_IDS.has(statusId)) return true;
  const implies = content.statuses[statusId]?.implies ?? [];
  return implies.some((c) => HARD_CONTROL_IMPLIES.has(c));
}

function maxAchievableWithIndomitable(roll: RollBreakdown, fighterLevel: number): number {
  let maxMods = fighterLevel;
  for (const m of roll.mods) {
    if (m.dice) {
      if (m.value < 0 && !m.dice.startsWith('-')) {
        maxMods -= 1;
        continue;
      }
      try {
        const maxDie = parseDice(m.dice).reduce((s, t) => s + (t.count > 0 ? t.count * t.sides : t.count) + t.bonus, 0);
        maxMods += Math.max(m.value, maxDie);
      } catch {
        maxMods += m.value;
      }
    } else {
      maxMods += m.value;
    }
  }
  return 20 + maxMods;
}

function aiWorthSpendingSave(
  draft: GameState,
  actor: Creature,
  params: D20TestParams & { kind: 'save' | 'concentration' | 'deathSave'; source?: EntityId },
  roll: RollBreakdown,
  res: 'legendaryResistance' | 'indomitable' | 'disciplinedSurvivor',
  content: ContentBundle,
): boolean {
  if (params.kind === 'deathSave') return true;
  if (res === 'indomitable' && roll.target?.kind === 'DC') {
    const fighterLevel = actor.classes.find((c) => c.classId === 'fighter')?.level ?? 0;
    if (maxAchievableWithIndomitable(roll, fighterLevel) < roll.target.value) return false;
  }
  const hpMax = Math.max(1, actor.hp.max);
  const hpRatio = actor.hp.current / hpMax;
  if (params.kind === 'concentration') {
    const concId = actor.concentration?.actionId;
    const concLevel = concId ? (content.actions[concId]?.spell?.level ?? 0) : 0;
    return concLevel >= 3 || hpRatio <= 0.4;
  }
  const actionId = params.event?.action;
  const def = actionId ? content.actions[actionId] : undefined;
  const effects: Effect[] = [];
  if (def?.outcomes.onSaveFail) flattenFailEffects(def.outcomes.onSaveFail, effects);
  if (effects.length === 0 && actionId) {
    const hz = content.hazards[actionId];
    if (hz) {
      for (const branch of [hz.onEnter, hz.onTurnStart, hz.onTurnEnd]) {
        for (const e of branch ?? []) {
          if (e.e === 'save') flattenFailEffects(e.onFail, effects);
        }
      }
    }
  }
  if (!effects.length)
    for (const e of def?.outcomes.onHit ?? []) if (e.e === 'save') flattenFailEffects(e.onFail, effects);
  let harmful = false;
  const slotLevel = params.event?.slotLevel ?? def?.spell?.level;
  let estDmg = 0;
  let hardControl = false;
  for (const e of effects) {
    if (e.e === 'applyStatus' && e.to !== 'self') {
      const status = content.statuses[e.status];
      if (status && isImmune(draft, actor.id, status, content)) continue;
      harmful = true;
      if (isHardControlStatus(e.status, content)) hardControl = true;
    }
    if (
      e.e === 'damage' &&
      e.to !== 'self' &&
      e.type !== 'weapon' &&
      !resistanceOf(draft, actor.id, e.type, content, params.source, params.event).immune
    ) {
      harmful = true;
      try {
        estDmg += evaluateValue(e.amount, {
          state: draft,
          content,
          roles: {
            ...(params.source !== undefined ? { self: params.source, source: params.source } : {}),
            target: actor.id,
          },
          ...(slotLevel !== undefined ? { slotLevel } : {}),
        });
      } catch {
        // Ignore unresolvable preview expression (e.g. weaponDamage without weapon context).
      }
    }
  }
  if (!harmful && effects.length && effects.every((e) => e.e === 'damage' || e.e === 'applyStatus')) return false;
  if (def?.spell?.level === 0) {
    return estDmg > 0 && actor.hp.current <= Math.max(15, hpMax * 0.25);
  }
  if (hardControl || (actionId !== undefined && HIGH_VALUE_SAVE_ACTIONS.has(actionId))) return true;
  if (estDmg >= hpMax * 0.25 || (estDmg > 0 && estDmg >= actor.hp.current)) return true;
  if (hpRatio <= 0.35 && estDmg > 0) return true;
  if (!def?.spell && def?.limits !== undefined && (actor.resources.legendaryActions?.max ?? 0) > 0) return true;
  if (def?.spell && (slotLevel ?? 0) >= 4) return true;
  return false;
}

/** Snapshot the initial save before a reaction can mutate it. The caller branches on the final roll. */
export function rollSave(
  draft: GameState,
  params: D20TestParams & { kind: 'save' | 'concentration' | 'deathSave'; source?: EntityId },
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): RollBreakdown {
  const { source, who, event } = params;
  interruptTimeStop(draft, source, who);
  const roll = d20Test(draft, params, content, hooks?.session, out);
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  endStatusesOnEvent(
    draft,
    who,
    'saveRolled',
    { as: 'actor', ...(source !== undefined ? { roles: { source } } : {}), ...(event ? { event } : {}) },
    content,
    out,
  );
  hooks?.afterRoll?.(
    draft,
    { actor: source, target: who, action: event?.action, slotLevel: event?.slotLevel, roll, event },
    out,
  );
  const actor = draft.entities[who];
  if (
    !actor ||
    (actor.life.state !== 'alive' && !(params.kind === 'deathSave' && actor.life.state === 'downed')) ||
    (roll.outcome !== 'failure' && roll.outcome !== 'critFailure')
  )
    return roll;
  // Ordinary after-roll reactions get the first chance to rescue a failed save.
  if (
    params.kind === 'save' &&
    params.ability &&
    ['int', 'wis', 'cha'].includes(params.ability) &&
    featuresOf(actor, content).includes('mageSlayer') &&
    !usageOf(actor, 'shortRest', 'mageSlayer')
  ) {
    const policy = actor.reactionPolicy.mageSlayer ?? 'ask';
    if (
      policy === 'auto' ||
      (policy === 'ask' &&
        (actor.controller === 'ai' ||
          (hooks?.session &&
            ask(
              draft,
              hooks.session,
              {
                who,
                reaction: 'mageSlayer',
                window: 'afterRoll',
                trigger: { actor: source, target: who, action: event?.action, roll: cloneState(roll) },
              },
              out,
            ).accept)))
    ) {
      addUsage(actor, 'shortRest', 'mageSlayer');
      roll.auto = 'success';
      roll.outcome = 'success';
      emit(draft, out, { t: 'reactionUsed', who, reaction: 'mageSlayer' });
      emit(draft, out, { t: 'roll', roll: cloneState(roll) });
      return roll;
    }
  }
  for (const res of ['legendaryResistance', 'indomitable', 'disciplinedSurvivor'] as const) {
    const survivor = res === 'disciplinedSurvivor';
    if (survivor ? !featuresOf(actor, content).includes(res) : params.kind === 'deathSave') continue;
    const pool = survivor ? 'focus' : res;
    const charges = actor.resources[pool];
    if (!charges || charges.current <= 0 || (res !== 'legendaryResistance' && roll.auto)) continue;
    const policy = actor.reactionPolicy?.[res] ?? 'ask';
    if (policy === 'off') continue;
    if (actor.controller !== 'ai') {
      if (policy === 'ask') {
        if (!hooks?.session) continue;
        const decision = ask(
          draft,
          hooks.session,
          {
            who,
            reaction: res,
            window: 'afterRoll',
            trigger: {
              ...(source !== undefined ? { actor: source } : {}),
              target: who,
              ...(event?.action !== undefined ? { action: event.action } : {}),
              roll: cloneState(roll),
            },
          },
          out,
        );
        if (!decision.accept) continue;
      }
    } else if (policy === 'ask' && !aiWorthSpendingSave(draft, actor, params, roll, res, content)) {
      continue;
    }
    charges.current--;
    if (survivor) emit(draft, out, { t: 'reactionUsed', who, reaction: 'disciplinedSurvivor' });
    emit(draft, out, { t: 'resource', who, res: pool, delta: -1 });
    if (res === 'legendaryResistance') {
      roll.auto = 'success';
      roll.outcome = 'success';
      // P1-11: keep only the original failed roll; LR success is recorded by the resource event.
      return roll;
    }
    const level = actor.classes.find((c) => c.classId === 'fighter')?.level ?? 0;
    const retry = d20Test(
      draft,
      survivor
        ? params
        : {
            ...params,
            mods: [...(params.mods ?? []), { label: content.features.indomitable?.name ?? res, value: level }],
          },
      content,
      hooks?.session,
      out,
    );
    emit(draft, out, { t: 'roll', roll: cloneState(retry) });
    endStatusesOnEvent(
      draft,
      who,
      'saveRolled',
      { as: 'actor', ...(source !== undefined ? { roles: { source } } : {}), ...(event ? { event } : {}) },
      content,
      out,
    );
    hooks?.afterRoll?.(
      draft,
      { actor: source, target: who, action: event?.action, slotLevel: event?.slotLevel, roll: retry, event },
      out,
    );
    return retry;
  }
  return roll;
}
