import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyDamage,
  applyHealing,
  applyStatus,
  checkStealthPair,
  compileMap,
  type GameEvent,
  type GameState,
  openRound,
  resistanceOf,
  revealBySearch,
  roundStartRules,
  runOp,
  validEncounterState,
  visionRangeOf,
  type WeatherId,
} from '../src';
import { fieldAt, previewWarning, weatherAttackPenalty } from '../src/combat/fieldQueries';
import { applyDamageBatch, damageFieldCause } from '../src/effects/life';
import { arm, duelContent, duelState, eventsOf, fighter, seedWhere, v } from './fixtures/duel';
import { makeMapDef } from './fixtures/miniMap';

function need<T>(value: T | undefined): T {
  if (!value) throw Error('missing fixture');
  return value;
}
function setup(weather: WeatherId) {
  const content = structuredClone(duelContent());
  const a = fighter('a', 'duel.fighter', v(4.25, 0, 4.25));
  const b = fighter('b', 'duel.brute', v(10.25, 0, 4.25));
  const s = duelState([a, b], content);
  const combat = need(s.combat);
  combat.field = { weather, last20: 0, warnings: [], usedRound: {} };
  const box = { x0: 4, x1: 6, z0: 4, z1: 6, floorY: 0 };
  const map = compileMap(
    makeMapDef({
      id: 'test',
      size: { w: 24, d: 24 },
      brushes: [],
      field: {
        weather,
        allowed: [weather],
        devices: [],
        patches: [
          { ...box, id: 'water', kind: 'water', disabledBy: 'gate' },
          { ...box, x0: 6, x1: 8, id: 'open', kind: 'exposed' },
          { ...box, id: 'lens', kind: 'light' },
          { ...box, id: 'north', kind: 'petals' },
          { ...box, x0: 10, x1: 12, id: 'south', kind: 'petals' },
        ],
        anchors: [
          { id: 'z', at: v(12, 0, 12) },
          { id: 'a', at: { ...a.pos } },
        ],
        stormAction: 'bolt',
        lair: {
          ownerTemplate: b.templateId,
          patterns: [
            { id: 'two', action: 'bolt', anchors: ['z', 'a'] },
            { id: 'one', action: 'oilBarrelBurst', anchors: ['a'] },
          ],
        },
      },
    }),
  );
  content.maps.test = map.def;
  content.actions.bolt = {
    ...need(content.actions.oilBarrelBurst),
    id: 'bolt',
    targeting: { type: 'area', shape: 'sphere', origin: 'point', size: { m: 1.5 } },
    resolution: { kind: 'save', ability: 'dex', dc: 14 },
    outcomes: { onSaveFail: [{ e: 'damage', type: 'lightning', amount: { dice: '2d6' } }], onSaveSuccess: 'half' },
  };
  const out: GameEvent[] = [];
  const tick = (round: number) => {
    combat.round = round;
    roundStartRules(s, out, content);
    runOp(
      s,
      { t: 'field20', round, continuation: { round, phase: 'afterHigh', next: 'low', hops: 0 } },
      content,
      map,
      [],
      out,
    );
  };
  return { s, a, b, combat, field: combat.field, content, map, out, tick };
}

describe('ground, weather, vision and initiative 20', () => {
  it.each([
    [false, false, 18],
    [true, false, 8],
    [true, true, 0],
  ] as const)('9 lightning, resistance=%s immunity=%s → %s', (resist, immune, amount) => {
    const { s, a, b, content, out } = setup('rain');
    if (immune) need(content.creatures[a.templateId]).immunities = ['lightning'];
    if (resist) {
      content.statuses.insulated = {
        ...need(content.statuses.hidden),
        id: 'insulated',
        modifiers: [{ m: 'resistance', level: 'resist', types: ['lightning'] }],
      };
      applyStatus(s, a.id, 'insulated', { sourceId: a.id }, content, out);
    }
    expect(
      applyDamage(s, a.id, { source: b.id, type: 'lightning', amount: 9, parts: [], crit: false }, content, out),
    ).toBe(amount);
    expect(resistanceOf(s, a.id, 'fire', content).resist).toBe(true);
    need(content.creatures[b.templateId]).tags = ['elementalAdept:fire'];
    expect(resistanceOf(s, a.id, 'fire', content, b.id, { action: 'fireBolt' }).resist).toBe(false);
    a.pos = v(12, 0, 12);
    expect(damageFieldCause(need(eventsOf(out, 'damage')[0]))).toBe(immune ? undefined : 'wet');
    expect(resistanceOf(s, a.id, 'lightning', content).fieldCause).toBeUndefined();
  });
  it('uses the supporting cell, not a huge footprint, and projects light even in flight', () => {
    const { s, a, content, field, out } = setup('clear');
    a.size = 'huge';
    expect(fieldAt(s, content, a, v(6, 0, 5)).wet).toBe(false);
    expect(fieldAt(s, content, a, v(5.999, 0.25, 5)).wet).toBe(true);
    expect(fieldAt(s, content, a, v(5.999, 0.26, 5)).wet).toBe(false);
    field.weather = 'rain';
    expect(fieldAt(s, content, a, v(6, 0, 5)).exposed).toBe(true);
    content.statuses.flight = {
      ...need(content.statuses.hidden),
      id: 'flight',
      modifiers: [{ m: 'tag', tags: ['flying'] }],
    };
    applyStatus(s, a.id, 'flight', { sourceId: a.id }, content, out);
    expect(fieldAt(s, content, a, a.pos).wet).toBe(false);
    field.weather = 'eclipse';
    a.pos.y = 6;
    expect(resistanceOf(s, a.id, 'radiant', content).vulnerable).toBe(true);
    expect(resistanceOf(s, a.id, 'necrotic', content).resist).toBe(false);
    a.pos.x = 8;
    expect(resistanceOf(s, a.id, 'necrotic', content).resist).toBe(true);
    expect(resistanceOf(s, a.id, 'radiant', content).vulnerable).toBe(false);
  });
  it('only removes douseable ordinary fire at wet centers, once per round start', () => {
    const { s, a, b, content, out } = setup('rain');
    need(content.hazards.fire).transforms = { douse: null };
    const fire = { id: 'wet', hazard: 'fire', radius: 8, center: a.pos };
    s.hazards = [
      fire,
      { ...fire, id: 'dry', center: b.pos },
      { ...fire, id: 'magic', concentrationOf: a.id },
      { ...fire, id: 'wall', hazard: 'wallOfFire' },
      { ...fire, id: 'oil', hazard: 'grease' },
    ];
    roundStartRules(s, out, content);
    expect(s.hazards.map((h) => h.id)).toEqual(['dry', 'magic', 'wall', 'oil']);
    expect(eventsOf(out, 'hazard')).toMatchObject([{ op: 'removed', hazard: { id: 'wet' } }]);
    s.props.gate = { active: true };
    s.hazards.push(fire);
    roundStartRules(s, out, content);
    expect(s.hazards).toContain(fire);
  });
  it.each([8.999, 9, 9.001])('fog at %s m: both attack kinds and both detection paths', (dist) => {
    const { s, a, b, content, map, out } = setup('fog');
    const template = need(content.creatures[a.templateId]);
    template.senses = [{ sense: 'darkvision', range: { m: 18 } }];
    a.classes = [{ classId: 'wizard', level: 3 }];
    a.abilities.dex = 16;
    a.actions.push('fireBolt');
    arm(s, a.id, 'ranged', 'longbow');
    b.pos = v(a.pos.x, 0, a.pos.z + dist + 1);
    for (const action of ['rangedAttack', 'fireBolt']) {
      const r = applyCommand(s, { t: 'useAction', actor: a.id, action, targets: { entities: [b.id] } }, content, map);
      if (!r.ok) throw Error(JSON.stringify(r.reasons));
      expect(eventsOf(r.events, 'roll')[0]?.roll.mode).toBe(dist > 9 ? 'disadvantage' : 'normal');
    }
    expect(weatherAttackPenalty(s, content, a, 'meleeWeapon', dist)).toBe(false);
    b.pos.z = a.pos.z + dist;
    const hide = () => applyStatus(s, b.id, 'hidden', { sourceId: b.id, params: { stealthRoll: 1 } }, content, out);
    hide();
    expect(checkStealthPair(s, a, b, b.pos, content, map, out)).toBe(dist <= 9);
    hide();
    expect(revealBySearch(s, a.id, 99, content, map, out)).toEqual(dist <= 9 ? [b.id] : []);
    template.senses = [{ sense: 'blindsight', range: { m: 10 } }];
    expect(visionRangeOf(a, content, s)).toBe(10);
    expect(weatherAttackPenalty(s, content, a, 'rangedSpell', dist)).toBe(false);
    hide();
    expect(revealBySearch(s, a.id, 99, content, map, out)).toEqual([b.id]);
  });
  it('alternates living blossom recipients without adding to better temporary HP', () => {
    const { s, a, b, combat, content, map, out, tick } = setup('sakura');
    for (const e of combat.order) e.initiative = 10;
    openRound({ s, content, map, out });
    expect([a.hp.temp, b.hp.temp]).toEqual([3, 0]);
    a.hp.temp = 7;
    tick(2);
    tick(3);
    expect([a.hp.temp, b.hp.temp]).toEqual([7, 3]);
    expect(eventsOf(out, 'tempHp')).toHaveLength(2);
  });
  it('cycles storm anchors and interleaves a single volley with the lair; hit list is not frozen', () => {
    const { s, a, b, field, content, map, out, tick } = setup('storm');
    field.owner = b.id;
    tick(1);
    const w = need(field.warnings[0]);
    expect(w).toMatchObject({
      kind: 'storm',
      anchor: 'a',
      dueRound: 2,
      id: String(need(eventsOf(out, 'fieldWarning')[0]).seq),
    });
    expect(previewWarning(s, content, map, w).targets).toEqual(['a']);
    const pos = v(18, 0, 6);
    expect(previewWarning(s, content, map, w, { id: 'a', pos }).targets).toEqual([]);
    a.pos = pos;
    tick(2);
    expect(eventsOf(out, 'damage')).toHaveLength(0);
    expect(field.warnings[0]).toMatchObject({ kind: 'lair', dueRound: 3, pattern: 'one' });
    tick(3);
    expect(field.warnings).toMatchObject([{ kind: 'storm', anchor: 'z', dueRound: 4 }]);
    expect(eventsOf(out, 'fieldResolved').map((e) => e.kind)).toEqual(['storm', 'lair']);
    tick(4);
    expect(field.warnings.map((x) => x.pattern)).toEqual(['two', 'two']);
    b.fled = true;
    tick(5);
    expect(eventsOf(out, 'fieldCancelled')).toHaveLength(2);
    expect(field.warnings.map((x) => x.kind)).toEqual(['storm']);
  });
  it('merges overlapping fragments into one save and excludes the owner', () => {
    const { a, b, field, out, tick } = setup('clear');
    field.owner = b.id;
    b.pos = { ...a.pos };
    field.warnings = ['a', 'z'].map((anchor, i) => ({
      anchor,
      id: `${i + 1}`,
      kind: 'lair',
      owner: b.id,
      pattern: 'two',
      action: 'bolt',
      at: { ...a.pos, x: a.pos.x + i },
      dueRound: 2,
    }));
    tick(2);
    expect(eventsOf(out, 'fieldResolved')).toHaveLength(2);
    expect(eventsOf(out, 'roll').filter((e) => e.roll.kind === 'save')).toHaveLength(1);
    expect(eventsOf(out, 'damage').map((e) => e.target)).toEqual([a.id]);
  });
  it('resumes a real storm on its second target and schedules the next lair once', () => {
    const { content, map } = setup('storm');
    const a = fighter('a', 'duel.fighter', v(3.25, 0, 4.25));
    const c = fighter('c', 'duel.fighter', v(5.25, 0, 4.25), {
      reactions: ['luck'],
      resources: { superiorityDice: { current: 2, max: 2 } },
    });
    const boss = fighter('boss', 'duel.brute', v(14, 0, 12));
    const s = duelState(
      [boss, a, c],
      content,
      seedWhere([6, 6, 20, 20], ([, , a, b]) => !!a && a < 8 && !!b && b < 8),
    );
    content.reactions.luck = {
      ...need(content.reactions.precision),
      id: 'luck',
      if: {
        all: [
          { p: 'outcome', is: 'saveFailed' },
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
        ],
      },
      do: [{ e: 'adjustRoll', add: 20 }],
    };
    const combat = need(s.combat);
    combat.field = { weather: 'storm', owner: boss.id, usedRound: {}, last20: 0, warnings: [] };
    const out: GameEvent[] = [];
    roundStartRules(s, out, content);
    runOp(
      s,
      { t: 'field20', round: 1, continuation: { phase: 'afterHigh', round: 1, next: 'low', hops: 0 } },
      content,
      map,
      [],
      out,
    );
    combat.round = 2;
    const first = applyCommand(s, { t: 'endTurn', actor: boss.id }, content, map);
    if (!first.ok) throw Error(JSON.stringify(first.reasons));
    const prompt = need(first.state.pendingReaction);
    expect(prompt.who).toBe(c.id);
    expect(eventsOf(first.events, 'damage').map((e) => e.target)).toEqual([a.id]);
    expect(eventsOf(first.events, 'fieldResolved')).toHaveLength(1);
    const loaded: GameState = JSON.parse(JSON.stringify(first.state));
    expect(validEncounterState(loaded, content)).toBe(true);
    for (const accept of [false, true]) {
      const resume = (st: GameState) => applyCommand(st, { t: 'reaction', promptId: prompt.id, accept }, content, map);
      const result = resume(loaded);
      expect(result).toStrictEqual(resume(first.state));
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      expect(eventsOf(result.events, 'fieldResolved')).toHaveLength(0);
      expect(eventsOf(result.events, 'damage').map((e) => e.target)).toEqual([c.id]);
      expect(eventsOf(result.events, 'turnStarted')).toHaveLength(1);
      expect(result.state.combat?.field).toMatchObject({ last20: 2, warnings: [{ kind: 'lair', dueRound: 3 }] });
    }
  });
  it('drops a disabled volley and gives a recovered owner a new full warning', () => {
    const { b, field, out, tick } = setup('clear');
    field.owner = b.id;
    tick(1);
    b.statuses.push({ statusId: 'incapacitated', sourceId: b.id, id: 'stun', duration: 'permanent', appliedSeq: 0 });
    tick(2);
    expect(field.warnings).toHaveLength(0);
    expect(eventsOf(out, 'fieldCancelled')).toMatchObject([{ reason: 'inactive' }]);
    b.statuses = [];
    tick(3);
    expect(eventsOf(out, 'fieldResolved')).toHaveLength(0);
    expect(field.warnings[0]?.dueRound).toBe(4);
  });
  it('does not credit temp HP absorption, Death Ward or an anonymous environmental kill', () => {
    const { s, a, b, out, content } = setup('clear');
    b.hp.temp = 8;
    b.hp.current = 3;
    b.statuses.push({ statusId: 'deathWard', sourceId: b.id, id: 'ward', duration: 'permanent', appliedSeq: 0 });
    const hit = { source: a.id, amount: 8, crit: false, type: 'force' as const, parts: [] };
    applyDamage(s, b.id, hit, content, out);
    applyDamage(s, b.id, hit, content, out);
    expect(eventsOf(out, 'damage').map((e) => e.hpLost)).toEqual([0, 2]);
    expect(eventsOf(out, 'life')).toHaveLength(0);
    applyDamage(s, b.id, { amount: 2, crit: false, type: 'force', parts: [] }, content, out);
    expect(eventsOf(out, 'life')[0]?.state).toBe('dead');
    expect(eventsOf(out, 'life')[0]?.finisher).toBeUndefined();
  });
  it('links healing and the exact lethal component, not a trailing rider or a knockout', () => {
    const { s, a, b, field, out, content, tick } = setup('clear');
    field.owner = b.id;
    tick(1);
    b.hp.current = 2;
    applyHealing(s, b.id, 1, content, out, a.id);
    expect(eventsOf(out, 'healed')[0]?.source).toBe(a.id);
    applyDamageBatch(
      s,
      b.id,
      { source: a.id, crit: false, items: [1, 3, 1].map((amount) => ({ amount, type: 'force', parts: [] })) },
      content,
      out,
    );
    expect(eventsOf(out, 'life')[0]?.finisher).toEqual({
      source: a.id,
      damageSeq: eventsOf(out, 'damage')[1]?.seq,
      owner: true,
    });
    expect(field.warnings).toEqual([]);
    expect(eventsOf(out, 'fieldCancelled').length).toBeGreaterThan(0);
    applyDamage(s, a.id, { amount: a.hp.current, source: b.id, crit: false, type: 'force', parts: [] }, content, out);
    expect(eventsOf(out, 'life').at(-1)?.state).toBe('downed');
    expect(eventsOf(out, 'life').at(-1)?.finisher).toBeUndefined();
  });
});
