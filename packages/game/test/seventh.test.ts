import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  absentFromMap,
  applyStatus,
  type ContentBundle,
  type Creature,
  checkCombatEnd,
  concentrationCheck,
  createRng,
  DEFAULT_HOUSE_RULES,
  endConcentration,
  executeEffects,
  type GameEvent,
  type GameState,
  killCreature,
  newTurnState,
  resolveAction,
  rollDie,
  type TargetSpec,
  toMeters,
  turnEndRules,
  turnStartRules,
  validateAction,
  wallBlocks,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';

function eventsOf<T extends GameEvent['t']>(events: GameEvent[], type: T) {
  return events.filter((e): e is Extract<GameEvent, { t: T }> => e.t === type);
}
function seedWhere(sides: number[], check: (r: number[]) => boolean) {
  for (let i = 0; i < 10000; i++) {
    const seed = `s${i}`,
      rng = createRng(seed);
    if (check(sides.map((n) => rollDie(rng, n)))) return seed;
  }
  throw new Error('No matching seed');
}
function reseed(s: GameState, seed: string) {
  s.rng = createRng(seed);
}
function giveTurn(s: GameState, id: string, bundle: ContentBundle) {
  if (!s.combat) throw new Error('Not in combat');
  s.combat.turn = newTurnState(s, id, bundle, s.combat.turn);
  s.combat.index = s.combat.order.findIndex((o) => o.entityId === id);
}

const content = loadBundle(STAGE0_PACKS);
const pos = (x: number, z = 10) => ({ x, y: 0, z });
const spells = Object.values(content.actions).filter((a) => a.spell?.level === 7 && a.spell.lists);
const foe = (id = 'b', x = 15): Creature => ({
  id,
  name: { text: id },
  facing: 0,
  pos: pos(x),
  controller: 'ai',
  faction: 'hostile',
  size: 'medium',
  modelKey: 'bandit',
  classes: [],
  actions: [],
  resources: {},
  statuses: [],
  features: [],
  equipment: {},
  inventory: [],
  reactionPolicy: {},
  proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
  life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
  templateId: 'bandit',
  hp: { max: 500, current: 500, temp: 0 },
  abilities: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
  reactions: [],
});
const to = (...entities: string[]) => ({ entities });
function setup() {
  const a: Creature = {
    ...foe('a', 2),
    controller: 'p1',
    faction: 'party',
    classes: [{ classId: 'wizard', level: 13 }],
    actions: spells.map((s) => s.id),
    resources: { spellSlot: { current: 4, max: 4, byLevel: [0, 0, 0, 0, 0, 0, 2, 1, 1] } },
  };
  a.abilities.int = 20;
  const b = foe();
  const s: GameState = {
    version: 1,
    rng: createRng('seventh'),
    seq: 0,
    mode: 'combat',
    houseRules: { ...DEFAULT_HOUSE_RULES, highGroundAdvantage: false, nat20AutoSuccessChecks: false },
    mapId: 'arena',
    props: {},
    hazards: [],
    entities: { a, b },
    party: { members: ['a'], leader: 'a', groups: [] },
    items: {},
    flags: {},
    xp: 0,
  };
  s.combat = {
    round: 1,
    index: 0,
    order: [a, b].map((c, i) => ({ entityId: c.id, initiative: 20 - i, tiebreak: 0 })),
    turn: newTurnState(s, 'a', content),
  };
  const out: GameEvent[] = [];
  const cast = (action: string, targets: TargetSpec = {}, slotLevel = 7, variant?: string) => {
    const opts = content.actions[action]?.spell ? { slotLevel, variant } : {};
    expect(validateAction(s, 'a', action, targets, opts, content).reasons, action).toEqual([]);
    resolveAction(s, { t: 'useAction', actor: 'a', action, targets, ...opts }, content, undefined, out);
    expect(s.pendingReaction).toBeUndefined();
  };
  return { a, b, s, cast, out };
}
const hit = seedWhere([20], (r) => r[0] === 18);
const low = seedWhere([20], (r) => r[0] === 2);
describe('VII combat spells', () => {
  it('loads 13 bilingual spells, with class IDs and kebab-case icons', () => {
    expect(spells).toHaveLength(13);
    for (const a of spells) {
      expect(a.spell?.lists?.length).toBeGreaterThan(0);
      expect(a.icon).toMatch(/^[a-z]+(-[a-z]+)*$/);
      for (const id of a.spell?.lists ?? [])
        expect(content.lists[`${id}Spells`]?.items, `${id}:${a.id}`).toContain(a.id);
      expect(content.loc.en[a.description]).toBeTruthy();
      expect(content.loc.ru[a.description]).toBeTruthy();
    }
  });
  it('fire storm has a shared roll and respects its perimeter', () => {
    const { s, b, cast, out } = setup();
    s.entities.c = foe('c', 18);
    s.entities.d = foe('d', 27);
    cast('fireStorm', { point: b.pos });
    const damage = eventsOf(out, 'damage');
    expect(damage.map((e) => e.target)).toEqual(['b', 'c']);
    expect(damage[0]?.parts[0]?.rolls).toHaveLength(7);
    expect(damage[1]?.parts).toEqual(damage[0]?.parts);
  });
  it('raises a controlled zombie at the corpse only on lethal humanoid damage', () => {
    for (const templateId of ['bandit', 'skeleton']) {
      const { s, b, a, cast } = setup();
      b.templateId = templateId;
      b.hp.current = 1;
      cast('fingerOfDeath', to('b'));
      expect(b.life.state).toBe('dead');
      const zombie = Object.values(s.entities).find((c) => c.templateId === 'zombie');
      if (templateId === 'skeleton') {
        expect(zombie).toBeUndefined();
        continue;
      }
      expect(zombie).toMatchObject({
        controller: a.controller,
        faction: a.faction,
        pos: b.pos,
        summon: { ownerId: a.id },
      });
      expect(s.combat?.order[1]?.entityId).toBe(zombie?.id);
    }
  });
  it('keeps Finger of Death undead in antimagic, after victory and after caster death', () => {
    const { s, b, a, cast, out } = setup();
    b.hp.current = 1;
    cast('fingerOfDeath', to(b.id));
    const undead = Object.values(s.entities).find((x) => x.templateId === 'zombie');
    if (!undead) throw new Error('Missing zombie');
    expect(undead.summon?.ephemeral).toBe(false);
    a.pos = { ...undead.pos };
    applyStatus(s, a.id, 'antimagicField', { sourceId: a.id }, content, out);
    expect(absentFromMap(s, undead)).toBe(false);
    expect(checkCombatEnd({ s, content, out })).toBe(true);
    expect(s.entities[undead.id]).toBe(undead);
    killCreature(s, a.id, content, out);
    expect(s.entities[undead.id]).toBe(undead);
  });
  it('divides Fortify equally and does not replace stronger temp hp', () => {
    const { s, a, cast } = setup();
    for (let i = 0; i < 3; i++) s.entities[`p${i}`] = { ...foe(`p${i}`, 4 + i), faction: 'party' };
    a.hp.temp = 42;
    cast('powerWordFortify', to('a', 'p0', 'p1', 'p2'));
    expect(a.hp.temp).toBe(42);
    expect(s.entities.p1?.hp.temp).toBe(30);
  });
  it('regeneration revives before a death save and needs no concentration', () => {
    const { a, s, out, cast } = setup();
    a.hp.current = 1;
    cast('regenerate', to('a'));
    expect(a.hp.current).toBeGreaterThanOrEqual(20);
    expect(a.concentration).toBeUndefined();
    a.hp.current = 0;
    a.life.state = 'downed';
    a.life.deathSaves.f = 2;
    turnStartRules(s, 'a', content, undefined, out);
    expect(a.hp.current).toBe(1);
    expect(a.life.state).toBe('alive');
    expect(eventsOf(out, 'roll').some((e) => e.roll.kind === 'deathSave')).toBe(false);
  });
  it('divine word uses inclusive HP thresholds, ignores temp HP and deaf targets', () => {
    const { s, cast } = setup();
    for (const n of [20, 30, 40, 50, 51, 10]) {
      const c = foe(String(n), 6);
      s.entities[c.id] = c;
      c.hp.current = n;
      c.hp.temp = 40;
    }
    s.entities.outsider = { ...foe('outsider', 6), templateId: 'fiendishSpirit' };
    applyStatus(s, '10', 'deafened', {}, content, []);
    cast('divineWord');
    const states = (n: number) => s.entities[String(n)]?.statuses.map((x) => x.statusId);
    expect(s.entities['20']?.life.state).toBe('dead');
    expect(states(30)).toEqual(['deafened', 'blinded', 'stunned']);
    expect(states(40)).toEqual(['deafened', 'blinded']);
    expect(states(50)).toEqual(['deafened']);
    expect(states(51)).toEqual([]);
    expect(s.entities.outsider.fled).toBe(true);
    expect(s.entities['10']?.life.state).toBe('alive');
  });
  it.each(['bars', 'box'])(
    'forcecage %s blocks traversal, respects inside moves and requires CHA to escape',
    (variant) => {
      const { s, b, out, cast } = setup();
      cast('forcecage', { point: b.pos }, 7, variant);
      expect(eventsOf(out, 'actionDeclared')[0]).toMatchObject({ action: 'forcecage', variant });
      expect(wallBlocks(s, content, b.pos, pos(20), 'blocksMovement')).toBe(true);
      expect(wallBlocks(s, content, b.pos, pos(15.5), 'blocksMovement')).toBe(false);
      expect(wallBlocks(s, content, pos(10), pos(20), 'blocksProjectiles')).toBe(variant === 'box');
      const teleport = () =>
        executeEffects(
          s,
          [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }],
          { roles: { self: 'b' }, point: pos(21) },
          content,
          out,
        );
      reseed(s, low);
      teleport();
      expect(b.pos.x).toBe(15);
      expect(eventsOf(out, 'roll').at(-1)?.roll.ability).toBe('cha');
      b.abilities.cha = 30;
      reseed(s, hit);
      teleport();
      expect(b.pos.x).toBe(21);
      endConcentration(s, 'a', content, out);
      expect(s.hazards).toHaveLength(0);
    },
  );
  it('reverse gravity lifts enemies, then drops them exactly once', () => {
    const { s, b, out, cast } = setup();
    cast('reverseGravity', { point: b.pos });
    expect(b.pos.y).toBeCloseTo(toMeters({ ft: 100 }));
    expect(b.statuses.some((i) => i.statusId === 'gravitySuspended')).toBe(true);
    endConcentration(s, 'a', content, out);
    endConcentration(s, 'a', content, out);
    expect(b.pos.y).toBe(0);
    expect(
      eventsOf(out, 'damage')
        .map((d) => d.target)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(eventsOf(out, 'damage').find((d) => d.target === b.id)?.parts[0]?.rolls).toHaveLength(10);
    expect(b.statuses.map((i) => i.statusId)).toContain('prone');
  });
  it('delayed fireball grows each turn, detonates on release or loss, and does not fire twice', () => {
    for (const free of [false, true]) {
      const { s, b, cast, out } = setup();
      cast('delayedBlastFireball', { point: b.pos });
      expect(b.hp.current).toBe(500);
      turnEndRules(s, 'a', content, undefined, out);
      giveTurn(s, 'a', content);
      if (free) cast('detonateFireball');
      else endConcentration(s, 'a', content, out);
      endConcentration(s, 'a', content, out);
      const damage = eventsOf(out, 'damage');
      expect(damage).toHaveLength(1);
      expect(damage[0]?.parts[0]?.rolls).toHaveLength(13);
      expect(s.hazards).toHaveLength(0);
    }
  });
  it('celestial beam heals, damages on entry and end of turn and retains upcast when moved', () => {
    const { s, b, cast, out } = setup();
    const ally = foe('c', 14);
    ally.hp.current = 1;
    ally.faction = 'party';
    s.entities.c = ally;
    s.entities.d = foe('d', 22);
    cast('conjureCelestial', { point: b.pos }, 8);
    expect(ally.hp.current).toBeGreaterThanOrEqual(11);
    expect(eventsOf(out, 'damage')[0]?.parts[0]?.rolls).toHaveLength(7);
    cast('moveCelestial', { point: pos(22) });
    expect(eventsOf(out, 'damage').at(-1)?.target).toBe('d');
    expect(eventsOf(out, 'damage').at(-1)?.parts[0]?.rolls).toHaveLength(7);
    giveTurn(s, 'd', content);
    turnStartRules(s, 'd', content, undefined, out);
    turnEndRules(s, 'd', content, undefined, out);
    expect(eventsOf(out, 'damage').filter((e) => e.target === 'd')).toHaveLength(2);
  });
  it('whirlwind rolls separate saves, carries captives and drops them', () => {
    const { s, b, cast, out } = setup();
    cast('whirlwind', { point: b.pos });
    expect(eventsOf(out, 'roll').map((e) => e.roll.ability)).toEqual(['dex', 'str']);
    expect(b.pos.y).toBeCloseTo(toMeters({ ft: 10 }));
    giveTurn(s, 'a', content);
    cast('moveWhirlwind', { point: pos(21) });
    expect(b.pos.x).toBe(21);
    endConcentration(s, 'a', content, out);
    expect(b.pos.y).toBe(0);
    expect(b.statuses.map((i) => i.statusId)).toContain('prone');
  });
  it('detonates on failed concentration and on natural expiry with the upcast die', () => {
    for (const expired of [true, false]) {
      const { s, a, b, out, cast } = setup();
      cast('delayedBlastFireball', { point: b.pos }, 8);
      if (expired && s.combat) {
        s.combat.round = 11;
        turnStartRules(s, 'a', content, undefined, out);
      } else {
        reseed(s, low);
        concentrationCheck(s, 'a', 80, content, out);
      }
      expect(a.concentration).toBeUndefined();
      expect(s.hazards).toHaveLength(0);
      expect(eventsOf(out, 'damage')[0]?.parts[0]?.rolls).toHaveLength(13);
    }
  });
  it('moving a beam sweeps enemies between its endpoints just once', () => {
    const { s, b, out, cast } = setup();
    b.pos = pos(14.5);
    cast('conjureCelestial', { point: pos(10) });
    expect(eventsOf(out, 'damage')).toHaveLength(0);
    cast('moveCelestial', { point: pos(19) });
    expect(eventsOf(out, 'damage')).toHaveLength(1);
    expect(s.hazards[0]?.center).toEqual(pos(19));
  });
  it('whirlwind escape uses the caster DC, releases the captive but keeps the hazard', () => {
    const { s, b, out, cast } = setup();
    cast('whirlwind', { point: b.pos });
    giveTurn(s, 'b', content);
    b.abilities.str = 30;
    reseed(s, hit);
    resolveAction(s, { t: 'useAction', actor: 'b', action: 'escapeWhirlwind', targets: {} }, content, undefined, out);
    expect(eventsOf(out, 'roll').at(-1)?.roll.target?.value).toBe(18);
    expect(b.pos.y).toBe(0);
    expect(s.hazards).toHaveLength(1);
  });
  it('crown consumes all seven stars including misses and loses the granted attack', () => {
    const { s, a, cast, out } = setup();
    cast('crownOfStars');
    for (let i = 0; i < 7; i++) {
      giveTurn(s, 'a', content);
      reseed(s, i === 0 ? low : hit);
      cast('launchStar', to('b'));
    }
    expect(eventsOf(out, 'roll').filter((r) => r.roll.kind === 'attack')).toHaveLength(7);
    expect(eventsOf(out, 'damage')[0]?.type).toBe('radiant');
    expect(a.statuses.some((i) => i.statusId === 'crownOfStars')).toBe(false);
    giveTurn(s, 'a', content);
    expect(validateAction(s, 'a', 'launchStar', to('b'), {}, content).ok).toBe(false);
  });
  it('the sword remains available if its opening strike kills the target', () => {
    const { s, b, cast } = setup();
    b.hp.current = 1;
    reseed(s, hit);
    cast('mordenkainenSword', to('b'));
    expect(b.life.state).toBe('dead');
    s.entities.c = foe('c', 17);
    cast('strikeMordenkainenSword', to('c'));
    expect(s.hazards[0]?.center).toEqual(pos(17));
  });
  it('sword attacks on cast and as a bonus from the last sword position', () => {
    const { s, b, cast, out } = setup();
    reseed(s, hit);
    cast('mordenkainenSword', to('b'));
    expect(s.hazards[0]?.center).toEqual(b.pos);
    b.pos = pos(26);
    expect(validateAction(s, 'a', 'strikeMordenkainenSword', to('b'), {}, content).ok).toBe(false);
    b.pos = pos(21);
    reseed(s, hit);
    cast('strikeMordenkainenSword', to('b'));
    expect(s.hazards[0]?.center).toEqual(b.pos);
    expect(eventsOf(out, 'damage')).toHaveLength(2);
    expect(eventsOf(out, 'damage')[1]?.parts[0]).toMatchObject({ bonus: 5, type: 'force' });
  });
  it.each([6, 7, 8])('prismatic spray resolves ray %i and its follow-up', (ray) => {
    const { s, b, cast, out } = setup();
    reseed(
      s,
      seedWhere([8, 7, 7], (r) => r[0] === ray && (ray !== 8 || (r[1] === 1 && r[2] === 2))),
    );
    cast('prismaticSpray', { direction: { x: 1, y: 0, z: 0 } });
    if (ray === 8) {
      expect(eventsOf(out, 'roll').filter((e) => e.roll.kind === 'save')).toHaveLength(2);
      expect(eventsOf(out, 'damage').map((d) => d.type)).toEqual(['fire', 'acid']);
      return;
    }
    expect(b.statuses.map((i) => i.statusId)).toContain(ray === 6 ? 'indigoRay' : 'violetRay');
    if (ray === 6)
      for (let i = 1; i <= 2; i++) {
        reseed(s, low);
        turnEndRules(s, 'b', content, undefined, out);
        expect(b.statuses.find((st) => st.statusId === 'indigoRay')?.params?.failures).toBe(i);
      }
    reseed(s, low);
    turnEndRules(s, 'b', content, undefined, out);
    expect(b.statuses.map((i) => i.statusId)).toContain(ray === 6 ? 'petrified' : 'banished');
  });
});
