import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyCommand,
  applyStatus,
  compileMap,
  createInitialState,
  evaluateValue,
  executeEffect,
  type GameEvent,
  ownActions,
  queries,
  resolveAction,
  touchesHazard,
  turnStartRules,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, buildCreatureTemplate, createDefaultDraft, levelChoices } from '../src';

const content = loadBundle(STAGE0_PACKS);

function fight(classId: string, subclassId: string, level = 8) {
  const draft = createDefaultDraft(classId, content, { level, subclassId });
  const battle = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'pve',
    preset: 'sakura',
    seed: 'pack-checks',
    alpha: [
      { slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } },
      {
        slotId: 'ally',
        team: 'alpha',
        controller: 'p1',
        source: { kind: 'custom', draft: createDefaultDraft('fighter', content, { level }) },
      },
    ],
    beta: [{ slotId: 'wolf', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
  });
  const { hero, wolf } = battle.state.entities;
  const turn = battle.state.combat?.turn;
  if (!hero || !wolf || !turn) throw Error('missing battle');
  turn.actorId = hero.id;
  wolf.pos = { ...hero.pos, x: hero.pos.x + 3 };
  return { ...battle, hero, turn };
}

describe('L6–8 pack integration', () => {
  it.each([
    ['wizard', 'evoker', 'arcaneRecovery'],
    ['druid', 'land', 'naturalRecovery'],
  ])('restores spent %s slots only on a short rest, once per long rest', (cls, sub, feature) => {
    const { state, content, map, hero } = fight(cls, sub, 6);
    expect(ownActions(state, hero, content)).not.toContain(feature);
    delete state.combat;
    state.mode = 'exploration';
    state.party.members = [hero.id];
    const slots = hero.resources.spellSlot;
    if (!slots?.byLevel) throw Error('missing slots');
    const rest = () => applyCommand(state, { t: 'rest', kind: 'short' }, content, map);
    const full = rest();
    if (!full.ok) throw Error('rest');
    expect(full.state.entities.hero?.resources[feature]?.current).toBe(1);
    slots.byLevel.fill(0);
    slots.current = 0;
    const result = rest();
    if (!result.ok) throw Error('rest');
    expect(result.state.entities.hero?.resources.spellSlot?.byLevel?.slice(0, 3)).toEqual([0, 0, 1]);
    expect(result.state.entities.hero?.resources[feature]?.current).toBe(0);
    const second = applyCommand(result.state, { t: 'rest', kind: 'short' }, content, map);
    expect(second.ok && second.state.entities.hero?.resources.spellSlot?.current).toBe(1);
  });
  it('creates a temporary slot, converts it back and expires unused slots on long rest', () => {
    const { state, content, hero, turn, map } = fight('sorcerer', 'draconic');
    const slots = hero.resources.spellSlot;
    const points = hero.resources.sorceryPoints;
    if (!slots?.byLevel || !points) throw Error('missing resources');
    const old = structuredClone(slots);
    const use = (action: string) =>
      resolveAction(
        state,
        { t: 'useAction', actor: hero.id, action, variant: 'slot2', targets: {} },
        content,
        undefined,
        [],
      );
    expect(() => use('convertSlot')).toThrow();
    use('createSlot');
    expect(slots.current).toBe(old.current + 1);
    expect(slots.byLevel[1]).toBe((old.byLevel?.[1] ?? 0) + 1);
    expect(points.current).toBe(points.max - 3);
    expect(turn.bonusUsed).toBe(true);
    expect(turn.spellSlotSpentThisTurn).toBe(false);
    use('convertSlot');
    expect(slots.byLevelMax).toEqual(old.byLevelMax);
    expect(points.current).toBe(points.max - 1);
    turn.bonusUsed = false;
    use('createSlot');
    delete state.combat;
    state.mode = 'exploration';
    state.party.members = [hero.id];
    const rest = applyCommand(state, { t: 'rest', kind: 'long' }, content, map);
    if (!rest.ok) throw Error(JSON.stringify(rest.reasons));
    expect(rest.state.entities.hero?.resources.spellSlot).toEqual(old);
  });
  it('limits Beguiling Magic to paid enchantments and illusions, consuming only a chosen use', () => {
    const { hero, state, content, turn } = fight('bard', 'glamour');
    const use = (action: string, targets = {}, variant?: string) =>
      resolveAction(state, { t: 'useAction', actor: hero.id, action, targets, variant }, content, undefined, []);
    use('mantleOfMajesty', { entities: ['wolf'] }, 'free');
    expect(ownActions(state, hero, content)).not.toContain('beguilingMagic');
    use('mirrorImage');
    expect(ownActions(state, hero, content)).toContain('beguilingMagic');
    const inspiration = hero.resources.bardicInspiration?.current;
    use('beguilingMagic', { entities: ['wolf'] }, 'charmed');
    expect(hero.resources.beguilingMagic?.current).toBe(0);
    expect(ownActions(state, hero, content)).not.toContain('beguilingMagic');
    expect(hero.resources.bardicInspiration?.current).toBe(inspiration);
    turn.spellSlotSpentThisTurn = false;
    turn.actionUsed = 0;
    use('mirrorImage');
    use('beguilingMagic', { entities: ['wolf'] }, 'frightened');
    expect(hero.resources.bardicInspiration?.current).toBe(Number(inspiration) - 1);
  });
  it.each(['elementalAffinity', 'affinityCold', 'radiantSoul'])(
    'adds %s only to the first matching ray per cast',
    (feature) => {
      const { state, hero, content } = fight('sorcerer', 'draconic');
      const wolf = state.entities.wolf;
      if (!wolf) throw Error('missing target');
      hero.features = [...hero.features.filter((f) => f !== 'elementalAffinity'), feature];
      hero.actions = [...hero.actions, 'scorchingRay'];
      hero.abilities.cha = 20;
      state.rng.bias = 'max';
      wolf.hp = { current: 200, max: 200, temp: 0 };
      resolveAction(
        state,
        {
          t: 'useAction',
          actor: hero.id,
          action: 'scorchingRay',
          slotLevel: 2,
          targets: { entities: ['wolf', 'wolf', 'wolf'] },
        },
        content,
        undefined,
        [],
      );
      expect(200 - wolf.hp.current).toBe(3 * 4 * 6 + (feature === 'affinityCold' ? 0 : 5));
    },
  );
  it('pounces for half speed rather than multiplying Dash', () => {
    const { hero, state, content, turn } = fight('barbarian', 'worldTree');
    const speed = queries.speed(state, hero.id, content);
    turn.movementLeft = speed;
    for (const action of ['dash', 'rage'])
      resolveAction(state, { t: 'useAction', actor: hero.id, action, targets: {} }, content, undefined, []);
    expect(turn.movementLeft).toBeCloseTo(speed * 2.5);
    expect(queries.speed(state, hero.id, content)).toBeCloseTo(speed * 2);
  });
  it.each([false, true])('reacts as the enemy turn starts and roots only after landing (blocked=%s)', (blocked) => {
    const { state, hero, content, turn } = fight('barbarian', 'worldTree');
    const { wolf, ally } = state.entities;
    if (!wolf || !ally) throw Error('missing setup');
    resolveAction(state, { t: 'useAction', actor: hero.id, action: 'rage', targets: {} }, content, undefined, []);
    hero.reactionPolicy.branchesOfTheTree = 'auto';
    if (blocked) {
      ally.size = 'gargantuan';
      ally.pos = { ...hero.pos };
    }
    state.rng.bias = 'min';
    turn.actorId = wolf.id;
    turn.movementLeft = queries.speed(state, wolf.id, content);
    const events: GameEvent[] = [];
    turnStartRules(state, wolf.id, content, undefined, events);
    expect(turn.reactionUsed[hero.id]).toBe(true);
    expect(events.some((e) => e.t === 'moved' && e.kind === 'teleport')).toBe(!blocked);
    expect(wolf.statuses.some((s) => s.statusId === 'worldTreeRooted')).toBe(!blocked);
    expect(turn.movementLeft === 0).toBe(!blocked);
  });
  it('teleports across an intervening body to a free space next to the World Tree barbarian', () => {
    const { state, hero, content } = fight('barbarian', 'worldTree');
    const { wolf, ally } = state.entities;
    const save = content.reactions.branchesOfTheTree?.do[0];
    if (!wolf || !ally || save?.e !== 'save') throw Error('missing setup');
    const move = save.onFail?.[0];
    if (move?.e !== 'move') throw Error('missing move');
    wolf.pos = { ...hero.pos, x: hero.pos.x + 8 };
    ally.pos = { ...hero.pos, x: hero.pos.x + 4 };
    const events: GameEvent[] = [];
    executeEffect(state, move, { roles: { self: hero.id, attacker: wolf.id } }, content, events);
    expect(events).toContainEqual(expect.objectContaining({ t: 'moved', actor: wolf.id, kind: 'teleport' }));
    expect(wolf.pos.x - hero.pos.x).toBeLessThanOrEqual(1.5);
    expect(wolf.pos.x).toBeGreaterThan(hero.pos.x);
  });
  it.each([
    ['cleric', 'life', 'divineStrike', 'necrotic'],
    ['druid', 'moon', 'primalStrike', 'fire'],
  ])('applies the selected %s strike damage to a weapon hit', (cls, sub, action, variant) => {
    const { state, hero, content } = fight(cls, sub);
    const wolf = state.entities.wolf;
    if (!wolf) throw Error('missing target');
    state.rng.bias = 'max';
    wolf.hp = { current: 200, max: 200, temp: 0 };
    wolf.pos = { ...hero.pos, x: hero.pos.x + 1.5 };
    const events: GameEvent[] = [];
    resolveAction(state, { t: 'useAction', actor: hero.id, action, variant, targets: {} }, content, undefined, events);
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'meleeAttack', targets: { entities: ['wolf'] } },
      content,
      undefined,
      events,
    );
    expect(events.some((e) => e.t === 'damage' && e.type === variant)).toBe(true);
  });
  it('allows one affinity instead of granting unconditional fire resistance', () => {
    const d = createDefaultDraft('sorcerer', content, { level: 6, subclassId: 'draconic' });
    const hero = buildCreatureTemplate({ ...d, elementalAffinityId: 'affinityCold' }, content);
    expect(hero.features).toContain('affinityCold');
    expect(hero.features).not.toContain('elementalAffinity');
  });
  it('shares one paid Tandem Footwork die with allies but not enemies', () => {
    const { events, hero } = fight('bard', 'dance');
    const uses = hero.resources.bardicInspiration;
    if (!uses) throw Error('missing inspiration');
    expect(uses.current).toBe(uses.max - 1);
    const dice = events.flatMap((e) =>
      e.t === 'roll' && e.roll.kind === 'initiative'
        ? e.roll.mods.filter((m) => m.label === content.features.tandemFootwork?.name)
        : [],
    );
    expect(dice).toHaveLength(2);
    expect(dice[0]?.value).toBeGreaterThan(0);
    expect(dice[0]).toEqual(dice[1]);
  });
  it('restores Warding Flare on a short rest only from Light 6', () => {
    for (const level of [5, 6]) {
      const { state, content, map, hero } = fight('cleric', 'lightDomain', level);
      delete state.combat;
      state.mode = 'exploration';
      state.party.members = [hero.id];
      const pool = hero.resources.wardingFlare;
      if (!pool) throw Error('missing flare');
      pool.current = 0;
      const result = applyCommand(state, { t: 'rest', kind: 'short' }, content, map);
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      expect(result.state.entities.hero?.resources.wardingFlare?.current).toBe(level === 6 ? pool.max : 0);
    }
  });
  it.each([
    ['free', 0],
    ['slot', 3],
    ['slot4', 4],
  ] as const)('pays exactly one Mantle cost (%s) and starts concentration', (variant, circle) => {
    const { state, content, hero, turn } = fight('bard', 'glamour');
    const slots = hero.resources.spellSlot;
    if (!slots?.byLevel) throw Error('missing slots');
    const before = [...slots.byLevel];
    const targets = { entities: ['wolf'] };
    turn.spellSlotSpentThisTurn = true;
    expect(validateAction(state, hero.id, 'mantleOfMajesty', targets, { variant }, content).ok).toBe(!circle);
    turn.spellSlotSpentThisTurn = false;
    resolveAction(
      state,
      { t: 'useAction', actor: hero.id, action: 'mantleOfMajesty', variant, targets },
      content,
      undefined,
      [],
    );
    expect(hero.concentration?.actionId).toBe('mantleOfMajesty');
    expect(hero.resources.mantleOfMajesty?.current).toBe(circle ? 1 : 0);
    expect(slots.byLevel).toEqual(before.map((n, i) => (i + 1 === circle ? n - 1 : n)));
    expect(turn.spellSlotSpentThisTurn).toBe(Boolean(circle));
  });
  it('flies over spikes but not through Moonbeam', () => {
    const { state, hero, content } = fight('fighter', 'psiWarrior');
    const floor = { id: 'spikes', hazard: 'spikeGrowth', center: hero.pos, radius: 2 };
    expect(touchesHazard(hero, hero.pos, floor, content)).toBe(true);
    applyStatus(state, hero.id, 'psiPoweredLeap', { sourceId: hero.id }, content, []);
    expect(touchesHazard(hero, hero.pos, floor, content)).toBe(false);
    expect(touchesHazard(hero, hero.pos, { ...floor, hazard: 'moonbeam' }, content)).toBe(true);
  });
  it('offers the Fighter L6 feat but not an ASI at L7, and previews the Sea druid’s Wisdom dice', () => {
    const scenario = content.scenarios['stage0-trial'];
    const map = scenario && content.maps[scenario.mapId];
    if (!scenario || !map) throw Error('missing trial');
    const state = createInitialState({ scenario, map: compileMap(map), content, seed: 'level-choices' });
    const hero = state.entities.kairen;
    if (!hero) throw Error('missing hero');
    hero.classes = [{ classId: 'fighter', level: 5 }];
    state.xp = 23000;
    state.mode = 'exploration';
    expect(levelChoices(state, content, hero.id)).toMatchObject({ asi: true, canConfirm: true });
    hero.classes = [{ classId: 'fighter', level: 6 }];
    expect(levelChoices(state, content, hero.id)?.asi).toBe(false);
    hero.classes = [{ classId: 'druid', level: 7, subclassId: 'sea' }];
    for (const id of ['seaPulse', 'seaPulseWide']) {
      const pulse = content.actions[id];
      expect(pulse?.targeting.type).toBe('creature');
      const damage = pulse?.outcomes.onSaveFail?.[0];
      if (damage?.e !== 'damage') throw Error('missing cold damage');
      for (const [wis, expected] of [
        [8, 3.5],
        [16, 10.5],
        [20, 17.5],
      ] as const) {
        hero.abilities.wis = wis;
        expect(evaluateValue(damage.amount, { state, content, roles: { self: hero.id } })).toBe(expected);
      }
    }
  });
  it('uses the same ward pool for personal and projected protection, not temporary HP', () => {
    const wizard = buildCreatureTemplate(
      createDefaultDraft('wizard', content, { level: 8, subclassId: 'abjurer' }),
      content,
    );
    expect(wizard.reactions).toEqual(expect.arrayContaining(['arcaneWard', 'projectedWard']));
    expect(wizard.actions).not.toContain('activateArcaneWard');
    for (const id of ['arcaneWard', 'projectedWard']) {
      expect(content.reactions[id]?.do).toEqual([
        { e: 'modifyWindow', op: 'reduceDamage', fromResource: 'arcaneWard' },
      ]);
    }
  });

  it('replaces ordinary inspiration and consumes Valor after resolving the attack', () => {
    const die = content.statuses.valorDie;
    expect(die?.stacking).toEqual({ key: 'bardicInspiration', policy: 'replace' });
    expect(die?.triggers?.map((t) => t.on)).toEqual(['attackHit', 'attackMissed']);
    expect(die?.endsOn).toEqual([
      { event: 'saveRolled', as: 'actor' },
      { event: 'checkRolled', as: 'actor' },
    ]);
  });

  it('grants War clerics both forms of Guided Strike and keeps Self-Restoration out of L8 Monk', () => {
    const war = buildCreatureTemplate(
      createDefaultDraft('cleric', content, { level: 6, subclassId: 'warDomain' }),
      content,
    );
    expect(war.reactions).toEqual(expect.arrayContaining(['guidedStrike', 'guidedStrikeAlly']));
    const monk = buildCreatureTemplate(createDefaultDraft('monk', content, { level: 8 }), content);
    expect(monk.features).toContain('evasion');
    expect(monk.features).not.toContain('selfRestoration');
  });
});
