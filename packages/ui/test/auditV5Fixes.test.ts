/**
 * Регрессионные тесты по аудиту производительности и надёжности (helium_deep_audit_v5):
 * CSS backdrop-filter / композитные анимации, изолированный preview-канал UiStore,
 * разделение stateVersion/version в SessionTicker (без пересчёта combatLog на pointermove),
 * проверка владения в ReactionPrompt и новые ключи i18n.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMockSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';
import { reactionPromptVM } from '../src/adapters/reaction';
import type { ReactionPrompt } from '../src/gameTypes';
import { UI_STRINGS } from '../src/i18n/useT';
import { type FrameScheduler, SessionTicker, UiStore } from '../src/store';
import { DEFAULT_SETTINGS } from '../src/types';

const THEME = join(import.meta.dirname, '../src/theme');
const readCss = (rel: string) => readFileSync(join(THEME, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function manualFrames(): FrameScheduler & { flush(): void } {
  let seq = 0;
  const q = new Map<number, () => void>();
  return {
    request(fn) {
      seq += 1;
      q.set(seq, fn);
      return seq;
    },
    cancel(id) {
      q.delete(id);
    },
    flush() {
      const fns = [...q.values()];
      q.clear();
      for (const fn of fns) fn();
    },
  };
}

function fakeSession() {
  const subs = {
    state: new Set<() => void>(),
    events: new Set<() => void>(),
    input: new Set<() => void>(),
    pres: new Set<() => void>(),
  };
  const add = (set: Set<() => void>) => (fn: () => void) => {
    set.add(fn);
    return () => set.delete(fn);
  };
  let logCalls = 0;
  const session = {
    subscribe: add(subs.state),
    onEvents: add(subs.events),
    input: { subscribe: add(subs.input) },
    presentation: { subscribe: add(subs.pres) },
    vm: {
      combatLog: () => {
        logCalls += 1;
        return [{ id: `l${logCalls}`, seq: logCalls, kind: 'info', text: { text: 'ok' }, presented: true }];
      },
    },
  } as unknown as GameSession;
  const fire = (set: Set<() => void>) => {
    for (const fn of [...set]) fn();
  };
  return {
    session,
    logCalls: () => logCalls,
    state: () => fire(subs.state),
    input: () => fire(subs.input),
    listeners: () => subs.state.size + subs.events.size + subs.input.size + subs.pres.size,
  };
}

describe('CSS: без backdrop-filter blur и без бесконечных box-shadow/filter анимаций', () => {
  it('bg3.css отключает --ui-blur и убирает backdrop-filter с постоянных HUD-панелей', () => {
    const bg3 = readCss('layouts/bg3.css');
    expect(bg3).toMatch(/--ui-blur:\s*none;/);
    expect(bg3).not.toContain('backdrop-filter:');
    expect(bg3).toMatch(/--bg3-member-bg:\s*rgba\(17, 13, 10, 0\.90?\);/);
    expect(bg3).toMatch(/--bg3-status-bg:\s*rgba\(17, 13, 10, 0\.90?\);/);
  });

  it('base.css использует var(--ui-blur, none) и композитные keyframes (opacity вместо box-shadow/filter)', () => {
    const base = readCss('base.css');
    expect(base).not.toMatch(/backdrop-filter:\s*var\(--ui-blur\);/);
    const bloodied = /@keyframes\s+lp-bloodied-pulse\s*\{([\s\S]*?\}\s*\})/.exec(base)?.[1] ?? '';
    const urgent = /@keyframes\s+lp-urgent-pulse\s*\{([\s\S]*?\}\s*\})/.exec(base)?.[1] ?? '';
    const endturn = /@keyframes\s+lp-endturn-ready\s*\{([\s\S]*?\}\s*\})/.exec(base)?.[1] ?? '';
    expect(bloodied).toContain('opacity:');
    expect(bloodied).not.toContain('filter:');
    expect(urgent).toContain('opacity:');
    expect(urgent).not.toContain('box-shadow:');
    expect(endturn).toContain('opacity:');
    expect(endturn).not.toContain('box-shadow:');
  });
});

describe('UiStore: изолированный preview-канал', () => {
  it('setPreview не уведомляет общих подписчиков UiStore, но обновляет usePreview-канал', () => {
    const store = new UiStore({
      windows: {},
      settings: DEFAULT_SETTINGS,
      preview: null,
      pinnedHover: null,
      focusRoll: null,
      toasts: [],
      scale: 1,
    });
    const general = vi.fn();
    const preview = vi.fn();
    store.subscribe(general);
    store.subscribePreview(preview);

    const costs = [{ kind: 'action' as const, amount: 1, label: { text: 'Action' }, available: true }];
    store.setPreview(costs);
    expect(general).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledOnce();
    expect(store.getPreview()).toBe(costs);
    expect(store.get().preview).toBe(costs);

    // Повторная установка той же ссылки не шумит.
    store.setPreview(costs);
    expect(preview).toHaveBeenCalledOnce();

    store.setPreview(null);
    expect(general).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledTimes(2);
    expect(store.getPreview()).toBeNull();

    // update(), меняющий preview, также уведомляет preview-подписчиков.
    store.update((s) => ({ ...s, preview: costs }));
    expect(general).toHaveBeenCalledOnce();
    expect(preview).toHaveBeenCalledTimes(3);
  });
});

describe('SessionTicker: разделение stateVersion и input/pointermove', () => {
  it('pointermove (input) не двигает stateVersion, не уведомляет subscribeState и не пересчитывает combatLog', () => {
    const f = fakeSession();
    const frames = manualFrames();
    const ticker = new SessionTicker(f.session, frames);
    const anySub = vi.fn();
    const stateSub = vi.fn();
    const offAny = ticker.subscribe(anySub);
    const offState = ticker.subscribeState(stateSub);

    const log0 = ticker.vm.combatLog();
    expect(f.logCalls()).toBe(1);
    const sv0 = ticker.stateVersion;
    const v0 = ticker.version;

    f.input();
    frames.flush();
    expect(ticker.version).toBe(v0 + 1);
    expect(ticker.stateVersion).toBe(sv0);
    expect(anySub).toHaveBeenCalledOnce();
    expect(stateSub).not.toHaveBeenCalled();
    expect(ticker.vm.combatLog()).toBe(log0);
    expect(f.logCalls()).toBe(1);

    f.state();
    expect(ticker.stateVersion).toBe(sv0 + 1);
    expect(stateSub).toHaveBeenCalledOnce();
    const log1 = ticker.vm.combatLog();
    expect(log1).not.toBe(log0);
    expect(f.logCalls()).toBe(2);

    offAny();
    offState();
    expect(f.listeners()).toBe(0);
  });

  it('подписка только через subscribeState корректно подключает и отключает сессию', () => {
    const f = fakeSession();
    const ticker = new SessionTicker(f.session, manualFrames());
    expect(f.listeners()).toBe(0);
    const off = ticker.subscribeState(() => {});
    expect(f.listeners()).toBe(4);
    off();
    expect(f.listeners()).toBe(0);
  });
});

describe('ReactionPrompt: владение в мультиплеере и фильтрация ИИ', () => {
  function withPending(who: string, controller: string, endTurnVisible = true): GameSession {
    const base = createMockSession('combat');
    const st = base.getState();
    const entity = st.entities[who] ?? st.entities.pim;
    if (!entity) throw new Error('expected entity fixture');
    const prompt: ReactionPrompt = {
      id: 'rx-1',
      who,
      reaction: 'shield',
      window: 'afterRoll',
      trigger: { actor: 'corvin', target: who },
      options: ['1'],
    } as ReactionPrompt;
    return {
      ...base,
      getState: () => ({
        ...st,
        entities: { ...st.entities, [who]: { ...entity, id: who, controller } },
        pendingReaction: prompt,
      }),
      vm: {
        ...base.vm,
        hotbar: (id: string) => {
          const hb = base.vm.hotbar(id);
          return id === who ? { ...hb, endTurn: { ...hb.endTurn, visible: endTurnVisible } } : hb;
        },
      },
    };
  }

  it('скрывает реакцию для ИИ и чужого игрока в мультиплеере', () => {
    expect(reactionPromptVM(withPending('pim', 'ai', true))).toBeNull();
    expect(reactionPromptVM(withPending('pim', 'player-2', false))).toBeNull();
    expect(reactionPromptVM(withPending('pim', 'player-2', true), { localPlayerId: 'player-1' })).toBeNull();
    expect(reactionPromptVM(withPending('pim', 'player-1', true), { localPlayerId: 'player-1' })).not.toBeNull();
    expect(
      renderToString(createElement(GameUI, { session: withPending('pim', 'player-2', false), layout: 'bg3' })),
    ).not.toContain('lp-reaction');
    expect(
      renderToString(createElement(GameUI, { session: withPending('pim', 'player-1', true), layout: 'bg3' })),
    ).toContain('lp-reaction');
  });
});

describe('i18n: добавленные ключи ошибок и типов существ', () => {
  it('содержит ui.creatureType.fey и причины мультиплеера в ru и en', () => {
    for (const key of [
      'ui.creatureType.fey',
      'rules.reason.desync',
      'rules.reason.disconnected',
      'rules.reason.invalidCommand',
    ]) {
      expect(UI_STRINGS.ru[key], `ru:${key}`).toBeTruthy();
      expect(UI_STRINGS.en[key], `en:${key}`).toBeTruthy();
    }
  });
});
