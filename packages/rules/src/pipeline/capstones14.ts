import { activeStatusIds, obscured, relationOf } from '../conditions/predicates';
import { applyHealing } from '../effects/life';
import { abilityMod, toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { pactSlotLevel } from '../queries/creature';
import { spellSaveDc } from '../queries/save';
import { rollDie } from '../rng/dice';
import { rollSave } from '../rolls/save';
import { creatureDistance, distanceToPoint } from '../spatial/footprint';
import { applyStatus, removeStatuses } from '../statuses/apply';
import type { TargetSpec } from '../types/commands';
import type { ActionDef, ContentBundle, Effect, ReactionDef, Reason } from '../types/content';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { addUsage, spend, usageOf } from './economy';
import { runEffects } from './run';
import type { Session } from './session';

const has = (c: Creature, id: string) => c.statuses.some((s) => s.statusId === id);
const near = (a: Creature, b: Creature, ft: number) => creatureDistance(a, b) <= toMeters({ ft }) + 1e-6;
const end = { until: 'endOfTurn', whose: 'self', which: 'current' } as const;
const order = (a: Creature, b: Creature) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const payment: Record<string, [string, number]> = {
  intimidatingPresence: ['rage', 1],
  dragonWings: ['sorceryPoints', 3],
  tranceOfOrder: ['sorceryPoints', 5],
};

/** Resolve alternate payments before both validation and payment; recharging a power isn't casting a spell. */
export function capAction(def: ActionDef, c: Creature, variant?: string, slot?: number): ActionDef {
  const id: string = def.id;
  const fallback = payment[id];
  if (fallback && !c.resources[id]?.current) return { ...def, costs: [{ res: fallback[0], amount: fallback[1] }] };
  if ((id === 'grandCarillon' || id === 'moonlightStep') && !c.resources[id]?.current) {
    const min = id === 'grandCarillon' ? 5 : 2;
    const first = c.resources.spellSlot?.byLevel?.findIndex((n, i) => n > 0 && i >= min - 1) ?? -1;
    return { ...def, costs: [{ res: 'spellSlot', amount: 1, level: slot ?? Math.max(min, first + 1) }] };
  }
  if (id === 'resonantToll' && c.features.includes('grandCarillon') && def.targeting.type === 'creature')
    return {
      ...def,
      targeting: { ...def.targeting, count: 2, distinct: true },
      outcomes: {
        ...def.outcomes,
        onSaveFail: def.outcomes.onSaveFail?.map((e) => (e.e === 'damage' ? { ...e, amount: { dice: '4d8' } } : e)),
      },
    };
  if (id === 'travelAlongTheTree') {
    const group = variant === 'group';
    return {
      ...def,
      economy: has(c, 'treeOpening') ? 'free' : def.economy,
      ...(group
        ? {
            targeting: { type: 'point' as const, range: { ft: 150 } },
            outcomes: {
              once: [{ e: 'move' as const, who: 'self' as const, kind: 'teleport' as const, d: { ft: 150 } }],
            },
          }
        : {}),
    };
  }
  if (id === 'oceanicGift') {
    const aura: Effect = { e: 'applyStatus', status: 'seaAuraWide', duration: { minutes: 10 }, to: 'target' };
    return { ...def, outcomes: { always: variant === 'both' ? [aura, { ...aura, to: 'self' }] : [aura] } };
  }
  if (id === 'summonAberration' && def.spell && has(c, 'createThrall')) {
    const duration = { minutes: 1 };
    return {
      ...def,
      spell: { ...def.spell, concentration: false, duration },
      outcomes: { ...def.outcomes, once: def.outcomes.once?.map((e) => (e.e === 'summon' ? { ...e, duration } : e)) },
    };
  }
  return def;
}

/** Keep cross-pack references out of the public SRD pack (the die and Pact progression belong to their owners). */
export function capReaction(def: ReactionDef, c: Creature, content: ContentBundle): ReactionDef {
  if (def.id === 'rageOfTheGods')
    return {
      ...def,
      cost: [...def.cost, { res: 'zealotDice', amount: 1 }],
      do: [{ e: 'heal', to: 'target', amount: { resourceDie: 'zealotDice' } }],
    };
  if (def.id === 'hurlThroughHell' && !c.resources.hurlThroughHell?.current) {
    const level = pactSlotLevel(c, content);
    if (level) return { ...def, cost: [{ res: 'spellSlot', amount: 1, level }] };
  }
  return def;
}

function passengers(c: Creature, id: string, variant?: string) {
  if (id === 'mistyStep' && c.features.includes('mistyWanderer') && variant === 'mistyWanderer') return 1;
  if (id === 'travelAlongTheTree' && variant === 'group') return 6;
  if (id === 'moonlightStep' && c.features.includes('lunarForm') && variant === 'companion') return 1;
  return 0;
}
export function capReasons(
  state: GameState,
  c: Creature,
  def: ActionDef,
  spec: TargetSpec,
  content: ContentBundle,
  variant?: string,
): Reason[] {
  const id = def.id;
  if (id === 'mistyStep' && variant === 'mistyWanderer' && !c.features.includes('mistyWanderer'))
    return [{ code: 'invalidTarget' }];
  if (
    (id === 'grandCarillon' || id === 'moonlightStep') &&
    def.costs?.some((x) => typeof x.level === 'number' && x.level < (id === 'grandCarillon' ? 5 : 2))
  )
    return [{ code: 'slotTooLow', params: { level: id === 'grandCarillon' ? 5 : 2 } }];
  if (
    id === 'travelAlongTheTree' &&
    variant === 'group' &&
    c.statuses.find((x) => x.statusId === 'rage')?.params?.treeUsed
  )
    return [{ code: 'limitReached', params: { per: 'rage' } }];
  if (
    (id === 'travelAlongTheTree' || id === 'moonlightStep' || id === 'bewitchingMagic') &&
    spec.point &&
    (activeStatusIds(c, content).has('blinded') ||
      obscured(state, content, c, spec.point, distanceToPoint(c, spec.point)))
  )
    return [{ code: 'noLineOfSight' }];
  const max = passengers(c, id, variant);
  if (
    max &&
    spec.entities?.length &&
    (spec.entities.length > max ||
      new Set(spec.entities).size !== spec.entities.length ||
      spec.entities.some((key) => {
        const x = state.entities[key];
        return !x || !willing(state, c, x, content) || (id === 'mistyStep' && !near(c, x, 5));
      }))
  )
    return [{ code: 'invalidTarget' }];
  if (
    def.resolution.kind === 'attack' &&
    spec.entities?.some(
      (x) =>
        usageOf(c, 'turn', `majestyBlocked:${x}`) > 0 &&
        state.entities[x]?.statuses.some((s) => s.statusId === 'unbreakableMajesty'),
    )
  )
    return [{ code: 'invalidTarget' }];
  return [];
}
function willing(state: GameState, c: Creature, x: Creature, content: ContentBundle) {
  return (
    x.life.state === 'alive' &&
    !x.fled &&
    relationOf(c, x) === 'ally' &&
    near(c, x, 10) &&
    !isBanished(state, x, content) &&
    !isEnclosedSphere(state, x, content)
  );
}

/** Capture passengers before the caster moves; reuse the teleport handler's collision and ward checks. */
export function travelParty(
  state: GameState,
  session: Session,
  c: Creature,
  id: string,
  spec: TargetSpec,
  variant?: string,
) {
  const max = passengers(c, id, variant);
  if (!max) return;
  const party = Object.values(state.entities)
    .filter(
      (x) =>
        willing(state, c, x, session.content) &&
        (id !== 'mistyStep' || near(c, x, 5)) &&
        (!spec.entities?.length || spec.entities.includes(x.id)),
    )
    .sort((a, b) => creatureDistance(c, a) - creatureDistance(c, b) || order(a, b))
    .slice(0, max);
  const start = c.pos;
  return (out: GameEvent[]) => {
    if (c.pos.x === start.x && c.pos.z === start.z) return;
    let moved = false;
    for (const x of party) {
      const before = { ...x.pos };
      runEffects(
        state,
        session,
        [
          {
            e: 'move',
            who: 'target',
            kind: 'teleport',
            from: 'self',
            d: { ft: id === 'mistyStep' ? 40 : id === 'moonlightStep' ? 50 : 170 },
          },
        ],
        { roles: { self: c.id, target: x.id }, event: { action: id } },
        out,
      );
      moved ||= x.pos.x !== before.x || x.pos.z !== before.z;
    }
    const rage = c.statuses.find((s) => s.statusId === 'rage');
    if (moved && rage && id === 'travelAlongTheTree') rage.params = { ...rage.params, treeUsed: true };
  };
}

function damaging(e: Effect): boolean {
  switch (e.e) {
    case 'damage':
      return true;
    case 'save':
      return e.onFail.some(damaging) || !!e.onSuccess?.some(damaging);
    case 'if':
      return e.then.some(damaging) || !!e.else?.some(damaging);
    case 'chance':
      return e.then.some(damaging);
    default:
      return false;
  }
}
/** Arm only a damaging cast, after the interrupt window, and bind the maximum to its action id. */
export function startChannel(c: Creature, def: ActionDef, level?: number) {
  if (!def.spell?.level || !level || level > 5 || !c.features.includes('overchannel')) return false;
  const ready = c.statuses.find((x) => x.statusId === 'overchannel');
  if (
    !ready ||
    ready.params?.cast ||
    !Object.values(def.outcomes).some((list) => Array.isArray(list) && list.some(damaging))
  )
    return false;
  ready.params = { ...ready.params, cast: def.id };
  return true;
}
export function finishCapCast(
  state: GameState,
  session: Session,
  c: Creature,
  def: ActionDef,
  level: number | undefined,
  channel: boolean,
  out: GameEvent[],
) {
  if (def.id === 'travelAlongTheTree') removeStatuses(state, c.id, 'treeOpening', session.content, out);
  if (def.id === 'summonAberration' && has(c, 'createThrall'))
    removeStatuses(state, c.id, 'createThrall', session.content, out);
  if (def.spell && def.economy === 'action' && c.features.includes('battleMagic'))
    runEffects(
      state,
      session,
      [{ e: 'grantAction', action: 'battleMagic', uses: 1, until: end }],
      { roles: { self: c.id } },
      out,
    );
  if (channel && level) {
    removeStatuses(state, c.id, 'overchannel', session.content, out);
    const repeats = usageOf(c, 'longRest', 'overchannel');
    addUsage(c, 'longRest', 'overchannel');
    if (repeats)
      runEffects(
        state,
        session,
        [{ e: 'damage', to: 'self', type: 'necrotic', amount: { dice: `${(repeats + 1) * level}d12` } }],
        { roles: { self: c.id }, event: { action: 'overchannel' } },
        out,
      );
  }
}
export function thrallNearby(state: GameState, c: Creature, target: Creature) {
  return (
    c.features.includes('createThrall') &&
    relationOf(c, target) === 'enemy' &&
    Object.values(state.entities).some(
      (x) =>
        x.summon?.ownerId === c.id &&
        x.summon.sourceAction === 'summonAberration' &&
        !x.summon.concentrationOf &&
        x.life.state === 'alive' &&
        !x.fled &&
        !has(x, 'banished') &&
        near(x, target, 5),
    )
  );
}
export function majestyStops(state: GameState, session: Session, a: Creature, t: Creature, out: GameEvent[]) {
  if (!has(t, 'unbreakableMajesty') || state.combat?.turn.actorId !== a.id) return false;
  const key = `majesty:${t.id}`,
    block = `majestyBlocked:${t.id}`;
  if (usageOf(a, 'turn', key)) return usageOf(a, 'turn', block) > 0;
  addUsage(a, 'turn', key);
  const dc = spellSaveDc(state, t.id, session.content, 'bard') ?? spellSaveDc(state, t.id, session.content) ?? 10;
  const save = rollSave(
    state,
    {
      kind: 'save',
      who: a.id,
      ability: 'cha',
      source: t.id,
      target: { kind: 'DC', value: dc },
      event: { action: 'unbreakableMajesty' },
    },
    session.content,
    out,
    session.hooks(),
  );
  if (save.outcome === 'success' || save.outcome === 'critSuccess') return false;
  addUsage(a, 'turn', block);
  return true;
}
/** Delay banishment until after the triggering hit's packet: banished creatures are damage-immune. */
export function finishPassage(state: GameState, session: Session, a: Creature, t: Creature, out: GameEvent[]) {
  if (!t.statuses.some((s) => s.statusId === 'hellPassage' && s.sourceId === a.id)) return;
  removeStatuses(state, t.id, 'hellPassage', session.content, out, undefined, a.id);
  if (t.life.state !== 'dead')
    applyStatus(
      state,
      t.id,
      'banished',
      {
        sourceId: a.id,
        duration: { ...end, which: 'next' },
        params: { temporaryBanish: true },
        hooks: session.hooks(),
      },
      session.content,
      out,
    );
}

export function searingVengeance(state: GameState, session: Session, t: Creature, out: GameEvent[]) {
  if (t.hp.current > 0 || t.life.state === 'dead' || t.fled || has(t, 'banished')) return;
  const content = session.content;
  const caster = [t, ...Object.values(state.entities).sort(order)].find(
    (c) =>
      c.features.includes('searingVengeance') &&
      c.resources.searingVengeance?.current &&
      !c.fled &&
      !isBanished(state, c, content) &&
      (c === t || (c.life.state === 'alive' && relationOf(c, t) === 'ally' && near(c, t, 60))),
  );
  if (!caster) return;
  const amount = Math.max(1, Math.floor(t.hp.max / 2));
  if (!applyHealing(state, t.id, amount, content, out, caster.id)) return;
  spend(state, caster.id, 'searingVengeance', 1, undefined, out);
  removeStatuses(state, t.id, 'prone', content, out);
  const turn = state.combat?.turn.actorId ?? t.id;
  const bonus = abilityMod(abilityScore(state, caster.id, content, 'cha'));
  for (const x of Object.values(state.entities).sort(order)) {
    if (
      x.life.state === 'dead' ||
      x.fled ||
      !near(t, x, 30) ||
      relationOf(caster, x) !== 'enemy' ||
      isBanished(state, x, content)
    )
      continue;
    runEffects(
      state,
      session,
      [{ e: 'damage', type: 'radiant', amount: { sum: [{ dice: '2d8' }, bonus] } }],
      { roles: { self: caster.id, target: x.id }, event: { action: 'searingVengeance' } },
      out,
    );
    if (state.entities[x.id]?.life.state === 'alive')
      applyStatus(
        state,
        x.id,
        'blinded',
        { sourceId: caster.id, duration: { ...end, whose: 'observer' }, roles: { observer: turn } },
        content,
        out,
      );
  }
}

/** Preserve the original Surge proc and Tides recharge. Compare two outcomes by effective HP swing. */
export function controlledSurge(state: GameState, c: Creature, content: ContentBundle): Effect[] {
  const restore = (c.resources.tidesOfChaos?.current ?? 0) < 1;
  if (!restore && rollDie(state.rng, 100) > 25) return [];
  const enemies = Object.values(state.entities).filter(
    (x) =>
      x.life.state === 'alive' &&
      !x.fled &&
      !isBanished(state, x, content) &&
      relationOf(c, x) === 'enemy' &&
      near(c, x, 10),
  );
  const options: { score: number; effect: Effect }[] = [
    { score: Math.min(7, c.hp.max - c.hp.current), effect: { e: 'heal', amount: { dice: '2d6' }, to: 'self' } },
    { score: Math.max(0, 10 - c.hp.temp), effect: { e: 'tempHp', amount: 10, to: 'self' } },
    {
      score: enemies.reduce((n, x) => n + Math.min(7, x.hp.current), 0),
      effect: { e: 'useAction', action: 'surgeWave', free: true },
    },
  ];
  const useful = options.filter((x) => x.score > 0);
  if (!useful.length)
    useful.push({ score: 1, effect: { e: 'grantAction', action: 'surgeBlink', uses: 1, until: end } });
  const pick = () => useful[rollDie(state.rng, useful.length) - 1] as (typeof options)[number];
  const a = pick(),
    b = pick();
  const result: Effect[] = restore ? [{ e: 'resource', res: 'tidesOfChaos', delta: 1 }] : [];
  result.push((a.score >= b.score ? a : b).effect);
  return result;
}
