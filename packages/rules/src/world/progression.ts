import { despawnSummon } from '../combat/summons';
import { type Draft, reject } from '../context';
import { applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { abilityMod } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers } from '../modifiers/collect';
import { featuresOf, resetUsage } from '../pipeline/economy';
import { characterLevel, pactSlotSpec } from '../queries/creature';
import { rollDie } from '../rng/dice';
import { removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import { endStatusesOnEvent } from '../statuses/tick';
import type { Command } from '../types/commands';
import type { DurationSpec } from '../types/content';
import type { ValueExpr } from '../types/core';
import type { Creature, InstanceDuration } from '../types/state';

// Индекс — уровень персонажа. Опыт общий, при повышении не списывается.
export const XP_FOR_LEVEL: readonly number[] = [
  0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000,
  265000, 305000, 355000,
];
export function awardXp({ s, out }: Pick<Draft, 's' | 'out'>, amount: number): void {
  const before = s.xp;
  s.xp += amount;
  emit(s, out, { t: 'xp', amount, total: s.xp });
  for (const who of s.party.members) {
    const c = s.entities[who];
    if (!c) continue;
    const level = characterLevel(c) + 1;
    const threshold = XP_FOR_LEVEL[level];
    if (threshold !== undefined && before < threshold && threshold <= s.xp)
      emit(s, out, { t: 'levelUpAvailable', who, level });
  }
}

/** Сохраняет потраченные ячейки при росте максимума. Таблицы кругов заданы модификаторами класса. */
function updateResources({ s, content }: Draft, c: Creature): void {
  const value = (expr: ValueExpr) => evaluateValue(expr, { state: s, content, roles: { self: c.id } });
  const grow = (id: string, max: number) => {
    const prev = c.resources[id];
    if (!prev || prev.max < max) c.resources[id] = { current: max - ((prev?.max ?? 0) - (prev?.current ?? 0)), max };
  };
  for (const cl of c.classes) {
    const sub = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
    for (const lvl of [...(content.classes[cl.classId]?.levels ?? []), ...(sub?.levels ?? [])]) {
      if (lvl.level > cl.level) continue;
      for (const g of lvl.grants ?? []) {
        if ('resource' in g) grow(g.resource, value(g.max));
        if ('action' in g && !c.actions.includes(g.action)) c.actions.push(g.action);
      }
    }
  }
  c.features = featuresOf(c, content);
  for (const id of c.features) for (const g of content.features[id]?.grants?.resources ?? []) grow(g.res, value(g.max));
  const max: number[] = [];
  for (const { mod } of collectModifiers(s, c.id, content)) {
    if (mod.m !== 'resourceMax' || mod.res !== 'spellSlot' || !mod.level) continue;
    const i = mod.level - 1;
    while (max.length <= i) max.push(0);
    max[i] = (max[i] ?? 0) + value(mod.add);
  }
  while (max.at(-1) === 0) max.pop();
  if (!max.length) return;
  const old = c.resources.spellSlot;
  const byLevel = max.map((n, i) =>
    Math.max(0, n - (old?.byLevelMax?.[i] ?? old?.byLevel?.[i] ?? 0) + (old?.byLevel?.[i] ?? 0)),
  );
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  c.resources.spellSlot = { byLevel, byLevelMax: max, current: sum(byLevel), max: sum(max) };
}

export function levelUp(d: Draft, cmd: Extract<Command, { t: 'levelUp' }>): void {
  const { s, content, out } = d;
  const c = s.entities[cmd.actor];
  if (!c || !s.party.members.includes(c.id)) reject('notInParty');
  const level = characterLevel(c) + 1;
  const need = XP_FOR_LEVEL[level];
  if (need === undefined || s.xp < need) reject('notEnoughXp');
  const cl = cmd.classId ? c.classes.find((x) => x.classId === cmd.classId) : c.classes[0];
  if (!cl) reject('notKnown');
  const def = content.classes[cl.classId];
  if (!def) reject('notKnown');
  const hpBonus = () =>
    collectModifiers(s, c.id, content).reduce(
      (sum, { mod }) =>
        sum + (mod.m === 'hpMax' ? evaluateValue(mod.add, { state: s, content, roles: { self: c.id } }) : 0),
      0,
    );
  const beforeBonus = hpBonus();
  cl.level++;
  const choice = cmd.choice;
  if (choice?.subclassId) {
    if (
      cl.level < def.subclassLevel ||
      (cl.subclassId && cl.subclassId !== choice.subclassId) ||
      content.subclasses[choice.subclassId]?.classId !== cl.classId
    )
      reject('notKnown');
    cl.subclassId = choice.subclassId;
  }
  if (choice?.weaponMasteries) {
    const kinds = new Set(
      Object.values(content.items)
        .map((i) => i.weapon?.kind)
        .filter((k): k is string => k !== undefined),
    );
    const masteryChoices = def.levels
      .filter((l) => l.level <= cl.level)
      .flatMap((l) => l.choices ?? [])
      .filter((x) => x.c === 'weaponMastery');
    const count = masteryChoices.length
      ? Math.max(...masteryChoices.map((x) => evaluateValue(x.count, { state: s, content, roles: { self: c.id } })))
      : (c.weaponMasteries?.length ?? 0);
    const unique = [...new Set(choice.weaponMasteries)];
    if (unique.length > count || unique.some((k) => !kinds.has(k))) reject('notKnown');
    c.weaponMasteries = unique;
  }
  const gain = cmd.hpMode === 'roll' ? rollDie(s.rng, def.hitDie) : def.hitDie / 2 + 1;
  const hp = Math.max(1, gain + abilityMod(c.abilities.con)) + hpBonus() - beforeBonus;
  c.hp.max += hp;
  if (c.life.state === 'alive') c.hp.current += hp;
  updateResources(d, c);
  emit(s, out, { t: 'levelUp', who: c.id, level, hp });
}

function isShortDuration(duration: DurationSpec | InstanceDuration | undefined): boolean {
  if (!duration || typeof duration === 'string') return false;
  if ('until' in duration) return true;
  if ('untilRest' in duration) return duration.untilRest === 'short';
  if ('rounds' in duration) return duration.rounds < 600;
  if ('minutes' in duration) return duration.minutes < 60;
  if ('hours' in duration) return duration.hours < 1;
  return false;
}

function durationExpiresOnLongRest(duration: DurationSpec | InstanceDuration | undefined): boolean {
  if (!duration || typeof duration === 'string') return false;
  if ('until' in duration || 'untilRest' in duration) return true;
  if ('rounds' in duration) return duration.rounds <= 4800;
  if ('minutes' in duration) return duration.minutes <= 480;
  if ('hours' in duration) return duration.hours <= 8;
  return false;
}

function expires(duration: InstanceDuration, long: boolean): boolean {
  if (typeof duration === 'string') return false;
  if ('untilRest' in duration) return long || duration.untilRest === 'short';
  if ('hours' in duration) {
    duration.hours -= long ? 8 : 1;
    return duration.hours <= 0;
  }
  if ('minutes' in duration) {
    duration.minutes -= long ? 480 : 60;
    return duration.minutes <= 0;
  }
  if ('rounds' in duration) {
    duration.rounds -= long ? 4800 : 600;
    return duration.rounds <= 0;
  }
  return true;
}

export function rest({ s, content, out }: Draft, kind: 'short' | 'long'): void {
  const long = kind === 'long';
  const resting = s.party.members.filter((id) => {
    const c = s.entities[id];
    return c && c.life.state !== 'dead';
  });
  resetUsage(s, long ? ['shortRest', 'longRest'] : ['shortRest'], resting);
  for (const who of s.party.members) {
    const c = s.entities[who];
    if (!c || c.life.state === 'dead') continue;
    if (long) {
      endConcentration(s, who, content, out);
      applyHealing(s, who, c.hp.max, content, out);
      if (c.hp.temp > 0) {
        c.hp.temp = 0;
        emit(s, out, { t: 'tempHp', target: who, amount: 0 });
      }
    } else if (c.concentration) {
      const actionDur = content.actions[c.concentration.actionId]?.spell?.duration;
      const shouldEnd =
        actionDur !== undefined
          ? isShortDuration(actionDur)
          : c.concentration.expiresAtRound !== undefined &&
            c.concentration.expiresAtRound - (s.combat?.round ?? 1) < 600;
      if (shouldEnd) endConcentration(s, who, content, out);
    }
    for (const cl of c.classes) {
      if (long) {
        cl.hitDiceSpent = 0;
        continue;
      }
      const die = content.classes[cl.classId]?.hitDie;
      while (die && c.hp.current > 0 && c.hp.current < c.hp.max && (cl.hitDiceSpent ?? 0) < cl.level) {
        cl.hitDiceSpent = (cl.hitDiceSpent ?? 0) + 1;
        applyHealing(s, who, Math.max(1, rollDie(s.rng, die) + abilityMod(c.abilities.con)), content, out);
      }
    }
    for (const status of [...c.statuses])
      if (expires(status.duration, long)) removeStatusInstance(s, who, status.id, content, out);
    if (c.grantedActions)
      c.grantedActions = c.grantedActions.filter((g) => {
        if (!expires(g.duration, long)) return true;
        emit(s, out, { t: 'actionRevoked', who, action: g.action, grantId: g.id });
        return false;
      });
    endStatusesOnEvent(s, who, long ? 'restLong' : 'restShort', {}, content, out);
    for (const [res, pool] of Object.entries(c.resources)) {
      if (res === 'spellSlot' && !long) {
        // Магия договора (колдун): ячейки договора восстанавливаются на короткий отдых.
        const pactByLevel: number[] = [];
        for (const cl of c.classes) {
          if (content.classes[cl.classId]?.spellcasting?.progression !== 'pact' || cl.level <= 0) continue;
          const spec = pactSlotSpec(cl.level);
          while (pactByLevel.length < spec.level) pactByLevel.push(0);
          pactByLevel[spec.level - 1] = (pactByLevel[spec.level - 1] ?? 0) + spec.count;
        }
        if (pactByLevel.length > 0 && pool.byLevel) {
          let restored = 0;
          const maxArr = pool.byLevelMax ?? pactByLevel;
          for (let i = 0; i < pactByLevel.length; i++) {
            const pCount = pactByLevel[i] ?? 0;
            if (pCount <= 0) continue;
            while (pool.byLevel.length <= i) pool.byLevel.push(0);
            const cur = pool.byLevel[i] ?? 0;
            const cap = maxArr[i] ?? pCount;
            const next = Math.min(cap, cur + pCount);
            if (next > cur) {
              pool.byLevel[i] = next;
              restored += next - cur;
            }
          }
          if (restored > 0) {
            pool.current = Math.min(pool.max, pool.current + restored);
            emit(s, out, { t: 'resource', who, res, delta: restored });
          }
        }
        continue;
      }
      const partial = content.resources[res]?.shortRestRestore;
      if (!long && partial) {
        const delta = Math.min(partial, pool.max - pool.current);
        pool.current += delta;
        if (delta) emit(s, out, { t: 'resource', who, res, delta });
        continue;
      }
      const recharge =
        res === 'bardicInspiration' && featuresOf(c, content).includes('fontOfInspiration')
          ? 'shortRest'
          : (content.resources[res]?.recharge ?? (res === 'spellSlot' ? 'longRest' : 'never'));
      if (
        recharge !== 'shortRest' &&
        !(long && (recharge === 'longRest' || (typeof recharge === 'object' && 'dawn' in recharge)))
      )
        continue;
      const delta = pool.max - pool.current;
      pool.current = pool.max;
      if (pool.byLevelMax) pool.byLevel = [...pool.byLevelMax];
      if (delta) emit(s, out, { t: 'resource', who, res, delta });
    }
  }
  const curRound = s.combat?.round ?? 1;
  for (const c of Object.values(s.entities)) {
    if (!c.summon?.ephemeral) continue;
    const actionDur = content.actions[c.summon.sourceAction]?.spell?.duration;
    const expired =
      c.summon.expiresAtRound !== undefined
        ? long
          ? c.summon.expiresAtRound - curRound <= 4800
          : c.summon.expiresAtRound - curRound < 600
        : long
          ? durationExpiresOnLongRest(actionDur)
          : isShortDuration(actionDur);
    if (expired) despawnSummon(s, c.id, content, out);
  }
  for (const h of [...s.hazards]) {
    const defDur = content.hazards[h.hazard]?.duration;
    const expired =
      h.expiresAtRound !== undefined
        ? long
          ? h.expiresAtRound - curRound <= 4800
          : h.expiresAtRound - curRound < 600
        : long
          ? durationExpiresOnLongRest(defDur)
          : isShortDuration(defDur);
    if (!expired) continue;
    const idx = s.hazards.indexOf(h);
    if (idx >= 0) s.hazards.splice(idx, 1);
    emit(s, out, { t: 'hazard', op: 'removed', hazard: { ...h, center: { ...h.center } } });
  }
  emit(s, out, { t: 'rested', kind });
}
