import { type FieldVM, fieldView, type GameSession, type WeatherId } from '@luprodo/game';
import { useId, useState } from 'react';
import { useSessionStateValue, useUi } from '../context';
import { type Lang, useT } from '../i18n/useT';
import './fieldHud.css';

const icons: Record<WeatherId, string> = { clear: '☀', rain: '☂', storm: 'ϟ', fog: '≋', sakura: '✿', eclipse: '◐' };
const wetRu =
  'До осушения вода всегда мочит, открытые места — под дождём. На земле: сопротивление огню, уязвимость к молнии.';
const wetEn =
  'Until drained, water is always wet; exposed ground gets wet in rain. Grounded: fire resistance, lightning vulnerability.';
const rules: Record<Lang, Record<WeatherId, [string, string]>> = {
  ru: {
    clear: ['Ясно · без осадков', 'Погода не меняет броски. Неосушенная вода остаётся мокрой.'],
    rain: ['Дождь · мокрые проводят ток', wetRu],
    storm: ['Гроза · разряд на 20', `${wetRu} Разряд на 20 чётного раунда. Выйдите за кольцо.`],
    fog: [
      'Туман · помеха за 9 м',
      'Дальние атаки с помехой, скрытых не обнаружить на расстоянии больше 9 м. Слепое зрение в пределах своего радиуса снимает ограничение.',
    ],
    sakura: [
      'Сакура · 3 временных ОЗ',
      'На 20 живые на поляне получают 3 временных ОЗ, если у них меньше. Обе стороны, только на земле. Контур — следующая поляна.',
    ],
    eclipse: [
      'Затмение · тень защищает',
      'В тени — сопротивление некротическому урону. В столбе света вместо этого — уязвимость к излучению, даже в полёте.',
    ],
  },
  en: {
    clear: ['Clear · no rain', 'Weather does not affect rolls. Undrained water stays wet.'],
    rain: ['Rain · wet conducts lightning', wetEn],
    storm: ['Storm · strike at 20', `${wetEn} Lightning strikes on 20 in even rounds. Leave the ring.`],
    fog: [
      'Fog · disadvantage beyond 9 m',
      'Beyond 9 m, ranged attacks have disadvantage and hidden creatures evade detection. Blindsight negates this within its range.',
    ],
    sakura: [
      'Blossoms · 3 temporary HP',
      'On 20, living grounded creatures in bloom gain 3 temporary HP if they have fewer. Both sides. The outline shows the next grove.',
    ],
    eclipse: [
      'Eclipse · shadow protects',
      'Shadow grants necrotic resistance. In a shaft of light, gain radiant vulnerability instead, even in flight.',
    ],
  },
};

const ability = { str: 'Сил.', dex: 'Ловк.', con: 'Тел.', int: 'Инт.', wis: 'Мдр.', cha: 'Хар.' };
function forecast(s: GameSession, w: FieldVM['warnings'][number], lang: Lang) {
  const ru = lang === 'ru';
  const action = s.content.actions[w.action];
  const save = action?.resolution;
  const damage = action?.outcomes.onSaveFail?.find((effect) => effect.e === 'damage')?.amount;
  const dice = typeof damage === 'object' && 'dice' in damage ? damage.dice : undefined;
  const parts = [
    `${ru ? 'Р' : 'R'}${w.dueRound} · 20`,
    save?.kind === 'save' && typeof save.dc === 'number'
      ? `${ru ? `${ability[save.ability]} СЛ` : `${save.ability.toUpperCase()} DC`} ${save.dc}`
      : undefined,
    'key' in w.counter && w.counter.key === 'ui.field.leaveOrQuench'
      ? ru
        ? 'Выйти за кольцо или охладить печь'
        : 'Leave the ring or quench the furnace'
      : ru
        ? 'Выйти за кольцо'
        : 'Leave the ring',
    dice && `${dice}${action?.outcomes.onSaveSuccess === 'half' ? ' · ½' : ''}`,
  ];
  return { id: w.id, kind: w.kind, text: parts.filter(Boolean).join(' · ') };
}

/** No dependency on a canvas, active camera or presentation history (including after a seek). */
export function FieldHud() {
  const t = useT();
  const { lang } = t;
  const ru = lang === 'ru';
  const { session } = useUi();
  const field = useSessionStateValue((_, session) => fieldView(session));
  const id = useId();
  const [pinned, pin] = useState(false);
  const [hover, setHover] = useState(false);
  if (!field) return null;
  if (
    field.weather === 'clear' &&
    field.warnings.length === 0 &&
    !field.patches.some((patch) => patch.active) &&
    !field.devices.some((device) => device.ok || device.reason === 'outOfRange')
  )
    return null;
  const [title, formula] = rules[lang][field.weather];
  return (
    <section
      className="lp-field-hud lp-frame"
      aria-label={ru ? 'Поле боя' : 'Battlefield'}
      data-weather={field.weather}
    >
      <button
        type="button"
        aria-controls={id}
        aria-expanded={pinned || hover}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHover(true);
        }}
        onPointerLeave={() => setHover(false)}
        onClick={() => {
          setHover(false);
          pin(!pinned);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && (pinned || hover)) {
            e.stopPropagation();
            pin(false);
            setHover(false);
          }
        }}
      >
        <span aria-hidden="true">{icons[field.weather]}</span> {title}{' '}
        <span aria-hidden="true">{pinned || hover ? '▴' : '▾'}</span>
      </button>
      <ul aria-live="polite" aria-atomic="true">
        {field.warnings
          .map((warning) => forecast(session, warning, lang))
          .map((w) => (
            <li key={w.id}>
              <b>{w.kind === 'storm' ? (ru ? 'Гроза' : 'Storm') : ru ? 'Логово' : 'Lair'}</b> · {w.text}
            </li>
          ))}
      </ul>
      <div id={id} hidden={!pinned && !hover}>
        {formula}
        {field.warnings.map((w) => (
          <div key={w.id}>
            {t(w.formula)} · {t.num(w.radius)} {ru ? 'м' : 'm'}
          </div>
        ))}
      </div>
    </section>
  );
}
