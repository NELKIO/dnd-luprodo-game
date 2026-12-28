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
import { capActions, capFeatures, capHazards, capReactions, capResources, capStatuses } from './capstones14';
import capEn from './capstones14.en.json';
import capRu from './capstones14.ru.json';
import { choiceLoc } from './choiceLoc';
import { backgrounds, lists, species, standaloneClasses, subclasses } from './classes';
import { creatures, hazards } from './creatures';
import { curseActions, curseFeatures, curseHazards, curseResources, curseStatuses } from './curses6';
import cursesEn from './curses6.en.json';
import cursesRu from './curses6.ru.json';
import { eighthHazards, eighthSpells, eighthStatuses } from './eighth';
import { eighthLoc } from './eighthLoc';
import { conditionDefs, features, reactions, resources } from './features';
import { fiendActions, fiendCreatures, fiendFeatures, fiendHazards, fiendStatuses } from './fiends6';
import fiendsEn from './fiends6.en.json';
import fiendsRu from './fiends6.ru.json';
import { items } from './items';
import en from './loc.en.json';
import ru from './loc.ru.json';
import masteryEn from './mastery14.en.json';
import masteryRu from './mastery14.ru.json';
import { ninthActions, ninthCreatures, ninthHazards, ninthReactions, ninthSpells, ninthStatuses } from './ninth';
import { ninthLoc } from './ninthLoc';
import { pathActions, pathFeatures, pathResources, pathStatuses } from './paths11';
import pathsEn from './paths11.en.json';
import pathsRu from './paths11.ru.json';
import fifthEn from './qa5.en.json';
import fifthRu from './qa5.ru.json';
import { rogueActions, rogueFeatures, rogueResources, rogueStatuses } from './rogue14';
import rogueEn from './rogue14.en.json';
import rogueRu from './rogue14.ru.json';
import {
  seventhActions,
  seventhCreatures,
  seventhHazards,
  seventhSpells,
  seventhStatuses,
  seventhTables,
} from './seventh';
import { seventhLoc } from './seventhLoc';
import { A } from './shared';
import { spells } from './spells';
import { statuses } from './statuses';
import { highActions, highFeatures, highReactions, highResources, highStatuses } from './tier16';
import { highEn, highRu } from './tier16Loc';
import {
  addBrutalPairs,
  level18Actions,
  level18Features,
  level18Reactions,
  level18Resources,
  level18Statuses,
  level18Tables,
} from './tier18';
import { tier18Loc } from './tier18Loc';
import { level20Actions, level20Features, level20Reactions, level20Statuses } from './tier20';
import { tier20Loc } from './tier20Loc';
import { spirits, tierActions, tierCreatures, tierFeatures, tierHazards, tierResources, tierStatuses } from './tierTwo';

export function interventionVariants(ids: readonly string[], additional: ActionDef[] = []) {
  return [...spells, ...tierActions, ...level20Actions, ...additional]
    .filter((a) => ids.includes(a.id) && a.economy !== 'reaction' && a.spell && a.spell.level <= 5)
    .map(({ id, name, targeting, resolution, outcomes, icon, tags, spell, requires }) => ({
      id,
      name,
      patch: { targeting, resolution, outcomes, icon, tags, spell, requires },
    }));
}
const miracles = interventionVariants(lists.find((l) => l.id === 'clericSpells')?.items ?? []);
const seventhRecords = {
  action: [...seventhSpells, ...seventhActions],
  status: seventhStatuses,
  hazard: seventhHazards,
  creature: seventhCreatures,
};
export const coreSrd521: ContentPack = {
  id: 'core-srd521',
  records: {
    actions: [
      ...baseActions,
      ...classActions.map(addBrutalPairs),
      ...spells,
      ...monsterActions,
      ...tierActions.map((action) =>
        action.id === 'moonlightStep'
          ? {
              ...action,
              variants: [
                A.variant('moonlightStep', 'solo', {}),
                A.variant('moonlightStep', 'companion', {
                  requires: { p: 'hasFeature', who: 'self', feature: 'lunarForm' },
                }),
              ],
            }
          : action,
      ),
      ...pathActions,
      ...blastActions,
      ...capActions,
      ...highActions,
      ...curseActions,
      ...barrierActions,
      ...fiendActions,
      ...seventhRecords.action,
      ...eighthSpells,
      ...ninthSpells,
      ...ninthActions,
      ...level18Actions,
      ...level20Actions,
      ...rogueActions,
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
      ...capStatuses,
      ...highStatuses,
      ...curseStatuses,
      ...barrierStatuses,
      ...fiendStatuses,
      ...seventhStatuses,
      ...eighthStatuses,
      ...ninthStatuses,
      ...level18Statuses,
      ...level20Statuses,
      ...rogueStatuses,
    ],
    features: [
      ...features,
      ...tierFeatures,
      ...pathFeatures,
      ...blastFeatures,
      ...capFeatures,
      ...highFeatures,
      ...level18Features,
      ...level20Features,
      ...curseFeatures,
      ...fiendFeatures,
      ...rogueFeatures,
    ],
    reactions: [
      ...reactions,
      ...blastReactions,
      ...capReactions,
      ...highReactions,
      ...ninthReactions,
      ...level18Reactions,
      ...level20Reactions,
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
    resources: [
      ...resources,
      ...tierResources,
      ...pathResources,
      ...blastResources,
      ...capResources,
      ...highResources,
      ...level18Resources,
      ...curseResources,
      ...rogueResources,
    ],
    classes: standaloneClasses,
    subclasses,
    species,
    backgrounds,
    props: [...barrierProps, A.prop('stonePanel', { breakable: { ac: 15, hp: 180 } })],
    items,
    creatures: [...creatures, ...tierCreatures, ...spirits, ...fiendCreatures, ...seventhCreatures, ...ninthCreatures],
    hazards: [
      ...hazards,
      ...tierHazards,
      ...barrierHazards,
      ...capHazards,
      ...curseHazards,
      ...fiendHazards,
      ...seventhHazards,
      ...eighthHazards,
      ...ninthHazards,
    ],
    scaleTables: [
      ...level18Tables,
      ...barrierTables,
      ...seventhTables,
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
    ],
    lists,
    conditionDefs,
  },
  loc: {
    ru: {
      ...ru,
      ...seventhLoc('ru', seventhRecords),
      ...choiceLoc('ru'),
      ...eighthLoc('ru'),
      ...ninthLoc('ru'),
      ...tier18Loc('ru'),
      ...tier20Loc('ru'),
      ...fifthRu,
      ...pathsRu,
      ...blastsRu,
      ...capRu,
      ...highRu,
      ...barriersRu,
      ...cursesRu,
      ...fiendsRu,
      ...rogueRu,
      ...masteryRu,
    },
    en: {
      ...en,
      ...seventhLoc('en', seventhRecords),
      ...choiceLoc('en'),
      ...eighthLoc('en'),
      ...ninthLoc('en'),
      ...tier18Loc('en'),
      ...tier20Loc('en'),
      ...fifthEn,
      ...pathsEn,
      ...blastsEn,
      ...capEn,
      ...highEn,
      ...barriersEn,
      ...cursesEn,
      ...fiendsEn,
      ...rogueEn,
      ...masteryEn,
    },
  },
};
