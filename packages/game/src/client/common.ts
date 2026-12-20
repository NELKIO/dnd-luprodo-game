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
  averageDice,
  collectModifiers,
  evaluateValue,
  hasDice,
  hasMartialArts,
  hasShillelaghWeapon,
  isMonkWeapon,
  martialArtsDie,
  parseDice,
  queries,
  shillelaghDie,
  weaponFor,
} from '@luprodo/rules';
import { resourceDieEntry, tableEntry } from '@luprodo/rules/src/math/values';
import { type Adapter, attackOf } from '../rulesAdapter';
import type { ActionChoice, HotbarVariantVM, UiText } from '../types';

/** Включает базовый круг, если ячейки ещё есть, даже у заклинаний без усиления. */
export function upcastLevels(c: Creature, def: ActionDef): number[] | undefined {
  const min = def.spell?.level;
  if (!min || !def.costs?.some((cost) => cost.res === 'spellSlot')) return;
  return (c.resources.spellSlot?.byLevel ?? []).flatMap((count, i) => (count > 0 && i + 1 >= min ? [i + 1] : []));
}

function scaleDiceStr(expr: string, mult: number): string {
  const m = /^(\d*)d(\d+)([+-]\d+)?$/i.exec(expr.trim());
  if (!m) return expr;
  const count = (m[1] ? Number(m[1]) : 1) * mult;
  const bonus = m[3] ? Number(m[3]) * mult : 0;
  return `${count}d${m[2]}${bonus > 0 ? `+${bonus}` : bonus < 0 ? `${bonus}` : ''}`;
}

/** Краткая подсказка эффекта апкаста на `slotLevel` (`+1d6`, `+1 цель`). */
export function upcastDeltaText(def: ActionDef, slotLevel: number): UiText | undefined {
  const base = def.spell?.level;
  if (!base || slotLevel <= base) return undefined;
  const extra = slotLevel - base;
  const per = def.spell?.upcast?.perSlotAbove;
  if (typeof per?.damageDice === 'string') return { text: `+${scaleDiceStr(per.damageDice, extra)}` };
  if (per?.targets !== undefined) return { key: 'ui.upcast.targets', params: { n: Number(per.targets) * extra } };
  return undefined;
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

/** Вариант действия по умолчанию при первом клике (для `help`/`helpRevive` — `undefined`, чтобы ядро автоопределяло союзника/врага). */
export function defaultVariantFor(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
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
  return def.variants[0]?.id;
}

/** Список доступных вариантов действия для хотбара и панели таргетинга. */
export function variantsForAction(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  adapter: Adapter,
  baseChoice: ActionChoice,
): HotbarVariantVM[] | undefined {
  if (!def.variants?.length) return undefined;
  if (def.id === 'layOnHands') {
    const poolMax = c.resources.layOnHands?.max ?? 25;
    const raw: { id: string; hp: number; variant?: string; name: UiText }[] = [
      { id: 'hp5', hp: 5, name: { key: 'ui.variant.hp5' } },
      ...def.variants.map((v) => ({
        id: v.id,
        hp: Number(v.id.replace(/^hp/, '')) || 5,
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
      const reasons = adapter.actionReasons(s, c.id, def.id, content, choice);
      return { id: x.id, name: x.name, choice, enabled: reasons.length === 0, reasons };
    });
  }
  const ordered =
    def.id === 'help' || def.id === 'helpRevive'
      ? [...def.variants].sort((a, b) => {
          const rank = (id: string) => (id === 'assist' ? 0 : id === 'distract' ? 1 : id === 'revive' ? 2 : 3);
          return rank(a.id) - rank(b.id);
        })
      : def.variants;
  return ordered.map((v) => {
    const choice: ActionChoice = {
      action: baseChoice.action,
      ...(baseChoice.slotLevel ? { slotLevel: baseChoice.slotLevel } : {}),
      ...(baseChoice.itemId ? { itemId: baseChoice.itemId } : {}),
      variant: v.id,
    };
    const reasons = adapter.actionReasons(s, c.id, def.id, content, choice);
    return { id: v.id, name: { key: v.name }, choice, enabled: reasons.length === 0, reasons };
  });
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
  const result = { dice: [] as string[], flat: 0 };
  const add = (value: number | string) => {
    if (typeof value === 'number') result.flat += value;
    else result.dice.push(value.startsWith('d') ? `1${value}` : value);
  };
  function walk(e: ValueExpr) {
    if (typeof e === 'number') add(e);
    else if ('sum' in e) e.sum.forEach(walk);
    else if ('weaponDamage' in e) add(v.weaponDice ?? 1);
    else if ('dice' in e) add(e.dice);
    else if ('resourceDie' in e) add(resourceDieEntry(e.resourceDie, ctx));
    else if ('table' in e) add(tableEntry(e, ctx));
    else if ('abilityMod' in e && v.noPositiveAbilityMod) add(Math.min(0, evaluateValue(e, ctx)));
    else add(evaluateValue(e, ctx));
  }
  walk(expr);
  return result;
}

/** Опыт для уровней 1–20 (2024). */
export const XP_FOR_LEVEL = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000,
  265000, 305000, 355000,
];

export const toUi = (t: LocKeyOrText): UiText => (typeof t === 'string' ? { key: t } : { text: t.text });

/** Имя существа; ушедшее со сцены — его id (журнал боя ссылается и на них). */
export function nameOf(s: GameState, id: EntityId): UiText {
  const c = s.entities[id];
  return c ? toUi(c.name) : { text: id };
}

export const levelOf = (c: Creature): number => c.classes.reduce((a, x) => a + x.level, 0);

/** Опыт отряда хранится в `state.xp` и считается у каждого персонажа (этап 0: все на одном уровне). */
export function nextLevelAt(level: number): number {
  return XP_FOR_LEVEL[Math.min(level, XP_FOR_LEVEL.length - 1)] ?? 0;
}

/** Уровень, доступный по опыту (повышение ждёт игрока). */
export function levelUpTo(s: GameState, c: Creature): number | undefined {
  const level = levelOf(c);
  if (level === 0 || level >= 20) return undefined;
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
export function summarizeDice(dice: string[], flat: number): DiceSummary {
  const parts = dice.filter((d) => d !== '');
  const text = [...parts, ...(flat !== 0 || parts.length === 0 ? [String(flat)] : [])].join('+').replace(/\+-/g, '-');
  let min = 0;
  let max = 0;
  let avg = 0;
  for (const term of parseDice(text)) {
    const lo = term.count >= 0 ? term.count : term.count * term.sides;
    const hi = term.count >= 0 ? term.count * term.sides : term.count;
    min += lo + term.bonus;
    max += hi + term.bonus;
    avg += (term.count * (term.sides + 1)) / 2 + term.bonus;
  }
  return { dice: text, min: Math.max(0, min), max: Math.max(0, max), avg };
}

/** Первый эффект урона действия (атака — `onHit`, спасбросок — `onSaveFail`, иначе `always`). */
export function damageEffectOf(def: ActionDef): Extract<Effect, { e: 'damage' }> | undefined {
  const all = [...(def.outcomes.onHit ?? []), ...(def.outcomes.onSaveFail ?? []), ...(def.outcomes.always ?? [])];
  return all.find((e): e is Extract<Effect, { e: 'damage' }> => e.e === 'damage');
}

export function healEffectOf(def: ActionDef): Extract<Effect, { e: 'heal' }> | undefined {
  return (def.outcomes.always ?? []).find((e): e is Extract<Effect, { e: 'heal' }> => e.e === 'heal');
}

/** Урон действия этого существа: кости, тип (оружие — по надетому оружию). */
export function damageOf(
  s: GameState,
  content: ContentBundle,
  actorId: EntityId,
  def: ActionDef,
  targetId?: EntityId,
  slotLevel?: number,
  itemId?: string,
): (DiceSummary & { type: DamageType }) | undefined {
  const a = s.entities[actorId];
  if (!a) return;
  const attack = attackOf(s, a, def, content, targetId, itemId);
  const eff = attack?.onHit.find((e) => e.e === 'damage') ?? damageEffectOf(def);
  if (!eff) return;
  const w = attack?.weapon.def?.weapon;
  const ma = hasMartialArts(s, a, content);
  const rawWeaponDice =
    w && attack?.weapon.hand === 'main' && !a.equipment.offHand && w.versatile ? w.versatile : w?.damage;
  const maDie = ma ? martialArtsDie(a) : undefined;
  const sDie = hasShillelaghWeapon(a, w) ? shillelaghDie(a) : undefined;
  let weaponDice = rawWeaponDice;
  if (weaponDice && sDie && averageDice(sDie) > averageDice(weaponDice)) weaponDice = sDie;
  if (weaponDice && maDie && isMonkWeapon(w) && averageDice(maDie) > averageDice(weaponDice)) weaponDice = maDie;
  const type: DamageType = eff.type === 'weapon' ? (w?.damageType ?? 'bludgeoning') : eff.type;
  const dexBeatsStr = a.abilities.dex > a.abilities.str;
  const usesDex =
    w?.range === 'ranged' ||
    ((w?.properties.includes('finesse') || (ma && (attack?.kind === 'unarmed' || isMonkWeapon(w)))) && dexBeatsStr);
  const usesShillelaghWis = sDie !== undefined && a.abilities.wis >= a.abilities.str;
  const split = splitDice(s, content, eff.amount, {
    actor: actorId,
    ...(targetId ? { target: targetId } : {}),
    ...(weaponDice ? { weaponDice } : {}),
    attackAbility: attack?.ability ?? (usesShillelaghWis ? 'wis' : usesDex ? 'dex' : 'str'),
    ...(slotLevel ? { slotLevel } : {}),
    ...(attack?.noAbilityModToDamage ? { noPositiveAbilityMod: true } : {}),
  });
  return { ...summarizeDice(split.dice, split.flat), type };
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
): number {
  const bonus = queries.saveBonus(s, target, content, ability) + diceBonusAvg(s, target, content, 'save');
  return 1 - successChance(bonus, dc, rollModeFor(s, target, content, 'save', ability));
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
