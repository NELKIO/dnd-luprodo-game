import type { CharacterDraft } from '@luprodo/game';
import type { Skill } from '@luprodo/rules';
import { ArtIcon, type Translate } from '@luprodo/ui';
import { appContent } from '../content';
import { featureName, spellName } from './creatorLabels';
import {
  abilityScoreExcludingSlot,
  canBoostAt,
  type LevelOptions,
  reconcileTraining,
  setFeatAbilityAt,
  setFeatAt,
} from './draftOps';

export function ApexChoices({
  t,
  draft,
  update,
  opts,
  matches,
  showCapstone,
  description,
}: {
  t: Translate;
  draft: CharacterDraft;
  update(fn: (d: CharacterDraft) => CharacterDraft): void;
  opts: LevelOptions;
  matches(id: string): boolean;
  showCapstone: boolean;
  description(id: string): string;
}) {
  const content = appContent();
  const ru = t.lang === 'ru';
  const slot = opts.featSlots.find((s) => s.level === 19);
  if (!slot) return null;
  const boon = slot.featId && opts.epicBoons.includes(slot.featId) ? slot.featId : undefined;
  const capstones = [content.classes[draft.classId], content.subclasses[draft.subclassId ?? '']].flatMap(
    (c) => c?.levels.find((l) => l.level === 20)?.grants?.flatMap((g) => ('feature' in g ? [g.feature] : [])) ?? [],
  );
  const energies = draft.energyResistances ?? opts.energyOptions.slice(0, 2);
  const signatures = draft.signatureSpells ?? [];
  const boons = opts.epicBoons.filter(matches);
  return (
    <>
      {!!boons.length && (
        <section className="cc-apex" id="cc-sec-boon" tabIndex={-1} data-creator-boon-panel>
          <h3 className="cc-divider">
            ✦ 19 · {ru ? 'Эпический дар' : 'Epic Boon'} <small>{boon && featureName(t, boon)}</small>
          </h3>
          <div className="cc-boons">
            {boons.map((id) => (
              <button
                key={id}
                type="button"
                className="cc-card"
                data-creator-boon={id}
                title={description(id)}
                aria-pressed={boon === id}
                onClick={() => update((d) => setFeatAt(content, d, 19, id))}
              >
                <ArtIcon icon={id} kind={id} label={featureName(t, id)} />
                {featureName(t, id)}
              </button>
            ))}
          </div>
          {boon && (
            <>
              <p className="cc-note">{description(boon)}</p>
              <div className="cc-pills">
                {slot.featAbilities.map((a) => (
                  <button
                    type="button"
                    className="cc-chip"
                    data-boon-ability={a}
                    key={a}
                    aria-pressed={slot.featAbility === a}
                    disabled={!canBoostAt(content, draft, 19, a, 1)}
                    onClick={() => update((d) => setFeatAbilityAt(content, d, 19, a))}
                  >
                    {t(`ui.creator.ab.${a}`)} +1 → {abilityScoreExcludingSlot(content, draft, a, 19) + 1}
                  </button>
                ))}
                <small>≤ 30</small>
              </div>
              {boon === 'boonOfSkill' && (
                <select
                  aria-label={t('ui.creator.skills')}
                  value={draft.boonExpertise ?? opts.boonExpertiseOptions[0]}
                  onChange={(e) => {
                    const skill = e.currentTarget.value as Skill;
                    update((d) => ({ ...d, boonExpertise: skill }));
                  }}
                >
                  {opts.boonExpertiseOptions.map((id) => (
                    <option key={id} value={id}>
                      {t(`rules.glossary.skill.${id}.name`)}
                    </option>
                  ))}
                </select>
              )}
              {boon === 'boonOfEnergyResistance' &&
                energies.map((current, i) => (
                  <select
                    key={current}
                    aria-label={`${featureName(t, boon)} ${i + 1}`}
                    value={current}
                    onChange={(e) => {
                      const next = opts.energyOptions.find((id) => id === e.currentTarget.value);
                      if (next)
                        update((d) => ({
                          ...d,
                          energyResistances: energies.map((id) => (id === current ? next : id)),
                        }));
                    }}
                  >
                    {opts.energyOptions
                      .filter((id) => id === current || !energies.includes(id))
                      .map((id) => (
                        <option key={id} value={id}>
                          {t(`rules.glossary.damage.${id}.name`)}
                        </option>
                      ))}
                  </select>
                ))}
            </>
          )}
        </section>
      )}
      {showCapstone && draft.level === 20 && (
        <section className="cc-apex" tabIndex={-1} id="cc-sec-field.signatureSpells" data-creator-capstone>
          {capstones.map((id) => (
            <div key={id}>
              <h3 className="cc-divider">
                <ArtIcon icon={id} kind={id} label={featureName(t, id)} />
                20 · {featureName(t, id)}
              </h3>
              <p className="cc-note">{description(id)}</p>
            </div>
          ))}
          {['barbarian', 'monk'].includes(draft.classId) && (
            <b className="cc-pill-stat">
              {(draft.classId === 'monk' ? ['dex', 'wis'] : ['str', 'con'])
                .map((a) => `${t(`ui.creator.ab.${a}`)} +4`)
                .join(' · ')}
            </b>
          )}
          {opts.signatureOptions && (
            <>
              <strong>
                {t('ui.creator.field.signatureSpells')} · III · {ru ? '1/КО' : '1/SR'}
              </strong>
              {opts.signatureOptions.length < 2 && (
                <p className="cc-note" role="status">
                  {t('ui.creator.signatureHint')}
                </p>
              )}
              <div className="cc-grid cc-grid--2">
                {[0, 1].map((i) => (
                  <select
                    key={i}
                    data-creator-signature={i + 1}
                    aria-label={`${t('ui.creator.field.signatureSpells')} ${i + 1}`}
                    value={signatures[i] ?? ''}
                    onChange={(e) => {
                      const id = e.currentTarget.value;
                      update((d) =>
                        reconcileTraining(content, {
                          ...d,
                          signatureSpells: [i === 0 ? id : signatures[0], i === 1 ? id : signatures[1]].filter(
                            (s): s is string => !!s,
                          ),
                        }),
                      );
                    }}
                  >
                    <option disabled value="">
                      III
                    </option>
                    {opts.signatureOptions
                      ?.filter((id) => id !== signatures[1 - i])
                      .map((id) => (
                        <option key={id} value={id}>
                          {spellName(t, id)}
                        </option>
                      ))}
                  </select>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
