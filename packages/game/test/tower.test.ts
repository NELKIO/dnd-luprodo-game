import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { type GameState, newTurnState, queries, validateAction } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { validateBattleConfig } from '../src/battle/config';
import { createArchetypeDraft, PRESET_ACADEMY_HEROES } from '../src/creator/builder';
import {
  ASCENT_LEVELS,
  advanceTowerHero,
  applyTowerPostBattle,
  buildFloorBattleConfig,
  chooseTowerBoon,
  chooseTowerShrine,
  continueAboveSpire,
  createTowerBattleSession,
  createTowerRun,
  generateTowerFloor,
  loadTowerArchive,
  POTION,
  retireTowerRun,
  saveTowerArchive,
  TOWER_BOONS,
  TOWER_FLOORS,
  type TowerBoonId,
  type TowerRunState,
  towerBattleResult,
  towerBoonChoices,
  updateTowerArchive,
} from '../src/tower';

const content = loadBundle(STAGE0_PACKS);
const party = (['vanguard', 'arcaneEvoker', 'sunCleric', 'shadowblade'] as const).map((id) =>
  createArchetypeDraft(id, content, { level: 3 }),
);
function start(seed = 'spire', size = 2, startLevel: 'ascending' | number = 'ascending') {
  return createTowerRun({ party: party.slice(0, size), seed, runId: 'test', startLevel }, content);
}
function snapshot(run: TowerRunState) {
  const session = createTowerBattleSession(run, content, { autoAi: false });
  const state = structuredClone(session.getState());
  expect(state.mode).toBe('combat');
  expect(state.party.members).toHaveLength(run.party.length);
  expect(state.combat?.order.length).toBeGreaterThan(run.party.length);
  session.dispose();
  return state;
}
function win(run: TowerRunState, state: GameState) {
  return applyTowerPostBattle(run, { result: 'victory', state, turns: 9 });
}
function pick(run: TowerRunState, skip: TowerBoonId[] = []) {
  const offers = towerBoonChoices(run);
  expect(new Set(offers).size).toBe(3);
  const id = offers.find((id) => !skip.includes(id)) ?? offers[0];
  if (!id) throw new Error('missing boon');
  return chooseTowerBoon(run, id, content);
}
function offer(run: TowerRunState, id: TowerBoonId) {
  for (let n = 0; n < 1000; n++) {
    const next = { ...run, seed: `offer:${n}`, phase: 'boon' as const };
    if (towerBoonChoices(next).includes(id)) return chooseTowerBoon(next, id, content);
  }
  throw new Error(`Missing ${id}`);
}
function memory() {
  let value: string | null = null;
  return {
    getItem: () => value,
    setItem: (_key: string, v: string) => {
      value = v;
    },
  };
}

function reload(active: TowerRunState) {
  const store = memory();
  expect(saveTowerArchive({ active, records: [] }, store)).toBe(true);
  return loadTowerArchive(content, store).active;
}

describe('Academy spire', () => {
  it('keeps permanent Wish loss after the IX slot is restored and the archive reloaded', () => {
    const draft = createArchetypeDraft('classWizard', content, { level: 20 });
    for (const key of ['spells', 'preparedSpells'] as const)
      draft[key] = (draft[key] ?? []).map((id) => (id === 'timeStop' ? 'wish' : id));
    const run = createTowerRun({ party: [draft], seed: 'tw4', startLevel: 20 }, content);
    const battle = createTowerBattleSession(run, content, { autoAi: false });
    const cast = battle.send({
      t: 'useAction',
      actor: 'spire_0',
      action: 'wish',
      variant: 'restore',
      slotLevel: 9,
      targets: {},
    });
    if (!cast.ok) throw Error(JSON.stringify(cast.reasons));
    const stress = { backlash: true, strengthDays: 7 };
    expect(cast.state.entities.spire_0).toMatchObject({ wishLost: true, wishStress: stress });
    const next = reload(chooseTowerShrine(offer(win(run, cast.state), 'aegis'), 'ritual', content));
    battle.dispose();
    if (!next) throw Error('archive lost');
    const floor = createTowerBattleSession(next, content, { autoAi: false });
    const state = structuredClone(floor.getState());
    const actor = state.entities.spire_0;
    if (!actor || !state.combat) throw Error('missing wizard');
    expect(actor).toMatchObject({ wishLost: true, wishStress: stress });
    expect(actor.resources.spellSlot?.byLevel?.[8]).toBe(1);
    state.combat.index = state.combat.order.findIndex((x) => x.entityId === actor.id);
    state.combat.turn = newTurnState(state, actor.id, floor.content);
    const canWish = () =>
      validateAction(state, actor.id, 'wish', {}, { variant: 'restore', slotLevel: 9 }, floor.content, floor.map).ok;
    expect(canWish()).toBe(false);
    delete actor.wishLost;
    expect(canWish()).toBe(true);
    floor.dispose();
  });
  it.each(['rest', 'brew', 'ritual'] as const)(
    'preserves a spent Pearl and consequences through %s, leveling and v1 migration',
    (choice) => {
      const draft = createArchetypeDraft('classCleric', content, { level: 3 });
      draft.magicItems = ['pearlOfPower'];
      const run = createTowerRun({ party: [draft], seed: 'pearl' }, content);
      const battle = createTowerBattleSession(run, content, { autoAi: false });
      const state = structuredClone(battle.getState());
      const c = state.entities.spire_0;
      const pearl = Object.values(state.items).find((i) => i.defId.startsWith('relic:pearlOfPower:'));
      const pool = c?.resources.spellSlot;
      if (!state.combat || !c || !pearl || !pool?.byLevel) throw Error('missing pearl');
      pool.byLevel[0] = (pool.byLevel[0] ?? 0) - 2;
      pool.current -= 2;
      state.combat.index = state.combat.order.findIndex((x) => x.entityId === c.id);
      state.combat.turn = newTurnState(state, c.id, battle.content);
      battle.debug.load(state);
      const used = battle.send({
        t: 'useAction',
        actor: c.id,
        action: String(pearl.defId),
        itemId: pearl.id,
        targets: {},
      });
      if (!used.ok) throw Error(JSON.stringify(used.reasons));
      expect(used.state.items[pearl.id]?.charges).toBe(0);
      const actor = used.state.entities[c.id];
      if (!actor) throw Error('missing hero');
      actor.divineInterventionCooldown = 5;
      actor.wishLost = true;
      actor.wishStress = { backlash: true, strengthDays: 6 };
      const won = win(run, used.state);
      battle.dispose();
      const h = won.party[0];
      if (!h) throw Error('missing hero');
      expect(h.charges).toEqual({ 'relic:pearlOfPower': 0 });
      h.charges = { [pearl.defId]: 0 };
      const saved = reload(won);
      if (!saved) throw Error('archive lost');
      expect(saved.party[0]?.charges).toEqual({ 'relic:pearlOfPower': 0 });
      const ready = reload(chooseTowerShrine(offer(saved, 'aegis'), choice, content));
      if (!ready) throw Error('floor lost');
      const next = snapshot(ready);
      const item = Object.values(next.items).find((i) => i.defId.startsWith('relic:pearlOfPower:'));
      expect(item?.defId).not.toBe(pearl.defId);
      expect(item?.charges).toBe(0);
      expect(next.entities[c.id]).toMatchObject({
        wishLost: true,
        wishStress: actor.wishStress,
        divineInterventionCooldown: 5,
      });
    },
  );
  it('round-trips an actual created slot, spent points and heart HP after leveling', () => {
    const draft = createArchetypeDraft('classSorcerer', content, { level: 3 });
    const run = createTowerRun({ party: [draft], seed: 'create-slot' }, content);
    const battle = createTowerBattleSession(run, content, { autoAi: false });
    const state = structuredClone(battle.getState());
    if (!state.combat) throw Error('missing combat');
    const actor = 'spire_0';
    state.combat.index = state.combat.order.findIndex((x) => x.entityId === actor);
    state.combat.turn = newTurnState(state, actor, battle.content);
    battle.debug.load(state);
    const created = battle.send({ t: 'useAction', actor, action: 'createSlot', variant: 'slot1', targets: {} });
    if (!created.ok) throw Error(JSON.stringify(created.reasons));
    const ready = chooseTowerShrine(offer(win(run, created.state), 'heart'), 'brew', content);
    battle.dispose();
    expect(reload(ready)).toEqual(ready);
    const h = ready.party[0];
    expect(h?.resources.spellSlot?.createdSlots).toEqual([1, 0, 0]);
    const points = h?.resources.sorceryPoints;
    if (!points) throw Error('missing points');
    expect(points.current).toBe(points.max - 2);
    points.max++;
    expect(reload(ready)).toBeNull();
  });
  it('rejects forged HP, missing or extra resources, capacities, charges and invalid consequences', () => {
    const draft = createArchetypeDraft('classWizard', content, { level: 20 });
    draft.magicItems = ['wandOfMagicMissiles'];
    const run = createTowerRun({ party: [draft], seed: 'archive', startLevel: 20 }, content);
    const h = run.party[0];
    if (!h) throw Error('missing wizard');
    h.charges = { 'relic:wandOfMagicMissiles': 2 };
    expect(reload(run)).toEqual(run);
    const resources = { ...h.resources };
    delete resources.spellSlot;
    for (const patch of [
      { hp: 999999, maxHp: 999999 },
      { resources },
      { resources: {} },
      { resources: { ...h.resources, fake: { current: 1, max: 1 } } },
      { charges: { 'relic:wandOfMagicMissiles': 8 } },
      { charges: { 'relic:pearlOfPower': 1 } },
      { wishLost: 1 },
      { wishStress: { backlash: true, strengthDays: 9 } },
      { divineInterventionCooldown: -1 },
    ])
      expect(reload({ ...run, party: [{ ...h, ...patch } as typeof h] }), JSON.stringify(patch)).toBeNull();
  });
  it('replays the same arena, AI lineup, initiative and rewards without touching the run or roster', () => {
    const a = start('лёд', 4);
    const b = start('лёд', 4);
    const original = structuredClone(a);
    expect(buildFloorBattleConfig(a, content)).toEqual(buildFloorBattleConfig(b, content));
    const first = snapshot(a);
    expect(snapshot(b)).toEqual(first);
    expect(towerBoonChoices(win(a, first))).toEqual(towerBoonChoices(win(b, first)));
    expect(a).toEqual(original);
    const plans = (r: TowerRunState) =>
      Array.from({ length: 10 }, (_, i) => generateTowerFloor(r, content, i + 1).foes);
    expect(plans(a)).not.toEqual(plans(start('огонь', 4)));
    expect(party[0]?.level).toBe(3);
  });
  it('observes an actual combatEnded event in a live session and settles it exactly once', () => {
    const run = start('spire-e2e', 1);
    const battle = createTowerBattleSession(run, content, { autoAi: false });
    const state = structuredClone(battle.getState());
    expect(state.mapId).toBe('spire_crucible_spire-e2e_f1');
    expect(state.rng.seed).toBe('spire-e2e:spire:1');
    if (!state.combat || !state.entities.guard_0) throw new Error('incomplete setup');
    state.combat.index = state.combat.order.findIndex((c) => c.entityId === 'spire_0');
    state.combat.turn.actorId = 'spire_0';
    state.entities.guard_0.hp.current = 0;
    state.entities.guard_0.life.state = 'dead';
    battle.debug.load(state);
    expect(towerBattleResult(battle)).toBeUndefined();
    const completed: TowerRunState[] = [];
    battle.onEvents(() => {
      const result = towerBattleResult(battle);
      if (result) completed.push(applyTowerPostBattle(run, result));
    });
    expect(battle.send({ t: 'endTurn', actor: 'spire_0' }).ok).toBe(true);
    expect(completed.map((r) => r.phase)).toEqual(['boon']);
    expect(battle.getState().mode).toBe('ended');
    battle.dispose();
  });
  it('does not duplicate superior potions or reset wand charges between floors', () => {
    const run = start('alchemy', 1, 5);
    const h = run.party[0];
    if (!h) throw new Error('no hero');
    h.draft.magicItems = ['wandOfMagicMissiles'];
    const ready = chooseTowerShrine(offer(run, 'panacea'), 'rest', content);
    const state = snapshot(ready);
    const actor = state.entities.spire_0;
    const wand = Object.values(state.items).find((it) => it.defId === 'relic:wandOfMagicMissiles');
    const potion = Object.values(state.items).find((it) => it.defId === 'relic:potionOfSuperiorHealing');
    if (!actor || !potion || !wand) throw new Error('missing relics');
    actor.inventory = actor.inventory.filter((id) => id !== potion.id);
    wand.charges = 2;
    const next = chooseTowerShrine(offer(win(ready, state), 'aegis'), 'rest', content);
    const after = Object.values(snapshot(next).items);
    expect(after.find((it) => it.defId === wand.defId)?.charges).toBe(2);
    expect(after.some((it) => it.defId === potion.defId)).toBe(false);
    expect(content.items[potion.defId]).toBeUndefined();
  });
  it('scales encounters for solo and iron runs, and repeats laws beyond the summit without exhausting the boon deck', () => {
    const solo = start('iron', 1, 3);
    const iron = { ...solo, difficulty: 'iron' as const };
    const encounter = generateTowerFloor(iron, content);
    expect(encounter.foes.length).toBeGreaterThan(generateTowerFloor(solo, content).foes.length);
    expect(encounter.law).toBe('ambush');
    expect(generateTowerFloor(solo, content, 7).foes[0]?.templateId).toBe('eclipseArchmage');
    expect(generateTowerFloor(iron, content, 70).law).toBe('sovereign');
    const far = { ...iron, floor: 70, phase: 'boon' as const, boons: Object.keys(TOWER_BOONS) as TowerBoonId[] };
    const hero = far.party[0];
    if (!hero) throw new Error('no hero');
    // The synthetic completed deck includes wisdom, crown and one heart.
    advanceTowerHero(hero, 3, content);
    hero.maxHp += 8;
    hero.hp += 8;
    hero.draft.consumables = Array(20).fill(POTION);
    hero.draft.magicItems = ['potionOfSuperiorHealing'];
    expect(towerBoonChoices(far).sort()).toEqual(['heart', 'valor', 'ward']);
    const store = memory();
    const archived = updateTowerArchive({ active: null, records: [] }, far);
    saveTowerArchive(archived, store);
    const loaded = loadTowerArchive(content, store).active;
    if (!loaded) throw new Error('save lost');
    expect(towerBoonChoices(loaded)).toEqual(towerBoonChoices(far));
    const shrine = chooseTowerBoon(loaded, 'heart', content);
    expect(() => chooseTowerShrine(shrine, 'brew', content)).toThrow();
    expect(() => chooseTowerShrine(shrine, 'ritual', content)).toThrow();
    expect(chooseTowerShrine(shrine, 'rest', content).floor).toBe(71);
  });
  it('validates setup, transitions and one-shot results', () => {
    expect(() => start('', 1)).toThrow();
    expect(() => start('x', 0)).toThrow();
    expect(start('x', 1, 18).party[0]?.draft.level).toBe(18);
    expect(start('x', 1, 20).party[0]?.draft.level).toBe(20);
    expect(() => start('x', 1, 21)).toThrow();
    expect(() => start('x', 1, 2)).toThrow();
    expect(() => createTowerRun({ party: [...party, ...party], seed: '5' }, content)).toThrow();
    const run = start();
    expect(() => chooseTowerBoon(run, 'heart', content)).toThrow();
    expect(() => chooseTowerShrine(run, 'brew', content)).toThrow();
    expect(() => continueAboveSpire(run)).toThrow();
    const state = snapshot(run);
    expect(() => win({ ...run, floor: 2 }, state)).toThrow();
    expect(() => win(win(run, state), state)).toThrow();
  });
  it('carries real HP, potion instances, rest counters and slot debt over a level gain', () => {
    const run = start('cost');
    const state = snapshot(run);
    const fighter = state.entities.spire_0;
    const mage = state.entities.spire_1;
    if (!fighter?.resources.secondWind || !mage?.resources.spellSlot?.byLevel)
      throw new Error('expected hero resources');
    fighter.hp.current -= 10;
    fighter.usage = { 'shortRest|a': 1, 'longRest|b': 1, 'turn|c': 1 };
    fighter.resources.secondWind.current--;
    fighter.inventory = fighter.inventory.filter((id) => state.items[id]?.defId !== POTION);
    mage.resources.spellSlot.byLevel[0] = 0;
    mage.resources.spellSlot.current -= 4;
    const result = win(run, state);
    expect(result.party[0]?.draft.consumables).not.toContain(POTION);
    expect(result.party[0]?.hp).toBe(fighter.hp.current);
    expect(result.party[0]?.usage).toEqual({ 'shortRest|a': 1, 'longRest|b': 1 });
    expect(result.party[1]?.resources.spellSlot?.byLevel?.[0]).toBe(0);
    const next = chooseTowerShrine(
      pick(result, ['recovery', 'spring', 'phoenix', 'valor', 'wisdom', 'crown', 'elixir']),
      'brew',
      content,
    );
    const second = snapshot(next);
    const tank = second.entities.spire_0;
    expect(tank?.hp.current).toBe((tank?.hp.max ?? 0) - 10);
    expect(tank?.classes[0]?.level).toBe(5);
    expect(tank?.resources.secondWind?.current).toBe((tank?.resources.secondWind?.max ?? 0) - 1);
    expect(tank?.inventory.filter((id) => second.items[id]?.defId === POTION)).toHaveLength(2);
    expect(second.entities.spire_1?.resources.spellSlot?.byLevel).toEqual([0, 3, 2]);
    expect(run.party[0]?.draft.consumables).toContain(POTION);
  });
  it('spends hit dice via the engine, resets short limits only, restores the highest slots first', () => {
    const run = start('shrine', 2, 5);
    const state = snapshot(run);
    const f = state.entities.spire_0;
    const m = state.entities.spire_1;
    if (!f || !m?.resources.spellSlot?.byLevel) throw new Error('no heroes');
    f.usage = { 'shortRest|test': 1, 'longRest|test': 1 };
    f.hp.current = 1;
    m.resources.spellSlot.byLevel = [0, 1, 1];
    m.resources.spellSlot.current = 2;
    const shrine = offer(win(run, state), 'dawn');
    const rested = chooseTowerShrine(shrine, 'rest', content);
    expect(rested.party[0]?.hp).toBeGreaterThan(1);
    expect(rested.party[0]?.hitDiceSpent).toBeGreaterThan(0);
    expect(rested.party[0]?.usage).toEqual({ 'longRest|test': 1 });
    expect(rested).toEqual(chooseTowerShrine(shrine, 'rest', content));
    const ritual = chooseTowerShrine(shrine, 'ritual', content);
    expect(ritual.party[1]?.resources.spellSlot?.byLevel).toEqual([0, 2, 2]);
    expect(ritual.party[0]?.hp).toBe(1);
    expect(ritual.party[0]?.draft.level).toBe(5);
  });
  it('applies permanent, instant, periodic and pre-initiative relics to actual engine queries', () => {
    const run = start('powers', 2, 4);
    expect(Object.keys(TOWER_BOONS)).toHaveLength(21);
    const crown = offer(run, 'crown');
    expect(crown.party.map((h) => h.draft.level)).toEqual([6, 6]);
    expect(offer(run, 'heart').party[0]?.maxHp).toBe((run.party[0]?.maxHp ?? 0) + 8);
    const base = createTowerBattleSession(run, content, { autoAi: false });
    const enhanced = createTowerBattleSession(
      { ...run, boons: ['dawn', 'ward', 'aegis', 'boots', 'blessing', 'bastion'] },
      content,
      { autoAi: false },
    );
    const id = 'spire_0';
    const a = base.getState(),
      b = enhanced.getState();
    expect(queries.ac(b, id, enhanced.content)).toBe(queries.ac(a, id, base.content) + 3);
    expect(queries.speed(b, id, enhanced.content)).toBe(queries.speed(a, id, base.content) + 3);
    const init = (s: GameState) => s.combat?.order.find((x) => x.entityId === id)?.initiative ?? 0;
    expect(init(b)).toBe(init(a) + 4);
    expect(b.entities[id]?.hp.temp).toBe(6);
    expect(b.entities[id]?.statuses.some((x) => x.statusId === 'bless')).toBe(true);
    expect(content.features.towerRelics).toBeUndefined();
    base.dispose();
    enhanced.dispose();
  });
  it('keeps pact slot expenditure when the slot circle changes; every Academy preset reaches 16', () => {
    const pact = createTowerRun(
      { party: [createArchetypeDraft('classWarlock', content, { level: 3 })], seed: 'pact', runId: 'p' },
      content,
    );
    const h = pact.party[0];
    const slots = h?.resources.spellSlot;
    if (!h || !slots?.byLevel) throw new Error('missing pact');
    slots.current = 1;
    slots.byLevel[1] = 1;
    advanceTowerHero(h, 2, content);
    expect(h.resources.spellSlot?.byLevel?.[2]).toBe(1);
    for (const p of PRESET_ACADEMY_HEROES) {
      const hero = createTowerRun(
        { party: [createArchetypeDraft(p.id, content, { level: 12 })], seed: 'a', runId: p.id },
        content,
      ).party[0];
      if (!hero) throw new Error('no hero');
      for (const delta of [2, 2, 2, 2, 2, 3]) advanceTowerHero(hero, delta, content);
      expect(hero.draft.level).toBe(16);
    }
  });
  it('finishes seven real floor setups, saves the summit, continues, falls and replaces its own record', () => {
    let run = start('summit', 4);
    const store = memory();
    const arenas = new Set<string>();
    for (let floor = 1; floor <= 7; floor++) {
      expect(run.floor).toBe(floor);
      expect(run.party[0]?.draft.level).toBe(ASCENT_LEVELS[floor - 1]);
      const config = buildFloorBattleConfig(run, content);
      const { biome, spireMap } = generateTowerFloor(run, content);
      expect(TOWER_FLOORS[floor - 1]?.arena).toBe(biome);
      expect(spireMap.name).toBe(`spire.map.${biome}.name`);
      expect(config.arenaId).toBe(spireMap.id);
      expect(content.maps[config.arenaId]).toBeUndefined();
      expect(validateBattleConfig(config, { ...content, maps: { ...content.maps, [spireMap.id]: spireMap } }).ok).toBe(
        true,
      );
      arenas.add(config.arenaId);
      if (floor === 7) expect(generateTowerFloor(run, content).foes[0]?.role).toBe('boss');
      run = win(run, snapshot(run));
      if (floor === 7) break;
      expect(run.phase).toBe('boon');
      run = chooseTowerShrine(pick(run, ['wisdom', 'crown']), 'rest', content);
    }
    expect(arenas.size).toBe(7);
    expect(run.phase).toBe('summit');
    const archive = updateTowerArchive({ active: null, records: [] }, run);
    expect(saveTowerArchive(archive, store)).toBe(true);
    expect(loadTowerArchive(content, store)).toEqual(archive);
    run = chooseTowerShrine(pick(continueAboveSpire(run)), 'rest', content);
    expect(run.floor).toBe(8);
    const defeat = applyTowerPostBattle(run, { state: snapshot(run), result: 'defeat', turns: 5 });
    expect(defeat.phase).toBe('fallen');
    const ended = updateTowerArchive(archive, defeat, new Date(0));
    saveTowerArchive(ended, store);
    expect(loadTowerArchive(content, store).active).toBeNull();
    expect(ended.records).toHaveLength(1);
    expect(ended.records[0]).toMatchObject({
      floor: 8,
      turns: 68,
      boons: run.boons,
      score: run.score,
      date: new Date(0).toISOString(),
    });
    expect(updateTowerArchive(archive, retireTowerRun(run)).active).toBeNull();
  }, 30000);
  it('iron requires all heroes standing; handles storage failures and damaged data', () => {
    const run = start();
    const state = snapshot(run);
    const actor = state.entities.spire_0;
    if (!actor) throw new Error('no actor');
    actor.hp.current = 0;
    expect(win(run, state).party[0]?.hp).toBe(1);
    expect(win({ ...run, difficulty: 'iron' }, state).phase).toBe('fallen');
    const store = memory();
    store.setItem('', '{');
    expect(loadTowerArchive(content, store).active).toBeNull();
    expect(
      saveTowerArchive(
        { active: run, records: [] },
        {
          ...store,
          setItem: () => {
            throw new Error('quota');
          },
        },
      ),
    ).toBe(false);
  });
});
