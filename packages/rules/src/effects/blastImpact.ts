/**
 * Special HP / 0 HP rules for Wave 2B (`harm`, `disintegrate`) and Barbarian L11 `relentlessRage`.
 * Kept separate from `life.ts` (and without importing `life.ts`) to avoid circular dependencies.
 */
import { despawnSummon } from '../combat/summons';
import type { EvalEvent } from '../conditions/evaluate';
import { emit } from '../events/emit';
import { chooseFeature } from '../pipeline/decisions';
import { addUsage, spend, usageOf } from '../pipeline/economy';
import { featuresOf } from '../queries/creature';
import { rollSave } from '../rolls/save';
import { applyStatus, removeStatuses } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import type { EffectHooks } from './context';

/** Harm reduces maximum HP (minimum 1) until a long rest, not current damage. */
export function applyHarmReduction(
  draft: GameState,
  c: Creature,
  totalAmount: number,
  sourceId: EntityId | undefined,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (totalAmount <= 0 || c.life.state === 'dead' || !content.statuses.harmReduction) return;
  const reduction = Math.min(totalAmount, Math.max(0, c.hp.max - 1));
  if (reduction <= 0) return;
  const instId = applyStatus(
    draft,
    c.id,
    'harmReduction',
    {
      sourceId: sourceId ?? c.id,
      duration: { untilRest: 'long' },
      params: { reduction, instantaneous: true },
    },
    content,
    out,
  );
  if (!instId) return;
  c.hp.max -= reduction;
  if (c.hp.current > c.hp.max) c.hp.current = c.hp.max;
}

function disintegrateCreature(draft: GameState, c: Creature, content: ContentBundle, out: GameEvent[]): void {
  if (c.life.state === 'dead') return;
  removeStatuses(draft, c.id, 'wildShape', content, out);
  removeStatuses(draft, c.id, 'polymorph', content, out);
  endConcentration(draft, c.id, content, out);
  if (content.statuses.disintegrated) {
    applyStatus(draft, c.id, 'disintegrated', { sourceId: c.id, duration: 'permanent' }, content, out);
  }
  c.life.state = 'dead';
  emit(draft, out, { t: 'life', who: c.id, state: 'dead' });
  for (const x of Object.values(draft.entities)) {
    if (x.summon?.ownerId === c.id && x.summon.sourceAction !== 'fingerOfDeath')
      despawnSummon(draft, x.id, content, out);
  }
  if (c.summon) despawnSummon(draft, c.id, content, out);
}

/**
 * Handles dropping to 0 HP (and `disintegrate` hitting a creature already at 0 HP).
 * Returns `true` when the caller must skip normal `dropToZero` (saved by `relentlessRage` or killed by `disintegrate`).
 */
export function resolveZeroHpDamage(
  draft: GameState,
  c: Creature,
  overflow: number,
  content: ContentBundle,
  out: GameEvent[],
  event?: EvalEvent,
  hooks?: EffectHooks,
): boolean {
  if (c.life.state === 'dead') return true;
  if (
    c.life.state === 'alive' &&
    overflow < c.hp.max &&
    featuresOf(c, content).includes('boonOfRecovery') &&
    !usageOf(c, 'longRest', 'boonOfRecovery') &&
    (hooks?.session
      ? chooseFeature(
          draft,
          hooks.session,
          c,
          out,
          { window: 'reducedToZero', reaction: 'boonOfRecovery', trigger: { target: c.id } },
          ['lastStand'],
        )
      : c.reactionPolicy.boonOfRecovery !== 'off')
  ) {
    addUsage(c, 'longRest', 'boonOfRecovery');
    c.hp.current = Math.min(c.hp.max, 1 + Math.floor(c.hp.max / 2));
    emit(draft, out, { t: 'healed', target: c.id, amount: c.hp.current - 1 });
    return true;
  }
  if (
    c.life.state === 'alive' &&
    overflow < c.hp.max &&
    c.features.includes('undyingSentinel') &&
    !usageOf(c, 'longRest', 'undyingSentinel')
  ) {
    const level = c.classes.find((cl) => cl.classId === 'paladin')?.level ?? 0;
    if (level) {
      addUsage(c, 'longRest', 'undyingSentinel');
      c.hp.current = Math.min(c.hp.max, 3 * level);
      emit(draft, out, { t: 'healed', target: c.id, amount: c.hp.current });
      return true;
    }
  }
  const barbLevel = c.classes.find((cl) => cl.classId === 'barbarian')?.level ?? 0;
  const canRelentless =
    c.life.state === 'alive' &&
    overflow < c.hp.max &&
    barbLevel > 0 &&
    c.statuses.some((s) => s.statusId === 'rage') &&
    (c.features.includes('relentlessRage') || featuresOf(c, content).includes('relentlessRage'));
  if (canRelentless) {
    const dc = 10 + usageOf(c, 'shortRest', 'relentlessRage') * 5;
    const roll = rollSave(
      draft,
      {
        kind: 'save',
        who: c.id,
        ability: 'con',
        target: { kind: 'DC', value: dc },
        event: { action: 'relentlessRage' },
      },
      content,
      out,
      hooks,
    );
    addUsage(c, 'shortRest', 'relentlessRage');
    if (roll.outcome === 'success' || roll.outcome === 'critSuccess') {
      const restored = Math.max(1, Math.min(c.hp.max, barbLevel * 2));
      c.hp.current = restored;
      emit(draft, out, { t: 'healed', target: c.id, amount: restored });
      return true;
    }
  }
  if (event?.action === 'disintegrate') {
    if (
      c.life.state === 'alive' &&
      overflow < c.hp.max &&
      (c.resources.relentlessEndurance?.current ?? 0) > 0 &&
      featuresOf(c, content).includes('relentlessEndurance')
    ) {
      spend(draft, c.id, 'relentlessEndurance', 1, undefined, out);
      c.hp.current = 1;
      emit(draft, out, { t: 'healed', target: c.id, amount: 1 });
      return true;
    }
    disintegrateCreature(draft, c, content, out);
    return true;
  }
  return false;
}
