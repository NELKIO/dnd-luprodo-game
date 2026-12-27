import { describe, expect, it } from 'vitest';
import type { ContentBundle, GameEvent } from '../src';
import { turnEndRules } from '../src/pipeline/resolve';
import { instantiateCreature } from '../src/story/storyEffects';
import { duelContent, duelState, eventsOf, fighter, giveTurn, v } from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

// Content depends on rules; only load it at test runtime.
const packsPath = new URL('../../content/src/index.ts', import.meta.url).href;
const { loadBundle, STAGE0_PACKS } = await import(packsPath);
const base: ContentBundle = loadBundle(STAGE0_PACKS);
const bosses = Object.values(base.creatures).filter((c) => c.resources?.legendaryActions);

function duel(id: string, override?: 'name' | 'portrait' | 'legacy', distance = 2.5) {
  const original = base.creatures[id];
  if (!original) throw new Error(id);
  const template = override
    ? {
        ...original,
        id: 'battle:b',
        ...(override === 'portrait' ? { portrait: 'iron-king' } : { name: 'battle.b.name' }),
        ...(override === 'legacy' ? {} : { description: 'battle.b.desc', tags: ['boss', `sourceTemplate:${id}`] }),
      }
    : original;
  const content = { ...base, creatures: { ...base.creatures, ...duelContent().creatures, [template.id]: template } };
  const hero = fighter('hero', 'duel.fighter', v(distance, 0, 0));
  const state = duelState([hero], content);
  const boss = instantiateCreature(state, content, template, {
    id: 'b',
    controller: 'ai',
    faction: 'hostile',
    pos: v(0, 0, 0),
    facing: 0,
  });
  state.combat?.order.push({ entityId: boss.id, initiative: 1, tiebreak: 1 });
  return { state, content, hero, boss };
}

function legendary({ state, content, hero, boss }: ReturnType<typeof duel>) {
  const events: GameEvent[] = [];
  const before = boss.resources.legendaryActions?.current ?? 0;
  turnEndRules(state, hero.id, content, undefined, events);
  const actions = eventsOf(events, 'legendaryAction');
  expect(actions).toHaveLength(1);
  expect(boss.resources.legendaryActions?.current).toBe(before - 1);
  return actions[0]?.actionId;
}

describe('legendary actions of battle slot copies', () => {
  it.each(bosses)('$id retains its legendary choice after a name or portrait change', ({ id }) => {
    const expected = legendary(duel(id));
    for (const change of ['name', 'portrait', 'legacy'] as const) expect(legendary(duel(id, change))).toBe(expected);
  });
  it('allows the renamed young dragon to use both special legendary actions', () => {
    expect(legendary(duel('youngObsidianDragon', 'name'))).toBe('tailPush');
    const fight = duel('youngObsidianDragon', 'portrait');
    fight.state.entities.ally = fighter('ally', 'duel.fighter', v(-2.5, 0, 0));
    expect(legendary(fight)).toBe('wingGust');
  });
});

describe('boss attack profiles', () => {
  it('reserves the push for the second hit and for the legendary slam', () => {
    expect(base.actions.titanBarrage?.outcomes.always?.map((e) => e.e === 'attack' && e.with)).toEqual([
      'titanImpact',
      'titanSlam',
    ]);
    expect(base.actions.titanImpact?.outcomes.onHit).toEqual([
      { e: 'damage', type: 'bludgeoning', amount: { dice: '3d8+7' } },
    ]);
    const { state, content, hero, boss } = duel('titanIronGolem', 'name');
    hero.hp = { current: 100, max: 100, temp: 0 };
    giveTurn(state, boss.id, content);
    const events = act(state, content, { actor: boss.id, action: 'titanBarrage', targets: { entities: [hero.id] } });
    expect(events.map((e) => e.t).filter((t) => t === 'damage' || t === 'moved')).toEqual([
      'damage',
      'damage',
      'moved',
    ]);
    expect(hero.pos).toEqual(v(5.5, 0, 0));
    expect(legendary(duel('titanIronGolem', 'name'))).toBe('titanSlam');
  });
  it('hurls iron at 18 m with +11 and then needs a recharge', () => {
    const { state, content, hero, boss } = duel('titanIronGolem', 'name', 19.5);
    giveTurn(state, boss.id, content);
    const cmd = { actor: boss.id, action: 'titanHurl', targets: { entities: [hero.id] } };
    const roll = eventsOf(act(state, content, cmd), 'roll')[0]?.roll;
    if (!roll) throw new Error('Missing attack roll');
    expect(roll.total - roll.kept).toBe(11);
    expect(reasons(state, content, cmd)).toContain('recharging');
    expect(content.actions.titanHurl?.limits).toEqual({ recharge: [5, 6] });
    expect(content.actions.titanHurl?.targeting).toMatchObject({ range: { m: 18 } });
    expect(content.actions.titanHurl?.outcomes.onHit).toEqual(content.actions.titanImpact?.outcomes.onHit);
  });
  it('reduces only the radiant component of the solar bow', () => {
    expect(base.actions.seraphLongbow?.outcomes.onHit).toEqual([
      { e: 'damage', type: 'piercing', amount: { dice: '2d8+5' } },
      { e: 'damage', type: 'radiant', amount: { dice: '3d8' } },
    ]);
  });
});
