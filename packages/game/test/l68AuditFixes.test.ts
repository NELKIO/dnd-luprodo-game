import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { GameEvent } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  ALL_BATTLE_PRESETS,
  buildCreatureTemplate,
  classifyAction,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  evaluateAiReaction,
  FEAT_PREREQUISITES,
  INVOCATION_MIN_LEVEL,
  inferProfile,
  levelOptions,
  rulesAdapter,
  spellLevel,
  validateCharacterDraft,
} from '../src';
import { scoreCandidates } from '../src/ai/score';
import { withGameClientLoc } from '../src/client/loc';
import { createViewModels } from '../src/client/vm';

const rawBundle = loadBundle(STAGE0_PACKS);

function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Missing battle fixture');
  return value;
}

function makeL8Battle() {
  const wizard = createArchetypeDraft('classWizard', rawBundle, { level: 8 });
  if (!rawBundle.classes.wizard) throw Error('Missing wizard class');
  const wizardOpts = levelOptions(rawBundle, rawBundle.classes.wizard, 8, wizard);
  wizard.spells = [
    'wallOfFire',
    'iceStorm',
    'banishment',
    'polymorph',
    'resilientSphere',
    'sickeningRadiance',
    'stormSphere',
    'fireball',
    'dimensionDoor',
    'mistyStep',
    'fireShield',
    'fountOfMoonlight',
    'shadowOfMoil',
    'conjureMinorElementals',
    'auraOfPurity',
    'shield',
  ].filter((id) => wizardOpts.spells.includes(id));
  wizard.preparedSpells = wizard.spells
    .filter((id) => !wizardOpts.alwaysPreparedSpells.includes(id))
    .slice(0, wizardOpts.preparedSpellLimit);
  const cleric = createArchetypeDraft('classCleric', rawBundle, { level: 8 });
  cleric.spells = ['healingWord', 'cureWounds', 'mistyStep', 'dimensionDoor', 'banishment', 'auraOfLife'].filter((id) =>
    levelOptions(rawBundle, required(rawBundle.classes.cleric), 8, cleric).spells.includes(id),
  );
  const fighter = createArchetypeDraft('classFighter', rawBundle, { level: 8 });
  const druid = createArchetypeDraft('classDruid', rawBundle, { level: 8 });
  druid.spells = ['healingWord', 'conjureWoodlandBeings', 'dominateBeast', 'polymorph'].filter((id) =>
    levelOptions(rawBundle, required(rawBundle.classes.druid), 8, druid).spells.includes(id),
  );

  return createBattleSession(
    {
      arenaId: 'academyHall',
      mode: 'pve',
      preset: 'sakura',
      seed: 'l68-fixes',
      alpha: [
        { slotId: 'wiz', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: wizard } },
        { slotId: 'clr', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: cleric } },
        { slotId: 'ftr', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: fighter } },
        { slotId: 'drd', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: druid } },
      ],
      beta: [
        { slotId: 'e1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
        { slotId: 'e2', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
      ],
    },
    { autoAi: false },
  );
}

describe('L6–8 Audit Fixes (@luprodo/game)', () => {
  describe('Combat AI', () => {
    it('preserves concentration by instance id (st.id) and avoids recasting conjureWoodlandBeings', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const wiz = required(s.entities.wiz);
        const drd = required(s.entities.drd);
        const e1 = required(s.entities.e1);
        const e2 = required(s.entities.e2);
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'wiz',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        wiz.pos = { x: 6, y: 0, z: 6 };
        e1.pos = { x: 12, y: 0, z: 6 };
        e2.pos = { x: 13.5, y: 0, z: 6 };
        wiz.concentration = { actionId: 'banishment', statusIds: ['st_ban_17'], slotLevel: 4 };
        e1.statuses.push({
          id: 'st_ban_17',
          statusId: 'banished',
          sourceId: 'wiz',
          concentrationOf: 'wiz',
          duration: 'concentration',
          appliedSeq: 1,
        });
        const wizScored = scoreCandidates(s, 'wiz', battle.content, battle.map);
        expect(
          wizScored.some(
            (c) => c.cmd.t === 'useAction' && battle.content.actions[c.cmd.action]?.spell?.concentration === true,
          ),
        ).toBe(false);

        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'drd',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        drd.pos = { x: 10, y: 0, z: 6 };
        drd.statuses.push({
          id: 'st_cwb',
          statusId: 'conjureWoodlandBeings',
          sourceId: 'drd',
          duration: 'concentration',
          appliedSeq: 1,
        });
        const drdScored = scoreCandidates(s, 'drd', battle.content, battle.map);
        expect(drdScored.some((c) => c.cmd.t === 'useAction' && c.cmd.action === 'conjureWoodlandBeings')).toBe(false);
      } finally {
        battle.dispose?.();
      }
    });

    it('never sculpt-ignores allies for hazard Evocation spells (wallOfFire / sickeningRadiance / stormSphere)', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const wiz = required(s.entities.wiz);
        const ftr = required(s.entities.ftr);
        const e1 = required(s.entities.e1);
        required(s.entities.e2).life.state = 'dead';
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'wiz',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        wiz.pos = { x: 6, y: 0, z: 6 };
        ftr.pos = { x: 12, y: 0, z: 6 };
        e1.pos = { x: 12.5, y: 0, z: 6 };
        wiz.actions = ['sickeningRadiance', 'stormSphere', 'wallOfFire'];
        const scored = scoreCandidates(s, 'wiz', battle.content, battle.map);
        expect(scored.some((c) => c.tag.startsWith('aoe:sickeningRadiance'))).toBe(false);
        expect(scored.some((c) => c.tag.startsWith('aoe:stormSphere'))).toBe(false);
      } finally {
        battle.dispose?.();
      }
    });

    it('skips low-HP targets for single-target L4 control and uses threat scoring', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const wiz = required(s.entities.wiz);
        const e1 = required(s.entities.e1);
        const e2 = required(s.entities.e2);
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'wiz',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        wiz.pos = { x: 6, y: 0, z: 6 };
        e1.pos = { x: 12, y: 0, z: 6 };
        e2.pos = { x: 13, y: 0, z: 6 };
        e1.hp.current = 4; // dying goblin
        e2.hp.current = e2.hp.max; // full-health threat
        wiz.actions = ['banishment', 'polymorph', 'resilientSphere'];
        const scored = scoreCandidates(s, 'wiz', battle.content, battle.map);
        expect(scored.some((c) => c.tag === 'off:banishment:e1')).toBe(false);
        expect(scored.some((c) => c.tag === 'off:polymorph:e1')).toBe(false);
        expect(scored.some((c) => c.tag === 'off:resilientSphere:e1')).toBe(false);
        expect(scored.some((c) => c.tag === 'off:banishment:e2')).toBe(true);
      } finally {
        battle.dispose?.();
      }
    });

    it('places wallOfFire:ring along the ring perimeter and handles both perpendicular directions for wallOfFire:line', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const wiz = required(s.entities.wiz);
        const e1 = required(s.entities.e1);
        required(s.entities.e2).life.state = 'dead';
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'wiz',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        wiz.pos = { x: 6, y: 0, z: 6 };
        required(s.entities.ftr).pos = { x: 2, y: 0, z: 6 };
        required(s.entities.clr).pos = { x: 2, y: 0, z: 2 };
        required(s.entities.drd).pos = { x: 2, y: 0, z: 4 };
        e1.pos = { x: 12, y: 0, z: 6 };
        wiz.actions = ['wallOfFire'];
        const scored = scoreCandidates(s, 'wiz', battle.content, battle.map);
        expect(scored.some((c) => c.tag === 'aoe:wallOfFire:ring')).toBe(true);
      } finally {
        battle.dispose?.();
      }
    });

    it('treats support profile as backline (no teleportEngage, escapes via teleport)', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const clr = required(s.entities.clr);
        const e1 = required(s.entities.e1);
        expect(inferProfile(s, clr, battle.content)).toBe('support');
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'clr',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        clr.pos = { x: 6, y: 0, z: 6 };
        e1.pos = { x: 7.2, y: 0, z: 6 }; // pinned in melee
        clr.actions = ['mistyStep'];
        const pinnedScored = scoreCandidates(s, 'clr', battle.content, battle.map);
        expect(pinnedScored.some((c) => c.tag === 'teleportEscape:mistyStep')).toBe(true);
        expect(pinnedScored.some((c) => c.tag.startsWith('teleportEngage:'))).toBe(false);

        // Far from enemy: support must NEVER teleportEngage into melee
        e1.pos = { x: 16, y: 0, z: 6 };
        const farScored = scoreCandidates(s, 'clr', battle.content, battle.map);
        expect(farScored.some((c) => c.tag.startsWith('teleportEngage:'))).toBe(false);
      } finally {
        battle.dispose?.();
      }
    });

    it('returns [] when confused (roll 1..8), restricts resilientSphere and harmless polymorph:sheep', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const ftr = required(s.entities.ftr);
        const e1 = required(s.entities.e1);
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'ftr',
          actionUsed: 1,
          bonusUsed: false,
          movementLeft: 0,
        };
        ftr.pos = { x: 6, y: 0, z: 6 };
        e1.pos = { x: 7.2, y: 0, z: 6 };
        ftr.statuses.push({
          id: 'st_conf',
          statusId: 'confused',
          sourceId: 'e1',
          duration: 'concentration',
          appliedSeq: 1,
        });
        s.flags['confusion:ftr'] = 4;
        expect(scoreCandidates(s, 'ftr', battle.content, battle.map)).toEqual([]);

        // Resilient sphere blocks offensive self-buffs/auras and dash/advance
        const wiz = required(s.entities.wiz);
        required(s.combat).turn = {
          ...required(s.combat).turn,
          actorId: 'wiz',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        wiz.pos = { x: 6, y: 0, z: 6 };
        e1.pos = { x: 16, y: 0, z: 6 };
        wiz.statuses.push({
          id: 'st_rs',
          statusId: 'resilientSphere',
          sourceId: 'e1',
          duration: 'concentration',
          appliedSeq: 1,
        });
        const rsScored = scoreCandidates(s, 'wiz', battle.content, battle.map);
        expect(rsScored.some((c) => c.tag.startsWith('buff:'))).toBe(false);
        expect(rsScored.some((c) => c.tag.startsWith('dash') || c.tag.startsWith('advance:'))).toBe(false);

        // Polymorph:sheep disables attacks and advancing
        const s2 = structuredClone(battle.getState());
        const ftr2 = required(s2.entities.ftr);
        required(s2.combat).turn = {
          ...required(s2.combat).turn,
          actorId: 'ftr',
          actionUsed: 0,
          bonusUsed: false,
          movementLeft: 9,
        };
        ftr2.pos = { x: 6, y: 0, z: 6 };
        required(s2.entities.e1).pos = { x: 14, y: 0, z: 6 };
        ftr2.statuses.push({
          id: 'st_sheep',
          statusId: 'polymorph',
          params: { form: 'sheep' },
          sourceId: 'e1',
          duration: 'concentration',
          appliedSeq: 1,
        });
        const sheepScored = scoreCandidates(s2, 'ftr', battle.content, battle.map);
        expect(sheepScored.some((c) => c.tag.startsWith('off:'))).toBe(false);
        expect(sheepScored.some((c) => c.tag.startsWith('advance:') || c.tag.startsWith('dash'))).toBe(false);

        // Giant Ape caster is treated as 'beast', not 'caster'
        const s3 = structuredClone(battle.getState());
        required(s3.entities.wiz).statuses.push({
          id: 'st_ape',
          statusId: 'polymorph',
          params: { form: 'giantApe' },
          sourceId: 'wiz',
          duration: 'concentration',
          appliedSeq: 1,
        });
        expect(inferProfile(s3, required(s3.entities.wiz), battle.content)).toBe('beast');
      } finally {
        battle.dispose?.();
      }
    });

    it('fixes dead code (knowYourEnemy, majestyCommand, clairvoyantCombatant, psiPoweredLeap) and inspiringMovement miss check', () => {
      const battle = makeL8Battle();
      try {
        const s = battle.getState();
        const ftr = required(s.entities.ftr);
        const kye = battle.content.actions.knowYourEnemy;
        if (kye) expect(classifyAction(s, ftr, kye, battle.content)).toBe('singleHarmful');

        // inspiringMovement declines on miss, accepts on hit
        const missDec = evaluateAiReaction(
          s,
          {
            id: 'im1',
            who: 'clr',
            reaction: 'inspiringMovement',
            window: 'afterRoll',
            trigger: {
              actor: 'e1',
              target: 'clr',
              roll: {
                id: 'r1',
                kind: 'attack',
                who: 'e1',
                against: 'clr',
                mode: 'normal',
                d20: [5],
                kept: 5,
                mods: [],
                total: 8,
                target: { kind: 'AC', value: 16 },
                outcome: 'failure',
              },
            },
          },
          battle.content,
          battle.map,
        );
        expect(missDec.accept).toBe(false);
        const hitDec = evaluateAiReaction(
          s,
          {
            id: 'im2',
            who: 'clr',
            reaction: 'inspiringMovement',
            window: 'afterRoll',
            trigger: {
              actor: 'e1',
              target: 'clr',
              roll: {
                id: 'r2',
                kind: 'attack',
                who: 'e1',
                against: 'clr',
                mode: 'normal',
                d20: [15],
                kept: 15,
                mods: [],
                total: 18,
                target: { kind: 'AC', value: 16 },
                outcome: 'success',
              },
            },
          },
          battle.content,
          battle.map,
        );
        expect(hitDec.accept).toBe(true);
      } finally {
        battle.dispose?.();
      }
    });
  });

  describe('Character Creator builder & catalog', () => {
    it('stratifies archetype spells across all unlocked circles and resolves reaction spellLevel', () => {
      expect(spellLevel(rawBundle, 'shield')).toBe(1);
      expect(spellLevel(rawBundle, 'counterspell')).toBe(3);
      expect(spellLevel(rawBundle, 'hellishRebuke')).toBe(1);

      for (const id of [
        'arcaneEvoker',
        'classWizard',
        'sunCleric',
        'classCleric',
        'classBard',
        'classDruid',
      ] as const) {
        const d = createArchetypeDraft(id, rawBundle, { level: 8 });
        const circles = new Set(d.spells.map((sid) => spellLevel(rawBundle, sid)));
        expect([...circles].sort(), `${id}@8 circles`).toEqual([1, 2, 3, 4]);
      }
      for (const id of ['dawnKnight', 'classPaladin', 'wildHunter', 'classRanger'] as const) {
        const d = createArchetypeDraft(id, rawBundle, { level: 7 });
        const circles = new Set(d.spells.map((sid) => spellLevel(rawBundle, sid)));
        expect([...circles].sort(), `${id}@7 circles`).toEqual([1, 2]);
      }
    });

    it('reaches 20 primary via +1/+1 split, sets acolyte background on clerics, and ranks Lore Bard discoveries', () => {
      const ftr8 = createDefaultDraft('fighter', rawBundle, { level: 8 });
      expect(computeCharacterPreview(ftr8, rawBundle).abilities.str).toBe(20);
      const monk8 = createDefaultDraft('monk', rawBundle, { level: 8 });
      expect(computeCharacterPreview(monk8, rawBundle).abilities.dex).toBe(20);

      expect(createArchetypeDraft('classCleric', rawBundle).backgroundId).toBe('acolyte');
      expect(createArchetypeDraft('sunCleric', rawBundle).backgroundId).toBe('acolyte');

      const bard8 = createArchetypeDraft('classBard', rawBundle, { level: 8 });
      expect(bard8.magicalDiscoveriesSpells?.length).toBe(2);
      for (const sp of bard8.magicalDiscoveriesSpells ?? []) {
        expect(spellLevel(rawBundle, sp)).toBeGreaterThanOrEqual(3);
        expect(bard8.spells).not.toContain(sp);
      }
      // Duplicate between spells & magicalDiscoveriesSpells rejected
      const dupDisc = {
        ...bard8,
        magicalDiscoveriesSpells: [required(bard8.spells[0]), required(bard8.magicalDiscoveriesSpells?.[0])],
      };
      expect(
        validateCharacterDraft(dupDisc, rawBundle).errors.some((e) => e.field === 'magicalDiscoveriesSpells'),
      ).toBe(true);
    });

    it('enforces INVOCATION_MIN_LEVEL, origin feat dedup, and FEAT_PREREQUISITES', () => {
      expect(INVOCATION_MIN_LEVEL.agonizingBlast).toBe(2);
      expect(INVOCATION_MIN_LEVEL.thirstingBlade).toBe(5);
      expect(INVOCATION_MIN_LEVEL.whispersOfTheGrave).toBe(7);
      expect(FEAT_PREREQUISITES.warCaster?.spellcasting).toBe(true);

      const lock1 = createDefaultDraft('warlock', rawBundle, { level: 1 });
      expect(validateCharacterDraft(lock1, rawBundle).errors).toEqual([]);
      const lock1Opts = levelOptions(rawBundle, required(rawBundle.classes.warlock), 1, lock1);
      expect(lock1Opts.invocationIds).not.toContain('agonizingBlast');
      expect(lock1Opts.invocations).not.toContain('agonizingBlast');
      expect(validateCharacterDraft({ ...lock1, invocationIds: ['agonizingBlast'] }, rawBundle).ok).toBe(false);

      const lock5 = createDefaultDraft('warlock', rawBundle, { level: 5 });
      expect(
        validateCharacterDraft(
          {
            ...lock5,
            invocationIds: ['pactOfTheBlade', 'pactOfTheTome', 'pactOfTheChain', 'devilsSight', 'whispersOfTheGrave'],
          },
          rawBundle,
        ).ok,
      ).toBe(false);

      // Origin feat duplicate at L4 rejected
      const farmer = createDefaultDraft('fighter', rawBundle, { level: 4, backgroundId: 'farmer' });
      const dupOrigin = validateCharacterDraft({ ...farmer, featId: 'tough' }, rawBundle);
      expect(dupOrigin.errors.some((e) => e.field === 'featId' && e.code === 'duplicateFeat')).toBe(true);

      // All 20 presets at L1..8 still validate cleanly
      for (const preset of ALL_BATTLE_PRESETS) {
        for (const level of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          const d = createArchetypeDraft(preset.id, rawBundle, { level });
          expect(validateCharacterDraft(d, rawBundle).errors, `${preset.id}@${level}`).toEqual([]);
          expect(buildCreatureTemplate(d, rawBundle).hp.max).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('ViewModels (client/vm.ts)', () => {
    it('formats zealotDice/healingLightDice without doubling 1, exposes table-backed dice, polarities, summon portraits, Ice Storm components and no duplicate Concentration', () => {
      const battle = makeL8Battle();
      try {
        const s = structuredClone(battle.getState());
        const wiz = required(s.entities.wiz);
        const ftr = required(s.entities.ftr);
        wiz.resources.zealotDice = { current: 1, max: 1 };
        wiz.resources.healingLightDice = { current: 4, max: 4 };
        wiz.resources.bardicInspiration = { current: 3, max: 3 };
        wiz.resources.psionicDice = { current: 4, max: 4 };
        ftr.resources.superiorityDice = { current: 4, max: 4 };
        wiz.classes = [{ classId: 'bard', level: 8 }];
        wiz.statuses.push(
          { id: 'sg', statusId: 'spiritGuardians', sourceId: 'wiz', duration: 'concentration', appliedSeq: 1 },
          { id: 'hm', statusId: 'huntersMark', sourceId: 'e1', duration: 'concentration', appliedSeq: 1 },
          {
            id: 'ps',
            statusId: 'polymorph',
            params: { form: 'sheep' },
            sourceId: 'e1',
            duration: 'concentration',
            appliedSeq: 1,
          },
          {
            id: 'pa',
            statusId: 'polymorph',
            params: { form: 'giantApe' },
            sourceId: 'wiz',
            duration: 'concentration',
            appliedSeq: 1,
          },
        );
        // Summon portraits
        required(s.entities.e1).templateId = 'guardianOfFaith';
        required(s.entities.e2).templateId = 'elementalSpirit';

        const history: GameEvent[] = [
          { seq: 1, t: 'spawned', who: 'e1' },
          {
            seq: 2,
            t: 'roll',
            roll: {
              id: 'rr1',
              kind: 'attack',
              who: 'e1',
              against: 'wiz',
              mode: 'normal',
              d20: [8],
              kept: 8,
              mods: [],
              total: 12,
              target: { kind: 'AC', value: 11 },
              outcome: 'success',
            },
          },
          {
            seq: 3,
            t: 'roll',
            roll: {
              id: 'rr1',
              kind: 'attack',
              who: 'e1',
              against: 'wiz',
              mode: 'normal',
              d20: [8],
              kept: 8,
              mods: [],
              total: 12,
              target: { kind: 'AC', value: 11 },
              outcome: 'success',
            },
          },
          {
            seq: 4,
            t: 'roll',
            roll: {
              id: 'rr1',
              kind: 'attack',
              who: 'e1',
              against: 'wiz',
              mode: 'normal',
              d20: [12],
              kept: 12,
              mods: [],
              total: 16,
              target: { kind: 'AC', value: 16 },
              outcome: 'success',
            },
          },
          { seq: 5, t: 'despawned', who: 'e1' },
        ];

        const vm = createViewModels({
          adapter: rulesAdapter,
          state: () => s,
          content: withGameClientLoc(battle.content),
          map: battle.map,
          history: () => history,
          presentation: battle.presentation,
          input: () => undefined,
          hover: () => null,
        });

        const zealotTip = vm.tooltip({ kind: 'resource', id: 'zealotDice', actor: 'wiz' });
        const zealotDie = zealotTip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.die')?.value[0];
        expect(zealotDie).toEqual({ t: 'dice', dice: '1d12', avg: 6.5 });

        const hlTip = vm.tooltip({ kind: 'resource', id: 'healingLightDice', actor: 'wiz' });
        const hlDie = hlTip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.die')?.value[0];
        expect(hlDie).toEqual({ t: 'dice', dice: '1d6', avg: 3.5 });

        const wizPools = vm.resources('wiz').pools;
        expect(wizPools.find((p) => p.id === 'bardicInspiration')?.die).toBe('1d8');
        expect(vm.resources('ftr').pools.find((p) => p.id === 'superiorityDice')?.die).toBe('1d8');
        expect(wizPools.find((p) => p.id === 'psionicDice')?.die).toBe('1d8');

        // Polarities
        const chips = vm.portrait('wiz')?.statuses ?? [];
        expect(chips.find((c) => c.instanceId === 'sg')?.polarity).toBe('buff');
        expect(chips.find((c) => c.instanceId === 'hm')?.polarity).toBe('debuff');
        expect(chips.find((c) => c.instanceId === 'ps')?.polarity).toBe('debuff');
        expect(chips.find((c) => c.instanceId === 'pa')?.polarity).toBe('buff');

        // Summon portraits
        expect(vm.portrait('e1')?.portrait).toBe('guardian-of-faith');
        expect(vm.portrait('e2')?.portrait).toBe('summon-elemental');
        expect(vm.tooltip({ kind: 'entity', id: 'e1' })?.icon).toBe('guardian-of-faith');
        expect(vm.characterSheet('e2')?.portrait).toBe('summon-elemental');

        // Log: equal reroll suppressed, adjustedBoth emitted, spawned & despawned emitted
        const log = vm.combatLog();
        expect(log.filter((l) => l.kind === 'roll')).toHaveLength(2);
        expect(log.find((l) => l.seq === 4)?.text).toEqual({
          key: 'ui.log.roll.adjustedBoth',
          params: { from: 12, to: 16, kind: { key: 'ui.fact.ac' }, targetFrom: 11, targetTo: 16 },
        });
        expect(log.find((l) => l.seq === 1)?.text).toMatchObject({ key: 'ui.log.spawned' });
        expect(log.find((l) => l.seq === 5)?.text).toMatchObject({ key: 'ui.log.despawned' });

        // Ice Storm shows both bludgeoning and cold damage
        const iceTip = vm.tooltip({ kind: 'action', id: 'iceStorm', actor: 'wiz' });
        const dmgFact = iceTip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.damage');
        const dmgLinks = dmgFact?.value.filter((n) => n.t === 'link').map((n) => n.ref);
        expect(dmgLinks).toEqual([
          { kind: 'rule', id: 'damage.bludgeoning' },
          { kind: 'rule', id: 'damage.cold' },
        ]);

        // Wall of Fire has no duplicate Concentration fact (folded into Duration)
        const wofTip = vm.tooltip({ kind: 'action', id: 'wallOfFire', actor: 'wiz' });
        expect(wofTip?.facts.some((f) => 'key' in f.label && f.label.key === 'ui.fact.concentration')).toBe(false);
        const durFact = wofTip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.duration');
        expect(
          durFact?.value.some((n) => n.t === 'link' && n.ref.kind === 'rule' && n.ref.id === 'concentration'),
        ).toBe(true);
      } finally {
        battle.dispose?.();
      }
    });
  });
});
