/**
 * Компактное модальное окно слотов сохранения (autosave, quicksave, slot-1..3):
 * просмотр метаданных, загрузка, сохранение (в режиме `manage` из меню паузы),
 * двухшаговое удаление без `window.confirm`, экспорт и импорт JSON.
 */

import { isEchoEpisode } from '@luprodo/game';
import { Glyph, nextTrapIndex, type Translate } from '@luprodo/ui';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { hubT } from './i18n/hubT';
import { wt } from './i18n/waveFeaturesLoc';
import {
  AUTOSAVE_SLOT,
  defaultSaveStorage,
  deleteSave,
  exportSaveJson,
  getSaveStorageStatus,
  importSaveJson,
  listSaves,
  loadGame,
  MANUAL_SAVE_SLOTS,
  QUICKSAVE_SLOT,
  type SaveRecord,
  type SaveSlotId,
  type SaveSlotMeta,
  type SaveStorage,
  type SaveWriteResult,
  storeSaveRecord,
} from './saves';
import type { Lang } from './url';
import './hub.css';

export const STANDARD_SAVE_SLOTS: readonly SaveSlotId[] = [
  AUTOSAVE_SLOT,
  QUICKSAVE_SLOT,
  ...MANUAL_SAVE_SLOTS,
] as const;

export type SaveSummary = SaveSlotMeta & { state?: SaveRecord['state'] };

export function saveChapterLabel(save: SaveSummary, t: Translate): string {
  const sid = save.state?.scenarioId ?? save.scenarioId;
  if (isEchoEpisode(sid)) return t(`ui.hub.chapter.${sid}`);
  if (sid === 'stage0-tournament') return t('ui.hub.chapter.tournament');
  if (sid === 'stage0-caravan') return t('ui.hub.chapter.caravan');
  return t('ui.hub.chapter.trial');
}

export function formatSaveDetail(save: SaveSummary, lang: Lang, t: Translate): string {
  const time = new Date(save.savedAt).toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const mode = t(`ui.hub.mode.${save.mode}`);
  return save.mode === 'combat' && save.round !== undefined
    ? t('ui.hub.saveMetaCombat', { mode, round: save.round, time })
    : t('ui.hub.saveMeta', { mode, time });
}

export function formatSaveMeta(save: SaveSummary, lang: Lang, t: Translate): string {
  return `${saveChapterLabel(save, t)} · ${formatSaveDetail(save, lang, t)}`;
}

export interface SaveSlotsModalProps {
  lang: Lang;
  mode: 'load' | 'manage';
  storage?: SaveStorage;
  onClose(): void;
  onLoad(record: SaveRecord): void;
  onSaveToSlot?(slot: SaveSlotId): SaveWriteResult | null;
  warning?: string;
  onBackup?(): void;
  onChanged?(): void;
}

export function storageWarning(lang: Lang, result: Pick<SaveWriteResult, 'storage' | 'reason'>, auto = false): string {
  if (result.storage === 'memory') return wt(lang, 'memory');
  if (result.reason === 'quotaExceeded') return wt(lang, auto ? 'quotaAuto' : 'quota');
  return wt(lang, 'unavailable');
}

export function downloadSave(record: SaveRecord): void {
  const filename = `luprodo-${record.slot}.json`;
  const json = exportSaveJson(record);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const WRITABLE_STANDARD_SLOTS: ReadonlySet<string> = new Set([QUICKSAVE_SLOT, ...MANUAL_SAVE_SLOTS]);

export type SaveConfirmState =
  | { kind: 'delete' | 'overwrite'; slot: SaveSlotId }
  | { kind: 'import'; record: SaveRecord; targetSlot: SaveSlotId }
  | null;

export function resolveSaveModalEscape(confirm: SaveConfirmState): 'cancelConfirm' | 'close' {
  return confirm ? 'cancelConfirm' : 'close';
}

export function shouldConfirmSaveOverwrite(slot: SaveSlotId, occupiedSlots: ReadonlySet<string>): boolean {
  return occupiedSlots.has(slot);
}

/**
 * Выбор целевого слота при импорте JSON:
 * - никогда не перезаписывает `autosave`;
 * - если слот свободен и доступен для записи — пишет в него;
 * - иначе выбирает первый пустой ручной слот (`slot-1`..`slot-3`);
 * - если все ручные слоты заняты — требует явного подтверждения перезаписи.
 */
export function resolveImportTargetSlot(
  recordSlot: string,
  occupiedSlots: ReadonlySet<string>,
): { slot: SaveSlotId; needsConfirm: boolean } {
  if (WRITABLE_STANDARD_SLOTS.has(recordSlot) && !occupiedSlots.has(recordSlot)) {
    return { slot: recordSlot, needsConfirm: false };
  }
  const firstEmptyManual = MANUAL_SAVE_SLOTS.find((s) => !occupiedSlots.has(s));
  if (firstEmptyManual) {
    return { slot: firstEmptyManual, needsConfirm: false };
  }
  const fallbackSlot: SaveSlotId = WRITABLE_STANDARD_SLOTS.has(recordSlot) ? recordSlot : MANUAL_SAVE_SLOTS[0];
  return { slot: fallbackSlot, needsConfirm: true };
}

export function SaveSlotsModal({
  lang,
  mode,
  storage: customStorage,
  onClose,
  onLoad,
  onSaveToSlot,
  onBackup,
  warning,
  onChanged,
}: SaveSlotsModalProps) {
  const t = hubT(lang);
  const storage = customStorage ?? defaultSaveStorage();
  const health = getSaveStorageStatus(storage);
  const notice =
    warning ?? (health.storage === 'memory' ? wt(lang, 'memory') : health.reason ? wt(lang, 'quotaStorage') : '');
  const [saves, setSaves] = useState<SaveSlotMeta[]>(() => listSaves(storage));
  const [confirm, setConfirm] = useState<SaveConfirmState>(null);
  const [status, setStatus] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const confirmRef = useRef<SaveConfirmState>(confirm);
  confirmRef.current = confirm;
  const mountedRef = useRef(true);

  const refresh = useCallback(() => {
    setSaves(listSaves(storage));
  }, [storage]);

  useEffect(() => {
    mountedRef.current = true;
    const dialogEl = dialogRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (resolveSaveModalEscape(confirmRef.current) === 'cancelConfirm') {
          setConfirm(null);
        } else {
          onCloseRef.current();
        }
        return;
      }
      if (e.key === 'Tab') {
        e.stopPropagation();
        const el = dialogRef.current;
        if (!el) return;
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
          (node) => !node.closest('[inert]') && node.getClientRects().length > 0,
        );
        const active = items.indexOf(document.activeElement as HTMLElement);
        const next = nextTrapIndex(items.length, el.contains(document.activeElement) ? active : -1, e.shiftKey);
        if (next !== null) {
          e.preventDefault();
          (next < 0 ? el : (items[next] ?? el)).focus({ preventScroll: true });
        }
        return;
      }
      e.stopPropagation();
      if (
        e.code === 'F5' ||
        e.code === 'F8' ||
        e.code === 'F9' ||
        e.code === 'Backquote' ||
        e.code === 'IntlBackslash'
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('keydown', onKey, true);
      const active = document.activeElement;
      const lost = !active || active === document.body || Boolean(dialogEl?.contains(active));
      if (lost && opener?.isConnected && opener !== document.body) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const bySlot = new Map<string, SaveSlotMeta>(saves.map((m) => [m.slot, m]));
  const occupiedSlots = new Set<string>(bySlot.keys());
  const coarsePointer = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const slotTitle = (slot: SaveSlotId) => {
    const raw = t(`ui.saves.slot.${slot}`);
    return coarsePointer && slot === QUICKSAVE_SLOT ? raw.replace(/\s*·\s*F\d+$/i, '') : raw;
  };

  const performSave = (slot: SaveSlotId) => {
    setConfirm(null);
    const rec = onSaveToSlot?.(slot) ?? null;
    refresh();
    onChanged?.();
    if (rec?.ok && rec.storage === 'persistent' && !rec.reason) {
      setStatus({ text: t('ui.saves.status.saved', { slot: slotTitle(slot) }), tone: 'ok' });
    } else if (rec) {
      setStatus({ text: storageWarning(lang, rec), tone: 'err' });
    } else {
      setStatus({ text: t('ui.saves.status.saveFailed'), tone: 'err' });
    }
  };

  const handleSaveClick = (slot: SaveSlotId) => {
    if (shouldConfirmSaveOverwrite(slot, occupiedSlots)) {
      setConfirm({ kind: 'overwrite', slot });
      return;
    }
    performSave(slot);
  };

  const handleLoad = (slot: SaveSlotId) => {
    const rec = loadGame(storage, slot);
    if (!rec) {
      refresh();
      onChanged?.();
      setStatus({ text: t('ui.saves.status.loadFailed'), tone: 'err' });
      return;
    }
    onLoad(rec);
  };

  const handleExport = (slot: SaveSlotId) => {
    const rec = loadGame(storage, slot);
    if (!rec) {
      refresh();
      setStatus({ text: t('ui.saves.status.loadFailed'), tone: 'err' });
      return;
    }
    try {
      downloadSave(rec);
      setStatus({ text: t('ui.saves.status.exported', { slot: slotTitle(slot) }), tone: 'ok' });
    } catch {
      setStatus({ text: t('ui.saves.status.loadFailed'), tone: 'err' });
    }
  };

  const handleDelete = (slot: SaveSlotId) => {
    const removed = deleteSave(storage, slot);
    setConfirm(null);
    refresh();
    onChanged?.();
    setStatus(
      removed
        ? { text: t('ui.saves.status.deleted', { slot: slotTitle(slot) }), tone: 'ok' }
        : { text: wt(lang, 'unavailable'), tone: 'err' },
    );
  };

  const commitImport = (rec: SaveRecord, targetSlot: SaveSlotId) => {
    try {
      const result = storeSaveRecord(storage, rec, targetSlot);
      setConfirm(null);
      refresh();
      onChanged?.();
      setStatus(
        result.ok && result.storage === 'persistent' && !result.reason
          ? { text: t('ui.saves.status.imported', { slot: slotTitle(targetSlot) }), tone: 'ok' }
          : { text: storageWarning(lang, result), tone: 'err' },
      );
    } catch {
      setConfirm(null);
      setStatus({ text: t('ui.saves.status.importStorageFailed'), tone: 'err' });
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      if (!mountedRef.current) return;
      const rec = importSaveJson(raw);
      if (!rec) {
        setConfirm(null);
        setStatus({ text: t('ui.saves.status.importInvalid'), tone: 'err' });
        return;
      }
      const freshSaves = listSaves(storage);
      setSaves(freshSaves);
      const freshOccupied = new Set<string>(freshSaves.map((m) => m.slot));
      const target = resolveImportTargetSlot(rec.slot, freshOccupied);
      if (target.needsConfirm) {
        setConfirm({ kind: 'import', record: rec, targetSlot: target.slot });
        return;
      }
      commitImport(rec, target.slot);
    } catch {
      if (!mountedRef.current) return;
      setConfirm(null);
      setStatus({ text: t('ui.saves.status.importStorageFailed'), tone: 'err' });
    }
  };

  return (
    <div className="ss-backdrop" data-save-slots-modal data-save-slots-mode={mode}>
      <button type="button" className="ss-scrim" aria-label={t('ui.saves.close')} tabIndex={-1} onClick={onClose} />
      <section ref={dialogRef} className="ss-dialog" role="dialog" aria-modal="true" aria-labelledby="ss-title">
        <header className="ss-head">
          <h2 id="ss-title">
            <Glyph name="scroll" /> {t('ui.saves.title')}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="ss-close"
            aria-label={t('ui.saves.close')}
            onClick={onClose}
            data-saves-close
          >
            ×
          </button>
        </header>

        <ul className="ss-list">
          {STANDARD_SAVE_SLOTS.map((slot) => {
            const meta = bySlot.get(slot);
            const occupied = Boolean(meta);
            const canSaveHere = mode === 'manage' && slot !== AUTOSAVE_SLOT;
            const confirmingDelete = confirm?.kind === 'delete' && confirm.slot === slot;
            const confirmingOverwrite = confirm?.kind === 'overwrite' && confirm.slot === slot;
            return (
              <li
                key={slot}
                className={`ss-slot ${occupied ? 'ss-slot--filled' : 'ss-slot--empty'}`}
                data-save-slot-row={slot}
                data-occupied={occupied ? '1' : '0'}
              >
                <div className="ss-slot__body">
                  <div className="ss-slot__top">
                    <strong className="ss-slot__name">{slotTitle(slot)}</strong>
                    {meta ? <span className="ss-slot__chapter">{saveChapterLabel(meta, t)}</span> : null}
                  </div>
                  {meta ? (
                    <>
                      <div className="ss-slot__meta">{formatSaveDetail(meta, lang, t)}</div>
                      {meta.partyNames.length > 0 ? (
                        <div className="ss-slot__party">{meta.partyNames.join(', ')}</div>
                      ) : null}
                    </>
                  ) : (
                    <div className="ss-slot__empty">{t('ui.saves.empty')}</div>
                  )}
                </div>

                <div className="ss-slot__actions">
                  {confirmingDelete ? (
                    <>
                      <button
                        type="button"
                        className="ss-btn ss-btn--danger"
                        data-confirm-delete-slot={slot}
                        onClick={() => handleDelete(slot)}
                      >
                        {t('ui.saves.deleteConfirm')}
                      </button>
                      <button
                        type="button"
                        className="ss-btn ss-btn--ghost"
                        aria-label={t('ui.saves.cancel')}
                        data-cancel-confirm
                        onClick={() => setConfirm(null)}
                      >
                        ×
                      </button>
                    </>
                  ) : confirmingOverwrite ? (
                    <>
                      <button
                        type="button"
                        className="ss-btn ss-btn--danger"
                        data-confirm-overwrite-slot={slot}
                        onClick={() => performSave(slot)}
                      >
                        {t('ui.saves.overwriteConfirm')}
                      </button>
                      <button
                        type="button"
                        className="ss-btn ss-btn--ghost"
                        aria-label={t('ui.saves.cancel')}
                        data-cancel-confirm
                        onClick={() => setConfirm(null)}
                      >
                        ×
                      </button>
                    </>
                  ) : (
                    <>
                      {canSaveHere ? (
                        <button
                          type="button"
                          className="ss-btn ss-btn--save"
                          data-save-slot={slot}
                          onClick={() => handleSaveClick(slot)}
                        >
                          {t('ui.saves.save')}
                        </button>
                      ) : null}
                      {occupied ? (
                        <>
                          <button
                            type="button"
                            className="ss-btn ss-btn--primary"
                            data-load-slot={slot}
                            onClick={() => handleLoad(slot)}
                          >
                            {t('ui.saves.load')}
                          </button>
                          <button
                            type="button"
                            className="ss-btn ss-btn--ghost"
                            data-export-slot={slot}
                            onClick={() => handleExport(slot)}
                          >
                            {t('ui.saves.export')}
                          </button>
                          <button
                            type="button"
                            className="ss-btn ss-btn--ghost ss-btn--del"
                            data-delete-slot={slot}
                            onClick={() => setConfirm({ kind: 'delete', slot })}
                          >
                            {t('ui.saves.delete')}
                          </button>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {notice && (
          <div className="ss-foot" data-save-warning>
            <span className="ss-status ss-status--err">{notice}</span>
            {onBackup && (
              <button type="button" className="ss-btn" onClick={onBackup}>
                {wt(lang, 'download')}
              </button>
            )}
          </div>
        )}
        <footer className="ss-foot">
          <div className={`ss-status ${status ? `ss-status--${status.tone}` : ''}`} role="status" data-saves-status>
            {status?.text !== notice ? status?.text : ''}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="ss-file"
            tabIndex={-1}
            onChange={(e) => void handleImportFile(e)}
            data-import-save-input
          />
          {confirm?.kind === 'import' ? (
            <>
              <button
                type="button"
                className="ss-btn ss-btn--danger"
                data-confirm-import-overwrite
                onClick={() => commitImport(confirm.record, confirm.targetSlot)}
              >
                {t('ui.saves.importConfirm', { slot: slotTitle(confirm.targetSlot) })}
              </button>
              <button
                type="button"
                className="ss-btn ss-btn--ghost"
                aria-label={t('ui.saves.cancel')}
                data-cancel-confirm
                onClick={() => setConfirm(null)}
              >
                ×
              </button>
            </>
          ) : (
            <button type="button" className="ss-btn" onClick={() => fileInputRef.current?.click()} data-import-save>
              <Glyph name="book" /> {t('ui.saves.import')}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
