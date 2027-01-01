import { describe, expect, it } from 'vitest';
import {
  type ActionDef,
  applyCommand,
  applyDamage,
  applyStatus,
  attacksPerAction,
  availableSpellLevels,
  type Command,
  type ContentBundle,
  checkFeatPrerequisite,
  collectActiveAuras,
  collectModifiers,
  d20Test,
  featSpellcasting,
  type GameEvent,
  type GameState,
  isGameState,
  isTimeStoppedForOther,
  queries,
  rest,
  rollDeathSave,
  signatureSpellOptions,
  sneakAttackDiceCount,
  spellSlotCost,
  startCombat,
  turnEndRules,
  validateAction,
  XP_FOR_LEVEL,
} from '../src';
import { obscured } from '../src/conditions/predicates';
import { pointInShadow } from '../src/pipeline/paths11';
import { speedOf } from '../src/queries/speed';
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

const path = '../../content/src/index.ts';
const { loadBundle, STAGE0_PACKS } = await import(path);
const base: ContentBundle = loadBundle(STAGE0_PACKS);
const map = duelMap();
const actor = 'hero';
const targets = { entities: ['foe'] };
function need<T>(x: T | undefined): T {
  if (x === undefined) throw Error('missing fixture');
  return x;
}
function exploration(s: GameState) {
  delete s.combat;
  s.mode = 'exploration';
  s.xp = 355000;
  return s;
}
function fixture(classId = 'wizard', level = 18, subclassId?: string) {
  const content: ContentBundle = {
    ...base,
    classes: { ...base.classes },
    lists: { ...base.lists },
    features: { ...base.features },
    actions: { ...base.actions },
    creatures: { ...base.creatures, ...duelContent().creatures },
  };
  const hero = fighter(actor, 'duel.wizard', v(0, 0, 0), {
    classes: [{ classId, level, subclassId }],
    features: [],
    reactions: [],
    hp: { max: 200, current: 200, temp: 0 },
  });
  const foe = fighter('foe', 'duel.brute', v(1, 0, 0), { reactions: [], hp: { max: 500, current: 500, temp: 0 } });
  const state = duelState([hero, foe], content);
  function action(id: string, patch: Partial<ActionDef> = {}) {
    const def: ActionDef = {
      ...need(content.actions.dash),
      id,
      requires: undefined,
      limits: undefined,
      costs: [],
      tags: [],
      targeting: { type: 'self' },
      resolution: { kind: 'auto' },
      outcomes: {},
      ...patch,
    };
    content.actions[id] = def;
    hero.actions.push(id);
    return def;
  }
  function spell(id: string, level: number, patch: Partial<ActionDef> = {}) {
    return action(id, {
      spell: { level, school: 'evocation', components: ['V'], duration: 'instant' },
      tags: ['spell'],
      costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
      ...patch,
    });
  }
  const step = (s: GameState, cmd: Command) => {
    const r = applyCommand(s, cmd, content, map);
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    return r.state;
  };
  const cast = (id: string) => act(state, content, { actor, action: id });
  return { hero, foe, state, content, step, spell, action, cast };
}
const up = { t: 'levelUp', actor } as const;
const at = (s: GameState) => need(s.entities.hero);

describe('Wave 4B • endgame progression', () => {
  it.each([
    ['cleric', undefined, [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]],
    ['paladin', undefined, [4, 3, 3, 3, 2], [4, 3, 3, 3, 2]],
    ['fighter', 'eldritchKnight', [4, 3, 3, 1], [4, 3, 3, 1]],
    ['rogue', 'arcaneTrickster', [4, 3, 3, 1], [4, 3, 3, 1]],
    ['warlock', undefined, [0, 0, 0, 0, 4], [0, 0, 0, 0, 4]],
  ] as const)('advances %s/%s through the two final slot rows', (id, sub, nineteen, twenty) => {
    const { state, step, content } = fixture(id, 18, sub);
    exploration(state);
    expect(XP_FOR_LEVEL.slice(19)).toEqual([305000, 355000]);
    state.xp = 304999;
    expect(applyCommand(state, up, content, map).ok).toBe(false);
    state.xp++;
    const a = step(state, up);
    expect(at(a).resources.spellSlot?.byLevelMax).toEqual(nineteen);
    a.xp = 355000;
    const b = step(a, up);
    expect(at(b).resources.spellSlot?.byLevelMax).toEqual(twenty);
    if (id === 'fighter') expect(attacksPerAction(b, actor, content)).toBe(4);
    if (id === 'rogue') expect(sneakAttackDiceCount(at(b), content)).toBe(10);
    expect(applyCommand(b, up, content, map).ok).toBe(false);
  });
  it.each([
    ['warlock', undefined, false],
    ['fighter', 'eldritchKnight', true],
    ['rogue', 'arcaneTrickster', true],
    ['wizard', undefined, true],
    ['paladin', undefined, true],
  ] as const)('checks Spell Recall at level 19 for %s/%s', (id, sub, eligible) => {
    const { state, content } = fixture(id, 18, sub);
    const choice = { featId: 'boonOfSpellRecall', featAbility: 'int' } as const;
    const result = applyCommand(exploration(state), { ...up, choice }, content, map);
    expect(result.ok).toBe(eligible);
    if (result.ok) expect(at(result.state).epicBoonIds).toEqual([choice.featId]);
  });
  it('keeps Pact Magic eligible for general caster feats and counts a separate Spellcasting source', () => {
    const { hero, content } = fixture('warlock', 19);
    const qualifies = (id: string) =>
      checkFeatPrerequisite(id, { ...featSpellcasting(content, hero.classes), armor: [] });
    expect(qualifies('warCaster')).toBe(true);
    expect(qualifies('boonOfSpellRecall')).toBe(false);
    hero.classes.push({ classId: 'cleric', level: 1 });
    expect(qualifies('boonOfSpellRecall')).toBe(true);
  });
  it.each([
    [16, 1, 17],
    [16, 2, 33],
    [8, 1, 10],
  ])('adds nonnegative Fortitude once per Hit Die (CON %i, dice %i)', (con, dice, expected) => {
    const { hero, state, content } = fixture('paladin', 20, 'oathOfDevotion');
    hero.features.push('boonOfFortitude');
    hero.abilities.con = con;
    hero.hp.current = 1;
    need(hero.classes[0]).hitDiceSpent = 20 - dice;
    state.rng.bias = 'max';
    rest({ s: exploration(state), content, map, out: [] }, 'short');
    expect(hero.classes[0]?.hitDiceSpent).toBe(20);
    expect(hero.hp.current).toBe(expected);
  });
  it('does not add Fortitude to fixed healing', () => {
    const { hero, action, cast } = fixture('paladin', 20);
    hero.features.push('boonOfFortitude');
    hero.abilities.con = 16;
    hero.hp.current = 1;
    action('fixedHealing', { outcomes: { always: [{ e: 'heal', amount: 10 }] } });
    cast('fixedHealing');
    expect(hero.hp.current).toBe(11);
  });
  it('caps the epic increase at 30, adds Fortitude once, and keeps normal ASI capped at 20', () => {
    const { hero, state, content, step } = fixture('fighter');
    exploration(state);
    hero.abilities.str = 29;
    content.features.boonOfFortitude = {
      ...need(content.features.asi),
      category: 'epicBoon',
      id: 'boonOfFortitude',
      minLevel: 19,
    };
    expect(applyCommand(state, { ...up, choice: { featId: 'asi', asiBonuses: { str: 2 } } }, content, map).ok).toBe(
      false,
    );
    const next = step(state, { ...up, choice: { featId: 'boonOfFortitude', featAbility: 'str' } });
    expect(at(next).abilities.str).toBe(30);
    expect(at(next).epicBoonIds).toEqual(['boonOfFortitude']);
    expect(at(next).hp.max - hero.hp.max).toBe(47);
    expect(isGameState(next)).toBe(true);
  });
  it('validates a pair of different energy types and applies both resistances', () => {
    const { state, content, step } = fixture('fighter');
    exploration(state);
    const featId = 'boonOfEnergyResistance';
    content.features[featId] = { ...need(content.features.asi), id: featId, category: 'epicBoon' };
    expect(
      applyCommand(state, { ...up, choice: { featId, energyResistances: ['fire', 'fire'] } }, content, map).ok,
    ).toBe(false);
    const s = step(state, { ...up, choice: { featId, energyResistances: ['fire', 'cold'] } });
    for (const type of ['fire', 'cold', 'force'] as const)
      expect(applyDamage(s, actor, { amount: 10, type, crit: false, parts: [] }, content, [])).toBe(
        type === 'force' ? 10 : 5,
      );
  });
  it('uses the single Monk movement progression and source-specific +4 caps', () => {
    const { hero, state, content } = fixture('monk', 17);
    hero.abilities.dex = 22;
    hero.abilities.wis = 18;
    expect(speedOf(state, actor, content)).toBe(16.5);
    need(hero.classes[0]).level = 20;
    expect(speedOf(state, actor, content)).toBe(18);
    expect(queries.abilityScore(state, actor, content, 'dex')).toBe(25);
    expect(queries.abilityScore(state, actor, content, 'wis')).toBe(22);
    arm(state, actor, 'body', 'chainMail');
    expect(speedOf(state, actor, content)).toBeLessThanOrEqual(9);
  });
  it('retroactively increases HP for Primal Champion and floors STR totals, not the die', () => {
    const { hero, state, content, step } = fixture('barbarian', 19);
    hero.abilities.str = 21;
    hero.abilities.con = 20;
    const s = step(exploration(state), up);
    expect(at(s).hp.max - hero.hp.max).toBe(52);
    expect(queries.abilityScore(s, actor, content, 'str')).toBe(25);
    s.rng.bias = 'min';
    for (const kind of ['check', 'save'] as const) {
      const roll = d20Test(s, { kind, who: actor, ability: 'str', target: { kind: 'DC', value: 25 } }, content);
      expect(roll).toMatchObject({ kept: 1, total: 25, outcome: 'success' });
    }
  });
  it('selects two distinct book spells, independently consumes free uses, and refreshes on short rest', () => {
    const { hero, state, content, spell, step } = fixture('wizard', 19);
    exploration(state);
    const a = spell('sigA', 3);
    const b = spell('sigB', 3);
    hero.spellbook = [a.id, b.id];
    hero.preparedSpells = [];
    hero.actions = [];
    expect(applyCommand(state, { ...up, choice: { signatureSpells: [a.id, a.id] } }, content, map).ok).toBe(false);
    const s = step(state, { ...up, choice: { signatureSpells: [a.id, b.id] } });
    const c = at(s);
    slots(c, [0, 0, 0, 1]);
    expect(spellSlotCost(c, a, 4)).toBe(1);
    expect(availableSpellLevels(c, a)).toEqual([3, 4]);
    const cast = (action: string) => act(s, content, { actor, action, slotLevel: 3 });
    cast(a.id);
    expect(spellSlotCost(c, a)).toBe(1);
    expect(spellSlotCost(c, b)).toBe(0);
    cast(b.id);
    expect(c.resources.spellSlot?.current).toBe(1);
    expect(availableSpellLevels(c, a)).toEqual([4]);
    const rested = step(s, { t: 'rest', kind: 'short' });
    expect(spellSlotCost(at(rested), a)).toBe(0);
    expect(spellSlotCost(at(rested), b)).toBe(0);
  });
  it('can sign the two spells added on the final level, including a reaction', () => {
    const { hero, state, step } = fixture('wizard', 19);
    exploration(state);
    hero.spellbook = [];
    hero.preparedSpells = [];
    const spells = ['fireball', 'counterspell'];
    const s = step(state, { ...up, choice: { spells, signatureSpells: spells } });
    expect(at(s).spellbook).toEqual(spells);
    expect(at(s).signatureSpells).toEqual(spells);
    expect(isGameState(s)).toBe(true);
    at(s).spellbook = ['fireball'];
    expect(isGameState(s)).toBe(false);
  });
  it('allows one same-circle action swap on a long rest and casts Mastery without slots', () => {
    const { hero, state, content, spell, step } = fixture();
    const a = spell('old', 1);
    const b = spell('new', 1);
    spell('two', 2);
    hero.spellMastery = { 1: a.id, 2: 'two' };
    hero.spellbook = [a.id, b.id, 'two'];
    slots(hero, [0, 0]);
    exploration(state);
    const swap = { actor, circle: 1, spell: b.id } as const;
    expect(applyCommand(state, { t: 'rest', kind: 'short', replaceSpellMastery: swap }, content, map).ok).toBe(false);
    expect(
      applyCommand(state, { t: 'rest', kind: 'long', replaceSpellMastery: { ...swap, spell: 'two' } }, content, map).ok,
    ).toBe(false);
    const s = step(state, { t: 'rest', kind: 'long', replaceSpellMastery: swap });
    expect(at(s).spellMastery).toEqual({ 1: b.id, 2: 'two' });
    expect(availableSpellLevels(at(s), b)).toEqual([1]);
    act(s, content, { actor, action: b.id });
    expect(at(s).resources.spellSlot?.current).toBe(0);
  });
  it('swaps an existing Mystic Arcanum without refreshing a spent use', () => {
    const { hero, state, content, step, spell } = fixture('warlock');
    exploration(state);
    spell('old', 6);
    spell('new', 6);
    content.lists.warlockSpells = { ...need(content.lists.warlockSpells), items: ['old', 'new'] };
    hero.mysticArcanum = { 6: 'old' };
    hero.resources.mysticArcanum6 = { current: 0, max: 1 };
    const s = step(state, { ...up, choice: { replaceMysticArcanum: { circle: 6, spell: 'new' } } });
    expect(at(s).mysticArcanum).toEqual({ 6: 'new' });
    expect(at(s).actions).not.toContain('old');
    expect(at(s).resources.mysticArcanum6?.current).toBe(0);
  });
});

describe('Wave 4B • Stage 2 feature contracts', () => {
  it('allows a reaction-only Signature Spell without a slot and offers paid upcasts independently', () => {
    const { hero, foe, state, content, step, spell } = fixture('wizard', 20);
    const probe = spell('probe', 1);
    foe.actions.push(probe.id);
    slots(foe, [1]);
    slots(hero, [0, 0, 0, 1]);
    hero.spellbook = ['counterspell', 'fireball'];
    hero.signatureSpells = [...hero.spellbook];
    expect(signatureSpellOptions(content, hero.spellbook)).toContain('counterspell');
    giveTurn(state, foe.id, content);
    const s = step(state, { t: 'useAction', actor: foe.id, action: 'probe', targets: {} });
    const p = need(s.pendingReaction);
    expect(p.options).toEqual(['3', '4']);
    const react = (option: string) => step(s, { t: 'reaction', promptId: p.id, accept: true, option });
    const free = react('3');
    expect(at(free).resources.spellSlot?.current).toBe(1);
    expect(at(free).usage?.['shortRest|signature:counterspell']).toBe(1);
    const paid = react('4');
    expect(at(paid).resources.spellSlot?.current).toBe(0);
    expect(at(paid).usage?.['shortRest|signature:counterspell']).toBeUndefined();
  });
  it('applies the same Beast Spells material restrictions to actions and reactions', () => {
    const { hero, foe, state, content, step, spell } = fixture('druid', 18);
    const probe = spell('probe', 1);
    foe.actions.push(probe.id);
    hero.reactions.push('counterspell');
    const counter = spell('counterspell', 3);
    slots(foe, [1]);
    slots(hero, [0, 0, 1]);
    applyStatus(state, actor, 'wildShape', { sourceId: actor }, content, []);
    for (const [materialCostGp, materialConsumed] of [
      [100, false],
      [0, true],
      [0, false],
    ] as const) {
      Object.assign(need(counter.spell), { components: ['M'], materialCostGp, materialConsumed });
      const blocked = materialConsumed || materialCostGp > 0;
      expect(reasons(state, content, { actor, action: counter.id }).includes('spellcastingBlocked')).toBe(blocked);
      const s = structuredClone(state);
      giveTurn(s, foe.id, content);
      const result = step(s, { t: 'useAction', actor: foe.id, action: probe.id, targets: {} });
      expect(result.pendingReaction?.reaction).toBe(blocked ? undefined : 'counterspell');
    }
  });
  it('replays Stroke of Luck once as a natural 20, without consuming a Reaction', () => {
    const { hero, state, content, step } = fixture('rogue', 20);
    hero.actions.push('meleeAttack');
    arm(state, actor, 'mainHand', 'rapier');
    reseed(
      state,
      seedWhere([20], ([n]) => n === 1),
    );
    const s = step(state, { t: 'useAction', actor, action: 'meleeAttack', targets });
    const p = need(s.pendingReaction);
    expect(p.reaction).toBe('strokeOfLuck');
    const respond = () => applyCommand(s, { t: 'reaction', promptId: p.id, accept: true }, content, map);
    const r = respond();
    expect(r).toEqual(respond());
    if (!r.ok) throw Error('replay rejected');
    expect(eventsOf(r.events, 'roll').some((x) => x.roll.kept === 20 && x.roll.outcome === 'critSuccess')).toBe(true);
    expect(at(r.state).usage?.['shortRest|strokeOfLuck']).toBe(1);
    expect(r.state.combat?.turn.reactionUsed[actor]).not.toBe(true);
  });
  it('supports feature policies, Fate before Combat Prowess and a single automatic hit', () => {
    const { hero, state, content, step } = fixture('fighter', 20);
    hero.actions.push('meleeAttack');
    hero.features.push('boonOfCombatProwess', 'boonOfFate');
    arm(state, actor, 'mainHand', 'rapier');
    let s = state;
    for (const reaction of hero.features)
      s = step(s, { t: 'setReactionPolicy', actor, reaction: String(reaction), policy: 'auto' });
    s.rng.bias = 'min';
    const attack = () => act(s, content, { actor, action: 'meleeAttack', targets });
    const ev = attack();
    expect(eventsOf(ev, 'reactionUsed').map((e) => e.reaction)).toEqual(['boonOfFate', 'boonOfCombatProwess']);
    expect(eventsOf(ev, 'damage')).toHaveLength(1);
    expect(eventsOf(attack(), 'damage')).toHaveLength(0);
  });
  it('uses the boon-selected score for Overwhelming Strike and bypasses only physical resistance', () => {
    const { hero, foe, state, content } = fixture('fighter', 20);
    hero.features.push('boonOfIrresistibleOffense');
    hero.abilities.dex = 22;
    hero.irresistibleAbility = 'dex';
    hero.actions.push('meleeAttack');
    arm(state, actor, 'mainHand', 'longsword');
    state.rng.bias = 'max';
    content.features.armorTest = {
      ...need(content.features.asi),
      id: 'armorTest',
      modifiers: [{ m: 'resistance', level: 'resist', types: 'all' }],
    };
    foe.features.push('armorTest');
    const ev = act(state, content, { actor, action: 'meleeAttack', targets });
    const hit = need(eventsOf(ev, 'damage')[0]);
    expect(hit.parts.some((p) => p.bonus === 22)).toBe(true);
    expect(hit.resisted).toBeUndefined();
    expect(
      applyDamage(state, foe.id, { source: actor, amount: 10, type: 'cold', crit: false, parts: [] }, content, []),
    ).toBe(5);
  });
  it('only enables Blink Steps after Attack or Magic, not Dash, and consumes the window', () => {
    const { hero, state, content, action, spell, cast } = fixture('wizard', 20);
    hero.features.push('boonOfDimensionalTravel');
    action('blinkSteps', { apex: 'dimensionalTravel' });
    spell('probe', 0, { costs: [] });
    hero.actions.push('dash');
    const blink = { actor, action: 'blinkSteps', targets: { point: v(0, 0, 3) } };
    cast('dash');
    expect(reasons(state, content, blink)).toContain('actionUnavailable');
    giveTurn(state, actor, content);
    cast('probe');
    act(state, content, blink);
    expect(hero.pos.z).toBe(3);
    expect(reasons(state, content, blink)).toContain('actionUnavailable');
  });
  it('gives Speed and Truesight and a bonus action Disengage', () => {
    const { hero, state, content, action, cast } = fixture();
    hero.features.push('boonOfSpeed', 'boonOfTruesight');
    action('swift', { apex: 'speedDisengage' });
    expect(speedOf(state, actor, content)).toBe(18);
    expect(
      collectModifiers(state, actor, content).some((a) => a.mod.m === 'sense' && a.mod.sense === 'truesight'),
    ).toBe(true);
    cast('swift');
    expect(state.combat?.turn.bonusUsed).toBe(true);
    expect(hero.statuses.some((x) => x.statusId === 'disengaged')).toBe(true);
  });
  it('keeps Fog Cloud opaque without creating shadow, and checks projected sunlight at the queried point', () => {
    const { hero, foe, state, content } = fixture();
    const shadow = (point = hero.pos) => pointInShadow(state, hero, point, content);
    const fog = need(content.actions.fogCloud?.outcomes.once?.find((e) => e.e === 'hazard'));
    if (fog.op !== 'create') throw Error('Expected Fog Cloud to create a hazard');
    state.hazards.push({ id: 'mist', hazard: fog.hazard, center: hero.pos, radius: 6 });
    expect(obscured(state, content, hero, foe.pos, 1)).toBe(true);
    expect(shadow()).toBe(false);
    for (const tag of ['dimLight', 'darkness']) {
      content.features.shade = { ...need(content.features.asi), id: 'shade', modifiers: [{ m: 'tag', tags: [tag] }] };
      hero.features.push('shade');
      expect(shadow()).toBe(true);
      hero.features.pop();
    }
    state.hazards.push({ id: 'night', hazard: 'darkness', center: hero.pos, radius: 20 });
    expect(shadow()).toBe(true);
    applyStatus(state, foe.id, 'holyNimbus', { sourceId: foe.id }, content, []);
    expect(shadow()).toBe(false);
    expect(shadow(v(15, 0, 0))).toBe(true);
    expect(obscured(state, content, hero, foe.pos, 1)).toBe(true);
  });
  it('requires shadow for Night Spirit, resists only in shadow, and breaks invisibility after acting', () => {
    const { hero, state, content, action, cast } = fixture();
    hero.features.push('boonOfTheNightSpirit');
    action('merge', { apex: 'nightSpirit' });
    action('other');
    expect(reasons(state, content, { actor, action: 'merge' })).toContain('actionUnavailable');
    content.features.shade = {
      ...need(content.features.asi),
      id: 'shade',
      modifiers: [{ m: 'tag', tags: ['dimLight'] }],
    };
    hero.features.push('shade');
    cast('merge');
    expect(hero.statuses.some((x) => x.statusId === 'invisible')).toBe(true);
    for (const type of ['fire', 'psychic', 'radiant'] as const)
      expect(applyDamage(state, actor, { amount: 10, type, crit: false, parts: [] }, content, [])).toBe(
        type === 'fire' ? 5 : 10,
      );
    cast('other');
    expect(hero.statuses.some((x) => x.statusId === 'invisible')).toBe(false);
    hero.features.pop();
    expect(applyDamage(state, actor, { amount: 10, type: 'fire', crit: false, parts: [] }, content, [])).toBe(10);
  });
  it('redirects resisted energy as a Reaction, then changes both resistances on Long Rest', () => {
    const { hero, foe, state, content, action, step } = fixture('fighter', 20);
    hero.features.push('boonOfEnergyResistance');
    hero.energyResistances = ['cold', 'fire'];
    hero.reactionPolicy.energyRedirection = 'auto';
    hero.abilities.con = 18;
    state.rng.bias = 'min';
    const burn = action('burn', {
      targeting: { type: 'creature', range: 'touch' },
      outcomes: { always: [{ e: 'damage', amount: 20, type: 'fire' }] },
    });
    foe.actions.push(burn.id);
    giveTurn(state, foe.id, content);
    const ask = structuredClone(state);
    ask.entities.ally = fighter('ally', 'duel.fighter', v(0, 0, 2));
    ask.entities.bystander = { ...ask.entities.ally, id: 'bystander', faction: 'neutral' };
    need(ask.entities[actor]).reactionPolicy.energyRedirection = 'ask';
    const cmdBurn = { actor: foe.id, action: burn.id, targets: { entities: [actor] } };
    act(ask, content, cmdBurn);
    expect(ask.pendingReaction?.options).toEqual([`fire:${foe.id}`]);
    const ev = act(state, content, cmdBurn);
    expect(eventsOf(ev, 'reactionUsed')).toMatchObject([{ reaction: 'energyRedirection', who: actor, target: foe.id }]);
    expect(eventsOf(ev, 'damage').map((x) => [x.target, x.type, x.amount])).toEqual([
      [actor, 'fire', 10],
      [foe.id, 'fire', 6],
    ]);
    expect(state.combat?.turn.reactionUsed[actor]).toBe(true);
    const cmd: Command = { t: 'rest', kind: 'short', replaceEnergyResistances: { actor, types: ['acid', 'poison'] } };
    exploration(state);
    expect(applyCommand(state, cmd, content, map).ok).toBe(false);
    expect(at(step(state, { ...cmd, kind: 'long' })).energyResistances).toEqual(['acid', 'poison']);
  });
  it('tracks Last Stand independently from the ten Recovery dice', () => {
    const { hero, state, content, action } = fixture();
    hero.features.push('boonOfRecovery');
    hero.reactionPolicy.boonOfRecovery = 'auto';
    state.rng.bias = 'min';
    applyDamage(state, actor, { amount: 200, type: 'fire', crit: false, parts: [] }, content, []);
    expect(hero.hp.current).toBe(101);
    const id = 'vitality';
    action(id, { apex: 'recovery', variants: ['4', '6'].map((id) => ({ id, name: id, patch: {} })) });
    for (const variant of ['4', '6']) {
      act(state, content, { actor, action: id, variant });
      giveTurn(state, actor, content);
    }
    expect(hero.hp.current).toBe(111);
    expect(reasons(state, content, { actor, action: id })).toContain('actionUnavailable');
  });
  it('gives all skill proficiencies and chosen expertise', () => {
    const { state, content, step } = fixture();
    const featId = 'boonOfSkill';
    content.features[featId] = { ...need(content.features.asi), id: featId, category: 'epicBoon' };
    const c = at(step(exploration(state), { ...up, choice: { featId, boonExpertise: 'athletics' } }));
    expect(c.proficiencies.skills.athletics).toBe(2);
    expect(Object.keys(c.proficiencies.skills).length).toBeGreaterThanOrEqual(18);
  });
  it('recalls a matching slot without counting it as spent, not a higher one', () => {
    const { hero, state, cast, spell } = fixture();
    hero.features.push('boonOfSpellRecall');
    spell('small', 1);
    spell('large', 5, { economy: 'bonus' });
    slots(hero, [1, 0, 0, 0, 1]);
    state.rng.bias = 'min';
    cast('small');
    expect(hero.resources.spellSlot?.current).toBe(2);
    expect(state.combat?.turn.spellSlotSpentThisTurn).not.toBe(true);
    cast('large');
    expect(hero.resources.spellSlot?.current).toBe(1);
  });
  it('converts exactly two Wild Shapes into a temporary fourth-level slot even on a variant', () => {
    const { hero, state, content, action, step } = fixture('druid', 20);
    hero.resources.wildShape = { current: 2, max: 4 };
    slots(hero, [4, 3, 3, 3]);
    need(hero.resources.spellSlot).byLevelMax = [4, 3, 3, 3];
    action('convert', { variants: [{ id: 'slot', name: 'slot', patch: { apex: 'natureMagician' } }] });
    const cmd = { actor, action: 'convert', variant: 'slot' };
    expect(reasons(state, content, { ...cmd, slotLevel: 3 })).toContain('actionUnavailable');
    act(state, content, { ...cmd, slotLevel: 4 });
    expect(hero.resources.wildShape.current).toBe(0);
    expect(hero.resources.spellSlot?.byLevel?.[3]).toBe(4);
    expect(reasons(state, content, cmd)).toContain('limitReached');
    const s = step(exploration(state), { t: 'rest', kind: 'long' });
    expect(at(s).resources.spellSlot?.byLevelMax?.[3]).toBe(3);
  });
  it('casts Divine Intervention Wish without a slot or stress, applying a 2d4 rest cooldown', () => {
    const { hero, foe, state, content, step } = fixture('cleric', 20);
    hero.resources.divineIntervention = { current: 1, max: 1 };
    hero.hp.current = 20;
    hero.actions.push('divineIntervention');
    foe.pos = v(3, 0, 0);
    state.rng.bias = 'max';
    act(state, content, { actor, action: 'divineIntervention', variant: 'wish' });
    expect(hero.hp.current).toBe(200);
    expect(hero.divineInterventionCooldown).toBe(8);
    expect(hero.wishStress).toBeUndefined();
    expect(hero.resources.divineIntervention.current).toBe(0);
    const s = step(exploration(state), { t: 'rest', kind: 'long' });
    expect(at(s).divineInterventionCooldown).toBe(7);
    expect(reasons(s, content, { actor, action: 'divineIntervention' })).toContain('actionUnavailable');
  });
  it('gives Words of Creation two close recipients with one slot', () => {
    const { hero, foe, state, content } = fixture('bard', 20);
    slots(hero, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    hero.hp.current = 12;
    foe.faction = 'party';
    foe.hp.current = 15;
    foe.pos = v(7, 0, 0);
    const cmd = { actor, action: 'powerWordHeal', targets: { entities: [actor, foe.id] } };
    expect(reasons(state, content, cmd)).toContain('invalidTarget');
    foe.pos = v(2, 0, 0);
    act(state, content, cmd);
    expect([hero.hp.current, foe.hp.current, hero.resources.spellSlot?.current]).toEqual([200, 500, 0]);
  });
  it('gives the first Metamagic for free only during Innate Sorcery', () => {
    const { hero, state, content, action, cast } = fixture('sorcerer', 20);
    action('meta', { apex: 'metamagic', economy: 'free', costs: [{ res: 'sorceryPoints', amount: 2 }] });
    hero.resources.sorceryPoints = { current: 2, max: 20 };
    applyStatus(state, actor, 'innateSorcery', { sourceId: actor }, content, []);
    cast('meta');
    expect(hero.resources.sorceryPoints.current).toBe(2);
    cast('meta');
    expect(hero.resources.sorceryPoints.current).toBe(0);
  });
  it('shares the free Metamagic use with Seeking Spell on the caster’s turn', () => {
    const { hero, state, content } = fixture('sorcerer', 20);
    hero.actions.push('fireBolt');
    hero.reactions.push('seekingSpell');
    hero.reactionPolicy.seekingSpell = 'auto';
    hero.resources.sorceryPoints = { current: 0, max: 20 };
    applyStatus(state, actor, 'innateSorcery', { sourceId: actor }, content, []);
    state.rng.bias = 'min';
    const events = act(state, content, { actor, action: 'fireBolt', targets });
    expect(eventsOf(events, 'reactionUsed').map((e) => e.reaction)).toContain('seekingSpell');
    expect(hero.usage?.['turn|arcaneApotheosis']).toBe(1);
    expect(hero.resources.sorceryPoints.current).toBe(0);
  });
  it('restores all four Pact slots with Eldritch Master', () => {
    const { hero, state, cast } = fixture('warlock', 20);
    exploration(state);
    hero.actions.push('magicalCunning');
    hero.resources.spellSlot = { max: 4, current: 0, byLevel: [0, 0, 0, 0, 0], byLevelMax: [0, 0, 0, 0, 4] };
    cast('magicalCunning');
    expect(hero.resources.spellSlot.current).toBe(4);
  });
  it('pays a fifth-level slot only to reuse a Paladin avatar', () => {
    const { hero, state, action, cast, content } = fixture('paladin', 20);
    action('avatar', { apex: 'paladinAvatar' });
    slots(hero, [0, 0, 0, 0, 1]);
    cast('avatar');
    expect(hero.resources.spellSlot?.current).toBe(1);
    giveTurn(state, actor, content);
    cast('avatar');
    expect(hero.resources.spellSlot?.current).toBe(0);
  });
  it('uses d10 for the Ranger’s own Hunter’s Mark', () => {
    const { hero, foe, state, content } = fixture('ranger', 20);
    hero.actions.push('meleeAttack');
    arm(state, actor, 'mainHand', 'rapier');
    applyStatus(state, actor, 'huntersMarkCaster', { sourceId: actor, duration: 'permanent' }, content, []);
    applyStatus(state, foe.id, 'huntersMark', { sourceId: actor, duration: 'permanent' }, content, []);
    state.rng.bias = 'max';
    const ev = act(state, content, { actor, action: 'meleeAttack', targets });
    expect(
      eventsOf(ev, 'damage')
        .flatMap((d) => d.parts)
        .some((p) => p.dice.includes('d10')),
    ).toBe(true);
  });
});

describe('Wave 4B • audited combat paths', () => {
  it('suppresses a real boss legendary action at the stopped turn boundary', () => {
    const { state, foe, content } = fixture();
    foe.templateId = 'dreadLichSovereign';
    foe.resources.legendaryActions = { current: 3, max: 3 };
    const b = need(state.combat);
    b.extraTurns = { actorId: actor, remaining: 2 };
    const out: GameEvent[] = [];
    turnEndRules(state, actor, content, undefined, out);
    expect(eventsOf(out, 'legendaryAction')).toHaveLength(0);
    delete b.extraTurns;
    turnEndRules(state, actor, content, undefined, out);
    expect(eventsOf(out, 'legendaryAction')).toHaveLength(1);
  });
  it.each([
    ['astralStarTitan', 'blindingFlash'],
    ['ancientMagmaWyrm', 'wingTempest'],
    ['pitFiendSovereign', 'hellfireMace'],
    ['eclipseArchlich', 'paralyzingTouch'],
  ] as const)('freezes %s’s nested legendary aura until the final stopped turn ends', (id, actionId) => {
    const { state, foe, content } = fixture();
    const boss = need(content.creatures[id]);
    foe.templateId = id;
    foe.features = [...(boss.features ?? [])];
    foe.actions = [...(boss.actions ?? [])];
    foe.resources.legendaryActions = { current: 3, max: 3 };
    const b = need(state.combat);
    const out: GameEvent[] = [];
    for (const remaining of [2, 1, 0]) {
      b.extraTurns = { actorId: actor, remaining };
      turnEndRules(state, actor, content, undefined, out);
      expect(eventsOf(out, 'legendaryAction')).toEqual([]);
      expect(foe.resources.legendaryActions.current).toBe(3);
    }
    delete b.extraTurns;
    turnEndRules(state, actor, content, undefined, out);
    expect(eventsOf(out, 'legendaryAction').map((e) => e.actionId)).toEqual([actionId]);
  });
  it('shares one Wisdom-modifier pool of d8s across failed Turn Undead saves', () => {
    const { hero, foe, state, content, cast } = fixture('cleric', 18);
    hero.abilities.wis = 18;
    hero.resources.channelDivinity = { current: 1, max: 4 };
    hero.actions.push('turnUndead');
    content.creatures[foe.templateId] = { ...need(content.creatures[foe.templateId]), creatureType: 'undead' };
    state.entities.other = { ...structuredClone(foe), id: 'other', pos: v(3, 0, 0) };
    reseed(
      state,
      seedWhere([8, 8, 8, 8, 20, 20], (x) => x[4] === 2 && x[5] === 3),
    );
    const damage = eventsOf(cast('turnUndead'), 'damage');
    expect(damage).toHaveLength(2);
    expect(damage[0]?.parts[0]?.rolls).toHaveLength(4);
    expect(damage[0]?.parts).toEqual(damage[1]?.parts);
    expect(foe.statuses.some((x) => x.statusId === 'turned')).toBe(true);
  });
  it('separates Meteor Swarm discovery from submission and validates every visible unique center', () => {
    const { hero, state, content } = fixture();
    hero.actions.push('meteorSwarm');
    slots(hero, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    const cmd = { t: 'useAction', actor, action: 'meteorSwarm', targets: {} } as const;
    const p = v(2, 0, 0);
    expect(reasons(state, content, cmd)).toEqual([]);
    expect(applyCommand(state, cmd, content, map).ok).toBe(false);
    const preview = (points: (typeof p)[]) =>
      validateAction(state, actor, cmd.action, { points }, {}, content, map, 'preview');
    expect(preview([p]).ok).toBe(true);
    expect(preview([p, { ...p }]).ok).toBe(false);
    expect(reasons(state, content, { ...cmd, targets: { points: [p] } })).toContain('invalidPoint');
    applyStatus(state, actor, 'blinded', { sourceId: actor }, content, []);
    expect(preview([p]).reasons).toContainEqual({ code: 'noLineOfSight' });
  });
  it('gives a Thief a separate -10 initiative slot, not a time stop; round two has only one slot', () => {
    const { hero, foe, state, content, step } = fixture('rogue', 17);
    hero.features.push('thiefsReflexes');
    hero.abilities.dex = 10;
    foe.abilities.dex = 10;
    exploration(state);
    reseed(
      state,
      seedWhere([20, 20], ([a, b]) => a === 18 && b === 14),
    );
    startCombat(state, { participants: [actor, foe.id] }, content, []);
    expect(state.combat?.order.map((e) => [e.entityId, e.initiative])).toEqual([
      [actor, 18],
      ['foe', 14],
      [actor, 8],
    ]);
    expect(isGameState(state)).toBe(true);
    const repeated = structuredClone(state);
    const order = need(repeated.combat).order;
    order.push(need(order.find((e) => e.thiefReflexesSlot)));
    expect(isGameState(repeated)).toBe(false);
    let s = state;
    for (const id of [actor, 'foe', actor]) {
      expect(s.combat?.turn.actorId).toBe(id);
      expect(s.combat?.extraTurns).toBeUndefined();
      s = step(s, { t: 'endTurn', actor: id });
    }
    expect(s.combat?.round).toBe(2);
    expect(s.combat?.order).toHaveLength(2);
  });
  it('blocks aura projection and reactions through the last active stopped turn', () => {
    const { hero, foe, state, content, spell, cast } = fixture();
    foe.classes = [{ classId: 'paladin', level: 18 }];
    foe.reactions = ['counterspell'];
    foe.reactionPolicy.counterspell = 'auto';
    slots(foe, [0, 0, 1]);
    slots(hero, [1]);
    spell('probe', 1);
    expect(collectActiveAuras(state, foe, content).length).toBeGreaterThan(0);
    need(state.combat).extraTurns = { actorId: actor, remaining: 0 };
    expect(isTimeStoppedForOther(state, foe.id)).toBe(true);
    expect(collectActiveAuras(state, foe, content)).toEqual([]);
    expect(eventsOf(cast('probe'), 'reactionUsed')).toHaveLength(0);
    expect(foe.resources.spellSlot?.current).toBe(1);
  });
  it('restores Superior Inspiration only at initiative', () => {
    const { hero, state, content } = fixture('bard');
    hero.features.push('superiorInspiration');
    hero.resources.bardicInspiration = { current: 1, max: 5 };
    startCombat(exploration(state), { participants: [actor, 'foe'] }, content, []);
    expect(hero.resources.bardicInspiration.current).toBe(2);
  });
  it.each([17, 18, 19, 20])('Survivor death save with highest die %i', (n) => {
    const { hero, state, content } = fixture('fighter');
    hero.features.push('survivor');
    hero.hp.current = 0;
    hero.life.state = 'downed';
    reseed(
      state,
      seedWhere([20, 20], (r) => Math.max(...r) === n),
    );
    const r = rollDeathSave(state, actor, content, []);
    expect(r?.mode).toBe('advantage');
    expect(hero.hp.current).toBe(n === 17 ? 0 : 1);
  });
  it('revives a recent corpse for 5 Focus and 4d10+WIS, not a living or expired target', () => {
    const { hero, foe, state, content } = fixture('monk', 17);
    hero.actions.push('handOfUltimateMercy');
    hero.abilities.wis = 18;
    hero.resources.focus = { current: 10, max: 10 };
    foe.faction = 'party';
    foe.hp.current = 0;
    foe.life.state = 'downed';
    const cmd = { actor, action: 'handOfUltimateMercy', targets };
    expect(reasons(state, content, cmd)).toContain('invalidTarget');
    foe.life.state = 'dead';
    foe.life.deadRounds = 14401;
    expect(reasons(state, content, cmd)).toContain('invalidTarget');
    foe.life.deadRounds = 14400;
    state.rng.bias = 'max';
    act(state, content, cmd);
    expect(foe.hp.current).toBe(44);
    expect(foe.life.state).toBe('alive');
    expect(foe.life.deadRounds).toBeUndefined();
    expect(hero.resources.focus.current).toBe(5);
  });
  it('does not revert True Polymorph when its temporary HP run out', () => {
    const { hero, foe, state, content, spell } = fixture();
    slots(hero, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    spell('truePolymorph', 9, {
      targeting: { type: 'creature', range: 'touch' },
      outcomes: {
        always: [{ e: 'applyStatus', status: 'polymorph', params: { form: 'sheep' }, duration: 'permanent' }],
      },
    });
    act(state, content, { actor, action: 'truePolymorph', targets });
    expect(foe.hp.temp).toBeGreaterThan(0);
    applyDamage(state, foe.id, { amount: foe.hp.temp, type: 'force', parts: [], crit: false }, content, []);
    expect(foe.hp.temp).toBe(0);
    expect(foe.statuses.some((s) => s.statusId === 'polymorph')).toBe(true);
  });
  it('applies seeded non-copy Wish stress, backlash per spell level and persistent loss', () => {
    const { hero, state, content, spell, step, cast } = fixture();
    spell('wish', 9);
    spell('probe', 2);
    slots(hero, [0, 1, 0, 0, 0, 0, 0, 0, 1]);
    reseed(
      state,
      seedWhere([4, 4, 100], ([a, b, x]) => a === 3 && b === 2 && x === 33),
    );
    cast('wish');
    expect(hero.wishStress).toEqual({ backlash: true, strengthDays: 5 });
    expect(hero.wishLost).toBe(true);
    expect(queries.abilityScore(state, actor, content, 'str')).toBe(3);
    giveTurn(state, actor, content);
    expect(eventsOf(cast('probe'), 'damage')[0]?.parts[0]?.rolls).toHaveLength(2);
    const s = step(exploration(state), { t: 'rest', kind: 'long' });
    expect(at(s).wishStress).toEqual({ backlash: false, strengthDays: 4 });
    expect(reasons(s, content, { actor, action: 'wish' })).toContain('actionUnavailable');
  });
  it('maximizes healing dice but does not maximize a non-spell heal', () => {
    const { hero, state, spell, action, cast, content } = fixture('cleric');
    hero.features.push('supremeHealing');
    hero.hp.current = 10;
    slots(hero, [1]);
    state.rng.bias = 'min';
    const outcomes: ActionDef['outcomes'] = { always: [{ e: 'heal', amount: { sum: [{ dice: '3d8' }, 4] } }] };
    spell('cure', 1, { outcomes });
    action('potion', { outcomes });
    cast('cure');
    expect(hero.hp.current).toBe(38);
    giveTurn(state, actor, content);
    cast('potion');
    expect(hero.hp.current).toBe(45);
  });
  it('Death Strike doubles only a real first-round Sneak Attack packet even after the victim has acted', () => {
    const run = (round: number) => {
      const content = duelContent();
      const r = fighter(actor, 'duel.rogue', v(0, 0, 0), { features: ['sneakAttack', 'deathStrike'] });
      const b = fighter('foe', 'duel.brute', v(1, 0, 0), { hp: { max: 500, current: 500, temp: 0 } });
      const s = duelState(
        [r, b, fighter('ally', 'duel.fighter', v(2, 0, 0))],
        content,
        seedWhere([20, 8, 6, 6, 20], (rolls) => rolls[0] === 16 && rolls[4] === 2),
      );
      need(s.combat).round = round;
      arm(s, actor, 'mainHand', 'rapier');
      const out = act(s, content, { actor, action: 'meleeAttack', targets });
      return { damage: 500 - b.hp.current, saves: eventsOf(out, 'roll').filter((e) => e.roll.kind === 'save') };
    };
    const first = run(1);
    const other = run(2);
    expect(first.saves).toHaveLength(1);
    expect(other.saves).toHaveLength(0);
    expect(first.damage).toBe(other.damage * 2);
  });
  it.each([
    { signatureSpells: ['a', 'a'] },
    {
      classes: [
        { classId: 'wizard', level: 20 },
        { classId: 'rogue', level: 1 },
      ],
    },
    { usage: { 'shortRest|signature:fireball': -1 } },
    { mysticArcanum: { 6: 'same', 7: 'same' } },
    { wishStress: { strengthDays: 9, backlash: true } },
    { wishLost: 1 },
    { energyResistances: ['force', 'fire'] },
    { epicBoonIds: ['x', 'x'] },
    { divineInterventionCooldown: -1 },
  ])('rejects malformed state %j', (bad) => {
    const { hero, state } = fixture();
    Object.assign(hero, bad);
    expect(isGameState(state)).toBe(false);
  });
});
