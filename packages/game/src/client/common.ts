/**
 * Общие вычисления для ViewModels и превью ввода: имена, опыт, кости урона, шансы.
 * Чистые функции от состояния и контента (RNG не трогают).
 */
import type {
  Ability,
  ActionDef,
  CompiledMap,
  ContentBundle,
  Creature,
  DamageType,
  Effect,
  EntityId,
  GameState,
  LocKeyOrText,
  ValueExpr,
} from '@luprodo/rules';
import {
  abilityMod,
  attackInfoOf,
  availableSpellLevels,
  averageDice,
  collectModifiers,
  diceDistribution,
  type EvalEvent,
  evaluateCondition,
  evaluateValue,
  featuresOf,
  hasDice,
  hasMartialArts,
  hasShillelaghWeapon,
  isMonkWeapon,
  levelFactor,
  martialArtsDie,
  parseDice,
  queries,
  resourceDieEntry,
  shillelaghDie,
  spellcastingAbility,
  spellSlotCost,
  tableEntry,
  toMeters,
  usageOf,
  usesChosenSlot,
  variantAction,
  weaponFor,
  XP_FOR_LEVEL,
} from '@luprodo/rules';
import { MAX_PLAYABLE_LEVEL } from '../creator/catalog';
import { type Adapter, actionReasons, attackOf } from '../rulesAdapter';
import type { ActionChoice, HotbarVariantVM, UiText } from '../types';

/** Включает базовый круг, если ячейки ещё есть, даже у заклинаний без усиления. */
export function upcastLevels(c: Creature, base: ActionDef, variant?: string): number[] | undefined {
  // Inspect the selected payment before automatic discounts (Mastery still allows paid upcasts).
  const def = variantAction(base, variant);
  if (def.id === 'arcaneEye' && c.features.includes('visionsOfDistantRealms')) return;
  if (c.mysticArcanum && Object.values(c.mysticArcanum).includes(def.id)) return;
  if (def.apex === 'natureMagician')
    return [2, 4, 6, 8].filter(
      (level) => (c.resources.wildShape?.current ?? 0) >= level / 2 && c.resources.spellSlot?.byLevelMax?.[level - 1],
    );
  const min = def.spell?.level;
  if (!min || !usesChosenSlot(def)) return;
  return availableSpellLevels(c, def);
}

export function slotOptions(c: Creature, def: ActionDef, levels: number[]) {
  return levels.map((level) => ({
    level,
    cost: def.apex === 'natureMagician' ? level / 2 : spellSlotCost(c, def, level),
  }));
}

function scaleDiceStr(expr: string, mult: number): string {
  const m = /^(\d*)d(\d+)([+-]\d+)?$/i.exec(expr.trim());
  if (!m) return expr;
  const count = (m[1] ? Number(m[1]) : 1) * mult;
  const bonus = m[3] ? Number(m[3]) * mult : 0;
  return `${count}d${m[2]}${bonus > 0 ? `+${bonus}` : bonus < 0 ? `${bonus}` : ''}`;
}

/** Краткая подсказка эффекта апкаста на `slotLevel` (`+1d6`, `+1 цель`). */
export function upcastDeltaText(def: ActionDef, slotLevel: number, content?: ContentBundle): UiText | undefined {
  const base = def.spell?.level;
  if (!base || slotLevel <= base) return undefined;
  const extra = slotLevel - base;
  const per = def.spell?.upcast?.perSlotAbove;
  if (typeof per?.damageDice === 'string') return { text: `+${scaleDiceStr(per.damageDice, extra)}` };
  if (per?.targets !== undefined) return { key: 'ui.upcast.targets', params: { n: Number(per.targets) * extra } };
  const radius = Number(per?.radius ?? (def.id === 'fogCloud' ? 20 : def.id === 'confusion' ? 5 : 0));
  if (radius > 0) return { key: 'ui.upcast.radius', params: { n: toMeters({ ft: radius * extra }) } };
  if (def.id === 'aid') return { key: 'ui.upcast.aid', params: { n: 5 * extra } };
  if (def.id === 'falseLife' || def.id === 'armorOfAgathys')
    return { key: 'ui.upcast.tempHp', params: { n: 5 * extra } };
  if (def.id === 'huntersMark' || def.id === 'hex')
    return {
      key: 'ui.upcast.durationHours',
      params: { n: slotLevel >= 5 ? 24 : slotLevel >= 3 ? 8 : def.id === 'hex' ? 4 : 1 },
    };
  if (['scatter', 'powerWordStun', 'spikeGrowth'].includes(def.id)) return { key: 'ui.upcast.unchanged' };
  if (def.id === 'iceKnife' || def.id === 'hungerOfHadar') return { key: 'ui.upcast.cold', params: { n: extra } };
  if (def.id === 'globeOfInvulnerability') return { key: 'ui.upcast.globe', params: { n: slotLevel - 1 } };
  const summon = def.outcomes.once?.find((effect) => effect.e === 'summon');
  const scaling = summon && content?.creatures[summon.creature]?.summonScaling;
  if (scaling) {
    const levels = Math.max(0, slotLevel - scaling.baseSlotLevel);
    return {
      key: scaling.multiattackHalfSlotLevel ? 'ui.upcast.multiattack' : 'ui.upcast.summon',
      params: {
        hp: levels * (scaling.hpPerSlotAbove ?? 0),
        ac: levels * (scaling.acPerSlotAbove ?? 0),
        attacks: Math.floor(slotLevel / 2),
      },
    };
  }
  return undefined;
}

export function upcastHintsFor(def: ActionDef, levels: number[] | undefined, content: ContentBundle) {
  const hints: Record<number, UiText> = {};
  for (const level of levels ?? []) {
    const hint = upcastDeltaText(def, level, content);
    if (hint) hints[level] = hint;
  }
  return Object.keys(hints).length ? hints : undefined;
}

/** Экипированное оружие для оружейного действия (`meleeAttack`, `rangedAttack`, `throw`, `offhandAttack`). */
export function weaponDisplayForAction(
  s: GameState,
  content: ContentBundle,
  c: Creature,
  def: ActionDef,
  itemId?: string,
): { name: UiText; itemId?: string; thrown: boolean } | undefined {
  const w = weaponFor(s, c, def, content, itemId);
  if (!w.def) return undefined;
  return {
    name: { key: w.def.name },
    ...(w.itemId ? { itemId: w.itemId } : {}),
    thrown:
      def.id === 'throw' ||
      Boolean(
        w.def.weapon?.properties.includes('thrown') &&
          def.resolution.kind === 'attack' &&
          def.resolution.attack === 'rangedWeapon',
      ),
  };
}

/** Требует ли действие подтверждения «на себя» / эманацией от себя (без выбора отдельной цели на земле). */
export function isSelfConfirmAction(def: ActionDef): boolean {
  const t = def.targeting;
  return t.type === 'self' || (t.type === 'area' && t.origin === 'self' && t.shape === 'emanation');
}

// Distinguish structural restrictions from temporary shortages. A depleted
// slot is still owned, but an absent resource pool is not.
function unlockedVariants(s: GameState, c: Creature, def: ActionDef, content: ContentBundle) {
  return def.variants?.filter(({ id, patch }) => {
    if (id === 'mistyWanderer') return c.features.includes('mistyWanderer');
    if (def.id === 'layOnHands' && id === 'all')
      return ![0, 1, 5, 10, 15, 20, 25].includes(c.resources.layOnHands?.current ?? 0);
    if (id === 'daily' || id === 'repeat') {
      if (def.variants?.some((v) => v.id === 'daily') && def.variants.some((v) => v.id === 'repeat'))
        return Boolean(c.resources[String(def.id)]?.current) === (id === 'daily');
    }
    const slots = c.resources.spellSlot?.byLevelMax ?? c.resources.spellSlot?.byLevel;
    for (const cost of patch.costs ?? []) {
      if (cost.res !== 'spellSlot') {
        if (!c.resources[cost.res]?.max) return false;
      } else if (typeof cost.level === 'number') {
        if (!slots?.[cost.level - 1]) return false;
      } else if (
        !slots?.slice((patch.spell?.level ?? def.spell?.level ?? 1) - 1).some(Boolean) &&
        !upcastLevels(c, def, id)?.length
      )
        return false;
    }
    const resolution = patch.resolution ?? def.resolution;
    if (
      resolution.kind === 'attack' &&
      def.tags.includes('weapon') &&
      (resolution.attack === 'meleeWeapon' || resolution.attack === 'rangedWeapon') &&
      !weaponFor(s, c, variantAction(def, id), content).def
    )
      return false;
    if (def.id === 'createSlot') {
      const created = patch.outcomes?.always?.[0];
      if (created?.e === 'resource' && typeof created.level === 'number' && !slots?.[created.level - 1]) return false;
    }
    if (!patch.requires) return true;
    const { reasons } = evaluateCondition(patch.requires, { state: s, content, roles: { self: c.id } }, 'explain');
    return !reasons.some(
      (r) =>
        r.who === 'self' &&
        (r.code === 'missingFeature' ||
          r.code === 'missingTag' ||
          r.code === 'notWielding' ||
          r.code === 'wrongWeapon' ||
          r.code === 'inCombat' ||
          r.code === 'notInCombat'),
    );
  });
}

/** Вариант действия по умолчанию при первом клике (для `help`/`helpRevive` — `undefined`, чтобы ядро автоопределяло союзника/врага). */
export function defaultVariantFor(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  map?: CompiledMap,
): string | undefined {
  if (!def.variants?.length) return undefined;
  if (def.id === 'help' || def.id === 'helpRevive') return undefined;
  if (def.id === 'layOnHands') {
    const cur = c.resources.layOnHands?.current ?? 0;
    return cur > 0 && cur < 5 ? 'hp1' : undefined;
  }
  if (def.id === 'escapeGrapple') {
    const dex = queries.checkBonus(s, c.id, content, 'dex', 'acrobatics');
    const str = queries.checkBonus(s, c.id, content, 'str', 'athletics');
    return dex > str ? 'acrobatics' : 'athletics';
  }
  const variants = unlockedVariants(s, c, def, content) ?? [];
  if (def.id === 'wildShape') return variants.at(-1)?.id;
  if (variants.length < 2) return variants[0]?.id;
  const innate = variants.find((v) => v.id === 'innate');
  if (innate && c.resources[`innate_${def.id}`]?.current) return innate.id;
  for (const { id } of variants) {
    const slotLevel = upcastLevels(c, def, id)?.[0];
    if (!actionReasons(s, c.id, def.id, content, { variant: id, slotLevel }, map).length) return id;
  }
  return variants[0]?.id;
}

/** Список доступных вариантов действия для хотбара и панели таргетинга. */
export function variantsForAction(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  adapter: Adapter,
  baseChoice: ActionChoice,
  map?: CompiledMap,
): HotbarVariantVM[] | undefined {
  const variants = unlockedVariants(s, c, def, content);
  if (!variants || variants.length < 2) return undefined;
  if (def.id === 'layOnHands') {
    const poolMax = c.resources.layOnHands?.max ?? 25;
    const raw: { id: string; hp: number; variant?: string; name: UiText }[] = [
      { id: 'hp5', hp: 5, name: { key: 'ui.variant.hp5' } },
      ...variants.map((v) => ({
        id: v.id,
        hp: v.id === 'all' ? (c.resources.layOnHands?.current ?? 0) : Number(v.id.replace(/^hp/, '')) || 5,
        variant: v.id,
        name: { key: v.name },
      })),
    ]
      .filter((x) => x.hp <= Math.max(5, poolMax))
      .sort((a, b) => a.hp - b.hp);
    return raw.map((x) => {
      const choice: ActionChoice = {
        action: baseChoice.action,
        ...(baseChoice.slotLevel ? { slotLevel: baseChoice.slotLevel } : {}),
        ...(baseChoice.itemId ? { itemId: baseChoice.itemId } : {}),
        ...(x.variant ? { variant: x.variant } : {}),
      };
      const reasons = adapter.actionReasons(s, c.id, def.id, content, choice, map);
      return { id: x.id, name: x.name, choice, enabled: reasons.length === 0, reasons };
    });
  }
  const ordered =
    def.id === 'help' || def.id === 'helpRevive'
      ? [...variants].sort((a, b) => {
          const rank = (id: string) => (id === 'assist' ? 0 : id === 'distract' ? 1 : id === 'revive' ? 2 : 3);
          return rank(a.id) - rank(b.id);
        })
      : variants;
  return ordered.map((v) => {
    const levels = upcastLevels(c, def, v.id);
    const slotLevel =
      baseChoice.slotLevel && levels?.includes(baseChoice.slotLevel) ? baseChoice.slotLevel : levels?.[0];
    const choice: ActionChoice = {
      action: baseChoice.action,
      ...(slotLevel ? { slotLevel } : {}),
      ...(baseChoice.itemId ? { itemId: baseChoice.itemId } : {}),
      variant: v.id,
    };
    const reasons = adapter.actionReasons(s, c.id, def.id, content, choice, map);
    return { id: v.id, name: { key: v.name }, choice, enabled: reasons.length === 0, reasons };
  });
}

type DicePart = string | DiceSummary;

/** Only nonlinear terms need a distribution: E[max(1, X)] is not max(1, E[X]). */
function nonlinearDice(expr: ValueExpr, leaf: (e: ValueExpr) => number | string): DiceSummary | number {
  type Rolls = { text: string; dist: Map<number, number> };
  const constant = (n: number): Rolls => ({ text: String(n), dist: new Map([[n, 1]]) });
  function combine(a: Rolls, b: Rolls, op: (x: number, y: number) => number, text: string): Rolls {
    const dist = new Map<number, number>();
    for (const [x, px] of a.dist) {
      for (const [y, py] of b.dist) {
        const value = op(x, y);
        dist.set(value, (dist.get(value) ?? 0) + px * py);
      }
    }
    return { text, dist };
  }
  function rolls(e: ValueExpr): Rolls {
    if (typeof e === 'number') return constant(e);
    if ('mul' in e || 'half' in e) {
      const a = rolls('mul' in e ? e.mul[0] : e.half);
      return 'mul' in e
        ? combine(a, constant(e.mul[1]), (x, y) => x * y, `(${a.text})×${e.mul[1]}`)
        : combine(a, constant(2), (x, y) => Math.floor(x / y), `⌊(${a.text})/2⌋`);
    }
    if ('sum' in e) {
      const terms = e.sum.map(rolls);
      return terms.length
        ? terms.reduce((a, b) => combine(a, b, (x, y) => x + y, `${a.text}+${b.text}`.replace(/\+-/g, '-')))
        : constant(0);
    }
    if ('min' in e || 'max' in e) {
      const terms = ('min' in e ? e.min : e.max).map(rolls);
      const op = 'min' in e ? Math.min : Math.max;
      return terms.reduce((a, b) => combine(a, b, op, `${'min' in e ? 'min' : 'max'}(${a.text}, ${b.text})`));
    }
    const value = leaf(e);
    return typeof value === 'number' ? constant(value) : { text: value, dist: diceDistribution(value) };
  }
  const { text, dist } = rolls(expr);
  let min = Infinity;
  let max = -Infinity;
  let avg = 0;
  for (const [value, p] of dist) {
    min = Math.min(min, value);
    max = Math.max(max, value);
    avg += value * p;
  }
  return min === max ? min : { dice: text, min, max, avg };
}

function splitDice(
  state: GameState,
  content: ContentBundle,
  expr: ValueExpr,
  v: {
    actor: string;
    target?: string;
    weaponDice?: string;
    attackAbility?: Ability;
    slotLevel?: number;
    noPositiveAbilityMod?: boolean;
  },
) {
  const ctx = {
    state,
    content,
    roles: { self: v.actor, target: v.target },
    attackAbility: v.attackAbility,
    slotLevel: v.slotLevel,
  };
  const result = { dice: [] as DicePart[], flat: 0 };
  function leaf(e: ValueExpr) {
    if (typeof e === 'number') return e;
    let value: number | string;
    if ('weaponDamage' in e) value = v.weaponDice ?? 1;
    else if ('dice' in e) value = e.dice;
    else if ('resourceDie' in e) value = resourceDieEntry(e.resourceDie, ctx);
    else if ('table' in e) value = tableEntry(e, ctx);
    else if ('abilityMod' in e && v.noPositiveAbilityMod) value = Math.min(0, evaluateValue(e, ctx));
    else value = evaluateValue(e, ctx);
    return typeof value === 'string' && value.startsWith('d') ? `1${value}` : value;
  }
  function walk(e: ValueExpr) {
    if (typeof e !== 'number' && 'sum' in e) return e.sum.forEach(walk);
    const value =
      typeof e !== 'number' && ('min' in e || 'max' in e || 'mul' in e || 'half' in e)
        ? nonlinearDice(e, leaf)
        : leaf(e);
    if (typeof value === 'number') result.flat += value;
    else result.dice.push(value);
  }
  walk(expr);
  return result;
}

export const toUi = (t: LocKeyOrText): UiText => (typeof t === 'string' ? { key: t } : { text: t.text });

/** Имя существа; ушедшее со сцены — его id (журнал боя ссылается и на них). */
export function nameOf(s: GameState, id: EntityId): UiText {
  const c = s.entities[id];
  return c ? toUi(c.name) : { text: id };
}

export const levelOf = (c: Creature): number => c.classes.reduce((a, x) => a + x.level, 0);

/** Опыт отряда хранится в `state.xp` и считается у каждого персонажа (этап 0: все на одном уровне). */
export function nextLevelAt(level: number): number {
  return XP_FOR_LEVEL[Math.min(level + 1, XP_FOR_LEVEL.length - 1)] ?? 0;
}

/** Уровень, доступный по опыту (повышение ждёт игрока). */
export function levelUpTo(s: GameState, c: Creature): number | undefined {
  const level = levelOf(c);
  if (level === 0 || level >= MAX_PLAYABLE_LEVEL) return undefined;
  return s.xp >= nextLevelAt(level) ? level + 1 : undefined;
}

export const actionName = (content: ContentBundle, id: string): UiText => ({
  key: content.actions[id]?.name ?? `content.unknown.action.${id}.name`,
});

export function propName(map: CompiledMap, propId: string, content: ContentBundle): UiText {
  const prop = map.def.props.find((p) => p.id === propId);
  if (!prop) return { text: propId };
  return { key: content.props?.[prop.kind]?.name ?? `${map.def.name.split('.map.')[0]}.prop.${prop.kind}.name` };
}

/** Предмет-ключ: локализованное имя по экземпляру. */
export function itemName(s: GameState, content: ContentBundle, itemId: string): UiText {
  const def = content.items[s.items[itemId]?.defId ?? ''];
  return def ? { key: def.name } : { text: itemId };
}

// ─── Кости ───────────────────────────────────────────────────────────────────

export interface DiceSummary {
  dice: string;
  min: number;
  max: number;
  avg: number;
}

/** Сводка выражения костей: «1d8+3», минимум, максимум, среднее. */
export function summarizeDice(dice: DicePart[], flat: number): DiceSummary {
  return sumParts(dice, flat).summary;
}

function sumParts(dice: DicePart[], flat: number) {
  const parts: string[] = [];
  let min = flat;
  let max = flat;
  let avg = flat;
  let critDiceAvg = 0;
  for (const part of dice) {
    if (typeof part !== 'string') {
      parts.push(part.dice);
      min += part.min;
      max += part.max;
      avg += part.avg;
      continue;
    }
    if (!part) continue;
    parts.push(part);
    // As in rollDamage, only unwrapped dice are doubled on a critical hit.
    for (const term of parseDice(part)) {
      min += (term.count >= 0 ? term.count : term.count * term.sides) + term.bonus;
      max += (term.count >= 0 ? term.count * term.sides : term.count) + term.bonus;
      const mean = (term.count * (term.sides + 1)) / 2;
      critDiceAvg += mean;
      avg += mean + term.bonus;
    }
  }
  if (flat !== 0 || !parts.length) parts.push(String(flat));
  const text = parts.join('+').replace(/\+-/g, '-');
  return { summary: { dice: text, min: Math.max(0, min), max: Math.max(0, max), avg }, critDiceAvg };
}

/** Первый эффект урона действия (атака — `onHit`, спасбросок — `onSaveFail`, иначе `always`). */
export function damageEffectOf(def: ActionDef): Extract<Effect, { e: 'damage' }> | undefined {
  return damageEffectsOf(def)[0];
}

function isTargetDamageEffect(e: Effect): e is Extract<Effect, { e: 'damage' }> {
  return e.e === 'damage' && (e.to === undefined || e.to === 'target' || e.to === 'defender');
}

function damageEffectsOf(def: ActionDef): Extract<Effect, { e: 'damage' }>[] {
  const onHit = (def.outcomes.onHit ?? []).filter(isTargetDamageEffect);
  if (onHit.length > 0) return onHit;
  const onFail = (def.outcomes.onSaveFail ?? []).filter(isTargetDamageEffect);
  if (onFail.length > 0) return onFail;
  return (def.outcomes.always ?? []).filter(isTargetDamageEffect);
}

function damageBonusMatches(
  on: { attack?: 'melee' | 'ranged' | 'weapon' | 'spell' },
  info: NonNullable<EvalEvent['attack']>,
): boolean {
  if (on.attack === undefined) return true;
  if (on.attack === 'melee' || on.attack === 'ranged') return info.range === on.attack;
  return info.via === on.attack;
}

function previewAttackRollMode(
  s: GameState,
  actorId: EntityId,
  targetId: EntityId,
  content: ContentBundle,
  event: EvalEvent,
): 'normal' | 'advantage' | 'disadvantage' {
  let adv = false;
  let dis = false;
  const info = event.attack;
  const matchesAttack = (on: { roll: string; side?: string; attack?: string }, side: 'by' | 'against') => {
    if (on.roll !== 'attack' || on.side !== side) return false;
    if (!on.attack || !info) return true;
    return on.attack === 'melee' || on.attack === 'ranged' ? info.range === on.attack : info.via === on.attack;
  };
  for (const { mod } of collectModifiers(s, actorId, content, { roles: { target: targetId }, event })) {
    if (mod.m === 'rollMode' && matchesAttack(mod.on, 'by')) {
      if (mod.mode === 'advantage') adv = true;
      else dis = true;
    }
  }
  for (const { mod } of collectModifiers(s, targetId, content, { roles: { attacker: actorId }, event })) {
    if (mod.m === 'rollMode' && matchesAttack(mod.on, 'against')) {
      if (mod.mode === 'advantage') adv = true;
      else dis = true;
    }
  }
  return adv === dis ? 'normal' : adv ? 'advantage' : 'disadvantage';
}

export function healEffectOf(def: ActionDef): Extract<Effect, { e: 'heal' }> | undefined {
  return (def.outcomes.always ?? []).find((e): e is Extract<Effect, { e: 'heal' }> => e.e === 'heal');
}

/** Компоненты урона действия, сгруппированные по типу (для многокомпонентных заклинаний вроде Града). */
export function damageComponentsOf(
  s: GameState,
  content: ContentBundle,
  actorId: EntityId,
  def: ActionDef,
  targetId?: EntityId,
  slotLevel?: number,
  itemId?: string,
): (DiceSummary & { type: DamageType; critDiceAvg: number })[] | undefined {
  const a = s.entities[actorId];
  if (!a) return;
  const attack = attackOf(s, a, def, content, targetId, itemId);
  const effectiveSlotLevel = slotLevel ?? attack?.slotLevel ?? a.summon?.slotLevel;
  const target = targetId ? s.entities[targetId] : undefined;

  let effects: Extract<Effect, { e: 'damage' }>[];
  if (def.id === 'tollTheDead') {
    const sides = target && target.hp.current < target.hp.max ? 12 : 8;
    const count = 1 + (def.spell?.cantripScaling?.at.filter((n) => levelOf(a) >= n).length ?? 0);
    effects = [{ e: 'damage', type: 'necrotic', amount: { dice: `${count}d${sides}` } }];
  } else {
    const hitEffects = (attack?.onHit ?? []).filter(isTargetDamageEffect);
    effects = hitEffects.length > 0 ? hitEffects : damageEffectsOf(def);
  }
  const first = effects[0];
  if (!first) return;

  const w = attack?.weapon.def?.weapon;
  const ma = hasMartialArts(s, a, content);
  const rawWeaponDice =
    w && attack?.weapon.hand === 'main' && !a.equipment.offHand && w.versatile ? w.versatile : w?.damage;
  const maDie = ma ? martialArtsDie(a) : undefined;
  const sDie = hasShillelaghWeapon(a, w, s) ? shillelaghDie(a) : undefined;
  let weaponDice = rawWeaponDice;
  if (weaponDice && sDie && averageDice(sDie) > averageDice(weaponDice)) weaponDice = sDie;
  if (weaponDice && maDie && isMonkWeapon(w) && averageDice(maDie) > averageDice(weaponDice)) weaponDice = maDie;
  const shillelaghForce =
    sDie !== undefined && a.statuses.some((st) => st.statusId === 'shillelagh' && st.params?.type === 'force');
  const resolveType = (rawType: DamageType | 'weapon'): DamageType =>
    rawType === 'weapon' ? (shillelaghForce ? 'force' : (w?.damageType ?? 'bludgeoning')) : rawType;
  const primaryType = resolveType(first.type);
  const dexBeatsStr = a.abilities.dex > a.abilities.str;
  const usesDex =
    w?.range === 'ranged' ||
    ((w?.properties.includes('finesse') || (ma && (attack?.kind === 'unarmed' || isMonkWeapon(w)))) && dexBeatsStr);
  const shillelaghAbility = sDie !== undefined ? (spellcastingAbility(a, content) ?? 'wis') : undefined;
  const attackAbility: Ability = attack?.ability ?? shillelaghAbility ?? (usesDex ? 'dex' : 'str');
  const splitOpts = {
    actor: actorId,
    ...(targetId ? { target: targetId } : {}),
    ...(weaponDice ? { weaponDice } : {}),
    attackAbility,
    ...(effectiveSlotLevel !== undefined ? { slotLevel: effectiveSlotLevel } : {}),
    ...(attack?.noAbilityModToDamage ? { noPositiveAbilityMod: true } : {}),
  };

  const buckets = new Map<DamageType, { dice: DicePart[]; flat: number }>();
  const addExpr = (expr: ValueExpr, type: DamageType = primaryType) => {
    const part = splitDice(s, content, expr, splitOpts);
    const bucket = buckets.get(type) ?? { dice: [], flat: 0 };
    bucket.dice.push(...part.dice);
    bucket.flat += part.flat;
    buckets.set(type, bucket);
  };

  for (const eff of effects) addExpr(eff.amount, resolveType(eff.type));

  if (attack) {
    const info = attackInfoOf(attack.kind);
    const event: EvalEvent = {
      attack: info,
      action: def.id,
      ...(effectiveSlotLevel !== undefined ? { slotLevel: effectiveSlotLevel } : {}),
    };
    const mods = collectModifiers(s, actorId, content, {
      ...(targetId ? { roles: { target: targetId } } : {}),
      event,
    });
    for (const m of mods) {
      if (m.mod.m !== 'damageBonus' || !damageBonusMatches(m.mod.on, info)) continue;
      if (m.source.kind === 'status' && m.source.id === 'rage' && attackAbility !== 'str') continue;
      const modType = m.mod.type ? resolveType(m.mod.type) : primaryType;
      const f = levelFactor(m);
      if (Number.isInteger(f) && f >= 1) {
        for (let i = 0; i < f; i++) addExpr(m.mod.value, modType);
      } else if (f !== 0) {
        addExpr({ mul: [m.mod.value, f] }, modType);
      }
    }
    if (targetId && target) {
      const feats = featuresOf(a, content);
      if (
        w &&
        target.hp.current < target.hp.max &&
        feats.includes('colossusSlayer') &&
        !usageOf(a, 'turn', 'colossusSlayer')
      ) {
        addExpr({ dice: '1d8' }, primaryType);
      }
      if (info.via === 'weapon' && feats.includes('sneakAttack') && usageOf(a, 'turn', 'feature:sneakAttack#0') < 1) {
        const rollMode = previewAttackRollMode(s, actorId, targetId, content, event);
        const eligible = evaluateCondition(
          { ref: 'sneakAttackEligible' },
          { state: s, content, roles: { self: actorId, target: targetId }, event: { ...event, rollMode } },
          'fast',
        ).ok;
        if (eligible) {
          addExpr({ table: 'sneakAttackDice', by: { classLevel: 'rogue' } }, primaryType);
        }
      }
    }
  } else if (def.spell) {
    const event: EvalEvent = {
      action: def.id,
      ...(effectiveSlotLevel !== undefined ? { slotLevel: effectiveSlotLevel } : {}),
    };
    const mods = collectModifiers(s, actorId, content, {
      ...(targetId ? { roles: { target: targetId } } : {}),
      event,
    });
    for (const m of mods) {
      if (m.mod.m !== 'damageBonus' || m.mod.on.attack !== 'spell') continue;
      const modType = m.mod.type ? resolveType(m.mod.type) : primaryType;
      const f = levelFactor(m);
      if (Number.isInteger(f) && f >= 1) {
        for (let i = 0; i < f; i++) addExpr(m.mod.value, modType);
      } else if (f !== 0) {
        addExpr({ mul: [m.mod.value, f] }, modType);
      }
    }
  }

  return [...buckets.entries()].map(([type, bucket]) => {
    const { summary, critDiceAvg } = sumParts(bucket.dice, bucket.flat);
    return { ...summary, type, critDiceAvg };
  });
}

/** Урон действия этого существа: кости, тип (оружие — по надетому оружию), плюс активные бонусы урона. */
export function damageOf(
  s: GameState,
  content: ContentBundle,
  actorId: EntityId,
  def: ActionDef,
  targetId?: EntityId,
  slotLevel?: number,
  itemId?: string,
): (DiceSummary & { type: DamageType }) | undefined {
  const parts = damageComponentsOf(s, content, actorId, def, targetId, slotLevel, itemId);
  const first = parts?.[0];
  if (!parts || !first) return;
  if (parts.length === 1) {
    const { critDiceAvg: _, ...damage } = first;
    return damage;
  }
  return { ...summarizeDice(parts, 0), type: first.type };
}

/** Лечение действия (Disciple of Life: +2 + круг ячейки к заклинаниям лечения). */
export function healOf(
  s: GameState,
  content: ContentBundle,
  actorId: EntityId,
  def: ActionDef,
  slotLevel?: number,
): DiceSummary | undefined {
  const a = s.entities[actorId];
  const eff = healEffectOf(def);
  if (!a || !eff) return undefined;
  const split = splitDice(s, content, eff.amount, { actor: actorId, ...(slotLevel ? { slotLevel } : {}) });
  if (def.spell && a.features.includes('discipleOfLife')) split.flat += 2 + (slotLevel ?? def.spell.level);
  return summarizeDice(split.dice, split.flat);
}

// ─── Шансы ───────────────────────────────────────────────────────────────────

/** Режим броска спасброска/проверки по модификаторам существа (условия `when` не учитываются — превью). */
export function rollModeFor(
  s: GameState,
  who: EntityId,
  content: ContentBundle,
  roll: 'save' | 'check',
  ability: Ability,
): 'normal' | 'advantage' | 'disadvantage' {
  let adv = false;
  let dis = false;
  for (const { mod } of collectModifiers(s, who, content)) {
    if (mod.m !== 'rollMode' || mod.on.roll !== roll) continue;
    const ab = 'ability' in mod.on ? mod.on.ability : undefined;
    if (ab !== undefined && ab !== 'all' && ab !== ability) continue;
    if (mod.mode === 'advantage') adv = true;
    else dis = true;
  }
  return adv === dis ? 'normal' : adv ? 'advantage' : 'disadvantage';
}

/** Средний бонус костей (Bless 1d4 → 2,5) к броску данного вида. */
export function diceBonusAvg(
  s: GameState,
  who: EntityId,
  content: ContentBundle,
  roll: 'save' | 'check' | 'attack',
): number {
  let sum = 0;
  for (const { mod, owner } of collectModifiers(s, who, content)) {
    if (mod.m !== 'rollBonus' || mod.on.roll !== roll || !hasDice(mod.value)) continue;
    if (roll === 'attack' && 'side' in mod.on && mod.on.side !== 'by') continue;
    sum +=
      typeof mod.value === 'object' && 'dice' in mod.value
        ? avgOf(mod.value.dice)
        : evaluateValue(mod.value, { state: s, content, roles: { self: owner } });
  }
  return sum;
}

const avgOf = (dice: string) => parseDice(dice).reduce((a, t) => a + (t.count * (t.sides + 1)) / 2 + t.bonus, 0);

/** Шанс успеха d20 + бонус ≥ Сл (проверки и спасброски: натуральные 1 и 20 не автоматические). */
export function successChance(bonus: number, dc: number, mode: 'normal' | 'advantage' | 'disadvantage'): number {
  const p = Math.min(1, Math.max(0, (21 - (dc - bonus)) / 20));
  return mode === 'advantage' ? 1 - (1 - p) ** 2 : mode === 'disadvantage' ? p * p : p;
}

/** Шанс провалить спасбросок. */
export function saveFailChance(
  s: GameState,
  target: EntityId,
  content: ContentBundle,
  ability: Ability,
  dc: number,
  cover = 0,
  action?: string,
): number {
  return queries.saveFailureChance(s, target, content, ability, dc, cover, action);
}

/** Инициатива: мод Лов + бонусы к инициативе (Alert — БМ). */
export function initiativeBonus(s: GameState, who: EntityId, content: ContentBundle): number {
  const c = s.entities[who];
  if (!c) return 0;
  let bonus = abilityMod(queries.abilityScore(s, who, content, 'dex'));
  for (const { mod, owner } of collectModifiers(s, who, content)) {
    if (mod.m === 'rollBonus' && mod.on.roll === 'initiative' && !hasDice(mod.value)) {
      bonus += evaluateValue(mod.value, { state: s, content, roles: { self: owner } });
    }
  }
  return bonus;
}
