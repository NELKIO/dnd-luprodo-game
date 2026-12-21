import { type Draft, reject, scenarioOf } from '../context';
import { emit } from '../events/emit';
import { makeSession } from '../pipeline/resolve';
import { checkRolled } from '../pipeline/saves';
import { BASE_REACH, EPS } from '../pipeline/targets';
import { d20Test } from '../rolls/d20';
import { creatureDistance, distanceToPoint, flatDistance } from '../spatial/footprint';
import { startDialogue } from '../story/dialogue';
import type { Command } from '../types/commands';
import type { Vec3 } from '../types/core';
import type { PropState } from '../types/state';
import { moveTo } from './exploration';
import { transferItem } from './items';

export function interact(d: Draft, { actor, verb, target }: Extract<Command, { t: 'interact' }>): void {
  const { s, content, map, out } = d;
  const c = s.entities[actor];
  if (!c) reject('noActor');
  if (!target || typeof target !== 'object') reject('invalidTarget');
  if ('entity' in target) {
    const other = s.entities[target.entity];
    if (!other) reject('noEntity');
    if (creatureDistance(c, other) > BASE_REACH + EPS) reject('outOfRange');
    if (verb === 'loot' && other.life.state === 'dead') {
      for (const itemId of [...other.inventory, ...Object.values(other.equipment)])
        transferItem(d, { t: 'transferItem', itemId, from: other.id, to: actor });
      return;
    }
    if (verb !== 'talk' || other.life.state !== 'alive') reject('cannotInteract');
    const scenario = scenarioOf(d);
    const id = scenario?.dialogues.find((id) => {
      const def = content.dialogues[id];
      const start = def?.nodes[def.start];
      if (!start || !('speaker' in start) || start.speaker !== other.id) return false;
      const required = def?.requiresPartyItem;
      return (
        !required ||
        s.party.members.some((member) =>
          s.entities[member]?.inventory.some((item) => s.items[item]?.defId === required),
        )
      );
    });
    if (!id) reject('unknownDialogue');
    startDialogue(d, id, actor, other.id);
    return;
  }
  const { prop } = target;
  const def = map.def.props.find((p) => p.id === prop);
  const pos = s.pickups?.[prop] ?? def?.pos;
  const st = s.props[prop];
  if (!pos || !st) reject('noProp');
  if (st.destroyed) reject('propDestroyed');
  if (verb === 'talk' || !(def?.interact?.includes(verb) || (verb === 'loot' && s.pickups?.[prop])))
    reject('cannotInteract');
  if (verb === 'climb') {
    const nearProp = (p: Vec3) => flatDistance(p, pos) <= BASE_REACH + EPS && Math.abs(pos.y - p.y) <= BASE_REACH + EPS;
    const link = map.def.climbLinks?.find((l) => l.kind === 'ladder' && (nearProp(l.from) || nearProp(l.to)));
    if (!link) reject('noPath');
    const distFrom = distanceToPoint(c, link.from);
    const distTo = distanceToPoint(c, link.to);
    if (Math.min(distFrom, distTo) > BASE_REACH + EPS) reject('outOfRange');
    const dest = distFrom <= distTo ? link.to : link.from;
    moveTo(d, actor, dest, false, true);
    return;
  }
  if (distanceToPoint(c, pos) > BASE_REACH + EPS) reject('outOfRange');
  const change = (patch: PropState, fx?: 'unlock' | 'open') => {
    Object.assign(st, patch);
    emit(s, out, { t: 'prop', prop, change: patch, ...(fx ? { fx } : {}) });
  };
  const key = c.inventory.some((id) => {
    const item = s.items[id];
    return item && content.items[item.defId]?.key?.props.includes(prop);
  });
  if (verb === 'pickLock') {
    if (!st.locked) reject('notLocked');
    if (!key) {
      if (def?.lockDc === undefined) reject('cannotInteract');
      const roll = d20Test(
        s,
        {
          kind: 'check',
          who: actor,
          ability: 'dex',
          skill: 'sleightOfHand',
          target: { kind: 'DC', value: def.lockDc },
        },
        content,
      );
      emit(s, out, { t: 'roll', roll });
      checkRolled(s, makeSession(content, map, []), actor, undefined, out);
      if (roll.outcome === 'failure' || roll.outcome === 'critFailure') return;
    }
    change({ locked: false }, 'unlock');
    return;
  }
  if (verb === 'use') {
    if (st.locked && !key) reject('locked');
    change({ active: !st.active });
    return;
  }
  if (st.locked && !key) reject('locked');
  if (!st.open || st.locked) change({ open: true, locked: false }, 'open');
  if (verb === 'loot')
    for (const itemId of [...(st.lootIds ?? [])])
      transferItem(d, { t: 'transferItem', itemId, from: target, to: actor });
}
