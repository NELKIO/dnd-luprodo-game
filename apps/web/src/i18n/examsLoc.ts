import type { ExamId } from '../exams/examCatalog';
import type { Lang } from '../url';

interface Ticket {
  title: string;
  skill: string;
  level: string;
  note: string;
  objective: string;
  rule: string;
  position: string;
  solutions: [string, string];
}

const ru = {
  title: 'Экзамены Академии',
  board: 'Доска экзаменов',
  academy: 'Академия Лупродо',
  home: 'В главное меню',
  intro: 'Один ход. Несколько решений. Мастер оценивает результат, а не порядок действий.',
  isolation: 'Учебные бои не меняют сохранения кампании.',
  ticket: 'Билет',
  enter: 'Сдать экзамен',
  passed: 'Сдано',
  gold: 'Без подсказок',
  untried: 'Не сдано',
  stale: 'Билет недоступен: позиция несовместима с этой версией правил.',
  hint: 'Подсказка',
  rule: 'Правило',
  position: 'Позиция',
  review: 'Показать разбор',
  examples: 'Два варианта решения',
  cost: 'Подсказки и разбор снимают золотую печать только в этой попытке.',
  reset: 'Сбросить ход',
  instant: 'Мгновенный сброс к старту',
  next: 'Следующий экзамен',
  retry: 'Пересдать',
  perfect: 'Сдано на отлично!',
  success: 'Экзамен сдан!',
  failure: 'Нужна пересдача',
  turn: 'Завершите ход для проверки',
  response: 'Ответный ход · удержите концентрацию',
  loading: 'Готовим зал испытаний…',
  renderError: 'Не удалось открыть зал. Повторить',
  storageError: 'Не удалось сохранить результат в браузере.',
  close: 'Закрыть',
  tools: 'Инструменты',
  student: 'Ученик',
  red1: 'Громила',
  red2: 'Капитан',
  protect: 'Ученик: 0 урона',
  heal: 'Исцелить ученика',
  circle: 'В круге',
  avoidOA: 'Без атак по возможности',
  maintain: 'Сохранить Благословение',
  hurt: (n: number) => `Ученик получил ${n} урона`,
  untouched: (name: string) => `${name} не получил урона`,
  missedCircle: 'Герой вне контрольного круга',
  provoked: 'Сработала атака по возможности',
  broken: 'Исходная концентрация была прервана',
  noHeal: 'Ученик не получил исцеления',
  tickets: {
    'no-friendly-fire': {
      title: 'Не задень своего',
      level: 'Базовый',
      skill: 'Область и выбор целей',
      note: '«Капитан просил обезвредить двоих. Я просил спасти ученика. Это разные задачи».',
      objective:
        'Нанесите каждому врагу хотя бы 1 единицу урона. Не заденьте ученика. Урон по временным хитам тоже считается.',
      rule: 'Взрыв задевает всех в области. У заклинаний с несколькими снарядами цели можно выбирать по отдельности.',
      position:
        'Ученик ближе к вам, чем оба противника. За ними пустая кафедра: смотрите на край области, а не только на центр.',
      solutions: [
        '«Волшебная стрела» I: два дротика в громилу, один в капитана.',
        '«Огненный шар»: цельтесь между врагами, но примерно на 5 м дальше них, на верхнюю ступень кафедры.',
      ],
    },
    'clean-escape': {
      title: 'Выход без провокаций',
      level: 'Средний',
      skill: 'Досягаемость и движение',
      note: '«На рассвете стража клянётся, что ты не проходил через ворота. Вот это я называю хорошим побегом».',
      objective:
        'Завершите ход в золотом круге радиусом 1,5 м. Не провоцируйте атаки по возможности: даже промах считается.',
      rule: 'Опасен выход из досягаемости. Скорость не спасает от реакции, но телепортация не считается шагом.',
      position:
        'Круг у ворот в 6,5 м. Вы уже в досягаемости обоих стражей. Сначала подготовьте выход, затем двигайтесь.',
      solutions: [
        'Подтвердите «Отход» и пройдите в круг обычным шагом.',
        'Примените «Туманный шаг», выбрав свободную точку внутри круга.',
      ],
    },
    'hold-the-weave': {
      title: 'Не урони заклинание',
      level: 'Сложный',
      skill: 'Концентрация и помощь',
      note: '«Ученик держит строй, пока ты держишь нить. Залечи рану, но не отпускай нить ни на миг».',
      objective: 'Исцелите ученика и непрерывно держите исходное Благословение до начала своего следующего хода.',
      rule: 'Второе заклинание с концентрацией прекращает первое, даже если цель устоит. Урон может вызвать спасбросок Телосложения.',
      position:
        'Ученик рядом и уже ранен. Маг на кафедре сможет ответить. Лечение бонусным действием оставит основное на защиту.',
      solutions: [
        'Наложите «Лечащее слово» на ученика и подтвердите «Уклонение».',
        'Используйте «Божественную искру» → «Исцелить» на ученике. Ячейку тратить не нужно.',
      ],
    },
  } satisfies Record<ExamId, Ticket>,
};

const en: typeof ru = {
  title: 'Academy Exams',
  board: 'Exam Board',
  academy: 'Luprodo Academy',
  home: 'Main menu',
  intro: 'One turn. Many solutions. The examiner judges the outcome, not the sequence of actions.',
  isolation: 'Training battles never change your campaign saves.',
  ticket: 'Ticket',
  enter: 'Take exam',
  passed: 'Passed',
  gold: 'No hints',
  untried: 'Not passed',
  stale: 'Ticket unavailable: this position is incompatible with the current rules.',
  hint: 'Hint',
  rule: 'Rule',
  position: 'Position',
  review: 'Show solutions',
  examples: 'Two possible solutions',
  cost: 'Hints and solutions cost the gold seal for this attempt only.',
  reset: 'Reset turn',
  instant: 'Reset to start instantly',
  next: 'Next exam',
  retry: 'Retake',
  perfect: 'Passed with honours!',
  success: 'Exam passed!',
  failure: 'Try again',
  turn: 'End your turn to submit',
  response: 'Return fire · maintain concentration',
  loading: 'Preparing the hall…',
  renderError: 'Could not open the hall. Retry',
  storageError: 'Could not save your result in this browser.',
  close: 'Close',
  tools: 'Tools',
  student: 'Apprentice',
  red1: 'Bruiser',
  red2: 'Captain',
  protect: 'Apprentice: 0 damage',
  heal: 'Heal the apprentice',
  circle: 'Inside circle',
  avoidOA: 'No opportunity attacks',
  maintain: 'Maintain Bless',
  hurt: (n) => `The apprentice took ${n} damage`,
  untouched: (name) => `${name} took no damage`,
  missedCircle: 'You are outside the extraction circle',
  provoked: 'An opportunity attack triggered',
  broken: 'Original concentration was broken',
  noHeal: 'The apprentice received no healing',
  tickets: {
    'no-friendly-fire': {
      title: 'No Friendly Fire',
      level: 'Basic',
      skill: 'Areas and targets',
      note: '“The captain asked you to take down two foes. I asked you to save the apprentice. Those are different orders.”',
      objective: 'Deal at least 1 damage to each enemy and none to the apprentice. Temporary HP count too.',
      rule: 'Everyone in the blast can be hit. Spells with several missiles let you pick individual targets.',
      position:
        'Both enemies stand beyond the apprentice, with an empty dais behind them. Watch the edge of the area, not just its centre.',
      solutions: [
        'Magic Missile I: send two darts at the bruiser and one at the captain.',
        'Centre Fireball between the enemies but about 5 m beyond them, on the top tier of the dais.',
      ],
    },
    'clean-escape': {
      title: 'Clean Escape',
      level: 'Intermediate',
      skill: 'Reach and movement',
      note: '“At dawn the guards will swear you never passed through the gate. That’s what I call a good escape.”',
      objective: 'End your turn in the gold circle (radius 1.5 m). Trigger no opportunity attacks, even misses.',
      rule: 'Leaving reach is dangerous. Speed will not prevent a reaction, but teleportation is not a step.',
      position:
        'The circle is 6.5 m away by the gate. Both guards can already reach you. Prepare your exit before moving.',
      solutions: ['Confirm Disengage and walk into the circle.', 'Cast Misty Step on clear ground inside the circle.'],
    },
    'hold-the-weave': {
      title: 'Hold the Weave',
      level: 'Advanced',
      skill: 'Concentration and support',
      note: '“The apprentice holds the line as long as you hold the thread. Mend the wound without letting go.”',
      objective:
        'Heal the apprentice and maintain the original Bless without interruption until your next turn begins.',
      rule: 'A new concentration spell ends the old one even if the target resists. Damage can force a Constitution save.',
      position:
        'The wounded apprentice is nearby. The mage by the dais can return fire. A bonus action heal leaves your action for defence.',
      solutions: [
        'Cast Healing Word on the apprentice and confirm Dodge.',
        'Use Divine Spark → Heal on the apprentice. No spell slot needed.',
      ],
    },
  },
};

export const examsLoc = (lang: Lang) => (lang === 'en' ? en : ru);
