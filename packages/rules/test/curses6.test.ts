/**
 * Unit tests for Wave 2B `curses6` mechanics and integrated needs:
 * - Flesh to Stone 3-success / 3-failure counter + natural expiry petrification
 * - Eyebite panicked end-of-turn out-of-sight dismissal
 * - Otto's Irresistible Dance `resistDance` retry + charmed immunity
 * - Mental Prison break (move/teleport/breach/direct call) dealing 10d10 psychic + charmed immunity
 * - True Seeing truesight bypass of `mirrorImage` AC bonus in `acOf` & `hitChance`
 * - Heroes' Feast +2d10 max/current HP application and revert on removal
 * - Tasha's Bubbling Cauldron finite doses = spellcasting mod (min 1) & exhaustion removal
 * - Scatter deterministic tactical teleportation (`disperse` & `regroup`, walls/hazards/privateSanctum/mentalPrison synergy)
 * - `harmReduction` max HP restore on removal (`blasts-needs` #2)
 * - `temporaryBanish` non-permanence & skip save (`qa5-needs` #1)
 * - `obscured` solid wall block + `except` parameter (`walls-needs` #2/#10, `curses-needs` #3)
 */
import { describe, expect, it } from 'vitest';
import {
  applyStatus,
  type ContentBundle,
  endConcentration,
  executeEffects,
  type GameEvent,
  queries,
  removeStatusInstance,
  startConcentration,
  tickStatuses,
} from '../src';
import {
  attemptResistDance,
  breakMentalPrison,
  checkEyebitePanickedEnd,
  resolveFleshToStoneSave,
  scatterDestination,
} from '../src/combat/curses6';
import { obscured } from '../src/conditions/predicates';
import { acOf } from '../src/queries/ac';
import { flatDistance } from '../src/spatial/footprint';
import { isPermanentBanish } from '../src/statuses/tick';
import { duelContent, duelState, fighter, giveTurn, v } from './fixtures/duel';

const PROV = { source: 'test', license: 'project' as const };

function makeCursesContent(): ContentBundle {
  const c = duelContent();
  c.statuses.charmed = { ...PROV, id: 'charmed', name: 'charmed', description: 'charmed' };
  c.statuses.frightened = { ...PROV, id: 'frightened', name: 'frightened', description: 'frightened' };
  c.statuses.poisoned = { ...PROV, id: 'poisoned', name: 'poisoned', description: 'poisoned' };
  c.statuses.blinded = { ...PROV, id: 'blinded', name: 'blinded', description: 'blinded' };
  c.statuses.deafened = { ...PROV, id: 'deafened', name: 'deafened', description: 'deafened' };
  c.statuses.restrained = {
    ...PROV,
    id: 'restrained',
    name: 'restrained',
    description: 'restrained',
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.petrified = {
    ...PROV,
    id: 'petrified',
    name: 'petrified',
    description: 'petrified',
    implies: ['incapacitated'],
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.mirrorImage = {
    ...PROV,
    id: 'mirrorImage',
    name: 'mirrorImage',
    description: 'mirrorImage',
    modifiers: [{ m: 'ac', add: 3 }],
  };
  c.statuses.trueSeeing = {
    ...PROV,
    id: 'trueSeeing',
    name: 'trueSeeing',
    description: 'trueSeeing',
    groups: ['magical'],
    modifiers: [{ m: 'sense', sense: 'truesight', range: { ft: 120 } }],
    stacking: { policy: 'refresh' },
  };
  c.statuses.fleshToStone = {
    ...PROV,
    id: 'fleshToStone',
    name: 'fleshToStone',
    description: 'fleshToStone',
    groups: ['magical'],
    implies: ['restrained'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } }],
  };
  c.statuses.turnedToStone = {
    ...PROV,
    id: 'turnedToStone',
    name: 'turnedToStone',
    description: 'turnedToStone',
    groups: ['magical'],
    implies: ['petrified'],
  };
  c.statuses.eyebitePanicked = {
    ...PROV,
    id: 'eyebitePanicked',
    name: 'eyebitePanicked',
    description: 'eyebitePanicked',
    groups: ['magical', 'fear'],
    implies: ['frightened'],
  };
  c.statuses.ottoIrresistibleDance = {
    ...PROV,
    id: 'ottoIrresistibleDance',
    name: 'ottoIrresistibleDance',
    description: 'ottoIrresistibleDance',
    groups: ['magical', 'charm'],
    implies: ['charmed'],
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.danceAttempt = {
    ...PROV,
    id: 'danceAttempt',
    name: 'danceAttempt',
    description: 'danceAttempt',
    visibility: { portrait: false, overhead: false, log: false },
  };
  c.statuses.mentalPrison = {
    ...PROV,
    id: 'mentalPrison',
    name: 'mentalPrison',
    description: 'mentalPrison',
    groups: ['magical', 'illusion'],
    implies: ['restrained', 'blinded', 'deafened'],
  };
  c.statuses.prisonBreach = {
    ...PROV,
    id: 'prisonBreach',
    name: 'prisonBreach',
    description: 'prisonBreach',
    visibility: { portrait: false, overhead: false, log: false },
  };
  c.statuses.heroesFeast = {
    ...PROV,
    id: 'heroesFeast',
    name: 'heroesFeast',
    description: 'heroesFeast',
    stacking: { policy: 'ignore' },
    modifiers: [
      { m: 'resistance', level: 'immune', types: ['poison'] },
      { m: 'conditionImmunity', conditions: ['poisoned', 'frightened'] },
      { m: 'rollMode', on: { roll: 'save', ability: 'wis' }, mode: 'advantage' },
    ],
  };
  c.statuses.tashaBubblingCauldron = {
    ...PROV,
    id: 'tashaBubblingCauldron',
    name: 'tashaBubblingCauldron',
    description: 'tashaBubblingCauldron',
    groups: ['magical'],
    stacking: { policy: 'replace' },
  };
  c.statuses.cauldronDose = {
    ...PROV,
    id: 'cauldronDose',
    name: 'cauldronDose',
    description: 'cauldronDose',
    visibility: { portrait: false, overhead: false, log: false },
  };
  c.statuses.harmReduction = {
    ...PROV,
    id: 'harmReduction',
    name: 'harmReduction',
    description: 'harmReduction',
  };
  c.statuses.banished = {
    ...PROV,
    id: 'banished',
    name: 'banished',
    description: 'banished',
    endsOn: [{ saveAt: 'endOfTurn', ability: 'cha', dc: 15 }],
  };
  const baseTpl = c.creatures['duel.fighter'];
  if (!baseTpl) throw new Error('missing duel.fighter');
  c.creatures.petrifiedImmune = {
    ...baseTpl,
    id: 'petrifiedImmune',
    conditionImmunities: ['petrified'],
  };
  c.creatures.charmImmune = {
    ...baseTpl,
    id: 'charmImmune',
    conditionImmunities: ['charmed'],
  };
  c.actions.fleshToStone = {
    ...PROV,
    id: 'fleshToStone',
    name: 'fleshToStone',
    description: 'fleshToStone',
    economy: 'action',
    tags: ['spell', 'harmful'],
    spell: {
      level: 6,
      school: 'transmutation',
      components: ['V', 'S', 'M'],
      duration: { minutes: 1 },
      concentration: true,
    },
    targeting: { type: 'creature', range: { ft: 60 }, count: 1 },
    resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
    outcomes: {},
  };
  c.hazards.wallOfStone = {
    ...PROV,
    id: 'wallOfStone',
    name: 'wallOfStone',
    description: 'wallOfStone',
    layer: 'ground',
    blocksSight: true,
    blocksMovement: true,
    blocksProjectiles: true,
  };
  c.hazards.cloudkill = {
    ...PROV,
    id: 'cloudkill',
    name: 'cloudkill',
    description: 'cloudkill',
    layer: 'cloud',
    blocksSight: true,
    onEnter: [{ e: 'damage', amount: { dice: '5d8' }, type: 'poison' }],
  };
  c.hazards.privateSanctum = {
    ...PROV,
    id: 'privateSanctum',
    name: 'privateSanctum',
    description: 'privateSanctum',
    layer: 'cloud',
  };
  return c;
}

describe('curses6 mechanics', () => {
  it('fleshToStone tracks 3 failures -> turnedToStone and natural expiry -> permanent petrified', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 11 }],
      abilities: { str: 10, dex: 12, con: 14, int: 18, wis: 12, cha: 10 },
    });
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), { faction: 'hostile', controller: 'ai' });
    const state = duelState([wiz, foe], content, 'fts-1');
    const out: GameEvent[] = [];

    startConcentration(state, wiz.id, 'fleshToStone', content, out);
    const id = applyStatus(state, foe.id, 'fleshToStone', { sourceId: wiz.id, concentrationOf: wiz.id }, content, out);
    expect(id).toBeDefined();
    const inst = foe.statuses.find((s) => s.id === id);
    expect(inst).toBeDefined();
    if (!inst) return;

    expect(resolveFleshToStoneSave(state, foe.id, inst, 'failure', content, out)).toBe('pending');
    expect(resolveFleshToStoneSave(state, foe.id, inst, 'success', content, out)).toBe('pending');
    expect(resolveFleshToStoneSave(state, foe.id, inst, 'failure', content, out)).toBe('pending');
    expect(resolveFleshToStoneSave(state, foe.id, inst, 'failure', content, out)).toBe('petrified');

    expect(foe.statuses.some((s) => s.statusId === 'fleshToStone')).toBe(false);
    expect(foe.statuses.some((s) => s.statusId === 'turnedToStone')).toBe(true);
    expect(wiz.concentration?.actionId).toBe('fleshToStone');

    endConcentration(state, wiz.id, content, out, { expiredNaturally: true });
    expect(foe.statuses.some((s) => s.statusId === 'turnedToStone')).toBe(false);
    expect(foe.statuses.some((s) => s.statusId === 'petrified')).toBe(true);
  });

  it('fleshToStone ends after 3 successes and rejects petrified-immune targets', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), { classes: [{ classId: 'wizard', level: 11 }] });
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), { faction: 'hostile', controller: 'ai' });
    const immune = fighter('imm', 'duel.fighter', v(9, 0, 0), {
      templateId: 'petrifiedImmune',
      faction: 'hostile',
      controller: 'ai',
    });
    const state = duelState([wiz, foe, immune], content, 'fts-2');
    const out: GameEvent[] = [];

    expect(applyStatus(state, immune.id, 'fleshToStone', { sourceId: wiz.id }, content, out)).toBeUndefined();

    startConcentration(state, wiz.id, 'fleshToStone', content, out);
    const id = applyStatus(state, foe.id, 'fleshToStone', { sourceId: wiz.id, concentrationOf: wiz.id }, content, out);
    const inst = foe.statuses.find((s) => s.id === id);
    expect(inst).toBeDefined();
    if (!inst) return;

    expect(resolveFleshToStoneSave(state, foe.id, inst, 'success', content, out)).toBe('pending');
    expect(resolveFleshToStoneSave(state, foe.id, inst, 'success', content, out)).toBe('pending');
    expect(resolveFleshToStoneSave(state, foe.id, inst, 'success', content, out)).toBe('ended');
    expect(foe.statuses.some((s) => s.statusId === 'fleshToStone')).toBe(false);
    expect(wiz.concentration).toBeUndefined();
  });

  it('mentalPrison breaks on breach/move with 10d10 psychic damage and respects charmed immunity', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), { classes: [{ classId: 'wizard', level: 11 }] });
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), {
      faction: 'hostile',
      controller: 'ai',
      hp: { current: 120, max: 120, temp: 0 },
    });
    const immune = fighter('imm', 'duel.fighter', v(9, 0, 0), {
      templateId: 'charmImmune',
      faction: 'hostile',
      controller: 'ai',
    });
    const state = duelState([wiz, foe, immune], content, 'mp-1');
    const out: GameEvent[] = [];

    expect(applyStatus(state, immune.id, 'mentalPrison', { sourceId: wiz.id }, content, out)).toBeUndefined();

    applyStatus(state, foe.id, 'mentalPrison', { sourceId: wiz.id }, content, out);
    expect(foe.statuses.some((s) => s.statusId === 'mentalPrison')).toBe(true);

    // Breach via instant status removes prison and deals 10d10 psychic damage.
    applyStatus(state, foe.id, 'prisonBreach', { sourceId: foe.id, duration: 'instant' }, content, out);
    expect(foe.statuses.some((s) => s.statusId === 'mentalPrison')).toBe(false);
    expect(foe.statuses.some((s) => s.statusId === 'prisonBreach')).toBe(false);
    const dmg = 120 - foe.hp.current;
    expect(dmg).toBeGreaterThanOrEqual(10);
    expect(dmg).toBeLessThanOrEqual(100);

    // Re-apply and break via forced push (`move` effect).
    const before = foe.hp.current;
    applyStatus(state, foe.id, 'mentalPrison', { sourceId: wiz.id }, content, out);
    executeEffects(
      state,
      [{ e: 'move', kind: 'push', who: 'target', from: 'self', d: { ft: 10 } }],
      { roles: { self: wiz.id, target: foe.id } },
      content,
      out,
    );
    expect(foe.statuses.some((s) => s.statusId === 'mentalPrison')).toBe(false);
    expect(foe.hp.current).toBeLessThan(before);
    expect(breakMentalPrison(state, foe.id, content, out)).toBe(false);
  });

  it('eyebitePanicked ends at turn end when caster is obscured by a wall', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0));
    const foe = fighter('foe', 'duel.fighter', v(10, 0, 0), { faction: 'hostile', controller: 'ai' });
    const state = duelState([wiz, foe], content, 'eb-1');
    const out: GameEvent[] = [];

    const id = applyStatus(state, foe.id, 'eyebitePanicked', { sourceId: wiz.id }, content, out);
    const inst = foe.statuses.find((s) => s.id === id);
    expect(inst).toBeDefined();
    if (!inst) return;

    expect(checkEyebitePanickedEnd(state, foe.id, inst, content, out)).toBe(false);
    state.hazards.push({
      id: 'w1',
      hazard: 'wallOfStone',
      shape: 'line',
      center: v(5, 0, -5),
      end: v(5, 0, 5),
      radius: 10,
      width: 0.3,
    });
    expect(checkEyebitePanickedEnd(state, foe.id, inst, content, out)).toBe(true);
    expect(foe.statuses.some((s) => s.statusId === 'eyebitePanicked')).toBe(false);
  });

  it('trueSeeing bypasses mirrorImage AC bonus when attacker has truesight', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0));
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), { faction: 'hostile', controller: 'ai' });
    const state = duelState([wiz, foe], content, 'ts-1');
    const out: GameEvent[] = [];

    const baseAc = acOf(state, foe.id, content, wiz.id);
    applyStatus(state, foe.id, 'mirrorImage', { sourceId: foe.id }, content, out);
    expect(acOf(state, foe.id, content, wiz.id)).toBe(baseAc + 3);

    applyStatus(state, wiz.id, 'trueSeeing', { sourceId: wiz.id }, content, out);
    expect(acOf(state, foe.id, content, wiz.id)).toBe(baseAc);
    expect(acOf(state, foe.id, content)).toBe(baseAc + 3);
    expect(queries.ac(state, foe.id, content, wiz.id)).toBe(baseAc);
  });

  it('heroesFeast grants +2d10 max and current HP and reverts max HP on removal', () => {
    const content = makeCursesContent();
    const hero = fighter('hero', 'duel.fighter', v(0, 0, 0), { hp: { current: 40, max: 40, temp: 0 } });
    const state = duelState([hero], content, 'hf-1');
    const out: GameEvent[] = [];

    const id = applyStatus(
      state,
      hero.id,
      'heroesFeast',
      { sourceId: hero.id, duration: { untilRest: 'long' } },
      content,
      out,
    );
    expect(id).toBeDefined();
    const bonus = hero.hp.max - 40;
    expect(bonus).toBeGreaterThanOrEqual(2);
    expect(bonus).toBeLessThanOrEqual(20);
    expect(hero.hp.current).toBe(40 + bonus);

    // Ignore policy prevents stacking duplicate feast bonuses.
    applyStatus(state, hero.id, 'heroesFeast', { sourceId: hero.id, duration: { untilRest: 'long' } }, content, out);
    expect(hero.hp.max).toBe(40 + bonus);

    if (id) removeStatusInstance(state, hero.id, id, content, out);
    expect(hero.hp.max).toBe(40);
    expect(hero.hp.current).toBe(40);
  });

  it('tashaBubblingCauldron tracks finite doses equal to spellcasting mod and removes when empty', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 11 }],
      abilities: { str: 10, dex: 12, con: 14, int: 16, wis: 10, cha: 10 }, // +3 mod
    });
    const state = duelState([wiz], content, 'tbc-1');
    const out: GameEvent[] = [];

    applyStatus(state, wiz.id, 'tashaBubblingCauldron', { sourceId: wiz.id, duration: { minutes: 10 } }, content, out);
    expect(wiz.statuses.find((s) => s.statusId === 'tashaBubblingCauldron')?.params?.doses).toBe(3);

    applyStatus(state, wiz.id, 'cauldronDose', { sourceId: wiz.id, duration: 'instant' }, content, out);
    expect(wiz.statuses.find((s) => s.statusId === 'tashaBubblingCauldron')?.params?.doses).toBe(2);
    applyStatus(state, wiz.id, 'cauldronDose', { sourceId: wiz.id, duration: 'instant' }, content, out);
    expect(wiz.statuses.find((s) => s.statusId === 'tashaBubblingCauldron')?.params?.doses).toBe(1);
    applyStatus(state, wiz.id, 'cauldronDose', { sourceId: wiz.id, duration: 'instant' }, content, out);
    expect(wiz.statuses.some((s) => s.statusId === 'tashaBubblingCauldron')).toBe(false);
  });

  it('ottoIrresistibleDance resistDance retries WIS save via danceAttempt', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 11 }],
      abilities: { str: 10, dex: 10, con: 12, int: 10, wis: 10, cha: 10 }, // DC 10
    });
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), {
      faction: 'hostile',
      controller: 'ai',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 30, cha: 10 }, // guaranteed save
    });
    const state = duelState([wiz, foe], content, 'otto-1');
    const out: GameEvent[] = [];

    applyStatus(state, foe.id, 'ottoIrresistibleDance', { sourceId: wiz.id }, content, out);
    expect(attemptResistDance(state, foe.id, content, out)).toBe(true);
    expect(foe.statuses.some((s) => s.statusId === 'ottoIrresistibleDance')).toBe(false);
  });

  it('scatter tactically disperses enemies far from party and regroups allies around caster avoiding hazards', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 11 }],
    });
    const ally = fighter('ally', 'duel.fighter', v(10, 0, 0), {
      classes: [{ classId: 'wizard', level: 5 }],
      faction: 'party',
    });
    const foe1 = fighter('foe1', 'duel.fighter', v(4, 0, 0), { faction: 'hostile', controller: 'ai' });
    const foe2 = fighter('foe2', 'duel.fighter', v(4, 0, 2), { faction: 'hostile', controller: 'ai' });
    const state = duelState([wiz, ally, foe1, foe2], content, 'scat-1');
    state.hazards.push({
      id: 'h1',
      hazard: 'cloudkill',
      shape: 'circle',
      center: v(0, 0, 4),
      radius: 3,
      ownerId: wiz.id,
    });

    const d1 = scatterDestination(
      state,
      foe1,
      wiz,
      36.576,
      'disperse',
      { roles: { self: wiz.id, target: foe1.id } },
      content,
    );
    expect(d1).toBeDefined();
    if (d1) {
      expect(flatDistance(wiz.pos, d1)).toBeGreaterThan(15);
      expect(flatDistance(wiz.pos, d1)).toBeLessThanOrEqual(36.576 + 1e-6);
      foe1.pos = d1;
    }

    const d2 = scatterDestination(
      state,
      foe2,
      wiz,
      36.576,
      'disperse',
      { roles: { self: wiz.id, target: foe2.id } },
      content,
    );
    expect(d2).toBeDefined();
    if (d2 && d1) {
      expect(flatDistance(d1, d2)).toBeGreaterThan(3);
    }

    const r1 = scatterDestination(
      state,
      ally,
      wiz,
      36.576,
      'regroup',
      { roles: { self: wiz.id, target: ally.id } },
      content,
    );
    expect(r1).toBeDefined();
    if (r1) {
      expect(flatDistance(wiz.pos, r1)).toBeLessThan(8);
      // Avoids landing inside the cloudkill hazard at (0, 4).
      expect(flatDistance(v(0, 0, 4), r1)).toBeGreaterThan(3);
    }
  });

  it('restores max HP on harmReduction removal, ignores temporaryBanish saves, and blocks obscured with wall except', () => {
    const content = makeCursesContent();
    const wiz = fighter('wiz', 'duel.fighter', v(0, 0, 0), { hp: { current: 40, max: 40, temp: 0 } });
    const foe = fighter('foe', 'duel.fighter', v(6, 0, 0), { faction: 'hostile', controller: 'ai' });
    const state = duelState([wiz, foe], content, 'needs-1');
    giveTurn(state, foe.id, content);
    const out: GameEvent[] = [];

    const hr = applyStatus(
      state,
      wiz.id,
      'harmReduction',
      { sourceId: foe.id, params: { reduction: 15 } },
      content,
      out,
    );
    wiz.hp.max -= 15;
    expect(wiz.hp.max).toBe(25);
    if (hr) removeStatusInstance(state, wiz.id, hr, content, out);
    expect(wiz.hp.max).toBe(40);

    const ban = applyStatus(
      state,
      foe.id,
      'banished',
      { sourceId: wiz.id, params: { temporaryBanish: true } },
      content,
      out,
    );
    const banInst = foe.statuses.find((s) => s.id === ban);
    expect(banInst).toBeDefined();
    if (banInst) expect(isPermanentBanish(banInst, foe, content)).toBe(false);
    tickStatuses(state, { phase: 'turnEnd', actor: foe.id }, content, out);
    expect(out.some((e) => e.t === 'roll' && e.roll.kind === 'save')).toBe(false);

    state.hazards.push({
      id: 'w1',
      hazard: 'wallOfStone',
      shape: 'line',
      center: v(3, 0, -5),
      end: v(3, 0, 5),
      radius: 10,
      width: 0.3,
    });
    expect(obscured(state, content, wiz, foe.pos, 6)).toBe(true);
    expect(obscured(state, content, wiz, foe.pos, 6, 'w1')).toBe(false);
  });
});
