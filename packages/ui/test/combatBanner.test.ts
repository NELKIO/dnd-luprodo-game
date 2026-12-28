import { createArchetypeDraft, createBattleSession, createMockSession, createSession } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { reactionPromptVM } from '../src/adapters/reaction';
import type { GameEvent, GameState, ReactionPrompt, RollBreakdown } from '../src/gameTypes';
import { createT } from '../src/i18n/useT';
import {
  attacksPerActionEstimate,
  CombatBannerDirector,
  createBannerTracker,
  extractCombatBanners,
} from '../src/slots/combatBanner';

const seedSession = createSession({ checkpoint: 'combat', seed: 'banner-seed', autoAi: false });
const bundle = seedSession.content;
seedSession.dispose?.();
const tRu = createT('ru', bundle.loc);
const tEn = createT('en', bundle.loc);

function makeRoll(overrides: Partial<RollBreakdown> = {}): RollBreakdown {
  return {
    id: 'roll-1',
    kind: 'attack',
    who: 'fighter',
    against: 'foe',
    ability: 'dex',
    mode: 'normal',
    d20: [8],
    kept: 8,
    mods: [{ label: 'rules.ability.dex', value: 4 }],
    total: 12,
    target: { kind: 'AC', value: 16 },
    outcome: 'failure',
    ...overrides,
  };
}

describe('CombatBanner & adjusted roll log', () => {
  it('counts all three Fighter strikes on L11 without reporting Action Surge', () => {
    const draft = createArchetypeDraft('classFighter', bundle, { level: 11 });
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'third',
        alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'titanIronGolem' } },
        ],
      },
      { autoAi: false },
    );
    try {
      const state = session.getState();
      expect(attacksPerActionEstimate(state, 'hero', session.content).count).toBe(3);
      const tracker = createBannerTracker();
      const hit = (seq: number) =>
        extractCombatBanners(
          [{ seq, t: 'actionDeclared', actor: 'hero', action: 'meleeAttack', targets: { entities: ['foe'] } }],
          state,
          session.content,
          tracker,
        );
      hit(1);
      hit(2);
      const step = hit(3)[0]?.subtitle ?? '';
      expect(tRu(step)).toContain('удар 3 из 3');
      expect(tEn(step)).toContain('strike 3 of 3');
    } finally {
      session.dispose?.();
    }
  });
  it('explains Extra Attack, Precision Attack roll shift, Action Surge and Elemental Spirit Multiattack clearly', () => {
    const fighterDraft = createArchetypeDraft('vanguard', bundle, { level: 5 });
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'banner-test-1',
        alpha: [{ slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: fighterDraft } }],
        beta: [
          { slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
        ],
      },
      { autoAi: false },
    );

    try {
      const state = structuredClone(session.getState());
      const fighterId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'party') ?? '';
      const foeId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'hostile') ?? '';
      expect(fighterId).toBeTruthy();
      expect(foeId).toBeTruthy();

      // 1. Turn start shows Extra Attack (2 strikes per action)
      expect(attacksPerActionEstimate(state, fighterId, bundle).count).toBe(2);
      const tracker = createBannerTracker();
      const turnBanners = extractCombatBanners(
        [{ seq: 10, t: 'turnStarted', actor: fighterId }],
        state,
        bundle,
        tracker,
      );
      expect(turnBanners).toHaveLength(1);
      expect(tRu(turnBanners[0]?.subtitle ?? '')).toContain('Доп. атака: 2');
      expect(tEn(turnBanners[0]?.subtitle ?? '')).toContain('Extra Attack: 2');

      // 2. First shot (no spam banner on single-hero 1st shot), second shot explains Precision Attack roll shift
      const shot1 = extractCombatBanners(
        [{ seq: 11, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } }],
        state,
        bundle,
        tracker,
      );
      expect(shot1).toHaveLength(0);

      const initialMiss = makeRoll({ id: 'r-shot2', who: fighterId, against: foeId, total: 12, outcome: 'failure' });
      const adjustedHit = makeRoll({ id: 'r-shot2', who: fighterId, against: foeId, total: 16, outcome: 'success' });
      const shot2Precision = extractCombatBanners(
        [
          { seq: 12, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } },
          { seq: 13, t: 'roll', roll: initialMiss },
          { seq: 14, t: 'reactionUsed', who: fighterId, reaction: 'precisionAttack' },
          { seq: 15, t: 'roll', roll: adjustedHit },
        ],
        state,
        bundle,
        tracker,
      );
      expect(shot2Precision).toHaveLength(1);
      expect(shot2Precision[0]?.tone).toBe('good');
      expect(tRu(shot2Precision[0]?.title ?? '')).toContain('Точный удар');
      expect(tRu(shot2Precision[0]?.subtitle ?? '')).toContain('12 → 16');

      // 3. Action Surge banner + 3rd shot clarifies it is from Action Surge!
      const surge = extractCombatBanners(
        [{ seq: 16, t: 'actionDeclared', actor: fighterId, action: 'actionSurge', targets: {} }],
        state,
        bundle,
        tracker,
      );
      expect(surge).toHaveLength(1);
      expect(tRu(surge[0]?.subtitle ?? '')).toContain('Дополнительное действие');

      const shot3 = extractCombatBanners(
        [{ seq: 17, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } }],
        state,
        bundle,
        tracker,
      );
      expect(shot3).toHaveLength(1);
      expect(tRu(shot3[0]?.subtitle ?? '')).toContain('Всплеск действий');

      // 4. Elemental Spirit L4 summon shows Multiattack (2 strikes per action) & step 1/2, 2/2
      const elemId = 'summon:elem';
      const elemTpl = bundle.creatures.elementalSpirit;
      expect(elemTpl).toBeDefined();
      const withElem: GameState = structuredClone(state);
      const baseEntity = withElem.entities[fighterId];
      if (baseEntity && elemTpl) {
        withElem.entities[elemId] = {
          ...structuredClone(baseEntity),
          id: elemId,
          templateId: 'elementalSpirit',
          name: elemTpl.name,
          classes: [],
          features: [],
          actions: ['elementalSlam'],
          summon: { ownerId: fighterId, sourceAction: 'summonElemental', slotLevel: 4 },
        };
      }
      expect(attacksPerActionEstimate(withElem, elemId, bundle)).toEqual({ count: 2, isSummonOrMonster: true });
      const elemTurn = extractCombatBanners([{ seq: 20, t: 'turnStarted', actor: elemId }], withElem, bundle, tracker);
      expect(tRu(elemTurn[0]?.subtitle ?? '')).toContain('Мультиатака: 2');

      const slam1 = extractCombatBanners(
        [{ seq: 21, t: 'actionDeclared', actor: elemId, action: 'elementalSlam', targets: { entities: [foeId] } }],
        withElem,
        bundle,
        tracker,
      );
      expect(tRu(slam1[0]?.subtitle ?? '')).toContain('1 из 2');
      const slam2 = extractCombatBanners(
        [{ seq: 22, t: 'actionDeclared', actor: elemId, action: 'elementalSlam', targets: { entities: [foeId] } }],
        withElem,
        bundle,
        tracker,
      );
      expect(tRu(slam2[0]?.subtitle ?? '')).toContain('2 из 2');
    } finally {
      session.dispose?.();
    }
  });

  it('explains Shield AC shift, Counterspell, Death Ward and Concentration loss', () => {
    const wizDraft = createArchetypeDraft('classWizard', bundle, { level: 8 });
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'banner-test-2',
        alpha: [{ slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: wizDraft } }],
        beta: [
          { slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
        ],
      },
      { autoAi: false },
    );

    try {
      const state = structuredClone(session.getState());
      const wizId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'party') ?? '';
      const foeId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'hostile') ?? '';
      const tracker = createBannerTracker();

      // Shield raises AC 11 -> 16 turning 14 hit into miss
      const hitBefore = makeRoll({
        id: 'r-sh',
        who: foeId,
        against: wizId,
        total: 14,
        target: { kind: 'AC', value: 11 },
        outcome: 'success',
      });
      const missAfter = makeRoll({
        id: 'r-sh',
        who: foeId,
        against: wizId,
        total: 14,
        target: { kind: 'AC', value: 16 },
        outcome: 'failure',
      });
      const shieldBanner = extractCombatBanners(
        [
          { seq: 30, t: 'roll', roll: hitBefore },
          { seq: 31, t: 'reactionUsed', who: wizId, reaction: 'shield' },
          { seq: 32, t: 'roll', roll: missAfter },
        ],
        state,
        bundle,
        tracker,
      );
      expect(shieldBanner[0]?.tone).toBe('good');
      expect(tRu(shieldBanner[0]?.subtitle ?? '')).toContain('КД 11 → 16');

      // Counterspell interrupted
      const csBanner = extractCombatBanners(
        [
          { seq: 40, t: 'reactionUsed', who: wizId, reaction: 'counterspell' },
          {
            seq: 41,
            t: 'roll',
            roll: makeRoll({
              id: 'r-cs',
              kind: 'save',
              who: foeId,
              ability: 'con',
              total: 6,
              target: { kind: 'DC', value: 15 },
              outcome: 'failure',
            }),
          },
        ],
        state,
        bundle,
        tracker,
      );
      expect(tRu(csBanner[0]?.subtitle ?? '')).toContain('прервано');

      // Death Ward saved at 1 HP
      const dwState = structuredClone(state);
      const wiz = dwState.entities[wizId];
      if (wiz) wiz.hp.current = 1;
      const dwBanner = extractCombatBanners(
        [{ seq: 50, t: 'statusRemoved', target: wizId, statusId: 'deathWard', instanceId: 'st-dw' }],
        dwState,
        bundle,
        tracker,
      );
      expect(dwBanner[0]?.tone).toBe('good');
      expect(tRu(dwBanner[0]?.subtitle ?? '')).toContain('1 ОЗ');
      for (const [i, reason] of ['dispelled', 'expired', 'triggered'].entries()) {
        const banners = extractCombatBanners(
          [{ seq: 51 + i, t: 'statusRemoved', target: wizId, statusId: 'deathWard', instanceId: 'st-dw', reason }],
          dwState,
          bundle,
          tracker,
        );
        expect(
          banners.map((b) => b.icon),
          reason,
        ).toEqual(reason === 'triggered' ? ['death-ward'] : []);
      }

      // Concentration lost
      const concBanner = extractCombatBanners(
        [{ seq: 55, t: 'concentration', op: 'end', who: foeId, actionId: 'huntersMark' } as GameEvent],
        state,
        bundle,
        tracker,
      );
      expect(concBanner[0]?.tone).toBe('warn');
      expect(tRu(concBanner[0]?.title ?? '')).toContain('теряет концентрацию');

      // Director dedupes and resets cleanly
      const dir = new CombatBannerDirector();
      if (concBanner[0]) {
        dir.show(concBanner[0]);
        expect(dir.get()?.id).toBe(concBanner[0].id);
        dir.reset();
        expect(dir.get()).toBeNull();
      }
      dir.dispose();
    } finally {
      session.dispose?.();
    }
  });

  it('never double-counts attacks across start+impact phases and delays impact banners until impact', () => {
    const fighterDraft = createArchetypeDraft('vanguard', bundle, { level: 5 });
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'banner-test-3',
        alpha: [{ slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: fighterDraft } }],
        beta: [
          { slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
        ],
      },
      { autoAi: false },
    );

    try {
      const state = structuredClone(session.getState());
      const fighterId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'party') ?? '';
      const foeId = Object.keys(state.entities).find((id) => state.entities[id]?.faction === 'hostile') ?? '';
      const tracker = createBannerTracker();

      // Same batch delivered at 'start' then 'impact': first shot must stay count=1 (no fake Extra Attack 2/2!),
      // and lethal 'life: downed' must appear ONLY at 'impact' (never spoiling before projectile lands).
      const lethalBatch: GameEvent[] = [
        { seq: 100, t: 'turnStarted', actor: fighterId },
        { seq: 101, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } },
        { seq: 102, t: 'life', who: foeId, state: 'downed' },
      ];
      const onStart = extractCombatBanners(lethalBatch, state, bundle, tracker, 'start');
      expect(tracker.attacksThisTurn.get(fighterId)).toBe(1);
      // Only turnStarted banner on start (not downed!)
      expect(onStart).toHaveLength(1);
      expect(onStart[0]?.id).toBe('banner:turn:100');

      const onImpact = extractCombatBanners(lethalBatch, state, bundle, tracker, 'impact');
      expect(tracker.attacksThisTurn.get(fighterId)).toBe(1);
      expect(onImpact).toHaveLength(1);
      expect(onImpact[0]?.id).toBe('banner:life:102');
      expect(tEn(onImpact[0]?.title)).toBe(`${tEn(onImpact[0]?.actorName)} is down`);

      // Replacing your own concentration spell (end + start in same batch) must NOT show "lost concentration" on impact!
      const replaceConcBatch: GameEvent[] = [
        { seq: 110, t: 'concentration', op: 'end', who: fighterId, actionId: 'huntersMark' },
        { seq: 111, t: 'concentration', op: 'start', who: fighterId, actionId: 'bless' },
      ];
      extractCombatBanners(replaceConcBatch, state, bundle, tracker, 'start');
      const replaceImpact = extractCombatBanners(replaceConcBatch, state, bundle, tracker, 'impact');
      expect(replaceImpact).toHaveLength(0);
    } finally {
      session.dispose?.();
    }
  });

  it('covers L6-8 fixes: giantInsectPoisonJab 1/2 & 2/2, Haste 3rd attack, Nick, reaction roll-kind isolation, dual reactions, counterspell spell name, deathWard with queued damage, conc end after start', () => {
    const fighterDraft = createArchetypeDraft('vanguard', bundle, { level: 5 });
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'banner-test-4',
        alpha: [{ slotId: 'a1', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: fighterDraft } }],
        beta: [
          { slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'royalGuard' } },
        ],
      },
      { autoAi: false },
    );
    try {
      const base = structuredClone(session.getState());
      const fighterId = Object.keys(base.entities).find((id) => base.entities[id]?.faction === 'party') ?? '';
      const foeId = Object.keys(base.entities).find((id) => base.entities[id]?.faction === 'hostile') ?? '';
      const tracker = createBannerTracker();

      // 1. giantInsectPoisonJab (meleeSpell summon attack) shows Multiattack 1/2 and 2/2
      const insectId = 'summon:insect';
      const insectTpl = bundle.creatures.giantInsect;
      const withInsect: GameState = structuredClone(base);
      const baseEnt = withInsect.entities[fighterId];
      if (baseEnt && insectTpl) {
        withInsect.entities[insectId] = {
          ...structuredClone(baseEnt),
          id: insectId,
          templateId: 'giantInsect',
          name: insectTpl.name,
          classes: [],
          features: [],
          actions: ['giantInsectPoisonJab'],
          summon: { ownerId: fighterId, sourceAction: 'giantInsect', slotLevel: 4 },
        };
      }
      const jab1 = extractCombatBanners(
        [
          {
            seq: 201,
            t: 'actionDeclared',
            actor: insectId,
            action: 'giantInsectPoisonJab',
            targets: { entities: [foeId] },
          },
        ],
        withInsect,
        bundle,
        tracker,
      );
      expect(tRu(jab1[0]?.subtitle ?? '')).toContain('1 из 2');
      const jab2 = extractCombatBanners(
        [
          {
            seq: 202,
            t: 'actionDeclared',
            actor: insectId,
            action: 'giantInsectPoisonJab',
            targets: { entities: [foeId] },
          },
        ],
        withInsect,
        bundle,
        tracker,
      );
      expect(tRu(jab2[0]?.subtitle ?? '')).toContain('2 из 2');

      // 2. Haste 3rd attack is NOT clamped to "2 из 2"
      const hastedState = structuredClone(base);
      hastedState.entities[fighterId]?.statuses.push({
        id: 'st-haste',
        statusId: 'haste',
        sourceId: fighterId,
        appliedSeq: 1,
        duration: 'concentration',
      });
      extractCombatBanners([{ seq: 210, t: 'turnStarted', actor: fighterId }], hastedState, bundle, tracker);
      extractCombatBanners(
        [{ seq: 211, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } }],
        hastedState,
        bundle,
        tracker,
      );
      extractCombatBanners(
        [{ seq: 212, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } }],
        hastedState,
        bundle,
        tracker,
      );
      const haste3 = extractCombatBanners(
        [{ seq: 213, t: 'actionDeclared', actor: fighterId, action: 'rangedAttack', targets: { entities: [foeId] } }],
        hastedState,
        bundle,
        tracker,
      );
      expect(tRu(haste3[0]?.subtitle ?? '')).toContain('Ускорение');
      expect(tRu(haste3[0]?.subtitle ?? '')).toContain('#3');

      // 3. Reaction that does NOT modify rolls (riposte) must NOT steal precisionAttack's roll shift;
      //    and Precision Attack + Shield in one batch returns BOTH banners with combined shift!
      const r0 = makeRoll({
        id: 'r-dual',
        who: fighterId,
        against: foeId,
        total: 10,
        target: { kind: 'AC', value: 11 },
        outcome: 'failure',
      });
      const r1 = makeRoll({
        id: 'r-dual',
        who: fighterId,
        against: foeId,
        total: 15,
        target: { kind: 'AC', value: 16 },
        outcome: 'failure',
      });
      const dual = extractCombatBanners(
        [
          { seq: 220, t: 'roll', roll: r0 },
          { seq: 221, t: 'reactionUsed', who: fighterId, reaction: 'precisionAttack' },
          { seq: 222, t: 'reactionUsed', who: foeId, reaction: 'riposte' },
          { seq: 223, t: 'reactionUsed', who: foeId, reaction: 'shield' },
          { seq: 224, t: 'roll', roll: r1 },
        ],
        base,
        bundle,
        tracker,
      );
      expect(dual).toHaveLength(2);
      expect(tRu(dual[0]?.subtitle ?? '')).toContain('10 → 15');
      expect(tRu(dual[0]?.subtitle ?? '')).toContain('11 → 16');
      expect(tRu(dual[1]?.subtitle ?? '')).not.toContain('10 → 15');

      // 4. Counterspell filters saveRoll by caster and uses lastActionName
      extractCombatBanners(
        [{ seq: 230, t: 'actionDeclared', actor: foeId, action: 'fireball', targets: {} }],
        base,
        bundle,
        tracker,
      );
      const cs = extractCombatBanners(
        [
          { seq: 231, t: 'reactionUsed', who: fighterId, reaction: 'counterspell' },
          {
            seq: 232,
            t: 'roll',
            roll: makeRoll({ id: 'r-cs-other', kind: 'save', who: fighterId, outcome: 'success' }),
          },
          { seq: 233, t: 'roll', roll: makeRoll({ id: 'r-cs-caster', kind: 'save', who: foeId, outcome: 'failure' }) },
        ],
        base,
        bundle,
        tracker,
      );
      expect(tRu(cs[0]?.subtitle ?? '')).toContain('Огненный шар');
      expect(tRu(cs[0]?.subtitle ?? '')).toContain('прервано');

      const save = makeRoll({ id: 'cs-revised', kind: 'save', who: foeId, outcome: 'failure' });
      const corrected = extractCombatBanners(
        [
          { seq: 234, t: 'reactionUsed', who: fighterId, reaction: 'counterspell' },
          { seq: 235, t: 'roll', roll: save },
          { seq: 236, t: 'roll', roll: { ...save, total: 22, outcome: 'success' } },
        ],
        base,
        bundle,
        tracker,
      );
      expect(tRu(corrected[0]?.subtitle)).toContain('«Огненный шар» сработало');

      // 5. Death Ward banner fires even if queued damage already dropped entity to 0 HP
      const zeroState = structuredClone(base);
      const ent = zeroState.entities[fighterId];
      if (ent) {
        ent.hp.current = 0;
        ent.life.state = 'downed';
      }
      const dw = extractCombatBanners(
        [
          { seq: 240, t: 'damage', target: fighterId, amount: 12, type: 'slashing', crit: false, parts: [] },
          { seq: 241, t: 'statusRemoved', target: fighterId, statusId: 'deathWard', instanceId: 'st-dw-q' },
        ],
        zeroState,
        bundle,
        tracker,
        'impact',
      );
      expect(dw[0]?.tone).toBe('good');

      // 6. concentration:end AFTER concentration:start (e.g. broken by Hellish Rebuke) MUST NOT be suppressed
      const brokenBatch: GameEvent[] = [
        { seq: 250, t: 'concentration', op: 'start', who: fighterId, actionId: 'bless' },
        { seq: 251, t: 'concentration', op: 'end', who: fighterId, actionId: 'bless' },
      ];
      extractCombatBanners(brokenBatch, base, bundle, tracker, 'start');
      const brokenImpact = extractCombatBanners(brokenBatch, base, bundle, tracker, 'impact');
      expect(brokenImpact).toHaveLength(1);
      expect(brokenImpact[0]?.id).toBe('banner:conc:251');

      for (const [seq, statusId] of [
        [260, 'powerWordStun'],
        [261, 'wordHalt'],
      ] as const) {
        const events: GameEvent[] = [{ seq, t: 'statusApplied', target: foeId, statusId, instanceId: `st-${seq}` }];
        expect(extractCombatBanners(events, base, bundle, tracker, 'start')).toHaveLength(0);
        const result = extractCombatBanners(events, base, bundle, tracker, 'impact');
        expect(result[0]?.subtitle).toEqual({ key: `ui.banner.status.${statusId}` });
        expect(extractCombatBanners(events, base, bundle, tracker, 'impact')).toHaveLength(0);
      }
      const ward = extractCombatBanners(
        [
          { seq: 270, t: 'reactionUsed', who: fighterId, reaction: 'projectedWard' },
          { seq: 271, t: 'resource', who: fighterId, res: 'arcaneWard', delta: -7 },
        ],
        base,
        bundle,
        tracker,
      );
      expect(tEn(ward[0]?.subtitle)).toContain('Damage reduced by 7');
    } finally {
      session.dispose?.();
    }
  });

  it('reactionPromptVM fixes P0/P1: setD20, reroll, cosmicWoe −1d6, bendLuck −1d4, fanaticalFocus, valorDefense, racial hellishRebuke 3d10, Shield cover AC', () => {
    const base = createMockSession('combat');
    const make = (
      reaction: string,
      triggerOverrides: Partial<ReactionPrompt['trigger']> = {},
      options?: string[],
      statePatch?: (st: GameState) => void,
    ) => {
      const st = structuredClone(base.getState());
      statePatch?.(st);
      const p: ReactionPrompt = {
        id: `p-${reaction}`,
        who: 'pim',
        reaction,
        window: 'afterRoll',
        ...(options ? { options } : {}),
        trigger: { actor: 'corvin', target: 'pim', ...triggerOverrides },
      } as ReactionPrompt;
      return reactionPromptVM({
        ...base,
        content: bundle,
        getState: () => ({ ...st, pendingReaction: p }),
      });
    };

    // setD20 (no fake +1d8!)
    const portent = make('portent', {}, ['18', '3']);
    expect(portent?.options.map((o) => tRu(o.label))).toEqual(['18', '3']);
    expect(tRu(portent?.options[1]?.effect?.text ?? '')).toBe('Заменить d20 на 3');
    expect(tRu(portent?.effect?.text ?? '')).toBe('Заменить d20 на 18');
    expect(tEn(portent?.effect?.text ?? '')).toBe('Set d20 to 18');

    // Countercharm replaces the previous roll with the higher of two new dice.
    const cc = make('countercharm');
    expect(tRu(cc?.effect?.text ?? '')).toBe('Перебросить d20 с преимуществом');

    // cosmicWoe -1d6 (mul supported!)
    const woe = make('cosmicWoe');
    expect(tRu(woe?.effect?.text ?? '')).toContain('−1d6');
    expect(tRu(woe?.effect?.text ?? '')).not.toContain('1d8');

    // bendLuckBane -1d4 (mul supported!)
    const bend = make('bendLuckBane');
    expect(tRu(bend?.effect?.text ?? '')).toContain('−1d4');

    // fanaticalFocus reroll + barb rageDamage (+2 at L1)
    const fan = make('fanaticalFocus', {}, undefined, (st) => {
      const pim = st.entities.pim;
      if (pim) pim.classes = [{ classId: 'barbarian', level: 6 }];
    });
    expect(tRu(fan?.effect?.text ?? '')).toContain('Перебросить d20');
    expect(tRu(fan?.effect?.text ?? '')).toContain('+2');
    expect(tRu(fan?.effect?.text ?? '')).not.toContain('1d8');

    // valorDefense takes bard sourceId pool die (NOT ally's own pool!)
    const vd = make('valorDefense', {}, undefined, (st) => {
      const kairen = st.entities.kairen;
      const pim = st.entities.pim;
      if (kairen) kairen.classes = [{ classId: 'bard', level: 3 }];
      if (pim) {
        pim.classes = [{ classId: 'fighter', level: 5 }];
        pim.statuses.push({
          id: 'st-vd',
          statusId: 'valorDie',
          sourceId: 'kairen',
          appliedSeq: 1,
          duration: 'permanent',
        });
      }
    });
    expect(tRu(vd?.effect?.text ?? '')).toContain('−1d6');

    // Free racial Hellish Rebuke (no optionLevels) -> defaultSlotLevel 2 -> 3d10
    const hr = make('hellishRebuke');
    expect(tRu(hr?.effect?.text ?? '')).toContain('3d10');

    // Shield AC preview with cover (attack 14 vs AC 13 -> КД 13 → 18)
    const sh = make('shield', {
      roll: makeRoll({
        id: 'r-cov',
        who: 'corvin',
        against: 'pim',
        total: 14,
        target: { kind: 'AC', value: 13 },
        outcome: 'success',
      }),
    });
    expect(sh?.changes.map((c) => tRu(c)).join(' ')).toContain('КД 13 → 18');
  });
});
