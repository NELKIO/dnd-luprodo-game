/**
 * Единый d20-тест (атаки, спасброски, проверки, инициатива, смерть, концентрация) — `01_core_mechanics.md` §3–§4.
 *
 * Конвейер: сбор модификаторов → преимущество/помеха (взаимоуничтожаются) → бросок d20 (2 при adv/dis) →
 * слагаемые (характеристика, БМ, `rollBonus`, ситуативные) → сравнение с КД/Сл → криты (только атака;
 * спасбросок от смерти: 20/1; проверки — по `houseRules.nat20AutoSuccessChecks`). `autoResult` побеждает итог.
 */

import type { EvalEvent } from '../conditions/evaluate';
import { activeStatusIds } from '../conditions/predicates';
import { abilityMod, SKILL_ABILITY } from '../math/abilities';
import { evaluateValue, hasDice, resourceDieEntry } from '../math/values';
import { type ActiveModifier, collectModifiers, levelFactor } from '../modifiers/collect';
import { type RollInfo, selectorMatches } from '../modifiers/select';
import { beforeRoll } from '../pipeline/decisions';
import type { Session } from '../pipeline/session';
import { abilityScore, effectiveScore } from '../queries/abilities';
import { acOf } from '../queries/ac';
import {
  creaturePb,
  equippedItem,
  featuresOf,
  hasMartialArts,
  hasShillelaghWeapon,
  isMonkWeapon,
  requireCreature,
  spellcastingAbility,
  templateOf,
} from '../queries/creature';
import { rollDie } from '../rng/dice';
import type { AttackKind, ContentBundle, ItemDef, RollSelector } from '../types/content';
import type { Ability, EntityId, LocKey, Skill, ValueExpr } from '../types/core';
import type { GameEvent, RollBreakdown, RollKind, RollMod, RollMode, RollOutcome } from '../types/events';
import type { Creature, GameState } from '../types/state';

/**
 * Какой атакой бьём. Оружие по умолчанию: `mainHand` для рукопашной, `ranged` (или `mainHand`) для дальней.
 * Без предмета оружия (естественное оружие монстра) владение считается имеющимся.
 */
export interface AttackSpec {
  kind: AttackKind;
  critMin?: number;
  /** Natural attacks do not inherit equipment or its proficiency requirements. */
  natural?: boolean;
  /** Экземпляр оружия (`GameState.items`). */
  itemId?: string;
  /** Явная характеристика (Monk, фехтовальное по выбору); иначе — лучшая допустимая. */
  ability?: Ability;
  /** Класс, чьё заклинание (мультикласс). */
  classId?: string;
}

export interface D20TestParams {
  kind: RollKind;
  who: EntityId;
  /** Цель атаки (её `against`-модификаторы и КД). */
  against?: EntityId;
  /** Creature forcing this save, bound as `attacker` so `source` still names the status originator. */
  source?: EntityId;
  /** Характеристика спасброска/проверки; для проверки навыка по умолчанию — характеристика навыка. Для атаки — `attack.ability`. */
  ability?: Ability;
  skill?: string;
  /** Обязателен для `kind: 'attack'`. */
  attack?: AttackSpec;
  /** По умолчанию: атака — КД `against`, спасбросок от смерти — Сл 10. */
  target?: { kind: 'AC' | 'DC'; value: number };
  /** Ситуативные слагаемые от вызывающего (высота, приёмы). */
  mods?: RollMod[];
  /** Источники преимущества/помехи, посчитанные вызывающим (Prone по дистанции, Vex, Help). */
  advantage?: boolean;
  disadvantage?: boolean;
  /**
   * Данные события для `when` модификаторов обеих сторон (действие, ячейка…). Данные атаки (`range`, `via`)
   * ядро добавляет само из `attack.kind`; явное `event.attack` их переопределяет.
   */
  /** Явный автоисход от вызывающего (например, Sculpt Spells / Careful Spell). */
  auto?: 'fail' | 'success';
  event?: EvalEvent;
  id?: string;
}

interface Bonus {
  label: LocKey;
  value: ValueExpr;
  factor: number;
  owner: EntityId;
  source?: EntityId;
}

/** Всё, что известно о броске до броска костей. Общая основа `d20Test` и запросов (`queries`). */
export interface PreparedD20 {
  info: RollInfo;
  base: RollMod[];
  bonuses: Bonus[];
  advantage: boolean;
  disadvantage: boolean;
  auto?: 'fail' | 'success';
  /** Нижняя граница значения d20 (Reliable Talent = 10, модификатор `minRoll`). */
  minRoll?: number;
  critMin: number;
  target?: { kind: 'AC' | 'DC'; value: number };
}

function weaponFor(state: GameState, c: Creature, spec: AttackSpec, content: ContentBundle): ItemDef | undefined {
  if (spec.itemId !== undefined) {
    const inst = state.items[spec.itemId];
    return inst ? content.items[inst.defId] : undefined;
  }
  if (spec.kind === 'meleeWeapon') return equippedItem(state, c, 'mainHand', content)?.def;
  if (spec.kind === 'rangedWeapon') {
    return (equippedItem(state, c, 'ranged', content) ?? equippedItem(state, c, 'mainHand', content))?.def;
  }
  return undefined;
}

/** Дальность и способ атаки по её виду — для `RollSelector` и предиката `{ p: 'attack' }`. */
export function attackInfoOf(kind: AttackKind): NonNullable<RollInfo['attack']> {
  const range = kind === 'meleeWeapon' || kind === 'meleeSpell' || kind === 'unarmed' ? 'melee' : 'ranged';
  const via = kind === 'meleeSpell' || kind === 'rangedSpell' ? 'spell' : kind === 'unarmed' ? 'unarmed' : 'weapon';
  return { range, via };
}

function hasProficiencyMod(mods: readonly ActiveModifier[], keys: string[]): boolean {
  return mods.some((a) => a.mod.m === 'proficiency' && a.mod.in.some((k) => keys.includes(k)));
}

function attackParts(
  state: GameState,
  c: Creature,
  spec: AttackSpec,
  content: ContentBundle,
  mods: readonly ActiveModifier[],
  score: (a: Ability) => number,
): { ability: Ability; proficient: boolean; info: NonNullable<RollInfo['attack']> } {
  const { range, via } = attackInfoOf(spec.kind);
  if (via === 'spell') {
    const ability = spec.ability ?? spellcastingAbility(c, content, spec.classId) ?? (c.summon ? 'wis' : undefined);
    if (!ability) throw new Error(`rules.error.noSpellcasting: ${c.id}`);
    return { ability, proficient: true, info: { range, via } };
  }
  const ma = hasMartialArts(state, c, content);
  if (via === 'unarmed') {
    const ability: Ability = spec.ability ?? (ma && score('dex') > score('str') ? 'dex' : 'str');
    return { ability, proficient: true, info: { range, via } };
  }
  const weapon = spec.natural ? undefined : weaponFor(state, c, spec, content);
  const w = weapon?.weapon;
  let ability: Ability = w?.range === 'ranged' || (!w && range === 'ranged') ? 'dex' : 'str';
  if (w?.properties.includes('finesse') || (ma && isMonkWeapon(w))) {
    ability = score('dex') > score('str') ? 'dex' : 'str';
  }
  if (hasShillelaghWeapon(c, w, state)) {
    const cast = spellcastingAbility(c, content, spec.classId) ?? 'wis';
    ability = cast;
  }
  const proficient =
    !weapon ||
    !w ||
    c.proficiencies.weapons.some((p) => p === w.category || p === w.kind || p === weapon.id) ||
    hasProficiencyMod(mods, [w.category, w.kind, weapon.id]);
  return { ability: spec.ability ?? ability, proficient, info: { range, via } };
}

function skillRank(c: Creature, mods: readonly ActiveModifier[], skill: string): 0 | 1 | 2 {
  const own = c.proficiencies.skills[skill] ?? 0;
  const expertise = mods.some((a) => a.mod.m === 'expertise' && a.mod.in.includes(skill));
  const proficient = own > 0 || hasProficiencyMod(mods, [skill]);
  if (own === 2 || (expertise && proficient)) return 2;
  return proficient ? 1 : 0;
}

function abilityFor(p: D20TestParams): Ability | undefined {
  switch (p.kind) {
    case 'initiative':
      return 'dex';
    case 'concentration':
      return 'con';
    case 'deathSave':
      return undefined;
    case 'check':
      if (p.ability) return p.ability;
      if (p.skill !== undefined && p.skill in SKILL_ABILITY) return SKILL_ABILITY[p.skill as Skill];
      throw new Error(`rules.error.checkWithoutAbility: ${p.skill ?? ''}`);
    case 'save':
      if (!p.ability) throw new Error('rules.error.saveWithoutAbility');
      return p.ability;
    case 'attack':
      return undefined;
  }
}

function selectorOf(a: ActiveModifier): RollSelector | undefined {
  const m = a.mod;
  return m.m === 'rollMode' || m.m === 'rollBonus' || m.m === 'minRoll' || m.m === 'autoResult' ? m.on : undefined;
}

export function prepareD20(
  state: GameState,
  p: D20TestParams,
  content: ContentBundle,
  applied?: ActiveModifier[],
): PreparedD20 {
  const c = requireCreature(state, p.who);
  const event: EvalEvent = {
    ...(p.kind === 'attack' && p.attack ? { attack: attackInfoOf(p.attack.kind) } : {}),
    ...p.event,
  };
  const own = collectModifiers(state, p.who, content, {
    roles: {
      target: p.against,
      attacker: p.kind === 'save' || p.kind === 'concentration' ? p.source : undefined,
    },
    event,
  });
  const theirs =
    p.kind === 'attack' && p.against !== undefined
      ? collectModifiers(state, p.against, content, { roles: { attacker: p.who }, event })
      : [];
  const score = (a: Ability) => effectiveScore(c, own, a);
  const pb = creaturePb(c, content);
  const base: RollMod[] = [];
  let ability: Ability | undefined;
  let info: RollInfo;
  let proficient = false;

  if (p.kind === 'attack') {
    if (!p.attack) throw new Error('rules.error.attackWithoutSpec');
    const parts = attackParts(state, c, p.attack, content, own, score);
    ability = parts.ability;
    proficient = parts.proficient;
    info = { kind: 'attack', ability, attack: parts.info };
    const snapshot = c.summon?.spellMod;
    base.push({ label: `rules.ability.${ability}`, value: snapshot ?? abilityMod(score(ability)) });
    if (parts.proficient) base.push({ label: 'rules.roll.proficiency', value: pb });
  } else {
    ability = abilityFor(p);
    info = { kind: p.kind, ...(ability ? { ability } : {}), ...(p.skill !== undefined ? { skill: p.skill } : {}) };
    if (ability) base.push({ label: `rules.ability.${ability}`, value: abilityMod(score(ability)) });
    if (p.kind === 'deathSave' && featuresOf(c, content).includes('disciplinedSurvivor')) {
      proficient = true;
      base.push({ label: 'rules.roll.proficiency', value: pb });
    } else if ((p.kind === 'save' || p.kind === 'concentration') && ability) {
      if (c.proficiencies.saves.includes(ability) || hasProficiencyMod(own, [`save:${ability}`])) {
        proficient = true;
        base.push({ label: 'rules.roll.proficiency', value: pb });
      }
    } else if (p.kind === 'check') {
      if (p.skill !== undefined) {
        const rank = skillRank(c, own, p.skill);
        proficient = rank >= 1;
        if (rank === 1) base.push({ label: 'rules.roll.proficiency', value: pb });
        else if (rank === 2) base.push({ label: 'rules.roll.expertise', value: 2 * pb });
        else if (featuresOf(c, content).includes('jackOfAllTrades')) {
          const half = Math.floor(pb / 2);
          if (half > 0) base.push({ label: 'rules.roll.proficiency', value: half });
        }
      } else if (featuresOf(c, content).includes('jackOfAllTrades')) {
        const half = Math.floor(pb / 2);
        if (half > 0) base.push({ label: 'rules.roll.proficiency', value: half });
      }
    }
  }

  let advantage = p.advantage === true;
  let disadvantage = p.disadvantage === true;
  let auto: 'fail' | 'success' | undefined = p.auto;
  let minRoll: number | undefined;
  const resolution = event.action ? content.actions[event.action]?.resolution : undefined;
  let critMin =
    p.kind === 'attack'
      ? (p.attack?.critMin ?? (resolution?.kind === 'attack' ? resolution.critMin : undefined) ?? 20)
      : 20;
  if (p.kind === 'deathSave' && featuresOf(c, content).includes('survivor')) critMin = 18;
  const bonuses: Bonus[] = [];
  const apply = (a: ActiveModifier, side: 'by' | 'against') => {
    const sel = selectorOf(a);
    if (sel && !selectorMatches(sel, info, side)) return;
    const m = a.mod;
    if (m.m === 'rollMode') {
      // Безрассудная атака варвара (D&D 2024): преимущество только на рукопашные атаки Силой.
      if (
        a.source.kind === 'status' &&
        a.source.id === 'reckless' &&
        side === 'by' &&
        m.on.roll === 'attack' &&
        ability !== 'str'
      ) {
        return;
      }
      applied?.push(a);
      if (m.mode === 'advantage') advantage = true;
      else disadvantage = true;
    } else if (m.m === 'rollBonus') {
      applied?.push(a);
      bonuses.push({
        label: a.label,
        value: m.value,
        factor: levelFactor(a),
        owner: a.owner,
        ...(a.source.entity !== undefined ? { source: a.source.entity } : {}),
      });
    } else if (m.m === 'minRoll' && side === 'by') {
      if (!m.requiresProficiency || proficient) {
        minRoll = minRoll === undefined ? m.min : Math.max(minRoll, m.min);
      }
    } else if (m.m === 'autoResult') {
      if (auto !== 'fail') auto = m.result;
    } else if (m.m === 'critRange' && side === 'by' && p.kind === 'attack') {
      critMin = Math.min(critMin, m.min);
    }
  };
  for (const a of own) apply(a, 'by');
  for (const a of theirs) apply(a, 'against');
  if (theirs.some((a) => a.source.kind === 'status' && a.source.id === 'tranceOfOrder')) advantage = false;

  const defender = p.kind === 'attack' && p.against ? state.entities[p.against] : undefined;
  if (
    advantage &&
    defender?.life.state === 'alive' &&
    (defender.classes.some((cl) => cl.classId === 'rogue' && cl.level >= 18) ||
      featuresOf(defender, content).includes('elusive')) &&
    !activeStatusIds(defender, content, state).has('incapacitated')
  )
    advantage = false;

  // Reliable Talent (Rogue L7): proficient ability checks treat any d20 roll below 10 as 10.
  if (
    p.kind === 'check' &&
    proficient &&
    (templateOf(c, content)?.tags?.includes('reliableTalent') ||
      own.some((a) => a.mod.m === 'tag' && a.mod.tags.includes('reliableTalent')))
  ) {
    minRoll = minRoll === undefined ? 10 : Math.max(minRoll, 10);
  }

  let target = p.target;
  if (!target && p.kind === 'attack' && p.against !== undefined) {
    target = { kind: 'AC', value: acOf(state, p.against, content, p.who) };
  }
  if (!target && p.kind === 'deathSave') target = { kind: 'DC', value: 10 };

  return {
    info,
    base,
    bonuses,
    advantage,
    disadvantage,
    ...(auto ? { auto } : {}),
    ...(minRoll !== undefined ? { minRoll } : {}),
    critMin,
    ...(target ? { target } : {}),
  };
}

export function rollModeOf(prep: Pick<PreparedD20, 'advantage' | 'disadvantage'>): RollMode {
  if (prep.advantage && !prep.disadvantage) return 'advantage';
  if (prep.disadvantage && !prep.advantage) return 'disadvantage';
  return 'normal';
}

/** Сумма слагаемых без костей (для запросов). Кости (`Bless 1d4`) не входят. */
export function flatTotal(state: GameState, prep: PreparedD20, content: ContentBundle, extra: RollMod[] = []): number {
  let sum = 0;
  for (const m of prep.base) sum += m.value;
  for (const b of prep.bonuses) {
    if (!hasDice(b.value)) {
      const roles = b.source !== undefined ? { self: b.owner, source: b.source } : { self: b.owner };
      sum += evaluateValue(b.value, { state, content, roles }) * b.factor;
    }
  }
  for (const m of extra) sum += m.value;
  return sum;
}

interface OutcomeInput {
  kind: RollKind;
  auto?: 'fail' | 'success';
  critMin: number;
  target?: { kind: 'AC' | 'DC'; value: number };
}

function outcomeOf(state: GameState, p: OutcomeInput, kept: number, total: number): RollOutcome {
  if (p.auto === 'fail') return 'failure';
  if (p.auto === 'success') return 'success';
  const kind = p.kind;
  if (kind === 'attack') {
    if (kept === 1) return 'critFailure';
    if (kept >= p.critMin) return 'critSuccess';
  }
  if (kind === 'deathSave' || (kind === 'check' && state.houseRules.nat20AutoSuccessChecks)) {
    if (kept >= (kind === 'deathSave' ? p.critMin : 20)) return 'critSuccess';
    if (kept === 1) return 'critFailure';
  }
  if (!p.target) return 'success';
  return total >= p.target.value ? 'success' : 'failure';
}

/**
 * Пересчёт броска после правок окна `afterRoll` (A4): `total` = `kept` + Σ `mods`, исход — по тем же правилам,
 * что в `d20Test` (натуральные 1/20, `critMin`, `auto`, КД/Сл из `roll.target`). МУТИРУЕТ `roll`, возвращает его.
 * Shield меняет `roll.target.value`, Bardic Inspiration — добавляет слагаемое, перебросы — `d20`/`kept`.
 */
export function recomputeOutcome(state: GameState, roll: RollBreakdown): RollBreakdown {
  roll.total = Math.max(roll.minimumTotal ?? -Infinity, roll.kept + roll.mods.reduce((s, m) => s + m.value, 0));
  roll.outcome = outcomeOf(
    state,
    {
      kind: roll.kind,
      ...(roll.auto ? { auto: roll.auto } : {}),
      critMin: roll.critMin ?? 20,
      ...(roll.target ? { target: roll.target } : {}),
    },
    roll.kept,
    roll.total,
  );
  return roll;
}

/**
 * Бросок d20-теста. МУТИРУЕТ `draft.rng` (сначала бросаются d20, затем кости бонусов).
 * Событие `roll` создаёт вызывающий конвейер. В сессии Portent может заменить d20 до расхода RNG.
 */
export function d20Test(
  draft: GameState,
  p: D20TestParams,
  content: ContentBundle,
  session?: Session,
  out?: GameEvent[],
): RollBreakdown {
  const prep = prepareD20(draft, p, content);
  const foretold =
    !prep.auto && session && out
      ? beforeRoll(draft, session, out, p.who, p.kind, p.event?.action, p.against)
      : undefined;
  const id = p.id ?? `roll-${draft.seq}-${draft.rng.s[3].toString(36)}`;
  const mode = rollModeOf(prep);
  const d20 =
    foretold !== undefined
      ? [foretold]
      : mode === 'normal'
        ? [rollDie(draft.rng, 20)]
        : [rollDie(draft.rng, 20), rollDie(draft.rng, 20)];
  const rawKept = mode === 'advantage' ? Math.max(...d20) : mode === 'disadvantage' ? Math.min(...d20) : (d20[0] ?? 0);
  const kept = prep.minRoll !== undefined ? Math.max(rawKept, prep.minRoll) : rawKept;

  const mods: RollMod[] = [...prep.base];
  for (const b of prep.bonuses) {
    const resDie = typeof b.value === 'object' && 'resourceDie' in b.value ? b.value.resourceDie : undefined;
    const roller = resDie !== undefined && b.source !== undefined && draft.entities[b.source] ? b.source : b.owner;
    const roles = b.source !== undefined ? { self: roller, source: b.source } : { self: roller };
    const vctx = { state: draft, content, roles };
    const value = evaluateValue(b.value, vctx, draft.rng) * b.factor;
    const rawDice =
      typeof b.value === 'object' && 'dice' in b.value
        ? b.value.dice
        : resDie !== undefined
          ? resourceDieEntry(resDie, vctx)
          : undefined;
    const dice = typeof rawDice === 'string' ? rawDice : undefined;
    mods.push({ label: b.label, value, ...(dice !== undefined ? { dice } : {}) });
  }
  mods.push(...(p.mods ?? []));
  const minimumTotal =
    prep.info.ability === 'str' &&
    (p.kind === 'check' || p.kind === 'save') &&
    featuresOf(requireCreature(draft, p.who), content).includes('indomitableMight')
      ? abilityScore(draft, p.who, content, 'str')
      : undefined;
  const total = Math.max(minimumTotal ?? -Infinity, kept + mods.reduce((s, m) => s + m.value, 0));

  return {
    id,
    kind: p.kind,
    who: p.who,
    ...(p.against !== undefined ? { against: p.against } : {}),
    ...(prep.info.ability ? { ability: prep.info.ability } : {}),
    ...(p.skill !== undefined ? { skill: p.skill } : {}),
    mode,
    d20,
    kept,
    mods,
    total,
    ...(prep.target ? { target: { ...prep.target } } : {}),
    outcome: outcomeOf(
      draft,
      {
        kind: prep.info.kind,
        ...(prep.auto ? { auto: prep.auto } : {}),
        critMin: prep.critMin,
        ...(prep.target ? { target: prep.target } : {}),
      },
      kept,
      total,
    ),
    ...(minimumTotal !== undefined ? { minimumTotal } : {}),
    ...(prep.critMin < 20 ? { critMin: prep.critMin } : {}),
    ...(prep.auto ? { auto: prep.auto } : {}),
  };
}
