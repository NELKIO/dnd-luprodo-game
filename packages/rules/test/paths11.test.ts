import { describe, expect, it } from 'vitest';
import { attackEffect } from '../src/effects/handlers/attack';
import { performAttack } from '../src/pipeline/attack';
import {
  applyStalkersMassFear,
  bestialFuryOwner,
  isFlurryHarmFree,
  pathAction,
  shadowStepAllowed,
  withFlurryAttack,
} from '../src/pipeline/paths11';
import { makeSession } from '../src/pipeline/resolve';
import { openWindowIn } from '../src/pipeline/windows';
import type { ActionDef, ContentBundle, ReactionDef } from '../src/types/content';
import type { GameEvent } from '../src/types/events';
import type { Creature } from '../src/types/state';
import { equip, makeContent, makeCreature, makeState } from './fixtures/basic';

const P = { source: 'test', license: 'project' } as const;

function makePathContent(): ContentBundle {
  const base = makeContent();
  const flurry: ActionDef = {
    ...P,
    id: 'flurryOfBlows',
    name: 'flurryOfBlows',
    description: 'flurryOfBlows',
    icon: 'flurry-of-blows',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    costs: [{ res: 'focus', amount: 1 }],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'attack', with: 'unarmed', target: 'target' },
        { e: 'attack', with: 'unarmed', target: 'target' },
      ],
    },
  };
  const dreadful: ActionDef = {
    ...P,
    id: 'dreadfulStrike',
    name: 'dreadfulStrike',
    description: 'dreadfulStrike',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    costs: [{ res: 'dreadfulStrikes', amount: 1 }],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          to: 'target',
          type: 'weapon',
          amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }] },
        },
        { e: 'damage', to: 'target', type: 'psychic', amount: { dice: '2d6' } },
      ],
    },
  };
  const handOfHarm: ReactionDef = {
    ...P,
    id: 'handOfHarm',
    name: 'handOfHarm',
    window: 'onHit',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
    cost: [{ res: 'focus', amount: 1 }],
    limit: { per: 'turn', count: 1 },
    prompt: 'auto',
    do: [{ e: 'damage', to: 'target', type: 'necrotic', amount: 5 }],
  };
  return {
    ...base,
    actions: { ...base.actions, flurryOfBlows: flurry, dreadfulStrike: dreadful },
    reactions: { ...base.reactions, handOfHarm },
    features: {
      ...base.features,
      superiorHuntersPrey: {
        ...P,
        id: 'superiorHuntersPrey',
        name: 'superiorHuntersPrey',
        description: 'superiorHuntersPrey',
        origin: 'subclass',
      },
      bestialFury: { ...P, id: 'bestialFury', name: 'bestialFury', description: 'bestialFury', origin: 'subclass' },
      flurryOfHealingAndHarm: {
        ...P,
        id: 'flurryOfHealingAndHarm',
        name: 'flurryOfHealingAndHarm',
        description: 'flurryOfHealingAndHarm',
        origin: 'subclass',
      },
      improvedShadowStep: {
        ...P,
        id: 'improvedShadowStep',
        name: 'improvedShadowStep',
        description: 'improvedShadowStep',
        origin: 'subclass',
      },
      stalkersFlurry: {
        ...P,
        id: 'stalkersFlurry',
        name: 'stalkersFlurry',
        description: 'stalkersFlurry',
        origin: 'subclass',
      },
      heightenedFocus: {
        ...P,
        id: 'heightenedFocus',
        name: 'heightenedFocus',
        description: 'heightenedFocus',
        origin: 'class',
      },
      physiciansTouch: {
        ...P,
        id: 'physiciansTouch',
        name: 'physiciansTouch',
        description: 'physiciansTouch',
        origin: 'subclass',
      },
    },
    statuses: {
      ...base.statuses,
      huntersMark: {
        ...P,
        id: 'huntersMark',
        name: 'huntersMark',
        description: 'huntersMark',
        stacking: { policy: 'stackInstances' },
      },
      stalkersFear: {
        ...P,
        id: 'stalkersFear',
        name: 'stalkersFear',
        description: 'stalkersFear',
        groups: ['magical', 'fear'],
        implies: ['frightened'],
      },
      frightened: { ...P, id: 'frightened', name: 'frightened', description: 'frightened', groups: ['condition'] },
    },
    hazards: {
      ...base.hazards,
      darkness: {
        ...P,
        id: 'darkness',
        name: 'darkness',
        description: 'darkness',
        layer: 'cloud',
        blocksSight: true,
        magicalDarkness: true,
      },
    },
    items: {
      ...base.items,
      testBow: {
        ...P,
        id: 'testBow',
        name: 'testBow',
        description: 'testBow',
        kind: 'weapon',
        weapon: {
          kind: 'longbow',
          category: 'martial',
          range: 'ranged',
          damage: '1d8',
          damageType: 'piercing',
          properties: ['ammunition', 'heavy', 'twoHanded'],
          rangeNormal: { ft: 150 },
          rangeLong: { ft: 600 },
          ammo: 'arrow',
          mastery: 'slow',
        },
      },
      testSword: {
        ...P,
        id: 'testSword',
        name: 'testSword',
        description: 'testSword',
        kind: 'weapon',
        weapon: {
          kind: 'longsword',
          category: 'martial',
          range: 'melee',
          damage: '1d8',
          damageType: 'slashing',
          properties: ['versatile'],
          mastery: 'sap',
        },
      },
    },
  };
}

function enemy(id: string, pos: { x: number; y: number; z: number }, overrides: Partial<Creature> = {}): Creature {
  return makeCreature(id, {
    faction: 'hostile',
    controller: 'ai',
    pos,
    hp: { current: 50, max: 50, temp: 0 },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 4, cha: 10 },
    ...overrides,
  });
}

describe('paths11 (Monk & Ranger L11)', () => {
  it('transforms flurryOfBlows for Mercy L11 with heal/attack branches and Heightened Focus count', () => {
    const content = makePathContent();
    const base = content.actions.flurryOfBlows;
    if (!base) throw new Error('missing flurryOfBlows');
    const plain = makeCreature('monk', { classes: [{ classId: 'monk', level: 11 }] });
    expect(pathAction(base, plain)).toBe(base);

    const mercy2 = makeCreature('monk', {
      classes: [{ classId: 'monk', level: 11 }],
      features: ['flurryOfHealingAndHarm'],
    });
    const patched2 = pathAction(base, mercy2);
    expect(patched2.targeting).toEqual({ type: 'creature', range: 'reach', count: 2, distinct: false });
    expect(patched2.outcomes.always?.[0]?.e).toBe('if');

    const mercy3 = makeCreature('monk', {
      classes: [{ classId: 'monk', level: 11 }],
      features: ['flurryOfHealingAndHarm', 'heightenedFocus'],
    });
    const patched3 = pathAction(base, mercy3);
    expect(patched3.targeting).toEqual({ type: 'creature', range: 'reach', count: 3, distinct: false });
  });

  it('makes Hand of Harm free once per turn during flurryOfBlows even at 0 Focus', () => {
    const content = makePathContent();
    const handOfHarm = content.reactions.handOfHarm;
    if (!handOfHarm) throw new Error('missing handOfHarm');
    const monk = makeCreature('monk', {
      classes: [{ classId: 'monk', level: 11 }],
      features: ['flurryOfHealingAndHarm'],
      reactions: ['handOfHarm'],
      resources: { focus: { current: 0, max: 11 } },
    });
    const foe = enemy('foe', { x: 1.5, y: 0, z: 0 });
    const state = makeState([monk, foe], 'mercy-free-harm');
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    expect(isFlurryHarmFree(state, monk, handOfHarm, { actor: 'monk', target: 'foe', action: 'unarmedStrike' })).toBe(
      false,
    );
    openWindowIn(state, session, 'onHit', { actor: 'monk', target: 'foe', action: 'unarmedStrike' }, out);
    expect(out.filter((e) => e.t === 'reactionUsed' && e.reaction === 'handOfHarm')).toHaveLength(0);

    withFlurryAttack(state, 'monk', () => {
      expect(isFlurryHarmFree(state, monk, handOfHarm, { actor: 'monk', target: 'foe', action: 'unarmedStrike' })).toBe(
        true,
      );
      openWindowIn(state, session, 'onHit', { actor: 'monk', target: 'foe', action: 'unarmedStrike' }, out);
      openWindowIn(state, session, 'onHit', { actor: 'monk', target: 'foe', action: 'unarmedStrike' }, out);
    });
    expect(out.filter((e) => e.t === 'reactionUsed' && e.reaction === 'handOfHarm')).toHaveLength(1);
    expect(state.entities.monk?.resources.focus?.current).toBe(0);
    expect(state.entities.foe?.hp.current).toBe(45);
  });

  it('tracks flurry context cleanly through attackEffect without touching rangedSudden', () => {
    const content = makePathContent();
    const monk = makeCreature('monk', {
      classes: [{ classId: 'monk', level: 11 }],
      features: ['flurryOfHealingAndHarm'],
    });
    const foe = enemy('foe', { x: 1.5, y: 0, z: 0 });
    const state = makeState([monk, foe]);
    const out: GameEvent[] = [];
    let seenFree = false;
    attackEffect(
      state,
      { e: 'attack', with: 'unarmed', target: 'target' },
      {
        roles: { self: 'monk', target: 'foe' },
        event: { action: 'flurryOfBlows' },
        hooks: {
          attack: () => {
            const def = content.reactions.handOfHarm;
            if (def)
              seenFree = isFlurryHarmFree(state, monk, def, { actor: 'monk', target: 'foe', action: 'unarmedStrike' });
          },
        },
      },
      content,
      out,
    );
    expect(seenFree).toBe(true);

    let called = false;
    attackEffect(
      state,
      { e: 'attack', with: 'rangedSudden', target: 'chooseWithin', within: { ft: 5 } },
      {
        roles: { self: 'monk', target: 'foe' },
        hooks: {
          attack: () => {
            called = true;
          },
        },
      },
      content,
      out,
    );
    expect(called).toBe(false);
  });

  it('enforces shadow light requirements for standard shadowStep and ignores them for improved variant', () => {
    const content = makePathContent();
    const monk = makeCreature('monk', {
      classes: [{ classId: 'monk', level: 11 }],
      features: ['improvedShadowStep'],
      pos: { x: 0, y: 0, z: 0 },
    });
    const state = makeState([monk]);
    expect(shadowStepAllowed(state, monk, { x: 6, y: 0, z: 0 }, content, undefined)).toBe(false);
    expect(shadowStepAllowed(state, monk, { x: 6, y: 0, z: 0 }, content, undefined, 'improved')).toBe(true);

    const lowMonk = makeCreature('low', { classes: [{ classId: 'monk', level: 6 }], pos: { x: 0, y: 0, z: 0 } });
    expect(shadowStepAllowed(state, lowMonk, { x: 6, y: 0, z: 0 }, content, undefined, 'improved')).toBe(false);

    state.hazards.push({
      id: 'h1',
      hazard: 'darkness',
      center: { x: 0, y: 0, z: 0 },
      radius: 4.5,
      ownerId: 'monk',
    });
    expect(shadowStepAllowed(state, monk, { x: 6, y: 0, z: 0 }, content, undefined)).toBe(false);
    state.hazards.push({
      id: 'h2',
      hazard: 'darkness',
      center: { x: 6, y: 0, z: 0 },
      radius: 4.5,
      ownerId: 'monk',
    });
    expect(shadowStepAllowed(state, monk, { x: 6, y: 0, z: 0 }, content, undefined)).toBe(true);
  });

  it('deals Superior Hunters Prey 1d6 force splash once per turn to another enemy within 30 ft', () => {
    const content = makePathContent();
    const ranger = makeCreature('ranger', {
      classes: [{ classId: 'ranger', level: 11 }],
      features: ['superiorHuntersPrey'],
      abilities: { str: 24, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    });
    const marked = enemy(
      'marked',
      { x: 1.5, y: 0, z: 0 },
      {
        statuses: [{ id: 'hm1', statusId: 'huntersMark', sourceId: 'ranger', appliedSeq: 0, duration: 'permanent' }],
      },
    );
    const near = enemy('near', { x: 9, y: 0, z: 0 });
    const far = enemy('far', { x: 20, y: 0, z: 0 });
    const state = makeState([ranger, marked, near, far], 'hunter-splash');
    equip(state, 'ranger', 'mainHand', 'testSword');
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];
    const req = {
      attacker: 'ranger',
      target: 'marked',
      action: 'meleeAttack',
      kind: 'meleeWeapon' as const,
      weapon: {
        itemId: 'ranger.mainHand.testSword',
        def: content.items.testSword,
        slot: 'mainHand' as const,
        hand: 'main' as const,
      },
      onHit: [{ e: 'damage' as const, to: 'target' as const, type: 'weapon' as const, amount: 8 }],
      mastery: false,
    };
    const r1 = performAttack(state, session, req, out);
    expect(r1?.hit).toBe(true);
    const splashes = out.filter((e) => e.t === 'damage' && e.target === 'near');
    expect(splashes).toHaveLength(1);
    expect(state.entities.near?.hp.current).toBeLessThan(50);
    expect(state.entities.far?.hp.current).toBe(50);

    performAttack(state, session, req, out);
    expect(out.filter((e) => e.t === 'damage' && e.target === 'near')).toHaveLength(1);
  });

  it('grants Bestial Fury owner lookup and 1d6 force once per turn against owners Hunters Mark target', () => {
    const content = makePathContent();
    const ranger = makeCreature('ranger', {
      classes: [{ classId: 'ranger', level: 11 }],
      features: ['bestialFury'],
    });
    const beast = makeCreature('beast', {
      templateId: 'primalBeastLand',
      pos: { x: 0, y: 0, z: 0 },
      abilities: { str: 24, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      summon: { ownerId: 'ranger', sourceAction: 'summonPrimalBeast', ephemeral: true, spellMod: 3, proficiency: 4 },
    });
    const marked = enemy(
      'marked',
      { x: 1.5, y: 0, z: 0 },
      {
        statuses: [{ id: 'hm1', statusId: 'huntersMark', sourceId: 'ranger', appliedSeq: 0, duration: 'permanent' }],
      },
    );
    const state = makeState([ranger, beast, marked], 'beast-fury');
    expect(bestialFuryOwner(state, beast, content)?.id).toBe('ranger');
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];
    const req = {
      attacker: 'beast',
      target: 'marked',
      action: 'beastMaul',
      kind: 'meleeWeapon' as const,
      weapon: { hand: 'main' as const },
      onHit: [{ e: 'damage' as const, to: 'target' as const, type: 'slashing' as const, amount: 5 }],
      mastery: false,
    };
    performAttack(state, session, req, out);
    const dmg1 = out.filter((e) => e.t === 'damage' && e.target === 'marked');
    expect(dmg1.some((e) => e.t === 'damage' && e.type === 'force')).toBe(true);
    const before = out.length;
    performAttack(state, session, req, out);
    const dmg2 = out.slice(before).filter((e) => e.t === 'damage' && e.target === 'marked');
    expect(dmg2.some((e) => e.t === 'damage' && e.type === 'force')).toBe(false);
  });

  it('upgrades Dreadful Strike to 2d8 psychic and resolves Mass Fear and Ranged Sudden Strike', () => {
    const content = makePathContent();
    const base = content.actions.dreadfulStrike;
    if (!base) throw new Error('missing dreadfulStrike');
    const ranger = makeCreature('ranger', {
      classes: [{ classId: 'ranger', level: 11 }],
      features: ['stalkersFlurry'],
      abilities: { str: 10, dex: 24, con: 10, int: 10, wis: 20, cha: 10 },
    });
    const upgraded = pathAction(base, ranger);
    expect(upgraded.outcomes.onHit?.[1]).toMatchObject({ e: 'damage', type: 'psychic', amount: { dice: '2d8' } });

    const primary = enemy('primary', { x: 15, y: 0, z: 0 }, { hp: { current: 5, max: 5, temp: 0 } });
    const adjacent = enemy('adjacent', { x: 16.5, y: 0, z: 0 });
    const bystander = enemy('bystander', { x: 18, y: 0, z: 0 });
    const far = enemy('far', { x: 25, y: 0, z: 0 });
    const state = makeState([ranger, primary, adjacent, bystander, far], 'gloom-flurry');
    equip(state, 'ranger', 'mainHand', 'testBow');
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    // Mass Fear on bystander within 10 ft, not far enemy.
    applyStalkersMassFear(
      state,
      session,
      'ranger',
      'primary',
      {
        attacker: 'ranger',
        target: 'primary',
        action: 'dreadfulStrike',
        kind: 'rangedWeapon',
        weapon: { itemId: 'ranger.mainHand.testBow', def: content.items.testBow, slot: 'mainHand', hand: 'main' },
        onHit: [
          {
            e: 'save',
            who: 'target',
            ability: 'wis',
            dc: 25,
            onFail: [
              {
                e: 'applyStatus',
                to: 'target',
                status: 'stalkersFear',
                duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
              },
            ],
          },
        ],
        mastery: false,
      },
      { roles: { self: 'ranger', attacker: 'ranger', source: 'ranger', target: 'primary', defender: 'primary' } },
      out,
    );
    expect(state.entities.adjacent?.statuses.some((s) => s.statusId === 'stalkersFear')).toBe(true);
    expect(state.entities.bystander?.statuses.some((s) => s.statusId === 'stalkersFear')).toBe(true);
    expect(state.entities.far?.statuses.some((s) => s.statusId === 'stalkersFear')).toBe(false);

    // Ranged Sudden Strike hits adjacent enemy even when primary dies from Dreadful Strike.
    const out2: GameEvent[] = [];
    performAttack(
      state,
      session,
      {
        attacker: 'ranger',
        target: 'primary',
        action: 'dreadfulStrike',
        kind: 'rangedWeapon',
        weapon: { itemId: 'ranger.mainHand.testBow', def: content.items.testBow, slot: 'mainHand', hand: 'main' },
        onHit: [
          { e: 'damage', to: 'target', type: 'weapon', amount: 12 },
          { e: 'attack', with: 'rangedSudden', target: 'chooseWithin', within: { ft: 5 } },
        ],
        mastery: false,
      },
      out2,
    );
    expect(state.entities.primary?.life.state).toBe('dead');
    expect(out2.some((e) => e.t === 'damage' && e.target === 'adjacent')).toBe(true);
  });
});
