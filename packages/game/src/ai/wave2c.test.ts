/**
 * Unit tests for Wave 2C (D&D 2024 L13-14):
 * - VII-circle spell scoring helpers (`divineWordTargetValue`, `prismaticSprayExpectedValue`, `powerWordFortifyPlan`);
 * - flying/airborne & caster-threat / antimagic cone scoring (`isFlyingOrAirborne`, `antimagicConeScore`);
 * - action classification & control status tracking (`classifyAction`, `hasControlEffect`) for VII spells & CR13-14 boss abilities.
 */
import type { ActionDef, ContentBundle, Creature, GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  antimagicConeScore,
  divineWordTargetValue,
  isFlyingOrAirborne,
  powerWordFortifyPlan,
  prismaticSprayExpectedValue,
} from './magic';
import { classifyAction, hasControlEffect } from './tactics';

function makeCreature(id: string, patch: Partial<Creature> = {}): Creature {
  return {
    id,
    templateId: 'hero',
    name: { text: id },
    faction: 'party',
    controller: 'player',
    size: 'medium',
    pos: { x: 0, y: 0, z: 0 },
    facing: 0,
    hp: { current: 100, max: 100, temp: 0 },
    life: { state: 'alive' },
    abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 14, cha: 12 },
    classes: [],
    features: [],
    statuses: [],
    resources: {},
    equipment: {},
    inventory: [],
    actions: [],
    ...patch,
  } as Creature;
}

function makeSpellAction(id: string, override: Partial<ActionDef>): ActionDef {
  return {
    id,
    name: { text: id },
    icon: id,
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 100 } },
    resolution: { kind: 'auto' },
    outcomes: {},
    spell: { level: 7, lists: ['wizard'], school: 'evocation', components: ['V', 'S'], duration: 'instant' },
    ...override,
  } as ActionDef;
}

function makeContent(actions: Record<string, ActionDef> = {}, overrides: Partial<ContentBundle> = {}): ContentBundle {
  return {
    actions,
    statuses: {
      concentratingBuff: { id: 'concentratingBuff', name: { text: 'buff' }, groups: ['magical'] },
      astralHover: { id: 'astralHover', name: { text: 'hover' } },
      crimsonAirborne: { id: 'crimsonAirborne', name: { text: 'airborne' } },
      flyTag: {
        id: 'flyTag',
        name: { text: 'fly' },
        modifiers: [{ m: 'tag', tags: ['flying'] }],
      },
      whirlwindCaught: { id: 'whirlwindCaught', name: { text: 'caught' }, implies: ['restrained'] },
      eyeRayParalyzed: { id: 'eyeRayParalyzed', name: { text: 'paralyzed' }, implies: ['paralyzed'] },
      crimsonFrightened: { id: 'crimsonFrightened', name: { text: 'frightened' }, implies: ['frightened'] },
    } as unknown as ContentBundle['statuses'],
    creatures: {
      hero: { id: 'hero', tags: [] },
      wingedBoss: { id: 'wingedBoss', tags: ['flying'] },
    } as unknown as ContentBundle['creatures'],
    items: {},
    classes: {},
    ...overrides,
  } as ContentBundle;
}

function makeState(entities: Creature[]): GameState {
  return {
    entities: Object.fromEntries(entities.map((c) => [c.id, c])),
    hazards: [],
    props: {},
    flags: {},
    mode: 'combat',
  } as unknown as GameState;
}

describe('Wave 2C magic scoring helpers', () => {
  it('divineWordTargetValue matches D&D 2024 HP thresholds and LR discounting', () => {
    expect(divineWordTargetValue(120, false)).toEqual({ tier: 'none', base: 0, lrMult: 0 });
    expect(divineWordTargetValue(51, false).tier).toBe('none');
    expect(divineWordTargetValue(50, false).tier).toBe('deaf');
    expect(divineWordTargetValue(40, false).tier).toBe('blind');
    expect(divineWordTargetValue(30, false).tier).toBe('stun');
    expect(divineWordTargetValue(20, false)).toEqual({ tier: 'kill', base: 105, lrMult: 1 });

    const lrKill = divineWordTargetValue(15, true);
    expect(lrKill.tier).toBe('kill');
    expect(lrKill.lrMult).toBeLessThan(1);
    expect(lrKill.lrMult).toBeGreaterThan(0);

    expect(divineWordTargetValue(20, false).base).toBeGreaterThan(divineWordTargetValue(30, false).base);
    expect(divineWordTargetValue(30, false).base).toBeGreaterThan(divineWordTargetValue(40, false).base);
    expect(divineWordTargetValue(40, false).base).toBeGreaterThan(divineWordTargetValue(50, false).base);
  });

  it('prismaticSprayExpectedValue computes elemental EV, immunity drop, and indigo/violet control', () => {
    const normal = prismaticSprayExpectedValue(1, 0.6, 0.5, 0.5, true, true);
    const immune = prismaticSprayExpectedValue(0, 0.6, 0.5, 0.5, true, true);
    const noControl = prismaticSprayExpectedValue(1, 0.6, 0.5, 0.5, false, false);

    // 42 * 0.8 * (5/7) * (9/8) = 27
    expect(normal.expectedDmg).toBeCloseTo(27, 4);
    expect(normal.controlScore).toBeGreaterThan(0);
    expect(immune.expectedDmg).toBe(0);
    expect(immune.controlScore).toBeCloseTo(normal.controlScore, 4);
    expect(noControl.controlScore).toBe(0);
    expect(noControl.expectedDmg).toBeCloseTo(normal.expectedDmg, 4);
  });

  it('powerWordFortifyPlan maximizes net temp HP across wounded allies and skips heavily shielded targets', () => {
    const a1 = makeCreature('a1', { hp: { current: 20, max: 100, temp: 0 } });
    const a2 = makeCreature('a2', { hp: { current: 40, max: 100, temp: 0 } });
    const a3 = makeCreature('a3', { hp: { current: 60, max: 100, temp: 0 } });
    const a4 = makeCreature('a4', { hp: { current: 80, max: 100, temp: 0 } });
    const shielded = makeCreature('shielded', { hp: { current: 10, max: 100, temp: 35 } });
    const dead = makeCreature('dead', {
      hp: { current: 0, max: 100, temp: 0 },
      life: { state: 'dead', deathSaves: { s: 0, f: 0 } },
    });

    const plan = powerWordFortifyPlan([shielded, dead, a4, a3, a2, a1]);
    expect(plan.picked.map((c) => c.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(plan.perAlly).toBe(30);
    expect(plan.netTempHp).toBe(120);

    // Caps at 6 distinct allies (20 temp HP each) even if 7 allies are eligible.
    const seven = Array.from({ length: 7 }, (_, i) =>
      makeCreature(`m${i}`, { hp: { current: 50, max: 100, temp: 0 } }),
    );
    const capped = powerWordFortifyPlan(seven);
    expect(capped.picked).toHaveLength(6);
    expect(capped.perAlly).toBe(20);
    expect(capped.netTempHp).toBe(120);

    // Partially shielded ally (15 temp) lowers net gain if included at 20 each, so skipped when 5 unshielded exist.
    const mixed = [
      ...Array.from({ length: 5 }, (_, i) => makeCreature(`u${i}`, { hp: { current: 50, max: 100, temp: 0 } })),
      makeCreature('p', { hp: { current: 50, max: 100, temp: 15 } }),
    ];
    const mixedPlan = powerWordFortifyPlan(mixed);
    expect(mixedPlan.picked).toHaveLength(5);
    expect(mixedPlan.perAlly).toBe(24);
    expect(mixedPlan.netTempHp).toBe(120);
  });

  it('isFlyingOrAirborne detects flying tag, boss hover/airborne statuses, and fly modifier', () => {
    const content = makeContent();
    expect(isFlyingOrAirborne(makeCreature('ground'), content)).toBe(false);
    expect(isFlyingOrAirborne(makeCreature('dragon', { templateId: 'wingedBoss' }), content)).toBe(true);
    expect(
      isFlyingOrAirborne(
        makeCreature('beholder', {
          statuses: [{ id: 's1', statusId: 'astralHover', sourceId: 'beholder', appliedSeq: 1, duration: 'permanent' }],
        }),
        content,
      ),
    ).toBe(true);
    expect(
      isFlyingOrAirborne(
        makeCreature('crimson', {
          statuses: [
            {
              id: 's2',
              statusId: 'crimsonAirborne',
              sourceId: 'crimson',
              appliedSeq: 1,
              duration: 'permanent',
            },
          ],
        }),
        content,
      ),
    ).toBe(true);
    expect(
      isFlyingOrAirborne(
        makeCreature('wiz', {
          statuses: [{ id: 's3', statusId: 'flyTag', sourceId: 'wiz', appliedSeq: 1, duration: 'permanent' }],
        }),
        content,
      ),
    ).toBe(true);
  });

  it('antimagicConeScore favors suppressing enemy casters/concentration and penalizes catching allied casters', () => {
    const fireStorm = makeSpellAction('fireStorm', {
      targeting: { type: 'area', shape: 'sphere', size: { ft: 30 }, origin: 'point', range: { ft: 120 } },
      costs: [{ res: 'spellSlot', amount: 1 }],
    });
    const content = makeContent({ fireStorm });

    const beholder = makeCreature('beholder', { faction: 'hostile', controller: 'ai' });
    const enemyMartial = makeCreature('fighter', { faction: 'party', controller: 'player' });
    const enemyCaster = makeCreature('wizard', {
      faction: 'party',
      controller: 'player',
      actions: ['fireStorm'],
      resources: { spellSlot: { current: 1, max: 1, byLevel: [0, 0, 0, 0, 0, 0, 1] } },
      concentration: { actionId: 'reverseGravity', statusIds: [] },
    });
    const enemyBuffed = makeCreature('paladin', {
      faction: 'party',
      controller: 'player',
      statuses: [{ id: 'b1', statusId: 'concentratingBuff', sourceId: 'wizard', appliedSeq: 1, duration: 'permanent' }],
    });
    const allyCaster = makeCreature('allyMage', {
      faction: 'hostile',
      controller: 'ai',
      actions: ['fireStorm'],
      resources: { spellSlot: { current: 1, max: 1, byLevel: [0, 0, 0, 0, 0, 0, 1] } },
    });

    const s = makeState([beholder, enemyMartial, enemyCaster, enemyBuffed, allyCaster]);

    // Martial alone has nothing worth suppressing.
    expect(antimagicConeScore(s, beholder, [enemyMartial], content)).toBe(0);
    // Concentrating caster + magically buffed enemy yields strong positive score.
    const positive = antimagicConeScore(s, beholder, [enemyCaster, enemyBuffed], content);
    expect(positive).toBeGreaterThanOrEqual(80);
    // Including an allied caster sharply lowers the score.
    const mixed = antimagicConeScore(s, beholder, [enemyCaster, allyCaster], content);
    expect(mixed).toBeLessThan(positive);
    // Only allied caster in cone gives 0 (never fires with no enemy value).
    expect(antimagicConeScore(s, beholder, [allyCaster], content)).toBe(0);
    // Already-suppressed enemies don't count twice.
    const suppressed = makeCreature('suppressedWiz', {
      ...enemyCaster,
      id: 'suppressedWiz',
      statuses: [
        {
          id: 'am',
          statusId: 'antimagicSuppressed',
          sourceId: 'beholder',
          appliedSeq: 2,
          duration: 'permanent',
        },
      ],
    });
    expect(antimagicConeScore(makeState([beholder, suppressed]), beholder, [suppressed], content)).toBe(0);
  });
});

describe('Wave 2C action classification & control detection', () => {
  it('classifies VII point hazards and secondary actions as aoeHarmful', () => {
    const ids = [
      'forcecage',
      'delayedBlastFireball',
      'detonateFireball',
      'reverseGravity',
      'conjureCelestial',
      'moveCelestial',
      'whirlwind',
      'moveWhirlwind',
      'antimagicConeSweep',
      'frightfulPresence',
    ];
    const actor = makeCreature('caster');
    const content = makeContent();
    const state = makeState([actor]);
    for (const id of ids) {
      const def = makeSpellAction(id, {
        tags: id.startsWith('move') ? [] : ['harmful'],
        targeting: id === 'detonateFireball' ? { type: 'self' } : { type: 'point', range: { ft: 100 } },
      });
      expect(classifyAction(state, actor, def, content), id).toBe('aoeHarmful');
    }
  });

  it('recognizes Wave 2C spell and boss control statuses', () => {
    const controlIds = [
      'gravitySuspended',
      'whirlwindCaught',
      'indigoRay',
      'violetRay',
      'petrified',
      'deafened',
      'eyeRayParalyzed',
      'eyeRayFrightened',
      'eyeRayRestrained',
      'crimsonFrightened',
    ];
    for (const status of controlIds) {
      const def = makeSpellAction(`apply_${status}`, {
        outcomes: {
          onSaveFail: [{ e: 'applyStatus', status, duration: { minutes: 1 } }],
        },
      });
      expect(hasControlEffect(def), status).toBe(true);
    }
  });
});
