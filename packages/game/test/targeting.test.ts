import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyStatus, effectiveAction, validateAction } from '@luprodo/rules';
import { expect, it, onTestFinished } from 'vitest';
import { createArchetypeDraft, createBattleSession, createDefaultDraft, type UiText } from '../src';
import { upcastDeltaText } from '../src/client/common';

const bundle = loadBundle(STAGE0_PACKS);
function battle(draft = createArchetypeDraft('classWizard', bundle, { level: 5 })) {
  const session = createBattleSession(
    {
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'targeting',
      alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
      beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
    },
    { autoAi: false },
  );
  onTestFinished(() => session.dispose());
  const state = structuredClone(session.getState());
  const { hero, foe } = state.entities;
  if (!state.combat || !hero || !foe) throw Error('expected two combatants');
  state.combat.index = state.combat.order.findIndex((o) => o.entityId === hero.id);
  state.combat.turn.actorId = hero.id;
  state.combat.turn.movementLeft = 0;
  hero.pos = { x: 16.25, y: 0, z: 8.25 };
  foe.pos = { ...hero.pos, z: 14.25 };
  session.debug.load(state);
  const slot = (action: string) => {
    const found = session.vm
      .hotbar(hero.id)
      .tabs.flatMap((t) => t.slots)
      .find((x) => x.choice.action === action);
    if (!found) throw Error(`Missing ${action}`);
    return found;
  };
  return { session, input: session.input, slot, state, hero, foe };
}

it('previews Fireball on terrain and creatures, not on HUD, empty picks or off-map ground', () => {
  const { session, input, slot, hero, foe } = battle();
  const fireball = slot('fireball');
  input.beginAction(fireball.choice);
  const ring = { kind: 'action', radius: 45, center: hero.pos };
  expect(input.overlay.rangeRings).toContainEqual(ring);
  expect(input.overlay.aoe).toBeUndefined();
  input.setVisionOverlay?.(true);
  input.pointerMove({ point: { ...foe.pos, x: foe.pos.x + 1 } });
  expect(input.overlay.aoe).toMatchObject({
    shape: 'sphere',
    size: 6,
    valid: true,
    affected: expect.arrayContaining([foe.id]),
  });
  input.pointerMove({ entity: foe.id, point: { ...foe.pos, x: foe.pos.x + 1 } });
  expect(input.overlay.aoe).toMatchObject({ origin: foe.pos, valid: true });
  input.pointerMove({ entity: foe.id });
  expect(input.overlay.aoe).toMatchObject({ origin: foe.pos, valid: true });
  expect(session.vm.hoverInfo()?.forecast?.rows.some((row) => row.id === foe.id)).toBe(true);
  input.clearHover?.();
  expect(input.overlay.aoe).toBeUndefined();
  expect(input.overlay.rangeRings).toContainEqual(ring);
  input.pointerMove({ point: foe.pos });
  input.pointerMove({});
  expect(input.overlay.aoe).toBeUndefined();
  const outside = { point: { ...foe.pos, x: -1 } };
  input.pointerMove({ point: foe.pos });
  input.pointerMove(outside);
  expect(input.overlay.aoe).toBeUndefined();
  expect(input.overlay.path).toBeUndefined();
  input.tap?.({ point: foe.pos });
  expect(input.snapshot().touchPreview).toBe(true);
  input.tap?.(outside);
  expect(input.overlay.aoe).toBeUndefined();
  expect(input.snapshot().touchPreview).toBeFalsy();
  input.pointerDown(outside, 'left');
  expect(input.mode.kind).toBe('targeting');
  expect(input.snapshot().canConfirm).toBeFalsy();
  expect(fireball.variants).toBeUndefined();
  expect(input.snapshot().variants).toBeUndefined();
});

it('publishes the finished cast without a stale spell or movement pick', () => {
  const { session, input, slot, foe } = battle();
  input.beginAction(slot('fireball').choice);
  const pick = { point: { ...foe.pos, z: foe.pos.z + 1.5 } };
  input.pointerMove(pick);
  expect(input.overlay.aoe?.valid).toBe(true);
  const published: string[] = [];
  const off = session.subscribe(() => published.push(input.mode.kind));
  input.pointerDown(pick, 'left');
  off();
  expect(published).toEqual(['select']);
  expect(input.hover).toBeUndefined();
  expect(input.overlay.path).toBeUndefined();
});

it('doubles area range exactly once without a redundant Distant Spell selector', () => {
  const { session, input, slot, hero, state } = battle();
  applyStatus(state, hero.id, 'distantSpellReady', {}, session.content, []);
  session.debug.load(state);
  const spell = slot('fireball');
  expect(spell.variants).toBeUndefined();
  expect(spell.range).toBe(90);
  input.beginAction(spell.choice);
  expect(input.snapshot().variants).toBeUndefined();
  expect(input.overlay.rangeRings).toContainEqual({ center: hero.pos, radius: 90, kind: 'action' });
  expect(slot('fireball').range).toBe(90);
});

it('uses the owned breath weapon lineage and innate magic instead of locked first variants', () => {
  const fighter = createDefaultDraft('fighter', bundle, { level: 5 });
  const dragon = battle({ ...fighter, speciesId: 'dragonborn', speciesLineageId: 'dragonbornCold' });
  const breath = dragon.slot('breathWeapon');
  expect(breath.enabled).toBe(true);
  expect(breath.variants).toBeUndefined();
  dragon.input.beginAction({ action: 'breathWeapon' });
  expect(dragon.input.snapshot().variant).toBe('cold');
  const elf = battle({ ...fighter, speciesId: 'elf', speciesLineageId: 'elfWood' });
  const stride = elf.slot('longstrider');
  expect(stride.enabled).toBe(true);
  expect(stride.variants).toBeUndefined();
  elf.input.beginAction(stride.choice);
  expect(elf.input.snapshot().variant).toBe('innate');
});

it.each(['cold', 'lightning', 'acid', 'poison'])('selects only the %s ancestry for Breath Weapon', (element) => {
  const { slot, input } = battle({
    ...createDefaultDraft('fighter', bundle, { level: 5, speciesId: 'dragonborn' }),
    speciesLineageId: `dragonborn${element[0]?.toUpperCase()}${element.slice(1)}`,
  });
  const breath = slot('breathWeapon');
  expect(breath.enabled).toBe(true);
  expect(breath.choice.variant).toBe(element);
  expect(breath.variants).toBeUndefined();
  input.beginAction(breath.choice);
  expect(input.snapshot().variant).toBe(element);
});

it.each([
  ['elfHigh', 'mistyStep'],
  ['elfWood', 'longstrider'],
  ['elfWood', 'passWithoutTrace'],
  ['elfDrow', 'faerieFire'],
  ['elfDrow', 'darkness'],
  ['tieflingInfernal', 'darkness'],
  ['tieflingChthonic', 'rayOfEnfeeblement'],
  ['tieflingChthonic', 'falseLife'],
  ['tieflingAbyssal', 'rayOfSickness'],
  ['tieflingAbyssal', 'holdPerson'],
])('lets a noncaster use %s: %s without a slot', (speciesLineageId, action) => {
  const { slot, input } = battle({
    ...createDefaultDraft('fighter', bundle, {
      level: 5,
      speciesId: speciesLineageId.startsWith('elf') ? 'elf' : 'tiefling',
    }),
    speciesLineageId,
  });
  expect(slot(action)).toMatchObject({ enabled: true, choice: { variant: 'innate' } });
  expect(slot(action).variants).toBeUndefined();
  input.beginAction({ action });
  expect(input.snapshot().variant).toBe('innate');
  expect(input.snapshot().upcast).toBeUndefined();
});

it('keeps an innate Misty Step separate from the Fey Wanderer pool', () => {
  const { hero, session, slot, input } = battle({
    ...createDefaultDraft('ranger', bundle, { level: 16, subclassId: 'feyWanderer', speciesId: 'elf' }),
    speciesLineageId: 'elfHigh',
  });
  const remaining = hero.resources.mistyWanderer?.current;
  expect(remaining).toBeGreaterThan(0);
  const step = slot('mistyStep');
  expect(step.choice.variant).toBe('innate');
  input.beginAction(step.choice);
  input.pointerDown({ point: { ...hero.pos, z: hero.pos.z + 3 } }, 'left');
  const after = session.getState().entities.hero;
  expect(after?.resources.innate_mistyStep?.current).toBe(0);
  expect(after?.resources.mistyWanderer?.current).toBe(remaining);
});

it('separates free and upcast payment when switching options, hotkeys and forged commands', () => {
  const { state, session, hero, foe, input, slot } = battle({
    ...createDefaultDraft('wizard', bundle, { level: 17, speciesId: 'tiefling' }),
    speciesLineageId: 'tieflingAbyssal',
  });
  const action = 'rayOfSickness';
  const def = session.content.actions[action];
  const slots = hero.resources.spellSlot;
  expect.assert(def && slots?.byLevel);
  const innate = { action, variant: 'innate' };
  expect(slot(action).choice).toEqual(innate);
  input.beginAction({ action, variant: 'slot', slotLevel: 9 });
  expect(input.snapshot().slotLevel).toBe(9);
  expect(input.snapshot().upcastHints?.[9]).toEqual({ text: '+8d8' });
  expect(slot(action).upcastHints).toEqual(input.snapshot().upcastHints);
  expect(input.snapshot().variants?.find((v) => v.id === 'innate')?.choice).toEqual(innate);
  input.beginAction({ ...innate, slotLevel: 9 });
  input.key('BracketRight');
  expect(input.mode).toMatchObject({ kind: 'targeting', choice: innate });
  expect(input.snapshot().slotLevel).toBeUndefined();
  expect(slot(action).upcast).toBeUndefined();
  const targets = { entities: [foe.id] };
  for (const slotLevel of [2, 9]) {
    const forged = { ...innate, slotLevel };
    expect(validateAction(state, hero.id, action, targets, forged, session.content).ok).toBe(false);
    expect(effectiveAction(def, forged, hero).outcomes).toEqual(def.outcomes);
    expect(session.send({ t: 'useAction', actor: hero.id, targets, ...forged }).ok).toBe(false);
  }
  expect(validateAction(state, hero.id, action, targets, { ...innate, slotLevel: 1 }, session.content).ok).toBe(true);
  slots.byLevel.fill(0);
  slots.current = 0;
  session.debug.load(state);
  expect(slot(action)).toMatchObject({ enabled: true, choice: innate });
  input.beginAction({ action });
  input.pointerDown({ entity: foe.id }, 'left');
  expect(session.getState().entities.hero?.resources.innate_rayOfSickness?.current).toBe(0);
});

it.each([
  ['fighter', 'battleMaster', 'knowYourEnemy', 'knowYourEnemy', 'superiorityDie'],
  ['fighter', 'psiWarrior', 'telekineticMaster', 'telekineticMaster', 'repeat'],
  ['fighter', 'psiWarrior', 'psiPoweredLeap', 'psiLeapFree', 'die'],
  ['bard', 'glamour', 'mantleOfMajesty', 'mantleOfMajesty', 'slot4'],
  ['sorcerer', 'aberrant', 'warpingImplosion', 'warpingImplosion', 'repeat'],
  ['sorcerer', 'clockwork', 'clockworkCavalcade', 'clockworkCavalcade', 'repeat'],
  ['sorcerer', 'draconic', 'dragonCompanion', 'dragonCompanion', 'slot'],
  ['wizard', 'illusionist', 'phantasmalBeast', 'phantasmalBeastFree', 'slot'],
  ['wizard', 'illusionist', 'phantasmalFey', 'phantasmalFeyFree', 'slot'],
])('%s %s uses an affordable repeat of %s after the free charge', (cls, subclassId, action, resource, variant) => {
  const { state, session, hero, input, slot } = battle(createDefaultDraft(cls, bundle, { level: 18, subclassId }));
  expect(slot(action).enabled).toBe(true);
  expect(slot(action).upcast).toBeUndefined();
  const pool = hero.resources[resource];
  expect.assert(pool);
  pool.current = 0;
  if (action === 'mantleOfMajesty' && hero.resources.spellSlot?.byLevel) hero.resources.spellSlot.byLevel[2] = 0;
  session.debug.load(state);
  expect(slot(action)).toMatchObject({ enabled: true, choice: { variant } });
  input.beginAction({ action });
  expect(input.snapshot().variant).toBe(variant);
  if (variant === 'repeat') expect(input.snapshot().variants).toBeUndefined();
  if (variant === 'slot') expect(input.snapshot().upcast?.length).toBeGreaterThan(0);
});

it.each([
  [9, 'ankylosaurus', 'ankylosaurusTail'],
  [12, 'elephant', 'elephantGore'],
  [15, 'giantCrocodile', 'giantCrocodileBite'],
  [18, 'mammoth', 'mammothGore'],
] as const)('unlocks the Moon form %s at the correct druid level', (level, variant, attack) => {
  for (const [subclassId, lv] of [
    ['moon', level - 1],
    ['land', 20],
    ['moon', level],
  ] as const) {
    const { hero, session, slot, input, state } = battle(
      createDefaultDraft('druid', bundle, { level: lv, subclassId }),
    );
    const action = 'wildShape';
    const allowed = lv === level && subclassId === 'moon';
    expect(slot(action).variants?.some((v) => v.id === variant) ?? false).toBe(allowed);
    expect(validateAction(state, hero.id, action, {}, { variant }, session.content).ok).toBe(allowed);
    if (!allowed) continue;
    expect(slot(action).choice.variant).toBe(variant);
    input.beginAction({ action });
    expect(input.confirmTargeting?.()).toBe(true);
    expect(slot(attack).enabled).toBe(true);
    expect(session.getState().entities.hero?.hp.temp).toBe(3 * level);
  }
});

it('offers a full remaining healing pool, plus only learned restoration choices', () => {
  const { session, hero, state, slot, input } = battle(createDefaultDraft('paladin', bundle, { level: 20 }));
  const pool = hero.resources.layOnHands;
  expect.assert(pool);
  pool.current = 73;
  hero.hp.current = 1;
  session.debug.load(state);
  const variants = slot('layOnHands').variants;
  expect(variants?.map((v) => v.id)).toContain('stunned');
  const all = variants?.find((v) => v.id === 'all');
  expect.assert(all);
  input.beginAction(all.choice);
  input.pointerDown({ entity: hero.id }, 'left');
  const after = session.getState().entities.hero;
  expect(after?.hp.current).toBe(74);
  expect(after?.resources.layOnHands?.current).toBe(0);
});

it('lets Steel Wind Strike land at a selected point or confirm without teleporting', () => {
  for (const teleport of [false, true]) {
    const { state, hero, foe, session, input, slot } = battle(createDefaultDraft('wizard', bundle, { level: 11 }));
    hero.actions.push('steelWindStrike');
    foe.hp = { current: 200, max: 200, temp: 0 };
    session.debug.load(state);
    const point = { ...foe.pos, z: foe.pos.z - 1.5 };
    input.beginAction(slot('steelWindStrike').choice);
    input.pointerDown({ entity: foe.id }, 'left');
    expect(input.snapshot().canConfirm).toBe(true);
    input.pointerDown({ point: hero.pos }, 'left');
    expect(input.mode.kind).toBe('targeting');
    if (teleport) input.pointerDown({ point }, 'left');
    else expect(input.confirmTargeting?.()).toBe(true);
    expect(input.mode.kind).toBe('select');
    expect(session.getState().entities.hero?.pos).toEqual(teleport ? point : hero.pos);
  }
});

it('keeps combat-only miracles out of exploration and exposes both Slow targeting modes', () => {
  const { state, hero, session, slot, input } = battle(createDefaultDraft('cleric', bundle, { level: 20 }));
  hero.actions.push('slow', 'summonFey');
  session.debug.load(state);
  expect(slot('divineIntervention').variants?.map((v) => v.id)).not.toContain('commune');
  expect(slot('divineIntervention').variants?.map((v) => v.id)).not.toContain('prayerOfHealing');
  expect(slot('summonFey').variants).toBeUndefined();
  expect(slot('slow').variants?.map((v) => v.id)).toEqual(['cube', 'select']);
  input.beginAction(slot('slow').choice);
  expect(input.mode).toMatchObject({ kind: 'targeting', targeting: 'area' });
  session.debug.load({ ...state, combat: undefined, mode: 'exploration' });
  expect(slot('greaterDivineIntervention').variants?.some((v) => v.id.startsWith('wishResist_'))).toBe(false);
});

it('shows Search as common utility, distinguishes item actions and reads defenses without a full sheet', () => {
  const { session, state, hero, slot } = battle();
  state.items.tonic = { id: 'tonic', defId: 'potionOfHealing' };
  hero.inventory.push('tonic');
  session.debug.load(state);
  const { vm } = session;
  expect(vm.hotbar(hero.id).tabs.find((t) => t.id === 'common')?.slots).toContainEqual(
    expect.objectContaining({ id: 'search', tier: 'utility' }),
  );
  expect(vm.defenses(hero.id)).toEqual(vm.characterSheet(hero.id)?.defenses);
  expect(vm.defenses('nonexistent')).toEqual([]);
  const thrown = slot('throwPotion');
  expect(thrown.icon).not.toBe(slot('drinkPotion').icon);
  expect(vm.tooltip(thrown.tooltip)).toMatchObject({
    icon: 'throw-potion',
    title: { key: bundle.actions.throwPotion?.name },
  });
  expect(thrown).toMatchObject({ range: 9, aoe: { size: 1.5 }, economy: 'action' });
});

it('localizes damage, effect and entity options without changing their command IDs', () => {
  const { session, hero, foe } = battle();
  for (const [reaction, options] of [
    ['boonOfFate', ['add', 'subtract']],
    ['openHandTechnique', ['addle', 'push', 'topple']],
    ['cunningStrike', ['cunningStrikePoison', 'cunningStrikeWithdraw', 'cunningStrikeDaze']],
    ['deflectRedirect', [foe.id]],
    ['energyRedirection', [`fire:${foe.id}`]],
  ] as const) {
    const vm = session.vm.reactionPrompt({
      id: 'test',
      who: hero.id,
      reaction,
      options: [...options],
      window: 'onHit',
      trigger: {},
    });
    expect.assert(vm);
    expect(vm.options.map((o) => o.value)).toEqual(options);
    for (const lang of ['ru', 'en'] as const) {
      const resolve = (label: UiText): string => {
        if ('text' in label) return label.text;
        const text = session.content.loc[lang][label.key];
        expect.assert(text, label.key);
        return text.replace(/\{(\w+)\}/g, (_, key) => {
          const param = label.params?.[key];
          return typeof param === 'object' ? resolve(param) : String(param);
        });
      };
      expect(resolve(vm.optionLabel)).not.toMatch(/Круг|Spell level/);
      for (const option of vm.options) expect(resolve(option.label)).not.toContain(option.value);
    }
  }
});

it('describes actual summon, radius, ward, and temporary HP upcasts', () => {
  for (const id of [
    'aid',
    'falseLife',
    'armorOfAgathys',
    'globeOfInvulnerability',
    'iceKnife',
    'hungerOfHadar',
    'huntersMark',
    'scatter',
    'spikeGrowth',
    'powerWordStun',
    'confusion',
    'fogCloud',
    'summonBeast',
    'summonFey',
    'summonUndead',
    'summonAberration',
    'summonConstruct',
    'summonElemental',
    'summonDragon',
    'summonCelestial',
    'summonFiend',
    'giantInsect',
    'phantasmalBeast',
    'phantasmalFey',
  ]) {
    const def = bundle.actions[id];
    expect.assert(def?.spell, id);
    expect(upcastDeltaText(def, def.spell.level + 1, bundle), id).toBeDefined();
  }
});

it('previews a blocked cast as invalid and never commits through the courtyard wall', () => {
  const { session, input, slot, foe, state } = battle();
  foe.pos = { x: 7.25, y: 0, z: 1.25 };
  session.debug.load(state);
  input.beginAction(slot('fireball').choice);
  const pick = { entity: foe.id, point: { ...foe.pos, x: foe.pos.x + 1 } };
  input.pointerMove(pick);
  expect(input.overlay.aoe).toMatchObject({ origin: foe.pos, size: 6, valid: false });
  expect(input.overlay.highlights).toContainEqual({ entity: foe.id, kind: 'invalid' });
  expect(session.vm.hoverInfo()?.warnings).toContainEqual(expect.objectContaining({ kind: 'noLineOfSight' }));
  input.pointerDown(pick, 'left');
  expect(input.mode.kind).toBe('targeting');
});

it('hides unlearned class options without hiding spent ones', () => {
  const { session, state, hero, slot, input } = battle(createArchetypeDraft('classPaladin', bundle, { level: 5 }));
  const pool = hero.resources.layOnHands;
  expect.assert(pool);
  pool.current = 2;
  session.debug.load(state);
  const lay = slot('layOnHands');
  expect(lay.choice.variant).toBe('hp1');
  expect(lay.variants?.map((v) => v.id)).not.toContain('stunned');
  expect(lay.variants).toContainEqual(expect.objectContaining({ id: 'hp5', enabled: false }));
  input.beginAction(lay.choice);
  expect(input.snapshot().variants).toEqual(lay.variants);
});

it('offers only learned Sorcerer conversion circles, retaining depleted circles', () => {
  const { session, state, hero, slot } = battle(createArchetypeDraft('classSorcerer', bundle, { level: 5 }));
  const pool = hero.resources.spellSlot;
  expect.assert(pool?.byLevel);
  pool.byLevel[2] = 0;
  session.debug.load(state);
  for (const action of ['convertSlot', 'createSlot']) {
    expect(slot(action).variants?.map((v) => v.id)).toEqual(['slot1', 'slot2', 'slot3']);
  }
});

it('applies Eldritch Spear automatically without a redundant picker', () => {
  const { session, state, hero, slot } = battle(createArchetypeDraft('classWarlock', bundle, { level: 5 }));
  hero.features = hero.features.filter((id) => id !== 'eldritchSpear' && id !== 'spellSniper');
  session.debug.load(state);
  expect(slot('eldritchBlast').variants).toBeUndefined();
  hero.features.push('eldritchSpear');
  session.debug.load(state);
  expect(slot('eldritchBlast').variants).toBeUndefined();
  expect(slot('eldritchBlast').range).toBe(81);
  hero.features.push('spellSniper');
  session.debug.load(state);
  expect(slot('eldritchBlast').range).toBe(99);
});
