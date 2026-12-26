import { describe, expect, it } from 'vitest';
import {
  type ActionDef,
  applyStatus,
  type ContentBundle,
  type Creature,
  effectiveAction,
  type FeatureDef,
  type GameEvent,
  PipelinePause,
  type ReactionDef,
  type ResourceDef,
  resetUsage,
  resolveAction,
  type StatusDef,
  targetCount,
  tickStatuses,
  usageOf,
} from '../src';
import { applyHarmReduction, resolveZeroHpDamage } from '../src/effects/blastImpact';
import { applyDamageBatch } from '../src/effects/life';
import { makeSession } from '../src/pipeline/resolve';
import { rollSave } from '../src/rolls/save';
import { duelContent, duelState, eventsOf, fighter, giveTurn, reseed, seedWhere, slots, v } from './fixtures/duel';

const packsPath = '../../content/src/index.ts';
const blastsPath = '../../content/packs/core-srd521/blasts6.ts';
const blastsEnPath = '../../content/packs/core-srd521/blasts6.en.json';
const blastsRuPath = '../../content/packs/core-srd521/blasts6.ru.json';
const { loadBundle, STAGE0_PACKS } = await import(packsPath);
const blastsMod = (await import(blastsPath)) as {
  blastActions: ActionDef[];
  blastFeatures: FeatureDef[];
  blastStatuses: StatusDef[];
  blastResources: ResourceDef[];
  blastReactions: ReactionDef[];
};
const blastsEn = (await import(blastsEnPath)).default as Record<string, string>;
const blastsRu = (await import(blastsRuPath)).default as Record<string, string>;

function makeBundle(): ContentBundle {
  const b: ContentBundle = structuredClone(loadBundle(STAGE0_PACKS));
  for (const a of blastsMod.blastActions) b.actions[a.id] = a;
  for (const f of blastsMod.blastFeatures) b.features[f.id] = f;
  for (const s of blastsMod.blastStatuses) b.statuses[s.id] = s;
  for (const r of blastsMod.blastResources) b.resources[r.id] = r;
  for (const r of blastsMod.blastReactions) b.reactions[r.id] = r;
  b.creatures = { ...b.creatures, ...duelContent().creatures };
  const baseBrute = b.creatures['duel.brute'];
  if (!baseBrute) throw new Error('missing duel.brute');
  b.creatures.testUndead = { ...baseBrute, id: 'testUndead', creatureType: 'undead', tags: [] };
  b.creatures.testOoze = { ...baseBrute, id: 'testOoze', creatureType: 'ooze', tags: [] };
  b.creatures.testBoss = {
    ...baseBrute,
    id: 'testBoss',
    creatureType: 'dragon',
    immunities: ['fire'],
    tags: [],
  };
  return b;
}

const content = makeBundle();
const failRoll = seedWhere([20], ([r]) => r === 2);
const passRoll = seedWhere([20], ([r]) => r === 19);

function makeWizard(id = 'wiz', pos = v(0, 0, 0), extra: Partial<Creature> = {}): Creature {
  const c = fighter(id, 'duel.wizard', pos, {
    faction: 'party',
    controller: 'p1',
    abilities: { str: 10, dex: 12, con: 14, int: 20, wis: 16, cha: 12 },
    classes: [{ classId: 'wizard', level: 13 }],
    hp: { current: 80, max: 80, temp: 0 },
    actions: ['chainLightning', 'disintegrate', 'circleOfDeath', 'sunbeam', 'heal', 'harm', 'holdMonster'],
    ...extra,
  });
  slots(c, [4, 3, 3, 3, 2, 1, 1]);
  return c;
}

function makeTarget(id: string, pos = v(6, 0, 0), extra: Partial<Creature> = {}): Creature {
  return fighter(id, 'duel.brute', pos, {
    faction: 'hostile',
    controller: 'ai',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    hp: { current: 100, max: 100, temp: 0 },
    ...extra,
  });
}

describe('blasts6 content & localization', () => {
  it('has complete RU/EN loc parity and prompt-only blastReactions', () => {
    expect(Object.keys(blastsEn).sort()).toEqual(Object.keys(blastsRu).sort());
    const allRecords = [
      ...blastsMod.blastActions,
      ...blastsMod.blastFeatures,
      ...blastsMod.blastStatuses,
      ...blastsMod.blastResources,
      ...blastsMod.blastReactions,
    ];
    for (const rec of allRecords) {
      expect(blastsEn[rec.name], `EN name ${rec.name}`).toBeTruthy();
      expect(blastsRu[rec.name], `RU name ${rec.name}`).toBeTruthy();
      if (rec.description) {
        expect(blastsEn[rec.description], `EN desc ${rec.description}`).toBeTruthy();
        expect(blastsRu[rec.description], `RU desc ${rec.description}`).toBeTruthy();
      }
    }
    expect(blastsMod.blastResources.map((r) => r.id)).toContain('legendaryResistance');
    expect(blastsMod.blastReactions.map((r) => r.id).sort()).toEqual(['indomitable', 'legendaryResistance']);
    expect(blastsMod.blastFeatures.map((f) => f.id)).toContain('relentlessRage');
    for (const f of blastsMod.blastFeatures) expect(f.grants?.reactions).toBeUndefined();
  });
});

describe('chainLightning & circleOfDeath', () => {
  it('chainLightning deals 10d8 lightning to up to 4 targets and upcasts +1 target', () => {
    const wiz = makeWizard();
    const foes = ['e1', 'e2', 'e3', 'e4'].map((id, i) => makeTarget(id, v(6 + i * 1.5, 0, 0)));
    const state = duelState([wiz, ...foes], content, failRoll);
    const baseDef = content.actions.chainLightning;
    if (!baseDef) throw new Error('missing chainLightning');
    expect(targetCount(state, effectiveAction(baseDef, { slotLevel: 6 }, wiz), wiz.id, content)).toBe(4);
    expect(targetCount(state, effectiveAction(baseDef, { slotLevel: 7 }, wiz), wiz.id, content)).toBe(5);
    const out: GameEvent[] = [];
    resolveAction(
      state,
      {
        t: 'useAction',
        actor: wiz.id,
        action: 'chainLightning',
        slotLevel: 6,
        targets: { entities: foes.map((f) => f.id) },
      },
      content,
      undefined,
      out,
    );
    const dmg = eventsOf(out, 'damage');
    expect(dmg).toHaveLength(4);
    for (const d of dmg) expect(d.type).toBe('lightning');
  });

  it('circleOfDeath hits a 60 ft sphere with 8d8 necrotic and upcasts +2d8', () => {
    const wiz = makeWizard();
    const f1 = makeTarget('e1', v(18, 0, 0));
    const f2 = makeTarget('e2', v(30, 0, 0));
    const state = duelState([wiz, f1, f2], content, failRoll);
    const def = content.actions.circleOfDeath;
    if (!def) throw new Error('missing circleOfDeath');
    const up = effectiveAction(def, { slotLevel: 7 }, wiz);
    expect(JSON.stringify(up.outcomes.onSaveFail)).toContain('2d8');
    const out: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'circleOfDeath', slotLevel: 6, targets: { point: v(24, 0, 0) } },
      content,
      undefined,
      out,
    );
    const dmg = eventsOf(out, 'damage');
    expect(dmg.map((d) => d.target).sort()).toEqual(['e1', 'e2']);
    for (const d of dmg) expect(d.type).toBe('necrotic');
  });
});

describe('disintegrate', () => {
  it('deals 0 damage on a successful DEX save and upcasts +3d6', () => {
    const wiz = makeWizard();
    slots(wiz, [4, 3, 3, 3, 2, 2, 1]);
    const foe = makeTarget('e1', v(6, 0, 0), {
      abilities: { str: 10, dex: 46, con: 10, int: 10, wis: 10, cha: 10 },
    });
    const state = duelState([wiz, foe], content, passRoll);
    const def = content.actions.disintegrate;
    if (!def) throw new Error('missing disintegrate');
    expect(JSON.stringify(effectiveAction(def, { slotLevel: 7 }, wiz).outcomes.onSaveFail)).toContain('3d6');
    const out: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'disintegrate', slotLevel: 6, targets: { entities: [foe.id] } },
      content,
      undefined,
      out,
    );
    expect(eventsOf(out, 'damage')).toHaveLength(0);
    expect(foe.hp.current).toBe(100);
  });

  it('turns a party character reduced to 0 HP to dust with instant death (no death saves)', () => {
    const caster = makeWizard('evil', v(0, 0, 0), { faction: 'hostile', controller: 'ai' });
    const hero = makeTarget('hero', v(6, 0, 0), {
      templateId: 'duel.fighter',
      faction: 'party',
      controller: 'p1',
      abilities: { str: 10, dex: 1, con: 10, int: 10, wis: 10, cha: 10 },
      hp: { current: 50, max: 120, temp: 0 },
    });
    const state = duelState([caster, hero], content, failRoll);
    const out: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: caster.id, action: 'disintegrate', slotLevel: 6, targets: { entities: [hero.id] } },
      content,
      undefined,
      out,
    );
    expect(hero.hp.current).toBe(0);
    expect(hero.life.state).toBe('dead');
    expect(hero.statuses.some((s) => s.statusId === 'disintegrated')).toBe(true);
    expect(hero.statuses.some((s) => s.statusId === 'unconscious')).toBe(false);
  });

  it('does not disintegrate when Death Ward leaves the target at 1 HP', () => {
    const caster = makeWizard('evil', v(0, 0, 0), { faction: 'hostile', controller: 'ai' });
    const hero = makeTarget('hero', v(6, 0, 0), {
      templateId: 'duel.fighter',
      faction: 'party',
      controller: 'p1',
      abilities: { str: 10, dex: 1, con: 10, int: 10, wis: 10, cha: 10 },
      hp: { current: 20, max: 100, temp: 0 },
    });
    const state = duelState([caster, hero], content, failRoll);
    const out: GameEvent[] = [];
    applyStatus(state, hero.id, 'deathWard', { sourceId: hero.id, duration: { hours: 8 } }, content, out);
    resolveAction(
      state,
      { t: 'useAction', actor: caster.id, action: 'disintegrate', slotLevel: 6, targets: { entities: [hero.id] } },
      content,
      undefined,
      out,
    );
    expect(hero.hp.current).toBe(1);
    expect(eventsOf(out, 'damage')[0]?.hpLost).toBe(19);
    expect(hero.life.state).toBe('alive');
    expect(hero.statuses.some((s) => s.statusId === 'disintegrated')).toBe(false);
  });

  it('disintegrates the sphere instead of its occupant and respects Relentless Endurance on a later hit', () => {
    const caster = makeWizard();
    const hero = makeTarget('hero', v(6, 0, 0), {
      features: ['relentlessEndurance'],
      hp: { current: 10, max: 120, temp: 0 },
    });
    hero.resources.relentlessEndurance = { current: 1, max: 1 };
    slots(caster, [4, 3, 3, 3, 2, 2]);
    const state = duelState([caster, hero], content, failRoll);
    const out: GameEvent[] = [];
    applyStatus(state, hero.id, 'resilientSphere', { sourceId: hero.id }, content, out);
    const cast = () =>
      resolveAction(
        state,
        { t: 'useAction', actor: caster.id, action: 'disintegrate', slotLevel: 6, targets: { entities: [hero.id] } },
        content,
        undefined,
        out,
      );
    cast();
    expect(hero.statuses.some((x) => x.statusId === 'resilientSphere')).toBe(false);
    expect(eventsOf(out, 'damage')).toHaveLength(0);
    giveTurn(state, caster.id, content);
    cast();
    expect(hero.life.state).toBe('alive');
    expect(hero.hp.current).toBe(1);
    expect(hero.resources.relentlessEndurance.current).toBe(0);
  });

  it('disintegrates a creature already downed at 0 HP', () => {
    const hero = makeTarget('hero', v(6, 0, 0), {
      faction: 'party',
      controller: 'p1',
      hp: { current: 0, max: 100, temp: 0 },
      life: { state: 'downed', deathSaves: { s: 0, f: 0 } },
    });
    const state = duelState([hero], content, failRoll);
    const out: GameEvent[] = [];
    applyDamageBatch(state, hero.id, { items: [{ type: 'force', amount: 10, parts: [] }], crit: false }, content, out, {
      action: 'disintegrate',
      outcome: 'saveFailed',
    });
    expect(hero.life.state).toBe('dead');
    expect(hero.statuses.some((s) => s.statusId === 'disintegrated')).toBe(true);
  });
});

describe('heal & harm', () => {
  it('heal restores 70 HP (80 at slot 7) and removes blinded, deafened, poisoned', () => {
    const wiz = makeWizard();
    const ally = makeTarget('ally', v(3, 0, 0), {
      faction: 'party',
      controller: 'p1',
      hp: { current: 10, max: 120, temp: 0 },
    });
    const state = duelState([wiz, ally], content, failRoll);
    const out: GameEvent[] = [];
    for (const s of ['blinded', 'deafened', 'poisoned']) {
      applyStatus(state, ally.id, s, { sourceId: wiz.id, duration: { rounds: 5 } }, content, out);
    }
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'heal', slotLevel: 6, targets: { entities: [ally.id] } },
      content,
      undefined,
      out,
    );
    expect(ally.hp.current).toBe(80);
    expect(ally.statuses.some((s) => ['blinded', 'deafened', 'poisoned'].includes(s.statusId))).toBe(false);

    ally.hp.current = 10;
    giveTurn(state, wiz.id, content);
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'heal', slotLevel: 7, targets: { entities: [ally.id] } },
      content,
      undefined,
      out,
    );
    expect(ally.hp.current).toBe(90);
  });

  it('Harm can drop a target to zero and reports actual damage past temporary HP per part', () => {
    const c = makeTarget('e1', v(6, 0, 0), { hp: { current: 10, max: 50, temp: 5 } });
    const state = duelState([makeWizard(), c], content);
    const out: GameEvent[] = [];
    applyDamageBatch(
      state,
      c.id,
      {
        crit: false,
        items: [
          { type: 'necrotic', amount: 3, parts: [] },
          { type: 'necrotic', amount: 20, parts: [] },
        ],
      },
      content,
      out,
      { action: 'harm' },
    );
    expect(c.hp.current).toBe(0);
    expect(eventsOf(out, 'damage').map((d) => d.hpLost)).toEqual([0, 10]);
  });

  it('harm reduces max HP until long rest only on failed save (stackInstances safe)', () => {
    const wiz = makeWizard();
    slots(wiz, [4, 3, 3, 3, 2, 2, 1]);
    const foe = makeTarget('e1', v(6, 0, 0), {
      abilities: { str: 10, dex: 10, con: 46, int: 10, wis: 10, cha: 10 },
      hp: { current: 100, max: 100, temp: 0 },
    });
    const state = duelState([wiz, foe], content, passRoll);
    const outPass: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'harm', slotLevel: 6, targets: { entities: [foe.id] } },
      content,
      undefined,
      outPass,
    );
    expect(foe.hp.current).toBeGreaterThanOrEqual(1);
    expect(foe.hp.max).toBe(100);
    expect(foe.statuses.some((s) => s.statusId === 'harmReduction')).toBe(false);

    foe.abilities.con = 1;
    foe.hp.current = 100;
    giveTurn(state, wiz.id, content);
    reseed(state, failRoll);
    const outFail: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'harm', slotLevel: 6, targets: { entities: [foe.id] } },
      content,
      undefined,
      outFail,
    );
    const lost = eventsOf(outFail, 'damage')[0]?.amount ?? 0;
    expect(lost).toBeGreaterThan(13);
    expect(foe.hp.current).toBe(100 - lost);
    expect(foe.hp.max).toBe(100 - lost);
    const red = foe.statuses.find((s) => s.statusId === 'harmReduction');
    expect(red?.duration).toEqual({ untilRest: 'long' });
    expect(red?.params?.reduction).toBe(lost);

    applyHarmReduction(state, foe, 5, wiz.id, content, outFail);
    expect(foe.hp.max).toBe(95 - lost);
    expect(foe.statuses.filter((s) => s.statusId === 'harmReduction')).toHaveLength(2);
  });
});

describe('sunbeam, sunbeamRepeat & circleWard', () => {
  it('sunbeam blinds on fail until caster next turn start, gives disadvantage to undead/ooze, grants sunbeamRepeat', () => {
    const wiz = makeWizard();
    const lowCon = { str: 10, dex: 10, con: 1, int: 10, wis: 10, cha: 10 };
    const human = makeTarget('human', v(3, 0, 0), { abilities: lowCon });
    const undead = makeTarget('undead', v(6, 0, 0), { templateId: 'testUndead', abilities: { ...lowCon } });
    const ooze = makeTarget('ooze', v(9, 0, 0), { templateId: 'testOoze', abilities: { ...lowCon } });
    const state = duelState([wiz, human, undead, ooze], content, failRoll);
    const out: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'sunbeam', slotLevel: 6, targets: { point: v(12, 0, 0) } },
      content,
      undefined,
      out,
    );
    const rolls = eventsOf(out, 'roll').map((e) => e.roll);
    expect(rolls.find((r) => r.who === 'human')?.mode).toBe('normal');
    expect(rolls.find((r) => r.who === 'undead')?.mode).toBe('disadvantage');
    expect(rolls.find((r) => r.who === 'ooze')?.mode).toBe('disadvantage');
    expect(undead.statuses.some((s) => s.statusId === 'sunbeamBlindness')).toBe(true);
    expect(wiz.grantedActions?.some((g) => g.action === 'sunbeamRepeat')).toBe(true);

    // Next turn start expires sunbeamBlindness.
    tickStatuses(state, { phase: 'turnStart', actor: wiz.id }, content, out);
    expect(undead.statuses.some((s) => s.statusId === 'sunbeamBlindness')).toBe(false);

    // Repeat costs no spell slot and does not blind on a successful save.
    undead.abilities.con = 46;
    const slotsBefore = wiz.resources.spellSlot?.current;
    giveTurn(state, wiz.id, content);
    reseed(state, passRoll);
    const outRep: GameEvent[] = [];
    resolveAction(
      state,
      { t: 'useAction', actor: wiz.id, action: 'sunbeamRepeat', targets: { point: v(12, 0, 0) } },
      content,
      undefined,
      outRep,
    );
    expect(wiz.resources.spellSlot?.current).toBe(slotsBefore);
    expect(undead.statuses.some((s) => s.statusId === 'sunbeamBlindness')).toBe(false);
    expect(eventsOf(outRep, 'damage').length).toBeGreaterThan(0);
  });

  it('circleWard negates half damage on save success for holyBurst, sunbeamRepeat, and spells', () => {
    const caster = makeWizard('evil', v(0, 0, 0), {
      faction: 'hostile',
      controller: 'ai',
      actions: ['holyWeapon', 'holyBurst', 'sunbeam', 'sunbeamRepeat', 'circleOfDeath'],
    });
    const warded = makeTarget('warded', v(6, 0, 0), {
      faction: 'party',
      controller: 'p1',
      abilities: { str: 10, dex: 10, con: 46, int: 10, wis: 10, cha: 10 },
    });
    const state = duelState([caster, warded], content, passRoll);
    const out: GameEvent[] = [];
    applyStatus(state, warded.id, 'circleWard', { sourceId: warded.id, duration: 'concentration' }, content, out);

    // holyBurst
    if (content.actions.holyBurst) {
      caster.concentration = { actionId: 'holyWeapon', expiresAtRound: 10, statusIds: [], slotLevel: 5 };
      applyStatus(
        state,
        caster.id,
        'holyWeapon',
        { sourceId: caster.id, duration: 'concentration', concentrationOf: caster.id },
        content,
        out,
      );
      resolveAction(
        state,
        { t: 'useAction', actor: caster.id, action: 'holyBurst', targets: {} },
        content,
        undefined,
        out,
      );
      expect(warded.hp.current).toBe(100);
    }

    // sunbeamRepeat
    giveTurn(state, caster.id, content);
    reseed(state, passRoll);
    caster.concentration = { actionId: 'sunbeam', expiresAtRound: 10, statusIds: [], slotLevel: 6 };
    caster.grantedActions = [
      {
        id: 'ga-sb',
        action: 'sunbeamRepeat',
        sourceId: caster.id,
        duration: 'concentration',
        concentrationOf: caster.id,
      },
    ];
    resolveAction(
      state,
      { t: 'useAction', actor: caster.id, action: 'sunbeamRepeat', targets: { point: v(12, 0, 0) } },
      content,
      undefined,
      out,
    );
    expect(warded.hp.current).toBe(100);

    // regular spell (circleOfDeath)
    giveTurn(state, caster.id, content);
    reseed(state, passRoll);
    resolveAction(
      state,
      { t: 'useAction', actor: caster.id, action: 'circleOfDeath', slotLevel: 6, targets: { point: v(6, 0, 0) } },
      content,
      undefined,
      out,
    );
    expect(warded.hp.current).toBe(100);
  });
});

describe('relentlessRage (Barbarian L11)', () => {
  it('saves raging barbarian at 2x level HP, escalates DC +5 per use, resets on short rest, and stops disintegrate on success', () => {
    const barb = fighter('barb', 'duel.fighter', v(0, 0, 0), {
      faction: 'party',
      controller: 'p1',
      abilities: { str: 18, dex: 14, con: 18, int: 8, wis: 10, cha: 8 },
      classes: [{ classId: 'barbarian', level: 11 }],
      features: ['relentlessRage'],
      hp: { current: 10, max: 120, temp: 0 },
    });
    const state = duelState([barb], content, passRoll);
    const out: GameEvent[] = [];
    applyStatus(state, barb.id, 'rage', { sourceId: barb.id, duration: { rounds: 10 } }, content, out);

    expect(resolveZeroHpDamage(state, barb, 5, content, out, { action: 'disintegrate' })).toBe(true);
    expect(barb.hp.current).toBe(22);
    expect(barb.life.state).toBe('alive');
    expect(barb.statuses.some((s) => s.statusId === 'disintegrated')).toBe(false);
    expect(usageOf(barb, 'shortRest', 'relentlessRage')).toBe(1);

    // Next drop uses DC 15; failing on disintegrate turns to dust.
    reseed(state, failRoll);
    barb.hp.current = 0;
    const outFail: GameEvent[] = [];
    expect(resolveZeroHpDamage(state, barb, 5, content, outFail, { action: 'disintegrate' })).toBe(true);
    expect(eventsOf(outFail, 'roll')[0]?.roll.target).toEqual({ kind: 'DC', value: 15 });
    expect(barb.life.state).toBe('dead');
    expect(barb.statuses.some((s) => s.statusId === 'disintegrated')).toBe(true);

    resetUsage(state, ['shortRest'], [barb.id]);
    expect(usageOf(barb, 'shortRest', 'relentlessRage')).toBe(0);
  });

  it('does not trigger when not raging or on massive damage overflow >= hp.max', () => {
    const barb = fighter('barb', 'duel.fighter', v(0, 0, 0), {
      faction: 'party',
      controller: 'p1',
      classes: [{ classId: 'barbarian', level: 11 }],
      features: ['relentlessRage'],
      hp: { current: 0, max: 100, temp: 0 },
    });
    const state = duelState([barb], content, passRoll);
    const out: GameEvent[] = [];
    expect(resolveZeroHpDamage(state, barb, 10, content, out)).toBe(false);

    applyStatus(state, barb.id, 'rage', { sourceId: barb.id, duration: { rounds: 10 } }, content, out);
    expect(resolveZeroHpDamage(state, barb, 100, content, out)).toBe(false);
  });
});

describe('legendaryResistance & indomitable (P1-11 / P1-12)', () => {
  it('P1-11: LR emits only 1 failed roll event + resource delta -1, skips dead/downed, cantrips, and low-level concentration', () => {
    const boss = makeTarget('boss', v(6, 0, 0), {
      templateId: 'testBoss',
      hp: { current: 184, max: 184, temp: 0 },
      resources: {
        legendaryResistance: { current: 2, max: 2 },
        legendaryActions: { current: 2, max: 2 },
      },
    });
    const state = duelState([boss], content, failRoll);
    const out: GameEvent[] = [];

    // Cantrip on healthy boss -> AI does NOT spend LR.
    const cantripRoll = rollSave(
      state,
      {
        kind: 'save',
        who: boss.id,
        ability: 'dex',
        target: { kind: 'DC', value: 16 },
        event: { action: 'sacredFlame' },
      },
      content,
      out,
    );
    expect(cantripRoll.outcome).toBe('failure');
    expect(boss.resources.legendaryResistance?.current).toBe(2);

    // Low-level concentration on healthy boss -> AI does NOT spend LR.
    boss.concentration = { actionId: 'hex', expiresAtRound: 10, statusIds: [], slotLevel: 1 };
    reseed(state, failRoll);
    const concRoll = rollSave(
      state,
      { kind: 'concentration', who: boss.id, ability: 'con', target: { kind: 'DC', value: 10 } },
      content,
      out,
    );
    expect(concRoll.outcome).toBe('failure');
    expect(boss.resources.legendaryResistance?.current).toBe(2);

    // Hold Monster -> AI spends LR, emits ONLY 1 roll event (the initial fail) + 1 resource event.
    const outLr: GameEvent[] = [];
    reseed(state, failRoll);
    const lrRoll = rollSave(
      state,
      {
        kind: 'save',
        who: boss.id,
        ability: 'wis',
        target: { kind: 'DC', value: 17 },
        event: { action: 'holdMonster' },
      },
      content,
      outLr,
    );
    expect(lrRoll.outcome).toBe('success');
    expect(lrRoll.auto).toBe('success');
    expect(boss.resources.legendaryResistance?.current).toBe(1);
    expect(eventsOf(outLr, 'roll')).toHaveLength(1);
    expect(eventsOf(outLr, 'roll')[0]?.roll.outcome).toBe('failure');
    expect(eventsOf(outLr, 'resource')).toEqual([
      expect.objectContaining({ t: 'resource', who: boss.id, res: 'legendaryResistance', delta: -1 }),
    ]);

    // Downed boss -> LR never triggers.
    boss.life.state = 'downed';
    reseed(state, failRoll);
    const downedRoll = rollSave(
      state,
      {
        kind: 'save',
        who: boss.id,
        ability: 'wis',
        target: { kind: 'DC', value: 17 },
        event: { action: 'holdMonster' },
      },
      content,
      outLr,
    );
    expect(downedRoll.outcome).toBe('failure');
    expect(boss.resources.legendaryResistance?.current).toBe(1);
  });

  it('P1-12: AI indomitable skips unreachable DC and runs afterRoll + saveRolled on retry', () => {
    const ftr = makeTarget('ftr', v(6, 0, 0), {
      classes: [{ classId: 'fighter', level: 9 }],
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      resources: { indomitable: { current: 1, max: 1 } },
    });
    const state = duelState([ftr], content, failRoll);
    const outImpossible: GameEvent[] = [];
    const impossible = rollSave(
      state,
      {
        kind: 'save',
        who: ftr.id,
        ability: 'wis',
        target: { kind: 'DC', value: 30 },
        event: { action: 'holdMonster' },
      },
      content,
      outImpossible,
    );
    expect(impossible.outcome).toBe('failure');
    expect(ftr.resources.indomitable?.current).toBe(1);

    let afterRollCalls = 0;
    const outRetry: GameEvent[] = [];
    reseed(state, failRoll);
    const retry = rollSave(
      state,
      {
        kind: 'save',
        who: ftr.id,
        ability: 'wis',
        target: { kind: 'DC', value: 18 },
        event: { action: 'holdMonster' },
      },
      content,
      outRetry,
      {
        afterRoll: () => {
          afterRollCalls += 1;
        },
      },
    );
    expect(ftr.resources.indomitable?.current).toBe(0);
    expect(eventsOf(outRetry, 'roll')).toHaveLength(2);
    expect(afterRollCalls).toBe(2);
    expect(retry.mods.some((m) => m.value === 9)).toBe(true);
  });

  it('player save rescue requires session prompt on ask (or explicit auto), and declining LR falls through to indomitable', () => {
    const pc = makeTarget('pc', v(0, 0, 0), {
      faction: 'party',
      controller: 'p1',
      classes: [{ classId: 'fighter', level: 9 }],
      resources: {
        legendaryResistance: { current: 1, max: 1 },
        indomitable: { current: 1, max: 1 },
      },
    });
    const state = duelState([pc], content, failRoll);

    // Without session and default ask -> nothing spent.
    const noSess = rollSave(
      state,
      { kind: 'save', who: pc.id, ability: 'wis', target: { kind: 'DC', value: 17 }, event: { action: 'holdMonster' } },
      content,
      [],
    );
    expect(noSess.outcome).toBe('failure');
    expect(pc.resources.legendaryResistance?.current).toBe(1);
    expect(pc.resources.indomitable?.current).toBe(1);

    // With session -> pauses with legendaryResistance prompt.
    const outPause: GameEvent[] = [];
    const state1 = duelState([structuredClone(pc)], content, failRoll);
    const sessPause = makeSession(content, undefined, []);
    let caught: unknown;
    try {
      rollSave(
        state1,
        {
          kind: 'save',
          who: pc.id,
          ability: 'wis',
          target: { kind: 'DC', value: 17 },
          event: { action: 'holdMonster' },
        },
        content,
        outPause,
        { session: sessPause },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(PipelinePause);
    expect((caught as PipelinePause).prompt.reaction).toBe('legendaryResistance');

    // Declining LR falls through to indomitable prompt.
    const promptId = (caught as PipelinePause).prompt.id;
    const state2 = duelState([structuredClone(pc)], content, failRoll);
    const sessFallthrough = makeSession(content, undefined, [{ promptId, accept: false }]);
    let caught2: unknown;
    try {
      rollSave(
        state2,
        {
          kind: 'save',
          who: pc.id,
          ability: 'wis',
          target: { kind: 'DC', value: 17 },
          event: { action: 'holdMonster' },
        },
        content,
        [],
        { session: sessFallthrough },
      );
    } catch (err) {
      caught2 = err;
    }
    expect(caught2).toBeInstanceOf(PipelinePause);
    expect((caught2 as PipelinePause).prompt.reaction).toBe('indomitable');
  });
});
