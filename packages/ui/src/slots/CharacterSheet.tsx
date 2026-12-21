/**
 * Лист персонажа (C): портрет, класс и уровень, опыт, характеристики со спасбросками, навыки с владением,
 * боевые числа, заклинания, умения и приёмы оружия (тултипы), владения, защиты, состояния, реакции с тремя
 * режимами (UX-5). Сверху — переключатель персонажа отряда.
 */
import type { CharacterSheetVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { PortraitImg } from '../components/Art';
import { SectionTitle, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { StatusRow } from '../components/Status';
import { useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { Keyword } from '../tooltip/RichText';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { PolicySwitch } from './ReactionPrompt';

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

function Sheet(props: { s: CharacterSheetVM }) {
  const { session } = useUi();
  const t = useT();
  const s = props.s;
  const profTip = useTip({ kind: 'rule', id: 'proficiency' });
  const dcTip = useTip({ kind: 'rule', id: 'spellSaveDc' });
  const xpPct = `${Math.min(100, (s.xp.current / Math.max(1, s.xp.nextLevelAt)) * 100)}%`;
  const fightingStyleIds = new Set<string>([
    'defense',
    'archery',
    'twoWeaponFighting',
    ...(session.content.lists?.fightingStyles?.items ?? []),
    ...(session.content.lists?.rangerStyles?.items ?? []),
  ]);
  const hasConcreteStyle = s.features.some((f) => fightingStyleIds.has(f.id));
  const features = hasConcreteStyle ? s.features.filter((f) => f.id !== 'fightingStyle') : s.features;
  return (
    <div className="lp-sheet">
      <aside className="lp-sheet__hero">
        <div className="lp-sheet__portrait lp-portrait-frame">
          <PortraitImg portrait={s.portrait} name={t(s.name)} />
        </div>
        <div className="lp-sheet__classes">
          {s.classes.map((c) => (
            <div key={c.classId} className="lp-sheet__class">
              <b>{t(c.name)}</b> {c.level}
              {c.subclassName ? <span> · {t(c.subclassName)}</span> : null}
            </div>
          ))}
        </div>
        <div className="lp-xp" style={{ '--xp-pct': xpPct } as CSSProperties}>
          <span className="lp-xp__bar">
            <span className="lp-xp__fill" />
          </span>
          <span className="lp-xp__label">{t('ui.sheet.xp', { current: s.xp.current, next: s.xp.nextLevelAt })}</span>
        </div>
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
          </div>
        ) : null}
      </aside>
      <div className="lp-sheet__col">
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
        <SectionTitle>{t('ui.sheet.features')}</SectionTitle>
        <div className="lp-chips">
          {features.map((f) => (
            <Keyword key={f.id} tref={f.tooltip}>
              {t(f.name)}
            </Keyword>
          ))}
        </div>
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
          <dd>{s.proficiencies.saves.map((a) => t(`rules.ability.${a}`)).join(', ')}</dd>
        </dl>
        {s.defenses.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.defenses')}</SectionTitle>
            <div className="lp-chips">
              {s.defenses.map((d) => (
                <Keyword key={d.type} tref={{ kind: 'rule', id: `damage.${d.type}` }}>
                  {t(`rules.glossary.damage.${d.type}.name`)} · {t(`ui.sheet.defense.${d.level}`)}
                </Keyword>
              ))}
            </div>
          </>
        ) : null}
        {s.statuses.length > 0 ? (
          <>
            <SectionTitle>{t('ui.sheet.statuses')}</SectionTitle>
            <StatusRow chips={s.statuses} max={10} />
          </>
        ) : null}
        <SectionTitle>{t('ui.sheet.reactions')}</SectionTitle>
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
  const { setWindows } = useUi();
  const t = useT();
  const id = useUiState((x) => x.windows.sheet);
  const s = useSessionValue((vm) => (id ? vm.characterSheet(id) : null));
  if (!id || !s) return null;
  const level = t('ui.sheet.level', { n: s.level });
  return (
    <div className="lp-window-wrap lp-window-wrap--sheet">
      <Window
        className="lp-sheet-window"
        title={t(s.name)}
        subtitle={level}
        onClose={() => setWindows((w) => ({ ...w, sheet: undefined }))}
        actions={<PartySwitch current={id} onPick={(next) => setWindows((w) => ({ ...w, sheet: next }))} />}
      >
        <Sheet s={s} />
      </Window>
    </div>
  );
}
