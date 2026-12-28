import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  type ContentBundle,
  effectiveAction,
  evaluateDc,
  isGameState,
  type LevelUpChoice,
  levelUp,
  ownActions,
  queries,
  reactionsOf,
} from '../src';
import { duelContent, duelMap, duelState, fighter, v } from './fixtures/duel';

const path = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(path);
const content: ContentBundle = loadBundle([...PUBLIC_PACKS, 'extended-2024']);
Object.assign(content.creatures, duelContent().creatures);
const map = duelMap();
function setup(classId: string, level: number, subclassId?: string) {
  const c = fighter('hero', 'duel.fighter', v(4, 0, 2), { classes: [{ classId, level, subclassId }], features: [] });
  const s = duelState([c], content);
  delete s.combat;
  s.mode = 'exploration';
  s.xp = 34000;
  const run = (choice?: LevelUpChoice) => applyCommand(s, { t: 'levelUp', actor: c.id, choice }, content, map);
  const up = (choice?: LevelUpChoice) => {
    const result = run(choice);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    const hero = result.state.entities.hero;
    if (!hero) throw Error('missing hero');
    expect(isGameState(result.state)).toBe(true);
    return { hero, state: result.state, events: result.events };
  };
  return { c, s, run, up };
}

describe('runtime level choices', () => {
  it('levels all shipped subclass paths through 16 with legacy no-choice commands', () => {
    for (const sub of Object.values(content.subclasses)) {
      let { s } = setup(sub.classId, 3, sub.id);
      s.xp = 195000;
      for (let level = 4; level <= 16; level++) {
        const result = applyCommand(s, { t: 'levelUp', actor: 'hero' }, content, map);
        if (!result.ok) throw Error(`${sub.id} ${level}: ${JSON.stringify(result.reasons)}`);
        s = result.state;
        const hero = s.entities.hero;
        expect(hero?.classes[0]?.level).toBe(level);
        expect(new Set(hero?.features).size).toBe(hero?.features.length);
        expect(hero?.hp.current).toBe(hero?.hp.max);
        expect(isGameState(s)).toBe(true);
      }
    }
  });
  it('applies earned levels at campaign results without reopening the game or advancing below the next XP threshold', () => {
    const { s, up } = setup('fighter', 15);
    s.mode = 'ended';
    s.xp = 224999;
    const { state, hero } = up({ asiBonuses: { dex: 2 } });
    expect(state.mode).toBe('ended');
    expect(hero.classes[0]?.level).toBe(16);
    expect(applyCommand(state, { t: 'levelUp', actor: 'hero' }, content, map).ok).toBe(false);
  });
  it('records both new wizard spells but only prepares up to the daily limit', () => {
    const { c, up } = setup('wizard', 6);
    c.spellbook = [
      'magicMissile',
      'web',
      'burningHands',
      'shield',
      'counterspell',
      'haste',
      'slow',
      'fireball',
      'sleep',
      'lightningBolt',
    ];
    c.preparedSpells = [...c.spellbook];
    const { hero } = up({ spells: ['wallOfFire', 'iceStorm'] });
    expect(hero.spellbook).toHaveLength(12);
    expect(hero.preparedSpells).toHaveLength(11);
    expect(hero.actions).toContain('wallOfFire');
    expect(hero.actions).not.toContain('iceStorm');
  });
  it('migrates a legacy wizard without resurrecting unprepared spells from its template', () => {
    const { c, up } = setup('wizard', 6);
    c.actions.push(
      'fireBolt',
      'magicMissile',
      'web',
      'burningHands',
      'haste',
      'slow',
      'fireball',
      'sleep',
      'lightningBolt',
      'grease',
      'mistyStep',
    );
    c.reactions.push('shield');
    const base = content.creatures[c.templateId];
    if (!base) throw Error('missing template');
    c.templateId = 'legacyWizard';
    content.creatures.legacyWizard = { ...base, id: c.templateId, actions: c.actions, reactions: c.reactions };
    try {
      const { hero, state } = up({ spells: ['wallOfFire', 'iceStorm'] });
      expect(hero.spellbook).toHaveLength(13);
      expect(hero.preparedSpells).toHaveLength(11);
      expect(hero.spellbook).not.toContain('fireBolt');
      expect(ownActions(state, hero, content)).toContain('fireBolt');
      expect(ownActions(state, hero, content)).not.toContain('iceStorm');
      expect(reactionsOf(state, hero, content)).not.toContain('shield');
    } finally {
      delete content.creatures.legacyWizard;
    }
  });
  it('resolves subclass study choices at level 3 without auto-preparing book gifts', () => {
    const fighter = setup('fighter', 2);
    expect(fighter.up({ subclassId: 'battleMaster', skills: ['survival'] }).hero.proficiencies.skills.survival).toBe(1);
    const wizard = setup('wizard', 2);
    expect(wizard.run({ subclassId: 'evoker', savantSpells: ['web', 'grease'] }).ok).toBe(false);
    const { hero, state } = wizard.up({
      subclassId: 'evoker',
      savantSpells: ['magicMissile', 'shatter'],
      spells: ['web', 'grease'],
    });
    expect(hero.spellbook).toEqual(expect.arrayContaining(['magicMissile', 'shatter', 'web', 'grease']));
    expect(ownActions(state, hero, content)).not.toContain('shatter');
  });
  it('handles level 2 invocations and separates level 4 cantrip and spell budgets', () => {
    const lock = setup('warlock', 1);
    expect(lock.up({ invocationIds: ['repellingBlast', 'agonizingBlast'] }).hero.features).toContain('repellingBlast');
    const wiz = setup('wizard', 3);
    expect(wiz.run({ cantrips: ['fireBolt', 'rayOfFrost'] }).ok).toBe(false);
    expect(wiz.run({ spells: ['fireball'] }).ok).toBe(false);
    const { hero } = wiz.up({ cantrips: ['fireBolt'], spells: ['web', 'shield'] });
    expect(hero.actions).toEqual(expect.arrayContaining(['fireBolt', 'web']));
    expect(hero.reactions).toContain('shield');
  });
  it('applies ASI retroactively to CON, retains damage, and reports total HP growth', () => {
    const { c, up } = setup('fighter', 3);
    c.hp.current -= 5;
    const { hero, events } = up({ featId: 'asi', asiBonuses: { con: 2 } });
    expect(hero.abilities.con).toBe(16);
    expect(hero.hp.max).toBe(c.hp.max + 12);
    expect(hero.hp.current).toBe(hero.hp.max - 5);
    expect(events).toContainEqual(expect.objectContaining({ t: 'levelUp', level: 4, hp: 12 }));
    expect(c.abilities.con).toBe(14);
  });
  it('allows the Fighter bonus feat and only applies feat ability modifiers once', () => {
    const { hero, state } = setup('fighter', 5).up({ featId: 'sharpshooter', featAbility: 'dex' });
    expect(queries.abilityScore(state, hero.id, content, 'dex')).toBe(15);
    const { c, up } = setup('rogue', 7);
    expect(up({ featId: 'tough' }).hero.hp.max).toBe(c.hp.max + 7 + 16);
  });
  it('rejects invalid distributions, prerequisites, duplicate feats, and off-level picks before mutation or rolling', () => {
    const { c, s, run } = setup('fighter', 5);
    c.features.push('alert');
    c.abilities.str = 19;
    for (const choice of [
      { featId: 'alert' },
      { featId: 'warCaster' },
      { asiBonuses: { str: 2 } },
      { asiBonuses: { dex: 1 } },
      { featId: 'tough', asiBonuses: { con: 2 } },
    ])
      expect(run(choice).ok).toBe(false);
    expect(setup('rogue', 5).run({ featId: 'tough' }).ok).toBe(false);
    const before = JSON.stringify(s);
    expect(() =>
      levelUp(
        { s, content, map, out: [] },
        { t: 'levelUp', actor: c.id, hpMode: 'roll', choice: { asiBonuses: { dex: 1, str: 2 } } },
      ),
    ).toThrow('notKnown');
    expect(JSON.stringify(s)).toBe(before);
  });
  it('retains the chosen mental ability for a noncaster and grants only the selected resilient save', () => {
    const fighter = setup('fighter', 3);
    fighter.c.abilities.cha = 17;
    const { state, hero } = fighter.up({ featId: 'telekinetic', featAbility: 'cha' });
    const res = content.actions.telekineticShove?.resolution;
    if (res?.kind !== 'save') throw Error('missing shove save');
    expect(evaluateDc(res.dc, { state, content, roles: { self: hero.id } })).toBe(14);
    const rogue = setup('rogue', 3);
    rogue.c.proficiencies.saves = ['int', 'dex'];
    const r = rogue.up({ featId: 'resilient', featAbility: 'wis' });
    expect(r.hero.proficiencies.saves).toEqual(['int', 'dex', 'wis']);
    expect(r.hero.resilientAbility).toBe('wis');
  });
  it('upgrades only proficient, non-expert Rogue skills', () => {
    const { c, run, up } = setup('rogue', 5);
    c.proficiencies.skills = { stealth: 2, perception: 1, insight: 1 };
    for (const id of ['stealth', 'athletics', 'insight'])
      expect(run({ expertiseSkills: [id, 'insight'] }).ok).toBe(false);
    expect(up({ expertiseSkills: ['perception', 'insight'] }).hero.proficiencies.skills).toEqual({
      stealth: 2,
      perception: 2,
      insight: 2,
    });
  });
  it('resolves L7 orders and automatic subclass grants alongside class choices', () => {
    const { hero } = setup('cleric', 6, 'lifeDomain').up({
      blessedStrikesId: 'potentSpellcastingCleric',
      spells: ['banishment'],
    });
    expect(hero.features).toContain('potentSpellcastingCleric');
    expect(hero.actions).toEqual(expect.arrayContaining(['deathWard', 'guardianOfFaith', 'banishment']));
    expect(setup('druid', 6).up({ elementalFuryId: 'primalStrike' }).hero.features).toContain('primalStrike');
    expect(setup('druid', 6).run({ blessedStrikesId: 'divineStrike' }).ok).toBe(false);
  });
  it('adds two Battle Master maneuvers and preserves spent dice; a Champion must take a distinct style', () => {
    const bm = setup('fighter', 6, 'battleMaster');
    bm.c.resources.superiorityDice = { current: 1, max: 4 };
    const { hero, state } = bm.up({ maneuverIds: ['maneuverParry', 'maneuverRally'] });
    expect(hero.resources.superiorityDice).toEqual({ current: 2, max: 5 });
    expect(ownActions(state, hero, content)).toContain('rally');
    expect(reactionsOf(state, hero, content)).toContain('maneuverParry');
    const champ = setup('fighter', 6, 'champion');
    champ.c.features.push('defense');
    expect(champ.run({ secondFightingStyleId: 'defense' }).ok).toBe(false);
    expect(champ.up({ secondFightingStyleId: 'archery' }).hero.features).toContain('archery');
  });
  it('keeps discoveries separate, supports reaction-only spells and caps circles at actual slots', () => {
    const { run, up } = setup('bard', 5, 'lore');
    expect(run({ magicalDiscoveriesSpells: ['wallOfFire'] }).ok).toBe(false);
    expect(run({ spells: ['shatter'], magicalDiscoveriesSpells: ['shatter'] }).ok).toBe(false);
    const { hero } = up({ spells: ['shatter'], magicalDiscoveriesSpells: ['counterspell', 'fireball'] });
    expect(hero.actions).toEqual(expect.arrayContaining(['fireball', 'shatter']));
    expect(hero.reactions).toContain('counterspell');
  });
  it('guards invocation prerequisites and does not stack extended and core level-7 picks', () => {
    const lock = setup('warlock', 4);
    expect(lock.run({ invocationIds: ['eldritchSmite', 'agonizingBlast'] }).ok).toBe(false);
    expect(lock.run({ invocationIds: ['whispersOfTheGrave', 'agonizingBlast'] }).ok).toBe(false);
    expect(lock.up({ invocationIds: ['eldritchSmite', 'pactOfTheBlade'] }).hero.features).toContain('eldritchSmite');
    const l9 = setup('warlock', 8);
    l9.s.xp = 48000;
    expect(l9.run({ invocationIds: ['lifedrinker'] }).ok).toBe(false);
    l9.c.features.push('pactOfTheBlade');
    expect(l9.up({ invocationIds: ['lifedrinker'] }).hero.features).toContain('lifedrinker');
    const eye = l9.up({ invocationIds: ['visionsOfDistantRealms'] });
    expect(ownActions(eye.state, eye.hero, content)).toContain('arcaneEye');
    const spell = content.actions.arcaneEye;
    if (!spell) throw Error('Missing arcane eye');
    expect(effectiveAction(spell, {}, eye.hero).costs).toEqual([]);
    const l7 = setup('warlock', 6);
    expect(l7.run({ invocationIds: ['whispersOfTheGrave', 'agonizingBlast'] }).ok).toBe(false);
    expect(l7.up({ invocationIds: ['whispersOfTheGrave'] }).hero.features).not.toContain('agonizingBlast');
  });
});

describe('runtime slot progression', () => {
  it('carries spent pact slots across a change of circle until a short rest', () => {
    const { c, up } = setup('warlock', 6, 'fiend');
    c.resources.spellSlot = { byLevelMax: [0, 0, 2], byLevel: [0, 0, 1], current: 1, max: 2 };
    const { hero, state } = up({ spells: ['blight'] });
    expect(hero.resources.spellSlot).toEqual({ byLevelMax: [0, 0, 0, 2], byLevel: [0, 0, 0, 1], current: 1, max: 2 });
    const rested = applyCommand(state, { t: 'rest', kind: 'short' }, content, map);
    expect(rested.ok && rested.state.entities.hero?.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 2]);
  });
  it('reconstructs legacy maxima, opens fourth circle, rejects non-class spells and supports no-choice commands', () => {
    const { c, up, run } = setup('wizard', 6);
    c.resources.spellSlot = { byLevel: [2, 3, 1], current: 6, max: 10 };
    expect(run({ spells: ['deathWard'] }).ok).toBe(false);
    const { hero } = up({ spells: ['wallOfFire', 'iceStorm'] });
    expect(hero.resources.spellSlot).toEqual({ byLevelMax: [4, 3, 3, 1], byLevel: [2, 3, 1, 1], current: 7, max: 11 });
    expect(hero.actions).toContain('wallOfFire');
    expect(up().hero.actions.some((id) => content.actions[id]?.spell?.level === 4)).toBe(true);
    expect(setup('wizard', 7).up().hero.resources.spellSlot?.byLevelMax).toEqual([4, 3, 3, 2]);
    expect(setup('paladin', 6).up().hero.resources.spellSlot?.byLevelMax).toEqual([4, 3]);
    expect(setup('fighter', 6, 'eldritchKnight').up({ spells: ['web'] }).hero.resources.spellSlot?.byLevelMax).toEqual([
      4, 2,
    ]);
  });
});
