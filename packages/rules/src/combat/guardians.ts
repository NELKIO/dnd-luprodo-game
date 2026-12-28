import { inNullField } from '../combat/antimagic';
import { relationOf } from '../conditions/predicates';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { effectiveAction } from '../pipeline/declare';
import { addUsage, usageOf } from '../pipeline/economy';
import { resolveSave } from '../pipeline/saves';
import type { Session } from '../pipeline/session';
import { creatureInArea, creaturesInArea, resolveArea } from '../pipeline/targets';
import { globeBlocksSpell } from '../spatial/walls';
import type { Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { closestPointOnSegment } from './auras';

// A moving emanation: entering (either participant moves, including drive-by) or ending a turn inside.
import { isTimeStoppedForOther } from './timeStop';
// Reuse the spell's actual save packet, never recast or spend another slot.
export function pulseGuardians(draft: GameState, session: Session, who: string, out: GameEvent[], path?: Vec3[]) {
  const spell = session.content.actions.spiritGuardians;
  if (spell?.targeting.type !== 'area') return;
  const content = session.content;
  for (const actor of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (isTimeStoppedForOther(draft, actor.id)) continue;
    const conc = actor.concentration;
    if (conc?.actionId !== spell.id || inNullField(draft, actor.pos, actor.size)) continue;
    if (
      actor.life.state === 'dead' ||
      actor.fled ||
      isBanished(draft, actor, content) ||
      isEnclosedSphere(draft, actor, content)
    )
      continue;
    const area = resolveArea(actor, spell.targeting, undefined, undefined);
    if (!area) continue;
    let entities: string[];
    if (path && path.length >= 2) {
      const start = path[0] as Vec3;
      const movingActor = actor.id === who;
      const candidates = movingActor
        ? Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))
        : draft.entities[who]
          ? [draft.entities[who]]
          : [];
      entities = [];
      for (const t of candidates) {
        if (
          !t ||
          t.id === actor.id ||
          t.life.state === 'dead' ||
          t.fled ||
          inNullField(draft, t.pos, t.size) ||
          globeBlocksSpell(draft, actor.pos, t.pos, 3) ||
          isBanished(draft, t, content) ||
          isEnclosedSphere(draft, t, content) ||
          relationOf(actor, t) !== 'enemy' ||
          usageOf(actor, 'turn', `guardians:${t.id}`)
        )
          continue;
        const inAt = (pos: Vec3) =>
          creatureInArea(
            movingActor ? t : { ...t, pos },
            movingActor ? { ...area, origin: { ...pos, y: pos.y + area.origin.y - actor.pos.y } } : area,
          );
        let wasOutside = !inAt(start);
        let entered = false;
        const refPos = movingActor ? t.pos : actor.pos;
        for (let i = 0; i + 1 < path.length; i++) {
          const a = path[i] as Vec3;
          const b = path[i + 1] as Vec3;
          if (!wasOutside && !inAt(a)) wasOutside = true;
          if (wasOutside) {
            const closest = closestPointOnSegment(a, b, refPos);
            if (inAt(closest) || inAt(b)) {
              entered = true;
              break;
            }
          } else if (!inAt(b)) {
            wasOutside = true;
          }
        }
        if (!entered) continue;
        addUsage(actor, 'turn', `guardians:${t.id}`);
        entities.push(t.id);
      }
    } else {
      entities = creaturesInArea(draft, session.map, area, {
        content,
        sourceId: actor.id,
      }).filter((id) => {
        const t = draft.entities[id];
        if (
          !t ||
          inNullField(draft, t.pos, t.size) ||
          globeBlocksSpell(draft, actor.pos, t.pos, 3) ||
          id !== who ||
          relationOf(actor, t) !== 'enemy' ||
          usageOf(actor, 'turn', `guardians:${id}`)
        )
          return false;
        addUsage(actor, 'turn', `guardians:${id}`);
        return true;
      });
    }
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
