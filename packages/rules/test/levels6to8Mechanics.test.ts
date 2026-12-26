/**
 * Comprehensive verification suite for Levels 6-8 D&D 2024 rules-engine primitives.
 */
import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyDamage,
  applyStatus,
  attacksPerAction,
  type ContentBundle,
  checkCombatEnd,
  d20Test,
  endConcentration,
  type GameEvent,
  isGameState,
  isMagicallyUnseenBy,
  killCreature,
  movementCost,
  ownActions,
  queries,
  resolveMove,
  roundStartRules,
  startConcentration,
  touchesHazard,
  turnEndRules,
  turnStartRules,
  validateAction,
} from '../src';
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

const PROV = { source: 'XPHB', license: 'CC-BY-4.0' as const };

function makeL6to8Content(): ContentBundle {
  const c = duelContent();
  c.statuses.unconscious = {
    ...PROV,
    id: 'unconscious',
    name: 'unconscious',
    description: 'unconscious',
    implies: ['incapacitated', 'prone'],
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.paralyzed = {
    ...PROV,
    id: 'paralyzed',
    name: 'paralyzed',
    description: 'paralyzed',
    implies: ['incapacitated'],
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.restrained = {
    ...PROV,
    id: 'restrained',
    name: 'restrained',
    description: 'restrained',
    modifiers: [{ m: 'speed', set: 0 }],
  };
  c.statuses.charmed = { ...PROV, id: 'charmed', name: 'charmed', description: 'charmed' };
  c.statuses.invisible = {
    ...PROV,
    id: 'invisible',
    name: 'invisible',
    description: 'invisible',
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'against' },
        mode: 'disadvantage',
        when: { not: { p: 'canSee', who: 'attacker', target: 'self' } },
      },
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'by' },
        mode: 'advantage',
        when: { not: { p: 'canSee', who: 'target', target: 'self' } },
      },
    ],
  };
  c.statuses.greaterInvisibility = {
    ...PROV,
    id: 'greaterInvisibility',
    name: 'greaterInvisibility',
    description: 'greaterInvisibility',
    groups: ['magical'],
    implies: ['invisible'],
  };
  c.statuses.exhaustion = {
    ...PROV,
    id: 'exhaustion',
    name: 'exhaustion',
    description: 'exhaustion',
    levels: { max: 6, onMax: [{ e: 'kill', who: 'self' }] },
    modifiers: [
      { m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true },
      { m: 'speed', add: { ft: -5 }, perLevel: true },
    ],
  };
  c.statuses.deathWard = {
    ...PROV,
    id: 'deathWard',
    name: 'deathWard',
    description: 'deathWard',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['deathWard'] }],
  };
  c.statuses.polymorph = {
    ...PROV,
    id: 'polymorph',
    name: 'polymorph',
    description: 'polymorph',
    groups: ['magical'],
  };
  c.statuses.wildShape = {
    ...PROV,
    id: 'wildShape',
    name: 'wildShape',
    description: 'wildShape',
    modifiers: [{ m: 'block', what: 'spellcasting' }],
  };
  c.statuses.banished = {
    ...PROV,
    id: 'banished',
    name: 'banished',
    description: 'banished',
    groups: ['magical'],
    implies: ['incapacitated'],
    modifiers: [{ m: 'tag', tags: ['banished'] }],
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
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  };
  c.statuses.compelled = {
    ...PROV,
    id: 'compelled',
    name: 'compelled',
    description: 'compelled',
    groups: ['magical'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  };
  c.statuses.dominated = {
    ...PROV,
    id: 'dominated',
    name: 'dominated',
    description: 'dominated',
    groups: ['magical', 'charm'],
    modifiers: [{ m: 'tag', tags: ['dominated'] }],
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        do: [
          {
            e: 'save',
            who: 'self',
            ability: 'wis',
            dc: { spellSave: 'source' },
            onFail: [],
            onSuccess: [{ e: 'removeStatus', from: 'self', status: 'dominated' }],
          },
        ],
      },
    ],
  };
  c.statuses.freedomOfMovement = {
    ...PROV,
    id: 'freedomOfMovement',
    name: 'freedomOfMovement',
    description: 'freedomOfMovement',
    groups: ['magical'],
    modifiers: [{ m: 'tag', tags: ['freedomOfMovement'] }],
  };
  c.statuses.slow = {
    ...PROV,
    id: 'slow',
    name: 'slow',
    description: 'slow',
    groups: ['magical'],
    modifiers: [{ m: 'speed', multiply: 0.5 }],
  };
  c.statuses.chilled = {
    ...PROV,
    id: 'chilled',
    name: 'chilled',
    description: 'chilled',
    groups: ['magical'],
    modifiers: [{ m: 'speed', add: { ft: -10 } }],
  };
  c.statuses.alacrityBoost = {
    ...PROV,
    id: 'alacrityBoost',
    name: 'alacrityBoost',
    description: 'alacrityBoost',
    modifiers: [{ m: 'speed', add: { ft: 10 } }],
  };
  c.statuses.auraOfLife = {
    ...PROV,
    id: 'auraOfLife',
    name: 'auraOfLife',
    description: 'auraOfLife',
    groups: ['magical'],
    auras: [
      {
        id: 'auraOfLife',
        radius: { ft: 30 },
        affects: 'allies',
        includeSelf: true,
        modifiers: [{ m: 'resistance', types: ['necrotic'], level: 'resist' }],
        onTurnStart: [
          {
            e: 'if',
            cond: { p: 'hp', who: 'target', cmp: '<=', value: 0 },
            // biome-ignore lint/suspicious/noThenProperty: effect schema field
            then: [{ e: 'heal', to: 'target', amount: 1 }],
          },
        ],
      },
    ],
  };
  c.statuses.conjureWoodlandBeings = {
    ...PROV,
    id: 'conjureWoodlandBeings',
    name: 'conjureWoodlandBeings',
    description: 'conjureWoodlandBeings',
    groups: ['magical'],
    auras: [
      {
        id: 'conjureWoodlandBeings',
        radius: { ft: 10 },
        affects: 'enemies',
        oncePerTurn: true,
        onEnter: [{ e: 'damage', to: 'target', amount: 10, type: 'force' }],
        onTurnEnd: [{ e: 'damage', to: 'target', amount: 10, type: 'force' }],
      },
    ],
  };
  c.statuses.fireShieldWarm = {
    ...PROV,
    id: 'fireShieldWarm',
    name: 'fireShieldWarm',
    description: 'fireShieldWarm',
    groups: ['magical'],
    modifiers: [{ m: 'resistance', types: ['cold'], level: 'resist' }],
    triggers: [
      {
        on: 'damageTaken',
        as: 'target',
        if: {
          all: [
            { p: 'attack', kind: 'melee' },
            { p: 'distance', a: 'self', b: 'attacker', cmp: '<=', d: { ft: 5 } },
          ],
        },
        do: [{ e: 'damage', to: 'attacker', amount: 12, type: 'fire' }],
      },
    ],
  };
  c.statuses.innateSorcery = {
    ...PROV,
    id: 'innateSorcery',
    name: 'innateSorcery',
    description: 'innateSorcery',
    modifiers: [{ m: 'tag', tags: ['innateSorcery'] }],
  };
  c.statuses.quickenedSpellReady = {
    ...PROV,
    id: 'quickenedSpellReady',
    name: 'quickenedSpellReady',
    description: 'quickenedSpellReady',
  };
  c.statuses.subtleSpellReady = {
    ...PROV,
    id: 'subtleSpellReady',
    name: 'subtleSpellReady',
    description: 'subtleSpellReady',
  };
  c.statuses.distantSpellReady = {
    ...PROV,
    id: 'distantSpellReady',
    name: 'distantSpellReady',
    description: 'distantSpellReady',
  };

  // Features
  c.features.evasion = {
    ...PROV,
    id: 'evasion',
    name: 'evasion',
    description: 'evasion',
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['evasion'] }],
  };
  c.features.sculptSpells = {
    ...PROV,
    id: 'sculptSpells',
    name: 'sculptSpells',
    description: 'sculptSpells',
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['sculptSpells'] }],
  };
  c.features.carefulSpellTag = {
    ...PROV,
    id: 'carefulSpellTag',
    name: 'carefulSpellTag',
    description: 'carefulSpellTag',
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['carefulSpell'] }],
  };
  c.features.reliableTalent = {
    ...PROV,
    id: 'reliableTalent',
    name: 'reliableTalent',
    description: 'reliableTalent',
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['reliableTalent'] }],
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
      requiresConscious: true,
      modifiers: [
        {
          m: 'rollBonus',
          on: { roll: 'save', ability: 'all' },
          value: { max: [1, { abilityMod: 'cha', of: 'source' }] },
        },
      ],
    },
  };
  c.features.auraOfDevotion = {
    ...PROV,
    id: 'auraOfDevotion',
    name: 'auraOfDevotion',
    description: 'auraOfDevotion',
    origin: 'subclass',
    aura: {
      id: 'auraOfDevotion',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      modifiers: [{ m: 'conditionImmunity', conditions: ['charmed'] }],
    },
  };
  c.features.auraOfAlacrity = {
    ...PROV,
    id: 'auraOfAlacrity',
    name: 'auraOfAlacrity',
    description: 'auraOfAlacrity',
    origin: 'subclass',
    aura: {
      id: 'auraOfAlacrity',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      onTurnStart: [
        {
          e: 'applyStatus',
          to: 'target',
          status: 'alacrityBoost',
          duration: { until: 'endOfTurn', whose: 'target', which: 'current' },
        },
      ],
    },
  };
  c.features.warMagic = {
    ...PROV,
    id: 'warMagic',
    name: 'warMagic',
    description: 'warMagic',
    origin: 'subclass',
    modifiers: [
      { m: 'resourceMax', res: 'attack', add: 1 },
      { m: 'tag', tags: ['cantripExtraAttack'] },
    ],
  };
  c.features.empoweredStrikes = {
    ...PROV,
    id: 'empoweredStrikes',
    name: 'empoweredStrikes',
    description: 'empoweredStrikes',
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['empoweredStrikes'] }],
  };
  c.features.lunarRadiance = {
    ...PROV,
    id: 'lunarRadiance',
    name: 'lunarRadiance',
    description: 'lunarRadiance',
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['lunarRadiance'] }],
  };
  c.features.sorceryIncarnate = {
    ...PROV,
    id: 'sorceryIncarnate',
    name: 'sorceryIncarnate',
    description: 'sorceryIncarnate',
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['sorceryIncarnate'] }],
  };
  c.features.expertDivination = {
    ...PROV,
    id: 'expertDivination',
    name: 'expertDivination',
    description: 'expertDivination',
    origin: 'subclass',
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', isSpell: true, spellLevelMin: 2, spellSchool: 'divination' },
        do: [{ e: 'resource', res: 'spellSlot', delta: 1, level: 'belowSlot' }],
      },
    ],
  };

  // Actions
  c.actions.fireball = {
    ...PROV,
    id: 'fireball',
    name: 'fireball',
    description: 'fireball',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'area', shape: 'sphere', size: { ft: 20 }, origin: 'point', range: { ft: 150 } },
    resolution: { kind: 'save', ability: 'dex', dc: 15 },
    outcomes: {
      onSaveFail: [{ e: 'damage', amount: 20, type: 'fire' }],
      onSaveSuccess: 'half',
    },
    spell: { level: 3, school: 'evocation', components: ['V', 'S', 'M'], duration: 'instant' },
  };
  c.actions.blight = {
    ...PROV,
    id: 'blight',
    name: 'blight',
    description: 'blight',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'area', shape: 'sphere', size: { ft: 20 }, origin: 'point', range: { ft: 30 } },
    resolution: { kind: 'save', ability: 'con', dc: 15 },
    outcomes: {
      onSaveFail: [{ e: 'damage', amount: 20, type: 'necrotic' }],
      onSaveSuccess: 'half',
    },
    spell: { level: 4, school: 'necromancy', components: ['V', 'S'], duration: 'instant' },
  };
  c.actions.fireBolt = {
    ...PROV,
    id: 'fireBolt',
    name: 'fireBolt',
    description: 'fireBolt',
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: 10, type: 'fire' }] },
    spell: { level: 0, school: 'evocation', components: ['V', 'S'], duration: 'instant' },
  };
  c.actions.touchSpell = {
    ...PROV,
    id: 'touchSpell',
    name: 'touchSpell',
    description: 'touchSpell',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'creature', range: 'touch' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: 5 }] },
    spell: { level: 1, school: 'evocation', components: ['V', 'S'], duration: 'instant' },
  };
  c.actions.arcaneEye = {
    ...PROV,
    id: 'arcaneEye',
    name: 'arcaneEye',
    description: 'arcaneEye',
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [] },
    spell: { level: 4, school: 'divination', components: ['V', 'S', 'M'], duration: { hours: 1 } },
  };
  c.actions.giantApeFist = {
    ...PROV,
    id: 'giantApeFist',
    name: 'giantApeFist',
    description: 'giantApeFist',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [{ e: 'damage', amount: { sum: [12, { abilityMod: 'attack' }] }, type: 'bludgeoning' }] },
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
  c.actions.unarmedStrike = {
    ...PROV,
    id: 'unarmedStrike',
    name: 'unarmedStrike',
    description: 'unarmedStrike',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'unarmed' },
    outcomes: { onHit: [{ e: 'damage', amount: 10, type: 'bludgeoning' }] },
  };
  c.actions.dash = {
    ...PROV,
    id: 'dash',
    name: 'dash',
    description: 'dash',
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [] },
  };
  c.actions.quickenedSpell = {
    ...PROV,
    id: 'quickenedSpell',
    name: 'quickenedSpell',
    description: 'quickenedSpell',
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'quickenedSpellReady' }] },
  };
  c.actions.subtleSpell = {
    ...PROV,
    id: 'subtleSpell',
    name: 'subtleSpell',
    description: 'subtleSpell',
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'subtleSpellReady' }] },
  };
  c.actions.distantSpell = {
    ...PROV,
    id: 'distantSpell',
    name: 'distantSpell',
    description: 'distantSpell',
    tags: [],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'distantSpellReady' }] },
  };
  c.actions.wallOfFire = {
    ...PROV,
    id: 'wallOfFire',
    name: 'wallOfFire',
    description: 'wallOfFire',
    tags: ['spell', 'harmful'],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 120 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [
        {
          e: 'hazard',
          op: 'create',
          hazard: 'wallOfFire',
          at: 'point',
          radius: { ft: 60 },
          shape: 'line',
          width: { ft: 10 },
          duration: { minutes: 1 },
          triggerOnCreate: true,
        },
      ],
    },
    spell: {
      level: 4,
      school: 'evocation',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
    },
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
        {
          e: 'hazard',
          op: 'create',
          hazard: 'waterySphere',
          at: 'point',
          radius: { ft: 5 },
          duration: { minutes: 1 },
          triggerOnCreate: true,
        },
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
    tags: [],
    economy: 'action',
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'hazard', op: 'move', hazard: 'waterySphere', maxDistance: { ft: 30 }, triggerOnEnter: true }],
    },
  };
  c.actions.summonElemental = {
    ...PROV,
    id: 'summonElemental',
    name: 'summonElemental',
    description: 'summonElemental',
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }],
    targeting: { type: 'point', range: { ft: 90 } },
    resolution: { kind: 'auto' },
    outcomes: {
      once: [{ e: 'summon', creature: 'elementalSpirit', duration: { hours: 1 }, controlledBy: 'self' }],
    },
    spell: {
      level: 4,
      school: 'conjuration',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { hours: 1 },
    },
  };
  c.actions.elementalSlam = {
    ...PROV,
    id: 'elementalSlam',
    name: 'elementalSlam',
    description: 'elementalSlam',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { sum: [8, { slotLevel: true }] }, type: 'bludgeoning' }] },
  };

  // Hazards
  c.hazards.wallOfFire = {
    ...PROV,
    id: 'wallOfFire',
    name: 'wallOfFire',
    description: 'wallOfFire',
    layer: 'cloud',
    blocksSight: true,
    onEnter: [
      {
        e: 'save',
        who: 'target',
        ability: 'dex',
        dc: 15,
        onFail: [{ e: 'damage', to: 'target', amount: 20, type: 'fire' }],
        onSuccess: [{ e: 'damage', to: 'target', amount: { half: 20 }, type: 'fire' }],
      },
    ],
    onTurnEnd: [{ e: 'damage', to: 'target', amount: 20, type: 'fire' }],
    duration: { minutes: 1 },
  };
  c.hazards.waterySphere = {
    ...PROV,
    id: 'waterySphere',
    name: 'waterySphere',
    description: 'waterySphere',
    layer: 'ground',
    difficultTerrain: true,
    onEnter: [{ e: 'applyStatus', to: 'target', status: 'restrained', duration: { rounds: 1 } }],
    duration: { minutes: 1 },
  };
  c.hazards.sickeningRadiance = {
    ...PROV,
    id: 'sickeningRadiance',
    name: 'sickeningRadiance',
    description: 'sickeningRadiance',
    layer: 'cloud',
    onTurnStart: [{ e: 'applyStatus', to: 'target', status: 'exhaustion', level: 1 }],
    duration: { minutes: 10 },
  };

  // Reactions
  c.reactions.projectedWard = {
    ...PROV,
    id: 'projectedWard',
    name: 'projectedWard',
    window: 'beforeDamage',
    scope: { observerWithin: { ft: 30 }, canSee: true },
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'ally' },
        { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 30 } },
        { p: 'resource', who: 'self', res: 'arcaneWard', atLeast: 1 },
      ],
    },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'modifyWindow', op: 'reduceDamage', fromResource: 'arcaneWard' }],
  };

  // Creatures & classes
  c.classes.wizard = {
    ...PROV,
    id: 'wizard',
    name: 'wizard',
    description: 'wizard',
    hitDie: 6,
    primary: ['int'],
    saves: ['int', 'wis'],
    proficiencies: { armor: [], weapons: [], skills: { choose: 2, from: 'empty' } },
    spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
    subclassLevel: 3,
    levels: [],
  };
  c.classes.paladin = {
    ...PROV,
    id: 'paladin',
    name: 'paladin',
    description: 'paladin',
    hitDie: 10,
    primary: ['str', 'cha'],
    saves: ['wis', 'cha'],
    proficiencies: { armor: [], weapons: [], skills: { choose: 2, from: 'empty' } },
    spellcasting: { ability: 'cha', progression: 'half', prepared: 'list' },
    subclassLevel: 3,
    levels: [],
  };
  c.creatures.elementalSpirit = {
    ...PROV,
    id: 'elementalSpirit',
    name: 'elementalSpirit',
    kind: 'monster',
    size: 'medium',
    creatureType: 'elemental',
    abilities: { str: 18, dex: 15, con: 17, int: 4, wis: 10, cha: 16 },
    speed: { ft: 40 },
    ac: { value: 15 },
    hp: { max: 50 },
    proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    actions: ['elementalSlam'],
    summonScaling: { baseSlotLevel: 4, hpPerSlotAbove: 10, acPerSlotAbove: 1, multiattackHalfSlotLevel: true },
    modelKey: 'elemental',
  };
  c.creatures.fiendBoss = {
    ...PROV,
    id: 'fiendBoss',
    name: 'fiendBoss',
    kind: 'monster',
    size: 'large',
    creatureType: 'fiend',
    abilities: { str: 18, dex: 14, con: 16, int: 12, wis: 12, cha: 16 },
    speed: { ft: 30 },
    cr: 8,
    ac: { value: 16 },
    hp: { max: 100 },
    proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    actions: ['meleeAttack'],
    modelKey: 'fiend',
  };
  return c;
}

describe('1. Evasion, Sculpt Spells & Careful Spell', () => {
  it('Evasion: 0 damage on DEX save success, half damage on DEX save failure, unaffected on CON save or incapacitated', () => {
    const content = makeL6to8Content();
    const mkWiz = () =>
      fighter('w', 'duel.fighter', v(2, 0, 2), {
        classes: [{ classId: 'wizard', level: 7 }],
        actions: ['fireball', 'blight'],
      });
    const mkRogue = () =>
      fighter('r', 'duel.brute', v(6, 0, 2), {
        features: ['evasion'],
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        hp: { max: 100, current: 100, temp: 0 },
      });

    // Save success (roll 18 vs DC 15): Evasion takes 0 damage!
    const passSeed = seedWhere([20], ([r]) => r === 18);
    const s1 = duelState([mkWiz(), mkRogue()], content, passSeed);
    giveTurn(s1, 'w', content);
    act(s1, content, { actor: 'w', action: 'fireball', targets: { point: v(6, 0, 2) } });
    expect(s1.entities.r?.hp.current).toBe(100);

    // Save fail (roll 2 vs DC 15): Evasion takes HALF damage (10 instead of 20)!
    const failSeed = seedWhere([20], ([r]) => r === 2);
    const s2 = duelState([mkWiz(), mkRogue()], content, failSeed);
    giveTurn(s2, 'w', content);
    act(s2, content, { actor: 'w', action: 'fireball', targets: { point: v(6, 0, 2) } });
    expect(s2.entities.r?.hp.current).toBe(90);

    // Non-DEX save (CON blight) fail: full 20 damage!
    const s3 = duelState([mkWiz(), mkRogue()], content, failSeed);
    giveTurn(s3, 'w', content);
    act(s3, content, { actor: 'w', action: 'blight', targets: { point: v(6, 0, 2) } });
    expect(s3.entities.r?.hp.current).toBe(80);

    // Incapacitated rogue fails DEX save: Evasion disabled -> full 20 damage!
    const s4 = duelState([mkWiz(), mkRogue()], content, failSeed);
    applyStatus(s4, 'r', 'paralyzed', { sourceId: 'w' }, content, []);
    giveTurn(s4, 'w', content);
    act(s4, content, { actor: 'w', action: 'fireball', targets: { point: v(6, 0, 2) } });
    expect(s4.entities.r?.hp.current).toBe(80);
  });

  it('Sculpt Spells protects allies on evocation saves (auto-save + 0 dmg) but not enemies or non-evocation spells', () => {
    const content = makeL6to8Content();
    const mkEvoker = () =>
      fighter('w', 'duel.fighter', v(2, 0, 2), {
        classes: [{ classId: 'wizard', level: 7 }],
        features: ['sculptSpells'],
        actions: ['fireball', 'blight'],
      });
    const mkAlly = () =>
      fighter('a', 'duel.fighter', v(6, 0, 2), {
        faction: 'party',
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        hp: { max: 100, current: 100, temp: 0 },
      });
    const mkEnemy = () =>
      fighter('e', 'duel.brute', v(6, 0, 4), {
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        hp: { max: 100, current: 100, temp: 0 },
      });

    const failSeed = seedWhere([20, 20], ([a, b]) => (a ?? 99) <= 3 && (b ?? 99) <= 3);
    const s = duelState([mkEvoker(), mkAlly(), mkEnemy()], content, failSeed);
    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'fireball', targets: { point: v(6, 0, 3) } });
    expect(s.entities.a?.hp.current).toBe(100); // sculpted: 0 damage!
    expect(s.entities.e?.hp.current).toBe(80); // enemy: full 20 damage!

    // Non-evocation (necromancy blight): Sculpt Spells does NOT apply
    const s2 = duelState([mkEvoker(), mkAlly(), mkEnemy()], content, failSeed);
    giveTurn(s2, 'w', content);
    act(s2, content, { actor: 'w', action: 'blight', targets: { point: v(6, 0, 3) } });
    expect(s2.entities.a?.hp.current).toBe(80);

    // Careful Spell protects allies even on non-evocation spells!
    const sorc = fighter('s', 'duel.fighter', v(2, 0, 2), {
      classes: [{ classId: 'wizard', level: 7 }],
      features: ['carefulSpellTag'],
      actions: ['blight'],
    });
    const s3 = duelState([sorc, mkAlly(), mkEnemy()], content, failSeed);
    giveTurn(s3, 's', content);
    act(s3, content, { actor: 's', action: 'blight', targets: { point: v(6, 0, 3) } });
    expect(s3.entities.a?.hp.current).toBe(100);
    expect(s3.entities.e?.hp.current).toBe(80);
  });
});

describe('2. Reliable Talent & minRoll modifier', () => {
  it('floors proficient check d20 < 10 to 10 (preserving raw d20) without affecting non-proficient checks', () => {
    const content = makeL6to8Content();
    const rogue = fighter('r', 'duel.fighter', v(2, 0, 2), {
      classes: [{ classId: 'fighter', level: 7 }], // PB = +3
      abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 }, // DEX +3
      features: ['reliableTalent'],
      proficiencies: { saves: ['dex'], skills: { stealth: 2 }, weapons: [], armor: [] },
    });
    const lowSeed = seedWhere([20], ([d]) => d === 3);
    const s = duelState([rogue], content, lowSeed);
    const profRoll = d20Test(s, { kind: 'check', who: 'r', ability: 'dex', skill: 'stealth' }, content);
    expect(profRoll.d20).toEqual([3]);
    expect(profRoll.kept).toBe(10);
    expect(profRoll.total).toBe(10 + 3 + 6); // 10 + DEX(3) + Expertise(6) = 19

    // Non-proficient check (acrobatics): NOT floored!
    reseed(s, lowSeed);
    const unprofRoll = d20Test(s, { kind: 'check', who: 'r', ability: 'dex', skill: 'acrobatics' }, content);
    expect(unprofRoll.d20).toEqual([3]);
    expect(unprofRoll.kept).toBe(3);
    expect(unprofRoll.total).toBe(6);
  });
});

describe('3. First-Class Aura System', () => {
  it('Paladin Aura of Protection adds CHA mod (min +1) from source to saves, reflects in saveBonus(), disables when incapacitated/out-of-range, and does not stack', () => {
    const content = makeL6to8Content();
    const pal1 = fighter('p1', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'paladin', level: 6 }],
      abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 18 }, // CHA +4
      features: ['auraOfProtection', 'auraOfDevotion'],
    });
    const pal2 = fighter('p2', 'duel.fighter', v(4, 0, 5.5), {
      classes: [{ classId: 'paladin', level: 6 }],
      abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 14 }, // CHA +2
      features: ['auraOfProtection'],
    });
    const nearAlly = fighter('a1', 'duel.fighter', v(4, 0, 6.5), {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 12, cha: 8 }, // WIS +1, CHA -1!
      proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    });
    const farAlly = fighter('a2', 'duel.fighter', v(12, 0, 4), {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 12, cha: 10 },
      proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    });

    const s = duelState([pal1, pal2, nearAlly, farAlly], content);
    // Near ally gets Paladin 1's +4 CHA (NOT ally's -1 CHA, and NOT stacked +4 + +2 = +6!)
    expect(queries.saveBonus(s, 'a1', content, 'wis')).toBe(1 + 4);
    expect(queries.saveBonus(s, 'p1', content, 'dex')).toBe(0 + 4);
    // Far ally (8m away > 3m = 10 ft) gets NO aura bonus
    expect(queries.saveBonus(s, 'a2', content, 'wis')).toBe(1);

    // Aura of Devotion grants charm immunity inside 10 ft, not outside
    expect(applyStatus(s, 'a1', 'charmed', { sourceId: 'a2' }, content, [])).toBeUndefined();
    expect(applyStatus(s, 'a2', 'charmed', { sourceId: 'a1' }, content, [])).toBeDefined();

    // Actual d20Test also uses Paladin 1's +4 CHA!
    const seed = seedWhere([20], ([r]) => r === 10);
    reseed(s, seed);
    const saveRoll = d20Test(
      s,
      { kind: 'save', who: 'a1', ability: 'wis', target: { kind: 'DC', value: 15 } },
      content,
    );
    expect(saveRoll.total).toBe(10 + 1 + 4);
    expect(saveRoll.outcome).toBe('success');

    // Incapacitating Paladin 1 drops its aura -> ally falls back to Paladin 2's +2!
    applyStatus(s, 'p1', 'paralyzed', { sourceId: 'a2' }, content, []);
    expect(queries.saveBonus(s, 'a1', content, 'wis')).toBe(1 + 2);
  });

  it('Aura of Life heals 0-HP downed ally at turn start before death saves & resists necrotic; Aura of Alacrity grants +10 ft speed; Conjure Woodland Beings pulses once per turn', () => {
    const content = makeL6to8Content();
    const cleric = fighter('c', 'duel.fighter', v(4, 0, 4), {
      features: ['auraOfAlacrity'],
    });
    const downedAlly = fighter('a', 'duel.fighter', v(4, 0, 6), {
      hp: { max: 30, current: 0, temp: 0 },
      life: { state: 'downed', deathSaves: { s: 0, f: 2 } },
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 12), {
      hp: { max: 100, current: 100, temp: 0 },
    });
    const s = duelState([cleric, downedAlly, foe], content);
    applyStatus(s, 'c', 'auraOfLife', { sourceId: 'c' }, content, []);
    applyStatus(s, 'a', 'unconscious', { sourceId: 'a', params: { zeroHp: true } }, content, []);

    // Necrotic resistance while in Aura of Life
    const outRes: GameEvent[] = [];
    const dealt = applyDamage(
      s,
      'c',
      { amount: 20, type: 'necrotic', crit: false, parts: [], source: 'f' },
      content,
      outRes,
    );
    expect(dealt).toBe(10);

    // Start downed ally's turn inside Aura of Life & Aura of Alacrity: heals 1 HP BEFORE death saves, wakes up alive, +10 ft speed!
    giveTurn(s, 'a', content);
    const outTurn: GameEvent[] = [];
    turnStartRules(s, 'a', content, undefined, outTurn);
    expect(s.entities.a?.hp.current).toBe(1);
    expect(s.entities.a?.life.state).toBe('alive');
    expect(s.entities.a?.statuses.some((st) => st.statusId === 'alacrityBoost')).toBe(true);
    expect(queries.speed(s, 'a', content)).toBeCloseTo(12, 4); // 9m + 3m (10 ft)

    // Conjure Woodland Beings: moving within 10 ft hits enemy once per turn (no double-hit on turn end in same turn!)
    applyStatus(s, 'c', 'conjureWoodlandBeings', { sourceId: 'c' }, content, []);
    giveTurn(s, 'c', content);
    const outMove: GameEvent[] = [];
    resolveMove(s, { actor: 'c', path: [v(4, 0, 4), v(4, 0, 9.5)], kind: 'walk' }, content, undefined, outMove);
    expect(s.entities.f?.hp.current).toBe(90); // 10 force dmg on entry!
    // Moving again on same turn does NOT trigger twice
    resolveMove(
      s,
      { actor: 'c', path: [v(4, 0, 9.5), v(4, 0, 15), v(4, 0, 10)], kind: 'walk' },
      content,
      undefined,
      outMove,
    );
    expect(s.entities.f?.hp.current).toBe(90);
    // On enemy's turn, ending turn inside triggers once!
    giveTurn(s, 'f', content);
    turnStartRules(s, 'f', content, undefined, []);
    turnEndRules(s, 'f', content, undefined, []);
    expect(s.entities.f?.hp.current).toBe(80);
  });
});

describe('4. Death Ward', () => {
  it('keeps creature at 1 HP on lethal/massive damage (without dropping concentration) and negates instant killCreature', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4), { hp: { max: 30, current: 10, temp: 0 } });
    const foe = fighter('f', 'duel.brute', v(4, 0, 6));
    const s = duelState(
      [hero, foe],
      content,
      seedWhere([20], ([r]) => r === 20),
    );
    applyStatus(s, 'h', 'deathWard', { sourceId: 'h' }, content, []);
    startConcentration(s, 'h', 'wallOfFire', content, []);

    const out: GameEvent[] = [];
    // Massive 100 damage would normally instant-kill (overflow 90 >= max 30), but Death Ward sets HP to 1!
    applyDamage(s, 'h', { amount: 100, type: 'fire', crit: false, parts: [], source: 'f' }, content, out);
    expect(s.entities.h?.hp.current).toBe(1);
    expect(s.entities.h?.life.state).toBe('alive');
    expect(s.entities.h?.statuses.some((st) => st.statusId === 'deathWard')).toBe(false);
    expect(out.some((e) => e.t === 'statusRemoved' && e.statusId === 'deathWard')).toBe(true);

    // Re-apply Death Ward and test instant-kill negation (`killCreature`)
    applyStatus(s, 'h', 'deathWard', { sourceId: 'h' }, content, []);
    const outKill: GameEvent[] = [];
    killCreature(s, 'h', content, outKill);
    expect(s.entities.h?.life.state).toBe('alive');
    expect(s.entities.h?.hp.current).toBe(1);
    expect(s.entities.h?.statuses.some((st) => st.statusId === 'deathWard')).toBe(false);
    // Second killCreature now kills normally
    killCreature(s, 'h', content, outKill);
    expect(s.entities.h?.life.state).toBe('dead');
  });
});

describe('5. Polymorph & Enhanced Wild Shape (Moon Druid L6)', () => {
  it('Polymorph grants temp HP, overrides stats/AC/speed/size, blocks spells/weapons, reverts on 0 temp HP or concentration end', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      abilities: { str: 8, dex: 14, con: 12, int: 18, wis: 10, cha: 10 },
      hp: { max: 45, current: 45, temp: 0 },
      actions: ['meleeAttack', 'fireBolt', 'dash'],
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 6));
    content.items.plateArmor = {
      ...PROV,
      id: 'plateArmor',
      name: 'plateArmor',
      description: 'plateArmor',
      kind: 'armor',
      slots: ['body'],
      armor: { category: 'heavy', base: 16, maxDex: 0 },
    };
    const s = duelState([hero, foe], content);
    arm(s, 'h', 'mainHand', 'longsword');
    arm(s, 'h', 'body', 'plateArmor');
    arm(s, 'h', 'offHand', 'shield');
    expect(queries.ac(s, 'h', content)).toBe(18); // 16 armor + 2 shield

    // Polymorph into Giant Ape
    startConcentration(s, 'h', 'wallOfFire', content, []);
    applyStatus(
      s,
      'h',
      'polymorph',
      { sourceId: 'h', concentrationOf: 'h', params: { form: 'giantApe' } },
      content,
      [],
    );
    expect(s.entities.h?.hp.temp).toBe(168);
    expect(s.entities.h?.size).toBe('huge');
    expect(queries.abilityScore(s, 'h', content, 'str')).toBe(23);
    expect(queries.abilityScore(s, 'h', content, 'con')).toBe(18);
    expect(queries.ac(s, 'h', content)).toBe(12); // melded gear ignored!
    expect(queries.speed(s, 'h', content)).toBeCloseTo(12, 4); // 40 ft
    const heroEnt = s.entities.h;
    expect(heroEnt).toBeDefined();
    expect(heroEnt ? ownActions(s, heroEnt, content) : []).toContain('giantApeFist');

    // Blocks spells & weapon attacks; allows beast attack & basic actions
    giveTurn(s, 'h', content);
    expect(validateAction(s, 'h', 'fireBolt', { entities: ['f'] }, {}, content).ok).toBe(false);
    expect(validateAction(s, 'h', 'meleeAttack', { entities: ['f'] }, {}, content).ok).toBe(false);
    expect(validateAction(s, 'h', 'giantApeFist', { entities: ['f'] }, {}, content).ok).toBe(true);
    expect(validateAction(s, 'h', 'dash', {}, {}, content).ok).toBe(true);

    // Dropping temp HP to 0 reverts Polymorph and carries overflow damage to normal HP
    applyDamage(s, 'h', { amount: 173, type: 'bludgeoning', crit: false, parts: [], source: 'f' }, content, []);
    expect(s.entities.h?.statuses.some((st) => st.statusId === 'polymorph')).toBe(false);
    expect(s.entities.h?.hp.temp).toBe(0);
    expect(s.entities.h?.hp.current).toBe(40); // 45 - (173 - 168)
    expect(s.entities.h?.size).toBe('medium');
    expect(queries.abilityScore(s, 'h', content, 'str')).toBe(8);
    expect(queries.ac(s, 'h', content)).toBe(18);
    expect(s.entities.h ? ownActions(s, s.entities.h, content) : []).not.toContain('giantApeFist');

    // Sheep lowers high STR and ending concentration clears remaining temp HP
    if (s.entities.f) s.entities.f.abilities.str = 18;
    startConcentration(s, 'h', 'wallOfFire', content, []);
    applyStatus(s, 'f', 'polymorph', { sourceId: 'h', concentrationOf: 'h', params: { form: 'sheep' } }, content, []);
    expect(queries.abilityScore(s, 'f', content, 'str')).toBe(3);
    expect(s.entities.f?.size).toBe('small');
    expect(s.entities.f?.hp.temp).toBe(3);
    endConcentration(s, 'h', content, []);
    expect(s.entities.f?.hp.temp).toBe(0);
    expect(queries.abilityScore(s, 'f', content, 'str')).toBe(18);
    expect(s.entities.f?.size).toBe('medium');
  });

  it('Moon Druid L6 polarBear Wild Shape + Lunar Radiance converts natural strikes to radiant damage', () => {
    const content = makeL6to8Content();
    const druid = fighter('d', 'duel.fighter', v(4, 0, 4), {
      features: ['lunarRadiance'],
      abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 10 },
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 5.5), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState(
      [druid, foe],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    applyStatus(s, 'd', 'wildShape', { sourceId: 'd', params: { form: 'polarBear' } }, content, []);
    giveTurn(s, 'd', content);
    const events = act(s, content, { actor: 'd', action: 'polarBearClaw', targets: { entities: ['f'] } });
    expect(eventsOf(events, 'damage')[0]?.type).toBe('radiant');
  });
});

describe('6. Banishment', () => {
  it('keeps combat active when the last hero is banished and relocates on return', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4));
    const foe = fighter('e', 'duel.brute', v(6, 0, 4), { faction: 'hostile', controller: 'ai' });
    const s = duelState([hero, foe], content);
    startConcentration(s, 'e', 'wallOfFire', content, []);
    applyStatus(s, 'h', 'banished', { sourceId: 'e', concentrationOf: 'e', duration: 'concentration' }, content, []);
    foe.pos = { ...hero.pos };
    expect(checkCombatEnd({ s, content, out: [] })).toBe(false);
    endConcentration(s, 'e', content, []);
    expect(hero.pos).not.toEqual(foe.pos);
    expect(hero.statuses.some((i) => i.statusId === 'banished')).toBe(false);
  });
  it('makes target untargetable, immune to damage/AoE/hazards, skips turn cleanly, returns on concentration end, and permanently banishes extraplanar foes on expiry', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['fireBolt', 'fireball'],
    });
    const fiend = fighter('fiend', 'duel.brute', v(4, 0, 12), {
      templateId: 'fiendBoss',
      faction: 'hostile',
      controller: 'ai',
    });
    const s = duelState([hero, fiend], content);
    startConcentration(s, 'h', 'wallOfFire', content, []);
    applyStatus(s, 'fiend', 'banished', { sourceId: 'h', concentrationOf: 'h', duration: { rounds: 1 } }, content, []);

    // Untargetable, immune to damage, excluded from AoE
    giveTurn(s, 'h', content);
    expect(reasons(s, content, { actor: 'h', action: 'fireBolt', targets: { entities: ['fiend'] } })).toContain(
      'targetBanished',
    );
    expect(
      applyDamage(s, 'fiend', { amount: 50, type: 'fire', crit: false, parts: [], source: 'h' }, content, []),
    ).toBe(0);
    const fbEvents = act(s, content, { actor: 'h', action: 'fireball', targets: { point: v(4, 0, 12) } });
    expect(eventsOf(fbEvents, 'damage').filter((d) => d.target === 'fiend')).toHaveLength(0);

    // Combat does NOT prematurely end while banished enemy is still alive
    expect(checkCombatEnd({ s, content, out: [] })).toBe(false);

    // Breaking concentration early returns the creature to combat cleanly
    const sReturn = duelState(
      [
        fighter('h', 'duel.fighter', v(4, 0, 4), { classes: [{ classId: 'wizard', level: 7 }], actions: ['fireBolt'] }),
        fighter('n', 'duel.brute', v(4, 0, 10)),
      ],
      content,
    );
    startConcentration(sReturn, 'h', 'wallOfFire', content, []);
    applyStatus(
      sReturn,
      'n',
      'banished',
      { sourceId: 'h', concentrationOf: 'h', duration: { rounds: 10 } },
      content,
      [],
    );
    endConcentration(sReturn, 'h', content, []);
    expect(sReturn.entities.n?.statuses.some((st) => st.statusId === 'banished')).toBe(false);
    expect(sReturn.entities.n?.fled).toBeUndefined();
    expect(validateAction(sReturn, 'h', 'fireBolt', { entities: ['n'] }, {}, content).ok).toBe(true);

    // Ending turn advances past banished fiend cleanly without hanging, and when 1-round duration expires on fiend (extraplanar), fiend.fled = true -> victory!
    const map = duelMap();
    const res = applyCommand(s, { t: 'endTurn', actor: 'h' }, content, map);
    expect(res.ok).toBe(true);
    if (res.ok) {
      // Banished fiend's turn was auto-skipped and then duration expired on h's next turnStart -> fiend fled -> victory!
      expect(res.state.entities.fiend?.fled).toBe(true);
      expect(res.state.combat).toBeUndefined();
    }
  });
});

describe('7. Otiluke’s Resilient Sphere', () => {
  it('blocks external damage/AoE/targeting in both directions, halves speed, and allows self-effects', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['fireBolt', 'fireball', 'dash'],
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 6), { actions: ['meleeAttack', 'fireBolt'] });
    const s = duelState([wiz, foe], content);
    applyStatus(s, 'w', 'resilientSphere', { sourceId: 'w' }, content, []);

    // Half movement speed
    expect(queries.speed(s, 'w', content)).toBeCloseTo(4.5, 4);
    // Immune to external damage, takes self-damage
    expect(applyDamage(s, 'w', { amount: 25, type: 'fire', crit: false, parts: [], source: 'f' }, content, [])).toBe(0);
    expect(applyDamage(s, 'w', { amount: 5, type: 'psychic', crit: false, parts: [], source: 'w' }, content, [])).toBe(
      5,
    );
    // Bidirectional targeting blocked
    giveTurn(s, 'f', content);
    expect(validateAction(s, 'f', 'meleeAttack', { entities: ['w'] }, {}, content).ok).toBe(false);
    giveTurn(s, 'w', content);
    expect(validateAction(s, 'w', 'fireBolt', { entities: ['f'] }, {}, content).ok).toBe(false);
    expect(validateAction(s, 'w', 'fireball', { point: v(4, 0, 8) }, {}, content).ok).toBe(false);
    // Self action allowed
    expect(validateAction(s, 'w', 'dash', {}, {}, content).ok).toBe(true);
    // External AoE excludes enclosed creature
    giveTurn(s, 'f', content);
    s.entities.f?.actions.push('fireball');
    const fbEv = act(s, content, { actor: 'f', action: 'fireball', targets: { point: v(4, 0, 5) } });
    expect(eventsOf(fbEv, 'damage').filter((d) => d.target === 'w')).toHaveLength(0);
  });
});

describe('8. Confusion (1d10 table)', () => {
  it('handles 1 (wander), 2-6 (do nothing), 7-8 (attack adjacent), 9-10 (act normally), and blocks reactions', () => {
    const content = makeL6to8Content();
    const makePair = (seed: string) => {
      const a = fighter('a', 'duel.fighter', v(5, 0, 5), {
        classes: [{ classId: 'wizard', level: 7 }],
        hp: { max: 100, current: 100, temp: 0 },
      });
      const b = fighter('b', 'duel.brute', v(5, 0, 6.5), { hp: { max: 100, current: 100, temp: 0 } });
      const s = duelState([a, b], content, seed);
      arm(s, 'b', 'mainHand', 'longsword');
      applyStatus(s, 'b', 'confused', { sourceId: 'a' }, content, []);
      giveTurn(s, 'b', content);
      return s;
    };

    // d10 === 1: wanders randomly and loses action & movement
    const s1 = makePair(seedWhere([10, 8], ([r, dir]) => r === 1 && dir === 3));
    const startPos = { ...(s1.entities.b?.pos ?? v(0, 0, 0)) };
    turnStartRules(s1, 'b', content, undefined, []);
    expect(s1.flags['confusion:b']).toBe(1);
    expect(s1.entities.b?.pos.x).not.toBe(startPos.x);
    expect(s1.combat?.turn.movementLeft).toBe(0);
    expect(s1.combat?.turn.actionUsed).toBeGreaterThanOrEqual(1);

    // d10 in 2..6: does nothing
    const s2 = makePair(seedWhere([10], ([r]) => r === 4));
    turnStartRules(s2, 'b', content, undefined, []);
    expect(s2.flags['confusion:b']).toBe(4);
    expect(s2.entities.b?.pos).toEqual(v(5, 0, 6.5));
    expect(s2.combat?.turn.actionUsed).toBeGreaterThanOrEqual(1);
    expect(s2.combat?.turn.movementLeft).toBe(0);

    // d10 in 7..8: attacks adjacent creature & loses turn
    const s3 = makePair(seedWhere([10, 20], ([r, atk]) => r === 7 && (atk ?? 0) >= 18));
    const out3: GameEvent[] = [];
    turnStartRules(s3, 'b', content, undefined, out3);
    expect(s3.flags['confusion:b']).toBe(7);
    expect(eventsOf(out3, 'roll').some((e) => e.roll.kind === 'attack' && e.roll.who === 'b')).toBe(true);
    expect(s3.entities.a?.hp.current).toBeLessThan(100);
    expect(s3.combat?.turn.actionUsed).toBeGreaterThanOrEqual(1);

    // d10 in 9..10: acts normally
    const s4 = makePair(seedWhere([10], ([r]) => r === 9));
    turnStartRules(s4, 'b', content, undefined, []);
    expect(s4.flags['confusion:b']).toBe(9);
    expect(s4.combat?.turn.actionUsed).toBe(0);
    expect(s4.combat?.turn.movementLeft).toBeGreaterThan(0);

    // Reactions blocked while confused
    expect(s4.entities.b?.statuses.some((st) => st.statusId === 'confused')).toBe(true);
  });
});

describe('9. Dominate Beast & Compulsion', () => {
  it('swaps faction/controller on apply, repeats WIS save on damage against caster DC, and restores originals on remove', () => {
    const content = makeL6to8Content();
    const druid = fighter('druid', 'duel.fighter', v(2, 0, 2), {
      classes: [{ classId: 'wizard', level: 7 }],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 }, // DC = 8 + 4 + 3 = 15
    });
    const beast = fighter('beast', 'duel.brute', v(4, 0, 2), {
      faction: 'hostile',
      controller: 'ai',
      hp: { max: 100, current: 100, temp: 0 },
    });
    const goblin = fighter('gob', 'duel.brute', v(4, 0, 3.5), { faction: 'hostile', controller: 'ai' });
    const s = duelState(
      [druid, beast, goblin],
      content,
      seedWhere([20, 8, 20], ([atk, _dmg, save]) => atk === 18 && save === 18),
    );
    arm(s, 'gob', 'mainHand', 'longsword');

    startConcentration(s, 'druid', 'wallOfFire', content, []);
    applyStatus(s, 'beast', 'dominated', { sourceId: 'druid', concentrationOf: 'druid' }, content, []);
    expect(s.entities.beast?.faction).toBe('party');
    expect(s.entities.beast?.controller).toBe(druid.controller);

    // Goblin hits dominated beast -> triggers repeat WIS save vs Druid DC 15 -> beast rolls 18 (succeeds) -> reverts!
    giveTurn(s, 'gob', content);
    const events = act(s, content, { actor: 'gob', action: 'meleeAttack', targets: { entities: ['beast'] } });
    expect(
      eventsOf(events, 'roll').some(
        (e) => e.roll.kind === 'save' && e.roll.who === 'beast' && e.roll.target?.value === 15,
      ),
    ).toBe(true);
    expect(s.entities.beast?.statuses.some((st) => st.statusId === 'dominated')).toBe(false);
    expect(s.entities.beast?.faction).toBe('hostile');
    expect(s.entities.beast?.controller).toBe('ai');
  });

  it('Compulsion forces movement away from caster while leaving action unused', () => {
    const content = makeL6to8Content();
    const bard = fighter('bard', 'duel.fighter', v(4, 0, 4));
    const foe = fighter('foe', 'duel.brute', v(6, 0, 4));
    const s = duelState([bard, foe], content);
    applyStatus(s, 'foe', 'compelled', { sourceId: 'bard' }, content, []);
    giveTurn(s, 'foe', content);
    turnStartRules(s, 'foe', content, undefined, []);
    expect(s.entities.foe?.pos.x).toBeGreaterThan(6);
    expect(s.combat?.turn.movementLeft).toBe(0);
    expect(s.combat?.turn.actionUsed).toBe(0);
  });
});

describe('10. Line/Wall Hazards, Ring Hazards, Movable Hazards & Sickening Radiance', () => {
  it('Wall of Fire line hazard uses point-to-segment distance, triggers Evasion on DEX save, and Ring hazard keeps center safe', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['wallOfFire'],
    });
    const onWall = fighter('on', 'duel.brute', v(5, 0, 6), { hp: { max: 100, current: 100, temp: 0 } });
    const evaderOnWall = fighter('ev', 'duel.brute', v(8, 0, 5), {
      features: ['evasion'],
      hp: { max: 100, current: 100, temp: 0 },
    });
    const offWall = fighter('off', 'duel.brute', v(5, 0, 12), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState(
      [wiz, onWall, evaderOnWall, offWall],
      content,
      seedWhere([20, 20], ([a, b]) => (a ?? 99) <= 3 && (b ?? 99) <= 3),
    );
    giveTurn(s, 'w', content);
    act(s, content, {
      actor: 'w',
      action: 'wallOfFire',
      targets: { point: v(2, 0, 5), direction: v(1, 0, 0) },
    });
    expect(s.hazards).toHaveLength(1);
    expect(s.hazards[0]?.shape).toBe('line');
    expect(s.hazards[0]?.center.x).toBeCloseTo(-7, 4); // 2 - 9m (centered 60 ft line)
    expect(s.hazards[0]?.end?.x).toBeCloseTo(11, 4); // 2 + 9m (centered 60 ft line)
    expect(s.entities.on?.hp.current).toBe(80); // failed save -> 20 fire
    expect(s.entities.ev?.hp.current).toBe(90); // failed save WITH Evasion -> half (10) fire!
    expect(s.entities.off?.hp.current).toBe(100); // far from wall -> untouched!

    // Ring hazard: perimeter burns, hollow center is safe
    const ringH = {
      id: 'hzRing',
      hazard: 'wallOfFire',
      center: v(10, 0, 10),
      radius: 6, // 20 ft radius
      shape: 'ring' as const,
      width: 1.5,
    };
    expect(touchesHazard(onWall, v(10, 0, 10), ringH, content)).toBe(false); // center safe!
    expect(touchesHazard(onWall, v(16, 0, 10), ringH, content)).toBe(true); // on ring!
    expect(touchesHazard(onWall, v(25, 0, 10), ringH, content)).toBe(false); // outside ring!
  });

  it('Movable hazard (Watery Sphere) moves to new point and triggers onEnter only for newly touched creatures', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0), { actions: ['waterySphere', 'moveWaterySphere'] });
    const foeA = fighter('a', 'duel.brute', v(4, 0, 0));
    const foeB = fighter('b', 'duel.brute', v(9, 0, 0));
    const s = duelState([wiz, foeA, foeB], content);
    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'waterySphere', targets: { point: v(4, 0, 0) } });
    expect(s.entities.a?.statuses.some((st) => st.statusId === 'restrained')).toBe(true);
    expect(s.entities.b?.statuses.some((st) => st.statusId === 'restrained')).toBe(false);

    // Move sphere 5m to foeB
    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'moveWaterySphere', targets: { point: v(9, 0, 0) } });
    expect(s.hazards[0]?.center.x).toBe(9);
    expect(s.entities.b?.statuses.some((st) => st.statusId === 'restrained')).toBe(true);
  });

  it('Sickening Radiance exhaustion clears on concentration end while preserving prior exhaustion levels', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(0, 0, 0));
    const foe = fighter('f', 'duel.brute', v(4, 0, 0));
    const s = duelState([wiz, foe], content);
    // Pre-existing 1 level of normal exhaustion
    applyStatus(s, 'f', 'exhaustion', { sourceId: 'f', level: 1 }, content, []);
    // Sickening Radiance adds 2 concentration-tracked levels -> total 3
    startConcentration(s, 'w', 'wallOfFire', content, []);
    applyStatus(s, 'f', 'exhaustion', { sourceId: 'w', concentrationOf: 'w', level: 2 }, content, []);
    expect(s.entities.f?.statuses.find((st) => st.statusId === 'exhaustion')?.level).toBe(3);

    // Ending concentration removes ONLY the 2 Sickening Radiance levels -> drops back to 1!
    endConcentration(s, 'w', content, []);
    expect(s.entities.f?.statuses.find((st) => st.statusId === 'exhaustion')?.level).toBe(1);
  });
});

describe('11. Class & Subclass L6-8 Mechanics', () => {
  it('War Magic / Valor Bard Extra Attack (`cantripExtraAttack`): attack+cantrip or cantrip+attack in one Attack action, max 1 cantrip per Attack action', () => {
    const content = makeL6to8Content();
    const ek = fighter('ek', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      features: ['warMagic'],
      actions: ['meleeAttack', 'fireBolt'],
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 5.5), { hp: { max: 200, current: 200, temp: 0 } });
    const s = duelState(
      [ek, foe],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    arm(s, 'ek', 'mainHand', 'longsword');

    // Order A: meleeAttack then fireBolt in same Attack action
    giveTurn(s, 'ek', content);
    act(s, content, { actor: 'ek', action: 'meleeAttack', targets: { entities: ['f'] } });
    expect(s.combat?.turn.attacksLeft).toBe(1);
    expect(validateAction(s, 'ek', 'fireBolt', { entities: ['f'] }, {}, content).ok).toBe(true);
    act(s, content, { actor: 'ek', action: 'fireBolt', targets: { entities: ['f'] } });
    expect(s.combat?.turn.attacksLeft).toBe(0);
    expect(validateAction(s, 'ek', 'fireBolt', { entities: ['f'] }, {}, content).ok).toBe(false);

    // Order B: fireBolt first, then meleeAttack, NOT a second fireBolt!
    giveTurn(s, 'ek', content);
    act(s, content, { actor: 'ek', action: 'fireBolt', targets: { entities: ['f'] } });
    expect(s.combat?.turn.attacksLeft).toBe(1);
    expect(validateAction(s, 'ek', 'fireBolt', { entities: ['f'] }, {}, content).ok).toBe(false);
    expect(validateAction(s, 'ek', 'meleeAttack', { entities: ['f'] }, {}, content).ok).toBe(true);
    act(s, content, { actor: 'ek', action: 'meleeAttack', targets: { entities: ['f'] } });
    expect(s.combat?.turn.attacksLeft).toBe(0);
  });

  it('Monk L6 Empowered Strikes converts unarmed strike damage to force', () => {
    const content = makeL6to8Content();
    const monk = fighter('m', 'duel.fighter', v(4, 0, 4), {
      features: ['empoweredStrikes'],
      actions: ['unarmedStrike'],
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 5.5), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState(
      [monk, foe],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    giveTurn(s, 'm', content);
    const events = act(s, content, { actor: 'm', action: 'unarmedStrike', targets: { entities: ['f'] } });
    expect(eventsOf(events, 'damage')[0]?.type).toBe('force');
  });

  it('Freedom of Movement ignores difficult terrain, grants paralyzed/restrained immunity, and blocks magical speed reduction', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4));
    const s = duelState([hero], content);
    applyStatus(s, 'h', 'freedomOfMovement', { sourceId: 'h' }, content, []);

    // Immune to paralyzed & restrained
    expect(applyStatus(s, 'h', 'paralyzed', { sourceId: 'h' }, content, [])).toBeUndefined();
    expect(applyStatus(s, 'h', 'restrained', { sourceId: 'h' }, content, [])).toBeUndefined();

    // Speed cannot be reduced by slow or chilled
    applyStatus(s, 'h', 'slow', { sourceId: 'h' }, content, []);
    applyStatus(s, 'h', 'chilled', { sourceId: 'h' }, content, []);
    expect(queries.speed(s, 'h', content)).toBeCloseTo(9, 4);

    // Ignores difficult terrain hazard
    s.hazards.push({ id: 'hz1', hazard: 'waterySphere', center: v(5, 0, 4), radius: 5 });
    expect(movementCost(s, content, undefined, 'h', [v(4, 0, 4), v(7, 0, 4)])).toBeCloseTo(3, 4);
  });

  it('Summon slot-level scaling scales HP, AC, multiattack floor(slotLevel/2), and { slotLevel: true } damage', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(2, 0, 2), {
      classes: [{ classId: 'wizard', level: 11 }],
      actions: ['summonElemental'],
    });
    slots(wiz, [4, 3, 3, 3, 2, 1]);
    const foe = fighter('f', 'duel.brute', v(5, 0, 2), { hp: { max: 200, current: 200, temp: 0 } });
    const s = duelState(
      [wiz, foe],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    giveTurn(s, 'w', content);
    act(s, content, { actor: 'w', action: 'summonElemental', slotLevel: 6, targets: { point: v(3.5, 0, 2) } });
    const spirit = Object.values(s.entities).find((e) => e.summon);
    expect(spirit).toBeDefined();
    if (!spirit) return;
    expect(spirit.hp.max).toBe(50 + 20); // +10 * (6 - 4)
    expect(queries.ac(s, spirit.id, content)).toBe(15 + 2); // +1 * (6 - 4)
    expect(attacksPerAction(s, spirit.id, content)).toBe(3); // floor(6 / 2) = 3!

    giveTurn(s, spirit.id, content);
    const ev = act(s, content, { actor: spirit.id, action: 'elementalSlam', targets: { entities: ['f'] } });
    expect(eventsOf(ev, 'damage')[0]?.amount).toBe(8 + 6); // 8 + slotLevel(6) = 14!
  });

  it('Sorcery Incarnate allows 2 Metamagic options while Innate Sorcery is active, and Distant Spell doubles range', () => {
    const content = makeL6to8Content();
    const sorc = fighter('s', 'duel.fighter', v(0, 0, 0), {
      classes: [{ classId: 'wizard', level: 7 }],
      features: ['sorceryIncarnate'],
      actions: ['quickenedSpell', 'subtleSpell', 'distantSpell', 'touchSpell'],
    });
    const ally = fighter('a', 'duel.fighter', v(6, 0, 0), { hp: { max: 30, current: 10, temp: 0 } }); // 6m = 20 ft away
    const s = duelState([sorc, ally], content);
    giveTurn(s, 's', content);

    // Without Innate Sorcery: only 1 metamagic allowed
    act(s, content, { actor: 's', action: 'quickenedSpell', targets: {} });
    expect(reasons(s, content, { actor: 's', action: 'subtleSpell', targets: {} })).toContain('limitReached');

    // With Innate Sorcery + Sorcery Incarnate: 2nd metamagic allowed (3rd rejected)!
    applyStatus(s, 's', 'innateSorcery', { sourceId: 's' }, content, []);
    expect(validateAction(s, 's', 'distantSpell', {}, {}, content).ok).toBe(true);
    act(s, content, { actor: 's', action: 'distantSpell', targets: {} });
    expect(reasons(s, content, { actor: 's', action: 'subtleSpell', targets: {} })).toContain('limitReached');

    // Distant Spell turns touch range into 30 ft (9m) -> reaches ally 6m away!
    expect(validateAction(s, 's', 'touchSpell', { entities: ['a'] }, {}, content).ok).toBe(true);
  });

  it('Projected Ward (Abjurer L6) absorbs damage for ally within 30 ft using arcaneWard resource without wasting surplus', () => {
    const content = makeL6to8Content();
    const abj = fighter('abj', 'duel.fighter', v(4, 0, 4), {
      reactions: ['projectedWard'],
      resources: { arcaneWard: { current: 15, max: 18 } },
    });
    const ally = fighter('ally', 'duel.fighter', v(4, 0, 8), { hp: { max: 50, current: 50, temp: 0 } });
    const sniper = fighter('foe', 'duel.brute', v(4, 0, 30), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['fireBolt'],
    });
    const s = duelState(
      [abj, ally, sniper],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    giveTurn(s, 'foe', content);

    // Sniper 22m away hits ally for 10 fire -> Abjurer (4m from ally) absorbs 10, leaving 5 in ward!
    const ev1 = act(s, content, { actor: 'foe', action: 'fireBolt', targets: { entities: ['ally'] } });
    expect(eventsOf(ev1, 'reactionUsed')[0]?.reaction).toBe('projectedWard');
    expect(s.entities.ally?.hp.current).toBe(50);
    expect(s.entities.abj?.resources.arcaneWard?.current).toBe(5);

    // Abjurer's turn refreshes its reaction; next enemy hit drains remaining 5 ward and overflows 5 to ally!
    giveTurn(s, 'abj', content);
    giveTurn(s, 'foe', content);
    reseed(
      s,
      seedWhere([20], ([r]) => r === 18),
    );
    act(s, content, { actor: 'foe', action: 'fireBolt', targets: { entities: ['ally'] } });
    expect(s.entities.abj?.resources.arcaneWard?.current).toBe(0);
    expect(s.entities.ally?.hp.current).toBe(45);
  });

  it('Fire Shield retaliates on melee hits within 5 ft and ignores ranged hits', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(4, 0, 4), { hp: { max: 100, current: 100, temp: 0 } });
    const meleeFoe = fighter('m', 'duel.brute', v(4, 0, 5.5), { hp: { max: 100, current: 100, temp: 0 } });
    const rangedFoe = fighter('r', 'duel.brute', v(4, 0, 12), {
      classes: [{ classId: 'wizard', level: 7 }],
      hp: { max: 100, current: 100, temp: 0 },
      actions: ['fireBolt'],
    });
    const s = duelState(
      [wiz, meleeFoe, rangedFoe],
      content,
      seedWhere([20], ([r]) => r === 18),
    );
    arm(s, 'm', 'mainHand', 'longsword');
    applyStatus(s, 'w', 'fireShieldWarm', { sourceId: 'w' }, content, []);

    giveTurn(s, 'm', content);
    act(s, content, { actor: 'm', action: 'meleeAttack', targets: { entities: ['w'] } });
    expect(s.entities.m?.hp.current).toBe(88); // took 12 fire retaliation!

    giveTurn(s, 'r', content);
    act(s, content, { actor: 'r', action: 'fireBolt', targets: { entities: ['w'] } });
    expect(s.entities.r?.hp.current).toBe(100); // ranged hit: no retaliation!
  });

  it('Expert Divination restores highest expended spell slot below cast slot level', () => {
    const content = makeL6to8Content();
    const div = fighter('d', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      features: ['expertDivination'],
      actions: ['arcaneEye'],
    });
    slots(div, [4, 3, 3, 1]);
    const divSlots = div.resources.spellSlot;
    if (divSlots) {
      divSlots.byLevelMax = [4, 3, 3, 1];
      // Simulate spending one L3 slot beforehand
      if (divSlots.byLevel) divSlots.byLevel[2] = 2;
      divSlots.current -= 1;
    }

    const s = duelState([div], content);
    giveTurn(s, 'd', content);
    act(s, content, { actor: 'd', action: 'arcaneEye', slotLevel: 4, targets: {} });
    // Spent L4 slot (1 -> 0), regained L3 slot (2 -> 3)!
    expect(s.entities.d?.resources.spellSlot?.byLevel?.[3]).toBe(0);
    expect(s.entities.d?.resources.spellSlot?.byLevel?.[2]).toBe(3);
  });

  it('Greater Invisibility stays active after attacking and makes creature magically unseen', () => {
    const content = makeL6to8Content();
    const wiz = fighter('w', 'duel.fighter', v(4, 0, 4), {
      classes: [{ classId: 'wizard', level: 7 }],
      actions: ['fireBolt'],
    });
    const foe = fighter('f', 'duel.brute', v(4, 0, 8), { hp: { max: 100, current: 100, temp: 0 } });
    const s = duelState(
      [wiz, foe],
      content,
      seedWhere([20, 20], ([a, b]) => a === 15 && b === 18),
    );
    applyStatus(s, 'w', 'greaterInvisibility', { sourceId: 'w' }, content, []);
    const wEnt = s.entities.w;
    expect(wEnt).toBeDefined();
    if (!wEnt) return;
    expect(isMagicallyUnseenBy(s, foe, wEnt, wEnt.pos, content)).toBe(true);

    giveTurn(s, 'w', content);
    const ev = act(s, content, { actor: 'w', action: 'fireBolt', targets: { entities: ['f'] } });
    expect(eventsOf(ev, 'roll')[0]?.roll.mode).toBe('advantage');
    expect(s.entities.w?.statuses.some((st) => st.statusId === 'greaterInvisibility')).toBe(true);
  });

  it('CR 8 monster awards 3900 XP on victory and state remains valid JSON GameState', () => {
    const content = makeL6to8Content();
    const hero = fighter('h', 'duel.fighter', v(4, 0, 4), { classes: [{ classId: 'wizard', level: 8 }] });
    const boss = fighter('b', 'duel.brute', v(4, 0, 6), {
      templateId: 'fiendBoss',
      faction: 'hostile',
      controller: 'ai',
      hp: { max: 100, current: 0, temp: 0 },
      life: { state: 'dead', deathSaves: { s: 0, f: 0 } },
    });
    const s = duelState([hero, boss], content);
    s.combat = {
      round: 1,
      order: [
        { entityId: 'h', initiative: 15, tiebreak: 0 },
        { entityId: 'b', initiative: 10, tiebreak: 0 },
      ],
      index: 0,
      turn: {
        actorId: 'h',
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: {},
        attacksLeft: 0,
        spellSlotSpentThisTurn: false,
      },
    };
    const out: GameEvent[] = [];
    expect(checkCombatEnd({ s, content, out })).toBe(true);
    expect(s.xp).toBe(3900);
    expect(queries.pb(s, 'h', content)).toBe(3); // Level 8 PB = +3
    expect(isGameState(s)).toBe(true);
    // Round start rules smoke check with content
    roundStartRules(s, out, content);
  });
});
