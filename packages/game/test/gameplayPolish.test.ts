import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { GameEvent, GameState } from '@luprodo/rules';
import { compileMap } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  buildBattleScenario,
  buildCreatureTemplate,
  computeCharacterPreview,
  computeTemplateStats,
  createBattleSession,
  createDefaultDraft,
  createLivePositions,
  createSession,
  getCreatorCatalog,
  inferOutfitStyle,
  listAvailableEnemies,
  listAvailableHeroes,
  type PresentationSink,
  rulesAdapter,
  sanitizeAppearance,
  type UiIntent,
  validateCharacterDraft,
} from '../src';
import { analyze } from '../src/client/intent';
import { createViewModels } from '../src/client/vm';
import { applySessionCommand } from '../src/transport/local';

const bundle = loadBundle(STAGE0_PACKS);

function fakeClock(start = 1000) {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flushMicrotasks = async (n = 10) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

describe('gameplay & rules polish regressions', () => {
  it('live.ts: matches zone: flag from rules engine (zero post-combat 60 FPS triggerZone storm)', () => {
    const clock = fakeClock();
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false, clock: clock.now });
    try {
      const st = structuredClone(s.getState()) as GameState;
      st.flags['zone:leaderConfrontation'] = true;
      const kairen = st.entities.kairen;
      if (!kairen) throw new Error('missing kairen');
      kairen.pos = { x: 16.25, y: 0, z: 14.5 };

      let zoneCalls = 0;
      const live = createLivePositions({
        getState: () => st,
        map: s.map,
        clock: clock.now,
        onZone: () => {
          zoneCalls++;
        },
      });
      for (let i = 0; i < 60; i++) {
        clock.advance(16);
        live.tick();
      }
      expect(zoneCalls).toBe(0);
    } finally {
      s.dispose();
    }
  });

  it('live.ts: unstarted tracks stand idle (moving: false) and presentation flush/skip resolves waiters cleanly', async () => {
    const clock = fakeClock();
    const gates: ReturnType<typeof deferred>[] = [];
    const presenter: PresentationSink = {
      present() {
        const d = deferred();
        gates.push(d);
        return d.promise;
      },
    };
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false, clock: clock.now, presenter });
    try {
      // Queue a blocking batch first, then issue a moveTo while Batch 1 is still presenting.
      s.presentation.enqueue([{ t: 'flag', seq: s.getState().seq + 100, key: 'wait', value: true }]);
      const from = { ...(s.getState().entities.kairen?.pos ?? { x: 16.25, y: 0, z: 2.25 }) };
      const res = s.send({ t: 'moveTo', actor: 'kairen', dest: { x: 16.25, y: 0, z: 10.25 }, group: true });
      expect(res.ok).toBe(true);

      // Batch 2 has not started yet: hero stands at path[0] with moving: false (never runs in place!).
      const queuedPose = s.live.get('kairen');
      expect(queuedPose?.moving).toBe(false);
      expect(queuedPose?.pos.z).toBeCloseTo(from.z, 2);

      // Flush presentation (simulates skip/skin-swap): unstarted tracks must clear and arrival() must resolve!
      const arrived = s.live.arrival('kairen');
      s.presentation.flush();
      await arrived;
      expect(s.live.isMoving('kairen')).toBe(false);
      expect(s.live.get('kairen')?.moving).toBe(false);
    } finally {
      for (const g of gates) g.resolve();
      s.dispose();
    }
  });

  it('live.ts + input.ts: re-clicking mid-walk smoothly redirects from live position with zero teleport and zero stall', async () => {
    const clock = fakeClock();
    let liveRef: ReturnType<typeof createSession>['live'] | undefined;
    const presenter: PresentationSink = {
      async present(events: GameEvent[]) {
        for (const e of events) {
          if (e.t === 'moved' && e.kind !== 'teleport' && e.path.length >= 2) {
            await liveRef?.arrival(e.actor);
          }
        }
      },
    };
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false, clock: clock.now, presenter });
    liveRef = s.live;
    try {
      const startPos = { ...(s.getState().entities.kairen?.pos ?? { x: 16.25, y: 0, z: 2.25 }) };
      // Click destination B (north through the courtyard, 6 m from z=6.25).
      s.input.pointerDown({ point: { x: 16.25, y: 0, z: 12.25 } }, 'left');
      expect(s.live.isMoving('kairen')).toBe(true);

      // Walk 600 ms (~2.7 m north — still mid-walk before z=12.25).
      clock.advance(600);
      const midPos = s.live.get('kairen');
      expect(midPos?.moving).toBe(true);
      expect(midPos?.pos.z ?? 0).toBeGreaterThan(startPos.z + 2);
      expect(midPos?.pos.z ?? 99).toBeLessThan(11.5);

      const midZ = midPos?.pos.z ?? 0;

      // Re-click a new destination C (east from mid-walk) WITHOUT waiting for arrival at B.
      s.input.pointerDown({ point: { x: 20.25, y: 0, z: 8.25 } }, 'left');
      await flushMicrotasks(40);

      // Immediately after re-click, Kairen's live pose stays at midZ (NO teleport to B at z=12.25!).
      const rightAfter = s.live.get('kairen');
      expect(rightAfter?.pos.z ?? 0).toBeCloseTo(midZ, 1);

      // Advance time and verify smooth arrival at C with zero hang.
      clock.advance(5000);
      s.live.tick();
      await s.presentation.idle();
      expect(s.live.isMoving()).toBe(false);
      expect(s.getState().entities.kairen?.pos.x).toBeCloseTo(20.25, 1);
      expect(s.getState().entities.kairen?.pos.z).toBeCloseTo(8.25, 1);
    } finally {
      s.dispose();
    }
  });

  it('Escape priority: cancels targeting first, then halts active exploration walk in place, then emits closeTop', () => {
    const clock = fakeClock();
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false, clock: clock.now });
    const intents: UiIntent[] = [];
    s.input.onIntent((i) => intents.push(i));
    try {
      // 1. Start walking in exploration.
      const startPos = { ...(s.getState().entities.kairen?.pos ?? { x: 16.25, y: 0, z: 2.25 }) };
      s.input.pointerDown({ point: { x: 16.25, y: 0, z: 11.25 } }, 'left');
      expect(s.live.isMoving('kairen')).toBe(true);

      // Walk partway (~0.8 s -> ~3.6 m).
      clock.advance(800);
      const midBefore = s.live.get('kairen');
      expect(midBefore?.moving).toBe(true);
      const expectedZ = midBefore?.pos.z ?? 0;
      expect(expectedZ).toBeGreaterThan(startPos.z + 2);
      expect(expectedZ).toBeLessThan(10);

      // Enter move mode while walking -> first Escape cancels mode only, does NOT emit closeTop.
      s.input.beginMove('kairen');
      expect(s.input.mode.kind).toBe('move');
      s.input.key('Escape');
      expect(s.input.mode.kind).toBe('select');
      expect(intents.filter((i) => i.t === 'closeTop')).toHaveLength(0);

      // Second Escape while walking -> halts the party right at their live interpolated positions!
      s.input.key('Escape');
      expect(s.live.isMoving()).toBe(false);
      expect(s.getState().entities.kairen?.pos.z).toBeCloseTo(expectedZ, 2);
      expect(intents.filter((i) => i.t === 'closeTop')).toHaveLength(0);

      // Third Escape when stationary -> emits closeTop (opens pause / closes modals).
      s.input.key('Escape');
      expect(intents.filter((i) => i.t === 'closeTop')).toHaveLength(1);
    } finally {
      s.dispose();
    }
  });

  it('inspect() & focus() track enemy inspection bidirectionally, hide notYetActed noise, and sync shownHp', () => {
    const gates: ReturnType<typeof deferred>[] = [];
    const presenter: PresentationSink = {
      present() {
        const d = deferred();
        gates.push(d);
        return d.promise;
      },
    };
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false, presenter });
    const intents: UiIntent[] = [];
    s.input.onIntent((i) => intents.push(i));
    try {
      const hostile = Object.values(s.getState().entities).find(
        (e) => e.faction === 'hostile' && e.life.state === 'alive',
      );
      if (!hostile) throw new Error('missing hostile');

      // Right-click inspects an enemy in combat without attacking.
      const seqBefore = s.getState().seq;
      s.input.pointerDown({ entity: hostile.id }, 'right');
      expect(s.getState().seq).toBe(seqBefore);
      expect(s.input.snapshot().inspected).toBe(hostile.id);
      expect(s.vm.initiative().entries.find((e) => e.entityId === hostile.id)?.inspected).toBe(true);

      // focus() sets inspected AND emits { t: 'focus', entity }.
      s.input.inspect?.(null);
      expect(s.input.snapshot().inspected).toBeUndefined();
      s.input.focus?.(hostile.id);
      expect(s.input.snapshot().inspected).toBe(hostile.id);
      expect(intents).toContainEqual({ t: 'focus', entity: hostile.id });

      // notYetActed must NEVER leak into combatLog, portrait statuses, or entity tooltips!
      expect(s.vm.combatLog().some((line) => JSON.stringify(line.text).includes('notYetActed'))).toBe(false);
      for (const e of Object.values(s.getState().entities)) {
        const p = s.vm.portrait(e.id);
        expect(p?.statuses.some((st) => st.statusId === 'notYetActed')).toBe(false);
      }

      // shownHp on portrait, tooltip, and hoverInfo must NOT spoil queued un-presented damage!
      const rawHp = hostile.hp.current;
      s.presentation.enqueue([
        { t: 'damage', seq: s.getState().seq + 1, target: hostile.id, amount: 4, type: 'fire', crit: false, parts: [] },
      ]);
      const expectedShown = Math.min(hostile.hp.max, rawHp + 4);
      expect(s.vm.portrait(hostile.id)?.hp.shown).toBe(expectedShown);
      const tip = s.vm.tooltip({ kind: 'entity', id: hostile.id });
      const hpFact = tip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.hp');
      const hpText = hpFact?.value[0];
      expect(hpText?.t === 'text' && 'params' in hpText.text ? hpText.text.params?.current : undefined).toBe(
        expectedShown,
      );
      s.input.pointerMove({ entity: hostile.id });
      expect(s.vm.hoverInfo()?.targetHp?.current).toBe(expectedShown);
    } finally {
      for (const g of gates) g.resolve();
      s.dispose();
    }
  });

  it('exploration left-click on an enemy inspects it cleanly', () => {
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false });
    try {
      s.input.pointerDown({ entity: 'corvin' }, 'left');
      expect(s.input.snapshot().inspected).toBe('corvin');
    } finally {
      s.dispose();
    }
  });

  it('Character Creator exposes all 5 species (+ gnome), authentic traits, and carries speciesId + outfitStyle to 3D', () => {
    const catalog = getCreatorCatalog(bundle);
    const ids = catalog.species.map((sp) => sp.id);
    for (const sp of ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'gnome']) {
      expect(ids).toContain(sp);
    }

    // Dwarf gets Dwarven Toughness (+1 HP per level) and poison resistance.
    const humanFighter = createDefaultDraft('fighter', bundle, { level: 3 });
    const dwarfFighter = {
      ...humanFighter,
      id: 'dwarf-fighter',
      speciesId: 'dwarf',
      appearance: sanitizeAppearance({ ...humanFighter.appearance, speciesId: 'dwarf' }),
    };
    expect(validateCharacterDraft(dwarfFighter, bundle).errors).toEqual([]);
    const humanPrev = computeCharacterPreview(humanFighter, bundle);
    const dwarfPrev = computeCharacterPreview(dwarfFighter, bundle);
    expect(dwarfPrev.maxHp).toBe(humanPrev.maxHp + 3);

    // Elf gets Keen Senses (Perception proficiency).
    const elfWizard = {
      ...createDefaultDraft('wizard', bundle, { level: 3 }),
      id: 'elf-wizard',
      speciesId: 'elf',
    };
    expect(validateCharacterDraft(elfWizard, bundle).errors).toEqual([]);
    expect(elfWizard.appearance.outfitStyle).toBe('robe');

    // Halfling is Small size.
    const halflingRogue = {
      ...createDefaultDraft('rogue', bundle, { level: 3 }),
      id: 'halfling-rogue',
      speciesId: 'halfling',
    };
    expect(buildCreatureTemplate(halflingRogue, bundle).size).toBe('small');
    expect(halflingRogue.appearance.outfitStyle).toBe('light');

    // Outfit style inference respects armor category and falls back to robes for unarmored Wizards/Clerics.
    expect(inferOutfitStyle({ classId: 'wizard', content: bundle })).toBe('robe');
    expect(inferOutfitStyle({ classId: 'cleric', content: bundle })).toBe('robe');
    expect(inferOutfitStyle({ bodyItemId: 'chainShirt', classId: 'cleric', content: bundle })).toBe('medium');
    expect(inferOutfitStyle({ bodyItemId: 'leatherArmor', classId: 'rogue', content: bundle })).toBe('light');
    expect(inferOutfitStyle({ bodyItemId: 'chainMail', classId: 'fighter', content: bundle })).toBe('heavy');

    // buildBattleScenario always propagates speciesId and inferred outfitStyle into 3D appearances.
    const built = buildBattleScenario({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'species-3d',
      alpha: [
        { slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: elfWizard } },
        { slotId: 'a2', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: dwarfFighter } },
      ],
      beta: [{ slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'scout' } }],
    });
    expect(built.appearances.a1?.speciesId).toBe('elf');
    expect(built.appearances.a1?.outfitStyle).toBe('robe');
    expect(built.appearances.a2?.speciesId).toBe('dwarf');
    expect(built.appearances.a2?.outfitStyle).toBe('heavy');
  });

  it('assigns hotbar keys 1..0 strictly left-to-right across the primary tab for all party classes', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const expectedKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
      for (const actorId of ['kairen', 'ilvera', 'tamir', 'pim']) {
        const bar = s.vm.hotbar(actorId);
        const visualSlots = bar.tabs.flatMap((t) => t.slots);
        const primary = visualSlots.filter((slot) => slot.tier === 'primary');
        const top = primary.slice(0, expectedKeys.length);
        expect(top.length).toBeGreaterThan(0);
        expect(visualSlots.some((slot) => slot.tier === 'utility')).toBe(true);
        expect(
          top.map((sl) => sl.hotkey),
          actorId,
        ).toEqual(expectedKeys.slice(0, top.length));
        expect(bar.quick, actorId).toEqual(top.map((sl) => sl.id));
        // Utility actions and overflow never take a digit.
        for (const extra of visualSlots.filter((slot) => !top.includes(slot))) {
          expect(extra.hotkey, `${actorId}:${extra.id}`).toBeUndefined();
        }
      }
      // Primary casters put spells at the start of the bar so 1 is Fire Bolt / Sacred Flame.
      expect(s.vm.hotbar('pim').tabs[0]?.id).toBe('spells');
      expect(s.vm.hotbar('tamir').tabs[0]?.id).toBe('spells');
    } finally {
      s.dispose();
    }
  });

  it('open courtyard floor near arch_pier_e snaps cleanly to a valid walkable path instead of false noPath', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const st = structuredClone(s.getState()) as GameState;
      const combat = st.combat;
      if (!combat) throw new Error('no combat');
      const idx = combat.order.findIndex((o) => o.entityId === 'ilvera');
      combat.index = idx;
      combat.turn.actorId = 'ilvera';
      combat.turn.movementLeft = 9;
      const ilvera = st.entities.ilvera;
      if (!ilvera) throw new Error('no ilvera');
      ilvera.statuses = [];
      ilvera.pos = { x: 16.25, y: 0, z: 13.75 };
      s.debug.load(st);

      // (19.5, 0, 17.5) is open walkable floor immediately adjacent to arch_pier_e's SE corner.
      s.input.pointerMove({ point: { x: 19.5, y: 0, z: 17.5 } });
      const hover = s.vm.hoverInfo();
      expect(hover?.reasons).toEqual([]);
      expect(hover?.valid).toBe(true);
      expect(s.input.overlay.path?.points.length ?? 0).toBeGreaterThanOrEqual(2);

      // Inside the solid arch pier itself (19.0, 0, 18.0) must still reject with noPath.
      s.input.pointerMove({ point: { x: 19.0, y: 0, z: 18.0 } });
      expect(s.vm.hoverInfo()?.reasons.some((r) => r.code === 'noPath')).toBe(true);
    } finally {
      s.dispose();
    }
  });

  it('Battle Lobby template stats use real rules queries.ac (Ilvera AC 14, Kairen AC 19)', () => {
    expect(computeTemplateStats('ilvera', bundle)?.ac).toBe(14);
    expect(computeTemplateStats('kairen', bundle)?.ac).toBe(19);
    expect(computeTemplateStats('tamir', bundle)?.ac).toBe(15);
    expect(computeTemplateStats('pim', bundle)?.ac).toBe(11);
    expect(listAvailableHeroes(bundle).map((h) => h.id)).toEqual(
      expect.arrayContaining(['kairen', 'ilvera', 'tamir', 'pim']),
    );
    expect(listAvailableEnemies(bundle).find((e) => e.id === 'scout')?.ac).toBe(13);
  });

  it('clearHover, empty pointerMove, inspect, focus, and select clear stale ground hover preview', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const st = s.getState();
      const actor = st.combat?.turn.actorId ?? st.party.leader;
      const hostile = Object.values(st.entities).find((e) => e.faction === 'hostile');
      if (!hostile) throw new Error('expected hostile');
      const ground = { point: { x: hostile.pos.x, y: 0, z: hostile.pos.z } };

      s.input.pointerMove(ground);
      expect(s.vm.hoverInfo()).not.toBeNull();
      s.input.clearHover?.();
      expect(s.vm.hoverInfo()).toBeNull();

      s.input.pointerMove(ground);
      expect(s.vm.hoverInfo()).not.toBeNull();
      s.input.pointerMove({});
      expect(s.vm.hoverInfo()).toBeNull();

      s.input.pointerMove(ground);
      s.input.inspect?.(hostile.id);
      expect(s.vm.hoverInfo()).toBeNull();

      s.input.pointerMove(ground);
      s.input.focus?.(hostile.id);
      expect(s.vm.hoverInfo()).toBeNull();

      s.input.pointerMove(ground);
      s.input.select([actor]);
      expect(s.vm.hoverInfo()).toBeNull();
    } finally {
      s.dispose();
    }
  });

  it('portrait VM exposes creature template CR for monsters without class levels', () => {
    const s = createBattleSession({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'cr-test',
      alpha: [{ slotId: 'a', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'scout' } }],
      beta: [{ slotId: 'b', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
    });
    try {
      expect(s.vm.portrait('a')).toMatchObject({ level: 0, cr: 0.5 });
      expect(s.vm.portrait('b')).toMatchObject({ level: 0, cr: 0.125 });
    } finally {
      s.dispose();
    }
  });

  it('battle-sim mutual death (0 living party & 0 living hostile) ends in defeat, never victory', () => {
    const hero = createDefaultDraft('fighter', bundle, { level: 3, name: 'Knight' });
    const built = buildBattleScenario({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'mutual-death',
      alpha: [{ slotId: 'a', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: hero } }],
      beta: [{ slotId: 'b', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
    });
    const st = structuredClone(built.state);
    if (!st.entities.a || !st.entities.b || !st.combat) throw new Error('expected battle entities and combat');
    st.entities.a.life.state = 'dead';
    st.entities.b.life.state = 'dead';
    const actor = st.combat.turn.actorId;
    const res = applySessionCommand(st, { t: 'endTurn', actor }, built.content, built.map);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.mode).toBe('ended');
      expect(res.state.flags['scene.outcome']).toBe('defeat');
      expect(res.events.find((e) => e.t === 'combatEnded')?.result).toBe('defeat');
    }
  });

  it('snapWalkableDest stays on the actor side of a wall and point AoE auto-approaches around a pillar', () => {
    // 1. snapWalkableDest: не перепрыгивает на обратную сторону широкой стены в длинный обход.
    const wallMap = compileMap({
      id: 'snap-test',
      name: 'snap-test',
      size: { w: 24, d: 24 },
      cell: 0.5,
      brushes: [
        { id: 'wall', kind: 'wall', min: { x: 2, y: 0, z: 9 }, max: { x: 20, y: 3, z: 10 }, material: 'stone' },
      ],
      props: [],
      spawns: [],
      zones: [],
      lighting: { timeOfDay: 'day' },
    });
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const st = structuredClone(base.getState());
      const ilvera = st.entities.ilvera;
      const combat = st.combat;
      if (!ilvera || !combat) throw new Error('expected ilvera and combat');
      ilvera.pos = { x: 11, y: 0, z: 7.5 };
      ilvera.statuses = [];
      combat.index = combat.order.findIndex((o) => o.entityId === 'ilvera');
      combat.turn.actorId = 'ilvera';
      combat.turn.movementLeft = 9;
      // Клик по проходимой кромке прямо перед стеной со стороны актёра: выбирается ближняя сторона (z < 9), без обхода > 15 м!
      const wallRes = analyze({
        s: st,
        ctx: { content: base.content, map: wallMap, adapter: rulesAdapter },
        mode: { kind: 'select' },
        actor: 'ilvera',
        pick: { point: { x: 11, y: 0, z: 8.8 } },
      });
      expect(wallRes.path).toBeDefined();
      expect(wallRes.path?.points.at(-1)?.z ?? 99).toBeLessThan(9);
      expect(wallRes.path?.total ?? 99).toBeLessThan(3);

      // 2. Клик point-AoE (grease) прямо за arch_pier_e → автоподход в точку с прямой видимостью в пределах movementLeft.
      const pim = st.entities.pim;
      if (!pim) throw new Error('expected pim');
      pim.actions = [...new Set([...pim.actions, 'fireball', 'grease'])];
      pim.resources.spellSlot = { current: 4, max: 4, byLevel: [2, 0, 2], byLevelMax: [2, 0, 2] };
      pim.statuses = [];
      pim.pos = { x: 18.75, y: 0, z: 14.25 };
      combat.index = combat.order.findIndex((o) => o.entityId === 'pim');
      combat.turn.actorId = 'pim';
      combat.turn.movementLeft = 9;
      base.debug.load(st);

      base.input.beginAction({ action: 'grease' }, 'pim');
      base.input.pointerMove({ point: { x: 18.75, y: 0, z: 22.0 } });
      const hover = base.vm.hoverInfo();
      expect(hover?.valid).toBe(true);
      expect(base.input.overlay.path?.points.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(hover?.path?.reachable).toBe(true);
    } finally {
      base.dispose();
    }
  });

  it('formats repeated roll.id events after reactions as adjusted rolls instead of duplicated attacks', () => {
    const base = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const state = base.getState();
      const history: GameEvent[] = [
        {
          seq: 1,
          t: 'roll',
          roll: {
            id: 'atk-1',
            kind: 'attack',
            who: 'kairen',
            against: 'corvin',
            ability: 'dex',
            mode: 'normal',
            d20: [8],
            kept: 8,
            mods: [{ label: 'rules.ability.dex', value: 4 }],
            total: 12,
            target: { kind: 'AC', value: 16 },
            outcome: 'failure',
          },
        },
        { seq: 2, t: 'reactionUsed', who: 'kairen', reaction: 'precisionAttack' },
        {
          seq: 3,
          t: 'roll',
          roll: {
            id: 'atk-1',
            kind: 'attack',
            who: 'kairen',
            against: 'corvin',
            ability: 'dex',
            mode: 'normal',
            d20: [8],
            kept: 8,
            mods: [
              { label: 'rules.ability.dex', value: 4 },
              { label: 'content.core-srd521.reaction.precisionAttack.name', value: 4 },
            ],
            total: 16,
            target: { kind: 'AC', value: 16 },
            outcome: 'success',
          },
        },
        { seq: 4, t: 'reactionUsed', who: 'corvin', reaction: 'shield' },
        {
          seq: 5,
          t: 'roll',
          roll: {
            id: 'atk-1',
            kind: 'attack',
            who: 'kairen',
            against: 'corvin',
            ability: 'dex',
            mode: 'normal',
            d20: [8],
            kept: 8,
            mods: [
              { label: 'rules.ability.dex', value: 4 },
              { label: 'content.core-srd521.reaction.precisionAttack.name', value: 4 },
            ],
            total: 16,
            target: { kind: 'AC', value: 21 },
            outcome: 'failure',
          },
        },
      ];
      const vm = createViewModels({
        adapter: rulesAdapter,
        state: () => state,
        content: base.content,
        map: base.map,
        history: () => history,
        presentation: base.presentation,
        input: () => undefined,
        hover: () => null,
      });
      const rollLines = vm.combatLog().filter((l) => l.kind === 'roll');
      expect(rollLines).toHaveLength(3);
      const [firstRoll, secondRoll, thirdRoll] = rollLines;
      expect(firstRoll && 'key' in firstRoll.text ? firstRoll.text.key : '').toBe('ui.log.roll.attack');
      expect(secondRoll?.text).toEqual({
        key: 'ui.log.roll.adjusted',
        params: { from: 12, to: 16, kind: { key: 'ui.fact.ac' }, vs: 16 },
      });
      expect(thirdRoll?.text).toEqual({
        key: 'ui.log.roll.adjustedTarget',
        params: { total: 16, kind: { key: 'ui.fact.ac' }, from: 16, to: 21 },
      });
      // Both RU and EN base localization tables contain the new adjusted keys.
      for (const k of ['ui.log.roll.adjusted', 'ui.log.roll.adjustedTarget', 'ui.log.roll.adjustedNoTarget']) {
        expect(base.content.loc.ru[k]).toBeTruthy();
        expect(base.content.loc.en[k]).toBeTruthy();
      }
    } finally {
      base.dispose();
    }
  });
});
