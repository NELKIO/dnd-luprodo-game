import { BATTLE_ENEMIES, ENCOUNTER_PRESETS, loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { canLand, findPath, footprintRadius, type GameEvent, isGameState, turnEndRules } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  type BattleConfig,
  buildBattleScenario,
  type CombatantSlot,
  createBattleSession,
  DEFAULT_APPEARANCE,
  validateBattleConfig,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const arenas = ['floodedArchive', 'skyOrrery', 'eclipseForge'];
function slot(templateId: string, slotId: string, team: 'alpha' | 'beta' = 'beta'): CombatantSlot {
  return { slotId, team, controller: team === 'beta' ? 'ai' : 'p1', source: { kind: 'template', templateId } };
}
function config(arenaId: string, leader = bundle.maps[arenaId]?.field?.lair?.ownerTemplate ?? 'wolf'): BattleConfig {
  return {
    arenaId,
    seed: 'field-sim',
    preset: 'sakura',
    mode: 'pve',
    alpha: [slot('kairen', 'a', 'alpha')],
    beta: [slot(leader, 'b')],
  };
}

describe('Battle field setup', () => {
  it.each(arenas)('%s keeps map defaults, opt-in ownership and deterministic JSON replay', (arenaId) => {
    const base = config(arenaId);
    const arena = bundle.maps[arenaId];
    const spawns = structuredClone(arena?.spawns);
    expect(buildBattleScenario(base).state.combat?.field).toMatchObject({ weather: arena?.field?.weather });
    const input: BattleConfig = {
      ...base,
      mode: 'coop',
      field: { weather: 'clear', lair: true },
      beta: base.beta.map((s) => ({ ...s, displayName: 'Keeper' })),
    };
    const built = buildBattleScenario(input);
    expect(built.state.combat?.field).toMatchObject({ weather: 'clear', owner: 'b' });
    expect(built.events.filter((e) => e.t === 'fieldStarted')).toMatchObject([{ weather: 'clear', owner: 'b' }]);
    expect(built.content.maps[arenaId]).toBe(built.map.def);
    expect(built.content.maps[arenaId]?.spawns.map((s) => s.id)).toEqual(['a', 'b']);
    expect(bundle.maps[arenaId]?.spawns).toEqual(spawns);
    expect(isGameState(built.state)).toBe(true);
    const session = createBattleSession(JSON.parse(JSON.stringify(input)), { autoAi: false });
    try {
      expect(session.getState().combat?.field).toEqual(built.state.combat?.field);
    } finally {
      session.dispose();
    }
    const without = buildBattleScenario({ ...input, field: { lair: false } });
    expect(without.state.combat?.field?.owner).toBeUndefined();
  });
  it('only assigns the first matching hostile AI slot, never a display name or a human', () => {
    const cfg = config('skyOrrery');
    cfg.field = { lair: true };
    const giant = 'stormTempestGiant';
    cfg.beta = [
      { ...slot('wolf', 'decoy'), displayName: giant },
      { ...slot(giant, 'human'), controller: 'p2' },
    ];
    expect(buildBattleScenario(cfg).state.combat?.field?.owner).toBeUndefined();
    cfg.beta.push({ ...slot(giant, 'z'), appearance: { ...DEFAULT_APPEARANCE } }, slot(giant, 'first'));
    expect(buildBattleScenario(cfg).state.combat?.field?.owner).toBe('z');
  });
  it('rejects invalid overrides, injected owner ids and PvP lairs; symmetric weather stays legal', () => {
    const base = config('skyOrrery');
    for (const field of [{ weather: 'eclipse' }, { weather: 'bogus' }, { lair: 'true' }, { owner: 'b' }, null, []]) {
      const invalid = { ...base, field } as BattleConfig;
      expect(validateBattleConfig(invalid, bundle).ok).toBe(false);
      expect(() => buildBattleScenario(invalid)).toThrow('battle.invalidConfig');
    }
    expect(validateBattleConfig({ ...base, mode: 'pvp', field: { lair: true } }, bundle).ok).toBe(false);
    expect(buildBattleScenario({ ...base, mode: 'pvp', field: { weather: 'fog' } }).state.combat?.field).toMatchObject({
      weather: 'fog',
    });
    const old = config('academyHall');
    expect(validateBattleConfig({ ...old, field: { weather: 'storm' } }, bundle).ok).toBe(false);
    expect(buildBattleScenario(old).state.combat?.field).toBeUndefined();
  });
  it('preserves the original template and legendary pools on display or appearance overrides', () => {
    const bosses = BATTLE_ENEMIES.filter((e) => bundle.creatures[e.templateId]?.resources?.legendaryActions);
    expect(bosses.length).toBeGreaterThanOrEqual(13);
    for (const { templateId } of bosses) {
      const actions = new Set<string>();
      for (const override of [{}, { displayName: 'Echo' }, { appearance: { ...DEFAULT_APPEARANCE } }]) {
        const cfg = config('academyHall', templateId);
        cfg.beta = [{ ...slot(templateId, 'boss'), ...override }];
        const { state, content } = buildBattleScenario(cfg);
        const boss = state.entities.boss;
        expect.assert(boss);
        if (Object.keys(override).length)
          expect(content.creatures[boss.templateId]?.tags).toContain(`sourceTemplate:${templateId}`);
        else expect(boss.templateId).toBe(templateId);
        expect(boss.resources.legendaryActions?.max).toBe(
          bundle.creatures[templateId]?.resources?.legendaryActions?.max,
        );
        const hero = state.entities.a;
        expect.assert(hero);
        hero.pos = { ...boss.pos, x: boss.pos.x + footprintRadius(boss.size) + footprintRadius(hero.size) + 0.5 };
        const events: GameEvent[] = [];
        turnEndRules(state, hero.id, content, undefined, events);
        const action = events.find((e) => e.t === 'legendaryAction');
        expect.assert(action, templateId);
        expect(action.who).toBe(boss.id);
        actions.add(action.actionId);
      }
      expect(actions.size, templateId).toBe(1);
    }
  });
  it.each(arenas)('%s: full 4×6 and a Huge leader have valid paths from the actual simulator spawns', (arenaId) => {
    const cfg = config(arenaId, 'stormTempestGiant');
    cfg.alpha = ['kairen', 'ilvera', 'tamir', 'pim'].map((id, i) => slot(id, `a${i}`, 'alpha'));
    cfg.beta.push(...Array.from({ length: 5 }, (_, i) => slot('royalGuard', `b${i}`)));
    const { state, map } = buildBattleScenario(cfg);
    const hero = state.entities.a0;
    expect.assert(hero);
    expect(Object.keys(state.entities)).toHaveLength(10);
    for (const c of Object.values(state.entities)) {
      const radius = footprintRadius(c.size);
      expect(canLand(map, c.pos, radius)).toBe(true);
      expect(findPath(map, c.pos, hero.pos, { radius })).not.toBeNull();
    }
  });
  it.each(['astralBridge', 'academyHall', 'caravanAmbush'])(
    '%s: Huge is not stranded by railings, gallery or wagons',
    (arenaId) => {
      const cfg = config(arenaId, 'stormTempestGiant');
      if (arenaId === 'academyHall') cfg.beta.unshift(...Array.from({ length: 4 }, (_, i) => slot('bandit', `m${i}`)));
      const { state, map } = buildBattleScenario(cfg);
      const b = state.entities.b,
        a = state.entities.a;
      expect.assert(b && a);
      if (arenaId === 'academyHall') expect(b.pos).toEqual({ x: 4.25, y: 3, z: 31.75 });
      if (arenaId === 'caravanAmbush') expect(b.pos).toEqual({ x: 21.75, y: 0, z: 14.25 });
      expect(findPath(map, b.pos, a.pos, { radius: 1.5 })).not.toBeNull();
    },
  );
  it('keeps all six Huge slots connected on the bridge without moving ordinary tower defenders', () => {
    const cfg = config('astralBridge');
    for (const id of ['stormTempestGiant', 'goblinArcher']) {
      cfg.beta = Array.from({ length: 6 }, (_, i) => slot(id, `b${i}`));
      const { state, map } = buildBattleScenario(cfg);
      const a = state.entities.a;
      expect.assert(a);
      for (const [i, slot] of cfg.beta.entries()) {
        const b = state.entities[slot.slotId];
        expect.assert(b);
        expect(findPath(map, b.pos, a.pos, { radius: footprintRadius(b.size) })).not.toBeNull();
        if (i >= 4) expect(b.pos.y).toBe(id === 'goblinArcher' ? 2 : 0);
      }
    }
  });
  it('keeps L8–16 presets below High for their stated party size', () => {
    const high = [2100, 2600, 3100, 4100, 4700, 5400, 6200, 7800, 9800];
    for (const preset of ENCOUNTER_PRESETS) {
      const ceiling = high[preset.recommendedLevel - 8];
      if (!ceiling) continue;
      const xp = preset.templateIds.reduce((total, id) => total + (bundle.creatures[id]?.xp ?? Infinity), 0);
      expect(xp, preset.id).toBeLessThanOrEqual(ceiling * (preset.partySize ?? 4));
    }
  });
});
