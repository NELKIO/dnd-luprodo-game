import { describe, expect, it } from 'vitest';
import {
  type ActionDef,
  applyCommand,
  applyStatus,
  type ContentBundle,
  type Creature,
  compileMap,
  computeVisionConePolygon,
  DEFAULT_VISION_RANGE,
  EXTENDED_VISION_RANGE,
  type GameState,
  type HazardDef,
  isPointInVisionCone,
  type MapDef,
  observedByEnemies,
  sharedTurnGroup,
  VISION_CONE_HALF_ANGLE,
  validateAction,
  visionRangeOf,
} from '../src';
import { arm, duelContent, duelState, eventsOf, fighter, reseed, seedWhere, v } from './fixtures/duel';
import { makeMapDef } from './fixtures/miniMap';

const PROV = { source: 'test', license: 'project' } as const;

function stealthContent(): ContentBundle {
  const base = duelContent();
  const hideAction: ActionDef = {
    id: 'hide',
    name: 'test.action.hide.name',
    description: 'test.action.hide.desc',
    ...PROV,
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'stealth', dc: 15 },
    outcomes: { onCheckSuccess: [{ e: 'applyStatus', to: 'self', status: 'hidden', duration: 'permanent' }] },
  };
  const cunningHide: ActionDef = {
    ...hideAction,
    id: 'cunningHide',
    economy: 'bonus',
  };
  const searchAction: ActionDef = {
    id: 'search',
    name: 'test.action.search.name',
    description: 'test.action.search.desc',
    ...PROV,
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'wis', skill: 'perception', dc: { tier: 'medium' } },
    outcomes: {},
  };
  const jumpAction: ActionDef = {
    id: 'jump',
    name: 'test.action.jump.name',
    description: 'test.action.jump.desc',
    ...PROV,
    tags: ['movement'],
    economy: { movement: { ft: 15 } },
    targeting: { type: 'point', range: { ft: 15 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'jump', d: { ft: 15 }, provokes: true }] },
  };
  const fogCloud: HazardDef = {
    id: 'fogCloud',
    name: 'test.hazard.fogCloud.name',
    description: 'test.hazard.fogCloud.desc',
    ...PROV,
    layer: 'cloud',
    blocksSight: true,
    duration: { minutes: 1 },
  };
  return {
    ...base,
    actions: {
      ...base.actions,
      hide: hideAction,
      cunningHide,
      search: searchAction,
      jump: jumpAction,
    },
    statuses: {
      ...base.statuses,
      blinded: {
        id: 'blinded',
        name: 'test.status.blinded.name',
        description: 'test.status.blinded.desc',
        ...PROV,
        groups: ['condition'],
      },
      invisible: {
        id: 'invisible',
        name: 'test.status.invisible.name',
        description: 'test.status.invisible.desc',
        ...PROV,
        groups: ['condition'],
      },
      hidden: {
        ...(base.statuses.hidden as NonNullable<ContentBundle['statuses']['hidden']>),
        implies: ['invisible'],
      },
    },
    hazards: {
      ...base.hazards,
      fogCloud,
    },
  };
}

/** Арена 20×20 м с массивной колонной в центре `[9..11] × [9..11]` высотой 3 м. */
function pillarMap() {
  const def: MapDef = makeMapDef({
    size: { w: 20, d: 20 },
    brushes: [
      { id: 'floor', kind: 'floor', min: v(0, -0.2, 0), max: v(20, 0, 20), material: 'stone' },
      { id: 'pillar1', kind: 'pillar', min: v(9, 0, 9), max: v(11, 3, 11), material: 'stone' },
    ],
  });
  return compileMap(def);
}

describe('Конусы обзора и скрытность BG3', () => {
  it('computeVisionConePolygon и isPointInVisionCone: видит спереди, не видит со спины, колонна отбрасывает тень', () => {
    const map = pillarMap();
    const content = stealthContent();
    // Враг стоит в (10, 0, 5) и смотрит на +Z (facing = 0) прямо на колонну [9..11] × [9..11]
    const guard = fighter('guard', 'duel.brute', v(10, 0, 5), { facing: 0 });
    expect(visionRangeOf(guard, content)).toBe(DEFAULT_VISION_RANGE);

    // Разведчик / высокая внимательность → 15 м; ослеплённый → 0 м
    const scout = fighter('scout', 'duel.brute', v(10, 0, 5), {
      abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 16, cha: 10 },
      proficiencies: { saves: [], skills: { perception: 2 }, weapons: [], armor: [] },
    });
    expect(visionRangeOf(scout, content)).toBe(EXTENDED_VISION_RANGE);
    const blindState = duelState([guard], content);
    applyStatus(blindState, 'guard', 'blinded', {}, content, []);
    expect(visionRangeOf(blindState.entities.guard as Creature, content)).toBe(0);

    // Точка прямо перед врагом до колонны — видна
    expect(isPointInVisionCone(map, guard, v(10, 0, 7.5), 12, VISION_CONE_HALF_ANGLE)).toBe(true);
    // Точка за спиной врага — НЕ видна
    expect(isPointInVisionCone(map, guard, v(10, 0, 2), 12, VISION_CONE_HALF_ANGLE)).toBe(false);
    // Точка далеко сбоку (90° от взгляда, вне ±55°) — НЕ видна
    expect(isPointInVisionCone(map, guard, v(15, 0, 5), 12, VISION_CONE_HALF_ANGLE)).toBe(false);
    // Точка дальше дальности обзора (13.5 м > 12 м) — НЕ видна
    expect(isPointInVisionCone(map, guard, v(10, 0, 18.5), 12, VISION_CONE_HALF_ANGLE)).toBe(false);
    // Точка в тени ЗА колонной (10, 0, 13) — НЕ видна (колонна перекрывает!)
    expect(isPointInVisionCone(map, guard, v(10, 0, 13), 12, VISION_CONE_HALF_ANGLE)).toBe(false);
    // Точка сбоку от колонны в пределах угла (±55°) — видна
    expect(isPointInVisionCone(map, guard, v(13.5, 0, 10), 12, VISION_CONE_HALF_ANGLE)).toBe(true);

    // Полигон конуса: центральный луч упирается в переднюю грань колонны (z ≈ 9), а боковые лучи уходят на полные 12 м
    const poly = computeVisionConePolygon(map, guard.pos, guard.facing, 12, VISION_CONE_HALF_ANGLE, 28);
    expect(poly.length).toBe(30); // origin + 29 точек лучей
    expect(poly[0]).toEqual(guard.pos);
    // Центральный луч (индекс 1 + 14 = 15) смотрит ровно по +Z (angle = 0) и упирается в колонну на z = 9 (длина 4 м, не 12 м)
    const centerTip = poly[15] as { x: number; y: number; z: number };
    expect(centerTip.x).toBeCloseTo(10, 3);
    expect(centerTip.z).toBeCloseTo(9, 2);
    expect(centerTip.y).toBeCloseTo(0, 2); // не задирается на высоту колонны 3 м!
    // Крайний луч (индекс 1) идёт в обход колонны на полную дальность ~12 м
    const edgeTip = poly[1] as { x: number; y: number; z: number };
    const edgeDist = Math.sqrt((edgeTip.x - guard.pos.x) ** 2 + (edgeTip.z - guard.pos.z) ** 2);
    expect(edgeDist).toBeCloseTo(12, 1);
  });

  it('hide/cunningHide запрещён в конусе обзора врага (inEnemySight) и успешен за колонной, со спины и в Fog Cloud', () => {
    const map = pillarMap();
    const content = stealthContent();
    const rogue = fighter('rogue', 'duel.rogue', v(10, 0, 7.5), {
      actions: ['hide', 'cunningHide', 'meleeAttack'],
      proficiencies: { saves: ['dex'], skills: { stealth: 2 }, weapons: ['simple', 'martial'], armor: [] },
    });
    const guard = fighter('guard', 'duel.brute', v(10, 0, 5), { facing: 0 });
    const state = duelState([rogue, guard], content);
    // Гарантированный успех проверки Скрытности (d20 = 18 + 3 + 4 = 25 >= 15)
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 15),
    );

    // 1. В зоне обзора врага — отказ inEnemySight
    expect(observedByEnemies(state, 'rogue', content, map)).toEqual(['guard']);
    const denied = applyCommand(state, { t: 'useAction', actor: 'rogue', action: 'hide', targets: {} }, content, map);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reasons.map((r) => r.code)).toContain('inEnemySight');

    // 2. В Fog Cloud даже перед лицом врага — можно спрятаться!
    const fogState = structuredClone(state);
    fogState.hazards.push({ id: 'h1', hazard: 'fogCloud', center: v(10, 0, 7.5), radius: 2 });
    expect(observedByEnemies(fogState, 'rogue', content, map)).toEqual([]);
    const fogHide = applyCommand(
      fogState,
      { t: 'useAction', actor: 'rogue', action: 'cunningHide', targets: {} },
      content,
      map,
    );
    expect(fogHide.ok).toBe(true);

    // 3. За колонной — можно спрятаться, stealthRoll сохраняется в params статуса hidden
    const behindPillar = structuredClone(state);
    (behindPillar.entities.rogue as Creature).pos = v(10, 0, 13);
    expect(observedByEnemies(behindPillar, 'rogue', content, map)).toEqual([]);
    const okPillar = applyCommand(
      behindPillar,
      { t: 'useAction', actor: 'rogue', action: 'hide', targets: {} },
      content,
      map,
    );
    expect(okPillar.ok).toBe(true);
    if (okPillar.ok) {
      const hiddenInst = okPillar.state.entities.rogue?.statuses.find((s) => s.statusId === 'hidden');
      expect(hiddenInst).toBeDefined();
      expect(Number(hiddenInst?.params?.stealthRoll)).toBeGreaterThanOrEqual(15);
    }

    // 4. За спиной врага — можно спрятаться
    const behindBack = structuredClone(state);
    (behindBack.entities.rogue as Creature).pos = v(10, 0, 2);
    expect(observedByEnemies(behindBack, 'rogue', content, map)).toEqual([]);
    const okBack = applyCommand(
      behindBack,
      { t: 'useAction', actor: 'rogue', action: 'cunningHide', targets: {} },
      content,
      map,
    );
    expect(okBack.ok).toBe(true);
  });

  it('враг НЕ может атаковать hidden-цель (targetHidden), но AoE по площади всё равно задевает', () => {
    const map = pillarMap();
    const content = stealthContent();
    const guard = fighter('guard', 'duel.brute', v(5, 0, 5), {
      actions: ['meleeAttack', 'rangedAttack', 'burningHands'],
      classes: [{ classId: 'wizard', level: 3 }],
      resources: { spellSlot: { current: 2, max: 2, byLevel: [2], byLevelMax: [2] } },
    });
    const rogue = fighter('rogue', 'duel.rogue', v(6, 0, 5));
    const state = duelState([guard, rogue], content);
    arm(state, 'guard', 'mainHand', 'longsword');
    applyStatus(state, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 18 } }, content, []);

    const vRes = validateAction(state, 'guard', 'meleeAttack', { entities: ['rogue'] }, {}, content, map);
    expect(vRes.ok).toBe(false);
    expect(vRes.reasons.map((r) => r.code)).toContain('targetHidden');

    const atkCmd = applyCommand(
      state,
      { t: 'useAction', actor: 'guard', action: 'meleeAttack', targets: { entities: ['rogue'] } },
      content,
      map,
    );
    expect(atkCmd.ok).toBe(false);
    if (!atkCmd.ok) expect(atkCmd.reasons.map((r) => r.code)).toContain('targetHidden');

    // AoE по направлению (Burning Hands) всё равно может задеть спрятавшегося плута в конусе
    const aoeCmd = applyCommand(
      state,
      { t: 'useAction', actor: 'guard', action: 'burningHands', targets: { direction: v(1, 0, 0) } },
      content,
      map,
    );
    expect(aoeCmd.ok).toBe(true);
    if (aoeCmd.ok) {
      expect(eventsOf(aoeCmd.events, 'damage').some((e) => e.target === 'rogue')).toBe(true);
    }
  });

  it('движение hidden в конус обзора врага и поворот/поход врага раскрывают скрытность', () => {
    const map = pillarMap();
    const content = stealthContent();

    // Сценарий А: плут прячется за колонной (stealthRoll = 22), затем выходит на < 2.5 м перед лицом врага → мгновенное обнаружение!
    const rogue = fighter('rogue', 'duel.rogue', v(8, 0, 7));
    const guard = fighter('guard', 'duel.brute', v(10, 0, 5), { facing: 0 });
    const sClose = duelState([rogue, guard], content);
    applyStatus(sClose, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 22 } }, content, []);

    const moveClose = applyCommand(sClose, { t: 'moveTo', actor: 'rogue', dest: v(10, 0, 7) }, content, map);
    expect(moveClose.ok).toBe(true);
    if (moveClose.ok) {
      expect(moveClose.state.entities.rogue?.statuses.some((st) => st.statusId === 'hidden')).toBe(false);
      expect(eventsOf(moveClose.events, 'statusRemoved').some((e) => e.statusId === 'hidden')).toBe(true);
    }

    // Сценарий Б: дистанция 5 м (≥ 2.5 м), но пассивная Внимательность разведчика (15) >= stealthRoll (12) → обнаружен!
    const rogue2 = fighter('rogue', 'duel.rogue', v(5, 0, 10));
    const scout = fighter('scout', 'duel.brute', v(10, 0, 4), {
      facing: 0,
      abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 12, cha: 10 },
      proficiencies: { saves: [], skills: { perception: 2 }, weapons: [], armor: [] }, // +1 + 2*2 = +5 → PP = 15
    });
    const sMid = duelState([rogue2, scout], content);
    applyStatus(sMid, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 12 } }, content, []);

    const moveMid = applyCommand(sMid, { t: 'moveTo', actor: 'rogue', dest: v(10, 0, 8) }, content, map);
    expect(moveMid.ok).toBe(true);
    if (moveMid.ok) {
      expect(moveMid.state.entities.rogue?.statuses.some((st) => st.statusId === 'hidden')).toBe(false);
      expect(eventsOf(moveMid.events, 'statusRemoved').some((e) => e.statusId === 'hidden')).toBe(true);
    }

    // Сценарий В: враг двигается и поворачивает свой facing на скрытого плута (stealthRoll = 10) → плут раскрывается!
    const guard3 = fighter('guard', 'duel.brute', v(5, 0, 5), { facing: Math.PI }); // смотрит на -Z (от плута)
    const rogue3 = fighter('rogue', 'duel.rogue', v(5, 0, 10));
    const sSweep = duelState([guard3, rogue3], content);
    applyStatus(sSweep, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 10 } }, content, []);

    const guardWalk = applyCommand(sSweep, { t: 'moveTo', actor: 'guard', dest: v(5, 0, 7) }, content, map);
    expect(guardWalk.ok).toBe(true);
    if (guardWalk.ok) {
      // Враг шёл в +Z → facing обновился примерно до 0
      expect(Math.abs(guardWalk.state.entities.guard?.facing ?? 99)).toBeLessThan(0.1);
      expect(guardWalk.state.entities.rogue?.statuses.some((st) => st.statusId === 'hidden')).toBe(false);
    }
  });

  it('действие search раскрывает скрытого врага при успешной проверке Внимательности', () => {
    const map = pillarMap();
    const content = stealthContent();
    const guard = fighter('guard', 'duel.brute', v(5, 0, 5), {
      facing: Math.PI, // смотрит в противоположную сторону
      actions: ['search'],
    });
    const rogue = fighter('rogue', 'duel.rogue', v(5, 0, 9));
    const state = duelState([guard, rogue], content);
    applyStatus(state, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 14 } }, content, []);
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 16),
    );

    const res = applyCommand(state, { t: 'useAction', actor: 'guard', action: 'search', targets: {} }, content, map);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.entities.rogue?.statuses.some((st) => st.statusId === 'hidden')).toBe(false);
      expect(eventsOf(res.events, 'statusRemoved').some((e) => e.statusId === 'hidden')).toBe(true);
    }
  });
});

describe('Свободный порядок хода в общем блоке инициативы (BG3 Shared Initiative Group)', () => {
  it('sharedTurnGroup корректно выделяет непрерывные блоки (пропуская мёртвых, не перескакивая через врагов и конец раунда)', () => {
    const content = stealthContent();
    const airen = fighter('airen', 'duel.fighter', v(2, 0, 2));
    const riya = fighter('riya', 'duel.rogue', v(3, 0, 2));
    const bandit = fighter('bandit', 'duel.brute', v(10, 0, 10));
    const leon = fighter('leon', 'duel.fighter', v(4, 0, 2));
    const selena = fighter('selena', 'duel.wizard', v(5, 0, 2));

    const state = duelState([airen, riya, bandit, leon, selena], content);
    expect(sharedTurnGroup(state)).toEqual(['airen', 'riya']);

    // Когда бандит между блоками мёртв — все 4 союзника сливаются в один блок!
    const merged = structuredClone(state);
    (merged.entities.bandit as Creature).life.state = 'dead';
    expect(sharedTurnGroup(merged)).toEqual(['airen', 'riya', 'leon', 'selena']);

    // На ходе ИИ — пусто
    const aiTurn = structuredClone(state);
    if (aiTurn.combat) {
      aiTurn.combat.index = 2;
      aiTurn.combat.turn.actorId = 'bandit';
    }
    expect(sharedTurnGroup(aiTurn)).toEqual([]);

    // Позже в раунде блок [leon, selena] не захватывает начало раунда [airen, riya]
    const secondBlock = structuredClone(state);
    if (secondBlock.combat) {
      secondBlock.combat.index = 3;
      secondBlock.combat.turn.actorId = 'leon';
    }
    expect(sharedTurnGroup(secondBlock)).toEqual(['leon', 'selena']);
  });

  it('switchTurnActor сохраняет движение и действия: Эйрен 3 м → Рия атакует → возврат на Эйрена → оба завершают → враг', () => {
    const map = pillarMap();
    const content = stealthContent();
    const airen = fighter('airen', 'duel.fighter', v(2, 0, 2));
    const riya = fighter('riya', 'duel.rogue', v(5, 0, 5));
    const bandit = fighter('bandit', 'duel.brute', v(6, 0, 5), {
      hp: { current: 80, max: 80, temp: 0 },
    });

    let state: GameState = duelState([airen, riya, bandit], content);
    arm(state, 'airen', 'mainHand', 'longsword');
    arm(state, 'riya', 'mainHand', 'rapier');

    // Старт: ход Эйрена, полный запас 9 м, actionUsed = 0
    expect(state.combat?.turn.actorId).toBe('airen');
    expect(state.combat?.turn.movementLeft).toBeCloseTo(9, 2);
    expect(state.combat?.turn.actionUsed).toBe(0);

    // 1. Эйрен проходит 3 м (из (2,0,2) в (5,0,2))
    const r1 = applyCommand(state, { t: 'moveTo', actor: 'airen', dest: v(5, 0, 2) }, content, map);
    expect(r1.ok).toBe(true);
    if (!r1.ok) throw new Error('move failed');
    state = r1.state;
    const airenMoveLeft = state.combat?.turn.movementLeft ?? 0;
    expect(airenMoveLeft).toBeCloseTo(6, 1);

    // 2. Переключаемся на Рию (в том же блоке инициативы!)
    const r2 = applyCommand(state, { t: 'switchTurnActor', actor: 'riya' }, content, map);
    expect(r2.ok).toBe(true);
    if (!r2.ok) throw new Error('switch to riya failed');
    state = r2.state;
    expect(state.combat?.turn.actorId).toBe('riya');
    expect(state.combat?.index).toBe(1);
    expect(state.combat?.turn.movementLeft).toBeCloseTo(9, 2);
    expect(state.combat?.turn.actionUsed).toBe(0);

    // 3. Рия атакует бандита
    const r3 = applyCommand(
      state,
      { t: 'useAction', actor: 'riya', action: 'meleeAttack', targets: { entities: ['bandit'] } },
      content,
      map,
    );
    expect(r3.ok).toBe(true);
    if (!r3.ok) throw new Error('riya attack failed');
    state = r3.state;
    expect(state.combat?.turn.actionUsed).toBe(1);

    // 4. Возвращаемся на Эйрена — его оставшиеся 6 м движения и 0 потраченных действий СОХРАНИЛИСЬ!
    // При этом статусы turnStart (например rounds: 1) НЕ тикнули повторно!
    applyStatus(state, 'airen', 'shieldSpell', { sourceId: 'airen', duration: { rounds: 1 } }, content, []);
    const r4 = applyCommand(state, { t: 'switchTurnActor', actor: 'airen' }, content, map);
    expect(r4.ok).toBe(true);
    if (!r4.ok) throw new Error('switch back to airen failed');
    state = r4.state;
    expect(state.combat?.turn.actorId).toBe('airen');
    expect(state.combat?.index).toBe(0);
    expect(state.combat?.turn.movementLeft).toBeCloseTo(airenMoveLeft, 2);
    expect(state.combat?.turn.actionUsed).toBe(0);
    // Статус с duration: { rounds: 1 } НЕ истёк при возврате на уже начатый ход Эйрена!
    expect(state.entities.airen?.statuses.some((st) => st.statusId === 'shieldSpell')).toBe(true);

    // 5. Эйрен завершает ход → ход автоматически возвращается незавершившей Рие (с её actionUsed === 1!)
    const r5 = applyCommand(state, { t: 'endTurn', actor: 'airen' }, content, map);
    expect(r5.ok).toBe(true);
    if (!r5.ok) throw new Error('airen endTurn failed');
    state = r5.state;
    expect(state.combat?.turn.actorId).toBe('riya');
    expect(state.combat?.index).toBe(1);
    expect(state.combat?.turn.actionUsed).toBe(1);
    expect(state.combat?.groupDone).toEqual(['airen']);

    // На уже завершившего Эйрена переключиться обратно НЕЛЬЗЯ
    const badSwitch = applyCommand(state, { t: 'switchTurnActor', actor: 'airen' }, content, map);
    expect(badSwitch.ok).toBe(false);

    // 6. Рия завершает ход → блок очищается и ход переходит к врагу (bandit)!
    const r6 = applyCommand(state, { t: 'endTurn', actor: 'riya' }, content, map);
    expect(r6.ok).toBe(true);
    if (!r6.ok) throw new Error('riya endTurn failed');
    state = r6.state;
    expect(state.combat?.turn.actorId).toBe('bandit');
    expect(state.combat?.index).toBe(2);
    expect(state.combat?.round).toBe(1);
    expect(state.combat?.groupTurns).toBeUndefined();
    expect(state.combat?.groupDone).toBeUndefined();
  });

  it('завершение в обратном порядке (Рия заканчивает первой, Эйрен вторым) переходит к врагу, а не повторно к Рие', () => {
    const map = pillarMap();
    const content = stealthContent();
    const airen = fighter('airen', 'duel.fighter', v(2, 0, 2));
    const riya = fighter('riya', 'duel.rogue', v(4, 0, 2));
    const bandit = fighter('bandit', 'duel.brute', v(10, 0, 10));
    let state = duelState([airen, riya, bandit], content);

    const s1 = applyCommand(state, { t: 'switchTurnActor', actor: 'riya' }, content, map);
    expect(s1.ok).toBe(true);
    if (!s1.ok) throw new Error();
    state = s1.state;

    const s2 = applyCommand(state, { t: 'endTurn', actor: 'riya' }, content, map);
    expect(s2.ok).toBe(true);
    if (!s2.ok) throw new Error();
    state = s2.state;
    expect(state.combat?.turn.actorId).toBe('airen');

    const s3 = applyCommand(state, { t: 'endTurn', actor: 'airen' }, content, map);
    expect(s3.ok).toBe(true);
    if (!s3.ok) throw new Error();
    state = s3.state;
    expect(state.combat?.turn.actorId).toBe('bandit');
    expect(state.combat?.index).toBe(2);
    expect(state.combat?.round).toBe(1);
  });

  it('падение бойца посреди его хода в общем блоке передаёт ход оставшемуся союзнику в блоке', () => {
    const map = pillarMap();
    const content = stealthContent();
    const airen = fighter('airen', 'duel.fighter', v(2, 0, 2));
    const riya = fighter('riya', 'duel.rogue', v(5, 0, 5), {
      hp: { current: 1, max: 20, temp: 0 },
    });
    const bandit = fighter('bandit', 'duel.brute', v(6, 0, 5), {
      reactions: ['opportunityAttack'],
      reactionPolicy: { opportunityAttack: 'auto' },
    });
    let state = duelState([airen, riya, bandit], content);
    arm(state, 'bandit', 'mainHand', 'longsword');
    // Гарантируем попадание атаки по возможности бандита
    reseed(
      state,
      seedWhere([20], (r) => (r[0] ?? 0) >= 18),
    );

    const s1 = applyCommand(state, { t: 'switchTurnActor', actor: 'riya' }, content, map);
    expect(s1.ok).toBe(true);
    if (!s1.ok) throw new Error();
    state = s1.state;

    // Рия отходит от бандита, получает ОА и падает (downed) → ход автоматически возвращается Эйрену!
    const s2 = applyCommand(state, { t: 'moveTo', actor: 'riya', dest: v(2, 0, 5) }, content, map);
    expect(s2.ok).toBe(true);
    if (!s2.ok) throw new Error();
    state = s2.state;
    expect(state.entities.riya?.life.state).toBe('downed');
    expect(state.combat?.turn.actorId).toBe('airen');
    // Реакция бандита (потраченная против Рии) остаётся потраченной при возврате на Эйрена!
    expect(state.combat?.turn.reactionUsed.bandit).toBe(true);
  });
});

describe('Анимация прыжка (move kind: jump)', () => {
  it('действие jump эмитит событие moved с kind: "jump" (а не "teleport") и ставит turn.moved = true', () => {
    const map = pillarMap();
    const content = stealthContent();
    const airen = fighter('airen', 'duel.fighter', v(2, 0, 2), { actions: ['jump'] });
    const bandit = fighter('bandit', 'duel.brute', v(15, 0, 15));
    const state = duelState([airen, bandit], content);

    const res = applyCommand(
      state,
      { t: 'useAction', actor: 'airen', action: 'jump', targets: { point: v(5, 0, 2) } },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      const moved = eventsOf(res.events, 'moved');
      expect(moved).toHaveLength(1);
      expect(moved[0]?.kind).toBe('jump');
      expect(moved[0]?.kind).not.toBe('teleport');
      expect(res.state.combat?.turn.moved).toBe(true);
      expect(res.state.entities.airen?.pos).toEqual(v(5, 0, 2));
    }
  });
});
