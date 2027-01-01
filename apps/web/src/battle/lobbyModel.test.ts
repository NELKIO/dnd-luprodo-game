import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BATTLE_ENEMIES } from '@luprodo/content';
import {
  ALL_BATTLE_PRESETS,
  type CombatantSlot,
  createArchetypeDraft,
  listEncounterPresets,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  validateBattleConfig,
} from '@luprodo/game';
import { executeEffect, type GameEvent, turnEndRules, turnStartRules } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { appContent, appT } from '../content';
import { createGameSession } from '../session';
import { portraitUrl } from './battlePortrait';
import {
  ARCHETYPE_LEVELS,
  ARENA_ENEMY_PROFILES,
  applyArena,
  applyBattleMode,
  applyEncounterPreset,
  arenaCaps,
  autoMatchBetaTeam,
  BATTLE_MODES,
  cachedCharacterPreview,
  canPlayBell,
  configsEqual,
  createInitialBattleConfig,
  encounterBudget,
  formatCr,
  makeArchetypeSlot,
  makeCustomSlot,
  makeTemplateSlot,
  mixedLevelRisk,
  removeSlot,
  resolveAcademyHeroes,
  resolveArenas,
  resolveClassArchetypes,
  resolveEnemies,
  resolveHeroes,
  setBell,
  setSlotController,
  slotStats,
  summarizeTeam,
  toggleHouseRule,
} from './lobbyModel';

const PORTRAITS_DIR = resolve(import.meta.dirname, '../../public/assets/art/portraits/painted');

describe('battle lobby model', () => {
  const content = appContent();

  it.each(['painted', 'manhwa'])('indexes the boss portraits for %s', (style) => {
    const root = resolve(PORTRAITS_DIR, '../..');
    const index = JSON.parse(readFileSync(resolve(root, 'index.json'), 'utf8'));
    for (const key of [
      'obsidian-dragon',
      'horned-abyssal-fiend',
      'arcane-archon',
      'titan-iron-golem',
      'archmage-of-eclipse',
    ]) {
      const file = `portraits/${style}/${key}.webp`;
      expect(index[`portraits/${style}`]).toContainEqual({ key, file });
      expect(existsSync(resolve(root, file))).toBe(true);
    }
  });

  it('flags wide spreads even in budget and below-Low auto matches for smaller spreads', () => {
    const budget = { low: 500, xp: 600 };
    expect(mixedLevelRisk([1, 1, 1, 20], budget, false)).toEqual({ min: 1, max: 20, belowLow: false });
    expect(mixedLevelRisk([6, 1], budget, true)).toBeDefined();
    const short = { low: 500, xp: 499 };
    expect(mixedLevelRisk([4, 5], short, true)).toEqual({ min: 4, max: 5, belowLow: true });
    expect(mixedLevelRisk([4, 5], short, false)).toBeUndefined();
    expect(mixedLevelRisk([4, 4], short, true)).toBeUndefined();
    expect(mixedLevelRisk([4, 5], { low: 500, xp: 500 }, true)).toBeUndefined();
  });

  it('displays equipped AC including Defense and the Dexterity modifier', () => {
    const initial = createInitialBattleConfig(content);
    expect(initial.arenaId).toBe('academyHall');
    expect(initial.alpha.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))).toEqual([
      'pim',
      'ilvera',
    ]);
    expect(initial.alpha.map((s) => slotStats(s, content).ac)).toEqual([11, 14]);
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
      const path = portraitUrl(e.portrait)?.split('?')[0]?.split('/assets/').at(-1);
      expect(path).toBeTruthy();
      expect(
        existsSync(resolve(import.meta.dirname, '../../public/assets', path ?? '')),
        `broken portrait ${e.portrait}.webp`,
      ).toBe(true);
    }
  });
  it('exposes all 9 arenas and every catalogued bestiary enemy', () => {
    const arenas = resolveArenas(content);
    expect(arenas.map((a) => a.id)).toEqual([
      'academyHall',
      'provincialRoad',
      'throneHall',
      'astralBridge',
      'caravanAmbush',
      'trialCourtyard',
      'floodedArchive',
      'skyOrrery',
      'eclipseForge',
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

  it('opts into the bell only on the bridge in PvE/PvP; changing arena or spectating removes it', () => {
    const base = createInitialBattleConfig(content);
    expect(setBell(base, true)).toEqual(base);
    const bridge = applyArena(base, 'astralBridge', content);
    expect(canPlayBell(bridge)).toBe(true);
    const bell = setBell(bridge, true);
    expect(bell.objective).toEqual({ kind: 'bell' });
    expect(applyBattleMode(bell, 'pvp').objective).toEqual(bell.objective);
    expect(applyBattleMode(bell, 'spectate')).not.toHaveProperty('objective');
    expect(applyBattleMode(bell, 'coop')).not.toHaveProperty('objective');
    expect(applyArena(bell, 'academyHall', content)).not.toHaveProperty('objective');
    expect(setBell(bell, false)).toEqual(bridge);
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
    cfg.beta.push(makeTemplateSlot(cfg, 'beta', 'bandit'));
    expect(cfg.alpha.length).toBe(4);
    expect(cfg.beta.length).toBe(3);

    const trimmed = applyArena(cfg, 'tinyDuel', customContent);
    expect(trimmed.arenaId).toBe('tinyDuel');
    expect(trimmed.alpha.length).toBe(2);
    expect(trimmed.beta.length).toBe(2);
    expect(validateBattleConfig(trimmed, customContent).ok).toBe(true);
  });

  it('supports all encounter presets, archetypes, slot overrides, and house rules', () => {
    const tRu = appT('ru');
    const tEn = appT('en');
    const presets = listEncounterPresets(content);
    expect(presets.length).toBeGreaterThanOrEqual(13);

    let cfg = createInitialBattleConfig(content);
    for (const preset of presets) {
      for (const t of [tRu, tEn]) {
        const uiKey = `ui.lobby.enc.${preset.id}`;
        const key = t.has(uiKey) ? uiKey : preset.nameKey;
        expect(t(key), preset.id).not.toBe(key);
      }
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
        const draft = createArchetypeDraft(id, content, { level });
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
        alpha: [...lv5.alpha, makeCustomSlot(lv5, 'alpha', createArchetypeDraft(id, customContent, { level: 5 }))],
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

  it('matches initial Team B to academyHall and custom roster power instead of constant skirmish', () => {
    const defaultInit = createInitialBattleConfig(content);
    const academyProfile = new Set(ARENA_ENEMY_PROFILES.academyHall?.templateIds ?? []);
    const defaultBetaIds = defaultInit.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
    expect(defaultBetaIds).not.toEqual(['bandit', 'bandit', 'scout']);
    expect(defaultBetaIds.length).toBeGreaterThanOrEqual(2);
    expect(defaultBetaIds.every((id) => academyProfile.has(id))).toBe(true);
    expect(validateBattleConfig(defaultInit, content)).toEqual({ ok: true, errors: [] });

    const lv5Draft = createArchetypeDraft('vanguard', content, { level: 5 });
    const lv1Draft = createArchetypeDraft('vanguard', content, { level: 1 });
    const initLv1 = createInitialBattleConfig(content, [lv1Draft, lv1Draft]);
    const initLv5 = createInitialBattleConfig(content, [lv5Draft, lv5Draft]);
    expect(summarizeTeam(initLv5.beta, content).totalHp).toBeGreaterThan(summarizeTeam(initLv1.beta, content).totalHp);
  });

  it('generates valid, thematic, strength-scaled squads across all 9 arenas for L1, L3, and L5', () => {
    const arenaIds = resolveArenas(content).map((a) => a.id);
    expect(arenaIds).toHaveLength(9);

    const makePartyAtLevel = (ids: readonly (typeof PRESET_ACADEMY_HEROES)[number]['id'][], level: 1 | 3 | 5) => {
      const base = createInitialBattleConfig(content);
      let cfg = { ...base, alpha: [] as typeof base.alpha };
      for (const id of ids) {
        const draft = createArchetypeDraft(id, content, { level });
        cfg = { ...cfg, alpha: [...cfg.alpha, makeCustomSlot(cfg, 'alpha', draft)] };
      }
      return cfg;
    };

    const lv1Base = makePartyAtLevel(['vanguard', 'shadowblade'], 1);
    const lv3Base = createInitialBattleConfig(content);
    const lv5Base = makePartyAtLevel(['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'], 5);
    const signaturesLv5 = new Set<string>();

    for (const arenaId of arenaIds) {
      const profile = ARENA_ENEMY_PROFILES[arenaId];
      expect(profile, `missing enemy profile for ${arenaId}`).toBeDefined();
      const profileIds = profile?.templateIds ?? [];
      for (const tid of profileIds) {
        expect(content.creatures[tid], `unknown creature ${tid} in ${arenaId}`).toBeDefined();
      }
      const profileSet = new Set(profileIds);

      const m1 = autoMatchBetaTeam({ ...lv1Base, arenaId }, content, { variation: 0 });
      const m3 = autoMatchBetaTeam({ ...lv3Base, arenaId }, content, { variation: 0 });
      const m5 = autoMatchBetaTeam({ ...lv5Base, arenaId }, content, { variation: 0 });

      for (const m of [m1, m3, m5]) {
        expect(validateBattleConfig(m, content)).toEqual({ ok: true, errors: [] });
      }

      const ids1 = m1.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
      const ids3 = m3.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
      const ids5 = m5.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));

      // Low-level party never sees CR 4-5 bosses like usurperKing or eclipseArchmage.
      expect(ids1).not.toContain('usurperKing');
      expect(ids1).not.toContain('eclipseArchmage');
      expect(ids1).not.toContain('spellbreakerKnight');

      // High-level party receives predominantly arena-profile enemies and scales above L1.
      const arenaHits5 = ids5.filter((id) => profileSet.has(id)).length;
      expect(arenaHits5).toBeGreaterThanOrEqual(Math.ceil(ids5.length * 0.75));
      expect(summarizeTeam(m5.beta, content).totalHp).toBeGreaterThan(summarizeTeam(m1.beta, content).totalHp);
      expect(ids3.some((id) => profileSet.has(id))).toBe(true);

      if (arenaId === 'throneHall') {
        expect(ids5.some((id) => id === 'usurperKing' || id === 'eclipseArchmage')).toBe(true);
      }
      if (arenaId === 'astralBridge') {
        expect(ids5.some((id) => id === 'eclipseArchmage' || id === 'rivalCaptain' || id === 'rivalMage')).toBe(true);
      }
      signaturesLv5.add([...ids5].sort().join(','));
    }

    // Distinct arenas produce distinct enemy lineups.
    expect(signaturesLv5.size).toBeGreaterThanOrEqual(5);
  });

  it('applyArena adapts Team B when autoMatchBeta is true and preserves manual Team B otherwise', () => {
    const base = createInitialBattleConfig(content);
    const manual = applyEncounterPreset(base, ['skeleton', 'skeletonArcher']);

    const preserved = applyArena(manual, 'throneHall', content);
    expect(preserved.arenaId).toBe('throneHall');
    expect(preserved.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))).toEqual([
      'skeleton',
      'skeletonArcher',
    ]);

    const preservedExplicit = applyArena(manual, 'provincialRoad', content, { autoMatchBeta: false });
    expect(preservedExplicit.arenaId).toBe('provincialRoad');
    expect(preservedExplicit.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))).toEqual([
      'skeleton',
      'skeletonArcher',
    ]);

    const adaptedRoad = applyArena(base, 'provincialRoad', content, { autoMatchBeta: true });
    const adaptedCourtyard = applyArena(base, 'trialCourtyard', content, { autoMatchBeta: true });
    const roadIds = adaptedRoad.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
    const courtyardIds = adaptedCourtyard.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
    const roadSet = new Set(ARENA_ENEMY_PROFILES.provincialRoad?.templateIds ?? []);
    const courtSet = new Set(ARENA_ENEMY_PROFILES.trialCourtyard?.templateIds ?? []);

    expect(roadIds.some((id) => roadSet.has(id))).toBe(true);
    expect(courtyardIds.some((id) => courtSet.has(id))).toBe(true);
    expect([...roadIds].sort().join(',')).not.toBe([...courtyardIds].sort().join(','));
    expect(validateBattleConfig(adaptedRoad, content)).toEqual({ ok: true, errors: [] });
    expect(validateBattleConfig(adaptedCourtyard, content)).toEqual({ ok: true, errors: [] });
  });

  it('autoMatchBetaTeam scales cleanly for Level 6, 7 and 8 parties across arenas', () => {
    const base = createInitialBattleConfig(content);
    const makeParty = (level: 5 | 6 | 7 | 8 | 9 | 10, arenaId = 'throneHall') => {
      let cfg = { ...base, arenaId, alpha: [] as typeof base.alpha };
      for (const id of ['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const) {
        const draft = createArchetypeDraft(id, content, { level });
        cfg = { ...cfg, alpha: [...cfg.alpha, makeCustomSlot(cfg, 'alpha', draft)] };
      }
      return cfg;
    };

    const lv5 = autoMatchBetaTeam(makeParty(5, 'throneHall'), content, 0);
    const lv6 = autoMatchBetaTeam(makeParty(6, 'throneHall'), content, 0);
    const lv7 = autoMatchBetaTeam(makeParty(7, 'throneHall'), content, 0);
    const lv8 = autoMatchBetaTeam(makeParty(8, 'throneHall'), content, 0);

    for (const cfg of [lv6, lv7, lv8]) {
      expect(validateBattleConfig(cfg, content)).toEqual({ ok: true, errors: [] });
      expect(cfg.beta.length).toBeGreaterThanOrEqual(4);
      const ids = cfg.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
      expect(ids.some((id) => id === 'usurperKing' || id === 'eclipseArchmage' || id === 'spellbreakerKnight')).toBe(
        true,
      );
    }
    expect(summarizeTeam(lv8.beta, content).totalHp).toBeGreaterThanOrEqual(summarizeTeam(lv5.beta, content).totalHp);

    // Repeated auto-match cycles on L8 produce distinct compositions (not 6x identical squads)
    const signatures = new Set(
      [0, 1, 2, 3, 4].map((v) => {
        const res = autoMatchBetaTeam(makeParty(8, 'throneHall'), content, v);
        expect(validateBattleConfig(res, content)).toEqual({ ok: true, errors: [] });
        return res.beta
          .map((s) => (s.source.kind === 'template' ? s.source.templateId : ''))
          .sort()
          .join(',');
      }),
    );
    expect(signatures.size).toBeGreaterThan(1);

    // throneHall and astralBridge scale cleanly up to 4–6 enemies (never under-powering 4xL8)
    const bridge8 = autoMatchBetaTeam(makeParty(8, 'astralBridge'), content, 0);
    expect(lv8.beta.length).toBeGreaterThanOrEqual(4);
    expect(lv8.beta.length).toBeLessThanOrEqual(6);
    expect(bridge8.beta.length).toBeGreaterThanOrEqual(4);
    expect(bridge8.beta.length).toBeLessThanOrEqual(6);
    // From L8, XP (not additive CR) determines encounter difficulty. A CR 8 leader
    // alone costs 3900 of 6800 XP, leaving less than 1000 XP per escort.
    for (const { id: arena } of resolveArenas(content)) {
      let previousXp = 0;
      for (const level of [8, 9, 10] as const) {
        const matched = autoMatchBetaTeam(makeParty(level, arena), content, 0);
        expect(validateBattleConfig(matched, content).errors).toEqual([]);
        const { xp, moderate } = encounterBudget(matched, content);
        expect(moderate).toBe(4 * { 8: 1700, 9: 2000, 10: 2300 }[level]);
        const leader = matched.beta[0]?.source;
        expect(leader?.kind === 'template' && content.creatures[leader.templateId]?.cr).toBe(level);
        expect(matched.beta).toHaveLength(4);
        expect(xp, `${arena} L${level}`).toBeGreaterThan(previousXp);
        expect(xp).toBeGreaterThan(4 * { 8: 1000, 9: 1300, 10: 1600 }[level]); // Low
        expect(xp).toBeLessThanOrEqual(moderate);
        previousXp = xp;
      }
    }

    // Solo fragile L7 caster must not trigger eliteShowcaseBonus (alpha.totalPower < 8)
    const soloParty = {
      ...base,
      arenaId: 'throneHall',
      alpha: [makeCustomSlot(base, 'alpha', createArchetypeDraft('classWizard', content, { level: 7 }))],
    };
    const soloMatched = autoMatchBetaTeam(soloParty, content, 0);
    expect(validateBattleConfig(soloMatched, content)).toEqual({ ok: true, errors: [] });

    // summarizeTeam includes leveled NPCs (e.g. rival/named templates without explicit CR)
    const leveledBeta = {
      ...base,
      beta: [makeTemplateSlot(base, 'beta', 'rivalCaptain'), makeTemplateSlot(base, 'beta', 'scout')],
    };
    expect(summarizeTeam(leveledBeta.beta, content).totalCr).toBeGreaterThan(0.5);
  });

  it('budgets one boss and a lower-CR escort for L14–16 across all arenas', () => {
    const seen = new Set<string>();
    for (const [arenaId, profile] of Object.entries(ARENA_ENEMY_PROFILES)) {
      for (const level of [14, 15, 16] as const) {
        const cfg = { ...createInitialBattleConfig(content), arenaId, alpha: [] as CombatantSlot[] };
        for (const id of ['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const)
          cfg.alpha.push(makeArchetypeSlot(cfg, 'alpha', id, content, undefined, level));
        for (const v of [0, 1, 2]) {
          const matched = autoMatchBetaTeam(cfg, content, v);
          expect(validateBattleConfig(matched, content).errors).toEqual([]);
          const ids = matched.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
          const crs = ids.map((id) => content.creatures[id]?.cr ?? 0);
          const xp = [
            10, 200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000, 11500, 13000, 15000,
          ];
          expect(crs.reduce((sum, cr) => sum + (xp[cr] ?? Infinity), 0)).toBeLessThanOrEqual(
            4 * { 14: 4900, 15: 5400, 16: 6100 }[level],
          );
          if (level >= 15) expect(profile.templateIds).toContain(ids[0]);
          expect(crs[0]).toBe(level);
          expect(crs.slice(1).every((cr) => cr > 0 && cr <= 9)).toBe(true);
          expect(ids.length).toBeGreaterThan(1);
          expect(ids.length).toBeLessThanOrEqual(4);
          expect(new Set(ids).size).toBe(ids.length);
          if (level >= 15 && ids[0]) seen.add(ids[0]);
        }
      }
    }
    expect(seen.size).toBe(4);
  });

  it.each([
    [17, 7200],
    [18, 8200],
  ])('rotates affordable mythic leaders for four L%i heroes', (level, allowance) => {
    const cfg = { ...createInitialBattleConfig(content), alpha: [] as CombatantSlot[] };
    for (const id of ['classWizard', 'classFighter', 'classWarlock', 'classCleric'] as const)
      cfg.alpha.push(makeArchetypeSlot(cfg, 'alpha', id, content, undefined, level));
    const leaders = new Set<string>();
    for (let variation = 0; variation < 4; variation++) {
      const match = autoMatchBetaTeam(cfg, content, variation);
      expect(match).toEqual(autoMatchBetaTeam(cfg, content, variation));
      expect(validateBattleConfig(match, content).errors).toEqual([]);
      const { xp, moderate } = encounterBudget(match, content);
      expect(moderate).toBe(4 * allowance);
      expect(xp).toBeLessThanOrEqual(moderate);
      const leader = match.beta[0]?.source;
      if (leader?.kind === 'template') leaders.add(leader.templateId);
    }
    expect(leaders).toEqual(new Set(['astralStarTitan', 'pitFiendSovereign', 'eclipseArchlich', 'ancientMagmaWyrm']));
  });

  it('resolves class archetypes and Academy heroes at any level 1–20 and creates valid scaled slots', () => {
    expect(ARCHETYPE_LEVELS).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const level of [...ARCHETYPE_LEVELS, 21]) {
      const expected = Math.min(level, 20);
      expect(resolveClassArchetypes(content, level).map((a) => a.level)).toEqual(Array(12).fill(expected));
      expect(resolveAcademyHeroes(content, level).map((a) => a.level)).toEqual(Array(8).fill(expected));
    }
    const lv1Classes = resolveClassArchetypes(content, 1);
    const lv8Classes = resolveClassArchetypes(content, 8);
    const lv10Classes = resolveClassArchetypes(content, 10);
    const lv11Classes = resolveClassArchetypes(content, 11);
    const lv12Classes = resolveClassArchetypes(content, 12);
    expect(lv1Classes).toHaveLength(12);
    expect(lv8Classes).toHaveLength(12);
    expect(lv11Classes).toHaveLength(12);
    expect(lv12Classes).toHaveLength(12);
    for (let i = 0; i < 12; i++) {
      const low = lv1Classes[i];
      const high = lv8Classes[i];
      const ten = lv10Classes[i];
      const eleven = lv11Classes[i];
      const twelve = lv12Classes[i];
      expect(low?.level).toBe(1);
      expect(high?.level).toBe(8);
      expect(eleven?.level).toBe(11);
      expect(twelve?.level).toBe(12);
      expect(high?.hp ?? 0).toBeGreaterThan(low?.hp ?? 0);
      expect(eleven?.hp ?? 0).toBeGreaterThan(ten?.hp ?? 0);
      expect(twelve?.hp ?? 0).toBeGreaterThan(eleven?.hp ?? 0);
      expect(twelve?.ac ?? 0).toBeGreaterThanOrEqual(10);
    }

    const defaultHeroes = resolveAcademyHeroes(content);
    const lv8Heroes = resolveAcademyHeroes(content, 8);
    const lv10Heroes = resolveAcademyHeroes(content, 10);
    const lv11Heroes = resolveAcademyHeroes(content, 11);
    const lv12Heroes = resolveAcademyHeroes(content, 12);
    expect(defaultHeroes).toHaveLength(8);
    expect(lv8Heroes.every((h) => h.level === 8)).toBe(true);
    expect(lv11Heroes.every((h) => h.level === 11)).toBe(true);
    expect(lv12Heroes.every((h) => h.level === 12)).toBe(true);
    for (let i = 0; i < 8; i++) {
      expect(lv11Heroes[i]?.hp ?? 0).toBeGreaterThan(lv10Heroes[i]?.hp ?? 0);
      expect(lv12Heroes[i]?.hp ?? 0).toBeGreaterThan(lv11Heroes[i]?.hp ?? 0);
      expect(lv12Heroes[i]?.ac ?? 0).toBeGreaterThanOrEqual(10);
    }

    const emptyAlpha = { ...createInitialBattleConfig(content), alpha: [] as CombatantSlot[] };
    const slotLv1 = makeArchetypeSlot(emptyAlpha, 'alpha', 'classWizard', content, 'Волшебник', 1);
    const withLv1 = { ...emptyAlpha, alpha: [slotLv1] };
    const slotLv8 = makeArchetypeSlot(withLv1, 'alpha', 'classWizard', content, 'Волшебник (Воплотитель)', 8);
    const withLv8 = { ...withLv1, alpha: [slotLv1, slotLv8] };
    const slotLv12 = makeArchetypeSlot(withLv8, 'alpha', 'classWizard', content, 'Волшебник XII', 12);
    expect(slotLv1.source.kind === 'custom' && slotLv1.source.draft.level).toBe(1);
    expect(slotLv1.source.kind === 'custom' && slotLv1.source.draft.subclassId).toBeUndefined();
    expect(slotLv8.source.kind === 'custom' && slotLv8.source.draft.level).toBe(8);
    expect(slotLv8.source.kind === 'custom' && slotLv8.source.draft.subclassId).toBe('evoker');
    expect(
      slotLv8.source.kind === 'custom' &&
        slotLv8.source.draft.spells.some((id) => content.actions[id]?.spell?.level === 4),
    ).toBe(true);
    expect(slotLv12.source.kind === 'custom' && slotLv12.source.draft.level).toBe(12);
    expect(validateBattleConfig({ ...withLv8, alpha: [slotLv1, slotLv8, slotLv12] }, content)).toEqual({
      ok: true,
      errors: [],
    });

    // All 12 archetypes and 8 Academy heroes validate cleanly through the playable cap.
    for (const level of [11, 12, 13, 14, 15, 16] as const) {
      for (const preset of [...PRESET_CLASS_ARCHETYPES, ...PRESET_ACADEMY_HEROES]) {
        const slot = makeArchetypeSlot(emptyAlpha, 'alpha', preset.id, content, undefined, level);
        expect(
          validateBattleConfig({ ...emptyAlpha, alpha: [slot] }, content).errors,
          `${preset.id} L${level}`,
        ).toEqual([]);
      }
    }
  });

  it('autoMatchBetaTeam delivers CR 8–12 boss diversity, unique named enemies, and variation variety without leaking CR 11–12 into L9–10', () => {
    const base = createInitialBattleConfig(content);
    const arenaIds = resolveArenas(content).map((a) => a.id);
    const uniqueBossIds = new Set([
      'shadowBladeMaster',
      'youngObsidianDragon',
      'eclipseGrandWarlock',
      'astralDreadKnight',
      'frostGiantJarlkyn',
      'hornedAbyssalFiend',
      'arcaneArchon',
      'archmageOfEclipse',
      'titanIronGolem',
    ]);
    const cr11To12Ids = new Set(['hornedAbyssalFiend', 'arcaneArchon', 'archmageOfEclipse', 'titanIronGolem']);

    const makeParty = (level: 9 | 10 | 11 | 12, arenaId: string) => {
      let cfg = { ...base, arenaId, alpha: [] as CombatantSlot[] };
      for (const id of ['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const) {
        cfg = {
          ...cfg,
          alpha: [...cfg.alpha, makeCustomSlot(cfg, 'alpha', createArchetypeDraft(id, content, { level }))],
        };
      }
      return cfg;
    };

    const seen9To10 = new Set<string>();
    const seen11To12 = new Set<string>();
    const courtyardV10 = new Set<string>();
    const courtyardV12 = new Set<string>();

    for (const arenaId of arenaIds) {
      for (const level of [9, 10, 11, 12] as const) {
        for (let v = 0; v < 6; v++) {
          const matched = autoMatchBetaTeam(makeParty(level, arenaId), content, v);
          expect(validateBattleConfig(matched, content).errors, `${arenaId} L${level} v${v}`).toEqual([]);

          const ids = matched.beta.map((s) => (s.source.kind === 'template' ? s.source.templateId : ''));
          const counts = new Map<string, number>();
          for (const id of ids) {
            counts.set(id, (counts.get(id) ?? 0) + 1);
            if (uniqueBossIds.has(id)) {
              expect(counts.get(id), `duplicate unique boss ${id} in ${arenaId} L${level} v${v}`).toBe(1);
            }
            if (level <= 10) {
              expect(cr11To12Ids.has(id), `CR 11–12 ${id} leaked into L${level} ${arenaId} v${v}`).toBe(false);
              seen9To10.add(id);
            } else {
              seen11To12.add(id);
            }
          }

          if (arenaId === 'trialCourtyard' && level === 10 && v < 4) courtyardV10.add([...ids].sort().join(','));
          if (arenaId === 'trialCourtyard' && level === 12 && v < 4) courtyardV12.add([...ids].sort().join(','));
        }
      }
    }

    for (const id of ['youngObsidianDragon', 'eclipseGrandWarlock', 'astralDreadKnight', 'frostGiantJarlkyn']) {
      expect(seen9To10.has(id), `missing ${id} across L9–10 auto-match`).toBe(true);
    }
    for (const id of [
      'hornedAbyssalFiend',
      'arcaneArchon',
      'archmageOfEclipse',
      'titanIronGolem',
      'youngObsidianDragon',
    ]) {
      expect(seen11To12.has(id), `missing ${id} across L11–12 auto-match`).toBe(true);
    }
    expect(courtyardV10.size).toBeGreaterThanOrEqual(2);
    expect(courtyardV12.size).toBeGreaterThanOrEqual(2);
  });

  it('rotates distinct, affordable squads for solo classes, parties and mixed levels', () => {
    const base = createInitialBattleConfig(content);
    const classes = ['classWizard', 'classFighter', 'classCleric', 'classRogue'] as const;
    const rosters = [
      [3, 5, 8, 12],
      [14, 16, 18, 20],
    ];
    for (let level = 1; level <= 20; level++) for (const size of [1, 2, 3, 4]) rosters.push(Array(size).fill(level));
    const seen = new Set<string>();
    const repeats: string[] = [],
      misses: string[] = [];
    for (const levels of rosters)
      for (const offset of levels.length === 1 ? [0, 1, 2] : [0])
        for (const arenaId of Object.keys(ARENA_ENEMY_PROFILES)) {
          const cfg = { ...base, arenaId, alpha: [] as CombatantSlot[] };
          for (const [i, level] of levels.entries())
            cfg.alpha.push(
              makeArchetypeSlot(cfg, 'alpha', classes[offset + i] ?? 'classWizard', content, undefined, level),
            );
          const signatures = new Set<string>();
          for (let variation = 0; variation < 4; variation++) {
            const match = autoMatchBetaTeam(cfg, content, { variation });
            const { low, moderate, high, xp } = encounterBudget(match, content);
            const ids = match.beta.map((slot) => (slot.source.kind === 'template' ? slot.source.templateId : ''));
            const label = `${arenaId} ${classes[offset]} ${levels.join('/')} v${variation}: ${ids} (${xp}/${moderate})`;
            expect(xp, label).toBeLessThanOrEqual(high);
            expect(xp, label).toBeGreaterThanOrEqual(0.55 * low);
            expect(ids.length, label).toBeGreaterThan(0);
            expect(new Set(ids).size, label).toBe(ids.length);
            for (const id of ids) seen.add(id);
            signatures.add(ids.sort().join(','));
            if (xp < 0.75 * moderate || xp > 1.05 * moderate) misses.push(label);
          }
          if (signatures.size < 4) repeats.push(`${arenaId} ${levels}: ${[...signatures].join('; ')}`);
        }
    const expansion = listEncounterPresets(content)
      .filter((p) => p.nameKey.startsWith('content.original.enc.'))
      .flatMap((p) => p.templateIds);
    expect({ misses, repeats, missing: expansion.filter((id) => !seen.has(id)) }).toEqual({
      misses: [],
      repeats: [],
      missing: [],
    });
  }, 30000);

  it('autoMatchBetaTeam keeps solo L10 and L12 duels fair without overtuned HP or double bosses', () => {
    const base = createInitialBattleConfig(content);
    const arenaIds = resolveArenas(content).map((a) => a.id);

    for (const arenaId of arenaIds) {
      for (const level of [10, 12, 13, 14, 15, 16] as const) {
        for (const heroId of ['classWizard', 'vanguard'] as const) {
          const soloSlot = makeArchetypeSlot({ ...base, alpha: [] }, 'alpha', heroId, content, undefined, level);
          const heroHp = slotStats(soloSlot, content).hp;
          const matched = autoMatchBetaTeam({ ...base, arenaId, alpha: [soloSlot] }, content, 0);
          expect(validateBattleConfig(matched, content).errors, `${arenaId} ${heroId} L${level}`).toEqual([]);
          expect(matched.beta, `${arenaId} ${heroId} L${level} should be 1v1`).toHaveLength(1);

          const summary = summarizeTeam(matched.beta, content);
          const maxAllowedCr = Math.floor(level * 0.78);
          expect(summary.totalCr ?? 0, `${arenaId} ${heroId} L${level} CR`).toBeLessThanOrEqual(maxAllowedCr);
          expect(
            summary.totalHp,
            `${arenaId} ${heroId} L${level} HP ${summary.totalHp} vs ${heroHp}`,
          ).toBeLessThanOrEqual(heroHp * 2.15);
        }
      }
    }
  });

  it.each(['solarSeraph', 'dreadLichSovereign', 'abyssalBalorOverlord', 'imperialEclipseEmperor'])(
    'spawns %s with working legendary actions in the lobby',
    (templateId) => {
      const cfg = createInitialBattleConfig(content);
      cfg.alpha = [makeTemplateSlot(cfg, 'alpha', 'royalGuard')];
      cfg.beta = [makeTemplateSlot(cfg, 'beta', templateId)];
      const { session } = createGameSession({ cp: 'combat', battleConfig: cfg, autoAi: false });
      try {
        const state = structuredClone(session.getState());
        const boss = Object.values(state.entities).find((e) => e.templateId === templateId);
        const guard = Object.values(state.entities).find((e) => e.templateId === 'royalGuard');
        if (!boss || !guard) throw Error('Missing combatant');
        guard.pos = { ...boss.pos, x: boss.pos.x + 1.5 };
        const events: GameEvent[] = [];
        state.rng.bias = 'min';
        executeEffect(
          state,
          { e: 'save', who: 'target', ability: 'dex', dc: 40, onFail: [{ e: 'damage', type: 'force', amount: 75 }] },
          { roles: { self: guard.id, target: boss.id }, saveAction: 'disintegrate' },
          content,
          events,
        );
        expect(boss.resources.legendaryResistance?.current).toBe(2);
        expect(boss.hp.current).toBe(boss.hp.max);
        turnEndRules(state, guard.id, content, undefined, events);
        expect(events.filter((e) => e.t === 'legendaryAction' && e.who === boss.id)).toHaveLength(1);
        expect(boss.resources.legendaryActions?.current).toBe(2);
        turnStartRules(state, boss.id, content, undefined, events);
        expect(boss.resources.legendaryActions?.current).toBe(3);
        expect(boss.resources.legendaryResistance?.current).toBe(2);
      } finally {
        session.dispose?.();
      }
    },
  );

  it('resolves epic presets through L16, legendary pools, bilingual actions and eighth-circle spells', () => {
    const presets = listEncounterPresets(content).filter((p) => p.tier === 'epic' && p.recommendedLevel <= 16);
    expect(presets.map((p) => [p.id, p.recommendedLevel])).toEqual([
      ['lichCitadel', 15],
      ['chronoMarshalVanguard', 16],
      ['eclipseThrone', 16],
    ]);
    const bosses = BATTLE_ENEMIES.filter((e) => e.cr >= 15 && e.cr <= 16);
    expect(bosses).toHaveLength(4);
    expect(presets.map((p) => p.templateIds)).toEqual([
      ['dreadLichSovereign', 'highInquisitor', 'astralDreadKnight', 'vampireDreadLord'],
      ['deathKnightMarshal', 'chronoArchon', 'stoneGargoyle'],
      ['imperialEclipseEmperor', 'abyssalBalorOverlord', 'archmageOfEclipse'],
    ]);
    for (const preset of presets) {
      const config = applyEncounterPreset(createInitialBattleConfig(content), preset.templateIds);
      expect(validateBattleConfig(config, content).errors).toEqual([]);
    }
    const available = resolveEnemies(content).map((enemy) => enemy.templateId);
    for (const { templateId, cr } of bosses) {
      expect(available).toContain(templateId);
      const boss = content.creatures[templateId];
      if (!boss) throw Error(templateId);
      expect(boss.cr).toBe(cr);
      expect(boss.modelKey).toBe(`proc:${templateId}`);
      expect(boss.resources?.legendaryActions).toEqual({ current: 3, max: 3 });
      expect(boss.resources?.legendaryResistance).toEqual({ current: 3, max: 3 });
      expect(boss.resources?.spellSlot?.byLevel?.[7]).toBe(1);
      expect(boss.actions?.some((id) => content.actions[id]?.spell?.level === 8)).toBe(true);
      if (templateId !== 'imperialEclipseEmperor') expect(boss.actions).not.toContain('antimagicField');
      for (const entry of [
        boss,
        ...(boss.actions ?? []).map((id) => content.actions[id]),
        ...(boss.features ?? []).map((id) => content.features[id]),
        ...(boss.reactions ?? []).map((id) => content.reactions[id]),
      ]) {
        if (!entry) throw Error(`Missing definition on ${templateId}`);
        if (entry.name.startsWith('content.original.'))
          for (const loc of [content.loc.en, content.loc.ru]) {
            expect(loc[entry.name], entry.id).toBeTruthy();
            expect(entry.description && loc[entry.description], entry.id).toBeTruthy();
          }
      }
    }
  });

  it('includes L11–12 encounter presets in live catalog and validates them', () => {
    const presets = listEncounterPresets(content);
    const byId = new Map(presets.map((p) => [p.id, p]));
    let cfg = createInitialBattleConfig(content);
    for (const id of ['fallenChoir', 'infernalFoundry', 'eclipseSanctum']) {
      const preset = byId.get(id);
      expect(preset, `missing preset ${id}`).toBeDefined();
      if (!preset) continue;
      cfg = applyEncounterPreset(cfg, preset.templateIds);
      expect(validateBattleConfig(cfg, content).errors, id).toEqual([]);
    }
  });
});
