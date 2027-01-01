import type { GameSession, HoverWarningVM, InputMode, PickResult } from '@luprodo/game';
import type { Translate } from './i18n/useT';
import type { UiLocal, UiStore } from './store';

type Targeting = Extract<InputMode, { kind: 'targeting' }>;
export type Confirmation =
  | { kind: 'endTurn'; key: string; unused: { action: boolean; attacks: number } }
  | { kind: 'cast'; key: string; warnings: HoverWarningVM[]; pick?: PickResult };

/** Only warning.entities names victims. The overlay also includes protected allies and enemies. */
export function warningText(session: GameSession, t: Translate, warning: HoverWarningVM): string {
  if (warning.kind === 'opportunityAttack') return t('ui.hover.oaShort');
  if (warning.kind !== 'friendlyFire' || !warning.entities?.length) return t(warning.text);
  const { entities } = session.getState();
  const victims = new Set(warning.entities);
  const names = [...victims].map((id) => t(entities[id]?.name ?? session.vm.portrait(id)?.name ?? { text: id }));
  const actor = session.input.actor;
  const caster = actor && entities[actor];
  const protectedCount = caster
    ? session.input.overlay.aoe?.affected.filter((id) => {
        const c = entities[id];
        return c && c.id !== actor && c.life.state !== 'dead' && c.faction === caster.faction && !victims.has(id);
      }).length
    : 0;
  const list = t('ui.hover.friendlyFireList', { names: names.join(', ') });
  return protectedCount ? `${list} · ${t('ui.hover.protectedCount', { n: protectedCount })}` : list;
}

/** An end-turn reminder owns only repeat-to-confirm and Escape, not the camera or HUD. */
export function hasBlockingChoice(ui: UiLocal): boolean {
  return ui.confirmation?.kind === 'cast' || !!ui.focusRoll;
}

export function dismissEndTurn(ui: UiStore) {
  if (ui.get().confirmation?.kind === 'endTurn') clearConfirmation(ui);
}

export function clearConfirmation(ui: UiStore) {
  if (ui.get().confirmation) ui.update((s) => ({ ...s, confirmation: undefined }));
}

/** Measure drift from the reviewed click, never from the preceding pointer move. */
function sameCastPick(a?: PickResult, b?: PickResult): boolean {
  if (!a || !b) return a === b;
  if (a.entity !== b.entity || a.prop !== b.prop) return false;
  const p = a.point;
  const q = b.point;
  if (!p || !q) return p === q;
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= 0.1;
}

function confirmed(ui: UiStore, next: Confirmation) {
  const previous = ui.get().confirmation;
  if (
    previous?.kind === next.kind &&
    previous.key === next.key &&
    (previous.kind !== 'cast' || (next.kind === 'cast' && sameCastPick(previous.pick, next.pick)))
  ) {
    clearConfirmation(ui);
    return true;
  }
  ui.update((s) => ({ ...s, confirmation: next }));
  return false;
}

/** Space and the HUD button share the same one-shot decision. */
export function allowEndTurn(session: GameSession, ui: UiStore): boolean {
  const state = session.getState?.();
  const actor = session.input.actor;
  if (state?.mode === 'combat' && actor && ui.get().settings.confirmEndTurn !== false) {
    const { enabled, unused } = session.vm.hotbar(actor).endTurn;
    if (enabled && unused && (unused.action || unused.attacks > 0)) {
      const { action, attacks } = unused;
      return confirmed(ui, {
        kind: 'endTurn',
        key: JSON.stringify([state.seq, actor, action, attacks]),
        unused: { action, attacks },
      });
    }
  }
  clearConfirmation(ui);
  return true;
}

function castRisk(session: GameSession, mode: Targeting, pick?: PickResult): Confirmation | undefined {
  const info = session.vm.hoverInfo();
  if (pick && !info?.valid) return;
  const warnings = info?.warnings.filter((w) => w.kind === 'friendlyFire' || w.kind === 'breaksConcentration') ?? [];
  // The hover disappears over the HUD when confirming a partial multi-target selection.
  if (!pick && !info) {
    const slot = session.vm
      .hotbar(mode.actor)
      .tabs.flatMap((tab) => tab.slots)
      .find((s) => s.active);
    if (slot?.breaksConcentration) warnings.push({ kind: 'breaksConcentration', text: slot.breaksConcentration });
  }
  if (!warnings.length) return;
  const state = session.getState();
  const key = JSON.stringify([
    state.seq,
    mode,
    session.input.overlay.aoe?.affected.slice().sort(),
    (info?.warnings ?? warnings).map((w) => ({ ...w, entities: w.entities?.slice().sort() })),
    state.entities[mode.actor]?.concentration,
  ]);
  return { kind: 'cast', key, warnings, pick };
}

/** The host owns world picking. Decorate the two public commit paths only while GameUI is mounted.
 * Re-evaluate the exact click synchronously: the last pointermove may still be queued for the next frame. */
export function installCombatSafety(session: GameSession, ui: UiStore) {
  const { input } = session;
  const { pointerDown, confirmTargeting } = input;
  const allow = (mode: Targeting, pick?: PickResult) => {
    const risk = castRisk(session, mode, pick);
    if (risk) return confirmed(ui, risk);
    clearConfirmation(ui);
    return true;
  };
  const guardedPointer: typeof pointerDown = (pick, button, mods) => {
    const mode = input.mode;
    if (
      button === 'left' &&
      mode.kind === 'targeting' &&
      !input.snapshot().touchPreview &&
      ui.get().settings.confirmRisk !== false &&
      !(mode.targeting === 'creature' && mode.picked.length + 1 < mode.needed)
    ) {
      if (input.previewExact) input.previewExact(pick);
      else input.pointerMove(pick);
      if (!allow(mode, pick)) return;
    } else clearConfirmation(ui);
    pointerDown.call(input, pick, button, mods);
  };
  const guardedConfirm = () => {
    if (
      input.mode.kind === 'targeting' &&
      input.snapshot().canConfirm &&
      ui.get().settings.confirmRisk !== false &&
      !allow(input.mode)
    )
      return false;
    return confirmTargeting?.call(input) ?? false;
  };
  input.pointerDown = guardedPointer;
  if (confirmTargeting) input.confirmTargeting = guardedConfirm;
  let lastMode = input.mode;
  let lastActor = input.actor;
  const offInput = input.subscribe((snap) => {
    const pending = ui.get().confirmation;
    if (
      lastMode !== snap.mode ||
      (pending?.kind === 'endTurn' && (snap.actor !== lastActor || snap.touchPreview)) ||
      (pending?.kind === 'cast' &&
        pending.pick &&
        (snap.mode.kind !== 'targeting' ||
          !sameCastPick(pending.pick, snap.hover) ||
          castRisk(session, snap.mode, snap.hover)?.key !== pending.key))
    )
      clearConfirmation(ui);
    lastMode = snap.mode;
    lastActor = snap.actor;
  });
  const offState = session.subscribe(() => clearConfirmation(ui));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Confirmation | undefined;
  const offUi = ui.subscribe(() => {
    const next = ui.get().confirmation;
    if (next === last) return;
    last = next;
    clearTimeout(timer);
    if (next) timer = setTimeout(() => clearConfirmation(ui), next.kind === 'endTurn' ? 3500 : 8000);
  });
  return () => {
    offState();
    offInput();
    offUi();
    clearTimeout(timer);
    clearConfirmation(ui);
    if (input.pointerDown === guardedPointer) input.pointerDown = pointerDown;
    if (input.confirmTargeting === guardedConfirm) input.confirmTargeting = confirmTargeting;
  };
}
