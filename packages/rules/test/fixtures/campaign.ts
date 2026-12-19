import { expect } from 'vitest';
import {
  applyCommand,
  type Command,
  compileMap,
  createInitialState,
  type GameEvent,
  type ScenarioDef,
  startCombat,
} from '../../src';
import { makeContent } from './basic';
import { duelContent } from './duel';
import { FLOOR, makeMapDef, v } from './miniMap';

export const meta = { source: 'test', license: 'project', name: 'test.name', description: 'test.desc' } as const;
export function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture value');
  return value;
}

export function campaign(seed = 'test') {
  const content = makeContent();
  const duel = duelContent();
  Object.assign(content.statuses, duel.statuses, { notYetActed: { ...meta, id: 'notYetActed' } });
  content.actions = duel.actions;
  const map = compileMap(
    makeMapDef({
      brushes: [FLOOR],
      props: [
        {
          id: 'safe',
          pos: v(4, 0, 3),
          kind: 'chest',
          rotY: 0,
          lockDc: 12,
          state: { locked: true, lootIds: ['shield'] },
          interact: ['pickLock', 'open', 'loot'],
        },
      ],
      spawns: ['a', 'b', 'c', 'x'].map((id, i) => ({
        id,
        entityTemplate: i === 3 ? 'test.bandit' : 'test.humanoid',
        pos: v(3 + i * 1.5, 0, 4),
        facing: 0,
        faction: i === 3 ? 'hostile' : 'party',
      })),
    }),
  );
  const scenario: ScenarioDef = {
    id: 'story',
    mapId: map.def.id,
    party: ['a', 'b', 'c'].map((spawnId) => ({ spawnId, templateId: 'test.humanoid', controller: 'p1' })),
    npcs: [{ spawnId: 'x', templateId: 'test.bandit', faction: 'hostile' }],
    encounters: { battle: { spawnIds: ['x'] } },
    dialogues: ['talk'],
    zoneTriggers: [{ zone: 'entry', dialogue: 'talk', once: true }],
  };
  content.scenarios.story = scenario;
  content.creatures['test.humanoid'] = {
    ...required(content.creatures['test.humanoid']),
    actions: ['dash', 'help'],
    classes: [{ classId: 'fighter', level: 3 }],
    resources: { heroicInspiration: { current: 1, max: 1 } },
  };
  const s = createInitialState({ seed, scenario, content, map });
  const send = (cmd: Command) => applyCommand(s, cmd, content, map);
  const play = (cmd: Command) => {
    const r = send(cmd);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    return r;
  };
  const start = (participants = ['a', 'x'], surprised: string[] = []) => {
    const out: GameEvent[] = [];
    startCombat(s, { participants, surprised }, content, out);
    return out;
  };
  return { s, content, map, start, send, play, scenario };
}
