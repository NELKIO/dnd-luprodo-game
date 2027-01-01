import { Glyph, type Lang, type Translate } from '@luprodo/ui';
import { useEffect, useState } from 'react';
import { portraitUrl } from '../battle/battlePortrait';
import { appContent, appT } from '../content';
import { dmLoc } from '../i18n/dmLoc';
import { watchProjector } from './dmChannel';
import type { CaptionedDice, PublicFrame, PublicRoll } from './dmTypes';
import { artUrl } from './spotlight';
import './dm.css';

export function RollLine({ t, roll }: { t: Translate; roll: PublicRoll }) {
  const mod = roll.total - roll.kept;
  return (
    <span className="dm-roll-line">
      {t(`ui.dm.roll.${roll.caption}`)}: d20 [{roll.kept}]{mod !== 0 && ` ${mod < 0 ? '−' : '+'} ${Math.abs(mod)}`} ={' '}
      <b>{roll.total}</b>
    </span>
  );
}

export function DiceLine({ t, roll, compact }: { t: Translate; roll: CaptionedDice; compact?: boolean }) {
  const faces = compact && roll.dice.length > 10 ? `Σ ${roll.kept}` : roll.dice.join(' · ');
  return (
    <span className="dm-roll-line">
      {t(`ui.dm.roll.${roll.caption}`)}: {roll.formula} [{faces}] = <b>{roll.total}</b>
    </span>
  );
}

// Cycle only crowded badge lists, without scrolling, input or motion effects on the player display.
function Badges({ ids, t }: { ids: PublicFrame['rows'][number]['visibleBadges']; t: Translate }) {
  const pages = Math.ceil(ids.length / 3);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (pages <= 1) return;
    const timer = window.setInterval(() => setPage((p) => (p + 1) % pages), 4500);
    return () => window.clearInterval(timer);
  }, [pages]);
  const start = page * 3;
  return (
    <div className="dm-badges">
      {ids.slice(start, start + 3).map((id) => (
        <span key={id}>{t(appContent().statuses[id]?.name ?? id)}</span>
      ))}
      {pages > 1 && (
        <small>
          {page + 1}/{pages}
        </small>
      )}
    </div>
  );
}

export function Projection({ frame, t }: { frame: PublicFrame | null; t: Translate }) {
  if (!frame || frame.curtain)
    return (
      <div className="dm-tv dm-veil">
        <div className="dm-seal" aria-hidden="true">
          <Glyph name="crown" />
        </div>
        <h1>{t('ui.dm.academy')}</h1>
        <p>{t('ui.dm.preparing')}</p>
      </div>
    );
  const { rows, revealedRoll, revealedDice, handout } = frame;
  if (handout) {
    const src = artUrl(handout);
    return (
      <div className="dm-tv dm-spotlight">
        {src && <img className="dm-aura" alt="" src={src} />}
        {src && <img className={handout.panel ? 'dm-scene' : 'dm-portrait'} alt="" src={src} />}
        {handout.title && <h1 data-long={handout.title.length > 48}>{handout.title}</h1>}
      </div>
    );
  }
  const columns = rows.length > 8 ? 3 : rows.length > 4 ? 2 : 1;
  return (
    <div className="dm-tv dm-initiative" data-columns={columns}>
      <h1>
        {t('ui.dm.round')} {frame.round}
      </h1>
      {rows.length === 0 && (
        <div className="dm-standby">
          <div className="dm-seal">
            <Glyph name="daggers" />
          </div>
          {t('ui.dm.academy')}
        </div>
      )}
      {rows.length > 0 && (
        <ol style={{ gridTemplateRows: `repeat(${Math.ceil(rows.length / columns)}, minmax(0, 1fr))` }}>
          {rows.map((row, i) => (
            <li key={row.publicId} aria-current={row.publicId === frame.activePublicId}>
              <div className="dm-avatar">
                {row.portrait ? <img alt="" src={portraitUrl(row.portrait)} /> : <Glyph name="mask" />}
                <span>{i + 1}</span>
              </div>
              <div className="dm-identity">
                <h2>{row.alias}</h2>
                <strong data-vitality={row.vitality}>
                  <Glyph name={row.vitality === 'down' ? 'skull' : 'heart'} />
                  {dmLoc(t.lang, row.vitality)}
                </strong>
              </div>
              {row.visibleBadges.length > 0 && (
                <Badges key={row.visibleBadges.join('-')} ids={row.visibleBadges} t={t} />
              )}
            </li>
          ))}
        </ol>
      )}
      {revealedDice && (
        <div className="dm-banner dm-formula" role="status">
          <DiceLine compact t={t} roll={revealedDice} />
        </div>
      )}
      {revealedRoll && (
        <div className="dm-banner" role="status">
          <RollLine t={t} roll={revealedRoll} />
        </div>
      )}
    </div>
  );
}

export function DmProjector({ id, lang }: { id: string; lang: Lang }) {
  const [frame, setFrame] = useState<PublicFrame | null>(null);
  const [language, setLanguage] = useState(lang);
  useEffect(() => watchProjector(id, setFrame, setLanguage), [id]);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${dmLoc(language, 'projector')} · ${appT(language)('ui.dm.academy')}`;
  }, [language]);
  return (
    <main className="dm-cinema">
      <div className="dm-screen">
        <Projection frame={frame} t={appT(language)} />
      </div>
    </main>
  );
}
