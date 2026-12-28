/**
 * Спасброски, проверки и состязания действия (документ 11 §8: «roll (attack | save | check) → window afterRoll»).
 *
 * - Спасбросок (`resolveSave`): урон бросается один раз на всех; `orAbility` — лучший из двух; спасбросок Ловкости
 *   получает укрытие от точки происхождения; окно `afterRoll`; успех — половина (`half`, ⌊x/2⌋ до сопротивлений;
 *   Potent Cantrip — тег `potentCantrip`) или свои эффекты; объекты в области получают полный урон.
 * - Проверка против Сл (`resolveAbilityCheck`: Hide, побег из захвата): один бросок действующего → исходы по целям.
 * - Состязание (`resolveContest`): обе стороны бросают; успех действующего — строго больший итог.
 * После броска проверки — событие правил `checkRolled` (`as: 'actor'`): `endsOn` статусов (Help `assisted`
 * кончается на помогаемой проверке) и триггеры.
 */

import { spellCircle, suppressed } from '../combat/antimagic';
import { freeGrappleHand } from '../combat/grapple';
import { damageProp } from '../combat/hazards';
import type { EvalEvent } from '../conditions/evaluate';
import { activeStatusIds, obscured, relationOf } from '../conditions/predicates';
import { type EffectContext, valueContext } from '../effects/context';
import { rollDamage } from '../effects/handlers/damage';
import { emit } from '../events/emit';
import { abilityMod } from '../math/abilities';
import { evaluateDc } from '../math/dc';
import { collectModifiers, levelFactor } from '../modifiers/collect';
import { abilityScore } from '../queries/abilities';
import { featuresOf, templateOf } from '../queries/creature';
import { protectedAllyCount, saveBonus, spellSaveDc } from '../queries/save';
import { d20Test, recomputeOutcome } from '../rolls/d20';
import { rollSave, saveConditions } from '../rolls/save';
import { flatDistance } from '../spatial/footprint';
import { isImmune } from '../statuses/apply';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ActionDef, ContentBundle } from '../types/content';
import type { Ability, EntityId, ValueExpr, Vec3 } from '../types/core';
import type { GameEvent, RollMod } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { addGroup, type DamageGroup, dealDamage, isTargetDamage, rollGroups } from './damage';
import { breakPsychicVeilOnForcedSave } from './rogue14';
import { runEffects } from './run';
import { cloneState, type PipelineOp, type Session } from './session';
import { revealBySearch } from './stealth';
import { BASE_REACH, coverAgainst, coverBonus, type ResolvedArea } from './targets';
import { fireTriggers } from './triggers';
import { afterRollWindow } from './windows';

export interface ResolvedTargets {
  /** С повторами (дротики Magic Missile). */
  entities: EntityId[];
  props: string[];
  point?: Vec3;
  area?: ResolvedArea;
  areas?: ResolvedArea[];
  originByTarget?: ReadonlyMap<EntityId, Vec3>;
}

function hasTag(state: GameState, who: EntityId, content: ContentBundle, tag: string): boolean {
  const c = state.entities[who];
  if (c && templateOf(c, content)?.tags?.includes(tag)) return true;
  return collectModifiers(state, who, content, { unconditionalOnly: true }).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes(tag),
  );
}

export interface SaveArgs {
  actor?: Creature;
  /** Источник урона без действующего (взрыв объекта). */
  sourceId?: EntityId;
  def: ActionDef;
  targets: ResolvedTargets;
  base: EffectContext;
  event: EvalEvent;
  origin: Vec3;
  /** Nearest unblocked centre for each member of a multi-zone volley. */
  originByTarget?: ReadonlyMap<EntityId, Vec3>;
}

/** Спасбросок целей: урон бросается один раз на всех; успех — половина (`half`) или свои эффекты. */
export function resolveSave(draft: GameState, session: Session, a: SaveArgs, out: GameEvent[]): void {
  const content = session.content;
  const res = a.def.resolution;
  if (res.kind !== 'save') return;
  // Oceanic Gift uses the druid's spell DC and Wisdom dice, but the ally remains the push origin.
  const druid =
    a.def.id === 'seaPulseWide' ? a.actor?.statuses.find((st) => st.statusId === 'seaAuraWide')?.sourceId : undefined;
  const scale = druid && draft.entities[druid] ? { ...a.base, roles: { ...a.base.roles, self: druid } } : a.base;
  const dc = evaluateDc(res.dc, {
    state: draft,
    content,
    roles: scale.roles,
    ...(a.base.attackAbility ? { attackAbility: a.base.attackAbility } : {}),
  });
  const failFx = a.def.outcomes.onSaveFail ?? [];
  const conditions = saveConditions(content, failFx);
  const dmgFx = failFx.filter(isTargetDamage);
  if (a.def.id === 'turnUndead' && a.actor && dmgFx[0]) {
    const dice = Math.max(1, abilityMod(abilityScore(draft, a.actor.id, content, 'wis')));
    dmgFx[0] = { ...dmgFx[0], amount: { dice: `${dice}d8` } };
  }
  const otherFail = failFx.filter((e) => !isTargetDamage(e));
  const groups = rollGroups(draft, content, dmgFx, scale);
  if (a.actor && a.def.spell && groups.length > 0) {
    const firstType = groups[0]?.type;
    const vctx = valueContext(draft, content, a.base);
    const dmgTypes = groups.filter((g) => g.amount > 0).map((g) => g.type);
    const bonusEvent: EvalEvent = { ...a.event, ...(dmgTypes.length ? { damageTypes: dmgTypes } : {}) };
    const spellMods = collectModifiers(draft, a.actor.id, content, { event: bonusEvent });
    for (const m of spellMods) {
      if (m.mod.m !== 'damageBonus' || m.mod.on.attack !== 'spell') continue;
      const type = m.mod.type ?? firstType;
      if (!type) continue;
      const f = levelFactor(m);
      const value: ValueExpr = f === 1 ? m.mod.value : { mul: [m.mod.value, f] };
      const bonus = rollDamage(
        value,
        {
          ...vctx,
          roles: {
            ...vctx.roles,
            self: a.actor.id,
            ...(m.source.entity !== undefined ? { source: m.source.entity } : {}),
          },
        },
        draft.rng,
        false,
        type,
        a.def.id,
      );
      for (const part of bonus.parts) part.label = m.label;
      addGroup(groups, type, bonus);
    }
  }
  const transmuteInst =
    a.actor && a.def.spell ? a.actor.statuses.find((s) => s.statusId === 'transmutedSpellReady') : undefined;
  const transmuteTo = typeof transmuteInst?.params?.type === 'string' ? transmuteInst.params.type : undefined;
  if (transmuteTo && ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'].includes(transmuteTo)) {
    for (const g of groups) {
      if (['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'].includes(g.type)) {
        g.type = transmuteTo as DamageGroup['type'];
        for (const p of g.parts) p.type = g.type;
      }
    }
  }
  const success = a.def.outcomes.onSaveSuccess;
  const potent =
    a.actor !== undefined && a.def.spell?.level === 0 && hasTag(draft, a.actor.id, content, 'potentCantrip');
  const halfOnSuccess = success === 'half' || (potent && groups.length > 0);
  let sculptRemaining = a.actor ? protectedAllyCount(draft, a.actor.id, content, a.def, a.base.slotLevel) : 0;
  const source = a.actor?.id ?? a.sourceId;
  for (const id of [...new Set(a.targets.entities)]) {
    const t = draft.entities[id];
    if (!t || t.life.state === 'dead') continue;
    if (
      a.def.id === 'hypnoticPattern' &&
      (activeStatusIds(t, content, draft).has('blinded') ||
        obscured(draft, content, t, a.origin, flatDistance(t.pos, a.origin)))
    )
      continue;
    const sleepless =
      a.def.id === 'sleep' &&
      (featuresOf(t, content).some((f) => f === 'trance' || f === 'undeadNature') ||
        hasTag(draft, id, content, 'noSleep') ||
        (content.statuses.exhaustion && isImmune(draft, id, content.statuses.exhaustion, content)) ||
        (content.statuses.drowsy && isImmune(draft, id, content.statuses.drowsy, content)));
    let ability: Ability = res.ability;
    if (res.orAbility && saveBonus(draft, id, content, res.orAbility) > saveBonus(draft, id, content, ability)) {
      ability = res.orAbility;
    }
    const mods: RollMod[] = [];
    if (ability === 'dex' && a.def.id !== 'sacredFlame') {
      const cover = coverBonus(
        coverAgainst(draft, session.map, a.originByTarget?.get(id) ?? a.origin, t, a.actor ? [a.actor.id] : []),
      );
      if (cover > 0) mods.push({ label: 'rules.roll.cover', value: cover });
    }
    const sculpted = sculptRemaining > 0 && a.actor !== undefined && relationOf(a.actor, t) === 'ally';
    if (sculpted) sculptRemaining--;
    const fearless =
      a.def.id === 'abjureFoes' && content.statuses.abjured && isImmune(draft, id, content.statuses.abjured, content);
    const sunDisadv =
      (a.def.id === 'sunbeam' || a.def.id === 'sunbeamRepeat') &&
      ['undead', 'ooze'].includes(templateOf(t, content)?.creatureType ?? '');
    const roll = rollSave(
      draft,
      {
        kind: 'save',
        who: id,
        source,
        ability,
        target: { kind: 'DC', value: dc },
        mods,
        event: {
          ...a.event,
          action: a.def.id,
          saveConditions: conditions,
          slotLevel: a.base.slotLevel ?? a.event.slotLevel,
        },
        ...(sunDisadv ? { disadvantage: true } : {}),
        ...(draft.combat &&
        a.actor &&
        relationOf(a.actor, t) === 'enemy' &&
        ['dominateMonster', 'dominatePerson'].includes(a.def.id)
          ? { advantage: true }
          : {}),
        ...(sculpted || fearless || sleepless ? { auto: 'success' } : {}),
      },
      content,
      out,
      session.hooks(),
    );
    breakPsychicVeilOnForcedSave(draft, source, id, content, out);
    const saved = roll.outcome === 'success' || roll.outcome === 'critSuccess';
    const evasion =
      ability === 'dex' &&
      halfOnSuccess &&
      t.life.state === 'alive' &&
      !activeStatusIds(t, content, draft).has('incapacitated') &&
      hasTag(draft, id, content, 'evasion');
    const event: EvalEvent = { ...a.event, action: a.def.id, outcome: saved ? 'saveSucceeded' : 'saveFailed' };
    const ctx: EffectContext = { ...a.base, roles: { ...a.base.roles, target: id }, event };
    const deal = (halfOnSave: boolean) => {
      if (groups.length === 0) return;
      dealDamage(
        draft,
        session,
        {
          ...(source !== undefined ? { source } : {}),
          target: id,
          groups: cloneState(groups),
          halfOnSave,
          crit: false,
          event,
          action: a.def.id,
        },
        out,
      );
    };
    if (!saved) {
      deal(evasion);
      const remaining = draft.entities[id];
      if (remaining && remaining.life.state !== 'dead') {
        const hand = a.actor && a.base.attackAbility ? freeGrappleHand(draft, a.actor) : undefined;
        const effects = otherFail.map((fx) =>
          fx.e === 'applyStatus' && fx.status === 'grappled'
            ? { ...fx, params: { ...fx.params, dc, ...(hand ? { hand, reach: BASE_REACH } : {}) } }
            : fx,
        );
        runEffects(draft, session, effects, ctx, out);
        if (
          a.def.id === 'divineWord' &&
          remaining.statuses.some((st) => st.statusId === 'banished' && st.params?.permanent === true)
        )
          remaining.fled = true;
      }
    } else {
      const warded = spellCircle(a.def) !== undefined;
      if (halfOnSuccess && !evasion && !sculpted && !(warded && hasTag(draft, id, content, 'circleWard'))) deal(true);
      if (draft.entities[id] && Array.isArray(success)) runEffects(draft, session, success, ctx, out);
    }
  }
  for (const pid of a.targets.props) {
    for (const g of groups) if (damageProp(draft, session, pid, g.amount, g.type, source, out)) break;
  }
}

/** Проверка действующего против Сл (Hide, побег из захвата): один бросок → исходы по целям. */
export function resolveAbilityCheck(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  targets: ResolvedTargets,
  base: EffectContext,
  event: EvalEvent,
  out: GameEvent[],
): void {
  const content = session.content;
  const res = def.resolution;
  if (res.kind !== 'abilityCheck') return;
  const first = targets.entities[0];
  const mastery = typeof res.dc === 'object' && 'formula' in res.dc && res.dc.formula === 'weaponMastery';
  const restraint = def.id === 'escapeWhirlwind' ? 'whirlwindCaught' : 'restrained';
  const restraintSource = actor.statuses.find(
    (s) => s.statusId === restraint && !suppressed(draft, actor, s, content),
  )?.sourceId;
  const grappleDc =
    def.id === 'escapeGrapple'
      ? actor.statuses.find((st) => st.statusId === 'grappled' && st.sourceId === first)?.params?.dc
      : undefined;
  const dc =
    typeof grappleDc === 'number'
      ? grappleDc
      : def.id === 'escapeRestraint' || def.id === 'escapeWhirlwind'
        ? restraintSource && draft.entities[restraintSource]
          ? (spellSaveDc(draft, restraintSource, content) ?? 10)
          : 10
        : evaluateDc(res.dc, {
            state: draft,
            content,
            roles: {
              ...base.roles,
              ...(first !== undefined ? { target: first } : {}),
            },
            // Сл захвата 2024 — 8 + мод Силы + БМ схватившего (захват — безоружный удар Силой).
            ...(mastery ? { attackAbility: 'str' as Ability } : {}),
          });
  const roll = d20Test(
    draft,
    {
      kind: 'check',
      who: actor.id,
      ability: res.ability,
      ...(res.skill !== undefined ? { skill: res.skill } : {}),
      target: { kind: 'DC', value: dc },
      event,
    },
    content,
    session,
    out,
  );
  emit(draft, out, { t: 'roll', roll: cloneState(roll) });
  checkRolled(draft, session, actor.id, event, out);
  afterRollWindow(
    draft,
    session,
    { actor: actor.id, ...(first !== undefined ? { target: first } : {}), action: def.id, roll, event },
    out,
  );
  const ok = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const fx = ok ? def.outcomes.onCheckSuccess : def.outcomes.onCheckFail;
  for (const id of [...new Set(targets.entities)])
    runEffects(draft, session, fx, { ...base, roles: { ...base.roles, target: id }, checkTotal: roll.total }, out);
  if (def.id === 'search') revealBySearch(draft, actor.id, roll.total, content, session.map, out);
}

/**
 * Состязание (`check`): действующий и `vs.who` бросают проверку `vs.ability` (`vs.skill`); успех действующего —
 * строго больший итог (ничья — в пользу защищающегося, «статус-кво»).
 */
export function resolveContest(
  draft: GameState,
  session: Session,
  actor: Creature,
  def: ActionDef,
  targets: ResolvedTargets,
  base: EffectContext,
  event: EvalEvent,
  out: GameEvent[],
): void {
  const content = session.content;
  const res = def.resolution;
  if (res.kind !== 'check') return;
  for (const id of [...new Set(targets.entities)]) {
    const roles = { ...base.roles, target: id };
    const other = roles[res.vs.who] ?? id;
    const skill = res.vs.skill !== undefined ? { skill: res.vs.skill } : {};
    const mine = d20Test(
      draft,
      { kind: 'check', who: actor.id, ability: res.vs.ability, ...skill, event },
      content,
      session,
      out,
    );
    const theirs = d20Test(
      draft,
      { kind: 'check', who: other, ability: res.vs.ability, ...skill, event },
      content,
      session,
      out,
    );
    // Ties belong to the defender. Give each window the opposing total, including earlier adjustments.
    for (const [roll, opponent, margin] of [
      [mine, theirs, 1],
      [theirs, mine, 0],
    ] as const) {
      roll.target = { kind: 'DC', value: opponent.total + margin };
      recomputeOutcome(draft, roll);
      emit(draft, out, { t: 'roll', roll: cloneState(roll) });
      checkRolled(draft, session, roll.who, event, out);
      afterRollWindow(draft, session, { actor: roll.who, target: opponent.who, action: def.id, roll, event }, out);
    }
    const fx = mine.total > theirs.total ? def.outcomes.onCheckSuccess : def.outcomes.onCheckFail;
    runEffects(draft, session, fx, { ...base, roles }, out);
  }
}

/** Start replay at the check itself, after story effects, key checks and any Inspiration payment. */
export function storyCheck(
  draft: GameState,
  session: Session,
  op: Extract<PipelineOp, { t: 'storyCheck' }>,
  out: GameEvent[],
) {
  const { who, ability, skill, dc, thenDo } = op;
  const roll = d20Test(
    draft,
    { kind: 'check', who, ability, skill, target: { kind: 'DC', value: dc } },
    session.content,
    session,
    out,
  );
  emit(draft, out, { t: 'roll', roll });
  checkRolled(draft, session, who, undefined, out);
  if ('prop' in thenDo) {
    const prop = draft.props[thenDo.prop];
    if (!prop || roll.outcome === 'failure' || roll.outcome === 'critFailure') return;
    prop.locked = false;
    emit(draft, out, { t: 'prop', prop: thenDo.prop, change: { locked: false }, fx: 'unlock' });
  } else if (draft.dialogue) {
    const { dialogueId, nodeId } = draft.dialogue;
    draft.dialogue.lastCheck = { nodeId, roll, rerolled: thenDo.rerolled };
    emit(draft, out, { t: 'dialogue', op: 'checkResult', dialogueId, nodeId, payload: draft.dialogue.lastCheck });
  }
}

/** Проверка `who` брошена: `endsOn checkRolled` его статусов (`as: 'actor'`) и триггеры. */
export function checkRolled(
  draft: GameState,
  session: Session,
  who: EntityId,
  event: EvalEvent | undefined,
  out: GameEvent[],
): void {
  endStatusesOnEvent(draft, who, 'checkRolled', { as: 'actor', ...(event ? { event } : {}) }, session.content, out);
  fireTriggers(draft, session, { on: 'checkRolled', who, as: 'actor', roles: {}, ...(event ? { event } : {}) }, out);
}
