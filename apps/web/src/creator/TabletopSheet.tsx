import {
  ATTUNEMENT_LIMIT,
  attunementCount,
  type CharacterDraft,
  MAGIC_ITEM_OPTIONS,
  relicActive,
  selectedRelics,
  spellLevel,
} from '@luprodo/game';
import { Glyph, roman, type Translate } from '@luprodo/ui';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ABILITY_KEYS, appContent, portraitUrl, signed } from '../content';
import { sendSheetRoll, watchDesks } from '../dm/dmChannel';
import { CAPTIONS, type Caption, type PublicRoll } from '../dm/dmTypes';
import { featureName, creatorLabel as label, relicLabel, spellName } from './creatorLabels';
import { catalogOf, MAX_LEVEL } from './draftOps';
import { type SheetAttack, sheetAttacks } from './sheetAttacks';
import {
  adjustHp,
  CONDITIONS,
  type DraftSheet,
  dailyPreparation,
  damage,
  editSheet,
  exhaustionPenalty,
  heal,
  longRest,
  type Pool,
  prepareAfterRest,
  type RollMode,
  readSession,
  resolveConcentration,
  rollCustom,
  rollD20,
  rollDamage,
  type SheetLimits,
  type SheetPreview,
  type SheetSession,
  sessionFor,
  sheetLimits,
  sheetTest,
  shortRest,
  spendHitDie,
  spendRelicCharge,
  toggleCharge,
} from './sheetSession';

interface Props {
  t: Translate;
  draft: CharacterDraft;
  preview: SheetPreview;
  draftSheet: DraftSheet | null;
  onClose(): void;
  onLevel(): void;
  onExport(): void;
  onImport(): void;
  share?: ReactNode;
  onPrepare?(hero: CharacterDraft): boolean;
  children?: ReactNode;
}
interface Tracker {
  t: Translate;
  s: SheetSession;
  set: (s: SheetSession) => void;
  limits: SheetLimits;
}
const formulaMod = (mod: number) => (mod === 0 ? '' : ` ${mod < 0 ? '−' : '+'} ${Math.abs(mod)}`);
function Health({
  t,
  s,
  set,
  limits,
  preview,
  record,
  canPrepare,
}: Tracker & { preview: SheetPreview; record: RecordRoll; canPrepare: boolean }) {
  const [amount, setAmount] = useState('');
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);
  const dc = s.concentrationChecks[0];
  const [outcome, setOutcome] = useState('');
  const advantage = preview.features.some((id) => id === 'warCaster' || id === 'eldritchMind');
  const save = preview.saves.con + exhaustionPenalty(s.exhaustion);
  const hp = t('ui.creator.stat.hp');
  return (
    <section className="tt-card tt-health">
      <div className="cc-line">
        <h3>
          <Glyph name="heart" /> {hp}
        </h3>
        <strong data-sheet-hp>
          {s.currentHp} / {s.maxHp}
        </strong>
      </div>
      <meter min={0} max={s.maxHp} value={s.currentHp} aria-label={hp} />
      <div className="cc-row">
        {[-5, -1, 1, 5].map((n) => (
          <button type="button" className="cc-btn" key={n} onClick={() => set(adjustHp(s, n))}>
            {signed(n)}
          </button>
        ))}
      </div>
      <div className="cc-row">
        <input
          type="number"
          min="0"
          max="999999"
          inputMode="numeric"
          placeholder="0"
          aria-label={t('ui.sheet.amount')}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {(['damage', 'heal'] as const).map((kind) => (
          <button
            type="button"
            className="cc-btn"
            key={kind}
            data-sheet-change={kind}
            disabled={!(Number(amount) > 0)}
            onClick={() => {
              setOutcome('');
              set(kind === 'damage' ? damage(s, Number(amount)) : heal(s, Number(amount)));
              setAmount('');
            }}
          >
            {t(`ui.sheet.${kind}`)}
          </button>
        ))}
      </div>
      <label className="cc-line">
        {t('ui.sheet.temp')}
        <input
          type="number"
          min="0"
          max="999999"
          inputMode="numeric"
          value={s.tempHp}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set({ ...s, tempHp: Math.max(0, Number(e.target.value)) })}
        />
      </label>
      <h3>{t('ui.sheet.death')}</h3>
      {(['successes', 'failures'] as const).map((key) => (
        <div className="cc-line" key={key}>
          {t(`ui.sheet.${key}`)}
          <div className="tt-pips" data-track={key}>
            {[1, 2, 3].map((n) => (
              <button
                type="button"
                key={n}
                aria-label={`${t(`ui.sheet.${key}`)} ${n}`}
                aria-pressed={s[key] >= n}
                onClick={() => set({ ...s, [key]: s[key] === n ? n - 1 : n })}
              >
                {s[key] >= n ? '◆' : '◇'}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label className="cc-check">
        <input
          type="checkbox"
          checked={s.concentrating}
          disabled={!s.currentHp}
          onChange={(e) => {
            setOutcome('');
            set({ ...s, concentrating: e.target.checked, concentration: '', concentrationChecks: [] });
          }}
        />
        {t('ui.sheet.focus')}
      </label>
      {s.concentrating && (
        <input
          aria-label={t('ui.sheet.onSpell')}
          placeholder={t('ui.sheet.onSpell')}
          maxLength={120}
          value={s.concentration}
          onChange={(e) => set({ ...s, concentration: e.target.value })}
        />
      )}
      {dc !== undefined && (
        <div className="tt-focus">
          <strong>
            {t(s.concentration.trim() ? 'ui.sheet.hold' : 'ui.sheet.holdFocus', { spell: s.concentration.trim(), dc })}
          </strong>
          {s.concentrationChecks.length > 1 && (
            <small>{t('ui.sheet.pending', { n: s.concentrationChecks.length })}</small>
          )}
          <div className="cc-row">
            <button
              type="button"
              className="cc-btn cc-btn--gold"
              onClick={() => {
                const r = rollD20(save, advantage ? 'advantage' : 'normal');
                const label = t(r.total < dc ? 'ui.sheet.lost' : 'ui.sheet.held');
                const formula = `${advantage ? '2d20↑' : 'd20'} [${r.dice.join(', ')}]${formulaMod(save)} = ${r.total}`;
                record({ label, formula, roll: { caption: 'save', kept: r.natural, total: r.total } });
                setOutcome(`${label} · ${formula}`);
                set(resolveConcentration(s, r.total));
              }}
            >
              {t('ui.sheet.rollCon')} {signed(save)}
              {advantage && ' ↑'}
            </button>
            <button
              type="button"
              className="cc-btn"
              onClick={() => {
                setOutcome('');
                set(resolveConcentration(s));
              }}
            >
              {t('ui.sheet.checked')}
            </button>
          </div>
        </div>
      )}
      {outcome && <small role="status">{outcome}</small>}
      <button
        className="cc-btn"
        type="button"
        disabled={s.hitDiceSpent === limits.level || s.currentHp === s.maxHp}
        onClick={() => set(spendHitDie(s, limits))}
      >
        {t('ui.sheet.hitDice')} · {limits.level - s.hitDiceSpent}d{limits.hitDie}
        {formulaMod(limits.con)}
      </button>
      <div className="cc-row">
        <button type="button" className="cc-btn" onClick={() => set(shortRest(s, limits))}>
          {t('ui.sheet.short')}
        </button>
        <button
          type="button"
          className="cc-btn"
          aria-pressed={armed}
          onClick={() => {
            if (armed) {
              setOutcome('');
              set(longRest(s, limits, canPrepare));
            }
            setArmed(!armed);
          }}
        >
          {t(armed ? 'ui.sheet.confirm' : 'ui.sheet.long')}
        </button>
      </div>
    </section>
  );
}

function Resources({ t, s, set, limits, preview }: Tracker & { preview: SheetPreview }) {
  const content = appContent();
  const renderPool = (pool: Pool) => {
    const { id, max, circle } = pool;
    const used = s.spent[id] ?? [];
    const arc = ([6, 7, 8, 9] as const).find((c) => id === `mysticArcanum${c}`);
    const spell = arc && preview.mysticArcanum?.[arc];
    const label = id.startsWith('signature:')
      ? `${spellName(t, id.slice(10))} · III · ${t.lang === 'ru' ? '1/КО' : '1/SR'}`
      : circle
        ? t('ui.creator.circle', { n: roman(circle) })
        : t(content.resources[id]?.name ?? content.features[id]?.name ?? id);
    const toggle = (index: number) => set(toggleCharge(s, pool, index));
    return (
      <div key={id} className="cc-line tt-pool" data-sheet-pool={id}>
        <span>
          {label}
          {spell && <small>{spellName(t, spell)}</small>}
        </span>
        {max <= 6 ? (
          <div className="tt-pips">
            {Array.from({ length: max }, (_, i) => i).map((i) => (
              <button
                type="button"
                key={i}
                aria-label={`${label} · ${i + 1}`}
                aria-pressed={!used.includes(i)}
                onClick={() => toggle(i)}
              >
                {used.includes(i) ? '◇' : '◆'}
              </button>
            ))}
          </div>
        ) : (
          <div className="tt-pips">
            <button
              type="button"
              aria-label={`− ${label}`}
              disabled={used.length === max}
              onClick={() => toggle(Array.from({ length: max }, (_, i) => i).find((i) => !used.includes(i)) ?? max)}
            >
              −
            </button>
            <b>
              {max - used.length}/{max}
            </b>
            <button
              type="button"
              aria-label={`+ ${label}`}
              disabled={!used.length}
              onClick={() => toggle(used.at(-1) ?? -1)}
            >
              +
            </button>
          </div>
        )}
      </div>
    );
  };
  const slots = limits.pools.filter((p) => p.circle);
  const resources = limits.pools.filter((p) => !p.circle && !p.relic);
  return resources.length || slots.length ? (
    <section className="tt-card" id="tt-ui.sheet.resources">
      {slots.length > 0 && (
        <>
          <h3>{t('ui.sheet.slots')}</h3>
          {slots.map(renderPool)}
        </>
      )}
      {limits.spellMastery && (
        <div data-sheet-spell-mastery>
          <h3>{label(t, 'spellMastery')}</h3>
          {Object.entries(limits.spellMastery).map(([circle, id]) => (
            <div className="cc-line" key={circle}>
              {roman(Number(circle))} · {spellName(t, id)} · ∞
            </div>
          ))}
        </div>
      )}
      {!!preview.signatureSpells?.length && (
        <div data-sheet-signatures>
          <h3>{t('ui.creator.field.signatureSpells')}</h3>
          {resources.filter((p) => p.id.startsWith('signature:')).map(renderPool)}
        </div>
      )}
      {resources.length > 0 && (
        <>
          <h3>{t('ui.sheet.resources')}</h3>
          {resources.filter((p) => !p.id.startsWith('signature:')).map(renderPool)}
        </>
      )}
    </section>
  ) : null;
}

function Relics({ t, s, set, limits, draft }: Tracker & Pick<Props, 'draft'>) {
  const items = selectedRelics(draft.magicItems);
  return (
    <section className="tt-card tt-relics" id="tt-relics">
      <h3>
        <Glyph name="amulet" /> {label(t, 'attuned')} ({attunementCount(draft.magicItems)}/{ATTUNEMENT_LIMIT})
      </h3>
      {!items.length && <small>{label(t, 'empty')}</small>}
      {items.map((item) => {
        const { name, effect } = relicLabel(t, item);
        const pool = limits.pools.find((p) => p.relic?.id === item.id);
        const used = pool ? (s.spent[pool.id] ?? []) : [];
        const noSlot =
          item.id === 'pearlOfPower' && !limits.pools.some((p) => p.circle && p.circle <= 3 && s.spent[p.id]?.length);
        return (
          <div key={item.id} className="tt-relic" data-sheet-relic={item.id}>
            <div className="cc-line">
              <b>
                {item.attunement && '◆ '}
                {name}
              </b>
              {pool && (
                <strong>
                  {pool.max - used.length}/{pool.max}
                </strong>
              )}
            </div>
            <small>
              {label(t, item.rarity)} · {relicActive(item, draft, appContent()) ? effect : label(t, 'dormant')}
            </small>
            {pool && (
              <div className="cc-row">
                <button
                  type="button"
                  className="cc-btn"
                  disabled={used.length === pool.max || noSlot}
                  onClick={() => set(spendRelicCharge(s, pool, limits))}
                >
                  {label(t, 'use')}
                </button>
                <button
                  type="button"
                  className="cc-btn"
                  disabled={!used.length}
                  aria-label={`${label(t, 'refill')} · ${name}`}
                  title={label(t, 'refill')}
                  onClick={() => set(toggleCharge(s, pool, used.at(-1) ?? -1))}
                >
                  +1
                </button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function Preparation({
  t,
  s,
  set,
  draft,
  prep,
  onPrepare,
}: Tracker & Pick<Props, 'draft' | 'onPrepare'> & { prep: NonNullable<ReturnType<typeof dailyPreparation>> }) {
  const [picked, setPicked] = useState(prep.selected);
  const finish = (apply: boolean) => {
    if (apply) {
      const next = prepareAfterRest(appContent(), draft, s, picked);
      if (!next || !onPrepare?.(next)) return;
    }
    set({ ...s, preparing: false });
  };
  return (
    <section className="tt-card tt-prepare" data-sheet-prepare>
      <h3>
        {label(t, 'prepare')} · {picked.length}/{prep.limit}
      </h3>
      <small>{label(t, 'swapHint')}</small>
      <div className="tt-chips">
        {prep.options.map((id) => {
          const active = picked.includes(id);
          return (
            <button
              type="button"
              className="cc-btn"
              key={id}
              aria-pressed={active}
              disabled={!active && picked.length >= prep.limit}
              onClick={() => setPicked(active ? picked.filter((v) => v !== id) : [...picked, id])}
            >
              {roman(spellLevel(appContent(), id) ?? 1)} · {spellName(t, id)}
            </button>
          );
        })}
      </div>
      <div className="cc-row">
        <button type="button" className="cc-btn cc-btn--gold" onClick={() => finish(true)}>
          {label(t, 'done')}
        </button>
        <button type="button" className="cc-btn" onClick={() => finish(false)}>
          {label(t, 'cancel')}
        </button>
      </div>
    </section>
  );
}

function Conditions({ s, t, set }: Tracker) {
  const content = appContent();
  return (
    <section className="tt-card tt-conditions" id="tt-ui.sheet.conditions">
      <div className="cc-line">
        <h3>
          <Glyph name="sparkles" /> {t('ui.sheet.conditions')}
        </h3>
        <button
          type="button"
          className="cc-btn"
          aria-pressed={s.inspiration}
          onClick={() => set({ ...s, inspiration: !s.inspiration })}
        >
          {s.inspiration ? '★' : '☆'} {t('ui.sheet.inspiration')}
        </button>
      </div>
      <div className="tt-chips">
        {CONDITIONS.map((id) => {
          const active = s.conditions.includes(id);
          return (
            <button
              type="button"
              key={id}
              className="cc-btn"
              aria-pressed={active}
              onClick={() =>
                set({ ...s, conditions: active ? s.conditions.filter((c) => c !== id) : [...s.conditions, id] })
              }
            >
              {t(content.statuses[id]?.name ?? id)}
            </button>
          );
        })}
      </div>
      <div className="cc-line">
        <b>
          {t('ui.sheet.exhaustion')} · {s.exhaustion}
        </b>
        <strong>{s.exhaustion === 6 ? t('ui.sheet.dead') : `d20 ${signed(exhaustionPenalty(s.exhaustion))}`}</strong>
      </div>
      <div className="cc-row">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <button
            type="button"
            key={n}
            className="cc-btn"
            aria-label={`${t('ui.sheet.exhaustion')} ${n}`}
            aria-pressed={s.exhaustion === n}
            onClick={() => set({ ...s, exhaustion: n })}
          >
            {n}
          </button>
        ))}
      </div>
    </section>
  );
}

interface HistoryEntry {
  id: number;
  roll?: PublicRoll;
  label: string;
  formula: string;
  tone?: 'crit' | 'miss' | undefined;
  damage?: string | undefined;
}
type RecordRoll = (entry: Omit<HistoryEntry, 'id'>) => void;
function Dice({
  t,
  draft,
  preview,
  exhaustion,
  history,
  record,
}: Pick<Props, 't' | 'draft' | 'preview'> & { exhaustion: number; history: HistoryEntry[]; record: RecordRoll }) {
  const [desks, setDesks] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const desk = desks.length === 1 ? desks[0] : desks.find((id) => id === target);
  useEffect(() => watchDesks(setDesks), []);
  const [expr, setExpr] = useState('8d6+5');
  const [badDice, setBadDice] = useState(false);
  const penalty = exhaustionPenalty(exhaustion);
  const content = appContent();
  const attacks = useMemo(() => sheetAttacks(content, draft, preview), [content, draft, preview]);
  const [mode, setMode] = useState<RollMode>('normal');
  const custom = (expression: string) => {
    const r = rollCustom(expression);
    setBadDice(!r);
    if (!r) return;
    const kept = r.dice[0];
    record({
      label: r.expr,
      formula: `[${r.dice.join(', ')}] = ${r.total}`,
      ...(kept && /^1?d20(?:\s*[+-]\s*\d+)*$/.test(r.expr)
        ? { roll: { caption: 'check' as const, kept, total: r.total } }
        : {}),
    });
  };
  const roll = (label: string, base: number, id: string, attack?: SheetAttack) => {
    const r = sheetTest(base, exhaustion, mode);
    const d = attack?.dice && !r.fumble ? rollDamage(attack.dice, attack.mod, r.critical) : null;
    const ability = CAPTIONS.find((key) => id === `abilities-${key}`);
    const caption: Caption =
      attack || id === 'spellAttack'
        ? 'attack'
        : id.startsWith('saves-')
          ? 'save'
          : id === 'initiative'
            ? 'initiative'
            : (ability ?? 'check');
    record({
      roll: { caption, kept: r.natural, total: r.total },
      label,
      tone: r.critical ? 'crit' : r.fumble ? 'miss' : undefined,
      formula: r.formula,
      damage: d
        ? `${t('ui.sheet.damage')} · ${d.formula ? `${d.formula} [${d.dice.join(', ')}]${formulaMod(d.mod)} = ` : ''}${d.total}`
        : undefined,
    });
  };
  const result = (entry: HistoryEntry) => (
    <div key={entry.id} className="tt-result" data-tone={entry.tone}>
      <b>{entry.label}</b> {entry.formula}
      {entry.damage && <small>{entry.damage}</small>}
      {entry.roll && desk && (
        <button
          className="cc-btn"
          type="button"
          onClick={() => {
            if (entry.roll) sendSheetRoll(desk, entry.roll);
          }}
        >
          {t('ui.dm.project')}
        </button>
      )}
    </div>
  );
  const button = (label: string, mod: number, id: string, attack?: SheetAttack, title = label) => (
    <button type="button" key={id} className="cc-btn" data-sheet-roll={id} onClick={() => roll(title, mod, id, attack)}>
      <span>
        {label}
        {attack?.dice && (
          <small>
            {attack.dice}
            {formulaMod(attack.mod)}
          </small>
        )}
      </span>
      <b>{signed(mod + penalty)}</b>
    </button>
  );
  return (
    <section className="tt-card tt-dice" id="tt-ui.sheet.custom">
      <div className="tt-tray">
        <h3>
          <Glyph name="d20" /> {t('ui.sheet.custom')}
        </h3>
        <div className="cc-row">
          {(['normal', 'advantage', 'disadvantage'] as const).map((m) => (
            <button className="cc-btn" type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {t(`ui.sheet.${m}`)}
              <small>{m === 'normal' ? 'd20' : m === 'advantage' ? '2d20↑' : '2d20↓'}</small>
            </button>
          ))}
        </div>
        {desks.length > 1 && (
          <select aria-label={t('ui.dm.title')} value={desk ?? ''} onChange={(e) => setTarget(e.target.value)}>
            <option value="">{t('ui.dm.choose')}</option>
            {desks.map((id) => (
              <option key={id} value={id}>
                {id.slice(0, 5)}
              </option>
            ))}
          </select>
        )}
        <div role="status">
          {history[0] ? result(history[0]) : <div className="tt-result">{t('ui.sheet.roll')}</div>}
        </div>
      </div>
      <form
        className="tt-custom"
        onSubmit={(e) => {
          e.preventDefault();
          custom(expr);
        }}
      >
        <div className="cc-row">
          {[4, 6, 8, 10, 12, 20, 100].map((n) => (
            <button className="cc-btn" type="button" key={n} onClick={() => custom(`d${n}`)}>
              d{n}
            </button>
          ))}
        </div>
        <div className="cc-row">
          <input
            aria-label={t('ui.sheet.custom')}
            maxLength={48}
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
          />
          <button type="submit" className="cc-btn">
            {t('ui.sheet.throw')}
          </button>
        </div>
        {badDice && <small role="alert">{t('ui.sheet.badDice')}</small>}
      </form>
      {history.length > 0 && (
        <details>
          <summary>
            {t('ui.sheet.history')} · {history.length}
          </summary>
          {history.map(result)}
        </details>
      )}
      <div className="tt-grid">
        {button(t('ui.creator.stat.init'), preview.initiative, 'initiative')}
        {preview.spellAttack !== undefined && button(t('ui.creator.spellAttack'), preview.spellAttack, 'spellAttack')}
      </div>
      {(['abilities', 'saves'] as const).map((key) => (
        <div key={key}>
          <h3>{t(`ui.creator.${key}`)}</h3>
          <div className="tt-grid tt-abilities">
            {ABILITY_KEYS.map((a) =>
              button(
                `${t(`ui.creator.ab.${a}`)}${key === 'abilities' ? ` ${preview.abilities[a]}` : ''}`,
                key === 'abilities' ? preview.mods[a] : preview.saves[a],
                `${key}-${a}`,
                undefined,
                `${t(`ui.creator.${key}`)} · ${t(`ui.creator.ab.${a}`)}`,
              ),
            )}
          </div>
        </div>
      ))}
      <h3>{t('ui.sheet.attacks')}</h3>
      <div className="tt-grid">
        {attacks.map((a) => {
          const relic = MAGIC_ITEM_OPTIONS.find((item) => item.id === a.relic);
          return button(relic ? `${t(a.name)} · ${relicLabel(t, relic).name}` : t(a.name), a.bonus, a.id, a);
        })}
      </div>
      <h3>{t('ui.creator.skills')}</h3>
      <div className="tt-grid">
        {catalogOf(content).skills.map((id) => button(t(`rules.glossary.skill.${id}.name`), preview.skills[id], id))}
      </div>
    </section>
  );
}

export function TabletopSheet({
  t,
  draft,
  preview,
  draftSheet,
  onClose,
  onLevel,
  onExport,
  onImport,
  onPrepare,
  share,
  children,
}: Props) {
  const content = appContent();
  const limits = useMemo(() => sheetLimits(content, draft, preview), [content, draft, preview]);
  const prep = useMemo(() => dailyPreparation(content, draft), [content, draft]);
  const [raw, setRaw] = useState(() => readSession(draft.id));
  const [stored, setStored] = useState(true);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const seq = useRef(0);
  const record: RecordRoll = (entry) => {
    const item = { ...entry, id: ++seq.current };
    setHistory((h) => [item, ...h].slice(0, 8));
  };
  const source = draftSheet?.value ?? raw;
  const s = useMemo(() => sessionFor(limits, source), [limits, source]);
  // Opening or re-normalizing a sheet is read-only. Only actual play edits have a destination.
  const tracker = {
    s,
    limits,
    t,
    set: (v: SheetSession) => {
      const next = editSheet(draft.id, limits, v, draftSheet);
      if (!draftSheet) {
        setRaw(next.session);
        setStored(next.stored);
      }
    },
  };
  return (
    <article className="tt" aria-label={t('ui.creator.sheet')} data-tabletop>
      <header className="cc-line tt-head">
        <img src={portraitUrl(draft.appearance.portraitId)} alt="" />
        <div>
          <h2>{draft.name}</h2>
          {preview.epicBoonIds?.map((id) => (
            <span className="cc-tag cc-tag--gold" key={id} data-sheet-boon={id}>
              ✦ {featureName(t, id)}
            </span>
          ))}
          <small>
            {t(content.classes[draft.classId]?.name ?? draft.classId)} ·{' '}
            {t('ui.creator.levelShort', { level: draft.level })} · {t('ui.creator.stat.ac')} {preview.ac} ·{' '}
            {t('ui.creator.stat.pb')} {signed(preview.proficiencyBonus)}
            {preview.spellDc !== undefined && ` · ${t('ui.creator.spellDc')} ${preview.spellDc}`}
          </small>
        </div>
        <a className="cc-btn cc-dm" target="_blank" rel="noopener" href={`?page=dm&lang=${t.lang}`}>
          {t('ui.dm.title')}
        </a>
        <button type="button" className="cc-btn" onClick={() => window.print()}>
          {t('ui.sheet.print')}
        </button>
        <button
          type="button"
          className="cc-btn cc-btn--gold"
          disabled={draft.level >= MAX_LEVEL}
          onClick={onLevel}
          data-sheet-level
        >
          {t('ui.level.title')}
        </button>
        <button type="button" className="cc-btn cc-sheet-toggle" aria-expanded="true" onClick={onClose}>
          ← {t('ui.creator.editor')}
        </button>
      </header>
      <nav className="tt-jump" aria-label={t('ui.creator.jump')}>
        {[
          ['tt-ui.creator.stat.hp', t('ui.creator.stat.hp')],
          ['tt-ui.sheet.conditions', t('ui.sheet.conditions')],
          ...(limits.pools.some((p) => !p.relic || p.circle)
            ? ([['tt-ui.sheet.resources', t('ui.sheet.resources')]] as const)
            : []),
          ['tt-relics', label(t, 'attuned')],
          ['tt-ui.sheet.custom', t('ui.sheet.custom')],
          ['tt-ui.sheet.notes', t('ui.sheet.notes')],
          ['cc-sheet', t('ui.creator.sheet')],
        ].map(([id, title]) => (
          <button
            type="button"
            className="cc-btn"
            key={id}
            onClick={() => id && document.getElementById(id)?.scrollIntoView({ block: 'start' })}
          >
            {title}
          </button>
        ))}
      </nav>
      <div className="tt-layout">
        <div id="tt-ui.creator.stat.hp">
          <Health {...tracker} record={record} preview={preview} canPrepare={!!prep && !!onPrepare} />
          {s.preparing && prep && onPrepare && (
            <Preparation
              key={`${draft.classId}:${draft.level}:${prep.options.join(',')}`}
              {...tracker}
              draft={draft}
              prep={prep}
              onPrepare={onPrepare}
            />
          )}
          <Relics {...tracker} draft={draft} />
          <Conditions {...tracker} />
          <Resources {...tracker} preview={preview} />
        </div>
        <Dice t={t} draft={draft} preview={preview} exhaustion={s.exhaustion} history={history} record={record} />
        <div>
          <section className="tt-card" id="tt-ui.sheet.notes">
            <h3>
              <Glyph name="bag" /> {t('ui.sheet.inventory')}
            </h3>
            <div className="cc-row tt-coins">
              {(['gold', 'silver', 'copper'] as const).map((key) => (
                <label key={key}>
                  {key === 'gold' ? t('ui.sheet.gold') : label(t, key)}
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="999999999"
                    value={s[key] ?? 0}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => tracker.set({ ...s, [key]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <textarea
              aria-label={t('ui.sheet.inventory')}
              rows={4}
              maxLength={20000}
              value={s.inventory}
              onChange={(e) => tracker.set({ ...s, inventory: e.target.value })}
            />
            <label>
              {t('ui.sheet.notes')}
              <textarea
                rows={7}
                maxLength={20000}
                value={s.notes}
                onChange={(e) => tracker.set({ ...s, notes: e.target.value })}
              />
            </label>
            <div className="tt-print">
              {t('ui.sheet.gold')}: {s.gold} · {label(t, 'silver')}: {s.silver} · {label(t, 'copper')}: {s.copper}
              <p>{s.inventory}</p>
              <h3>{t('ui.sheet.notes')}</h3>
              <p>{s.notes}</p>
            </div>
            {draft.notes && (
              <div className="tt-print tt-build-notes">
                <h3>{label(t, 'publicNotes')}</h3>
                <p>{draft.notes}</p>
              </div>
            )}
            <small role="status">
              {t(draftSheet ? 'ui.sheet.preview' : stored ? 'ui.sheet.autosave' : 'ui.sheet.volatile')}
            </small>
            {share}
            <div className="cc-row">
              <button className="cc-btn" type="button" onClick={onExport} data-sheet-export>
                {t('ui.creator.export')}
              </button>
              <button className="cc-btn" type="button" onClick={onImport} data-sheet-import>
                {t('ui.creator.import')}
              </button>
            </div>
          </section>
          {children}
        </div>
      </div>
    </article>
  );
}
