/**
 * Живая игровая сессия (`createSession`, A7): связывает `@luprodo/content`, `@luprodo/rules`,
 * локальный транспорт, `rulesAdapter`, контроллер ввода, ViewModels, живые позиции, очередь подачи
 * и асинхронный драйвер тактического ИИ.
 */
import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import type { Command, CompiledMap, ContentBundle, GameEvent, GameState, HouseRules, MapDef } from '@luprodo/rules';
import { compileMap, isGameState, mapView, validEncounterState, withShadowSight } from '@luprodo/rules';
import { chooseAiCommand, chooseAiReaction } from './ai/brain';
import { withWallRelease } from './ai/walls';
import { createInputController } from './client/input';
import { createLivePositions } from './client/live';
import { withGameClientLoc } from './client/loc';
import { createPresentationQueue } from './client/presentation';
import { createTurnFork, type ForkLine } from './client/turnFork';
import { createViewModels } from './client/vm';
import { ownsCommand } from './control';
import { rulesAdapter } from './rulesAdapter';
import { type BuiltCheckpoint, buildCheckpoint } from './scenario/checkpoints';
import { createLocalTransport } from './transport/local';
import type { AiHaltedVM, CheckpointId, CheckpointUi, GameSession, PresentationSink, Transport } from './types';

export interface CreateSessionOptions {
  seed?: string;
  scenarioId?: string;
  checkpoint?: CheckpointId;
  houseRules?: Partial<HouseRules>;
  saveState?: GameState;
  locale?: 'ru' | 'en';
  packs?: readonly string[];
  autoAi?: boolean;
  clock?: () => number;
  presenter?: PresentationSink;
  transport?: Transport;
  localPlayerId?: string;
  content?: ContentBundle;
  initialEvents?: GameEvent[];
}

export type LiveGameSession = GameSession & {
  dispose(): void;
  script(cp: CheckpointId): readonly { cmd: Command }[] | null;
};

const bundleCache = new Map<string, ContentBundle>();
function cachedBundle(packs: readonly string[]): ContentBundle {
  const key = packs.join(',');
  let b = bundleCache.get(key);
  if (!b) {
    b = loadBundle(packs);
    bundleCache.set(key, b);
  }
  return b;
}

const compiledMaps = new WeakMap<MapDef, CompiledMap>();
function cachedMap(def: MapDef): CompiledMap {
  let m = compiledMaps.get(def);
  if (!m) {
    m = compileMap(def);
    compiledMaps.set(def, m);
  }
  return m;
}

const MAX_BIAS_DEPTH = 32;

function stripStateBias(value: unknown, seen = new WeakSet<object>(), depth = 0): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  if (depth > MAX_BIAS_DEPTH || seen.has(value)) return;
  seen.add(value);
  const rec = value as Record<string, unknown>;
  if (rec.rng && typeof rec.rng === 'object' && !Array.isArray(rec.rng)) {
    delete (rec.rng as Record<string, unknown>).bias;
  }
  const pending = rec.pendingReaction;
  if (pending && typeof pending === 'object' && !Array.isArray(pending)) {
    const resume = (pending as Record<string, unknown>).resume;
    if (resume && typeof resume === 'object' && !Array.isArray(resume)) {
      stripStateBias((resume as Record<string, unknown>).snapshot, seen, depth + 1);
    }
  }
}

function sanitizeLoadedState(raw: GameState, content: ContentBundle): GameState {
  if (!raw || typeof raw !== 'object') throw new Error('game.invalidState');
  const next = structuredClone(raw);
  stripStateBias(next);
  if (!isGameState(next) || !validEncounterState(next, content)) throw new Error('game.invalidState');
  if (next.mode === 'ended' && next.combat?.field) next.combat.field.warnings = [];
  return next;
}

const MAX_AI_COMMANDS_PER_TURN = 12;

export function createSession(opts: CreateSessionOptions = {}): LiveGameSession {
  return startSession(opts);
}

function startSession(opts: CreateSessionOptions, original?: ForkLine): LiveGameSession {
  const packs = opts.packs ?? STAGE0_PACKS;
  const localPlayerId = opts.localPlayerId ?? opts.transport?.playerId;
  if (opts.transport?.playerId !== undefined && opts.transport.playerId !== localPlayerId)
    throw new Error('game.playerMismatch');
  const content = withWallRelease(withShadowSight(withGameClientLoc(opts.content ?? cachedBundle(packs))));
  const scenarioId = opts.scenarioId ?? opts.saveState?.scenarioId ?? 'stage0-trial';
  const scenario = content.scenarios[scenarioId];
  const mapId = opts.saveState?.mapId ?? scenario?.mapId;
  const mapDef = mapId ? content.maps[mapId] : undefined;
  if (!mapDef) throw new Error(`game.unknownMap: ${mapId ?? 'none'}`);

  const baseMap = cachedMap(mapDef);
  const transport = createLocalTransport(content, baseMap);
  const clock = opts.clock ?? (() => Date.now());
  let autoAi = opts.autoAi !== false;
  const houseRules = opts.houseRules ? { ...opts.houseRules } : undefined;

  let seed = opts.saveState ? (opts.seed ?? opts.saveState.rng.seed) : (opts.seed ?? '42');
  let checkpoint: CheckpointId | undefined;
  let state: GameState;
  let history: GameEvent[];
  let currentUi: CheckpointUi | undefined;
  let initialInput: BuiltCheckpoint['input'];

  const build = (cp: CheckpointId): BuiltCheckpoint =>
    buildCheckpoint(cp, {
      seed,
      content,
      map: baseMap,
      scenarioId,
      ...(houseRules ? { houseRules } : {}),
    });

  if (opts.saveState) {
    state = sanitizeLoadedState(opts.saveState, content);
    history = structuredClone(opts.initialEvents ?? []);
    checkpoint = undefined;
    currentUi = undefined;
  } else {
    const cp = opts.checkpoint ?? 'start';
    const built = build(cp);
    state = structuredClone(built.state);
    history = structuredClone(built.log);
    checkpoint = cp;
    currentUi = built.ui ? structuredClone(built.ui) : undefined;
    initialInput = built.input ? structuredClone(built.input) : undefined;
  }

  function historyGap() {
    if (history.length === state.seq && history.every((e, i) => e.seq === i + 1)) return;
    return history.length === 0 && state.combat ? { loadedRound: state.combat.round } : {};
  }
  let partialStats = opts.saveState ? historyGap() : undefined;
  const deathFactions = new Map<number, GameState['entities'][string]['faction']>();
  let epoch = 0;
  let aiRunning = false;
  let haltedOnError: AiHaltedVM | undefined;
  let disposed = false;

  const stateFns = new Set<(s: GameState) => void>();
  const eventFns = new Set<(ev: GameEvent[]) => void>();
  const currentMap = (): CompiledMap => mapView(baseMap, state);

  const fork =
    !opts.transport &&
    scenarioId.startsWith('battle-sim:') &&
    !state.flags['bell.active'] &&
    Object.values(state.entities).every((c) => c.faction !== 'hostile' || c.controller === 'ai') &&
    new Set(state.party.members.map((id) => state.entities[id]?.controller).filter((id) => id !== 'ai')).size === 1
      ? createTurnFork(localPlayerId, original)
      : undefined;
  fork?.observe(state, history);
  const presentation = createPresentationQueue(
    state.seq,
    undefined,
    opts.transport
      ? undefined
      : {
          allowed: () => !disposed && !haltedOnError && needsAiStep(),
          snap: (sink, events) => {
            live.finish(events);
            sink.sync?.(state);
          },
          changed: () => {
            for (const fn of [...stateFns]) fn(state);
          },
        },
  );
  const live = createLivePositions({
    getState: () => state,
    get map() {
      return currentMap();
    },
    clock,
    onZone: (zoneId, actor) => {
      // Stop any party members currently mid-walk at their live positions so they halt at the trigger border.
      if (state.mode === 'exploration' && state.paths) {
        for (const id of Object.keys(state.paths)) {
          if (!live.isMoving(id)) continue;
          const pose = live.get(id);
          if (pose) session.send({ t: 'stop', actor: id, at: pose.pos });
        }
      }
      session.send({ t: 'triggerZone', zoneId, actor });
    },
  });
  presentation.subscribe((p) => {
    // A cast can precede a push, and an OA can split a single walk into two segments.
    if (p.phase === 'start' && (!presentation.stagesMovement || state.mode !== 'combat')) live.begin(p.events);
    else if (p.phase === 'impact' && presentation.stagesMovement) live.begin(p.events);
    else if (p.phase === 'skipped' || p.phase === 'timeout') live.finish(p.events, p.presentedSeq);
  });

  const inputCtx = {
    content,
    get map() {
      return currentMap();
    },
    adapter: rulesAdapter,
  };

  const input = createInputController({
    localPlayerId,
    getState: () => state,
    ctx: inputCtx,
    send: (cmd) => session.send(cmd),
    hotbar: (id) => vm.hotbar(id),
    ghostPath: () => fork?.path,
    live,
    presentation,
  });

  const vm = createViewModels({
    localPlayerId,
    state: () => state,
    content,
    get map() {
      return currentMap();
    },
    adapter: rulesAdapter,
    history: () => history,
    partialStats: () => partialStats,
    deathFaction: (seq) => deathFactions.get(seq),
    aiHalted: () => haltedOnError,
    presentation,
    input: () => input.snapshot(),
    hover: () => input.hoverInfo(),
  });

  function openWindows(): void {
    const ui = currentUi;
    if (ui?.inventory) {
      input.emit(
        {
          t: 'toggleInventory',
          actor: ui.inventory.owner,
          ...(ui.inventory.container ? { container: ui.inventory.container } : {}),
        },
        { held: true },
      );
    }
    if (ui?.sheet) input.emit({ t: 'toggleCharacterSheet', actor: ui.sheet }, { held: true });
  }

  function needsAiStep(): boolean {
    // Network matches run AI only on the authoritative host.
    if (opts.transport || state.mode !== 'combat') return false;
    if (state.pendingReaction) {
      return state.entities[state.pendingReaction.who]?.controller === 'ai';
    }
    const actorId = state.combat?.turn.actorId;
    return !!actorId && state.entities[actorId]?.controller === 'ai';
  }

  async function runAiLoop(myEpoch: number): Promise<void> {
    let lastTurnKey = '';
    let cmdsThisTurn = 0;

    while (!disposed && myEpoch === epoch && state.mode === 'combat') {
      if (state.pendingReaction) {
        const who = state.pendingReaction.who;
        if (state.entities[who]?.controller !== 'ai') break;
        await presentation.idle();
        if (disposed || myEpoch !== epoch || !state.pendingReaction || state.pendingReaction.who !== who) break;
        let cmd: Command | null = null;
        try {
          cmd = chooseAiReaction(state, content, currentMap());
        } catch {
          cmd = null;
        }
        const res = cmd ? submit(cmd) : undefined;
        if (!res?.ok) {
          const declined = submit({ t: 'reaction', promptId: state.pendingReaction.id, accept: false });
          if (!declined.ok) {
            if (myEpoch === epoch)
              haltedOnError = { actorId: who, reason: declined.reasons[0]?.code ?? 'reactionRejected' };
            break;
          }
        }
        continue;
      }

      const combat = state.combat;
      const actorId = combat?.turn.actorId;
      if (!combat || !actorId || state.entities[actorId]?.controller !== 'ai') break;

      const turnKey = `${combat.round}:${combat.index}:${actorId}`;
      if (turnKey !== lastTurnKey) {
        lastTurnKey = turnKey;
        cmdsThisTurn = 0;
      }

      await presentation.idle();
      if (
        disposed ||
        myEpoch !== epoch ||
        state.mode !== 'combat' ||
        state.pendingReaction ||
        state.combat?.turn.actorId !== actorId
      ) {
        continue;
      }

      let cmd: Command;
      if (cmdsThisTurn >= MAX_AI_COMMANDS_PER_TURN) {
        cmd = { t: 'endTurn', actor: actorId };
      } else {
        try {
          cmd = chooseAiCommand(state, actorId, content, currentMap());
        } catch {
          cmd = { t: 'endTurn', actor: actorId };
        }
      }
      cmdsThisTurn++;

      const res = submit(cmd);
      if (!res.ok) {
        const fallback = submit({ t: 'endTurn', actor: actorId });
        if (!fallback.ok) {
          if (myEpoch === epoch) haltedOnError = { actorId, reason: fallback.reasons[0]?.code ?? 'endTurnRejected' };
          break;
        }
      }
    }
  }

  function scheduleAi(): void {
    if (!autoAi || disposed || aiRunning || haltedOnError || !needsAiStep()) return;
    aiRunning = true;
    const myEpoch = epoch;
    void runAiLoop(myEpoch)
      .catch((err) => {
        const actorId = state.pendingReaction?.who ?? state.combat?.turn.actorId;
        if (myEpoch === epoch && actorId && needsAiStep()) haltedOnError = { actorId, reason: 'aiLoopFailed' };
        console.error('game.aiLoopFailed', err);
      })
      .finally(() => {
        if (disposed || myEpoch !== epoch) return;
        aiRunning = false;
        if (haltedOnError) {
          for (const fn of [...stateFns]) fn(state);
        } else scheduleAi();
      });
  }

  function applyReset(
    nextState: GameState,
    nextLog: GameEvent[],
    nextCp: CheckpointId | undefined,
    nextUi: CheckpointUi | undefined,
    nextInput: BuiltCheckpoint['input'],
  ): void {
    epoch++;
    aiRunning = false;
    haltedOnError = undefined;
    fork?.clear();
    checkpoint = nextCp;
    state = nextState;
    history = nextLog;
    partialStats = nextCp ? undefined : historyGap();
    deathFactions.clear();
    currentUi = nextUi;
    presentation.reset(state.seq);
    live.reset();
    input.reset(nextInput);
    for (const fn of [...stateFns]) fn(state);
    openWindows();
    scheduleAi();
  }

  function commit(events: GameEvent[], next: GameState, reset = false, stop = false) {
    if (disposed) return;
    if (reset) {
      applyReset(next, events, undefined, undefined, undefined);
      return;
    }
    haltedOnError = undefined;
    // Capture allegiance before death cleanup/despawn or a later faction change.
    for (const e of events) {
      if (e.t !== 'life' || e.state !== 'dead') continue;
      const faction = (state.entities[e.who] ?? next.entities[e.who])?.faction;
      if (faction) deathFactions.set(e.seq, faction);
    }
    state = next;
    history.push(...events);
    if (!needsAiStep()) presentation.stopFastForward();
    fork?.observe(state, history);
    live.add(events, presentation.stagesMovement && state.mode === 'combat');
    if (stop) live.sync();
    input.sync(events);
    presentation.enqueue(events);
    for (const fn of [...stateFns]) fn(state);
    for (const fn of [...eventFns]) fn(events);
    scheduleAi();
  }

  function submit(cmd: Command) {
    const before = state;
    const result = opts.transport?.submit(cmd) ?? transport.apply(state, cmd);
    // Synchronous relays can echo this command (and subsequent turns) before submit returns.
    if (result.ok && state === before) commit(result.events, result.state, false, cmd.t === 'stop');
    return result;
  }

  const session: LiveGameSession = {
    ...(fork
      ? {
          turnFork: {
            get available() {
              return !disposed && !!fork.completed && !state.pendingReaction && presentation.isIdle();
            },
            get comparison() {
              return presentation.isIdle() ? fork.comparison : undefined;
            },
            get ghostVisible() {
              return fork.ghostVisible;
            },
            toggleGhost() {
              fork.toggleGhost();
              input.sync();
            },
            dismiss() {
              fork.clear();
              input.sync();
            },
            branch() {
              const line = fork.completed;
              if (!session.turnFork?.available || !line) return;
              const { state: saved, eventsLength } = line.checkpoint;
              const child = startSession(
                {
                  content,
                  localPlayerId,
                  clock,
                  autoAi: false,
                  saveState: saved,
                  initialEvents: history.slice(0, eventsLength),
                },
                line,
              );
              // Preserve the battle's optional skin metadata without sharing input/transport/presenter.
              for (const key of ['config', 'appearances'] as const) {
                if (key in session) Object.assign(child, { [key]: Reflect.get(session, key) });
              }
              session.setAutoAi?.(false);
              fork.clear();
              return child;
            },
          },
        }
      : {}),
    getState: () => state,
    subscribe(fn) {
      stateFns.add(fn);
      return () => stateFns.delete(fn);
    },
    onEvents(fn) {
      eventFns.add(fn);
      return () => eventFns.delete(fn);
    },
    send(cmd) {
      if (disposed) return { ok: false, reasons: [{ code: 'busy' }] };
      if (localPlayerId !== undefined && !ownsCommand(state, cmd, localPlayerId))
        return { ok: false, reasons: [{ code: 'notYourTurn' }] };
      return submit(cmd);
    },
    content,
    get map() {
      return currentMap();
    },
    vm,
    input,
    presentation,
    live,
    get aiHalted() {
      return haltedOnError;
    },
    retryAiStep() {
      if (disposed || !autoAi || aiRunning || !haltedOnError || !needsAiStep() || !presentation.isIdle()) return;
      if (haltedOnError.actorId !== (state.pendingReaction?.who ?? state.combat?.turn.actorId)) return;
      // Invalidate any outstanding callbacks. scheduleAi acquires the single runner
      // synchronously and rechecks the epoch and actor after awaiting presentation.
      epoch++;
      haltedOnError = undefined;
      scheduleAi();
      for (const fn of [...stateFns]) fn(state);
    },
    setAutoAi(enabled) {
      autoAi = enabled;
      if (!enabled) {
        epoch++;
        aiRunning = false;
      } else {
        scheduleAi();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      fork?.clear();
      unsubscribe?.();
      opts.transport?.dispose?.();
      epoch++;
      aiRunning = false;
      presentation.attach(null);
      presentation.flush();
      live.reset();
      stateFns.clear();
      eventFns.clear();
    },
    script(cp) {
      return build(cp).script ?? null;
    },
    debug: {
      get seed() {
        return seed;
      },
      get checkpoint() {
        return checkpoint;
      },
      mock: false,
      state: () => state,
      jump(cp) {
        if (disposed) return;
        const built = build(cp);
        applyReset(
          structuredClone(built.state),
          structuredClone(built.log),
          cp,
          built.ui ? structuredClone(built.ui) : undefined,
          built.input ? structuredClone(built.input) : undefined,
        );
      },
      load(next) {
        if (disposed) return;
        const clean = sanitizeLoadedState(next, content);
        if (clean.mapId !== baseMap.def.id) throw new Error(`game.unknownMap: ${clean.mapId}`);
        seed = clean.rng.seed;
        applyReset(clean, [], undefined, undefined, undefined);
      },
      events: () => history,
      ui: () => currentUi,
    },
  };

  if (opts.presenter) presentation.attach(opts.presenter);
  input.reset(initialInput);
  const unsubscribe = opts.transport?.onRemoteEvents?.(commit);
  openWindows();
  scheduleAi();
  return session;
}
