import { grappleHands } from '../combat/grapple';
import { type Draft, reject } from '../context';
import { emit } from '../events/emit';
import { BASE_REACH, EPS } from '../pipeline/targets';
import { EQUIP_SLOTS, equippedItem } from '../queries/creature';
import { creatureDistance, distanceToPoint } from '../spatial/footprint';
import { removeStatuses } from '../statuses/apply';
import type { Command } from '../types/commands';
import type { ContentBundle } from '../types/content';
import type { ItemDefId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, EquipSlot, GameState } from '../types/state';

export function createItem(s: GameState, content: ContentBundle, defId: ItemDefId): string {
  const def = content.items[defId];
  if (!def) reject('noItem');
  let id: string;
  do {
    s.nextItemId = (s.nextItemId ?? 0) + 1;
    id = `item:${s.nextItemId}`;
  } while (s.items[id]);
  s.items[id] = { id, defId, ...(def.charges ? { charges: def.charges.max } : {}) };
  return id;
}

export function receiveItem(d: Draft, c: Creature, itemId: string, op: 'gained' | 'transferred' = 'gained'): void {
  const { s, content, out } = d;
  const item = s.items[itemId];
  if (!item) reject('noItem');
  const coins = content.items[item.defId]?.currencyCp;
  if (coins !== undefined && s.party.members.includes(c.id)) {
    s.party.gold = (s.party.gold ?? 0) + coins;
    delete s.items[itemId];
  } else c.inventory.push(itemId);
  emit(s, out, { t: 'item', op, who: c.id, itemId, defId: item.defId });
}

function unequip(d: Draft, c: Creature, slot: EquipSlot): void {
  const itemId = c.equipment[slot];
  if (!itemId) return;
  delete c.equipment[slot];
  c.inventory.push(itemId);
  emit(d.s, d.out, { t: 'item', op: 'unequipped', who: c.id, slot, itemId, defId: d.s.items[itemId]?.defId });
}

export function equip(d: Draft, cmd: Extract<Command, { t: 'equip' | 'unequip' }>): void {
  const { s, content, out } = d;
  const { actor, slot } = cmd;
  const c = s.entities[actor];
  if (!c) reject('noActor');
  if (cmd.t === 'unequip') {
    if (!c.equipment[slot]) reject('noItem');
    unequip(d, c, slot);
    return;
  }
  const { itemId } = cmd;
  const item = s.items[itemId];
  if (!item) reject('noItem');
  const def = content.items[item.defId];
  if (!def?.slots) reject('notEquippable');
  if (!def.slots.includes(slot)) reject('wrongSlot');
  if (grappleHands(s, c.id).has(slot)) reject('wielding');
  if (c.equipment[slot] === itemId) return;
  for (const other of EQUIP_SLOTS) if (c.equipment[other] === itemId) unequip(d, c, other);
  const i = c.inventory.indexOf(itemId);
  if (i < 0) reject('noItem');
  c.inventory.splice(i, 1);
  if (slot === 'mainHand' && def.weapon?.properties.includes('twoHanded')) unequip(d, c, 'offHand');
  if (slot === 'offHand' && equippedItem(s, c, 'mainHand', content)?.def.weapon?.properties.includes('twoHanded'))
    unequip(d, c, 'mainHand');
  unequip(d, c, slot);
  c.equipment[slot] = itemId;
  if (def.armor?.category === 'heavy') removeStatuses(s, actor, 'rage', content, out);
  emit(s, out, { t: 'item', op: 'equipped', who: actor, slot, itemId, defId: item.defId });
}

export function dropThrown(s: GameState, c: Creature, slot: EquipSlot, at: Vec3, out: GameEvent[]): void {
  const itemId = c.equipment[slot];
  if (!itemId) return;
  const prop = `pickup:${itemId}`;
  delete c.equipment[slot];
  s.pickups ??= {};
  s.pickups[prop] = { ...at };
  s.props[prop] = { open: true, lootIds: [itemId] };
  emit(s, out, { t: 'item', op: 'dropped', who: c.id, slot, itemId, prop, defId: s.items[itemId]?.defId });
  emit(s, out, { t: 'prop', prop, change: { open: true, lootIds: [itemId] } });
}

export function transferItem(d: Draft, { from, to, itemId }: Extract<Command, { t: 'transferItem' }>): void {
  const { s, out, map } = d;
  const dest = s.entities[to];
  if (!dest || !s.party.members.includes(to)) reject('notInParty');
  if (s.combat) {
    const actorId = s.combat.turn.actorId;
    const acting = to === actorId ? dest : typeof from === 'string' && from === actorId ? s.entities[from] : undefined;
    if (!acting) reject('notYourTurn');
    if (acting.life.state !== 'alive') reject(acting.life.state === 'dead' ? 'actorDead' : 'actorDown');
  }
  if (typeof from === 'string') {
    const owner = s.entities[from];
    if (!owner) reject('noEntity');
    if (
      !s.party.members.includes(from) &&
      (owner.life.state !== 'dead' || creatureDistance(owner, dest) > BASE_REACH + EPS)
    )
      reject('cannotInteract');
    for (const slot of EQUIP_SLOTS) if (owner.equipment[slot] === itemId) unequip(d, owner, slot);
    const idx = owner.inventory.indexOf(itemId);
    if (idx < 0) reject('noItem');
    owner.inventory.splice(idx, 1);
    if (s.combat?.extraTurns && from !== to) delete s.combat.extraTurns;
  } else {
    const { prop } = from;
    const st = s.props[prop];
    const pos = s.pickups?.[prop] ?? map.def.props.find((p) => p.id === prop)?.pos;
    if (!st || !pos) reject('noProp');
    if (st.destroyed && !s.pickups?.[prop]) reject('propDestroyed');
    if (st.locked) reject('locked');
    if (distanceToPoint(dest, pos) > BASE_REACH + EPS) reject('outOfRange');
    if (!st.lootIds?.includes(itemId)) reject('noItem');
    st.lootIds = st.lootIds.filter((id) => id !== itemId);
    if (!st.lootIds.length && s.pickups?.[prop]) {
      delete s.pickups[prop];
      delete s.props[prop];
    }
    emit(s, out, { t: 'prop', prop, change: { lootIds: [...st.lootIds] } });
  }
  receiveItem(d, dest, itemId, 'transferred');
}
