/**
 * Живые позиции (контракты §5.3): интерполяция `moved` по пути со скоростью ходьбы 4,5 м/с.
 * Движение стартует, когда очередь подачи начинает показывать пакет с этим событием (без рендера — сразу).
 * `tick` завершает движения и проверяет зоны-триггеры по живым позициям отряда. A7 может взять реализацию как есть.
 */
import type { CompiledMap, EntityId, GameEvent, GameState, Vec2, Vec3 } from '@luprodo/rules';
import { findPath, footprintRadius } from '@luprodo/rules';
import type { LivePose, LivePositions, MoveKind, NpcSpeedMultiplier } from '../types';

export const WALK_SPEED = 4.5;

export const zoneFlagKey = (zoneId: string) => `zone:${zoneId}`;
const isZoneTriggered = (flags: GameState['flags'], zoneId: string) =>
  Boolean(flags[zoneFlagKey(zoneId)] || flags[`zone.${zoneId}`]);

interface Track {
  seq: number;
  kind: MoveKind;
  path: Vec3[];
  /** Накопленная 3D-длина до точки i. */
  cum: number[];
  total: number;
  /** Время старта, мс; `undefined` — ждёт подачи (стоит в начале пути). */
  start?: number;
  /** Эффективная скорость этого трека, м/с. */
  speed?: number;
}

export interface LiveImpl extends LivePositions {
  /** Поставить движения из пакета (ждут подачи). */
  add(events: GameEvent[], staged?: boolean): void;
  /** Подача начала пакет: запустить его движения. */
  begin(events: GameEvent[], now?: number): void;
  /** Подача пропустила или прервала пакет по таймауту: завершить треки и разблокировать ожидания. */
  finish(events: GameEvent[], presentedSeq?: number): void;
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
  /** Actively playing tracks (promoted by `begin()`). */
  const active = new Map<EntityId, Track>();
  /** Queued tracks added by `add()` waiting for their presentation batch to start. */
  const queued = new Map<EntityId, Track[]>();
  const arriveFns = new Set<(id: EntityId) => void>();
  const waiters = new Map<EntityId, (() => void)[]>();
  let npcSpeed: NpcSpeedMultiplier = 1;

  const speedFor = (id: EntityId) => {
    const s = deps.getState();
    return WALK_SPEED * (s.mode === 'combat' && s.entities[id] ? npcSpeed : 1);
  };
  const trackSpeed = (t: Track) => t.speed ?? WALK_SPEED;
  const duration = (t: Track) => (t.total / trackSpeed(t)) * 1000;
  const finished = (t: Track, now: number) => t.start !== undefined && now - t.start >= duration(t);

  function buildTrack(seq: number, kind: MoveKind, path: Vec3[]): Track | null {
    const cum = [0];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Vec3;
      const b = path[i] as Vec3;
      cum.push((cum[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    const total = cum[cum.length - 1] as number;
    if (total < 1e-6) return null;
    return { seq, kind, path, cum, total };
  }

  function bridgePath(actor: EntityId, from: Vec3, path: Vec3[]): Vec3[] {
    const first = path[0];
    const dest = path[path.length - 1];
    if (!first || !dest || same(from, first)) return path;
    const c = deps.getState().entities[actor];
    const radius = footprintRadius(c?.size ?? 'medium');
    const bridged = findPath(deps.map, from, dest, { radius });
    return bridged && bridged.points.length >= 2 ? bridged.points : [from, ...path.slice(1)];
  }

  function pose(id: EntityId, now: number): LivePose | undefined {
    const c = deps.getState().entities[id];
    if (!c) return undefined;
    const t = active.get(id);
    if (t && !finished(t, now)) {
      const d = Math.max(0, ((now - (t.start as number)) / 1000) * trackSpeed(t));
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
        progress: t.total > 0 ? Math.min(1, d / t.total) : 1,
      };
    }
    const next = queued.get(id)?.[0];
    if (next) {
      const a = next.path[0] as Vec3;
      const b = (next.path[1] ?? a) as Vec3;
      const facing = Math.hypot(b.x - a.x, b.z - a.z) > 1e-6 ? Math.atan2(b.x - a.x, b.z - a.z) : c.facing;
      return { pos: { ...a }, facing, moving: false, kind: next.kind, progress: 0 };
    }
    return { pos: { ...c.pos }, facing: c.facing, moving: false, progress: 1 };
  }

  function resolveWaiters(id: EntityId) {
    const w = waiters.get(id) ?? [];
    waiters.delete(id);
    for (const fn of w) fn();
  }

  function arrive(id: EntityId) {
    active.delete(id);
    for (const fn of [...arriveFns]) fn(id);
    resolveWaiters(id);
  }

  const live: LiveImpl = {
    speed: WALK_SPEED,
    get npcSpeed() {
      return npcSpeed;
    },
    setNpcSpeed(mult) {
      if (!Number.isFinite(mult) || mult <= 0 || mult === npcSpeed) return;
      const now = deps.clock();
      npcSpeed = mult;
      for (const [id, t] of active) {
        if (t.start === undefined) continue;
        const oldSpeed = trackSpeed(t);
        const newSpeed = speedFor(id);
        if (oldSpeed === newSpeed) continue;
        const elapsed = Math.max(0, now - t.start);
        t.start = now - elapsed * (oldSpeed / newSpeed);
        t.speed = newSpeed;
      }
    },
    remainingMs(id) {
      const t = active.get(id);
      return t?.start === undefined ? 0 : Math.max(0, duration(t) - (deps.clock() - t.start));
    },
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
        const t = active.get(id);
        return (!!t && !finished(t, now)) || (queued.get(id)?.length ?? 0) > 0;
      }
      return [...active.values()].some((t) => !finished(t, now)) || [...queued.values()].some((q) => q.length > 0);
    },
    arrival(id) {
      const t = active.get(id);
      if (!t || finished(t, deps.clock())) return Promise.resolve();
      return new Promise<void>((r) => waiters.set(id, [...(waiters.get(id) ?? []), r]));
    },
    onArrive(fn) {
      arriveFns.add(fn);
      return () => arriveFns.delete(fn);
    },
    tick(now = deps.clock()) {
      for (const [id, t] of [...active]) if (finished(t, now)) arrive(id);
      const s = deps.getState();
      if (s.mode !== 'exploration') return;
      for (const zone of deps.map.def.zones) {
        if (zone.kind !== 'trigger' || isZoneTriggered(s.flags, zone.id)) continue;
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
    add(events, staged = false) {
      const now = deps.clock();
      for (const e of events) {
        if (e.t !== 'moved') continue;
        if ((!staged && e.kind === 'teleport') || e.path.length < 2) {
          queued.delete(e.actor);
          if (active.has(e.actor)) arrive(e.actor);
          else resolveWaiters(e.actor);
          continue;
        }
        let path = e.path;
        const curActive = staged ? undefined : active.get(e.actor);
        if (curActive && !finished(curActive, now)) {
          const cur = pose(e.actor, now)?.pos;
          active.delete(e.actor);
          resolveWaiters(e.actor);
          if (cur) path = bridgePath(e.actor, cur, path);
        } else if (curActive) {
          active.delete(e.actor);
          resolveWaiters(e.actor);
        }
        const track = buildTrack(e.seq, e.kind, path);
        if (!track) {
          resolveWaiters(e.actor);
          continue;
        }
        const list = queued.get(e.actor) ?? [];
        list.push(track);
        queued.set(e.actor, list);
      }
    },
    begin(events, now = deps.clock()) {
      for (const e of events) {
        if (e.t !== 'moved') continue;
        const list = queued.get(e.actor);
        if (!list) continue;
        const idx = list.findIndex((t) => t.seq === e.seq);
        if (idx < 0) continue;
        const track = list[idx] as Track;
        const rest = list.slice(idx + 1);
        if (rest.length > 0) queued.set(e.actor, rest);
        else queued.delete(e.actor);
        // A staged blink holds the departure pose until its presentation beat, then snaps.
        if (track.kind === 'teleport') {
          arrive(e.actor);
          continue;
        }
        const curActive = active.get(e.actor);
        if (curActive && !finished(curActive, now)) {
          const cur = pose(e.actor, now)?.pos;
          resolveWaiters(e.actor);
          if (cur) {
            const bridged = buildTrack(track.seq, track.kind, bridgePath(e.actor, cur, track.path));
            if (bridged) {
              bridged.start = now;
              bridged.speed = speedFor(e.actor);
              active.set(e.actor, bridged);
              continue;
            }
          }
        }
        track.start = now;
        track.speed = speedFor(e.actor);
        active.set(e.actor, track);
      }
    },
    finish(events, presentedSeq) {
      const seqs = new Set<number>();
      for (const e of events) if (e.t === 'moved') seqs.add(e.seq);
      for (const [id, t] of [...active]) {
        if (seqs.has(t.seq) || (presentedSeq !== undefined && t.seq <= presentedSeq)) arrive(id);
      }
      for (const [id, list] of [...queued]) {
        const kept = list.filter((t) => !seqs.has(t.seq) && (presentedSeq === undefined || t.seq > presentedSeq));
        if (kept.length > 0) queued.set(id, kept);
        else queued.delete(id);
      }
    },
    sync() {
      const s = deps.getState();
      for (const [id, t] of [...active]) {
        const c = s.entities[id];
        const end = t.path[t.path.length - 1];
        if (!c || !end || !same(c.pos, end)) arrive(id);
      }
      for (const [id, list] of [...queued]) {
        const c = s.entities[id];
        const last = list[list.length - 1];
        const end = last?.path[last.path.length - 1];
        if (!c || !end || !same(c.pos, end)) queued.delete(id);
      }
    },
    reset() {
      active.clear();
      queued.clear();
      const pending = [...waiters.values()].flat();
      waiters.clear();
      for (const fn of pending) fn();
    },
  };
  return live;
}
