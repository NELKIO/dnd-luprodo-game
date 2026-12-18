/**
 * Разметка ключевых слов в переведённых строках (`UiText.rich`): `[[kind:id]]` или `[[kind:id|подпись]]`.
 * `kind`: `action | status | feature | itemDef | resource | reaction | rule`. Подпись по умолчанию — имя записи
 * из контента (`rule` — `rules.glossary.<id>.name`). UI переводит строку, затем разбирает её в узлы тултипа:
 * узлы `link` открывают вложенные тултипы.
 */
import type { ContentBundle } from '@luprodo/rules';
import type { RuleKeyword, TooltipNode, TooltipRef, UiText } from './types';

const TOKEN = /\[\[(action|status|feature|itemDef|resource|reaction|rule):([A-Za-z0-9_.-]+)(?:\|([^\]]+))?\]\]/g;

/** Имя объекта ссылки (ключ локализации). */
export function refName(ref: TooltipRef, content: ContentBundle): UiText {
  const key = (k: string | undefined, fallback: string): UiText => ({ key: k ?? fallback });
  switch (ref.kind) {
    case 'action':
      return key(content.actions[ref.id]?.name, `content.unknown.action.${ref.id}.name`);
    case 'status':
      return key(content.statuses[ref.id]?.name, `content.unknown.status.${ref.id}.name`);
    case 'feature':
      return key(content.features[ref.id]?.name, `content.unknown.feature.${ref.id}.name`);
    case 'itemDef':
      return key(content.items[ref.id]?.name, `content.unknown.item.${ref.id}.name`);
    case 'resource':
      return key(content.resources[ref.id]?.name, `content.unknown.resource.${ref.id}.name`);
    case 'reaction':
      return key(content.reactions[ref.id]?.name, `content.unknown.reaction.${ref.id}.name`);
    case 'rule':
      return { key: `rules.glossary.${ref.id}.name` };
    default:
      return { key: `content.unknown.${ref.kind}.${ref.id}.name` };
  }
}

export function parseRichText(s: string, content: ContentBundle): TooltipNode[] {
  const out: TooltipNode[] = [];
  let last = 0;
  for (const m of s.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: 'text', text: { text: s.slice(last, at) } });
    const kind = m[1] as Exclude<TooltipRef['kind'], 'item' | 'entity' | 'prop'>;
    const id = m[2] as string;
    const ref = (kind === 'rule' ? { kind, id: id as RuleKeyword } : { kind, id }) as TooltipRef;
    out.push({ t: 'link', ref, text: m[3] !== undefined ? { text: m[3] } : refName(ref, content) });
    last = at + m[0].length;
  }
  if (last < s.length) out.push({ t: 'text', text: { text: s.slice(last) } });
  return out;
}
