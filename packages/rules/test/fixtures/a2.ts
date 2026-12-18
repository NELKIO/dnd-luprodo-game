/**
 * Контент для тестов A2 (условия, эффекты, статусы, концентрация) поверх базовой фикстуры A1.
 */
import type { ConditionDef, ContentBundle, FeatureDef, GameEvent, GameState, HazardDef, StatusDef } from '../../src';
import { makeContent } from './basic';

const prov = { source: 'test', license: 'project' } as const;

function status(id: string, def: Omit<StatusDef, 'id' | 'name' | 'description' | 'source' | 'license'>): StatusDef {
  return { id, name: `test.status.${id}.name`, description: `test.status.${id}.desc`, ...prov, ...def };
}

function feature(id: string, def: Omit<FeatureDef, 'id' | 'name' | 'description' | 'source' | 'license'>): FeatureDef {
  return { id, name: `test.feature.${id}.name`, description: `test.feature.${id}.desc`, ...prov, ...def };
}

function hazard(id: string, def: Omit<HazardDef, 'id' | 'name' | 'description' | 'source' | 'license'>): HazardDef {
  return { id, name: `test.hazard.${id}.name`, description: `test.hazard.${id}.desc`, ...prov, ...def };
}

const statuses: StatusDef[] = [
  // Prone 2024: свои атаки — с помехой; атаки по цели в 5 фт — с преимуществом, дальше — с помехой.
  status('prone', {
    groups: ['condition'],
    modifiers: [
      { m: 'rollMode', on: { roll: 'attack', side: 'by' }, mode: 'disadvantage' },
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'against' },
        mode: 'advantage',
        when: { p: 'distance', a: 'attacker', b: 'self', cmp: '<=', d: { ft: 5 } },
      },
      {
        m: 'rollMode',
        on: { roll: 'attack', side: 'against' },
        mode: 'disadvantage',
        when: { p: 'distance', a: 'attacker', b: 'self', cmp: '>', d: { ft: 5 } },
      },
    ],
  }),
  status('unconscious', {
    groups: ['condition'],
    implies: ['incapacitated', 'prone'],
    modifiers: [
      { m: 'autoResult', on: { roll: 'save', ability: 'str' }, result: 'fail' },
      { m: 'autoResult', on: { roll: 'save', ability: 'dex' }, result: 'fail' },
      { m: 'speed', set: 0 },
    ],
  }),
  status('blinded', { groups: ['condition'] }),
  status('invisible', { groups: ['condition'] }),
  status('test.plain', {}),
  status('test.refresh', { stacking: { policy: 'refresh' } }),
  status('test.replace', { stacking: { policy: 'replace' } }),
  status('test.ignore', { stacking: { policy: 'ignore' } }),
  status('test.stackDuration', { stacking: { policy: 'stackDuration' } }),
  status('test.keyA', { stacking: { key: 'test.shared', policy: 'replace' } }),
  status('test.keyB', { stacking: { key: 'test.shared', policy: 'replace' } }),
  status('test.levels', { levels: { max: 3, onMax: [{ e: 'setFlag', flag: 'test.maxed', value: true }] } }),
  // Hold Person-подобные: спасбросок Мудрости в конце хода цели; Сл 1 — всегда успех, Сл 30 — всегда провал.
  status('test.holdEasy', {
    groups: ['condition', 'magical'],
    implies: ['incapacitated'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: 1 }],
  }),
  status('test.holdHard', {
    groups: ['condition', 'magical'],
    implies: ['incapacitated'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: 30 }],
  }),
  status('test.holdSpell', {
    groups: ['magical'],
    endsOn: [{ saveAt: 'endOfTurn', ability: 'wis', dc: { spellSave: 'source' } }],
  }),
  status('test.burning', {
    triggers: [{ on: 'turnStart', do: [{ e: 'damage', to: 'self', amount: 3, type: 'fire' }] }],
  }),
  status('test.marked', {
    triggers: [
      { on: 'statusApplied', do: [{ e: 'setFlag', flag: 'test.applied', value: true }] },
      { on: 'statusRemoved', do: [{ e: 'setFlag', flag: 'test.removed', value: true }] },
    ],
  }),
  status('test.sleep', { endsOn: [{ event: 'damageTaken' }] }),
  status('test.endsOnTurnEnd', { endsOn: [{ event: 'turnEnd' }] }),
  status('test.charm', { groups: ['charm'] }),
];

const features: FeatureDef[] = [
  feature('test.fireResist', { origin: 'species', modifiers: [{ m: 'resistance', types: ['fire'], level: 'resist' }] }),
  feature('test.fireImmune', { origin: 'monster', modifiers: [{ m: 'resistance', types: ['fire'], level: 'immune' }] }),
  feature('test.fireVuln', {
    origin: 'monster',
    modifiers: [{ m: 'resistance', types: ['fire'], level: 'vulnerable' }],
  }),
  feature('test.resistAll', { origin: 'monster', modifiers: [{ m: 'resistance', types: 'all', level: 'resist' }] }),
  feature('test.critWeapon', {
    origin: 'subclass',
    modifiers: [{ m: 'critRange', min: 19, when: { p: 'attack', via: 'weapon' } }],
  }),
  feature('test.whenTarget', {
    origin: 'feat',
    modifiers: [
      {
        m: 'rollBonus',
        on: { roll: 'attack', side: 'by' },
        value: 1,
        when: { p: 'hasStatus', who: 'target', status: 'test.plain' },
      },
    ],
  }),
  feature('test.immuneCharm', {
    origin: 'species',
    modifiers: [{ m: 'conditionImmunity', conditions: [{ group: 'charm' }] }],
  }),
  feature('test.immuneProne', { origin: 'monster', modifiers: [{ m: 'conditionImmunity', conditions: ['prone'] }] }),
  feature('test.blindsight', {
    origin: 'monster',
    modifiers: [{ m: 'sense', sense: 'blindsight', range: { ft: 10 } }],
  }),
  feature('test.tagged', { origin: 'species', modifiers: [{ m: 'tag', tags: ['test.fey'] }] }),
  feature('test.noReactions', { origin: 'monster', modifiers: [{ m: 'block', what: 'reactions' }] }),
];

const hazards: HazardDef[] = [
  hazard('test.grease', { layer: 'ground', difficultTerrain: true, transforms: { ignite: 'test.fire' } }),
  hazard('test.fire', { layer: 'ground', transforms: { douse: null } }),
  hazard('test.fog', { layer: 'cloud' }),
];

const conditionDefs: ConditionDef[] = [
  { id: 'test.bloodied', cond: { p: 'hp', who: 'self', cmp: '<=', value: { percent: 50 } } },
  { id: 'test.loopA', cond: { ref: 'test.loopB' } },
  { id: 'test.loopB', cond: { ref: 'test.loopA' } },
];

function byId<T extends { id: string }>(list: T[]): Record<string, T> {
  return Object.fromEntries(list.map((x) => [x.id, x]));
}

export function makeA2Content(): ContentBundle {
  const base = makeContent();
  return {
    ...base,
    statuses: { ...base.statuses, ...byId(statuses) },
    features: { ...base.features, ...byId(features) },
    hazards: { ...base.hazards, ...byId(hazards) },
    conditionDefs: { ...base.conditionDefs, ...byId(conditionDefs) },
  };
}

/** События указанного вида. */
export function eventsOf<T extends GameEvent['t']>(out: GameEvent[], t: T): Extract<GameEvent, { t: T }>[] {
  return out.filter((e): e is Extract<GameEvent, { t: T }> => e.t === t);
}

export function creature(state: GameState, id: string) {
  const c = state.entities[id];
  if (!c) throw new Error(`no creature ${id}`);
  return c;
}
