/**
 * Центральные боевые уведомления (баннер поверх арены): объясняют игроку ключевые события боя
 * простым языком — доп. атаки и мультиатаки призывов, Всплеск действий, пересчёт броска от реакций
 * («Точный удар: 12 → 16 · Попадание!», «Щит: КД 11 → 16 · Промах!»), Контрзаклинание, потерю
 * концентрации, Защиту от смерти, Изгнание/Превращение и выбывание бойцов.
 *
 * Чистая логика без React: легко тестируется и не блокирует ввод (`pointer-events: none`).
 */
import type { GameSession, UiText } from '@luprodo/game';
import type { ContentBundle, EntityId, GameEvent, GameState, RollBreakdown } from '../gameTypes';
import { roman } from '../i18n/useT';

export type CombatBannerTone = 'turn' | 'gold' | 'arcane' | 'good' | 'warn' | 'danger';

export interface CombatBannerItem {
  /** Уникальный ключ для React-анимации. */
  id: string;
  tone: CombatBannerTone;
  /** Главная строка (например: «Эйрен Лупродо · Точный удар»). */
  title: UiText;
  /** Пояснение (например: «Бросок 12 → 16 против КД 16 · Попадание!»). */
  subtitle?: UiText;
  /** Портрет бойца (если есть). */
  portrait?: string;
  /** Иконка действия/заклинания (для бейджа). */
  icon?: string;
  /** Отображаемое имя бойца для fallback портрета. */
  actorName?: UiText;
  /** Длительность показа (мс). */
  durationMs: number;
  /** Приоритет внутри одного пакета событий. */
  priority: number;
}

export interface BannerTracker {
  /** Сколько атак совершил каждый боец с начала своего текущего хода. */
  attacksThisTurn: Map<EntityId, number>;
  /** Использовал ли боец Всплеск действий в текущий ход. */
  surgedThisTurn: Set<EntityId>;
  /** Последний снимок броска по `roll.id`, чтобы видеть точное изменение после реакции. */
  seenRolls: Map<string, RollBreakdown>;
  /** Имя последнего действия для контекста Контрзаклинания. */
  lastActionName: Map<EntityId, UiText>;
  /** Уже обработанные `seq` событий, чтобы `start` + `impact` одного пакета никогда не дублировали счётчики. */
  processedSeqs: Set<number>;
  /** `seq` событий `concentration:end`, вызванных добровольной заменой заклинания в том же пакете. */
  replacedConcEndSeqs: Set<number>;
}

export function createBannerTracker(): BannerTracker {
  return {
    attacksThisTurn: new Map(),
    surgedThisTurn: new Set(),
    seenRolls: new Map(),
    lastActionName: new Map(),
    processedSeqs: new Set(),
    replacedConcEndSeqs: new Set(),
  };
}

export function resetBannerTracker(t: BannerTracker): void {
  t.attacksThisTurn.clear();
  t.surgedThisTurn.clear();
  t.seenRolls.clear();
  t.lastActionName.clear();
  t.processedSeqs.clear();
  t.replacedConcEndSeqs.clear();
}

const KEY_CLASS_ACTIONS = new Set([
  'rage',
  'wildShape',
  'flurryOfBlows',
  'secondWind',
  'layOnHands',
  'wholenessOfBody',
  'shadowStep',
  'sorceryIncarnate',
  'environmentalBurst',
  'divineSpark',
  'preserveLife',
  'turnUndead',
  'bardicInspiration',
  'mantleOfMajesty',
  'bastionOfLaw',
  'knowYourEnemy',
  'clairvoyantCombatant',
  'resonantToll',
  'innateSorcery',
  'steadyAim',
  'stepOfTheWind',
  'patientDefense',
  'tidesOfChaos',
  'feyStep',
  'radianceOfTheDawn',
  'starryForm',
  'summonPrimalBeast',
  'summonFamiliar',
  'trickstersTransposition',
  'naturalRecovery',
  'selfRestorationCleanse',
  'divineSmite',
  'searingSmite',
  'staggeringSmite',
  'eldritchSmite',
  'channelDivinity',
]);

const DRAMATIC_STATUSES = new Set(['banished', 'polymorph', 'dominated', 'confused', 'resilientSphere']);

const textOf = (v: string | { text: string }): UiText => (typeof v === 'string' ? { key: v } : v);

function entityInfo(state: Readonly<GameState>, id: EntityId | undefined) {
  const c = id ? state.entities[id] : undefined;
  if (!c) return undefined;
  const portrait = c.templateId === 'spiritualWeaponToken' ? 'spiritual-weapon' : c.portrait;
  return { c, name: textOf(c.name), ...(portrait ? { portrait } : {}) };
}

/** Оценка числа атак в одном действии «Атака» без прямого импорта `@luprodo/rules`. */
export function attacksPerActionEstimate(
  state: Readonly<GameState>,
  who: EntityId,
  content: ContentBundle,
): { count: number; isSummonOrMonster: boolean } {
  const c = state.entities[who];
  if (!c) return { count: 1, isSummonOrMonster: false };
  const tpl = content.creatures[c.templateId];
  const isSummonOrMonster = Boolean(c.summon || tpl?.kind === 'monster');

  if (c.summon?.slotLevel !== undefined && tpl?.summonScaling?.multiattackHalfSlotLevel) {
    return { count: Math.max(1, Math.floor(c.summon.slotLevel / 2)), isSummonOrMonster: true };
  }

  let extra = 0;
  const featSet = new Set<string>(c.features);
  for (const cl of c.classes) {
    const cdef = content.classes[cl.classId];
    for (const lv of cdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
        if ('modifier' in g && g.modifier.m === 'resourceMax' && g.modifier.res === 'attack') {
          if (typeof g.modifier.add === 'number') extra += g.modifier.add;
        }
      }
    }
    const sdef = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
    for (const lv of sdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
        if ('modifier' in g && g.modifier.m === 'resourceMax' && g.modifier.res === 'attack') {
          if (typeof g.modifier.add === 'number') extra += g.modifier.add;
        }
      }
    }
  }
  for (const fid of featSet) {
    const fdef = content.features[fid];
    for (const m of fdef?.modifiers ?? []) {
      if (m.m === 'resourceMax' && m.res === 'attack') {
        if (typeof m.add === 'number') extra += m.add;
        else if (fid === 'thirstingBlade') extra += 1;
      }
    }
  }
  if (extra > 0) return { count: 1 + extra, isSummonOrMonster };
  if (c.actions.includes('multiattack') || c.actions.includes('multiattackRanged')) {
    return { count: 2, isSummonOrMonster: true };
  }
  return { count: 1, isSummonOrMonster };
}

function isAttackPartAction(actionId: string, content: ContentBundle): boolean {
  const def = content.actions[actionId];
  if (def?.economy !== 'action') return false;
  if (
    def.resolution.kind === 'save' &&
    (def.id === 'unarmedStrike' || def.extends === 'unarmedStrike' || def.id === 'grapple' || def.id === 'shove')
  ) {
    return true;
  }
  if (def.spell || def.tags.includes('spell') || !def.tags.includes('attack')) return false;
  if (def.resolution.kind !== 'attack') return false;
  const k = def.resolution.attack;
  return k === 'meleeWeapon' || k === 'rangedWeapon' || k === 'unarmed';
}

function outcomeBadgeKey(roll: RollBreakdown): string {
  return roll.kind === 'attack' ? `ui.combatLog.attack.${roll.outcome}` : `ui.combatLog.outcome.${roll.outcome}`;
}

export type BannerPhase = 'start' | 'impact';

/**
 * Извлекает одно главное понятное уведомление из пакета событий подачи.
 * При `phase === 'start'` обрабатывает объявления действий, смену хода, реакции и броски;
 * при `phase === 'impact'` — последствия попадания (Защита от смерти, срыв концентрации,
 * критические статусы, падение бойца), чтобы не спойлерить исход до прилёта снаряда.
 * Каждое `e.seq` учитывается в `tracker.processedSeqs` ровно один раз.
 */
export function extractCombatBanners(
  events: readonly GameEvent[],
  state: Readonly<GameState>,
  content: ContentBundle,
  tracker: BannerTracker,
  phase?: BannerPhase,
): CombatBannerItem[] {
  const out: CombatBannerItem[] = [];
  const inCombat = state.mode === 'combat' || events.some((e) => e.t === 'combatStarted' || e.t === 'combatEnded');
  if (!inCombat) return out;

  const doStart = phase !== 'impact';
  const doImpact = phase !== 'start';

  // Сначала обновляем трекер и собираем события для корреляции (например, reactionUsed + adjusted roll).
  const reactions: Extract<GameEvent, { t: 'reactionUsed' }>[] = [];
  const adjustedRolls: { prev: RollBreakdown; cur: RollBreakdown; seq: number }[] = [];
  const freshRolls: { roll: RollBreakdown; seq: number }[] = [];
  const declaredActions: Extract<GameEvent, { t: 'actionDeclared' }>[] = [];
  const startedTurns: Extract<GameEvent, { t: 'turnStarted' }>[] = [];

  if (doStart) {
    const concStartActors = new Set<EntityId>();
    for (const e of events) {
      if (e.t === 'concentration' && e.op === 'start') concStartActors.add(e.who);
    }
    if (concStartActors.size > 0) {
      for (const e of events) {
        if (e.t === 'concentration' && e.op === 'end' && concStartActors.has(e.who)) {
          tracker.replacedConcEndSeqs.add(e.seq);
        }
      }
    }

    for (const e of events) {
      if (e.t !== 'turnStarted' && e.t !== 'actionDeclared' && e.t !== 'reactionUsed' && e.t !== 'roll') {
        continue;
      }
      if (tracker.processedSeqs.has(e.seq)) continue;
      tracker.processedSeqs.add(e.seq);
      if (e.t === 'turnStarted') {
        tracker.attacksThisTurn.set(e.actor, 0);
        tracker.surgedThisTurn.delete(e.actor);
        startedTurns.push(e);
      } else if (e.t === 'actionDeclared') {
        declaredActions.push(e);
      } else if (e.t === 'reactionUsed') {
        reactions.push(e);
      } else if (e.t === 'roll') {
        const prev = tracker.seenRolls.get(e.roll.id);
        if (prev) {
          if (
            prev.total !== e.roll.total ||
            prev.outcome !== e.roll.outcome ||
            prev.target?.value !== e.roll.target?.value
          ) {
            adjustedRolls.push({ prev, cur: e.roll, seq: e.seq });
          }
        } else {
          freshRolls.push({ roll: e.roll, seq: e.seq });
        }
        tracker.seenRolls.set(e.roll.id, e.roll);
      }
    }
  }

  // 1. Реакции (и особенно те, что изменили итог броска или прервали заклинание!) — наивысший приоритет.
  for (const r of reactions) {
    const info = entityInfo(state, r.who);
    if (!info) continue;
    const rdef = content.reactions[r.reaction];
    const rName: UiText = { key: rdef?.name ?? r.reaction };
    const adj = adjustedRolls.find((x) => x.seq > r.seq) ?? adjustedRolls[0];

    if (r.reaction === 'counterspell') {
      const saveRoll = freshRolls.find((x) => x.roll.kind === 'save' && x.seq > r.seq);
      const interrupted =
        saveRoll !== undefined && (saveRoll.roll.outcome === 'failure' || saveRoll.roll.outcome === 'critFailure');
      out.push({
        id: `banner:react:${r.seq}`,
        tone: interrupted ? 'arcane' : 'warn',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
        subtitle: { key: interrupted ? 'ui.banner.counterInterrupted' : 'ui.banner.counterResisted' },
        ...(info.portrait ? { portrait: info.portrait } : {}),
        icon: 'counterspell',
        actorName: info.name,
        durationMs: 2800,
        priority: 96,
      });
      continue;
    }

    if (adj) {
      const { prev, cur } = adj;
      const hitGood = cur.outcome === 'success' || cur.outcome === 'critSuccess';
      const outcomeText: UiText = { key: outcomeBadgeKey(cur) };
      let subtitle: UiText;
      if (cur.target && prev.target && prev.target.value !== cur.target.value) {
        subtitle = {
          key: 'ui.banner.rollAcShift',
          params: {
            from: prev.target.value,
            to: cur.target.value,
            total: cur.total,
            outcome: outcomeText,
          },
        };
      } else if (cur.target) {
        subtitle = {
          key: 'ui.banner.rollShiftVs',
          params: {
            from: prev.total,
            to: cur.total,
            vs: cur.target.value,
            outcome: outcomeText,
          },
        };
      } else {
        subtitle = {
          key: 'ui.banner.rollShift',
          params: { from: prev.total, to: cur.total, outcome: outcomeText },
        };
      }
      const helpfulForReactor = cur.who === r.who ? hitGood : !hitGood;
      out.push({
        id: `banner:react:${r.seq}`,
        tone: helpfulForReactor ? 'good' : 'warn',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
        subtitle,
        ...(info.portrait ? { portrait: info.portrait } : {}),
        actorName: info.name,
        durationMs: 2800,
        priority: 95,
      });
      continue;
    }

    out.push({
      id: `banner:react:${r.seq}`,
      tone: 'gold',
      title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
      subtitle: { key: 'ui.banner.reactionTriggered' },
      ...(info.portrait ? { portrait: info.portrait } : {}),
      actorName: info.name,
      durationMs: 2300,
      priority: 88,
    });
  }

  // 2. Действия (Всплеск действий, доп. атаки 2/2 и мультиатака, заклинания, ключевые классовые умения).
  for (const e of declaredActions) {
    const info = entityInfo(state, e.actor);
    const def = content.actions[e.action];
    if (!info || !def) continue;
    const actionName: UiText = { key: def.name };
    tracker.lastActionName.set(e.actor, actionName);

    if (e.action === 'actionSurge') {
      tracker.surgedThisTurn.add(e.actor);
      out.push({
        id: `banner:surge:${e.seq}`,
        tone: 'gold',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        subtitle: { key: 'ui.banner.actionSurge' },
        ...(info.portrait ? { portrait: info.portrait } : {}),
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2700,
        priority: 92,
      });
      continue;
    }

    if (isAttackPartAction(e.action, content)) {
      const nextCount = (tracker.attacksThisTurn.get(e.actor) ?? 0) + 1;
      tracker.attacksThisTurn.set(e.actor, nextCount);
      const { count: perAction, isSummonOrMonster } = attacksPerActionEstimate(state, e.actor, content);
      const surged = tracker.surgedThisTurn.has(e.actor);
      if (nextCount >= 2 || perAction >= 2) {
        let subtitle: UiText;
        if (surged && nextCount > perAction) {
          subtitle = { key: 'ui.banner.attackSurge', params: { n: nextCount } };
        } else if (perAction >= 2) {
          subtitle = {
            key: isSummonOrMonster ? 'ui.banner.multiattackStep' : 'ui.banner.extraAttackStep',
            params: { n: Math.min(nextCount, perAction), total: perAction },
          };
        } else {
          subtitle = { key: 'ui.banner.attackStep', params: { n: nextCount } };
        }
        // Показываем баннер со 2-й атаки (или 1-й, если это мультиатака призыва/босса — сразу ясно, что их 2!).
        if (nextCount >= 2 || isSummonOrMonster) {
          out.push({
            id: `banner:atk:${e.seq}`,
            tone: surged ? 'gold' : 'turn',
            title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
            subtitle,
            ...(info.portrait ? { portrait: info.portrait } : {}),
            ...(def.icon ? { icon: def.icon } : {}),
            actorName: info.name,
            durationMs: 2250,
            priority: nextCount >= 2 ? 78 : 62,
          });
        }
      }
      continue;
    }

    if (def.spell && def.spell.level >= 1) {
      const slotLv = e.slotLevel ?? def.spell.level;
      out.push({
        id: `banner:spell:${e.seq}`,
        tone: 'arcane',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        subtitle: {
          key: def.spell.concentration ? 'ui.banner.spellConc' : 'ui.banner.spell',
          params: { level: roman(slotLv) },
        },
        ...(info.portrait ? { portrait: info.portrait } : {}),
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2500,
        priority: 80,
      });
      continue;
    }

    if (KEY_CLASS_ACTIONS.has(e.action)) {
      const targetId = e.targets.entities?.[0];
      const targetInfo = targetId && targetId !== e.actor ? entityInfo(state, targetId) : undefined;
      out.push({
        id: `banner:ability:${e.seq}`,
        tone: 'gold',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        ...(targetInfo ? { subtitle: { key: 'ui.banner.target', params: { target: targetInfo.name } } } : {}),
        ...(info.portrait ? { portrait: info.portrait } : {}),
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2300,
        priority: 74,
      });
    }
  }

  // 3. Особые переломные события (при impact): Защита от смерти, потеря концентрации, Изгнание/Превращение, падение бойца.
  if (doImpact) {
    for (const e of events) {
      if (e.t !== 'statusRemoved' && e.t !== 'concentration' && e.t !== 'statusApplied' && e.t !== 'life') {
        continue;
      }
      if (tracker.processedSeqs.has(e.seq)) continue;
      tracker.processedSeqs.add(e.seq);
      if (e.t === 'statusRemoved' && e.statusId === 'deathWard') {
        const info = entityInfo(state, e.target);
        if (info && info.c.life.state === 'alive' && info.c.hp.current === 1) {
          out.push({
            id: `banner:dw:${e.seq}`,
            tone: 'good',
            title: { key: 'ui.banner.deathWard', params: { who: info.name } },
            subtitle: { key: 'ui.banner.deathWardSub' },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            icon: 'death-ward',
            actorName: info.name,
            durationMs: 2900,
            priority: 94,
          });
        }
      } else if (e.t === 'concentration' && e.op === 'end' && !tracker.replacedConcEndSeqs.has(e.seq)) {
        const info = entityInfo(state, e.who);
        if (info) {
          const spellName: UiText = { key: content.actions[e.actionId]?.name ?? e.actionId };
          out.push({
            id: `banner:conc:${e.seq}`,
            tone: 'warn',
            title: { key: 'ui.banner.concLost', params: { who: info.name } },
            subtitle: { key: 'ui.banner.concLostSub', params: { action: spellName } },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            actorName: info.name,
            durationMs: 2500,
            priority: 72,
          });
        }
      } else if (e.t === 'statusApplied' && DRAMATIC_STATUSES.has(e.statusId)) {
        const info = entityInfo(state, e.target);
        const sdef = content.statuses[e.statusId];
        if (info && sdef) {
          out.push({
            id: `banner:st:${e.seq}`,
            tone: 'arcane',
            title: { key: 'ui.banner.actorAction', params: { who: info.name, action: { key: sdef.name } } },
            subtitle: { key: `ui.banner.status.${e.statusId}` },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            actorName: info.name,
            durationMs: 2600,
            priority: 82,
          });
        }
      } else if (e.t === 'life' && (e.state === 'downed' || e.state === 'dead')) {
        const info = entityInfo(state, e.who);
        if (info) {
          out.push({
            id: `banner:life:${e.seq}`,
            tone: 'danger',
            title: { key: `ui.log.life.${e.state}`, params: { who: info.name } },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            actorName: info.name,
            durationMs: 2400,
            priority: 76,
          });
        }
      }
    }
  }

  // 4. Начало хода: показываем только если в пакете нет более важного события (и подсвечиваем мультиатаку/доп. атаку!).
  if (out.length === 0) {
    for (const e of startedTurns) {
      const info = entityInfo(state, e.actor);
      if (!info) continue;
      const { count, isSummonOrMonster } = attacksPerActionEstimate(state, e.actor, content);
      out.push({
        id: `banner:turn:${e.seq}`,
        tone: 'turn',
        title: { key: 'ui.log.turn', params: { who: info.name } },
        ...(count >= 2
          ? {
              subtitle: {
                key: isSummonOrMonster ? 'ui.banner.turnMultiattack' : 'ui.banner.turnExtraAttack',
                params: { n: count },
              },
            }
          : {}),
        ...(info.portrait ? { portrait: info.portrait } : {}),
        actorName: info.name,
        durationMs: count >= 2 ? 2300 : 1700,
        priority: 40,
      });
    }
  }

  if (out.length <= 1) return out;
  out.sort((a, b) => b.priority - a.priority);
  return [out[0] as CombatBannerItem];
}

export class CombatBannerDirector {
  private current: CombatBannerItem | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly seenIds = new Set<string>();
  readonly tracker = createBannerTracker();

  get = (): CombatBannerItem | null => this.current;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private emit() {
    for (const fn of this.listeners) fn();
  }

  show(item: CombatBannerItem) {
    if (this.seenIds.has(item.id)) return;
    this.seenIds.add(item.id);
    if (this.seenIds.size > 400) {
      const first = this.seenIds.values().next().value;
      if (first !== undefined) this.seenIds.delete(first);
    }
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.current = item;
    this.emit();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.current = null;
      this.emit();
    }, item.durationMs);
  }

  reset() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.current = null;
    this.seenIds.clear();
    resetBannerTracker(this.tracker);
    this.emit();
  }

  dispose() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.current = null;
    this.listeners.clear();
  }

  bind(
    session: Pick<GameSession, 'getState' | 'subscribe' | 'content'> & {
      presentation: Pick<GameSession['presentation'], 'subscribe'>;
    },
  ): () => void {
    let lastSeq = session.getState().seq;
    const offPres = session.presentation.subscribe((progress) => {
      if (progress.phase !== 'start' && progress.phase !== 'impact') return;
      const items = extractCombatBanners(
        progress.events,
        session.getState(),
        session.content,
        this.tracker,
        progress.phase,
      );
      const top = items[0];
      if (top) this.show(top);
    });
    const offState = session.subscribe((state) => {
      const seqDropped = state.seq < lastSeq;
      lastSeq = state.seq;
      if (seqDropped || state.mode !== 'combat') {
        if (this.current || seqDropped) this.reset();
      }
    });
    return () => {
      offPres();
      offState();
    };
  }
}
