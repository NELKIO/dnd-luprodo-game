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

/** `название — автор — лицензия — URL`; если частей меньше — всё в названии. */
function creditLine(s: string): CreditLine {
  const parts = s.split(/\s+—\s+/).map((p) => p.trim());
  if (parts.length < 3) return { title: s, author: '', license: '' };
  const last = parts[parts.length - 1] as string;
  const url = firstUrl(last);
  const body = url ? parts.slice(0, -1) : parts;
  return {
    title: body[0] as string,
    author: body.slice(1, -1).join(' — ') || (body[1] ?? ''),
    license: (body.length >= 3 ? body[body.length - 1] : '') as string,
    ...(url ? { url } : {}),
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
  const ccBy = find(/CC-BY/i);
  if (!ccBy) throw new Error(`${source}: нет раздела «Обязательные кредиты (CC-BY)» — титры не собрать`);
  const ai = find(/AI-generated|ИИ-арт/i);
  const fonts = find(/шрифт|font/i);
  const fontsNote = fonts ? firstParagraph(fonts.lines) : undefined;
  return {
    ccBy: bullets(ccBy.lines).map(creditLine),
    ai: ai ? bullets(ai.lines) : [],
    fonts: fonts ? table(fonts.lines) : [],
    ...(fontsNote ? { fontsNote } : {}),
    packs: table((all[0] as Section).lines),
    source,
  };
}
