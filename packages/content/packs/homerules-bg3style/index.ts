/**
 * Пак `homerules-bg3style` — домашние правила в духе современных тактических CRPG (спецификация §5), лицензия `project`.
 * Описания флагов `HouseRules` (значения по умолчанию = `DEFAULT_HOUSE_RULES`), действия-подмены и горящая поверхность.
 * Подмены: при включённом флаге действие `with` заменяет `replace` у всех существ (толчок и прыжок — бонусным
 * действием, помощь поднимает упавшего союзника).
 */
import { authoring, type ContentPack, ORIGINAL } from '../../src/pack';
import en from './loc.en.json';
import ru from './loc.ru.json';

const PACK = 'homerules-bg3style';
const A = authoring(PACK, ORIGINAL);
const START_OF_MY_NEXT_TURN = { until: 'startOfTurn', whose: 'self', which: 'next' } as const;

export const homerulesBg3style: ContentPack = {
  id: PACK,
  records: {
    houseRules: [
      A.houseRule('highGroundAdvantage', { default: true }),
      A.houseRule('bonusActionPotions', { default: true }),
      A.houseRule('shoveAsBonusAction', { default: true, swaps: [{ replace: 'shove', with: 'shoveBonus' }] }),
      A.houseRule('jumpAsBonusAction', { default: true, swaps: [{ replace: 'jump', with: 'jumpBonus' }] }),
      A.houseRule('helpRevivesDowned', { default: true, swaps: [{ replace: 'help', with: 'helpRevive' }] }),
      A.houseRule('karmicDice', { default: false }),
      A.houseRule('nat20AutoSuccessChecks', { default: false }),
    ],
    actions: [
      A.extend('shoveBonus', 'shove', { economy: 'bonus' }),
      A.extend('jumpBonus', 'jump', { economy: 'bonus' }),
      A.extend('helpRevive', 'help', {
        variants: [
          A.variant('helpRevive', 'distract', {
            targeting: {
              type: 'creature',
              range: { ft: 5 },
              filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' },
            },
            outcomes: {
              always: [{ e: 'applyStatus', to: 'target', status: 'distracted', duration: START_OF_MY_NEXT_TURN }],
            },
          }),
          A.variant('helpRevive', 'assist', {
            targeting: {
              type: 'creature',
              range: { ft: 5 },
              filter: { p: 'relation', a: 'self', b: 'target', is: 'ally' },
            },
            outcomes: {
              always: [{ e: 'applyStatus', to: 'target', status: 'assisted', duration: START_OF_MY_NEXT_TURN }],
            },
          }),
          // Поднять упавшего союзника: 1 хит, без проверки Медицины.
          A.variant('helpRevive', 'revive', {
            targeting: {
              type: 'creature',
              range: { ft: 5 },
              filter: {
                all: [
                  { p: 'relation', a: 'self', b: 'target', is: 'ally' },
                  { p: 'hp', who: 'target', cmp: '<=', value: 0 },
                ],
              },
            },
            outcomes: { always: [{ e: 'heal', amount: 1 }] },
          }),
        ],
      }),
    ],
    hazards: [
      // Горящая поверхность (масло, подожжённый жир): огонь при входе и в начале хода; вода гасит.
      A.hazard('fire', {
        layer: 'ground',
        onEnter: [{ e: 'damage', to: 'target', amount: { dice: '1d4' }, type: 'fire' }],
        onTurnStart: [{ e: 'damage', to: 'target', amount: { dice: '1d4' }, type: 'fire' }],
        transforms: { douse: null, clear: null },
        duration: { rounds: 3 },
      }),
    ],
  },
  // Жир горит: Fire Bolt или Burning Hands превращают поверхность Grease в огонь.
  patches: { hazards: { grease: { transforms: { ignite: 'fire' } } } },
  loc: { ru, en },
};
