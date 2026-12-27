import { reject } from '../context';
import { emit } from '../events/emit';
import type { PipelineOp, Session } from '../pipeline/session';
import { flatDistance } from '../spatial/footprint';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';
import { previewDevice } from './fieldQueries';
import { afterEvents, teleportThroughGate } from './hazards';

/** Runs inside runOp, including on replay. A failed cage save is a paid attempt, not a legality failure. */
export function useFieldDevice(
  s: GameState,
  session: Session,
  op: Extract<PipelineOp, { t: 'device' }>,
  out: GameEvent[],
) {
  const b = s.combat;
  const field = b?.field;
  const actor = s.entities[op.actor];
  const prop = s.props[op.prop];
  const def = session.content.maps[s.mapId];
  if (!actor || !prop || !b || !field || !def?.field || !session.map) reject('invalidTarget');
  const preview = previewDevice(s, session.content, actor, op.prop, session.map);
  if (!preview?.ok) reject(preview?.reason ?? 'invalidTarget');
  const { device } = preview;
  b.turn.bonusUsed = true;
  b.turn.deviceUsed = true;
  if (device.kind === 'relay') {
    field.usedRound[device.prop] = b.round;
    // Pair by the arrival pad at the declared anchor, not by the displaced landing position.
    const partner = def.props
      .filter((p) => p.id !== device.prop && def.field?.devices.some((d) => d.kind === 'relay' && d.prop === p.id))
      .sort((a, b) => flatDistance(a.pos, device.exit) - flatDistance(b.pos, device.exit))[0];
    if (partner && flatDistance(partner.pos, device.exit) <= 2 && Math.abs(partner.pos.y - device.exit.y) <= 0.25)
      field.usedRound[partner.id] = b.round;
    const from = out.length;
    teleportThroughGate(s, session, actor, device.exit, out);
    afterEvents(s, session, from, out.length, out);
    return;
  }
  prop.active = true;
  emit(s, out, { t: 'prop', prop: op.prop, change: { active: true } });
  if (device.kind === 'quench') {
    field.warnings = field.warnings.filter((w) => !preview.cancels.includes(w.id));
    for (const id of preview.cancels) emit(s, out, { t: 'fieldCancelled', id, reason: 'quench' });
  }
}
