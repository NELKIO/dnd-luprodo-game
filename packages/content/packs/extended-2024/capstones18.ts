import type {
  ActionDef,
  Condition,
  DamageType,
  DurationSpec,
  Effect,
  FeatureDef,
  Subject,
  Targeting,
} from '@luprodo/rules';
import { authoring, XPHB } from '../../src/pack';
import { coreSrd521 } from '../core-srd521';
import { spells } from './spells';

const A = authoring('extended-2024', XPHB);
const minute = { minutes: 1 };
const turn: DurationSpec = { until: 'endOfTurn', whose: 'self', which: 'current' };
const once = { per: 'turn', count: 1 } as const;
const daily = { per: 'longRest', count: 1 } as const;
const self = { type: 'self' } as const;
const auto = { kind: 'auto' } as const;
const ally: Condition = { p: 'relation', a: 'self', b: 'target', is: 'ally' };
const friendly: Condition = { any: [ally, { p: 'relation', a: 'self', b: 'target', is: 'self' }] };
const enemy: Condition = { p: 'relation', a: 'self', b: 'target', is: 'enemy' };
const target = (m: number, filter: Condition = enemy): Targeting => ({ type: 'creature', range: { m }, filter });
const status = (status: string, who: Subject = 'self'): Condition => ({ p: 'hasStatus', who, status });
const action = (id: string): Condition => ({ p: 'action', id });
const apply = (status: string, duration: DurationSpec = minute, to: Subject = 'self'): Effect => ({
  e: 'applyStatus',
  to,
  status,
  duration,
});
const grant = (action: string, until: DurationSpec = turn): Effect => ({
  e: 'grantAction',
  action,
  uses: 1,
  until,
  to: 'self',
});
const remove = (status: string): Effect => ({ e: 'removeStatus', status, from: 'target' });
const cost = (res: string, amount = 1) => ({ res, amount });
const active = (id: string) => A.feature(id, { origin: 'subclass', grants: { actions: [id] } });
const ability = (id: string, body: Omit<Parameters<typeof A.feature>[1], 'origin'>) =>
  A.feature(id, { origin: 'subclass', ...body });
const limited = ['telekineticMaster', 'rendMind', 'warpingImplosion', 'clockworkCavalcade'];
const coronaUses = { max: [1, { abilityMod: 'wis' as const }] };
export const capResources = [...limited, 'coronaOfLight'].map((id) =>
  A.resource(id, { max: id === 'coronaOfLight' ? coronaUses : 1, recharge: 'longRest', ui: { panel: true } }),
);
const dailyPower = (id: string) => ability(id, { grants: { actions: [id], resources: [{ res: id, max: 1 }] } });
const refill = (id: string, res: string, amount: number) => [
  A.variant(id, 'daily', {}),
  A.variant(id, 'repeat', {
    requires: { not: { p: 'resource', who: 'self', res: id, atLeast: 1 } },
    costs: [cost(res, amount)],
  }),
];
const elements: DamageType[] = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
const stance = status('elementalStance');
const shadow: Condition = {
  any: [
    { p: 'inHazard', who: 'self', hazard: 'darkness' },
    { p: 'inHazard', who: 'self', hazard: 'voidHunger' },
    { p: 'inHazard', who: 'self', hazard: 'maddeningDarkness' },
    { p: 'hasTag', who: 'self', tag: 'dimLight' },
    { p: 'hasTag', who: 'self', tag: 'darkness' },
  ],
};
const inCombat: Condition = { p: 'inCombat', who: 'self' };
const sneak: Condition = { ref: 'sneakAttackEligible' };
const blades: Condition = { any: [action('psychicBlades'), action('psychicBladeOffhand')] };
// Psychic Blades are weapon attacks without an equipped weapon. Keep the SRD trigger
// and its Cunning Strike key, but resolve the damage type from the manifested blade.
export const bladeSneakAttack = {
  triggers: coreSrd521.records.features
    ?.find((f) => f.id === 'sneakAttack')
    ?.triggers?.map((trigger) => ({
      ...trigger,
      do: trigger.do.map(
        (effect): Effect =>
          effect.e === 'damage' && effect.type === 'weapon'
            ? {
                e: 'if',
                cond: blades,
                // biome-ignore lint/suspicious/noThenProperty: Effect branch
                then: [{ ...effect, type: 'psychic' }],
                else: [effect],
              }
            : effect,
      ),
    })),
};
const rend: Effect = {
  e: 'save',
  who: 'target',
  ability: 'wis',
  dc: { formula: 'dexterity' },
  onFail: [apply('rendMind', minute, 'target')],
};
const attack: Effect = { e: 'attack', with: 'main', target: 'target' };
const elementalDamage = (type: DamageType): Effect => ({ e: 'damage', type, amount: { dice: '1d12' } });
const unarmedHit: Condition = { all: [stance, { p: 'isOwnTurn', who: 'self' }, { p: 'attack', via: 'unarmed' }] };
const spellActions = [...(coreSrd521.records.actions ?? []), ...spells].filter((a) => a.spell);
// Save events carry the action id even when the damage packet has not been rolled yet.
const luminous = spellActions
  .filter((a) => a.outcomes?.onSaveFail?.some((e) => e.e === 'damage' && (e.type === 'fire' || e.type === 'radiant')))
  .map((a) => action(a.id));
const stealable = spellActions.filter(
  (a) =>
    a.spell &&
    a.spell.level >= 1 &&
    a.spell.level <= 4 &&
    a.economy !== 'reaction' &&
    a.costs?.some((c) => c.res === 'spellSlot'),
);
// Give the defender the modifier: the attacker may be arbitrarily far from the illusion.
export const capHazards = [
  A.hazard('duplicate', {
    layer: 'cloud',
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'against' },
        mode: 'advantage',
        when: {
          all: [
            status('duplicity', 'source'),
            {
              any: [
                {
                  all: [
                    { p: 'relation', a: 'attacker', b: 'source', is: 'self' },
                    { p: 'distance', a: 'source', b: 'self', cmp: '<=', d: { m: 1.5 } },
                  ],
                },
                {
                  all: [
                    { p: 'hasFeature', who: 'source', feature: 'improvedDuplicity' },
                    {
                      any: [
                        { p: 'relation', a: 'attacker', b: 'source', is: 'ally' },
                        { p: 'relation', a: 'attacker', b: 'source', is: 'self' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ],
  }),
];
const powerStrike = (id: string, economy: 'free' | 'bonus', requires?: Condition) =>
  A.action(id, {
    icon: 'attack-sword',
    tags: ['attack', 'harmful'],
    economy,
    targeting: { type: 'creature', range: 'reach', filter: enemy },
    resolution: auto,
    ...(requires ? { requires } : {}),
    outcomes: { always: [attack] },
  });
const telekinesis: Condition = { p: 'isConcentrating', who: 'self', actions: ['telekineticMaster'] };
const triggerSurge = (effect: Effect) => ({ once: [effect] });
const surgeChoices = {
  recover: triggerSurge({ e: 'heal', to: 'self', amount: { dice: '2d6' } }),
  guard: triggerSurge({ e: 'tempHp', to: 'self', amount: 10 }),
  wave: triggerSurge({ e: 'useAction', action: 'surgeWave', free: true }),
  blink: triggerSurge(grant('surgeBlink')),
};

export const capFeatures: FeatureDef[] = [
  ability('coronaOfLight', {
    grants: { actions: ['coronaOfLight', 'dismissCorona'], resources: [{ res: 'coronaOfLight', max: coronaUses }] },
  }),
  ability('improvedDuplicity', { grants: { actions: ['dismissDuplicity'] } }),
  ability('avatarOfBattle', {
    modifiers: [{ m: 'resistance', level: 'resist', types: ['bludgeoning', 'piercing', 'slashing'] }],
  }),
  // The actual die is looked up from superiorityDie on every maneuver and reaction.
  ability('improvedCombatSuperiority10', {}),
  ability('improvedCombatSuperiority', { grants: { resources: [{ res: 'superiorityDice', max: 6 }] } }),
  ability('survivor', {
    modifiers: [{ m: 'rollMode', on: { roll: 'deathSave' }, mode: 'advantage' }],
    triggers: [
      {
        on: 'turnStart',
        as: 'actor',
        if: {
          all: [
            { p: 'hp', who: 'self', cmp: '>', value: 0 },
            { p: 'hp', who: 'self', cmp: '<=', value: { percent: 50 } },
          ],
        },
        do: [{ e: 'heal', to: 'self', amount: { sum: [5, { abilityMod: 'con' }] } }],
      },
    ],
  }),
  // Only the Attack action's own counter can pay for substitution. Never grant a free strike after casting.
  ability('improvedWarMagic', {}),
  dailyPower('telekineticMaster'),
  active('handOfUltimateMercy'),
  active('cloakOfShadows'),
  ability('elementalEpitome', {
    grants: { actions: ['elementalEpitome'] },
    modifiers: [
      { m: 'speed', add: { m: 6 }, when: status('strideOfTheElements') },
      // Omitting type inherits the hit's resolved type, including elemental variants and empowered strikes.
      {
        m: 'damageBonus',
        on: {},
        value: { dice: '1d12' },
        when: { all: [unarmedHit, { not: status('epitomeSpent') }] },
      },
      {
        m: 'resistance',
        level: 'resist',
        types: ['fire'],
        when: { all: [stance, ...elements.map((type) => ({ not: status(`epitome_${type}`) }))] },
      },
    ],
    triggers: [
      {
        on: 'attackHit',
        as: 'actor',
        limit: once,
        if: unarmedHit,
        do: [apply('epitomeSpent', turn)],
      },
      {
        on: 'actionResolved',
        as: 'actor',
        if: { all: [stance, action('stepOfTheWind')] },
        do: [grant('elementalStride')],
      },
    ],
  }),
  ability('atFourthCircle', { hidden: true }),
  ability('spellThief', { grants: { reactions: ['spellThief'] } }),
  // The damage packet owns the multiplier; the initiative scheduler owns the second slot.
  ability('deathStrike', {}),
  ability('rendMind', {
    grants: { resources: [{ res: 'rendMind', max: 1 }], reactions: ['rendMind'] },
  }),
  ability('thiefsReflexes', {}),
  dailyPower('warpingImplosion'),
  dailyPower('clockworkCavalcade'),
  ability('tamedSurge', {
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: {
          all: [
            { p: 'action', isSpell: true, spentSlot: true, spellLevelMin: 1 },
            { p: 'isOwnTurn', who: 'self' },
          ],
        },
        do: [grant('tamedSurge')],
        limit: once,
      },
    ],
  }),
];
export const capStatuses = [
  A.status('coronaOfLight', {
    icon: 'sunburst',
    auras: [
      {
        id: 'coronaBright',
        radius: { m: 18 },
        affects: 'all',
        modifiers: [{ m: 'tag', tags: ['brightLight', 'illuminated'] }],
      },
      {
        id: 'coronaDim',
        radius: { m: 27 },
        affects: 'all',
        when: { p: 'distance', a: 'source', b: 'target', cmp: '>', d: { m: 18 } },
        modifiers: [{ m: 'tag', tags: ['dimLight'] }],
      },
      {
        radius: { m: 18 },
        affects: 'enemies',
        modifiers: [
          {
            m: 'rollMode',
            on: { roll: 'save' },
            mode: 'disadvantage',
            when: {
              any: [
                ...luminous,
                action('radianceOfTheDawn'),
                {
                  all: [
                    { p: 'action', isSpell: true },
                    { p: 'damageType', in: ['fire', 'radiant'] },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  }),
  A.status('cloakOfShadows', {
    icon: 'greater-invisibility',
    implies: ['invisible'],
    modifiers: [{ m: 'grant', actions: ['shadowFlurry'] }],
  }),
  ...elements.map((type) =>
    A.status(`epitome_${type}`, {
      icon: 'stride-of-the-elements',
      modifiers: [{ m: 'resistance', types: [type], level: 'resist', when: stance }],
    }),
  ),
  ...elements.map((type) =>
    A.status(`stride_${type}`, {
      icon: 'improved-elemental-fury',
      auras: [
        {
          id: 'elementalStride',
          radius: { m: 1.5 },
          affects: 'enemies',
          oncePerTurn: true,
          when: { all: [status('elementalStance', 'source'), { p: 'isOwnTurn', who: 'source' }] },
          onEnter: [elementalDamage(type)],
        },
      ],
    }),
  ),
  A.status('spellThief', { icon: 'use-magic-device', visibility: { portrait: false, log: false } }),
  A.status('epitomeSpent', { icon: 'stride-of-the-elements', visibility: { portrait: false, log: false } }),
  A.status('rendMind', {
    icon: 'psychic-lance',
    implies: ['stunned'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { formula: 'dexterity', of: 'source' } }],
  }),
  A.status('seeming', {
    icon: 'mislead',
    groups: ['magical'],
    modifiers: [{ m: 'rollMode', on: { roll: 'check', skill: 'deception' }, mode: 'advantage' }],
  }),
];
const epitome = (type: DamageType): ActionDef['outcomes'] => ({
  once: [
    ...elements.map((status) => ({ e: 'removeStatus', from: 'self', status: `epitome_${status}` }) as const),
    apply(`epitome_${type}`, { minutes: 10 }),
  ],
});
const pull: ActionDef['outcomes'] = {
  onSaveFail: [
    { e: 'move', who: 'target', kind: 'pull', from: 'self', d: { m: 9 } },
    apply('restrained', { until: 'endOfTurn', whose: 'self', which: 'next' }, 'target'),
  ],
};
const psiSave = { kind: 'save', ability: 'str', dc: { formula: 'psionic' } } as const;
export const capActions: ActionDef[] = [
  A.action('coronaOfLight', {
    icon: 'sunburst',
    tags: [],
    economy: 'action',
    targeting: self,
    resolution: auto,
    costs: [cost('coronaOfLight')],
    requires: { not: status('coronaOfLight') },
    outcomes: { once: [apply('coronaOfLight')] },
  }),
  A.action('dismissCorona', {
    icon: 'sunburst',
    tags: [],
    economy: 'free',
    targeting: self,
    resolution: auto,
    requires: status('coronaOfLight'),
    outcomes: { once: [{ e: 'removeStatus', from: 'self', status: 'coronaOfLight' }] },
  }),
  A.action('moveDuplicate', {
    icon: 'illusory-self',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'point', range: { m: 36 } },
    requires: status('duplicity'),
    resolution: auto,
    outcomes: { once: [{ e: 'hazard', op: 'move', hazard: 'duplicate', maxDistance: { m: 9 } }] },
  }),
  A.action('dismissDuplicity', {
    icon: 'illusory-self',
    tags: [],
    economy: 'free',
    targeting: self,
    requires: status('duplicity'),
    resolution: auto,
    outcomes: { once: [{ e: 'removeStatus', from: 'self', status: 'duplicity' }] },
  }),
  A.action('duplicityHealing', {
    icon: 'healing-word',
    tags: [],
    economy: 'free',
    targeting: target(1000, { all: [friendly, { p: 'inHazard', who: 'target', hazard: 'duplicate' }] }),
    resolution: auto,
    outcomes: { always: [{ e: 'heal', amount: { level: { class: 'cleric' } } }] },
  }),
  A.action('telekineticMaster', {
    icon: 'telekinesis',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: [cost('telekineticMaster')],
    limits: daily,
    variants: [
      A.variant('telekineticMaster', 'daily', {}),
      A.variant('telekineticMaster', 'repeat', {
        requires: { not: { p: 'resource', who: 'self', res: 'telekineticMaster', atLeast: 1 } },
        costs: [cost('psionicDice')],
        limits: once,
      }),
    ],
    targeting: target(18),
    resolution: psiSave,
    spell: { school: 'transmutation', level: 5, components: ['S'], duration: { minutes: 10 }, concentration: true },
    outcomes: {
      ...pull,
      once: ['masterPull', 'masterStrike'].map((action) => ({
        e: 'grantAction',
        to: 'self',
        action,
        until: 'concentration',
      })),
    },
  }),
  A.action('masterPull', {
    icon: 'eye-ray-telekinetic',
    tags: ['harmful'],
    economy: 'action',
    targeting: target(18),
    resolution: psiSave,
    requires: telekinesis,
    outcomes: pull,
  }),
  powerStrike('masterStrike', 'bonus', telekinesis),
  A.action('handOfUltimateMercy', {
    icon: 'flurry-of-healing-and-harm',
    tags: [],
    economy: 'action',
    costs: [cost('focus', 5)],
    limits: daily,
    targeting: {
      type: 'creature',
      range: 'touch',
      targetLife: 'dead',
      filter: ally,
    },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'revive', amount: { sum: [{ dice: '4d10' }, { abilityMod: 'wis' }] } },
        ...['blinded', 'deafened', 'paralyzed', 'poisoned', 'stunned'].map(remove),
      ],
    },
  }),
  A.action('cloakOfShadows', {
    icon: 'greater-invisibility',
    tags: [],
    economy: 'action',
    costs: [cost('focus', 3)],
    requires: shadow,
    targeting: self,
    resolution: auto,
    outcomes: { once: [apply('cloakOfShadows')] },
  }),
  A.action('shadowFlurry', {
    icon: 'flurry-of-blows',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    requires: status('cloakOfShadows'),
    targeting: { type: 'creature', range: 'reach', filter: enemy },
    resolution: auto,
    outcomes: { always: Array.from({ length: 3 }, () => ({ e: 'attack', with: 'unarmed', target: 'target' })) },
  }),
  A.action('elementalEpitome', {
    icon: 'stride-of-the-elements',
    tags: [],
    economy: 'free',
    limits: once,
    requires: stance,
    targeting: self,
    resolution: auto,
    outcomes: epitome('fire'),
    variants: elements.map((type) => A.variant('elementalEpitome', type, { outcomes: epitome(type) })),
  }),
  A.action('elementalStride', {
    icon: 'improved-elemental-fury',
    tags: ['harmful'],
    economy: 'free',
    targeting: self,
    resolution: auto,
    requires: stance,
    outcomes: { once: [apply('stride_fire', turn)] },
    variants: elements.map((type) =>
      A.variant('elementalStride', type, { outcomes: { once: [apply(`stride_${type}`, turn)] } }),
    ),
  }),
  A.action('seeming', {
    icon: 'mislead',
    tags: ['spell'],
    economy: 'action',
    targeting: { type: 'creature', range: { m: 9 }, count: 30, distinct: true, filter: friendly },
    resolution: auto,
    costs: [{ ...cost('spellSlot'), level: 'chosenSlot' }],
    spell: { school: 'illusion', level: 5, components: ['V', 'S'], duration: { hours: 8 } },
    outcomes: { always: [apply('seeming', { hours: 8 }, 'target')] },
  }),
  A.action('warpingImplosion', {
    icon: 'reverse-gravity',
    tags: ['harmful'],
    economy: 'action',
    requires: inCombat,
    costs: [cost('warpingImplosion')],
    variants: refill('warpingImplosion', 'sorceryPoints', 5),
    targeting: { type: 'point', range: { m: 36 } },
    resolution: auto,
    // Validate the landing before spending either resource. Pull currently requires a live
    // entity as its origin, so the kernel must resolve the burst before moving that anchor.
    outcomes: {
      once: [
        { e: 'useAction', action: 'implosionBurst', free: true },
        { e: 'move', who: 'self', kind: 'teleport', d: { m: 36 } },
      ],
    },
  }),
  A.action('implosionBurst', {
    icon: 'reverse-gravity',
    tags: ['harmful'],
    economy: 'free',
    targeting: { type: 'area', shape: 'emanation', size: { m: 9 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'str', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        { e: 'damage', type: 'force', amount: { dice: '3d10' } },
        { e: 'move', who: 'target', kind: 'pull', from: 'self', d: { m: 9 } },
      ],
      onSaveSuccess: 'half',
    },
  }),
  A.action('clockworkCavalcade', {
    icon: 'trance-of-order',
    tags: [],
    economy: 'action',
    costs: [cost('clockworkCavalcade')],
    variants: refill('clockworkCavalcade', 'sorceryPoints', 7),
    targeting: { type: 'creature', range: { m: 9 }, filter: friendly, count: 100, distinct: true },
    resolution: auto,
    outcomes: {
      always: [
        { e: 'massHeal', pool: 100 },
        ...[
          'holdPerson',
          'hex',
          'huntersMark',
          'faerieFire',
          'confused',
          'dominated',
          'synapticNoise',
          'elementalRestraint',
          'spellBlind',
          'spellDeaf',
          'stinkingCloudNausea',
          'charmed',
          'frightened',
          'paralyzed',
          'poisoned',
          'stunned',
        ].map(remove),
      ],
    },
  }),
  A.action('tamedSurge', {
    icon: 'controlled-chaos',
    tags: [],
    economy: 'free',
    limits: daily,
    targeting: self,
    resolution: auto,
    outcomes: surgeChoices.recover,
    variants: Object.entries(surgeChoices).map(([id, outcomes]) => A.variant('tamedSurge', id, { outcomes })),
  }),
];
export const capReactions = [
  A.reaction('spellThief', {
    icon: 'use-magic-device',
    window: 'beforeAction',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'target', is: 'self' },
        { p: 'relation', a: 'self', b: 'source', is: 'enemy' },
        { p: 'action', isSpell: true },
      ],
    },
    cost: [cost('reaction')],
    limit: daily,
    prompt: 'ask',
    do: [
      {
        e: 'save',
        who: 'source',
        ability: 'int',
        dc: { spellSave: 'self' },
        onFail: [{ e: 'modifyWindow', op: 'interrupt' }, apply('spellThief', turn)],
      },
      // Inside onFail the event action is the save's source (spellThief), not the interrupted spell.
      {
        e: 'if',
        cond: status('spellThief'),
        // biome-ignore lint/suspicious/noThenProperty: Effect branch
        then: [
          ...stealable.map(
            ({ id, spell }): Effect => ({
              e: 'if',
              cond:
                spell?.level === 4
                  ? { all: [action(id), { p: 'hasFeature', who: 'self', feature: 'atFourthCircle' }] }
                  : action(id),
              // biome-ignore lint/suspicious/noThenProperty: Effect branch
              then: [{ e: 'grantAction', to: 'self', action: id, until: { hours: 8 } }],
            }),
          ),
          { e: 'removeStatus', from: 'self', status: 'spellThief' },
        ],
      },
    ],
  }),
  A.reaction('rendMind', {
    icon: 'psychic-lance',
    window: 'onHit',
    scope: 'self',
    if: {
      all: [
        { p: 'relation', a: 'self', b: 'attacker', is: 'self' },
        blades,
        sneak,
        {
          any: [
            { p: 'resource', who: 'self', res: 'rendMind', atLeast: 1 },
            { p: 'resource', who: 'self', res: 'psionicDice', atLeast: 3 },
          ],
        },
      ],
    },
    cost: [],
    limit: once,
    prompt: 'ask',
    do: [
      {
        e: 'if',
        cond: { p: 'resource', who: 'self', res: 'rendMind', atLeast: 1 },
        // biome-ignore lint/suspicious/noThenProperty: Effect branch
        then: [{ e: 'resource', res: 'rendMind', delta: -1 }],
        else: [{ e: 'resource', res: 'psionicDice', delta: -3 }],
      },
      rend,
    ],
  }),
];
