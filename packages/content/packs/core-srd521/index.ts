/**
 * Пак `core-srd521` — правила и содержимое SRD 5.2.1 (CC-BY-4.0), публичный.
 * Тексты описаний — свои; ссылка на источник и лицензию — в `source`/`license` каждой записи.
 */
import type { ActionDef } from '@luprodo/rules';
import type { ContentPack } from '../../src/pack';
import { baseActions, classActions, monsterActions } from './actions';
import { backgrounds, classes, lists, species, subclasses } from './classes';
import { creatures, hazards } from './creatures';
import { conditionDefs, features, reactions, resources, scaleTables } from './features';
import { items } from './items';
import en from './loc.en.json';
import ru from './loc.ru.json';
import { A } from './shared';
import { spells } from './spells';
import { statuses } from './statuses';
import { spirits, tierActions, tierCreatures, tierFeatures, tierHazards, tierResources, tierStatuses } from './tierTwo';

export function interventionVariants(ids: readonly string[], additional: ActionDef[] = []) {
  return [...spells, ...tierActions, ...additional]
    .filter((a) => ids.includes(a.id) && a.economy === 'action' && a.spell && a.spell.level <= 5)
    .map(({ id, name, targeting, resolution, outcomes, icon, tags, spell, requires }) => ({
      id,
      name,
      patch: { targeting, resolution, outcomes, icon, tags, spell, requires },
    }));
}
const miracles = interventionVariants(lists.find((l) => l.id === 'clericSpells')?.items ?? []);
export const coreSrd521: ContentPack = {
  id: 'core-srd521',
  records: {
    actions: [
      ...baseActions,
      ...classActions,
      ...spells,
      ...monsterActions,
      ...tierActions,
      A.action('divineIntervention', {
        tags: [],
        economy: 'action',
        costs: [{ res: 'divineIntervention', amount: 1 }],
        targeting: { type: 'self' },
        resolution: { kind: 'auto' },
        outcomes: {},
        ...miracles.find((v) => v.id === 'massCureWounds')?.patch,
        spell: undefined,
        icon: 'divine-intervention',
        variants: miracles,
      }),
    ],
    statuses: [...statuses, ...tierStatuses],
    features: [...features, ...tierFeatures],
    reactions: [
      ...reactions,
      A.reaction('retaliation', {
        icon: 'retaliation',
        prompt: 'ask',
        window: 'afterDamage',
        scope: 'self',
        if: {
          all: [
            { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
            { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 5 } },
          ],
        },
        cost: [{ res: 'reaction', amount: 1 }],
        do: [{ e: 'attack', with: 'main', target: 'attacker' }],
      }),
    ],
    resources: [...resources, ...tierResources],
    classes,
    subclasses,
    species,
    backgrounds,
    props: [A.prop('stonePanel', { breakable: { ac: 15, hp: 180 } })],
    items,
    creatures: [...creatures, ...tierCreatures, ...spirits],
    hazards: [...hazards, ...tierHazards],
    scaleTables: [
      ...scaleTables,
      ...(
        [
          ['cloudkillDice', 5, 8],
          ['insectPlagueDice', 4, 10],
          ['conjureElementalDice', 8, 8],
        ] as const
      ).map(([id, count, sides]) =>
        A.table(
          id,
          Array.from({ length: 5 }, (_, i) => ({ at: 5 + i, value: `${count + i}d${sides}` })),
        ),
      ),
      A.table('indomitableUses', [
        { at: 1, value: 1 },
        { at: 13, value: 2 },
      ]),
    ],
    lists,
    conditionDefs,
  },
  loc: { ru, en },
};
