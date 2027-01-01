/**
 * Объявление действия (документ 11 §8 «Конвейер действия»: declare → validate): итоговое описание действия
 * (вариант, апкаст, рост заговора), выбор оружия, проверка доступности, экономии, стоимости и целей —
 * с объяснением всех причин отказа (`CondResult`, коды → `rules.reason.<code>`).
 */

import { inNullField, magicalAction, spellCircle, suppressed } from '../combat/antimagic';
import {
  BASIC_POLYMORPH_ACTIONS,
  beastFormActions,
  HARMLESS_FORBIDDEN_ACTIONS,
  isNaturalAttackAction,
  resolveBeastForm,
} from '../combat/forms';
import { freeGrappleHand, grappleHands } from '../combat/grapple';
import { elementalSpaceFree, holyWeaponBearer } from '../combat/qa5';
import { summonLanding } from '../combat/summons';
import { isTimeStoppedForOther } from '../combat/timeStop';
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, charmedBy, obscured, relationOf } from '../conditions/predicates';
import { isTeleportBlocked } from '../effects/handlers/move';
import { toMeters } from '../math/abilities';
import { evaluateValue } from '../math/values';
import {
  collectModifiers,
  hasDazedActionCap,
  hasDirectTag,
  hasFreedomOfMovement,
  isBanished,
  isEnclosedSphere,
} from '../modifiers/collect';
import {
  characterLevel,
  defaultSpellSlotLevel,
  equippedItem,
  featuresOf,
  hasBeastSpells,
  pactSlotSpec,
  spellSlotCost,
  templateOf,
} from '../queries/creature';
import { halfSpeed, speedOf, speedWithoutGrapple, standUpCost } from '../queries/speed';
import { parseDice } from '../rng/dice';
import { creatureDistance, distanceToPoint, flatDistance, footprintRadius } from '../spatial/footprint';
import { hasLineOfSight } from '../spatial/los';
import { mapView } from '../spatial/mapView';
import { canLand } from '../spatial/nav';
import { canSeeThroughHidden, observedByEnemies } from '../spatial/vision';
import {
  canDisintegrateWall,
  globeBlocksSpell,
  solidWallBlocks,
  stonePanel,
  validBarrierPlacement,
  wallBlocks,
} from '../spatial/walls';
import type { TargetSpec } from '../types/commands';
import type { ActionDef, CondResult, ContentBundle, Effect, ItemDef, Reason } from '../types/content';
import type { ActionId, EntityId, ValueExpr, Vec3 } from '../types/core';
import type { CompiledMap } from '../types/map';
import type { Creature, EquipSlot, GameState } from '../types/state';
import { apexAction, apexReasons, divineWish } from './apex';
import { capAction, capReasons } from './capstones14';
import { actionSource, actionsAllowed, attacksPerAction, ECONOMY, usageOf } from './economy';
import { pathAction, shadowStepAllowed } from './paths11';
import {
  cunningStrikePrepareReasons,
  isMagicItemChargeOrScroll,
  itemChargeReasons,
  psychicVeilCostReasons,
} from './rogue14';
import { BASE_REACH, EPS, lineOfSightFn, mapProp, reachOf } from './targets';
import { highAction } from './tier16';

// ─── Итоговое описание действия ──────────────────────────────────────────────

/** Shield negates the same darts whether paid for with a spell slot or an item charge. */
export function isMagicMissileAction(def: ActionDef | undefined): boolean {
  return def?.id === 'magicMissile' || def?.extends === 'magicMissile';
}

/** `'2d6'` × 2 → `'4d6'` (каждая группа костей и константа). */
export function scaleDice(expr: string, n: number): string {
  const parts: string[] = [];
  let bonus = 0;
  for (const t of parseDice(expr)) {
    bonus += t.bonus * n;
    if (t.count !== 0) parts.push(`${t.count * n}d${t.sides}`);
  }
  const dice = parts.join('+').replace(/\+-/g, '-');
  if (bonus === 0) return dice || '0';
  return dice ? `${dice}${bonus > 0 ? '+' : ''}${bonus}` : `${bonus}`;
}

function addDice(amount: ValueExpr, dice: string): ValueExpr {
  return { sum: [amount, { dice }] };
}

/** All Smite spells & Eldritch Smite: double dice on crit from `smiteOpening` and don't require sight on hit. */
export const SMITE_ACTION_IDS: ReadonlySet<string> = new Set([
  'banishingSmite',
  'divineSmite',
  'searingSmite',
  'wrathfulSmite',
  'thunderousSmite',
  'shiningSmite',
  'blindingSmite',
  'staggeringSmite',
  'eldritchSmite',
]);

/** Добавляет кости только к первому эффекту урона/лечения в ветви исхода (апкаст Ice Storm, Divine Smite и т.п.). */
function withExtraDice(effects: readonly Effect[] | undefined, dice: string): Effect[] | undefined {
  if (!effects) return undefined;
  const state = { scaled: false };
  const walk = (list: readonly Effect[]): Effect[] =>
    list.map((e): Effect => {
      if (state.scaled) return e;
      switch (e.e) {
        case 'damage':
        case 'heal':
          state.scaled = true;
          return { ...e, amount: addDice(e.amount, dice) };
        case 'if': {
          const thenFx = withExtraDice(e.then, dice) ?? [];
          const elseFx = withExtraDice(e.else, dice);
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
          return { ...e, then: thenFx, ...(elseFx ? { else: elseFx } : {}) };
        }
        case 'chance':
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
          return { ...e, then: withExtraDice(e.then, dice) ?? [] };
        default:
          return e;
      }
    });
  return walk(effects);
}

function scaleOutcomes(def: ActionDef, dice: string): ActionDef {
  const o = def.outcomes;
  const pick = (
    k: 'once' | 'always' | 'onHit' | 'onCrit' | 'onMiss' | 'onSaveFail' | 'onCheckSuccess' | 'onCheckFail',
  ) => {
    const v = withExtraDice(o[k], dice);
    return v ? { [k]: v } : {};
  };
  const success = o.onSaveSuccess;
  return {
    ...def,
    outcomes: {
      ...o,
      ...pick('always'),
      ...pick('onHit'),
      ...pick('onCrit'),
      ...pick('onMiss'),
      ...pick('onSaveFail'),
      ...pick('onCheckSuccess'),
      ...pick('onCheckFail'),
      ...(Array.isArray(success) ? { onSaveSuccess: withExtraDice(success, dice) ?? [] } : {}),
    },
  };
}

/** Build a curated Wish variant from a catalog spell. Payment and declaration remain a single IX-circle cast. */
export function wishDuplicateVariant(
  spell: ActionDef,
  level = spell.spell?.level,
): NonNullable<ActionDef['variants']>[number] {
  if (
    !spell.spell ||
    spell.economy === 'reaction' ||
    level === undefined ||
    !Number.isInteger(level) ||
    level < spell.spell.level ||
    level > 8
  )
    throw new RangeError(`Invalid Wish duplicate: ${spell.id}`);
  const { targeting, resolution, outcomes, tags } = scaleSpell(spell, level);
  return {
    id: spell.id,
    name: spell.name,
    patch: {
      targeting,
      resolution,
      outcomes,
      tags: tags.filter((tag) => tag !== 'cantrip'),
      spell: {
        school: 'conjuration',
        components: ['V'],
        level: 9,
        duration: spell.spell.duration,
        concentration: spell.spell.concentration,
      },
    },
  };
}

/** Уровень, на котором сотворено заклинание или потрачена ячейка (включая Eldritch Smite). */
export function castLevel(def: ActionDef, slotLevel: number | undefined): number | undefined {
  if (def.spell) return slotLevel ?? def.spell.level;
  if (def.costs?.some((c) => c.level === 'chosenSlot')) return slotLevel;
  return undefined;
}

/** Apply the selected payment/targeting before choosing a default spell slot. */
export function variantAction(base: ActionDef, variant?: string): ActionDef {
  const patch = variant && base.variants?.find((v) => v.id === variant)?.patch;
  return patch ? { ...base, ...patch, id: base.id } : base;
}

export function usesChosenSlot(def: ActionDef): boolean {
  return !!def.costs?.some((cost) => cost.res === 'spellSlot' && cost.level === 'chosenSlot');
}

/**
 * Итоговое действие: вариант (`patch` поверх записи), апкаст (`perSlotAbove.damageDice` — кости к урону и лечению,
 * `targets` — к числу целей), рост заговора (`cantripScaling` — по уровню персонажа: +кость на 5/11/17).
 */
export function effectiveAction(
  base: ActionDef,
  opts: { variant?: string; slotLevel?: number },
  actor: Creature,
): ActionDef {
  let def = variantAction(base, opts.variant);
  if (def.id === 'layOnHands' && opts.variant === 'all') {
    const amount = Math.max(1, actor.resources.layOnHands?.current ?? 0);
    def = { ...def, costs: [{ res: 'layOnHands', amount }], outcomes: { always: [{ e: 'heal', amount }] } };
  }
  // Meteor Swarm requires every center, unlike an optional multi-point area.
  if (def.id === 'meteorSwarm' && def.targeting.type === 'area')
    def = { ...def, targeting: { ...def.targeting, minPoints: 4 } };
  const spellCircle = def.spell?.level;
  if (spellCircle && spellCircle <= 3 && !spellSlotCost(actor, def) && (opts.slotLevel ?? spellCircle) === spellCircle)
    def = { ...def, costs: (def.costs ?? []).filter((cost) => cost.res !== 'spellSlot') };
  if (
    (spellCircle === 6 || spellCircle === 7 || spellCircle === 8 || spellCircle === 9) &&
    actor.mysticArcanum?.[spellCircle] === def.id
  )
    def = { ...def, costs: [{ res: `mysticArcanum${spellCircle}`, amount: 1 }] };
  if (def.id === 'arcaneEye' && actor.features.includes('visionsOfDistantRealms')) def = { ...def, costs: [] };
  if (def.id === 'wildResurgence' && (!opts.variant || opts.variant === 'lowest')) {
    const first = actor.resources.spellSlot?.byLevel?.findIndex((n) => n > 0) ?? -1;
    const level = opts.slotLevel ?? Math.max(1, first + 1);
    def = { ...def, costs: [{ res: 'spellSlot', amount: 1, level }] };
  }
  if (
    def.id === 'turnUndead' &&
    (actor.features.includes('searUndead') || actor.classes.some((cl) => cl.classId === 'cleric' && cl.level >= 5)) &&
    !def.outcomes.onSaveFail?.some((e) => e.e === 'damage' && e.type === 'radiant')
  ) {
    // resolveSave rolls the shared damage before applying the turned condition.
    def = {
      ...def,
      outcomes: {
        ...def.outcomes,
        onSaveFail: [{ e: 'damage', type: 'radiant', amount: { dice: '1d8' } }, ...(def.outcomes.onSaveFail ?? [])],
      },
    };
  }
  if (def.id === 'beguilingMagic' && !actor.resources.beguilingMagic?.current)
    def = { ...def, costs: [{ res: 'bardicInspiration', amount: 1 }] };
  if (def.id === 'resonantToll' && actor.features.includes('echoingSanctuary'))
    def = {
      ...def,
      outcomes: {
        ...def.outcomes,
        onSaveFail: [
          { e: 'damage', type: 'thunder', amount: { dice: '3d8' } },
          ...(def.outcomes.onSaveFail ?? []).filter((e) => e.e !== 'damage'),
          { e: 'applyStatus', status: 'echoingToll', duration: { until: 'endOfTurn', whose: 'self', which: 'next' } },
        ],
      },
    };
  if (actor.features.includes('heightenedFocus')) {
    const extra: Effect | undefined =
      def.id === 'flurryOfBlows'
        ? { e: 'attack', with: 'unarmed', target: 'target' }
        : def.id === 'patientDefense'
          ? {
              e: 'tempHp',
              to: 'self',
              amount: {
                sum: [
                  { table: 'martialArtsDie', by: { classLevel: 'monk' } },
                  { table: 'martialArtsDie', by: { classLevel: 'monk' } },
                ],
              },
            }
          : undefined;
    if (extra) def = { ...def, outcomes: { ...def.outcomes, always: [...(def.outcomes.always ?? []), extra] } };
  }
  if (def.id === 'dispelMagic' && actor.features.includes('spellBreaker')) def = { ...def, economy: 'bonus' };
  const spell = def.spell;
  if (def.id === 'callLightningBolt' && actor.concentration?.actionId === 'callLightning') {
    const extra = (actor.concentration.slotLevel ?? 3) - 3;
    if (extra > 0) def = scaleOutcomes(def, `${extra}d10`);
  }
  if (def.id === 'fogCloud' && def.targeting.type === 'area' && opts.slotLevel) {
    const radius = { ft: 20 * opts.slotLevel };
    def = {
      ...def,
      targeting: { ...def.targeting, size: radius },
      outcomes: { once: def.outcomes.once?.map((e) => (e.e === 'hazard' ? { ...e, radius } : e)) },
    };
  }
  const free =
    def.id === 'huntersMark' ? 'huntersMarkFree' : def.id === 'divineSmite' ? 'paladinsSmiteFree' : undefined;
  if (free && (actor.resources[free]?.current ?? 0) > 0 && (opts.slotLevel ?? 1) === 1)
    def = { ...def, costs: [{ res: free, amount: 1 }] };
  if (opts.slotLevel !== undefined && usesChosenSlot(def)) def = scaleSpell(def, opts.slotLevel);
  if (spell && spell.level === 0 && spell.cantripScaling) {
    const lvl = characterLevel(actor);
    const tiers = spell.cantripScaling.at.filter((at) => lvl >= at).length;
    const { damageDice, targets } = spell.cantripScaling;
    if (tiers > 0 && damageDice) {
      const dice = scaleDice(damageDice, tiers);
      if (def.id === 'trueStrike')
        def = {
          ...def,
          outcomes: { onHit: [...(def.outcomes.onHit ?? []), { e: 'damage', type: 'radiant', amount: { dice } }] },
        };
      else def = scaleOutcomes(def, dice);
    }
    if (targets && def.targeting.type === 'creature')
      def = { ...def, targeting: { ...def.targeting, count: 1 + tiers * targets, distinct: false } };
  }
  return apexAction(
    highAction(
      capAction(pathAction(def, actor, opts.slotLevel), actor, opts.variant, opts.slotLevel),
      actor,
      opts.slotLevel,
    ),
    actor,
    opts.slotLevel,
    opts.variant,
  );
}

function scaleSpell(def: ActionDef, level: number): ActionDef {
  const spell = def.spell;
  if (spell && spell.level > 0 && level > spell.level) {
    const extra = level - spell.level;
    const per = spell.upcast?.perSlotAbove;
    if (typeof per?.damageDice === 'string') def = scaleOutcomes(def, scaleDice(per.damageDice, extra));
    if (per?.targets !== undefined && def.targeting.type === 'creature') {
      const add = Number(per.targets) * extra;
      def = { ...def, targeting: { ...def.targeting, count: { sum: [def.targeting.count ?? 1, add] } } };
    }
    const radiusPerSlot = per?.radius ?? (def.id === 'confusion' ? 5 : undefined);
    if (radiusPerSlot !== undefined && def.targeting.type === 'area') {
      const addFt =
        typeof radiusPerSlot === 'number' ? radiusPerSlot * extra : Number.parseFloat(String(radiusPerSlot)) * extra;
      if (Number.isFinite(addFt) && addFt > 0) {
        const nextM = toMeters(def.targeting.size) + toMeters({ ft: addFt });
        def = { ...def, targeting: { ...def.targeting, size: { m: nextM } } };
      }
    }
  }
  return def;
}

// Extra action is restricted, never a second spell or a full Extra Attack sequence.
export function canUseHaste(state: GameState, c: Creature, def: ActionDef): boolean {
  return (
    def.economy === 'action' &&
    !state.combat?.turn.hasteUsed &&
    !inNullField(state, c.pos, c.size) &&
    c.statuses.some((s) => s.statusId === 'haste') &&
    (isAttackActionPart(def) || ['dash', 'disengage', 'hide', 'utilize'].includes(def.id))
  );
}

// D&D 2024 Action Surge: one additional action, except the Magic action (spells).
export function canUseSurge(state: GameState, def: ActionDef): boolean {
  return def.economy === 'action' && (state.combat?.turn.surgeActionsLeft ?? 0) > 0 && !magicalAction(def);
}

// ─── Оружие ─────────────────────────────────────────────────────────────────

export interface WeaponUse {
  itemId?: string;
  def?: ItemDef;
  slot?: EquipSlot;
  /** Какая рука для `{ weaponDamage }`. */
  hand: 'main' | 'off';
}

/** Есть ли в выражении кость оружия `{ weaponDamage }` (этой руки, если `hand` задана). */
export function usesWeaponDamage(expr: ValueExpr, hand?: 'main' | 'off'): boolean {
  if (typeof expr === 'number') return false;
  if ('weaponDamage' in expr) return hand === undefined || expr.weaponDamage === hand;
  if ('sum' in expr) return expr.sum.some((x) => usesWeaponDamage(x, hand));
  if ('max' in expr) return expr.max.some((x) => usesWeaponDamage(x, hand));
  if ('min' in expr) return expr.min.some((x) => usesWeaponDamage(x, hand));
  if ('mul' in expr) return usesWeaponDamage(expr.mul[0], hand);
  if ('half' in expr) return usesWeaponDamage(expr.half, hand);
  return false;
}

/** Есть ли урон костью оружия в эффектах (включая ветви `if`, `chance`, `save`). */
export function effectsUseWeaponDamage(effects: readonly Effect[] | undefined, hand?: 'main' | 'off'): boolean {
  return (effects ?? []).some((e) => {
    switch (e.e) {
      case 'damage':
        return usesWeaponDamage(e.amount, hand);
      case 'if':
        return effectsUseWeaponDamage(e.then, hand) || effectsUseWeaponDamage(e.else, hand);
      case 'chance':
        return effectsUseWeaponDamage(e.then, hand);
      case 'save':
        return effectsUseWeaponDamage(e.onFail, hand) || effectsUseWeaponDamage(e.onSuccess, hand);
      default:
        return false;
    }
  });
}

/**
 * Оружие атаки: явный экземпляр (`itemId` — надет на существо), иначе по действию: урон `{ weaponDamage: 'off' }` —
 * вторая рука; рукопашная — основная рука; дальняя — слот `ranged`, затем основная рука.
 */
export function weaponFor(
  state: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  itemId?: string,
): WeaponUse {
  if (def.resolution.kind !== 'attack' || isNaturalAttackAction(def, c, content)) return { hand: 'main' };
  const kind = def.resolution.attack;
  if (kind === 'unarmed' || kind === 'meleeSpell' || kind === 'rangedSpell') return { hand: 'main' };
  const off = effectsUseWeaponDamage(def.outcomes.onHit, 'off');
  if (off && itemId === undefined) {
    const it = equippedItem(state, c, 'offHand', content);
    return it?.def.weapon ? { itemId: it.itemId, def: it.def, slot: 'offHand', hand: 'off' } : { hand: 'off' };
  }
  const throwing =
    def.requires &&
    'p' in def.requires &&
    def.requires.p === 'wielding' &&
    def.requires.weapon?.properties?.includes('thrown');
  const slots: EquipSlot[] =
    kind === 'rangedWeapon'
      ? ['ranged', 'mainHand', 'offHand']
      : itemId !== undefined
        ? ['mainHand', 'offHand']
        : ['mainHand'];
  for (const slot of slots) {
    const it = equippedItem(state, c, slot, content);
    if (
      !it?.def.weapon ||
      (itemId !== undefined && it.itemId !== itemId) ||
      (throwing && !it.def.weapon.properties.includes('thrown'))
    )
      continue;
    if (kind === 'meleeWeapon' && it.def.weapon.range !== 'melee') continue;
    if (kind === 'rangedWeapon' && it.def.weapon.range !== 'ranged' && !it.def.weapon.properties.includes('thrown')) {
      continue;
    }
    return { itemId: it.itemId, def: it.def, slot, hand: off ? 'off' : 'main' };
  }
  return { hand: 'main' };
}

/** War Magic (Eldritch Knight L7) & Valor Bard L6 Extra Attack: заговор за действие вместо одной атаки. */
export function isCantripAttackAction(state: GameState, c: Creature, def: ActionDef, content: ContentBundle): boolean {
  if (def.economy !== 'action' || def.spell?.level !== 0) return false;
  if (state.combat?.turn.actorId === c.id && state.combat.turn.attacksLeft > 0 && state.combat.turn.cantripAttackUsed)
    return false;
  if (attacksPerAction(state, c.id, content) < 2) return false;
  return hasDirectTag(state, c, content, 'cantripExtraAttack');
}

const NON_STACKING_METAMAGIC_ACTIONS = new Set([
  'quickenedSpell',
  'twinnedSpell',
  'heightenedSpell',
  'carefulSpell',
  'subtleSpell',
  'distantSpell',
  'extendedSpell',
  'transmutedSpell',
]);

const NON_STACKING_METAMAGIC_SELF_STATUSES = new Set([
  'quickenedSpellReady',
  'twinnedSpellReady',
  'subtleSpellReady',
  'distantSpellReady',
  'extendedSpellReady',
  'transmutedSpellReady',
]);

function activeMetamagicCount(state: GameState, c: Creature): number {
  let count = 0;
  for (const s of c.statuses) {
    if (NON_STACKING_METAMAGIC_SELF_STATUSES.has(s.statusId)) count += 1;
  }
  const hasHeightened = Object.values(state.entities).some((e) =>
    e.statuses.some((s) => s.statusId === 'heightenedSpellReady' && s.sourceId === c.id),
  );
  if (hasHeightened) count += 1;
  const hasCareful = Object.values(state.entities).some((e) =>
    e.statuses.some((s) => s.statusId === 'carefulSpellWard' && s.sourceId === c.id),
  );
  if (hasCareful) count += 1;
  return count;
}

/** Часть действия «Атака»: любая не-заклинательная атака за действие (оружие, безоружный удар, естественная/призывная атака). */
export function isAttackActionPart(def: ActionDef): boolean {
  if (
    def.economy === 'action' &&
    def.resolution.kind === 'save' &&
    (def.id === 'unarmedStrike' || def.extends === 'unarmedStrike' || def.id === 'grapple' || def.id === 'shove')
  )
    return true;
  return (
    def.economy === 'action' &&
    def.tags.includes('attack') &&
    !def.spell &&
    !def.tags.includes('spell') &&
    def.resolution.kind === 'attack'
  );
}

/** Дополнительная атака свойства Light: бонусная атака оружием. */
export function isLightExtraAttack(def: ActionDef): boolean {
  return (
    def.id !== 'enhancedDualWielding' &&
    def.id !== 'battleMagic' &&
    def.economy === 'bonus' &&
    def.tags.includes('weapon') &&
    def.resolution.kind === 'attack' &&
    (def.resolution.attack === 'meleeWeapon' || def.resolution.attack === 'rangedWeapon')
  );
}

/** Есть ли у существа мастерство вида оружия (`CreatureTemplate.weaponMasteries`). */
export function hasMastery(c: Creature, weapon: ItemDef | undefined, content: ContentBundle): boolean {
  const kind = weapon?.weapon?.kind;
  return (
    kind !== undefined && (c.weaponMasteries ?? content.creatures[c.templateId]?.weaponMasteries ?? []).includes(kind)
  );
}

/** Lineage безоружного удара (захват и толчок 2024): Сл `weaponMastery` считается от Силы. */
export function unarmedLineage(def: ActionDef, content: ContentBundle): boolean {
  const seen = new Set<string>();
  let cur: ActionDef | undefined = def;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const base = content.actions[cur.id];
    if (base?.resolution.kind === 'attack' && base.resolution.attack === 'unarmed') return true;
    if (cur.resolution.kind === 'attack' && cur.resolution.attack === 'unarmed') return true;
    cur = cur.extends !== undefined ? content.actions[cur.extends] : undefined;
  }
  return false;
}

/**
 * Свойство Light в этот ход: атака бонусом другим лёгким оружием после атаки лёгким оружием в действии «Атака».
 * С мастерством Nick этого оружия — частью действия «Атака» (бонусное действие не тратится).
 */
export function lightExtraEconomy(
  state: GameState,
  c: Creature,
  weapon: WeaponUse,
  content: ContentBundle,
): { ok: boolean; nick: boolean; reasons: Reason[] } {
  const turn = state.combat?.turn;
  const reasons: Reason[] = [];
  const main = equippedItem(state, c, 'mainHand', content)?.def;
  const off = weapon.hand === 'off' ? weapon.def : equippedItem(state, c, 'offHand', content)?.def;
  if (!main?.weapon?.properties.includes('light')) reasons.push({ code: 'needLightMainHand' });
  if (!off?.weapon?.properties.includes('light')) reasons.push({ code: 'needLightOffHand' });
  if (!turn?.lightAttackItem) reasons.push({ code: 'noLightAttack' });
  else if (turn.lightAttackItem === weapon.itemId) reasons.push({ code: 'sameLightWeapon' });
  if (turn?.lightExtraUsed) reasons.push({ code: 'lightExtraUsed' });
  const nick = [main, weapon.def].some((w) => w?.weapon?.mastery === 'nick' && hasMastery(c, w, content));
  return { ok: reasons.length === 0, nick, reasons };
}

// ─── Дальность ──────────────────────────────────────────────────────────────

/** Дальность действия против существ, м: досягаемость, касание, дальность оружия (дальняя граница) или данные. */
export function actionRange(
  state: GameState,
  c: Creature,
  def: ActionDef,
  weapon: WeaponUse,
  content: ContentBundle,
): number {
  const t = def.targeting;
  if (def.id === 'banishingSmite' || (t.type !== 'creature' && t.type !== 'point')) return Number.POSITIVE_INFINITY;
  if (def.id === 'tacticalShift' || def.id === 'withdrawStep') {
    // Dash increases movement budget, not the Speed used by a half-speed shift.
    return halfSpeed(state, c.id, content);
  }
  const range = t.range;
  const w = weapon.def?.weapon;
  if (def.resolution.kind === 'attack' && def.resolution.attack === 'rangedWeapon' && w) {
    const far = w.rangeLong ?? w.rangeNormal;
    if (far) return toMeters(far);
  }
  const baseTargeting = content.actions[def.id]?.targeting;
  const baseActionRange =
    baseTargeting && (baseTargeting.type === 'creature' || baseTargeting.type === 'point')
      ? baseTargeting.range
      : undefined;
  const alreadyDoubledByVariant =
    baseActionRange !== undefined &&
    range !== baseActionRange &&
    typeof range === 'object' &&
    (baseActionRange === 'touch' ||
      (typeof baseActionRange === 'object' && toMeters(range) > toMeters(baseActionRange) + EPS));
  const distant = !!def.spell && !alreadyDoubledByVariant && c.statuses.some((s) => s.statusId === 'distantSpellReady');
  if (range === 'reach') {
    if (isNaturalAttackAction(def, c, content)) return BASE_REACH;
    if (unarmedLineage(def, content)) return BASE_REACH;
    // Естественное оружие и с Reach — досягаемость существа; оружие без
    // Reach (в том числе во второй руке при Reach в основной) — 1,5 м.
    if (w?.properties.includes('reach') || weapon.slot === undefined) return reachOf(state, c, content);
    return BASE_REACH;
  }
  if (range === 'touch') return distant ? toMeters({ ft: 30 }) : BASE_REACH;
  const baseMeters =
    def.id === 'eldritchBlast' && featuresOf(c, content).includes('eldritchSpear')
      ? toMeters({ ft: 270 })
      : toMeters(range);
  const improved =
    baseMeters >= toMeters({ ft: 10 }) &&
    def.spell?.level === 0 &&
    c.features.includes('improvedElementalFury') &&
    c.features.includes('potentSpellcastingDruid') &&
    content.lists.druidCantrips?.items.includes(def.id);
  const level = characterLevel(c);
  const scale = def.id === 'spareTheDying' ? 2 ** [5, 11, 17].filter((n) => level >= n).length : 1;
  const sniper =
    def.spell && def.resolution.kind === 'attack' && baseMeters >= 3 && featuresOf(c, content).includes('spellSniper');
  return (baseMeters * scale + (improved ? toMeters({ ft: 300 }) : 0)) * (distant ? 2 : 1) + (sniper ? 18 : 0);
}

// ─── Проверка ───────────────────────────────────────────────────────────────

export interface ValidateOptions {
  slotLevel?: number;
  variant?: string;
  itemId?: string;
}

export function declaredAction(
  base: ActionDef,
  opts: ValidateOptions,
  actor: Creature,
  target: Creature | undefined,
): ActionDef {
  if (
    (base.id === 'help' || base.extends === 'help' || base.id === 'helpRevive') &&
    opts.variant === undefined &&
    target?.life.state === 'alive'
  ) {
    return effectiveAction(
      base,
      { ...opts, variant: relationOf(actor, target) === 'enemy' ? 'distract' : 'assist' },
      actor,
    );
  }
  if (
    base.id === 'trueStrike' &&
    !opts.variant &&
    actor.equipment.ranged &&
    (!actor.equipment.mainHand || actor.equipment.ranged === opts.itemId)
  )
    return effectiveAction(base, { ...opts, variant: 'ranged' }, actor);
  const def = effectiveAction(base, opts, actor);
  if (def.id === 'magicalCunning') {
    const { level, count } = pactSlotSpec(actor.classes.find((cl) => cl.classId === 'warlock')?.level ?? 0);
    return {
      ...def,
      outcomes: {
        always: [
          {
            e: 'resource',
            who: 'self',
            res: 'spellSlot',
            level,
            delta:
              actor.features.includes('eldritchMaster') ||
              actor.classes.some((cl) => cl.classId === 'warlock' && cl.level === 20)
                ? count
                : Math.ceil(count / 2),
          },
        ],
      },
    };
  }
  if (def.id === 'tollTheDead') {
    const sides = target && target.hp.current < target.hp.max ? 12 : 8;
    const count = 1 + (def.spell?.cantripScaling?.at.filter((n) => characterLevel(actor) >= n).length ?? 0);
    return {
      ...def,
      outcomes: { onSaveFail: [{ e: 'damage', type: 'necrotic', amount: { dice: `${count}d${sides}` } }] },
    };
  }
  return def;
}

export function quickened(actor: Creature, def: ActionDef) {
  return !!def.spell && def.economy === 'action' && actor.statuses.some((s) => s.statusId === 'quickenedSpellReady');
}

export function markForMove(action: string) {
  return action === 'moveHex' ? 'hex' : action === 'moveHuntersMark' ? 'huntersMark' : undefined;
}

function blocked(state: GameState, c: Creature, content: ContentBundle, what: string): boolean {
  return collectModifiers(state, c.id, content).some((a) => a.mod.m === 'block' && a.mod.what === what);
}

/** Сколько целей допускает действие (с апкастом). */
export function targetCount(state: GameState, def: ActionDef, actor: EntityId, content: ContentBundle): number {
  if (def.targeting.type !== 'creature') return 1;
  return Math.max(1, evaluateValue(def.targeting.count ?? 1, { state, content, roles: { self: actor } }));
}

function costReasons(
  state: GameState,
  c: Creature,
  def: ActionDef,
  slot: number | undefined,
  content: ContentBundle,
  freeSpellSlot = false,
): Reason[] {
  const out: Reason[] = [];
  for (const cost of def.costs ?? []) {
    if (freeSpellSlot && cost.res === 'spellSlot') continue;
    const r = c.resources[cost.res];
    if (cost.level !== undefined) {
      const level = cost.level === 'chosenSlot' ? defaultSpellSlotLevel(c, def, content, slot) : cost.level;
      if (def.spell && level < def.spell.level) out.push({ code: 'slotTooLow', params: { level } });
      const have = r?.byLevel?.[level - 1] ?? 0;
      if (have < cost.amount) out.push({ code: 'noSpellSlot', params: { res: cost.res, level } });
      const turn = state.combat?.turn;
      if (turn?.actorId === c.id && turn.spellSlotSpentThisTurn && cost.res === 'spellSlot' && def.spell) {
        out.push({ code: def.economy === 'bonus' ? 'spellBlockedBonusRule' : 'oneSpellSlotPerTurn' });
      }
    } else if ((r?.current ?? 0) < cost.amount) {
      out.push({ code: 'noResource', params: { res: cost.res } });
    }
  }
  return out;
}

function economyReasons(
  state: GameState,
  c: Creature,
  def: ActionDef,
  weapon: WeaponUse,
  content: ContentBundle,
): Reason[] {
  const combat = state.combat;
  const stand = def.id === 'standUp' ? standUpCost(state, c.id, content) : undefined;
  if (def.id === 'standUp' && stand === undefined) return [{ code: 'actionUnavailable', params: { action: def.id } }];
  if (!combat) return [];
  const turn = combat.turn;
  if (turn.actorId !== c.id) return [{ code: 'notYourTurn' }];
  const out: Reason[] = [];
  const e = def.economy;
  if (hasDazedActionCap(state, c, content)) {
    const bonus = e === 'bonus' || quickened(c, def);
    if (bonus && (turn.moved || turn.actionUsed > 0)) return [{ code: 'bonusActionsBlocked' }];
    if (
      e === 'action' &&
      !bonus &&
      (turn.moved || turn.bonusUsed || (turn.actionUsed > 0 && !(isAttackActionPart(def) && turn.attacksLeft > 0)))
    )
      return [{ code: 'actionsBlocked' }];
    if ((typeof e === 'object' || stand !== undefined) && (turn.actionUsed > 0 || turn.bonusUsed))
      return [{ code: 'notEnoughMovement' }];
  }
  if (turn.confusedLocked && e !== 'reaction') {
    out.push({ code: 'actionsBlocked' });
    return out;
  }
  if (e === 'reaction') out.push({ code: 'reactionOnly' });
  else if (e === 'action') {
    const attackLeft =
      (isAttackActionPart(def) || isCantripAttackAction(state, c, def, content)) &&
      turn.attacksLeft > 0 &&
      attacksPerAction(state, c.id, content, def.id) > 1;
    if (
      !attackLeft &&
      !quickened(c, def) &&
      turn.actionUsed >= actionsAllowed(state, c.id, content) &&
      !canUseSurge(state, def) &&
      !canUseHaste(state, c, def)
    )
      out.push({ code: 'noActionLeft' });
  } else if (e === 'bonus') {
    if (isLightExtraAttack(def)) {
      const light = lightExtraEconomy(state, c, weapon, content);
      out.push(...light.reasons);
      if (light.ok && !light.nick && turn.bonusUsed) out.push({ code: 'noBonusActionLeft' });
    } else if (turn.bonusUsed) out.push({ code: 'noBonusActionLeft' });
  } else if (typeof e === 'object' || stand !== undefined) {
    const need = stand ?? movementEconomy(def);
    const active = activeStatusIds(c, content, state);
    const freeEscapeOk =
      def.id === 'freeEscape' &&
      hasFreedomOfMovement(state, c, content) &&
      (active.has('grappled') || active.has('restrained')) &&
      !active.has('unconscious') &&
      !active.has('petrified') &&
      !active.has('steadyAim') &&
      !active.has('lethargic') &&
      speedWithoutGrapple(state, c.id, content) + EPS >= need;
    if (!freeEscapeOk && turn.movementLeft + EPS < need) {
      out.push({ code: 'notEnoughMovement', params: { need, left: Math.round(turn.movementLeft * 10) / 10 } });
    }
  }
  return out;
}

function limitReasons(c: Creature, def: ActionDef): Reason[] {
  const l = def.limits;
  if (!l) return [];
  if ('recharge' in l) return usageOf(c, 'recharge', def.id) > 0 ? [{ code: 'recharging' }] : [];
  return usageOf(c, l.per, `action:${def.id}`) >= l.count ? [{ code: 'limitReached', params: { per: l.per } }] : [];
}

function dedupeReasons(reasons: Reason[]): Reason[] {
  const seen = new Set<string>();
  const out: Reason[] = [];
  for (const r of reasons) {
    const key = `${r.code}|${r.params ? JSON.stringify(r.params) : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/** Battle slots can override a monster's name and portrait, not its legendary repertoire. */
export function legendaryTemplateId(c: Creature, content: ContentBundle): string {
  if (!c.templateId.startsWith('battle:')) return c.templateId;
  const template = templateOf(c, content);
  const prefix = 'sourceTemplate:';
  const source = template?.tags?.find((tag) => tag.startsWith(prefix))?.slice(prefix.length);
  if (source) return source;
  // Older slot copies kept the original description key even when both display fields changed.
  const original = template?.description?.match(/^content\.original\.creature\.([^.]+)\.desc$/)?.[1];
  if (original && content.creatures[original]?.description === template?.description) return original;
  return c.templateId;
}

/**
 * Можно ли выполнить действие (режим explain: все причины). Цели: существа (`entities`), разрушаемые объекты
 * карты (`props`) для вредящих действий против существ, точка (`point`) для действий по точке и области.
 * Multi-point areas: normal accepts an empty discovery query, preview checks partial picks,
 * and submit always requires the complete set of centers.
 */
export function validateAction(
  state: GameState,
  actor: EntityId,
  action: ActionId,
  targets: TargetSpec,
  opts: ValidateOptions,
  content: ContentBundle,
  map?: CompiledMap,
  mode: 'normal' | 'legendary' | 'submit' | 'preview' = 'normal',
): CondResult {
  const reasons: Reason[] = [];
  if (isTimeStoppedForOther(state, actor)) reasons.push({ code: 'notYourTurn' });
  if (state.pendingReaction) reasons.push({ code: 'reactionPending' });
  const c = state.entities[actor];
  if (!c) return { ok: false, reasons: dedupeReasons([...reasons, { code: 'noActor' }]) };
  if (c.life.state === 'dead') reasons.push({ code: 'actorDead' });
  else if (c.life.state !== 'alive') reasons.push({ code: 'actorDown' });
  const base = content.actions[action];
  if (!base) return { ok: false, reasons: dedupeReasons([...reasons, { code: 'unknownAction', params: { action } }]) };
  const wishVariant =
    (action === 'divineIntervention' && opts.variant === 'wish') ||
    (base.apex === 'greaterDivineIntervention' && content.actions.wish?.variants?.some((v) => v.id === opts.variant));
  if (opts.variant !== undefined && !wishVariant && !base.variants?.some((v) => v.id === opts.variant)) {
    reasons.push({ code: 'unknownVariant', params: { variant: opts.variant } });
  }
  const dragonAction =
    mode === 'legendary' &&
    (action === 'wingGust' || action === 'tailPush') &&
    legendaryTemplateId(c, content) === 'youngObsidianDragon';
  const source = dragonAction ? undefined : actionSource(state, c, action, content, opts.itemId);
  if (!dragonAction && !source) reasons.push({ code: 'actionUnavailable', params: { action } });
  const safeTargets = targets ?? {};
  const targetId = safeTargets.entities?.[0];
  const def = divineWish(
    declaredAction(base, opts, c, targetId !== undefined ? state.entities[targetId] : undefined),
    content,
    opts.variant,
  );
  reasons.push(...apexReasons(state, c, def, safeTargets, content, opts.variant, opts.slotLevel));
  const split = safeTargets.healing;
  if (split !== undefined) {
    const mass = def.outcomes.always?.find((e) => e.e === 'massHeal');
    const ids = safeTargets.entities ?? [];
    if (
      !mass ||
      def.targeting.type !== 'creature' ||
      !split ||
      typeof split !== 'object' ||
      Array.isArray(split) ||
      new Set(ids).size !== ids.length ||
      !Object.keys(split).length ||
      Object.entries(split).some(([id, hp]) => !ids.includes(id) || !Number.isSafeInteger(hp) || hp <= 0) ||
      Object.values(split).reduce((sum, hp) => sum + hp, 0) > (mass.pool ?? 700)
    )
      reasons.push({ code: 'invalidTarget' });
  }
  reasons.push(...capReasons(state, c, def, safeTargets, content, opts.variant));
  if (def.id === 'holyBurst' && !holyWeaponBearer(state, c.id)) reasons.push({ code: 'invalidTarget' });
  reasons.push(...cunningStrikePrepareReasons(c, def.id, content));
  if (def.id === 'magicalCunning') {
    const level = c.classes.find((cl) => cl.classId === 'warlock')?.level ?? 0;
    const spec = pactSlotSpec(level);
    const pool = c.resources.spellSlot;
    if (
      state.combat ||
      level < 2 ||
      !pool?.byLevel ||
      (pool.byLevel[spec.level - 1] ?? 0) >= (pool.byLevelMax?.[spec.level - 1] ?? spec.count)
    )
      reasons.push({ code: 'actionUnavailable', params: { action: def.id } });
  }
  if (def.id === 'chargeStrike' && !charged(state, c, targetId ? state.entities[targetId] : undefined))
    reasons.push({ code: 'actionUnavailable', params: { action: def.id } });
  if (def.id === 'psychicVeil') reasons.push(...psychicVeilCostReasons(c));
  if (source?.via === 'item') reasons.push(...itemChargeReasons(state, source.itemId, content));
  if (opts.slotLevel !== undefined && (!Number.isInteger(opts.slotLevel) || opts.slotLevel < 1 || opts.slotLevel > 9))
    reasons.push({ code: 'actionUnavailable', params: { action } });
  const arcanumCircle = ([6, 7, 8, 9] as const).find((circle) => c.mysticArcanum?.[circle] === def.id);
  if (
    opts.slotLevel !== undefined &&
    (def.id === 'divineIntervention' ||
      (arcanumCircle !== undefined && opts.slotLevel !== arcanumCircle) ||
      (def.spell &&
        def.spell.level > 0 &&
        !usesChosenSlot(def) &&
        opts.slotLevel !== def.spell.level &&
        !def.costs?.some((cost) => cost.res === 'spellSlot' && cost.level === opts.slotLevel)))
  )
    reasons.push({ code: 'actionUnavailable', params: { action } });
  if (def.id === 'convertSlot') {
    const points = c.resources.sorceryPoints;
    if (!points || points.current >= points.max) reasons.push({ code: 'actionUnavailable', params: { action } });
  }
  if (def.id === 'createSlot') {
    const level = def.outcomes.always?.[0];
    const sorcerer = c.classes.find((cl) => cl.classId === 'sorcerer')?.level ?? 0;
    if (
      level?.e !== 'resource' ||
      typeof level.level !== 'number' ||
      sorcerer < Math.max(2, 2 * level.level - 1) ||
      !c.resources.spellSlot?.byLevelMax?.[level.level - 1]
    )
      reasons.push({ code: 'actionUnavailable', params: { action } });
  }
  if (def.id === 'fontOfInspiration') {
    const pool = c.resources.bardicInspiration;
    if (!pool || pool.current >= pool.max) reasons.push({ code: 'actionUnavailable', params: { action } });
  }
  if (def.id === 'wildResurgenceSlot') {
    const slots = c.resources.spellSlot;
    if (!slots || slots.current >= slots.max || (slots.byLevel?.[0] ?? 0) >= (slots.byLevelMax?.[0] ?? 0))
      reasons.push({ code: 'actionUnavailable', params: { action } });
  }
  if (def.id === 'wildResurgence' && !c.resources.wildShape?.max)
    reasons.push({ code: 'actionUnavailable', params: { action } });
  if ((def.id === 'tacticalShift' || def.id === 'withdrawStep') && speedOf(state, actor, content) <= 0)
    reasons.push({ code: 'actionUnavailable', params: { action } });
  if (def.id === 'steadyAim' && !c.features.includes('infiltrationExpertise') && state.combat?.turn.moved)
    reasons.push({ code: 'alreadyMoved' });

  const statuses = activeStatusIds(c, content, state);
  if (isBanished(state, c, content)) reasons.push({ code: 'targetBanished' });
  else if (statuses.has('incapacitated'))
    reasons.push({
      code: statuses.has('unconscious')
        ? 'incapacitatedUnconscious'
        : statuses.has('petrified')
          ? 'incapacitatedPetrified'
          : statuses.has('paralyzed')
            ? 'incapacitatedParalyzed'
            : statuses.has('stunned')
              ? 'incapacitatedStunned'
              : 'incapacitated',
    });
  if (def.economy === 'action' && blocked(state, c, content, 'actions')) reasons.push({ code: 'actionsBlocked' });
  if (
    def.economy === 'bonus' &&
    (blocked(state, c, content, 'bonusActions') ||
      activeStatusIds(c, content, state).has('confused') ||
      hasDirectTag(state, c, content, 'confused'))
  )
    reasons.push({ code: 'bonusActionsBlocked' });
  const repeatsSpell =
    c.grantedActions?.some((g) => g.action === def.id && g.concentrationOf === c.id) &&
    c.concentration &&
    content.actions[c.concentration.actionId]?.spell;
  if (magicalAction(def) || repeatsSpell) {
    const features = featuresOf(c, content);
    const beastCasting =
      hasBeastSpells(c, content, def.spell) ||
      (features.includes('circleForms') &&
        ['cureWounds', 'moonbeam', 'starryWisp', 'conjureAnimals', 'fountOfMoonlight'].includes(def.id));
    if (inNullField(state, c.pos, c.size)) reasons.push({ code: 'spellBlockedAntimagic' });
    else if (statuses.has('befuddlement')) reasons.push({ code: 'spellBlockedBefuddled' });
    else if (statuses.has('rage') && def.spell) reasons.push({ code: 'spellBlockedRage' });
    else if (
      collectModifiers(state, c.id, content).some(
        ({ mod, source }) =>
          mod.m === 'block' &&
          mod.what === 'spellcasting' &&
          !(beastCasting && source.kind === 'status' && source.id === 'wildShape'),
      )
    )
      reasons.push({ code: 'spellcastingBlocked' });
  }
  if (hasDirectTag(state, c, content, 'polymorphed')) {
    const poly = c.statuses.find((s) => s.statusId === 'polymorph');
    const form = resolveBeastForm(poly?.params);
    const allowedBeast = new Set([...beastFormActions(poly?.params, content), ...BASIC_POLYMORPH_ACTIONS]);
    if (poly?.sourceId !== c.id) allowedBeast.delete('revertPolymorph');
    if (form.harmless) {
      for (const a of HARMLESS_FORBIDDEN_ACTIONS) allowedBeast.delete(a);
    }
    if (!allowedBeast.has(def.id)) reasons.push({ code: 'actionUnavailable', params: { action: def.id } });
  }
  if (NON_STACKING_METAMAGIC_ACTIONS.has(def.id)) {
    const sorceryIncarnate =
      hasDirectTag(state, c, content, 'sorceryIncarnate') &&
      (hasDirectTag(state, c, content, 'innateSorcery') || c.statuses.some((s) => s.statusId === 'innateSorcery'));
    const maxMeta = sorceryIncarnate ? 2 : 1;
    if (activeMetamagicCount(state, c) >= maxMeta) reasons.push({ code: 'limitReached', params: { per: 'turn' } });
  }
  if (def.id === 'cunningStrikePoison' && !c.inventory.some((id) => state.items[id]?.defId === 'poisonersKit'))
    reasons.push({ code: 'needPoisonersKit' });
  const mark = markForMove(def.id);
  if (mark) {
    const conc = c.concentration;
    const prev = state.entities[conc?.markedId ?? ''];
    if (conc?.actionId !== mark || !conc.markedId || (prev && prev.life.state !== 'dead' && prev.hp.current > 0))
      reasons.push({ code: 'actionUnavailable', params: { action: def.id } });
    if (targetId && state.entities[targetId]?.hp.current === 0) reasons.push({ code: 'invalidTarget' });
  }
  if (def.spell && opts.slotLevel !== undefined && def.spell.level === 0) reasons.push({ code: 'cantripNoSlot' });

  const weapon = weaponFor(state, c, def, content, opts.itemId);
  if (
    def.resolution.kind === 'save' &&
    def.outcomes.onSaveFail?.some((e) => e.e === 'applyStatus' && e.status === 'grappled') &&
    unarmedLineage(def, content) &&
    !freeGrappleHand(state, c)
  )
    reasons.push({ code: 'wielding' });
  if (weapon.def?.weapon?.properties.includes('twoHanded') && grappleHands(state, c.id).size)
    reasons.push({ code: 'wielding' });
  if (def.id === 'enhancedDualWielding') {
    const first = state.combat?.turn.lightAttackItem;
    if (!first) reasons.push({ code: 'noLightAttack' });
    else if (first === weapon.itemId) reasons.push({ code: 'sameLightWeapon' });
    if (weapon.def?.weapon?.range !== 'melee' || weapon.def.weapon.properties.includes('twoHanded'))
      reasons.push({ code: 'notWielding' });
  }
  const lightExtra = isLightExtraAttack(def);
  if (
    def.resolution.kind === 'attack' &&
    def.resolution.attack === 'rangedWeapon' &&
    def.tags.includes('weapon') &&
    !weapon.def
  ) {
    reasons.push({ code: 'noRangedWeapon' });
  }
  if (lightExtra && !state.combat) {
    const main = equippedItem(state, c, 'mainHand', content)?.def;
    const off = weapon.hand === 'off' ? weapon.def : equippedItem(state, c, 'offHand', content)?.def;
    if (!main?.weapon?.properties.includes('light')) reasons.push({ code: 'needLightMainHand' });
    if (!off?.weapon?.properties.includes('light')) reasons.push({ code: 'needLightOffHand' });
  }
  if (
    !lightExtra &&
    def.resolution.kind === 'attack' &&
    def.resolution.attack === 'meleeWeapon' &&
    effectsUseWeaponDamage(def.outcomes.onHit) &&
    !weapon.def
  )
    reasons.push({ code: 'notWielding' });
  if (mode !== 'legendary') {
    const itemDef = source?.via === 'item' ? content.items[state.items[source.itemId]?.defId ?? ''] : undefined;
    const freeSpellSlot = source?.via === 'item' && isMagicItemChargeOrScroll(itemDef, def);
    reasons.push(...economyReasons(state, c, def, weapon, content));
    reasons.push(...costReasons(state, c, def, opts.slotLevel, content, freeSpellSlot));
  }
  reasons.push(...limitReasons(c, def));

  const firstTarget = safeTargets.entities?.[0];
  if (
    def.id === 'escapeRestraint' &&
    (!c.statuses.some((s) => s.statusId === 'restrained' && !suppressed(state, c, s, content)) ||
      activeStatusIds(c, content, state).has('whirlwindCaught'))
  )
    reasons.push({ code: 'invalidTarget' });
  if (def.requires) {
    const r = evaluateCondition(
      def.requires,
      {
        state,
        content,
        roles: { self: actor, ...(firstTarget !== undefined ? { target: firstTarget } : {}) },
        event: { action: def.id, ...(opts.slotLevel !== undefined ? { slotLevel: opts.slotLevel } : {}) },
      },
      'explain',
    );
    reasons.push(...(lightExtra ? r.reasons.filter((x) => x.code !== 'notWielding') : r.reasons));
  }
  const view = map ? mapView(map, state) : undefined;
  if (
    (def.id === 'hide' || def.id === 'cunningHide') &&
    view &&
    observedByEnemies(state, c.id, content, view).length > 0
  ) {
    reasons.push({ code: 'inEnemySight' });
  }
  if (safeTargets.point) {
    if (
      def.id === 'steelWindStrike' &&
      !steelLanding(state, c, safeTargets.point, safeTargets.entities ?? [], content, view)
    )
      reasons.push({ code: 'invalidPoint' });
    if (def.id === 'shadowStep' && !shadowStepAllowed(state, c, safeTargets.point, content, view, opts.variant))
      reasons.push({ code: 'invalidPoint' });
    if (def.id === 'conjureElemental' && !elementalSpaceFree(state, safeTargets.point))
      reasons.push({ code: 'invalidPoint' });
    if (
      ['bonesOfTheEarth', 'arcaneGate', 'bladeBarrier', 'wallOfIce'].includes(def.id) &&
      !validBarrierPlacement(state, content, view, c, def.id, safeTargets, opts.slotLevel)
    )
      reasons.push({ code: 'invalidPoint' });
  }
  const area = def.targeting;
  if (area.type === 'area' && area.maxPoints && area.origin === 'point') {
    const points = areaPoints(safeTargets);
    const keys = new Set(points.map((p) => `${p?.x}:${p?.y}:${p?.z}`));
    const discovery = mode === 'normal' && Object.keys(safeTargets).length === 0;
    const minimum = mode === 'preview' ? 1 : (area.minPoints ?? 1);
    if ((!discovery && points.length < minimum) || points.length > area.maxPoints || keys.size !== points.length)
      reasons.push({ code: 'invalidPoint' });
    else
      for (const point of points) {
        if (!point || ![point.x, point.y, point.z].every(Number.isFinite)) reasons.push({ code: 'invalidPoint' });
        else reasons.push(...targetReasons(state, c, def, weapon, { point }, content, view));
      }
  } else reasons.push(...targetReasons(state, c, def, weapon, safeTargets, content, view, opts.slotLevel));
  const deduped = dedupeReasons(reasons);
  return { ok: deduped.length === 0, reasons: deduped };
}

/** Accept points alone or a primary point followed by additional centers. */
export function areaPoints(targets: TargetSpec): Vec3[] {
  const { point, points = [] } = targets;
  if (!Array.isArray(points)) return [];
  // Preserve duplicates so validation cannot mistake a repeated primary center for a legal selection.
  return point === undefined ? points : [point, ...points];
}

export function charged(state: GameState, actor: Creature, target?: Creature): boolean {
  const turn = state.combat?.turn;
  const from = turn?.chargeFrom;
  if (!from || turn?.actorId !== actor.id || flatDistance(from, actor.pos) < 3 - EPS) return false;
  if (!target) return true;
  const dx = actor.pos.x - from.x,
    dz = actor.pos.z - from.z;
  const tx = target.pos.x - actor.pos.x,
    tz = target.pos.z - actor.pos.z;
  return (
    dx * tx + dz * tz > 0 &&
    Math.abs(dx * tz - dz * tx) <= flatDistance(from, actor.pos) * footprintRadius(target.size) + EPS
  );
}

export function steelLanding(
  state: GameState,
  actor: Creature,
  p: Vec3,
  ids: readonly EntityId[],
  content: ContentBundle,
  map?: CompiledMap,
): boolean {
  const radius = footprintRadius(actor.size);
  if (
    ![p.x, p.y, p.z].every(Number.isFinite) ||
    !ids.some((id) => {
      const t = state.entities[id];
      return t && distanceToPoint(t, p) <= 1.5 + EPS;
    })
  )
    return false;
  return (
    !isTeleportBlocked(state, actor, p, content) &&
    !solidWallBlocks(state, p, p, radius) &&
    (!map || canLand(map, p, radius)) &&
    !Object.values(state.entities).some(
      (o) =>
        o.id !== actor.id &&
        o.life.state !== 'dead' &&
        !o.fled &&
        !isBanished(state, o, content) &&
        Math.abs(o.pos.y - p.y) < 1.5 &&
        flatDistance(o.pos, p) < radius + footprintRadius(o.size) - EPS,
    )
  );
}

function targetReasons(
  state: GameState,
  c: Creature,
  def: ActionDef,
  weapon: WeaponUse,
  targets: TargetSpec,
  content: ContentBundle,
  map: CompiledMap | undefined,
  slotLevel?: number,
): Reason[] {
  const out: Reason[] = [];
  const safeTargets = targets ?? {};
  const t = def.targeting;
  const los = lineOfSightFn(state, map);
  if (t.type === 'creature') {
    const ids = safeTargets.entities ?? [];
    const props = safeTargets.props ?? [];
    const n = ids.length + props.length;
    const max = targetCount(state, def, c.id, content);
    if (n === 0) out.push({ code: 'noTarget' });
    if (n > max) out.push({ code: 'tooManyTargets', params: { max } });
    if (t.distinct !== false && new Set(ids).size !== ids.length) out.push({ code: 'duplicateTarget' });
    const range = actionRange(state, c, def, weapon, content);
    const sword =
      def.id === 'strikeMordenkainenSword'
        ? state.hazards.find((h) => h.hazard === 'mordenkainenSword' && h.concentrationOf === c.id)
        : undefined;
    if (def.id === 'strikeMordenkainenSword' && !sword) out.push({ code: 'invalidTarget' });
    if (
      props.length &&
      (def.id === 'chainLightning' || sword || def.id === 'mordenkainenSword' || SMITE_ACTION_IDS.has(def.id))
    )
      out.push({ code: 'invalidTarget' });
    for (const id of new Set(ids)) {
      const jump = def.id === 'chainLightning' && ids[0] && id !== ids[0] ? state.entities[ids[0]] : undefined;
      const origin = jump ?? c;
      const reach = jump ? toMeters({ ft: 30 }) : range;
      const tc = state.entities[id];
      if (!tc) {
        out.push({ code: 'unknownTarget', params: { target: id } });
        continue;
      }
      const circle = spellCircle(def);
      if (magicalAction(def) && inNullField(state, tc.pos, tc.size))
        out.push({ code: 'targetInAntimagic', params: { target: id } });
      else if (circle !== undefined && globeBlocksSpell(state, c.pos, tc.pos, circle))
        out.push({ code: 'blockedByGlobe', params: { target: id } });
      if (def.spell?.school === 'divination' && activeStatusIds(tc, content, state).has('mindBlank'))
        out.push({ code: 'mindBlankImmune', params: { target: id } });
      if (t.targetLife === 'dead') {
        if (tc.life.state !== 'dead' || (def.id === 'handOfUltimateMercy' && (tc.life.deadRounds ?? 0) > 14400))
          out.push({ code: 'invalidTarget', params: { target: id } });
      } else if (tc.life.state === 'dead') out.push({ code: 'targetDead', params: { target: id } });
      else if (t.targetLife === 'alive' && tc.life.state !== 'alive')
        out.push({ code: 'invalidTarget', params: { target: id } });
      if (def.id === 'polymorph' || def.id === 'truePolymorph') {
        if (tc.hp.current <= 0) out.push({ code: 'invalidTarget', params: { target: id } });
        const polyFx = [...(def.outcomes.always ?? []), ...(def.outcomes.onSaveFail ?? [])].find(
          (e): e is Extract<Effect, { e: 'applyStatus' }> => e.e === 'applyStatus' && e.status === 'polymorph',
        );
        if (polyFx) {
          const form = resolveBeastForm(polyFx.params);
          if (!form.harmless) {
            const lvl = characterLevel(tc);
            const targetMaxCr = lvl > 0 ? lvl : (templateOf(tc, content)?.cr ?? 0);
            if (form.cr > targetMaxCr)
              out.push({ code: 'polymorphCrTooHigh', params: { target: id, cr: form.cr, max: targetMaxCr } });
          }
        }
      }
      if (id !== c.id && isBanished(state, tc, content)) out.push({ code: 'targetBanished', params: { target: id } });
      if (
        id !== c.id &&
        ((def.id !== 'disintegrate' && isEnclosedSphere(state, tc, content)) || isEnclosedSphere(state, c, content))
      ) {
        out.push({ code: 'enclosedInSphere', params: { target: id } });
      }
      if (tc.fled) out.push({ code: 'invalidTarget', params: { target: id } });
      if (sword && wallBlocks(state, content, sword.center, tc.pos, 'blocksMovement'))
        out.push({ code: 'invalidTarget' });
      if (id !== origin.id && (sword ? distanceToPoint(tc, sword.center) : creatureDistance(origin, tc)) > reach + EPS)
        out.push({ code: 'tooFar', params: { m: reach, target: id } });
      const hostileAction =
        def.tags.includes('harmful') ||
        def.resolution.kind === 'attack' ||
        def.resolution.kind === 'save' ||
        def.resolution.kind === 'check';
      if (hostileAction && tc.faction === 'neutral') {
        out.push({ code: 'isNeutral', params: { target: id } });
      }
      if ((def.tags.includes('harmful') || def.resolution.kind === 'attack') && charmedBy(c, id, content, state))
        out.push({ code: 'invalidTarget' });
      if (
        (def.id === 'help' || def.extends === 'help' || def.id === 'helpRevive') &&
        tc.life.state !== 'alive' &&
        relationOf(c, tc) !== 'ally'
      )
        out.push({ code: 'invalidTarget' });
      if (
        id !== c.id &&
        relationOf(c, tc) === 'enemy' &&
        activeStatusIds(tc, content, state).has('hidden') &&
        !canSeeThroughHidden(state, content, c, tc)
      ) {
        out.push({ code: 'targetHidden', params: { target: id } });
      }
      const needsSight =
        (!!def.spell || !!markForMove(def.id)) &&
        def.resolution.kind !== 'attack' &&
        t.range !== 'touch' &&
        !SMITE_ACTION_IDS.has(def.id) &&
        def.id !== 'hailOfThorns';
      if (
        id !== origin.id &&
        (wallBlocks(state, content, origin.pos, tc.pos, 'blocksProjectiles') ||
          (los && !los(origin.id, id)) ||
          (needsSight &&
            !evaluateCondition(
              { p: 'canSee', who: 'self', target: 'target' },
              { state, content, roles: { self: c.id, target: id } },
              'fast',
            ).ok))
      )
        out.push({ code: 'noLineOfSight', params: { target: id } });
      if (t.filter) {
        const r = evaluateCondition(
          t.filter,
          { state, content, roles: { self: c.id, target: id }, ...(los ? { lineOfSight: los } : {}) },
          'explain',
        );
        out.push(...r.reasons);
      }
    }
    for (const pid of props) {
      const wall = state.hazards.find((h) => h.id === pid);
      const p = wall ? stonePanel(wall, def.id === 'disintegrate') : mapProp(map, pid);
      const breakable = p ? content.props?.[p.kind]?.breakable : undefined;
      if (
        !p ||
        (!breakable && !(wall && def.id === 'disintegrate' && canDisintegrateWall(wall))) ||
        !def.tags.includes('harmful')
      )
        out.push({ code: 'propNotTargetable', params: { prop: pid } });
      else if (state.props[pid]?.destroyed) out.push({ code: 'propDestroyed', params: { prop: pid } });
      else {
        const d = distanceToPoint(c, p.pos);
        if (d > range + EPS) out.push({ code: 'tooFar', params: { m: range, prop: pid } });
        const level = spellCircle(def);
        if (level !== undefined && globeBlocksSpell(state, c.pos, p.pos, level))
          out.push({ code: inNullField(state, p.pos) ? 'targetInAntimagic' : 'blockedByGlobe', params: { prop: pid } });
        if (
          wallBlocks(state, content, c.pos, p.pos, 'blocksProjectiles', pid) ||
          (!wall && def.resolution.kind !== 'attack' && obscured(state, content, c, p.pos, d)) ||
          (map &&
            !hasLineOfSight({ ...map, blockers: map.blockers.filter((b) => b.propId !== pid) }, c.pos, p.pos, {
              toHeight: 0.5,
            }))
        ) {
          out.push({ code: 'noLineOfSight', params: { prop: pid } });
        }
      }
    }
  } else if (t.type === 'point' || (t.type === 'area' && t.origin === 'point')) {
    const p = safeTargets.point;
    const summon =
      t.type === 'point'
        ? [...(def.outcomes.once ?? []), ...(def.outcomes.always ?? [])].find((e) => e.e === 'summon')
        : undefined;
    // Point summons use the same cast level for the click and the nearest legal landing.
    const circle =
      summon && def.spell && usesChosenSlot(def) ? defaultSpellSlotLevel(c, def, content, slotLevel) : spellCircle(def);
    if (p && t.type === 'point' && magicalAction(def)) {
      if (inNullField(state, p)) out.push({ code: 'targetInAntimagic' });
      else if (circle !== undefined && globeBlocksSpell(state, c.pos, p, circle)) out.push({ code: 'blockedByGlobe' });
    }
    if (p && def.spell && !def.tags.includes('movement') && wallBlocks(state, content, c.pos, p, 'blocksProjectiles'))
      out.push({ code: 'noLineOfSight' });
    const moveHazardFx = [...(def.outcomes.once ?? []), ...(def.outcomes.always ?? [])].find(
      (e): e is Extract<Effect, { e: 'hazard'; op: 'move' }> => e.e === 'hazard' && e.op === 'move',
    );
    const center =
      def.id === 'moveMoonbeam'
        ? state.hazards.find((h) => h.hazard === 'moonbeam' && h.concentrationOf === c.id)?.center
        : moveHazardFx
          ? state.hazards.find(
              (h) => h.hazard === moveHazardFx.hazard && (h.concentrationOf === c.id || h.ownerId === c.id),
            )?.center
          : def.id === 'callLightningBolt'
            ? c.concentration?.point
            : undefined;
    if ((def.id === 'moveMoonbeam' || moveHazardFx !== undefined) && !center) out.push({ code: 'invalidPoint' });
    const baseT = content.actions[def.id]?.targeting;
    const baseTRange = baseT && (baseT.type === 'point' || baseT.type === 'area') ? baseT.range : undefined;
    const curTRange = t.type === 'point' ? t.range : t.range;
    const variantDoubled =
      baseTRange !== undefined && curTRange !== undefined && toMeters(curTRange) > toMeters(baseTRange) + EPS;
    const distant = !!def.spell && !variantDoubled && c.statuses.some((s) => s.statusId === 'distantSpellReady');
    const baseRange = center
      ? moveHazardFx?.maxDistance
        ? toMeters(moveHazardFx.maxDistance)
        : def.id === 'moveMoonbeam' || def.id === 'callLightningBolt'
          ? toMeters({ ft: 60 })
          : t.type === 'point'
            ? toMeters(t.range)
            : Number.POSITIVE_INFINITY
      : t.type === 'point'
        ? toMeters(t.range)
        : t.range
          ? toMeters(t.range)
          : Number.POSITIVE_INFINITY;
    const range =
      summon || def.id === 'tacticalShift' || def.id === 'withdrawStep'
        ? actionRange(state, c, def, weapon, content)
        : distant && Number.isFinite(baseRange)
          ? baseRange * 2
          : baseRange;
    if (!p) out.push({ code: 'noPoint' });
    else {
      if (isEnclosedSphere(state, c, content) && distanceToPoint(c, p) > EPS) out.push({ code: 'invalidPoint' });
      const distance = center
        ? Math.sqrt((center.x - p.x) ** 2 + (center.y - p.y) ** 2 + (center.z - p.z) ** 2)
        : distanceToPoint(c, p);
      if (distance > range + EPS) out.push({ code: 'tooFar', params: { m: range } });
      if (
        center &&
        moveHazardFx &&
        (moveHazardFx.hazard === 'whirlwind' || moveHazardFx.hazard === 'conjureCelestial') &&
        wallBlocks(state, content, center, p, 'blocksMovement')
      )
        out.push({ code: 'invalidPoint' });
      if (center && moveHazardFx && t.type === 'point') {
        const casterMax = toMeters(t.range);
        if (distanceToPoint(c, p) > casterMax + EPS) out.push({ code: 'tooFar', params: { m: casterMax } });
      }
      if (t.type === 'point' && distance <= range + EPS) {
        const template = summon && content.creatures[summon.creature];
        if (template && !summonLanding(state, map, p, template.size, c, range, circle))
          out.push({ code: 'invalidPoint' });
      }
      const moveFx = [...(def.outcomes.once ?? []), ...(def.outcomes.always ?? [])].find((e) => e.e === 'move');
      if (t.type === 'point' && moveFx) {
        const radius = footprintRadius(c.size);
        const dx = p.x - c.pos.x;
        const dy = p.y - c.pos.y;
        const dz = p.z - c.pos.z;
        if (
          (moveFx.kind === 'teleport' && isTeleportBlocked(state, c, p, content)) ||
          solidWallBlocks(state, p, p, radius) ||
          (map && !canLand(map, p, radius)) ||
          Math.sqrt(dx * dx + dy * dy + dz * dz) > range + EPS ||
          Object.values(state.entities).some(
            (o) =>
              o.id !== c.id &&
              o.life.state !== 'dead' &&
              !isBanished(state, o, content) &&
              Math.abs(o.pos.y - p.y) < 1.5 &&
              flatDistance(o.pos, p) < radius + footprintRadius(o.size) - EPS,
          )
        )
          out.push({ code: 'invalidPoint' });
      }
      const ignoresSight = def.id === 'dimensionDoor';
      if (
        !ignoresSight &&
        (((def.id === 'mistyStep' ||
          def.id === 'arcaneCharge' ||
          (t.type === 'area' && t.maxPoints) ||
          def.apex === 'dimensionalTravel') &&
          (activeStatusIds(c, content, state).has('blinded') ||
            obscured(state, content, c, p, distanceToPoint(c, p)))) ||
          (map && !hasLineOfSight(map, c.pos, p, { toHeight: 0.9 })))
      )
        out.push({ code: 'noLineOfSight' });
    }
  } else if (
    t.type === 'area' &&
    t.origin === 'self' &&
    (t.shape === 'cone' || t.shape === 'line' || t.shape === 'cube')
  ) {
    if (!safeTargets.point && !safeTargets.direction) out.push({ code: 'noDirection' });
  }
  return out;
}

/** Требование `economy` в метрах (`{ movement }`), иначе 0. */
export function movementEconomy(def: ActionDef): number {
  return typeof def.economy === 'object' ? toMeters(def.economy.movement) : 0;
}

export { ECONOMY };
