/**
 * Превью повышения уровня: выбор «Характеристики / Черта», распределение двух очков (не выше 20) и «примерка» —
 * изменившиеся числа в два столбца («Сила 17 → 18 · мод. +3 → +4»).
 */
import { levelChoices } from '@luprodo/game';
import { useEffect, useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Btn, SectionTitle, Window } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { ABILITIES, type Ability } from '../gameTypes';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';

const POINTS = 2;
const CAP = 20;
const mod = (score: number) => Math.floor((score - 10) / 2);

export function LevelUpPreview(_: SlotProps) {
  const { setWindows, send } = useUi();
  const [featId, setFeatId] = useState('');
  const [ability, setAbility] = useState<Ability>();
  const [arcanumId, setArcanumId] = useState('');
  const [invocationId, setInvocationId] = useState('');
  const t = useT();
  const [mode, setMode] = useState<'asi' | 'feat'>('asi');
  const [add, setAdd] = useState<Partial<Record<Ability, number>>>({});
  const id = useUiState((x) => x.windows.levelUp);
  useEffect(() => {
    void id;
    setMode('asi');
    setFeatId('');
    setAbility(undefined);
    setArcanumId('');
    setInvocationId('');
    setAdd({});
  }, [id]);
  const s = useSessionValue((vm) => (id ? vm.characterSheet(id) : null), undefined, [id]);
  const p = useSessionValue((vm) => (id ? vm.portrait(id) : null), undefined, [id]);
  const options = useSessionValue(
    (_, session) => (id ? levelChoices(session.getState(), session.content, id) : undefined),
    undefined,
    [id],
  );
  if (!id || !s || !p) return null;
  const feat = options?.feats.find((f) => f.id === featId) ?? options?.feats[0];
  const featAbility = ability ?? feat?.abilities[0];
  const arcanum = options?.mysticArcanum;
  const selectedArcanum = arcanum?.spells.find((sp) => sp.id === arcanumId) ?? arcanum?.spells[0];
  const selectedInvocation = options?.invocations.find((inv) => inv.id === invocationId) ?? options?.invocations[0];
  const chooseAsi = options?.asi && mode === 'asi';
  const chooseFeat = !chooseAsi && !!options?.feats.length;
  const to = p.levelUp?.level ?? s.level + 1;
  const used = Object.values(add).reduce((n, v) => n + (v ?? 0), 0);
  const left = POINTS - used;
  const bump = (a: Ability, d: number) =>
    setAdd((cur) => {
      const v = (cur[a] ?? 0) + d;
      const score = s.abilities.find((x) => x.ability === a)?.score ?? 0;
      if (v < 0 || score + v > CAP || (d > 0 && left <= 0)) return cur;
      const next = { ...cur };
      if (v) next[a] = v;
      else delete next[a];
      return next;
    });
  const changed = ABILITIES.filter((a) => (add[a] ?? 0) > 0);
  const name = t(s.name);
  return (
    <div className="lp-window-wrap lp-window-wrap--levelup">
      <Window
        className="lp-levelup"
        title={t('ui.levelUp.title')}
        subtitle={`${name} · ${t('ui.levelUp.levels', { from: s.level, to })}`}
        onClose={() => setWindows((w) => ({ ...w, levelUp: undefined }))}
      >
        <div className="lp-levelup__body">
          <aside className="lp-levelup__hero">
            <span className="lp-levelup__portrait lp-portrait-frame">
              <PortraitImg portrait={s.portrait} name={name} />
            </span>
            <div className="lp-levelup__levels">
              <span className="lp-num">{s.level}</span>
              <Glyph name="arrow" />
              <b className="lp-num">{to}</b>
            </div>
            <div className="lp-levelup__class">
              {s.classes.map((c) => (
                <span key={c.classId}>
                  {t(c.name)}
                  {c.subclassName ? ` · ${t(c.subclassName)}` : ''}
                </span>
              ))}
            </div>
          </aside>
          <div className="lp-levelup__main">
            <SectionTitle>{t('ui.levelUp.choice', { level: to })}</SectionTitle>
            {options?.grants.length ? (
              <p className="lp-levelup__hint">{options.grants.map((key) => t(key)).join(' · ')}</p>
            ) : null}
            {options?.asi && options.feats.length > 0 ? (
              <div className="lp-seg lp-levelup__mode">
                <button
                  type="button"
                  className={`lp-seg__opt ${mode === 'asi' ? 'is-active' : ''}`}
                  onClick={() => setMode('asi')}
                >
                  {t('ui.levelUp.asi')}
                </button>
                <button
                  type="button"
                  className={`lp-seg__opt ${mode === 'feat' ? 'is-active' : ''}`}
                  onClick={() => setMode('feat')}
                >
                  {t('ui.levelUp.feat')}
                </button>
              </div>
            ) : null}
            {chooseAsi ? (
              <>
                <p className="lp-levelup__hint">
                  {t('ui.levelUp.asiHint')} · <b>{t('ui.levelUp.points', { n: left })}</b>
                </p>
                <div className="lp-levelup__grid">
                  {s.abilities.map((a) => {
                    const v = add[a.ability] ?? 0;
                    return (
                      <div key={a.ability} className={`lp-levelup__ab ${v > 0 ? 'is-changed' : ''}`}>
                        <span className="lp-levelup__abbr">{t(`ui.sheet.abbr.${a.ability}`)}</span>
                        <span className="lp-num lp-levelup__score">{a.score + v}</span>
                        <span className="lp-levelup__btns">
                          <button
                            type="button"
                            className="lp-btn lp-btn--icon"
                            onClick={() => bump(a.ability, -1)}
                            disabled={v <= 0}
                          >
                            −
                          </button>
                          <button
                            type="button"
                            className="lp-btn lp-btn--icon"
                            onClick={() => bump(a.ability, 1)}
                            disabled={left <= 0 || a.score + v >= CAP}
                          >
                            +
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="lp-levelup__tryon">
                  <span className="lp-levelup__tag">{t('ui.levelUp.tryOn')}</span>
                  {changed.length === 0 ? <span className="lp-levelup__none">—</span> : null}
                  {changed.map((a) => {
                    const row = s.abilities.find((x) => x.ability === a);
                    if (!row) return null;
                    const next = row.score + (add[a] ?? 0);
                    return (
                      <div key={a} className="lp-levelup__change">
                        <span>
                          {t(`rules.ability.${a}`)} <b className="lp-num">{row.score}</b> →{' '}
                          <b className="lp-num">{next}</b>
                        </span>
                        <span>{t('ui.levelUp.mod', { from: t.signed(mod(row.score)), to: t.signed(mod(next)) })}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : chooseFeat && feat ? (
              <>
                <select
                  className="lp-btn"
                  aria-label={t('ui.levelUp.feat')}
                  value={feat.id}
                  onChange={(e) => {
                    setFeatId(e.target.value);
                    setAbility(undefined);
                  }}
                >
                  {options?.feats.map((f) => (
                    <option key={f.id} value={f.id}>
                      {t(f.name)}
                    </option>
                  ))}
                </select>
                <p className="lp-levelup__hint">{t(feat.description)}</p>
                {feat.abilities.length ? (
                  <div className="lp-seg">
                    {feat.abilities.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`lp-seg__opt ${featAbility === a ? 'is-active' : ''}`}
                        onClick={() => setAbility(a)}
                      >
                        {t(`ui.sheet.abbr.${a}`)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}
            {arcanum && selectedArcanum ? (
              <>
                <SectionTitle>{t('ui.levelUp.mysticArcanum', { n: arcanum.circle })}</SectionTitle>
                <select
                  className="lp-btn"
                  aria-label={t('ui.levelUp.mysticArcanum', { n: arcanum.circle })}
                  data-levelup-arcanum={arcanum.circle}
                  value={selectedArcanum.id}
                  onChange={(e) => setArcanumId(e.target.value)}
                >
                  {arcanum.spells.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {t(sp.name)}
                    </option>
                  ))}
                </select>
                <p className="lp-levelup__hint">{t(selectedArcanum.description)}</p>
              </>
            ) : null}
            {options?.invocations.length && selectedInvocation ? (
              <>
                <SectionTitle>{t('ui.levelUp.invocation')}</SectionTitle>
                <select
                  className="lp-btn"
                  aria-label={t('ui.levelUp.invocation')}
                  data-levelup-invocation
                  value={selectedInvocation.id}
                  onChange={(e) => setInvocationId(e.target.value)}
                >
                  {options.invocations.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {t(inv.name)}
                    </option>
                  ))}
                </select>
                <p className="lp-levelup__hint">{t(selectedInvocation.description)}</p>
              </>
            ) : null}
            {options?.auto ? <p className="lp-levelup__note">{t('ui.levelUp.auto')}</p> : null}
            <footer className="lp-levelup__foot">
              {chooseAsi ? (
                <Btn variant="ghost" onClick={() => setAdd({})} disabled={used === 0}>
                  {t('ui.levelUp.reset')}
                </Btn>
              ) : null}
              <Btn
                variant="primary"
                disabled={!options?.canConfirm || (!!chooseAsi && left !== 0)}
                onClick={() => {
                  const mysticArcanumChoice =
                    arcanum && selectedArcanum ? { [arcanum.circle]: selectedArcanum.id } : undefined;
                  const choice = {
                    ...(chooseAsi
                      ? { asiBonuses: add }
                      : chooseFeat && feat
                        ? { featId: feat.id, ...(featAbility ? { featAbility } : {}) }
                        : {}),
                    ...(mysticArcanumChoice ? { mysticArcanum: mysticArcanumChoice } : {}),
                    ...(options?.invocations.length && selectedInvocation
                      ? { invocationIds: [selectedInvocation.id] }
                      : {}),
                  };
                  if (send({ t: 'levelUp', actor: id, choice })) setWindows((w) => ({ ...w, levelUp: undefined }));
                }}
              >
                {t('ui.levelUp.confirm')}
              </Btn>
            </footer>
            {!options?.canConfirm ? <p className="lp-levelup__note">{t('ui.levelUp.previewOnly')}</p> : null}
          </div>
        </div>
      </Window>
    </div>
  );
}
