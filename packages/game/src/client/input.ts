/**
 * Контроллер ввода (контракты §5.2): режимы выбор/движение/таргетинг/диалог, оверлей, курсор,
 * горячие клавиши. Скин передаёт сырые события (`pick = renderer.pick(x, y)`), UI — клики по хотбару и портретам.
 */
import type { Command, CommandResult, Creature, EntityId, GameEvent, GameState, Reason } from '@luprodo/rules';
import { effectiveAction, targetCount } from '@luprodo/rules';
import { controllable } from '../control';
import type { Adapter, Context } from '../rulesAdapter';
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
  UiIntent,
} from '../types';
import { type Analysis, analyze } from './intent';

export interface InputDeps {
  localPlayerId?: string;
  getState(): GameState;
  ctx: Context & { adapter: Adapter };
  send(cmd: Command): CommandResult;
  hotbar(actor: EntityId): HotbarVM;
  live?: LivePositions;
  presentation?: PresentationQueue;
}

export interface InputImpl extends InputController {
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
const SELECT: InputMode = { kind: 'select' };

export function createInputController(deps: InputDeps): InputImpl {
  const S = () => deps.getState();
  let mode: InputMode = SELECT;
  let selection: EntityId[] = [];
  let hover: PickResult | undefined;
  let inspected: EntityId | undefined;
  let showInteractables = false;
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
      if (e.t === 'damage' && e.target === c.id) hp += e.amount;
      else if (e.t === 'healed' && e.target === c.id) hp -= e.amount;
    }
    return Math.max(0, Math.min(c.hp.max, hp));
  };

  const currentActor = (): EntityId | undefined => {
    const s = S();
    const turn = s.combat?.turn.actorId;
    if (s.mode === 'combat') return turn && controllable(s.entities[turn], deps.localPlayerId) ? turn : undefined;
    return selection[0] ?? s.party.leader;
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

  const snapshot = (): InputSnapshot => {
    const actor = currentActor();
    return {
      mode,
      overlay,
      cursor: analysis.cursor,
      selection: [...selection],
      ...(actor ? { actor } : {}),
      ...(hover ? { hover: { ...hover } } : {}),
      ...(inspected ? { inspected } : {}),
      showInteractables,
    };
  };

  const recompute = () => {
    const s = S();
    if (inspected && !s.entities[inspected]) inspected = undefined;
    analysis = analyze({
      s,
      ctx: deps.ctx,
      mode,
      ...(currentActor() ? { actor: currentActor() as EntityId } : {}),
      ...(hover ? { pick: hover } : {}),
      shownHp,
    });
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
    overlay = {
      selection: [...selection],
      ...(hover && (hover.entity || hover.prop)
        ? {
            hovered: { ...(hover.entity ? { entity: hover.entity } : {}), ...(hover.prop ? { prop: hover.prop } : {}) },
          }
        : {}),
      ...(analysis.path ? { path: analysis.path } : {}),
      ...(analysis.aoe ? { aoe: analysis.aoe } : {}),
      rangeRings: analysis.rangeRings,
      highlights,
      markers: analysis.markers,
    };
    const snap = snapshot();
    for (const fn of [...listeners]) fn(snap);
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
    for (const cmd of cmds) {
      const r = deps.send(cmd);
      if (!r.ok) {
        reject(cmd.t, r.reasons);
        return false;
      }
    }
    return true;
  };

  const neededTargets = (choice: ActionChoice): number => {
    const def = deps.ctx.content.actions[choice.action];
    const c = S().entities[currentActor() ?? ''];
    return def && c ? targetCount(S(), effectiveAction(def, choice, c), c.id, deps.ctx.content) : 1;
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

    pointerMove(pick) {
      const next = pick.entity || pick.prop || pick.point ? { ...pick } : undefined;
      if (!next && !hover) return;
      hover = next;
      recompute();
    },

    clearHover() {
      if (!hover) return;
      hover = undefined;
      recompute();
    },

    pointerDown(pick, button: PointerButton, mods?: KeyMods) {
      hover = { ...pick };
      recompute();
      if (mode.kind === 'dialogue') return;
      if (button === 'right') {
        if (mode.kind === 'targeting' && mode.picked.length > 0) mode = { ...mode, picked: mode.picked.slice(0, -1) };
        else if (mode.kind !== 'select') mode = SELECT;
        else if (pick.entity && S().entities[pick.entity]) {
          inspected = pick.entity;
        }
        recompute();
        return;
      }
      if (button !== 'left') return;
      let a = analysis;
      if (a.select) return ctl.select([a.select], { additive: !!(mods?.shift || mods?.ctrl || mods?.meta) });
      if (a.inspect) return ctl.inspect?.(a.inspect);
      const actor = currentActor();
      if (a.loot && actor) return emit({ t: 'toggleInventory', actor, container: a.loot });
      if (a.addTarget && mode.kind === 'targeting') {
        mode = { ...mode, picked: [...mode.picked, a.addTarget] };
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
      const wasTargeting = mode.kind !== 'select';
      if (run(a.click) && wasTargeting) mode = SELECT;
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
          return ctl.endTurn();
        case 'Escape':
          if (mode.kind === 'targeting' || mode.kind === 'move') return ctl.cancel();
          if (stopExplorationWalk()) return recompute();
          return emit({ t: 'closeTop' });
        case 'Tab':
          showInteractables = !showInteractables;
          return recompute();
        case 'KeyC':
          return actor ? emit({ t: 'toggleCharacterSheet', actor }) : undefined;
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
      const valid = ids.filter((id) => (s.mode === 'combat' ? id === currentActor() : s.party.members.includes(id)));
      if (valid.length === 0) return;
      selection = opts?.additive ? [...selection, ...valid.filter((id) => !selection.includes(id))] : valid;
      if (mode.kind === 'move' || (mode.kind === 'targeting' && !selection.includes(mode.actor))) mode = SELECT;
      hover = undefined;
      recompute();
    },

    inspect(id) {
      inspected = id && S().entities[id] ? id : undefined;
      hover = undefined;
      recompute();
    },

    focus(id) {
      if (!S().entities[id]) return;
      inspected = id;
      hover = undefined;
      emit({ t: 'focus', entity: id });
      recompute();
    },

    beginAction(choice, actorId) {
      const s = S();
      const actor = actorId ?? currentActor();
      const def = deps.ctx.content.actions[choice.action];
      if (!actor || !def || mode.kind === 'dialogue' || (s.mode === 'combat' && actor !== currentActor())) return;
      const reasons = deps.ctx.adapter.actionReasons(s, actor, def.id, deps.ctx.content, choice);
      if (reasons.length > 0) return reject('useAction', reasons);
      const c = s.entities[actor];
      if (!c) return;
      const t = effectiveAction(def, choice, c).targeting;
      if (t.type === 'self' || (t.type === 'area' && t.origin === 'self' && t.shape === 'emanation')) {
        run([
          {
            t: 'useAction',
            actor,
            action: def.id,
            targets: {},
            ...(choice.variant ? { variant: choice.variant } : {}),
            ...(choice.slotLevel ? { slotLevel: choice.slotLevel } : {}),
            ...(choice.itemId ? { itemId: choice.itemId } : {}),
          },
        ]);
        mode = SELECT;
        return recompute();
      }
      mode = {
        kind: 'targeting',
        actor,
        choice: { ...choice },
        targeting: t.type,
        picked: [],
        needed: neededTargets(choice),
      };
      recompute();
    },

    beginMove(actorId) {
      const actor = actorId ?? currentActor();
      if (!actor || mode.kind === 'dialogue' || (S().mode === 'combat' && actor !== currentActor())) return;
      mode = { kind: 'move', actor };
      recompute();
    },

    cancel() {
      if (mode.kind === 'dialogue') return;
      if (mode.kind !== 'select') {
        mode = SELECT;
        recompute();
        return;
      }
      if (stopExplorationWalk()) recompute();
    },

    endTurn() {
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

    sync() {
      const s = S();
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
      held = [];
      heldGen += 1;
      const active = s.mode === 'combat' ? currentActor() : s.party.leader;
      const restored = s.mode === 'combat' && deps.localPlayerId !== undefined ? undefined : init;
      selection = [...(restored?.selection ?? (active ? [active] : []))];
      hover = init?.hover ? structuredClone(init.hover) : undefined;
      inspected = undefined;
      showInteractables = false;
      mode = SELECT;
      if (s.mode === 'dialogue') mode = { kind: 'dialogue' };
      else if (restored?.action) {
        const actor = restored.actor ?? currentActor();
        const def = deps.ctx.content.actions[restored.action.action];
        if (actor && def)
          mode = {
            kind: 'targeting',
            actor,
            choice: { ...restored.action },
            targeting: def.targeting.type,
            picked: [],
            needed: neededTargets(restored.action),
          };
      }
      recompute();
    },
  };
  return ctl;
}
