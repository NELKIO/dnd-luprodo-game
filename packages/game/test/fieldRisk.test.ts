import { type GameEvent, type GameState, newTurnState, queries, runOp, type Warning } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, compareShots } from '../src';
import { fieldRisk } from '../src/ai/fieldRisk';
import { eyeRayVolleyValue } from '../src/ai/magic';
import { scoreCandidates } from '../src/ai/score';
import { fieldView } from '../src/client/fieldView';
import { analyze } from '../src/client/intent';
import { GAME_CLIENT_LOC } from '../src/client/loc';
import { attackPreview, rulesAdapter } from '../src/rulesAdapter';

function need<T>(value: T | undefined): T {
  if (!value) throw Error('missing fixture');
  return value;
}
function battle(templateId = 'stormTempestGiant') {
  const ctx = buildBattleScenario({
    arenaId: 'skyOrrery',
    mode: 'pve',
    preset: 'sakura',
    seed: 'w3-risk',
    field: { weather: 'storm', lair: templateId === 'stormTempestGiant' },
    alpha: [
      { slotId: 'scout', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } },
      { slotId: 'guard', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'bandit' } },
    ],
    beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId } }],
  });
  const { state: s, content } = ctx;
  const b = need(s.combat),
    field = need(b.field),
    scout = need(s.entities.scout),
    guard = need(s.entities.guard),
    boss = need(s.entities.boss);
  const start = { x: 22.25, y: 0, z: 17.25 };
  scout.pos = { ...start };
  guard.pos = { x: 17.25, y: 0, z: 16.25 };
  boss.pos = { x: 30.25, y: 0, z: 17.25 };
  for (const c of [scout, guard, boss]) c.statuses = [];
  const turn = (id: string) => {
    b.index = b.order.findIndex((e) => e.entityId === id);
    need(b.order[b.index]).initiative = 15;
    b.turn = newTurnState(s, id, content);
    b.turn.movementLeft = 9;
  };
  turn('scout');
  const warning: Warning = {
    id: '1',
    kind: 'storm',
    action: 'stormBolt',
    pattern: 'storm',
    anchor: 'rod2',
    at: start,
    dueRound: 2,
  };
  field.warnings = [warning];
  field.last20 = 1;
  const view = (state: GameState = s) => fieldView({ ...ctx, getState: () => state });
  return { ctx, s, scout, guard, boss, field, b, turn, warning, view };
}

describe('field forecasts, AI and real arena data', () => {
  it.each([
    ['floodedArchive', 'youngObsidianDragon', 'boilingLine', 'tornBinding'],
    ['skyOrrery', 'stormTempestGiant', 'meridianStrike', 'poles'],
    ['eclipseForge', 'imperialEclipseEmperor', 'blackBrand', 'whiteTemper'],
  ] as const)(
    'alternates both real patterns on %s and respects disabled anchors',
    (arenaId, templateId, large, small) => {
      const {
        state: s,
        content,
        map,
      } = buildBattleScenario({
        arenaId,
        mode: 'pve',
        preset: 'sakura',
        seed: 'w3-patterns',
        field: { weather: 'clear', lair: true },
        alpha: [
          { slotId: 'scout', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } },
        ],
        beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId } }],
      });
      const b = need(s.combat),
        field = need(b.field);
      const out: GameEvent[] = [];
      const tick = (round: number) => {
        b.round = round;
        runOp(
          s,
          { t: 'field20', round, continuation: { phase: 'afterHigh', round, next: 'low', hops: 0 } },
          content,
          map,
          [],
          out,
        );
        return field.warnings.map((w) => w.pattern);
      };
      expect(tick(1)).toEqual([large]);
      expect(tick(2)).toEqual([small, small]);
      expect(tick(3)).toEqual([large]);
      if (arenaId === 'eclipseForge') {
        need(s.props.quenchN).active = true;
        need(s.props.quenchS).active = true;
        expect(tick(4)).toEqual([large]);
        field.weather = 'sakura';
        b.round = 5;
        const vm = need(fieldView({ getState: () => s, content, map }));
        expect(vm.patches.filter((p) => p.active).map((p) => p.id)).toEqual(['petalsN']);
        expect(vm.patches.filter((p) => p.next).map((p) => p.id)).toEqual(['petalsS']);
      }
    },
  );
  it('uses the initiative boundary and offers legal escape endpoints without penalising a giant', () => {
    const { ctx, s, scout, boss, turn, warning, b } = battle();
    b.turn.actionUsed = 1;
    b.turn.bonusUsed = true;
    b.turn.attacksLeft = 0;
    const before = JSON.stringify(s);
    expect(fieldRisk(s, scout, ctx)).toBeGreaterThan(0);
    const ranked = scoreCandidates(s, scout.id, ctx.content, ctx.map);
    const retreat = ranked.find((c) => c.tag === 'field:escape');
    if (retreat?.cmd.t !== 'moveTo') throw Error('missing escape');
    expect(fieldRisk(s, scout, ctx, retreat.cmd.dest)).toBe(0);
    expect(ranked.find((c) => c.cmd.t === 'endTurn')?.score).toBeLessThan(0);
    expect(JSON.stringify(s)).toBe(before);
    need(b.order[b.index]).initiative = 20;
    expect(fieldRisk(s, scout, ctx)).toBe(0);
    turn(boss.id);
    warning.at = { ...boss.pos };
    expect(fieldRisk(s, boss, ctx)).toBe(0);
    expect(scoreCandidates(s, boss.id, ctx.content, ctx.map).some((c) => c.tag === 'field:escape')).toBe(false);
  });
  it('warns only about a path endpoint, and approaches a distant relay without auto-use', () => {
    const { ctx, s, scout, warning } = battle();
    const input = { s, actor: scout.id, ctx: { ...ctx, adapter: rulesAdapter }, mode: { kind: 'select' as const } };
    scout.pos = { ...warning.at, x: warning.at.x - 3 };
    const path = (x: number) => analyze({ ...input, pick: { point: { ...warning.at, x } } });
    const through = path(warning.at.x + 3);
    expect(through.click[0]?.t).toBe('moveTo');
    expect(through.hover?.warnings).toHaveLength(0);
    expect(path(warning.at.x).hover?.warnings).toMatchObject([{ kind: 'hazard', text: { key: 'ui.field.warning' } }]);
    const pad = need(ctx.map.def.props.find((p) => p.id === 'relayNW'));
    scout.pos = { ...pad.pos, x: pad.pos.x + 3 };
    const interact = () => analyze({ ...input, pick: { prop: pad.id } });
    expect(interact().click).toMatchObject([{ t: 'moveTo' }]);
    scout.pos = { ...pad.pos };
    expect(interact().click).toMatchObject([{ t: 'interact', verb: 'use' }]);
  });
  it('evaluates a relay without leaking hidden targets or consuming the bonus', () => {
    const { ctx, s, scout, guard, warning, view, b } = battle();
    const pad = need(ctx.map.def.props.find((p) => p.id === 'relayNW'));
    scout.pos = { ...pad.pos };
    warning.at = { ...scout.pos };
    guard.pos = { ...pad.pos, x: pad.pos.x + 1 };
    guard.statuses.push({ statusId: 'hidden', duration: 'permanent', id: 'h', appliedSeq: 0, sourceId: guard.id });
    const vm = need(view());
    expect(vm.next20).toBe(2);
    expect(vm.warnings[0]?.targets).toEqual(['scout']);
    expect(vm.warnings[0]?.radius).toBe(1.5);
    expect(vm.devices.find((d) => d.prop === pad.id)?.exit).toBeDefined();
    expect(scoreCandidates(s, scout.id, ctx.content, ctx.map).some((c) => c.tag === 'field:relay')).toBe(true);
    expect(b.turn.bonusUsed).toBe(false);
    for (const loc of Object.values(GAME_CLIENT_LOC))
      for (const [k, v] of Object.entries(loc)) if (k.startsWith('ui.field.')) expect(v).not.toMatch(/\bft\b|фт/i);
  });
  it('shares the fog penalty with shot comparison and clears it at exactly nine metres', () => {
    const { ctx, s, scout, boss, field } = battle();
    field.weather = 'fog';
    field.warnings = [];
    const bow = need(ctx.content.actions.rangedAttack);
    const preview = () => need(attackPreview(s, scout, boss, bow, ctx));
    boss.pos.x = scout.pos.x + 11;
    const clear = preview();
    expect(clear.fog).toBe(false);
    boss.pos.x += 0.001;
    const fog = preview();
    expect(fog.fog).toBe(true);
    expect(fog.chance).toBeLessThan(clear.chance);
    expect(compareShots(s, scout.id, { action: bow.id }, boss.id, ctx.content, ctx.map).currentChance).toBe(fog.chance);
  });
  it('values the actual three eye rays against each target and spends LR only once per failure', () => {
    const { ctx, s, scout, guard, boss, turn } = battle('starspawnBeholder');
    turn(boss.id);
    const { content, map } = ctx;
    const template = need(content.creatures[guard.templateId]);
    content.creatures[guard.templateId] = {
      ...template,
      immunities: ['force', 'necrotic'],
      conditionImmunities: ['paralyzed'],
    };
    const expected = eyeRayVolleyValue(s, boss, scout, content);
    const con = queries.saveFailureChance(s, scout.id, content, 'con', 17);
    const dex = queries.saveFailureChance(s, scout.id, content, 'dex', 17);
    expect(expected.damage).toBeCloseTo(36 * con + 45 * (con + (1 - con) * dex));
    expect(expected.control).toBeCloseTo(28 * con);
    expect(eyeRayVolleyValue(s, boss, guard, content)).toEqual({ damage: 0, control: 0 });
    const volleys = scoreCandidates(s, boss.id, content, map).filter((c) => c.tag.startsWith('off:eyeRayVolley:'));
    expect(volleys.map((c) => c.tag)).toEqual(['off:eyeRayVolley:scout']);
    scout.resources.legendaryResistance = { current: 1, max: 1 };
    const reduced = eyeRayVolleyValue(s, boss, scout, content);
    expect(reduced.control).toBe(0);
    expect(reduced.damage).toBeLessThan(expected.damage);
    expect(reduced.damage).toBeGreaterThan(0);
    scout.resources.legendaryResistance = { current: 3, max: 3 };
    expect(eyeRayVolleyValue(s, boss, scout, content).damage).toBe(0);
  });
});
