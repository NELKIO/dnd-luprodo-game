import {
  applyStatus,
  compileMap,
  createInitialState,
  endConcentration,
  executeEffects,
  type GameEvent,
  type MapDef,
  resolveAction,
  startCombat,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { academyHall, loadBundle, provincialRoad, STAGE0_PACKS } from '../src';

const content = loadBundle(STAGE0_PACKS);
function fixture(def: MapDef) {
  const map = compileMap(def);
  const state = createInitialState({
    seed: 'gravity-impact',
    content,
    map,
    scenario: {
      id: 'gravity',
      mapId: def.id,
      dialogues: [],
      encounters: {},
      party: [{ templateId: 'bandit', spawnId: 'teamA_1', controller: 'player' }],
      npcs: [{ templateId: 'bandit', spawnId: 'teamB_1', faction: 'hostile' }],
    },
  });
  const caster = state.entities.teamA_1;
  const target = state.entities.teamB_1;
  if (!caster || !target) throw new Error('Missing fixture');
  caster.pos = { x: 8, y: 0, z: 11 };
  caster.classes = [{ classId: 'wizard', level: 17 }];
  caster.abilities.int = 20;
  caster.actions = ['reverseGravity'];
  caster.resources.spellSlot = { max: 1, current: 1, byLevel: [0, 0, 0, 0, 0, 0, 1] };
  target.pos = { x: 27, y: 0, z: 11 };
  target.abilities.dex = 1;
  target.hp = { current: 80, max: 80, temp: 0 };
  const events: GameEvent[] = [];
  const cast = () => {
    startCombat(state, { participants: [caster.id] }, content, events);
    resolveAction(
      state,
      { t: 'useAction', actor: caster.id, action: 'reverseGravity', targets: { point: target.pos }, slotLevel: 7 },
      content,
      map,
      events,
    );
  };
  const impacts = () => events.filter((e) => e.t === 'damage').map((e) => e.parts[0]?.dice);
  return { state, caster, target, events, cast, impacts };
}

describe('Reverse Gravity travel', () => {
  it('hits the Academy roof and rolls only for the actual ascent and fall, once each', () => {
    const { state, caster, target, events, cast, impacts } = fixture(academyHall);
    cast();
    expect(target.pos.y).toBeCloseTo(4.7);
    expect(target.hp.current).toBeLessThan(80);
    expect(impacts()).toEqual(['1d6']);
    applyStatus(
      state,
      target.id,
      'gravitySuspended',
      { sourceId: caster.id, concentrationOf: caster.id, params: { slotLevel: 7 } },
      content,
      events,
    );
    expect(impacts()).toEqual(['1d6']);
    endConcentration(state, caster.id, content, events);
    endConcentration(state, caster.id, content, events);
    expect(target.pos.y).toBe(0);
    expect(impacts()).toEqual(['1d6', '1d6']);
    expect(target.statuses.some((s) => s.statusId === 'prone')).toBe(true);
  });

  it('ends a self-caught caster’s concentration cleanly if the ceiling impact downs them', () => {
    const { state, caster, target, events, cast } = fixture(academyHall);
    caster.pos = { ...target.pos, x: target.pos.x - 2 };
    caster.abilities.dex = 1;
    caster.hp.current = 1;
    cast();
    expect(caster.life.state).toBe('downed');
    expect(caster.pos.y).toBe(0);
    expect(caster.concentration).toBeUndefined();
    expect(caster.statuses.some((s) => s.statusId === 'gravitySuspended')).toBe(false);
    expect(state.hazards).toHaveLength(0);
    expect(events.filter((e) => e.t === 'moved')).toHaveLength(2);
    expect(target.hp.current).toBe(80);
  });

  it('uses the nearer overhead brush and does not roll damage for a short drop', () => {
    const { state, caster, target, events, cast, impacts } = fixture({
      ...academyHall,
      brushes: [
        ...academyHall.brushes,
        { id: 'beam', kind: 'block', min: { x: 26, y: 4, z: 10 }, max: { x: 28, y: 5, z: 12 }, material: 'wood' },
      ],
    });
    cast();
    expect(target.pos.y).toBeCloseTo(2.2);
    endConcentration(state, caster.id, content, events);
    expect(target.pos.y).toBe(0);
    expect(impacts()).toEqual([]);
    expect(target.statuses.some((s) => s.statusId === 'prone')).toBe(false);
  });

  it('keeps the full open-sky drop with no upward damage', () => {
    const { state, caster, target, events, cast, impacts } = fixture(provincialRoad);
    cast();
    expect(target.pos.y).toBe(30);
    expect(impacts()).toEqual([]);
    endConcentration(state, caster.id, content, events);
    expect(target.pos.y).toBe(0);
    expect(impacts()).toEqual(['10d6']);
  });
});

it('Power Word Kill leaves temporary HP intact through Death Ward but clears it on death', () => {
  const { state, caster, target, events } = fixture(academyHall);
  target.hp.temp = 100;
  applyStatus(state, target.id, 'deathWard', {}, content, events);
  const kill = () =>
    executeEffects(state, [{ e: 'powerWordKill' }], { roles: { self: caster.id, target: target.id } }, content, events);
  kill();
  expect(target.life.state).toBe('alive');
  expect(target.hp).toMatchObject({ current: 80, temp: 100 });
  expect(target.statuses.some((s) => s.statusId === 'deathWard')).toBe(false);
  kill();
  expect(target.life.state).toBe('dead');
  expect(target.hp).toMatchObject({ current: 0, temp: 0 });
  expect(events.filter((e) => e.t === 'tempHp')).toMatchObject([{ target: target.id, amount: 0 }]);
});
