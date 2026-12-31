/**
 * Урон, лечение и 0 хитов (`02_combat.md` §7–§8).
 *
 * Урон: (1) бонусы уже в сумме → (2) сопротивление (½ вниз) → (3) уязвимость (×2); иммунитет — 0; несколько
 * сопротивлений одного типа — одно. Затем временные хиты, затем хиты.
 * 0 хитов: персонаж (фракция отряда или шаблон `kind: 'character'`) — `downed` + Unconscious; иначе — смерть.
 * Массивный урон (остаток ≥ максимума хитов) — смерть сразу. Урон в `downed`/`stable` — провал спасброска
 * от смерти (крит — два), урон ≥ максимума — смерть; `stable` снова становится `downed`.
 * Unconscious от 0 хитов помечается `params.zeroHp`; лечение снимает его, а Prone остаётся (SRD: «остаётся лежать»).
 * Любое изменение счётчиков спасбросков от смерти пишет событие `deathSaves` (`setDeathSaves`).
 */

import { suppressed } from '../combat/antimagic';
import { cancelLostOwner } from '../combat/fieldPatterns';
import { type FieldCause, fieldCause } from '../combat/fieldQueries';
import { despawnSummon } from '../combat/summons';
import { interruptTimeStop } from '../combat/timeStop';
import type { EvalEvent } from '../conditions/evaluate';
import { activeStatusIds } from '../conditions/predicates';
import { emit } from '../events/emit';
import { collectModifiers, isBanished, isEnclosedSphere } from '../modifiers/collect';
import { pointInShadow } from '../pipeline/paths11';
import { ignoresPoisonResistance } from '../pipeline/rogue14';
import { hasFeature, requireCreature, templateOf } from '../queries/creature';
import { applyStatus, removeStatuses, removeStatusInstance } from '../statuses/apply';
import { concentrationCheck, endConcentration } from '../statuses/concentration';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ContentBundle } from '../types/content';
import type { DamageType, EntityId } from '../types/core';
import type { DamagePart, GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { applyHarmReduction, resolveZeroHpDamage } from './blastImpact';
import type { EffectHooks } from './context';

export interface DamageInstance {
  /** Сумма до сопротивлений (отрицательная — 0). */
  amount: number;
  type: DamageType;
  crit: boolean;
  secondary?: boolean;
  parts: DamagePart[];
  source?: EntityId;
}

export interface DamageBatchItem {
  amount: number;
  type: DamageType;
  parts: DamagePart[];
}

export interface DamageBatch {
  items: readonly DamageBatchItem[];
  crit: boolean;
  secondary?: boolean;
  source?: EntityId;
}

/** Superior Defense: use as the types of a normal resistance modifier. */
export const ALL_EXCEPT_FORCE: DamageType[] = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];

const ELEMENTAL_ADEPT_TYPES = new Set<DamageType>(['acid', 'cold', 'fire', 'lightning', 'thunder']);

/**
 * Checks whether `sourceId` has Elemental Adept applicable to damage `type`.
 * Supports both specific tags (`elementalAdept:fire`) and the generic `elementalAdept` tag.
 */
export function hasElementalAdept(
  state: GameState,
  sourceId: EntityId | undefined,
  type: DamageType,
  content: ContentBundle,
  actionId?: string,
): boolean {
  if (sourceId === undefined || !ELEMENTAL_ADEPT_TYPES.has(type)) return false;
  if (actionId !== undefined) {
    const actDef = content.actions[actionId];
    if (actDef && !actDef.spell && !actDef.tags.includes('spell')) return false;
  }
  const src = state.entities[sourceId];
  if (!src) return false;
  const tags = new Set<string>(templateOf(src, content)?.tags ?? []);
  for (const a of collectModifiers(state, sourceId, content, { unconditionalOnly: true, skipAuras: true })) {
    if (a.mod.m === 'tag') for (const t of a.mod.tags) tags.add(t);
  }
  if (tags.has(`elementalAdept:${type}`)) return true;
  for (const t of tags) {
    if (t.startsWith('elementalAdept:')) return false;
  }
  return tags.has('elementalAdept');
}

/** Персонаж (не умирает сразу на 0 хитов): член отряда или игрок/PvP-персонаж. Враги под ИИ умирают сразу (BG3). */
export function isCharacter(c: Creature, content: ContentBundle): boolean {
  if (c.summon || (c.faction === 'hostile' && c.controller === 'ai')) return false;
  return c.faction === 'party' || templateOf(c, content)?.kind === 'character';
}

/** Мирный квестовый NPC (`faction: 'neutral'` и `kind: 'npc'`): защищён от урона, AoE и гибели. */
export function isProtectedNeutralNpc(c: Creature, content: ContentBundle): boolean {
  return c.faction === 'neutral' && templateOf(c, content)?.kind === 'npc';
}

function setLife(draft: GameState, c: Creature, state: Creature['life']['state'], out: GameEvent[]): void {
  if (c.life.state === state) return;
  c.life.state = state;
  if (state === 'dead') c.life.deadRounds = 0;
  else delete c.life.deadRounds;
  emit(draft, out, { t: 'life', who: c.id, state });
  if (state === 'dead') cancelLostOwner(draft, out);
}

/**
 * Меняет счётчики спасбросков от смерти; при изменении пишет `deathSaves` с новыми значениями.
 * Броски спасбросков от смерти (A4) меняют счётчики тоже через эту функцию.
 */
export function setDeathSaves(draft: GameState, who: EntityId, s: number, f: number, out: GameEvent[]): void {
  const c = requireCreature(draft, who);
  const next = { s: Math.max(0, Math.min(3, s)), f: Math.max(0, Math.min(3, f)) };
  if (c.life.deathSaves.s === next.s && c.life.deathSaves.f === next.f) return;
  c.life.deathSaves = next;
  emit(draft, out, { t: 'deathSaves', who, s: next.s, f: next.f });
}

function triggerDeathWard(draft: GameState, c: Creature, content: ContentBundle, out: GameEvent[]): boolean {
  const inst = c.statuses.find(
    (s) =>
      !suppressed(draft, c, s, content) &&
      (s.statusId === 'deathWard' ||
        content.statuses[s.statusId]?.modifiers?.some((m) => m.m === 'tag' && m.tags.includes('deathWard'))),
  );
  if (!inst) return false;
  return removeStatusInstance(draft, c.id, inst.id, content, out);
}

function die(draft: GameState, c: Creature, content: ContentBundle, out: GameEvent[]): void {
  if (c.hp.temp > 0) {
    c.hp.temp = 0;
    emit(draft, out, { t: 'tempHp', target: c.id, amount: 0 });
  }
  setLife(draft, c, 'dead', out);
  removeStatuses(draft, c.id, 'wildShape', content, out);
  removeStatuses(draft, c.id, 'polymorph', content, out);
  endConcentration(draft, c.id, content, out);
  for (const x of Object.values(draft.entities))
    if (x.summon?.ownerId === c.id && x.summon.sourceAction !== 'fingerOfDeath')
      despawnSummon(draft, x.id, content, out);
  if (c.summon) despawnSummon(draft, c.id, content, out);
}

/** (A4) Смерть без урона (эффект `kill`: Exhaustion 6). Мёртвого не трогает. */
export function killCreature(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  cause?: 'powerWordKill',
): void {
  const c = requireCreature(draft, who);
  if (c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) return;
  if (triggerDeathWard(draft, c, content, out)) {
    if (cause === 'powerWordKill') return;
    if (c.hp.current <= 0) {
      c.hp.current = 1;
      setLife(draft, c, 'alive', out);
    }
    return;
  }
  if (cause === 'powerWordKill') c.hp.current = 0;
  die(draft, c, content, out);
}

function dropToZero(draft: GameState, c: Creature, overflow: number, content: ContentBundle, out: GameEvent[]): void {
  removeStatuses(draft, c.id, 'wildShape', content, out);
  removeStatuses(draft, c.id, 'polymorph', content, out);
  if (!isCharacter(c, content) || overflow >= c.hp.max) {
    die(draft, c, content, out);
    return;
  }
  setDeathSaves(draft, c.id, 0, 0, out);
  setLife(draft, c, 'downed', out);
  if (content.statuses.unconscious) {
    applyStatus(draft, c.id, 'unconscious', { sourceId: c.id, params: { zeroHp: true } }, content, out);
  }
  endConcentration(draft, c.id, content, out);
}

function damageAtZero(
  draft: GameState,
  c: Creature,
  damage: number,
  crit: boolean,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (damage >= c.hp.max) {
    die(draft, c, content, out);
    return;
  }
  setDeathSaves(draft, c.id, c.life.deathSaves.s, c.life.deathSaves.f + (crit ? 2 : 1), out);
  if (c.life.deathSaves.f >= 3) die(draft, c, content, out);
  else setLife(draft, c, 'downed', out);
}

/** Степень сопротивления цели типу урона (модификаторы `resistance`). */
export function resistanceOf(
  draft: GameState,
  target: EntityId,
  type: DamageType,
  content: ContentBundle,
  source?: EntityId,
  event?: EvalEvent,
): { immune: boolean; resist: boolean; vulnerable: boolean; fieldCause?: FieldCause } {
  const mods = collectModifiers(draft, target, content, {
    ...(source !== undefined ? { roles: { attacker: source, source } } : {}),
    event: { ...event, damageTypes: [type] },
  });
  const r = {
    immune: templateOf(requireCreature(draft, target), content)?.immunities?.includes(type) ?? false,
    resist: false,
    vulnerable: false,
  };
  for (const { mod } of mods) {
    if (mod.m !== 'resistance' || (mod.types !== 'all' && !mod.types.includes(type))) continue;
    if (mod.level === 'immune') r.immune = true;
    else if (mod.level === 'resist') r.resist = true;
    else r.vulnerable = true;
  }
  const cause = draft.combat?.field && fieldCause(draft, content, requireCreature(draft, target), type);
  if (cause === 'shadow' || (cause === 'wet' && type === 'fire')) r.resist = true;
  const bearer = requireCreature(draft, target);
  if (
    type !== 'psychic' &&
    type !== 'radiant' &&
    hasFeature(bearer, 'boonOfTheNightSpirit') &&
    pointInShadow(draft, bearer, bearer.pos, content)
  )
    r.resist = true;
  if (cause === 'light' || (cause === 'wet' && type === 'lightning')) r.vulnerable = true;
  if (r.resist && hasElementalAdept(draft, source, type, content, event?.action)) {
    r.resist = false;
  }
  if (
    r.resist &&
    type === 'poison' &&
    event?.action === 'envenomWeapons' &&
    ignoresPoisonResistance(draft, source, content)
  ) {
    r.resist = false;
  }
  const attacker = source && draft.entities[source];
  if (
    attacker &&
    hasFeature(attacker, 'boonOfIrresistibleOffense') &&
    ['bludgeoning', 'piercing', 'slashing'].includes(type)
  )
    r.resist = false;
  if (cause && !r.immune && (type !== 'fire' || r.resist)) {
    return { ...r, fieldCause: cause };
  }
  return r;
}

/** Old damage events have no snapshot. Never infer one from a later position. */
export function damageFieldCause(event: Extract<GameEvent, { t: 'damage' }>): FieldCause | undefined {
  if (!('fieldCause' in event)) return;
  const cause = event.fieldCause;
  if (cause === 'wet' || cause === 'light' || cause === 'shadow') return cause;
}

/**
 * Applies a multi-component damage packet atomically: resistances/immunities/vulnerabilities are evaluated
 * per damage type, then total HP loss, Death Ward / Instant Death, damageTaken status ends, and a SINGLE
 * concentration check (DC based on combined total damage) are resolved once.
 */
export function applyDamageBatch(
  draft: GameState,
  target: EntityId,
  batch: DamageBatch,
  content: ContentBundle,
  out: GameEvent[],
  event?: EvalEvent,
  hooks?: EffectHooks,
): number {
  const c = requireCreature(draft, target);
  if (c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) return 0;
  if (isBanished(draft, c, content)) return 0;
  if (batch.source !== target) {
    const src = batch.source !== undefined ? draft.entities[batch.source] : undefined;
    const srcEnclosed = src ? isEnclosedSphere(draft, src, content) : false;
    if (isEnclosedSphere(draft, c, content) !== srcEnclosed) return 0;
  }
  let totalAmount = 0;
  const appliedTypes: DamageType[] = [];
  let tempPreview = c.hp.temp;
  let hpPreview = c.hp.current;
  let lastHpLoss: Extract<GameEvent, { t: 'damage' }> | undefined;
  let firstPenetrating: number | undefined;
  for (const item of batch.items) {
    const r =
      (event?.action === 'overchannel' || event?.action === 'wishBacklash') && item.type === 'necrotic'
        ? { immune: false, resist: false, vulnerable: false }
        : resistanceOf(draft, target, item.type, content, batch.source, event);
    let amount = Math.max(0, item.amount);
    if (item.type === 'fire' && amount > 0 && c.features.includes('fireAbsorption'))
      hpPreview += applyHealing(draft, target, amount, content, out, target);
    if (r.immune) amount = 0;
    else {
      if (r.resist) amount = Math.floor(amount / 2);
      if (r.vulnerable) amount *= 2;
    }
    const resisted = r.immune
      ? 'immune'
      : r.resist && !r.vulnerable
        ? 'resist'
        : r.vulnerable && !r.resist
          ? 'vulnerable'
          : undefined;
    const hpLost = Math.min(hpPreview, Math.max(0, amount - tempPreview));
    hpPreview -= hpLost;
    tempPreview = Math.max(0, tempPreview - amount);
    const damage = emit(draft, out, {
      t: 'damage',
      target,
      ...(batch.source !== undefined ? { source: batch.source } : {}),
      type: item.type,
      amount,
      crit: batch.crit,
      parts: item.parts,
      ...(resisted ? { resisted } : {}),
      ...(r.fieldCause ? { fieldCause: r.fieldCause } : {}),
      hpLost,
    });
    if (damage.t === 'damage' && hpLost > 0) lastHpLoss = damage;
    if (totalAmount + amount > c.hp.temp) firstPenetrating ??= damage.seq;
    if (amount > 0) {
      totalAmount += amount;
      if (!appliedTypes.includes(item.type)) appliedTypes.push(item.type);
    }
  }
  if (totalAmount <= 0) return 0;
  interruptTimeStop(draft, batch.source, target);
  // Use post-resistance types, including radiant riders and damage from hazards outside the action pipeline.
  if (appliedTypes.includes('radiant') && c.features.includes('vampireRegeneration')) {
    applyStatus(
      draft,
      target,
      'vampireRadiantBurn',
      { sourceId: target, duration: { until: 'endOfTurn', whose: 'self', which: 'next' } },
      content,
      out,
    );
  }

  const hadTemp = c.hp.temp > 0;
  const absorbed = Math.min(c.hp.temp, totalAmount);
  c.hp.temp -= absorbed;
  if (hadTemp && c.hp.temp === 0) {
    if (c.statuses.some((s) => s.statusId === 'armorOfAgathys')) {
      removeStatuses(draft, target, 'armorOfAgathys', content, out);
    }
    for (const inst of [...c.statuses])
      if (
        inst.statusId === 'polymorph' &&
        !inst.params?.truePolymorph &&
        draft.entities[inst.sourceId]?.concentration?.actionId !== 'truePolymorph'
      )
        removeStatusInstance(draft, target, inst.id, content, out);
  }
  const rest = totalAmount - absorbed;
  if (rest > 0) {
    const beforeZero = out.length;
    if (c.hp.current <= 0) {
      if (event?.action === 'disintegrate') resolveZeroHpDamage(draft, c, rest, content, out, event, hooks);
      else if (!batch.secondary || rest >= c.hp.max) damageAtZero(draft, c, rest, batch.crit, content, out);
    } else {
      const overflow = rest - c.hp.current;
      if (c.hp.current - rest <= 0 && triggerDeathWard(draft, c, content, out)) {
        // Unlike Relentless Rage, Death Ward prevents the final point without a healing event.
        if (lastHpLoss?.hpLost) lastHpLoss.hpLost--;
        c.hp.current = 1;
        c.life.state = 'alive';
      } else {
        c.hp.current = Math.max(0, c.hp.current - rest);
        if (c.hp.current === 0 && !resolveZeroHpDamage(draft, c, overflow, content, out, event, hooks))
          dropToZero(draft, c, overflow, content, out);
      }
    }
    // Only the zero-HP transition of this packet (including disintegrate), never a prior death or a despawn.
    if (c.hp.current <= 0 && c.life.state !== 'alive') {
      cancelLostOwner(draft, out);
      const damageSeq = lastHpLoss?.seq ?? firstPenetrating;
      if (!c.fled && !c.summon && damageSeq !== undefined && batch.source !== undefined) {
        for (let i = beforeZero; i < out.length; i++) {
          const ev = out[i];
          if (ev?.t === 'life' && ev.state === 'dead' && ev.who === target) {
            ev.finisher = { source: batch.source, damageSeq, owner: draft.combat?.field?.owner === target };
            break;
          }
        }
      }
    }
  }
  if (event?.action === 'harm' && event.outcome === 'saveFailed')
    applyHarmReduction(draft, c, totalAmount, batch.source, content, out);
  endStatusesOnEvent(
    draft,
    target,
    'damageTaken',
    {
      ...(batch.source !== undefined ? { roles: { attacker: batch.source } } : {}),
      event: { ...event, damageTypes: appliedTypes },
    },
    content,
    out,
  );
  if (c.hp.current > 0) concentrationCheck(draft, target, totalAmount, content, out, hooks, batch.source);
  return totalAmount;
}

/**
 * Наносит уже брошенный урон (A4: урон заклинания по области бросается один раз). МУТИРУЕТ `draft`.
 * Пишет `damage` (итог после сопротивлений), `life`, проверку концентрации; снимает статусы `endsOn damageTaken`.
 * Возвращает итоговый урон.
 */
export function applyDamage(
  draft: GameState,
  target: EntityId,
  dmg: DamageInstance,
  content: ContentBundle,
  out: GameEvent[],
  event?: EvalEvent,
  hooks?: EffectHooks,
): number {
  return applyDamageBatch(
    draft,
    target,
    {
      items: [{ amount: dmg.amount, type: dmg.type, parts: dmg.parts }],
      crit: dmg.crit,
      ...(dmg.secondary ? { secondary: true } : {}),
      ...(dmg.source !== undefined ? { source: dmg.source } : {}),
    },
    content,
    out,
    event,
    hooks,
  );
}

/** Лечение (не выше максимума). Мёртвых не лечит. С 0 хитов поднимает: `alive`, Unconscious снят, Prone остаётся. */
export function applyHealing(
  draft: GameState,
  target: EntityId,
  amount: number,
  content: ContentBundle,
  out: GameEvent[],
  source?: EntityId,
): number {
  const c = requireCreature(draft, target);
  if (c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) return 0;
  if (isBanished(draft, c, content)) return 0;
  if (source !== undefined && source !== target) {
    const src = draft.entities[source];
    const srcEnclosed = src ? isEnclosedSphere(draft, src, content) : false;
    if (isEnclosedSphere(draft, c, content) !== srcEnclosed) return 0;
  }
  if (
    activeStatusIds(c, content, draft).has('chillTouch') ||
    collectModifiers(draft, target, content, { unconditionalOnly: true }).some(
      (a) => a.mod.m === 'tag' && a.mod.tags.includes('noHealing'),
    )
  ) {
    return 0;
  }
  const healed = Math.min(c.hp.max - c.hp.current, Math.max(0, amount));
  if (healed <= 0) return 0;
  interruptTimeStop(draft, source, target);
  const wasDown = c.hp.current <= 0;
  c.hp.current += healed;
  emit(draft, out, { t: 'healed', target, amount: healed, ...(source !== undefined ? { source } : {}) });
  if (wasDown) {
    setDeathSaves(draft, target, 0, 0, out);
    setLife(draft, c, 'alive', out);
    let woke = false;
    for (const s of c.statuses.filter((x) => x.statusId === 'unconscious' && x.params?.zeroHp === true)) {
      woke = removeStatusInstance(draft, target, s.id, content, out) || woke;
    }
    if (woke && content.statuses.prone && !activeStatusIds(c, content).has('prone')) {
      applyStatus(draft, target, 'prone', { sourceId: target }, content, out);
    }
  }
  return healed;
}
