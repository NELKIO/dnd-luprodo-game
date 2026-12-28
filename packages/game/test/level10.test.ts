import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyStatus,
  effectiveAction,
  type GameEvent,
  movementCost,
  resolveAction,
  turnEndRules,
  turnStartRules,
  validateAction,
  validateMove,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  chooseAiCommand,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  evaluateAiReaction,
} from '../src';

const content = loadBundle(STAGE0_PACKS);
function encounter() {
  const hero = createDefaultDraft('wizard', content, { level: 10, subclassId: 'evoker' });
  hero.spells = [
    'wallOfStone',
    'wallOfForce',
    'holdMonster',
    'steelWindStrike',
    'synapticStatic',
    'summonDragon',
    'cloudkill',
    'coneOfCold',
  ];
  hero.preparedSpells = [...hero.spells];
  const session = createBattleSession(
    {
      arenaId: 'academyHall',
      mode: 'spectate',
      preset: 'sakura',
      seed: 'obsidian',
      alpha: [{ slotId: 'mage', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: hero } }],
      beta: [
        {
          slotId: 'dragon',
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId: 'youngObsidianDragon' },
        },
      ],
    },
    { autoAi: false },
  );
  const state = structuredClone(session.getState());
  session.dispose?.();
  const mage = state.entities.mage,
    dragon = state.entities.dragon;
  if (!mage || !dragon || !state.combat) throw Error('Missing actors');
  state.combat.turn = { ...state.combat.turn, actorId: 'mage', actionUsed: 0, bonusUsed: false, movementLeft: 12 };
  mage.pos = { x: 0, y: 0, z: 0 };
  dragon.pos = { x: 0, y: 0, z: 5 };
  return { state, mage, dragon, bundle: session.content, out: [] as GameEvent[] };
}

describe('Level 10 combat', () => {
  it('has the full 35-action fifth-circle catalog and 49 subclass paths', () => {
    const fifth = Object.values(content.actions).filter((a) => a.spell?.level === 5);
    expect(fifth.map((a) => a.id).sort()).toEqual([
      'animateObjects',
      'banishingSmite',
      'bigbysHand',
      'circleOfPower',
      'cloudkill',
      'commune',
      'communeWithNature',
      'coneOfCold',
      'conjureElemental',
      'conjureVolley',
      'dawn',
      'destructiveWave',
      'dominatePerson',
      'dragonCompanion',
      'flameStrike',
      'greaterRestoration',
      'holdMonster',
      'holyWeapon',
      'insectPlague',
      'legendLore',
      'massCureWounds',
      'mislead',
      'scrying',
      'seeming',
      'steelWindStrike',
      'summonCelestial',
      'summonDragon',
      'swiftQuiver',
      'synapticStatic',
      'telekinesis',
      'telekineticMaster',
      'treeStride',
      'wallOfForce',
      'wallOfStone',
      'yolandesRegalPresence',
    ]);
    expect(Object.keys(content.subclasses)).toHaveLength(49);
  });
  it.each(['wallOfStone', 'wallOfForce'])(
    '%s blocks crossed paths and attacks but allows a path around the ends',
    (action) => {
      const { state, mage, dragon, bundle, out } = encounter();
      resolveAction(
        state,
        {
          t: 'useAction',
          actor: 'mage',
          action,
          slotLevel: 5,
          targets: { point: { x: 0, y: 0, z: 2.5 }, direction: { x: 1, y: 0, z: 0 } },
        },
        bundle,
        undefined,
        out,
      );
      expect(state.hazards[0]?.hazard).toBe(action);
      expect(bundle.hazards[action]?.blocksSight).toBe(action === 'wallOfStone');
      expect(movementCost(state, bundle, undefined, 'mage', [mage.pos, dragon.pos])).toBe(Infinity);
      expect(
        movementCost(state, bundle, undefined, 'mage', [
          mage.pos,
          { x: 17, y: 0, z: 0 },
          { x: 17, y: 0, z: 5 },
          dragon.pos,
        ]),
      ).toBeLessThan(Infinity);
      expect(
        validateAction(state, 'mage', 'holdMonster', { entities: ['dragon'] }, { slotLevel: 5 }, bundle).reasons,
      ).toContainEqual(expect.objectContaining({ code: 'noLineOfSight' }));
    },
  );
  it('opens only the destroyed panel of a stone wall', () => {
    const { state, mage, bundle, out } = encounter();
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: 'mage',
        action: 'wallOfStone',
        slotLevel: 5,
        targets: { point: { x: 0, y: 0, z: 2.5 }, direction: { x: 1, y: 0, z: 0 } },
      },
      bundle,
      undefined,
      out,
    );
    const panel = state.hazards[5];
    if (!panel || !state.combat) throw Error('Missing panel');
    expect(state.hazards).toHaveLength(10);
    expect(bundle.props?.stonePanel?.breakable).toMatchObject({ ac: 15, hp: 180 });
    const burst = bundle.actions.holdMonster;
    if (!burst) throw Error('Missing spell');
    const forced = {
      ...bundle,
      actions: {
        ...bundle.actions,
        holdMonster: {
          ...burst,
          resolution: { kind: 'auto' as const },
          outcomes: { always: [{ e: 'damage' as const, type: 'force' as const, amount: 90 }] },
        },
      },
    };
    state.combat.turn.actionUsed = 0;
    state.combat.turn.spellSlotSpentThisTurn = false;
    delete forced.actions.holdMonster.spell;
    forced.actions.holdMonster.costs = [];
    resolveAction(
      state,
      { t: 'useAction', actor: 'mage', action: 'holdMonster', targets: { props: [panel.id] } },
      forced,
      undefined,
      out,
    );
    expect(state.props[panel.id]?.hp).toBe(90);
    expect(state.hazards).toHaveLength(10);
    state.combat.turn.actionUsed = 0;
    resolveAction(
      state,
      { t: 'useAction', actor: 'mage', action: 'holdMonster', targets: { props: [panel.id] } },
      forced,
      undefined,
      out,
    );
    expect(state.props[panel.id]).toBeUndefined();
    expect(state.hazards).toHaveLength(9);
    const cross = (x: number) =>
      movementCost(state, bundle, undefined, mage.id, [
        { x, y: 0, z: 0 },
        { x, y: 0, z: 5 },
      ]);
    expect(cross(1.5)).toBe(5);
    expect(cross(-1.5)).toBe(Infinity);
  });
  it('drifts Cloudkill three metres away from the caster on their next turn', () => {
    const { state, bundle, out } = encounter();
    resolveAction(
      state,
      { t: 'useAction', actor: 'mage', action: 'cloudkill', slotLevel: 5, targets: { point: { x: 10, y: 0, z: 0 } } },
      bundle,
      undefined,
      out,
    );
    turnStartRules(state, 'mage', bundle, undefined, out);
    expect(state.hazards[0]?.center.x).toBe(13);
  });
  it('uses the fifth-circle spirit stat block and ends the summon with concentration', () => {
    const { state, mage, bundle, out } = encounter();
    resolveAction(
      state,
      { t: 'useAction', actor: 'mage', action: 'summonDragon', slotLevel: 5, targets: { point: { x: 4, y: 0, z: 0 } } },
      bundle,
      undefined,
      out,
    );
    const spirit = Object.values(state.entities).find((c) => c.summon?.ownerId === mage.id);
    expect(spirit?.hp.max).toBe(50);
    expect(spirit?.summon?.slotLevel).toBe(5);
    expect(mage.statuses.some((s) => s.statusId === 'dragonBond')).toBe(true);
    if (!state.combat) throw Error('Missing combat');
    state.combat.turn.actionUsed = 0;
    state.combat.turn.spellSlotSpentThisTurn = false;
    resolveAction(
      state,
      { t: 'useAction', actor: 'mage', action: 'wallOfForce', slotLevel: 5, targets: { point: { x: 0, y: 0, z: 2 } } },
      bundle,
      undefined,
      out,
    );
    expect(state.entities[spirit?.id ?? '']).toBeUndefined();
    expect(mage.statuses.some((s) => s.statusId === 'dragonBond')).toBe(false);
  });
  it('offers cleric actions without spending slots and removes just one level of exhaustion', () => {
    const { state, mage, bundle, out } = encounter();
    mage.actions.push('divineIntervention');
    mage.resources.divineIntervention = { current: 1, max: 1 };
    applyStatus(state, mage.id, 'exhaustion', { level: 3, duration: 'permanent' }, bundle, out);
    expect(bundle.actions.divineIntervention?.variants?.map((v) => v.id)).toEqual(
      expect.arrayContaining(['greaterRestoration', 'flameStrike', 'cureWounds', 'summonCelestial']),
    );
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: 'mage',
        action: 'divineIntervention',
        variant: 'greaterRestoration',
        targets: { entities: ['mage'] },
      },
      bundle,
      undefined,
      out,
    );
    expect(mage.resources.spellSlot?.byLevel?.[4]).toBe(2);
    expect(mage.resources.divineIntervention.current).toBe(0);
    expect(mage.statuses.find((s) => s.statusId === 'exhaustion')?.level).toBe(2);
  });
  it('runs feature triggers once at each turn boundary and cleanses just one condition', () => {
    const { state, mage, bundle, out } = encounter();
    mage.features.push('selfRestoration', 'heroicWarrior');
    mage.resources.heroicInspiration = { current: 0, max: 1 };
    turnStartRules(state, mage.id, bundle, undefined, out);
    expect(mage.resources.heroicInspiration.current).toBe(1);
    for (const id of ['poisoned', 'frightened'])
      applyStatus(state, mage.id, id, { duration: 'permanent' }, bundle, out);
    turnEndRules(state, mage.id, bundle, undefined, out);
    expect(mage.statuses.some((s) => s.statusId === 'poisoned')).toBe(true);
    expect(mage.statuses.some((s) => s.statusId === 'frightened')).toBe(false);
  });
  it('Abjure Foes limits movement and actions unless protected by Aura of Courage', () => {
    const { state, mage, bundle, out } = encounter();
    if (!state.combat) throw Error('Missing combat');
    applyStatus(state, mage.id, 'abjured', { sourceId: 'dragon', duration: 'permanent' }, bundle, out);
    const turn = state.combat.turn;
    turn.moved = true;
    expect(validateAction(state, mage.id, 'dash', {}, {}, bundle).reasons).toContainEqual({ code: 'actionsBlocked' });
    turn.moved = false;
    turn.actionUsed = 1;
    const walk = () =>
      validateMove(state, { actor: mage.id, kind: 'walk', path: [mage.pos, { x: 1, y: 0, z: 0 }] }, bundle).ok;
    expect(walk()).toBe(false);
    mage.features.push('auraOfCourage');
    expect(walk()).toBe(true);
    mage.features.pop();
    expect(walk()).toBe(false);
  });
  it('adds a third Flurry attack only with Heightened Focus', () => {
    const { mage, bundle } = encounter();
    const flurry = bundle.actions.flurryOfBlows;
    if (!flurry) throw Error('Missing Flurry');
    const strikes = () => effectiveAction(flurry, {}, mage).outcomes.always?.filter((e) => e.e === 'attack').length;
    expect(strikes()).toBe(2);
    mage.features.push('heightenedFocus');
    expect(strikes()).toBe(3);
  });
  it('spends at most one legendary charge per other turn, replenishing on own turn', () => {
    const { state, dragon, bundle, out } = encounter();
    for (let i = 0; i < 3; i++) {
      const mage = state.entities.mage;
      if (!mage) throw Error('Missing target');
      mage.pos = { x: 0, y: 0, z: 0 };
      mage.hp.current = 100;
      turnEndRules(state, 'mage', bundle, undefined, out);
      expect(out.filter((e) => e.t === 'legendaryAction')).toHaveLength(Math.min(i + 1, 2));
    }
    expect(dragon.resources.legendaryActions?.current).toBe(0);
    turnStartRules(state, 'dragon', bundle, undefined, out);
    expect(dragon.resources.legendaryActions?.current).toBe(2);
    turnEndRules(state, 'dragon', bundle, undefined, out);
    expect(dragon.resources.legendaryActions?.current).toBe(2);
  });
  it.each(['holdMonster', 'holdPerson', 'banishment'])(
    'ends empty concentration when the target saves against %s',
    (action) => {
      const { state, mage, dragon, bundle, out } = encounter();
      mage.actions.push(action);
      dragon.templateId = mage.templateId;
      state.rng.bias = 'max';
      resolveAction(
        state,
        { t: 'useAction', actor: mage.id, action, slotLevel: 5, targets: { entities: [dragon.id] } },
        bundle,
        undefined,
        out,
      );
      expect(out.some((e) => e.t === 'roll' && e.roll.kind === 'save' && e.roll.outcome === 'success')).toBe(true);
      expect(out.flatMap((e) => (e.t === 'concentration' ? [e.op] : []))).toEqual(['start', 'end']);
      expect(mage.concentration).toBeUndefined();
    },
  );
  it('turns failed saves into successes until the two legendary resistances run out', () => {
    const { state, dragon, bundle, out } = encounter();
    const hold = bundle.actions.holdMonster;
    if (!hold) throw Error('Missing spell');
    const forced = {
      ...bundle,
      actions: {
        ...bundle.actions,
        holdMonster: { ...hold, resolution: { kind: 'save' as const, ability: 'wis' as const, dc: 99 } },
      },
    };
    for (let i = 0; i < 3; i++) {
      if (!state.combat) throw Error('Missing combat');
      state.combat.turn = {
        ...state.combat.turn,
        actorId: 'mage',
        actionUsed: 0,
        bonusUsed: false,
        movementLeft: 9,
        spellSlotSpentThisTurn: false,
      };
      const slots = state.entities.mage?.resources.spellSlot;
      if (slots?.byLevel) {
        slots.current = 2;
        slots.byLevel[4] = 2;
      }
      resolveAction(
        state,
        { t: 'useAction', actor: 'mage', action: 'holdMonster', slotLevel: 5, targets: { entities: ['dragon'] } },
        forced,
        undefined,
        out,
      );
      expect(dragon.resources.legendaryResistance?.current).toBe(Math.max(0, 1 - i));
      expect(dragon.statuses.some((s) => s.statusId === 'holdPerson')).toBe(i === 2);
      expect(state.entities.mage?.concentration?.actionId).toBe(i === 2 ? 'holdMonster' : undefined);
    }
  });
  it('runs a seeded L10 fight against CR 8–10 without rejected AI commands', () => {
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'obsidian-peak',
        alpha: (['classWizard', 'classFighter', 'classCleric', 'classBarbarian'] as const).map((slotId) => ({
          slotId,
          team: 'alpha',
          controller: 'ai',
          source: { kind: 'custom', draft: createArchetypeDraft(slotId, content, { level: 10 }) },
        })),
        beta: ['youngObsidianDragon', 'eclipseGrandWarlock', 'astralDreadKnight'].map((templateId) => ({
          slotId: templateId,
          team: 'beta',
          controller: 'ai',
          source: { kind: 'template', templateId },
        })),
      },
      { autoAi: false },
    );
    const used = new Set<string>();
    try {
      for (let i = 0; i < 90 && session.getState().mode === 'combat'; i++) {
        const state = session.getState(),
          prompt = state.pendingReaction,
          actor = state.combat?.turn.actorId;
        if (!actor) throw Error('Missing turn');
        const cmd = prompt
          ? {
              t: 'reaction' as const,
              promptId: prompt.id,
              ...evaluateAiReaction(state, prompt, session.content, session.map),
            }
          : chooseAiCommand(state, actor, session.content, session.map);
        if (cmd.t === 'useAction') used.add(cmd.action);
        expect(session.send(cmd).ok, JSON.stringify(cmd)).toBe(true);
      }
      expect(
        [...used].some((id) => content.actions[id]?.spell?.level === 5),
        [...used].join(','),
      ).toBe(true);
    } finally {
      session.dispose?.();
    }
  }, 20000);
});
