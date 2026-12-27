import {
  ATTUNEMENT_LIMIT,
  attunementCount,
  type CharacterDraft,
  MAGIC_ITEM_OPTIONS,
  magicItemError,
  relicActive,
  selectedRelics,
} from '@luprodo/game';
import { Glyph, type GlyphName, type Translate } from '@luprodo/ui';
import { useState } from 'react';
import { appContent } from '../content';
import { creatorLabel as label, relicLabel } from './creatorLabels';

const sigils: Record<string, GlyphName> = {
  weapon: 'sword',
  shield: 'shield',
  armor: 'armor',
  boots: 'wingedBoot',
  wand: 'magicBolt',
  flameTongue: 'searingSmite',
  frostBrand: 'frost',
  starArcBow: 'bow',
  cloakOfProtection: 'cloak',
  amuletOfHealth: 'amulet',
  bracersOfDefense: 'glove',
  beltOfHillGiantStrength: 'fist',
  academyGrimoire: 'book',
  wandOfMagicMissiles: 'magicBolt',
  pearlOfPower: 'sparkles',
  spellScroll: 'scroll',
};

export function RelicForge({
  t,
  draft,
  update,
}: {
  t: Translate;
  draft: CharacterDraft;
  update(fn: (d: CharacterDraft) => CharacterDraft): void;
}) {
  const [search, setSearch] = useState('');
  const [equipped, setEquipped] = useState(false);
  const ids = draft.magicItems ?? [];
  const count = attunementCount(ids);
  const worn = selectedRelics(ids);
  const query = search.trim().toLowerCase();
  const choices = (equipped ? worn : MAGIC_ITEM_OPTIONS)
    .map((item) => ({ item, ...relicLabel(t, item) }))
    .filter(({ item, name, effect }) => `${name} ${effect} ${label(t, item.rarity)}`.toLowerCase().includes(query));
  return (
    <div className="cc-forge">
      <div className="cc-line cc-attune">
        <strong>
          {label(t, 'attuned')} · {count}/{ATTUNEMENT_LIMIT}
        </strong>
        <span aria-hidden>
          {'◆'.repeat(count)}
          {'◇'.repeat(Math.max(0, ATTUNEMENT_LIMIT - count))}
        </span>
      </div>
      {count === ATTUNEMENT_LIMIT && <small role="status">{label(t, 'attunementLimit')}</small>}
      <div className="cc-line">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={label(t, 'seek')}
          placeholder={label(t, 'seek')}
        />
        <button type="button" className="cc-btn" aria-pressed={equipped} onClick={() => setEquipped(!equipped)}>
          {label(t, 'selected')} · {ids.length}
        </button>
      </div>
      <div className="cc-grid cc-relic-grid">
        {!choices.length && <small role="status">{label(t, 'noResults')}</small>}
        {choices.map(({ item, name, effect }) => {
          const selected = ids.includes(item.id);
          const active = relicActive(item, draft, appContent());
          const next = worn
            .filter((other) => (item.family ? other.family !== item.family : other.id !== item.id))
            .map((other) => other.id);
          if (!selected) next.push(item.id);
          return (
            <button
              type="button"
              className="cc-btn cc-card cc-relic"
              key={item.id}
              data-relic={item.id}
              data-rarity={item.rarity}
              aria-pressed={selected}
              disabled={!selected && !!magicItemError(next)}
              onClick={() => update((d) => ({ ...d, magicItems: next }))}
            >
              <b className="cc-card__title">
                <Glyph name={item.healing ? 'potion' : (sigils[item.id] ?? sigils[item.family ?? ''] ?? 'ring')} />{' '}
                {name}
              </b>
              <small>
                {label(t, item.rarity)}
                {item.attunement && ` · ${label(t, 'attunement')}`}
                {item.charges && !item.consumable ? ` · ${label(t, 'charges')}: ${item.charges}` : ''}
              </small>
              <span>{effect}</span>
              {!active && <small className="cc-dormant">{label(t, 'dormant')}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
