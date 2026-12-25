import { relationOf } from '../conditions/predicates';
import { effectiveAction } from '../pipeline/declare';
import { addUsage, usageOf } from '../pipeline/economy';
import { resolveSave } from '../pipeline/saves';
import type { Session } from '../pipeline/session';
import { creatureInArea, creaturesInArea, resolveArea } from '../pipeline/targets';
import type { Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';

// A moving emanation: entering (either participant moves) or ending a turn inside.
// Reuse the spell's actual save packet, never recast or spend another slot.
export function pulseGuardians(draft: GameState, session: Session, who: string, out: GameEvent[], path?: Vec3[]) {
  const spell = session.content.actions.spiritGuardians;
  if (spell?.targeting.type !== 'area') return;
  for (const actor of Object.values(draft.entities)) {
    const conc = actor.concentration;
    if (conc?.actionId !== spell.id) continue;
    const area = resolveArea(actor, spell.targeting, undefined, undefined);
    if (!area) continue;
    const entities = creaturesInArea(draft, session.map, area, {
      content: session.content,
      sourceId: actor.id,
    }).filter((id) => {
      const t = draft.entities[id];
      if (
        !t ||
        (id !== who && (!path || actor.id !== who)) ||
        relationOf(actor, t) !== 'enemy' ||
        usageOf(actor, 'turn', `guardians:${id}`)
      )
        return false;
      const start = path?.[0];
      if (
        start &&
        creatureInArea(
          id === who ? { ...t, pos: start } : t,
          actor.id === who ? { ...area, origin: { ...start, y: start.y + area.origin.y - actor.pos.y } } : area,
        )
      )
        return false;
      addUsage(actor, 'turn', `guardians:${id}`);
      return true;
    });
    if (!entities.length) continue;
    const event = { action: spell.id, slotLevel: conc.slotLevel };
    resolveSave(
      draft,
      session,
      {
        actor,
        def: effectiveAction(spell, { ...event, variant: conc.variant }, actor),
        targets: { entities, props: [], area },
        base: { roles: { self: actor.id, caster: actor.id }, event, slotLevel: conc.slotLevel },
        event,
        origin: actor.pos,
      },
      out,
    );
  }
}
