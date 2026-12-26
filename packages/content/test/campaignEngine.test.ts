import {
  applyCommand,
  applyStatus,
  type Command,
  compileMap,
  createInitialState,
  createRng,
  findPath,
  type GameState,
  hasLineOfSight,
  isGameState,
  mapView,
  ownActions,
  validateAction,
} from '@luprodo/rules';
import { expect, it } from 'vitest';
import { loadBundle, STAGE0_PACKS } from '../src';

const content = loadBundle(STAGE0_PACKS);
function requireValue<T>(x: T | undefined): T {
  if (x === undefined) throw Error('Missing fixture');
  return x;
}
const scenario = requireValue(content.scenarios['stage0-trial']);
const map = compileMap(requireValue(content.maps[scenario.mapId]));
function execute(s: GameState, cmd: Command) {
  const r = applyCommand(s, cmd, content, map);
  if (!r.ok) throw Error(JSON.stringify(r.reasons));
  return r;
}
function start() {
  let s = createInitialState({ seed: 'demo', scenario, content, map });
  expect(isGameState(s)).toBe(true);
  expect(s.dialogue?.npc).toBe('horven');
  for (const cmd of [
    { t: 'dialogueContinue' },
    { t: 'dialogueContinue' },
    { t: 'dialogueChoose', optionId: 'go' },
  ] as const)
    s = execute(s, cmd).state;
  expect(s.mode).toBe('exploration');
  return s;
}

it.each([true, false])('stage0 dialogue and spawn changes: ambush=%s', (ambush) => {
  let s = start();
  expect(s.entities.skeleton1).toBeUndefined();
  requireValue(s.entities.kairen).abilities.cha = ambush ? -40 : 60;
  const changes: string[] = [];
  for (const cmd of [
    { t: 'triggerZone', zoneId: 'leaderConfrontation', actor: 'kairen' },
    { t: 'dialogueContinue' },
    { t: 'dialogueContinue' },
    { t: 'dialogueChoose', optionId: 'persuade' },
    { t: 'dialogueContinue' },
    { t: 'dialogueContinue' },
  ] as const) {
    const result = execute(s, cmd);
    s = result.state;
    for (const e of result.events) if (e.t === 'spawned' || e.t === 'despawned') changes.push(`${e.t}:${e.who}`);
  }
  expect(changes).toEqual(
    ambush ? ['spawned:skeleton1', 'spawned:skeleton2'] : ['despawned:bandit1', 'despawned:bandit2'],
  );
  expect(s.combat?.order.length).toBe(ambush ? 11 : 7);
});

it('spell-slot maxima grow without replenishing spent slots; long rest restores them', () => {
  let s = start();
  const c = requireValue(s.entities.pim);
  const slots = requireValue(c.resources.spellSlot);
  expect(slots.byLevelMax).toEqual([4, 2]);
  expect(slots.byLevelMax).not.toBe(slots.byLevel);
  slots.current = 5;
  slots.byLevel = [3, 2];
  c.hp.current = 10;
  expect(applyCommand(s, { t: 'levelUp', actor: 'pim' }, content, map)).toMatchObject({
    ok: false,
    reasons: [{ code: 'notEnoughXp' }],
  });
  s.xp = 2700;
  s = execute(s, { t: 'levelUp', actor: 'pim' }).state;
  expect(s.xp).toBe(2700);
  expect(s.entities.pim?.hp).toMatchObject({ current: 16, max: 26 });
  expect(s.entities.pim?.resources.spellSlot).toMatchObject({
    max: 7,
    current: 6,
    byLevelMax: [4, 3],
    byLevel: [3, 3],
  });
  // Isolate normal rest from Arcane Recovery, which would otherwise restore the missing slot.
  const recovered = execute(s, { t: 'rest', kind: 'short' }).state;
  expect(recovered.entities.pim?.resources.spellSlot?.current).toBe(7);
  expect(recovered.entities.pim?.resources.arcaneRecovery?.current).toBe(0);
  requireValue(requireValue(s.entities.pim).resources.arcaneRecovery).current = 0;
  s = execute(s, { t: 'rest', kind: 'short' }).state;
  expect(s.entities.pim?.resources.spellSlot?.current).toBe(6);
  s = execute(s, { t: 'rest', kind: 'long' }).state;
  expect(s.entities.pim?.resources.spellSlot).toMatchObject({ current: 7, byLevel: [4, 3] });
  expect(s.entities.pim?.hp.current).toBe(26);
});

it('uses house rule swaps; the Medicine check consumes assisted', () => {
  let s = start();
  const actions = () => ownActions(s, requireValue(s.entities.kairen), content);
  expect(actions()).toContain('helpRevive');
  s = execute(s, { t: 'setHouseRules', houseRules: { helpRevivesDowned: false } }).state;
  expect(actions()).toContain('help');
  expect(actions()).not.toContain('helpRevive');
  applyStatus(s, 'kairen', 'assisted', {}, content, []);
  const ally = requireValue(s.entities.tamir);
  ally.life.state = 'downed';
  ally.hp.current = 0;
  const res = execute(s, { t: 'useAction', actor: 'kairen', action: 'help', targets: { entities: ['tamir'] } });
  expect(res.events).toContainEqual(
    expect.objectContaining({ t: 'roll', roll: expect.objectContaining({ skill: 'medicine', mode: 'advantage' }) }),
  );
  expect(res.state.entities.kairen?.statuses).toEqual([]);
});

it('a whip extends melee attacks but not unarmed strikes, grapples or shoves', () => {
  const s = start();
  const c = requireValue(s.entities.kairen);
  requireValue(s.items[requireValue(c.equipment.mainHand)]).defId = 'whip';
  c.actions.push('unarmedStrike');
  c.pos = { x: 16.25, y: 0, z: 13.25 };
  requireValue(s.entities.bandit1).pos = { ...c.pos, z: 16.25 };
  const check = (action: string, opts: { variant?: string } = {}) =>
    validateAction(s, c.id, action, { entities: ['bandit1'] }, opts, content, map);
  expect(check('meleeAttack').ok).toBe(true);
  for (const action of ['unarmedStrike', 'grapple', 'shove'])
    expect(check(action).reasons).toContainEqual({ code: 'tooFar', params: { m: 1.5, target: 'bandit1' } });
  expect(check('unarmedStrike', { variant: 'grapple' }).reasons).toContainEqual({
    code: 'tooFar',
    params: { m: 1.5, target: 'bandit1' },
  });
});

it('a thrown javelin is recoverable, without making a second copy', () => {
  const s = start();
  const c = requireValue(s.entities.kairen);
  const itemId = requireValue(c.equipment.ranged);
  c.pos = { x: 16.25, y: 0, z: 13.25 };
  c.reactionPolicy.precisionAttack = 'off';
  const target = requireValue(s.entities.bandit1);
  target.pos = { x: 16.25, y: 0, z: 16.25 };
  const result = execute(s, { t: 'useAction', actor: c.id, action: 'throw', targets: { entities: [target.id] } });
  const prop = requireValue(result.events.filter((e) => e.t === 'item').find((e) => e.op === 'dropped')?.prop);
  expect(result.state.entities.kairen?.equipment.ranged).toBeUndefined();
  expect(result.state.pickups?.[prop]).toEqual(target.pos);
  requireValue(result.state.entities.kairen).pos = { x: 16.25, y: 0, z: 15.25 };
  const loot = execute(result.state, { t: 'interact', verb: 'loot', actor: c.id, target: { prop } });
  expect(loot.state.entities.kairen?.inventory.filter((id) => id === itemId)).toHaveLength(1);
  expect(loot.state.pickups?.[prop]).toBeUndefined();
});

it('barrel destruction resolves burst and removes its footprint in the same command', () => {
  const s = start();
  const barrel = requireValue(map.def.props.find((p) => p.id === 'barrel_oil_w'));
  const from = { x: barrel.pos.x, y: 0, z: barrel.pos.z + 3 };
  requireValue(s.entities.pim).pos = from;
  s.rng = createRng('barrel');
  requireValue(s.entities.pim).abilities.int = 50;
  expect(findPath(map, from, barrel.pos)).toBeNull();
  const r = execute(s, { t: 'useAction', actor: 'pim', action: 'fireBolt', targets: { props: [barrel.id] } });
  expect(r.events).toContainEqual(expect.objectContaining({ t: 'prop', fx: 'explode', prop: barrel.id }));
  expect(r.events).toContainEqual(expect.objectContaining({ t: 'damage', target: 'bandit1', type: 'fire' }));
  expect(r.state.hazards[0]).toMatchObject({ hazard: 'fire', center: barrel.pos });
  const view = mapView(map, r.state);
  expect(findPath(view, from, barrel.pos)?.length).toBeCloseTo(3);
  expect(hasLineOfSight(view, from, barrel.pos)).toBe(true);
  expect(view.blockers.some((b) => b.propId === barrel.id)).toBe(false);
});

it('key from Corvin opens the chest; loot credits copper once', () => {
  const s = start();
  const c = requireValue(s.entities.kairen),
    corpse = requireValue(s.entities.corvin);
  corpse.life.state = 'dead';
  c.pos = { ...corpse.pos, z: corpse.pos.z - 1 };
  const r = execute(s, { t: 'interact', actor: c.id, target: { entity: corpse.id }, verb: 'loot' });
  requireValue(r.state.entities.kairen).pos = { x: 16, y: 0, z: 25 };
  const cmd = { t: 'interact', actor: c.id, target: { prop: 'chest_trial' }, verb: 'loot' } as const;
  const looted = execute(r.state, cmd);
  expect(looted.state.party.gold).toBe(4500);
  expect(execute(looted.state, cmd).state.party.gold).toBe(4500);
});
