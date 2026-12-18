/**
 * Общие вычисления для ViewModels и превью ввода MockSession: имена, опыт, кости урона, шансы.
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
import { abilityMod, collectModifiers, evaluateValue, hasDice, parseDice, queries } from '@luprodo/rules';
import type { UiText } from '../types';
import { attackAbilityOf, attackKindOf, BODY_SLACK, dist, REACH_M, splitDice, weaponOf } from './engine';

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

/** Имя объекта карты: `content.campaign-stage0.prop.<kind>.name` (вид объекта, а не его id). */
export function propName(map: CompiledMap, propId: string): UiText {
  const prop = map.def.props.find((p) => p.id === propId);
  return { key: `content.campaign-stage0.prop.${prop?.kind ?? propId}.name` };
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
): (DiceSummary & { type: DamageType }) | undefined {
  const a = s.entities[actorId];
  const eff = damageEffectOf(def);
  if (!a || !eff) return undefined;
  const kind = attackKindOf(def) ?? (def.id === 'multiattack' ? meleeOrRanged(s, a, targetId, content) : 'meleeWeapon');
  const w = weaponOf(s, a, kind, content)?.weapon;
  const type: DamageType = eff.type === 'weapon' ? (w?.damageType ?? 'bludgeoning') : eff.type;
  const expr: ValueExpr =
    def.id === 'multiattack' ? { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }] } : eff.amount;
  const split = splitDice(s, content, expr, {
    actor: actorId,
    ...(targetId ? { target: targetId } : {}),
    ...(w ? { weaponDice: w.damage } : {}),
    attackAbility: attackAbilityOf(s, a, kind, content),
    ...(slotLevel ? { slotLevel } : {}),
  });
  const upcast = def.spell?.upcast?.perSlotAbove.damageDice;
  if (slotLevel && def.spell && typeof upcast === 'string' && slotLevel > def.spell.level) {
    for (let i = def.spell.level; i < slotLevel; i++) split.dice.push(upcast);
  }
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

/** Мультиатака: рукопашная рядом с целью, иначе дальнобойная (если есть оружие). */
export function meleeOrRanged(
  s: GameState,
  a: Creature,
  targetId: EntityId | undefined,
  content: ContentBundle,
): 'meleeWeapon' | 'rangedWeapon' {
  const t = targetId ? s.entities[targetId] : undefined;
  const near = !t || dist(a.pos, t.pos) <= REACH_M + BODY_SLACK;
  return near || !weaponOf(s, a, 'rangedWeapon', content) ? 'meleeWeapon' : 'rangedWeapon';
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
