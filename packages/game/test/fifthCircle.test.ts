import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyStatus,
  compileMap,
  endConcentration,
  type GameEvent,
  type GameState,
  type HazardInstance,
  type MapDef,
  resolveAction,
  resolveMove,
  toMeters,
  touchesHazard,
  turnEndRules,
  turnStartRules,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createBattleSession, createDefaultDraft } from '../src';

const content = loadBundle(STAGE0_PACKS);

function flatMap(w = 20, d = 20) {
  const def: MapDef = {
    id: 'qa5-flat',
    name: 'qa5-flat',
    size: { w, d },
    cell: 0.5,
    brushes: [
      {
        id: 'floor',
        kind: 'floor',
        min: { x: 0, y: -1, z: 0 },
        max: { x: w, y: 0, z: d },
        material: 'stone',
      },
    ],
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
  return compileMap(def);
}

function resetTurn(state: GameState, actorId: string) {
  if (!state.combat) throw Error('Missing combat state');
  state.combat.turn = {
    ...state.combat.turn,
    actorId,
    actionUsed: 0,
    bonusUsed: false,
    movementLeft: 18,
    spellSlotSpentThisTurn: false,
    attacksLeft: 0,
  };
}

function ensureFifthSlots(state: GameState, entityId: string) {
  const c = state.entities[entityId];
  if (!c) throw Error(`Missing entity: ${entityId}`);
  const slots = c.resources.spellSlot;
  if (!slots) throw Error(`Entity has no spellSlot resource: ${entityId}`);
  slots.byLevel = [4, 3, 3, 3, 3, 2, 0, 0, 0];
  slots.byLevelMax = [4, 3, 3, 3, 3, 2, 0, 0, 0];
  slots.current = 18;
  slots.max = 18;
}

function makeBattle(opts?: {
  seed?: string;
  alphaExtraSpells?: string[];
  casterClass?: 'wizard' | 'cleric' | 'sorcerer' | 'paladin';
  subclassId?: string;
  includeAlly?: boolean;
  betaTemplate?: string;
  includeSecondEnemy?: boolean;
}) {
  const casterClass = opts?.casterClass ?? 'wizard';
  const draft = createDefaultDraft(casterClass, content, {
    level: 10,
    ...(opts?.subclassId ? { subclassId: opts.subclassId } : {}),
  });
  const extra = opts?.alphaExtraSpells ?? [];

  const ally = createDefaultDraft('fighter', content, { level: 10, subclassId: 'champion' });
  const alpha = [
    { slotId: 'caster', team: 'alpha' as const, controller: 'ai' as const, source: { kind: 'custom' as const, draft } },
    ...(opts?.includeAlly
      ? [
          {
            slotId: 'ally',
            team: 'alpha' as const,
            controller: 'ai' as const,
            source: { kind: 'custom' as const, draft: ally },
          },
        ]
      : []),
  ];
  const betaTemplate = opts?.betaTemplate ?? 'royalGuard';
  const beta = [
    {
      slotId: 'foe',
      team: 'beta' as const,
      controller: 'ai' as const,
      source: { kind: 'template' as const, templateId: betaTemplate },
    },
    ...(opts?.includeSecondEnemy
      ? [
          {
            slotId: 'foe2',
            team: 'beta' as const,
            controller: 'ai' as const,
            source: { kind: 'template' as const, templateId: betaTemplate },
          },
        ]
      : []),
  ];

  const session = createBattleSession(
    {
      arenaId: 'academyHall',
      mode: 'spectate',
      preset: 'sakura',
      seed: opts?.seed ?? 'qa5-seed-1',
      alpha,
      beta,
    },
    { autoAi: false },
  );
  const state = structuredClone(session.getState());
  session.dispose?.();
  const caster = state.entities.caster;
  const foe = state.entities.foe;
  if (!caster || !foe) throw Error('Missing actors');
  caster.actions = [...new Set([...caster.actions, ...extra])];
  caster.pos = { x: 0, y: 0, z: 0 };
  foe.pos = { x: 6, y: 0, z: 0 };
  if (state.entities.ally) state.entities.ally.pos = { x: 3, y: 0, z: 0 };
  if (state.entities.foe2) state.entities.foe2.pos = { x: 8, y: 0, z: 0 };
  ensureFifthSlots(state, 'caster');
  resetTurn(state, 'caster');
  return { state, bundle: session.content, out: [] as GameEvent[] };
}

function findDamageEvents(events: GameEvent[], targetId?: string) {
  return events.filter(
    (e): e is Extract<GameEvent, { t: 'damage' }> => e.t === 'damage' && (!targetId || e.target === targetId),
  );
}

describe('Wave 2B fifth-circle QA fixes (qa5)', () => {
  it('circleOfPower uses auras to grant circleWard and negates half damage on hazard spell saves', () => {
    const { state, bundle, out } = makeBattle({
      casterClass: 'cleric',
      alphaExtraSpells: ['circleOfPower', 'dawn'],
      includeAlly: true,
      betaTemplate: 'eclipseArchmage',
    });
    const ally = state.entities.ally;
    const caster = state.entities.caster;
    const foe = state.entities.foe;
    if (!ally || !caster || !foe) throw Error('Missing party members');
    foe.reactionPolicy = { ...foe.reactionPolicy, counterspell: 'off' };
    ally.abilities = { ...ally.abilities, con: 46 };
    ally.pos = { x: 5, y: 0, z: 0 };
    ally.hp.current = ally.hp.max;

    // Cleric casts Circle of Power -> ally within 30 ft gets circleWard benefit on save.
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'circleOfPower', slotLevel: 5, targets: {} },
      bundle,
      undefined,
      out,
    );
    expect(caster.statuses.some((s) => s.statusId === 'circleOfPower')).toBe(true);
    expect(bundle.statuses.circleOfPower?.auras?.[0]?.id).toBe('circleWard');

    // Simulate enemy-owned dawn & moveDawn hazards triggering nested saveEffect against the warded ally.
    const dawnHazard: HazardInstance = {
      id: 'hz-dawn',
      hazard: 'dawn',
      ownerId: 'foe',
      center: { x: 5, y: 0, z: 0 },
      radius: toMeters({ ft: 30 }),
      slotLevel: 5,
    };
    state.hazards.push(dawnHazard);
    const hpBefore = ally.hp.current;
    turnEndRules(state, 'ally', bundle, undefined, out);
    expect(ally.hp.current).toBe(hpBefore);
    expect(out.some((e) => e.t === 'roll' && e.roll.who === 'ally' && e.roll.mode === 'advantage')).toBe(true);

    // Move Dawn normalization: event.action 'moveDawn' still receives circleWard protection.
    foe.concentration = { actionId: 'dawn', statusIds: [], slotLevel: 5 };
    foe.grantedActions = [{ id: 'ga-md', action: 'moveDawn', sourceId: 'foe', duration: 'concentration' }];
    delete ally.usage;
    resetTurn(state, 'foe');
    ally.pos = { x: 18, y: 0, z: 0 };
    caster.pos = { x: 15, y: 0, z: 0 };
    const outMove: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: 'foe', action: 'moveDawn', targets: { point: { x: 18, y: 0, z: 0 } } },
      bundle,
      undefined,
      outMove,
    );
    expect(outMove.some((e) => e.t === 'roll' && e.roll.who === 'ally' && e.roll.mode === 'advantage')).toBe(true);
    expect(ally.hp.current).toBe(hpBefore);

    // Leaving the 30 ft circle removes circleWard immediately on the next save.
    ally.pos = { x: 40, y: 0, z: 0 };
    dawnHazard.center = { x: 40, y: 0, z: 0 };
    delete ally.usage;
    resetTurn(state, 'ally');
    const outFar: GameEvent[] = [];
    turnEndRules(state, 'ally', bundle, undefined, outFar);
    expect(outFar.some((e) => e.t === 'roll' && e.roll.who === 'ally' && e.roll.mode === 'advantage')).toBe(false);
    expect(ally.hp.current).toBeLessThan(hpBefore);
  });

  it('conjureElemental checks free space, skips triggerOnCreate, uses chosen element, and clears restraint on exit', () => {
    const { state, bundle, out } = makeBattle({
      casterClass: 'wizard',
      subclassId: 'evoker',
      alphaExtraSpells: ['conjureElemental'],
    });
    const caster = state.entities.caster;
    const foe = state.entities.foe;
    if (!caster || !foe) throw Error('Missing actors');
    caster.abilities = { ...caster.abilities, int: 22 };
    foe.pos = { x: 6, y: 0, z: 0 };
    foe.hp.max = 200;
    foe.hp.current = 200;
    foe.abilities = { ...foe.abilities, dex: 1 };

    // Occupied point rejected by elementalSpaceFree.
    const occupied = validateAction(
      state,
      'caster',
      'conjureElemental',
      { point: { x: 6, y: 0, z: 0 } },
      { slotLevel: 5, variant: 'air' },
      bundle,
    );
    expect(occupied.ok).toBe(false);
    expect(occupied.reasons.some((r) => r.code === 'invalidPoint')).toBe(true);

    // Free space within 5 ft of foe (10 ft hazard radius) succeeds without triggerOnCreate damage.
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: 'caster',
        action: 'conjureElemental',
        slotLevel: 6,
        variant: 'air',
        targets: { point: { x: 4, y: 0, z: 0 } },
      },
      bundle,
      undefined,
      out,
    );
    expect(findDamageEvents(out, 'foe')).toHaveLength(0);

    // Start of foe's turn: fails DEX save -> takes 9d8 thunder (slot 6 upcast) + elementalRestraint.
    resetTurn(state, 'foe');
    const outFail: GameEvent[] = [];
    turnStartRules(state, 'foe', bundle, undefined, outFail);
    const firstHits = findDamageEvents(outFail, 'foe');
    expect(firstHits).toHaveLength(1);
    expect(firstHits[0]?.type).toBe('thunder');
    expect(foe.statuses.some((s) => s.statusId === 'elementalRestraint')).toBe(true);

    // Repeat start of turn while restrained: 5d8 thunder (elementalRestraintDice at slot 6).
    resetTurn(state, 'foe');
    const outRepeat: GameEvent[] = [];
    turnStartRules(state, 'foe', bundle, undefined, outRepeat);
    const repeatHits = findDamageEvents(outRepeat, 'foe');
    expect(repeatHits).toHaveLength(1);
    expect(repeatHits[0]?.type).toBe('thunder');
    expect(repeatHits[0]?.parts.flatMap((p) => p.rolls)).toHaveLength(5);

    // Forced movement out of the zone removes elementalRestraint via syncElementalRestraint.
    resolveMove(
      state,
      {
        actor: 'foe',
        path: [
          { x: 6, y: 0, z: 0 },
          { x: 20, y: 0, z: 0 },
        ],
        kind: 'walk',
      },
      bundle,
      undefined,
      out,
    );
    expect(foe.statuses.some((s) => s.statusId === 'elementalRestraint')).toBe(false);

    // Save success deals 0 damage (not half).
    const {
      state: sPass,
      bundle: bPass,
      out: oPass,
    } = makeBattle({
      casterClass: 'wizard',
      alphaExtraSpells: ['conjureElemental'],
    });
    const foePass = sPass.entities.foe;
    if (!foePass) throw Error('Missing foePass');
    foePass.pos = { x: 6, y: 0, z: 0 };
    foePass.abilities = { ...foePass.abilities, dex: 46 };
    resolveAction(
      sPass,
      {
        t: 'useAction',
        actor: 'caster',
        action: 'conjureElemental',
        slotLevel: 5,
        variant: 'earth',
        targets: { point: { x: 4, y: 0, z: 0 } },
      },
      bPass,
      undefined,
      oPass,
    );
    resetTurn(sPass, 'foe');
    turnStartRules(sPass, 'foe', bPass, undefined, oPass);
    expect(findDamageEvents(oPass, 'foe')).toHaveLength(0);
    expect(foePass.statuses.some((s) => s.statusId === 'elementalRestraint')).toBe(false);
  });

  it('conjureElemental ignores unrelated restrained statuses and maps earth/water elements properly', () => {
    const { state, bundle, out } = makeBattle({
      casterClass: 'wizard',
      alphaExtraSpells: ['conjureElemental'],
    });
    const caster = state.entities.caster;
    const foe = state.entities.foe;
    if (!caster || !foe) throw Error('Missing actors');
    caster.abilities = { ...caster.abilities, int: 22 };
    foe.hp.max = 500;
    foe.hp.current = 500;
    foe.pos = { x: 6, y: 0, z: 0 };
    foe.abilities = { ...foe.abilities, dex: 46 };
    applyStatus(state, 'foe', 'restrained', { sourceId: 'caster', duration: 'permanent' }, bundle, out);

    resolveAction(
      state,
      {
        t: 'useAction',
        actor: 'caster',
        action: 'conjureElemental',
        slotLevel: 5,
        variant: 'earth',
        targets: { point: { x: 4, y: 0, z: 0 } },
      },
      bundle,
      undefined,
      out,
    );
    resetTurn(state, 'foe');
    turnStartRules(state, 'foe', bundle, undefined, out);
    // High DEX passes the save -> 0 damage even with unrelated `restrained` from the same caster!
    expect(findDamageEvents(out, 'foe')).toHaveLength(0);

    // Lower DEX -> takes bludgeoning damage for earth variant.
    foe.abilities = { ...foe.abilities, dex: 1 };
    resetTurn(state, 'foe');
    const outEarth: GameEvent[] = [];
    turnStartRules(state, 'foe', bundle, undefined, outEarth);
    expect(findDamageEvents(outEarth, 'foe')[0]?.type).toBe('bludgeoning');

    // Water variant deals cold damage; fire variant deals fire damage.
    for (const [variant, expectedType] of [
      ['water', 'cold'],
      ['fire', 'fire'],
    ] as const) {
      resetTurn(state, 'caster');
      resolveAction(
        state,
        {
          t: 'useAction',
          actor: 'caster',
          action: 'conjureElemental',
          slotLevel: 5,
          variant,
          targets: { point: { x: 4, y: 0, z: 0 } },
        },
        bundle,
        undefined,
        out,
      );
      resetTurn(state, 'foe');
      const outVar: GameEvent[] = [];
      turnStartRules(state, 'foe', bundle, undefined, outVar);
      expect(findDamageEvents(outVar, 'foe')[0]?.type).toBe(expectedType);
    }
  });

  it('clamps cloudkill drift to map bounds, stops at solid walls, disperses on wind, and remembers transmutedSpell', () => {
    const map = flatMap(20, 20);
    const { state, bundle, out } = makeBattle({
      casterClass: 'sorcerer',
      alphaExtraSpells: ['cloudkill', 'gustOfWind', 'transmutedSpell'],
    });
    const caster = state.entities.caster;
    if (!caster) throw Error('Missing caster');
    caster.abilities = { ...caster.abilities, cha: 22 };
    caster.pos = { x: 0, y: 0, z: 0 };
    caster.resources.sorceryPoints = { current: 10, max: 10 };

    // Transmuted Spell (cold) -> rememberHazardMagic stores transmutedType on concentration.
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'transmutedSpell', variant: 'cold', targets: {} },
      bundle,
      map,
      out,
    );
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'cloudkill', slotLevel: 5, targets: { point: { x: 19, y: 0, z: 0 } } },
      bundle,
      map,
      out,
    );
    expect(caster.concentration?.transmutedType).toBe('cold');

    // Drift clamps to x = 20 instead of escaping to x = 22.
    turnStartRules(state, 'caster', bundle, map, out);
    expect(state.hazards[0]?.center.x).toBe(20);

    // Foe inside takes cold damage instead of poison.
    const foe = state.entities.foe;
    if (!foe) throw Error('Missing foe');
    foe.pos = { x: 19, y: 0, z: 0 };
    foe.abilities = { ...foe.abilities, con: 1 };
    resetTurn(state, 'foe');
    const outTick: GameEvent[] = [];
    turnEndRules(state, 'foe', bundle, map, outTick);
    expect(findDamageEvents(outTick, 'foe')[0]?.type).toBe('cold');

    // Solid wall blocks drift.
    state.hazards.push({
      id: 'hz-wall',
      hazard: 'wallOfForce',
      shape: 'line',
      center: { x: 15, y: 0, z: -5 },
      end: { x: 15, y: 0, z: 5 },
      radius: 10,
      width: 0.3,
    });
    const ck = state.hazards.find((h) => h.hazard === 'cloudkill');
    if (!ck) throw Error('Missing cloudkill');
    ck.center = { x: 13.5, y: 0, z: 0 };
    caster.pos = { x: 0, y: 0, z: 0 };
    turnStartRules(state, 'caster', bundle, map, out);
    expect(ck.center.x).toBeLessThan(15);

    // Gust of Wind disperses Cloudkill and ends concentration.
    resetTurn(state, 'caster');
    caster.pos = { x: 0, y: 0, z: 0 };
    const wallIdx = state.hazards.findIndex((h) => h.hazard === 'wallOfForce');
    if (wallIdx >= 0) state.hazards.splice(wallIdx, 1);
    ck.center = { x: 10, y: 0, z: 0 };
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: 'caster',
        action: 'gustOfWind',
        slotLevel: 2,
        targets: { point: { x: 12, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } },
      },
      bundle,
      map,
      out,
    );
    expect(state.hazards.some((h) => h.hazard === 'cloudkill')).toBe(false);
    expect(caster.concentration?.actionId).not.toBe('cloudkill');
  });

  it('centers holyBurst on the holyWeapon bearer and applies repeatable holyBurstBlindness', () => {
    const { state, bundle, out } = makeBattle({
      casterClass: 'cleric',
      alphaExtraSpells: ['holyWeapon'],
      includeAlly: true,
      includeSecondEnemy: true,
    });
    const caster = state.entities.caster;
    const ally = state.entities.ally;
    const foeNearAlly = state.entities.foe;
    const foeNearCaster = state.entities.foe2;
    if (!caster || !ally || !foeNearAlly || !foeNearCaster) throw Error('Missing actors');
    caster.abilities = { ...caster.abilities, wis: 22 };
    caster.pos = { x: 0, y: 0, z: 0 };
    ally.pos = { x: 20, y: 0, z: 0 };
    foeNearAlly.pos = { x: 22, y: 0, z: 0 };
    foeNearCaster.pos = { x: 2, y: 0, z: 0 };
    foeNearAlly.hp.max = 200;
    foeNearAlly.hp.current = 200;
    foeNearAlly.abilities = { ...foeNearAlly.abilities, con: 1 };
    foeNearCaster.hp.max = 200;
    foeNearCaster.hp.current = 200;

    // Cleric buffs ally with Holy Weapon.
    ally.pos = { x: 1, y: 0, z: 0 };
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'holyWeapon', slotLevel: 5, targets: { entities: ['ally'] } },
      bundle,
      undefined,
      out,
    );
    ally.pos = { x: 20, y: 0, z: 0 };
    expect(ally.statuses.some((s) => s.statusId === 'holyWeapon')).toBe(true);

    // Burst emanates from ally (20,0,0), hitting foeNearAlly (22,0,0) and sparing foeNearCaster (2,0,0).
    resetTurn(state, 'caster');
    const outBurst: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'holyBurst', targets: {} },
      bundle,
      undefined,
      outBurst,
    );
    expect(findDamageEvents(outBurst, 'foe').length).toBeGreaterThan(0);
    expect(findDamageEvents(outBurst, 'foe2')).toHaveLength(0);
    expect(foeNearAlly.statuses.some((s) => s.statusId === 'holyBurstBlindness')).toBe(true);
    expect(caster.concentration).toBeUndefined();

    // End-of-turn CON save removes holyBurstBlindness.
    foeNearAlly.abilities = { ...foeNearAlly.abilities, con: 46 };
    resetTurn(state, 'foe');
    turnEndRules(state, 'foe', bundle, undefined, out);
    expect(foeNearAlly.statuses.some((s) => s.statusId === 'holyBurstBlindness')).toBe(false);
  });

  it('banishingSmite applies non-permanent banish without saves, spares corpses, and supports crit opening', () => {
    // 1. Guaranteed banish (55 HP - 5..50 force = 5..50 HP remaining), extraplanar fey returns on end.
    const { state, bundle, out } = makeBattle({
      casterClass: 'paladin',
      alphaExtraSpells: ['banishingSmite'],
      betaTemplate: 'goblin', // fey (extraplanar)
    });
    const caster = state.entities.caster;
    const foe = state.entities.foe;
    if (!caster || !foe) throw Error('Missing actors');
    foe.hp.max = 120;
    foe.hp.current = 55;
    foe.abilities = { ...foe.abilities, cha: 46 };

    applyStatus(
      state,
      'foe',
      'banishingSmiteOpening',
      {
        sourceId: 'caster',
        duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
        params: { crit: false },
      },
      bundle,
      out,
    );
    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'banishingSmite', slotLevel: 5, targets: { entities: ['foe'] } },
      bundle,
      undefined,
      out,
    );
    const hit = findDamageEvents(out, 'foe')[0];
    expect(hit?.type).toBe('force');
    expect(hit?.parts.flatMap((p) => p.rolls)).toHaveLength(5);
    const banishedInst = foe.statuses.find((s) => s.statusId === 'banished');
    expect(banishedInst?.params?.temporaryBanish).toBe(true);
    // Even with huge CHA, end-of-turn save is skipped.
    resetTurn(state, 'foe');
    const outTurn: GameEvent[] = [];
    turnEndRules(state, 'foe', bundle, undefined, outTurn);
    expect(outTurn.some((e) => e.t === 'roll' && e.roll.who === 'foe')).toBe(false);
    expect(foe.statuses.some((s) => s.statusId === 'banished')).toBe(true);
    // Ending concentration returns even extraplanar fey (fled remains falsy).
    endConcentration(state, 'caster', bundle, out, { expiredNaturally: true });
    expect(foe.statuses.some((s) => s.statusId === 'banished')).toBe(false);
    expect(foe.fled).toBeFalsy();

    // 2. Crit opening doubles 5d10 -> 10d10; lethal damage spares corpse and ends empty concentration.
    const {
      state: sCrit,
      bundle: bCrit,
      out: oCrit,
    } = makeBattle({
      casterClass: 'paladin',
      alphaExtraSpells: ['banishingSmite'],
      betaTemplate: 'goblin',
    });
    const critCaster = sCrit.entities.caster;
    const critFoe = sCrit.entities.foe;
    if (!critCaster || !critFoe) throw Error('Missing actors');
    critFoe.hp.max = 120;
    critFoe.hp.current = 4;
    applyStatus(
      sCrit,
      'foe',
      'banishingSmiteOpening',
      { sourceId: 'caster', duration: { until: 'endOfTurn', whose: 'self', which: 'current' }, params: { crit: true } },
      bCrit,
      oCrit,
    );
    resolveAction(
      sCrit,
      { t: 'useAction', actor: 'caster', action: 'banishingSmite', slotLevel: 5, targets: { entities: ['foe'] } },
      bCrit,
      undefined,
      oCrit,
    );
    expect(findDamageEvents(oCrit, 'foe')[0]?.parts.flatMap((p) => p.rolls)).toHaveLength(10);
    expect(critFoe.statuses.some((s) => s.statusId === 'banished')).toBe(false);
    expect(critCaster.concentration).toBeUndefined();
  });

  it('applies empoweredEvocation once per cast on dawn and enforces 3D sphere/cylinder volumes', () => {
    const { state, bundle, out } = makeBattle({
      casterClass: 'wizard',
      subclassId: 'evoker',
      alphaExtraSpells: ['dawn'],
      includeSecondEnemy: true,
    });
    const caster = state.entities.caster;
    const foe1 = state.entities.foe;
    const foe2 = state.entities.foe2;
    if (!caster || !foe1 || !foe2) throw Error('Missing actors');
    caster.abilities = { ...caster.abilities, int: 18 };
    foe1.abilities = { ...foe1.abilities, con: 1 };
    foe2.abilities = { ...foe2.abilities, con: 1 };
    foe1.hp.max = 200;
    foe1.hp.current = 200;
    foe2.hp.max = 200;
    foe2.hp.current = 200;
    foe1.pos = { x: 10, y: 0, z: 0 };
    foe2.pos = { x: 12, y: 0, z: 0 };

    resolveAction(
      state,
      { t: 'useAction', actor: 'caster', action: 'dawn', slotLevel: 5, targets: { point: { x: 10, y: 0, z: 0 } } },
      bundle,
      undefined,
      out,
    );
    expect(caster.concentration?.empoweredUsed).toBe(true);
    const dmg1 = findDamageEvents(out, 'foe')[0];
    const dmg2 = findDamageEvents(out, 'foe2')[0];
    expect(dmg1?.parts[0]?.bonus).toBe(4);
    expect(dmg2?.parts[0]?.bonus ?? 0).toBe(0);

    // 3D sphere vs 40-ft cylinder volume contact.
    const ckHazard: HazardInstance = {
      id: 'ck',
      hazard: 'cloudkill',
      center: { x: 0, y: 0, z: 0 },
      radius: toMeters({ ft: 20 }),
    };
    const dawnHazard: HazardInstance = {
      id: 'dn',
      hazard: 'dawn',
      center: { x: 0, y: 0, z: 0 },
      radius: toMeters({ ft: 30 }),
    };
    expect(touchesHazard({ size: 'medium' }, { x: 5, y: 5, z: 0 }, ckHazard, bundle)).toBe(false);
    expect(touchesHazard({ size: 'medium' }, { x: 5, y: 10, z: 0 }, dawnHazard, bundle)).toBe(true);
    expect(touchesHazard({ size: 'medium' }, { x: 5, y: 15, z: 0 }, dawnHazard, bundle)).toBe(false);
  });

  it('ships complete RU/EN localization parity in qa5.{ru,en}.json', () => {
    const ru = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../content/packs/core-srd521/qa5.ru.json', import.meta.url)), 'utf8'),
    ) as Record<string, string>;
    const en = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../content/packs/core-srd521/qa5.en.json', import.meta.url)), 'utf8'),
    ) as Record<string, string>;
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(ru)) {
      expect(v.trim().length, `ru:${k}`).toBeGreaterThan(0);
      expect((en[k] ?? '').trim().length, `en:${k}`).toBeGreaterThan(0);
    }
    for (const statusId of ['banishingSmiteOpening', 'elementalRestraint', 'holyBurstBlindness']) {
      expect(ru[`content.core-srd521.status.${statusId}.name`]).toBeTruthy();
      expect(ru[`content.core-srd521.status.${statusId}.desc`]).toBeTruthy();
    }
    for (const variant of ['fire', 'air', 'earth', 'water']) {
      expect(ru[`content.core-srd521.action.conjureElemental.variant.${variant}.name`]).toBeTruthy();
    }
  });
});
