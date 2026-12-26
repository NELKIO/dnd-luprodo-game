import { describe, expect, it } from 'vitest';
import { loadBundle, PUBLIC_PACKS, STAGE0_PACKS, validateBundle } from '../src/index';

const bundle = loadBundle(STAGE0_PACKS);

describe('Levels 6–8 D&D 2024 completeness', () => {
  it('all 12 base classes define levels 1 through 16 with L6–8 progression', () => {
    const expectedClasses = [
      'barbarian',
      'bard',
      'cleric',
      'druid',
      'fighter',
      'monk',
      'paladin',
      'ranger',
      'rogue',
      'sorcerer',
      'warlock',
      'wizard',
    ];
    for (const id of expectedClasses) {
      const cls = bundle.classes[id];
      expect(cls, id).toBeDefined();
      expect(
        cls?.levels.map((l) => l.level),
        id,
      ).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
      // Every class gets ASI/Feat at L8
      const l8 = cls?.levels.find((l) => l.level === 8);
      expect(
        l8?.choices?.some((c) => c.c === 'feature' && c.from === 'levelFourFeats'),
        `${id} L8 feat`,
      ).toBe(true);
    }
    // Fighter gets an extra ASI/Feat at L6
    const fighterL6 = bundle.classes.fighter?.levels.find((l) => l.level === 6);
    expect(fighterL6?.choices?.some((c) => c.c === 'feature' && c.from === 'levelFourFeats')).toBe(true);
  });

  it('all 49 subclasses exist and every non-Rogue subclass (plus Arcane Trickster L7) has L6–7 progression', () => {
    const subs = Object.values(bundle.subclasses);
    expect(subs.length).toBeGreaterThanOrEqual(49);
    const rogueL9Only = new Set(['assassin', 'soulknife', 'thief']);
    for (const sub of subs) {
      if (rogueL9Only.has(sub.id)) continue;
      const hasL6Or7 = sub.levels.some(
        (l) => (l.level === 6 || l.level === 7) && ((l.grants?.length ?? 0) > 0 || (l.choices?.length ?? 0) > 0),
      );
      expect(hasL6Or7, `${sub.classId}:${sub.id} missing L6/L7 progression`).toBe(true);
    }
  });

  it('all 44 Level 4 spells (27 SRD + 17 Extended-2024) exist with full RU & EN loc', () => {
    const srdL4 = [
      'arcaneEye',
      'banishment',
      'blackTentacles',
      'blight',
      'compulsion',
      'confusion',
      'conjureMinorElementals',
      'conjureWoodlandBeings',
      'controlWater',
      'deathWard',
      'dimensionDoor',
      'divination',
      'dominateBeast',
      'faithfulHound',
      'fireShield',
      'freedomOfMovement',
      'giantInsect',
      'greaterInvisibility',
      'guardianOfFaith',
      'hallucinatoryTerrain',
      'iceStorm',
      'locateCreature',
      'phantasmalKiller',
      'polymorph',
      'resilientSphere',
      'stoneskin',
      'wallOfFire',
    ];
    const extL4 = [
      'auraOfLife',
      'auraOfPurity',
      'charmMonster',
      'fountOfMoonlight',
      'graspingVine',
      'privateSanctum',
      'psychicLance',
      'shadowOfMoil',
      'sickeningRadiance',
      'staggeringSmite',
      'stoneShape',
      'stormSphere',
      'summonAberration',
      'summonConstruct',
      'summonElemental',
      'vitriolicSphere',
      'waterySphere',
    ];
    for (const id of [...srdL4, ...extL4]) {
      const sp = bundle.actions[id];
      expect(sp, id).toBeDefined();
      expect(sp?.spell?.level, `${id} level`).toBe(4);
      expect(bundle.loc.ru[sp?.name ?? ''], `${id} ru name`).toBeTruthy();
      expect(bundle.loc.en[sp?.name ?? ''], `${id} en name`).toBeTruthy();
    }
    const allL4 = Object.values(bundle.actions).filter((a) => a.spell?.level === 4);
    expect(allL4.length).toBeGreaterThanOrEqual(44);
  });

  it('validates both STAGE0_PACKS and PUBLIC_PACKS with zero errors and warnings', () => {
    const stage0 = validateBundle(bundle);
    expect(stage0.errors).toEqual([]);
    expect(stage0.warnings).toEqual([]);
    const pub = validateBundle(loadBundle(PUBLIC_PACKS));
    expect(pub.errors).toEqual([]);
    expect(pub.warnings).toEqual([]);
  });
});
