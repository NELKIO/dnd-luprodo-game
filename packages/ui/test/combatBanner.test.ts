import { createArchetypeDraft, createBattleSession, createSession } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState, RollBreakdown } from '../src/gameTypes';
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
});
