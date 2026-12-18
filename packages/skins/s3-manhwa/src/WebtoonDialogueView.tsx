/**
 * Оверрайд слота `DialogueView` для S3: вертикальная лента иллюстрированных вебтун-панелей, реплики в комикс-баблах,
 * панель выбора внизу с проверками и шансами (RU/EN). Работает строго через `session.vm.dialogue()` и `send()`.
 */
import type { DialogueOptionVM, DialogueVM } from '@luprodo/game';
import { Glyph, PortraitImg, type SlotProps, useArt, useSessionValue, useT, useUi } from '@luprodo/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildWebtoonStoryboard,
  formatCheckLabel,
  formatOptionText,
  pickLang,
  resolvePanelUrl,
  type WebtoonPanel,
} from './webtoonDialogue';

function PanelCard(props: { panel: WebtoonPanel; index: number; total: number; onMediaLoad?: () => void }) {
  const art = useArt();
  const t = useT();
  const { panel } = props;
  const [broken, setBroken] = useState(false);
  const src = resolvePanelUrl(art, panel.panelKey);
  const bubble = panel.bubble;
  const speakerName = bubble ? (bubble.speaker ? t(bubble.speaker) : t('ui.dialogue.narrator')) : null;
  const caption = panel.caption ? pickLang(panel.caption, t.lang) : null;
  const sfx = panel.sfx ? pickLang(panel.sfx, t.lang) : null;

  return (
    <figure
      className={`s3-wt__panel s3-wt__panel--${panel.aspect} ${bubble?.current ? 'is-current' : ''}`}
      data-panel-key={panel.panelKey}
    >
      <div className="s3-wt__art">
        {!broken ? (
          <img
            className="s3-wt__img"
            src={src}
            alt={caption ?? speakerName ?? ''}
            draggable={false}
            onLoad={props.onMediaLoad}
            onError={() => setBroken(true)}
          />
        ) : (
          <div className="s3-wt__img-fallback" aria-hidden />
        )}
        <span className="s3-wt__index" aria-hidden>
          {String(props.index + 1).padStart(2, '0')} / {String(props.total).padStart(2, '0')}
        </span>
        {sfx ? (
          <span className="s3-wt__sfx" aria-hidden>
            {sfx}
          </span>
        ) : null}
        {caption ? <div className="s3-wt__caption">{caption}</div> : null}
      </div>
      {bubble ? (
        <figcaption className={`s3-wt__bubble s3-wt__bubble--${bubble.side} ${bubble.current ? 'is-current' : ''}`}>
          {speakerName ? <span className="s3-wt__speaker-tag">{speakerName}</span> : null}
          <p className="s3-wt__quote">{t(bubble.text)}</p>
        </figcaption>
      ) : null}
    </figure>
  );
}

function ChoiceOption(props: { o: DialogueOptionVM; n: number }) {
  const { send } = useUi();
  const t = useT();
  const o = props.o;
  const [focus, setFocus] = useState(false);
  const label = formatCheckLabel(t, o);

  return (
    <li className={`lp-dlg__opt s3-wt__opt ${o.enabled ? '' : 'is-disabled'} ${o.check ? 'has-check' : ''}`}>
      <button
        type="button"
        className="s3-wt__optbtn"
        disabled={!o.enabled}
        onClick={() => send({ t: 'dialogueChoose', optionId: o.id })}
        onPointerEnter={() => setFocus(true)}
        onPointerLeave={() => setFocus(false)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
      >
        <span className="lp-dlg__num s3-wt__num">{props.n}</span>
        <span className="lp-dlg__opttext">
          {label ? <span className="lp-dlg__check s3-wt__check">[{label}]</span> : null}{' '}
          <span>{formatOptionText(t, o)}</span>
          {o.check && focus ? (
            <span className="lp-dlg__draft s3-wt__draft">
              <Glyph name="d20" />
              {t('ui.dialogue.draft', { bonus: t.signed(o.check.bonus), dc: o.check.dc, pct: t.pct(o.check.chance) })}
            </span>
          ) : null}
          {!o.enabled && o.reasons[0] ? (
            <span className="lp-dlg__reason">{t(`rules.reason.${o.reasons[0].code}`, o.reasons[0].params)}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

export function WebtoonDialogueBody(props: { d: DialogueVM }) {
  const { send } = useUi();
  const t = useT();
  const d = props.d;
  const stripRef = useRef<HTMLDivElement>(null);
  const storyboard = buildWebtoonStoryboard(d);
  const speaker = d.speaker ? t(d.speaker.name) : t('ui.dialogue.narrator');
  const chapter = storyboard.chapter ? pickLang(storyboard.chapter, t.lang) : t('ui.hud.mode.dialogue');
  const panelCount = storyboard.panels.length;

  const scrollKey = `${d.dialogueId}:${d.nodeId}:${panelCount}`;
  const didInitScroll = useRef(false);
  const scrollToLatest = useCallback((instant: boolean) => {
    const el = stripRef.current;
    if (!el || typeof el.scrollTo !== 'function') return;
    el.scrollTo({ top: el.scrollHeight, behavior: instant ? 'instant' : 'smooth' });
  }, []);

  useEffect(() => {
    void scrollKey;
    const first = !didInitScroll.current;
    didInitScroll.current = true;
    scrollToLatest(first);
  }, [scrollKey, scrollToLatest]);

  return (
    <section className="lp-dlg lp-frame s3-wt" aria-label={speaker}>
      <header className="s3-wt__head">
        <div className="s3-wt__avatar lp-portrait-frame">
          <PortraitImg portrait={d.speaker?.portrait} name={speaker} />
        </div>
        <div className="s3-wt__meta">
          <span className="s3-wt__chapter">{chapter}</span>
          <h2 className="s3-wt__speaker lp-title">{speaker}</h2>
        </div>
      </header>

      <div className="s3-wt__strip" ref={stripRef}>
        {storyboard.panels.map((panel, i) => (
          <PanelCard
            key={panel.id}
            panel={panel}
            index={i}
            total={storyboard.panels.length}
            onMediaLoad={() => scrollToLatest(true)}
          />
        ))}
      </div>

      <footer className="s3-wt__footer">
        {d.options.length > 0 ? (
          <ol className="lp-dlg__opts s3-wt__opts">
            {d.options.map((o, i) => (
              <ChoiceOption key={o.id} o={o} n={i + 1} />
            ))}
          </ol>
        ) : null}
        {d.canContinue && d.options.length === 0 ? (
          <button
            type="button"
            className="lp-btn lp-btn--primary lp-dlg__continue s3-wt__continue"
            onClick={() => send({ t: 'dialogueContinue' })}
          >
            {t('ui.dialogue.continue')}
            <kbd className="lp-kbd">Space</kbd>
          </button>
        ) : null}
      </footer>
    </section>
  );
}

export function WebtoonDialogueView(_: SlotProps) {
  const d = useSessionValue((vm) => vm.dialogue());
  const rolling = useSessionValue((vm) => !!vm.pendingRoll());
  if (!d) return null;
  return (
    <div className={`lp-dlg-wrap s3-wt-wrap ${rolling ? 'is-behind' : ''}`}>
      <WebtoonDialogueBody d={d} />
    </div>
  );
}
