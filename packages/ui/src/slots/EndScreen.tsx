/**
 * Экран итогов сцены: заголовок, опыт с отметкой следующего уровня, итоги боя, добыча (тултипы), пометки
 * экзаменатора, карточки повышения уровня → превью повышения.
 */
import type { ItemVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { useArt } from '../art';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Btn, SectionTitle } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

function Loot(props: { item: ItemVM }) {
  const t = useT();
  const it = props.item;
  const tip = useTip(it.tooltip);
  return (
    <span
      className={`lp-item rarity-${it.rarity}`}
      style={{ '--rarity': `var(--rarity-${it.rarity})` } as CSSProperties}
      {...tip}
    >
      <ArtIcon icon={it.icon} kind={it.kind} label={t(it.name)} />
    </span>
  );
}

export function EndScreen(_: SlotProps) {
  const { setWindows } = useUi();
  const dismissed = useUiState((s) => !!s.windows.endScreenDismissed);
  const t = useT();
  const art = useArt();
  const e = useSessionValue((vm) => vm.endScreen());
  if (!e || dismissed) return null;
  const before = e.xp.total - e.xp.gained;
  const max = Math.max(e.xp.nextLevelAt, e.xp.total);
  const bg = art.panel('panel-prologue-04');
  return (
    <div className="lp-end" style={bg ? ({ '--end-art': `url("${bg}")` } as CSSProperties) : undefined}>
      <section className="lp-end__sheet lp-frame">
        <header className="lp-end__head">
          <Glyph name="bell" className="lp-end__seal" />
          <h1 className="lp-title lp-end__title">{t(e.title)}</h1>
        </header>
        <div className="lp-end__xp">
          <div className="lp-end__xplabel">
            <span>{t('ui.endScreen.xp')}</span>
            <b className="lp-num">{t('ui.endScreen.gained', { n: e.xp.gained })}</b>
            <span className="lp-num">{t('ui.endScreen.total', { total: e.xp.total, next: e.xp.nextLevelAt })}</span>
          </div>
          <div
            className="lp-xp lp-end__xpbar"
            style={
              {
                '--xp-before': `${(before / max) * 100}%`,
                '--xp-pct': `${(e.xp.total / max) * 100}%`,
                '--xp-mark': `${(e.xp.nextLevelAt / max) * 100}%`,
              } as CSSProperties
            }
          >
            <span className="lp-xp__bar">
              <span className="lp-xp__gain" />
              <span className="lp-xp__fill" />
              <span className="lp-xp__mark" />
            </span>
          </div>
        </div>
        <div className="lp-end__cols">
          <div>
            <SectionTitle>{t('ui.endScreen.stats')}</SectionTitle>
            <dl className="lp-end__stats">
              {e.stats.map((s) => (
                <div key={'key' in s.label ? s.label.key : s.label.text}>
                  <dt>{t(s.label)}</dt>
                  <dd className="lp-num">{s.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <SectionTitle>{t('ui.endScreen.loot')}</SectionTitle>
            <div className="lp-end__loot">
              {e.loot.map((it) => (
                <Loot key={it.id} item={it} />
              ))}
            </div>
            {e.notes.length > 0 ? (
              <>
                <SectionTitle>{t('ui.endScreen.notes')}</SectionTitle>
                <ul className="lp-end__notes">
                  {e.notes.map((n, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: пометки статичны
                    <li key={i}>{t(n)}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </div>
        {e.levelUps.length > 0 ? (
          <>
            <SectionTitle>{t('ui.endScreen.levelUps')}</SectionTitle>
            <div className="lp-end__levelups">
              {e.levelUps.map((l) => (
                <div key={l.who} className="lp-end__lu">
                  <span className="lp-end__luportrait lp-portrait-frame">
                    <PortraitImg portrait={l.portrait} name={t(l.name)} />
                    <span className="lp-end__lustar">
                      <Glyph name="star" />
                    </span>
                  </span>
                  <span className="lp-end__luname">{t(l.name)}</span>
                  <span className="lp-end__lulevel">{t('ui.endScreen.toLevel', { level: l.level })}</span>
                  <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, levelUp: l.who }))}>
                    {t('ui.endScreen.levelUp')}
                  </Btn>
                </div>
              ))}
            </div>
          </>
        ) : null}
        <footer className="lp-end__foot">
          <Btn variant="ghost" onClick={() => setWindows((w) => ({ ...w, endScreenDismissed: true }))}>
            {t('ui.endScreen.continue')}
          </Btn>
        </footer>
      </section>
    </div>
  );
}
