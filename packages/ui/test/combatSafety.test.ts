import {
  createMockSession,
  type GameSession,
  type HoverWarningVM,
  type InputMode,
  type PickResult,
} from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import { allowEndTurn, installCombatSafety, warningText } from '../src/combatSafety';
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
