import type { ChalkOverlayMark } from '@luprodo/game';
import { type CompiledMap, groundHeightAt, type Vec3 } from '@luprodo/rules';

export const CHALK_TTL = 8000;
export type ChalkKind = 'move' | 'push' | 'danger' | 'ack';
type Point = Pick<Vec3, 'x' | 'z'>;
export interface ChalkDraft {
  kind: ChalkKind | ChalkOverlayMark['kind'];
  from?: Point;
  to: Point;
  ackOf?: string;
}
export interface ChalkPacket {
  t: 'chalkMark';
  matchId: number;
  round: number;
  id: string;
  kind: ChalkKind;
  from?: Point;
  to: Point;
  ackOf?: string;
}
export interface ChalkMark extends ChalkOverlayMark {
  id: string;
  authorInitial: string;
  acked?: boolean;
}
interface Entry {
  mark: ChalkMark;
  author: string;
  expires: number;
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_:-]{1,64}$/.test(id);
function point(raw: unknown, { w, d }: CompiledMap['def']['size']): Point | undefined {
  const { x, z } = (raw ?? {}) as Partial<Point>;
  if (typeof x === 'number' && typeof z === 'number' && x >= 0 && z >= 0 && x < w && z < d) return { x, z };
}

/** Whitelist twice, before sending AND before forwarding. Never spread a pick, a user-supplied
 * author, free text, entity IDs, or a client-supplied elevation onto the wire. */
export function parseChalkPacket(
  raw: unknown,
  matchId: number,
  round: number,
  map: CompiledMap,
): ChalkPacket | undefined {
  const m = raw as Partial<ChalkPacket> | null;
  if (
    m?.t !== 'chalkMark' ||
    m.matchId !== matchId ||
    m.round !== round ||
    !validId(m.id) ||
    !(m.kind === 'move' || m.kind === 'push' || m.kind === 'danger' || m.kind === 'ack')
  )
    return;
  const to = point(m.to, map.def.size);
  const from = point(m.from, map.def.size);
  if (!to || (m.from !== undefined && !from) || (m.ackOf !== undefined && (m.kind !== 'ack' || !validId(m.ackOf))))
    return;
  return {
    t: 'chalkMark',
    matchId,
    round,
    id: m.id,
    kind: m.kind,
    to,
    ...(from ? { from } : {}),
    ...(m.ackOf ? { ackOf: m.ackOf } : {}),
  };
}

/** Local, bounded display buffer. The host also uses it to rate-limit and deduplicate requests. */
export class ChalkBoard {
  private entries: Entry[] = [];
  private readonly seen = new Set<string>();
  private readonly recent = new Map<string, number[]>();
  private scope = '';
  reset(matchId?: number, round?: number) {
    const scope = `${matchId}:${round}`;
    if (this.scope === scope) return;
    this.scope = scope;
    this.entries = [];
    this.seen.clear();
    this.recent.clear();
  }
  get marks() {
    return this.entries.map((e) => e.mark);
  }
  get nextExpiry() {
    return this.entries[0]?.expires;
  }
  prune(now: number, offline: readonly string[] = []) {
    const length = this.entries.length;
    this.entries = this.entries.filter((e) => e.expires > now && !offline.includes(e.author));
    return this.entries.length !== length;
  }
  accept(
    packet: ChalkPacket,
    author: string,
    name: string,
    map: CompiledMap,
    now: number,
    authority = true,
  ): ChalkPacket | undefined {
    if (this.scope !== `${packet.matchId}:${packet.round}` || this.seen.has(packet.id) || this.seen.size >= 4096)
      return;
    this.prune(now);
    if (authority) {
      const times = (this.recent.get(author) ?? []).filter((t) => t > now - 1000);
      if (times.length >= 5) return;
      this.recent.set(author, [...times, now]);
    }
    const { id, kind, from, to, ackOf } = packet;
    if (kind === 'ack') {
      const target = this.entries.findLast(
        (e) =>
          e.author !== author &&
          e.mark.kind !== 'ack' &&
          (ackOf ? e.mark.id === ackOf : Math.hypot(e.mark.to.x - to.x, e.mark.to.z - to.z) <= 1),
      );
      if (!target && ackOf) return;
      if (target) {
        target.mark = { ...target.mark, acked: true };
        packet = { ...packet, ackOf: target.mark.id };
      }
    }
    this.seen.add(id);
    if (!packet.ackOf) {
      const own = this.entries.filter((e) => e.author === author);
      if (own.length >= 2) this.entries = this.entries.filter((e) => e !== own[0]);
      const ground = ({ x, z }: Point) => ({ x, z, y: groundHeightAt(map, x, z) });
      const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
      const mark: ChalkMark = {
        id,
        kind: kind === 'move' ? 'go' : kind,
        initial,
        authorInitial: initial,
        to: ground(to),
        ...(from ? { from: ground(from) } : {}),
      };
      this.entries.push({ author, mark, expires: now + CHALK_TTL });
    }
    return packet;
  }
}
