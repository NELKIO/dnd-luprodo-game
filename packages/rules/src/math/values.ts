/**
 * Вычисление `ValueExpr` (документ 11 §3). С `rng` кости бросаются (мутирует `rng` — только на черновике),
 * без `rng` возвращается математическое ожидание (для запросов и оценок ИИ).
 */
import { abilityScore } from '../queries/abilities';
import { characterLevel, creaturePb, requireCreature, spellcastingAbility } from '../queries/creature';
import { averageDice, rollDice } from '../rng/dice';
import type { ContentBundle } from '../types/content';
import type { Ability, EntityId, ResourceId, Subject, ValueExpr } from '../types/core';
import type { GameState, RngState } from '../types/state';
import { abilityMod } from './abilities';

export interface ValueContext {
  state: GameState;
  content: ContentBundle;
  /** Роли субъектов; `of` по умолчанию — `self`. */
  roles: Partial<Record<Subject, EntityId>>;
  /** Уровень ячейки (апкаст). */
  slotLevel?: number;
  /** Характеристика текущей атаки — для `{ abilityMod: 'attack' }`. */
  attackAbility?: Ability;
  /** Кости урона оружия — для `{ weaponDamage }`. */
  weaponDice?: { main?: string; off?: string };
}

function subject(ctx: ValueContext, s: Subject | undefined): EntityId {
  const id = ctx.roles[s ?? 'self'];
  if (id === undefined) throw new Error(`rules.value.noSubject: ${s ?? 'self'}`);
  return id;
}

function dice(expr: string, rng: RngState | undefined): number {
  return rng ? rollDice(rng, expr).total : averageDice(expr);
}

function tableValue(ctx: ValueContext, tableId: string, at: number): number | string {
  const table = ctx.content.scaleTables[tableId];
  if (!table) throw new Error(`rules.value.noTable: ${tableId}`);
  let value: number | string | undefined;
  for (const p of table.points) if (p.at <= at) value = p.value;
  if (value === undefined) throw new Error(`rules.value.tableBelowRange: ${tableId}@${at}`);
  return value;
}

function asNumber(v: number | string, rng: RngState | undefined): number {
  return typeof v === 'number' ? v : dice(v, rng);
}

/** Содержит ли выражение случайность (кости). */
export function hasDice(expr: ValueExpr): boolean {
  if (typeof expr === 'number') return false;
  if ('dice' in expr || 'weaponDamage' in expr || 'resourceDie' in expr) return true;
  if ('sum' in expr) return expr.sum.some(hasDice);
  if ('max' in expr) return expr.max.some(hasDice);
  if ('min' in expr) return expr.min.some(hasDice);
  if ('mul' in expr) return hasDice(expr.mul[0]);
  if ('half' in expr) return hasDice(expr.half);
  return false;
}

export function evaluateValue(expr: ValueExpr, ctx: ValueContext, rng?: RngState): number {
  if (typeof expr === 'number') return expr;
  if ('dice' in expr) return dice(expr.dice, rng);
  if ('abilityMod' in expr) {
    const who = subject(ctx, expr.of);
    const mod = ctx.state.entities[who]?.summon?.spellMod;
    if (expr.abilityMod === 'spellcasting' && mod !== undefined) return mod;
    let ability: Ability | undefined;
    if (expr.abilityMod === 'attack') ability = ctx.attackAbility;
    else if (expr.abilityMod === 'spellcasting')
      ability = spellcastingAbility(requireCreature(ctx.state, who), ctx.content);
    else ability = expr.abilityMod;
    if (!ability) throw new Error(`rules.value.noAbility: ${expr.abilityMod}`);
    return abilityMod(abilityScore(ctx.state, who, ctx.content, ability));
  }
  if ('pb' in expr) return creaturePb(requireCreature(ctx.state, subject(ctx, expr.pb)), ctx.content);
  if ('level' in expr) {
    const c = requireCreature(ctx.state, subject(ctx, expr.of));
    if (expr.level === 'character') return characterLevel(c);
    const classId = expr.level.class;
    return c.classes.find((cl) => cl.classId === classId)?.level ?? 0;
  }
  if ('table' in expr) return asNumber(tableEntry(expr, ctx), rng);
  if ('weaponDamage' in expr) {
    const d = ctx.weaponDice?.[expr.weaponDamage];
    if (d === undefined) throw new Error(`rules.value.noWeapon: ${expr.weaponDamage}`);
    return dice(d, rng);
  }
  if ('sum' in expr) return expr.sum.reduce<number>((s, e) => s + evaluateValue(e, ctx, rng), 0);
  if ('mul' in expr) return evaluateValue(expr.mul[0], ctx, rng) * expr.mul[1];
  if ('half' in expr) return Math.floor(evaluateValue(expr.half, ctx, rng) / 2);
  if ('max' in expr) return Math.max(...expr.max.map((e) => evaluateValue(e, ctx, rng)));
  if ('min' in expr) return Math.min(...expr.min.map((e) => evaluateValue(e, ctx, rng)));
  if ('slotLevel' in expr) return ctx.slotLevel ?? ctx.state.entities[ctx.roles.self ?? '']?.summon?.slotLevel ?? 0;
  if ('resource' in expr) {
    const c = requireCreature(ctx.state, subject(ctx, expr.of));
    return c.resources[expr.resource]?.current ?? 0;
  }
  return asNumber(resourceDieEntry(expr.resourceDie, ctx), rng);
}

/** Значение `{ table }` по уровню (число или выражение костей), без броска. */
export function tableEntry(expr: Extract<ValueExpr, { table: unknown }>, ctx: ValueContext): number | string {
  let at: number;
  if (expr.by === 'slotLevel') at = ctx.slotLevel ?? ctx.state.entities[ctx.roles.self ?? '']?.summon?.slotLevel ?? 0;
  else {
    const c = requireCreature(ctx.state, subject(ctx, 'self'));
    if (expr.by === 'characterLevel') at = characterLevel(c);
    else if ('abilityMod' in expr.by)
      at = Math.max(1, abilityMod(abilityScore(ctx.state, c.id, ctx.content, expr.by.abilityMod)));
    else {
      const classId = expr.by.classLevel;
      at = c.classes.find((cl) => cl.classId === classId)?.level ?? 0;
    }
  }
  return tableValue(ctx, expr.table, at);
}

/** Кость ресурса (`{ resourceDie }`): строка костей или ступень таблицы по уровню персонажа (или класса барда), без броска. */
export function resourceDieEntry(res: ResourceId, ctx: ValueContext): number | string {
  const die = ctx.content.resources[res]?.die;
  if (die === undefined) throw new Error(`rules.value.noResourceDie: ${res}`);
  if (typeof die === 'string') return die;
  const selfId = subject(ctx, 'self');
  const selfEnt = requireCreature(ctx.state, selfId);
  const srcId = ctx.roles.source;
  const srcEnt = srcId !== undefined && srcId !== selfId ? ctx.state.entities[srcId] : undefined;
  const useSource =
    srcEnt !== undefined &&
    ctx.roles.observer === undefined &&
    (srcEnt.resources[res] !== undefined ||
      (res === 'bardicInspiration' && srcEnt.classes.some((cl) => cl.classId === 'bard')));
  const c = useSource ? srcEnt : selfEnt;
  const lvl =
    res === 'bardicInspiration'
      ? (c.classes.find((cl) => cl.classId === 'bard')?.level ?? characterLevel(c))
      : characterLevel(c);
  return tableValue(ctx, die.table, Math.max(1, lvl));
}
