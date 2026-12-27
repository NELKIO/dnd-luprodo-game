import { ENCOUNTER_PRESETS, loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  activeStatusIds,
  applyCommand,
  applyDamage,
  applyStatus,
  type ContentBundle,
  compileMap,
  concentrationCheck,
  createInitialState,
  createRng,
  defaultSpellSlotLevel,
  effectiveAction,
  type GameEvent,
  type GameState,
  mysticArcanumOptions,
  queries,
  resolveAction,
  rest,
  rollDie,
  startConcentration,
  turnEndRules,
  turnStartRules,
  validateAction,
  WIZARD_PREPARED,
  XP_FOR_LEVEL,
} from '@luprodo/rules';
import { rollSave } from '@luprodo/rules/src/rolls/save';
import { describe, expect, it } from 'vitest';
import {
  buildCreatureTemplate,
  chooseAiCommand,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  evaluateAiReaction,
  exportCharacterJson,
  importCharacterJson,
  levelChoices,
  levelOptions,
  listCustomCharacters,
  MAX_PLAYABLE_LEVEL,
  type StorageLike,
  saveCustomCharacter,
  validateBattleConfig,
  validateCharacterDraft,
} from '../src';
import { upcastLevels } from '../src/client/common';

const content = loadBundle(STAGE0_PACKS);

const testMap = compileMap({
  id: 'l14-test-map',
  name: 'l14-test-map',
  size: { w: 16, d: 16 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: [
    { id: 'hero', entityTemplate: 'hero', faction: 'party', pos: { x: 4, y: 0, z: 4 }, facing: 0 },
    { id: 'foe', entityTemplate: 'foe', faction: 'hostile', pos: { x: 8, y: 0, z: 4 }, facing: Math.PI },
  ],
});

function seedWhere(sides: number[], match: (rolls: number[]) => boolean): string {
  for (let i = 0; i < 20_000; i++) {
    const seed = `l14-seed-${i}`;
    const rng = createRng(seed);
    const rolls = sides.map((s) => rollDie(rng, s));
    if (match(rolls)) return seed;
  }
  throw new Error('No seed matched');
}

const roll20Low = seedWhere([20], ([r]) => r === 2);

function makeHeroVsFoe(
  draft: ReturnType<typeof createDefaultDraft>,
  foeTemplateId = 'titanIronGolem',
  seed = roll20Low,
  bundle: ContentBundle = content,
) {
  const heroTemplate = buildCreatureTemplate(draft, bundle);
  const fullBundle = { ...bundle, creatures: { ...bundle.creatures, [heroTemplate.id]: heroTemplate } };
  const state = createInitialState({
    seed,
    map: testMap,
    content: fullBundle,
    scenario: {
      id: 'l14-test',
      mapId: testMap.def.id,
      party: [{ templateId: heroTemplate.id, spawnId: 'hero', controller: 'p1' }],
      npcs: [{ templateId: foeTemplateId, spawnId: 'foe', faction: 'hostile' }],
      encounters: {},
      dialogues: [],
    },
  });
  const hero = state.entities.hero;
  const foe = state.entities.foe;
  if (!hero || !foe) throw new Error('Missing test entities');
  const out: GameEvent[] = [];
  return { state, hero, foe, bundle: fullBundle, out };
}

function resetTurn(state: GameState, actorId: string) {
  state.mode = 'combat';
  state.combat = {
    round: 1,
    index: 0,
    order: [{ entityId: actorId, initiative: 15, tiebreak: 0 }],
    turn: {
      actorId,
      movementLeft: 12,
      actionUsed: 0,
      bonusUsed: false,
      attacksLeft: 0,
      hasteUsed: false,
      surgeActionsLeft: 0,
      moved: false,
      spellSlotSpentThisTurn: false,
      reactionUsed: {},
    },
  };
}

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('Wave 2C live combat mechanics', () => {
  function duel(cls: string, level = 14, boss = 'vampireDreadLord') {
    const ctx = makeHeroVsFoe(createDefaultDraft(cls, content, { level }), boss);
    const { state, hero, foe, bundle, out } = ctx;
    resetTurn(state, hero.id);
    foe.pos.x = hero.pos.x + 1.5;
    hero.reactions = [];
    foe.reactions = [];
    const act = (action: string, entities: string[] = [], variant?: string, actor = hero.id) => {
      const targets = { entities };
      const options = { variant };
      expect(validateAction(state, actor, action, targets, options, bundle).reasons, action).toEqual([]);
      resolveAction(state, { t: 'useAction', actor, action, targets, variant }, bundle, undefined, out);
    };
    return { ...ctx, act };
  }
  it('grants advantage only to the fighter after a miss and consumes it on the next attack', () => {
    const { state, hero, foe, bundle, out, act } = duel('fighter', 13);
    expect(hero.resources.indomitable?.max).toBe(2);
    state.rng.bias = 'min';
    act('meleeAttack', [foe.id]);
    expect(activeStatusIds(foe, bundle)).toContain('studiedAttacks');
    state.rng.bias = 'max';
    act('meleeAttack', [foe.id]);
    expect(out.filter((e) => e.t === 'roll' && e.roll.kind === 'attack').at(-1)).toMatchObject({
      roll: { mode: 'advantage' },
    });
    expect(activeStatusIds(foe, bundle)).not.toContain('studiedAttacks');
  });
  it.each(['staggering', 'sundering'])('resolves %s on a hit, with no second Brutal Strike this turn', (variant) => {
    const { state, hero, foe, bundle, act, out } = duel('barbarian', 13);
    state.rng.bias = 'max';
    act('recklessAttack');
    act('brutalStrike', [], variant);
    act('meleeAttack', [foe.id]);
    expect(activeStatusIds(foe, bundle)).toContain(`${variant}Blow`);
    expect(validateAction(state, hero.id, 'brutalStrike', {}, { variant }, bundle).ok).toBe(false);
    if (variant === 'staggering') {
      const test = rollSave(
        state,
        { kind: 'save', who: foe.id, ability: 'dex', target: { kind: 'DC', value: 10 } },
        bundle,
        out,
      );
      expect(test.mode).toBe('disadvantage');
      expect(activeStatusIds(foe, bundle)).not.toContain('staggeredSave');
      expect(activeStatusIds(foe, bundle)).toContain('staggeringBlow');
    }
  });
  it('avoids damage checks only for Hunter’s Mark and spends Nature’s Veil as a bonus action', () => {
    const { state, hero, bundle, act, out } = duel('ranger');
    expect(hero.resources.huntersMarkFree?.max).toBe(5);
    startConcentration(state, hero.id, 'huntersMark', bundle, out);
    concentrationCheck(state, hero.id, 80, bundle, out);
    expect(out.some((e) => e.t === 'roll')).toBe(false);
    act('naturesVeil');
    expect(activeStatusIds(hero, bundle)).toContain('invisible');
    expect(state.combat?.turn.bonusUsed).toBe(true);
    startConcentration(state, hero.id, 'entangle', bundle, out);
    concentrationCheck(state, hero.id, 80, bundle, out);
    expect(out.some((e) => e.t === 'roll')).toBe(true);
  });
  it('grants all saves and a single Focus retry on failure', () => {
    const { hero, state, bundle, out } = duel('monk');
    expect(new Set(hero.proficiencies.saves).size).toBe(6);
    const focus = hero.resources.focus?.current ?? 0;
    hero.reactionPolicy.disciplinedSurvivor = 'auto';
    state.rng.bias = 'min';
    rollSave(state, { kind: 'save', who: hero.id, ability: 'int', target: { kind: 'DC', value: 30 } }, bundle, out);
    expect(hero.resources.focus?.current).toBe(focus - 1);
    expect(out.filter((e) => e.t === 'roll')).toHaveLength(2);
    expect(out.some((e) => e.t === 'reactionUsed' && e.reaction === 'disciplinedSurvivor')).toBe(true);
  });
  it('counts proficiency on death saves and allows a downed monk to spend Focus', () => {
    const { hero, state, bundle, out } = duel('monk');
    hero.hp.current = 0;
    hero.life.state = 'downed';
    hero.reactionPolicy.disciplinedSurvivor = 'auto';
    const before = hero.resources.focus?.current ?? 0;
    state.rng.bias = 'min';
    const roll = rollSave(state, { kind: 'deathSave', who: hero.id }, bundle, out);
    expect(roll.total).toBe(6);
    expect(out.filter((e) => e.t === 'roll')).toHaveLength(2);
    expect(hero.resources.focus?.current).toBe(before - 1);
  });
  it.each([12, 13])('deflects an attack dealing only necrotic damage from monk level 13 (L%i)', (level) => {
    const { hero, foe, state, bundle, out, act } = duel('monk', level);
    resetTurn(state, foe.id);
    hero.reactions = ['deflectAttacks'];
    hero.reactionPolicy.deflectAttacks = 'auto';
    state.rng.bias = 'max';
    act('vampireBite', [hero.id], undefined, foe.id);
    expect(out.some((e) => e.t === 'reactionUsed' && e.reaction === 'deflectAttacks')).toBe(level === 13);
    expect(activeStatusIds(hero, bundle)).not.toContain('unconscious');
  });
  it('doubles Divine Strike dice on a level 14 cleric’s weapon hit', () => {
    const { state, foe, out, act } = duel('cleric');
    state.rng.bias = 'max';
    act('meleeAttack', [foe.id]);
    expect(out).toContainEqual(expect.objectContaining({ t: 'damage', type: 'radiant', amount: 32 }));
  });
  it('allows one free temporary HP grant after dealing cleric cantrip damage', () => {
    const { state, hero, foe, bundle, out } = makeHeroVsFoe({
      ...createDefaultDraft('cleric', content, { level: 14 }),
      blessedStrikesId: 'potentSpellcastingCleric',
    });
    resetTurn(state, hero.id);
    state.rng.bias = 'min';
    foe.resources.legendaryResistance = { current: 0, max: 3 };
    const action = 'improvedBlessedStrikes',
      targets = { entities: [hero.id] };
    const available = () => validateAction(state, hero.id, action, targets, {}, bundle).ok;
    expect(available()).toBe(false);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'sacredFlame', targets: { entities: [foe.id] } },
      bundle,
      undefined,
      out,
    );
    expect(available()).toBe(true);
    resolveAction(state, { t: 'useAction', actor: hero.id, action, targets }, bundle, undefined, out);
    expect(hero.hp.temp).toBe(2 * Math.floor((hero.abilities.wis - 10) / 2));
    expect(available()).toBe(false);
  });
  it('grants immunity after a successful repeat save against Frightful Presence', () => {
    const { state, hero, foe, bundle, out, act } = duel('wizard', 14, 'adultCrimsonDragon');
    resetTurn(state, foe.id);
    state.rng.bias = 'min';
    act('frightfulPresence', [], undefined, foe.id);
    expect(activeStatusIds(hero, bundle)).toContain('frightened');
    resetTurn(state, hero.id);
    state.rng.bias = 'max';
    turnEndRules(state, hero.id, bundle, undefined, out);
    expect(activeStatusIds(hero, bundle)).not.toContain('frightened');
    expect(activeStatusIds(hero, bundle)).toContain('frightfulImmune');
  });
  it('removes implied paralysis with Restoring Touch for 5 points, not available at L13', () => {
    for (const level of [13, 14]) {
      const { state, hero, foe, bundle, out, act } = duel('paladin', level);
      foe.faction = 'party';
      applyStatus(state, foe.id, 'eyeRayParalyzed', { sourceId: hero.id }, bundle, out);
      expect(
        validateAction(state, hero.id, 'layOnHands', { entities: [foe.id] }, { variant: 'paralyzed' }, bundle).ok,
      ).toBe(level === 14);
      if (level === 14) {
        const before = hero.resources.layOnHands?.current ?? 0;
        act('layOnHands', [foe.id], 'paralyzed');
        expect(hero.resources.layOnHands?.current).toBe(before - 5);
        expect(activeStatusIds(foe, bundle)).not.toContain('paralyzed');
      }
    }
  });
  it('heals on a vampiric bite and suppresses regeneration for one turn after radiant damage', () => {
    const { hero, foe, state, bundle, act, out } = duel('fighter');
    resetTurn(state, foe.id);
    state.rng.bias = 'max';
    foe.hp.current = 50;
    const hp = hero.hp.current;
    act('vampireBite', [hero.id], undefined, foe.id);
    expect(foe.hp.current).toBeGreaterThan(50);
    expect(foe.hp.current - 50).toBe(hp - hero.hp.current);
    resetTurn(state, hero.id);
    applyDamage(state, foe.id, { source: hero.id, amount: 6, crit: false, type: 'radiant', parts: [] }, bundle, out);
    const burned = foe.hp.current;
    resetTurn(state, foe.id);
    turnStartRules(state, foe.id, bundle, undefined, out);
    expect(foe.hp.current).toBe(burned);
    turnEndRules(state, foe.id, bundle, undefined, out);
    turnStartRules(state, foe.id, bundle, undefined, out);
    expect(foe.hp.current).toBe(burned + 20);
  });
  it('rotates a live suppression cone and resolves three independent eye saves', () => {
    const { hero, foe, state, bundle, act, out } = duel('wizard', 14, 'starspawnBeholder');
    hero.actions.push('fireBolt');
    foe.facing = Math.PI / 2;
    expect(validateAction(state, hero.id, 'fireBolt', { entities: [foe.id] }, {}, bundle).ok).toBe(true);
    foe.facing = -Math.PI / 2;
    expect(validateAction(state, hero.id, 'fireBolt', { entities: [foe.id] }, {}, bundle).ok).toBe(false);
    state.rng.bias = 'max';
    resetTurn(state, foe.id);
    act('eyeRayVolley', [hero.id], undefined, foe.id);
    expect(out.filter((e) => e.t === 'roll' && e.roll.kind === 'save')).toHaveLength(3);
  });
  it.each(['stormTempestGiant', 'vampireDreadLord', 'starspawnBeholder', 'adultCrimsonDragon'])(
    '%s uses and recharges its own legendary pool',
    (boss) => {
      const { hero, foe, state, bundle, out } = duel('fighter', 14, boss);
      const pool = foe.resources.legendaryActions;
      if (!pool) throw new Error('Missing pool');
      turnEndRules(state, hero.id, bundle, undefined, out);
      expect(out.some((e) => e.t === 'legendaryAction' && e.who === foe.id)).toBe(true);
      expect(pool.current).toBe(pool.max - 1);
      turnStartRules(state, foe.id, bundle, undefined, out);
      expect(pool.current).toBe(pool.max);
    },
  );
  it.each(['tempestCourt', 'crimsonCataclysm', 'astralEyeCitadel'])(
    'runs %s with AI on both sides, including circle VII and legendary actions',
    (id) => {
      const preset = ENCOUNTER_PRESETS.find((p) => p.id === id);
      if (!preset) throw new Error(id);
      const session = createBattleSession(
        {
          arenaId: 'academyHall',
          mode: 'spectate',
          preset: 'sakura',
          seed: `tier14-${id}`,
          // The giant is now the court's only legendary combatant. Bring a melee challenger
          // instead of a second Wall of Fire caster who can obscure every target until it dies.
          alpha: (
            [
              'classFighter',
              'classWizard',
              'classBarbarian',
              id === 'tempestCourt' ? 'classPaladin' : 'classWarlock',
            ] as const
          ).map((slotId) => ({
            slotId,
            team: 'alpha',
            controller: 'ai',
            source: {
              kind: 'custom',
              draft: createArchetypeDraft(slotId, content, { level: preset.recommendedLevel }),
            },
          })),
          beta: preset.templateIds.map((templateId) => ({
            slotId: templateId,
            team: 'beta',
            controller: 'ai',
            source: { kind: 'template', templateId },
          })),
        },
        { autoAi: false },
      );
      try {
        let legendary = 0,
          spells = 0,
          turns = 0;
        for (let i = 0; i < 100 && session.getState().mode === 'combat'; i++) {
          const s = session.getState(),
            actor = s.combat?.turn.actorId,
            p = s.pendingReaction;
          if (!actor) throw new Error('Missing turn');
          const cmd = p
            ? { t: 'reaction' as const, promptId: p.id, ...evaluateAiReaction(s, p, session.content, session.map) }
            : chooseAiCommand(s, actor, session.content, session.map);
          const result = session.send(cmd);
          expect(result.ok, `${i} ${JSON.stringify(cmd)}`).toBe(true);
          if (!result.ok) break;
          for (const e of result.events) {
            if (e.t === 'legendaryAction') legendary++;
            if (e.t === 'turnStarted') turns++;
            if (e.t === 'actionDeclared' && content.actions[e.action]?.spell?.level === 7) spells++;
          }
        }
        expect(turns).toBeGreaterThan(4);
        expect(legendary).toBeGreaterThan(0);
        expect(spells).toBeGreaterThan(0);
      } finally {
        session.dispose?.();
      }
    },
    30000,
  );
});

describe('Wave 2C L13–14 creator, progression and Mystic Arcanum VII', () => {
  it('supports level 14 and enforces PB +5, slots and Fighter 5 feats', () => {
    expect(MAX_PLAYABLE_LEVEL).toBeGreaterThanOrEqual(14);

    const f12 = makeHeroVsFoe(createArchetypeDraft('classFighter', content, { level: 12 }));
    const f14Draft = createArchetypeDraft('classFighter', content, { level: 14 });
    expect(validateCharacterDraft(f14Draft, content).errors).toEqual([]);
    const f14 = makeHeroVsFoe(f14Draft);
    expect(queries.pb(f12.state, f12.hero.id, f12.bundle)).toBe(4);
    expect(queries.pb(f14.state, f14.hero.id, f14.bundle)).toBe(5);
    const fighterCls = content.classes.fighter;
    expect(fighterCls).toBeDefined();
    if (!fighterCls) throw new Error('Missing fighter class');
    const fighterOpts = levelOptions(content, fighterCls, 14, f14Draft);
    expect(fighterOpts.featLevels).toEqual([4, 6, 8, 12, 14]);
    expect(f14Draft.extraFeats?.[12]).toEqual({ featId: 'speedy', featAbility: 'con' });
    expect(f14Draft.extraFeats?.[14]?.featId).toBeDefined();

    // Full casters get circle VII slot [4, 3, 3, 3, 2, 1, 1]; Wizard prepares 17 at L13, 18 at L14.
    const wiz13 = createArchetypeDraft('classWizard', content, { level: 13 });
    const wiz14 = createArchetypeDraft('classWizard', content, { level: 14 });
    expect(validateCharacterDraft(wiz13, content).errors).toEqual([]);
    expect(validateCharacterDraft(wiz14, content).errors).toEqual([]);
    expect(buildCreatureTemplate(wiz13, content).resources?.spellSlot?.byLevelMax).toEqual([4, 3, 3, 3, 2, 1, 1]);
    expect(wiz13.preparedSpells).toHaveLength(WIZARD_PREPARED[12]);
    expect(wiz14.preparedSpells).toHaveLength(WIZARD_PREPARED[13]);

    // Half-casters gain circle IV slot [4, 3, 3, 1].
    for (const preset of ['classPaladin', 'classRanger'] as const) {
      const d = createArchetypeDraft(preset, content, { level: 13 });
      expect(validateCharacterDraft(d, content).errors).toEqual([]);
      expect(buildCreatureTemplate(d, content).resources?.spellSlot?.byLevelMax).toEqual([4, 3, 3, 1]);
    }

    // Third-casters (EK/AT) gain circle III slots [4, 3, 2].
    const ek13 = { ...createDefaultDraft('fighter', content, { level: 13, subclassId: 'eldritchKnight' }) };
    expect(validateCharacterDraft(ek13, content).errors).toEqual([]);
    expect(buildCreatureTemplate(ek13, content).resources?.spellSlot?.byLevelMax).toEqual([4, 3, 2]);
    const at13 = { ...createDefaultDraft('rogue', content, { level: 13, subclassId: 'arcaneTrickster' }) };
    expect(validateCharacterDraft(at13, content).errors).toEqual([]);
    expect(buildCreatureTemplate(at13, content).resources?.spellSlot?.byLevelMax).toEqual([4, 3, 2]);

    // Bard L13+ Magical Secrets exposes cleric/druid/wizard circle-VII spells.
    const bard13 = createArchetypeDraft('classBard', content, { level: 13 });
    const bardCls = content.classes.bard;
    expect(bardCls).toBeDefined();
    if (!bardCls) throw new Error('Missing bard class');
    const bardOpts = levelOptions(content, bardCls, 13, bard13);
    expect(bardOpts.features).toContain('magicalSecrets');
    expect(bardOpts.spells).toContain('conjureCelestial');
    expect(bardOpts.spells).toContain('delayedBlastFireball');
  });

  it('separates Mystic Arcanum VII (1/LR, circle 7 only) from VI and 3 fifth-circle pact slots (1/SR)', () => {
    const l12Draft = createArchetypeDraft('classWarlock', content, { level: 12 });
    const l13Draft = createArchetypeDraft('classWarlock', content, { level: 13 });
    expect(validateCharacterDraft(l13Draft, content).errors).toEqual([]);
    expect(makeHeroVsFoe(l12Draft).hero.resources.mysticArcanum7).toBeUndefined();

    const { state, hero, foe, bundle, out } = makeHeroVsFoe(l13Draft);
    const arc6 = hero.mysticArcanum?.[6];
    const arc7 = hero.mysticArcanum?.[7];
    expect(arc6).toBeDefined();
    expect(arc7).toBe('fingerOfDeath');
    if (!arc6 || !arc7) throw new Error('Missing mystic arcanum 6/7');

    expect(mysticArcanumOptions(bundle, 7)[0]).toBe('fingerOfDeath');
    expect(hero.features).toContain('mysticArcanum6');
    expect(hero.features).toContain('mysticArcanum7');
    expect(hero.actions).toContain(arc7);
    expect(hero.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
    expect(hero.resources.mysticArcanum7).toEqual({ current: 1, max: 1 });
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);

    const arc7Def = bundle.actions[arc7];
    expect(arc7Def).toBeDefined();
    if (!arc7Def) throw new Error('Missing arc7 action def');
    expect(defaultSpellSlotLevel(hero, arc7Def, bundle)).toBe(7);
    expect(effectiveAction(arc7Def, {}, hero).costs).toEqual([{ res: 'mysticArcanum7', amount: 1 }]);
    expect(upcastLevels(hero, arc7Def)).toBeUndefined();

    resetTurn(state, hero.id);
    const targets = arc7Def.targeting.type === 'area' ? { point: foe.pos } : { entities: [foe.id] };
    expect(validateAction(state, hero.id, arc7, targets, { slotLevel: 5 }, bundle).ok).toBe(false);
    expect(validateAction(state, hero.id, arc7, targets, { slotLevel: 6 }, bundle).ok).toBe(false);
    expect(validateAction(state, hero.id, arc7, targets, { slotLevel: 8 }, bundle).ok).toBe(false);
    expect(validateAction(state, hero.id, arc7, targets, {}, bundle).ok).toBe(true);

    resolveAction(state, { t: 'useAction', actor: hero.id, action: arc7, targets }, bundle, undefined, out);
    expect(hero.resources.mysticArcanum7?.current).toBe(0);
    expect(hero.resources.mysticArcanum6?.current).toBe(1);
    expect(hero.resources.spellSlot?.current).toBe(3);
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);

    // Second cast rejected until Long Rest.
    resetTurn(state, hero.id);
    expect(validateAction(state, hero.id, arc7, targets, {}, bundle).ok).toBe(false);

    // Spend one pact slot, then verify Short Rest restores pact slots but NOT Mystic Arcanum VII.
    const pactSpell = hero.actions.find((id) => {
      const sp = bundle.actions[id]?.spell;
      return sp && sp.level >= 1 && sp.level <= 5 && id !== arc6 && id !== arc7;
    });
    expect(pactSpell).toBeDefined();
    if (!pactSpell) throw new Error('Missing pact spell');
    const pDef = bundle.actions[pactSpell];
    const pTargets =
      pDef?.targeting.type === 'self'
        ? {}
        : pDef?.targeting.type === 'area'
          ? { point: foe.pos }
          : { entities: [foe.id] };
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: pactSpell, slotLevel: 5, targets: pTargets },
      bundle,
      undefined,
      out,
    );
    expect(hero.resources.spellSlot?.current).toBe(2);

    rest({ s: state, content: bundle, map: testMap, out }, 'short');
    expect(hero.resources.spellSlot?.current).toBe(3);
    expect(hero.resources.mysticArcanum7?.current).toBe(0);

    rest({ s: state, content: bundle, map: testMap, out }, 'long');
    expect(hero.resources.mysticArcanum7?.current).toBe(1);
    expect(hero.resources.mysticArcanum6?.current).toBe(1);
  });

  it('levels a Warlock L12 → L13 via levelUp command with Mystic Arcanum VII choice', () => {
    const l12Draft = createArchetypeDraft('classWarlock', content, { level: 12 });
    const { state, hero, bundle } = makeHeroVsFoe(l12Draft);
    const arc6 = hero.mysticArcanum?.[6];
    state.mode = 'exploration';
    delete state.combat;
    state.xp = XP_FOR_LEVEL[13] ?? 120_000;

    const choices = levelChoices(state, bundle, hero.id);
    expect(choices?.canConfirm).toBe(true);
    expect(choices?.mysticArcanum?.circle).toBe(7);
    expect(
      applyCommand(
        state,
        { t: 'levelUp', actor: hero.id, choice: { mysticArcanum: { 7: 'circleOfDeath' } } },
        bundle,
        testMap,
      ).ok,
    ).toBe(false);

    const chosen = choices?.mysticArcanum?.spells[0]?.id ?? 'fingerOfDeath';
    const ok = applyCommand(
      state,
      { t: 'levelUp', actor: hero.id, choice: { mysticArcanum: { 7: chosen } } },
      bundle,
      testMap,
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const leveled = ok.state.entities[hero.id];
    expect(leveled?.mysticArcanum?.[6]).toBe(arc6);
    expect(leveled?.mysticArcanum?.[7]).toBe(chosen);
    expect(leveled?.features).toContain('mysticArcanum7');
    expect(leveled?.resources.mysticArcanum7).toEqual({ current: 1, max: 1 });
  });

  it('accepts L14 and rejects over-cap builds in storage and battle config validation', () => {
    const wiz14 = createDefaultDraft('wizard', content, { level: 14 });
    const overCap = { ...wiz14, level: MAX_PLAYABLE_LEVEL + 1 };
    const store = memoryStorage();
    saveCustomCharacter(wiz14, store, content);
    expect(listCustomCharacters(store, content)).toHaveLength(1);
    expect(() => saveCustomCharacter(overCap, store, content)).toThrow('creator.invalidDraft: level');
    expect(() => importCharacterJson(exportCharacterJson(overCap), content)).toThrow('creator.invalidDraft: level');

    const firstAlpha = {
      team: 'alpha' as const,
      slotId: 'a1',
      controller: 'p1',
      source: { kind: 'custom' as const, draft: wiz14 },
    };
    const baseConfig = {
      arenaId: 'trialCourtyard',
      mode: 'pve' as const,
      preset: 'sakura' as const,
      seed: 'cap14',
      alpha: [firstAlpha],
      beta: [
        {
          team: 'beta' as const,
          slotId: 'b1',
          controller: 'ai',
          source: { kind: 'template' as const, templateId: 'scout' },
        },
      ],
    };
    expect(validateBattleConfig(baseConfig, content).ok).toBe(true);
    expect(
      validateBattleConfig(
        {
          ...baseConfig,
          alpha: [{ ...firstAlpha, source: { kind: 'custom' as const, draft: overCap } }],
        },
        content,
      ).ok,
    ).toBe(false);
  });

  it('localizes Mystic Arcanum VII feature and resource in EN and RU', () => {
    for (const lang of ['en', 'ru'] as const) {
      const dict = content.loc[lang];
      expect(dict['content.core-srd521.feature.mysticArcanum7.name']).toBeTruthy();
      expect(dict['content.core-srd521.feature.mysticArcanum7.desc']).toBeTruthy();
      expect(dict['content.core-srd521.resource.mysticArcanum7.name']).toBeTruthy();
      expect(dict['content.core-srd521.resource.mysticArcanum7.desc']).toBeTruthy();
    }
  });
});
