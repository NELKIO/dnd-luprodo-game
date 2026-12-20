import { describe, expect, it } from 'vitest';
import {
  applyStatus,
  type ContentBundle,
  type Creature,
  compileMap,
  concentrationCheck,
  createItem,
  endConcentration,
  evaluateCondition,
  featuresOf,
  type GameEvent,
  queries,
  resolveAction,
  resumeAfterReaction,
  validateAction,
} from '../src';
import { attackRequestFor, performAttack } from '../src/pipeline/attack';
import { makeSession } from '../src/pipeline/resolve';
import { arm, duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, slots, v } from './fixtures/duel';
import { brush, FLOOR, makeMapDef, miniMapDef, WALL } from './fixtures/miniMap';
import { act, reasons } from './pipeline/helpers';

// Content depends on rules, not vice versa. Load the real packs at test runtime only.
const packsPath = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(packsPath);
const content: ContentBundle = loadBundle(PUBLIC_PACKS);
Object.assign(content.creatures, duelContent().creatures);

const hitSeed = seedWhere([20], ([r]) => r === 18);
const critSeed = seedWhere([20], ([r]) => r === 20);
const failSeed = seedWhere([20], ([r]) => r === 2);
const passSeed = seedWhere([20], ([r]) => r === 19);

function creature(id: string, templateId: string, pos = v(0, 0, 0), extra: Partial<Creature> = {}): Creature {
  const base = fighter(id, templateId, pos, extra);
  base.features = extra.features ?? featuresOf(base, content);
  return base;
}

function skeleton(id: string, pos = v(0, 0, 1.5), extra: Partial<Creature> = {}): Creature {
  const t = content.creatures.skeleton;
  if (!t) throw new Error('missing skeleton template');
  return {
    id,
    templateId: 'skeleton',
    name: { text: id },
    faction: 'hostile',
    controller: 'ai',
    pos,
    facing: 0,
    size: t.size,
    abilities: { ...t.abilities },
    classes: [],
    hp: { current: 150, max: 150, temp: 0 },
    resources: {},
    statuses: [],
    features: [...(t.features ?? [])],
    actions: [...(t.actions ?? [])],
    reactions: [...(t.reactions ?? [])],
    proficiencies: {
      saves: [...t.proficiencies.saves],
      skills: { ...t.proficiencies.skills },
      weapons: [...t.proficiencies.weapons],
      armor: [...t.proficiencies.armor],
    },
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: t.modelKey,
    ...extra,
  };
}

function damageRollCount(events: GameEvent[]): number {
  return eventsOf(events, 'damage').reduce((sum, ev) => sum + ev.parts.reduce((s, p) => s + p.rolls.length, 0), 0);
}

describe('combat audit regression tests', () => {
  describe('drinkPotion', () => {
    it('succeeds targeting self and adjacent ally, consumes potion, rejects enemy and far ally', () => {
      const hero = creature('hero', 'duel.fighter', v(0, 0, 0), {
        hp: { current: 10, max: 30, temp: 0 },
      });
      const ally = creature('ally', 'duel.rogue', v(0, 0, 1.5), {
        hp: { current: 10, max: 30, temp: 0 },
      });
      const farAlly = creature('farAlly', 'duel.wizard', v(0, 0, 6), {
        hp: { current: 10, max: 30, temp: 0 },
      });
      const foe = creature('foe', 'duel.brute', v(1.5, 0, 0), {
        hp: { current: 10, max: 30, temp: 0 },
      });
      const state = duelState([hero, ally, farAlly, foe], content);
      const pot1 = createItem(state, content, 'potionOfHealing');
      const pot2 = createItem(state, content, 'potionOfHealing');
      hero.inventory.push(pot1, pot2);

      // Enemy and distant ally rejected
      expect(
        validateAction(state, 'hero', 'drinkPotion', { entities: ['foe'] }, { itemId: pot1 }, content).reasons.map(
          (r) => r.code,
        ),
      ).toContain('notSelf');
      expect(
        validateAction(state, 'hero', 'drinkPotion', { entities: ['farAlly'] }, { itemId: pot1 }, content).reasons.map(
          (r) => r.code,
        ),
      ).toContain('tooFar');

      // Self succeeds and consumes pot1
      const selfEvents = act(state, content, {
        actor: 'hero',
        action: 'drinkPotion',
        itemId: pot1,
        targets: { entities: ['hero'] },
      });
      expect(eventsOf(selfEvents, 'healed')).toEqual([
        expect.objectContaining({ target: 'hero', amount: expect.any(Number) }),
      ]);
      expect(hero.hp.current).toBeGreaterThan(10);
      expect(hero.inventory).not.toContain(pot1);
      expect(state.items[pot1]).toBeUndefined();
      expect(state.combat?.turn.bonusUsed).toBe(true);

      // Adjacent ally succeeds and consumes pot2
      giveTurn(state, 'hero', content);
      const allyEvents = act(state, content, {
        actor: 'hero',
        action: 'drinkPotion',
        itemId: pot2,
        targets: { entities: ['ally'] },
      });
      expect(eventsOf(allyEvents, 'healed')).toEqual([
        expect.objectContaining({ target: 'ally', amount: expect.any(Number) }),
      ]);
      expect(ally.hp.current).toBeGreaterThan(10);
      expect(hero.inventory).not.toContain(pot2);
      expect(state.items[pot2]).toBeUndefined();
    });
  });

  describe('help without explicit variant', () => {
    it('defaults to assist on living ally and distract on living enemy', () => {
      const hero = creature('hero', 'duel.fighter', v(0, 0, 0));
      const ally = creature('ally', 'duel.rogue', v(0, 0, 1.5));
      const foe = creature('foe', 'duel.brute', v(1.5, 0, 0));
      const state = duelState([hero, ally, foe], content);

      act(state, content, { actor: 'hero', action: 'help', targets: { entities: ['ally'] } });
      expect(ally.statuses.map((s) => s.statusId)).toContain('assisted');
      expect(ally.statuses.map((s) => s.statusId)).not.toContain('distracted');

      giveTurn(state, 'hero', content);
      act(state, content, { actor: 'hero', action: 'help', targets: { entities: ['foe'] } });
      expect(foe.statuses.map((s) => s.statusId)).toContain('distracted');
      expect(foe.statuses.map((s) => s.statusId)).not.toContain('assisted');
    });

    it('still revives or stabilizes a downed ally and rejects a downed enemy', () => {
      const hero = creature('hero', 'duel.fighter', v(0, 0, 0));
      const ally = creature('ally', 'duel.rogue', v(0, 0, 1.5), {
        hp: { current: 0, max: 30, temp: 0 },
        life: { state: 'downed', deathSaves: { s: 0, f: 1 } },
      });
      const downedFoe = creature('downedFoe', 'duel.brute', v(1.5, 0, 0), {
        hp: { current: 0, max: 30, temp: 0 },
        life: { state: 'downed', deathSaves: { s: 0, f: 0 } },
      });
      const state = duelState([hero, ally, downedFoe], content);

      expect(
        reasons(state, content, { actor: 'hero', action: 'help', targets: { entities: ['downedFoe'] } }),
      ).toContain('invalidTarget');

      // Standard SRD: Medicine DC 10 stabilizes
      reseed(state, passSeed);
      act(state, content, { actor: 'hero', action: 'help', targets: { entities: ['ally'] } });
      expect(ally.life.state).toBe('stable');
      expect(ally.hp.current).toBe(0);

      // House rule helpRevivesDowned swaps help -> helpRevive and raises ally with 1 HP
      ally.life = { state: 'downed', deathSaves: { s: 0, f: 0 } };
      state.houseRules.helpRevivesDowned = true;
      giveTurn(state, 'hero', content);
      act(state, content, { actor: 'hero', action: 'helpRevive', targets: { entities: ['ally'] } });
      expect(ally.life.state).toBe('alive');
      expect(ally.hp.current).toBe(1);

      // helpRevive without variant still defaults to assist/distract on living targets
      giveTurn(state, 'hero', content);
      act(state, content, { actor: 'hero', action: 'helpRevive', targets: { entities: ['ally'] } });
      expect(ally.statuses.map((s) => s.statusId)).toContain('assisted');
      downedFoe.life = { state: 'alive', deathSaves: { s: 0, f: 0 } };
      downedFoe.hp.current = 10;
      giveTurn(state, 'hero', content);
      act(state, content, { actor: 'hero', action: 'helpRevive', targets: { entities: ['downedFoe'] } });
      expect(downedFoe.statuses.map((s) => s.statusId)).toContain('distracted');
    });
  });

  describe('spiritualWeaponAttack concentration lifecycle', () => {
    it('revokes spiritualWeaponAttack when concentration ends manually or fails a check', () => {
      const cleric = creature('cleric', 'duel.wizard', v(0, 0, 0), {
        classes: [{ classId: 'cleric', level: 3 }],
        actions: ['spiritualWeapon'],
        reactions: [],
      });
      slots(cleric, [4, 2]);
      const foe = creature('foe', 'duel.brute', v(0, 0, 6), { hp: { current: 100, max: 100, temp: 0 } });
      const state = duelState([cleric, foe], content, hitSeed);

      act(state, content, {
        actor: 'cleric',
        action: 'spiritualWeapon',
        slotLevel: 2,
        targets: { entities: ['foe'] },
      });
      expect(cleric.concentration?.actionId).toBe('spiritualWeapon');
      expect(cleric.grantedActions).toEqual([
        expect.objectContaining({ action: 'spiritualWeaponAttack', concentrationOf: 'cleric' }),
      ]);

      // Usable on next turn while concentrating
      giveTurn(state, 'cleric', content);
      expect(
        reasons(state, content, {
          actor: 'cleric',
          action: 'spiritualWeaponAttack',
          targets: { entities: ['foe'] },
        }),
      ).toEqual([]);

      // Revoked when concentration ends
      const ended: GameEvent[] = [];
      endConcentration(state, 'cleric', content, ended);
      expect(eventsOf(ended, 'actionRevoked')).toEqual([
        expect.objectContaining({ who: 'cleric', action: 'spiritualWeaponAttack' }),
      ]);
      expect(cleric.grantedActions).toEqual([]);
      expect(
        reasons(state, content, {
          actor: 'cleric',
          action: 'spiritualWeaponAttack',
          targets: { entities: ['foe'] },
        }),
      ).toContain('actionUnavailable');

      // Also revoked when failing a concentration check from damage
      giveTurn(state, 'cleric', content);
      act(state, content, {
        actor: 'cleric',
        action: 'spiritualWeapon',
        slotLevel: 2,
        targets: { entities: ['foe'] },
      });
      expect(cleric.grantedActions).toHaveLength(1);
      reseed(state, failSeed);
      const checkEvents: GameEvent[] = [];
      concentrationCheck(state, 'cleric', 20, content, checkEvents);
      expect(cleric.concentration).toBeUndefined();
      expect(cleric.grantedActions).toEqual([]);
      expect(eventsOf(checkEvents, 'actionRevoked')).toEqual([
        expect.objectContaining({ who: 'cleric', action: 'spiritualWeaponAttack' }),
      ]);
    });
  });

  describe('fogCloud blocks sight', () => {
    it('blocks canSee and line-of-sight targeting inside/through fog unless viewer has blindsight', () => {
      const wizard = creature('wizard', 'duel.wizard', v(0, 0, 0), {
        classes: [{ classId: 'wizard', level: 3 }],
        actions: ['fogCloud', 'fireBolt'],
      });
      slots(wizard, [4, 2]);
      const foe = creature('foe', 'duel.brute', v(0, 0, 15));
      const state = duelState([wizard, foe], content);

      // Cast fogCloud centered between wizard (0,0,0) and foe (0,0,15) with radius 20ft (6m)
      act(state, content, { actor: 'wizard', action: 'fogCloud', slotLevel: 1, targets: { point: v(0, 0, 7.5) } });
      expect(state.hazards).toEqual([expect.objectContaining({ hazard: 'fog', radius: 6 })]);

      // Line through fog: cannot see target
      expect(
        evaluateCondition(
          { p: 'canSee', who: 'self', target: 'target' },
          { state, content, roles: { self: 'wizard', target: 'foe' } },
          'fast',
        ).ok,
      ).toBe(false);
      giveTurn(state, 'wizard', content);
      expect(
        reasons(state, content, { actor: 'wizard', action: 'fireBolt', targets: { entities: ['foe'] } }),
      ).toContain('noLineOfSight');

      // Inside fog: cannot see self/surroundings either
      wizard.pos = v(0, 0, 7.5);
      expect(
        evaluateCondition({ p: 'canSee', who: 'self' }, { state, content, roles: { self: 'wizard' } }, 'fast').ok,
      ).toBe(false);

      // With blindsight covering the distance, canSee returns true
      const blindSightMod = {
        ...content,
        statuses: {
          ...content.statuses,
          testBlindsight: {
            id: 'testBlindsight',
            name: 'test.blindsight',
            description: 'test.blindsight',
            source: 'test',
            license: 'project' as const,
            modifiers: [{ m: 'sense' as const, sense: 'blindsight' as const, range: { ft: 60 } }],
          },
        },
      };
      applyStatus(state, 'wizard', 'testBlindsight', { sourceId: 'wizard' }, blindSightMod, []);
      expect(
        evaluateCondition(
          { p: 'canSee', who: 'self', target: 'target' },
          { state, content: blindSightMod, roles: { self: 'wizard', target: 'foe' } },
          'fast',
        ).ok,
      ).toBe(true);
    });
  });

  describe('mistyStep destination validation', () => {
    it('rejects unwalkable wall, out-of-bounds void, and occupied creature footprints, accepts open floor', () => {
      const map = compileMap(miniMapDef);
      const hero = creature('hero', 'duel.wizard', v(6, 0, 5), {
        classes: [{ classId: 'wizard', level: 3 }],
        actions: ['mistyStep'],
      });
      slots(hero, [4, 2]);
      const bystander = creature('bystander', 'duel.brute', v(6, 0, 7));
      const state = duelState([hero, bystander], content);

      // Wall brush occupies x 3..9, z 10..10.5
      expect(
        reasons(state, content, { actor: 'hero', action: 'mistyStep', targets: { point: v(6, 0, 10.25) } }, map),
      ).toContain('invalidPoint');

      // Void outside map bounds
      hero.pos = v(1, 0, 1);
      expect(
        reasons(state, content, { actor: 'hero', action: 'mistyStep', targets: { point: v(-2, 0, 1) } }, map),
      ).toContain('invalidPoint');

      // Occupied creature footprint
      hero.pos = v(6, 0, 5);
      expect(
        reasons(state, content, { actor: 'hero', action: 'mistyStep', targets: { point: v(6, 0, 7) } }, map),
      ).toContain('invalidPoint');
      expect(
        reasons(state, content, { actor: 'hero', action: 'mistyStep', targets: { point: v(6, 0, 6.2) } }, map),
      ).toContain('invalidPoint');

      // Open walkable unoccupied point succeeds
      act(state, content, { actor: 'hero', action: 'mistyStep', targets: { point: v(4, 0, 8) } }, map);
      expect(hero.pos).toEqual(v(4, 0, 8));
    });
  });

  describe('escapeRestraint', () => {
    it.each([
      { spell: 'web', level: 2 },
      { spell: 'entangle', level: 1 },
    ])('allows escaping restrained status inflicted by $spell using caster spell save DC', ({ spell, level }) => {
      const wizard = creature('wizard', 'duel.wizard', v(0, 0, 0), {
        classes: [{ classId: 'wizard', level: 3 }],
        actions: [spell],
      });
      slots(wizard, [4, 2]);
      const foe = creature('foe', 'duel.brute', v(0, 0, 6));
      const state = duelState([wizard, foe], content, failSeed);

      act(state, content, { actor: 'wizard', action: spell, slotLevel: level, targets: { point: foe.pos } });
      expect(foe.statuses).toEqual([expect.objectContaining({ statusId: 'restrained', sourceId: 'wizard' })]);
      expect(queries.speed(state, 'foe', content)).toBe(0);

      // escapeRestraint is granted by restrained, not manually listed in foe.actions
      giveTurn(state, 'foe', content);
      expect(foe.actions).not.toContain('escapeRestraint');
      expect(reasons(state, content, { actor: 'foe', action: 'escapeRestraint' })).toEqual([]);

      // Failed check keeps restrained
      reseed(state, failSeed);
      const failEvents = act(state, content, { actor: 'foe', action: 'escapeRestraint' });
      expect(eventsOf(failEvents, 'roll')[0]?.roll).toMatchObject({
        kind: 'check',
        ability: 'str',
        skill: 'athletics',
        target: { kind: 'DC', value: queries.spellSaveDc(state, 'wizard', content) },
        outcome: 'failure',
      });
      expect(foe.statuses.map((s) => s.statusId)).toContain('restrained');

      // Successful check removes restrained and restores movement
      giveTurn(state, 'foe', content);
      reseed(state, passSeed);
      const okEvents = act(state, content, { actor: 'foe', action: 'escapeRestraint' });
      expect(eventsOf(okEvents, 'roll')[0]?.roll).toMatchObject({ outcome: 'success' });
      expect(foe.statuses).toEqual([]);
      expect(state.combat?.turn.movementLeft).toBe(9);
    });
  });

  describe('shield negates magicMissile', () => {
    it('auto reaction blocks all magicMissile darts and spends defender slot', () => {
      const mage = creature('mage', 'duel.wizard', v(0, 0, 0), {
        classes: [{ classId: 'wizard', level: 3 }],
        actions: ['magicMissile'],
        reactions: [],
      });
      slots(mage, [4, 2]);
      const defender = creature('defender', 'duel.brute', v(0, 0, 9), {
        classes: [{ classId: 'wizard', level: 3 }],
        reactions: ['shield'],
        reactionPolicy: { shield: 'auto' },
      });
      slots(defender, [2]);
      const state = duelState([mage, defender], content);
      const initialHp = defender.hp.current;

      const events = act(state, content, {
        actor: 'mage',
        action: 'magicMissile',
        slotLevel: 1,
        targets: { entities: ['defender', 'defender', 'defender'] },
      });
      expect(eventsOf(events, 'reactionUsed')).toEqual([
        expect.objectContaining({ who: 'defender', reaction: 'shield' }),
      ]);
      expect(eventsOf(events, 'damage')).toEqual([]);
      expect(defender.hp.current).toBe(initialHp);
      expect(defender.statuses.map((s) => s.statusId)).toContain('shieldSpell');
      expect(defender.resources.spellSlot?.byLevel?.[0]).toBe(1);
    });

    it('pauses on player-controlled shield prompt and negates only when accepted', () => {
      const mage = creature('mage', 'duel.brute', v(0, 0, 0), {
        classes: [{ classId: 'wizard', level: 3 }],
        actions: ['magicMissile'],
        reactions: [],
      });
      slots(mage, [4]);
      const hero = creature('hero', 'duel.wizard', v(0, 0, 9), {
        reactions: ['shield'],
      });
      slots(hero, [2]);
      const state = duelState([mage, hero], content);
      const initialHp = hero.hp.current;

      const first: GameEvent[] = [];
      resolveAction(
        state,
        {
          t: 'useAction',
          actor: 'mage',
          action: 'magicMissile',
          slotLevel: 1,
          targets: { entities: ['hero', 'hero', 'hero'] },
        },
        content,
        undefined,
        first,
      );
      expect(state.pendingReaction?.reaction).toBe('shield');

      const resumed: GameEvent[] = [];
      expect(
        resumeAfterReaction(
          state,
          { t: 'reaction', promptId: state.pendingReaction?.id ?? '', accept: true },
          content,
          undefined,
          resumed,
        ),
      ).toBe('continue');
      expect(eventsOf(resumed, 'damage')).toEqual([]);
      const heroAfter = state.entities.hero;
      expect(heroAfter?.hp.current).toBe(initialHp);
      expect(heroAfter?.statuses.map((s) => s.statusId)).toContain('shieldSpell');

      // Declining the prompt lets all three magicMissile darts deal damage
      const declinedState = duelState(
        [
          creature('mage', 'duel.brute', v(0, 0, 0), {
            classes: [{ classId: 'wizard', level: 3 }],
            actions: ['magicMissile'],
            reactions: [],
          }),
          creature('hero', 'duel.wizard', v(0, 0, 9), { reactions: ['shield'] }),
        ],
        content,
      );
      if (declinedState.entities.mage) slots(declinedState.entities.mage, [4]);
      if (declinedState.entities.hero) slots(declinedState.entities.hero, [2]);
      resolveAction(
        declinedState,
        {
          t: 'useAction',
          actor: 'mage',
          action: 'magicMissile',
          slotLevel: 1,
          targets: { entities: ['hero', 'hero', 'hero'] },
        },
        content,
        undefined,
        [],
      );
      expect(declinedState.pendingReaction?.reaction).toBe('shield');
      const declinedEvents: GameEvent[] = [];
      expect(
        resumeAfterReaction(
          declinedState,
          { t: 'reaction', promptId: declinedState.pendingReaction?.id ?? '', accept: false },
          content,
          undefined,
          declinedEvents,
        ),
      ).toBe('continue');
      expect(eventsOf(declinedEvents, 'damage')).toHaveLength(3);
      expect(declinedState.entities.hero?.hp.current).toBeLessThan(initialHp);
    });
  });

  describe('divineSmite scaling and crits', () => {
    it.each([
      { slotLevel: 1, crit: false, undead: true, expectedDice: 3 },
      { slotLevel: 2, crit: false, undead: true, expectedDice: 4 },
      { slotLevel: 3, crit: false, undead: true, expectedDice: 5 },
      { slotLevel: 2, crit: false, undead: false, expectedDice: 3 },
      { slotLevel: 1, crit: true, undead: true, expectedDice: 6 },
      { slotLevel: 2, crit: true, undead: true, expectedDice: 8 },
    ])(
      'slotLevel $slotLevel, crit=$crit, undead=$undead rolls exactly $expectedDice d8 radiant',
      ({ slotLevel, crit, undead, expectedDice }) => {
        const paladin = creature('paladin', 'duel.fighter', v(0, 0, 0), {
          classes: [{ classId: 'paladin', level: 9 }],
          reactions: [],
        });
        slots(paladin, [4, 3, 2]);
        const target = undead
          ? skeleton('target', v(0, 0, 1.5))
          : creature('target', 'duel.brute', v(0, 0, 1.5), { hp: { current: 150, max: 150, temp: 0 } });
        const state = duelState([paladin, target], content, crit ? critSeed : hitSeed);
        arm(state, 'paladin', 'mainHand', 'longsword');

        act(state, content, { actor: 'paladin', action: 'meleeAttack', targets: { entities: ['target'] } });
        const smiteEvents = act(state, content, {
          actor: 'paladin',
          action: 'divineSmite',
          slotLevel,
          targets: { entities: ['target'] },
        });
        expect(eventsOf(smiteEvents, 'damage').every((e) => e.type === 'radiant')).toBe(true);
        expect(damageRollCount(smiteEvents)).toBe(expectedDice);
      },
    );
  });

  describe('sacredFlame ignores cover on DEX saves', () => {
    it('omits creature and low-wall half-cover bonus while burningHands receives +2', () => {
      const caster = creature('caster', 'duel.wizard', v(2, 0, 0), {
        classes: [{ classId: 'cleric', level: 3 }],
        actions: ['sacredFlame', 'burningHands'],
      });
      slots(caster, [4]);
      const blocker = creature('blocker', 'duel.rogue', v(2, 0, 1.5));
      const target = creature('target', 'duel.brute', v(2, 0, 3));
      const state = duelState([caster, blocker, target], content, failSeed);

      const flameEvents = act(state, content, {
        actor: 'caster',
        action: 'sacredFlame',
        targets: { entities: ['target'] },
      });
      const flameMods = eventsOf(flameEvents, 'roll')[0]?.roll.mods ?? [];
      expect(flameMods.find((m) => m.label === 'rules.roll.cover')).toBeUndefined();

      // Compare against burningHands along the exact same line (origin = caster.pos)
      giveTurn(state, 'caster', content);
      const handsEvents = act(state, content, {
        actor: 'caster',
        action: 'burningHands',
        slotLevel: 1,
        targets: { direction: v(0, 0, 1) },
      });
      const handsTargetRoll = eventsOf(handsEvents, 'roll').find((e) => e.roll.who === 'target')?.roll;
      expect(handsTargetRoll?.mods).toContainEqual({ label: 'rules.roll.cover', value: 2 });

      // Also verify low map wall (half cover) is ignored by sacredFlame
      const lowWallMap = compileMap(
        makeMapDef({
          brushes: [FLOOR, brush('lowWall', 'wall', v(1, 0, 2.5), v(3, 1.0, 3.0)), WALL],
        }),
      );
      const stateWall = duelState(
        [
          creature('caster', 'duel.wizard', v(2, 0, 1), {
            classes: [{ classId: 'cleric', level: 3 }],
            actions: ['sacredFlame'],
          }),
          creature('target', 'duel.brute', v(2, 0, 5)),
        ],
        content,
        failSeed,
      );
      const wallEvents = act(
        stateWall,
        content,
        { actor: 'caster', action: 'sacredFlame', targets: { entities: ['target'] } },
        lowWallMap,
      );
      expect(
        (eventsOf(wallEvents, 'roll')[0]?.roll.mods ?? []).find((m) => m.label === 'rules.roll.cover'),
      ).toBeUndefined();
    });
  });

  describe('charmed prevents attacking the charmer', () => {
    it('blocks harmful actions and direct performAttack against the charmer, but allows attacking others', () => {
      const hero = creature('hero', 'duel.fighter', v(0, 0, 0), {
        actions: ['meleeAttack', 'rangedAttack', 'fireBolt', 'sacredFlame'],
      });
      const charmer = creature('charmer', 'duel.brute', v(0, 0, 1.5));
      const other = creature('other', 'duel.brute', v(1.5, 0, 0));
      const state = duelState([hero, charmer, other], content, hitSeed);
      arm(state, 'hero', 'mainHand', 'longsword');
      arm(state, 'hero', 'ranged', 'longbow');
      applyStatus(state, 'hero', 'charmed', { sourceId: 'charmer' }, content, []);

      for (const action of ['meleeAttack', 'rangedAttack', 'fireBolt', 'sacredFlame']) {
        expect(reasons(state, content, { actor: 'hero', action, targets: { entities: ['charmer'] } })).toContain(
          'invalidTarget',
        );
      }

      // Even bypassing validateAction, performAttack refuses to attack the charmer
      const req = attackRequestFor(state, hero, 'main', 'charmer', content);
      if (!req) throw new Error('expected attack request');
      const directOut: GameEvent[] = [];
      expect(performAttack(state, makeSession(content, undefined, []), req, directOut)).toBeUndefined();
      expect(directOut).toEqual([]);

      // Attacking someone else still works
      const otherEvents = act(state, content, {
        actor: 'hero',
        action: 'meleeAttack',
        targets: { entities: ['other'] },
      });
      expect(eventsOf(otherEvents, 'damage')).toHaveLength(1);
    });
  });
});
