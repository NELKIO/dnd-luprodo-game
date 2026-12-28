import type { ActionDef, Condition } from '@luprodo/rules';
import { abilities, authoring, XPHB } from '../../src/pack';
import { ninthSpells } from '../core-srd521/ninth';

const A = authoring('extended-2024', XPHB);
const friendly: Condition = {
  any: [
    { p: 'relation', a: 'self', b: 'target', is: 'ally' },
    { p: 'relation', a: 'self', b: 'target', is: 'self' },
  ],
};
// The public pack already owns Blade of Disaster and the storm giant's attack.
// Derive the selectable forms from the same profiles as their creature previews.
const forms = [
  {
    id: 'polyAdultGoldDragon',
    form: 'adultGoldDragon',
    creatureType: 'dragon',
    modelKey: 'proc:adultCrimsonDragon',
    size: 'huge',
    cr: 17,
    hp: 256,
    ac: 19,
    speed: 12,
    abilities: abilities(27, 14, 25, 16, 15, 24),
    multiattack: 3,
    action: 'goldDragonRend',
  },
  {
    id: 'polyIronGolem',
    form: 'ironGolem',
    creatureType: 'construct',
    modelKey: 'proc:titanIronGolem',
    size: 'large',
    cr: 16,
    hp: 210,
    ac: 20,
    speed: 9,
    abilities: abilities(24, 9, 20, 3, 11, 1),
    multiattack: 2,
    action: 'ironGolemSlam',
  },
  {
    id: 'polyStormGiant',
    form: 'stormGiant',
    creatureType: 'giant',
    modelKey: 'proc:stormTempestGiant',
    size: 'huge',
    cr: 13,
    hp: 230,
    ac: 16,
    speed: 15,
    abilities: abilities(29, 14, 20, 16, 20, 18),
    multiattack: 2,
    action: 'stormSword',
  },
] as const;
export const polyCreatures = forms.map((f) =>
  A.creature(f.id, {
    kind: 'monster',
    creatureType: f.creatureType,
    size: f.size,
    cr: f.cr,
    abilities: f.abilities,
    hp: { max: f.hp },
    ac: { value: f.ac },
    speed: { m: f.speed },
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    actions: [f.action, 'escapeGrapple'],
    features: f.multiattack === 3 ? ['extraAttack', 'twoExtraAttacks'] : ['extraAttack'],
    modelKey: f.modelKey,
  }),
);
export const polyActions: ActionDef[] = ['goldDragonRend', 'ironGolemSlam'].map((id, i) =>
  A.action(id, {
    icon: i ? 'titan-slam' : 'crimson-rend',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { m: 3 }, filter: { p: 'relation', a: 'self', b: 'target', is: 'enemy' } },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: {
      onHit: [
        {
          e: 'damage',
          type: i ? 'bludgeoning' : 'slashing',
          amount: { sum: [{ dice: i ? '3d10' : '2d10' }, { abilityMod: 'str' }] },
        },
        ...(!i ? [{ e: 'damage', type: 'fire', amount: { dice: '2d6' } } as const] : []),
      ],
    },
  }),
);
const original = ninthSpells.find((s) => s.id === 'truePolymorph')?.variants ?? [];
export const polyVariants = [
  ...original,
  ...forms
    .filter((f) => !original.some((v) => v.id === f.form))
    .map((f) =>
      A.variant('truePolymorph', f.form, {
        tags: ['spell'],
        targeting: { type: 'creature', range: { m: 9 }, filter: friendly },
        resolution: { kind: 'auto' },
        outcomes: {
          always: [
            {
              e: 'applyStatus',
              status: 'polymorph',
              duration: 'concentration',
              params: {
                form: f.form,
                cr: f.cr,
                size: f.size,
                tempHp: f.hp,
                ac: f.ac,
                speedFt: f.speed / 0.3,
                ...f.abilities,
                multiattack: f.multiattack,
                action: f.action,
              },
            },
          ],
        },
      }),
    ),
];
