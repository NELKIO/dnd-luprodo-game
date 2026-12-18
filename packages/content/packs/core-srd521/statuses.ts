/**
 * Статусы `core-srd521`: 15 состояний 2024 и статусы действий, заклинаний и мастерства оружия.
 *
 * Ограничения модели модификаторов (A2): в `when` модификатора роль `source` (кто наложил статус) не привязана,
 * поэтому условия «только против наложившего» (Frightened, Grappled, Vex, Help) здесь не выражены — их сужает
 * конвейер (A4) или они действуют шире. Смерть на 6-м уровне Exhaustion — забота ядра.
 */
import type { Modifier, StatusDef } from '@luprodo/rules';
import { A } from './shared';

const COND = ['condition'];

const attacksAgainst = (mode: 'advantage' | 'disadvantage'): Modifier => ({
  m: 'rollMode',
  on: { roll: 'attack', side: 'against' },
  mode,
});
const ownAttacks = (mode: 'advantage' | 'disadvantage'): Modifier => ({
  m: 'rollMode',
  on: { roll: 'attack', side: 'by' },
  mode,
});
const failsStrDexSaves: Modifier[] = [
  { m: 'autoResult', on: { roll: 'save', ability: 'str' }, result: 'fail' },
  { m: 'autoResult', on: { roll: 'save', ability: 'dex' }, result: 'fail' },
];
/** Попадание с 1,5 м (5 фт) по существу — критическое. */
const critWithin5ft: Modifier = { m: 'critOnHit', against: 'self', within: { ft: 5 } };
const speedZero: Modifier = { m: 'speed', set: 0 };

export const conditions: StatusDef[] = [
  A.status('blinded', {
    icon: 'blinded',
    groups: COND,
    modifiers: [attacksAgainst('advantage'), ownAttacks('disadvantage')],
  }),
  // Нельзя атаковать очаровавшего, а у него преимущество в общении — проверяет ядро по источнику статуса.
  A.status('charmed', { icon: 'charmed', groups: COND, modifiers: [{ m: 'tag', tags: ['charmed'] }] }),
  A.status('deafened', { icon: 'deafened', groups: COND, modifiers: [{ m: 'tag', tags: ['deafened'] }] }),
  A.status('exhaustion', {
    icon: 'exhaustion',
    groups: COND,
    levels: { max: 6 },
    modifiers: [
      { m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true },
      { m: 'speed', add: { ft: -5 }, perLevel: true },
    ],
  }),
  A.status('frightened', {
    icon: 'frightened',
    groups: COND,
    modifiers: [
      ownAttacks('disadvantage'),
      { m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'disadvantage' },
    ],
  }),
  A.status('grappled', { icon: 'grappled', groups: COND, modifiers: [speedZero] }),
  A.status('incapacitated', {
    icon: 'incapacitated',
    groups: COND,
    modifiers: [
      { m: 'block', what: 'actions' },
      { m: 'block', what: 'bonusActions' },
      { m: 'block', what: 'reactions' },
      { m: 'block', what: 'speech' },
      { m: 'rollMode', on: { roll: 'initiative' }, mode: 'disadvantage' },
    ],
  }),
  A.status('invisible', {
    icon: 'invisible',
    groups: COND,
    modifiers: [
      { m: 'rollMode', on: { roll: 'initiative' }, mode: 'advantage' },
      attacksAgainst('disadvantage'),
      ownAttacks('advantage'),
    ],
  }),
  A.status('paralyzed', {
    icon: 'paralyzed',
    groups: COND,
    implies: ['incapacitated'],
    modifiers: [speedZero, ...failsStrDexSaves, attacksAgainst('advantage'), critWithin5ft],
  }),
  A.status('petrified', {
    icon: 'petrified',
    groups: COND,
    implies: ['incapacitated'],
    modifiers: [
      speedZero,
      ...failsStrDexSaves,
      attacksAgainst('advantage'),
      { m: 'resistance', types: 'all', level: 'resist' },
      { m: 'conditionImmunity', conditions: ['poisoned'] },
    ],
  }),
  A.status('poisoned', {
    icon: 'poisoned',
    groups: COND,
    modifiers: [
      ownAttacks('disadvantage'),
      { m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'disadvantage' },
    ],
  }),
  A.status('prone', {
    icon: 'prone',
    groups: COND,
    modifiers: [
      ownAttacks('disadvantage'),
      { ...attacksAgainst('advantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '<=', d: { ft: 5 } } },
      { ...attacksAgainst('disadvantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '>', d: { ft: 5 } } },
    ],
  }),
  A.status('restrained', {
    icon: 'restrained',
    groups: COND,
    modifiers: [
      speedZero,
      attacksAgainst('advantage'),
      ownAttacks('disadvantage'),
      { m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'disadvantage' },
    ],
  }),
  A.status('stunned', {
    icon: 'stunned',
    groups: COND,
    implies: ['incapacitated'],
    modifiers: [...failsStrDexSaves, attacksAgainst('advantage')],
  }),
  A.status('unconscious', {
    icon: 'unconscious',
    groups: COND,
    implies: ['incapacitated', 'prone'],
    modifiers: [speedZero, ...failsStrDexSaves, attacksAgainst('advantage'), critWithin5ft],
  }),
];

export const statuses: StatusDef[] = [
  ...conditions,
  // Действия.
  A.status('dashing', { icon: 'dash', modifiers: [{ m: 'speed', multiply: 2 }] }),
  A.status('disengaged', { icon: 'disengage' }),
  A.status('dodging', {
    icon: 'dodge',
    modifiers: [
      attacksAgainst('disadvantage'),
      { m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'advantage' },
    ],
    endsOn: [{ event: 'statusApplied', if: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } }],
  }),
  A.status('hidden', {
    icon: 'hide',
    implies: ['invisible'],
    endsOn: [{ event: 'attackRolled' }, { event: 'actionDeclared', if: { p: 'action', isSpell: true } }],
  }),
  A.status('distracted', {
    icon: 'help',
    modifiers: [attacksAgainst('advantage')],
    endsOn: [{ event: 'attackRolled' }],
  }),
  A.status('assisted', {
    icon: 'help',
    modifiers: [{ m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'advantage' }],
  }),
  A.status('steadyAim', {
    icon: 'steady-aim',
    modifiers: [ownAttacks('advantage'), speedZero],
  }),
  // Мастерство оружия.
  A.status('sapped', {
    icon: 'sapped',
    groups: ['mastery'],
    modifiers: [ownAttacks('disadvantage')],
    endsOn: [{ event: 'attackRolled' }],
  }),
  A.status('vexed', {
    icon: 'vexed',
    groups: ['mastery'],
    modifiers: [attacksAgainst('advantage')],
    endsOn: [{ event: 'attackRolled' }],
  }),
  A.status('slowed', { icon: 'slowed', groups: ['mastery'], modifiers: [{ m: 'speed', add: { ft: -10 } }] }),
  // Заклинания и умения.
  A.status('bless', {
    icon: 'bless',
    groups: ['magical'],
    modifiers: [
      { m: 'rollBonus', on: { roll: 'attack', side: 'by' }, value: { dice: '1d4' } },
      { m: 'rollBonus', on: { roll: 'save' }, value: { dice: '1d4' } },
    ],
  }),
  A.status('guided', {
    icon: 'guiding-bolt',
    groups: ['magical'],
    modifiers: [attacksAgainst('advantage')],
    endsOn: [{ event: 'attackRolled' }],
  }),
  A.status('chilled', { icon: 'ray-of-frost', groups: ['magical'], modifiers: [{ m: 'speed', add: { ft: -10 } }] }),
  A.status('shieldSpell', { icon: 'shield', groups: ['magical'], modifiers: [{ m: 'ac', add: 5 }] }),
  A.status('turned', {
    icon: 'turn-undead',
    groups: ['magical'],
    implies: ['frightened', 'incapacitated'],
    endsOn: [{ event: 'damageTaken' }],
  }),
  A.status('holdPerson', {
    icon: 'hold-person',
    groups: ['magical'],
    implies: ['paralyzed'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  }),
];
