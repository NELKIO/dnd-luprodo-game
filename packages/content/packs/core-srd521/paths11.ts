import type { ResourceDef, StatusDef } from '@luprodo/rules';
import { A, END_OF_MY_TURN } from './shared';

/** L11 Monk (Open Hand), Ranger (Hunter), and marker feature for Paladin (Radiant Strikes). */
export const pathFeatures = [
  A.feature('fleetStep', {
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['fleetStep'] }],
  }),
  A.feature('superiorHuntersPrey', {
    origin: 'subclass',
    modifiers: [{ m: 'tag', tags: ['superiorHuntersPrey'] }],
  }),
  A.feature('radiantStrikes', {
    origin: 'class',
    modifiers: [{ m: 'tag', tags: ['radiantStrikes'] }],
  }),
];

export const pathActions = [
  A.action('fleetStep', {
    icon: 'fleet-step',
    tags: ['movement'],
    economy: 'free',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {
      always: [
        { e: 'applyStatus', to: 'self', status: 'dashing', duration: END_OF_MY_TURN },
        { e: 'applyStatus', to: 'self', status: 'disengaged', duration: END_OF_MY_TURN },
      ],
    },
  }),
];

export const pathStatuses: StatusDef[] = [];

export const pathResources: ResourceDef[] = [];
