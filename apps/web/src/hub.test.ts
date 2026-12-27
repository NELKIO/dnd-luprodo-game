import { loadFixture } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_SETTINGS_KEY } from './audio/audioSettings';
import { takeReceipt } from './chronicle';
import { lessons } from './exams/examCatalog';
import { recordPass } from './exams/progress';
import { formatSaveMeta, Hub, type HubProps, hubNavigation, saveChapterLabel } from './Hub';
import { hubT } from './i18n/hubT';
import {
  resolveImportTargetSlot,
  resolveSaveModalEscape,
  SaveSlotsModal,
  STANDARD_SAVE_SLOTS,
  shouldConfirmSaveOverwrite,
} from './SaveSlotsModal';
import { AUTOSAVE_SLOT, createMemoryStorage, QUICKSAVE_SLOT, saveGame } from './saves';

vi.mock('virtual:luprodo-hub-shots', () => ({ default: ['sakura', 'twilight'] }));
vi.mock('virtual:luprodo-credits', () => ({
  default: { source: 'test', rules: '', ccby: [], packs: [], fonts: [], ai: [] },
}));

function renderHub(lang: HubProps['lang'], actions: Pick<HubProps, 'onTower' | 'onExams' | 'onMapEditor'> = {}) {
  const noop = () => {};
  return renderToString(
    createElement(Hub, {
      lang,
      credits: false,
      onLang: noop,
      onCredits: noop,
      onPlay: noop,
      onContinue: noop,
      onSimulator: noop,
      onCreator: noop,
      ...actions,
    }),
  );
}

describe('Hub: 3 пробные главы (1 → 2 → 3) и метаданные сохранений', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('выбирает стартовую атмосферу Hub по системной теме prefers-color-scheme', () => {
    for (const [scheme, expected] of [
      ['light', 'sakura'],
      ['dark', 'twilight'],
    ] as const) {
      vi.stubGlobal('window', {
        matchMedia: (query: string) => ({ matches: query === `(prefers-color-scheme: ${scheme})` }),
      });
      const html = renderHub('ru');
      expect(html).toContain(`hub--${expected}`);
      expect(html).toContain(`hub/${expected}.jpg`);
      expect(html).toMatch(new RegExp(`data-preset-pick="${expected}"[^>]*aria-pressed="true"`));
    }
  });
  it('рендерит 3 пробные главы в порядке 1 → 2 → 3 в RU и EN без сырых ключей', () => {
    for (const lang of ['ru', 'en'] as const) {
      const html = renderHub(lang);
      expect(html).toContain('hub--twilight');
      expect(html).toContain('hub/twilight.jpg');
      expect(html).toMatch(/data-preset-pick="twilight"[^>]*aria-pressed="true"/);
      expect(html).toMatch(/data-preset-pick="sakura"[^>]*aria-pressed="false"/);
      const i1 = html.indexOf('data-menu-tournament');
      const i2 = html.indexOf('data-menu-caravan');
      const i3 = html.indexOf('data-menu-trial');
      expect(i1).toBeGreaterThan(-1);
      expect(i2).toBeGreaterThan(i1);
      expect(i3).toBeGreaterThan(i2);
      expect(html).toContain('data-menu-new');
      expect(html).toContain('data-menu-saves');
      expect(html).toContain('data-credits-btn');
      expect(html).not.toContain('hub-dev');
      expect(html).not.toContain('gallery=1');
      expect(html).not.toMatch(/\bui\.hub\.[a-zA-Z.]+/);
      if (lang === 'ru') {
        expect(html).toContain('Пробные главы');
        expect(html).toContain('Пробная глава 1: Финал турнира');
        expect(html).toContain('Пробная глава 2: Засада на караван');
        expect(html).toContain('Пробная глава 3: Двор испытаний');
      } else {
        expect(html).toContain('Story Trials');
        expect(html).toContain('Story trial 1: Tournament Final');
        expect(html).toContain('Story trial 2: Caravan Ambush');
        expect(html).toContain('Story trial 3: Trial Courtyard');
      }
    }
  });

  it('показывает входы Академии, прогресс экзаменов и отдельную ширму на выбранном языке', () => {
    const noop = () => {};
    const localStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage });
    const first = lessons[0];
    if (!first) throw new Error('Empty exam catalog');
    recordPass(first, false, localStorage);
    for (const lang of ['ru', 'en'] as const) {
      const html = renderHub(lang, { onTower: noop, onExams: noop, onMapEditor: noop });
      const labels =
        lang === 'ru'
          ? ['Башня испытаний', 'Экзамены Академии', 'Конструктор арен', 'Ширма мастера']
          : ['Tower of Trials', 'Academy Exams', 'Arena Builder', 'DM Screen'];
      for (const label of labels) expect(html).toContain(label);
      for (const menu of ['tower', 'exams', 'map-editor', 'dm']) expect(html).toContain(`data-menu-${menu}`);
      expect(html).toContain(`1/${lessons.length}`);
      expect(html).toContain(`href="?page=dm&amp;lang=${lang}" target="_blank" rel="noopener"`);
    }
  });

  it('открывает панели и поповер поверх выбранной панели, Escape снимает по одному слою', () => {
    const quick = { panel: 'quick', audio: false } as const;
    const campaign = hubNavigation(quick, 'campaign');
    expect(campaign).toEqual({ panel: 'campaign', audio: false });
    const audio = hubNavigation(campaign, 'audio');
    expect(audio).toEqual({ panel: 'campaign', audio: true });
    expect(hubNavigation(audio, 'audio')).toEqual(campaign);
    expect(hubNavigation(audio, 'escape')).toEqual(campaign);
    const tools = hubNavigation(campaign, 'tools');
    expect(tools).toEqual({ panel: 'tools', audio: false });
    expect(hubNavigation(tools, 'tools')).toEqual(quick);
    expect(hubNavigation(tools, 'escape')).toEqual(quick);
  });

  it('сохраняет уникальные точки входа, мету продолжения и выбор расписки в обеих локалях', () => {
    const localStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage });
    const noop = () => {};
    const actions = { onTower: noop, onExams: noop, onMapEditor: noop };
    const fresh = renderHub('ru', actions);
    expect(fresh).not.toMatch(/data-menu-(continue|slots)|data-remember-caravan/);
    expect(fresh.match(/class="hub-choice\b/g)).toHaveLength(5);
    takeReceipt('flourRuse', localStorage);
    saveGame(localStorage, QUICKSAVE_SLOT, loadFixture('start').state, {
      preset: 'sakura',
      savedAt: 1_700_000_000_000,
    });
    for (const lang of ['ru', 'en'] as const) {
      const html = renderHub(lang, actions);
      expect(html).toContain('data-hub-panel="quick"');
      expect(html.match(/class="hub-choice\b/g)).toHaveLength(6);
      for (const name of [
        'continue',
        'slots',
        'saves',
        'simulator',
        'campaign',
        'tower',
        'creator',
        'tools',
        'echo',
        'tournament',
        'caravan',
        'trial',
        'new',
        'exams',
        'map-editor',
        'dm',
      ]) {
        expect(html.match(new RegExp(`data-menu-${name}=`, 'g')), name).toHaveLength(1);
      }
      expect(html).toContain('data-remember-caravan');
      expect(html).toContain('data-has-save="1"');
      expect(html).toContain('aria-describedby="hub-saves"');
      expect(html).toContain('data-menu-episode="stage0-echo-orrery"');
      expect(html).toContain('data-menu-episode="stage0-echo-forge"');
      expect(html).toMatch(/data-menu-campaign[^>]+aria-expanded="false"/);
      expect(html).toMatch(/data-menu-tools[^>]+aria-expanded="false"/);
      for (const code of ['ru', 'en']) expect(html).toContain(`data-lang-btn="${code}"`);
      expect(html).not.toMatch(/\bui\.hub\./);
    }
  });

  it('показывает сохранённые уровни звука и выключатель без подключённого аудиодвижка', () => {
    const volume = { master: 0.25, music: 0, sfx: 1 };
    vi.stubGlobal('window', {
      localStorage: createMemoryStorage({ [AUDIO_SETTINGS_KEY]: JSON.stringify({ volume, muted: true }) }),
    });
    for (const lang of ['ru', 'en'] as const) {
      const html = renderHub(lang);
      expect(html).not.toMatch(/data-menu-(tower|map-editor|exams)/);
      expect(html).toMatch(/data-hub-audio[^>]*aria-controls="hub-audio"[^>]*aria-expanded="false"/);
      expect(html).toMatch(/<section id="hub-audio"[^>]*hidden=""/);
      expect(html).toContain(lang === 'ru' ? 'Без звука' : 'Mute all');
      expect(html).toMatch(/data-hub-mute[^>]*checked=""/);
      for (const [channel, level] of Object.entries(volume)) {
        expect(html).toMatch(new RegExp(`data-hub-volume="${channel}"[^>]*value="${level}"`));
      }
      expect(html).not.toContain('ui.settings.volume');
    }
  });

  it('подписывает главы в сохранениях для всех трёх сценариев (RU/EN)', () => {
    const baseState = loadFixture('start').state;
    const mk = (scenarioId?: string) => {
      const storage = createMemoryStorage();
      return saveGame(storage, QUICKSAVE_SLOT, scenarioId ? { ...baseState, scenarioId } : baseState, {
        preset: 'twilight',
        savedAt: 1_700_000_000_000,
        ...(scenarioId ? { scenarioId } : {}),
      });
    };
    const ru = hubT('ru');
    const en = hubT('en');
    expect(saveChapterLabel(mk('stage0-tournament'), ru)).toBe('Глава 1: Турнир');
    expect(saveChapterLabel(mk('stage0-caravan'), ru)).toBe('Глава 2: Караван');
    expect(saveChapterLabel(mk('stage0-trial'), ru)).toBe('Глава 3: Двор');
    expect(saveChapterLabel(mk('stage0-tournament'), en)).toBe('Ch. 1: Tournament');
    expect(saveChapterLabel(mk('stage0-caravan'), en)).toBe('Ch. 2: Caravan');
    expect(saveChapterLabel(mk('stage0-trial'), en)).toBe('Ch. 3: Courtyard');
    expect(formatSaveMeta(mk('stage0-tournament'), 'ru', ru)).toContain('Глава 1: Турнир · ');
    expect(formatSaveMeta(mk('stage0-tournament'), 'en', en)).toContain('Ch. 1: Tournament · ');
  });

  it('SaveSlotsModal отображает все 5 слотов, метаданные и действия для режимов load и manage', () => {
    const baseState = loadFixture('start').state;
    const storage = createMemoryStorage();
    saveGame(
      storage,
      AUTOSAVE_SLOT,
      { ...baseState, scenarioId: 'stage0-tournament' },
      {
        preset: 'twilight',
        savedAt: 1_700_000_000_000,
        scenarioId: 'stage0-tournament',
        partyNames: ['Кайрен', 'Ильвера'],
      },
    );
    saveGame(
      storage,
      'slot-2',
      { ...baseState, scenarioId: 'stage0-caravan' },
      {
        preset: 'sakura',
        savedAt: 1_700_000_120_000,
        scenarioId: 'stage0-caravan',
        partyNames: ['Кайрен', 'Тамир'],
      },
    );

    const noop = () => {};
    const loadHtml = renderToString(
      createElement(SaveSlotsModal, {
        lang: 'ru',
        mode: 'load',
        storage,
        onClose: noop,
        onLoad: noop,
      }),
    );
    for (const slot of STANDARD_SAVE_SLOTS) {
      expect(loadHtml).toContain(`data-save-slot-row="${slot}"`);
    }
    expect(loadHtml).toContain('Глава 1: Турнир');
    expect(loadHtml).toContain('Глава 2: Караван');
    expect(loadHtml).toContain('Кайрен, Ильвера');
    expect(loadHtml).toContain('Пусто');
    expect(loadHtml).toContain('data-load-slot="autosave"');
    expect(loadHtml).toContain('data-load-slot="slot-2"');
    expect(loadHtml).not.toContain('data-load-slot="slot-1"');
    expect(loadHtml).not.toContain('data-save-slot=');
    expect(loadHtml).toContain('data-import-save');
    expect(loadHtml).not.toMatch(/\bui\.saves\.[a-zA-Z.]+/);

    const manageHtml = renderToString(
      createElement(SaveSlotsModal, {
        lang: 'en',
        mode: 'manage',
        storage,
        onClose: noop,
        onLoad: noop,
        onSaveToSlot: () => null,
      }),
    );
    // In manage mode: Save buttons exist for quicksave and slot-1..3, never for autosave.
    expect(manageHtml).not.toContain('data-save-slot="autosave"');
    expect(manageHtml).toContain('data-save-slot="quicksave"');
    expect(manageHtml).toContain('data-save-slot="slot-1"');
    expect(manageHtml).toContain('data-save-slot="slot-2"');
    expect(manageHtml).toContain('data-save-slot="slot-3"');
    expect(manageHtml).toContain('Ch. 1: Tournament');
    expect(manageHtml).toContain('Empty');
    expect(manageHtml).not.toMatch(/\bui\.saves\.[a-zA-Z.]+/);
  });

  it('SaveSlotsModal: подтверждение перезаписи, защита autosave при импорте и порядок Escape', () => {
    const baseState = loadFixture('start').state;
    const storage = createMemoryStorage();
    const rec = saveGame(storage, QUICKSAVE_SLOT, baseState, { preset: 'sakura', savedAt: 1_700_000_000_000 });

    // Escape cancels any armed confirmation first, only closes when idle.
    expect(resolveSaveModalEscape({ kind: 'delete', slot: 'slot-1' })).toBe('cancelConfirm');
    expect(resolveSaveModalEscape({ kind: 'overwrite', slot: 'slot-2' })).toBe('cancelConfirm');
    expect(resolveSaveModalEscape({ kind: 'import', record: rec, targetSlot: 'slot-1' })).toBe('cancelConfirm');
    expect(resolveSaveModalEscape(null)).toBe('close');

    // Saving onto an occupied slot requires overwrite confirmation; empty slot does not.
    const occupied = new Set<string>(['autosave', 'quicksave', 'slot-1']);
    expect(shouldConfirmSaveOverwrite('quicksave', occupied)).toBe(true);
    expect(shouldConfirmSaveOverwrite('slot-1', occupied)).toBe(true);
    expect(shouldConfirmSaveOverwrite('slot-2', occupied)).toBe(false);

    // Import never silently overwrites autosave or occupied slots.
    expect(resolveImportTargetSlot('autosave', new Set(['autosave']))).toEqual({
      slot: 'slot-1',
      needsConfirm: false,
    });
    expect(resolveImportTargetSlot('slot-1', new Set(['autosave', 'slot-1']))).toEqual({
      slot: 'slot-2',
      needsConfirm: false,
    });
    expect(resolveImportTargetSlot('slot-2', new Set(['autosave']))).toEqual({
      slot: 'slot-2',
      needsConfirm: false,
    });
    // When all manual slots are occupied, require explicit overwrite confirmation on a writable slot (never autosave).
    const full = new Set<string>(['autosave', 'quicksave', 'slot-1', 'slot-2', 'slot-3']);
    expect(resolveImportTargetSlot('autosave', full)).toEqual({ slot: 'slot-1', needsConfirm: true });
    expect(resolveImportTargetSlot('slot-3', full)).toEqual({ slot: 'slot-3', needsConfirm: true });
    expect(resolveImportTargetSlot('quicksave', full)).toEqual({ slot: 'quicksave', needsConfirm: true });

    // New confirmation labels exist in both RU and EN.
    const ru = hubT('ru');
    const en = hubT('en');
    expect(ru('ui.saves.overwriteConfirm')).toBe('Перезаписать?');
    expect(en('ui.saves.overwriteConfirm')).toBe('Overwrite?');
    expect(ru('ui.saves.importConfirm', { slot: ru('ui.saves.slot.slot-1') })).toContain('Слот 1');
    expect(en('ui.saves.importConfirm', { slot: en('ui.saves.slot.slot-1') })).toContain('Slot 1');
  });
});
