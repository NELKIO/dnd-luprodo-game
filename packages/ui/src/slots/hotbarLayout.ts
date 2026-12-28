import type { HotbarSlotVM } from '@luprodo/game';

export const MIN_ROWS = 1;
export const MAX_ROWS = 4;
export const HOTKEYS = '1234567890';

type Strip = 'main' | 'utility';
type Order = Record<Strip, (string | null)[]>;
export interface BarLayout {
  locked: boolean;
  /** null = automatically fit rows (1..MAX_ROWS) to occupied slots; integer = explicit user row count. */
  rows: number | null;
  /** null keeps the VM's dynamic priority order until the first manual move. */
  order: Order | null;
}
export const DEFAULT_BAR: BarLayout = { locked: true, rows: null, order: null };

export function barKey(actor: string, template?: string, battleName?: string) {
  return `luprodo:hotbar:v1:${JSON.stringify([actor, template, battleName])}`;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function validOrder(order: Order): boolean {
  if (!Array.isArray(order?.main) || !Array.isArray(order?.utility)) return false;
  if (order.main.length > 2048 || order.utility.length > 32) return false;
  const ids = [...order.main, ...order.utility].filter((id) => id !== null);
  return ids.every((id) => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length;
}

export function loadBar(key: string, storage?: StorageLike): BarLayout {
  try {
    const raw = (storage ?? window.localStorage).getItem(key);
    if (!raw) return DEFAULT_BAR;
    const { locked, rows, order } = JSON.parse(raw);
    const validRows = rows === null || (Number.isInteger(rows) && rows >= MIN_ROWS && rows <= MAX_ROWS);
    if (typeof locked === 'boolean' && validRows && (order === null || validOrder(order))) {
      return { locked, rows, order };
    }
  } catch {
    // SSR, private browsing or malformed data.
  }
  return DEFAULT_BAR;
}

export function saveBar(key: string, layout: BarLayout, storage?: StorageLike) {
  try {
    (storage ?? window.localStorage).setItem(key, JSON.stringify(layout));
    return true;
  } catch {
    // The mounted editor still works when storage is denied or full.
    return false;
  }
}

/** VM ids are stable across upcasts, item instances and language changes. Never save choices or charges. */
export function arrangeBar(slots: readonly HotbarSlotVM[], saved: Order | null): Order {
  const placed = new Set([...(saved?.main ?? []), ...(saved?.utility ?? [])]);
  if (saved && slots.every((s) => placed.has(s.id))) return saved;
  const order: Order = { main: [...(saved?.main ?? [])], utility: [...(saved?.utility ?? [])] };
  const live = new Set(slots.map((s) => s.id));
  for (const { id, tier } of slots) {
    if (placed.has(id)) continue;
    const strip = tier === 'utility' ? order.utility : order.main;
    // Absent equipment can reclaim its position until another action actually needs the socket.
    const empty = strip.findIndex((key) => key === null || !live.has(key));
    if (empty < 0) strip.push(id);
    else strip[empty] = id;
    placed.add(id);
  }
  return order;
}

/**
 * Effective visible row count: uses explicit user choice when pinned, otherwise collapses empty bottom rows
 * so bars that fit on one row never waste space on an empty second row.
 */
export function resolveBarRows(
  layout: Pick<BarLayout, 'rows'>,
  slots: readonly HotbarSlotVM[],
  visible: Order,
  columns: number,
): number {
  if (layout.rows !== null) return Math.max(MIN_ROWS, Math.min(MAX_ROWS, layout.rows));
  const live = new Set(slots.map((s) => s.id));
  const extent = visible.main.findLastIndex((id) => id !== null && live.has(id)) + 1;
  return Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.ceil(extent / Math.max(1, columns))));
}

export interface Socket {
  strip: Strip;
  index: number;
  slot?: HotbarSlotVM;
}

/** Paging changes the viewport only. A shorter bar must never discard or compact the bottom rows. */
export function barPage(slots: readonly HotbarSlotVM[], order: Order, size: number, requested: number) {
  const byId = new Map(slots.map((s) => [s.id, s]));
  const extent = order.main.findLastIndex((id) => id !== null && byId.has(id)) + 1;
  const pages = Math.max(1, Math.ceil(extent / size));
  const page = Math.max(0, Math.min(requested, pages - 1));
  const cells = (strip: Strip, offset: number, length: number): Socket[] =>
    Array.from({ length }, (_, i) => {
      const index = offset + i;
      return { strip, index, slot: byId.get(order[strip][index] ?? '') };
    });
  const main = cells('main', page * size, size);
  const utility = cells('utility', 0, order.utility.length);
  return { page, pages, main, utility };
}

export type BarEdit =
  | { type: 'toggle' }
  | { type: 'reset' }
  | { type: 'rows'; delta: 1 | -1; current?: number }
  | { type: 'move'; order: Order; from: Socket; to: Socket };

export function editBar(layout: BarLayout, edit: BarEdit): BarLayout {
  if (edit.type === 'toggle') return { ...layout, locked: !layout.locked };
  if (layout.locked) return layout;
  if (edit.type === 'reset') return DEFAULT_BAR;
  if (edit.type === 'rows') {
    const base = layout.rows ?? edit.current ?? MIN_ROWS;
    return { ...layout, rows: Math.max(MIN_ROWS, Math.min(MAX_ROWS, base + edit.delta)) };
  }
  const { from, to, order } = edit;
  // A turn/equipment change between pick and drop can invalidate the source.
  if (!from.slot || from.slot.id !== order[from.strip][from.index] || from.slot.id === to.slot?.id) return layout;
  const next = { main: [...order.main], utility: [...order.utility] };
  next[from.strip][from.index] = to.slot?.id ?? null;
  while (next[to.strip].length <= to.index) next[to.strip].push(null);
  next[to.strip][to.index] = from.slot.id;
  return { ...layout, order: next };
}
