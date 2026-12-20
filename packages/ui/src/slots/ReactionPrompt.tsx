/**
 * Окно реакции (UX-5): что вызвало окно, что изменится («КД 11 → 16 · ячейка I 4 → 3 · реакция 1 → 0»), исход
 * атаки, выбор круга ячейки и три режима на будущее: «Спросить / Авто, если спасёт / Пропустить»
 * (`setReactionPolicy`). Решение уходит командой `reaction`.
 */
import { type CSSProperties, useState } from 'react';
import { reactionPromptVM } from '../adapters/reaction';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Btn } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi } from '../context';
import type { ReactionPolicy } from '../gameTypes';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

const POLICIES: ReactionPolicy[] = ['ask', 'auto', 'off'];

export function PolicySwitch(props: { who: string; reaction: string; policy: ReactionPolicy; canAuto: boolean }) {
  const { send } = useUi();
  const t = useT();
  return (
    <div className="lp-seg">
      {POLICIES.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={props.policy === p}
          className={`lp-seg__opt ${props.policy === p ? 'is-active' : ''}`}
          disabled={p === 'auto' && !props.canAuto}
          onClick={() => send({ t: 'setReactionPolicy', actor: props.who, reaction: props.reaction, policy: p })}
        >
          {t(`ui.reaction.policy.${p}`)}
        </button>
      ))}
    </div>
  );
}

export function ReactionPrompt(_: SlotProps) {
  const { send } = useUi();
  const t = useT();
  const vm = useSessionValue((vms, s) => reactionPromptVM(s, { vm: vms }));
  const [selection, setSelection] = useState<{ promptId: string; option: string } | null>(null);
  const tip = useTip(vm?.tooltip);
  if (!vm) return null;
  const option = selection?.promptId === vm.promptId ? selection.option : undefined;
  const chosen = vm.options.find((o) => o.id === option) ?? vm.options[0];
  const changes = chosen
    ? [...vm.changes.filter((c) => 'key' in c && c.key === 'ui.reaction.change.ac'), ...chosen.changes]
    : vm.changes;
  const whoName = t(vm.whoName);
  return (
    <div className="lp-reaction-wrap">
      <section className="lp-reaction lp-frame" aria-label={t('ui.reaction.title')}>
        <header className="lp-reaction__head">
          <span className="lp-reaction__portrait lp-portrait-frame">
            <PortraitImg portrait={vm.portrait} name={whoName} />
          </span>
          <div>
            <div className="lp-reaction__kicker">
              <Glyph name="reaction" /> {t('ui.reaction.title')} · {whoName}
            </div>
            <h2 className="lp-title lp-reaction__name" {...tip}>
              <ArtIcon icon={vm.icon} label={t(vm.name)} />
              {t(vm.name)}
            </h2>
          </div>
        </header>
        {vm.trigger ? <p className="lp-reaction__trigger">{t(vm.trigger)}</p> : null}
        {vm.effect ? (
          <div
            className="lp-reaction__effect"
            data-reaction-effect=""
            style={
              vm.effect.damageType
                ? ({ '--kw-color': `var(--dmg-${vm.effect.damageType})` } as CSSProperties)
                : undefined
            }
          >
            <Glyph name={vm.effect.damageType === 'fire' ? 'flame' : 'sword'} />
            <span>{t(vm.effect.text)}</span>
          </div>
        ) : null}
        <div className="lp-reaction__changes">
          {changes.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: изменения упорядочены
            <span key={i} className="lp-reaction__change">
              {i > 0 ? <span className="lp-reaction__dot">·</span> : null}
              {t(c)}
            </span>
          ))}
        </div>
        {vm.outcome ? (
          <div className={`lp-reaction__outcome is-${vm.outcome}`}>
            <Glyph name={vm.outcome === 'miss' ? 'check' : 'warning'} />
            {t(`ui.reaction.outcome.${vm.outcome}`)}
          </div>
        ) : null}
        {vm.options.length > 1 ? (
          <div className="lp-reaction__options">
            <span className="lp-reaction__optlabel">{t('ui.reaction.slot')}</span>
            <div className="lp-seg">
              {vm.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={`lp-seg__opt ${chosen?.id === o.id ? 'is-active' : ''}`}
                  onClick={() => setSelection({ promptId: vm.promptId, option: o.id })}
                >
                  {t(o.label)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="lp-reaction__actions">
          <Btn
            variant="primary"
            onClick={() =>
              send({ t: 'reaction', promptId: vm.promptId, accept: true, ...(chosen ? { option: chosen.id } : {}) })
            }
          >
            {t('ui.reaction.accept')}
          </Btn>
          <Btn variant="ghost" onClick={() => send({ t: 'reaction', promptId: vm.promptId, accept: false })}>
            {t('ui.reaction.decline')}
          </Btn>
        </div>
        <footer className="lp-reaction__policy">
          <span>{t('ui.reaction.policy')}</span>
          <PolicySwitch who={vm.who} reaction={vm.reaction} policy={vm.policy} canAuto={vm.canAuto} />
        </footer>
      </section>
    </div>
  );
}
