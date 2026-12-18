import type {
  ClassDef,
  ContentBundle,
  Creature,
  CreatureTemplate,
  EquipSlot,
  FeatureDef,
  GameState,
  ItemDef,
  StatusDef,
  StatusInstance,
} from '../../src';
import { createRng, DEFAULT_HOUSE_RULES, emptyContentBundle } from '../../src';

const prov = { source: 'test', license: 'project' } as const;

function status(id: string, def: Omit<StatusDef, 'id' | 'name' | 'description' | 'source' | 'license'>): StatusDef {
  return { id, name: `test.status.${id}.name`, description: `test.status.${id}.desc`, ...prov, ...def };
}

function item(id: string, def: Omit<ItemDef, 'id' | 'name' | 'description' | 'source' | 'license'>): ItemDef {
  return { id, name: `test.item.${id}.name`, description: `test.item.${id}.desc`, ...prov, ...def };
}

function feature(id: string, def: Omit<FeatureDef, 'id' | 'name' | 'description' | 'source' | 'license'>): FeatureDef {
  return { id, name: `test.feature.${id}.name`, description: `test.feature.${id}.desc`, ...prov, ...def };
}

const statuses: StatusDef[] = [
  status('bless', {
    modifiers: [
      { m: 'rollBonus', on: { roll: 'attack', side: 'by' }, value: { dice: '1d4' } },
      { m: 'rollBonus', on: { roll: 'save' }, value: { dice: '1d4' } },
    ],
  }),
  status('incapacitated', {
    groups: ['condition'],
    modifiers: [
      { m: 'block', what: 'actions' },
      { m: 'rollMode', on: { roll: 'initiative' }, mode: 'disadvantage' },
    ],
  }),
  status('paralyzed', {
    groups: ['condition'],
    implies: ['incapacitated'],
    modifiers: [
      { m: 'autoResult', on: { roll: 'save', ability: 'str' }, result: 'fail' },
      { m: 'autoResult', on: { roll: 'save', ability: 'dex' }, result: 'fail' },
      { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage' },
      { m: 'speed', set: 0 },
      { m: 'critOnHit', against: 'self', within: { ft: 5 } },
    ],
  }),
  status('poisoned', {
    groups: ['condition'],
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' },
      { m: 'rollMode', on: { roll: 'check' }, mode: 'disadvantage' },
    ],
  }),
  status('exhaustion', {
    groups: ['condition'],
    levels: { max: 6 },
    modifiers: [
      { m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true },
      { m: 'speed', add: { ft: -5 }, perLevel: true },
    ],
  }),
  status('test.adv', { modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'advantage' }] }),
  status('test.dis', { modifiers: [{ m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' }] }),
  status('test.stacky', {
    stacking: { policy: 'stackInstances' },
    modifiers: [{ m: 'rollBonus', on: { roll: 'check' }, value: 1 }],
  }),
  status('test.haste', { modifiers: [{ m: 'speed', multiply: 2 }] }),
];

const features: FeatureDef[] = [
  feature('test.improvedCritical', { origin: 'subclass', modifiers: [{ m: 'critRange', min: 19 }] }),
  feature('test.defense', { origin: 'feat', modifiers: [{ m: 'ac', add: 1 }] }),
  feature('test.unarmoredDefense', {
    origin: 'class',
    modifiers: [{ m: 'ac', formula: { base: 10, abilities: ['dex', 'con'] } }],
  }),
];

const items: ItemDef[] = [
  item('chainMail', {
    kind: 'armor',
    slots: ['body'],
    armor: { category: 'heavy', base: 16, strReq: 13, stealthDisadvantage: true },
  }),
  item('plate', { kind: 'armor', slots: ['body'], armor: { category: 'heavy', base: 18, strReq: 15 } }),
  item('leather', { kind: 'armor', slots: ['body'], armor: { category: 'light', base: 11 } }),
  item('splintNoDex', { kind: 'armor', slots: ['body'], armor: { category: 'heavy', base: 17, maxDex: 0 } }),
  item('chainShirt', { kind: 'armor', slots: ['body'], armor: { category: 'medium', base: 13 } }),
  item('shield', { kind: 'shield', slots: ['offHand'], shield: { bonus: 2 } }),
  item('longsword', {
    kind: 'weapon',
    slots: ['mainHand', 'offHand'],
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
  item('rapier', {
    kind: 'weapon',
    slots: ['mainHand', 'offHand'],
    weapon: {
      kind: 'rapier',
      category: 'martial',
      range: 'melee',
      damage: '1d8',
      damageType: 'piercing',
      properties: ['finesse'],
      mastery: 'vex',
    },
  }),
  item('shortbow', {
    kind: 'weapon',
    slots: ['ranged'],
    weapon: {
      kind: 'shortbow',
      category: 'simple',
      range: 'ranged',
      damage: '1d6',
      damageType: 'piercing',
      properties: ['ammunition', 'twoHanded'],
      rangeNormal: { ft: 80 },
      rangeLong: { ft: 320 },
      mastery: 'vex',
    },
  }),
  item('ringOfProtection', {
    kind: 'wondrous',
    slots: ['ring1', 'ring2'],
    modifiers: [
      { m: 'ac', add: 1 },
      { m: 'rollBonus', on: { roll: 'save' }, value: 1 },
    ],
  }),
  item('gauntletsOfPower', {
    kind: 'wondrous',
    slots: ['hands'],
    modifiers: [{ m: 'ability', ability: 'str', setMin: 19 }],
  }),
  item('amuletOfHealth', {
    kind: 'wondrous',
    slots: ['neck'],
    modifiers: [{ m: 'ability', ability: 'con', add: 2, max: 20 }],
  }),
];

const classes: ClassDef[] = [
  {
    id: 'fighter',
    name: 'test.class.fighter.name',
    description: 'test.class.fighter.desc',
    ...prov,
    hitDie: 10,
    primary: ['str', 'dex'],
    saves: ['str', 'con'],
    proficiencies: {
      armor: ['light', 'medium', 'heavy', 'shield'],
      weapons: ['simple', 'martial'],
      skills: { choose: 2, from: 'fighterSkills' },
    },
    subclassLevel: 3,
    levels: [
      { level: 1, grants: [{ modifier: { m: 'tag', tags: ['test.level1'] } }] },
      { level: 5, grants: [{ modifier: { m: 'tag', tags: ['test.level5'] } }] },
    ],
  },
  {
    id: 'wizard',
    name: 'test.class.wizard.name',
    description: 'test.class.wizard.desc',
    ...prov,
    hitDie: 6,
    primary: ['int'],
    saves: ['int', 'wis'],
    proficiencies: { armor: [], weapons: ['simple'], skills: { choose: 2, from: 'wizardSkills' } },
    spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
    subclassLevel: 3,
    levels: [],
  },
];

const templates: CreatureTemplate[] = [
  {
    id: 'test.humanoid',
    name: 'test.creature.humanoid.name',
    ...prov,
    kind: 'character',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    speed: { ft: 30 },
    hp: { max: 20 },
    proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    modelKey: 'test',
  },
  {
    id: 'test.bandit',
    name: 'test.creature.bandit.name',
    ...prov,
    kind: 'monster',
    size: 'medium',
    creatureType: 'humanoid',
    abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
    speed: { ft: 30 },
    ac: { value: 12, note: 'test.creature.bandit.acNote' },
    hp: { max: 11, dice: '2d8+2' },
    cr: 0.125,
    proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: [] },
    modelKey: 'bandit',
  },
  {
    id: 'test.wolf',
    name: 'test.creature.wolf.name',
    ...prov,
    kind: 'monster',
    size: 'medium',
    creatureType: 'beast',
    abilities: { str: 14, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
    speed: { ft: 40 },
    hp: { max: 11, dice: '2d8+2' },
    cr: 0.25,
    proficiencies: { saves: [], skills: { perception: 1 }, weapons: [], armor: [] },
    modelKey: 'wolf',
  },
];

function byId<T extends { id: string }>(list: T[]): Record<string, T> {
  return Object.fromEntries(list.map((x) => [x.id, x]));
}

export function makeContent(): ContentBundle {
  return {
    ...emptyContentBundle(),
    statuses: byId(statuses),
    features: byId(features),
    items: byId(items),
    classes: byId(classes),
    creatures: byId(templates),
  };
}

export function makeCreature(id: string, overrides: Partial<Creature> = {}): Creature {
  return {
    id,
    templateId: 'test.humanoid',
    name: { text: id },
    faction: 'party',
    controller: 'p1',
    pos: { x: 0, y: 0, z: 0 },
    facing: 0,
    size: 'medium',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    classes: [{ classId: 'fighter', level: 3 }],
    hp: { current: 20, max: 20, temp: 0 },
    resources: {},
    statuses: [],
    features: [],
    actions: [],
    reactions: [],
    proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: 'test',
    ...overrides,
  };
}

export function makeState(creatures: Creature[], seed = 'fixture'): GameState {
  return {
    version: 1,
    rng: createRng(seed),
    seq: 0,
    mode: 'combat',
    houseRules: { ...DEFAULT_HOUSE_RULES, nat20AutoSuccessChecks: false },
    mapId: 'test',
    props: {},
    hazards: [],
    entities: Object.fromEntries(creatures.map((c) => [c.id, c])),
    party: { members: creatures.map((c) => c.id), leader: creatures[0]?.id ?? '', groups: [] },
    items: {},
    flags: {},
    xp: 0,
  };
}

/** Экипирует новый экземпляр предмета `defId` в слот `slot` существа `who`. */
export function equip(state: GameState, who: string, slot: EquipSlot, defId: string): void {
  const creature = state.entities[who];
  if (!creature) throw new Error(`no creature ${who}`);
  const itemId = `${who}.${slot}.${defId}`;
  state.items[itemId] = { id: itemId, defId };
  creature.equipment[slot] = itemId;
}

let instanceCounter = 0;
/** Накладывает экземпляр статуса без логики A2 (только для тестов модификаторов). */
export function addStatus(state: GameState, who: string, statusId: string, extra: Partial<StatusInstance> = {}): void {
  const creature = state.entities[who];
  if (!creature) throw new Error(`no creature ${who}`);
  instanceCounter += 1;
  creature.statuses.push({
    id: `si${instanceCounter}`,
    statusId,
    sourceId: who,
    appliedSeq: state.seq,
    duration: { rounds: 10 },
    ...extra,
  });
}
