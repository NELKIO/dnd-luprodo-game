import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../src';
import {
  applyStatus,
  concentrationCheck,
  concentrationDc,
  endConcentration,
  executeEffects,
  removeStatusInstance,
  startConcentration,
} from '../src';
import { creature, eventsOf, makeA2Content } from './fixtures/a2';
import { makeCreature, makeState } from './fixtures/basic';

const content = makeA2Content();

function arena(seed = 'concentration'): GameState {
  return makeState(
    [
      makeCreature('cleric', { hp: { current: 100, max: 100, temp: 0 } }),
      makeCreature('ally', { pos: { x: 1, y: 0, z: 0 } }),
      makeCreature('ally2', { pos: { x: 2, y: 0, z: 0 } }),
      makeCreature('foe', { faction: 'hostile', controller: 'ai', pos: { x: 3, y: 0, z: 0 } }),
    ],
    seed,
  );
}

/** Клерик концентрируется на Bless для двух союзников. */
function blessed(state: GameState, out: GameEvent[] = []): string[] {
  startConcentration(state, 'cleric', 'test.bless', content, out);
  return ['ally', 'ally2'].map((who) => {
    const id = applyStatus(
      state,
      who,
      'bless',
      { sourceId: 'cleric', concentrationOf: 'cleric', duration: { rounds: 10 } },
      content,
      out,
    );
    if (!id) throw new Error('bless not applied');
    return id;
  });
}

describe('Сл концентрации', () => {
  it('max(10, ⌊урон/2⌋), но не больше 30', () => {
    expect(concentrationDc(1)).toBe(10);
    expect(concentrationDc(21)).toBe(10);
    expect(concentrationDc(22)).toBe(11);
    expect(concentrationDc(23)).toBe(11);
    expect(concentrationDc(60)).toBe(30);
    expect(concentrationDc(70)).toBe(30);
  });

  it('урон 22 → спасбросок Телосложения Сл 11 (событие roll)', () => {
    const state = arena();
    blessed(state);
    const out: GameEvent[] = [];
    concentrationCheck(state, 'cleric', 22, content, out);
    const [roll] = eventsOf(out, 'roll');
    expect(roll?.roll).toMatchObject({
      kind: 'concentration',
      who: 'cleric',
      ability: 'con',
      target: { kind: 'DC', value: 11 },
    });
  });

  it('урон 70 → Сл 35 ограничивается 30', () => {
    const state = arena();
    blessed(state);
    const out: GameEvent[] = [];
    concentrationCheck(state, 'cleric', 70, content, out);
    expect(eventsOf(out, 'roll')[0]?.roll.target).toEqual({ kind: 'DC', value: 30 });
  });

  it('без концентрации — ни броска, ни событий', () => {
    const state = arena();
    const out: GameEvent[] = [];
    concentrationCheck(state, 'cleric', 30, content, out);
    expect(out).toEqual([]);
  });
});

describe('конец концентрации', () => {
  it('провал снимает все statusIds концентрации и шлёт concentration{op:end}', () => {
    const state = arena();
    const [a, b] = blessed(state);
    expect(creature(state, 'cleric').concentration).toEqual({ actionId: 'test.bless', statusIds: [a, b] });
    const out: GameEvent[] = [];
    concentrationCheck(state, 'cleric', 70, content, out); // Сл 30, максимум 20 — провал
    expect(eventsOf(out, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(creature(state, 'cleric').concentration).toBeUndefined();
    expect(creature(state, 'ally').statuses).toEqual([]);
    expect(creature(state, 'ally2').statuses).toEqual([]);
    expect(eventsOf(out, 'concentration')).toEqual([
      expect.objectContaining({ who: 'cleric', op: 'end', actionId: 'test.bless' }),
    ]);
    expect(eventsOf(out, 'statusRemoved').map((e) => e.instanceId)).toEqual([a, b]);
  });

  it('успех сохраняет концентрацию', () => {
    const state = arena();
    blessed(state);
    creature(state, 'cleric').features.push('test.autoCon');
    content.features['test.autoCon'] = {
      id: 'test.autoCon',
      name: 'test.feature.autoCon.name',
      description: 'test.feature.autoCon.desc',
      source: 'test',
      license: 'project',
      origin: 'feat',
      modifiers: [{ m: 'autoResult', on: { roll: 'concentration' }, result: 'success' }],
    };
    const out: GameEvent[] = [];
    concentrationCheck(state, 'cleric', 70, content, out);
    expect(eventsOf(out, 'roll')[0]?.roll.outcome).toBe('success');
    expect(creature(state, 'cleric').concentration?.statusIds).toHaveLength(2);
    expect(eventsOf(out, 'concentration')).toEqual([]);
  });

  it('новое заклинание с концентрацией снимает старое', () => {
    const state = arena();
    const out: GameEvent[] = [];
    blessed(state, out);
    startConcentration(state, 'cleric', 'test.holdPerson', content, out);
    expect(creature(state, 'cleric').concentration).toEqual({ actionId: 'test.holdPerson', statusIds: [] });
    expect(creature(state, 'ally').statuses).toEqual([]);
    expect(eventsOf(out, 'concentration').map((e) => `${e.op}:${e.actionId}`)).toEqual([
      'start:test.bless',
      'end:test.bless',
      'start:test.holdPerson',
    ]);
  });

  it('урон эффектом damage вызывает проверку концентрации у цели', () => {
    const state = arena();
    blessed(state);
    const out: GameEvent[] = [];
    executeEffects(
      state,
      [{ e: 'damage', amount: 22, type: 'cold' }],
      { roles: { self: 'foe', target: 'cleric' } },
      content,
      out,
    );
    const rolls = eventsOf(out, 'roll');
    expect(rolls.map((r) => r.roll.kind)).toEqual(['concentration']);
    expect(rolls[0]?.roll.target).toEqual({ kind: 'DC', value: 11 });
  });

  it('недееспособность (через implies) прерывает концентрацию', () => {
    const state = arena();
    blessed(state);
    const out: GameEvent[] = [];
    applyStatus(state, 'cleric', 'paralyzed', { sourceId: 'foe' }, content, out);
    expect(creature(state, 'cleric').concentration).toBeUndefined();
    expect(creature(state, 'ally').statuses).toEqual([]);
    expect(eventsOf(out, 'concentration')).toEqual([expect.objectContaining({ op: 'end' })]);
  });

  it('0 хитов прерывает концентрацию без броска', () => {
    const state = arena();
    blessed(state);
    creature(state, 'cleric').hp.current = 5;
    const out: GameEvent[] = [];
    executeEffects(
      state,
      [{ e: 'damage', amount: 30, type: 'cold' }],
      { roles: { self: 'foe', target: 'cleric' } },
      content,
      out,
    );
    expect(eventsOf(out, 'roll')).toEqual([]);
    expect(creature(state, 'cleric').concentration).toBeUndefined();
  });

  it('снятие последнего статуса заклинания завершает концентрацию; снятие не последнего — нет', () => {
    const state = arena();
    const [a, b] = blessed(state);
    const out: GameEvent[] = [];
    removeStatusInstance(state, 'ally', a ?? '', content, out);
    expect(creature(state, 'cleric').concentration?.statusIds).toEqual([b]);
    removeStatusInstance(state, 'ally2', b ?? '', content, out);
    expect(creature(state, 'cleric').concentration).toBeUndefined();
    expect(eventsOf(out, 'concentration')).toEqual([expect.objectContaining({ op: 'end', actionId: 'test.bless' })]);
  });

  it('refresh переносит экземпляр в другую концентрацию: старая его отпускает, новая держит', () => {
    const state = arena();
    startConcentration(state, 'cleric', 'test.bless', content, []);
    const opts = (who: string) => ({ sourceId: who, concentrationOf: who });
    const held = applyStatus(state, 'ally', 'test.refresh', opts('cleric'), content, []);
    const bless = applyStatus(state, 'ally2', 'bless', opts('cleric'), content, []);
    startConcentration(state, 'foe', 'test.other', content, []);
    const again = applyStatus(state, 'ally', 'test.refresh', opts('foe'), content, []);
    expect(again).toBe(held);
    expect(creature(state, 'ally').statuses).toEqual([expect.objectContaining({ id: held, concentrationOf: 'foe' })]);
    expect(creature(state, 'cleric').concentration?.statusIds).toEqual([bless]);
    expect(creature(state, 'foe').concentration?.statusIds).toEqual([held]);

    endConcentration(state, 'cleric', content, []);
    expect(creature(state, 'ally').statuses.map((x) => x.id)).toEqual([held]);
    expect(creature(state, 'ally2').statuses).toEqual([]);
    endConcentration(state, 'foe', content, []);
    expect(creature(state, 'ally').statuses).toEqual([]);
  });

  it('refresh без concentrationOf отвязывает экземпляр; если он был последним — концентрация кончается', () => {
    const state = arena();
    startConcentration(state, 'cleric', 'test.bless', content, []);
    const held = applyStatus(
      state,
      'ally',
      'test.refresh',
      { sourceId: 'cleric', concentrationOf: 'cleric' },
      content,
      [],
    );
    const out: GameEvent[] = [];
    applyStatus(state, 'ally', 'test.refresh', { sourceId: 'cleric', duration: { rounds: 3 } }, content, out);
    const inst = creature(state, 'ally').statuses[0];
    expect(inst?.id).toBe(held);
    expect(inst && 'concentrationOf' in inst).toBe(false);
    expect(inst?.duration).toEqual({ rounds: 3 });
    expect(creature(state, 'cleric').concentration).toBeUndefined();
    expect(eventsOf(out, 'concentration')).toEqual([expect.objectContaining({ who: 'cleric', op: 'end' })]);
    expect(creature(state, 'ally').statuses).toHaveLength(1);
  });

  it('endConcentration без концентрации — ничего не делает', () => {
    const state = arena();
    const out: GameEvent[] = [];
    endConcentration(state, 'cleric', content, out);
    expect(out).toEqual([]);
  });

  it('статус с concentrationOf у неконцентрирующегося не накладывается', () => {
    const state = arena();
    expect(
      applyStatus(state, 'ally', 'bless', { sourceId: 'cleric', concentrationOf: 'cleric' }, content, []),
    ).toBeUndefined();
    expect(creature(state, 'ally').statuses).toEqual([]);
  });
});
