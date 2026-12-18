/**
 * Пак `core-srd521` — правила и содержимое SRD 5.2.1 (CC-BY-4.0), публичный.
 * Тексты описаний — свои; ссылка на источник и лицензию — в `source`/`license` каждой записи.
 */
import type { ContentPack } from '../../src/pack';
import { baseActions, classActions, monsterActions } from './actions';
import { backgrounds, classes, lists, species, subclasses } from './classes';
import { creatures, hazards } from './creatures';
import { conditionDefs, features, reactions, resources, scaleTables } from './features';
import { items } from './items';
import en from './loc.en.json';
import ru from './loc.ru.json';
import { spells } from './spells';
import { statuses } from './statuses';

export const coreSrd521: ContentPack = {
  id: 'core-srd521',
  records: {
    actions: [...baseActions, ...classActions, ...spells, ...monsterActions],
    statuses,
    features,
    reactions,
    resources,
    classes,
    subclasses,
    species,
    backgrounds,
    items,
    creatures,
    hazards,
    scaleTables,
    lists,
    conditionDefs,
  },
  loc: { ru, en },
};
