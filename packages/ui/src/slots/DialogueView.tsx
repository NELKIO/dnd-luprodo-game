/**
 * Диалог: портрет говорящего, реплика, история, варианты с метками проверок «[Убеждение, Сл 15]».
 * Фокус или наведение на вариант с проверкой раскрывает черновую строку «d20 +1 · Сл 15 · шанс 35 %».
 * Клавиши 1–9 выбирают вариант, Пробел/Enter — «Далее».
 */
import type { DialogueOptionVM, DialogueVM } from '@luprodo/game';
import { useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Glyph } from '../components/Glyph';
import { type UiApi, useSessionValue, useUi } from '../context';
import { type Translate, useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { formatCheckLabel, formatOptionText } from './illustratedDialogue';

export { formatOptionText as optionText } from './illustratedDialogue';

type DialogueClass = 'lp-dlg' | 'lp-story';

/** Оба режима используют одни и те же команды, метки проверок и причины отказа. */
export function DialogueOptionButton(props: {
  o: DialogueOptionVM;
  n: number;
  prefix: DialogueClass;
  send: UiApi['send'];
  t: Translate;
}) {
  const { o, n, prefix, send, t } = props;
  const label = formatCheckLabel(t, o);
  return (
    <button
      type="button"
      className={`${prefix}__optbtn`}
      disabled={!o.enabled}
      onClick={() => send({ t: 'dialogueChoose', optionId: o.id })}
    >
      <span className={`${prefix}__num`}>{prefix === 'lp-dlg' ? `${n}.` : n}</span>
      <span className={`${prefix}__opttext`}>
        {label ? <span className={`${prefix}__check`}>{`[${label}]`}</span> : null} {formatOptionText(t, o)}
        {o.check ? (
          <span className={`${prefix}__draft`}>
            <Glyph name="d20" />
            {t('ui.dialogue.draft', { bonus: t.signed(o.check.bonus), dc: o.check.dc, pct: t.pct(o.check.chance) })}
          </span>
        ) : null}
        {!o.enabled && o.reasons[0] ? (
          <span className={`${prefix}__reason`}>{t(`rules.reason.${o.reasons[0].code}`, o.reasons[0].params)}</span>
        ) : null}
      </span>
    </button>
  );
}

export function DialogueActions({ d, prefix }: { d: DialogueVM; prefix: DialogueClass }) {
  const { send } = useUi();
  const t = useT();
  if (d.options.length > 0) {
    return (
      <ol className={`${prefix}__opts`}>
        {d.options.map((o, i) => (
          <li key={o.id} className={`${prefix}__opt ${o.enabled ? '' : 'is-disabled'} ${o.check ? 'has-check' : ''}`}>
            <DialogueOptionButton o={o} n={i + 1} prefix={prefix} t={t} send={send} />
          </li>
        ))}
      </ol>
    );
  }
  if (!d.canContinue) return null;
  return (
    <button
      type="button"
      className={`lp-btn lp-btn--primary ${prefix}__continue`}
      onClick={() => send({ t: 'dialogueContinue' })}
    >
      {t('ui.dialogue.continue')}
      <kbd className="lp-kbd">Space</kbd>
    </button>
  );
}

export function DialogueBody(props: { d: DialogueVM }) {
  const t = useT();
  const d = props.d;
  const [history, setHistory] = useState(false);
  const last = d.history[d.history.length - 1];
  const line = d.line ?? last?.text;
  const earlier = d.line ? d.history : d.history.slice(0, -1);
  const speaker = d.speaker ? t(d.speaker.name) : t('ui.dialogue.narrator');
  return (
    <section className="lp-dlg lp-frame" aria-label={speaker}>
      <div className="lp-dlg__speaker">
        <div className="lp-dlg__portrait lp-portrait-frame">
          <PortraitImg portrait={d.speaker?.portrait} name={speaker} />
        </div>
        <div className="lp-dlg__name lp-title">{speaker}</div>
      </div>
      <div className="lp-dlg__main">
        {earlier.length > 0 ? (
          <div className={`lp-dlg__history ${history ? 'is-open' : ''}`}>
            <button type="button" className="lp-dlg__histbtn" onClick={() => setHistory((h) => !h)}>
              <Glyph name="scroll" /> {t('ui.dialogue.history')} · {earlier.length}
            </button>
            {history ? (
              <ol>
                {earlier.map((h, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: история диалога только растёт
                  <li key={i}>
                    {h.speaker ? <b>{t(h.speaker)}: </b> : null}
                    {t(h.text)}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : null}
        {line ? (
          <p className="lp-dlg__line">
            <span className="lp-dlg__quote">{t(line)}</span>
          </p>
        ) : null}
        <DialogueActions d={d} prefix="lp-dlg" />
      </div>
    </section>
  );
}

export function DialogueView(_: SlotProps) {
  const d = useSessionValue((vm) => vm.dialogue());
  const rolling = useSessionValue((vm) => !!vm.pendingRoll());
  if (!d) return null;
  return (
    <div className={`lp-dlg-wrap ${rolling ? 'is-behind' : ''}`}>
      <DialogueBody d={d} />
    </div>
  );
}
