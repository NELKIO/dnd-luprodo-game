/**
 * Диалог: портрет говорящего, реплика, история, варианты с метками проверок «[Убеждение, Сл 15]».
 * Фокус или наведение на вариант с проверкой раскрывает черновую строку «d20 +1 · Сл 15 · шанс 35 %».
 * Клавиши 1–9 выбирают вариант, Пробел/Enter — «Далее».
 */
import type { DialogueOptionVM, DialogueVM } from '@luprodo/game';
import { useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi } from '../context';
import { type Translate, useT } from '../i18n/useT';
import type { SlotProps } from '../types';

/** Текст варианта без ведущей метки «[Навык] », если метку рисует UI. */
export function optionText(t: Translate, o: DialogueOptionVM): string {
  const s = t(o.text);
  return o.check ? s.replace(/^\s*\[[^\]]+\]\s*/, '') : s;
}

function checkLabel(t: Translate, o: DialogueOptionVM): string | null {
  if (!o.check) return null;
  const what = o.check.skill
    ? { key: `rules.glossary.skill.${o.check.skill}.name` }
    : { key: `rules.ability.${o.check.ability}` };
  return t('ui.dialogue.check', { skill: what, dc: o.check.dc });
}

function Option(props: { o: DialogueOptionVM; n: number }) {
  const { send } = useUi();
  const t = useT();
  const o = props.o;
  const [focus, setFocus] = useState(false);
  const label = checkLabel(t, o);
  return (
    <li className={`lp-dlg__opt ${o.enabled ? '' : 'is-disabled'} ${o.check ? 'has-check' : ''}`}>
      <button
        type="button"
        disabled={!o.enabled}
        onClick={() => send({ t: 'dialogueChoose', optionId: o.id })}
        onPointerEnter={() => setFocus(true)}
        onPointerLeave={() => setFocus(false)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
      >
        <span className="lp-dlg__num">{props.n}.</span>
        <span className="lp-dlg__opttext">
          {label ? <span className="lp-dlg__check">[{label}]</span> : null} {optionText(t, o)}
          {o.check && focus ? (
            <span className="lp-dlg__draft">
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

export function DialogueBody(props: { d: DialogueVM }) {
  const { send } = useUi();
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
        {d.options.length > 0 ? (
          <ol className="lp-dlg__opts">
            {d.options.map((o, i) => (
              <Option key={o.id} o={o} n={i + 1} />
            ))}
          </ol>
        ) : null}
        {d.canContinue && d.options.length === 0 ? (
          <button
            type="button"
            className="lp-btn lp-btn--primary lp-dlg__continue"
            onClick={() => send({ t: 'dialogueContinue' })}
          >
            {t('ui.dialogue.continue')}
            <kbd className="lp-kbd">Space</kbd>
          </button>
        ) : null}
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
