import { describe, expect, it } from 'vitest';
import type { Condition, D20TestParams, EvalContext, GameState } from '../src';
import { collectModifiers, d20Test, evaluateCondition } from '../src';
import { creature, makeA2Content } from './fixtures/a2';
import { addStatus, equip, makeCreature, makeState } from './fixtures/basic';

const content = makeA2Content();

function arena(): GameState {
  return makeState([
    makeCreature('hero', {
      resources: { 'test.ki': { current: 0, max: 2 } },
      pos: { x: 0, y: 0, z: 0 },
    }),
    makeCreature('ally', { pos: { x: 1, y: 0, z: 0 } }),
    makeCreature('foe', { faction: 'hostile', controller: 'ai', templateId: 'test.bandit', pos: { x: 6, y: 0, z: 0 } }),
    makeCreature('cat', { faction: 'neutral', controller: 'ai', templateId: 'test.wolf', pos: { x: 0, y: 0, z: 9 } }),
  ]);
}

function ctx(state: GameState, roles: EvalContext['roles'], extra: Partial<EvalContext> = {}): EvalContext {
  return { state, content, roles, ...extra };
}

const ok = (c: Condition, cx: EvalContext) => evaluateCondition(c, cx, 'fast').ok;

describe('evaluateCondition: логика и объяснения', () => {
  const tooFarAndNoKi: Condition = {
    all: [
      { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { m: 1.5 } },
      { p: 'resource', who: 'self', res: 'test.ki', atLeast: 1 },
    ],
  };

  it("explain собирает все причины: 'tooFar' и 'noResource'", () => {
    const state = arena();
    const r = evaluateCondition(tooFarAndNoKi, ctx(state, { self: 'hero', target: 'foe' }), 'explain');
    expect(r.ok).toBe(false);
    expect(r.reasons).toHaveLength(2);
    expect(r.reasons.map((x) => x.code)).toEqual(['tooFar', 'noResource']);
    expect(r.reasons[0]).toMatchObject({ who: 'target', params: { m: 1.5 } });
    expect(r.reasons[1]).toMatchObject({ who: 'self', params: { res: 'test.ki', atLeast: 1 } });
  });

  it('fast останавливается на первом нарушении', () => {
    const state = arena();
    const r = evaluateCondition(tooFarAndNoKi, ctx(state, { self: 'hero', target: 'foe' }), 'fast');
    expect(r.ok).toBe(false);
    expect(r.reasons.map((x) => x.code)).toEqual(['tooFar']);
  });

  it('выполненное условие — ok без причин', () => {
    const state = arena();
    creature(state, 'hero').resources['test.ki'] = { current: 1, max: 2 };
    const r = evaluateCondition(tooFarAndNoKi, ctx(state, { self: 'hero', target: 'ally' }), 'explain');
    expect(r).toEqual({ ok: true, reasons: [] });
  });

  it('all [] — истина; any [] — ложь', () => {
    const state = arena();
    expect(ok({ all: [] }, ctx(state, { self: 'hero' }))).toBe(true);
    expect(ok({ any: [] }, ctx(state, { self: 'hero' }))).toBe(false);
  });

  it('any: истина, если истинна хоть одна ветка; иначе причины всех веток', () => {
    const state = arena();
    const c: Condition = {
      any: [
        { p: 'hasStatus', who: 'self', status: 'bless' },
        { p: 'relation', a: 'self', b: 'target', is: 'ally' },
      ],
    };
    expect(ok(c, ctx(state, { self: 'hero', target: 'ally' }))).toBe(true);
    const r = evaluateCondition(c, ctx(state, { self: 'hero', target: 'foe' }), 'explain');
    expect(r.ok).toBe(false);
    expect(r.reasons.map((x) => x.code)).toEqual(['missingStatus', 'notAlly']);
  });

  it('not: отрицание с собственным кодом причины (закон де Моргана для all/any)', () => {
    const state = arena();
    addStatus(state, 'hero', 'bless');
    const r = evaluateCondition(
      { not: { p: 'hasStatus', who: 'self', status: 'bless' } },
      ctx(state, { self: 'hero' }),
      'explain',
    );
    expect(r).toEqual({ ok: false, reasons: [{ code: 'hasStatus', who: 'self', params: { status: 'bless' } }] });

    const both: Condition = {
      not: {
        any: [
          { p: 'hasStatus', who: 'self', status: 'bless' },
          { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { m: 1.5 } },
        ],
      },
    };
    const r2 = evaluateCondition(both, ctx(state, { self: 'hero', target: 'ally' }), 'explain');
    expect(r2.reasons.map((x) => x.code)).toEqual(['hasStatus', 'tooClose']);
    expect(ok({ not: { not: { p: 'hasStatus', who: 'self', status: 'bless' } } }, ctx(state, { self: 'hero' }))).toBe(
      true,
    );
  });

  it('ref раскрывает именованное условие; цикл ref — громкая ошибка', () => {
    const state = arena();
    const hero = creature(state, 'hero');
    expect(ok({ ref: 'test.bloodied' }, ctx(state, { self: 'hero' }))).toBe(false);
    hero.hp.current = 10;
    expect(ok({ ref: 'test.bloodied' }, ctx(state, { self: 'hero' }))).toBe(true);
    expect(() => evaluateCondition({ ref: 'test.loopA' }, ctx(state, { self: 'hero' }), 'fast')).toThrow(/rules\./);
    expect(() => evaluateCondition({ ref: 'test.missing' }, ctx(state, { self: 'hero' }), 'fast')).toThrow(/rules\./);
    // после ошибки цикла вычисления продолжают работать (глубина не «залипает»)
    expect(ok({ ref: 'test.bloodied' }, ctx(state, { self: 'hero' }))).toBe(true);
  });

  it('неизвестный субъект: предикат не выполняется ни прямо, ни под not', () => {
    const state = arena();
    const c: Condition = { p: 'hasStatus', who: 'target', status: 'bless' };
    const r = evaluateCondition(c, ctx(state, { self: 'hero' }), 'explain');
    expect(r).toEqual({ ok: false, reasons: [{ code: 'noSubject', who: 'target' }] });
    expect(ok({ not: c }, ctx(state, { self: 'hero' }))).toBe(false);
  });

  it('предикаты события без события — не выполняются ни прямо, ни под not', () => {
    const state = arena();
    const c: Condition = { p: 'attack', via: 'spell' };
    const r = evaluateCondition(c, ctx(state, { self: 'hero' }), 'explain');
    expect(r.reasons.map((x) => x.code)).toEqual(['noEvent']);
    expect(ok({ not: c }, ctx(state, { self: 'hero' }))).toBe(false);
  });
});

describe('предикаты', () => {
  it('hasStatus / hasCondition учитывают implies и группы', () => {
    const state = arena();
    addStatus(state, 'foe', 'paralyzed');
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok({ p: 'hasStatus', who: 'target', status: 'paralyzed' }, cx)).toBe(true);
    expect(ok({ p: 'hasCondition', who: 'target', condition: 'incapacitated' }, cx)).toBe(true);
    expect(ok({ p: 'hasCondition', who: 'target', condition: 'prone' }, cx)).toBe(false);
    expect(ok({ p: 'hasStatus', who: 'target', status: { group: 'condition' } }, cx)).toBe(true);
    expect(ok({ p: 'hasStatus', who: 'self', status: { group: 'condition' } }, cx)).toBe(false);
  });

  it('hasFeature, hasTag (фича-тег), creatureType', () => {
    const state = arena();
    creature(state, 'hero').features.push('test.tagged');
    const cx = ctx(state, { self: 'hero', target: 'cat' });
    expect(ok({ p: 'hasFeature', who: 'self', feature: 'test.tagged' }, cx)).toBe(true);
    expect(ok({ p: 'hasTag', who: 'self', tag: 'test.fey' }, cx)).toBe(true);
    expect(ok({ p: 'hasTag', who: 'target', tag: 'test.fey' }, cx)).toBe(false);
    expect(ok({ p: 'creatureType', who: 'target', in: ['beast'] }, cx)).toBe(true);
    expect(ok({ p: 'creatureType', who: 'self', in: ['beast', 'undead'] }, cx)).toBe(false);
  });

  it('relation: self / ally / enemy / neutral', () => {
    const state = arena();
    const rel = (b: string, is: 'self' | 'ally' | 'enemy' | 'neutral') =>
      ok({ p: 'relation', a: 'self', b: 'target', is }, ctx(state, { self: 'hero', target: b }));
    expect(rel('hero', 'self')).toBe(true);
    expect(rel('hero', 'ally')).toBe(false);
    expect(rel('ally', 'ally')).toBe(true);
    expect(rel('foe', 'enemy')).toBe(true);
    expect(rel('foe', 'ally')).toBe(false);
    expect(rel('cat', 'neutral')).toBe(true);
    expect(rel('cat', 'enemy')).toBe(false);
  });

  it('size: абсолютный и относительный (size — сдвиг от medium)', () => {
    const state = arena();
    creature(state, 'foe').size = 'large';
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok({ p: 'size', who: 'target', cmp: '<=', size: 'large' }, cx)).toBe(true);
    expect(ok({ p: 'size', who: 'target', cmp: '<=', size: 'medium' }, cx)).toBe(false);
    expect(ok({ p: 'size', who: 'target', cmp: '==', size: 'large' }, cx)).toBe(true);
    // цель не больше чем на один размер крупнее меня: large ≤ medium + 1
    expect(ok({ p: 'size', who: 'target', cmp: '<=', size: 'large', relativeTo: 'self' }, cx)).toBe(true);
    expect(ok({ p: 'size', who: 'target', cmp: '<=', size: 'medium', relativeTo: 'self' }, cx)).toBe(false);
  });

  it('hp: число, выражение и процент от максимума', () => {
    const state = arena();
    creature(state, 'foe').hp = { current: 5, max: 11, temp: 0 };
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok({ p: 'hp', who: 'target', cmp: '<', value: 6 }, cx)).toBe(true);
    expect(ok({ p: 'hp', who: 'target', cmp: '>', value: 5 }, cx)).toBe(false);
    expect(ok({ p: 'hp', who: 'target', cmp: '<=', value: { percent: 50 } }, cx)).toBe(true);
    expect(ok({ p: 'hp', who: 'self', cmp: '<=', value: { percent: 50 } }, cx)).toBe(false);
    expect(ok({ p: 'hp', who: 'target', cmp: '<=', value: { sum: [2, 3] } }, cx)).toBe(true);
  });

  it('distance: от края до края следов, граница включительна; {ft} переводится', () => {
    const state = arena();
    const cx = ctx(state, { self: 'hero', target: 'ally' });
    const near: Condition = { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 5 } };
    // центры в 1 м — следы перекрываются, дистанция 0
    expect(ok({ p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { m: 0 } }, cx)).toBe(true);
    expect(ok({ p: 'distance', a: 'self', b: 'target', cmp: '>', d: { m: 0 } }, cx)).toBe(false);
    // два средних: центры в 2,5 м — зазор 1,5 м (в пределах 5 фт), в 2,6 м — нет
    creature(state, 'ally').pos = { x: 2.5, y: 0, z: 0 };
    expect(ok(near, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 2.6, y: 0, z: 0 };
    expect(ok(near, cx)).toBe(false);
    expect(ok({ p: 'distance', a: 'self', b: 'target', cmp: '>', d: { ft: 5 } }, cx)).toBe(true);
    // большой: радиус 1 м
    creature(state, 'ally').size = 'large';
    expect(ok(near, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 3.1, y: 0, z: 0 };
    expect(ok(near, cx)).toBe(false);
    // вертикаль: зазор 0, но 1,6 м выше
    creature(state, 'ally').size = 'medium';
    creature(state, 'ally').pos = { x: 1, y: 1.5, z: 0 };
    expect(ok(near, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 1, y: 1.6, z: 0 };
    expect(ok(near, cx)).toBe(false);
  });

  it('wielding и armor', () => {
    const state = arena();
    equip(state, 'hero', 'mainHand', 'longsword');
    equip(state, 'hero', 'offHand', 'shield');
    equip(state, 'hero', 'body', 'chainMail');
    equip(state, 'ally', 'ranged', 'shortbow');
    const cx = ctx(state, { self: 'hero', target: 'ally' });
    expect(ok({ p: 'wielding', who: 'self' }, cx)).toBe(true);
    expect(
      ok({ p: 'wielding', who: 'self', hand: 'main', weapon: { category: ['martial'], range: 'melee' } }, cx),
    ).toBe(true);
    expect(ok({ p: 'wielding', who: 'self', hand: 'off', weapon: {} }, cx)).toBe(false);
    expect(ok({ p: 'wielding', who: 'self', shield: true }, cx)).toBe(true);
    expect(ok({ p: 'wielding', who: 'target', shield: true }, cx)).toBe(false);
    expect(ok({ p: 'wielding', who: 'target', weapon: { range: 'ranged', properties: ['ammunition'] } }, cx)).toBe(
      true,
    );
    expect(ok({ p: 'wielding', who: 'target', weapon: { kinds: ['longsword'] } }, cx)).toBe(false);
    expect(ok({ p: 'armor', who: 'self', is: 'heavy' }, cx)).toBe(true);
    expect(ok({ p: 'armor', who: 'self', is: 'notHeavy' }, cx)).toBe(false);
    expect(ok({ p: 'armor', who: 'target', is: 'none' }, cx)).toBe(true);
    expect(ok({ p: 'armor', who: 'target', is: 'notHeavy' }, cx)).toBe(true);
  });

  it('предикаты события: attack, outcome (крит — тоже попадание), rollHad, damageType, action', () => {
    const state = arena();
    content.actions['test.firebolt'] = {
      id: 'test.firebolt',
      name: 'test.action.firebolt.name',
      description: 'test.action.firebolt.desc',
      source: 'test',
      license: 'project',
      tags: ['spell', 'cantrip', 'attack'],
      economy: 'action',
      targeting: { type: 'creature', range: { ft: 120 } },
      resolution: { kind: 'attack', attack: 'rangedSpell' },
      outcomes: {},
      spell: { level: 0, school: 'evocation', components: ['V', 'S'], duration: 'instant' },
    };
    const cx = ctx(
      state,
      { self: 'hero' },
      {
        event: {
          attack: { range: 'ranged', via: 'spell' },
          outcome: 'crit',
          rollMode: 'advantage',
          damageTypes: ['fire'],
          action: 'test.firebolt',
        },
      },
    );
    expect(ok({ p: 'attack' }, cx)).toBe(true);
    expect(ok({ p: 'attack', kind: 'ranged', via: 'spell' }, cx)).toBe(true);
    expect(ok({ p: 'attack', kind: 'melee' }, cx)).toBe(false);
    expect(ok({ p: 'attack', via: 'weapon' }, cx)).toBe(false);
    expect(ok({ p: 'outcome', is: 'hit' }, cx)).toBe(true);
    expect(ok({ p: 'outcome', is: 'crit' }, cx)).toBe(true);
    expect(ok({ p: 'outcome', is: 'miss' }, cx)).toBe(false);
    expect(ok({ p: 'rollHad', mode: 'advantage' }, cx)).toBe(true);
    expect(ok({ p: 'rollHad', mode: 'disadvantage' }, cx)).toBe(false);
    expect(ok({ p: 'damageType', in: ['fire', 'cold'] }, cx)).toBe(true);
    expect(ok({ p: 'damageType', in: ['cold'] }, cx)).toBe(false);
    expect(ok({ p: 'action', isSpell: true, tag: 'cantrip' }, cx)).toBe(true);
    expect(ok({ p: 'action', id: 'test.firebolt' }, cx)).toBe(true);
    expect(ok({ p: 'action', spellLevelMin: 1 }, cx)).toBe(false);
    expect(ok({ p: 'action', isSpell: false }, cx)).toBe(false);
  });

  it('resource: общий пул и ячейки по уровню', () => {
    const state = arena();
    creature(state, 'hero').resources.spellSlot = { current: 2, max: 3, byLevel: [0, 2] };
    const cx = ctx(state, { self: 'hero' });
    expect(ok({ p: 'resource', who: 'self', res: 'spellSlot', atLeast: 2 }, cx)).toBe(true);
    expect(ok({ p: 'resource', who: 'self', res: 'spellSlot', atLeast: 1, level: 1 }, cx)).toBe(false);
    expect(ok({ p: 'resource', who: 'self', res: 'spellSlot', atLeast: 2, level: 2 }, cx)).toBe(true);
    expect(ok({ p: 'resource', who: 'self', res: 'missing', atLeast: 1 }, cx)).toBe(false);
  });

  it('isConcentrating, inCombat, isOwnTurn', () => {
    const state = arena();
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok({ p: 'isConcentrating', who: 'self' }, cx)).toBe(false);
    creature(state, 'hero').concentration = { actionId: 'test.bless', statusIds: [] };
    expect(ok({ p: 'isConcentrating', who: 'self' }, cx)).toBe(true);
    expect(ok({ p: 'inCombat', who: 'self' }, cx)).toBe(false);
    state.combat = {
      round: 1,
      order: [
        { entityId: 'hero', initiative: 15, tiebreak: 0 },
        { entityId: 'foe', initiative: 10, tiebreak: 0 },
      ],
      index: 0,
      turn: {
        actorId: 'hero',
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: {},
        attacksLeft: 1,
        spellSlotSpentThisTurn: false,
      },
    };
    expect(ok({ p: 'inCombat', who: 'self' }, cx)).toBe(true);
    expect(ok({ p: 'inCombat', who: 'self' }, ctx(state, { self: 'cat' }))).toBe(false);
    expect(ok({ p: 'isOwnTurn', who: 'self' }, cx)).toBe(true);
    expect(ok({ p: 'isOwnTurn', who: 'target' }, cx)).toBe(false);
  });

  it('canReact: живой, не недееспособен, без block reactions, реакция не потрачена', () => {
    const state = arena();
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok({ p: 'canReact', who: 'self' }, cx)).toBe(true);
    state.combat = {
      round: 1,
      order: [{ entityId: 'hero', initiative: 10, tiebreak: 0 }],
      index: 0,
      turn: {
        actorId: 'foe',
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: { hero: true },
        attacksLeft: 1,
        spellSlotSpentThisTurn: false,
      },
    };
    expect(ok({ p: 'canReact', who: 'self' }, cx)).toBe(false);
    delete state.combat;
    addStatus(state, 'foe', 'paralyzed');
    expect(ok({ p: 'canReact', who: 'target' }, cx)).toBe(false);
    creature(state, 'ally').features.push('test.noReactions');
    expect(ok({ p: 'canReact', who: 'self' }, ctx(state, { self: 'ally' }))).toBe(false);
    creature(state, 'cat').life.state = 'downed';
    expect(ok({ p: 'canReact', who: 'self' }, ctx(state, { self: 'cat' }))).toBe(false);
  });

  it('canSee: слепота, невидимость, слепое зрение, линия обзора от вызывающего', () => {
    const state = arena();
    const cx = ctx(state, { self: 'hero', target: 'ally' });
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(true);
    addStatus(state, 'ally', 'invisible');
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(false);
    creature(state, 'hero').features.push('test.blindsight');
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(true); // 1 м ≤ 3 м слепого зрения
    addStatus(state, 'hero', 'blinded');
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(true);
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, ctx(state, { self: 'hero', target: 'foe' }))).toBe(false);
    // слепое зрение 3 м — от края до края: центры в 3,9 м (зазор 2,9) — видит, в 4,1 м — нет
    creature(state, 'ally').pos = { x: 3.9, y: 0, z: 0 };
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 4.1, y: 0, z: 0 };
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, cx)).toBe(false);
    const noLos = ctx(state, { self: 'foe', target: 'cat' }, { lineOfSight: () => false });
    expect(ok({ p: 'canSee', who: 'self', target: 'target' }, noLos)).toBe(false);
  });

  it('inHazard: по id и по слою; след существа задевает круг поверхности', () => {
    const state = arena();
    state.hazards.push({ id: 'h1', hazard: 'test.grease', center: { x: 2, y: 0, z: 0 }, radius: 1.5 });
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    // центр героя в 2 м от центра: 2 ≤ 1,5 + 0,5
    expect(ok({ p: 'inHazard', who: 'self' }, cx)).toBe(true);
    expect(ok({ p: 'inHazard', who: 'self', hazard: 'test.grease' }, cx)).toBe(true);
    expect(ok({ p: 'inHazard', who: 'self', hazard: { layer: 'cloud' } }, cx)).toBe(false);
    creature(state, 'hero').pos = { x: -0.1, y: 0, z: 0 };
    expect(ok({ p: 'inHazard', who: 'self' }, cx)).toBe(false);
    creature(state, 'hero').size = 'large';
    expect(ok({ p: 'inHazard', who: 'self' }, cx)).toBe(true);
    // foe в 6 м: 4 > 1,5 + 0,5
    expect(ok({ p: 'inHazard', who: 'target' }, cx)).toBe(false);
  });

  it('allyAdjacentTo: союзник «я» рядом с целью (Sneak Attack), недееспособные исключаются по флагу', () => {
    const state = arena();
    creature(state, 'ally').pos = { x: 5, y: 0, z: 0 }; // 1 м от foe
    const c: Condition = { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true };
    const cx = ctx(state, { self: 'hero', target: 'foe' });
    expect(ok(c, cx)).toBe(true);
    addStatus(state, 'ally', 'paralyzed');
    expect(ok(c, cx)).toBe(false);
    expect(ok({ ...c, excludeIncapacitated: false }, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 3.5, y: 0, z: 0 }; // центры в 2,5 м — зазор 1,5 м
    expect(ok({ ...c, excludeIncapacitated: false }, cx)).toBe(true);
    creature(state, 'ally').pos = { x: 3.4, y: 0, z: 0 }; // центры в 2,6 м
    expect(ok({ ...c, excludeIncapacitated: false }, cx)).toBe(false);
  });
});

describe('when модификаторов', () => {
  it('collectModifiers отбрасывает модификаторы с невыполненным when', () => {
    const state = arena();
    creature(state, 'hero').features.push('test.whenTarget');
    const has = (roles: Record<string, string>) =>
      collectModifiers(state, 'hero', content, { roles }).some((a) => a.source.id === 'test.whenTarget');
    expect(has({ target: 'foe' })).toBe(false);
    addStatus(state, 'foe', 'test.plain');
    expect(has({ target: 'foe' })).toBe(true);
    expect(has({})).toBe(false);
  });

  it("d20Test передаёт атаку в when: critRange {p:'attack', via:'weapon'} — оружию да, заклинанию нет", () => {
    const setup = (seed: string) => {
      const state = makeState(
        [
          makeCreature('hero', {
            classes: [{ classId: 'wizard', level: 3 }],
            features: ['test.critWeapon'],
            proficiencies: { saves: [], skills: {}, weapons: ['martial'], armor: [] },
          }),
          makeCreature('foe', { faction: 'hostile', controller: 'ai' }),
        ],
        seed,
      );
      equip(state, 'hero', 'mainHand', 'longsword');
      return state;
    };
    const weapon: D20TestParams = {
      kind: 'attack',
      who: 'hero',
      against: 'foe',
      attack: { kind: 'meleeWeapon' },
      target: { kind: 'AC', value: 40 },
    };
    const spell: D20TestParams = { ...weapon, attack: { kind: 'rangedSpell' } };
    let seen = 0;
    for (let i = 0; i < 2000 && seen < 1; i++) {
      const w = d20Test(setup(`crit-${i}`), weapon, content);
      if (w.kept !== 19) continue;
      seen++;
      expect(w.outcome).toBe('critSuccess');
      const s = d20Test(setup(`crit-${i}`), spell, content);
      expect(s.kept).toBe(19);
      expect(s.outcome).toBe('failure');
    }
    expect(seen).toBe(1);
  });

  it('d20Test: event из параметров дополняет данные атаки (action в when)', () => {
    const state = makeState([makeCreature('hero'), makeCreature('foe', { faction: 'hostile' })]);
    content.features['test.whenAction'] = {
      id: 'test.whenAction',
      name: 'test.feature.whenAction.name',
      description: 'test.feature.whenAction.desc',
      source: 'test',
      license: 'project',
      origin: 'feat',
      modifiers: [
        { m: 'rollBonus', on: { roll: 'attack', side: 'by' }, value: 5, when: { p: 'action', id: 'test.shot' } },
      ],
    };
    creature(state, 'hero').features.push('test.whenAction');
    const base: D20TestParams = { kind: 'attack', who: 'hero', against: 'foe', attack: { kind: 'unarmed' } };
    const plain = d20Test(structuredClone(state), base, content);
    const withAction = d20Test(structuredClone(state), { ...base, event: { action: 'test.shot' } }, content);
    expect(withAction.total - plain.total).toBe(5);
  });
});
