import type { Modifier, ValueExpr } from '@luprodo/rules';
import { A } from './shared';

const uses = (abilityMod: 'cha' | 'wis'): ValueExpr => ({ max: [1, { abilityMod }] });
const pools: Record<string, ValueExpr> = {
  mysticArcanum8: 1,
  bulwarkOfForce: 1,
  gloriousDefense: uses('cha'),
  mistyWanderer: uses('wis'),
};
export const highResources = Object.entries(pools).map(([id, max]) =>
  A.resource(id, { max, recharge: 'longRest', ui: { panel: true } }),
);
const resource = (res: string) => ({ res, max: pools[res] ?? 1 });
const reaction = { res: 'reaction', amount: 1 };
export const highFeatures = [
  ...['sorcerousRestoration', 'preciseHunter', 'improvedElementalFury'].map((id) => A.feature(id, { origin: 'class' })),
  A.feature('mysticArcanum8', { origin: 'class', grants: { resources: [resource('mysticArcanum8')] } }),
  ...['relentless', 'arcaneCharge', 'smiteOfProtection', 'undyingSentinel', 'shareSpells'].map((id) =>
    A.feature(id, { origin: 'subclass' }),
  ),
  A.feature('superiorCritical', {
    origin: 'subclass',
    modifiers: [{ m: 'critRange', min: 18, when: { p: 'attack', via: 'weapon' } }],
  }),
  A.feature('mistyWanderer', {
    origin: 'subclass',
    grants: { actions: ['mistyStep'], resources: [resource('mistyWanderer')] },
  }),
  A.feature('bulwarkOfForce', {
    origin: 'subclass',
    grants: { actions: ['bulwarkOfForce'], resources: [resource('bulwarkOfForce')] },
  }),
  A.feature('gloriousDefense', {
    origin: 'subclass',
    grants: { reactions: ['gloriousDefense'], resources: [resource('gloriousDefense')] },
  }),
  ...['shadowyDodge', 'superiorHuntersDefense', 'soulOfVengeance'].map((id) =>
    A.feature(id, { origin: 'subclass', grants: { reactions: [id] } }),
  ),
];
const cover: Modifier[] = [
  { m: 'ac', add: 2 },
  { m: 'rollBonus', on: { roll: 'save', ability: 'dex' }, value: 2 },
];
export const highStatuses = [
  A.status('bulwarkOfForce', { icon: 'bulwark-of-force', modifiers: cover }),
  A.status('smiteOfProtection', { icon: 'smite-of-protection', modifiers: cover }),
  A.status('superiorHuntersDefense', { icon: 'superior-hunters-defense' }),
];
export const highActions = [
  A.action('arcaneCharge', {
    icon: 'arcane-charge',
    tags: ['movement'],
    economy: 'free',
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
  }),
  A.action('bulwarkOfForce', {
    icon: 'bulwark-of-force',
    tags: [],
    economy: 'bonus',
    costs: [{ res: 'bulwarkOfForce', amount: 1 }],
    targeting: {
      type: 'creature',
      range: { ft: 30 },
      distinct: true,
      count: { max: [1, { abilityMod: 'int' }] },
      filter: {
        any: [
          { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          { p: 'relation', a: 'self', b: 'target', is: 'self' },
        ],
      },
    },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'target', status: 'bulwarkOfForce', duration: { minutes: 1 } }] },
  }),
];
export const highReactions = [
  A.reaction('gloriousDefense', {
    icon: 'glorious-defense',
    window: 'afterRoll',
    prompt: 'ask',
    usefulness: 'changesOutcome',
    scope: { observerWithin: { ft: 10 } },
    if: {
      all: [
        { p: 'attack' },
        { p: 'outcome', is: 'hit' },
        { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
        { p: 'distance', a: 'self', b: 'target', cmp: '<=', d: { ft: 10 } },
        {
          any: [
            { p: 'relation', a: 'self', b: 'target', is: 'self' },
            { p: 'relation', a: 'self', b: 'target', is: 'ally' },
          ],
        },
      ],
    },
    cost: [reaction, { res: 'gloriousDefense', amount: 1 }],
    do: [{ e: 'modifyWindow', op: 'addAC', amount: uses('cha') }],
  }),
  A.reaction('soulOfVengeance', {
    icon: 'soul-of-vengeance',
    window: 'afterRoll',
    prompt: 'ask',
    scope: { observerWithin: { ft: 30 } },
    if: { p: 'attack' },
    cost: [reaction],
    do: [{ e: 'attack', with: 'main', target: 'attacker' }],
  }),
  A.reaction('shadowyDodge', {
    icon: 'shadowy-dodge',
    window: 'beforeAttack',
    prompt: 'ask',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [reaction],
    do: [{ e: 'modifyWindow', op: 'disadvantage' }],
  }),
  A.reaction('superiorHuntersDefense', {
    icon: 'superior-hunters-defense',
    window: 'beforeDamage',
    prompt: 'ask',
    scope: 'self',
    if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
    cost: [reaction],
    do: [
      {
        e: 'applyStatus',
        to: 'self',
        status: 'superiorHuntersDefense',
        duration: { until: 'endOfTurn', whose: 'attacker', which: 'current' },
      },
    ],
  }),
];
