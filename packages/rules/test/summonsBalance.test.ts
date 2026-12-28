import { describe, expect, it } from 'vitest';
import { type ContentBundle, featuresOf, type GameEvent, type GameState, ownActions } from '../src';
import { summonEffect } from '../src/combat/summons';
import { attacksPerAction } from '../src/pipeline/economy';
import { duelContent, duelMap, duelState, eventsOf, fighter, giveTurn, slots, v } from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

// Like expansion2024, load the dependent package only at test runtime.
const packsPath = new URL('../../content/src/index.ts', import.meta.url).href;
const { loadBundle, STAGE0_PACKS } = await import(packsPath);
const content: ContentBundle = loadBundle(STAGE0_PACKS);
Object.assign(content.creatures, duelContent().creatures);

function ranger(id: string, level: number, subclassId: string, x = 0) {
  const hero = fighter(id, 'duel.fighter', v(x, 0, 0), { classes: [{ classId: 'ranger', level, subclassId }] });
  hero.features = featuresOf(hero, content);
  if (subclassId === 'beastMaster') hero.resources.primalBond = { current: 1, max: 1 };
  else {
    hero.resources.feyReinforcements = { current: 1, max: 1 };
    slots(hero, [4, 3, 3, 2]);
  }
  return hero;
}

function spawned(state: GameState, events: GameEvent[]) {
  const id = eventsOf(events, 'spawned')[0]?.who;
  const creature = id && state.entities[id];
  if (!creature) throw new Error('Summon did not appear');
  return creature;
}

describe('Beast Master', () => {
  it.each([
    [6, 35, 1],
    [7, 40, 1],
    [8, 45, 1],
    [11, 60, 2],
    [16, 85, 2],
    [20, 105, 2],
  ])('level %i grants %i HP and %i attacks without a spell slot', (level, hp, attacks) => {
    const hero = ranger('hero', level, 'beastMaster');
    const foe = fighter('foe', 'duel.brute', v(3, 0, 0));
    const state = duelState([hero, foe], content);
    const action = level < 7 ? 'summonPrimalBeast' : 'summonTrainedBeast';
    const events = act(state, content, { actor: hero.id, action, targets: { point: v(1.5, 0, 0) } });
    const beast = spawned(state, events);
    expect(beast.hp).toMatchObject({ current: hp, max: hp });
    expect(beast.summon?.slotLevel).toBeUndefined();
    expect(hero.resources.primalBond?.current).toBe(0);
    expect(attacksPerAction(state, beast.id, content)).toBe(attacks);
    giveTurn(state, beast.id, content);
    const maul = {
      actor: beast.id,
      action: level < 7 ? 'beastMaul' : 'beastMaulForce',
      targets: { entities: [foe.id] },
    };
    for (let i = 0; i < attacks; i++) act(state, content, maul);
    expect(reasons(state, content, maul)).not.toEqual([]);
  });

  it('switches the conditional action when the owner learns Exceptional Training', () => {
    const hero = ranger('hero', 6, 'beastMaster');
    const state = duelState([hero], content);
    expect(ownActions(state, hero, content)).toContain('summonPrimalBeast');
    hero.classes = [{ classId: 'ranger', level: 7, subclassId: 'beastMaster' }];
    const actions = ownActions(state, hero, content);
    expect(actions).not.toContain('summonPrimalBeast');
    expect(actions).toContain('summonTrainedBeast');
  });
});

const fey = (actor: string, variant: string, x: number, slotLevel = 3) => ({
  actor,
  action: 'summonFey',
  variant,
  slotLevel,
  targets: { point: v(x, 0, 3) },
});

describe('Fey Reinforcements', () => {
  it('replaces only the owner’s unfocused spirit across the five casts from the audit', () => {
    const hero = ranger('hero', 16, 'feyWanderer');
    const other = ranger('other', 16, 'feyWanderer', -6);
    const zombie = fighter('zombie', 'duel.brute', v(-9, 0, 0), {
      summon: { ownerId: hero.id, sourceAction: 'fingerOfDeath', ephemeral: false },
    });
    const state = duelState([other, hero, zombie], content);
    const foreign = spawned(state, act(state, content, fey(other.id, 'freeUnfocused', -6)));
    giveTurn(state, hero.id, content);
    const focused = spawned(state, act(state, content, fey(hero.id, 'standard', -3, 4)));
    expect(focused.summon?.concentrationOf).toBe(hero.id);
    let previous: string | undefined;
    for (let i = 0; i < 5; i++) {
      giveTurn(state, hero.id, content);
      const events = act(state, content, fey(hero.id, i ? 'unfocused' : 'freeUnfocused', i * 1.5, i === 4 ? 4 : 3));
      const spirit = spawned(state, events);
      expect(spirit.summon?.concentrationOf).toBeUndefined();
      expect(spirit.hp.max).toBe(i === 4 ? 40 : 30);
      expect(eventsOf(events, 'despawned').map((e) => e.who)).toEqual(previous ? [previous] : []);
      if (previous) expect(state.entities[previous]).toBeUndefined();
      expect(state.combat?.order.map((e) => e.entityId)).toEqual([
        other.id,
        foreign.id,
        hero.id,
        spirit.id,
        focused.id,
        zombie.id,
      ]);
      expect(hero.concentration?.actionId).toBe('summonFey');
      previous = spirit.id;
    }
    expect(hero.resources.spellSlot?.byLevel).toEqual([4, 3, 0, 0]);
    expect(hero.resources.feyReinforcements?.current).toBe(0);
  });

  it('keeps the previous spirit when no legal landing remains at resolution', () => {
    const hero = ranger('hero', 16, 'feyWanderer');
    const state = duelState([hero], content);
    const spirit = spawned(state, act(state, content, fey(hero.id, 'freeUnfocused', 0)));
    giveTurn(state, hero.id, content);
    const map = duelMap();
    const invalid = fey(hero.id, 'unfocused', 3);
    // Within spell range, but neither this point nor any nearby landing has a floor at this height.
    invalid.targets.point.y = 8;
    expect(reasons(state, content, invalid, map)).toContain('invalidPoint');
    const out: GameEvent[] = [];
    summonEffect(
      state,
      { e: 'summon', controlledBy: 'self', creature: 'feySpirit', duration: { rounds: 10 } },
      { roles: { self: hero.id }, event: { action: invalid.action }, point: invalid.targets.point, slotLevel: 3, map },
      content,
      out,
    );
    expect(out).toEqual([]);
    expect(state.entities[spirit.id]).toBe(spirit);
    expect(state.combat?.order.map((e) => e.entityId)).toEqual([hero.id, spirit.id]);
  });
});
