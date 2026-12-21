/**
 * Редактор персонажей в духе BG3: шапка (имя, ростер, сохранение, импорт/экспорт), слева — шесть разделов
 * редактора, в центре — 3D-сцена (или карточка-заглушка) и быстрые архетипы, справа — живой лист характеристик
 * (`computeCharacterPreview`) и сводка ошибок `validateCharacterDraft`. Ростер — `listCustomCharacters()` (localStorage).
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
  exportCharacterJson,
  FACE_MARKS,
  FACIAL_HAIR_STYLES,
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
import type { Ability, Skill } from '@luprodo/rules';
import { ArtIcon, Glyph, type GlyphName, type Translate } from '@luprodo/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ABILITY_KEYS, appContent, appT, portraitUrl, signed } from '../content';
import type { Lang } from '../url';
import { CharacterPreviewCanvas } from './CharacterPreviewCanvas';
import {
  archetypeDraft,
  asiTargets,
  bonusMode,
  canBoost,
  canStepAbility,
  catalogOf,
  EQUIP_SLOTS,
  type EquipSlot,
  equipmentOptions,
  isTwoHanded,
  levelOptions,
  MAX_LEVEL,
  MAX_POTIONS,
  newDraft,
  potionCount,
  previewAppearance,
  setAbilityMethod,
  setAsi,
  setBackground,
  setBonus,
  setBonusMode,
  setClass,
  setDivineOrder,
  setEquipment,
  setFeat,
  setFightingStyle,
  setLevel,
  setPotions,
  setSpecies,
  setSubclass,
  skillsRemaining,
  stepAbility,
  toggleLimited,
  toggleSkill,
} from './draftOps';
import './creator.css';

export const CREATOR_TABS = ['origin', 'class', 'abilities', 'skills', 'equipment', 'appearance'] as const;
export type CreatorTab = (typeof CREATOR_TABS)[number];
const LEVEL_DOTS = Array.from({ length: MAX_LEVEL }, (_, n) => n + 1);
const PIP_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const TAB_GLYPH = {
  origin: 'book',
  class: 'sword',
  abilities: 'd20',
  skills: 'scroll',
  equipment: 'shield',
  appearance: 'star',
} as const;

/** Поле ошибки валидатора → раздел редактора (для точки-индикатора на вкладке). */
export function tabOfField(field: string): CreatorTab | 'header' {
  const root = field.split('.')[0] ?? field;
  if (root === 'speciesId' || root === 'backgroundId' || root === 'backgroundBonuses') return 'origin';
  if (['classId', 'level', 'subclassId', 'fightingStyleId', 'divineOrderId', 'featId', 'asiBonuses'].includes(root))
    return 'class';
  if (root === 'baseAbilities' || root === 'abilityMethod') return 'abilities';
  if (root === 'skills' || root === 'weaponMasteries' || root === 'cantrips' || root === 'spells') return 'skills';
  if (root === 'equipment' || root === 'consumables') return 'equipment';
  if (root === 'appearance') return 'appearance';
  return 'header';
}

/** Текст ошибки: «Навыки: выберите ровно 4». */
export function errorText(t: Translate, e: ValidationError, prefix = 'ui.creator'): string {
  const root = e.field.split('.').at(-1) === e.field ? e.field : (e.field.split('.')[0] ?? e.field);
  const fieldKey = `${prefix}.field.${root}`;
  const codeKey = `${prefix}.err.${root === 'asiBonuses' && e.code === 'invalidDistribution' ? 'asiDistribution' : e.code}`;
  const field = t.has(fieldKey) ? t(fieldKey) : e.field;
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
  onBattle(): void;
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

export function CharacterCreator({ lang, onBack, onBattle, onLang }: CharacterCreatorProps) {
  const content = appContent();
  const t = appT(lang);
  const [roster, setRoster] = useState<CharacterDraft[]>(() => listCustomCharacters(undefined, content));
  const [draft, setDraft] = useState<CharacterDraft>(() => roster[0] ?? newDraft(content, t('ui.creator.defaultName')));
  const [portraitLocked, setPortraitLocked] = useState(() => Boolean(roster[0]));
  const [tab, setTab] = useState<CreatorTab>('origin');
  const [toast, setToast] = useState<Toast | null>(null);
  const [armDelete, setArmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toolsRef = useRef<HTMLDetailsElement>(null);
  const presetsRef = useRef<HTMLDetailsElement>(null);
  const toastId = useRef(0);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (toolsRef.current?.open && !toolsRef.current.contains(target)) toolsRef.current.open = false;
      if (presetsRef.current?.open && !presetsRef.current.contains(target)) presetsRef.current.open = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (toolsRef.current) toolsRef.current.open = false;
      if (presetsRef.current) presetsRef.current.open = false;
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
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);
  useEffect(() => {
    if (!armDelete) return;
    const h = setTimeout(() => setArmDelete(false), 3000);
    return () => clearTimeout(h);
  }, [armDelete]);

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
  const dirty = !savedCopy || JSON.stringify(savedCopy) !== JSON.stringify(checked);
  const errorTabs = useMemo(() => new Set(validation.errors.map((e) => tabOfField(e.field))), [validation]);

  const update = useCallback((fn: (d: CharacterDraft) => CharacterDraft) => setDraft((d) => fn(d)), []);
  const setAppearance = (patch: Partial<CharacterAppearance>) => {
    if ('portraitId' in patch) setPortraitLocked(true);
    update((d) => {
      const next: CharacterAppearance = { ...d.appearance, ...patch };
      if (next.facialHair === undefined || next.facialHair === 'none') delete next.facialHair;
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

  const save = (): boolean => {
    if (!validation.ok) {
      say(t('ui.creator.toast.invalid'), 'warn');
      return false;
    }
    const store = browserRosterStorage();
    if (isRosterCorrupt(store)) {
      say(t('ui.creator.toast.rosterCorrupt'), 'warn');
      return false;
    }
    try {
      saveCustomCharacter(checked, store, content);
      const list = refreshRoster(store);
      if (!list.some((d) => d.id === checked.id)) {
        say(t('ui.creator.toast.rosterCorrupt'), 'warn');
        return false;
      }
      setDraft(checked);
      say(t('ui.creator.toast.saved', { name: checked.name }));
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

  const remove = () => {
    if (!savedCopy) return;
    if (!armDelete) {
      setArmDelete(true);
      return;
    }
    setArmDelete(false);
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
    const list = refreshRoster(store);
    setPortraitLocked(Boolean(list[0]));
    setDraft(list[0] ?? newDraft(content, t('ui.creator.defaultName')));
    say(t('ui.creator.toast.deleted', { name: savedCopy.name }));
  };

  const exportJson = () => {
    const json = exportCharacterJson(checked);
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${checked.id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Без Blob/URL (старые окружения) — только буфер обмена.
    }
    void navigator.clipboard?.writeText(json).catch(() => undefined);
    if (toolsRef.current) toolsRef.current.open = false;
    say(t('ui.creator.toast.exported'));
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const d = importCharacterJson(await file.text(), content);
      setPortraitLocked(true);
      setDraft(d);
      say(t('ui.creator.toast.imported', { name: d.name }));
    } catch {
      say(t('ui.creator.toast.importFailed'), 'warn');
    }
  };

  const applyArchetype = (id: BattleArchetypeId) => {
    if (presetsRef.current) presetsRef.current.open = false;
    const name = savedCopy ? draft.name : t(`ui.archetype.${id}`);
    const d = archetypeDraft(id, content, name);
    setPortraitLocked(false);
    setDraft({ ...d, id: draft.id });
  };

  const toBattle = () => {
    if (dirty && !save()) return;
    onBattle();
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

  return (
    <div className="cc" data-creator>
      <header className="cc-head">
        <div className="cc-head__nav">
          <button type="button" className="cc-btn cc-btn--ghost" onClick={onBack} data-creator-back>
            <span aria-hidden>←</span> {t('ui.creator.toMenu')}
          </button>
        </div>
        <div className="cc-head__title">
          <span className="cc-eyebrow">{t('ui.creator.eyebrow')}</span>
          <h1>{t('ui.creator.title')}</h1>
        </div>
        <label className="cc-name">
          <span>{t('ui.creator.name')}</span>
          <input
            value={draft.name}
            maxLength={40}
            placeholder={t('ui.creator.namePlaceholder')}
            onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
            onBlur={() => update((d) => ({ ...d, name: sanitizeCharacterName(d.name) }))}
            aria-invalid={validation.errors.some((e) => e.field === 'name')}
            data-creator-name
          />
        </label>
        <label className="cc-roster">
          <span>{t('ui.creator.roster')}</span>
          <select
            value={savedCopy ? draft.id : ''}
            onChange={(e) => {
              const d = roster.find((r) => r.id === e.target.value);
              if (d) {
                setPortraitLocked(true);
                setDraft(d);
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
        <div className="cc-head__actions">
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              setPortraitLocked(false);
              setDraft(newDraft(content, t('ui.creator.defaultName'), draft.classId));
            }}
            data-creator-new
          >
            + {t('ui.creator.new')}
          </button>
          <button
            type="button"
            className="cc-btn cc-btn--gold"
            disabled={!validation.ok}
            onClick={save}
            title={validation.ok ? undefined : t('ui.creator.fixErrors')}
            data-creator-save
            data-dirty={dirty ? '1' : '0'}
          >
            {t('ui.creator.save')}
          </button>
          <details className="cc-tools" ref={toolsRef}>
            <summary aria-label={t('ui.creator.moreActions')}>•••</summary>
            <div>
              <button
                type="button"
                className={`cc-btn ${armDelete ? 'cc-btn--danger' : ''}`}
                disabled={!savedCopy}
                onClick={remove}
                data-creator-delete
              >
                {armDelete ? t('ui.creator.deleteConfirm') : t('ui.creator.delete')}
              </button>
              <button type="button" className="cc-btn" onClick={exportJson} data-creator-export>
                {t('ui.creator.export')}
              </button>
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
          {onLang ? (
            <fieldset className="cc-seg cc-seg--mini" aria-label={t('ui.hub.lang')}>
              {(['ru', 'en'] as const).map((l) => (
                <button type="button" key={l} aria-pressed={l === lang} onClick={() => onLang(l)} data-lang-btn={l}>
                  {l.toUpperCase()}
                </button>
              ))}
            </fieldset>
          ) : null}
        </div>
        {toast ? (
          <div
            key={toast.id}
            className={`cc-toast cc-toast--${toast.tone}`}
            role="status"
            data-creator-toast={toast.tone}
          >
            {toast.text}
          </div>
        ) : null}
      </header>

      <div className="cc-tabs" role="tablist" aria-label={t('ui.creator.editor')}>
        {CREATOR_TABS.map((id, index) => (
          <button
            type="button"
            role="tab"
            key={id}
            id={`cc-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="cc-tabpanel"
            className="cc-tab"
            onClick={() => setTab(id)}
            data-creator-tab={id}
            data-has-error={errorTabs.has(id) ? '1' : '0'}
          >
            <b>{index + 1}</b>
            <Glyph name={TAB_GLYPH[id]} />
            <span>{t(`ui.creator.tab.${id}`)}</span>
          </button>
        ))}
      </div>
      <div className="cc-body">
        <section className="cc-panel cc-editor" aria-label={t('ui.creator.editor')}>
          <div key={tab} className="cc-tabpanel" id="cc-tabpanel" role="tabpanel" aria-labelledby={`cc-tab-${tab}`}>
            {tab === 'origin' ? <OriginTab t={t} draft={draft} update={update} keepPortrait={portraitLocked} /> : null}
            {tab === 'class' ? <ClassTab t={t} draft={draft} update={update} keepPortrait={portraitLocked} /> : null}
            {tab === 'abilities' ? <AbilitiesTab t={t} draft={draft} update={update} preview={preview} /> : null}
            {tab === 'skills' ? <SkillsTab t={t} draft={draft} update={update} preview={preview} /> : null}
            {tab === 'equipment' ? <EquipmentTab t={t} draft={draft} update={update} /> : null}
            {tab === 'appearance' ? (
              <AppearanceTab t={t} a={draft.appearance} set={setAppearance} onRandomize={randomizeLook} />
            ) : null}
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
            <span>
              {step + 1} / {CREATOR_TABS.length}
            </span>
            <button
              className="cc-btn cc-btn--gold"
              type="button"
              disabled={step + 1 >= CREATOR_TABS.length}
              onClick={() => setTab(CREATOR_TABS[step + 1] ?? tab)}
            >
              {t('ui.creator.next')} →
            </button>
          </footer>
        </section>

        <section className="cc-center" aria-label={t('ui.creator.preview.title')}>
          <CharacterPreviewCanvas
            appearance={appearance}
            equipment={draft.equipment}
            name={checked.name}
            subtitle={subtitle}
            t={t}
          />
          <div className="cc-quick">
            <details ref={presetsRef}>
              <summary>{t('ui.creator.archetypes')}</summary>
              <div
                className="cc-quick__pills"
                style={{ maxHeight: '55vh', overflowY: 'auto', display: 'grid', gap: 12 }}
              >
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
                  <div key={group.key} data-creator-preset-group={group.key} style={{ display: 'grid', gap: 6 }}>
                    <strong className="cc-eyebrow">{group.label}</strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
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
            </details>
            <button
              type="button"
              className="cc-cta"
              disabled={!validation.ok}
              onClick={toBattle}
              data-creator-battle
              data-creator-to-lobby
            >
              <Glyph name="sword" /> {dirty ? t('ui.creator.saveBattle') : t('ui.creator.toBattle')}
            </button>
          </div>
        </section>

        <StatSheet t={t} draft={draft} preview={preview} errors={validation.errors} />
      </div>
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

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="cc-sec">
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
      <span className="cc-card__title">{props.title}</span>
      {props.meta ? <span className="cc-card__meta">{props.meta}</span> : null}
      {props.children ? <span className="cc-card__body">{props.children}</span> : null}
    </button>
  );
}

const abbr = (t: Translate, a: Ability) => t(`ui.creator.ab.${a}`);

function OriginTab({ t, draft, update, keepPortrait }: TabProps & { keepPortrait?: boolean }) {
  const content = appContent();
  const cat = catalogOf(content);
  const bg = content.backgrounds[draft.backgroundId];
  const activeSpecies = content.species[draft.speciesId];
  const mode = bonusMode(draft);
  return (
    <>
      <Section title={t('ui.creator.species')}>
        <div className="cc-grid cc-grid--3 cc-species-grid">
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
                onClick={() => update((d) => setSpecies(d, s.id, { keepPortrait }))}
                title={t(s.name)}
                meta={`${t('ui.creator.speed')} ${speedM(s.speed)} ${t('ui.creator.m')}`}
                data={{ 'data-creator-species': s.id, title: traitSummary }}
              >
                {s.traits.map((f) => (content.features[f] ? t(content.features[f]?.name) : f)).join(' · ')}
              </Card>
            );
          })}
        </div>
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
      <Section title={t('ui.creator.background')}>
        <div className="cc-grid cc-grid--2">
          {cat.backgrounds.map((b) => (
            <Card
              key={b.id}
              selected={draft.backgroundId === b.id}
              onClick={() => update((d) => setBackground(content, d, b.id))}
              title={t(b.name)}
              meta={b.abilities.map((a) => abbr(t, a)).join(' · ')}
              data={{ 'data-creator-background': b.id }}
            >
              {b.skills.map((s) => t(`rules.glossary.skill.${s}.name`)).join(', ')}
              {content.features[b.originFeat] ? ` · ${t(content.features[b.originFeat]?.name)}` : ''}
            </Card>
          ))}
        </div>
      </Section>
      {bg ? (
        <Section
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
                          onClick={() => update((d) => setBonus(d, a, n))}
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
      <Section title={t('ui.creator.class')}>
        <div className="cc-grid cc-grid--2">
          {cat.classes.map((c) => (
            <Card
              key={c.id}
              selected={draft.classId === c.id}
              onClick={() => update((d) => setClass(content, d, c.id, { keepPortrait }))}
              title={t(c.name)}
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
      <Section title={t('ui.creator.level')}>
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
          <span className="cc-level__dots" aria-hidden>
            {LEVEL_DOTS.map((lv) => (
              <i key={lv} data-on={lv <= draft.level ? '1' : '0'} />
            ))}
          </span>
        </div>
      </Section>
      {opts?.fightingStyles.length ? (
        <TrainingChoices t={t} draft={draft} update={update} kind="fightingStyle" options={opts.fightingStyles} />
      ) : null}
      {opts?.divineOrders.length ? (
        <TrainingChoices t={t} draft={draft} update={update} kind="divineOrder" options={opts.divineOrders} />
      ) : null}
      {cls ? (
        <Section title={t('ui.creator.subclass')}>
          {draft.level >= cls.subclassLevel ? (
            <div className="cc-grid cc-grid--2">
              {subs.map((s) => (
                <Card
                  key={s.id}
                  selected={draft.subclassId === s.id}
                  onClick={() => update((d) => setSubclass(content, d, s.id))}
                  title={t(s.name)}
                  data={{ 'data-creator-subclass': s.id }}
                />
              ))}
            </div>
          ) : (
            <p className="cc-note">
              <Glyph name="lock" /> {t('ui.creator.subclassLocked', { level: cls.subclassLevel })}
            </p>
          )}
        </Section>
      ) : null}
      {draft.level >= 4 && opts?.feats.length ? (
        <TrainingChoices t={t} draft={draft} update={update} kind="feat" options={opts.feats} />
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
  asi: 'd20',
  tough: 'heartPlus',
  alert: 'eye',
  warCaster: 'concentration',
  greatWeaponMaster: 'sword',
  sharpshooter: 'crosshair',
};

function TrainingChoices({
  t,
  draft,
  update,
  kind,
  options,
}: TabProps & { kind: 'fightingStyle' | 'divineOrder' | 'feat'; options: string[] }) {
  const content = appContent();
  const feat = kind === 'feat';
  const order = kind === 'divineOrder';
  const selected = feat
    ? draft.featId
    : order
      ? (draft.divineOrderId ?? options[0])
      : (draft.fightingStyleId ?? options[0]);
  const choose = feat ? setFeat : order ? setDivineOrder : setFightingStyle;
  return (
    <Section title={t(`ui.creator.${kind}`)}>
      <div className="cc-grid cc-grid--2 cc-training">
        {options.map((id) => {
          const feature = content.features[id];
          if (!feature) return null;
          const description = plainRich(t, feature.description);
          const styleKey = `ui.creator.style.${id}`;
          const granted = content.backgrounds[draft.backgroundId]?.originFeat === id;
          return (
            <button
              type="button"
              className="cc-card"
              key={id}
              title={description}
              data-creator-feat={feat ? id : undefined}
              data-creator-divine-order={order ? id : undefined}
              data-creator-fighting-style={!feat && !order ? id : undefined}
              aria-pressed={selected === id}
              onClick={() => update((d) => choose(content, d, id))}
            >
              <span className="cc-card__title">
                <Glyph name={TRAINING_GLYPHS[id] ?? 'book'} />
                {t(!feat && !order && t.has(styleKey) ? styleKey : feature.name)}
              </span>
              <span className="cc-card__body">{description}</span>
              {granted && <span className="cc-card__meta">{t('ui.creator.alreadyGranted')}</span>}
            </button>
          );
        })}
      </div>
      {feat && selected === 'asi' && <AsiControls t={t} draft={draft} update={update} />}
    </Section>
  );
}

function AsiControls({ t, draft, update }: TabProps) {
  const content = appContent();
  const targets = asiTargets(content, draft);
  const [first, second] = targets;
  if (!first) return null;
  const extra =
    second ??
    [...(content.classes[draft.classId]?.primary ?? []), 'con' as const, ...ABILITY_KEYS].find(
      (a) => a !== first && canBoost(draft, a, 1),
    );
  const amount = second ? 1 : 2;
  const singleTarget = canBoost(draft, first, 2)
    ? first
    : second && canBoost(draft, second, 2)
      ? second
      : [...(content.classes[draft.classId]?.primary ?? []), ...ABILITY_KEYS].find((a) => canBoost(draft, a, 2));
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
            onClick={() => singleTarget && update((d) => setAsi(d, singleTarget))}
          >
            +2
          </button>
          <button
            type="button"
            aria-pressed={!!second}
            disabled={!extra}
            data-creator-asi-mode="1-1"
            onClick={() => update((d) => setAsi(d, first, extra))}
          >
            +1 / +1
          </button>
        </fieldset>
      </div>
      {targets.map((target, i) => {
        const before = draft.baseAbilities[target] + (draft.backgroundBonuses[target] ?? 0);
        return (
          <label key={i === 0 ? 'primary' : 'secondary'} className="cc-asi__row">
            +{amount}
            <select
              data-creator-asi={i}
              value={target}
              aria-label={t('ui.creator.asiTarget', { n: i + 1 })}
              onChange={(e) => {
                const ability = e.target.value as Ability;
                update((d) => (i === 0 ? setAsi(d, ability, second) : setAsi(d, first, ability)));
              }}
            >
              {ABILITY_KEYS.map((a) => (
                <option key={a} value={a} disabled={a === targets[1 - i] || !canBoost(draft, a, amount)}>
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
  const asi = asiTargets(appContent(), draft);
  const pb = pointBuySpent(draft.baseAbilities);
  const pointBuy = draft.abilityMethod === 'pointBuy';
  return (
    <Section
      title={t('ui.creator.abilities')}
      aside={
        <fieldset className="cc-seg" aria-label={t('ui.creator.method')}>
          {(['pointBuy', 'standardArray'] as const).map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={draft.abilityMethod === m}
              onClick={() => update((d) => setAbilityMethod(d, m))}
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
          const bonus = (draft.backgroundBonuses[a] ?? 0) + (asi.includes(a) ? 2 / asi.length : 0);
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
                  onClick={() => update((d) => stepAbility(d, a, -1))}
                  aria-label={t('ui.creator.decrease', { ab: t(`rules.ability.${a}`) })}
                >
                  −
                </button>
                <output>{base}</output>
                <button
                  type="button"
                  className="cc-step"
                  disabled={!canStepAbility(draft, a, 1)}
                  onClick={() => update((d) => stepAbility(d, a, 1))}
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
const spellName = (t: Translate, id: string) => {
  const content = appContent();
  const key = content.actions[id]?.name ?? content.reactions[id]?.name;
  return key ? t(key) : id;
};
const itemName = (t: Translate, id: string | undefined) => {
  if (!id) return '';
  const it = appContent().items[id];
  return it ? t(it.name) : id;
};

function Counter({ left, total, label }: { left: number; total: number; label: string }) {
  return (
    <span className={`cc-pill-stat ${left === 0 ? 'is-ok' : left < 0 ? 'is-bad' : ''}`} data-creator-remaining>
      {label}: {left} / {total}
    </span>
  );
}

function SkillsTab({ t, draft, update, preview }: TabProps & { preview: Preview }) {
  const content = appContent();
  const cat = catalogOf(content);
  const opts = levelOptions(content, draft);
  const bg = content.backgrounds[draft.backgroundId];
  if (!opts || !bg) return null;
  const left = skillsRemaining(content, draft);
  const masteryCap = Math.min(opts.masteryLimit, opts.masteries.length);
  const cantripCap = Math.min(opts.cantripLimit, opts.cantrips.length);
  const spellCap = Math.min(opts.spellLimit, opts.spells.length);
  return (
    <>
      <Section
        title={t('ui.creator.skills')}
        aside={<Counter left={left} total={opts.skillCount} label={t('ui.creator.left')} />}
      >
        <div className="cc-pills">
          {cat.skills.map((s: Skill) => {
            const locked = (bg.skills as string[]).includes(s);
            const on = draft.skills.includes(s);
            const allowed = opts.skills.includes(s);
            return (
              <button
                type="button"
                key={s}
                className={`cc-pill ${locked ? 'cc-pill--locked' : ''}`}
                aria-pressed={on}
                disabled={locked || !allowed || (!on && left <= 0)}
                onClick={() => update((d) => toggleSkill(content, d, s))}
                title={locked ? t('ui.creator.fromBackground') : undefined}
                data-creator-skill={s}
              >
                {t(`rules.glossary.skill.${s}.name`)}
                <small>{preview ? signed(preview.skills[s] ?? 0) : ''}</small>
              </button>
            );
          })}
        </div>
      </Section>
      {opts.masteryLimit > 0 ? (
        <Section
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
      ) : null}
      {opts.cantripLimit > 0 ? (
        <Section
          title={t('ui.creator.cantrips')}
          aside={<Counter left={cantripCap - draft.cantrips.length} total={cantripCap} label={t('ui.creator.left')} />}
        >
          <div className="cc-grid cc-grid--2">
            {opts.cantrips.map((id) => {
              const on = draft.cantrips.includes(id);
              return (
                <Card
                  key={id}
                  selected={on}
                  disabled={!on && draft.cantrips.length >= opts.cantripLimit}
                  onClick={() => update((d) => ({ ...d, cantrips: toggleLimited(d.cantrips, id, opts.cantripLimit) }))}
                  title={spellName(t, id)}
                  meta={<span className="cc-tag cc-tag--sky">{t('ui.creator.cantrip')}</span>}
                  data={{ 'data-creator-cantrip': id }}
                />
              );
            })}
          </div>
        </Section>
      ) : null}
      {opts.spellLimit > 0 ? (
        <Section
          title={t('ui.creator.spells')}
          aside={<Counter left={spellCap - draft.spells.length} total={spellCap} label={t('ui.creator.left')} />}
        >
          <div className="cc-grid cc-grid--2">
            {opts.spells.map((id) => {
              const on = draft.spells.includes(id);
              const circle = spellCircle(id);
              return (
                <Card
                  key={id}
                  selected={on}
                  disabled={!on && draft.spells.length >= opts.spellLimit}
                  onClick={() => update((d) => ({ ...d, spells: toggleLimited(d.spells, id, opts.spellLimit) }))}
                  title={spellName(t, id)}
                  meta={
                    <>
                      <ArtIcon
                        icon={content.actions[id]?.icon ?? content.reactions[id]?.icon}
                        kind={id}
                        label={spellName(t, id)}
                      />
                      <span className="cc-tag cc-tag--violet">{t('ui.creator.circle', { n: circle })}</span>
                      {content.reactions[id] ? <span className="cc-tag">{t('ui.creator.reaction')}</span> : null}
                    </>
                  }
                  data={{ 'data-creator-spell': id }}
                />
              );
            })}
          </div>
        </Section>
      ) : null}
      {opts.cantripLimit === 0 && opts.spellLimit === 0 ? <p className="cc-note">{t('ui.creator.noMagic')}</p> : null}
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
      <Section title={t('ui.creator.equipment')}>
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
      <Section title={t('ui.creator.potions')}>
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
      {props.colors.map((c) => (
        <button
          type="button"
          key={c}
          aria-pressed={props.value === c}
          aria-label={c}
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
              aria-pressed={activeFacialHair === f}
              onClick={() => set({ facialHair: f === 'none' ? undefined : f })}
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
      <Section title={t('ui.creator.portrait')}>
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
    </>
  );
}

// ——— Лист характеристик ———

function StatSheet({
  t,
  draft,
  preview,
  errors,
}: {
  t: Translate;
  draft: CharacterDraft;
  preview: Preview;
  errors: ValidationError[];
}) {
  const content = appContent();
  const cls = content.classes[draft.classId];
  const nameOf = (id: string, kind: 'actions' | 'reactions' | 'features') => {
    const def = content[kind][id];
    return def ? t(def.name) : id;
  };
  return (
    <aside className="cc-panel cc-sheet" aria-label={t('ui.creator.sheet')} data-creator-sheet>
      <h2 className="cc-sheet__title">
        <img alt="" src={portraitUrl(draft.appearance.portraitId)} />
        {t('ui.creator.sheet')}
      </h2>
      {preview ? (
        <>
          <div className="cc-stats">
            <Stat label={t('ui.creator.stat.hp')} value={preview.maxHp} tone="crimson" data="hp" />
            <Stat label={t('ui.creator.stat.ac')} value={preview.ac} tone="sky" data="ac" />
            <Stat label={t('ui.creator.stat.init')} value={signed(preview.initiative)} tone="amber" data="init" />
            <Stat
              label={t('ui.creator.stat.speed')}
              value={`${preview.speed} ${t('ui.creator.m')}`}
              tone="emerald"
              data="speed"
            />
            <Stat label={t('ui.creator.stat.pb')} value={signed(preview.proficiencyBonus)} tone="gold" data="pb" />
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
              <span key={a} className={`cc-save ${cls?.saves.includes(a) ? 'is-prof' : ''}`}>
                {abbr(t, a)} <b>{signed(preview.saves[a])}</b>
              </span>
            ))}
          </div>
          {preview.spellDc !== undefined ? (
            <>
              <h3 className="cc-sheet__sub">{t('ui.creator.magic')}</h3>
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
                  .map(({ circle, count }) => (
                    <span className="cc-slot" key={`slot-${circle}`}>
                      <small>{t('ui.creator.circle', { n: circle })}</small>
                      <span className="cc-slot__pips">
                        {PIP_IDS.slice(0, count).map((pip) => (
                          <i key={pip} />
                        ))}
                      </span>
                    </span>
                  ))}
              </div>
            </>
          ) : null}
          <h3 className="cc-sheet__sub">{t('ui.creator.actions')}</h3>
          <div className="cc-tags">
            {preview.actions.map((id) => (
              <span className="cc-tag" key={id}>
                {nameOf(id, 'actions')}
              </span>
            ))}
          </div>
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
            {(() => {
              const styleIds = new Set<string>([
                'defense',
                'archery',
                'twoWeaponFighting',
                ...(content.lists?.fightingStyles?.items ?? []),
                ...(content.lists?.rangerStyles?.items ?? []),
              ]);
              const hasStyle = preview.features.some((id) => styleIds.has(id));
              const list = hasStyle ? preview.features.filter((id) => id !== 'fightingStyle') : preview.features;
              return list.map((id) => (
                <span className="cc-tag cc-tag--gold" key={id}>
                  {nameOf(id, 'features')}
                </span>
              ));
            })()}
          </div>
        </>
      ) : (
        <p className="cc-note">{t('ui.creator.noPreview')}</p>
      )}
      <div className={`cc-valid ${errors.length ? 'is-bad' : 'is-ok'}`} data-creator-errors={errors.length}>
        {errors.length ? (
          <>
            <strong>{t('ui.creator.errors', { n: errors.length })}</strong>
            <ul>
              {errors.map((e) => (
                <li key={`${e.field}:${e.code}`}>{errorText(t, e)}</li>
              ))}
            </ul>
          </>
        ) : (
          <strong>✓ {t('ui.creator.valid')}</strong>
        )}
      </div>
    </aside>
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
