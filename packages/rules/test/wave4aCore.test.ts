import { describe, expect, it } from 'vitest';
import {
  type ActionDef,
  ALL_EXCEPT_FORCE,
  applyCommand,
  applyDamage,
  applyStatus,
  type ContentBundle,
  collectActiveAuras,
  type Effect,
  endConcentration,
  type GameEvent,
  type GameState,
  globeBlocksSpell,
  isGameState,
  MAX_CHARACTER_LEVEL,
  proficiencyBonus,
  spellMasteryOptions,
  startCombat,
  type TargetSpec,
  toMeters,
  turnEndRules,
  turnStartRules,
  wishDuplicateVariant,
  XP_FOR_LEVEL,
} from '../src';
import { prepareD20 } from '../src/rolls/d20';
import {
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

// Model the parallel content pack in memory. Never depend on its publication order.
const path = '../../content/src/index.ts';
const { loadBundle, PUBLIC_PACKS } = await import(path);
const base: ContentBundle = loadBundle(PUBLIC_PACKS);
const map = duelMap();
const hero = 'hero';
const target = { entities: ['foe'] };
const roll = (n: number) => seedWhere([20], ([x]) => x === n);
function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('missing fixture');
  return value;
}
function setup() {
  const content: ContentBundle = {
    ...base,
    actions: { ...base.actions },
    statuses: { ...base.statuses },
    hazards: { ...base.hazards },
    classes: { ...base.classes },
    creatures: { ...base.creatures, ...duelContent().creatures },
  };
  const mage = fighter(hero, 'duel.wizard', v(0, 0, 0), {
    classes: [{ classId: 'wizard', level: 18 }],
    actions: ['fireBolt', 'magicMissile', 'scorchingRay', 'dispelMagic'],
    reactions: [],
  });
  const foe = fighter('foe', 'duel.brute', v(0, 0, 6), { hp: { max: 500, current: 500, temp: 0 }, reactions: [] });
  slots(mage, [0, 0, 1, 0, 0, 0, 0, 0, 1]);
  const state = duelState([mage, foe], content, roll(18));
  function spell(id: string, effects: Effect[], patch: Partial<ActionDef> = {}) {
    const action: ActionDef = {
      ...required(content.actions.magicMissile),
      id,
      targeting: { type: 'creature', range: { ft: 120 } },
      resolution: { kind: 'auto' },
      outcomes: { always: effects },
      spell: { level: 9, school: 'evocation', components: ['V'], duration: 'instant' },
      ...patch,
    };
    content.actions[id] = action;
    mage.actions.push(id);
    return action;
  }
  const cast = (action: string, targets: TargetSpec = target, variant?: string) =>
    act(state, content, { actor: hero, action, targets, variant });
  const status = (id: string, who = 'foe') =>
    applyStatus(state, who, id, { sourceId: who, duration: 'permanent' }, content, []);
  return { state, content, mage, foe, spell, cast, status };
}

describe('Wave 4A • class progression', () => {
  it('levels a wizard through 17 and 18, validates the book and keeps spent slots', () => {
    const { state, content, mage } = setup();
    expect(MAX_CHARACTER_LEVEL).toBe(20);
    expect(XP_FOR_LEVEL.slice(17, 19)).toEqual([225000, 265000]);
    expect([17, 18].map(proficiencyBonus)).toEqual([6, 6]);
    const wizard = required(content.classes.wizard);
    content.classes.wizard = {
      ...wizard,
      levels: [
        ...wizard.levels.filter((l) => l.level < 17),
        { level: 17 },
        { level: 18, choices: [{ c: 'spellMastery' }] },
      ],
    };
    delete state.combat;
    state.mode = 'exploration';
    state.xp = 225000;
    mage.classes = [{ classId: 'wizard', level: 16 }];
    mage.spellbook = ['magicMissile', 'scorchingRay'];
    mage.preparedSpells = [];
    slots(mage, [1, 1, 0, 0, 0, 0, 0, 0]);
    const cmd = { t: 'levelUp', actor: hero } as const;
    const up = applyCommand(state, cmd, content, map);
    if (!up.ok) throw Error(JSON.stringify(up.reasons));
    const pool = required(up.state.entities.hero?.resources.spellSlot);
    expect(pool.byLevel?.[8]).toBe(1);
    required(pool.byLevel)[8] = 0;
    pool.current--;
    expect(applyCommand(up.state, cmd, content, map).ok).toBe(false);
    up.state.xp = 265000;
    expect(
      applyCommand(up.state, { ...cmd, choice: { spellMastery: { 1: 'magicMissile', 2: 'mistyStep' } } }, content, map)
        .ok,
    ).toBe(false);
    const result = applyCommand(up.state, cmd, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    expect(result.state.entities.hero?.spellMastery).toEqual({ 1: 'magicMissile', 2: 'scorchingRay' });
    expect(result.state.entities.hero?.resources.spellSlot?.byLevel?.[8]).toBe(0);
    expect(isGameState(result.state)).toBe(true);
    result.state.xp = 355000;
    expect(applyCommand(result.state, cmd, content, map).ok).toBe(true);
  });
  it('uses four cantrip dice from 17 and pays only for upcasting mastered spells', () => {
    const { content, mage, state, cast } = setup();
    mage.classes = [{ classId: 'wizard', level: 17 }];
    expect(eventsOf(cast('fireBolt'), 'damage')[0]?.parts.flatMap((p) => p.rolls)).toHaveLength(4);
    mage.classes = [{ classId: 'wizard', level: 18 }];
    expect(spellMasteryOptions(content, ['mistyStep', 'scorchingRay', 'shield'], 2)).toEqual(['scorchingRay']);
    mage.spellMastery = { 1: 'magicMissile', 2: 'scorchingRay' };
    for (const action of Object.values(mage.spellMastery)) {
      giveTurn(state, hero, content);
      cast(action);
      expect(state.combat?.turn.spellSlotSpentThisTurn).toBeFalsy();
    }
    giveTurn(state, hero, content);
    act(state, content, { actor: hero, action: 'magicMissile', slotLevel: 3, targets: target });
    expect(mage.resources.spellSlot?.byLevel?.[2]).toBe(0);
    expect(state.combat?.turn.spellSlotSpentThisTurn).toBe(true);
  });
  it('spends Mystic Arcanum IX once, independently of pact and spell slots', () => {
    const { state, content, mage, spell, cast } = setup();
    spell('powerWordKill', [{ e: 'powerWordKill' }]);
    mage.classes = [{ classId: 'warlock', level: 17 }];
    mage.mysticArcanum = { 9: 'powerWordKill' };
    mage.resources.mysticArcanum9 = { current: 1, max: 1 };
    slots(mage, [0, 0, 0, 0, 4]);
    cast('powerWordKill');
    giveTurn(state, hero, content);
    expect(mage.resources.mysticArcanum9.current).toBe(0);
    expect(mage.resources.spellSlot?.current).toBe(4);
    expect(reasons(state, content, { actor: hero, action: 'powerWordKill', targets: target })).not.toEqual([]);
  });
  it('extends paladin auras and suppresses advantage against a capable elusive rogue', () => {
    const { mage, foe, state, content, status } = setup();
    mage.classes = [{ classId: 'paladin', level: 18 }];
    mage.features = ['auraOfProtection'];
    expect(toMeters(required(collectActiveAuras(state, mage, content)[0]).aura.radius)).toBe(9);
    foe.classes = [{ classId: 'rogue', level: 18 }];
    const check = () =>
      prepareD20(
        state,
        { kind: 'attack', who: hero, against: 'foe', attack: { kind: 'meleeWeapon' }, advantage: true },
        content,
      ).advantage;
    expect(check()).toBe(false);
    status('stunned');
    expect(check()).toBe(true);
  });
  it('allows Beast Spells in Wild Shape and uses ordinary resistances for Superior Defense', () => {
    const { mage, foe, state, content, status } = setup();
    mage.classes = [{ classId: 'druid', level: 17 }];
    status('wildShape', hero);
    const check = () => reasons(state, content, { actor: hero, action: 'fireBolt', targets: target });
    expect(check()).toContain('spellcastingBlocked');
    required(mage.classes[0]).level = 18;
    expect(check()).toEqual([]);
    content.statuses.superiorDefense = {
      ...required(content.statuses.bless),
      id: 'superiorDefense',
      modifiers: [{ m: 'resistance', level: 'resist', types: ALL_EXCEPT_FORCE }],
    };
    status('superiorDefense');
    for (const type of ['slashing', 'force'] as const) {
      const before = foe.hp.current;
      applyDamage(state, 'foe', { amount: 10, type, crit: false, parts: [] }, content, []);
      expect(before - foe.hp.current).toBe(type === 'force' ? 10 : 5);
    }
  });
});

describe('Wave 4A • ninth circle', () => {
  function stopped() {
    const f = setup();
    f.spell('timeStop', [{ e: 'extraTurns' }], { targeting: { type: 'self' } });
    f.cast('timeStop', {});
    const next = (s: GameState) => {
      const result = applyCommand(s, { t: 'endTurn', actor: hero }, f.content, map);
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      return result.state;
    };
    return { ...f, next };
  }
  it('round-trips 1d4+1 extra turns without skipping initiative or recharging the IX slot', () => {
    const { state, next } = stopped();
    let s: GameState = JSON.parse(JSON.stringify(state));
    const n = required(s.combat?.extraTurns).remaining;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(5);
    for (let i = 1; i <= n; i++) {
      s = next(s);
      expect(isGameState(s)).toBe(true);
      expect(s.combat).toMatchObject({
        index: 0,
        round: 1,
        turn: { actorId: hero, actionUsed: 0 },
        extraTurns: { remaining: n - i },
      });
      expect(s.entities.hero?.resources.spellSlot?.byLevel?.[8]).toBe(0);
    }
    expect(next(s).combat?.turn.actorId).toBe('foe');
  });
  it('interrupts Time Stop on affecting another creature', () => {
    const { state, content, next } = stopped();
    const s = next(state);
    act(s, content, { actor: hero, action: 'fireBolt', targets: target });
    expect(s.combat?.extraTurns).toBeUndefined();
    expect(next(s).combat?.turn.actorId).toBe('foe');
  });
  it.each([1000, 1001])('checks Time Stop distance from the casting point at %i feet', (ft) => {
    const { state, content, next, spell } = stopped();
    spell('blinkFar', [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 1200 } }], {
      targeting: { type: 'point', range: { ft: 1200 } },
      spell: undefined,
      costs: [],
      tags: [],
    });
    const s = next(state);
    act(s, content, { actor: hero, action: 'blinkFar', targets: { point: v(toMeters({ ft }), 0, 0) } });
    expect(s.entities.hero?.pos.x).toBeCloseTo(toMeters({ ft }));
    expect(!!s.combat?.extraTurns).toBe(ft === 1000);
  });
  it.each([99, 100, 101])('Power Word Kill at %i HP: death or 12d12 psychic without a save', (hp) => {
    const { spell, foe, cast } = setup();
    foe.hp.current = hp;
    spell('powerWordKill', [{ e: 'powerWordKill' }]);
    const events = cast('powerWordKill');
    expect(eventsOf(events, 'roll')).toHaveLength(0);
    if (hp > 100) {
      const dmg = eventsOf(events, 'damage')[0];
      expect(dmg?.type).toBe('psychic');
      expect(dmg?.parts[0]?.rolls).toHaveLength(12);
    } else {
      expect(foe.life.state).toBe('dead');
      expect(foe.hp.current).toBe(0);
      expect(eventsOf(events, 'damage')).toHaveLength(0);
    }
  });
  it('consumes Death Ward instead of killing', () => {
    const { spell, foe, cast, status } = setup();
    foe.hp.current = 100;
    status('deathWard');
    spell('powerWordKill', [{ e: 'powerWordKill' }]);
    cast('powerWordKill');
    expect(foe.life.state).toBe('alive');
    expect(foe.hp.current).toBe(100);
    expect(foe.statuses).toHaveLength(0);
  });
  it('Power Word Heal restores all HP and clears debilitating conditions', () => {
    const { spell, foe, cast, status } = setup();
    foe.hp.current = 1;
    status('poisoned');
    status('prone');
    status('stunned');
    spell('powerWordHeal', [{ e: 'powerWordHeal' }]);
    cast('powerWordHeal');
    expect(foe.hp.current).toBe(500);
    expect(foe.statuses).toEqual([]);
  });
  it('leaves a healed creature prone when its reaction is spent', () => {
    const { spell, foe, cast, status, state } = setup();
    foe.hp.current = 1;
    status('prone');
    required(state.combat).turn.reactionUsed.foe = true;
    spell('powerWordHeal', [{ e: 'powerWordHeal' }]);
    cast('powerWordHeal');
    expect(foe.hp.current).toBe(500);
    expect(foe.statuses.map((s) => s.statusId)).toEqual(['prone']);
  });
  it('replays a player’s choice to stand after Power Word Heal without paying twice', () => {
    const { spell, mage, status, state, content } = setup();
    mage.hp.current = 1;
    status('prone', hero);
    spell('powerWordHeal', [{ e: 'powerWordHeal' }]);
    const first = applyCommand(
      state,
      { t: 'useAction', actor: hero, action: 'powerWordHeal', targets: { entities: [hero] } },
      content,
      map,
    );
    if (!first.ok) throw Error(JSON.stringify(first.reasons));
    const prompt = required(first.state.pendingReaction);
    expect(prompt.reaction).toBe('powerWordHealStand');
    for (const accept of [false, true]) {
      const result = applyCommand(first.state, { t: 'reaction', promptId: prompt.id, accept }, content, map);
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      const healed = required(result.state.entities.hero);
      expect(healed.hp.current).toBe(healed.hp.max);
      expect(healed.resources.spellSlot?.byLevel?.[8]).toBe(0);
      expect(healed.statuses.some((s) => s.statusId === 'prone')).toBe(!accept);
      expect(!!result.state.combat?.turn.reactionUsed.hero).toBe(accept);
    }
  });
  it('Mass Heal honors a chosen split and rejects amounts above the shared budget', () => {
    const { state, content, spell, mage, foe, cast } = setup();
    foe.faction = 'party';
    foe.hp.current = 10;
    mage.hp = { max: 500, current: 10, temp: 0 };
    spell('massHeal', [{ e: 'massHeal' }], { targeting: { type: 'creature', count: 2, range: { ft: 60 } } });
    const entities = ['foe', hero];
    const invalid: Record<string, number>[] = [{ foe: 401, hero: 300 }, { foe: -10 }, { hero: 0.1 }, { other: 1 }];
    for (const healing of invalid)
      expect(reasons(state, content, { actor: hero, action: 'massHeal', targets: { entities, healing } })).toContain(
        'invalidTarget',
      );
    cast('massHeal', { entities, healing: { foe: 240, hero: 460 } });
    expect(foe.hp.current).toBe(250);
    expect(mage.hp.current).toBe(470);
  });
  it('Mass Heal shares 700 actual hit points across allies in selection order', () => {
    const { spell, mage, foe, cast, status } = setup();
    foe.faction = 'party';
    foe.hp.current = 10;
    mage.hp = { max: 500, current: 10, temp: 0 };
    status('blinded');
    spell('massHeal', [{ e: 'massHeal' }], { targeting: { type: 'creature', count: 2, range: { ft: 60 } } });
    cast('massHeal', { entities: ['foe', hero] });
    expect(foe.hp.current).toBe(500);
    expect(mage.hp.current).toBe(220);
    expect(foe.statuses).toEqual([]);
  });
  it('validates all four centers and saves only once per Meteor Swarm recipient', () => {
    const { spell, cast, state, content, foe } = setup();
    spell('meteorSwarm', [], {
      targeting: {
        type: 'area',
        shape: 'sphere',
        origin: 'point',
        size: { m: 12 },
        range: { m: 90 },
        minPoints: 4,
        maxPoints: 4,
      },
      resolution: { kind: 'save', ability: 'dex', dc: 30 },
      outcomes: {
        onSaveFail: [
          { e: 'damage', amount: { dice: '20d6' }, type: 'fire' },
          { e: 'damage', amount: { dice: '20d6' }, type: 'bludgeoning' },
        ],
        onSaveSuccess: 'half',
      },
    });
    const points = [1, 2, 3, 4].map((x) => v(x, 0, 16));
    const check = (ps: typeof points) =>
      reasons(state, content, { actor: hero, action: 'meteorSwarm', targets: { points: ps } });
    for (const ps of [
      ...[0, 1, 2, 3].map((n) => points.slice(0, n)),
      [...points, foe.pos],
      [...points.slice(0, 3), v(1, 0, 16)],
    ]) {
      expect(check(ps)).toContain('invalidPoint');
      const cmd = { t: 'useAction', actor: hero, action: 'meteorSwarm', targets: { points: ps } } as const;
      expect(applyCommand(state, cmd, content, map).ok).toBe(false);
    }
    expect(check([...points.slice(0, 3), v(999, 0, 0)])).toContain('tooFar');
    expect(check(points)).toEqual([]);
    const ev = cast('meteorSwarm', { points });
    expect(eventsOf(ev, 'roll')).toHaveLength(1);
    expect(eventsOf(ev, 'damage').map((d) => [d.target, d.type, d.parts[0]?.rolls.length])).toEqual([
      ['foe', 'fire', 20],
      ['foe', 'bludgeoning', 20],
    ]);
  });
  it('Counterspell uses the reacting wizard’s DC, and Globe cannot block IX whereas Antimagic can', () => {
    const { spell, cast, foe, state, mage, status } = setup();
    spell('powerWordKill', [{ e: 'powerWordKill' }]);
    foe.reactions = ['counterspell'];
    foe.reactionPolicy.counterspell = 'auto';
    foe.classes = [{ classId: 'wizard', level: 5 }];
    foe.abilities.int = 16;
    slots(foe, [0, 0, 1]);
    reseed(state, roll(2));
    const ev = cast('powerWordKill');
    expect(eventsOf(ev, 'roll')[0]?.roll.target?.value).toBe(14);
    expect(mage.resources.spellSlot?.byLevel?.[8]).toBe(1);
    state.hazards.push({ id: 'g', hazard: 'globeOfInvulnerability', center: foe.pos, radius: 3, spellLevel: 8 });
    expect(globeBlocksSpell(state, mage.pos, foe.pos, 9)).toBe(false);
    status('antimagicField');
    expect(globeBlocksSpell(state, mage.pos, foe.pos, 9)).toBe(true);
  });
  it('Dispel Magic checks DC 19 against an upcast effect', () => {
    const { cast, content, state, foe, spell } = setup();
    spell('dispelMagic', [{ e: 'removeStatus', status: { group: 'magical' } }], {
      spell: { level: 3, school: 'abjuration', components: ['V'], duration: 'instant' },
    });
    applyStatus(state, 'foe', 'bless', { sourceId: 'foe', params: { spellLevel: 1, slotLevel: 9 } }, content, []);
    reseed(state, roll(2));
    const ev = cast('dispelMagic');
    expect(eventsOf(ev, 'roll')[0]?.roll.target?.value).toBe(19);
    expect(foe.statuses).not.toHaveLength(0);
  });
  it.each([17, 18, 19, 20])('controlled Blade of Disaster rolls the right force dice on %i', (n) => {
    const { spell, cast, content, state, mage } = setup();
    content.creatures.blade = { ...required(content.creatures['duel.brute']), id: 'blade', actions: ['bladeStrike'] };
    spell('bladeStrike', [], {
      costs: [],
      spell: undefined,
      tags: ['attack', 'harmful'],
      resolution: { kind: 'attack', attack: 'meleeSpell', critMin: 18, critDiceMultiplier: 3 },
      outcomes: { onHit: [{ e: 'damage', type: 'force', amount: { dice: '4d12' } }] },
    });
    spell('bladeOfDisaster', [], {
      spell: { level: 9, school: 'conjuration', duration: { minutes: 1 }, components: ['V'], concentration: true },
      targeting: { type: 'point', range: { ft: 60 } },
      outcomes: { once: [{ e: 'summon', creature: 'blade', controlledBy: 'self' }] },
    });
    cast('bladeOfDisaster', { point: v(0, 0, 4) });
    const blade = required(Object.values(state.entities).find((c) => c.summon?.sourceAction === 'bladeOfDisaster'));
    expect(blade.controller).toBe(mage.controller);
    expect(blade.summon?.ownerId).toBe(hero);
    giveTurn(state, blade.id, content);
    reseed(state, roll(n));
    const hit = eventsOf(act(state, content, { actor: blade.id, action: 'bladeStrike', targets: target }), 'damage')[0];
    expect(hit).toMatchObject({ type: 'force', crit: n >= 18 });
    expect(hit?.parts[0]?.rolls).toHaveLength(n >= 18 ? 12 : 4);
    endConcentration(state, hero, content, []);
    expect(state.entities[blade.id]).toBeUndefined();
  });
  it('stages Storm of Vengeance only on the owner’s subsequent turns', () => {
    const { content, state, foe } = setup();
    content.hazards.stormOfVengeance = {
      ...required(content.hazards.fog),
      id: 'stormOfVengeance',
      ownerTurnStages: [[{ e: 'damage', amount: 3, type: 'acid' }], [{ e: 'damage', amount: 7, type: 'cold' }]],
    };
    state.hazards.push({
      id: 's',
      hazard: 'stormOfVengeance',
      ownerId: hero,
      center: foe.pos,
      radius: 3,
      spellLevel: 9,
    });
    for (const [who, hp] of [
      ['foe', 500],
      [hero, 497],
      [hero, 490],
      [hero, 490],
    ] as const) {
      giveTurn(state, who, content);
      turnStartRules(state, who, content, undefined, []);
      expect(foe.hp.current).toBe(hp);
    }
  });
  it('uses the polymorph form lifecycle and only persists after full concentration', () => {
    const { spell, cast, foe, state, content } = setup();
    spell(
      'truePolymorph',
      [{ e: 'applyStatus', status: 'polymorph', duration: 'concentration', params: { form: 'sheep' } }],
      { spell: { level: 9, school: 'transmutation', components: ['V'], duration: { hours: 1 }, concentration: true } },
    );
    cast('truePolymorph');
    expect(foe.hp.temp).toBeGreaterThan(0);
    const broken = structuredClone(state);
    endConcentration(broken, hero, content, []);
    expect(broken.entities.foe?.hp.temp).toBe(0);
    endConcentration(state, hero, content, [], { expiredNaturally: true });
    expect(foe.statuses[0]?.duration).toBe('permanent');
    expect(foe.statuses[0]?.concentrationOf).toBeUndefined();
  });
  it('Weird repeats one Wisdom save at turn end, dealing 5d10 only on failure', () => {
    const { spell, cast, state, foe, content } = setup();
    content.statuses.weird = {
      ...required(content.statuses.frightened),
      id: 'weird',
      implies: ['frightened'],
      endsOn: [
        {
          saveAt: 'endOfTurn',
          ability: 'wis',
          dc: 15,
          onFail: [{ e: 'damage', type: 'psychic', amount: { dice: '5d10' } }],
        },
      ],
    };
    spell('weird', [], {
      spell: { level: 9, school: 'illusion', duration: { minutes: 1 }, components: ['V'], concentration: true },
      resolution: { kind: 'save', ability: 'wis', dc: 15 },
      outcomes: {
        onSaveFail: [
          { e: 'damage', type: 'psychic', amount: { dice: '10d10' } },
          { e: 'applyStatus', status: 'weird', duration: 'concentration' },
        ],
        onSaveSuccess: 'half',
      },
    });
    reseed(
      state,
      seedWhere([...Array(10).fill(10), 20], (rolls) => rolls[10] === 2),
    );
    cast('weird');
    expect(foe.statuses[0]?.statusId).toBe('weird');
    const tick = (n: number) => {
      giveTurn(state, foe.id, content);
      reseed(state, roll(n));
      const events: GameEvent[] = [];
      turnEndRules(state, foe.id, content, undefined, events);
      expect(eventsOf(events, 'roll')).toHaveLength(1);
      return eventsOf(events, 'damage');
    };
    const dmg = tick(2)[0];
    expect(dmg?.parts[0]?.rolls).toHaveLength(5);
    expect(dmg?.source).toBe(hero);
    expect(tick(20)).toHaveLength(0);
    expect(foe.statuses).toHaveLength(0);
  });
  it('Foresight supplies advantage without immunity to surprise', () => {
    const { state, content, status } = setup();
    content.statuses.foresight = {
      ...required(content.statuses.bless),
      id: 'foresight',
      modifiers: [
        { m: 'rollMode', on: { roll: 'd20Test' }, mode: 'advantage' },
        { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'disadvantage' },
      ],
    };
    status('foresight', hero);
    delete state.combat;
    state.mode = 'exploration';
    const out: GameEvent[] = [];
    startCombat(state, { participants: [hero, 'foe'], surprised: [hero, 'foe'] }, content, out);
    expect(eventsOf(out, 'combatStarted')[0]?.surprise).toEqual([hero, 'foe']);
    expect(prepareD20(state, { who: hero, kind: 'save', ability: 'wis' }, content).advantage).toBe(true);
    expect(
      prepareD20(state, { who: 'foe', against: hero, kind: 'attack', attack: { kind: 'meleeWeapon' } }, content)
        .disadvantage,
    ).toBe(true);
  });
  it('Psychic Scream ignores creatures of Intelligence 2 or less', () => {
    const { spell, cast, foe } = setup();
    foe.abilities.int = 2;
    spell('psychicScream', [], {
      resolution: { kind: 'save', ability: 'int', dc: 30 },
      outcomes: { onSaveFail: [{ e: 'applyStatus', status: 'stunned' }] },
    });
    expect(eventsOf(cast('psychicScream'), 'roll')).toEqual([]);
    expect(foe.statuses).toEqual([]);
  });
  it('Wish sustains duplicated Haste until concentration ends, with just one IX declaration', () => {
    const { content, spell, cast, mage, state } = setup();
    spell('wish', [], { variants: [wishDuplicateVariant(required(content.actions.haste))] });
    const events = cast('wish', { entities: [hero] }, 'haste');
    expect(eventsOf(events, 'actionDeclared').map((e) => e.action)).toEqual(['wish']);
    expect(eventsOf(events, 'castCommitted').map((e) => e.action)).toEqual(['wish']);
    expect(mage.concentration?.actionId).toBe('haste');
    expect(mage.statuses.find((s) => s.statusId === 'haste')?.concentrationOf).toBe(hero);
    endConcentration(state, hero, content, []);
    expect(mage.statuses.some((s) => s.statusId === 'haste')).toBe(false);
    expect(mage.resources.spellSlot?.byLevel?.[2]).toBe(1);
  });
  it.each(['magicMissile', 'scorchingRay', 'restore'])('Wish resolves %s with just the IX slot', (variant) => {
    const { content, spell, cast, mage, foe } = setup();
    const wish = spell('wish', [], {
      variants: [
        wishDuplicateVariant(required(content.actions.magicMissile)),
        wishDuplicateVariant(required(content.actions.scorchingRay)),
        {
          id: 'restore',
          name: 'restore',
          patch: {
            targeting: { type: 'area', origin: 'self', shape: 'emanation', size: { ft: 60 } },
            outcomes: { always: [{ e: 'partyRestoration' }] },
          },
        },
      ],
    });
    expect(() => wishDuplicateVariant(wish)).toThrow();
    mage.hp.current = 1;
    const ev = cast('wish', variant === 'restore' ? {} : target, variant);
    expect(mage.resources.spellSlot?.byLevel?.[8]).toBe(0);
    expect(eventsOf(ev, 'castCommitted')).toHaveLength(1);
    if (variant === 'restore') {
      expect(mage.hp.current).toBe(mage.hp.max);
      expect(foe.hp.current).toBe(500);
    } else expect(foe.hp.current).toBeLessThan(500);
  });
});
