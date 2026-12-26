import {
  applySessionCommand,
  type BattleConfig,
  buildBattleScenario,
  buildCreatureTemplate,
  chooseAiCommand,
  chooseAiReaction,
  stateHash,
} from '@luprodo/game';
import {
  applyCommand,
  type ContentBundle,
  compileMap,
  createInitialState,
  type GameState,
  type ScenarioDef,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { appContent } from './content';
import { archetypeDraft, setLevel, setMysticArcanum } from './creator/draftOps';
import {
  cleanState,
  createMemoryStorage,
  exportSaveJson,
  importSaveJson,
  loadGame,
  QUICKSAVE_SLOT,
  saveGame,
} from './saves';

function must<T>(value: T | null | undefined, msg = 'Missing test value'): T {
  if (value == null) throw new Error(msg);
  return value;
}

function makeExploreState(
  base: ContentBundle,
  partyDrafts: { id: string; classPreset: Parameters<typeof archetypeDraft>[0]; level: number }[],
  extraTemplates: { id: string; templateId: string; asParty?: boolean }[] = [],
  seed = 'wave2d-rest',
) {
  const arena = must(base.maps.trialCourtyard, 'Missing trialCourtyard map');
  const content: ContentBundle = {
    ...base,
    creatures: { ...base.creatures },
    maps: { ...base.maps },
    scenarios: { ...base.scenarios },
  };
  const def = {
    ...arena,
    spawns: [
      ...partyDrafts.map((p, i) => ({
        id: p.id,
        entityTemplate: `test:${p.id}`,
        faction: 'party' as const,
        facing: 0,
        pos: { x: 4 + i * 2, y: 0, z: 4 },
      })),
      ...extraTemplates.map((e, i) => ({
        id: e.id,
        entityTemplate: e.templateId,
        faction: e.asParty ? ('party' as const) : ('hostile' as const),
        facing: Math.PI,
        pos: { x: 4 + i * 2, y: 0, z: 10 },
      })),
    ],
  };
  for (const p of partyDrafts) {
    const draft = archetypeDraft(p.classPreset, base, undefined, p.level);
    content.creatures[`test:${p.id}`] = { ...buildCreatureTemplate(draft, base), id: `test:${p.id}` };
  }
  const map = compileMap(def);
  content.maps[arena.id] = def;
  const scenario: ScenarioDef = {
    id: `test:${seed}`,
    mapId: arena.id,
    party: [
      ...partyDrafts.map((p) => ({ templateId: `test:${p.id}`, spawnId: p.id, controller: 'p1' as const })),
      ...extraTemplates
        .filter((e) => e.asParty)
        .map((e) => ({ templateId: e.templateId, spawnId: e.id, controller: 'p1' as const })),
    ],
    npcs: extraTemplates
      .filter((e) => !e.asParty)
      .map((e) => ({ templateId: e.templateId, spawnId: e.id, faction: 'hostile' as const })),
    encounters: {},
    dialogues: [],
  };
  content.scenarios[scenario.id] = scenario;
  const state = createInitialState({ content, map, seed, scenario });
  return { state, content, map };
}

function l16BattleConfig(seed = 'wave2d-save-l16'): BattleConfig {
  const base = appContent();
  return {
    arenaId: 'trialCourtyard',
    mode: 'spectate',
    preset: 'twilight',
    seed,
    alpha: [
      {
        slotId: 'lock',
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft: archetypeDraft('classWarlock', base, undefined, 16) },
      },
      {
        slotId: 'wiz',
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft: archetypeDraft('classWizard', base, undefined, 16) },
      },
      {
        slotId: 'pal',
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft: archetypeDraft('classPaladin', base, undefined, 16) },
      },
      {
        slotId: 'ftr',
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft: archetypeDraft('classFighter', base, undefined, 16) },
      },
    ],
    beta: [
      { slotId: 'seraph', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'solarSeraph' } },
      {
        slotId: 'lich',
        team: 'beta',
        controller: 'ai',
        source: { kind: 'template', templateId: 'dreadLichSovereign' },
      },
    ],
  };
}

describe('wave 2D save/load, rests VI/VII/VIII, and legendary resources', () => {
  const base = appContent();

  it('round-trips L16 combat state (arcanum 6/7/8, circle 8 slots, legendary pools) via storage and JSON export', () => {
    const scenario = buildBattleScenario(l16BattleConfig('wave2d-save-combat'));
    const st = structuredClone(scenario.state);

    const lock = must(st.entities.lock);
    expect(lock.mysticArcanum?.[6]).toBeTruthy();
    expect(lock.mysticArcanum?.[7]).toBeTruthy();
    expect(lock.mysticArcanum?.[8]).toBeTruthy();
    expect(lock.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
    expect(lock.resources.mysticArcanum7).toEqual({ current: 1, max: 1 });
    expect(lock.resources.mysticArcanum8).toEqual({ current: 1, max: 1 });
    lock.resources.mysticArcanum6 = { current: 0, max: 1 };
    lock.resources.mysticArcanum7 = { current: 0, max: 1 };
    lock.resources.mysticArcanum8 = { current: 0, max: 1 };
    if (lock.resources.spellSlot?.byLevel) {
      lock.resources.spellSlot.byLevel = [0, 0, 0, 0, 1];
      lock.resources.spellSlot.current = 1;
    }

    const wiz = must(st.entities.wiz);
    expect(wiz.resources.spellSlot?.byLevelMax).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
    if (wiz.resources.spellSlot?.byLevel) {
      wiz.resources.spellSlot.byLevel = [4, 3, 3, 3, 2, 0, 0, 0];
      wiz.resources.spellSlot.current = 15;
    }

    const lich = must(st.entities.lich);
    expect(lich.resources.legendaryActions).toEqual({ current: 3, max: 3 });
    expect(lich.resources.legendaryResistance).toEqual({ current: 3, max: 3 });
    lich.resources.legendaryActions = { current: 1, max: 3 };
    lich.resources.legendaryResistance = { current: 2, max: 3 };

    st.rng.bias = 'max';
    const expectedClean = must(cleanState(st));
    const storage = createMemoryStorage();
    const saved = saveGame(storage, QUICKSAVE_SLOT, st, { preset: 'twilight', title: 'L16 Apex', savedAt: 1234 });
    const loaded = must(loadGame(storage, QUICKSAVE_SLOT));
    const reimported = must(importSaveJson(exportSaveJson(saved)));

    for (const copy of [loaded.state, reimported.state]) {
      expect(copy.rng.bias).toBeUndefined();
      expect(stateHash(copy)).toBe(stateHash(expectedClean));
      const l = must(copy.entities.lock);
      expect(l.mysticArcanum).toEqual(lock.mysticArcanum);
      expect(l.resources.mysticArcanum6).toEqual({ current: 0, max: 1 });
      expect(l.resources.mysticArcanum7).toEqual({ current: 0, max: 1 });
      expect(l.resources.mysticArcanum8).toEqual({ current: 0, max: 1 });
      expect(l.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 1]);
      const w = must(copy.entities.wiz);
      expect(w.resources.spellSlot?.byLevel).toEqual([4, 3, 3, 3, 2, 0, 0, 0]);
      expect(w.resources.spellSlot?.byLevelMax).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
      const boss = must(copy.entities.lich);
      expect(boss.resources.legendaryActions).toEqual({ current: 1, max: 3 });
      expect(boss.resources.legendaryResistance).toEqual({ current: 2, max: 3 });
    }

    // Continuing execution on the loaded state matches the clean original state.
    const actor = must(expectedClean.combat).turn.actorId;
    const cmd = chooseAiCommand(expectedClean, actor, scenario.content, scenario.map);
    const rOrig = applySessionCommand(expectedClean, cmd, scenario.content, scenario.map);
    const rLoaded = applySessionCommand(loaded.state, cmd, scenario.content, scenario.map);
    expect(rOrig.ok).toBe(true);
    expect(rLoaded.ok).toBe(true);
    if (rOrig.ok && rLoaded.ok) {
      expect(stateHash(rLoaded.state)).toBe(stateHash(rOrig.state));
    }
  });

  it('keeps Mystic Arcanum VI/VII/VIII and Wizard VI/VII/VIII slots depleted on short rest and restores them on long rest', () => {
    const { state, content, map } = makeExploreState(base, [
      { id: 'lock', classPreset: 'classWarlock', level: 16 },
      { id: 'wiz', classPreset: 'classWizard', level: 16 },
      { id: 'sorc', classPreset: 'classSorcerer', level: 16 },
    ]);

    const lock = must(state.entities.lock);
    lock.resources.mysticArcanum6 = { current: 0, max: 1 };
    lock.resources.mysticArcanum7 = { current: 0, max: 1 };
    lock.resources.mysticArcanum8 = { current: 0, max: 1 };
    lock.resources.spellSlot = { byLevel: [0, 0, 0, 0, 0], byLevelMax: [0, 0, 0, 0, 3], current: 0, max: 3 };

    const wiz = must(state.entities.wiz);
    wiz.resources.spellSlot = {
      byLevel: [0, 0, 0, 0, 0, 0, 0, 0],
      byLevelMax: [4, 3, 3, 3, 2, 1, 1, 1],
      current: 0,
      max: 18,
    };

    const sorc = must(state.entities.sorc);
    sorc.resources.sorceryPoints = { current: 0, max: 16 };

    const short1 = applyCommand(state, { t: 'rest', kind: 'short' }, content, map);
    expect(short1.ok).toBe(true);
    if (!short1.ok) return;

    const l1 = must(short1.state.entities.lock);
    expect(l1.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
    expect(l1.resources.mysticArcanum6).toEqual({ current: 0, max: 1 });
    expect(l1.resources.mysticArcanum7).toEqual({ current: 0, max: 1 });
    expect(l1.resources.mysticArcanum8).toEqual({ current: 0, max: 1 });

    const w1 = must(short1.state.entities.wiz);
    // Arcane Recovery cannot restore circles VI, VII, or VIII.
    expect(w1.resources.spellSlot?.byLevel?.slice(5)).toEqual([0, 0, 0]);

    const s1 = must(short1.state.entities.sorc);
    expect(s1.resources.sorceryPoints?.current).toBe(8);

    // Second short rest before long rest must not trigger Sorcerous Restoration again.
    const short2 = applyCommand(short1.state, { t: 'rest', kind: 'short' }, content, map);
    expect(short2.ok).toBe(true);
    if (!short2.ok) return;
    expect(short2.state.entities.sorc?.resources.sorceryPoints?.current).toBe(8);

    const long1 = applyCommand(short2.state, { t: 'rest', kind: 'long' }, content, map);
    expect(long1.ok).toBe(true);
    if (!long1.ok) return;

    const l2 = must(long1.state.entities.lock);
    expect(l2.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
    expect(l2.resources.mysticArcanum7).toEqual({ current: 1, max: 1 });
    expect(l2.resources.mysticArcanum8).toEqual({ current: 1, max: 1 });
    expect(l2.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);

    const w2 = must(long1.state.entities.wiz);
    expect(w2.resources.spellSlot?.byLevel).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
    expect(w2.resources.arcaneRecovery?.current).toBe(w2.resources.arcaneRecovery?.max);

    const s2 = must(long1.state.entities.sorc);
    expect(s2.resources.sorceryPoints?.current).toBe(16);

    // Round-trip the rested explore state through save/load as well.
    const storage = createMemoryStorage();
    saveGame(storage, QUICKSAVE_SLOT, long1.state, { preset: 'sakura', savedAt: 2000 });
    const loaded = must(loadGame(storage, QUICKSAVE_SLOT));
    expect(stateHash(loaded.state)).toBe(stateHash(long1.state));

    // After long rest, Sorcerous Restoration is available again on the next short rest.
    const drained = structuredClone(loaded.state);
    must(drained.entities.sorc).resources.sorceryPoints = { current: 0, max: 16 };
    const short3 = applyCommand(drained, { t: 'rest', kind: 'short' }, content, map);
    expect(short3.ok).toBe(true);
    if (short3.ok) expect(short3.state.entities.sorc?.resources.sorceryPoints?.current).toBe(8);
  });

  it('spends Mystic Arcanum VI, VII, and VIII without consuming Pact slots and rejects repeat casts and in-combat rests', () => {
    let lockDraft = setLevel(base, archetypeDraft('classWarlock', base, undefined, 16), 16);
    // Select predictable single-target or self arcanum spells when present.
    if (base.actions.circleOfDeath?.spell?.level === 6)
      lockDraft = setMysticArcanum(base, lockDraft, 6, 'circleOfDeath');
    if (base.actions.fingerOfDeath?.spell?.level === 7)
      lockDraft = setMysticArcanum(base, lockDraft, 7, 'fingerOfDeath');
    if (base.actions.powerWordStun?.spell?.level === 8)
      lockDraft = setMysticArcanum(base, lockDraft, 8, 'powerWordStun');

    const scenario = buildBattleScenario({
      arenaId: 'academyHall',
      mode: 'pvp',
      preset: 'twilight',
      seed: 'wave2d-arcanum-cast',
      alpha: [{ slotId: 'lock', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: lockDraft } }],
      beta: [
        {
          slotId: 'foe',
          team: 'beta',
          controller: 'p2',
          source: { kind: 'template', templateId: 'stormTempestGiant' },
        },
      ],
    });

    let st: GameState = scenario.state;
    // Place foe within 50 ft and ensure lock goes first.
    const foe = must(st.entities.foe);
    const lock = must(st.entities.lock);
    foe.pos = { x: lock.pos.x + 6, y: lock.pos.y, z: lock.pos.z };
    if (st.combat?.turn.actorId !== 'lock') {
      const passed = applyCommand(
        st,
        { t: 'endTurn', actor: must(st.combat).turn.actorId },
        scenario.content,
        scenario.map,
      );
      expect(passed.ok).toBe(true);
      if (passed.ok) st = passed.state;
    }

    // Rest must be rejected during combat.
    const restInCombat = applyCommand(st, { t: 'rest', kind: 'long' }, scenario.content, scenario.map);
    expect(restInCombat.ok).toBe(false);
    if (!restInCombat.ok) expect(restInCombat.reasons.map((r) => r.code)).toContain('inCombat');

    const castArcanum = (circle: 6 | 7 | 8) => {
      // Advance to lock's fresh turn if action already spent.
      for (let i = 0; i < 6 && (st.combat?.turn.actorId !== 'lock' || st.combat.turn.actionUsed); i++) {
        if (st.pendingReaction) {
          const rx = chooseAiReaction(st, scenario.content, scenario.map, { anyController: true });
          const rr = applyCommand(st, must(rx), scenario.content, scenario.map);
          expect(rr.ok).toBe(true);
          if (rr.ok) st = rr.state;
          continue;
        }
        const ended = applyCommand(
          st,
          { t: 'endTurn', actor: must(st.combat).turn.actorId },
          scenario.content,
          scenario.map,
        );
        expect(ended.ok).toBe(true);
        if (ended.ok) st = ended.state;
      }
      const spellId = must(st.entities.lock?.mysticArcanum?.[circle], `Missing arcanum ${circle}`);
      const def = must(scenario.content.actions[spellId], `Missing action ${spellId}`);
      const targets =
        def.targeting.type === 'self'
          ? {}
          : def.targeting.type === 'area' || def.targeting.type === 'point'
            ? { point: { ...must(st.entities.foe).pos } }
            : { entities: ['foe'] };
      const pactBefore = structuredClone(st.entities.lock?.resources.spellSlot?.byLevel);
      const r = applyCommand(
        st,
        { t: 'useAction', actor: 'lock', action: spellId, targets },
        scenario.content,
        scenario.map,
      );
      expect(r.ok, `arcanum${circle} (${spellId}) failed: ${r.ok ? '' : JSON.stringify(r.reasons)}`).toBe(true);
      if (!r.ok) return;
      st = r.state;
      while (st.pendingReaction) {
        const rx = chooseAiReaction(st, scenario.content, scenario.map, { anyController: true });
        const rr = applyCommand(st, must(rx), scenario.content, scenario.map);
        expect(rr.ok).toBe(true);
        if (rr.ok) st = rr.state;
      }
      expect(st.entities.lock?.resources[`mysticArcanum${circle}`]).toEqual({ current: 0, max: 1 });
      expect(st.entities.lock?.resources.spellSlot?.byLevel).toEqual(pactBefore);

      // Refresh turn economy manually to verify repeat cast is rejected while arcanum is at 0.
      const checkRetry = structuredClone(st);
      if (checkRetry.combat) checkRetry.combat.turn.actionUsed = 0;
      const retry = applyCommand(
        checkRetry,
        { t: 'useAction', actor: 'lock', action: spellId, targets },
        scenario.content,
        scenario.map,
      );
      expect(retry.ok, `repeat arcanum${circle} (${spellId}) should fail`).toBe(false);
    };

    for (const circle of [6, 7, 8] as const) castArcanum(circle);
  });

  it('restores legendaryResistance only on long rest and never restores legendaryActions on rest', () => {
    const legendaryCreatures = Object.values(base.creatures).filter(
      (c) => c.resources?.legendaryActions || c.resources?.legendaryResistance,
    );
    expect(legendaryCreatures.length).toBeGreaterThanOrEqual(4);
    for (const c of legendaryCreatures) {
      if (c.resources?.legendaryActions) {
        expect(base.resources.legendaryActions?.recharge, `${c.id} legendaryActions recharge`).toBe('turn');
        expect(c.resources.legendaryActions.current).toBe(c.resources.legendaryActions.max);
        expect(c.resources.legendaryActions.max).toBeGreaterThan(0);
      }
      if (c.resources?.legendaryResistance) {
        expect(base.resources.legendaryResistance?.recharge, `${c.id} legendaryResistance recharge`).toBe('longRest');
        expect(c.resources.legendaryResistance.current).toBe(c.resources.legendaryResistance.max);
        expect(c.resources.legendaryResistance.max).toBeGreaterThan(0);
      }
    }

    const { state, content, map } = makeExploreState(
      base,
      [],
      [{ id: 'boss', templateId: 'dreadLichSovereign', asParty: true }],
      'wave2d-legendary-rest',
    );
    const boss = must(state.entities.boss);
    boss.resources.legendaryActions = { current: 0, max: 3 };
    boss.resources.legendaryResistance = { current: 0, max: 3 };

    const afterShort = applyCommand(state, { t: 'rest', kind: 'short' }, content, map);
    expect(afterShort.ok).toBe(true);
    if (!afterShort.ok) return;
    expect(afterShort.state.entities.boss?.resources.legendaryActions).toEqual({ current: 0, max: 3 });
    expect(afterShort.state.entities.boss?.resources.legendaryResistance).toEqual({ current: 0, max: 3 });

    const afterLong = applyCommand(afterShort.state, { t: 'rest', kind: 'long' }, content, map);
    expect(afterLong.ok).toBe(true);
    if (!afterLong.ok) return;
    expect(afterLong.state.entities.boss?.resources.legendaryActions).toEqual({ current: 0, max: 3 });
    expect(afterLong.state.entities.boss?.resources.legendaryResistance).toEqual({ current: 3, max: 3 });
  });

  it('spends and recharges legendaryActions in combat for supported and Wave 2D apex bosses', () => {
    const checkBoss = (templateId: string) => {
      const scenario = buildBattleScenario({
        arenaId: 'academyHall',
        mode: 'pve',
        preset: 'twilight',
        seed: `wave2d-la-${templateId}`,
        alpha: [
          {
            slotId: 'hero',
            team: 'alpha',
            controller: 'p1',
            source: { kind: 'custom', draft: archetypeDraft('classFighter', base, undefined, 16) },
          },
        ],
        beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId } }],
      });
      let st = scenario.state;
      const boss = must(st.entities.boss);
      const hero = must(st.entities.hero);
      // Put hero and boss in melee range with clear sightline.
      boss.pos = { x: hero.pos.x + 2, y: hero.pos.y, z: hero.pos.z };
      const maxLa = must(boss.resources.legendaryActions).max;
      // Ensure it is hero's turn with boss holding full legendaryActions.
      if (st.combat?.turn.actorId === 'boss') {
        const t = applyCommand(st, { t: 'endTurn', actor: 'boss' }, scenario.content, scenario.map);
        expect(t.ok).toBe(true);
        if (!t.ok) return { spent: false, recharged: false };
        st = t.state;
      }
      must(st.entities.boss).resources.legendaryActions = { current: maxLa, max: maxLa };
      // Hero ends turn -> boss should spend 1 legendaryAction, then recharge to max on its own turnStart.
      const beforeEnd = must(st.entities.boss?.resources.legendaryActions).current;
      const afterHero = applyCommand(st, { t: 'endTurn', actor: 'hero' }, scenario.content, scenario.map);
      expect(afterHero.ok).toBe(true);
      if (!afterHero.ok) return { spent: false, recharged: false };
      let events = [...afterHero.events];
      st = afterHero.state;
      for (let i = 0; i < 6 && st.pendingReaction; i++) {
        const rx = chooseAiReaction(st, scenario.content, scenario.map, { anyController: true });
        if (!rx) break;
        const rr = applyCommand(st, rx, scenario.content, scenario.map);
        expect(rr.ok).toBe(true);
        if (!rr.ok) break;
        events = [...events, ...rr.events];
        st = rr.state;
      }
      const spent = events.some((e) => e.t === 'legendaryAction' && e.who === 'boss');
      const recharged = events.some(
        (e) => e.t === 'resource' && e.who === 'boss' && e.res === 'legendaryActions' && e.delta > 0,
      );
      return {
        spent,
        recharged,
        beforeEnd,
        afterEnd: st.entities.boss?.resources.legendaryActions?.current,
        maxLa,
        actorAfter: st.combat?.turn.actorId,
        pendingReaction: st.pendingReaction?.reaction,
      };
    };

    const giant = checkBoss('stormTempestGiant');
    expect(giant.spent, `stormTempestGiant did not spend LA: ${JSON.stringify(giant)}`).toBe(true);
    expect(giant.recharged, `stormTempestGiant did not recharge LA on turnStart: ${JSON.stringify(giant)}`).toBe(true);

    const apexIds = ['solarSeraph', 'dreadLichSovereign', 'abyssalBalorOverlord', 'imperialEclipseEmperor'] as const;
    const missingLa: string[] = [];
    for (const id of apexIds) {
      const res = checkBoss(id);
      if (!res.spent) missingLa.push(`${id}: ${JSON.stringify(res)}`);
    }
    expect(missingLa, `Apex bosses not spending legendaryActions:\n${missingLa.join('\n')}`).toEqual([]);
  });

  it('spends legendaryResistance in combat to turn a failed save into a success', () => {
    const scenario = buildBattleScenario({
      arenaId: 'academyHall',
      mode: 'pve',
      preset: 'twilight',
      seed: 'wave2d-lr-save',
      alpha: [
        {
          slotId: 'wiz',
          team: 'alpha',
          controller: 'p1',
          source: { kind: 'custom', draft: archetypeDraft('classWizard', base, undefined, 16) },
        },
      ],
      beta: [
        {
          slotId: 'boss',
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId: 'abyssalBalorOverlord' },
        },
      ],
    });
    let baseSt = scenario.state;
    const wiz = must(baseSt.entities.wiz);
    const boss = must(baseSt.entities.boss);
    // Keep clear sightline within 60 ft.
    boss.pos = { x: wiz.pos.x + 8, y: wiz.pos.y, z: wiz.pos.z };
    if (!wiz.actions.includes('fingerOfDeath')) wiz.actions.push('fingerOfDeath');
    if (baseSt.combat?.turn.actorId === 'boss') {
      const t = applyCommand(baseSt, { t: 'endTurn', actor: 'boss' }, scenario.content, scenario.map);
      expect(t.ok).toBe(true);
      if (t.ok) baseSt = t.state;
    }
    const lrBefore = must(baseSt.entities.boss?.resources.legendaryResistance).current;

    // Try deterministic RNG states (applyCommand strips rng.bias by design) until the boss fails the CON save.
    let matched:
      | {
          events: ReturnType<typeof applyCommand> extends infer R
            ? R extends { ok: true; events: infer E }
              ? E
              : never
            : never;
          state: GameState;
        }
      | undefined;
    for (let i = 1; i <= 40; i++) {
      const trial = structuredClone(baseSt);
      trial.rng = { ...trial.rng, s: [i * 97 + 13, i * 31 + 7, i * 17 + 3, i * 11 + 1] };
      const cast = applyCommand(
        trial,
        { t: 'useAction', actor: 'wiz', action: 'fingerOfDeath', targets: { entities: ['boss'] }, slotLevel: 7 },
        scenario.content,
        scenario.map,
      );
      expect(cast.ok, cast.ok ? '' : JSON.stringify(cast.reasons)).toBe(true);
      if (!cast.ok) return;
      let events = [...cast.events];
      let cur = cast.state;
      for (let j = 0; j < 4 && cur.pendingReaction; j++) {
        const rx = chooseAiReaction(cur, scenario.content, scenario.map, { anyController: true });
        if (!rx) break;
        const rr = applyCommand(cur, rx, scenario.content, scenario.map);
        expect(rr.ok).toBe(true);
        if (!rr.ok) break;
        events = [...events, ...rr.events];
        cur = rr.state;
      }
      const failedSave = events.some(
        (e) => e.t === 'roll' && e.roll.who === 'boss' && e.roll.kind === 'save' && e.roll.outcome === 'failure',
      );
      if (failedSave) {
        matched = { events, state: cur };
        break;
      }
    }
    expect(matched, 'Expected at least one RNG state where abyssalBalorOverlord fails CON save').toBeDefined();
    if (!matched) return;
    expect(must(matched.state.entities.boss?.resources.legendaryResistance).current).toBe(lrBefore - 1);
    expect(
      matched.events.some(
        (e) => e.t === 'resource' && e.who === 'boss' && e.res === 'legendaryResistance' && e.delta === -1,
      ),
    ).toBe(true);
  });
});
