import {
  type ActionDef,
  type ContentBundle,
  type Creature,
  type GameEvent,
  type GameState,
  type HazardInstance,
  wallBlocks,
} from '@luprodo/rules';
import { stonePanel } from '@luprodo/rules/src/spatial/walls';

const walls = ['wallOfIce', 'wallOfStone', 'wallOfForce'];
export const RELEASE_WALL = 'releaseWall';

/** A normal free action, granted only while the wall is maintained. The rules
 * pipeline handles ownership, revocation, events, undo and replay. */
export function withWallRelease(base: ContentBundle): ContentBundle {
  if (base.actions[RELEASE_WALL]) return base;
  const actions = { ...base.actions };
  const grant = (outcomes: ActionDef['outcomes']): ActionDef['outcomes'] => ({
    ...outcomes,
    once: [...(outcomes.once ?? []), { e: 'grantAction', action: RELEASE_WALL, until: 'concentration' }],
  });
  for (const id of walls) {
    const def = actions[id];
    if (!def?.spell?.concentration) continue;
    actions[id] = {
      ...def,
      outcomes: grant(def.outcomes),
      variants: def.variants?.map((v) =>
        v.patch.outcomes ? { ...v, patch: { ...v.patch, outcomes: grant(v.patch.outcomes) } } : v,
      ),
    };
  }
  const name = 'game.releaseWall.name',
    description = 'game.releaseWall.description';
  actions[RELEASE_WALL] = {
    id: RELEASE_WALL,
    source: 'original',
    license: 'project',
    name,
    description,
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    requires: { p: 'isConcentrating', who: 'self', actions: walls },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'endConcentration', who: 'self' }] },
  };
  return {
    ...base,
    actions,
    loc: {
      en: { ...base.loc.en, [name]: 'Dismiss wall', [description]: 'End concentration on your wall.' },
      ru: { ...base.loc.ru, [name]: 'Рассеять стену', [description]: 'Прекратить концентрацию на стене.' },
    },
  };
}

const progressKey = (id: string) => `ai.wallProgress:${id}`;
/** Keep the last effective round on the serializable snapshot, not in mutable
 * AI memory: probes, replay and resumed games must all choose the same move. */
export function trackWallProgress(s: GameState, events: GameEvent[]) {
  for (const event of events) {
    if (event.t === 'concentration' && walls.includes(event.actionId)) {
      if (event.op === 'end') delete s.flags[progressKey(event.who)];
      else s.flags[progressKey(event.who)] = s.combat?.round ?? 0;
    }
    if (
      event.t === 'damage' &&
      event.amount > 0 &&
      event.source &&
      s.combat &&
      s.flags[progressKey(event.source)] !== undefined
    )
      s.flags[progressKey(event.source)] = s.combat.round;
  }
}

export function stalledBehindWall(s: GameState, actor: Creature, hostiles: Creature[], content: ContentBundle) {
  const last = s.flags[progressKey(actor.id)];
  if (!actor.concentration || typeof last !== 'number' || (s.combat?.round ?? 0) - last < 2 || !hostiles.length)
    return false;
  const own = { ...s, hazards: s.hazards.filter((h) => h.concentrationOf === actor.id) };
  return hostiles.every((e) => wallBlocks(own, content, actor.pos, e.pos, 'blocksProjectiles'));
}

/** Test each panel separately: a ray crossing both faces of an enclosure
 * still needs a first breach, even though removing one won't clear the ray. */
export function blockingPanels(s: GameState, actor: Creature, hostiles: Creature[], content: ContentBundle) {
  return s.hazards.flatMap((wall: HazardInstance) => {
    const panel = stonePanel(wall);
    const def = panel && content.props?.[panel.kind]?.breakable;
    if (!panel || !def || s.props[panel.id]?.destroyed) return [];
    const isolated = { ...s, hazards: [wall] };
    const enemies = hostiles.filter(
      (e) =>
        wallBlocks(isolated, content, actor.pos, e.pos, 'blocksProjectiles') ||
        wallBlocks(isolated, content, actor.pos, e.pos, 'blocksMovement'),
    );
    if (!enemies.length) return [];
    const permanent = wall.hazard === 'wallOfStone';
    return [
      {
        panel,
        hp: s.props[panel.id]?.hp ?? def.hp,
        ac: def.ac ?? 10,
        remaining: permanent ? Infinity : (wall.expiresAtRound ?? Infinity) - (s.combat?.round ?? 0),
        enemies,
      },
    ];
  });
}
