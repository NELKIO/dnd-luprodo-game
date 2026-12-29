import { BATTLE_ENEMIES, ENCOUNTER_PRESETS, loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { describe, expect, it } from 'vitest';
import {
  type BattleConfig,
  battleBudget,
  buildBattleScenario,
  chooseAiCommand,
  createArchetypeDraft,
  createTowerRun,
  matchHighLevelEnemies,
  mixedLevelRisk,
} from '../src';
import { applyWithAiReactions } from '../src/ai/brain';
import { towerFloorPlan } from '../src/tower/towerFloors';

const bundle = loadBundle(STAGE0_PACKS);
const heroes = ['classWizard', 'classFighter', 'classCleric', 'classRogue'] as const;
const expansion = ENCOUNTER_PRESETS.filter((p) => p.nameKey.startsWith('content.original.enc.')).flatMap(
  (p) => p.templateIds,
);
const pool = BATTLE_ENEMIES.map((e) => {
  const t = bundle.creatures[e.templateId];
  if (!t?.xp) throw Error(e.templateId);
  return { ...e, xp: t.xp, hp: t.hp.max, legendary: t.resources?.legendaryActions?.max ?? 0 };
});
function party(levels: number[]) {
  return heroes.slice(0, levels.length).map((id, i) => createArchetypeDraft(id, bundle, { level: levels[i] ?? 1 }));
}

describe('auto-match balance', () => {
  it('sums mixed-level allowances rather than rounding to a party level', () => {
    expect(battleBudget([3, 5, 8, 12])).toMatchObject({ low: 3850, moderate: 6375, high: 8300 });
    expect(battleBudget([14, 16, 18, 20])).toMatchObject({ low: 18100, moderate: 32400, high: 52200 });
  });
  it('spends the individual budgets on distinct role mixes across L1–20 and mixed parties', () => {
    const seen = new Set<string>();
    const combinations = [
      [3, 5, 8, 12],
      [14, 16, 18, 20],
    ];
    for (let level = 1; level <= 20; level++)
      for (const size of [1, 2, 3, 4]) combinations.push(Array(size).fill(level));
    const misses: string[] = [],
      repeats: string[] = [],
      mono: string[] = [];
    for (const levels of combinations) {
      const alpha = battleBudget(levels);
      const signatures = new Set<string>();
      for (let v = 0; v < 4; v++) {
        const team = matchHighLevelEnemies(pool, alpha, 6, null, v);
        const ids = team.map((e) => e.templateId);
        const xp = team.reduce((sum, e) => sum + e.xp, 0);
        const label = `${levels.join('/')} v${v}: ${ids.join(',')} (${xp}/${alpha.moderate})`;
        expect(team.length, label).toBeGreaterThan(0);
        expect(team.length, label).toBeLessThanOrEqual(6);
        expect(xp, label).toBeLessThanOrEqual(alpha.high);
        expect(xp, label).toBeGreaterThanOrEqual(alpha.low * 0.55);
        if (xp < alpha.moderate * 0.75 || xp > alpha.moderate * 1.05) misses.push(label);
        expect(new Set(ids).size, label).toBe(ids.length);
        if (team.length >= 3 && new Set(team.map((e) => e.role)).size < 2) mono.push(label);
        for (const id of ids) seen.add(id);
        signatures.add(ids.sort().join(','));
      }
      if (signatures.size < 4) repeats.push(`${levels}: ${[...signatures].join('; ')}`);
    }
    expect({ misses, repeats, mono, missing: expansion.filter((id) => !seen.has(id)) }).toEqual({
      misses: [],
      repeats: [],
      mono: [],
      missing: [],
    });
  });
  it('rotates affordable mythic and chrono leaders at variant zero, deterministically', () => {
    const alpha = battleBudget([18, 18, 18, 18]);
    const select = (seed: string) => matchHighLevelEnemies(pool, alpha, 6, null, 0, seed);
    const leaders = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const seed = `boss:${i}`;
      const team = select(seed);
      expect(team).toEqual(select(seed));
      expect(team.reduce((sum, e) => sum + e.xp, 0)).toBeLessThanOrEqual(alpha.moderate);
      if (team[0]) leaders.add(team[0].templateId);
    }
    expect(leaders).toContain('chronoArchon');
    expect(leaders.size).toBeGreaterThanOrEqual(5);
    expect(mixedLevelRisk([1, 1, 1, 20], { low: 6550, xp: 3100 })).toEqual({ min: 1, max: 20, belowLow: true });
    expect(mixedLevelRisk([18, 18], { low: 10000, xp: 13000 })).toBeUndefined();
  });
  it('offers every expansion enemy on deterministic Tower floors without legendary escorts', () => {
    const seen = new Set<string>();
    const run = createTowerRun({ party: party([3, 3, 3, 3]), seed: 'expansion' }, bundle);
    for (const startLevel of [3, 5, 7, 9, 11, 13, 16, 18, 20])
      for (let seed = 0; seed < 8; seed++)
        for (let floor = 1; floor <= 12; floor++) {
          const { foes } = towerFloorPlan({ ...run, startLevel, seed: `spire:${seed}` }, bundle, floor);
          for (const e of foes) seen.add(e.templateId);
          expect(foes.slice(1).some((e) => bundle.creatures[e.templateId]?.resources?.legendaryActions)).toBe(false);
        }
    expect(expansion.filter((id) => !seen.has(id))).toEqual([]);
  });
  it.each([3, 6, 11, 16, 20])(
    'finishes a live L%i AI battle without rejected commands',
    (level) => {
      const levels = heroes.map(() => level);
      const foes = matchHighLevelEnemies(pool, battleBudget(levels), 6, null, 0);
      const cfg: BattleConfig = {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: `calibration:${level}`,
        alpha: party(levels).map((draft, i) => ({
          slotId: `hero_${i}`,
          team: 'alpha',
          controller: 'ai',
          source: { kind: 'custom', draft },
        })),
        beta: foes.map(({ templateId }) => ({
          slotId: templateId,
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId },
        })),
      };
      const { state, content, map } = buildBattleScenario(cfg);
      expect(state.mode).toBe('combat');
      let s = state;
      let commands = 0;
      const damaged = new Set<string>();
      let outcome: string | undefined;
      let round = 0;
      while (s.combat && commands < 600) {
        round = s.combat.round;
        const cmd = chooseAiCommand(s, s.combat.turn.actorId, content, map);
        const result = applyWithAiReactions(s, cmd, content, map);
        if (!result.ok) throw Error(JSON.stringify({ cmd, reasons: result.reasons }));
        for (const e of result.events) {
          if (e.t === 'combatEnded') outcome = e.result;
          if (e.t === 'damage') damaged.add(e.target);
        }
        commands++;
        s = result.state;
      }
      const label = `L${level} ${foes.map((e) => e.templateId)}: ${outcome}, ${round} rounds, ${commands} commands`;
      expect(s.combat, label).toBeUndefined();
      expect(outcome, label).toBeDefined();
      expect(
        cfg.alpha.some((slot) => damaged.has(slot.slotId)),
        label,
      ).toBe(true);
      expect(
        cfg.beta.some((slot) => damaged.has(slot.slotId)),
        label,
      ).toBe(true);
    },
    120000,
  );
});
