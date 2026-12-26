import { BATTLE_ENEMIES, ENCOUNTER_PRESETS, loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyCommand,
  applyDamage,
  applyStatus,
  attacksPerAction,
  type ContentBundle,
  createRng,
  effectiveAction,
  type GameEvent,
  type GameState,
  mysticArcanumOptions,
  resolveAction,
  rest,
  rollDie,
  shillelaghDie,
  targetCount,
  turnEndRules,
  turnStartRules,
  validateAction,
  XP_FOR_LEVEL,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  chooseAiCommand,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  evaluateAiReaction,
  levelChoices,
} from '../src';

const content = loadBundle(STAGE0_PACKS);

function seedWhere(sides: number[], match: (rolls: number[]) => boolean): string {
  for (let i = 0; i < 20_000; i++) {
    const seed = `l12-seed-${i}`;
    const rng = createRng(seed);
    const rolls = sides.map((s) => rollDie(rng, s));
    if (match(rolls)) return seed;
  }
  throw new Error(`No seed matched for sides ${sides.join(',')}`);
}

const roll20Low = seedWhere([20], ([r]) => r === 2);
const roll20High = seedWhere([20], ([r]) => r === 19);
const roll20Crit = seedWhere([20], ([r]) => r === 20);

function resetTurn(state: GameState, actorId: string, movementLeft = 12): void {
  if (!state.combat) throw new Error('Missing combat');
  state.combat.turn = {
    ...state.combat.turn,
    actorId,
    actionUsed: 0,
    bonusUsed: false,
    attacksLeft: 0,
    hasteUsed: false,
    surgeActionsLeft: 0,
    moved: false,
    movementLeft,
    spellSlotSpentThisTurn: false,
  };
}

function countDiceInParts(parts: readonly { dice?: string }[], dieSides: number): number {
  let total = 0;
  for (const p of parts) {
    if (!p.dice) continue;
    const m = /^(\d+)d(\d+)$/.exec(p.dice);
    if (m && Number(m[2]) === dieSides) total += Number(m[1]);
  }
  return total;
}

function makeBattleState(
  alphaDrafts: Array<{ slotId: string; draft: ReturnType<typeof createDefaultDraft> }>,
  betaTemplates: Array<{ slotId: string; templateId: string }>,
  seed = 'l12-default',
) {
  const session = createBattleSession(
    {
      arenaId: 'academyHall',
      mode: 'spectate',
      preset: 'sakura',
      seed,
      alpha: alphaDrafts.map(({ slotId, draft }) => ({
        slotId,
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft },
      })),
      beta: betaTemplates.map(({ slotId, templateId }) => ({
        slotId,
        team: 'beta',
        controller: 'ai',
        source: { kind: 'template', templateId },
      })),
    },
    { autoAi: false },
  );
  const state: GameState = structuredClone(session.getState());
  const bundle = session.content;
  const map = session.map;
  session.dispose?.();
  return { state, bundle, map, out: [] as GameEvent[] };
}

function makeHeroVsBoss(
  draft: ReturnType<typeof createDefaultDraft>,
  bossTemplateId: string,
  opts: { heroId?: string; bossId?: string; seed?: string; heroPos?: { x: number; y: number; z: number } } = {},
) {
  const heroId = opts.heroId ?? 'hero';
  const bossId = opts.bossId ?? 'boss';
  const { state, bundle, map, out } = makeBattleState(
    [{ slotId: heroId, draft }],
    [{ slotId: bossId, templateId: bossTemplateId }],
    opts.seed ?? 'l12-hero-vs-boss',
  );
  const hero = state.entities[heroId];
  const boss = state.entities[bossId];
  if (!hero || !boss || !state.combat) throw new Error('Missing actors');
  hero.pos = opts.heroPos ?? { x: 0, y: 0, z: 0 };
  boss.pos = { x: 0, y: 0, z: 1.5 };
  boss.faction = 'hostile';
  hero.faction = 'party';
  if (opts.seed) state.rng = createRng(opts.seed);
  resetTurn(state, heroId);
  return { state, hero, boss, bundle, map, out };
}

function withForcedAction(
  bundle: ContentBundle,
  actionId: string,
  patch: Partial<ContentBundle['actions'][string]>,
): ContentBundle {
  const base = bundle.actions[actionId];
  if (!base) throw new Error(`Missing action ${actionId}`);
  return { ...bundle, actions: { ...bundle.actions, [actionId]: { ...base, ...patch } } };
}

function countDiceIn(node: unknown, dieSides: number): number {
  let total = 0;
  if (Array.isArray(node)) {
    for (const item of node) total += countDiceIn(item, dieSides);
  } else if (node && typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (typeof rec.dice === 'string') {
      const m = /^(\d+)d(\d+)$/.exec(rec.dice);
      if (m && Number(m[2]) === dieSides) total += Number(m[1]);
    }
    for (const val of Object.values(rec)) total += countDiceIn(val, dieSides);
  }
  return total;
}

describe('Level 11–12 fighter extra attacks', () => {
  it('grants twoExtraAttacks at L11 (3 attacks per Attack action, 6 with Action Surge)', () => {
    const l10 = createArchetypeDraft('classFighter', content, { level: 10 });
    const l11 = createArchetypeDraft('classFighter', content, { level: 11 });
    const l12 = createArchetypeDraft('classFighter', content, { level: 12 });

    const s10 = makeHeroVsBoss(l10, 'titanIronGolem');
    expect(s10.hero.features).not.toContain('twoExtraAttacks');
    expect(attacksPerAction(s10.state, s10.hero.id, s10.bundle)).toBe(2);

    const s12 = makeHeroVsBoss(l12, 'titanIronGolem');
    expect(s12.hero.features).toContain('twoExtraAttacks');
    expect(attacksPerAction(s12.state, s12.hero.id, s12.bundle)).toBe(3);

    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        mode: 'pve',
        preset: 'sakura',
        seed: 'fighter-l11-attacks',
        alpha: [{ slotId: 'ftr', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: l11 } }],
        beta: [
          {
            slotId: 'golem',
            team: 'beta',
            controller: 'ai',
            source: { kind: 'template', templateId: 'titanIronGolem' },
          },
        ],
      },
      { autoAi: false },
    );
    try {
      const st = session.getState();
      const ftr = st.entities.ftr;
      const golem = st.entities.golem;
      if (!ftr || !golem || !st.combat) throw new Error('Missing actors');
      expect(ftr.features).toContain('twoExtraAttacks');
      expect(attacksPerAction(st, 'ftr', session.content)).toBe(3);
      ftr.pos = { x: 0, y: 0, z: 0 };
      golem.pos = { x: 0, y: 0, z: 1.5 };
      golem.hp.current = 500;
      golem.hp.max = 500;
      resetTurn(st, 'ftr');

      const drainReactions = () => {
        while (session.getState().pendingReaction) {
          const prompt = session.getState().pendingReaction;
          if (!prompt) break;
          expect(session.send({ t: 'reaction', promptId: prompt.id, accept: false }).ok).toBe(true);
        }
      };

      for (let i = 0; i < 3; i++) {
        drainReactions();
        const res = session.send({
          t: 'useAction',
          actor: 'ftr',
          action: 'meleeAttack',
          targets: { entities: ['golem'] },
        });
        expect(res.ok, `attack ${i + 1}: ${JSON.stringify(res)}`).toBe(true);
        const cur = session.getState().combat?.turn;
        expect(cur?.actionUsed).toBe(1);
        expect(cur?.attacksLeft).toBe(2 - i);
      }

      drainReactions();
      const fourth = session.send({
        t: 'useAction',
        actor: 'ftr',
        action: 'meleeAttack',
        targets: { entities: ['golem'] },
      });
      expect(fourth.ok).toBe(false);

      const surge = session.send({ t: 'useAction', actor: 'ftr', action: 'actionSurge', targets: {} });
      expect(surge.ok).toBe(true);
      expect(session.getState().combat?.turn.surgeActionsLeft).toBe(1);

      for (let i = 0; i < 3; i++) {
        drainReactions();
        const res = session.send({
          t: 'useAction',
          actor: 'ftr',
          action: 'meleeAttack',
          targets: { entities: ['golem'] },
        });
        expect(res.ok, `surge attack ${i + 1}: ${JSON.stringify(res)}`).toBe(true);
        expect(session.getState().combat?.turn.attacksLeft).toBe(2 - i);
      }

      drainReactions();
      const seventh = session.send({
        t: 'useAction',
        actor: 'ftr',
        action: 'meleeAttack',
        targets: { entities: ['golem'] },
      });
      expect(seventh.ok).toBe(false);
    } finally {
      session.dispose?.();
    }
  });
});

describe('Level 11–12 warlock Mystic Arcanum 1/LR & pact slots', () => {
  it('separates Mystic Arcanum (1/LR, circle 6 only) from 3 fifth-circle pact slots (1/SR)', () => {
    const l10 = createArchetypeDraft('classWarlock', content, { level: 10 });
    const l11 = createArchetypeDraft('classWarlock', content, { level: 11 });
    const l12 = createArchetypeDraft('classWarlock', content, { level: 12 });

    const s10 = makeHeroVsBoss(l10, 'titanIronGolem');
    expect(s10.hero.resources.spellSlot?.byLevelMax).toEqual([0, 0, 0, 0, 2]);
    expect(s10.hero.resources.mysticArcanum6).toBeUndefined();

    const s12 = makeHeroVsBoss(l12, 'titanIronGolem');
    expect(s12.hero.resources.spellSlot?.byLevelMax).toEqual([0, 0, 0, 0, 3]);
    expect(s12.hero.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });

    const { state, hero, boss, bundle, map, out } = makeHeroVsBoss(l11, 'titanIronGolem', { seed: roll20Low });
    const arcanumId = hero.mysticArcanum?.[6];
    expect(arcanumId).toBeDefined();
    if (!arcanumId) throw new Error('Missing mystic arcanum');
    expect(content.actions[arcanumId]?.spell?.level).toBe(6);
    expect(hero.features).toContain('mysticArcanum6');
    expect(hero.actions).toContain(arcanumId);
    expect(hero.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
    expect(hero.resources.spellSlot?.byLevelMax).toEqual([0, 0, 0, 0, 3]);

    // Wrong slotLevel rejected for Mystic Arcanum.
    expect(
      validateAction(state, hero.id, arcanumId, { point: boss.pos, entities: [boss.id] }, { slotLevel: 5 }, bundle).ok,
    ).toBe(false);
    expect(
      validateAction(state, hero.id, arcanumId, { point: boss.pos, entities: [boss.id] }, { slotLevel: 7 }, bundle).ok,
    ).toBe(false);

    // Casting Mystic Arcanum consumes mysticArcanum6 and leaves all 3 pact slots intact.
    const arcDef = bundle.actions[arcanumId];
    const arcTargets = arcDef?.targeting.type === 'area' ? { point: boss.pos } : { entities: [boss.id] };
    expect(validateAction(state, hero.id, arcanumId, arcTargets, {}, bundle).ok).toBe(true);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: arcanumId, targets: arcTargets },
      bundle,
      undefined,
      out,
    );
    expect(hero.resources.mysticArcanum6?.current).toBe(0);
    expect(hero.resources.spellSlot?.current).toBe(3);
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);

    // Second cast rejected until Long Rest.
    resetTurn(state, hero.id);
    expect(validateAction(state, hero.id, arcanumId, arcTargets, {}, bundle).ok).toBe(false);

    // Spending a pact slot (5th circle) leaves 2/3 remaining.
    const pactSpell = hero.actions.find((id) => {
      const sp = bundle.actions[id]?.spell;
      return sp && sp.level >= 1 && sp.level <= 5 && id !== arcanumId;
    });
    expect(pactSpell).toBeDefined();
    if (!pactSpell) throw new Error('Missing pact spell');
    const pDef = bundle.actions[pactSpell];
    const pTargets =
      pDef?.targeting.type === 'self'
        ? {}
        : pDef?.targeting.type === 'area'
          ? { point: boss.pos }
          : { entities: [boss.id] };
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: pactSpell, slotLevel: 5, targets: pTargets },
      bundle,
      undefined,
      out,
    );
    expect(hero.resources.spellSlot?.current).toBe(2);
    expect(hero.resources.spellSlot?.byLevel?.[4]).toBe(2);

    // Short rest restores pact slots to 3/3, NOT mysticArcanum6.
    rest({ s: state, content: bundle, map, out }, 'short');
    expect(hero.resources.spellSlot?.current).toBe(3);
    expect(hero.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
    expect(hero.resources.mysticArcanum6?.current).toBe(0);

    // Long rest restores mysticArcanum6 back to 1/1.
    rest({ s: state, content: bundle, map, out }, 'long');
    expect(hero.resources.mysticArcanum6?.current).toBe(1);
    expect(hero.resources.spellSlot?.current).toBe(3);
  });

  it('levels a Warlock from L10 to L11 with Mystic Arcanum choice and grows pact slots from 2 to 3', () => {
    const l10 = createArchetypeDraft('classWarlock', content, { level: 10 });
    const { state, hero, bundle, map } = makeHeroVsBoss(l10, 'titanIronGolem');
    state.mode = 'exploration';
    delete state.combat;
    state.xp = XP_FOR_LEVEL[11] ?? 85_000;
    const choices = levelChoices(state, bundle, hero.id);
    expect(choices?.mysticArcanum?.circle).toBe(6);
    const options = mysticArcanumOptions(bundle, 6);
    expect(options.length).toBeGreaterThan(0);
    expect(choices?.mysticArcanum?.spells.map((s) => s.id)).toEqual(options);

    const rejected = applyCommand(
      state,
      { t: 'levelUp', actor: hero.id, choice: { mysticArcanum: { 6: 'fireball' } } },
      bundle,
      map,
    );
    expect(rejected.ok).toBe(false);

    const chosen = options[0] ?? 'circleOfDeath';
    const ok = applyCommand(
      state,
      { t: 'levelUp', actor: hero.id, choice: { mysticArcanum: { 6: chosen } } },
      bundle,
      map,
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const leveled = ok.state.entities[hero.id];
    expect(leveled?.mysticArcanum?.[6]).toBe(chosen);
    expect(leveled?.features).toContain('mysticArcanum6');
    expect(leveled?.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
    expect(leveled?.resources.spellSlot?.byLevelMax).toEqual([0, 0, 0, 0, 3]);
    expect(leveled?.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
  });
});

describe('Level 11 paladin Radiant Strikes', () => {
  it('adds 1d8 radiant damage on melee and unarmed hits (2d8 on crit), not at L10 or on ranged hits', () => {
    const l10Draft = createArchetypeDraft('classPaladin', content, { level: 10 });
    const l10 = makeHeroVsBoss(l10Draft, 'titanIronGolem', { seed: roll20High });
    expect(l10.hero.features).not.toContain('radiantStrikes');
    resolveAction(
      l10.state,
      { t: 'useAction', actor: l10.hero.id, action: 'meleeAttack', targets: { entities: [l10.boss.id] } },
      l10.bundle,
      undefined,
      l10.out,
    );
    expect(l10.out.filter((e) => e.t === 'damage' && e.type === 'radiant')).toHaveLength(0);

    // L11 melee hit adds 1d8 radiant.
    const l11Draft = createArchetypeDraft('classPaladin', content, { level: 11 });
    l11Draft.equipment = { ...l11Draft.equipment, ranged: 'longbow' };
    const melee = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20High });
    expect(melee.hero.features).toContain('radiantStrikes');
    resolveAction(
      melee.state,
      { t: 'useAction', actor: melee.hero.id, action: 'meleeAttack', targets: { entities: [melee.boss.id] } },
      melee.bundle,
      undefined,
      melee.out,
    );
    const meleeRadiant = melee.out.filter((e) => e.t === 'damage' && e.type === 'radiant');
    expect(meleeRadiant).toHaveLength(1);
    expect(meleeRadiant[0]?.t === 'damage' && meleeRadiant[0].amount).toBeGreaterThanOrEqual(1);
    expect(meleeRadiant[0]?.t === 'damage' && meleeRadiant[0].amount).toBeLessThanOrEqual(8);

    // L11 unarmed hit adds 1d8 radiant.
    const unarmed = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20High });
    resolveAction(
      unarmed.state,
      { t: 'useAction', actor: unarmed.hero.id, action: 'unarmedStrike', targets: { entities: [unarmed.boss.id] } },
      unarmed.bundle,
      undefined,
      unarmed.out,
    );
    const unarmedRadiant = unarmed.out.filter((e) => e.t === 'damage' && e.type === 'radiant');
    expect(unarmedRadiant).toHaveLength(1);
    expect(unarmedRadiant[0]?.t === 'damage' && unarmedRadiant[0].amount).toBeGreaterThanOrEqual(1);
    expect(unarmedRadiant[0]?.t === 'damage' && unarmedRadiant[0].amount).toBeLessThanOrEqual(8);

    // L11 critical melee hit doubles radiant dice (2d8).
    const crit = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20Crit });
    resolveAction(
      crit.state,
      { t: 'useAction', actor: crit.hero.id, action: 'meleeAttack', targets: { entities: [crit.boss.id] } },
      crit.bundle,
      undefined,
      crit.out,
    );
    const critRadiant = crit.out.find((e) => e.t === 'damage' && e.type === 'radiant');
    expect(critRadiant?.t === 'damage' && critRadiant.crit).toBe(true);
    expect(critRadiant?.t === 'damage' && critRadiant.parts.some((p) => p.dice === '2d8')).toBe(true);
    expect(critRadiant?.t === 'damage' && critRadiant.amount).toBeGreaterThanOrEqual(2);
    expect(critRadiant?.t === 'damage' && critRadiant.amount).toBeLessThanOrEqual(16);

    // L11 ranged attack does NOT add radiant damage (use shortbow so Heavy DEX 13 rule doesn't impose disadvantage).
    const l11RangedDraft = createArchetypeDraft('classPaladin', content, { level: 11 });
    l11RangedDraft.equipment = { ...l11RangedDraft.equipment, ranged: 'shortbow' };
    const ranged = makeHeroVsBoss(l11RangedDraft, 'titanIronGolem', {
      seed: roll20Crit,
      heroPos: { x: 0, y: 0, z: 8 },
    });
    ranged.boss.pos = { x: 0, y: 0, z: 1.5 };
    expect(
      validateAction(ranged.state, ranged.hero.id, 'rangedAttack', { entities: [ranged.boss.id] }, {}, ranged.bundle),
    ).toMatchObject({ ok: true });
    resolveAction(
      ranged.state,
      { t: 'useAction', actor: ranged.hero.id, action: 'rangedAttack', targets: { entities: [ranged.boss.id] } },
      ranged.bundle,
      undefined,
      ranged.out,
    );
    expect(
      ranged.out.filter((e) => e.t === 'damage' && e.type === 'piercing').length,
      JSON.stringify(ranged.out),
    ).toBeGreaterThan(0);
    expect(ranged.out.filter((e) => e.t === 'damage' && e.type === 'radiant')).toHaveLength(0);
  });
});

describe('Level 11–12 barbarian Relentless Rage', () => {
  it('saves at 2x level HP while raging, escalates DC +5 per save, and resets on short rest', () => {
    const l10Draft = createArchetypeDraft('classBarbarian', content, { level: 10 });
    const l10 = makeHeroVsBoss(l10Draft, 'titanIronGolem', { seed: roll20High });
    expect(l10.hero.features).not.toContain('relentlessRage');
    applyStatus(l10.state, l10.hero.id, 'rage', { duration: { rounds: 10 } }, l10.bundle, l10.out);
    l10.hero.hp.current = 5;
    applyDamage(l10.state, l10.hero.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, l10.bundle, l10.out);
    expect(l10.hero.life.state).toBe('downed');
    expect(l10.hero.hp.current).toBe(0);

    // L11 raging barbarian survives DC 10 at 22 HP, then DC 15 at 22 HP, then fails DC 20.
    const l11Draft = createArchetypeDraft('classBarbarian', content, { level: 11 });
    const { state, hero, bundle, map, out } = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20High });
    expect(hero.features).toContain('relentlessRage');
    hero.abilities.con = 10;
    applyStatus(state, hero.id, 'rage', { duration: { rounds: 10 } }, bundle, out);

    // Drop #1: DC 10 (roll 19 + 4 prof = 23 -> success) -> 22 HP.
    hero.hp.current = 5;
    applyDamage(state, hero.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, bundle, out);
    expect(hero.life.state).toBe('alive');
    expect(hero.hp.current).toBe(22);
    const firstSave = out.find((e) => e.t === 'roll');
    expect(firstSave?.t === 'roll' && firstSave.roll.target).toEqual({ kind: 'DC', value: 10 });

    // Drop #2: DC 15 (roll 19 + 4 prof = 23 -> success) -> 22 HP.
    state.rng = createRng(roll20High);
    out.length = 0;
    hero.hp.current = 5;
    applyDamage(state, hero.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, bundle, out);
    expect(hero.life.state).toBe('alive');
    expect(hero.hp.current).toBe(22);
    const secondSave = out.find((e) => e.t === 'roll');
    expect(secondSave?.t === 'roll' && secondSave.roll.target).toEqual({ kind: 'DC', value: 15 });

    // Drop #3: DC 20 (low roll 2 + 4 prof = 6 -> failure) -> downed.
    state.rng = createRng(roll20Low);
    out.length = 0;
    hero.hp.current = 5;
    applyDamage(state, hero.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, bundle, out);
    expect(hero.life.state).toBe('downed');
    expect(hero.hp.current).toBe(0);
    const thirdSave = out.find((e) => e.t === 'roll');
    expect(thirdSave?.t === 'roll' && thirdSave.roll.target).toEqual({ kind: 'DC', value: 20 });

    // Short rest via public applyCommand resets escalating DC back to 10 (and revives after healing).
    hero.life.state = 'alive';
    hero.hp.current = 10;
    state.mode = 'exploration';
    delete state.combat;
    const rested = applyCommand(state, { t: 'rest', kind: 'short' }, bundle, map);
    expect(rested.ok).toBe(true);
    if (!rested.ok) return;
    const afterRest = rested.state.entities[hero.id];
    if (!afterRest) throw new Error('Missing hero after rest');
    rested.state.rng = createRng(roll20High);
    const restOut: GameEvent[] = [];
    applyStatus(rested.state, afterRest.id, 'rage', { duration: { rounds: 10 } }, bundle, restOut);
    afterRest.hp.current = 5;
    applyDamage(rested.state, afterRest.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, bundle, restOut);
    expect(afterRest.life.state).toBe('alive');
    expect(afterRest.hp.current).toBe(22);
    expect(restOut.find((e) => e.t === 'roll')).toMatchObject({
      t: 'roll',
      roll: { target: { kind: 'DC', value: 10 } },
    });

    // L12 restores 24 HP.
    const l12Draft = createArchetypeDraft('classBarbarian', content, { level: 12 });
    const l12 = makeHeroVsBoss(l12Draft, 'titanIronGolem', { seed: roll20High });
    applyStatus(l12.state, l12.hero.id, 'rage', { duration: { rounds: 10 } }, l12.bundle, l12.out);
    l12.hero.hp.current = 5;
    applyDamage(l12.state, l12.hero.id, { amount: 10, type: 'slashing', crit: false, parts: [] }, l12.bundle, l12.out);
    expect(l12.hero.life.state).toBe('alive');
    expect(l12.hero.hp.current).toBe(24);
  });

  it('skips Relentless Rage when not raging or on massive damage, and stops disintegrate on success', () => {
    const l11Draft = createArchetypeDraft('classBarbarian', content, { level: 11 });

    // Not raging -> goes straight to downed without rolling a CON save.
    const calm = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20High });
    calm.hero.hp.current = 5;
    applyDamage(
      calm.state,
      calm.hero.id,
      { amount: 10, type: 'slashing', crit: false, parts: [] },
      calm.bundle,
      calm.out,
    );
    expect(calm.hero.life.state).toBe('downed');
    expect(calm.out.filter((e) => e.t === 'roll')).toHaveLength(0);

    // Massive damage (overflow >= max HP, psychic bypasses Rage resistance) -> instant death.
    const massive = makeHeroVsBoss(l11Draft, 'titanIronGolem', { seed: roll20High });
    applyStatus(massive.state, massive.hero.id, 'rage', { duration: { rounds: 10 } }, massive.bundle, massive.out);
    massive.hero.hp.current = 5;
    applyDamage(
      massive.state,
      massive.hero.id,
      { amount: massive.hero.hp.max + 10, type: 'psychic', crit: false, parts: [] },
      massive.bundle,
      massive.out,
    );
    expect(massive.hero.life.state).toBe('dead');

    // Disintegrate vs raging barbarian: success saves at 22 HP (not disintegrated).
    const dis = makeBattleState(
      [{ slotId: 'barb', draft: l11Draft }],
      [{ slotId: 'golem', templateId: 'titanIronGolem' }],
      roll20High,
    );
    const barb = dis.state.entities.barb;
    const golem = dis.state.entities.golem;
    if (!barb || !golem) throw new Error('Missing actors');
    barb.pos = { x: 0, y: 0, z: 0 };
    golem.pos = { x: 0, y: 0, z: 4 };
    barb.faction = 'party';
    barb.abilities.dex = 1;
    barb.abilities.con = 18;
    barb.hp.current = 10;
    applyStatus(dis.state, 'barb', 'rage', { duration: { rounds: 10 } }, dis.bundle, dis.out);
    golem.actions = ['disintegrate'];
    golem.resources.spellSlot = { current: 2, max: 2, byLevel: [0, 0, 0, 0, 0, 2], byLevelMax: [0, 0, 0, 0, 0, 2] };
    const disBundle = withForcedAction(dis.bundle, 'disintegrate', {
      resolution: { kind: 'save', ability: 'dex', dc: 99 },
      outcomes: { onSaveFail: [{ e: 'damage', type: 'force', amount: 30 }], onSaveSuccess: [] },
    });
    resetTurn(dis.state, 'golem');
    // Force a high CON save roll after DEX auto-fail by keeping seed high (roll=19).
    dis.state.rng = createRng(roll20High);
    resolveAction(
      dis.state,
      { t: 'useAction', actor: 'golem', action: 'disintegrate', slotLevel: 6, targets: { entities: ['barb'] } },
      disBundle,
      undefined,
      dis.out,
    );
    expect(barb.life.state).toBe('alive');
    expect(barb.hp.current).toBe(22);
    expect(barb.statuses.some((s) => s.statusId === 'disintegrated')).toBe(false);

    // Same raging barbarian failing the CON save against disintegrate turns to dust.
    barb.abilities.con = 1;
    barb.hp.current = 10;
    resetTurn(dis.state, 'golem');
    dis.state.rng = createRng(roll20Low);
    resolveAction(
      dis.state,
      { t: 'useAction', actor: 'golem', action: 'disintegrate', slotLevel: 6, targets: { entities: ['barb'] } },
      disBundle,
      undefined,
      dis.out,
    );
    expect(barb.life.state).toBe('dead');
    expect(barb.statuses.some((s) => s.statusId === 'disintegrated')).toBe(true);
  });
});

describe('Level 11 cantrip scaling', () => {
  it('scales fireBolt from 2d10 to 3d10, eldritchBlast from 2 to 3 beams, and shillelaghDie from 1d10 to 1d12', () => {
    const wiz10 = makeHeroVsBoss(
      createDefaultDraft('wizard', content, { level: 10, subclassId: 'evoker' }),
      'arcaneArchon',
      {
        seed: roll20High,
      },
    );
    const wiz11 = makeHeroVsBoss(
      createDefaultDraft('wizard', content, { level: 11, subclassId: 'evoker' }),
      'arcaneArchon',
      {
        seed: roll20High,
      },
    );
    const fb = content.actions.fireBolt;
    const eb = content.actions.eldritchBlast;
    if (!fb || !eb) throw new Error('Missing cantrips');

    expect(countDiceIn(effectiveAction(fb, {}, wiz10.hero).outcomes.onHit, 10)).toBe(2);
    expect(countDiceIn(effectiveAction(fb, {}, wiz11.hero).outcomes.onHit, 10)).toBe(3);

    wiz10.hero.actions.push('fireBolt');
    resolveAction(
      wiz10.state,
      { t: 'useAction', actor: wiz10.hero.id, action: 'fireBolt', targets: { entities: [wiz10.boss.id] } },
      wiz10.bundle,
      undefined,
      wiz10.out,
    );
    const fb10Dmg = wiz10.out.find((e) => e.t === 'damage');
    expect(fb10Dmg?.t === 'damage' ? countDiceInParts(fb10Dmg.parts, 10) : 0).toBe(2);

    wiz11.hero.actions.push('fireBolt');
    resolveAction(
      wiz11.state,
      { t: 'useAction', actor: wiz11.hero.id, action: 'fireBolt', targets: { entities: [wiz11.boss.id] } },
      wiz11.bundle,
      undefined,
      wiz11.out,
    );
    const fb11Dmg = wiz11.out.find((e) => e.t === 'damage');
    expect(fb11Dmg?.t === 'damage' ? countDiceInParts(fb11Dmg.parts, 10) : 0).toBe(3);

    // Eldritch Blast: 2 beams at L10, 3 beams at L11.
    const lock10 = makeHeroVsBoss(createArchetypeDraft('classWarlock', content, { level: 10 }), 'arcaneArchon', {
      seed: roll20High,
    });
    const lock11 = makeHeroVsBoss(createArchetypeDraft('classWarlock', content, { level: 11 }), 'arcaneArchon', {
      seed: roll20High,
    });
    expect(targetCount(lock10.state, effectiveAction(eb, {}, lock10.hero), lock10.hero.id, lock10.bundle)).toBe(2);
    expect(targetCount(lock11.state, effectiveAction(eb, {}, lock11.hero), lock11.hero.id, lock11.bundle)).toBe(3);

    const hit3BeamsSeed = seedWhere([20, 20, 20], (rolls) => rolls.every((n) => n >= 14));
    lock11.hero.actions.push('eldritchBlast');
    lock11.boss.reactionPolicy.counterspell = 'off';
    lock11.boss.pos = { x: 0, y: 0, z: 6 };
    lock11.state.rng = createRng(hit3BeamsSeed);
    resolveAction(
      lock11.state,
      {
        t: 'useAction',
        actor: lock11.hero.id,
        action: 'eldritchBlast',
        targets: { entities: [lock11.boss.id, lock11.boss.id, lock11.boss.id] },
      },
      lock11.bundle,
      undefined,
      lock11.out,
    );
    expect(lock11.out.filter((e) => e.t === 'roll' && e.roll.kind === 'attack')).toHaveLength(3);
    expect(
      lock11.out.filter((e) => e.t === 'damage' && e.type === 'force'),
      JSON.stringify(lock11.out),
    ).toHaveLength(3);

    // Shillelagh die scales 1d10 -> 1d12 at L11.
    expect(shillelaghDie(wiz10.hero)).toBe('1d10');
    expect(shillelaghDie(wiz11.hero)).toBe('1d12');
  });
});

describe('CR 11–12 bosses: kits, legendary actions, LA/LR skip, and balance', () => {
  it('exposes all 4 CR 11–12 bosses in content and battleCatalog with expected LA/LR and fireAbsorption', () => {
    const expected = [
      { id: 'hornedAbyssalFiend', cr: 11, xp: 7200, la: 1, lr: 1 },
      { id: 'arcaneArchon', cr: 11, xp: 7200, la: 1, lr: 1 },
      { id: 'archmageOfEclipse', cr: 12, xp: 8400, la: 2, lr: 2 },
      { id: 'titanIronGolem', cr: 12, xp: 8400, la: 1, lr: 1 },
    ] as const;

    for (const spec of expected) {
      const tmpl = content.creatures[spec.id];
      expect(tmpl, spec.id).toBeDefined();
      expect(tmpl?.cr).toBe(spec.cr);
      expect(tmpl?.xp).toBe(spec.xp);
      expect(tmpl?.resources?.legendaryActions).toEqual({ current: spec.la, max: spec.la });
      expect(tmpl?.resources?.legendaryResistance).toEqual({ current: spec.lr, max: spec.lr });
      expect(BATTLE_ENEMIES.find((e) => e.templateId === spec.id)?.cr).toBe(spec.cr);
    }

    for (const presetId of ['fallenChoir', 'infernalFoundry', 'eclipseSanctum'] as const) {
      expect(ENCOUNTER_PRESETS.find((p) => p.id === presetId)).toBeDefined();
    }

    // Titan Iron Golem Fire Absorption heals instead of taking fire damage.
    const { state, boss, bundle, out } = makeHeroVsBoss(
      createArchetypeDraft('classFighter', content, { level: 11 }),
      'titanIronGolem',
    );
    boss.hp.current = 180;
    applyDamage(state, boss.id, { amount: 20, type: 'fire', crit: false, parts: [] }, bundle, out);
    expect(boss.hp.current).toBe(200);
    expect(out.find((e) => e.t === 'damage' && e.type === 'fire')).toMatchObject({ amount: 0, resisted: 'immune' });
    expect(out.find((e) => e.t === 'healed' && e.target === boss.id)).toMatchObject({ amount: 20 });
  });

  it('chooses the right legendary action for each CR 11–12 boss and replenishes on own turnStart', () => {
    const cases = [
      { id: 'hornedAbyssalFiend', heroPos: { x: 0, y: 0, z: 0 }, action: 'abyssalFork' },
      { id: 'hornedAbyssalFiend', heroPos: { x: 0, y: 0, z: 8 }, action: 'hurlFlame' },
      { id: 'arcaneArchon', heroPos: { x: 0, y: 0, z: 0 }, action: 'radiantLance' },
      { id: 'titanIronGolem', heroPos: { x: 0, y: 0, z: 0 }, action: 'titanSlam' },
      { id: 'archmageOfEclipse', heroPos: { x: 0, y: 0, z: 0 }, action: 'mistyStep' },
      { id: 'archmageOfEclipse', heroPos: { x: 0, y: 0, z: 8 }, action: 'arcaneBolt' },
    ] as const;

    for (const c of cases) {
      const { state, hero, boss, bundle, out } = makeHeroVsBoss(
        createArchetypeDraft('classFighter', content, { level: 11 }),
        c.id,
        { heroPos: c.heroPos },
      );
      boss.pos = { x: 0, y: 0, z: 1.5 };
      turnEndRules(state, hero.id, bundle, undefined, out);
      const la = out.filter((e) => e.t === 'legendaryAction');
      expect(la, `${c.id} -> ${c.action}`).toHaveLength(1);
      expect(la[0]?.t === 'legendaryAction' && la[0].actionId).toBe(c.action);
    }

    // Archmage spends at most 1 LA per other turn end, caps at 2, replenishes on own turnStart, skips own turnEnd.
    const arch = makeHeroVsBoss(createArchetypeDraft('classFighter', content, { level: 12 }), 'archmageOfEclipse', {
      heroPos: { x: 0, y: 0, z: 8 },
    });
    for (let i = 0; i < 3; i++) {
      arch.hero.hp.current = 120;
      turnEndRules(arch.state, arch.hero.id, arch.bundle, undefined, arch.out);
      expect(arch.out.filter((e) => e.t === 'legendaryAction')).toHaveLength(Math.min(i + 1, 2));
    }
    expect(arch.boss.resources.legendaryActions?.current).toBe(0);
    turnStartRules(arch.state, arch.boss.id, arch.bundle, undefined, arch.out);
    expect(arch.boss.resources.legendaryActions?.current).toBe(2);
    turnEndRules(arch.state, arch.boss.id, arch.bundle, undefined, arch.out);
    expect(arch.boss.resources.legendaryActions?.current).toBe(2);
  });

  it('skips legendary actions when boss or turn is ineligible (0 charges, stunned, banished, sphere, player-controlled, dead/banished turn, unseen/charmed target)', () => {
    const ftr = createArchetypeDraft('classFighter', content, { level: 11 });

    // Boss ineligible states.
    const skipCases: Array<{
      name: string;
      setup: (ctx: ReturnType<typeof makeHeroVsBoss>) => void;
      endActor?: 'hero' | 'boss';
    }> = [
      {
        name: 'zero charges',
        setup: ({ boss }) => {
          if (boss.resources.legendaryActions) boss.resources.legendaryActions.current = 0;
        },
      },
      {
        name: 'boss stunned',
        setup: ({ state, boss, bundle, out }) => {
          applyStatus(state, boss.id, 'stunned', { duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'boss banished',
        setup: ({ state, boss, bundle, out }) => {
          applyStatus(state, boss.id, 'banished', { sourceId: boss.id, duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'boss enclosed in resilientSphere',
        setup: ({ state, boss, bundle, out }) => {
          applyStatus(state, boss.id, 'resilientSphere', { sourceId: boss.id, duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'boss controlled by player',
        setup: ({ boss }) => {
          boss.controller = 'p1';
        },
      },
      {
        name: 'ending actor is dead',
        setup: ({ hero }) => {
          hero.life.state = 'dead';
        },
      },
      {
        name: 'ending actor fled',
        setup: ({ hero }) => {
          hero.fled = true;
        },
      },
      {
        name: 'ending actor banished',
        setup: ({ state, hero, boss, bundle, out }) => {
          applyStatus(state, hero.id, 'banished', { sourceId: boss.id, duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'only target is invisible',
        setup: ({ state, hero, bundle, out }) => {
          applyStatus(state, hero.id, 'invisible', { duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'boss is charmed by the only target',
        setup: ({ state, hero, boss, bundle, out }) => {
          applyStatus(state, boss.id, 'charmed', { sourceId: hero.id, duration: { rounds: 2 } }, bundle, out);
        },
      },
      {
        name: 'boss ending its own turn',
        setup: () => {},
        endActor: 'boss',
      },
    ];

    for (const sc of skipCases) {
      const ctx = makeHeroVsBoss(ftr, 'arcaneArchon');
      sc.setup(ctx);
      ctx.out.length = 0;
      turnEndRules(ctx.state, sc.endActor === 'boss' ? ctx.boss.id : ctx.hero.id, ctx.bundle, undefined, ctx.out);
      expect(
        ctx.out.filter((e) => e.t === 'legendaryAction'),
        sc.name,
      ).toHaveLength(0);
    }
  });

  it('skips legendary resistance on cantrips, policy off, and downed boss, and spends 1 LR with 1 roll event on high-value saves', () => {
    const wiz = createDefaultDraft('wizard', content, { level: 12, subclassId: 'evoker' });
    wiz.spells = ['holdMonster', 'disintegrate'];
    wiz.preparedSpells = [...wiz.spells];

    // Cantrip failed save on healthy boss -> LR NOT spent.
    const cantrip = makeHeroVsBoss(wiz, 'archmageOfEclipse', { seed: roll20Low, heroPos: { x: 0, y: 0, z: 4 } });
    cantrip.hero.actions.push('sacredFlame');
    const cantripBundle = withForcedAction(cantrip.bundle, 'sacredFlame', {
      resolution: { kind: 'save', ability: 'dex', dc: 99 },
    });
    resolveAction(
      cantrip.state,
      { t: 'useAction', actor: cantrip.hero.id, action: 'sacredFlame', targets: { entities: [cantrip.boss.id] } },
      cantripBundle,
      undefined,
      cantrip.out,
    );
    expect(cantrip.boss.resources.legendaryResistance?.current).toBe(2);

    // Policy 'off' -> LR NOT spent on holdMonster, condition lands.
    const policyOff = makeHeroVsBoss(wiz, 'archmageOfEclipse', { seed: roll20Low, heroPos: { x: 0, y: 0, z: 4 } });
    policyOff.boss.reactionPolicy.legendaryResistance = 'off';
    policyOff.boss.reactionPolicy.counterspell = 'off';
    const holdBundle = withForcedAction(policyOff.bundle, 'holdMonster', {
      resolution: { kind: 'save', ability: 'wis', dc: 99 },
    });
    resolveAction(
      policyOff.state,
      {
        t: 'useAction',
        actor: policyOff.hero.id,
        action: 'holdMonster',
        slotLevel: 5,
        targets: { entities: [policyOff.boss.id] },
      },
      holdBundle,
      undefined,
      policyOff.out,
    );
    expect(policyOff.boss.resources.legendaryResistance?.current).toBe(2);
    expect(
      policyOff.boss.statuses.some((s) => s.statusId === 'holdPerson'),
      JSON.stringify({ statuses: policyOff.boss.statuses, events: policyOff.out }),
    ).toBe(true);

    // Low-level concentration check failed on healthy boss -> LR NOT spent.
    const conc = makeHeroVsBoss(wiz, 'archmageOfEclipse', { seed: roll20Low });
    conc.boss.concentration = { actionId: 'hex', expiresAtRound: 10, statusIds: [], slotLevel: 1 };
    applyDamage(conc.state, conc.boss.id, { amount: 10, type: 'force', crit: false, parts: [] }, conc.bundle, conc.out);
    expect(conc.boss.resources.legendaryResistance?.current).toBe(2);
    expect(conc.boss.concentration).toBeUndefined();

    // Downed boss -> LR NOT spent.
    const downed = makeHeroVsBoss(wiz, 'archmageOfEclipse', { seed: roll20Low, heroPos: { x: 0, y: 0, z: 4 } });
    downed.boss.reactionPolicy.counterspell = 'off';
    downed.boss.life.state = 'downed';
    resolveAction(
      downed.state,
      {
        t: 'useAction',
        actor: downed.hero.id,
        action: 'holdMonster',
        slotLevel: 5,
        targets: { entities: [downed.boss.id] },
      },
      withForcedAction(downed.bundle, 'holdMonster', { resolution: { kind: 'save', ability: 'wis', dc: 99 } }),
      undefined,
      downed.out,
    );
    expect(downed.boss.resources.legendaryResistance?.current).toBe(2);

    // High-value save (holdMonster): spends LR (emits only 1 failed roll + resource -1) until exhausted, then fails.
    const live = makeHeroVsBoss(wiz, 'archmageOfEclipse', { seed: roll20Low, heroPos: { x: 0, y: 0, z: 4 } });
    live.boss.reactionPolicy.counterspell = 'off';
    const forcedHold = withForcedAction(live.bundle, 'holdMonster', {
      resolution: { kind: 'save', ability: 'wis', dc: 99 },
    });
    for (let i = 0; i < 3; i++) {
      resetTurn(live.state, live.hero.id);
      if (live.hero.resources.spellSlot?.byLevel) {
        live.hero.resources.spellSlot.byLevel[4] = 2;
        live.hero.resources.spellSlot.current = 2;
      }
      live.state.rng = createRng(roll20Low);
      live.out.length = 0;
      resolveAction(
        live.state,
        {
          t: 'useAction',
          actor: live.hero.id,
          action: 'holdMonster',
          slotLevel: 5,
          targets: { entities: [live.boss.id] },
        },
        forcedHold,
        undefined,
        live.out,
      );
      expect(live.boss.resources.legendaryResistance?.current).toBe(Math.max(0, 1 - i));
      const rolls = live.out.filter((e) => e.t === 'roll');
      expect(rolls).toHaveLength(1);
      expect(rolls[0]?.t === 'roll' && rolls[0].roll.outcome).toBe('failure');
      if (i < 2) {
        expect(
          live.out.filter((e) => e.t === 'resource' && e.res === 'legendaryResistance' && e.delta === -1),
        ).toHaveLength(1);
        expect(live.boss.statuses.some((s) => s.statusId === 'holdPerson')).toBe(false);
      } else {
        expect(live.boss.statuses.some((s) => s.statusId === 'holdPerson')).toBe(true);
      }
    }
  });

  it('runs seeded L11–12 AI battles against CR 11–12 presets without rejected commands and exercises LA + circle 6', () => {
    const scenarios = [
      { level: 11, presetId: 'fallenChoir', seed: 'l11-fallen-choir' },
      { level: 11, presetId: 'infernalFoundry', seed: 'l11-infernal-foundry' },
      { level: 12, presetId: 'eclipseSanctum', seed: 'l12-eclipse-sanctum' },
    ] as const;

    let totalSixthCircle = 0;
    let totalLegendary = 0;

    for (const sc of scenarios) {
      const preset = ENCOUNTER_PRESETS.find((p) => p.id === sc.presetId);
      if (!preset) throw new Error(`Missing preset ${sc.presetId}`);
      const session = createBattleSession(
        {
          arenaId: 'academyHall',
          mode: 'spectate',
          preset: 'sakura',
          seed: sc.seed,
          alpha: (['classFighter', 'classPaladin', 'classBarbarian', 'classWarlock'] as const).map((slotId) => ({
            slotId,
            team: 'alpha',
            controller: 'ai',
            source: { kind: 'custom', draft: createArchetypeDraft(slotId, content, { level: sc.level }) },
          })),
          beta: preset.templateIds.map((templateId, idx) => ({
            slotId: `${templateId}_${idx}`,
            team: 'beta',
            controller: 'ai',
            source: { kind: 'template', templateId },
          })),
        },
        { autoAi: false },
      );
      const usedActions = new Set<string>();
      let laCount = 0;
      try {
        for (let step = 0; step < 120 && session.getState().mode === 'combat'; step++) {
          const state = session.getState();
          const prompt = state.pendingReaction;
          const actor = state.combat?.turn.actorId;
          if (!actor) throw new Error('Missing turn');
          const cmd = prompt
            ? {
                t: 'reaction' as const,
                promptId: prompt.id,
                ...evaluateAiReaction(state, prompt, session.content, session.map),
              }
            : chooseAiCommand(state, actor, session.content, session.map);
          if (cmd.t === 'useAction') usedActions.add(cmd.action);
          const res = session.send(cmd);
          expect(res.ok, `${sc.presetId} step ${step}: ${JSON.stringify(cmd)} -> ${JSON.stringify(res)}`).toBe(true);
          if (res.ok) {
            laCount += res.events.filter((e) => e.t === 'legendaryAction').length;
          }
        }
        const finalState = session.getState();
        const sixthCircle = [...usedActions].filter((id) => content.actions[id]?.spell?.level === 6);
        totalSixthCircle += sixthCircle.length;
        totalLegendary += laCount;
        // Sanity check for balance: battle runs past round 1 (no instant turn-1 wipe of either side).
        const rounds = finalState.combat?.round ?? 2;
        expect(rounds, `${sc.presetId} lasted ${rounds} round(s)`).toBeGreaterThanOrEqual(2);
        expect(laCount, `${sc.presetId} legendary actions`).toBeGreaterThan(0);
      } finally {
        session.dispose?.();
      }
    }

    expect(totalLegendary).toBeGreaterThan(0);
    expect(totalSixthCircle).toBeGreaterThan(0);
  }, 30_000);
});
