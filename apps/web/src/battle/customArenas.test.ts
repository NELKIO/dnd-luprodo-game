import { AI_DIFFICULTIES, type BattleConfig, buildBattleScenario, validateBattleConfig } from '@luprodo/game';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { CUSTOM_MAPS_KEY, saveCustomMap } from '../mapEditor/customMapsStorage';
import { compileCustomMap, emptyMap, paintCells } from '../mapEditor/editorModel';
import { createMemoryStorage } from '../saves';
import { BattleLobby } from './BattleLobby';
import { createMapPlaytest, findCustomArena, localBattleContent, withCustomArena } from './customArenas';
import { roomEngine } from './hostlessEngine';
import { applyArena, applyBattleMode, arenaCaps, createInitialBattleConfig, resolveArenas } from './lobbyModel';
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
