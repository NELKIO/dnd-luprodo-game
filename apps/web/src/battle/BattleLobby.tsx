/**
 * Лобби тактического симулятора битв (PvE / PvP Hotseat / Co-op / AI vs AI):
 * выбор арены (4 карты), атмосферы (`sakura`/`twilight`), режима боя, сида и домашних правил;
 * слева — команда Альфа (сохранённый ростер, 6 архетипов, 4 героя-пресета, кнопка редактора);
 * справа — команда Бета (пресеты стычек, бестиарий из 12 монстров, в PvP — также герои для P2);
 * внизу — сводка сил, живая валидация `validateBattleConfig` и запуск битвы.
 */
import { BATTLE_HERO_PRESETS } from '@luprodo/content';
import {
  type BattleArchetypeId,
  type BattleConfig,
  type CharacterDraft,
  type CombatantSlot,
  listCustomCharacters,
  listEncounterPresets,
  PRESET_BATTLE_ARCHETYPES,
  type TeamSide,
  type ValidationError,
  validateBattleConfig,
} from '@luprodo/game';
import { DEFAULT_HOUSE_RULES, type HouseRules } from '@luprodo/rules';
import { Glyph, type Translate } from '@luprodo/ui';
import { useEffect, useMemo, useState } from 'react';
import { appContent, appT, creatureName, portraitUrl } from '../content';
import { type AtmospherePreset, type Lang, PRESETS } from '../url';
import {
  applyBattleMode,
  applyEncounterPreset,
  BATTLE_MODES,
  CONTROLLERS,
  clearTeam,
  createInitialBattleConfig,
  formatCr,
  HOUSE_RULE_KEYS,
  MAX_ALPHA_SLOTS,
  MAX_BETA_SLOTS,
  makeArchetypeSlot,
  makeCustomSlot,
  makeTemplateSlot,
  randomSeed,
  removeSlot,
  resolveArenas,
  resolveEnemies,
  type SlotController,
  setSlotController,
  slotStats,
  summarizeTeam,
  toggleHouseRule,
} from './lobbyModel';
import './battleLobby.css';

export interface BattleLobbyProps {
  lang: Lang;
  initialConfig?: BattleConfig;
  onBack(): void;
  onOpenCreator(): void;
  onStart(config: BattleConfig): void;
  onLang?(lang: Lang): void;
}

type AlphaSourceTab = 'roster' | 'archetypes' | 'heroes';
type BetaSourceTab = 'bestiary' | 'heroes';

function slotTitle(slot: CombatantSlot, t: Translate): string {
  if (slot.displayName) return slot.displayName;
  if (slot.source.kind === 'custom') return slot.source.draft.name;
  return creatureName(t, slot.source.templateId);
}

function slotMeta(slot: CombatantSlot, t: Translate): string {
  const content = appContent();
  const st = slotStats(slot, content);
  if (slot.source.kind === 'custom') {
    const cls = content.classes[slot.source.draft.classId];
    return `${cls ? t(cls.name) : slot.source.draft.classId} ${slot.source.draft.level} · HP ${st.hp} · AC ${st.ac}`;
  }
  const parts: string[] = [];
  if (st.cr !== undefined) parts.push(`CR ${formatCr(st.cr)}`);
  else if (st.level) parts.push(`${t('ui.lobby.lvl')} ${st.level}`);
  parts.push(`HP ${st.hp}`, `AC ${st.ac}`);
  return parts.join(' · ');
}

function lobbyErrorText(t: Translate, e: ValidationError): string {
  const root = e.field.split('.')[0] ?? e.field;
  const key = `ui.lobby.err.${root}.${e.code}`;
  if (t.has(key)) return t(key);
  const codeKey = `ui.lobby.err.${e.code}`;
  if (t.has(codeKey)) return `${e.field}: ${t(codeKey)}`;
  return `${e.field}: ${e.code}`;
}

export function BattleLobby({ lang, initialConfig, onBack, onOpenCreator, onStart, onLang }: BattleLobbyProps) {
  const content = appContent();
  const t = appT(lang);

  const arenas = useMemo(() => resolveArenas(content), [content]);
  const enemies = useMemo(() => resolveEnemies(content), [content]);
  const encounterPresets = useMemo(() => listEncounterPresets(content), [content]);

  const [roster, setRoster] = useState<CharacterDraft[]>(() => listCustomCharacters(undefined, content));
  const [config, setConfig] = useState<BattleConfig>(() => initialConfig ?? createInitialBattleConfig(content, roster));
  const [alphaTab, setAlphaTab] = useState<AlphaSourceTab>(() => (roster.length > 0 ? 'roster' : 'heroes'));
  const [betaTab, setBetaTab] = useState<BetaSourceTab>('bestiary');
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${t('ui.lobby.title')} · ${t('ui.hub.title')}`;
  }, [lang, t]);

  // Обновляем кастомный ростер при возврате в окно/вкладку.
  useEffect(() => {
    const refresh = () => setRoster(listCustomCharacters(undefined, content));
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [content]);

  // При выходе из PvP возвращаем вкладку Беты на бестиарий.
  useEffect(() => {
    if (config.mode !== 'pvp' && betaTab === 'heroes') setBetaTab('bestiary');
  }, [config.mode, betaTab]);

  const activeArena = useMemo(() => arenas.find((a) => a.id === config.arenaId) ?? arenas[0], [arenas, config.arenaId]);
  const alphaCap = Math.min(MAX_ALPHA_SLOTS, activeArena?.spawnCapacity.alpha ?? MAX_ALPHA_SLOTS);
  const betaCap = Math.min(MAX_BETA_SLOTS, Math.max(4, activeArena?.spawnCapacity.beta ?? MAX_BETA_SLOTS));

  const validation = useMemo(() => validateBattleConfig(config, content), [config, content]);
  const alphaSummary = useMemo(() => summarizeTeam(config.alpha, content), [config.alpha, content]);
  const betaSummary = useMemo(() => summarizeTeam(config.beta, content), [config.beta, content]);
  const houseRules: HouseRules = useMemo(() => ({ ...DEFAULT_HOUSE_RULES, ...config.houseRules }), [config.houseRules]);

  const addHeroTemplate = (team: TeamSide, templateId: string) => {
    const cap = team === 'alpha' ? alphaCap : betaCap;
    setConfig((c) => {
      if (c[team].length >= cap) return c;
      return { ...c, [team]: [...c[team], makeTemplateSlot(c, team, templateId)] };
    });
  };

  const addCustomDraft = (team: TeamSide, draft: CharacterDraft) => {
    const cap = team === 'alpha' ? alphaCap : betaCap;
    setConfig((c) => {
      if (c[team].length >= cap) return c;
      return { ...c, [team]: [...c[team], makeCustomSlot(c, team, draft)] };
    });
  };

  const addArchetype = (team: TeamSide, id: BattleArchetypeId) => {
    const cap = team === 'alpha' ? alphaCap : betaCap;
    const label = t(`ui.archetype.${id}`);
    setConfig((c) => {
      if (c[team].length >= cap) return c;
      return { ...c, [team]: [...c[team], makeArchetypeSlot(c, team, id, content, label)] };
    });
  };

  const setPreset = (preset: AtmospherePreset) => setConfig((c) => ({ ...c, preset }));

  const activeHouseRulesCount = HOUSE_RULE_KEYS.filter((k) => houseRules[k]).length;

  return (
    <div className={`bl bl--${config.preset}`} data-battle-lobby>
      <header className="bl-head">
        <div className="bl-head__nav">
          <button type="button" className="bl-btn bl-btn--ghost" onClick={onBack} data-lobby-back>
            <span aria-hidden>←</span> {t('ui.lobby.toMenu')}
          </button>
          <button type="button" className="bl-btn bl-btn--gold-outline" onClick={onOpenCreator} data-open-creator>
            <Glyph name="star" /> {t('ui.lobby.openCreator')}
          </button>
        </div>

        <div className="bl-head__title">
          <span className="bl-eyebrow">{t('ui.lobby.eyebrow')}</span>
          <h1>{t('ui.lobby.title')}</h1>
        </div>

        <div className="bl-head__controls">
          <fieldset className="bl-seg" aria-label={t('ui.lobby.mode')}>
            {BATTLE_MODES.map((m) => (
              <button
                type="button"
                key={m}
                aria-pressed={config.mode === m}
                onClick={() => setConfig((c) => applyBattleMode(c, m))}
                data-battle-mode={m}
              >
                {t(`ui.lobby.mode.${m}`)}
              </button>
            ))}
          </fieldset>

          {onLang ? (
            <fieldset className="bl-seg bl-seg--mini" aria-label={t('ui.hub.lang')}>
              {(['ru', 'en'] as const).map((l) => (
                <button type="button" key={l} aria-pressed={l === lang} onClick={() => onLang(l)} data-lang-btn={l}>
                  {l.toUpperCase()}
                </button>
              ))}
            </fieldset>
          ) : null}
        </div>
      </header>

      <div className="bl-scroll">
        {/* Верхняя полоса: 4 арены + атмосфера, сид и домашние правила */}
        <section className="bl-top" aria-label={t('ui.lobby.arenaSection')}>
          <div className="bl-top__head">
            <h2>
              <Glyph name="target" /> {t('ui.lobby.arenas')}
            </h2>
            <div className="bl-top__tools">
              <fieldset className="bl-seg" aria-label={t('ui.hub.atmosphere')}>
                {PRESETS.map((p) => (
                  <button
                    type="button"
                    key={p}
                    aria-pressed={config.preset === p}
                    onClick={() => setPreset(p)}
                    data-preset-toggle={p}
                  >
                    <span aria-hidden>{p === 'sakura' ? '☀' : '☾'}</span> {t(`ui.dev.${p}`)}
                  </button>
                ))}
              </fieldset>

              <label className="bl-seed">
                <span>{t('ui.lobby.seed')}</span>
                <input
                  value={config.seed}
                  maxLength={64}
                  onChange={(e) => setConfig((c) => ({ ...c, seed: e.target.value }))}
                  data-battle-seed
                />
                <button
                  type="button"
                  className="bl-icon-btn"
                  title={t('ui.lobby.randomizeSeed')}
                  aria-label={t('ui.lobby.randomizeSeed')}
                  onClick={() => setConfig((c) => ({ ...c, seed: randomSeed() }))}
                  data-battle-randomize
                >
                  <Glyph name="d20" />
                </button>
              </label>

              <button
                type="button"
                className="bl-btn"
                aria-expanded={rulesOpen}
                onClick={() => setRulesOpen((v) => !v)}
                data-house-rules-toggle
              >
                <Glyph name="gear" /> {t('ui.lobby.houseRules')} ({activeHouseRulesCount}/{HOUSE_RULE_KEYS.length})
              </button>
            </div>
          </div>

          <div className="bl-arenas">
            {arenas.map((arena) => {
              const selected = config.arenaId === arena.id;
              return (
                <button
                  type="button"
                  key={arena.id}
                  className="bl-arena"
                  aria-pressed={selected}
                  onClick={() => setConfig((c) => ({ ...c, arenaId: arena.id }))}
                  data-arena-card={arena.id}
                >
                  <div className="bl-arena__top">
                    <strong className="bl-arena__name">{t(arena.nameKey)}</strong>
                    <span className={`bl-badge ${arena.indoor ? 'bl-badge--violet' : 'bl-badge--sky'}`}>
                      {t(arena.indoor ? 'ui.lobby.indoor' : 'ui.lobby.outdoor')}
                    </span>
                  </div>
                  <div className="bl-arena__meta">
                    <span>
                      {arena.size.w}×{arena.size.d} {t('ui.creator.m')}
                    </span>
                    <span>
                      {t('ui.lobby.capacity', {
                        a: Math.min(MAX_ALPHA_SLOTS, arena.spawnCapacity.alpha),
                        b: Math.min(MAX_BETA_SLOTS, arena.spawnCapacity.beta),
                      })}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {rulesOpen ? (
            <div className="bl-rules" data-house-rules-panel>
              {HOUSE_RULE_KEYS.map((key) => (
                <label className="bl-rule" key={key}>
                  <input
                    type="checkbox"
                    checked={houseRules[key]}
                    onChange={() => setConfig((c) => toggleHouseRule(c, key))}
                    data-house-rule={key}
                  />
                  <span>{t(`ui.lobby.hr.${key}`)}</span>
                </label>
              ))}
            </div>
          ) : null}
        </section>

        {/* Две тактические колонки: Команда Альфа и Команда Бета */}
        <div className="bl-teams">
          {/* КОМАНДА АЛЬФА */}
          <section className="bl-panel bl-team bl-team--alpha" data-team="alpha" aria-label={t('ui.lobby.teamAlpha')}>
            <header className="bl-team__head">
              <div>
                <h2>
                  <Glyph name="shield" /> {t('ui.lobby.teamAlpha')}
                </h2>
                <span className="bl-team__count">
                  {config.alpha.length} / {alphaCap} · HP {alphaSummary.totalHp}
                </span>
              </div>
              <div className="bl-team__head-actions">
                <button type="button" className="bl-btn bl-btn--sm" onClick={onOpenCreator}>
                  + {t('ui.lobby.createChar')}
                </button>
                <button
                  type="button"
                  className="bl-btn bl-btn--sm bl-btn--ghost"
                  disabled={config.alpha.length === 0}
                  onClick={() => setConfig((c) => clearTeam(c, 'alpha'))}
                >
                  {t('ui.lobby.clear')}
                </button>
              </div>
            </header>

            <SlotList
              team="alpha"
              slots={config.alpha}
              mode={config.mode}
              t={t}
              onController={(slotId, ctrl) => setConfig((c) => setSlotController(c, 'alpha', slotId, ctrl))}
              onRemove={(slotId) => setConfig((c) => removeSlot(c, 'alpha', slotId))}
            />

            <div className="bl-picker">
              <div className="bl-picker__tabs" role="tablist">
                {(['roster', 'archetypes', 'heroes'] as const).map((tabId) => (
                  <button
                    type="button"
                    role="tab"
                    key={tabId}
                    aria-selected={alphaTab === tabId}
                    className="bl-tab"
                    onClick={() => setAlphaTab(tabId)}
                    data-alpha-tab={tabId}
                  >
                    {t(`ui.lobby.source.${tabId}`)}
                    {tabId === 'roster' ? ` (${roster.length})` : null}
                  </button>
                ))}
              </div>

              <HeroPickerBody
                tab={alphaTab}
                roster={roster}
                disabled={config.alpha.length >= alphaCap}
                t={t}
                onAddCustom={(d) => addCustomDraft('alpha', d)}
                onAddArchetype={(id) => addArchetype('alpha', id)}
                onAddHero={(id) => addHeroTemplate('alpha', id)}
                onOpenCreator={onOpenCreator}
              />
            </div>
          </section>

          {/* КОМАНДА БЕТА */}
          <section className="bl-panel bl-team bl-team--beta" data-team="beta" aria-label={t('ui.lobby.teamBeta')}>
            <header className="bl-team__head">
              <div>
                <h2>
                  <Glyph name="skull" /> {t('ui.lobby.teamBeta')}
                </h2>
                <span className="bl-team__count">
                  {config.beta.length} / {betaCap} · HP {betaSummary.totalHp}
                  {betaSummary.totalCr !== undefined ? ` · CR ${betaSummary.totalCr}` : ''}
                </span>
              </div>
              <div className="bl-team__head-actions">
                {config.mode === 'pvp' ? (
                  <fieldset className="bl-seg bl-seg--mini" aria-label={t('ui.lobby.betaSource')}>
                    <button
                      type="button"
                      aria-pressed={betaTab === 'bestiary'}
                      onClick={() => setBetaTab('bestiary')}
                      data-beta-tab="bestiary"
                    >
                      {t('ui.lobby.source.bestiary')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={betaTab === 'heroes'}
                      onClick={() => setBetaTab('heroes')}
                      data-beta-tab="heroes"
                    >
                      {t('ui.lobby.source.p2Heroes')}
                    </button>
                  </fieldset>
                ) : null}
                <button
                  type="button"
                  className="bl-btn bl-btn--sm bl-btn--ghost"
                  disabled={config.beta.length === 0}
                  onClick={() => setConfig((c) => clearTeam(c, 'beta'))}
                >
                  {t('ui.lobby.clear')}
                </button>
              </div>
            </header>

            <SlotList
              team="beta"
              slots={config.beta}
              mode={config.mode}
              t={t}
              onController={(slotId, ctrl) => setConfig((c) => setSlotController(c, 'beta', slotId, ctrl))}
              onRemove={(slotId) => setConfig((c) => removeSlot(c, 'beta', slotId))}
            />

            {betaTab === 'bestiary' ? (
              <div className="bl-picker">
                <div className="bl-presets">
                  <span className="bl-label">{t('ui.lobby.encounters')}</span>
                  <div className="bl-presets__row">
                    {encounterPresets.map((ep) => (
                      <button
                        type="button"
                        key={ep.id}
                        className="bl-pill"
                        onClick={() => setConfig((c) => applyEncounterPreset(c, ep.templateIds, betaCap))}
                        data-encounter-preset={ep.id}
                      >
                        {t(`ui.lobby.enc.${ep.id}`)}
                        <small>×{ep.templateIds.length}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bl-bestiary">
                  {enemies.map((enemy) => (
                    <button
                      type="button"
                      key={enemy.id}
                      className="bl-enemy"
                      disabled={config.beta.length >= betaCap}
                      onClick={() => addHeroTemplate('beta', enemy.templateId)}
                      data-bestiary-enemy={enemy.id}
                    >
                      <span className="bl-enemy__top">
                        <strong>{t(enemy.nameKey)}</strong>
                        <span className="bl-badge bl-badge--gold">CR {formatCr(enemy.cr)}</span>
                      </span>
                      <span className="bl-enemy__stats">
                        <span>HP {enemy.hp}</span>
                        <span>AC {enemy.ac}</span>
                        <span className={`bl-role bl-role--${enemy.role}`}>{t(`ui.lobby.role.${enemy.role}`)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bl-picker">
                <div className="bl-picker__tabs" role="tablist">
                  {(['roster', 'archetypes', 'heroes'] as const).map((tabId) => (
                    <button
                      type="button"
                      role="tab"
                      key={tabId}
                      aria-selected={alphaTab === tabId}
                      className="bl-tab"
                      onClick={() => setAlphaTab(tabId)}
                    >
                      {t(`ui.lobby.source.${tabId}`)}
                    </button>
                  ))}
                </div>
                <HeroPickerBody
                  tab={alphaTab}
                  roster={roster}
                  disabled={config.beta.length >= betaCap}
                  t={t}
                  onAddCustom={(d) => addCustomDraft('beta', d)}
                  onAddArchetype={(id) => addArchetype('beta', id)}
                  onAddHero={(id) => addHeroTemplate('beta', id)}
                  onOpenCreator={onOpenCreator}
                />
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Нижняя панель запуска */}
      <footer className="bl-launch">
        <div className="bl-launch__summary">
          <div className="bl-launch__vs">
            <span className="bl-launch__side bl-launch__side--alpha">
              {t('ui.lobby.teamAlpha')}: <b>{alphaSummary.count}</b> ({alphaSummary.totalHp} HP)
            </span>
            <span className="bl-launch__sep" aria-hidden>
              VS
            </span>
            <span className="bl-launch__side bl-launch__side--beta">
              {t('ui.lobby.teamBeta')}: <b>{betaSummary.count}</b> ({betaSummary.totalHp} HP)
            </span>
          </div>
          <div className="bl-launch__meta">
            <span>{activeArena ? t(activeArena.nameKey) : config.arenaId}</span>
            <span>·</span>
            <span>{t(`ui.lobby.mode.${config.mode}`)}</span>
            <span>·</span>
            <span>{t(`ui.lobby.modeHint.${config.mode}`)}</span>
          </div>
          {!validation.ok ? (
            <div className="bl-launch__errors" role="alert" data-lobby-errors>
              {validation.errors.slice(0, 3).map((e) => (
                <span key={`${e.field}:${e.code}`}>
                  <Glyph name="warning" /> {lobbyErrorText(t, e)}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="bl-start"
          disabled={!validation.ok}
          onClick={() => {
            if (validation.ok) onStart(config);
          }}
          data-battle-start
        >
          <Glyph name="sword" /> {t('ui.lobby.startBattle')}
        </button>
      </footer>
    </div>
  );
}

function SlotList(props: {
  team: TeamSide;
  slots: readonly CombatantSlot[];
  mode: BattleConfig['mode'];
  t: Translate;
  onController(slotId: string, ctrl: SlotController): void;
  onRemove(slotId: string): void;
}) {
  const content = appContent();
  if (props.slots.length === 0) {
    return (
      <div className="bl-slots bl-slots--empty" data-team-slots={props.team}>
        {props.t('ui.lobby.emptyTeam')}
      </div>
    );
  }
  return (
    <div className="bl-slots" data-team-slots={props.team}>
      {props.slots.map((slot) => {
        const st = slotStats(slot, content);
        const src = portraitUrl(st.portrait);
        return (
          <div className="bl-slot" key={slot.slotId} data-slot-id={slot.slotId}>
            <div className="bl-slot__avatar" aria-hidden>
              {src ? <img src={src} alt="" /> : <Glyph name={props.team === 'alpha' ? 'shield' : 'skull'} />}
            </div>
            <div className="bl-slot__info">
              <strong>{slotTitle(slot, props.t)}</strong>
              <small>{slotMeta(slot, props.t)}</small>
            </div>
            <select
              className="bl-slot__ctrl"
              value={slot.controller}
              disabled={props.mode === 'spectate'}
              aria-label={props.t('ui.lobby.controller')}
              onChange={(e) => props.onController(slot.slotId, e.target.value as SlotController)}
              data-slot-controller={slot.slotId}
            >
              {CONTROLLERS.map((ctrl) => (
                <option key={ctrl} value={ctrl}>
                  {props.t(`ui.lobby.ctrl.${ctrl}`)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="bl-slot__del"
              aria-label={props.t('ui.lobby.remove')}
              onClick={() => props.onRemove(slot.slotId)}
              data-slot-remove={slot.slotId}
            >
              <Glyph name="close" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function HeroPickerBody(props: {
  tab: AlphaSourceTab;
  roster: readonly CharacterDraft[];
  disabled: boolean;
  t: Translate;
  onAddCustom(draft: CharacterDraft): void;
  onAddArchetype(id: BattleArchetypeId): void;
  onAddHero(templateId: string): void;
  onOpenCreator(): void;
}) {
  const content = appContent();
  if (props.tab === 'roster') {
    if (props.roster.length === 0) {
      return (
        <div className="bl-empty-roster">
          <p>{props.t('ui.lobby.noCustom')}</p>
          <button type="button" className="bl-btn bl-btn--gold-outline" onClick={props.onOpenCreator}>
            <Glyph name="star" /> {props.t('ui.lobby.createChar')}
          </button>
        </div>
      );
    }
    return (
      <div className="bl-cards">
        {props.roster.map((d) => {
          const cls = content.classes[d.classId];
          const src = portraitUrl(d.appearance.portraitId);
          return (
            <button
              type="button"
              key={d.id}
              className="bl-pick"
              disabled={props.disabled}
              onClick={() => props.onAddCustom(d)}
              data-pick-custom={d.id}
            >
              {src ? <img className="bl-pick__img" src={src} alt="" /> : null}
              <span className="bl-pick__text">
                <strong>{d.name}</strong>
                <small>
                  {cls ? props.t(cls.name) : d.classId} · {props.t('ui.creator.levelShort', { level: d.level })}
                </small>
              </span>
              <span className="bl-pick__plus" aria-hidden>
                +
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (props.tab === 'archetypes') {
    return (
      <div className="bl-cards">
        {PRESET_BATTLE_ARCHETYPES.map((arch) => {
          const cls = content.classes[arch.classId];
          return (
            <button
              type="button"
              key={arch.id}
              className="bl-pick"
              disabled={props.disabled}
              onClick={() => props.onAddArchetype(arch.id)}
              data-pick-archetype={arch.id}
            >
              <span className="bl-pick__badge">
                <Glyph name={arch.classId === 'wizard' ? 'sparkles' : arch.classId === 'cleric' ? 'sun' : 'sword'} />
              </span>
              <span className="bl-pick__text">
                <strong>{props.t(`ui.archetype.${arch.id}`)}</strong>
                <small>
                  {cls ? props.t(cls.name) : arch.classId} · {props.t('ui.creator.levelShort', { level: arch.level })}
                </small>
              </span>
              <span className="bl-pick__plus" aria-hidden>
                +
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="bl-cards">
      {BATTLE_HERO_PRESETS.map((hero) => {
        const tpl = content.creatures[hero.templateId];
        if (!tpl) return null;
        const cls = content.classes[hero.classId];
        const src = portraitUrl(tpl.portrait);
        return (
          <button
            type="button"
            key={hero.templateId}
            className="bl-pick"
            disabled={props.disabled}
            onClick={() => props.onAddHero(hero.templateId)}
            data-pick-hero={hero.templateId}
          >
            {src ? <img className="bl-pick__img" src={src} alt="" /> : null}
            <span className="bl-pick__text">
              <strong>{props.t(tpl.name)}</strong>
              <small>
                {cls ? props.t(cls.name) : hero.classId} · {props.t(`ui.lobby.heroRole.${hero.role}`)} · HP {tpl.hp.max}
              </small>
            </span>
            <span className="bl-pick__plus" aria-hidden>
              +
            </span>
          </button>
        );
      })}
    </div>
  );
}
