import type { WeatherId } from '@luprodo/rules';
import type { Lang } from '../url';

const ru = {
  bell: 'Третий звонок (захват круга · 3 звонка)',
  bellHint:
    'Удержите круг в центре моста одни к концу раунда. При споре очков нет. После 5 раундов побеждает лидер, при равенстве — ещё один раунд.',
  weather: 'Погода',
  map: 'По карте',
  clear: 'Ясно',
  rain: 'Дождь',
  storm: 'Гроза',
  fog: 'Туман',
  sakura: 'Сакура',
  eclipse: 'Затмение',
  lair: 'Действия логова',
  owner: 'Хозяин',
  needsOwner: 'Нужен противник под управлением ИИ',
  usePreset: 'Выбрать отряд хозяина',
  invalid: 'Недопустимая погода или настройка логова для этого боя.',
  high: 'Выше высокого порога сложности для отряда А',
  xp: 'опыта',
  foes: 'Противники',
};
const en: Record<keyof typeof ru, string> = {
  bell: 'Third Bell (capture the circle · 3 bells)',
  bellHint:
    'Hold the circle alone at round end to score. Contested circles score nothing. Highest score after 5 rounds wins, with one extra round if tied.',
  weather: 'Weather',
  map: 'Map default',
  clear: 'Clear',
  rain: 'Rain',
  storm: 'Storm',
  fog: 'Fog',
  sakura: 'Sakura',
  eclipse: 'Eclipse',
  lair: 'Lair actions',
  owner: 'Owner',
  needsOwner: 'Requires an AI opponent',
  usePreset: 'Select the owner’s squad',
  invalid: 'Invalid weather or lair setting for this battle.',
  high: 'Above the High difficulty threshold for Team A',
  xp: 'XP',
  foes: 'Enemies',
};
export const fieldLoc: Record<Lang, Record<keyof typeof ru | WeatherId, string>> = { ru, en };
