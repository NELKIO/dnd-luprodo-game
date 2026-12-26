import { describe, expect, it } from 'vitest';
import {
  type Ability,
  type ActionId,
  applyCommand,
  applyDamage,
  applyStatus,
  type Command,
  type CompiledMap,
  type ContentBundle,
  type Creature,
  compileMap,
  createInitialState,
  evaluateValue,
  featuresOf,
  findPath,
  flatDistance,
  footprintRadius,
  type GameEvent,
  type GameState,
  movementBlockers,
  ownActions,
  queries,
  validateAction,
} from '../src';
import { required } from './fixtures/campaign';
import { reseed, seedWhere } from './fixtures/duel';
import { brush, makeMapDef, v } from './fixtures/miniMap';

// Content depends on rules, not vice versa. Load real packs at test runtime only.
const packsPath = '../../content/src/index.ts';
const { loadBundle, STAGE0_PACKS } = await import(packsPath);
const baseContent: ContentBundle = loadBundle(STAGE0_PACKS);

const FLAT_FLOOR = [brush('floor', 'floor', v(0, -0.2, 0), v(24, 0, 24))];
const ARENA_MAP: CompiledMap = compileMap(
  makeMapDef({
    id: 'arena12',
    size: { w: 24, d: 24 },
    brushes: FLAT_FLOOR,
    spawns: [
      { id: 'hero', entityTemplate: 'hero', faction: 'party', pos: v(10, 0, 10), facing: 0 },
      { id: 'ally', entityTemplate: 'ally', faction: 'party', pos: v(8, 0, 10), facing: 0 },
      { id: 'ally2', entityTemplate: 'ally', faction: 'party', pos: v(10, 0, 8), facing: 0 },
      { id: 'ally3', entityTemplate: 'ally', faction: 'party', pos: v(8, 0, 8), facing: 0 },
      { id: 'foe', entityTemplate: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), facing: Math.PI },
      { id: 'foe2', entityTemplate: 'foe', faction: 'hostile', pos: v(13, 0, 10), facing: Math.PI },
    ],
  }),
);

interface ActorSpec {
  id: string;
  faction: 'party' | 'hostile';
  controller?: 'p1' | 'ai';
  pos: { x: number; y: number; z: number };
  classId?: string;
  subclassId?: string;
  level?: number;
  abilities?: Record<Ability, number>;
  hp?: number;
  ac?: number;
  actions?: ActionId[];
  reactions?: string[];
  features?: string[];
  equipment?: Partial<Record<'body' | 'mainHand' | 'offHand' | 'ranged', string>>;
  inventory?: string[];
  skills?: Record<string, 1 | 2>;
  slots?: number[];
  resources?: Record<string, { current: number; max: number }>;
  spellcasting?: { ability: Ability };
}

function makeCombat(specs: ActorSpec[], seed = 'class12', startTurnOf = specs[0]?.id ?? 'hero') {
  const content: ContentBundle = {
    ...baseContent,
    creatures: { ...baseContent.creatures },
  };
  const partySpawns: { templateId: string; spawnId: string; controller: 'p1' | 'ai' }[] = [];
  const npcSpawns: { templateId: string; spawnId: string; faction: 'hostile' }[] = [];
  const mapSpawns = specs.map((sp) => {
    const cls = sp.classId ? content.classes[sp.classId] : undefined;
    const lvl = sp.level ?? 3;
    const classes = sp.classId
      ? [{ classId: sp.classId, level: lvl, ...(sp.subclassId ? { subclassId: sp.subclassId } : {}) }]
      : [];
    const tmplId = `t_${sp.id}`;
    content.creatures[tmplId] = {
      id: tmplId,
      source: 'original',
      license: 'project',
      name: `test.${sp.id}`,
      kind: sp.faction === 'party' ? 'character' : 'monster',
      size: 'medium',
      creatureType: 'humanoid',
      abilities: sp.abilities ?? { str: 16, dex: 14, con: 14, int: 10, wis: 14, cha: 16 },
      speed: { m: 9 },
      hp: { max: sp.hp ?? 60 },
      ...(sp.ac !== undefined ? { ac: { value: sp.ac } } : {}),
      classes,
      ...(sp.spellcasting ? { spellcasting: sp.spellcasting } : {}),
      proficiencies: {
        saves: cls ? [...cls.saves] : [],
        skills: sp.skills ?? {},
        weapons: cls ? [...cls.proficiencies.weapons] : ['simple', 'martial'],
        armor: cls ? [...cls.proficiencies.armor] : ['light', 'medium', 'heavy', 'shield'],
      },
      features: sp.features ?? [],
      actions: [
        'meleeAttack',
        'rangedAttack',
        'unarmedStrike',
        'dash',
        'disengage',
        'dodge',
        'help',
        ...(sp.actions ?? []),
      ],
      reactions: ['opportunityAttack', ...(sp.reactions ?? [])],
      equipment: sp.equipment ?? {},
      inventory: sp.inventory ?? [],
      modelKey: 'test',
    };
    if (sp.faction === 'party') {
      partySpawns.push({ templateId: tmplId, spawnId: sp.id, controller: sp.controller ?? 'p1' });
    } else {
      npcSpawns.push({ templateId: tmplId, spawnId: sp.id, faction: 'hostile' });
    }
    return { id: sp.id, entityTemplate: tmplId, faction: sp.faction, pos: sp.pos, facing: 0 };
  });

  const map = compileMap(makeMapDef({ id: 'arena12', size: { w: 24, d: 24 }, brushes: FLAT_FLOOR, spawns: mapSpawns }));
  const state = createInitialState({
    seed,
    map,
    content,
    scenario: {
      id: 'test-classes',
      mapId: 'arena12',
      party: partySpawns,
      npcs: npcSpawns,
      encounters: {},
      dialogues: [],
    },
  });

  // Populate class features, grants, resources and spell slots cleanly.
  for (const sp of specs) {
    const c = state.entities[sp.id] as Creature;
    c.features = featuresOf(c, content);
    for (const fid of c.features) {
      const fdef = content.features[fid];
      for (const g of fdef?.grants?.resources ?? []) {
        const max = evaluateValue(g.max, { state, content, roles: { self: c.id } });
        c.resources[g.res] = { current: max, max };
      }
    }
    if (sp.resources) {
      for (const [k, v] of Object.entries(sp.resources)) c.resources[k] = { ...v };
    }
    if (sp.slots) {
      const total = sp.slots.reduce((a, b) => a + b, 0);
      c.resources.spellSlot = { current: total, max: total, byLevel: [...sp.slots], byLevelMax: [...sp.slots] };
    } else if (sp.classId && content.classes[sp.classId]?.spellcasting) {
      const maxByLevel: number[] = [];
      for (const cl of c.classes) {
        const levels = content.classes[cl.classId]?.levels ?? [];
        for (const l of levels) {
          if (l.level > cl.level) continue;
          for (const g of l.grants ?? []) {
            if (
              'modifier' in g &&
              g.modifier.m === 'resourceMax' &&
              g.modifier.res === 'spellSlot' &&
              g.modifier.level
            ) {
              const i = g.modifier.level - 1;
              while (maxByLevel.length <= i) maxByLevel.push(0);
              maxByLevel[i] =
                (maxByLevel[i] ?? 0) + evaluateValue(g.modifier.add, { state, content, roles: { self: c.id } });
            }
          }
        }
      }
      while (maxByLevel.length && maxByLevel.at(-1) === 0) maxByLevel.pop();
      if (maxByLevel.length) {
        const total = maxByLevel.reduce((a, b) => a + b, 0);
        c.resources.spellSlot = { current: total, max: total, byLevel: [...maxByLevel], byLevelMax: [...maxByLevel] };
      }
    }
    if (sp.controller) c.controller = sp.controller;
  }

  const ordered = [startTurnOf, ...specs.map((s) => s.id).filter((id) => id !== startTurnOf)];
  state.mode = 'combat';
  state.combat = {
    round: 1,
    index: 0,
    order: ordered.map((entityId, i) => ({ entityId, initiative: 20 - i, tiebreak: 0 })),
    turn: {
      actorId: startTurnOf,
      movementLeft: queries.speed(state, startTurnOf, content),
      actionUsed: 0,
      bonusUsed: false,
      reactionUsed: {},
      attacksLeft: 0,
      spellSlotSpentThisTurn: false,
    },
  };
  return { state, content, map };
}

function run(state: GameState, cmd: Command, content: ContentBundle, map: CompiledMap) {
  const r = applyCommand(state, cmd, content, map);
  if (!r.ok) throw new Error(`Command ${cmd.t} failed: ${JSON.stringify(r.reasons)}`);
  return r;
}

function eventsOf<T extends GameEvent['t']>(events: readonly GameEvent[], t: T): Extract<GameEvent, { t: T }>[] {
  return events.filter((e): e is Extract<GameEvent, { t: T }> => e.t === t);
}

// ─── 1. Варвар (Barbarian + Berserker) ───────────────────────────────────────

describe('Варвар (Barbarian + Berserker)', () => {
  it('Защита без доспехов = 10 + Лов + Тел и работает со щитом', () => {
    const { state, content } = makeCombat([
      {
        id: 'barb',
        faction: 'party',
        pos: v(10, 0, 10),
        classId: 'barbarian',
        subclassId: 'berserker',
        level: 3,
        abilities: { str: 16, dex: 14, con: 16, int: 8, wis: 10, cha: 10 }, // +2 DEX, +3 CON → 15
        equipment: { mainHand: 'longsword' },
      },
      { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10) },
    ]);
    expect(queries.ac(state, 'barb', content)).toBe(15);

    const { state: withShield, content: c2 } = makeCombat([
      {
        id: 'barb',
        faction: 'party',
        pos: v(10, 0, 10),
        classId: 'barbarian',
        level: 3,
        abilities: { str: 16, dex: 14, con: 16, int: 8, wis: 10, cha: 10 },
        equipment: { mainHand: 'longsword', offHand: 'shield' },
      },
      { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10) },
    ]);
    expect(queries.ac(withShield, 'barb', c2)).toBe(17);
  });

  it('Ярость даёт +2 к урону ближним оружием Силы, сопротивление ½ физическому урону, но не усиливает Ловкость', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'barb',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'barbarian',
          level: 3,
          abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
          equipment: { mainHand: 'greataxe' },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80, equipment: { mainHand: 'longsword' } },
      ],
      hitSeed,
    );

    const r1 = run(state, { t: 'useAction', actor: 'barb', action: 'rage', targets: {} }, content, map);
    expect(r1.state.entities.barb?.statuses.some((s) => s.statusId === 'rage')).toBe(true);
    expect(r1.state.entities.barb?.resources.rage?.current).toBe(2);

    // Hit with STR greataxe: 1d12 + 3 (STR) + 2 (Rage) → parts include bonus 3 + 2
    const r2 = run(
      r1.state,
      { t: 'useAction', actor: 'barb', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const dmg = eventsOf(r2.events, 'damage')[0];
    expect(dmg).toBeDefined();
    expect(dmg?.type).toBe('slashing');
    const dieRoll = dmg?.parts[0]?.rolls[0] ?? 0;
    expect(dmg?.amount).toBe(dieRoll + 3 + 2);

    // Resistance: 11 slashing → 5 damage (floor(11/2))
    const out: GameEvent[] = [];
    const dealt = applyDamage(
      r2.state,
      'barb',
      { amount: 11, type: 'slashing', crit: false, parts: [{ dice: '', rolls: [], bonus: 11, type: 'slashing' }] },
      content,
      out,
    );
    expect(dealt).toBe(5);
    expect(eventsOf(out, 'damage')[0]?.resisted).toBe('resist');

    // DEX finesse attack does NOT get Rage +2
    const {
      state: dexS,
      content: cDex,
      map: mDex,
    } = makeCombat(
      [
        {
          id: 'barb',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'barbarian',
          level: 3,
          abilities: { str: 10, dex: 18, con: 14, int: 8, wis: 10, cha: 10 },
          equipment: { mainHand: 'rapier' },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80 },
      ],
      hitSeed,
    );
    const d1 = run(dexS, { t: 'useAction', actor: 'barb', action: 'rage', targets: {} }, cDex, mDex);
    const d2 = run(
      d1.state,
      { t: 'useAction', actor: 'barb', action: 'meleeAttack', targets: { entities: ['foe'] } },
      cDex,
      mDex,
    );
    const dexDmg = eventsOf(d2.events, 'damage')[0];
    const dexDie = dexDmg?.parts[0]?.rolls[0] ?? 0;
    expect(dexDmg?.amount).toBe(dexDie + 4); // only +4 DEX, no +2 Rage!
  });

  it('Безрассудная атака даёт преимущество себе и врагам по тебе, а Безумие Берсерка срабатывает только при Ярость + Безрассудство', () => {
    const hitSeed = seedWhere([20, 20], ([a, b]) => Math.max(a ?? 0, b ?? 0) >= 16);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'barb',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'barbarian',
          subclassId: 'berserker',
          level: 3,
          abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
          equipment: { mainHand: 'greataxe' },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 100, equipment: { mainHand: 'longsword' } },
      ],
      hitSeed,
    );

    // Rage ONLY (no Reckless Attack): Frenzy 2d6 must NOT trigger!
    const rageOnly = run(state, { t: 'useAction', actor: 'barb', action: 'rage', targets: {} }, content, map);
    const noFrenzy = run(
      rageOnly.state,
      { t: 'useAction', actor: 'barb', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(eventsOf(noFrenzy.events, 'damage')).toHaveLength(1);

    // Rage + Reckless Attack: own attack has advantage, Frenzy triggers extra 2d6 damage, AND enemy gets advantage!
    const withReckless = run(
      rageOnly.state,
      { t: 'useAction', actor: 'barb', action: 'recklessAttack', targets: {} },
      content,
      map,
    );
    const frenzyHit = run(
      withReckless.state,
      { t: 'useAction', actor: 'barb', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const atkRoll = eventsOf(frenzyHit.events, 'roll')[0]?.roll;
    expect(atkRoll?.mode).toBe('advantage');
    const dmgs = eventsOf(frenzyHit.events, 'damage');
    expect(dmgs).toHaveLength(2); // base greataxe + Frenzy 2d6!
    expect(dmgs[1]?.parts[0]?.dice).toBe('2d6');

    // End Barbarian turn → enemy attacks Barbarian with advantage!
    const foeTurn = run(frenzyHit.state, { t: 'endTurn', actor: 'barb' }, content, map);
    const foeAtk = run(
      foeTurn.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['barb'] } },
      content,
      map,
    );
    expect(eventsOf(foeAtk.events, 'roll')[0]?.roll.mode).toBe('advantage');

    // End enemy turn → start of Barbarian's next turn expires `reckless`!
    const nextBarbTurn = run(foeAtk.state, { t: 'endTurn', actor: 'foe' }, content, map);
    expect(nextBarbTurn.state.entities.barb?.statuses.some((s) => s.statusId === 'reckless')).toBe(false);
  });
});

// ─── 2. Бард (Bard + Lore) ───────────────────────────────────────────────────

describe('Бард (Bard + Lore)', () => {
  it('Вдохновение: успех и отказ сохраняют кость, принятие на провале расходует d8 барда без реакции', () => {
    // Lv 5 Bard inspires Lv 1 Ally → must roll Bard's 1d8 (not ally's level 1d6)!
    const { state, content, map } = makeCombat([
      {
        id: 'bard',
        faction: 'party',
        pos: v(8, 0, 10),
        classId: 'bard',
        subclassId: 'lore',
        level: 5,
        abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 18 },
      },
      {
        id: 'ally',
        faction: 'party',
        pos: v(10, 0, 10),
        classId: 'fighter',
        level: 1,
        equipment: { mainHand: 'longsword' },
      },
      {
        id: 'foe',
        faction: 'hostile',
        pos: v(11.5, 0, 10),
        ac: 10,
        hp: 60,
        actions: ['sacredFlame'],
        spellcasting: { ability: 'wis' },
      },
    ]);

    const r1 = run(
      state,
      { t: 'useAction', actor: 'bard', action: 'bardicInspiration', targets: { entities: ['ally'] } },
      content,
      map,
    );
    expect(r1.state.entities.ally?.statuses.find((s) => s.statusId === 'bardicInspiration')?.duration).toEqual({
      hours: 1,
    });

    const allyTurn = run(r1.state, { t: 'endTurn', actor: 'bard' }, content, map);
    reseed(
      allyTurn.state,
      seedWhere([20], ([r]) => r === 18),
    );
    const allyAtk = run(
      allyTurn.state,
      { t: 'useAction', actor: 'ally', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const rollA = eventsOf(allyAtk.events, 'roll')[0]?.roll;
    expect(rollA?.outcome).toBe('success');
    expect(allyAtk.state.pendingReaction).toBeUndefined();
    expect(allyAtk.state.entities.ally?.statuses).toContainEqual(
      expect.objectContaining({ statusId: 'bardicInspiration' }),
    );
    reseed(
      allyTurn.state,
      seedWhere([20], ([r]) => r === 4),
    );
    const miss = run(
      allyTurn.state,
      { t: 'useAction', actor: 'ally', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(miss.state.pendingReaction?.reaction).toBe('bardicInspiration');
    const declined = run(
      miss.state,
      { t: 'reaction', promptId: required(miss.state.pendingReaction).id, accept: false, nextPolicy: 'auto' },
      content,
      map,
    );
    expect(declined.state.entities.ally?.reactionPolicy.bardicInspiration).toBe('auto');
    expect(declined.state.entities.ally?.statuses).toContainEqual(
      expect.objectContaining({ statusId: 'bardicInspiration' }),
    );
    const afterAlly = run(declined.state, { t: 'endTurn', actor: 'ally' }, content, map);
    reseed(
      afterAlly.state,
      seedWhere([8, 20, 8], ([, r, d]) => r === 8 && d === 8),
    );
    const foeCast = run(
      afterAlly.state,
      { t: 'useAction', actor: 'foe', action: 'sacredFlame', targets: { entities: ['ally'] } },
      content,
      map,
    );
    const saveRoll = eventsOf(foeCast.events, 'roll')[0]?.roll;
    expect(saveRoll?.kind).toBe('save');
    expect(saveRoll?.outcome).toBe('failure');
    expect(eventsOf(foeCast.events, 'reactionUsed')).toMatchObject([{ who: 'ally', reaction: 'bardicInspiration' }]);
    const final = eventsOf(foeCast.events, 'roll').at(-1)?.roll;
    expect(final?.outcome).toBe('success');
    expect(final?.mods).toContainEqual(expect.objectContaining({ dice: '1d8', value: 8 }));
    expect(foeCast.state.combat?.turn.reactionUsed.ally).toBeUndefined();
    expect(foeCast.state.entities.ally?.statuses.some((s) => s.statusId === 'bardicInspiration')).toBe(false);
  });

  it('Боевое вдохновение: урон оружия добавляется только после подтверждения и только один раз', () => {
    const { state, content, map } = makeCombat([
      { id: 'bard', faction: 'party', pos: v(8, 0, 10), classId: 'bard', subclassId: 'valor', level: 5 },
      { id: 'ally', faction: 'party', pos: v(10, 0, 10), equipment: { mainHand: 'dagger' } },
      { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10 },
    ]);
    const granted = run(
      state,
      { t: 'useAction', actor: 'bard', action: 'bardicInspiration', targets: { entities: ['ally'] } },
      content,
      map,
    );
    expect(granted.state.entities.ally?.statuses).toMatchObject([{ statusId: 'valorDie', duration: { hours: 1 } }]);
    const turn = run(granted.state, { t: 'endTurn', actor: 'bard' }, content, map);
    reseed(
      turn.state,
      seedWhere([20], ([r]) => r === 18),
    );
    const hit = run(
      turn.state,
      { t: 'useAction', actor: 'ally', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(hit.state.pendingReaction?.reaction).toBe('valorDamage');
    const promptId = required(hit.state.pendingReaction).id;
    const pass = run(hit.state, { t: 'reaction', promptId, accept: false }, content, map);
    expect(pass.state.entities.ally?.statuses).toMatchObject([{ statusId: 'valorDie' }]);
    const used = run(hit.state, { t: 'reaction', promptId, accept: true, nextPolicy: 'off' }, content, map);
    expect(used.state.entities.ally?.statuses).toEqual([]);
    expect(used.state.entities.ally?.reactionPolicy.valorDamage).toBe('off');
    expect(used.state.combat?.turn.reactionUsed.ally).toBeUndefined();
    const parts = eventsOf(used.events, 'damage').flatMap((d) => d.parts);
    expect(parts.filter((p) => p.dice === '1d8')).toMatchObject([{ type: 'piercing' }]);
  });

  it('Злая насмешка наносит психический урон (2d6 на 5 ур.) и вешает помеху на следующую атаку цели; Огонь фей и Гипнотический узор работают по области', () => {
    // resolveSave rolls 2d6 damage first, then d20 save!
    const failSaveSeed = seedWhere([6, 6, 20], ([, , sv]) => (sv ?? 20) <= 3);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'bard',
          faction: 'party',
          pos: v(8, 0, 10),
          classId: 'bard',
          subclassId: 'lore',
          level: 5,
          abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 18 },
          actions: ['viciousMockery', 'faerieFire', 'hypnoticPattern'],
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(11.5, 0, 10),
          hp: 60,
          abilities: { str: 14, dex: 10, con: 10, int: 10, wis: 8, cha: 8 },
          equipment: { mainHand: 'longsword' },
        },
        {
          id: 'foe2',
          faction: 'hostile',
          pos: v(13, 0, 10),
          hp: 60,
          abilities: { str: 14, dex: 10, con: 10, int: 10, wis: 8, cha: 8 },
        },
      ],
      failSaveSeed,
    );

    // Vicious Mockery at lvl 5 → 2d6 psychic + disadvantage on next attack
    const mock = run(
      state,
      { t: 'useAction', actor: 'bard', action: 'viciousMockery', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const dmg = eventsOf(mock.events, 'damage')[0];
    expect(dmg?.type).toBe('psychic');
    expect(dmg?.parts.flatMap((p) => p.rolls)).toHaveLength(2); // 2d6 at level 5!
    expect(mock.state.entities.foe?.statuses.some((s) => s.statusId === 'viciousMockery')).toBe(true);

    // Move foe adjacent to bard and attack → disadvantage, then status clears!
    const sFoe = run(mock.state, { t: 'endTurn', actor: 'bard' }, content, map);
    required(sFoe.state.entities.foe).pos = v(9.5, 0, 10);
    const foeAtk = run(
      sFoe.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['bard'] } },
      content,
      map,
    );
    expect(eventsOf(foeAtk.events, 'roll')[0]?.roll.mode).toBe('disadvantage');
    expect(foeAtk.state.entities.foe?.statuses.some((s) => s.statusId === 'viciousMockery')).toBe(false);

    // Faerie Fire AoE → outlines both foes, giving advantage against them
    const failAoESeed = seedWhere([20, 20], ([a, b]) => (a ?? 20) <= 3 && (b ?? 20) <= 3);
    const ffState = structuredClone(state);
    ffState.rng = makeCombat([{ id: 'tmp', faction: 'party', pos: v(10, 0, 10) }], failAoESeed).state.rng;
    const ff = run(
      ffState,
      { t: 'useAction', actor: 'bard', action: 'faerieFire', targets: { point: v(12, 0, 10) } },
      content,
      map,
    );
    expect(ff.state.entities.foe?.statuses.some((s) => s.statusId === 'faerieFire')).toBe(true);
    expect(ff.state.entities.foe2?.statuses.some((s) => s.statusId === 'faerieFire')).toBe(true);

    // Hypnotic Pattern AoE (30ft = 9m cube centered at x=15 covers x∈[10.5,19.5], excluding bard at x=8!)
    const hpState = structuredClone(state);
    hpState.rng = makeCombat([{ id: 'tmp', faction: 'party', pos: v(10, 0, 10) }], failAoESeed).state.rng;
    const hp = run(
      hpState,
      { t: 'useAction', actor: 'bard', action: 'hypnoticPattern', targets: { point: v(15, 0, 10) } },
      content,
      map,
    );
    expect(hp.state.entities.foe?.statuses.some((s) => s.statusId === 'hypnotized')).toBe(true);
    expect(hp.state.entities.foe2?.statuses.some((s) => s.statusId === 'hypnotized')).toBe(true);
    expect(queries.speed(hp.state, 'foe', content)).toBe(0);
    const dmgOut: GameEvent[] = [];
    applyDamage(
      hp.state,
      'foe',
      { amount: 3, type: 'bludgeoning', crit: false, parts: [{ dice: '', rolls: [], bonus: 3, type: 'bludgeoning' }] },
      content,
      dmgOut,
    );
    expect(hp.state.entities.foe?.statuses.some((s) => s.statusId === 'hypnotized')).toBe(false);
  });

  it('Мастер на все руки даёт floor(PB/2) к непрофильным проверкам (с навыком и без), а Острое словцо (Коллегия знаний) срывает атаку врага', () => {
    const { state, content, map } = makeCombat(
      [
        {
          id: 'bard',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'bard',
          subclassId: 'lore',
          level: 5, // PB = 3 → floor(3/2) = +1
          abilities: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 18 },
          skills: { persuasion: 1 },
          equipment: { body: 'studdedLeather' }, // AC 13
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(11.5, 0, 10),
          abilities: { str: 12, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, // +1 STR +2 PB = +3 atk
          equipment: { mainHand: 'longsword' },
        },
      ],
      // Enemy rolls 10 (+3 = 13 vs AC 13 → hit), Cutting Words rolls 1d8 ≥ 1 → turns hit into miss!
      seedWhere([20], ([r]) => r === 10),
      'foe',
    );

    // Jack of All Trades: Athletics (unproficient, STR 10 → +0 + 1 = +1), raw STR check (+0 + 1 = +1), Persuasion (proficient → +4 + 3 = +7)
    expect(queries.checkBonus(state, 'bard', content, 'str', 'athletics')).toBe(1);
    expect(queries.checkBonus(state, 'bard', content, 'str')).toBe(1);
    expect(queries.checkBonus(state, 'bard', content, 'cha', 'persuasion')).toBe(7);

    // Cutting Words reacts when enemy attacks the Bard themselves!
    const atk = run(
      state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['bard'] } },
      content,
      map,
    );
    expect(atk.state.pendingReaction?.reaction).toBe('cuttingWords');
    const resolved = run(
      atk.state,
      { t: 'reaction', promptId: required(atk.state.pendingReaction).id, accept: true },
      content,
      map,
    );
    expect(eventsOf(resolved.events, 'reactionUsed')[0]?.reaction).toBe('cuttingWords');
    expect(eventsOf(resolved.events, 'damage')).toHaveLength(0); // Hit turned into a miss!
  });
});

// ─── 3. Друид (Druid + Moon) ─────────────────────────────────────────────────

describe('Друид (Druid + Moon)', () => {
  it('Лютый волк Круга Луны: врем. ХП, +6 м скорости, КД 13+Мдр и свирепый укус', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const {
      state: baseS,
      content: c1,
      map: m1,
    } = makeCombat(
      [
        {
          id: 'druid',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'druid',
          level: 5,
          abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80 },
      ],
      hitSeed,
    );
    const {
      state: moonS,
      content: c2,
      map: m2,
    } = makeCombat(
      [
        {
          id: 'druid',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'druid',
          subclassId: 'moon',
          level: 5,
          abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80 },
      ],
      hitSeed,
    );

    const b1 = run(baseS, { t: 'useAction', actor: 'druid', action: 'wildShape', targets: {} }, c1, m1);
    const mShape = run(
      moonS,
      { t: 'useAction', actor: 'druid', action: 'wildShape', variant: 'direWolf', targets: {} },
      c2,
      m2,
    );

    // Moon Druid gets 3 × level (15) > base Druid level (5)
    expect(mShape.state.entities.druid?.hp.temp).toBe(15);
    expect(b1.state.entities.druid?.hp.temp).toBe(5);
    const shapedDruid = required(mShape.state.entities.druid);
    expect(shapedDruid.hp.temp).toBeGreaterThan(required(b1.state.entities.druid).hp.temp);

    expect(queries.speed(mShape.state, 'druid', c2)).toBe(15);
    expect(queries.ac(mShape.state, 'druid', c2)).toBe(17);
    expect(ownActions(mShape.state, shapedDruid, c2)).toContain('direBite');
    const bite = run(
      mShape.state,
      { t: 'useAction', actor: 'druid', action: 'direBite', targets: { entities: ['foe'] } },
      c2,
      m2,
    );
    const dmgs = eventsOf(bite.events, 'damage');
    expect(dmgs.some((d) => d.type === 'piercing')).toBe(true);
    expect(dmgs.some((d) => d.type === 'radiant')).toBe(true);
  });

  it('Дубинка (Shillelagh) реально переводит атаку и урон посоха на Мудрость (1d8 на 1–4 ур., 1d10 на 5 ур.)', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'druid',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'druid',
          level: 3,
          abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 18, cha: 10 }, // STR -1, WIS +4
          actions: ['shillelagh'],
          equipment: { mainHand: 'quarterstaff', offHand: 'shield' },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 60 },
      ],
      hitSeed,
    );

    const buffed = run(state, { t: 'useAction', actor: 'druid', action: 'shillelagh', targets: {} }, content, map);
    const hit = run(
      buffed.state,
      { t: 'useAction', actor: 'druid', action: 'meleeAttack', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const roll = eventsOf(hit.events, 'roll')[0]?.roll;
    expect(roll?.ability).toBe('wis');
    const dmg = eventsOf(hit.events, 'damage')[0];
    expect(dmg?.parts[0]?.dice).toBe('1d8');
    expect(dmg?.parts[0]?.bonus).toBe(4); // WIS +4 instead of STR -1!

    // Level 5 Druid → 1d10!
    const {
      state: s5,
      content: c5,
      map: m5,
    } = makeCombat(
      [
        {
          id: 'druid',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'druid',
          level: 5,
          abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
          actions: ['shillelagh'],
          equipment: { mainHand: 'quarterstaff', offHand: 'shield' },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 60 },
      ],
      hitSeed,
    );
    const b5 = run(s5, { t: 'useAction', actor: 'druid', action: 'shillelagh', targets: {} }, c5, m5);
    const h5 = run(
      b5.state,
      { t: 'useAction', actor: 'druid', action: 'meleeAttack', targets: { entities: ['foe'] } },
      c5,
      m5,
    );
    expect(eventsOf(h5.events, 'damage')[0]?.parts[0]?.dice).toBe('1d10');
  });

  it('Лунный луч и Призыв молнии работают по области, создают опасную зону и выдают повторный разряд', () => {
    const { state, content, map } = makeCombat([
      {
        id: 'druid',
        faction: 'party',
        pos: v(8, 0, 10),
        classId: 'druid',
        subclassId: 'moon',
        level: 5,
        abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
        actions: ['moonbeam', 'callLightning'],
      },
      { id: 'foe', faction: 'hostile', pos: v(12, 0, 10), hp: 90 },
    ]);

    // Moonbeam deals radiant damage + creates hazard that burns on foe's turnStart
    const mb = run(
      state,
      { t: 'useAction', actor: 'druid', action: 'moonbeam', targets: { point: v(12, 0, 10) } },
      content,
      map,
    );
    expect(eventsOf(mb.events, 'damage')[0]?.type).toBe('radiant');
    expect(mb.state.hazards.some((h) => h.hazard === 'moonbeam')).toBe(true);
    const foeStart = run(mb.state, { t: 'endTurn', actor: 'druid' }, content, map);
    expect(eventsOf(foeStart.events, 'damage').some((d) => d.target === 'foe' && d.type === 'radiant')).toBe(true);

    // Call Lightning deals lightning damage + grants repeatable callLightningBolt
    const cl = run(
      state,
      { t: 'useAction', actor: 'druid', action: 'callLightning', targets: { point: v(12, 0, 10) } },
      content,
      map,
    );
    expect(eventsOf(cl.events, 'damage')[0]?.type).toBe('lightning');
    expect(cl.state.entities.druid?.grantedActions?.some((g) => g.action === 'callLightningBolt')).toBe(true);
  });
});

// ─── 4. Монах (Monk + Open Hand) ─────────────────────────────────────────────

describe('Монах (Monk + Open Hand)', () => {
  it('Боевые искусства (Лов + 1d6/1d8), Защита без доспехов (10+Лов+Мдр), Движение без доспехов (+3 м)', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const {
      state: s3,
      content: c3,
      map: m3,
    } = makeCombat(
      [
        {
          id: 'monk',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'monk',
          subclassId: 'openHand',
          level: 3,
          abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 16, cha: 8 }, // +3 DEX, +3 WIS → AC 16
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 60 },
      ],
      hitSeed,
    );
    expect(queries.ac(s3, 'monk', c3)).toBe(16);
    expect(queries.speed(s3, 'monk', c3)).toBe(12); // 9 + 3m

    const u3 = run(
      s3,
      { t: 'useAction', actor: 'monk', action: 'unarmedStrike', targets: { entities: ['foe'] } },
      c3,
      m3,
    );
    expect(eventsOf(u3.events, 'roll')[0]?.roll.ability).toBe('dex');
    expect(eventsOf(u3.events, 'damage')[0]?.parts[0]?.dice).toBe('1d6');

    // Level 5 Monk → 1d8!
    const {
      state: s5,
      content: c5,
      map: m5,
    } = makeCombat(
      [
        {
          id: 'monk',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'monk',
          subclassId: 'openHand',
          level: 5,
          abilities: { str: 10, dex: 18, con: 14, int: 10, wis: 16, cha: 8 },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 60 },
      ],
      hitSeed,
    );
    const u5 = run(
      s5,
      { t: 'useAction', actor: 'monk', action: 'unarmedStrike', targets: { entities: ['foe'] } },
      c5,
      m5,
    );
    expect(eventsOf(u5.events, 'damage')[0]?.parts[0]?.dice).toBe('1d8');

    // Wearing armor disables Unarmored Defense & Unarmored Movement
    const { state: armored, content: ca } = makeCombat([
      {
        id: 'monk',
        faction: 'party',
        pos: v(10, 0, 10),
        classId: 'monk',
        level: 3,
        abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 16, cha: 8 },
        equipment: { body: 'leatherArmor' },
      },
      { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10) },
    ]);
    expect(queries.ac(armored, 'monk', ca)).toBe(14); // 11 + 3 DEX (not 16)
    expect(queries.speed(armored, 'monk', ca)).toBe(9); // no +3m
  });

  it('Шквал ударов реально делает 2 безоружных удара, Терпеливая оборона и Поступь ветра дают нужные статусы', () => {
    const { state, content, map } = makeCombat(
      [
        {
          id: 'monk',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'monk',
          subclassId: 'openHand',
          level: 5,
          abilities: { str: 10, dex: 18, con: 14, int: 10, wis: 16, cha: 8 },
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80 },
      ],
      'flurry-test',
    );

    const flurry = run(
      state,
      { t: 'useAction', actor: 'monk', action: 'flurryOfBlows', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const attackRolls = eventsOf(flurry.events, 'roll').filter((e) => e.roll.kind === 'attack');
    expect(attackRolls).toHaveLength(2); // TWO real unarmed attack rolls!
    expect(flurry.state.entities.monk?.resources.focus?.current).toBe(4);
    expect(flurry.state.combat?.turn.bonusUsed).toBe(true);

    const pd = run(state, { t: 'useAction', actor: 'monk', action: 'patientDefense', targets: {} }, content, map);
    expect(pd.state.entities.monk?.statuses.some((s) => s.statusId === 'dodging')).toBe(true);
    expect(pd.state.entities.monk?.statuses.some((s) => s.statusId === 'disengaged')).toBe(true);

    const sotw = run(state, { t: 'useAction', actor: 'monk', action: 'stepOfTheWind', targets: {} }, content, map);
    expect(sotw.state.entities.monk?.statuses.some((s) => s.statusId === 'dashing')).toBe(true);
    expect(sotw.state.entities.monk?.statuses.some((s) => s.statusId === 'disengaged')).toBe(true);
    expect(sotw.state.combat?.turn.movementLeft).toBe(24); // 12m × 2!
  });

  it('Отражение атак снижает физический урон, а Ошеломляющий удар (5 ур.) накладывает stunned и Открытая ладонь сбивает с ног', () => {
    // Roll order on hit: d20 attack, 1d8 damage, d20 DEX save (Open Hand Technique), d20 CON save (Stunning Strike)!
    const hitFailSaveSeed = seedWhere(
      [20, 8, 20, 20],
      ([atk, , dexSv, conSv]) => atk === 18 && (dexSv ?? 20) <= 3 && (conSv ?? 20) <= 3,
    );
    const { state, content, map } = makeCombat(
      [
        {
          id: 'monk',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'monk',
          subclassId: 'openHand',
          level: 5,
          abilities: { str: 10, dex: 18, con: 14, int: 10, wis: 16, cha: 8 }, // Focus DC = 8+3+3 = 14
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(11.5, 0, 10),
          ac: 10,
          hp: 80,
          abilities: { str: 16, dex: 10, con: 8, int: 10, wis: 10, cha: 10 },
          equipment: { mainHand: 'greatsword' },
        },
      ],
      hitFailSaveSeed,
    );

    const stun = run(
      state,
      { t: 'useAction', actor: 'monk', action: 'stunningStrike', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(stun.state.entities.foe?.statuses.some((s) => s.statusId === 'prone')).toBe(true);
    expect(stun.state.entities.foe?.statuses.some((s) => s.statusId === 'stunned')).toBe(true);

    // Deflect Attacks reaction on enemy's melee hit!
    const {
      state: sDef,
      content: cDef,
      map: mDef,
    } = makeCombat(
      [
        {
          id: 'monk',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'monk',
          level: 5,
          hp: 50,
          abilities: { str: 10, dex: 18, con: 14, int: 10, wis: 16, cha: 8 },
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(11.5, 0, 10),
          abilities: { str: 18, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
          equipment: { mainHand: 'longsword' },
        },
      ],
      seedWhere([20, 8], ([atk]) => atk === 19),
      'foe',
    );
    const enemyHit = run(
      sDef,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['monk'] } },
      cDef,
      mDef,
    );
    expect(enemyHit.state.pendingReaction?.reaction).toBe('deflectAttacks');
    // Decline vs Accept comparison
    const declined = run(
      enemyHit.state,
      { t: 'reaction', promptId: required(enemyHit.state.pendingReaction).id, accept: false },
      cDef,
      mDef,
    );
    const accepted = run(
      enemyHit.state,
      { t: 'reaction', promptId: required(enemyHit.state.pendingReaction).id, accept: true },
      cDef,
      mDef,
    );
    const rawDmg = eventsOf(declined.events, 'damage')[0]?.amount ?? 0;
    const deflectedDmg = eventsOf(accepted.events, 'damage')[0]?.amount ?? 0;
    expect(rawDmg).toBeGreaterThan(0);
    expect(deflectedDmg).toBeLessThan(rawDmg);
    expect(deflectedDmg).toBe(0); // 1d10 + 4 + 5 ≥ 10 completely deflects a 1d8+4 hit!
  });
});

// ─── 5. Чародей (Sorcerer + Draconic) ────────────────────────────────────────

describe('Чародей (Sorcerer + Draconic)', () => {
  it('Врождённое чародейство даёт +1 к Сл и преимущество на атаки заклинаниями; Драконье наследие даёт КД 10+Лов+Хар', () => {
    const { state, content, map } = makeCombat([
      {
        id: 'sorc',
        faction: 'party',
        pos: v(8, 0, 10),
        classId: 'sorcerer',
        subclassId: 'draconic',
        level: 5,
        abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 18 }, // +2 DEX, +4 CHA → AC 16; DC 8+4+3=15
        actions: ['chromaticOrb', 'rayOfFrost', 'fireBolt', 'fireball'],
      },
      { id: 'foe', faction: 'hostile', pos: v(14, 0, 10), ac: 12, hp: 80 },
    ]);

    expect(queries.ac(state, 'sorc', content)).toBe(16);
    expect(queries.spellSaveDc(state, 'sorc', content)).toBe(15);

    const innate = run(state, { t: 'useAction', actor: 'sorc', action: 'innateSorcery', targets: {} }, content, map);
    expect(queries.spellSaveDc(innate.state, 'sorc', content)).toBe(16); // +1 DC!

    const orb = run(
      innate.state,
      { t: 'useAction', actor: 'sorc', action: 'chromaticOrb', variant: 'lightning', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(eventsOf(orb.events, 'roll')[0]?.roll.mode).toBe('advantage');
    const dmg = eventsOf(orb.events, 'damage')[0];
    if (dmg) expect(dmg.type).toBe('lightning');
  });

  it('Ускоренное и Усиленное заклинания тратят очки чародейства, реально работают на атаках и спасбросках (Огненный шар) и расходуются; Луч холода замедляет на 3 м', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'sorc',
          faction: 'party',
          pos: v(8, 0, 10),
          classId: 'sorcerer',
          subclassId: 'draconic',
          level: 5,
          abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 18 }, // +4 CHA
          features: ['metamagicQuickened', 'metamagicEmpowered'],
          actions: ['chromaticOrb', 'rayOfFrost', 'fireBolt', 'fireball'],
        },
        { id: 'foe', faction: 'hostile', pos: v(14, 0, 10), ac: 10, hp: 100 },
      ],
      hitSeed,
    );

    // Quickened Spell (2 SP + BA): cast Chromatic Orb AND Ray of Frost in the SAME turn!
    const q1 = run(
      state,
      { t: 'useAction', actor: 'sorc', action: 'chromaticOrb', variant: 'cold', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const q2 = run(q1.state, { t: 'useAction', actor: 'sorc', action: 'quickenedSpell', targets: {} }, content, map);
    expect(q2.state.entities.sorc?.resources.sorceryPoints?.current).toBe(3); // 5 - 2
    const q3 = run(
      q2.state,
      { t: 'useAction', actor: 'sorc', action: 'rayOfFrost', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(eventsOf(q3.events, 'damage')[0]?.type).toBe('cold');
    expect(q3.state.entities.foe?.statuses.some((s) => s.statusId === 'chilled')).toBe(true);
    expect(queries.speed(q3.state, 'foe', content)).toBe(6); // 9m - 3m!

    // Empowered Spell (1 SP) on AoE save spell Fireball: adds +4 CHA damage AND expires immediately after cast!
    const emp = run(state, { t: 'useAction', actor: 'sorc', action: 'empoweredSpell', targets: {} }, content, map);
    expect(emp.state.entities.sorc?.resources.sorceryPoints?.current).toBe(4);
    expect(emp.state.entities.sorc?.statuses.some((s) => s.statusId === 'empoweredSpell')).toBe(true);

    const fbPlain = run(
      state,
      { t: 'useAction', actor: 'sorc', action: 'fireball', slotLevel: 3, targets: { point: v(14, 0, 10) } },
      content,
      map,
    );
    const fbEmp = run(
      emp.state,
      { t: 'useAction', actor: 'sorc', action: 'fireball', slotLevel: 3, targets: { point: v(14, 0, 10) } },
      content,
      map,
    );
    expect(fbEmp.state.entities.sorc?.statuses.some((s) => s.statusId === 'empoweredSpell')).toBe(false);
    const plainAmt = eventsOf(fbPlain.events, 'damage')[0]?.amount ?? 0;
    const empAmt = eventsOf(fbEmp.events, 'damage')[0]?.amount ?? 0;
    expect(empAmt).toBeGreaterThan(plainAmt); // +4 CHA (or +2 if saved)
  });
});

// ─── 6. Колдун (Warlock + Fiend) ─────────────────────────────────────────────

describe('Колдун (Warlock + Fiend)', () => {
  it('Магия договора восстанавливает pact-ячейки на короткий отдых (круги 1/2/3 по уровню)', () => {
    for (const [level, expected] of [
      [1, [1]],
      [2, [2]],
      [3, [0, 2]],
      [4, [0, 2]],
      [5, [0, 0, 2]],
    ] as const) {
      const { state } = makeCombat([
        { id: 'wl', faction: 'party', pos: v(8, 0, 10), classId: 'warlock', level },
        { id: 'foe', faction: 'hostile', pos: v(14, 0, 10) },
      ]);
      expect(state.entities.wl?.resources.spellSlot?.byLevel).toEqual([...expected]);
    }

    // Spend a lvl 3 pact slot, leave combat, take a SHORT rest → restored!
    const { state, content, map } = makeCombat([
      {
        id: 'wl',
        faction: 'party',
        pos: v(8, 0, 10),
        classId: 'warlock',
        subclassId: 'fiend',
        level: 5,
        actions: ['armorOfAgathys'],
      },
      { id: 'foe', faction: 'hostile', pos: v(14, 0, 10) },
    ]);
    const cast = run(state, { t: 'useAction', actor: 'wl', action: 'armorOfAgathys', targets: {} }, content, map);
    expect(cast.state.entities.wl?.resources.spellSlot?.byLevel).toEqual([0, 0, 1]);
    delete cast.state.combat;
    cast.state.mode = 'exploration';
    const rested = run(cast.state, { t: 'rest', kind: 'short' }, content, map);
    expect(rested.state.entities.wl?.resources.spellSlot?.byLevel).toEqual([0, 0, 2]);
  });

  it('Потусторонний разряд (2d10 на 5 ур. + Мучительный + Отталкивающий), Сглаз (+1d6 некротики) и Благословение Тёмного (врем. ХП за убийство)', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'wl',
          faction: 'party',
          pos: v(8, 0, 10),
          classId: 'warlock',
          subclassId: 'fiend',
          level: 5,
          abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 18 }, // +4 CHA
          features: ['agonizingBlast', 'repellingBlast'],
          actions: ['eldritchBlast', 'hex', 'hungerOfHadar'],
        },
        { id: 'foe', faction: 'hostile', pos: v(14, 0, 10), ac: 10, hp: 10 },
        { id: 'foe2', faction: 'hostile', pos: v(18, 0, 10), ac: 10, hp: 60 },
      ],
      hitSeed,
    );

    // Cast Hex on foe2 (BA) + Eldritch Blast on foe2 (Action)
    const hexed = run(
      state,
      { t: 'useAction', actor: 'wl', action: 'hex', targets: { entities: ['foe2'] } },
      content,
      map,
    );
    expect(hexed.state.entities.foe2?.statuses.some((s) => s.statusId === 'hex')).toBe(true);

    const beforeX = required(hexed.state.entities.foe2).pos.x;
    const blast = run(
      hexed.state,
      { t: 'useAction', actor: 'wl', action: 'eldritchBlast', targets: { entities: ['foe2'] } },
      content,
      map,
    );
    const dmgs = eventsOf(blast.events, 'damage');
    const forceDmg = dmgs.find((d) => d.type === 'force');
    const necroDmg = dmgs.find((d) => d.type === 'necrotic');
    expect(forceDmg).toBeDefined();
    const forceRolls = required(forceDmg).parts.flatMap((p) => p.rolls);
    expect(forceRolls).toHaveLength(1);
    expect(eventsOf(blast.events, 'roll').filter((x) => x.roll.kind === 'attack')).toHaveLength(2);
    const forceDiceSum = forceRolls.reduce((a, b) => a + b, 0);
    expect(required(forceDmg).amount).toBe(forceDiceSum + 4); // Agonizing Blast +4 CHA!
    expect(necroDmg?.parts[0]?.dice).toBe('1d6'); // Hex +1d6 necrotic!
    // Repelling Blast pushes enemy 3m away!
    expect(required(blast.state.entities.foe2).pos.x - beforeX).toBeCloseTo(
      Math.min(5.9, 3 * dmgs.filter((x) => x.type === 'force').length), // edge of the arena
      1,
    );

    // Kill low-HP foe → Dark One's Blessing grants CHA (+4) + Warlock level (5) = 9 temp HP!
    const kill = run(
      state,
      { t: 'useAction', actor: 'wl', action: 'eldritchBlast', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(kill.state.entities.foe?.life.state).toBe('dead');
    expect(kill.state.entities.wl?.hp.temp).toBe(9);

    // No immediate packet when the cloud appears.
    const hadar = run(
      state,
      { t: 'useAction', actor: 'wl', action: 'hungerOfHadar', targets: { point: v(14, 0, 10) } },
      content,
      map,
    );
    expect(hadar.state.hazards.some((h) => h.hazard === 'voidHunger')).toBe(true);
    expect(eventsOf(hadar.events, 'damage')).toEqual([]);
  });

  it('Доспех Агатиса даёт 5×круг врем. ХП и наносит ответный урон холодом в ближнем бою (вкл. ломающий удар), но не в дальнем', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 19);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'wl',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'warlock',
          subclassId: 'fiend',
          level: 5, // pact slot 3 → 15 temp HP!
          ac: 10,
          hp: 60,
          actions: ['armorOfAgathys'],
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(11.5, 0, 10),
          hp: 80,
          abilities: { str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
          equipment: { mainHand: 'dagger', ranged: 'shortbow' },
        },
      ],
      hitSeed,
    );

    const armored = run(state, { t: 'useAction', actor: 'wl', action: 'armorOfAgathys', targets: {} }, content, map);
    expect(armored.state.entities.wl?.hp.temp).toBe(15);

    // Ranged hit does NOT trigger cold retaliation (move foe out of melee first)
    const foeTurnRanged = run(armored.state, { t: 'endTurn', actor: 'wl' }, content, map);
    required(foeTurnRanged.state.entities.foe).pos = v(16, 0, 10);
    const rangedHit = run(
      foeTurnRanged.state,
      { t: 'useAction', actor: 'foe', action: 'rangedAttack', targets: { entities: ['wl'] } },
      content,
      map,
    );
    expect(eventsOf(rangedHit.events, 'damage').some((d) => d.target === 'foe' && d.type === 'cold')).toBe(false);

    // Melee hit triggers 15 cold retaliation!
    const foeTurnMelee = run(armored.state, { t: 'endTurn', actor: 'wl' }, content, map);
    const meleeHit = run(
      foeTurnMelee.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['wl'] } },
      content,
      map,
    );
    const coldRetaliation = eventsOf(meleeHit.events, 'damage').find((d) => d.target === 'foe' && d.type === 'cold');
    expect(coldRetaliation?.amount).toBe(15);
    expect(required(meleeHit.state.entities.wl).hp.temp).toBeGreaterThan(0); // dagger didn't break 15 temp HP
    expect(meleeHit.state.entities.wl?.statuses.some((s) => s.statusId === 'armorOfAgathys')).toBe(true);

    // Drop temp HP to 1, hit again → breaking melee hit STILL deals 15 cold, then status vanishes!
    required(meleeHit.state.entities.wl).hp.temp = 1;
    required(meleeHit.state.combat).turn.actionUsed = 0;
    const breakingHit = run(
      meleeHit.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['wl'] } },
      content,
      map,
    );
    expect(eventsOf(breakingHit.events, 'damage').find((d) => d.target === 'foe' && d.type === 'cold')?.amount).toBe(
      15,
    );
    expect(breakingHit.state.entities.wl?.hp.temp).toBe(0);
    expect(breakingHit.state.entities.wl?.statuses.some((s) => s.statusId === 'armorOfAgathys')).toBe(false);

    // Next melee hit after temp HP gone → NO retaliation!
    required(breakingHit.state.combat).turn.actionUsed = 0;
    const postBreak = run(
      breakingHit.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['wl'] } },
      content,
      map,
    );
    expect(eventsOf(postBreak.events, 'damage').some((d) => d.target === 'foe' && d.type === 'cold')).toBe(false);
  });
});

// ─── 7. Новые боевые заговоры D&D 2024 ──────────────────────────────────────

describe('Новые боевые заговоры D&D 2024 (реальные эффекты)', () => {
  it('Леденящее прикосновение блокирует лечение, Терновый кнут притягивает на 3 м, Расщепление разума вешает −1d4 на следующий спасбросок', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'caster',
          faction: 'party',
          pos: v(8, 0, 10),
          classId: 'wizard',
          level: 3,
          abilities: { str: 8, dex: 14, con: 12, int: 18, wis: 10, cha: 10 },
          actions: ['chillTouch', 'thornWhip', 'mindSliver', 'bladeWard', 'acidSplash', 'sacredFlame'],
        },
        {
          id: 'foe',
          faction: 'hostile',
          pos: v(9.5, 0, 10),
          ac: 10,
          hp: 60,
          abilities: { str: 10, dex: 10, con: 10, int: 6, wis: 10, cha: 10 },
          actions: ['healingWord'],
          spellcasting: { ability: 'wis' },
          slots: [2],
        },
      ],
      hitSeed,
    );

    // Chill Touch → target cannot regain HP!
    const ct = run(
      state,
      { t: 'useAction', actor: 'caster', action: 'chillTouch', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(ct.state.entities.foe?.statuses.some((s) => s.statusId === 'chillTouch')).toBe(true);
    const hpAfterHit = required(ct.state.entities.foe).hp.current;
    const foeTurn = run(ct.state, { t: 'endTurn', actor: 'caster' }, content, map);
    const healTry = run(
      foeTurn.state,
      { t: 'useAction', actor: 'foe', action: 'healingWord', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(healTry.state.entities.foe?.hp.current).toBe(hpAfterHit); // healing blocked!

    // Thorn Whip pulls target 3m closer!
    const farState = structuredClone(state);
    required(farState.entities.foe).pos = v(15, 0, 10);
    const whip = run(
      farState,
      { t: 'useAction', actor: 'caster', action: 'thornWhip', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(15 - required(whip.state.entities.foe).pos.x).toBeCloseTo(3, 1);

    // Mind Sliver applies -1d4 to next save and consumes on saveRolled!
    // Mind Sliver rolls 1d6 damage first, then d20 INT save!
    const failSeed = seedWhere([6, 20], ([, sv]) => (sv ?? 20) <= 3);
    const msState = structuredClone(state);
    msState.rng = createInitialState({
      seed: failSeed,
      map: ARENA_MAP,
      content,
      scenario: {
        id: 'tmp',
        mapId: 'arena12',
        party: [{ templateId: 't_caster', spawnId: 'hero', controller: 'p1' }],
        npcs: [],
        encounters: {},
        dialogues: [],
      },
    }).rng;
    const ms = run(
      msState,
      { t: 'useAction', actor: 'caster', action: 'mindSliver', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(ms.state.entities.foe?.statuses.some((s) => s.statusId === 'mindSliver')).toBe(true);
    required(ms.state.combat).turn.actionUsed = 0;
    const nextSave = run(
      ms.state,
      { t: 'useAction', actor: 'caster', action: 'sacredFlame', targets: { entities: ['foe'] } },
      content,
      map,
    );
    const saveMod = eventsOf(nextSave.events, 'roll')[0]?.roll.mods.find(
      (m) => typeof m.label === 'string' && m.label.includes('mindSliver'),
    );
    expect(saveMod).toBeDefined();
    expect(required(saveMod).value).toBeLessThanOrEqual(-1);
    expect(required(saveMod).value).toBeGreaterThanOrEqual(-4);
    expect(nextSave.state.entities.foe?.statuses.some((s) => s.statusId === 'mindSliver')).toBe(false);
  });

  it('Защита от оружия вычитает 1d4 из атак врагов, Брызги кислоты и Слово сияния бьют по области, Звёздный огонёк снимает выгоду невидимости', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 18);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'caster',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'cleric',
          level: 3,
          abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
          equipment: { mainHand: 'dagger' },
          actions: [
            'bladeWard',
            'acidSplash',
            'wordOfRadiance',
            'thunderclap',
            'trueStrike',
            'starryWisp',
            'poisonSpray',
            'guidance',
            'resistance',
          ],
        },
        { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10), ac: 10, hp: 80, equipment: { mainHand: 'longsword' } },
      ],
      hitSeed,
    );

    // Blade Ward subtracts 1d4 from incoming enemy attacks!
    const ward = run(state, { t: 'useAction', actor: 'caster', action: 'bladeWard', targets: {} }, content, map);
    const foeTurn = run(ward.state, { t: 'endTurn', actor: 'caster' }, content, map);
    const foeAtk = run(
      foeTurn.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['caster'] } },
      content,
      map,
    );
    const wardMod = eventsOf(foeAtk.events, 'roll')[0]?.roll.mods.find(
      (m) => typeof m.label === 'string' && m.label.includes('bladeWard'),
    );
    expect(wardMod).toBeDefined();
    expect(required(wardMod).value).toBeLessThanOrEqual(-1);
    expect(required(wardMod).value).toBeGreaterThanOrEqual(-4);

    // True Strike, Starry Wisp, Poison Spray, Word of Radiance, Acid Splash, Thunderclap, Guidance, Resistance all execute cleanly!
    const ts = run(
      state,
      {
        t: 'useAction',
        actor: 'caster',
        action: 'trueStrike',
        variant: 'meleeRadiant',
        targets: { entities: ['foe'] },
      },
      content,
      map,
    );
    expect(eventsOf(ts.events, 'damage')[0]).toMatchObject({
      type: 'radiant',
      parts: [expect.objectContaining({ dice: '1d4' })],
    });

    const sw = run(
      state,
      { t: 'useAction', actor: 'caster', action: 'starryWisp', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(sw.state.entities.foe?.statuses.some((s) => s.statusId === 'starryWisp')).toBe(true);

    const ps = run(
      state,
      { t: 'useAction', actor: 'caster', action: 'poisonSpray', targets: { entities: ['foe'] } },
      content,
      map,
    );
    expect(eventsOf(ps.events, 'damage')[0]?.type).toBe('poison');

    const gd = run(
      state,
      { t: 'useAction', actor: 'caster', action: 'guidance', targets: { entities: ['caster'] } },
      content,
      map,
    );
    expect(gd.state.entities.caster?.statuses.some((s) => s.statusId === 'guidance')).toBe(true);

    const rs = run(
      state,
      { t: 'useAction', actor: 'caster', action: 'resistance', targets: { entities: ['caster'] } },
      content,
      map,
    );
    expect(rs.state.entities.caster?.statuses.some((s) => s.statusId === 'resistanceSpell')).toBe(true);

    const failSave = seedWhere([6, 20], ([, sv]) => (sv ?? 20) <= 3);
    const aoeState = structuredClone(state);
    aoeState.rng = makeCombat([{ id: 'tmp', faction: 'party', pos: v(10, 0, 10) }], failSave).state.rng;
    const aspl = run(
      aoeState,
      { t: 'useAction', actor: 'caster', action: 'acidSplash', targets: { point: v(11.5, 0, 10) } },
      content,
      map,
    );
    expect(eventsOf(aspl.events, 'damage')[0]?.type).toBe('acid');

    const wor = run(aoeState, { t: 'useAction', actor: 'caster', action: 'wordOfRadiance', targets: {} }, content, map);
    expect(eventsOf(wor.events, 'damage')[0]?.type).toBe('radiant');

    const tc = run(aoeState, { t: 'useAction', actor: 'caster', action: 'thunderclap', targets: {} }, content, map);
    expect(eventsOf(tc.events, 'damage')[0]?.type).toBe('thunder');
  });
});

// ─── 8. Сквозные системные фиксы (throwPotion, offhand, смерть/победа, клин) ─

describe('Системные фиксы: throwPotion, offhandAttack, смерть/победа, клин и проход сквозь союзников', () => {
  it('throwPotion лечит 2 цели в области, поднимает downed союзника с 0 ХП и тратит зелье', () => {
    const { state, content, map } = makeCombat([
      {
        id: 'hero',
        faction: 'party',
        pos: v(8, 0, 10),
        classId: 'fighter',
        level: 3,
        inventory: ['potionOfHealing'],
      },
      { id: 'ally', faction: 'party', pos: v(11, 0, 10), classId: 'fighter', level: 3, hp: 30 },
      { id: 'ally2', faction: 'party', pos: v(12, 0, 10), classId: 'fighter', level: 3, hp: 30 },
      { id: 'foe', faction: 'hostile', pos: v(18, 0, 10), hp: 40 },
    ]);

    // Put ally at 0 HP downed + unconscious, ally2 wounded at 10 HP
    const downed = required(state.entities.ally);
    downed.hp.current = 0;
    downed.life.state = 'downed';
    applyStatus(state, 'ally', 'unconscious', { sourceId: 'ally', params: { zeroHp: true } }, content, []);
    required(state.entities.ally2).hp.current = 10;

    const potionId = required(state.entities.hero?.inventory[0]);
    const thrown = run(
      state,
      { t: 'useAction', actor: 'hero', action: 'throwPotion', itemId: potionId, targets: { point: v(11.5, 0, 10) } },
      content,
      map,
    );
    expect(thrown.state.entities.ally?.life.state).toBe('alive');
    expect(required(thrown.state.entities.ally).hp.current).toBeGreaterThanOrEqual(4);
    expect(required(thrown.state.entities.ally2).hp.current).toBeGreaterThan(10);
    expect(thrown.state.entities.hero?.inventory).not.toContain(potionId);
  });

  it('offhandAttack не дублирует причины отказа и даёт конкретные needLightMainHand / needLightOffHand', () => {
    const { state, content, map } = makeCombat([
      {
        id: 'hero',
        faction: 'party',
        pos: v(10, 0, 10),
        classId: 'fighter',
        level: 3,
        actions: ['offhandAttack'],
        equipment: { mainHand: 'longsword', offHand: 'shield' },
      },
      { id: 'foe', faction: 'hostile', pos: v(11.5, 0, 10) },
    ]);

    const res = validateAction(state, 'hero', 'offhandAttack', { entities: ['foe'] }, {}, content, map);
    expect(res.ok).toBe(false);
    const codes = res.reasons.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length); // no duplicate reason codes!
    expect(codes).toContain('needLightMainHand');
    expect(codes).toContain('needLightOffHand');
    expect(codes).not.toContain('notWielding');
  });

  it('Мёртвые враги пропускаются, смерть в свой ход автопередаёт ход, а победа наступает сразу без живых врагов', () => {
    const hitSeed = seedWhere([20], ([r]) => r === 19);
    const { state, content, map } = makeCombat(
      [
        {
          id: 'wl',
          faction: 'party',
          pos: v(10, 0, 10),
          classId: 'warlock',
          level: 5,
          ac: 10,
          hp: 60,
          actions: ['armorOfAgathys'],
        },
        {
          id: 'foe',
          faction: 'hostile',
          controller: 'ai',
          pos: v(11.5, 0, 10),
          hp: 5,
          equipment: { mainHand: 'dagger' },
        },
        { id: 'foe2', faction: 'hostile', controller: 'ai', pos: v(14, 0, 10), hp: 40 },
      ],
      hitSeed,
    );

    const arm = run(state, { t: 'useAction', actor: 'wl', action: 'armorOfAgathys', targets: {} }, content, map);
    const foeTurn = run(arm.state, { t: 'endTurn', actor: 'wl' }, content, map);
    expect(foeTurn.state.combat?.turn.actorId).toBe('foe');

    // foe hits Warlock on foe's OWN turn → takes 15 cold retaliation → dies at 5 HP → turn auto-advances to foe2!
    const suicide = run(
      foeTurn.state,
      { t: 'useAction', actor: 'foe', action: 'meleeAttack', targets: { entities: ['wl'] } },
      content,
      map,
    );
    expect(suicide.state.entities.foe?.life.state).toBe('dead');
    expect(suicide.state.mode).toBe('combat');
    expect(suicide.state.combat?.turn.actorId).toBe('foe2');

    // Next round skips dead foe; killing foe2 immediately triggers victory!
    const backToWl = run(suicide.state, { t: 'endTurn', actor: 'foe2' }, content, map);
    expect(backToWl.state.combat?.turn.actorId).toBe('wl');
    const lastFoe = required(backToWl.state.entities.foe2);
    lastFoe.hp.current = 1;
    lastFoe.pos = v(11.5, 0, 10);
    const win = run(
      backToWl.state,
      { t: 'useAction', actor: 'wl', action: 'unarmedStrike', targets: { entities: ['foe2'] } },
      content,
      map,
    );
    expect(win.state.mode).toBe('exploration');
    expect(win.state.combat).toBeUndefined();
    expect(eventsOf(win.events, 'combatEnded')[0]?.result).toBe('victory');
  });

  it('Формация клином (не паровозик!), проход сквозь союзника и выход из перекрытия', () => {
    const { state, content, map } = makeCombat([
      { id: 'hero', faction: 'party', pos: v(8, 0, 6), classId: 'fighter', level: 3 },
      { id: 'ally', faction: 'party', pos: v(6.5, 0, 5), classId: 'rogue', level: 3 },
      { id: 'ally2', faction: 'party', pos: v(9.5, 0, 5), classId: 'cleric', level: 3 },
      { id: 'ally3', faction: 'party', pos: v(8, 0, 4), classId: 'wizard', level: 3 },
    ]);
    delete state.combat;
    state.mode = 'exploration';

    // Move group forward along +Z
    const moved = run(state, { t: 'moveTo', actor: 'hero', dest: v(12, 0, 16), group: true }, content, map);
    const leaderPos = required(moved.state.entities.hero).pos;
    const f1 = required(moved.state.entities.ally).pos;
    const f2 = required(moved.state.entities.ally2).pos;
    const f3 = required(moved.state.entities.ally3).pos;

    // Wingmen stand on opposite flanks (lateral spread > 1.5m — wedge, not single-file train!)
    expect(Math.abs(f1.x - f2.x)).toBeGreaterThan(1.5);
    // No overlapping party footprints
    const pts = [leaderPos, f1, f2, f3];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(flatDistance(required(pts[i]), required(pts[j]))).toBeGreaterThanOrEqual(
          footprintRadius('medium') * 2 - 0.05,
        );
      }
    }

    // Pass-through ally: place ally directly between hero and destination → path succeeds through ally!
    const passState = structuredClone(moved.state);
    const walker = required(passState.entities.hero);
    walker.pos = v(10, 0, 10);
    required(passState.entities.ally).pos = v(12, 0, 10);
    required(passState.entities.ally2).pos = v(4, 0, 4);
    required(passState.entities.ally3).pos = v(4, 0, 8);
    const { blockedBy, passableOccupants } = movementBlockers(passState, walker);
    const throughPath = findPath(map, v(10, 0, 10), v(14, 0, 10), {
      radius: footprintRadius('medium'),
      blockedBy,
      passableOccupants,
    });
    expect(throughPath).not.toBeNull();

    // Cannot end on top of ally
    const ontoAlly = findPath(map, v(10, 0, 10), v(12, 0, 10), {
      radius: footprintRadius('medium'),
      blockedBy,
      passableOccupants,
    });
    expect(ontoAlly).toBeNull();

    // Overlap escape: hero starts overlapping an enemy/ally → can STILL path out to a free point!
    walker.pos = v(12.1, 0, 10);
    const escaped = run(passState, { t: 'moveTo', actor: 'hero', dest: v(15, 0, 10) }, content, map);
    expect(flatDistance(required(escaped.state.entities.hero).pos, v(15, 0, 10))).toBeLessThan(0.1);
  });
});
