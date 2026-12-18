/**
 * «Авторы / Credits»: собирается при сборке из `assets/ATTRIBUTION.md` (Vite-плагин `luprodo:luprodo-credits`).
 * Обязательные кредиты CC-BY (волк CoinCoin) и атрибуция SRD 5.2.1 (CC-BY-4.0) — первыми, дальше ИИ-арт, шрифты и
 * паки CC0.
 */

import credits from 'virtual:luprodo-credits';
import type { Translate } from '@luprodo/ui';
import { useEffect, useRef } from 'react';
import type { CreditLine } from './credits/parseAttribution';
import { SRD_ATTRIBUTION } from './i18n/hubT';

function Line({ c }: { c: CreditLine }) {
  return (
    <li className="cr-line">
      <span className="cr-line__title">{c.title}</span>
      {c.author ? <span className="cr-line__author">{c.author}</span> : null}
      {c.license ? <span className="cr-line__license">{c.license}</span> : null}
      {c.url ? (
        <a className="cr-line__url" href={c.url} target="_blank" rel="noreferrer">
          {c.url.replace(/^https?:\/\//, '')}
        </a>
      ) : null}
    </li>
  );
}

/** Уникальные ключи React для строк, которые могут повторяться (одинаковые название и автор). */
function keyed<T>(items: readonly T[], base: (x: T) => string): { item: T; key: string }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const k = base(item);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return { item, key: n ? `${k}#${n}` : k };
  });
}

function List({ items, t }: { items: CreditLine[]; t: Translate }) {
  if (items.length === 0) return <p className="cr-empty">{t('ui.credits.empty')}</p>;
  return (
    <ul className="cr-list">
      {keyed(items, (c) => `${c.title}|${c.author}|${c.license}|${c.url ?? ''}`).map(({ item, key }) => (
        <Line key={key} c={item} />
      ))}
    </ul>
  );
}

export function Credits({ t, onBack }: { t: Translate; onBack(): void }) {
  // Экран открылся — фокус на заголовок (читалка экрана начинает с него, Tab идёт дальше по экрану).
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <section className="cr" aria-labelledby="cr-title" data-credits>
      <header className="cr-head">
        <h2 id="cr-title" className="cr-title" ref={title} tabIndex={-1}>
          {t('ui.credits.title')}
        </h2>
        <button type="button" className="hub-btn" onClick={onBack}>
          {t('ui.credits.back')}
        </button>
      </header>

      <div className="cr-block cr-block--must" data-credits-ccby>
        <h3>{t('ui.credits.ccby')}</h3>
        <List items={credits.ccBy} t={t} />
      </div>

      <div className="cr-block cr-block--must" data-credits-srd>
        <h3>{t('ui.credits.rules')}</h3>
        <p>{t('ui.credits.rulesNote')}</p>
        <blockquote className="cr-legal" lang="en">
          {SRD_ATTRIBUTION}
        </blockquote>
      </div>

      <div className="cr-block">
        <h3>{t('ui.credits.ai')}</h3>
        <ul className="cr-notes">
          {keyed(credits.ai, (l) => l).map(({ item, key }) => (
            <li key={key}>{item}</li>
          ))}
        </ul>
      </div>

      <div className="cr-block">
        <h3>{t('ui.credits.fonts')}</h3>
        {credits.fontsNote ? <p className="cr-note">{credits.fontsNote}</p> : null}
        <List items={credits.fonts} t={t} />
      </div>

      <div className="cr-block">
        <h3>{t('ui.credits.packs')}</h3>
        <p className="cr-note">{t('ui.credits.packsNote')}</p>
        <List items={credits.packs} t={t} />
      </div>

      <p className="cr-source">{t('ui.credits.source', { file: credits.source })}</p>
    </section>
  );
}
