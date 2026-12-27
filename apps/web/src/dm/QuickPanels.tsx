import { Glyph, type Translate } from '@luprodo/ui';
import { useState } from 'react';
import { appContent } from '../content';
import { CONDITIONS } from '../creator/sheetSession';
import { type DmKey, dmLoc } from '../i18n/dmLoc';
import { DiceLine, RollLine } from './DmProjector';
import { recordRoll, rollFormula, sides } from './dice';
import { CAPTIONS, type Caption, type CaptionedDice, type DeskState, type PublicRoll } from './dmTypes';
import { artUrl, type Handout, panels, publicHandout } from './spotlight';

const dieShapes = {
  4: 'M20 3 38 35H2ZM2 35 20 24 38 35M20 3V24',
  6: 'M20 2 37 11V30L20 39 3 30V11ZM3 11 20 20 37 11M20 20V39',
  8: 'M20 2 37 20 20 38 3 20ZM3 20 20 11 37 20 20 29ZM20 2V11M20 29V38',
  10: 'M20 2 38 17 20 38 2 17ZM2 17 12 23 20 2 28 23 38 17M12 23 20 38 28 23Z',
  12: 'M20 2 36 11V29L20 38 4 29V11ZM20 9 31 17 27 30H13L9 17ZM20 2V9M4 11 9 17M31 17 36 11M4 29 13 30M27 30 36 29',
  20: 'M20 2 36 11V29L20 38 4 29V11ZM4 11 20 9 36 11 29 27 20 38 11 27ZM20 9 11 27H29ZM4 29 11 27M29 27 36 29M20 2V9',
  100: 'M20 2 38 17 20 38 2 17ZM2 17 12 23 20 2 28 23 38 17M12 23 20 38 28 23ZM20 2V38',
};

export function DicePanel({
  t,
  desk,
  show,
  publish,
}: {
  t: Translate;
  desk: DeskState;
  show(roll: PublicRoll | null): void;
  publish(roll: CaptionedDice): void;
}) {
  const l = (key: DmKey) => dmLoc(t.lang, key);
  const [caption, setCaption] = useState<Caption>('attack');
  const [formula, setFormula] = useState('d20');
  const [bad, setBad] = useState(false);
  const [history, setHistory] = useState<(CaptionedDice & { id: number })[]>([]);
  const latest = history[0];
  function cast(input: string) {
    const result = rollFormula(input);
    setFormula(input);
    setBad(!result);
    if (result) setHistory((log) => recordRoll(log, { ...result, caption, id: (log[0]?.id ?? 0) + 1 }));
  }
  return (
    <section className="dm-panel dm-roller">
      <h2>
        <Glyph name="d20" />
        {l('privateDice')}
      </h2>
      <select aria-label={t('ui.dm.caption')} value={caption} onChange={(e) => setCaption(e.target.value as Caption)}>
        {CAPTIONS.map((id) => (
          <option key={id} value={id}>
            {t(`ui.dm.roll.${id}`)}
          </option>
        ))}
      </select>
      <div className="dm-dice">
        {sides.map((n) => (
          <button key={n} type="button" data-selected={formula === `d${n}`} onClick={() => cast(`d${n}`)}>
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <path d={dieShapes[n]} />
            </svg>
            d{n}
          </button>
        ))}
      </div>
      <div className="dm-modes">
        <button type="button" onClick={() => cast('2d20kh1')}>
          {t('ui.sheet.advantage')}
        </button>
        <button type="button" onClick={() => cast('2d20kl1')}>
          {t('ui.sheet.disadvantage')}
        </button>
      </div>
      <form
        className="dm-formula-input"
        onSubmit={(e) => {
          e.preventDefault();
          cast(formula);
        }}
      >
        <input
          maxLength={40}
          aria-label={l('formula')}
          placeholder="6d6+4"
          value={formula}
          onChange={(e) => {
            setBad(false);
            setFormula(e.target.value);
          }}
        />
        <button className="dm-primary" type="submit">
          {t('ui.sheet.throw')}
        </button>
      </form>
      <output className="dm-result">
        {bad ? (
          <small role="alert">{l('badDice')}</small>
        ) : latest ? (
          <>
            <b key={latest.id} data-wide={String(latest.total).length > 3}>
              {latest.total}
            </b>
            <span>
              {t(`ui.dm.roll.${latest.caption}`)} · {latest.formula}
              <small>{latest.dice.join(' · ')}</small>
            </span>
          </>
        ) : (
          <>
            <Glyph name="d20" />
            <small>{l('ready')}</small>
          </>
        )}
      </output>
      <button className="dm-gold" type="button" disabled={!latest || bad} onClick={() => latest && publish(latest)}>
        <Glyph name="eye" />
        {t('ui.dm.revealRoll')}
      </button>
      {(desk.revealedDice || desk.revealedRoll) && (
        <>
          {desk.curtain && <small>{l('staged')}</small>}
          <button type="button" onClick={() => show(null)}>
            × {t('ui.dm.clearRoll')}
          </button>
        </>
      )}
      <div className="dm-journal">
        {!!history.length && (
          <details>
            <summary>
              {l('rollLog')} · {history.length}/20
            </summary>
            <small>{l('rollHint')}</small>
            {history.map((item) => (
              <button type="button" key={item.id} title={t('ui.dm.revealRoll')} onClick={() => publish(item)}>
                ↗ <DiceLine roll={item} t={t} />
              </button>
            ))}
          </details>
        )}
        {!!desk.history.length && (
          <details>
            <summary>{t('ui.dm.history')}</summary>
            {desk.history.map((item) => (
              <button type="button" key={item.id} onClick={() => show(item)}>
                ↗ <RollLine t={t} roll={item} />
              </button>
            ))}
          </details>
        )}
      </div>
    </section>
  );
}

export function SpotlightPanel({ t, desk, show }: { t: Translate; desk: DeskState; show(handout?: Handout): void }) {
  const l = (key: DmKey) => dmLoc(t.lang, key);
  const [title, setTitle] = useState('');
  const [art, setArt] = useState('');
  const scene = panels.includes(art);
  const portrait = appContent().creatures[art]?.portrait;
  const card = publicHandout({ title, panel: scene ? art : undefined, portrait });
  const url = card && artUrl(card);
  return (
    <section className="dm-panel dm-handouts">
      <h2>
        <Glyph name="palette" />
        {l('handouts')}
      </h2>
      <div className="dm-art">
        {url ? <img alt="" src={url} /> : <Glyph name="scroll" />}
        <b>{card?.title || (!url && l('spotlight'))}</b>
      </div>
      <div className="dm-scenes">
        {panels.map((id) => (
          <button
            key={id}
            type="button"
            aria-label={`${l('scenes')} · ${id}`}
            aria-pressed={art === id}
            onClick={() => setArt(id)}
          >
            <img alt="" src={artUrl({ title: '', panel: id })} />
          </button>
        ))}
      </div>
      <input
        maxLength={100}
        aria-label={l('title')}
        value={title}
        placeholder={l('sample')}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select value={art} aria-label={l('art')} onChange={(e) => setArt(e.target.value)}>
        <option value="">{l('textOnly')}</option>
        {panels.map((id) => (
          <option key={id} value={id}>
            {l('scenes')} · {id}
          </option>
        ))}
        <optgroup label={t('ui.creator.portrait')}>
          {Object.values(appContent().creatures)
            .filter((c) => c.portrait)
            .sort((a, b) => t(a.name).localeCompare(t(b.name), t.lang))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.name)}
              </option>
            ))}
        </optgroup>
      </select>
      <button className="dm-gold" type="button" disabled={!card} onClick={() => card && show(card)}>
        <Glyph name="eye" />
        {l('publish')}
      </button>
      {desk.handout && desk.curtain && <small>{l('staged')}</small>}
    </section>
  );
}

export function ReferencePanel({ t }: { t: Translate }) {
  const l = (key: DmKey) => dmLoc(t.lang, key);
  const [query, setQuery] = useState('');
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const checks = l('scale')
    .split('|')
    .map((name, i) => ({ name, dc: (i + 1) * 5 }))
    .filter(({ name, dc }) => matches(`${l('checks')} ${dc} ${name}`) || matches(`${name} ${dc}`));
  const entries = [
    ...(['cover', 'fall', 'exhaustion'] as const).map((id) => ({ id, title: l(id), text: l(`${id}Text`) })),
    ...CONDITIONS.map((id) => {
      const status = appContent().statuses[id];
      const text = t(status?.description ?? id).replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, '$1');
      const extra = id === 'frightened' ? l('fear') : id === 'invisible' ? l('invisible') : '';
      return { id, title: t(status?.name ?? id), text: `${text} ${extra}` };
    }),
  ].filter(
    ({ id, title, text }) =>
      matches(`${id} ${title} ${text}`) || (CONDITIONS.some((key) => key === id) && matches(l('conditions'))),
  );
  return (
    <section className="dm-panel dm-reference">
      <div className="dm-row dm-heading">
        <h2>
          <Glyph name="book" />
          {l('reference')}
        </h2>
        <small>D&D 2024</small>
      </div>
      <input
        type="search"
        aria-label={l('search')}
        placeholder={l('rulesSearch')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="dm-list dm-entries">
        {!!checks.length && (
          <>
            <h2>{l('checks')}</h2>
            <div className="dm-row dm-checks">
              {checks.map(({ name, dc }) => (
                <span key={dc}>
                  <b>{dc}</b> {name}
                </span>
              ))}
            </div>
          </>
        )}
        {!checks.length && !entries.length && <small>{l('none')}</small>}
        {entries.map(({ id, title, text }) => (
          <article key={id}>
            <h2>{title}</h2>
            <div>{text}</div>
          </article>
        ))}
      </div>
    </section>
  );
}
