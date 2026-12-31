import {
  applyStatus,
  compileMap,
  createInitialState,
  evaluateCondition,
  type GameEvent,
  turnEndRules,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { academyHall, loadBundle, STAGE0_PACKS } from '../src';

const content = loadBundle(STAGE0_PACKS);
const map = compileMap(academyHall);
function duel(templateId: string, distance: number) {
  const state = createInitialState({
    seed: 'legendary-auras',
    content,
    map,
    scenario: {
      id: 'legendary-auras',
      mapId: academyHall.id,
      dialogues: [],
      party: [{ templateId: 'primordialBehemoth', spawnId: 'teamA_1', controller: 'ai' }],
      npcs: [{ templateId, spawnId: 'teamB_1', faction: 'hostile' }],
      encounters: {},
    },
  });
  const boss = state.entities.teamB_1;
  const hero = state.entities.teamA_1;
  expect.assert(boss && hero);
  boss.pos = { x: 5, y: 0, z: 12 };
  hero.pos = { x: 5 + distance, y: 0, z: 12 };
  const events: GameEvent[] = [];
  const end = () => turnEndRules(state, hero.id, content, undefined, events);
  return { state, boss, hero, events, end };
}

describe('legendary end-of-turn auras', () => {
  it.each([0, 50])('a charmed Chrono Archon cannot retaliate or rewind with %i HP missing', (lost) => {
    const { state, boss, hero, events, end } = duel('chronoArchon', 8);
    boss.hp.current -= lost;
    expect(applyStatus(state, boss.id, 'charmed', { sourceId: hero.id }, content, events)).toBeDefined();
    end();
    expect(events.some((e) => e.t === 'legendaryAction' || e.t === 'actionDeclared')).toBe(false);
    expect(boss.resources.legendaryActions?.current).toBe(3);
    expect(boss.hp.current).toBe(boss.hp.max - lost);
  });

  it('filters an exhausted Chrono Archon before resolving its free action', () => {
    const { state, boss, hero } = duel('chronoArchon', 8);
    const when = content.features.chronoDominion?.aura?.when;
    const pool = boss.resources.legendaryActions;
    expect.assert(when && pool);
    const eligible = () =>
      evaluateCondition(when, { state, content, roles: { source: boss.id, self: hero.id, target: hero.id } }, 'fast')
        .ok;
    pool.current = 1;
    expect(eligible()).toBe(true);
    pool.current = 0;
    expect(eligible()).toBe(false);
  });

  it('hurls one magma bomb at range, reserving the last point for melee', () => {
    const { boss, hero, events, end } = duel('ancientMagmaWyrm', 16);
    end();
    expect(hero.hp.current).toBeLessThan(hero.hp.max);
    expect(boss.resources.legendaryActions?.current).toBe(1);
    end();
    expect(events.filter((e) => e.t === 'legendaryAction')).toMatchObject([{ actionId: 'magmaBomb', cost: 2 }]);
    hero.pos.x = boss.pos.x + 5;
    end();
    expect(events.filter((e) => e.t === 'actionDeclared').map((e) => e.action)).toEqual(['magmaBomb', 'tailSweep']);
    expect(boss.resources.legendaryActions?.current).toBe(0);
  });

  it('does not use the normal 36 m bomb range for a legendary response', () => {
    const { boss, events, end } = duel('ancientMagmaWyrm', 24);
    end();
    expect(events.some((e) => e.t === 'legendaryAction')).toBe(false);
    expect(boss.resources.legendaryActions?.current).toBe(3);
  });
});

it('uses the obsidian portrait for the young dragon and the summoned dragon, not the construct', () => {
  for (const id of ['youngObsidianDragon', 'draconicSpirit']) {
    expect(content.creatures[id]).toMatchObject({ creatureType: 'dragon', portrait: 'obsidian-dragon' });
  }
  expect(content.creatures.constructSpirit).toMatchObject({ creatureType: 'construct', portrait: 'iron-king' });
});
