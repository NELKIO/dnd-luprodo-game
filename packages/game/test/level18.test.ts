import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  type Creature,
  type GameEvent,
  newTurnState,
  resolveAction,
  type TargetSpec,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  autoLevelUpDraft,
  BATTLE_MODERATE_XP,
  type BattleConfig,
  buildBattleScenario,
  buildCreatureTemplate,
  chooseAiCommand,
  chooseTowerShrine,
  createArchetypeDraft,
  createTowerRun,
  listAvailableEnemies,
  loadTowerArchive,
  matchHighLevelEnemies,
  saveTowerArchive,
  validateCharacterDraft,
} from '../src';
import { applyWithAiReactions } from '../src/ai/brain';
import { scoreCandidates } from '../src/ai/score';

const bundle = loadBundle(STAGE0_PACKS);
const bosses = ['astralStarTitan', 'pitFiendSovereign', 'eclipseArchlich', 'ancientMagmaWyrm'];
const party = ['classWizard', 'classWarlock', 'classCleric', 'classFighter'] as const;
function fight(boss: string) {
  const config: BattleConfig = {
    arenaId: 'trialCourtyard',
    preset: 'sakura',
    mode: 'spectate',
    seed: `tier18:${boss}`,
    alpha: party.map((id) => ({
      slotId: id,
      team: 'alpha',
      controller: 'ai',
      source: { kind: 'custom', draft: createArchetypeDraft(id, bundle, { level: 18 }) },
    })),
    beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: boss } }],
  };
  return buildBattleScenario(config);
}
function actorOf(b: ReturnType<typeof fight>, id: string) {
  const actor = b.state.entities[id];
  if (!actor) throw Error(id);
  return actor;
}
function turn(b: ReturnType<typeof fight>, c: Creature) {
  const combat = b.state.combat;
  if (!combat) throw Error('missing combat');
  combat.index = combat.order.findIndex((x) => x.entityId === c.id);
  combat.turn = newTurnState(b.state, c.id, b.content);
  combat.turn.movementLeft = 0;
}

describe('tier 18', () => {
  it.each(bosses)(
    'plays a seeded battle against %s with deterministic legal AI commands',
    (boss) => {
      const { state, content, map } = fight(boss);
      expect(state.mode).toBe('combat');
      let s = state;
      const actors = new Set<string>();
      for (let n = 0; n < 36 && s.combat; n++) {
        const actor = s.combat.turn.actorId;
        actors.add(actor);
        const command = chooseAiCommand(s, actor, content, map);
        expect(chooseAiCommand(structuredClone(s), actor, content, map)).toEqual(command);
        const result = applyWithAiReactions(s, command, content, map);
        if (!result.ok) throw Error(JSON.stringify(result.reasons));
        s = result.state;
        if (actors.has('boss') && actors.size >= 3) break;
      }
      expect(actors.has('boss')).toBe(true);
      expect(actors.size).toBeGreaterThanOrEqual(3);
    },
    30000,
  );

  it('resolves free mastery, a ninth slot, and a pact-independent ninth Arcanum in combat', () => {
    const b = fight('ancientMagmaWyrm');
    const { state, content, map } = b;
    const wizard = actorOf(b, 'classWizard'),
      lock = actorOf(b, 'classWarlock'),
      boss = actorOf(b, 'boss');
    for (const c of Object.values(state.entities))
      c.reactionPolicy = Object.fromEntries(Object.keys(content.reactions).map((id) => [id, 'off']));
    boss.pos = { x: 12, y: 0, z: 10 };
    wizard.pos = { x: 6, y: 0, z: 10 };
    lock.pos = { x: 6, y: 0, z: 12 };
    const out: GameEvent[] = [];
    const cast = (c: Creature, action: string, targets: TargetSpec, slotLevel?: number) => {
      turn(b, c);
      expect(validateAction(state, c.id, action, targets, { slotLevel }, content, map).reasons, action).toEqual([]);
      resolveAction(state, { t: 'useAction', actor: c.id, action, targets, slotLevel }, content, map, out);
      expect(state.pendingReaction).toBeUndefined();
    };
    expect(wizard.spellMastery?.[1]).toBe('magicMissile');
    const before = structuredClone(wizard.resources.spellSlot);
    cast(wizard, 'magicMissile', { entities: [boss.id, boss.id, boss.id] });
    expect(wizard.resources.spellSlot).toEqual(before);
    const pact = structuredClone(lock.resources.spellSlot);
    expect(lock.mysticArcanum?.[9]).toBe('powerWordKill');
    cast(lock, 'powerWordKill', { entities: [boss.id] });
    expect(lock.resources.mysticArcanum9?.current).toBe(0);
    expect(lock.resources.spellSlot).toEqual(pact);
    cast(wizard, 'meteorSwarm', { points: [18, 19, 20, 21].map((x) => ({ x, y: 0, z: 10 })) }, 9);
    expect(wizard.resources.spellSlot?.byLevel?.[8]).toBe(0);
    expect(boss.hp.current).toBeLessThan(boss.hp.max);
  });

  it('prioritizes an execution at 100 HP, rescues wounded allies and avoids allied meteor impacts', () => {
    const b = fight('astralStarTitan');
    const { state, content, map } = b;
    const wizard = actorOf(b, 'classWizard'),
      lock = actorOf(b, 'classWarlock'),
      priest = actorOf(b, 'classCleric'),
      boss = actorOf(b, 'boss');
    for (const [i, id] of party.entries()) actorOf(b, id).pos = { x: 4, y: 0, z: 6 + i * 1.5 };
    boss.pos = { x: 17, y: 0, z: 9 };
    boss.hp.current = 100;
    turn(b, lock);
    expect(chooseAiCommand(state, lock.id, content, map)).toMatchObject({
      t: 'useAction',
      action: 'powerWordKill',
      targets: { entities: ['boss'] },
    });
    turn(b, wizard);
    const meteor = scoreCandidates(state, wizard.id, content, map).find((c) => c.tag === 'aoe:meteorSwarm')?.cmd;
    if (meteor?.t !== 'useAction' || !meteor.targets.points?.length) throw Error('no safe impact');
    expect(new Set(meteor.targets.points.map((p) => JSON.stringify(p))).size).toBe(4);
    expect(
      validateAction(state, wizard.id, meteor.action, meteor.targets, { slotLevel: 9 }, content, map, 'submit').ok,
    ).toBe(true);
    for (const p of meteor.targets.points)
      for (const id of party) {
        const { x, z } = actorOf(b, id).pos;
        expect(Math.hypot(p.x - x, p.z - z)).toBeGreaterThan(12);
      }
    wizard.hp.current = lock.hp.current = 1;
    turn(b, priest);
    const heal = chooseAiCommand(state, priest.id, content, map);
    expect(heal).toMatchObject({ t: 'useAction', action: 'massHeal' });
    if (heal.t === 'useAction')
      expect(heal.targets.healing).toEqual({ [lock.id]: lock.hp.max - 1, [wizard.id]: wizard.hp.max - 1 });
  });

  it('rejects invalid mastery and reports manual unlocks', () => {
    const d = createArchetypeDraft('classWizard', bundle, { level: 18 });
    for (const spellMastery of [undefined, { 1: 'shield', 2: 'mistyStep' }, { 1: 'magicMissile', 2: 'magicMissile' }])
      expect(validateCharacterDraft({ ...d, spellMastery }, bundle).errors.map((e) => e.field)).toContain(
        'spellMastery',
      );
    const manual = autoLevelUpDraft(bundle, autoLevelUpDraft(bundle, d, 17).draft, 18, { autoFillChoices: false });
    expect(manual.summary.pendingChoices).toContainEqual({ kind: 'spellMastery', count: 2, level: 18 });
    const fighter = autoLevelUpDraft(bundle, createArchetypeDraft('classFighter', bundle, { level: 16 }), 18);
    expect(fighter.summary.resourceChanges).toEqual(
      expect.arrayContaining([
        { id: 'actionSurge', prev: 1, next: 2 },
        { id: 'indomitable', prev: 2, next: 3 },
      ]),
    );
    expect(buildCreatureTemplate(fighter.draft, bundle).resources).toMatchObject({
      actionSurge: { max: 2 },
      indomitable: { max: 3 },
    });
  });

  it.each([
    [17, 7200],
    [18, 8200],
  ])('matches four L%i heroes without exceeding Moderate', (level, allowance) => {
    expect(BATTLE_MODERATE_XP[level]).toBe(allowance);
    const pool = listAvailableEnemies(bundle).map(({ templateId, template, cr }) => ({
      templateId,
      cr,
      xp: template.xp ?? 0,
      legendary: template.resources?.legendaryActions?.max ?? 0,
    }));
    const alpha = { count: 4, avgLevel: level, moderate: 4 * allowance };
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const match = matchHighLevelEnemies(pool, alpha, 6, null, i);
      expect(match.reduce((sum, e) => sum + e.xp, 0)).toBeLessThanOrEqual(alpha.moderate);
      expect(match.filter((e) => e.cr >= 17)).toHaveLength(1);
      if (match[0]) seen.add(match[0].templateId);
    }
    expect(seen).toEqual(new Set(bosses));
  });

  it('ascends past the seventh floor and round-trips both fixed and ascending L18 saves', () => {
    const party = [createArchetypeDraft('classWizard', bundle, { level: 18 })];
    const fixed = createTowerRun({ party, seed: 'spire', startLevel: 18 }, bundle);
    let run = createTowerRun({ party, seed: 'spire' }, bundle);
    for (let floor = 2; floor <= 10; floor++) {
      run = chooseTowerShrine({ ...run, phase: 'shrine' }, 'brew', bundle);
      if (floor >= 7) expect(run.party[0]?.draft.level).toBe(9 + floor);
    }
    for (const active of [fixed, run]) {
      let json = '';
      const store = {
        getItem: () => json,
        setItem: (_: string, s: string) => {
          json = s;
        },
      };
      expect(saveTowerArchive({ active, records: [] }, store)).toBe(true);
      expect(loadTowerArchive(bundle, store).active?.party[0]?.draft.spellMastery).toEqual(party[0]?.spellMastery);
    }
  });
});
