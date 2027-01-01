import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, newTurnState, rollDice, validateAction } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  applyTowerPostBattle,
  buildBattleScenario,
  type CharacterDraft,
  chooseTowerShrine,
  createArchetypeDraft,
  createDefaultDraft,
  createTowerBattleSession,
  createTowerRun,
  evaluateDraftBuild,
  loadTowerArchive,
  MAGIC_ITEM_OPTIONS,
  magicItemError,
  relicKey,
  SUPERIOR,
  validateCharacterDraft,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);
function battle(draft: CharacterDraft) {
  const scenario = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'pve',
    seed: 'relics',
    preset: 'sakura',
    alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
    beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
  });
  const { state, content } = scenario;
  const hero = state.entities.hero;
  expect.assert(hero && state.combat);
  state.combat.turn = newTurnState(state, hero.id, content);
  return { ...scenario, hero };
}

describe('Academy relics', () => {
  it.each([1, 3, 5, 6, 7])('restores spent Pact slots only up to circle III at level %i', (level) => {
    const { hero, state, content, map } = battle({
      ...createDefaultDraft('warlock', bundle, { level }),
      magicItems: ['pearlOfPower'],
    });
    const pearl = hero.inventory
      .map((id) => state.items[id])
      .find((item) => item?.defId.startsWith('relic:pearlOfPower:'));
    const slots = hero.resources.spellSlot;
    expect.assert(pearl && slots?.byLevel);
    const action = content.items[pearl.defId]?.use?.action;
    expect.assert(action);
    const usable = () => validateAction(state, hero.id, action, {}, { itemId: pearl.id }, content, map).ok;
    expect(usable()).toBe(false);
    const full = structuredClone(slots);
    slots.current--;
    slots.byLevel[slots.byLevel.length - 1] = slots.current;
    expect(usable()).toBe(level <= 6);
    if (level > 6) return;
    const result = applyCommand(
      state,
      { t: 'useAction', actor: hero.id, action, itemId: pearl.id, targets: {} },
      content,
      map,
    );
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    expect(result.state.entities.hero?.resources.spellSlot).toEqual(full);
    expect(result.state.items[pearl.id]?.charges).toBe(0);
  });
});

describe('Healing potions and scrolls', () => {
  it.each([
    ['potionOfHealing', '2d4+2', 'Зелье лечения', 'Potion of Healing'],
    ['potionOfGreaterHealing', '4d4+4', 'Большое зелье лечения', 'Potion of Greater Healing'],
    [SUPERIOR, '8d4+8', 'Превосходное зелье лечения', 'Potion of Superior Healing'],
    ['potionOfSupremeHealing', '10d4+20', 'Высшее зелье лечения', 'Potion of Supreme Healing'],
  ] as const)('uses the %s formula for both actions and locales, consuming only one copy', (id, dice, ru, en) => {
    const { state, hero, content, map } = battle({
      ...createDefaultDraft('fighter', bundle, { level: 12 }),
      magicItems: [id, id],
    });
    const item = content.items[relicKey(id)];
    const copies = hero.inventory.filter((key) => state.items[key]?.defId === item?.id);
    expect(copies).toHaveLength(2);
    const itemId = copies[0];
    expect.assert(item?.use && itemId);
    expect(content.loc.ru[item.name]).toBe(ru);
    expect(content.loc.en[item.name]).toBe(en);
    const drink = content.actions[item.use.action];
    const thrown = content.actions[item.use.altActions?.[0] ?? ''];
    expect.assert(drink && thrown);
    expect(drink.name).toBe(item.name);
    expect(drink.economy).toBe('bonus');
    expect(thrown.economy).toBe('action');
    expect(thrown.targeting).toEqual(content.actions.throwPotion?.targeting);
    hero.hp.current = 1;
    const expectedHeal = rollDice(structuredClone(state.rng), dice).total;
    for (const action of [drink, thrown]) {
      expect(content.loc.en[action.description]).toContain(dice);
      expect(content.loc.ru[action.description]).toContain(dice);
      expect(action.outcomes.always).toEqual([{ e: 'heal', amount: { dice } }]);
      const targets = action === drink ? { entities: [hero.id] } : { point: hero.pos };
      const result = applyCommand(
        state,
        { t: 'useAction', actor: hero.id, action: action.id, itemId, targets },
        content,
        map,
      );
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      expect(result.state.entities.hero?.hp.current).toBe(1 + expectedHeal);
      expect(result.state.items[itemId]).toBeUndefined();
      expect(result.state.entities.hero?.inventory).toContain(copies[1]);
    }
  });
  it('labels scrolls separately from Magic Missile and caps all consumable copies without stacking gear', () => {
    const { content } = battle({
      ...createDefaultDraft('fighter', bundle),
      magicItems: ['spellScroll', 'spellScroll'],
    });
    const scroll = content.items[relicKey('spellScroll')];
    expect.assert(scroll);
    expect(content.loc.en[scroll.name]).toBe('Spell Scroll');
    expect(content.loc.ru[scroll.name]).toBe('Свиток заклинания');
    expect(content.loc.en[scroll.description]).toContain('Magic Missile');
    expect(magicItemError(Array(MAGIC_ITEM_OPTIONS.length + 1).fill(SUPERIOR))).toBe('invalid');
    expect(magicItemError(['wandOfMagicMissiles', 'wandOfMagicMissiles'])).toBe('conflict');
  });
});

describe('Spire carry-over', () => {
  it('keeps a looted second superior potion through save, reload, use and a floor transition', () => {
    const draft = { ...createDefaultDraft('fighter', bundle, { level: 12 }), magicItems: [SUPERIOR] };
    const run = createTowerRun({ party: [draft], seed: 'starglass', startLevel: 12 }, bundle);
    run.floor = 4;
    const session = createTowerBattleSession(run, bundle, { autoAi: false, scout: true });
    const initial = structuredClone(session.getState());
    const chest = session.map.def.props.find((prop) => prop.kind === 'spireChest');
    const hero = initial.entities.spire_0;
    expect.assert(chest && hero);
    hero.pos = { ...chest.pos, x: chest.pos.x + 1 };
    session.debug.load(initial);
    const loot = session.send({ t: 'interact', actor: hero.id, verb: 'loot', target: { prop: chest.id } });
    if (!loot.ok) throw Error(JSON.stringify(loot.reasons));
    const won = applyTowerPostBattle(run, { state: loot.state, result: 'victory', turns: 1 });
    session.dispose();
    expect(won.party[0]?.draft.magicItems).toEqual([SUPERIOR, SUPERIOR]);
    const archive = loadTowerArchive(bundle, {
      getItem: () => JSON.stringify({ version: 1, active: won }),
      setItem: () => {},
    });
    expect.assert(archive.active);
    const next = chooseTowerShrine({ ...archive.active, phase: 'shrine' }, 'rest', bundle);
    const floor = createTowerBattleSession(next, bundle, { autoAi: false, scout: true });
    const item = floor.content.items[relicKey(SUPERIOR)];
    expect.assert(item?.use);
    expect(floor.content.loc.ru[item.name]).toBe('Превосходное зелье лечения');
    const slots = floor.vm
      .hotbar(hero.id)
      .tabs.flatMap((t) => t.slots)
      .filter((slot) => slot.choice.action.startsWith(item.id));
    expect(slots.map((slot) => slot.uses?.current)).toEqual([2, 2]);
    const thrown = slots.find((slot) => slot.choice.action === item.use?.altActions?.[0]);
    expect.assert(thrown);
    expect(thrown.icon).toBe(floor.content.actions.throwPotion?.icon);
    expect(thrown.name).not.toEqual({ key: item.name });
    expect(floor.vm.tooltip(thrown.tooltip)).toMatchObject({ title: thrown.name, icon: thrown.icon });
    const itemId = slots[0]?.choice.itemId;
    expect.assert(itemId);
    const used = floor.send({
      t: 'useAction',
      actor: hero.id,
      action: item.use.action,
      itemId,
      targets: { entities: [hero.id] },
    });
    if (!used.ok) throw Error(JSON.stringify(used.reasons));
    const after = applyTowerPostBattle(next, { state: used.state, result: 'victory', turns: 2 });
    floor.dispose();
    expect(after.party[0]?.draft.magicItems).toEqual([SUPERIOR]);
    expect(bundle.items[relicKey(SUPERIOR)]).toBeUndefined();
  });
  it.each([6, 7, 8, 13, 14])('clears only temporary consequences when crossing a cycle after floor %i', (floor) => {
    const draft = createDefaultDraft('wizard', bundle, { level: 20 });
    const run = createTowerRun({ party: [draft], seed: 'cycle', startLevel: 20 }, bundle);
    const hero = run.party[0];
    expect.assert(hero);
    hero.wishLost = true;
    hero.wishStress = { strengthDays: 6, backlash: true };
    hero.divineInterventionCooldown = 5;
    const next = chooseTowerShrine({ ...run, floor, phase: 'shrine' }, 'brew', bundle);
    expect(next.party[0]?.wishLost).toBe(true);
    expect(next.party[0]?.wishStress).toEqual(floor % 7 ? hero.wishStress : undefined);
    expect(next.party[0]?.divineInterventionCooldown).toBe(floor % 7 ? 5 : undefined);
    expect(hero.wishStress.backlash).toBe(true);
  });
});

describe('Build Advisor', () => {
  it.each([
    ['paladin', 'rapier', 'dex'],
    ['ranger', 'longsword', 'str'],
  ] as const)('recognizes the alternative weapon stat for %s', (classId, mainHand, primary) => {
    const draft = createDefaultDraft(classId, bundle, { level: 3, backgroundId: 'soldier' });
    draft.equipment = { mainHand };
    const { str, dex } = draft.baseAbilities;
    draft.baseAbilities = { ...draft.baseAbilities, str: dex, dex: str };
    draft.backgroundBonuses = { [primary]: 2, con: 1 };
    expect(validateCharacterDraft(draft, bundle).errors).toEqual([]);
    const analysis = evaluateDraftBuild(bundle, draft);
    expect(analysis.primary).toBe(primary);
    expect(analysis.warnings.map((w) => w.code)).not.toContain('lowPrimary');
  });
  it('checks the actual IX Arcanum selection from level 17 and uses the canonical RU blast name', () => {
    const draft = createArchetypeDraft('classWarlock', bundle, { level: 17 });
    const missing = (d: CharacterDraft) =>
      evaluateDraftBuild(bundle, d).warnings.some((w) => w.code === 'missingNinth');
    expect(missing(draft)).toBe(false);
    expect(evaluateDraftBuild(bundle, draft).synergies.find((hint) => hint.code === 'blast')?.message).toContain(
      'Потустороннего разряда',
    );
    delete draft.mysticArcanum?.[9];
    expect(missing(draft)).toBe(true);
    expect(missing(createArchetypeDraft('classWarlock', bundle, { level: 16 }))).toBe(false);
  });
});
