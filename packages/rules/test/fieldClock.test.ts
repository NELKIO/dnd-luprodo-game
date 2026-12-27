import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyStatus,
  checkCombatEnd,
  collectModifiers,
  compileMap,
  emit,
  endTurn,
  evaluateCondition,
  type GameEvent,
  openRound,
  registerEncounterHandlers,
  sharedTurnGroup,
  startCombat,
  switchTurnActor,
  withShadowSight,
} from '../src';
import { insertSummon } from '../src/combat/summons';
import { obscured } from '../src/conditions/predicates';
import { duelContent, duelState, eventsOf, fighter, slots, v } from './fixtures/duel';
import { makeMapDef } from './fixtures/miniMap';

function need<T>(x: T | undefined): T {
  if (x === undefined) throw Error('missing fixture');
  return x;
}
function battle(scores: number[]) {
  const content = duelContent();
  const map = compileMap(
    makeMapDef({
      id: 'test',
      brushes: [],
      field: { weather: 'sakura', allowed: ['sakura', 'rain'], anchors: [], patches: [], devices: [] },
    }),
  );
  content.maps.test = map.def;
  const roster = scores.map((_, i) =>
    fighter(String(i), i === scores.length - 1 ? 'duel.brute' : 'duel.fighter', v(2 + i * 1.5, 0, 2)),
  );
  const s = duelState(roster, content);
  const b = need(s.combat);
  for (const [i, e] of b.order.entries()) e.initiative = need(scores[i]);
  b.field = { weather: 'sakura', last20: 0, warnings: [], usedRound: {} };
  const out: GameEvent[] = [];
  const d = { s, content, map, out };
  registerEncounterHandlers(content, {
    resolveField20(state, _, events) {
      emit(state, events, { t: 'flag', key: 'tick', value: need(state.combat).round });
    },
  });
  const end = () => endTurn(d, b.turn.actorId);
  const trace = () =>
    out
      .map((e) => {
        switch (e.t) {
          case 'turnStarted':
            return `+${e.actor}`;
          case 'turnEnded':
            return `-${e.actor}`;
          case 'roundStarted':
            return `R${e.round}`;
          case 'flag':
            return e.key === 'tick' ? `20:${e.value}` : '';
          default:
            return '';
        }
      })
      .filter(Boolean)
      .join(' ');
  return { d, b, end, trace };
}

describe('initiative 20 is a boundary, not a creature', () => {
  it.each([
    { scores: [23, 20, 20, 17], trace: 'R1 +0 -0 +1 -1 +2 -2 20:1 +3 -3 R2 +0' },
    { scores: [18, 9], trace: 'R1 20:1 +0 -0 +1 -1 R2 20:2 +0' },
    { scores: [24, 21], trace: 'R1 +0 -0 +1 -1 20:1 R2 +0' },
  ])('passes 20 exactly once on $scores', ({ scores, trace }) => {
    const f = battle(scores);
    openRound(f.d);
    for (const _ of scores) f.end();
    expect(f.trace()).toBe(trace);
    expect(eventsOf(f.d.out, 'legendaryAction')).toEqual([]);
    expect(f.b.order.map((e) => e.initiative)).toEqual(scores);
  });
  it('splits shared turns before skipping dead entries and keeps device economy on switch', () => {
    const { d, b, end, trace } = battle([23, 20, 19, 17, 5]);
    need(d.s.entities[2]).life.state = 'dead';
    openRound(d);
    b.turn.deviceUsed = true;
    expect(sharedTurnGroup(d.s)).toEqual(['0', '1']);
    switchTurnActor(d, '1');
    expect(b.turn.deviceUsed).toBeUndefined();
    expect(applyCommand(d.s, { t: 'switchTurnActor', actor: '3' }, d.content, d.map).ok).toBe(false);
    end();
    expect(b.turn.deviceUsed).toBe(true);
    end();
    expect(trace()).toBe('R1 +0 +1 -1 +0 -0 20:1 +3');
    expect(sharedTurnGroup(d.s)).toEqual(['3']);
  });
  it('does not split for passive weather or legacy battles', () => {
    const { d, b } = battle([23, 17, 5]);
    need(b.field).weather = 'rain';
    expect(sharedTurnGroup(d.s)).toEqual(['0', '1']);
    delete b.field;
    expect(sharedTurnGroup(d.s)).toEqual(['0', '1']);
    switchTurnActor(d, '1');
    expect(b.turn.actorId).toBe('1');
  });
  it('includes a late summon tied at exactly 20', () => {
    const { d, b, end, trace } = battle([20, 12]);
    openRound(d);
    const pet = fighter('pet', 'duel.wolf', v(5, 0, 5), {
      summon: { ownerId: '0', sourceAction: 'test' },
      faction: 'party',
    });
    d.s.entities.pet = pet;
    insertSummon(b, pet);
    end();
    end();
    expect(trace()).toBe('R1 +0 -0 +pet -pet 20:1 +1');
  });
  it('crosses dead low and high halves even when no actor remains in one half', () => {
    const a = battle([23, 20, 17]);
    need(a.d.s.entities[2]).life.state = 'dead';
    need(a.d.s.entities[1]).faction = 'hostile';
    openRound(a.d);
    a.end();
    a.end();
    expect(a.trace()).toBe('R1 +0 -0 +1 -1 20:1 R2 +0');
    const b = battle([23, 17, 9]);
    need(b.d.s.entities[0]).life.state = 'dead';
    openRound(b.d);
    b.end();
    b.end();
    expect(b.trace()).toBe('R1 20:1 +1 -1 +2 -2 R2 20:2 +1');
  });
  it('spends a real legendary action only on turnEnd, never on the adjacent field tick', () => {
    const { d, end, trace } = battle([20, 17]);
    const boss = need(d.s.entities[1]);
    boss.templateId = 'stormTempestGiant';
    d.content.creatures[boss.templateId] = { ...need(d.content.creatures['duel.brute']), id: boss.templateId };
    boss.resources.legendaryActions = { current: 3, max: 3 };
    boss.actions.push('tempestGreatsword');
    d.content.actions.tempestGreatsword = {
      ...need(d.content.actions.bite),
      id: 'tempestGreatsword',
      resolution: { kind: 'auto' },
      outcomes: {},
    };
    openRound(d);
    end();
    expect(trace()).toBe('R1 +0 -0 20:1 +1');
    expect(eventsOf(d.out, 'legendaryAction')).toMatchObject([{ who: '1', actionId: 'tempestGreatsword' }]);
    expect(eventsOf(d.out, 'resource').filter((e) => e.res === 'legendaryActions' && e.delta < 0)).toHaveLength(1);
  });
  it('does not activate a candidate killed by the boundary', () => {
    const { d, end, trace } = battle([20, 17, 10]);
    registerEncounterHandlers(d.content, {
      resolveField20(s) {
        need(s.entities[1]).life.state = 'dead';
      },
    });
    openRound(d);
    end();
    expect(trace()).toBe('R1 +0 -0 +2');
    expect(d.s.combat?.field?.last20).toBe(1);
  });
  it('opens the first round once after an initiative decision, not inside the paused op', () => {
    const { d } = battle([18, 9]);
    const { s, content, out, map } = d;
    delete s.combat;
    s.mode = 'exploration';
    const hero = need(s.entities[0]);
    hero.features = ['uncannyMetabolism'];
    hero.resources.focus = { current: 0, max: 2 };
    hero.classes = [{ classId: 'monk', level: 2 }];
    startCombat(s, { participants: ['0', '1'], field: { weather: 'sakura' } }, content, out, map);
    expect(out.map((e) => e.t)).toEqual(['reactionPrompt']);
    const r = applyCommand(
      JSON.parse(JSON.stringify(s)),
      { t: 'reaction', promptId: need(s.pendingReaction).id, accept: false },
      content,
      map,
    );
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    for (const t of ['combatStarted', 'fieldStarted', 'roundStarted', 'turnStarted'] as const)
      expect(eventsOf(r.events, t)).toHaveLength(1);
    expect(r.state.combat?.field?.weather).toBe('sakura');
  });
  it.each(['victory', 'defeat', 'fled'] as const)(
    'queues only the scenario victory, not an open prompt: %s',
    (result) => {
      const { d, b } = battle([20, 9]);
      d.s.scenarioId = 'story';
      d.content.scenarios.story = {
        id: 'story',
        mapId: 'test',
        party: [],
        npcs: [],
        dialogues: ['talk'],
        encounters: { fight: { spawnIds: ['1'], afterVictory: { dialogue: 'talk' } } },
      };
      b.encounterId = 'fight';
      if (result === 'fled') need(d.s.entities[0]).fled = true;
      else need(d.s.entities[result === 'victory' ? 1 : 0]).life.state = 'dead';
      d.s.pendingReaction = { id: 'rp1', who: '0', reaction: 'luck', trigger: {}, window: 'afterRoll' };
      expect(checkCombatEnd(d)).toBe(false);
      expect(d.s.flags['w3.afterVictory']).toBeUndefined();
      delete d.s.pendingReaction;
      expect(checkCombatEnd(d)).toBe(true);
      expect(checkCombatEnd(d)).toBe(false);
      expect(d.s.flags['w3.afterVictory']).toBe(result === 'victory' ? 'fight' : undefined);
      expect(eventsOf(d.out, 'flag').filter((e) => e.key === 'w3.afterVictory')).toHaveLength(
        result === 'victory' ? 1 : 0,
      );
    },
  );
});

describe('field contracts', () => {
  it('compares flags without truthiness or type coercion', () => {
    const {
      d: { s: state, content },
    } = battle([20, 9]);
    const check = (value: string | number | boolean) =>
      evaluateCondition({ p: 'flagEquals', flag: 'heard', value }, { state, content, roles: {} }, 'explain').ok;
    expect(check(false)).toBe(false);
    state.flags.heard = false;
    expect(check(false)).toBe(true);
    expect(check(0)).toBe(false);
    expect(check('false')).toBe(false);
  });
  it('marks only paid, successful high spell declarations', () => {
    const {
      d: { s, content, map },
    } = battle([20, 9]);
    const caster = need(s.entities[0]);
    caster.actions.push('grease');
    slots(caster, [0, 0, 0, 1, 1]);
    for (const slotLevel of [4, 5]) {
      const r = applyCommand(
        s,
        { t: 'useAction', actor: '0', action: 'grease', slotLevel, targets: { point: v(7, 0, 7) } },
        content,
        map,
      );
      if (!r.ok) throw Error(JSON.stringify(r.reasons));
      const committed = eventsOf(r.events, 'castCommitted');
      expect(committed).toHaveLength(slotLevel === 5 ? 1 : 0);
      if (slotLevel === 5) {
        expect(committed[0]).toMatchObject({
          level: 5,
          action: 'grease',
          declaredSeq: eventsOf(r.events, 'actionDeclared')[0]?.seq,
        });
        expect(need(committed[0]).seq).toBeGreaterThan(need(eventsOf(r.events, 'resource')[0]).seq);
      }
    }
  });
  it('only the caster sees through their Shadow Arts, not ordinary Darkness; the area remains dark for stealth', () => {
    const {
      d: { s, content, map, out },
    } = battle([20, 17, 9]);
    const monk = need(s.entities[0]);
    const other = need(s.entities[1]);
    const enemy = need(s.entities[2]);
    monk.actions.push('shadowDarkness', 'bite');
    other.actions.push('shadowDarkness');
    content.hazards.darkness = {
      ...need(content.hazards.grease),
      id: 'darkness',
      blocksSight: true,
      magicalDarkness: true,
      modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }],
    };
    content.statuses.darknessObscured = {
      ...need(content.statuses.prone),
      id: 'darknessObscured',
      modifiers: [
        {
          m: 'rollMode',
          on: { roll: 'attack', side: 'by' },
          mode: 'disadvantage',
          when: { p: 'inHazard', who: 'self', hazard: 'darkness' },
        },
      ],
    };
    content.actions.shadowDarkness = {
      ...need(content.actions.dash),
      id: 'shadowDarkness',
      economy: 'bonus',
      targeting: { type: 'point', range: { m: 18 } },
      outcomes: { once: [{ e: 'hazard', op: 'create', hazard: 'darkness', at: 'point', radius: { m: 4.5 } }] },
    };
    const r = applyCommand(
      s,
      { t: 'useAction', actor: monk.id, action: 'shadowDarkness', targets: { point: monk.pos } },
      content,
      map,
    );
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    const state = r.state;
    const preview = withShadowSight(content);
    expect(eventsOf(r.events, 'hazard')[0]?.hazard.ownerShadowSight).toBe(true);
    for (const c of [monk, other, enemy]) {
      applyStatus(state, c.id, 'darknessObscured', { sourceId: monk.id, duration: { rounds: 1 } }, content, out);
      expect(obscured(state, content, c, v(7, 0, 2), 5)).toBe(c !== monk);
      const mods = collectModifiers(state, c.id, preview);
      for (const id of ['darkness', 'darknessObscured']) expect(mods.some((m) => m.source.id === id)).toBe(c !== monk);
    }
    expect(
      evaluateCondition(
        { p: 'inHazard', who: 'self', hazard: 'darkness' },
        { state, content, roles: { self: monk.id } },
        'fast',
      ).ok,
    ).toBe(true);
    const attack = () => {
      const a = applyCommand(
        state,
        { t: 'useAction', actor: monk.id, action: 'bite', targets: { entities: [other.id] } },
        content,
        map,
      );
      if (!a.ok) throw Error(JSON.stringify(a.reasons));
      return eventsOf(a.events, 'roll')[0]?.roll.mode;
    };
    expect(attack()).toBe('advantage');
    delete need(state.hazards[0]).ownerShadowSight;
    expect(attack()).toBe('normal');
    expect(obscured(state, content, monk, v(7, 0, 2), 5)).toBe(true);
    expect(collectModifiers(state, monk.id, preview).some((m) => m.source.id === 'darknessObscured')).toBe(true);
  });
});
