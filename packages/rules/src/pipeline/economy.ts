/**
 * Экономия хода (`02_combat.md` §2) и ограничения «раз в ход / раунд / отдых».
 *
 * Псевдоресурсы экономии (документ 11 §8: «'reaction' — просто ресурс»): `action`, `bonusAction`, `reaction`,
 * `attack`. В `costs` реакций `reaction` тратит реакцию хода. Модификатор `resourceMax` на псевдоресурс добавляет
 * единицы экономии, пока жив источник:
 * - `{ m: 'resourceMax', res: 'action', add: 1 }` — ещё одно действие в ход (статус Action Surge до конца хода);
 * - `{ m: 'resourceMax', res: 'attack', add: 1 }` — ещё одна атака в действии «Атака» (Extra Attack).
 *
 * Ограничения (`ActionDef.limits`, `Trigger.limit`, `ReactionDef.limit`, «раз в ход» мастерства) хранятся
 * в `Creature.usage` под ключом `<per>|<id>`; `resetUsage` обнуляет их на границах (ход, раунд, бой, отдых).
 * «Раз в ход» — в каждый ход, в том числе чужой (Sneak Attack по атаке по возможности).
 */
import { suppressed } from '../combat/antimagic';
import { resolveBeastForm } from '../combat/forms';
import { emit } from '../events/emit';
import { evaluateValue } from '../math/values';
import { collectModifiers } from '../modifiers/collect';
import { featuresOf, requireCreature, templateOf } from '../queries/creature';
import { speedOf } from '../queries/speed';
import type { ActionLimit, ContentBundle, FeatureDef, TriggerLimit } from '../types/content';
import type { ActionId, EntityId, ReactionId, ResourceId } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CombatState, Creature, GameState, GrantedAction } from '../types/state';

import { bestialFuryOwner } from './paths11';

/** Псевдоресурсы экономии хода. */
export const ECONOMY = {
  action: 'action',
  bonusAction: 'bonusAction',
  reaction: 'reaction',
  attack: 'attack',
} as const satisfies Record<string, ResourceId>;

/** Сумма `resourceMax.add` по псевдоресурсу (без `level`). */
export function economyBonus(state: GameState, who: EntityId, content: ContentBundle, res: ResourceId): number {
  let sum = 0;
  for (const a of collectModifiers(state, who, content)) {
    if (a.mod.m === 'resourceMax' && a.mod.res === res && a.mod.level === undefined) {
      const roles = a.source.entity !== undefined ? { self: who, source: a.source.entity } : { self: who };
      sum += evaluateValue(a.mod.add, { state, content, roles });
    }
  }
  return sum;
}

/** Сколько действий в ход: 1 + Action Surge и т.п. */
export function actionsAllowed(state: GameState, who: EntityId, content: ContentBundle): number {
  return 1 + economyBonus(state, who, content, ECONOMY.action);
}

/** Сколько атак даёт действие «Атака»: 1 + Extra Attack (или `floor(slotLevel / 2)` для призывов 2024, или Multiattack зверя). */
export function attacksPerAction(state: GameState, who: EntityId, content: ContentBundle, action?: ActionId): number {
  let count = 1 + economyBonus(state, who, content, ECONOMY.attack);
  const c = state.entities[who];
  if (c && action && action !== 'pactBladeStrike' && c.features.includes('thirstingBlade')) count = 1;
  if (c?.classes.some((cl) => cl.classId === 'fighter' && cl.level >= 20)) count = Math.max(4, count);
  if (c && bestialFuryOwner(state, c, content)) count = Math.max(count, 2);
  if (c?.summon?.slotLevel !== undefined && templateOf(c, content)?.summonScaling?.multiattackHalfSlotLevel) {
    count = Math.max(count, Math.floor(c.summon.slotLevel / 2));
  }
  const poly = c?.statuses.find((s) => s.statusId === 'polymorph' && !suppressed(state, c, s, content));
  if (poly) {
    const form = resolveBeastForm(poly.params);
    if (form.multiattack) count = Math.max(count, form.multiattack);
  }
  const ws = c?.statuses.find((s) => s.statusId === 'wildShape');
  if (ws) {
    const formName = typeof ws.params?.form === 'string' ? ws.params.form : 'wolf';
    const form = resolveBeastForm({ ...ws.params, form: formName });
    if (form.multiattack) count = Math.max(count, form.multiattack);
  }
  return count;
}

/**
 * Свежая экономия хода `actorId` (для A5 в начале хода): движение = скорость, действие и бонус свободны,
 * реакция `actorId` восстановлена (у остальных — как была), атак в начатой «Атаке» — 0.
 */
export function newTurnState(
  state: GameState,
  actorId: EntityId,
  content: ContentBundle,
  prev?: CombatState['turn'],
): CombatState['turn'] {
  const reactionUsed = { ...(prev?.reactionUsed ?? {}) };
  delete reactionUsed[actorId];
  return {
    actorId,
    movementLeft: speedOf(state, actorId, content),
    actionUsed: 0,
    bonusUsed: false,
    reactionUsed,
    attacksLeft: 0,
    spellSlotSpentThisTurn: false,
  };
}

// ─── Ограничения ─────────────────────────────────────────────────────────────

export type UsagePer = TriggerLimit['per'] | Extract<ActionLimit, { per: string }>['per'] | 'recharge';

export function usageKey(per: UsagePer, id: string): string {
  return `${per}|${id}`;
}

export function usageOf(c: Creature, per: UsagePer, id: string): number {
  return c.usage?.[usageKey(per, id)] ?? 0;
}

export function addUsage(c: Creature, per: UsagePer, id: string, n = 1): void {
  const key = usageKey(per, id);
  c.usage = { ...(c.usage ?? {}), [key]: (c.usage?.[key] ?? 0) + n };
}

/** Обнуляет счётчики с данными `per` у указанных (или всех) существ (A5: ход — `turn`, раунд — `round`, отдых, бой). */
export function resetUsage(draft: GameState, pers: UsagePer[], entityIds?: readonly EntityId[]): void {
  const targets = entityIds ? entityIds.flatMap((id) => draft.entities[id] ?? []) : Object.values(draft.entities);
  for (const c of targets) {
    if (!c.usage) continue;
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(c.usage)) {
      if (!pers.some((p) => k.startsWith(`${p}|`))) next[k] = v;
    }
    if (Object.keys(next).length > 0) c.usage = next;
    else delete c.usage;
  }
}

// ─── Что есть у существа ─────────────────────────────────────────────────────

export { featuresOf };

function featureDefs(c: Creature, content: ContentBundle): FeatureDef[] {
  return featuresOf(c, content)
    .map((id) => content.features[id])
    .filter((f): f is FeatureDef => f !== undefined);
}

/** Подмены домашних правил (`HouseRuleDef.swaps`) для включённых флагов: replace → with. */
function swaps(state: GameState, content: ContentBundle): Map<string, string> {
  const out = new Map<string, string>();
  for (const def of Object.values(content.houseRules ?? {})) {
    if (!state.houseRules[def.id]) continue;
    for (const s of def.swaps ?? []) out.set(s.replace, s.with);
  }
  return out;
}

/** Постоянные действия существа (без выданных на время): свои, фич, уровней классов/подклассов, модификаторов `grant`. */
export function ownActions(state: GameState, c: Creature, content: ContentBundle): ActionId[] {
  const out = new Set<ActionId>(c.actions);
  if (c.classes.some((cl) => cl.classId === 'bard' && cl.level === 20) || c.features.includes('wordsOfCreation'))
    for (const id of ['powerWordKill', 'powerWordHeal']) if (content.actions[id]) out.add(id);
  for (const id of c.signatureSpells ?? []) if (content.actions[id]) out.add(String(id));
  for (const id of Object.values(c.spellMastery ?? {})) out.add(id);
  for (const id of Object.values(c.mysticArcanum ?? {})) out.add(id);
  if (
    content.actions.shakeAwake &&
    Object.values(state.entities).some(
      (other) =>
        other.id !== c.id && other.statuses.some((st) => content.statuses[st.statusId]?.groups?.includes('shakeAwake')),
    )
  )
    out.add('shakeAwake');
  for (const id of templateOf(c, content)?.actions ?? []) {
    if (
      Object.values(templateOf(c, content)?.mysticArcanum ?? {}).includes(id) &&
      !Object.values(c.mysticArcanum ?? {}).includes(id)
    )
      continue;
    if (!c.spellbook?.includes(id) || c.preparedSpells?.includes(id)) out.add(id);
  }
  for (const f of featureDefs(c, content)) for (const a of f.grants?.actions ?? []) out.add(a);
  for (const cl of c.classes) {
    const lists = [content.classes[cl.classId]?.levels, cl.subclassId ? content.subclasses[cl.subclassId]?.levels : []];
    for (const levels of lists) {
      for (const lvl of levels ?? []) {
        if (lvl.level > cl.level) continue;
        for (const g of lvl.grants ?? []) if ('action' in g) out.add(g.action);
      }
    }
  }
  for (const { mod } of collectModifiers(state, c.id, content)) {
    if (mod.m === 'grant') for (const a of mod.actions ?? []) out.add(a);
  }
  // Resolve the extra cantrip only when the creature knows fewer than base + 1 cleric cantrips
  // (Creator-built clerics with Thaumaturge already picked their bonus cantrip via raised cantripLimit).
  if (featuresOf(c, content).includes('divineOrderThaumaturge')) {
    const cleric = c.classes.find((cl) => cl.classId === 'cleric');
    const baseCantrips = (content.classes.cleric?.levels ?? [])
      .filter((lvl) => lvl.level <= (cleric?.level ?? 0))
      .flatMap((lvl) => lvl.choices ?? [])
      .reduce((n, ch) => n + (ch.c === 'spells' && ch.maxLevel === 0 ? ch.count : 0), 0);
    const clericPool = new Set([
      ...(content.lists.clericCantrips?.items ?? []),
      ...(content.lists.clericCoreCantrips?.items ?? []),
    ]);
    let knownClericCantrips = 0;
    for (const id of out) if (clericPool.has(id) && content.actions[id]?.spell?.level === 0) knownClericCantrips++;
    const expected = baseCantrips > 0 ? baseCantrips + 1 : 1;
    if (knownClericCantrips < expected) {
      const bonus = content.lists.clericCoreCantrips?.items.find(
        (id) => !out.has(id) && content.actions[id]?.spell?.level === 0,
      );
      if (bonus) out.add(bonus);
    }
  }
  if (c.wishLost) out.delete('wish');
  const swap = swaps(state, content);
  return [...out].map((id) => swap.get(id) ?? id);
}

/** Реакции существа: свои, фич, модификаторов `grant`. */
export function reactionsOf(state: GameState, c: Creature, content: ContentBundle): ReactionId[] {
  const out = new Set<ReactionId>(c.reactions);
  for (const id of c.signatureSpells ?? []) if (content.reactions[id]) out.add(String(id));
  for (const id of templateOf(c, content)?.reactions ?? []) {
    if (!c.spellbook?.includes(id) || c.preparedSpells?.includes(id)) out.add(id);
  }
  for (const f of featureDefs(c, content)) for (const r of f.grants?.reactions ?? []) out.add(r);
  for (const { mod } of collectModifiers(state, c.id, content)) {
    if (mod.m === 'grant') for (const r of mod.reactions ?? []) out.add(r);
  }
  return [...out];
}

/** Как существу доступно действие: постоянно, выдачей (`grantedActions`) или предметом (`ItemDef.use`). */
export type ActionSource = { via: 'own' } | { via: 'granted'; grant: GrantedAction } | { via: 'item'; itemId: string };

export function actionSource(
  state: GameState,
  c: Creature,
  action: ActionId,
  content: ContentBundle,
  itemId?: string,
): ActionSource | undefined {
  if (itemId !== undefined) {
    const inst = state.items[itemId];
    const def = inst ? content.items[inst.defId] : undefined;
    const carried = c.inventory.includes(itemId) || Object.values(c.equipment).includes(itemId);
    if (def?.use && carried) {
      const swapMap = swaps(state, content);
      const allowed = [def.use.action, ...(def.use.altActions ?? [])];
      if (allowed.some((a) => (swapMap.get(a) ?? a) === action)) return { via: 'item', itemId };
    }
  }
  if (ownActions(state, c, content).includes(action)) return { via: 'own' };
  if (content.actions[action]?.tags.includes('item')) return undefined;
  const grant = (c.grantedActions ?? []).find(
    (g) => (swaps(state, content).get(g.action) ?? g.action) === action && (g.uses === undefined || g.uses > 0),
  );
  return grant ? { via: 'granted', grant } : undefined;
}

// ─── Траты ───────────────────────────────────────────────────────────────────

/** Хватает ли ресурса (`level` — ячейка круга; встроенная реакция — не потрачена в этом ходу). */
export function canPay(state: GameState, c: Creature, res: ResourceId, amount: number, level?: number): boolean {
  if (res === ECONOMY.reaction && !c.resources[res]) return !state.combat?.turn.reactionUsed[c.id];
  const r = c.resources[res];
  if (!r) return false;
  if (level !== undefined) return (r.byLevel?.[level - 1] ?? 0) >= amount;
  return r.current >= amount;
}

/**
 * Тратит ресурс: встроенная реакция — `turn.reactionUsed` (событие `resource` `reaction` −1, как у эффекта
 * `resource`); иначе `current` (и ячейка `byLevel[level − 1]`), событие `resource` с отрицательным `delta`.
 */
export function spend(
  draft: GameState,
  who: EntityId,
  res: ResourceId,
  amount: number,
  level: number | undefined,
  out: GameEvent[],
): void {
  const c = requireCreature(draft, who);
  const r = c.resources[res];
  if (!r) {
    const turn = draft.combat?.turn;
    if (res === ECONOMY.reaction && turn && !turn.reactionUsed[who]) {
      turn.reactionUsed = { ...turn.reactionUsed, [who]: true };
      emit(draft, out, { t: 'resource', who, res, delta: -1 });
    }
    return;
  }
  let n = Math.min(amount, r.current);
  if (level !== undefined) {
    const slots = r.byLevel ?? [];
    while (slots.length < level) slots.push(0);
    n = Math.min(n, slots[level - 1] ?? 0);
    slots[level - 1] = (slots[level - 1] ?? 0) - n;
    // Created slots disappear when spent, so they cannot be restored by recovery.
    if (r.createdSlots && r.byLevelMax) {
      const used = Math.min(n, r.createdSlots[level - 1] ?? 0);
      r.createdSlots[level - 1] = (r.createdSlots[level - 1] ?? 0) - used;
      r.byLevelMax[level - 1] = (r.byLevelMax[level - 1] ?? 0) - used;
      r.max -= used;
    }
    r.byLevel = slots;
  }
  if (n <= 0) return;
  r.current -= n;
  emit(draft, out, { t: 'resource', who, res, delta: -n, ...(level !== undefined ? { level } : {}) });
}
