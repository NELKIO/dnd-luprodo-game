import {
  ALL_EXCEPT_FORCE,
  applyCommand,
  applyDamage,
  applyStatus,
  compileMap,
  createInitialState,
  effectiveAction,
  type GameEvent,
  ownActions,
  resolveAction,
  startCombat,
  type TargetSpec,
  turnStartRules,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { ninthLoc } from '../packs/core-srd521/ninthLoc';
import { tier18Loc } from '../packs/core-srd521/tier18Loc';
import { academyHall, loadBundle, validateBundle } from '../src';

const content = loadBundle(['core-srd521']);
const map = compileMap(academyHall);
const classes = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
];
const spells = [
  'meteorSwarm',
  'powerWordKill',
  'powerWordHeal',
  'massHeal',
  'timeStop',
  'wish',
  'foresight',
  'psychicScream',
  'weird',
  'stormOfVengeance',
  'truePolymorph',
  'bladeOfDisaster',
];
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture');
  return value;
}
function fixture(classId = 'wizard', level = 18, subclassId?: string) {
  const state = createInitialState({
    seed: 'wave4a-srd',
    content,
    map,
    scenario: {
      id: 'wave4a',
      mapId: academyHall.id,
      dialogues: [],
      encounters: {},
      party: [{ templateId: 'bandit', spawnId: 'teamA_1', controller: 'player' }],
      npcs: [{ templateId: 'bandit', spawnId: 'teamB_1', faction: 'hostile' }],
    },
  });
  const hero = required(state.entities.teamA_1);
  const foe = required(state.entities.teamB_1);
  hero.classes = [{ classId, level, subclassId }];
  hero.abilities = { str: 16, dex: 20, con: 16, int: 20, wis: 20, cha: 20 };
  hero.pos = { x: 5, y: 0, z: 12 };
  foe.pos = { x: 10, y: 0, z: 12 };
  hero.actions = [...spells, 'magicMissile', 'scorchingRay'];
  hero.reactions = [];
  hero.resources = {};
  if (classId === 'wizard') hero.spellbook = ['magicMissile', 'scorchingRay'];
  const events: GameEvent[] = [];
  function cast(action: string, targets: TargetSpec, variant?: string) {
    const slots = [0, 0, 0, 0, 0, 0, 0, 0, 1];
    hero.resources.spellSlot = { max: 1, current: 1, byLevelMax: [...slots], byLevel: slots };
    startCombat(state, { participants: [hero.id] }, content, events);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action, targets, variant, slotLevel: 9 },
      content,
      undefined,
      events,
    );
    expect(hero.resources.spellSlot.byLevel?.[8]).toBe(0);
  }
  return { state, hero, foe, cast, events };
}

describe('SRD 5.2.1: levels 17–18', () => {
  it('validates independently of the extended pack and exposes all 18 levels', () => {
    expect(validateBundle(content)).toEqual({ errors: [], warnings: [] });
    expect(Object.keys(content.classes).sort()).toEqual(classes);
    for (const id of classes) {
      const levels = required(content.classes[id]).levels.filter((row) => row.level <= 18);
      expect(
        levels.map((l) => l.level),
        id,
      ).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
      const count = levels
        .flatMap((l) => l.choices ?? [])
        .reduce((n, c) => n + (c.c === 'spells' && c.maxLevel !== 0 ? c.count : 0), 0);
      if (['paladin', 'ranger', 'warlock'].includes(id)) expect(count, id).toBe(14);
      else if (id === 'wizard') expect(count).toBe(40);
      else if (content.classes[id]?.spellcasting) expect(count, id).toBe(20);
    }
  });
  it.each(classes)('applies both level-ups for %s with real grants, resources and slot tables', (id) => {
    const sub = Object.values(content.subclasses).find((s) => s.classId === id);
    const { state, hero } = fixture(id, 16, sub?.id);
    hero.actions = ['magicMissile', 'scorchingRay'];
    state.xp = 265000;
    let next = state;
    for (const level of [17, 18]) {
      const r = applyCommand(next, { t: 'levelUp', actor: hero.id }, content, map);
      if (!r.ok) throw new Error(`${id} ${level}: ${JSON.stringify(r.reasons)}`);
      next = r.state;
      const actor = required(next.entities[hero.id]);
      expect(actor.classes[0]?.level).toBe(level);
      const pool = actor.resources.spellSlot?.byLevelMax;
      const progression = content.classes[id]?.spellcasting?.progression;
      if (progression === 'full') expect(pool).toEqual([4, 3, 3, 3, level === 17 ? 2 : 3, 1, 1, 1, 1]);
      if (progression === 'half') expect(pool).toEqual([4, 3, 3, 3, 1]);
      if (progression === 'pact') {
        expect(pool).toEqual([0, 0, 0, 0, 4]);
        expect(actor.resources.mysticArcanum9?.max).toBe(1);
        const arcanum = required(content.actions[required(actor.mysticArcanum?.[9])]);
        expect(effectiveAction(arcanum, {}, actor).costs).toEqual([{ res: 'mysticArcanum9', amount: 1 }]);
      }
      if (id === 'fighter') expect(actor.resources).toMatchObject({ actionSurge: { max: 2 }, indomitable: { max: 3 } });
      if (id === 'barbarian') expect(actor.resources.rage?.max).toBe(6);
      if (id === 'monk') expect(actor.resources.focus?.max).toBe(level);
      if (id === 'cleric') expect(actor.resources.channelDivinity?.max).toBe(level === 17 ? 3 : 4);
      if (id === 'druid') expect(actor.resources.wildShape?.max).toBe(4);
      if (id === 'sorcerer') expect(actor.resources.sorceryPoints?.max).toBe(level);
      if (id === 'wizard' && level === 18) {
        expect(actor.spellMastery).toEqual({ 1: 'magicMissile', 2: 'scorchingRay' });
        expect(effectiveAction(required(content.actions.magicMissile), {}, actor).costs).toEqual([]);
      }
    }
  });
  it('unlocks Witch Sight at 15 and has enough distinct invocations for the 18th-level pick', () => {
    const known = new Set<string>();
    for (const row of required(content.classes.warlock).levels) {
      for (const g of row.grants ?? [])
        if ('feature' in g && ['agonizingBlast', 'repellingBlast'].includes(g.feature)) known.add(g.feature);
      for (const choice of row.choices ?? []) {
        if (choice.c !== 'feature' || choice.id !== 'invocations') continue;
        const pool = required(content.lists[choice.from]).items;
        expect(pool.includes('coreWitchSight')).toBe(row.level >= 15);
        const picks = pool.filter((id) => !known.has(id)).slice(0, choice.count);
        expect(picks).toHaveLength(choice.count);
        for (const id of picks) known.add(id);
      }
      if (row.level >= 17) expect(known.size).toBe(row.level === 17 ? 9 : 10);
    }
  });
  it('maximizes an upcast Life Domain heal without rolling extra dice', () => {
    const { state, hero, events } = fixture('cleric', 17, 'lifeDomain');
    hero.features = ['supremeHealing', 'discipleOfLife'];
    hero.hp = { current: 1, max: 200, temp: 0 };
    hero.resources.spellSlot = { max: 1, current: 1, byLevel: [0, 0, 1], byLevelMax: [0, 0, 1] };
    const targets = { entities: [hero.id] };
    const opts = { slotLevel: 3 };
    expect(validateAction(state, hero.id, 'cureWounds', targets, opts, content).reasons).toEqual([]);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'cureWounds', targets, ...opts },
      content,
      undefined,
      events,
    );
    expect(hero.hp.current).toBe(1 + 6 * 8 + 5 + 2 + 3);
  });
  it('restores only missing inspiration and only once in the encounter', () => {
    const { state, hero, events } = fixture('bard');
    hero.resources.bardicInspiration = { current: 1, max: 5 };
    startCombat(state, { participants: [hero.id] }, content, events);
    expect(hero.resources.bardicInspiration.current).toBe(2);
    hero.resources.bardicInspiration.current = 0;
    turnStartRules(state, hero.id, content, undefined, events);
    expect(hero.resources.bardicInspiration.current).toBe(0);
  });
  it('applies both Brutal Strike riders on the same Strength attack', () => {
    const { state, hero, foe, events } = fixture('barbarian', 17);
    hero.abilities.str = 20;
    hero.abilities.dex = 12;
    foe.pos.x = 6;
    foe.hp.max = foe.hp.current = 500;
    hero.actions.push('meleeAttack');
    startCombat(state, { participants: [hero.id] }, content, events);
    for (const [action, variant] of [
      ['recklessAttack'],
      ['brutalStrike', 'hamstring_staggering'],
      ['meleeAttack'],
    ] as const)
      resolveAction(
        state,
        {
          t: 'useAction',
          actor: hero.id,
          action,
          variant,
          targets: action === 'meleeAttack' ? { entities: [foe.id] } : {},
        },
        content,
        undefined,
        events,
      );
    expect(foe.statuses.map((s) => s.statusId)).toEqual(
      expect.arrayContaining(['hamstrung', 'staggeringBlow', 'staggeredSave']),
    );
    expect(hero.statuses.map((s) => s.statusId)).not.toContain('brutalReady');
    expect(
      events
        .filter((e) => e.t === 'damage')
        .flatMap((e) => e.parts)
        .filter((p) => p.dice === '1d10'),
    ).toHaveLength(2);
  });
  it('spends Focus for Superior Defense and ends it on incapacitation', () => {
    const { state, hero, foe, events } = fixture('monk');
    hero.resources.focus = { current: 18, max: 18 };
    hero.reactionPolicy.superiorDefense = 'auto';
    startCombat(state, { participants: [hero.id] }, content, events);
    expect(hero.resources.focus.current).toBe(15);
    expect(hero.statuses.map((s) => s.statusId)).toContain('superiorDefense');
    required(state.combat).turn.actorId = foe.id;
    foe.actions.push('powerWordStun');
    const slots = [0, 0, 0, 0, 0, 0, 0, 1];
    foe.resources.spellSlot = { current: 1, max: 1, byLevel: slots, byLevelMax: [...slots] };
    resolveAction(
      state,
      { t: 'useAction', actor: foe.id, action: 'powerWordStun', targets: { entities: [hero.id] }, slotLevel: 8 },
      content,
      undefined,
      events,
    );
    expect(hero.statuses.map((s) => s.statusId)).toContain('powerWordStun');
    expect(hero.statuses.map((s) => s.statusId)).not.toContain('superiorDefense');
  });
  it.each([17, 18])('links Quivering Palm to one target and releases it at level %i', (level) => {
    const { state, hero, foe, events } = fixture('monk', level, 'openHand');
    foe.pos.x = 6;
    foe.hp.max = foe.hp.current = 500;
    hero.actions.push('unarmedStrike');
    hero.equipment = {};
    hero.resources.focus = { current: 17, max: 17 };
    hero.reactionPolicy.superiorDefense = 'off';
    hero.reactionPolicy.quiveringPalm = 'auto';
    startCombat(state, { participants: [hero.id] }, content, events);
    const targets = { entities: [foe.id] };
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'unarmedStrike', targets },
      content,
      undefined,
      events,
    );
    expect(hero.resources.focus.current).toBe(13);
    expect(foe.statuses.find((s) => s.statusId === 'quiveringPalm')?.duration).toEqual({ hours: level * 24 });
    expect(hero.statuses.find((s) => s.statusId === 'quiveringPalmLink')?.sourceId).toBe(foe.id);
    expect(required(state.combat).turn.attacksLeft).toBe(1);
    const variant = level === 17 ? 'release' : 'strike';
    const before = foe.hp.current;
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'endQuiveringPalm', variant, targets },
      content,
      undefined,
      events,
    );
    expect(foe.statuses.map((s) => s.statusId)).not.toContain('quiveringPalm');
    expect(hero.statuses.map((s) => s.statusId)).not.toContain('quiveringPalmLink');
    expect(required(state.combat).turn.attacksLeft).toBe(variant === 'release' ? 1 : 0);
    expect(foe.hp.current < before).toBe(variant === 'strike');
  });
  it('summons a brief Dragon Companion without concentration or a slot', () => {
    const { state, hero, events } = fixture('sorcerer', 18, 'draconic');
    hero.resources.dragonCompanion = { current: 1, max: 1 };
    const targets = { point: { x: 8, y: 0, z: 12 } };
    expect(validateAction(state, hero.id, 'dragonCompanion', targets, { variant: 'brief' }, content).reasons).toEqual(
      [],
    );
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'dragonCompanion', variant: 'brief', targets },
      content,
      undefined,
      events,
    );
    expect(hero.resources.dragonCompanion.current).toBe(0);
    expect(hero.concentration).toBeUndefined();
    expect(
      Object.values(state.entities).some((c) => c.summon?.ownerId === hero.id && c.templateId === 'draconicSpirit'),
    ).toBe(true);
  });
  it('grants Swift Quiver shots for a weapon in the ranged slot', () => {
    const { state, hero, foe, events } = fixture('ranger');
    hero.actions.push('rangedAttack', 'swiftQuiver');
    foe.hp.max = foe.hp.current = 500;
    const slots = [0, 0, 0, 0, 1];
    hero.resources.spellSlot = { current: 1, max: 1, byLevel: slots, byLevelMax: [...slots] };
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'swiftQuiver', targets: { entities: [foe.id, foe.id] }, slotLevel: 5 },
      content,
      undefined,
      events,
    );
    expect(events.filter((e) => e.t === 'roll')).toHaveLength(2);
    expect(ownActions(state, hero, content)).toContain('swiftQuiverShots');
    const targets = { entities: [foe.id, foe.id] };
    expect(validateAction(state, hero.id, 'swiftQuiverShots', targets, {}, content).reasons).toEqual([]);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'swiftQuiverShots', targets },
      content,
      undefined,
      events,
    );
    expect(events.filter((e) => e.t === 'roll')).toHaveLength(4);
  });
  it('uses the core resistances and the six distinct two-rider combinations', () => {
    expect(content.statuses.superiorDefense?.modifiers).toContainEqual({
      m: 'resistance',
      level: 'resist',
      types: ALL_EXCEPT_FORCE,
    });
    expect(content.actions.brutalStrike?.variants?.filter((v) => v.id.includes('_'))).toHaveLength(6);
    expect(content.features.feralSenses?.modifiers).toContainEqual({
      m: 'sense',
      sense: 'blindsight',
      range: { m: 9 },
    });
  });
});

describe('SRD 5.2.1: circle IX', () => {
  it('lists every IX spell for exactly the declared classes and offers no ninth-circle duplicates', () => {
    expect(
      Object.values(content.actions)
        .filter((a) => a.spell?.level === 9)
        .map((a) => a.id)
        .sort(),
    ).toEqual([...spells].sort());
    for (const id of spells) {
      const action = required(content.actions[id]);
      expect(action.costs).toEqual([{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }]);
      const lists = classes.filter((c) => content.lists[`${c}Spells`]?.items.includes(id));
      expect(lists, id).toEqual([...(action.spell?.lists ?? [])].sort());
      expect(lists.length).toBeGreaterThan(0);
    }
    const copies = required(content.actions.wish?.variants).filter((v) => v.patch.spell);
    expect(copies.length).toBeGreaterThanOrEqual(8);
    for (const v of copies) expect(required(content.actions[v.id]?.spell).level).toBeLessThan(9);
  });
  it('provides paired metric text for all records and variants', () => {
    const ru = { ...ninthLoc('ru'), ...tier18Loc('ru') };
    const en = { ...ninthLoc('en'), ...tier18Loc('en') };
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const lang of ['ru', 'en'] as const) {
      const dict = content.loc[lang];
      for (const [key, text] of Object.entries(lang === 'ru' ? ru : en)) {
        expect(dict[key], key).toBe(text);
        expect(text, key).not.toMatch(/(?:\d|\})[\s‑-]*(?:ft|feet|foot|фт|фут\p{L}*)(?!\p{L})/iu);
      }
      for (const id of spells) {
        const action = required(content.actions[id]);
        for (const key of [action.name, action.description, ...(action.variants ?? []).map((v) => v.name)])
          expect(dict[key], key).toBeTruthy();
      }
    }
  });
  it('requires four distinct visible points only on Meteor Swarm submission', () => {
    const { state, hero, foe } = fixture();
    const action = 'meteorSwarm';
    const cmd = { t: 'useAction', actor: hero.id, action, slotLevel: 9 } as const;
    const slots = [0, 0, 0, 0, 0, 0, 0, 0, 1];
    hero.resources.spellSlot = { max: 1, current: 1, byLevelMax: [...slots], byLevel: slots };
    startCombat(state, { participants: [hero.id] }, content, []);
    expect(effectiveAction(required(content.actions[action]), cmd, hero).targeting).toMatchObject({
      minPoints: 4,
      maxPoints: 4,
    });
    expect(validateAction(state, hero.id, action, {}, cmd, content, map).ok).toBe(true);
    const points = [0, 0.15, 0.3, 0.45].map((dx) => ({ ...foe.pos, x: foe.pos.x + dx }));
    const submit = (targets: TargetSpec) => applyCommand(state, { ...cmd, targets }, content, map);
    for (const targets of [
      {},
      { point: foe.pos },
      { point: foe.pos, points },
      ...[0, 1, 2, 3].map((n) => ({ points: points.slice(0, n) })),
      { points: [...points, { ...foe.pos, x: 11 }] },
      { points: [...points.slice(0, 3), { ...foe.pos }] },
    ])
      expect(submit(targets)).toMatchObject({ ok: false, reasons: [{ code: 'invalidPoint' }] });
    expect(hero.resources.spellSlot.current).toBe(1);
    expect(submit({ points }).ok).toBe(true);
    expect(submit({ point: foe.pos, points: points.slice(1) }).ok).toBe(true);
    applyStatus(state, hero.id, 'blinded', { sourceId: foe.id }, content, []);
    expect(submit({ points })).toMatchObject({ ok: false, reasons: [{ code: 'noLineOfSight' }] });
  });
  it('resolves four overlapping meteors as one save and two damage types', () => {
    const { foe, cast, events } = fixture();
    foe.pos.x = 23;
    foe.hp.max = foe.hp.current = 500;
    foe.abilities.dex = 1;
    cast('meteorSwarm', { points: [21, 22, 23, 24].map((x) => ({ ...foe.pos, x })) });
    expect(events.filter((e) => e.t === 'roll' && e.roll.kind === 'save')).toHaveLength(1);
    expect(events.filter((e) => e.t === 'damage').map((d) => [d.target, d.type, d.parts[0]?.rolls.length])).toEqual([
      [foe.id, 'fire', 20],
      [foe.id, 'bludgeoning', 20],
    ]);
  });
  it('starts the staged storm only after the initial thunderclap', () => {
    const { state, hero, foe, cast, events } = fixture('druid');
    foe.pos.x = 110;
    foe.abilities.con = 1;
    foe.hp.max = foe.hp.current = 500;
    cast('stormOfVengeance', { point: foe.pos });
    const damage = () => events.filter((e) => e.t === 'damage').map((e) => e.type);
    expect(damage()).toEqual(['thunder']);
    turnStartRules(state, hero.id, content, undefined, events);
    expect(damage()).toEqual(['thunder', 'acid']);
  });
  it('lets the caster divide Mass Heal and cleanse both targets', () => {
    const { state, hero, foe, cast } = fixture('cleric');
    foe.faction = hero.faction;
    for (const c of [hero, foe]) {
      c.hp = { max: 800, current: 1, temp: 0 };
      applyStatus(state, c.id, 'poisoned', { sourceId: c.id, duration: 'permanent' }, content, []);
    }
    cast('massHeal', { entities: [hero.id, foe.id], healing: { [hero.id]: 300, [foe.id]: 400 } });
    expect([hero.hp.current, foe.hp.current]).toEqual([301, 401]);
    expect([...hero.statuses, ...foe.statuses]).toEqual([]);
  });
  it('restores all HP and removes stun with Power Word Heal', () => {
    const { state, hero, foe, cast } = fixture('cleric');
    foe.faction = hero.faction;
    foe.hp.current = 1;
    applyStatus(state, foe.id, 'stunned', { sourceId: foe.id, duration: 'permanent' }, content, []);
    cast('powerWordHeal', { entities: [foe.id] });
    expect(foe.hp.current).toBe(foe.hp.max);
    expect(foe.statuses).toEqual([]);
  });
  it('grants consecutive turns and no extra slot', () => {
    const { state, hero, cast } = fixture();
    cast('timeStop', {});
    expect(state.combat?.extraTurns?.actorId).toBe(hero.id);
  });
  it('casts Foresight without concentration', () => {
    const { hero, cast } = fixture();
    cast('foresight', { entities: [hero.id] });
    expect(hero.statuses.map((s) => s.statusId)).toContain('foresight');
    expect(hero.concentration).toBeUndefined();
  });
  it.each(['weird', 'psychicScream'])('applies %s on a failed save', (id) => {
    const { foe, cast } = fixture();
    foe.hp.max = foe.hp.current = 500;
    foe.abilities.int = foe.abilities.wis = 3;
    cast(id, id === 'weird' ? { point: foe.pos } : { entities: [foe.id] });
    expect(foe.statuses.map((s) => s.statusId)).toContain(id);
    expect(foe.hp.current).toBeLessThan(500);
  });
  it('kills at the threshold and spends the only slot', () => {
    const { foe, cast } = fixture();
    foe.hp.max = foe.hp.current = 100;
    cast('powerWordKill', { entities: [foe.id] });
    expect(foe.life.state).toBe('dead');
  });
  it('consumes Death Ward without changing HP when Power Word Kill would kill outright', () => {
    const { state, foe, cast } = fixture();
    foe.hp.max = foe.hp.current = 83;
    foe.actions.push('deathWard');
    foe.resources.spellSlot = { max: 1, current: 1, byLevel: [0, 0, 0, 1], byLevelMax: [0, 0, 0, 1] };
    const targets = { entities: [foe.id] };
    resolveAction(
      state,
      { t: 'useAction', actor: foe.id, action: 'deathWard', targets, slotLevel: 4 },
      content,
      undefined,
      [],
    );
    expect(foe.statuses.map((s) => s.statusId)).toContain('deathWard');
    cast('powerWordKill', targets);
    expect(foe.life.state).toBe('alive');
    expect(foe.hp.current).toBe(83);
    expect(foe.statuses.map((s) => s.statusId)).not.toContain('deathWard');
  });
  it('duplicates Haste without a second slot and preserves concentration', () => {
    const { hero, cast } = fixture();
    cast('wish', { entities: [hero.id] }, 'haste');
    expect(hero.concentration?.actionId).toBe('haste');
    expect(hero.statuses.some((s) => s.statusId === 'haste')).toBe(true);
  });
  it('applies the CR cap and grants the selected form’s attack', () => {
    const { state, hero, cast } = fixture();
    const targets = { entities: [hero.id] };
    hero.classes = [{ classId: 'wizard', level: 16 }];
    const check = validateAction(
      state,
      hero.id,
      'truePolymorph',
      targets,
      { variant: 'adultRedDragon', slotLevel: 9 },
      content,
    );
    expect(check.reasons).toContainEqual(expect.objectContaining({ code: 'polymorphCrTooHigh' }));
    hero.classes[0] = { classId: 'wizard', level: 18 };
    cast('truePolymorph', targets, 'adultRedDragon');
    expect(ownActions(state, hero, content)).toContain('dragonRend');
    expect(hero.hp.temp).toBe(256);
  });
  it('keeps the dragon form after depleting temporary HP while its caster maintains concentration', () => {
    const { state, hero, foe, cast, events } = fixture();
    foe.faction = hero.faction;
    foe.classes = [{ classId: 'fighter', level: 18 }];
    cast('truePolymorph', { entities: [foe.id] }, 'adultRedDragon');
    expect(foe.hp.temp).toBe(256);
    applyDamage(state, foe.id, { amount: 256, type: 'force', parts: [], crit: false }, content, events);
    expect(foe.hp.temp).toBe(0);
    expect(hero.concentration?.actionId).toBe('truePolymorph');
    expect(ownActions(state, foe, content)).toContain('dragonRend');
  });
  it('creates a positional blade commanded by the caster, not another combatant', () => {
    const { state, hero, cast } = fixture();
    cast('bladeOfDisaster', { point: { x: 8, y: 0, z: 12 } });
    expect(state.hazards.find((h) => h.hazard === 'bladeOfDisaster')?.concentrationOf).toBe(hero.id);
    expect(hero.grantedActions?.map((g) => g.action)).toContain('commandBladeOfDisaster');
    expect(content.actions.bladeOfDisasterStrike?.resolution).toMatchObject({ critMin: 18, critDiceMultiplier: 3 });
  });
});
