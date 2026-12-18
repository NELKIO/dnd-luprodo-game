/** Вертикальная лента сюжетных панелей, закреплённые заголовок главы и варианты ответа. */
import type { DialogueVM } from '@luprodo/game';
import { useEffect, useRef, useState } from 'react';
import { useArt } from '../art';
import { PortraitImg } from '../components/Art';
import { useSessionValue, useSettings } from '../context';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { DialogueActions } from './DialogueView';
import { buildIllustratedStoryboard, type IllustratedPanel, pickLang, resolvePanelUrl } from './illustratedDialogue';

function PanelCard({ panel, index, total }: { panel: IllustratedPanel; index: number; total: number }) {
  const art = useArt();
  const t = useT();
  const src = resolvePanelUrl(art, panel.panelKey);
  const [failedSrc, setFailedSrc] = useState<string>();
  const { bubble, caption, sfx } = panel;
  return (
    <figure className={`lp-story__panel lp-story__panel--${panel.aspect}`} data-story-panel={panel.panelKey}>
      <div className="lp-story__art">
        {failedSrc !== src ? (
          <img className="lp-story__img" src={src} alt="" draggable={false} onError={() => setFailedSrc(src)} />
        ) : null}
        <span className="lp-story__index" aria-hidden>
          {String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
        {sfx ? <span className="lp-story__sfx">{pickLang(sfx, t.lang)}</span> : null}
        {caption ? <div className="lp-story__caption">{pickLang(caption, t.lang)}</div> : null}
      </div>
      {bubble ? (
        <figcaption
          className={`lp-story__bubble lp-story__bubble--${bubble.side} ${bubble.current ? 'is-current' : ''}`}
        >
          <span className="lp-story__speaker-tag">
            {bubble.speaker ? t(bubble.speaker) : t('ui.dialogue.narrator')}
          </span>
          <p className="lp-story__quote">{t(bubble.text)}</p>
        </figcaption>
      ) : null}
    </figure>
  );
}

export function IllustratedDialogueBody({ d }: { d: DialogueVM }) {
  const t = useT();
  const { reducedMotion } = useSettings();
  const { chapter, panels } = buildIllustratedStoryboard(d);
  const speaker = d.speaker ? t(d.speaker.name) : t('ui.dialogue.narrator');
  const strip = useRef<HTMLDivElement>(null);
  const previous = useRef<string | null>(null);
  const scrollKey = `${d.dialogueId}:${d.nodeId}:${panels.length}`;
  // Размеры кадров заданы в CSS: догрузка арта не сбивает ручную прокрутку истории.
  useEffect(() => {
    if (previous.current === scrollKey) return;
    const el = strip.current;
    el?.scrollTo?.({ top: el.scrollHeight, behavior: previous.current && !reducedMotion ? 'smooth' : 'instant' });
    previous.current = scrollKey;
  }, [scrollKey, reducedMotion]);

  return (
    <section className="lp-story" aria-label={speaker}>
      <header className="lp-story__head">
        <div className="lp-story__avatar lp-portrait-frame">
          <PortraitImg portrait={d.speaker?.portrait} name={speaker} />
        </div>
        <div className="lp-story__meta">
          <span className="lp-story__chapter">{chapter ? pickLang(chapter, t.lang) : t('ui.hud.mode.dialogue')}</span>
          <h2 className="lp-story__speaker">{speaker}</h2>
        </div>
      </header>
      <div className="lp-story__strip" ref={strip}>
        {panels.map((panel, i) => (
          <PanelCard key={panel.id} panel={panel} index={i} total={panels.length} />
        ))}
      </div>
      <footer className="lp-story__footer">
        <DialogueActions d={d} prefix="lp-story" />
      </footer>
    </section>
  );
}

export function IllustratedDialogueView(_: SlotProps) {
  const d = useSessionValue((vm) => vm.dialogue());
  const rolling = useSessionValue((vm) => !!vm.pendingRoll());
  if (!d) return null;
  return (
    <div className={`lp-story-wrap ${rolling ? 'is-behind' : ''}`} inert={rolling}>
      <IllustratedDialogueBody d={d} />
    </div>
  );
}
