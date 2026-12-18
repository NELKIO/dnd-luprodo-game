import { describe, expect, it } from 'vitest';
import type { Condition, Effect, EffectContext, GameEvent, GameState } from '../src';
import { applyStatus, compileMap, executeEffects, tickStatuses } from '../src';
import { creature, eventsOf, makeA2Content } from './fixtures/a2';
import { addStatus, makeCreature, makeState } from './fixtures/basic';

const content = makeA2Content();

function arena(seed = 'effects'): GameState {
  return makeState(
    [
      makeCreature('hero', { pos: { x: 0, y: 0, z: 0 } }),
      makeCreature('ally', { pos: { x: 1, y: 0, z: 0 } }),
      makeCreature('foe', {
        faction: 'hostile',
        controller: 'ai',
        templateId: 'test.bandit',
        pos: { x: 1.5, y: 0, z: 0 },
        hp: { current: 11, max: 11, temp: 0 },
      }),
    ],
    seed,
  );
}

function run(state: GameState, effects: Effect[], ctx: Partial<EffectContext> = {}): GameEvent[] {
  const out: GameEvent[] = [];
  executeEffects(state, effects, { roles: { self: 'hero', target: 'foe' }, ...ctx }, content, out);
  return out;
}

const fire11: Effect = { e: 'damage', amount: 11, type: 'fire' };

// `then` — поле схемы эффектов `if` и `chance` (документ 11 §5), а не thenable.
function ifFx(cond: Condition, thenFx: Effect[], elseFx?: Effect[]): Effect {
  // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
  return { e: 'if', cond, then: thenFx, ...(elseFx ? { else: elseFx } : {}) };
}

function chanceFx(percent: number, thenFx: Effect[]): Effect {
  // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
  return { e: 'chance', percent, then: thenFx };
}

describe('damage', () => {
  it('сопротивление огню: 11 → 5; иммунитет → 0; уязвимость → 22', () => {
    const cases: [string, number, string | undefined][] = [
      ['test.fireResist', 5, 'resist'],
      ['test.fireImmune', 0, 'immune'],
      ['test.fireVuln', 22, 'vulnerable'],
    ];
    for (const [feature, amount, resisted] of cases) {
      const state = arena();
      const ally = creature(state, 'ally');
      ally.features.push(feature);
      ally.hp = { current: 30, max: 30, temp: 0 };
      const out = run(state, [{ ...fire11, to: 'target' }], { roles: { self: 'hero', target: 'ally' } });
      const [dmg] = eventsOf(out, 'damage');
      expect(dmg).toMatchObject({ target: 'ally', source: 'hero', amount, type: 'fire', crit: false, resisted });
      expect(ally.hp.current).toBe(30 - amount);
    }
  });

  it('сопротивление и уязвимость сразу: сначала ½ вниз, потом ×2 (11 → 5 → 10); resisted не указывается', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    ally.features.push('test.fireResist', 'test.fireVuln');
    ally.hp = { current: 30, max: 30, temp: 0 };
    const out = run(state, [{ ...fire11, to: 'target' }], { roles: { self: 'hero', target: 'ally' } });
    const [dmg] = eventsOf(out, 'damage');
    expect(dmg?.amount).toBe(10);
    expect(dmg && 'resisted' in dmg).toBe(false);
    expect(ally.hp.current).toBe(20);
  });

  it('без сопротивления — полный урон; resistance all; сопротивление другому типу не действует', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    ally.hp = { current: 30, max: 30, temp: 0 };
    run(state, [{ e: 'damage', to: 'target', amount: 11, type: 'cold' }], { roles: { self: 'hero', target: 'ally' } });
    expect(ally.hp.current).toBe(19);
    ally.features.push('test.fireResist');
    run(state, [{ e: 'damage', to: 'target', amount: 9, type: 'cold' }], { roles: { self: 'hero', target: 'ally' } });
    expect(ally.hp.current).toBe(10);
    ally.features.push('test.resistAll');
    run(state, [{ e: 'damage', to: 'target', amount: 9, type: 'cold' }], { roles: { self: 'hero', target: 'ally' } });
    expect(ally.hp.current).toBe(6);
  });

  it('временные хиты поглощают урон первыми', () => {
    const state = arena();
    const foe = creature(state, 'foe');
    foe.hp.temp = 5;
    run(state, [{ e: 'damage', amount: 8, type: 'slashing' }]);
    expect(foe.hp).toEqual({ current: 8, max: 11, temp: 0 });
    foe.hp.temp = 10;
    run(state, [{ e: 'damage', amount: 4, type: 'slashing' }]);
    expect(foe.hp).toEqual({ current: 8, max: 11, temp: 6 });
  });

  it('кости урона бросаются через rng; крит удваивает кости, но не модификатор', () => {
    const state = arena();
    creature(state, 'foe').hp = { current: 100, max: 100, temp: 0 };
    const before = [...state.rng.s];
    const out = run(state, [{ e: 'damage', amount: { sum: [{ dice: '2d6' }, 3] }, type: 'slashing' }], { crit: true });
    expect(state.rng.s).not.toEqual(before);
    const [dmg] = eventsOf(out, 'damage');
    expect(dmg?.crit).toBe(true);
    expect(dmg?.parts).toHaveLength(1);
    expect(dmg?.parts[0]).toMatchObject({ dice: '4d6', bonus: 3, type: 'slashing' });
    expect(dmg?.parts[0]?.rolls).toHaveLength(4);
    const sum = (dmg?.parts[0]?.rolls ?? []).reduce((s, r) => s + r, 0);
    expect(dmg?.amount).toBe(sum + 3);
    expect(creature(state, 'foe').hp.current).toBe(100 - sum - 3);
  });

  it("crit: 'none' не удваивает; тип 'weapon' и weaponDamage берутся из контекста", () => {
    const state = arena();
    creature(state, 'foe').hp = { current: 100, max: 100, temp: 0 };
    const out = run(state, [{ e: 'damage', amount: { weaponDamage: 'main' }, type: 'weapon', crit: 'none' }], {
      crit: true,
      weaponDice: { main: '1d8' },
      weaponDamageType: 'slashing',
    });
    const [dmg] = eventsOf(out, 'damage');
    expect(dmg).toMatchObject({ type: 'slashing', crit: false });
    expect(dmg?.parts[0]).toMatchObject({ dice: '1d8' });
    expect(dmg?.parts[0]?.rolls).toHaveLength(1);
  });

  it('урон не бывает отрицательным', () => {
    const state = arena();
    const out = run(state, [{ e: 'damage', amount: { sum: [{ dice: '1d4' }, -10] }, type: 'fire' }]);
    expect(eventsOf(out, 'damage')[0]?.amount).toBe(0);
    expect(creature(state, 'foe').hp.current).toBe(11);
  });

  it('0 хитов: персонаж отряда → downed (+ Unconscious), монстр → dead', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    const out = run(state, [{ e: 'damage', amount: 25, type: 'slashing' }], { roles: { self: 'foe', target: 'ally' } });
    expect(ally.hp.current).toBe(0);
    expect(ally.life).toEqual({ state: 'downed', deathSaves: { s: 0, f: 0 } });
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'ally', state: 'downed' })]);
    expect(ally.statuses.map((s) => s.statusId)).toContain('unconscious');

    const out2 = run(state, [{ e: 'damage', amount: 11, type: 'slashing' }]);
    expect(creature(state, 'foe').life.state).toBe('dead');
    expect(eventsOf(out2, 'life')).toEqual([expect.objectContaining({ who: 'foe', state: 'dead' })]);
  });

  it('массивный урон: остаток ≥ максимума хитов — смерть персонажа сразу', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    run(state, [{ e: 'damage', amount: 40, type: 'slashing' }], { roles: { self: 'foe', target: 'ally' } });
    expect(ally.life.state).toBe('dead');
  });

  it('урон в состоянии downed = провал спасброска от смерти; крит = 2 провала; 3 провала — смерть', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    const roles = { self: 'foe', target: 'ally' };
    run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles });
    expect(ally.life.state).toBe('downed');
    const out1 = run(state, [{ e: 'damage', amount: 1, type: 'slashing' }], { roles });
    expect(ally.life.deathSaves.f).toBe(1);
    expect(ally.hp.current).toBe(0);
    expect(eventsOf(out1, 'deathSaves')).toEqual([expect.objectContaining({ who: 'ally', s: 0, f: 1 })]);
    const out2 = run(state, [{ e: 'damage', amount: 1, type: 'slashing' }], { roles, crit: true });
    expect(ally.life.deathSaves.f).toBe(3);
    expect(ally.life.state).toBe('dead');
    expect(out2.map((e) => e.t)).toEqual(['damage', 'deathSaves', 'life']);
    expect(eventsOf(out2, 'deathSaves')).toEqual([expect.objectContaining({ who: 'ally', s: 0, f: 3 })]);
  });

  it('крит по лежащему на 0 хитов: провалы 0 → 2 (событие deathSaves)', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    const roles = { self: 'foe', target: 'ally' };
    run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles });
    expect(ally.life.deathSaves).toEqual({ s: 0, f: 0 });
    const out = run(state, [{ e: 'damage', amount: 3, type: 'slashing' }], { roles, crit: true });
    expect(ally.life).toEqual({ state: 'downed', deathSaves: { s: 0, f: 2 } });
    expect(eventsOf(out, 'deathSaves')).toEqual([expect.objectContaining({ who: 'ally', s: 0, f: 2 })]);
  });

  it('урон ≥ максимума хитов по лежащему — смерть сразу', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    const roles = { self: 'foe', target: 'ally' };
    run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles });
    const out = run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles });
    expect(ally.life.state).toBe('dead');
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'ally', state: 'dead' })]);
  });

  it('урон по stable снимает стабильность', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    const roles = { self: 'foe', target: 'ally' };
    run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles });
    ally.life.state = 'stable';
    const out = run(state, [{ e: 'damage', amount: 2, type: 'slashing' }], { roles });
    expect(ally.life).toEqual({ state: 'downed', deathSaves: { s: 0, f: 1 } });
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'ally', state: 'downed' })]);
  });

  it('урон снимает статусы с endsOn damageTaken (сон)', () => {
    const state = arena();
    applyStatus(state, 'foe', 'test.sleep', { sourceId: 'hero' }, content, []);
    const out = run(state, [{ e: 'damage', amount: 1, type: 'slashing' }]);
    expect(creature(state, 'foe').statuses).toEqual([]);
    expect(eventsOf(out, 'statusRemoved')).toHaveLength(1);
  });

  it('события получают последовательные seq, state.seq = последний', () => {
    const state = arena();
    state.seq = 41;
    const out = run(state, [fire11, { e: 'setFlag', flag: 'test.x', value: 1 }]);
    expect(out.map((e) => e.seq)).toEqual(out.map((_, i) => 42 + i));
    expect(state.seq).toBe(41 + out.length);
  });
});

describe('heal и tempHp', () => {
  it('лечение не выше максимума; событие с фактическим значением', () => {
    const state = arena();
    const foe = creature(state, 'foe');
    foe.hp.current = 5;
    const out = run(state, [{ e: 'heal', amount: 10 }]);
    expect(foe.hp.current).toBe(11);
    expect(eventsOf(out, 'healed')).toEqual([expect.objectContaining({ target: 'foe', amount: 6 })]);
  });

  it('лечение поднимает downed: alive, счётчики сброшены, Unconscious снят, остаётся Prone', () => {
    const state = arena();
    const ally = creature(state, 'ally');
    run(state, [{ e: 'damage', amount: 20, type: 'slashing' }], { roles: { self: 'foe', target: 'ally' } });
    ally.life.deathSaves = { s: 1, f: 2 };
    const out = run(state, [{ e: 'heal', amount: 3 }], { roles: { self: 'hero', target: 'ally' } });
    expect(ally.hp.current).toBe(3);
    expect(ally.life).toEqual({ state: 'alive', deathSaves: { s: 0, f: 0 } });
    expect(ally.statuses.map((s) => s.statusId)).toEqual(['prone']);
    expect(eventsOf(out, 'life')).toEqual([expect.objectContaining({ who: 'ally', state: 'alive' })]);
    expect(eventsOf(out, 'deathSaves')).toEqual([expect.objectContaining({ who: 'ally', s: 0, f: 0 })]);
  });

  it('мёртвого лечение не поднимает', () => {
    const state = arena();
    const foe = creature(state, 'foe');
    run(state, [{ e: 'damage', amount: 11, type: 'slashing' }]);
    const out = run(state, [{ e: 'heal', amount: 5 }]);
    expect(foe.hp.current).toBe(0);
    expect(foe.life.state).toBe('dead');
    expect(eventsOf(out, 'healed')).toEqual([]);
  });

  it('временные хиты не складываются: остаётся большее', () => {
    const state = arena();
    const foe = creature(state, 'foe');
    run(state, [{ e: 'tempHp', amount: 10 }]);
    expect(foe.hp.temp).toBe(10);
    const out = run(state, [{ e: 'tempHp', amount: 12 }]);
    expect(foe.hp.temp).toBe(12);
    expect(eventsOf(out, 'tempHp')).toEqual([expect.objectContaining({ target: 'foe', amount: 12 })]);
    const out2 = run(state, [{ e: 'tempHp', amount: 4 }]);
    expect(foe.hp.temp).toBe(12);
    expect(eventsOf(out2, 'tempHp')).toEqual([]);
  });
});

describe('save, if, chance', () => {
  it('save: провал → onFail, успех → onSuccess; бросок в событиях', () => {
    const state = arena();
    const hard: Effect = {
      e: 'save',
      who: 'target',
      ability: 'dex',
      dc: 30,
      onFail: [{ e: 'setFlag', flag: 'test.failed', value: true }],
      onSuccess: [{ e: 'setFlag', flag: 'test.saved', value: true }],
    };
    const out = run(state, [hard, { ...hard, dc: 1 }]);
    const rolls = eventsOf(out, 'roll');
    expect(rolls.map((r) => r.roll.kind)).toEqual(['save', 'save']);
    expect(rolls[0]?.roll).toMatchObject({ who: 'foe', ability: 'dex', target: { kind: 'DC', value: 30 } });
    expect(state.flags).toEqual({ 'test.failed': true, 'test.saved': true });
  });

  it('save: Сл из выражения (tier, spellSave источника)', () => {
    const state = arena();
    creature(state, 'hero').classes = [{ classId: 'wizard', level: 1 }];
    creature(state, 'hero').abilities.int = 16;
    const out = run(state, [
      { e: 'save', who: 'target', ability: 'wis', dc: { tier: 'hard' }, onFail: [] },
      { e: 'save', who: 'target', ability: 'wis', dc: { spellSave: 'self' }, onFail: [] },
    ]);
    expect(eventsOf(out, 'roll').map((r) => r.roll.target?.value)).toEqual([20, 13]);
  });

  it('save: в ветках доступен исход (outcome) для if', () => {
    const state = arena();
    run(state, [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: 30,
        onFail: [ifFx({ p: 'outcome', is: 'saveFailed' }, [{ e: 'setFlag', flag: 'test.ok', value: true }])],
      },
    ]);
    expect(state.flags['test.ok']).toBe(true);
  });

  it('if: then/else по условию', () => {
    const state = arena();
    addStatus(state, 'foe', 'test.plain');
    run(state, [
      ifFx(
        { p: 'hasStatus', who: 'target', status: 'test.plain' },
        [{ e: 'setFlag', flag: 'test.a', value: 1 }],
        [{ e: 'setFlag', flag: 'test.a', value: 2 }],
      ),
      ifFx(
        { p: 'hasStatus', who: 'self', status: 'test.plain' },
        [{ e: 'setFlag', flag: 'test.b', value: 1 }],
        [{ e: 'setFlag', flag: 'test.b', value: 2 }],
      ),
    ]);
    expect(state.flags).toEqual({ 'test.a': 1, 'test.b': 2 });
  });

  it('chance: 100% — всегда, 0% — никогда; бросок через rng', () => {
    const state = arena();
    const before = [...state.rng.s];
    run(state, [
      chanceFx(100, [{ e: 'setFlag', flag: 'test.always', value: true }]),
      chanceFx(0, [{ e: 'setFlag', flag: 'test.never', value: true }]),
    ]);
    expect(state.flags).toEqual({ 'test.always': true });
    expect(state.rng.s).not.toEqual(before);
  });
});

describe('статусы, ресурсы, флаги, концентрация', () => {
  it('applyStatus / removeStatus (по id и по группе, count)', () => {
    const state = arena();
    const out = run(state, [
      { e: 'applyStatus', status: 'test.plain' },
      { e: 'applyStatus', status: 'test.charm' },
    ]);
    const foe = creature(state, 'foe');
    expect(foe.statuses.map((s) => s.statusId)).toEqual(['test.plain', 'test.charm']);
    expect(foe.statuses[0]?.sourceId).toBe('hero');
    expect(eventsOf(out, 'statusApplied')).toHaveLength(2);
    const out2 = run(state, [{ e: 'removeStatus', status: { group: 'charm' } }]);
    expect(foe.statuses.map((s) => s.statusId)).toEqual(['test.plain']);
    expect(eventsOf(out2, 'statusRemoved')).toEqual([
      expect.objectContaining({ target: 'foe', statusId: 'test.charm' }),
    ]);

    run(state, [
      { e: 'applyStatus', status: 'test.stacky' },
      { e: 'applyStatus', status: 'test.stacky' },
      { e: 'applyStatus', status: 'test.stacky' },
    ]);
    run(state, [{ e: 'removeStatus', status: 'test.stacky', count: 2 }]);
    expect(foe.statuses.map((s) => s.statusId)).toEqual(['test.plain', 'test.stacky']);
  });

  it('applyStatus в контексте концентрации привязывает экземпляр к заклинателю', () => {
    const state = arena();
    creature(state, 'hero').concentration = { actionId: 'test.bless', statusIds: [] };
    run(state, [{ e: 'applyStatus', status: 'bless' }], { concentrationOf: 'hero' });
    const inst = creature(state, 'foe').statuses[0];
    expect(inst?.concentrationOf).toBe('hero');
    expect(inst?.duration).toBe('concentration');
    expect(creature(state, 'hero').concentration?.statusIds).toEqual([inst?.id]);
  });

  it('resource: изменение с границами 0..max, ячейки по уровню', () => {
    const state = arena();
    const hero = creature(state, 'hero');
    hero.resources.ki = { current: 1, max: 2 };
    hero.resources.spellSlot = { current: 3, max: 3, byLevel: [2, 1] };
    const out = run(state, [
      { e: 'resource', res: 'ki', delta: -3 },
      { e: 'resource', res: 'spellSlot', delta: -1, level: 2 },
    ]);
    expect(hero.resources.ki).toEqual({ current: 0, max: 2 });
    expect(hero.resources.spellSlot).toEqual({ current: 2, max: 3, byLevel: [2, 0] });
    expect(eventsOf(out, 'resource')).toEqual([
      expect.objectContaining({ who: 'hero', res: 'ki', delta: -1 }),
      expect.objectContaining({ who: 'hero', res: 'spellSlot', delta: -1, level: 2 }),
    ]);
  });

  it('setFlag пишет флаг и событие', () => {
    const state = arena();
    const out = run(state, [{ e: 'setFlag', flag: 'test.door', value: 'open' }]);
    expect(state.flags['test.door']).toBe('open');
    expect(eventsOf(out, 'flag')).toEqual([expect.objectContaining({ key: 'test.door', value: 'open' })]);
  });

  it('endConcentration снимает статусы заклинания', () => {
    const state = arena();
    creature(state, 'hero').concentration = { actionId: 'test.bless', statusIds: [] };
    run(state, [{ e: 'applyStatus', status: 'bless' }], { concentrationOf: 'hero' });
    const out = run(state, [{ e: 'endConcentration' }]);
    expect(creature(state, 'hero').concentration).toBeUndefined();
    expect(creature(state, 'foe').statuses).toEqual([]);
    expect(eventsOf(out, 'concentration')).toEqual([
      expect.objectContaining({ who: 'hero', op: 'end', actionId: 'test.bless' }),
    ]);
  });

  it('grantAction: действие с длительностью и числом использований; событие actionGranted', () => {
    const state = arena();
    const out = run(state, [{ e: 'grantAction', action: 'test.bonusStrike', until: { rounds: 1 }, uses: 1 }]);
    const [grant] = creature(state, 'hero').grantedActions ?? [];
    expect(grant).toMatchObject({ action: 'test.bonusStrike', duration: { rounds: 1 }, uses: 1, sourceId: 'hero' });
    expect(out).toEqual([
      { seq: state.seq, t: 'actionGranted', who: 'hero', action: 'test.bonusStrike', grantId: grant?.id },
    ]);
  });

  it('grantAction: id не повторяются, даже когда список сокращается; истечение — actionRevoked', () => {
    const state = arena();
    const hero = creature(state, 'hero');
    run(state, [
      { e: 'grantAction', action: 'test.a', until: { rounds: 1 } },
      { e: 'grantAction', action: 'test.b', until: { rounds: 3 } },
    ]);
    const out: GameEvent[] = [];
    tickStatuses(state, { phase: 'turnStart', actor: 'hero' }, content, out);
    expect(hero.grantedActions?.map((g) => g.action)).toEqual(['test.b']);
    const revoked = eventsOf(out, 'actionRevoked');
    expect(revoked).toEqual([expect.objectContaining({ who: 'hero', action: 'test.a' })]);
    run(state, [{ e: 'grantAction', action: 'test.c', until: { rounds: 1 } }]);
    const ids = [revoked[0]?.grantId, ...(hero.grantedActions ?? []).map((g) => g.id)];
    expect(new Set(ids).size).toBe(3);
  });
});

describe('move и hazard', () => {
  it('push: прямо от источника на d; событие moved forced', () => {
    const state = arena();
    const out = run(state, [{ e: 'move', who: 'target', kind: 'push', d: { ft: 10 } }]);
    expect(creature(state, 'foe').pos).toEqual({ x: 4.5, y: 0, z: 0 });
    expect(eventsOf(out, 'moved')).toEqual([
      expect.objectContaining({
        actor: 'foe',
        kind: 'forced',
        cost: 0,
        path: [
          { x: 1.5, y: 0, z: 0 },
          { x: 4.5, y: 0, z: 0 },
        ],
      }),
    ]);
  });

  it('pull: к источнику, но не сквозь него', () => {
    const state = arena();
    creature(state, 'foe').pos = { x: 6, y: 0, z: 0 };
    creature(state, 'ally').pos = { x: 0, y: 0, z: 5 };
    run(state, [{ e: 'move', who: 'target', kind: 'pull', d: { m: 10 } }]);
    const { x } = creature(state, 'foe').pos;
    expect(x).toBeGreaterThanOrEqual(1);
    expect(x).toBeLessThan(1.2);
  });

  it('push с картой останавливается у стены', () => {
    const state = arena();
    const map = compileMap({
      id: 'test.box',
      name: 'test.map.box',
      size: { w: 6, d: 4 },
      cell: 0.5,
      brushes: [
        { id: 'floor', kind: 'floor', min: { x: 0, y: -0.2, z: 0 }, max: { x: 6, y: 0, z: 4 }, material: 'stone' },
        { id: 'wall', kind: 'wall', min: { x: 4, y: 0, z: 0 }, max: { x: 4.5, y: 3, z: 4 }, material: 'stone' },
      ],
      props: [],
      spawns: [],
      zones: [],
      lighting: { timeOfDay: 'day' },
    });
    creature(state, 'hero').pos = { x: 0.5, y: 0, z: 2 };
    creature(state, 'foe').pos = { x: 2, y: 0, z: 2 };
    run(state, [{ e: 'move', who: 'target', kind: 'push', d: { m: 6 } }], { map });
    const { x } = creature(state, 'foe').pos;
    expect(x).toBeGreaterThan(3);
    expect(x).toBeLessThan(4);
  });

  it('teleport: в точку контекста, не дальше d', () => {
    const state = arena();
    const out = run(state, [{ e: 'move', who: 'self', kind: 'teleport', d: { m: 9 } }], {
      point: { x: 0, y: 0, z: 20 },
    });
    expect(creature(state, 'hero').pos).toEqual({ x: 0, y: 0, z: 9 });
    expect(eventsOf(out, 'moved')[0]?.kind).toBe('teleport');
  });

  it('hazard create и transform (ignite: grease → fire; douse: fire исчезает)', () => {
    const state = arena();
    const out = run(state, [{ e: 'hazard', op: 'create', hazard: 'test.grease', at: 'point', radius: { ft: 5 } }], {
      point: { x: 3, y: 0, z: 3 },
    });
    expect(state.hazards).toEqual([
      expect.objectContaining({ hazard: 'test.grease', center: { x: 3, y: 0, z: 3 }, radius: 1.5, ownerId: 'hero' }),
    ]);
    expect(eventsOf(out, 'hazard')[0]?.op).toBe('created');
    const ignite = run(state, [{ e: 'hazard', op: 'transform', reaction: 'ignite', radius: { m: 1 } }], {
      point: { x: 3.5, y: 0, z: 3 },
    });
    expect(state.hazards[0]?.hazard).toBe('test.fire');
    expect(eventsOf(ignite, 'hazard')[0]?.op).toBe('changed');
    const douse = run(state, [{ e: 'hazard', op: 'transform', reaction: 'douse', radius: { m: 1 } }], {
      point: { x: 3, y: 0, z: 3 },
    });
    expect(state.hazards).toEqual([]);
    expect(eventsOf(douse, 'hazard')[0]?.op).toBe('removed');
  });

  it('hazard с длительностью в бою: expiresAtRound', () => {
    const state = arena();
    state.combat = {
      round: 3,
      order: [{ entityId: 'hero', initiative: 10, tiebreak: 0 }],
      index: 0,
      turn: {
        actorId: 'hero',
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: {},
        attacksLeft: 1,
        spellSlotSpentThisTurn: false,
      },
    };
    run(state, [
      { e: 'hazard', op: 'create', hazard: 'test.fog', at: 'target', radius: { m: 3 }, duration: { minutes: 1 } },
    ]);
    expect(state.hazards[0]).toMatchObject({ center: { x: 1.5, y: 0, z: 0 }, expiresAtRound: 13 });
  });
});

describe('эффекты конвейера', () => {
  it('attack без обработчика — ошибка; с обработчиком hooks.attack — вызывается', () => {
    const state = arena();
    const attack: Effect = { e: 'attack', with: 'main', target: 'target' };
    expect(() => run(state, [attack])).toThrow(/rules\.error/);
    const calls: string[] = [];
    run(state, [attack], {
      hooks: {
        attack: (_d, eff, c) => {
          calls.push(`${eff.with}:${c.roles.target}`);
        },
      },
    });
    expect(calls).toEqual(['main:foe']);
  });

  it('эффекты, исполняемые только конвейером (adjustRoll, useAction, summon), без обработчика — ошибка', () => {
    const state = arena();
    expect(() => run(state, [{ e: 'adjustRoll', add: 2 }])).toThrow(/rules\.error/);
    expect(() => run(state, [{ e: 'useAction', action: 'x', free: true }])).toThrow(/rules\.error/);
    expect(() => run(state, [{ e: 'summon', creature: 'test.wolf', controlledBy: 'self' }])).toThrow(/rules\.error/);
  });
});
