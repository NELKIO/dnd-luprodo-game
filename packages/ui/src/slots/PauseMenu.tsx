/**
 * Пауза (Esc) и настройки: язык, громкость, масштаб интерфейса, меньше анимации, домашние правила.
 * Домашние правила в игре только показываются (команды смены в контракте нет) — меняются при новой игре
 * в главном меню и уходят хабу через `onNewGame`.
 */
import { type ReactNode, useRef } from 'react';
import { Btn, SectionTitle, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useModalFocus } from '../components/useModalFocus';
import { useSessionValue, useSettings, useUi, useWindows } from '../context';
import { HOUSE_RULE_KEYS, type HouseRules } from '../gameTypes';
import { LANGS, useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { useVisualStyle, VisualStylePicker } from '../visualStyle';
import { ForkButton } from './TurnForkPanel';

function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="lp-setting">
      <span className="lp-setting__label">{props.label}</span>
      <span className="lp-setting__control">{props.children}</span>
    </div>
  );
}

function Toggle(props: { on: boolean; onChange?: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      className={`lp-toggle ${props.on ? 'is-on' : ''}`}
      disabled={props.disabled}
      onClick={() => props.onChange?.(!props.on)}
    >
      <span className="lp-toggle__knob" />
    </button>
  );
}

function Slider(props: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange(v: number): void;
  label: string;
  previewSfx?: boolean;
}) {
  const percent = `${Math.round(props.value * 100)}%`;
  return (
    <span className="lp-slider">
      <input
        type="range"
        aria-label={props.label}
        aria-valuetext={percent}
        data-sfx-preview={props.previewSfx || undefined}
        min={props.min ?? 0}
        max={props.max ?? 1}
        step={props.step ?? 0.05}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.currentTarget.value))}
      />
      <output className="lp-num">{percent}</output>
    </span>
  );
}

/** Панель настроек; `rules` — правила текущей игры (в игре — только чтение) или черновик новой игры. */
export function SettingsPanel(props: { rules: HouseRules; editRules?: (r: HouseRules) => void }) {
  const { setSettings, mobile } = useUi();
  const settings = useSettings();
  const style = useVisualStyle();
  const t = useT();
  const vol = (k: keyof typeof settings.volume) => (v: number) =>
    setSettings((s) => ({ ...s, volume: { ...s.volume, [k]: v } }));
  return (
    <div className="lp-settings">
      <div className="lp-settings__col">
        <SectionTitle>{t('ui.settings.language')}</SectionTitle>
        <div className="lp-seg">
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              className={`lp-seg__opt ${settings.lang === l ? 'is-active' : ''}`}
              onClick={() => setSettings((s) => ({ ...s, lang: l }))}
            >
              {t(`ui.settings.lang.${l}`)}
            </button>
          ))}
        </div>
        <SectionTitle>{t('ui.settings.volume')}</SectionTitle>
        <Row label={t('ui.settings.mute')}>
          <Toggle
            on={settings.muted ?? false}
            label={t('ui.settings.mute')}
            onChange={(muted) => setSettings((s) => ({ ...s, muted }))}
          />
        </Row>
        {(['master', 'music', 'sfx'] as const).map((k) => (
          <Row key={k} label={t(`ui.settings.volume.${k}`)}>
            <Slider
              value={settings.volume[k]}
              onChange={vol(k)}
              label={t(`ui.settings.volume.${k}`)}
              previewSfx={k === 'sfx'}
            />
          </Row>
        ))}
        <SectionTitle>{t('ui.settings.interface')}</SectionTitle>
        {!mobile ? (
          <>
            <Row label={t('ui.settings.uiScale')}>
              <Slider
                value={settings.uiScale}
                min={0.7}
                max={1.4}
                step={0.05}
                label={t('ui.settings.uiScale')}
                onChange={(v) => setSettings((s) => ({ ...s, uiScale: v }))}
              />
            </Row>
            <div className="lp-seg lp-scale-steps">
              {[75, 85, 100, 115, 130].map((percent) => (
                <button
                  type="button"
                  key={percent}
                  className={`lp-seg__opt ${settings.uiScale === percent / 100 ? 'is-active' : ''}`}
                  aria-pressed={settings.uiScale === percent / 100}
                  onClick={() => setSettings((s) => ({ ...s, uiScale: percent / 100 }))}
                >
                  {`${percent}%`}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {(['confirmRisk', 'confirmEndTurn'] as const).map((key) => (
          <Row key={key} label={t(`ui.settings.${key}`)}>
            <Toggle
              on={settings[key] !== false}
              label={t(`ui.settings.${key}`)}
              onChange={(v) => setSettings((s) => ({ ...s, [key]: v }))}
            />
          </Row>
        ))}
        <Row label={t('ui.settings.reducedMotion')}>
          <Toggle
            on={settings.reducedMotion}
            label={t('ui.settings.reducedMotion')}
            onChange={(v) => setSettings((s) => ({ ...s, reducedMotion: v }))}
          />
        </Row>
        <small className="lp-settings__motion-hint">{t('ui.settings.motionHint')}</small>
      </div>
      <div className="lp-settings__col">
        <SectionTitle>{t('ui.settings.visualStyle')}</SectionTitle>
        <VisualStylePicker lang={settings.lang} />
        {!mobile && (
          <>
            <SectionTitle>{t('ui.settings.camera')}</SectionTitle>
            <div className="lp-camera-hint">
              {style !== 'classic' && (
                <span>
                  <kbd>{t('ui.camera.flyKey')}</kbd> {t('ui.camera.fly')}
                </span>
              )}
              <span>
                <kbd>R/F</kbd> {t('ui.camera.height')}
              </span>
              <span>
                <kbd>H</kbd> {t('ui.camera.center')}
              </span>
              <span>
                <kbd>{t('ui.settings.rmb')}</kbd> {t('ui.camera.look')}
              </span>
            </div>
          </>
        )}
        <SectionTitle>{t('ui.settings.houseRules')}</SectionTitle>
        {HOUSE_RULE_KEYS.map((k) => (
          <Row key={k} label={t(`ui.settings.hr.${k}`)}>
            <Toggle
              on={props.rules[k]}
              label={t(`ui.settings.hr.${k}`)}
              disabled={!props.editRules}
              onChange={(v) => props.editRules?.({ ...props.rules, [k]: v })}
            />
          </Row>
        ))}
        {!props.editRules ? (
          <p className="lp-settings__note">
            <Glyph name="lock" /> {t('ui.settings.houseRules.locked')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Меню паузы — модальный диалог: фокус внутри, Tab по кругу, при закрытии — обратно. */
function PauseNav(props: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useModalFocus(ref);
  return (
    <nav ref={ref} className="lp-pause lp-frame" role="dialog" aria-modal="true" aria-label={props.label} tabIndex={-1}>
      {props.children}
    </nav>
  );
}

export function PauseMenu(_: SlotProps) {
  const { setWindows, hub } = useUi();
  const windows = useWindows();
  const rules = useSessionValue((_vm, s) => s.getState().houseRules);
  const t = useT();
  if (!windows.pause) return null;
  const close = () => setWindows((w) => ({ ...w, pause: false, settings: false }));
  if (windows.settings)
    return (
      <div className="lp-modal">
        <Window
          className="lp-settings-window"
          title={t('ui.settings.title')}
          onClose={() => setWindows((w) => ({ ...w, settings: false }))}
        >
          <SettingsPanel rules={rules} />
        </Window>
      </div>
    );
  return (
    <div className="lp-modal">
      <PauseNav label={t('ui.menu.pause')}>
        <h2 className="lp-title lp-pause__title">{t('ui.menu.pause')}</h2>
        <Btn variant="primary" onClick={close} hotkey="Esc">
          {t('ui.menu.resume')}
        </Btn>
        <ForkButton />
        {hub.battle && (
          <Btn onClick={hub.battle.lobby}>
            {t(hub.battle.returnTo ? `ui.endScreen.${hub.battle.returnTo}` : 'ui.endScreen.lobby')}
          </Btn>
        )}
        {hub.onQuickSave ? (
          <Btn
            onClick={() => {
              close();
              hub.onQuickSave?.();
            }}
            hotkey="F5"
          >
            {t('ui.menu.quickSave')}
          </Btn>
        ) : null}
        {hub.onQuickLoad ? (
          <Btn
            disabled={hub.canQuickLoad === false}
            onClick={() => {
              close();
              hub.onQuickLoad?.();
            }}
            hotkey="F8"
          >
            {t('ui.menu.quickLoad')}
          </Btn>
        ) : null}
        {hub.onOpenSaves ? (
          <button
            type="button"
            className="lp-btn"
            data-pause-saves
            onClick={() => {
              close();
              hub.onOpenSaves?.();
            }}
          >
            {t('ui.pause.saves')}
          </button>
        ) : null}
        <Btn onClick={() => setWindows((w) => ({ ...w, settings: true }))}>{t('ui.menu.settings')}</Btn>
        {hub.onNextSkin ? (
          <Btn onClick={() => hub.onNextSkin?.()} hotkey="F9">
            {t('ui.menu.nextSkin')}
          </Btn>
        ) : null}
        <Btn
          variant="ghost"
          onClick={() => {
            setWindows((w) => ({ ...w, pause: false, mainMenu: true }));
            hub.onMainMenu?.();
          }}
        >
          {t('ui.menu.mainMenu')}
        </Btn>
      </PauseNav>
    </div>
  );
}
