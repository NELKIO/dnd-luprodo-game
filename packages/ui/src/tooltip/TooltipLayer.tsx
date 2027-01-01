/**
 * Слой тултипов (слот `Tooltip`): закреплённые и живая цепочка. Карточка — `vm.tooltip(ref)`: заголовок с цветом
 * редкости, факты, текст с ключевыми словами, стоимость, причины недоступности, «см. также», источник.
 */
import type { CostVM, TooltipVM } from '@luprodo/game';

type FactNode = TooltipVM['facts'][number]['value'][number];

import {
  type CSSProperties,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useScale, useSessionValue, useUi } from '../context';
import { useT } from '../i18n/useT';
import { bondLabel, summonBond } from '../slots/summonBond';
import type { SlotProps } from '../types';
import { Keyword, Nodes, Txt } from './RichText';
import type { Anchor, TipEntry } from './store';
import { TipLevelContext, TipStoreContext } from './useTip';

const COST_GLYPH: Record<CostVM['kind'], GlyphName> = {
  action: 'action',
  bonus: 'bonus',
  reaction: 'reaction',
  movement: 'movement',
  spellSlot: 'reaction',
  resource: 'die',
  item: 'potion',
};

function ruPlural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n)) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function formatDurationNodes(nodes: readonly FactNode[], t: ReturnType<typeof useT>): FactNode[] {
  if (t.lang !== 'ru') return [...nodes];
  return nodes.map((n) => {
    if (n.t !== 'text' || typeof n.text === 'string' || !('key' in n.text)) return n;
    const rawN = Number(n.text.params?.n);
    if (!Number.isFinite(rawN)) return n;
    if (n.text.key === 'ui.duration.minutes')
      return { t: 'text', text: { text: `${rawN} ${ruPlural(rawN, 'минута', 'минуты', 'минут')}` } };
    if (n.text.key === 'ui.duration.hours')
      return { t: 'text', text: { text: `${rawN} ${ruPlural(rawN, 'час', 'часа', 'часов')}` } };
    if (n.text.key === 'ui.duration.rounds') {
      return { t: 'text', text: { text: `${rawN} ${ruPlural(rawN, 'раунд', 'раунда', 'раундов')}` } };
    }
    return n;
  });
}

function renderFactRow(f: TooltipVM['facts'][number], index: number, t: ReturnType<typeof useT>) {
  const labelText = t(f.label).trim();
  const valueNodes = formatDurationNodes(f.value, t);
  const first = valueNodes[0];
  const isDupConcentration =
    valueNodes.length === 1 &&
    first?.t === 'link' &&
    ((first.ref.kind === 'rule' && first.ref.id === 'concentration') ||
      t(first.text).trim().toLowerCase() === labelText.toLowerCase());
  if (isDupConcentration) {
    return (
      <div key={index} className="lp-tip__fact lp-tip__fact--solo">
        <dt>
          <Nodes nodes={valueNodes} />
        </dt>
      </div>
    );
  }
  const hasRichMulti =
    valueNodes.length >= 2 ||
    (labelText.length > 12 && valueNodes.some((n) => n.t === 'dice' || (n.t === 'text' && t(n.text).length > 10)));
  return (
    <div key={index} className={`lp-tip__fact ${hasRichMulti ? 'is-wide' : ''}`}>
      <dt>{labelText}</dt>
      <dd>
        <Nodes nodes={valueNodes} />
      </dd>
    </div>
  );
}

export function TooltipCard(props: {
  vm: TooltipVM;
  pinned?: boolean;
  onClose?: () => void;
  onExamine?: () => void;
  nested?: boolean;
  bond?: ReturnType<typeof summonBond>;
}) {
  const t = useT();
  const vm = props.vm;
  const rarity = vm.rarity ? ({ '--rarity': `var(--rarity-${vm.rarity})` } as CSSProperties) : undefined;
  const seeAlso = vm.keywords.filter((k) => k.kind === 'rule');
  return (
    <div className={`lp-tip__card ${vm.rarity ? `rarity-${vm.rarity}` : ''}`} style={rarity}>
      <header className="lp-tip__head">
        {vm.ref.kind === 'entity' ? (
          <PortraitImg portrait={vm.icon} name={t(vm.title)} />
        ) : vm.icon ? (
          <ArtIcon icon={vm.icon} kind={vm.ref.kind === 'status' ? 'status' : undefined} label={t(vm.title)} />
        ) : null}
        <div className="lp-tip__titles">
          <div className="lp-tip__title lp-title">{t(vm.title)}</div>
          {props.bond && <div className="lp-tip__subtitle">{bondLabel(t, props.bond)}</div>}
          {vm.subtitle ? <div className="lp-tip__subtitle">{t(vm.subtitle)}</div> : null}
          {vm.rarity ? <div className="lp-tip__rarity">{t(`ui.inv.rarity.${vm.rarity}`)}</div> : null}
        </div>
        {props.pinned ? (
          <button
            type="button"
            className="lp-btn lp-btn--icon lp-tip__close"
            onClick={props.onClose}
            title={t('ui.common.close')}
          >
            <Glyph name="close" />
          </button>
        ) : null}
      </header>
      {vm.facts.length > 0 ? <dl className="lp-tip__facts">{vm.facts.map((f, i) => renderFactRow(f, i, t))}</dl> : null}
      {vm.body.length > 0 ? (
        <div className="lp-tip__body">
          <Nodes nodes={vm.body} />
        </div>
      ) : null}
      {vm.costs.length > 0 ? (
        <div className="lp-tip__costs">
          {vm.costs.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: стоимость упорядочена
            <span key={i} className={`lp-cost is-${c.kind} ${c.available ? '' : 'is-unavailable'}`}>
              <span className={`lp-pip lp-pip--${c.kind === 'spellSlot' ? 'slot' : c.kind}`}>
                <Glyph name={COST_GLYPH[c.kind]} />
              </span>
              <Txt text={c.label} />
              {c.amount > 1 ? ` ×${c.amount}` : ''}
            </span>
          ))}
        </div>
      ) : null}
      {vm.reasons.length > 0 ? (
        <ul className="lp-tip__reasons">
          {vm.reasons.map((r) => (
            <li key={r.code}>
              <Glyph name="warning" />
              {t(`rules.reason.${r.code}`, r.params)}
            </li>
          ))}
        </ul>
      ) : null}
      {seeAlso.length > 0 ? (
        <div className="lp-tip__seealso">
          <span>{t('ui.tip.seeAlso')}:</span>
          {seeAlso.map((k) => (
            <Keyword key={JSON.stringify(k)} tref={k}>
              {k.kind === 'rule' ? t(`rules.glossary.${k.id}.name`) : ''}
            </Keyword>
          ))}
        </div>
      ) : null}
      {vm.ref.kind === 'entity' && props.onExamine ? (
        <div className="lp-tip__actions">
          <button
            type="button"
            className="lp-btn lp-btn--ghost lp-tip__examine"
            data-tip-examine={vm.ref.id}
            onClick={props.onExamine}
          >
            <Glyph name="search" />
            <span>{t('ui.tip.examine')}</span>
            <kbd className="lp-kbd">V</kbd>
          </button>
        </div>
      ) : null}
      <footer className="lp-tip__foot">
        {vm.source ? <span className="lp-tip__source">{t('ui.tip.source', vm.source)}</span> : null}
        <span className="lp-tip__hint">{props.pinned ? t('ui.tip.pinned') : props.nested ? '' : t('ui.tip.hint')}</span>
      </footer>
    </div>
  );
}

export const TIP_PAD = 8;
export const TIP_GAP = 14;

/**
 * Положение карточки: над/под якорем по центру (HUD), справа от слова (вложенные); не за краем экрана.
 * Если у якоря есть выдвижной ящик (`anchor.drawer`), карточка ставится строго выше ящика с зазором `TIP_GAP`,
 * а при нехватке высоты — сбоку от него, чтобы никогда не перекрывать кнопки кругов/вариантов.
 */
export function placeTooltip(
  anchor: Anchor,
  size: { w: number; h: number },
  view: { w: number; h: number },
  nested: boolean,
): { x: number; y: number } {
  const pad = TIP_PAD;
  let x: number;
  let y: number;
  if (nested) {
    x = anchor.x + anchor.w + 10;
    if (x + size.w > view.w - pad) x = anchor.x - size.w - 10;
    y = anchor.y - 12;
  } else if (anchor.drawer) {
    const avoid = anchor.drawer;
    const aboveY = avoid.y - size.h - TIP_GAP;
    x = anchor.x + anchor.w / 2 - size.w / 2;
    if (aboveY >= pad) {
      y = aboveY;
    } else {
      const rightX = avoid.x + avoid.w + TIP_GAP;
      const leftX = avoid.x - size.w - TIP_GAP;
      const fitsRight = rightX + size.w <= view.w - pad;
      const fitsLeft = leftX >= pad;
      if (fitsRight || fitsLeft) {
        const rightSpace = view.w - (avoid.x + avoid.w) - TIP_GAP - pad;
        const leftSpace = avoid.x - TIP_GAP - pad;
        x = fitsRight && (!fitsLeft || rightSpace >= leftSpace) ? rightX : leftX;
        y = avoid.y + avoid.h - size.h;
      } else {
        y = aboveY;
      }
    }
  } else {
    x = anchor.x + anchor.w / 2 - size.w / 2;
    const above = anchor.y + anchor.h / 2 > view.h / 2;
    y = above ? anchor.y - size.h - TIP_GAP : anchor.y + anchor.h + 10;
    if (above && y < pad) y = anchor.y + anchor.h + 10;
  }
  x = Math.max(pad, Math.min(view.w - size.w - pad, x));
  y = Math.max(pad, Math.min(view.h - size.h - pad, y));
  return { x, y };
}

function TipBox(props: {
  entry: TipEntry;
  level: number;
  pinned: boolean;
  layerRef: RefObject<HTMLDivElement | null>;
}) {
  const { session, setWindows, mobile } = useUi();
  const scale = useScale();
  const store = useContext(TipStoreContext);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const vm = useSessionValue((x) => x.tooltip(props.entry.ref), undefined, [props.entry.ref]);
  const bond = useSessionValue(
    (_, s) => (props.entry.ref.kind === 'entity' ? summonBond(s, props.entry.ref.id) : undefined),
    undefined,
    [props.entry.ref],
  );
  const anchor = props.entry.anchor;
  // biome-ignore lint/correctness/useExhaustiveDependencies: пересчёт по смене якоря и содержимого
  useLayoutEffect(() => {
    const el = ref.current;
    const layer = props.layerRef.current;
    if (!el || !layer || (mobile && props.pinned)) return;
    const lr = layer.getBoundingClientRect();
    const a: Anchor = {
      x: (anchor.x - lr.left) / scale,
      y: (anchor.y - lr.top) / scale,
      w: anchor.w / scale,
      h: anchor.h / scale,
      ...(anchor.drawer
        ? {
            drawer: {
              x: (anchor.drawer.x - lr.left) / scale,
              y: (anchor.drawer.y - lr.top) / scale,
              w: anchor.drawer.w / scale,
              h: anchor.drawer.h / scale,
            },
          }
        : {}),
    };
    const view = { w: lr.width / scale, h: lr.height / scale };
    const placed = placeTooltip(a, { w: el.offsetWidth, h: el.offsetHeight }, view, props.level > 0);
    const party =
      !mobile &&
      !props.pinned &&
      props.level === 0 &&
      layer.closest('.lp-ui')?.querySelector('.lp-party')?.getBoundingClientRect();
    if (
      party &&
      placed.y < (party.bottom - lr.top) / scale &&
      placed.y + el.offsetHeight > (party.top - lr.top) / scale
    ) {
      const right = (party.right - lr.left) / scale + TIP_GAP;
      if (right + el.offsetWidth <= view.w - TIP_PAD) placed.x = Math.max(right, placed.x);
    }
    setPos(placed);
  }, [anchor, scale, props.entry.id, !!vm, mobile, props.pinned]);
  if (!vm) return null;
  return (
    <TipLevelContext.Provider value={props.pinned ? 0 : props.level + 1}>
      <div
        ref={ref}
        className={`lp-tip lp-frame-tip ${props.pinned ? 'is-pinned' : ''} ${props.level > 0 ? 'is-nested' : ''}`}
        style={
          mobile && props.pinned
            ? undefined
            : pos
              ? { left: pos.x, top: pos.y }
              : { left: 0, top: 0, visibility: 'hidden' }
        }
        onPointerEnter={() => !props.pinned && store.enterTip(props.level)}
        onPointerLeave={() => !props.pinned && store.leaveTip(props.level)}
        role="tooltip"
      >
        <TooltipCard
          vm={vm}
          bond={bond}
          pinned={props.pinned}
          nested={props.level > 0}
          onClose={() => store.unpin(props.entry.id)}
          onExamine={
            props.entry.ref.kind === 'entity'
              ? () => {
                  const targetId = props.entry.ref.id;
                  session.input.inspect?.(targetId);
                  setWindows((w) => ({ ...w, sheet: targetId }));
                  store.closeAll();
                }
              : undefined
          }
        />
      </div>
    </TipLevelContext.Provider>
  );
}

export function TooltipLayer(_: SlotProps) {
  const { mobile } = useUi();
  const t = useT();
  const store = useContext(TipStoreContext);
  const snap = useSyncExternalStore(store.subscribe, store.get, store.get);
  const layerRef = useRef<HTMLDivElement>(null);
  return (
    <div className="lp-tips" ref={layerRef}>
      {mobile && snap.pinned.length > 0 && (
        <button
          type="button"
          className="lp-hand-scrim"
          aria-label={t('ui.common.close')}
          onClick={() => store.closeAll()}
        />
      )}
      {snap.pinned.map((e) => (
        <TipBox key={e.id} entry={e} level={0} pinned layerRef={layerRef} />
      ))}
      {snap.live.map((e, i) => (
        <TipBox key={e.id} entry={e} level={i} pinned={false} layerRef={layerRef} />
      ))}
    </div>
  );
}
