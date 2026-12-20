import { describe, expect, it } from 'vitest';
import { applyCommand, applyStatus, type ContentBundle, movementCost, ownActions, standUpCost } from '../src';
import { campaign, required } from './fixtures/campaign';
import { eventsOf, seedWhere } from './fixtures/duel';
import { v } from './fixtures/miniMap';

// Exercise the real status grant and action without adding a package dependency from rules to content.
const packsPath = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(packsPath);
const core: ContentBundle = loadBundle(PUBLIC_PACKS);
const stand = { t: 'useAction', actor: 'a', action: 'standUp', targets: {} } as const;
const walk = { t: 'moveTo', actor: 'a', dest: v(3, 0, 6) } as const;

function setup(combat = true) {
  const f = campaign(seedWhere([20, 20], ([a, b]) => required(a) > required(b) + 1));
  const { s, content } = f;
  Object.assign(content.statuses, core.statuses);
  content.actions.standUp = required(core.actions.standUp);
  if (combat) f.start();
  const status = (id: string, who = 'a') => applyStatus(s, who, id, { sourceId: 'x' }, content, []);
  return { ...f, actor: required(s.entities.a), status };
}

describe('Stand Up and smart movement', () => {
  it('grants Stand Up to prone heroes and monsters only, even without template actions', () => {
    const { actor, status, content, s, send, play } = setup();
    const enemy = required(s.entities.x);
    expect(ownActions(s, actor, content)).not.toContain('standUp');
    expect(send(stand).ok).toBe(false);
    for (const c of [actor, enemy]) {
      status('prone', c.id);
      expect(c.actions).not.toContain('standUp');
      expect(ownActions(s, c, content)).toContain('standUp');
    }
    const turn = required(s.combat).turn;
    turn.actionUsed = 1;
    turn.bonusUsed = true;
    turn.movementLeft = 4.5;
    const { state, events } = play(stand);
    expect(state.combat?.turn).toEqual({ ...turn, movementLeft: 0 });
    expect(eventsOf(events, 'statusRemoved')).toMatchObject([{ target: 'a', statusId: 'prone' }]);
    expect(ownActions(state, required(state.entities.a), content)).not.toContain('standUp');
  });

  it('uses modified speed, not the remaining distance or extra Dash budget', () => {
    const { s, content, status, play } = setup();
    status('prone');
    status('slowed');
    status('dashing');
    expect(standUpCost(s, 'a', content)).toBe(3);
    expect(play(stand).state.combat?.turn).toMatchObject({ movementLeft: 6, actionUsed: 0, bonusUsed: false });
  });

  it.each(['grappled', 'restrained', 'incapacitated', 'unconscious', 'steadyAim'])('cannot stand while %s', (id) => {
    const { status, send, content, s } = setup();
    status('prone');
    status(id);
    expect(standUpCost(s, 'a', content)).toBeUndefined();
    expect(send(stand).ok).toBe(false);
    const result = send(walk);
    if (id === 'incapacitated') {
      expect(result).toMatchObject({ ok: true, state: { combat: { turn: { movementLeft: 5 } } } });
      if (result.ok) expect(result.state.entities.a?.statuses.some((st) => st.statusId === 'prone')).toBe(true);
    } else expect(result.ok).toBe(false);
  });

  it('rejects a short budget without spending movement, then permits a 2× crawl', () => {
    const { s, status, send, play } = setup();
    status('prone');
    required(s.combat).turn.movementLeft = 4.4;
    expect(send(stand)).toMatchObject({ ok: false, reasons: [{ code: 'notEnoughMovement', params: { need: 4.5 } }] });
    expect(send({ ...walk, dest: v(3, 0, 7) })).toMatchObject({ ok: false, reasons: [{ code: 'notEnoughMovement' }] });
    const { state, events } = play(walk);
    expect(eventsOf(events, 'moved')).toMatchObject([{ cost: 4 }]);
    expect(state.combat?.turn.movementLeft).toBeCloseTo(0.4);
    expect(state.entities.a?.statuses.some((st) => st.statusId === 'prone')).toBe(true);
  });

  it('stands before walking when the combined cost fits exactly; preview agrees', () => {
    const { actor, s, content, map, status, play } = setup();
    status('prone');
    required(s.combat).turn.movementLeft = 6.5;
    expect(movementCost(s, content, map, actor.id, [actor.pos, walk.dest])).toBeCloseTo(6.5);
    const { state, events } = play(walk);
    expect(events.map((e) => e.t)).toEqual(['statusRemoved', 'moved']);
    expect(state.combat?.turn).toMatchObject({ movementLeft: 0, actionUsed: 0, bonusUsed: false });
    expect(state.entities.a?.pos).toEqual(walk.dest);
  });

  it('exploration: standing is free and the whole group stands before walking', () => {
    const { s, content, status, play } = setup(false);
    status('prone');
    status('prone', 'b');
    expect(standUpCost(s, 'a', content)).toBe(0);
    expect(play(stand).state.entities.a?.statuses).toEqual([]);
    const { state, events } = play({ ...walk, group: true });
    for (const id of ['a', 'b']) {
      expect(state.entities[id]?.statuses).toEqual([]);
      expect(eventsOf(events, 'moved').some((e) => e.actor === id)).toBe(true);
    }
  });

  it('combat end clears prone only for conscious survivors', () => {
    const { s, status, content, map, start } = setup(false);
    start(['a', 'b', 'x']);
    for (const who of ['a', 'b', 'x']) status('prone', who);
    required(s.entities.b).life.state = 'downed';
    required(s.entities.x).life.state = 'dead';
    const result = applyCommand(s, { t: 'setLeader', actor: 'a' }, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    expect(result.state.mode).toBe('exploration');
    expect(eventsOf(result.events, 'combatEnded')).toMatchObject([{ result: 'victory' }]);
    for (const who of ['a', 'b', 'x'])
      expect(result.state.entities[who]?.statuses.some((st) => st.statusId === 'prone')).toBe(who !== 'a');
  });
});
