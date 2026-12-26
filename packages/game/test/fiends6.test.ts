import {
  ActionDefSchema,
  CreatureTemplateSchema,
  FeatureDefSchema,
  findTrademark,
  HazardDefSchema,
  loadBundle,
  STAGE0_PACKS,
  StatusDefSchema,
  t,
} from '@luprodo/content';
import {
  applyCommand,
  attacksPerAction,
  type Creature,
  compileMap,
  createRng,
  DEFAULT_HOUSE_RULES,
  despawnSummon,
  endConcentration,
  type GameEvent,
  type GameState,
  type HazardInstance,
  killCreature,
  type MapBrush,
  type MapDef,
  newTurnState,
  queries,
  resolveAction,
  rollDie,
  toMeters,
  touchesHazard,
  type Vec3,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';

const FIEND_DEMON_ID = 'fiendishSpirit';
const FIEND_DEVIL_ID = 'fiendishSpiritDevil';
const FIEND_YUGOLOTH_ID = 'fiendishSpiritYugoloth';

const FIEND_ACTION_IDS = [
  'summonFiend',
  'fiendClaw',
  'fiendFire',
  'fiendSlash',
  'fiendTeleport',
  'conjureFey',
  'feyGuardianStrike',
] as const;
const FIEND_CREATURE_IDS = [FIEND_DEMON_ID, FIEND_DEVIL_ID, FIEND_YUGOLOTH_ID] as const;
const FIEND_HAZARD_IDS = ['conjureFey'] as const;
const FIEND_STATUS_IDS = ['fiendAirborne', 'conjureFeyFrightened'] as const;
const FIEND_FEATURE_IDS = [
  'fiendFireResist',
  'fiendMagicResistance',
  'fiendDevilsSight',
  'fiendWingedFlight',
  'fiendDeathThroes',
] as const;

const FIEND_LOC_PREFIXES = [
  ...FIEND_ACTION_IDS.map((id) => `content.core-srd521.action.${id}.`),
  ...FIEND_CREATURE_IDS.map((id) => `content.core-srd521.creature.${id}.`),
  ...FIEND_HAZARD_IDS.map((id) => `content.core-srd521.hazard.${id}.`),
  ...FIEND_STATUS_IDS.map((id) => `content.core-srd521.status.${id}.`),
  ...FIEND_FEATURE_IDS.map((id) => `content.core-srd521.feature.${id}.`),
];

const content = loadBundle(STAGE0_PACKS);

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

function openMap() {
  const floor: MapBrush = { id: 'floor', kind: 'floor', min: v(0, -0.2, 0), max: v(40, 0, 40), material: 'stone' };
  const def: MapDef = {
    id: 'fiends6-arena',
    name: 'fiends6-arena',
    size: { w: 40, d: 40 },
    cell: 0.5,
    brushes: [floor],
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
  return compileMap(def);
}

function seedWhere(sides: number[], pred: (rolls: number[]) => boolean, prefix = 'f6-'): string {
  for (let i = 0; i < 200000; i++) {
    const seed = `${prefix}${i}`;
    const rng = createRng(seed);
    const rolls = sides.map((s) => rollDie(rng, s));
    if (pred(rolls)) return seed;
  }
  throw new Error('no matching seed');
}

const hitSeed = seedWhere([20], ([r]) => r === 18);
const missSeed = seedWhere([20], ([r]) => r === 2);
// Death Throes rolls 2d10 damage before rolling the target's d20 DEX save.
const lowSaveSeed = seedWhere([10, 10, 20], ([, , d20]) => d20 === 1);
const highSaveSeed = seedWhere([10, 10, 20], ([, , d20]) => d20 === 20);

function setSlots(c: Creature, byLevel: number[]): void {
  const total = byLevel.reduce((sum, n) => sum + n, 0);
  c.resources.spellSlot = { current: total, max: total, byLevel: [...byLevel] };
}

function makeActor(id: string, templateId: string, pos: Vec3, extra: Partial<Creature> = {}): Creature {
  const tpl = content.creatures[templateId];
  if (!tpl) throw new Error(`Missing creature template ${templateId}`);
  const isParty = extra.faction === 'party';
  return {
    id,
    templateId,
    name: { text: id },
    faction: isParty ? 'party' : 'hostile',
    controller: isParty ? 'p1' : 'ai',
    pos,
    facing: 0,
    size: tpl.size,
    abilities: { ...tpl.abilities },
    classes: [],
    hp: { current: tpl.hp.max, max: tpl.hp.max, temp: 0 },
    resources: {},
    statuses: [],
    features: [...(tpl.features ?? [])],
    actions: [...(tpl.actions ?? [])],
    reactions: [],
    proficiencies: {
      saves: [...tpl.proficiencies.saves],
      skills: { ...tpl.proficiencies.skills },
      weapons: [...tpl.proficiencies.weapons],
      armor: [...tpl.proficiencies.armor],
    },
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: tpl.modelKey,
    ...extra,
  };
}

function makeCaster(id: string, classId: 'wizard' | 'warlock' | 'druid', level: number, pos = v(4, 0, 4)): Creature {
  const c = makeActor(id, 'bandit', pos, {
    faction: 'party',
    controller: 'p1',
    classes: [{ classId, level }],
    abilities: { str: 10, dex: 14, con: 14, int: 20, wis: 20, cha: 20 },
    hp: { max: 120, current: 120, temp: 0 },
    actions: ['summonFiend', 'conjureFey'],
    reactions: [],
  });
  setSlots(c, [4, 3, 3, 3, 2, 1, 1, 1, 1]);
  return c;
}

function makeFoe(id: string, pos: Vec3): Creature {
  return makeActor(id, 'royalGuard', pos, {
    faction: 'hostile',
    controller: 'ai',
    hp: { max: 200, current: 200, temp: 0 },
    reactions: [],
  });
}

function makeState(creatures: Creature[], seed: string): GameState {
  const state: GameState = {
    version: 1,
    rng: createRng(seed),
    seq: 0,
    mode: 'combat',
    houseRules: {
      ...DEFAULT_HOUSE_RULES,
      highGroundAdvantage: false,
      helpRevivesDowned: false,
      nat20AutoSuccessChecks: false,
    },
    mapId: 'fiends6-arena',
    props: {},
    hazards: [],
    entities: Object.fromEntries(creatures.map((c) => [c.id, c])),
    party: {
      members: creatures.filter((c) => c.faction === 'party').map((c) => c.id),
      leader: creatures[0]?.id ?? '',
      groups: [],
    },
    items: {},
    flags: {},
    xp: 0,
  };
  const first = creatures[0];
  if (first) {
    state.combat = {
      round: 1,
      order: creatures.map((c, i) => ({ entityId: c.id, initiative: 20 - i, tiebreak: 0 })),
      index: 0,
      turn: newTurnState(state, first.id, content),
    };
  }
  return state;
}

function giveTurn(state: GameState, who: string): void {
  if (!state.combat) throw new Error('no combat');
  state.combat.turn = newTurnState(state, who, content, state.combat.turn);
  state.combat.index = state.combat.order.findIndex((o) => o.entityId === who);
}

function feyGuardianHazardOf(state: GameState, ownerId: string): HazardInstance | undefined {
  return state.hazards.find(
    (h) => h.hazard === 'conjureFey' && (h.concentrationOf === ownerId || h.ownerId === ownerId),
  );
}

function isFiendLocKey(key: string): boolean {
  return FIEND_LOC_PREFIXES.some((prefix) => key.startsWith(prefix));
}

describe('fiends6 STAGE0_PACKS schemas & loc', () => {
  it('validates all fiend/fey definitions in STAGE0_PACKS against content schemas', () => {
    for (const id of FIEND_ACTION_IDS) {
      const def = content.actions[id];
      expect(def, `action ${id}`).toBeDefined();
      expect(() => ActionDefSchema.parse(def)).not.toThrow();
    }
    for (const id of FIEND_CREATURE_IDS) {
      const def = content.creatures[id];
      expect(def, `creature ${id}`).toBeDefined();
      expect(() => CreatureTemplateSchema.parse(def)).not.toThrow();
    }
    for (const id of FIEND_HAZARD_IDS) {
      const def = content.hazards[id];
      expect(def, `hazard ${id}`).toBeDefined();
      expect(() => HazardDefSchema.parse(def)).not.toThrow();
    }
    for (const id of FIEND_STATUS_IDS) {
      const def = content.statuses[id];
      expect(def, `status ${id}`).toBeDefined();
      expect(() => StatusDefSchema.parse(def)).not.toThrow();
    }
    for (const id of FIEND_FEATURE_IDS) {
      const def = content.features[id];
      expect(def, `feature ${id}`).toBeDefined();
      expect(() => FeatureDefSchema.parse(def)).not.toThrow();
    }
  });

  it('has matching EN/RU loc keys with no empty values or stop-list terms', () => {
    const enKeys = Object.keys(content.loc.en).filter(isFiendLocKey).sort();
    const ruKeys = Object.keys(content.loc.ru).filter(isFiendLocKey).sort();
    expect(enKeys).toEqual(ruKeys);
    expect(enKeys.length).toBe(41);

    const requiredKeys = new Set<string>();
    for (const id of FIEND_ACTION_IDS) {
      const def = content.actions[id];
      if (!def) continue;
      requiredKeys.add(def.name);
      if (def.description) requiredKeys.add(def.description);
      for (const variant of def.variants ?? []) requiredKeys.add(variant.name);
    }
    for (const id of FIEND_CREATURE_IDS) {
      const def = content.creatures[id];
      if (!def) continue;
      requiredKeys.add(def.name);
      if (def.description) requiredKeys.add(def.description);
    }
    for (const id of FIEND_HAZARD_IDS) {
      const def = content.hazards[id];
      if (!def) continue;
      requiredKeys.add(def.name);
      if (def.description) requiredKeys.add(def.description);
    }
    for (const id of FIEND_STATUS_IDS) {
      const def = content.statuses[id];
      if (!def) continue;
      requiredKeys.add(def.name);
      if (def.description) requiredKeys.add(def.description);
    }
    for (const id of FIEND_FEATURE_IDS) {
      const def = content.features[id];
      if (!def) continue;
      requiredKeys.add(def.name);
      if (def.description) requiredKeys.add(def.description);
    }
    for (const key of requiredKeys) {
      expect(enKeys, `required key ${key}`).toContain(key);
    }

    for (const k of enKeys) {
      const enVal = content.loc.en[k] ?? '';
      const ruVal = content.loc.ru[k] ?? '';
      expect(enVal.trim().length, `EN ${k}`).toBeGreaterThan(0);
      expect(ruVal.trim().length, `RU ${k}`).toBeGreaterThan(0);
      expect(t(content, k, undefined, 'en')).toBe(enVal);
      expect(t(content, k, undefined, 'ru')).toBe(ruVal);
      expect(findTrademark(enVal), `EN trademark ${k}`).toBeUndefined();
      expect(findTrademark(ruVal), `RU trademark ${k}`).toBeUndefined();
    }
  });
});

describe('summonFiend (D&D 2024 / SRD 5.2.1)', () => {
  it('summons Demon with scaled HP, AC, Multiattack, spell attack bonus, and Death Throes', () => {
    const map = openMap();
    const caster = makeCaster('w', 'wizard', 15);
    const foe = makeFoe('e', v(8, 0, 7));
    const s = makeState([caster, foe], lowSaveSeed);
    giveTurn(s, 'w');

    const res = applyCommand(
      s,
      {
        t: 'useAction',
        actor: 'w',
        action: 'summonFiend',
        variant: 'demon',
        slotLevel: 8,
        targets: { point: v(8, 0, 4) },
      },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const demon = Object.values(res.state.entities).find((e) => e.templateId === FIEND_DEMON_ID);
    expect(demon).toBeDefined();
    if (!demon) return;
    expect(demon.hp.max).toBe(50 + 15 * 2);
    expect(queries.ac(res.state, demon.id, content)).toBe(12 + 8);
    expect(attacksPerAction(res.state, demon.id, content)).toBe(4);
    expect(demon.summon?.spellMod).toBe(5);
    expect(demon.summon?.proficiency).toBe(5);

    const beforeHp = res.state.entities.e?.hp.current ?? 0;
    const out: GameEvent[] = [];
    endConcentration(res.state, 'w', content, out);
    expect(res.state.entities[demon.id]).toBeUndefined();
    expect(res.state.entities.e?.hp.current ?? beforeHp).toBeLessThan(beforeHp);
    const rollEv = out.find((e) => e.t === 'roll' && e.roll.who === 'e');
    expect(rollEv && rollEv.t === 'roll' ? [rollEv.roll.kept, rollEv.roll.outcome] : undefined).toEqual([1, 'failure']);
    const dmgEvent = out.find((e) => e.t === 'damage' && e.target === 'e');
    expect(dmgEvent && dmgEvent.t === 'damage' && dmgEvent.type).toBe('fire');
  });

  it('suppresses Demon Death Throes when despawned with { silent: true }', () => {
    const map = openMap();
    const caster = makeCaster('w', 'wizard', 11);
    const foe = makeFoe('e', v(8, 0, 6.5));
    const s = makeState([caster, foe], lowSaveSeed);
    giveTurn(s, 'w');

    const res = applyCommand(
      s,
      {
        t: 'useAction',
        actor: 'w',
        action: 'summonFiend',
        variant: 'demon',
        slotLevel: 6,
        targets: { point: v(8, 0, 4) },
      },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const demon = Object.values(res.state.entities).find((e) => e.templateId === FIEND_DEMON_ID);
    expect(demon).toBeDefined();
    if (!demon) return;

    const beforeHp = res.state.entities.e?.hp.current ?? 0;
    const out: GameEvent[] = [];
    despawnSummon(res.state, demon.id, content, out, { silent: true });
    expect(res.state.entities[demon.id]).toBeUndefined();
    expect(res.state.entities.e?.hp.current).toBe(beforeHp);
  });

  it('triggers Demon Death Throes on 0 HP death and halves on successful DEX save', () => {
    const map = openMap();
    const caster = makeCaster('w', 'wizard', 11);
    const foe = makeFoe('e', v(8, 0, 6.5));
    const s = makeState([caster, foe], highSaveSeed);
    giveTurn(s, 'w');

    const res = applyCommand(
      s,
      {
        t: 'useAction',
        actor: 'w',
        action: 'summonFiend',
        variant: 'demon',
        slotLevel: 6,
        targets: { point: v(8, 0, 4) },
      },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const demon = Object.values(res.state.entities).find((e) => e.templateId === FIEND_DEMON_ID);
    expect(demon).toBeDefined();
    if (!demon) return;

    const expectedRng = createRng(highSaveSeed);
    const expectedFull = rollDie(expectedRng, 10) + rollDie(expectedRng, 10) + 6;
    const out: GameEvent[] = [];
    killCreature(res.state, demon.id, content, out);
    const rollEv = out.find((e) => e.t === 'roll' && e.roll.who === 'e');
    expect(rollEv && rollEv.t === 'roll' ? [rollEv.roll.kept, rollEv.roll.outcome] : undefined).toEqual([
      20,
      'success',
    ]);
    const dmgEv = out.find((e) => e.t === 'damage' && e.target === 'e');
    expect(dmgEv && dmgEv.t === 'damage' && dmgEv.type).toBe('fire');
    expect(dmgEv && dmgEv.t === 'damage' ? dmgEv.amount : undefined).toBe(Math.floor(expectedFull / 2));
  });

  it('summons Devil flying immediately with Devil Sight and 150-foot Hurl Flame', () => {
    const map = openMap();
    const caster = makeCaster('w', 'warlock', 11);
    const foe = makeFoe('e', v(4, 0, 32));
    const s = makeState([caster, foe], hitSeed);
    giveTurn(s, 'w');

    const res = applyCommand(
      s,
      {
        t: 'useAction',
        actor: 'w',
        action: 'summonFiend',
        variant: 'devil',
        slotLevel: 6,
        targets: { point: v(7, 0, 4) },
      },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const devil = Object.values(res.state.entities).find((e) => e.templateId === FIEND_DEVIL_ID);
    expect(devil).toBeDefined();
    if (!devil) return;
    expect(devil.hp.max).toBe(40);
    expect(queries.ac(res.state, devil.id, content)).toBe(18);
    expect(attacksPerAction(res.state, devil.id, content)).toBe(3);
    expect(devil.statuses.some((st) => st.statusId === 'fiendAirborne')).toBe(true);
    giveTurn(res.state, devil.id);
    expect(validateAction(res.state, devil.id, 'fiendFire', { entities: ['e'] }, {}, content, map).ok).toBe(true);
    const out: GameEvent[] = [];
    resolveAction(
      res.state,
      { t: 'useAction', actor: devil.id, action: 'fiendFire', targets: { entities: ['e'] } },
      content,
      map,
      out,
    );
    const dmg = out.find((e) => e.t === 'damage' && e.target === 'e');
    expect(dmg && dmg.t === 'damage' && dmg.type).toBe('fire');
  });

  it('summons Yugoloth with 60 HP and grants 30-foot fiendTeleport even on miss', () => {
    const map = openMap();
    const caster = makeCaster('w', 'wizard', 11);
    const foe = makeFoe('e', v(8, 0, 6.5));
    const s = makeState([caster, foe], missSeed);
    giveTurn(s, 'w');

    const res = applyCommand(
      s,
      {
        t: 'useAction',
        actor: 'w',
        action: 'summonFiend',
        variant: 'yugoloth',
        slotLevel: 7,
        targets: { point: v(8, 0, 4) },
      },
      content,
      map,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const yugoloth = Object.values(res.state.entities).find((e) => e.templateId === FIEND_YUGOLOTH_ID);
    expect(yugoloth).toBeDefined();
    if (!yugoloth) return;
    expect(yugoloth.hp.max).toBe(60 + 15);
    expect(queries.ac(res.state, yugoloth.id, content)).toBe(19);
    expect(attacksPerAction(res.state, yugoloth.id, content)).toBe(3);

    giveTurn(res.state, yugoloth.id);
    const out: GameEvent[] = [];
    resolveAction(
      res.state,
      { t: 'useAction', actor: yugoloth.id, action: 'fiendSlash', targets: { entities: ['e'] } },
      content,
      map,
      out,
    );
    expect(yugoloth.grantedActions?.some((g) => g.action === 'fiendTeleport' && g.uses === 1)).toBe(true);
    expect(validateAction(res.state, yugoloth.id, 'fiendTeleport', { point: v(14, 0, 4) }, {}, content, map).ok).toBe(
      true,
    );
  });
});

describe('conjureFey & feyGuardianStrike (D&D 2024)', () => {
  it('creates conjureFey hazard, grants feyGuardianStrike, strikes within 5 ft for scaled psychic + Frightened', () => {
    const map = openMap();
    const druid = makeCaster('d', 'druid', 15, v(4, 0, 4));
    const near = makeFoe('near', v(4, 0, 12));
    const far = makeFoe('far', v(24, 0, 24));
    const s = makeState([druid, near, far], hitSeed);
    giveTurn(s, 'd');

    const out: GameEvent[] = [];
    resolveAction(
      s,
      { t: 'useAction', actor: 'd', action: 'conjureFey', slotLevel: 8, targets: { point: v(4, 0, 11) } },
      content,
      map,
      out,
    );
    const hz = feyGuardianHazardOf(s, 'd');
    expect(hz).toBeDefined();
    if (!hz) return;
    expect(hz.slotLevel).toBe(8);
    expect(hz.radius).toBeCloseTo(toMeters({ ft: 5 }), 5);
    expect(druid.grantedActions?.some((g) => g.action === 'feyGuardianStrike')).toBe(true);
    expect(touchesHazard(near, near.pos, hz, content)).toBe(true);
    expect(touchesHazard(far, far.pos, hz, content)).toBe(false);

    const dmg = out.find((e) => e.t === 'damage' && e.target === 'near');
    expect(dmg && dmg.t === 'damage' && dmg.type).toBe('psychic');
    // 5d12 (at slot 8) + 5 WIS mod: minimum possible hit is 10.
    expect(dmg && dmg.t === 'damage' ? dmg.amount : 0).toBeGreaterThanOrEqual(10);
    expect(out.find((e) => e.t === 'damage' && e.target === 'far')).toBeUndefined();
    expect(near.statuses.some((st) => st.statusId === 'conjureFeyFrightened')).toBe(true);
    expect(near.statuses.find((st) => st.statusId === 'conjureFeyFrightened')?.concentrationOf).toBeUndefined();

    // Ending concentration removes the hazard and revokes feyGuardianStrike, leaving fear until caster's next turn.
    endConcentration(s, 'd', content, out);
    expect(feyGuardianHazardOf(s, 'd')).toBeUndefined();
    expect(druid.grantedActions?.some((g) => g.action === 'feyGuardianStrike')).toBe(false);
    expect(near.statuses.some((st) => st.statusId === 'conjureFeyFrightened')).toBe(true);
  });

  it('moves the conjureFey hazard up to 30 ft with feyGuardianStrike bonus action and strikes nearby foe', () => {
    const map = openMap();
    const druid = makeCaster('d', 'druid', 11, v(4, 0, 4));
    const foe = makeFoe('e', v(4, 0, 19));
    const s = makeState([druid, foe], hitSeed);
    giveTurn(s, 'd');

    const out: GameEvent[] = [];
    resolveAction(
      s,
      { t: 'useAction', actor: 'd', action: 'conjureFey', slotLevel: 6, targets: { point: v(4, 0, 12) } },
      content,
      map,
      out,
    );
    expect(validateAction(s, 'd', 'feyGuardianStrike', { point: v(4, 0, 18) }, {}, content, map).ok).toBe(true);
    expect(validateAction(s, 'd', 'feyGuardianStrike', { point: v(4, 0, 26) }, {}, content, map).ok).toBe(false);

    resolveAction(
      s,
      { t: 'useAction', actor: 'd', action: 'feyGuardianStrike', targets: { point: v(4, 0, 18) } },
      content,
      map,
      out,
    );
    const hz = feyGuardianHazardOf(s, 'd');
    expect(hz?.center.z).toBeCloseTo(18, 5);
    expect(hz && touchesHazard(foe, foe.pos, hz, content)).toBe(true);
    const dmg = out.find((e) => e.t === 'damage' && e.target === 'e');
    expect(dmg && dmg.t === 'damage' && dmg.type).toBe('psychic');
    // 3d12 (at slot 6) + 5 WIS mod: minimum possible hit is 8.
    expect(dmg && dmg.t === 'damage' ? dmg.amount : 0).toBeGreaterThanOrEqual(8);
    expect(foe.statuses.some((st) => st.statusId === 'conjureFeyFrightened')).toBe(true);
  });
});
