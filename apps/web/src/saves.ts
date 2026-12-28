/**
 * Версионированные сохранения в `localStorage` (главное меню «Продолжить», QuickSave/QuickLoad F5/F8, автосейвы).
 *
 * Формат: одна запись `SaveRecord` на слот (`luprodo.save.v1.<slot>`) + лёгкий индекс метаданных
 * (`luprodo.saves.v1.index`), чтобы меню не парсило полные состояния. Индекс восстанавливается по записям,
 * если он потерян или повреждён.
 *
 * Детерминизм: `rng.bias` бывает только в пробных копиях состояния (A4) — при сохранении и загрузке
 * он принудительно удаляется.
 */
import { createSession, isEchoEpisode } from '@luprodo/game';
import { type GameState, isGameState } from '@luprodo/rules';

export const SAVE_SCHEMA_VERSION = 1;
export const AUTOSAVE_SLOT = 'autosave';
export const QUICKSAVE_SLOT = 'quicksave';
export const MANUAL_SAVE_SLOTS = ['slot-1', 'slot-2', 'slot-3'] as const;

/** Известные слоты + произвольная строка (`[a-z0-9_-]`, до 40 символов). */
export type SaveSlotId =
  typeof AUTOSAVE_SLOT | typeof QUICKSAVE_SLOT | (typeof MANUAL_SAVE_SLOTS)[number] | (string & {});

export const SAVE_PRESETS = ['sakura', 'twilight'] as const;
export type SavePreset = (typeof SAVE_PRESETS)[number];

export interface SaveRecord {
  schemaVersion: 1;
  slot: string;
  /** Unix-время, мс. */
  savedAt: number;
  title: string;
  scenarioId?: string;
  preset: SavePreset;
  mode: GameState['mode'];
  round?: number;
  partyNames: string[];
  state: GameState;
}

/** Метаданные слота для меню (без состояния). */
export type SaveSlotMeta = Omit<SaveRecord, 'state'>;

/** Что передаёт вызывающий при сохранении; остальное выводится из состояния. */
export interface SaveMeta {
  preset: SavePreset;
  /** По умолчанию — `state.mapId`. */
  title?: string;
  /** По умолчанию — `state.scenarioId`. */
  scenarioId?: string;
  /** По умолчанию — имена (или ключи локализации имён) членов отряда. */
  partyNames?: string[];
  /** По умолчанию — `Date.now()`. */
  savedAt?: number;
}

/** Минимум от `Storage`; `length`/`key` (если есть) позволяют восстановить потерянный индекс. */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export interface SaveWriteResult {
  ok: boolean;
  storage: 'persistent' | 'memory';
  reason?: 'storageUnavailable' | 'quotaExceeded';
  savedAt?: number;
}

export type SaveStorageStatus = Pick<SaveWriteResult, 'storage' | 'reason'>;
export type SaveErrorCode = 'invalidSlot' | 'invalidState';

export class SaveError extends Error {
  constructor(
    readonly code: SaveErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'SaveError';
  }
}

export const SAVE_KEY_PREFIX = 'luprodo.save.v1.';
export const SAVE_INDEX_KEY = 'luprodo.saves.v1.index';
const SAVE_PROBE_KEY = 'luprodo.saves.probe';

const SLOT_RE = /^[a-z0-9_-]{1,40}$/i;
const RESERVED_SLOT_IDS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);
const MODES: readonly string[] = ['exploration', 'combat', 'dialogue', 'ended'];
const MAX_BIAS_DEPTH = 32;

export const isSaveSlotId = (x: unknown): x is SaveSlotId =>
  typeof x === 'string' && SLOT_RE.test(x) && !RESERVED_SLOT_IDS.has(x);
export const saveKey = (slot: string): string => `${SAVE_KEY_PREFIX}${slot}`;

// ───────────────────────────── хранилища ─────────────────────────────

/** In-memory `SaveStorage` (тесты, SSR, браузер без доступа к `localStorage`). */
export function createMemoryStorage(initial?: Record<string, string>): SaveStorage & { clear(): void } {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    clear: () => map.clear(),
  };
}

const memoryFallback = createMemoryStorage();
const quotaBlocked = new WeakSet<SaveStorage>();

export function isQuotaExceededError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: unknown }).name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/**
 * `globalThis.localStorage`, если он доступен (приватный режим Safari, запрет cookies, Node — нет);
 * при `QuotaExceededError` на пробной записи всё равно возвращает `localStorage`, чтобы старые сохранения
 * оставались доступны для чтения и удаления. Иначе — общий in-memory fallback на время жизни страницы.
 */
export function defaultSaveStorage(): SaveStorage {
  try {
    // Через `window`: в Node 25+ обращение к глобальному `localStorage` без `--localstorage-file` шумит warning'ом.
    const ls = (globalThis as { window?: { localStorage?: Storage } }).window?.localStorage;
    if (ls) {
      ls.getItem(SAVE_PROBE_KEY);
      try {
        ls.setItem(SAVE_PROBE_KEY, '1');
        ls.removeItem(SAVE_PROBE_KEY);
        quotaBlocked.delete(ls);
      } catch (err) {
        if (!isQuotaExceededError(err)) throw err;
        quotaBlocked.add(ls);
      }
      return ls;
    }
  } catch {
    // недоступен — ниже fallback
  }
  return memoryFallback;
}

export function getSaveStorageStatus(storage = defaultSaveStorage()): SaveStorageStatus {
  if (storage === memoryFallback) return { storage: 'memory', reason: 'storageUnavailable' };
  if (quotaBlocked.has(storage)) return { storage: 'persistent', reason: 'quotaExceeded' };
  return { storage: 'persistent' };
}

/** Одна атомарная замена. Не удаляем старый ключ и не подменяем ошибку квоты записью в память. */
export function writeLocalValue(storage: SaveStorage, key: string, value: string): SaveWriteResult {
  const kind = getSaveStorageStatus(storage).storage;
  try {
    storage.setItem(key, value);
    quotaBlocked.delete(storage);
    return { ok: true, ...getSaveStorageStatus(storage) };
  } catch (error) {
    const quota = isQuotaExceededError(error);
    if (quota) quotaBlocked.add(storage);
    return { ok: false, storage: kind, reason: quota ? 'quotaExceeded' : 'storageUnavailable' };
  }
}

// ───────────────────────────── состояние ─────────────────────────────

const isPlainObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function stripBias(rng: unknown): void {
  if (isPlainObj(rng) && 'bias' in rng) delete rng.bias;
}

/** Удалить `rng.bias` на месте (само состояние + рекурсивно в `pendingReaction.resume.snapshot`). */
function stripStateBias(state: unknown, seen = new WeakSet<object>(), depth = 0): void {
  if (!isPlainObj(state) || depth > MAX_BIAS_DEPTH || seen.has(state)) return;
  seen.add(state);
  stripBias(state.rng);
  const pending = state.pendingReaction;
  if (isPlainObj(pending) && isPlainObj(pending.resume) && isPlainObj(pending.resume.snapshot)) {
    stripStateBias(pending.resume.snapshot, seen, depth + 1);
  }
}

/**
 * Глубокая JSON-копия состояния без `rng.bias` (в самом состоянии и рекурсивно в снимках продолжения
 * ожидающей реакции `pendingReaction.resume.snapshot`), проверенная `isGameState`; `null` — не состояние.
 */
export function cleanState(x: unknown): GameState | null {
  if (!isPlainObj(x)) return null;
  let copy: unknown;
  try {
    copy = JSON.parse(JSON.stringify(x));
  } catch {
    return null;
  }
  if (!isPlainObj(copy)) return null;
  stripStateBias(copy);
  return isGameState(copy) ? copy : null;
}

/** Глубокая копия состояния без `rng.bias`; бросает `SaveError`, если это не `GameState`. */
export function sanitizeState(state: GameState): GameState {
  const clean = cleanState(state);
  if (!clean) throw new SaveError('invalidState', 'saves.invalidState');
  return clean;
}

function nameText(name: unknown): string | null {
  if (typeof name === 'string') return name;
  if (typeof name === 'object' && name !== null && typeof (name as { text?: unknown }).text === 'string') {
    return (name as { text: string }).text;
  }
  return null;
}

/** Имена членов отряда (текст или ключ локализации — UI переведёт). */
export function partyNamesOf(state: GameState): string[] {
  const out: string[] = [];
  for (const id of state.party.members) {
    const n = nameText(state.entities[id]?.name);
    if (n !== null) out.push(n);
  }
  return out;
}

// ───────────────────────────── запись / чтение ─────────────────────────────

/** Собрать запись сохранения (копия состояния, `rng.bias` удалён). */
export function createSaveRecord(slot: string, state: GameState, meta: SaveMeta): SaveRecord {
  if (!isSaveSlotId(slot)) throw new SaveError('invalidSlot', `saves.invalidSlot: ${String(slot)}`);
  if (!(SAVE_PRESETS as readonly string[]).includes(meta.preset)) {
    throw new SaveError('invalidState', `saves.invalidPreset: ${String(meta.preset)}`);
  }
  const clean = sanitizeState(state);
  const scenarioId = meta.scenarioId ?? clean.scenarioId;
  const record: SaveRecord = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    slot,
    savedAt: Number.isFinite(meta.savedAt) ? (meta.savedAt as number) : Date.now(),
    title: meta.title ?? clean.mapId,
    ...(scenarioId ? { scenarioId } : {}),
    preset: meta.preset,
    mode: clean.mode,
    partyNames: meta.partyNames ? [...meta.partyNames] : partyNamesOf(clean),
    state: clean,
  };
  if (clean.combat && Number.isFinite(clean.combat.round)) record.round = clean.combat.round;
  return record;
}

/** Проверить и нормализовать произвольный JSON-объект как запись (`null` — не запись / битая). */
export function parseSaveRecord(x: unknown): SaveRecord | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const r = x as Record<string, unknown>;
  if (r.schemaVersion !== SAVE_SCHEMA_VERSION) return null;
  if (!isSaveSlotId(r.slot)) return null;
  if (typeof r.savedAt !== 'number' || !Number.isFinite(r.savedAt)) return null;
  if (typeof r.preset !== 'string' || !(SAVE_PRESETS as readonly string[]).includes(r.preset)) return null;
  const state = cleanState(r.state);
  if (!state) return null;
  const scenarioId = state.scenarioId ?? (typeof r.scenarioId === 'string' ? r.scenarioId : undefined);
  const record: SaveRecord = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    slot: r.slot,
    savedAt: r.savedAt,
    title: typeof r.title === 'string' ? r.title : state.mapId,
    ...(scenarioId ? { scenarioId } : {}),
    preset: r.preset as SavePreset,
    mode: state.mode,
    partyNames:
      Array.isArray(r.partyNames) && r.partyNames.every((n) => typeof n === 'string')
        ? [...(r.partyNames as string[])]
        : partyNamesOf(state),
    state,
  };
  if (state.combat && Number.isFinite(state.combat.round)) record.round = state.combat.round;
  return record;
}

function metaOf(record: SaveRecord): SaveSlotMeta {
  const { state: _state, ...meta } = record;
  return { ...meta, partyNames: [...meta.partyNames] };
}

function parseMeta(x: unknown): SaveSlotMeta | null {
  if (typeof x !== 'object' || x === null) return null;
  const m = x as Record<string, unknown>;
  if (m.schemaVersion !== SAVE_SCHEMA_VERSION || !isSaveSlotId(m.slot)) return null;
  if (typeof m.savedAt !== 'number' || !Number.isFinite(m.savedAt)) return null;
  if (typeof m.preset !== 'string' || !(SAVE_PRESETS as readonly string[]).includes(m.preset)) return null;
  if (typeof m.mode !== 'string' || !MODES.includes(m.mode)) return null;
  if (typeof m.title !== 'string') return null;
  if (!Array.isArray(m.partyNames) || !m.partyNames.every((n) => typeof n === 'string')) return null;
  const meta: SaveSlotMeta = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    slot: m.slot,
    savedAt: m.savedAt,
    title: m.title,
    ...(typeof m.scenarioId === 'string' && m.scenarioId ? { scenarioId: m.scenarioId } : {}),
    preset: m.preset as SavePreset,
    mode: m.mode as GameState['mode'],
    partyNames: [...(m.partyNames as string[])],
  };
  if (typeof m.round === 'number' && Number.isFinite(m.round)) meta.round = m.round;
  return meta;
}

const bySavedAtDesc = (a: SaveSlotMeta, b: SaveSlotMeta): number =>
  b.savedAt - a.savedAt || (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0);

function safeGet(storage: SaveStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Индекс; `null` — нет или повреждён. */
function readIndex(storage: SaveStorage): SaveSlotMeta[] | null {
  const raw = safeGet(storage, SAVE_INDEX_KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const out: SaveSlotMeta[] = [];
    for (const item of parsed) {
      const m = parseMeta(item);
      if (m) out.push(m);
    }
    return out;
  } catch {
    return null;
  }
}

function writeIndex(storage: SaveStorage, metas: SaveSlotMeta[]): void {
  try {
    storage.setItem(SAVE_INDEX_KEY, JSON.stringify([...metas].sort(bySavedAtDesc)));
  } catch {
    // Не оставляем старую дату/главу при перезаписи существующего слота под квотой.
    try {
      if (storage.key) storage.removeItem(SAVE_INDEX_KEY);
    } catch {
      // Кэш недоступен. Сами записи не пострадали.
    }
  }
}

/** Слоты, найденные перебором ключей хранилища (если оно перечислимо). */
function enumerateSlots(storage: SaveStorage): string[] {
  const n = storage.length;
  if (typeof n !== 'number' || typeof storage.key !== 'function') return [];
  const slots: string[] = [];
  for (let i = 0; i < n; i++) {
    let k: string | null = null;
    try {
      k = storage.key(i);
    } catch {
      k = null;
    }
    if (k?.startsWith(SAVE_KEY_PREFIX)) {
      const slot = k.slice(SAVE_KEY_PREFIX.length);
      if (isSaveSlotId(slot)) slots.push(slot);
    }
  }
  return slots;
}

/** Пересобрать индекс по самим записям (битые записи пропускаются, но не удаляются). */
export function rebuildSaveIndex(storage: SaveStorage): SaveSlotMeta[] {
  const metas: SaveSlotMeta[] = [];
  for (const slot of enumerateSlots(storage)) {
    const r = loadGame(storage, slot);
    if (r) metas.push(metaOf(r));
  }
  metas.sort(bySavedAtDesc);
  writeIndex(storage, metas);
  return metas;
}

/**
 * Результат и сам снимок для немедленного экспорта, даже при отказе записи. savedAt — время снимка.
 * В JSON и индекс попадают только поля SaveRecord, не статус хранилища.
 */
export function saveGame(
  storage: SaveStorage,
  slot: SaveSlotId,
  state: GameState,
  meta: SaveMeta,
): SaveRecord & SaveWriteResult {
  const record = createSaveRecord(slot, state, meta);
  return { ...record, ...storeSaveRecord(storage, record) };
}

/** Записать готовую запись (например, из `importSaveJson`), при необходимости — в другой слот. */
export function storeSaveRecord(
  storage: SaveStorage,
  record: SaveRecord,
  slot: SaveSlotId = record.slot,
): SaveWriteResult {
  if (!isSaveSlotId(slot)) throw new SaveError('invalidSlot', `saves.invalidSlot: ${String(slot)}`);
  const normalized = parseSaveRecord({ ...record, slot });
  if (!normalized) throw new SaveError('invalidState', 'saves.invalidRecord');
  let serialized: string;
  try {
    serialized = JSON.stringify(normalized);
  } catch (cause) {
    throw new SaveError('invalidState', 'saves.invalidRecord', { cause });
  }
  const result = writeLocalValue(storage, saveKey(slot), serialized);
  if (!result.ok) return result;
  const index = (readIndex(storage) ?? rebuildSaveIndex(storage)).filter((m) => m.slot !== slot);
  index.push(metaOf(normalized));
  writeIndex(storage, index);
  return { ...result, savedAt: normalized.savedAt };
}

/** Загрузить слот; `null` — пусто, битый JSON, чужая версия схемы или невалидное состояние. */
export function loadGame(storage: SaveStorage, slot: SaveSlotId): SaveRecord | null {
  if (!isSaveSlotId(slot)) return null;
  const raw = safeGet(storage, saveKey(slot));
  if (raw === null) return null;
  const record = parseSaveJson(raw);
  return record ? { ...record, slot } : null;
}

/** Метаданные всех сохранений, свежие сверху (со сверкой индекса по ключам хранилища, если оно перечислимо). */
export function listSaves(storage: SaveStorage): SaveSlotMeta[] {
  const index = readIndex(storage);
  if (index === null) return rebuildSaveIndex(storage);
  const enumerable = typeof storage.length === 'number' && typeof storage.key === 'function';
  const presentSlots = enumerable ? new Set(enumerateSlots(storage)) : null;
  const seen = new Set<string>();
  const out: SaveSlotMeta[] = [];
  let dirty = false;
  for (const m of index) {
    if (seen.has(m.slot)) {
      dirty = true;
      continue;
    }
    const exists = (presentSlots?.has(m.slot) ?? false) || safeGet(storage, saveKey(m.slot)) !== null;
    if (!exists) {
      dirty = true;
      continue;
    }
    seen.add(m.slot);
    out.push(m);
  }
  if (presentSlots) {
    for (const slot of presentSlots) {
      if (seen.has(slot)) continue;
      const r = loadGame(storage, slot);
      if (r) {
        out.push(metaOf(r));
        seen.add(slot);
        dirty = true;
      }
    }
  }
  out.sort(bySavedAtDesc);
  if (dirty) writeIndex(storage, out);
  return out;
}

/** Самое свежее валидное сохранение (кнопка «Продолжить»); `null` — нет ни одного. */
export function latestSave(storage: SaveStorage): SaveRecord | null {
  for (const meta of listSaves(storage)) {
    const r = loadGame(storage, meta.slot);
    if (r) return r;
  }
  return null;
}

/** Варианты вступления делят главу, но не id сценария и не кэш старта. */
export function chapterId(scenario?: string): string {
  if (isEchoEpisode(scenario)) return 'stage0-echo';
  if (!scenario || scenario === 'stage0-trial-standard' || scenario === 'stage0-trial-flourRuse') return 'stage0-trial';
  return scenario;
}

export function latestChapterSave(storage: SaveStorage, scenario?: string): SaveRecord | null {
  let best: SaveRecord | null = null;
  for (const { slot } of listSaves(storage)) {
    const r = loadGame(storage, slot);
    if (!r || r.mode === 'ended' || chapterId(r.scenarioId) !== chapterId(scenario)) continue;
    if (!best || r.savedAt > best.savedAt) best = r;
  }
  return best;
}

/** Есть ли хотя бы одно валидное сохранение. */
export const hasSaves = (storage: SaveStorage): boolean => latestSave(storage) !== null;

/** Удалить слот (и его строку индекса). `true` — запись существовала. */
export function deleteSave(storage: SaveStorage, slot: SaveSlotId): boolean {
  if (!isSaveSlotId(slot)) return false;
  const existed = safeGet(storage, saveKey(slot)) !== null;
  try {
    storage.removeItem(saveKey(slot));
  } catch {
    return false;
  }
  const index = readIndex(storage);
  if (index)
    writeIndex(
      storage,
      index.filter((m) => m.slot !== slot),
    );
  else rebuildSaveIndex(storage);
  return existed;
}

/** JSON записи для экспорта в файл (валидация + состояние без `rng.bias`). */
export function exportSaveJson(record: SaveRecord): string {
  const normalized = parseSaveRecord(record);
  if (!normalized) throw new SaveError('invalidState', 'saves.invalidRecord');
  return JSON.stringify(normalized);
}

/** Разобрать экспортированный JSON; `null` — битый JSON или невалидная запись. Ничего не пишет. */
export function importSaveJson(raw: string): SaveRecord | null {
  const record = parseSaveJson(raw);
  if (!record) return null;
  try {
    const scenarioId = record.scenarioId ?? 'stage0-trial';
    const session = createSession({ scenarioId, saveState: structuredClone(record.state), autoAi: false });
    try {
      const mapId = record.state.mapId;
      return session.content.scenarios[scenarioId]?.mapId === mapId || scenarioId === `battle-sim:${mapId}`
        ? record
        : null;
    } finally {
      session.dispose?.();
    }
  } catch {
    return null;
  }
}

function parseSaveJson(raw: string): SaveRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parseSaveRecord(parsed);
}
