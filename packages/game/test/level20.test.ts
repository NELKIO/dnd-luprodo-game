import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { newTurnState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  ALL_BATTLE_PRESETS,
  BATTLE_HIGH_XP,
  BATTLE_MODERATE_XP,
  type BattleConfig,
  buildBattleScenario,
  buildCreatureTemplate,
  capEncounterXp,
  chooseAiCommand,
  chooseTowerShrine,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  createTowerRun,
  decodeCharacterCode,
  deleteCustomCharacter,
  encodeCharacterCode,
  getCreatorCatalog,
  getRosterStatus,
  levelOptions,
  listAvailableEnemies,
  loadTowerArchive,
  matchHighLevelEnemies,
  saveCustomCharacter,
  saveTowerArchive,
  validateCharacterDraft,
} from '../src';
import { applyWithAiReactions } from '../src/ai/brain';
import { scoreCandidates } from '../src/ai/score';

const content = loadBundle(STAGE0_PACKS);
const heroes = ['classWizard', 'classCleric', 'classFighter', 'classBard'] as const;
function encounter(ai = false): BattleConfig {
  return {
    arenaId: 'trialCourtyard',
    preset: 'sakura',
    seed: 'tier20',
    mode: ai ? 'spectate' : 'pve',
    alpha: heroes.map((slotId) => ({
      slotId,
      team: 'alpha',
      controller: ai ? 'ai' : 'p1',
      source: { kind: 'custom', draft: createArchetypeDraft(slotId, content, { level: 20 }) },
    })),
    beta: [
      { slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'ancientMagmaWyrm' } },
    ],
  };
}
function session(id = 'classWizard', config = encounter()) {
  const s = createBattleSession(config, { autoAi: false });
  const state = structuredClone(s.getState());
  const combat = state.combat;
  if (!combat) throw Error('missing combat');
  combat.index = combat.order.findIndex((x) => x.entityId === id);
  for (const [i, hero] of heroes.entries()) {
    const c = state.entities[hero];
    if (c) c.pos = { x: 4, y: 0, z: 6 + i * 1.5 };
  }
  const boss = state.entities.boss;
  if (boss) boss.pos = { x: 17, y: 0, z: 9 };
  for (const c of Object.values(state.entities))
    c.reactionPolicy = Object.fromEntries(Object.keys(s.content.reactions).map((k) => [k, 'off']));
  combat.turn = newTurnState(state, id, s.content);
  s.debug.load(state);
  return s;
}

describe('tier 20', () => {
  it('builds all 400 units with slot-specific boons and authored capstones', () => {
    let built = 0;
    for (const p of ALL_BATTLE_PRESETS)
      for (let level = 1; level <= 20; level++) {
        const d = createArchetypeDraft(p.id, content, { level });
        const unit = buildCreatureTemplate(d, content);
        built++;
        if (level < 19) {
          expect(unit.epicBoonIds).toBeUndefined();
          continue;
        }
        expect(unit.epicBoonIds, `${p.id}@${level}`).toEqual([d.extraFeats?.[19]?.featId]);
        if (level === 20) {
          const grants = [content.classes[d.classId], content.subclasses[d.subclassId ?? '']].flatMap(
            (c) => c?.levels.find((l) => l.level === 20)?.grants ?? [],
          );
          const caps = grants.flatMap((g) => ('feature' in g ? [g.feature] : []));
          expect(caps.length, p.id).toBeGreaterThan(0);
          expect(unit.features).toEqual(expect.arrayContaining(caps));
        }
      }
    expect(built).toBe(400);
  });
  it('supports all twelve boons only at 19, including skill and resistance selections', () => {
    const d = createArchetypeDraft('classWizard', content, { level: 20 });
    const cls = content.classes.wizard;
    if (!cls) throw Error('wizard');
    const boons = getCreatorCatalog(content).epicBoons;
    expect(boons).toHaveLength(12);
    for (const { id } of boons) {
      const choice = {
        featId: id,
        featAbility: id === 'boonOfIrresistibleOffense' ? ('dex' as const) : ('int' as const),
      };
      const draft = { ...d, extraFeats: { ...d.extraFeats, 19: choice } };
      const opts = levelOptions(content, cls, 20, draft);
      if (id === 'boonOfSkill') draft.boonExpertise = opts.boonExpertiseOptions.at(-1);
      if (id === 'boonOfEnergyResistance') draft.energyResistances = opts.energyOptions.slice(-2);
      expect(validateCharacterDraft(draft, content).errors, id).toEqual([]);
      const unit = buildCreatureTemplate(draft, content);
      expect(unit.epicBoonIds).toEqual([id]);
      if (choice.featAbility === 'int') expect(unit.abilities.int).toBe(21);
      if (draft.boonExpertise) expect(unit.proficiencies.skills[draft.boonExpertise]).toBe(2);
      if (draft.energyResistances) expect(unit.energyResistances).toEqual(draft.energyResistances);
      expect(decodeCharacterCode(encodeCharacterCode(draft), content)).toEqual(draft);
      expect(
        validateCharacterDraft(
          { ...draft, extraFeats: { ...d.extraFeats, 16: choice, 19: { featId: 'asi' } } },
          content,
        ).ok,
      ).toBe(false);
    }
  });
  it('does not offer or accept Spell Recall for Pact Magic alone', () => {
    const d = createArchetypeDraft('classWarlock', content, { level: 20 });
    const cls = content.classes.warlock;
    if (!cls) throw Error('warlock');
    const options = levelOptions(content, cls, 20, d);
    expect(options.epicBoons).not.toContain('boonOfSpellRecall');
    expect(options.featSlots.find((s) => s.level === 19)?.options).not.toContain('boonOfSpellRecall');
    d.extraFeats = { ...d.extraFeats, 19: { featId: 'boonOfSpellRecall', featAbility: 'cha' } };
    expect(validateCharacterDraft(d, content).ok).toBe(false);
  });
  it('keeps v1 codes, free signature preparations, and reports volatile roster writes', () => {
    const d = createArchetypeDraft('classWizard', content, { level: 20 });
    const code = encodeCharacterCode(d);
    expect(code.startsWith('LUPRODO1:')).toBe(true);
    expect(decodeCharacterCode(code, content)).toEqual(d);
    expect(d.signatureSpells).toHaveLength(2);
    for (const spell of d.signatureSpells ?? []) expect(d.preparedSpells).not.toContain(spell);
    expect(validateCharacterDraft({ ...d, signatureSpells: ['fireball', 'fireball'] }, content).ok).toBe(false);
    expect(getRosterStatus().volatile).toBe(true);
    expect(saveCustomCharacter(d, undefined, content)).toEqual({ saved: true, persisted: false });
    deleteCustomCharacter(d.id);
    let raw = '';
    expect(
      saveCustomCharacter(
        d,
        {
          getItem: () => raw,
          setItem: (_, v) => {
            raw = v;
          },
        },
        content,
      ).persisted,
    ).toBe(true);
  });
  it('applies capstone modifiers once and includes retroactive barbarian HP', () => {
    const preview = (id: 'classBarbarian' | 'classMonk' | 'classWizard', level: number) =>
      computeCharacterPreview(createArchetypeDraft(id, content, { level }), content);
    const barbarian = preview('classBarbarian', 20);
    const before = preview('classBarbarian', 19);
    expect(barbarian.abilities.str).toBe(25);
    expect(barbarian.abilities.con).toBe(before.abilities.con + 4);
    // The dwarf preset also gains one HP from Dwarven Toughness and two from Tough.
    expect(barbarian.maxHp - before.maxHp).toBe(7 + before.mods.con + 3 + 40);
    expect(preview('classMonk', 20).abilities.dex).toBe(25);
    expect(preview('classWizard', 20).spellSlots).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1]);
  });
  it('prices each signature independently until its first use', () => {
    const s = session();
    const state = structuredClone(s.getState());
    const wizard = state.entities.classWizard;
    if (!wizard) throw Error('missing wizard');
    const cost = () =>
      s.vm
        .hotbar('classWizard')
        .tabs.flatMap((t) => t.slots)
        .find((x) => x.id === 'fireball')?.slotOptions?.[0];
    expect(cost()).toEqual({ level: 3, cost: 0 });
    wizard.usage = { ...wizard.usage, 'shortRest|signature:fireball': 1 };
    s.debug.load(state);
    expect(cost()).toEqual({ level: 3, cost: 1 });
    expect(s.vm.tooltip({ kind: 'reaction', id: 'counterspell', actor: wizard.id })?.costs).toContainEqual(
      expect.objectContaining({ kind: 'spellSlot', amount: 0 }),
    );
  });
  it('blocks legendary actions at every Time Stop boundary, including the last extra turn', () => {
    const config = encounter();
    config.beta = [
      {
        slotId: 'boss',
        team: 'beta',
        controller: 'ai',
        source: { kind: 'template', templateId: 'dreadLichSovereign' },
      },
    ];
    const actor = 'classWizard';
    const s = session(actor, config);
    try {
      const cast = s.send({ t: 'useAction', actor, action: 'timeStop', targets: {}, slotLevel: 9 });
      if (!cast.ok) throw Error(JSON.stringify(cast.reasons));
      const turns = cast.state.combat?.extraTurns?.remaining;
      expect.assert(turns && turns >= 2 && turns <= 5);
      for (let remaining = turns; remaining >= 0; remaining--) {
        expect(s.getState().combat?.extraTurns).toMatchObject({ actorId: actor, remaining });
        const end = s.send({ t: 'endTurn', actor });
        if (!end.ok) throw Error(JSON.stringify(end.reasons));
        expect(
          end.events.filter((e) => e.t === 'legendaryAction'),
          `remaining=${remaining}`,
        ).toEqual([]);
        expect(end.state.entities.boss?.resources.legendaryActions?.current).toBe(3);
      }
      expect(s.getState().combat?.extraTurns).toBeUndefined();
      expect(s.getState().combat?.turn.actorId).not.toBe(actor);
    } finally {
      s.dispose();
    }
  });
  it('arms Meteor Swarm, previews, undoes and confirms four distinct centers once', () => {
    const s = session();
    const slots = s.vm.hotbar('classWizard').tabs.flatMap((t) => t.slots);
    expect(slots.filter((x) => x.core)).toHaveLength(12);
    expect(slots.find((x) => x.choice.action === 'meteorSwarm')).toMatchObject({
      enabled: true,
      core: true,
      minPoints: 4,
      maxPoints: 4,
    });
    s.input.beginAction({ action: 'meteorSwarm' });
    const points = [16, 17, 18, 19].map((x) => ({ x, y: 0, z: 9 }));
    for (const point of points) s.input.pointerDown({ point }, 'left');
    expect(s.input.snapshot().mode).toMatchObject({ points, needed: 4 });
    expect(s.input.snapshot().overlay.aoes).toHaveLength(4);
    s.input.key('Backspace');
    s.input.pointerDown({ point: points[0] }, 'left');
    expect(s.input.snapshot().mode).toMatchObject({ points: points.slice(0, 3) });
    expect(s.input.snapshot().canConfirm).toBeFalsy();
    expect(s.input.confirmTargeting?.()).toBe(false);
    expect(s.getState().entities.classWizard?.resources.spellSlot?.byLevel?.[8]).toBe(1);
    s.input.pointerDown({ point: points[3] }, 'left');
    expect(s.input.snapshot().canConfirm).toBe(true);
    expect(s.input.confirmTargeting?.()).toBe(true);
    expect(s.getState().entities.classWizard?.resources.spellSlot?.byLevel?.[8]).toBe(0);
  });
  it('selects zero-cost mastery before paid upcasts even with empty first and second circles', () => {
    const s = session();
    const state = structuredClone(s.getState());
    const pool = state.entities.classWizard?.resources.spellSlot;
    if (!pool?.byLevel) throw Error('missing slots');
    pool.byLevel.fill(0, 0, 2);
    pool.current = pool.byLevel.reduce((sum, n) => sum + n, 0);
    s.debug.load(state);
    const slot = s.vm
      .hotbar('classWizard')
      .tabs.flatMap((t) => t.slots)
      .find((x) => x.choice.action === 'magicMissile');
    expect(slot?.enabled).toBe(true);
    expect(slot?.slotOptions?.slice(0, 2)).toEqual([
      { level: 1, cost: 0 },
      { level: 3, cost: 1 },
    ]);
    expect(slot?.costs).toContainEqual(expect.objectContaining({ kind: 'spellSlot', amount: 0, available: true }));
    s.input.beginAction({ action: 'magicMissile' });
    expect(s.input.snapshot().slotLevel).toBe(1);
    s.input.pointerDown({ entity: 'boss' }, 'left');
    expect(s.input.confirmTargeting?.()).toBe(true);
    expect(s.getState().entities.classWizard?.resources.spellSlot).toEqual(pool);
  });
  it('edits the smart Mass Heal split before spending the slot', () => {
    const s = session('classCleric');
    const state = structuredClone(s.getState());
    for (const id of ['classWizard', 'classFighter']) {
      const c = state.entities[id];
      if (c) c.hp.current = 1;
    }
    s.debug.load(state);
    s.input.beginAction({ action: 'massHeal' });
    for (const entity of ['classWizard', 'classFighter']) s.input.pointerDown({ entity }, 'left');
    expect(s.input.snapshot().healing).toMatchObject({ pool: 700, automatic: true });
    expect(s.input.setHealingAllocation?.({ classWizard: 701 })).toBe(false);
    expect(s.input.setHealingAllocation?.({ boss: 12 })).toBe(false);
    expect(s.input.setHealingAllocation?.({ classWizard: 25, classFighter: 15 })).toBe(true);
    expect(s.input.snapshot().healing?.remaining).toBe(660);
    expect(s.input.confirmTargeting?.()).toBe(true);
    // The Life cleric adds Disciple of Life (+2 + circle) to each recipient.
    expect(s.getState().entities.classWizard?.hp.current).toBe(26 + 11);
    expect(s.getState().entities.classFighter?.hp.current).toBe(16 + 11);
  });
  it('uses the Clockwork Cavalcade pool, not the Mass Heal default', () => {
    const config = encounter();
    const caster = config.alpha[0];
    if (!caster) throw Error('missing caster');
    caster.source = {
      kind: 'custom',
      draft: createDefaultDraft('sorcerer', content, { level: 20, subclassId: 'clockwork' }),
    };
    const s = session(caster.slotId, config);
    const state = structuredClone(s.getState());
    const target = state.entities.classFighter;
    if (!target) throw Error('missing fighter');
    target.hp.current = 1;
    s.debug.load(state);
    s.input.beginAction({ action: 'clockworkCavalcade', variant: 'daily' });
    s.input.pointerDown({ entity: target.id }, 'left');
    expect(s.input.snapshot().healing).toMatchObject({ pool: 100, remaining: 0, allocation: { classFighter: 100 } });
    expect(s.input.setHealingAllocation?.({ classFighter: 101 })).toBe(false);
    expect(s.input.setHealingAllocation?.({ classFighter: 45 })).toBe(true);
    expect(s.input.confirmTargeting?.()).toBe(true);
    expect(s.getState().entities.classFighter?.hp.current).toBe(46);
  });
  it('ascends to L20, clamps archived currents and rejects forged slot caps', () => {
    const party = [createArchetypeDraft('classWizard', content, { level: 20 })];
    let active = createTowerRun({ party, seed: 'final' }, content);
    for (let i = 2; i <= 12; i++) {
      active = chooseTowerShrine({ ...active, phase: 'shrine' }, 'rest', content);
      if (i >= 10) expect(active.party[0]?.draft.level).toBe(Math.min(20, 9 + i));
    }
    let raw = '';
    const store = {
      getItem: () => raw,
      setItem: (_: string, value: string) => {
        raw = value;
      },
    };
    saveTowerArchive({ active, records: [] }, store);
    expect(loadTowerArchive(content, store).active?.floor).toBe(12);
    const slots = active.party[0]?.resources.spellSlot;
    if (!slots) throw Error('missing slots');
    if (!slots.byLevel || !slots.byLevelMax) throw Error('missing circles');
    slots.byLevel[0] = 9999;
    slots.byLevel[1] = 0;
    slots.current = 9999;
    saveTowerArchive({ active, records: [] }, store);
    const restored = loadTowerArchive(content, store).active?.party[0]?.resources.spellSlot;
    expect(restored?.byLevel?.slice(0, 2)).toEqual([4, 0]);
    expect(restored?.current).toBe(slots.max - 3);
    slots.byLevelMax[0] = 9999;
    slots.max = slots.byLevelMax.reduce((sum, n) => sum + n, 0);
    saveTowerArchive({ active, records: [] }, store);
    expect(loadTowerArchive(content, store).active).toBeNull();
  });
  it('never overspends High even on solo encounters or an inflated Moderate', () => {
    expect(BATTLE_MODERATE_XP.slice(19)).toEqual([10900, 13200]);
    expect(BATTLE_HIGH_XP.slice(19)).toEqual([15800, 22000]);
    const pool = listAvailableEnemies(content).map(({ templateId, template, cr }) => ({
      templateId,
      cr,
      xp: template.xp ?? 0,
      legendary: template.resources?.legendaryActions?.max ?? 0,
    }));
    for (let level = 1; level <= 20; level++)
      for (const count of [1, 4]) {
        const high = (BATTLE_HIGH_XP[level] ?? 0) * count;
        const chosen = matchHighLevelEnemies(pool, { avgLevel: level, count, moderate: high * 2, high }, 6, null, 0);
        expect(chosen.length, `${count}@${level}`).toBeGreaterThan(0);
        expect(chosen.reduce((sum, c) => sum + c.xp, 0)).toBeLessThanOrEqual(high);
      }
    expect(capEncounterXp([{ xp: 200 }, { xp: 75 }, { xp: 50 }], 100)).toEqual([{ xp: 75 }]);
  });
  it('scores two adjacent casualties for Words of Creation', () => {
    const s = session('classBard');
    const state = structuredClone(s.getState());
    for (const id of ['classCleric', 'classFighter']) {
      const target = state.entities[id];
      if (target) target.hp.current = 1;
    }
    const cmd = scoreCandidates(state, 'classBard', s.content, s.map).find((c) => c.tag === 'heal:powerWordHeal')?.cmd;
    if (cmd?.t !== 'useAction') throw Error('no rescue');
    expect(cmd.targets.entities?.sort()).toEqual(['classCleric', 'classFighter']);
    expect(applyWithAiReactions(state, cmd, s.content, s.map).ok).toBe(true);
  });
  it('plays a seeded L20 encounter without rejected commands', () => {
    const b = buildBattleScenario(encounter(true));
    let state = b.state;
    const actors = new Set<string>();
    for (let i = 0; i < 24 && state.combat; i++) {
      const id = state.combat.turn.actorId;
      actors.add(id);
      const cmd = chooseAiCommand(state, id, b.content, b.map);
      const result = applyWithAiReactions(state, cmd, b.content, b.map);
      if (!result.ok) throw Error(JSON.stringify({ cmd, reasons: result.reasons }));
      state = result.state;
    }
    expect(actors.size).toBeGreaterThan(2);
  }, 30000);
});
