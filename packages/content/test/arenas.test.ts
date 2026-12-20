import { compileMap, createInitialState, findPath, isGameState, ownActions, type ScenarioDef } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  academyHall,
  astralBridge,
  BATTLE_ARENAS,
  BATTLE_ENEMIES,
  BATTLE_HERO_PRESETS,
  loadBundle,
  provincialRoad,
  STAGE0_PACKS,
  throneHall,
  trialCourtyard,
  validateBundle,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);

const NEW_ENEMIES = [
  'goblin',
  'goblinArcher',
  'skeletonArcher',
  'direWolf',
  'banditBruiser',
  'battleMage',
  'assassin',
] as const;

describe('боевые арены и расширенный бестиарий', () => {
  it('бандл STAGE0_PACKS валидируется без единой ошибки и предупреждения', () => {
    const { errors, warnings } = validateBundle(bundle);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('все 5 арен экспортируются, присутствуют в бандле и имеют переводы ru/en', () => {
    for (const map of [trialCourtyard, academyHall, provincialRoad, throneHall, astralBridge]) {
      expect(bundle.maps[map.id], map.id).toBeDefined();
      expect(bundle.loc.ru[map.name]?.trim(), `${map.id}@ru`).toBeTruthy();
      expect(bundle.loc.en[map.name]?.trim(), `${map.id}@en`).toBeTruthy();
      for (const prop of map.props) {
        expect(bundle.props?.[prop.kind], `${map.id} prop ${prop.kind}`).toBeDefined();
      }
    }
  });

  it.each([
    ['academyHall', academyHall],
    ['provincialRoad', provincialRoad],
    ['throneHall', throneHall],
    ['astralBridge', astralBridge],
  ] as const)('арена %s компилируется и соединяет все спауны Team A с Team B через findPath', (_name, mapDef) => {
    const compiled = compileMap(mapDef);
    const teamA = mapDef.spawns.filter((s) => s.id.startsWith('teamA_'));
    const teamB = mapDef.spawns.filter((s) => s.id.startsWith('teamB_'));
    expect(teamA.length).toBeGreaterThanOrEqual(4);
    expect(teamB.length).toBeGreaterThanOrEqual(6);

    for (const a of teamA) {
      for (const b of teamB) {
        const path = findPath(compiled, a.pos, b.pos, { radius: 0.4 });
        expect(path, `${mapDef.id}: ${a.id} -> ${b.id}`).not.toBeNull();
        expect(path?.length ?? 0).toBeGreaterThan(0);
      }
    }
  });

  it('все 7 новых врагов спавнятся через createInitialState, проходят isGameState и имеют валидные ownActions', () => {
    const compiled = compileMap(academyHall);
    const scenario: ScenarioDef = {
      id: 'battle-test',
      mapId: academyHall.id,
      party: [
        { templateId: 'kairen', spawnId: 'teamA_1', controller: 'p1' },
        { templateId: 'ilvera', spawnId: 'teamA_2', controller: 'p1' },
        { templateId: 'tamir', spawnId: 'teamA_3', controller: 'p1' },
        { templateId: 'pim', spawnId: 'teamA_4', controller: 'p1' },
      ],
      npcs: [
        { templateId: 'goblin', spawnId: 'teamB_1', faction: 'hostile' },
        { templateId: 'goblinArcher', spawnId: 'teamB_2', faction: 'hostile' },
        { templateId: 'skeletonArcher', spawnId: 'teamB_3', faction: 'hostile' },
        { templateId: 'direWolf', spawnId: 'teamB_4', faction: 'hostile' },
        { templateId: 'banditBruiser', spawnId: 'teamB_5', faction: 'hostile' },
        { templateId: 'battleMage', spawnId: 'teamB_6', faction: 'hostile' },
      ],
      encounters: {
        all: { spawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'] },
      },
      dialogues: [],
    };
    const state = createInitialState({ seed: 'arena-check', scenario, content: bundle, map: compiled });
    expect(isGameState(state)).toBe(true);

    // Дополнительно проверим спавн assassin в том же формате сценария.
    const assassinScenario: ScenarioDef = {
      ...scenario,
      id: 'battle-test-assassin',
      npcs: [{ templateId: 'assassin', spawnId: 'teamB_1', faction: 'hostile' }],
      encounters: { all: { spawnIds: ['teamB_1'] } },
    };
    const assassinState = createInitialState({
      seed: 'arena-assassin',
      scenario: assassinScenario,
      content: bundle,
      map: compiled,
    });
    expect(isGameState(assassinState)).toBe(true);

    const spawnedByTemplate = new Map<string, { state: typeof state; entity: (typeof state.entities)[string] }>();
    for (const c of Object.values(state.entities)) spawnedByTemplate.set(c.templateId, { state, entity: c });
    for (const c of Object.values(assassinState.entities))
      spawnedByTemplate.set(c.templateId, { state: assassinState, entity: c });

    for (const id of NEW_ENEMIES) {
      const tmpl = bundle.creatures[id];
      expect(tmpl, id).toBeDefined();
      const entry = spawnedByTemplate.get(id);
      expect(entry, `spawned ${id}`).toBeDefined();
      const actions = ownActions(
        (entry as NonNullable<typeof entry>).state,
        (entry as NonNullable<typeof entry>).entity,
        bundle,
      );
      expect(actions.length, `${id} ownActions`).toBeGreaterThan(0);
      for (const actId of actions) {
        expect(bundle.actions[actId], `${id} action ${actId}`).toBeDefined();
      }
    }
    // Проверяем заклинательные ячейки и реакцию Щит у боевого мага.
    const mage = spawnedByTemplate.get('battleMage')?.entity;
    expect(mage?.resources.spellSlot?.max).toBe(6);
    expect(bundle.creatures.battleMage?.reactions).toContain('shield');
    // Проверяем скорость 15 м у лютого волка.
    expect(bundle.creatures.direWolf?.speed).toEqual({ m: 15 });
  });

  it('метаданные BATTLE_ARENAS, BATTLE_ENEMIES и BATTLE_HERO_PRESETS согласованы с бандлом', () => {
    expect(BATTLE_ARENAS.map((a) => a.id)).toEqual([
      'trialCourtyard',
      'academyHall',
      'provincialRoad',
      'throneHall',
      'astralBridge',
      'caravanAmbush',
    ]);
    for (const arena of BATTLE_ARENAS) {
      const map = bundle.maps[arena.id];
      expect(map, arena.id).toBeDefined();
      expect(bundle.loc.ru[arena.nameKey], arena.nameKey).toBeTruthy();
      expect(bundle.loc.en[arena.nameKey], arena.nameKey).toBeTruthy();
      const spawnIds = new Set(map?.spawns.map((s) => s.id));
      for (const sid of [...arena.teamASpawnIds, ...arena.teamBSpawnIds]) {
        expect(spawnIds.has(sid), `${arena.id}:${sid}`).toBe(true);
      }
    }
    for (const enemy of BATTLE_ENEMIES) {
      const tpl = bundle.creatures[enemy.templateId];
      expect(tpl, enemy.templateId).toBeDefined();
      expect(enemy.cr, `${enemy.templateId}.cr`).toBe(tpl?.cr);
    }
    const roleById = new Map(BATTLE_ENEMIES.map((e) => [e.templateId, e.role]));
    expect(roleById.get('goblin')).toBe('ranged');
    expect(roleById.get('skeleton')).toBe('ranged');
    expect(roleById.get('assassin')).toBe('ranged');
    for (const id of NEW_ENEMIES) {
      expect(
        BATTLE_ENEMIES.some((e) => e.templateId === id),
        id,
      ).toBe(true);
    }
    for (const hero of BATTLE_HERO_PRESETS) {
      expect(bundle.creatures[hero.templateId]?.kind, hero.templateId).toBe('character');
    }
  });

  it('потолок укрытия скомпилированных блокеров совпадает с PropDef.cover на всех 4 аренах', () => {
    for (const mapDef of [trialCourtyard, academyHall, provincialRoad, throneHall]) {
      const compiled = compileMap(mapDef);
      const propsById = new Map(mapDef.props.map((p) => [p.id, p]));
      for (const blocker of compiled.blockers) {
        if (!blocker.propId) continue;
        const prop = propsById.get(blocker.propId);
        expect(prop, `${mapDef.id}:${blocker.propId}`).toBeDefined();
        const expected = bundle.props?.[prop?.kind ?? '']?.cover ?? 'full';
        expect(blocker.cover, `${mapDef.id}:${blocker.propId}(${prop?.kind})`).toBe(expected);
      }
    }
  });

  it('provincialRoad: валуны не пересекаются с осыпями rubble_*', () => {
    const compiled = compileMap(provincialRoad);
    const rubble = provincialRoad.brushes.filter((b) => b.kind === 'rubble');
    const boulders = compiled.blockers.filter((b) => b.propId?.startsWith('boulder_'));
    expect(boulders).toHaveLength(4);
    for (const boulder of boulders) {
      for (const r of rubble) {
        const overlapX = boulder.min.x < r.max.x && boulder.max.x > r.min.x;
        const overlapZ = boulder.min.z < r.max.z && boulder.max.z > r.min.z;
        expect(overlapX && overlapZ, `${boulder.propId} vs ${r.id}`).toBe(false);
      }
    }
  });

  it('происхождение и стат-блоки SRD 5.2.1 и original точны', () => {
    expect(bundle.creatures.assassin).toMatchObject({
      pack: 'original',
      source: 'original',
      license: 'project',
      cr: 2,
      hp: { max: 39, dice: '6d8+12' },
    });
    expect(bundle.actions.poisonStrike).toMatchObject({
      pack: 'original',
      source: 'original',
      license: 'project',
    });
    expect(bundle.creatures.battleMage).toMatchObject({
      pack: 'original',
      license: 'project',
      hp: { max: 33, dice: '6d8+6' },
    });
    expect(bundle.creatures.goblin).toMatchObject({
      pack: 'core-srd521',
      source: 'SRD5.2.1',
      license: 'CC-BY-4.0',
      creatureType: 'fey',
      ac: { value: 15 },
      hp: { max: 10, dice: '3d6' },
      equipment: { body: 'leatherArmor', mainHand: 'scimitar', offHand: 'shield', ranged: 'shortbow' },
    });
    expect(bundle.creatures.goblin?.abilities.dex).toBe(15);
    expect(bundle.creatures.direWolf).toMatchObject({
      pack: 'core-srd521',
      source: 'SRD5.2.1',
      license: 'CC-BY-4.0',
      hp: { max: 22, dice: '3d10+6' },
    });
    expect(bundle.actions.direBite?.outcomes.onHit?.[0]).toMatchObject({
      e: 'damage',
      amount: { sum: [{ dice: '1d10' }, { abilityMod: 'str' }] },
      type: 'piercing',
    });
  });
});
