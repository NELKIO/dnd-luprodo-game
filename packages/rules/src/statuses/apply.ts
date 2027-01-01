/**
 * Наложение и снятие статусов (документ 11 §7, `03_conditions.md` §1).
 *
 * Стакинг по ключу `stacking.key ?? id`:
 * - `'replace'` — прежние экземпляры с ключом снимаются (если ни у одного `priority` не выше нового);
 * - `'refresh'` — экземпляр не дублируется: обновляются длительность, источник и концентрация;
 * - `'ignore'` — при наличии экземпляра ничего не происходит;
 * - `'stackDuration'` — `{ rounds }` складываются, иначе как `'refresh'`;
 * - `'stackInstances'` — всегда новый экземпляр;
 * - без `stacking` — экземпляр на источник (2024: состояние от каждого источника со своей длительностью):
 *   тот же источник обновляет свой экземпляр, другой — добавляет новый;
 * - `levels` (Exhaustion) — один экземпляр, уровень растёт до `max`, на максимуме — `onMax`.
 *
 * Иммунитет (`conditionImmunity` по id или группе) — статус не накладывается. Недееспособность после наложения
 * (в т.ч. через `implies`) прерывает концентрацию носителя. Триггеры статуса `statusApplied` / `statusRemoved`
 * исполняются с ролями `self = target = носитель`, `source = наложивший`.
 */

import { syncControl } from '../combat/antimagic';
import {
  applyHeroesFeastHp,
  attemptResistDance,
  breakMentalPrison,
  consumeCauldronDose,
  initCauldronDoses,
  revertMaxHpBonus,
} from '../combat/curses6';
import { beastFormActions, resolveBeastForm } from '../combat/forms';
import { releaseGrapples } from '../combat/grapple';
import { lift, release } from '../combat/seventh';
import { interruptTimeStop } from '../combat/timeStop';
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds } from '../conditions/predicates';
import type { EffectHooks } from '../effects/context';
import { executeEffects } from '../effects/execute';
import { applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { collectModifiers, hasFreedomOfMovement, isEnclosedSphere } from '../modifiers/collect';
import type { Session } from '../pipeline/session';
import { featuresOf, requireCreature } from '../queries/creature';
import { speedOf } from '../queries/speed';
import { compileMap } from '../spatial/compileMap';
import { nearestLanding } from '../spatial/landing';
import type { ContentBundle, DurationSpec, EventType, StatusDef } from '../types/content';
import type { EntityId, Size, StatusId, Subject } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, StatusInstance } from '../types/state';
import { endConcentration } from './concentration';
import { resolveDuration } from './duration';

export interface ApplyStatusOptions {
  hooks?: EffectHooks;
  /** Кто наложил; по умолчанию — сам носитель. */
  sourceId?: EntityId;
  /** По умолчанию: `'concentration'` при `concentrationOf`, иначе `'permanent'`. */
  duration?: DurationSpec;
  /** Чья концентрация держит статус (у него должна идти концентрация, иначе статус не накладывается). */
  concentrationOf?: EntityId;
  /** Уровни (Exhaustion): сколько добавить, по умолчанию 1. */
  level?: number;
  params?: StatusInstance['params'];
  /** Роли для `whose` в длительности; по умолчанию `self = source = sourceId`, `target = носитель`. */
  roles?: Partial<Record<Subject, EntityId>>;
}

function stackKey(def: StatusDef): string {
  return def.stacking?.key ?? def.id;
}

export function isImmune(draft: GameState, target: EntityId, def: StatusDef, content: ContentBundle): boolean {
  const ids = new Set([def.id]);
  const groups = new Set<string>();
  for (const id of ids) {
    const status = content.statuses[id];
    for (const next of status?.implies ?? []) ids.add(next);
    for (const group of status?.groups ?? []) groups.add(group);
  }
  const creature = requireCreature(draft, target);
  if (hasFreedomOfMovement(draft, creature, content) && (ids.has('paralyzed') || ids.has('restrained'))) return true;
  const template = content.creatures[creature.templateId];
  if (template?.conditionImmunities?.some((id) => ids.has(id))) return true;
  return collectModifiers(draft, target, content).some(
    (a) =>
      a.mod.m === 'conditionImmunity' &&
      a.mod.conditions.some((c) => (typeof c === 'string' ? ids.has(c) : groups.has(c.group))),
  );
}

export function runStatusTriggers(
  draft: GameState,
  owner: EntityId,
  inst: StatusInstance,
  def: StatusDef,
  on: EventType,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
): void {
  const slotLevel =
    typeof inst.params?.slotLevel === 'number'
      ? inst.params.slotLevel
      : inst.concentrationOf
        ? draft.entities[inst.concentrationOf]?.concentration?.slotLevel
        : undefined;
  for (const t of def.triggers ?? []) {
    if (t.on !== on) continue;
    const roles = { self: owner, target: owner, source: inst.sourceId, caster: inst.sourceId };
    if (t.if && !evaluateCondition(t.if, { state: draft, content, roles }, 'fast').ok) continue;
    executeEffects(
      draft,
      t.do,
      {
        roles,
        saveAction:
          typeof inst.params?.saveAction === 'string'
            ? inst.params.saveAction
            : inst.concentrationOf
              ? draft.entities[inst.concentrationOf]?.concentration?.actionId
              : undefined,
        ...(slotLevel !== undefined ? { slotLevel } : {}),
        ...(hooks ? { hooks } : {}),
      },
      content,
      out,
    );
  }
}

function track(draft: GameState, inst: StatusInstance): void {
  if (inst.concentrationOf === undefined) return;
  draft.entities[inst.concentrationOf]?.concentration?.statusIds.push(inst.id);
}

/**
 * Убирает экземпляр `instanceId` из концентрации `holder`; последний отпущенный статус завершает концентрацию.
 * Вызывать, когда экземпляр уже снят или уже переписан на другого держателя, — иначе конец концентрации снимет и его.
 */
function untrack(
  draft: GameState,
  holder: EntityId | undefined,
  instanceId: string,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (holder === undefined) return;
  const conc = draft.entities[holder]?.concentration;
  if (!conc) return;
  const i = conc.statusIds.indexOf(instanceId);
  if (i < 0) return;
  conc.statusIds.splice(i, 1);
  endEmptyConcentration(draft, holder, content, out);
}

/** A spell may sustain a zone, summon or reusable action without a status. */
export function endEmptyConcentration(draft: GameState, holder: EntityId, content: ContentBundle, out: GameEvent[]) {
  const conc = draft.entities[holder]?.concentration;
  if (
    conc?.statusIds.length === 0 &&
    !conc.markedId &&
    !draft.hazards.some((h) => h.concentrationOf === holder) &&
    !Object.values(draft.entities).some(
      (c) => c.summon?.concentrationOf === holder || c.grantedActions?.some((g) => g.concentrationOf === holder),
    )
  )
    endConcentration(draft, holder, content, out);
}

function breakConcentrationIfIncapacitated(
  draft: GameState,
  c: Creature,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const incapacitated = activeStatusIds(c, content, draft).has('incapacitated');
  if (c.statuses.some((st) => st.statusId === 'dodging') && (incapacitated || speedOf(draft, c.id, content) === 0))
    removeStatuses(draft, c.id, 'dodging', content, out);
  if (!incapacitated) return;
  releaseGrapples(draft, content, out);
  removeStatuses(draft, c.id, 'wildShape', content, out);
  if (c.concentration) endConcentration(draft, c.id, content, out);
}

/**
 * Накладывает статус. МУТИРУЕТ `draft`, пишет события. Возвращает id экземпляра или `undefined`, если статус
 * не наложен (иммунитет, `'ignore'` без экземпляра, приоритет, нет концентрации, `'instant'`).
 */
export function applyStatus(
  draft: GameState,
  target: EntityId,
  statusId: StatusId,
  opts: ApplyStatusOptions,
  content: ContentBundle,
  out: GameEvent[],
): string | undefined {
  const def = content.statuses[statusId];
  if (!def) throw new Error(`rules.error.noStatus: ${statusId}`);
  const c = requireCreature(draft, target);
  const sourceId = opts.sourceId ?? target;
  if (sourceId !== target && statusId !== 'resilientSphere') {
    const src = draft.entities[sourceId];
    if (isEnclosedSphere(draft, c, content) || (src && isEnclosedSphere(draft, src, content))) return undefined;
  }
  if (isImmune(draft, target, def, content)) return undefined;
  if (
    statusId === 'fleshToStone' &&
    content.statuses.turnedToStone &&
    isImmune(draft, target, content.statuses.turnedToStone, content)
  )
    return undefined;
  if (
    statusId === 'mentalPrison' &&
    content.statuses.charmed &&
    isImmune(draft, target, content.statuses.charmed, content)
  )
    return undefined;
  if (opts.concentrationOf !== undefined && !draft.entities[opts.concentrationOf]?.concentration) return undefined;

  interruptTimeStop(draft, sourceId, target);
  const roles = { self: sourceId, source: sourceId, target, ...opts.roles };
  const spec = opts.duration ?? (opts.concentrationOf !== undefined ? 'concentration' : 'permanent');
  const duration = resolveDuration(spec, roles, draft);
  const key = stackKey(def);
  const same = c.statuses.filter((s) => {
    if (key === 'cunningStrike' && featuresOf(c, content).includes('improvedCunningStrike'))
      return s.statusId === statusId;
    const d = content.statuses[s.statusId];
    return (d ? stackKey(d) : s.statusId) === key;
  });

  const existing = same[0];
  // Only the increase over an active Aid grants HP. A weaker cast cannot replace a stronger one.
  let aidHp = 0;
  let previousAidHp = 0;
  if (statusId === 'aid') {
    const slot = typeof opts.params?.slotLevel === 'number' ? opts.params.slotLevel : 2;
    aidHp = 5 * Math.max(1, slot - 1);
    previousAidHp = typeof existing?.params?.hpBonus === 'number' ? existing.params.hpBonus : 0;
    if (existing && previousAidHp > aidHp) return existing.id;
  }

  const isDominate =
    statusId === 'dominated' || (def.modifiers?.some((m) => m.m === 'tag' && m.tags.includes('dominated')) ?? false);

  const announce = (inst: StatusInstance) => {
    if (inst.statusId === 'lethargic' && draft.combat?.turn.actorId === target) draft.combat.turn.movementLeft = 0;
    if (inst.statusId === 'polymorph') {
      const form = resolveBeastForm(inst.params);
      inst.params = { ...(inst.params ?? {}) };
      if (typeof inst.params.origSize !== 'string') inst.params.origSize = c.size;
      if (typeof inst.params.prevTempHp !== 'number') inst.params.prevTempHp = c.hp.temp;
      inst.params.grantedTemp = form.tempHp;
      c.size = form.size;
      if (form.tempHp > c.hp.temp) {
        c.hp.temp = form.tempHp;
        inst.params.tempSource = true;
        emit(draft, out, { t: 'tempHp', target, amount: c.hp.temp });
      } else {
        inst.params.tempSource = false;
      }
    }
    if (inst.statusId === 'wildShape') {
      const formName = typeof inst.params?.form === 'string' ? inst.params.form : 'wolf';
      const form = resolveBeastForm({ ...inst.params, form: formName });
      inst.params = { ...(inst.params ?? {}) };
      if (typeof inst.params.origSize !== 'string') inst.params.origSize = c.size;
      if (typeof inst.params.prevTempHp !== 'number') inst.params.prevTempHp = c.hp.temp;
      c.size = form.size;
    }
    if (isDominate && sourceId !== target) {
      const controller = draft.entities[sourceId];
      if (controller) {
        inst.params = { ...(inst.params ?? {}) };
        if (typeof inst.params.origFaction !== 'string') {
          const prior = c.statuses.find((s) => s.id !== inst.id && typeof s.params?.origFaction === 'string');
          inst.params.origFaction = (prior?.params?.origFaction as string | undefined) ?? c.faction;
          inst.params.origController = (prior?.params?.origController as string | undefined) ?? c.controller;
        }
        c.faction = controller.faction;
        c.controller = controller.controller;
      }
    }
    if (inst.statusId === 'crownOfStars' && inst.params)
      inst.params.stars = 7 + 2 * Math.max(0, Number(inst.params.slotLevel ?? 7) - 7);
    if (inst.statusId === 'delayedBlastFireball') inst.params = { ...inst.params, rounds: 0 };
    if (inst.statusId === 'aid') {
      inst.params = { ...inst.params, hpBonus: aidHp };
      const increase = aidHp - previousAidHp;
      c.hp.max += increase;
      if (increase > 0) applyHealing(draft, target, increase, content, out, sourceId);
    }
    if (inst.statusId === 'heroesFeast') applyHeroesFeastHp(draft, c, inst, out);
    if (inst.statusId === 'tashaBubblingCauldron') initCauldronDoses(draft, c, inst, content);
    if (inst.statusId === 'antimagicField') syncControl(draft);
    emit(draft, out, { t: 'statusApplied', target, statusId: inst.statusId, instanceId: inst.id });
    if (inst.statusId === 'gravitySuspended' || inst.statusId === 'whirlwindCaught') {
      lift(draft, c, inst, content, out, opts.hooks);
      // Ceiling damage can despawn a summon or end the caster's own concentration.
      if (!draft.entities[target] || !c.statuses.includes(inst)) return;
    }
    if (inst.statusId === 'cauldronDose') consumeCauldronDose(draft, target, content, out);
    if (inst.statusId === 'danceAttempt') attemptResistDance(draft, target, content, out, opts.hooks);
    if (inst.statusId === 'prisonBreach') breakMentalPrison(draft, target, content, out, opts.hooks);
    runStatusTriggers(draft, target, inst, def, 'statusApplied', content, out, opts.hooks);
    breakConcentrationIfIncapacitated(draft, c, content, out);
  };

  const reachMax = (before: number, after: number) => {
    if (def.levels?.onMax && before < def.levels.max && after >= def.levels.max) {
      executeEffects(draft, def.levels.onMax, { roles: { self: target, target, source: sourceId } }, content, out);
    }
  };

  const baseParams: StatusInstance['params'] | undefined =
    statusId === 'hidden' && typeof opts.params?.stealthRoll !== 'number'
      ? { ...(opts.params ?? {}), stealthRoll: 10 }
      : statusId === 'polymorph'
        ? {
            ...(opts.params ?? {}),
            origSize: c.size,
            prevTempHp: c.hp.temp,
            grantedTemp: resolveBeastForm(opts.params).tempHp,
          }
        : statusId === 'wildShape'
          ? { ...(opts.params ?? {}), origSize: c.size, prevTempHp: c.hp.temp }
          : opts.params
            ? { ...opts.params }
            : undefined;
  const params = baseParams;

  const refresh = (inst: StatusInstance): string => {
    if (duration !== 'instant') inst.duration = duration;
    inst.sourceId = sourceId;
    const groundY = inst.params?.groundY;
    if (params)
      inst.params =
        statusId === 'smiteOpening' || statusId === 'eldritchSmiteOpening'
          ? { ...params, crit: Boolean(inst.params?.crit || params.crit) }
          : statusId === 'polymorph'
            ? {
                ...params,
                origSize: (inst.params?.origSize as string | undefined) ?? c.size,
                prevTempHp: typeof inst.params?.prevTempHp === 'number' ? inst.params.prevTempHp : c.hp.temp,
              }
            : statusId === 'wildShape'
              ? {
                  ...params,
                  origSize: (inst.params?.origSize as string | undefined) ?? c.size,
                  prevTempHp: typeof inst.params?.prevTempHp === 'number' ? inst.params.prevTempHp : c.hp.temp,
                }
              : isDominate && typeof inst.params?.origFaction === 'string'
                ? {
                    ...params,
                    origFaction: inst.params.origFaction,
                    origController: inst.params.origController ?? c.controller,
                  }
                : { ...params };
    if ((statusId === 'gravitySuspended' || statusId === 'whirlwindCaught') && typeof groundY === 'number')
      inst.params = { ...inst.params, groundY };
    const holder = inst.concentrationOf;
    if (holder !== opts.concentrationOf) {
      if (opts.concentrationOf === undefined) delete inst.concentrationOf;
      else inst.concentrationOf = opts.concentrationOf;
      track(draft, inst);
      untrack(draft, holder, inst.id, content, out);
    }
    announce(inst);
    return inst.id;
  };

  if (def.levels) {
    const add = opts.level ?? 1;
    if (existing) {
      const before = existing.level ?? 1;
      const next = Math.min(def.levels.max, before + add);
      const gained = next - before;
      existing.level = next;
      if (opts.concentrationOf !== undefined && gained > 0) {
        const key = `concLevels:${opts.concentrationOf}`;
        existing.params = { ...(existing.params ?? {}), [key]: (Number(existing.params?.[key]) || 0) + gained };
      }
      announce(existing);
      reachMax(before, existing.level);
      return existing.id;
    }
  } else if (existing) {
    switch (def.stacking?.policy) {
      case 'ignore':
        return existing.id;
      case 'refresh':
        return refresh(existing);
      case 'stackDuration': {
        const d = existing.duration;
        if (typeof d === 'object' && 'rounds' in d && typeof duration === 'object' && 'rounds' in duration) {
          d.rounds += duration.rounds;
          announce(existing);
          return existing.id;
        }
        return refresh(existing);
      }
      case 'replace': {
        const priority = def.stacking?.priority ?? 0;
        const higher = same.some((s) => (content.statuses[s.statusId]?.stacking?.priority ?? 0) > priority);
        if (higher) return undefined;
        for (const s of same) removeStatusInstance(draft, target, s.id, content, out);
        break;
      }
      case 'stackInstances':
        break;
      case undefined: {
        const mine = same.find((s) => s.sourceId === sourceId);
        if (mine) return refresh(mine);
        break;
      }
    }
  }

  const initialLevel = def.levels ? Math.min(def.levels.max, opts.level ?? 1) : undefined;
  const initParams: StatusInstance['params'] | undefined =
    def.levels && opts.concentrationOf !== undefined && initialLevel !== undefined
      ? { ...(params ?? {}), [`concLevels:${opts.concentrationOf}`]: initialLevel }
      : params
        ? { ...params }
        : undefined;
  const seq = draft.seq + 1;
  const inst: StatusInstance = {
    id: `st${seq}`,
    statusId,
    sourceId,
    appliedSeq: seq,
    duration: duration === 'instant' ? 'permanent' : duration,
    ...(initialLevel !== undefined ? { level: initialLevel } : {}),
    ...(opts.concentrationOf !== undefined ? { concentrationOf: opts.concentrationOf } : {}),
    ...(initParams ? { params: initParams } : {}),
  };
  c.statuses.push(inst);
  track(draft, inst);
  announce(inst);
  if (def.levels) reachMax(0, inst.level ?? 1);
  if (duration === 'instant') {
    removeStatusInstance(draft, target, inst.id, content, out);
    return undefined;
  }
  return inst.id;
}

/** Снимает экземпляр статуса. МУТИРУЕТ `draft`, пишет `statusRemoved`. `false` — экземпляра нет. */
export function removeStatusInstance(
  draft: GameState,
  owner: EntityId,
  instanceId: string,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
  reason?: string,
): boolean {
  const c = draft.entities[owner];
  const i = c ? c.statuses.findIndex((s) => s.id === instanceId) : -1;
  if (!c || i < 0) return false;
  const [inst] = c.statuses.splice(i, 1);
  if (!inst) return false;
  if (inst.statusId === 'harmReduction' && typeof inst.params?.reduction === 'number')
    c.hp.max += inst.params.reduction;
  if (inst.statusId === 'gravitySuspended' || inst.statusId === 'whirlwindCaught')
    release(draft, c, inst, content, out, session);
  if (inst.statusId === 'aid' || inst.statusId === 'heroesFeast') revertMaxHpBonus(c, inst);
  emit(draft, out, {
    t: 'statusRemoved',
    target: owner,
    statusId: inst.statusId,
    instanceId: inst.id,
    ...(reason ? { reason } : {}),
  });
  if (!c.fled && (inst.statusId === 'maze' || inst.statusId === 'banished')) {
    const def = content.maps?.[draft.mapId];
    const landing = nearestLanding(draft, c, session?.map ?? (def && compileMap(def)));
    if (landing && landing !== c.pos) {
      const start = c.pos;
      c.pos = landing;
      emit(draft, out, { t: 'moved', actor: c.id, kind: 'teleport', path: [start, { ...landing }], cost: 0 });
    }
  }
  if (inst.statusId === 'antimagicField') syncControl(draft);
  if (inst.statusId === 'wildShape') {
    if (typeof inst.params?.origSize === 'string') c.size = inst.params.origSize as Size;
    if (c.grantedActions) {
      const wsActions = new Set([
        ...beastFormActions(inst.params, content),
        'beastBite',
        'direBite',
        'revertWildShape',
      ]);
      c.grantedActions = c.grantedActions.filter((g) => {
        if (g.sourceId !== owner || !wsActions.has(g.action)) return true;
        emit(draft, out, { t: 'actionRevoked', who: owner, action: g.action, grantId: g.id });
        return false;
      });
    }
  }
  if (inst.statusId === 'polymorph') {
    if (typeof inst.params?.origSize === 'string') c.size = inst.params.origSize as Size;
    const grantedTemp = typeof inst.params?.grantedTemp === 'number' ? inst.params.grantedTemp : 0;
    const wasTempSource = inst.params?.tempSource !== false && grantedTemp > 0;
    if (wasTempSource && c.hp.temp > 0 && c.hp.temp <= grantedTemp) {
      c.hp.temp = 0;
      emit(draft, out, { t: 'tempHp', target: owner, amount: 0 });
    }
    if (c.grantedActions) {
      const polyActions = new Set([...beastFormActions(inst.params, content), 'revertPolymorph']);
      c.grantedActions = c.grantedActions.filter((g) => {
        if (!polyActions.has(g.action)) return true;
        emit(draft, out, { t: 'actionRevoked', who: owner, action: g.action, grantId: g.id });
        return false;
      });
    }
  }
  if (typeof inst.params?.origFaction === 'string' || typeof inst.params?.origController === 'string') {
    const remainingDom = c.statuses.filter((s) => typeof s.params?.origFaction === 'string');
    if (remainingDom.length === 0) {
      if (typeof inst.params.origFaction === 'string') c.faction = inst.params.origFaction as Creature['faction'];
      if (typeof inst.params.origController === 'string') c.controller = inst.params.origController;
    } else {
      const activeDom = remainingDom[remainingDom.length - 1];
      const ctrl = activeDom ? draft.entities[activeDom.sourceId] : undefined;
      if (ctrl) {
        c.faction = ctrl.faction;
        c.controller = ctrl.controller;
      }
    }
  }
  const def = content.statuses[inst.statusId];
  if (def) runStatusTriggers(draft, owner, inst, def, 'statusRemoved', content, out);
  untrack(draft, inst.concentrationOf, inst.id, content, out);
  return true;
}

function statusMatches(statusId: StatusId, match: StatusId | { group: string }, content: ContentBundle): boolean {
  if (typeof match === 'string') {
    if (statusId === match) return true;
    const visited = new Set<string>([statusId]);
    for (const id of visited) {
      for (const next of content.statuses[id]?.implies ?? []) {
        if (next === match) return true;
        visited.add(next);
      }
    }
    return false;
  }
  return (content.statuses[statusId]?.groups ?? []).includes(match.group);
}

/**
 * Снимает экземпляры статуса `id` (включая статусы, подразумевающие `id` через `implies`) или группы `{ group }`.
 * `count` — сколько снять (по порядку наложения), по умолчанию все. Возвращает число снятых.
 */
export function removeStatuses(
  draft: GameState,
  owner: EntityId,
  match: StatusId | { group: string },
  content: ContentBundle,
  out: GameEvent[],
  count?: number,
  source?: EntityId,
): number {
  const c = draft.entities[owner];
  if (!c) return 0;
  const hits = c.statuses.filter(
    (s) =>
      (source === undefined || s.sourceId === source) &&
      (statusMatches(s.statusId, match, content) ||
        (typeof match === 'object' &&
          match.group === 'magical' &&
          (typeof s.params?.spellLevel === 'number' || typeof s.params?.slotLevel === 'number'))),
  );
  let removed = 0;
  for (const s of hits.slice(0, count ?? hits.length)) {
    if (count === 1 && content.statuses[s.statusId]?.levels && (s.level ?? 1) > 1) {
      s.level = (s.level ?? 1) - 1;
      emit(draft, out, { t: 'statusApplied', target: owner, statusId: s.statusId, instanceId: s.id });
      return 1;
    }
    if (removeStatusInstance(draft, owner, s.id, content, out)) removed += 1;
  }
  return removed;
}
