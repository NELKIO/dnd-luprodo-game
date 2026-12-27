import type { Translate } from '@luprodo/ui';
import { useLayoutEffect, useRef, useState } from 'react';
import { appContent } from '../content';
import { CONDITIONS } from '../creator/sheetSession';
import { type DmKey, dmLoc } from '../i18n/dmLoc';
import { DiceLine, RollLine } from './DmProjector';
import { recordRoll, rollFormula, sides } from './dice';
import { CAPTIONS, type Caption, type CaptionedDice, type DeskState, type PublicRoll } from './dmTypes';
import { artUrl, type Handout, panels, publicHandout } from './spotlight';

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
  const reveal = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (latest) reveal.current?.scrollIntoView({ block: 'nearest' });
  }, [latest]);
  function cast(input: string) {
    const result = rollFormula(input);
    setFormula(input);
    setBad(!result);
    if (result) setHistory((log) => recordRoll(log, { ...result, caption, id: (log[0]?.id ?? 0) + 1 }));
  }
  return (
    <section className="dm-panel">
      <h2>{l('privateDice')}</h2>
      <select aria-label={t('ui.dm.caption')} value={caption} onChange={(e) => setCaption(e.target.value as Caption)}>
        {CAPTIONS.map((id) => (
          <option key={id} value={id}>
            {t(`ui.dm.roll.${id}`)}
          </option>
        ))}
      </select>
      <div className="dm-row dm-dice">
        {sides.map((n) => (
          <button key={n} type="button" onClick={() => cast(`d${n}`)}>
            d{n}
          </button>
        ))}
        <button type="button" onClick={() => cast('2d20kh1')}>
          {t('ui.sheet.advantage')}
        </button>
        <button type="button" onClick={() => cast('2d20kl1')}>
          {t('ui.sheet.disadvantage')}
        </button>
      </div>
      <form
        className="dm-row"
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
        <button type="submit">{t('ui.sheet.throw')}</button>
      </form>
      {bad && <small role="alert">{l('badDice')}</small>}
      {latest && !bad && (
        <>
          <output>
            <DiceLine t={t} roll={latest} />
          </output>
          <button ref={reveal} className="dm-gold" type="button" onClick={() => publish(latest)}>
            {t('ui.dm.revealRoll')}
          </button>
        </>
      )}
      {(desk.revealedDice || desk.revealedRoll) && (
        <>
          {desk.curtain && <small>{l('staged')}</small>}
          <button type="button" onClick={() => show(null)}>
            × {t('ui.dm.clearRoll')}
          </button>
        </>
      )}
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
    <section className="dm-panel">
      <h2>{l('spotlight')}</h2>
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
      {url && <img className="dm-art" alt="" src={url} />}
      <button type="button" disabled={!card} onClick={() => card && show(card)}>
        ✦ {l('publish')}
      </button>
      {desk.handout && (
        <>
          {desk.curtain && <small>{l('staged')}</small>}
          <button className="dm-gold" type="button" onClick={() => show()}>
            {l('return')}
          </button>
        </>
      )}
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
    .filter(({ name, dc }) => matches(`${l('checks')} ${dc} ${name}`));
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
    <section className="dm-list">
      <div className="dm-panel">
        <h2>{l('reference')} · D&D 2024</h2>
        <input
          type="search"
          aria-label={l('search')}
          placeholder={l('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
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
      </div>
      <div className="dm-grid">
        {entries.map(({ id, title, text }) => (
          <article key={id} className="dm-panel">
            <h2>{title}</h2>
            <div>{text}</div>
          </article>
        ))}
      </div>
    </section>
  );
}
