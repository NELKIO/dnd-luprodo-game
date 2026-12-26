import type { Lang } from '../url';

const messages = {
  memory: [
    'Только до перезагрузки или закрытия вкладки — скачайте JSON',
    'Only until you reload or close this tab — download JSON',
  ],
  quota: ['Недостаточно памяти браузера — слот не обновлён', 'Browser storage full — slot not updated'],
  quotaAuto: ['Недостаточно памяти браузера — автосейв не обновлён', 'Browser storage full — autosave not updated'],
  last: ['Последняя запись: {time}', 'Last saved: {time}'],
  unavailable: ['Хранилище недоступно — запись не обновлена', 'Storage unavailable — not updated'],
  download: ['Скачать JSON', 'Download JSON'],
  downloadFailed: ['Не удалось скачать JSON', 'Could not download JSON'],
  quotaStorage: ['Недостаточно памяти браузера', 'Browser storage is full'],
  crossChapter: [
    'Это другая глава: {save}. Загрузить её? Текущий прогресс с последней записи будет потерян.',
    'Different chapter: {save}. Load it? Unsaved progress will be lost.',
  ],
  resume: ['Вернуться: {save}', 'Resume: {save}'],
  choose: ['Загрузить сохранение · выбрать слот', 'Load save · choose slot'],
  replay: ['Повторить · тот же сид', 'Replay · same seed'],
  rematch: ['Реванш · новый сид', 'Rematch · new seed'],
  remember: ['Вспомнить караван · расписка Яса', 'Recall the caravan · Yas’s receipt'],
  take: ['Взять расписку Яса в хронику', 'Add Yas’s receipt to the chronicle'],
  taken: ['Расписка Яса в хронике', 'Yas’s receipt is in the chronicle'],
  temporary: ['Только до перезагрузки или закрытия вкладки', 'Only until you reload or close this tab'],
  goal: ['Цель', 'Objective'],
  manifest: ['Достать накладную → отнести Ясу', 'Find the manifest → bring it to Yas'],
  returnManifest: ['Накладная у отряда → отнести Ясу', 'Manifest collected → bring it to Yas'],
  library: ['Библиотека отрядов', 'Squad library'],
  name: ['Название отряда', 'Squad name'],
  saveSquad: ['Сохранить отряд', 'Save squad'],
  loadSquad: ['Загрузить отряд', 'Load squad'],
  deleteSquad: ['Удалить отряд', 'Delete squad'],
  savedSquad: ['В библиотеке: {name}', 'In library: {name}'],
  loadedSquad: ['В строю: {name}', 'Deployed: {name}'],
  replace: ['Заменить отряд «{name}»?', 'Replace squad “{name}”?'],
  remove: ['Удалить отряд «{name}»?', 'Delete squad “{name}”?'],
  missing: [
    'Недоступны: {ids}. Замены из текущего списка.',
    'Unavailable: {ids}. Replacements drawn from the current roster.',
  ],
  changed: ['Уровень из ростера обновлён: {ids}', 'Updated roster level: {ids}'],
  invalidSquad: [
    'Не удалось восстановить отряд. Состав не изменён.',
    'Could not restore the squad. Line-up unchanged.',
  ],
  libraryError: ['Библиотека недоступна. Состав не изменён.', 'Library unavailable. Line-up unchanged.'],
} as const;

export function wt(lang: Lang, key: keyof typeof messages, params: Record<string, string | number> = {}): string {
  return messages[key][lang === 'ru' ? 0 : 1].replace(/\{(\w+)\}/g, (match, name: string) =>
    String(params[name] ?? match),
  );
}
