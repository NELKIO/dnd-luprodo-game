import { activeStatusIds, relationOf } from '../conditions/predicates';
import { type AiReactionDecider, reject } from '../context';
import { applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { abilityMod } from '../math/abilities';
import { resourceDieEntry } from '../math/values';
import { hasDirectTag } from '../modifiers/collect';
import { chooseFeature } from '../pipeline/decisions';
import { addUsage, canPay, featuresOf, newTurnState, resetUsage, spend, usageOf } from '../pipeline/economy';
import { runOp } from '../pipeline/resolve';
import { checkRolled } from '../pipeline/saves';
import type { Session } from '../pipeline/session';
import { abilityScore } from '../queries/abilities';
import { martialArtsDie } from '../queries/creature';
import { rollDice } from '../rng/dice';
import { nextU32 } from '../rng/sfc32';
import { d20Test } from '../rolls/d20';
import { creatureDistance } from '../spatial/footprint';
import { applyStatus } from '../statuses/apply';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameEvent, RollMod } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { GameState } from '../types/state';
import { type InitiativeOptions, matchesFieldOwner } from './fieldClock';
import { insertSummon } from './summons';

/** One roll shared by the dancers, not a free, independently rolled, permanent aura. */
function tandemFootwork(s: GameState, ids: EntityId[], content: ContentBundle, out: GameEvent[]) {
  const bonuses = new Map<EntityId, RollMod>();
  const feature = content.features.tandemFootwork;
  if (!feature) return bonuses;
  for (const id of ids) {
    const bard = s.entities[id];
    if (
      bard?.life.state !== 'alive' ||
      activeStatusIds(bard, content).has('incapacitated') ||
      bard.reactionPolicy.tandemFootwork === 'off' ||
      !featuresOf(bard, content).includes(feature.id) ||
      !canPay(s, bard, 'bardicInspiration', 1)
    )
      continue;
    const limit = Math.max(1, abilityMod(abilityScore(s, id, content, 'cha')));
    const allies = ids
      .flatMap((who) => {
        const c = s.entities[who];
        if (c?.life.state !== 'alive' || relationOf(bard, c) !== 'ally') return [];
        const distance = creatureDistance(bard, c);
        return distance <= 18 ? [{ who, distance }] : [];
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, limit);
    const die = resourceDieEntry('bardicInspiration', { state: s, content, roles: { self: id } });
    spend(s, id, 'bardicInspiration', 1, undefined, out);
    const bonus =
      typeof die === 'number'
        ? { label: feature.name, value: die }
        : { label: feature.name, value: rollDice(s.rng, die).total, dice: die };
    for (const who of [id, ...allies.map((a) => a.who)]) {
      if ((bonuses.get(who)?.value ?? 0) < bonus.value) bonuses.set(who, bonus);
    }
  }
  return bonuses;
}

export function startCombat(
  s: GameState,
  opts: InitiativeOptions,
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
  decideAiReaction?: AiReactionDecider,
): void {
  if (s.combat || s.pendingReaction) reject('busy');
  runOp(s, { t: 'initiative', ...opts }, content, map, [], out, undefined, decideAiReaction);
}

export function initiativeIn(s: GameState, session: Session, opts: InitiativeOptions, out: GameEvent[]) {
  const { content } = session;
  const ids = [...new Set(opts.participants)].filter((id) => {
    const c = s.entities[id];
    return c && !c.summon && c.life.state !== 'dead' && !c.fled;
  });
  const surprise = ids.filter((id) => {
    const c = s.entities[id];
    return opts.surprised?.includes(id) && c && !hasDirectTag(s, c, content, 'surpriseImmunity');
  });
  if (!ids.length) reject('noCombatants');
  const def = content.maps[s.mapId]?.field;
  const weather = opts.field?.weather ?? def?.weather;
  const owner = opts.field?.owner;
  if (opts.field && !def) reject('invalidTarget');
  if (weather && !def?.allowed.includes(weather)) reject('invalidTarget');
  if (owner !== undefined) {
    const c = s.entities[owner];
    if (
      !matchesFieldOwner(s, content, owner) ||
      !ids.includes(owner) ||
      c?.life.state !== 'alive' ||
      c.controller !== 'ai' ||
      c.faction !== 'hostile'
    )
      reject('invalidTarget');
  }
  delete s.dialogue;
  delete s.paths;
  s.mode = 'combat';
  resetUsage(s, ['combat', 'round', 'turn']);
  for (const who of ids) {
    const c = s.entities[who];
    if (!c) continue;
    const features = featuresOf(c, content);
    for (const [feature, res, floor] of [
      ['superiorInspiration', 'bardicInspiration', 2],
      ['archdruid', 'wildShape', 1],
    ] as const) {
      const pool = c.resources[res];
      if (!pool || !features.includes(feature)) continue;
      const delta = Math.min(floor, pool.max) - pool.current;
      if (delta > 0) {
        pool.current += delta;
        emit(s, out, { t: 'resource', who, res, delta });
      }
    }
    if (c.usage) delete c.usage['shortRest|boonOfFate'];
    const rage = c.resources.rage;
    if (
      rage &&
      rage.current < rage.max &&
      features.includes('persistentRage') &&
      !usageOf(c, 'longRest', 'persistentRage')
    ) {
      addUsage(c, 'longRest', 'persistentRage');
      emit(s, out, { t: 'resource', who, res: 'rage', delta: rage.max - rage.current });
      rage.current = rage.max;
    }
    const focus = c.resources.focus;
    if (
      focus &&
      focus.current < 4 &&
      features.includes('perfectFocus') &&
      c.life.state === 'alive' &&
      !activeStatusIds(c, content).has('incapacitated')
    ) {
      emit(s, out, { t: 'resource', who, res: 'focus', delta: 4 - focus.current });
      focus.current = 4;
    }
  }
  const tandem = tandemFootwork(s, ids, content, out);
  const scores = ids.map((who) => {
    const c = s.entities[who];
    const focus = c?.resources.focus;
    if (
      c &&
      focus &&
      c.life.state === 'alive' &&
      (focus.current < focus.max || c.hp.current < c.hp.max) &&
      featuresOf(c, content).includes('uncannyMetabolism') &&
      !usageOf(c, 'longRest', 'uncannyMetabolism') &&
      chooseFeature(
        s,
        session,
        c,
        out,
        { reaction: 'uncannyMetabolism', window: 'initiative', trigger: { actor: who, rollKind: 'initiative' } },
        ['restore'],
      )
    ) {
      addUsage(c, 'longRest', 'uncannyMetabolism');
      emit(s, out, { t: 'reactionUsed', who, reaction: 'uncannyMetabolism' });
      if (focus.current < focus.max)
        emit(s, out, { t: 'resource', who, res: 'focus', delta: focus.max - focus.current });
      focus.current = focus.max;
      const level = c.classes.find((cl) => cl.classId === 'monk')?.level ?? 0;
      applyHealing(s, who, level + rollDice(s.rng, martialArtsDie(c)).total, content, out, who);
    }
    const dex = abilityScore(s, who, content, 'dex');
    const bonus = tandem.get(who);
    const roll = d20Test(
      s,
      { kind: 'initiative', who, disadvantage: surprise.includes(who), ...(bonus ? { mods: [bonus] } : {}) },
      content,
      session,
      out,
    );
    emit(s, out, { t: 'roll', roll });
    checkRolled(s, session, who, undefined, out);
    return { entityId: who, initiative: roll.total, dex, tiebreak: 0 };
  });
  const reflexes = scores.flatMap((score) => {
    const c = s.entities[score.entityId];
    return c && featuresOf(c, content).includes('thiefsReflexes')
      ? [{ ...score, initiative: score.initiative - 10 }]
      : [];
  });
  scores.push(...reflexes);
  // Ничьи разыгрываем после всех бросков, а не внутри компаратора сортировки.
  for (const a of scores)
    if (scores.some((b) => a !== b && a.initiative === b.initiative && a.dex === b.dex)) a.tiebreak = nextU32(s.rng);
  scores.sort((a, b) => b.initiative - a.initiative || b.dex - a.dex || b.tiebreak - a.tiebreak);
  const order = scores.map((score) => ({
    entityId: score.entityId,
    initiative: score.initiative,
    tiebreak: score.tiebreak,
    ...(reflexes.includes(score) ? { thiefReflexesSlot: true } : {}),
  }));
  const first = order[0];
  if (!first) reject('noCombatants');
  s.combat = { round: 1, index: 0, order, turn: newTurnState(s, first.entityId, content) };
  for (const c of Object.values(s.entities))
    if (c.summon && c.life.state !== 'dead' && !c.fled) insertSummon(s.combat, c);
  emit(s, out, { t: 'combatStarted', order: [...order], ...(surprise.length ? { surprise } : {}) });
  if (opts.encounterId !== undefined) s.combat.encounterId = opts.encounterId;
  if (weather !== undefined) {
    const initial = { weather, ...(owner !== undefined ? { owner } : {}) };
    s.combat.field = { ...initial, last20: 0, warnings: [], usedRound: {} };
    emit(s, out, { t: 'fieldStarted', ...initial });
  }
  if (content.statuses.notYetActed)
    for (const id of ids)
      applyStatus(
        s,
        id,
        'notYetActed',
        { duration: { until: 'startOfTurn', whose: 'self', which: 'current' } },
        content,
        out,
      );
  // runOp opens round one after flushing initiative, also on replay.
}
