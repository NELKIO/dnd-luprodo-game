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
import {
  applyCommand,
  compileMap,
  createInitialState,
  flatDistance,
  footprintRadius,
  relationOf,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { chooseAiCommand, chooseAiReaction, evaluateAiReaction } from '../src/ai/brain';
import { scoreCandidates } from '../src/ai/score';
import { classifyAction, hasControlEffect, inferProfile } from '../src/ai/tactics';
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
    expect(ranked[0]?.tag).toBe('escapeRestraint:escapeRestraint');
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

  it('evaluateAiReaction: cuttingWords (-mul), counterspell (skip cantrips), hellishRebuke (no slot on 1 dmg), shield (magicMissile), deflect/uncannyDodge', () => {
    const reactor = cloneAs('pim', 'eval_reactor', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 14.25 },
    });
    const ally = cloneAs('kairen', 'eval_ally', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 15.25, y: 0, z: 14.25 },
    });
    const foe = cloneAs('bandit1', 'eval_foe', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 17.25, y: 0, z: 14.25 },
    });
    reactor.creature.hp = { current: 30, max: 30, temp: 0 };
    foe.creature.hp = { current: 30, max: 30, temp: 0 };
    reactor.creature.resources.spellSlot = { current: 3, max: 3, byLevel: [2, 0, 1], byLevelMax: [2, 0, 1] };
    reactor.creature.resources.bardicInspiration = { current: 3, max: 3 };
    reactor.creature.resources.hellishRebuke = { current: 0, max: 1 };
    const st = makeCombatState('ai-eval-react', [reactor.creature, ally.creature, foe.creature], 'eval_foe');
    Object.assign(st.items, reactor.items, ally.items, foe.items);

    const hitRoll = {
      id: 'rcw',
      kind: 'attack' as const,
      who: 'eval_foe',
      against: 'eval_ally',
      d20: [12],
      kept: 12,
      mode: 'normal' as const,
      mods: [],
      total: 16,
      target: { kind: 'AC' as const, value: 15 },
      outcome: 'success' as 'success' | 'failure' | 'critSuccess',
    };

    // cuttingWords: отрицательное mul-выражение → принимает на попадании врага по союзнику, отклоняет на промахе/крите/атаке союзника.
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cw_hit',
          who: 'eval_reactor',
          reaction: 'cuttingWords',
          window: 'afterRoll',
          trigger: { actor: 'eval_foe', target: 'eval_ally', roll: hitRoll },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cw_miss',
          who: 'eval_reactor',
          reaction: 'cuttingWords',
          window: 'afterRoll',
          trigger: { actor: 'eval_foe', target: 'eval_ally', roll: { ...hitRoll, outcome: 'failure' } },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cw_ally',
          who: 'eval_reactor',
          reaction: 'cuttingWords',
          window: 'afterRoll',
          trigger: {
            actor: 'eval_ally',
            target: 'eval_foe',
            roll: { ...hitRoll, who: 'eval_ally', against: 'eval_foe' },
          },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });

    // counterspell: пропускает заговор (fireBolt) и не-боевой 1 круг (goodberry), контрит fireball и healingWord.
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cs_cantrip',
          who: 'eval_reactor',
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3'],
          trigger: { actor: 'eval_foe', action: 'fireBolt' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cs_goodberry',
          who: 'eval_reactor',
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3'],
          trigger: { actor: 'eval_foe', action: 'goodberry' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cs_fireball',
          who: 'eval_reactor',
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3'],
          trigger: { actor: 'eval_foe', action: 'fireball' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true, option: '3' });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_cs_heal',
          who: 'eval_reactor',
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3'],
          trigger: { actor: 'eval_foe', action: 'healingWord' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true, option: '3' });

    // hellishRebuke: без бесплатного заряда НЕ тратит ячейку на 1 урона (даже при низком HP!), но тратит на серьёзный урон.
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_hr_tiny_slot',
          who: 'eval_reactor',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          options: ['1'],
          trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 1 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    must(st.entities.eval_reactor).hp.current = 8;
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_hr_tiny_lowhp_slot',
          who: 'eval_reactor',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          options: ['1'],
          trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 1 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    must(st.entities.eval_reactor).hp.current = 30;
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_hr_big_slot',
          who: 'eval_reactor',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          options: ['1'],
          trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 12 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true, option: '1' });
    // С бесплатным зарядом тоже экономит на 1 уроне при полном HP, но бьёт на 8 урона.
    must(st.entities.eval_reactor).resources.hellishRebuke = { current: 1, max: 1 };
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_hr_tiny_free',
          who: 'eval_reactor',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 1 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_hr_big_free',
          who: 'eval_reactor',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 8 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true });

    // shield против magicMissile (roll === undefined) → accept!
    expect(
      evaluateAiReaction(
        st,
        {
          id: 'p_shield_mm',
          who: 'eval_reactor',
          reaction: 'shield',
          window: 'afterRoll',
          options: ['1'],
          trigger: { actor: 'eval_foe', target: 'eval_reactor', action: 'magicMissile' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: true, option: '1' });

    // deflectAttacks и uncannyDodge не тратят реакцию на <= 2 урона при HP > 50%.
    for (const rid of ['deflectAttacks', 'uncannyDodge'] as const) {
      must(st.entities.eval_reactor).hp.current = 30;
      expect(
        evaluateAiReaction(
          st,
          {
            id: `p_${rid}_tiny`,
            who: 'eval_reactor',
            reaction: rid,
            window: 'beforeDamage',
            trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 2 },
          },
          content,
          map,
        ),
      ).toEqual({ accept: false });
      expect(
        evaluateAiReaction(
          st,
          {
            id: `p_${rid}_big`,
            who: 'eval_reactor',
            reaction: rid,
            window: 'beforeDamage',
            trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 6 },
          },
          content,
          map,
        ),
      ).toEqual({ accept: true });
      must(st.entities.eval_reactor).hp.current = 12;
      expect(
        evaluateAiReaction(
          st,
          {
            id: `p_${rid}_lowhp`,
            who: 'eval_reactor',
            reaction: rid,
            window: 'beforeDamage',
            trigger: { actor: 'eval_foe', target: 'eval_reactor', damage: 2 },
          },
          content,
          map,
        ),
      ).toEqual({ accept: true });
    }
  });

  it('сохраняет концентрацию (haste, hex на живой цели), не перекастовывает статусы и соблюдает приоритет баффов', () => {
    const caster = cloneAs('pim', 'conc_caster', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 12.25 },
    });
    const fighter = cloneAs('kairen', 'conc_fighter', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 15.25, y: 0, z: 12.25 },
    });
    const e1 = cloneAs('bandit1', 'conc_foe_1', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 20.25 },
    });
    const e2 = cloneAs('bandit2', 'conc_foe_2', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 17.75, y: 0, z: 20.25 },
    });
    caster.creature.actions = [
      ...new Set([
        ...caster.creature.actions,
        'haste',
        'bless',
        'shieldOfFaith',
        'guidance',
        'resistance',
        'hypnoticPattern',
        'faerieFire',
        'holdPerson',
        'spiritGuardians',
        'fogCloud',
        'hex',
      ]),
    ];
    caster.creature.resources.spellSlot = { current: 9, max: 9, byLevel: [4, 3, 2], byLevelMax: [4, 3, 2] };

    // 1. При удержании haste ни одно концентрационное заклинание не появляется среди кандидатов.
    const stHaste = makeCombatState(
      'ai-haste',
      [caster.creature, fighter.creature, e1.creature, e2.creature],
      'conc_caster',
    );
    Object.assign(stHaste.items, caster.items, fighter.items, e1.items, e2.items);
    must(stHaste.entities.conc_caster).concentration = { actionId: 'haste', statusIds: ['haste'] };
    const rankedHaste = scoreCandidates(stHaste, 'conc_caster', content, map);
    for (const c of rankedHaste) {
      if (c.cmd.t !== 'useAction') continue;
      expect(content.actions[c.cmd.action]?.spell?.concentration).toBeFalsy();
    }

    // 2. fogCloud не классифицируется как наступательное AoE и не кастуется как атака.
    expect(classifyAction(stHaste, must(stHaste.entities.conc_caster), must(content.actions.fogCloud), content)).toBe(
      'other',
    );
    expect(rankedHaste.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'fogCloud')).toBe(false);

    // 3. Приоритет баффов: haste > bless > shieldOfFaith > guidance / resistance.
    const stBuffs = makeCombatState(
      'ai-buffs',
      [caster.creature, fighter.creature, e1.creature, e2.creature],
      'conc_caster',
    );
    Object.assign(stBuffs.items, caster.items, fighter.items, e1.items, e2.items);
    const rankedBuffs = scoreCandidates(stBuffs, 'conc_caster', content, map);
    const scoreOf = (id: string) => rankedBuffs.find((c) => c.tag === `buff:${id}`)?.score ?? -Infinity;
    expect(scoreOf('haste')).toBeGreaterThan(scoreOf('bless'));
    expect(scoreOf('bless')).toBeGreaterThan(scoreOf('shieldOfFaith'));
    expect(scoreOf('shieldOfFaith')).toBeGreaterThan(scoreOf('guidance'));
    expect(scoreOf('shieldOfFaith')).toBeGreaterThan(scoreOf('resistance'));

    // 4. Не перекастовывает spiritGuardians на себе и faerieFire/holdPerson на уже поражённых врагах.
    const stDup = makeCombatState(
      'ai-dup',
      [caster.creature, fighter.creature, e1.creature, e2.creature],
      'conc_caster',
    );
    Object.assign(stDup.items, caster.items, fighter.items, e1.items, e2.items);
    must(stDup.entities.conc_caster).statuses.push({
      id: 'st_sg',
      statusId: 'spiritGuardians',
      sourceId: 'conc_caster',
      appliedSeq: 1,
      duration: 'concentration',
    });
    for (const eid of ['conc_foe_1', 'conc_foe_2']) {
      must(stDup.entities[eid]).statuses.push(
        { id: `ff_${eid}`, statusId: 'faerieFire', sourceId: 'conc_caster', appliedSeq: 1, duration: 'concentration' },
        { id: `hp_${eid}`, statusId: 'holdPerson', sourceId: 'conc_caster', appliedSeq: 1, duration: 'concentration' },
      );
    }
    const rankedDup = scoreCandidates(stDup, 'conc_caster', content, map);
    expect(rankedDup.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'spiritGuardians')).toBe(false);
    expect(rankedDup.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'faerieFire')).toBe(false);
    expect(rankedDup.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'holdPerson')).toBe(false);

    // 5. hex на живой цели защищён, но если носитель hex мёртв — можно перекастовать на живого врага.
    const stHexLive = makeCombatState(
      'ai-hex-live',
      [caster.creature, fighter.creature, e1.creature, e2.creature],
      'conc_caster',
    );
    Object.assign(stHexLive.items, caster.items, fighter.items, e1.items, e2.items);
    must(stHexLive.entities.conc_caster).concentration = { actionId: 'hex', statusIds: ['hex'] };
    must(stHexLive.entities.conc_foe_1).statuses.push({
      id: 'hx1',
      statusId: 'hex',
      sourceId: 'conc_caster',
      concentrationOf: 'conc_caster',
      appliedSeq: 1,
      duration: 'concentration',
    });
    expect(
      scoreCandidates(stHexLive, 'conc_caster', content, map).some(
        (c) => c.cmd.t === 'useAction' && c.cmd.action === 'hex',
      ),
    ).toBe(false);
    must(stHexLive.entities.conc_foe_1).life.state = 'dead';
    expect(
      scoreCandidates(stHexLive, 'conc_caster', content, map).some(
        (c) => c.cmd.t === 'useAction' && c.cmd.action === 'hex' && c.cmd.targets.entities?.[0] === 'conc_foe_2',
      ),
    ).toBe(true);

    // 6. Рекурсия allOutcomes: stunningStrike и tripAttack получают hasControlEffect === true.
    expect(hasControlEffect(must(content.actions.stunningStrike))).toBe(true);
    expect(hasControlEffect(must(content.actions.tripAttack))).toBe(true);
  });

  it('AoE жёстко запрещает попадание по self, downed союзнику, neutral NPC и штрафует живого союзника >= 220', () => {
    const caster = cloneAs('pim', 'ff_caster', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 12.25 },
    });
    caster.creature.actions = ['fireball', 'fireBolt'];
    caster.creature.resources.spellSlot = { current: 2, max: 2, byLevel: [0, 0, 2], byLevelMax: [0, 0, 2] };
    const e1 = cloneAs('bandit1', 'ff_e1', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 16.25 },
    });
    const e2 = cloneAs('bandit2', 'ff_e2', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 18.25, y: 0, z: 16.25 },
    });

    // 1. Враги рядом с кастером — fireball заденет self → запрещён!
    const stSelf = makeCombatState('ai-ff-self', [caster.creature, e1.creature, e2.creature], 'ff_caster');
    Object.assign(stSelf.items, caster.items, e1.items, e2.items);
    const rankedSelf = scoreCandidates(stSelf, 'ff_caster', content, map);
    expect(rankedSelf.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'fireball')).toBe(false);

    // 2. Дальше от кастера, но рядом neutral NPC → запрещён!
    caster.creature.pos = { x: 16.25, y: 0, z: 2.25 };
    const neutral = cloneAs('horven', 'ff_neutral', {
      faction: 'neutral',
      controller: 'ai',
      pos: { x: 17.25, y: 0, z: 16.25 },
    });
    const stNeutral = makeCombatState(
      'ai-ff-neutral',
      [caster.creature, neutral.creature, e1.creature, e2.creature],
      'ff_caster',
    );
    Object.assign(stNeutral.items, caster.items, neutral.items, e1.items, e2.items);
    const rankedNeutral = scoreCandidates(stNeutral, 'ff_caster', content, map);
    expect(rankedNeutral.some((c) => c.tag === 'aoe:fireball')).toBe(false);

    // 3. Рядом downed союзник → запрещён!
    const downedAlly = cloneAs('kairen', 'ff_downed', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 17.25, y: 0, z: 16.25 },
    });
    downedAlly.creature.life.state = 'downed';
    downedAlly.creature.hp.current = 0;
    const stDowned = makeCombatState(
      'ai-ff-downed',
      [caster.creature, downedAlly.creature, e1.creature, e2.creature],
      'ff_caster',
    );
    Object.assign(stDowned.items, caster.items, downedAlly.items, e1.items, e2.items);
    expect(scoreCandidates(stDowned, 'ff_caster', content, map).some((c) => c.tag === 'aoe:fireball')).toBe(false);

    // 4. Живой союзник между 2 врагами (в радиусе 6 м даже со сдвигом) → fireball отклонён (штраф >= 220)!
    const liveAlly = cloneAs('kairen', 'ff_ally', {
      faction: 'party',
      controller: 'p1',
      pos: { x: 17.25, y: 0, z: 16.25 },
    });
    const eClose1 = cloneAs('bandit1', 'ff_ec1', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 16.25 },
    });
    const eClose2 = cloneAs('bandit2', 'ff_ec2', {
      faction: 'hostile',
      controller: 'ai',
      pos: { x: 18.25, y: 0, z: 16.25 },
    });
    // Разносим на 10м? Нет, чтобы любой fireball по >=2 врагам обязательно задевал союзника, ставим его точно в середину.
    const stAlly = makeCombatState(
      'ai-ff-ally',
      [caster.creature, liveAlly.creature, eClose1.creature, eClose2.creature],
      'ff_caster',
    );
    Object.assign(stAlly.items, caster.items, liveAlly.items, eClose1.items, eClose2.items);
    const rankedAlly = scoreCandidates(stAlly, 'ff_caster', content, map);
    const fbAlly = rankedAlly.find((c) => c.tag === 'aoe:fireball');
    // Если сдвинутый край задевает только 1 врага без союзника — это безопасно; но союзника fireball задевать НЕ смеет!
    if (fbAlly && fbAlly.cmd.t === 'useAction') {
      const def = must(content.actions.fireball);
      if (def.targeting.type === 'area') {
        const area = must(
          areaTargets(stAlly, must(stAlly.entities.ff_caster), def.targeting, fbAlly.cmd.targets, { content, map }),
        );
        expect(area.targets).not.toContain('ff_ally');
      }
    }
  });
});

describe('Wave 2B L11-12 AI (6th-circle magic, globe safety, conjureElemental free spot, audit P1/P2)', () => {
  function sixthSlots(count = 1) {
    return {
      current: 6 + count,
      max: 6 + count,
      byLevel: [2, 2, 1, 1, 2, count],
      byLevelMax: [2, 2, 1, 1, 2, count],
    };
  }

  function makeMage(id: EntityId, pos: Creature['pos'], faction: Creature['faction'], actions: string[]) {
    const m = cloneAs('pim', id, { faction, controller: 'ai', pos });
    m.creature.hp = { current: 90, max: 90, temp: 0 };
    m.creature.abilities = { str: 10, dex: 16, con: 16, int: 20, wis: 16, cha: 16 };
    m.creature.classes = [{ classId: 'wizard', level: 11 }];
    m.creature.actions = [...new Set([...actions, 'fireBolt', 'dash', 'disengage', 'dodge'])];
    m.creature.resources.spellSlot = sixthSlots(2);
    return m;
  }

  function makeDummy(id: EntityId, pos: Creature['pos'], faction: Creature['faction'], hp = 80) {
    const d = cloneAs('bandit1', id, { faction, controller: faction === 'party' ? 'p1' : 'ai', pos });
    d.creature.hp = { current: hp, max: hp, temp: 0 };
    d.creature.actions = ['meleeAttack', 'dash', 'disengage', 'dodge'];
    return d;
  }

  it('chainLightning: выбирает основную цель и перепрыгивает в радиусе 30 фт (пропускает дальних и под куполом)', () => {
    const caster = makeMage('cl_caster', { x: 16.25, y: 0, z: 6.25 }, 'party', ['chainLightning']);
    const e1 = makeDummy('cl_e1', { x: 16.25, y: 0, z: 18.25 }, 'hostile', 70);
    const e2 = makeDummy('cl_e2', { x: 18.25, y: 0, z: 18.25 }, 'hostile', 70);
    const far = makeDummy('cl_far', { x: 28.25, y: 0, z: 24.25 }, 'hostile', 70);
    const st = makeCombatState('ai-cl', [caster.creature, e1.creature, e2.creature, far.creature], 'cl_caster');
    Object.assign(st.items, caster.items, e1.items, e2.items, far.items);

    const cmd = chooseAiCommand(st, 'cl_caster', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.action).toBe('chainLightning');
      expect(cmd.targets.entities).toContain('cl_e1');
      expect(cmd.targets.entities).toContain('cl_e2');
      expect(cmd.targets.entities).not.toContain('cl_far');
    }
  });

  it('disintegrate: поражает врага и пробивает вражескую wallOfForce на линии к врагам (не трогая свою/союзную)', () => {
    const caster = makeMage('dis_caster', { x: 16.25, y: 0, z: 8.25 }, 'party', ['disintegrate']);
    const enemy = makeDummy('dis_enemy', { x: 16.25, y: 0, z: 18.25 }, 'hostile', 65);
    const st = makeCombatState('ai-dis', [caster.creature, enemy.creature], 'dis_caster');
    Object.assign(st.items, caster.items, enemy.items);

    const cmdHit = chooseAiCommand(st, 'dis_caster', content, map);
    expect(cmdHit.t).toBe('useAction');
    if (cmdHit.t === 'useAction') {
      expect(cmdHit.action).toBe('disintegrate');
      expect(cmdHit.targets.entities).toEqual(['dis_enemy']);
    }

    // Вражеская стена силы между кастером и врагом -> breach!
    st.hazards.push({
      id: 'enemy_wof',
      hazard: 'wallOfForce',
      ownerId: 'dis_enemy',
      center: { x: 12.25, y: 0, z: 13.25 },
      end: { x: 20.25, y: 0, z: 13.25 },
      radius: 8,
      width: 0.3,
      shape: 'line',
    });
    const rankedEnemyWall = scoreCandidates(st, 'dis_caster', content, map);
    const breach = rankedEnemyWall.find((c) => c.tag === 'breach:enemy_wof');
    expect(breach).toBeDefined();
    if (breach && breach.cmd.t === 'useAction') {
      expect(breach.cmd.action).toBe('disintegrate');
      expect(breach.cmd.targets.props).toEqual(['enemy_wof']);
      expect(applyCommand(st, breach.cmd, content, map).ok).toBe(true);
    }

    // Собственная стена не ломается ИИ.
    const stOwnWall = structuredClone(st);
    must(stOwnWall.hazards[0]).ownerId = 'dis_caster';
    expect(scoreCandidates(stOwnWall, 'dis_caster', content, map).some((c) => c.tag === 'breach:enemy_wof')).toBe(
      false,
    );

    // Снижает ценность disintegrate против врага с Legendary Resistance.
    const stNoWall = makeCombatState('ai-dis-lr', [caster.creature, enemy.creature], 'dis_caster');
    Object.assign(stNoWall.items, caster.items, enemy.items);
    const scoreNoLr =
      scoreCandidates(stNoWall, 'dis_caster', content, map).find((c) => c.tag === 'off:disintegrate:dis_enemy')
        ?.score ?? -Infinity;
    must(stNoWall.entities.dis_enemy).resources.legendaryResistance = { current: 2, max: 2 };
    const scoreLr =
      scoreCandidates(stNoWall, 'dis_caster', content, map).find((c) => c.tag === 'off:disintegrate:dis_enemy')
        ?.score ?? -Infinity;
    expect(scoreLr).toBeLessThan(scoreNoLr);
  });

  it('heal: лечит тяжело раненого союзника (предпочитает 70 ОЗ перед мелким healingWord) и работает сквозь купол', () => {
    const cleric = makeMage('heal_cleric', { x: 16.25, y: 0, z: 10.25 }, 'party', ['heal', 'healingWord']);
    const tank = makeDummy('heal_tank', { x: 16.25, y: 0, z: 16.25 }, 'party', 120);
    tank.creature.hp.current = 35;
    const foe = makeDummy('heal_foe', { x: 20.25, y: 0, z: 16.25 }, 'hostile', 80);
    const st = makeCombatState('ai-heal6', [cleric.creature, tank.creature, foe.creature], 'heal_cleric');
    Object.assign(st.items, cleric.items, tank.items, foe.items);

    const cmd = chooseAiCommand(st, 'heal_cleric', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.action).toBe('heal');
      expect(cmd.targets.entities).toEqual(['heal_tank']);
    }

    // Купол неуязвимости вокруг союзника: healingWord (1 круг) заблокирован снаружи, а heal (6 круг) — нет!
    st.hazards.push({
      id: 'ally_globe',
      hazard: 'globeOfInvulnerability',
      ownerId: 'heal_tank',
      center: tank.creature.pos,
      radius: 3.048,
      spellLevel: 5,
    });
    const rankedGlobe = scoreCandidates(st, 'heal_cleric', content, map);
    expect(rankedGlobe.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'healingWord')).toBe(false);
    expect(
      rankedGlobe.some(
        (c) => c.cmd.t === 'useAction' && c.cmd.action === 'heal' && c.cmd.targets.entities?.[0] === 'heal_tank',
      ),
    ).toBe(true);
  });

  it('globeOfInvulnerability и circleOfPower: кастует против заклинателей, игнорирует чисто оружейных врагов и не ломается о купол', () => {
    const caster = makeMage('ward_caster', { x: 16.25, y: 0, z: 10.25 }, 'party', [
      'globeOfInvulnerability',
      'circleOfPower',
    ]);
    const ally = makeDummy('ward_ally', { x: 17.25, y: 0, z: 10.25 }, 'party', 80);
    const enemyMage = makeMage('ward_foe_mage', { x: 16.25, y: 0, z: 22.25 }, 'hostile', ['fireball']);
    const meleeFoe = makeDummy('ward_foe_melee', { x: 16.25, y: 0, z: 22.25 }, 'hostile', 80);

    // Против врага без заклинаний: ни купол, ни круг не предлагаются.
    const stNoThreat = makeCombatState(
      'ai-ward-none',
      [caster.creature, ally.creature, meleeFoe.creature],
      'ward_caster',
    );
    Object.assign(stNoThreat.items, caster.items, ally.items, meleeFoe.items);
    const rankedNone = scoreCandidates(stNoThreat, 'ward_caster', content, map);
    expect(rankedNone.some((c) => c.tag === 'buff:globeOfInvulnerability')).toBe(false);
    expect(rankedNone.some((c) => c.tag === 'buff:circleOfPower')).toBe(false);

    // Против заклинателя с fireball: оба защитных заклинания получают положительную оценку.
    const stThreat = makeCombatState(
      'ai-ward-yes',
      [caster.creature, ally.creature, enemyMage.creature],
      'ward_caster',
    );
    Object.assign(stThreat.items, caster.items, ally.items, enemyMage.items);
    const rankedYes = scoreCandidates(stThreat, 'ward_caster', content, map);
    expect(rankedYes.find((c) => c.tag === 'buff:globeOfInvulnerability')?.score ?? 0).toBeGreaterThan(0);
    expect(rankedYes.find((c) => c.tag === 'buff:circleOfPower')?.score ?? 0).toBeGreaterThan(0);

    // Враг с заговором и без ячеек не провоцирует купол 6 круга.
    const stCantripOnly = structuredClone(stThreat);
    must(stCantripOnly.entities.ward_foe_mage).actions = ['fireBolt'];
    must(stCantripOnly.entities.ward_foe_mage).resources.spellSlot = {
      current: 0,
      max: 0,
      byLevel: [],
      byLevelMax: [],
    };
    expect(
      scoreCandidates(stCantripOnly, 'ward_caster', content, map).some((c) => c.tag === 'buff:globeOfInvulnerability'),
    ).toBe(false);

    // Если цель внутри чужого купола: fireBolt (0 круг) и fireball (3 круг) не летят, а chainLightning (6 круг) летит;
    // реакции counterspell/hellishRebuke через купол отклоняются.
    const attacker = makeMage('globe_atk', { x: 16.25, y: 0, z: 8.25 }, 'party', ['fireball', 'chainLightning']);
    attacker.creature.reactions = ['counterspell', 'hellishRebuke'];
    const shieldedFoe = makeMage('globe_foe', { x: 16.25, y: 0, z: 20.25 }, 'hostile', ['fireball']);
    const stDome = makeCombatState('ai-dome-safe', [attacker.creature, shieldedFoe.creature], 'globe_atk');
    Object.assign(stDome.items, attacker.items, shieldedFoe.items);
    stDome.hazards.push({
      id: 'foe_globe',
      hazard: 'globeOfInvulnerability',
      ownerId: 'globe_foe',
      center: shieldedFoe.creature.pos,
      radius: 3.048,
      spellLevel: 5,
    });
    const rankedDome = scoreCandidates(stDome, 'globe_atk', content, map);
    expect(rankedDome.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'fireBolt')).toBe(false);
    expect(rankedDome.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'fireball')).toBe(false);
    const domeCmd = chooseAiCommand(stDome, 'globe_atk', content, map);
    expect(domeCmd.t).toBe('useAction');
    if (domeCmd.t === 'useAction') expect(domeCmd.action).toBe('chainLightning');

    expect(
      evaluateAiReaction(
        stDome,
        {
          id: 'p_cs_globe',
          who: 'globe_atk',
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3'],
          trigger: { actor: 'globe_foe', action: 'fireball' },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
    expect(
      evaluateAiReaction(
        stDome,
        {
          id: 'p_hr_globe',
          who: 'globe_atk',
          reaction: 'hellishRebuke',
          window: 'afterDamage',
          options: ['1'],
          trigger: { actor: 'globe_foe', target: 'globe_atk', damage: 25 },
        },
        content,
        map,
      ),
    ).toEqual({ accept: false });
  });

  it('sunbeam и sunbeamRepeat: кастует луч и бесплатно повторяет его при концентрации', () => {
    const caster = makeMage('sun_caster', { x: 16.25, y: 0, z: 10.25 }, 'party', ['sunbeam']);
    const e1 = makeDummy('sun_e1', { x: 16.25, y: 0, z: 16.25 }, 'hostile', 70);
    const e2 = makeDummy('sun_e2', { x: 16.25, y: 0, z: 20.25 }, 'hostile', 70);
    const st = makeCombatState('ai-sun', [caster.creature, e1.creature, e2.creature], 'sun_caster');
    Object.assign(st.items, caster.items, e1.items, e2.items);

    const cmd1 = chooseAiCommand(st, 'sun_caster', content, map);
    expect(cmd1.t).toBe('useAction');
    if (cmd1.t === 'useAction') expect(cmd1.action).toBe('sunbeam');

    // Состояние с активной концентрацией на sunbeam и выданным sunbeamRepeat.
    must(st.entities.sun_caster).concentration = { actionId: 'sunbeam', statusIds: [] };
    must(st.entities.sun_caster).grantedActions = [
      {
        id: 'g_sunbeam',
        action: 'sunbeamRepeat',
        sourceId: 'sun_caster',
        concentrationOf: 'sun_caster',
        duration: 'concentration',
      },
    ];
    // Даже если цель в куполе 5 круга, sunbeamRepeat (уровень источника 6) проходит.
    st.hazards.push({
      id: 'sun_globe',
      hazard: 'globeOfInvulnerability',
      ownerId: 'sun_e1',
      center: e1.creature.pos,
      radius: 3.048,
      spellLevel: 5,
    });
    const cmd2 = chooseAiCommand(st, 'sun_caster', content, map);
    expect(cmd2.t).toBe('useAction');
    if (cmd2.t === 'useAction') expect(cmd2.action).toBe('sunbeamRepeat');
  });

  it('wallOfIce: ставит ледяную стену по врагам, избегая союзников', () => {
    const caster = makeMage('ice_caster', { x: 16.25, y: 0, z: 8.25 }, 'party', ['wallOfIce']);
    const e1 = makeDummy('ice_e1', { x: 14.25, y: 0, z: 18.25 }, 'hostile', 70);
    const e2 = makeDummy('ice_e2', { x: 18.25, y: 0, z: 18.25 }, 'hostile', 70);
    const ally = makeDummy('ice_ally', { x: 16.25, y: 0, z: 10.25 }, 'party', 70);
    const st = makeCombatState('ai-ice', [caster.creature, ally.creature, e1.creature, e2.creature], 'ice_caster');
    Object.assign(st.items, caster.items, ally.items, e1.items, e2.items);

    const cmd = chooseAiCommand(st, 'ice_caster', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.action).toBe('wallOfIce');
      expect(applyCommand(st, cmd, content, map).ok).toBe(true);
    }
  });

  it('summonFiend и arcanum6: колдун L11 вызывает исчадие через mysticArcanum6 без slotLevel и не повторяет при пустом заряде', () => {
    const warlock = cloneAs('pim', 'arc6_warlock', {
      faction: 'party',
      controller: 'ai',
      pos: { x: 16.25, y: 0, z: 10.25 },
    });
    warlock.creature.classes = [{ classId: 'warlock', level: 11 }];
    warlock.creature.abilities = { str: 10, dex: 14, con: 14, int: 12, wis: 12, cha: 20 };
    warlock.creature.features = [...warlock.creature.features, 'mysticArcanum6'];
    warlock.creature.mysticArcanum = { 6: 'summonFiend' };
    warlock.creature.actions = ['summonFiend', 'fireBolt', 'dash', 'disengage', 'dodge'];
    warlock.creature.resources.spellSlot = { current: 0, max: 0, byLevel: [], byLevelMax: [] };
    warlock.creature.resources.mysticArcanum6 = { current: 1, max: 1 };
    const foe = makeDummy('arc6_foe', { x: 16.25, y: 0, z: 20.25 }, 'hostile', 120);
    const st = makeCombatState('ai-arc6', [warlock.creature, foe.creature], 'arc6_warlock');
    Object.assign(st.items, warlock.items, foe.items);

    const cmd = chooseAiCommand(st, 'arc6_warlock', content, map);
    expect(cmd.t).toBe('useAction');
    if (cmd.t === 'useAction') {
      expect(cmd.action).toBe('summonFiend');
      expect(cmd.slotLevel).toBeUndefined();
      expect(applyCommand(st, cmd, content, map).ok).toBe(true);
    }

    must(st.entities.arc6_warlock).resources.mysticArcanum6 = { current: 0, max: 1 };
    expect(
      scoreCandidates(st, 'arc6_warlock', content, map).some(
        (c) => c.cmd.t === 'useAction' && c.cmd.action === 'summonFiend',
      ),
    ).toBe(false);
  });

  it('conjureElemental: выбирает СВОБОДНУЮ точку рядом с целью (радиус существа 1.5 м, не enemy.pos)', () => {
    const caster = makeMage('elem_caster', { x: 16.25, y: 0, z: 10.25 }, 'party', ['conjureElemental']);
    caster.creature.resources.spellSlot = {
      current: 2,
      max: 2,
      byLevel: [0, 0, 0, 0, 2],
      byLevelMax: [0, 0, 0, 0, 2],
    };
    const enemy = makeDummy('elem_foe', { x: 16.25, y: 0, z: 18.25 }, 'hostile', 90);
    const ally = makeDummy('elem_ally', { x: 15.0, y: 0, z: 18.25 }, 'party', 90);
    const st = makeCombatState('ai-elem', [caster.creature, ally.creature, enemy.creature], 'elem_caster');
    Object.assign(st.items, caster.items, ally.items, enemy.items);

    const ranked = scoreCandidates(st, 'elem_caster', content, map);
    const pick = must(ranked.find((c) => c.tag === 'aoe:conjureElemental'));
    expect(pick.cmd.t).toBe('useAction');
    if (pick.cmd.t === 'useAction') {
      const pt = must(pick.cmd.targets.point);
      expect(flatDistance(pt, enemy.creature.pos)).toBeGreaterThanOrEqual(1.5 + footprintRadius(enemy.creature.size));
      expect(flatDistance(pt, ally.creature.pos)).toBeGreaterThanOrEqual(1.5 + footprintRadius(ally.creature.size));
      expect(flatDistance(pt, enemy.creature.pos)).toBeLessThanOrEqual(3.048 + footprintRadius(enemy.creature.size));
      expect(applyCommand(st, pick.cmd, content, map).ok).toBe(true);
    }
  });

  it('аудит P1/P2: massCureWounds лечит нескольких союзников, greaterRestoration/mislead/holyWeapon/interposingHand работают', () => {
    const support = makeMage('sup_actor', { x: 16.25, y: 0, z: 10.25 }, 'party', [
      'massCureWounds',
      'greaterRestoration',
      'mislead',
      'holyWeapon',
      'interposingHand',
    ]);
    const fighter = makeDummy('sup_fighter', { x: 16.25, y: 0, z: 11.5 }, 'party', 50);
    const healthyCaster = makeMage('sup_healthy_mage', { x: 15.25, y: 0, z: 10.25 }, 'party', ['fireball']);
    healthyCaster.creature.hp = { current: 140, max: 140, temp: 0 };
    const foe = makeDummy('sup_foe', { x: 17.75, y: 0, z: 10.25 }, 'hostile', 120);

    // 1. massCureWounds собирает несколько раненых союзников (не 1 цель!).
    fighter.creature.hp.current = 20;
    healthyCaster.creature.hp.current = 55;
    const stMcw = makeCombatState(
      'ai-mcw',
      [support.creature, fighter.creature, healthyCaster.creature, foe.creature],
      'sup_actor',
    );
    Object.assign(stMcw.items, support.items, fighter.items, healthyCaster.items, foe.items);
    const mcw = must(
      scoreCandidates(stMcw, 'sup_actor', content, map).find((c) => c.tag === 'multiHeal:massCureWounds'),
    );
    expect(mcw.cmd.t).toBe('useAction');
    if (mcw.cmd.t === 'useAction') {
      expect(mcw.cmd.targets.entities?.length).toBeGreaterThanOrEqual(2);
    }

    // 2. greaterRestoration предлагается только когда на союзнике висит снимаемый статус (charmed).
    const stGrClean = makeCombatState('ai-gr-clean', [support.creature, fighter.creature, foe.creature], 'sup_actor');
    Object.assign(stGrClean.items, support.items, fighter.items, foe.items);
    expect(scoreCandidates(stGrClean, 'sup_actor', content, map).some((c) => c.tag === 'buff:greaterRestoration')).toBe(
      false,
    );
    must(stGrClean.entities.sup_fighter).statuses.push({
      id: 'st_charmed',
      statusId: 'charmed',
      sourceId: 'sup_foe',
      appliedSeq: 1,
      duration: { minutes: 1 },
    });
    expect(scoreCandidates(stGrClean, 'sup_actor', content, map).some((c) => c.tag === 'buff:greaterRestoration')).toBe(
      true,
    );

    // 3. mislead предлагается прижатому в ближнем бою магу; holyWeapon предпочитает бойца перед магом с большим max HP;
    //    interposingHand доступен для бонусной защиты союзника.
    const stBuffs = makeCombatState(
      'ai-p2-buffs',
      [support.creature, fighter.creature, healthyCaster.creature, foe.creature],
      'sup_actor',
    );
    Object.assign(stBuffs.items, support.items, fighter.items, healthyCaster.items, foe.items);
    must(stBuffs.entities.sup_fighter).hp.current = 50;
    must(stBuffs.entities.sup_healthy_mage).hp.current = 140;
    const rankedBuffs = scoreCandidates(stBuffs, 'sup_actor', content, map);
    expect(rankedBuffs.some((c) => c.tag === 'buff:mislead')).toBe(true);
    expect(rankedBuffs.some((c) => c.tag === 'buff:interposingHand')).toBe(true);
    const hw = must(rankedBuffs.find((c) => c.tag === 'buff:holyWeapon'));
    expect(hw.cmd.t).toBe('useAction');
    if (hw.cmd.t === 'useAction') expect(hw.cmd.targets.entities).toEqual(['sup_fighter']);
  });
});
