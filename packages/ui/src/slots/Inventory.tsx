/**
 * Инвентарь (I): кукла экипировки вокруг стенди персонажа, сумка, открытый контейнер (лут), золото и вес.
 * Drag & drop своими силами (`dnd/dnd.ts`): на ячейку куклы — надеть, в сумку — снять или взять из сундука,
 * на портрет — передать. Двойной клик — то же без перетаскивания. Сравнение КД у предмета из сундука.
 */
import type { ContainerRef, InventoryVM, ItemVM } from '@luprodo/game';
import { type CSSProperties, createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Btn, SectionTitle, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { type DragItem, type DropTarget, useDraggable, useDropTarget } from '../dnd/dnd';
import type { Command, EquipSlot } from '../gameTypes';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

const LEFT: EquipSlot[] = ['head', 'cloak', 'body', 'hands', 'feet'];
const RIGHT: EquipSlot[] = ['neck', 'ring1', 'ring2'];
const BOTTOM: EquipSlot[] = ['mainHand', 'offHand', 'ranged'];
const BAG_CELLS = 24;

function dragItemOf(item: ItemVM, label: string, from: DragItem['from']): DragItem {
  return {
    itemId: item.id,
    icon: item.icon,
    kind: item.kind,
    rarity: item.rarity,
    label,
    slots: item.slots,
    canEquip: item.canEquip,
    from,
  };
}

/** Команды «положить предмет сюда» (чистая функция — тестируется отдельно). */
export function commandsForDrop(item: DragItem, owner: string, to: { slot: EquipSlot } | 'bag'): Command[] {
  const fromContainer = 'container' in item.from ? item.from.container : null;
  const source = fromContainer
    ? 'prop' in fromContainer
      ? { prop: fromContainer.prop }
      : fromContainer.entity
    : 'owner' in item.from && item.from.owner !== owner
      ? item.from.owner
      : null;
  const take: Command[] = source ? [{ t: 'transferItem', itemId: item.itemId, from: source, to: owner }] : [];
  const equippedIn = !fromContainer && 'owner' in item.from ? item.from.equipped : undefined;
  if (to === 'bag') {
    if (equippedIn) return [{ t: 'unequip', actor: owner, slot: equippedIn }];
    return take;
  }
  if (equippedIn === to.slot) return [];
  return [
    ...take,
    ...(equippedIn ? [{ t: 'unequip', actor: owner, slot: equippedIn } as Command] : []),
    { t: 'equip', actor: owner, itemId: item.itemId, slot: to.slot },
  ];
}

// На узком экране цель переноса может быть за пределами прокрутки. Выбор хранит только id:
// доступные операции, слот и владелец всегда вычисляются из актуальной модели.
const ItemSelection = createContext<{ selected: string | null; pick(id: string): void } | null>(null);

function MobileInventory({ inv, children }: { inv: InventoryVM; children: ReactNode }) {
  const [selected, setSelected] = useState<string | null>(null);
  const owner = inv.ownerId;
  const loot = inv.container?.items.find((it) => it.id === selected);
  const item =
    loot ?? inv.bag.find((it) => it.id === selected) ?? inv.equipment.find((e) => e.item?.id === selected)?.item;
  const pick = (id: string) => setSelected(id === selected ? null : id);
  return (
    <ItemSelection.Provider value={{ selected, pick }}>
      {children}
      {item ? (
        <ItemActions
          key={item.id}
          inv={inv}
          item={item}
          from={
            loot && inv.container
              ? { container: inv.container.ref }
              : { owner, ...(item.equippedIn ? { equipped: item.equippedIn } : {}) }
          }
          close={() => setSelected(null)}
        />
      ) : null}
    </ItemSelection.Provider>
  );
}

function ItemActions({
  inv,
  item,
  from,
  close,
}: {
  inv: InventoryVM;
  item: ItemVM;
  from: DragItem['from'];
  close(): void;
}) {
  const { send } = useUi();
  const t = useT();
  const [giving, setGiving] = useState(false);
  const loot = 'container' in from;
  const targets = inv.party.filter((m) => m.id !== inv.ownerId);
  const move = (to: 'bag' | { slot: EquipSlot }, recipient?: string) => {
    const source = recipient && !loot ? { owner: inv.ownerId } : from;
    for (const cmd of commandsForDrop(dragItemOf(item, '', source), recipient ?? inv.ownerId, to)) {
      if (!send(cmd)) return;
    }
    close();
  };
  return (
    <div className="lp-item-actions">
      <div className="lp-item-actions__head">
        <b>{t(item.name)}</b>
        <Btn variant="icon" title={t('ui.common.close')} onClick={close}>
          <Glyph name="close" />
        </Btn>
      </div>
      <div className="lp-item-actions__buttons">
        {giving ? (
          <>
            <Btn variant="ghost" onClick={() => setGiving(false)}>
              {t('ui.common.back')}
            </Btn>
            {targets.map((m) => (
              <button key={m.id} type="button" className="lp-btn" onClick={() => move('bag', m.id)}>
                <span className="lp-portrait-frame">
                  <PortraitImg portrait={m.portrait} name={t(m.name)} />
                </span>
                {t(m.name)}
              </button>
            ))}
          </>
        ) : (
          <>
            {loot || item.equippedIn ? (
              <Btn variant="primary" onClick={() => move('bag')}>
                {t(loot ? 'ui.inv.take' : 'ui.inv.unequip')}
              </Btn>
            ) : null}
            {item.canEquip ? (
              item.slots.map((slot) =>
                slot === item.equippedIn ? null : (
                  <Btn
                    key={slot}
                    variant={loot || item.equippedIn ? 'ghost' : 'primary'}
                    onClick={() => move({ slot })}
                  >
                    {t('ui.inv.equip')}
                    {item.slots.length > 1 ? ` · ${t(`ui.inv.slot.${slot}`)}` : ''}
                    {slot === 'ring1' || slot === 'ring2' ? ` ${slot.slice(-1)}` : ''}
                  </Btn>
                ),
              )
            ) : item.slots.length && !item.equippedIn ? (
              <Btn disabled>{t('ui.inv.cannotEquip')}</Btn>
            ) : null}
            {targets.length ? <Btn onClick={() => setGiving(true)}>{t('ui.inv.give')}</Btn> : null}
          </>
        )}
      </div>
    </div>
  );
}

function ItemCell(props: { item: ItemVM; from: DragItem['from']; onActivate(): void; compare?: boolean }) {
  const t = useT();
  const item = props.item;
  const label = t(item.name);
  const selection = useContext(ItemSelection);
  const drag = useDraggable(selection ? null : dragItemOf(item, label, props.from));
  const tip = useTip(item.tooltip);
  const cmp = props.compare ? item.compare?.ac : undefined;
  return (
    <button
      type="button"
      className={`lp-item rarity-${item.rarity} ${item.canEquip ? '' : 'is-noequip'}`}
      style={{ '--rarity': `var(--rarity-${item.rarity})` } as CSSProperties}
      aria-pressed={selection ? selection.selected === item.id : undefined}
      onClick={selection ? () => selection.pick(item.id) : undefined}
      onDoubleClick={selection ? undefined : props.onActivate}
      aria-label={label}
      {...drag}
      {...tip}
    >
      <ArtIcon icon={item.icon} kind={item.kind} label={label} />
      {item.charges !== undefined ? <span className="lp-item__count">{item.charges}</span> : null}
      {cmp ? (
        <span className={`lp-item__cmp ${cmp > 0 ? 'is-up' : 'is-down'}`}>
          {t('ui.inv.compare', { delta: t.signed(cmp) })}
        </span>
      ) : null}
    </button>
  );
}

function EquipCell(props: { inv: InventoryVM; slot: EquipSlot }) {
  const { send } = useUi();
  const t = useT();
  const entry = props.inv.equipment.find((e) => e.slot === props.slot);
  const owner = props.inv.ownerId;
  const target = useMemo<DropTarget>(
    () => ({
      accept: (it) => it.slots.includes(props.slot) && it.canEquip,
      drop: (it) => {
        for (const c of commandsForDrop(it, owner, { slot: props.slot })) if (!send(c)) break;
      },
    }),
    [owner, props.slot, send],
  );
  const drop = useDropTarget(`equip:${props.slot}`, target);
  return (
    <div className={`lp-equip slot-${props.slot} drop-${drop.state}`} {...drop.attrs}>
      {entry?.item ? (
        <ItemCell
          item={entry.item}
          from={{ owner, equipped: props.slot }}
          onActivate={() => send({ t: 'unequip', actor: owner, slot: props.slot })}
        />
      ) : (
        <span className="lp-equip__empty">
          <ArtIcon kind={props.slot} label={t(`ui.inv.slot.${props.slot}`)} />
        </span>
      )}
      <span className="lp-equip__label">{t(`ui.inv.slot.${props.slot}`)}</span>
    </div>
  );
}

function Bag(props: { inv: InventoryVM }) {
  const { send } = useUi();
  const t = useT();
  const owner = props.inv.ownerId;
  const target = useMemo<DropTarget>(
    () => ({
      accept: (it) => !('owner' in it.from) || it.from.owner !== owner || !!it.from.equipped,
      drop: (it) => {
        for (const c of commandsForDrop(it, owner, 'bag')) if (!send(c)) break;
      },
    }),
    [owner, send],
  );
  const drop = useDropTarget(`bag:${owner}`, target);
  const empty = Math.max(0, BAG_CELLS - props.inv.bag.length);
  return (
    <div className={`lp-bag drop-${drop.state}`} {...drop.attrs}>
      {props.inv.bag.map((it) => (
        <ItemCell
          key={it.id}
          item={it}
          from={{ owner }}
          onActivate={() => {
            const slot = it.slots.find((s) => !props.inv.equipment.find((e) => e.slot === s)?.item) ?? it.slots[0];
            if (slot && it.canEquip) send({ t: 'equip', actor: owner, itemId: it.id, slot });
          }}
        />
      ))}
      {Array.from({ length: empty }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: пустые ячейки без идентичности
        <span key={`e${i}`} className="lp-item lp-item--empty" />
      ))}
      <span className="lp-bag__hint">{props.inv.bag.length === 0 ? t('ui.inv.empty') : null}</span>
    </div>
  );
}

function ContainerPanel(props: { inv: InventoryVM; container: NonNullable<InventoryVM['container']> }) {
  const { send } = useUi();
  const t = useT();
  const c = props.container;
  const owner = props.inv.ownerId;
  const from = { container: c.ref } as const;
  const takeAll = () => {
    for (const it of c.items) {
      const cmds = commandsForDrop(dragItemOf(it, '', from), owner, 'bag');
      for (const cmd of cmds) if (!send(cmd)) return;
    }
  };
  return (
    <div className="lp-container">
      <SectionTitle>
        <Glyph name={c.locked ? 'lock' : 'bag'} /> {t(c.name)}
      </SectionTitle>
      <div className="lp-container__grid">
        {c.items.map((it) => (
          <ItemCell
            key={it.id}
            item={it}
            from={from}
            compare
            onActivate={() => {
              for (const cmd of commandsForDrop(dragItemOf(it, '', from), owner, 'bag')) if (!send(cmd)) break;
            }}
          />
        ))}
        {c.items.length === 0 ? <span className="lp-container__empty">{t('ui.inv.empty')}</span> : null}
      </div>
      <Btn variant="primary" disabled={c.locked || c.items.length === 0} onClick={takeAll}>
        {c.locked ? t('ui.inv.locked') : t('ui.inv.takeAll')}
      </Btn>
    </div>
  );
}

function InvPartyTab(props: {
  id: string;
  portrait?: string | undefined;
  name: string;
  current: boolean;
  onPick(): void;
}) {
  const { send } = useUi();
  const target = useMemo<DropTarget>(
    () => ({
      accept: (it) => !('owner' in it.from) || it.from.owner !== props.id,
      drop: (it) => {
        for (const c of commandsForDrop(
          { ...it, from: 'owner' in it.from ? { owner: it.from.owner } : it.from },
          props.id,
          'bag',
        ))
          if (!send(c)) break;
      },
    }),
    [props.id, send],
  );
  const drop = useDropTarget(`invparty:${props.id}`, target);
  return (
    <button
      type="button"
      className={`lp-partyswitch__btn lp-portrait-frame ${props.current ? 'is-active' : ''} drop-${drop.state}`}
      title={props.name}
      aria-pressed={props.current}
      onClick={props.onPick}
      {...drop.attrs}
    >
      <PortraitImg portrait={props.portrait} name={props.name} />
    </button>
  );
}

function Paperdoll(props: { inv: InventoryVM; portrait?: string | undefined }) {
  const t = useT();
  const name = t(props.inv.name);
  return (
    <div className="lp-doll">
      <div className="lp-doll__col">
        {LEFT.map((s) => (
          <EquipCell key={s} inv={props.inv} slot={s} />
        ))}
      </div>
      <div className="lp-doll__figure lp-portrait-frame">
        <PortraitImg key={props.portrait ?? props.inv.ownerId} portrait={props.portrait} name={name} />
        <span className="lp-doll__ac" title={t('ui.hud.acValue', { n: props.inv.ac })}>
          <Glyph name="shield" />
          <b>{props.inv.ac}</b>
        </span>
      </div>
      <div className="lp-doll__col">
        {RIGHT.map((s) => (
          <EquipCell key={s} inv={props.inv} slot={s} />
        ))}
      </div>
      <div className="lp-doll__row">
        {BOTTOM.map((s) => (
          <EquipCell key={s} inv={props.inv} slot={s} />
        ))}
      </div>
    </div>
  );
}

export function Inventory(_: SlotProps) {
  const { setWindows, mobile } = useUi();
  const t = useT();
  const w = useUiState((x) => x.windows.inventory);
  const inv = useSessionValue((vm) => (w ? vm.inventory(w.owner, w.container) : null), undefined, [
    w?.owner,
    w?.container,
  ]);
  const portrait = useSessionValue((vm) => (inv ? vm.portrait(inv.ownerId)?.portrait : undefined), undefined, [
    inv?.ownerId,
  ]);
  if (!w || !inv) return null;
  const weightPct = `${Math.min(100, (inv.weight.carried / Math.max(1, inv.weight.capacity)) * 100)}%`;
  const pick = (id: string) =>
    setWindows((x) => ({
      ...x,
      inventory: { owner: id, ...(w.container ? { container: w.container as ContainerRef } : {}) },
    }));
  const contents = (
    <div className="lp-inv">
      <div className="lp-inv__doll">
        <SectionTitle>{t('ui.inv.equipment')}</SectionTitle>
        <Paperdoll inv={inv} portrait={portrait} />
      </div>
      <div className="lp-inv__bag">
        <SectionTitle>{t('ui.inv.bag')}</SectionTitle>
        <Bag inv={inv} />
        <div className="lp-inv__foot">
          <span className="lp-inv__gold">
            <Glyph name="coin" />
            {t('ui.inv.gold', { n: inv.gold })}
          </span>
          <span className="lp-inv__weight" style={{ '--w-pct': weightPct } as CSSProperties}>
            <Glyph name="weight" />
            <span className="lp-inv__wbar">
              <span />
            </span>
            {t('ui.inv.weight', { carried: inv.weight.carried, capacity: inv.weight.capacity })}
          </span>
        </div>
        <p className="lp-inv__hint">{t(mobile ? 'ui.inv.tapHint' : 'ui.inv.dropHint')}</p>
      </div>
      {inv.container ? <ContainerPanel inv={inv} container={inv.container} /> : null}
    </div>
  );
  return (
    <div className={`lp-window-wrap lp-window-wrap--inv ${inv.container ? 'has-container' : ''}`}>
      <Window
        className="lp-inv-window"
        title={t('ui.inv.title')}
        subtitle={t(inv.name)}
        onClose={() => setWindows((x) => ({ ...x, inventory: undefined }))}
        actions={
          <div className="lp-partyswitch">
            {inv.party.map((m) => (
              <InvPartyTab
                key={m.id}
                id={m.id}
                portrait={m.portrait}
                name={t(m.name)}
                current={m.id === inv.ownerId}
                onPick={() => pick(m.id)}
              />
            ))}
          </div>
        }
      >
        {mobile ? (
          <MobileInventory key={inv.ownerId} inv={inv}>
            {contents}
          </MobileInventory>
        ) : (
          contents
        )}
      </Window>
    </div>
  );
}
