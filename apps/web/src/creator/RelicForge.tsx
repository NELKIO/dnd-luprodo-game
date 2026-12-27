import {
  ATTUNEMENT_LIMIT,
  attunementCount,
  type CharacterDraft,
  MAGIC_ITEM_OPTIONS,
  magicItemError,
  relicActive,
  selectedRelics,
} from '@luprodo/game';
import type { Translate } from '@luprodo/ui';
import { appContent } from '../content';
import { creatorLabel as label, relicLabel } from './creatorLabels';

export function RelicForge({
  t,
  draft,
  update,
}: {
  t: Translate;
  draft: CharacterDraft;
  update(fn: (d: CharacterDraft) => CharacterDraft): void;
}) {
  const ids = draft.magicItems ?? [];
  const count = attunementCount(ids);
  return (
    <div className="cc-forge">
      <strong>
        {label(t, 'attuned')} · {count}/{ATTUNEMENT_LIMIT}
      </strong>
      {count === ATTUNEMENT_LIMIT && <small role="status">{label(t, 'attunementLimit')}</small>}
      <div className="cc-relic-grid">
        {MAGIC_ITEM_OPTIONS.map((item) => {
          const selected = ids.includes(item.id);
          const { name, effect } = relicLabel(t, item);
          const active = relicActive(item, draft, appContent());
          const next = selectedRelics(ids)
            .filter((other) => (item.family ? other.family !== item.family : other.id !== item.id))
            .map((other) => other.id);
          if (!selected) next.push(item.id);
          return (
            <button
              type="button"
              className="cc-btn cc-relic"
              key={item.id}
              data-relic={item.id}
              data-rarity={item.rarity}
              aria-pressed={selected}
              disabled={!selected && !!magicItemError(next)}
              onClick={() => update((d) => ({ ...d, magicItems: next }))}
            >
              <b>
                {selected ? '◆' : '◇'} {name}
              </b>
              <small>
                {label(t, item.rarity)}
                {item.attunement && ` · ${label(t, 'attunement')}`}
                {item.charges && !item.consumable ? ` · ${label(t, 'charges')}: ${item.charges}` : ''}
              </small>
              <span>{effect}</span>
              {!active && <small>{label(t, 'dormant')}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
