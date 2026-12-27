import {
  applyCommand,
  canLand,
  compileMap,
  createInitialState,
  findPath,
  hasLineOfSight,
  isGameState,
  ownActions,
  queries,
  type ScenarioDef,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  academyHall,
  astralBridge,
  BATTLE_ARENAS,
  BATTLE_ENEMIES,
  BATTLE_HERO_PRESETS,
  caravanAmbush,
  ENCOUNTER_PRESETS,
  eclipseForge,
  floodedArchive,
  loadBundle,
  provincialRoad,
  STAGE0_PACKS,
  skyOrrery,
  throneHall,
  trialCourtyard,
  validateBundle,
} from '../src';

const arenas = [
  trialCourtyard,
  academyHall,
  provincialRoad,
  throneHall,
  astralBridge,
  caravanAmbush,
  floodedArchive,
  skyOrrery,
  eclipseForge,
];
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

  it('все 9 арен экспортируются, присутствуют в бандле и имеют переводы ru/en', () => {
    for (const map of arenas) {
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
    ['floodedArchive', floodedArchive],
    ['skyOrrery', skyOrrery],
    ['eclipseForge', eclipseForge],
  ] as const)(
    'арена %s компилируется и соединяет все спауны Team A с Team B при r = 0.5 через findPath',
    (_name, mapDef) => {
      const compiled = compileMap(mapDef);
      const teamA = mapDef.spawns.filter((s) => s.id.startsWith('teamA_'));
      const teamB = mapDef.spawns.filter((s) => s.id.startsWith('teamB_'));
      expect(teamA.length).toBeGreaterThanOrEqual(4);
      expect(teamB.length).toBeGreaterThanOrEqual(6);

      for (const a of teamA) {
        expect(canLand(compiled, a.pos, 0.5), `${mapDef.id}: canLand ${a.id}`).toBe(true);
        for (const b of teamB) {
          expect(canLand(compiled, b.pos, 0.5), `${mapDef.id}: canLand ${b.id}`).toBe(true);
          const path = findPath(compiled, a.pos, b.pos, { radius: 0.5 });
          expect(path, `${mapDef.id}: ${a.id} -> ${b.id}`).not.toBeNull();
          expect(path?.length ?? 0).toBeGreaterThan(0);
        }
      }
    },
  );

  it('caravanAmbush: все спауны (герои, враги, кучер) проходимы и связаны при r = 0.5', () => {
    const compiled = compileMap(caravanAmbush);
    const anchor = { x: 22, y: 0, z: 18 };
    expect(canLand(compiled, anchor, 0.5)).toBe(true);
    for (const sp of caravanAmbush.spawns) {
      expect(canLand(compiled, sp.pos, 0.5), `caravanAmbush canLand ${sp.id}`).toBe(true);
      const path = findPath(compiled, sp.pos, anchor, { radius: 0.5 });
      expect(path, `caravanAmbush path ${sp.id} -> center`).not.toBeNull();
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

  it('spawns the royal court in the throne hall with working armour and bilingual presets', () => {
    const roster = ['royalGuard', 'spellbreakerKnight', 'eclipseArchmage', 'usurperKing'];
    const npcs = roster.map((templateId, i) => ({
      templateId,
      spawnId: `teamB_${i + 1}`,
      faction: 'hostile' as const,
    }));
    const scenario: ScenarioDef = {
      id: 'court-test',
      mapId: throneHall.id,
      party: [{ templateId: 'kairen', spawnId: 'teamA_1', controller: 'p1' }],
      npcs,
      encounters: { all: { spawnIds: npcs.map((n) => n.spawnId) } },
      dialogues: [],
    };
    const state = createInitialState({ seed: 'crown', scenario, content: bundle, map: compileMap(throneHall) });
    expect(isGameState(state)).toBe(true);
    for (const [i, npc] of npcs.entries()) {
      const c = state.entities[npc.spawnId];
      expect.assert(c);
      expect(queries.ac(state, c.id, bundle)).toBe([18, 16, 14, 18][i]);
      expect(c.hp.max).toBe([45, 52, 48, 88][i]);
      expect(ownActions(state, c, bundle)).toContain('meleeAttack');
      expect(BATTLE_ENEMIES.find((e) => e.templateId === npc.templateId)?.role).toBe(
        ['tank', 'skirmisher', 'caster', 'boss'][i],
      );
      if (npc.templateId === 'spellbreakerKnight')
        expect(c.inventory.some((id) => state.items[id]?.defId === 'bolts')).toBe(true);
    }
    for (const id of ['inquisitionStrike', 'eclipseCoven', 'royalCourt']) {
      const preset = ENCOUNTER_PRESETS.find((p) => p.id === id);
      expect.assert(preset);
      for (const locale of ['ru', 'en'] as const) expect(bundle.loc[locale][preset.nameKey]).toBeTruthy();
      for (const tid of preset.templateIds) expect(bundle.creatures[tid]?.kind).toBe('monster');
    }
  });

  it('метаданные BATTLE_ARENAS, BATTLE_ENEMIES и BATTLE_HERO_PRESETS согласованы с бандлом', () => {
    expect(BATTLE_ARENAS.map((a) => a.id)).toEqual([
      'academyHall',
      'provincialRoad',
      'throneHall',
      'astralBridge',
      'caravanAmbush',
      'trialCourtyard',
      'floodedArchive',
      'skyOrrery',
      'eclipseForge',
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

  it('потолок укрытия скомпилированных блокеров совпадает с PropDef.cover на всех 9 аренах', () => {
    for (const mapDef of arenas) {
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

  it('все climbLinks на всех 9 картах проходимы при r = 0.5 и все приставные лестницы работают вверх и вниз', () => {
    for (const mapDef of arenas) {
      const compiled = compileMap(mapDef);
      for (const link of mapDef.climbLinks ?? []) {
        expect(canLand(compiled, link.from, 0.5), `${mapDef.id} link.from`).toBe(true);
        expect(canLand(compiled, link.to, 0.5), `${mapDef.id} link.to`).toBe(true);
      }
      for (const ladder of mapDef.props.filter((p) => p.interact?.includes('climb'))) {
        const link = mapDef.climbLinks?.find(
          (l) =>
            l.kind === 'ladder' &&
            (Math.hypot(l.from.x - ladder.pos.x, l.from.z - ladder.pos.z) <= 1.5 ||
              Math.hypot(l.to.x - ladder.pos.x, l.to.z - ladder.pos.z) <= 1.5),
        );
        expect(link, `${mapDef.id}:${ladder.id} climbLink`).toBeDefined();
        if (!link) continue;
        const firstSpawn = mapDef.spawns[0];
        if (!firstSpawn) continue;
        const sc: ScenarioDef = {
          id: `climb-check-${mapDef.id}`,
          mapId: mapDef.id,
          party: [{ templateId: 'kairen', spawnId: firstSpawn.id, controller: 'p1' }],
          npcs: [],
          encounters: {},
          dialogues: [],
        };
        const baseState = createInitialState({ seed: 'climb', scenario: sc, content: bundle, map: compiled });
        const hero = baseState.entities[firstSpawn.id];
        expect(hero).toBeDefined();
        if (!hero) continue;
        // Вверх: от link.from к link.to
        hero.pos = { ...link.from };
        const up = applyCommand(
          baseState,
          { t: 'interact', actor: hero.id, verb: 'climb', target: { prop: ladder.id } },
          bundle,
          compiled,
        );
        expect(up.ok, `${mapDef.id}:${ladder.id} climb UP`).toBe(true);
        if (up.ok) expect(up.state.entities[hero.id]?.pos.y).toBeCloseTo(link.to.y, 2);

        // Вниз: от link.to к link.from
        const topState = up.ok ? up.state : baseState;
        const topHero = topState.entities[hero.id];
        if (topHero) topHero.pos = { ...link.to };
        const down = applyCommand(
          topState,
          { t: 'interact', actor: hero.id, verb: 'climb', target: { prop: ladder.id } },
          bundle,
          compiled,
        );
        expect(down.ok, `${mapDef.id}:${ladder.id} climb DOWN`).toBe(true);
        if (down.ok) expect(down.state.entities[hero.id]?.pos.y).toBeCloseTo(link.from.y, 2);
      }
    }
    // Проверяем, что в academyHall путь по ladder_n к teamB_5 короткий (не 59.5 м в обход!).
    const academy = compileMap(academyHall);
    const shortClimb = findPath(academy, { x: 25.25, y: 0, z: 28.75 }, { x: 19.25, y: 3, z: 31.75 }, { radius: 0.5 });
    expect(shortClimb).not.toBeNull();
    expect(shortClimb?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(18);
  });

  it('caravanAmbush и provincialRoad: прямой проход мимо повозок и к сундуку без 19-метровых обходов при r = 0.5', () => {
    const caravan = compileMap(caravanAmbush);
    // Между повозками через сундук (юг → север)
    const betweenWagons = findPath(
      caravan,
      { x: 22.25, y: 0, z: 14.75 },
      { x: 22.25, y: 0, z: 19.75 },
      { radius: 0.5 },
    );
    expect(betweenWagons).not.toBeNull();
    expect(betweenWagons?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(7.5);
    // Бывший 19.2 м крюк у задней повозки
    const pastRear = findPath(caravan, { x: 25.25, y: 0, z: 19.75 }, { x: 27.75, y: 0, z: 17.75 }, { radius: 0.5 });
    expect(pastRear).not.toBeNull();
    expect(pastRear?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(6.5);
    // Прямые проходы вдоль южной и северной обочин
    const southLane = findPath(caravan, { x: 14.25, y: 0, z: 15.25 }, { x: 29.75, y: 0, z: 15.25 }, { radius: 0.5 });
    expect(southLane).not.toBeNull();
    expect(southLane?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(18.5);
    const northLane = findPath(caravan, { x: 14.25, y: 0, z: 20.75 }, { x: 29.75, y: 0, z: 20.75 }, { radius: 0.5 });
    expect(northLane).not.toBeNull();
    expect(northLane?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(18.5);

    const road = compileMap(provincialRoad);
    // Бывшие 10–15 м крюки мимо wagon_e и wagon_w
    const roadEast = findPath(road, { x: 22.75, y: 0, z: 14.75 }, { x: 27.25, y: 0, z: 14.75 }, { radius: 0.5 });
    expect(roadEast).not.toBeNull();
    expect(roadEast?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(6.0);
    const roadWest = findPath(road, { x: 16.75, y: 0, z: 20.75 }, { x: 21.25, y: 0, z: 20.75 }, { radius: 0.5 });
    expect(roadWest).not.toBeNull();
    expect(roadWest?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(6.0);
    const roadSouthLane = findPath(road, { x: 14.25, y: 0, z: 14.75 }, { x: 29.75, y: 0, z: 14.75 }, { radius: 0.5 });
    expect(roadSouthLane).not.toBeNull();
    expect(roadSouthLane?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(18.5);
    const roadNorthLane = findPath(road, { x: 14.25, y: 0, z: 20.75 }, { x: 29.75, y: 0, z: 20.75 }, { radius: 0.5 });
    expect(roadNorthLane).not.toBeNull();
    expect(roadNorthLane?.length ?? Number.POSITIVE_INFINITY).toBeLessThan(18.5);
  });

  it('astralBridge: каждый герой видит ≥ 3 из 4 наземных врагов и может таргетить point/AoE на башни (и обратно)', () => {
    const compiled = compileMap(astralBridge);
    const teamA = astralBridge.spawns.filter((s) => s.id.startsWith('teamA_'));
    const teamBGround = astralBridge.spawns.filter((s) => ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4'].includes(s.id));
    const teamBTowers = astralBridge.spawns.filter((s) => ['teamB_5', 'teamB_6'].includes(s.id));

    for (const a of teamA) {
      const visibleGround = teamBGround.filter((b) => hasLineOfSight(compiled, a.pos, b.pos));
      expect(visibleGround.length, `${a.id} sees ground teamB`).toBeGreaterThanOrEqual(3);
      for (const tower of teamBTowers) {
        expect(hasLineOfSight(compiled, a.pos, tower.pos), `${a.id} -> ${tower.id} LOS`).toBe(true);
      }
    }
    for (const b of teamBGround) {
      const visibleHeroes = teamA.filter((a) => hasLineOfSight(compiled, b.pos, a.pos));
      expect(visibleHeroes.length, `${b.id} sees teamA`).toBeGreaterThanOrEqual(3);
    }

    // Реальная проверка validateAction для point/AoE заклинания (grease / fireball) с позиций героев на башни
    const sc: ScenarioDef = {
      id: 'astral-los-check',
      mapId: astralBridge.id,
      party: teamA.map((s) => ({ templateId: 'pim', spawnId: s.id, controller: 'p1' })),
      npcs: [...teamBGround, ...teamBTowers].map((s) => ({
        templateId: s.entityTemplate,
        spawnId: s.id,
        faction: 'hostile' as const,
      })),
      encounters: {},
      dialogues: [],
    };
    const state = createInitialState({ seed: 'astral-los', scenario: sc, content: bundle, map: compiled });
    for (const a of teamA) {
      for (const tower of teamBTowers) {
        const res = validateAction(state, a.id, 'grease', { point: tower.pos }, { slotLevel: 1 }, bundle, compiled);
        expect(
          res.reasons.map((r) => r.code),
          `${a.id} grease -> ${tower.id}`,
        ).not.toContain('noLineOfSight');
      }
    }
  });

  it('действие search выдано всем персонажам отряда и боевым врагам', () => {
    for (const id of [
      'kairen',
      'ilvera',
      'tamir',
      'pim',
      ...NEW_ENEMIES,
      'bandit',
      'banditCaptain',
      'scout',
      'skeleton',
      'wolf',
      'corvinGast',
      'lissaMagpie',
      'caravanCaptain',
      'caravanMage',
      'caravanGuard',
      'caravanScout',
    ]) {
      expect(bundle.creatures[id]?.actions, `${id} has search`).toContain('search');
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
    expect(bundle.creatures.direWolf?.actions).toContain('direWolfBite');
    expect(bundle.actions.direWolfBite?.outcomes.onHit?.[0]).toMatchObject({
      e: 'damage',
      amount: { sum: [{ dice: '1d10' }, { abilityMod: 'str' }] },
      type: 'piercing',
    });
  });
});
