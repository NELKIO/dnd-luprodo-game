/**
 * Отрисовка текста тултипов: `TooltipNode[]` и `UiText` с разметкой `[[kind:id|подпись]]` (`parseRichText`).
 * Ключевые слова подчёркнуты и открывают вложенные тултипы; кости урона окрашены цветом типа (`--dmg-<type>`).
 */
import { parseRichText, type TooltipNode, type TooltipRef, type UiText } from '@luprodo/game';
import type { CSSProperties, ReactNode } from 'react';
import { useUi } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from './useTip';

function keywordColor(ref: TooltipRef): CSSProperties | undefined {
  if (ref.kind === 'rule' && ref.id.startsWith('damage.'))
    return { '--kw-color': `var(--dmg-${ref.id.slice(7)})` } as CSSProperties;
  return undefined;
}

export function Keyword(props: { tref: TooltipRef; children: ReactNode }) {
  const tip = useTip(props.tref);
  const dmg = props.tref.kind === 'rule' && props.tref.id.startsWith('damage.');
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: ключевое слово открывает тултип и с клавиатуры
    <span className={dmg ? 'lp-kw lp-kw--dmg' : 'lp-kw'} style={keywordColor(props.tref)} tabIndex={0} {...tip}>
      {props.children}
    </span>
  );
}

/** Строка `UiText`; `rich` — с ключевыми словами. */
export function Txt(props: { text: UiText | undefined }) {
  const t = useT();
  const { session } = useUi();
  const text = props.text;
  if (!text) return null;
  const s = t(text);
  if (!('key' in text) || !text.rich) return <>{s}</>;
  return <Nodes nodes={parseRichText(s, session.content)} />;
}

export function Nodes(props: { nodes: TooltipNode[] }) {
  return (
    <>
      {props.nodes.map((n, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: узлы статичны в пределах тултипа
        <Node key={i} node={n} />
      ))}
    </>
  );
}

function Node(props: { node: TooltipNode }) {
  const t = useT();
  const n = props.node;
  switch (n.t) {
    case 'text':
      return <Txt text={n.text} />;
    case 'link':
      return <Keyword tref={n.ref}>{t(n.text)}</Keyword>;
    case 'dice':
      return (
        <span
          className="lp-dice"
          style={n.type ? ({ '--kw-color': `var(--dmg-${n.type})` } as CSSProperties) : undefined}
        >
          {n.dice}
          <small className="lp-dice__avg">{t('ui.tip.avg', { n: n.avg })}</small>
        </span>
      );
    case 'value': {
      const v = n.signed ? t.signed(n.value) : t.num(n.value);
      const s = n.unit === 'm' ? t('ui.common.meters', { m: v }) : n.unit === 'percent' ? t.pct(n.value) : v;
      return <span className="lp-num">{s}</span>;
    }
    case 'para':
      return (
        <p className="lp-para">
          <Nodes nodes={n.children} />
        </p>
      );
    case 'list':
      return (
        <ul className="lp-list">
          {n.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: пункты статичны
            <li key={i}>
              <Nodes nodes={item} />
            </li>
          ))}
        </ul>
      );
    default:
      return null;
  }
}
