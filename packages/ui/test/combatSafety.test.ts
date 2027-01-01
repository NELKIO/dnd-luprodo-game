import {
  createMockSession,
  createSession,
  type GameSession,
  type HoverWarningVM,
  type InputMode,
  type PickResult,
} from '@luprodo/game';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { allowEndTurn, hasBlockingChoice, installCombatSafety, warningText } from '../src/combatSafety';
import { createT } from '../src/i18n/useT';
import { handleGameKey } from '../src/keyboard';
import { UiStore } from '../src/store';
import { TipStore } from '../src/tooltip/store';
import { DEFAULT_SETTINGS } from '../src/types';

const fire: HoverWarningVM = { kind: 'friendlyFire', entities: ['b', 'summon'], text: { text: 'Fire' } };
const concentration: HoverWarningVM = { kind: 'breaksConcentration', text: { text: 'Breaks Bless' } };
function createStore() {
  return new UiStore({
    settings: DEFAULT_SETTINGS,
    windows: {},
    scale: 1,
    preview: null,
    pinnedHover: null,
    focusRoll: null,
    toasts: [],
  });
}
function setup() {
  const ui = createStore();
  const mode: InputMode = {
    kind: 'targeting',
    actor: 'hero',
    choice: { action: 'fireball', slotLevel: 3 },
    targeting: 'area',
    picked: [],
    needed: 1,
  };
  const state = {
    mode: 'combat',
    seq: 3,
    party: { members: ['hero', 'a', 'b'] },
    entities: Object.fromEntries(
      ['hero', 'a', 'b', 'summon', 'enemy'].map((id) => [
        id,
        { id, name: { text: id }, faction: id === 'enemy' ? 'hostile' : 'party', life: { state: 'alive' } },
      ]),
    ),
  };
  const unused = { action: true, attacks: 0, bonus: true, movement: 1 };
  const hover = { valid: true, warnings: [fire, concentration] };
  const click = vi.fn(),
    confirm = vi.fn(() => true);
  const input = {
    actor: 'hero',
    mode: mode as InputMode,
    overlay: { aoe: { affected: ['hero', 'a', 'b', 'summon', 'enemy'] } },
    pointerDown: click,
    pointerMove: vi.fn(),
    confirmTargeting: confirm,
    cancel: vi.fn(),
    key: vi.fn(),
    subscribe: () => () => {},
    snapshot: () => ({ canConfirm: true, touchPreview: false }),
  };
  const session = {
    input,
    subscribe: () => () => {},
    getState: () => state,
    vm: {
      hoverInfo: () => hover,
      pendingRoll: () => null,
      dialogue: () => null,
      hotbar: () => ({ endTurn: { enabled: true, unused } }),
    },
  } as unknown as GameSession;
  const dispose = installCombatSafety(session, ui);
  const press = (code: string, repeat = false) =>
    handleGameKey(
      {
        code,
        repeat,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
        target: null,
        defaultPrevented: false,
        preventDefault() {},
      },
      { session, ui, tips: new TipStore(), closeTop: () => false, send: () => false },
    );
  const point = (x = 2): PickResult => ({ point: { x, y: 0, z: 0 } });
  const cast = (x?: number) => session.input.pointerDown(point(x), 'left');
  return { ui, session, state, unused, hover, click, confirm, input, mode, dispose, press, cast };
}

describe('combat safety', () => {
  it.each(['mouse', 'touch'])('intercepts a real Burning Hands cone only until reviewed (%s)', (device) => {
    const session = createMockSession('combat');
    const ui = createStore();
    const dispose = installCombatSafety(session, ui);
    const { input } = session;
    const initial = session.getState();
    const pick = { point: { x: 16.25, y: 0, z: 15.25 } };
    input.beginAction({ action: 'burningHands' });
    const click = () => (device === 'mouse' ? input.pointerDown(pick, 'left') : input.tap?.(pick));
    click();
    expect(session.vm.hoverInfo()?.warnings).toContainEqual(expect.objectContaining({ kind: 'friendlyFire' }));
    expect(session.getState()).toBe(initial);
    expect(ui.get().confirmation?.kind).toBe(device === 'mouse' ? 'cast' : undefined);
    click();
    expect(session.getState().entities.pim?.resources.spellSlot?.current).toBe(5);
    expect(input.mode.kind).toBe('select');
    expect(ui.get().confirmation).toBeUndefined();
    dispose();
  });
  it('keeps a reviewed cone through a tiny move and confirms on the next exact click', () => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const { input } = session;
    input.beginAction({ action: 'burningHands' });
    const point = (x: number) => ({ point: { x, y: 0, z: 15.25 } });
    input.pointerDown(point(16.25), 'left');
    const review = ui.get().confirmation;
    expect(review?.kind).toBe('cast');
    input.pointerMove(point(16.26));
    expect(ui.get().confirmation).toBe(review);
    input.pointerDown(point(16.27), 'left');
    expect(session.getState().entities.pim?.resources.spellSlot?.current).toBe(5);
    expect(ui.get().confirmation).toBeUndefined();
  });

  it('dismisses the review immediately when a tiny hover change includes another ally', () => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const { input } = session;
    input.beginAction({ action: 'burningHands' });
    input.pointerDown({ point: { x: 15.95, y: 0, z: 15.25 } }, 'left');
    expect(ui.get().confirmation?.kind).toBe('cast');
    input.pointerMove({ point: { x: 15.93, y: 0, z: 15.25 } });
    expect(input.overlay.aoe?.affected).toEqual(['kairen', 'ilvera']);
    expect(ui.get().confirmation).toBeUndefined();
  });

  it('tracks both sides of a cached cone edge and rechecks clicks ahead of the next hover frame', () => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const { input } = session;
    const initial = session.getState();
    input.beginAction({ action: 'burningHands' });
    const first = { point: { x: 15.95, y: 0, z: 15.25 } };
    const second = { point: { ...first.point, x: 15.93 } };
    input.pointerDown(first, 'left');
    input.pointerMove(first);
    input.pointerMove(second);
    expect(input.overlay.aoe?.affected).toEqual(['kairen', 'ilvera']);
    expect(ui.get().confirmation).toBeUndefined();
    input.pointerMove(first);
    expect(input.overlay.aoe?.affected).toEqual(['kairen']);
    expect(ui.get().confirmation).toBeUndefined();

    // A click can cancel the renderer's queued move before it reaches input.
    input.pointerDown(first, 'left');
    expect(ui.get().confirmation).toMatchObject({ kind: 'cast', pick: first });
    expect(input.overlay.aoe?.affected).toEqual(['kairen']);
    input.pointerDown(second, 'left');
    expect(input.overlay.aoe?.affected).toEqual(['kairen', 'ilvera']);
    expect(session.getState()).toBe(initial);
    expect(ui.get().confirmation).toMatchObject({ kind: 'cast', pick: second });
    input.pointerDown(second, 'left');
    expect(session.getState()).not.toBe(initial);
  });

  it('requires a new review for changed enemies, warnings or direct targets even within a twitch', () => {
    const { session, input, hover, cast, click, dispose } = setup();
    onTestFinished(dispose);
    cast();
    input.overlay.aoe.affected.pop(); // enemy leaves, identical friendly-fire list
    cast(2.01);
    hover.warnings = [{ ...fire, entities: ['a', 'summon'] }, concentration];
    cast(2.02);
    const pick = { point: { x: 2.02, y: 0, z: 0 }, entity: 'a' };
    session.input.pointerDown(pick, 'left');
    session.input.pointerDown({ ...pick, entity: 'b' }, 'left');
    expect(click).not.toHaveBeenCalled();
    session.input.pointerDown({ ...pick, entity: 'b' }, 'left');
    expect(click).toHaveBeenCalledOnce();
  });

  it('uses the exact warning list including summons, separately counting protected allies', () => {
    const { session, dispose } = setup();
    expect(warningText(session, createT('en'), fire)).toBe('Allies in area: b, summon · Protected: 1');
    expect(warningText(session, createT('ru'), fire)).toBe('Заденет союзников: b, summon · Защищено: 1');
    dispose();
  });
  it('reviews the exact point, choice, risks and state version before repeat or Enter; Escape cancels', () => {
    const { state, mode, hover, click, cast, ui, press, input, dispose } = setup();
    cast();
    cast(2.2);
    mode.choice.slotLevel = 4;
    cast(2.2);
    state.seq++;
    cast(2.2);
    hover.warnings = [concentration];
    cast(2.2);
    expect(click).not.toHaveBeenCalled();
    press('Escape');
    expect(input.cancel).toHaveBeenCalledOnce();
    expect(ui.get().confirmation).toBeUndefined();
    cast();
    press('Enter', true);
    expect(click).not.toHaveBeenCalled();
    press('Enter');
    expect(click).toHaveBeenCalledOnce();
    cast();
    cast();
    expect(click).toHaveBeenCalledTimes(2);
    dispose();
    expect(input.pointerDown).toBe(click);
  });
  it('guards explicit confirmation too, but never adds a third tap or blocks safe actions', () => {
    const { session, input, hover, confirm, click, cast, dispose, ui } = setup();
    expect(session.input.confirmTargeting?.()).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(session.input.confirmTargeting?.()).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
    input.snapshot = () => ({ canConfirm: true, touchPreview: true });
    cast();
    expect(click).toHaveBeenCalledOnce();
    input.snapshot = () => ({ canConfirm: true, touchPreview: false });
    hover.warnings = [];
    cast();
    expect(click).toHaveBeenCalledTimes(2);
    ui.update((s) => ({ ...s, settings: { ...s.settings, confirmRisk: false } }));
    hover.warnings = [fire];
    cast();
    expect(click).toHaveBeenCalledTimes(3);
    dispose();
  });
  it('keeps the reminder passive but still guards a risky cast', () => {
    const { ui, session, cast, click, dispose } = setup();
    onTestFinished(dispose);
    expect(allowEndTurn(session, ui)).toBe(false);
    expect(hasBlockingChoice(ui.get())).toBe(false);
    cast();
    expect(ui.get().confirmation?.kind).toBe('cast');
    expect(hasBlockingChoice(ui.get())).toBe(true);
    expect(click).not.toHaveBeenCalled();
    cast();
    expect(click).toHaveBeenCalledOnce();
    expect(ui.get().confirmation).toBeUndefined();
  });

  it.each(['fireBolt', 'burningHands', 'dash'])('enters %s targeting on the first action selection', (action) => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.beginAction({ action }, 'pim');
    expect(session.input.mode).toMatchObject({ kind: 'targeting', choice: { action } });
    expect(ui.get().confirmation).toBeUndefined();
    expect(session.input.actor).toBe('pim');
  });

  it.each([
    { pick: { point: { x: 18.75, y: 0, z: 13.25 } }, command: 'moveTo' },
    { pick: { entity: 'corvin' }, command: 'useAction' },
  ])('passes the first world click through to $command', ({ pick, command }) => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const send = vi.spyOn(session, 'send');
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.pointerMove(pick);
    session.input.clearHover?.();
    expect(ui.get().confirmation?.kind).toBe('endTurn');
    session.input.pointerDown(pick, 'left');
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ t: command, actor: 'pim' }));
    expect(send).toHaveReturnedWith(expect.objectContaining({ ok: true }));
    expect(ui.get().confirmation).toBeUndefined();
  });

  it('opens a nearby loot container on the first click without relying on a state change', () => {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState());
    const chest = session.map.def.props.find((p) => p.id === 'chest_trial');
    expect.assert(chest && state.entities.pim);
    state.entities.pim.pos = chest.pos;
    state.props[chest.id] = { open: true, locked: false };
    session.debug.load(state);
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const intent = vi.fn();
    onTestFinished(session.input.onIntent(intent));
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.pointerDown({ prop: chest.id }, 'left');
    expect(intent).toHaveBeenCalledExactlyOnceWith({
      t: 'toggleInventory',
      actor: 'pim',
      container: { prop: chest.id },
    });
    expect(ui.get().confirmation).toBeUndefined();
  });

  it('dismisses on the first touch without consuming the normal preview or adding a third tap', () => {
    const session = createMockSession('combat');
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    const send = vi.spyOn(session, 'send');
    const pick = { point: { x: 18.75, y: 0, z: 13.25 } };
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.tap?.(pick);
    expect(ui.get().confirmation).toBeUndefined();
    expect(session.input.snapshot().touchPreview).toBe(true);
    expect(send).not.toHaveBeenCalled();
    session.input.tap?.(pick);
    expect(send).toHaveBeenCalledExactlyOnceWith({ t: 'moveTo', actor: 'pim', dest: pick.point });
  });

  it('switches the shared turn actor immediately and requires a fresh confirmation for that actor', () => {
    const session = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    onTestFinished(() => session.dispose());
    const state = structuredClone(session.getState());
    const combat = state.combat;
    expect.assert(combat);
    const actor = combat.turn.actorId;
    const ally = combat.order.find((e) => e.entityId !== actor && state.party.members.includes(e.entityId));
    expect.assert(ally);
    combat.order = combat.order.filter((e) => e !== ally);
    combat.index = combat.order.findIndex((e) => e.entityId === actor);
    combat.order.splice(combat.index + 1, 0, ally);
    session.debug.load(state);
    const ui = createStore();
    onTestFinished(installCombatSafety(session, ui));
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.selectEntity?.(ally.entityId);
    expect(session.input.actor).toBe(ally.entityId);
    expect(ui.get().confirmation).toBeUndefined();
    expect(allowEndTurn(session, ui)).toBe(false);
    session.input.pointerDown({ entity: actor }, 'left');
    expect(session.input.actor).toBe(actor);
    expect(ui.get().confirmation).toBeUndefined();
  });

  it('shares Space and button confirmation for actions and Extra Attack, not movement or bonus actions', () => {
    const { ui, session, input, unused, press, dispose } = setup();
    input.mode = { kind: 'select' };
    press('Space');
    press('Space', true);
    expect(input.key).not.toHaveBeenCalled();
    expect(allowEndTurn(session, ui)).toBe(true);
    unused.action = false;
    unused.attacks = 1;
    press('Space');
    expect(input.key).not.toHaveBeenCalled();
    press('Space');
    expect(input.key).toHaveBeenCalledOnce();
    unused.attacks = 0;
    press('Space');
    expect(input.key).toHaveBeenCalledTimes(2);
    unused.action = true;
    ui.update((s) => ({ ...s, settings: { ...s.settings, confirmEndTurn: false } }));
    press('Space');
    expect(input.key).toHaveBeenCalledTimes(3);
    dispose();
  });
});
