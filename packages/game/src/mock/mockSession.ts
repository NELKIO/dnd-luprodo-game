/**
 * MockSession (B0): `GameSession` поверх записанных контрольных точек и временного движка `./engine`.
 * Скины и UI работают с ней до готовности ядра (A5) и `createSession` (A7).
 *
 * - Состояние — снапшот фикстуры; `send` считает ответ движком. Команды из `fixture.script` (по порядку)
 *   воспроизводятся точно: d20 берутся из записи, остальные кости — из RNG состояния.
 * - `vm.*` — по состоянию, истории, очереди подачи и вводу; `input` и `live` — рабочие.
 */
import type { CompiledMap, GameEvent, GameState, MapDef } from '@luprodo/rules';
import { compileMap } from '@luprodo/rules';
import type { CheckpointId, GameSession, PresentationSink, RecordedFixture } from '../types';
import { createMockContent } from './content';
import { applyMockCommand } from './engine';
import { loadFixture } from './fixtures';
import { createInputController, type InputImpl } from './input';
import { createLivePositions } from './live';
import { createPresentationQueue } from './presentation';
import { createViewModels } from './vm';

export interface MockSessionOptions {
  /** Часы сессии, мс (живые позиции); тесты передают фейковые. */
  clock?: () => number;
  /** Приёмник подачи (рендер), если нужен сразу. */
  presenter?: PresentationSink;
}

const compiled = new WeakMap<MapDef, CompiledMap>();
function compiledMap(def: MapDef): CompiledMap {
  let map = compiled.get(def);
  if (!map) {
    map = compileMap(def);
    compiled.set(def, map);
  }
  return map;
}

/** Совпадение команд (для воспроизведения записи). */
const sameCmd = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createMockSession(cp: CheckpointId, opts: MockSessionOptions = {}): GameSession {
  return createMockSessionFrom(loadFixture(cp), opts);
}

export function createMockSessionFrom(fx: RecordedFixture, opts: MockSessionOptions = {}): GameSession {
  const content = createMockContent();
  const def = content.maps[fx.state.mapId];
  if (!def) throw new Error(`game.unknownMap: ${fx.state.mapId}`);
  const map = compiledMap(def);
  const clock = opts.clock ?? (() => Date.now());

  let fixture = fx;
  let checkpoint: CheckpointId | undefined = fx.cp;
  let state: GameState = structuredClone(fx.state);
  let history: GameEvent[] = structuredClone(fx.log);
  /** Следующий шаг записи; `Infinity` — игрок сошёл с записанного пути. */
  let cursor = 0;
  const stateFns = new Set<(s: GameState) => void>();
  const eventFns = new Set<(ev: GameEvent[]) => void>();

  const presentation = createPresentationQueue(state.seq);
  const live = createLivePositions({
    getState: () => state,
    map,
    clock,
    onZone: (zoneId, actor) => {
      session.send({ t: 'triggerZone', zoneId, actor });
    },
  });
  presentation.subscribe((p) => {
    if (p.phase === 'start') live.begin(p.events);
  });

  let input: InputImpl | undefined;
  const vm = createViewModels({
    state: () => state,
    content,
    map,
    history: () => history,
    presentation,
    input: () => input?.snapshot(),
    hover: () => input?.hoverInfo() ?? null,
  });

  const session: GameSession = {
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
      const step = fixture.script[cursor];
      const recorded = step && sameCmd(step.cmd, cmd) ? step : undefined;
      const forceD20 = recorded?.events.flatMap((e) => (e.t === 'roll' ? e.roll.d20 : []));
      const r = applyMockCommand(state, cmd, { content, map, ...(forceD20 ? { forceD20 } : {}) });
      if (!r.ok) return r;
      cursor = recorded ? cursor + 1 : Number.POSITIVE_INFINITY;
      state = r.state;
      history.push(...r.events);
      live.add(r.events);
      if (cmd.t === 'stop') live.sync();
      input?.sync(r.events);
      presentation.enqueue(r.events);
      for (const fn of [...stateFns]) fn(state);
      for (const fn of [...eventFns]) fn(r.events);
      return r;
    },
    content,
    map,
    vm,
    input: undefined as unknown as InputImpl,
    presentation,
    live,
    debug: {
      get seed() {
        return fixture.seed;
      },
      get checkpoint() {
        return checkpoint;
      },
      mock: true,
      state: () => state,
      jump(cp) {
        reset(loadFixture(cp), cp);
      },
      load(next) {
        reset(
          {
            cp: fixture.cp,
            note: 'debug.load',
            seed: next.rng.seed,
            state: structuredClone(next),
            log: [],
            script: [],
          },
          undefined,
        );
      },
      events: () => history,
      ui: () => fixture.ui,
    },
  };

  input = createInputController({
    getState: () => state,
    ctx: { content, map },
    send: (cmd) => session.send(cmd),
    hotbar: (id) => vm.hotbar(id),
  });
  session.input = input;

  function reset(next: RecordedFixture, cp: CheckpointId | undefined) {
    fixture = next;
    checkpoint = cp;
    state = structuredClone(next.state);
    history = structuredClone(next.log);
    cursor = 0;
    presentation.reset(state.seq);
    live.reset();
    input?.reset(next.input);
    for (const fn of [...stateFns]) fn(state);
    openWindows();
  }

  /** Окна контрольной точки — намерениями (UI подписан на `input.onIntent`). */
  function openWindows() {
    const ui = fixture.ui;
    if (ui?.inventory)
      input?.emit({
        t: 'toggleInventory',
        actor: ui.inventory.owner,
        ...(ui.inventory.container ? { container: ui.inventory.container } : {}),
      });
    if (ui?.sheet) input?.emit({ t: 'toggleCharacterSheet', actor: ui.sheet });
  }

  if (opts.presenter) presentation.attach(opts.presenter);
  input.reset(fx.input);
  return session;
}
