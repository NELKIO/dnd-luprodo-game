import { describe, expect, it } from 'vitest';
import { applyStatus, type ContentBundle, removeStatuses, rest } from '../src';
import {
  arm,
  duelContent,
  duelMap,
  duelState,
  eventsOf,
  fighter,
  giveTurn,
  reseed,
  seedWhere,
  slots,
  v,
} from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

const packsPath = new URL('../../content/src/index.ts', import.meta.url).href;
const { loadBundle, STAGE0_PACKS } = await import(packsPath);
const content: ContentBundle = loadBundle(STAGE0_PACKS);
Object.assign(content.creatures, duelContent().creatures);
const actor = 'hero';

function arena(action: string, classId = 'cleric') {
  const hero = fighter(actor, 'duel.wizard', v(0, 0, 0), {
    classes: [{ classId, level: classId === 'warlock' ? 5 : 20 }],
    hp: { max: 75, current: 75, temp: 0 },
    actions: [action, 'meleeAttack'],
    features: [],
    reactions: [],
  });
  slots(hero, [4, 3, 3, 3, 3, 2, 2, 1, 1]);
  const ally = fighter('ally', 'duel.fighter', v(0, 0, 3), { hp: { max: 10, current: 10, temp: 0 } });
  const foe = fighter('foe', 'duel.brute', v(1.5, 0, 0), { hp: { max: 200, current: 200, temp: 0 }, reactions: [] });
  const state = duelState([hero, ally, foe], content);
  return { hero, ally, foe, state };
}

describe('Point summons', () => {
  it.each([
    ['spiritualWeapon', 34.2],
    ['summonFey', 51.3],
    ['summonElemental', 51.3],
    ['summonDragon', 34.2],
    ['summonFey', 30],
  ] as const)('lands Distant %s exactly at %i m', (action, x) => {
    const { state, hero } = arena(action, 'sorcerer');
    const point = v(x, 0, 0);
    const cmd = { actor, action, targets: { point } };
    expect(reasons(state, content, cmd)).toContain('tooFar');
    applyStatus(state, actor, 'distantSpellReady', {}, content, []);
    const events = act(state, content, cmd);
    expect(eventsOf(events, 'spawned')).toHaveLength(1);
    expect(Object.values(state.entities).find((c) => c.summon?.sourceAction === action)?.pos).toEqual(point);
    expect(hero.statuses.some((s) => s.statusId === 'distantSpellReady')).toBe(false);
  });

  it('uses the cast circle for both validation and landing inside a globe, not for other spells', () => {
    const action = 'summonFey';
    const { state, hero } = arena(action, 'wizard');
    const point = v(12, 0, 0);
    state.hazards.push({ id: 'globe', hazard: 'globeOfInvulnerability', center: point, radius: 3, spellLevel: 5 });
    const cmd = { actor, action, targets: { point } };
    expect(reasons(state, content, { ...cmd, slotLevel: 5 })).toContain('blockedByGlobe');
    hero.actions.push('mistyStep');
    expect(reasons(state, content, { ...cmd, action: 'mistyStep', slotLevel: 6 })).toContain('blockedByGlobe');
    act(state, content, { ...cmd, slotLevel: 6 });
    expect(Object.values(state.entities).find((c) => c.summon?.sourceAction === action)).toMatchObject({
      pos: point,
      summon: { slotLevel: 6 },
    });
  });
});

describe('Aid', () => {
  const action = 'aid';
  const targets = { entities: [actor, 'ally'] };
  it('adds current and maximum HP at full or zero health, and clamps only excess HP on removal', () => {
    const { state, hero, ally } = arena(action);
    ally.hp.current = 0;
    ally.life.state = 'downed';
    applyStatus(state, ally.id, 'unconscious', { params: { zeroHp: true } }, content, []);
    const events = act(state, content, { actor, action, targets, slotLevel: 5 });
    expect(eventsOf(events, 'healed').map((e) => e.amount)).toEqual([20, 20]);
    expect(hero.hp).toMatchObject({ max: 95, current: 95 });
    expect(ally.hp).toMatchObject({ max: 30, current: 20 });
    expect(ally.life.state).toBe('alive');
    expect(ally.statuses.map((s) => s.statusId)).not.toContain('unconscious');
    ally.hp.current = 6;
    for (const id of targets.entities) expect(removeStatuses(state, id, action, content, [])).toBe(1);
    expect(hero.hp).toMatchObject({ max: 75, current: 75 });
    expect(ally.hp).toMatchObject({ max: 10, current: 6 });
  });

  it('keeps the ninth-circle bonus separate from Heroes’ Feast and permanent HP', () => {
    const { state, hero } = arena(action);
    state.rng.bias = 'max';
    applyStatus(state, actor, 'heroesFeast', {}, content, []);
    expect(hero.hp.max).toBe(95);
    act(state, content, { actor, action, targets, slotLevel: 9 });
    expect(hero.hp).toMatchObject({ max: 135, current: 135 });
    removeStatuses(state, actor, action, content, []);
    expect(hero.hp).toMatchObject({ max: 95, current: 95 });
    removeStatuses(state, actor, 'heroesFeast', content, []);
    expect(hero.hp).toMatchObject({ max: 75, current: 75 });
  });

  it('refreshes without repeat healing, grants only the upgrade, and expires once after eight hours', () => {
    const { state, hero } = arena(action);
    delete state.combat;
    state.mode = 'exploration';
    const cast = (slotLevel: number) => act(state, content, { actor, action, targets, slotLevel });
    cast(2);
    expect(hero.hp).toMatchObject({ max: 80, current: 80 });
    const draft = { s: state, content, map: duelMap(), out: [] };
    rest(draft, 'short');
    hero.hp.current -= 10;
    expect(eventsOf(cast(2), 'healed')).toEqual([]);
    expect(hero.statuses.find((s) => s.statusId === action)?.duration).toEqual({ hours: 8 });
    cast(5);
    cast(2);
    expect(hero.statuses.filter((s) => s.statusId === action)).toHaveLength(1);
    expect(hero.hp).toMatchObject({ max: 95, current: 85 });
    rest(draft, 'long');
    expect(hero.hp).toMatchObject({ max: 75, current: 75 });
    expect(hero.statuses.some((s) => s.statusId === action)).toBe(false);
    expect(removeStatuses(state, actor, action, content, [])).toBe(0);
  });
});

it('Mass Heal cleanses full-health recipients with a positive allocation, not unallocated targets', () => {
  const action = 'massHeal';
  const { state, hero, ally } = arena(action);
  for (const status of ['blinded', 'deafened', 'poisoned']) applyStatus(state, ally.id, status, {}, content, []);
  applyStatus(state, actor, 'poisoned', {}, content, []);
  const targets = { entities: [ally.id, actor], healing: { ally: 1 } };
  const events = act(state, content, { actor, action, targets });
  expect(eventsOf(events, 'healed')).toEqual([]);
  expect(ally.statuses).toEqual([]);
  expect(hero.statuses.map((s) => s.statusId)).toContain('poisoned');
});

it.each([20, 17])('Eldritch Smite inherits the Pact weapon hit (natural %i)', (roll) => {
  const action = 'eldritchSmite';
  const { state, hero, foe } = arena(action, 'warlock');
  hero.features.push('pactOfTheBlade', action);
  slots(hero, [0, 0, 2]);
  arm(state, actor, 'mainHand', 'longsword');
  reseed(
    state,
    seedWhere([20], ([n]) => n === roll),
  );
  const targets = { entities: [foe.id] };
  act(state, content, { actor, action: 'meleeAttack', targets });
  expect(foe.statuses.find((s) => s.statusId === 'eldritchSmiteOpening')?.params?.crit).toBe(roll === 20);
  const damage = eventsOf(act(state, content, { actor, action, targets, slotLevel: 3 }), 'damage');
  expect(damage[0]).toMatchObject({ crit: roll === 20, parts: [{ type: 'force', dice: roll === 20 ? '8d8' : '4d8' }] });
});

it.each(['restore', 'wishResist_fire'])(
  'Greater Divine Intervention: %s pays only the cooldown, even after losing Wish',
  (variant) => {
    const action = 'greaterDivineIntervention';
    const { state, hero } = arena(action);
    hero.features.push(action);
    hero.resources.divineIntervention = { current: 1, max: 1 };
    if (variant === 'wishResist_fire') hero.wishLost = true;
    state.rng.bias = 'min';
    act(state, content, { actor, action, variant });
    expect(hero.divineInterventionCooldown).toBe(2);
    expect(hero.resources.divineIntervention.current).toBe(0);
    expect(hero.wishStress).toBeUndefined();
    expect(hero.wishLost).toBe(variant === 'wishResist_fire' ? true : undefined);
    hero.resources.divineIntervention.current = 1;
    giveTurn(state, actor, content);
    expect(reasons(state, content, { actor, action, variant })).toContain('actionUnavailable');
  },
);

it('Slow offers the base cube first and still accepts individual targets', () => {
  const action = 'slow';
  const { state, foe } = arena(action, 'wizard');
  expect(content.actions.slow?.variants?.map((v) => v.id)).toEqual(['cube', 'select']);
  expect(reasons(state, content, { actor, action, variant: 'cube', targets: { point: foe.pos } })).toEqual([]);
  expect(reasons(state, content, { actor, action, variant: 'select', targets: { entities: [foe.id] } })).toEqual([]);
});
