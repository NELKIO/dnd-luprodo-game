/**
 * Ателье: навигация, живая модель и инспектор. Настольный режим использует тот же черновик и сводку.
 */
import {
  type BattleArchetypeId,
  BODY_TYPES,
  type CharacterAppearance,
  type CharacterDraft,
  CLOAK_STYLES,
  computeCharacterPreview,
  deleteCustomCharacter,
  EYE_COLORS,
  evaluateDraftBuild,
  exportCharacterJson,
  FACE_MARKS,
  FACIAL_HAIR_STYLES,
  getRosterStatus,
  HAIR_COLORS,
  HAIR_STYLES,
  HEADGEAR_STYLES,
  importCharacterJson,
  listCustomCharacters,
  OUTFIT_COLORS,
  POINT_BUY_BUDGET,
  PORTRAIT_IDS,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  parseRichText,
  pointBuySpent,
  ROSTER_KEY,
  randomizeAppearance,
  SKIN_TONES,
  STANDARD_ARRAY,
  type StorageLike,
  sanitizeCharacterName,
  saveCustomCharacter,
  type ValidationError,
  validateCharacterDraft,
} from '@luprodo/game';
import { type Ability, INVOCATION_PREREQUISITE, type Skill } from '@luprodo/rules';
import { ArtIcon, ArtProvider, Glyph, type GlyphName, roman, type Translate, useArt } from '@luprodo/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { assetUrl } from '../baseUrl';
import { ABILITY_KEYS, appContent, appT, portraitUrl, signed } from '../content';
import { readRecovery, useDirtyRoute } from '../dirtyRoute';
import type { Lang } from '../url';
import { ApexChoices } from './ApexChoices';
import { BuildShare, importError, importedBuild } from './BuildShare';
import { CharacterPreviewCanvas } from './CharacterPreviewCanvas';
import { creatorLabel, featureName, itemName, spellName } from './creatorLabels';
import {
  abilityScoreExcludingSlot,
  archetypeDraft,
  asiTargets,
  asiTargetsAt,
  bonusMode,
  canBoostAt,
  canStepAbility,
  catalogOf,
  EQUIP_SLOTS,
  type EquipSlot,
  equipmentOptions,
  featAllowed,
  featKey,
  getFeatSlot,
  isTwoHanded,
  type LevelOptions,
  levelOptions,
  MAX_LEVEL,
  MAX_POTIONS,
  newDraft,
  newDraftId,
  potionCount,
  previewAppearance,
  reconcileTraining,
  setAbilityMethod,
  setAsiAt,
  setBackground,
  setBlessedStrikes,
  setBonus,
  setBonusMode,
  setClass,
  setDivineOrder,
  setElementalAffinity,
  setElementalFury,
  setEquipment,
  setFeatAbilityAt,
  setFeatAt,
  setFightingStyle,
  setLevel,
  setMysticArcanum,
  setOriginFeat,
  setPotions,
  setPrimalOrder,
  setSecondFightingStyle,
  setSpecies,
  setSpeciesLineage,
  setSpellMastery,
  setSubclass,
  skillSlots,
  skillsRemaining,
  stepAbility,
  suggestedPortrait,
  toggleExpertise,
  toggleInvocation,
  toggleLimited,
  toggleMagicalDiscovery,
  toggleManeuver,
  toggleMetamagic,
  toggleSkill,
  toggleSpell,
} from './draftOps';
import { type ChoiceStep, LevelUpModal } from './LevelUpModal';
import { RelicForge } from './RelicForge';
import {
  commitHeroSheet,
  forgetSession,
  readSession,
  type SheetSession,
  sessionFor,
  sheetLimits,
} from './sheetSession';
import { TabletopSheet } from './TabletopSheet';
import './creator.css';

export const CREATOR_TABS = ['origin', 'class', 'abilities', 'skills', 'equipment', 'appearance'] as const;
export type CreatorTab = (typeof CREATOR_TABS)[number];
const MOTES = Array.from({ length: 24 }, (_, i) => i + 1);
const LEVEL_DOTS = Array.from({ length: MAX_LEVEL }, (_, n) => n + 1);
const PIP_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const TAB_GLYPH = {
  origin: 'book',
  class: 'sword',
  abilities: 'd20',
  skills: 'sparkles',
  equipment: 'armor',
  appearance: 'palette',
} as const;

/** Поле ошибки валидатора → раздел редактора (для точки-индикатора на вкладке). */
export function tabOfField(field: string): CreatorTab | 'header' {
  const root = field.split('.')[0] ?? field;
  if (['speciesId', 'speciesLineageId', 'originFeatId', 'backgroundId', 'backgroundBonuses'].includes(root))
    return 'origin';
  if (
    [
      'classId',
      'weaponMasteries',
      'level',
      'subclassId',
      'fightingStyleId',
      'secondFightingStyleId',
      'divineOrderId',
      'primalOrderId',
      'blessedStrikesId',
      'elementalFuryId',
      'elementalAffinityId',
      'maneuverIds',
      'invocationIds',
      'metamagicIds',
      'featId',
      'featAbility',
      'asiBonuses',
      'extraFeats',
    ].includes(root)
  )
    return 'class';
  if (root === 'baseAbilities' || root === 'abilityMethod') return 'abilities';
  if (
    [
      'skills',
      'expertiseSkills',
      'cantrips',
      'spells',
      'preparedSpells',
      'studentSkill',
      'savantSpells',
      'magicalDiscoveriesSpells',
      'mysticArcanum',
      'spellMastery',
      'signatureSpells',
      'boonExpertise',
      'energyResistances',
    ].includes(root)
  )
    return 'skills';
  if (root === 'equipment' || root === 'consumables' || root === 'magicItems') return 'equipment';
  if (root === 'appearance') return 'appearance';
  return 'header';
}

/** Текст ошибки: «Навыки: выберите ровно 4». */
export function errorText(t: Translate, e: ValidationError, prefix = 'ui.creator'): string {
  if (e.field === 'magicItems')
    return creatorLabel(t, e.code === 'attunementLimit' || e.code === 'conflict' ? e.code : 'invalid');
  const parts = e.field.split('.');
  const isExtraFeat = parts[0] === 'extraFeats';
  const root = isExtraFeat ? (parts[2] ?? 'extraFeats') : (parts[0] ?? e.field);
  const fieldKey = `${prefix}.field.${root}`;
  let code = e.code;
  if (root === 'asiBonuses' && code === 'invalidDistribution') code = 'asiDistribution';
  if (root === 'invocationIds' && code === 'required') {
    code =
      e.params?.feature === 'pactOfTheChain'
        ? 'chain'
        : e.params?.feature === 'thirstingBlade'
          ? 'thirstingBlade'
          : 'blade';
  }
  if (['maneuverIds', 'invocationIds', 'metamagicIds', 'expertiseSkills'].includes(root) && code === 'invalidSelection')
    code = 'exact';
  const codeKey = `${prefix}.err.${code}`;
  const baseField = root === 'spellMastery' ? creatorLabel(t, 'spellMastery') : t.has(fieldKey) ? t(fieldKey) : e.field;
  const field =
    isExtraFeat && parts[1] ? `${baseField} (${t('ui.creator.levelShort', { level: parts[1] })})` : baseField;
  const msg = t.has(codeKey) ? t(codeKey, e.params ?? {}) : e.code;
  return `${field}: ${msg}`;
}

const speedM = (s: { m: number } | { ft: number } | undefined) =>
  !s ? 0 : 'm' in s ? s.m : Math.round(s.ft * 0.3 * 10) / 10;

const plainRich = (t: Translate, raw: string | undefined): string => {
  if (!raw) return '';
  return parseRichText(t(raw), appContent())
    .map((n) => (n.t === 'text' || n.t === 'link' ? t(n.text) : ''))
    .join('');
};

export interface CharacterCreatorProps {
  lang: Lang;
  onBack(): void;
  onBattle(hero: CharacterDraft): void;
  onLang?(lang: Lang): void;
}

type Toast = { id: number; text: string; tone: 'ok' | 'warn' };

function browserRosterStorage(): StorageLike | undefined {
  try {
    const ls = globalThis.window?.localStorage;
    if (ls) {
      ls.getItem(ROSTER_KEY);
      return ls;
    }
  } catch {
    // Private mode / blocked localStorage
  }
  return undefined;
}

function isQuotaError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: unknown }).name;
  const msg = err instanceof Error ? err.message : '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quotaExceeded/i.test(msg);
}

function isRosterCorrupt(store: StorageLike | undefined): boolean {
  if (!store) return false;
  try {
    const raw = store.getItem(ROSTER_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.version !== 1 || !Array.isArray(parsed.roster);
  } catch {
    return true;
  }
}

function recoverHero() {
  const content = appContent();
  return readRecovery('creator', (raw) => {
    const { hero, sheet, portraitLocked } = raw as { hero: CharacterDraft; sheet: unknown; portraitLocked: boolean };
    // Incomplete choices are precisely what we want to recover. Reject malformed
    // fields rather than requiring the draft to be ready for the roster.
    if (typeof hero?.name !== 'string' || hero.name.length > 40 || typeof portraitLocked !== 'boolean') return;
    const { errors } = validateCharacterDraft(hero, content);
    if (
      errors.some(
        (e) =>
          ![
            'required',
            'invalidName',
            'invalidSelection',
            'invalidDistribution',
            'outOfRange',
            'conflict',
            'attunementLimit',
          ].includes(e.code) || e.field === 'level',
      )
    )
      return;
    for (const list of [hero.skills, hero.cantrips, hero.spells, hero.weaponMasteries, hero.consumables]) {
      if (!Array.isArray(list) || !list.every((id) => typeof id === 'string')) return;
    }
    const preview = sheet
      ? sessionFor(sheetLimits(content, hero, computeCharacterPreview(hero, content)), sheet)
      : null;
    return { hero, portraitLocked, preview };
  });
}

export function CharacterCreator({ lang, onBack, onBattle, onLang }: CharacterCreatorProps) {
  const content = appContent();
  const t = appT(lang);
  const [roster, setRoster] = useState<CharacterDraft[]>(() => listCustomCharacters(undefined, content));
  const openDraft = (d: CharacterDraft) => reconcileTraining(content, d);
  const [recovered] = useState(recoverHero);
  const [draft, setDraft] = useState<CharacterDraft>(
    () => recovered?.hero ?? (roster[0] ? openDraft(roster[0]) : newDraft(content, t('ui.creator.defaultName'))),
  );
  const [portraitLocked, setPortraitLocked] = useState(() => recovered?.portraitLocked ?? Boolean(roster[0]));
  const [tab, setTab] = useState<CreatorTab>('origin');
  const [compact, setCompact] = useState(false);
  const advisorRef = useRef<HTMLDetailsElement>(null);
  const [showSheet, setShowSheet] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);
  const [guide, setGuide] = useState<ChoiceStep[]>([]);
  const [guideIndex, setGuideIndex] = useState(0);
  const [importId, setImportId] = useState(0);
  const openLevel = () => {
    if (toolsRef.current) toolsRef.current.open = false;
    setLevelOpen(true);
  };
  const [guidedHero, setGuidedHero] = useState('');
  const guideKey = `${draft.id}:${draft.classId}:${draft.level}`;
  useEffect(() => {
    if (guidedHero !== guideKey) setGuide([]);
  }, [guidedHero, guideKey]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const [copyBox, setCopyBox] = useState('');
  const [baseline, setBaseline] = useState<CharacterDraft | null>(() => {
    if (!recovered) return draft;
    const saved = roster.find((d) => d.id === draft.id);
    return saved ? openDraft(saved) : null;
  });
  const [presetKey, setPresetKey] = useState<string | null>(recovered || roster[0] ? null : 'ui.creator.defaultName');
  const [previewSheet, setPreviewSheet] = useState<SheetSession | null>(recovered?.preview ?? null);
  const replaceDraft = useCallback(
    (hero: CharacterDraft, key: string | null = null, sheet: SheetSession | null = null) => {
      setArmedDeleteId(null);
      setCopyBox('');
      setGuide([]);
      setPresetKey(key);
      setBaseline(hero);
      setPreviewSheet(sheet);
      setDraft(hero);
    },
    [],
  );
  useEffect(() => {
    if (!presetKey) return;
    const name = t(presetKey);
    setDraft((d) => ({ ...d, name }));
    setBaseline((d) => d && { ...d, name });
  }, [presetKey, t]);
  const fileRef = useRef<HTMLInputElement>(null);
  const toolsRef = useRef<HTMLDetailsElement>(null);
  const bannerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!importId) return;
    if (toolsRef.current) toolsRef.current.open = false;
    bannerRef.current?.focus({ preventScroll: true });
  }, [importId]);
  const presetsRef = useRef<HTMLDetailsElement>(null);
  const toastId = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 959px)');
    const syncLayout = () => {
      setCompact(mq.matches);
      if (toolsRef.current) toolsRef.current.open = false;
    };
    syncLayout();
    mq.addEventListener('change', syncLayout);
    return () => mq.removeEventListener('change', syncLayout);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      for (const { current } of [toolsRef, presetsRef, advisorRef]) {
        if (current?.open && !current.contains(target)) current.open = false;
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-level-modal][open]')) return;
      const menu = [toolsRef, presetsRef, advisorRef].find((ref) => ref.current?.open)?.current;
      if (menu) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      } else setShowSheet(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${t('ui.creator.title')} · ${t('ui.hub.title')}`;
  }, [lang, t]);

  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), toast.tone === 'warn' ? 6000 : 4200);
    return () => clearTimeout(h);
  }, [toast]);
  useEffect(() => {
    if (!armedDeleteId) return;
    const h = setTimeout(() => setArmedDeleteId(null), 3000);
    return () => clearTimeout(h);
  }, [armedDeleteId]);

  const say = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, tone });
  }, []);

  const checked = useMemo(() => ({ ...draft, name: sanitizeCharacterName(draft.name) }), [draft]);
  const validation = useMemo(() => validateCharacterDraft(checked, content), [checked, content]);
  const preview = useMemo(() => {
    try {
      return computeCharacterPreview(checked, content);
    } catch {
      return null;
    }
  }, [checked, content]);
  const savedCopy = roster.find((d) => d.id === draft.id);
  const armDelete = savedCopy && armedDeleteId === savedCopy.id;
  const edited =
    !!previewSheet ||
    !!presetKey?.startsWith('ui.archetype.') ||
    JSON.stringify(baseline) !== JSON.stringify(draft) ||
    (!!savedCopy && JSON.stringify(openDraft(savedCopy)) !== JSON.stringify(baseline));
  const dirty = !savedCopy || edited;
  const recovery = useMemo(
    () => (edited ? { hero: draft, sheet: previewSheet, portraitLocked } : undefined),
    [edited, draft, previewSheet, portraitLocked],
  );
  const confirmDiscardIfDirty = useDirtyRoute(
    'creator',
    recovery,
    lang === 'ru' ? 'Отменить несохранённые изменения героя?' : 'Discard unsaved character changes?',
  );
  const errorTabs = useMemo(() => new Set(validation.errors.map((e) => tabOfField(e.field))), [validation]);

  const update = useCallback((fn: (d: CharacterDraft) => CharacterDraft) => setDraft((d) => fn(d)), []);
  const setAppearance = (patch: Partial<CharacterAppearance>) => {
    if ('portraitId' in patch) setPortraitLocked(true);
    update((d) => {
      const next: CharacterAppearance = { ...d.appearance, ...patch };
      if (next.facialHair === undefined) delete next.facialHair;
      if (next.headgear === undefined || next.headgear === 'none') delete next.headgear;
      if (next.faceMark === undefined || next.faceMark === 'none') delete next.faceMark;
      return { ...d, appearance: next };
    });
  };
  const randomizeLook = () => {
    update((d) => ({ ...d, appearance: randomizeAppearance(d.appearance) }));
  };

  const refreshRoster = (store = browserRosterStorage()) => {
    const list = listCustomCharacters(store, content);
    setRoster(list);
    return list;
  };

  const save = (hero = checked): boolean => {
    if (!validateCharacterDraft(hero, content).ok) {
      say(t('ui.creator.toast.invalid'), 'warn');
      return false;
    }
    const store = browserRosterStorage();
    if (isRosterCorrupt(store)) {
      say(t('ui.creator.toast.rosterCorrupt'), 'warn');
      return false;
    }
    try {
      const result = saveCustomCharacter(hero, store, content);
      const list = listCustomCharacters(store, content);
      if (!list.some((d) => d.id === hero.id && JSON.stringify(d) === JSON.stringify(hero))) {
        say(t('ui.creator.toast.rosterCorrupt'), 'warn');
        return false;
      }
      const durable = result.persisted && !getRosterStatus(store).volatile;
      if (durable) setRoster(list);
      if (!commitHeroSheet(content, hero, previewSheet, durable)) {
        say(
          lang === 'ru'
            ? 'Сохранено только до перезагрузки — экспортируйте JSON'
            : 'Saved only until reload — export JSON now',
          'warn',
        );
        return false;
      }
      replaceDraft(hero);
      say(t('ui.creator.toast.saved', { name: hero.name }));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (isQuotaError(err)) say(t('ui.creator.toast.quotaExceeded'), 'warn');
      else if (msg.includes('creator.rosterFull')) say(t('ui.creator.toast.rosterFull'), 'warn');
      else if (msg.includes('creator.rosterCorrupt')) say(t('ui.creator.toast.rosterCorrupt'), 'warn');
      else say(t('ui.creator.toast.saveFailed'), 'warn');
      return false;
    }
  };

  const goToChoice = (steps: ChoiceStep[], index: number) => {
    const choice = steps[index];
    if (!choice) return;
    setGuideIndex(index);
    setShowSheet(false);
    const target = choice.anchor === 'boon' || choice.field === 'signatureSpells' ? 'skills' : tabOfField(choice.field);
    setTab(target === 'header' ? 'class' : target);
    requestAnimationFrame(() => {
      if (choice.field === 'featId' && choice.level)
        document.querySelector<HTMLButtonElement>(`[data-creator-feat-slot="${choice.level}"]`)?.click();
      const section =
        document.getElementById(`cc-sec-${choice.anchor}`) ??
        document.getElementById('cc-sec-training') ??
        document.getElementById('cc-sec-subclass');
      section?.scrollIntoView({ block: 'start' });
      section?.focus({ preventScroll: true });
    });
  };
  const applyLevel = (hero: CharacterDraft, manual: boolean, steps: ChoiceStep[]) => {
    setLevelOpen(false);
    setDraft(hero);
    setGuidedHero(`${hero.id}:${hero.classId}:${hero.level}`);
    setGuide(steps);
    if (manual) goToChoice(steps, 0);
    else if (savedCopy) save(hero);
  };

  const remove = () => {
    if (!savedCopy) return;
    if (!armDelete) {
      setArmedDeleteId(savedCopy.id);
      return;
    }
    setArmedDeleteId(null);
    if (toolsRef.current) toolsRef.current.open = false;
    const store = browserRosterStorage();
    let deleted = false;
    try {
      deleted = deleteCustomCharacter(draft.id, store);
    } catch {
      deleted = false;
    }
    if (!deleted) {
      say(t('ui.creator.toast.deleteFailed'), 'warn');
      return;
    }
    forgetSession(draft.id);
    const list = refreshRoster(store);
    setPortraitLocked(Boolean(list[0]));
    replaceDraft(
      list[0] ? openDraft(list[0]) : newDraft(content, t('ui.creator.defaultName')),
      list[0] ? null : 'ui.creator.defaultName',
    );
    say(t('ui.creator.toast.deleted', { name: savedCopy.name }));
  };

  const exportJson = async () => {
    let downloaded = false;
    const session = previewSheet ?? readSession(checked.id);
    const json = JSON.stringify({ ...JSON.parse(exportCharacterJson(checked)), ...(session ? { session } : {}) });
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${checked.id}.json`;
      a.click();
      downloaded = true;
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Без Blob/URL (старые окружения) — только буфер обмена.
    }
    let copied = false;
    try {
      await navigator.clipboard.writeText(json);
      copied = true;
    } catch {
      /* manual copy below */
    }
    setCopyBox(copied ? '' : json);
    if (toolsRef.current) toolsRef.current.open = !copied;
    const download =
      lang === 'ru'
        ? downloaded
          ? 'Загрузка запущена'
          : 'Загрузка не началась'
        : downloaded
          ? 'Download started'
          : 'Download failed';
    const clipboard =
      lang === 'ru'
        ? copied
          ? 'JSON скопирован'
          : 'Скопируйте JSON вручную'
        : copied
          ? 'JSON copied'
          : 'Copy JSON manually';
    say(`${download} · ${clipboard}`, downloaded && copied ? 'ok' : 'warn');
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const d = { ...openDraft(importCharacterJson(json, content)), id: newDraftId() };
      const sheet = sessionFor(sheetLimits(content, d, computeCharacterPreview(d, content)), JSON.parse(json).session);
      if (!confirmDiscardIfDirty()) return;
      setImportId((n) => n + 1);
      setPortraitLocked(true);
      replaceDraft(d, null, sheet);
      say(`${lang === 'ru' ? 'Предпросмотр копии' : 'Copy preview'} · ${d.name}`);
    } catch {
      say(t('ui.creator.toast.importFailed'), 'warn');
    }
  };

  const notifyShare = useCallback(
    (text: string, tone?: Toast['tone']) => {
      if (toolsRef.current) toolsRef.current.open = false;
      say(text, tone);
    },
    [say],
  );
  const openBuild = useCallback(
    (hero: CharacterDraft) => {
      if (!confirmDiscardIfDirty()) return;
      setImportId((n) => n + 1);
      setPortraitLocked(true);
      replaceDraft(hero, null, sessionFor(sheetLimits(content, hero, computeCharacterPreview(hero, content))));
      notifyShare(`${creatorLabel(t, 'imported')}: ${hero.name}`);
    },
    [notifyShare, t, confirmDiscardIfDirty, replaceDraft, content],
  );
  useEffect(() => {
    const importFragment = () => {
      const code = window.location.hash.slice(1);
      if (!code.startsWith('LUPRODO')) return;
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
      try {
        openBuild(importedBuild(code));
      } catch (error) {
        notifyShare(importError(t, error), 'warn');
      }
    };
    importFragment();
    window.addEventListener('hashchange', importFragment);
    return () => window.removeEventListener('hashchange', importFragment);
  }, [notifyShare, openBuild, t]);
  const share = <BuildShare t={t} draft={checked} invalid={!validation.ok} onBuild={openBuild} notify={notifyShare} />;

  const applyArchetype = (id: BattleArchetypeId) => {
    if (!confirmDiscardIfDirty()) return;
    if (presetsRef.current) presetsRef.current.open = false;
    const name = savedCopy ? draft.name : t(`ui.archetype.${id}`);
    const d = archetypeDraft(id, content, name);
    setPortraitLocked(false);
    replaceDraft({ ...d, id: draft.id }, savedCopy ? null : `ui.archetype.${id}`);
  };

  const toBattle = () => {
    if (dirty && !save()) return;
    onBattle(checked);
  };

  const cls = content.classes[draft.classId];
  const sp = content.species[draft.speciesId];
  const step = CREATOR_TABS.indexOf(tab);
  const {
    speciesId: appSpeciesId,
    outfitStyle: appOutfitStyle,
    bodyType,
    heightScale,
    skinTone,
    hairStyle,
    hairColor,
    eyeColor,
    facialHair,
    headgear,
    cloakStyle,
    faceMark,
    outfitPrimary,
    outfitSecondary,
    accentColor,
    cloakColor,
    portraitId,
  } = draft.appearance;
  const bodyItemId = draft.equipment.body;
  const appearance = useMemo(
    () =>
      previewAppearance(
        {
          speciesId: draft.speciesId,
          classId: draft.classId,
          equipment: { body: bodyItemId },
          appearance: {
            ...(appSpeciesId !== undefined ? { speciesId: appSpeciesId } : {}),
            ...(appOutfitStyle !== undefined ? { outfitStyle: appOutfitStyle } : {}),
            bodyType,
            heightScale,
            skinTone,
            hairStyle,
            hairColor,
            ...(eyeColor !== undefined ? { eyeColor } : {}),
            ...(facialHair !== undefined ? { facialHair } : {}),
            ...(headgear !== undefined ? { headgear } : {}),
            ...(cloakStyle !== undefined ? { cloakStyle } : {}),
            ...(faceMark !== undefined ? { faceMark } : {}),
            outfitPrimary,
            outfitSecondary,
            accentColor,
            cloakColor,
            portraitId,
          },
        },
        content,
      ),
    [
      content,
      draft.speciesId,
      draft.classId,
      bodyItemId,
      appSpeciesId,
      appOutfitStyle,
      bodyType,
      heightScale,
      skinTone,
      hairStyle,
      hairColor,
      eyeColor,
      facialHair,
      headgear,
      cloakStyle,
      faceMark,
      outfitPrimary,
      outfitSecondary,
      accentColor,
      cloakColor,
      portraitId,
    ],
  );
  const subtitle = [
    cls ? t(cls.name) : draft.classId,
    t('ui.creator.levelShort', { level: draft.level }),
    sp ? t(sp.name) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const tabletop = showSheet && validation.ok && preview;
  useEffect(() => {
    if (showSheet && !tabletop) setShowSheet(false);
  }, [showSheet, tabletop]);
  const analysis = useMemo(() => preview && evaluateDraftBuild(content, draft), [content, draft, preview]);
  const levelButton = (
    <button
      type="button"
      className="cc-btn cc-promote"
      disabled={draft.level >= MAX_LEVEL}
      data-creator-upgrade={tab === 'class' ? 'editor' : 'roster'}
      aria-label={t('ui.level.title')}
      onClick={openLevel}
      title={t('ui.level.title')}
    >
      <b>{t('ui.creator.levelShort', { level: draft.level })}</b>
      {draft.level < MAX_LEVEL && (
        <>
          <span>{creatorLabel(t, 'level')}</span> ↑
        </>
      )}
    </button>
  );
  const rosterPicker = () => (
    <div className="cc-roster-row">
      <label className="cc-roster">
        <span>{t('ui.creator.roster')}</span>
        <select
          value={savedCopy ? draft.id : ''}
          onChange={(e) => {
            const d = roster.find((r) => r.id === e.target.value);
            if (d && confirmDiscardIfDirty()) {
              if (presetsRef.current) presetsRef.current.open = false;
              setPortraitLocked(true);
              replaceDraft(openDraft(d));
            }
          }}
          data-creator-roster
        >
          {savedCopy ? null : <option value="">{t('ui.creator.unsaved', { name: checked.name || '—' })}</option>}
          {roster.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {t(content.classes[d.classId]?.name ?? d.classId)} {d.level}
            </option>
          ))}
        </select>
      </label>
      {newButton}
    </div>
  );
  const newButton = (
    <button
      type="button"
      className="cc-btn"
      onClick={() => {
        if (presetsRef.current) presetsRef.current.open = false;
        if (!confirmDiscardIfDirty()) return;
        setPortraitLocked(false);
        replaceDraft(newDraft(content, t('ui.creator.defaultName'), draft.classId), 'ui.creator.defaultName');
      }}
      data-creator-new
    >
      + {t('ui.creator.new')}
    </button>
  );
  const languages = onLang ? (
    <fieldset className="cc-seg cc-seg--mini" aria-label={t('ui.hub.lang')}>
      {(['ru', 'en'] as const).map((l) => (
        <button type="button" key={l} aria-pressed={l === lang} onClick={() => onLang(l)} data-lang-btn={l}>
          {l.toUpperCase()}
        </button>
      ))}
    </fieldset>
  ) : null;

  const dmLink = !tabletop && (
    <a className="cc-btn cc-dm" target="_blank" rel="noopener" href={`?page=dm&lang=${lang}`}>
      {t('ui.dm.title')}
    </a>
  );
  const stats = <StatSheet t={t} draft={draft} preview={preview} />;
  const goToTab = (id: CreatorTab) => {
    setShowSheet(false);
    setTab(id);
    document.getElementById('cc-tabpanel')?.scrollTo(0, 0);
  };
  const openSheet = () => {
    if (validation.ok && preview) setShowSheet(true);
    else if (advisorRef.current) advisorRef.current.open = true;
  };
  const focusTab = (key: string) => {
    const count = CREATOR_TABS.length;
    const keys: Record<string, number> = {
      Home: 0,
      End: count - 1,
      [compact ? 'ArrowLeft' : 'ArrowUp']: (step + count - 1) % count,
      [compact ? 'ArrowRight' : 'ArrowDown']: (step + 1) % count,
    };
    const index = keys[key];
    const id = index === undefined ? undefined : CREATOR_TABS[index];
    if (!id) return false;
    goToTab(id);
    document.getElementById(`cc-tab-${id}`)?.focus();
    return true;
  };
  const tabInfo = {
    origin: [sp && t(sp.name), t(content.backgrounds[draft.backgroundId]?.name ?? draft.backgroundId)]
      .filter(Boolean)
      .join(' · '),
    class: [cls && t(cls.name), draft.subclassId && t(content.subclasses[draft.subclassId]?.name ?? draft.subclassId)]
      .filter(Boolean)
      .join(' · '),
    abilities: `${t('ui.creator.skills')} · ${draft.skills.length}`,
    skills: `${t('ui.creator.cantrips')} ${draft.cantrips.length} · ${t('ui.creator.field.spells')} ${draft.spells.length}`,
    equipment: `${creatorLabel(t, 'forge')} · ${draft.magicItems?.length ?? 0}`,
    appearance: `${t('ui.creator.portrait')} · ${t(`ui.creator.portraitName.${portraitId}`)}`,
  };
  return (
    <ArtProvider base={assetUrl('assets')} style="painted" pixelate={false}>
      <div
        className="cc"
        data-creator
        data-magic={(tab === 'skills' && !tabletop) || undefined}
        data-sheet-open={showSheet || undefined}
        data-playing={tabletop ? 'true' : undefined}
      >
        <div className="cc-hall" aria-hidden="true">
          <img alt="" src={assetUrl('assets/art/panels/panel-prologue-04.webp')} />
          {MOTES.map((i) => (
            <i
              key={`mote-${i + 1}`}
              style={{
                left: `${(i * 37) % 70}%`,
                animationDelay: `-${(i * 5.7) % 17}s`,
                animationDuration: `${11 + (i % 8)}s`,
              }}
            />
          ))}
        </div>
        {levelOpen && (
          <LevelUpModal
            t={t}
            draft={checked}
            saved={!!savedCopy}
            onClose={() => setLevelOpen(false)}
            onApply={applyLevel}
          />
        )}
        <section className="cc-head" ref={bannerRef} tabIndex={-1} aria-label={`${draft.name} · ${subtitle}`}>
          <div className="cc-head__nav">
            <button
              type="button"
              className="cc-btn cc-btn--ghost"
              onClick={() => {
                if (confirmDiscardIfDirty()) onBack();
              }}
              aria-label={t('ui.creator.toMenu')}
              data-creator-back
            >
              <span aria-hidden>←</span> <span>{creatorLabel(t, 'menu')}</span>
            </button>
          </div>
          <details
            className="cc-presets"
            ref={presetsRef}
            name="cc-menu"
            onToggle={(e) => {
              if (e.currentTarget.open) setArmedDeleteId(null);
            }}
          >
            <summary aria-label={`${t('ui.creator.roster')} · ${t('ui.creator.archetypes')}`}>
              <img src={portraitUrl(portraitId)} alt="" />
              <span>{creatorLabel(t, 'heroes')}</span>
              <Glyph name="chevron" />
            </summary>
            <div className="cc-popover">
              {rosterPicker()}
              <Presets t={t} applyArchetype={applyArchetype} />
            </div>
          </details>
          <label className="cc-name">
            <span>{t('ui.creator.name')}</span>
            <input
              aria-label={t('ui.creator.name')}
              value={draft.name}
              maxLength={40}
              placeholder={t('ui.creator.namePlaceholder')}
              onChange={(e) => {
                const name = e.target.value;
                setPresetKey(null);
                update((d) => ({ ...d, name }));
              }}
              onBlur={() => update((d) => ({ ...d, name: sanitizeCharacterName(d.name) }))}
              aria-invalid={validation.errors.some((e) => e.field === 'name')}
              data-creator-name
            />
          </label>
          {!tabletop && levelButton}
          <details className="cc-advisor" ref={advisorRef} name="cc-menu">
            <summary
              data-creator-errors={validation.errors.length}
              title={t('ui.build.title')}
              aria-label={t('ui.build.title')}
            >
              <Glyph name="inspiration" />
              <span>{creatorLabel(t, 'advisor')}</span>
              <b>{validation.errors.length || analysis?.warnings.length || '✓'}</b>
            </summary>
            <div className="cc-popover">
              <div className={`cc-valid ${validation.ok ? 'is-ok' : 'is-bad'}`}>
                {validation.ok
                  ? t('ui.creator.valid')
                  : validation.errors.map((e) => (
                      <button
                        key={`${e.field}:${e.code}`}
                        type="button"
                        className="cc-btn"
                        onClick={() => {
                          if (advisorRef.current) advisorRef.current.open = false;
                          const dest = tabOfField(e.field);
                          if (dest === 'header')
                            document.querySelector<HTMLInputElement>('[data-creator-name]')?.focus();
                          else goToTab(dest);
                        }}
                      >
                        {errorText(t, e)}
                      </button>
                    ))}
              </div>
              {preview && analysis && <BuildAdvice t={t} draft={draft} preview={preview} analysis={analysis} />}
            </div>
          </details>
          <div className="cc-head__actions">
            <button
              type="button"
              className="cc-btn cc-btn--gold"
              disabled={!validation.ok}
              onClick={() => save()}
              title={validation.ok ? undefined : t('ui.creator.fixErrors')}
              data-creator-save
              data-dirty={dirty ? '1' : '0'}
            >
              {t('ui.creator.save')}
            </button>
            <details
              className="cc-tools"
              ref={toolsRef}
              name="cc-menu"
              onToggle={(e) => {
                if (!e.currentTarget.open) setArmedDeleteId(null);
              }}
            >
              <summary aria-label={t('ui.creator.moreActions')} title={t('ui.creator.moreActions')}>
                <Glyph name="menu" />
                <span>{creatorLabel(t, 'tools')}</span>
              </summary>
              <div className="cc-popover">
                {compact && languages}
                {!tabletop && share}
                {dmLink}
                <button
                  type="button"
                  className={`cc-btn ${armDelete ? 'cc-btn--danger' : ''}`}
                  disabled={!savedCopy}
                  onClick={remove}
                  data-creator-delete
                >
                  {armDelete ? `${t('ui.creator.deleteConfirm')} · ${savedCopy.name}` : t('ui.creator.delete')}
                </button>
                <button type="button" className="cc-btn" onClick={exportJson} data-creator-export>
                  {t('ui.creator.export')}
                </button>
                {copyBox && (
                  <textarea aria-label="JSON" readOnly value={copyBox} onFocus={(e) => e.currentTarget.select()} />
                )}
                <button
                  type="button"
                  className="cc-btn"
                  onClick={() => {
                    if (toolsRef.current) toolsRef.current.open = false;
                    fileRef.current?.click();
                  }}
                  data-creator-import
                >
                  {t('ui.creator.import')}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    void importFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
            </details>
            {!compact && languages}
          </div>
        </section>
        <div role="status" aria-atomic="true" className="cc-notifications">
          {toast && (
            <div key={toast.id} className={`cc-toast cc-toast--${toast.tone}`} data-creator-toast={toast.tone}>
              <span aria-hidden="true">{toast.tone === 'ok' ? '✓' : '⚠'}</span> {toast.text}
            </div>
          )}
        </div>

        <div className="cc-body">
          {tabletop ? (
            <TabletopSheet
              key={`${draft.id}-${importId}-${dirty ? 'preview' : 'saved'}`}
              t={t}
              draft={checked}
              preview={tabletop}
              draftSheet={dirty ? { value: previewSheet, update: setPreviewSheet } : null}
              onLevel={openLevel}
              onClose={() => setShowSheet(false)}
              onExport={exportJson}
              onImport={() => fileRef.current?.click()}
              share={share}
              onPrepare={(next) => {
                if (!dirty) return save(next);
                setDraft(next);
                return true;
              }}
            >
              <BattleStats t={t} preview={tabletop} />
              {stats}
            </TabletopSheet>
          ) : (
            <>
              <div className="cc-rail">
                <div className="cc-brand">
                  <span className="cc-crest">
                    <Glyph name="d20" />
                  </span>
                  <h1 aria-label={t('ui.creator.title')}>{creatorLabel(t, 'studio')}</h1>
                </div>
                <div
                  className="cc-tabs"
                  role="tablist"
                  aria-orientation={compact ? 'horizontal' : 'vertical'}
                  aria-label={t('ui.creator.editor')}
                >
                  {CREATOR_TABS.map((id, index) => (
                    <button
                      type="button"
                      role="tab"
                      key={id}
                      id={`cc-tab-${id}`}
                      aria-selected={tab === id}
                      tabIndex={tab === id ? 0 : -1}
                      onKeyDown={(event) => {
                        if (focusTab(event.key)) event.preventDefault();
                      }}
                      aria-label={`${index + 1}. ${t(`ui.creator.tab.${id}`)}`}
                      aria-controls="cc-tabpanel"
                      className="cc-tab"
                      title={creatorLabel(t, id)}
                      onClick={() => goToTab(id)}
                      data-creator-tab={id}
                      data-has-error={errorTabs.has(id) ? '1' : '0'}
                    >
                      <Glyph name={TAB_GLYPH[id]} />
                      <span>
                        {creatorLabel(t, id)}
                        <small>{tabInfo[id]}</small>
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="cc-btn cc-sheet-toggle"
                  aria-expanded={false}
                  aria-controls="cc-sheet"
                  aria-label={
                    validation.ok
                      ? t(compact ? 'ui.creator.sheet' : 'ui.sheet.open')
                      : t('ui.creator.errors', { n: validation.errors.length })
                  }
                  title={creatorLabel(t, 'tabletop')}
                  onClick={openSheet}
                >
                  <Glyph name="scroll" />
                  <span>{creatorLabel(t, 'tabletop')}</span>
                </button>
                <button
                  type="button"
                  className="cc-cta"
                  disabled={!validation.ok}
                  onClick={toBattle}
                  aria-label={dirty ? t('ui.creator.saveBattle') : t('ui.creator.toBattle')}
                  data-creator-battle
                  data-creator-to-lobby
                >
                  <Glyph name="daggers" />
                  <span>{dirty ? t('ui.creator.saveBattle') : t('ui.creator.toBattle')}</span>
                </button>
              </div>
              <section className="cc-center" aria-label={t('ui.creator.preview.title')}>
                <CharacterPreviewCanvas
                  appearance={appearance}
                  equipment={draft.equipment}
                  name={checked.name}
                  subtitle={subtitle}
                  t={t}
                />
                {preview && <BattleStats t={t} preview={preview} />}
              </section>
              <section className="cc-panel cc-editor" aria-label={t('ui.creator.editor')}>
                <header className="cc-worktitle">
                  <Glyph name={TAB_GLYPH[tab]} />
                  <h2>{creatorLabel(t, tab)}</h2>
                  <span>
                    {step + 1} / {CREATOR_TABS.length}
                  </span>
                </header>
                {guide.length > 0 && (
                  <div className="cc-guide cc-line">
                    <select
                      aria-label={t('ui.level.choices')}
                      value={guideIndex}
                      onChange={(e) => goToChoice(guide, Number(e.target.value))}
                    >
                      {guide.map((item, i) => (
                        <option key={`${item.field}-${item.label}`} value={i}>
                          {i + 1}/{guide.length} · {item.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="cc-btn"
                      onClick={() => goToChoice(guide, (guideIndex + 1) % guide.length)}
                    >
                      {t('ui.creator.next')} →
                    </button>
                    <button
                      type="button"
                      className="cc-btn"
                      aria-label={t('ui.saves.close')}
                      onClick={() => setGuide([])}
                    >
                      ×
                    </button>
                  </div>
                )}
                <div
                  key={tab}
                  className="cc-tabpanel"
                  id="cc-tabpanel"
                  role="tabpanel"
                  aria-labelledby={`cc-tab-${tab}`}
                >
                  {tab === 'origin' ? (
                    <OriginTab t={t} draft={draft} update={update} keepPortrait={portraitLocked} />
                  ) : null}
                  {tab === 'class' ? (
                    <ClassTab t={t} draft={draft} update={update} keepPortrait={portraitLocked} />
                  ) : null}
                  {tab === 'abilities' && (
                    <>
                      <SectionLinks t={t} links={['abilities', 'skills']} />
                      <AbilitiesTab t={t} draft={draft} update={update} preview={preview} />
                      <SkillChoices t={t} draft={draft} update={update} preview={preview} />
                    </>
                  )}
                  {tab === 'skills' && (
                    <SkillsTab
                      key={guideKey}
                      t={t}
                      draft={draft}
                      update={update}
                      preview={preview}
                      errors={validation.errors}
                    />
                  )}
                  {tab === 'equipment' ? <EquipmentTab t={t} draft={draft} update={update} /> : null}
                  {tab === 'appearance' ? (
                    <AppearanceTab t={t} a={draft.appearance} set={setAppearance} onRandomize={randomizeLook} />
                  ) : null}
                  {tab === 'origin' && <PortraitPicker t={t} a={draft.appearance} set={setAppearance} />}
                  {stats}
                </div>
                <footer className="cc-walk">
                  <button
                    className="cc-btn"
                    type="button"
                    disabled={step === 0}
                    onClick={() => setTab(CREATOR_TABS[step - 1] ?? tab)}
                  >
                    ← {t('ui.creator.prev')}
                  </button>
                  <button
                    type="button"
                    className="cc-summary-link"
                    onClick={() => document.getElementById('cc-sheet')?.scrollIntoView({ block: 'start' })}
                  >
                    {t('ui.creator.sheet')}
                  </button>
                  <button
                    className="cc-btn cc-btn--gold"
                    type="button"
                    onClick={() => {
                      const next = CREATOR_TABS[step + 1];
                      if (next) setTab(next);
                      else openSheet();
                    }}
                  >
                    {step + 1 >= CREATOR_TABS.length ? t('ui.sheet.open') : t('ui.creator.next')} →
                  </button>
                </footer>
              </section>
            </>
          )}
        </div>
      </div>
    </ArtProvider>
  );
}

function Presets({ t, applyArchetype }: { t: Translate; applyArchetype(id: BattleArchetypeId): void }) {
  const content = appContent();
  return (
    <div className="cc-quick__pills">
      {(
        [
          {
            key: 'heroes',
            label: t('ui.creator.groupHeroes', { n: PRESET_ACADEMY_HEROES.length }),
            items: PRESET_ACADEMY_HEROES,
          },
          {
            key: 'archetypes',
            label: t('ui.creator.groupArchetypes', { n: PRESET_CLASS_ARCHETYPES.length }),
            items: PRESET_CLASS_ARCHETYPES,
          },
        ] as const
      ).map((group) => (
        <div key={group.key} data-creator-preset-group={group.key}>
          <strong className="cc-eyebrow">{group.label}</strong>
          <div className="cc-grid">
            {group.items.map((p) => (
              <button
                type="button"
                key={p.id}
                className="cc-pill"
                onClick={() => applyArchetype(p.id)}
                data-creator-archetype={p.id}
              >
                {t(`ui.archetype.${p.id}`)}
                <small>
                  {t(content.classes[p.classId]?.name ?? p.classId)} {p.level}
                </small>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ——— Разделы редактора ———

type Preview = ReturnType<typeof computeCharacterPreview> | null;
interface TabProps {
  t: Translate;
  draft: CharacterDraft;
  update(fn: (d: CharacterDraft) => CharacterDraft): void;
}

function SectionLinks({ t, links }: { t: Translate; links: (string | false)[] }) {
  return (
    <nav className="cc-jump" aria-label={t('ui.creator.jump')}>
      {links.map(
        (key) =>
          key && (
            <button
              type="button"
              key={key}
              data-creator-jump={key}
              onClick={() => {
                const section = document.getElementById(`cc-sec-${key}`);
                section?.scrollIntoView({ block: 'start' });
                section?.focus({ preventScroll: true });
              }}
            >
              {key === 'field.spellMastery'
                ? creatorLabel(t, 'spellMastery')
                : key === 'forge'
                  ? creatorLabel(t, 'forge')
                  : t(`ui.creator.${key}`)}
            </button>
          ),
      )}
    </nav>
  );
}

function Section({
  title,
  aside,
  children,
  anchor,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  anchor?: string;
}) {
  return (
    <section className="cc-sec" id={anchor ? `cc-sec-${anchor}` : undefined} tabIndex={anchor ? -1 : undefined}>
      <header className="cc-sec__head">
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Card(props: {
  selected: boolean;
  onClick(): void;
  title: string;
  emblem?: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  data?: Record<string, string>;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="cc-card"
      aria-pressed={props.selected}
      disabled={props.disabled}
      onClick={props.onClick}
      {...props.data}
    >
      {props.emblem}
      <span className="cc-card__title">{props.title}</span>
      {props.meta ? <span className="cc-card__meta">{props.meta}</span> : null}
      {props.children ? <span className="cc-card__body">{props.children}</span> : null}
    </button>
  );
}

const abbr = (t: Translate, a: Ability) => t(`ui.creator.ab.${a}`);

const originArt: Record<string, string> = {
  aasimar: 'seraph-flight',
  dragonborn: 'crimson-fire-breath',
  dwarf: 'glacial-axe',
  elf: 'natures-veil',
  gnome: 'goodberry',
  goliath: 'giant-boulder',
  halfling: 'second-wind',
  human: 'aura-of-protection',
  orc: 'rage',
  tiefling: 'hell-passage',
};

function OriginTab({ t, draft, update, keepPortrait }: TabProps & { keepPortrait?: boolean }) {
  const content = appContent();
  const cat = catalogOf(content);
  const bg = content.backgrounds[draft.backgroundId];
  const activeSpecies = content.species[draft.speciesId];
  const mode = bonusMode(draft);
  const opts = levelOptions(content, draft);
  const lineages = cat.speciesLineagesBySpecies[draft.speciesId] ?? [];
  const [ability, setAbility] = useState<Ability>();
  const backgrounds = cat.backgrounds.filter((b) => !ability || b.abilities.includes(ability));
  return (
    <>
      <SectionLinks
        t={t}
        links={['species', 'background', draft.speciesId === 'human' && 'versatile', 'bonus', 'portrait']}
      />
      <Section anchor="species" title={t('ui.creator.species')}>
        <div className="cc-grid cc-grid--2 cc-species-grid">
          {cat.species.map((s) => {
            const traitSummary = s.traits
              .map((f) => {
                const feat = content.features[f];
                if (!feat) return f;
                const name = t(feat.name);
                const desc = plainRich(t, feat.description);
                return desc ? `${name}: ${desc}` : name;
              })
              .join('\n');
            return (
              <Card
                key={s.id}
                selected={draft.speciesId === s.id}
                onClick={() => update((d) => setSpecies(d, s.id, { keepPortrait, content }))}
                title={t(s.name)}
                emblem={
                  <img
                    alt=""
                    className="cc-emblem"
                    src={assetUrl(`assets/art/icons/icon-${originArt[s.id] ?? 'magic'}.webp`)}
                  />
                }
                meta={t('ui.common.meters', { m: speedM(s.speed) })}
                data={{ 'data-creator-species': s.id, title: traitSummary }}
              />
            );
          })}
        </div>
        {lineages.length > 0 && (
          <>
            <h3 className="cc-divider">{t('ui.creator.field.speciesLineageId')}</h3>
            <FeatureGrid
              t={t}
              kind="lineage"
              options={lineages.map((f) => f.id)}
              selected={[draft.speciesLineageId]}
              choose={(id) => update((d) => setSpeciesLineage(content, d, id))}
            />
          </>
        )}
        {activeSpecies ? (
          <ul className="cc-species-traits" data-creator-species-traits={activeSpecies.id}>
            {activeSpecies.traits.map((f) => {
              const feat = content.features[f];
              if (!feat) return null;
              return (
                <li key={f}>
                  <strong>{t(feat.name)}:</strong> {plainRich(t, feat.description)}
                </li>
              );
            })}
          </ul>
        ) : null}
      </Section>
      <Section
        anchor="background"
        title={t('ui.creator.background')}
        aside={
          <span className="cc-tag">
            {backgrounds.length} / {cat.backgrounds.length}
          </span>
        }
      >
        <fieldset className="cc-seg cc-filter" aria-label={t('ui.creator.filterAbility')}>
          <button type="button" aria-pressed={!ability} onClick={() => setAbility(undefined)}>
            {t('ui.creator.all')}
          </button>
          {ABILITY_KEYS.map((a) => (
            <button
              key={a}
              type="button"
              title={t(`rules.ability.${a}`)}
              aria-pressed={ability === a}
              onClick={() => setAbility(a === ability ? undefined : a)}
            >
              {abbr(t, a)}
            </button>
          ))}
        </fieldset>
        <div className="cc-grid cc-grid--2 cc-backgrounds">
          {backgrounds.map((b) => (
            <Card
              key={b.id}
              selected={draft.backgroundId === b.id}
              onClick={() => update((d) => setBackground(content, d, b.id))}
              title={t(b.name)}
              meta={b.abilities.map((a) => abbr(t, a)).join(' · ')}
              data={{ 'data-creator-background': b.id, title: featureDescription(t, b.originFeat) }}
            >
              {b.skills.map((s) => t(`rules.glossary.skill.${s}.name`)).join(', ')}
              <span className="cc-tag cc-tag--gold">{featureName(t, b.originFeat)}</span>
            </Card>
          ))}
        </div>
      </Section>
      {bg && (
        <p className="cc-note">
          <Glyph name="book" />{' '}
          <span>
            <strong>{featureName(t, bg.originFeat)}</strong> · {featureDescription(t, bg.originFeat)}
          </span>
        </p>
      )}
      {draft.speciesId === 'human' && opts && (
        <Section anchor="versatile" title={t('ui.creator.field.originFeatId')}>
          <FeatureGrid
            t={t}
            kind="origin-feat"
            options={[...cat.originFeats, ...cat.magicInitiateTraditions].map((f) => f.id)}
            selected={[opts.originFeatId]}
            choose={(id) => update((d) => setOriginFeat(content, d, id))}
            locked={(id) =>
              opts.originFeats.includes(id)
                ? undefined
                : t(featKey(bg?.originFeat) === featKey(id) ? 'ui.creator.alreadyGranted' : 'ui.creator.fromLevel')
            }
          />
        </Section>
      )}
      {bg ? (
        <Section
          anchor="bonus"
          title={t('ui.creator.bonuses')}
          aside={
            <fieldset className="cc-seg" aria-label={t('ui.creator.bonuses')}>
              {(['2-1', '1-1-1'] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => update((d) => setBonusMode(content, d, m))}
                  data-creator-bonus-mode={m}
                >
                  {m === '2-1' ? '+2 / +1' : '+1 / +1 / +1'}
                </button>
              ))}
            </fieldset>
          }
        >
          <div className="cc-bonus">
            {bg.abilities.map((a) => {
              const v = draft.backgroundBonuses[a] ?? 0;
              return (
                <div className="cc-bonus__row" key={a}>
                  <span className="cc-bonus__ab">
                    <b>{abbr(t, a)}</b> {t(`rules.ability.${a}`)}
                  </span>
                  {mode === '2-1' ? (
                    <span className="cc-bonus__picks">
                      {([2, 1] as const).map((n) => (
                        <button
                          type="button"
                          key={n}
                          className="cc-chip"
                          aria-pressed={v === n}
                          onClick={() => update((d) => setBonus(d, a, n, content))}
                          data-creator-bonus={`${a}:${n}`}
                        >
                          +{n}
                        </button>
                      ))}
                    </span>
                  ) : (
                    <span className="cc-chip cc-chip--active">+1</span>
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      ) : null}
    </>
  );
}

function ClassTab({ t, draft, update, keepPortrait }: TabProps & { keepPortrait?: boolean }) {
  const content = appContent();
  const cat = catalogOf(content);
  const cls = content.classes[draft.classId];
  const subs = cat.subclassesByClass[draft.classId] ?? [];
  const opts = levelOptions(content, draft);
  return (
    <>
      <SectionLinks
        t={t}
        links={[
          'class',
          'level',
          'subclass',
          !!opts?.masteryLimit && 'field.weaponMasteries',
          !!(opts?.maneuverLimit || opts?.metamagicLimit || opts?.invocationLimit) && 'training',
          draft.level >= 4 && 'field.featId',
        ]}
      />
      <Section anchor="class" title={t('ui.creator.class')}>
        <div className="cc-grid cc-grid--2">
          {cat.classes.map((c) => (
            <Card
              key={c.id}
              selected={draft.classId === c.id}
              onClick={() => update((d) => setClass(content, d, c.id, { keepPortrait }))}
              title={t(c.name)}
              emblem={<img className="cc-class-art" src={portraitUrl(suggestedPortrait(c.id))} alt="" />}
              meta={
                <>
                  <span className="cc-tag cc-tag--gold">d{c.hitDie}</span>
                  <span className="cc-tag">{c.primary.map((a) => abbr(t, a)).join('/')}</span>
                  {c.spellcasting ? <span className="cc-tag cc-tag--sky">{t('ui.creator.caster')}</span> : null}
                </>
              }
              data={{ 'data-creator-class': c.id }}
            >
              {t.has(`ui.creator.role.${c.id}`) ? t(`ui.creator.role.${c.id}`) : t(c.description)}
            </Card>
          ))}
        </div>
      </Section>
      <Section anchor="level" title={t('ui.creator.level')}>
        <div className="cc-level">
          <button
            type="button"
            className="cc-step"
            disabled={draft.level <= 1}
            onClick={() => update((d) => setLevel(content, d, d.level - 1))}
            aria-label={t('ui.creator.levelDown')}
            data-creator-level-down
          >
            −
          </button>
          <output className="cc-level__value" data-creator-level>
            {draft.level}
          </output>
          <button
            type="button"
            className="cc-step"
            disabled={draft.level >= MAX_LEVEL}
            onClick={() => update((d) => setLevel(content, d, d.level + 1))}
            aria-label={t('ui.creator.levelUp')}
            data-creator-level-up
          >
            +
          </button>
          <fieldset className="cc-level__dots" aria-label={t('ui.creator.level')}>
            {LEVEL_DOTS.map((lv) => (
              <button
                type="button"
                key={lv}
                className="cc-level__dot"
                data-on={lv <= draft.level ? '1' : '0'}
                aria-pressed={lv === draft.level}
                aria-label={t('ui.creator.levelShort', { level: lv })}
                data-creator-level-pick={lv}
                onClick={() => update((d) => setLevel(content, d, lv))}
              >
                {lv}
              </button>
            ))}
          </fieldset>
        </div>
      </Section>
      {opts &&
        (
          [
            ['fighting-style', 'fightingStyle', opts.fightingStyles, opts.fightingStyleId, setFightingStyle],
            [
              'second-fighting-style',
              'field.secondFightingStyleId',
              opts.secondFightingStyles,
              opts.secondFightingStyleId,
              setSecondFightingStyle,
            ],
            ['divine-order', 'divineOrder', opts.divineOrders, opts.divineOrderId, setDivineOrder],
            ['primal-order', 'field.primalOrderId', opts.primalOrders, opts.primalOrderId, setPrimalOrder],
            [
              'blessed-strikes',
              'field.blessedStrikesId',
              opts.blessedStrikesOptions,
              opts.blessedStrikesId,
              setBlessedStrikes,
            ],
            [
              'elemental-fury',
              'field.elementalFuryId',
              opts.elementalFuryOptions,
              opts.elementalFuryId,
              setElementalFury,
            ],
            [
              'elemental-affinity',
              'field.elementalAffinityId',
              opts.elementalAffinityOptions,
              opts.elementalAffinityId,
              setElementalAffinity,
            ],
          ] as const
        ).map(
          ([kind, label, options, selected, choose]) =>
            options.length > 0 && (
              <Section
                key={kind}
                anchor={label.startsWith('field.') ? label : `field.${label}Id`}
                title={t(`ui.creator.${label}`)}
              >
                <FeatureGrid
                  t={t}
                  kind={kind}
                  options={options}
                  selected={[selected]}
                  choose={(id) => update((d) => choose(content, d, id))}
                />
              </Section>
            ),
        )}
      {cls ? (
        <Section anchor="subclass" title={t('ui.creator.subclass')}>
          {draft.level >= cls.subclassLevel ? (
            <div className="cc-grid cc-grid--2 cc-paths">
              {subs.map((s) => (
                <Card
                  key={s.id}
                  selected={draft.subclassId === s.id}
                  onClick={() => update((d) => setSubclass(content, d, s.id))}
                  title={t(s.name)}
                  data={{ 'data-creator-subclass': s.id }}
                  meta={
                    s.spellcasting && (
                      <span className="cc-tag cc-tag--sky">
                        {t('ui.creator.magic')} · {abbr(t, s.spellcasting.ability)}
                      </span>
                    )
                  }
                >
                  {plainRich(t, s.description)}
                  {s.levels
                    .filter((l) => l.level <= MAX_LEVEL)
                    .map((l) => {
                      const grants = (l.grants ?? []).flatMap((g) =>
                        'feature' in g ? [featureName(t, g.feature)] : 'action' in g ? [spellName(t, g.action)] : [],
                      );
                      return (
                        grants.length > 0 && (
                          <span className="cc-grants" key={l.level}>
                            <b>{t('ui.creator.levelShort', { level: l.level })}</b> {grants.join(' · ')}
                          </span>
                        )
                      );
                    })}
                </Card>
              ))}
            </div>
          ) : (
            <p className="cc-note">
              <Glyph name="lock" /> {t('ui.creator.subclassLocked', { level: cls.subclassLevel })}
            </p>
          )}
        </Section>
      ) : null}
      {opts &&
        (
          [
            ['maneuver', 'maneuverIds', opts.maneuverLimit, opts.maneuvers, toggleManeuver],
            ['invocation', 'invocationIds', opts.invocationLimit, opts.invocations, toggleInvocation],
            ['metamagic', 'metamagicIds', opts.metamagicLimit, opts.metamagic, toggleMetamagic],
          ] as const
        ).map(
          ([kind, field, limit, options, choose]) =>
            limit > 0 && (
              <MultiTraining
                key={kind}
                t={t}
                title={t(`ui.creator.field.${field}`)}
                kind={kind}
                limit={limit}
                options={options}
                selected={opts[field]}
                choose={(id, replace) => update((d) => choose(content, d, id, replace))}
              />
            ),
        )}
      {opts && <Masteries t={t} draft={draft} update={update} opts={opts} />}
      {opts && opts.featLevels.length > 0 && opts.feats.length > 0 ? (
        <FeatChoices t={t} draft={draft} update={update} opts={opts} />
      ) : null}
    </>
  );
}

const TRAINING_GLYPHS: Record<string, GlyphName> = {
  defense: 'shield',
  archery: 'bow',
  twoWeaponFighting: 'daggers',
  divineOrderProtector: 'shield',
  divineOrderThaumaturge: 'sparkles',
  divineStrike: 'sun',
  potentSpellcastingCleric: 'sparkles',
  primalStrike: 'flame',
  potentSpellcastingDruid: 'sparkles',
  asi: 'd20',
  tough: 'heartPlus',
  alert: 'eye',
  warCaster: 'concentration',
  greatWeaponMaster: 'sword',
  sharpshooter: 'crosshair',
};

function featureDescription(t: Translate, id: string) {
  if (id === 'resilient' || id === 'skilled') return t(`ui.creator.${id}`);
  const content = appContent();
  const feature = content.features[featKey(id) ?? id];
  // The original maneuvers only link to their action/reaction in the feature text.
  if (id.startsWith('maneuver')) {
    const action = feature?.grants?.actions?.[0];
    const reaction = feature?.grants?.reactions?.[0];
    const effect = action ? content.actions[action] : reaction ? content.reactions[reaction] : undefined;
    if (effect?.description) return plainRich(t, effect.description);
  }
  return plainRich(t, feature?.description);
}

type TrainingKind = 'maneuver' | 'invocation' | 'metamagic';
function FeatureGrid({
  t,
  kind,
  options,
  selected,
  choose,
  locked,
  controls,
  replace,
}: {
  t: Translate;
  kind:
    | TrainingKind
    | 'feat'
    | 'origin-feat'
    | 'lineage'
    | 'divine-order'
    | 'primal-order'
    | 'fighting-style'
    | 'second-fighting-style'
    | 'blessed-strikes'
    | 'elemental-fury'
    | 'elemental-affinity';
  options: string[];
  selected: (string | undefined)[];
  choose(id: string): void;
  locked?(id: string): string | undefined;
  controls?: ReactNode;
  replace?: string;
}) {
  const cat = catalogOf(appContent());
  return (
    <div className="cc-grid cc-grid--2 cc-training">
      {options.map((id) => {
        const description = featureDescription(t, id);
        const note = locked?.(id);
        const on = selected.includes(id);
        const abilities = cat.featAbilityOptions[id];
        const icon = TRAINING_GLYPHS[id];
        return (
          <div key={id} className="cc-choice" data-replace={replace === id || undefined}>
            <button
              type="button"
              className="cc-card"
              title={note ?? description}
              data-creator-lineage={kind === 'lineage' ? id : undefined}
              data-creator-origin-feat={kind === 'origin-feat' ? id : undefined}
              data-creator-fighting-style={kind === 'fighting-style' ? id : undefined}
              data-creator-second-fighting-style={kind === 'second-fighting-style' ? id : undefined}
              data-creator-divine-order={kind === 'divine-order' ? id : undefined}
              data-creator-primal-order={kind === 'primal-order' ? id : undefined}
              data-creator-blessed-strikes={kind === 'blessed-strikes' ? id : undefined}
              data-creator-elemental-fury={kind === 'elemental-fury' ? id : undefined}
              data-creator-elemental-affinity={kind === 'elemental-affinity' ? id : undefined}
              data-creator-maneuver={kind === 'maneuver' ? id : undefined}
              data-creator-invocation={kind === 'invocation' ? id : undefined}
              data-creator-metamagic={kind === 'metamagic' ? id : undefined}
              data-creator-feat={kind === 'feat' ? id : undefined}
              aria-pressed={on}
              disabled={!!note}
              onClick={() => choose(id)}
            >
              <span className="cc-card__title">
                {(icon || on) && <Glyph name={icon ?? 'star'} />}
                {featureName(t, id)}
              </span>
              {abilities && <span className="cc-card__meta">+1 {abilities.map((a) => abbr(t, a)).join(' / ')}</span>}
              <span className="cc-card__body">{description}</span>
              {note && (
                <span className="cc-card__meta">
                  <Glyph name="lock" />
                  {note}
                </span>
              )}
            </button>
            {on && controls}
          </div>
        );
      })}
    </div>
  );
}

function PickCount({ selected, limit }: { selected: number; limit: number }) {
  return (
    <span className={`cc-pill-stat ${selected === limit ? 'is-ok' : ''}`} data-creator-count>
      {selected} / {limit}
    </span>
  );
}

function MultiTraining({
  t,
  title,
  kind,
  limit,
  options,
  selected,
  choose,
}: {
  t: Translate;
  title: string;
  kind: TrainingKind;
  limit: number;
  options: string[];
  selected: string[];
  choose(id: string, replace?: string): void;
}) {
  const [target, setTarget] = useState<string>();
  const missingPrereq = (id: string): string | undefined => {
    const seen = new Set<string>();
    let req = kind === 'invocation' ? INVOCATION_PREREQUISITE[id] : undefined;
    while (req && !seen.has(req)) {
      seen.add(req);
      if (!selected.includes(req)) return req;
      req = INVOCATION_PREREQUISITE[req];
    }
    return undefined;
  };
  const requiredByOther = (id: string): string | undefined => {
    if (kind !== 'invocation') return undefined;
    return selected.find((other) => {
      if (other === id) return false;
      const seen = new Set<string>();
      let req = INVOCATION_PREREQUISITE[other];
      while (req && !seen.has(req)) {
        seen.add(req);
        if (req === id) return true;
        req = INVOCATION_PREREQUISITE[req];
      }
      return false;
    });
  };
  const isPrereqOf = (candidate: string, incoming: string): boolean => {
    const seen = new Set<string>();
    let req = kind === 'invocation' ? INVOCATION_PREREQUISITE[incoming] : undefined;
    while (req && !seen.has(req)) {
      seen.add(req);
      if (req === candidate) return true;
      req = INVOCATION_PREREQUISITE[req];
    }
    return false;
  };
  const replaceable = selected.filter((id) => !requiredByOther(id));
  const replace = target && replaceable.includes(target) ? target : replaceable[0];
  const locked = (id: string) => {
    if (kind !== 'invocation') return undefined;
    if (selected.includes(id) && requiredByOther(id)) {
      if (id === 'pactOfTheBlade') return t('ui.creator.keepPact');
      if (id === 'pactOfTheChain') return t('ui.creator.keepChain');
      if (id === 'thirstingBlade') return t('ui.creator.keepThirsting');
    }
    const missing = missingPrereq(id);
    if (missing === 'pactOfTheBlade') return t('ui.creator.err.blade');
    if (missing === 'pactOfTheChain') return t('ui.creator.err.chain');
    if (missing === 'thirstingBlade') return t('ui.creator.err.thirstingBlade');
    return undefined;
  };
  return (
    <Section anchor="training" title={title} aside={<PickCount selected={selected.length} limit={limit} />}>
      <p className="cc-note">
        <Glyph name="star" />
        {t(selected.length < limit ? 'ui.level.fill' : 'ui.creator.swapHint')}
      </p>
      <FeatureGrid
        t={t}
        kind={kind}
        selected={selected}
        options={options}
        locked={locked}
        replace={replace}
        choose={(id) => {
          if (selected.length < limit) return choose(id);
          if (selected.includes(id)) return setTarget(id);
          if (!replace) return;
          const avoidPact = isPrereqOf(replace, id);
          const slot = avoidPact ? replaceable.find((x) => x !== replace && !isPrereqOf(x, id)) : replace;
          if (!slot) return;
          choose(id, slot);
          const next = replaceable[(replaceable.indexOf(slot) + 1) % replaceable.length];
          setTarget(next);
        }}
      />
    </Section>
  );
}

function FeatChoices({
  t,
  draft,
  update,
  opts,
  matches = () => true,
}: TabProps & { opts: LevelOptions; matches?(id: string): boolean }) {
  const [filter, setFilter] = useState<'all' | 'general' | 'origin'>('all');
  const [pickedLevel, setPickedLevel] = useState<number>(4);
  const content = appContent();
  const cat = catalogOf(content);
  const slotLevel = opts.featLevels.includes(pickedLevel) ? pickedLevel : (opts.featLevels[0] ?? 4);
  const slot = getFeatSlot(draft, slotLevel);
  const resolvedSlot = opts.featSlots.find((s) => s.level === slotLevel);
  const granted = content.backgrounds[draft.backgroundId]?.originFeat;
  const options = opts.feats.filter(
    (id) =>
      id !== 'asi' &&
      !opts.epicBoons.includes(id) &&
      matches(id) &&
      (filter === 'all' || (filter === 'general') === !!cat.featAbilityOptions[id]),
  );
  const choose = (id: string) => update((d) => setFeatAt(content, d, slotLevel, id));
  const abilities = resolvedSlot?.featAbilities ?? [];
  const otherSlotHolding = (id: string) =>
    opts.featLevels.find((lvl) => lvl !== slotLevel && featKey(getFeatSlot(draft, lvl).featId) === featKey(id));
  const sectionTitle =
    opts.featLevels.length > 1
      ? t('ui.creator.featAtLevel', { level: slotLevel })
      : slotLevel === 4
        ? t('ui.creator.feat')
        : t('ui.creator.featAtLevel', { level: slotLevel });
  return (
    <Section
      anchor="field.featId"
      title={sectionTitle}
      aside={slot.featId && <span className="cc-tag cc-tag--gold">{featureName(t, slot.featId)}</span>}
    >
      {opts.featLevels.length > 1 && (
        <fieldset className="cc-seg cc-filter cc-feat-slots" aria-label={t('ui.creator.field.extraFeats')}>
          {opts.featLevels.map((lvl) => {
            const s = getFeatSlot(draft, lvl);
            return (
              <button
                type="button"
                key={lvl}
                data-creator-feat-slot={lvl}
                aria-pressed={slotLevel === lvl}
                onClick={() => setPickedLevel(lvl)}
              >
                {t('ui.creator.levelShort', { level: lvl })}
                {s.featId ? ` · ${featureName(t, s.featId)}` : ''}
              </button>
            );
          })}
        </fieldset>
      )}
      {opts.feats.includes('asi') && matches('asi') && (
        <FeatureGrid
          t={t}
          kind="feat"
          options={['asi']}
          selected={[slot.featId]}
          choose={choose}
          controls={<AsiControls t={t} draft={draft} update={update} slotLevel={slotLevel} />}
        />
      )}
      <fieldset className="cc-seg cc-filter" aria-label={sectionTitle}>
        {(['all', 'general', 'origin'] as const).map((f) => (
          <button
            type="button"
            key={f}
            data-creator-feat-filter={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {t(`ui.creator.${f}`)}
          </button>
        ))}
      </fieldset>
      <FeatureGrid
        t={t}
        kind="feat"
        options={options}
        selected={[slot.featId]}
        choose={choose}
        locked={(id) => {
          if (featKey(granted) === featKey(id)) return t('ui.creator.alreadyGranted');
          if (featKey(opts.originFeatId) === featKey(id)) return t('ui.creator.fromVersatile');
          const otherLvl = otherSlotHolding(id);
          if (otherLvl !== undefined) return t('ui.creator.fromOtherSlot', { level: otherLvl });
          if (!featAllowed(content, draft, opts, slotLevel, id)) return t('ui.creator.prerequisite');
          return undefined;
        }}
        controls={
          abilities.length > 0 && (
            <div className="cc-half">
              <strong>
                {t(slot.featId === 'resilient' ? 'ui.creator.resilient' : 'ui.creator.field.featAbility')}
              </strong>
              <div className="cc-pills">
                {abilities.map((a) => (
                  <button
                    className="cc-chip"
                    type="button"
                    key={a}
                    title={t(`rules.ability.${a}`)}
                    data-creator-feat-ability={a}
                    aria-pressed={resolvedSlot?.featAbility === a}
                    disabled={!canBoostAt(content, draft, slotLevel, a, 1)}
                    onClick={() => update((d) => setFeatAbilityAt(content, d, slotLevel, a))}
                  >
                    {abbr(t, a)} +1
                  </button>
                ))}
              </div>
            </div>
          )
        }
      />
    </Section>
  );
}

function AsiControls({ t, draft, update, slotLevel }: TabProps & { slotLevel: number }) {
  const content = appContent();
  const targets = asiTargetsAt(content, draft, slotLevel);
  const [first, second] = targets;
  if (!first) return null;
  const extra =
    second ??
    [...(content.classes[draft.classId]?.primary ?? []), 'con' as const, ...ABILITY_KEYS].find(
      (a) => a !== first && canBoostAt(content, draft, slotLevel, a, 1),
    );
  const amount = second ? 1 : 2;
  const singleTarget = canBoostAt(content, draft, slotLevel, first, 2)
    ? first
    : second && canBoostAt(content, draft, slotLevel, second, 2)
      ? second
      : [...(content.classes[draft.classId]?.primary ?? []), ...ABILITY_KEYS].find((a) =>
          canBoostAt(content, draft, slotLevel, a, 2),
        );
  return (
    <div className="cc-asi">
      <div className="cc-sec__head">
        <strong>{t('ui.creator.field.asiBonuses')}</strong>
        <fieldset className="cc-seg" aria-label={t('ui.creator.field.asiBonuses')}>
          <button
            type="button"
            aria-pressed={!second}
            disabled={!singleTarget}
            data-creator-asi-mode="2"
            onClick={() => singleTarget && update((d) => setAsiAt(content, d, slotLevel, singleTarget))}
          >
            +2
          </button>
          <button
            type="button"
            aria-pressed={!!second}
            disabled={!extra}
            data-creator-asi-mode="1-1"
            onClick={() => update((d) => setAsiAt(content, d, slotLevel, first, extra))}
          >
            +1 / +1
          </button>
        </fieldset>
      </div>
      {targets.map((target, i) => {
        const before = abilityScoreExcludingSlot(content, draft, target, slotLevel);
        return (
          <label key={i === 0 ? 'primary' : 'secondary'} className="cc-asi__row">
            +{amount}
            <select
              data-creator-asi={i}
              value={target}
              aria-label={t('ui.creator.asiTarget', { n: i + 1 })}
              onChange={(e) => {
                const ability = e.target.value as Ability;
                update((d) =>
                  i === 0
                    ? setAsiAt(content, d, slotLevel, ability, second)
                    : setAsiAt(content, d, slotLevel, first, ability),
                );
              }}
            >
              {ABILITY_KEYS.map((a) => (
                <option
                  key={a}
                  value={a}
                  disabled={a === targets[1 - i] || !canBoostAt(content, draft, slotLevel, a, amount)}
                >
                  {t(`rules.ability.${a}`)}
                </option>
              ))}
            </select>
            <span>
              {before} → <b>{before + amount}</b>
            </span>
          </label>
        );
      })}
    </div>
  );
}

function AbilitiesTab({ t, draft, update, preview }: TabProps & { preview: Preview }) {
  const content = appContent();
  const asi = asiTargets(content, draft);
  const pb = pointBuySpent(draft.baseAbilities);
  const pointBuy = draft.abilityMethod === 'pointBuy';
  return (
    <Section
      anchor="abilities"
      title={t('ui.creator.abilities')}
      aside={
        <fieldset className="cc-seg" aria-label={t('ui.creator.method')}>
          {(['pointBuy', 'standardArray'] as const).map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={draft.abilityMethod === m}
              onClick={() => update((d) => setAbilityMethod(d, m, content))}
              data-creator-method={m}
            >
              {t(`ui.creator.method.${m}`, { budget: POINT_BUY_BUDGET })}
            </button>
          ))}
        </fieldset>
      }
    >
      <div className="cc-budget" data-creator-budget>
        {pointBuy ? (
          <>
            <span className={`cc-pill-stat ${pb.remaining < 0 ? 'is-bad' : pb.remaining === 0 ? 'is-ok' : ''}`}>
              {t('ui.creator.pointsLeft', { n: pb.remaining, budget: POINT_BUY_BUDGET })}
            </span>
            <small>{t('ui.creator.pointBuyHint')}</small>
          </>
        ) : (
          <>
            <span className="cc-pill-stat is-ok">{STANDARD_ARRAY.join(' · ')}</span>
            <small>{t('ui.creator.arrayHint')}</small>
          </>
        )}
      </div>
      <div className="cc-abilities">
        <div className="cc-abilities__head" aria-hidden>
          <span />
          <span>{t('ui.creator.base')}</span>
          <span>{t('ui.creator.bonus')}</span>
          <span>{t('ui.creator.final')}</span>
          <span>{t('ui.creator.mod')}</span>
        </div>
        {ABILITY_KEYS.map((a) => {
          const base = draft.baseAbilities[a];
          const bonus = preview
            ? preview.abilities[a] - base
            : (draft.backgroundBonuses[a] ?? 0) + (asi.includes(a) ? 2 / asi.length : Number(draft.featAbility === a));
          const final = preview?.abilities[a] ?? base + bonus;
          const mod = preview?.mods[a] ?? Math.floor((final - 10) / 2);
          return (
            <div className="cc-ab" key={a} data-creator-ability={a}>
              <span className="cc-ab__name">
                <b>{abbr(t, a)}</b>
                <small>{t(`rules.ability.${a}`)}</small>
              </span>
              <span className="cc-ab__stepper">
                <button
                  type="button"
                  className="cc-step"
                  disabled={!canStepAbility(draft, a, -1)}
                  onClick={() => update((d) => stepAbility(d, a, -1, content))}
                  aria-label={t('ui.creator.decrease', { ab: t(`rules.ability.${a}`) })}
                >
                  −
                </button>
                <output>{base}</output>
                <button
                  type="button"
                  className="cc-step"
                  disabled={!canStepAbility(draft, a, 1)}
                  onClick={() => update((d) => stepAbility(d, a, 1, content))}
                  aria-label={t('ui.creator.increase', { ab: t(`rules.ability.${a}`) })}
                >
                  +
                </button>
              </span>
              <span className={`cc-ab__bonus ${bonus ? 'is-on' : ''}`}>{bonus ? `+${bonus}` : '—'}</span>
              <span className="cc-ab__final">{final}</span>
              <span className="cc-ab__mod">{signed(mod)}</span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function spellCircle(id: string): number {
  const content = appContent();
  const lvl = content.actions[id]?.spell?.level;
  if (lvl !== undefined) return lvl;
  const rx = content.reactions[id];
  if (rx?.minSlotLevel !== undefined) return rx.minSlotLevel;
  const slot = rx?.cost.find((r) => r.res === 'spellSlot');
  return slot ? (typeof slot.level === 'number' ? slot.level : 1) : 0;
}

function Counter({ left, total, label }: { left: number; total: number; label: string }) {
  return (
    <span className={`cc-pill-stat ${left === 0 ? 'is-ok' : left < 0 ? 'is-bad' : ''}`} data-creator-remaining>
      {label}: {left} / {total}
    </span>
  );
}

function arcanumSummary(t: Translate, id: string) {
  const def = appContent().actions[id];
  if (!def) return '';
  const target = def.targeting;
  const range = 'range' in target ? target.range : undefined;
  const parts = [
    typeof range === 'object'
      ? t('ui.common.meters', { m: speedM(range) })
      : t(range ? 'ui.creator.touch' : 'ui.creator.self'),
  ];
  if (def.resolution.kind === 'save') parts.push(`${t('ui.roll.title.save')} ${abbr(t, def.resolution.ability)}`);
  if (def.resolution.kind === 'attack') parts.push(t('ui.roll.title.attack'));
  const damage = [def.outcomes.onHit, def.outcomes.onSaveFail, def.outcomes.always]
    .flat()
    .find((e) => e?.e === 'damage');
  if (damage?.e === 'damage' && damage.type !== 'weapon') {
    const dice = typeof damage.amount === 'object' && 'dice' in damage.amount ? damage.amount.dice : '';
    parts.push(`${dice} ${t(`rules.glossary.damage.${damage.type}.name`)}`.trim());
  }
  if (def.spell?.concentration) parts.push(t('ui.roll.title.concentration'));
  return parts.join(' · ');
}

function SkillChoices({ t, draft, update, preview }: TabProps & { preview: Preview }) {
  const content = appContent();
  const cat = catalogOf(content);
  const opts = levelOptions(content, draft);
  const [skillTarget, setSkillTarget] = useState<Skill>();
  const [expertTarget, setExpertTarget] = useState<Skill>();
  if (!opts) return null;
  const { required, picks, bonus } = skillSlots(content, draft, opts);
  const replace = skillTarget && picks.includes(skillTarget) ? skillTarget : picks[0];
  const expert = expertTarget && opts.expertiseSkills.includes(expertTarget) ? expertTarget : opts.expertiseSkills[0];
  const left = skillsRemaining(content, draft, opts);
  const skillName = (s: Skill) => t(`rules.glossary.skill.${s}.name`);
  const skillPill = (s: Skill) => {
    const locked = required.includes(s) || (!picks.includes(s) && opts.proficientSkills.includes(s));
    const on = locked || picks.includes(s);
    return (
      <button
        type="button"
        key={s}
        className={`cc-pill ${locked ? 'cc-pill--locked' : ''}`}
        aria-pressed={on}
        disabled={locked}
        data-creator-skill={s}
        data-replace={replace === s || undefined}
        data-bonus={bonus === s || undefined}
        onClick={() => {
          if (on) return setSkillTarget(s);
          update((d) => toggleSkill(content, d, s, replace));
          if (replace && replace !== bonus && opts.skills.includes(s)) {
            setSkillTarget(picks[(picks.indexOf(replace) + 1) % opts.skillCount]);
          } else setSkillTarget(s);
        }}
      >
        {locked && <Glyph name="lock" />}
        {bonus === s && <Glyph name="star" />}
        {skillName(s)}
        <small>{preview ? signed(preview.skills[s]) : ''}</small>
      </button>
    );
  };
  return (
    <>
      <Section
        anchor="skills"
        title={t('ui.creator.skills')}
        aside={<Counter left={left} total={opts.skillCount + opts.extraSkillCount} label={t('ui.creator.left')} />}
      >
        <h3 className="cc-divider">{t('ui.creator.fromBackground')}</h3>
        <div className="cc-pills">{required.map(skillPill)}</div>
        {opts.proficientSkills.some((s) => !draft.skills.includes(s)) && (
          <>
            <h3 className="cc-divider">{t('ui.creator.grantedSkills')}</h3>
            <div className="cc-pills">
              {opts.proficientSkills.filter((s) => !draft.skills.includes(s)).map(skillPill)}
            </div>
          </>
        )}
        <p className="cc-note">
          <Glyph name="star" />
          {t('ui.creator.swapHint')}
        </p>
        <h3 className="cc-divider">{t('ui.creator.classSkills', { n: opts.skillCount })}</h3>
        <div className="cc-pills">
          {opts.skills
            .filter(
              (s) => s !== bonus && !required.includes(s) && (!opts.proficientSkills.includes(s) || picks.includes(s)),
            )
            .map(skillPill)}
        </div>
        {opts.studentSkill && (
          <>
            <h3 className="cc-divider">{t('content.extended-2024.feature.studentOfWar.name')}</h3>
            <div className="cc-pills">
              {opts.studentOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="cc-pill"
                  aria-pressed={s === opts.studentSkill}
                  data-creator-student={s}
                  onClick={() => update((d) => reconcileTraining(content, { ...d, studentSkill: s }))}
                >
                  {skillName(s)}
                </button>
              ))}
            </div>
          </>
        )}
        {bonus && (
          <>
            <h3 className="cc-divider">{t('ui.creator.skillful')}</h3>
            <div className="cc-pills">
              {skillPill(bonus)}
              {cat.skills.filter((s) => !opts.skills.includes(s) && !opts.proficientSkills.includes(s)).map(skillPill)}
            </div>
          </>
        )}
      </Section>
      {opts.expertiseLimit > 0 && (
        <Section
          anchor="field.expertiseSkills"
          title={t('ui.creator.field.expertiseSkills')}
          aside={<PickCount selected={opts.expertiseSkills.length} limit={opts.expertiseLimit} />}
        >
          <p className="cc-note">{t('ui.creator.expertiseHint')}</p>
          <div className="cc-pills">
            {opts.expertiseOptions.map((s) => {
              const on = opts.expertiseSkills.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  className="cc-pill"
                  aria-pressed={on}
                  data-replace={expert === s || undefined}
                  data-creator-expertise={s}
                  onClick={() => {
                    if (on) return setExpertTarget(s);
                    update((d) => toggleExpertise(content, d, s, expert));
                    setExpertTarget(opts.expertiseSkills.find((x) => x !== expert));
                  }}
                >
                  {skillName(s)}
                  <small>{preview && signed(preview.skills[s])}</small>
                </button>
              );
            })}
          </div>
        </Section>
      )}
    </>
  );
}
function Masteries({ t, draft, update, opts }: TabProps & { opts: LevelOptions }) {
  const masteryCap = Math.min(opts.masteryLimit, opts.masteries.length);
  return opts.masteryLimit > 0 ? (
    <Section
      anchor="field.weaponMasteries"
      title={t('ui.creator.masteries')}
      aside={
        <Counter left={masteryCap - draft.weaponMasteries.length} total={masteryCap} label={t('ui.creator.left')} />
      }
    >
      <div className="cc-pills">
        {opts.masteries.map((m) => {
          const on = draft.weaponMasteries.includes(m);
          return (
            <button
              type="button"
              key={m}
              className="cc-pill"
              aria-pressed={on}
              disabled={!on && draft.weaponMasteries.length >= opts.masteryLimit}
              onClick={() =>
                update((d) => ({
                  ...d,
                  weaponMasteries: toggleLimited(d.weaponMasteries, m, opts.masteryLimit),
                }))
              }
              data-creator-mastery={m}
            >
              {itemName(t, m)}
            </button>
          );
        })}
      </div>
    </Section>
  ) : null;
}

function SkillsTab({ t, draft, preview, update, errors }: TabProps & { preview: Preview; errors: ValidationError[] }) {
  const content = appContent();
  const [circleFilter, setCircleFilter] = useState(0);
  const [discoveryCircleFilter, setDiscoveryCircleFilter] = useState(0);
  const [search, setSearch] = useState('');
  const [focus, setFocus] = useState(false);
  const [school, setSchool] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = !!query || focus || !!school || circleFilter !== 0;
  const textMatches = (text: (tr: Translate) => string) =>
    !query || (['ru', 'en'] as const).some((lang) => text(appT(lang)).toLowerCase().includes(query));
  const matchesFeat = (id: string) => textMatches((tr) => `${featureName(tr, id)} ${featureDescription(tr, id)}`);
  const matches = (id: string) => {
    const def = content.actions[id];
    if (school && def?.spell?.school !== school) return false;
    if (focus && !def?.spell?.concentration) return false;
    if (circleFilter && spellCircle(id) !== Math.max(0, circleFilter)) return false;
    return textMatches(
      (tr) => `${spellName(tr, id)} ${plainRich(tr, def?.description ?? content.reactions[id]?.description)}`,
    );
  };
  const opts = levelOptions(content, draft);
  if (!opts) return null;
  const cantrips = opts.cantrips.filter((id) => !opts.alwaysPreparedSpells.includes(id));
  const spells = opts.spells.filter((id) => !opts.alwaysPreparedSpells.includes(id) && !opts.savantSpells.includes(id));
  const circles = [...new Set(spells.map(spellCircle))].sort((a, b) => a - b);
  const visibleSpells = spells.filter(matches);
  const visibleCantrips = cantrips.filter(matches);
  const discoveries = opts.magicalDiscoveriesOptions.filter(
    (id) => !opts.alwaysPreparedSpells.includes(id) && !draft.spells.includes(id),
  );
  const discoveryCircles = [...new Set(discoveries.map(spellCircle))].sort((a, b) => a - b);
  const activeDiscoveryCircle = discoveryCircles.includes(discoveryCircleFilter) ? discoveryCircleFilter : 0;
  const discoveryPicked = draft.magicalDiscoveriesSpells ?? opts.magicalDiscoveriesSpells;
  const discoveryCap = Math.min(opts.magicalDiscoveriesLimit, discoveries.length);
  const cantripCap = Math.min(opts.cantripLimit, cantrips.length);
  const spellCap = Math.min(opts.spellLimit, spells.length);
  const spellTitle = t(opts.preparedSpellLimit ? 'ui.creator.spellbook' : 'ui.creator.spells');
  const prepared = opts.preparedSpells;
  const spellDescription = (id: string) =>
    plainRich(t, content.actions[id]?.description ?? content.reactions[id]?.description);
  const filterableSpells = [
    ...cantrips,
    ...spells,
    ...opts.arcanumChoices.flatMap((c) => c.options),
    ...discoveries,
    ...opts.preparationOptions,
  ];
  const schools = [
    ...new Set(
      filterableSpells
        .map((id) => content.actions[id]?.spell?.school)
        .filter((id): id is string => !!id && t.has(`rules.school.${id}`)),
    ),
  ].sort((a, b) => t(`rules.school.${a}`).localeCompare(t(`rules.school.${b}`), t.lang));
  const matchingFeats = !focus && !circleFilter && !school && opts.feats.some(matchesFeat);
  const boonVisible = matchingFeats && opts.epicBoons.some(matchesFeat);
  const featsVisible = matchingFeats && opts.feats.some((id) => !opts.epicBoons.includes(id) && matchesFeat(id));
  const hiddenChoice =
    filtered &&
    (opts.featSlots.some(({ level, featId }) => !featId && !(level === 19 ? boonVisible : featsVisible)) ||
      errors.some(({ field }) => {
        if (field.startsWith('extraFeats.19.') || field === 'boonExpertise' || field === 'energyResistances')
          return !boonVisible;
        if (field.startsWith('extraFeats.') || field === 'featId' || field === 'featAbility') return !featsVisible;
        if (field === 'spellMastery')
          return ([1, 2] as const).some((n) => {
            const options = opts.masteryOptions?.[n];
            return options && !options.includes(draft.spellMastery?.[n] ?? '') && !options.some(matches);
          });
        if (field === 'mysticArcanum')
          return opts.arcanumChoices.some(
            ({ circle, options }) => !options.includes(draft.mysticArcanum?.[circle] ?? '') && !options.some(matches),
          );
        return ['signatureSpells', 'savantSpells', 'skills', 'studentSkill', 'expertiseSkills'].includes(field);
      }));
  const resetFilters = () => {
    setSearch('');
    setSchool('');
    setFocus(false);
    setCircleFilter(0);
    setDiscoveryCircleFilter(0);
  };
  const noMatches =
    filtered &&
    !matchingFeats &&
    !visibleSpells.length &&
    !visibleCantrips.length &&
    !opts.arcanumChoices.some((c) => c.options.some(matches)) &&
    !discoveries.some(matches) &&
    !opts.preparationOptions.some(matches) &&
    !Object.values(opts.masteryOptions ?? {})
      .flat()
      .some(matches);
  return (
    <>
      <div className="cc-magic-tools">
        <div className="cc-line">
          <input
            type="search"
            value={search}
            data-creator-search
            aria-label={t.lang === 'ru' ? 'Поиск заклинаний и черт' : 'Search spells and feats'}
            placeholder={t.lang === 'ru' ? 'Заклинания и черты…' : 'Spells and feats…'}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          {filterableSpells.some((id) => content.actions[id]?.spell?.concentration) && (
            <button
              className="cc-chip"
              type="button"
              data-creator-concentration
              aria-pressed={focus}
              onClick={() => setFocus(!focus)}
            >
              {t('ui.roll.title.concentration')}
            </button>
          )}
          {filtered && (
            <button className="cc-chip" type="button" aria-label={t('ui.creator.all')} onClick={resetFilters}>
              ×
            </button>
          )}
        </div>
        {filterableSpells.length > 0 && (
          <fieldset className="cc-seg" aria-label={spellTitle}>
            {!!schools.length && (
              <select
                data-creator-school
                aria-label={t('ui.creator.school')}
                value={school}
                onChange={(e) => setSchool(e.currentTarget.value)}
              >
                <option value="">{t('ui.creator.school')}</option>
                {schools.map((id) => (
                  <option key={id} value={id}>
                    {t(`rules.school.${id}`)}
                  </option>
                ))}
              </select>
            )}
            {[
              0,
              ...(cantripCap ? [-1] : []),
              ...new Set([...circles, ...opts.arcanumChoices.map((c) => c.circle), ...discoveryCircles]),
            ].map((n) => (
              <button
                type="button"
                key={n}
                data-creator-circle-filter={n}
                title={n === -1 ? t('ui.creator.cantrips') : undefined}
                aria-label={n === -1 ? t('ui.creator.cantrips') : undefined}
                aria-pressed={circleFilter === n}
                onClick={() => setCircleFilter(n)}
              >
                {n === 0 ? t('ui.creator.all') : n === -1 ? '0' : roman(n)}
              </button>
            ))}
          </fieldset>
        )}
        {hiddenChoice && (
          <button type="button" className="cc-chip cc-reset-choice" data-creator-hidden-choice onClick={resetFilters}>
            {t('ui.creator.hiddenChoice')}
          </button>
        )}
      </div>
      {noMatches && (
        <p className="cc-note" role="status">
          {t('ui.creator.noMatches')}
        </p>
      )}
      {(!filtered || matchingFeats) && (
        <ApexChoices
          t={t}
          draft={draft}
          update={update}
          opts={opts}
          matches={matchesFeat}
          showCapstone={!filtered}
          description={(id) => featureDescription(t, id)}
        />
      )}
      {!filtered && (
        <SectionLinks
          t={t}
          links={[
            !!opts.spellcastingAbility && 'magic',
            cantripCap > 0 && 'cantrips',
            opts.preparedSpellLimit > 0 && 'field.preparedSpells',
            spellCap > 0 && 'field.spells',
            opts.arcanumChoices.length > 0 && 'field.mysticArcanum',
            !!opts.masteryOptions && 'field.spellMastery',
            discoveryCap > 0 && 'field.magicalDiscoveriesSpells',
            'field.featId',
            'skills',
          ]}
        />
      )}
      {!filtered && opts.spellcastingAbility && (
        <Section
          anchor="magic"
          title={t('ui.creator.magic')}
          aside={
            <span className="cc-pill-stat" data-creator-casting={opts.spellcastingAbility}>
              {t(`rules.ability.${opts.spellcastingAbility}`)} · {t('ui.creator.spellDc')} {preview?.spellDc}
            </span>
          }
        >
          {opts.alwaysPreparedSpells.length > 0 && (
            <>
              <h3 className="cc-divider">{t('ui.creator.pinned')}</h3>
              <div className="cc-tags">
                {opts.alwaysPreparedSpells.map((id) => (
                  <span
                    key={id}
                    className="cc-tag cc-tag--gold"
                    title={spellDescription(id)}
                    data-creator-prepared={id}
                  >
                    <Glyph name="lock" />
                    {spellName(t, id)}
                  </span>
                ))}
              </div>
            </>
          )}
        </Section>
      )}
      {cantripCap > 0 && visibleCantrips.length > 0 ? (
        <Section
          anchor="cantrips"
          title={t('ui.creator.cantrips')}
          aside={<Counter left={cantripCap - draft.cantrips.length} total={cantripCap} label={t('ui.creator.left')} />}
        >
          <div className="cc-grid cc-grid--2 cc-spell-grid">
            {visibleCantrips.map((id) => {
              const on = draft.cantrips.includes(id);
              return (
                <Card
                  key={id}
                  selected={on}
                  disabled={!on && draft.cantrips.length >= opts.cantripLimit}
                  onClick={() => update((d) => ({ ...d, cantrips: toggleLimited(d.cantrips, id, opts.cantripLimit) }))}
                  title={spellName(t, id)}
                  meta={
                    <>
                      <ArtIcon icon={content.actions[id]?.icon} kind={id} label={spellName(t, id)} />
                      <span className="cc-tag cc-tag--sky">{t('ui.creator.cantrip')}</span>
                    </>
                  }
                  data={{ 'data-creator-cantrip': id, title: spellDescription(id) }}
                />
              );
            })}
          </div>
        </Section>
      ) : null}
      {!filtered && opts.savantSpells.length > 0 && (
        <Section anchor="field.savantSpells" title={t('content.core-srd521.feature.evocationSavant.name')}>
          <p className="cc-note">{t('content.core-srd521.feature.evocationSavant.desc')}</p>
          <div className="cc-pills">
            {opts.savantSpells.map((current, index) => (
              <label key={current} className="cc-savant-choice">
                {index + 1}
                <select
                  value={current}
                  data-creator-savant={index}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    update((d) =>
                      reconcileTraining(content, {
                        ...d,
                        savantSpells: opts.savantSpells.map((id) => (id === current ? next : id)),
                        preparedSpells: prepared.map((id) => (id === current ? next : id)),
                      }),
                    );
                  }}
                >
                  {opts.savantPool
                    .filter((id) => id === current || !opts.savantSpells.includes(id))
                    .map((id) => (
                      <option key={id} value={id}>
                        {spellName(t, id)}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          </div>
        </Section>
      )}
      {opts.masteryOptions && (!filtered || Object.values(opts.masteryOptions).flat().some(matches)) && (
        <Section anchor="field.spellMastery" title={creatorLabel(t, 'spellMastery')}>
          <p className="cc-note">{creatorLabel(t, 'masteryHint')}</p>
          {([1, 2] as const)
            .filter((n) => opts.masteryOptions?.[n].some(matches))
            .map((circle) => (
              <div key={circle} className="cc-circle" data-creator-spell-mastery-circle={circle}>
                <h3 className="cc-divider">{t('ui.creator.circle', { n: roman(circle) })}</h3>
                <div className="cc-grid cc-grid--2 cc-spell-grid">
                  {opts.masteryOptions?.[circle].filter(matches).map((id) => (
                    <Card
                      key={id}
                      title={spellName(t, id)}
                      selected={draft.spellMastery?.[circle] === id}
                      onClick={() => update((d) => setSpellMastery(content, d, circle, id))}
                      data={{ 'data-creator-spell-mastery': id, title: spellDescription(id) }}
                    />
                  ))}
                </div>
              </div>
            ))}
        </Section>
      )}
      {opts.preparedSpellLimit > 0 && opts.preparationOptions.some(matches) && (
        <Section
          anchor="field.preparedSpells"
          title={t('ui.creator.field.preparedSpells')}
          aside={
            <Counter
              left={opts.preparedSpellLimit - prepared.length}
              total={opts.preparedSpellLimit}
              label={t('ui.creator.left')}
            />
          }
        >
          <p className="cc-note">{t('ui.creator.preparationHint')}</p>
          {[...new Set(opts.preparationOptions.filter(matches).map(spellCircle))]
            .sort((a, b) => b - a)
            .map((circle) => (
              <details
                className="cc-circle"
                key={`${circle}:${filtered}`}
                open={filtered || circle === circles.at(-1) || draft.level < 10}
                data-preparation-circle={circle}
              >
                <summary>
                  {t('ui.creator.circle', { n: roman(circle) })}{' '}
                  <b>
                    {prepared.filter((id) => spellCircle(id) === circle).length}/
                    {opts.preparationOptions.filter((id) => spellCircle(id) === circle).length}
                  </b>
                </summary>
                <div className="cc-pills">
                  {opts.preparationOptions
                    .filter((id) => spellCircle(id) === circle && matches(id))
                    .sort((a, b) => spellName(t, a).localeCompare(spellName(t, b), t.lang))
                    .map((id) => {
                      const on = prepared.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className="cc-pill"
                          title={spellDescription(id)}
                          data-creator-prepare={id}
                          aria-pressed={on}
                          disabled={!on && prepared.length >= opts.preparedSpellLimit}
                          onClick={() =>
                            update((d) => ({
                              ...d,
                              preparedSpells: toggleLimited(d.preparedSpells ?? prepared, id, opts.preparedSpellLimit),
                            }))
                          }
                        >
                          {spellName(t, id)}
                        </button>
                      );
                    })}
                </div>
              </details>
            ))}
        </Section>
      )}
      {spellCap > 0 && visibleSpells.length > 0 ? (
        <Section
          anchor="field.spells"
          title={spellTitle}
          aside={<Counter left={spellCap - draft.spells.length} total={spellCap} label={t('ui.creator.left')} />}
        >
          {!filtered && draft.spells.length > 0 && (
            <div className="cc-pills cc-learned">
              {draft.spells.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="cc-pill"
                  aria-label={t(opts.preparedSpellLimit ? 'ui.creator.removeFromBook' : 'ui.creator.unprepare', {
                    name: spellName(t, id),
                  })}
                  title={spellDescription(id)}
                  onClick={() => update((d) => reconcileTraining(content, toggleSpell(d, id, opts)))}
                >
                  {spellName(t, id)} ×
                </button>
              ))}
            </div>
          )}
          {circles
            .filter((n) => visibleSpells.some((id) => spellCircle(id) === n))
            .map((circle) => (
              <details
                key={`${circle}:${filtered}`}
                className="cc-circle"
                data-creator-circle={circle}
                open={filtered || circle === circles.at(-1) || draft.level < 10}
              >
                <summary>
                  {t('ui.creator.circle', { n: roman(circle) })}{' '}
                  <b>
                    {draft.spells.filter((id) => spellCircle(id) === circle).length}/
                    {spells.filter((id) => spellCircle(id) === circle).length}
                  </b>
                </summary>
                <div className="cc-grid cc-grid--2 cc-spell-grid">
                  {visibleSpells
                    .filter((id) => spellCircle(id) === circle)
                    .map((id) => {
                      const on = draft.spells.includes(id);
                      return (
                        <Card
                          key={id}
                          selected={on}
                          disabled={!on && draft.spells.length >= opts.spellLimit}
                          onClick={() => update((d) => reconcileTraining(content, toggleSpell(d, id, opts)))}
                          title={spellName(t, id)}
                          meta={
                            <>
                              <ArtIcon
                                icon={content.actions[id]?.icon ?? content.reactions[id]?.icon}
                                kind={id}
                                label={spellName(t, id)}
                              />
                              <small>{arcanumSummary(t, id)}</small>
                              {content.reactions[id] ? (
                                <span className="cc-tag">{t('ui.creator.reaction')}</span>
                              ) : null}
                            </>
                          }
                          data={{ 'data-creator-spell': id, title: spellDescription(id) }}
                        />
                      );
                    })}
                </div>
              </details>
            ))}
        </Section>
      ) : null}
      {opts.arcanumChoices.some((c) => c.options.some(matches)) ? (
        <Section anchor="field.mysticArcanum" title={t('ui.creator.field.mysticArcanum')}>
          <p className="cc-note">{t('ui.creator.mysticArcanumHint')}</p>
          {opts.arcanumChoices
            .filter((c) => c.options.some(matches))
            .map(({ circle, options }) => (
              <div
                key={circle}
                id={`cc-sec-arcanum${circle}`}
                tabIndex={-1}
                className="cc-circle"
                data-creator-arcanum-circle={circle}
              >
                <h3 className="cc-divider">{t('ui.creator.mysticArcanumCircle', { n: roman(circle) })}</h3>
                <div className="cc-grid cc-grid--2 cc-spell-grid">
                  {options.filter(matches).map((id) => (
                    <Card
                      key={id}
                      selected={opts.mysticArcanum[circle] === id}
                      onClick={() => update((d) => setMysticArcanum(content, d, circle, id))}
                      title={spellName(t, id)}
                      meta={
                        <>
                          <ArtIcon
                            icon={content.actions[id]?.icon ?? content.reactions[id]?.icon}
                            kind={id}
                            label={spellName(t, id)}
                          />
                          <small>{arcanumSummary(t, id)}</small>
                        </>
                      }
                      data={{ 'data-creator-arcanum': id, title: spellDescription(id) }}
                    />
                  ))}
                </div>
              </div>
            ))}
        </Section>
      ) : null}
      {discoveryCap > 0 && discoveries.some(matches) ? (
        <Section
          anchor="field.magicalDiscoveriesSpells"
          title={t('ui.creator.field.magicalDiscoveriesSpells')}
          aside={
            <Counter left={discoveryCap - discoveryPicked.length} total={discoveryCap} label={t('ui.creator.left')} />
          }
        >
          {!filtered && discoveryPicked.length > 0 && (
            <div className="cc-pills cc-learned">
              {discoveryPicked.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="cc-pill"
                  aria-label={t('ui.creator.unprepare', { name: spellName(t, id) })}
                  title={spellDescription(id)}
                  onClick={() => update((d) => toggleMagicalDiscovery(content, d, id))}
                >
                  {spellName(t, id)} ×
                </button>
              ))}
            </div>
          )}
          {!filtered && discoveryCircles.length > 1 && (
            <fieldset className="cc-seg cc-filter" aria-label={t('ui.creator.field.magicalDiscoveriesSpells')}>
              {[0, ...discoveryCircles].map((n) => (
                <button
                  key={n}
                  type="button"
                  data-creator-discovery-circle-filter={n}
                  aria-pressed={activeDiscoveryCircle === n}
                  onClick={() => setDiscoveryCircleFilter(n)}
                >
                  {n === 0 ? t('ui.creator.all') : t('ui.creator.circle', { n: roman(n) })}
                </button>
              ))}
            </fieldset>
          )}
          {discoveryCircles
            .filter(
              (n) =>
                (filtered || !activeDiscoveryCircle || n === activeDiscoveryCircle) &&
                discoveries.some((id) => spellCircle(id) === n && matches(id)),
            )
            .map((circle) => (
              <div key={circle} className="cc-circle" data-creator-discovery-circle={circle}>
                <h3 className="cc-divider">{t('ui.creator.circle', { n: roman(circle) })}</h3>
                <div className="cc-grid cc-grid--2 cc-spell-grid">
                  {discoveries
                    .filter((id) => spellCircle(id) === circle && matches(id))
                    .map((id) => {
                      const on = discoveryPicked.includes(id);
                      return (
                        <Card
                          key={id}
                          selected={on}
                          disabled={!on && discoveryPicked.length >= opts.magicalDiscoveriesLimit}
                          onClick={() => update((d) => toggleMagicalDiscovery(content, d, id))}
                          title={spellName(t, id)}
                          meta={
                            <>
                              <ArtIcon
                                icon={content.actions[id]?.icon ?? content.reactions[id]?.icon}
                                kind={id}
                                label={spellName(t, id)}
                              />
                              {content.reactions[id] ? (
                                <span className="cc-tag">{t('ui.creator.reaction')}</span>
                              ) : null}
                            </>
                          }
                          data={{ 'data-creator-discovery': id, title: spellDescription(id) }}
                        />
                      );
                    })}
                </div>
              </div>
            ))}
        </Section>
      ) : null}
      {!opts.spellcastingAbility ? <p className="cc-note">{t('ui.creator.noMagic')}</p> : null}
      {(!filtered || featsVisible) &&
        (opts.featLevels.length && opts.feats.length ? (
          <FeatChoices t={t} draft={draft} update={update} opts={opts} matches={matchesFeat} />
        ) : (
          <Section anchor="field.featId" title={t('ui.creator.field.extraFeats')}>
            <p className="cc-note">
              <Glyph name="lock" />
              {creatorLabel(t, 'lockedFeats')}
            </p>
          </Section>
        ))}
      {!filtered && <SkillChoices t={t} draft={draft} preview={preview} update={update} />}
    </>
  );
}

function EquipmentTab({ t, draft, update }: TabProps) {
  const content = appContent();
  const potions = potionCount(content, draft);
  const twoHanded = isTwoHanded(content, draft.equipment.mainHand);
  const describe = (id: string) => {
    const it = content.items[id];
    if (!it) return '';
    if (it.armor) return t('ui.creator.armorInfo', { ac: it.armor.base, cat: t(`rules.armor.${it.armor.category}`) });
    if (it.shield) return `+${it.shield.bonus} ${t('ui.creator.acShort')}`;
    if (it.weapon) return `${it.weapon.damage}${it.weapon.versatile ? ` / ${it.weapon.versatile}` : ''}`;
    return '';
  };
  return (
    <>
      <SectionLinks t={t} links={['equipment', 'forge', 'potions']} />
      <Section anchor="equipment" title={t('ui.creator.equipment')}>
        <div className="cc-equip">
          {EQUIP_SLOTS.map((slot: EquipSlot) => {
            const items = equipmentOptions(content, draft, slot);
            const value = draft.equipment[slot] ?? '';
            const disabled = slot === 'offHand' && twoHanded;
            return (
              <label className="cc-equip__row" key={slot}>
                <span className="cc-equip__slot">
                  <Glyph
                    name={slot === 'body' || slot === 'offHand' ? 'shield' : slot === 'ranged' ? 'bow' : 'sword'}
                  />
                  {t(`ui.creator.slot.${slot}`)}
                </span>
                <select
                  value={value}
                  disabled={disabled}
                  onChange={(e) => update((d) => setEquipment(content, d, slot, e.target.value || undefined))}
                  data-creator-equip={slot}
                >
                  <option value="">{disabled ? t('ui.creator.twoHanded') : t('ui.creator.none')}</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {t(it.name)} · {describe(it.id)}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      </Section>
      <Section anchor="forge" title={creatorLabel(t, 'forge')}>
        <RelicForge t={t} draft={draft} update={update} />
        <label className="cc-build-notes">
          {creatorLabel(t, 'publicNotes')}
          <textarea
            maxLength={20000}
            rows={3}
            value={draft.notes ?? ''}
            onChange={(e) => {
              const notes = e.currentTarget.value;
              update((d) => ({ ...d, notes }));
            }}
          />
        </label>
      </Section>
      <Section anchor="potions" title={t('ui.creator.potions')}>
        <div className="cc-level">
          <button
            type="button"
            className="cc-step"
            disabled={potions <= 0}
            onClick={() => update((d) => setPotions(content, d, potions - 1))}
            aria-label={t('ui.creator.potionsDown')}
          >
            −
          </button>
          <output className="cc-level__value" data-creator-potions>
            {potions}
          </output>
          <button
            type="button"
            className="cc-step"
            disabled={potions >= MAX_POTIONS}
            onClick={() => update((d) => setPotions(content, d, potions + 1))}
            aria-label={t('ui.creator.potionsUp')}
          >
            +
          </button>
          <span className="cc-note">{t('ui.creator.potionsHint')}</span>
        </div>
      </Section>
    </>
  );
}

function Swatches(props: {
  colors: readonly string[];
  value: string;
  onPick(c: string): void;
  label: string;
  data: string;
}) {
  return (
    <fieldset className="cc-swatches" aria-label={props.label}>
      {props.colors.map((c, i) => (
        <button
          type="button"
          key={c}
          aria-pressed={props.value === c}
          aria-label={`${props.label} ${i + 1} · ${c}`}
          title={`${props.label} ${i + 1} · ${c}`}
          className="cc-swatch"
          style={{ background: c }}
          onClick={() => props.onPick(c)}
          data-swatch={props.data}
        />
      ))}
    </fieldset>
  );
}

function AppearanceTab({
  t,
  a,
  set,
  onRandomize,
}: {
  t: Translate;
  a: CharacterAppearance;
  set(patch: Partial<CharacterAppearance>): void;
  onRandomize(): void;
}) {
  const colorRows = [
    ['outfitPrimary', 'primary'],
    ['outfitSecondary', 'secondary'],
    ['accentColor', 'accent'],
    ['cloakColor', 'cloak'],
  ] as const;
  const activeFacialHair = a.facialHair ?? 'none';
  const activeHeadgear = a.headgear ?? 'none';
  const activeFaceMark = a.faceMark ?? 'none';
  const activeCloak = a.cloakStyle ?? 'long';
  return (
    <>
      <div className="cc-look-toolbar">
        <span className="cc-look-toolbar__hint">{t('ui.creator.appearanceHint')}</span>
        <button
          type="button"
          className="cc-btn cc-btn--gold cc-look-randomize"
          onClick={onRandomize}
          data-creator-randomize-look
        >
          <Glyph name="dice" />
          <span>{t('ui.creator.randomizeLook')}</span>
        </button>
      </div>
      <Section title={t('ui.creator.build')}>
        <div className="cc-seg cc-seg--wide">
          {BODY_TYPES.map((b) => (
            <button
              type="button"
              key={b}
              aria-pressed={a.bodyType === b}
              onClick={() => set({ bodyType: b })}
              data-creator-body={b}
            >
              {t(`ui.creator.body.${b}`)}
            </button>
          ))}
        </div>
        <label className="cc-range">
          <span>
            {t('ui.creator.height')} <b>{Math.round(a.heightScale * 100)}%</b>
          </span>
          <input
            type="range"
            min={0.85}
            max={1.15}
            step={0.01}
            value={a.heightScale}
            onChange={(e) => set({ heightScale: Math.round(Number(e.target.value) * 100) / 100 })}
            data-creator-height
          />
        </label>
      </Section>
      <Section title={t('ui.creator.skin')}>
        <Swatches
          colors={SKIN_TONES}
          value={a.skinTone}
          onPick={(c) => set({ skinTone: c })}
          label={t('ui.creator.skin')}
          data="skin"
        />
        <div className="cc-color-row">
          <span className="cc-label">{t('ui.creator.eyes')}</span>
          <Swatches
            colors={EYE_COLORS}
            value={a.eyeColor ?? ''}
            onPick={(c) => set({ eyeColor: c })}
            label={t('ui.creator.eyes')}
            data="eye"
          />
        </div>
      </Section>
      <Section title={t('ui.creator.hair')}>
        <div className="cc-pills">
          {HAIR_STYLES.map((h) => (
            <button
              type="button"
              key={h}
              className="cc-pill"
              aria-pressed={a.hairStyle === h}
              onClick={() => set({ hairStyle: h })}
              data-creator-hair={h}
            >
              {t(`ui.creator.hairStyle.${h}`)}
            </button>
          ))}
        </div>
        <Swatches
          colors={HAIR_COLORS}
          value={a.hairColor}
          onPick={(c) => set({ hairColor: c })}
          label={t('ui.creator.hairColor')}
          data="hair"
        />
      </Section>
      <Section title={t('ui.creator.facialHair')}>
        <div className="cc-pills">
          {FACIAL_HAIR_STYLES.map((f) => (
            <button
              type="button"
              key={f}
              className="cc-pill"
              aria-pressed={a.speciesId === 'dwarf' && a.facialHair === undefined ? false : activeFacialHair === f}
              onClick={() => set({ facialHair: f })}
              data-creator-facial-hair={f}
            >
              {t(`ui.creator.facialHairStyle.${f}`)}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('ui.creator.faceMark')}>
        <div className="cc-pills">
          {FACE_MARKS.map((m) => (
            <button
              type="button"
              key={m}
              className="cc-pill"
              aria-pressed={activeFaceMark === m}
              onClick={() => set({ faceMark: m === 'none' ? undefined : m })}
              data-creator-face-mark={m}
            >
              {t(`ui.creator.faceMarkStyle.${m}`)}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('ui.creator.headgear')}>
        <div className="cc-pills">
          {HEADGEAR_STYLES.map((g) => (
            <button
              type="button"
              key={g}
              className="cc-pill"
              aria-pressed={activeHeadgear === g}
              onClick={() => set({ headgear: g === 'none' ? undefined : g })}
              data-creator-headgear={g}
            >
              {t(`ui.creator.headgearStyle.${g}`)}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('ui.creator.cloak')}>
        <div className="cc-pills">
          {CLOAK_STYLES.map((c) => (
            <button
              type="button"
              key={c}
              className="cc-pill"
              aria-pressed={activeCloak === c}
              onClick={() => set({ cloakStyle: c })}
              data-creator-cloak={c}
            >
              {t(`ui.creator.cloakStyle.${c}`)}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('ui.creator.colors')}>
        {colorRows.map(([key, label]) => (
          <div className="cc-color-row" key={key}>
            <span className="cc-label">{t(`ui.creator.color.${label}`)}</span>
            <Swatches
              colors={OUTFIT_COLORS}
              value={a[key]}
              onPick={(c) => set({ [key]: c })}
              label={t(`ui.creator.color.${label}`)}
              data={label}
            />
          </div>
        ))}
      </Section>
      <PortraitPicker t={t} a={a} set={set} />
    </>
  );
}

function PortraitPicker({
  t,
  a,
  set,
}: {
  t: Translate;
  a: CharacterAppearance;
  set(patch: Partial<CharacterAppearance>): void;
}) {
  return (
    <Section anchor="portrait" title={t('ui.creator.portrait')}>
      <fieldset className="cc-portraits" aria-label={t('ui.creator.portrait')}>
        {PORTRAIT_IDS.map((id) => (
          <button
            type="button"
            key={id}
            aria-pressed={a.portraitId === id}
            className="cc-portrait"
            onClick={() => set({ portraitId: id })}
            data-creator-portrait={id}
          >
            <img src={portraitUrl(id)} alt={t(`ui.creator.portraitName.${id}`)} loading="lazy" />
          </button>
        ))}
      </fieldset>
    </Section>
  );
}

// ——— Лист характеристик ———

function BuildAdvice({
  t,
  draft,
  preview,
  analysis,
}: {
  t: Translate;
  draft: CharacterDraft;
  preview: NonNullable<Preview>;
  analysis: ReturnType<typeof evaluateDraftBuild>;
}) {
  const content = appContent();
  const primary = analysis.primary;
  const params = {
    ability: t(`rules.ability.${primary}`),
    value: preview.abilities[primary],
    mod: signed(preview.mods[primary]),
    increase: preview.abilities[primary] % 2 ? 1 : 2,
    ac: preview.ac,
    con: preview.abilities.con,
    save: signed(preview.saves.con),
    pb: signed(preview.proficiencyBonus),
    cha: signed(preview.mods.cha),
    stealth: signed(preview.skills.stealth),
    perception: signed(preview.skills.perception),
    str: content.items[draft.equipment.body ?? '']?.armor?.strReq ?? 0,
  };
  return (
    <section className="cc-advice">
      <h3 className="cc-sheet__sub">✦ {t('ui.build.title')}</h3>
      {draft.classId === 'wizard' && draft.level >= 18 && (!draft.spellMastery?.[1] || !draft.spellMastery?.[2]) && (
        <div data-group="tasks">
          <strong>{t.lang === 'ru' ? 'Задачи' : 'Tasks'}</strong>
          <p>{creatorLabel(t, 'masteryHint')}</p>
        </div>
      )}
      {(['strengths', 'synergies', 'warnings'] as const).map((group) => {
        const hints = analysis[group].filter((h) => h.code !== 'spellMastery');
        if (!hints.length) return null;
        return (
          <div key={group} data-group={group}>
            <strong>{t(`ui.build.${group}`)}</strong>
            {hints.map(({ code }) => (
              <p key={code}>{t(`ui.build.${code}`, params)}</p>
            ))}
          </div>
        );
      })}
    </section>
  );
}

function StatSheet({ t, draft, preview }: { t: Translate; draft: CharacterDraft; preview: Preview }) {
  const content = appContent();
  const art = useArt();
  const cls = content.classes[draft.classId];
  const sub = content.subclasses[draft.subclassId ?? ''];
  const species = content.species[draft.speciesId];
  const opts = levelOptions(content, draft);
  const featAbilityById = new Map<string, Ability>(
    (opts?.featSlots ?? []).flatMap((s) => (s.featId && s.featAbility ? [[s.featId, s.featAbility] as const] : [])),
  );
  const resilientAbility = opts?.featSlots.find((s) => s.featId === 'resilient')?.featAbility;
  const nameOf = (id: string, kind: 'actions' | 'reactions') => {
    const def = content[kind][id];
    return def ? t(def.name) : id;
  };
  return (
    <aside id="cc-sheet" className="cc-panel cc-sheet" aria-label={t('ui.creator.sheet')} data-creator-sheet>
      <h2 className="cc-sheet__title">
        <img alt="" src={portraitUrl(draft.appearance.portraitId)} />
        {t('ui.creator.sheet')}
      </h2>
      {preview ? (
        <>
          <div className="cc-identity">
            <strong>
              {cls && t(cls.name)} · {t('ui.creator.levelShort', { level: draft.level })}
              {sub && ` · ${t(sub.name)}`}
            </strong>
            <span>
              {species && t(species.name)}
              {draft.speciesLineageId && ` · ${featureName(t, draft.speciesLineageId)}`}
            </span>
          </div>

          <div className="cc-strip">
            {ABILITY_KEYS.map((a) => (
              <div key={a} className="cc-strip__ab" title={t(`rules.ability.${a}`)}>
                <small>{abbr(t, a)}</small>
                <b>{preview.abilities[a]}</b>
                <span>{signed(preview.mods[a])}</span>
              </div>
            ))}
          </div>

          <h3 className="cc-sheet__sub">{t('ui.creator.saves')}</h3>
          <div className="cc-saves">
            {ABILITY_KEYS.map((a) => (
              <span key={a} className={`cc-save ${cls?.saves.includes(a) || resilientAbility === a ? 'is-prof' : ''}`}>
                {abbr(t, a)} <b>{signed(preview.saves[a])}</b>
              </span>
            ))}
          </div>
          {preview.spellcastingAbility && preview.spellDc !== undefined ? (
            <>
              <h3 className="cc-sheet__sub">
                {t('ui.creator.magic')} · {t(`rules.ability.${preview.spellcastingAbility}`)}
              </h3>
              <div className="cc-magic">
                <span className="cc-pill-stat">
                  {t('ui.creator.spellDc')} <b>{preview.spellDc}</b>
                </span>
                <span className="cc-pill-stat">
                  {t('ui.creator.spellAttack')} <b>{signed(preview.spellAttack ?? 0)}</b>
                </span>
              </div>
              <div className="cc-slots">
                {preview.spellSlots
                  .map((count, idx) => ({ circle: idx + 1, count }))
                  .filter(({ count }) => count > 0)
                  .map(({ circle, count }) => (
                    <span className="cc-slot" key={`slot-${circle}`}>
                      <small>{t('ui.creator.circle', { n: roman(circle) })}</small>
                      <span className="cc-slot__pips">
                        {PIP_IDS.slice(0, count).map((pip) => (
                          <i key={pip} />
                        ))}
                      </span>
                    </span>
                  ))}
              </div>
              {!!preview.signatureSpells?.length && (
                <div className="cc-magic" data-creator-sheet-signatures>
                  <span>
                    {t('ui.creator.field.signatureSpells')} · III · {t.lang === 'ru' ? '1/КО' : '1/SR'}
                  </span>
                  <small>{preview.signatureSpells.map((id) => spellName(t, id)).join(' · ')}</small>
                </div>
              )}
              {preview.spellMastery && (
                <div className="cc-magic" data-creator-sheet-mastery>
                  <span>{creatorLabel(t, 'spellMastery')}</span>
                  <small>
                    {Object.values(preview.spellMastery)
                      .map((id) => spellName(t, id))
                      .join(' · ')}
                  </small>
                </div>
              )}
              {preview.mysticArcanum
                ? Object.entries(preview.mysticArcanum)
                    .filter((entry): entry is [string, string] => Boolean(entry[1]))
                    .sort(([a], [b]) => Number(a) - Number(b))
                    .map(([circle, spellId]) => (
                      <div className="cc-magic" key={`arcanum-${circle}`} data-creator-sheet-arcanum={circle}>
                        <span className="cc-pill-stat">
                          <span>{t('ui.creator.field.mysticArcanum')}</span>
                          <small>{t('ui.creator.mysticArcanumCircle', { n: roman(Number(circle)) })}</small>
                          <b>{nameOf(spellId, 'actions')}</b>
                        </span>
                      </div>
                    ))
                : null}
            </>
          ) : null}
          {preview.epicBoonIds?.map((id) => (
            <span key={id} className="cc-tag cc-tag--gold" title={featureDescription(t, id)}>
              ✦ {featureName(t, id)}
            </span>
          ))}
          <details className="cc-circle" open={preview.actions.length <= 12}>
            <summary>
              {t('ui.creator.actions')} · {preview.actions.length}
            </summary>
            <div className="cc-tags">
              {preview.actions.map((id) => (
                <span className="cc-tag" key={id}>
                  {nameOf(id, 'actions')}
                </span>
              ))}
            </div>
          </details>
          <h3 className="cc-sheet__sub">{t('ui.creator.reactions')}</h3>
          <div className="cc-tags">
            {preview.reactions.map((id) => (
              <span className="cc-tag cc-tag--violet" key={id}>
                {nameOf(id, 'reactions')}
              </span>
            ))}
          </div>
          <h3 className="cc-sheet__sub">{t('ui.creator.features')}</h3>
          <div className="cc-tags">
            {preview.features
              .filter(
                (id) =>
                  id !== draft.speciesLineageId &&
                  !(id === 'fightingStyle' && draft.fightingStyleId) &&
                  !(id === 'blessedStrikes' && draft.blessedStrikesId) &&
                  !(id === 'elementalFury' && draft.elementalFuryId),
              )
              .map((id) => {
                const featAb = featAbilityById.get(id);
                const icon = art.icon(id);
                return (
                  <span className="cc-tag cc-tag--gold" key={id} title={featureDescription(t, id)}>
                    {icon && <img src={icon} width={16} height={16} alt="" />}
                    {featureName(t, id)}
                    {featAb && ` · +1 ${abbr(t, featAb)}`}
                  </span>
                );
              })}
          </div>
        </>
      ) : (
        <p className="cc-note">{t('ui.creator.noPreview')}</p>
      )}
    </aside>
  );
}

function BattleStats({ t, preview }: { t: Translate; preview: NonNullable<Preview> }) {
  return (
    <div className="cc-stats">
      <Stat label={t('ui.creator.stat.hp')} value={preview.maxHp} tone="crimson" data="hp" />
      <Stat label={t('ui.creator.stat.ac')} value={preview.ac} tone="sky" data="ac" />
      <Stat label={t('ui.creator.stat.init')} value={signed(preview.initiative)} tone="amber" data="init" />
      <Stat
        label={t('ui.creator.stat.speed')}
        value={t('ui.common.meters', { m: preview.speed })}
        tone="emerald"
        data="speed"
      />
      <Stat label={t('ui.creator.stat.pb')} value={signed(preview.proficiencyBonus)} tone="gold" data="pb" />
      <Stat label={creatorLabel(t, 'dc')} value={preview.spellDc ?? '—'} tone="gold" data="dc" />
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  data,
}: {
  label: string;
  value: string | number;
  tone: 'crimson' | 'sky' | 'amber' | 'emerald' | 'gold';
  data: string;
}) {
  return (
    <div className={`cc-stat cc-stat--${tone}`} data-creator-stat={data}>
      <b>{value}</b>
      <small>{label}</small>
    </div>
  );
}
