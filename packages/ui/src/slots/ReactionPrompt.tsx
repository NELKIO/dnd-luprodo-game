/**
 * Окно реакции (UX-5): что вызвало окно, что изменится («КД 11 → 16 · ячейка I 4 → 3 · реакция 1 → 0»), исход
 * атаки, выбор круга ячейки и три режима на будущее: «Спросить / Авто, если спасёт / Пропустить»
 * (`setReactionPolicy`). Решение уходит командой `reaction`.
 * Клавиатура: Enter / Space подтверждают выбранное действие (по умолчанию — «Применить»), стрелки перемещают
 * фокус между кнопками, кругами ячеек и режимом на будущее, Esc пропускает реакцию.
 */
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { reactionPromptVM } from '../adapters/reaction';
import { ArtIcon, PortraitImg } from '../components/Art';
import { Glyph } from '../components/Glyph';
import { useModalFocus } from '../components/useModalFocus';
import { useSessionStateValue, useUi } from '../context';
import type { ReactionPolicy } from '../gameTypes';
import { useT } from '../i18n/useT';
import { isTypingTarget } from '../keyboard';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

const POLICIES: ReactionPolicy[] = ['ask', 'auto', 'off'];

export type ReactionFocus =
  { row: 'options'; index: number } | { row: 'actions'; index: 0 | 1 } | { row: 'policy'; index: number };

export function nextReactionFocus(
  cur: ReactionFocus,
  dir: 'left' | 'right' | 'up' | 'down',
  dims: { optionCount: number; policyCount: number },
): ReactionFocus {
  const rows: ReactionFocus['row'][] = [
    ...(dims.optionCount > 1 ? (['options'] as const) : []),
    'actions',
    ...(dims.policyCount > 0 ? (['policy'] as const) : []),
  ];
  const rowIndex = Math.max(0, rows.indexOf(cur.row));
  if (dir === 'up' || dir === 'down') {
    const nextRow = rows[Math.max(0, Math.min(rows.length - 1, rowIndex + (dir === 'down' ? 1 : -1)))] ?? 'actions';
    if (nextRow === cur.row) return cur;
    if (nextRow === 'options') return { row: 'options', index: Math.min(cur.index, dims.optionCount - 1) };
    if (nextRow === 'policy') return { row: 'policy', index: Math.min(cur.index, dims.policyCount - 1) };
    return { row: 'actions', index: cur.index > 0 ? 1 : 0 };
  }
  const delta = dir === 'right' ? 1 : -1;
  if (cur.row === 'actions') {
    return { row: 'actions', index: ((cur.index + delta + 2) % 2) as 0 | 1 };
  }
  if (cur.row === 'options' && dims.optionCount > 1) {
    return { row: 'options', index: (cur.index + delta + dims.optionCount) % dims.optionCount };
  }
  if (cur.row === 'policy' && dims.policyCount > 0) {
    return { row: 'policy', index: (cur.index + delta + dims.policyCount) % dims.policyCount };
  }
  return cur;
}

export function PolicySwitch(props: {
  who: string;
  reaction: string;
  policy: ReactionPolicy;
  canAuto: boolean;
  focusedPolicy?: ReactionPolicy;
  onFocusPolicy?(p: ReactionPolicy): void;
  onChange?(p: ReactionPolicy): void;
}) {
  const { send } = useUi();
  const t = useT();
  return (
    <div className="lp-seg">
      {POLICIES.map((p) => {
        const focused = props.focusedPolicy === p;
        return (
          <button
            key={p}
            type="button"
            data-reaction-policy={p}
            aria-pressed={props.policy === p}
            className={`lp-seg__opt ${props.policy === p ? 'is-active' : ''} ${focused ? 'is-kbd-focus' : ''}`}
            disabled={p === 'auto' && !props.canAuto}
            onFocus={() => props.onFocusPolicy?.(p)}
            onClick={() =>
              props.onChange
                ? props.onChange(p)
                : send({ t: 'setReactionPolicy', actor: props.who, reaction: props.reaction, policy: p })
            }
          >
            {t(`ui.reaction.policy.${p}`)}
          </button>
        );
      })}
    </div>
  );
}

export function ReactionPrompt(_: SlotProps) {
  const { send, store, captureKeyboard } = useUi();
  const t = useT();
  const vm = useSessionStateValue((vms, s) => {
    const prompt = s.getState().pendingReaction;
    // The rules may be several beats ahead of the visible walk/attack.
    if (!prompt || s.presentation.queued().some((e) => e.t === 'reactionPrompt' && e.prompt.id === prompt.id))
      return null;
    return reactionPromptVM(s, { vm: vms });
  });
  const [selection, setSelection] = useState<{ promptId: string; option: string } | null>(null);
  const [focus, setFocus] = useState<{ promptId: string; target: ReactionFocus } | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const interactive = !!vm && captureKeyboard !== false;
  useModalFocus(rootRef, interactive);
  const tip = useTip(vm?.tooltip);

  const activeFocus: ReactionFocus =
    vm && focus?.promptId === vm.promptId ? focus.target : { row: 'actions', index: 0 };

  const enabledPolicies: ReactionPolicy[] = vm ? POLICIES.filter((p) => p !== 'auto' || vm.canAuto) : [];
  const option = vm && selection?.promptId === vm.promptId ? selection.option : undefined;
  const chosen = vm ? (vm.options.find((o) => o.id === option) ?? vm.options[0]) : undefined;

  const [preference, setPreference] = useState<{ promptId: string; policy: ReactionPolicy } | null>(null);
  const nextPolicy = vm && preference?.promptId === vm.promptId ? preference.policy : undefined;
  const accept = useCallback(() => {
    if (!vm) return;
    send({
      t: 'reaction',
      promptId: vm.promptId,
      accept: true,
      ...(chosen ? { option: chosen.id } : {}),
      ...(nextPolicy && { nextPolicy }),
    });
  }, [chosen, send, vm, nextPolicy]);

  const decline = useCallback(() => {
    if (!vm) return;
    send({ t: 'reaction', promptId: vm.promptId, accept: false, ...(nextPolicy && { nextPolicy }) });
  }, [send, vm, nextPolicy]);

  // Переносим реальный DOM-фокус на выбранный элемент реакции при появлении нового окна или переходе стрелками.
  useEffect(() => {
    if (!interactive || !vm) return;
    const el = rootRef.current;
    if (!el) return;
    let selector = '[data-reaction-action="accept"]';
    if (activeFocus.row === 'actions') {
      selector = activeFocus.index === 0 ? '[data-reaction-action="accept"]' : '[data-reaction-action="decline"]';
    } else if (activeFocus.row === 'options') {
      const optId = vm.options[activeFocus.index]?.id;
      if (optId) selector = `[data-reaction-option="${CSS.escape(optId)}"]`;
    } else if (activeFocus.row === 'policy') {
      const pol = enabledPolicies[activeFocus.index];
      if (pol) selector = `[data-reaction-policy="${pol}"]`;
    }
    const btn = el.querySelector<HTMLButtonElement>(selector);
    if (btn && document.activeElement !== btn) btn.focus({ preventScroll: true });
  }, [activeFocus, enabledPolicies, interactive, vm]);

  useEffect(() => {
    if (!interactive || !vm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const w = store.get().windows;
      if (w.pause || w.mainMenu || w.settings) return;
      const code = e.code;
      if (code === 'Escape') {
        if (document.querySelector('.lp-tip.is-pinned')) return;
        e.preventDefault();
        e.stopPropagation();
        decline();
        return;
      }
      if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowUp' || code === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        const dir =
          code === 'ArrowLeft' ? 'left' : code === 'ArrowRight' ? 'right' : code === 'ArrowUp' ? 'up' : 'down';
        const next = nextReactionFocus(activeFocus, dir, {
          optionCount: vm.options.length,
          policyCount: enabledPolicies.length,
        });
        setFocus({ promptId: vm.promptId, target: next });
        if (next.row === 'options') {
          const picked = vm.options[next.index];
          if (picked) setSelection({ promptId: vm.promptId, option: picked.id });
        }
        return;
      }
      if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        if (activeFocus.row === 'actions') {
          if (activeFocus.index === 0) accept();
          else decline();
        } else if (activeFocus.row === 'options') {
          accept();
        } else if (activeFocus.row === 'policy') {
          const pol = enabledPolicies[activeFocus.index];
          if (pol) setPreference({ promptId: vm.promptId, policy: pol });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [accept, activeFocus, decline, enabledPolicies, interactive, store, vm]);

  if (!vm) return null;
  const effect = chosen?.effect ?? vm.effect;
  const changes = chosen?.changes ?? vm.changes;
  const damageGlyph = {
    fire: 'flame',
    cold: 'frost',
    lightning: 'lightning',
    radiant: 'sun',
    necrotic: 'skull',
    thunder: 'shatter',
    acid: 'droplet',
    poison: 'flask',
    psychic: 'ghost',
    force: 'magicBolt',
    piercing: 'daggers',
    slashing: 'sword',
    bludgeoning: 'fist',
  } as const;
  const whoName = t(vm.whoName);
  const focusedPolicy = activeFocus.row === 'policy' ? enabledPolicies[activeFocus.index] : undefined;
  return (
    <div className="lp-reaction-wrap">
      <section
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="lp-reaction lp-frame"
        aria-label={t('ui.reaction.title')}
      >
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
        {effect ? (
          <div
            className="lp-reaction__effect"
            data-reaction-effect=""
            style={
              effect.damageType ? ({ '--kw-color': `var(--dmg-${effect.damageType})` } as CSSProperties) : undefined
            }
          >
            <Glyph name={effect.damageType ? damageGlyph[effect.damageType] : 'reaction'} />
            <span>{t(effect.text)}</span>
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
        {vm.optionHeading && chosen ? (
          <div className="lp-reaction__options">
            <span className="lp-reaction__optlabel">{t(vm.optionHeading)}</span>
            {vm.options.length === 1 ? (
              <span>{t(chosen.label)}</span>
            ) : (
              <div className="lp-seg" style={{ display: 'flex', flexWrap: 'wrap', overflowWrap: 'anywhere' }}>
                {vm.options.map((o, idx) => (
                  <button
                    key={o.id}
                    type="button"
                    data-reaction-option={o.id}
                    className={`lp-seg__opt ${chosen.id === o.id ? 'is-active' : ''} ${activeFocus.row === 'options' && activeFocus.index === idx ? 'is-kbd-focus' : ''}`}
                    onFocus={() => setFocus({ promptId: vm.promptId, target: { row: 'options', index: idx } })}
                    onClick={() => setSelection({ promptId: vm.promptId, option: o.id })}
                  >
                    {t(o.label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
        <div className="lp-reaction__actions">
          <button
            type="button"
            data-reaction-action="accept"
            className={`lp-btn lp-btn--primary ${activeFocus.row === 'actions' && activeFocus.index === 0 ? 'is-kbd-focus' : ''}`}
            onFocus={() => setFocus({ promptId: vm.promptId, target: { row: 'actions', index: 0 } })}
            onClick={accept}
          >
            {t('ui.reaction.accept')}
          </button>
          <button
            type="button"
            data-reaction-action="decline"
            className={`lp-btn lp-btn--ghost ${activeFocus.row === 'actions' && activeFocus.index === 1 ? 'is-kbd-focus' : ''}`}
            onFocus={() => setFocus({ promptId: vm.promptId, target: { row: 'actions', index: 1 } })}
            onClick={decline}
          >
            {t('ui.reaction.decline')}
          </button>
        </div>
        <footer className="lp-reaction__policy">
          <span>{t('ui.reaction.policy')}</span>
          <PolicySwitch
            who={vm.who}
            reaction={vm.reaction}
            policy={nextPolicy ?? vm.policy}
            onChange={(policy) => setPreference({ promptId: vm.promptId, policy })}
            canAuto={vm.canAuto}
            focusedPolicy={focusedPolicy}
            onFocusPolicy={(p) => {
              const idx = enabledPolicies.indexOf(p);
              if (idx >= 0) setFocus({ promptId: vm.promptId, target: { row: 'policy', index: idx } });
            }}
          />
        </footer>
      </section>
    </div>
  );
}
