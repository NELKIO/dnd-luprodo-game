/**
 * Тесты тактического ИИ (`chooseAiCommand`, `chooseAiReaction`, `inferProfile`):
 * - удержание возвышенности стрелком;
 * - фокус ближника по раненому хрупкому магу;
 * - избегание дружественного огня AoE и захват нескольких врагов;
 * - лечение/зелье при критически низком HP;
 * - отсутствие пустых ходов;
 * - работа на произвольных кастомных ID существ (0 зашитых имён!).
 */
import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { Creature, EntityId, GameState } from '@luprodo/rules';
import { applyCommand, compileMap, createInitialState, relationOf } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { chooseAiCommand, chooseAiReaction } from '../src/ai/brain';
import { scoreCandidates } from '../src/ai/score';
import { inferProfile } from '../src/ai/tactics';
import { areaTargets } from '../src/rulesAdapter';

function must<T>(x: T | undefined | null, msg = 'expected defined'): T {
  if (x === undefined || x === null) throw new Error(msg);
  return x;
}

const content = loadBundle(STAGE0_PACKS);
const scenario = must(content.scenarios['stage0-trial']);
const map = compileMap(must(content.maps[scenario.mapId]));

/** Базовое боевое состояние с закрытым вводным диалогом и чистым составом. */
function makeCombatState(seed: string, actors: Creature[], activeId: EntityId): GameState {
  const base = createInitialState({ seed, scenario, content, map });
  const entities: Record<EntityId, Creature> = {};
  const partyMembers: EntityId[] = [];
  for (const a of actors) {
    entities[a.id] = structuredClone(a);
    if (a.faction === 'party') partyMembers.push(a.id);
  }
  const leader = partyMembers[0] ?? must(actors[0]).id;
  const order = actors.map((a, i) => ({ entityId: a.id, initiative: 20 - i, tiebreak: 0 }));
  const index = Math.max(
    0,
    order.findIndex((o) => o.entityId === activeId),
  );
  return {
    ...base,
    mode: 'combat',
    dialogue: undefined,
    pendingReaction: undefined,
    entities,
    party: { members: partyMembers, leader, groups: [partyMembers] },
    combat: {
      round: 1,
      order,
      index,
      turn: {
        actorId: activeId,
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: {},
        attacksLeft: 0,
        spellSlotSpentThisTurn: false,
      },
    },
  };
}

/** Клонирует шаблонное существо из начального состояния и переименовывает в произвольный кастомный ID. */
function cloneAs(
  templateSpawnId: string,
  newId: EntityId,
  patch: Partial<Creature> & { pos: Creature['pos']; faction: Creature['faction']; controller: Creature['controller'] },
): { creature: Creature; items: GameState['items'] } {
  const base = createInitialState({ seed: 'tpl', scenario, content, map });
  const src = structuredClone(must(base.entities[templateSpawnId]));
  src.id = newId;
  src.name = { text: newId };
  Object.assign(src, patch);
  return { creature: src, items: base.items };
}

describe('tactical AI (data-driven, zero hardcoded IDs)', () => {
  it('стрелок на возвышенности (+3 м) остаётся наверху и стреляет по целям внизу', () => {
    const a = cloneAs('lissa', 'custom_archer_high', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 3, z: 28.75 },
    });
    const t1 = cloneAs('kairen', 'custom_target_tank', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });
    const t2 = cloneAs('pim', 'custom_target_mage', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 14.25, y: 0, z: 14.25 },
    });

    const st = makeCombatState('ai-high', [a.creature, t1.creature, t2.creature], 'custom_archer_high');
    Object.assign(st.items, a.items, t1.items, t2.items);

    expect(inferProfile(st, must(st.entities.custom_archer_high), content)).toBe('ranged');
    const cmd = chooseAiCommand(st, 'custom_archer_high', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(['multiattackRanged', 'rangedAttack']).toContain(cmd.action);
    }
    const res = applyCommand(st, cmd, content, map);
    expect(res.ok).toBe(true);
    if (res.ok) {
      // Осталась на возвышенности y === 3.
      expect(must(res.state.entities.custom_archer_high).pos.y).toBe(3);
    }
  });

  it('ближник фокусирует раненого хрупкого мага вместо здорового бронированного воина', () => {
    const foe = cloneAs('bandit1', 'raider_alpha', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });
    const tank = cloneAs('kairen', 'paladin_wall', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 15.25, y: 0, z: 14.25 },
    });
    const mage = cloneAs('pim', 'fragile_scholar', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 17.25, y: 0, z: 14.25 },
    });
    mage.creature.hp.current = 5;

    const st = makeCombatState('ai-focus', [foe.creature, tank.creature, mage.creature], 'raider_alpha');
    Object.assign(st.items, foe.items, tank.items, mage.items);

    const cmd = chooseAiCommand(st, 'raider_alpha', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.targets.entities).toEqual(['fragile_scholar']);
    }
  });

  it('AoE-кастер накрывает >= 2 врагов и избегает дружественного огня', () => {
    const caster = cloneAs('pim', 'arcane_unit', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 13.25 },
    });
    const ally = cloneAs('kairen', 'ally_guard', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 14.75, y: 0, z: 14.75 },
    });
    const e1 = cloneAs('bandit1', 'foe_east_1', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 17.75, y: 0, z: 15.25 },
    });
    const e2 = cloneAs('bandit2', 'foe_east_2', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 18.75, y: 0, z: 14.25 },
    });

    const st = makeCombatState('ai-aoe', [caster.creature, ally.creature, e1.creature, e2.creature], 'arcane_unit');
    Object.assign(st.items, caster.items, ally.items, e1.items, e2.items);

    const unit = must(st.entities.arcane_unit);
    expect(inferProfile(st, unit, content)).toBe('caster');
    const cmd = chooseAiCommand(st, 'arcane_unit', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.action).toBe('burningHands');
      const def = must(content.actions.burningHands);
      if (def.targeting.type === 'area') {
        const area = must(areaTargets(st, unit, def.targeting, cmd.targets, { content, map }));
        const enemiesHit = area.targets.filter((id) => relationOf(unit, must(st.entities[id])) === 'enemy');
        const alliesHit = area.targets.filter((id) => relationOf(unit, must(st.entities[id])) === 'ally');
        expect(enemiesHit.length).toBeGreaterThanOrEqual(2);
        expect(alliesHit.length).toBe(0);
      }
    }
  });

  it('критически раненое существо (<= 45% HP) лечится (Second Wind / зелье / Healing Word)', () => {
    const warrior = cloneAs('kairen', 'wounded_knight', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 13.25 },
    });
    warrior.creature.hp.current = 6; // ~21% HP
    const foe = cloneAs('bandit1', 'foe_dummy', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.75 },
    });

    const st = makeCombatState('ai-heal', [warrior.creature, foe.creature], 'wounded_knight');
    Object.assign(st.items, warrior.items, foe.items);

    const cmd = chooseAiCommand(st, 'wounded_knight', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(['secondWind', 'drinkPotion']).toContain(cmd.action);
    }
    expect(applyCommand(st, cmd, content, map).ok).toBe(true);
  });

  it('не тратит ход впустую, когда враги далеко — делает Dash или сближается', () => {
    const beast = cloneAs('wolf', 'hound_far', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 24.25 },
    });
    const hero = cloneAs('kairen', 'hero_far', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 16.25, y: 0, z: 6.25 },
    });

    const st = makeCombatState('ai-dash', [beast.creature, hero.creature], 'hound_far');
    Object.assign(st.items, beast.items, hero.items);

    expect(inferProfile(st, must(st.entities.hound_far), content)).toBe('beast');
    const cmd1 = chooseAiCommand(st, 'hound_far', content, map);
    expect(cmd1.t).not.toBe('endTurn');
    const r1 = applyCommand(st, cmd1, content, map);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      const cmd2 = chooseAiCommand(r1.state, 'hound_far', content, map);
      if (cmd1.t === 'useAction') {
        // После Dash обязательно идёт вперёд к врагу!
        expect(cmd2.t).toBe('moveTo');
      }
      const r2 = applyCommand(r1.state, cmd2, content, map);
      expect(r2.ok).toBe(true);
    }
  });

  it('chooseAiReaction: Shield принимает только когда реально превращает попадание в промах', () => {
    const mage = cloneAs('pim', 'ai_wizard_react', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });
    const foe = cloneAs('bandit1', 'party_attacker', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 16.25, y: 0, z: 15.75 },
    });
    const st = makeCombatState('ai-react', [mage.creature, foe.creature], 'party_attacker');
    Object.assign(st.items, mage.items, foe.items);

    const roll = {
      id: 'r1',
      kind: 'attack' as const,
      who: 'party_attacker',
      against: 'ai_wizard_react',
      d20: [10],
      kept: 10,
      mode: 'normal' as const,
      mods: [{ label: 'rules.roll.pb', value: 4 }],
      total: 14,
      target: { kind: 'AC' as const, value: 11 },
      outcome: 'success' as 'success' | 'critSuccess',
    };

    // Попадание 14 при КД 11 → Shield (+5 = 16) спасает!
    st.pendingReaction = {
      id: 'p_save',
      who: 'ai_wizard_react',
      reaction: 'shield',
      window: 'afterRoll',
      options: ['1'],
      trigger: { actor: 'party_attacker', target: 'ai_wizard_react', roll },
    };
    const saveCmd = chooseAiReaction(st, content, map);
    expect(saveCmd).toEqual({ t: 'reaction', promptId: 'p_save', accept: true, option: '1' });

    // Попадание 19 при КД 11 → Shield (+5 = 16) НЕ спасёт, отказываемся!
    roll.total = 19;
    const hopelessCmd = chooseAiReaction(st, content, map);
    expect(hopelessCmd).toEqual({ t: 'reaction', promptId: 'p_save', accept: false });

    // Натуральная 20 → крит всегда попадает, отказываемся!
    roll.kept = 20;
    roll.outcome = 'critSuccess';
    roll.total = 14;
    const critCmd = chooseAiReaction(st, content, map);
    expect(critCmd).toEqual({ t: 'reaction', promptId: 'p_save', accept: false });

    // Реакция персонажа игрока (controller !== 'ai') возвращает null без anyController.
    must(st.entities.ai_wizard_react).controller = 'p1';
    expect(chooseAiReaction(st, content, map)).toBeNull();
  });

  it('W2-03: детерминированный tie-breaker при равных приоритетах целей и независимость от порядка сущностей', () => {
    const a1 = cloneAs('bandit1', 'z_foe', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 18.25, y: 0, z: 14.25 },
    });
    const a2 = cloneAs('bandit1', 'a_foe', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 14.25, y: 0, z: 14.25 },
    });
    const hero = cloneAs('kairen', 'center_hero', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });

    const st1 = makeCombatState('ai-det', [hero.creature, a1.creature, a2.creature], 'center_hero');
    Object.assign(st1.items, hero.items, a1.items, a2.items);
    const st2 = makeCombatState('ai-det', [hero.creature, a2.creature, a1.creature], 'center_hero');
    Object.assign(st2.items, hero.items, a1.items, a2.items);

    expect(chooseAiCommand(st1, 'center_hero', content, map)).toEqual(
      chooseAiCommand(st2, 'center_hero', content, map),
    );
    expect(scoreCandidates(st1, 'center_hero', content, map)).toEqual(
      scoreCandidates(st2, 'center_hero', content, map),
    );
  });

  it('W2-04: не заходит в радиус взрыва бочки ради выстрела по ней и штрафует AoE, взрывающий бочку на союзнике', () => {
    const barrel = must(map.def.props.find((p) => p.kind === 'barrel_oil'));

    // 1. Ближник начинает ВНЕ радиуса взрыва бочки, но подходя к врагу у бочки попадает в её радиус —
    //    `burstProps` обязан пересчитаться для `dest`, чтобы ИИ не бил бочку рядом с собой.
    const melee = cloneAs('kairen', 'barrel_melee', {
      faction: 'party',
      controller: 'ai',
      pos: { x: barrel.pos.x, y: barrel.pos.y, z: barrel.pos.z - 5.0 },
    });
    const foeByBarrel = cloneAs('bandit1', 'foe_by_barrel', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: barrel.pos.x + 1.2, y: barrel.pos.y, z: barrel.pos.z },
    });
    const stMove = makeCombatState('ai-barrel-move', [melee.creature, foeByBarrel.creature], 'barrel_melee');
    Object.assign(stMove.items, melee.items, foeByBarrel.items);
    const moveCandidates = scoreCandidates(stMove, 'barrel_melee', content, map);
    const moveToAttack = must(moveCandidates.find((c) => c.cmd.t === 'moveTo'));
    if (moveToAttack.cmd.t === 'moveTo') {
      const afterMove = applyCommand(stMove, moveToAttack.cmd, content, map);
      expect(afterMove.ok).toBe(true);
      if (afterMove.ok) {
        const fromDest = scoreCandidates(afterMove.state, 'barrel_melee', content, map);
        expect(fromDest.some((c) => c.tag.startsWith('barrel:') && c.tag.endsWith(`:${barrel.id}`))).toBe(false);
        // Оценка moveTo не должна включать бонус бочки (26) — только атаку по врагу (или быть <= 25).
        // Проверяем, что при уничтоженной бочке оценка шага не падает из-за «потерянного» взрыва.
        const stNoBarrelMove = structuredClone(stMove);
        stNoBarrelMove.props[barrel.id] = { ...stNoBarrelMove.props[barrel.id], destroyed: true };
        const moveNoBarrel = must(
          scoreCandidates(stNoBarrelMove, 'barrel_melee', content, map).find((c) => c.cmd.t === 'moveTo'),
        );
        expect(moveToAttack.score).toBeCloseTo(moveNoBarrel.score, 5);
      }
    }

    // 2. AoE, задевающее бочку, чей вторичный взрыв накрывает союзника (и кастера), не получает +12 и штрафуется.
    const caster = cloneAs('pim', 'aoe_barrel_caster', {
      faction: 'party',
      controller: 'ai',
      pos: { x: barrel.pos.x, y: barrel.pos.y, z: barrel.pos.z - 2.0 },
    });
    const allyInBlast = cloneAs('kairen', 'ally_near_barrel', {
      faction: 'party',
      controller: 'p1',
      pos: { x: barrel.pos.x + 2.0, y: barrel.pos.y, z: barrel.pos.z },
    });
    const foeBehind = cloneAs('bandit1', 'foe_barrel_a', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: barrel.pos.x, y: barrel.pos.y, z: barrel.pos.z + 1.0 },
    });
    const stAoe = makeCombatState(
      'ai-barrel-aoe',
      [caster.creature, allyInBlast.creature, foeBehind.creature],
      'aoe_barrel_caster',
    );
    Object.assign(stAoe.items, caster.items, allyInBlast.items, foeBehind.items);
    const withBarrel = scoreCandidates(stAoe, 'aoe_barrel_caster', content, map);
    const bhWithBarrel = withBarrel.find((c) => c.tag === 'aoe:burningHands');

    const stNoBarrel = structuredClone(stAoe);
    stNoBarrel.props[barrel.id] = { ...stNoBarrel.props[barrel.id], destroyed: true };
    const withoutBarrel = scoreCandidates(stNoBarrel, 'aoe_barrel_caster', content, map);
    const bhWithoutBarrel = withoutBarrel.find((c) => c.tag === 'aoe:burningHands');

    expect(bhWithoutBarrel).toBeDefined();
    expect(bhWithBarrel).toBeUndefined();
  });

  it('W2-18: обездвиженное существо (speed === 0) предпочитает dodge/escape вместо 0 м Dash', () => {
    const hero = cloneAs('kairen', 'immobile_hero', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 6.25 },
    });
    hero.creature.statuses.push({
      id: 'st_rest',
      statusId: 'restrained',
      sourceId: 'foe_far',
      appliedSeq: 1,
      duration: { until: 'endOfTurn', whose: 'immobile_hero', which: 'next' },
    });
    const foe = cloneAs('bandit1', 'foe_far', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 28.25 },
    });
    const st = makeCombatState('ai-immobile', [hero.creature, foe.creature], 'immobile_hero');
    Object.assign(st.items, hero.items, foe.items);
    must(st.combat).turn.movementLeft = 0;

    const ranked = scoreCandidates(st, 'immobile_hero', content, map);
    expect(ranked.some((c) => c.tag.startsWith('dash:'))).toBe(false);
    expect(ranked.some((c) => c.tag.startsWith('dashFallback:'))).toBe(false);
    expect(ranked[0]?.tag).toBe('dodge');
  });

  it('W2-19: chooseAiReaction проверяет цель/автоисход/врага для Shield и сторону выгоды для changesOutcome', () => {
    const mage = cloneAs('pim', 'react_mage', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });
    const ally = cloneAs('bandit1', 'react_ally', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 15.25, y: 0, z: 14.25 },
    });
    const enemy = cloneAs('kairen', 'react_enemy', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 17.25, y: 0, z: 14.25 },
    });
    const st = makeCombatState('ai-w2-19', [mage.creature, ally.creature, enemy.creature], 'react_enemy');
    Object.assign(st.items, mage.items, ally.items, enemy.items);

    const baseRoll = {
      id: 'r1',
      kind: 'attack' as const,
      who: 'react_enemy',
      against: 'react_mage',
      d20: [10],
      kept: 10,
      mode: 'normal' as const,
      mods: [],
      total: 14,
      target: { kind: 'AC' as const, value: 11 },
      outcome: 'success' as 'success' | 'failure',
    };

    // Shield: чужая цель (against !== reactor.id) → decline.
    st.pendingReaction = {
      id: 'p_other',
      who: 'react_mage',
      reaction: 'shield',
      window: 'afterRoll',
      options: ['1'],
      trigger: { actor: 'react_enemy', target: 'react_ally', roll: { ...baseRoll, against: 'react_ally' } },
    };
    expect(chooseAiReaction(st, content, map)?.t === 'reaction' && chooseAiReaction(st, content, map)).toMatchObject({
      accept: false,
    });

    // Shield: auto === 'success' → decline.
    st.pendingReaction = {
      id: 'p_auto',
      who: 'react_mage',
      reaction: 'shield',
      window: 'afterRoll',
      options: ['1'],
      trigger: { actor: 'react_enemy', target: 'react_mage', roll: { ...baseRoll, auto: 'success' } },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });

    // Shield: атакует союзник → decline.
    st.pendingReaction = {
      id: 'p_friendly',
      who: 'react_mage',
      reaction: 'shield',
      window: 'afterRoll',
      options: ['1'],
      trigger: { actor: 'react_ally', target: 'react_mage', roll: { ...baseRoll, who: 'react_ally' } },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });

    // changesOutcome (parry: adjustRoll -2): против попадания врага → accept; против союзника или промаха → decline.
    st.pendingReaction = {
      id: 'p_parry_ok',
      who: 'react_ally',
      reaction: 'parry',
      window: 'afterRoll',
      trigger: { actor: 'react_enemy', target: 'react_ally', roll: { ...baseRoll, against: 'react_ally' } },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: true });

    st.pendingReaction = {
      id: 'p_parry_ally',
      who: 'react_ally',
      reaction: 'parry',
      window: 'afterRoll',
      trigger: {
        actor: 'react_mage',
        target: 'react_ally',
        roll: { ...baseRoll, who: 'react_mage', against: 'react_ally' },
      },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });

    st.pendingReaction = {
      id: 'p_parry_miss',
      who: 'react_ally',
      reaction: 'parry',
      window: 'afterRoll',
      trigger: {
        actor: 'react_enemy',
        target: 'react_ally',
        roll: { ...baseRoll, against: 'react_ally', outcome: 'failure' },
      },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });

    // changesOutcome (precisionAttack: adjustRoll +die): промах себя по врагу → accept; попадание или бросок врага → decline.
    st.pendingReaction = {
      id: 'p_prec_ok',
      who: 'react_ally',
      reaction: 'precisionAttack',
      window: 'afterRoll',
      trigger: {
        actor: 'react_ally',
        target: 'react_enemy',
        roll: { ...baseRoll, who: 'react_ally', against: 'react_enemy', outcome: 'failure' },
      },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: true });

    st.pendingReaction = {
      id: 'p_prec_hit',
      who: 'react_ally',
      reaction: 'precisionAttack',
      window: 'afterRoll',
      trigger: {
        actor: 'react_ally',
        target: 'react_enemy',
        roll: { ...baseRoll, who: 'react_ally', against: 'react_enemy', outcome: 'success' },
      },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });

    st.pendingReaction = {
      id: 'p_prec_enemy',
      who: 'react_ally',
      reaction: 'precisionAttack',
      window: 'afterRoll',
      trigger: {
        actor: 'react_enemy',
        target: 'react_ally',
        roll: { ...baseRoll, who: 'react_enemy', against: 'react_ally', outcome: 'failure' },
      },
    };
    expect(chooseAiReaction(st, content, map)).toMatchObject({ accept: false });
  });
});
