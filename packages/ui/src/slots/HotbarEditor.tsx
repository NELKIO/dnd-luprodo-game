import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ArtIcon } from '../components/Art';
import { useUi } from '../context';
import { DRAG_THRESHOLD_PX } from '../dnd/dnd';
import { useT } from '../i18n/useT';
import { hasModal } from '../keyboard';
import { HOTKEYS, type Socket } from './hotbarLayout';

interface Drag {
  source: HTMLButtonElement;
  from: Socket;
  pointer: number;
  x: number;
  y: number;
  ghost?: HTMLElement;
  target?: HTMLElement;
}

/** Pointer capture keeps releases over the world out of game input. Move only the ghost, not React state. */
export function HotbarEditor(props: { main: Socket[]; utility: Socket[]; move(from: Socket, to: Socket): void }) {
  const t = useT();
  const { store, mobile } = useUi();
  const [picked, pick] = useState<Socket | null>(null);
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);
  const cells = [...props.main, ...props.utility];

  const cancel = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    ignoreClick.current = true;
    d.target?.classList.remove('is-drop');
    d.source.classList.remove('is-lifted');
    d.ghost?.remove();
    if (d.source.hasPointerCapture(d.pointer)) d.source.releasePointerCapture(d.pointer);
  }, []);

  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || !(drag.current || picked) || hasModal(store.get().windows)) return;
      e.preventDefault();
      cancel();
      pick(null);
    };
    window.addEventListener('keydown', onEscape, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [picked, cancel, store]);

  const hit = (e: PointerEvent<HTMLButtonElement>) => {
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-socket]');
    return target && e.currentTarget.closest('.lp-editor')?.contains(target) ? target : undefined;
  };

  const pointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD_PX) return;
      const ghost = document.createElement('div');
      ghost.className = 'lp-editor__ghost';
      ghost.setAttribute('aria-hidden', 'true');
      const icon = d.source.querySelector('.lp-icon');
      if (icon) {
        const copy = icon.cloneNode(true);
        // cloneNode copies a pixel canvas's attributes, but not its bitmap.
        if (icon instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
          copy.getContext('2d')?.drawImage(icon, 0, 0);
        }
        ghost.append(copy);
      }
      d.source.closest('.lp-editor')?.append(ghost);
      d.ghost = ghost;
      d.source.classList.add('is-lifted');
    }
    const target = hit(e);
    if (target !== d.target) {
      d.target?.classList.remove('is-drop');
      d.target = target;
      if (target !== d.source) target?.classList.add('is-drop');
    }
    const parent = d.ghost.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const scale = rect.width / parent.offsetWidth;
    d.ghost.style.left = `${(e.clientX - rect.left) / scale}px`;
    d.ghost.style.top = `${(e.clientY - rect.top) / scale}px`;
  };

  const pointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.ghost) {
      drag.current = null;
      return;
    }
    const to = cells[Number(hit(e)?.dataset.socket)];
    cancel();
    pick(null);
    if (to) props.move(d.from, to);
  };

  function socket(cell: Socket, i: number) {
    const s = cell.slot;
    const compact = cell.strip === 'utility';
    const key = compact ? undefined : HOTKEYS[i];
    const selected = !!s && picked?.slot?.id === s.id;
    const hint = t(mobile ? 'ui.touch.edit' : picked ? 'ui.bar.pick' : 'ui.bar.move');
    const name = s ? t(s.name) : t('ui.bar.socket', { n: cell.index + 1 });
    return (
      <button
        type="button"
        key={`${cell.strip}:${cell.index}`}
        data-socket={compact ? props.main.length + i : i}
        className={`lp-slot ${s ? '' : 'lp-slot--empty'} ${compact ? 'is-compact' : ''}`}
        aria-label={name}
        aria-pressed={selected}
        aria-description={hint}
        title={`${name} · ${hint}`}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || drag.current) return;
          ignoreClick.current = false;
          if (!s || e.pointerType === 'touch') return;
          const source = e.currentTarget;
          source.setPointerCapture(e.pointerId);
          drag.current = { source, from: cell, pointer: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onClick={(e) => {
          if (e.detail && ignoreClick.current) return;
          if (picked) props.move(picked, cell);
          pick(!picked && s ? cell : null);
        }}
      >
        {s && <ArtIcon key={s.id} icon={s.icon} kind={s.choice.action} label={name} />}
        {s && key && <kbd className="lp-slot__key">{key}</kbd>}
      </button>
    );
  }

  return (
    <div className="lp-editor">
      <div className="lp-hotbar__grid lp-hotbar__primary">{props.main.map(socket)}</div>
      {props.utility.length > 0 && (
        <fieldset className="lp-hotbar__utility" aria-label={t('ui.hud.utilityStrip')}>
          {props.utility.map(socket)}
        </fieldset>
      )}
    </div>
  );
}
