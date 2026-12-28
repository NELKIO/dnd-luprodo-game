/**
 * Исполнитель эффектов (документ 11 §5): закрытый union → обработчики `effects/handlers/*`.
 * Эффекты исполняются по порядку на черновике состояния; события пишутся в `out` с `seq`.
 * `attack`, `useAction`, `summon`, `adjustRoll` требуют конвейера действий (A4) — через `ctx.hooks`.
 */
import { emit } from '../events/emit';
import { evaluateValue } from '../math/values';
import type { ContentBundle, Effect } from '../types/content';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { type EffectContext, subjectOf, valueContext } from './context';
import { applyStatusEffect } from './handlers/applyStatus';
import { attackEffect } from './handlers/attack';
import { chanceEffect } from './handlers/chance';
import { damageEffect } from './handlers/damage';
import { endConcentrationEffect } from './handlers/endConcentration';
import { grantActionEffect } from './handlers/grantAction';
import { hazardEffect } from './handlers/hazard';
import { healEffect } from './handlers/heal';
import { ifEffect } from './handlers/if';
import { moveEffect } from './handlers/move';
import { ninthEffect } from './handlers/ninth';
import { removeStatusEffect } from './handlers/removeStatus';
import { resourceEffect } from './handlers/resource';
import { saveEffect } from './handlers/save';
import { setFlagEffect } from './handlers/setFlag';
import { tempHpEffect } from './handlers/tempHp';
import { killCreature } from './life';

function needsPipeline(e: Effect['e']): Error {
  return new Error(`rules.error.effectNeedsPipeline: ${e}`);
}

export function executeEffect(
  draft: GameState,
  effect: Effect,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  switch (effect.e) {
    case 'damage':
      damageEffect(draft, effect, ctx, content, out);
      return;
    case 'revive':
    case 'heal':
      healEffect(draft, effect, ctx, content, out);
      return;
    case 'tempHp':
      tempHpEffect(draft, effect, ctx, content, out);
      return;
    case 'applyStatus':
      applyStatusEffect(draft, effect, ctx, content, out);
      return;
    case 'removeStatus':
      removeStatusEffect(draft, effect, ctx, content, out);
      return;
    case 'save':
      saveEffect(draft, effect, ctx, content, out);
      return;
    case 'move':
      if (moveEffect(draft, effect, ctx, content, out) && effect.onMove)
        executeEffects(draft, effect.onMove, ctx, content, out);
      return;
    case 'attack':
      attackEffect(draft, effect, ctx, content, out);
      return;
    case 'resource':
      resourceEffect(draft, effect, ctx, content, out);
      return;
    case 'hazard':
      hazardEffect(draft, effect, ctx, content, out);
      return;
    case 'grantAction':
      grantActionEffect(draft, effect, ctx, content, out);
      return;
    case 'endConcentration':
      endConcentrationEffect(draft, effect, ctx, content, out);
      return;
    case 'extraTurns':
    case 'powerWordKill':
    case 'powerWordHeal':
    case 'massHeal':
    case 'partyRestoration':
      ninthEffect(draft, effect, ctx, content, out);
      return;
    case 'kill':
      killCreature(draft, subjectOf(ctx, effect.who, 'target'), content, out);
      return;
    case 'setFlag':
      setFlagEffect(draft, effect, ctx, content, out);
      return;
    case 'if':
      ifEffect(draft, effect, ctx, content, out);
      return;
    case 'chance':
      chanceEffect(draft, effect, ctx, content, out);
      return;
    case 'useAction': {
      const hook = ctx.hooks?.useAction;
      if (!hook) throw needsPipeline(effect.e);
      hook(draft, effect, ctx, content, out);
      return;
    }
    case 'summon': {
      const hook = ctx.hooks?.summon;
      if (!hook) throw needsPipeline(effect.e);
      hook(draft, effect, ctx, content, out);
      return;
    }
    case 'modifyWindow':
      if (!ctx.window) throw needsPipeline(effect.e);
      if (effect.op === 'interrupt') ctx.window.interrupted = true;
      else if (effect.op === 'disadvantage') ctx.window.disadvantage = true;
      else if (effect.op === 'addAC')
        ctx.window.acBonus =
          (ctx.window.acBonus ?? 0) + evaluateValue(effect.amount ?? 0, valueContext(draft, content, ctx), draft.rng);
      else if (effect.op === 'reduceDamage') {
        if (effect.fromResource !== undefined) {
          const who = subjectOf(ctx, 'self', 'self');
          const r = draft.entities[who]?.resources[effect.fromResource];
          if (r && r.current > 0) {
            const baseIncoming = ctx.window.halveDamage
              ? Math.floor((ctx.window.damage ?? 0) / 2)
              : (ctx.window.damage ?? 0);
            const remaining = Math.max(0, baseIncoming - (ctx.window.reduceDamage ?? 0));
            const cap =
              effect.amount !== undefined
                ? Math.max(0, evaluateValue(effect.amount, valueContext(draft, content, ctx), draft.rng))
                : r.current;
            const absorbed = Math.min(remaining, r.current, cap);
            if (absorbed > 0) {
              r.current -= absorbed;
              emit(draft, out, { t: 'resource', who, res: effect.fromResource, delta: -absorbed });
              ctx.window.reduceDamage = (ctx.window.reduceDamage ?? 0) + absorbed;
            }
          }
        } else {
          const reduced =
            effect.amount !== undefined
              ? Math.max(0, evaluateValue(effect.amount, valueContext(draft, content, ctx), draft.rng))
              : 0;
          ctx.window.reduceDamage = (ctx.window.reduceDamage ?? 0) + reduced;
        }
      } else ctx.window.halveDamage = true;
      return;
    case 'adjustRoll': {
      const hook = ctx.hooks?.adjustRoll;
      if (!hook) throw needsPipeline(effect.e);
      hook(draft, effect, ctx, content, out);
      return;
    }
  }
}

/** Исполняет эффекты по порядку. МУТИРУЕТ `draft` (в т.ч. `rng`, `seq`), дописывает события в `out`. */
export function executeEffects(
  draft: GameState,
  effects: readonly Effect[],
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  for (const effect of effects) executeEffect(draft, effect, ctx, content, out);
}
