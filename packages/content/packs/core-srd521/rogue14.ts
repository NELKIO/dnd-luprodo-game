import type { ActionDef, ResourceDef, StatusDef } from '@luprodo/rules';
import { A, END_OF_MY_TURN } from './shared';

const STRIKES = [
  ['cunningStrikeDaze', 'cunning-strike-daze'],
  ['cunningStrikeKnockOut', 'cunning-strike-knock-out'],
  ['cunningStrikeObscure', 'cunning-strike-obscure'],
] as const;

/** L13–14 Rogue class features (Subtle Strikes, Devious Strikes) and L13 subclass features. */
export const rogueFeatures = [
  A.feature('subtleStrikes', {
    origin: 'class',
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'by' },
        mode: 'advantage',
        when: { p: 'allyAdjacentTo', who: 'target', within: { ft: 5 }, excludeIncapacitated: true },
      },
    ],
  }),
  A.feature('deviousStrikes', {
    origin: 'class',
    grants: { actions: STRIKES.map(([id]) => id) },
  }),
  A.feature('envenomWeapons', {
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['envenomWeapons'] }],
  }),
  A.feature('psychicVeil', {
    origin: 'subclass',
    grants: { actions: ['psychicVeil'], resources: [{ res: 'psychicVeil', max: 1 }] },
  }),
  A.feature('useMagicDevice', {
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['useMagicDevice', 'ignoreItemRestrictions', 'bonusAttunementSlot'] }],
  }),
  A.feature('versatileTrickster', {
    origin: 'subclass',
    grants: { actions: ['versatileTrickster'] },
  }),
];

export const rogueActions: ActionDef[] = [
  ...STRIKES.map(([id, icon]) =>
    A.action(id, {
      icon,
      tags: [],
      economy: 'free',
      requires: { all: [{ p: 'isOwnTurn', who: 'self' }, { not: { p: 'hasStatus', who: 'self', status: id } }] },
      targeting: { type: 'self' },
      resolution: { kind: 'auto' },
      outcomes: { always: [{ e: 'applyStatus', to: 'self', status: id, duration: END_OF_MY_TURN }] },
    }),
  ),
  A.action('psychicVeil', {
    icon: 'psychic-veil',
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', to: 'self', status: 'psychicVeil', duration: { hours: 1 } }] },
  }),
  A.action('versatileTrickster', {
    icon: 'versatile-trickster',
    tags: [],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 30 }, filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' } },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [{ e: 'applyStatus', to: 'target', status: 'versatileDistracted', duration: END_OF_MY_TURN }],
    },
  }),
];

export const rogueStatuses: StatusDef[] = [
  ...STRIKES.map(([id, icon]) =>
    A.status(id, {
      icon,
      groups: ['cunningStrike'],
      stacking: { key: 'cunningStrike', policy: 'replace' },
      endsOn: [{ event: 'combatEnd' }],
    }),
  ),
  A.status('cunningDaze', {
    icon: 'cunning-strike-daze',
    modifiers: [{ m: 'tag', tags: ['dazedActionCap'] }],
  }),
  A.status('cunningKnockOut', {
    icon: 'cunning-strike-knock-out',
    groups: ['sleep'],
    implies: ['unconscious'],
    endsOn: [
      { event: 'damageTaken' },
      { saveAt: 'endOfTurn', ability: 'con', dc: { formula: 'dexterity', of: 'source' } },
    ],
  }),
  A.status('cunningObscure', {
    icon: 'cunning-strike-obscure',
    implies: ['blinded'],
  }),
  A.status('psychicVeil', {
    icon: 'psychic-veil',
    groups: ['magical'],
    implies: ['invisible'],
    triggers: [{ on: 'damageDealt', as: 'actor', do: [{ e: 'removeStatus', from: 'self', status: 'psychicVeil' }] }],
  }),
  A.status('versatileDistracted', {
    icon: 'versatile-trickster',
    groups: ['magical'],
    modifiers: [
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'against' },
        mode: 'advantage',
        when: { p: 'relation', a: 'attacker', b: 'source', is: 'self' },
      },
    ],
  }),
];

export const rogueResources: ResourceDef[] = [
  A.resource('psychicVeil', { max: 1, recharge: 'longRest', ui: { panel: true } }),
];
