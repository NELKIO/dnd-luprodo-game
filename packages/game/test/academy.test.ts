import { applyStatus, type GameState } from '@luprodo/rules';
import { afterEach, expect, it } from 'vitest';
import { createSession } from '../src';
import { chooseAiCommand } from '../src/ai/brain';

const sessions: ReturnType<typeof createSession>[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
});
function setup(checkpoint: 'combat' | 'inventory' | 'start' = 'combat') {
  const session = createSession({ checkpoint, seed: '42', autoAi: false });
  sessions.push(session);
  const state = structuredClone(session.getState()) as GameState;
  const slots = (id: string) => session.vm.hotbar(id).tabs.flatMap((tab) => tab.slots);
  return { session, state, slots };
}
function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw Error('Missing fixture');
  return value;
}

it('Horven sees a seal looted by another party member and the final line closes into Victory', () => {
  const { session, state } = setup('inventory');
  const chest = must(session.map.def.props.find((prop) => prop.id === 'chest_trial'));
  const itemId = must(state.props.chest_trial?.lootIds?.find((id) => state.items[id]?.defId === 'trialSeal'));
  must(state.entities.ilvera).pos = { ...chest.pos, z: chest.pos.z - 1.5 };
  const horven = must(state.entities.horven);
  must(state.entities.kairen).pos = { ...horven.pos, x: horven.pos.x + 1.5 };
  session.debug.load(state);
  const talk = { t: 'interact', actor: 'kairen', verb: 'talk', target: { entity: 'horven' } } as const;
  expect(session.send(talk).ok).toBe(true);
  expect(session.getState().dialogue?.dialogueId).toBe('proctor_intro');
  session.debug.load(state);
  expect(session.send({ t: 'transferItem', itemId, from: { prop: chest.id }, to: 'ilvera' }).ok).toBe(true);
  expect(session.send(talk).ok).toBe(true);
  expect(session.getState().dialogue?.dialogueId).toBe('proctor_complete');
  expect(session.send({ t: 'dialogueContinue' }).ok).toBe(true);
  expect(session.vm.endScreen()).toBeNull();
  expect(session.send({ t: 'dialogueContinue' }).ok).toBe(true);
  expect(session.getState().dialogue).toBeUndefined();
  expect(session.getState().flags.trialPassed).toBe(true);
  expect(session.getState().xp).toBe(state.xp + 50);
  expect(session.vm.endScreen()).toMatchObject({ outcome: 'victory', title: { key: 'ui.end.victory.title' } });
  expect(session.debug.events().filter((e) => e.t === 'sceneEnded')).toHaveLength(1);
});

it('urgent actions are contextual and take the first keys; standing is live on Digit1', () => {
  const { session, state, slots } = setup();
  const combat = must(state.combat);
  combat.turn.actorId = 'kairen';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'kairen');
  combat.turn.movementLeft = 9;
  expect(slots('kairen').filter((s) => s.tier === 'urgent')).toEqual([]);
  applyStatus(state, 'kairen', 'prone', {}, session.content, []);
  session.debug.load(state);
  expect(session.vm.hotbar('kairen').quick.slice(0, 2)).toEqual(['standUp', 'meleeAttack']);
  expect(slots('kairen').find((s) => s.id === 'standUp')).toMatchObject({
    tier: 'urgent',
    hotkey: '1',
    enabled: true,
    costs: [{ kind: 'movement', amount: 4.5 }],
  });
  session.input.key('Digit1');
  expect(slots('kairen').some((s) => s.id === 'standUp')).toBe(false);
  expect(session.getState().combat?.turn.movementLeft).toBe(4.5);
  for (const [status, expectedAction] of [
    ['grappled', 'escapeGrapple'],
    ['restrained', 'escapeRestraint'],
  ] as const) {
    const held = structuredClone(state);
    applyStatus(held, 'kairen', status, { sourceId: 'wolf' }, session.content, []);
    session.debug.load(held);
    expect(slots('kairen').find((s) => s.id === expectedAction)?.tier).toBe('urgent');
    expect(
      slots('kairen').find((s) => s.id === (expectedAction === 'escapeGrapple' ? 'escapeRestraint' : 'escapeGrapple')),
    ).toBeUndefined();
    expect(slots('kairen').find((s) => s.id === 'standUp')?.enabled).toBe(false);
  }
});

it('AI gets a prone wolf on its feet before scoring attacks again', () => {
  const { session, state } = setup();
  const combat = must(state.combat);
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'wolf');
  combat.turn.actorId = 'wolf';
  combat.turn.movementLeft = 12;
  applyStatus(state, 'wolf', 'prone', {}, session.content, []);
  const choose = () => chooseAiCommand(state, 'wolf', session.content, session.map);
  expect(choose()).toMatchObject({ t: 'useAction', action: 'standUp' });
  combat.turn.movementLeft = 5;
  expect(choose()).not.toMatchObject({ action: 'standUp' });
});

it('upcasting changes the current hover, action costs and target count without spending a slot until cast', () => {
  const { session, state, slots } = setup('start');
  const caster = must(state.entities.pim);
  must(caster.classes[0]).level = 5;
  caster.resources.spellSlot = { current: 9, max: 9, byLevel: [4, 3, 2], byLevelMax: [4, 3, 2] };
  session.debug.load(state);
  const spell = (id: string) => must(slots('pim').find((slot) => slot.id === id));
  const { input, vm } = session;
  input.select(['pim']);
  expect(spell('fireBolt').upcast).toBeUndefined();
  expect(spell('burningHands').upcast).toEqual([1, 2, 3]);
  expect(spell('mistyStep').upcast).toEqual([2, 3]);
  input.pointerMove({ point: { ...caster.pos, z: caster.pos.z + 2 } });
  input.beginAction({ action: 'burningHands' }, 'pim');
  expect(input.snapshot()).toMatchObject({ slotLevel: 1, upcast: [1, 2, 3] });
  expect(vm.hoverInfo()?.expectedDamage?.max).toBe(18);
  input.beginAction({ ...spell('burningHands').choice, slotLevel: 3 }, 'pim');
  expect(input.snapshot()).toMatchObject({ slotLevel: 3, mode: { choice: { slotLevel: 3 } } });
  expect(vm.hoverInfo()?.expectedDamage?.max).toBe(30);
  expect(spell('burningHands').costs).toContainEqual(expect.objectContaining({ kind: 'spellSlot', level: 3 }));
  input.beginAction({ action: 'magicMissile' }, 'pim');
  expect(input.mode).toMatchObject({ needed: 3 });
  input.pointerDown({ entity: 'kairen' }, 'left');
  input.beginAction({ action: 'magicMissile', slotLevel: 3 }, 'pim');
  expect(input.mode).toMatchObject({ needed: 5, picked: ['kairen'] });
  expect(session.getState().entities.pim?.resources.spellSlot?.byLevel).toEqual([4, 3, 2]);
  input.cancel();
  expect(input.snapshot().upcast).toBeUndefined();
  caster.resources.spellSlot.byLevel = [0, 3, 2];
  session.debug.load(state);
  expect(spell('burningHands')).toMatchObject({ enabled: true, upcast: [2, 3], choice: { slotLevel: 2 } });
  input.beginAction({ action: 'burningHands' }, 'pim');
  expect(input.snapshot().slotLevel).toBe(2);
  input.pointerDown({ point: { ...caster.pos, z: caster.pos.z + 2 } }, 'left');
  expect(session.getState().entities.pim?.resources.spellSlot?.byLevel).toEqual([0, 2, 2]);
});

it('BG3 self-actions arm targeting with preview, confirm on 2nd click or Space/confirmTargeting, and Space never ends turn while targeting', () => {
  const { session, state } = setup('combat');
  const combat = must(state.combat);
  combat.turn.actorId = 'kairen';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'kairen');
  combat.turn.movementLeft = 9;
  session.debug.load(state);

  const { input, vm } = session;
  // Click #1 on Dash arms targeting instead of firing immediately.
  input.beginAction({ action: 'dash' }, 'kairen');
  expect(input.mode).toMatchObject({ kind: 'targeting', actor: 'kairen', choice: { action: 'dash' } });
  expect(input.snapshot().canConfirm).toBe(true);
  expect(session.getState().combat?.turn.actionUsed).toBe(0);
  // Doubled movement ring & selfSummary appear immediately without hovering world.
  expect(input.overlay.rangeRings.some((r) => r.kind === 'move' && r.radius >= 17.5)).toBe(true);
  expect(vm.hoverInfo()?.selfSummary).toMatchObject({ key: 'ui.self.dash' });

  // Esc cancels cleanly without spending action.
  input.key('Escape');
  expect(input.mode.kind).toBe('select');
  expect(session.getState().combat?.turn.actionUsed).toBe(0);

  // Re-arm and confirm via Space — confirms Dash instead of ending turn!
  input.beginAction({ action: 'dash' }, 'kairen');
  input.key('Space');
  expect(input.mode.kind).toBe('select');
  expect(session.getState().combat?.turn.actorId).toBe('kairen');
  expect(session.getState().combat?.turn.actionUsed).toBe(1);
  expect(session.getState().combat?.turn.movementLeft).toBeGreaterThan(9);

  // 2nd click on same armed self-action (Second Wind) confirms cleanly.
  must(state.entities.kairen).hp.current = 12;
  session.debug.load(state);
  input.beginAction({ action: 'secondWind' }, 'kairen');
  expect(input.mode.kind).toBe('targeting');
  expect(input.snapshot().canConfirm).toBe(true);
  input.beginAction({ action: 'secondWind' }, 'kairen');
  expect(input.mode.kind).toBe('select');
  expect(session.getState().combat?.turn.bonusUsed).toBe(true);

  // While targeting a non-confirmable action (meleeAttack), Space does NOT end turn.
  session.debug.load(state);
  input.beginAction({ action: 'meleeAttack' }, 'kairen');
  expect(input.snapshot().canConfirm).toBeUndefined();
  input.key('Space');
  expect(session.getState().combat?.turn.actorId).toBe('kairen');
  expect(input.mode.kind).toBe('targeting');
});

it('multi-target confirm works for Bless with < 3 targets, variants & Bracket upcast step cleanly, and weapon/potion tooltips are rich', () => {
  const { session, state, slots } = setup('combat');
  const combat = must(state.combat);
  combat.turn.actorId = 'tamir';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'tamir');
  const tamir = must(state.entities.tamir);
  must(state.entities.kairen).pos = { x: tamir.pos.x + 1.5, y: tamir.pos.y, z: tamir.pos.z };
  session.debug.load(state);

  const { input, vm } = session;
  // Bless with 1 picked target can confirm early via confirmTargeting().
  input.beginAction({ action: 'bless' }, 'tamir');
  expect(input.mode).toMatchObject({ kind: 'targeting', needed: 3 });
  expect(input.snapshot().canConfirm).toBeUndefined();
  input.pointerDown({ entity: 'kairen' }, 'left');
  expect(input.mode).toMatchObject({ kind: 'targeting', picked: ['kairen'], needed: 3 });
  expect(input.snapshot().canConfirm).toBe(true);
  expect(input.confirmTargeting?.()).toBe(true);
  expect(input.mode.kind).toBe('select');
  expect(session.getState().entities.kairen?.statuses.some((st) => st.statusId === 'bless')).toBe(true);

  // Action variants exposed on Shove and Divine Spark.
  const shoveSlot = must(slots('tamir').find((s) => s.id === 'shove' || s.id === 'shoveBonus'));
  expect(shoveSlot.variants?.map((v) => v.id)).toEqual(['shovePush', 'shoveProne']);
  const sparkSlot = must(slots('tamir').find((s) => s.id === 'divineSpark'));
  expect(sparkSlot.variants?.map((v) => v.id)).toEqual(['heal', 'radiant', 'necrotic']);

  // Potion tooltip uses actionTooltip (economy, heal, range) and weapon attack shows equipped weapon.
  const potionSlot = must(
    ['kairen', 'ilvera', 'tamir', 'pim'].flatMap((id) => slots(id)).find((s) => s.id.includes('@potionOfHealing')),
  );
  expect(potionSlot.usesDisplay).toBe('count');
  const potionTip = must(vm.tooltip(potionSlot.tooltip));
  expect(potionTip.facts.some((f) => 'key' in f.label && f.label.key === 'ui.fact.heal')).toBe(true);
  expect(potionTip.costs.some((c) => c.kind === 'bonus')).toBe(true);

  const meleeSlot = must(slots('kairen').find((s) => s.id === 'meleeAttack'));
  expect(meleeSlot.weaponName).toBeDefined();
  const meleeTip = must(vm.tooltip(meleeSlot.tooltip));
  expect(meleeTip.facts.some((f) => 'key' in f.label && f.label.key === 'ui.fact.weapon')).toBe(true);

  // BracketRight steps spell upcast circle during targeting.
  combat.turn.actorId = 'pim';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'pim');
  session.debug.load(state);
  input.beginAction({ action: 'burningHands' }, 'pim');
  expect(input.snapshot().slotLevel).toBe(1);
  input.key('BracketRight');
  expect(input.snapshot().slotLevel).toBe(2);
  input.key('BracketLeft');
  expect(input.snapshot().slotLevel).toBe(1);
});

it('applies Supreme Healing automatically to the standard Divine Spark heal at Life Domain level 17', () => {
  const { session, state, slots } = setup('start');
  const tamir = must(state.entities.tamir);
  const cleric = must(tamir.classes[0]);
  const choice = { action: 'divineSpark', variant: 'heal' };
  const cast = () => session.send({ t: 'useAction', actor: tamir.id, ...choice, targets: { entities: [tamir.id] } });
  const variants = () => must(slots(tamir.id).find((s) => s.id === choice.action)).variants;
  const base = ['heal', 'radiant', 'necrotic'];
  tamir.hp = { current: 1, max: 100, temp: 0 };
  cleric.level = 16;
  session.debug.load(state);
  expect(
    session.send({
      t: 'useAction',
      actor: tamir.id,
      action: choice.action,
      variant: 'supremeHealing',
      targets: { entities: [tamir.id] },
    }),
  ).toMatchObject({ ok: false, reasons: [{ code: 'unknownVariant' }] });
  expect(variants()?.map((v) => v.id)).toEqual(base);
  session.input.beginAction({ action: choice.action }, tamir.id);
  expect(session.input.snapshot().variants?.map((v) => v.id)).toEqual(base);

  cleric.level = 17;
  session.debug.load(state);
  expect(variants()?.map((v) => v.id)).toEqual(base);
  session.input.beginAction(choice, tamir.id);
  expect(session.input.snapshot().variant).toBe(choice.variant);
  expect(session.input.snapshot().variants?.find((v) => v.id === choice.variant)?.enabled).toBe(true);
  expect(cast().ok).toBe(true);
  expect(session.getState().entities.tamir?.hp.current).toBe(1 + 3 * 8 + 3);
});

it('default-click attack chooses melee at close range, ranged beyond reach (never throw), and save cantrips like Sacred Flame', () => {
  const { session, state } = setup('combat');
  const combat = must(state.combat);
  combat.turn.actorId = 'kairen';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'kairen');
  const kairen = must(state.entities.kairen);
  const enemy = must(Object.values(state.entities).find((e) => e.faction === 'hostile' && e.life.state === 'alive'));
  // Adjacent: picks meleeAttack with equipped weapon displayed.
  enemy.pos = { x: kairen.pos.x + 1.4, y: kairen.pos.y, z: kairen.pos.z };
  session.debug.load(state);
  session.input.pointerMove({ entity: enemy.id });
  expect(session.vm.hoverInfo()?.action?.choice.action).toBe('meleeAttack');
  expect(session.vm.hoverInfo()?.weapon?.kind).toBe('melee');

  // Cleric beyond melee reach picks Sacred Flame (save cantrip) instead of walking into melee.
  combat.turn.actorId = 'tamir';
  combat.index = combat.order.findIndex((entry) => entry.entityId === 'tamir');
  const tamir = must(state.entities.tamir);
  enemy.pos = { x: tamir.pos.x + 6, y: tamir.pos.y, z: tamir.pos.z };
  session.debug.load(state);
  session.input.pointerMove({ entity: enemy.id });
  expect(session.vm.hoverInfo()?.action?.choice.action).toBe('sacredFlame');
  expect(session.vm.hoverInfo()?.save).toBeDefined();
});
