/**
 * Пак `core-srd521` — правила и содержимое SRD 5.2.1 (CC-BY-4.0), публичный.
 * Тексты описаний — свои; ссылка на источник и лицензию — в `source`/`license` каждой записи.
 */
import type { ActionDef } from '@luprodo/rules';
import type { ContentPack } from '../../src/pack';
import { baseActions, classActions, monsterActions } from './actions';
import { barrierActions, barrierHazards, barrierProps, barrierStatuses, barrierTables } from './barriers6';
import barriersEn from './barriers6.en.json';
import barriersRu from './barriers6.ru.json';
import { blastActions, blastFeatures, blastReactions, blastResources, blastStatuses } from './blasts6';
import blastsEn from './blasts6.en.json';
import blastsRu from './blasts6.ru.json';
import { backgrounds, classes, lists, species, subclasses } from './classes';
import { creatures, hazards } from './creatures';
import { curseActions, curseFeatures, curseHazards, curseResources, curseStatuses } from './curses6';
import cursesEn from './curses6.en.json';
import cursesRu from './curses6.ru.json';
import { conditionDefs, features, reactions, resources, scaleTables } from './features';
import { fiendActions, fiendCreatures, fiendFeatures, fiendHazards, fiendStatuses } from './fiends6';
import fiendsEn from './fiends6.en.json';
import fiendsRu from './fiends6.ru.json';
import { items } from './items';
import en from './loc.en.json';
import ru from './loc.ru.json';
import { pathActions, pathFeatures, pathResources, pathStatuses } from './paths11';
import pathsEn from './paths11.en.json';
import pathsRu from './paths11.ru.json';
import fifthEn from './qa5.en.json';
import fifthRu from './qa5.ru.json';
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
      ...pathActions,
      ...blastActions,
      ...curseActions,
      ...barrierActions,
      ...fiendActions,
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
    statuses: [
      ...statuses,
      ...tierStatuses,
      ...pathStatuses,
      ...blastStatuses,
      ...curseStatuses,
      ...barrierStatuses,
      ...fiendStatuses,
    ],
    features: [...features, ...tierFeatures, ...pathFeatures, ...blastFeatures, ...curseFeatures, ...fiendFeatures],
    reactions: [
      ...reactions,
      ...blastReactions,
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
    resources: [...resources, ...tierResources, ...pathResources, ...blastResources, ...curseResources],
    classes,
    subclasses,
    species,
    backgrounds,
    props: [...barrierProps, A.prop('stonePanel', { breakable: { ac: 15, hp: 180 } })],
    items,
    creatures: [...creatures, ...tierCreatures, ...spirits, ...fiendCreatures],
    hazards: [...hazards, ...tierHazards, ...barrierHazards, ...curseHazards, ...fiendHazards],
    scaleTables: [
      ...scaleTables,
      ...barrierTables,
      ...(
        [
          ['cloudkillDice', 5, 8],
          ['insectPlagueDice', 4, 10],
          ['conjureElementalDice', 8, 8],
          ['elementalRestraintDice', 4, 8],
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
  loc: {
    ru: { ...ru, ...fifthRu, ...pathsRu, ...blastsRu, ...barriersRu, ...cursesRu, ...fiendsRu },
    en: { ...en, ...fifthEn, ...pathsEn, ...blastsEn, ...barriersEn, ...cursesEn, ...fiendsEn },
  },
};
