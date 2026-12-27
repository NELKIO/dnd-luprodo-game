import { charmedBy, relationOf } from '../conditions/predicates';
import { emit } from '../events/emit';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { martialArtsDie } from '../queries/creature';
import { creatureDistance } from '../spatial/footprint';
import { wallBlocks } from '../spatial/walls';
import type { Effect } from '../types/content';
import type { DamageType } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { chooseFeature, sees } from './decisions';
import { spend } from './economy';
import { runEffects } from './run';
import type { Session, WindowContext } from './session';
import { EPS } from './targets';

export function redirectAttack(
  s: GameState,
  session: Session,
  monk: Creature,
  incoming: WindowContext,
  type: DamageType,
  out: GameEvent[],
) {
  const attack = incoming.event?.attack;
  if (!attack || !monk.resources.focus?.current || monk.life.state !== 'alive') return;
  const distance = attack.range === 'melee' ? 1.5 : 18;
  const targets = Object.values(s.entities)
    .filter(
      (t) =>
        t.life.state === 'alive' &&
        !t.fled &&
        relationOf(monk, t) === 'enemy' &&
        creatureDistance(monk, t) <= distance + EPS &&
        !isBanished(s, t, session.content) &&
        !isEnclosedSphere(s, t, session.content) &&
        !charmedBy(monk, t.id, session.content, s) &&
        sees(s, session, monk, t) &&
        !wallBlocks(s, session.content, monk.pos, t.pos, 'blocksProjectiles'),
    )
    .map((t) => t.id)
    .sort();
  const target = chooseFeature(
    s,
    session,
    monk,
    out,
    {
      reaction: 'deflectRedirect',
      window: 'afterDamage',
      trigger: { actor: incoming.actor, target: monk.id, action: incoming.action, damage: 0 },
    },
    targets,
    incoming.actor && targets.includes(incoming.actor) ? incoming.actor : targets[0],
  );
  if (!target) return;
  spend(s, monk.id, 'focus', 1, undefined, out);
  emit(s, out, { t: 'reactionUsed', who: monk.id, reaction: 'deflectRedirect' });
  const dice = martialArtsDie(monk).replace(/^1/, '2');
  runEffects(
    s,
    session,
    [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: { formula: 'focus' },
        onFail: [{ e: 'damage', type, amount: { sum: [{ dice }, { abilityMod: 'dex' }] } }],
      },
    ],
    { roles: { self: monk.id, source: monk.id, target }, event: { action: 'deflectRedirect' } },
    out,
  );
}

export function openHand(s: GameState, session: Session, monk: Creature, target: Creature, out: GameEvent[]) {
  if (target.life.state !== 'alive' || monk.life.state !== 'alive') return;
  const choice = chooseFeature(
    s,
    session,
    monk,
    out,
    {
      reaction: 'openHandTechnique',
      window: 'onHit',
      trigger: { actor: monk.id, target: target.id, action: 'flurryOfBlows' },
    },
    ['addle', 'push', 'topple'],
    'topple',
  );
  if (!choice) return;
  const effect: Effect =
    choice === 'addle'
      ? {
          e: 'applyStatus',
          to: 'target',
          status: 'addled',
          duration: { until: 'startOfTurn', whose: 'target', which: 'next' },
        }
      : {
          e: 'save',
          who: 'target',
          ability: choice === 'push' ? 'str' : 'dex',
          dc: { formula: 'focus' },
          onFail: [
            choice === 'push'
              ? { e: 'move', who: 'target', from: 'self', kind: 'push', d: { m: 4.5 } }
              : { e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' },
          ],
        };
  emit(s, out, { t: 'reactionUsed', who: monk.id, reaction: 'openHandTechnique' });
  runEffects(
    s,
    session,
    [effect],
    { roles: { self: monk.id, target: target.id }, event: { action: 'openHandTechnique' } },
    out,
  );
}
