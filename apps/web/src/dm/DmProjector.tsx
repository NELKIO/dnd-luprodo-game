import type { Lang, Translate } from '@luprodo/ui';
import { useEffect, useState } from 'react';
import { appContent, appT, portraitUrl } from '../content';
import { watchProjector } from './dmChannel';
import type { PublicFrame, PublicRoll } from './dmTypes';
import './dm.css';

export function RollLine({ t, roll }: { t: Translate; roll: PublicRoll }) {
  const mod = roll.total - roll.kept;
  return (
    <span className="dm-roll-line">
      {t(`ui.dm.roll.${roll.caption}`)}: d20 [{roll.kept}] {mod < 0 ? '−' : '+'} {Math.abs(mod)} = <b>{roll.total}</b>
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
      <main className="dm-tv dm-veil">
        <div className="dm-seal" aria-hidden="true">
          ✦
        </div>
        <h1>{t('ui.dm.academy')}</h1>
        <p>{t('ui.dm.preparing')}</p>
      </main>
    );
  const { rows, revealedRoll } = frame;
  const columns = rows.length > 8 ? 3 : rows.length > 4 ? 2 : 1;
  return (
    <main className="dm-tv" data-columns={columns}>
      <h1>
        ✦ {t('ui.dm.round')} {frame.round} ✦
      </h1>
      <ol style={{ gridTemplateRows: `repeat(${Math.max(1, Math.ceil(rows.length / columns))}, minmax(0, 1fr))` }}>
        {rows.map((row) => (
          <li key={row.publicId} aria-current={row.publicId === frame.activePublicId}>
            {row.portrait ? <img alt="" src={portraitUrl(row.portrait)} /> : <span aria-hidden="true">♟</span>}
            <div>
              <h2>{row.alias}</h2>
              <strong data-vitality={row.vitality}>{t(`ui.dm.${row.vitality}`)}</strong>
            </div>
            {row.visibleBadges.length > 0 && <Badges key={row.visibleBadges.join('-')} ids={row.visibleBadges} t={t} />}
          </li>
        ))}
      </ol>
      {revealedRoll && (
        <div className="dm-banner" role="status">
          <RollLine t={t} roll={revealedRoll} />
        </div>
      )}
    </main>
  );
}

export function DmProjector({ id, lang }: { id: string; lang: Lang }) {
  const [frame, setFrame] = useState<PublicFrame | null>(null);
  useEffect(() => watchProjector(id, setFrame), [id]);
  return <Projection frame={frame} t={appT(lang)} />;
}
