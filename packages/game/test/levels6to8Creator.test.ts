import { loadBundle, PUBLIC_PACKS, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, compileMap, createInitialState, queries, startCombat } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  ALL_BATTLE_PRESETS,
  buildCreatureTemplate,
  type CharacterDraft,
  chooseAiCommand,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  evaluateAiReaction,
  exportCharacterJson,
  getCreatorCatalog,
  importCharacterJson,
  levelOptions,
  validateCharacterDraft,
} from '../src';
import { scoreCandidates } from '../src/ai/score';

const bundle = loadBundle(STAGE0_PACKS);
const publicBundle = loadBundle(PUBLIC_PACKS);

describe('Levels 6–8 Creator, Multi-ASI/Feat & Class Progression', () => {
  it('exposes levels 1–20 in catalog and builds valid characters for all 12 classes × all subclasses at levels 6–10', () => {
    const catalog = getCreatorCatalog(bundle);
    expect(catalog.classes).toHaveLength(12);
    expect(catalog.blessedStrikesOptions.map((f) => f.id)).toEqual(['divineStrike', 'potentSpellcastingCleric']);
    expect(catalog.elementalFuryOptions.map((f) => f.id)).toEqual(['primalStrike', 'potentSpellcastingDruid']);
    expect(catalog.magicalDiscoveriesSpells.length).toBeGreaterThan(10);

    for (const cls of catalog.classes) {
      expect(Object.keys(catalog.levelsByClass[cls.id] ?? {}).map(Number)).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
      const subs = catalog.subclassesByClass[cls.id] ?? [];
      expect(subs.length).toBeGreaterThan(0);

      for (const level of [6, 7, 8, 9, 10] as const) {
        const d = createDefaultDraft(cls.id, bundle, { level });
        expect(validateCharacterDraft(d, bundle).errors).toEqual([]);
        const t = buildCreatureTemplate(d, bundle);
        const p = computeCharacterPreview(d, bundle);
        expect(p.proficiencyBonus).toBe(level >= 9 ? 4 : 3);
        for (const score of Object.values(p.abilities)) {
          expect(score).toBeLessThanOrEqual(20);
        }

        const expectedSlots =
          cls.spellcasting?.progression === 'half'
            ? [
                [4, 2],
                [4, 3],
                [4, 3],
                [4, 3, 2],
                [4, 3, 2],
              ][level - 6]
            : cls.spellcasting?.progression === 'pact'
              ? [
                  [0, 0, 2],
                  [0, 0, 0, 2],
                  [0, 0, 0, 2],
                  [0, 0, 0, 0, 2],
                  [0, 0, 0, 0, 2],
                ][level - 6]
              : cls.spellcasting
                ? [
                    [4, 3, 3],
                    [4, 3, 3, 1],
                    [4, 3, 3, 2],
                    [4, 3, 3, 3, 1],
                    [4, 3, 3, 3, 2],
                  ][level - 6]
                : [];
        expect(p.spellSlots).toEqual(expectedSlots);
        if (cls.spellcasting) {
          expect(t.resources?.spellSlot?.byLevelMax).toEqual(expectedSlots);
        }

        // Validate every subclass, including subclass-specific spell slots.
        for (const sub of subs) {
          const sd = createDefaultDraft(cls.id, bundle, { level, subclassId: sub.id });
          expect(validateCharacterDraft(sd, bundle).errors, `${cls.id}/${sub.id} L${level} should be valid`).toEqual(
            [],
          );
          const sp = computeCharacterPreview(sd, bundle);
          expect(sp.proficiencyBonus).toBe(level >= 9 ? 4 : 3);
          expect(buildCreatureTemplate(sd, bundle).hp.max).toBeGreaterThan(0);
          if (level >= 9 && ['eldritchKnight', 'arcaneTrickster'].includes(sub.id))
            expect(sp.spellSlots).toEqual([4, level === 10 ? 3 : 2]);
          for (const score of Object.values(sp.abilities)) {
            expect(score).toBeLessThanOrEqual(20);
          }
        }
      }
    }
  });

  it('supports Fighter 3-feat progression (L4/L6/L8), cumulative cap 20, duplicate rejection and Resilient at L6/L8', () => {
    const fighter = createDefaultDraft('fighter', bundle, { level: 8, subclassId: 'battleMaster' });
    const cls = bundle.classes.fighter;
    if (!cls) throw new Error('missing fighter');
    const opts = levelOptions(bundle, cls, 8, fighter);
    expect(opts.featLevels).toEqual([4, 6, 8]);
    expect(fighter.featId).toBe('asi');
    expect(fighter.extraFeats?.[6]?.featId).toBe('asi');
    expect(fighter.extraFeats?.[8]?.featId).toBe('asi');
    expect(validateCharacterDraft(fighter, bundle).errors).toEqual([]);

    const preview = computeCharacterPreview(fighter, bundle);
    expect(preview.abilities.str).toBeLessThanOrEqual(20);
    expect(preview.abilities.con).toBeLessThanOrEqual(20);

    // Pushing STR above 20 across L4 + L6 ASIs must be rejected.
    const overflow: CharacterDraft = {
      ...fighter,
      asiBonuses: { str: 2 }, // 15 + 2 (bg) + 2 = 19
      extraFeats: {
        6: { featId: 'asi', asiBonuses: { str: 2 } }, // 21 > 20!
        8: { featId: 'tough' },
      },
    };
    const overflowRes = validateCharacterDraft(overflow, bundle);
    expect(overflowRes.ok).toBe(false);
    expect(overflowRes.errors.some((e) => e.field === 'extraFeats.6.asiBonuses' && e.code === 'outOfRange')).toBe(true);

    // Duplicate non-ASI feat across L4 & L8 must be rejected.
    const dupFeat: CharacterDraft = {
      ...fighter,
      featId: 'tough',
      asiBonuses: undefined,
      extraFeats: {
        6: { featId: 'alert' },
        8: { featId: 'tough' },
      },
    };
    const dupRes = validateCharacterDraft(dupFeat, bundle);
    expect(dupRes.ok).toBe(false);
    expect(dupRes.errors.some((e) => e.field === 'extraFeats.8.featId' && e.code === 'duplicateFeat')).toBe(true);

    // Resilient picked at Level 6 grants +1 to WIS and WIS save proficiency!
    const withResilientL6: CharacterDraft = {
      ...fighter,
      featId: 'asi',
      asiBonuses: { str: 2 },
      extraFeats: {
        6: { featId: 'resilient', featAbility: 'wis' },
        8: { featId: 'tough' },
      },
    };
    expect(validateCharacterDraft(withResilientL6, bundle).errors).toEqual([]);
    const built = buildCreatureTemplate(withResilientL6, bundle);
    expect(built.resilientAbility).toBe('wis');
    expect(built.proficiencies.saves).toContain('wis');
    expect(built.features).toEqual(expect.arrayContaining(['asi', 'resilient', 'tough']));

    // Non-Fighter at Level 6 cannot use extraFeats[6].
    const rogue6 = createDefaultDraft('rogue', bundle, { level: 6 });
    expect(validateCharacterDraft({ ...rogue6, extraFeats: { 6: { featId: 'tough' } } }, bundle).ok).toBe(false);
  });

  it('supports Cleric L7 Blessed Strikes, Druid L7 Elemental Fury and Champion L7 second Fighting Style', () => {
    // Cleric L7 Blessed Strikes
    const cleric7 = createDefaultDraft('cleric', bundle, { level: 7 });
    expect(cleric7.blessedStrikesId).toBe('divineStrike');
    expect(buildCreatureTemplate(cleric7, bundle).features).toContain('divineStrike');
    const potentCleric = { ...cleric7, blessedStrikesId: 'potentSpellcastingCleric' };
    expect(validateCharacterDraft(potentCleric, bundle).errors).toEqual([]);
    expect(buildCreatureTemplate(potentCleric, bundle).features).toContain('potentSpellcastingCleric');
    expect(validateCharacterDraft({ ...cleric7, blessedStrikesId: 'primalStrike' }, bundle).ok).toBe(false);

    // Druid L7 Elemental Fury
    const druid7 = createDefaultDraft('druid', bundle, { level: 7 });
    expect(druid7.elementalFuryId).toBe('primalStrike');
    expect(buildCreatureTemplate(druid7, bundle).features).toContain('primalStrike');
    const potentDruid = { ...druid7, elementalFuryId: 'potentSpellcastingDruid' };
    expect(validateCharacterDraft(potentDruid, bundle).errors).toEqual([]);
    expect(buildCreatureTemplate(potentDruid, bundle).features).toContain('potentSpellcastingDruid');
    expect(validateCharacterDraft({ ...druid7, elementalFuryId: 'divineStrike' }, bundle).ok).toBe(false);

    // Champion Fighter L7 Second Fighting Style
    const champ7 = createDefaultDraft('fighter', bundle, { level: 7, subclassId: 'champion' });
    const fighterCls = bundle.classes.fighter;
    if (!fighterCls) throw new Error('missing fighter');
    const champOpts = levelOptions(bundle, fighterCls, 7, champ7);
    expect(champOpts.fightingStyleLimit).toBe(2);
    expect(champ7.secondFightingStyleId).toBeDefined();
    expect(champ7.secondFightingStyleId).not.toBe(champOpts.fightingStyleId);
    const champBuilt = buildCreatureTemplate(champ7, bundle);
    expect(champBuilt.features).toContain(champOpts.fightingStyleId);
    expect(champBuilt.features).toContain(champ7.secondFightingStyleId);
    // Reject duplicating 1st style
    expect(
      validateCharacterDraft({ ...champ7, fightingStyleId: 'defense', secondFightingStyleId: 'defense' }, bundle).ok,
    ).toBe(false);
    // Reject 2nd style on Battle Master
    const bm7 = createDefaultDraft('fighter', bundle, { level: 7, subclassId: 'battleMaster' });
    expect(validateCharacterDraft({ ...bm7, secondFightingStyleId: 'archery' }, bundle).ok).toBe(false);
  });

  it('supports Lore Bard L6 Magical Discoveries, Rogue L6 4 Expertise and Battle Master L7 5 Maneuvers', () => {
    // Lore Bard L6 Magical Discoveries (2 spells up to L4)
    const bard7 = createDefaultDraft('bard', bundle, { level: 7, subclassId: 'lore' });
    const bardCls = bundle.classes.bard;
    if (!bardCls) throw new Error('missing bard');
    const bardOpts = levelOptions(bundle, bardCls, 7, bard7);
    expect(bardOpts.magicalDiscoveriesLimit).toBe(2);
    expect(bard7.magicalDiscoveriesSpells).toHaveLength(2);
    const customDiscoveries: CharacterDraft = {
      ...bard7,
      magicalDiscoveriesSpells: ['counterspell', 'wallOfFire'],
    };
    expect(validateCharacterDraft(customDiscoveries, bundle).errors).toEqual([]);
    const bardBuilt = buildCreatureTemplate(customDiscoveries, bundle);
    expect(bardBuilt.actions).toContain('wallOfFire');
    expect(bardBuilt.reactions).toContain('counterspell');
    // Reject 3 discoveries
    expect(
      validateCharacterDraft({ ...bard7, magicalDiscoveriesSpells: ['counterspell', 'wallOfFire', 'fireball'] }, bundle)
        .ok,
    ).toBe(false);

    // Rogue L6 4 Expertise
    const rogue6 = createDefaultDraft('rogue', bundle, { level: 6 });
    const rogueCls = bundle.classes.rogue;
    if (!rogueCls) throw new Error('missing rogue');
    const rogueOpts = levelOptions(bundle, rogueCls, 6, rogue6);
    expect(rogueOpts.expertiseLimit).toBe(4);
    expect(rogueOpts.expertiseSkills).toHaveLength(4);
    const rogueBuilt = buildCreatureTemplate(rogue6, bundle);
    const expertCount = Object.values(rogueBuilt.proficiencies.skills).filter((r) => r === 2).length;
    expect(expertCount).toBe(4);

    // Battle Master L7 5 Maneuvers from 14
    const bm7 = createDefaultDraft('fighter', bundle, { level: 7, subclassId: 'battleMaster' });
    const fighterCls = bundle.classes.fighter;
    if (!fighterCls) throw new Error('missing fighter');
    const bmOpts = levelOptions(bundle, fighterCls, 7, bm7);
    expect(bmOpts.maneuvers).toHaveLength(14);
    expect(bmOpts.maneuverLimit).toBe(5);
    expect(bmOpts.maneuverIds).toHaveLength(5);
  });

  it('supports Warlock L7 6 Invocations + L4 Pact Slots across STAGE0_PACKS and PUBLIC_PACKS, and EK/AT L7 L2 spells', () => {
    // STAGE0_PACKS Warlock L7
    const lock7 = createDefaultDraft('warlock', bundle, { level: 7 });
    const lockCls = bundle.classes.warlock;
    if (!lockCls) throw new Error('missing warlock');
    const lockOpts = levelOptions(bundle, lockCls, 7, lock7);
    expect(lockOpts.invocationLimit).toBe(6);
    expect(lockOpts.spellSlots).toEqual([0, 0, 0, 2]);
    expect(lockOpts.spells).toContain('banishment');
    // Prereq checks: eldritchSmite needs pactOfTheBlade, investmentOfTheChainMaster needs pactOfTheChain
    const badBlade: CharacterDraft = {
      ...lock7,
      invocationIds: [
        'agonizingBlast',
        'repellingBlast',
        'eldritchSmite',
        'pactOfTheTome',
        'devilsSight',
        'armorOfShadows',
      ],
    };
    const bladeErr = validateCharacterDraft(badBlade, bundle);
    expect(bladeErr.ok).toBe(false);
    expect(bladeErr.errors.some((e) => e.field === 'invocationIds' && e.params?.feature === 'pactOfTheBlade')).toBe(
      true,
    );

    const badChain: CharacterDraft = {
      ...lock7,
      invocationIds: [
        'agonizingBlast',
        'repellingBlast',
        'pactOfTheBlade',
        'investmentOfTheChainMaster',
        'devilsSight',
        'armorOfShadows',
      ],
    };
    const chainErr = validateCharacterDraft(badChain, bundle);
    expect(chainErr.ok).toBe(false);
    expect(chainErr.errors.some((e) => e.field === 'invocationIds' && e.params?.feature === 'pactOfTheChain')).toBe(
      true,
    );

    const validLock7: CharacterDraft = {
      ...lock7,
      invocationIds: [
        'agonizingBlast',
        'repellingBlast',
        'pactOfTheBlade',
        'eldritchSmite',
        'pactOfTheChain',
        'investmentOfTheChainMaster',
      ],
    };
    expect(validateCharacterDraft(validLock7, bundle).errors).toEqual([]);

    // PUBLIC_PACKS Warlock L7
    const pubLock7 = createDefaultDraft('warlock', publicBundle, { level: 7 });
    const pubCls = publicBundle.classes.warlock;
    if (!pubCls) throw new Error('missing public warlock');
    const pubOpts = levelOptions(publicBundle, pubCls, 7, pubLock7);
    expect(pubOpts.spellSlots).toEqual([0, 0, 0, 2]);
    // The public SRD grants two invocations directly at L2, plus four picks by L7.
    expect(pubOpts.invocationLimit).toBe(4);
    expect(pubOpts.invocations).toEqual([
      'corePactOfTheTome',
      'coreEldritchMind',
      'coreArmorOfShadows',
      'beguilingInfluence',
      'eldritchSight',
      'coreFiendishVigor',
      'coreDevilsSight',
    ]);
    expect(pubOpts.invocationIds).toHaveLength(4);
    expect(buildCreatureTemplate(pubLock7, publicBundle).features).toEqual(
      expect.arrayContaining(['agonizingBlast', 'repellingBlast', ...pubOpts.invocationIds]),
    );
    expect(validateCharacterDraft(pubLock7, publicBundle).errors).toEqual([]);

    // Eldritch Knight L7 & Arcane Trickster L7 get L2 slots (4/2) and L2 spells
    const ek7 = createDefaultDraft('fighter', bundle, { level: 7, subclassId: 'eldritchKnight' });
    const ekPreview = computeCharacterPreview(ek7, bundle);
    expect(ekPreview.spellSlots).toEqual([4, 2]);
    const fighterCls = bundle.classes.fighter;
    if (!fighterCls) throw new Error('missing fighter');
    expect(levelOptions(bundle, fighterCls, 7, ek7).spells).toContain('mistyStep');

    const at7 = createDefaultDraft('rogue', bundle, { level: 7, subclassId: 'arcaneTrickster' });
    const atPreview = computeCharacterPreview(at7, bundle);
    expect(atPreview.spellSlots).toEqual([4, 2]);
    const rogueCls = bundle.classes.rogue;
    if (!rogueCls) throw new Error('missing rogue');
    expect(levelOptions(bundle, rogueCls, 7, at7).spells).toContain('invisibility');
  });

  it('preserves 100% backwards compatibility with v1 Level 1–5 serialized JSON drafts', () => {
    const v1Draft = createDefaultDraft('wizard', bundle, { level: 5 });
    delete v1Draft.preparedSpells;
    expect(v1Draft.extraFeats).toBeUndefined();
    expect(v1Draft.blessedStrikesId).toBeUndefined();
    expect(v1Draft.magicalDiscoveriesSpells).toBeUndefined();
    const json = exportCharacterJson(v1Draft);
    const imported = importCharacterJson(json, bundle);
    expect(validateCharacterDraft(imported, bundle).errors).toEqual([]);
    expect(computeCharacterPreview(imported, bundle).spellSlots).toEqual([4, 3, 2]);
  });

  it('runs Level 8 combat with Level 4 spells, Sculpt Spells AI, banished status projection and L6–8 reactions cleanly', () => {
    const evoker = createDefaultDraft('wizard', bundle, { level: 8, subclassId: 'evoker' });
    evoker.spells = [
      'wallOfFire',
      'iceStorm',
      'banishment',
      'polymorph',
      'resilientSphere',
      'greaterInvisibility',
      'fireShield',
      'psychicLance',
      'vitriolicSphere',
      'summonElemental',
      'fireball',
      'shield',
    ];
    evoker.preparedSpells = [...evoker.spells];
    const warlock = createDefaultDraft('warlock', bundle, { level: 8, subclassId: 'fiend' });
    const monk = createDefaultDraft('monk', bundle, { level: 8, subclassId: 'openHand' });

    const battle = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'spectate',
        seed: 'l8-smoke-test',
        alpha: [
          { slotId: 'evoker', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: evoker } },
          { slotId: 'warlock', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: warlock } },
          { slotId: 'monk', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: monk } },
        ],
        beta: [
          { slotId: 'guard1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
          { slotId: 'guard2', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
          { slotId: 'mage', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'battleMage' } },
        ],
      },
      { autoAi: false },
    );

    try {
      // ViewModel projects Level 4 spell slots accurately
      expect(battle.vm.resources('evoker').spellSlots.map((s) => s.max)).toEqual([4, 3, 3, 2]);
      expect(battle.vm.resources('warlock').spellSlots.map((s) => s.max)).toEqual([0, 0, 0, 2]);

      // Snapshot fresh combat state BEFORE running 25 AI turns to test Sculpt Spells & banished actor cleanly.
      const testState = structuredClone(battle.getState());
      const tEvoker = testState.entities.evoker;
      const tMonk = testState.entities.monk;
      const tG1 = testState.entities.guard1;
      const tG2 = testState.entities.guard2;
      if (tEvoker && tMonk && tG1 && tG2 && testState.combat) {
        testState.combat.turn = {
          ...testState.combat.turn,
          actorId: 'evoker',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        tEvoker.pos = { x: 6, y: 0, z: 6 };
        tMonk.pos = { x: 12, y: 0, z: 6 };
        tG1.pos = { x: 12.5, y: 0, z: 6.5 };
        tG2.pos = { x: 13.5, y: 0, z: 6.5 };
        const scored = scoreCandidates(testState, 'evoker', battle.content, battle.map);
        const aoeHit = scored.find(
          (c) =>
            c.cmd.t === 'useAction' &&
            (c.cmd.action === 'iceStorm' ||
              c.cmd.action === 'wallOfFire' ||
              c.cmd.action === 'vitriolicSphere' ||
              c.cmd.action === 'fireball'),
        );
        expect(aoeHit, 'Evoker with Sculpt Spells should safely cast Evocation AoE near ally').toBeDefined();

        // Banished actor cleanly returns [] (ends turn) and never stalls
        tEvoker.statuses.push({
          id: 'st-banished',
          statusId: 'banished',
          sourceId: 'mage',
          duration: { rounds: 10 },
          appliedSeq: 0,
        });
        expect(scoreCandidates(testState, 'evoker', battle.content, battle.map)).toEqual([]);
        expect(chooseAiCommand(testState, 'evoker', battle.content, battle.map)).toEqual({
          t: 'endTurn',
          actor: 'evoker',
        });
      }

      // Banished creature in live session reflects `banished: true` on VM portrait & initiative
      const liveGuard = battle.getState().entities.guard1;
      if (liveGuard) {
        liveGuard.statuses.push({
          id: 'st-ban-vm',
          statusId: 'banished',
          sourceId: 'evoker',
          duration: { rounds: 10 },
          appliedSeq: 0,
        });
        expect(battle.vm.portrait('guard1')?.banished).toBe(true);
        expect(battle.vm.initiative().entries.find((e) => e.entityId === 'guard1')?.banished).toBe(true);
        liveGuard.statuses = liveGuard.statuses.filter((st) => st.id !== 'st-ban-vm');
      }

      // Run 25 AI commands in spectate combat — verify zero stalls, zero errors, and AI uses L4 spells/abilities!
      let steps = 0;
      const usedActions = new Set<string>();
      while (steps < 25 && battle.getState().mode === 'combat') {
        const st = battle.getState();
        if (st.pendingReaction) {
          const r = evaluateAiReaction(st, st.pendingReaction, battle.content, battle.map);
          battle.send({
            t: 'reaction',
            promptId: st.pendingReaction.id,
            accept: r.accept,
            ...(r.option ? { option: r.option } : {}),
          });
          steps++;
          continue;
        }
        const actorId = st.combat?.turn.actorId;
        if (!actorId) break;
        const cmd = chooseAiCommand(st, actorId, battle.content, battle.map);
        if (cmd.t === 'useAction') usedActions.add(cmd.action);
        const res = battle.send(cmd);
        expect(res.ok, `AI command ${JSON.stringify(cmd)} should succeed`).toBe(true);
        steps++;
      }
      expect(steps).toBeGreaterThan(5);
      expect(usedActions.size).toBeGreaterThan(0);
    } finally {
      battle.dispose?.();
    }
  });

  it('evaluates L6–8 reactions accurately in evaluateAiReaction', () => {
    const map = compileMap({
      id: 'arena',
      name: 'arena',
      size: { w: 12, d: 12 },
      cell: 0.5,
      brushes: [],
      props: [],
      zones: [],
      lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
      spawns: [
        { id: 'hero', entityTemplate: 'kairen', faction: 'party', pos: { x: 4, y: 0, z: 6 }, facing: 0 },
        { id: 'foe', entityTemplate: 'bandit', faction: 'hostile', pos: { x: 6, y: 0, z: 6 }, facing: Math.PI },
      ],
    });
    const state = createInitialState({
      seed: 'rx-l6-8',
      map,
      content: bundle,
      scenario: {
        id: 'rx',
        mapId: 'arena',
        party: [{ templateId: 'kairen', spawnId: 'hero', controller: 'ai' }],
        npcs: [{ templateId: 'bandit', spawnId: 'foe', faction: 'hostile' }],
        encounters: {},
        dialogues: [],
      },
    });
    startCombat(state, { participants: ['hero', 'foe'] }, bundle, [], map);

    // countercharm accepts failed ally save, declines succeeded save
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p1',
          who: 'hero',
          reaction: 'countercharm',
          window: 'afterRoll',
          trigger: {
            actor: 'foe',
            target: 'hero',
            roll: {
              id: 'r1',
              kind: 'save',
              who: 'hero',
              ability: 'wis',
              mode: 'normal',
              d20: [5],
              kept: 5,
              mods: [],
              total: 5,
              target: { kind: 'DC', value: 15 },
              outcome: 'failure',
            },
          },
        },
        bundle,
        map,
      ).accept,
    ).toBe(true);

    // projectedWard declines tiny 2-dmg hit at full HP, accepts heavy 14-dmg hit
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p2',
          who: 'hero',
          reaction: 'projectedWard',
          window: 'beforeDamage',
          trigger: { actor: 'foe', target: 'hero', damage: 2 },
        },
        bundle,
        map,
      ).accept,
    ).toBe(false);
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p3',
          who: 'hero',
          reaction: 'projectedWard',
          window: 'beforeDamage',
          trigger: { actor: 'foe', target: 'hero', damage: 14 },
        },
        bundle,
        map,
      ).accept,
    ).toBe(true);

    // darkOnesOwnLuck accepts failed self roll
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p4',
          who: 'hero',
          reaction: 'darkOnesOwnLuck',
          window: 'afterRoll',
          trigger: {
            actor: 'foe',
            target: 'hero',
            roll: {
              id: 'r2',
              kind: 'save',
              who: 'hero',
              ability: 'con',
              mode: 'normal',
              d20: [6],
              kept: 6,
              mods: [],
              total: 8,
              target: { kind: 'DC', value: 14 },
              outcome: 'failure',
            },
          },
        },
        bundle,
        map,
      ).accept,
    ).toBe(true);

    // moonlightBlaze accepts enemy attacker, rejects non-enemy
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p5',
          who: 'hero',
          reaction: 'moonlightBlaze',
          window: 'afterDamage',
          trigger: { actor: 'foe', target: 'hero', damage: 8 },
        },
        bundle,
        map,
      ).accept,
    ).toBe(true);
    expect(
      evaluateAiReaction(
        state,
        {
          id: 'p6',
          who: 'hero',
          reaction: 'moonlightBlaze',
          window: 'afterDamage',
          trigger: { actor: 'hero', target: 'hero', damage: 8 },
        },
        bundle,
        map,
      ).accept,
    ).toBe(false);

    // Confirm applyCommand handles endTurn cleanly as sanity check
    const cur = state.combat?.turn.actorId ?? 'hero';
    expect(applyCommand(state, { t: 'endTurn', actor: cur }, bundle, map).ok).toBe(true);
    expect(queries.pb(state, 'hero', bundle)).toBeGreaterThanOrEqual(2);
  });

  it('builds valid archetype drafts for all 20 presets at every level 1–10 (200 combinations)', () => {
    for (const preset of ALL_BATTLE_PRESETS) {
      const cls = bundle.classes[preset.classId];
      expect(cls).toBeDefined();
      for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const) {
        const draft = createArchetypeDraft(preset.id, bundle, { level });
        expect(draft.level, `${preset.id}@${level}`).toBe(level);
        expect(validateCharacterDraft(draft, bundle).errors, `${preset.id}@${level}`).toEqual([]);
        if (cls && level < cls.subclassLevel) expect(draft.subclassId, `${preset.id}@${level}`).toBeUndefined();
        else expect(draft.subclassId, `${preset.id}@${level}`).toBe(preset.subclassId);
        const tpl = buildCreatureTemplate(draft, bundle);
        expect(tpl.hp.max, `${preset.id}@${level} hp`).toBeGreaterThan(0);
        if (level >= 7 && ['bard', 'cleric', 'druid', 'sorcerer', 'warlock', 'wizard'].includes(preset.classId)) {
          expect(
            draft.spells.some((id) => bundle.actions[id]?.spell?.level === 4),
            `${preset.id}@${level} should include Level 4 spell`,
          ).toBe(true);
        }
      }
    }
  });
});
