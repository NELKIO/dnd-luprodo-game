/**
 * Лобби тактического симулятора битв (PvE / PvP Hotseat / Co-op / AI vs AI):
 * выбор арены, атмосферы (`sakura`/`twilight`), режима боя, сложности ИИ, сида и домашних правил;
 * слева — команда Альфа (мои герои, 8 именных героев Академии, 12 классовых архетипов, кнопка редактора);
 * справа — команда Бета (пресеты стычек, бестиарий, в PvP — также герои для P2);
 * внизу — сводка сил, живая валидация `validateBattlePlacement` и запуск битвы.
 */
import {
  AI_DIFFICULTIES,
  type BattleArchetypeId,
  type BattleConfig,
  type CharacterDraft,
  type CombatantSlot,
  listCustomCharacters,
  listEncounterPresets,
  ROSTER_KEY,
  type RoomMember,
  type TeamSide,
  type ValidationError,
  validateBattleConfig,
  validateBattlePlacement,
} from '@luprodo/game';
import { type ContentBundle, DEFAULT_HOUSE_RULES, type HouseRules, type MapDef } from '@luprodo/rules';
import { Glyph, type Translate } from '@luprodo/ui';
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { assetUrl } from '../baseUrl';
import { appContent, appT, creatureName } from '../content';
import { wt } from '../i18n/waveFeaturesLoc';
import { CUSTOM_MAPS_KEY } from '../mapEditor/customMapsStorage';
import { type AtmospherePreset, type Lang, PRESETS, type RoomInvite, selectAtmosphere } from '../url';
import { ArenaArt } from './ArenaArt';
import { portraitUrl } from './battlePortrait';
import { localBattleContent } from './customArenas';
import { fieldLoc } from './fieldLoc';
import {
  ARCHETYPE_LEVELS,
  type ArenaInfo,
  applyArena,
  applyBattleMode,
  applyEncounterPreset,
  arenaCaps,
  autoMatchBetaTeam,
  BATTLE_MODES,
  CONTROLLERS,
  cachedCharacterPreview,
  canPlayBell,
  clearTeam,
  configsEqual,
  createInitialBattleConfig,
  encounterBudget,
  FIELD_PRESETS,
  formatCr,
  HOUSE_RULE_KEYS,
  includeSavedHero,
  lairOwnerSlot,
  makeArchetypeSlot,
  makeCustomSlot,
  makeTemplateSlot,
  matchPartyLevel,
  mixedLevelRisk,
  randomSeed,
  removeSlot,
  resolveAcademyHeroes,
  resolveArenas,
  resolveClassArchetypes,
  resolveEnemies,
  setBell,
  setSlotController,
  slotPresetInfo,
  slotStats,
  summarizeTeam,
  toggleHouseRule,
} from './lobbyModel';
import { playerName, RoomActions, RoomBanner, RoomBrowser } from './OnlineLobby';
import { assignControllers, type OnlineMatch, OnlineRoom } from './onlineRoom';
import { readSquads, restoreSquad, SQUADS_KEY, type Squad, snapshotSquad, updateSquad } from './squadLibrary';
import './battleLobby.css';

export interface BattleLobbyProps {
  lang: Lang;
  initialConfig?: BattleConfig;
  betaManual?: boolean;
  returnHero?: CharacterDraft;
  onBack(): void;
  onOpenCreator(currentConfig: BattleConfig, betaManual: boolean): void;
  preferredPreset?: AtmospherePreset | undefined;
  onStart(config: BattleConfig, arena?: MapDef): void;
  invite?: RoomInvite;
  onInvite(invite?: RoomInvite): void;
  renderMatch(match: OnlineMatch, leave: () => void): ReactNode;
  renderCreator(close: () => void): ReactNode;
  onLang?(lang: Lang): void;
}

type AlphaSourceTab = 'roster' | 'heroes' | 'archetypes';
const HERO_PICKER_TABS: readonly AlphaSourceTab[] = ['roster', 'heroes', 'archetypes'];
type BetaSourceTab = 'bestiary' | 'heroes' | 'encounters';

function classDisplayName(cls: { id: string; name: string } | undefined, fallbackId: string, t: Translate): string {
  if (!cls) return fallbackId;
  const overrideKey = `ui.lobby.class.${cls.id}`;
  return t.has(overrideKey) ? t(overrideKey) : t(cls.name);
}

function slotTitle(slot: CombatantSlot, t: Translate, content: ReturnType<typeof appContent>): string {
  if (slot.source.kind === 'custom') {
    const preset = slotPresetInfo(slot);
    if (preset) {
      const cls = content.classes[slot.source.draft.classId];
      const shown = slot.displayName ?? slot.source.draft.name;
      const tRu = appT('ru');
      const tEn = appT('en');
      const defaults = new Set<string>([
        slot.source.draft.name,
        tRu(`ui.archetype.${preset.id}`),
        tEn(`ui.archetype.${preset.id}`),
      ]);
      if (cls) {
        defaults.add(tRu(cls.name));
        defaults.add(tEn(cls.name));
        defaults.add(classDisplayName(cls, cls.id, tRu));
        defaults.add(classDisplayName(cls, cls.id, tEn));
      }
      if (!slot.displayName || defaults.has(shown)) {
        if (preset.isClassArchetype && cls && slot.source.draft.level < cls.subclassLevel) {
          return classDisplayName(cls, cls.id, t);
        }
        return t(`ui.archetype.${preset.id}`);
      }
    }
    return slot.displayName ?? slot.source.draft.name;
  }
  if (slot.displayName) return slot.displayName;
  return creatureName(t, slot.source.templateId);
}

function slotMeta(slot: CombatantSlot, st: ReturnType<typeof slotStats>, t: Translate): string {
  const content = appContent();
  if (slot.source.kind === 'custom') {
    const cls = content.classes[slot.source.draft.classId];
    return `${classDisplayName(cls, slot.source.draft.classId, t)}\u00A0${slot.source.draft.level} · ${t('ui.lobby.hp')}\u00A0${st.hp} · ${t('ui.creator.acShort')}\u00A0${st.ac}`;
  }
  const parts: string[] = [];
  if (st.cr !== undefined) parts.push(`${t('ui.lobby.cr')}\u00A0${formatCr(st.cr)}`);
  else if (st.level) {
    const classId = content.creatures[slot.source.templateId]?.classes?.[0]?.classId;
    const role = classId ? classDisplayName(content.classes[classId], classId, t) : t('ui.lobby.lvl');
    parts.push(`${role}\u00A0${st.level}`);
  }
  parts.push(`${t('ui.lobby.hp')}\u00A0${st.hp}`, `${t('ui.creator.acShort')}\u00A0${st.ac}`);
  return parts.join(' · ');
}

function lobbyErrorText(t: Translate, e: ValidationError): string {
  const [root, index] = e.field.split('.');
  if (e.code === 'noWalkableSpawn') {
    return t('ui.lobby.err.noWalkableSpawn', {
      team: t(root === 'alpha' ? 'ui.lobby.teamAlpha' : 'ui.lobby.teamBeta'),
      slot: Number(index) + 1,
    });
  }
  const key = `ui.lobby.err.${root}.${e.code}`;
  if (t.has(key)) return t(key, e.params ?? {});
  const codeKey = `ui.lobby.err.${e.code}`;
  if (t.has(codeKey)) return `${e.field}: ${t(codeKey, e.params ?? {})}`;
  const creatorCodeKey = `ui.creator.err.${e.code}`;
  if (t.has(creatorCodeKey)) return `${e.field}: ${t(creatorCodeKey, e.params ?? {})}`;
  return `${e.field}: ${e.code}`;
}

export function BattleLobby(props: BattleLobbyProps) {
  const { lang, initialConfig, betaManual, returnHero, onBack, onOpenCreator, onStart, onLang, onInvite } = props;
  const t = appT(lang);
  // Keep the room mounted across creator, lobby, match and rematch. F5 always enters via this same route.
  const [initial] = useState(() => ({ invite: props.invite, name: playerName(t) }));
  const [online, setOnline] = useState(!!initial.invite);
  const [creating, setCreating] = useState(false);
  const [room] = useState(() => new OnlineRoom({ waitForRenderer: true }));
  const view = useSyncExternalStore(room.subscribe, room.get, room.get);
  const { lobby, match } = view;
  const [localContent, setLocalContent] = useState(() => (initial.invite ? appContent() : localBattleContent()));
  const content = online || lobby ? appContent() : localContent;
  const arenas = useMemo(() => resolveArenas(content), [content]);
  const enemies = useMemo(() => resolveEnemies(content), [content]);
  const encounterPresets = useMemo(() => listEncounterPresets(content), [content]);
  const [roster, setRoster] = useState<CharacterDraft[]>(() => listCustomCharacters(undefined, content));
  const [localConfig, setLocalConfig] = useState<BattleConfig>(() => {
    const team = returnHero ? [returnHero, ...roster.filter((d) => d.id !== returnHero.id)] : roster;
    const base = initialConfig ?? createInitialBattleConfig(content, team);
    const config =
      initialConfig && returnHero ? includeSavedHero(initialConfig, returnHero, content, betaManual ?? true) : base;
    return props.preferredPreset ? { ...config, preset: props.preferredPreset } : config;
  });
  useEffect(() => {
    if (initial.invite) void room.connect(initial.name, initial.invite);
    return () => {
      void room.leave();
    };
  }, [initial, room]);
  useEffect(() => {
    // connect() can already have started since the initial render; keep its deep link during discovery
    // and on transient connect errors so F5 retries the same invite.
    if (
      view.connection !== room.get().connection ||
      view.connection === 'connecting' ||
      (view.connection === 'disconnected' && view.error !== null)
    )
      return;
    onInvite(lobby ? room.invite : undefined);
  }, [lobby, view.connection, view.error, room, onInvite]);
  const [draft, setDraft] = useState<BattleConfig>();
  const config = lobby ? (draft ?? lobby.config) : localConfig;
  const [seedInput, setSeedInput] = useState<string>(() => config.seed);
  const lastConfigSeed = useRef(config.seed);
  const lastLobbyConfig = useRef(lobby?.config);
  useEffect(() => {
    if (config.seed !== lastConfigSeed.current) {
      lastConfigSeed.current = config.seed;
      setSeedInput(config.seed);
    }
  }, [config.seed]);
  const guest = !!lobby && lobby.hostId !== room.playerId;
  const myTeam = lobby?.members.find((m) => m.playerId === room.playerId)?.team;
  const busy = !!lobby && (view.connection !== 'online' || lobby.status !== 'lobby');
  const hasUnsyncedDraft = !!lobby && (!seedInput.trim() || (!!draft && !configsEqual(draft, lobby.config)));
  const setConfig = (edit: (c: BattleConfig) => BattleConfig) => {
    if (!lobby) return setLocalConfig(edit);
    if (guest || busy) return;
    const edited = edit(config);
    const members =
      edited.mode !== config.mode && edited.mode === 'pvp'
        ? lobby.members.map((m): RoomMember => ({ ...m, team: m.playerId === lobby.hostId ? 'alpha' : 'beta' }))
        : lobby.members;
    const next = assignControllers(edited, members);
    const errors = validateBattleConfig(next, content).errors;
    if (errors.some((e) => e.code !== 'empty')) setDraft(next);
    else {
      setDraft(undefined);
      room.updateConfig(next);
    }
  };
  useEffect(() => {
    if (!lobby) {
      lastLobbyConfig.current = undefined;
      return;
    }
    const prevLobbyConfig = lastLobbyConfig.current;
    lastLobbyConfig.current = lobby.config;
    if (!draft) return;
    if (configsEqual(draft, lobby.config)) {
      setDraft(undefined);
      return;
    }
    // Не теряем гостевых бойцов, добавленных через submitSlot, пока у хоста открыт локальный draft.
    if (prevLobbyConfig && !configsEqual(prevLobbyConfig, lobby.config)) {
      setDraft((cur) => {
        if (!cur) return undefined;
        return assignControllers({ ...cur, alpha: lobby.config.alpha, beta: lobby.config.beta }, lobby.members);
      });
    }
  }, [lobby, draft]);
  const [alphaTab, setAlphaTab] = useState<AlphaSourceTab>(() => (roster.length > 0 ? 'roster' : 'heroes'));
  const [betaHeroTab, setBetaHeroTab] = useState<AlphaSourceTab>(() => (roster.length > 0 ? 'roster' : 'heroes'));
  const [betaTab, setBetaTab] = useState<BetaSourceTab>('encounters');
  const [archetypeLevel, setArchetypeLevel] = useState<number>(5);
  const [betaArchetypeLevel, setBetaArchetypeLevel] = useState<number>(5);
  const [betaHeroLevel, setBetaHeroLevel] = useState<number>();
  const [heroLevel, setHeroLevel] = useState<number | undefined>(undefined);
  // The centre is a non-modal workspace: recruiting must not block either squad or the launch bar.
  const [drawer, setDrawer] = useState<TeamSide | 'rules' | 'library-alpha' | 'library-beta' | null>(() =>
    returnHero && !localConfig.alpha.some((s) => s.source.kind === 'custom' && s.source.draft.id === returnHero.id)
      ? 'alpha'
      : null,
  );
  const [enemyQuery, setEnemyQuery] = useState('');
  const panelRef = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!drawer || match || creating) return;
    const panel = panelRef.current;
    if (!panel) return;
    if (document.activeElement instanceof HTMLElement && !panel.contains(document.activeElement)) {
      opener.current = document.activeElement;
    }
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawer(null);
        opener.current?.focus();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [drawer, match, creating]);
  useEffect(() => {
    if (guest && (drawer === 'alpha' || drawer === 'beta') && drawer !== myTeam) setDrawer(null);
  }, [guest, drawer, myTeam]);
  const autoMatchCycle = useRef(initialConfig ? 0 : 1);
  const betaManualRef = useRef(Boolean(initialConfig) && (betaManual ?? true));

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${t('ui.lobby.title')} · ${t('ui.hub.title')}`;
  }, [lang, t]);

  // Обновляем кастомный ростер при возврате в окно/вкладку.
  useEffect(() => {
    const refresh = () => setRoster(listCustomCharacters(undefined, content));
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === ROSTER_KEY) refresh();
      if (!online && (!event.key || event.key === CUSTOM_MAPS_KEY)) setLocalContent(localBattleContent());
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [content, online]);

  // При выходе из PvP возвращаем вкладку Беты на бестиарий.
  useEffect(() => {
    if (config.mode !== 'pvp' && betaTab === 'heroes') setBetaTab('bestiary');
  }, [config.mode, betaTab]);

  const arenaName = (arena: ArenaInfo) => arena.customMap?.name ?? t(arena.nameKey);
  const activeArena = arenas.find((a) => a.id === config.arenaId);
  const labels = fieldLoc[lang];
  const field = content.maps[config.arenaId]?.field;
  const owner = lairOwnerSlot(config, content);
  const ownerPreset = encounterPresets.find((p) => p.id === FIELD_PRESETS[config.arenaId]);
  const budget = useMemo(() => encounterBudget(config, content), [config, content]);
  const selectedEncounter = encounterPresets.find(
    (p) =>
      p.templateIds.length === config.beta.length &&
      config.beta.every(({ source }, i) => source.kind === 'template' && source.templateId === p.templateIds[i]),
  );
  const partyTarget = selectedEncounter?.recommendedLevel;
  const { alpha: alphaCap, beta: betaCap } = arenaCaps(activeArena);

  const validation = useMemo(
    () => validateBattlePlacement(config, activeArena?.customMap),
    [config, activeArena?.customMap],
  );
  // A saved map may have fewer spawn points after editing in another tab. Don't silently discard fighters.
  const overCapacity = config.alpha.length > alphaCap || config.beta.length > betaCap;
  const canLaunch = validation.ok && !overCapacity;
  const alphaSummary = useMemo(() => summarizeTeam(config.alpha, content), [config.alpha, content]);
  const betaSummary = useMemo(() => summarizeTeam(config.beta, content), [config.beta, content]);
  const houseRules: HouseRules = useMemo(() => ({ ...DEFAULT_HOUSE_RULES, ...config.houseRules }), [config.houseRules]);

  const shouldAutoMatchBeta = (c: BattleConfig) =>
    !betaManualRef.current && (c.mode === 'pve' || c.mode === 'spectate' || c.mode === 'coop');

  // Guest submitSlot changes alpha on the host without passing through recruit().
  const coopAlpha = lobby?.config.mode === 'coop' ? JSON.stringify(lobby.config.alpha.map((s) => s.source)) : undefined;
  const lastCoopAlpha = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!lobby || guest || busy || draft) return;
    if (coopAlpha === lastCoopAlpha.current) return;
    lastCoopAlpha.current = coopAlpha;
    if (!coopAlpha || !lobby.config.alpha.length || betaManualRef.current) return;
    const next = assignControllers(autoMatchBetaTeam(lobby.config, content), lobby.members);
    if (!configsEqual(next, lobby.config)) room.updateConfig(next);
  }, [busy, content, coopAlpha, draft, guest, lobby, room]);

  const maybeRebalanceBeta = (next: BattleConfig) =>
    shouldAutoMatchBeta(next) && next.alpha.length > 0 ? autoMatchBetaTeam(next, content, { variation: 0 }) : next;

  const recruit = (team: TeamSide, slot: CombatantSlot) => {
    if (config[team].length >= (team === 'alpha' ? alphaCap : betaCap)) return;
    if (guest) return room.submitSlot(team, slot);
    if (team === 'beta') betaManualRef.current = true;
    setConfig((c) => {
      const next = { ...c, [team]: [...c[team], slot] };
      return team === 'alpha' ? maybeRebalanceBeta(next) : next;
    });
  };
  const addHeroTemplate = (team: TeamSide, id: string) => recruit(team, makeTemplateSlot(config, team, id));
  const addCustomDraft = (team: TeamSide, d: CharacterDraft) => recruit(team, makeCustomSlot(config, team, d));
  const addArchetype = (team: TeamSide, id: BattleArchetypeId, level?: number, displayName?: string) =>
    recruit(team, makeArchetypeSlot(config, team, id, content, displayName ?? t(`ui.archetype.${id}`), level));
  const openCreator = () => (lobby ? setCreating(true) : onOpenCreator(config, betaManualRef.current));
  useEffect(() => {
    if (match || !lobby) setCreating(false);
  }, [match, lobby]);
  if (match)
    return props.renderMatch(match, () => {
      void room.leave(true);
    });
  if (creating && lobby)
    return props.renderCreator(() => {
      setCreating(false);
      setRoster(listCustomCharacters(undefined, content));
      setAlphaTab('roster');
      setBetaHeroTab('roster');
      setBetaTab('heroes');
      setDrawer(myTeam ?? 'alpha');
    });

  const setPreset = (preset: AtmospherePreset) => {
    selectAtmosphere(preset);
    setConfig((c) => ({ ...c, preset }));
  };

  const library = (team: TeamSide) =>
    !online &&
    !lobby && (
      <button
        type="button"
        className="bl-library-toggle"
        aria-label={labels.saved}
        title={labels.saved}
        aria-expanded={drawer === `library-${team}`}
        onClick={() => setDrawer(drawer === `library-${team}` ? null : `library-${team}`)}
      >
        <Glyph name="book" /> <span>{labels.saved}</span>
      </button>
    );
  const libraryTeam = drawer === 'library-alpha' ? 'alpha' : drawer === 'library-beta' ? 'beta' : null;
  const rulesOpen = drawer === 'rules';
  const pickerTeam = drawer === 'alpha' || drawer === 'beta' ? drawer : null;
  const heroTab = drawer === 'beta' ? betaHeroTab : alphaTab;
  const levels = config.alpha.map((s) => slotStats(s, content).level).filter((level): level is number => !!level);
  const risk =
    config.mode !== 'pvp' &&
    mixedLevelRisk(
      levels,
      budget,
      config.beta.length > 0 && config.beta.every((s) => s.slotId.startsWith('beta_auto_')),
    );
  const levelRange = new Set(levels).size > 1 ? `${Math.min(...levels)}–${Math.max(...levels)}` : levels[0];
  const weather = config.field?.weather ?? field?.weather;
  const showTable = !online || !!lobby;
  const modeName = t(online ? `ui.online.${config.mode}` : `ui.lobby.mode.${config.mode}`);

  const activeHouseRulesCount = HOUSE_RULE_KEYS.filter((k) => houseRules[k]).length;

  const modeHint = t(
    online ? (guest ? 'ui.online.guestHint' : 'ui.online.hostHint') : `ui.lobby.modeHint.${config.mode}`,
  );
  return (
    <div className={`bl bl--${config.preset}`} data-battle-lobby>
      <div className="bl-stage" aria-hidden>
        <img src={assetUrl(`hub/${config.preset}.jpg`)} alt="" />
      </div>
      <header className="bl-head">
        <div className="bl-nav">
          <button
            type="button"
            className="bl-btn--ghost"
            onClick={onBack}
            data-lobby-back
            aria-label={t('ui.game.toHub')}
          >
            <span aria-hidden>←</span> <span>{t('ui.game.toHub')}</span>
          </button>
          <h1>{t('ui.lobby.title')}</h1>
          <div className="bl-modes">
            {showTable && (
              <fieldset className="bl-seg" aria-label={t('ui.lobby.mode')} disabled={guest || busy}>
                {BATTLE_MODES.filter((m) => !online || m === 'pvp' || m === 'coop').map((m) => (
                  <button
                    type="button"
                    key={m}
                    aria-pressed={config.mode === m}
                    title={t(online ? `ui.online.${m}` : `ui.lobby.modeHint.${m}`)}
                    onClick={() => setConfig((c) => applyBattleMode(c, m))}
                    data-battle-mode={m}
                  >
                    {m === 'pvp' ? 'PvP' : m === 'coop' ? 'Co-op' : t(`ui.lobby.mode.${m}`)}
                  </button>
                ))}
              </fieldset>
            )}
            <fieldset className="bl-seg bl-network" aria-label={t('ui.online.play')}>
              {[false, true].map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={online === value}
                  aria-label={t(value ? 'ui.online.title' : 'ui.online.local')}
                  onClick={() => {
                    if (value === online) return;
                    void room.leave(true);
                    setDrawer(null);
                    if (!value) setLocalContent(localBattleContent());
                    setOnline(value);
                  }}
                >
                  {value ? labels.online : labels.local}
                </button>
              ))}
            </fieldset>
          </div>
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
        {lobby && <RoomBanner room={room} lobby={lobby} t={t} lang={lang} />}
        {showTable && (
          <div className="bl-settings">
            <fieldset className="bl-editor-inline" disabled={guest || busy}>
              <fieldset className="bl-seg" aria-label={t('ui.hub.atmosphere')}>
                {PRESETS.map((p) => (
                  <button
                    type="button"
                    key={p}
                    aria-pressed={config.preset === p}
                    onClick={() => setPreset(p)}
                    data-preset-toggle={p}
                    title={t(`ui.dev.${p}`)}
                    aria-label={t(`ui.dev.${p}`)}
                  >
                    <Glyph name={p === 'sakura' ? 'sun' : 'moon'} />
                  </button>
                ))}
              </fieldset>

              <label className="bl-difficulty">
                <span>{t('ui.lobby.aiDifficulty')}</span>
                <select
                  data-ai-difficulty
                  aria-label={t('ui.lobby.aiDifficulty')}
                  value={config.aiDifficulty ?? 'tactician'}
                  onChange={(e) => {
                    const aiDifficulty = AI_DIFFICULTIES.find((level) => level === e.currentTarget.value);
                    if (aiDifficulty) setConfig((c) => ({ ...c, aiDifficulty }));
                  }}
                >
                  {AI_DIFFICULTIES.map((level) => (
                    <option key={level} value={level}>
                      {t(`ui.lobby.aiDifficulty.${level}`)}
                    </option>
                  ))}
                </select>
              </label>

              <div className="bl-seed">
                <span>{t('ui.lobby.seed')}</span>
                <input
                  aria-label={t('ui.lobby.seed')}
                  value={seedInput}
                  aria-invalid={!seedInput.trim()}
                  required
                  maxLength={64}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSeedInput(v);
                    if (lobby && !v.trim()) return;
                    lastConfigSeed.current = v;
                    setConfig((c) => ({ ...c, seed: v }));
                  }}
                  data-battle-seed
                />
                <button
                  type="button"
                  className="bl-icon-btn"
                  title={t('ui.lobby.randomizeSeed')}
                  aria-label={t('ui.lobby.randomizeSeed')}
                  onClick={() => {
                    const s = randomSeed();
                    setSeedInput(s);
                    lastConfigSeed.current = s;
                    setConfig((c) => ({ ...c, seed: s }));
                  }}
                  data-battle-randomize
                >
                  <Glyph name="d20" />
                </button>
              </div>
              {field && (
                <div className="bl-field">
                  <label className="bl-rule">
                    <span>{labels.weather}</span>
                    <select
                      data-field-weather
                      aria-label={labels.weather}
                      value={config.field?.weather ?? ''}
                      onChange={(e) => {
                        const weather = field.allowed.find((w) => w === e.currentTarget.value);
                        setConfig((c) => ({ ...c, field: { ...c.field, weather } }));
                      }}
                    >
                      <option value="">
                        {labels.map} · {labels[field.weather]}
                      </option>
                      {field.allowed.map((w) => (
                        <option key={w} value={w}>
                          {labels[w]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {field.lair && config.mode !== 'pvp' && (
                    <label className="bl-rule">
                      <input
                        type="checkbox"
                        data-field-lair
                        checked={!!config.field?.lair}
                        onChange={(e) => {
                          const lair = e.currentTarget.checked;
                          setConfig((c) => ({ ...c, field: { ...c.field, lair } }));
                        }}
                      />
                      {labels.lair}
                    </label>
                  )}
                </div>
              )}
              {!online && canPlayBell(config) && (
                <label className="bl-rule bl-bell">
                  <input
                    type="checkbox"
                    checked={!!config.objective}
                    onChange={(e) => {
                      const enabled = e.currentTarget.checked;
                      setConfig((c) => setBell(c, enabled));
                    }}
                  />
                  <span title={labels.bellHint}>{labels.bell}</span>
                </label>
              )}
            </fieldset>
            <button
              type="button"
              aria-label={t('ui.lobby.houseRules')}
              title={t('ui.lobby.houseRules')}
              aria-expanded={rulesOpen}
              onClick={() => setDrawer(rulesOpen ? null : 'rules')}
              data-house-rules-toggle
            >
              <Glyph name="gear" /> <span>{t('ui.lobby.houseRules')}</span>{' '}
              <b>
                {activeHouseRulesCount}/{HOUSE_RULE_KEYS.length}
              </b>
            </button>
          </div>
        )}
      </header>
      {!showTable ? (
        <RoomBrowser room={room} t={t} />
      ) : (
        <main className="bl-board">
          {!drawer ? (
            <section className="bl-panel bl-showcase" aria-label={t('ui.lobby.arenaSection')}>
              <div className="bl-scene" data-weather={weather}>
                {activeArena && <ArenaArt key={activeArena.id} id={activeArena.id} map={activeArena.customMap} />}
                <div className="bl-scene__title">
                  <div className="bl-crest">{t('ui.lobby.arenas')}</div>
                  <h2>{activeArena ? arenaName(activeArena) : t('ui.lobby.err.arenaId.unknown')}</h2>
                  {activeArena && (
                    <div className="bl-tags">
                      <span>
                        {activeArena.size.w}×{activeArena.size.d} {t('ui.creator.m')}
                      </span>
                      <span>
                        {t(
                          `ui.lobby.${activeArena.customMap ? 'customArena' : activeArena.indoor ? 'indoor' : 'outdoor'}`,
                        )}
                      </span>
                      <span>{t('ui.lobby.capacity', { a: alphaCap, b: betaCap })}</span>
                      {weather && <span>{labels[weather]}</span>}
                    </div>
                  )}
                </div>
              </div>
              {field?.lair && config.field?.lair && (
                <div className="bl-owner">
                  <small>
                    {owner ? labels.owner : labels.needsOwner}:{' '}
                    {owner ? slotTitle(owner, t, content) : creatureName(t, field.lair.ownerTemplate)}
                  </small>
                  {!guest && !owner && ownerPreset && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        betaManualRef.current = true;
                        setConfig((c) => applyEncounterPreset(c, ownerPreset.templateIds, betaCap));
                      }}
                    >
                      {labels.usePreset} · {t('ui.creator.levelShort', { level: ownerPreset.recommendedLevel })} ×{' '}
                      {ownerPreset.partySize}
                    </button>
                  )}
                </div>
              )}
              {config.objective && <small className="bl-objective">{labels.bellHint}</small>}
              <fieldset className="bl-arenas" disabled={guest || busy} aria-label={t('ui.lobby.arenas')}>
                {arenas.map((arena) => (
                  <button
                    type="button"
                    key={arena.id}
                    className="bl-arena"
                    aria-pressed={config.arenaId === arena.id}
                    onClick={() => {
                      if (config.arenaId === arena.id) return;
                      setConfig((c) => {
                        const autoMatchBeta = shouldAutoMatchBeta(c);
                        if (autoMatchBeta) autoMatchCycle.current = 1;
                        return applyArena(c, arena.id, content, { autoMatchBeta });
                      });
                    }}
                    data-arena-card={arena.id}
                  >
                    <ArenaArt id={arena.id} map={arena.customMap} />
                    <strong>{arenaName(arena)}</strong>
                  </button>
                ))}
              </fieldset>
            </section>
          ) : (
            <section key={drawer} ref={panelRef} tabIndex={-1} className="bl-panel bl-picker">
              <header className="bl-picker__head">
                <h2>
                  {rulesOpen
                    ? t('ui.lobby.houseRules')
                    : `${t(`ui.online.${libraryTeam ?? pickerTeam}`)} · ${libraryTeam ? labels.saved : t('ui.lobby.recruit')}`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setDrawer(null);
                    opener.current?.focus();
                  }}
                  aria-label={t('ui.saves.close')}
                >
                  <Glyph name="close" />
                </button>
              </header>
              <fieldset className="bl-picker__scroll" disabled={busy}>
                {libraryTeam && (
                  <SquadLibrary
                    content={content}
                    team={libraryTeam}
                    config={config}
                    lang={lang}
                    onLoad={(next) => {
                      if (libraryTeam === 'beta') betaManualRef.current = true;
                      setLocalConfig(next);
                    }}
                  />
                )}
                {rulesOpen && (
                  <fieldset className="bl-rules" disabled={guest} data-house-rules-panel>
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
                  </fieldset>
                )}
                {drawer === 'beta' && (!guest || myTeam === 'beta') && (
                  <>
                    <fieldset className="bl-picker__tabs" aria-label={t('ui.lobby.betaSource')}>
                      {(['encounters', 'bestiary', 'heroes'] as const).map((tab) =>
                        (tab === 'heroes' && config.mode !== 'pvp') || (guest && tab !== 'heroes') ? null : (
                          <button
                            type="button"
                            key={tab}
                            data-beta-tab={tab}
                            aria-pressed={betaTab === tab}
                            onClick={() => {
                              setEnemyQuery('');
                              setBetaTab(tab);
                            }}
                          >
                            {t(tab === 'encounters' ? 'ui.lobby.encounters' : `ui.lobby.source.${tab}`)}
                          </button>
                        ),
                      )}
                    </fieldset>
                    {betaTab === 'encounters' && !guest ? (
                      <div className="bl-presets">
                        <div className="bl-presets__row">
                          {encounterPresets.map((ep) => (
                            <button
                              type="button"
                              key={ep.id}
                              className="bl-pill"
                              onClick={() => {
                                betaManualRef.current = true;
                                setConfig((c) => applyEncounterPreset(c, ep.templateIds, betaCap));
                                setDrawer(null);
                              }}
                              data-encounter-preset={ep.id}
                              data-tier={ep.tier}
                              title={ep.templateIds.map((id) => creatureName(t, id)).join(' · ')}
                            >
                              {t.has(`ui.lobby.enc.${ep.id}`) ? t(`ui.lobby.enc.${ep.id}`) : t(ep.nameKey)}
                              <span className="bl-badge bl-badge--gold">
                                {t('ui.creator.levelShort', { level: ep.recommendedLevel })} × {ep.partySize}
                              </span>
                              <small>
                                {ep.templateIds.length > betaCap
                                  ? t('ui.lobby.truncated', { n: betaCap, total: ep.templateIds.length })
                                  : `${labels.foes}: ${ep.templateIds.length}`}
                              </small>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : betaTab === 'bestiary' && !guest ? (
                      <>
                        <label className="bl-search">
                          <Glyph name="search" />
                          <input
                            type="search"
                            aria-label={t('ui.lobby.source.bestiary')}
                            placeholder={t('ui.lobby.source.bestiary')}
                            value={enemyQuery}
                            onChange={(e) => setEnemyQuery(e.target.value)}
                          />
                        </label>
                        <div className="bl-bestiary">
                          {enemies
                            .filter((enemy) =>
                              `${t(enemy.nameKey)} ${formatCr(enemy.cr)}`
                                .toLowerCase()
                                .includes(enemyQuery.trim().toLowerCase()),
                            )
                            .map((enemy) => (
                              <button
                                type="button"
                                key={enemy.id}
                                className="bl-enemy"
                                disabled={config.beta.length >= betaCap}
                                onClick={() => addHeroTemplate('beta', enemy.templateId)}
                                data-bestiary-enemy={enemy.id}
                              >
                                <Avatar portrait={enemy.portrait} />
                                <span className="bl-enemy__top">
                                  <strong>{t(enemy.nameKey)}</strong>
                                  <span className="bl-badge bl-badge--gold">
                                    {t('ui.lobby.cr')}
                                    {'\u00A0'}
                                    {formatCr(enemy.cr)}
                                  </span>
                                </span>
                                <span className="bl-enemy__stats">
                                  <span>
                                    {t('ui.lobby.hp')}
                                    {'\u00A0'}
                                    {enemy.hp}
                                  </span>
                                  <span>
                                    {t('ui.creator.acShort')}
                                    {'\u00A0'}
                                    {enemy.ac}
                                  </span>
                                  <span className={`bl-role bl-role--${enemy.role}`}>
                                    {t.has(`ui.lobby.role.${enemy.role}`)
                                      ? t(`ui.lobby.role.${enemy.role}`)
                                      : enemy.role}
                                  </span>
                                </span>
                              </button>
                            ))}
                        </div>
                      </>
                    ) : null}
                  </>
                )}
                {pickerTeam &&
                  (!guest || myTeam === pickerTeam) &&
                  (pickerTeam === 'alpha' || betaTab === 'heroes') && (
                    <>
                      <div className="bl-picker__tabs" role="tablist">
                        {HERO_PICKER_TABS.map((tabId) => (
                          <button
                            type="button"
                            role="tab"
                            key={tabId}
                            aria-selected={heroTab === tabId}
                            className="bl-tab"
                            onClick={() => (pickerTeam === 'alpha' ? setAlphaTab(tabId) : setBetaHeroTab(tabId))}
                            data-alpha-tab={pickerTeam === 'alpha' ? tabId : undefined}
                            data-beta-hero-tab={pickerTeam === 'beta' ? tabId : undefined}
                          >
                            {t(tabId === 'heroes' ? 'ui.lobby.academyHeroes' : `ui.lobby.source.${tabId}`)}
                            {tabId === 'roster' ? ` (${roster.length})` : null}
                          </button>
                        ))}
                      </div>
                      <HeroPickerBody
                        tab={heroTab}
                        roster={roster}
                        archetypeLevel={pickerTeam === 'alpha' ? archetypeLevel : betaArchetypeLevel}
                        setArchetypeLevel={pickerTeam === 'alpha' ? setArchetypeLevel : setBetaArchetypeLevel}
                        heroLevel={pickerTeam === 'alpha' ? heroLevel : betaHeroLevel}
                        setHeroLevel={pickerTeam === 'alpha' ? setHeroLevel : setBetaHeroLevel}
                        disabled={config[pickerTeam].length >= (pickerTeam === 'alpha' ? alphaCap : betaCap)}
                        t={t}
                        onAddCustom={(d) => addCustomDraft(pickerTeam, d)}
                        onAddArchetype={(id, level, displayName) => addArchetype(pickerTeam, id, level, displayName)}
                        onOpenCreator={openCreator}
                      />
                    </>
                  )}
              </fieldset>
            </section>
          )}
          {(['alpha', 'beta'] as const).map((team) => {
            const alpha = team === 'alpha';
            const summary = alpha ? alphaSummary : betaSummary;
            const title = t(alpha ? 'ui.lobby.teamAlpha' : 'ui.lobby.teamBeta');
            return (
              <fieldset
                key={team}
                className={`bl-panel bl-team bl-team--${team}`}
                disabled={busy}
                data-team={team}
                aria-label={title}
              >
                <header className="bl-team__head">
                  <Glyph name={alpha ? 'shield' : 'skull'} />
                  <div>
                    <small>{alpha ? labels.allies : labels.opponents}</small>
                    <h2>{title}</h2>
                  </div>
                  <button
                    type="button"
                    className="bl-btn--ghost"
                    disabled={guest || !summary.count}
                    onClick={() => {
                      if (!alpha) betaManualRef.current = true;
                      setConfig((c) => clearTeam(c, team));
                    }}
                  >
                    {t('ui.lobby.clear')}
                  </button>
                </header>
                <div className="bl-team__count" aria-live="polite">
                  <b>
                    {summary.count} / {alpha ? alphaCap : betaCap}
                  </b>
                  <span>
                    {t('ui.lobby.hp')} {summary.totalHp}
                  </span>
                  {alpha
                    ? levelRange && (
                        <span>
                          {t('ui.lobby.lvl')} {levelRange}
                        </span>
                      )
                    : summary.totalCr !== undefined && (
                        <span>
                          {t('ui.lobby.cr')} {t.num(summary.totalCr, 2)}
                        </span>
                      )}
                </div>
                <SlotList
                  team={team}
                  slots={config[team]}
                  members={lobby?.members}
                  mode={config.mode}
                  t={t}
                  onController={(slotId, ctrl) => setConfig((c) => setSlotController(c, team, slotId, ctrl))}
                  guestId={guest ? room.playerId : undefined}
                  onRemove={(slotId) => {
                    if (guest) return room.removeOwnSlot(slotId);
                    if (!alpha) betaManualRef.current = true;
                    setConfig((c) => {
                      const next = removeSlot(c, team, slotId);
                      return alpha ? maybeRebalanceBeta(next) : next;
                    });
                  }}
                />
                <div className="bl-team__tools">
                  <button
                    type="button"
                    className="bl-recruit"
                    disabled={guest && myTeam !== team}
                    aria-expanded={drawer === team}
                    onClick={() => {
                      if (guest && !alpha) setBetaTab('heroes');
                      setEnemyQuery('');
                      setDrawer(drawer === team ? null : team);
                    }}
                  >
                    {drawer === team ? '−' : '+'} {t('ui.lobby.recruit')}
                  </button>
                  {(guest ? myTeam === team : alpha) && (
                    <button type="button" onClick={openCreator} data-open-creator>
                      <Glyph name="star" /> {t('ui.lobby.createChar')}
                    </button>
                  )}
                  {!alpha && !guest && (
                    <>
                      <button
                        type="button"
                        disabled={!config.alpha.length}
                        title={t('ui.lobby.autoMatchTitle')}
                        onClick={() => {
                          betaManualRef.current = false;
                          const variation = autoMatchCycle.current++;
                          setConfig((c) => autoMatchBetaTeam(c, content, { variation }));
                        }}
                        data-auto-match-enemies
                      >
                        <Glyph name="sparkles" /> {t('ui.lobby.autoMatch')}
                      </button>
                      <button
                        type="button"
                        aria-expanded={drawer === 'beta' && betaTab === 'encounters'}
                        onClick={() => {
                          setDrawer(drawer === 'beta' && betaTab === 'encounters' ? null : 'beta');
                          setBetaTab('encounters');
                        }}
                      >
                        <Glyph name="scroll" /> {labels.presets}
                      </button>
                    </>
                  )}
                  {library(team)}
                </div>
              </fieldset>
            );
          })}
        </main>
      )}
      {showTable && (
        <footer className="bl-launch">
          <div className="bl-launch__summary">
            <div className="bl-launch__vs">
              <span className="bl-launch__side bl-launch__side--alpha">
                {t('ui.lobby.teamAlpha')}: <b>{alphaSummary.count}</b> ({alphaSummary.totalHp}
                {'\u00A0'}
                {t('ui.lobby.hp')})
              </span>
              <span className="bl-launch__sep" aria-hidden>
                VS
              </span>
              <span className="bl-launch__side bl-launch__side--beta">
                {t('ui.lobby.teamBeta')}: <b>{betaSummary.count}</b> ({betaSummary.totalHp}
                {'\u00A0'}
                {t('ui.lobby.hp')})
              </span>
            </div>
            <div className="bl-launch__meta">
              {activeArena && (!activeArena.customMap || drawer) && <span>{arenaName(activeArena)}</span>}
              <span>{modeName}</span>
              {levelRange && (
                <span>
                  {t('ui.lobby.lvl')} {levelRange}
                </span>
              )}
              <span>
                {t('ui.lobby.ctrl.ai')}: {t(`ui.lobby.aiDifficulty.${config.aiDifficulty ?? 'tactician'}`)}
              </span>
            </div>
            {risk && (
              <div className="bl-budget bl-budget--risk" role="status" data-mixed-levels>
                <Glyph name="warning" /> {t('ui.lobby.mixedLevels', { min: risk.min, max: risk.max })}
                {risk.belowLow && ` · ${t('ui.lobby.belowLow', { xp: budget.xp, low: budget.low })}`}
              </div>
            )}
            {config.mode !== 'pvp' && budget.high > 0 && budget.xp > budget.high && (
              <div className="bl-budget" role="status" data-over-budget>
                <Glyph name="warning" /> {labels.high}: {budget.xp} / {budget.high} {labels.xp}
              </div>
            )}
            {config.mode !== 'pvp' && !lobby && partyTarget && levels.some((level) => level < partyTarget) && (
              <button
                className="bl-btn bl-btn--ghost"
                type="button"
                data-match-party-level={partyTarget}
                onClick={() => setConfig((c) => matchPartyLevel(c, content, partyTarget))}
              >
                {lang === 'ru' ? 'Поднять уровень отряда' : 'Match party level'} · {partyTarget}
              </button>
            )}
            {!canLaunch ? (
              <div className="bl-launch__errors" role="alert" data-lobby-errors>
                {overCapacity && <span>{t('ui.lobby.overCapacity', { a: alphaCap, b: betaCap })}</span>}
                {validation.errors.slice(0, 3).map((e) => (
                  <span key={`${e.field}:${e.code}`}>
                    <Glyph name="warning" /> {e.field.split('.')[0] === 'field' ? labels.invalid : lobbyErrorText(t, e)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <small className="bl-mode-hint">{modeHint}</small>
          {lobby ? (
            <div className="bl-room-actions">
              {hasUnsyncedDraft ? (
                <button
                  type="button"
                  className="bl-btn bl-btn--ghost"
                  onClick={() => {
                    setDraft(undefined);
                    setSeedInput(lobby.config.seed);
                    lastConfigSeed.current = lobby.config.seed;
                  }}
                  data-discard-draft
                >
                  {t('ui.online.discardDraft')}
                </button>
              ) : null}
              <RoomActions room={room} lobby={lobby} t={t} disabled={busy || hasUnsyncedDraft || !canLaunch} />
            </div>
          ) : (
            <button
              type="button"
              className="bl-start"
              disabled={!canLaunch}
              onClick={() => {
                if (canLaunch) onStart(config, activeArena?.customMap);
              }}
              data-battle-start
            >
              {labels.start} <span aria-hidden>⚔︎</span>
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

function Avatar({ portrait, className }: { portrait: string | undefined; className?: string }) {
  const src = portraitUrl(portrait);
  const [broken, setBroken] = useState<string>();
  return src && src !== broken ? (
    <img className={className} src={src} alt="" onError={() => setBroken(src)} />
  ) : (
    <span className={className ? `${className} bl-avatar-fallback` : 'bl-avatar-fallback'} aria-hidden>
      <Glyph name="skull" />
    </span>
  );
}
function SquadLibrary({
  content,
  team,
  config,
  lang,
  onLoad,
}: {
  content: ContentBundle;
  team: TeamSide;
  config: BattleConfig;
  lang: Lang;
  onLoad(next: BattleConfig): void;
}) {
  const [library, setLibrary] = useState(() => readSquads());
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');
  const choice = library?.find((s) => s.name === selected) ?? library?.[0];
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (!event.key || event.key === SQUADS_KEY) setLibrary(readSquads());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const change = (entry: Squad | string) => {
    const deleting = typeof entry === 'string';
    const label = deleting ? entry : entry.name;
    if (
      (deleting || readSquads()?.some((s) => s.name === label)) &&
      !window.confirm(wt(lang, deleting ? 'remove' : 'replace', { name: label }))
    )
      return;
    const result = updateSquad(entry);
    if (!result?.ok) return setStatus(wt(lang, result?.reason === 'quotaExceeded' ? 'quotaStorage' : 'libraryError'));
    setLibrary(readSquads());
    setSelected(deleting ? '' : label);
    setName('');
    setStatus(deleting ? '' : wt(lang, 'savedSquad', { name: label }));
    window.dispatchEvent(new Event('squadsChanged'));
  };
  useEffect(() => {
    const refresh = () => setLibrary(readSquads());
    window.addEventListener('squadsChanged', refresh);
    return () => window.removeEventListener('squadsChanged', refresh);
  }, []);
  const load = () => {
    if (!choice) return;
    const result = restoreSquad(choice, config, team, listCustomCharacters(undefined, content), content);
    if (!result) return setStatus(wt(lang, 'invalidSquad'));
    onLoad(result.config);
    setStatus(
      [
        wt(lang, 'loadedSquad', { name: choice.name }),
        result.missing.length ? wt(lang, 'missing', { ids: result.missing.join(', ') }) : '',
        result.changed.length ? wt(lang, 'changed', { ids: result.changed.join(', ') }) : '',
        result.truncated
          ? appT(lang)('ui.lobby.truncated', { n: result.config[team].length, total: choice.slots.length })
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  };
  return (
    <div className="bl-library" data-squad-library={team}>
      <h2>
        <Glyph name="book" /> {wt(lang, 'library')} · {library?.length ?? '—'}
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && config[team].length) change(snapshotSquad(name, config[team]));
        }}
      >
        <input
          maxLength={40}
          aria-label={wt(lang, 'name')}
          placeholder={wt(lang, 'name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="bl-btn bl-btn--sm" disabled={!name.trim() || !config[team].length || !library}>
          {wt(lang, 'saveSquad')}
        </button>
      </form>
      <div>
        <select
          aria-label={wt(lang, 'library')}
          disabled={!choice}
          value={choice?.name ?? ''}
          onChange={(e) => setSelected(e.target.value)}
        >
          {library?.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} · {s.slots.length}
            </option>
          ))}
        </select>
        <button type="button" className="bl-btn bl-btn--sm" onClick={load} disabled={!choice}>
          {wt(lang, 'loadSquad')}
        </button>
        <button
          type="button"
          className="bl-btn bl-btn--sm"
          aria-label={wt(lang, 'deleteSquad')}
          disabled={!choice}
          onClick={() => choice && change(choice.name)}
        >
          ×
        </button>
      </div>
      <small role="status">{library ? status : wt(lang, 'libraryError')}</small>
    </div>
  );
}

function SlotList(props: {
  team: TeamSide;
  slots: readonly CombatantSlot[];
  mode: BattleConfig['mode'];
  t: Translate;
  members?: RoomMember[];
  guestId?: string;
  onController(slotId: string, ctrl: string): void;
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

        return (
          <div className="bl-slot" key={slot.slotId} data-slot-id={slot.slotId}>
            <div className="bl-slot__avatar" aria-hidden>
              <Avatar portrait={st.portrait} />
            </div>
            <div className="bl-slot__info">
              <strong>{slotTitle(slot, props.t, content)}</strong>
              <small>{slotMeta(slot, st, props.t)}</small>
            </div>
            <select
              className="bl-slot__ctrl"
              value={slot.controller}
              disabled={
                !!props.guestId ||
                props.mode === 'spectate' ||
                (!!props.members && props.mode === 'coop' && props.team === 'beta')
              }
              aria-label={props.t('ui.lobby.controller')}
              onChange={(e) => props.onController(slot.slotId, e.target.value)}
              data-slot-controller={slot.slotId}
            >
              {props.members ? (
                <>
                  {!props.members.some((m) => m.playerId === slot.controller) && slot.controller !== 'ai' && (
                    <option disabled value={slot.controller}>
                      {props.t('ui.online.absent')}
                    </option>
                  )}
                  {props.members.map((m) => (
                    <option key={m.playerId} value={m.playerId}>
                      {m.name}
                    </option>
                  ))}
                  <option value="ai">{props.t('ui.lobby.ctrl.ai')}</option>
                </>
              ) : (
                CONTROLLERS.map((ctrl) => (
                  <option key={ctrl} value={ctrl}>
                    {props.t(`ui.lobby.ctrl.${ctrl}`)}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              className="bl-slot__del"
              aria-label={props.t('ui.lobby.remove')}
              disabled={!!props.guestId && props.guestId !== slot.controller}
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
  archetypeLevel: number;
  setArchetypeLevel(level: number): void;
  heroLevel: number | undefined;
  setHeroLevel(level: number | undefined): void;
  disabled: boolean;
  t: Translate;
  onAddCustom(draft: CharacterDraft): void;
  onAddArchetype(id: BattleArchetypeId, level?: number, displayName?: string): void;
  onOpenCreator?(): void;
}) {
  const content = appContent();
  const { archetypeLevel, setArchetypeLevel, heroLevel, setHeroLevel } = props;
  const academyHeroes = useMemo(
    () => (props.tab === 'heroes' ? resolveAcademyHeroes(content, heroLevel) : []),
    [props.tab, content, heroLevel],
  );
  const classArchetypes = useMemo(
    () => (props.tab === 'archetypes' ? resolveClassArchetypes(content, archetypeLevel) : []),
    [props.tab, content, archetypeLevel],
  );
  if (props.tab === 'roster') {
    if (props.roster.length === 0) {
      return (
        <div className="bl-empty-roster">
          <p>{props.t('ui.lobby.noCustom')}</p>
          {props.onOpenCreator && (
            <button type="button" className="bl-btn bl-btn--gold-outline" onClick={props.onOpenCreator}>
              <Glyph name="star" /> {props.t('ui.lobby.createChar')}
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="bl-cards">
        {props.roster.map((d) => {
          const cls = content.classes[d.classId];
          const p = cachedCharacterPreview(d, content);
          const statText = p
            ? ` · ${props.t('ui.lobby.hp')}\u00A0${p.maxHp} · ${props.t('ui.creator.acShort')}\u00A0${p.ac}`
            : '';
          return (
            <button
              type="button"
              key={d.id}
              className="bl-pick"
              disabled={props.disabled}
              onClick={() => props.onAddCustom(d)}
              data-pick-custom={d.id}
            >
              <Avatar portrait={d.appearance.portraitId} className="bl-pick__img" />
              <span className="bl-pick__text">
                <strong>{d.name}</strong>
                <small>
                  {classDisplayName(cls, d.classId, props.t)} · {props.t('ui.creator.levelShort', { level: d.level })}
                  {statText}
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

  const isHeroes = props.tab === 'heroes';
  const items = isHeroes ? academyHeroes : classArchetypes;
  const activeLevel = isHeroes ? heroLevel : archetypeLevel;
  return (
    <div className="bl-preset-wrap">
      <fieldset className="bl-levelbar" aria-label={props.t('ui.lobby.pickLevel')}>
        <span className="bl-levelbar__label">{props.t('ui.creator.level')}</span>
        <div className="bl-levelbar__pills">
          {isHeroes && (
            <button
              type="button"
              className="bl-levelbar__pill bl-levelbar__pill--default"
              aria-pressed={heroLevel === undefined}
              title={props.t('ui.lobby.levelDefaultHint')}
              aria-label={props.t('ui.lobby.levelDefaultHint')}
              onClick={() => setHeroLevel(undefined)}
              data-hero-level="default"
            >
              {props.t('ui.lobby.levelDefault')}
            </button>
          )}
          {ARCHETYPE_LEVELS.map((lv) => (
            <button
              type="button"
              key={lv}
              className="bl-levelbar__pill"
              aria-pressed={activeLevel === lv}
              onClick={() => (isHeroes ? setHeroLevel(lv) : setArchetypeLevel(lv))}
              data-archetype-level={isHeroes ? undefined : lv}
              data-hero-level={isHeroes ? lv : undefined}
            >
              {lv}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="bl-cards">
        {items.map((item) => {
          const cls = content.classes[item.classId];
          const withoutSubclass = !isHeroes && cls !== undefined && item.level < cls.subclassLevel;
          const clsLabel = classDisplayName(cls, item.classId, props.t);
          const label = withoutSubclass ? clsLabel : props.t(`ui.archetype.${item.id}`);
          return (
            <button
              type="button"
              key={item.id}
              className="bl-pick"
              disabled={props.disabled}
              onClick={() => props.onAddArchetype(item.id, item.level, label)}
              data-pick-hero={isHeroes ? item.id : undefined}
              data-pick-archetype={isHeroes ? undefined : item.id}
            >
              <Avatar portrait={item.portraitId} className="bl-pick__img" />
              <span className="bl-pick__text">
                <strong>{label}</strong>
                <small>
                  {withoutSubclass ? null : `${clsLabel} · `}
                  {props.t('ui.creator.levelShort', { level: item.level })} · {props.t('ui.lobby.hp')}
                  {'\u00A0'}
                  {item.hp} · {props.t('ui.creator.acShort')}
                  {'\u00A0'}
                  {item.ac}
                </small>
              </span>
              <span className="bl-pick__plus" aria-hidden>
                +
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
