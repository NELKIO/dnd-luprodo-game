import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { BATTLE_ENEMIES } from '@luprodo/content';
import { listEncounterPresets, PRESET_BATTLE_ARCHETYPES, validateBattleConfig } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { appContent } from '../content';
import { createGameSession } from '../session';
import {
  applyBattleMode,
  applyEncounterPreset,
  BATTLE_MODES,
  createInitialBattleConfig,
  formatCr,
  makeArchetypeSlot,
  removeSlot,
  resolveArenas,
  resolveEnemies,
  resolveHeroes,
  setSlotController,
  slotStats,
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
  it('exposes all 4 arenas and 12 bestiary enemies', () => {
    const arenas = resolveArenas(content);
    expect(arenas.map((a) => a.id)).toEqual(['trialCourtyard', 'academyHall', 'provincialRoad', 'throneHall']);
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

  it('supports encounter presets, archetypes, slot overrides, and house rules', () => {
    let cfg = createInitialBattleConfig(content);
    for (const preset of listEncounterPresets(content)) {
      cfg = applyEncounterPreset(cfg, preset.templateIds);
      expect(cfg.beta.length).toBe(preset.templateIds.length);
      expect(validateBattleConfig(cfg, content).ok).toBe(true);
    }

    const arch = PRESET_BATTLE_ARCHETYPES[0];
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
});
