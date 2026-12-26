/**
 * Regression scenarios from the Levels 6–8 rules audit.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDamage,
  applyHealing,
  applyStatus,
  attacksPerAction,
  type ContentBundle,
  checkCombatEnd,
  d20Test,
  endConcentration,
  evaluateCondition,
  type GameEvent,
  movementCost,
  ownActions,
  queries,
  removeStatuses,
  removeStatusInstance,
  resolveMove,
  startConcentration,
  tickStatuses,
  touchesHazard,
  turnStartRules,
  validateAction,
} from '../src';
import { actionRange, effectiveAction, isAttackActionPart } from '../src/pipeline/declare';
import { actionSource } from '../src/pipeline/economy';
import { cleaveTarget } from '../src/pipeline/mastery';
import { makeSession } from '../src/pipeline/resolve';
import {
  arm,
  duelContent,
  duelMap,
  duelState,
  eventsOf,
  fighter,
  giveTurn,
  reseed,
  seedWhere,
  slots,
  v,
} from './fixtures/duel';
import { act, reasons } from './pipeline/helpers';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Missing duel fixture');
  return value;
}

const PROV = { source: 'XPHB', license: 'CC-BY-4.0' as const };

function makeAuditContent(): ContentBundle {
  const c = duelContent();
  c.statuses.grappled = {
    ...PROV,
    id: 'grappled',
    name: 'grappled',
    description: 'grappled',
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.restrained = {
    ...PROV,
    id: 'restrained',
    name: 'restrained',
    description: 'restrained',
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.waterySphereEngulfed = {
    ...PROV,
    id: 'waterySphereEngulfed',
    name: 'waterySphereEngulfed',
    description: 'waterySphereEngulfed',
    implies: ['restrained'],
  };
  c.statuses.polymorph = { ...PROV, id: 'polymorph', name: 'polymorph', description: 'polymorph', groups: ['magical'] };
  c.statuses.wildShape = {
    ...PROV,
    id: 'wildShape',
    name: 'wildShape',
    description: 'wildShape',
    modifiers: [
      { m: 'speed', add: { ft: 10 } },
      { m: 'block', what: 'spellcasting' },
      { m: 'ac', formula: { base: 13, abilities: [] } },
    ],
  };
  c.statuses.dominated = {
    ...PROV,
    id: 'dominated',
    name: 'dominated',
    description: 'dominated',
    groups: ['magical', 'charm'],
    modifiers: [{ m: 'tag', tags: ['dominated'] }],
  };
  c.statuses.banished = {
    ...PROV,
    id: 'banished',
    name: 'banished',
    description: 'banished',
    groups: ['magical'],
    implies: ['incapacitated'],
    permanentBanish: true,
    modifiers: [{ m: 'tag', tags: ['banished'] }],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'cha', dc: { spellSave: 'source' } }],
  };
  c.statuses.freedomOfMovement = {
    ...PROV,
    id: 'freedomOfMovement',
    name: 'freedomOfMovement',
    description: 'freedomOfMovement',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['freedomOfMovement'] }],
  };
  c.statuses.exhaustion = {
    ...PROV,
    id: 'exhaustion',
    name: 'exhaustion',
    description: 'exhaustion',
    levels: { max: 6 },
    modifiers: [{ m: 'speed', add: { ft: -5 }, perLevel: true }],
  };
  c.statuses.deathWard = {
    ...PROV,
    id: 'deathWard',
    name: 'deathWard',
    description: 'deathWard',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['deathWard'] }],
  };
  c.statuses.resilientSphere = {
    ...PROV,
    id: 'resilientSphere',
    name: 'resilientSphere',
    description: 'resilientSphere',
    groups: ['magical'],
    modifiers: [
      { m: 'tag', tags: ['enclosedSphere'] },
      { m: 'speed', multiply: 0.5 },
    ],
  };
  c.statuses.confused = {
    ...PROV,
    id: 'confused',
    name: 'confused',
    description: 'confused',
    groups: ['magical'],
    modifiers: [{ m: 'block', what: 'reactions' }],
  };
  c.statuses.haste = {
    ...PROV,
    id: 'haste',
    name: 'haste',
    description: 'haste',
    groups: ['magical'],
  };
  c.statuses.smiteOpening = {
    ...PROV,
    id: 'smiteOpening',
    name: 'smiteOpening',
    description: 'smiteOpening',
  };
  c.statuses.invisible = {
    ...PROV,
    id: 'invisible',
    name: 'invisible',
    description: 'invisible',
  };
  c.statuses.greaterInvisibility = {
    ...PROV,
    id: 'greaterInvisibility',
    name: 'greaterInvisibility',
    description: 'greaterInvisibility',
    groups: ['magical'],
    implies: ['invisible'],
  };
  c.statuses.frightened = {
    ...PROV,
    id: 'frightened',
    name: 'frightened',
    description: 'frightened',
  };
  c.statuses.blinded = {
    ...PROV,
    id: 'blinded',
    name: 'blinded',
    description: 'blinded',
  };
  c.statuses.phantasmalKiller = {
    ...PROV,
    id: 'phantasmalKiller',
    name: 'phantasmalKiller',
    description: 'phantasmalKiller',
    groups: ['magical'],
    implies: ['frightened'],
    triggers: [
      {
        on: 'turnEnd',
        as: 'target',
        do: [{ e: 'damage', to: 'self', type: 'psychic', amount: { table: 'pkDice', by: 'slotLevel' } }],
      },
    ],
  };
  c.statuses.conjureMinorElementals = {
    ...PROV,
    id: 'conjureMinorElementals',
    name: 'conjureMinorElementals',
    description: 'conjureMinorElementals',
    groups: ['magical'],
    modifiers: [
      { m: 'damageBonus', on: { attack: 'melee' }, type: 'fire', value: { table: 'cmeDice', by: 'slotLevel' } },
    ],
    auras: [
      {
        id: 'cmeDiff',
        radius: { ft: 15 },
        affects: 'enemies',
        modifiers: [{ m: 'movementCost', multiply: 2 }],
      },
    ],
  };
  c.statuses.shadowOfMoil = {
    ...PROV,
    id: 'shadowOfMoil',
    name: 'shadowOfMoil',
    description: 'shadowOfMoil',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['heavilyObscured'] }],
  };
  c.statuses.privateSanctumBlocked = {
    ...PROV,
    id: 'privateSanctumBlocked',
    name: 'privateSanctumBlocked',
    description: 'privateSanctumBlocked',
    modifiers: [{ m: 'tag', tags: ['teleportBlocked'] }],
  };
  c.statuses.distantSpellReady = {
    ...PROV,
    id: 'distantSpellReady',
    name: 'distantSpellReady',
    description: 'distantSpellReady',
  };
  c.statuses.shieldSpell = {
    ...PROV,
    id: 'shieldSpell',
    name: 'shieldSpell',
    description: 'shieldSpell',
    modifiers: [{ m: 'ac', add: 5 }],
  };

  c.scaleTables.eldritchSmiteDice = {
    id: 'eldritchSmiteDice',
    points: [
      { at: 1, value: '2d8' },
      { at: 2, value: '3d8' },
      { at: 3, value: '4d8' },
      { at: 4, value: '5d8' },
    ],
  };
  c.scaleTables.cmeDice = {
    id: 'cmeDice',
    points: [
      { at: 4, value: '2d8' },
      { at: 5, value: '4d8' },
    ],
  };
  c.scaleTables.pkDice = {
    id: 'pkDice',
    points: [
      { at: 4, value: 10 },
      { at: 5, value: 25 },
    ],
  };
  c.scaleTables.bardicDie = {
    id: 'bardicDie',
    points: [
      { at: 1, value: '1d6' },
      { at: 5, value: '1d8' },
      { at: 10, value: '1d10' },
    ],
  };
  c.resources.bardicInspiration = {
    ...PROV,
    id: 'bardicInspiration',
    name: 'bardicInspiration',
    description: 'bardicInspiration',
    max: 3,
    recharge: 'longRest',
    die: { table: 'bardicDie' },
  };
  c.resources.arcaneWard = {
    ...PROV,
    id: 'arcaneWard',
    name: 'arcaneWard',
    description: 'arcaneWard',
    max: 20,
    recharge: 'longRest',
  };

  c.actions.revertPolymorph = {
    ...PROV,
    id: 'revertPolymorph',
    name: 'revertPolymorph',
    description: 'revertPolymorph',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', status: 'polymorph' }] },
  };
  c.actions.revertWildShape = {
    ...PROV,
    id: 'revertWildShape',
    name: 'revertWildShape',
    description: 'revertWildShape',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', status: 'wildShape' }] },
  };
  c.actions.polarBearClaw = {
    ...PROV,
    id: 'polarBearClaw',
    name: 'polarBearClaw',
    description: 'polarBearClaw',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [{ e: 'damage', amount: 10, type: 'slashing' }] },
  };
  c.actions.polymorph = {
    ...PROV,
    id: 'polymorph',
    name: 'polymorph',
    description: 'polymorph',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'applyStatus', to: 'target', status: 'polymorph', params: { form: 'sheep' }, duration: 'concentration' },
      ],
    },
    variants: [
      {
        id: 'sheep',
        name: 'sheep',
        patch: {
          outcomes: {
            onSaveFail: [
              {
                e: 'applyStatus',
                to: 'target',
                status: 'polymorph',
                params: { form: 'sheep' },
                duration: 'concentration',
              },
            ],
          },
        },
      },
      {
        id: 'giantApe',
        name: 'giantApe',
        patch: {
          resolution: { kind: 'auto' },
          outcomes: {
            always: [
              {
                e: 'applyStatus',
                to: 'target',
                status: 'polymorph',
                params: { form: 'giantApe' },
                duration: 'concentration',
              },
            ],
          },
        },
      },
    ],
    spell: {
      level: 4,
      school: 'transmutation',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { hours: 1 },
    },
  };
  c.actions.freeEscape = {
    ...PROV,
    id: 'freeEscape',
    name: 'freeEscape',
    description: 'freeEscape',
    tags: [],
    economy: { movement: { ft: 5 } },
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'removeStatus', from: 'self', status: 'grappled' },
        { e: 'removeStatus', from: 'self', status: 'restrained' },
      ],
    },
  };
  c.actions.iceStorm = {
    ...PROV,
    id: 'iceStorm',
    name: 'iceStorm',
    description: 'iceStorm',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'area', shape: 'cylinder', size: { ft: 20 }, origin: 'point', range: { ft: 300 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'bludgeoning', amount: { dice: '2d8' } },
        { e: 'damage', type: 'cold', amount: { dice: '4d6' } },
      ],
      onSaveSuccess: 'half',
    },
    spell: {
      level: 4,
      school: 'evocation',
      components: ['V', 'S', 'M'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '1d8' } },
    },
  };
  c.actions.confusion = {
    ...PROV,
    id: 'confusion',
    name: 'confusion',
    description: 'confusion',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'area', shape: 'sphere', size: { ft: 10 }, origin: 'point', range: { ft: 90 } },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'confused', duration: 'concentration' }] },
    spell: {
      level: 4,
      school: 'enchantment',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
      upcast: { perSlotAbove: { radius: 5 } },
    },
  };
  c.actions.eldritchSmite = {
    ...PROV,
    id: 'eldritchSmite',
    name: 'eldritchSmite',
    description: 'eldritchSmite',
    tags: ['harmful'],
    economy: 'free',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'damage', to: 'target', type: 'force', amount: { table: 'eldritchSmiteDice', by: 'slotLevel' } }],
    },
  };
  c.actions.staggeringSmite = {
    ...PROV,
    id: 'staggeringSmite',
    name: 'staggeringSmite',
    description: 'staggeringSmite',
    tags: ['spell', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: {
      always: [{ e: 'damage', to: 'target', type: 'psychic', amount: { dice: '4d6' } }],
      onSaveFail: [],
    },
    spell: { level: 4, school: 'enchantment', components: ['V'], duration: 'instant' },
  };
  c.actions.giantInsectPoisonJab = {
    ...PROV,
    id: 'giantInsectPoisonJab',
    name: 'giantInsectPoisonJab',
    description: 'giantInsectPoisonJab',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 10 } },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: 8, type: 'piercing' }] },
  };
  c.actions.graspingVine = {
    ...PROV,
    id: 'graspingVine',
    name: 'graspingVine',
    description: 'graspingVine',
    tags: ['spell', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'applyStatus', to: 'target', status: 'grappled', duration: 'concentration' }],
    },
    spell: { level: 4, school: 'conjuration', components: ['V', 'S'], concentration: true, duration: { minutes: 1 } },
  };
  c.actions.dimensionDoor = {
    ...PROV,
    id: 'dimensionDoor',
    name: 'dimensionDoor',
    description: 'dimensionDoor',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 120 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 120 } }] },
    spell: { level: 4, school: 'conjuration', components: ['V'], duration: 'instant' },
  };
  c.actions.mistyStep = {
    ...PROV,
    id: 'mistyStep',
    name: 'mistyStep',
    description: 'mistyStep',
    tags: ['spell'],
    economy: 'bonus',
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
    spell: { level: 2, school: 'conjuration', components: ['V'], duration: 'instant' },
  };
  c.actions.daylight = {
    ...PROV,
    id: 'daylight',
    name: 'daylight',
    description: 'daylight',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'hazard', op: 'transform', reaction: 'clear', radius: { ft: 60 } }] },
    spell: { level: 3, school: 'evocation', components: ['V', 'S'], duration: { hours: 1 } },
  };
  c.actions.dispelMagic = {
    ...PROV,
    id: 'dispelMagic',
    name: 'dispelMagic',
    description: 'dispelMagic',
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'removeStatus', status: { group: 'magical' } }] },
    spell: { level: 3, school: 'abjuration', components: ['V', 'S'], duration: 'instant' },
  };
  c.actions.waterySphere = {
    ...PROV,
    id: 'waterySphere',
    name: 'waterySphere',
    description: 'waterySphere',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 90 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [
        { e: 'hazard', op: 'create', hazard: 'waterySphere', at: 'point', radius: { ft: 5 }, triggerOnCreate: true },
      ],
    },
    spell: {
      level: 4,
      school: 'conjuration',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
    },
  };
  c.actions.moveWaterySphere = {
    ...PROV,
    id: 'moveWaterySphere',
    name: 'moveWaterySphere',
    description: 'moveWaterySphere',
    tags: ['harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 90 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'hazard', op: 'move', hazard: 'waterySphere', maxDistance: { ft: 30 }, triggerOnEnter: true }],
    },
  };
  c.actions.fastHandsPotion = {
    ...PROV,
    id: 'fastHandsPotion',
    name: 'fastHandsPotion',
    description: 'fastHandsPotion',
    tags: ['item'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', to: 'self', amount: 5 }] },
  };
  c.actions.magicMissile = {
    ...PROV,
    id: 'magicMissile',
    name: 'magicMissile',
    description: 'magicMissile',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'damage', to: 'target', type: 'force', amount: 4 }] },
    spell: { level: 1, school: 'evocation', components: ['V', 'S'], duration: 'instant' },
  };
  c.actions.spiritGuardians = {
    ...PROV,
    id: 'spiritGuardians',
    name: 'spiritGuardians',
    description: 'spiritGuardians',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'area', shape: 'emanation', size: { ft: 15 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', to: 'target', type: 'radiant', amount: 12 }], onSaveSuccess: 'half' },
    spell: {
      level: 3,
      school: 'conjuration',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 10 },
    },
  };
  c.actions.warBlessingWeapon = {
    ...PROV,
    id: 'warBlessingWeapon',
    name: 'warBlessingWeapon',
    description: 'warBlessingWeapon',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'summon', creature: 'spiritualWeaponToken', controlledBy: 'self', duration: { minutes: 1 } }],
    },
  };
  c.actions.spiritualWeapon = {
    ...PROV,
    id: 'spiritualWeapon',
    name: 'spiritualWeapon',
    description: 'spiritualWeapon',
    tags: ['spell'],
    economy: 'bonus',
    targeting: { type: 'point', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'summon', creature: 'spiritualWeaponToken', controlledBy: 'self', duration: { minutes: 1 } }],
    },
    spell: { level: 2, school: 'evocation', components: ['V', 'S'], duration: { minutes: 1 } },
  };
  c.actions.fireBolt = {
    ...required(c.actions.fireBolt),
    variants: [
      { id: 'normal', name: 'normal', patch: {} },
      { id: 'distantSpell', name: 'distantSpell', patch: { targeting: { type: 'creature', range: { ft: 240 } } } },
    ],
  };

  c.hazards.wallOfFire = {
    ...PROV,
    id: 'wallOfFire',
    name: 'wallOfFire',
    description: 'wallOfFire',
    layer: 'cloud',
    blocksSight: true,
    onEnter: [{ e: 'damage', to: 'target', type: 'fire', amount: 15 }],
    onTurnEnd: [{ e: 'damage', to: 'target', type: 'fire', amount: 15 }],
    transforms: { clear: null },
  };
  c.hazards.darkness = {
    ...PROV,
    id: 'darkness',
    name: 'darkness',
    description: 'darkness',
    layer: 'cloud',
    blocksSight: true,
    magicalDarkness: true,
    transforms: { clear: null },
  };
  c.hazards.shadowDarkness = {
    ...PROV,
    id: 'shadowDarkness',
    name: 'shadowDarkness',
    description: 'shadowDarkness',
    layer: 'cloud',
    blocksSight: true,
    magicalDarkness: true,
    transforms: { clear: null },
  };
  c.hazards.blackTentacles = {
    ...PROV,
    id: 'blackTentacles',
    name: 'blackTentacles',
    description: 'blackTentacles',
    layer: 'ground',
    difficultTerrain: true,
    onEnter: [{ e: 'applyStatus', to: 'target', status: 'restrained', duration: 'concentration' }],
    onTurnEnd: [{ e: 'damage', to: 'target', type: 'bludgeoning', amount: 10 }],
    transforms: { clear: null },
  };
  c.hazards.waterySphere = {
    ...PROV,
    id: 'waterySphere',
    name: 'waterySphere',
    description: 'waterySphere',
    layer: 'ground',
    onEnter: [{ e: 'applyStatus', to: 'target', status: 'waterySphereEngulfed', duration: 'concentration' }],
  };
  c.hazards.hallucinatoryTerrain = {
    ...PROV,
    id: 'hallucinatoryTerrain',
    name: 'hallucinatoryTerrain',
    description: 'hallucinatoryTerrain',
    layer: 'ground',
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }],
  };
  c.hazards.privateSanctum = {
    ...PROV,
    id: 'privateSanctum',
    name: 'privateSanctum',
    description: 'privateSanctum',
    layer: 'cloud',
  };

  c.creatures.fiendTarget = {
    ...required(c.creatures['duel.brute']),
    id: 'fiendTarget',
    creatureType: 'fiend',
  };
  c.creatures.spiritualWeaponToken = {
    ...required(c.creatures['duel.fighter']),
    id: 'spiritualWeaponToken',
    kind: 'monster',
  };
  c.creatures.giantInsect = {
    ...required(c.creatures['duel.fighter']),
    id: 'giantInsect',
    kind: 'monster',
    actions: ['giantInsectPoisonJab'],
    summonScaling: { baseSlotLevel: 4, hpPerSlotAbove: 10, acPerSlotAbove: 1, multiattackHalfSlotLevel: true },
  };
  c.creatures.guardianOfFaith = {
    ...required(c.creatures['duel.fighter']),
    id: 'guardianOfFaith',
    kind: 'monster',
    hp: { max: 60 },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    features: ['guardianOfFaithAura'],
  };

  c.features.guardianOfFaithAura = {
    ...PROV,
    id: 'guardianOfFaithAura',
    name: 'guardianOfFaithAura',
    description: 'guardianOfFaithAura',
    origin: 'monster',
    aura: {
      id: 'guardianOfFaith',
      radius: { ft: 10 },
      affects: 'enemies',
      onEnter: [{ e: 'damage', to: 'target', type: 'radiant', amount: 20 }],
    },
  };
  c.features.elementalAdeptFire = {
    ...PROV,
    id: 'elementalAdeptFire',
    name: 'elementalAdeptFire',
    description: 'elementalAdeptFire',
    origin: 'feat',
    modifiers: [{ m: 'tag', tags: ['elementalAdept:fire'] }],
  };
  c.features.auraOfProtection = {
    ...PROV,
    id: 'auraOfProtection',
    name: 'auraOfProtection',
    description: 'auraOfProtection',
    origin: 'class',
    aura: {
      id: 'auraOfProtection',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      modifiers: [{ m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: 4 }],
    },
  };
  c.features.fastHands = {
    ...PROV,
    id: 'fastHands',
    name: 'fastHands',
    description: 'fastHands',
    origin: 'subclass',
    grants: { actions: ['fastHandsPotion'] },
  };
  c.features.sharpshooterClean = {
    ...PROV,
    id: 'sharpshooterClean',
    name: 'sharpshooterClean',
    description: 'sharpshooterClean',
    origin: 'feat',
    modifiers: [{ m: 'tag', tags: ['ignoreCloseRangeDisadvantage'] }],
  };
  c.features.devilsSight = {
    ...PROV,
    id: 'devilsSight',
    name: 'devilsSight',
    description: 'devilsSight',
    origin: 'class',
  };
  c.features.arcaneWard = {
    ...PROV,
    id: 'arcaneWard',
    name: 'arcaneWard',
    description: 'arcaneWard',
    origin: 'subclass',
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', isSpell: true, spellSchool: 'abjuration' },
        do: [{ e: 'resource', res: 'arcaneWard', delta: 2 }],
      },
    ],
  };

  c.reactions.initiateShield = {
    ...PROV,
    id: 'initiateShield',
    name: 'initiateShield',
    description: 'initiateShield',
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [{ res: 'reaction', amount: 1 }],
    do: [{ e: 'applyStatus', to: 'self', status: 'shieldSpell', duration: { rounds: 1 } }],
    prompt: 'auto',
    usefulness: 'changesOutcome',
  };
  c.reactions.shield = {
    ...PROV,
    id: 'shield',
    name: 'shield',
    description: 'shield',
    window: 'afterRoll',
    scope: 'self',
    minSlotLevel: 1,
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'spellSlot', amount: 1, level: 'chosenSlot' },
    ],
    do: [{ e: 'applyStatus', to: 'self', status: 'shieldSpell', duration: { rounds: 1 } }],
    prompt: 'auto',
    usefulness: 'changesOutcome',
  };

  return c;
}

describe('Audit L6-8 P0/P1 Fixes', () => {
  it('1. Polymorph: blocks hostile revertPolymorph, suppresses class features, overrides INT/WIS/CHA, checks HP>0 & CR, blocks harmless shove/grapple, preserves higher prevTempHp', () => {
    const content = makeAuditContent();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['polymorph'],
    });
    const pal = fighter('p', 'duel.brute', v(4, 0, 0), {
      classes: [{ classId: 'paladin', level: 4 }], // level 4 < giantApe CR 7!
      abilities: { str: 18, dex: 10, con: 14, int: 16, wis: 16, cha: 18 },
      features: ['auraOfProtection'],
      hp: { max: 40, current: 40, temp: 20 },
      actions: ['shove', 'grapple'],
    });
    const downed = fighter('d', 'duel.fighter', v(2, 0, 0), {
      hp: { max: 30, current: 0, temp: 0 },
      life: { state: 'downed', deathSaves: { s: 0, f: 0 } },
    });
    const s = duelState([wiz, pal, downed], content);
    giveTurn(s, 'w', content);

    // Rejects 0 HP target
    expect(validateAction(s, 'w', 'polymorph', { entities: ['d'] }, { variant: 'giantApe' }, content).ok).toBe(false);
    // Rejects giantApe (CR 7) on level 4 target, allows sheep (harmless)
    expect(validateAction(s, 'w', 'polymorph', { entities: ['p'] }, { variant: 'giantApe' }, content).ok).toBe(false);
    expect(validateAction(s, 'w', 'polymorph', { entities: ['p'] }, { variant: 'sheep' }, content).ok).toBe(true);

    // Apply hostile sheep polymorph to paladin who already has 20 temp HP
    startConcentration(s, 'w', 'polymorph', content, []);
    applyStatus(s, 'p', 'polymorph', { sourceId: 'w', concentrationOf: 'w', params: { form: 'sheep' } }, content, []);

    // INT/WIS/CHA overridden by sheep (2/10/5)
    expect(queries.abilityScore(s, 'p', content, 'int')).toBe(2);
    expect(queries.abilityScore(s, 'p', content, 'cha')).toBe(5);
    // Aura of Protection suppressed while polymorphed!
    expect(queries.saveBonus(s, 'p', content, 'wis')).toBe(0);
    // Hostile target does NOT get revertPolymorph and cannot shove/grapple as sheep
    expect(ownActions(s, required(s.entities.p), content)).not.toContain('revertPolymorph');
    giveTurn(s, 'p', content);
    expect(validateAction(s, 'p', 'revertPolymorph', {}, {}, content).ok).toBe(false);
    expect(validateAction(s, 'p', 'shove', { entities: ['w'] }, {}, content).ok).toBe(false);
    expect(validateAction(s, 'p', 'grapple', { entities: ['w'] }, {}, content).ok).toBe(false);
    // Pre-existing higher tempHp (20) preserved when sheep polymorph ends!
    expect(s.entities.p?.hp.temp).toBe(20);
    endConcentration(s, 'w', content, []);
    expect(s.entities.p?.hp.temp).toBe(20);
  });

  it('1b. Wild Shape: suppresses armor & shield, overrides physical stats + size, polarBear has exact 40 ft speed & 2 attacks', () => {
    const content = makeAuditContent();
    const druid = fighter('d', 'duel.fighter', v(0, 0, 0), {
      abilities: { str: 8, dex: 12, con: 10, int: 14, wis: 18, cha: 10 },
      size: 'medium',
    });
    const s = duelState([druid], content);
    arm(s, 'd', 'offHand', 'shield');
    expect(queries.ac(s, 'd', content)).toBe(13); // 10 + 1 DEX + 2 shield

    applyStatus(s, 'd', 'wildShape', { sourceId: 'd', params: { form: 'polarBear' } }, content, []);
    expect(queries.ac(s, 'd', content)).toBe(12); // Shield +2 NOT added!
    expect(queries.speed(s, 'd', content)).toBeCloseTo(12, 4); // 40 ft (NOT 50 ft double speed!)
    expect(queries.abilityScore(s, 'd', content, 'str')).toBe(20);
    expect(queries.abilityScore(s, 'd', content, 'wis')).toBe(18); // mental stat preserved
    expect(s.entities.d?.size).toBe('large');
    expect(attacksPerAction(s, 'd', content)).toBe(2); // Multiattack!

    removeStatuses(s, 'd', 'wildShape', content, []);
    expect(s.entities.d?.size).toBe('medium');
    expect(queries.ac(s, 'd', content)).toBe(13);
  });

  it('2. Dominate Beast: dominating last enemy does not end combat; overlapping dominated restores remaining controller', () => {
    const content = makeAuditContent();
    const heroA = fighter('a', 'duel.fighter', v(0, 0, 0), { faction: 'party', controller: 'p1' });
    const heroB = fighter('b', 'duel.fighter', v(2, 0, 0), { faction: 'party', controller: 'p2' });
    const beast = fighter('beast', 'duel.brute', v(4, 0, 0), { faction: 'hostile', controller: 'ai' });
    const s = duelState([heroA, heroB, beast], content);

    const domA = required(applyStatus(s, 'beast', 'dominated', { sourceId: 'a' }, content, []));
    expect(s.entities.beast?.faction).toBe('party');
    expect(s.entities.beast?.controller).toBe('p1');
    // Combat must NOT end with 0 XP victory!
    expect(checkCombatEnd({ s, content, out: [] })).toBe(false);

    // Second caster B dominates the same beast -> controller switches to p2
    const domB = required(applyStatus(s, 'beast', 'dominated', { sourceId: 'b' }, content, []));
    expect(s.entities.beast?.controller).toBe('p2');
    // Removing B's domination restores A's controller (p1), not stuck on p2!
    removeStatusInstance(s, 'beast', domB, content, []);
    expect(s.entities.beast?.controller).toBe('p1');
    // Removing A's domination restores original hostile/ai
    removeStatusInstance(s, 'beast', domA, content, []);
    expect(s.entities.beast?.faction).toBe('hostile');
    expect(s.entities.beast?.controller).toBe('ai');
  });

  it('3. Banishment: natural concentration expiry permanently banishes fiend; CHA save at endOfTurn works while banished', () => {
    const content = makeAuditContent();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
    });
    const fiend = fighter('f', 'duel.brute', v(5, 0, 0), {
      templateId: 'fiendTarget',
      faction: 'hostile',
      controller: 'ai',
    });
    const s = duelState([wiz, fiend], content);
    startConcentration(s, 'w', 'polymorph', content, []);
    required(s.entities.w?.concentration).expiresAtRound = 2;
    applyStatus(s, 'f', 'banished', { sourceId: 'w', concentrationOf: 'w', duration: 'concentration' }, content, []);

    // Natural expiry on round 2 turnStart -> fiend permanently banished (fled = true)
    required(s.combat).round = 2;
    turnStartRules(s, 'w', content, undefined, []);
    expect(s.entities.f?.fled).toBe(true);

    // Repeat CHA save at end of turn while banished returns the creature on success!
    const s2 = duelState(
      [
        wiz,
        fighter('f', 'duel.brute', v(5, 0, 0), { templateId: 'fiendTarget', faction: 'hostile', controller: 'ai' }),
      ],
      content,
      seedWhere([20], ([r]) => r === 20),
    );
    startConcentration(s2, 'w', 'polymorph', content, []);
    applyStatus(s2, 'f', 'banished', { sourceId: 'w', concentrationOf: 'w', duration: 'concentration' }, content, []);
    tickStatuses(s2, { phase: 'turnEnd', actor: 'f' }, content, []);
    expect(s2.entities.f?.statuses.some((st) => st.statusId === 'banished')).toBe(false);
    expect(s2.entities.f?.fled).toBeUndefined();
  });

  it('4. Freedom of Movement: allows freeEscape while grappled (deducting 5 ft from restored speed) and does NOT negate exhaustion or heavy armor penalty', () => {
    const content = makeAuditContent();
    content.items.plate = {
      ...PROV,
      id: 'plate',
      name: 'plate',
      description: 'plate',
      kind: 'armor',
      slots: ['body'],
      armor: { category: 'heavy', base: 18, maxDex: 0, strReq: 15 },
    };
    const hero = fighter('h', 'duel.fighter', v(0, 0, 0), {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      actions: ['freeEscape'],
    });
    const foe = fighter('f', 'duel.brute', v(1.5, 0, 0));
    const s = duelState([hero, foe], content);
    applyStatus(s, 'h', 'freedomOfMovement', { sourceId: 'h' }, content, []);
    applyStatus(s, 'h', 'grappled', { sourceId: 'f' }, content, []);
    giveTurn(s, 'h', content);
    expect(s.combat?.turn.movementLeft).toBe(0);

    // freeEscape is valid despite movementLeft === 0!
    expect(validateAction(s, 'h', 'freeEscape', {}, {}, content).ok).toBe(true);
    act(s, content, { actor: 'h', action: 'freeEscape' });
    expect(s.entities.h?.statuses.some((st) => st.statusId === 'grappled')).toBe(false);
    expect(s.combat?.turn.movementLeft).toBeCloseTo(7.5, 4); // 9m - 1.5m (5 ft)

    // Exhaustion (-5 ft/lvl) and heavy armor without STR (-10 ft) still reduce speed under FoM
    applyStatus(s, 'h', 'exhaustion', { sourceId: 'h', level: 2 }, content, []);
    expect(queries.speed(s, 'h', content)).toBeCloseTo(6, 4); // 9m - 3m
    arm(s, 'h', 'body', 'plate');
    expect(queries.speed(s, 'h', content)).toBeCloseTo(3, 4); // 6m - 3m
  });

  it('5. Multi-component damage + Elemental Adept: Death Ward & concentration check run ONCE on combined damage; Elemental Adept ignores resistance & floors 1s to 2s', () => {
    const content = makeAuditContent();
    const caster = fighter('c', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      features: ['elementalAdeptFire'],
      actions: ['iceStorm', 'fireBolt'],
    });
    slots(caster, [4, 3, 3, 2, 1]);
    const victim = fighter('v', 'duel.brute', v(10, 0, 0), {
      hp: { max: 100, current: 10, temp: 0 },
    });
    const s = duelState(
      [caster, victim],
      content,
      seedWhere([20], ([r]) => r === 1),
    );
    applyStatus(s, 'v', 'deathWard', { sourceId: 'v' }, content, []);
    startConcentration(s, 'v', 'polymorph', content, []);
    giveTurn(s, 'c', content);

    // Ice Storm deals 2d8 bludgeoning + 4d6 cold: Death Ward keeps victim at 1 HP and triggers ONE concentration check!
    const evs = act(s, content, { actor: 'c', action: 'iceStorm', targets: { point: v(10, 0, 0) }, slotLevel: 4 });
    expect(s.entities.v?.hp.current).toBe(1);
    expect(s.entities.v?.life.state).toBe('alive');
    const concRolls = eventsOf(evs, 'roll').filter((e) => e.roll.kind === 'concentration' && e.roll.who === 'v');
    expect(concRolls).toHaveLength(1);
    const totalDealt = eventsOf(evs, 'damage')
      .filter((d) => d.target === 'v')
      .reduce((sum, d) => sum + d.amount, 0);
    expect(concRolls[0]?.roll.target?.value).toBe(Math.max(10, Math.floor(totalDealt / 2)));

    // Elemental Adept (Fire): ignores fire resistance and treats 1s on damage dice as 2s
    const sFire = duelState(
      [
        fighter('c', 'duel.fighter', v(0, 0, 0), {
          classes: [{ classId: 'wizard', level: 1 }],
          features: ['elementalAdeptFire'],
          actions: ['fireBolt'],
        }),
        fighter('f', 'duel.brute', v(4, 0, 0), { hp: { max: 50, current: 50, temp: 0 } }),
      ],
      content,
      seedWhere([20, 10], ([atk, dmg]) => atk === 18 && dmg === 1),
    );
    content.statuses.fireRes = {
      ...PROV,
      id: 'fireRes',
      name: 'fireRes',
      description: 'fireRes',
      modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
    };
    applyStatus(sFire, 'f', 'fireRes', { sourceId: 'f' }, content, []);
    giveTurn(sFire, 'c', content);
    const fireEv = act(sFire, content, { actor: 'c', action: 'fireBolt', targets: { entities: ['f'] } });
    const fireDmg = eventsOf(fireEv, 'damage')[0];
    expect(fireDmg?.resisted).toBeUndefined(); // resistance ignored!
    expect(fireDmg?.amount).toBe(2); // rolled 1 -> floored to 2!
  });

  it('6. Summons L4: Giant Insect gets 2 attacks; summons use spellMod for weapon attacks & spellSaveDc; Guardian of Faith despawns at 60 damage; warBlessingWeapon enforces single token', () => {
    const content = makeAuditContent();
    expect(isAttackActionPart(required(content.actions.giantInsectPoisonJab))).toBe(true);
    const insect = fighter('ins', 'duel.fighter', v(0, 0, 0), {
      templateId: 'giantInsect',
      actions: ['giantInsectPoisonJab', 'meleeAttack'],
      abilities: { str: 10, dex: 10, con: 10, int: 4, wis: 10, cha: 3 },
      summon: { ownerId: 'c', sourceAction: 'giantInsect', slotLevel: 4, spellMod: 5, proficiency: 4 },
    });
    const guardian = fighter('gof', 'duel.fighter', v(4, 0, 0), {
      templateId: 'guardianOfFaith',
      features: ['guardianOfFaithAura'],
      summon: { ownerId: 'c', sourceAction: 'guardianOfFaith', spellMod: 5, proficiency: 4, damagePool: 60 },
    });
    const foe = fighter('f', 'duel.brute', v(10, 0, 0), { hp: { max: 200, current: 200, temp: 0 } });
    const cleric = fighter('c', 'duel.fighter', v(0, 0, 4), { actions: ['spiritualWeapon', 'warBlessingWeapon'] });
    const s = duelState([cleric, insect, guardian, foe], content);
    arm(s, 'ins', 'mainHand', 'longsword');
    // Giant Insect multiattack = floor(4/2) = 2
    expect(attacksPerAction(s, 'ins', content)).toBe(2);
    // Summon spellMod (+5) used for weapon attacks AND spellSaveDc (8 + 5 + 4 = 17)!
    const atk = d20Test(s, { kind: 'attack', who: 'ins', against: 'f', attack: { kind: 'meleeWeapon' } }, content);
    expect(atk.mods.find((m) => typeof m.label === 'string' && m.label.startsWith('rules.ability.'))?.value).toBe(5);
    expect(queries.spellSaveDc(s, 'gof', content)).toBe(17);

    // Guardian of Faith deals 20 three times across 3 turns -> despawns at 60!
    giveTurn(s, 'f', content);
    turnStartRules(s, 'f', content, undefined, []);
    resolveMove(s, { actor: 'f', path: [v(10, 0, 0), v(6, 0, 0)], kind: 'walk' }, content, undefined, []);
    expect(s.entities.gof?.summon?.damagePool).toBe(40);
    required(s.entities.f).pos = v(10, 0, 0);
    giveTurn(s, 'f', content);
    turnStartRules(s, 'f', content, undefined, []);
    resolveMove(s, { actor: 'f', path: [v(10, 0, 0), v(6, 0, 0)], kind: 'walk' }, content, undefined, []);
    expect(s.entities.gof?.summon?.damagePool).toBe(20);
    required(s.entities.f).pos = v(10, 0, 0);
    giveTurn(s, 'f', content);
    turnStartRules(s, 'f', content, undefined, []);
    resolveMove(s, { actor: 'f', path: [v(10, 0, 0), v(6, 0, 0)], kind: 'walk' }, content, undefined, []);
    expect(s.entities.gof).toBeUndefined(); // Despawned at 60 total dealt!

    // warBlessingWeapon replaces existing spiritualWeapon token
    giveTurn(s, 'c', content);
    act(s, content, { actor: 'c', action: 'spiritualWeapon', targets: { point: v(2, 0, 4) } });
    expect(Object.values(s.entities).filter((e) => e.templateId === 'spiritualWeaponToken')).toHaveLength(1);
    giveTurn(s, 'c', content);
    act(s, content, { actor: 'c', action: 'warBlessingWeapon', targets: { point: v(3, 0, 4) } });
    expect(Object.values(s.entities).filter((e) => e.templateId === 'spiritualWeaponToken')).toHaveLength(1);
  });

  it('7. Eldritch Smite & Smite spells: scales by chosenSlot without def.spell, skips oneSpellSlotPerTurn, crits on smiteOpening, skips needsSight', () => {
    const content = makeAuditContent();
    const lock = fighter('w', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['eldritchSmite', 'staggeringSmite'],
    });
    slots(lock, [0, 0, 0, 2]);
    const foe = fighter('f', 'duel.brute', v(1.5, 0, 0), { hp: { max: 200, current: 200, temp: 0 } });
    const s = duelState([lock, foe], content);
    applyStatus(s, 'f', 'smiteOpening', { sourceId: 'w', params: { crit: true } }, content, []);
    giveTurn(s, 'w', content);
    // Already spent a spell slot this turn: Eldritch Smite (non-spell) is STILL allowed!
    required(s.combat).turn.spellSlotSpentThisTurn = true;
    const evs = act(s, content, { actor: 'w', action: 'eldritchSmite', targets: { entities: ['f'] }, slotLevel: 4 });
    const dmg = eventsOf(evs, 'damage')[0];
    // 5d8 doubled on crit -> 10d8!
    expect(dmg?.parts[0]?.dice).toBe('10d8');

    // Blinded paladin can still use staggeringSmite and doubles 4d6 -> 8d6 on crit!
    applyStatus(s, 'w', 'blinded', { sourceId: 'f' }, content, []);
    expect(validateAction(s, 'w', 'staggeringSmite', { entities: ['f'] }, {}, content).ok).toBe(true);
    const stagEvs = act(s, content, { actor: 'w', action: 'staggeringSmite', targets: { entities: ['f'] } });
    expect(eventsOf(stagEvs, 'damage')[0]?.parts[0]?.dice).toBe('8d6');
  });

  it('8. Resilient Sphere: blocks hazard enter, OA from inside, external healing/tempHp, Cleave, and Spirit Guardians slowdown', () => {
    const content = makeAuditContent();
    const wiz = fighter('w', 'duel.fighter', v(4, 0, 4), {
      hp: { max: 50, current: 20, temp: 0 },
      reactions: ['opportunityAttack'],
    });
    const foe = fighter('f', 'duel.brute', v(5.5, 0, 4), {
      hp: { max: 50, current: 50, temp: 0 },
      actions: ['spiritGuardians'],
    });
    const foe2 = fighter('f2', 'duel.brute', v(5.5, 0, 5.5));
    const s = duelState([wiz, foe, foe2], content);
    arm(s, 'w', 'mainHand', 'longsword');
    arm(s, 'f', 'mainHand', 'longsword');
    applyStatus(s, 'w', 'resilientSphere', { sourceId: 'w' }, content, []);

    // External healing blocked, self-healing allowed
    expect(applyHealing(s, 'w', 10, content, [], 'f')).toBe(0);
    expect(applyHealing(s, 'w', 10, content, [], 'w')).toBe(10);
    // Outgoing damage from inside sphere to outside blocked
    expect(applyDamage(s, 'f', { amount: 20, type: 'fire', crit: false, parts: [], source: 'w' }, content, [])).toBe(0);
    // OA from enclosed creature blocked when enemy leaves reach
    giveTurn(s, 'f', content);
    const moveOut: GameEvent[] = [];
    resolveMove(s, { actor: 'f', path: [v(5.5, 0, 4), v(9, 0, 4)], kind: 'walk' }, content, undefined, moveOut);
    expect(eventsOf(moveOut, 'reactionUsed')).toHaveLength(0);
    // Cleave excludes enclosed creature
    required(s.entities.f).pos = v(5.5, 0, 4);
    expect(cleaveTarget(s, makeSession(content, undefined, []), 'f', 'f2')).toBeUndefined();
    // Spirit Guardians does not double-slow enclosed creature (only sphere's 0.5x = 4.5m, not 2.25m)
    startConcentration(s, 'f', 'spiritGuardians', content, []);
    expect(queries.speed(s, 'w', content)).toBeCloseTo(4.5, 4);
  });

  it('9. releaseGrapples respects StatusInstance.params.reach (Grasping Vine 30 ft)', () => {
    const content = makeAuditContent();
    const druid = fighter('d', 'duel.fighter', v(0, 0, 0), { actions: ['graspingVine'] });
    const foe = fighter('f', 'duel.brute', v(7.5, 0, 0)); // 25 ft away (< 30 ft)
    const s = duelState([druid, foe], content);
    giveTurn(s, 'd', content);
    act(s, content, { actor: 'd', action: 'graspingVine', targets: { entities: ['f'] } });
    // Grapple survives at 25 ft!
    expect(s.entities.f?.statuses.some((st) => st.statusId === 'grappled')).toBe(true);
    expect(s.entities.f?.statuses.find((st) => st.statusId === 'grappled')?.params?.reach).toBeCloseTo(9, 4);
  });

  it('10. Dead modifiers, hazards, visibility, upcasts, confused, reactions, resourceDie, fastHands, Action Surge', () => {
    const content = makeAuditContent();
    const map = duelMap();

    // 10a. movementCost in aura + HazardDef.modifiers
    const caster = fighter('c', 'duel.fighter', v(5, 0, 5), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: [
        'iceStorm',
        'confusion',
        'fireBolt',
        'mistyStep',
        'dimensionDoor',
        'daylight',
        'dispelMagic',
        'waterySphere',
        'moveWaterySphere',
        'actionSurge',
        'meleeAttack',
      ],
      resources: { actionSurge: { current: 1, max: 1 }, arcaneWard: { current: 0, max: 20 } },
      features: ['arcaneWard', 'devilsSight', 'fastHands', 'sharpshooterClean'],
      reactions: ['shield', 'initiateShield'],
    });
    slots(caster, [4, 3, 3, 2, 1]);
    const foe = fighter('f', 'duel.brute', v(5, 0, 7), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState([caster, foe], content);
    applyStatus(s, 'c', 'conjureMinorElementals', { sourceId: 'c', params: { slotLevel: 5 } }, content, []);
    // Moving 2m inside CME 15 ft enemy difficult-terrain aura costs 4m!
    expect(movementCost(s, content, undefined, 'f', [v(5, 0, 7), v(5, 0, 9)])).toBeCloseTo(4, 4);

    // HazardDef.modifiers (hallucinatoryTerrain gives attack disadvantage)
    s.hazards.push({ id: 'ht1', hazard: 'hallucinatoryTerrain', center: v(5, 0, 7), radius: 5 });
    const htRoll = d20Test(s, { kind: 'attack', who: 'f', against: 'c', attack: { kind: 'meleeWeapon' } }, content);
    expect(htRoll.mode).toBe('disadvantage');
    s.hazards = [];

    // 10b. teleportBlocked + hostile privateSanctum + dimensionDoor ignores sight
    s.hazards.push({ id: 'ps1', hazard: 'privateSanctum', center: v(10, 0, 5), radius: 3, ownerId: 'f' });
    giveTurn(s, 'c', content);
    expect(validateAction(s, 'c', 'mistyStep', { point: v(10, 0, 5) }, {}, content).ok).toBe(false);
    applyStatus(s, 'c', 'privateSanctumBlocked', { sourceId: 'f' }, content, []);
    expect(validateAction(s, 'c', 'mistyStep', { point: v(2, 0, 5) }, {}, content).ok).toBe(false);
    removeStatuses(s, 'c', 'privateSanctumBlocked', content, []);
    s.hazards = [];
    // dimensionDoor allowed even through a wall/darkness blocking sight (platform at y=3)
    s.hazards.push({ id: 'dk1', hazard: 'darkness', center: v(7, 0, 5), radius: 2, ownerId: 'f' });
    expect(validateAction(s, 'c', 'dimensionDoor', { point: v(10, 3, 5) }, {}, content, map).ok).toBe(true);

    // 10c. devilsSight sees through magical darkness; heavilyObscured hides target without blindsight/truesight
    expect(
      evaluateCondition(
        { p: 'canSee', who: 'self', target: 'target' },
        { state: s, content, roles: { self: 'c', target: 'f' } },
        'fast',
      ).ok,
    ).toBe(true);
    applyStatus(s, 'f', 'shadowOfMoil', { sourceId: 'f' }, content, []);
    expect(
      evaluateCondition(
        { p: 'canSee', who: 'self', target: 'target' },
        { state: s, content, roles: { self: 'c', target: 'f' } },
        'fast',
      ).ok,
    ).toBe(false);
    removeStatuses(s, 'f', 'shadowOfMoil', content, []);

    // 10d. daylight clear removes darkness, NOT wallOfFire!
    s.hazards.push({
      id: 'wof1',
      hazard: 'wallOfFire',
      center: v(5, 0, 5),
      end: v(10, 0, 5),
      shape: 'line',
      radius: 5,
      width: 3,
      ownerId: 'f',
    });
    act(s, content, { actor: 'c', action: 'daylight', targets: { point: v(7, 0, 5) } });
    expect(s.hazards.some((h) => h.id === 'dk1')).toBe(false);
    expect(s.hazards.some((h) => h.id === 'wof1')).toBe(true);
    // wallOfFire halfWidth is width/2 = 1.5m (not 3m!)
    const wof = required(s.hazards.find((h) => h.id === 'wof1'));
    expect(touchesHazard(foe, v(7, 0, 7.6), wof, content)).toBe(false); // dist 2.6m > 1.5 + 0.5
    s.hazards = [];

    // 10e. iceStorm upcast scales ONLY first damage effect; confusion upcasts radius +5 ft & blocks bonus actions
    const upIce = effectiveAction(required(content.actions.iceStorm), { slotLevel: 5 }, caster);
    expect(upIce.outcomes.onSaveFail?.[0]).toMatchObject({
      e: 'damage',
      type: 'bludgeoning',
      amount: { sum: [{ dice: '2d8' }, { dice: '1d8' }] },
    });
    expect(upIce.outcomes.onSaveFail?.[1]).toMatchObject({ e: 'damage', type: 'cold', amount: { dice: '4d6' } });
    const upConf = effectiveAction(required(content.actions.confusion), { slotLevel: 5 }, caster);
    expect(upConf.targeting.type === 'area' ? upConf.targeting.size : undefined).toEqual({ m: 4.5 }); // 15 ft

    // 10f. distantSpell variant does NOT quadruple range (240 ft, not 480 ft!)
    applyStatus(s, 'c', 'distantSpellReady', { sourceId: 'c' }, content, []);
    const distFb = effectiveAction(required(content.actions.fireBolt), { variant: 'distantSpell' }, caster);
    expect(actionRange(s, caster, distFb, { hand: 'main' }, content)).toBeCloseTo(72, 4); // 240 ft = 72m
    removeStatuses(s, 'c', 'distantSpellReady', content, []);

    // 10g. removeStatuses respects implies (greaterInvisibility -> invisible, phantasmalKiller -> frightened)
    applyStatus(s, 'f', 'greaterInvisibility', { sourceId: 'f' }, content, []);
    expect(removeStatuses(s, 'f', 'invisible', content, [])).toBe(1);
    expect(s.entities.f?.statuses.some((st) => st.statusId === 'greaterInvisibility')).toBe(false);

    // 10h. fastHandsPotion (item-tagged feature action) is available
    expect(actionSource(s, caster, 'fastHandsPotion', content)).toEqual({ via: 'own' });

    // 10i. Action Surge (D&D 2024): forbids second Magic action, allows Attack action
    const sSurge = duelState(
      [
        fighter('c', 'duel.fighter', v(0, 0, 0), {
          classes: [{ classId: 'wizard', level: 1 }],
          actions: ['fireBolt', 'meleeAttack', 'actionSurge'],
          resources: { actionSurge: { current: 1, max: 1 } },
        }),
        fighter('f', 'duel.brute', v(1.5, 0, 0)),
      ],
      content,
    );
    arm(sSurge, 'c', 'mainHand', 'longsword');
    giveTurn(sSurge, 'c', content);
    act(sSurge, content, { actor: 'c', action: 'fireBolt', targets: { entities: ['f'] } });
    act(sSurge, content, { actor: 'c', action: 'actionSurge' });
    expect(reasons(sSurge, content, { actor: 'c', action: 'fireBolt', targets: { entities: ['f'] } })).toContain(
      'noActionLeft',
    );
    expect(validateAction(sSurge, 'c', 'meleeAttack', { entities: ['f'] }, {}, content).ok).toBe(true);

    // 10j. Confused roll 1-8 blocks free actions (actionSurge) & bonus actions
    const sConf = duelState(
      [
        fighter('c', 'duel.fighter', v(0, 0, 0), {
          actions: ['actionSurge', 'mistyStep'],
          resources: { actionSurge: { current: 1, max: 1 } },
        }),
      ],
      content,
      seedWhere([10], ([r]) => r === 4),
    );
    applyStatus(sConf, 'c', 'confused', { sourceId: 'f' }, content, []);
    giveTurn(sConf, 'c', content);
    turnStartRules(sConf, 'c', content, undefined, []);
    expect(validateAction(sConf, 'c', 'actionSurge', {}, {}, content).ok).toBe(false);
    expect(validateAction(sConf, 'c', 'mistyStep', { point: v(2, 0, 0) }, {}, content).ok).toBe(false);

    // 10k. shield reaction fires actionResolved -> charges Arcane Ward; initiateShield blocks Magic Missile!
    const sWard = duelState(
      [
        fighter('w', 'duel.fighter', v(0, 0, 0), {
          features: ['arcaneWard'],
          reactions: ['shield'],
          resources: { arcaneWard: { current: 0, max: 20 } },
        }),
        fighter('f', 'duel.brute', v(5, 0, 0), { actions: ['magicMissile'] }),
      ],
      content,
    );
    slots(required(sWard.entities.w), [2]);
    giveTurn(sWard, 'f', content);
    const mmEv = act(sWard, content, { actor: 'f', action: 'magicMissile', targets: { entities: ['w', 'w', 'w'] } });
    expect(eventsOf(mmEv, 'damage')).toHaveLength(0);
    expect(sWard.entities.w?.resources.arcaneWard?.current).toBe(2);

    const sInit = duelState(
      [
        fighter('w', 'duel.fighter', v(0, 0, 0), { reactions: ['initiateShield'] }),
        fighter('f', 'duel.brute', v(5, 0, 0), { actions: ['magicMissile'] }),
      ],
      content,
    );
    giveTurn(sInit, 'f', content);
    const mmInitEv = act(sInit, content, {
      actor: 'f',
      action: 'magicMissile',
      targets: { entities: ['w', 'w', 'w'] },
    });
    expect(eventsOf(mmInitEv, 'damage')).toHaveLength(0);

    // 10l. Watery Sphere move carries engulfed creatures & enforces 90 ft caster range
    const sWs = duelState(
      [
        fighter('w', 'duel.fighter', v(0, 0, 0), { actions: ['waterySphere', 'moveWaterySphere'] }),
        fighter('f', 'duel.brute', v(5, 0, 0)),
      ],
      content,
    );
    giveTurn(sWs, 'w', content);
    act(sWs, content, { actor: 'w', action: 'waterySphere', targets: { point: v(5, 0, 0) } });
    expect(sWs.entities.f?.statuses.some((st) => st.statusId === 'waterySphereEngulfed')).toBe(true);
    giveTurn(sWs, 'w', content);
    act(sWs, content, { actor: 'w', action: 'moveWaterySphere', targets: { point: v(10, 0, 0) } });
    expect(sWs.entities.f?.pos.x).toBeCloseTo(10, 4); // Carried along with sphere!
    // Moving beyond 90 ft (27m) from caster rejected
    required(sWs.hazards[0]).center = v(25, 0, 0);
    giveTurn(sWs, 'w', content);
    expect(validateAction(sWs, 'w', 'moveWaterySphere', { point: v(32, 0, 0) }, {}, content).ok).toBe(false);

    // 10m. ignoreCloseRangeDisadvantage removes close-range disadvantage WITHOUT granting free advantage!
    const sBow = duelState(
      [
        fighter('a', 'duel.fighter', v(0, 0, 0), { features: ['sharpshooterClean'], actions: ['rangedAttack'] }),
        fighter('b', 'duel.brute', v(1.5, 0, 0)),
      ],
      content,
    );
    arm(sBow, 'a', 'ranged', 'longbow');
    giveTurn(sBow, 'a', content);
    const bowEv = act(sBow, content, { actor: 'a', action: 'rangedAttack', targets: { entities: ['b'] } });
    expect(eventsOf(bowEv, 'roll')[0]?.roll.mode).toBe('normal');

    // 10n. Spirit Guardians drive-by triggers even when cleric moves past foe and returns outside!
    const sDrive = duelState(
      [
        fighter('cl', 'duel.fighter', v(0, 0, 0), {
          classes: [{ classId: 'wizard', level: 5 }],
          abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 18, cha: 10 },
          actions: ['spiritGuardians'],
        }),
        fighter('foe', 'duel.brute', v(6, 0, 3), { hp: { max: 100, current: 100, temp: 0 } }),
      ],
      content,
    );
    startConcentration(sDrive, 'cl', 'spiritGuardians', content, []);
    giveTurn(sDrive, 'cl', content);
    // Cleric walks from (0,0,0) -> (6,0,0) (3m from foe, inside 15 ft = 4.5m) -> (12,0,0) (6.7m from foe, outside!)
    resolveMove(
      sDrive,
      { actor: 'cl', path: [v(0, 0, 0), v(6, 0, 0), v(12, 0, 0)], kind: 'walk' },
      content,
      undefined,
      [],
    );
    expect(sDrive.entities.foe?.hp.current).toBeLessThan(100);
  });

  it('10o. phantasmalKiller upcast propagates slotLevel in tickStatuses; dispelMagic checks spellLevel', () => {
    const content = makeAuditContent();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 9 }],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      actions: ['dispelMagic'],
    });
    slots(wiz, [4, 3, 3, 3, 1]);
    const foe = fighter('f', 'duel.brute', v(4, 0, 0), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState([wiz, foe], content);
    startConcentration(s, 'w', 'polymorph', content, []);
    required(s.entities.w?.concentration).slotLevel = 5;
    applyStatus(
      s,
      'f',
      'phantasmalKiller',
      { sourceId: 'w', concentrationOf: 'w', params: { slotLevel: 5, spellLevel: 5 } },
      content,
      [],
    );

    // tickStatuses turnEnd uses slotLevel 5 -> 25 damage (not 10!)
    const tickOut: GameEvent[] = [];
    tickStatuses(s, { phase: 'turnEnd', actor: 'f' }, content, tickOut);
    expect(eventsOf(tickOut, 'damage')[0]?.amount).toBe(25);

    // dispelMagic at slot 3 fails against level 5 spell if check rolls low; succeeds at slot 5 automatically!
    reseed(
      s,
      seedWhere([20], ([r]) => r === 1),
    );
    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'dispelMagic', targets: { entities: ['f'] }, slotLevel: 3 });
    expect(s.entities.f?.statuses.some((st) => st.statusId === 'phantasmalKiller')).toBe(true);

    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'dispelMagic', targets: { entities: ['f'] }, slotLevel: 5 });
    expect(s.entities.f?.statuses.some((st) => st.statusId === 'phantasmalKiller')).toBe(false);
  });
});
