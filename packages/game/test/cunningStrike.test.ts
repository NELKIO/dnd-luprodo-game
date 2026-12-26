import {
  activeStatusIds,
  applyStatus,
  type GameEvent,
  newTurnState,
  ownActions,
  resolveAction,
  tickStatuses,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createSession } from '../src/session';

function arena(level = 5) {
  const session = createSession({ checkpoint: 'combat', autoAi: false });
  const { content } = session;
  const state = structuredClone(session.getState());
  session.dispose();
  const rogue = state.entities.ilvera;
  const foe = Object.values(state.entities).find((c) => c.faction === 'hostile' && c.life.state === 'alive');
  if (!rogue || !foe || !state.combat) throw new Error('Missing combat fixture');
  foe.proficiencies.saves = [];
  rogue.classes = [{ classId: 'rogue', level }];
  rogue.statuses = [];
  rogue.pos = { x: 5, y: 0, z: 5 };
  foe.pos = { x: 7, y: 0, z: 5 };
  foe.statuses = [];
  foe.hp = { current: 200, max: 200, temp: 0 };
  foe.abilities.dex = 1;
  foe.abilities.con = 1;
  rogue.abilities.dex = 20;
  state.combat.turn = newTurnState(state, rogue.id, content);
  state.rng.bias = 'max';
  applyStatus(state, rogue.id, 'steadyAim', { sourceId: rogue.id }, content, []);
  const use = (action: string) => {
    const events: GameEvent[] = [];
    const targets =
      action === 'meleeAttack'
        ? { entities: [foe.id] }
        : action === 'withdrawStep'
          ? { point: { x: 2, y: 0, z: 5 } }
          : {};
    resolveAction(state, { t: 'useAction', actor: rogue.id, action, targets }, content, undefined, events);
    return events;
  };
  const hit = () => use('meleeAttack').flatMap((e) => (e.t === 'damage' ? e.parts.map((p) => p.dice) : []));
  return { state, rogue, foe, content, use, hit };
}

describe('Cunning Strike', () => {
  it('starts at level 5 and leaves full critical Sneak Attack dice by default', () => {
    const a = arena(4);
    expect(ownActions(a.state, a.rogue, a.content)).not.toContain('cunningStrikeTrip');
    const b = arena();
    expect(ownActions(b.state, b.rogue, b.content)).toContain('cunningStrikeTrip');
    expect(b.hit()).toContain('6d6');
  });
  it('trades one die before doubling, only once, and trips a Large or smaller target', () => {
    const a = arena();
    a.use('cunningStrikeTrip');
    expect(a.hit()).toContain('4d6');
    expect(activeStatusIds(a.foe, a.content)).toContain('prone');
    expect(activeStatusIds(a.rogue, a.content)).not.toContain('cunningStrikeTrip');
  });
  it('does not spend a die on an oversized target', () => {
    const a = arena();
    a.foe.size = 'huge';
    a.use('cunningStrikeTrip');
    expect(a.hit()).toContain('6d6');
    expect(activeStatusIds(a.foe, a.content)).not.toContain('prone');
  });
  it('requires a carried poisoner’s kit for Poison, not for other strikes', () => {
    const a = arena();
    a.rogue.inventory = a.rogue.inventory.filter((id) => a.state.items[id]?.defId !== 'poisonersKit');
    expect(() => a.use('cunningStrikePoison')).toThrow('needPoisonersKit');
    a.use('cunningStrikeTrip');
    expect(a.hit()).toContain('4d6');
  });
  it('replaces a prepared choice and repeats the poison save at turn end', () => {
    const a = arena(7);
    a.use('cunningStrikeTrip');
    a.use('cunningStrikePoison');
    expect(a.hit()).toContain('6d6');
    expect(activeStatusIds(a.foe, a.content)).toContain('poisoned');
    a.foe.abilities.con = 20;
    tickStatuses(a.state, { phase: 'turnEnd', actor: a.foe.id }, a.content, []);
    expect(activeStatusIds(a.foe, a.content)).not.toContain('poisoned');
  });
  it('grants one free non-provoking shift only after a qualifying hit', () => {
    const a = arena();
    a.use('cunningStrikeWithdraw');
    expect(a.rogue.grantedActions?.length ?? 0).toBe(0);
    expect(a.hit()).toContain('4d6');
    expect(a.rogue.grantedActions).toContainEqual(expect.objectContaining({ action: 'withdrawStep', uses: 1 }));
    expect(a.use('withdrawStep')).toContainEqual(expect.objectContaining({ t: 'moved', cost: 0 }));
    expect(a.rogue.grantedActions).toHaveLength(0);
  });
});
