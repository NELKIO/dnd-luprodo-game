import { expect, it } from 'vitest';
import { applyCommand, queries } from '../src';
import { campaign, required } from './fixtures/campaign';

it('pick lock, loot, shield AC, two handed releases off hand', () => {
  const { s, play, content, map } = campaign();
  required(s.entities.a).abilities.dex = 40;
  const target = { prop: 'safe' };
  const r = play({ t: 'interact', verb: 'pickLock', actor: 'a', target });
  expect(r.events).toContainEqual(
    expect.objectContaining({ t: 'roll', roll: expect.objectContaining({ skill: 'sleightOfHand' }) }),
  );
  expect(r.state.props.safe?.locked).toBe(false);
  const loot = applyCommand(r.state, { t: 'interact', verb: 'loot', actor: 'a', target }, content, map);
  if (!loot.ok) throw Error();
  const itemId = required(loot.state.entities.a?.inventory[0]);
  const equipped = applyCommand(loot.state, { t: 'equip', actor: 'a', itemId, slot: 'offHand' }, content, map);
  if (!equipped.ok) throw Error();
  expect(queries.ac(equipped.state, 'a', content)).toBe(queries.ac(s, 'a', content) + 2);
  equipped.state.items.sword = { id: 'sword', defId: 'great' };
  required(equipped.state.entities.a).inventory.push('sword');
  content.items.great = {
    ...required(content.items.longsword),
    id: 'great',
    weapon: { ...required(content.items.longsword?.weapon), properties: ['twoHanded'] },
  };
  const res = applyCommand(equipped.state, { t: 'equip', actor: 'a', itemId: 'sword', slot: 'mainHand' }, content, map);
  if (!res.ok) throw Error();
  expect(required(res.state.entities.a).equipment.offHand).toBeUndefined();
  expect(res.state.entities.a?.inventory).toContain(itemId);
});
it('key opens with no roll', () => {
  const { s, content, play } = campaign();
  content.items.key = { ...required(content.items.shield), kind: 'key', id: 'key', key: { props: ['safe'] } };
  s.items.k = { id: 'k', defId: 'key' };
  required(s.entities.a).inventory.push('k');
  const r = play({ t: 'interact', actor: 'a', verb: 'open', target: { prop: 'safe' } });
  expect(r.state.props.safe).toMatchObject({ open: true, locked: false });
  expect(r.events.some((e) => e.t === 'roll')).toBe(false);
});
