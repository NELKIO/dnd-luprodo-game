/**
 * Лист персонажа (C): портрет, класс и уровень, опыт, характеристики со спасбросками, навыки с владением,
 * боевые числа, заклинания, умения и приёмы оружия (тултипы), владения, защиты, состояния, реакции с тремя
 * режимами (UX-5). Сверху — переключатель персонажа отряда.
 */
import type { CharacterSheetVM } from '@luprodo/game';
import { type CSSProperties, useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Btn, SectionTitle, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { StatusRow } from '../components/Status';
import { useSessionValue, useUi, useUiState } from '../context';
import { roman, useT } from '../i18n/useT';
import { Keyword, Txt } from '../tooltip/RichText';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { PolicySwitch } from './ReactionPrompt';

function formatCr(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

function sheetSubtitle(s: CharacterSheetVM, t: ReturnType<typeof useT>): string {
  const isParty = s.isPartyMember !== false;
  const factionKey =
    s.faction === 'hostile'
      ? 'ui.sheet.faction.hostile'
      : s.faction === 'neutral'
        ? 'ui.sheet.faction.neutral'
        : s.faction === 'party' && !isParty
          ? 'ui.sheet.faction.summon'
          : undefined;
  const factionLabel = factionKey ? t(factionKey) : undefined;
  if (isParty) {
    if (s.level === 0 && s.cr !== undefined) return t('ui.hud.cr', { n: formatCr(s.cr) });
    return t('ui.sheet.level', { n: s.level });
  }
  if (s.classes.length > 0) {
    const cls = s.classes.map((c) => `${t(c.name)} ${c.level}`).join(' / ');
    return [cls, factionLabel].filter(Boolean).join(' · ');
  }
  const crText = s.cr !== undefined ? t('ui.hud.cr', { n: formatCr(s.cr) }) : t('ui.sheet.level', { n: s.level });
  const typeKey = s.creatureType ? `ui.creatureType.${s.creatureType}` : undefined;
  const typeText = typeKey && t.has(typeKey) ? t(typeKey) : undefined;
  return [crText, typeText, factionLabel].filter(Boolean).join(' · ');
}

export function PartySwitch(props: { current: string; onPick(id: string): void }) {
  const t = useT();
  const members = useSessionValue((vm) => vm.party().members);
  return (
    <div className="lp-partyswitch">
      {members.map((m) => (
        <button
          key={m.id}
          type="button"
          className={`lp-partyswitch__btn lp-portrait-frame ${m.id === props.current ? 'is-active' : ''}`}
          onClick={() => props.onPick(m.id)}
          title={t(m.name)}
          aria-pressed={m.id === props.current}
        >
          <PortraitImg portrait={m.portrait} name={t(m.name)} />
        </button>
      ))}
    </div>
  );
}

function Stat(props: {
  label: string;
  value: string | number;
  glyph?: Parameters<typeof Glyph>[0]['name'];
  tip?: ReturnType<typeof useTip>;
}) {
  return (
    <div className="lp-stat" {...props.tip}>
      {props.glyph ? <Glyph name={props.glyph} /> : null}
      <b className="lp-num">{props.value}</b>
      <span>{props.label}</span>
    </div>
  );
}

const SHEET_PAGES = ['title', 'skills', 'features'] as const;
type SheetPage = (typeof SHEET_PAGES)[number];

function Sheet(props: { s: CharacterSheetVM; page?: SheetPage | undefined }) {
  const { session, setWindows } = useUi();
  const t = useT();
  const s = props.s;
  const { conditionImmunities = [] } = s as typeof s & { conditionImmunities?: readonly string[] };
  const isParty = s.isPartyMember !== false;
  const profTip = useTip({ kind: 'rule', id: 'proficiency' });
  const dcTip = useTip({ kind: 'rule', id: 'spellSaveDc' });
  const xpPct = `${Math.min(100, (s.xp.current / Math.max(1, s.xp.nextLevelAt)) * 100)}%`;
  const spellSlots = useSessionValue((vm) => vm.resources(s.id).spellSlots, undefined, [s.id]);
  const canAdvance = useSessionValue(
    (vm, game) => game.getState().mode === 'exploration' && vm.portrait(s.id)?.levelUp,
    undefined,
    [s.id],
  );
  const fightingStyleIds = new Set<string>([
    'defense',
    'archery',
    'twoWeaponFighting',
    ...(session.content.lists?.fightingStyles?.items ?? []),
    ...(session.content.lists?.rangerStyles?.items ?? []),
  ]);
  const hasConcreteStyle = s.features.some((f) => fightingStyleIds.has(f.id));
  const features = hasConcreteStyle ? s.features.filter((f) => f.id !== 'fightingStyle') : s.features;
  const actions = s.actions ?? [];
  const attacks = actions.filter((a) => !a.isSpell);
  const spells = actions.filter((a) => a.isSpell);
  const equipment = s.equipment ?? [];
  const typeKey = s.creatureType ? `ui.creatureType.${s.creatureType}` : undefined;
  const typeLabel = typeKey && t.has(typeKey) ? t(typeKey) : undefined;
  return (
    <div className={`lp-sheet ${isParty ? '' : 'is-readonly'}`} data-page={props.page}>
      <aside className="lp-sheet__hero">
        <div className={`lp-sheet__portrait lp-portrait-frame ${s.faction ? `is-${s.faction}` : ''}`}>
          <PortraitImg portrait={s.portrait} name={t(s.name)} />
        </div>
        <div className="lp-sheet__classes">
          {s.classes.length > 0 ? (
            s.classes.map((c) => (
              <div key={c.classId} className="lp-sheet__class">
                <b>{t(c.name)}</b> {c.level}
                {c.subclassName ? <span> · {t(c.subclassName)}</span> : null}
              </div>
            ))
          ) : (
            <div className="lp-sheet__class">
              {s.cr !== undefined ? <b>{t('ui.hud.cr', { n: formatCr(s.cr) })}</b> : null}
              {s.cr !== undefined && typeLabel ? <span> · </span> : null}
              {typeLabel ? <span>{typeLabel}</span> : null}
            </div>
          )}
        </div>
        {isParty ? (
          <div className="lp-xp" style={{ '--xp-pct': xpPct } as CSSProperties}>
            <span className="lp-xp__bar">
              <span className="lp-xp__fill" />
            </span>
            <span className="lp-xp__label">{t('ui.sheet.xp', { current: s.xp.current, next: s.xp.nextLevelAt })}</span>
          </div>
        ) : null}
        {isParty && canAdvance ? (
          <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, sheet: undefined, levelUp: s.id }))}>
            {t('ui.hud.levelUp', { level: canAdvance.level })}
          </Btn>
        ) : null}
        {s.description ? (
          <div className="lp-sheet__desc">
            <Txt text={s.description} />
          </div>
        ) : null}
        <div className="lp-sheet__vitals">
          <Stat label={t('ui.hud.ac')} value={s.ac} glyph="shield" />
          <Stat label={t('ui.sheet.hp')} value={`${s.hp.current}/${s.hp.max}`} glyph="heart" />
          <Stat label={t('ui.sheet.speed')} value={t('ui.common.meters', { m: s.speed })} glyph="boot" />
          <Stat label={t('ui.sheet.initiative')} value={t.signed(s.initiative)} glyph="bolt" />
          <Stat label={t('ui.sheet.prof')} value={t.signed(s.proficiencyBonus)} glyph="star" tip={profTip} />
          <Stat label={t('ui.sheet.passivePerception')} value={s.passivePerception} glyph="eye" />
        </div>
        {s.spellcasting ? (
          <div className="lp-sheet__casting" {...dcTip}>
            <SectionTitle>{t('ui.sheet.spellcasting')}</SectionTitle>
            <div>
              {t('ui.sheet.saveDc')}: <b className="lp-num">{s.spellcasting.saveDc}</b>
            </div>
            <div>
              {t('ui.sheet.spellAttack')}: <b className="lp-num">{t.signed(s.spellcasting.attackBonus)}</b>
            </div>
            {spellSlots.length > 0 ? (
              <div className="lp-sheet__slots">
                <span className="lp-sheet__slots-label">{t('ui.sheet.slots')}:</span>
                {spellSlots.map((sl) => (
                  <span key={sl.level} className="lp-sheet__slot lp-num">
                    <b>{roman(sl.level)}</b> {sl.current}/{sl.max}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </aside>
      <div className="lp-sheet__col lp-sheet__col--stats">
        <SectionTitle>{t('ui.sheet.abilities')}</SectionTitle>
        <div className="lp-abilities">
          {s.abilities.map((a) => (
            <AbilityBox key={a.ability} a={a} />
          ))}
        </div>
        <SectionTitle>{t('ui.sheet.skills')}</SectionTitle>
        <ul className="lp-skills">
          {s.skills.map((k) => (
            <li key={k.skill} className={`lp-skill rank-${k.rank}`}>
              <span className="lp-skill__rank" title={k.rank ? t(`ui.sheet.rank.${k.rank}`) : undefined} />
              <Keyword tref={{ kind: 'rule', id: `skill.${k.skill}` }}>
                {t(`rules.glossary.skill.${k.skill}.name`)}
              </Keyword>
              <span className="lp-skill__abbr">{t(`ui.sheet.abbr.${k.ability}`)}</span>
              <b className="lp-num">{t.signed(k.bonus)}</b>
            </li>
          ))}
        </ul>
      </div>
      <div className="lp-sheet__col lp-sheet__col--wide">
        {equipment.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.equipment')}</SectionTitle>
            <div className="lp-chips lp-sheet__equip">
              {equipment.map((eq) => (
                <span key={`${eq.slot}-${t(eq.name)}`} className="lp-chip lp-sheet__equip-item">
                  <span className="lp-sheet__equip-slot">{t(`ui.inv.slot.${eq.slot}`)}:</span>{' '}
                  {eq.tooltip ? <Keyword tref={eq.tooltip}>{t(eq.name)}</Keyword> : t(eq.name)}
                </span>
              ))}
            </div>
          </>
        ) : null}
        {attacks.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.actions')}</SectionTitle>
            <div className="lp-chips lp-sheet__actions">
              {attacks.map((a) => (
                <Keyword key={a.id} tref={a.tooltip}>
                  {t(a.name)}
                </Keyword>
              ))}
            </div>
          </>
        ) : null}
        {spells.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.spells')}</SectionTitle>
            <div className="lp-chips lp-sheet__actions">
              {spells.map((a) => (
                <Keyword key={a.id} tref={a.tooltip}>
                  {t(a.name)}
                  {a.spellLevel !== undefined ? (
                    <span className="lp-sheet__spell-lvl">
                      {a.spellLevel === 0 ? ' · 0' : ` · ${roman(a.spellLevel)}`}
                    </span>
                  ) : null}
                </Keyword>
              ))}
            </div>
          </>
        ) : null}
        {features.length > 0 || isParty ? (
          <>
            <SectionTitle>{t('ui.sheet.features')}</SectionTitle>
            <div className="lp-chips">
              {features.length > 0 ? (
                features.map((f) => (
                  <Keyword key={f.id} tref={f.tooltip}>
                    {t(f.name)}
                  </Keyword>
                ))
              ) : (
                <span className="lp-sheet__muted">{t('ui.sheet.nothing')}</span>
              )}
            </div>
          </>
        ) : null}
        {s.masteries.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.masteries')}</SectionTitle>
            <div className="lp-chips">
              {s.masteries.map((m) => (
                <Keyword key={`${m.mastery}-${t(m.weapon)}`} tref={m.tooltip}>
                  {t(m.weapon)} · {t(`rules.glossary.mastery.${m.mastery}.name`)}
                </Keyword>
              ))}
            </div>
          </>
        ) : null}
        <SectionTitle>{t('ui.sheet.proficiencies')}</SectionTitle>
        <dl className="lp-defs">
          <dt>{t('ui.sheet.armor')}</dt>
          <dd>
            {s.proficiencies.armor.length ? s.proficiencies.armor.map((x) => t(x)).join(', ') : t('ui.sheet.nothing')}
          </dd>
          <dt>{t('ui.sheet.weapons')}</dt>
          <dd>{s.proficiencies.weapons.map((x) => t(x)).join(', ') || t('ui.sheet.nothing')}</dd>
          <dt>{t('ui.sheet.saves')}</dt>
          <dd>{s.proficiencies.saves.map((a) => t(`rules.ability.${a}`)).join(', ') || t('ui.sheet.nothing')}</dd>
        </dl>
        {s.defenses.length > 0 || conditionImmunities.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.defenses')}</SectionTitle>
            <div className="lp-chips">
              {s.defenses.map((d) => (
                <Keyword key={`${d.type}-${d.level}`} tref={{ kind: 'rule', id: `damage.${d.type}` }}>
                  {t(`rules.glossary.damage.${d.type}.name`)} · {t(`ui.sheet.defense.${d.level}`)}
                </Keyword>
              ))}
              {conditionImmunities.map((condition) => (
                <Keyword key={`condition-${condition}`} tref={{ kind: 'status', id: condition }}>
                  {t(session.content.statuses[condition]?.name ?? `content.core-srd521.status.${condition}.name`)} ·{' '}
                  {t('ui.sheet.defense.immune')}
                </Keyword>
              ))}
            </div>
          </>
        ) : null}
        {s.statuses.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.statuses')}</SectionTitle>
            <StatusRow chips={s.statuses} max={10} showLabels />
          </>
        ) : null}
        {s.reactions.length > 0 || isParty ? (
          <>
            <SectionTitle>{t('ui.sheet.reactions')}</SectionTitle>
            {isParty ? (
              <ul className="lp-reactions">
                {s.reactions.map((r) => (
                  <li key={r.id}>
                    <Keyword tref={r.tooltip}>{t(r.name)}</Keyword>
                    <PolicySwitch
                      who={s.id}
                      reaction={r.id}
                      policy={r.policy}
                      canAuto={session.content.reactions[r.id]?.usefulness === 'changesOutcome'}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="lp-chips lp-reactions--ro">
                {s.reactions.map((r) => (
                  <Keyword key={r.id} tref={r.tooltip}>
                    {t(r.name)}
                  </Keyword>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

function AbilityBox(props: { a: CharacterSheetVM['abilities'][number] }) {
  const t = useT();
  const a = props.a;
  const tip = useTip({ kind: 'rule', id: `ability.${a.ability}` });
  return (
    <div className={`lp-ability ${a.saveProficient ? 'is-saveprof' : ''}`} {...tip}>
      <span className="lp-ability__abbr">{t(`ui.sheet.abbr.${a.ability}`)}</span>
      <b className="lp-ability__mod lp-num">{t.signed(a.mod)}</b>
      <span className="lp-ability__score lp-num">{a.score}</span>
      <span className="lp-ability__save">
        <i />
        {t('ui.sheet.save', { n: t.signed(a.save) })}
      </span>
    </div>
  );
}

export function CharacterSheet(_: SlotProps) {
  const { setWindows, mobile } = useUi();
  const t = useT();
  const id = useUiState((x) => x.windows.sheet);
  const s = useSessionValue((vm) => (id ? vm.characterSheet(id) : null), undefined, [id]);
  if (!id || !s) return null;
  const isParty = s.isPartyMember !== false;
  const subtitle = sheetSubtitle(s, t);
  const headerActions = isParty ? (
    <PartySwitch current={id} onPick={(next) => setWindows((w) => ({ ...w, sheet: next }))} />
  ) : (
    <span className={`lp-sheet__badge ${s.faction ? `is-${s.faction}` : ''}`} data-sheet-readonly="1">
      <Glyph name="eye" />
      <span>{t('ui.sheet.inspectBadge')}</span>
    </span>
  );
  return (
    <div className="lp-window-wrap lp-window-wrap--sheet">
      <Window
        className="lp-sheet-window"
        title={t(s.name)}
        subtitle={subtitle}
        onClose={() => setWindows((w) => ({ ...w, sheet: undefined }))}
        actions={headerActions}
      >
        {mobile ? <MobileSheet s={s} /> : <Sheet s={s} />}
      </Window>
    </div>
  );
}

function MobileSheet({ s }: { s: CharacterSheetVM }) {
  const t = useT();
  const [page, setPage] = useState<SheetPage>('title');
  return (
    <>
      <div className="lp-seg lp-sheet-pages">
        {SHEET_PAGES.map((key) => (
          <button
            type="button"
            key={key}
            className={`lp-seg__opt ${page === key ? 'is-active' : ''}`}
            aria-pressed={page === key}
            onClick={() => setPage(key)}
          >
            {t(`ui.sheet.${key}`)}
          </button>
        ))}
      </div>
      <Sheet key={`${s.id}-${page}`} s={s} page={page} />
    </>
  );
}
