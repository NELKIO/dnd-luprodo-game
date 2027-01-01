/**
 * Контекст исполнения эффектов (документ 11 §5).
 */
import type { EvalEvent } from '../conditions/evaluate';
import type { ValueContext } from '../math/values';
import type { WindowContext } from '../pipeline/session';
import type { ContentBundle, Effect } from '../types/content';
import type { Ability, DamageType, EntityId, Subject, Vec3 } from '../types/core';
import type { DamagePart, GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { GameState } from '../types/state';

type EffectOf<E extends Effect['e']> = Extract<Effect, { e: E }>;

/** Обработчик эффекта, которому нужен конвейер действий (A4): атака, действие, призыв, правка броска. */
export type PipelineHandler<E extends Effect['e']> = (
  draft: GameState,
  effect: EffectOf<E>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
) => void;

/** Брошенный урон одного эффекта `damage` (до сопротивлений). */
export interface DamagePacket {
  target: EntityId;
  source?: EntityId;
  type: DamageType;
  amount: number;
  crit: boolean;
  parts: DamagePart[];
}

/** Применение брошенного урона конвейером (A4: окна `beforeDamage`/`afterDamage`, триггеры урона). */
export type DamageHook = (
  draft: GameState,
  packet: DamagePacket,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
) => void;

/** Эффекты, которые ядро эффектов не исполняет само: без обработчика — ошибка `rules.error.effectNeedsPipeline`. */
export interface EffectHooks {
  session?: import('../pipeline/session').Session;
  afterRoll?: (draft: GameState, ctx: WindowContext, out: GameEvent[]) => void;
  attack?: PipelineHandler<'attack'>;
  useAction?: PipelineHandler<'useAction'>;
  summon?: PipelineHandler<'summon'>;
  adjustRoll?: PipelineHandler<'adjustRoll'>;
  /** Урон эффекта `damage`; без обработчика — `applyDamage` напрямую. */
  damage?: DamageHook;
}

export interface EffectContext {
  /** Per-cast budget shared by all Mass Heal recipients, never stored on a content definition. */
  healingPool?: { remaining: number; allocation?: Record<EntityId, number> };
  /**
   * Роли: `self` — владелец эффекта (заклинатель, атакующий, носитель статуса в его триггере), `target` — цель,
   * `source` — источник урона/статуса (если отличается от `self`, например наложивший горящий статус).
   */
  roles: Partial<Record<Subject, EntityId>>;
  /**
   * (A4) Кто наносит урон эффектами контекста, если это не `source`/`self`: в реакции роль `source` — действующий
   * события (цель Hellish Rebuke), а урон наносит реагирующий.
   */
  dealer?: EntityId;
  /** The reaction/status forcing a nested save can differ from the event that triggered it. */
  saveAction?: string;
  /** Mutable only within the reaction's own pipeline window. */
  window?: {
    acBonus?: number;
    disadvantage?: boolean;
    interrupted?: boolean;
    halveDamage?: boolean;
    reduceDamage?: number;
    damage?: number;
  };
  /** Данные события для `if` и `when` (атака, исход, действие). */
  event?: EvalEvent;
  /** Критическое попадание: кости урона бросаются дважды (кроме `crit: 'none'`). */
  crit?: boolean;
  /** Итог броска проверки характеристики действия (`abilityCheck`, например Скрытность для `hidden`). */
  checkTotal?: number;
  slotLevel?: number;
  /** Характеристика атаки — `{ abilityMod: 'attack' }`, Сл мастерства оружия. */
  attackAbility?: Ability;
  /** Кости урона оружия — `{ weaponDamage }`. */
  weaponDice?: { main?: string; off?: string };
  /** Тип урона оружия — для `type: 'weapon'`. */
  weaponDamageType?: DamageType;
  /** Чья концентрация держит статусы, наложенные `applyStatus` в этом контексте. */
  concentrationOf?: EntityId;
  /** Выбранная точка (телепорт, поверхность `at: 'point'`, центр `transform`). */
  point?: Vec3;
  /** Effective point-target range in meters, including variant and metamagic adjustments. */
  pointRange?: number;
  points?: Vec3[];
  /** Направление (стена/линия поверхности Wall of Fire и т.п.). */
  direction?: Vec3;
  /** Карта для принудительного перемещения (стены, уступы). */
  map?: CompiledMap;
  hooks?: EffectHooks;
}

/** Явный субъект должен быть привязан; без `s` — `fallback` (`'target'` → при отсутствии цели — `self`). */
export function subjectOf(ctx: EffectContext, s: Subject | undefined, fallback: 'target' | 'self'): EntityId {
  if (s !== undefined) {
    const id = ctx.roles[s];
    if (id === undefined) throw new Error(`rules.error.effectNoSubject: ${s}`);
    return id;
  }
  const id = fallback === 'target' ? (ctx.roles.target ?? ctx.roles.self) : ctx.roles.self;
  if (id === undefined) throw new Error(`rules.error.effectNoSubject: ${fallback}`);
  return id;
}

export function valueContext(draft: GameState, content: ContentBundle, ctx: EffectContext): ValueContext {
  return {
    state: draft,
    content,
    roles: ctx.roles,
    ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
    ...(ctx.attackAbility ? { attackAbility: ctx.attackAbility } : {}),
    ...(ctx.weaponDice ? { weaponDice: ctx.weaponDice } : {}),
  };
}
