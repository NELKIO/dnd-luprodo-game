/**
 * Бросок атаки и урон (документ 11 §8, `02_combat.md` §6, SRD 5.2.1 «Making an Attack»).
 *
 * Порядок атаки по существу:
 * 1. Ситуативные помеха и прибавки: дальняя атака при враге в 1,5 м (видит атакующего, не недееспособен), цель
 *    дальше нормальной дистанции, тяжёлое оружие при Сил/Лов < 13; укрытие (лучшее из карты и существ на линии) —
 *    к КД; высота (`houseRules.highGroundAdvantage`): дальняя атака оружием с высоты ≥ 2,5 м над целью +2, снизу −2.
 * 2. `d20Test` (d20 + мод + БМ против КД), событие `roll`; затем окончание статусов `endsOn attackRolled` у
 *    атакующего (`as: 'actor'`) и у цели (`as: 'target'`), триггеры `attackRolled`.
 * 3. Окно `afterRoll` (Shield, Parry, приёмы) — бросок пересчитывается после каждой реакции.
 * 4. Попадание (натуральная 20 — крит; `critOnHit` цели в пределах дистанции — тоже крит): окно `onHit`, пакет урона
 *    (урон `onHit`/`onCrit` по цели + `extraDamage` + `damageBonus` атакующего, по типам; на крите кости дважды,
 *    модификаторы — один раз), окно `beforeDamage`, урон, триггеры `attackHit` (Sneak Attack), окно `afterDamage`,
 *    окно `reducedToZero`, прочие эффекты попадания, мастерство оружия.
 * 5. Промах: эффекты `onMiss`, триггеры `attackMissed`, мастерство (Graze).
 * Атака по объекту карты — против `PropDef.breakable.ac`, урон — `damageProp`, без окон.
 */

import { inNullField, suppressed } from '../combat/antimagic';
import { breakMentalPrison } from '../combat/curses6';
import { holyRebuke } from '../combat/eighth';
import { weatherAttackPenalty } from '../combat/fieldQueries';
import { isNaturalAttackAction } from '../combat/forms';
import { damageProp } from '../combat/hazards';
import { openBanishingSmite } from '../combat/qa5';
import type { EvalEvent } from '../conditions/evaluate';
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, charmedBy, obscured, relationOf } from '../conditions/predicates';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { collectModifiers, hasDirectTag, isBanished, isEnclosedSphere, levelFactor } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { acOf } from '../queries/ac';
import {
  equippedItem,
  hasMartialArts,
  hasShillelaghWeapon,
  isMonkWeapon,
  martialArtsDie,
  shillelaghDie,
  spellcastingAbility,
} from '../queries/creature';
import { averageDice } from '../rng/dice';
import { attackInfoOf, d20Test } from '../rolls/d20';
import { creatureDistance, distanceToPoint } from '../spatial/footprint';
import { HIGH_GROUND_MIN_DELTA, heightDelta } from '../spatial/height';
import { facingBetween } from '../spatial/vision';
import { stonePanel, wallBlocks } from '../spatial/walls';
import { applyStatus, removeStatuses } from '../statuses/apply';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ActionDef, AttackKind, ContentBundle, Effect, ItemDef } from '../types/content';
import type { Ability, DamageType, EntityId, ValueExpr, Vec3 } from '../types/core';
import type { GameEvent, RollBreakdown, RollMod } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { apexClass, irresistibleBonus } from './apex';
import { finishPassage, majestyStops, thrallNearby } from './capstones14';
import { addGroup, type DamageGroup, dealDamage, halve, isTargetDamage, rollGroups } from './damage';
import { chooseFeature } from './decisions';
import { charged, effectsUseWeaponDamage, type WeaponUse, weaponFor } from './declare';
import { addUsage, featuresOf, ownActions, usageOf } from './economy';
import { applyMastery } from './mastery';
import { openHand } from './monk';
import {
  applyBestialFuryMarkBonus,
  applyRangedSuddenStrike,
  applyStalkersMassFear,
  applySuperiorHuntersPrey,
} from './paths11';
import { applyCunningStrikeEffects, consumeCunningStrikePacket } from './rogue14';
import { runEffects } from './run';
import { cloneState, type Session, type WindowContext } from './session';
import { checkStealthRevealByObserver } from './stealth';
import { coverAgainst, coverBonus, EPS, hostileAdjacent, lineOfSightFn, mapProp, reachOf } from './targets';
import { fireTriggers } from './triggers';
import { afterRollWindow, openWindowIn } from './windows';

/** Предел вложенности атак (Cleave → реакция → …). */
const MAX_DEPTH = 8;

export interface AttackRequest {
  /** Shared by all rays/bounces of this spell, never by nested reactions. */
  castBonuses?: Set<string>;
  attacker: EntityId;
  target?: EntityId;
  /** Объект карты вместо существа. */
  prop?: string;
  /** Действие (для событий и условий `action`). */
  action: string;
  parentAction?: string;
  withdrawTo?: Vec3;
  kind: AttackKind;
  critMin?: number;
  critDiceMultiplier?: number;
  weapon: WeaponUse;
  relentless?: boolean;
  onHit: readonly Effect[];
  onCrit?: readonly Effect[];
  onMiss?: readonly Effect[];
  /** Урон без положительного мода характеристики (Light-атака, Cleave). */
  noAbilityModToDamage?: boolean;
  extraDamage?: ValueExpr;
  slotLevel?: number;
  /** Может сработать мастерство оружия. */
  mastery: boolean;
  /** Характеристика атаки вместо выбора ядра. */
  ability?: Ability;
}

export interface AttackResult {
  roll: RollBreakdown;
  hit: boolean;
  crit: boolean;
  /** Урон цели (после сопротивлений), включая урон триггеров. */
  dealt: number;
  bounce?: boolean;
}

/** `{ abilityMod: 'attack' }` → `min(мод, 0)`: положительный мод не добавляется, отрицательный — да. */
export function withoutPositiveMod(expr: ValueExpr): ValueExpr {
  if (typeof expr !== 'object') return expr;
  if ('abilityMod' in expr && expr.abilityMod === 'attack') return { min: [expr, 0] };
  if ('sum' in expr) return { sum: expr.sum.map(withoutPositiveMod) };
  return expr;
}

/** Кости оружия для `{ weaponDamage }`: Versatile — двумя руками, если вторая рука пуста; у монаха — не ниже кости Боевых искусств. */
export function weaponDice(
  state: GameState,
  c: Creature,
  content: ContentBundle,
  use: WeaponUse,
): { main?: string; off?: string } {
  const off = equippedItem(state, c, 'offHand', content);
  const ma = hasMartialArts(state, c, content);
  const maDie = ma ? martialArtsDie(c) : undefined;
  const sDie = shillelaghDie(c);
  const dice = (def: ItemDef | undefined, slot: string | undefined): string | undefined => {
    const w = def?.weapon;
    if (!w) return undefined;
    let raw = w.versatile && slot === 'mainHand' && !off ? w.versatile : w.damage;
    if (hasShillelaghWeapon(c, w, state) && averageDice(sDie) > averageDice(raw)) raw = sDie;
    if (maDie && isMonkWeapon(w) && averageDice(maDie) > averageDice(raw)) return maDie;
    return raw;
  };
  const mainUse = use.hand === 'main' && use.def ? use : undefined;
  const main = mainUse
    ? dice(mainUse.def, mainUse.slot)
    : dice(equippedItem(state, c, 'mainHand', content)?.def, 'mainHand');
  const offDice = use.hand === 'off' && use.def ? dice(use.def, 'offHand') : dice(off?.def, 'offHand');
  return { ...(main !== undefined ? { main } : {}), ...(offDice !== undefined ? { off: offDice } : {}) };
}

function bonusMatches(
  on: { attack?: 'melee' | 'ranged' | 'weapon' | 'spell' },
  info: NonNullable<EvalEvent['attack']>,
): boolean {
  if (on.attack === undefined) return true;
  if (on.attack === 'melee' || on.attack === 'ranged') return info.range === on.attack;
  return info.via === on.attack;
}

/** Бросок пакета урона атаки по типам. МУТИРУЕТ `rng`. */
export function rollPacket(
  draft: GameState,
  content: ContentBundle,
  req: AttackRequest,
  effects: readonly Extract<Effect, { e: 'damage' }>[],
  ctx: EffectContext,
  target: EntityId | undefined,
): DamageGroup[] {
  const groups: DamageGroup[] = [];
  const vctx = valueContext(draft, content, ctx);
  const attacker = draft.entities[req.attacker];
  const empoweredUnarmed =
    req.kind === 'unarmed' && attacker !== undefined && hasDirectTag(draft, attacker, content, 'empoweredStrikes');
  const actionDef = content.actions[req.action];
  const lunarRadiant =
    Boolean(attacker?.statuses.some((s) => s.statusId === 'wildShape')) &&
    attacker !== undefined &&
    (hasDirectTag(draft, attacker, content, 'lunarRadiance') || hasDirectTag(draft, attacker, content, 'lunarForm')) &&
    (req.kind === 'unarmed' || (actionDef !== undefined && isNaturalAttackAction(actionDef, attacker, content)));
  const transmuteInst =
    attacker && actionDef?.spell ? attacker.statuses.find((s) => s.statusId === 'transmutedSpellReady') : undefined;
  const transmuteTo = typeof transmuteInst?.params?.type === 'string' ? transmuteInst.params.type : undefined;
  const weaponType = ctx.weaponDamageType;
  const typeOf = (t: DamageType | 'weapon'): DamageType => {
    let resolved: DamageType;
    if (t === 'weapon') {
      if (!weaponType) throw new Error('rules.error.noWeaponDamageType');
      resolved = weaponType;
    } else resolved = t;
    if (empoweredUnarmed && resolved === 'bludgeoning') return 'force';
    if (lunarRadiant && (resolved === 'bludgeoning' || resolved === 'piercing' || resolved === 'slashing'))
      return 'radiant';
    if (
      transmuteTo &&
      ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'].includes(transmuteTo) &&
      ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'].includes(resolved)
    )
      return transmuteTo as DamageType;
    return resolved;
  };
  for (const e of effects) {
    const type = typeOf(e.type);
    const amount = req.noAbilityModToDamage ? withoutPositiveMod(e.amount) : e.amount;
    const savage =
      !!attacker &&
      !!req.weapon.def?.weapon &&
      !usageOf(attacker, 'turn', 'savageAttacker') &&
      featuresOf(attacker, content).includes('savageAttacker') &&
      effectsUseWeaponDamage([e]);
    if (savage) addUsage(attacker, 'turn', 'savageAttacker');
    const rerollOnes =
      req.kind === 'unarmed' &&
      e === effects[0] &&
      !!attacker &&
      featuresOf(attacker, content).includes('tavernBrawler');
    addGroup(
      groups,
      type,
      rollDamage(amount, vctx, draft.rng, ctx.crit === true && e.crit !== 'none', type, req.action, {
        savage,
        rerollOnes,
        critDiceMultiplier: req.critDiceMultiplier,
      }),
    );
  }
  const firstType = groups[0]?.type ?? weaponType;
  // Check wounds before this packet lands, not in attackHit after HP loss.
  const victim = target && draft.entities[target];
  if (
    firstType &&
    victim &&
    attacker &&
    victim.hp.current < victim.hp.max &&
    weaponType &&
    featuresOf(attacker, content).includes('colossusSlayer') &&
    !usageOf(attacker, 'turn', 'colossusSlayer')
  ) {
    addUsage(attacker, 'turn', 'colossusSlayer');
    addGroup(groups, firstType, rollDamage({ dice: '1d8' }, vctx, draft.rng, ctx.crit === true, firstType, req.action));
  }
  if (
    attacker &&
    firstType &&
    (req.kind === 'meleeWeapon' || req.kind === 'unarmed') &&
    featuresOf(attacker, content).includes('radiantStrikes')
  )
    addGroup(groups, 'radiant', rollDamage({ dice: '1d8' }, vctx, draft.rng, ctx.crit === true, 'radiant', req.action));
  if (attacker && victim && thrallNearby(draft, attacker, victim))
    addGroup(groups, 'psychic', rollDamage({ dice: '1d6' }, vctx, draft.rng, ctx.crit === true, 'psychic'));
  applyBestialFuryMarkBonus(draft, content, attacker, victim || undefined, vctx, req, groups, ctx.crit === true);
  if (req.extraDamage !== undefined && firstType) {
    addGroup(groups, firstType, rollDamage(req.extraDamage, vctx, draft.rng, ctx.crit === true, firstType, req.action));
  }
  const info = attackInfoOf(req.kind);
  const dmgTypes = groups.filter((g) => g.amount > 0).map((g) => g.type);
  const bonusEvent: EvalEvent | undefined =
    ctx.event || dmgTypes.length ? { ...ctx.event, ...(dmgTypes.length ? { damageTypes: dmgTypes } : {}) } : undefined;
  const mods = collectModifiers(draft, req.attacker, content, {
    ...(target !== undefined ? { roles: { target } } : {}),
    ...(bonusEvent ? { event: bonusEvent } : {}),
  });
  for (const a of mods) {
    if (a.mod.m !== 'damageBonus' || !bonusMatches(a.mod.on, info)) continue;
    // Ярость варвара (D&D 2024): бонус к урону только для рукопашных атак Силой (оружием или безоружных).
    if (a.source.kind === 'status' && a.source.id === 'rage' && ctx.attackAbility !== 'str') continue;
    const type = a.mod.type ?? firstType;
    if (!type) continue;
    if (a.mod.oncePerCast && req.castBonuses) {
      const key = `${a.source.kind}:${a.source.id}`;
      if (req.castBonuses.has(key)) continue;
      req.castBonuses.add(key);
    }
    const f = levelFactor(a);
    const value: ValueExpr =
      attacker && a.source.id === 'huntersMarkCaster' && apexClass(attacker, 'ranger', 'foeSlayer')
        ? { dice: '1d10' }
        : f === 1
          ? a.mod.value
          : { mul: [a.mod.value, f] };
    // For status-sourced damageBonus (e.g. Conjure Minor Elementals), use the status's own slotLevel.
    let bonusSlotLevel = vctx.slotLevel;
    if (a.source.kind === 'status' && a.source.instanceId) {
      const ownerEnt = draft.entities[a.owner];
      const st = ownerEnt?.statuses.find((s) => s.id === a.source.instanceId);
      const stSlot =
        typeof st?.params?.slotLevel === 'number'
          ? st.params.slotLevel
          : st?.concentrationOf
            ? draft.entities[st.concentrationOf]?.concentration?.slotLevel
            : undefined;
      if (stSlot !== undefined) bonusSlotLevel = stSlot;
    }
    const rolledBonus = rollDamage(
      value,
      {
        ...vctx,
        ...(bonusSlotLevel !== undefined ? { slotLevel: bonusSlotLevel } : {}),
        roles: {
          ...vctx.roles,
          self: req.attacker,
          ...(a.source.entity !== undefined ? { source: a.source.entity } : {}),
        },
      },
      draft.rng,
      ctx.crit === true,
      type,
      req.action,
    );
    for (const part of rolledBonus.parts) part.label = a.label;
    addGroup(groups, type, rolledBonus);
  }
  return groups;
}

function critOnHit(state: GameState, content: ContentBundle, a: Creature, t: Creature, event: EvalEvent): boolean {
  const d = creatureDistance(a, t);
  return collectModifiers(state, t.id, content, { roles: { attacker: a.id }, event }).some(
    (x) => x.mod.m === 'critOnHit' && d <= toMeters(x.mod.within) + EPS,
  );
}

/** Ситуативная помеха атаки (дальний бой, дистанция, тяжёлое оружие). */
function situationalDisadvantage(
  state: GameState,
  session: Session,
  a: Creature,
  req: AttackRequest,
  targetDist: number,
): boolean {
  const content = session.content;
  const info = attackInfoOf(req.kind);
  const w = req.weapon.def?.weapon;
  if (info.range === 'ranged') {
    if (weatherAttackPenalty(state, content, a, req.kind, targetDist)) return true;
    const los = lineOfSightFn(state, session.map);
    const sees = (x: Creature) =>
      evaluateCondition(
        { p: 'canSee', who: 'self', target: 'target' },
        { state, content, roles: { self: x.id, target: a.id }, ...(los ? { lineOfSight: los } : {}) },
        'fast',
      ).ok;
    const ignoreClose = collectModifiers(state, a.id, content, {
      ...(req.target !== undefined ? { roles: { target: req.target } } : {}),
      event: { ...(req.action !== undefined ? { action: req.action } : {}), attack: info },
    }).some((m) => m.mod.m === 'tag' && m.mod.tags.includes('ignoreCloseRangeDisadvantage'));
    if (!ignoreClose && hostileAdjacent(state, a, sees, (x) => activeStatusIds(x, content, state).has('incapacitated')))
      return true;
    const normal = w?.rangeNormal;
    if (normal && targetDist > toMeters(normal) + EPS && !featuresOf(a, content).includes('sharpshooter')) return true;
  }
  if (w?.properties.includes('heavy')) {
    const need = w.range === 'ranged' ? 'dex' : 'str';
    if (abilityScore(state, a.id, content, need) < 13) return true;
  }
  return false;
}

/** Атака по существу или объекту. МУТИРУЕТ `draft`; `undefined` — атака невозможна (цель исчезла, атакующий выбыл). */
export function performAttack(
  draft: GameState,
  session: Session,
  req: AttackRequest,
  out: GameEvent[],
): AttackResult | undefined {
  if (session.depth >= MAX_DEPTH) return undefined;
  session.depth += 1;
  try {
    if (req.action !== 'chromaticOrb' || !req.target) return attackOnce(draft, session, req, out);
    // Each bounce is a fresh attack. A target may only be struck once per cast.
    const seen = new Set<EntityId>();
    const caster = draft.entities[req.attacker];
    let target: EntityId | undefined = req.target;
    let first: AttackResult | undefined;
    const los = lineOfSightFn(draft, session.map);
    for (let i = 0; caster && target && i <= (req.slotLevel ?? 1); i++) {
      const center: Creature | undefined = draft.entities[target];
      if (!center) break;
      seen.add(target);
      const result = attackOnce(draft, session, { ...req, target }, out);
      first ??= result;
      if (!result?.bounce) break;
      const distance = (c: Creature): number => creatureDistance(center, c);
      target = Object.values(draft.entities)
        .filter(
          (c): boolean =>
            !seen.has(c.id) &&
            c.life.state === 'alive' &&
            !c.fled &&
            relationOf(caster, c) === 'enemy' &&
            distance(c) <= toMeters({ ft: 30 }) + EPS &&
            (!los || los(center.id, c.id)),
        )
        .sort((a, b) => distance(a) - distance(b) || (a.id < b.id ? -1 : 1))[0]?.id;
    }
    return first;
  } finally {
    session.depth -= 1;
  }
}

function attackOnce(
  draft: GameState,
  session: Session,
  req: AttackRequest,
  out: GameEvent[],
): AttackResult | undefined {
  const content = session.content;
  const a = draft.entities[req.attacker];
  if (a?.life.state !== 'alive') return undefined;
  const t = req.target !== undefined ? draft.entities[req.target] : undefined;
  const panel = req.prop !== undefined ? draft.hazards.find((h) => h.id === req.prop) : undefined;
  const prop = panel ? stonePanel(panel) : req.prop !== undefined ? mapProp(session.map, req.prop) : undefined;
  const breakable = prop ? content.props?.[prop.kind]?.breakable : undefined;
  if (t ? t.life.state === 'dead' : !prop || !breakable || draft.props[prop.id]?.destroyed) return undefined;

  if (
    t &&
    (charmedBy(a, t.id, content, draft) || isBanished(draft, t, content) || majestyStops(draft, session, a, t, out))
  )
    return undefined;
  const info = attackInfoOf(req.kind);
  if (info.range === 'melee') {
    breakMentalPrison(draft, a.id, content, out, session.hooks());
    if (a.life.state !== 'alive') return undefined;
  }
  const targetPos = t ? t.pos : (prop as NonNullable<typeof prop>).pos;
  if (wallBlocks(draft, content, a.pos, targetPos, 'blocksProjectiles', prop?.id)) return undefined;
  const lookAt = facingBetween(a.pos, targetPos);
  if (lookAt !== undefined) {
    a.facing = lookAt;
    checkStealthRevealByObserver(draft, a.id, content, session.map, out);
  }
  const dist = t ? creatureDistance(a, t) : distanceToPoint(a, targetPos);
  const mods: RollMod[] = [];
  if (draft.houseRules.highGroundAdvantage && req.kind === 'rangedWeapon') {
    const dh = heightDelta(a.pos, targetPos);
    if (dh >= HIGH_GROUND_MIN_DELTA - EPS) mods.push({ label: 'rules.roll.highGround', value: 2 });
    else if (dh <= -HIGH_GROUND_MIN_DELTA + EPS) mods.push({ label: 'rules.roll.lowGround', value: -2 });
  }
  const ignoresCover =
    (req.kind === 'rangedWeapon' && featuresOf(a, content).includes('sharpshooter')) ||
    (info.via === 'spell' && featuresOf(a, content).includes('spellSniper'));
  const acBonus = t && !ignoresCover ? coverBonus(coverAgainst(draft, session.map, a.pos, t, [a.id])) : 0;
  const event: EvalEvent = {
    attack: info,
    action: req.action,
    ...(req.slotLevel !== undefined ? { slotLevel: req.slotLevel } : {}),
  };
  const before: WindowContext = { actor: a.id, target: t?.id, action: req.action, event };
  if (t?.features.includes('shadowyDodge')) openWindowIn(draft, session, 'beforeAttack', before, out);
  const precise =
    a.features.includes('preciseHunter') &&
    t?.statuses.some((s) => s.statusId === 'huntersMark' && s.sourceId === a.id && !suppressed(draft, t, s, content));
  const reqActionDef = content.actions[req.action];
  const roll = d20Test(
    draft,
    {
      kind: 'attack',
      who: a.id,
      ...(t ? { against: t.id } : {}),
      attack: {
        kind: req.kind,
        critMin: req.critMin,
        ...(reqActionDef && isNaturalAttackAction(reqActionDef, a, content) ? { natural: true } : {}),
        ...(req.weapon.itemId !== undefined ? { itemId: req.weapon.itemId } : {}),
        ...(req.ability ? { ability: req.ability } : req.action === 'giantBoulder' ? { ability: 'str' as const } : {}),
      },
      target: { kind: 'AC', value: t ? acOf(draft, t.id, content, a.id) + acBonus : (breakable?.ac ?? 10) },
      mods,
      disadvantage:
        !!before.disadvantage ||
        obscured(draft, content, a, targetPos, dist, prop?.id) ||
        situationalDisadvantage(draft, session, a, req, dist),
      advantage: !!precise || (!!t && obscured(draft, content, t, a.pos, dist)),
      event,
    },
    content,
    session,
    out,
  );
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  const ability: Ability = roll.ability ?? req.ability ?? 'str';
  const brutal = req.kind === 'meleeWeapon' && a.statuses.some((s) => s.statusId === 'brutalReady');
  const clearBrutal = () => {
    removeStatuses(draft, a.id, 'brutalReady', content, out);
    removeStatuses(draft, a.id, 'hamstringReady', content, out);
    removeStatuses(draft, a.id, 'staggeringReady', content, out);
    removeStatuses(draft, a.id, 'sunderingReady', content, out);
  };
  if (brutal && ability !== 'str') clearBrutal();
  const wctx: WindowContext = {
    actor: a.id,
    ...(t ? { target: t.id } : {}),
    action: req.action,
    roll,
    acBonus,
    event,
    ...(req.slotLevel !== undefined ? { slotLevel: req.slotLevel } : {}),
  };
  endStatusesOnEvent(
    draft,
    a.id,
    'attackRolled',
    { as: 'actor', roles: { attacker: a.id, ...(t ? { target: t.id } : {}) }, event },
    content,
    out,
  );
  if (t) {
    endStatusesOnEvent(draft, t.id, 'attackRolled', { as: 'target', roles: { attacker: a.id }, event }, content, out);
    const rolled = { ...event, rollMode: roll.mode };
    fireTriggers(
      draft,
      session,
      {
        on: 'attackRolled',
        who: a.id,
        as: 'actor',
        roles: { target: t.id, attacker: a.id, defender: t.id },
        event: rolled,
        attackId: roll.id,
      },
      out,
    );
    fireTriggers(
      draft,
      session,
      {
        on: 'attackRolled',
        who: t.id,
        as: 'target',
        roles: { target: t.id, attacker: a.id, source: a.id },
        event: rolled,
        attackId: roll.id,
      },
      out,
    );
    afterRollWindow(draft, session, wctx, out);
  }

  const hit = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const crit = roll.outcome === 'critSuccess' || (hit && t !== undefined && critOnHit(draft, content, a, t, event));
  const evAfter: EvalEvent = { ...event, rollMode: roll.mode, outcome: crit ? 'crit' : hit ? 'hit' : 'miss' };
  const ctx: EffectContext = {
    roles: { self: a.id, attacker: a.id, ...(t ? { target: t.id, defender: t.id } : {}) },
    event: evAfter,
    crit,
    attackAbility: ability,
    weaponDice: weaponDice(draft, a, content, req.weapon),
    ...(req.weapon.def?.weapon
      ? {
          weaponDamageType:
            hasShillelaghWeapon(a, req.weapon.def.weapon, draft) &&
            a.statuses.some((s) => s.statusId === 'shillelagh' && s.params?.type === 'force')
              ? 'force'
              : req.weapon.def.weapon.damageType,
        }
      : req.kind === 'unarmed'
        ? {
            weaponDamageType: (hasDirectTag(draft, a, content, 'empoweredStrikes')
              ? 'force'
              : 'bludgeoning') as DamageType,
          }
        : {}),
    ...(req.slotLevel !== undefined ? { slotLevel: req.slotLevel } : {}),
  };
  const fx = [...req.onHit, ...(crit ? (req.onCrit ?? []) : [])];
  if (
    a.statuses.some((st) => st.statusId === 'chargerMomentum') &&
    !req.parentAction &&
    info.range === 'melee' &&
    info.via !== 'spell'
  ) {
    if (hit && charged(draft, a, t)) fx.push({ e: 'damage', type: 'weapon', amount: { dice: '1d8' } });
    removeStatuses(draft, a.id, 'chargerMomentum', content, out);
  }
  if (draft.combat?.turn.actorId === a.id) delete draft.combat.turn.chargeFrom;
  const damageFx = fx.filter(isTargetDamage);
  const hitCost = (e: Effect) =>
    e.e === 'resource' && typeof e.delta === 'number' && e.delta < 0 && (!e.who || e.who === 'self');
  const otherFx = fx.filter((e) => !isTargetDamage(e) && !hitCost(e));
  // Pay hit-only costs before damage, even on a killing blow.
  if (hit) {
    if (req.relentless) addUsage(a, 'turn', 'relentless');
    if (req.action === 'stunningStrike') addUsage(a, 'turn', 'action:stunningStrike');
    runEffects(draft, session, fx.filter(hitCost), ctx, out);
  }

  if (!t) {
    if (brutal) clearBrutal();
    if (hit && prop) {
      for (const g of rollPacket(draft, content, req, damageFx, ctx, undefined)) {
        if (damageProp(draft, session, prop.id, g.amount, g.type, a.id, out)) break;
      }
    }
    return { roll, hit, crit, dealt: 0 };
  }

  let dealt = 0;
  let bounce = false;
  if (hit) {
    if (info.range === 'melee') holyRebuke(draft, session, a, t, out);
    // A hit and its optional riders share one death ward, damage reduction and concentration save.
    const riders: DamageGroup[] = [];
    const parentPacket = session.packet;
    session.packet = { applied: false, target: t.id, source: a.id, buffer: riders };
    try {
      openWindowIn(draft, session, 'onHit', { ...wctx, event: evAfter, weaponDamageType: ctx.weaponDamageType }, out);
    } finally {
      session.packet = parentPacket;
    }
    // Доспех Агатиса: фиксируем возвратный урон холодом до списания временных ХП (срабатывает и на ломающий удар).
    const agathysInst =
      info.range === 'melee' && t.hp.temp > 0 && !inNullField(draft, a.pos, a.size)
        ? t.statuses.find((st) => st.statusId === 'armorOfAgathys' && !suppressed(draft, t, st, content))
        : undefined;
    const agathysDamage = agathysInst
      ? 5 * Math.max(1, Number(agathysInst.params?.slotLevel ?? agathysInst.level ?? 1))
      : 0;
    const groups = rollPacket(draft, content, req, damageFx, ctx, t.id);
    const bonus = irresistibleBonus(draft, a, roll, content);
    if (groups[0] && bonus) {
      groups[0].amount += bonus;
      groups[0].parts.push({ dice: '', rolls: [], bonus, type: groups[0].type, label: 'boonOfIrresistibleOffense' });
    }
    // Preserve reaction-before-weapon event order within the shared damage packet.
    groups.unshift(...riders);
    if (req.action === 'chromaticOrb') {
      const rolls = groups[0]?.parts.filter((p) => p.dice.endsWith('d8')).flatMap((p) => p.rolls) ?? [];
      bounce = new Set(rolls).size < rolls.length;
    }
    if (req.kind === 'rangedWeapon' && ownActions(draft, a, content).includes('hailOfThorns'))
      applyStatus(
        draft,
        t.id,
        'thornsOpening',
        { sourceId: a.id, duration: { until: 'endOfTurn', whose: 'self', which: 'current' } },
        content,
        out,
      );
    // Only the once-per-turn Sneak Attack trigger can spend Cunning Strike dice.
    openBanishingSmite(draft, a, t, req.kind, crit, content, out);
    let strikes: string[] = [];
    dealt = dealDamage(
      draft,
      session,
      { source: a.id, target: t.id, groups, crit, event: evAfter, action: req.action },
      out,
      () => {
        fireTriggers(
          draft,
          session,
          {
            on: 'attackHit',
            who: a.id,
            as: 'actor',
            roles: { target: t.id, attacker: a.id, defender: t.id },
            event: evAfter,
            ctx,
            attackId: roll.id,
          },
          out,
        );
        strikes = consumeCunningStrikePacket(draft, a, session.packet?.cunningStrike, content, out);
        fireTriggers(
          draft,
          session,
          {
            on: 'attackHit',
            who: t.id,
            as: 'target',
            roles: { target: t.id, attacker: a.id, source: a.id },
            event: evAfter,
            attackId: roll.id,
          },
          out,
        );
      },
    );
    if (
      req.parentAction === 'opportunityAttack' &&
      featuresOf(a, content).includes('sentinel') &&
      t.life.state === 'alive'
    ) {
      applyStatus(
        draft,
        t.id,
        'sentinelStop',
        {
          sourceId: a.id,
          duration: { until: 'endOfTurn', whose: 'target', which: 'current' },
          roles: { self: a.id, target: t.id },
        },
        content,
        out,
      );
      if (draft.combat?.turn.actorId === t.id) draft.combat.turn.movementLeft = 0;
    }
    if (
      req.kind === 'unarmed' &&
      req.parentAction === 'flurryOfBlows' &&
      featuresOf(a, content).includes('openHandTechnique')
    )
      openHand(draft, session, a, t, out);
    if (
      req.action === 'unarmedStrike' &&
      !req.parentAction &&
      t.life.state === 'alive' &&
      featuresOf(a, content).includes('tavernBrawler') &&
      !usageOf(a, 'turn', 'tavernBrawler') &&
      chooseFeature(
        draft,
        session,
        a,
        out,
        { reaction: 'tavernBrawler', window: 'onHit', trigger: { actor: a.id, target: t.id, action: req.action } },
        ['push'],
      )
    ) {
      addUsage(a, 'turn', 'tavernBrawler');
      runEffects(draft, session, [{ e: 'move', who: 'target', kind: 'push', d: { m: 1.5 }, from: 'self' }], ctx, out);
    }
    if (strikes.length > 0)
      applyCunningStrikeEffects(draft, session, a, t.id, strikes, { ...ctx, point: req.withdrawTo }, out);
    if (agathysDamage > 0 && draft.entities[a.id]?.life.state === 'alive') {
      dealDamage(
        draft,
        session,
        {
          source: t.id,
          target: a.id,
          groups: [
            {
              type: 'cold',
              amount: agathysDamage,
              parts: [{ dice: '', rolls: [], bonus: agathysDamage, type: 'cold' }],
            },
          ],
          crit: false,
          action: 'armorOfAgathys',
        },
        out,
      );
    }
    if (draft.entities[a.id] && draft.entities[t.id] && t.life.state !== 'dead')
      runEffects(draft, session, otherFx, ctx, out);
    applySuperiorHuntersPrey(draft, session, a.id, t.id, req, dealt, ctx, out);
    applyStalkersMassFear(draft, session, a.id, t.id, req, ctx, out);
    applyRangedSuddenStrike(draft, session, a.id, t.id, req, performAttack, out);
    if (draft.entities[t.id]) finishPassage(draft, session, a, t, out);
  } else {
    const potent =
      content.actions[req.action]?.spell?.level === 0 &&
      collectModifiers(draft, a.id, content).find((m) => m.mod.m === 'tag' && m.mod.tags.includes('potentCantrip'));
    if (potent) {
      const groups = halve(rollGroups(draft, content, damageFx, ctx));
      for (const group of groups) for (const part of group.parts) part.label = potent.label;
      if (groups.length)
        dealt = dealDamage(
          draft,
          session,
          { source: a.id, target: t.id, groups, crit: false, event: evAfter, action: req.action },
          out,
        );
    }
    runEffects(draft, session, req.onMiss, ctx, out);
    fireTriggers(
      draft,
      session,
      {
        on: 'attackMissed',
        who: a.id,
        as: 'actor',
        roles: { target: t.id, attacker: a.id },
        event: evAfter,
        attackId: roll.id,
      },
      out,
    );
    fireTriggers(
      draft,
      session,
      {
        on: 'attackMissed',
        who: t.id,
        as: 'target',
        roles: { target: t.id, attacker: a.id, source: a.id },
        event: evAfter,
        attackId: roll.id,
      },
      out,
    );
  }
  if (req.mastery && draft.entities[a.id] && draft.entities[t.id]) {
    applyMastery(
      draft,
      session,
      {
        attacker: a.id,
        target: t.id,
        weapon: req.weapon,
        roll,
        hit,
        dealt,
        ability,
        melee: info.range === 'melee',
        event: { action: req.action },
      },
      (d, attacker, second, weapon) => {
        const { extraDamage: _extra, onCrit: _crit, onMiss: _miss, ...rest } = req;
        performAttack(
          d,
          session,
          { ...rest, parentAction: 'cleave', attacker, target: second, weapon, noAbilityModToDamage: true },
          out,
        );
      },
      out,
    );
  }
  if (brutal) clearBrutal();
  return { roll, hit, crit, dealt, ...(bounce ? { bounce } : {}) };
}

// ─── Атака из эффекта (`attack`: атака по возможности, Multiattack, Riposte) ───

const WEAPON_HIT = (hand: 'main' | 'off'): Effect => ({
  e: 'damage',
  amount: { sum: [{ weaponDamage: hand }, { abilityMod: 'attack' }] },
  type: 'weapon',
});

const UNARMED_HIT: Effect = { e: 'damage', amount: { sum: [1, { abilityMod: 'attack' }] }, type: 'bludgeoning' };

function unarmedHitFor(state: GameState, c: Creature, content: ContentBundle): Effect {
  const monk = hasMartialArts(state, c, content);
  if (monk || featuresOf(c, content).includes('tavernBrawler')) {
    return {
      e: 'damage',
      amount: { sum: [{ dice: monk ? martialArtsDie(c) : '1d4' }, { abilityMod: 'attack' }] },
      type: 'bludgeoning',
    };
  }
  return UNARMED_HIT;
}

/** Атака существа «основным оружием», «второй рукой», безоружным ударом или действием `ActionId`. */
export function attackRequestFor(
  state: GameState,
  c: Creature,
  withSpec: 'main' | 'off' | 'unarmed' | string,
  target: EntityId,
  content: ContentBundle,
): AttackRequest | undefined {
  const unarmed: AttackRequest = {
    attacker: c.id,
    target,
    action: 'unarmedStrike',
    kind: 'unarmed',
    weapon: { hand: 'main' },
    onHit: [unarmedHitFor(state, c, content)],
    mastery: false,
  };
  if (withSpec === 'unarmed') return unarmed;
  if (withSpec === 'main' || withSpec === 'off') {
    const slot = withSpec === 'main' ? 'mainHand' : 'offHand';
    const it = equippedItem(state, c, slot, content);
    if (it?.def.weapon && it.def.weapon.range === 'melee') {
      return {
        attacker: c.id,
        target,
        action: withSpec === 'main' ? 'meleeAttack' : 'offhandAttack',
        kind: 'meleeWeapon',
        weapon: { itemId: it.itemId, def: it.def, slot, hand: withSpec },
        onHit: [WEAPON_HIT(withSpec)],
        mastery: true,
        ...(withSpec === 'off' ? { noAbilityModToDamage: true } : {}),
      };
    }
    if (withSpec === 'off') return undefined;
    // естественное оружие монстра: рукопашное действие-атака без `weaponDamage`
    for (const id of ownActions(state, c, content)) {
      const def = content.actions[id];
      if (def?.resolution.kind !== 'attack' || def.resolution.attack !== 'meleeWeapon') continue;
      if (effectsUseWeaponDamage(def.outcomes.onHit)) continue;
      return fromAction(state, c, def, target, content);
    }
    return unarmed;
  }
  const def = content.actions[withSpec];
  return def ? fromAction(state, c, def, target, content) : undefined;
}

/** Запрос атаки по записи действия (разрешение `attack`). */
export function fromAction(
  state: GameState,
  c: Creature,
  def: ActionDef,
  target: EntityId,
  content: ContentBundle,
  itemId?: string,
): AttackRequest | undefined {
  if (def.resolution.kind !== 'attack') return undefined;
  const weapon = weaponFor(state, c, def, content, itemId);
  const rawOnHit = def.outcomes.onHit ?? [];
  const natural = isNaturalAttackAction(def, c, content);
  const abilities: Ability[] =
    def.id === 'direBite' ||
    (c.statuses.some((s) => s.statusId === 'wildShape') && featuresOf(c, content).includes('circleForms'))
      ? ['str', 'dex', 'wis']
      : ['str', 'dex'];
  const best = () =>
    abilities.reduce((a, b) =>
      abilityScore(state, c.id, content, a) >= abilityScore(state, c.id, content, b) ? a : b,
    );
  const onHit =
    def.resolution.attack === 'unarmed'
      ? rawOnHit.map((e) =>
          e.e === 'damage' &&
          e.type === 'bludgeoning' &&
          typeof e.amount === 'object' &&
          'sum' in e.amount &&
          e.amount.sum[0] === 1
            ? unarmedHitFor(state, c, content)
            : e,
        )
      : rawOnHit;
  return {
    attacker: c.id,
    target,
    action: def.id,
    ...(natural ? { ability: best() } : {}),
    ...(def.id === 'trueStrike' ? { ability: spellcastingAbility(c, content) } : {}),
    ...(c.summon?.slotLevel !== undefined ? { slotLevel: c.summon.slotLevel } : {}),
    kind: def.resolution.attack,
    critMin: def.resolution.critMin,
    critDiceMultiplier: def.resolution.critDiceMultiplier,
    weapon,
    relentless: def.relentless === 'hit',
    onHit,
    ...(def.outcomes.onCrit ? { onCrit: def.outcomes.onCrit } : {}),
    ...(def.outcomes.onMiss ? { onMiss: def.outcomes.onMiss } : {}),
    mastery: weapon.def?.weapon !== undefined && (!def.spell || def.id === 'trueStrike'),
  };
}

/** Цель `chooseWithin`: ближайший к атакующему враг в `within` от текущей цели (кроме неё) и в досягаемости. */
export function chooseWithin(
  state: GameState,
  c: Creature,
  around: EntityId | undefined,
  within: number,
  content: ContentBundle,
): EntityId | undefined {
  if (isBanished(state, c, content) || isEnclosedSphere(state, c, content)) return undefined;
  const center = around !== undefined ? state.entities[around] : undefined;
  const reach = reachOf(state, c, content);
  return Object.values(state.entities)
    .filter(
      (x) =>
        x.id !== c.id &&
        x.id !== around &&
        x.life.state !== 'dead' &&
        !isBanished(state, x, content) &&
        !isEnclosedSphere(state, x, content) &&
        relationOf(c, x) === 'enemy' &&
        (!center || creatureDistance(x, center) <= within + EPS) &&
        creatureDistance(c, x) <= reach + EPS,
    )
    .sort((x, y) => creatureDistance(c, x) - creatureDistance(c, y) || (x.id < y.id ? -1 : 1))[0]?.id;
}
