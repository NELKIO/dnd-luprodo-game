import { BATTLE_ARENAS } from '@luprodo/content';
import { canLand, findPath, flatDistance, footprintRadius, type MapDef } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { type BattleConfig, buildBattleScenario, type CombatantSlot, validateBattlePlacement } from '../src';

const wyrm = 'ancientMagmaWyrm';
function team(side: 'alpha' | 'beta', templates: string[]): CombatantSlot[] {
  return templates.map((templateId, index) => ({
    slotId: `${side}_${index + 1}`,
    controller: 'ai',
    team: side,
    source: { kind: 'template', templateId },
  }));
}
function config(arenaId: string, heroes: string[], enemies: string[]): BattleConfig {
  return {
    arenaId,
    preset: 'sakura',
    mode: 'pve',
    seed: `huge-spawn-${arenaId}`,
    alpha: team('alpha', heroes),
    beta: team('beta', enemies),
  };
}
function narrowMap(): MapDef {
  return {
    id: 'custom_narrow',
    name: 'Narrow',
    cell: 0.5,
    size: { w: 9, d: 9 },
    lighting: { timeOfDay: 'day' },
    props: [],
    zones: [],
    brushes: [
      { id: 'south', kind: 'wall', material: 'stone', min: { x: 0, y: 0, z: 0 }, max: { x: 9, y: 3, z: 3 } },
      { id: 'north', kind: 'wall', material: 'stone', min: { x: 0, y: 0, z: 4.5 }, max: { x: 9, y: 3, z: 9 } },
    ],
    spawns: [
      { id: 'teamA_1', entityTemplate: 'kairen', pos: { x: 2.25, y: 0, z: 3.75 }, faction: 'party', facing: 0 },
      { id: 'teamB_1', entityTemplate: 'wolf', pos: { x: 6.75, y: 0, z: 3.75 }, faction: 'hostile', facing: 0 },
    ],
  };
}

describe('Battle placement preflight', () => {
  it.each(BATTLE_ARENAS.map((a) => a.id))(
    '%s: every Huge slot has a legal footprint and approach to the party',
    (arena) => {
      const cfg = config(arena, ['kairen', 'ilvera', 'tamir', 'pim'], Array(6).fill(wyrm));
      expect(validateBattlePlacement(cfg)).toEqual({ ok: true, errors: [] });
      const { state, map } = buildBattleScenario(cfg);
      for (const { slotId } of cfg.beta) {
        const boss = state.entities[slotId];
        expect.assert(boss);
        if (arena === 'trialCourtyard' && slotId === 'beta_5') expect(boss.pos.y).toBe(0);
        const radius = footprintRadius(boss.size);
        expect(radius).toBe(1.5);
        expect(canLand(map, boss.pos, radius)).toBe(true);
        for (const other of Object.values(state.entities)) {
          if (other !== boss)
            expect(flatDistance(boss.pos, other.pos)).toBeGreaterThanOrEqual(radius + footprintRadius(other.size));
        }
        const approaches = [
          [2.5, 0],
          [-2.5, 0],
          [0, 2.5],
          [0, -2.5],
          [2, 2],
          [-2, 2],
          [2, -2],
          [-2, -2],
        ] as const;
        expect(
          cfg.alpha.some(({ slotId: heroId }) => {
            const hero = state.entities[heroId];
            expect.assert(hero);
            return approaches.some(([dx, dz]) =>
              findPath(map, boss.pos, { x: hero.pos.x + dx, y: hero.pos.y, z: hero.pos.z + dz }, { radius }),
            );
          }),
          slotId,
        ).toBe(true);
      }
    },
  );

  it('keeps the original gallery defender if its footprint fits the stairs', () => {
    const cfg = config('trialCourtyard', ['kairen'], Array(5).fill('goblinArcher'));
    expect(buildBattleScenario(cfg).state.entities.beta_5?.pos.y).toBe(3);
  });

  it('keeps narrow editor maps legal for small teams, fails by slot and invalidates after edits', () => {
    const map = narrowMap();
    const cfg = config(map.id, ['kairen'], ['wolf']);
    expect(validateBattlePlacement(cfg, map).ok).toBe(true);
    expect(() => buildBattleScenario(cfg, undefined, map)).not.toThrow();
    cfg.beta = team('beta', ['wolf', wyrm]);
    const error = { ok: false, errors: [{ field: 'beta.1', code: 'noWalkableSpawn' }] };
    const first = validateBattlePlacement(cfg, map);
    expect(first).toEqual(error);
    first.errors.length = 0;
    expect(validateBattlePlacement(structuredClone(cfg), structuredClone(map))).toEqual(error);
    expect(() => buildBattleScenario(cfg, undefined, map)).toThrow('battle.noWalkableSpawn: beta.1');
    map.brushes.length = 0;
    expect(validateBattlePlacement(cfg, map).ok).toBe(true);
    expect(() => buildBattleScenario(cfg, undefined, map)).not.toThrow();
  });

  it('relocates a boss off a stranded island instead of trusting a Medium-only route', () => {
    const map = narrowMap();
    map.size.w = 15;
    for (const wall of map.brushes) {
      wall.min.x = 6;
      wall.max.x = 10;
    }
    const beta = map.spawns[1];
    expect.assert(beta);
    beta.pos.x = 12.25;
    const cfg = config(map.id, ['kairen'], [wyrm]);
    expect(validateBattlePlacement(cfg, map).ok).toBe(true);
    const { state, map: compiled } = buildBattleScenario(cfg, undefined, map);
    const boss = state.entities.beta_1;
    expect.assert(boss);
    expect(boss.pos.x).toBeLessThan(6);
    expect(canLand(compiled, beta.pos, 1.5)).toBe(true);
    expect(findPath(compiled, beta.pos, boss.pos, { radius: 0.5 })).not.toBeNull();
    expect(findPath(compiled, beta.pos, boss.pos, { radius: 1.5 })).toBeNull();
  });

  it('rejects a Huge creature whose only legal footprint is beyond a narrow passage', () => {
    for (const side of ['alpha', 'beta'] as const) {
      const map = narrowMap();
      for (const wall of map.brushes) wall.max.x = 5;
      if (side === 'alpha') map.spawns = map.spawns.map((s) => ({ ...s, pos: { ...s.pos, x: 9 - s.pos.x } }));
      const cfg = side === 'beta' ? config(map.id, ['kairen'], [wyrm]) : config(map.id, [wyrm], ['kairen']);
      expect(validateBattlePlacement(cfg, map)).toEqual({
        ok: false,
        errors: [{ field: `${side}.0`, code: 'noWalkableSpawn' }],
      });
    }
  });
});
