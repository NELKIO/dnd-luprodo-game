import { readFileSync } from 'node:fs';
import {
  applyStatus,
  compileMap,
  createInitialState,
  type GameEvent,
  resolveAction,
  turnEndRules,
  turnStartRules,
  validateAction,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { mythicActions, mythicCreatures, mythicFeatures } from '../packs/original/mythic18';
import { mythicLoc } from '../packs/original/mythic18Loc';
import {
  academyHall,
  BATTLE_ENEMIES,
  ENCOUNTER_PRESETS,
  loadBundle,
  MYTHIC_BOSSES,
  PUBLIC_PACKS,
  STAGE0_PACKS,
  validateBundle,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const specs = [
  ['astralStarTitan', 17, 285, 20, 'astralTitanSanctum', 17],
  ['pitFiendSovereign', 18, 310, 20, 'infernalSovereignCourt', 17],
  ['eclipseArchlich', 19, 270, 19, 'archlichEclipseSpire', 18],
  ['ancientMagmaWyrm', 20, 365, 21, 'ancientWyrmCataclysm', 18],
] as const;
const iconIds = [
  'meteorSwarm',
  'powerWordKill',
  'powerWordHeal',
  'timeStop',
  'wish',
  'foresight',
  'psychicScream',
  'massHeal',
  'truePolymorph',
  'weird',
  'bladeOfDisaster',
  'stormOfVengeance',
  'spellMastery',
  'superiorDefense',
  'elusive',
  'feralSenses',
];
const map = compileMap(academyHall);
function duel(templateId: string, distance: number) {
  const state = createInitialState({
    seed: 'mythic',
    content: bundle,
    map,
    scenario: {
      id: 'mythic',
      mapId: academyHall.id,
      dialogues: [],
      party: [{ templateId: 'primordialBehemoth', spawnId: 'teamA_1', controller: 'ai' }],
      npcs: [{ templateId, spawnId: 'teamB_1', faction: 'hostile' }],
      encounters: {},
    },
  });
  const boss = state.entities.teamB_1,
    hero = state.entities.teamA_1;
  expect.assert(boss && hero);
  boss.pos = { x: 5, y: 0, z: 12 };
  hero.pos = { x: 5 + distance, y: 0, z: 12 };
  const events: GameEvent[] = [];
  return { state, boss, hero, events };
}

describe('wave 4A mythic encounters', () => {
  const publicBundle = loadBundle(PUBLIC_PACKS);
  it.each([
    ['public', publicBundle],
    ['full', bundle],
  ] as const)('validates the %s bundle without errors or warnings', (_, content) => {
    expect(validateBundle(content)).toEqual({ errors: [], warnings: [] });
  });

  it('registers one legendary boss per preset within the four-player XP budget', () => {
    for (const content of [publicBundle, bundle]) {
      expect(MYTHIC_BOSSES).toHaveLength(4);
      for (const [id, cr, hp, ac, encounter, level] of specs) {
        expect(BATTLE_ENEMIES.filter((e) => e.templateId === id)).toEqual([{ templateId: id, cr, role: 'boss' }]);
        expect(content.creatures[id]).toMatchObject({
          cr,
          hp: { max: hp },
          ac: { value: ac },
          modelKey: id,
          portrait: id,
          resources: { legendaryResistance: { current: 3, max: 3 }, legendaryActions: { current: 3, max: 3 } },
        });
        const presets = ENCOUNTER_PRESETS.filter((p) => p.id === encounter);
        expect(presets).toHaveLength(1);
        const preset = presets[0];
        expect.assert(preset);
        expect(preset).toMatchObject({ recommendedLevel: level, partySize: 4, tier: 'epic' });
        expect(preset.templateIds[0]).toBe(id);
        if (cr === 20) expect(preset.templateIds).toEqual([id]);
        else expect(preset.templateIds.length).toBeGreaterThan(1);
        const roster = preset.templateIds.map((key) => content.creatures[key]);
        expect(roster.filter((c) => c?.resources?.legendaryActions)).toHaveLength(1);
        const xp = roster.reduce((total, c) => total + (c?.xp ?? Infinity), 0);
        expect(xp).toBeLessThanOrEqual(4 * (level === 17 ? 7200 : 8700));
        expect(xp).toBeGreaterThanOrEqual(4 * (level === 17 ? 4500 : 5000));
        for (const loc of [content.loc.ru, content.loc.en]) {
          expect(loc[preset.nameKey]).toBeTruthy();
          expect(loc[`${preset.nameKey}.desc`]).toBeTruthy();
        }
      }
    }
  });

  it.each([
    ['eclipsePantheonApex', 'eclipseArchlich', 19, 5500, 10700],
    ['wyrmSovereignCataclysm', 'ancientMagmaWyrm', 20, 6400, 13200],
  ] as const)('budgets %s between Low and Moderate for four heroes', (id, boss, level, low, moderate) => {
    const matches = ENCOUNTER_PRESETS.filter((p) => p.id === id);
    expect(matches).toHaveLength(1);
    const preset = matches[0];
    expect.assert(preset);
    expect(preset).toMatchObject({ recommendedLevel: level, partySize: 4, tier: 'epic' });
    expect(preset.templateIds[0]).toBe(boss);
    expect(preset.templateIds.length).toBeGreaterThan(1);
    for (const content of [publicBundle, bundle]) {
      const roster = preset.templateIds.map((key) => content.creatures[key]);
      expect(roster.filter((c) => c?.resources?.legendaryActions).map((c) => c?.id)).toEqual([boss]);
      const xp = roster.reduce((n, c) => n + (c?.xp ?? Infinity), 0);
      expect(xp).toBeGreaterThanOrEqual(4 * low);
      expect(xp).toBeLessThanOrEqual(4 * moderate);
      for (const loc of [content.loc.ru, content.loc.en]) {
        expect(loc[preset.nameKey]).toBeTruthy();
        expect(loc[`${preset.nameKey}.desc`]).toBeTruthy();
      }
    }
  });

  it('ships matching metric names and descriptions for every record in both locales', () => {
    expect(Object.keys(mythicLoc.en).sort()).toEqual(Object.keys(mythicLoc.ru).sort());
    const imperial = /(?:^|[^\p{L}])(?:ft|feet|foot|фт|фут\p{L}*)(?!\p{L})/iu;
    for (const locale of ['ru', 'en'] as const) {
      for (const record of [...mythicCreatures, ...mythicActions, ...mythicFeatures]) {
        expect(mythicLoc[locale][record.name], record.id).toBeTruthy();
        expect(record.description && mythicLoc[locale][record.description], record.id).toBeTruthy();
      }
      for (const [key, text] of Object.entries(mythicLoc[locale])) {
        expect(bundle.loc[locale][key]).toBe(text);
        expect(text, key).not.toMatch(imperial);
      }
    }
  });

  it('resolves both portrait styles and both icon spellings to the delivered WebP files', async () => {
    // Exercise the real resolver without a content -> UI build dependency.
    const modulePath = new URL('../../ui/src/art.tsx', import.meta.url).href;
    const { createArt } = await import(modulePath);
    function check(path: string, size: number) {
      const bytes = readFileSync(new URL(`../../../apps/web/public/assets/${path}`, import.meta.url));
      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
      expect(bytes.toString('ascii', 8, 16)).toBe('WEBPVP8 ');
      expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
      expect([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], path).toEqual([size, size]);
    }
    const art = createArt({}, '/test', 'painted');
    const manhwa = createArt({}, '/test', 'manhwa');
    for (const [id] of specs) {
      const path = `portraits/${id}.webp`;
      for (const resolver of [art, manhwa])
        expect(resolver.portrait(bundle.creatures[id]?.portrait)?.split('?')[0]).toBe(`/test/${path}`);
      check(path, 512);
    }
    for (const id of iconIds) {
      const path = `icons/${id}.webp`;
      expect(art.icon(id)).toBe(`/test/${path}`);
      expect(art.icon(id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))).toBe(`/test/${path}`);
      const key = bundle.actions[id]?.icon ?? bundle.features[id]?.id;
      expect(art.icon(key), id).toBe(`/test/${path}`);
      check(path, 256);
    }
  });

  it.each([
    ['astralStarTitan', 4, 'blindingFlash', 2],
    ['astralStarTitan', 11, 'astralStep', 1],
    ['pitFiendSovereign', 4, 'hellfireMace', 1],
    ['pitFiendSovereign', 9, 'infernalStep', 1],
    ['pitFiendSovereign', 17, 'commandFear', 1],
    ['eclipseArchlich', 3, 'paralyzingTouch', 2],
    ['eclipseArchlich', 7, 'disruptLife', 2],
    ['eclipseArchlich', 16, 'eclipseCantrip', 1],
    ['ancientMagmaWyrm', 4, 'wingTempest', 2],
    ['ancientMagmaWyrm', 8, 'tailSweep', 1],
  ] as const)('%s responds at centre distance %s with %s and spends exactly %s', (id, distance, action, cost) => {
    const { state, boss, hero, events } = duel(id, distance);
    turnEndRules(state, hero.id, bundle, undefined, events);
    expect(events.filter((e) => e.t === 'actionDeclared').map((e) => e.action)).toEqual([action]);
    expect(boss.resources.legendaryActions?.current).toBe(3 - cost);
    if (action.endsWith('Step')) expect(boss.pos.x).toBeGreaterThan(5);
    turnStartRules(state, boss.id, bundle, undefined, events);
    expect(boss.resources.legendaryActions?.current).toBe(3);
  });

  it('does not get a second opening pool and can use the last point for a single thrust', () => {
    const { state, boss, hero, events } = duel('astralStarTitan', 4);
    applyStatus(
      state,
      boss.id,
      'notYetActed',
      { duration: { until: 'startOfTurn', whose: 'self', which: 'current' } },
      bundle,
      events,
    );
    turnEndRules(state, hero.id, bundle, undefined, events);
    expect(boss.resources.legendaryActions?.current).toBe(3);
    turnStartRules(state, boss.id, bundle, undefined, events);
    for (let n = 0; n < 2; n++) turnEndRules(state, hero.id, bundle, undefined, events);
    expect(events.filter((e) => e.t === 'actionDeclared').map((e) => e.action)).toEqual([
      'blindingFlash',
      'starThrust',
    ]);
    expect(boss.resources.legendaryActions?.current).toBe(0);
  });

  it('heals the wounded archlich when its ray deals damage', () => {
    const { state, boss, hero, events } = duel('eclipseArchlich', 12);
    boss.hp.current -= 30;
    resolveAction(
      state,
      { t: 'useAction', actor: boss.id, action: 'phylacteryDrain', targets: { entities: [hero.id] } },
      bundle,
      undefined,
      events,
    );
    expect(hero.hp.current).toBeLessThan(hero.hp.max);
    expect(boss.hp.current).toBe(boss.hp.max - 12);
  });

  it('cannot spend twice, overspend, or respond to an ally', () => {
    const { state, boss, hero, events } = duel('ancientMagmaWyrm', 4);
    hero.faction = boss.faction;
    turnEndRules(state, hero.id, bundle, undefined, events);
    expect(events).toHaveLength(0);
    hero.faction = 'party';
    for (let n = 0; n < 3; n++) turnEndRules(state, hero.id, bundle, undefined, events);
    expect(events.filter((e) => e.t === 'actionDeclared').map((e) => e.action)).toEqual(['wingTempest', 'tailSweep']);
    expect(boss.resources.legendaryActions?.current).toBe(0);
  });

  it('seals both ninth-circle spells on the opening turn, then allows exactly one cast', () => {
    const { state, boss, hero, events } = duel('eclipseArchlich', 12);
    const targets = { entities: [hero.id] };
    const canCast = (id: string) => validateAction(state, boss.id, id, targets, { slotLevel: 9 }, bundle).ok;
    expect(canCast('powerWordKill')).toBe(false);
    expect(canCast('psychicScream')).toBe(false);
    turnEndRules(state, boss.id, bundle, undefined, events);
    expect(boss.resources.spellSlot?.byLevel?.[8]).toBe(1);
    expect(canCast('powerWordKill')).toBe(true);
    expect(canCast('psychicScream')).toBe(true);
    resolveAction(
      state,
      { t: 'useAction', actor: boss.id, action: 'powerWordKill', slotLevel: 9, targets },
      bundle,
      undefined,
      events,
    );
    turnEndRules(state, boss.id, bundle, undefined, events);
    expect(boss.resources.spellSlot?.byLevel?.[8]).toBe(0);
  });

  it('recharges the three special blasts only on 5–6 and halves damage on saves', () => {
    for (const id of ['cataclysmBreath', 'constellationNova', 'abyssalFirestorm']) {
      expect(bundle.actions[id]).toMatchObject({ limits: { recharge: [5, 6] }, outcomes: { onSaveSuccess: 'half' } });
    }
    expect(bundle.actions.cataclysmBreath?.outcomes.onSaveFail).toEqual([
      { e: 'damage', type: 'fire', amount: { dice: '16d6' } },
    ]);
  });
});
