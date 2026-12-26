import { compileMap, type GameState, type MapDef, type StatusInstance } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { compareShots, createSession } from '../src';

const base = createSession({ checkpoint: 'combat', autoAi: false });
const bow = { action: 'rangedAttack' };
const pos = (x: number, z: number, y = 0) => ({ x, y, z });
const status = (statusId: string): StatusInstance => ({
  id: statusId,
  sourceId: 'ilvera',
  appliedSeq: 0,
  duration: 'permanent',
  statusId,
});
base.dispose();
function fixture(difficult = false) {
  const state: GameState = structuredClone(base.getState());
  const { ilvera, bandit1, bandit2 } = state.entities;
  if (!ilvera || !bandit1 || !bandit2 || !state.combat) throw Error('missing checkpoint');
  state.entities = { ilvera, bandit1 };
  state.party = { members: ['ilvera'], leader: 'ilvera', groups: [['ilvera']] };
  state.combat.order = state.combat.order.filter((e) => state.entities[e.entityId]);
  state.combat.index = state.combat.order.findIndex((e) => e.entityId === 'ilvera');
  const turn = state.combat.turn;
  Object.assign(turn, { actorId: 'ilvera', movementLeft: 9, actionUsed: 0, bonusUsed: false, reactionUsed: {} });
  ilvera.pos = pos(10.25, 5.25);
  bandit1.pos = pos(10.25, 15.25);
  bandit2.pos = pos(10.25, 3.25);
  bandit2.reactions = ['opportunityAttack'];
  for (const c of [ilvera, bandit1, bandit2]) c.statuses = [];
  const def: MapDef = {
    id: state.mapId,
    name: 'test',
    size: { w: 22, d: 22 },
    cell: 0.5,
    brushes: difficult ? [{ kind: 'rubble', id: 'rough', material: 'rock', min: pos(0, 0), max: pos(22, 22) }] : [],
    props: [
      {
        id: 'column',
        kind: 'pillar',
        pos: pos(10.25, 10.25),
        rotY: 0,
        blocks: { min: pos(-0.45, -0.45), max: pos(0.45, 0.45, 4) },
      },
    ],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
  const content = { ...base.content, maps: { ...base.content.maps, [state.mapId]: def } };
  const map = compileMap(def);
  const query = (action = bow.action) => compareShots(state, 'ilvera', { action }, 'bandit1', content, map);
  const open = () => createSession({ saveState: state, content, autoAi: false });
  return { state, ilvera, bandit1, bandit2, turn, query, open, def, content };
}

describe('shot angles', () => {
  it('finds an angle around a column without spending a roll, changing history, or firing on arrival', () => {
    const { state, query, open } = fixture();
    const before = JSON.stringify(state);
    const angles = query();
    expect(angles.currentChance).toBe(0);
    expect(angles.options[0]).toMatchObject({ id: 'A', knownThreats: 0, cover: 'none' });
    expect(angles.options.length).toBeLessThanOrEqual(2);
    expect(query()).toEqual(angles);
    expect(query('fireBolt').options[0]?.chance).toBeGreaterThan(0);
    expect(JSON.stringify(state)).toBe(before);
    const s = open();
    try {
      s.input.beginAction(bow);
      s.input.pointerMove({ entity: 'bandit1' });
      expect(s.vm.hoverInfo()?.canCompareShots).toBe(true);
      s.input.toggleShotAngles?.();
      expect(s.vm.hoverInfo()?.shotAngles).toEqual(angles);
      expect(s.input.overlay.shotAnglePaths?.[0]).toEqual({ id: 'A', path: angles.options[0]?.path, threats: 0 });
      s.input.cancel();
      expect(s.input.overlay.shotAnglePaths).toBeUndefined();
      expect(s.getState().seq).toBe(state.seq);
      expect(s.getState().rng).toEqual(state.rng);
      s.input.toggleShotAngles?.();
      s.input.selectShotAngle?.('A');
      expect(s.getState().entities.ilvera?.pos).toEqual(angles.options[0]?.end);
      expect(s.debug.events().some((e) => e.t === 'actionDeclared' || e.t === 'roll')).toBe(false);
      expect(s.input.mode).toMatchObject({ kind: 'targeting', choice: bow });
      expect(s.vm.hoverInfo()?.hitChance).toBe(angles.options[0]?.chance);
      expect(s.vm.hoverInfo()?.shotAngles).toBeUndefined();
      expect(s.input.overlay.shotAnglePaths).toBeUndefined();
    } finally {
      s.dispose();
    }
  });

  it('does not propose lateral motion after destruction, in a dead end, with no speed or against hidden targets', () => {
    const { state, query, def, content, ilvera, bandit1, turn } = fixture();
    state.props.column = { destroyed: true };
    expect(query().currentChance).toBeGreaterThan(0);
    expect(query().options).toEqual([]);
    state.props.column = {};
    def.brushes.push({ kind: 'wall', id: 'wall', material: 'stone', min: pos(0, 9), max: pos(22, 11, 5) });
    expect(compareShots(state, ilvera.id, bow, bandit1.id, content, compileMap(def)).options).toEqual([]);
    bandit1.statuses.push(status('hidden'));
    expect(query().options).toEqual([]);
    bandit1.statuses = [];
    ilvera.statuses.push(status('grappled'));
    expect(query().options).toEqual([]);
    ilvera.statuses = [];
    turn.movementLeft = 0;
    expect(query().options).toEqual([]);
  });

  it('prices difficult ground separately from geometric distance and rejects over-budget routes', () => {
    const { turn, query, open } = fixture(true);
    const option = query().options[0];
    if (!option) throw Error('expected reachable angle');
    const s = open();
    s.input.beginMove();
    s.input.pointerMove({ point: option.end });
    const hover = s.vm.hoverInfo();
    expect(hover?.pathLength).toBeCloseTo(option.cost / 2);
    expect(hover?.movementAfter).toBeCloseTo(turn.movementLeft - option.cost);
    expect(hover?.oaCount).toBe(0);
    s.dispose();
    turn.movementLeft = 2;
    expect(query().options).toEqual([]);
  });

  it('tracks known opportunity attacks, omits hidden enemies and respects Disengage', () => {
    const { state, query, ilvera, bandit2, open } = fixture();
    const plain = query();
    state.entities.bandit2 = bandit2;
    bandit2.statuses = [status('hidden')];
    expect(query()).toEqual(plain);
    bandit2.statuses = [];
    bandit2.pos = pos(10.25, 3.0);
    const s = open();
    s.input.beginMove();
    s.input.pointerMove({ point: pos(10.25, 6.75) });
    expect(s.vm.hoverInfo()).toMatchObject({ pathLength: 1.5, oaCount: 1, oaThreatNames: [{ key: bandit2.name }] });
    s.dispose();
    const risky = query();
    expect(risky.options.some((o) => o.knownThreats === 1)).toBe(true);
    ilvera.statuses.push(status('disengaged'));
    expect(query().options[0]).toMatchObject({ id: 'A', knownThreats: 0 });
  });
});
