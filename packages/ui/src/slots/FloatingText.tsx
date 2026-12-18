/**
 * Всплывающие числа над юнитами (контракты §8): урон цветом типа, «Крит!», «Промах», лечение. Привязка —
 * `worldToScreen(live-позиция)` каждый кадр, появление — по старту пакета подачи (синхронно с анимацией, §5.4).
 * Клик по числу урона открывает в журнале бросок, который его вызвал («кость с историей»).
 * Здесь же — «Безмолвный колокол» под ногами того, чей ход.
 */
import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { damageRollInBatch } from '../adapters/rolls';
import { Bell } from '../components/Bits';
import { useScale, useSessionValue, useUi } from '../context';
import type { EntityId, GameEvent, Vec3 } from '../gameTypes';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';

export const FLOAT_LIFETIME_MS = 1500;
/** Высота числа над точкой существа, м. */
const HEAD_HEIGHT = 2.1;

interface FloatItem {
  id: number;
  entity: EntityId;
  text: string;
  kind: 'damage' | 'heal' | 'miss' | 'info';
  type?: string;
  crit?: boolean;
  note?: string;
  rollId?: string;
  stack: number;
}

/** Числа из пакета событий (чистая функция — тестируется отдельно). */
export function floatsFromEvents(
  events: readonly GameEvent[],
  t: ReturnType<typeof useT>,
): Omit<FloatItem, 'id' | 'stack'>[] {
  const out: Omit<FloatItem, 'id' | 'stack'>[] = [];
  events.forEach((e, i) => {
    if (e.t === 'damage') {
      const roll = damageRollInBatch(events, i);
      const note = e.crit
        ? t('ui.float.crit')
        : e.resisted === 'resist'
          ? t('ui.float.resisted')
          : e.resisted === 'immune'
            ? t('ui.float.immune')
            : undefined;
      out.push({
        entity: e.target,
        text: t('ui.float.damage', { n: e.amount }),
        kind: 'damage',
        type: e.type,
        crit: e.crit,
        ...(note ? { note } : {}),
        ...(roll ? { rollId: roll.id } : {}),
      });
    } else if (e.t === 'healed') {
      out.push({ entity: e.target, text: t('ui.float.heal', { n: e.amount }), kind: 'heal' });
    } else if (e.t === 'roll' && e.roll.kind === 'attack' && e.roll.against && e.roll.outcome === 'failure') {
      out.push({ entity: e.roll.against, text: t('ui.float.miss'), kind: 'miss', rollId: e.roll.id });
    } else if (e.t === 'roll' && e.roll.kind === 'save') {
      const ok = e.roll.outcome === 'success' || e.roll.outcome === 'critSuccess';
      out.push({
        entity: e.roll.who,
        text: t(`ui.float.save.${ok ? 'success' : 'failure'}`),
        kind: 'info',
        rollId: e.roll.id,
      });
    }
  });
  return out;
}

export function FloatingText(_: SlotProps) {
  const { session, worldToScreen, setFocusRoll, setWindows } = useUi();
  const scale = useScale();
  const t = useT();
  const [items, setItems] = useState<FloatItem[]>([]);
  const nodes = useRef(new Map<string, HTMLElement>());
  const tRef = useRef(t);
  tRef.current = t;
  const seq = useRef(0);

  useEffect(() => {
    // Таймеры исчезновения чисел снимаются вместе со слотом — без setState после размонтирования.
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = session.presentation.subscribe((p) => {
      if (p.phase !== 'start') return;
      const fresh = floatsFromEvents(p.events, tRef.current).map((f) => ({ ...f, id: ++seq.current }));
      if (fresh.length === 0) return;
      const lastId = seq.current;
      setItems((cur) => {
        const next = [...cur];
        for (const f of fresh) next.push({ ...f, stack: next.filter((x) => x.entity === f.entity).length });
        return next;
      });
      const timer = setTimeout(() => {
        timers.delete(timer);
        setItems((cur) => cur.filter((x) => x.id > lastId));
      }, FLOAT_LIFETIME_MS);
      timers.add(timer);
    });
    return () => {
      off();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [session]);

  const turnActor = useSessionValue((_vm, s) => {
    const state = s.getState();
    return state.mode === 'combat' ? state.combat?.turn.actorId : undefined;
  });

  // Привязка к юнитам каждый кадр (юниты двигаются, камера вращается).
  useEffect(() => {
    if (!worldToScreen) return;
    let raf = 0;
    const pos = (id: EntityId): Vec3 | undefined => session.live.get(id)?.pos ?? session.getState().entities[id]?.pos;
    const frame = () => {
      for (const [key, el] of nodes.current) {
        const [kind, id] = key.split('|') as [string, string];
        const p = pos(id);
        if (!p) continue;
        const s = worldToScreen({ x: p.x, y: p.y + (kind === 'bell' ? 0.02 : HEAD_HEIGHT), z: p.z });
        el.style.transform = `translate(${s.x / scale}px, ${s.y / scale}px)`;
        el.style.visibility = s.visible ? 'visible' : 'hidden';
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [worldToScreen, scale, session]);

  if (!worldToScreen) return null;
  const bind = (key: string) => (el: HTMLElement | null) => {
    if (el) nodes.current.set(key, el);
    else nodes.current.delete(key);
  };
  return (
    <div className="lp-floats" aria-hidden>
      {turnActor ? (
        <span key={`bell-${turnActor}`} className="lp-floats__anchor lp-turnmark" ref={bind(`bell|${turnActor}`)}>
          <Bell className="lp-turnmark__bell" />
        </span>
      ) : null}
      {items.map((it) => (
        <span key={it.id} className="lp-floats__anchor" ref={bind(`float${it.id}|${it.entity}`)}>
          <button
            type="button"
            tabIndex={-1}
            className={`lp-float is-${it.kind} ${it.crit ? 'is-crit' : ''}`}
            style={
              {
                '--float-stack': it.stack,
                ...(it.type ? { '--kw-color': `var(--dmg-${it.type})` } : {}),
              } as CSSProperties
            }
            onClick={() => {
              if (!it.rollId) return;
              setFocusRoll(it.rollId);
              setWindows((w) => ({ ...w, logExpanded: true }));
            }}
          >
            {it.note ? <span className="lp-float__note">{it.note}</span> : null}
            <span className="lp-float__text">{it.text}</span>
          </button>
        </span>
      ))}
    </div>
  );
}
