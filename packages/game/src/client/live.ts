/**
 * Живые позиции (контракты §5.3): интерполяция `moved` по пути со скоростью ходьбы 4,5 м/с.
 * Движение стартует, когда очередь подачи начинает показывать пакет с этим событием (без рендера — сразу).
 * `tick` завершает движения и проверяет зоны-триггеры по живым позициям отряда. A7 может взять реализацию как есть.
 */
import type { CompiledMap, EntityId, GameEvent, GameState, Vec2, Vec3 } from '@luprodo/rules';
import type { LivePose, LivePositions, MoveKind } from '../types';

export const WALK_SPEED = 4.5;

interface Track {
  seq: number;
  kind: MoveKind;
  path: Vec3[];
  /** Накопленная 3D-длина до точки i. */
  cum: number[];
  total: number;
  /** Время старта, мс; `undefined` — ждёт подачи (стоит в начале пути). */
  start?: number;
}

export interface LiveImpl extends LivePositions {
  /** Поставить движения из пакета (ждут подачи). */
  add(events: GameEvent[]): void;
  /** Подача начала пакет: запустить его движения. */
  begin(events: GameEvent[], now?: number): void;
  /** Снять движения, которые разошлись с состоянием (stop, загрузка). */
  sync(): void;
  reset(): void;
}

export interface LiveDeps {
  getState(): GameState;
  map: CompiledMap;
  clock(): number;
  /** Отряд вошёл в зону-триггер (сессия шлёт `triggerZone`). */
  onZone(zoneId: string, actor: EntityId): void;
}

function inPoly(poly: Vec2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec2;
    const b = poly[j] as Vec2;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

const same = (a: Vec3, b: Vec3) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;

export function createLivePositions(deps: LiveDeps): LiveImpl {
  const tracks = new Map<EntityId, Track>();
  const arriveFns = new Set<(id: EntityId) => void>();
  const waiters = new Map<EntityId, (() => void)[]>();

  const duration = (t: Track) => (t.total / WALK_SPEED) * 1000;
  const finished = (t: Track, now: number) => t.start !== undefined && now - t.start >= duration(t);

  function pose(id: EntityId, now: number): LivePose | undefined {
    const c = deps.getState().entities[id];
    if (!c) return undefined;
    const t = tracks.get(id);
    if (!t || finished(t, now)) return { pos: { ...c.pos }, facing: c.facing, moving: false, progress: 1 };
    const d = t.start === undefined ? 0 : ((now - t.start) / 1000) * WALK_SPEED;
    let i = 1;
    while (i < t.path.length - 1 && (t.cum[i] as number) < d) i++;
    const a = t.path[i - 1] as Vec3;
    const b = t.path[i] as Vec3;
    const seg = (t.cum[i] as number) - (t.cum[i - 1] as number);
    const k = seg > 0 ? Math.min(1, Math.max(0, (d - (t.cum[i - 1] as number)) / seg)) : 1;
    const facing = Math.hypot(b.x - a.x, b.z - a.z) > 1e-6 ? Math.atan2(b.x - a.x, b.z - a.z) : c.facing;
    return {
      pos: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k },
      facing,
      moving: true,
      kind: t.kind,
      progress: t.total > 0 ? d / t.total : 1,
    };
  }

  function arrive(id: EntityId) {
    tracks.delete(id);
    for (const fn of [...arriveFns]) fn(id);
    const w = waiters.get(id) ?? [];
    waiters.delete(id);
    for (const fn of w) fn();
  }

  const live: LiveImpl = {
    speed: WALK_SPEED,
    get: (id, now = deps.clock()) => pose(id, now),
    all(now = deps.clock()) {
      const out: Record<EntityId, LivePose> = {};
      for (const id of Object.keys(deps.getState().entities)) {
        const p = pose(id, now);
        if (p) out[id] = p;
      }
      return out;
    },
    isMoving(id) {
      const now = deps.clock();
      if (id !== undefined) {
        const t = tracks.get(id);
        return !!t && !finished(t, now);
      }
      return [...tracks.values()].some((t) => !finished(t, now));
    },
    arrival(id) {
      if (!tracks.has(id)) return Promise.resolve();
      return new Promise<void>((r) => waiters.set(id, [...(waiters.get(id) ?? []), r]));
    },
    onArrive(fn) {
      arriveFns.add(fn);
      return () => arriveFns.delete(fn);
    },
    tick(now = deps.clock()) {
      for (const [id, t] of [...tracks]) if (finished(t, now)) arrive(id);
      const s = deps.getState();
      if (s.mode !== 'exploration') return;
      for (const zone of deps.map.def.zones) {
        if (zone.kind !== 'trigger' || s.flags[`zone.${zone.id}`]) continue;
        const who = s.party.members.find((id) => {
          const p = pose(id, now);
          return p && s.entities[id]?.life.state === 'alive' && inPoly(zone.poly, p.pos.x, p.pos.z);
        });
        if (who) {
          deps.onZone(zone.id, who);
          return;
        }
      }
    },
    add(events) {
      for (const e of events) {
        if (e.t !== 'moved' || e.kind === 'teleport' || e.path.length < 2) {
          if (e.t === 'moved') tracks.delete(e.actor);
          continue;
        }
        const cum = [0];
        for (let i = 1; i < e.path.length; i++) {
          const a = e.path[i - 1] as Vec3;
          const b = e.path[i] as Vec3;
          cum.push((cum[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
        }
        tracks.set(e.actor, { seq: e.seq, kind: e.kind, path: e.path, cum, total: cum[cum.length - 1] as number });
      }
    },
    begin(events, now = deps.clock()) {
      for (const e of events) {
        const t = e.t === 'moved' ? tracks.get(e.actor) : undefined;
        if (t && t.seq === e.seq && t.start === undefined) t.start = now;
      }
    },
    sync() {
      const s = deps.getState();
      for (const [id, t] of [...tracks]) {
        const c = s.entities[id];
        const end = t.path[t.path.length - 1];
        if (!c || !end || !same(c.pos, end)) arrive(id);
      }
    },
    reset() {
      tracks.clear();
      const pending = [...waiters.values()].flat();
      waiters.clear();
      for (const fn of pending) fn();
    },
  };
  return live;
}
