import {
  activeStatusIds,
  applyCommand,
  attacksPerAction,
  beginTurn,
  collectModifiers,
  compileMap,
  createInitialState,
  createRng,
  effectiveAction,
  featuresOf,
  type GameEvent,
  type GameState,
  type LevelUpChoice,
  newTurnState,
  ownActions,
  queries,
  reactionsOf,
  resolveAction,
  resolveMove,
  resourceDieEntry,
  rest,
  rollDeathSave,
  rollDie,
  sneakAttackDiceCount,
  startCombat,
  type TargetSpec,
  tableEntry,
  turnEndRules,
  turnStartRules,
  type ValidateOptions,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { extended2024 } from '../packs/extended-2024';
import { academyHall, loadBundle, STAGE0_PACKS } from '../src';

const content = loadBundle(STAGE0_PACKS);
const map = compileMap(academyHall);
const actor = 'teamA_1';
const enemy = 'teamB_1';
const target = { entities: [enemy] };
const point = (x: number) => ({ x, y: 0, z: 12 });
function need<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing arena fixture');
  return value;
}
const initial = createInitialState({
  seed: 'wave4b-49',
  content,
  map,
  scenario: {
    id: 'wave4b-49',
    mapId: academyHall.id,
    dialogues: [],
    encounters: {},
    party: [{ templateId: 'bandit', spawnId: actor, controller: 'player' }],
    npcs: [{ templateId: 'bandit', spawnId: enemy, faction: 'hostile' }],
  },
});
const avatar: Record<string, string> = {
  oathOfDevotion: 'holyNimbus',
  oathOfGlory: 'livingLegend',
  oathOfTheAncients: 'elderChampion',
  oathOfVengeance: 'avengingAngel',
};
const thirdCasters = ['eldritchKnight', 'arcaneTrickster'];
const signatures = ['haste', 'fireball'];
function advance(s: GameState, choice: LevelUpChoice = {}) {
  const r = applyCommand(s, { t: 'levelUp', actor, choice }, content, map);
  if (!r.ok) throw Error(JSON.stringify(r.reasons));
  return r.state;
}
function at18(id: string) {
  const s = structuredClone(initial);
  s.xp = 355000;
  const a = need(s.entities[actor]);
  const b = need(s.entities[enemy]);
  const { classId } = need(content.subclasses[id]);
  a.classes = [{ classId, level: 17, subclassId: id }];
  a.abilities = { str: 18, dex: 20, con: 16, wis: 20, cha: 20, int: 20 };
  a.actions = ['meleeAttack', 'unarmedStrike'];
  a.features = [];
  a.reactions = [];
  a.equipment = {};
  a.hp = { current: 200, max: 200, temp: 0 };
  a.pos = point(5);
  b.pos = point(6.5);
  b.hp = { current: 500, max: 500, temp: 0 };
  b.abilities = { str: 1, dex: 10, con: 1, wis: 1, int: 1, cha: 1 };
  b.proficiencies = { saves: [], skills: {}, weapons: [], armor: [] };
  a.reactionPolicy = Object.fromEntries(Object.keys(content.reactions).map((id) => [id, 'off']));
  if (classId === 'wizard') {
    a.spellbook = ['magicMissile', 'shatter', ...signatures];
    a.preparedSpells = [...a.spellbook];
    a.actions.push(...a.spellbook.map(String));
  }
  if (classId === 'warlock') a.features.push(...need(content.lists.warlockInvocations).items.slice(0, 9));
  if (thirdCasters.includes(id)) {
    // Eleven leveled spells already selected through L16. Exercise the next two choices separately.
    a.actions.push(
      'magicMissile',
      'burningHands',
      'sleep',
      'charmPerson',
      'blur',
      'mirrorImage',
      'mistyStep',
      'scorchingRay',
      'haste',
      'fireball',
      'fly',
    );
  }
  return advance(s);
}
function next(s: GameState) {
  const cl = need(s.entities[actor]?.classes[0]);
  const third = thirdCasters.includes(cl.subclassId ?? '');
  return advance(
    s,
    cl.level === 18
      ? { featId: 'boonOfFortitude', featAbility: 'dex', ...(third ? { spells: ['dimensionDoor'] } : {}) }
      : cl.classId === 'wizard'
        ? { signatureSpells: signatures }
        : third
          ? { spells: ['banishment'] }
          : {},
  );
}
function combat(s: GameState) {
  const a = need(s.entities[actor]);
  const b = need(s.entities[enemy]);
  startCombat(s, { participants: [actor] }, content, []);
  const reasons = (action: string, targets: TargetSpec = {}, options: ValidateOptions = {}) =>
    validateAction(s, actor, action, targets, options, content).reasons;
  function act(action: string, targets: TargetSpec = {}, options: ValidateOptions = {}) {
    expect(reasons(action, targets, options), action).toEqual([]);
    const out: GameEvent[] = [];
    resolveAction(s, { t: 'useAction', actor, action, targets, ...options }, content, undefined, out);
    expect(s.pendingReaction, action).toBeUndefined();
    return out;
  }
  function begin() {
    turnEndRules(s, actor, content, undefined, []);
    beginTurn(s, content, []);
  }
  return { s, a, b, reasons, act, begin };
}
const arena = (id: string) => combat(next(next(at18(id))));

describe('Wave 4B • all subclasses from 18 through 20', () => {
  const roster = Object.values(content.subclasses);
  it('covers the twelve classes and the original Bell Warden', () => {
    expect(roster).toHaveLength(49);
    expect(new Set(roster.map((x) => x.classId)).size).toBe(12);
    expect(content.subclasses.bellWarden).toMatchObject({ classId: 'wizard', source: 'original' });
  });
  it.each(roster)('$classId / $id keeps subclass grants and adds one Epic Boon', ({ id, classId, levels }) => {
    const before = at18(id);
    const nineteen = next(before);
    const twenty = next(nineteen);
    expect(need(before.entities[actor]).epicBoonIds ?? []).toEqual([]);
    expect(need(nineteen.entities[actor]).hp.max).toBeGreaterThan(need(before.entities[actor]).hp.max + 40);
    for (const [level, s] of [
      [19, nineteen],
      [20, twenty],
    ] as const) {
      const a = need(s.entities[actor]);
      expect(a.classes).toEqual([{ classId, subclassId: id, level }]);
      expect(a.epicBoonIds).toEqual(['boonOfFortitude']);
      expect(a.abilities.dex).toBe(21);
      const features = featuresOf(a, content);
      const actions = ownActions(s, a, content);
      for (const row of [...need(content.classes[classId]).levels, ...levels]) {
        if (row.level > level) continue;
        for (const grant of row.grants ?? []) {
          if ('feature' in grant) expect(features).toContain(grant.feature);
          if ('action' in grant) expect(actions).toContain(grant.action);
        }
      }
      const ctx = { state: s, content, roles: { self: actor } };
      if (classId === 'paladin')
        expect(actions.filter((action) => Object.values(avatar).includes(action))).toEqual(
          level === 20 ? [avatar[id]] : [],
        );
      if (classId === 'wizard') {
        expect(a.spellMastery).toEqual({ 1: 'magicMissile', 2: 'shatter' });
        expect(a.signatureSpells).toEqual(level === 20 ? signatures : undefined);
        if (level === 20)
          for (const spell of signatures)
            expect(effectiveAction(need(content.actions[spell]), { slotLevel: 3 }, a).costs).toEqual([]);
      }
      if (classId === 'fighter') expect(attacksPerAction(s, actor, content)).toBe(level === 19 ? 3 : 4);
      if (classId === 'rogue') expect(sneakAttackDiceCount(a, content)).toBe(10);
      if (id === 'zealot') {
        expect(a.resources.zealotDice?.max).toBe(level === 19 ? 8 : 9);
        expect(resourceDieEntry('zealotDice', ctx)).toBe('1d12');
      }
      if (id === 'soulknife' || id === 'psiWarrior') {
        expect(a.resources.psionicDice?.max).toBe(12);
        expect(resourceDieEntry('psionicDice', ctx)).toBe('1d12');
      }
      if (id === 'battleMaster') expect(resourceDieEntry('superiorityDice', ctx)).toBe('d12');
      if (id === 'stars') expect(tableEntry({ table: 'starDice', by: { classLevel: 'druid' } }, ctx)).toBe('2d8');
      if (id === 'abjurer') expect(a.resources.arcaneWard?.max).toBe(2 * level + 5);
      if (id === 'celestial') expect(a.resources.healingLightDice?.max).toBe(level + 1);
    }
  });
  it.each(thirdCasters)('%s learns 12 then 13 leveled spells, with one fourth-circle slot', (id) => {
    const before = at18(id);
    const slots = need(before.entities[actor]?.resources.spellSlot);
    expect(slots.byLevelMax).toEqual([4, 3, 3]);
    need(slots.byLevel)[0] = 3;
    slots.current--;
    const nineteen = next(before);
    const twenty = next(nineteen);
    const list = need(content.lists[id === 'eldritchKnight' ? 'ekSpells' : 'atSpells']);
    for (const [s, count] of [
      [nineteen, 12],
      [twenty, 13],
    ] as const) {
      const { a, act, begin, reasons } = combat(s);
      expect(a.resources.spellSlot).toMatchObject({ byLevelMax: [4, 3, 3, 1], byLevel: [3, 3, 3, 1] });
      expect(a.actions.filter((key) => list.items.includes(key))).toHaveLength(count);
      if (count === 13) expect(a.actions).toContain('banishment');
      act('dimensionDoor', { point: point(17) }, { slotLevel: 4 });
      expect(a.pos.x).toBe(17);
      expect(a.resources.spellSlot?.byLevel).toEqual([3, 3, 3, 0]);
      begin();
      expect(reasons('dimensionDoor', { point: point(5) }, { slotLevel: 4 })).not.toEqual([]);
    }
  });
  it('Bell Warden retains its chime and spends the free Signature Spell before a slot', () => {
    const { s, a, act, begin } = arena('bellWarden');
    expect(featuresOf(a, content)).toContain('grandCarillon');
    expect(ownActions(s, a, content)).toContain('resonantToll');
    for (const n of [3, 2]) {
      act('fireball', { point: point(18) }, { slotLevel: 3 });
      expect(a.usage?.['shortRest|signature:fireball']).toBe(1);
      expect(a.resources.spellSlot?.byLevel?.[2]).toBe(n);
      begin();
    }
  });
});

describe('Oath avatars', () => {
  it.each(Object.entries(avatar).filter(([id]) => id !== 'oathOfDevotion'))(
    '%s uses %s as a bonus action; only repeats cost a fifth-circle slot',
    (id, power) => {
      const { a, s, act, begin, reasons } = arena(id);
      for (const slots of [2, 1, 0]) {
        act(power);
        expect(s.combat?.turn).toMatchObject({ bonusUsed: true, actionUsed: 0 });
        expect(a.resources.spellSlot?.byLevel?.[4]).toBe(slots);
        expect(a.statuses.find((st) => st.statusId === power)?.duration).toEqual({
          rounds: power === 'elderChampion' ? 10 : 100,
        });
        begin();
      }
      expect(reasons(power)).not.toEqual([]);
      delete s.combat;
      s.mode = 'exploration';
      rest({ s, content, map, out: [] }, 'long');
      combat(s).act(power);
      expect(a.resources.spellSlot?.byLevel?.[4]).toBe(2);
    },
  );
  it.each([
    ['oathOfDevotion', 'commune', 'flameStrike'],
    ['oathOfGlory', 'legendLore', 'yolandesRegalPresence'],
    ['oathOfTheAncients', 'communeWithNature', 'treeStride'],
    ['oathOfVengeance', 'holdMonster', 'scrying'],
  ] as const)('%s always prepares exactly its two fifth-circle oath spells', (id, first, second) => {
    const grants = need(content.subclasses[id])
      .levels.filter((row) => row.level === 17)
      .flatMap((row) => row.grants ?? []);
    expect(grants).toEqual([{ action: first }, { action: second }]);
    for (const spell of [first, second]) expect(content.actions[spell]?.spell?.level).toBe(5);
  });
  it('Living Legend turns one weapon miss into a noncritical hit on your turn without a reaction', () => {
    const { a, s, act } = arena('oathOfGlory');
    act('livingLegend');
    expect(collectModifiers(s, actor, content).map((m) => m.mod)).toContainEqual({
      m: 'rollMode',
      on: { roll: 'check', ability: 'cha' },
      mode: 'advantage',
    });
    expect(reactionsOf(s, a, content)).toEqual(expect.arrayContaining(['unerringStrike', 'legendaryResolve']));
    a.reactionPolicy.unerringStrike = 'auto';
    s.items.rapier = { id: 'rapier', defId: 'rapier' };
    a.equipment.mainHand = 'rapier';
    s.rng.bias = 'min';
    for (const n of [1, 0]) {
      const events = act('meleeAttack', target);
      expect(events.filter((e) => e.t === 'reactionUsed' && e.reaction === 'unerringStrike')).toHaveLength(n);
      const hits = events.filter((e) => e.t === 'damage');
      expect(hits.length > 0).toBe(n === 1);
      expect(hits.some((e) => e.crit)).toBe(false);
    }
    expect(s.combat?.turn.reactionUsed[actor]).not.toBe(true);
  });
  it('Living Legend spends the reaction to reroll, not automatically pass, a failed save', () => {
    const { a, b, s, act } = arena('oathOfGlory');
    act('livingLegend');
    a.reactionPolicy.legendaryResolve = 'auto';
    b.classes = [{ classId: 'wizard', level: 20 }];
    b.abilities.int = 20;
    b.actions.push('shatter');
    b.resources.spellSlot = { current: 1, max: 1, byLevel: [0, 1], byLevelMax: [0, 1] };
    need(s.combat).turn = newTurnState(s, enemy, content);
    s.rng.bias = 'min';
    const events: GameEvent[] = [];
    resolveAction(
      s,
      { t: 'useAction', actor: enemy, action: 'shatter', targets: { point: point(3) }, slotLevel: 2 },
      content,
      undefined,
      events,
    );
    expect(events).toContainEqual(expect.objectContaining({ t: 'reactionUsed', reaction: 'legendaryResolve' }));
    // A second minimum roll still fails, so the full 3d8 applies.
    expect(events.find((e) => e.t === 'roll' && e.roll.who === actor)).toMatchObject({ roll: { outcome: 'failure' } });
    expect(events.find((e) => e.t === 'damage' && e.target === actor)).toMatchObject({ amount: 3 });
    expect(s.combat?.turn.reactionUsed[actor]).toBe(true);
  });
  it('Elder Champion heals at turn start, quickens a spell and weakens nearby Channel Divinity saves', () => {
    const { a, b, s, act, begin } = arena('oathOfTheAncients');
    a.hp.current = 20;
    act('elderChampion');
    begin();
    expect(a.hp.current).toBe(30);
    act('elderMagic');
    act('treeStride', {}, { slotLevel: 5 });
    expect(s.combat?.turn).toMatchObject({ bonusUsed: true, actionUsed: 0 });
    expect(a.concentration?.actionId).toBe('treeStride');
    b.pos = point(13);
    expect(act('abjureFoes', target).find((e) => e.t === 'roll' && e.roll.who === b.id)).toMatchObject({
      roll: { mode: 'disadvantage' },
    });
    expect(activeStatusIds(a, content)).not.toContain('elderWrath');
    act('end_elderChampion');
    expect(activeStatusIds(a, content)).not.toContain('elderChampion');
  });
  it('Avenging Angel checks fear only at enemy turn start and ends it on damage', () => {
    const { a, b, s, act } = arena('oathOfVengeance');
    const events = act('avengingAngel');
    expect(events.some((e) => e.t === 'roll' && e.roll.kind === 'save')).toBe(false);
    expect(queries.speed(s, actor, content)).toBe(18);
    need(s.combat).turn = newTurnState(s, enemy, content);
    turnStartRules(s, enemy, content, undefined, events);
    expect(activeStatusIds(b, content)).toContain('frightened');
    need(s.combat).turn = newTurnState(s, actor, content);
    s.rng.bias = 'max';
    expect(act('unarmedStrike', target).find((e) => e.t === 'roll' && e.roll.kind === 'attack')).toMatchObject({
      roll: { mode: 'advantage' },
    });
    expect(activeStatusIds(b, content)).not.toContain('frightened');
    act('end_avengingAngel');
    expect(activeStatusIds(a, content)).not.toContain('avengingAngel');
  });
});

describe('Senior power regressions', () => {
  it('Corona spends Wisdom uses, distinguishes bright and dim light and excludes Turn Undead', () => {
    const { a, b, s, act, begin, reasons } = arena('lightDomain');
    const effects = (action: string) =>
      collectModifiers(s, enemy, content, { event: { action } })
        .filter((x) => x.source.id === 'coronaOfLight')
        .map((x) => x.mod);
    for (let i = 4; i >= 0; i--) {
      act('coronaOfLight');
      expect(a.resources.coronaOfLight?.current).toBe(i);
      expect(effects('turnUndead').some((m) => m.m === 'rollMode')).toBe(false);
      expect(effects('radianceOfTheDawn').some((m) => m.m === 'rollMode')).toBe(true);
      b.pos = point(26);
      expect(effects('fireball')).toEqual([{ m: 'tag', tags: ['dimLight'] }]);
      b.pos = point(6.5);
      act('dismissCorona');
      expect(effects('fireball')).toEqual([]);
      begin();
    }
    expect(reasons('coronaOfLight')).not.toEqual([]);
  });
  it('moves Duplicity independently of the cleric and heals at the last position', () => {
    const { s, a, b, act, begin, reasons } = arena('trickeryDomain');
    b.pos = point(14);
    const near = () =>
      collectModifiers(s, enemy, content, { roles: { attacker: actor } }).some((m) => m.source.id === 'duplicate');
    act('invokeDuplicity', { point: b.pos });
    expect(near()).toBe(true);
    begin();
    expect(reasons('moveDuplicate', { point: point(24) })).not.toEqual([]);
    act('moveDuplicate', { point: point(21) });
    expect(near()).toBe(false);
    b.pos = point(21);
    b.faction = a.faction;
    b.hp.current = 1;
    act('dismissDuplicity');
    expect(near()).toBe(false);
    expect(reasons('duplicityHealing', { entities: [actor] })).not.toEqual([]);
    act('duplicityHealing', target);
    expect(b.hp.current).toBe(21);
    expect(reasons('duplicityHealing', target)).not.toEqual([]);
  });
  it('grants Parting Gift on natural expiration without requiring dismissal', () => {
    const { a, b, act, begin } = arena('trickeryDomain');
    b.faction = a.faction;
    b.hp.current = 1;
    act('invokeDuplicity', { point: b.pos });
    for (let i = 0; i < 10; i++) begin();
    expect(activeStatusIds(a, content)).not.toContain('duplicity');
    act('duplicityHealing', target);
    expect(b.hp.current).toBe(21);
  });
  it.each([17, 18, 19, 20])('Survivor on a natural %i death save', (natural) => {
    const { s, a } = arena('champion');
    a.life.state = 'downed';
    a.hp.current = 0;
    for (let i = 0; i < 1000; i++) {
      const seed = `death-${i}`;
      const rng = createRng(seed);
      if (Math.max(rollDie(rng, 20), rollDie(rng, 20)) === natural) {
        s.rng = createRng(seed);
        break;
      }
    }
    expect(rollDeathSave(s, actor, content, [])).toMatchObject({ mode: 'advantage', kept: natural });
    expect(a.hp.current).toBe(natural >= 18 ? 1 : 0);
  });
  it('Ultimate Combat Superiority keeps its save id', () => {
    const rows = need(content.subclasses.battleMaster).levels;
    expect(rows.find((x) => x.level === 10)?.grants).toContainEqual({ feature: 'improvedCombatSuperiority10' });
    expect(rows.find((x) => x.level === 18)?.grants).toContainEqual({ feature: 'improvedCombatSuperiority' });
    const improved = need(content.features.improvedCombatSuperiority10).name;
    expect(content.loc.en[improved]).toBe('Improved Combat Superiority');
    expect(content.loc.ru[improved]).toBe('Улучшенное боевое превосходство');
    const key = need(content.features.improvedCombatSuperiority).name;
    expect(content.loc.en[key]).toBe('Ultimate Combat Superiority');
    expect(content.loc.ru[key]).toBe('Абсолютное боевое превосходство');
  });
  it('adds 6 m while striding and only one extra damage die on the monk’s turn', () => {
    const { s, act } = arena('elements');
    const speed = queries.speed(s, actor, content);
    act('elementalAttunement');
    act('elementalEpitome', {}, { variant: 'cold' });
    expect(queries.speed(s, actor, content)).toBe(speed + 6);
    for (const hits of [2, 1]) {
      s.rng = createRng('hit');
      expect(
        act('unarmedStrike', target)
          .filter((e) => e.t === 'damage')
          .flatMap((e) => e.parts.filter((p) => p.dice === '1d12')),
      ).toHaveLength(hits);
    }
  });
  it('Elemental Stride damages each enemy entered once, independently of resistance', () => {
    const { s, b, act, begin } = arena('elements');
    b.pos = { ...point(10), z: 14 };
    const other = structuredClone(b);
    other.id = 'other';
    other.pos = { ...point(14), z: 14 };
    s.entities[other.id] = other;
    act('elementalAttunement');
    begin();
    act('elementalEpitome', {}, { variant: 'cold' });
    act('stepOfTheWind');
    act('elementalStride', {}, { variant: 'thunder' });
    const out: GameEvent[] = [];
    resolveMove(s, { actor, kind: 'walk', path: [point(5), point(18), point(5)] }, content, undefined, out);
    const hits = out.filter((e) => e.t === 'damage');
    expect(hits.map((e) => e.target).sort()).toEqual([other.id, enemy].sort());
    expect(hits.map((e) => e.type)).toEqual(['thunder', 'thunder']);
  });
  it.each([3, 6, 7, 8, 11, 16, 17, 18, 19, 20])('summons one Beast of the Land at ranger level %i', (level) => {
    const state = at18('beastMaster');
    const { s, a, act } = combat(level === 20 ? next(next(state)) : level === 19 ? next(state) : state);
    if (level < 18) {
      need(a.classes[0]).level = level;
      // Re-derive grants from the lower-level class rows, not the L18 snapshot.
      a.features = [];
      a.actions = [];
    }
    const wis = level % 2 === 0 ? 20 : 16;
    a.abilities.wis = wis;
    act(level >= 7 ? 'summonTrainedBeast' : 'summonPrimalBeast', { point: point(3) });
    const companions = Object.values(s.entities).filter((x) => x.summon?.ownerId === actor);
    expect(companions).toHaveLength(1);
    const beast = need(companions[0]);
    expect(beast.hp).toMatchObject({ max: 5 + 5 * level, current: 5 + 5 * level });
    expect(queries.ac(s, beast.id, content)).toBe(wis === 20 ? 18 : 16);
    expect(attacksPerAction(s, beast.id, content)).toBe(level >= 11 ? 2 : 1);
    expect(newTurnState(s, beast.id, content).movementLeft).toBe(12);
  });
  it('ships bilingual metric text for every extended key', () => {
    const { ru, en } = extended2024.loc;
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const table of [ru, en])
      expect(Object.values(table).join('\n')).not.toMatch(/(?:^|[^\p{L}])(?:ft|feet|foot|фт|фут\p{L}*)(?!\p{L})/iu);
  });
});
