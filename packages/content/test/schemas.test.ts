import { describe, expect, it } from 'vitest';
import {
  ActionDefSchema,
  ActionExtensionSchema,
  AuraDefSchema,
  ConditionSchema,
  CreatureTemplateSchema,
  DistanceSchema,
  EffectSchema,
  FeatureDefSchema,
  HouseRuleDefSchema,
  MapDefRecordSchema,
  ModifierSchema,
  RECORD_SCHEMAS,
  ScenarioDefRecordSchema,
  SECTIONS,
  StatusDefSchema,
  trialCourtyard,
  ValueExprSchema,
} from '../src';

const PROV = { source: 'SRD5.2.1', license: 'CC-BY-4.0' } as const;

const fireBolt = {
  ...PROV,
  id: 'fireBolt',
  name: 'content.core-srd521.action.fireBolt.name',
  description: 'content.core-srd521.action.fireBolt.desc',
  tags: ['spell', 'cantrip', 'attack', 'harmful'],
  economy: 'action',
  targeting: { type: 'creature', range: { ft: 120 } },
  resolution: { kind: 'attack', attack: 'rangedSpell' },
  outcomes: { onHit: [{ e: 'damage', amount: { dice: '1d10' }, type: 'fire' }] },
  spell: {
    level: 0,
    school: 'evocation',
    components: ['V', 'S'],
    duration: 'instant',
    cantripScaling: { at: [5, 11, 17], damageDice: '1d10' },
  },
};

describe('схемы записей', () => {
  it('для каждого раздела бандла есть схема', () => {
    expect(Object.keys(RECORD_SCHEMAS).sort()).toEqual([...SECTIONS].sort());
  });

  it('ActionDef: корректная запись проходит, лишнее поле и чужой enum — нет', () => {
    expect(ActionDefSchema.safeParse(fireBolt).success).toBe(true);
    expect(ActionDefSchema.safeParse({ ...fireBolt, range: 5 }).success).toBe(false);
    expect(ActionDefSchema.safeParse({ ...fireBolt, economy: 'swift' }).success).toBe(false);
    expect(ActionDefSchema.safeParse({ ...fireBolt, tags: ['ritual'] }).success).toBe(false);
  });

  it('масштабирование заговора — ровно 5/11/17', () => {
    const bad = { ...fireBolt, spell: { ...fireBolt.spell, cantripScaling: { at: [5, 10, 17], damageDice: '1d10' } } };
    expect(ActionDefSchema.safeParse(bad).success).toBe(false);
  });

  it('source и license обязательны, лицензия из перечня', () => {
    const { source: _s, ...noSource } = fireBolt;
    expect(ActionDefSchema.safeParse(noSource).success).toBe(false);
    expect(ActionDefSchema.safeParse({ ...fireBolt, license: 'MIT' }).success).toBe(false);
    expect(ActionDefSchema.safeParse({ ...fireBolt, source: '' }).success).toBe(false);
  });

  it('ActionExtension: достаточно id, имени, описания, происхождения и extends', () => {
    const ext = {
      ...PROV,
      id: 'shoveBonus',
      name: 'k.name',
      description: 'k.desc',
      extends: 'shove',
      economy: 'bonus',
    };
    expect(ActionExtensionSchema.safeParse(ext).success).toBe(true);
    const { extends: _e, ...noBase } = ext;
    expect(ActionExtensionSchema.safeParse(noBase).success).toBe(false);
  });

  it('A6-дополнения: abilityCheck, save.orAbility, once, extraDamage', () => {
    const hide = {
      ...fireBolt,
      spell: undefined,
      tags: [],
      resolution: { kind: 'abilityCheck', ability: 'dex', skill: 'stealth', dc: 15 },
      outcomes: { once: [], onCheckSuccess: [{ e: 'applyStatus', to: 'self', status: 'hidden' }] },
    };
    expect(ActionDefSchema.safeParse(hide).success).toBe(true);
    const shove = {
      ...hide,
      resolution: { kind: 'save', ability: 'str', orAbility: 'dex', dc: { formula: 'weaponMastery' } },
    };
    expect(ActionDefSchema.safeParse(shove).success).toBe(true);
    expect(
      EffectSchema.safeParse({
        e: 'attack',
        with: 'main',
        target: 'attacker',
        extraDamage: { resourceDie: 'superiorityDice' },
      }).success,
    ).toBe(true);
  });
});

describe('рекурсивные выражения', () => {
  it('ValueExpr, Condition и Effect вкладываются', () => {
    expect(ValueExprSchema.safeParse({ sum: [{ dice: '2d4' }, { max: [1, { abilityMod: 'wis' }] }] }).success).toBe(
      true,
    );
    expect(ValueExprSchema.safeParse({ dice: 3 }).success).toBe(false);
    expect(
      ConditionSchema.safeParse({ all: [{ not: { p: 'rollHad', mode: 'disadvantage' } }, { ref: 'bloodied' }] })
        .success,
    ).toBe(true);
    expect(ConditionSchema.safeParse({ p: 'teleporting', who: 'self' }).success).toBe(false);
    expect(
      EffectSchema.safeParse({
        e: 'if',
        cond: { p: 'hp', who: 'target', cmp: '<', value: { percent: 100 } },
        // biome-ignore lint/suspicious/noThenProperty: поле схемы эффектов (документ 11 §5)
        then: [{ e: 'damage', amount: { dice: '1d12' }, type: 'necrotic' }],
        else: [{ e: 'save', who: 'target', ability: 'wis', dc: { spellSave: 'self' }, onFail: [] }],
      }).success,
    ).toBe(true);
    expect(EffectSchema.safeParse({ e: 'explode' }).success).toBe(false);
  });

  it('Distance: метры или футы, конечные числа', () => {
    expect(DistanceSchema.safeParse({ ft: 30 }).success).toBe(true);
    expect(DistanceSchema.safeParse({ m: 9 }).success).toBe(true);
    expect(DistanceSchema.safeParse({ ft: '30' }).success).toBe(false);
    expect(DistanceSchema.safeParse({ m: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(DistanceSchema.safeParse({ ft: 30, m: 9 }).success).toBe(false);
  });

  it('Modifier: when и perLevel поверх тела', () => {
    expect(
      ModifierSchema.safeParse({ m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true }).success,
    ).toBe(true);
    expect(ModifierSchema.safeParse({ m: 'ac', add: 1, when: { p: 'armor', who: 'self', is: 'none' } }).success).toBe(
      true,
    );
    expect(ModifierSchema.safeParse({ m: 'speed', add: 10 }).success).toBe(false);
  });
});

describe('мир', () => {
  it('статус Exhaustion с уровнями', () => {
    const ex = {
      ...PROV,
      id: 'exhaustion',
      name: 'n',
      description: 'd',
      levels: { max: 6 },
      modifiers: [{ m: 'speed', add: { ft: -5 }, perLevel: true }],
    };
    expect(StatusDefSchema.safeParse(ex).success).toBe(true);
  });

  it('A4-дополнения: endsOn.as и эффект kill (Exhaustion 6)', () => {
    const st = {
      ...PROV,
      id: 'vexed',
      name: 'n',
      description: 'd',
      levels: { max: 6, onMax: [{ e: 'kill', who: 'self' }] },
      endsOn: [{ event: 'attackRolled', as: 'target', if: { p: 'relation', a: 'attacker', b: 'source', is: 'self' } }],
    };
    expect(StatusDefSchema.safeParse(st).success).toBe(true);
    expect(StatusDefSchema.safeParse({ ...st, endsOn: [{ event: 'attackRolled', as: 'observer' }] }).success).toBe(
      false,
    );
    expect(EffectSchema.safeParse({ e: 'kill' }).success).toBe(true);
    expect(EffectSchema.safeParse({ e: 'kill', who: 'nobody' }).success).toBe(false);
  });

  it('шаблон существа: навыки 1|2, известные слоты', () => {
    const wolf = {
      ...PROV,
      id: 'wolf',
      name: 'n',
      kind: 'monster',
      size: 'medium',
      creatureType: 'beast',
      abilities: { str: 14, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
      speed: { ft: 40 },
      hp: { max: 11, dice: '2d8+2' },
      proficiencies: { saves: [], skills: { perception: 2 }, weapons: [], armor: [] },
      modelKey: 'wolf',
    };
    expect(CreatureTemplateSchema.safeParse(wolf).success).toBe(true);
    expect(
      CreatureTemplateSchema.safeParse({ ...wolf, proficiencies: { ...wolf.proficiencies, skills: { perception: 3 } } })
        .success,
    ).toBe(false);
    expect(CreatureTemplateSchema.safeParse({ ...wolf, equipment: { tail: 'x' } }).success).toBe(false);
  });

  it('карта B0 проходит схему записи карты', () => {
    expect(MapDefRecordSchema.safeParse({ ...trialCourtyard, source: 'original', license: 'project' }).success).toBe(
      true,
    );
    expect(MapDefRecordSchema.safeParse(trialCourtyard).success).toBe(false);
  });

  it('сценарий: зоны-триггеры и частичные домашние правила', () => {
    const sc = {
      source: 'original',
      license: 'project',
      id: 's',
      mapId: 'm',
      party: [{ templateId: 'a', spawnId: 'a', controller: 'p1' }],
      npcs: [],
      encounters: { full: { spawnIds: ['x'] } },
      dialogues: [],
      zoneTriggers: [{ zone: 'z', dialogue: 'd', once: true }],
      houseRules: { karmicDice: true },
    };
    expect(ScenarioDefRecordSchema.safeParse(sc).success).toBe(true);
    expect(ScenarioDefRecordSchema.safeParse({ ...sc, houseRules: { flying: true } }).success).toBe(false);
  });

  it('домашнее правило: id — флаг HouseRules', () => {
    const h = { source: 'original', license: 'project', id: 'karmicDice', name: 'n', description: 'd', default: false };
    expect(HouseRuleDefSchema.safeParse(h).success).toBe(true);
    expect(HouseRuleDefSchema.safeParse({ ...h, id: 'flying' }).success).toBe(false);
  });

  it('Levels 6-8 schema extensions: AuraDef, minRoll, ability.set, line/move hazards, fromResource, belowSlot, spellSchool, summonScaling, ValueExpr slotLevel/resource', () => {
    const aura = {
      id: 'auraOfProtection',
      radius: { ft: 10 },
      affects: 'allies',
      includeSelf: true,
      requiresConscious: true,
      modifiers: [
        {
          m: 'rollBonus',
          on: { roll: 'save', ability: 'all' },
          value: { max: [1, { abilityMod: 'cha', of: 'source' }] },
        },
      ],
      onTurnStart: [{ e: 'heal', to: 'target', amount: 1 }],
      oncePerTurn: true,
    };
    expect(AuraDefSchema.safeParse(aura).success).toBe(true);
    expect(
      FeatureDefSchema.safeParse({
        ...PROV,
        id: 'auraOfProtection',
        name: 'n',
        description: 'd',
        origin: 'class',
        aura,
      }).success,
    ).toBe(true);
    expect(
      StatusDefSchema.safeParse({
        ...PROV,
        id: 'auraOfLife',
        name: 'n',
        description: 'd',
        auras: [aura],
      }).success,
    ).toBe(true);
    expect(
      ModifierSchema.safeParse({
        m: 'minRoll',
        on: { roll: 'check', ability: 'all' },
        min: 10,
        requiresProficiency: true,
      }).success,
    ).toBe(true);
    expect(ModifierSchema.safeParse({ m: 'ability', ability: 'str', set: 23 }).success).toBe(true);
    expect(
      EffectSchema.safeParse({
        e: 'hazard',
        op: 'create',
        hazard: 'wallOfFire',
        at: 'point',
        radius: { ft: 60 },
        shape: 'line',
        width: { ft: 10 },
        triggerOnCreate: true,
      }).success,
    ).toBe(true);
    expect(
      EffectSchema.safeParse({
        e: 'hazard',
        op: 'move',
        hazard: 'waterySphere',
        maxDistance: { ft: 30 },
        triggerOnEnter: true,
      }).success,
    ).toBe(true);
    expect(EffectSchema.safeParse({ e: 'modifyWindow', op: 'reduceDamage', fromResource: 'arcaneWard' }).success).toBe(
      true,
    );
    expect(EffectSchema.safeParse({ e: 'resource', res: 'spellSlot', delta: 1, level: 'belowSlot' }).success).toBe(
      true,
    );
    expect(ConditionSchema.safeParse({ p: 'action', isSpell: true, spellSchool: 'divination' }).success).toBe(true);
    expect(ValueExprSchema.safeParse({ slotLevel: true }).success).toBe(true);
    expect(ValueExprSchema.safeParse({ resource: 'arcaneWard', of: 'self' }).success).toBe(true);
    expect(
      CreatureTemplateSchema.safeParse({
        ...PROV,
        id: 'aberrantSpirit',
        name: 'n',
        kind: 'monster',
        size: 'medium',
        creatureType: 'aberration',
        abilities: { str: 16, dex: 10, con: 15, int: 16, wis: 10, cha: 6 },
        speed: { ft: 30 },
        hp: { max: 40 },
        proficiencies: { saves: [], skills: {}, weapons: [], armor: [] },
        summonScaling: { baseSlotLevel: 4, hpPerSlotAbove: 10, acPerSlotAbove: 1, multiattackHalfSlotLevel: true },
        modelKey: 'spirit',
      }).success,
    ).toBe(true);
  });
});
