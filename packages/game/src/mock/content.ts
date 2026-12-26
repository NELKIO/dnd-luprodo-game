/**
 * Временный контент для MockSession: минимум записей среза, чтобы `rules/queries` считали КД, бонусы атак и Сл
 * по-настоящему, а ViewModels показывали имена, стоимости и тултипы.
 *
 * TODO(A6): заменить на `loadBundle(STAGE0_PACKS)` из `@luprodo/content` (ид записей сверить с паками A6).
 *
 * Механика — D&D 2024 (SRD 5.2.1), тексты — свои (loc.ru.json / loc.en.json). Ид — camelCase, LocKey —
 * `content.<pack>.<kind>.<id>.name|desc`.
 */
import { trialCourtyard } from '@luprodo/content/packs/campaign-stage0/maps/trialCourtyard';
import type {
  Ability,
  ActionDef,
  ClassDef,
  ContentBundle,
  ContentLicense,
  CreatureTemplate,
  DialogueDef,
  FeatureDef,
  ItemDef,
  PackId,
  ReactionDef,
  ResourceDef,
  StatusDef,
  SubclassDef,
} from '@luprodo/rules';
import { emptyContentBundle } from '@luprodo/rules';
import locEn from './loc.en.json';
import locRu from './loc.ru.json';

type Prov = { source: string; license: ContentLicense; pack: PackId };
const SRD: Prov = { source: 'SRD5.2.1', license: 'CC-BY-4.0', pack: 'core-srd521' };
const EXT: Prov = { source: 'XPHB', license: 'proprietary-internal', pack: 'extended-2024' };
const CAMP: Prov = { source: 'original', license: 'project', pack: 'campaign-stage0' };

/** `content.<pack>.<kind>.<id>` — без суффикса `.name|.desc`. */
export const locBase = (p: Prov, kind: string, id: string): string => `content.${p.pack}.${kind}.${id}`;

function named<K extends string>(p: Prov, kind: string, id: K) {
  const base = locBase(p, kind, id);
  return { id, name: `${base}.name`, description: `${base}.desc`, ...p };
}

// ─── Действия ────────────────────────────────────────────────────────────────

type ActionBody = Omit<ActionDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const act = (p: Prov, id: string, icon: string | undefined, body: ActionBody): ActionDef => ({
  ...named(p, 'action', id),
  ...(icon ? { icon } : {}),
  ...body,
});

const WEAPON_HIT = [
  {
    e: 'damage' as const,
    amount: { sum: [{ weaponDamage: 'main' as const }, { abilityMod: 'attack' as const }] },
    type: 'weapon' as const,
  },
];
const spellMod = { abilityMod: 'spellcasting' as const };
/** Ячейка заклинания выбранного круга (минимальный круг — `spell.level`). */
const slotCost = (): ActionDef['costs'] => [{ res: 'spellSlot', amount: 1, level: 'chosenSlot' }];

const actions: ActionDef[] = [
  // Общие (SRD).
  act(SRD, 'meleeAttack', 'melee-attack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: WEAPON_HIT },
  }),
  act(SRD, 'rangedAttack', 'ranged-attack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 80 } },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: { onHit: WEAPON_HIT },
  }),
  act(SRD, 'dash', 'dash', {
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  act(SRD, 'disengage', 'disengage', {
    tags: ['movement'],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'disengaged',
          duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
    },
  }),
  act(SRD, 'dodge', 'dodge', {
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'dodging',
          duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
        },
      ],
    },
  }),
  act(SRD, 'help', 'help', {
    tags: [],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  act(SRD, 'shove', 'shove', {
    tags: ['harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'save', ability: 'str', dc: { formula: 'weaponMastery' } },
    outcomes: { onSaveFail: [{ e: 'move', who: 'target', kind: 'push', d: { ft: 5 }, from: 'self' }] },
  }),
  act(SRD, 'drinkPotion', 'potion-of-healing', {
    tags: ['item'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', to: 'self', amount: { sum: [{ dice: '2d4' }, 2] } }] },
  }),
  // Боец (SRD) и Мастер боевых искусств (2024).
  act(SRD, 'secondWind', 'second-wind', {
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'secondWind', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'heal', to: 'self', amount: { sum: [{ dice: '1d10' }, { level: { class: 'fighter' } }] } }],
    },
  }),
  act(SRD, 'actionSurge', 'action-surge', {
    tags: [],
    economy: 'free',
    costs: [{ res: 'actionSurge', amount: 1 }],
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {},
    limits: { per: 'turn', count: 1 },
  }),
  act(EXT, 'tripAttack', 'trip-attack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    costs: [{ res: 'superiorityDice', amount: 1 }],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          amount: { sum: [{ weaponDamage: 'main' }, { abilityMod: 'attack' }, { resourceDie: 'superiorityDice' }] },
          type: 'weapon',
        },
        {
          e: 'save',
          who: 'target',
          ability: 'str',
          dc: { formula: 'maneuver' },
          onFail: [{ e: 'applyStatus', to: 'target', status: 'prone' }],
        },
      ],
    },
  }),
  act(EXT, 'precisionAttack', 'precision-attack', {
    tags: ['attack', 'weapon', 'harmful'],
    economy: 'action',
    costs: [{ res: 'superiorityDice', amount: 1 }],
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: WEAPON_HIT },
  }),
  // Плут (SRD) и Убийца.
  act(SRD, 'cunningDash', 'cunning-action', {
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {},
  }),
  act(SRD, 'cunningDisengage', 'cunning-action', {
    tags: ['movement'],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'disengaged',
          duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
    },
  }),
  act(SRD, 'steadyAim', 'steady-aim', {
    tags: [],
    economy: 'bonus',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        {
          e: 'applyStatus',
          to: 'self',
          status: 'steadyAim',
          duration: { until: 'endOfTurn', whose: 'self', which: 'current' },
        },
      ],
    },
  }),
  // Жрец (SRD).
  act(SRD, 'sacredFlame', 'sacred-flame', {
    tags: ['spell', 'cantrip', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '1d8' }, type: 'radiant' }] },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: { at: [5, 11, 17], damageDice: '1d8' },
    },
  }),
  act(SRD, 'healingWord', 'healing-word', {
    tags: ['spell'],
    economy: 'bonus',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d4' }, spellMod] } }] },
    spell: {
      level: 1,
      school: 'abjuration',
      components: ['V'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '2d4' } },
    },
  }),
  act(SRD, 'cureWounds', 'cure-wounds', {
    tags: ['spell'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'creature', range: 'touch' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d8' }, spellMod] } }] },
    spell: {
      level: 1,
      school: 'abjuration',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '2d8' } },
    },
  }),
  act(SRD, 'bless', 'bless', {
    tags: ['spell'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 30 }, count: 3, distinct: true },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', status: 'bless', duration: 'concentration' }] },
    spell: {
      level: 1,
      school: 'enchantment',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  act(SRD, 'guidingBolt', 'guiding-bolt', {
    tags: ['spell', 'attack', 'harmful'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { dice: '4d6' }, type: 'radiant' },
        {
          e: 'applyStatus',
          to: 'target',
          status: 'guided',
          duration: { until: 'endOfTurn', whose: 'self', which: 'next' },
        },
      ],
    },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: { rounds: 1 },
      upcast: { perSlotAbove: { damageDice: '1d6' } },
    },
  }),
  act(SRD, 'spiritualWeapon', 'spiritual-weapon', {
    tags: ['spell', 'attack', 'harmful'],
    economy: 'bonus',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { sum: [{ dice: '1d8' }, spellMod] }, type: 'force' }] },
    spell: { level: 2, school: 'evocation', components: ['V', 'S'], concentration: true, duration: { minutes: 1 } },
  }),
  act(SRD, 'turnUndead', 'turn-undead', {
    tags: ['harmful'],
    economy: 'action',
    costs: [{ res: 'channelDivinity', amount: 1 }],
    targeting: { type: 'area', shape: 'emanation', size: { ft: 30 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'turned', duration: { minutes: 1 } }] },
  }),
  // Волшебник (SRD).
  act(SRD, 'fireBolt', 'fire-bolt', {
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { dice: '1d10' }, type: 'fire' }] },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: { at: [5, 11, 17], damageDice: '1d10' },
    },
  }),
  act(SRD, 'rayOfFrost', 'ray-of-frost', {
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { dice: '1d8' }, type: 'cold' },
        {
          e: 'applyStatus',
          to: 'target',
          status: 'chilled',
          duration: { until: 'startOfTurn', whose: 'self', which: 'next' },
        },
      ],
    },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: { at: [5, 11, 17], damageDice: '1d8' },
    },
  }),
  act(SRD, 'magicMissile', 'magic-missile', {
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'damage', amount: { sum: [{ dice: '1d4' }, 1] }, type: 'force' }] },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  act(SRD, 'burningHands', 'burning-hands', {
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'area', shape: 'cone', size: { ft: 15 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }], onSaveSuccess: 'half' },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '1d6' } },
    },
  }),
  act(SRD, 'grease', 'grease', {
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'area', shape: 'cube', size: { ft: 10 }, origin: 'point', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: {
      always: [
        { e: 'hazard', op: 'create', hazard: 'grease', at: 'point', radius: { ft: 5 }, duration: { minutes: 1 } },
      ],
      onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'prone' }],
    },
    spell: { level: 1, school: 'conjuration', components: ['V', 'S', 'M'], duration: { minutes: 1 } },
  }),
  act(SRD, 'scorchingRay', 'scorching-ray', {
    tags: ['spell', 'attack', 'harmful'],
    economy: 'action',
    costs: slotCost(),
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { dice: '2d6' }, type: 'fire' }] },
    spell: {
      level: 2,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  act(SRD, 'mistyStep', 'misty-step', {
    tags: ['spell', 'movement'],
    economy: 'bonus',
    costs: slotCost(),
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
    spell: { level: 2, school: 'conjuration', components: ['V'], duration: 'instant' },
  }),
  // Монстры (SRD).
  act(SRD, 'multiattack', undefined, {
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
  act(SRD, 'bite', undefined, {
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: 'reach' },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { sum: [{ dice: '1d6' }, { abilityMod: 'str' }] }, type: 'piercing' },
        { e: 'applyStatus', to: 'target', status: 'prone' },
      ],
    },
  }),
];

// ─── Реакции ─────────────────────────────────────────────────────────────────

type ReactionBody = Omit<ReactionDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const react = (p: Prov, id: string, body: ReactionBody): ReactionDef => ({ ...named(p, 'reaction', id), ...body });

const reactions: ReactionDef[] = [
  react(SRD, 'opportunityAttack', {
    window: 'leftReach',
    scope: { observerWithin: { ft: 5 } },
    if: { p: 'relation', a: 'observer', b: 'source', is: 'enemy' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    do: [{ e: 'attack', with: 'main', target: 'source' }],
  }),
  react(SRD, 'shield', {
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'attack' },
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
  react(EXT, 'riposte', {
    window: 'afterRoll',
    scope: 'self',
    if: {
      all: [
        { p: 'attack', kind: 'melee' },
        { p: 'outcome', is: 'miss' },
      ],
    },
    cost: [
      { res: 'reaction', amount: 1 },
      { res: 'superiorityDice', amount: 1 },
    ],
    prompt: 'ask',
    do: [{ e: 'attack', with: 'main', target: 'attacker' }],
  }),
  react(SRD, 'parry', {
    window: 'afterRoll',
    scope: 'self',
    if: { p: 'attack', kind: 'melee' },
    cost: [{ res: 'reaction', amount: 1 }],
    prompt: 'auto',
    usefulness: 'changesOutcome',
    do: [{ e: 'adjustRoll', add: -2 }],
  }),
  react(SRD, 'hellishRebuke', {
    window: 'afterDamage',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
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
        onFail: [{ e: 'damage', to: 'attacker', amount: { dice: '2d10' }, type: 'fire' }],
        onSuccess: [{ e: 'damage', to: 'attacker', amount: { half: { dice: '2d10' } }, type: 'fire' }],
      },
    ],
  }),
];

// ─── Статусы ─────────────────────────────────────────────────────────────────

type StatusBody = Omit<StatusDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const status = (p: Prov, id: string, icon: string | undefined, body: StatusBody): StatusDef => ({
  ...named(p, 'status', id),
  ...(icon ? { icon } : {}),
  ...body,
});

const statuses: StatusDef[] = [
  status(SRD, 'prone', 'prone', {
    groups: ['condition'],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }],
  }),
  status(SRD, 'frightened', 'frightened', {
    groups: ['condition'],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }],
  }),
  status(SRD, 'incapacitated', 'incapacitated', {
    groups: ['condition'],
    modifiers: [{ m: 'block', what: 'actions' }],
  }),
  status(SRD, 'bless', 'bless', {
    groups: ['magical'],
    modifiers: [
      { m: 'rollBonus', on: { roll: 'attack', side: 'by' }, value: { dice: '1d4' } },
      { m: 'rollBonus', on: { roll: 'save' }, value: { dice: '1d4' } },
    ],
  }),
  status(SRD, 'sapped', 'sapped', {
    groups: ['mastery'],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }],
  }),
  status(SRD, 'guided', 'guiding-bolt', {
    groups: ['magical'],
    modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage' }],
  }),
  status(SRD, 'steadyAim', 'steady-aim', {
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'advantage' },
      { m: 'speed', set: 0 },
    ],
  }),
  status(SRD, 'dodging', 'dodge', {
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'disadvantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'dex' }, mode: 'advantage' },
    ],
  }),
  status(SRD, 'disengaged', 'disengage', {}),
  status(SRD, 'chilled', 'ray-of-frost', { groups: ['magical'], modifiers: [{ m: 'speed', add: { ft: -10 } }] }),
  status(SRD, 'shieldSpell', 'shield', { groups: ['magical'], modifiers: [{ m: 'ac', add: 5 }] }),
  status(SRD, 'turned', 'turn-undead', { groups: ['magical'], implies: ['frightened', 'incapacitated'] }),
];

// ─── Фичи ────────────────────────────────────────────────────────────────────

type FeatureBody = Omit<FeatureDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const feat = (p: Prov, id: string, body: FeatureBody): FeatureDef => ({ ...named(p, 'feature', id), ...body });

const features: FeatureDef[] = [
  feat(SRD, 'defense', { origin: 'feat', modifiers: [{ m: 'ac', add: 1 }] }),
  feat(SRD, 'weaponMastery', { origin: 'class' }),
  feat(SRD, 'tacticalMind', { origin: 'class' }),
  feat(EXT, 'combatSuperiority', { origin: 'subclass' }),
  feat(EXT, 'studentOfWar', { origin: 'subclass' }),
  feat(SRD, 'resourceful', { origin: 'species' }),
  feat(SRD, 'skilled', { origin: 'feat' }),
  feat(SRD, 'expertise', { origin: 'class' }),
  feat(SRD, 'sneakAttack', { origin: 'class' }),
  feat(SRD, 'cunningAction', { origin: 'class' }),
  feat(EXT, 'assassinate', { origin: 'subclass' }),
  feat(SRD, 'darkvision', { origin: 'species', modifiers: [{ m: 'sense', sense: 'darkvision', range: { ft: 60 } }] }),
  feat(SRD, 'infernalLegacy', {
    origin: 'species',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }],
  }),
  feat(SRD, 'alert', {
    origin: 'feat',
    modifiers: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: { pb: 'self' } }],
  }),
  feat(SRD, 'divineOrderThaumaturge', { origin: 'class' }),
  feat(SRD, 'channelDivinity', { origin: 'class' }),
  feat(SRD, 'discipleOfLife', { origin: 'subclass' }),
  feat(SRD, 'tavernBrawler', { origin: 'feat' }),
  feat(SRD, 'arcaneRecovery', { origin: 'class' }),
  feat(SRD, 'scholar', { origin: 'class' }),
  feat(SRD, 'evocationSavant', { origin: 'subclass' }),
  feat(SRD, 'potentCantrip', { origin: 'subclass' }),
  feat(SRD, 'gnomishCunning', {
    origin: 'species',
    modifiers: [
      { m: 'rollMode', on: { roll: 'save', ability: 'int' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'wis' }, mode: 'advantage' },
      { m: 'rollMode', on: { roll: 'save', ability: 'cha' }, mode: 'advantage' },
    ],
  }),
  feat(SRD, 'magicInitiate', { origin: 'feat' }),
  feat(SRD, 'packTactics', { origin: 'monster' }),
  feat(SRD, 'undeadNature', {
    origin: 'monster',
    modifiers: [
      { m: 'resistance', types: ['bludgeoning'], level: 'vulnerable' },
      { m: 'resistance', types: ['poison'], level: 'immune' },
      { m: 'conditionImmunity', conditions: ['poisoned', 'exhaustion'] },
      { m: 'sense', sense: 'darkvision', range: { ft: 60 } },
    ],
  }),
];

// ─── Ресурсы ─────────────────────────────────────────────────────────────────

type ResourceBody = Omit<ResourceDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const res = (p: Prov, id: string, body: ResourceBody): ResourceDef => ({ ...named(p, 'resource', id), ...body });

const resources: ResourceDef[] = [
  res(SRD, 'spellSlot', { max: 0, recharge: 'longRest', levels: 9, ui: { panel: true } }),
  res(EXT, 'superiorityDice', { max: 4, recharge: 'shortRest', die: 'd8', ui: { panel: true } }),
  res(SRD, 'secondWind', { max: 2, recharge: 'longRest', ui: { panel: true } }),
  res(SRD, 'actionSurge', { max: 1, recharge: 'shortRest', ui: { panel: true } }),
  res(SRD, 'channelDivinity', { max: 2, recharge: 'longRest', ui: { panel: true } }),
  res(SRD, 'arcaneRecovery', { max: 1, recharge: 'longRest', ui: { panel: false } }),
  res(SRD, 'heroicInspiration', { max: 1, recharge: 'never', ui: { panel: true } }),
  res(SRD, 'hellishRebuke', { max: 1, recharge: 'longRest', ui: { panel: false } }),
];

// ─── Классы ──────────────────────────────────────────────────────────────────

const cls = (
  id: string,
  hitDie: ClassDef['hitDie'],
  primary: Ability[],
  saves: [Ability, Ability],
  extra: Partial<ClassDef> = {},
): ClassDef => ({
  ...named(SRD, 'class', id),
  hitDie,
  primary,
  saves,
  proficiencies: { armor: [], weapons: ['simple'], skills: { choose: 2, from: `${id}Skills` } },
  subclassLevel: 3,
  levels: [],
  ...extra,
});

const classes: ClassDef[] = [
  cls('fighter', 10, ['str', 'dex'], ['str', 'con'], {
    proficiencies: {
      armor: ['light', 'medium', 'heavy', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 2, from: 'fighterSkills' },
    },
  }),
  cls('rogue', 8, ['dex'], ['dex', 'int'], {
    proficiencies: {
      armor: ['light'],
      weapons: ['simple', 'martial'],
      tools: ['thievesTools'],
      skills: { choose: 4, from: 'rogueSkills' },
    },
  }),
  cls('cleric', 8, ['wis'], ['wis', 'cha'], {
    proficiencies: {
      armor: ['light', 'medium', 'shield'],
      weapons: ['simple'],
      skills: { choose: 2, from: 'clericSkills' },
    },
    spellcasting: { ability: 'wis', progression: 'full', prepared: 'list' },
  }),
  cls('wizard', 6, ['int'], ['int', 'wis'], {
    spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
  }),
];

const sub = (p: Prov, id: string, classId: string): SubclassDef => ({
  ...named(p, 'subclass', id),
  classId,
  levels: [],
});
const subclasses: SubclassDef[] = [
  sub(EXT, 'battleMaster', 'fighter'),
  sub(EXT, 'assassin', 'rogue'),
  sub(SRD, 'lifeDomain', 'cleric'),
  sub(SRD, 'evoker', 'wizard'),
];

// ─── Предметы ────────────────────────────────────────────────────────────────

type ItemBody = Omit<ItemDef, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const item = (p: Prov, id: string, body: ItemBody): ItemDef => ({ ...named(p, 'item', id), ...body });
const gp = (n: number) => n * 100;

const items: ItemDef[] = [
  item(SRD, 'longsword', {
    icon: 'longsword',
    kind: 'weapon',
    slots: ['mainHand'],
    weightLb: 3,
    costCp: gp(15),
    weapon: {
      kind: 'longsword',
      category: 'martial',
      range: 'melee',
      damage: '1d8',
      damageType: 'slashing',
      properties: ['versatile'],
      versatile: '1d10',
      mastery: 'sap',
    },
  }),
  item(SRD, 'shortsword', {
    icon: 'shortsword',
    kind: 'weapon',
    slots: ['mainHand', 'offHand'],
    weightLb: 2,
    costCp: gp(10),
    weapon: {
      kind: 'shortsword',
      category: 'martial',
      range: 'melee',
      damage: '1d6',
      damageType: 'piercing',
      properties: ['finesse', 'light'],
      mastery: 'vex',
    },
  }),
  item(SRD, 'scimitar', {
    kind: 'weapon',
    slots: ['mainHand', 'offHand'],
    weightLb: 3,
    costCp: gp(25),
    weapon: {
      kind: 'scimitar',
      category: 'martial',
      range: 'melee',
      damage: '1d6',
      damageType: 'slashing',
      properties: ['finesse', 'light'],
      mastery: 'nick',
    },
  }),
  item(SRD, 'mace', {
    icon: 'mace',
    kind: 'weapon',
    slots: ['mainHand'],
    weightLb: 4,
    costCp: gp(5),
    weapon: {
      kind: 'mace',
      category: 'simple',
      range: 'melee',
      damage: '1d6',
      damageType: 'bludgeoning',
      properties: [],
      mastery: 'sap',
    },
  }),
  item(SRD, 'quarterstaff', {
    icon: 'quarterstaff',
    kind: 'weapon',
    slots: ['mainHand'],
    weightLb: 4,
    costCp: 20,
    weapon: {
      kind: 'quarterstaff',
      category: 'simple',
      range: 'melee',
      damage: '1d6',
      damageType: 'bludgeoning',
      properties: ['versatile'],
      versatile: '1d8',
      mastery: 'topple',
    },
  }),
  item(SRD, 'dagger', {
    kind: 'weapon',
    slots: ['mainHand', 'offHand'],
    weightLb: 1,
    costCp: gp(2),
    weapon: {
      kind: 'dagger',
      category: 'simple',
      range: 'melee',
      damage: '1d4',
      damageType: 'piercing',
      properties: ['finesse', 'light', 'thrown'],
      rangeNormal: { ft: 20 },
      rangeLong: { ft: 60 },
      mastery: 'nick',
    },
  }),
  item(SRD, 'shortbow', {
    icon: 'shortbow',
    kind: 'weapon',
    slots: ['ranged'],
    weightLb: 2,
    costCp: gp(25),
    weapon: {
      kind: 'shortbow',
      category: 'simple',
      range: 'ranged',
      damage: '1d6',
      damageType: 'piercing',
      properties: ['ammunition', 'twoHanded'],
      rangeNormal: { ft: 80 },
      rangeLong: { ft: 320 },
      ammo: 'arrow',
      mastery: 'vex',
    },
  }),
  item(SRD, 'longbow', {
    kind: 'weapon',
    slots: ['ranged'],
    weightLb: 2,
    costCp: gp(50),
    weapon: {
      kind: 'longbow',
      category: 'martial',
      range: 'ranged',
      damage: '1d8',
      damageType: 'piercing',
      properties: ['ammunition', 'heavy', 'twoHanded'],
      rangeNormal: { ft: 150 },
      rangeLong: { ft: 600 },
      ammo: 'arrow',
      mastery: 'slow',
    },
  }),
  item(SRD, 'lightCrossbow', {
    kind: 'weapon',
    slots: ['ranged'],
    weightLb: 5,
    costCp: gp(25),
    weapon: {
      kind: 'lightCrossbow',
      category: 'simple',
      range: 'ranged',
      damage: '1d8',
      damageType: 'piercing',
      properties: ['ammunition', 'loading', 'twoHanded'],
      rangeNormal: { ft: 80 },
      rangeLong: { ft: 320 },
      ammo: 'bolt',
      mastery: 'slow',
    },
  }),
  item(SRD, 'leatherArmor', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 10,
    costCp: gp(10),
    armor: { category: 'light', base: 11 },
  }),
  item(SRD, 'studdedLeather', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 13,
    costCp: gp(45),
    armor: { category: 'light', base: 12 },
  }),
  item(SRD, 'chainShirt', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 20,
    costCp: gp(50),
    armor: { category: 'medium', base: 13 },
  }),
  item(SRD, 'chainMail', {
    kind: 'armor',
    slots: ['body'],
    weightLb: 55,
    costCp: gp(75),
    armor: { category: 'heavy', base: 16, strReq: 13, stealthDisadvantage: true },
  }),
  item(SRD, 'shield', {
    icon: 'shield',
    kind: 'shield',
    slots: ['offHand'],
    weightLb: 6,
    costCp: gp(10),
    shield: { bonus: 2 },
  }),
  item(CAMP, 'mentorShield', {
    icon: 'mentor-shield',
    kind: 'shield',
    slots: ['offHand'],
    rarity: 'uncommon',
    weightLb: 6,
    costCp: gp(200),
    shield: { bonus: 2 },
    modifiers: [{ m: 'ac', add: 1 }],
  }),
  item(CAMP, 'ringOfResolve', {
    icon: 'ring',
    kind: 'wondrous',
    slots: ['ring1', 'ring2'],
    rarity: 'uncommon',
    costCp: gp(250),
    modifiers: [{ m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: 1 }],
  }),
  item(SRD, 'potionOfHealing', {
    icon: 'potion-of-healing',
    kind: 'consumable',
    rarity: 'common',
    weightLb: 0.5,
    costCp: gp(50),
    use: { action: 'drinkPotion', consume: true },
  }),
  item(SRD, 'thievesTools', { kind: 'tool', weightLb: 1, costCp: gp(25) }),
  item(SRD, 'holySymbol', { kind: 'focus', slots: ['neck'], weightLb: 1, costCp: gp(5) }),
  item(SRD, 'spellbook', { icon: 'scroll', kind: 'gear', weightLb: 3, costCp: gp(50) }),
  item(CAMP, 'coinPouch', { icon: 'coin-pouch', kind: 'treasure', weightLb: 1, costCp: gp(45) }),
  item(SRD, 'arrows', { kind: 'ammo', weightLb: 1, costCp: gp(1), charges: { max: 20 } }),
  item(CAMP, 'trialSeal', { kind: 'treasure', rarity: 'common', weightLb: 0.5 }),
  item(CAMP, 'chestKey', { icon: 'key', kind: 'key', weightLb: 0, key: { props: ['chest_trial'] } }),
];

// ─── Шаблоны существ ─────────────────────────────────────────────────────────

const abil = (str: number, dex: number, con: number, int: number, wis: number, cha: number) => ({
  str,
  dex,
  con,
  int,
  wis,
  cha,
});
type TemplateBody = Omit<CreatureTemplate, 'id' | 'name' | 'description' | 'source' | 'license' | 'pack'>;
const tpl = (p: Prov, id: string, body: TemplateBody): CreatureTemplate => ({ ...named(p, 'creature', id), ...body });

const creatures: CreatureTemplate[] = [
  // Кайрен Ирсан: человек, Благородный (+2 Сил, +1 Хар), стандартный массив 15/14/13/12/10/8.
  tpl(CAMP, 'kairen', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(17, 10, 14, 12, 13, 9),
    speed: { ft: 30 },
    classes: [{ classId: 'fighter', subclassId: 'battleMaster', level: 3 }],
    hp: { max: 28 },
    proficiencies: {
      saves: ['str', 'con'],
      skills: { athletics: 1, perception: 1, history: 1, persuasion: 1, intimidation: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light', 'medium', 'heavy', 'shield'],
    },
    features: [
      'defense',
      'weaponMastery',
      'tacticalMind',
      'combatSuperiority',
      'studentOfWar',
      'resourceful',
      'skilled',
    ],
    actions: [
      'meleeAttack',
      'tripAttack',
      'precisionAttack',
      'secondWind',
      'actionSurge',
      'dash',
      'disengage',
      'dodge',
      'help',
      'shove',
      'drinkPotion',
    ],
    reactions: ['opportunityAttack', 'riposte'],
    resources: {
      secondWind: { current: 2, max: 2 },
      actionSurge: { current: 1, max: 1 },
      superiorityDice: { current: 4, max: 4 },
      heroicInspiration: { current: 1, max: 1 },
    },
    equipment: { body: 'chainMail', mainHand: 'longsword', offHand: 'shield' },
    inventory: ['potionOfHealing'],
    modelKey: 'kairen-irsan',
    portrait: 'kairen-irsan',
  }),
  // Ильвера Тесс: тифлинг (наследие Преисподней), Преступница (+2 Лов, +1 Тел).
  tpl(CAMP, 'ilvera', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(8, 17, 14, 10, 12, 14),
    speed: { ft: 30 },
    classes: [{ classId: 'rogue', subclassId: 'assassin', level: 3 }],
    hp: { max: 24 },
    proficiencies: {
      saves: ['dex', 'int'],
      skills: { stealth: 2, sleightOfHand: 2, acrobatics: 1, deception: 1, perception: 1, insight: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    spellcasting: { ability: 'cha' },
    features: [
      'expertise',
      'sneakAttack',
      'weaponMastery',
      'cunningAction',
      'assassinate',
      'darkvision',
      'infernalLegacy',
      'alert',
    ],
    actions: [
      'meleeAttack',
      'rangedAttack',
      'fireBolt',
      'steadyAim',
      'cunningDash',
      'cunningDisengage',
      'dash',
      'disengage',
      'dodge',
      'help',
      'shove',
      'drinkPotion',
    ],
    reactions: ['opportunityAttack', 'hellishRebuke'],
    resources: { hellishRebuke: { current: 1, max: 1 } },
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', ranged: 'shortbow' },
    inventory: ['thievesTools', 'arrows', 'dagger'],
    modelKey: 'ilvera-tess',
    portrait: 'ilvera-tess',
  }),
  // Тамир Вейл: человек, Моряк (+2 Мдр, +1 Сил).
  tpl(CAMP, 'tamir', {
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(15, 10, 13, 8, 17, 12),
    speed: { ft: 30 },
    classes: [{ classId: 'cleric', subclassId: 'lifeDomain', level: 3 }],
    hp: { max: 21 },
    proficiencies: {
      saves: ['wis', 'cha'],
      skills: { acrobatics: 1, perception: 1, medicine: 1, insight: 1 },
      weapons: ['simple'],
      armor: ['light', 'medium', 'shield'],
    },
    features: ['divineOrderThaumaturge', 'channelDivinity', 'discipleOfLife', 'tavernBrawler'],
    actions: [
      'meleeAttack',
      'sacredFlame',
      'guidingBolt',
      'healingWord',
      'cureWounds',
      'bless',
      'spiritualWeapon',
      'turnUndead',
      'dash',
      'disengage',
      'dodge',
      'help',
      'shove',
      'drinkPotion',
    ],
    reactions: ['opportunityAttack'],
    resources: { channelDivinity: { current: 2, max: 2 } },
    equipment: { body: 'chainShirt', mainHand: 'mace', offHand: 'shield', neck: 'holySymbol' },
    modelKey: 'tamir-vale',
    portrait: 'tamir-vale',
  }),
  // Пим Окарь: гном, Мудрец (+2 Инт, +1 Тел).
  tpl(CAMP, 'pim', {
    kind: 'character',
    size: 'small',
    creatureType: 'humanoid',
    abilities: abil(8, 13, 15, 17, 12, 10),
    speed: { ft: 30 },
    classes: [{ classId: 'wizard', subclassId: 'evoker', level: 3 }],
    hp: { max: 20 },
    proficiencies: {
      saves: ['int', 'wis'],
      skills: { arcana: 2, history: 1, investigation: 1, insight: 1 },
      weapons: ['simple'],
      armor: [],
    },
    features: [
      'arcaneRecovery',
      'scholar',
      'evocationSavant',
      'potentCantrip',
      'darkvision',
      'gnomishCunning',
      'magicInitiate',
    ],
    actions: [
      'fireBolt',
      'rayOfFrost',
      'magicMissile',
      'burningHands',
      'grease',
      'scorchingRay',
      'mistyStep',
      'meleeAttack',
      'dash',
      'disengage',
      'dodge',
      'help',
      'drinkPotion',
    ],
    reactions: ['opportunityAttack', 'shield'],
    resources: { arcaneRecovery: { current: 1, max: 1 } },
    equipment: { mainHand: 'quarterstaff' },
    inventory: ['spellbook'],
    modelKey: 'pim-okar',
    portrait: 'pim-okar',
  }),
  // Магистр Хорвен Дол — экзаменатор, в бою не участвует.
  tpl(CAMP, 'horvenDol', {
    kind: 'npc',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(14, 12, 14, 13, 16, 12),
    speed: { ft: 30 },
    cr: 0,
    hp: { max: 33 },
    ac: { value: 12 },
    proficiencies: { saves: [], skills: { insight: 1, perception: 1 }, weapons: ['simple', 'martial'], armor: [] },
    modelKey: 'horven-dol',
    portrait: 'horven-dol',
  }),
  // Корвин Гаст — Bandit Captain (2024): КД 15 (клёпаная кожа), 52 хита (8d8+16); пистоля в сеттинге нет — две атаки скимитаром.
  tpl(CAMP, 'corvinGast', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(15, 16, 14, 14, 11, 14),
    speed: { ft: 30 },
    cr: 2,
    xp: 450,
    hp: { max: 52, dice: '8d8+16' },
    proficiencies: {
      saves: ['str', 'dex', 'wis'],
      skills: { athletics: 1, deception: 1 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: ['multiattack', 'meleeAttack', 'dash', 'disengage'],
    reactions: ['opportunityAttack', 'parry'],
    equipment: { body: 'studdedLeather', mainHand: 'scimitar' },
    inventory: ['chestKey', 'dagger'],
    modelKey: 'corvin-gast',
    portrait: 'corvin-gast',
  }),
  // Bandit (2024): КД 12 (кожаный), 11 хитов (2d8+2).
  tpl(SRD, 'bandit', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(11, 12, 12, 10, 10, 10),
    speed: { ft: 30 },
    cr: 0.125,
    xp: 25,
    hp: { max: 11, dice: '2d8+2' },
    proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: ['light'] },
    actions: ['meleeAttack', 'rangedAttack', 'dash', 'disengage'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'scimitar', ranged: 'lightCrossbow' },
    modelKey: 'bandit',
    portrait: 'bandit',
  }),
  // Лисса «Сорока» — Scout (2024): КД 13 (кожаный), 16 хитов (3d8+3).
  tpl(CAMP, 'lissaMagpie', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: abil(11, 14, 12, 11, 13, 11),
    speed: { ft: 30 },
    cr: 0.5,
    xp: 100,
    hp: { max: 16, dice: '3d8+3' },
    proficiencies: {
      saves: [],
      skills: { nature: 2, perception: 2, stealth: 2, survival: 2 },
      weapons: ['simple', 'martial'],
      armor: ['light'],
    },
    actions: ['multiattack', 'rangedAttack', 'meleeAttack', 'dash', 'disengage'],
    reactions: ['opportunityAttack'],
    equipment: { body: 'leatherArmor', mainHand: 'shortsword', ranged: 'longbow' },
    modelKey: 'lissa-magpie',
    portrait: 'lissa-magpie',
  }),
  // Skeleton (2024): КД 14 (обрывки доспеха), 13 хитов (2d8+4).
  tpl(SRD, 'skeleton', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'undead',
    abilities: abil(10, 16, 15, 6, 8, 5),
    speed: { ft: 30 },
    cr: 0.25,
    xp: 50,
    hp: { max: 13, dice: '2d8+4' },
    ac: { value: 14 },
    proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: [] },
    features: ['undeadNature'],
    actions: ['meleeAttack', 'rangedAttack', 'dash'],
    reactions: ['opportunityAttack'],
    equipment: { mainHand: 'shortsword', ranged: 'shortbow' },
    modelKey: 'skeleton',
    portrait: 'skeleton',
  }),
  // Wolf (2024): КД 12, 11 хитов (2d8+2), скорость 40 фт.
  tpl(SRD, 'wolf', {
    kind: 'monster',
    size: 'medium',
    creatureType: 'beast',
    abilities: abil(14, 15, 12, 3, 12, 6),
    speed: { ft: 40 },
    cr: 0.25,
    xp: 50,
    hp: { max: 11, dice: '2d8+2' },
    ac: { value: 12 },
    proficiencies: { saves: [], skills: { perception: 2, stealth: 1 }, weapons: [], armor: [] },
    features: ['packTactics'],
    actions: ['bite', 'dash'],
    reactions: ['opportunityAttack'],
    modelKey: 'wolf',
    portrait: 'wolf',
  }),
];

// ─── Диалоги ─────────────────────────────────────────────────────────────────

const story = (dialogue: string, node: string) => `story.${dialogue}.${node}`;

const dialogues: DialogueDef[] = [
  {
    id: 'proctor_intro',
    ...CAMP,
    start: 'greet',
    nodes: {
      greet: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'greet'), next: 'task' },
      task: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'task'), next: 'ask' },
      ask: {
        kind: 'choice',
        options: [
          { id: 'read', text: story('proctor_intro', 'opt.read'), next: 'insight' },
          { id: 'go', text: story('proctor_intro', 'opt.go'), next: 'end' },
        ],
      },
      insight: { kind: 'check', ability: 'wis', skill: 'insight', dc: 12, onSuccess: 'hint', onFail: 'end' },
      hint: { kind: 'effect', effects: [{ e: 'setFlag', flag: 'ambushHint', value: true }], next: 'hintLine' },
      hintLine: { kind: 'line', speaker: 'horven', text: story('proctor_intro', 'hint'), next: 'end' },
      end: { kind: 'end' },
    },
  },
  {
    id: 'deserter_leader',
    ...CAMP,
    start: 'greet',
    nodes: {
      greet: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'greet'), next: 'offer' },
      offer: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'offer'), next: 'choice' },
      choice: {
        kind: 'choice',
        speaker: 'corvin',
        options: [
          { id: 'persuade', text: story('deserter_leader', 'opt.persuade'), next: 'chkPersuade' },
          { id: 'intimidate', text: story('deserter_leader', 'opt.intimidate'), next: 'chkIntimidate' },
          { id: 'deceive', text: story('deserter_leader', 'opt.deceive'), next: 'chkDeceive' },
          { id: 'fight', text: story('deserter_leader', 'opt.fight'), next: 'fight' },
        ],
      },
      chkPersuade: { kind: 'check', ability: 'cha', skill: 'persuasion', dc: 15, onSuccess: 'win', onFail: 'lose' },
      chkIntimidate: { kind: 'check', ability: 'cha', skill: 'intimidation', dc: 14, onSuccess: 'win', onFail: 'lose' },
      chkDeceive: { kind: 'check', ability: 'cha', skill: 'deception', dc: 13, onSuccess: 'win', onFail: 'lose' },
      win: {
        kind: 'effect',
        effects: [
          { e: 'setFlag', flag: 'banditsLeft', value: true },
          { e: 'removeEntity', entity: 'bandit1' },
          { e: 'removeEntity', entity: 'bandit2' },
        ],
        next: 'winLine',
      },
      winLine: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'win'), next: 'fightLight' },
      fightLight: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'light' }] },
      lose: { kind: 'line', speaker: 'corvin', text: story('deserter_leader', 'lose'), next: 'ambush' },
      ambush: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'full', ambush: true }] },
      fight: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'full' }] },
    },
  },
];

// ─── Бандл ───────────────────────────────────────────────────────────────────

const byId = <T extends { id: string }>(list: T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]));

/** Новый экземпляр бандла (записи общие; бандл не мутируется). */
export function createMockContent(): ContentBundle {
  return {
    ...emptyContentBundle(),
    actions: byId(actions),
    reactions: byId(reactions),
    statuses: byId(statuses),
    features: byId(features),
    resources: byId(resources),
    classes: byId(classes),
    subclasses: byId(subclasses),
    items: byId(items),
    creatures: byId(creatures),
    dialogues: byId(dialogues),
    maps: { [trialCourtyard.id]: trialCourtyard },
    loc: { ru: locRu as Record<string, string>, en: locEn as Record<string, string> },
  };
}

/** Ячейки полного заклинателя по уровню класса (2024), индекс 0 — 1-й круг. */
export function fullCasterSlots(level: number): number[] {
  const table: number[][] = [
    [],
    [2],
    [3],
    [4, 2],
    [4, 3],
    [4, 3, 2],
    [4, 3, 3],
    [4, 3, 3, 1],
    [4, 3, 3, 2],
    [4, 3, 3, 3, 1],
    [4, 3, 3, 3, 2],
    [4, 3, 3, 3, 2, 1],
    [4, 3, 3, 3, 2, 1],
    [4, 3, 3, 3, 2, 1, 1],
    [4, 3, 3, 3, 2, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1],
  ];
  return table[Math.min(level, table.length - 1)] ?? [];
}
