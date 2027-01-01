import {
  applyCommand,
  applyDamage,
  applyStatus,
  attacksPerAction,
  beginTurn,
  collectModifiers,
  compileMap,
  createInitialState,
  createRng,
  d20Test,
  effectiveAction,
  endConcentration,
  type GameEvent,
  type LevelUpChoice,
  newTurnState,
  ownActions,
  queries,
  resolveAction,
  rest,
  rollDie,
  sneakAttackDiceCount,
  startCombat,
  type TargetSpec,
  tickStatuses,
  turnEndRules,
  turnStartRules,
  type ValidateOptions,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { ninthLoc } from '../packs/core-srd521/ninthLoc';
import { tier18Loc } from '../packs/core-srd521/tier18Loc';
import { tier20Loc } from '../packs/core-srd521/tier20Loc';
import { academyHall, loadBundle, validateBundle } from '../src';

const content = loadBundle(['core-srd521']);
const map = compileMap(academyHall);
const actor = 'teamA_1';
const enemy = 'teamB_1';
const target = { entities: [enemy] };
const self = { entities: [actor] };
const up = { t: 'levelUp', actor } as const;
function need<T>(v: T | undefined): T {
  if (v === undefined) throw Error('Missing fixture');
  return v;
}
function arena(classId = 'fighter', level = 20, subclassId?: string) {
  const state = createInitialState({
    seed: 'wave4b',
    content,
    map,
    scenario: {
      id: 'wave4b',
      mapId: academyHall.id,
      dialogues: [],
      encounters: {},
      party: [{ templateId: 'bandit', spawnId: actor, controller: 'player' }],
      npcs: [{ templateId: 'bandit', spawnId: enemy, faction: 'hostile' }],
    },
  });
  const hero = need(state.entities[actor]);
  const foe = need(state.entities[enemy]);
  hero.classes = [{ classId, level, subclassId }];
  hero.abilities = { str: 20, dex: 20, con: 16, int: 20, wis: 20, cha: 20 };
  hero.pos = { x: 5, y: 0, z: 12 };
  foe.pos = { x: 6.5, y: 0, z: 12 };
  hero.hp = { current: 200, max: 201, temp: 0 };
  foe.hp = { current: 500, max: 500, temp: 0 };
  hero.reactions = foe.reactions = [];
  if (classId === 'wizard') hero.spellbook = ['magicMissile', 'scorchingRay', 'fireball', 'haste'];
  function begin() {
    if (!state.combat) return startCombat(state, { participants: [actor] }, content, []);
    turnEndRules(state, actor, content, undefined, []);
    beginTurn(state, content, []);
  }
  function slots(...byLevel: number[]) {
    const max = byLevel.reduce((a, b) => a + b, 0);
    hero.resources.spellSlot = { max, current: max, byLevel, byLevelMax: [...byLevel] };
  }
  function reasons(action: string, targets: TargetSpec = {}, opts: ValidateOptions = {}) {
    return validateAction(state, actor, action, targets, opts, content).reasons;
  }
  function act(action: string, targets: TargetSpec = {}, opts: ValidateOptions = {}) {
    expect(reasons(action, targets, opts), action).toEqual([]);
    const out: GameEvent[] = [];
    resolveAction(state, { t: 'useAction', actor, action, targets, ...opts }, content, undefined, out);
    return out;
  }
  function levelUp(choice?: LevelUpChoice) {
    state.xp = 355000;
    const r = applyCommand(state, { ...up, choice }, content, map);
    if (!r.ok) throw Error(`${classId}: ${JSON.stringify(r.reasons)}`);
    return r.state;
  }
  return { state, hero, foe, begin, slots, reasons, act, levelUp };
}
const capstones: Record<string, string> = {
  barbarian: 'primalChampion',
  bard: 'wordsOfCreation',
  cleric: 'greaterDivineIntervention',
  druid: 'archdruid',
  fighter: 'threeExtraAttacks',
  monk: 'bodyAndMind',
  paladin: 'holyNimbus',
  ranger: 'foeSlayer',
  rogue: 'strokeOfLuck',
  sorcerer: 'arcaneApotheosis',
  warlock: 'eldritchMaster',
  wizard: 'signatureSpells',
};
const boons = [
  'CombatProwess',
  'DimensionalTravel',
  'EnergyResistance',
  'Fate',
  'Fortitude',
  'IrresistibleOffense',
  'Recovery',
  'Skill',
  'Speed',
  'SpellRecall',
  'TheNightSpirit',
  'Truesight',
].map((id) => `boonOf${id}`);

describe('Wave 4B • final levels and Epic Boons', () => {
  it('compiles independently, with bilingual metric descriptions and honest spell sources', () => {
    expect(validateBundle(content)).toEqual({ errors: [], warnings: [] });
    expect(content.lists.epicBoons?.items).toEqual(boons);
    for (const [id, source] of Object.entries({
      psychicScream: 'XGE',
      bladeOfDisaster: 'TCE',
      swiftQuiver: 'PHB2024',
      conjureVolley: 'PHB2024',
    }))
      expect(content.actions[id]?.source).toBe(source);
    const blast = need(content.actions.eldritchBlast);
    expect(content.loc.ru[blast.description]).toContain('в пределах дальности');
    expect(content.loc.en[blast.description]).toContain('within range');
    for (const loc of [ninthLoc, tier18Loc, tier20Loc]) {
      const ru = loc('ru'),
        en = loc('en');
      expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
      for (const text of [...Object.values(ru), ...Object.values(en)]) {
        expect(text.trim()).not.toBe('');
        expect(text).not.toMatch(/\b(?:ft|feet|foot)\b|фт\b|фут/iu);
      }
    }
    for (const id of [...boons, ...Object.values(capstones)]) {
      const f = need(content.features[id]);
      for (const lang of ['ru', 'en'] as const) expect(tier20Loc(lang)[f.description]).toBeTruthy();
    }
  });
  it.each(Object.keys(capstones))('advances %s through 19 and 20 with class-specific grants', (classId) => {
    const sub =
      classId === 'paladin'
        ? 'oathOfDevotion'
        : Object.values(content.subclasses).find((x) => x.classId === classId)?.id;
    const { levelUp } = arena(classId, 18, sub);
    const cls = need(content.classes[classId]);
    expect(cls.levels.map((l) => l.level)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(cls.levels[18]?.choices).toContainEqual({ c: 'feature', id: 'epicBoon', from: 'epicBoons', count: 1 });
    const s = levelUp({ featId: 'boonOfSpeed', featAbility: 'dex' });
    const a = need(s.entities[actor]);
    expect(a.abilities.dex).toBe(21);
    expect(a.epicBoonIds).toEqual(['boonOfSpeed']);
    if (classId === 'rogue') expect(sneakAttackDiceCount(a, content)).toBe(10);
    const r = applyCommand(
      s,
      { ...up, choice: classId === 'wizard' ? { signatureSpells: ['fireball', 'haste'] } : {} },
      content,
      map,
    );
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    const b = need(r.state.entities[actor]);
    expect(b.classes[0]?.level).toBe(20);
    expect(b.features).toContain(capstones[classId]);
    for (const c of [a, b]) {
      const pool = c.resources.spellSlot?.byLevelMax;
      if (cls.spellcasting?.progression === 'full') expect(pool).toEqual([4, 3, 3, 3, 3, 2, c === a ? 1 : 2, 1, 1]);
      if (cls.spellcasting?.progression === 'half') expect(pool).toEqual([4, 3, 3, 3, 2]);
      if (cls.spellcasting?.progression === 'pact') expect(pool).toEqual([0, 0, 0, 0, 4]);
    }
    if (classId === 'fighter') expect(attacksPerAction(r.state, actor, content)).toBe(4);
    if (classId === 'barbarian') {
      expect(queries.abilityScore(r.state, actor, content, 'str')).toBe(24);
      expect(queries.abilityScore(r.state, actor, content, 'con')).toBe(20);
    }
    if (classId === 'monk')
      for (const ability of ['dex', 'wis'] as const)
        expect(queries.abilityScore(r.state, actor, content, ability)).toBe(ability === 'dex' ? 25 : 24);
    if (classId === 'wizard') {
      expect(b.signatureSpells).toEqual(['fireball', 'haste']);
      for (const id of ['fireball', 'haste'])
        expect(effectiveAction(need(content.actions[id]), { slotLevel: 3 }, b).costs).toEqual([]);
    }
    if (classId === 'bard')
      expect(ownActions(r.state, b, content)).toEqual(expect.arrayContaining(['powerWordKill', 'powerWordHeal']));
  });
  it.each(boons)('selects %s at level 19 with a legal increase up to 30', (featId) => {
    const { hero, levelUp } = arena('cleric', 18);
    const f = need(content.features[featId]);
    expect(f).toMatchObject({ category: 'epicBoon', origin: 'feat', minLevel: 19 });
    const featAbility = need(f.abilityOptions?.[0]);
    hero.abilities[featAbility] = 29;
    const s = levelUp({
      featId,
      featAbility,
      energyResistances: featId === 'boonOfEnergyResistance' ? ['fire', 'cold'] : undefined,
      ...(featId === 'boonOfSkill' ? { boonExpertise: 'athletics' } : {}),
    });
    const c = need(s.entities[actor]);
    expect(c.abilities[featAbility]).toBe(30);
    expect(c.features).toContain(featId);
    if (featId === 'boonOfEnergyResistance') expect(c.energyResistances).toEqual(['fire', 'cold']);
    if (featId === 'boonOfSkill') {
      expect(Object.keys(c.proficiencies.skills)).toHaveLength(18);
      expect(c.proficiencies.skills.athletics).toBe(2);
    }
    if (featId === 'boonOfFortitude') expect(c.hp.max - hero.hp.max).toBe(48);
    if (featId === 'boonOfTruesight')
      expect(collectModifiers(s, actor, content).map((m) => m.mod)).toContainEqual({
        m: 'sense',
        sense: 'truesight',
        range: { m: 18 },
      });
  });
  it.each(['wizard', 'cleric', 'bard', 'druid', 'sorcerer', 'paladin', 'ranger', 'warlock'])(
    'checks the Spellcasting feature for %s at level 19',
    (id) => {
      const { state } = arena(id, 18);
      state.xp = 355000;
      const choice = { featId: 'boonOfSpellRecall', featAbility: 'cha' } as const;
      const result = applyCommand(state, { ...up, choice }, content, map);
      expect(result.ok).toBe(id !== 'warlock');
      if (result.ok) expect(result.state.entities[actor]?.features).toContain(choice.featId);
      else expect(result.reasons).toContainEqual({ code: 'notKnown' });
    },
  );
  it('rejects premature boons, invalid energy pairs and noncaster Spell Recall', () => {
    for (const [level, choice] of [
      [15, { featId: 'boonOfSpeed' }],
      [18, { featId: 'boonOfEnergyResistance', energyResistances: ['fire', 'fire'] }],
      [18, { featId: 'boonOfSpellRecall' }],
    ] as [number, LevelUpChoice][]) {
      const { state } = arena('fighter', level);
      state.xp = 355000;
      expect(applyCommand(state, { ...up, choice }, content, map).ok).toBe(false);
    }
  });
});

describe('Epic powers in combat', () => {
  it('localizes player decisions and resumes Fate exactly once on acceptance or not at all on decline', () => {
    for (const id of ['boonOfCombatProwess', 'boonOfFate', 'boonOfRecovery', 'energyRedirection', 'strokeOfLuck']) {
      const prompt = need(content.reactions[id]);
      for (const lang of ['ru', 'en'] as const) {
        expect(content.loc[lang][prompt.name]).toBeTruthy();
        expect(content.loc[lang][need(prompt.description)]).toBeTruthy();
      }
      expect(prompt.cost).toEqual(id === 'energyRedirection' ? [{ res: 'reaction', amount: 1 }] : []);
    }
    const { state, hero, begin } = arena();
    hero.features.push('boonOfFate');
    begin();
    const attack = { t: 'useAction', actor, action: 'meleeAttack', targets: target } as const;
    const hit = applyCommand(state, attack, content, map);
    if (!hit.ok) throw Error(JSON.stringify(hit.reasons));
    expect(hit.state.pendingReaction).toBeUndefined();
    expect(hit.events.some((e) => e.t === 'damage')).toBe(true);
    const seed = need(Array.from({ length: 256 }, (_, i) => `fate-${i}`).find((s) => rollDie(createRng(s), 20) === 1));
    const r = applyCommand({ ...state, rng: createRng(seed) }, attack, content, map);
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    const p = need(r.state.pendingReaction);
    expect(p).toMatchObject({ reaction: 'boonOfFate', options: ['add', 'subtract'] });
    for (const accept of [false, true]) {
      const result = applyCommand(
        r.state,
        { t: 'reaction', promptId: p.id, accept, ...(accept ? { option: 'add' } : {}) },
        content,
        map,
      );
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      expect(result.state.pendingReaction).toBeUndefined();
      expect(result.state.entities[actor]?.usage?.['shortRest|boonOfFate'] ?? 0).toBe(Number(accept));
      expect(result.state.combat?.turn.reactionUsed[actor]).not.toBe(true);
    }
  });
  it('resolves Fate before Combat Prowess and does not repeat either on a second miss', () => {
    const { hero, state, act, begin } = arena();
    hero.features.push('boonOfCombatProwess', 'boonOfFate');
    hero.reactionPolicy.boonOfCombatProwess = hero.reactionPolicy.boonOfFate = 'auto';
    begin();
    state.rng.bias = 'min';
    const first = act('meleeAttack', target);
    expect(first.filter((e) => e.t === 'reactionUsed').map((e) => e.reaction)).toEqual([
      'boonOfFate',
      'boonOfCombatProwess',
    ]);
    expect(first.filter((e) => e.t === 'damage')).toHaveLength(1);
    expect(act('meleeAttack', target).filter((e) => e.t === 'damage')).toHaveLength(0);
    delete state.combat;
    state.mode = 'exploration';
    begin();
    expect(hero.usage?.['shortRest|boonOfFate']).toBeUndefined();
  });
  it('permits one visible teleport only after attacking', () => {
    const { hero, act, begin, reasons } = arena();
    hero.features.push('boonOfDimensionalTravel');
    const point = { point: { x: 5, y: 0, z: 15 } };
    begin();
    expect(reasons('boonDimensionalStep', point)).not.toEqual([]);
    act('meleeAttack', target);
    act('boonDimensionalStep', point);
    expect(hero.pos).toEqual(point.point);
    expect(reasons('boonDimensionalStep', { point: { ...point.point, z: 12 } })).not.toEqual([]);
  });
  it('resists a spell and redirects the chosen type at a visible enemy', () => {
    const { hero, foe, state } = arena();
    hero.features.push('boonOfEnergyResistance');
    hero.energyResistances = ['fire', 'cold'];
    hero.reactionPolicy.energyRedirection = 'auto';
    foe.actions.push('burningHands');
    foe.classes = [{ classId: 'sorcerer', level: 1 }];
    foe.resources.spellSlot = { max: 1, current: 1, byLevel: [1], byLevelMax: [1] };
    startCombat(state, { participants: [enemy] }, content, []);
    state.rng.bias = 'min';
    const out: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: enemy, action: 'burningHands', targets: { point: hero.pos }, slotLevel: 1 },
      content,
      undefined,
      out,
    );
    expect(out.filter((e) => e.t === 'damage').map((e) => [e.target, e.type, e.amount])).toEqual([
      [actor, 'fire', 1],
      [enemy, 'fire', 5],
    ]);
    expect(state.combat?.turn.reactionUsed[actor]).toBe(true);
  });
  it('adds the selected score on a natural 20 and ignores physical resistance', () => {
    const { hero, foe, state, act, begin } = arena();
    hero.features.push('boonOfIrresistibleOffense');
    hero.irresistibleAbility = 'dex';
    hero.abilities.dex = 22;
    applyStatus(state, enemy, 'rage', { sourceId: enemy }, content, []);
    begin();
    state.rng.bias = 'max';
    const hit = need(act('meleeAttack', target).find((e) => e.t === 'damage'));
    expect(hit.parts.some((p) => p.bonus === 22)).toBe(true);
    expect(hit.resisted).toBeUndefined();
    expect(foe.hp.current).toBeLessThan(478);
  });
  it('separates Last Stand and the 10d10 pool and applies Fortitude to healing rolls', () => {
    const { hero, state, begin, act, reasons, slots } = arena('cleric');
    hero.features.push('boonOfRecovery', 'boonOfFortitude');
    hero.reactionPolicy.boonOfRecovery = 'auto';
    hero.actions.push('cureWounds');
    slots(1);
    begin();
    state.rng.bias = 'min';
    applyDamage(state, actor, { amount: 200, type: 'fire', parts: [], crit: false }, content, []);
    expect(hero.usage?.['longRest|boonOfRecovery']).toBe(1);
    const afterStand = hero.hp.current;
    expect(hero.life.state).toBe('alive');
    // The current rules hook leaves 1 HP before restoring half the maximum.
    expect(afterStand).toBe(1 + Math.floor(hero.hp.max / 2));
    act('boonRecoverVitality', {}, { variant: '6' });
    expect(hero.hp.current - afterStand).toBe(6 + 3);
    begin();
    act('cureWounds', self, { slotLevel: 1 });
    expect(hero.hp.current - afterStand).toBe(9 + 2 + 5 + 3);
    expect(reasons('boonRecoverVitality', {}, { variant: '5' })).not.toEqual([]);
    act('boonRecoverVitality', {}, { variant: '4' });
    expect(hero.usage?.['longRest|recoverVitality']).toBe(10);
    delete state.combat;
    state.mode = 'exploration';
    const draft = { s: state, content, map, out: [] };
    rest(draft, 'short');
    expect(reasons('boonRecoverVitality')).not.toEqual([]);
    expect(hero.usage?.['longRest|boonOfRecovery']).toBe(1);
    rest(draft, 'long');
    expect(reasons('boonRecoverVitality', {}, { variant: '10' })).toEqual([]);
    expect(hero.usage?.['longRest|boonOfRecovery']).toBeUndefined();
  });
  it('adds 9 m and escapes Grappled while Disengaging', () => {
    const { hero, state, begin, act } = arena();
    hero.features.push('boonOfSpeed');
    begin();
    expect(queries.speed(state, actor, content)).toBe(18);
    applyStatus(state, actor, 'grappled', { sourceId: enemy }, content, []);
    expect(hero.statuses.map((s) => s.statusId)).toContain('grappled');
    act('boonEscapeArtist');
    expect(hero.statuses.map((s) => s.statusId)).toEqual(['disengaged']);
  });
  it('recalls a matching level 1 slot but not a level 2 slot', () => {
    const { hero, state, slots, begin, act } = arena('wizard');
    hero.features.push('boonOfSpellRecall');
    hero.actions.push('magicMissile');
    slots(1, 1);
    for (const slotLevel of [1, 2]) {
      begin();
      state.rng.bias = 'min';
      act('magicMissile', target, { slotLevel });
      expect(hero.resources.spellSlot?.byLevel).toEqual([1, slotLevel === 1 ? 1 : 0]);
    }
  });
  it('gates Night Spirit on shadow, excludes radiant and psychic, and breaks the veil on action', () => {
    const { hero, state, act, begin, reasons } = arena();
    hero.features.push('boonOfTheNightSpirit');
    begin();
    expect(reasons('boonNightSpiritVeil')).not.toEqual([]);
    state.hazards.push({ id: 'mist', hazard: 'fog', center: hero.pos, radius: 3 });
    expect(reasons('boonNightSpiritVeil')).not.toEqual([]);
    expect(applyDamage(state, actor, { amount: 10, type: 'fire', crit: false, parts: [] }, content, [])).toBe(10);
    state.hazards.push({ id: 'shadow', hazard: 'voidHunger', center: hero.pos, radius: 3 });
    act('boonNightSpiritVeil');
    expect(hero.statuses.some((i) => i.statusId === 'invisible')).toBe(true);
    for (const type of ['fire', 'psychic', 'radiant'] as const)
      expect(applyDamage(state, actor, { amount: 10, type, crit: false, parts: [] }, content, [])).toBe(
        type === 'fire' ? 5 : 10,
      );
    act('dash');
    expect(hero.statuses.some((i) => i.statusId === 'invisible')).toBe(false);
  });
});

describe('Class capstones and Audit 1', () => {
  it('floors the STR total, not the die, and applies one unarmored speed table', () => {
    const { hero, state } = arena('barbarian', 18);
    hero.features.push('indomitableMight');
    state.rng.bias = 'min';
    for (const score of [16, 18, 20, 22])
      for (const kind of ['check', 'save'] as const) {
        hero.abilities.str = score;
        expect(
          d20Test(state, { who: actor, kind, ability: 'str', target: { kind: 'DC', value: score } }, content),
        ).toMatchObject({ kept: 1, total: score });
      }
    hero.equipment = {};
    hero.features = ['martialArts', 'unarmoredMovement', 'heightenedFocus', 'disciplinedSurvivor'];
    for (const [level, bonus] of [
      [2, 3],
      [6, 4.5],
      [10, 6],
      [14, 7.5],
      [18, 9],
      [19, 9],
      [20, 9],
    ] as const) {
      hero.classes = [{ classId: 'monk', level }];
      expect(queries.speed(state, actor, content)).toBe(9 + bonus);
    }
  });
  it('suppresses Monk speed in armor or with a shield and doubles the unarmored total on Dash', () => {
    const { hero, state, begin, act } = arena('monk');
    hero.features.push('martialArts', 'unarmoredMovement');
    expect(queries.speed(state, actor, content)).toBe(9);
    delete hero.equipment.body;
    state.items.testShield = { id: 'testShield', defId: 'shield' };
    hero.equipment.offHand = 'testShield';
    expect(queries.speed(state, actor, content)).toBe(9);
    delete hero.equipment.offHand;
    begin();
    expect(state.combat?.turn.movementLeft).toBe(18);
    act('dash');
    expect(queries.speed(state, actor, content)).toBe(36);
    expect(state.combat?.turn.movementLeft).toBe(36);
  });
  it('restores Inspiration on initiative, then applies Words to two nearby allies with one slot', () => {
    const { hero, foe, state, slots, begin, act, reasons } = arena('bard');
    hero.features.push('superiorInspiration', 'wordsOfCreation');
    hero.resources.bardicInspiration = { current: 0, max: 5 };
    slots(0, 0, 0, 0, 0, 0, 0, 0, 1);
    foe.faction = hero.faction;
    foe.hp.current = 1;
    begin();
    expect(hero.resources.bardicInspiration.current).toBe(2);
    hero.resources.bardicInspiration.current = 0;
    turnStartRules(state, actor, content, undefined, []);
    expect(hero.resources.bardicInspiration.current).toBe(0);
    const pair = { entities: [actor, enemy] };
    foe.pos.x = 12;
    expect(reasons('powerWordHeal', pair)).not.toEqual([]);
    foe.pos.x = 7;
    act('powerWordHeal', pair);
    expect([hero.hp.current, foe.hp.current, hero.resources.spellSlot?.current]).toEqual([201, 500, 0]);
  });
  it('uses the real Wish resolution and tracks the 2d4 rest cooldown', () => {
    const { hero, state, begin, act } = arena('cleric');
    hero.features.push('greaterDivineIntervention');
    hero.resources.divineIntervention = { current: 1, max: 1 };
    begin();
    state.rng.bias = 'max';
    act('greaterDivineIntervention');
    expect(hero.hp.current).toBe(201);
    expect(hero.divineInterventionCooldown).toBe(8);
    expect(hero.resources.divineIntervention.current).toBe(0);
    delete state.combat;
    state.mode = 'exploration';
    for (let remaining = 7; remaining >= 0; remaining--) {
      rest({ s: state, content, map, out: [] }, 'long');
      expect(hero.divineInterventionCooldown ?? 0).toBe(remaining);
      expect(validateAction(state, actor, 'greaterDivineIntervention', {}, {}, content).ok).toBe(remaining === 0);
    }
  });
  it('restores Wild Shape at initiative and trades two uses for a fourth-level slot', () => {
    const { hero, slots, begin, act } = arena('druid');
    hero.features.push('archdruid');
    hero.resources.wildShape = { current: 0, max: 4 };
    slots(4, 3, 3, 3);
    begin();
    expect(hero.resources.wildShape.current).toBe(1);
    hero.resources.wildShape.current = 2;
    act('natureMagician', {}, { slotLevel: 4 });
    expect(hero.resources.wildShape.current).toBe(0);
    expect(hero.resources.spellSlot?.byLevel?.[3]).toBe(4);
    act('restoreWildShape', {}, { slotLevel: 1 });
    expect(hero.resources.wildShape.current).toBe(1);
    expect(hero.resources.spellSlot?.byLevel?.[0]).toBe(3);
  });
  it.each([
    [18, 10],
    [20, 11],
  ])('uses the Nimbus owner’s CHA %i and PB through round 100', (cha, amount) => {
    const { hero, foe, state, begin, act } = arena('paladin', 20, 'oathOfDevotion');
    hero.abilities.cha = cha;
    foe.abilities.cha = 6;
    begin();
    act('holyNimbus');
    const duration = () => hero.statuses.find((s) => s.statusId === 'holyNimbus')?.duration;
    const next = () => tickStatuses(state, { phase: 'turnStart', actor }, content, []);
    for (let round = 1; round <= 100; round++) {
      if (round > 1) next();
      if (![1, 11, 100].includes(round)) continue;
      expect(duration()).toEqual({ rounds: 101 - round });
      const out: GameEvent[] = [];
      turnStartRules(state, enemy, content, undefined, out);
      expect(out.filter((e) => e.t === 'damage')).toMatchObject([{ target: enemy, type: 'radiant', amount }]);
    }
    next();
    expect(duration()).toBeUndefined();
    turnStartRules(state, enemy, content, undefined, []);
    expect(foe.hp.current).toBe(500 - 3 * amount);
  });
  it('grants both oath spells, dismisses Nimbus freely and pays a level 5 slot to reuse it', () => {
    const { hero, state, foe, act, begin, slots } = arena('paladin', 20, 'oathOfDevotion');
    expect(ownActions(state, hero, content)).toEqual(expect.arrayContaining(['commune', 'flameStrike', 'holyNimbus']));
    slots(0, 0, 0, 1, 1);
    begin();
    const canDismiss = () => ownActions(state, hero, content).includes('dismissHolyNimbus');
    expect(canDismiss()).toBe(false);
    act('holyNimbus');
    expect(hero.resources.spellSlot?.current).toBe(2);
    expect(canDismiss()).toBe(true);
    act('dismissHolyNimbus');
    expect(canDismiss()).toBe(false);
    expect(state.combat?.turn.actionUsed).toBe(0);
    turnStartRules(state, enemy, content, undefined, []);
    expect(foe.hp.current).toBe(500);
    begin();
    act('holyNimbus');
    expect(canDismiss()).toBe(true);
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 1, 0]);
  });
  it('upgrades Hunter’s Mark and turns a failed rogue attack into a natural 20', () => {
    const r = arena('ranger');
    r.hero.features.push('foeSlayer');
    r.hero.actions.push('huntersMark');
    r.slots(1);
    r.begin();
    r.state.rng.bias = 'max';
    r.act('huntersMark', target);
    expect(
      r
        .act('meleeAttack', target)
        .filter((e) => e.t === 'damage')
        .flatMap((e) => e.parts)
        .some((p) => p.dice.includes('d10')),
    ).toBe(true);
    const t = arena('rogue');
    t.hero.features.push('strokeOfLuck');
    t.hero.reactionPolicy.strokeOfLuck = 'auto';
    t.begin();
    t.state.rng.bias = 'min';
    expect(
      t
        .act('meleeAttack', target)
        .filter((e) => e.t === 'roll')
        .some((e) => e.roll.kept === 20 && e.roll.outcome === 'critSuccess'),
    ).toBe(true);
    expect(t.hero.usage?.['shortRest|strokeOfLuck']).toBe(1);
  });
  it('waives Metamagic once and restores every Pact slot through Magical Cunning', () => {
    const r = arena('sorcerer');
    r.hero.features.push('arcaneApotheosis', 'metamagic');
    r.hero.actions.push('empoweredSpell');
    r.hero.resources.sorceryPoints = { max: 20, current: 3 };
    r.begin();
    applyStatus(r.state, actor, 'innateSorcery', { sourceId: actor }, content, []);
    r.act('empoweredSpell');
    expect(r.hero.resources.sorceryPoints.current).toBe(3);
    expect(r.hero.usage?.['turn|arcaneApotheosis']).toBe(1);
    const w = arena('warlock');
    w.hero.features.push('eldritchMaster', 'magicalCunning');
    w.slots(0, 0, 0, 0, 4);
    const pool = need(w.hero.resources.spellSlot);
    pool.current = 0;
    pool.byLevel = [0, 0, 0, 0, 0];
    w.act('magicalCunning');
    expect(pool.byLevel?.[4]).toBe(4);
  });
  it('casts each signature spell for free once, independently of slots and the prepared list', () => {
    const { hero, begin, act, slots, reasons } = arena('wizard');
    hero.features.push('signatureSpells');
    hero.signatureSpells = ['haste', 'fireball'];
    hero.preparedSpells = [];
    slots(0, 0, 0);
    begin();
    act('haste', self, { slotLevel: 3 });
    begin();
    expect(reasons('haste', self, { slotLevel: 3 })).not.toEqual([]);
    act('fireball', { point: { x: 14, y: 0, z: 12 } }, { slotLevel: 3 });
    expect(hero.usage).toMatchObject({ 'shortRest|signature:haste': 1, 'shortRest|signature:fireball': 1 });
    expect(hero.resources.spellSlot?.current).toBe(0);
  });
  it.each([
    ['skeleton', 'sacredFlame'],
    ['fiendishSpirit', 'sacredFlame'],
    ['bandit', 'sacredFlame'],
    ['skeleton', 'spiritBreath'],
    ['fiendishSpirit', 'spiritBreath'],
    ['bandit', 'spiritBreath'],
  ])('checks Nimbus against a %s forcing a save with %s without spending a reaction', (template, action) => {
    const { hero, foe, state, begin, act } = arena('paladin', 20, 'oathOfDevotion');
    foe.templateId = template;
    foe.classes = [{ classId: 'cleric', level: 5 }];
    foe.actions.push(action);
    begin();
    const failureChance = () => queries.saveFailureChance(state, actor, content, 'dex', 20, 0, action, enemy);
    const normal = failureChance();
    act('holyNimbus');
    expect(failureChance()).toBeCloseTo(template === 'bandit' ? normal : normal ** 2);
    need(state.combat).turn = newTurnState(state, enemy, content);
    const out: GameEvent[] = [];
    const targets = action === 'spiritBreath' ? { point: hero.pos } : self;
    resolveAction(state, { t: 'useAction', actor: enemy, action, targets }, content, undefined, out);
    expect(out.find((e) => e.t === 'roll' && e.roll.kind === 'save')).toMatchObject({
      roll: { who: actor, mode: template === 'bandit' ? 'normal' : 'advantage' },
    });
    expect(state.combat?.turn.reactionUsed[actor]).not.toBe(true);
    expect(d20Test(state, { kind: 'save', who: actor, ability: 'wis' }, content).mode).toBe('normal');
  });
  it.each([
    [20, 5],
    [8, 1],
  ])('sears undead before turning, with a minimum of one die (WIS %i)', (wis, dice) => {
    const { hero, state, foe, begin, act } = arena('cleric');
    hero.abilities.wis = wis;
    hero.features.push('searUndead');
    hero.actions.push('turnUndead');
    hero.resources.channelDivinity = { max: 4, current: 4 };
    foe.templateId = 'skeleton';
    begin();
    state.rng.bias = 'min';
    const out = act('turnUndead');
    expect(out.find((e) => e.t === 'damage')).toMatchObject({ target: enemy, type: 'radiant', amount: dice });
    expect(foe.statuses.some((s) => s.statusId === 'turned')).toBe(true);
  });
  it('limits Conjure Volley to 6 m above the base of its cylinder', () => {
    const { hero, foe, state, slots, begin, act } = arena('ranger');
    hero.actions.push('conjureVolley');
    slots(0, 0, 0, 0, 1);
    const point = { ...foe.pos };
    // The engine samples the lowest point on the body 0.1 m above its base.
    foe.pos.y = 5.9;
    state.entities.above = { ...structuredClone(foe), id: 'above', pos: { ...foe.pos, y: 7 } };
    begin();
    expect(
      act('conjureVolley', { point })
        .filter((e) => e.t === 'damage')
        .map((e) => e.target),
    ).toEqual([enemy]);
  });
  it.each([
    [5, 16, 14],
    [20, 20, 19],
  ])('uses the level %i reacting wizard’s INT %i for Counterspell DC %i', (level, int, dc) => {
    const { hero, foe, act, slots, begin } = arena('wizard');
    hero.actions.push('fireball');
    slots(0, 0, 1);
    foe.classes = [{ classId: 'wizard', level }];
    foe.abilities.int = int;
    foe.reactions = ['counterspell'];
    foe.reactionPolicy.counterspell = 'auto';
    foe.resources.spellSlot = { max: 1, current: 1, byLevel: [0, 0, 1], byLevelMax: [0, 0, 1] };
    begin();
    const events = act('fireball', { point: foe.pos }, { slotLevel: 3 });
    expect(events).toContainEqual(expect.objectContaining({ t: 'reactionUsed', reaction: 'counterspell', who: enemy }));
    expect(events.find((e) => e.t === 'roll')).toMatchObject({
      roll: { who: actor, kind: 'save', target: { kind: 'DC', value: dc } },
    });
  });
  it('maximizes Channel Divinity healing automatically without per-spell variants', () => {
    const { hero, state, begin, act } = arena('cleric', 18, 'lifeDomain');
    hero.features.push('supremeHealing');
    hero.actions.push('divineSpark');
    hero.hp.current = 1;
    hero.resources.channelDivinity = { max: 4, current: 4 };
    begin();
    state.rng.bias = 'min';
    act('divineSpark', self);
    expect(hero.hp.current).toBe(1 + 4 * 8 + 5);
    for (const id of ['cureWounds', 'healingWord', 'divineSpark', 'regenerate', 'massCureWounds'])
      expect(content.actions[id]?.variants?.some((v) => v.id === 'supremeHealing')).not.toBe(true);
  });
  it('replaces this caster’s previous Foresight and grants advantage on Initiative', () => {
    const { hero, foe, slots, begin, act, state } = arena('wizard');
    foe.faction = hero.faction;
    hero.actions.push('foresight');
    slots(0, 0, 0, 0, 0, 0, 0, 0, 2);
    begin();
    act('foresight', target);
    expect(foe.statuses.some((s) => s.statusId === 'foresight')).toBe(true);
    begin();
    act('foresight', self);
    expect(foe.statuses.some((s) => s.statusId === 'foresight')).toBe(false);
    expect(d20Test(state, { who: actor, kind: 'initiative', ability: 'dex' }, content).mode).toBe('advantage');
    delete state.combat;
    state.mode = 'exploration';
    const events: GameEvent[] = [];
    startCombat(state, { participants: [actor], surprised: [actor] }, content, events);
    expect(events.find((e) => e.t === 'combatStarted')).toMatchObject({ surprise: [actor] });
    expect(events.find((e) => e.t === 'roll')).toMatchObject({ roll: { kind: 'initiative', mode: 'normal' } });
  });
  it('requires a bow or crossbow and allows casting Swift Quiver without firing', () => {
    const { hero, begin, act, slots, reasons } = arena('ranger');
    hero.actions.push('swiftQuiver');
    slots(0, 0, 0, 0, 1);
    begin();
    const bow = need(hero.equipment.ranged);
    delete hero.equipment.ranged;
    expect(reasons('swiftQuiver', {}, { variant: 'hold' })).not.toEqual([]);
    hero.equipment.ranged = bow;
    expect(act('swiftQuiver', {}, { variant: 'hold' }).some((e) => e.t === 'roll')).toBe(false);
    expect(hero.concentration?.actionId).toBe('swiftQuiver');
    begin();
    expect(act('swiftQuiverShots', target).filter((e) => e.t === 'roll')).toHaveLength(1);
  });
  it('splits Swift Quiver shots on casting, using just one Bonus Action, then repeats on a later turn', () => {
    const { hero, foe, slots, begin, act, state, reasons } = arena('ranger');
    foe.pos.x = 10;
    state.entities.other = { ...structuredClone(foe), id: 'other', pos: { ...foe.pos, x: 12 } };
    hero.actions.push('swiftQuiver');
    slots(0, 0, 0, 0, 1);
    begin();
    state.rng.bias = 'max';
    const pair = { entities: [enemy, 'other'] };
    expect(
      act('swiftQuiver', pair)
        .filter((e) => e.t === 'damage')
        .map((e) => e.target),
    ).toEqual(pair.entities);
    expect(state.combat?.turn.bonusUsed).toBe(true);
    expect(state.combat?.turn.actionUsed).toBe(0);
    expect(reasons('swiftQuiverShots', pair)).not.toEqual([]);
    begin();
    expect(act('swiftQuiverShots', pair).filter((e) => e.t === 'roll')).toHaveLength(2);
    endConcentration(state, actor, content, []);
    expect(ownActions(state, hero, content)).not.toContain('swiftQuiverShots');
  });
  it('allows two individually aimed strikes only near the blade, and revokes commands with concentration', () => {
    const { hero, foe, slots, begin, act, state, reasons } = arena('wizard');
    hero.actions.push('bladeOfDisaster');
    foe.pos.x = 11;
    state.entities.other = { ...structuredClone(foe), id: 'other', pos: { ...foe.pos, z: 13.5 } };
    slots(0, 0, 0, 0, 0, 0, 0, 0, 1);
    begin();
    act('bladeOfDisaster', { point: foe.pos }, { variant: 'aim' });
    for (const id of [enemy, 'other'])
      expect(act('bladeOfDisasterStrike', { entities: [id] }).filter((e) => e.t === 'roll')).toHaveLength(1);
    expect(reasons('bladeOfDisasterStrike', target)).not.toEqual([]);
    begin();
    act('commandBladeOfDisaster', { point: { ...foe.pos, x: 16 } }, { variant: 'aim' });
    expect(reasons('bladeOfDisasterStrike', target)).not.toEqual([]);
    endConcentration(state, actor, content, []);
    expect(state.hazards.some((h) => h.hazard === 'bladeOfDisaster')).toBe(false);
    expect(hero.grantedActions?.some((g) => g.action === 'commandBladeOfDisaster')).toBe(false);
  });
  it.each([17, 18, 19, 20])('rolls Blade of Disaster damage from the caster on a natural %i', (face) => {
    const { hero, foe, slots, begin, act, state } = arena('wizard');
    hero.actions.push('bladeOfDisaster');
    slots(0, 0, 0, 0, 0, 0, 0, 0, 1);
    begin();
    act('bladeOfDisaster', { point: foe.pos }, { variant: 'aim' });
    const seed = need(
      Array.from({ length: 256 }, (_, i) => `blade-${i}`).find((s) => rollDie(createRng(s), 20) === face),
    );
    state.rng = createRng(seed);
    const hit = need(act('bladeOfDisasterStrike', target).find((e) => e.t === 'damage'));
    expect(hit).toMatchObject({ type: 'force', crit: face >= 18, target: enemy });
    expect(hit.parts[0]?.rolls).toHaveLength(face >= 18 ? 12 : 4);
  });
  it('strikes twice immediately and again after a legal bonus-action blade move', () => {
    const { hero, foe, slots, begin, act, state, reasons } = arena('wizard');
    hero.actions.push('bladeOfDisaster');
    slots(0, 0, 0, 0, 0, 0, 0, 0, 1);
    begin();
    state.rng.bias = 'max';
    const out = act('bladeOfDisaster', { point: foe.pos });
    expect(out.filter((e) => e.t === 'damage').map((e) => e.parts[0]?.rolls.length)).toEqual([12, 12]);
    expect(reasons('commandBladeOfDisaster', { point: foe.pos })).not.toEqual([]);
    begin();
    foe.pos.x = 11;
    expect(reasons('commandBladeOfDisaster', { point: { ...foe.pos, x: 17 } })).not.toEqual([]);
    expect(act('commandBladeOfDisaster', { point: foe.pos }).filter((e) => e.t === 'roll')).toHaveLength(2);
    expect(state.hazards.find((h) => h.hazard === 'bladeOfDisaster')?.center).toEqual(foe.pos);
  });
});
