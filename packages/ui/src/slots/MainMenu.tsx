/**
 * Главное меню: арт пролога, название, «Продолжить / Новая игра / Настройки / Авторы». «Новая игра» отдаёт хабу
 * выбранные в настройках домашние правила (`onNewGame`).
 */
import { type CSSProperties, useState } from 'react';
import { useArt } from '../art';
import { Btn, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useUi, useUiState } from '../context';
import type { HouseRules } from '../gameTypes';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { SettingsPanel } from './PauseMenu';

export function MainMenu(_: SlotProps) {
  const { session, setWindows, hub } = useUi();
  const open = useUiState((s) => !!s.windows.mainMenu);
  const settings = useUiState((s) => !!s.windows.settings);
  const t = useT();
  const art = useArt();
  const [rules, setRules] = useState<HouseRules>(() => ({ ...session.getState().houseRules }));
  if (!open) return null;
  const setSettings = (v: boolean) => setWindows((w) => ({ ...w, settings: v || undefined }));
  const bg = art.panel('panel-prologue-01');
  const party = art.panel('panel-prologue-04');
  return (
    <div
      className="lp-mainmenu"
      style={
        {
          '--menu-art': bg ? `url("${bg}")` : 'none',
          '--menu-art-2': party ? `url("${party}")` : 'none',
        } as CSSProperties
      }
    >
      <div className="lp-mainmenu__art" />
      <div className="lp-mainmenu__art2" />
      <div className="lp-mainmenu__panel">
        <h1 className="lp-mainmenu__title lp-title">{t('ui.menu.title')}</h1>
        <div className="lp-mainmenu__subtitle">
          <Glyph name="sword" />
          {t('ui.menu.subtitle')}
        </div>
        <p className="lp-mainmenu__tagline">{t('ui.menu.tagline')}</p>
        <nav className="lp-mainmenu__nav">
          <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, mainMenu: false }))}>
            {t('ui.menu.continue')}
          </Btn>
          <Btn onClick={() => hub.onNewGame?.(rules)} disabled={!hub.onNewGame}>
            {t('ui.menu.newGame')}
          </Btn>
          <Btn onClick={() => setSettings(true)}>{t('ui.menu.settings')}</Btn>
          <Btn variant="ghost" disabled>
            {t('ui.menu.credits')}
          </Btn>
        </nav>
      </div>
      {settings ? (
        <div className="lp-modal">
          <Window className="lp-settings-window" title={t('ui.settings.title')} onClose={() => setSettings(false)}>
            <SettingsPanel rules={rules} editRules={setRules} />
          </Window>
        </div>
      ) : null}
    </div>
  );
}
