import type { CharacterDraft } from '@luprodo/game';
import { Glyph, roman, type Translate } from '@luprodo/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { appContent, portraitUrl, signed } from '../content';
import { creatorLabel, featureName, itemName, spellName } from './creatorLabels';
import { levelOptions, MAX_LEVEL } from './draftOps';
import { autoLevelUpDraft, type LevelResult, type LevelUpSummary, trainingFields } from './levelUpClient';

type Choice = LevelUpSummary['pendingChoices'][number];
export interface ChoiceStep {
  field: string;
  anchor: string;
  level?: number;
  label: string;
}
const fields: Record<string, string> = {
  subclass: 'subclassId',
  feat: 'featId',
  asi: 'featId',
  abilityScoreImprovement: 'featId',
  cantrip: 'cantrips',
  spell: 'spells',
  preparedSpell: 'preparedSpells',
  magicalDiscoveries: 'magicalDiscoveriesSpells',
  invocation: 'invocationIds',
  invocations: 'invocationIds',
  maneuver: 'maneuverIds',
  maneuvers: 'maneuverIds',
  metamagic: 'metamagicIds',
  mastery: 'weaponMasteries',
  masteries: 'weaponMasteries',
  weaponMastery: 'weaponMasteries',
  expertise: 'expertiseSkills',
  divineOrder: 'divineOrderId',
  primalOrder: 'primalOrderId',
  fightingStyle: 'fightingStyleId',
  secondFightingStyle: 'secondFightingStyleId',
  blessedStrikes: 'blessedStrikesId',
  elementalFury: 'elementalFuryId',
  elementalAffinity: 'elementalAffinityId',
};
function choiceStep(t: Translate, draft: CharacterDraft, choice: Choice): ChoiceStep {
  const { kind, level, count } = choice;
  const arc = /arcanum/i.test(kind);
  const field = arc ? 'mysticArcanum' : (fields[kind] ?? kind);
  const anchors: Record<string, string> = {
    subclassId: 'subclass',
    cantrips: 'cantrips',
    studentSkill: 'skills',
    invocationIds: 'training',
    maneuverIds: 'training',
    metamagicIds: 'training',
  };
  const boon = field === 'featId' && level === 19;
  let anchor = boon ? 'boon' : (anchors[field] ?? `field.${field}`);
  const key = `ui.creator.field.${field}`;
  const parts: string[] = [];
  if (level) parts.push(`${t('ui.creator.levelShort', { level })}:`);
  if (count > 1) parts.push(`+${count}`);
  parts.push(
    field === 'spellMastery'
      ? creatorLabel(t, 'spellMastery')
      : field === 'featId'
        ? boon
          ? t.lang === 'ru'
            ? 'Эпический дар'
            : 'Epic Boon'
          : t('ui.level.feat')
        : t.has(key)
          ? t(key)
          : t('ui.creator.training'),
  );
  if (arc) {
    const circle = Number(kind.match(/[6789]/)?.[0]) || (level && level > 8 ? (level + 1) / 2 : level);
    if (circle) {
      parts.push(roman(circle));
      anchor = `arcanum${circle}`;
    }
  } else if (field === 'spells' || field === 'preparedSpells') {
    const slots = levelOptions(appContent(), { ...draft, level: level ?? draft.level })?.spellSlots ?? [];
    const max = slots.reduce((n, value, i) => (value ? i + 1 : n), 0);
    if (max) parts.push(t('ui.level.maxCircle', { n: roman(max) }));
  }
  return { field, anchor, ...(level ? { level } : {}), label: parts.join(' ') };
}

function Picks({ t, before, result }: { t: Translate; before: CharacterDraft; result: LevelResult }) {
  const { draft, summary: s } = result;
  const content = appContent();
  const rows: [string, string[]][] = [];
  const spells = (ids: string[]) => ids.map((id) => spellName(t, id));
  const skill = (id: string) => t(`rules.glossary.skill.${id}.name`);
  if (s.addedSubclassId)
    rows.push(['subclassId', [t(content.subclasses[s.addedSubclassId]?.name ?? s.addedSubclassId)]]);
  for (const field of trainingFields) {
    const id = draft[field];
    if (id && !before[field]) rows.push([field, [field === 'studentSkill' ? skill(id) : featureName(t, id)]]);
  }
  rows.push(
    [
      'extraFeats',
      s.addedFeats.map((f) => {
        const bonuses = f.featAbility ? { [f.featAbility]: 1 } : (f.asiBonuses ?? {});
        return [
          t('ui.creator.levelShort', { level: f.level }),
          featureName(t, f.featId),
          ...Object.entries(bonuses).map(([a, n]) => `${t(`ui.creator.ab.${a}`)} +${n}`),
        ].join(' ');
      }),
    ],
    ['cantrips', spells(s.addedCantrips)],
    ['spells', spells(s.addedSpells)],
    ['preparedSpells', spells(s.addedPreparedSpells)],
    ['spellMastery', spells(s.addedSpellMastery)],
    ['signatureSpells', spells(s.addedSignatureSpells)],
    ['mysticArcanum', s.addedArcanum.map((a) => `${roman(a.circle)} · ${spellName(t, a.spellId)}`)],
    ['invocationIds', s.addedInvocations.map((id) => featureName(t, id))],
    ['metamagicIds', s.addedMetamagic.map((id) => featureName(t, id))],
    ['maneuverIds', s.addedManeuvers.map((id) => featureName(t, id))],
    ['expertiseSkills', s.addedExpertise.map(skill)],
    ['weaponMasteries', s.addedMasteries.map((id) => itemName(t, id))],
  );
  for (const field of ['savantSpells', 'magicalDiscoveriesSpells'] as const)
    rows.push([field, spells((draft[field] ?? []).filter((id) => !before[field]?.includes(id)))]);
  return (
    <>
      {rows
        .filter(([, values]) => values.length)
        .map(([key, values]) => (
          <p key={key}>
            <b>{key === 'spellMastery' ? creatorLabel(t, 'spellMastery') : t(`ui.creator.field.${key}`)}: </b>
            {values.join(' · ')}
          </p>
        ))}
    </>
  );
}

interface Props {
  t: Translate;
  draft: CharacterDraft;
  saved: boolean;
  onClose(): void;
  onApply(draft: CharacterDraft, manual: boolean, steps: ChoiceStep[]): void;
}
export function LevelUpModal({ t, draft, saved, onClose, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const first = draft.level + 1;
  const [target, setTarget] = useState(first);
  const [manual, setManual] = useState(false);
  const [gear, setGear] = useState(false);
  const [start, setStart] = useState(0);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const result = useMemo(() => {
    try {
      return autoLevelUpDraft(appContent(), draft, target, { upgradeEquipment: gear, autoFillChoices: !manual });
    } catch {
      return null;
    }
  }, [draft, target, gear, manual]);
  const steps = useMemo(
    () => (result && manual ? result.summary.pendingChoices.map((c) => choiceStep(t, result.draft, c)) : []),
    [result, t, manual],
  );
  const s = result?.summary;
  const select = (level: number) => {
    setTarget(level);
    setStart(0);
  };
  return (
    <dialog className="cc-up" ref={dialog} onCancel={onClose} aria-labelledby="cc-up-title" data-level-modal>
      <header className="cc-line">
        <img alt="" src={portraitUrl(draft.appearance.portraitId)} />
        <div>
          <small>
            {draft.name} · {t('ui.creator.levelShort', { level: draft.level })}
          </small>
          <h2 id="cc-up-title">{t('ui.level.title')}</h2>
        </div>
        <button type="button" className="cc-btn" onClick={onClose} aria-label={t('ui.saves.close')}>
          ×
        </button>
      </header>
      <div className="cc-up__body">
        <fieldset className="cc-up__levels" aria-label={t('ui.creator.level')}>
          <button type="button" className="cc-btn" onClick={() => select(first)}>
            {t('ui.level.one')}
          </button>
          {Array.from({ length: MAX_LEVEL }, (_, i) => i + 1).map((level) => (
            <button
              type="button"
              className="cc-btn"
              key={level}
              data-level-target={level}
              disabled={level < first}
              aria-pressed={target === level}
              onClick={() => select(level)}
            >
              {level}
            </button>
          ))}
        </fieldset>
        <div className="cc-row">
          {[false, true].map((value) => (
            <button
              type="button"
              className="cc-btn"
              key={String(value)}
              aria-pressed={manual === value}
              onClick={() => setManual(value)}
            >
              <Glyph name={value ? 'book' : 'sparkles'} /> {t(value ? 'ui.level.manual' : 'ui.level.auto')}
            </button>
          ))}
        </div>
        <label className="cc-check">
          <input type="checkbox" checked={gear} onChange={(e) => setGear(e.target.checked)} />
          {t('ui.level.gear')}
        </label>
        {s && result ? (
          <>
            <div className="cc-up__stats" aria-live="polite">
              {[
                ['level', s.fromLevel, s.toLevel],
                ['stat.hp', s.prevMaxHp, s.nextMaxHp],
                ['stat.pb', signed(s.prevPb), signed(s.nextPb)],
                ['stat.ac', s.prevAc, s.nextAc],
              ].map(([label, prev, next]) => (
                <div key={label}>
                  {t(`ui.creator.${label}`)} {label === 'stat.hp' && <strong>{signed(s.hpDelta)}</strong>}
                  <b>
                    {prev} → {next}
                  </b>
                </div>
              ))}
            </div>
            {s.upgradedEquipment.length > 0 && (
              <p>
                <b>{t('ui.creator.equipment')}: </b>
                {s.upgradedEquipment
                  .map((e) => `${e.prev ? `${itemName(t, e.prev)} → ` : '+ '}${itemName(t, e.next)}`)
                  .join(' · ')}
              </p>
            )}
            {s.resourceChanges.length > 0 && (
              <>
                <h3>{t('ui.sheet.resources')}</h3>
                <div className="cc-up__rail">
                  {s.resourceChanges.map(({ id, prev, next }) => (
                    <span className="cc-tag" key={id} data-level-resource={id}>
                      <b>{t(appContent().resources[id]?.name ?? appContent().features[id]?.name ?? id)}</b> {prev} →{' '}
                      {next}
                    </span>
                  ))}
                </div>
              </>
            )}
            {s.newSpellSlots.length > 0 && (
              <>
                <h3>{t('ui.level.slots')}</h3>
                <div className="cc-up__rail">
                  {s.newSpellSlots.map((slot) => (
                    <span className="cc-tag" key={slot.circle}>
                      <b>{roman(slot.circle)}</b> {slot.prev} → {slot.next}
                    </span>
                  ))}
                </div>
              </>
            )}
            {manual ? (
              <>
                <h3>{t('ui.level.choices')}</h3>
                <p>{t(steps.length ? 'ui.level.guide' : 'ui.level.empty')}</p>
                <div className="cc-up__choices">
                  {steps.map((step, i) => (
                    <button
                      type="button"
                      className="cc-btn"
                      key={`${step.field}-${step.label}`}
                      aria-pressed={start === i}
                      onClick={() => setStart(i)}
                    >
                      {start === i ? '→' : '◇'} {step.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            {s.newFeatures.length > 0 && (
              <>
                <h3>{t('ui.level.features')}</h3>
                <div className="cc-tags">
                  {s.newFeatures.map((id) => (
                    <span key={id} className="cc-tag cc-tag--gold">
                      {featureName(t, id)}
                    </span>
                  ))}
                </div>
              </>
            )}
            {!manual && (
              <>
                <h3>{t('ui.level.picks')}</h3>
                <Picks t={t} before={draft} result={result} />
              </>
            )}
          </>
        ) : (
          <p role="alert">{t('ui.level.error')}</p>
        )}
      </div>
      <footer>
        <button
          type="button"
          className="cc-btn cc-btn--gold"
          data-level-apply
          disabled={!result}
          onClick={() => result && onApply(result.draft, manual, [...steps.slice(start), ...steps.slice(0, start)])}
        >
          {t(saved && !manual ? 'ui.level.applySave' : 'ui.level.apply')} · {target}
        </button>
      </footer>
    </dialog>
  );
}
