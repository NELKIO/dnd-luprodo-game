/**
 * Действия `core-srd521`: базовые действия 2024, действия классов и монстров.
 * Ready вне этапа 0. Захват и толчок — варианты безоружного удара (`unarmedStrike`); отдельные `grapple` и `shove`
 * наследуют его (`extends`) для панели действий. Сл захвата и толчка — `{ formula: 'weaponMastery' }`: для
 * безоружного удара конвейер (A4) передаёт характеристику атаки — Силу.
 */
import type { ActionDef, Effect } from '@luprodo/rules';
import type { ActionExtension } from '../../src/pack';
import { A, END_OF_MY_TURN, START_OF_MY_NEXT_TURN, WEAPON_DAMAGE } from './shared';

const UNARMED_DAMAGE: Effect = { e: 'damage', amount: { sum: [1, { abilityMod: 'attack' }] }, type: 'bludgeoning' };
const GRAPPLE_SAVE = { kind: 'save', ability: 'str', orAbility: 'dex', dc: { formula: 'weaponMastery' } } as const;
/** Цель захвата или толчка — не больше чем на размер крупнее действующего. */
const AT_MOST_ONE_SIZE_LARGER = { p: 'size', who: 'target', cmp: '<=', size: 'large', relativeTo: 'self' } as const;
const PUSH_5FT: Effect = { e: 'move', who: 'target', kind: 'push', d: { ft: 5 }, from: 'self' };
const KNOCK_PRONE: Effect = { e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' };
const GRAPPLE: Effect = { e: 'applyStatus', to: 'target', status: 'grappled', duration: 'permanent' };
const ESCAPE_CHECK = {
  kind: 'abilityCheck',
  ability: 'str',
  skill: 'athletics',
  dc: { formula: 'weaponMastery', of: 'target' },
} as const;

const selfStatus = (status: string, duration: Extract<Effect, { e: 'applyStatus' }>['duration']): Effect => ({
  e: 'applyStatus',
  to: 'self',
  status,
  ...(duration ? { duration } : {}),
});

function unarmedSave(effect: Effect) {
  return {
    targeting: { type: 'creature', range: 'reach', filter: AT_MOST_ONE_SIZE_LARGER } as const,
    resolution: GRAPPLE_SAVE,
    outcomes: { onSaveFail: [effect] },
  };
}

const UNARMED_PATCHES: Record<'damage' | 'grapple' | 'shovePush' | 'shoveProne', Partial<ActionDef>> = {
  damage: {},
  grapple: unarmedSave(GRAPPLE),
  shovePush: unarmedSave(PUSH_5FT),
  shoveProne: unarmedSave(KNOCK_PRONE),
};

const unarmedVariants = (actionId: string, ids: (keyof typeof UNARMED_PATCHES)[]) =>
  ids.map((id) => A.variant(actionId, id, UNARMED_PATCHES[id]));

const moonForms = ['ankylosaurus', 'elephant', 'giantCrocodile', 'mammoth'] as const;
function wildShape(form: 'wolf' | 'direWolf' | 'polarBear' | (typeof moonForms)[number]): ActionDef['outcomes'] {
  const formAction = {
    wolf: 'beastBite',
    direWolf: 'direBite',
    polarBear: 'polarBearClaw',
    ankylosaurus: 'ankylosaurusTail',
    elephant: 'elephantGore',
    giantCrocodile: 'giantCrocodileBite',
    mammoth: 'mammothGore',
  }[form];
  return {
    always: [
      {
        e: 'if',
        cond: { p: 'hasFeature', who: 'self', feature: 'circleForms' },
        // biome-ignore lint/suspicious/noThenProperty: effect branch
        then: [{ e: 'tempHp', to: 'self', amount: { mul: [{ level: { class: 'druid' } }, 3] } }],
        else: [{ e: 'tempHp', to: 'self', amount: { level: { class: 'druid' } } }],
      },
      { e: 'applyStatus', to: 'self', status: 'wildShape', params: { form }, duration: { hours: 1 } },
      { e: 'grantAction', action: formAction, until: { hours: 1 } },
      { e: 'grantAction', action: 'revertWildShape', until: { hours: 1 } },
    ],
  };
}
function bite(dire: boolean): ActionDef['outcomes'] {
  return {
    onHit: [
      { e: 'damage', amount: { sum: [{ dice: dire ? '2d6' : '2d4' }, { abilityMod: 'attack' }] }, type: 'piercing' },
      ...(dire ? [{ e: 'damage', type: 'radiant', amount: { dice: '1d4' } } as const] : []),
      {
        e: 'if',
        cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
        // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов
        then: [{ e: 'save', who: 'target', ability: 'str', dc: { formula: 'weaponMastery' }, onFail: [KNOCK_PRONE] }],
      },
    ],
  };
}

export const baseActions: (ActionDef | ActionExtension)[] = [
  A.action('meleeAttack', {
    icon: 'melee-attack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE] },
  }),
  A.action('rangedAttack', {
    icon: 'ranged-attack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 80 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE] },
  }),
  // Свойство Light 2024: после атаки лёгким оружием в действии «Атака» — бонусом атака другим лёгким оружием из второй
  // руки. Урон второй руки (`weaponDamage: 'off'`); положительный модификатор к урону конвейер (A4) не добавляет.
  // С мастерством «Надрез» (Nick) у оружия второй руки атака — часть действия «Атака», бонус не тратится (A4).
  A.action('offhandAttack', {
    icon: 'offhand-attack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'bonus',
    requires: {
      all: [
        { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['light'] } },
        { p: 'wielding', who: 'self', hand: 'off', weapon: { properties: ['light'] } },
      ],
    },
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [{ e: 'damage', amount: { sum: [{ weaponDamage: 'off' }, { abilityMod: 'attack' }] }, type: 'weapon' }],
    },
  }),
  A.action('unarmedStrike', {
    icon: 'unarmed-strike',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [UNARMED_DAMAGE] },
    variants: unarmedVariants('unarmedStrike', ['damage', 'grapple', 'shovePush', 'shoveProne']),
  }),
  A.extend('grapple', 'unarmedStrike', {
    icon: 'grapple',
    tags: ['harmful'],
    ...unarmedSave(GRAPPLE),
    variants: [],
  }),
  A.extend('shove', 'unarmedStrike', {
    icon: 'shove',
    tags: ['harmful'],
    ...unarmedSave(PUSH_5FT),
    variants: unarmedVariants('shove', ['shovePush', 'shoveProne']),
  }),
  // Побег из захвата 2024: действием — Сил (Атлетика) или Лов (Акробатика) против Сл захвата. Целью выбирают
  // схватившего: Сл — его (`of: 'target'`), по той же формуле, что и у захвата.
  A.action('escapeGrapple', {
    icon: 'grapple',
    tags: [],
    economy: 'action',
    requires: { p: 'hasStatus', who: 'self', status: 'grappled' },
    targeting: {
      type: 'creature',
      range: 'reach',
      filter: { p: 'hasStatus', who: 'self', status: 'grappled', from: 'target' },
    },
    resolution: ESCAPE_CHECK,
    outcomes: { onCheckSuccess: [{ e: 'removeStatus', from: 'self', source: 'target', status: 'grappled' }] },
    variants: [
      A.variant('escapeGrapple', 'athletics', {}),
      A.variant('escapeGrapple', 'acrobatics', {
        resolution: { ...ESCAPE_CHECK, ability: 'dex', skill: 'acrobatics' },
      }),
    ],
  }),
  A.action('shakeAwake', {
    icon: 'help',
    tags: [],
    economy: 'action',
    targeting: {
      type: 'creature',
      range: { m: 1.5 },
      filter: {
        all: [
          { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          { p: 'hasStatus', who: 'target', status: { group: 'shakeAwake' } },
        ],
      },
    },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', from: 'target', status: { group: 'shakeAwake' } }] },
  }),
  A.action('escapeRestraint', {
    icon: 'restrained',
    tags: [],
    economy: 'action',
    requires: { p: 'hasStatus', who: 'self', status: 'restrained' },
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'str', dc: { spellSave: 'source' } },
    outcomes: {
      onCheckSuccess: [{ e: 'removeStatus', from: 'self', status: 'restrained' }],
    },
  }),
  A.action('throw', {
    icon: 'throw',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    requires: { p: 'wielding', who: 'self', weapon: { properties: ['thrown'] } },
    targeting: { type: 'creature', range: { ft: 20 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: [WEAPON_DAMAGE] },
  }),
  A.action('standUp', {
    icon: 'stand-up',
    tags: ['movement'],
    economy: 'free',
    requires: { p: 'hasStatus', who: 'self', status: 'prone' },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', from: 'self', status: 'prone' }] },
  }),
  A.action('dash', {
    icon: 'dash',
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('dashing', END_OF_MY_TURN)] },
  }),
  A.action('disengage', {
    icon: 'disengage',
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('disengaged', END_OF_MY_TURN)] },
  }),
  A.action('dodge', {
    icon: 'dodge',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('dodging', START_OF_MY_NEXT_TURN)] },
  }),
  A.action('help', {
    icon: 'help',
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {},
    variants: [
      A.variant('help', 'distract', {
        targeting: {
          type: 'creature',
          range: { ft: 5 },
          filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' },
        },
        outcomes: {
          always: [{ e: 'applyStatus', to: 'target', status: 'distracted', duration: START_OF_MY_NEXT_TURN }],
        },
      }),
      A.variant('help', 'assist', {
        targeting: {
          type: 'creature',
          range: { ft: 5 },
          filter: { p: 'relation', a: 'self', b: 'target', is: 'ally' },
        },
        outcomes: {
          always: [{ e: 'applyStatus', to: 'target', status: 'assisted', duration: START_OF_MY_NEXT_TURN }],
        },
      }),
    ],
  }),
  A.action('hide', {
    icon: 'hide',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'stealth', dc: 15 },
    outcomes: { onCheckSuccess: [selfStatus('hidden', 'permanent')] },
  }),
  A.action('influence', {
    icon: 'influence',
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'abilityCheck', ability: 'cha', skill: 'persuasion', dc: { tier: 'medium' } },
    outcomes: {},
    variants: [
      A.variant('influence', 'persuasion', {}),
      A.variant('influence', 'deception', {
        resolution: { kind: 'abilityCheck', ability: 'cha', skill: 'deception', dc: { tier: 'medium' } },
      }),
      A.variant('influence', 'intimidation', {
        resolution: { kind: 'abilityCheck', ability: 'cha', skill: 'intimidation', dc: { tier: 'medium' } },
      }),
      A.variant('influence', 'animalHandling', {
        resolution: { kind: 'abilityCheck', ability: 'wis', skill: 'animalHandling', dc: { tier: 'medium' } },
      }),
    ],
  }),
  A.action('magic', {
    icon: 'magic',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  A.action('search', {
    icon: 'search',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'wis', skill: 'perception', dc: { tier: 'medium' } },
    outcomes: {},
  }),
  A.action('study', {
    icon: 'study',
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'abilityCheck', ability: 'int', skill: 'investigation', dc: { tier: 'medium' } },
    outcomes: {},
  }),
  A.action('utilize', {
    icon: 'utilize',
    tags: [],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 5 } },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  // Прыжок 2024 — часть перемещения: тратит столько же движения, сколько пролетает (здесь — до 4,5 м).
  A.action('jump', {
    icon: 'jump',
    tags: ['movement'],
    economy: { movement: { ft: 15 } },
    targeting: { type: 'point', range: { ft: 15 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'jump', d: { ft: 15 }, provokes: true }] },
  }),
  // 2024: выпить зелье или дать его существу рядом — бонусное действие.
  A.action('drinkPotion', {
    icon: 'potion-of-healing',
    tags: ['item'],
    economy: 'bonus',
    targeting: {
      type: 'creature',
      range: { ft: 5 },
      filter: {
        any: [
          { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
        ],
      },
    },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d4' }, 2] } }] },
  }),
  // Бросок зелья лечения: дальность 9 м, сфера 1,5 м, лечит всех живых и без сознания (поднимает с 0 хитов).
  A.action('throwPotion', {
    icon: 'throw-potion',
    tags: ['item'],
    economy: 'action',
    targeting: { type: 'area', shape: 'sphere', size: { ft: 5 }, origin: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d4' }, 2] } }] },
  }),
];

const healingPoints = (amount: number): Pick<ActionDef, 'costs' | 'outcomes'> => ({
  costs: [{ res: 'layOnHands', amount }],
  outcomes: { always: [{ e: 'heal', amount }] },
});
export const classActions: ActionDef[] = [
  A.action('layOnHands', {
    icon: 'cure-wounds',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'touch' },
    resolution: { kind: 'auto' },
    ...healingPoints(5),
    variants: [
      ...[1, 10, 15, 20, 25].map((n) => A.variant('layOnHands', `hp${n}`, healingPoints(n))),
      A.variant('layOnHands', 'all', {}),
      ...(['poisoned', 'blinded', 'charmed', 'deafened', 'frightened', 'paralyzed', 'stunned'] as const).map(
        (condition) =>
          A.variant('layOnHands', condition, {
            icon: 'restoring-touch',
            ...(condition === 'poisoned'
              ? {}
              : { requires: { p: 'hasFeature' as const, who: 'self' as const, feature: 'restoringTouch' } }),
            targeting: { type: 'creature', range: 'touch', filter: { p: 'hasCondition', who: 'target', condition } },
            costs: [{ res: 'layOnHands', amount: 5 }],
            outcomes: { always: [{ e: 'removeStatus', from: 'target', status: condition }] },
          }),
      ),
    ],
  }),
  A.action('improvedBlessedStrikes', {
    icon: 'improved-blessed-strikes',
    tags: [],
    economy: 'free',
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      filter: {
        any: [
          { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
        ],
      },
    },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'tempHp', amount: { max: [0, { mul: [{ abilityMod: 'wis' }, 2] }] } }] },
  }),
  A.action('sacredWeapon', {
    icon: 'divine-smite',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', status: 'sacredWeapon', duration: { minutes: 10 } }] },
  }),
  // Воин.
  A.action('secondWind', {
    icon: 'second-wind',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'secondWind', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'heal', to: 'self', amount: { sum: [{ dice: '1d10' }, { level: { class: 'fighter' } }] } }],
    },
  }),
  A.action('actionSurge', {
    icon: 'action-surge',
    tags: [],
    economy: 'free',
    costs: [{ res: 'actionSurge', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    // Встроенный ресурс хода `action` (без `ResourceDef`): +1 — ещё одно действие в этом ходу.
    outcomes: { always: [{ e: 'resource', who: 'self', res: 'action', delta: 1 }] },
    limits: { per: 'turn', count: 1 },
  }),
  ...(['convertSlot', 'createSlot'] as const).map((id) => {
    const convert = id === 'convertSlot';
    const slotCosts = [2, 3, 5, 6, 7].map((amount, i) => {
      const level = i + 1;
      const patch: Pick<ActionDef, 'costs' | 'outcomes'> = convert
        ? {
            costs: [{ res: 'spellSlot', amount: 1, level }],
            outcomes: { always: [{ e: 'resource', res: 'sorceryPoints', delta: level }] },
          }
        : {
            costs: [{ res: 'sorceryPoints', amount }],
            outcomes: { always: [{ e: 'resource', res: 'spellSlot', delta: 1, level }] },
          };
      return A.variant(id, `slot${level}`, patch);
    });
    return A.action(id, {
      icon: 'magic',
      tags: [],
      economy: convert ? 'free' : 'bonus',
      targeting: { type: 'self' },
      resolution: { kind: 'auto' },
      outcomes: {},
      ...slotCosts[0]?.patch,
      variants: slotCosts,
    });
  }),
  ...(
    [
      ['divineStrike', ['radiant', 'necrotic']],
      ['primalStrike', ['lightning', 'cold', 'fire', 'thunder']],
    ] as const
  ).map(([id, types]) => {
    const select = (type: string): Effect[] => [
      { e: 'removeStatus', from: 'self', status: { group: id } },
      ...(type === types[0] ? [] : [selfStatus(`${id}_${type}`, END_OF_MY_TURN)]),
    ];
    return A.action(id, {
      icon: 'magic',
      tags: [],
      economy: 'free',
      targeting: { type: 'self' },
      requires: { p: 'isOwnTurn', who: 'self' },
      resolution: { kind: 'auto' },
      outcomes: { always: select(types[0]) },
      variants: types.map((type) => A.variant(id, type, { outcomes: { always: select(type) } })),
    });
  }),
  // Плут. Выбор бесплатный; кость тратится только при срабатывании Скрытой атаки.
  ...(
    [
      ['cunningStrikeTrip', 'prone'],
      ['cunningStrikePoison', 'poisoned'],
      ['cunningStrikeWithdraw', 'disengage'],
    ] as const
  ).map(([id, icon]) =>
    A.action(id, {
      icon,
      tags: [],
      economy: 'free',
      requires: { all: [{ p: 'isOwnTurn', who: 'self' }, { not: { p: 'hasStatus', who: 'self', status: id } }] },
      targeting: { type: 'self' },
      resolution: { kind: 'auto' },
      outcomes: { always: [selfStatus(id, END_OF_MY_TURN)] },
    }),
  ),
  A.action('withdrawStep', {
    icon: 'disengage',
    tags: ['movement'],
    economy: 'free',
    targeting: { type: 'point', range: { ft: 120 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', kind: 'shift', who: 'self', d: { ft: 120 }, provokes: false }] },
  }),
  A.action('cunningDash', {
    icon: 'cunning-dash',
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('dashing', END_OF_MY_TURN)] },
  }),
  A.action('cunningDisengage', {
    icon: 'cunning-disengage',
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('disengaged', END_OF_MY_TURN)] },
  }),
  A.action('cunningHide', {
    icon: 'cunning-hide',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'stealth', dc: 15 },
    outcomes: { onCheckSuccess: [selfStatus('hidden', 'permanent')] },
  }),
  A.action('steadyAim', {
    icon: 'steady-aim',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('steadyAim', END_OF_MY_TURN)] },
  }),
  // Жрец: Божественный канал.
  A.action('turnUndead', {
    icon: 'turn-undead',
    tags: ['harmful'],
    economy: 'action',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: {
      type: 'area',
      shape: 'emanation',
      size: { ft: 30 },
      origin: 'self',
      filter: { p: 'creatureType', who: 'target', in: ['undead'] },
    },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'turned', duration: { minutes: 1 } }] },
  }),
  A.action('divineSpark', {
    icon: 'divine-spark',
    tags: [],
    economy: 'action',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'heal',
          amount: { sum: [{ table: 'divineSparkDice', by: { classLevel: 'cleric' } }, { abilityMod: 'wis' }] },
        },
      ],
    },
    variants: [
      A.variant('divineSpark', 'heal', {}),
      A.variant('divineSpark', 'radiant', {
        tags: ['harmful'],
        resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
        outcomes: {
          onSaveFail: [
            {
              e: 'damage',
              amount: { sum: [{ table: 'divineSparkDice', by: { classLevel: 'cleric' } }, { abilityMod: 'wis' }] },
              type: 'radiant',
            },
          ],
          onSaveSuccess: 'half',
        },
      }),
      A.variant('divineSpark', 'necrotic', {
        tags: ['harmful'],
        resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
        outcomes: {
          onSaveFail: [
            {
              e: 'damage',
              amount: { sum: [{ table: 'divineSparkDice', by: { classLevel: 'cleric' } }, { abilityMod: 'wis' }] },
              type: 'necrotic',
            },
          ],
          onSaveSuccess: 'half',
        },
      }),
    ],
  }),
  // Домен Жизни: упрощение — один раненый союзник получает 5 × уровень жреца (не выше половины максимума — ядро).
  A.action('preserveLife', {
    icon: 'preserve-life',
    tags: [],
    economy: 'action',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: {
      type: 'creature',
      range: { ft: 30 },
      count: { mul: [{ level: { class: 'cleric' } }, 5] },
      distinct: true,
      filter: {
        all: [
          {
            any: [
              { p: 'relation', a: 'self', b: 'target', is: 'ally' },
              { p: 'relation', a: 'self', b: 'target', is: 'self' },
            ],
          },
          { p: 'hp', who: 'target', cmp: '<=', value: { percent: 50 } },
        ],
      },
    },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'heal', amount: { mul: [{ level: { class: 'cleric' } }, 5] }, upToPercentOfMax: 50 }],
    },
  }),
  // ─── Варвар ───
  A.action('rage', {
    icon: 'rage',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'rage', amount: 1 }],
    requires: { p: 'armor', who: 'self', is: 'notHeavy' },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('rage', { minutes: 1 })] },
  }),
  A.action('brutalStrike', {
    icon: 'brutal-strike',
    tags: [],
    economy: 'free',
    limits: { per: 'turn', count: 1 },
    requires: { p: 'hasStatus', who: 'self', status: 'reckless' },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('brutalReady', END_OF_MY_TURN)] },
    variants: [
      A.variant('brutalStrike', 'forceful', {}),
      ...['staggering', 'sundering'].map((id) =>
        A.variant('brutalStrike', id, {
          icon: `${id}-blow`,
          requires: {
            all: [
              { p: 'hasStatus', who: 'self', status: 'reckless' },
              { p: 'hasFeature', who: 'self', feature: 'improvedBrutalStrike' },
            ],
          },
          outcomes: { always: [selfStatus('brutalReady', END_OF_MY_TURN), selfStatus(`${id}Ready`, END_OF_MY_TURN)] },
        }),
      ),
      A.variant('brutalStrike', 'hamstring', {
        outcomes: { always: [selfStatus('brutalReady', END_OF_MY_TURN), selfStatus('hamstringReady', END_OF_MY_TURN)] },
      }),
    ],
  }),
  ...['tacticalPush', 'tacticalSlow', 'tacticalSap'].map((id) =>
    A.action(id, {
      icon: `tactical-${id.slice(8).toLowerCase()}`,
      economy: 'action',
      tags: ['attack', 'weapon', 'harmful'],
      targeting: { type: 'creature', range: 'reach' },
      resolution: { kind: 'attack', attack: 'meleeWeapon' },
      outcomes: { onHit: [WEAPON_DAMAGE] },
    }),
  ),
  A.action('recklessAttack', {
    icon: 'reckless',
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('reckless', START_OF_MY_NEXT_TURN)] },
    limits: { per: 'turn', count: 1 },
  }),
  // ─── Бард ───
  A.action('bardicInspiration', {
    icon: 'bardic-inspiration',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'bardicInspiration', amount: 1 }],
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      filter: { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'applyStatus', to: 'target', status: 'bardicInspiration', duration: { hours: 1 } }],
    },
  }),
  A.action('fontOfInspiration', {
    icon: 'bardic-inspiration',
    tags: [],
    economy: 'free',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'resource', who: 'self', res: 'bardicInspiration', delta: 1 }] },
  }),
  // ─── Друид ───
  A.action('wildShape', {
    icon: 'wild-shape',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'wildShape', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: wildShape('wolf'),
    variants: [
      A.variant('wildShape', 'wolf', {}),
      A.variant('wildShape', 'direWolf', {
        requires: { p: 'hasFeature', who: 'self', feature: 'circleForms' },
        outcomes: wildShape('direWolf'),
      }),
      A.variant('wildShape', 'polarBear', {
        requires: { p: 'hasFeature', who: 'self', feature: 'improvedCircleForms' },
        outcomes: wildShape('polarBear'),
      }),
      ...moonForms.map((form, i) =>
        A.variant('wildShape', form, {
          requires: { p: 'hasTag', who: 'self', tag: `moonFormCR${i + 3}` },
          outcomes: wildShape(form),
        }),
      ),
    ],
  }),
  A.action('revertWildShape', {
    icon: 'wild-shape',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', status: 'wildShape' }] },
  }),
  A.action('beastBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: bite(false),
  }),
  A.action('moveMoonbeam', {
    icon: 'moonbeam',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  A.action('spiritualWeaponStrike', {
    icon: 'spiritual-weapon',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: 'force',
          amount: { sum: [{ table: 'spiritualWeaponDice', by: 'slotLevel' }, { abilityMod: 'spellcasting' }] },
        },
      ],
    },
  }),
  A.action('callLightningBolt', {
    icon: 'lightning-bolt',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 120 }, size: { ft: 5 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', type: 'lightning', amount: { dice: '3d10' } }], onSaveSuccess: 'half' },
  }),
  // ─── Монах ───
  A.action('magicalCunning', {
    icon: 'eldritch-blast',
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    limits: { per: 'longRest', count: 1 },
    outcomes: {},
  }),
  A.action('martialArtsStrike', {
    icon: 'unarmed-strike',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [UNARMED_DAMAGE] },
  }),
  A.action('flurryOfBlows', {
    icon: 'flurry-of-blows',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    costs: [{ res: 'focus', amount: 1 }],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'attack', with: 'unarmed', target: 'target' },
        { e: 'attack', with: 'unarmed', target: 'target' },
      ],
    },
  }),
  A.action('patientDefense', {
    icon: 'dodge',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'focus', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('dodging', START_OF_MY_NEXT_TURN), selfStatus('disengaged', END_OF_MY_TURN)] },
  }),
  A.action('stepOfTheWind', {
    icon: 'dash',
    tags: ['movement'],
    economy: 'bonus',
    costs: [{ res: 'focus', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('dashing', END_OF_MY_TURN), selfStatus('disengaged', END_OF_MY_TURN)] },
  }),
  A.action('stunningStrike', {
    icon: 'stunning-strike',
    tags: ['attack', 'harmful'],
    economy: 'action',
    requires: { p: 'resource', who: 'self', res: 'focus', atLeast: 1 },
    limits: { per: 'turn', count: 1 },
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: {
      onHit: [
        UNARMED_DAMAGE,
        { e: 'resource', res: 'focus', delta: -1 },
        {
          e: 'save',
          who: 'target',
          ability: 'con',
          dc: { formula: 'focus' },
          onFail: [{ e: 'applyStatus', to: 'target', status: 'stunned', duration: START_OF_MY_NEXT_TURN }],
          onSuccess: [
            { e: 'applyStatus', to: 'target', status: 'sapped', duration: START_OF_MY_NEXT_TURN },
            { e: 'applyStatus', status: 'halfSpeed', duration: START_OF_MY_NEXT_TURN },
          ],
        },
      ],
    },
  }),
  // ─── Чародей ───
  A.action('innateSorcery', {
    icon: 'innate-sorcery',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'innateSorcery', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('innateSorcery', { minutes: 1 })] },
  }),
  A.action('quickenedSpell', {
    icon: 'quickened-spell',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'sorceryPoints', amount: 2 }],
    limits: { per: 'turn', count: 1 },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('quickenedSpellReady', END_OF_MY_TURN)] },
  }),
  A.action('empoweredSpell', {
    icon: 'empowered-spell',
    tags: [],
    economy: 'free',
    costs: [{ res: 'sorceryPoints', amount: 1 }],
    limits: { per: 'turn', count: 1 },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('empoweredSpell', END_OF_MY_TURN)] },
  }),
  // ─── Действия 6–8 уровней и вспомогательные действия заклинаний 4-го круга ───
  A.action('wholenessOfBody', {
    icon: 'wholeness-of-body',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'wholenessOfBody', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'heal',
          to: 'self',
          amount: {
            max: [1, { sum: [{ table: 'martialArtsDie', by: { classLevel: 'monk' } }, { abilityMod: 'wis' }] }],
          },
        },
      ],
    },
  }),
  A.action('sorceryIncarnate', {
    icon: 'innate-sorcery',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'sorceryPoints', amount: 2 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [selfStatus('innateSorcery', { minutes: 1 })] },
  }),
  A.action('redirectCompulsion', {
    icon: 'compulsion',
    tags: ['harmful'],
    economy: 'bonus',
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      filter: { p: 'hasStatus', who: 'target', status: 'compelled', from: 'self' },
    },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'move', who: 'target', kind: 'push', d: { ft: 15 }, from: 'self', provokes: true }] },
    variants: [
      A.variant('redirectCompulsion', 'away', {}),
      A.variant('redirectCompulsion', 'toward', {
        outcomes: { always: [{ e: 'move', who: 'target', kind: 'pull', d: { ft: 15 }, from: 'self', provokes: true }] },
      }),
    ],
  }),
  A.action('freeEscape', {
    icon: 'disengage',
    tags: ['movement'],
    economy: { movement: { ft: 5 } },
    requires: {
      any: [
        { p: 'hasStatus', who: 'self', status: 'grappled' },
        { p: 'hasStatus', who: 'self', status: 'restrained' },
      ],
    },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'removeStatus', from: 'self', status: 'grappled' },
        { e: 'removeStatus', from: 'self', status: 'restrained' },
      ],
    },
  }),
  A.action('revertPolymorph', {
    icon: 'wild-shape',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', from: 'self', status: 'polymorph' }] },
  }),
];

export const monsterActions: ActionDef[] = [
  A.action('multiattack', {
    icon: 'multiattack',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'attack', with: 'main', target: 'target' },
        { e: 'attack', with: 'main', target: 'target' },
      ],
    },
  }),
  A.action('multiattackRanged', {
    icon: 'multiattack-ranged',
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 150 } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'attack', with: 'rangedAttack', target: 'target' },
        { e: 'attack', with: 'rangedAttack', target: 'target' },
      ],
    },
  }),
  A.action('bite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '1d6' }, { abilityMod: 'str' }] }, type: 'piercing' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'medium' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
          then: [KNOCK_PRONE],
        },
      ],
    },
  }),
  A.action('direBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: bite(true),
  }),
  A.action('direWolfBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '1d10' }, { abilityMod: 'str' }] }, type: 'piercing' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
          then: [KNOCK_PRONE],
        },
      ],
    },
  }),
  // ─── Атаки звериных обликов (Polymorph / Improved Circle Forms) и призывов 4-го круга ───
  A.action('giantApeFist', {
    icon: 'unarmed-strike',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [{ e: 'damage', amount: { sum: [{ dice: '3d10' }, { abilityMod: 'str' }] }, type: 'bludgeoning' }],
    },
  }),
  A.action('giantApeRock', {
    icon: 'throw',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 50 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: {
      onHit: [{ e: 'damage', amount: { sum: [{ dice: '7d6' }, { abilityMod: 'str' }] }, type: 'bludgeoning' }],
    },
  }),
  ...(['ankylosaurusTail', 'elephantGore', 'mammothGore'] as const).map((id) =>
    A.action(id, {
      icon: 'melee-attack',
      tags: ['attack', 'harmful'],
      economy: 'action',
      targeting: { type: 'creature', range: { ft: 10 } },
      resolution: { kind: 'attack', attack: 'meleeWeapon' },
      outcomes: {
        onHit: [
          {
            e: 'damage',
            type: id === 'ankylosaurusTail' ? 'bludgeoning' : 'piercing',
            amount: {
              sum: [
                { dice: id === 'ankylosaurusTail' ? '4d6' : id === 'elephantGore' ? '2d8' : '4d8' },
                { abilityMod: 'str' },
              ],
            },
          },
        ],
      },
    }),
  ),
  A.action('giantCrocodileBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '3d10' }, { abilityMod: 'str' }] }, type: 'piercing' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов
          then: [{ e: 'applyStatus', to: 'target', status: 'restrained', duration: 'permanent' }],
        },
      ],
    },
  }),
  A.action('polarBearClaw', {
    icon: 'melee-attack',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [{ e: 'damage', amount: { sum: [{ dice: '2d6' }, { abilityMod: 'attack' }] }, type: 'slashing' }],
    },
  }),
  A.action('constrictorBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '2d6' }, { abilityMod: 'attack' }] }, type: 'bludgeoning' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов
          then: [
            {
              e: 'save',
              who: 'target',
              ability: 'str',
              dc: { formula: 'weaponMastery' },
              onFail: [{ e: 'applyStatus', to: 'target', status: 'restrained', duration: 'permanent' }],
            },
          ],
        },
      ],
    },
  }),
  A.action('trexBite', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '4d12' }, { abilityMod: 'str' }] }, type: 'piercing' },
        {
          e: 'if',
          cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
          // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов
          then: [GRAPPLE],
        },
      ],
    },
  }),
  A.action('faithfulHoundBite', {
    icon: 'faithful-hound',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [{ e: 'damage', amount: { dice: '4d8' }, type: 'force' }],
    },
  }),
  A.action('giantInsectPoisonJab', {
    icon: 'bite',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '1d6' }, 3, { slotLevel: true }] }, type: 'piercing' },
        { e: 'damage', amount: { dice: '1d4' }, type: 'poison' },
      ],
    },
  }),
];
