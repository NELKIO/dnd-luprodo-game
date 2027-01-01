import {
  createArchetypeDraft,
  createBattleSession,
  createMockSession,
  createSession,
  createTowerBattleSession,
  createTowerRun,
  type HotbarSlotVM,
  type HotbarTabVM,
} from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';
import { createT } from '../src/i18n/useT';
import { handleGameKey, type KeyLike } from '../src/keyboard';
import { HotbarFilters } from '../src/slots/Hotbar';
import {
  arrangeBar,
  type BarTab,
  barIdentity,
  barKey,
  barPage,
  DEFAULT_BAR,
  editBar,
  filterBar,
  loadBar,
  resolveBarRows,
  restoreBar,
  type Socket,
  saveBar,
} from '../src/slots/hotbarLayout';
import { UiStore } from '../src/store';
import { TipStore } from '../src/tooltip/store';
import { DEFAULT_SETTINGS } from '../src/types';

function slot(id: string, tier: HotbarSlotVM['tier'] = 'primary'): HotbarSlotVM {
  return {
    id,
    tier,
    name: { text: id },
    choice: { action: id },
    economy: 'action',
    costs: [],
    enabled: true,
    reasons: [],
    targeting: 'self',
    tags: [],
    active: false,
    concentration: false,
    tooltip: { kind: 'action', id, actor: 'pim' },
  };
}

const actions = [slot('frost'), slot('fireball'), slot('dash', 'utility')];
const order = arrangeBar(actions, null);
const { main, utility } = barPage(actions, order, 40, 0);
const unlocked = editBar(DEFAULT_BAR, { type: 'toggle' });
function move(from: Socket | undefined, to: Socket | undefined) {
  if (!from || !to) throw new Error('Missing socket');
  return { type: 'move', from, to, order } as const;
}

function memory() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

const key = barKey('pim', 'wizard');

describe('hotbar filters', () => {
  const tabs: HotbarTabVM[] = [
    { id: 'spells', label: { text: 'Spells' }, slots: [slot('frost'), { ...slot('fireball'), core: true }] },
    { id: 'class', label: { text: 'Class' }, slots: [slot('surge')] },
    { id: 'common', label: { text: 'Common' }, slots: [slot('stand', 'urgent'), slot('dash', 'utility')] },
    { id: 'items', label: { text: 'Items' }, slots: [slot('potion')] },
  ];
  it.each(['ru', 'en'] as const)('opens on All and restores it with the %s hidden-actions button', (lang) => {
    const saved = { main: ['fireball', null, 'expired', 'stand'], utility: ['dash'] };
    let view = filterBar(tabs, saved);
    const selectTab = (id: BarTab) => {
      view = filterBar(tabs, saved, id);
    };
    const header = () => HotbarFilters({ ...view, tabs, selectTab, t: createT(lang) });
    const original = view.visible;
    expect(view.selected).toBe('all');
    expect(view.hiddenCount).toBe(0);
    expect([...view.counts]).toEqual([
      ['all', 6],
      ['core', 2],
      ['spells', 2],
      ['class', 1],
      ['common', 2],
      ['items', 1],
    ]);
    expect(renderToString(header())).not.toContain('lp-hotbar__hidden');
    header().props.children[0].props.children[1].props.onClick();
    expect(view.selected).toBe('core');
    expect(view.visible).toEqual({ main: ['fireball', 'stand'], utility: [] });
    expect(renderToString(header())).toContain(lang === 'en' ? '+4 hidden · Show all' : '+4 скрыто · Показать все');
    header().props.children[1].props.onClick();
    expect(view.selected).toBe('all');
    expect(view.visible).toEqual(original);
    expect(view.hiddenCount).toBe(0);
  });

  it('counts hidden actions for every group, including utility, and falls back when a group disappears', () => {
    for (const { id, slots } of tabs) {
      const filtered = filterBar(tabs, null, id);
      expect(filtered.visible.main).toEqual(slots.map((s) => s.id));
      expect(filtered.hiddenCount).toBe(6 - slots.length);
    }
    expect(filterBar(tabs.slice(0, 1), null, 'items')).toMatchObject({ selected: 'all', hiddenCount: 0 });
    expect(filterBar(tabs.slice(0, 1), null, 'spells').hiddenCount).toBe(0);
  });
});

describe('hotbar editor', () => {
  it('starts locked and guards all edits, including those submitted after relocking', () => {
    expect(DEFAULT_BAR.locked).toBe(true);
    expect(unlocked.locked).toBe(false);
    const swap = move(main[0], main[1]);
    expect(editBar(DEFAULT_BAR, swap)).toBe(DEFAULT_BAR);
    const locked = editBar(editBar(unlocked, swap), { type: 'toggle' });
    expect(locked.order?.main).toEqual(['fireball', 'frost']);
    expect(editBar(locked, swap)).toBe(locked);
    expect(editBar(locked, { type: 'rows', delta: 1 })).toBe(locked);
    expect(editBar(locked, { type: 'reset' })).toBe(locked);
  });

  it('swaps with tactical actions and preserves empty sockets without mutating the source', () => {
    const swapped = editBar(unlocked, move(utility[0], main[0]));
    expect(swapped.order).toEqual({ main: ['dash', 'fireball'], utility: ['frost'] });
    const moved = editBar(unlocked, move(utility[0], main[4]));
    expect(moved.order).toEqual({ main: ['frost', 'fireball', null, null, 'dash'], utility: [null] });
    expect(order).toEqual({ main: ['frost', 'fireball'], utility: ['dash'] });
    expect(editBar(unlocked, move(main[4], main[0]))).toBe(unlocked);
    expect(editBar(unlocked, move(main[0], main[0]))).toBe(unlocked);
  });

  it('auto-collapses empty rows when rows is null, clamps explicit rows to 1–4, and pages instead of deleting bottom rows', () => {
    // 2 actions in 16 columns -> 1 row (no empty 2nd row!)
    expect(DEFAULT_BAR.rows).toBeNull();
    expect(resolveBarRows(DEFAULT_BAR, actions, order, 16)).toBe(1);
    // 18 actions in 16 columns -> 2 rows automatically
    const many = Array.from({ length: 18 }, (_, i) => slot(`s${i}`));
    expect(resolveBarRows(DEFAULT_BAR, many, arrangeBar(many, null), 16)).toBe(2);
    // Moving an action into slot index 17 (row 2) expands auto rows to 2
    const movedRow2 = editBar(unlocked, move(main[1], main[17]));
    expect(movedRow2.rows).toBeNull();
    if (!movedRow2.order) throw new Error('Missing layout');
    expect(resolveBarRows(movedRow2, actions, movedRow2.order, 16)).toBe(2);

    let bar = unlocked;
    for (let i = 0; i < 6; i++) bar = editBar(bar, { type: 'rows', delta: 1 });
    expect(bar.rows).toBe(4);
    bar = editBar(bar, move(main[1], main[39]));
    for (let i = 0; i < 6; i++) bar = editBar(bar, { type: 'rows', delta: -1 });
    expect(bar.rows).toBe(1);
    if (!bar.order) throw new Error('Missing layout');
    const overflow = barPage(actions, bar.order, 20, 99);
    expect(overflow.pages).toBe(2);
    expect(overflow.main[19]?.slot?.id).toBe('fireball');
    expect(barPage(actions, bar.order, 40, 0).main[39]?.slot?.id).toBe('fireball');
    const returned = editBar(bar, { ...move(overflow.main[19], main[0]), order: bar.order });
    expect(returned.order?.main[0]).toBe('fireball');
    expect(returned.order?.main[39]).toBe('frost');
  });

  it('paginates 64 caster actions in two default rows but honors a four-row override', () => {
    const spells = Array.from({ length: 64 }, (_, i) => slot(`spell${i}`));
    const order = arrangeBar(spells, null);
    const rows = resolveBarRows(DEFAULT_BAR, spells, order, 16);
    expect(rows).toBe(2);
    expect(barPage(spells, order, rows * 16, 1).main.at(-1)?.slot?.id).toBe('spell63');
    expect(resolveBarRows({ rows: 4 }, spells, order, 16)).toBe(4);
  });

  it('round-trips edits per character, fills gaps before appending, and resets to the dynamic default', () => {
    const storage = memory();
    const custom = editBar(editBar(unlocked, move(main[0], main[9])), { type: 'rows', delta: 1 });
    saveBar(key, custom, storage);
    const reloaded = loadBar(key, storage);
    expect(reloaded).toEqual(custom);
    expect(loadBar(barKey('pim', 'bard'), storage)).toEqual(DEFAULT_BAR);
    expect(loadBar(barKey('other', 'wizard'), storage)).toEqual(custom);
    const expanded = arrangeBar(
      [slot('newSpell'), ...actions, slot('potion'), slot('sneak', 'utility')],
      reloaded.order,
    );
    expect(expanded.main.slice(0, 3)).toEqual(['newSpell', 'fireball', 'potion']);
    expect(expanded.main[9]).toBe('frost');
    expect(expanded.utility).toEqual(['dash', 'sneak']);
    expect(arrangeBar(actions, expanded)).toBe(expanded);
    const relocked = editBar({ ...reloaded, order: expanded }, { type: 'toggle' });
    saveBar(key, relocked, storage);
    expect(loadBar(key, storage)).toEqual(relocked);
    saveBar(key, editBar(reloaded, { type: 'reset' }), storage);
    expect(loadBar(key, storage)).toEqual(DEFAULT_BAR);
  });

  it('restores edited All order, rows and lock after a reload and a different seat', () => {
    const storage = memory();
    const first = barKey('a0', 'custom_xyz');
    const swapped = editBar(unlocked, move(main[0], main[1]));
    const pinned = editBar(swapped, { type: 'rows', current: 2, delta: 1 });
    expect(saveBar(first, pinned, storage)).toBe(true);
    const reload = loadBar(barKey('a0', 'custom_xyz'), storage);
    expect(reload).toEqual({ locked: false, rows: 3, order: { main: ['fireball', 'frost'], utility: ['dash'] } });
    saveBar(first, editBar(reload, { type: 'toggle' }), storage);
    for (const actor of ['a1', 'alpha_0', 'spire_2', 'custom_xyz']) {
      const layout = loadBar(barKey(actor, 'custom_xyz'), storage);
      expect(layout).toEqual({ ...reload, locked: true });
      const view = filterBar([{ id: 'common', label: { text: 'Common' }, slots: actions }], layout.order);
      expect(view.selected).toBe('all');
      expect(view.visible.main).toEqual(['fireball', 'frost']);
    }
    expect(barKey('a1', 'battle:a1', 'Эйрен')).toBe(barKey('spire_0', 'battle:spire_0', 'Эйрен'));
    expect(barKey('a1', 'battle:a1', 'Эйрен')).not.toBe(barKey('a1', 'battle:a1', 'Леон'));
    expect(barKey('a1')).not.toBe(barKey('a0'));
  });

  it('shows Fireball sizing before aiming without duplicating live targeting controls over its slot', () => {
    const seed = createSession({ checkpoint: 'combat', autoAi: false });
    const draft = createArchetypeDraft('classWizard', seed.content, { level: 7 });
    seed.dispose();
    const session = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'targeting',
        alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
        beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
      },
      { autoAi: false },
    );
    try {
      const state = structuredClone(session.getState());
      expect.assert(state.combat);
      state.combat.index = state.combat.order.findIndex((o) => o.entityId === 'hero');
      state.combat.turn.actorId = 'hero';
      session.debug.load(state);
      session.input.beginAction({ action: 'fireball' }, 'hero');
      const html = renderToString(createElement(GameUI, { session, layout: 'diablo', settings: { lang: 'en' } }));
      expect(html).toContain('Sphere, 6 m radius');
      expect(html).toContain('Range: 45 m');
      expect(html).not.toContain('Distant Spell');
      expect(html).not.toContain('lp-targeting__variant');
      expect(html).toContain('lp-targeting__upcast');
      expect(html).toMatch(/<div class="lp-slot-wrap [^"]*" data-slot-row="\d+"><button[^>]+is-active[^>]+Fireball/);
    } finally {
      session.dispose();
    }
  });

  it('uses real draft ids across simulator, Tower seats and campaign, isolating same-name heroes and copies', () => {
    const seed = createSession({ checkpoint: 'combat', seed: 'bar-test', autoAi: false });
    const draft = createArchetypeDraft('vanguard', seed.content);
    const campaign = barIdentity(seed, 'kairen');
    const run = createTowerRun(
      { party: [{ ...draft, id: 'custom_xyz', name: 'Renamed' }, draft], seed: 'bar-test' },
      seed.content,
    );
    const tower = createTowerBattleSession(run, seed.content, { autoAi: false });
    seed.dispose?.();
    const session = createBattleSession(
      {
        arenaId: 'academyHall',
        preset: 'sakura',
        mode: 'pve',
        seed: 'bar-test',
        alpha: ['vanguard', 'custom_xyz', 'custom_other', 'custom_xyz'].map((id, i) => ({
          slotId: `a${i}`,
          team: 'alpha',
          controller: 'p1',
          source: { kind: 'custom', draft: { ...draft, id } },
        })),
        beta: [{ slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'scout' } }],
      },
      { autoAi: false },
    );
    try {
      expect(barIdentity(session, 'a0').key).toBe(campaign.key);
      const custom = barIdentity(session, 'a1');
      expect(barIdentity(tower, 'spire_1').key).toBe(campaign.key);
      expect(custom.key).toBe(barIdentity(tower, 'spire_0').key);
      expect(barIdentity(session, 'a2').unique).toBe(false);
      expect(custom.key).not.toBe(barIdentity(session, 'a2').key);
      expect(custom.key).not.toBe(barIdentity(session, 'a3').key);
      expect(custom.unique).toBe(false);
    } finally {
      tower.dispose?.();
      session.dispose?.();
    }
  });

  it('prefers exact legacy seats, recovers unique moved saves and never resurrects a reset', () => {
    const storage = memory();
    const id = { key: barKey('a1', 'custom_xyz'), legacy: ['a1', 'battle:a1', 'Ada'] as const, unique: true };
    const old = 'luprodo:hotbar:v1:["a0","battle:a0","Ada"]';
    const exact = 'luprodo:hotbar:v1:["a1","battle:a1","Ada"]';
    storage.setItem('luprodo:hotbar:v1:bad', 'bad');
    saveBar(old, unlocked, storage);
    expect(restoreBar(id, storage)).toEqual({ layout: unlocked, migrate: true });
    expect(restoreBar({ ...id, unique: false }, storage).layout).toBe(DEFAULT_BAR);
    saveBar('luprodo:hotbar:v1:["a2","battle:a2","Ada"]', unlocked, storage);
    expect(restoreBar(id, storage).layout).toBe(DEFAULT_BAR);
    const moved = editBar(unlocked, move(main[0], main[1]));
    saveBar(exact, moved, storage);
    const restored = restoreBar(id, storage);
    expect(restored).toEqual({ layout: moved, migrate: true });
    saveBar(id.key, restored.layout, storage);
    expect(restoreBar(id, storage)).toEqual({ layout: moved, migrate: false });
    saveBar(id.key, DEFAULT_BAR, storage);
    expect(restoreBar(id, storage)).toEqual({ layout: DEFAULT_BAR, migrate: false });
    expect(loadBar(exact, storage)).toEqual(moved);
  });

  it('uses the live item choice on re-equip and leaves other placements alone while absent', () => {
    const saved = { main: ['drink@potion', null, 'fireball'], utility: [] };
    const spells = [slot('fireball')];
    const absent = arrangeBar(spells, saved);
    expect(barPage(spells, absent, 20, 0).main[0]?.slot).toBeUndefined();
    const live = [...spells, { ...slot('drink@potion'), choice: { action: 'drink', itemId: 'new-id' } }];
    const page = barPage(live, arrangeBar(live, absent), 20, 0);
    expect(page.main[0]?.slot?.choice.itemId).toBe('new-id');
    expect(page.main[2]?.slot?.id).toBe('fireball');
  });

  it('falls back safely without a DOM, with denied storage, and with invalid or duplicate ids', () => {
    const storage = memory();
    const denied = () => {
      throw new Error('Access denied');
    };
    const unavailable = { getItem: denied, setItem: denied };
    expect(loadBar(key)).toBe(DEFAULT_BAR);
    expect(loadBar(key, unavailable)).toBe(DEFAULT_BAR);
    expect(saveBar(key, unlocked, unavailable)).toBe(false);
    expect(saveBar(key, unlocked, storage)).toBe(true);
    for (const raw of [
      '{',
      'null',
      '{}',
      JSON.stringify({ ...unlocked, rows: 8 }),
      JSON.stringify({ ...unlocked, locked: 'false' }),
      JSON.stringify({ ...unlocked, order: { main: ['a'], utility: ['a'] } }),
      JSON.stringify({ ...unlocked, order: { main: [1], utility: [] } }),
    ]) {
      storage.setItem(key, raw);
      expect(loadBar(key, storage)).toBe(DEFAULT_BAR);
    }
  });

  it('binds the visible order including 0, ignores empty cells, and respects keyboard guards', () => {
    const session = createMockSession('combat');
    const begin = vi.spyOn(session.input, 'beginAction').mockImplementation(() => {});
    const fallback = vi.spyOn(session.input, 'key');
    const ui = new UiStore({
      windows: {},
      settings: DEFAULT_SETTINGS,
      preview: null,
      pinnedHover: null,
      focusRoll: null,
      toasts: [],
      scale: 1,
    });
    const tips = new TipStore();
    const press = (code: string, extra?: Partial<KeyLike>) =>
      handleGameKey(
        {
          code,
          repeat: false,
          shiftKey: false,
          ctrlKey: false,
          metaKey: false,
          altKey: false,
          target: null,
          defaultPrevented: false,
          preventDefault() {},
          ...extra,
        },
        { session, ui, tips, send: () => false, closeTop: () => false },
      );
    const swapped = editBar(unlocked, move(main[1], main[0]));
    const actor = 'pim';
    ui.hotbar = { actor, cells: barPage(actions, arrangeBar(actions, swapped.order), 20, 0).main };
    press('Digit1');
    expect(begin).toHaveBeenLastCalledWith({ action: 'fireball' }, actor);
    const changed = editBar(unlocked, move(main[0], main[9]));
    ui.hotbar = { actor, cells: barPage(actions, arrangeBar(actions, changed.order), 20, 0).main };
    press('Digit0');
    expect(begin).toHaveBeenLastCalledWith({ action: 'frost' }, actor);
    press('Digit1');
    expect(begin).toHaveBeenCalledTimes(2);
    const nextPage = editBar(unlocked, move(main[0], main[20]));
    ui.hotbar = { actor, cells: barPage(actions, arrangeBar(actions, nextPage.order), 20, 1).main };
    press('Digit1');
    expect(begin).toHaveBeenLastCalledWith({ action: 'frost' }, actor);
    press('Digit1', { repeat: true });
    press('Digit1', { ctrlKey: true });
    press('Digit1', { target: { tagName: 'INPUT' } });
    for (const windows of [{ pause: true }, { logExpanded: true }, { mobileParty: true }]) {
      ui.update((s) => ({ ...s, windows }));
      press('Digit1');
      press('Space');
      press('Enter');
    }
    expect(begin).toHaveBeenCalledTimes(3);
    expect(fallback).not.toHaveBeenCalled();
    tips.dispose();
  });

  it('renders the saved edit state and actual hotkey labels without rendering gameplay drawers in edit mode', () => {
    const session = createMockSession('combat');
    const actor = session.input.actor ?? 'pim';
    const storage = memory();
    const id = barKey(actor, session.getState().entities[actor]?.templateId);
    const first = session.vm.hotbar(actor).quick[0];
    if (!first) throw new Error('Expected a quick action');
    const render = () => renderToString(createElement(GameUI, { session, layout: 'diablo', settings: { lang: 'en' } }));
    vi.stubGlobal('window', { localStorage: storage, innerWidth: 1600, innerHeight: 900 });
    try {
      saveBar(id, { locked: false, rows: 3, order: null }, storage);
      const editing = render();
      expect(editing).toContain('Add a row');
      expect(editing).toContain('data-socket="47"');
      expect(editing).not.toContain('lp-slot__drawer');
      const main = Array<string | null>(10).fill(null);
      main[9] = first;
      saveBar(id, { locked: true, rows: 2, order: { main, utility: [] } }, storage);
      const locked = render();
      expect(locked).not.toContain('data-socket=');
      expect(locked).toContain('data-hud-tab="all" aria-selected="true"');
      expect(locked).not.toContain('lp-hotbar__hidden');
      expect(locked).toContain('Unlock the hotbar');
      expect(locked).toContain('<kbd class="lp-slot__key">0</kbd>');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
