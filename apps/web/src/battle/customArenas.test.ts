import {
  AI_DIFFICULTIES,
  type BattleConfig,
  buildBattleScenario,
  validateBattleConfig,
  validateBattlePlacement,
} from '@luprodo/game';
import { canLand, compileMap } from '@luprodo/rules';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { CUSTOM_MAPS_KEY, saveCustomMap } from '../mapEditor/customMapsStorage';
import { compileCustomMap, emptyMap, paintCells, validateCustomMap } from '../mapEditor/editorModel';
import { createMemoryStorage } from '../saves';
import { BattleLobby } from './BattleLobby';
import { createMapPlaytest, findCustomArena, localBattleContent, withCustomArena } from './customArenas';
import { roomEngine } from './hostlessEngine';
import {
  applyArena,
  applyBattleMode,
  applyEncounterPreset,
  arenaCaps,
  autoMatchBetaTeam,
  createInitialBattleConfig,
  matchPartyLevel,
  resolveArenas,
} from './lobbyModel';
import { restoreSquad, snapshotSquad } from './squadLibrary';

const duel = paintCells(paintCells(emptyMap('ui.lobby.startBattle', 8, 8), [0], 'player'), [63], 'enemy');

function renderLobby(lang: 'ru' | 'en', initialConfig: BattleConfig) {
  return renderToStaticMarkup(
    createElement(BattleLobby, {
      lang,
      initialConfig,
      onBack: vi.fn(),
      onOpenCreator: vi.fn(),
      onStart: vi.fn(),
      onInvite: vi.fn(),
      renderMatch: () => null,
      renderCreator: () => null,
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('local editor arenas', () => {
  it('keeps a 6×6 corridor playable, blocks a manual Huge boss by slot and retries L20 formations', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    const open = paintCells(paintCells(emptyMap('Pass', 6, 6), [12, 13], 'player'), [16, 17], 'enemy');
    const narrow = paintCells(
      open,
      open.tiles.flatMap((_, i) => (i < 12 || i >= 18 ? [i] : [])),
      'blocked',
    );
    expect(validateCustomMap(narrow, appContent()).ok).toBe(true);
    saveCustomMap(narrow, store);
    const map = compileCustomMap(narrow);
    const local = localBattleContent();
    const initial = createMapPlaytest(map);
    expect(buildBattleScenario(initial, undefined, map).state.mode).toBe('combat');
    const party = matchPartyLevel(initial, local, 20);
    const manual = applyEncounterPreset(party, ['wolf', 'ancientMagmaWyrm']);
    expect(validateBattleConfig(manual, local).ok).toBe(true);
    expect(validateBattlePlacement(manual, map).errors).toEqual([{ field: 'beta.1', code: 'noWalkableSpawn' }]);
    for (const [lang, text] of [
      ['en', 'Team B, slot 2'],
      ['ru', 'Отряд Б, место 2'],
    ] as const) {
      const html = renderLobby(lang, manual);
      expect(html).toContain('data-lobby-errors');
      expect(html).toContain(text);
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-battle-start/);
    }
    const roomy = withCustomArena(appContent(), compileCustomMap(open));
    const variation = Array.from({ length: 12 }, (_, i) => i).find(
      (i) => !validateBattlePlacement(autoMatchBetaTeam(party, roomy, i), map).ok,
    );
    expect.assert(variation !== undefined);
    const matched = autoMatchBetaTeam(party, local, variation);
    expect(matched).toEqual(autoMatchBetaTeam(party, local, variation));
    expect(buildBattleScenario(matched, undefined, map).state.mode).toBe('combat');
    expect(renderLobby('en', matched)).not.toContain('data-lobby-errors');
  });

  it('blocks a boss that can stand in its chamber but cannot approach through the doorway', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    const hall = paintCells(paintCells(emptyMap('Chamber', 6, 6), [12], 'player'), [16], 'enemy');
    const level = paintCells(
      hall,
      hall.tiles.flatMap((_, i) => (i % 6 < 3 && (i < 12 || i >= 18) ? [i] : [])),
      'blocked',
    );
    saveCustomMap(level, store);
    const map = compileCustomMap(level);
    expect(canLand(compileMap(map), { x: 6.75, y: 0, z: 3.75 }, 1.5)).toBe(true);
    const config = applyEncounterPreset(createMapPlaytest(map), ['ancientMagmaWyrm']);
    expect(validateBattlePlacement(config, map).errors).toEqual([{ field: 'beta.0', code: 'noWalkableSpawn' }]);
    expect(renderLobby('en', config)).toContain('Team B, slot 1');
  });

  it('allows a connected single-tile ladder start that needs room at the top to engage', () => {
    const raised = paintCells(duel, [0], 'rise');
    expect(validateCustomMap(raised).ok).toBe(true);
    const map = compileCustomMap(raised);
    const config = createMapPlaytest(map);
    const { state } = buildBattleScenario(config, undefined, map);
    expect(state.entities.alpha_1?.pos.y).toBe(1.5);
  });

  it('lists only playable maps after pack arenas, and respects their actual caps on selection and squad load', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    saveCustomMap(duel, store);
    saveCustomMap(emptyMap('Work in progress'), store);
    const base = appContent();
    const local = localBattleContent();
    const arenas = resolveArenas(local);
    expect(arenas.slice(0, -1)).toEqual(resolveArenas(base));
    const arena = arenas.at(-1);
    expect(arena?.customMap).toEqual(compileCustomMap(duel));
    expect(findCustomArena(duel.id)).toEqual(arena?.customMap);
    expect(arenaCaps(arena)).toEqual({ alpha: 1, beta: 1 });
    const initial = createInitialBattleConfig(base);
    const config = applyArena(initial, duel.id, local, { autoMatchBeta: true });
    expect(config.alpha).toHaveLength(1);
    expect(config.beta).toHaveLength(1);
    expect(validateBattleConfig(config, local).ok).toBe(true);
    const loaded = restoreSquad(snapshotSquad('Both', initial.alpha), config, 'alpha', [], local);
    expect(loaded?.config.alpha).toHaveLength(1);
    expect(loaded?.truncated).toBe(1);
    expect(validateBattleConfig(config, base).ok).toBe(false);
  });

  it('keeps saved maps out of the online registry even when the host has the same map locally', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    saveCustomMap(duel, store);
    expect(localBattleContent().maps[duel.id]).toBeDefined();
    const engine = roomEngine('LOCALMAP');
    const host = engine.join?.(engine.init(), 0, { name: 'Host' });
    if (!host) throw new Error('Missing host');
    expect(engine.apply(host, 0, { t: 'updateConfig', config: { ...host.lobby.config, arenaId: duel.id } })).toBeNull();
  });

  it('playtests the current unsaved definition without touching a saved map with the same id', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    saveCustomMap(duel, store);
    const saved = store.getItem(CUSTOM_MAPS_KEY);
    const live = compileCustomMap({ ...paintCells(duel, [8], 'player'), name: 'Midnight', time: 'night' });
    const config = createMapPlaytest(live);
    expect(config).toMatchObject({ arenaId: duel.id, mode: 'pve', preset: 'twilight' });
    expect(config.alpha).toHaveLength(2);
    expect(config.beta).toHaveLength(1);
    const { state, map } = buildBattleScenario(config, undefined, live);
    expect(state.mapId).toBe(live.id);
    expect(map.def.name).toBe('Midnight');
    expect(store.getItem(CUSTOM_MAPS_KEY)).toBe(saved);
    expect(findCustomArena(duel.id)?.name).toBe(duel.name);
    expect(appContent().maps[duel.id]).toBeUndefined();
    expect(() => withCustomArena(appContent(), { ...live, id: 'academyHall' })).toThrow();
  });

  it('renders literal editor names, labels local cards, and blocks stale or oversized selections', () => {
    const store = createMemoryStorage();
    vi.stubGlobal('localStorage', store);
    saveCustomMap(duel, store);
    const config = createMapPlaytest(compileCustomMap(duel));
    const html = renderLobby('en', config);
    expect(html).toContain(`data-arena-card="${duel.id}"`);
    expect(html.split(duel.name)).toHaveLength(3); // card + launch summary, not the translation of this name
    expect(html).toContain('Custom map · Local only');
    expect(html).toContain('Up to 1 vs 1');
    expect(html).not.toContain('data-lobby-errors');
    const oversized = { ...config, alpha: createInitialBattleConfig(appContent()).alpha };
    expect(renderLobby('en', oversized)).toContain('Reduce the teams');
    store.setItem(CUSTOM_MAPS_KEY, 'broken');
    expect(findCustomArena(duel.id)).toBeUndefined();
    expect(localBattleContent()).toBe(appContent());
    expect(renderLobby('en', config)).toContain('Select a valid arena');
  });
});

describe('AI difficulty', () => {
  it('localizes all options and preserves the selected difficulty across mode and arena changes', () => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    const content = appContent();
    const initial = createInitialBattleConfig(content);
    expect(renderLobby('en', initial)).toContain('value="tactician" selected=""');
    const config = applyArena(
      applyBattleMode({ ...initial, aiDifficulty: 'master' }, 'spectate'),
      'throneHall',
      content,
    );
    expect(config.aiDifficulty).toBe('master');
    for (const lang of ['ru', 'en'] as const) {
      const html = renderLobby(lang, config);
      const t = appT(lang);
      expect(html).toContain(t('ui.lobby.aiDifficulty'));
      expect(html).toContain('value="master" selected=""');
      for (const difficulty of AI_DIFFICULTIES) {
        const key = `ui.lobby.aiDifficulty.${difficulty}`;
        expect(t.has(key)).toBe(true);
        expect(html).toContain(`>${t(key)}</option>`);
      }
    }
  });
});
