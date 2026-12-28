/**
 * Концентрация (`02_combat.md` §9, документ 11 §10): одна на существо; новое заклинание с концентрацией
 * прерывает текущее; урон → спасбросок Телосложения Сл max(10, ⌊урон/2⌋), не больше 30 (2024);
 * недееспособность или 0 хитов — конец. Конец снимает все статусы, которые держит концентрация.
 */
import { detonate } from '../combat/seventh';
import { despawnSummon } from '../combat/summons';
import type { EffectHooks } from '../effects/context';
import { emit } from '../events/emit';
import type { Session } from '../pipeline/session';
import { featuresOf } from '../queries/creature';
import { rollSave } from '../rolls/save';
import type { ContentBundle } from '../types/content';
import type { ActionId, EntityId } from '../types/core';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { applyStatus, removeStatusInstance } from './apply';
import { isPermanentBanish } from './tick';

export const CONCENTRATION_DC_MIN = 10;
export const CONCENTRATION_DC_MAX = 30;

export function concentrationDc(damage: number): number {
  return Math.min(CONCENTRATION_DC_MAX, Math.max(CONCENTRATION_DC_MIN, Math.floor(damage / 2)));
}

/** Начинает концентрацию на `actionId`; прежняя концентрация заканчивается. Пишет `concentration{op:'start'}`. */
export function startConcentration(
  draft: GameState,
  who: EntityId,
  actionId: ActionId,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
): void {
  const c = draft.entities[who];
  if (!c) throw new Error(`rules.error.noEntity: ${who}`);
  endConcentration(draft, who, content, out, { session });
  if (c.life.state !== 'alive') return;
  const duration = content.actions[actionId]?.spell?.duration;
  const rounds =
    typeof duration === 'object'
      ? 'rounds' in duration
        ? duration.rounds
        : 'minutes' in duration
          ? duration.minutes * 10
          : 'hours' in duration
            ? duration.hours * 600
            : undefined
      : undefined;
  c.concentration = {
    actionId,
    statusIds: [],
    ...(rounds && draft.combat ? { expiresAtRound: draft.combat.round + rounds } : {}),
  };
  emit(draft, out, { t: 'concentration', who, op: 'start', actionId });
}

/**
 * Заканчивает концентрацию: `concentration{op:'end'}`, затем снимает статусы из `statusIds`
 * (и любые экземпляры с `concentrationOf === who`). Без концентрации — ничего.
 */
export function endConcentration(
  draft: GameState,
  who: EntityId,
  content: ContentBundle,
  out: GameEvent[],
  opts?: { expiredNaturally?: boolean; reason?: 'expired' | 'dispelled' | 'concentrationBroken'; session?: Session },
): void {
  const c = draft.entities[who];
  const conc = c?.concentration;
  if (!c || !conc) return;
  delete c.concentration;
  emit(draft, out, { t: 'concentration', who, op: 'end', actionId: conc.actionId });
  for (const h of [...draft.hazards])
    if (h.concentrationOf === who) {
      if (h.hazard === 'wallOfStone' && (opts?.expiredNaturally || opts?.reason === 'expired')) {
        delete h.concentrationOf;
        delete h.expiresAtRound;
        delete h.spellLevel;
        continue;
      }
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      if (
        ['wallOfStone', 'wallOfIce', 'bonesOfTheEarth', 'wallOfForce', 'forcecage', 'forcecageBox'].includes(h.hazard)
      )
        delete draft.props[h.id];
      emit(draft, out, { t: 'hazard', op: 'removed', hazard: { ...h, center: { ...h.center } } });
      if (h.hazard === 'delayedBlastFireball') detonate(draft, c, h, content, out, opts?.session);
    }
  const concLevelKey = `concLevels:${who}`;
  const entities = Object.values(draft.entities);
  for (const e of entities) {
    for (const s of [...e.statuses]) {
      if (!e.statuses.includes(s)) continue;
      const lvlDelta = Number(s.params?.[concLevelKey] ?? 0);
      if (lvlDelta <= 0 || s.level === undefined) continue;
      const next = s.level - lvlDelta;
      if (s.params) delete s.params[concLevelKey];
      if (next <= 0) {
        removeStatusInstance(draft, e.id, s.id, content, out);
      } else {
        s.level = next;
        if (s.concentrationOf === who) delete s.concentrationOf;
      }
    }
  }
  const removeTracked = (owner: (typeof entities)[number], id: string) => {
    const inst = owner.statuses.find((s) => s.id === id);
    const permBanish = opts?.expiredNaturally === true && inst ? isPermanentBanish(inst, owner, content) : false;
    if (opts?.expiredNaturally && conc.actionId === 'truePolymorph' && inst?.statusId === 'polymorph') {
      delete inst.concentrationOf;
      inst.duration = 'permanent';
      return;
    }
    const stone = opts?.expiredNaturally === true && inst?.statusId === 'turnedToStone';
    if (permBanish) owner.fled = true;
    removeStatusInstance(
      draft,
      owner.id,
      id,
      content,
      out,
      opts?.session,
      opts?.expiredNaturally ? 'expired' : 'concentrationEnded',
    );
    if (stone) applyStatus(draft, owner.id, 'petrified', { sourceId: who, duration: 'permanent' }, content, out);
  };
  for (const id of conc.statusIds) {
    const owner = entities.find((e) => e.statuses.some((s) => s.id === id));
    if (owner) removeTracked(owner, id);
  }
  for (const e of entities) {
    if (e.summon?.concentrationOf === who) {
      despawnSummon(draft, e.id, content, out);
      continue;
    }
    if (e.grantedActions)
      e.grantedActions = e.grantedActions.filter((g) => {
        if (g.concentrationOf !== who) return true;
        emit(draft, out, { t: 'actionRevoked', who: e.id, action: g.action, grantId: g.id });
        return false;
      });
    for (const s of e.statuses.filter((x) => x.concentrationOf === who)) {
      removeTracked(e, s.id);
    }
  }
}

/** Спасбросок концентрации после урона `damage`. Провал (`failure`/`critFailure`) — конец концентрации. */
export function concentrationCheck(
  draft: GameState,
  who: EntityId,
  damage: number,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
  source?: EntityId,
): void {
  const caster = draft.entities[who];
  if (!caster?.concentration) return;
  if (caster.concentration.actionId === 'huntersMark' && featuresOf(caster, content).includes('relentlessHunter'))
    return;
  const dealer = source && draft.entities[source];
  const disadvantage = !!dealer && featuresOf(dealer, content).includes('mageSlayer');
  const roll = rollSave(
    draft,
    { kind: 'concentration', who, source, disadvantage, target: { kind: 'DC', value: concentrationDc(damage) } },
    content,
    out,
    hooks,
  );
  if (roll.outcome === 'failure' || roll.outcome === 'critFailure')
    endConcentration(draft, who, content, out, { session: hooks?.session });
}
