import type { ContentBundle } from './types/content';

/** Пустой бандл со всеми разделами (основа тестовых фикстур и компилятора контента). */
export function emptyContentBundle(): ContentBundle {
  return {
    actions: {},
    statuses: {},
    features: {},
    reactions: {},
    resources: {},
    classes: {},
    subclasses: {},
    items: {},
    creatures: {},
    hazards: {},
    scaleTables: {},
    lists: {},
    conditionDefs: {},
    dialogues: {},
    maps: {},
    scenarios: {},
    loc: { ru: {}, en: {} },
  };
}
