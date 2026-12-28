import {
  activeStatusIds,
  applyStatus,
  attacksPerAction,
  collectModifiers,
  compileMap,
  createInitialState,
  createRng,
  effectiveAction,
  featuresOf,
  type GameEvent,
  levelUp,
  newTurnState,
  ownActions,
  queries,
  resistanceOf,
  resolveAction,
  resourceDieEntry,
  rollDie,
  startCombat,
  type TargetSpec,
  tableEntry,
  turnStartRules,
  type ValidateOptions,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { extended2024 } from '../packs/extended-2024';
import { loadBundle, STAGE0_PACKS } from '../src';

const content = loadBundle(STAGE0_PACKS);
function need<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('Missing fixture');
  return v;
}
const scenario = need(content.scenarios['stage0-trial']);
const map = compileMap(need(content.maps[scenario.mapId]));
const initial = createInitialState({ scenario, map, content, seed: 'wave4a' });
const pos = (x: number) => ({ x, y: 0, z: 0 });
const subclasses = Object.values(content.subclasses);
function naturalRoll(natural: number) {
  for (let i = 0; i < 1000; i++) {
    const seed = `wave4a-${i}`;
    if (rollDie(createRng(seed), 20) === natural) return createRng(seed);
  }
  throw new Error(`Missing d20 seed for ${natural}`);
}
function arena(id: string, level = 18) {
  const sub = need(content.subclasses[id]);
  const s = structuredClone(initial);
  delete s.dialogue;
  s.mode = 'exploration';
  s.xp = 400000;
  const a = need(s.entities.pim);
  const b = need(s.entities.kairen);
  s.entities = { [a.id]: a, [b.id]: b };
  s.party.members = [a.id, b.id];
  s.party.leader = a.id;
  for (const [i, c] of [a, b].entries()) {
    c.pos = pos(i * 1.5);
    c.equipment = {};
    c.statuses = [];
    c.classes = [];
    c.features = [];
    c.actions = ['meleeAttack', 'unarmedStrike'];
    c.reactions = [];
    c.resources = {};
    c.hp = { max: 500, current: 500, temp: 0 };
    c.abilities = { str: 18, dex: 20, con: 16, wis: 20, int: 20, cha: 20 };
    c.reactionPolicy = Object.fromEntries(Object.keys(content.reactions).map((id) => [id, 'off']));
    delete c.spellMastery;
    delete c.mysticArcanum;
    delete c.spellbook;
    delete c.preparedSpells;
  }
  a.classes = [{ classId: sub.classId, subclassId: id, level: 16 }];
  // Start with the choices already earned through level 16, not empty feature pools.
  if (sub.classId === 'sorcerer') a.features.push(...need(content.lists.metamagicOptions).items.slice(0, 4));
  if (sub.classId === 'warlock') a.features.push(...need(content.lists.warlockInvocations).items.slice(0, 9));
  if (sub.classId === 'wizard') {
    a.spellbook = ['magicMissile', 'shatter'];
    a.preparedSpells = [...a.spellbook];
    a.actions.push('magicMissile', 'shatter');
  }
  const out: GameEvent[] = [];
  for (let n = 17; n <= level; n++) levelUp({ s, map, content, out }, { t: 'levelUp', actor: a.id });
  b.faction = 'hostile';
  b.controller = 'ai';
  // Untrained saves with a −5 modifier cannot reach the hero's DC 19.
  b.proficiencies = { saves: [], skills: {}, armor: [], weapons: [] };
  b.abilities = { str: 1, dex: 10, con: 1, int: 1, wis: 1, cha: 10 };
  s.mode = 'combat';
  s.combat = {
    round: 1,
    index: 0,
    order: [a, b].map((c, i) => ({ entityId: c.id, initiative: 15 - i, tiebreak: 0 })),
    turn: newTurnState(s, a.id, content),
  };
  function give(who = a.id) {
    if (s.combat) {
      s.combat.turn = newTurnState(s, who, content);
      s.combat.index = s.combat.order.findIndex((row) => row.entityId === who);
    }
  }
  function act(action: string, targets: TargetSpec = {}, opts: ValidateOptions = {}, actor = a.id) {
    expect(validateAction(s, actor, action, targets, opts, content).reasons, action).toEqual([]);
    const events: GameEvent[] = [];
    resolveAction(s, { t: 'useAction', actor, action, targets, ...opts }, content, undefined, events);
    expect(s.pendingReaction, action).toBeUndefined();
    return events;
  }
  function arm() {
    s.items.rapier = { id: 'rapier', defId: 'rapier' };
    a.equipment.mainHand = 'rapier';
  }
  const enemy = { entities: [b.id] };
  const ctx = { state: s, content, roles: { self: a.id } };
  return { s, a, b, act, enemy, give, arm, out, ctx };
}
const capstones: Record<string, string> = {
  lightDomain: 'coronaOfLight',
  warDomain: 'avatarOfBattle',
  trickeryDomain: 'improvedDuplicity',
  lifeDomain: 'supremeHealing',
  champion: 'survivor',
  battleMaster: 'improvedCombatSuperiority',
  eldritchKnight: 'improvedWarMagic',
  psiWarrior: 'telekineticMaster',
  elements: 'elementalEpitome',
  mercy: 'handOfUltimateMercy',
  shadow: 'cloakOfShadows',
  openHand: 'quiveringPalm',
  assassin: 'deathStrike',
  thief: 'thiefsReflexes',
  arcaneTrickster: 'spellThief',
  soulknife: 'rendMind',
  aberrant: 'warpingImplosion',
  wildMagic: 'tamedSurge',
  clockwork: 'clockworkCavalcade',
  draconic: 'dragonCompanion',
};
describe('Wave 4A: all 49 subclasses through actual level-up commands', () => {
  it('covers the entire roster', () => expect(subclasses).toHaveLength(49));
  for (const level of [17, 18])
    it.each(subclasses)(`$classId / $id → ${level}`, ({ classId, id, levels }) => {
      const { s, a, out, ctx } = arena(id, level);
      const features = featuresOf(a, content);
      expect(out.filter((e) => e.t === 'levelUp').map((e) => e.level)).toEqual(level === 17 ? [17] : [17, 18]);
      expect(a.classes).toEqual([{ classId, subclassId: id, level }]);
      for (const row of levels.filter((l) => l.level <= level))
        for (const g of row.grants ?? []) {
          if ('feature' in g) {
            expect(features).toContain(g.feature);
            expect(content.features[g.feature]).toBeDefined();
          }
          if ('action' in g) expect(ownActions(s, a, content)).toContain(g.action);
        }
      const rows = levels.map((row) => row.level);
      expect(rows).toEqual([...new Set(rows)].sort((a, b) => a - b));
      const cap = capstones[id];
      if (cap) expect(features.includes(cap)).toBe(level === 18 || !['fighter', 'sorcerer'].includes(classId));
      if (['wizard', 'bard', 'sorcerer', 'cleric', 'druid'].includes(classId))
        expect(a.resources.spellSlot?.byLevelMax?.[8]).toBe(1);
      if (['paladin', 'ranger'].includes(classId)) expect(a.resources.spellSlot?.byLevelMax?.[4]).toBe(1);
      if (classId === 'ranger') expect(features.includes('feralSenses')).toBe(level === 18);
      if (classId === 'druid') {
        expect(features.includes('beastSpells')).toBe(level === 18);
        expect(a.resources.wildShape?.max).toBe(4);
      }
      if (classId === 'sorcerer')
        expect(features.filter((f) => content.lists.metamagicOptions?.items.includes(f))).toHaveLength(6);
      if (classId === 'monk')
        expect(tableEntry({ table: 'martialArtsDie', by: { classLevel: classId } }, ctx)).toBe('1d12');
      if (id === 'worldTree')
        expect(tableEntry({ table: 'treeVitalityDice', by: { classLevel: classId } }, ctx)).toBe('4d6');
      if (id === 'zealot') expect(a.resources.zealotDice?.max).toBe(7);
      if (id === 'soulknife' || id === 'psiWarrior') {
        expect(a.resources.psionicDice?.max).toBe(12);
        expect(resourceDieEntry('psionicDice', ctx)).toBe('1d12');
      }
      if (classId === 'barbarian')
        expect(tableEntry({ table: 'rageDamage', by: { classLevel: classId } }, ctx)).toBe(4);
      if (classId === 'bard') expect(resourceDieEntry('bardicInspiration', ctx)).toBe('1d12');
      if (classId === 'warlock') {
        expect(content.actions[need(a.mysticArcanum?.[9])]?.spell?.level).toBe(9);
        expect(a.resources.mysticArcanum9?.current).toBe(1);
        expect(features.filter((f) => content.lists.warlockInvocations?.items.includes(f))).toHaveLength(
          level === 18 ? 10 : 9,
        );
      }
      if (classId === 'wizard')
        expect(a.spellMastery).toEqual(level === 18 ? { 1: 'magicMissile', 2: 'shatter' } : undefined);
      if (id === 'abjurer') expect(a.resources.arcaneWard?.max).toBe(level * 2 + 5);
      if (id === 'battleMaster') {
        expect(a.resources.superiorityDice?.max).toBe(6);
        expect(resourceDieEntry('superiorityDice', ctx)).toBe(level === 17 ? 'd10' : 'd12');
      }
      if (classId === 'bard') expect(features.includes('superiorInspiration')).toBe(level === 18);
      if (classId === 'barbarian') expect(features.includes('indomitableMight')).toBe(level === 18);
      if (classId === 'paladin') expect(features.includes('auraExpansion')).toBe(level === 18);
      if (classId === 'rogue') expect(features.includes('elusive')).toBe(level === 18);
      if (classId === 'fighter') expect(a.resources.actionSurge?.max).toBe(2);
      if (id === 'land') expect(tableEntry({ table: 'landsAidDice', by: { classLevel: classId } }, ctx)).toBe('4d6');
    });
});

describe('Senior powers in combat', () => {
  it.each([
    ['oathOfDevotion', 'flameStrike'],
    ['oathOfGlory', 'legendLore'],
    ['oathOfGlory', 'yolandesRegalPresence'],
    ['oathOfTheAncients', 'communeWithNature'],
    ['oathOfTheAncients', 'treeStride'],
    ['oathOfVengeance', 'holdMonster'],
    ['oathOfVengeance', 'scrying'],
    ['feyWanderer', 'mislead'],
    ['gloomStalker', 'seeming'],
  ])('%s receives %s at level 17', (id, spell) => {
    const { a, s } = arena(id, 17);
    expect(ownActions(s, a, content)).toContain(spell);
    expect(content.actions[spell]?.spell?.level).toBe(5);
  });
  it('uses the level 18 superiority die in an actual maneuver', () => {
    const r = arena('battleMaster');
    r.arm();
    r.a.features.push('maneuverTripAttack');
    r.s.rng = naturalRoll(17);
    // Relentless replaces only the first maneuver of the turn with a free d8.
    const free = r.act('tripAttack', r.enemy).find((e) => e.t === 'damage');
    expect(free?.parts.map((p) => p.dice)).toEqual(['1d8', '1d8']);
    expect(r.a.resources.superiorityDice?.current).toBe(6);
    r.s.rng = naturalRoll(17);
    const damage = r.act('tripAttack', r.enemy).find((e) => e.t === 'damage');
    expect(damage?.parts.map((p) => p.dice)).toContain('1d12');
    expect(r.a.resources.superiorityDice?.current).toBe(5);
  });
  it('extends passive paladin auras only from L18 and scales the trained companion', () => {
    for (const level of [17, 18]) {
      const { s, a, b } = arena('oathOfTheAncients', level);
      b.faction = a.faction;
      b.pos = pos(7);
      expect(resistanceOf(s, b.id, 'psychic', content).resist).toBe(level === 18);
      b.pos = pos(12);
      expect(resistanceOf(s, b.id, 'psychic', content).resist).toBe(false);
      const glory = arena('oathOfGlory', level);
      glory.b.faction = glory.a.faction;
      glory.b.pos = pos(9);
      expect(collectModifiers(glory.s, glory.b.id, content).some((m) => m.source.auraId === 'auraOfAlacrity')).toBe(
        level === 18,
      );
      const r = arena('beastMaster', level);
      r.a.abilities.wis = level === 17 ? 16 : 20;
      r.act('summonTrainedBeast', { point: pos(-1.5) });
      const beast = need(Object.values(r.s.entities).find((x) => x.summon));
      expect(beast.hp.max).toBe(level === 18 ? 95 : 90);
      expect(queries.ac(r.s, beast.id, content)).toBe(level === 18 ? 18 : 16);
    }
  });
  it('projects Corona only onto matching saves; Avatar resists physical but not force damage', () => {
    const { s, a, b, act, give, enemy } = arena('lightDomain');
    act('coronaOfLight');
    const affects = (action: string) =>
      collectModifiers(s, b.id, content, { event: { action } }).some(
        ({ mod }) => mod.m === 'rollMode' && mod.mode === 'disadvantage' && mod.on.roll === 'save',
      );
    expect(affects('fireball')).toBe(true);
    expect(affects('sacredFlame')).toBe(true);
    expect(affects('shatter')).toBe(false);
    give();
    a.actions.push('sacredFlame');
    expect(act('sacredFlame', enemy).find((e) => e.t === 'roll' && e.roll.kind === 'save')).toMatchObject({
      roll: { mode: 'disadvantage' },
    });
    b.pos = pos(21);
    expect(affects('fireball')).toBe(false);
    const war = arena('warDomain');
    expect(resistanceOf(war.s, war.a.id, 'slashing', content).resist).toBe(true);
    expect(resistanceOf(war.s, war.a.id, 'force', content).resist).toBe(false);
  });
  it('ends Duplicity with exactly one healing grant', () => {
    const { a, b, act, enemy, s } = arena('trickeryDomain', 17);
    b.faction = a.faction;
    b.hp.current = 1;
    b.pos = pos(9);
    act('invokeDuplicity', { point: pos(8) });
    expect(
      collectModifiers(s, b.id, content, { roles: { attacker: a.id } }).some(
        (m) => m.mod.m === 'rollMode' && m.mod.mode === 'advantage' && m.mod.on.roll === 'attack',
      ),
    ).toBe(true);
    act('dismissDuplicity');
    act('duplicityHealing', enemy);
    expect(b.hp.current).toBe(18);
    expect(a.grantedActions?.some((g) => g.action === 'duplicityHealing')).toBe(false);
  });
  it('regenerates when bloodied and gives a thief just one extra turn', () => {
    const c = arena('champion');
    c.a.hp.current = 10;
    turnStartRules(c.s, c.a.id, content, undefined, c.out);
    expect(c.a.hp.current).toBe(18);
    const r = arena('thief');
    const fresh = { ...r.s, mode: 'exploration' as const };
    delete fresh.combat;
    startCombat(fresh, { participants: [r.a.id, r.b.id] }, content, r.out);
    const combat = need(fresh.combat as typeof r.s.combat);
    const slots = combat.order.filter((row) => row.entityId === r.a.id);
    expect(slots).toHaveLength(2);
    expect(slots[1]).toMatchObject({ thiefReflexesSlot: true, initiative: need(slots[0]).initiative - 10 });
    expect(combat.extraTurns).toBeUndefined();
  });
  it('casting normally does not grant a free War Magic strike; telekinesis restrains using INT', () => {
    const r = arena('eldritchKnight');
    r.a.actions.push('magicMissile');
    r.act('magicMissile', r.enemy, { slotLevel: 1 });
    expect(r.s.combat?.turn.actionUsed).toBe(1);
    expect(r.a.grantedActions ?? []).not.toContainEqual(expect.objectContaining({ action: 'warMagicStrike' }));
    const p = arena('psiWarrior');
    p.b.pos = pos(7);
    p.act('telekineticMaster', p.enemy);
    expect(p.b.pos.x).toBeLessThan(7);
    expect(activeStatusIds(p.b, content)).toContain('restrained');
    p.arm();
    expect(p.act('masterStrike', p.enemy).some((e) => e.t === 'roll' && e.roll.kind === 'attack')).toBe(true);
    expect(p.a.resources.telekineticMaster?.current).toBe(0);
    p.give();
    p.act('telekineticMaster', p.enemy, { variant: 'repeat' });
    expect(p.a.resources.psionicDice?.current).toBe(11);
  });
  it('revives a dead, not merely downed, ally within 24 hours for 5 Focus', () => {
    const { a, b, act, enemy, s } = arena('mercy');
    b.faction = a.faction;
    b.hp.current = 0;
    const eligible = () => validateAction(s, a.id, 'handOfUltimateMercy', enemy, {}, content).ok;
    b.life.state = 'downed';
    expect(eligible()).toBe(false);
    b.life.state = 'dead';
    b.life.deadRounds = 14401;
    expect(eligible()).toBe(false);
    b.life.deadRounds = 14400;
    const conditions = ['blinded', 'deafened', 'paralyzed', 'poisoned', 'stunned'];
    for (const id of conditions) applyStatus(s, b.id, id, { sourceId: a.id, duration: 'permanent' }, content, []);
    s.rng.bias = 'max';
    const before = need(a.resources.focus).current;
    act('handOfUltimateMercy', enemy);
    expect(b.hp.current).toBe(45);
    expect(b.life.state).toBe('alive');
    for (const id of conditions) expect(activeStatusIds(b, content)).not.toContain(id);
    expect(a.resources.focus?.current).toBe(before - 5);
  });
  it('allows only one elemental resistance at a time; the cloak grants three free blows', () => {
    const e = arena('elements');
    e.act('elementalAttunement');
    e.act('elementalEpitome', {}, { variant: 'cold' });
    expect(resistanceOf(e.s, e.a.id, 'cold', content).resist).toBe(true);
    expect(resistanceOf(e.s, e.a.id, 'fire', content).resist).toBe(false);
    e.s.rng = createRng('hit');
    const damage = e.act('unarmedStrike', e.enemy).filter((x) => x.t === 'damage');
    expect(damage.flatMap((d) => d.parts.map((p) => p.dice))).toEqual(['1d12', '1d12']);
    expect(damage.every((d) => d.type === damage[0]?.type && d.type !== 'cold')).toBe(true);
    const r = arena('shadow');
    r.s.hazards.push({ id: 'dark', hazard: 'darkness', center: r.a.pos, radius: 3 });
    r.act('cloakOfShadows');
    expect(activeStatusIds(r.a, content)).toContain('invisible');
    const before = r.a.resources.focus?.current;
    expect(r.act('shadowFlurry', r.enemy).filter((x) => x.t === 'roll' && x.roll.kind === 'attack')).toHaveLength(3);
    expect(r.a.resources.focus?.current).toBe(before);
  });
  it('interrupts a targeted spell and learns the exact action', () => {
    const { s, a, b, give, act } = arena('arcaneTrickster');
    a.reactionPolicy.spellThief = 'auto';
    a.actions = a.actions.filter((id) => id !== 'magicMissile');
    b.classes = [{ classId: 'wizard', level: 17 }];
    b.actions.push('magicMissile');
    b.resources.spellSlot = { max: 1, current: 1, byLevel: [1] };
    give(b.id);
    const hp = a.hp.current;
    act('magicMissile', { entities: [a.id] }, { slotLevel: 1 }, b.id);
    expect(a.hp.current).toBe(hp);
    expect(s.entities[a.id]?.grantedActions?.map((g) => g.action)).toEqual(['magicMissile']);
    give();
    const before = need(a.resources.spellSlot).current;
    act('magicMissile', { entities: [b.id] }, { slotLevel: 1 });
    expect(a.resources.spellSlot?.current).toBe(before - 1);
    expect(b.hp.current).toBeLessThan(500);
  });
  it('doubles the opening Sneak Attack packet only and can stun with Psychic Blades', () => {
    const r = arena('assassin');
    r.arm();
    // The victim has already acted. Invisibility independently enables Sneak Attack.
    applyStatus(r.s, r.a.id, 'invisible', { sourceId: r.a.id, duration: 'permanent' }, content, []);
    r.s.rng = createRng('hit');
    const events = r.act('meleeAttack', r.enemy);
    expect(events.some((e) => e.t === 'roll' && e.roll.kind === 'save')).toBe(true);
    const hits = events.filter((e) => e.t === 'damage');
    expect(hits.flatMap((h) => h.parts.map((p) => p.dice))).toContain('9d6');
    expect(hits.every((h) => h.resisted !== 'vulnerable')).toBe(true);
    for (const h of hits)
      expect(h.amount).toBe(2 * h.parts.reduce((n, p) => n + p.bonus + p.rolls.reduce((x, y) => x + y, 0), 0));
    expect(activeStatusIds(r.b, content)).not.toContain('deathStrike');
    const k = arena('soulknife');
    k.b.pos = pos(4);
    k.a.reactionPolicy.rendMind = 'auto';
    applyStatus(k.s, k.a.id, 'invisible', { sourceId: k.a.id, duration: 'permanent' }, content, []);
    k.s.rng = createRng('hit');
    const damage = k.act('psychicBlades', k.enemy).filter((e) => e.t === 'damage');
    expect(damage.some((e) => e.type === 'psychic' && e.parts.some((p) => p.dice === '9d6'))).toBe(true);
    expect(activeStatusIds(k.b, content)).toContain('stunned');
    expect(k.a.resources.rendMind?.current).toBe(0);
  });
  it('resolves an implosion at the departure point, splits 100 HP, and chooses a surge after casting', () => {
    const r = arena('aberrant');
    r.b.pos = pos(6);
    r.b.faction = r.a.faction;
    for (const point of [r.b.pos, pos(40)])
      expect(validateAction(r.s, r.a.id, 'warpingImplosion', { point }, {}, content).ok).toBe(false);
    r.act('warpingImplosion', { point: pos(-12) });
    expect(r.b.pos.x).toBeLessThan(6);
    expect(r.b.hp.current).toBeLessThan(500);
    expect(r.a.pos.x).toBe(-12);
    const hp = r.b.hp.current;
    r.give();
    r.act('warpingImplosion', { point: pos(5) }, { variant: 'repeat' });
    expect(r.b.hp.current).toBe(hp);
    expect(r.a.resources.sorceryPoints?.current).toBe(13);
    const c = arena('clockwork');
    c.b.faction = c.a.faction;
    c.a.hp.current = c.b.hp.current = 1;
    applyStatus(c.s, c.b.id, 'hex', { sourceId: c.a.id, duration: 'permanent' }, content, []);
    c.act('clockworkCavalcade', { entities: [c.a.id, c.b.id], healing: { [c.a.id]: 30, [c.b.id]: 70 } });
    expect(activeStatusIds(c.b, content)).not.toContain('hex');
    expect([c.a.hp.current, c.b.hp.current]).toEqual([31, 71]);
    const w = arena('wildMagic');
    w.a.actions.push('magicMissile');
    w.act('magicMissile', w.enemy, { slotLevel: 1 });
    w.act('tamedSurge', {}, { variant: 'guard' });
    expect(w.a.hp.temp).toBe(10);
  });
});

it.each(['adultGoldDragon', 'ironGolem', 'stormGiant'])(
  'True Polymorph: %s grants its attack and stat block',
  (form) => {
    const { s, a, act, give, enemy } = arena('evoker');
    a.actions.push('truePolymorph');
    act('truePolymorph', { entities: [a.id] }, { variant: form, slotLevel: 9 });
    const profile = need(content.creatures[`poly${form[0]?.toUpperCase()}${form.slice(1)}`]);
    const attack = need(profile.actions?.[0]);
    expect(a.hp.temp).toBe(profile.hp.max);
    expect(ownActions(s, a, content)).toContain(attack);
    expect(attacksPerAction(s, a.id, content, attack)).toBe(form === 'adultGoldDragon' ? 3 : 2);
    give();
    s.rng = createRng('hit');
    expect(act(attack, enemy).some((e) => e.t === 'damage' && e.amount > 0)).toBe(true);
  },
);
it.each([17, 18, 19, 20])('aims the blade and rolls the force packet on a natural %i', (natural) => {
  const { s, a, act, b } = arena('evoker');
  a.actions.push('bladeOfDisaster');
  b.pos = pos(4.5);
  act('bladeOfDisaster', { point: pos(3) }, { slotLevel: 9, variant: 'aim' });
  expect(s.hazards.find((h) => h.hazard === 'bladeOfDisaster')).toMatchObject({
    center: pos(3),
    concentrationOf: a.id,
  });
  s.rng = naturalRoll(natural);
  const damage = act('bladeOfDisasterStrike', { entities: [b.id] }).find((e) => e.t === 'damage');
  expect(damage?.type).toBe('force');
  expect(damage?.crit).toBe(natural >= 18);
  expect(damage?.parts[0]?.rolls).toHaveLength(natural >= 18 ? 12 : 4);
});
it('keeps keyed RU/EN parity, metric ranges and the SRD spell loadout', () => {
  const { ru, en } = extended2024.loc;
  expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  for (const table of [ru, en])
    expect(Object.values(table).join('\n')).not.toMatch(/\d[\s-]*(?:ft\b|feet\b|foot\b|фут[а-я]*)/iu);
  for (const id of ['wizard', 'bard', 'warlock', 'cleric', 'sorcerer', 'druid'])
    expect(content.lists[`${id}Spells`]?.items.some((a) => content.actions[a]?.spell?.level === 9)).toBe(true);
  const mastery = arena('bellWarden');
  expect(effectiveAction(need(content.actions.magicMissile), {}, mastery.a).costs).toEqual([]);
});
