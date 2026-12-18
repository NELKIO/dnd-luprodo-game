/**
 * Пак `original` — собственные записи проекта (лицензия `project`), публичный.
 * Этап 0: служебная метка `notYetActed` — её вешает бой (A5) на всех участников в начале боя и снимает
 * с начала их первого хода; по ней работают «ещё не ходившие» цели (Assassinate).
 */
import { authoring, type ContentPack, ORIGINAL } from '../../src/pack';
import en from './loc.en.json';
import ru from './loc.ru.json';

const A = authoring('original', ORIGINAL);

export const original: ContentPack = {
  id: 'original',
  records: {
    statuses: [
      A.status('notYetActed', {
        icon: 'hourglass',
        endsOn: [{ event: 'turnStart' }],
        visibility: { portrait: false, log: false, overhead: false },
      }),
    ],
  },
  loc: { ru, en },
};
