import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, emptyContentBundle, isGameState } from '../src';
import { equip, makeCreature, makeState } from './fixtures/basic';

function valid() {
  const state = makeState([makeCreature('hero'), makeCreature('foe', { faction: 'hostile', controller: 'ai' })]);
  equip(state, 'hero', 'mainHand', 'longsword');
  return state;
}

describe('isGameState', () => {
  it('валидное состояние (и после JSON-круга) проходит', () => {
    const state = valid();
    expect(isGameState(state)).toBe(true);
    expect(isGameState(JSON.parse(JSON.stringify(state)))).toBe(true);
  });

  it('не объект и неверная версия — нет', () => {
    expect(isGameState(null)).toBe(false);
    expect(isGameState('state')).toBe(false);
    expect(isGameState({ ...valid(), version: 2 })).toBe(false);
  });

  it('битые поля верхнего уровня — нет', () => {
    expect(isGameState({ ...valid(), rng: { seed: 'x', s: [1, 2, 3] } })).toBe(false);
    expect(isGameState({ ...valid(), mode: 'paused' })).toBe(false);
    expect(isGameState({ ...valid(), entities: [] })).toBe(false);
    expect(isGameState({ ...valid(), party: { members: [], groups: [] } })).toBe(false);
    expect(isGameState({ ...valid(), houseRules: { ...DEFAULT_HOUSE_RULES, karmicDice: 'yes' } })).toBe(false);
    const { xp: _xp, ...noXp } = valid();
    expect(isGameState(noXp)).toBe(false);
  });

  it('у каждого существа проверяются обязательные поля', () => {
    const noHp = valid();
    const hero = noHp.entities.hero as unknown as Record<string, unknown>;
    delete hero.hp;
    expect(isGameState(noHp)).toBe(false);

    const badLife = valid();
    (badLife.entities.foe as unknown as Record<string, unknown>).life = {
      state: 'sleeping',
      deathSaves: { s: 0, f: 0 },
    };
    expect(isGameState(badLife)).toBe(false);

    const badAbilities = valid();
    (badAbilities.entities.foe as unknown as Record<string, unknown>).abilities = { str: 10 };
    expect(isGameState(badAbilities)).toBe(false);

    const idMismatch = valid();
    const foe = idMismatch.entities.foe;
    if (foe) foe.id = 'other';
    expect(isGameState(idMismatch)).toBe(false);
  });

  it('пустой бандл контента содержит все разделы', () => {
    const b = emptyContentBundle();
    expect(Object.keys(b).sort()).toEqual(
      [
        'actions',
        'backgrounds',
        'classes',
        'conditionDefs',
        'creatures',
        'dialogues',
        'features',
        'hazards',
        'items',
        'lists',
        'loc',
        'maps',
        'reactions',
        'resources',
        'scaleTables',
        'scenarios',
        'species',
        'statuses',
        'subclasses',
      ].sort(),
    );
    expect(b.loc).toEqual({ ru: {}, en: {} });
  });
});
