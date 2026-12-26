import type { Translate } from '@luprodo/ui';
import { appContent } from '../content';
import { featKey } from './draftOps';

export function featureName(t: Translate, id: string) {
  const styleKey = `ui.creator.style.${id}`;
  const content = appContent();
  const key = content.features[featKey(id) ?? id]?.name ?? content.actions[id]?.name ?? content.reactions[id]?.name;
  return t.has(styleKey) ? t(styleKey) : key ? t(key) : id;
}
export function spellName(t: Translate, id: string) {
  const content = appContent();
  const key = content.actions[id]?.name ?? content.reactions[id]?.name;
  return key ? t(key) : id;
}
export function itemName(t: Translate, id: string | undefined) {
  if (!id) return '';
  const it = appContent().items[id];
  return it ? t(it.name) : id;
}
