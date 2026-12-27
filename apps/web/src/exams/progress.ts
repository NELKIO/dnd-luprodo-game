import { type ExamId, type LessonV1, lessons } from './examCatalog';

export const EXAM_KEY = 'luprodo:exams:v1';
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
type Progress = Partial<Record<ExamId, { revision: number; best: 'pass' | 'gold' }>>;

function browserStorage(): StoragePort | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readProgress(storage = browserStorage()): Progress {
  const progress: Progress = {};
  try {
    const data = JSON.parse(storage?.getItem(EXAM_KEY) ?? '{}');
    for (const { id, revision } of lessons) {
      const entry = data?.[id];
      if (entry?.revision === revision && (entry.best === 'pass' || entry.best === 'gold'))
        progress[id] = { revision, best: entry.best };
    }
  } catch {
    return {};
  }
  return progress;
}

export function recordPass(lesson: LessonV1, usedHelp: boolean, storage = browserStorage()) {
  if (!storage) return false;
  const progress = readProgress(storage);
  const { id, revision } = lesson;
  const best = !usedHelp || progress[id]?.best === 'gold' ? 'gold' : 'pass';
  try {
    storage.setItem(EXAM_KEY, JSON.stringify({ ...progress, [id]: { revision, best } }));
    return true;
  } catch {
    return false;
  }
}
