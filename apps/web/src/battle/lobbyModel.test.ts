import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { BATTLE_ENEMIES } from '@luprodo/content';
import {
  ALL_BATTLE_PRESETS,
  createArchetypeDraft,
  listEncounterPresets,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  validateBattleConfig,
} from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { appContent, appT } from '../content';
import { createGameSession } from '../session';
import {
  applyArena,
  applyBattleMode,
  applyEncounterPreset,
  arenaCaps,
  autoMatchBetaTeam,
  BATTLE_MODES,
  cachedCharacterPreview,
  configsEqual,
  createInitialBattleConfig,
  formatCr,
  makeArchetypeSlot,
  makeCustomSlot,
  removeSlot,
  resolveAcademyHeroes,
  resolveArenas,
  resolveClassArchetypes,
  resolveEnemies,
  resolveHeroes,
  setSlotController,
  slotStats,
  summarizeTeam,
  toggleHouseRule,
} from './lobbyModel';

const PORTRAITS_DIR = resolve(import.meta.dirname, '../../public/assets/art/portraits/painted');

describe('battle lobby model', () => {
  const content = appContent();

  it('displays equipped AC including Defense and the Dexterity modifier', () => {
    expect(createInitialBattleConfig(content).alpha.map((s) => slotStats(s, content).ac)).toEqual([19, 14]);
    const heroes = resolveHeroes(content);
    expect(Object.fromEntries(heroes.map((h) => [h.templateId, h.ac]))).toEqual({
      kairen: 19,
      ilvera: 14,
      tamir: 15,
      pim: 11,
    });
  });

  it('resolves existing portrait files for all heroes and enemies', () => {
    for (const h of resolveHeroes(content)) {
      expect(h.portrait, `missing portrait for hero ${h.templateId}`).toBeTruthy();
      expect(existsSync(resolve(PORTRAITS_DIR, `${h.portrait}.webp`)), `broken portrait ${h.portrait}.webp`).toBe(true);
    }
    for (const e of resolveEnemies(content)) {
      expect(e.portrait, `missing portrait for enemy ${e.templateId}`).toBeTruthy();
      expect(existsSync(resolve(PORTRAITS_DIR, `${e.portrait}.webp`)), `broken portrait ${e.portrait}.webp`).toBe(true);
    }
  });
  it('exposes all 6 arenas and 12 bestiary enemies', () => {
    const arenas = resolveArenas(content);
    expect(arenas.map((a) => a.id)).toEqual([
      'trialCourtyard',
      'academyHall',
      'provincialRoad',
      'throneHall',
      'astralBridge',
      'caravanAmbush',
    ]);
    for (const a of arenas) {
      expect(a.spawnCapacity.alpha).toBeGreaterThanOrEqual(4);
      expect(a.spawnCapacity.beta).toBeGreaterThanOrEqual(4);
    }

    const enemies = resolveEnemies(content);
    expect(enemies.length).toBeGreaterThanOrEqual(BATTLE_ENEMIES.length);
    const ids = new Set(enemies.map((e) => e.templateId));
    for (const meta of BATTLE_ENEMIES) {
      expect(ids.has(meta.templateId)).toBe(true);
    }
    expect(formatCr(0.125)).toBe('1/8');
    expect(formatCr(0.25)).toBe('1/4');
    expect(formatCr(0.5)).toBe('1/2');
    expect(formatCr(2)).toBe('2');
  });

  it('builds a valid initial config and switches battle modes cleanly', () => {
    const base = createInitialBattleConfig(content);
    expect(validateBattleConfig(base, content)).toEqual({ ok: true, errors: [] });

    for (const mode of BATTLE_MODES) {
      const next = applyBattleMode(base, mode);
      expect(validateBattleConfig(next, content)).toEqual({ ok: true, errors: [] });
      if (mode === 'pve') {
        expect(next.alpha.every((s) => s.controller === 'p1')).toBe(true);
        expect(next.beta.every((s) => s.controller === 'ai')).toBe(true);
      } else if (mode === 'pvp') {
        expect(next.alpha.every((s) => s.controller === 'p1')).toBe(true);
        expect(next.beta.every((s) => s.controller === 'p2')).toBe(true);
      } else if (mode === 'coop') {
        expect(next.alpha.map((s) => s.controller)).toEqual(['p1', 'p2']);
        expect(next.beta.every((s) => s.controller === 'ai')).toBe(true);
      } else if (mode === 'spectate') {
        expect([...next.alpha, ...next.beta].every((s) => s.controller === 'ai')).toBe(true);
      }
    }
  });

  it('separates 8 Academy heroes from 12 class archetypes with cached stats and RU/EN labels', () => {
    const tRu = appT('ru');
    const tEn = appT('en');

    const academy = resolveAcademyHeroes(content);
    const archetypes = resolveClassArchetypes(content);
    expect(academy.map((h) => h.id)).toEqual(PRESET_ACADEMY_HEROES.map((h) => h.id));
    expect(academy).toHaveLength(8);
    expect(archetypes.map((a) => a.id)).toEqual(PRESET_CLASS_ARCHETYPES.map((a) => a.id));
    expect(archetypes).toHaveLength(12);
    expect(new Set(archetypes.map((a) => a.classId)).size).toBe(12);

    // Cached references remain stable across calls.
    expect(resolveAcademyHeroes(content)).toBe(academy);
    expect(resolveClassArchetypes(content)).toBe(archetypes);

    const cfg = createInitialBattleConfig(content);
    for (const item of [...academy, ...archetypes]) {
      expect(existsSync(resolve(PORTRAITS_DIR, `${item.portraitId}.webp`)), `broken ${item.portraitId}.webp`).toBe(
        true,
      );
      expect(item.hp).toBeGreaterThan(0);
      expect(item.ac).toBeGreaterThanOrEqual(10);
      expect(tRu(`ui.archetype.${item.id}`)).not.toBe(`ui.archetype.${item.id}`);
      expect(tEn(`ui.archetype.${item.id}`)).not.toBe(`ui.archetype.${item.id}`);

      const slot = makeArchetypeSlot(cfg, 'alpha', item.id, content, tRu(`ui.archetype.${item.id}`));
      expect(validateBattleConfig({ ...cfg, alpha: [slot] }, content).ok).toBe(true);
      if (slot.source.kind === 'custom') {
        const p1 = cachedCharacterPreview(slot.source.draft, content);
        const p2 = cachedCharacterPreview(slot.source.draft, content);
        const pClone = cachedCharacterPreview({ ...slot.source.draft }, content);
        expect(p1).toBe(p2);
        expect(pClone).toBe(p1);
        expect(slotStats(slot, content)).toMatchObject({ hp: item.hp, ac: item.ac, level: item.level });
      }
    }
    expect(academy.length + archetypes.length).toBe(ALL_BATTLE_PRESETS.length);
  });

  it('compares BattleConfig canonically regardless of key order or undefined fields', () => {
    const base = createInitialBattleConfig(content);
    const reordered = {
      beta: base.beta,
      alpha: base.alpha,
      houseRules: Object.fromEntries(Object.entries(base.houseRules ?? {}).reverse()) as typeof base.houseRules,
      seed: base.seed,
      mode: base.mode,
      preset: base.preset,
      arenaId: base.arenaId,
      localPlayerId: undefined,
    };
    expect(configsEqual(base, reordered)).toBe(true);
    expect(configsEqual(base, { ...reordered, seed: 'other-seed' })).toBe(false);
    expect(configsEqual(base, toggleHouseRule(base, 'karmicDice'))).toBe(false);
  });

  it('trims alpha and beta to the target arena real spawn capacity', () => {
    const baseMap = content.maps.trialCourtyard;
    if (!baseMap) throw new Error('missing trialCourtyard map');
    const tinyMap = {
      ...baseMap,
      id: 'tinyDuel',
      spawns: [
        ...baseMap.spawns.filter((s) => s.faction === 'party').slice(0, 2),
        ...baseMap.spawns.filter((s) => s.faction === 'hostile').slice(0, 2),
      ],
    };
    const customContent = { ...content, maps: { ...content.maps, tinyDuel: tinyMap } };
    const tinyArena = resolveArenas(customContent).find((a) => a.id === 'tinyDuel');
    expect(arenaCaps(tinyArena)).toEqual({ alpha: 2, beta: 2 });

    let cfg = createInitialBattleConfig(customContent);
    cfg = {
      ...cfg,
      alpha: [
        ...cfg.alpha,
        makeArchetypeSlot(cfg, 'alpha', 'vanguard', customContent),
        makeArchetypeSlot(cfg, 'alpha', 'sunCleric', customContent),
      ],
    };
    expect(cfg.alpha.length).toBe(4);
    expect(cfg.beta.length).toBe(3);

    const trimmed = applyArena(cfg, 'tinyDuel', customContent);
    expect(trimmed.arenaId).toBe('tinyDuel');
    expect(trimmed.alpha.length).toBe(2);
    expect(trimmed.beta.length).toBe(2);
    expect(validateBattleConfig(trimmed, customContent).ok).toBe(true);
  });

  it('supports all 13 encounter presets, archetypes, slot overrides, and house rules', () => {
    const tRu = appT('ru');
    const tEn = appT('en');
    const presets = listEncounterPresets(content);
    expect(presets).toHaveLength(13);

    let cfg = createInitialBattleConfig(content);
    for (const preset of presets) {
      expect(tRu(`ui.lobby.enc.${preset.id}`)).not.toBe(`ui.lobby.enc.${preset.id}`);
      expect(tEn(`ui.lobby.enc.${preset.id}`)).not.toBe(`ui.lobby.enc.${preset.id}`);
      cfg = applyEncounterPreset(cfg, preset.templateIds);
      expect(cfg.beta.length).toBe(preset.templateIds.length);
      expect(validateBattleConfig(cfg, content).ok).toBe(true);
    }

    const arch = PRESET_CLASS_ARCHETYPES[0];
    cfg = { ...cfg, alpha: [...cfg.alpha, makeArchetypeSlot(cfg, 'alpha', arch.id, content, 'Vanguard')] };
    expect(validateBattleConfig(cfg, content).ok).toBe(true);

    const targetId = cfg.alpha[0]?.slotId ?? 'alpha_1';
    cfg = setSlotController(cfg, 'alpha', targetId, 'p2');
    expect(cfg.alpha[0]?.controller).toBe('p2');

    cfg = toggleHouseRule(cfg, 'karmicDice');
    expect(cfg.houseRules?.karmicDice).toBe(true);

    const emptied = cfg.alpha.reduce((acc, s) => removeSlot(acc, 'alpha', s.slotId), cfg);
    expect(validateBattleConfig(emptied, content).ok).toBe(false);
  });

  it('launches a live battle session through createGameSession', () => {
    const cfg = createInitialBattleConfig(content);
    const game = createGameSession({ cp: 'combat', battleConfig: cfg, autoAi: false });
    const state = game.session.getState();
    expect(state.mode).toBe('combat');
    expect(state.mapId).toBe(cfg.arenaId);
    expect(Object.keys(state.entities).length).toBe(cfg.alpha.length + cfg.beta.length);
    game.session.dispose?.();
  });

  it('autoMatchBetaTeam scales from Level 1 through Level 3 up to Level 5 full parties', () => {
    const base = createInitialBattleConfig(content);
    const makePartyAtLevel = (
      ids: readonly (typeof PRESET_ACADEMY_HEROES)[number]['id'][],
      level: 1 | 2 | 3 | 4 | 5,
    ) => {
      let cfg = { ...base, alpha: [] as typeof base.alpha };
      for (const id of ids) {
        const raw = createArchetypeDraft(id, content);
        const draft = { ...raw, level };
        if (level < 3) delete draft.subclassId;
        if (level < 4) {
          delete draft.featId;
          delete draft.asiBonuses;
        }
        cfg = { ...cfg, alpha: [...cfg.alpha, makeCustomSlot(cfg, 'alpha', draft)] };
      }
      return cfg;
    };

    const lv1Cfg = autoMatchBetaTeam(makePartyAtLevel(['vanguard', 'shadowblade'], 1), content, 0);
    const lv3Cfg = autoMatchBetaTeam(
      makePartyAtLevel(['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'], 3),
      content,
      0,
    );
    const lv5Cfg = autoMatchBetaTeam(
      makePartyAtLevel(['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'], 5),
      content,
      0,
    );

    expect(validateBattleConfig(lv1Cfg, content)).toEqual({ ok: true, errors: [] });
    expect(validateBattleConfig(lv3Cfg, content)).toEqual({ ok: true, errors: [] });
    expect(validateBattleConfig(lv5Cfg, content)).toEqual({ ok: true, errors: [] });

    const lv1Sum = summarizeTeam(lv1Cfg.beta, content);
    const lv3Sum = summarizeTeam(lv3Cfg.beta, content);
    const lv5Sum = summarizeTeam(lv5Cfg.beta, content);

    // Level 1 small squad gets modest enemies; Level 3 scales up; Level 5 full party gets a genuinely tough squad.
    expect(lv1Sum.count).toBeGreaterThanOrEqual(2);
    expect(lv1Sum.count).toBeLessThanOrEqual(3);
    expect(lv1Sum.totalHp).toBeLessThan(65);
    expect(lv3Sum.totalHp).toBeGreaterThan(lv1Sum.totalHp);
    expect(lv5Sum.count).toBeGreaterThanOrEqual(4);
    expect(lv5Sum.totalHp).toBeGreaterThan(lv3Sum.totalHp);
    expect(lv5Sum.totalHp).toBeGreaterThanOrEqual(150);

    // Squads have tactical variety (not 6 copies of 1 monster) and exclude spiritualWeaponToken.
    for (const cfg of [lv1Cfg, lv3Cfg, lv5Cfg]) {
      const templateIds = cfg.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
      expect(templateIds).not.toContain('spiritualWeaponToken');
      expect(templateIds).not.toContain('arbiterHorven');
      expect(templateIds).not.toContain('caravanDriver');
      expect(new Set(templateIds).size).toBeGreaterThanOrEqual(2);
      expect(cfg.beta.every((s) => s.slotId.startsWith('beta_auto_'))).toBe(true);
    }
  });

  it('autoMatchBetaTeam respects arena cap, rotates variants, and assigns controllers by battle mode', () => {
    const baseMap = content.maps.trialCourtyard;
    if (!baseMap) throw new Error('missing trialCourtyard map');
    const tinyMap = {
      ...baseMap,
      id: 'cap3Arena',
      spawns: [
        ...baseMap.spawns.filter((s) => s.faction === 'party').slice(0, 4),
        ...baseMap.spawns.filter((s) => s.faction === 'hostile').slice(0, 3),
      ],
    };
    const customContent = { ...content, maps: { ...content.maps, cap3Arena: tinyMap } };

    let lv5 = {
      ...createInitialBattleConfig(customContent),
      arenaId: 'cap3Arena',
      alpha: [] as ReturnType<typeof createInitialBattleConfig>['alpha'],
    };
    for (const id of ['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const) {
      lv5 = {
        ...lv5,
        alpha: [...lv5.alpha, makeCustomSlot(lv5, 'alpha', { ...createArchetypeDraft(id, customContent), level: 5 })],
      };
    }

    const capped = autoMatchBetaTeam(lv5, customContent, 0);
    expect(capped.beta.length).toBeLessThanOrEqual(3);
    expect(validateBattleConfig(capped, customContent).ok).toBe(true);

    // Variants 0..3 rotate through distinct enemy compositions.
    const fullArena = { ...lv5, arenaId: 'trialCourtyard' };
    const signatures = [0, 1, 2, 3].map((v) =>
      autoMatchBetaTeam(fullArena, content, v)
        .beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))
        .sort()
        .join(','),
    );
    expect(new Set(signatures).size).toBeGreaterThanOrEqual(3);

    // Controller assignment follows battle mode (pvp -> p2, pve/coop/spectate -> ai).
    const pvp = autoMatchBetaTeam(applyBattleMode(fullArena, 'pvp'), content, 1);
    expect(pvp.beta.every((s) => s.controller === 'p2')).toBe(true);
    expect(validateBattleConfig(pvp, content).ok).toBe(true);

    const pve = autoMatchBetaTeam(applyBattleMode(fullArena, 'pve'), content, 1);
    expect(pve.beta.every((s) => s.controller === 'ai')).toBe(true);

    const spectate = autoMatchBetaTeam(applyBattleMode(fullArena, 'spectate'), content, 1);
    expect(spectate.beta.every((s) => s.controller === 'ai')).toBe(true);
    expect(validateBattleConfig(spectate, content).ok).toBe(true);

    // Empty alpha leaves config untouched.
    const emptyAlpha = { ...fullArena, alpha: [] };
    expect(autoMatchBetaTeam(emptyAlpha, content, 0)).toBe(emptyAlpha);
  });

  it('autoMatchBetaTeam safely handles NaN/Infinity variantIndex and corrupt alpha level without wiping beta', () => {
    const base = createInitialBattleConfig(content);
    for (const badVariant of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -2.9]) {
      const matched = autoMatchBetaTeam(base, content, badVariant);
      expect(matched.beta.length).toBeGreaterThan(0);
      expect(validateBattleConfig(matched, content).ok).toBe(true);
    }

    const corruptDraft = {
      ...createArchetypeDraft('vanguard', content),
      level: Number.NaN,
    };
    const corruptAlpha = {
      ...base,
      alpha: [makeCustomSlot(base, 'alpha', corruptDraft)],
    };
    const matchedNaNLevel = autoMatchBetaTeam(corruptAlpha, content, 0);
    expect(matchedNaNLevel.beta.length).toBeGreaterThan(0);
    expect(matchedNaNLevel.beta.every((s) => s.source.kind === 'template')).toBe(true);

    const infDraft = {
      ...createArchetypeDraft('sunCleric', content),
      level: Number.POSITIVE_INFINITY,
    };
    const matchedInfLevel = autoMatchBetaTeam(
      { ...base, alpha: [makeCustomSlot(base, 'alpha', infDraft)] },
      content,
      1,
    );
    expect(matchedInfLevel.beta.length).toBeGreaterThan(0);

    const tRu = appT('ru');
    const tEn = appT('en');
    expect(tRu('ui.lobby.role.boss')).toBe('Босс');
    expect(tEn('ui.lobby.role.boss')).toBe('Boss');
    expect(tRu('ui.lobby.role.tank')).toBe('Танк');
    expect(tEn('ui.lobby.role.tank')).toBe('Tank');
    expect(tRu('ui.lobby.role.skirmisher')).toBe('Застрельщик');
    expect(tEn('ui.lobby.role.skirmisher')).toBe('Skirmisher');
    expect(tRu('ui.lobby.role.caster')).toBe('Маг');
    expect(tEn('ui.lobby.role.caster')).toBe('Caster');
  });
});
