/**
 * Диалог в стиле VN / Persona–Fire Emblem:
 * — Слева — крупный портрет героя отряда (`d.actor`), подсвечивается при реплике или выборе ответа.
 * — Справа — крупный портрет собеседника (`d.speaker`), подсвечивается при его реплике (при рассказчике без NPC — скрыт).
 * — По центру — высококонтрастный речевой пузырь с направленным хвостиком к говорящему и компактной историей.
 * — Снизу — док пронумерованных ответов с бейджами проверок `[Убеждение · СЛ 15 · 65%]` или кнопкой «Далее» (`Space`).
 */
import type { DialogueOptionVM, DialogueVM, UiText } from '@luprodo/game';
import { useEffect, useId, useRef, useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Glyph } from '../components/Glyph';
import { type UiApi, useSessionValue, useUi } from '../context';
import { type Translate, useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { formatOptionText } from './illustratedDialogue';

export { formatOptionText as optionText } from './illustratedDialogue';

type DialogueClass = 'lp-dlg' | 'lp-story';
export type SpeakerSide = 'left' | 'right' | 'narrator';

function formatCheckBadge(t: Translate, o: DialogueOptionVM): string | null {
  if (!o.check) return null;
  const skill = o.check.skill
    ? { key: `rules.glossary.skill.${o.check.skill}.name` }
    : { key: `rules.ability.${o.check.ability}` };
  return t('ui.dialogue.checkBadge', { skill, dc: o.check.dc, pct: t.pct(o.check.chance) });
}

/** Оба режима используют одни и те же команды, бейджи проверок и причины отказа. */
export function DialogueOptionButton(props: {
  o: DialogueOptionVM;
  n: number;
  prefix: DialogueClass;
  send: UiApi['send'];
  mobile?: boolean;
  t: Translate;
}) {
  const { o, n, prefix, send, t } = props;
  const badge = formatCheckBadge(t, o);
  return (
    <button
      type="button"
      className={`lp-vn__optbtn ${prefix}__optbtn`}
      disabled={!o.enabled}
      onClick={() => send({ t: 'dialogueChoose', optionId: o.id })}
    >
      <span className={`lp-vn__num ${prefix}__num lp-num`}>{n}</span>
      <span className={`lp-vn__optbody ${prefix}__opttext`}>
        <span className="lp-vn__optline">
          {badge && o.check ? (
            <span className={`lp-vn__check ${prefix}__check`}>
              {props.mobile ? `${badge} · d20 ${t.signed(o.check.bonus)}` : `[${badge}]`}
            </span>
          ) : null}
          <span className="lp-vn__optlabel">{formatOptionText(t, o)}</span>
        </span>
        {o.check && !props.mobile ? (
          <span className={`lp-vn__draft ${prefix}__draft`}>
            <Glyph name="d20" />
            {t('ui.dialogue.draft', { bonus: t.signed(o.check.bonus), dc: o.check.dc, pct: t.pct(o.check.chance) })}
          </span>
        ) : null}
        {!o.enabled && o.reasons[0] ? (
          <span className={`lp-vn__reason ${prefix}__reason`}>
            {t(`rules.reason.${o.reasons[0].code}`, o.reasons[0].params)}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export function DialogueActions({ d, prefix }: { d: DialogueVM; prefix: DialogueClass }) {
  const { send, mobile } = useUi();
  const t = useT();
  if (d.options.length > 0) {
    return (
      <ol className={`lp-vn__opts ${prefix}__opts`}>
        {d.options.map((o, i) => (
          <li
            key={o.id}
            className={`lp-vn__opt ${prefix}__opt ${o.enabled ? '' : 'is-disabled'} ${o.check ? 'has-check' : ''}`}
          >
            <DialogueOptionButton o={o} n={i + 1} prefix={prefix} t={t} send={send} mobile={mobile} />
          </li>
        ))}
      </ol>
    );
  }
  if (!d.canContinue) return null;
  return (
    <button
      type="button"
      className={`lp-btn lp-btn--primary lp-vn__continue ${prefix}__continue`}
      onClick={() => send({ t: 'dialogueContinue' })}
    >
      {t('ui.dialogue.continue')}
      <kbd className="lp-kbd">Space</kbd>
    </button>
  );
}

interface FlankCharacter {
  name: string;
  portrait?: string | undefined;
}

interface FlankCharacterRaw {
  name: UiText;
  portrait?: string | undefined;
}

export function SplitDialogueStage(props: { d: DialogueVM; prefix: DialogueClass; chapter?: string | undefined }) {
  const t = useT();
  const { d, prefix, chapter } = props;
  const { mobile } = useUi();
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyId = useId();
  const memRef = useRef<{ dialogueId: string; left: FlankCharacterRaw | null; right: FlankCharacterRaw | null }>({
    dialogueId: d.dialogueId,
    left: null,
    right: null,
  });

  if (memRef.current.dialogueId !== d.dialogueId) {
    memRef.current = { dialogueId: d.dialogueId, left: null, right: null };
  }
  const historyScope = mobile ? `${d.dialogueId}:${d.nodeId}` : d.dialogueId;
  useEffect(() => {
    void historyScope;
    setHistoryOpen(false);
  }, [historyScope]);

  const partyData = useSessionValue(
    (vm, s) => {
      const actor = vm.portrait(d.actor);
      const partyIds = vm.party().members.map((m) => m.id);
      const npcId = s.getState().dialogue?.npc;
      const npc = npcId && npcId !== d.actor ? vm.portrait(npcId) : null;
      const speakerPortrait = d.speaker?.entity ? vm.portrait(d.speaker.entity)?.portrait : undefined;
      return {
        actor: actor ? { name: actor.name, portrait: actor.portrait } : null,
        npc: npc ? { name: npc.name, portrait: npc.portrait } : null,
        partyIds,
        speakerPortrait,
      };
    },
    undefined,
    [d.actor, d.speaker?.entity],
  );

  const last = d.history[d.history.length - 1];
  const line: UiText | undefined = d.line ?? last?.text;
  const earlier = d.line ? d.history : d.history.slice(0, -1);

  const isNarrator = !d.speaker;
  const isPartySpeaking =
    !!d.speaker &&
    (d.speaker.entity === d.actor || (!!d.speaker.entity && partyData.partyIds.includes(d.speaker.entity)));
  const isChoosing = d.options.length > 0;

  const speakerSide: SpeakerSide = isNarrator ? 'narrator' : isPartySpeaking ? 'left' : 'right';
  const speakerName = d.speaker ? t(d.speaker.name) : t('ui.dialogue.narrator');
  const resolvedSpeakerPortrait = d.speaker?.portrait ?? partyData.speakerPortrait;

  if (isPartySpeaking && d.speaker) {
    memRef.current.left = { name: d.speaker.name, portrait: resolvedSpeakerPortrait };
  } else if (!isNarrator && !isPartySpeaking && d.speaker) {
    memRef.current.right = { name: d.speaker.name, portrait: resolvedSpeakerPortrait };
  }

  const leftRaw: FlankCharacterRaw | null =
    isPartySpeaking && d.speaker
      ? { name: d.speaker.name, portrait: resolvedSpeakerPortrait }
      : (memRef.current.left ??
        (partyData.actor ? { name: partyData.actor.name, portrait: partyData.actor.portrait } : null));

  const rightRaw: FlankCharacterRaw | null =
    !isNarrator && !isPartySpeaking && d.speaker
      ? { name: d.speaker.name, portrait: resolvedSpeakerPortrait }
      : (memRef.current.right ??
        (partyData.npc ? { name: partyData.npc.name, portrait: partyData.npc.portrait } : null));

  const leftChar: FlankCharacter | null = leftRaw ? { name: t(leftRaw.name), portrait: leftRaw.portrait } : null;
  const rightChar: FlankCharacter | null = rightRaw ? { name: t(rightRaw.name), portrait: rightRaw.portrait } : null;

  const showRight = rightChar !== null;
  const leftActive = isPartySpeaking || isChoosing;
  const rightActive = !isNarrator && !isPartySpeaking && !isChoosing;

  return (
    <section
      className={`lp-vn ${prefix} ${speakerSide === 'narrator' && !showRight ? 'is-chronicle' : ''}`}
      aria-label={speakerName}
      data-speaker-side={speakerSide}
    >
      <div className="lp-vn__stage">
        {leftChar ? (
          <div className={`lp-vn__flank lp-vn__flank--left ${leftActive ? 'is-active' : 'is-dim'}`}>
            <div className="lp-vn__portrait lp-portrait-frame">
              <PortraitImg key={leftChar.portrait ?? leftChar.name} portrait={leftChar.portrait} name={leftChar.name} />
            </div>
            <div className="lp-vn__flankname lp-title">{leftChar.name}</div>
          </div>
        ) : (
          <div className="lp-vn__flank lp-vn__flank--spacer" aria-hidden />
        )}

        <div className="lp-vn__center" key={mobile ? historyScope : undefined}>
          <div
            className={`lp-vn__bubble lp-vn__bubble--${speakerSide}`}
            data-dialogue-bubble=""
            data-speaker-side={speakerSide}
          >
            <div className="lp-vn__bubble-head">
              <div className="lp-vn__tags">
                {chapter ? <span className="lp-vn__chapter">{chapter}</span> : null}
                <span className="lp-vn__ribbon lp-title">{speakerName}</span>
              </div>
              {earlier.length > 0 ? (
                <button
                  type="button"
                  className={`lp-vn__histbtn ${historyOpen ? 'is-open' : ''}`}
                  aria-label={t('ui.dialogue.history')}
                  aria-expanded={historyOpen}
                  aria-controls={historyId}
                  onClick={() => setHistoryOpen((open) => !open)}
                >
                  <Glyph name="history" />
                  <span>{t('ui.dialogue.history')}</span>
                  <span className="lp-vn__histcount lp-num">{earlier.length}</span>
                </button>
              ) : null}
            </div>

            {earlier.length > 0 ? (
              <ol id={historyId} className="lp-vn__history" aria-label={t('ui.dialogue.history')} hidden={!historyOpen}>
                {earlier.map((h, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: история диалога только растёт
                  <li key={i}>
                    {h.speaker ? <b>{t(h.speaker)}: </b> : null}
                    <span>{t(h.text)}</span>
                  </li>
                ))}
              </ol>
            ) : null}

            {line ? (
              <p className="lp-vn__text" aria-live="polite" aria-atomic="true">
                <span className="lp-vn__quote">{t(line)}</span>
              </p>
            ) : null}
          </div>

          <div className="lp-vn__dock">
            <DialogueActions d={d} prefix={prefix} />
          </div>
        </div>

        {showRight && rightChar ? (
          <div className={`lp-vn__flank lp-vn__flank--right ${rightActive ? 'is-active' : 'is-dim'}`}>
            <div className="lp-vn__portrait lp-portrait-frame">
              <PortraitImg
                key={rightChar.portrait ?? rightChar.name}
                portrait={rightChar.portrait}
                name={rightChar.name}
              />
            </div>
            <div className="lp-vn__flankname lp-title">{rightChar.name}</div>
          </div>
        ) : (
          <div className="lp-vn__flank lp-vn__flank--spacer" aria-hidden />
        )}
      </div>
    </section>
  );
}

export function DialogueBody(props: { d: DialogueVM }) {
  return <SplitDialogueStage d={props.d} prefix="lp-dlg" />;
}

export function DialogueView(_: SlotProps) {
  const d = useSessionValue((vm) => vm.dialogue());
  const rolling = useSessionValue((vm) => !!vm.pendingRoll());
  if (!d) return null;
  return (
    <div className={`lp-dlg-wrap lp-vn-wrap ${rolling ? 'is-behind' : ''}`} inert={rolling}>
      <DialogueBody d={d} />
    </div>
  );
}
