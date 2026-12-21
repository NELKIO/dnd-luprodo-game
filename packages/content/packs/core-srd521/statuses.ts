/**
 * Статусы `core-srd521`: 15 состояний 2024 и статусы действий, заклинаний и мастерства оружия.
 *
 * В `when` модификатора статуса и в `endsOn.if` роль `source` — тот, кто наложил статус (A4): так выражены
 * «только против схватившего» (Grappled), «пока источник страха на виду» (Frightened), «следующая атака
 * наложившего» (Vex) и «следующая атака союзника помогавшего» (Help). `endsOn.as` — чей бросок атаки снимает статус:
 * `actor` — бросок носителя (Sap, Hidden), `target` — бросок по носителю (Vex, Guiding Bolt, Help).
 */
import type { Condition, Modifier, StatusDef } from '@luprodo/rules';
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
/** Атакует наложивший статус. */
const BY_APPLIER: Condition = { p: 'relation', a: 'attacker', b: 'source', is: 'self' };
/** Атакует союзник наложившего (Help 2024: «следующая атака одного из ваших союзников»). */
const BY_APPLIER_ALLY: Condition = { p: 'relation', a: 'attacker', b: 'source', is: 'ally' };
/** Носитель видит источник статуса (Frightened). */
const SEES_SOURCE: Condition = { p: 'canSee', who: 'self', target: 'source' };
const when = (m: Modifier, cond: Condition): Modifier => ({ ...m, when: cond });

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
    // 6-й уровень — смерть.
    levels: { max: 6, onMax: [{ e: 'kill', who: 'self' }] },
    modifiers: [
      { m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true },
      { m: 'speed', add: { ft: -5 }, perLevel: true },
    ],
  }),
  A.status('frightened', {
    icon: 'frightened',
    groups: COND,
    modifiers: [
      when(ownAttacks('disadvantage'), SEES_SOURCE),
      { m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'disadvantage', when: SEES_SOURCE },
    ],
  }),
  A.status('grappled', {
    icon: 'grappled',
    groups: COND,
    // Помеха — на атаки по всем, кроме схватившего.
    modifiers: [
      speedZero,
      when(ownAttacks('disadvantage'), { not: { p: 'relation', a: 'target', b: 'source', is: 'self' } }),
    ],
  }),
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
      when(attacksAgainst('disadvantage'), { not: { p: 'canSee', who: 'attacker', target: 'self' } }),
      when(ownAttacks('advantage'), { not: { p: 'canSee', who: 'target', target: 'self' } }),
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
      { m: 'grant', actions: ['standUp'] },
      ownAttacks('disadvantage'),
      { ...attacksAgainst('advantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '<=', d: { ft: 5 } } },
      { ...attacksAgainst('disadvantage'), when: { p: 'distance', a: 'attacker', b: 'self', cmp: '>', d: { ft: 5 } } },
    ],
  }),
  A.status('restrained', {
    icon: 'restrained',
    groups: COND,
    modifiers: [
      { m: 'grant', actions: ['escapeRestraint'] },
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
  A.status('lethargic', {
    icon: 'haste',
    modifiers: [
      speedZero,
      { m: 'block', what: 'actions' },
      { m: 'block', what: 'bonusActions' },
      { m: 'block', what: 'reactions' },
    ],
    endsOn: [{ event: 'combatEnd' }],
  }),
  A.status('haste', {
    icon: 'haste',
    triggers: [
      {
        on: 'statusRemoved',
        do: [
          {
            e: 'applyStatus',
            to: 'self',
            status: 'lethargic',
            duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
          },
        ],
      },
    ],
    modifiers: [
      { m: 'ac', add: 2 },
      { m: 'speed', multiply: 2 },
      { m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'advantage' },
    ],
  }),
  A.status('spiritGuardians', { icon: 'spirit-guardians' }),
  A.status('huntersMark', { icon: 'hunters-mark', stacking: { policy: 'stackInstances' } }),
  A.status('shieldOfFaith', { icon: 'shield', modifiers: [{ m: 'ac', add: 2 }] }),
  A.status('smiteOpening', { icon: 'divine-smite' }),
  A.status('thornsOpening', { icon: 'hail-of-thorns' }),
  A.status('halfSpeed', { icon: 'slow', modifiers: [{ m: 'speed', multiply: 0.5 }] }),
  A.status('quickenedSpellReady', { icon: 'quickened-spell', endsOn: [{ event: 'combatEnd' }] }),
  A.status('hexCaster', {
    icon: 'hex',
    modifiers: [
      {
        m: 'damageBonus',
        on: {},
        type: 'necrotic',
        value: { dice: '1d6' },
        when: { p: 'hasStatus', who: 'target', status: 'hex', from: 'self' },
      },
    ],
  }),
  A.status('searing', {
    icon: 'searing-smite',
    endsOn: [{ saveAt: 'endOfTurn', ability: 'con', dc: { spellSave: 'source' } }],
  }),
  A.status('sacredWeapon', {
    icon: 'divine-smite',
    modifiers: [
      {
        m: 'rollBonus',
        on: { roll: 'attack', side: 'by', attack: 'melee' },
        value: { max: [1, { abilityMod: 'cha' }] },
      },
    ],
  }),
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
    endsOn: [
      { event: 'attackRolled', as: 'actor' },
      { event: 'actionDeclared', as: 'actor', if: { p: 'action', isSpell: true } },
    ],
  }),
  A.status('distracted', {
    icon: 'help',
    modifiers: [when(attacksAgainst('advantage'), BY_APPLIER_ALLY)],
    endsOn: [{ event: 'attackRolled', as: 'target', if: BY_APPLIER_ALLY }],
  }),
  A.status('assisted', {
    icon: 'help',
    modifiers: [{ m: 'rollMode', on: { roll: 'check', ability: 'all' }, mode: 'advantage' }],
    endsOn: [{ event: 'checkRolled', as: 'actor' }],
  }),
  A.status('steadyAim', {
    icon: 'steady-aim',
    modifiers: [ownAttacks('advantage'), speedZero],
    endsOn: [{ event: 'attackRolled', as: 'actor' }],
  }),
  // Мастерство оружия.
  A.status('sapped', {
    icon: 'sapped',
    groups: ['mastery'],
    modifiers: [ownAttacks('disadvantage')],
    endsOn: [{ event: 'attackRolled', as: 'actor' }],
  }),
  A.status('vexed', {
    icon: 'vexed',
    groups: ['mastery'],
    modifiers: [when(attacksAgainst('advantage'), BY_APPLIER)],
    endsOn: [{ event: 'attackRolled', as: 'target', if: BY_APPLIER }],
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
    // Guiding Bolt 2024: преимущество у следующей атаки по цели — чьей угодно.
    modifiers: [attacksAgainst('advantage')],
    endsOn: [{ event: 'attackRolled', as: 'target' }],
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
  // ─── 6 новых классов D&D 2024 ───
  A.status('rage', {
    icon: 'rage',
    modifiers: [
      {
        m: 'damageBonus',
        on: { attack: 'melee' },
        value: { table: 'rageDamage', by: { classLevel: 'barbarian' } },
        when: { p: 'attack', kind: 'melee' },
      },
      { m: 'resistance', types: ['bludgeoning', 'piercing', 'slashing'], level: 'resist' },
      { m: 'rollMode', on: { roll: 'check', ability: 'str' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'str' }, mode: 'advantage' },
      { m: 'block', what: 'spellcasting' },
    ],
    endsOn: [
      { event: 'statusApplied', if: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } },
      { event: 'combatEnd' },
    ],
  }),
  A.status('reckless', {
    icon: 'reckless',
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'by', attack: 'melee' }, mode: 'advantage' },
      attacksAgainst('advantage'),
    ],
  }),
  A.status('bardicInspiration', {
    icon: 'bardic-inspiration',
    modifiers: [{ m: 'rollBonus', on: { roll: 'd20Test' }, value: { resourceDie: 'bardicInspiration' } }],
    endsOn: [
      { event: 'attackRolled', as: 'actor' },
      { event: 'saveRolled', as: 'actor' },
      { event: 'checkRolled', as: 'actor' },
    ],
  }),
  A.status('viciousMockery', {
    icon: 'vicious-mockery',
    groups: ['magical'],
    modifiers: [ownAttacks('disadvantage')],
    endsOn: [{ event: 'attackRolled', as: 'actor' }],
  }),
  A.status('faerieFire', {
    icon: 'faerie-fire',
    groups: ['magical'],
    modifiers: [attacksAgainst('advantage')],
  }),
  A.status('hypnotized', {
    icon: 'hypnotic-pattern',
    groups: ['magical', 'charm'],
    implies: ['charmed', 'incapacitated'],
    modifiers: [speedZero],
    endsOn: [{ event: 'damageTaken' }],
  }),
  A.status('wildShape', {
    icon: 'wild-shape',
    modifiers: [
      { m: 'speed', add: { ft: 10 } },
      { m: 'block', what: 'spellcasting' },
      { m: 'ac', formula: { base: 13, abilities: [] } },
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'by' },
        mode: 'advantage',
        when: {
          all: [
            {
              any: [
                { p: 'action', id: 'beastBite' },
                { p: 'action', id: 'direBite' },
              ],
            },
            { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true },
          ],
        },
      },
    ],
    endsOn: [{ event: 'statusApplied', if: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } }],
  }),
  A.status('shillelagh', {
    icon: 'shillelagh',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['shillelagh'] }],
  }),
  A.status('innateSorcery', {
    icon: 'innate-sorcery',
    groups: ['magical'],
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'by', attack: 'spell' }, mode: 'advantage' },
      { m: 'tag', tags: ['innateSorcery'] },
    ],
  }),
  A.status('empoweredSpell', {
    icon: 'empowered-spell',
    groups: ['magical'],
    modifiers: [
      { m: 'damageBonus', on: { attack: 'spell' }, value: { max: [1, { abilityMod: 'cha' }] } },
      { m: 'rollBonus', on: { roll: 'attack', side: 'by', attack: 'spell' }, value: 1 },
    ],
    endsOn: [{ event: 'actionResolved', as: 'actor', if: { p: 'action', isSpell: true } }],
  }),
  A.status('hex', {
    icon: 'hex',
    groups: ['magical'],
    stacking: { policy: 'stackInstances' },
  }),
  A.status('armorOfAgathys', {
    icon: 'frost-armor',
    groups: ['magical'],
  }),
  // ─── Статусы новых заговоров D&D 2024 ───
  A.status('chillTouch', {
    icon: 'toll-the-dead',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['noHealing'] }],
  }),
  A.status('starryWisp', {
    icon: 'faerie-fire',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['illuminated'] }],
  }),
  A.status('mindSliver', {
    icon: 'vicious-mockery',
    groups: ['magical'],
    modifiers: [{ m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: { mul: [{ dice: '1d4' }, -1] } }],
    endsOn: [{ event: 'saveRolled', as: 'actor' }],
  }),
  A.status('bladeWard', {
    icon: 'shield',
    groups: ['magical'],
    modifiers: [{ m: 'rollBonus', on: { roll: 'attack', side: 'against' }, value: { mul: [{ dice: '1d4' }, -1] } }],
  }),
  A.status('guidance', {
    icon: 'bless',
    groups: ['magical'],
    modifiers: [{ m: 'rollBonus', on: { roll: 'check', ability: 'all' }, value: { dice: '1d4' } }],
  }),
  A.status('resistanceSpell', {
    icon: 'shield',
    groups: ['magical'],
    modifiers: [{ m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: { dice: '1d4' } }],
  }),
];
