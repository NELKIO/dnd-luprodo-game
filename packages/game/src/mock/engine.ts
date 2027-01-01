/**
 * Упрощённое детерминированное ядро MockSession: команда → проверка → события → новое состояние.
 * Считает по-настоящему через `@luprodo/rules` (d20-тесты, КД, бонусы, кости, навигация, LOS, укрытия, AoE),
 * но покрывает только то, что нужно срезу. Случайность — только `state.rng`.
 *
 * TODO(A5): заменить на `applyCommand` ядра (A7 — `createSession`); MockSession остаётся для галерей UI.
 */
import type {
  Ability,
  ActionDef,
  AttackKind,
  Command,
  CommandResult,
  CompiledMap,
  ContentBundle,
  Creature,
  DamagePart,
  DamageType,
  DcExpr,
  DialogueDef,
  DurationSpec,
  Effect,
  EntityId,
  GameEvent,
  GameEventBody,
  GameState,
  InstanceDuration,
  ItemDef,
  Reason,
  RollBreakdown,
  StatusId,
  StoryEffect,
  TargetSpec,
  ValueExpr,
  Vec3,
} from '@luprodo/rules';
import {
  applyCommand,
  collectModifiers,
  coverBetween,
  d20Test,
  dialogueRoller,
  evaluateDc,
  evaluateValue,
  findPath,
  groundHeightAt,
  HIGH_GROUND_MIN_DELTA,
  hasLineOfSight,
  heightDelta,
  inArea,
  isDifficultTerrain,
  pathCost,
  queries,
  rollDice,
  toMeters,
} from '@luprodo/rules';
import { spawnCreature } from './world';

export interface MockCtx {
  content: ContentBundle;
  map: CompiledMap;
  /** Генератор фикстур: d20 берутся из очереди (модификаторы и исход считаются по правилам). */
  forceD20?: number[];
}

/** Радиус существа для навигации, м. */
export const NAV_RADIUS = 0.3;
/** Досягаемость/касание 5 фт + полразмера клетки существа (расстояние между центрами), м. */
export const REACH_M = 1.5;
/** Полразмера клетки цели: досягаемость меряется до края её клетки. */
export const BODY_SLACK = 0.75;
export const EPS = 1e-6;
/** Прибавка к КД цели от укрытия (2024: ½ — +2, ¾ — +5; полное — нельзя выбрать целью). */
export const COVER_AC = { none: 0, half: 2, threeQuarters: 5, full: 0 } as const;

class Rejection extends Error {
  constructor(readonly reasons: Reason[]) {
    super(reasons.map((r) => r.code).join(','));
  }
}
const reject = (code: string, params?: Reason['params']): never => {
  throw new Rejection([{ code, ...(params ? { params } : {}) }]);
};

/** Черновик: копия состояния + накопленные события. */
export class Draft {
  readonly events: GameEvent[] = [];
  constructor(
    readonly s: GameState,
    readonly ctx: MockCtx,
  ) {}
  emit(body: GameEventBody): void {
    this.s.seq += 1;
    this.events.push({ seq: this.s.seq, ...body } as GameEvent);
  }
  get content(): ContentBundle {
    return this.ctx.content;
  }
}

// ─── Общие запросы (используют и ViewModels) ─────────────────────────────────

export function creatureOf(s: GameState, id: EntityId): Creature {
  return s.entities[id] ?? reject('noEntity', { id });
}

export const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);

export function isAlive(c: Creature): boolean {
  return c.life.state === 'alive';
}

/** Оружие атаки: рукопашная — `mainHand`; дальняя — `ranged` или метательное в руке. */
export function weaponOf(s: GameState, c: Creature, kind: AttackKind, content: ContentBundle): ItemDef | undefined {
  const def = (slot: 'mainHand' | 'ranged') => {
    const id = c.equipment[slot];
    const inst = id ? s.items[id] : undefined;
    return inst ? content.items[inst.defId] : undefined;
  };
  if (kind === 'meleeWeapon') return def('mainHand');
  if (kind === 'rangedWeapon') {
    const ranged = def('ranged');
    if (ranged) return ranged;
    const main = def('mainHand');
    return main?.weapon?.properties.includes('thrown') ? main : undefined;
  }
  return undefined;
}

/** Дальность действия, м: `normal` — без помехи, `long` — предел. */
export function actionRange(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
): { normal: number; long: number } {
  const t = def.targeting;
  if (def.id === 'rangedAttack' || def.id === 'multiattack') {
    const w = weaponOf(s, c, 'rangedWeapon', content)?.weapon;
    if (def.id === 'multiattack' && !w) return { normal: REACH_M, long: REACH_M };
    const normal = w?.rangeNormal ? toMeters(w.rangeNormal) : 0;
    return { normal, long: w?.rangeLong ? toMeters(w.rangeLong) : normal };
  }
  let r = 0;
  if (t.type === 'creature') r = t.range === 'reach' || t.range === 'touch' ? REACH_M : toMeters(t.range);
  else if (t.type === 'point') r = toMeters(t.range);
  else if (t.type === 'area') r = t.range ? toMeters(t.range) : 0;
  return { normal: r, long: r };
}

/** Вид атаки действия (`multiattack` — по оружию и дистанции). */
export function attackKindOf(def: ActionDef): AttackKind | undefined {
  return def.resolution.kind === 'attack' ? def.resolution.attack : undefined;
}

export function speedOf(s: GameState, id: EntityId, content: ContentBundle): number {
  return queries.speed(s, id, content);
}

/** Сл: число, Сл заклинаний, формула мастерства/приёмов (8 + БМ + лучшее из Сил/Лов). */
export function dcOf(s: GameState, who: EntityId, dc: DcExpr, content: ContentBundle): number {
  if (typeof dc === 'number') return dc;
  if ('spellSave' in dc) return queries.spellSaveDc(s, who, content) ?? 10;
  if ('formula' in dc) return evaluateDc(dc, { state: s, content, roles: { self: who } });
  return { veryEasy: 5, easy: 10, medium: 15, hard: 20, veryHard: 25, nearlyImpossible: 30 }[dc.tier];
}

export function spellSlotsOf(c: Creature): number[] {
  return [...(c.resources.spellSlot?.byLevel ?? [])];
}

/** Почему действие сейчас недоступно (экономия хода, ресурсы, ячейки). Цели не проверяются. */
export function actionReasons(
  s: GameState,
  actorId: EntityId,
  actionId: string,
  content: ContentBundle,
  slotLevel?: number,
): Reason[] {
  const out: Reason[] = [];
  const c = s.entities[actorId];
  const def = content.actions[actionId];
  if (!c || !def) return [{ code: 'unknownAction', params: { action: actionId } }];
  if (!isAlive(c)) out.push({ code: 'incapacitated' });
  if (s.mode === 'dialogue') out.push({ code: 'inDialogue' });
  const turn = s.combat?.turn;
  if (s.mode === 'combat' && turn) {
    if (turn.actorId !== actorId) out.push({ code: 'notYourTurn' });
    else if (def.economy === 'action' && turn.actionUsed >= 1) out.push({ code: 'noActionLeft' });
    else if (def.economy === 'bonus' && turn.bonusUsed) out.push({ code: 'noBonusActionLeft' });
  }
  if (
    def.limits &&
    'per' in def.limits &&
    def.limits.per === 'turn' &&
    s.mode === 'combat' &&
    turn?.actorId === actorId
  ) {
    if (def.id === 'actionSurge' && turn.actionUsed < 0) out.push({ code: 'limitReached' });
  }
  for (const cost of def.costs ?? []) {
    if (cost.res === 'spellSlot') {
      const min = def.spell?.level ?? 1;
      const slots = spellSlotsOf(c);
      const level = slotLevel ?? slots.findIndex((n, i) => i + 1 >= min && n > 0) + 1;
      if (level < min || (slots[level - 1] ?? 0) <= 0)
        out.push({ code: 'noSpellSlot', params: { level: Math.max(min, level) } });
      if (s.mode === 'combat' && turn?.actorId === actorId && turn.spellSlotSpentThisTurn)
        out.push({ code: 'oneSpellSlotPerTurn' });
    } else if ((c.resources[cost.res]?.current ?? 0) < cost.amount) {
      out.push({ code: 'noResource', params: { res: cost.res } });
    }
  }
  if (def.id === 'rangedAttack' && !weaponOf(s, c, 'rangedWeapon', content)) out.push({ code: 'noRangedWeapon' });
  return out;
}

export interface TargetPlan {
  reasons: Reason[];
  /** Цели по порядку (многоцелевые — с повторами), для области — задетые. */
  targets: EntityId[];
  origin: Vec3;
  dir?: Vec3;
  /** Размер области, м (конус — длина, эманация — с полуразмером источника). */
  size?: number;
  /** Помеха за дальнюю дистанцию. */
  longRange: boolean;
}

/** Проверка целей и вычисление задетых (общая для ядра, оверлея и превью). */
export function planTargets(
  s: GameState,
  actorId: EntityId,
  def: ActionDef,
  targets: TargetSpec,
  ctx: MockCtx,
): TargetPlan {
  const c = creatureOf(s, actorId);
  const t = def.targeting;
  const reasons: Reason[] = [];
  const plan: TargetPlan = { reasons, targets: [], origin: c.pos, longRange: false };
  const range = actionRange(s, c, def, ctx.content);
  if (t.type === 'self') {
    plan.targets = [actorId];
    return plan;
  }
  if (t.type === 'creature') {
    const ids = targets.entities ?? [];
    const count = typeof t.count === 'number' ? t.count : 1;
    if (ids.length === 0) reasons.push({ code: 'noTarget' });
    if (ids.length > count) reasons.push({ code: 'tooManyTargets', params: { max: count } });
    for (const id of ids) {
      const target = s.entities[id];
      if (!target || target.life.state === 'dead') {
        reasons.push({ code: 'invalidTarget' });
        continue;
      }
      const d = dist(c.pos, target.pos);
      const melee = range.long <= REACH_M + EPS;
      const limit = melee ? range.long + BODY_SLACK : range.long;
      if (d > limit + EPS || (melee && Math.abs(c.pos.y - target.pos.y) > 1.5)) {
        reasons.push({ code: 'outOfRange', params: { range: range.long } });
      } else if (id !== actorId && !hasLineOfSight(ctx.map, c.pos, target.pos)) {
        reasons.push({ code: 'noLineOfSight' });
      }
      if (!melee && d > range.normal + EPS) plan.longRange = true;
    }
    plan.targets = [...ids];
    return plan;
  }
  if (t.type === 'point') {
    const p = targets.point;
    if (!p) reasons.push({ code: 'noTarget' });
    else {
      if (dist(c.pos, p) > range.long + EPS) reasons.push({ code: 'outOfRange', params: { range: range.long } });
      if (!findPath(ctx.map, p, p, { radius: NAV_RADIUS })) reasons.push({ code: 'invalidPoint' });
      plan.origin = { ...p, y: groundHeightAt(ctx.map, p.x, p.z) };
    }
    return plan;
  }
  // Область.
  let size = toMeters(t.size);
  if (t.shape === 'emanation') size += BODY_SLACK;
  plan.size = size;
  if (t.origin === 'point') {
    const p = targets.point;
    if (!p) return { ...plan, reasons: [{ code: 'noTarget' }] };
    if (dist(c.pos, p) > range.long + EPS) reasons.push({ code: 'outOfRange', params: { range: range.long } });
    plan.origin = { ...p, y: groundHeightAt(ctx.map, p.x, p.z) };
  } else if (t.shape === 'cone' || t.shape === 'line') {
    const dir =
      targets.direction ??
      (targets.point ? { x: targets.point.x - c.pos.x, y: 0, z: targets.point.z - c.pos.z } : undefined);
    if (!dir || Math.hypot(dir.x, dir.z) < EPS) return { ...plan, reasons: [{ code: 'noTarget' }] };
    plan.dir = { x: dir.x, y: 0, z: dir.z };
  }
  const width = t.width ? toMeters(t.width) : undefined;
  const shape = t.shape === 'cube' && t.origin === 'point' ? 'cube' : t.shape;
  plan.targets = Object.values(s.entities)
    .filter((e) => e.id !== actorId && e.life.state !== 'dead')
    .filter((e) => inArea(shape, plan.origin, plan.dir, size, width, e.pos))
    .filter((e) => hasLineOfSight(ctx.map, plan.origin, e.pos, { fromHeight: 0.9 }))
    // TODO(A2): фильтры целей (`targeting.filter`) — пока только «нежить» для Turn Undead.
    .filter((e) => def.id !== 'turnUndead' || ctx.content.creatures[e.templateId]?.creatureType === 'undead')
    .map((e) => e.id);
  return plan;
}

// ─── Броски ──────────────────────────────────────────────────────────────────

function forced(d: Draft, r: RollBreakdown): RollBreakdown {
  const q = d.ctx.forceD20;
  if (!q || q.length === 0) return r;
  const d20 = r.d20.map(() => q.shift() ?? 10);
  const kept =
    r.mode === 'advantage' ? Math.max(...d20) : r.mode === 'disadvantage' ? Math.min(...d20) : (d20[0] ?? 10);
  const total = r.total - r.kept + kept;
  let outcome = r.outcome;
  if (r.kind === 'attack' && kept === 1) outcome = 'critFailure';
  else if (r.kind === 'attack' && kept === 20) outcome = 'critSuccess';
  else if (r.kind === 'deathSave' && (kept === 1 || kept === 20)) outcome = kept === 20 ? 'critSuccess' : 'critFailure';
  else if (r.target) outcome = total >= r.target.value ? 'success' : 'failure';
  else outcome = 'success';
  return { ...r, d20, kept, total, outcome };
}

function roll(d: Draft, p: Parameters<typeof d20Test>[1]): RollBreakdown {
  const r = forced(d, d20Test(d.s, p, d.content));
  d.emit({ t: 'roll', roll: r });
  return r;
}

const hit = (r: RollBreakdown) => r.outcome === 'success' || r.outcome === 'critSuccess';

// ─── Урон, лечение, статусы ──────────────────────────────────────────────────

export interface ValueCtx {
  actor: EntityId;
  target?: EntityId;
  weaponDice?: string;
  attackAbility?: Ability;
  slotLevel?: number;
}

/** Кость ресурса (`superiorityDice` → `1d8`). */
export function resourceDie(content: ContentBundle, res: string): string {
  const die = content.resources[res]?.die;
  return typeof die === 'string' ? `1${die}` : '1d6';
}

/** Раскладка выражения на кости и плоский бонус (для крита и частей урона). */
function splitValue(d: Draft, expr: ValueExpr, v: ValueCtx): { dice: string[]; flat: number } {
  return splitDice(d.s, d.content, expr, v);
}

/** Раскладка выражения на кости и плоский бонус (без бросков; превью урона тоже его использует). */
export function splitDice(
  s: GameState,
  content: ContentBundle,
  expr: ValueExpr,
  v: ValueCtx,
): { dice: string[]; flat: number } {
  const out = { dice: [] as string[], flat: 0 };
  const walk = (e: ValueExpr) => {
    if (typeof e === 'number') out.flat += e;
    else if ('dice' in e) out.dice.push(e.dice);
    else if ('weaponDamage' in e) out.dice.push(v.weaponDice ?? '1');
    else if ('resourceDie' in e) out.dice.push(resourceDie(content, e.resourceDie));
    else if ('sum' in e) e.sum.forEach(walk);
    else
      out.flat += evaluateValue(e, {
        state: s,
        content,
        roles: { self: v.actor, ...(v.target ? { target: v.target } : {}) },
        ...(v.attackAbility ? { attackAbility: v.attackAbility } : {}),
        ...(v.slotLevel ? { slotLevel: v.slotLevel } : {}),
      });
  };
  walk(expr);
  return out;
}

const doubleDice = (dice: string) => dice.replace(/^(\d+)d/, (_, n: string) => `${Number(n) * 2}d`);

function rollAmount(
  d: Draft,
  expr: ValueExpr,
  v: ValueCtx,
  crit: boolean,
  type: DamageType,
): { total: number; parts: DamagePart[] } {
  const { dice, flat } = splitValue(d, expr, v);
  const parts: DamagePart[] = [];
  let total = flat;
  dice.forEach((dd, i) => {
    const r = /d/.test(dd) ? rollDice(d.s.rng, crit ? doubleDice(dd) : dd) : { total: Number(dd), rolls: [] };
    total += r.total;
    parts.push({ dice: crit ? doubleDice(dd) : dd, rolls: r.rolls, bonus: i === 0 ? flat : 0, type });
  });
  if (parts.length === 0) parts.push({ dice: '', rolls: [], bonus: flat, type });
  return { total: Math.max(0, total), parts };
}

function defenseOf(d: Draft, who: EntityId, type: DamageType): 'resist' | 'immune' | 'vulnerable' | undefined {
  let level: 'resist' | 'immune' | 'vulnerable' | undefined;
  for (const { mod } of collectModifiers(d.s, who, d.content)) {
    if (mod.m !== 'resistance' || (mod.types !== 'all' && !mod.types.includes(type))) continue;
    if (mod.level === 'immune' || (mod.level === 'resist' && level !== 'immune') || !level) level = mod.level;
  }
  return level;
}

export function endConcentration(d: Draft, who: EntityId): void {
  const c = d.s.entities[who];
  if (!c?.concentration) return;
  const actionId = c.concentration.actionId;
  for (const e of Object.values(d.s.entities)) {
    for (const st of e.statuses.filter((x) => x.concentrationOf === who)) removeStatus(d, e.id, st.id);
  }
  delete c.concentration;
  d.emit({ t: 'concentration', who, op: 'end', actionId });
}

function dealDamage(
  d: Draft,
  targetId: EntityId,
  source: EntityId | undefined,
  raw: number,
  type: DamageType,
  crit: boolean,
  parts: DamagePart[],
): void {
  const t = d.s.entities[targetId];
  if (!t || t.life.state === 'dead') return;
  const def = defenseOf(d, targetId, type);
  let amount = raw;
  if (def === 'immune') amount = 0;
  else if (def === 'resist') amount = Math.floor(raw / 2);
  else if (def === 'vulnerable') amount = raw * 2;
  d.emit({
    t: 'damage',
    target: targetId,
    ...(source ? { source } : {}),
    amount,
    type,
    crit,
    parts,
    ...(def ? { resisted: def } : {}),
  });
  const fromTemp = Math.min(t.hp.temp, amount);
  t.hp.temp -= fromTemp;
  t.hp.current = Math.max(0, t.hp.current - (amount - fromTemp));
  if (t.hp.current === 0) {
    t.life.state = t.faction === 'party' ? 'downed' : 'dead';
    d.emit({ t: 'life', who: targetId, state: t.life.state });
    endConcentration(d, targetId);
    return;
  }
  if (t.concentration && amount > 0) {
    const r = roll(d, {
      kind: 'concentration',
      who: targetId,
      target: { kind: 'DC', value: Math.min(30, Math.max(10, Math.floor(amount / 2))) },
    });
    if (!hit(r)) endConcentration(d, targetId);
  }
}

function heal(d: Draft, targetId: EntityId, amount: number): void {
  const t = d.s.entities[targetId];
  if (!t || t.life.state === 'dead') return;
  const real = Math.min(amount, t.hp.max - t.hp.current);
  t.hp.current += real;
  d.emit({ t: 'healed', target: targetId, amount: real });
  if (t.life.state !== 'alive' && t.hp.current > 0) {
    t.life = { state: 'alive', deathSaves: { s: 0, f: 0 } };
    d.emit({ t: 'life', who: targetId, state: 'alive' });
  }
}

function instanceDuration(spec: DurationSpec | undefined, actor: EntityId, target: EntityId): InstanceDuration {
  if (!spec || spec === 'instant') return 'permanent';
  if (typeof spec === 'object' && 'until' in spec) {
    const whose = spec.whose === 'target' ? target : actor;
    return { until: spec.until, whose, which: spec.which };
  }
  return spec;
}

export function applyStatus(
  d: Draft,
  targetId: EntityId,
  statusId: StatusId,
  source: EntityId,
  duration: InstanceDuration,
  concentrationOf?: EntityId,
): string {
  const t = creatureOf(d.s, targetId);
  const id = `st${d.s.seq + 1}`;
  t.statuses.push({
    id,
    statusId,
    sourceId: source,
    appliedSeq: d.s.seq + 1,
    duration,
    ...(concentrationOf ? { concentrationOf } : {}),
  });
  d.emit({ t: 'statusApplied', target: targetId, statusId, instanceId: id });
  return id;
}

export function removeStatus(d: Draft, targetId: EntityId, instanceId: string): void {
  const t = d.s.entities[targetId];
  const i = t?.statuses.findIndex((x) => x.id === instanceId) ?? -1;
  if (!t || i < 0) return;
  const [st] = t.statuses.splice(i, 1);
  if (st) d.emit({ t: 'statusRemoved', target: targetId, statusId: st.statusId, instanceId });
}

// ─── Действия ────────────────────────────────────────────────────────────────

interface Cast {
  actor: Creature;
  def: ActionDef;
  slotLevel?: number;
  concentration: boolean;
  /** Статусы, наложенные этим действием (для концентрации). */
  statusIds: string[];
}

function runEffects(
  d: Draft,
  cast: Cast,
  effects: Effect[] | undefined,
  targetId: EntityId,
  v: ValueCtx,
  crit: boolean,
  scale = 1,
): void {
  for (const e of effects ?? []) {
    if (e.e === 'damage') {
      const type: DamageType =
        e.type === 'weapon'
          ? (weaponOf(d.s, cast.actor, attackKindOf(cast.def) ?? 'meleeWeapon', d.content)?.weapon?.damageType ??
            'bludgeoning')
          : e.type;
      const amt = rollAmount(d, e.amount, v, crit, type);
      const sneak = sneakAttack(d, cast, targetId, crit);
      if (sneak) {
        amt.parts.push(sneak);
        amt.total += sneak.rolls.reduce((a, b) => a + b, 0);
      }
      dealDamage(
        d,
        e.to === 'self' ? cast.actor.id : targetId,
        cast.actor.id,
        Math.floor(amt.total * scale),
        type,
        crit,
        amt.parts,
      );
    } else if (e.e === 'heal') {
      let amount = rollAmount(d, e.amount, v, false, 'radiant').total;
      if (cast.def.spell && cast.actor.features.includes('discipleOfLife')) amount += 2 + (cast.slotLevel ?? 1);
      heal(d, e.to === 'self' ? cast.actor.id : targetId, amount);
    } else if (e.e === 'applyStatus') {
      const to = e.to === 'self' ? cast.actor.id : targetId;
      const target = d.s.entities[to];
      if (!target || target.life.state === 'dead') continue;
      if (e.status === 'prone' && (target.size === 'large' || target.size === 'huge' || target.size === 'gargantuan'))
        continue;
      const conc = e.duration === 'concentration' || cast.concentration;
      const id = applyStatus(
        d,
        to,
        e.status,
        cast.actor.id,
        instanceDuration(e.duration, cast.actor.id, to),
        conc ? cast.actor.id : undefined,
      );
      if (conc) cast.statusIds.push(id);
    } else if (e.e === 'save') {
      const dc = dcOf(d.s, cast.actor.id, e.dc, d.content);
      const r = roll(d, { kind: 'save', who: targetId, ability: e.ability, target: { kind: 'DC', value: dc } });
      runEffects(d, cast, hit(r) ? e.onSuccess : e.onFail, targetId, v, false);
    }
  }
}

/** Скрытая атака (упрощённо: раз в действие, при преимуществе или союзнике рядом с целью). */
function sneakAttack(d: Draft, cast: Cast, targetId: EntityId, crit: boolean): DamagePart | undefined {
  const a = cast.actor;
  if (!a.features.includes('sneakAttack') || !attackKindOf(cast.def)?.endsWith('Weapon')) return undefined;
  const w = weaponOf(d.s, a, attackKindOf(cast.def) ?? 'meleeWeapon', d.content)?.weapon;
  if (!w || (w.range !== 'ranged' && !w.properties.includes('finesse'))) return undefined;
  const target = d.s.entities[targetId];
  const last = [...d.events].reverse().find((e) => e.t === 'roll');
  const adv = last?.t === 'roll' && last.roll.mode === 'advantage';
  const ally = Object.values(d.s.entities).some(
    (e) =>
      e.id !== a.id &&
      e.faction === a.faction &&
      isAlive(e) &&
      target &&
      dist(e.pos, target.pos) <= REACH_M + BODY_SLACK,
  );
  if (!adv && !ally) return undefined;
  const level = a.classes.find((c) => c.classId === 'rogue')?.level ?? 1;
  const dice = `${Math.ceil(level / 2) * (crit ? 2 : 1)}d6`;
  const r = rollDice(d.s.rng, dice);
  return { dice, rolls: r.rolls, bonus: 0, type: w.damageType };
}

function attackOnce(
  d: Draft,
  cast: Cast,
  kind: AttackKind,
  targetId: EntityId,
  onHit: Effect[] | undefined,
  extraMods: RollBreakdown['mods'] = [],
): void {
  const a = cast.actor;
  const target = creatureOf(d.s, targetId);
  const cover = coverBetween(d.ctx.map, a.pos, target.pos);
  const ac = queries.ac(d.s, targetId, d.content) + COVER_AC[cover];
  const high = d.s.houseRules.highGroundAdvantage && heightDelta(a.pos, target.pos) >= HIGH_GROUND_MIN_DELTA;
  const ranged = kind === 'rangedWeapon' || kind === 'rangedSpell';
  const range = actionRange(d.s, a, cast.def, d.content);
  const long = ranged && dist(a.pos, target.pos) > range.normal + EPS && cast.def.id === 'rangedAttack';
  const r = roll(d, {
    kind: 'attack',
    who: a.id,
    against: targetId,
    attack: { kind },
    target: { kind: 'AC', value: ac },
    ...(high ? { advantage: true } : {}),
    ...(long ? { disadvantage: true } : {}),
    mods: extraMods,
  });
  if (!hit(r)) return;
  const w = weaponOf(d.s, a, kind, d.content)?.weapon;
  const attackAbility = attackAbilityOf(d.s, a, kind, d.content);
  runEffects(
    d,
    cast,
    onHit,
    targetId,
    { actor: a.id, target: targetId, ...(w ? { weaponDice: w.damage } : {}), attackAbility },
    r.outcome === 'critSuccess',
  );
  if (w?.mastery === 'sap' && a.features.includes('weaponMastery') && d.s.entities[targetId]?.life.state === 'alive') {
    applyStatus(d, targetId, 'sapped', a.id, { until: 'startOfTurn', whose: a.id, which: 'next' });
  }
}

/** Характеристика атаки оружием: дальнобойное — Лов, фехтовальное — лучшее из Сил/Лов, иначе Сил. */
export function attackAbilityOf(s: GameState, a: Creature, kind: AttackKind, content: ContentBundle): Ability {
  const w = weaponOf(s, a, kind, content)?.weapon;
  if (w?.range === 'ranged') return 'dex';
  return w?.properties.includes('finesse') && a.abilities.dex > a.abilities.str ? 'dex' : 'str';
}

function spend(d: Draft, a: Creature, def: ActionDef, slotLevel: number | undefined): number | undefined {
  let usedSlot: number | undefined;
  for (const cost of def.costs ?? []) {
    if (cost.res === 'spellSlot') {
      const min = def.spell?.level ?? 1;
      const slots = spellSlotsOf(a);
      const level = slotLevel ?? slots.findIndex((n, i) => i + 1 >= min && n > 0) + 1;
      const r = a.resources.spellSlot;
      if (!r?.byLevel) return reject('noSpellSlot');
      r.byLevel[level - 1] = (r.byLevel[level - 1] ?? 0) - 1;
      r.current -= 1;
      usedSlot = level;
      d.emit({ t: 'resource', who: a.id, res: 'spellSlot', delta: -1, level });
      if (d.s.combat) d.s.combat.turn.spellSlotSpentThisTurn = true;
    } else {
      const r = a.resources[cost.res];
      if (r) r.current -= cost.amount;
      d.emit({ t: 'resource', who: a.id, res: cost.res, delta: -cost.amount });
    }
  }
  return usedSlot;
}

/** Эффекты «на мир»: телепорт к точке, поверхность в точке. Возвращает `false`, если эффект не мировой. */
function worldEffect(d: Draft, a: Creature, e: Effect, plan: TargetPlan): boolean {
  if (e.e === 'move' && (e.kind === 'teleport' || e.kind === 'jump')) {
    const to = { ...plan.origin };
    d.emit({ t: 'moved', actor: a.id, path: [{ ...a.pos }, to], kind: e.kind, cost: 0 });
    a.pos = to;
    return true;
  }
  if (e.e === 'hazard' && e.op === 'create') {
    const hz = { id: `hz${d.s.seq + 1}`, hazard: e.hazard, center: { ...plan.origin }, radius: toMeters(e.radius) };
    d.s.hazards.push(hz);
    d.emit({ t: 'hazard', op: 'created', hazard: hz });
    return true;
  }
  return false;
}

function useAction(d: Draft, cmd: Extract<Command, { t: 'useAction' }>): void {
  const a = creatureOf(d.s, cmd.actor);
  const def = d.content.actions[cmd.action] ?? reject('unknownAction', { action: cmd.action });
  if (!a.actions.includes(def.id)) {
    const fromItem =
      cmd.itemId &&
      a.inventory.includes(cmd.itemId) &&
      d.content.items[d.s.items[cmd.itemId]?.defId ?? '']?.use?.action === def.id;
    if (!fromItem) reject('notKnown', { action: def.id });
  }
  const reasons = actionReasons(d.s, a.id, def.id, d.content, cmd.slotLevel);
  if (reasons.length) throw new Rejection(reasons);
  const plan = planTargets(d.s, a.id, def, cmd.targets, d.ctx);
  if (plan.reasons.length) throw new Rejection(plan.reasons);

  d.emit({
    t: 'actionDeclared',
    actor: a.id,
    action: def.id,
    targets: cmd.targets,
    ...(cmd.slotLevel ? { slotLevel: cmd.slotLevel } : {}),
  });
  const turn = d.s.combat?.turn;
  if (turn && turn.actorId === a.id) {
    if (def.economy === 'action') turn.actionUsed += 1;
    if (def.economy === 'bonus') turn.bonusUsed = true;
  }
  const slotLevel = spend(d, a, def, cmd.slotLevel);
  if (cmd.itemId && d.content.items[d.s.items[cmd.itemId]?.defId ?? '']?.use?.consume) {
    a.inventory = a.inventory.filter((x) => x !== cmd.itemId);
    delete d.s.items[cmd.itemId];
  }
  const concentration = def.spell?.concentration === true;
  if (concentration) endConcentration(d, a.id);
  const cast: Cast = { actor: a, def, concentration, statusIds: [], ...(slotLevel ? { slotLevel } : {}) };
  const v: ValueCtx = { actor: a.id, ...(slotLevel ? { slotLevel } : {}) };
  const res = def.resolution;

  if (def.id === 'dash' || def.id === 'cunningDash') {
    if (turn) turn.movementLeft += speedOf(d.s, a.id, d.content);
  } else if (def.id === 'actionSurge') {
    if (turn) turn.actionUsed -= 1;
  } else if (def.id === 'multiattack') {
    const target = plan.targets[0] ?? reject('noTarget');
    const near = dist(a.pos, creatureOf(d.s, target).pos) <= REACH_M + BODY_SLACK;
    const kind: AttackKind = near || !weaponOf(d.s, a, 'rangedWeapon', d.content) ? 'meleeWeapon' : 'rangedWeapon';
    const strike = d.content.actions[kind === 'meleeWeapon' ? 'meleeAttack' : 'rangedAttack'];
    for (let i = 0; i < 2; i++) attackOnce(d, { ...cast, def: strike ?? def }, kind, target, strike?.outcomes.onHit);
  } else if (res.kind === 'attack') {
    const extra =
      def.id === 'precisionAttack'
        ? (() => {
            const r = rollDice(d.s.rng, resourceDie(d.content, 'superiorityDice'));
            return [{ label: def.name, value: r.total, dice: resourceDie(d.content, 'superiorityDice') }];
          })()
        : [];
    for (const target of plan.targets) attackOnce(d, cast, res.attack, target, def.outcomes.onHit, extra);
  } else if (res.kind === 'save') {
    const dc = dcOf(d.s, a.id, res.dc, d.content);
    // 2024: урон области бросается один раз для всех целей.
    const dmg = def.outcomes.onSaveFail?.find((e) => e.e === 'damage');
    const rolled =
      dmg?.e === 'damage'
        ? rollAmount(d, dmg.amount, v, false, dmg.type === 'weapon' ? 'bludgeoning' : dmg.type)
        : undefined;
    for (const e of def.outcomes.always ?? [])
      if (!worldEffect(d, a, e, plan)) runEffects(d, cast, [e], a.id, v, false);
    for (const target of plan.targets) {
      const r = roll(d, { kind: 'save', who: target, ability: res.ability, target: { kind: 'DC', value: dc } });
      const ok = hit(r);
      if (rolled && dmg?.e === 'damage' && (!ok || def.outcomes.onSaveSuccess === 'half')) {
        const type = dmg.type === 'weapon' ? 'bludgeoning' : dmg.type;
        dealDamage(d, target, a.id, ok ? Math.floor(rolled.total / 2) : rolled.total, type, false, rolled.parts);
      }
      const rest = (
        ok
          ? Array.isArray(def.outcomes.onSaveSuccess)
            ? def.outcomes.onSaveSuccess
            : []
          : (def.outcomes.onSaveFail ?? [])
      ).filter((e) => e.e !== 'damage');
      runEffects(d, cast, rest, target, { ...v, target }, false);
    }
  } else {
    for (const e of def.outcomes.always ?? []) {
      if (worldEffect(d, a, e, plan)) continue;
      const targets = plan.targets.length ? plan.targets : [a.id];
      for (const target of targets) runEffects(d, cast, [e], target, { ...v, target }, false);
    }
  }
  if (concentration && cast.statusIds.length > 0) {
    a.concentration = { actionId: def.id, statusIds: cast.statusIds };
    d.emit({ t: 'concentration', who: a.id, op: 'start', actionId: def.id });
  }
}

// ─── Движение ────────────────────────────────────────────────────────────────

/** Место строя за лидером: слева-сзади, справа-сзади, сзади (локальные x — вправо, z — вперёд). */
const FORMATION: [number, number][] = [
  [-1.25, -1.25],
  [1.25, -1.25],
  [0, -2.5],
];

const snap = (v: number) => Math.floor(v / 0.5) * 0.5 + 0.25;

function freeSpot(d: Draft, want: Vec3, taken: Vec3[]): Vec3 | undefined {
  for (let ring = 0; ring <= 4; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const p = { x: snap(want.x) + dx * 0.5, y: 0, z: snap(want.z) + dz * 0.5 };
        if (taken.some((t) => dist(t, p) < 1)) continue;
        if (!findPath(d.ctx.map, p, p, { radius: NAV_RADIUS })) continue;
        return { ...p, y: groundHeightAt(d.ctx.map, p.x, p.z) };
      }
    }
  }
  return undefined;
}

export interface PathPlan {
  points: Vec3[];
  length: number;
  cost: number;
}

/** Путь существа (другие существа мешают только в бою). */
export function planPath(s: GameState, actorId: EntityId, dest: Vec3, map: CompiledMap): PathPlan | null {
  const c = s.entities[actorId];
  if (!c) return null;
  const blockedBy =
    s.mode === 'combat'
      ? Object.values(s.entities)
          .filter((e) => e.id !== actorId && e.life.state !== 'dead')
          .map((e) => e.pos)
      : [];
  const p = findPath(map, c.pos, dest, { radius: NAV_RADIUS, blockedBy });
  if (!p) return null;
  return {
    points: p.points,
    length: p.length,
    cost: pathCost(map, p.points, { difficult: (q) => isDifficultTerrain(map, q) }),
  };
}

function facingAlong(a: Vec3, b: Vec3, fallback: number): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return Math.hypot(dx, dz) < EPS ? fallback : Math.atan2(dx, dz);
}

function moveOne(d: Draft, c: Creature, dest: Vec3, combat: boolean): void {
  const p = planPath(d.s, c.id, dest, d.ctx.map) ?? reject('noPath');
  const turn = d.s.combat?.turn;
  if (combat && turn) {
    if (p.cost > turn.movementLeft + EPS)
      reject('notEnoughMovement', { need: round2(p.cost), left: round2(turn.movementLeft) });
    turn.movementLeft = round2(turn.movementLeft - p.cost);
  }
  const last = p.points[p.points.length - 1] ?? c.pos;
  const prev = p.points[p.points.length - 2] ?? c.pos;
  d.emit({ t: 'moved', actor: c.id, path: p.points, kind: 'walk', cost: round2(p.cost) });
  c.facing = facingAlong(prev, last, c.facing);
  c.pos = { ...last };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function moveTo(d: Draft, cmd: Extract<Command, { t: 'moveTo' }>): void {
  const c = creatureOf(d.s, cmd.actor);
  if (!isAlive(c)) reject('incapacitated');
  if (d.s.mode === 'dialogue') reject('inDialogue');
  if (d.s.mode === 'combat') {
    if (d.s.combat?.turn.actorId !== c.id) reject('notYourTurn');
    moveOne(d, c, cmd.dest, true);
    return;
  }
  moveOne(d, c, cmd.dest, false);
  const group = d.s.party.groups.find((g) => g.includes(c.id)) ?? [];
  if (cmd.group === false || group.length < 2) return;
  const taken = [c.pos];
  FORMATION.slice(0, group.length - 1).forEach(([lx, lz], i) => {
    const id = group.filter((x) => x !== c.id)[i];
    const f = id ? d.s.entities[id] : undefined;
    if (!f || !isAlive(f)) return;
    const want = {
      x: c.pos.x + lx * Math.cos(c.facing) + lz * Math.sin(c.facing),
      y: 0,
      z: c.pos.z - lx * Math.sin(c.facing) + lz * Math.cos(c.facing),
    };
    const spot = freeSpot(d, want, taken);
    if (!spot) return;
    taken.push(spot);
    try {
      moveOne(d, f, spot, false);
      f.facing = c.facing;
    } catch (e) {
      if (!(e instanceof Rejection)) throw e;
    }
  });
}

// ─── Ход и бой ───────────────────────────────────────────────────────────────

function startTurn(d: Draft, id: EntityId): void {
  const cs = d.s.combat;
  if (!cs) return;
  cs.turn = {
    actorId: id,
    movementLeft: speedOf(d.s, id, d.content),
    actionUsed: 0,
    bonusUsed: false,
    reactionUsed: { ...cs.turn.reactionUsed },
    attacksLeft: 1,
    spellSlotSpentThisTurn: false,
  };
  delete cs.turn.reactionUsed[id];
  d.emit({ t: 'turnStarted', actor: id });
  for (const e of Object.values(d.s.entities)) {
    for (const st of [...e.statuses]) {
      const du = st.duration;
      if (typeof du === 'object' && 'until' in du && du.until === 'startOfTurn' && du.whose === id)
        removeStatus(d, e.id, st.id);
    }
  }
}

function endTurn(d: Draft, cmd: Extract<Command, { t: 'endTurn' }>): void {
  const cs = d.s.combat ?? reject('notInCombat');
  if (cs.turn.actorId !== cmd.actor) reject('notYourTurn');
  d.emit({ t: 'turnEnded', actor: cmd.actor });
  for (const e of Object.values(d.s.entities)) {
    for (const st of [...e.statuses]) {
      const du = st.duration;
      if (
        typeof du === 'object' &&
        'until' in du &&
        du.until === 'endOfTurn' &&
        du.whose === cmd.actor &&
        du.which === 'current'
      ) {
        removeStatus(d, e.id, st.id);
      }
    }
  }
  const n = cs.order.length;
  for (let step = 1; step <= n; step++) {
    const i = (cs.index + step) % n;
    const id = cs.order[i]?.entityId;
    const c = id ? d.s.entities[id] : undefined;
    if (!id || !c || c.life.state === 'dead') continue;
    if (i <= cs.index) {
      cs.round += 1;
      d.emit({ t: 'roundStarted', round: cs.round });
    }
    cs.index = i;
    startTurn(d, id);
    return;
  }
}

/** Начать бой: засадные спавны появляются, инициатива (засада — преимущество врагам), первый ход. */
export function startCombat(d: Draft, encounter: string, ambush: boolean): void {
  const map = d.ctx.map;
  if (encounter === 'full') {
    for (const sp of map.def.spawns.filter((x) => x.hidden && !d.s.entities[x.id])) {
      d.s.entities[sp.id] = spawnCreature(d.s, d.content, sp, 'ai');
      d.emit({ t: 'flag', key: `spawned.${sp.id}`, value: true });
    }
  }
  const fighters = Object.values(d.s.entities).filter(
    (c) => isAlive(c) && (c.faction === 'party' || c.faction === 'hostile'),
  );
  const rolls = fighters.map((c) => {
    const r = forced(
      d,
      d20Test(
        d.s,
        { kind: 'initiative', who: c.id, ...(ambush && c.faction === 'hostile' ? { advantage: true } : {}) },
        d.content,
      ),
    );
    return { c, r };
  });
  const order = rolls
    .map(({ c, r }, i) => ({ entityId: c.id, initiative: r.total, tiebreak: c.abilities.dex * 100 - i }))
    .sort((a, b) => b.initiative - a.initiative || b.tiebreak - a.tiebreak);
  d.s.mode = 'combat';
  const first = order[0]?.entityId ?? reject('noCombatants');
  d.s.combat = {
    round: 1,
    order,
    index: 0,
    turn: {
      actorId: first,
      movementLeft: 0,
      actionUsed: 0,
      bonusUsed: false,
      reactionUsed: {},
      attacksLeft: 1,
      spellSlotSpentThisTurn: false,
    },
  };
  d.emit({ t: 'combatStarted', order });
  for (const { r } of rolls) d.emit({ t: 'roll', roll: r });
  d.emit({ t: 'roundStarted', round: 1 });
  startTurn(d, first);
}

// ─── Диалоги ─────────────────────────────────────────────────────────────────

function dialogueDef(d: Draft): DialogueDef {
  const dlg = d.s.dialogue ?? reject('notInDialogue');
  return d.content.dialogues[dlg.dialogueId] ?? reject('unknownDialogue');
}

function storyEffects(d: Draft, effects: StoryEffect[] | undefined): void {
  for (const e of effects ?? []) {
    if (e.e === 'setFlag') {
      d.s.flags[e.flag] = e.value;
      d.emit({ t: 'flag', key: e.flag, value: e.value });
    } else if (e.e === 'removeEntity') {
      if (!d.s.entities[e.entity]) continue;
      delete d.s.entities[e.entity];
      d.emit({ t: 'flag', key: `left.${e.entity}`, value: true });
    } else if (e.e === 'xp') {
      d.s.xp += e.amount;
      d.emit({ t: 'xp', amount: e.amount, total: d.s.xp });
    } else if (e.e === 'endScene') {
      d.s.mode = 'ended';
      d.emit({ t: 'sceneEnded', outcome: e.outcome });
    } else if (e.e === 'startCombat') {
      startCombat(d, e.encounter, e.ambush === true);
    }
  }
}

export function startDialogue(d: Draft, dialogueId: string, actor: EntityId, npc?: EntityId): void {
  const def = d.content.dialogues[dialogueId] ?? reject('unknownDialogue');
  d.s.mode = 'dialogue';
  d.s.dialogue = { dialogueId, nodeId: def.start, actor, ...(npc ? { npc } : {}) };
  d.emit({ t: 'dialogue', op: 'start', dialogueId, nodeId: def.start });
  enterNode(d, def.start);
}

function enterNode(d: Draft, start: string): void {
  const def = dialogueDef(d);
  let nodeId = start;
  for (let guard = 0; guard < 32; guard++) {
    const dlg = d.s.dialogue ?? reject('notInDialogue');
    const node = def.nodes[nodeId] ?? reject('unknownNode', { node: nodeId });
    dlg.nodeId = nodeId;
    const base = { t: 'dialogue' as const, dialogueId: def.id, nodeId };
    switch (node.kind) {
      case 'line':
        d.emit({ ...base, op: 'line', payload: { speaker: node.speaker, text: node.text } });
        return;
      case 'choice':
        d.emit({ ...base, op: 'choices', payload: { options: node.options.map((o) => o.id) } });
        return;
      case 'check': {
        const who = dialogueRoller(d.s, d.content, dlg.actor, node);
        const dc = dcOf(d.s, who, node.dc, d.content);
        const r = roll(d, {
          kind: 'check',
          who,
          ability: node.ability,
          ...(node.skill ? { skill: node.skill } : {}),
          target: { kind: 'DC', value: dc },
        });
        dlg.lastCheck = { nodeId, roll: r, rerolled: false };
        d.emit({ ...base, op: 'checkResult', payload: { success: hit(r) } });
        return;
      }
      case 'effect':
        storyEffects(d, node.effects);
        nodeId = node.next;
        break;
      case 'end': {
        d.emit({ ...base, op: 'end' });
        delete d.s.dialogue;
        d.s.mode = 'exploration';
        storyEffects(d, node.effects);
        return;
      }
    }
  }
}

function dialogueContinue(d: Draft): void {
  const def = dialogueDef(d);
  const dlg = d.s.dialogue ?? reject('notInDialogue');
  const node = def.nodes[dlg.nodeId];
  if (node?.kind === 'line') enterNode(d, node.next);
  else if (node?.kind === 'check' && dlg.lastCheck?.nodeId === dlg.nodeId) {
    const ok = hit(dlg.lastCheck.roll);
    delete dlg.lastCheck;
    enterNode(d, ok ? node.onSuccess : node.onFail);
  } else reject('nothingToContinue');
}

function useInspiration(d: Draft): void {
  const dlg = d.s.dialogue ?? reject('notInDialogue');
  const last = dlg.lastCheck ?? reject('noRollToReroll');
  if (last.rerolled) reject('alreadyRerolled');
  const who = last.roll.who;
  const insp = d.s.entities[who]?.resources.heroicInspiration;
  if (!insp || insp.current < 1) reject('noInspiration');
  if (insp) insp.current -= 1;
  d.emit({ t: 'resource', who, res: 'heroicInspiration', delta: -1 });
  const r = roll(d, {
    kind: 'check',
    who,
    ...(last.roll.ability ? { ability: last.roll.ability } : {}),
    ...(last.roll.skill ? { skill: last.roll.skill } : {}),
    ...(last.roll.target ? { target: last.roll.target } : {}),
  });
  dlg.lastCheck = { nodeId: last.nodeId, roll: r, rerolled: true };
  d.emit({
    t: 'dialogue',
    op: 'checkResult',
    dialogueId: dlg.dialogueId,
    nodeId: last.nodeId,
    payload: { success: hit(r), rerolled: true },
  });
}

// ─── Мир: зоны, предметы, взаимодействие ────────────────────────────────────

function triggerZone(d: Draft, cmd: Extract<Command, { t: 'triggerZone' }>): void {
  const key = `zone.${cmd.zoneId}`;
  if (d.s.flags[key]) reject('alreadyTriggered');
  if (d.s.mode !== 'exploration') reject('busy');
  d.s.flags[key] = true;
  d.emit({ t: 'flag', key, value: true });
  if (cmd.zoneId === 'leaderConfrontation') {
    const corvin = d.s.entities.corvin;
    if (corvin && isAlive(corvin)) {
      // Главарь выходит в проём арки навстречу отряду.
      moveOne(d, corvin, { x: 16.25, y: 0, z: 18.25 }, false);
      corvin.facing = Math.PI;
    }
    startDialogue(d, 'deserter_leader', d.s.party.leader, 'corvin');
  }
}

export function hasItemDef(s: GameState, c: Creature, defId: string): boolean {
  return c.inventory.some((id) => s.items[id]?.defId === defId);
}

function interact(d: Draft, cmd: Extract<Command, { t: 'interact' }>): void {
  const a = creatureOf(d.s, cmd.actor);
  if (d.s.mode !== 'exploration') reject('busy');
  if ('entity' in cmd.target) {
    const npc = creatureOf(d.s, cmd.target.entity);
    if (dist(a.pos, npc.pos) > 4 + EPS) reject('tooFar');
    if (cmd.verb !== 'talk' || npc.id !== 'horven') reject('cannotInteract');
    startDialogue(d, 'proctor_intro', a.id, npc.id);
    return;
  }
  const propId = cmd.target.prop;
  const prop = d.ctx.map.def.props.find((p) => p.id === propId) ?? reject('noProp');
  d.s.props[propId] ??= { ...(prop.state ?? {}) };
  const st = d.s.props[propId];
  if (dist(a.pos, prop.pos) > 2.5 + EPS || Math.abs(a.pos.y - prop.pos.y) > 1) reject('tooFar');
  if (cmd.verb === 'open') {
    const hasKey = a.inventory.some((id) => d.content.items[d.s.items[id]?.defId ?? '']?.key?.props.includes(propId));
    if (st.locked && !hasKey) reject('locked');
    const change = { locked: false, open: true };
    Object.assign(st, change);
    d.emit({ t: 'prop', prop: propId, change, fx: 'open' });
  } else if (cmd.verb === 'pickLock') {
    if (!st.locked) reject('notLocked');
    if (!hasItemDef(d.s, a, 'thievesTools')) reject('noTools');
    const r = roll(d, {
      kind: 'check',
      who: a.id,
      ability: 'dex',
      skill: 'sleightOfHand',
      target: { kind: 'DC', value: prop.lockDc ?? 10 },
    });
    if (hit(r)) {
      const change = { locked: false, open: true };
      Object.assign(st, change);
      d.emit({ t: 'prop', prop: propId, change, fx: 'unlock' });
    }
  } else reject('cannotInteract');
}

function transferItem(d: Draft, cmd: Extract<Command, { t: 'transferItem' }>): void {
  const to = creatureOf(d.s, cmd.to);
  if (!d.s.items[cmd.itemId]) reject('noItem');
  if (typeof cmd.from === 'string') {
    const from = creatureOf(d.s, cmd.from);
    const slot = (Object.keys(from.equipment) as (keyof Creature['equipment'])[]).find(
      (k) => from.equipment[k] === cmd.itemId,
    );
    if (slot) delete from.equipment[slot];
    else if (from.inventory.includes(cmd.itemId)) from.inventory = from.inventory.filter((x) => x !== cmd.itemId);
    else reject('noItem');
  } else {
    const st = d.s.props[cmd.from.prop];
    if (!st?.lootIds?.includes(cmd.itemId)) reject('noItem');
    if (st?.locked) reject('locked');
    if (st?.lootIds) st.lootIds = st.lootIds.filter((x) => x !== cmd.itemId);
  }
  to.inventory.push(cmd.itemId);
  d.emit({ t: 'item', op: 'transferred', who: to.id, itemId: cmd.itemId });
}

function equip(d: Draft, cmd: Extract<Command, { t: 'equip' }>): void {
  const a = creatureOf(d.s, cmd.actor);
  if (d.s.mode === 'combat') reject('inCombat');
  if (!a.inventory.includes(cmd.itemId)) reject('noItem');
  const def = d.content.items[d.s.items[cmd.itemId]?.defId ?? ''] ?? reject('noItem');
  if (!def.slots?.includes(cmd.slot)) reject('wrongSlot');
  const old = a.equipment[cmd.slot];
  if (old) {
    delete a.equipment[cmd.slot];
    a.inventory.push(old);
    d.emit({ t: 'item', op: 'unequipped', who: a.id, itemId: old, slot: cmd.slot });
  }
  a.inventory = a.inventory.filter((x) => x !== cmd.itemId);
  a.equipment[cmd.slot] = cmd.itemId;
  d.emit({ t: 'item', op: 'equipped', who: a.id, itemId: cmd.itemId, slot: cmd.slot });
}

function unequip(d: Draft, cmd: Extract<Command, { t: 'unequip' }>): void {
  const a = creatureOf(d.s, cmd.actor);
  const id = a.equipment[cmd.slot] ?? reject('noItem');
  delete a.equipment[cmd.slot];
  a.inventory.push(id);
  d.emit({ t: 'item', op: 'unequipped', who: a.id, itemId: id, slot: cmd.slot });
}

// ─── Вход ────────────────────────────────────────────────────────────────────

export function applyMockCommand(state: GameState, cmd: Command, ctx: MockCtx): CommandResult {
  if (cmd.t === 'levelUp') return applyCommand(state, cmd, ctx.content, ctx.map);
  const d = new Draft(structuredClone(state), ctx);
  try {
    switch (cmd.t) {
      case 'moveTo':
        moveTo(d, cmd);
        break;
      case 'stop': {
        const c = creatureOf(d.s, cmd.actor);
        c.pos = { ...cmd.at, y: groundHeightAt(ctx.map, cmd.at.x, cmd.at.z) };
        break;
      }
      case 'useAction':
        useAction(d, cmd);
        break;
      case 'endTurn':
        endTurn(d, cmd);
        break;
      case 'dialogueChoose': {
        const def = dialogueDef(d);
        const node = def.nodes[d.s.dialogue?.nodeId ?? ''];
        const opt = node?.kind === 'choice' ? node.options.find((o) => o.id === cmd.optionId) : undefined;
        if (!opt) reject('noOption');
        else enterNode(d, opt.next);
        break;
      }
      case 'dialogueContinue':
        dialogueContinue(d);
        break;
      case 'useInspiration':
        useInspiration(d);
        break;
      case 'triggerZone':
        triggerZone(d, cmd);
        break;
      case 'interact':
        interact(d, cmd);
        break;
      case 'transferItem':
        transferItem(d, cmd);
        break;
      case 'equip':
        equip(d, cmd);
        break;
      case 'unequip':
        unequip(d, cmd);
        break;
      case 'setGroups':
        d.s.party.groups = cmd.groups.map((g) => [...g]);
        break;
      case 'setLeader':
        if (!d.s.party.members.includes(cmd.actor)) reject('notInParty');
        d.s.party.leader = cmd.actor;
        break;
      case 'setReactionPolicy':
        creatureOf(d.s, cmd.actor).reactionPolicy[cmd.reaction] = cmd.policy;
        break;
      case 'reaction':
        reject('noPendingReaction');
    }
  } catch (e) {
    if (e instanceof Rejection) return { ok: false, reasons: e.reasons };
    throw e;
  }
  return { ok: true, state: d.s, events: d.events };
}

/** Генератор фикстур: выполнить и вернуть состояние (бросает при отказе). */
export function mustApply(state: GameState, cmd: Command, ctx: MockCtx): { state: GameState; events: GameEvent[] } {
  const r = applyMockCommand(state, cmd, ctx);
  if (!r.ok) throw new Error(`mock.rejected ${cmd.t}: ${r.reasons.map((x) => x.code).join(', ')}`);
  return r;
}

/**
 * Подход к цели для действия «издалека» (BG3: клик по цели вне дальности — подойти и ударить/выстрелить).
 * Ближайшая точка пути, откуда цель в дальности (рукопашная — досягаемость, дальняя — без помехи) и видна.
 */
export function approach(
  s: GameState,
  actorId: EntityId,
  def: ActionDef,
  targetId: EntityId,
  ctx: MockCtx,
): (PathPlan & { dest: Vec3 }) | null {
  const a = s.entities[actorId];
  const t = s.entities[targetId];
  if (!a || !t) return null;
  const range = actionRange(s, a, def, ctx.content);
  const need = range.long <= REACH_M + EPS ? range.long + BODY_SLACK - 0.05 : range.normal;
  const others = Object.values(s.entities).filter(
    (e) => e.id !== actorId && e.id !== targetId && e.life.state !== 'dead',
  );
  const path = findPath(ctx.map, a.pos, t.pos, { radius: NAV_RADIUS, blockedBy: others.map((e) => e.pos) });
  if (!path) return null;
  for (let i = 1; i < path.points.length; i++) {
    const p0 = path.points[i - 1] as Vec3;
    const p1 = path.points[i] as Vec3;
    const len = dist(p0, p1);
    for (let k = 0; k <= len; k += 0.25) {
      const f = len > 0 ? k / len : 1;
      const q = { x: snapHalf(p0.x + (p1.x - p0.x) * f), y: 0, z: snapHalf(p0.z + (p1.z - p0.z) * f) };
      q.y = groundHeightAt(ctx.map, q.x, q.z);
      if (dist(q, t.pos) > need || dist(q, t.pos) < 0.8) continue;
      if (others.some((e) => dist(e.pos, q) < 0.8) || !hasLineOfSight(ctx.map, q, t.pos)) continue;
      const plan = planPath(s, actorId, q, ctx.map);
      if (plan) return { ...plan, dest: q };
    }
  }
  return null;
}

const snapHalf = (v: number) => Math.floor(v / 0.5) * 0.5 + 0.25;
