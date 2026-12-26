import { loadBundle, STAGE0_PACKS, validateBundle } from '@luprodo/content';
import {
  activeStatusIds,
  applyStatus,
  type ContentBundle,
  canUseMagicItem,
  createItem,
  type GameEvent,
  maxAttunementSlots,
  newTurnState,
  ownActions,
  resolveAction,
  sneakAttackDiceCount,
  tickStatuses,
  validateAction,
  validateMove,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createSession } from '../src/session';

function makeArena(level = 14, features: string[] = []) {
  const session = createSession({ checkpoint: 'combat', autoAi: false });
  const { content } = session;
  const state = structuredClone(session.getState());
  session.dispose();
  const rogue = state.entities.ilvera;
  const foes = Object.values(state.entities).filter((c) => c.faction === 'hostile' && c.life.state === 'alive');
  const ally = Object.values(state.entities).find((c) => c.faction === 'party' && c.id !== 'ilvera');
  const foe = foes[0];
  if (!rogue || !foe || !state.combat) throw new Error('Missing combat fixture');
  const combat = state.combat;
  rogue.classes = [{ classId: 'rogue', level }];
  rogue.features = [...new Set([...rogue.features, ...features])];
  rogue.statuses = [];
  rogue.pos = { x: 5, y: 0, z: 5 };
  rogue.abilities.dex = 20;
  foe.proficiencies.saves = [];
  foe.statuses = [];
  foe.pos = { x: 6.5, y: 0, z: 5 };
  foe.size = 'medium';
  foe.hp = { current: 300, max: 300, temp: 0 };
  foe.abilities.dex = 1;
  foe.abilities.con = 1;
  foe.abilities.wis = 1;
  if (ally) {
    ally.statuses = [];
    ally.pos = { x: 20, y: 0, z: 20 };
  }
  for (const extra of foes.slice(1)) {
    extra.statuses = [];
    extra.pos = { x: 30, y: 0, z: 30 };
    extra.hp = { current: 300, max: 300, temp: 0 };
    extra.proficiencies.saves = [];
    extra.abilities.dex = 1;
    extra.abilities.con = 1;
  }
  state.combat.turn = newTurnState(state, rogue.id, content);
  state.rng.bias = 'max';
  const use = (
    action: string,
    targets: { entities?: string[]; point?: { x: number; y: number; z: number } } = {},
    opts: { itemId?: string; actor?: string } = {},
  ) => {
    const events: GameEvent[] = [];
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: opts.actor ?? rogue.id,
        action,
        targets: action === 'meleeAttack' && !targets.entities ? { entities: [foe.id] } : targets,
        ...(opts.itemId ? { itemId: opts.itemId } : {}),
      },
      content,
      undefined,
      events,
    );
    return events;
  };
  const sneakDiceOf = (events: GameEvent[]) =>
    events.flatMap((e) => (e.t === 'damage' ? e.parts.filter((p) => p.dice.endsWith('d6')).map((p) => p.dice) : []));
  return { state, combat, rogue, foe, foes, ally, content, use, sneakDiceOf };
}

describe('L13–14 Rogue pack and loc', () => {
  it('validates rogue14 records cleanly in core-srd521 and full STAGE0_PACKS with RU+EN keys', () => {
    const rogueIds = [
      'subtleStrikes',
      'deviousStrikes',
      'envenomWeapons',
      'psychicVeil',
      'useMagicDevice',
      'versatileTrickster',
      'cunningStrikeDaze',
      'cunningStrikeKnockOut',
      'cunningStrikeObscure',
      'cunningDaze',
      'cunningKnockOut',
      'cunningObscure',
      'versatileDistracted',
      'sneakAttack',
    ];
    const isOurs = (d: { path?: string; message?: string }) =>
      rogueIds.some((id) => d.path?.includes(id) || d.message?.includes(id));
    const coreCheck = validateBundle(loadBundle(['core-srd521']));
    expect(coreCheck.errors.filter(isOurs)).toEqual([]);
    expect(coreCheck.warnings.filter(isOurs)).toEqual([]);
    const full = loadBundle(STAGE0_PACKS);
    const fullCheck = validateBundle(full);
    expect(fullCheck.errors.filter(isOurs)).toEqual([]);
    expect(fullCheck.warnings.filter(isOurs)).toEqual([]);
    for (const id of [
      'subtleStrikes',
      'deviousStrikes',
      'envenomWeapons',
      'psychicVeil',
      'useMagicDevice',
      'versatileTrickster',
    ]) {
      expect(full.features[id], id).toBeDefined();
      expect(full.loc.ru[`content.core-srd521.feature.${id}.name`], `${id} ru`).toBeTruthy();
      expect(full.loc.en[`content.core-srd521.feature.${id}.name`], `${id} en`).toBeTruthy();
      expect(full.loc.ru[`content.core-srd521.feature.${id}.desc`], `${id} ru desc`).toBeTruthy();
      expect(full.loc.en[`content.core-srd521.feature.${id}.desc`], `${id} en desc`).toBeTruthy();
    }
    for (const id of [
      'cunningStrikeDaze',
      'cunningStrikeKnockOut',
      'cunningStrikeObscure',
      'psychicVeil',
      'versatileTrickster',
    ]) {
      expect(full.actions[id], id).toBeDefined();
      expect(full.actions[id]?.icon, `${id} icon`).toMatch(/^[a-z0-9-]+$/);
    }
  });
});

describe('Subtle Strikes (L13)', () => {
  it('grants advantage when a conscious ally is within 5 ft of the target', () => {
    const a = makeArena(13);
    if (!a.ally) throw new Error('Missing ally');
    // Ally far away -> normal roll
    const farRoll = a.use('meleeAttack').find((e) => e.t === 'roll');
    expect(farRoll?.t === 'roll' && farRoll.roll.mode).toBe('normal');

    // Conscious ally within 5 ft of target -> advantage
    const b = makeArena(13);
    if (!b.ally) throw new Error('Missing ally');
    b.ally.pos = { x: b.foe.pos.x + 1.2, y: 0, z: b.foe.pos.z };
    const nearRoll = b.use('meleeAttack').find((e) => e.t === 'roll');
    expect(nearRoll?.t === 'roll' && nearRoll.roll.mode).toBe('advantage');

    // Incapacitated ally within 5 ft -> no advantage
    const c = makeArena(13);
    if (!c.ally) throw new Error('Missing ally');
    c.ally.pos = { x: c.foe.pos.x + 1.2, y: 0, z: c.foe.pos.z };
    applyStatus(c.state, c.ally.id, 'stunned', { sourceId: c.foe.id }, c.content, []);
    const incapRoll = c.use('meleeAttack').find((e) => e.t === 'roll');
    expect(incapRoll?.t === 'roll' && incapRoll.roll.mode).toBe('normal');

    // L12 Rogue does not have subtleStrikes -> no advantage from ally proximity alone
    const d = makeArena(12);
    if (!d.ally) throw new Error('Missing ally');
    d.ally.pos = { x: d.foe.pos.x + 1.2, y: 0, z: d.foe.pos.z };
    const l12Roll = d.use('meleeAttack').find((e) => e.t === 'roll');
    expect(l12Roll?.t === 'roll' && l12Roll.roll.mode).toBe('normal');
  });
});

describe('Devious Strikes (L14) and Improved Cunning Strike combos', () => {
  it('unlocks at L14 and defaults to full 7d6 (14d6 crit) Sneak Attack', () => {
    const l13 = makeArena(13);
    expect(ownActions(l13.state, l13.rogue, l13.content)).not.toContain('cunningStrikeDaze');
    const l14 = makeArena(14);
    expect(sneakAttackDiceCount(l14.rogue, l14.content)).toBe(7);
    expect(ownActions(l14.state, l14.rogue, l14.content)).toEqual(
      expect.arrayContaining(['cunningStrikeDaze', 'cunningStrikeKnockOut', 'cunningStrikeObscure']),
    );
    applyStatus(l14.state, l14.rogue.id, 'steadyAim', { sourceId: l14.rogue.id }, l14.content, []);
    expect(l14.sneakDiceOf(l14.use('meleeAttack'))).toContain('14d6');
  });

  it('Daze trades 2d6 (10d6 crit), caps target to one of Move/Action/Bonus, and expires at turn end', () => {
    const a = makeArena(14);
    applyStatus(a.state, a.rogue.id, 'steadyAim', { sourceId: a.rogue.id }, a.content, []);
    a.use('cunningStrikeDaze');
    expect(a.sneakDiceOf(a.use('meleeAttack'))).toContain('10d6');
    expect(activeStatusIds(a.foe, a.content)).toContain('cunningDaze');

    // Target's turn: taking Action blocks Bonus Action and Movement
    a.foe.actions.push('dodge', 'cunningDash');
    a.combat.turn = newTurnState(a.state, a.foe.id, a.content);
    const dodgeV = validateAction(a.state, a.foe.id, 'dodge', {}, {}, a.content);
    expect(dodgeV.ok).toBe(true);
    resolveAction(a.state, { t: 'useAction', actor: a.foe.id, action: 'dodge', targets: {} }, a.content, undefined, []);
    const dashV = validateAction(a.state, a.foe.id, 'cunningDash', {}, {}, a.content);
    expect(dashV.ok).toBe(false);
    expect(
      validateMove(
        a.state,
        { actor: a.foe.id, path: [a.foe.pos, { x: a.foe.pos.x + 1.5, y: 0, z: a.foe.pos.z }], kind: 'walk' },
        a.content,
      ),
    ).toMatchObject({ ok: false, reasons: [{ code: 'notEnoughMovement' }] });

    tickStatuses(a.state, { phase: 'turnEnd', actor: a.foe.id }, a.content, []);
    expect(activeStatusIds(a.foe, a.content)).not.toContain('cunningDaze');
  });

  it('Obscure trades 3d6 (8d6 crit) and blinds until end of target next turn', () => {
    const a = makeArena(14);
    applyStatus(a.state, a.rogue.id, 'steadyAim', { sourceId: a.rogue.id }, a.content, []);
    a.use('cunningStrikeObscure');
    expect(a.sneakDiceOf(a.use('meleeAttack'))).toContain('8d6');
    expect(activeStatusIds(a.foe, a.content)).toContain('blinded');
    tickStatuses(a.state, { phase: 'turnEnd', actor: a.foe.id }, a.content, []);
    expect(activeStatusIds(a.foe, a.content)).not.toContain('blinded');
  });

  it('Knock Out trades 6d6 (2d6 crit), knocks target unconscious, wakes on damage or turn-end save', () => {
    const a = makeArena(14);
    applyStatus(a.state, a.rogue.id, 'steadyAim', { sourceId: a.rogue.id }, a.content, []);
    a.use('cunningStrikeKnockOut');
    expect(a.sneakDiceOf(a.use('meleeAttack'))).toContain('2d6');
    // Triggering hit must NOT immediately wake the target
    expect(activeStatusIds(a.foe, a.content)).toContain('unconscious');
    expect(activeStatusIds(a.foe, a.content)).toContain('cunningKnockOut');

    // Subsequent damage wakes target
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    a.use('meleeAttack');
    expect(activeStatusIds(a.foe, a.content)).not.toContain('cunningKnockOut');

    // Turn-end CON save ends Knock Out
    const b = makeArena(14);
    applyStatus(b.state, b.rogue.id, 'steadyAim', { sourceId: b.rogue.id }, b.content, []);
    b.use('cunningStrikeKnockOut');
    b.use('meleeAttack');
    expect(activeStatusIds(b.foe, b.content)).toContain('cunningKnockOut');
    b.foe.abilities.con = 20;
    tickStatuses(b.state, { phase: 'turnEnd', actor: b.foe.id }, b.content, []);
    expect(activeStatusIds(b.foe, b.content)).not.toContain('cunningKnockOut');
  });

  it('handles Improved Cunning Strike combos, dice budgets, 0d6 exact trades, and ineligible Trip', () => {
    // Daze (2) + Obscure (3) = 5 -> 2d6 left (4d6 crit)
    const a = makeArena(14);
    applyStatus(a.state, a.rogue.id, 'steadyAim', { sourceId: a.rogue.id }, a.content, []);
    a.use('cunningStrikeDaze');
    a.use('cunningStrikeObscure');
    expect(() => a.use('cunningStrikeTrip')).toThrow('limitReached');
    const evA = a.use('meleeAttack');
    expect(a.sneakDiceOf(evA)).toContain('4d6');
    expect(activeStatusIds(a.foe, a.content)).toContain('cunningDaze');
    expect(activeStatusIds(a.foe, a.content)).toContain('blinded');

    // Knock Out (6) + Trip (1) = 7 == 7 at L14 -> 0d6 bonus Sneak Attack damage, both applied
    const b = makeArena(14);
    applyStatus(b.state, b.rogue.id, 'steadyAim', { sourceId: b.rogue.id }, b.content, []);
    b.use('cunningStrikeKnockOut');
    b.use('cunningStrikeTrip');
    // Only the weapon's own crit die (2d6), no Sneak Attack bonus damage part
    expect(b.sneakDiceOf(b.use('meleeAttack'))).toEqual(['2d6']);
    expect(activeStatusIds(b.foe, b.content)).toContain('cunningKnockOut');
    expect(activeStatusIds(b.foe, b.content)).toContain('prone');

    // Knock Out (6) + Daze (2) = 8 > 7 at L14 -> rejected; allowed at L15 (8d6 -> 0d6)
    const c = makeArena(14);
    c.use('cunningStrikeKnockOut');
    expect(() => c.use('cunningStrikeDaze')).toThrow('noResource');
    expect(() => c.use('cunningStrikeObscure')).toThrow('noResource');
    const d = makeArena(15);
    applyStatus(d.state, d.rogue.id, 'steadyAim', { sourceId: d.rogue.id }, d.content, []);
    d.use('cunningStrikeKnockOut');
    d.use('cunningStrikeDaze');
    expect(d.sneakDiceOf(d.use('meleeAttack'))).toEqual(['2d6']);
    expect(activeStatusIds(d.foe, d.content)).toContain('cunningKnockOut');
    expect(activeStatusIds(d.foe, d.content)).toContain('cunningDaze');

    // Trip (1) + Daze (2) vs Huge target -> Trip unspent, Daze spent (5d6 -> 10d6 crit)
    const e = makeArena(14);
    e.foe.size = 'huge';
    applyStatus(e.state, e.rogue.id, 'steadyAim', { sourceId: e.rogue.id }, e.content, []);
    e.use('cunningStrikeTrip');
    e.use('cunningStrikeDaze');
    expect(e.sneakDiceOf(e.use('meleeAttack'))).toContain('10d6');
    expect(activeStatusIds(e.foe, e.content)).toContain('cunningDaze');
    expect(activeStatusIds(e.foe, e.content)).not.toContain('prone');
    expect(activeStatusIds(e.rogue, e.content)).toContain('cunningStrikeTrip');
  });

  it('does not spend prepared strikes without Sneak Attack eligibility', () => {
    const a = makeArena(14);
    a.use('cunningStrikeDaze');
    // No advantage, no ally adjacent -> normal roll, Sneak Attack does not trigger (only weapon crit 2d6)
    const ev = a.use('meleeAttack');
    expect(a.sneakDiceOf(ev)).toEqual(['2d6']);
    expect(activeStatusIds(a.rogue, a.content)).toContain('cunningStrikeDaze');
    expect(activeStatusIds(a.foe, a.content)).not.toContain('cunningDaze');
  });
});

describe('Rogue L13 subclass features (§3.9)', () => {
  it('Envenom Weapons adds 2d6 poison ignoring poison resistance (but not immunity)', () => {
    const a = makeArena(13, ['envenomWeapons']);
    const kit = createItem(a.state, a.content, 'poisonersKit');
    a.rogue.inventory.push(kit);
    // Give target poison resistance via a custom status on a cloned content bundle
    const dodging = a.content.statuses.dodging;
    if (!dodging) throw new Error('missing dodging');
    const content: ContentBundle = {
      ...a.content,
      statuses: {
        ...a.content.statuses,
        testPoisonResist: {
          ...dodging,
          id: 'testPoisonResist',
          modifiers: [{ m: 'resistance', types: ['poison'], level: 'resist' }],
          endsOn: undefined,
        },
        testPoisonImmune: {
          ...dodging,
          id: 'testPoisonImmune',
          modifiers: [{ m: 'resistance', types: ['poison'], level: 'immune' }],
          endsOn: undefined,
        },
      },
    };
    applyStatus(a.state, a.foe.id, 'testPoisonResist', { sourceId: a.foe.id }, content, []);
    applyStatus(a.state, a.rogue.id, 'steadyAim', { sourceId: a.rogue.id }, content, []);
    resolveAction(
      a.state,
      { t: 'useAction', actor: a.rogue.id, action: 'cunningStrikePoison', targets: {} },
      content,
      undefined,
      [],
    );
    const ev: GameEvent[] = [];
    resolveAction(
      a.state,
      { t: 'useAction', actor: a.rogue.id, action: 'meleeAttack', targets: { entities: [a.foe.id] } },
      content,
      undefined,
      ev,
    );
    const poisonDmg = ev.find((e) => e.t === 'damage' && e.type === 'poison');
    expect(poisonDmg?.t === 'damage' && poisonDmg.amount).toBe(12); // max bias 2d6 = 12, NOT halved to 6!
    expect(poisonDmg?.t === 'damage' && poisonDmg.resisted).toBeUndefined();
    expect(activeStatusIds(a.foe, content)).toContain('poisoned');

    // Immunity still blocks poison damage
    const b = makeArena(13, ['envenomWeapons']);
    const kitB = createItem(b.state, content, 'poisonersKit');
    b.rogue.inventory.push(kitB);
    applyStatus(b.state, b.foe.id, 'testPoisonImmune', { sourceId: b.foe.id }, content, []);
    applyStatus(b.state, b.rogue.id, 'steadyAim', { sourceId: b.rogue.id }, content, []);
    resolveAction(
      b.state,
      { t: 'useAction', actor: b.rogue.id, action: 'cunningStrikePoison', targets: {} },
      content,
      undefined,
      [],
    );
    const evB: GameEvent[] = [];
    resolveAction(
      b.state,
      { t: 'useAction', actor: b.rogue.id, action: 'meleeAttack', targets: { entities: [b.foe.id] } },
      content,
      undefined,
      evB,
    );
    const immuneDmg = evB.find((e) => e.t === 'damage' && e.type === 'poison');
    expect(immuneDmg?.t === 'damage' && immuneDmg.amount).toBe(0);
    expect(immuneDmg?.t === 'damage' && immuneDmg.resisted).toBe('immune');

    // Save success deals no poison damage
    const c = makeArena(13, ['envenomWeapons']);
    const kitC = createItem(c.state, content, 'poisonersKit');
    c.rogue.inventory.push(kitC);
    c.foe.abilities.con = 30;
    applyStatus(c.state, c.rogue.id, 'steadyAim', { sourceId: c.rogue.id }, content, []);
    resolveAction(
      c.state,
      { t: 'useAction', actor: c.rogue.id, action: 'cunningStrikePoison', targets: {} },
      content,
      undefined,
      [],
    );
    const evC: GameEvent[] = [];
    resolveAction(
      c.state,
      { t: 'useAction', actor: c.rogue.id, action: 'meleeAttack', targets: { entities: [c.foe.id] } },
      content,
      undefined,
      evC,
    );
    expect(evC.find((e) => e.t === 'damage' && e.type === 'poison')).toBeUndefined();
  });

  it('Psychic Veil uses 1/LR then Psionic Die, grants invisibility, and ends on damage or forced save', () => {
    const a = makeArena(13, ['psychicVeil']);
    a.rogue.resources.psychicVeil = { current: 1, max: 1 };
    a.rogue.resources.psionicDice = { current: 1, max: 10 };
    a.use('psychicVeil');
    expect(a.rogue.resources.psychicVeil.current).toBe(0);
    expect(a.rogue.resources.psionicDice.current).toBe(1);
    expect(activeStatusIds(a.rogue, a.content)).toContain('invisible');

    // Missing an attack does NOT break Psychic Veil
    a.state.rng.bias = 'min';
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    const missEv = a.use('meleeAttack');
    expect(
      missEv.find((e) => e.t === 'roll' && (e.roll.outcome === 'failure' || e.roll.outcome === 'critFailure')),
    ).toBeDefined();
    expect(activeStatusIds(a.rogue, a.content)).toContain('psychicVeil');

    // Dealing damage breaks Psychic Veil
    a.state.rng.bias = 'max';
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    a.use('meleeAttack');
    expect(activeStatusIds(a.rogue, a.content)).not.toContain('psychicVeil');

    // 2nd cast spends Psionic Die; 3rd cast rejected
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    a.use('psychicVeil');
    expect(a.rogue.resources.psionicDice.current).toBe(0);
    expect(activeStatusIds(a.rogue, a.content)).toContain('psychicVeil');

    // Forcing a save (even when target succeeds and takes 0 damage) breaks Psychic Veil
    a.rogue.actions.push('holdPerson');
    a.rogue.resources.spellSlot = { current: 1, max: 1, byLevel: [0, 1], byLevelMax: [0, 1] };
    a.foe.abilities.wis = 30;
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    a.use('holdPerson', { entities: [a.foe.id] });
    expect(activeStatusIds(a.rogue, a.content)).not.toContain('psychicVeil');

    // No free use and no psionic dice left -> rejected
    a.combat.turn = newTurnState(a.state, a.rogue.id, a.content);
    expect(() => a.use('psychicVeil')).toThrow('noResource');
  });

  it('Use Magic Device raises attunement to 4 and preserves scrolls/charges on d6 = 6', () => {
    const a = makeArena(13, ['useMagicDevice']);
    expect(maxAttunementSlots(a.rogue, a.content)).toBe(4);
    const plain = makeArena(13);
    expect(maxAttunementSlots(plain.rogue, plain.content)).toBe(3);

    const potion = a.content.items.potionOfHealing;
    if (!potion) throw new Error('missing potionOfHealing');
    const content: ContentBundle = {
      ...a.content,
      items: {
        ...a.content.items,
        testScrollFireball: {
          ...potion,
          id: 'testScrollFireball',
          kind: 'consumable',
          use: { action: 'fireball', consume: true },
        },
        testWandFireball: {
          ...potion,
          id: 'testWandFireball',
          kind: 'wondrous',
          charges: { max: 2, recharge: 'longRest' },
          use: { action: 'fireball' },
        },
      },
    };
    expect(canUseMagicItem(a.rogue, content.items.testScrollFireball, content)).toBe(true);
    const scrollId = createItem(a.state, content, 'testScrollFireball');
    const wandId = createItem(a.state, content, 'testWandFireball');
    a.rogue.inventory.push(scrollId, wandId);
    // Thief has NO spell slots at all — scroll and wand still cast!
    delete a.rogue.resources.spellSlot;

    // d6 = 6 (bias max): scroll preserved, no spell slot spent
    a.state.rng.bias = 'max';
    resolveAction(
      a.state,
      {
        t: 'useAction',
        actor: a.rogue.id,
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 5 } },
        itemId: scrollId,
      },
      content,
      undefined,
      [],
    );
    expect(a.state.items[scrollId]).toBeDefined();

    // d6 = 1 (bias min): scroll consumed
    a.state.rng.bias = 'min';
    a.combat.turn = newTurnState(a.state, a.rogue.id, content);
    resolveAction(
      a.state,
      {
        t: 'useAction',
        actor: a.rogue.id,
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 5 } },
        itemId: scrollId,
      },
      content,
      undefined,
      [],
    );
    expect(a.state.items[scrollId]).toBeUndefined();

    // Wand charge preserved on d6 = 6
    a.state.rng.bias = 'max';
    a.combat.turn = newTurnState(a.state, a.rogue.id, content);
    resolveAction(
      a.state,
      {
        t: 'useAction',
        actor: a.rogue.id,
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 5 } },
        itemId: wandId,
      },
      content,
      undefined,
      [],
    );
    expect(a.state.items[wandId]?.charges).toBe(2);

    // Wand charge spent on d6 = 1 -> 2 -> 1 -> 0 -> blocked
    a.state.rng.bias = 'min';
    a.combat.turn = newTurnState(a.state, a.rogue.id, content);
    resolveAction(
      a.state,
      {
        t: 'useAction',
        actor: a.rogue.id,
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 5 } },
        itemId: wandId,
      },
      content,
      undefined,
      [],
    );
    expect(a.state.items[wandId]?.charges).toBe(1);
    a.combat.turn = newTurnState(a.state, a.rogue.id, content);
    resolveAction(
      a.state,
      {
        t: 'useAction',
        actor: a.rogue.id,
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 5 } },
        itemId: wandId,
      },
      content,
      undefined,
      [],
    );
    expect(a.state.items[wandId]?.charges).toBe(0);
    a.combat.turn = newTurnState(a.state, a.rogue.id, content);
    expect(
      validateAction(a.state, a.rogue.id, 'fireball', { point: { x: 10, y: 0, z: 5 } }, { itemId: wandId }, content).ok,
    ).toBe(false);
  });

  it('Versatile Trickster grants bonus-action Advantage (30 ft) and dual-target Trip within 5 ft', () => {
    const a = makeArena(13, ['versatileTrickster']);
    a.foe.pos = { x: 10, y: 0, z: 5 };
    a.use('versatileTrickster', { entities: [a.foe.id] });
    expect(activeStatusIds(a.foe, a.content)).toContain('versatileDistracted');
    // Rogue gets Advantage on attack (and keeps status until end of turn)
    a.foe.pos = { x: 6.5, y: 0, z: 5 };
    const atk1 = a.use('meleeAttack').find((e) => e.t === 'roll');
    expect(atk1?.t === 'roll' && atk1.roll.mode).toBe('advantage');
    expect(activeStatusIds(a.foe, a.content)).toContain('versatileDistracted');
    // Ally does NOT get advantage from rogue's distraction
    if (a.ally) {
      a.ally.pos = { x: 6.5, y: 0, z: 6.5 };
      a.combat.turn = newTurnState(a.state, a.ally.id, a.content);
      const allyAtk = a.use('meleeAttack', { entities: [a.foe.id] }, { actor: a.ally.id }).find((e) => e.t === 'roll');
      expect(allyAtk?.t === 'roll' && allyAtk.roll.mode).toBe('normal');
    }
    tickStatuses(a.state, { phase: 'turnEnd', actor: a.rogue.id }, a.content, []);
    expect(activeStatusIds(a.foe, a.content)).not.toContain('versatileDistracted');

    // Trip with Versatile Trickster distracts primary AND trips a second enemy within 5 ft
    const b = makeArena(13, ['versatileTrickster']);
    const second = b.foes[1];
    if (!second) throw new Error('Need 2 enemies');
    second.pos = { x: b.foe.pos.x + 1.2, y: 0, z: b.foe.pos.z };
    applyStatus(b.state, b.rogue.id, 'steadyAim', { sourceId: b.rogue.id }, b.content, []);
    b.use('cunningStrikeTrip');
    expect(b.sneakDiceOf(b.use('meleeAttack'))).toContain('12d6'); // 7-1 = 6d6 -> 12d6 crit
    expect(activeStatusIds(b.foe, b.content)).toContain('versatileDistracted');
    expect(activeStatusIds(b.foe, b.content)).toContain('prone');
    expect(activeStatusIds(second, b.content)).toContain('prone');
  });
});
