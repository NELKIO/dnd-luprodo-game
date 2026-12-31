import type { ActionDef, CreatureTemplate, DamageType, Effect } from '@luprodo/rules';
import { abilities, authoring, ORIGINAL } from '../../src/pack';

const A = authoring('original', ORIGINAL);
const common = ['dash', 'disengage', 'escapeGrapple', 'escapeRestraint', 'search'];
const hurt = (type: DamageType, dice: string): Effect => ({ e: 'damage', type, amount: { dice } });
const push: Effect = { e: 'move', who: 'target', kind: 'push', d: { ft: 15 }, from: 'self' };
const enemy = { p: 'relation', a: 'self', b: 'target', is: 'enemy' } as const;
function combo(id: string, range: number, count: number, ...onHit: Effect[]) {
  const targeting = { type: 'creature', range: { ft: range }, filter: enemy } as const;
  return [
    A.action(id, {
      icon: id === 'astralBlade' ? 'astral-blade' : id === 'glacialAxe' ? 'glacial-axe' : 'obsidian-rend',
      tags: ['attack', 'harmful'],
      economy: 'action',
      targeting,
      resolution: { kind: 'attack', attack: 'meleeWeapon' },
      outcomes: { onHit },
    }),
    A.action(`${id}Combo`, {
      icon: id === 'astralBlade' ? 'astral-blade' : id === 'glacialAxe' ? 'glacial-axe' : 'obsidian-rend',
      tags: ['attack', 'harmful'],
      economy: 'action',
      targeting,
      resolution: { kind: 'auto' },
      outcomes: { always: Array.from({ length: count }, () => ({ e: 'attack', with: id, target: 'target' })) },
    }),
  ];
}
export const eliteActions: ActionDef[] = [
  ...combo('astralBlade', 5, 2, hurt('slashing', '2d6+5'), hurt('necrotic', '2d8')),
  ...combo('glacialAxe', 10, 2, hurt('slashing', '3d12+6')),
  ...combo('obsidianRend', 10, 3, hurt('slashing', '2d8+6'), hurt('fire', '1d8')),
  A.action('giantBoulder', {
    icon: 'giant-boulder',
    tags: ['attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 }, filter: enemy },
    resolution: { kind: 'attack', attack: 'rangedWeapon' },
    outcomes: {
      onHit: [
        { e: 'damage', type: 'bludgeoning', amount: { sum: [{ dice: '4d10' }, { abilityMod: 'str' }] } },
        { e: 'applyStatus', status: 'prone', duration: 'permanent' },
      ],
    },
  }),
  A.action('obsidianBreath', {
    icon: 'obsidian-breath',
    tags: ['harmful'],
    economy: 'action',
    limits: { recharge: [5, 6] },
    targeting: { type: 'area', shape: 'cone', size: { ft: 30 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'dex', dc: 17 },
    outcomes: { onSaveFail: [hurt('fire', '12d6')], onSaveSuccess: 'half' },
  }),
  A.action('tailPush', {
    icon: 'tail-push',
    tags: ['attack', 'harmful'],
    economy: 'free',
    targeting: { type: 'creature', range: { ft: 15 }, filter: enemy },
    resolution: { kind: 'attack', attack: 'meleeWeapon' },
    outcomes: { onHit: [hurt('bludgeoning', '2d8+6'), push] },
  }),
  A.action('wingGust', {
    icon: 'wing-gust',
    tags: ['harmful'],
    economy: 'free',
    targeting: { type: 'area', shape: 'emanation', size: { ft: 15 }, origin: 'self', filter: enemy },
    resolution: { kind: 'save', ability: 'str', dc: 17 },
    outcomes: { onSaveFail: [hurt('bludgeoning', '2d6+6'), push] },
  }),
];
const basic = { kind: 'monster', size: 'medium', speed: { ft: 30 }, reactions: ['opportunityAttack'] } as const;
const saves = (...saves: CreatureTemplate['proficiencies']['saves']) => ({
  saves,
  skills: { perception: 1 as const },
  armor: [],
  weapons: [],
});
export const elites: CreatureTemplate[] = [
  A.creature('astralDreadKnight', {
    ...basic,
    creatureType: 'undead',
    cr: 8,
    xp: 3900,
    abilities: abilities(20, 12, 18, 12, 14, 16),
    ac: { value: 20 },
    hp: { max: 156 },
    immunities: ['poison', 'necrotic'],
    proficiencies: saves('con', 'wis', 'cha'),
    actions: ['astralBladeCombo', 'astralBlade', 'mistyStep', 'banishingSmite', ...common],
    features: ['paladinsSmite'],
    reactions: ['opportunityAttack', 'astralParry'],
    spellcasting: { ability: 'cha' },
    resources: { spellSlot: { current: 3, max: 3, byLevel: [0, 2, 0, 0, 1] } },
    modelKey: 'spellbreaker-knight',
    portrait: 'spellbreaker-knight',
  }),
  A.creature('frostGiantJarlkyn', {
    ...basic,
    size: 'huge',
    creatureType: 'giant',
    speed: { ft: 40 },
    cr: 8,
    xp: 3900,
    abilities: abilities(23, 10, 21, 10, 12, 14),
    ac: { value: 16 },
    hp: { max: 168 },
    immunities: ['cold'],
    proficiencies: saves('str', 'con', 'wis'),
    actions: ['glacialAxeCombo', 'glacialAxe', 'giantBoulder', 'coneOfCold', ...common],
    reactions: ['opportunityAttack'],
    spellcasting: { ability: 'con' },
    resources: { spellSlot: { current: 1, max: 1, byLevel: [0, 0, 0, 0, 1] } },
    modelKey: 'iron-king',
    portrait: 'iron-king',
  }),
  A.creature('eclipseGrandWarlock', {
    ...basic,
    creatureType: 'humanoid',
    cr: 9,
    xp: 5000,
    abilities: abilities(10, 16, 16, 14, 14, 20),
    ac: { value: 16 },
    hp: { max: 142 },
    proficiencies: saves('wis', 'cha', 'con'),
    classes: [{ classId: 'warlock', level: 11 }],
    features: ['agonizingBlast', 'repellingBlast', 'eclipseWard'],
    actions: ['eldritchBlast', 'synapticStatic', 'holdMonster', 'wallOfFire', 'coneOfCold', ...common],
    reactions: ['counterspell', 'hellishRebuke'],
    spellcasting: { ability: 'cha' },
    resources: { spellSlot: { current: 3, max: 3, byLevel: [0, 0, 0, 0, 3] }, hellishRebuke: { current: 1, max: 1 } },
    modelKey: 'dark-archmage',
    portrait: 'dark-archmage',
  }),
  A.creature('youngObsidianDragon', {
    ...basic,
    size: 'large',
    creatureType: 'dragon',
    speed: { ft: 40 },
    cr: 10,
    xp: 5900,
    abilities: abilities(22, 14, 20, 14, 14, 18),
    ac: { value: 18 },
    hp: { max: 184 },
    immunities: ['fire'],
    proficiencies: saves('dex', 'con', 'wis', 'cha'),
    actions: ['obsidianRendCombo', 'obsidianRend', 'obsidianBreath', ...common],
    reactions: ['opportunityAttack'],
    resources: { legendaryActions: { current: 2, max: 2 }, legendaryResistance: { current: 2, max: 2 } },
    modelKey: 'proc:dragonObsidian',
    portrait: 'obsidian-dragon',
  }),
];
