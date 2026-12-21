import type { BackgroundDef, ListDef } from '@luprodo/rules';
import { authoring, type WithProvenance, XPHB } from '../../src/pack';

const A = authoring('extended-2024', XPHB);

// Only inventory-backed pieces of a kit go into its list. Tool proficiency is independent of inventory.
type Background = Pick<BackgroundDef, 'abilities' | 'skills' | 'tool' | 'originFeat'> & { id: string; kit: string[] };
const choices: Background[] = [
  {
    id: 'acolyte',
    abilities: ['int', 'wis', 'cha'],
    skills: ['insight', 'religion'],
    tool: 'calligrapherSupplies',
    originFeat: 'magicInitiateCleric',
    kit: ['holySymbol'],
  },
  {
    id: 'artisan',
    abilities: ['str', 'dex', 'int'],
    skills: ['investigation', 'persuasion'],
    tool: 'artisansTools',
    originFeat: 'crafter',
    kit: [],
  },
  {
    id: 'charlatan',
    abilities: ['dex', 'con', 'cha'],
    skills: ['deception', 'sleightOfHand'],
    tool: 'forgeryKit',
    originFeat: 'skilled',
    kit: [],
  },
  {
    id: 'entertainer',
    abilities: ['str', 'dex', 'cha'],
    skills: ['acrobatics', 'performance'],
    tool: 'musicalInstrument',
    originFeat: 'musician',
    kit: [],
  },
  {
    id: 'farmer',
    abilities: ['str', 'con', 'wis'],
    skills: ['animalHandling', 'nature'],
    tool: 'carpentersTools',
    originFeat: 'tough',
    kit: [],
  },
  {
    id: 'guard',
    abilities: ['str', 'int', 'wis'],
    skills: ['athletics', 'perception'],
    tool: 'gamingSet',
    originFeat: 'alert',
    kit: ['spear', 'lightCrossbow', 'bolts'],
  },
  {
    id: 'guide',
    abilities: ['dex', 'con', 'wis'],
    skills: ['stealth', 'survival'],
    tool: 'cartographersTools',
    originFeat: 'magicInitiateDruid',
    kit: ['shortbow', 'arrows'],
  },
  {
    id: 'hermit',
    abilities: ['con', 'wis', 'cha'],
    skills: ['medicine', 'religion'],
    tool: 'herbalismKit',
    originFeat: 'healer',
    kit: ['quarterstaff'],
  },
  {
    id: 'merchant',
    abilities: ['con', 'int', 'cha'],
    skills: ['animalHandling', 'persuasion'],
    tool: 'navigatorsTools',
    originFeat: 'lucky',
    kit: [],
  },
  {
    id: 'scribe',
    abilities: ['dex', 'int', 'wis'],
    skills: ['investigation', 'perception'],
    tool: 'calligrapherSupplies',
    originFeat: 'skilled',
    kit: [],
  },
  {
    id: 'soldier',
    abilities: ['str', 'dex', 'con'],
    skills: ['athletics', 'intimidation'],
    tool: 'gamingSet',
    originFeat: 'savageAttacker',
    kit: ['spear', 'shortbow', 'arrows'],
  },
  {
    id: 'wayfarer',
    abilities: ['dex', 'wis', 'cha'],
    skills: ['insight', 'stealth'],
    tool: 'thievesTools',
    originFeat: 'lucky',
    kit: ['dagger', 'dagger', 'thievesTools'],
  },
];

export const backgrounds: BackgroundDef[] = choices.map(({ id, kit: _kit, ...body }) =>
  A.background(id, { ...body, equipment: { packages: [`${id}Kit`], orGold: 50 } }),
);
export const backgroundLists: WithProvenance<ListDef>[] = choices.map(({ id, kit }) => A.list(`${id}Kit`, kit));
