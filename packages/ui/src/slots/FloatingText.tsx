/**
 * Мировой слой поверх 3D-сцены (контракты §8):
 * — Всегда видимые компактные полосы HP над врагами (и союзниками в бою / при ранении), синхронизированные с `shownHp` (`pointer-events: none`).
 * — Пульсирующий золотой маяк фокуса у ног существа при клике по портрету в верхней полосе / отряде (`pointer-events: none`).
 * — Всплывающие числа урона цветом типа, «Крит!», «Промах», лечение; клик по числу урона раскрывает бросок в журнале.
 */
import type { StatusChipVM } from '@luprodo/game';
import type { CSSProperties, ReactNode } from 'react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { damageRollInBatch } from '../adapters/rolls';
import { ArtIcon } from '../components/Art';
import { Glyph } from '../components/Glyph';
import { useHudValue, useScale, useSessionValue, useUi } from '../context';
import type { ContentBundle, EntityId, GameEvent, Vec3 } from '../gameTypes';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';

export const FLOAT_LIFETIME_MS = 1500;
export const FLOAT_MISS_LIFETIME_MS = 1900;
export const FOCUS_BEACON_MS = 2200;
/** Высота полосы HP и чисел урона над точкой существа, м. */
const BAR_HEIGHT = 2.02;
const FLOAT_HEIGHT = 2.38;
const FEET_HEIGHT = 0.08;

interface FloatItem {
  id: number;
  entity: EntityId;
  text: string;
  kind: 'damage' | 'heal' | 'miss' | 'info';
  type?: string;
  crit?: boolean;
  note?: string;
  tone?: 'success' | 'failure' | 'reaction';
  rollId?: string;
  durationMs?: number;
  stack: number;
}

interface WorldBarVM {
  id: EntityId;
  faction: 'party' | 'hostile' | 'neutral';
  shown: number;
  max: number;
  temp: number;
  bloodied: boolean;
  downed: boolean;
  concentrating: boolean;
  statuses: StatusChipVM[];
  inspected: boolean;
  hoverOnly: boolean;
  height: number;
}

/** Числа из пакета событий (чистая функция — тестируется отдельно). */
export function floatsFromEvents(
  events: readonly GameEvent[],
  t: ReturnType<typeof useT>,
  content?: ContentBundle,
): Omit<FloatItem, 'id' | 'stack'>[] {
  const out: Omit<FloatItem, 'id' | 'stack'>[] = [];
  const restartedConc = new Map<EntityId, number>();
  const finalRoll = new Map<string, GameEvent>();
  const latestSave = new Map<EntityId, string>();
  const resisted = new Set<string>();
  for (const ev of events) {
    if (ev.t === 'concentration' && ev.op === 'start') restartedConc.set(ev.who, ev.seq);
    if (ev.t === 'roll') {
      finalRoll.set(ev.roll.id, ev);
      if (ev.roll.kind === 'save') latestSave.set(ev.roll.who, ev.roll.id);
    } else if (ev.t === 'resource' && ev.res === 'legendaryResistance' && ev.delta < 0) {
      const id = latestSave.get(ev.who);
      if (id) resisted.add(id);
      latestSave.delete(ev.who);
    }
  }
  events.forEach((e, i) => {
    if (e.t === 'roll' && finalRoll.get(e.roll.id) !== e) return;
    if (e.t === 'damage') {
      const roll = damageRollInBatch(events, i);
      if (e.resisted === 'immune') {
        out.push({
          entity: e.target,
          text: t('ui.float.immune'),
          kind: 'info',
          type: e.type,
          ...(roll ? { rollId: roll.id } : {}),
        });
        return;
      }
      const note = [
        e.crit && t('ui.float.crit'),
        e.resisted === 'resist' && t('ui.float.resisted'),
        e.resisted === 'vulnerable' && t('ui.float.vulnerable'),
      ]
        .filter(Boolean)
        .join(' · ');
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
    } else if (
      e.t === 'roll' &&
      e.roll.kind === 'attack' &&
      e.roll.against &&
      (e.roll.outcome === 'failure' || e.roll.outcome === 'critFailure')
    ) {
      const fumble = e.roll.outcome === 'critFailure';
      out.push({
        entity: e.roll.against,
        text: t(fumble ? 'ui.float.critFailure' : 'ui.float.miss'),
        kind: 'miss',
        ...(fumble ? { crit: true } : {}),
        durationMs: FLOAT_MISS_LIFETIME_MS,
        rollId: e.roll.id,
      });
    } else if (e.t === 'roll' && e.roll.kind === 'save') {
      const ok = e.roll.outcome === 'success' || e.roll.outcome === 'critSuccess';
      const legendary = !ok && resisted.has(e.roll.id);
      out.push({
        entity: e.roll.who,
        text: t(legendary ? 'ui.float.legendaryResistance' : `ui.float.save.${ok ? 'success' : 'failure'}`),
        tone: legendary ? 'reaction' : ok ? 'success' : 'failure',
        kind: 'info',
        rollId: e.roll.id,
      });
    } else if (e.t === 'reactionUsed') {
      const def = content?.reactions?.[e.reaction];
      const name = def ? t(def.name) : t('ui.reaction.title');
      out.push({
        entity: e.who,
        text: t('ui.float.reaction', { name }),
        tone: 'reaction',
        kind: 'info',
      });
    } else if (
      e.t === 'roll' &&
      e.roll.kind === 'concentration' &&
      (e.roll.outcome === 'success' || e.roll.outcome === 'critSuccess')
    ) {
      out.push({
        entity: e.roll.who,
        text: t('ui.float.concentrationHeld'),
        kind: 'info',
        tone: 'success',
        rollId: e.roll.id,
      });
    } else if (e.t === 'concentration' && e.op === 'end' && (restartedConc.get(e.who) ?? -1) < e.seq) {
      out.push({
        entity: e.who,
        text: t('ui.float.concentrationLost'),
        tone: 'failure',
        kind: 'info',
      });
    }
  });
  return out.filter((f) => f.text.trim().length > 0);
}

function entityBarHeight(entity: { size?: string } | undefined): number {
  const sz = entity?.size;
  if (sz === 'large') return 2.65;
  if (sz === 'huge' || sz === 'gargantuan') return 3.2;
  if (sz === 'small') return 1.68;
  return BAR_HEIGHT;
}

interface AnchorNode {
  el: HTMLElement;
  entity: EntityId;
  yOff: number;
  clampTop?: number;
  translate3d?: boolean;
  lastX?: number;
  lastY?: number;
  lastVis?: 'visible' | 'hidden';
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;

export function syncAnchorNode(
  entry: AnchorNode,
  screen: { x: number; y: number; visible: boolean } | null,
  scale: number,
): boolean {
  if (!screen) {
    if (entry.lastVis === 'hidden') return false;
    entry.el.style.visibility = 'hidden';
    entry.lastVis = 'hidden';
    return true;
  }
  const x = roundHalf(screen.x / scale);
  const rawY = roundHalf(screen.y / scale);
  const y = entry.clampTop !== undefined ? Math.max(entry.clampTop, rawY) : rawY;
  const vis: 'visible' | 'hidden' = screen.visible ? 'visible' : 'hidden';
  let changed = false;
  if (entry.lastX !== x || entry.lastY !== y) {
    entry.el.style.transform = entry.translate3d ? `translate3d(${x}px, ${y}px, 0)` : `translate(${x}px, ${y}px)`;
    entry.lastX = x;
    entry.lastY = y;
    changed = true;
  }
  if (entry.lastVis !== vis) {
    entry.el.style.visibility = vis;
    entry.lastVis = vis;
    changed = true;
  }
  return changed;
}

type AnchorMap = Map<HTMLElement, AnchorNode>;

// Register once per mounted anchor. The frame loop exclusively owns position
// and visibility, including the dirty-check state across content changes.
function Anchor({
  nodes,
  entity,
  yOff,
  clampTop,
  children,
}: {
  nodes: AnchorMap;
  entity: EntityId;
  yOff: number;
  clampTop?: number;
  children: ReactNode;
}) {
  const { session, worldToScreen } = useUi();
  const scale = useScale();
  const bind = useCallback(
    (el: HTMLSpanElement | null) => {
      if (!el || !worldToScreen) return;
      const node: AnchorNode = { el, entity, yOff, translate3d: true, ...(clampTop !== undefined ? { clampTop } : {}) };
      nodes.set(el, node);
      const p = session.live.get(entity)?.pos ?? session.getState().entities[entity]?.pos;
      syncAnchorNode(node, p ? worldToScreen({ x: p.x, y: p.y + yOff, z: p.z }) : null, scale);
      return () => {
        nodes.delete(el);
      };
    },
    [nodes, entity, yOff, clampTop, session, scale, worldToScreen],
  );
  return (
    <span
      className={clampTop === undefined ? 'lp-floats__anchor lp-floats__anchor--pass' : 'lp-floats__anchor'}
      ref={bind}
    >
      {children}
    </span>
  );
}

const WorldBar = memo(function WorldBar({
  b,
  nodes,
  isFocused,
}: {
  b: WorldBarVM;
  nodes: AnchorMap;
  isFocused: boolean;
}) {
  const t = useT();
  const isHovered = useSessionValue((_, s) => s.input.hover?.entity === b.id, undefined, [b.id]);
  if (b.hoverOnly && !isHovered) return null;
  const pct = b.max > 0 ? Math.max(0, Math.min(100, (b.shown / b.max) * 100)) : 0;
  const tempPct = b.max > 0 && b.temp > 0 ? Math.max(0, Math.min(100, (b.temp / b.max) * 100)) : 0;
  const showNums = b.inspected || isHovered || isFocused || b.shown < b.max;
  const cls = [
    'lp-worldbar',
    `is-${b.faction}`,
    b.bloodied ? 'is-bloodied' : '',
    b.downed ? 'is-downed' : '',
    b.inspected ? 'is-inspected' : '',
    isHovered ? 'is-hovered' : '',
    isFocused ? 'is-focused' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Anchor nodes={nodes} entity={b.id} yOff={b.height}>
      <span
        className={cls}
        data-world-hp={b.id}
        style={{ '--wb-pct': `${pct}%`, '--wb-temp': `${tempPct}%` } as CSSProperties}
      >
        {(b.concentrating || b.statuses.length > 0) && (
          <span className="lp-worldbar__marks">
            {b.concentrating && <Glyph name="concentration" />}
            {b.statuses.map((st) => (
              <ArtIcon key={st.instanceId} icon={st.icon} kind={st.statusId} label={t(st.name)} />
            ))}
          </span>
        )}
        <span className="lp-worldbar__track">
          <span className="lp-worldbar__trail" />
          <span className="lp-worldbar__fill" />
          {b.temp > 0 ? <span className="lp-worldbar__temp" /> : null}
        </span>
        {showNums ? (
          <span className="lp-worldbar__num lp-num">
            {b.shown}/{b.max}
          </span>
        ) : null}
      </span>
    </Anchor>
  );
});

export function FloatingText(_: SlotProps) {
  const { session, worldToScreen, onRenderedFrame, setFocusRoll, setWindows } = useUi();
  const scale = useScale();
  const t = useT();
  const [items, setItems] = useState<FloatItem[]>([]);
  const [pulseFocus, setPulseFocus] = useState<{ entity: EntityId; seq: number } | null>(null);
  const [nodes] = useState<AnchorMap>(() => new Map());
  const tRef = useRef(t);
  tRef.current = t;
  const seq = useRef(0);
  const pulseSeq = useRef(0);

  // Живой список полос HP (все враги + союзники в бою или при ранении/осмотре).
  const worldState = useHudValue((vm, s) => {
    const st = s.getState();
    const inCombat = st.mode === 'combat';
    const snap = s.input.snapshot();
    const inspected = snap.inspected;
    const bars: WorldBarVM[] = [];
    for (const c of Object.values(st.entities)) {
      const p = vm.portrait(c.id);
      if (
        !p ||
        p.life === 'dead' ||
        p.banished ||
        (p.faction === 'hostile' && c.statuses.some((status) => status.statusId === 'hidden'))
      )
        continue;
      const isEnemy = p.faction !== 'party';
      const isInspected = inspected === c.id;
      const injured = p.hp.shown < p.hp.max || p.hp.temp > 0 || p.life === 'downed';
      const hoverOnly = !isEnemy && !inCombat && !injured && !isInspected;
      bars.push({
        id: c.id,
        faction: p.faction,
        shown: p.hp.shown,
        max: p.hp.max,
        temp: p.hp.temp,
        bloodied: p.bloodied,
        downed: p.life === 'downed',
        concentrating: Boolean(p.concentration),
        statuses: p.statuses.filter((st) => st.polarity === 'debuff').slice(0, 3),
        inspected: isInspected,
        hoverOnly,
        height: entityBarHeight(c as { size?: string }),
      });
    }
    return { bars, inspected };
  });

  // Подписка на пакеты подачи (всплывающие числа урона и промахи — в момент контакта `phase === 'impact'`).
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = session.presentation.subscribe((p) => {
      if (p.phase !== 'impact') return;
      const batch = floatsFromEvents(p.events, tRef.current, session.content);
      const multi = new Set(batch.map((f) => f.entity)).size > 1;
      const fresh = batch.map((f) => {
        const name = multi ? session.vm.portrait(f.entity)?.name : undefined;
        return { ...f, text: name ? `${tRef.current(name).split(/[, ]/)[0]}: ${f.text}` : f.text, id: ++seq.current };
      });
      // An afterRoll reaction can replace a result in a later presentation packet.
      const revised = new Set(p.events.flatMap((e) => (e.t === 'roll' ? [e.roll.id] : [])));
      if (!fresh.length && !revised.size) return;
      setItems((cur) => {
        const next = cur.filter((f) => !f.rollId || !revised.has(f.rollId) || f.kind === 'damage');
        const counts = new Map<EntityId, number>();
        for (const f of next) counts.set(f.entity, Math.max(counts.get(f.entity) ?? 0, f.stack + 1));
        for (const f of fresh) {
          const stack = counts.get(f.entity) ?? 0;
          next.push({ ...f, stack });
          counts.set(f.entity, stack + 1);
        }
        return next;
      });
      const byDur = new Map<number, Set<number>>();
      for (const f of fresh) {
        const ms = f.durationMs ?? FLOAT_LIFETIME_MS;
        let ids = byDur.get(ms);
        if (!ids) {
          ids = new Set<number>();
          byDur.set(ms, ids);
        }
        ids.add(f.id);
      }
      for (const [ms, ids] of byDur) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          setItems((cur) => cur.filter((x) => !ids.has(x.id)));
        }, ms);
        timers.add(timer);
      }
    });
    return () => {
      off();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [session]);

  // Пульсирующий маяк фокуса при намерении `focus` (клик по портрету в верхней полосе / отряде).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = session.input.onIntent((intent) => {
      if (intent.t !== 'focus' || !intent.entity) return;
      const nextSeq = ++pulseSeq.current;
      setPulseFocus({ entity: intent.entity, seq: nextSeq });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setPulseFocus((cur) => (cur?.seq === nextSeq ? null : cur));
      }, FOCUS_BEACON_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [session]);

  // Привязка к юнитам с dirty-check: пишем DOM только когда позиция (0.5px) или видимость изменились,
  // и приостанавливаем rAF при скрытой вкладке.
  useEffect(() => {
    if (!worldToScreen) return;
    let raf = 0;
    let active = true;
    const pos = (id: EntityId): Vec3 | undefined => session.live.get(id)?.pos ?? session.getState().entities[id]?.pos;
    const poses = new Map<EntityId, Vec3 | undefined>();
    const frame = () => {
      raf = 0;
      if (!active) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (nodes.size > 0) {
        poses.clear();
        for (const entry of nodes.values()) {
          if (!poses.has(entry.entity)) poses.set(entry.entity, pos(entry.entity));
          const p = poses.get(entry.entity);
          if (!p) {
            syncAnchorNode(entry, null, scale);
            continue;
          }
          const s = worldToScreen({ x: p.x, y: p.y + entry.yOff, z: p.z });
          syncAnchorNode(entry, s, scale);
        }
      }
      if (!onRenderedFrame) raf = requestAnimationFrame(frame);
    };
    // Совмещаем проекцию с уже отрисованной камерой. Отдельный rAF — только для запасных рендереров.
    if (onRenderedFrame) {
      frame();
      const off = onRenderedFrame(frame);
      return () => {
        active = false;
        off();
      };
    }
    const startLoop = () => {
      if (!active || raf !== 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      raf = requestAnimationFrame(frame);
    };
    const onVisChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        if (raf !== 0) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else {
        startLoop();
      }
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisChange);
    startLoop();
    return () => {
      active = false;
      if (raf !== 0) cancelAnimationFrame(raf);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [worldToScreen, onRenderedFrame, scale, session, nodes]);

  if (!worldToScreen) return null;

  const beaconEntity = pulseFocus?.entity ?? worldState.inspected;
  const beaconPulsing = !!pulseFocus && pulseFocus.entity === beaconEntity;
  const beaconLife = beaconEntity ? session.vm.portrait(beaconEntity)?.life : undefined;

  return (
    <div className="lp-floats" aria-hidden>
      {beaconEntity && beaconLife !== 'dead' ? (
        <Anchor
          key={`beacon-${beaconEntity}-${beaconPulsing ? pulseFocus.seq : 'steady'}`}
          nodes={nodes}
          entity={beaconEntity}
          yOff={FEET_HEIGHT}
        >
          <span
            className={`lp-focus-beacon ${beaconPulsing ? 'is-pulsing' : 'is-steady'}`}
            data-focus-beacon={beaconEntity}
          />
        </Anchor>
      ) : null}

      {worldState.bars.map((b) => (
        <WorldBar key={b.id} b={b} nodes={nodes} isFocused={pulseFocus?.entity === b.id} />
      ))}

      {items.map((it) => (
        <Anchor key={it.id} nodes={nodes} entity={it.entity} yOff={FLOAT_HEIGHT} clampTop={64}>
          <button
            type="button"
            tabIndex={-1}
            className={`lp-float is-${it.kind} ${it.tone ? `is-${it.tone}` : ''} ${it.crit ? 'is-crit' : ''}`}
            style={
              {
                '--float-stack': it.stack,
                ...(it.durationMs ? { '--float-dur': `${Math.max(400, it.durationMs - 100)}ms` } : {}),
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
        </Anchor>
      ))}
    </div>
  );
}
