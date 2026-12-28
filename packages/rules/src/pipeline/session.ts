/**
 * Сессия конвейера и пауза на решении игрока (контракты §3 `pendingReaction`, документ 11 §8).
 *
 * Пауза устроена как детерминированное переигрывание:
 * - операция конвейера (`useAction`, перемещение, окно) выполняется на черновике; перед ней снимается копия
 *   состояния (`snapshot`);
 * - реакция с политикой `ask` у персонажа игрока пишет событие `reactionPrompt` и, если решения ещё нет,
 *   прерывает операцию (`PipelinePause`). Черновик остаётся как есть (его видит UI), в `pendingReaction.resume`
 *   кладутся операция, копия и уже принятые решения;
 * - `resumeAfterReaction` восстанавливает копию и переигрывает операцию с решениями. Ядро детерминировано
 *   (RNG в состоянии), поэтому до места паузы получаются те же события и то же состояние; события с `seq`
 *   не больше уже отданного (`resume.seq`) отбрасываются, наружу идут только новые.
 * Так пауза возможна в любом окне на любой глубине (атака по возможности → Shield цели → …) без ручных
 * «кадров продолжения».
 */

import type { InitiativeOptions } from '../combat/fieldClock';
import type { EvalEvent } from '../conditions/evaluate';
import { type AiReactionDecider, reject } from '../context';
import type { EffectHooks } from '../effects/context';
import { emit } from '../events/emit';
import { validResumeExtension } from '../guards';
import type { Command } from '../types/commands';
import type { ContentBundle, PipelineWindow } from '../types/content';
import type { Ability, DamageType, EntityId, JsonValue, PropId, Vec3 } from '../types/core';
import type { Field20Continuation } from '../types/encounterField';
import type { DamagePart, GameEvent, RollBreakdown } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { GameState, ReactionPrompt } from '../types/state';

export type UseActionCommand = Extract<Command, { t: 'useAction' }>;
export type ReactionCommand = Extract<Command, { t: 'reaction' }>;
/** Решение по запросу реакции (команда `reaction` без `t`). */
export type ReactionDecision = Omit<ReactionCommand, 't'>;

/** Перемещение существа своим ходом (атаки по возможности, вход в поверхности). */
export interface MoveSpec {
  actor: EntityId;
  /** Точки пути; первая — текущая позиция (если нет — добавляется). */
  path: Vec3[];
  kind: 'walk' | 'dash' | 'jump' | 'climb';
  /** Захваченные, которых движущийся тащит с собой. Без этого поля он отпускает их при выходе из досягаемости. */
  drag?: EntityId[];
}

/**
 * Контекст окна реакций. `actor` — инициатор (атакующий, заклинатель, движущийся, источник урона), `target` —
 * на кого направлено (цель атаки, получивший урон). `roll` — текущий бросок окна `afterRoll` (реакции его меняют).
 */
export interface WindowContext {
  disadvantage?: boolean;
  interrupted?: boolean;
  halveDamage?: boolean;
  weaponDamageType?: DamageType;
  reduceDamage?: number;
  deflected?: boolean;
  actor?: EntityId;
  target?: EntityId;
  action?: string;
  roll?: RollBreakdown;
  /** Урон окна `beforeDamage`/`afterDamage`. */
  damage?: number;
  event?: EvalEvent;
  /** Явный список реагирующих (`leftReach` — кто провоцирован). */
  candidates?: EntityId[];
  slotLevel?: number;
  /** Прибавка к КД цели сверх `acOf` (укрытие) — для пересчёта броска атаки после реакций. */
  acBonus?: number;
}

/** Операция, которую можно переиграть с начала. */
export type PipelineOp =
  | ({ t: 'initiative' } & InitiativeOptions)
  | { t: 'field20'; round: number; continuation: Field20Continuation }
  | { t: 'device'; actor: EntityId; prop: PropId }
  | {
      t: 'storyCheck';
      who: EntityId;
      ability: Ability;
      skill?: string;
      dc: number;
      thenDo: { prop: string } | { rerolled: boolean };
    }
  | { t: 'useAction'; cmd: UseActionCommand }
  | { t: 'move'; move: MoveSpec }
  | { t: 'window'; window: PipelineWindow; ctx: WindowContext }
  /** Правила начала/конца хода существа (спасбросок от смерти, поверхности) — их реакции тоже могут ждать игрока. */
  | { t: 'turnStart'; who: EntityId }
  | { t: 'turnEnd'; who: EntityId };

/** Дополнительные данные для обработчиков эффектов: текущий бросок (`adjustRoll`). */
export interface HookExtra {
  roll?: RollBreakdown;
}

export interface Session {
  content: ContentBundle;
  map: CompiledMap | undefined;
  /** Решения игрока по порядку запросов. */
  decisions: ReactionDecision[];
  cursor: number;
  /** Исполняющиеся сейчас триггеры (защита от повторного входа: Disciple of Life от своего же лечения). */
  active: Set<string>;
  /** Счётчики ограничений `per: 'attack'` (ключ — id броска атаки). */
  attackUsage: Map<string, number>;
  /** Обработчики эффектов конвейера (`attack`, `useAction`, `adjustRoll`), подставляет исполнитель операции. */
  hooks: (extra?: HookExtra) => EffectHooks;
  /** Розыгрыш действия разрушенного объекта (`PropDef.breakable.burst`) — без действующего существа. */
  burst: (draft: GameState, actionId: string, at: Vec3, sourceId: EntityId | undefined, out: GameEvent[]) => void;
  /** Глубина вложенных атак (Cleave → …) — предохранитель от бесконечных цепочек в контенте. */
  depth: number;
  /** Пакет урона, к которому сейчас добавляют триггеры попадания (Sneak Attack) — без своих окон. */
  packet?: {
    applied: boolean;
    target: EntityId;
    source?: EntityId;
    halveDamage?: boolean;
    reduceDamage?: number;
    buffer?: { type: DamageType; amount: number; parts: DamagePart[] }[];
    sneakAttack?: boolean;
    cunningStrike?: import('./rogue14').CunningStrikePacket;
  };
  /** `seq` событий, уже разобранных `afterEvents` (вложенные `runEffects` не разбирают их повторно). */
  handled: Set<number>;
  /** Синхронный выбор реакции для ИИ (`controller === 'ai'`). */
  decideAiReaction?: AiReactionDecider;
  /** Сессия для пробного прогона (полезность реакции): без решений игрока, со своими счётчиками. */
  fork: () => Session;
}

/** Прерывание операции: нужно решение игрока. */
export class PipelinePause extends Error {
  constructor(readonly prompt: ReactionPrompt) {
    super('rules.pipeline.paused');
  }
}

/** Запись продолжения в `pendingReaction.resume`. */
export interface ResumeRecord {
  op: PipelineOp;
  snapshot: GameState;
  decisions: ReactionDecision[];
  /** `seq` последнего отданного события (самого `reactionPrompt`). */
  seq: number;
}

/** Глубокая копия состояния (состояние — чистый JSON). */
export function cloneState<T>(s: T): T {
  return JSON.parse(JSON.stringify(s)) as T;
}

/**
 * Запрос решения игрока: событие `reactionPrompt` (id `rp<seq>`), затем решение из сессии — или пауза.
 * Решение должно относиться к этому же запросу, иначе переигрывание разошлось (ошибка ядра).
 */
export function ask(
  draft: GameState,
  session: Session,
  prompt: Omit<ReactionPrompt, 'id' | 'resume'>,
  out: GameEvent[],
): ReactionDecision {
  const full: ReactionPrompt = { id: `rp${draft.seq + 1}`, ...prompt };
  emit(draft, out, { t: 'reactionPrompt', prompt: full });
  const decision = session.decisions[session.cursor];
  if (decision === undefined) throw new PipelinePause(full);
  if (decision.promptId !== full.id) throw new Error(`rules.error.replayDiverged: ${decision.promptId} ≠ ${full.id}`);
  session.cursor += 1;
  // Already committed to this prompt, including a decline. Apply only to subsequent windows,
  // at the same replay cursor even if a later prompt pauses this operation again.
  const reactor = draft.entities[full.who];
  if (reactor && decision.nextPolicy) reactor.reactionPolicy[full.reaction] = decision.nextPolicy;
  return decision;
}

export function toJson(rec: ResumeRecord): JsonValue {
  return rec as unknown as JsonValue;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Разбор `pendingReaction.resume`; чужая или повреждённая запись — отказ `invalidTarget`. */
export function parseResume(value: JsonValue | undefined): ResumeRecord {
  if (!isPlainObject(value)) reject('invalidTarget');
  const { op, snapshot, decisions, seq } = value;
  if (
    !validResumeExtension(value) ||
    !isPlainObject(op) ||
    typeof op.t !== 'string' ||
    !isPlainObject(snapshot) ||
    !isPlainObject(snapshot.rng) ||
    typeof snapshot.rng.seed !== 'string' ||
    !Array.isArray(snapshot.rng.s) ||
    snapshot.rng.s.length !== 4 ||
    !snapshot.rng.s.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
    !Array.isArray(decisions) ||
    typeof seq !== 'number' ||
    !Number.isFinite(seq)
  ) {
    reject('invalidTarget');
  }
  return value as unknown as ResumeRecord;
}
