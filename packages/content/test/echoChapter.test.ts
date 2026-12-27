import { describe, expect, it } from 'vitest';
import { ECHO_CREATURES, ECHO_LOC_EN, ECHO_LOC_RU, ECHO_SCENARIOS } from '../packs/campaign-stage0/echoChapter';
import { loadBundle, STAGE0_PACKS, validateBundle } from '../src';

const b = loadBundle(STAGE0_PACKS);
describe('Fifth Echo', () => {
  it('compiles the five weather encounters with all links and spawn references intact', () => {
    const { errors, warnings } = validateBundle(b);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    const battles = ECHO_SCENARIOS.flatMap((sc) => Object.values(sc.encounters));
    expect(battles.map((e) => e.field?.weather)).toEqual(['fog', 'rain', 'storm', 'sakura', 'eclipse']);
    expect(battles.filter((e) => e.afterVictory?.camp)).toHaveLength(2);
    for (const sc of ECHO_SCENARIOS) {
      expect(sc.npcs).toHaveLength(6);
      expect(sc.party).toHaveLength(4);
      expect(b.maps[sc.mapId]?.spawns.filter((s) => !s.hidden && s.faction === 'hostile')).toHaveLength(1);
    }
  });
  it('keeps the two editions metric and complete', () => {
    expect(Object.keys(ECHO_LOC_EN).sort()).toEqual(Object.keys(ECHO_LOC_RU).sort());
    for (const loc of [ECHO_LOC_RU, ECHO_LOC_EN]) expect(JSON.stringify(loc)).not.toMatch(/ft|feet|foot|фт|фут/i);
  });
  it('keeps twelve distinct, illustrated and playable high-level heroes', () => {
    expect(new Set(ECHO_CREATURES.map((x) => x.id)).size).toBe(12);
    for (const hero of ECHO_CREATURES) {
      const base = b.creatures[hero.id.split('_')[1] ?? ''];
      expect(hero.modelKey).toBe(base?.modelKey);
      expect(hero.portrait).toBe(base?.portrait);
      expect(hero.name).toBe(base?.name);
      const level = hero.classes?.[0]?.level ?? 0;
      expect(hero.id).toMatch(`echo${level}_`);
      if (!hero.spellcasting) continue;
      const circle = Math.ceil(level / 2);
      expect(hero.resources?.spellSlot?.byLevel).toHaveLength(circle);
      expect((hero.preparedSpells ?? hero.actions)?.some((a) => b.actions[a]?.spell?.level === circle)).toBe(true);
    }
  });
});
