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
import { interventionVariants } from '../core-srd521';
import { subclasses as coreSubclasses } from '../core-srd521/classes';
import { backgroundLists, backgrounds } from './backgrounds';
import {
  bladeSneakAttack,
  capActions,
  capFeatures,
  capHazards,
  capReactions,
  capResources,
  capStatuses,
} from './capstones18';
import { capLoc } from './capstones18Loc';
import { apexActions, apexFeatures, apexReactions, apexStatuses } from './capstones20';
import { apexLoc } from './capstones20Loc';
import {
  classOptionActions,
  classOptionCreatures,
  classOptionFeatures,
  classOptionLists,
  classOptionPatches,
  classOptionReactions,
  classOptionResources,
  classOptionStatuses,
  classOptionTables,
} from './classOptions';
import {
  featActions,
  featFeatures,
  featLists,
  featPatches,
  featReactions,
  featResources,
  tavernBrawler,
} from './feats';
import en from './loc.en.json';
import ru from './loc.ru.json';
import locClassesEn from './locClasses.en.json';
import locClassesRu from './locClasses.ru.json';
import locCoreEn from './locCore.en.json';
import locCoreRu from './locCore.ru.json';
import { polyActions, polyCreatures, polyVariants } from './polymorph18';
import {
  species,
  speciesActions,
  speciesFeatures,
  speciesLists,
  speciesPatches,
  speciesReactions,
  speciesResources,
  speciesTables,
} from './species';
import { spellCreatures } from './spellCreatures';
import { spellActionPatches, spellListsPatch, spellReactions, spells, spellTables } from './spells';
import { hazards, statuses } from './statuses';
import {
  subclassActionPatches,
  subclassActions,
  subclassCreatures,
  subclasses,
  subclassFeatures,
  subclassLists,
  subclassReactions,
  subclassResources,
  subclassStatuses,
  subclassTables,
} from './subclasses';

const A = authoring('extended-2024', XPHB);

const SUPERIORITY_DIE = { resourceDie: 'superiorityDice' } as const;

const { battleMasterManeuvers: maneuversPatch, ...externalClassListPatches } = classOptionPatches.lists;
const spellListPatches = Object.fromEntries(Object.entries(spellListsPatch).map(([id, items]) => [id, { items }]));

// Array patches replace levels wholesale, including any newly authored SRD tiers.
const seniorLevels = (id: string) => coreSubclasses.find((s) => s.id === id)?.levels.filter((l) => l.level >= 17) ?? [];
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
            choices: [
              { c: 'feature', from: 'battleMasterManeuvers', count: 3, id: 'maneuvers', replaceOn: 'levelUp' },
              { c: 'skills', from: 'fighterSkills', count: 1 },
            ],
          },
          {
            level: 7,
            grants: [{ feature: 'knowYourEnemy' }],
            choices: [{ c: 'feature', from: 'battleMasterManeuvers', count: 2, id: 'maneuvers', replaceOn: 'levelUp' }],
          },
          {
            level: 10,
            grants: [{ feature: 'improvedCombatSuperiority10' }],
            choices: [{ c: 'feature', from: 'battleMasterManeuvers', count: 2, id: 'maneuvers', replaceOn: 'levelUp' }],
          },
          {
            level: 15,
            grants: [{ feature: 'relentless' }],
            choices: [{ c: 'feature', from: 'battleMasterManeuvers', count: 2, id: 'maneuvers', replaceOn: 'levelUp' }],
          },
          { level: 18, grants: [{ feature: 'improvedCombatSuperiority' }] },
        ],
      }),
      A.subclass('assassin', {
        classId: 'rogue',
        levels: [
          { level: 3, grants: [{ feature: 'assassinate' }, { feature: 'assassinsTools' }] },
          { level: 9, grants: [{ feature: 'infiltrationExpertise' }] },
          { level: 13, grants: [{ feature: 'envenomWeapons' }] },
          { level: 17, grants: [{ feature: 'deathStrike' }] },
        ],
      }),
      ...subclasses,
    ],
    species: [...species],
    features: [
      A.feature('combatSuperiority', {
        origin: 'subclass',
        grants: {
          resources: [
            { res: 'superiorityDice', max: { table: 'superiorityDiceCount', by: { classLevel: 'fighter' } } },
          ],
        },
      }),
      A.feature('studentOfWar', {
        origin: 'subclass',
        modifiers: [{ m: 'proficiency', in: ['smithsTools'] }],
      }),
      A.feature('knowYourEnemy', {
        origin: 'subclass',
        grants: {
          actions: ['knowYourEnemy'],
          resources: [{ res: 'knowYourEnemy', max: 1 }],
        },
      }),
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
      tavernBrawler,
      ...speciesFeatures,
      ...featFeatures,
      ...classOptionFeatures,
      ...subclassFeatures,
      ...capFeatures,
      ...apexFeatures,
    ],
    actions: [
      // Приём «Подсечка»: атака оружием + кость превосходства к урону; спасбросок Силы или Опрокинутый.
      A.action('tripAttack', {
        icon: 'trip-attack',
        tags: ['attack', 'weapon', 'harmful'],
        economy: 'action',
        requires: { p: 'resource', who: 'self', res: 'superiorityDice', atLeast: 1 },
        targeting: { type: 'creature', range: 'reach' },
        resolution: { kind: 'attack', attack: 'meleeWeapon' },
        outcomes: {
          onHit: [
            {
              e: 'damage',
              amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }, SUPERIORITY_DIE] },
              type: 'weapon',
            },
            { e: 'resource', res: 'superiorityDice', delta: -1 },
            {
              e: 'if',
              cond: { p: 'size', who: 'target', cmp: '<=', size: 'large' },
              // biome-ignore lint/suspicious/noThenProperty: effect branch
              then: [
                {
                  e: 'save',
                  who: 'target',
                  ability: 'str',
                  dc: { formula: 'maneuver' },
                  onFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
                },
              ],
            },
          ],
        },
      }),
      A.action('knowYourEnemy', {
        icon: 'study',
        tags: ['harmful'],
        economy: 'bonus',
        costs: [{ res: 'knowYourEnemy', amount: 1 }],
        targeting: {
          type: 'creature',
          range: { ft: 30 },
          filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' },
        },
        resolution: { kind: 'auto' },
        outcomes: { always: [{ e: 'applyStatus', to: 'target', status: 'enemyAnalyzed', duration: { minutes: 1 } }] },
        variants: [
          A.variant('knowYourEnemy', 'free', { costs: [{ res: 'knowYourEnemy', amount: 1 }] }),
          A.variant('knowYourEnemy', 'superiorityDie', { costs: [{ res: 'superiorityDice', amount: 1 }] }),
        ],
      }),
      A.action('tollTheDead', {
        icon: 'toll-the-dead',
        tags: ['spell', 'cantrip', 'harmful'],
        economy: 'action',
        targeting: { type: 'creature', range: { ft: 60 } },
        resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
        outcomes: {
          onSaveFail: [{ e: 'damage', amount: { dice: '1d8' }, type: 'necrotic' }],
        },
        spell: {
          level: 0,
          school: 'necromancy',
          components: ['V', 'S'],
          duration: 'instant',
          cantripScaling: { at: [5, 11, 17], damageDice: '1d8' },
        },
      }),
      ...spells.map((action) => ({ ...action, ...subclassActionPatches[action.id] })),
      ...speciesActions,
      ...featActions,
      ...classOptionActions,
      ...capActions,
      ...apexActions,
      ...polyActions,
      ...subclassActions.map((action) => ({ ...action, ...subclassActionPatches[action.id] })),
    ],
    reactions: [
      // Ответный удар: враг промахнулся рукопашной атакой — атака по нему + кость превосходства к урону.
      A.reaction('riposte', {
        icon: 'riposte',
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
        icon: 'precision-attack',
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
      ...spellReactions,
      ...speciesReactions,
      ...featReactions,
      ...classOptionReactions,
      ...subclassReactions,
      ...capReactions,
      ...apexReactions,
    ],
    statuses: [
      A.status('enemyAnalyzed', {
        icon: 'study',
        modifiers: [
          {
            m: 'rollMode',
            on: { roll: 'attack', side: 'against' },
            mode: 'advantage',
            when: { p: 'relation', a: 'attacker', b: 'source', is: 'self' },
          },
        ],
        endsOn: [
          { event: 'attackRolled', as: 'target', if: { p: 'relation', a: 'attacker', b: 'source', is: 'self' } },
        ],
      }),
      ...statuses,
      ...classOptionStatuses,
      ...subclassStatuses,
      ...capStatuses,
      ...apexStatuses,
    ],
    hazards: [...hazards, ...capHazards],
    creatures: [...spellCreatures, ...classOptionCreatures, ...subclassCreatures, ...polyCreatures],
    resources: [
      A.resource('superiorityDice', {
        max: { table: 'superiorityDiceCount', by: { classLevel: 'fighter' } },
        recharge: 'shortRest',
        die: { table: 'superiorityDie' },
        ui: { panel: true },
      }),
      A.resource('knowYourEnemy', { max: 1, recharge: 'longRest', ui: { panel: true } }),
      ...speciesResources,
      ...featResources,
      ...classOptionResources,
      ...subclassResources,
      ...capResources,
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
      ...spellTables,
      ...speciesTables,
      ...classOptionTables,
      ...subclassTables,
    ],
    lists: [
      A.list('battleMasterManeuvers', maneuversPatch.items),
      A.list('nobleKit', []),
      A.list('sailorKit', ['dagger']),
      ...speciesLists,
      ...backgroundLists,
      ...featLists,
      ...classOptionLists,
      ...subclassLists,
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
      ...backgrounds,
    ],
  },
  patches: {
    actions: {
      ...spellActionPatches,
      ...classOptionPatches.actions,
      truePolymorph: { variants: polyVariants },
      divineIntervention: { variants: interventionVariants(spellListsPatch.clericSpells ?? [], spells) },
    },
    reactions: { ...classOptionPatches.reactions },
    statuses: { bardicInspiration: { stacking: { policy: 'replace' } } },
    features: { ...featPatches.features, ...classOptionPatches.features, sneakAttack: bladeSneakAttack },
    classes: { ...classOptionPatches.classes },
    subclasses: {
      lifeDomain: {
        levels: [
          {
            level: 3,
            grants: [
              { feature: 'discipleOfLife' },
              { feature: 'lifeDomainSpells' },
              { feature: 'preserveLife' },
              { action: 'aid' },
              { action: 'lesserRestoration' },
            ],
          },
          { level: 5, grants: [{ action: 'massHealingWord' }, { action: 'revivify' }] },
          { level: 6, grants: [{ feature: 'blessedHealer' }] },
          { level: 7, grants: [{ action: 'deathWard' }, { action: 'guardianOfFaith' }] },
          { level: 9, grants: [{ action: 'massCureWounds' }, { action: 'greaterRestoration' }] },
          ...seniorLevels('lifeDomain'),
        ],
      },
      fiend: {
        levels: [
          {
            level: 3,
            grants: [
              { feature: 'darkOnesBlessing' },
              { action: 'burningHands' },
              { action: 'command' },
              { action: 'scorchingRay' },
            ],
          },
          { level: 5, grants: [{ action: 'fireball' }, { action: 'stinkingCloud' }] },
          { level: 6, grants: [{ feature: 'darkOnesOwnLuck' }] },
          { level: 7, grants: [{ action: 'fireShield' }, { action: 'wallOfFire' }] },
          { level: 9, grants: [{ action: 'flameStrike' }, { action: 'insectPlague' }] },
          { level: 10, grants: [{ feature: 'fiendishResilience' }] },
          { level: 14, grants: [{ feature: 'hurlThroughHell' }] },
        ],
      },
      moon: {
        levels: [
          {
            level: 3,
            grants: [
              { feature: 'circleForms' },
              { action: 'cureWounds' },
              { action: 'moonbeam' },
              { action: 'starryWisp' },
            ],
          },
          { level: 5, grants: [{ action: 'conjureAnimals' }] },
          { level: 6, grants: [{ feature: 'improvedCircleForms' }] },
          { level: 7, grants: [{ action: 'fountOfMoonlight' }] },
          { level: 9, grants: [{ action: 'massCureWounds' }] },
          { level: 10, grants: [{ feature: 'moonlightStep' }] },
          { level: 14, grants: [{ feature: 'lunarForm' }] },
        ],
      },
      oathOfDevotion: {
        levels: [
          {
            level: 3,
            grants: [{ feature: 'sacredWeapon' }, { action: 'protectionFromEvilAndGood' }, { action: 'shieldOfFaith' }],
          },
          { level: 5, grants: [{ action: 'aid' }] },
          { level: 7, grants: [{ feature: 'auraOfDevotion' }] },
          { level: 9, grants: [{ action: 'beaconOfHope' }, { action: 'dispelMagic' }] },
          { level: 13, grants: [{ action: 'freedomOfMovement' }, { action: 'guardianOfFaith' }] },
          { level: 15, grants: [{ feature: 'smiteOfProtection' }] },
          ...seniorLevels('oathOfDevotion'),
        ],
      },
      draconic: {
        levels: [
          {
            level: 3,
            grants: [
              { feature: 'draconicResilience' },
              { action: 'chromaticOrb' },
              { action: 'command' },
              { action: 'alterSelf' },
            ],
          },
          { level: 5, grants: [{ action: 'fear' }, { action: 'fly' }] },
          {
            level: 6,
            choices: [{ c: 'feature', id: 'elementalAffinity', from: 'elementalAffinityOptions', count: 1 }],
          },
          { level: 7, grants: [{ action: 'arcaneEye' }, { action: 'charmMonster' }] },
          { level: 9, grants: [{ action: 'summonDragon' }] },
          { level: 14, grants: [{ feature: 'dragonWings' }] },
          ...seniorLevels('draconic'),
        ],
      },
    },
    conditionDefs: {
      clericDamageCantrip: {
        cond: { any: (spellListsPatch.clericCantrips ?? []).map((id) => ({ p: 'action', id })) },
      },
      charmFearSource: {
        cond: {
          any: [
            'turnUndead',
            'dominateBeast',
            'hypnoticPattern',
            'phantasmalKiller',
            'charmMonster',
            'charmPerson',
            'fear',
            'menacingAttack',
            'wrathfulSmite',
            'undeadTouch',
            'beguilingTwistStrike',
            'beguilingMagic',
            'celestialRevelation',
            'calmEmotions',
          ].map((id) => ({ p: 'action', id })),
        },
      },
      sneakAttackEligible: {
        cond: {
          all: [
            { p: 'attack', via: 'weapon' },
            {
              any: [
                { p: 'attack', kind: 'ranged', via: 'weapon' },
                { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['finesse'] } },
                { p: 'action', id: 'psychicBlades' },
                { p: 'action', id: 'psychicBladeOffhand' },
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
        },
      },
    },
    species: { ...speciesPatches },
    creatures: {
      eclipsePaladin: {
        actions: [
          'meleeAttack',
          'divineSmite',
          'searingSmite',
          'staggeringSmite',
          'mistyStep',
          'shieldOfFaith',
          'shove',
          'dash',
          'disengage',
          'search',
          'escapeGrapple',
          'escapeRestraint',
        ],
      },
      highInquisitor: {
        actions: [
          'multiattack',
          'meleeAttack',
          'sacredFlame',
          'healingWord',
          'holdPerson',
          'spiritGuardians',
          'dispelMagic',
          'banishment',
          'guardianOfFaith',
          'dash',
          'disengage',
          'search',
          'escapeGrapple',
          'escapeRestraint',
        ],
      },
    },
    lists: {
      ...spellListPatches,
      ...featPatches.lists,
      ...externalClassListPatches,
    },
  },
  loc: {
    ru: { ...ru, ...locCoreRu, ...locClassesRu, ...capLoc('ru'), ...apexLoc('ru') },
    en: { ...en, ...locCoreEn, ...locClassesEn, ...capLoc('en'), ...apexLoc('en') },
  },
};
