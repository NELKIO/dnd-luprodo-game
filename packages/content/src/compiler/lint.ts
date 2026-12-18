/**
 * Юридический линтер контента (`docs/research/rules/00_legal_and_sources.md` §8.3, каталог §1 п.4):
 * - стоп-лист торговых марок и имён с риском PI — во всех строках локализации и строковых полях записей;
 * - лицензии записей по пакам (`PACK_LICENSES`): в публичных паках нет `proprietary-internal`.
 * Зависимости паков (`PACK_DEPS`) проверяет `validateBundle` вместе со ссылками.
 */
import type { ContentBundle, PackId } from '@luprodo/rules';
import { PACK_LICENSES } from '../packs';
import { SECTIONS } from '../schemas';
import { contentPath, type Diagnostics, sectionOf } from './diagnostics';

/**
 * Стоп-лист: бренды и мир D&D, имена с PI-риском, чужие вселенные, названия и герои игр Larian.
 * Слова сравниваются целиком без учёта регистра (границы — буквы и цифры Юникода, в том числе кириллица).
 * `*` в конце — русская основа: допускается окончание до двух букв (Бехолдер → Бехолдера, Фаэрун → Фаэруном).
 */
export const TRADEMARK_STOP_LIST: readonly string[] = [
  // Бренды.
  'Dungeons & Dragons',
  'Dungeons and Dragons',
  'D&D',
  'DnD',
  'Wizards of the Coast',
  'Подземелья и драконы',
  'Подземелья и Драконы',
  // Существа и персонажи с PI-риском.
  'Beholder',
  'Mind Flayer',
  'Illithid',
  'Githyanki',
  'Githzerai',
  'Displacer Beast',
  'Mystra',
  'Bigby',
  'Tasha',
  'Mordenkainen',
  'Melf',
  'Elminster',
  'Strahd',
  'Tiamat',
  'Orcus',
  'Hadar',
  'Agathys',
  'Бехолдер*',
  'Злобоглаз*',
  'Иллитид*',
  'Свежевател* разума',
  'Гитьянки',
  'Гитзерай',
  'Мистр*',
  'Бигби',
  'Морденкайнен*',
  'Эльминстер*',
  'Страд* фон Зарович*',
  'Тиамат*',
  'Оркус*',
  'Агатис*',
  // Миры и фракции.
  'Forgotten Realms',
  'Faerûn',
  'Faerun',
  'Waterdeep',
  "Baldur's Gate",
  'Baldurs Gate',
  'Baldur',
  'Eberron',
  'Dragonmark',
  'Siberys',
  'Kalashtar',
  'Warforged',
  'Khoravar',
  'Harpers',
  'Zhentarim',
  "Lords' Alliance",
  'Purple Dragon Knight',
  'Spellfire',
  'Mythal',
  'Забыт* Королевств*',
  'Фаэрун*',
  'Глубоководь*',
  'Врата Балдура',
  'Балдур*',
  'Эберрон*',
  'Арфисты',
  'Жентарим*',
  // Чужие вселенные.
  'Warcraft',
  'Azeroth',
  'Lorwyn',
  'Shadowmoor',
  'Kithkin',
  'Flamekin',
  'Rimekin',
  'Варкрафт*',
  'Азерот*',
  // Студия и герои Baldur's Gate 3.
  'Larian',
  'Astarion',
  'Shadowheart',
  "Lae'zel",
  'Laezel',
  'Karlach',
  'Halsin',
  'Minthara',
  'Jaheira',
  'Gortash',
  'Ketheric',
  'Nautiloid',
  'Ларион',
  'Лариан',
  'Астарион*',
  'Шэдоухарт',
  'Лаэзель',
  'Карлах*',
  'Хальсин*',
  'Минтара',
  'Джахейра',
  'Горташ*',
  'Кетерик*',
  'Наутилоид*',
];

const RU_ENDING = '[а-яё]{0,2}';

function toPattern(s: string): string {
  return s
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]"))
    .join(RU_ENDING);
}

/** Регулярное выражение стоп-листа (слова целиком; апостроф — прямой или типографский). */
export function stopListPattern(words: readonly string[] = TRADEMARK_STOP_LIST): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(toPattern).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

const STOP = stopListPattern();

/** Первое слово стоп-листа в тексте (или `undefined`). */
export function findTrademark(text: string, pattern: RegExp = STOP): string | undefined {
  return pattern.exec(text)?.[0];
}

function walkStrings(v: unknown, field: string, visit: (s: string, field: string) => void): void {
  if (typeof v === 'string') visit(v, field);
  else if (Array.isArray(v))
    v.forEach((x, i) => {
      walkStrings(x, field ? `${field}.${i}` : String(i), visit);
    });
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) walkStrings(x, field ? `${field}.${k}` : k, visit);
  }
}

/** Стоп-лист по строкам локализации и всем строковым полям записей. */
export function lintTrademarks(
  b: ContentBundle,
  d: Diagnostics,
  locOwners: ReadonlyMap<string, PackId>,
  pattern: RegExp = STOP,
): void {
  for (const locale of ['ru', 'en'] as const) {
    for (const [key, text] of Object.entries(b.loc[locale])) {
      const hit = findTrademark(text, pattern) ?? findTrademark(key, pattern);
      if (hit)
        d.error('trademark', `${locOwners.get(key) ?? 'base'}/loc.${locale}/${key}`, `слово из стоп-листа: «${hit}»`);
    }
  }
  for (const section of SECTIONS) {
    for (const [id, rec] of Object.entries(sectionOf(b, section))) {
      walkStrings(rec, '', (s, field) => {
        const hit = findTrademark(s, pattern);
        if (hit)
          d.error('trademark', contentPath(String(rec.pack), section, id, field), `слово из стоп-листа: «${hit}»`);
      });
    }
  }
}

/** Лицензия каждой записи разрешена для её пака. */
export function lintLicenses(b: ContentBundle, d: Diagnostics): void {
  for (const section of SECTIONS) {
    for (const [id, rec] of Object.entries(sectionOf(b, section))) {
      const pack = rec.pack as PackId | undefined;
      if (!pack || typeof rec.license !== 'string') continue;
      const allowed = PACK_LICENSES[pack];
      if (allowed && !allowed.includes(rec.license as never)) {
        d.error(
          'license',
          contentPath(pack, section, id, 'license'),
          `лицензия ${rec.license} не допускается в паке ${pack} (${allowed.join(', ')})`,
        );
      }
    }
  }
}
