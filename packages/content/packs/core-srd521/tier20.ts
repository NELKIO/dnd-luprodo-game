import { ABILITIES, BOON_ABILITY_OPTIONS, type ClassDef, type ClassLevel, type FeatureDef } from '@luprodo/rules';
import { ninthSpells } from './ninth';
import { A, END_OF_MY_TURN, PHB2024, SLOT } from './shared';

// Feature IDs are also the icon keys and the dispatch keys for the kernel's roll,
// damage, recovery and level-up hooks. Don't grant duplicate reactions for those.
// Only seven of the twelve boons are in the SRD's Epic Boon Feats section.
const phbBoons = new Set(['boonOfEnergyResistance', 'boonOfFortitude', 'boonOfRecovery', 'boonOfSkill', 'boonOfSpeed']);
function boon(id: string, body: Pick<FeatureDef, 'modifiers' | 'grants' | 'triggers'> = {}) {
  const author = phbBoons.has(id) ? PHB2024 : A;
  return author.feature(id, {
    origin: 'feat',
    category: 'epicBoon',
    minLevel: 19,
    abilityOptions: [...(BOON_ABILITY_OPTIONS[id] ?? ABILITIES)],
    ...body,
  });
}
export const epicBoons = [
  boon('boonOfCombatProwess'),
  boon('boonOfDimensionalTravel', { grants: { actions: ['boonDimensionalStep'] } }),
  boon('boonOfEnergyResistance'),
  boon('boonOfFate'),
  boon('boonOfFortitude', { modifiers: [{ m: 'hpMax', add: 40 }] }),
  boon('boonOfIrresistibleOffense'),
  boon('boonOfRecovery', { grants: { actions: ['boonRecoverVitality'] } }),
  boon('boonOfSkill'),
  boon('boonOfSpeed', {
    modifiers: [{ m: 'speed', add: { m: 9 } }],
    grants: { actions: ['boonEscapeArtist'] },
    // The apex activation supplies Disengage; remove every source of Grappled as well.
    triggers: [
      {
        on: 'actionResolved',
        as: 'actor',
        if: { p: 'action', id: 'boonEscapeArtist' },
        do: [{ e: 'removeStatus', from: 'self', status: 'grappled' }],
      },
    ],
  }),
  boon('boonOfSpellRecall'),
  boon('boonOfTheNightSpirit', { grants: { actions: ['boonNightSpiritVeil'] } }),
  boon('boonOfTruesight'),
];

const capstones: Record<string, string> = {
  barbarian: 'primalChampion',
  bard: 'wordsOfCreation',
  cleric: 'greaterDivineIntervention',
  druid: 'archdruid',
  fighter: 'threeExtraAttacks',
  monk: 'bodyAndMind',
  ranger: 'foeSlayer',
  rogue: 'strokeOfLuck',
  sorcerer: 'arcaneApotheosis',
  warlock: 'eldritchMaster',
  wizard: 'signatureSpells',
};
// Append before the standalone/extended choice-pool overlays. Paladins receive
// their avatar from their oath, never from the shared class row.
export function withFinalLevels(cls: ClassDef): ClassDef {
  const { id, spellcasting } = cls;
  const wizard = id === 'wizard';
  const full = spellcasting?.progression === 'full';
  const spells = {
    c: 'spells' as const,
    from: `${id}Spells`,
    count: wizard ? 2 : 1,
    maxLevel: full ? 9 : 5,
    prepared: !wizard,
  };
  const feature = capstones[id];
  const final: ClassLevel[] = [
    {
      level: 19,
      choices: [{ c: 'feature', id: 'epicBoon', from: 'epicBoons', count: 1 }, ...(spellcasting ? [spells] : [])],
    },
    {
      level: 20,
      grants: feature ? [{ feature }] : [],
      choices: wizard ? [spells, { c: 'signatureSpells', from: 'wizardSpells' }] : full ? [spells] : [],
    },
  ];
  return { ...cls, levels: [...cls.levels, ...final] };
}

export const level20Features = [
  ...epicBoons,
  A.feature('primalChampion', {
    origin: 'class',
    modifiers: [
      { m: 'ability', ability: 'str', add: 4, max: 25 },
      { m: 'ability', ability: 'con', add: 4, max: 25 },
    ],
  }),
  A.feature('bodyAndMind', {
    origin: 'class',
    modifiers: [
      { m: 'ability', ability: 'dex', add: 4, max: 25 },
      { m: 'ability', ability: 'wis', add: 4, max: 25 },
    ],
  }),
  A.feature('wordsOfCreation', { origin: 'class', grants: { actions: ['powerWordHeal', 'powerWordKill'] } }),
  A.feature('greaterDivineIntervention', { origin: 'class', grants: { actions: ['greaterDivineIntervention'] } }),
  A.feature('archdruid', {
    origin: 'class',
    grants: { actions: ['natureMagician', 'restoreWildShape'] },
    modifiers: [{ m: 'tag', tags: ['longevity'] }],
  }),
  A.feature('threeExtraAttacks', { origin: 'class', modifiers: [{ m: 'resourceMax', res: 'attack', add: 1 }] }),
  A.feature('holyNimbus', { origin: 'subclass', grants: { actions: ['holyNimbus'] } }),
  ...['foeSlayer', 'strokeOfLuck', 'arcaneApotheosis', 'eldritchMaster', 'signatureSpells'].map((id) =>
    A.feature(id, { origin: 'class' }),
  ),
];

const self = { type: 'self' } as const;
const auto = { kind: 'auto' } as const;
const wish = ninthSpells.find((s) => s.id === 'wish');
if (!wish) throw new Error('Greater Divine Intervention requires Wish');
export const level20Actions = [
  A.action('boonDimensionalStep', {
    icon: 'boonOfDimensionalTravel',
    apex: 'dimensionalTravel',
    tags: ['movement'],
    economy: 'free',
    targeting: { type: 'point', range: { m: 9 } },
    resolution: auto,
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { m: 9 } }] },
  }),
  PHB2024.action('boonEscapeArtist', {
    icon: 'boonOfSpeed',
    apex: 'speedDisengage',
    tags: [],
    economy: 'bonus',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'applyStatus', status: 'disengaged', duration: END_OF_MY_TURN }] },
  }),
  A.action('boonNightSpiritVeil', {
    icon: 'boonOfTheNightSpirit',
    apex: 'nightSpirit',
    tags: [],
    economy: 'bonus',
    targeting: self,
    resolution: auto,
    outcomes: {
      always: [{ e: 'applyStatus', status: 'invisible', duration: 'permanent', params: { nightSpirit: true } }],
    },
  }),
  PHB2024.action('boonRecoverVitality', {
    icon: 'boonOfRecovery',
    apex: 'recovery',
    tags: [],
    economy: 'bonus',
    targeting: self,
    resolution: auto,
    outcomes: { always: [{ e: 'heal', amount: { dice: '1d10' } }] },
    variants: Array.from({ length: 10 }, (_, i) =>
      A.variant('boonRecoverVitality', String(i + 1), {
        outcomes: { always: [{ e: 'heal', amount: { dice: `${i + 1}d10` } }] },
      }),
    ),
  }),
  A.action('greaterDivineIntervention', {
    icon: 'greaterDivineIntervention',
    apex: 'greaterDivineIntervention',
    tags: ['spell'],
    economy: 'action',
    costs: [{ res: 'divineIntervention', amount: 1 }],
    targeting: wish.targeting,
    resolution: wish.resolution,
    outcomes: wish.outcomes,
    variants: wish.variants,
  }),
  A.action('natureMagician', {
    icon: 'archdruid',
    apex: 'natureMagician',
    tags: [],
    economy: 'free',
    targeting: self,
    resolution: auto,
    limits: { per: 'longRest', count: 1 },
    costs: [{ res: 'wildShape', amount: 1 }],
    outcomes: { always: [{ e: 'resource', res: 'spellSlot', level: 2, delta: 1 }] },
  }),
  A.action('restoreWildShape', {
    icon: 'archdruid',
    tags: [],
    economy: 'free',
    targeting: self,
    resolution: auto,
    costs: SLOT,
    requires: { not: { p: 'resource', who: 'self', res: 'wildShape', atLeast: 1 } },
    outcomes: { always: [{ e: 'resource', res: 'wildShape', delta: 1 }] },
  }),
  A.action('holyNimbus', {
    icon: 'holyNimbus',
    apex: 'paladinAvatar',
    tags: [],
    economy: 'bonus',
    targeting: self,
    resolution: auto,
    limits: { per: 'longRest', count: 1 },
    outcomes: { always: [{ e: 'applyStatus', status: 'holyNimbus', duration: { minutes: 1 } }] },
  }),
  A.action('commune', {
    icon: 'divine-intervention',
    tags: ['spell'],
    economy: 'action',
    costs: SLOT,
    targeting: self,
    resolution: auto,
    requires: { not: { p: 'inCombat', who: 'self' } },
    spell: {
      level: 5,
      lists: ['cleric'],
      school: 'divination',
      components: ['V', 'S', 'M'],
      ritual: true,
      duration: { minutes: 1 },
    },
    outcomes: { always: [{ e: 'applyStatus', status: 'commune', duration: { minutes: 1 } }] },
  }),
];

export const level20Statuses = [
  A.status('commune', { icon: 'divine-intervention', groups: ['magical'] }),
  A.status('holyNimbus', {
    icon: 'holyNimbus',
    groups: ['magical'],
    modifiers: [{ m: 'grant', reactions: ['nimbusWard'] }],
    auras: [
      { radius: { m: 9 }, affects: 'all', modifiers: [{ m: 'tag', tags: ['brightLight', 'sunlight'] }] },
      {
        radius: { m: 9 },
        affects: 'enemies',
        onTurnStart: [{ e: 'damage', type: 'radiant', amount: { sum: [10, { pb: 'self' }] } }],
      },
    ],
  }),
  A.status('nimbusWard', {
    icon: 'holyNimbus',
    modifiers: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'advantage', when: { p: 'action', isSpell: true } }],
    endsOn: [{ event: 'saveRolled', as: 'actor' }],
  }),
];
// Like Portent and Power Word Heal, these decisions need prompt metadata but
// must NOT be granted as normal reactions. chooseFeature owns the replay cursor,
// selected target/type, roll adjustments, usage counters and resource spending.
export const level20Reactions = [
  ...['boonOfCombatProwess', 'boonOfFate', 'strokeOfLuck'].map((id) =>
    A.reaction(id, {
      icon: id,
      window: 'afterRoll',
      scope: id === 'boonOfFate' ? { observerWithin: { m: 18 } } : 'self',
      prompt: 'ask',
      cost: [],
      if: { p: 'hasFeature', who: 'self', feature: id },
      do: [id === 'strokeOfLuck' ? { e: 'adjustRoll', setD20: 20 } : { e: 'adjustRoll' }],
    }),
  ),
  PHB2024.reaction('boonOfRecovery', {
    icon: 'boonOfRecovery',
    window: 'reducedToZero',
    scope: 'self',
    prompt: 'ask',
    cost: [],
    if: { p: 'hasFeature', who: 'self', feature: 'boonOfRecovery' },
    // The zero-HP handler restores the remaining half-max amount directly.
    do: [{ e: 'heal', to: 'self', amount: 1 }],
  }),
  PHB2024.reaction('energyRedirection', {
    icon: 'boonOfEnergyResistance',
    window: 'afterDamage',
    scope: 'self',
    prompt: 'ask',
    cost: [{ res: 'reaction', amount: 1 }],
    if: { p: 'hasFeature', who: 'self', feature: 'boonOfEnergyResistance' },
    // The choice carries both the damage type and target; no fixed damage packet.
    do: [{ e: 'resource', who: 'self', res: 'reaction', delta: -1 }],
  }),
  // The caster is bound as `attacker` in beforeAction, but not in a save modifier.
  // This automatic observer costs no reaction and covers area spells too.
  A.reaction('nimbusWard', {
    icon: 'holyNimbus',
    window: 'beforeAction',
    scope: { observerWithin: { m: 1600 } },
    prompt: 'auto',
    cost: [],
    if: {
      all: [
        { p: 'action', isSpell: true },
        { p: 'creatureType', who: 'attacker', in: ['fiend', 'undead'] },
      ],
    },
    do: [
      {
        e: 'applyStatus',
        to: 'self',
        status: 'nimbusWard',
        duration: { until: 'endOfTurn', whose: 'attacker', which: 'current' },
      },
    ],
  }),
];
