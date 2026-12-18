/**
 * Разбор `assets/ATTRIBUTION.md` для экрана «Авторы / Credits» (решение леджера: CC-BY требует кредита в титрах).
 * Чистая функция без Node и DOM: её вызывает Vite-плагин `luprodo:credits` при сборке и dev-сервере
 * (виртуальный модуль `virtual:luprodo-credits`), тесты — напрямую.
 *
 * Берутся разделы:
 * - «Обязательные кредиты (CC-BY)» — строки `- название — автор — лицензия — URL` (раздел обязателен, иначе ошибка);
 * - «AI-generated art» — пункты списка как есть;
 * - раздел шрифтов UI-кита — таблица `| Шрифт | Автор | URL | Лицензия | Файлы |` и первый абзац;
 * - таблица паков в начале файла (CC0, атрибуция не обязательна, но показывается).
 */

export interface CreditLine {
  title: string;
  author: string;
  license: string;
  url?: string;
}

export interface CreditsData {
  /** Обязательные кредиты (CC-BY). */
  ccBy: CreditLine[];
  /** Пункты раздела ИИ-арта (markdown без обратных кавычек). */
  ai: string[];
  fonts: CreditLine[];
  fontsNote?: string;
  /** Сторонние паки из таблицы в начале файла. */
  packs: CreditLine[];
  /** Путь источника (для подписи на экране). */
  source: string;
}

interface Section {
  heading: string;
  lines: string[];
}

/** Обратные кавычки и markdown-ссылки `[текст](url)` → текст. */
export const plain = (s: string): string =>
  s
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .trim();

function sections(md: string): Section[] {
  const out: Section[] = [{ heading: '', lines: [] }];
  for (const raw of md.split(/\r?\n/)) {
    const m = /^##\s+(.*)$/.exec(raw);
    if (m) out.push({ heading: (m[1] as string).trim(), lines: [] });
    else (out[out.length - 1] as Section).lines.push(raw);
  }
  return out;
}

const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

const firstUrl = (s: string): string | undefined => /https?:\/\/[^\s·|)]+/.exec(s)?.[0];

/** Первая таблица раздела: строки данных по колонкам «название, Автор, URL, Лицензия». */
function table(lines: string[]): CreditLine[] {
  const rows = lines.filter((l) => l.trim().startsWith('|'));
  const header = rows[0];
  if (!header) return [];
  const head = cells(header).map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iAuthor = col(/автор|author/);
  const iUrl = col(/^url$/);
  const iLicense = col(/лицензия|license/);
  const out: CreditLine[] = [];
  for (const row of rows.slice(1)) {
    const c = cells(row);
    if (c.every((x) => /^:?-{2,}:?$/.test(x))) continue;
    const url = iUrl >= 0 ? firstUrl(c[iUrl] ?? '') : undefined;
    out.push({
      title: plain(c[0] ?? ''),
      author: plain(iAuthor >= 0 ? (c[iAuthor] ?? '') : ''),
      license: plain(iLicense >= 0 ? (c[iLicense] ?? '') : ''),
      ...(url ? { url } : {}),
    });
  }
  return out.filter((r) => r.title);
}

const bullets = (lines: string[]): string[] =>
  lines.filter((l) => /^\s*[-*]\s+/.test(l)).map((l) => plain(l.replace(/^\s*[-*]\s+/, '')));

const MD_LINK = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/;
const BARE_URL = /<?(https?:\/\/[^\s<>]+)>?/;
const SEP = /\s+[—–-]\s+/;

/**
 * Строка раздела CC-BY: `название — автор — лицензия — URL` (разделитель — тире, en-тире или « - »).
 * URL — markdown-ссылка `[текст](url)` (текст остаётся, если это не последняя часть) или голый http(s). Нарушение формата → ошибка:
 * молча деградировать нельзя, это юридически обязательный кредит.
 */
function creditLine(raw: string, source: string): CreditLine {
  const bad = (why: string): never => {
    throw new Error(`${source}: строка CC-BY «${raw}» — ${why} (нужно: название — автор — CC-BY-… — URL)`);
  };
  let text = raw;
  let url: string | undefined;
  const link = MD_LINK.exec(text);
  if (link) {
    url = link[2];
    text = text.replace(MD_LINK, (_m, t: string) => t);
  } else {
    const bare = BARE_URL.exec(text);
    if (bare) {
      url = (bare[1] as string).replace(/[.,;:!?)]+$/, '');
      text = text.replace(BARE_URL, '');
    }
  }
  if (!url) return bad('нет http(s) URL');
  text = text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\s+[—–-])+\s*$/, '')
    .trim();
  const parts = text.split(SEP).map((p) => p.trim());
  // markdown-ссылка вместо названия: «[Title](url) — автор — лицензия»; ссылка в конце: «… — лицензия — [текст](url)»
  if (link && parts.length >= 4 && !/CC-BY/i.test(parts[parts.length - 1] as string)) parts.pop();
  if (parts.length < 3) return bad('нет названия, автора или лицензии');
  if (parts.some((p) => !p)) return bad('пустая часть');
  const license = parts[parts.length - 1] as string;
  if (!/^CC-BY(-|\b)/i.test(license)) return bad(`лицензия «${license}» не CC-BY`);
  return {
    title: parts[0] as string,
    author: parts.slice(1, -1).join(' — '),
    license,
    url,
  };
}

const firstParagraph = (lines: string[]): string | undefined => {
  const p: string[] = [];
  for (const l of lines) {
    const t = l.trim();
    if (!t) {
      if (p.length) break;
      continue;
    }
    if (t.startsWith('|') || t.startsWith('-')) break;
    p.push(t);
  }
  return p.length ? plain(p.join(' ')) : undefined;
};

export function parseAttribution(md: string, source = 'assets/ATTRIBUTION.md'): CreditsData {
  const all = sections(md);
  const find = (re: RegExp) => all.find((s) => re.test(s.heading));
  const ccBy = find(/^Обязательные кредиты \(CC-BY\)$/);
  if (!ccBy) throw new Error(`${source}: нет раздела «Обязательные кредиты (CC-BY)» — титры не собрать`);
  const ccLines = ccBy.lines.filter((l) => /^\s*[-*]\s+/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim());
  if (!ccLines.length) throw new Error(`${source}: раздел «Обязательные кредиты (CC-BY)» пуст — титры не собрать`);
  const ai = find(/^AI-generated art(\s|$)/);
  const fonts = find(/^UI-кит\s.*:\s*шрифты/i);
  const fontsNote = fonts ? firstParagraph(fonts.lines) : undefined;
  return {
    ccBy: ccLines.map((l) => creditLine(l, source)),
    ai: ai ? bullets(ai.lines) : [],
    fonts: fonts ? table(fonts.lines) : [],
    ...(fontsNote ? { fontsNote } : {}),
    packs: table((all[0] as Section).lines),
    source,
  };
}
