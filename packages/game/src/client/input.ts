/**
 * Контроллер ввода (контракты §5.2): режимы выбор/движение/таргетинг/диалог, оверлей, курсор,
 * горячие клавиши. Скин передаёт сырые события (`pick = renderer.pick(x, y)`), UI — клики по хотбару и портретам.
 */
import type { Command, CommandResult, Creature, EntityId, GameEvent, GameState, Reason, Vec3 } from '@luprodo/rules';
import { effectiveAction, sharedTurnGroup, targetCount } from '@luprodo/rules';
import { controllable } from '../control';
import { type Adapter, atPosition, type Context, EPS } from '../rulesAdapter';
import type {
  ActionChoice,
  CursorKind,
  HotbarVM,
  HoverInfoVM,
  InputController,
  InputMode,
  InputSnapshot,
  KeyMods,
  LivePositions,
  OverlayState,
  PickResult,
  PointerButton,
  PresentationQueue,
  RecordedFixture,
  ShotAnglesVM,
  UiIntent,
} from '../types';
import {
  actionName,
  defaultVariantFor,
  isSelfConfirmAction,
  nameOf,
  slotOptions,
  upcastHintsFor,
  upcastLevels,
  variantsForAction,
} from './common';
import { compareShots } from './compareShots';
import { type Analysis, analyze, healingPlan, mapPick, sameHoverCell } from './intent';

export interface InputDeps {
  localPlayerId?: string;
  getState(): GameState;
  ctx: Context & { adapter: Adapter };
  send(cmd: Command): CommandResult;
  hotbar(actor: EntityId): HotbarVM;
  live?: LivePositions;
  presentation?: PresentationQueue;
  ghostPath?(): Vec3[] | undefined;
}

export interface InputImpl extends InputController {
  /** Exact preview for pre-commit safety checks at the edge of an AoE. */
  previewExact(pick: PickResult): void;
  /** Пересчитать после изменения состояния (сессия вызывает после каждого пакета событий). */
  sync(events?: readonly GameEvent[]): void;
  /** Начальное состояние ввода (контрольная точка). */
  reset(init?: RecordedFixture['input']): void;
  /** Превью наведения (`vm.hoverInfo`). */
  hoverInfo(): HoverInfoVM | null;
  /**
   * Послать намерение UI (сессия: окна контрольной точки). `held` — если UI ещё не подписан на `onIntent`,
   * намерение ждёт первого подписчика (сессия создаётся раньше, чем UI успевает подписаться).
   */
  emit(intent: UiIntent, opts?: { held?: boolean }): void;
}

const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];
function confirmedPicks(mode: Extract<InputMode, { kind: 'targeting' }>): EntityId[] {
  const targets = [...mode.picked];
  const last = targets.at(-1);
  if (mode.fillLast && last && targets.length < mode.needed) {
    targets.push(...Array<EntityId>(mode.needed - targets.length).fill(last));
  }
  return targets;
}

const SELECT: InputMode = { kind: 'select' };
/** Единственное мгновенное self-действие без шага подтверждения (однозначный подъём с земли). */
const INSTANT_SELF_ACTIONS = new Set(['standUp']);

export function createInputController(deps: InputDeps): InputImpl {
  const S = () => deps.getState();
  let mode: InputMode = SELECT;
  type Strike = Extract<Command, { t: 'useAction' }>;
  let interrupted: { cmd: Strike; round: number; reason?: Reason } | undefined;
  let selection: EntityId[] = [];
  let hover: PickResult | undefined;
  let inspected: EntityId | undefined;
  let comparison:
    | { seq: number; mode: InputMode; actor: EntityId; choice: ActionChoice; angles: ShotAnglesVM }
    | undefined;
  let lastAngles:
    | { state: GameState; seq: number; actor: EntityId; choice: ActionChoice; angles: ShotAnglesVM }
    | undefined;
  // Small moving window for a pointer oscillating across cell/target edges.
  // Cached analyses are for previews only; commits bypass the window.
  let moves:
    | {
        state: GameState;
        seq: number;
        actor?: EntityId;
        pending?: readonly GameEvent[];
        cells: { pick: PickResult; analysis: Analysis }[];
      }
    | undefined;
  let touch: { pick: PickResult; mode: InputMode; actor?: EntityId; scene: GameState['mode'] } | undefined;
  let showInteractables = false;
  let visionOverlay = false;
  let chalkMarks: OverlayState['chalkMarks'];
  let analysis: Analysis = { hover: null, cursor: 'default', highlights: [], markers: [], rangeRings: [], click: [] };
  let overlay: OverlayState = { selection: [], rangeRings: [], highlights: [], markers: [] };
  const listeners = new Set<(s: InputSnapshot) => void>();
  const intents = new Set<(i: UiIntent) => void>();
  /** Намерения `held`, отправленные до первого подписчика; очищаются после синхронного коммита монтирования. */
  let held: UiIntent[] = [];
  let heldGen = 0;

  const shownHp = (c: Creature): number => {
    let hp = c.hp.current;
    for (const e of deps.presentation?.queued() ?? []) {
      if (e.t === 'damage' && e.target === c.id) hp += e.hpLost ?? e.amount;
      else if (e.t === 'healed' && e.target === c.id) hp -= e.amount;
    }
    return Math.max(0, Math.min(c.hp.max, hp));
  };

  const currentActor = (): EntityId | undefined => {
    const s = S();
    const turn = s.combat?.turn.actorId;
    if (s.mode === 'combat') return turn && controllable(s.entities[turn], deps.localPlayerId, s) ? turn : undefined;
    return selection[0] ?? s.party.leader;
  };

  const canSwitchTurnTo = (s: GameState, id: EntityId): boolean => {
    if (s.mode !== 'combat' || !s.combat || s.pendingReaction) return false;
    const curId = s.combat.turn.actorId;
    if (id === curId) return false;
    if (!controllable(s.entities[curId], deps.localPlayerId, s) || !controllable(s.entities[id], deps.localPlayerId, s))
      return false;
    if (s.combat.groupDone?.includes(id)) return false;
    return sharedTurnGroup(s).includes(id);
  };

  const switchTurnTo = (id: EntityId): boolean => {
    mode = SELECT;
    hover = undefined;
    const ok = run([{ t: 'switchTurnActor', actor: id }]);
    recompute();
    return ok;
  };

  const stopExplorationWalk = (): boolean => {
    const s = S();
    if (s.mode !== 'exploration' || !deps.live) return false;
    const pathActors = Object.keys(s.paths ?? {});
    const candidates = pathActors.length > 0 ? pathActors : s.party.members;
    const moving = candidates.filter((id) => deps.live?.isMoving(id));
    if (moving.length === 0) return false;
    let stopped = false;
    for (const actor of moving) {
      const pose = deps.live.get(actor);
      if (!pose) continue;
      const r = deps.send({ t: 'stop', actor, at: pose.pos });
      if (r.ok) stopped = true;
    }
    return stopped;
  };

  const continuation = (): InputSnapshot['continuation'] => {
    const s = S();
    if (!interrupted || s.pendingReaction) return;
    const { cmd, round } = interrupted;
    const { actor, action, targets } = cmd;
    const target = targets.entities?.[0];
    const c = s.entities[actor];
    const raw = deps.ctx.content.actions[action];
    const reason =
      interrupted.reason ??
      (c?.life.state !== 'alive' || c.fled
        ? { code: 'incapacitated' }
        : s.combat?.round !== round || currentActor() !== actor
          ? { code: 'notYourTurn' }
          : !raw
            ? { code: 'unknownAction' }
            : (deps.ctx.adapter.actionReasons(s, actor, action, deps.ctx.content, cmd, deps.ctx.map)[0] ??
              deps.ctx.adapter.planTargets(s, actor, effectiveAction(raw, cmd, c), targets, deps.ctx, cmd).reasons[0]));
    return {
      action: actionName(deps.ctx.content, action),
      ...(target && s.entities[target] ? { target: nameOf(s, target) } : {}),
      ...(reason ? { reason } : {}),
    };
  };

  const splitFor = (m: Extract<InputMode, { kind: 'targeting' }>) => {
    const s = S();
    const c = s.entities[m.actor];
    const raw = deps.ctx.content.actions[m.choice.action];
    if (c && raw) return healingPlan(s, effectiveAction(raw, m.choice, c), m.picked, m.healing);
  };
  const selectedTargets = (m: Extract<InputMode, { kind: 'targeting' }>) => {
    if (m.points) return { points: m.points };
    const split = splitFor(m);
    return { entities: confirmedPicks(m), ...(split ? { healing: split.allocation } : {}) };
  };
  const canConfirmTargeting = (): boolean => {
    if (mode.kind !== 'targeting') return false;
    const s = S();
    if (s.pendingReaction) return false;
    if (s.mode === 'combat' && s.combat?.turn.actorId !== mode.actor) return false;
    const c = s.entities[mode.actor];
    const raw = deps.ctx.content.actions[mode.choice.action];
    if (!c || !raw) return false;
    const def = effectiveAction(raw, mode.choice, c);
    if (deps.ctx.adapter.actionReasons(s, c.id, def.id, deps.ctx.content, mode.choice, deps.ctx.map).length > 0)
      return false;
    if (isSelfConfirmAction(def)) {
      return deps.ctx.adapter.planTargets(s, c.id, def, {}, deps.ctx, mode.choice).reasons.length === 0;
    }
    if (mode.points)
      return (
        mode.points.length >= (mode.minPoints ?? 1) &&
        !deps.ctx.adapter.planTargets(s, c.id, def, selectedTargets(mode), deps.ctx, mode.choice).reasons.length
      );
    if (
      def.targeting.type === 'creature' &&
      mode.picked.length >= 1 &&
      (mode.picked.length < mode.needed || def.id === 'steelWindStrike' || splitFor(mode))
    ) {
      if (mode.castFrom) {
        const path = deps.ctx.adapter.planPath(s, c.id, mode.castFrom, deps.ctx);
        if (!path || path.cost > (s.combat?.turn.movementLeft ?? Infinity) + EPS) return false;
      }
      const plan = deps.ctx.adapter.planTargets(
        mode.castFrom ? atPosition(s, c, mode.castFrom) : s,
        c.id,
        def,
        selectedTargets(mode),
        deps.ctx,
        mode.choice,
      );
      return plan.reasons.length === 0;
    }
    return false;
  };

  // These checks can themselves run planPath/planTargets. Neither moving the
  // pointer nor reading the snapshot from each HUD slot changes the choice.
  const targetingOptions = (s: GameState) => {
    const c = mode.kind === 'targeting' ? s.entities[mode.actor] : undefined;
    const def = mode.kind === 'targeting' ? deps.ctx.content.actions[mode.choice.action] : undefined;
    const upcast = c && def && mode.kind === 'targeting' ? upcastLevels(c, def, mode.choice.variant) : undefined;
    const variants =
      mode.kind === 'targeting' && c && def
        ? variantsForAction(s, c, def, deps.ctx.content, deps.ctx.adapter, mode.choice, deps.ctx.map)
        : undefined;
    const confirmable = canConfirmTargeting();
    return {
      ...(mode.kind === 'targeting' ? { healing: splitFor(mode) } : {}),
      ...(upcast && mode.kind === 'targeting' && c && def
        ? {
            upcast,
            upcastHints: upcastHintsFor(effectiveAction(def, mode.choice, c), upcast, deps.ctx.content),
            slotOptions: slotOptions(c, def, upcast),
            slotLevel: mode.choice.slotLevel ?? upcast[0],
          }
        : {}),
      ...(mode.kind === 'targeting' && mode.choice.variant ? { variant: mode.choice.variant } : {}),
      ...(variants?.length ? { variants } : {}),
      ...(confirmable ? { canConfirm: true } : {}),
    };
  };
  let options:
    | { state: GameState; seq: number; mode: InputMode; value: ReturnType<typeof targetingOptions> }
    | undefined;
  let snap: InputSnapshot | undefined;
  const snapshot = (): InputSnapshot => {
    if (snap) return snap;
    const s = S();
    const actor = currentActor();
    if (!options || options.mode !== mode || options.state !== s || options.seq !== s.seq)
      options = { state: s, seq: s.seq, mode, value: targetingOptions(s) };
    const strike = continuation();
    snap = {
      ...(strike ? { continuation: strike } : {}),
      mode,
      ...options.value,
      overlay,
      cursor: analysis.cursor,
      selection: overlay.selection,
      ...(actor ? { actor } : {}),
      ...(hover ? { hover: { ...hover } } : {}),
      ...(inspected ? { inspected } : {}),
      showInteractables,
      ...(visionOverlay ? { visionOverlay } : {}),
      ...(touch ? { touchPreview: true } : {}),
    };
    return snap;
  };
  const publish = () => {
    snap = undefined;
    if (!listeners.size) return;
    const value = snapshot();
    for (const fn of [...listeners]) fn(value);
  };

  // An area boundary can split a hover cell. Both the stationary-pointer fast
  // path and the recent-sample cache must use the exact aim for these previews.
  const sameSample = (a: PickResult, b: PickResult) => {
    if (mode.kind !== 'targeting' || mode.targeting !== 'area') return sameHoverCell(a, b);
    return (
      a.entity === b.entity &&
      a.prop === b.prop &&
      a.point?.x === b.point?.x &&
      a.point?.y === b.point?.y &&
      a.point?.z === b.point?.z
    );
  };

  const recompute = (pointer = false) => {
    const s = S();
    const actor = currentActor();
    // Changing action, variant, selection, overlays, touch or shot comparison
    // invalidates the entire window. Clicks always take the exact path below.
    if (!pointer || touch || (comparison && comparison.angles.targetId !== hover?.entity)) moves = undefined;
    else {
      const pending = deps.presentation?.queued();
      if (!moves || moves.state !== s || moves.seq !== s.seq || moves.actor !== actor || moves.pending !== pending)
        moves = { state: s, seq: s.seq, actor, pending, cells: [] };
    }
    // A held tap belongs to one choice and one actor, never the next spell or turn.
    if (
      touch &&
      (hover !== touch.pick ||
        mode !== touch.mode ||
        currentActor() !== touch.actor ||
        s.mode !== touch.scene ||
        s.pendingReaction)
    ) {
      if (hover === touch.pick) hover = undefined;
      touch = undefined;
    }
    if (inspected && !s.entities[inspected]) inspected = undefined;
    const pick = hover;
    const cached = pick && moves?.cells.find((cell) => sameSample(cell.pick, pick));
    if (cached) {
      // Report the sampled point that actually produced the displayed path / AoE.
      hover = cached.pick;
      analysis = cached.analysis;
    } else {
      analysis = analyze({
        s,
        ctx: deps.ctx,
        mode,
        comparingShots:
          !!comparison &&
          comparison.seq === s.seq &&
          comparison.mode === mode &&
          comparison.angles.targetId === hover?.entity,
        ...(actor ? { actor } : {}),
        ...(hover ? { pick: hover } : {}),
        shownHp,
        visionOverlay,
      });
      if (moves && pick) {
        if (moves.cells.length >= 16) moves.cells.shift();
        moves.cells.push({ pick, analysis });
      }
    }
    if (comparison) {
      if (
        comparison.seq !== s.seq ||
        s.pendingReaction ||
        comparison.mode !== mode ||
        comparison.actor !== currentActor() ||
        comparison.angles.targetId !== hover?.entity ||
        !analysis.hover?.canCompareShots
      ) {
        comparison = undefined;
        moves = undefined;
      } else if (analysis.hover.shotAngles !== comparison.angles) analysis.hover.shotAngles = comparison.angles;
    }
    const highlights = [...analysis.highlights];
    if (inspected) {
      const target = s.entities[inspected];
      if (target && !highlights.some((h) => h.entity === inspected)) {
        const kind = target.faction === 'hostile' ? 'enemy' : target.faction === 'party' ? 'ally' : 'neutral';
        highlights.push({ entity: inspected, kind });
      }
    }
    if (showInteractables) {
      for (const p of deps.ctx.map.def.props)
        if (p.interact?.length && !s.props[p.id]?.destroyed && !highlights.some((h) => h.prop === p.id))
          highlights.push({ prop: p.id, kind: 'interactable' });
    }
    const forkGhostPath = deps.ghostPath?.();
    const f = s.flags;
    const center = { x: Number(f['bell.centerX']), y: Number(f['bell.centerY'] ?? 0), z: Number(f['bell.centerZ']) };
    const radius = Number(f['bell.radius']);
    const side = f['bell.controller'];
    const bellZone: OverlayState['bellZone'] =
      f['bell.active'] && radius > 0 && [center.x, center.y, center.z, radius].every(Number.isFinite)
        ? {
            center,
            radius,
            controller:
              side === 'alpha' || side === 'beta' || side === 'empty' || side === 'contested' ? side : 'unknown',
          }
        : undefined;
    overlay = {
      ...(bellZone ? { bellZone } : {}),
      ...(s.mode === 'combat' && chalkMarks?.length ? { chalkMarks } : {}),
      ...(forkGhostPath ? { forkGhostPath } : {}),
      // Selection is replaced, never edited in place. Preserve its identity on hover.
      selection,
      ...(hover && (hover.entity || hover.prop)
        ? {
            hovered: { ...(hover.entity ? { entity: hover.entity } : {}), ...(hover.prop ? { prop: hover.prop } : {}) },
          }
        : {}),
      ...(comparison
        ? {
            shotAnglePaths: comparison.angles.options.map(({ id, path, knownThreats }) => ({
              id,
              path,
              threats: knownThreats,
            })),
          }
        : analysis.path
          ? { path: analysis.path }
          : {}),
      ...(analysis.aoes ? { aoes: analysis.aoes } : {}),
      ...(analysis.aoe ? { aoe: analysis.aoe } : {}),
      ...(analysis.visionCones ? { visionCones: analysis.visionCones } : {}),
      rangeRings: analysis.rangeRings,
      highlights,
      markers: analysis.markers,
    };
    publish();
  };

  const emit = (i: UiIntent, opts?: { held?: boolean }) => {
    if (intents.size === 0 && opts?.held) {
      heldGen += 1;
      held.push(i);
    }
    for (const fn of [...intents]) fn(i);
  };

  const reject = (cmd: Command['t'], reasons: Reason[]) => emit({ t: 'rejected', cmd, reasons });

  /** Команды клика по порядку; первая отклонённая останавливает цепочку. */
  const run = (cmds: Command[]): boolean => {
    if (cmds.length && !S().pendingReaction) interrupted = undefined;
    for (const [i, cmd] of cmds.entries()) {
      const round = S().combat?.round;
      const r = deps.send(cmd);
      const next = cmds[i + 1];
      if (r.ok && round !== undefined && cmd.t === 'moveTo' && next?.t === 'useAction' && S().pendingReaction) {
        interrupted = { cmd: structuredClone(next), round };
        return true;
      }
      if (!r.ok) {
        reject(cmd.t, r.reasons);
        return false;
      }
    }
    return true;
  };

  // submit synchronously publishes the new state to HUD and overlay subscribers.
  // Retire the committed pick first: it is neither a second cast nor a move to
  // the summoned creature's occupied cell. Keep the selection on rejection.
  const commitTarget = (cmds: Command[]): boolean => {
    const previous = { mode, hover };
    mode = SELECT;
    hover = undefined;
    const ok = run(cmds);
    if (!ok && previous.mode.kind === 'targeting' && previous.mode.actor === currentActor()) {
      mode = previous.mode;
      hover = previous.hover;
    }
    recompute();
    return ok;
  };

  const withSlot = (choice: ActionChoice, c: Creature): ActionChoice => {
    const def = deps.ctx.content.actions[choice.action];
    const variant = choice.variant ?? (def && defaultVariantFor(S(), c, def, deps.ctx.content, deps.ctx.map));
    const levels = def && upcastLevels(c, def, variant);
    // Switching from a paid cast to a fixed-level use must drop the previous circle.
    const slotLevel = levels ? (choice.slotLevel ?? levels[0]) : def?.spell ? undefined : choice.slotLevel;
    return {
      action: choice.action,
      ...(choice.itemId ? { itemId: choice.itemId } : {}),
      ...(slotLevel !== undefined ? { slotLevel } : {}),
      ...(variant !== undefined ? { variant } : {}),
    };
  };

  const ctl: InputImpl = {
    get mode() {
      return mode;
    },
    get overlay() {
      return overlay;
    },
    get cursor(): CursorKind {
      return analysis.cursor;
    },
    get selection() {
      return selection;
    },
    get actor() {
      return currentActor();
    },
    get hover() {
      return hover;
    },
    get inspected() {
      return inspected;
    },
    snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onIntent(fn) {
      intents.add(fn);
      if (held.length > 0) {
        const waiting = [...held];
        const gen = heldGen;
        queueMicrotask(() => {
          if (heldGen === gen) held = [];
        });
        for (const i of waiting) fn(i);
      }
      return () => intents.delete(fn);
    },
    hoverInfo: () => analysis.hover,
    emit,

    setChalkMarks(marks) {
      chalkMarks = marks;
      // A room update must not rerun targeting, clear a touch preview or affect navigation.
      const { chalkMarks: _previous, ...rest } = overlay;
      overlay = marks.length && S().mode === 'combat' ? { ...rest, chalkMarks: marks } : rest;
      publish();
    },
    continueStrike() {
      const strike = continuation();
      if (!strike || !interrupted || (deps.presentation && !deps.presentation.isIdle())) return;
      if (strike.reason) {
        interrupted.reason = strike.reason;
        return recompute();
      }
      const { cmd } = interrupted;
      interrupted = undefined;
      run([cmd]);
      recompute();
    },
    toggleShotAngles() {
      if (comparison) {
        comparison = undefined;
        return recompute();
      }
      const s = S();
      const actor = currentActor();
      const info = analysis.hover;
      const choice = info?.action?.choice;
      const target = hover?.entity;
      if (!actor || !choice || !target || !info?.canCompareShots || s.pendingReaction) return;
      const cached = lastAngles;
      const angles =
        cached &&
        cached.state === s &&
        cached.seq === s.seq &&
        cached.actor === actor &&
        cached.angles.targetId === target &&
        cached.choice.action === choice.action &&
        cached.choice.itemId === choice.itemId &&
        cached.choice.variant === choice.variant &&
        cached.choice.slotLevel === choice.slotLevel
          ? cached.angles
          : compareShots(s, actor, choice, target, deps.ctx.content, deps.ctx.map);
      lastAngles = { state: s, seq: s.seq, actor, choice, angles };
      comparison = { seq: s.seq, mode, actor, choice, angles };
      recompute();
    },
    selectShotAngle(id) {
      const s = S();
      const option = comparison?.angles.options.find((o) => o.id === id);
      if (
        !comparison ||
        !option ||
        comparison.seq !== s.seq ||
        s.pendingReaction ||
        comparison.actor !== currentActor()
      )
        return;
      const { actor, choice, angles } = comparison;
      comparison = undefined;
      touch = undefined;
      hover = { point: option.end };
      ctl.beginMove(actor);
      // Never replay the original click: it may contain an auto-approach AND useAction.
      const moving = mode;
      if (S() !== s || moving.kind !== 'move') return;
      hover = undefined;
      if (!run([{ t: 'moveTo', actor, dest: option.end }])) {
        if (S() === s && mode === moving) ctl.beginAction(choice, actor);
        return;
      }
      const arrived = S();
      const restore = () => {
        if (
          mode !== moving ||
          S() !== arrived ||
          arrived.pendingReaction ||
          currentActor() !== actor ||
          arrived.mode !== 'combat'
        )
          return;
        const shooter = arrived.entities[actor];
        const target = arrived.entities[angles.targetId];
        if (shooter?.life.state !== 'alive' || target?.life.state !== 'alive') return ctl.cancel();
        hover = { entity: angles.targetId };
        ctl.beginAction(choice, actor);
      };
      // A presenter may stage several walking segments around an opportunity attack.
      // Without a presenter the committed position is already authoritative.
      if (deps.presentation && !deps.presentation.isIdle()) void deps.presentation.idle().then(restore);
      else restore();
    },

    tap(raw) {
      if (mode.kind === 'dialogue' || S().pendingReaction) return;
      const pick = mapPick(deps.ctx.map, raw);
      if (!pick) return ctl.clearHover?.();
      const prev = touch?.pick;
      const same = pick.entity
        ? prev?.entity === pick.entity
        : pick.prop
          ? prev?.prop === pick.prop
          : !prev?.entity &&
            !prev?.prop &&
            pick.point &&
            prev?.point &&
            Math.hypot(pick.point.x - prev.point.x, pick.point.y - prev.point.y, pick.point.z - prev.point.z) < 0.4;
      if (same) return ctl.confirmTap?.();
      hover = { ...pick };
      touch = { pick: hover, actor: currentActor(), mode, scene: S().mode };
      recompute();
    },
    confirmTap() {
      if (!touch || !analysis.hover?.valid) return;
      // Execute the reviewed point, not the slightly different second fingertip position.
      ctl.pointerDown(touch.pick, 'left');
      ctl.clearHover?.();
    },
    pointerMove(raw) {
      const pick = mapPick(deps.ctx.map, raw);
      if (!pick) return ctl.clearHover?.();
      const s = S();
      if (
        hover &&
        moves &&
        moves.state === s &&
        moves.seq === s.seq &&
        moves.actor === currentActor() &&
        moves.pending === deps.presentation?.queued() &&
        sameSample(hover, pick)
      )
        return;
      hover = pick.point ? { ...pick, point: { ...pick.point } } : { ...pick };
      recompute(true);
    },
    previewExact(pick) {
      hover = mapPick(deps.ctx.map, { ...pick });
      // A click can arrive before the renderer delivers its queued hover.
      moves = undefined;
      recompute(true);
    },

    clearHover() {
      if (!hover) return;
      hover = undefined;
      recompute();
    },

    pointerDown(pick, button: PointerButton, mods?: KeyMods) {
      hover = mapPick(deps.ctx.map, { ...pick });
      recompute();
      if (mode.kind === 'dialogue') return;
      if (button === 'right') {
        if (comparison) return ctl.cancel();
        if (mode.kind === 'targeting' && (mode.picked.length || mode.points?.length)) return ctl.removeTarget?.();
        else if (mode.kind !== 'select') mode = SELECT;
        else if (pick.entity && S().entities[pick.entity]) {
          inspected = pick.entity;
          emit({ t: 'toggleCharacterSheet', actor: pick.entity, open: true });
        }
        recompute();
        return;
      }
      if (button !== 'left') return;
      if (mode.kind !== 'targeting' && pick.entity && canSwitchTurnTo(S(), pick.entity)) {
        switchTurnTo(pick.entity);
        return;
      }
      let a = analysis;
      if (a.select) return ctl.select([a.select], { additive: !!(mods?.shift || mods?.ctrl || mods?.meta) });
      if (a.inspect) return ctl.inspect?.(a.inspect);
      const actor = currentActor();
      if (a.loot && actor) return emit({ t: 'toggleInventory', actor, container: a.loot });
      if (a.addPoint && mode.kind === 'targeting' && mode.points) {
        mode = { ...mode, points: [...mode.points, a.addPoint] };
        hover = undefined;
        recompute();
        return;
      }
      if (a.addTarget && mode.kind === 'targeting') {
        mode = { ...mode, healing: undefined, picked: [...mode.picked, a.addTarget], castFrom: a.castFrom };
        // A locked recipient must not become a duplicate tentative target and hide the confirm button.
        if (a.hover?.healing) hover = undefined;
        recompute();
        return;
      }
      if (a.click.length === 0) {
        if (mode.kind === 'select' && pick.entity && S().entities[pick.entity]) {
          ctl.inspect?.(pick.entity);
          return;
        }
        if (a.hover && !a.hover.valid) {
          const cmd: Command['t'] =
            mode.kind === 'targeting' ? 'useAction' : pick.prop ? 'interact' : pick.entity ? 'useAction' : 'moveTo';
          reject(cmd, a.hover.reasons);
        }
        return;
      }
      // Re-clicking a new destination while walking in exploration: halt at current live positions first so
      // the new A* path begins smoothly from where the party actually stands instead of teleporting.
      if (S().mode === 'exploration' && deps.live?.isMoving() && a.click.some((c) => c.t === 'moveTo')) {
        if (stopExplorationWalk()) {
          recompute();
          a = analysis;
          if (a.click.length === 0) return;
        }
      }
      if (pick.entity && S().entities[pick.entity]?.faction === 'hostile') inspected = pick.entity;
      if (mode.kind === 'targeting') {
        commitTarget(a.click);
        return;
      }
      const wasMoving = mode.kind === 'move';
      if (run(a.click) && wasMoving) mode = SELECT;
      recompute();
    },

    key(code, mods) {
      const actor = currentActor();
      const digit = DIGITS.indexOf(code);
      if (digit >= 0) {
        if (!actor) return;
        const bar = deps.hotbar(actor);
        const id = bar.quick[digit];
        const slot = bar.tabs.flatMap((t) => t.slots).find((x) => x.id === id);
        if (slot) ctl.beginAction(slot.choice, actor);
        return;
      }
      switch (code) {
        case 'Space':
          if (mode.kind === 'targeting') {
            if (canConfirmTargeting()) ctl.confirmTargeting?.();
            return;
          }
          return ctl.endTurn();
        case 'Enter':
        case 'NumpadEnter':
          if (mode.kind === 'targeting' && canConfirmTargeting()) {
            ctl.confirmTargeting?.();
          }
          return;
        case 'BracketLeft':
        case 'BracketRight': {
          if (mode.kind !== 'targeting') return;
          const c = S().entities[mode.actor];
          const def = deps.ctx.content.actions[mode.choice.action];
          const levels = c && def ? upcastLevels(c, def, mode.choice.variant) : undefined;
          if (!levels || levels.length < 2) return;
          const cur = mode.choice.slotLevel ?? levels[0];
          const idx = levels.indexOf(cur as number);
          const next = levels[Math.max(0, Math.min(levels.length - 1, idx + (code === 'BracketRight' ? 1 : -1)))];
          if (next !== undefined && next !== cur) {
            ctl.beginAction({ ...mode.choice, slotLevel: next }, mode.actor);
          }
          return;
        }
        case 'Backspace':
          if (mode.kind === 'targeting') ctl.removeTarget?.();
          return;
        case 'Escape':
          if (comparison || interrupted) return ctl.cancel();
          if (mode.kind === 'targeting' || mode.kind === 'move') return ctl.cancel();
          if (stopExplorationWalk()) return recompute();
          return emit({ t: 'closeTop' });
        case 'Tab':
          showInteractables = !showInteractables;
          return recompute();
        case 'KeyC':
          return actor ? emit({ t: 'toggleCharacterSheet', actor }) : undefined;
        case 'KeyV': {
          const target = hover?.entity ?? inspected;
          if (!target || !S().entities[target]) return;
          inspected = target;
          emit({ t: 'toggleCharacterSheet', actor: target });
          return recompute();
        }
        case 'KeyI':
          return actor ? emit({ t: 'toggleInventory', actor }) : undefined;
        case 'KeyG':
          return ctl.toggleGroup(actor);
        case 'F9':
          return emit({ t: 'nextSkin' });
        default:
          void mods;
      }
    },

    select(ids, opts) {
      const s = S();
      if (ids.length === 1 && ids[0] && canSwitchTurnTo(s, ids[0])) {
        switchTurnTo(ids[0]);
        return;
      }
      const valid = ids.filter((id) => (s.mode === 'combat' ? id === currentActor() : s.party.members.includes(id)));
      if (valid.length === 0) return;
      selection = opts?.additive ? [...selection, ...valid.filter((id) => !selection.includes(id))] : valid;
      if (mode.kind === 'move' || (mode.kind === 'targeting' && !selection.includes(mode.actor))) mode = SELECT;
      hover = undefined;
      recompute();
    },

    selectEntity(id) {
      const s = S();
      if (canSwitchTurnTo(s, id)) {
        switchTurnTo(id);
        return;
      }
      ctl.select([id]);
    },

    inspect(id) {
      inspected = id && S().entities[id] ? id : undefined;
      hover = undefined;
      recompute();
    },

    focus(id) {
      if (!S().entities[id]) return;
      inspected = id;
      // A portrait preview is still the exact tap to confirm, not stale world hover.
      if (mode.kind !== 'targeting' || hover?.entity !== id) hover = undefined;
      emit({ t: 'focus', entity: id });
      recompute();
    },

    beginAction(request, actorId) {
      if (touch) ctl.clearHover?.();
      const s = S();
      const actor = actorId ?? currentActor();
      const def = deps.ctx.content.actions[request.action];
      if (!actor || !def || mode.kind === 'dialogue' || (s.mode === 'combat' && actor !== currentActor())) return;
      const c = s.entities[actor];
      if (!c) return;
      interrupted = undefined;
      const choice = withSlot(request, c);
      // Повторный клик по уже активной self-кнопке или многоцелевому заклинанию подтверждает применение.
      if (
        mode.kind === 'targeting' &&
        mode.actor === actor &&
        mode.choice.action === choice.action &&
        mode.choice.variant === choice.variant &&
        mode.choice.itemId === choice.itemId &&
        mode.choice.slotLevel === choice.slotLevel &&
        canConfirmTargeting()
      ) {
        ctl.confirmTargeting?.();
        return;
      }
      const reasons = deps.ctx.adapter.actionReasons(s, actor, def.id, deps.ctx.content, choice, deps.ctx.map);
      if (reasons.length > 0) return reject('useAction', reasons);
      const effective = effectiveAction(def, choice, c);
      const t = effective.targeting;
      if (INSTANT_SELF_ACTIONS.has(def.id) && isSelfConfirmAction(effective)) {
        run([{ t: 'useAction', actor, ...choice, targets: {} }]);
        mode = SELECT;
        return recompute();
      }
      const maxPoints = t.type === 'area' ? t.maxPoints : undefined;
      const needed = maxPoints ?? targetCount(s, effective, actor, deps.ctx.content);
      // При смене круга не теряем выбранные цели; последний клик всегда подтверждает заклинание.
      const picked =
        mode.kind === 'targeting' &&
        mode.actor === actor &&
        mode.choice.action === choice.action &&
        mode.choice.variant === choice.variant &&
        mode.choice.itemId === choice.itemId &&
        mode.choice.slotLevel !== choice.slotLevel
          ? mode.picked.slice(0, needed - 1)
          : [];
      mode = {
        kind: 'targeting',
        actor,
        choice,
        targeting: t.type,
        ...(t.type === 'area' && maxPoints ? { points: [], minPoints: t.minPoints ?? 1 } : {}),
        picked,
        ...(picked.length && mode.kind === 'targeting' && mode.castFrom ? { castFrom: mode.castFrom } : {}),
        needed,
        ...(t.type === 'creature' && t.distinct === false && needed > 1 ? { fillLast: true } : {}),
      };
      recompute();
    },

    confirmTargeting() {
      if (mode.kind !== 'targeting') return false;
      const s = S();
      const c = s.entities[mode.actor];
      const raw = deps.ctx.content.actions[mode.choice.action];
      if (!c || !raw) return false;
      const def = effectiveAction(raw, mode.choice, c);
      const targets = isSelfConfirmAction(def)
        ? {}
        : mode.picked.length > 0 || mode.points?.length
          ? selectedTargets(mode)
          : undefined;
      if (!targets || !canConfirmTargeting()) return false;
      const cmds: Command[] = [];
      if (mode.castFrom) cmds.push({ t: 'moveTo', actor: mode.actor, dest: mode.castFrom });
      cmds.push({ t: 'useAction', actor: mode.actor, ...mode.choice, targets });
      return commitTarget(cmds);
    },

    setHealingAllocation(allocation) {
      if (mode.kind !== 'targeting' || !mode.picked.length || !splitFor({ ...mode, healing: allocation })) return false;
      mode = { ...mode, healing: allocation && { ...allocation } };
      recompute();
      return true;
    },
    removeTarget(index) {
      if (mode.kind === 'targeting' && mode.points) {
        mode = {
          ...mode,
          points: index === undefined ? mode.points.slice(0, -1) : mode.points.filter((_, i) => i !== index),
        };
        hover = undefined;
        recompute();
        return;
      }
      if (mode.kind !== 'targeting' || mode.picked.length === 0) return;
      const picked = index === undefined ? mode.picked.slice(0, -1) : mode.picked.filter((_, i) => i !== index);
      const s = S();
      const c = s.entities[mode.actor];
      const raw = deps.ctx.content.actions[mode.choice.action];
      const noWalk =
        !picked.length ||
        (c &&
          raw &&
          deps.ctx.adapter.planTargets(
            s,
            c.id,
            effectiveAction(raw, mode.choice, c),
            { entities: picked },
            deps.ctx,
            mode.choice,
          ).reasons.length === 0);
      mode = { ...mode, picked, healing: undefined, castFrom: noWalk ? undefined : mode.castFrom };
      recompute();
    },

    beginMove(actorId) {
      const actor = actorId ?? currentActor();
      if (!actor || mode.kind === 'dialogue' || (S().mode === 'combat' && actor !== currentActor())) return;
      interrupted = undefined;
      mode = { kind: 'move', actor };
      recompute();
    },

    cancel() {
      if (mode.kind === 'dialogue') return;
      if (interrupted) {
        interrupted = undefined;
        return recompute();
      }
      if (comparison) {
        comparison = undefined;
        return recompute();
      }
      if (mode.kind !== 'select') {
        mode = SELECT;
        recompute();
        return;
      }
      if (stopExplorationWalk()) recompute();
    },

    endTurn() {
      if (touch) ctl.clearHover?.();
      const s = S();
      const actor = currentActor();
      if (!actor) return;
      if (s.mode !== 'combat') return reject('endTurn', [{ code: 'notInCombat' }]);
      if (s.combat?.turn.actorId !== actor) return reject('endTurn', [{ code: 'notYourTurn' }]);
      mode = SELECT;
      run([{ t: 'endTurn', actor }]);
      recompute();
    },

    toggleGroup(actorId) {
      const s = S();
      const actor = actorId ?? currentActor();
      if (!actor || !s.party.members.includes(actor)) return;
      const groups = s.party.groups.map((g) => [...g]);
      const mine = groups.find((g) => g.includes(actor));
      let next: EntityId[][];
      if (mine && mine.length > 1)
        next = [...groups.map((g) => g.filter((x) => x !== actor)).filter((g) => g.length > 0), [actor]];
      else {
        const rest = groups.filter((g) => !g.includes(actor));
        const target = rest.find((g) => g.includes(s.party.leader)) ?? rest[0];
        if (!target) return;
        target.push(actor);
        next = rest;
      }
      run([{ t: 'setGroups', groups: next }]);
    },

    setVisionOverlay(visible) {
      if (visionOverlay === visible) return;
      visionOverlay = visible;
      recompute();
    },

    sync() {
      const s = S();
      if (interrupted && !s.pendingReaction) interrupted.reason = continuation()?.reason;
      if (s.mode === 'dialogue') {
        mode = { kind: 'dialogue' };
        hover = undefined;
      } else if (mode.kind === 'dialogue') mode = SELECT;
      if (s.mode === 'ended') hover = undefined;
      if (s.mode === 'combat') {
        const actor = currentActor();
        if ((mode.kind === 'targeting' || mode.kind === 'move') && mode.actor !== actor) mode = SELECT;
        selection = actor ? [actor] : [];
      } else {
        selection = selection.filter((id) => s.party.members.includes(id) && s.entities[id]);
        if (!selection.length && s.entities[s.party.leader]) selection = [s.party.leader];
      }
      recompute();
    },

    reset(init) {
      const s = S();
      interrupted = undefined;
      chalkMarks = undefined;
      lastAngles = undefined;
      options = undefined;
      held = [];
      heldGen += 1;
      comparison = undefined;
      const active = s.mode === 'combat' ? currentActor() : s.party.leader;
      const restored = s.mode === 'combat' && deps.localPlayerId !== undefined ? undefined : init;
      selection = [...(restored?.selection ?? (active ? [active] : []))];
      hover = init?.hover ? structuredClone(init.hover) : undefined;
      inspected = undefined;
      showInteractables = false;
      visionOverlay = false;
      mode = SELECT;
      if (s.mode === 'dialogue') mode = { kind: 'dialogue' };
      else if (restored?.action) {
        const actor = restored.actor ?? currentActor();
        const def = deps.ctx.content.actions[restored.action.action];
        const c = actor && s.entities[actor];
        if (c && def) {
          const choice = withSlot(restored.action, c);
          const effective = effectiveAction(def, choice, c);
          mode = {
            kind: 'targeting',
            actor: c.id,
            choice,
            targeting: effective.targeting.type,
            picked: [],
            needed: targetCount(s, effective, c.id, deps.ctx.content),
          };
        }
      }
      recompute();
    },
  };
  return ctl;
}
