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
import { createInputController } from '../client/input';
import { createLivePositions } from '../client/live';
import { createPresentationQueue } from '../client/presentation';
import { createViewModels } from '../client/vm';
import type { Adapter } from '../rulesAdapter';
import type { CheckpointId, GameSession, PresentationSink, RecordedFixture } from '../types';
import { createMockContent, fullCasterSlots } from './content';
import * as engine from './engine';
import { applyMockCommand } from './engine';
import { loadFixture } from './fixtures';

const adapter: Adapter = {
  ...engine,
  actionIds: (_, c) => c.actions,
  slotMax: (c, content) =>
    fullCasterSlots(c.classes.find((cl) => content.classes[cl.classId]?.spellcasting)?.level ?? 0),
  actionReasons: (s, id, a, b, o) => engine.actionReasons(s, id, a, b, o?.slotLevel),
  planPath: (s, id, dest, ctx) => engine.planPath(s, id, dest, ctx.map),
};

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

/**
 * Совпадение команд для воспроизведения записи: глубокое сравнение без учёта порядка ключей; ключ со значением
 * `undefined` равен отсутствующему (запись — JSON).
 */
function sameCmd(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameCmd(x, b[i]));
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keys = (r: Record<string, unknown>) => Object.keys(r).filter((k) => r[k] !== undefined);
  const ka = keys(ra);
  return ka.length === keys(rb).length && ka.every((k) => rb[k] !== undefined && sameCmd(ra[k], rb[k]));
}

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
    if (p.phase === 'start' && (!presentation.stagesMovement || state.mode !== 'combat')) live.begin(p.events);
    else if (p.phase === 'impact' && presentation.stagesMovement) live.begin(p.events);
    else if (p.phase === 'skipped' || p.phase === 'timeout') live.finish(p.events, p.presentedSeq);
  });

  // Ввод и VM ссылаются друг на друга и на сессию только из замыканий, вызываемых после сборки.
  const input = createInputController({
    getState: () => state,
    ctx: { content, map, adapter },
    send: (cmd) => session.send(cmd),
    hotbar: (id) => vm.hotbar(id),
    live,
    presentation,
  });
  const vm = createViewModels({
    state: () => state,
    content,
    map,
    adapter,
    history: () => history,
    presentation,
    input: () => input.snapshot(),
    hover: () => input.hoverInfo(),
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
      live.add(r.events, presentation.stagesMovement && state.mode === 'combat');
      if (cmd.t === 'stop') live.sync();
      input.sync(r.events);
      presentation.enqueue(r.events);
      for (const fn of [...stateFns]) fn(state);
      for (const fn of [...eventFns]) fn(r.events);
      return r;
    },
    content,
    map,
    vm,
    input,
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

  function reset(next: RecordedFixture, cp: CheckpointId | undefined) {
    fixture = next;
    checkpoint = cp;
    state = structuredClone(next.state);
    history = structuredClone(next.log);
    cursor = 0;
    presentation.reset(state.seq);
    live.reset();
    input.reset(next.input);
    for (const fn of [...stateFns]) fn(state);
    openWindows();
  }

  /**
   * Окна контрольной точки — намерениями (UI подписан на `input.onIntent`). При создании сессии UI ещё
   * не подписан: намерения ждут первого подписчика (`held`), поэтому создание и `debug.jump` ведут себя одинаково.
   */
  function openWindows() {
    const ui = fixture.ui;
    if (ui?.inventory)
      input.emit(
        {
          t: 'toggleInventory',
          actor: ui.inventory.owner,
          ...(ui.inventory.container ? { container: ui.inventory.container } : {}),
        },
        { held: true },
      );
    if (ui?.sheet) input.emit({ t: 'toggleCharacterSheet', actor: ui.sheet }, { held: true });
  }

  if (opts.presenter) presentation.attach(opts.presenter);
  input.reset(fx.input);
  openWindows();
  return session;
}
