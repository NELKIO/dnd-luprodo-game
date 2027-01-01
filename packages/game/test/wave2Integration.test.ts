import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, applyStatus, type GameState, killCreature, ownActions, sharedTurnGroup } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  buildCreatureTemplate,
  chooseAiCommand,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  createLivePositions,
  levelOptions,
  listAvailableEnemies,
  listBestiaryTemplates,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  validateCharacterDraft,
} from '../src';
import { damageOf } from '../src/client/common';
import { ownsCommand } from '../src/control';
import { applySessionCommand } from '../src/transport/local';
import type { NpcSpeedMultiplier } from '../src/types';

const stage0 = loadBundle(STAGE0_PACKS);

function must<T>(value: T | undefined | null, label = 'value'): T {
  if (value === undefined || value === null) throw new Error(`Expected ${label} to be defined`);
  return value;
}

function advanceToActor(session: ReturnType<typeof createBattleSession>, actorId: string, maxSteps = 8) {
  let guard = 0;
  while (session.getState().combat?.turn.actorId !== actorId && guard++ < maxSteps) {
    const cur = session.getState().combat?.turn.actorId;
    if (!cur) break;
    const res = session.send({ t: 'endTurn', actor: cur });
    if (!res.ok) {
      const next = applyCommand(session.getState(), { t: 'endTurn', actor: cur }, session.content, session.map);
      if (next.ok) session.debug.load(next.state);
      else break;
    }
  }
  expect(session.getState().combat?.turn.actorId).toBe(actorId);
}

describe('Wave 2E-A integration: summons, Wild Shape, AI, Creator Divine Order & damageOf', () => {
  it('spiritualWeapon spawns summon token, exposes isSummon VM & hotbar, switches turn, strikes, and loses if only summon remains', () => {
    const clericDraft = createArchetypeDraft('classCleric', stage0);
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'sw-integration',
        localPlayerId: 'p1',
        alpha: [{ slotId: 'cleric', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: clericDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'cleric');
      const foe = must(battle.getState().entities.foe, 'foe');
      // Cast Spiritual Weapon adjacent to the foe
      const cast = battle.send({
        t: 'useAction',
        actor: 'cleric',
        action: 'spiritualWeapon',
        targets: { point: { x: foe.pos.x + 1.5, y: foe.pos.y, z: foe.pos.z } },
      });
      expect(cast.ok).toBe(true);

      const token = must(
        Object.values(battle.getState().entities).find((e) => e.templateId === 'spiritualWeaponToken'),
        'spiritualWeaponToken',
      );
      const tokenId = token.id;

      // VM portrait, initiative, hotbar, tooltip and characterSheet all work cleanly without throwing
      const port = battle.vm.portrait(tokenId);
      expect(port?.isSummon).toBe(true);
      expect(port?.portrait).toBe('spiritual-weapon');
      expect(port?.canSwitchTurn).toBe(true);

      const initEntry = battle.vm.initiative().entries.find((e) => e.entityId === tokenId);
      expect(initEntry?.isSummon).toBe(true);
      expect(initEntry?.portrait).toBe('spiritual-weapon');
      expect(initEntry?.canSwitchTurn).toBe(true);

      expect(sharedTurnGroup(battle.getState())).toEqual(['cleric', tokenId]);
      expect(ownsCommand(battle.getState(), { t: 'switchTurnActor', actor: tokenId }, 'p1')).toBe(true);
      expect(ownsCommand(battle.getState(), { t: 'switchTurnActor', actor: tokenId }, 'p2')).toBe(false);

      const bar = battle.vm.hotbar(tokenId);
      const actions = bar.tabs.flatMap((t) => t.slots.map((s) => s.choice.action));
      expect(actions).toContain('spiritualWeaponStrike');
      expect(battle.vm.characterSheet(tokenId)).not.toBeNull();
      const strikeTip = battle.vm.tooltip({ kind: 'action', id: 'spiritualWeaponStrike', actor: tokenId });
      expect(strikeTip).not.toBeNull();

      // Switch turn seamlessly to summon via input controller
      battle.input.selectEntity?.(tokenId);
      expect(battle.getState().combat?.turn.actorId).toBe(tokenId);
      expect(battle.input.actor).toBe(tokenId);

      // Clicking foe in select mode defaults to spiritualWeaponStrike
      battle.input.pointerMove({ entity: 'foe', point: foe.pos });
      expect(battle.vm.hoverInfo()?.action?.choice.action).toBe('spiritualWeaponStrike');

      // Strike with spiritualWeaponStrike
      const strike = battle.send({
        t: 'useAction',
        actor: tokenId,
        action: 'spiritualWeaponStrike',
        targets: { entities: ['foe'] },
      });
      expect(strike.ok).toBe(true);
      if (strike.ok) {
        expect(strike.events.some((e) => e.t === 'roll' && e.roll.kind === 'attack' && e.roll.who === tokenId)).toBe(
          true,
        );
      }

      // Switch back to caster cleanly
      battle.input.selectEntity?.('cleric');
      expect(battle.getState().combat?.turn.actorId).toBe('cleric');

      // Battle-sim defeat when all real alpha combatants are downed/dead even if ephemeral summon remains!
      const loaded = structuredClone(battle.getState());
      const loadedCleric = must(loaded.entities.cleric, 'loadedCleric');
      loadedCleric.hp.current = 0;
      loadedCleric.life.state = 'downed';
      battle.debug.load(loaded);
      // Ending turn while only spiritualWeaponToken is alive on alpha must end the battle in defeat
      const curActor = must(battle.getState().combat?.turn.actorId, 'curActor');
      battle.send({ t: 'endTurn', actor: curActor });
      expect(battle.getState().mode).toBe('ended');
      expect(battle.getState().flags['scene.outcome']).toBe('defeat');
    } finally {
      battle.dispose();
    }
  });

  it('listAvailableEnemies excludes spiritualWeaponToken and summon-tagged templates', () => {
    const templates = listBestiaryTemplates(stage0);
    expect(templates.some((t) => t.id === 'kairen')).toBe(true);
    expect(
      templates.filter((t) => t.tags?.includes('summon') || /Token|^echo\d+_|^poly|^primalBeastLand/.test(t.id)),
    ).toEqual([]);
    const enemies = listAvailableEnemies(stage0);
    expect(enemies.map((e) => e.id)).not.toContain('spiritualWeaponToken');
    const wolf = must(stage0.creatures.wolf, 'wolf');
    const customBundle = {
      ...stage0,
      creatures: {
        ...stage0.creatures,
        fakeSummon: {
          ...wolf,
          id: 'fakeSummon',
          tags: ['summon'],
        },
      },
    };
    expect(listAvailableEnemies(customBundle).map((e) => e.id)).not.toContain('fakeSummon');
  });

  it('wildShape exposes wolf & Moon direWolf variants, grants beastBite/direBite + revertWildShape, and reverts cleanly', () => {
    const moonDraft = createArchetypeDraft('classDruid', stage0);
    const lowDruid = createDefaultDraft('druid', stage0, { level: 2 });
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'wildshape-variants',
        alpha: [
          { slotId: 'moon', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: moonDraft } },
          { slotId: 'base', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: lowDruid } },
        ],
        beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'moon');
      const moonWsSlot = battle.vm
        .hotbar('moon')
        .tabs.flatMap((t) => t.slots)
        .find((s) => s.choice.action === 'wildShape');
      expect(moonWsSlot?.variants?.map((v) => [v.id, v.enabled])).toEqual([
        ['wolf', true],
        ['direWolf', true],
      ]);

      // Default variant for Circle of the Moon druid is direWolf
      battle.input.beginAction({ action: 'wildShape' }, 'moon');
      expect(battle.input.snapshot().variant).toBe('direWolf');
      expect(battle.input.confirmTargeting?.()).toBe(true);

      const moonSlots = battle.vm.hotbar('moon').tabs.flatMap((t) => t.slots.map((s) => s.choice.action));
      expect(moonSlots).toContain('direBite');
      expect(moonSlots).toContain('revertWildShape');

      // On next turn, test non-Moon druid (level 2): only wolf is unlocked, so no picker
      battle.send({ t: 'endTurn', actor: 'moon' });
      advanceToActor(battle, 'base');

      const baseWsSlot = battle.vm
        .hotbar('base')
        .tabs.flatMap((t) => t.slots)
        .find((s) => s.choice.action === 'wildShape');
      expect(baseWsSlot).toMatchObject({ enabled: true, choice: { variant: 'wolf' } });
      expect(baseWsSlot?.variants).toBeUndefined();

      battle.input.beginAction({ action: 'wildShape' }, 'base');
      expect(battle.input.snapshot().variant).toBe('wolf');
      expect(battle.input.confirmTargeting?.()).toBe(true);
      expect(battle.vm.hotbar('base').tabs.flatMap((t) => t.slots.map((s) => s.choice.action))).toContain('beastBite');

      // Advance back to moon and test revertWildShape
      battle.send({ t: 'endTurn', actor: 'base' });
      advanceToActor(battle, 'moon');
      const rev = battle.send({ t: 'useAction', actor: 'moon', action: 'revertWildShape', targets: {} });
      expect(rev.ok).toBe(true);
      expect(battle.vm.hotbar('moon').tabs.flatMap((t) => t.slots.map((s) => s.choice.action))).not.toContain(
        'direBite',
      );
    } finally {
      battle.dispose();
    }
  });

  it('Cleric divineOrderId: Protector grants heavy armor/martial weapons, Thaumaturge grants +1 cantrip, old drafts remain valid', () => {
    const clericCls = must(stage0.classes.cleric, 'clericCls');
    const protOpts = levelOptions(stage0, clericCls, 5, 'lifeDomain', 'divineOrderProtector');
    const thauOpts = levelOptions(stage0, clericCls, 5, 'lifeDomain', 'divineOrderThaumaturge');

    expect(protOpts.divineOrders).toEqual(['divineOrderProtector', 'divineOrderThaumaturge']);
    expect(protOpts.armor).toContain('heavy');
    expect(protOpts.weapons).toContain('martial');
    expect(thauOpts.armor).not.toContain('heavy');
    expect(thauOpts.weapons).not.toContain('martial');
    expect(thauOpts.cantripLimit).toBe(protOpts.cantripLimit + 1);

    // Default cleric draft uses Protector and can equip heavy armor (chainMail) & martial weapon (longsword)
    const protDraft = createDefaultDraft('cleric', stage0, { level: 5 });
    expect(protDraft.divineOrderId).toBe('divineOrderProtector');
    const heavyProt = {
      ...protDraft,
      equipment: { ...protDraft.equipment, body: 'chainMail', mainHand: 'longsword' },
    };
    expect(validateCharacterDraft(heavyProt, stage0).errors).toEqual([]);
    expect(buildCreatureTemplate(heavyProt, stage0).features).toContain('divineOrderProtector');

    // Thaumaturge cannot wear heavy armor, CAN pick +1 extra cantrip
    const thauDraft = {
      ...protDraft,
      divineOrderId: 'divineOrderThaumaturge',
      cantrips: thauOpts.cantrips.slice(0, thauOpts.cantripLimit),
    };
    expect(validateCharacterDraft(thauDraft, stage0).errors).toEqual([]);
    expect(buildCreatureTemplate(thauDraft, stage0).features).toContain('divineOrderThaumaturge');
    expect(
      validateCharacterDraft({ ...thauDraft, equipment: { ...thauDraft.equipment, body: 'chainMail' } }, stage0).ok,
    ).toBe(false);

    // Backward compatibility: saved draft with undefined divineOrderId validates & defaults to Protector
    const { divineOrderId: _omitted, ...legacyDraft } = protDraft;
    expect(validateCharacterDraft(legacyDraft, stage0).errors).toEqual([]);
    expect(buildCreatureTemplate(legacyDraft, stage0).features).toContain('divineOrderProtector');

    // Invalid divineOrderId rejected on cleric and on non-cleric
    expect(validateCharacterDraft({ ...protDraft, divineOrderId: 'notReal' }, stage0).ok).toBe(false);
    const fighterDraft = createDefaultDraft('fighter', stage0, { level: 5 });
    expect(validateCharacterDraft({ ...fighterDraft, divineOrderId: 'divineOrderProtector' }, stage0).ok).toBe(false);
  });

  it('all 12 PRESET_CLASS_ARCHETYPES are level 5 parity and all 20 presets validate cleanly', () => {
    expect(PRESET_CLASS_ARCHETYPES).toHaveLength(12);
    for (const preset of PRESET_CLASS_ARCHETYPES) {
      expect(preset.level, preset.id).toBe(5);
      const draft = createArchetypeDraft(preset.id, stage0);
      expect(draft.level, preset.id).toBe(5);
      const res = validateCharacterDraft(draft, stage0);
      expect(res.errors, preset.id).toEqual([]);
      const tmpl = buildCreatureTemplate(draft, stage0);
      expect(tmpl.classes?.[0]?.level, preset.id).toBe(5);
      expect(computeCharacterPreview(draft, stage0).proficiencyBonus).toBe(3);
    }
    const cleric = createArchetypeDraft('classCleric', stage0);
    expect(cleric.spells).toEqual(expect.arrayContaining(['spiritGuardians', 'spiritualWeapon', 'guidingBolt']));
    for (const hero of PRESET_ACADEMY_HEROES) {
      expect(validateCharacterDraft(createArchetypeDraft(hero.id, stage0), stage0).errors).toEqual([]);
    }
  });

  it('AI casts spiritualWeapon next to an enemy, then moves and strikes with spiritualWeaponToken', () => {
    const clericDraft = createArchetypeDraft('classCleric', stage0);
    clericDraft.spells = ['spiritualWeapon'];
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'ai-sw-test',
        alpha: [{ slotId: 'cleric', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: clericDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'cleric');
      const cmd = chooseAiCommand(battle.getState(), 'cleric', battle.content, battle.map);
      expect(cmd).toMatchObject({ t: 'useAction', actor: 'cleric', action: 'spiritualWeapon' });
      const res = battle.send(cmd);
      expect(res.ok).toBe(true);

      const token = must(
        Object.values(battle.getState().entities).find((e) => e.templateId === 'spiritualWeaponToken'),
        'spiritualWeaponToken',
      );
      const tokenId = token.id;

      // End cleric's turn so AI runs spiritualWeaponToken's turn
      battle.send({ t: 'endTurn', actor: 'cleric' });
      expect(battle.getState().combat?.turn.actorId).toBe(tokenId);

      // Token should move if needed and strike with spiritualWeaponStrike!
      let struck = false;
      for (let step = 0; step < 6; step++) {
        if (battle.getState().combat?.turn.actorId !== tokenId) break;
        const tCmd = chooseAiCommand(battle.getState(), tokenId, battle.content, battle.map);
        if (tCmd.t === 'useAction' && tCmd.action === 'spiritualWeaponStrike') struck = true;
        expect(battle.send(tCmd).ok).toBe(true);
        if (tCmd.t === 'endTurn') break;
      }
      expect(struck).toBe(true);
    } finally {
      battle.dispose();
    }
  });

  it('AI Circle of the Moon druid shifts into direWolf via wildShape and attacks with direBite', () => {
    const moonDraft = createArchetypeDraft('classDruid', stage0);
    moonDraft.spells = [];
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'ai-moon-ws',
        alpha: [{ slotId: 'druid', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: moonDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'druid');
      // Moon spells are always prepared. Exercise the wild shape fallback after spell slots run out.
      const state = structuredClone(battle.getState());
      const slots = must(state.entities.druid?.resources.spellSlot, 'Moon slots');
      slots.current = 0;
      slots.byLevel?.fill(0);
      battle.debug.load(state);
      const first = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(first).toMatchObject({ t: 'useAction', actor: 'druid', action: 'wildShape', variant: 'direWolf' });
      expect(battle.send(first).ok).toBe(true);

      // Let druid run across up to 2 rounds until it strikes with direBite
      let bit = false;
      for (let step = 0; step < 12 && !bit; step++) {
        const cur = battle.getState().combat?.turn.actorId;
        if (!cur) break;
        if (cur !== 'druid') {
          battle.send({ t: 'endTurn', actor: cur });
          continue;
        }
        const cmd = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
        if (cmd.t === 'useAction' && cmd.action === 'direBite') bit = true;
        expect(battle.send(cmd).ok).toBe(true);
      }
      expect(bit).toBe(true);
    } finally {
      battle.dispose();
    }
  });

  it('AI uses moveMoonbeam to reposition active moonbeam onto enemies and moveHex after marked foe dies', () => {
    const druidDraft = createArchetypeDraft('classDruid', stage0);
    druidDraft.spells = ['moonbeam'];
    const warlockDraft = createArchetypeDraft('classWarlock', stage0);
    warlockDraft.spells = ['hex'];

    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'ai-reposition',
        alpha: [
          { slotId: 'druid', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: druidDraft } },
          { slotId: 'warlock', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: warlockDraft } },
        ],
        beta: [
          { slotId: 'foe1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
          { slotId: 'foe2', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      // 1) Move Moonbeam: cast moonbeam away from enemies and self, then verify AI uses moveMoonbeam onto foe1/foe2
      advanceToActor(battle, 'druid');
      const dPos = must(battle.getState().entities.druid, 'druid').pos;
      const castBeam = battle.send({
        t: 'useAction',
        actor: 'druid',
        action: 'moonbeam',
        targets: { point: { x: dPos.x, y: dPos.y, z: dPos.z + 4 } },
      });
      expect(castBeam.ok).toBe(true);
      battle.send({ t: 'endTurn', actor: 'druid' });

      // 2) Move Hex: warlock casts hex on foe1, foe1 dies, next turn AI uses moveHex onto foe2
      advanceToActor(battle, 'warlock');
      const castHex = battle.send({
        t: 'useAction',
        actor: 'warlock',
        action: 'hex',
        variant: 'str',
        targets: { entities: ['foe1'] },
      });
      expect(castHex.ok).toBe(true);
      battle.send({ t: 'endTurn', actor: 'warlock' });

      // Kill foe1 so moveHex becomes available
      const st = structuredClone(battle.getState());
      killCreature(st, 'foe1', battle.content, []);
      // A Fiend also knows Fireball. Moving the existing Hex requires no new pact slot.
      const slots = must(st.entities.warlock?.resources.spellSlot, 'Pact slots');
      slots.current = 0;
      slots.byLevel?.fill(0);
      battle.debug.load(st);

      advanceToActor(battle, 'druid');
      // Prevent druid from choosing wildShape first so we verify moveMoonbeam scoring directly
      const dSt = structuredClone(battle.getState());
      must(dSt.entities.druid, 'druid').resources.wildShape = { current: 0, max: 2 };
      battle.debug.load(dSt);
      const beamCmd = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(beamCmd).toMatchObject({ t: 'useAction', actor: 'druid', action: 'moveMoonbeam' });
      expect(battle.send(beamCmd).ok).toBe(true);
      battle.send({ t: 'endTurn', actor: 'druid' });

      advanceToActor(battle, 'warlock');
      const hexMoveCmd = chooseAiCommand(battle.getState(), 'warlock', battle.content, battle.map);
      expect(hexMoveCmd).toMatchObject({
        t: 'useAction',
        actor: 'warlock',
        action: 'moveHex',
        targets: { entities: ['foe2'] },
      });
      expect(battle.send(hexMoveCmd).ok).toBe(true);
    } finally {
      battle.dispose();
    }
  });

  it('damageOf reflects damageBonus modifiers (agonizingBlast, hex, rage), tollTheDead d8/d12, and shillelagh spellcasting ability', () => {
    const warlockDraft = createArchetypeDraft('classWarlock', stage0);
    // Shillelagh needs wood, not the preset's pact rapier.
    warlockDraft.equipment.mainHand = 'quarterstaff';
    const barbDraft = createArchetypeDraft('classBarbarian', stage0);
    const clericDraft = createArchetypeDraft('classCleric', stage0);
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'dmg-preview',
        alpha: [
          { slotId: 'warlock', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: warlockDraft } },
          { slotId: 'barb', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: barbDraft } },
          { slotId: 'cleric', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: clericDraft } },
        ],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      const s = structuredClone(battle.getState());
      const content = battle.content;

      // 1) Agonizing Blast adds CHA mod to Eldritch Blast damage preview
      const eb = must(content.actions.eldritchBlast, 'eldritchBlast');
      const ebDmg = must(damageOf(s, content, 'warlock', eb, 'foe'), 'ebDmg');
      expect(ebDmg.dice).toMatch(/^1d10\+[1-9]\d*$/);

      // 2) Hex adds 1d6 when target is hexed by warlock
      applyStatus(s, 'warlock', 'hexCaster', { sourceId: 'warlock' }, content, []);
      applyStatus(s, 'foe', 'hex', { sourceId: 'warlock' }, content, []);
      const hexedEbDmg = must(damageOf(s, content, 'warlock', eb, 'foe'), 'hexedEbDmg');
      expect(hexedEbDmg.dice).toContain('1d6');
      expect(hexedEbDmg.avg).toBeCloseTo(ebDmg.avg + 3.5, 5);

      // 3) Rage adds +2 melee STR damage to Barbarian
      const melee = must(content.actions.meleeAttack, 'meleeAttack');
      const calmDmg = must(damageOf(s, content, 'barb', melee, 'foe'), 'calmDmg');
      applyStatus(s, 'barb', 'rage', { sourceId: 'barb' }, content, []);
      const rageDmg = must(damageOf(s, content, 'barb', melee, 'foe'), 'rageDmg');
      expect(rageDmg.avg).toBeCloseTo(calmDmg.avg + 2, 5);

      // 4) Toll the Dead uses 2d8 at level 5 on full-HP target, 2d12 on injured target
      const toll = must(content.actions.tollTheDead, 'tollTheDead');
      const fullToll = damageOf(s, content, 'cleric', toll, 'foe');
      expect(fullToll?.dice).toBe('2d8');
      const foeEnt = must(s.entities.foe, 'foe');
      foeEnt.hp.current = foeEnt.hp.max - 1;
      const injuredToll = damageOf(s, content, 'cleric', toll, 'foe');
      expect(injuredToll?.dice).toBe('2d12');

      // 5) Shillelagh uses the creature's actual spellcasting ability (CHA for warlock, not hardcoded WIS!)
      const warlockEnt = must(s.entities.warlock, 'warlock');
      warlockEnt.abilities.cha = 20; // +5
      warlockEnt.abilities.wis = 8; // -1
      warlockEnt.abilities.str = 8; // -1
      applyStatus(s, 'warlock', 'shillelagh', { sourceId: 'warlock', params: { type: 'force' } }, content, []);
      const shilDmg = damageOf(s, content, 'warlock', melee);
      expect(shilDmg?.dice).toBe('1d10+5');
      expect(shilDmg?.type).toBe('force');
    } finally {
      battle.dispose();
    }
  });

  it('divineOrderThaumaturge Creator clerics get exact base + 1 cantrips (no double-grant)', () => {
    const clericCls = must(stage0.classes.cleric, 'clericCls');
    for (const level of [1, 3, 5] as const) {
      const baseOpts = levelOptions(
        stage0,
        clericCls,
        level,
        level >= 3 ? 'lifeDomain' : undefined,
        'divineOrderProtector',
      );
      const thauOpts = levelOptions(
        stage0,
        clericCls,
        level,
        level >= 3 ? 'lifeDomain' : undefined,
        'divineOrderThaumaturge',
      );
      const baseDraft = createDefaultDraft('cleric', stage0, { level });
      const thauDraft = {
        ...baseDraft,
        divineOrderId: 'divineOrderThaumaturge',
        cantrips: thauOpts.cantrips.slice(0, thauOpts.cantripLimit),
      };
      expect(validateCharacterDraft(thauDraft, stage0).errors, `lv${level}`).toEqual([]);
      const preview = computeCharacterPreview(thauDraft, stage0);
      const clericCantrips = new Set([
        ...(stage0.lists.clericCantrips?.items ?? []),
        ...(stage0.lists.clericCoreCantrips?.items ?? []),
      ]);
      const knownCantrips = preview.actions.filter(
        (id) => clericCantrips.has(id) && stage0.actions[id]?.spell?.level === 0,
      );
      expect(knownCantrips.length, `lv${level} cantrip count`).toBe(baseOpts.cantripLimit + 1);
      expect(thauOpts.cantripLimit).toBe(baseOpts.cantripLimit + 1);
    }
    const clericPreset = PRESET_CLASS_ARCHETYPES.find((p) => p.id === 'classCleric');
    expect(clericPreset && 'spells' in clericPreset ? clericPreset.spells : []).not.toContain('bless');
    expect(clericPreset && 'spells' in clericPreset ? clericPreset.spells : []).not.toContain('cureWounds');
    const druidDraft = createArchetypeDraft('classDruid', stage0);
    expect(druidDraft.cantrips).not.toContain('starryWisp'); // Granted by the Moon circle; don't spend a pick twice.
    expect(buildCreatureTemplate(druidDraft, stage0).actions).toContain('starryWisp');
  });

  it('College of Lore Bard routes bonus skills into proficiencies.skills and leaks zero skills/tools into weapons', () => {
    const bardDraft = createArchetypeDraft('classBard', stage0);
    const tmpl = buildCreatureTemplate(bardDraft, stage0);
    for (const sk of ['arcana', 'history', 'insight'] as const) {
      expect(tmpl.proficiencies.skills[sk]).toBeGreaterThanOrEqual(1);
      expect(tmpl.proficiencies.weapons).not.toContain(sk);
    }
    expect(tmpl.proficiencies.weapons).not.toContain('perception');
    expect(tmpl.proficiencies.weapons).not.toContain('disguiseKit');
    expect(tmpl.proficiencies.weapons).not.toContain('poisonersKit');
    expect(tmpl.proficiencies.weapons).not.toContain('thievesTools');

    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'bard-lore-sheet',
        alpha: [{ slotId: 'bard', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: bardDraft } }],
        beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
      },
      { autoAi: false },
    );
    try {
      const sheet = must(battle.vm.characterSheet('bard'), 'bard sheet');
      const weaponKeys = sheet.proficiencies.weapons.map((w) => ('key' in w ? w.key : w.text));
      expect(weaponKeys).not.toContain('rules.weapon.arcana');
      expect(weaponKeys).not.toContain('rules.weapon.history');
      expect(weaponKeys).not.toContain('rules.weapon.insight');
      for (const sk of ['arcana', 'history', 'insight'] as const) {
        expect(sheet.skills.find((x) => x.skill === sk)?.rank).toBeGreaterThanOrEqual(1);
      }
      expect(
        ownActions(battle.getState(), must(battle.getState().entities.bard, 'bard'), battle.content).length,
      ).toBeGreaterThan(0);
    } finally {
      battle.dispose();
    }
  });

  it('AI moveMoonbeam measures range from beam.center and never emits a 0m stationary no-op move', () => {
    const druidDraft = createArchetypeDraft('classDruid', stage0);
    druidDraft.spells = ['moonbeam'];
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'moonbeam-origin',
        alpha: [{ slotId: 'druid', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: druidDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'druid');
      const st: GameState = structuredClone(battle.getState());
      const druid = must(st.entities.druid, 'druid');
      const foe = must(st.entities.foe, 'foe');
      druid.resources.wildShape = { current: 0, max: 2 };
      druid.concentration = { actionId: 'moonbeam', statusIds: [], slotLevel: 2 };
      druid.grantedActions = [
        {
          id: 'g-mb',
          action: 'moveMoonbeam',
          sourceId: 'druid',
          duration: 'concentration',
          concentrationOf: 'druid',
        },
      ];
      // Beam already sits directly on foe -> moveMoonbeam must NOT be chosen (no 0m no-op).
      st.hazards = [
        {
          id: 'mb',
          hazard: 'moonbeam',
          center: { ...foe.pos },
          radius: 1.5,
          ownerId: 'druid',
          concentrationOf: 'druid',
          slotLevel: 2,
        },
      ];
      battle.debug.load(st);
      const noopCmd = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(noopCmd.t === 'useAction' && noopCmd.action === 'moveMoonbeam').toBe(false);

      // Put druid > 18m from foe on clear courtyard lane while beam sits 8m from foe: AI must still find moveMoonbeam!
      const farSt: GameState = structuredClone(battle.getState());
      must(farSt.entities.druid, 'druid').pos = { x: 16, y: 0, z: 6 };
      must(farSt.entities.foe, 'foe').pos = { x: 16, y: 0, z: 25 };
      farSt.hazards = [
        {
          id: 'mb',
          hazard: 'moonbeam',
          center: { x: 16, y: 0, z: 17 },
          radius: 1.5,
          ownerId: 'druid',
          concentrationOf: 'druid',
          slotLevel: 2,
        },
      ];
      battle.debug.load(farSt);
      const beamCmd = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(beamCmd).toMatchObject({ t: 'useAction', actor: 'druid', action: 'moveMoonbeam' });
    } finally {
      battle.dispose();
    }
  });

  it('AI Circle of the Moon druid prefers ranged concentration spell on turn 1 at full HP and reverts to heal a downed ally', () => {
    const moonDraft = createArchetypeDraft('classDruid', stage0);
    moonDraft.spells = ['moonbeam', 'faerieFire', 'healingWord'];
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'spectate',
        preset: 'sakura',
        seed: 'moon-t1-spell',
        alpha: [
          { slotId: 'druid', team: 'alpha', controller: 'ai', source: { kind: 'custom', draft: moonDraft } },
          {
            slotId: 'ally',
            team: 'alpha',
            controller: 'ai',
            source: { kind: 'template', templateId: 'banditBruiser' },
          },
        ],
        beta: [
          { slotId: 'foe1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
          { slotId: 'foe2', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'druid');
      const t1 = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(t1.t === 'useAction' && (t1.action === 'moonbeam' || t1.action === 'faerieFire')).toBe(true);

      // Now transform into direWolf, down an ally far away (healingWord blocked in beast form), verify revertWildShape!
      const ws = battle.send({ t: 'useAction', actor: 'druid', action: 'wildShape', variant: 'direWolf', targets: {} });
      expect(ws.ok).toBe(true);
      const st: GameState = structuredClone(battle.getState());
      const ally = must(st.entities.ally, 'ally');
      ally.hp.current = 0;
      ally.life.state = 'downed';
      const d = must(st.entities.druid, 'druid');
      d.pos = { x: 16, y: 0, z: 6 };
      ally.pos = { x: 16, y: 0, z: 23.5 };
      if (st.combat) st.combat.turn.bonusUsed = false;
      battle.debug.load(st);
      const revCmd = chooseAiCommand(battle.getState(), 'druid', battle.content, battle.map);
      expect(revCmd).toMatchObject({ t: 'useAction', actor: 'druid', action: 'revertWildShape' });
    } finally {
      battle.dispose();
    }
  });

  it('prop attack log resolves target name (never literal {target}), characterSheet sets spiritual-weapon portrait, live.setNpcSpeed guards invalid values, and local.ts ignores non-ephemeral summons', () => {
    const clericDraft = createArchetypeDraft('classCleric', stage0);
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'prop-log-fix',
        alpha: [{ slotId: 'cleric', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: clericDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      advanceToActor(battle, 'cleric');
      const prop = must(
        battle.map.def.props.find((p) => p.kind === 'barrel_oil'),
        'barrel_oil',
      );
      const st = structuredClone(battle.getState());
      must(st.entities.cleric, 'cleric').pos = { x: prop.pos.x + 1.5, y: prop.pos.y, z: prop.pos.z };
      battle.debug.load(st);
      const atk = battle.send({
        t: 'useAction',
        actor: 'cleric',
        action: 'meleeAttack',
        targets: { props: [prop.id] },
      });
      expect(atk.ok).toBe(true);
      const rollLine = battle.vm.combatLog().find((l) => l.kind === 'roll' && l.roll?.kind === 'attack');
      expect(rollLine?.text).toMatchObject({ key: 'ui.log.roll.attack' });
      if (rollLine && 'key' in rollLine.text && rollLine.text.params) {
        expect(rollLine.text.params.target).toBeDefined();
        expect(rollLine.text.params.target).toMatchObject({ key: 'content.campaign-stage0.prop.barrel_oil.name' });
      }

      // spiritualWeaponToken characterSheet uses 'spiritual-weapon' portrait
      const cast = battle.send({
        t: 'useAction',
        actor: 'cleric',
        action: 'spiritualWeapon',
        targets: { point: { x: prop.pos.x + 3, y: prop.pos.y, z: prop.pos.z } },
      });
      expect(cast.ok).toBe(true);
      const token = must(
        Object.values(battle.getState().entities).find((e) => e.templateId === 'spiritualWeaponToken'),
        'spiritualWeaponToken',
      );
      expect(battle.vm.characterSheet(token.id)?.portrait).toBe('spiritual-weapon');

      // live.setNpcSpeed guards invalid values
      const live = createLivePositions({
        getState: () => battle.getState(),
        map: battle.map,
        clock: () => 0,
        onZone: () => {},
      });
      live.setNpcSpeed(Number.NaN as NpcSpeedMultiplier);
      live.setNpcSpeed(0 as NpcSpeedMultiplier);
      live.setNpcSpeed(-2 as NpcSpeedMultiplier);
      expect(live.npcSpeed).toBe(1);

      // local.ts ignores non-ephemeral summons when checking alive combatants
      const endSt = structuredClone(battle.getState());
      const sw = must(endSt.entities[token.id], 'sw');
      if (sw.summon) delete sw.summon.ephemeral;
      const cl = must(endSt.entities.cleric, 'cl');
      cl.hp.current = 0;
      cl.life.state = 'downed';
      const endRes = applySessionCommand(endSt, { t: 'endTurn', actor: 'cleric' }, battle.content, battle.map);
      expect(endRes.ok).toBe(true);
      if (endRes.ok) {
        expect(endRes.state.mode).toBe('ended');
        expect(endRes.state.flags['scene.outcome']).toBe('defeat');
      }
    } finally {
      battle.dispose();
    }
  });
});
