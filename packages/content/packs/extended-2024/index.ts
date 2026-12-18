/**
 * Пак `extended-2024` — содержимое книги игрока 2024 вне SRD (`proprietary-internal`): только для внутренних сборок,
 * в публичную поставку не входит. Публичные паки (`core-srd521`, `original`, `homerules-bg3style`) на него не ссылаются.
 *
 * Мастер боевых искусств: кости превосходства d8 × 4, приёмы Trip Attack, Precision Attack, Riposte,
 * Сл приёма = 8 + БМ + мод. Силы или Ловкости (`{ formula: 'maneuver' }`).
 * Убийца: Assassinate — преимущество против ещё не ходивших (метка `notYetActed` из пака `original`) и
 * + уровень плута к урону Скрытой атаки по ним; набор убийцы. Плюс Toll the Dead, Tavern Brawler, Noble и Sailor.
 */
import { authoring, type ContentPack, XPHB } from '../../src/pack';
import en from './loc.en.json';
import ru from './loc.ru.json';

const A = authoring('extended-2024', XPHB);

const SUPERIORITY_DIE = { resourceDie: 'superiorityDice' } as const;

export const extended2024: ContentPack = {
  id: 'extended-2024',
  records: {
    subclasses: [
      A.subclass('battleMaster', {
        classId: 'fighter',
        levels: [
          {
            level: 3,
            grants: [{ feature: 'combatSuperiority' }, { feature: 'studentOfWar' }],
            choices: [{ c: 'feature', from: 'battleMasterManeuvers', count: 3, id: 'maneuvers', replaceOn: 'levelUp' }],
          },
        ],
      }),
      A.subclass('assassin', {
        classId: 'rogue',
        levels: [{ level: 3, grants: [{ feature: 'assassinate' }, { feature: 'assassinsTools' }] }],
      }),
    ],
    features: [
      A.feature('combatSuperiority', {
        origin: 'subclass',
        grants: {
          resources: [
            { res: 'superiorityDice', max: { table: 'superiorityDiceCount', by: { classLevel: 'fighter' } } },
          ],
        },
      }),
      A.feature('studentOfWar', { origin: 'subclass' }),
      A.feature('maneuverTripAttack', { origin: 'subclass', grants: { actions: ['tripAttack'] } }),
      A.feature('maneuverPrecisionAttack', { origin: 'subclass', grants: { reactions: ['precisionAttack'] } }),
      A.feature('maneuverRiposte', { origin: 'subclass', grants: { reactions: ['riposte'] } }),
      A.feature('assassinate', {
        origin: 'subclass',
        modifiers: [
          { m: 'rollMode', on: { roll: 'initiative' }, mode: 'advantage' },
          {
            m: 'rollMode',
            on: { roll: 'attack', side: 'by' },
            mode: 'advantage',
            when: { p: 'hasStatus', who: 'target', status: 'notYetActed' },
          },
        ],
        triggers: [
          {
            on: 'attackHit',
            as: 'actor',
            if: { all: [{ ref: 'sneakAttackEligible' }, { p: 'hasStatus', who: 'target', status: 'notYetActed' }] },
            do: [{ e: 'damage', to: 'target', amount: { level: { class: 'rogue' } }, type: 'weapon' }],
            limit: { per: 'turn', count: 1 },
          },
        ],
      }),
      A.feature('assassinsTools', {
        origin: 'subclass',
        modifiers: [{ m: 'proficiency', in: ['disguiseKit', 'poisonersKit'] }],
      }),
      A.feature('tavernBrawler', { origin: 'feat', modifiers: [{ m: 'proficiency', in: ['improvised'] }] }),
    ],
    actions: [
      // Приём «Подсечка»: атака оружием + кость превосходства к урону; спасбросок Силы или Опрокинутый.
      A.action('tripAttack', {
        icon: 'trip-attack',
        tags: ['attack', 'weapon', 'harmful'],
        economy: 'action',
        costs: [{ res: 'superiorityDice', amount: 1 }],
        targeting: {
          type: 'creature',
          range: 'reach',
          filter: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
        },
        resolution: { kind: 'attack', attack: 'meleeWeapon' },
        outcomes: {
          onHit: [
            {
              e: 'damage',
              amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }, SUPERIORITY_DIE] },
              type: 'weapon',
            },
            {
              e: 'save',
              who: 'target',
              ability: 'str',
              dc: { formula: 'maneuver' },
              onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
            },
          ],
        },
      }),
      A.action('tollTheDead', {
        icon: 'toll-the-dead',
        tags: ['spell', 'cantrip', 'harmful'],
        economy: 'action',
        targeting: { type: 'creature', range: { ft: 60 } },
        resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
        outcomes: {
          onSaveFail: [
            {
              e: 'if',
              cond: { p: 'hp', who: 'target', cmp: '<', value: { percent: 100 } },
              // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
              then: [{ e: 'damage', amount: { dice: '1d12' }, type: 'necrotic' }],
              else: [{ e: 'damage', amount: { dice: '1d8' }, type: 'necrotic' }],
            },
          ],
        },
        spell: {
          level: 0,
          school: 'necromancy',
          components: ['V', 'S'],
          duration: 'instant',
          cantripScaling: { at: [5, 11, 17], damageDice: '1d8' },
        },
      }),
    ],
    reactions: [
      // Ответный удар: враг промахнулся рукопашной атакой — атака по нему + кость превосходства к урону.
      A.reaction('riposte', {
        window: 'afterRoll',
        scope: 'self',
        if: {
          all: [
            { p: 'attack', kind: 'melee' },
            { p: 'outcome', is: 'miss' },
            { p: 'relation', a: 'self', b: 'defender', is: 'self' },
          ],
        },
        cost: [
          { res: 'reaction', amount: 1 },
          { res: 'superiorityDice', amount: 1 },
        ],
        prompt: 'ask',
        do: [{ e: 'attack', with: 'main', target: 'attacker', extraDamage: SUPERIORITY_DIE }],
      }),
      // Точная атака: свой промах оружием — кость превосходства к броску атаки (реакция не тратится).
      A.reaction('precisionAttack', {
        window: 'afterRoll',
        scope: 'self',
        if: {
          all: [
            { p: 'attack', via: 'weapon' },
            { p: 'outcome', is: 'miss' },
            { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
          ],
        },
        cost: [{ res: 'superiorityDice', amount: 1 }],
        prompt: 'ask',
        usefulness: 'changesOutcome',
        do: [{ e: 'adjustRoll', add: SUPERIORITY_DIE }],
      }),
    ],
    resources: [
      A.resource('superiorityDice', {
        max: { table: 'superiorityDiceCount', by: { classLevel: 'fighter' } },
        recharge: 'shortRest',
        die: { table: 'superiorityDie' },
        ui: { panel: true },
      }),
    ],
    scaleTables: [
      A.table('superiorityDie', [
        { at: 1, value: 'd8' },
        { at: 10, value: 'd10' },
        { at: 18, value: 'd12' },
      ]),
      A.table('superiorityDiceCount', [
        { at: 1, value: 0 },
        { at: 3, value: 4 },
        { at: 7, value: 5 },
        { at: 15, value: 6 },
      ]),
    ],
    lists: [
      A.list('battleMasterManeuvers', ['maneuverTripAttack', 'maneuverPrecisionAttack', 'maneuverRiposte']),
      A.list('nobleKit', []),
      A.list('sailorKit', ['dagger']),
    ],
    backgrounds: [
      A.background('noble', {
        abilities: ['str', 'int', 'cha'],
        originFeat: 'skilled',
        skills: ['history', 'persuasion'],
        tool: 'gamingSet',
        equipment: { packages: ['nobleKit'], orGold: 50 },
      }),
      A.background('sailor', {
        abilities: ['str', 'dex', 'wis'],
        originFeat: 'tavernBrawler',
        skills: ['acrobatics', 'perception'],
        tool: 'navigatorsTools',
        equipment: { packages: ['sailorKit'], orGold: 50 },
      }),
    ],
  },
  // Toll the Dead — в списке заговоров жреца.
  patches: { lists: { clericCantrips: { items: ['sacredFlame', 'tollTheDead'] } } },
  loc: { ru, en },
};
