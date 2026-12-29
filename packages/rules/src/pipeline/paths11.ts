/**
 * Механики L11 для всех подклассов монаха и следопыта (D&D 2024):
 * - Open Hand (`fleetStep`): бесплатный шаг ветра после любого другого бонусного действия (хук в resolve.ts).
 * - Mercy (`flurryOfHealingAndHarm`): замена любого числа ударов Шквала на Руку исцеления без доп. фокуса
 *   и 1/ход бесплатная Рука вреда в рамках Шквала (определяется через `withFlurryAttack` + `isFlurryHarmFree`).
 * - Shadow (`improvedShadowStep`): `shadowStepAllowed` проверяет тусклый свет/тьму для обычного Шага тени
 *   и пропускает проверку при `variant === 'improved'` у обладателя фичи (за 1 фокус + безоружная атака).
 * - Hunter (`superiorHuntersPrey`): 1/ход 1d6 force другому видимому врагу в 30 фт от цели Метки охотника.
 * - Beast Master (`bestialFury`): 2 атаки у Primal Companion + 1/ход 1d6 force по цели Метки охотника хозяина.
 * - Gloom Stalker (`stalkersFlurry`): Dreadful Strike растёт до 2d8 psychic + варианты Sudden Strike и Mass Fear.
 */
import { touchesHazard } from '../combat/hazards';
import { isMagicalDarknessHazard, obscured, relationOf } from '../conditions/predicates';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { toMeters } from '../math/abilities';
import { collectModifiers, isBanished, isEnclosedSphere } from '../modifiers/collect';
import { equippedItem, templateOf } from '../queries/creature';
import { creatureDistance } from '../spatial/footprint';
import { hasLineOfSight } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import type { ActionDef, ContentBundle, Effect, ReactionDef } from '../types/content';
import type { EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import type { AttackRequest } from './attack';
import { addGroup, type DamageGroup, dealDamage } from './damage';
import { addUsage, featuresOf, usageOf } from './economy';
import { runEffects } from './run';
import type { Session, WindowContext } from './session';
import { EPS } from './targets';

const MERCY_CLEANSE_STATUSES = [
  'blinded',
  'deafened',
  'paralyzed',
  'poisoned',
  'stunned',
  'spellBlind',
  'spellDeaf',
  'holdPerson',
  'stinkingCloudNausea',
] as const;

const flurryDepthByState = new WeakMap<GameState, Map<EntityId, number>>();

/** Помечает, что текущая безоружная атака выполняется внутри `flurryOfBlows` (без мутации состояния). */
export function withFlurryAttack<T>(state: GameState, actorId: EntityId, fn: () => T): T {
  let byActor = flurryDepthByState.get(state);
  if (!byActor) {
    byActor = new Map();
    flurryDepthByState.set(state, byActor);
  }
  byActor.set(actorId, (byActor.get(actorId) ?? 0) + 1);
  try {
    return fn();
  } finally {
    const next = (byActor.get(actorId) ?? 1) - 1;
    if (next <= 0) byActor.delete(actorId);
    else byActor.set(actorId, next);
  }
}

/** Бесплатна ли реакция `handOfHarm` для Mercy L11 во время `flurryOfBlows` (лимит 1/ход хранит сама реакция). */
export function isFlurryHarmFree(state: GameState, actor: Creature, def: ReactionDef, ctx: WindowContext): boolean {
  if (def.id !== 'handOfHarm') return false;
  if (!actor.features.includes('flurryOfHealingAndHarm')) return false;
  if (ctx.actor !== actor.id) return false;
  return (flurryDepthByState.get(state)?.get(actor.id) ?? 0) > 0 || ctx.action === 'flurryOfBlows';
}

function upgradePsychicTo2d8(effects: readonly Effect[] | undefined): Effect[] | undefined {
  if (!effects) return undefined;
  let changed = false;
  const next = effects.map((e) => {
    if (
      e.e === 'damage' &&
      e.type === 'psychic' &&
      typeof e.amount === 'object' &&
      'dice' in e.amount &&
      e.amount.dice === '2d6'
    ) {
      changed = true;
      return { ...e, amount: { dice: '2d8' } };
    }
    return e;
  });
  return changed ? next : undefined;
}

/** Адаптирует `ActionDef` под черты L11 (`flurryOfHealingAndHarm`, `stalkersFlurry`, `feyReinforcements`). */
export function pathAction(def: ActionDef, actor: Creature, _slotLevel?: number): ActionDef {
  if (def.id === 'flurryOfBlows' && actor.features.includes('flurryOfHealingAndHarm')) {
    const strikes = actor.features.includes('heightenedFocus') ? 3 : 2;
    const cleanse: Effect[] = MERCY_CLEANSE_STATUSES.map((status) => ({ e: 'removeStatus', status }));
    const healingAndHarm: Effect = {
      e: 'if',
      cond: {
        any: [
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
          { p: 'relation', a: 'self', b: 'target', is: 'ally' },
        ],
      },
      // biome-ignore lint/suspicious/noThenProperty: Effect branch
      then: [
        {
          e: 'heal',
          to: 'target',
          amount: { sum: [{ table: 'mercyDie', by: { classLevel: 'monk' } }, { abilityMod: 'wis' }] },
        },
        {
          e: 'if',
          cond: { p: 'hasFeature', who: 'self', feature: 'physiciansTouch' },
          // biome-ignore lint/suspicious/noThenProperty: Effect branch
          then: cleanse,
        },
      ],
      else: [{ e: 'attack', with: 'unarmed', target: 'target' }],
    };
    return {
      ...def,
      targeting: { type: 'creature', range: 'reach', count: strikes, distinct: false },
      outcomes: { ...def.outcomes, always: [healingAndHarm] },
    };
  }
  if (def.id === 'dreadfulStrike' && actor.features.includes('stalkersFlurry')) {
    const upgraded = upgradePsychicTo2d8(def.outcomes.onHit);
    if (upgraded) return { ...def, outcomes: { ...def.outcomes, onHit: upgraded } };
  }
  return def;
}

export function pointInShadow(state: GameState, c: Creature, pt: Vec3, content: ContentBundle): boolean {
  // Shadow Step queries its destination too: project hazards and light auras at the queried point.
  const view = pt === c.pos ? state : { ...state, entities: { ...state.entities, [c.id]: { ...c, pos: pt } } };
  const tags = new Set(templateOf(c, content)?.tags);
  for (const { mod } of collectModifiers(view, c.id, content, { unconditionalOnly: true }))
    if (mod.m === 'tag') for (const tag of mod.tags) tags.add(tag);
  if (tags.has('brightLight') || tags.has('sunlight')) return false;
  return (
    tags.has('dimLight') ||
    tags.has('darkness') ||
    state.hazards.some((h) => isMagicalDarknessHazard(h.hazard, content) && touchesHazard(c, pt, h, content, view))
  );
}

/**
 * Допустим ли `shadowStep` из текущей позиции `c.pos` в точку `p`.
 * - Обычный `shadowStep`: старт и финиш должны находиться в тусклом свете или тьме.
 * - Вариант `'improved'` (`improvedShadowStep`, L11 Shadow): игнорирует освещение (за 1 Focus).
 */
export function shadowStepAllowed(
  state: GameState,
  c: Creature,
  p: Vec3,
  content: ContentBundle,
  _map: CompiledMap | undefined,
  variant?: string,
): boolean {
  if (variant === 'improved') return c.features.includes('improvedShadowStep');
  return pointInShadow(state, c, c.pos, content) && pointInShadow(state, c, p, content);
}

/** Владелец Primal Companion с фичей `bestialFury` (L11 Beast Master), если `c` — этот компаньон. */
export function bestialFuryOwner(state: GameState, c: Creature, content?: ContentBundle): Creature | undefined {
  if (!c.summon) return undefined;
  const isCompanion =
    c.summon.sourceAction === 'summonPrimalBeast' ||
    c.summon.sourceAction === 'summonTrainedBeast' ||
    c.templateId === 'primalBeastLand' ||
    c.templateId === 'primalBeastLandTrained';
  if (!isCompanion) return undefined;
  const owner = state.entities[c.summon.ownerId];
  if (!owner || owner.life.state === 'dead') return undefined;
  const hasFeature = content
    ? featuresOf(owner, content).includes('bestialFury')
    : owner.features.includes('bestialFury');
  return hasFeature ? owner : undefined;
}

/** 1/ход +1d6 force, когда Primal Companion (хозяина с `bestialFury`) попадает по цели `huntersMark` хозяина. */
export function applyBestialFuryMarkBonus(
  draft: GameState,
  content: ContentBundle,
  attacker: Creature | undefined,
  victim: Creature | undefined,
  vctx: ReturnType<typeof valueContext>,
  req: AttackRequest,
  groups: DamageGroup[],
  crit: boolean,
): void {
  if (!attacker || !victim) return;
  const owner = bestialFuryOwner(draft, attacker, content);
  if (!owner) return;
  if (!victim.statuses.some((s) => s.statusId === 'huntersMark' && s.sourceId === owner.id)) return;
  if (usageOf(attacker, 'turn', 'bestialFuryMark')) return;
  addUsage(attacker, 'turn', 'bestialFuryMark');
  addGroup(groups, 'force', rollDamage({ dice: '1d6' }, vctx, draft.rng, crit, 'force', req.action));
}

/** Hunter L11 (`superiorHuntersPrey`): 1/ход 1d6 force другому видимому врагу в 30 фт от цели `huntersMark`. */
export function applySuperiorHuntersPrey(
  draft: GameState,
  session: Session,
  attackerId: EntityId,
  targetId: EntityId,
  req: AttackRequest,
  dealt: number,
  ctx: EffectContext,
  out: GameEvent[],
): void {
  if (dealt <= 0) return;
  if (req.kind !== 'meleeWeapon' && req.kind !== 'rangedWeapon') return;
  const content = session.content;
  const a = draft.entities[attackerId];
  const t = draft.entities[targetId];
  if (!a || !t || a.life.state === 'dead') return;
  if (!featuresOf(a, content).includes('superiorHuntersPrey')) return;
  if (usageOf(a, 'turn', 'superiorHuntersPrey')) return;
  if (!t.statuses.some((s) => s.statusId === 'huntersMark' && s.sourceId === a.id)) return;
  const range = toMeters({ ft: 30 });
  const view = session.map ? mapView(session.map, draft) : undefined;
  const splash = Object.values(draft.entities)
    .filter((o) => {
      if (o.id === a.id || o.id === t.id || o.life.state === 'dead') return false;
      if (isBanished(draft, o, content) || isEnclosedSphere(draft, o, content)) return false;
      if (relationOf(a, o) !== 'enemy') return false;
      if (creatureDistance(t, o) > range + EPS) return false;
      const distFromAttacker = creatureDistance(a, o);
      if (obscured(draft, content, a, o.pos, distFromAttacker)) return false;
      if (view && !hasLineOfSight(view, a.pos, o.pos)) return false;
      return true;
    })
    .sort((x, y) => creatureDistance(t, x) - creatureDistance(t, y) || (x.id < y.id ? -1 : 1))[0];
  if (!splash) return;
  addUsage(a, 'turn', 'superiorHuntersPrey');
  const vctx = valueContext(draft, content, { ...ctx, roles: { ...ctx.roles, self: a.id, target: splash.id } });
  const rolled = rollDamage({ dice: '1d6' }, vctx, draft.rng, false, 'force', 'superiorHuntersPrey');
  dealDamage(
    draft,
    session,
    {
      source: a.id,
      target: splash.id,
      groups: [{ type: 'force', amount: rolled.total, parts: rolled.parts }],
      crit: false,
      action: 'superiorHuntersPrey',
    },
    out,
  );
}

/** Gloom Stalker L11 (`stalkersFlurry` — Mass Fear): спасбросок WIS для остальных врагов в 10 фт от цели. */
export function applyStalkersMassFear(
  draft: GameState,
  session: Session,
  attackerId: EntityId,
  targetId: EntityId,
  req: AttackRequest,
  ctx: EffectContext,
  out: GameEvent[],
): void {
  if (req.action !== 'dreadfulStrike') return;
  const fearSave = req.onHit.find(
    (e): e is Extract<Effect, { e: 'save' }> =>
      e.e === 'save' &&
      e.ability === 'wis' &&
      e.onFail.some((sub) => sub.e === 'applyStatus' && sub.status === 'stalkersFear'),
  );
  if (!fearSave) return;
  const content = session.content;
  const a = draft.entities[attackerId];
  const t = draft.entities[targetId];
  if (!a || !t || a.life.state === 'dead') return;
  const radius = toMeters({ ft: 10 });
  const bystanders = Object.values(draft.entities)
    .filter(
      (o) =>
        o.id !== a.id &&
        o.id !== t.id &&
        o.life.state !== 'dead' &&
        !isBanished(draft, o, content) &&
        !isEnclosedSphere(draft, o, content) &&
        relationOf(a, o) === 'enemy' &&
        creatureDistance(t, o) <= radius + EPS,
    )
    .sort((x, y) => creatureDistance(t, x) - creatureDistance(t, y) || (x.id < y.id ? -1 : 1));
  for (const o of bystanders) {
    runEffects(
      draft,
      session,
      [fearSave],
      { ...ctx, roles: { self: a.id, attacker: a.id, source: a.id, target: o.id, defender: o.id } },
      out,
    );
  }
}

/**
 * Gloom Stalker L11 (`stalkersFlurry` — Ranged Sudden Strike):
 * доп. атака тем же дальнобойным оружием по другому врагу в 5 фт от основной цели и в пределах дистанции оружия.
 */
export function applyRangedSuddenStrike(
  draft: GameState,
  session: Session,
  attackerId: EntityId,
  targetId: EntityId,
  req: AttackRequest,
  perform: (d: GameState, s: Session, r: AttackRequest, o: GameEvent[]) => void,
  out: GameEvent[],
): void {
  if (req.action !== 'dreadfulStrike') return;
  const marker = req.onHit.find((e) => e.e === 'attack' && e.with === 'rangedSudden');
  if (!marker) return;
  const content = session.content;
  const a = draft.entities[attackerId];
  const t = draft.entities[targetId];
  if (!a || !t || a.life.state === 'dead') return;
  if (isBanished(draft, a, content) || isEnclosedSphere(draft, a, content)) return;
  const main = equippedItem(draft, a, 'mainHand', content);
  const off = equippedItem(draft, a, 'offHand', content);
  const bow = equippedItem(draft, a, 'ranged', content);
  const ranged =
    bow?.def.weapon?.range === 'ranged'
      ? { ...bow, slot: 'ranged' as const, hand: 'main' as const }
      : main?.def.weapon?.range === 'ranged'
        ? { ...main, slot: 'mainHand' as const, hand: 'main' as const }
        : off?.def.weapon?.range === 'ranged'
          ? { ...off, slot: 'offHand' as const, hand: 'off' as const }
          : undefined;
  if (!ranged?.def.weapon) return;
  const maxRange = ranged.def.weapon.rangeLong
    ? toMeters(ranged.def.weapon.rangeLong)
    : ranged.def.weapon.rangeNormal
      ? toMeters(ranged.def.weapon.rangeNormal)
      : toMeters({ ft: 120 });
  const within = marker.e === 'attack' && marker.within ? toMeters(marker.within) : toMeters({ ft: 5 });
  const view = session.map ? mapView(session.map, draft) : undefined;
  const second = Object.values(draft.entities)
    .filter((o) => {
      if (o.id === a.id || o.id === t.id || o.life.state === 'dead') return false;
      if (isBanished(draft, o, content) || isEnclosedSphere(draft, o, content)) return false;
      if (relationOf(a, o) !== 'enemy') return false;
      if (creatureDistance(t, o) > within + EPS) return false;
      if (creatureDistance(a, o) > maxRange + EPS) return false;
      if (view && !hasLineOfSight(view, a.pos, o.pos)) return false;
      return true;
    })
    .sort((x, y) => creatureDistance(a, x) - creatureDistance(a, y) || (x.id < y.id ? -1 : 1))[0];
  if (!second) return;
  perform(
    draft,
    session,
    {
      attacker: a.id,
      target: second.id,
      action: 'rangedAttack',
      kind: 'rangedWeapon',
      weapon: { itemId: ranged.itemId, def: ranged.def, slot: ranged.slot, hand: ranged.hand },
      onHit: [
        {
          e: 'damage',
          amount: { sum: [{ weaponDamage: ranged.hand }, { abilityMod: 'attack' }] },
          type: 'weapon',
        },
      ],
      mastery: true,
    },
    out,
  );
}
