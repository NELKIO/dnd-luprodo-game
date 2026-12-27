/**
 * Фичи, реакции, ресурсы, макро-условия и таблицы `core-srd521`.
 * Фичи без модификаторов и триггеров описательны: их механику ведут выборы класса или конвейер (A4).
 */
import type {
  ConditionDef,
  DamageType,
  Effect,
  FeatureDef,
  ReactionDef,
  ResourceDef,
  ScaleTable,
} from '@luprodo/rules';
import type { WithProvenance } from '../../src/pack';
import { A, restoreOne } from './shared';

// Keep a single trigger/turn counter even when the player switches elements between attacks.
function strikeDamage(id: string, base: DamageType, options: DamageType[]): Effect {
  const hit = (type: DamageType): Effect => ({
    e: 'damage',
    to: 'target',
    amount:
      id === 'divineStrike'
        ? { table: 'divineStrikeDice', by: { classLevel: 'cleric' } }
        : { table: 'primalStrikeDice', by: { classLevel: 'druid' } },
    type,
  });
  return options.reduce<Effect>(
    (fallback, type) => ({
      e: 'if',
      cond: { p: 'hasStatus', who: 'self', status: `${id}_${type}` },
      // biome-ignore lint/suspicious/noThenProperty: Effect branch
      then: [hit(type)],
      else: [fallback],
    }),
    hit(base),
  );
}

export const features: FeatureDef[] = [
  A.feature('mysticArcanum6', { origin: 'class', grants: { resources: [{ res: 'mysticArcanum6', max: 1 }] } }),
  A.feature('mysticArcanum7', { origin: 'class', grants: { resources: [{ res: 'mysticArcanum7', max: 1 }] } }),
  A.feature('extraAttack', { origin: 'class', modifiers: [{ m: 'resourceMax', res: 'attack', add: 1 }] }),
  A.feature('brutalStrike', {
    origin: 'class',
    grants: { actions: ['brutalStrike'] },
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [
            { p: 'hasStatus', who: 'self', status: 'brutalReady' },
            { p: 'hasStatus', who: 'self', status: 'reckless' },
            { p: 'attack', kind: 'melee', via: 'weapon' },
            { p: 'isOwnTurn', who: 'self' },
            { not: { p: 'rollHad', mode: 'disadvantage' } },
          ],
        },
        do: [
          { e: 'damage', to: 'target', amount: { dice: '1d10' }, type: 'weapon' },
          {
            e: 'if',
            cond: { p: 'hasStatus', who: 'self', status: 'hamstringReady' },
            // biome-ignore lint/suspicious/noThenProperty: effect branch
            then: [
              {
                e: 'applyStatus',
                status: 'hamstrung',
                to: 'target',
                duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
              },
            ],
            else: [
              {
                e: 'if',
                cond: { p: 'hasStatus', who: 'self', status: 'sunderingReady' },
                // biome-ignore lint/suspicious/noThenProperty: effect branch
                then: [
                  {
                    e: 'applyStatus',
                    to: 'target',
                    status: 'sunderingBlow',
                    duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
                  },
                ],
                else: [
                  {
                    e: 'if',
                    cond: { p: 'hasStatus', who: 'self', status: 'staggeringReady' },
                    // biome-ignore lint/suspicious/noThenProperty: effect branch
                    then: ['staggeringBlow', 'staggeredSave'].map(
                      (status): Effect => ({
                        e: 'applyStatus',
                        to: 'target',
                        status,
                        duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
                      }),
                    ),
                    else: [{ e: 'move', kind: 'push', who: 'target', from: 'self', d: { ft: 15 } }],
                  },
                ],
              },
            ],
          },
        ],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('improvedBrutalStrike', { origin: 'class', modifiers: [{ m: 'tag', tags: ['improvedBrutalStrike'] }] }),
  A.feature('persistentRage', { origin: 'class', modifiers: [{ m: 'tag', tags: ['persistentRage'] }] }),
  A.feature('tacticalMaster', {
    origin: 'class',
    grants: { actions: ['tacticalPush', 'tacticalSlow', 'tacticalSap'] },
  }),
  A.feature('twoExtraAttacks', { origin: 'class', modifiers: [{ m: 'resourceMax', res: 'attack', add: 1 }] }),
  A.feature('studiedAttacks', {
    origin: 'class',
    triggers: [
      {
        on: 'attackMissed',
        as: 'actor',
        do: [
          {
            e: 'applyStatus',
            to: 'target',
            status: 'studiedAttacks',
            duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
          },
        ],
      },
    ],
  }),
  A.feature('restoringTouch', { origin: 'class' }),
  A.feature('relentlessHunter', { origin: 'class' }),
  A.feature('improvedBlessedStrikes', {
    origin: 'class',
    triggers: [
      {
        on: 'damageDealt',
        as: 'actor',
        if: {
          all: [{ p: 'hasFeature', who: 'self', feature: 'potentSpellcastingCleric' }, { ref: 'clericDamageCantrip' }],
        },
        do: [
          {
            e: 'grantAction',
            action: 'improvedBlessedStrikes',
            uses: 1,
            until: { until: 'endOfTurn', whose: 'self', which: 'current' },
          },
        ],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('improvedCunningStrike', { origin: 'class', modifiers: [{ m: 'tag', tags: ['improvedCunningStrike'] }] }),
  A.feature('slipperyMind', { origin: 'class', modifiers: [{ m: 'proficiency', in: ['save:wis', 'save:cha'] }] }),
  A.feature('auraOfCourage', {
    origin: 'class',
    aura: {
      id: 'auraOfCourage',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [{ m: 'conditionImmunity', conditions: ['frightened'] }],
    },
  }),
  A.feature('expertiseRanger', { origin: 'class', modifiers: [{ m: 'tag', tags: ['expertiseRanger'] }] }),
  A.feature('acrobaticMovement', {
    origin: 'class',
    modifiers: [
      {
        m: 'tag',
        tags: ['ignoreDifficultTerrain'],
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
  }),
  A.feature('heightenedFocus', {
    origin: 'class',
    modifiers: [
      {
        m: 'speed',
        add: { ft: 5 },
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
  }),
  A.feature('deflectEnergy', { origin: 'class', modifiers: [{ m: 'tag', tags: ['deflectEnergy'] }] }),
  A.feature('disciplinedSurvivor', {
    origin: 'class',
    modifiers: [
      { m: 'proficiency', in: ['save:str', 'save:dex', 'save:con', 'save:int', 'save:wis', 'save:cha'] },
      {
        m: 'speed',
        add: { ft: 5 },
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
  }),
  A.feature('perfectFocus', { origin: 'class', modifiers: [{ m: 'tag', tags: ['perfectFocus'] }] }),
  A.feature('magicalSecrets', { origin: 'class', modifiers: [{ m: 'tag', tags: ['magicalSecrets'] }] }),
  A.feature('metamagicUpgrade', { origin: 'class', modifiers: [{ m: 'tag', tags: ['metamagicUpgrade'] }] }),

  A.feature('uncannyDodge', { origin: 'class', grants: { reactions: ['uncannyDodge'] } }),
  A.feature('layOnHands', {
    origin: 'class',
    grants: {
      actions: ['layOnHands'],
      resources: [{ res: 'layOnHands', max: { mul: [{ level: { class: 'paladin' } }, 5] } }],
    },
  }),
  A.feature('paladinsSmite', {
    origin: 'class',
    grants: { actions: ['divineSmite'], resources: [{ res: 'paladinsSmiteFree', max: 1 }] },
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          any: [
            { p: 'attack', kind: 'melee', via: 'weapon' },
            { p: 'attack', via: 'unarmed' },
          ],
        },
        do: [
          {
            e: 'applyStatus',
            to: 'target',
            status: 'smiteOpening',
            duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
          },
        ],
      },
    ],
  }),
  A.feature('sacredWeapon', {
    origin: 'subclass',
    grants: { actions: ['sacredWeapon'], resources: [{ res: 'channelDivinity', max: 2 }] },
  }),
  A.feature('favoredEnemy', {
    origin: 'class',
    grants: {
      actions: ['huntersMark'],
      resources: [{ res: 'huntersMarkFree', max: { table: 'favoredEnemyUses', by: { classLevel: 'ranger' } } }],
    },
  }),
  A.feature('colossusSlayer', { origin: 'subclass' }),
  A.feature('asi', { origin: 'feat' }),
  A.feature('tough', { origin: 'feat', modifiers: [{ m: 'hpMax', add: { mul: [{ level: 'character' }, 2] } }] }),
  A.feature('archery', {
    origin: 'feat',
    modifiers: [
      {
        m: 'rollBonus',
        on: { roll: 'attack', side: 'by', attack: 'ranged' },
        value: 2,
        when: { p: 'attack', via: 'weapon' },
      },
    ],
  }),
  A.feature('twoWeaponFighting', { origin: 'feat' }),
  // ─── Воин ───
  A.feature('weaponMastery', { origin: 'class' }),
  A.feature('fightingStyle', { origin: 'class' }),
  A.feature('tacticalMind', { origin: 'class', grants: { reactions: ['tacticalMind'] } }),
  // ─── Плут ───
  A.feature('expertise', { origin: 'class' }),
  A.feature('cunningStrike', {
    origin: 'class',
    grants: { actions: ['cunningStrikeTrip', 'cunningStrikePoison', 'cunningStrikeWithdraw'] },
  }),
  A.feature('sneakAttack', {
    origin: 'class',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: { ref: 'sneakAttackEligible' },
        do: [
          {
            e: 'damage',
            to: 'target',
            amount: { table: 'sneakAttackDice', by: { classLevel: 'rogue' } },
            type: 'weapon',
          },
        ],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('thievesCant', { origin: 'class' }),
  A.feature('cunningAction', {
    origin: 'class',
    grants: { actions: ['cunningDash', 'cunningDisengage', 'cunningHide'] },
  }),
  // ─── Жрец ───
  A.feature('divineOrderProtector', {
    origin: 'class',
    modifiers: [{ m: 'proficiency', in: ['martial', 'heavy'] }],
  }),
  A.feature('divineOrderThaumaturge', {
    origin: 'class',
    modifiers: [
      {
        m: 'rollBonus',
        on: { roll: 'check', ability: 'int', skill: 'arcana' },
        value: { max: [1, { abilityMod: 'wis' }] },
      },
      {
        m: 'rollBonus',
        on: { roll: 'check', ability: 'int', skill: 'religion' },
        value: { max: [1, { abilityMod: 'wis' }] },
      },
    ],
  }),
  A.feature('channelDivinity', {
    origin: 'class',
    grants: {
      actions: ['turnUndead', 'divineSpark'],
      resources: [{ res: 'channelDivinity', max: { table: 'channelDivinityUses', by: { classLevel: 'cleric' } } }],
    },
  }),
  // Домен Жизни. Ограничение раз в ход — упрощение: исцеление по нескольким целям усиливает только первую.
  A.feature('discipleOfLife', {
    origin: 'subclass',
    triggers: [
      {
        on: 'healed',
        as: 'actor',
        // Срабатывает только на лечение заклинанием 1+ круга; собственное лечение черты — не действие-заклинание,
        // поэтому повторно её не запускает (лимит за ход не нужен).
        if: { p: 'action', isSpell: true, spellLevelMin: 1 },
        do: [{ e: 'heal', to: 'target', amount: { sum: [2, { table: 'slotLevel', by: 'slotLevel' }] } }],
      },
    ],
  }),
  A.feature('lifeDomainSpells', { origin: 'subclass', grants: { actions: ['bless', 'cureWounds'] } }),
  A.feature('preserveLife', { origin: 'subclass', grants: { actions: ['preserveLife'] } }),
  // ─── Волшебник ───
  A.feature('ritualAdept', { origin: 'class' }),
  A.feature('arcaneRecovery', {
    origin: 'class',
    grants: { resources: [{ res: 'arcaneRecovery', max: 1 }] },
  }),
  A.feature('scholar', { origin: 'class' }),
  // Extra book entries are chosen in the creator / at level-up, not always prepared.
  A.feature('evocationSavant', { origin: 'subclass' }),
  // Заговор с провалом спасброска наносит половину урона при успехе — метка для конвейера.
  A.feature('potentCantrip', { origin: 'subclass', modifiers: [{ m: 'tag', tags: ['potentCantrip'] }] }),
  // ─── Виды ───
  A.feature('resourceful', {
    origin: 'species',
    grants: { resources: [{ res: 'heroicInspiration', max: 1 }] },
  }),
  A.feature('skillful', { origin: 'species' }),
  A.feature('versatile', { origin: 'species' }),
  A.feature('darkvision', { origin: 'species', modifiers: [{ m: 'sense', sense: 'darkvision', range: { ft: 60 } }] }),
  A.feature('darkvisionSuperior', {
    origin: 'species',
    modifiers: [{ m: 'sense', sense: 'darkvision', range: { ft: 120 } }],
  }),
  A.feature('feyAncestry', { origin: 'species' }),
  A.feature('keenSenses', { origin: 'species', modifiers: [{ m: 'proficiency', in: ['perception'] }] }),
  A.feature('trance', { origin: 'species' }),
  A.feature('dwarvenResilience', {
    origin: 'species',
    modifiers: [{ m: 'resistance', types: ['poison'], level: 'resist' }],
  }),
  A.feature('dwarvenToughness', {
    origin: 'species',
    modifiers: [{ m: 'hpMax', add: { level: 'character' } }],
  }),
  A.feature('stonecunning', { origin: 'species' }),
  A.feature('brave', { origin: 'species' }),
  A.feature('halflingNimbleness', { origin: 'species' }),
  A.feature('luck', { origin: 'species' }),
  A.feature('naturallyStealthy', { origin: 'species' }),
  // Наследие Преисподней: сопротивление огню, Fire Bolt, с 3-го уровня персонажа — Hellish Rebuke раз в долгий отдых.
  A.feature('infernalLegacy', {
    origin: 'species',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
    grants: {
      actions: ['fireBolt'],
      reactions: ['hellishRebuke'],
      resources: [{ res: 'hellishRebuke', max: 1 }],
    },
  }),
  A.feature('otherworldlyPresence', { origin: 'species' }),
  A.feature('gnomishCunning', {
    origin: 'species',
    modifiers: [
      { m: 'rollMode', on: { roll: 'save', ability: 'int' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'wis' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'cha' }, mode: 'advantage' },
    ],
  }),
  // ─── Черты ───
  A.feature('alert', {
    origin: 'feat',
    modifiers: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: { pb: 'self' } }],
  }),
  A.feature('magicInitiate', { origin: 'feat' }),
  A.feature('skilled', { origin: 'feat' }),
  A.feature('defense', {
    origin: 'feat',
    modifiers: [{ m: 'ac', add: 1, when: { not: { p: 'armor', who: 'self', is: 'none' } } }],
  }),
  // ─── Монстры ───
  A.feature('packTactics', {
    origin: 'monster',
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'by' },
        mode: 'advantage',
        when: { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true },
      },
    ],
  }),
  A.feature('undeadNature', {
    origin: 'monster',
    modifiers: [
      { m: 'resistance', types: ['bludgeoning'], level: 'vulnerable' },
      { m: 'resistance', types: ['poison'], level: 'immune' },
      { m: 'conditionImmunity', conditions: ['poisoned', 'exhaustion'] },
      { m: 'sense', sense: 'darkvision', range: { ft: 60 } },
    ],
  }),
  // ─── Варвар ───
  A.feature('rage', {
    origin: 'class',
    grants: {
      actions: ['rage'],
      resources: [{ res: 'rage', max: { table: 'rageUses', by: { classLevel: 'barbarian' } } }],
    },
  }),
  A.feature('unarmoredDefenseBarbarian', {
    origin: 'class',
    modifiers: [
      { m: 'ac', formula: { base: 10, abilities: ['dex', 'con'] }, when: { p: 'armor', who: 'self', is: 'none' } },
    ],
  }),
  A.feature('dangerSense', {
    origin: 'class',
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'save', ability: 'dex' },
        mode: 'advantage',
        when: { not: { p: 'hasCondition', who: 'self', condition: 'incapacitated' } },
      },
    ],
  }),
  A.feature('recklessAttack', {
    origin: 'class',
    grants: { actions: ['recklessAttack'] },
  }),
  A.feature('fastMovement', {
    origin: 'class',
    modifiers: [{ m: 'speed', add: { ft: 10 }, when: { p: 'armor', who: 'self', is: 'notHeavy' } }],
  }),
  A.feature('frenzy', {
    origin: 'subclass',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [
            { p: 'hasStatus', who: 'self', status: 'rage' },
            { p: 'hasStatus', who: 'self', status: 'reckless' },
            { p: 'isOwnTurn', who: 'self' },
            { p: 'attack', kind: 'melee', via: 'weapon' },
          ],
        },
        do: [{ e: 'damage', to: 'target', amount: { dice: '2d6' }, type: 'weapon' }],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  // ─── Бард ───
  A.feature('bardicInspiration', {
    origin: 'class',
    grants: {
      actions: ['bardicInspiration'],
      resources: [{ res: 'bardicInspiration', max: { max: [1, { abilityMod: 'cha' }] } }],
    },
  }),
  A.feature('jackOfAllTrades', { origin: 'class' }),
  A.feature('fontOfInspiration', { origin: 'class', grants: { actions: ['fontOfInspiration'] } }),
  A.feature('cuttingWords', { origin: 'subclass', grants: { reactions: ['cuttingWords'] } }),
  A.feature('bonusProficienciesLore', {
    origin: 'subclass',
    modifiers: [{ m: 'proficiency', in: ['arcana', 'history', 'insight'] }],
  }),
  // ─── Друид ───
  A.feature('druidic', { origin: 'class' }),
  A.feature('wildShape', {
    origin: 'class',
    grants: {
      actions: ['wildShape'],
      resources: [{ res: 'wildShape', max: { table: 'wildShapeUses', by: { classLevel: 'druid' } } }],
    },
  }),
  A.feature('circleForms', {
    origin: 'subclass',
    modifiers: [
      {
        m: 'ac',
        formula: { base: 13, abilities: ['wis'] },
        when: { p: 'hasStatus', who: 'self', status: 'wildShape' },
      },
    ],
  }),
  // ─── Монах ───
  A.feature('martialArts', {
    origin: 'class',
    grants: { actions: ['martialArtsStrike'] },
  }),
  A.feature('unarmoredDefenseMonk', {
    origin: 'class',
    modifiers: [
      {
        m: 'ac',
        formula: { base: 10, abilities: ['dex', 'wis'] },
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
  }),
  A.feature('unarmoredMovement', {
    origin: 'class',
    modifiers: [
      {
        m: 'speed',
        add: { ft: 10 },
        when: {
          all: [
            { p: 'armor', who: 'self', is: 'none' },
            { p: 'wielding', who: 'self', shield: false },
          ],
        },
      },
    ],
  }),
  A.feature('monksFocus', {
    origin: 'class',
    grants: {
      actions: ['flurryOfBlows', 'patientDefense', 'stepOfTheWind'],
      resources: [{ res: 'focus', max: { level: { class: 'monk' } } }],
    },
  }),
  A.feature('deflectAttacks', {
    origin: 'class',
    grants: { reactions: ['deflectAttacks'] },
  }),
  A.feature('stunningStrike', {
    origin: 'class',
    grants: { actions: ['stunningStrike'] },
  }),
  A.feature('openHandTechnique', { origin: 'subclass' }),
  A.feature('uncannyMetabolism', { origin: 'class' }),
  A.feature('magicalCunning', { origin: 'class', grants: { actions: ['magicalCunning'] } }),
  // ─── Чародей ───
  A.feature('innateSorcery', {
    origin: 'class',
    grants: {
      actions: ['innateSorcery'],
      resources: [{ res: 'innateSorcery', max: 2 }],
    },
  }),
  A.feature('fontOfMagic', {
    origin: 'class',
    grants: {
      actions: ['convertSlot', 'createSlot'],
      resources: [{ res: 'sorceryPoints', max: { level: { class: 'sorcerer' } } }],
    },
  }),
  A.feature('metamagic', {
    origin: 'class',
    grants: { actions: ['quickenedSpell', 'empoweredSpell'] },
  }),
  A.feature('draconicResilience', {
    origin: 'subclass',
    modifiers: [
      { m: 'hpMax', add: { level: { class: 'sorcerer' } } },
      { m: 'ac', formula: { base: 10, abilities: ['dex', 'cha'] }, when: { p: 'armor', who: 'self', is: 'none' } },
    ],
  }),
  // ─── Колдун ───
  A.feature('pactMagic', { origin: 'class' }),
  A.feature('eldritchInvocations', { origin: 'class' }),
  A.feature('agonizingBlast', {
    origin: 'class',
    modifiers: [
      {
        m: 'damageBonus',
        on: { attack: 'spell' },
        type: 'force',
        value: { max: [1, { abilityMod: 'cha' }] },
        when: { p: 'action', id: 'eldritchBlast' },
      },
    ],
  }),
  A.feature('repellingBlast', {
    origin: 'class',
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: { p: 'action', id: 'eldritchBlast' },
        do: [{ e: 'move', who: 'target', kind: 'push', d: { ft: 10 }, from: 'self' }],
      },
    ],
  }),
  A.feature('darkOnesBlessing', {
    origin: 'subclass',
    triggers: [
      {
        on: 'reducedToZero',
        as: 'actor',
        if: { p: 'relation', a: 'self', b: 'target', is: 'enemy' },
        do: [
          {
            e: 'tempHp',
            to: 'self',
            amount: { sum: [{ max: [1, { abilityMod: 'cha' }] }, { level: { class: 'warlock' } }] },
          },
        ],
      },
    ],
  }),
  // ─── Классы и подклассы 6–8 уровней (SRD 5.2.1) ───
  A.feature('feralInstinct', {
    origin: 'class',
    modifiers: [{ m: 'rollMode', on: { roll: 'initiative' }, mode: 'advantage' }],
  }),
  A.feature('instinctivePounce', { origin: 'class' }),
  A.feature('countercharm', {
    origin: 'class',
    grants: { reactions: ['countercharm'] },
  }),
  A.feature('blessedStrikes', { origin: 'class' }),
  A.feature('divineStrike', {
    origin: 'class',
    grants: { actions: ['divineStrike'] },
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [
            { p: 'attack', via: 'weapon' },
            { p: 'isOwnTurn', who: 'self' },
          ],
        },
        do: [strikeDamage('divineStrike', 'radiant', ['necrotic'])],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('potentSpellcastingCleric', {
    origin: 'class',
    modifiers: [
      {
        m: 'damageBonus',
        on: { attack: 'spell' },
        value: { max: [1, { abilityMod: 'wis' }] },
        when: { ref: 'clericDamageCantrip' },
      },
    ],
  }),
  A.feature('elementalFury', { origin: 'class' }),
  A.feature('primalStrike', {
    origin: 'class',
    grants: { actions: ['primalStrike'] },
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        if: {
          all: [
            { p: 'isOwnTurn', who: 'self' },
            {
              any: [
                { p: 'attack', via: 'weapon' },
                {
                  all: [
                    { p: 'attack', via: 'unarmed' },
                    { p: 'hasStatus', who: 'self', status: 'wildShape' },
                  ],
                },
              ],
            },
          ],
        },
        do: [strikeDamage('primalStrike', 'lightning', ['cold', 'fire', 'thunder'])],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('potentSpellcastingDruid', {
    origin: 'class',
    modifiers: [
      {
        m: 'damageBonus',
        on: { attack: 'spell' },
        value: { max: [1, { abilityMod: 'wis' }] },
        when: {
          any: ['produceFlame', 'thornWhip', 'starryWisp', 'poisonSpray', 'thunderclap'].map((id) => ({
            p: 'action',
            id,
          })),
        },
      },
    ],
  }),
  A.feature('empoweredStrikes', {
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['empoweredStrikes'] }],
  }),
  A.feature('evasion', {
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['evasion'] }],
  }),
  A.feature('selfRestoration', {
    origin: 'class',
    triggers: [{ on: 'turnEnd', as: 'actor', do: restoreOne(['charmed', 'frightened', 'poisoned']) }],
  }),
  A.feature('auraOfProtection', {
    origin: 'class',
    aura: {
      id: 'auraOfProtection',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [
        {
          m: 'rollBonus',
          on: { roll: 'save', ability: 'all' },
          value: { max: [1, { abilityMod: 'cha', of: 'source' }] },
        },
      ],
    },
  }),
  A.feature('roving', {
    origin: 'class',
    modifiers: [{ m: 'speed', add: { ft: 10 }, when: { p: 'armor', who: 'self', is: 'notHeavy' } }],
  }),
  A.feature('reliableTalent', {
    origin: 'class',
    modifiers: [
      { m: 'tag', tags: ['reliableTalent'] },
      { m: 'minRoll', on: { roll: 'check', ability: 'all' }, min: 10, requiresProficiency: true },
    ],
  }),
  A.feature('sorceryIncarnate', {
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['sorceryIncarnate'] }],
    grants: { actions: ['sorceryIncarnate'] },
  }),
  A.feature('beguilingInfluence', {
    origin: 'class',
    modifiers: [{ m: 'proficiency', in: ['deception', 'persuasion'] }],
  }),
  A.feature('eldritchSight', {
    origin: 'class',
    modifiers: [
      { m: 'sense', sense: 'darkvision', range: { ft: 60 } },
      { m: 'proficiency', in: ['perception'] },
    ],
  }),
  // ─── Подклассы 6–7 уровней (SRD 5.2.1) ───
  A.feature('auraOfDevotion', {
    origin: 'subclass',
    aura: {
      id: 'auraOfDevotion',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [{ m: 'conditionImmunity', conditions: ['charmed', { group: 'charm' }] }],
    },
  }),
  A.feature('defensiveTactics', {
    origin: 'subclass',
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        if: { all: [{ p: 'attack' }, { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' }] },
        do: [
          {
            e: 'applyStatus',
            to: 'attacker',
            status: 'multiattackDefense',
            duration: { until: 'endOfTurn', whose: 'attacker', which: 'current' },
          },
        ],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('blessedHealer', {
    origin: 'subclass',
    triggers: [
      {
        on: 'healed',
        as: 'actor',
        if: {
          all: [
            { p: 'action', isSpell: true, spellLevelMin: 1 },
            { not: { p: 'relation', a: 'self', b: 'target', is: 'self' } },
          ],
        },
        do: [{ e: 'heal', to: 'self', amount: { sum: [2, { slotLevel: true }] } }],
        limit: { per: 'turn', count: 1 },
      },
    ],
  }),
  A.feature('sculptSpells', {
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['sculptSpells'] }],
  }),
  A.feature('mindlessRage', {
    origin: 'subclass',
    modifiers: [
      {
        m: 'conditionImmunity',
        conditions: ['charmed', 'frightened'],
        when: { p: 'hasStatus', who: 'self', status: 'rage' },
      },
    ],
  }),
  A.feature('magicalDiscoveries', { origin: 'subclass' }),
  A.feature('improvedCircleForms', {
    origin: 'subclass',
    modifiers: [
      { m: 'tag', tags: ['lunarRadiance'] },
      {
        m: 'rollBonus',
        on: { roll: 'save', ability: 'con' },
        value: { max: [1, { abilityMod: 'wis' }] },
      },
    ],
  }),
  A.feature('wholenessOfBody', {
    origin: 'subclass',
    grants: {
      actions: ['wholenessOfBody'],
      resources: [{ res: 'wholenessOfBody', max: { max: [1, { abilityMod: 'wis' }] } }],
    },
  }),
  ...(
    [
      ['elementalAffinity', 'fire'],
      ['affinityCold', 'cold'],
      ['affinityAcid', 'acid'],
      ['affinityLightning', 'lightning'],
      ['affinityPoison', 'poison'],
    ] as const
  ).map(([id, type]) =>
    A.feature(id, {
      origin: 'subclass',
      modifiers: [
        { m: 'resistance', types: [type], level: 'resist' },
        {
          m: 'damageBonus',
          on: { attack: 'spell' },
          oncePerCast: true,
          type,
          value: { abilityMod: 'cha' },
          when: {
            all: [
              { p: 'action', isSpell: true },
              { p: 'damageType', in: [type] },
            ],
          },
        },
      ],
    }),
  ),
  A.feature('darkOnesOwnLuck', {
    origin: 'subclass',
    grants: {
      reactions: ['darkOnesOwnLuck'],
      resources: [{ res: 'darkOnesOwnLuck', max: { max: [1, { abilityMod: 'cha' }] } }],
    },
  }),
  // ─── Призывы 4-го круга ───
  A.feature('guardianOfFaithAura', {
    origin: 'monster',
    aura: {
      id: 'guardianOfFaith',
      radius: { ft: 10 },
      affects: 'enemies',
      oncePerTurn: true,
      onEnter: [
        {
          e: 'save',
          who: 'target',
          ability: 'dex',
          dc: { spellSave: 'self' },
          onFail: [{ e: 'damage', to: 'target', type: 'radiant', amount: 20 }],
          onSuccess: [{ e: 'damage', to: 'target', type: 'radiant', amount: 10 }],
        },
      ],
      onTurnStart: [
        {
          e: 'save',
          who: 'target',
          ability: 'dex',
          dc: { spellSave: 'self' },
          onFail: [{ e: 'damage', to: 'target', type: 'radiant', amount: 20 }],
          onSuccess: [{ e: 'damage', to: 'target', type: 'radiant', amount: 10 }],
        },
      ],
    },
  }),
];

export const reactions: ReactionDef[] = [
  A.reaction('counterspell', {
    icon: 'counterspell',
    minSlotLevel: 3,
    window: 'beforeAction',
    scope: { observerWithin: { ft: 60 }, canSee: true },
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'source', is: 'enemy' },
        { p: 'action', isSpell: true },
      ],
    },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'spellSlot', amount: 1, level: 'chosenSlot' },
    ],
    prompt: 'ask',
    do: [
      {
        e: 'save',
        who: 'source',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'modifyWindow', op: 'interrupt' }],
      },
    ],
  }),
  A.reaction('uncannyDodge', {
    icon: 'dodge',
    window: 'beforeDamage',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'attack' },
        { p: 'canSee', who: 'self', target: 'attacker' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'ask',
    do: [{ e: 'modifyWindow', op: 'halveDamage' }],
  }),
  A.reaction('opportunityAttack', {
    window: 'leftReach',
    scope: { observerWithin: { ft: 5 } },
    if: { p: 'relation', a: 'observer', b: 'source', is: 'enemy' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'attack', with: 'main', target: 'source' }],
  }),
  // Заклинание Shield: +5 к КД до начала следующего хода, в том числе против сработавшей атаки.
  A.reaction('shield', {
    window: 'afterRoll',
    scope: 'self',
    if: { all: [{ p: 'attack' }, { p: 'outcome', is: 'hit' }] },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'spellSlot', amount: 1, level: 'chosenSlot' },
    ],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [
      {
        e: 'applyStatus',
        to: 'self',
        status: 'shieldSpell',
        duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
      },
    ],
  }),
  // Парирование монстра: +2 к КД против рукопашной атаки, если в руках оружие (броску атаки −2).
  A.reaction('parry', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { p: 'attack', kind: 'melee' },
        { p: 'outcome', is: 'hit' },
        { p: 'wielding', who: 'self', hand: 'main' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: -2 }],
  }),
  A.reaction('hellishRebuke', {
    minSlotLevel: 1,
    window: 'afterDamage',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
        { p: 'canSee', who: 'self', target: 'attacker' },
        { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 60 } },
      ],
    },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'hellishRebuke', amount: 1 },
    ],
    prompt: 'ask',
    do: [
      {
        e: 'save',
        who: 'attacker',
        ability: 'dex',
        dc: { spellSave: 'self' },
        onFail: [
          {
            e: 'damage',
            to: 'attacker',
            amount: { table: 'hellishRebukeDice', by: 'slotLevel' },
            type: 'fire',
          },
        ],
        onSuccess: [
          {
            e: 'damage',
            to: 'attacker',
            amount: { half: { table: 'hellishRebukeDice', by: 'slotLevel' } },
            type: 'fire',
          },
        ],
      },
    ],
  }),
  A.reaction('cuttingWords', {
    icon: 'bardic-inspiration',
    window: 'afterRoll',
    scope: { observerWithin: { ft: 60 }, canSee: true },
    if: {
      all: [{ p: 'relation', a: 'self', b: 'attacker', is: 'enemy' }, { p: 'attack' }, { p: 'outcome', is: 'hit' }],
    },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'bardicInspiration', amount: 1 },
    ],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { mul: [{ resourceDie: 'bardicInspiration' }, -1] } }],
  }),
  // Resolved after regular reactions, alongside Indomitable, without spending a reaction.
  A.reaction('disciplinedSurvivor', {
    icon: 'disciplined-survivor',
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [{ res: 'focus', amount: 1 }],
    prompt: 'ask',
    do: [{ e: 'adjustRoll', reroll: 'all', keep: 'new' }],
  }),
  // Prompt metadata only: the pipeline supplies the chosen effect, target and dice.
  ...(['deflectRedirect', 'openHandTechnique', 'cunningStrike', 'uncannyMetabolism'] as const).map((id) =>
    A.reaction(id, {
      icon: id === 'cunningStrike' ? 'disengage' : 'dodge',
      window: id === 'uncannyMetabolism' ? 'turnStart' : id === 'deflectRedirect' ? 'afterDamage' : 'onHit',
      scope: 'self',
      if: { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
      cost: id === 'deflectRedirect' ? [{ res: 'focus', amount: 1 }] : [],
      prompt: 'ask',
      do: [{ e: 'adjustRoll' }],
    }),
  ),
  A.reaction('deflectAttacks', {
    icon: 'dodge',
    window: 'beforeDamage',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'attack' },
        {
          any: [
            { p: 'damageType', in: ['bludgeoning', 'piercing', 'slashing'] },
            { p: 'hasFeature', who: 'self', feature: 'deflectEnergy' },
          ],
        },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'ask',
    do: [
      {
        e: 'modifyWindow',
        op: 'reduceDamage',
        amount: { sum: [{ dice: '1d10' }, { abilityMod: 'dex' }, { level: { class: 'monk' } }] },
      },
    ],
  }),
  A.reaction('tacticalMind', {
    icon: 'second-wind',
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { not: { p: 'attack' } },
        { not: { p: 'outcome', is: 'saveFailed' } },
        { not: { p: 'outcome', is: 'saveSucceeded' } },
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
      ],
    },
    cost: [{ res: 'secondWind', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { dice: '1d10' } }],
  }),
  A.reaction('bardicInspiration', {
    icon: 'bardic-inspiration',
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'hasStatus', who: 'self', status: { group: 'inspirationDie' } },
    cost: [],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [
      { e: 'adjustRoll', add: { resourceDie: 'bardicInspiration' } },
      { e: 'removeStatus', from: 'self', status: { group: 'inspirationDie' } },
    ],
  }),
  A.reaction('countercharm', {
    icon: 'countercharm',
    window: 'afterRoll',
    scope: { observerWithin: { ft: 30 } },
    if: {
      all: [
        {
          any: [
            { p: 'relation', a: 'self', b: 'target', is: 'self' },
            { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          ],
        },
        { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 30 } },
        { p: 'outcome', is: 'saveFailed' },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [
      { e: 'adjustRoll', reroll: 'one', keep: 'new' },
      { e: 'adjustRoll', reroll: 'one', keep: 'best' },
    ],
  }),
  A.reaction('darkOnesOwnLuck', {
    icon: 'dark-ones-own-luck',
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { not: { p: 'attack' } },
        {
          any: [
            {
              all: [
                { p: 'outcome', is: 'saveFailed' },
                { p: 'relation', a: 'self', b: 'target', is: 'self' },
              ],
            },
            {
              all: [
                { not: { p: 'outcome', is: 'saveSucceeded' } },
                { not: { p: 'outcome', is: 'saveFailed' } },
                { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
              ],
            },
          ],
        },
      ],
    },
    cost: [{ res: 'darkOnesOwnLuck', amount: 1 }],
    prompt: 'ask',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: { dice: '1d10' } }],
  }),
];

export const resources: ResourceDef[] = [
  A.resource('layOnHands', {
    max: { mul: [{ level: { class: 'paladin' } }, 5] },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('spellSlot', { max: 0, recharge: 'longRest', levels: 9, ui: { panel: true } }),
  A.resource('huntersMarkFree', {
    max: { table: 'favoredEnemyUses', by: { classLevel: 'ranger' } },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('paladinsSmiteFree', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('secondWind', {
    shortRestRestore: 1,
    max: { table: 'secondWindUses', by: { classLevel: 'fighter' } },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('actionSurge', { max: 1, recharge: 'shortRest', ui: { panel: true } }),
  A.resource('mysticArcanum6', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('mysticArcanum7', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('channelDivinity', {
    shortRestRestore: 1,
    max: { table: 'channelDivinityUses', by: { classLevel: 'cleric' } },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('arcaneRecovery', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('heroicInspiration', { max: 1, recharge: 'longRest', ui: { panel: true } }),
  A.resource('hellishRebuke', { max: 1, recharge: 'longRest', ui: { panel: false } }),
  A.resource('rage', {
    shortRestRestore: 1,
    max: { table: 'rageUses', by: { classLevel: 'barbarian' } },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('bardicInspiration', {
    max: { max: [1, { abilityMod: 'cha' }] },
    recharge: 'longRest',
    die: { table: 'bardicInspirationDie' },
    ui: { panel: true },
  }),
  A.resource('wildShape', {
    max: { table: 'wildShapeUses', by: { classLevel: 'druid' } },
    recharge: 'longRest',
    shortRestRestore: 1,
    ui: { panel: true },
  }),
  A.resource('focus', {
    max: { level: { class: 'monk' } },
    recharge: 'shortRest',
    ui: { panel: true },
  }),
  A.resource('innateSorcery', { max: 2, recharge: 'longRest', ui: { panel: true } }),
  A.resource('sorceryPoints', {
    max: { level: { class: 'sorcerer' } },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('wholenessOfBody', {
    max: { max: [1, { abilityMod: 'wis' }] },
    recharge: 'longRest',
    ui: { panel: true },
  }),
  A.resource('darkOnesOwnLuck', {
    max: { max: [1, { abilityMod: 'cha' }] },
    recharge: 'longRest',
    ui: { panel: true },
  }),
];

export const conditionDefs: WithProvenance<ConditionDef>[] = [
  A.conditionDef('charmFearSource', {
    any: ['turnUndead', 'dominateBeast', 'hypnoticPattern', 'phantasmalKiller'].map((id) => ({ p: 'action', id })),
  }),
  A.conditionDef('clericDamageCantrip', {
    any: [
      { p: 'action', id: 'sacredFlame' },
      { p: 'action', id: 'wordOfRadiance' },
    ],
  }),
  // Цель ранена: не больше половины максимума хитов, но жива.
  A.conditionDef('bloodied', {
    all: [
      { p: 'hp', who: 'target', cmp: '<=', value: { percent: 50 } },
      { p: 'hp', who: 'target', cmp: '>', value: 0 },
    ],
  }),
  // Скрытая атака 2024: оружие с Finesse или дальнобойное; преимущество — или союзник рядом с целью без помехи.
  A.conditionDef('sneakAttackEligible', {
    all: [
      { p: 'attack', via: 'weapon' },
      {
        any: [
          { p: 'attack', kind: 'ranged', via: 'weapon' },
          { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['finesse'] } },
        ],
      },
      { not: { p: 'rollHad', mode: 'disadvantage' } },
      {
        any: [
          { p: 'rollHad', mode: 'advantage' },
          { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true },
        ],
      },
    ],
  }),
];

/** Ячейки полного заклинателя 2024 по уровню класса: `fullCasterSlotsN` — ячейки N-го круга. */
const FULL_CASTER: [number, number[]][] = [
  [1, [2]],
  [2, [3]],
  [3, [4, 2]],
  [4, [4, 3]],
  [5, [4, 3, 2]],
  [6, [4, 3, 3]],
  [7, [4, 3, 3, 1]],
  [8, [4, 3, 3, 2]],
  [9, [4, 3, 3, 3, 1]],
  [10, [4, 3, 3, 3, 2]],
  [11, [4, 3, 3, 3, 2, 1]],
  [13, [4, 3, 3, 3, 2, 1, 1]],
  [15, [4, 3, 3, 3, 2, 1, 1, 1]],
  [17, [4, 3, 3, 3, 2, 1, 1, 1, 1]],
  [18, [4, 3, 3, 3, 3, 1, 1, 1, 1]],
  [19, [4, 3, 3, 3, 3, 2, 1, 1, 1]],
  [20, [4, 3, 3, 3, 3, 2, 2, 1, 1]],
];

function slotTable(circle: number): WithProvenance<ScaleTable> {
  const points: ScaleTable['points'] = [];
  let last: number | undefined;
  for (const [level, slots] of FULL_CASTER) {
    const v = slots[circle - 1] ?? 0;
    if (v !== last) points.push({ at: level, value: v });
    last = v;
  }
  return A.table(`fullCasterSlots${circle}`, points);
}

export const scaleTables: WithProvenance<ScaleTable>[] = [
  A.table('primalStrikeDice', [
    { at: 7, value: '1d8' },
    { at: 15, value: '2d8' },
  ]),
  A.table('divineStrikeDice', [
    { at: 1, value: '1d8' },
    { at: 14, value: '2d8' },
  ]),
  A.table('halfCasterSlots1', [
    { at: 1, value: 2 },
    { at: 3, value: 3 },
    { at: 5, value: 4 },
  ]),
  A.table('halfCasterSlots2', [
    { at: 1, value: 0 },
    { at: 5, value: 2 },
    { at: 7, value: 3 },
  ]),
  A.table('halfCasterSlots3', [
    { at: 1, value: 0 },
    { at: 9, value: 2 },
    { at: 11, value: 3 },
  ]),
  A.table('halfCasterSlots4', [
    { at: 1, value: 0 },
    { at: 13, value: 1 },
    { at: 15, value: 2 },
  ]),
  A.table(
    'cunningStrikeDice',
    Array.from({ length: 8 }, (_, i) => ({ at: 5 + 2 * i, value: `${i + 2}d6` })),
  ),
  A.table(
    'doubleCunningStrikeDice',
    Array.from({ length: 5 }, (_, i) => ({ at: 11 + i * 2, value: `${i + 4}d6` })),
  ),
  A.table('sneakAttackDice', [
    { at: 1, value: '1d6' },
    { at: 3, value: '2d6' },
    { at: 5, value: '3d6' },
    { at: 7, value: '4d6' },
    { at: 9, value: '5d6' },
    { at: 11, value: '6d6' },
    { at: 13, value: '7d6' },
    { at: 15, value: '8d6' },
    { at: 17, value: '9d6' },
    { at: 19, value: '10d6' },
  ]),
  A.table('favoredEnemyUses', [
    { at: 1, value: 2 },
    { at: 5, value: 3 },
    { at: 9, value: 4 },
    { at: 13, value: 5 },
    { at: 17, value: 6 },
  ]),
  A.table(
    'spiritualWeaponDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(1, at - 1)}d8` })),
  ),
  A.table(
    'moonbeamDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(2, at)}d10` })),
  ),
  A.table(
    'hadarDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(2, at - 1)}d6` })),
  ),
  A.table('secondWindUses', [
    { at: 1, value: 2 },
    { at: 4, value: 3 },
    { at: 10, value: 4 },
  ]),
  A.table('weaponMasteryFighter', [
    { at: 1, value: 3 },
    { at: 4, value: 4 },
    { at: 10, value: 5 },
    { at: 16, value: 6 },
  ]),
  A.table('channelDivinityUses', [
    { at: 1, value: 0 },
    { at: 2, value: 2 },
    { at: 6, value: 3 },
    { at: 18, value: 4 },
  ]),
  A.table('divineSparkDice', [
    { at: 1, value: '1d8' },
    { at: 7, value: '2d8' },
    { at: 13, value: '3d8' },
    { at: 18, value: '4d8' },
  ]),
  A.table('rageUses', [
    { at: 1, value: 2 },
    { at: 3, value: 3 },
    { at: 6, value: 4 },
    { at: 12, value: 5 },
    { at: 17, value: 6 },
  ]),
  A.table('rageDamage', [
    { at: 1, value: 2 },
    { at: 9, value: 3 },
    { at: 16, value: 4 },
  ]),
  A.table('weaponMasteryBarbarian', [
    { at: 1, value: 2 },
    { at: 4, value: 3 },
    { at: 10, value: 4 },
  ]),
  A.table('bardicInspirationDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
    { at: 10, value: '1d10' },
    { at: 15, value: '1d12' },
  ]),
  A.table('wildShapeUses', [
    { at: 1, value: 0 },
    { at: 2, value: 2 },
    { at: 6, value: 3 },
    { at: 17, value: 4 },
  ]),
  A.table('hellishRebukeDice', [
    { at: 0, value: '2d10' },
    { at: 2, value: '3d10' },
    { at: 3, value: '4d10' },
    { at: 4, value: '5d10' },
    { at: 5, value: '6d10' },
    { at: 6, value: '7d10' },
    { at: 7, value: '8d10' },
    { at: 8, value: '9d10' },
    { at: 9, value: '10d10' },
  ]),
  A.table('unarmoredMovement', [
    { at: 1, value: 0 },
    { at: 2, value: 10 },
    { at: 6, value: 15 },
    { at: 10, value: 20 },
    { at: 14, value: 25 },
    { at: 18, value: 30 },
  ]),
  A.table('martialArtsDie', [
    { at: 1, value: '1d6' },
    { at: 5, value: '1d8' },
    { at: 11, value: '1d10' },
    { at: 17, value: '1d12' },
  ]),
  A.table('pactSlots1', [
    { at: 1, value: 1 },
    { at: 2, value: 2 },
    { at: 3, value: 0 },
  ]),
  A.table('pactSlots2', [
    { at: 1, value: 0 },
    { at: 3, value: 2 },
    { at: 5, value: 0 },
  ]),
  A.table('pactSlots3', [
    { at: 1, value: 0 },
    { at: 5, value: 2 },
    { at: 7, value: 0 },
  ]),
  A.table('pactSlots4', [
    { at: 1, value: 0 },
    { at: 7, value: 2 },
    { at: 9, value: 0 },
  ]),
  A.table('pactSlots5', [
    { at: 1, value: 0 },
    { at: 9, value: 2 },
    { at: 11, value: 3 },
  ]),
  A.table(
    'conjureMinorElementalsDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(2, at - 2)}d8` })),
  ),
  A.table(
    'conjureWoodlandBeingsDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(5, at + 1)}d8` })),
  ),
  A.table(
    'wallOfFireDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(5, at + 1)}d8` })),
  ),
  A.table(
    'phantasmalKillerDice',
    Array.from({ length: 10 }, (_, at) => ({ at, value: `${Math.max(4, at)}d10` })),
  ),
  // Тождественная таблица: `{ table: 'slotLevel', by: 'slotLevel' }` — круг ячейки как число.
  A.table(
    'slotLevel',
    Array.from({ length: 10 }, (_, i) => ({ at: i, value: i })),
  ),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(slotTable),
];
