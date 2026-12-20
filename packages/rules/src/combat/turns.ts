import { activeStatusIds } from '../conditions/predicates';
import { type Draft, reject } from '../context';
import { emit } from '../events/emit';
import { newTurnState } from '../pipeline/economy';
import { roundStartRules, turnEndRules, turnStartRules } from '../pipeline/resolve';
import { speedOf } from '../queries/speed';
import { removeStatuses } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import { endStatusesOnEvent, tickStatuses } from '../statuses/tick';
import type { ContentBundle } from '../types/content';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { awardXp } from '../world/progression';

const XP_BY_CR: Record<number, number> = {
  0: 10,
  0.125: 25,
  0.25: 50,
  0.5: 100,
  1: 200,
  2: 450,
  3: 700,
  4: 1100,
  5: 1800,
};

type TurnDraft = Omit<Draft, 'map'> & { map?: CompiledMap };

export function checkCombatEnd(d: TurnDraft): boolean {
  const { s, content, out } = d;
  const battle = s.combat;
  if (!battle || s.pendingReaction) return false;
  const combatants = battle.order.flatMap(({ entityId }) => s.entities[entityId] ?? []);
  const enemies = combatants.filter((c) => c.faction === 'hostile');
  const allies = combatants.filter((c) => c.faction === 'party');
  const active = (c: Creature) => c.life.state === 'alive' && !c.fled;
  const won = !enemies.some(active);
  if (!won && allies.some(active)) return false;
  const result = won ? 'victory' : allies.some((c) => c.fled) ? 'fled' : 'defeat';
  for (const c of combatants) {
    if (c.concentration?.actionId === 'spiritualWeapon') endConcentration(s, c.id, content, out);
    removeStatuses(s, c.id, 'notYetActed', content, out);
    endStatusesOnEvent(s, c.id, 'combatEnd', {}, content, out);
    if (c.life.state === 'alive' && !activeStatusIds(c, content).has('unconscious'))
      removeStatuses(s, c.id, 'prone', content, out);
  }
  delete s.combat;
  delete s.paths;
  s.mode = result === 'defeat' ? 'ended' : 'exploration';
  if (result === 'defeat') s.flags['scene.outcome'] = 'defeat';
  emit(s, out, { t: 'combatEnded', result });
  if (won) {
    let amount = 0;
    for (const c of enemies) {
      if (c.fled) continue;
      const def = content.creatures[c.templateId];
      amount += def?.xp ?? XP_BY_CR[def?.cr ?? -1] ?? 0;
    }
    if (amount) awardXp(d, amount);
  }
  return true;
}

export function beginTurn(
  s: GameState,
  content: ContentBundle,
  out: GameEvent[],
  map?: CompiledMap,
  newRound = false,
  hops = 0,
): void {
  const b = s.combat;
  if (!b) return;
  const actor = b.order[b.index]?.entityId;
  if (!actor) reject('noCombatants');
  if (newRound) {
    emit(s, out, { t: 'roundStarted', round: b.round });
    roundStartRules(s, out);
  }
  b.turn = newTurnState(s, actor, content, b.turn);
  emit(s, out, { t: 'turnStarted', actor });
  tickStatuses(s, { phase: 'turnStart', actor }, content, out);
  b.turn.movementLeft = speedOf(s, actor, content);
  const startStatus = turnStartRules(s, actor, content, map, out);
  if (startStatus === 'paused' || s.pendingReaction) return;
  const cur = s.entities[actor];
  if (!cur || cur.fled || cur.life.state !== 'alive') {
    const td: TurnDraft = { s, content, out, ...(map ? { map } : {}) };
    if (checkCombatEnd(td)) return;
    if (hops < b.order.length && turnEndRules(s, actor, content, map, out) === 'continue') {
      advanceTurn(td, hops + 1);
    }
  }
}

/** Продолжение после onTurnEnd, в том числе при паузе на реакции на урон поверхности. */
export function advanceTurn(d: TurnDraft, hops = 0): void {
  const { s, content, out, map } = d;
  const b = s.combat;
  if (!b || s.pendingReaction) return;
  const actor = b.turn.actorId;
  tickStatuses(s, { phase: 'turnEnd', actor }, content, out);
  emit(s, out, { t: 'turnEnded', actor });
  if (checkCombatEnd(d)) return;
  const previousRound = b.round;
  for (let i = 0; i < b.order.length; i++) {
    b.index = (b.index + 1) % b.order.length;
    if (b.index === 0) b.round++;
    const entry = b.order[b.index];
    const c = entry && s.entities[entry.entityId];
    if (!c || c.fled || c.life.state === 'dead') continue;
    beginTurn(s, content, out, map, b.round !== previousRound, hops);
    return;
  }
  reject('noCombatants');
}

export function endTurn(d: Draft, actor: string): void {
  const { s, content, out, map } = d;
  if (!s.combat) reject('notInCombat');
  if (s.combat.turn.actorId !== actor) reject('notYourTurn');
  if (turnEndRules(s, actor, content, map, out) === 'continue') advanceTurn(d);
}
