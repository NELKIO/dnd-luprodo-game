import {
  type ActionDef,
  activeStatusIds,
  type ContentBundle,
  type Creature,
  type DamageType,
  type GameState,
  globeBlocksSpell,
  resistanceOf,
  toMeters,
  touchesHazard,
  type Vec3,
} from '@luprodo/rules';
import { actionIds } from '../rulesAdapter';

/** A granted repeat (e.g. Sunbeam) has no slot cost or spell declaration of its own. */
export function spellLevelOf(actor: Creature, def: ActionDef, content: ContentBundle): number | undefined {
  if (def.spell) return def.spell.level;
  if (def.tags.includes('spell')) return 0;
  if (actor.concentration && actor.grantedActions?.some((g) => g.action === def.id && g.concentrationOf === actor.id)) {
    return content.actions[actor.concentration.actionId]?.spell?.level;
  }
  return undefined;
}

export function arcanumCost(actor: Creature, def: ActionDef): string | undefined {
  const circle = def.spell?.level;
  if ((circle === 6 || circle === 7 || circle === 8) && actor.mysticArcanum?.[circle] === def.id) {
    return `mysticArcanum${circle}`;
  }
  return undefined;
}

export function inAntimagic(s: GameState, c: Creature, content: ContentBundle, pos = c.pos): boolean {
  if (c.statuses.some((st) => st.statusId === 'antimagicSuppressed' || st.statusId === 'antimagicField')) return true;
  return s.hazards.some((h) => h.hazard === 'antimagicField' && touchesHazard(c, pos, h, content));
}

/** Use the printed level even for upcasts. A globe is directional; antimagic is not. */
export function spellBlocked(
  s: GameState,
  from: Vec3,
  target: Creature,
  level: number | undefined,
  content: ContentBundle,
): boolean {
  return level !== undefined && (inAntimagic(s, target, content) || globeBlocksSpell(s, from, target.pos, level));
}

export function damageFactor(
  s: GameState,
  actor: Creature,
  target: Creature,
  type: DamageType,
  action: string,
  content: ContentBundle,
): number {
  const r = resistanceOf(s, target.id, type, content, actor.id, { action });
  return r.immune ? 0 : (r.resist ? 0.5 : 1) * (r.vulnerable ? 2 : 1);
}

/** Don't spend the party's best slot to ward against weapons, exhausted casters, or spells cast inside the dome. */
export function wardScore(
  s: GameState,
  actor: Creature,
  allies: Creature[],
  hostiles: Creature[],
  content: ContentBundle,
  globe: boolean,
  slot: number,
): number {
  const radius = toMeters({ ft: globe ? 10 : 30 });
  const inside = (c: Creature) =>
    Math.hypot(c.pos.x - actor.pos.x, c.pos.z - actor.pos.z, c.pos.y - actor.pos.y) <= radius;
  const statuses = activeStatusIds(actor, content);
  if (
    globe
      ? s.hazards.some((h) => h.hazard === 'globeOfInvulnerability' && touchesHazard(actor, actor.pos, h, content))
      : statuses.has('circleOfPower') || statuses.has('circleWard')
  )
    return 0;
  const protectedCount = allies.filter(
    (a) => a.life.state === 'alive' && inside(a) && !inAntimagic(s, a, content),
  ).length;
  let threats = 0;
  for (const enemy of hostiles) {
    if ((globe && inside(enemy)) || inAntimagic(s, enemy, content)) continue;
    const dangerous = actionIds(s, enemy, content).some((id) => {
      const def = content.actions[id];
      if (!def?.spell || !def.tags.includes('harmful')) return false;
      const spellLevel = def.spell?.level;
      if (spellLevel === undefined) return false;
      if (
        globe
          ? spellLevel === 0 || spellLevel >= slot
          : def.resolution.kind !== 'save' && def.targeting.type !== 'point'
      ) {
        return false;
      }
      const pool = arcanumCost(enemy, def);
      if (pool) return (enemy.resources[pool]?.current ?? 0) > 0;
      return (
        !def.costs?.some((cost) => cost.res === 'spellSlot') ||
        enemy.resources.spellSlot?.byLevel?.some((n, i) => n > 0 && i + 1 >= spellLevel) === true
      );
    });
    if (dangerous) threats++;
  }
  if (!threats || !protectedCount) return 0;
  const shelteredEnemies = globe ? hostiles.filter(inside).length : 0;
  return (globe ? 43 : 36) + Math.min(3, threats) * 18 + Math.min(5, protectedCount) * 13 - shelteredEnemies * 25;
}
